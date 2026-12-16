import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, CloudOff, Loader2, Lock, RefreshCw } from 'lucide-react'
import { BILL_STATUSES, LOCKED_STATUSES, getBill, getCumulative, saveBill, setBillStatus } from '../../lib/billingApi'
import { applyPreviousQuantities, extractBillData } from '../../lib/billWorkbook'
import { toStorableSheets } from '../../lib/billingSheetStore'

const InstallationSheetEditor = lazy(() => import('../InstallationSheetEditor'))

const SAVE_DELAY_MS = 1200
const NEXT_STATUS_ACTIONS = {
  draft: [{ status: 'submitted', label: 'Mark submitted' }],
  submitted: [
    { status: 'draft', label: 'Back to draft', secondary: true },
    { status: 'certified', label: 'Mark certified' },
  ],
  certified: [{ status: 'paid', label: 'Mark paid' }],
  paid: [],
}

const money = (value) =>
  value == null ? '—' : Number(value).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 })

// What the bill contains. The editor also reports viewer state with the sheets (the open tab,
// selection, scroll, zoom), which must not count as an edit, or merely opening a bill or
// switching tabs would save it.
const CONTENT_KEYS = [
  'name', 'order', 'hide', 'color', 'celldata', 'config', 'frozen', 'dataVerification', 'hyperlink', 'images',
  'luckysheet_conditionformat_save', 'luckysheet_alternateformat_save', 'filter_select',
]
function contentSignature(storableSheets) {
  return JSON.stringify(
    storableSheets.map((sheet) => CONTENT_KEYS.reduce((picked, key) => (sheet[key] === undefined ? picked : { ...picked, [key]: sheet[key] }), {}))
  )
}

export function BillStatusPill({ status }) {
  const meta = BILL_STATUSES[status] || BILL_STATUSES.draft
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${meta.tone}`}>{meta.label}</span>
}

// Opens one RA bill in the sheet editor and keeps it saved on the API. Sheet edits and bill
// details go through one queue, so saves never overlap and each carries the version it was
// based on; a save that lost a race with someone else's comes back as a conflict.
export default function BillEditor({ billId, builderId, builderTitle, authToken, user, findBoqId, rebuildSheets, saveFirstChange = false, initialFile, onBack, onBillChanged }) {
  const [bill, setBill] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [editorKey, setEditorKey] = useState(0)
  const [editorSheets, setEditorSheets] = useState(null)
  const [saveState, setSaveState] = useState({ kind: 'idle' })
  const [busy, setBusy] = useState(false)

  const versionRef = useRef(null)
  const baselineRef = useRef(null)
  const lastSavedRef = useRef(null)
  const pendingRef = useRef(null)
  const timerRef = useRef(null)
  const inFlightRef = useRef(null)
  const conflictRef = useRef(false)
  const saveFirstRef = useRef(saveFirstChange)
  const onBillChangedRef = useRef(onBillChanged)
  onBillChangedRef.current = onBillChanged

  const locked = bill ? LOCKED_STATUSES.includes(bill.status) : false

  const openBill = useCallback((record, sheets = record.sheets) => {
    versionRef.current = record.version
    baselineRef.current = null
    lastSavedRef.current = null
    pendingRef.current = null
    conflictRef.current = false
    setBill(record)
    setEditorSheets(sheets)
    setEditorKey((current) => current + 1)
    setSaveState({ kind: 'idle' })
  }, [])

  const load = useCallback(async () => {
    setLoadError('')
    try {
      openBill(await getBill(billId, authToken))
    } catch (error) {
      setLoadError(error.message || 'Unable to open this bill.')
    }
  }, [authToken, billId, openBill])

  useEffect(() => {
    load()
  }, [load])

  const flush = useCallback(async () => {
    clearTimeout(timerRef.current)
    if (inFlightRef.current) await inFlightRef.current
    const pending = pendingRef.current
    if (!pending || conflictRef.current) return
    pendingRef.current = null
    let failed = false

    const run = (async () => {
      setSaveState({ kind: 'saving' })
      const changes = { ...pending.changes, version: versionRef.current }
      if (pending.changes.sheets) Object.assign(changes, extractBillData(builderId, pending.changes.sheets, findBoqId))
      try {
        const saved = await saveBill(billId, changes, { authToken, user })
        versionRef.current = saved.version
        if (pending.signature) lastSavedRef.current = pending.signature
        const { sheets, ...summary } = saved
        setBill((current) => ({ ...current, ...summary }))
        onBillChangedRef.current?.(summary)
        setSaveState(pendingRef.current ? { kind: 'pending' } : { kind: 'saved', at: new Date() })
      } catch (error) {
        failed = true
        // Put the changes back (newer edits win) so a retry sends them.
        pendingRef.current = { changes: { ...pending.changes, ...(pendingRef.current?.changes || {}) }, signature: pendingRef.current?.signature ?? pending.signature }
        if (error.status === 409 && error.data?.current_version) {
          conflictRef.current = true
          setSaveState({ kind: 'conflict', currentVersion: error.data.current_version })
        } else {
          setSaveState({ kind: 'error', message: error.message || 'Unable to save.' })
        }
      }
    })()
    inFlightRef.current = run
    await run
    inFlightRef.current = null
    // After a failure the changes wait for Retry (or the next edit) instead of looping.
    if (!failed && pendingRef.current && !conflictRef.current) schedule()
  }, [authToken, billId, builderId, findBoqId, user])

  const schedule = useCallback(() => {
    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => flush(), SAVE_DELAY_MS)
  }, [flush])

  const queue = useCallback(
    (changes, signature) => {
      pendingRef.current = { changes: { ...(pendingRef.current?.changes || {}), ...changes }, signature: signature ?? pendingRef.current?.signature }
      if (conflictRef.current) return
      setSaveState({ kind: 'pending' })
      schedule()
    },
    [schedule]
  )

  const handleSheetsChange = useCallback(
    (sheets, fileName) => {
      if (locked) return
      const storable = toStorableSheets(sheets)
      const signature = contentSignature(storable)
      // The editor reports its sheets once on opening; that is the starting point, not an edit.
      if (baselineRef.current === null && !saveFirstRef.current) {
        baselineRef.current = signature
        return
      }
      saveFirstRef.current = false
      if (signature === (lastSavedRef.current ?? baselineRef.current)) return
      queue({ sheets: storable, ...(fileName ? { file_name: fileName } : {}) }, signature)
    },
    [locked, queue]
  )

  // Save what is waiting when leaving the bill, and warn before closing the tab with unsaved edits.
  useEffect(() => {
    const warn = (event) => {
      if (!pendingRef.current && !inFlightRef.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      clearTimeout(timerRef.current)
      if (pendingRef.current && !conflictRef.current) flush()
    }
  }, [flush])

  const handleBack = async () => {
    await flush()
    onBack()
  }

  const resolveConflict = async (keepMine) => {
    if (!keepMine) {
      await load()
      return
    }
    versionRef.current = saveState.currentVersion
    conflictRef.current = false
    await flush()
  }

  const retry = () => flush()

  const changeStatus = async (status) => {
    let certifiedAmount
    if (status === 'certified') {
      const answer = window.prompt('Amount certified by the client (leave blank if not known yet):', bill.total_with_gst ?? '')
      if (answer === null) return
      certifiedAmount = answer.trim() === '' ? null : Number(answer.replace(/,/g, ''))
      if (certifiedAmount !== null && !Number.isFinite(certifiedAmount)) {
        window.alert('Enter the certified amount as a number.')
        return
      }
    }
    if (status === 'paid' && !window.confirm(`Mark RA ${bill.ra_no} as paid? Paid bills cannot be changed.`)) return
    setBusy(true)
    try {
      await flush()
      if (pendingRef.current) throw new Error('Save the latest changes before changing the status.')
      await setBillStatus(billId, status, { certifiedAmount, authToken, user })
      const record = await getBill(billId, authToken)
      openBill(record)
      const { sheets, ...summary } = record
      onBillChangedRef.current?.(summary)
    } catch (error) {
      window.alert(error.message || 'Unable to change the status.')
    } finally {
      setBusy(false)
    }
  }

  const handleRebuild = async () => {
    if (!rebuildSheets) return
    if (!window.confirm(`Rebuild RA ${bill.ra_no} from the latest project details and BOQ? Changes made in this bill's sheet will be replaced. Previous quantities are filled from the earlier bills.`)) return
    setBusy(true)
    try {
      await flush()
      const fresh = await rebuildSheets()
      const cumulative = await getCumulative(bill.project_id, { beforeRa: bill.ra_no, authToken })
      const sheets = applyPreviousQuantities(builderId, fresh, cumulative.items, bill.ra_no)
      setEditorSheets(sheets)
      setEditorKey((current) => current + 1)
      // The remounted editor's first report becomes the new starting point.
      baselineRef.current = null
      lastSavedRef.current = null
      queue({ sheets })
      await flush()
    } catch (error) {
      window.alert(error.message || 'Unable to rebuild the bill.')
    } finally {
      setBusy(false)
    }
  }

  if (loadError) {
    return (
      <div className="card p-6">
        <p className="text-sm text-rose-700">{loadError}</p>
        <div className="mt-4 flex gap-2">
          <button type="button" onClick={load} className="btn-secondary">
            <RefreshCw size={15} />
            Try again
          </button>
          <button type="button" onClick={onBack} className="btn-secondary">
            <ArrowLeft size={15} />
            All bills
          </button>
        </div>
      </div>
    )
  }

  if (!bill || !editorSheets) return <div className="card px-6 py-10 text-sm text-ink-500">Opening the bill...</div>

  const toolbar = (
    <>
      <button type="button" onClick={handleBack} className="btn-secondary px-3 py-2 text-sm">
        <ArrowLeft size={16} />
        All bills
      </button>
      <span className="text-[15px] font-bold text-ink-950">RA {bill.ra_no}</span>
      <BillStatusPill status={bill.status} />
      {locked ? (
        <span className="inline-flex items-center gap-1 text-[13px] text-ink-500">
          <Lock size={14} />
          Read only
        </span>
      ) : (
        <label className="flex items-center gap-1.5 text-[13px] text-ink-500">
          Bill date
          <input
            type="date"
            className="input h-9 w-[150px] py-1 text-[13px]"
            value={bill.bill_date || ''}
            onChange={(event) => {
              const value = event.target.value || null
              setBill((current) => ({ ...current, bill_date: value }))
              queue({ bill_date: value })
            }}
          />
        </label>
      )}
      <span className="text-[13px] text-ink-500">This bill {money(bill.this_bill_amount)}</span>
      <SaveIndicator state={saveState} onRetry={retry} onResolve={resolveConflict} />
      {NEXT_STATUS_ACTIONS[bill.status].map((action) => (
        <button key={action.status} type="button" onClick={() => changeStatus(action.status)} className={action.secondary ? 'btn-secondary px-3 py-2 text-sm' : 'btn-primary px-3 py-2 text-sm'} disabled={busy}>
          {action.label}
        </button>
      ))}
      {rebuildSheets && !locked ? (
        <button type="button" onClick={handleRebuild} className="btn-secondary px-3 py-2 text-sm" disabled={busy}>
          <RefreshCw size={15} />
          Rebuild
        </button>
      ) : null}
    </>
  )

  return (
    <Suspense fallback={<div className="rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-700">Loading sheet editor...</div>}>
      <InstallationSheetEditor
        key={editorKey}
        initialFile={editorKey === 1 ? initialFile : undefined}
        initialSheets={editorKey === 1 && initialFile ? undefined : editorSheets}
        initialFileName={bill.file_name || ''}
        startFullscreen
        recalculateAcrossSheets
        readOnly={locked}
        onSheetsChange={handleSheetsChange}
        title={`${builderTitle} Bill · RA ${bill.ra_no}`}
        showItemSummary={false}
        toolbar={toolbar}
      />
    </Suspense>
  )
}

function SaveIndicator({ state, onRetry, onResolve }) {
  if (state.kind === 'saving' || state.kind === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 text-[13px] text-ink-500">
        <Loader2 size={14} className="animate-spin" />
        {state.kind === 'saving' ? 'Saving...' : 'Unsaved changes'}
      </span>
    )
  }
  if (state.kind === 'saved') {
    return (
      <span className="inline-flex items-center gap-1 text-[13px] text-emerald-700">
        <Check size={14} />
        Saved
      </span>
    )
  }
  if (state.kind === 'error') {
    return (
      <span className="inline-flex items-center gap-2 text-[13px] text-rose-700">
        <CloudOff size={14} />
        Not saved: {state.message}
        <button type="button" onClick={onRetry} className="font-semibold underline">
          Retry
        </button>
      </span>
    )
  }
  if (state.kind === 'conflict') {
    return (
      <span className="inline-flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-2 py-1 text-[13px] text-amber-800">
        Someone else saved this bill while you were editing.
        <button type="button" onClick={() => onResolve(false)} className="font-semibold underline">
          Load their version
        </button>
        <button type="button" onClick={() => onResolve(true)} className="font-semibold underline">
          Keep mine
        </button>
      </span>
    )
  }
  return null
}

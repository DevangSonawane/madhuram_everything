import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { FileSpreadsheet, FolderInput, Plus, Trash2, Upload } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import BillEditor, { BillStatusPill } from '../components/billing/BillEditor'
import { INSTALLATION_EXCEL_ACCEPT, isSupportedInstallationExcel } from '../lib/installationExcel'
import { buildHiranandaniBillSheets } from '../lib/hiranandaniBill'
import { buildLodhaBillSheets } from '../lib/lodhaBill'
import {
  BILLING_BUILDERS,
  clearSelectedBillingBuilder,
  deleteBillingSheet,
  detectBillingBuilder,
  getSelectedBillingBuilder,
  loadBillingSheet,
  setSelectedBillingBuilder,
} from '../lib/billingSheetStore'
import { API_BASE_URL, createBill, deleteBill, getBill, listBills, updateProjectBillingDetails } from '../lib/billingApi'
import { applyPreviousQuantities, buildBoqIndex, extractBillData, rollBillForward } from '../lib/billWorkbook'

// Builders whose bill format is built into the app; others start from an uploaded Excel.
const BUILT_IN_FORMATS = { hiranandani: buildHiranandaniBillSheets, lodha: buildLodhaBillSheets }

const money = (value) =>
  value == null ? '—' : Number(value).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 })

const today = () => {
  const now = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

async function fetchJson(url, authToken) {
  const response = await fetch(url, {
    headers: {
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
  })
  const text = await response.text()
  const data = text ? JSON.parse(text) : null
  return { response, data }
}

async function fetchProjectDetail(projectId, authToken) {
  const { response, data } = await fetchJson(`${API_BASE_URL}/api/projects/${projectId}`, authToken)
  if (!response.ok) throw new Error(data?.message || data?.detail || `Failed to load project (${response.status}).`)
  return data?.project || data?.data?.project || data?.data || data || {}
}

async function fetchBoqItems(projectId, authToken) {
  const { response, data } = await fetchJson(`${API_BASE_URL}/api/boq/project/${projectId}`, authToken)
  if (response.status === 404) return []
  if (!response.ok) throw new Error(data?.message || data?.detail || `Failed to load BOQ items (${response.status}).`)
  const items = Array.isArray(data) ? data : data?.boqs || data?.data?.boqs || data?.data || data?.items || data?.results || []
  return Array.isArray(items) ? items : []
}

const validBuilder = (value) => (BILLING_BUILDERS.some((entry) => entry.id === value) ? value : '')

export default function Billing() {
  const { id } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const openBillId = searchParams.get('bill')
  const { projects, authToken, user } = useApp()
  const project = projects.find((entry) => String(entry.id) === String(id))
  const name = project?.name || 'Project'

  const [projectDetail, setProjectDetail] = useState(null)
  const [detecting, setDetecting] = useState(true)
  const [chosenBuilder, setChosenBuilder] = useState(() => getSelectedBillingBuilder(id))
  const [bills, setBills] = useState([])
  const [billsLoading, setBillsLoading] = useState(true)
  const [billsError, setBillsError] = useState('')
  const [boqItems, setBoqItems] = useState(null)
  const [pageError, setPageError] = useState('')
  const [working, setWorking] = useState(false)
  const [localRecord, setLocalRecord] = useState(null)
  const [uploadedFile, setUploadedFile] = useState(null)

  // Bills keep the builder they were made in; before the first bill the project decides.
  const builderId =
    validBuilder(bills[bills.length - 1]?.builder) || validBuilder(projectDetail?.builder) || detectBillingBuilder(projectDetail) || chosenBuilder
  const builder = BILLING_BUILDERS.find((entry) => entry.id === builderId)
  const buildSheets = BUILT_IN_FORMATS[builderId]
  const latestBill = bills[0] || null
  const findBoqId = useMemo(() => buildBoqIndex(boqItems), [boqItems])

  // 1. Project details (they name the builder), its BOQ, and its bills.
  useEffect(() => {
    let cancelled = false
    setDetecting(true)
    setPageError('')
    setChosenBuilder(getSelectedBillingBuilder(id))

    fetchProjectDetail(id, authToken)
      .catch(() => ({}))
      .then((detail) => {
        if (!cancelled) setProjectDetail({ ...(project || {}), ...(detail || {}) })
      })
      .finally(() => {
        if (!cancelled) setDetecting(false)
      })
    fetchBoqItems(id, authToken)
      .catch(() => [])
      .then((items) => {
        if (!cancelled) setBoqItems(items)
      })

    return () => {
      cancelled = true
    }
  }, [id, authToken])

  const loadBills = useCallback(async () => {
    setBillsLoading(true)
    setBillsError('')
    try {
      setBills(await listBills(id, authToken))
    } catch (error) {
      setBillsError(
        error.status === 404 ? 'Billing is not available on the server yet. Ask for the billing API to be deployed.' : error.message || 'Unable to load the bills.'
      )
    } finally {
      setBillsLoading(false)
    }
  }, [id, authToken])

  useEffect(() => {
    loadBills()
  }, [loadBills])

  // A bill kept only in this browser from before bills were saved on the server can be imported.
  useEffect(() => {
    let cancelled = false
    setLocalRecord(null)
    if (!builderId || billsLoading || bills.length) return undefined
    loadBillingSheet(id, builderId)
      .catch(() => null)
      .then((record) => {
        if (!cancelled && record?.sheets?.length) setLocalRecord(record)
      })
    return () => {
      cancelled = true
    }
  }, [id, builderId, billsLoading, bills.length])

  const openBill = (billId) => setSearchParams(billId ? { bill: String(billId) } : {})

  const handleChooseBuilder = async (nextBuilderId) => {
    setSelectedBillingBuilder(id, nextBuilderId)
    setChosenBuilder(nextBuilderId)
    try {
      const updated = await updateProjectBillingDetails(id, { builder: nextBuilderId }, { authToken, user })
      setProjectDetail((current) => ({ ...(current || {}), ...updated }))
    } catch {
      // Kept in this browser only until the project can be updated on the server.
    }
  }

  const handleChangeBuilder = async () => {
    clearSelectedBillingBuilder(id)
    setChosenBuilder('')
    if (projectDetail?.builder) {
      try {
        const updated = await updateProjectBillingDetails(id, { builder: '' }, { authToken, user })
        setProjectDetail((current) => ({ ...(current || {}), ...updated }))
      } catch (error) {
        setPageError(error.message || 'Unable to change the builder.')
      }
    }
  }

  const freshSheets = useCallback(async () => {
    const items = boqItems ?? (await fetchBoqItems(id, authToken))
    return buildSheets({ project: projectDetail, boqItems: items })
  }, [authToken, boqItems, buildSheets, id, projectDetail])

  const create = async (payload) => {
    setWorking(true)
    setPageError('')
    try {
      const bill = await createBill({ project_id: Number(id), builder: builderId, bill_date: today(), copy_from_previous: false, ...payload }, { authToken, user })
      await loadBills()
      openBill(bill.bill_id)
      return bill
    } catch (error) {
      setPageError(error.message || 'Unable to create the bill.')
      return null
    } finally {
      setWorking(false)
    }
  }

  const handleStartFirst = async (raNo) => {
    const sheets = applyPreviousQuantities(builderId, await freshSheets(), [], raNo)
    await create({ ra_no: raNo, sheets, ...extractBillData(builderId, sheets, findBoqId) })
  }

  const handleUploadFirst = async (raNo, file) => {
    setUploadedFile(file)
    const bill = await create({ ra_no: raNo, sheets: [] })
    if (!bill) setUploadedFile(null)
  }

  const handleImportLocal = async (raNo) => {
    const bill = await create({ ra_no: raNo, sheets: localRecord.sheets, file_name: localRecord.fileName, ...extractBillData(builderId, localRecord.sheets, findBoqId) })
    if (bill) {
      deleteBillingSheet(id, builderId).catch(() => {})
      setLocalRecord(null)
    }
  }

  const handleStartNext = async () => {
    const raNo = latestBill.ra_no + 1
    if (latestBill.status === 'draft' && !window.confirm(`RA ${latestBill.ra_no} is still a draft. Start RA ${raNo} anyway?`)) return
    setWorking(true)
    try {
      const previous = await getBill(latestBill.bill_id, authToken)
      const sheets = rollBillForward(builderId, previous.sheets, raNo)
      await create({ ra_no: raNo, sheets, file_name: previous.file_name, ...extractBillData(builderId, sheets, findBoqId) })
    } catch (error) {
      setPageError(error.message || 'Unable to start the next bill.')
      setWorking(false)
    }
  }

  const handleDelete = async (bill) => {
    if (!window.confirm(`Delete RA ${bill.ra_no}? This cannot be undone.`)) return
    setWorking(true)
    try {
      await deleteBill(bill.bill_id, { authToken, user })
      await loadBills()
    } catch (error) {
      setPageError(error.message || 'Unable to delete the bill.')
    } finally {
      setWorking(false)
    }
  }

  const handleBillChanged = useCallback((summary) => {
    setBills((current) => current.map((entry) => (entry.bill_id === summary.bill_id ? { ...entry, ...summary } : entry)))
  }, [])

  const headerActions =
    builder && !bills.length && !openBillId ? (
      <button type="button" onClick={handleChangeBuilder} className="btn-secondary">
        Change builder
      </button>
    ) : null

  let content
  if (detecting || billsLoading) {
    content = <div className="card px-6 py-10 text-sm text-ink-500">Loading project details...</div>
  } else if (billsError) {
    content = (
      <div className="card p-6">
        <p className="text-sm text-rose-700">{billsError}</p>
        <button type="button" onClick={loadBills} className="btn-secondary mt-4">
          Try again
        </button>
      </div>
    )
  } else if (!builder) {
    content = <BuilderPicker onChoose={handleChooseBuilder} />
  } else if (openBillId) {
    content = (
      <BillEditor
        key={openBillId}
        billId={openBillId}
        builderId={builderId}
        builderTitle={builder.title}
        authToken={authToken}
        user={user}
        findBoqId={findBoqId}
        rebuildSheets={buildSheets ? freshSheets : null}
        initialFile={uploadedFile}
        saveFirstChange={Boolean(uploadedFile)}
        onBack={() => {
          setUploadedFile(null)
          openBill(null)
          loadBills()
        }}
        onBillChanged={handleBillChanged}
      />
    )
  } else if (!bills.length) {
    content = (
      <StartBilling
        builder={builder}
        builtIn={Boolean(buildSheets)}
        localRecord={localRecord}
        working={working}
        onStart={handleStartFirst}
        onUpload={handleUploadFirst}
        onImportLocal={handleImportLocal}
      />
    )
  } else {
    content = <BillList bills={bills} working={working} onOpen={openBill} onStartNext={handleStartNext} onDelete={handleDelete} />
  }

  return (
    <div className="mx-auto max-w-[1840px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: name, to: `/projects/${id}` },
          { label: 'Billing' },
        ]}
        title={builder ? `Billing · ${builder.title}` : 'Billing'}
        actions={headerActions}
      />

      {pageError ? <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{pageError}</div> : null}
      {content}
    </div>
  )
}

function BuilderPicker({ onChoose }) {
  return (
    <div className="card p-6">
      <h2 className="text-[18px] font-bold text-ink-950">Which builder is this project for?</h2>
      <p className="mt-1 text-[14px] text-ink-500">The project details don't name the developer, so pick it once and the bills open in that builder's format.</p>
      <div className="mt-5 grid gap-3 md:grid-cols-3">
        {BILLING_BUILDERS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => onChoose(entry.id)}
            className="rounded-[14px] border border-canvas-200 bg-white px-5 py-5 text-left transition hover:border-brand-400 hover:shadow-[0_10px_24px_rgba(59,130,246,0.12)]"
          >
            <h3 className="text-[16px] font-bold text-ink-950">{entry.title}</h3>
          </button>
        ))}
      </div>
    </div>
  )
}

function StartBilling({ builder, builtIn, localRecord, working, onStart, onUpload, onImportLocal }) {
  const [raNo, setRaNo] = useState('1')
  const [dragActive, setDragActive] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const inputRef = useRef(null)
  const ra = Number(raNo)
  const raValid = Number.isInteger(ra) && ra > 0

  const handleFile = (file) => {
    if (!file) return
    if (!isSupportedInstallationExcel(file)) {
      setUploadError('Please upload an Excel file (.xlsx, .xls) or a .csv file.')
      return
    }
    setUploadError('')
    if (raValid) onUpload(ra, file)
  }

  return (
    <div className="card p-6">
      <h2 className="text-[18px] font-bold text-ink-950">Start billing</h2>
      <p className="mt-1 text-[14px] text-ink-500">
        No bills yet for this project. If earlier RA bills were sent outside the app, start from the next RA number and enter the previous quantities in its sheet —
        later bills carry them forward.
      </p>
      <label className="mt-5 flex w-fit items-center gap-3 text-[14px] font-semibold text-ink-900">
        First RA number
        <input type="number" min="1" step="1" className="input h-10 w-24" value={raNo} onChange={(event) => setRaNo(event.target.value)} />
      </label>
      {!raValid ? <p className="mt-2 text-[13px] text-rose-700">Enter a whole number, 1 or more.</p> : null}

      {localRecord ? (
        <div className="mt-5 flex flex-col gap-3 rounded-[14px] border border-amber-200 bg-amber-50 px-5 py-4 md:flex-row md:items-center md:justify-between">
          <p className="text-[14px] text-amber-900">
            A {builder.title} bill saved in this browser earlier was found{localRecord.updatedAt ? ` (last saved ${new Date(localRecord.updatedAt).toLocaleString('en-IN')})` : ''}.
            Import it so everyone can see it.
          </p>
          <button type="button" className="btn-primary shrink-0" disabled={working || !raValid} onClick={() => onImportLocal(ra)}>
            <FolderInput size={15} />
            Import as RA {raValid ? ra : ''}
          </button>
        </div>
      ) : null}

      {builtIn ? (
        <div className="mt-5">
          <button type="button" className="btn-primary" disabled={working || !raValid} onClick={() => onStart(ra)}>
            <Plus size={15} />
            {working ? 'Creating...' : `Create RA ${raValid ? ra : ''} in ${builder.title} format`}
          </button>
          <p className="mt-2 text-[13px] text-ink-500">Built from the project details and BOQ.</p>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && inputRef.current?.click()}
          onDragOver={(event) => {
            event.preventDefault()
            setDragActive(true)
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(event) => {
            event.preventDefault()
            setDragActive(false)
            handleFile(event.dataTransfer.files?.[0])
          }}
          className={`mt-5 flex cursor-pointer flex-col items-center justify-center gap-3 rounded-[18px] border-2 border-dashed px-6 py-14 text-center transition ${
            dragActive ? 'border-brand-400 bg-brand-50' : 'border-canvas-200 bg-canvas-50 hover:border-brand-400 hover:bg-brand-50/50'
          }`}
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-600">
            <FileSpreadsheet size={24} />
          </div>
          <div>
            <p className="text-[16px] font-bold text-ink-950">Drag and drop the {builder.title} billing Excel here</p>
            <p className="mt-1 text-[14px] text-ink-500">or click to browse — .xlsx, .xls or .csv. It becomes RA {raValid ? ra : ''} of this project.</p>
          </div>
          <span className="btn-primary">
            <Upload size={15} />
            {working ? 'Creating...' : 'Upload Excel'}
          </span>
          <input
            ref={inputRef}
            type="file"
            accept={INSTALLATION_EXCEL_ACCEPT}
            className="hidden"
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => {
              handleFile(event.target.files?.[0])
              event.target.value = ''
            }}
          />
        </div>
      )}
      {uploadError ? <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{uploadError}</div> : null}
    </div>
  )
}

function BillList({ bills, working, onOpen, onStartNext, onDelete }) {
  const latest = bills[0]
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-canvas-200 px-5 py-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-[18px] font-bold text-ink-950">RA bills</h2>
          <p className="text-[14px] text-ink-500">
            Cumulative billed {money(latest.cumulative_amount)} over {bills.length} bill{bills.length === 1 ? '' : 's'}.
          </p>
        </div>
        <button type="button" onClick={onStartNext} className="btn-primary" disabled={working}>
          <Plus size={15} />
          {working ? 'Starting...' : `Start RA ${latest.ra_no + 1}`}
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-[14px]">
          <thead className="bg-canvas-50 text-[12px] font-semibold uppercase tracking-[0.06em] text-ink-500">
            <tr>
              <th className="px-5 py-3">RA</th>
              <th className="px-3 py-3">Bill date</th>
              <th className="px-3 py-3">Status</th>
              <th className="px-3 py-3 text-right">This bill</th>
              <th className="px-3 py-3 text-right">With GST</th>
              <th className="px-3 py-3 text-right">Cumulative</th>
              <th className="px-3 py-3">Last saved</th>
              <th className="px-5 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-canvas-200">
            {bills.map((bill) => (
              <tr key={bill.bill_id} className="cursor-pointer hover:bg-canvas-50" onClick={() => onOpen(bill.bill_id)}>
                <td className="px-5 py-3 font-bold text-ink-950">
                  RA {bill.ra_no}
                  {bill.is_final ? <span className="ml-2 text-[12px] font-semibold text-ink-500">Final</span> : null}
                </td>
                <td className="px-3 py-3 text-ink-700">{bill.bill_date ? new Date(`${bill.bill_date}T00:00:00`).toLocaleDateString('en-IN') : '—'}</td>
                <td className="px-3 py-3">
                  <BillStatusPill status={bill.status} />
                </td>
                <td className="px-3 py-3 text-right tabular-nums">{money(bill.this_bill_amount)}</td>
                <td className="px-3 py-3 text-right tabular-nums">{money(bill.total_with_gst)}</td>
                <td className="px-3 py-3 text-right tabular-nums">{money(bill.cumulative_amount)}</td>
                <td className="px-3 py-3 text-[13px] text-ink-500">
                  {bill.updated_at ? new Date(bill.updated_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—'}
                  {bill.updated_by_name || bill.created_by_name ? <span className="block">by {bill.updated_by_name || bill.created_by_name}</span> : null}
                </td>
                <td className="px-5 py-3 text-right">
                  {bill === latest && bill.status === 'draft' ? (
                    <button
                      type="button"
                      className="btn-secondary px-2.5 py-1.5 text-[13px]"
                      disabled={working}
                      aria-label={`Delete RA ${bill.ra_no}`}
                      onClick={(event) => {
                        event.stopPropagation()
                        onDelete(bill)
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { BadgeCheck, Copy, Eye, FileText, MoreHorizontal, Pencil, Search, ShieldAlert, Trash2, Truck, TruckIcon } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import Modal from '../components/Modal'
import PageHeader from '../components/PageHeader'
import RecordHistoryPanel from '../components/RecordHistoryPanel'
import { toDateFilterValue } from '../lib/dateFilters'
import { localDateKey } from '../lib/dates'

const API_BASE_URL = 'https://api.madhuram.enterprises'

function formatDate(value) {
  if (!value) return '-'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return String(value)
  return parsed.toLocaleDateString('en-GB')
}

function getActorName(value) {
  if (!value) return '-'
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim() || '-'
  if (typeof value !== 'object') return String(value)
  const name = value.name || value.user_name || value.full_name || [value.first_name, value.last_name].filter(Boolean).join(' ') || value.username || value.email || value.id || value.user_id
  return name ? String(name) : '-'
}

function normalizeDc(entry, index) {
  const items = Array.isArray(entry?.items)
    ? entry.items
    : Array.isArray(entry?.dc_items)
      ? entry.dc_items
      : Array.isArray(entry?.line_items)
        ? entry.line_items
        : []

  return {
    id: entry?.id || entry?.dc_id || entry?.challan_id || `dc-${index + 1}`,
    challanNo:
      entry?.challan_no ||
      entry?.dc_no ||
      entry?.dc_number ||
      entry?.challan_number ||
      entry?.number ||
      `DC-${entry?.id || entry?.dc_id || index + 1}`,
    date: entry?.challan_date || entry?.date || entry?.created_at || entry?.updated_at || '',
    poNo:
      entry?.po_no ||
      entry?.po_number ||
      entry?.purchase_order_no ||
      entry?.order_no ||
      entry?.po ||
      '-',
    counts: entry?.item_count ?? items.length,
    status: entry?.status || 'Pending Verification',
    mir: entry?.mir_no || entry?.mir || '-',
    invoiceNumber: entry?.invoice_number || entry?.invoice_no || '-',
    invoiceUpload: entry?.invoice_upload || entry?.invoice_path || entry?.invoice_file || entry?.invoice_url || '',
    updatedAt: entry?.updated_at || '',
    createdBy: getActorName(entry?.created_by_name ?? entry?.created_by?.name ?? entry?.created_by ?? entry?.createdBy),
    updatedBy: getActorName(entry?.updated_by_name ?? entry?.updated_by?.name ?? entry?.updated_by ?? entry?.updatedBy),
    raw: entry,
  }
}

function resolveInvoiceUrl(path) {
  const value = String(path || '').trim()
  if (!value) return ''
  if (/^https?:\/\//i.test(value)) return value
  return `${API_BASE_URL}${value.startsWith('/') ? value : `/${value}`}`
}

function resolveInvoiceName(path) {
  const value = String(path || '').trim()
  if (!value) return ''
  return value.split('/').filter(Boolean).pop() || value
}

function getChallanPoId(entry) {
  return (
    entry?.raw?.po_id ||
    entry?.raw?.purchase_order_id ||
    entry?.raw?.po?.id ||
    entry?.raw?.purchase_order?.id ||
    ''
  )
}

function extractChallanItems(entry) {
  return Array.isArray(entry?.raw?.items)
    ? entry.raw.items
    : Array.isArray(entry?.raw?.dc_items)
      ? entry.raw.dc_items
      : Array.isArray(entry?.raw?.line_items)
        ? entry.raw.line_items
        : Array.isArray(entry?.raw?.challan_items)
          ? entry.raw.challan_items
          : []
}

function StatusPill({ status }) {
  const normalized = String(status || 'Pending')
  const lower = normalized.toLowerCase()
  const verified = lower.includes('verified')

  return (
    <span
      className={`inline-flex items-center rounded-full border px-3 py-1 text-sm font-semibold ${
        verified ? 'border-emerald-200 bg-emerald-100 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-700'
      }`}
    >
      {normalized}
    </span>
  )
}

export default function DeliveryChallans() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { projects, authToken, hasFunctionAccess } = useApp()
  const canCreateChallan = hasFunctionAccess('challan_create', 'create_challan', 'delivery_challan_create', 'create_delivery_challan', 'dc_create')
  const canEditChallan = hasFunctionAccess('challan_edit', 'edit_challan', 'delivery_challan_edit', 'edit_delivery_challan', 'dc_edit')
  const canDeleteChallan = hasFunctionAccess('challan_delete', 'delete_challan', 'delivery_challan_delete', 'delete_delivery_challan', 'dc_delete')
  const project = projects.find((entry) => String(entry.id) === String(id))
  const projectName = project?.name || 'Project'
  const [query, setQuery] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [challans, setChallans] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [openMenu, setOpenMenu] = useState(null)
  const [menuPosition, setMenuPosition] = useState(null)
  const [selectedChallan, setSelectedChallan] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [challanPendingDelete, setChallanPendingDelete] = useState(null)
  const [deleteLoadingId, setDeleteLoadingId] = useState('')
  const menuRef = useRef(null)

  const loadChallans = async () => {
    if (!id) return
    setLoading(true)
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/dc/project/${id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (response.status === 404) {
        setChallans([])
        return
      }

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load delivery challans (${response.status}).`)
      }

      const source = Array.isArray(data)
        ? data
        : data?.delivery_challans || data?.dcs || data?.dc || data?.data?.delivery_challans || data?.data || data?.items || []

      setChallans((Array.isArray(source) ? source : []).map(normalizeDc))
    } catch (nextError) {
      setError(nextError.message || 'Unable to load delivery challans.')
      setChallans([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadChallans()
  }, [id, authToken])

  useEffect(() => {
    if (openMenu === null) return undefined

    const handlePointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setOpenMenu(null)
        setMenuPosition(null)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [openMenu])

  const filteredChallans = useMemo(() => {
    const term = query.trim().toLowerCase()
    return challans
      .filter((entry) => {
        const matchesQuery =
          !term ||
          [entry?.challanNo, entry?.poNo, entry?.status, entry?.mir]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(term))
        const matchesDate = !dateFilter || toDateFilterValue(entry.date) === dateFilter
        return matchesQuery && matchesDate
      })
      .sort((a, b) => {
        const aDate = new Date(a.date || a.updatedAt).getTime()
        const bDate = new Date(b.date || b.updatedAt).getTime()
        return (Number.isNaN(bDate) ? 0 : bDate) - (Number.isNaN(aDate) ? 0 : aDate)
      })
  }, [query, challans, dateFilter])

  const pendingVerification = filteredChallans.filter((entry) => !String(entry?.status || '').toLowerCase().includes('verified')).length
  const todayKey = localDateKey(new Date())
  const verifiedToday = filteredChallans.filter((entry) => {
    const statusVerified = String(entry?.status || '').toLowerCase().includes('verified')
    const entryDate = localDateKey(entry?.date)
    return statusVerified && entryDate === todayKey
  }).length
  const totalDeliveries = filteredChallans.length

  const toggleActionMenu = (index, event) => {
    if (openMenu === index) {
      setOpenMenu(null)
      setMenuPosition(null)
      return
    }

    const rect = event.currentTarget.getBoundingClientRect()
    const menuWidth = 220
    const menuHeight = 120
    const viewportPadding = 16
    const showAbove = rect.bottom + menuHeight > window.innerHeight - viewportPadding

    setOpenMenu(index)
    setMenuPosition({
      top: showAbove ? rect.top - menuHeight - 8 : rect.bottom + 8,
      left: Math.min(window.innerWidth - menuWidth - viewportPadding, Math.max(viewportPadding, rect.right - menuWidth + rect.width)),
    })
  }

  const closeActionMenu = () => {
    setOpenMenu(null)
    setMenuPosition(null)
  }

  const handleViewChallan = async (challan) => {
    if (!challan?.id) return

    setSelectedChallan(challan)
    setDetailLoading(true)
    setDetailError('')
    closeActionMenu()

    try {
      const response = await fetch(`${API_BASE_URL}/api/dc/${challan.id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load delivery challan (${response.status}).`)
      }

      const source = data?.delivery_challan || data?.dc || data?.data?.delivery_challan || data?.data || data
      setSelectedChallan(normalizeDc(source || {}, 0))
    } catch (nextError) {
      setDetailError(nextError.message || 'Unable to load delivery challan details.')
    } finally {
      setDetailLoading(false)
    }
  }

  const openDeleteConfirm = (challan) => {
    if (!canDeleteChallan) return
    setChallanPendingDelete(challan)
    closeActionMenu()
  }

  const handleDeleteChallan = async (challanId) => {
    if (!challanId) return

    setDeleteLoadingId(String(challanId))
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/dc/${challanId}`, {
        method: 'DELETE',
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to delete delivery challan (${response.status}).`)
      }

      setChallanPendingDelete(null)
      await loadChallans()
    } catch (nextError) {
      setError(nextError.message || 'Unable to delete delivery challan.')
    } finally {
      setDeleteLoadingId('')
    }
  }

  const handleCreateMir = (challan) => {
    if (!challan?.id) return

    const params = new URLSearchParams()
    params.set('challanId', String(challan.id))

    const poId = getChallanPoId(challan)
    if (poId) {
      params.set('poId', String(poId))
    }

    navigate(`/projects/${id}/mir/new?${params.toString()}`)
  }

  const handleDuplicateChallan = (challan) => {
    if (!canCreateChallan) return
    if (!challan?.id) return
    closeActionMenu()
    navigate(`/projects/${id}/delivery-challans/new?challanId=${challan.id}&mode=duplicate`)
  }

  const handleEditChallan = (challan) => {
    if (!canEditChallan) return
    if (!challan?.id) return
    closeActionMenu()
    navigate(`/projects/${id}/delivery-challans/new?challanId=${challan.id}&mode=edit`)
  }

  return (
    <div className="mx-auto max-w-[1320px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: projectName, to: `/projects/${id}` },
          { label: 'Challans' },
        ]}
        title="Delivery Challans"
        description="Create and track delivery challans."
        actions={
          canCreateChallan ? (
            <button type="button" onClick={() => navigate(`/projects/${id}/delivery-challans/new`)} className="btn-primary">
              <Truck size={15} />
              Record New Delivery
            </button>
          ) : null
        }
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[14px] text-ink-700">Pending Verification</p>
              <p className="mt-3 text-[32px] font-bold leading-none text-ink-950">{pendingVerification}</p>
            </div>
            <ShieldAlert size={18} className="text-amber-500" />
          </div>
        </div>
        <div className="card p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[14px] text-ink-700">Verified Today</p>
              <p className="mt-3 text-[32px] font-bold leading-none text-ink-950">{verifiedToday}</p>
            </div>
            <BadgeCheck size={18} className="text-emerald-500" />
          </div>
        </div>
        <div className="card p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[14px] text-ink-700">Total Deliveries</p>
              <p className="mt-3 text-[32px] font-bold leading-none text-ink-950">{totalDeliveries}</p>
            </div>
            <TruckIcon size={18} className="text-ink-500" />
          </div>
        </div>
      </div>

      <section className="card mt-7 overflow-hidden">
        <div className="flex flex-col gap-4 border-b border-canvas-200 p-6 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-[20px] font-bold text-ink-950">Challan History</h2>
          </div>
          <div className="flex w-full flex-col gap-3 md:w-auto md:flex-row">
            <div className="relative w-full md:w-[330px]">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                className="input h-11 pl-10 text-[14px]"
                placeholder="Search challan no, PO no..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <input type="date" className="input h-11 text-[14px] md:w-[220px]" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} />
          </div>
        </div>

        {error ? <div className="border-b border-canvas-200 bg-rose-50 px-6 py-3 text-sm text-rose-700">{error}</div> : null}

        <div className="p-6 pt-5">
          <div className="overflow-hidden rounded-[18px] border border-canvas-200">
            <div className="overflow-auto">
              <table className="min-w-full border-collapse">
                <thead>
                  <tr className="bg-canvas-50">
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Challan No</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Date</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Created By</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Updated</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Updated By</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">PO No</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Counts</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Status</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">MIR</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-right text-[13px] font-semibold text-ink-500">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={10} className="px-5 py-6 text-[15px] text-ink-500">
                        Loading delivery challans...
                      </td>
                    </tr>
                  ) : filteredChallans.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-5 py-6 text-[15px] text-ink-500">
                        {dateFilter || query ? 'No delivery challans match the current filters.' : 'No delivery challans found.'}
                      </td>
                    </tr>
                  ) : (
                    filteredChallans.map((entry) => (
                      <tr key={entry.id}>
                        <td className="border-b border-canvas-200 px-5 py-4 text-[14px] font-semibold text-ink-950">{entry.challanNo}</td>
                        <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{formatDate(entry.date)}</td>
                        <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{entry.createdBy}</td>
                        <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{formatDate(entry.updatedAt)}</td>
                        <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{entry.updatedBy}</td>
                        <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{entry.poNo}</td>
                        <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{entry.counts}</td>
                        <td className="border-b border-canvas-200 px-5 py-4">
                          <StatusPill status={entry.status} />
                        </td>
                        <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">
                          <button type="button" className="btn-secondary btn-sm px-4 py-2 text-[13px]" onClick={() => handleCreateMir(entry)}>
                            Create MIR
                          </button>
                        </td>
                        <td className="border-b border-canvas-200 px-5 py-4 text-right">
                          <button
                            type="button"
                            onClick={(event) => toggleActionMenu(filteredChallans.findIndex((item) => item.id === entry.id), event)}
                            className="inline-flex h-11 w-11 items-center justify-center rounded-[14px] border border-canvas-200 bg-white text-ink-700 shadow-[0_6px_16px_rgba(15,23,42,0.06)] transition hover:border-brand-200 hover:text-brand-700"
                          >
                            <MoreHorizontal size={18} />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {openMenu !== null && menuPosition ? (
        <div
          ref={menuRef}
          className="fixed z-50 min-w-[220px] overflow-hidden rounded-[18px] border border-canvas-200 bg-white shadow-[0_20px_45px_rgba(15,23,42,0.16)]"
          style={{ top: menuPosition.top, left: menuPosition.left }}
        >
          <button
            type="button"
            onClick={() => handleViewChallan(filteredChallans[openMenu])}
            className="flex w-full items-center gap-3 px-5 py-3 text-left text-[15px] font-medium text-ink-800 transition hover:bg-canvas-50"
          >
            <Eye size={18} />
            View
          </button>
          {canEditChallan && (
            <button
              type="button"
              onClick={() => handleEditChallan(filteredChallans[openMenu])}
              className="flex w-full items-center gap-3 border-t border-canvas-200 px-5 py-3 text-left text-[15px] font-medium text-ink-800 transition hover:bg-canvas-50"
            >
              <Pencil size={18} />
              Edit
            </button>
          )}
          {canCreateChallan && (
            <button
              type="button"
              onClick={() => handleDuplicateChallan(filteredChallans[openMenu])}
              className="flex w-full items-center gap-3 border-t border-canvas-200 px-5 py-3 text-left text-[15px] font-medium text-ink-800 transition hover:bg-canvas-50"
            >
              <Copy size={18} />
              Duplicate
            </button>
          )}
          {canDeleteChallan && (
            <button
              type="button"
              onClick={() => openDeleteConfirm(filteredChallans[openMenu])}
              className="flex w-full items-center gap-3 border-t border-canvas-200 px-5 py-3 text-left text-[15px] font-medium text-rose-600 transition hover:bg-rose-50"
            >
              <Trash2 size={18} />
              Delete
            </button>
          )}
        </div>
      ) : null}

      <Modal
        open={Boolean(selectedChallan)}
        onClose={() => setSelectedChallan(null)}
        title={selectedChallan?.challanNo || 'Delivery Challan'}
        description="Challan details from the current project record."
        width="max-w-3xl"
      >
        {selectedChallan ? (
          <div className="space-y-6">
            {detailError ? <div className="rounded-[14px] border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">{detailError}</div> : null}
            {detailLoading ? <div className="rounded-[14px] border border-brand-100 bg-brand-50 px-4 py-3 text-[13px] text-brand-700">Loading challan details...</div> : null}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Challan No</p>
                <p className="mt-2 text-[16px] font-semibold text-ink-950">{selectedChallan.challanNo || '-'}</p>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Date</p>
                <p className="mt-2 text-[16px] font-semibold text-ink-950">{formatDate(selectedChallan.date)}</p>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Created By</p>
                <p className="mt-2 text-[16px] font-semibold text-ink-950">{selectedChallan.createdBy}</p>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Updated By</p>
                <p className="mt-2 text-[16px] font-semibold text-ink-950">{selectedChallan.updatedBy}</p>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">PO ID</p>
                <p className="mt-2 text-[16px] font-semibold text-ink-950">{getChallanPoId(selectedChallan) || '-'}</p>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Counts</p>
                <p className="mt-2 text-[16px] font-semibold text-ink-950">{selectedChallan.counts || 0}</p>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Invoice Number</p>
                <p className="mt-2 text-[16px] font-semibold text-ink-950">
                  {selectedChallan.raw?.invoice_number || selectedChallan.raw?.invoice_no || selectedChallan.invoiceNumber || '-'}
                </p>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Status</p>
                <div className="mt-2">
                  <StatusPill status={selectedChallan.status} />
                </div>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">MIR</p>
                <p className="mt-2 text-[16px] font-semibold text-ink-950">{selectedChallan.mir || '-'}</p>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3 md:col-span-2">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Invoice Upload</p>
                {selectedChallan.raw?.invoice_upload || selectedChallan.raw?.invoice_path || selectedChallan.raw?.invoice_file || selectedChallan.raw?.invoice_url ? (
                  <div className="mt-2 flex items-center gap-3">
                    <FileText size={16} className="text-brand-600" />
                    <a
                      href={resolveInvoiceUrl(selectedChallan.raw?.invoice_upload || selectedChallan.raw?.invoice_path || selectedChallan.raw?.invoice_file || selectedChallan.raw?.invoice_url)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[14px] font-semibold text-brand-700 hover:text-brand-800"
                    >
                      {resolveInvoiceName(selectedChallan.raw?.invoice_upload || selectedChallan.raw?.invoice_path || selectedChallan.raw?.invoice_file || selectedChallan.raw?.invoice_url) || 'View Invoice'}
                    </a>
                  </div>
                ) : (
                  <p className="mt-2 text-[16px] font-semibold text-ink-950">-</p>
                )}
              </div>
            </div>

            <div className="overflow-hidden rounded-[18px] border border-canvas-200">
              <div className="border-b border-canvas-200 px-4 py-4">
                <h3 className="text-[14px] font-semibold text-ink-900">Items List</h3>
                <p className="mt-1 text-[12px] text-ink-500">All items recorded in this delivery challan.</p>
              </div>
              <div className="overflow-auto">
                <table className="min-w-full border-collapse">
                  <thead>
                    <tr className="bg-canvas-50">
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Item No</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Name</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Description</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Specification</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Brand Name</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Qty</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Unit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {extractChallanItems(selectedChallan).length ? (
                      extractChallanItems(selectedChallan).map((item, index) => (
                        <tr key={`${selectedChallan.id}-item-${index}`}>
                          <td className="border-b border-canvas-200 px-4 py-3 text-[13px] text-ink-800">
                            {item?.item_no || item?.itemNo || item?.boq_item_code || '-'}
                          </td>
                          <td className="border-b border-canvas-200 px-4 py-3 text-[13px] text-ink-800">
                            {item?.name || item?.item_name || item?.material_name || '-'}
                          </td>
                          <td className="border-b border-canvas-200 px-4 py-3 text-[13px] text-ink-700">
                            {item?.description || item?.material_description || '-'}
                          </td>
                          <td className="border-b border-canvas-200 px-4 py-3 text-[13px] text-ink-700">
                            {item?.specification || item?.specifications || item?.spec || '-'}
                          </td>
                          <td className="border-b border-canvas-200 px-4 py-3 text-[13px] text-ink-700">
                            {item?.brand_name || item?.make || item?.brand || '-'}
                          </td>
                          <td className="border-b border-canvas-200 px-4 py-3 text-[13px] text-ink-800">
                            {item?.quantity ?? item?.qty ?? item?.issued_qty ?? '-'}
                          </td>
                          <td className="border-b border-canvas-200 px-4 py-3 text-[13px] text-ink-800">
                            {item?.unit || item?.uom || item?.UOM || '-'}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={7} className="px-4 py-6 text-center text-[13px] text-ink-500">
                          No challan items found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <RecordHistoryPanel
              authToken={authToken}
              section="dc"
              entityType="dc"
              recordId={selectedChallan.id}
              source={selectedChallan.raw}
            />
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(challanPendingDelete)}
        onClose={() => {
          if (!deleteLoadingId) setChallanPendingDelete(null)
        }}
        title="Delete Delivery Challan"
        description={`Are you sure you want to delete ${challanPendingDelete?.challanNo || 'this delivery challan'}? This action cannot be undone.`}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" onClick={() => setChallanPendingDelete(null)} className="btn-secondary" disabled={Boolean(deleteLoadingId)}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleDeleteChallan(challanPendingDelete?.id)}
              className="btn-danger"
              disabled={Boolean(deleteLoadingId)}
            >
              {deleteLoadingId ? 'Deleting…' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

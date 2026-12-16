import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { CheckCircle2, Download, Edit3, Eye, MoreHorizontal, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useApp } from '../context/AppContext'
import Modal from '../components/Modal'
import PageHeader from '../components/PageHeader'
import EmptyState from '../components/EmptyState'
import RecordHistoryPanel from '../components/RecordHistoryPanel'
import { toDateFilterValue } from '../lib/dateFilters'
import { downloadVendorComparisonExcel } from '../lib/vendorComparisonExcel'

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

function normalizeVendorComparison(entry, index) {
  const pricelist = Array.isArray(entry?.pricelist)
    ? entry.pricelist
    : Array.isArray(entry?.price_list)
      ? entry.price_list
      : Array.isArray(entry?.items)
        ? entry.items
        : []
  const prSource = entry?.pr || entry?.purchase_request || entry?.purchaseRequest || entry?.raw?.pr || entry?.raw?.purchase_request || {}
  const resolvedPrNo =
    entry?.pr_no ||
    entry?.pr_number ||
    entry?.prNo ||
    prSource?.pr_number ||
    prSource?.pr_no ||
    prSource?.number ||
    prSource?.prNo ||
    '-'
  const vendorList = Array.isArray(entry?.vendorlist) ? entry.vendorlist : Array.isArray(entry?.vendor_list) ? entry.vendor_list : []
  const approvedVendorValue = entry?.approved_vendor || entry?.approved_vendor_id || entry?.vendor_id || null
  const approvedVendorId = typeof approvedVendorValue === 'object'
    ? approvedVendorValue?.id || approvedVendorValue?.vendor_id
    : approvedVendorValue
  const approvedVendorFromList = vendorList.find((vendor) => String(vendor?.vendor_id || vendor?.id || '') === String(approvedVendorId))
  const approvedVendorObject = typeof approvedVendorValue === 'object' ? approvedVendorValue : entry?.approved_vendor_details

  return {
    id: entry?.id || entry?.comparison_id || `comparison-${index + 1}`,
    projectId: String(entry?.project_id || entry?.projectId || ''),
    prNo: resolvedPrNo,
    approvedVendorName:
      entry?.approved_vendor_name ||
      entry?.vendor_name ||
      approvedVendorObject?.vendor_name ||
      approvedVendorObject?.name ||
      approvedVendorFromList?.vendor_name ||
      approvedVendorFromList?.name ||
      '-',
    approvedVendorId,
    itemCount: pricelist.length,
    totalAmount: pricelist.reduce((sum, item) => sum + (Number(item?.amount) || 0), 0),
    status: entry?.status || (entry?.approved_vendor ? 'Submitted' : 'Draft'),
    createdAt: entry?.created_at || entry?.date || entry?.updated_at || '',
    updatedAt: entry?.updated_at || '',
    createdBy: getActorName(entry?.created_by_name ?? entry?.created_by?.name ?? entry?.created_by ?? entry?.createdBy),
    updatedBy: getActorName(entry?.updated_by_name ?? entry?.updated_by?.name ?? entry?.updated_by ?? entry?.updatedBy),
    raw: entry,
  }
}

function normalizeVendorChoices(rawComparison) {
  const vendorList = Array.isArray(rawComparison?.vendorlist)
    ? rawComparison.vendorlist
    : Array.isArray(rawComparison?.vendor_list)
      ? rawComparison.vendor_list
      : []

  if (vendorList.length) {
    return vendorList
      .map((entry, index) => ({
        id: String(entry?.vendor_id || entry?.id || `vendor-${index + 1}`),
        name: entry?.vendor_name || entry?.name || `Vendor ${index + 1}`,
        pricelist: Array.isArray(entry?.pricelist) ? entry.pricelist : [],
      }))
      .filter((entry) => entry.pricelist.length)
  }

  const pricelist = Array.isArray(rawComparison?.pricelist)
    ? rawComparison.pricelist
    : Array.isArray(rawComparison?.price_list)
      ? rawComparison.price_list
      : []

  const grouped = new Map()
  pricelist.forEach((item, index) => {
    const vendorId = String(item?.vendor_id || item?.vendorId || item?.vendor_name || item?.vendorName || `vendor-${index + 1}`)
    const vendorName = item?.vendor_name || item?.vendorName || `Vendor ${index + 1}`
    if (!grouped.has(vendorId)) {
      grouped.set(vendorId, {
        id: vendorId,
        name: vendorName,
        pricelist: [],
      })
    }
    grouped.get(vendorId).pricelist.push(item)
  })

  return Array.from(grouped.values()).filter((entry) => entry.pricelist.length)
}

function extractComparisonPricelist(rawComparison) {
  if (Array.isArray(rawComparison?.pricelist)) return rawComparison.pricelist
  if (Array.isArray(rawComparison?.price_list)) return rawComparison.price_list
  if (Array.isArray(rawComparison?.vendorlist)) {
    return rawComparison.vendorlist.flatMap((vendor) =>
      (Array.isArray(vendor?.pricelist) ? vendor.pricelist : []).map((item) => ({
        ...item,
        vendor_name: item?.vendor_name || vendor?.vendor_name || '-',
      }))
    )
  }
  return []
}

function StatusPill({ status }) {
  const normalized = String(status || 'Draft')
  const isSubmitted = normalized.toLowerCase().includes('submit')
  return (
    <span
      className={`inline-flex items-center rounded-full border px-3 py-1 text-sm font-semibold ${
        isSubmitted
          ? 'border-emerald-200 bg-emerald-100 text-emerald-800'
          : 'border-amber-200 bg-amber-50 text-amber-700'
      }`}
    >
      {normalized}
    </span>
  )
}

function isComparisonFinalized(comparison) {
  if (!comparison) return false
  const status = String(comparison?.status || '').toLowerCase()
  return status.includes('submit') || Boolean(comparison?.approvedVendorId || comparison?.raw?.approved_vendor || comparison?.raw?.approved_vendor_id)
}

export default function VendorComparison() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { projects, authToken, hasFunctionAccess } = useApp()
  const canAddVendorComparison = true
  const canEditVendorComparison = hasFunctionAccess(
    'vendor_comparison_edit',
    'edit_vendor_comparison',
    'vendor_comparisons_edit'
  )
  const project = projects.find((entry) => String(entry.id) === String(id))
  const name = project?.name || 'Project'

  const [comparisons, setComparisons] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [openMenu, setOpenMenu] = useState(null)
  const [menuPosition, setMenuPosition] = useState(null)
  const [selectedComparison, setSelectedComparison] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [comparisonPendingDelete, setComparisonPendingDelete] = useState(null)
  const [deleteLoadingId, setDeleteLoadingId] = useState('')
  const [approvalComparison, setApprovalComparison] = useState(null)
  const [approvalVendorId, setApprovalVendorId] = useState('')
  const [approvalLoading, setApprovalLoading] = useState(false)
  const [approvalError, setApprovalError] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [downloadLoadingId, setDownloadLoadingId] = useState('')
  const menuRef = useRef(null)

  const loadComparisons = async () => {
    setLoading(true)
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/vendor-comparison`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load vendor comparisons (${response.status}).`)
      }

      const source = Array.isArray(data)
        ? data
        : data?.vendor_comparisons || data?.data?.vendor_comparisons || data?.data || data?.items || data?.results || []

      setComparisons((Array.isArray(source) ? source : []).map(normalizeVendorComparison))
    } catch (nextError) {
      setError(nextError.message || 'Unable to load vendor comparisons.')
      setComparisons([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadComparisons()
  }, [authToken])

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

  const filteredComparisons = useMemo(
    () =>
      comparisons
        .filter(
          (entry) =>
            (!entry.projectId || entry.projectId === String(id)) &&
            (!dateFilter || toDateFilterValue(entry.createdAt) === dateFilter)
        )
        .sort((a, b) => {
          const aDate = new Date(a.createdAt || a.updatedAt).getTime()
          const bDate = new Date(b.createdAt || b.updatedAt).getTime()
          return (Number.isNaN(bDate) ? 0 : bDate) - (Number.isNaN(aDate) ? 0 : aDate)
        }),
    [comparisons, id, dateFilter]
  )

  const totalComparisons = filteredComparisons.length
  const approvedCount = filteredComparisons.filter((entry) => String(entry.status).toLowerCase().includes('submit')).length
  const draftCount = totalComparisons - approvedCount

  const toggleActionMenu = (index, event) => {
    if (openMenu === index) {
      setOpenMenu(null)
      setMenuPosition(null)
      return
    }

    const rect = event.currentTarget.getBoundingClientRect()
    const menuWidth = 220
    const menuHeight = 216
    const viewportPadding = 16
    const showAbove = rect.bottom + menuHeight > window.innerHeight - viewportPadding
    setOpenMenu(index)
    setMenuPosition({
      top: showAbove ? Math.max(viewportPadding, rect.top - menuHeight - 8) : rect.bottom + 8,
      left: Math.min(window.innerWidth - menuWidth - viewportPadding, Math.max(viewportPadding, rect.right - menuWidth + rect.width)),
    })
  }

  const closeActionMenu = () => {
    setOpenMenu(null)
    setMenuPosition(null)
  }

  const fetchComparisonDetail = async (comparisonId) => {
    const response = await fetch(`${API_BASE_URL}/api/vendor-comparison/${comparisonId}`, {
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
    })

    const text = await response.text()
    const data = text ? JSON.parse(text) : null

    if (!response.ok) {
      throw new Error(data?.message || data?.detail || `Failed to load vendor comparison (${response.status}).`)
    }

    const source = data?.vendor_comparison || data?.data?.vendor_comparison || data?.data || data
    return normalizeVendorComparison(source || {}, 0)
  }

  const handleViewComparison = async (comparison) => {
    if (!comparison?.id) return

    setSelectedComparison(comparison)
    setDetailLoading(true)
    setDetailError('')
    closeActionMenu()

    try {
      const detail = await fetchComparisonDetail(comparison.id)
      setSelectedComparison(detail)
    } catch (nextError) {
      setDetailError(nextError.message || 'Unable to load vendor comparison details.')
    } finally {
      setDetailLoading(false)
    }
  }

  const handleEditComparison = (comparison) => {
    if (!comparison?.id) return
    closeActionMenu()
    navigate(`/projects/${id}/vendor-comparison/${comparison.id}/edit`)
  }

  const handleDownloadComparisonExcel = async (comparison, providedDetail = null) => {
    if (!comparison?.id) return

    setDownloadLoadingId(String(comparison.id))
    setError('')

    try {
      const detail = providedDetail || (await fetchComparisonDetail(comparison.id))
      downloadVendorComparisonExcel(detail.raw || detail)
      closeActionMenu()
    } catch (nextError) {
      setError(nextError.message || 'Unable to download vendor comparison Excel.')
    } finally {
      setDownloadLoadingId('')
    }
  }

  const handleOpenApproveVendor = async (comparison) => {
    if (!comparison?.id) return
    if (isComparisonFinalized(comparison)) return

    setApprovalLoading(true)
    setApprovalError('')
    setApprovalComparison(null)
    setApprovalVendorId('')
    closeActionMenu()

    try {
      const detail = await fetchComparisonDetail(comparison.id)
      const vendorChoices = normalizeVendorChoices(detail.raw || {})
      if (!vendorChoices.length) {
        throw new Error('No vendor data found in this comparison.')
      }

      setApprovalComparison({
        ...detail,
        vendorChoices,
      })
      setApprovalVendorId(vendorChoices[0]?.id || '')
    } catch (nextError) {
      setError(nextError.message || 'Unable to load vendor comparison for approval.')
    } finally {
      setApprovalLoading(false)
    }
  }

  const handleFinalizeVendor = async () => {
    if (!approvalComparison) return

    const selectedVendor = (approvalComparison.vendorChoices || []).find((entry) => String(entry.id) === String(approvalVendorId))
    if (!selectedVendor) {
      setApprovalError('Select a vendor before finalizing.')
      return
    }

    setApprovalLoading(true)
    setApprovalError('')

    try {
      const raw = approvalComparison.raw || {}
      const uploadDocument = Array.isArray(raw?.upload_document)
        ? raw.upload_document
        : Array.isArray(raw?.uploadDocument)
          ? raw.uploadDocument
          : []

      const response = await fetch(`${API_BASE_URL}/api/vendor-comparison-finalize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          project_id: Number(approvalComparison.projectId || id) || 0,
          pr_no: Number(approvalComparison.prNo) || 0,
          comparison_id: Number(approvalComparison.raw?.comparison_id || approvalComparison.id) || undefined,
          approved_vendor: Number(selectedVendor.id) || 0,
          pricelist: selectedVendor.pricelist.map((item) => ({
            vendor_id: Number(item?.vendor_id || selectedVendor.id) || 0,
            vendor_name: item?.vendor_name || selectedVendor.name,
            item_no: item?.item_no || '',
            item_code: item?.item_code || '',
            item_description: item?.item_description || '',
            specification: item?.specification || item?.specifications || item?.spec || '',
            brand_name: item?.brand_name || item?.make || item?.brand || '',
            total_qty: Number(item?.total_qty) || 0,
            rate: Number(item?.rate) || 0,
            amount: Number(item?.amount) || 0,
            discount: Number(item?.discount) || 0,
            sgst: Number(item?.sgst) || 0,
            cgst: Number(item?.cgst) || 0,
            payment_terms:
              item?.payment_terms ||
              item?.paymentTerms ||
              selectedVendor?.payment_terms ||
              selectedVendor?.paymentTerms ||
              '',
          })),
          upload_document: uploadDocument,
        }),
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to finalize vendor comparison (${response.status}).`)
      }

      setApprovalComparison(null)
      setApprovalVendorId('')
      await loadComparisons()
    } catch (nextError) {
      setApprovalError(nextError.message || 'Unable to finalize approved vendor.')
    } finally {
      setApprovalLoading(false)
    }
  }

  const openDeleteConfirm = (comparison) => {
    setComparisonPendingDelete(comparison)
    closeActionMenu()
  }

  const handleDeleteComparison = async (comparisonId) => {
    if (!comparisonId) return

    setDeleteLoadingId(String(comparisonId))
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/vendor-comparison/${comparisonId}`, {
        method: 'DELETE',
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to delete vendor comparison (${response.status}).`)
      }

      setComparisons((current) => current.filter((entry) => String(entry.id) !== String(comparisonId)))
      setComparisonPendingDelete(null)
    } catch (nextError) {
      setError(nextError.message || 'Unable to delete vendor comparison.')
    } finally {
      setDeleteLoadingId('')
    }
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: name, to: `/projects/${id}` },
          { label: 'Vendor Comparison' },
        ]}
        tint
        title="Vendor Comparison"
        description="Manage vendor comparison records and approvals for this project."
        actions={
          <>
            <button
              type="button"
              onClick={loadComparisons}
              className="btn-secondary"
              disabled={loading}
            >
              <RefreshCw size={15} />
              {loading ? 'Refreshing...' : 'Refresh'}
            </button>
            {canAddVendorComparison ? (
              <button type="button" onClick={() => navigate(`/projects/${id}/vendor-comparison/new`)} className="btn-primary">
                <Plus size={15} />
                New Vendor Comparison
              </button>
            ) : null}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card p-6">
          <p className="text-[14px] text-ink-500">Total Comparisons</p>
          <p className="mt-3 text-[44px] font-bold leading-none text-ink-950">{totalComparisons}</p>
        </div>
        <div className="card p-6">
          <p className="text-[14px] text-ink-500">Approved / Submitted</p>
          <p className="mt-3 text-[44px] font-bold leading-none text-ink-950">{approvedCount}</p>
        </div>
        <div className="card p-6">
          <p className="text-[14px] text-ink-500">Draft / Other</p>
          <p className="mt-3 text-[44px] font-bold leading-none text-ink-950">{draftCount}</p>
        </div>
      </div>
      <section className="card mt-7 overflow-hidden">
        <div className="border-b border-canvas-200 px-7 py-4">
          <div className="flex justify-end">
            <input type="date" className="input sm:w-[220px]" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} />
          </div>
        </div>
        <div className="border-b border-canvas-200 p-7">
          <h2 className="text-[24px] font-bold text-ink-950">Comparison List</h2>
          <p className="mt-1 text-[14px] text-ink-500">All vendor comparison records for the selected project.</p>
        </div>

        {error ? (
          <div className="border-b border-canvas-200 bg-rose-50 px-7 py-3 text-sm text-rose-700">{error}</div>
        ) : null}

        {loading ? (
          <div className="px-7 py-12 text-sm text-ink-500">Loading vendor comparisons...</div>
        ) : filteredComparisons.length === 0 ? (
          <EmptyState
            title="No vendor comparisons yet"
            description={dateFilter ? 'No vendor comparisons match the selected date.' : 'Create a vendor comparison to start evaluating vendor pricing for this project.'}
            action={canAddVendorComparison ? (
              <button type="button" onClick={() => navigate(`/projects/${id}/vendor-comparison/new`)} className="btn-primary mt-2">
                <Plus size={15} />
                New Vendor Comparison
              </button>
            ) : null}
          />
        ) : (
          <div className="p-7 pt-6">
            <div className="overflow-hidden rounded-[20px] border border-canvas-200">
              <div className="overflow-auto">
                <table className="min-w-full border-collapse">
                  <thead>
                    <tr className="bg-canvas-50">
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Comparison ID</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">PR ID</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Approved Vendor</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-right text-[14px] font-semibold text-ink-500">Items</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-right text-[14px] font-semibold text-ink-500">Total</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Status</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Date</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Created By</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Updated</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Updated By</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-right text-[14px] font-semibold text-ink-500">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredComparisons.map((entry, index) => (
                      <tr key={entry.id}>
                        <td className="border-b border-canvas-200 px-5 py-5 text-[15px] font-semibold text-ink-950">{entry.id}</td>
                        <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-ink-800">{entry.prNo}</td>
                        <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-ink-800">{entry.approvedVendorName}</td>
                        <td className="border-b border-canvas-200 px-5 py-5 text-right text-[15px] text-ink-950">{entry.itemCount}</td>
                        <td className="border-b border-canvas-200 px-5 py-5 text-right text-[15px] text-ink-950">
                          {entry.totalAmount ? entry.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}
                        </td>
                        <td className="border-b border-canvas-200 px-5 py-5">
                          <StatusPill status={entry.status} />
                        </td>
                        <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-ink-800">{formatDate(entry.createdAt)}</td>
                        <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-ink-800">{entry.createdBy}</td>
                        <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-ink-800">{formatDate(entry.updatedAt)}</td>
                        <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-ink-800">{entry.updatedBy}</td>
                        <td className="border-b border-canvas-200 px-5 py-5">
                          <div className="flex flex-wrap justify-end gap-3">
                            <button
                              type="button"
                              onClick={() => handleViewComparison(entry)}
                              className="rounded-[14px] border border-canvas-200 bg-white px-4 py-2 text-[14px] font-semibold text-ink-900 shadow-soft transition hover:border-brand-200 hover:text-brand-700"
                            >
                              View
                            </button>
                            <button
                              type="button"
                              onClick={(event) => toggleActionMenu(index, event)}
                              className="flex h-11 w-11 items-center justify-center rounded-[14px] border border-canvas-200 bg-white text-ink-700 shadow-soft transition hover:border-brand-200 hover:text-brand-700"
                            >
                              <MoreHorizontal size={18} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </section>

      {openMenu !== null && menuPosition ? (
        <div
          ref={menuRef}
          className="fixed z-50 min-w-[220px] overflow-hidden rounded-[20px] border border-canvas-200 bg-white shadow-popover"
          style={{ top: menuPosition.top, left: menuPosition.left }}
        >
          <button
            type="button"
            onClick={() => handleViewComparison(filteredComparisons[openMenu])}
            className="flex w-full items-center gap-3 px-4 py-3 text-left text-[14px] font-medium text-ink-900 transition hover:bg-canvas-50"
          >
            <Eye size={17} />
            View
          </button>
          {canEditVendorComparison ? (
            <button
              type="button"
              onClick={() => handleEditComparison(filteredComparisons[openMenu])}
              className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-3 text-left text-[14px] font-medium text-ink-900 transition hover:bg-canvas-50"
            >
              <Edit3 size={17} />
              Edit
            </button>
          ) : null}
          {!isComparisonFinalized(filteredComparisons[openMenu]) ? (
            <button
              type="button"
              onClick={() => handleOpenApproveVendor(filteredComparisons[openMenu])}
              className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-3 text-left text-[14px] font-medium text-ink-900 transition hover:bg-canvas-50"
            >
              <CheckCircle2 size={17} />
              Choose Vendor
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => handleDownloadComparisonExcel(filteredComparisons[openMenu])}
            disabled={Boolean(downloadLoadingId)}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-3 text-left text-[14px] font-medium text-ink-900 transition hover:bg-canvas-50 disabled:opacity-60"
          >
            <Download size={17} />
            {downloadLoadingId === String(filteredComparisons[openMenu]?.id) ? 'Downloading Excel...' : 'Download Excel'}
          </button>
          <button
            type="button"
            onClick={() => openDeleteConfirm(filteredComparisons[openMenu])}
            disabled={Boolean(deleteLoadingId)}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-3 text-left text-[14px] font-medium text-rose-600 transition hover:bg-rose-50 disabled:opacity-60"
          >
            <Trash2 size={17} />
            Delete
          </button>
        </div>
      ) : null}

      <Modal
        open={Boolean(approvalComparison)}
        onClose={() => {
          if (!approvalLoading) {
            setApprovalComparison(null)
            setApprovalVendorId('')
            setApprovalError('')
          }
        }}
        title="Choose Approved Vendor"
        description="Select one vendor from this comparison and finalize it."
        width="max-w-3xl"
      >
        {approvalComparison ? (
          <div className="space-y-6">
            <div className="grid gap-4 md:grid-cols-3">
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Comparison</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">#{approvalComparison.id}</p>
              </div>
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">PR No</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{approvalComparison.prNo}</p>
              </div>
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Vendors</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{approvalComparison.vendorChoices.length}</p>
              </div>
            </div>

            {approvalError ? (
              <div className="rounded-[18px] border border-rose-200 bg-rose-50 px-4 py-3 text-[14px] text-rose-700">{approvalError}</div>
            ) : null}

            <div>
              <label className="label">Vendor</label>
              <select className="input h-[56px]" value={approvalVendorId} onChange={(event) => setApprovalVendorId(event.target.value)} disabled={approvalLoading}>
                {(approvalComparison.vendorChoices || []).map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-hidden rounded-[20px] border border-canvas-200">
              <div className="overflow-auto">
                <table className="min-w-full border-collapse">
                  <thead>
                    <tr className="bg-canvas-50">
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Item No</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Description</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Specification</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Brand Name</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Qty</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Rate</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {((approvalComparison.vendorChoices || []).find((entry) => String(entry.id) === String(approvalVendorId))?.pricelist || []).map((item, itemIndex) => (
                      <tr key={`${approvalVendorId}-${itemIndex}`}>
                        <td className="border-b border-canvas-200 px-4 py-4 text-[14px] font-semibold text-ink-950">{item?.item_no || '-'}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{item?.item_description || '-'}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{item?.specification || item?.specifications || item?.spec || '-'}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{item?.brand_name || item?.make || item?.brand || '-'}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{item?.total_qty ?? '-'}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{item?.rate != null ? Number(item.rate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] font-semibold text-ink-950">{item?.amount != null ? Number(item.amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setApprovalComparison(null)
                  setApprovalVendorId('')
                  setApprovalError('')
                }}
                className="btn-secondary"
                disabled={approvalLoading}
              >
                Cancel
              </button>
              <button type="button" onClick={handleFinalizeVendor} className="btn-primary" disabled={!approvalVendorId || approvalLoading}>
                {approvalLoading ? 'Finalizing...' : 'Finalize Vendor'}
              </button>
            </div>

            <RecordHistoryPanel
              authToken={authToken}
              section="vendor-comparison"
              entityType="vendor-comparison"
              recordId={approvalComparison.id}
              source={approvalComparison.raw}
            />
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(selectedComparison)}
        onClose={() => {
          if (!detailLoading) {
            setSelectedComparison(null)
            setDetailError('')
          }
        }}
        title={`Comparison ${selectedComparison?.id ? `#${selectedComparison.id}` : ''}`}
        description="Review the vendor comparison details and approved pricing."
        width="max-w-6xl"
      >
        {detailLoading ? (
          <div className="py-10 text-center text-[15px] text-ink-500">Loading vendor comparison details...</div>
        ) : detailError ? (
          <div className="rounded-[18px] border border-rose-200 bg-rose-50 px-4 py-3 text-[14px] text-rose-700">{detailError}</div>
        ) : selectedComparison ? (
          <div className="space-y-6">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">PR No</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedComparison.prNo}</p>
              </div>
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Approved Vendor</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedComparison.approvedVendorName}</p>
              </div>
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Items</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedComparison.itemCount}</p>
              </div>
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Date</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{formatDate(selectedComparison.createdAt)}</p>
              </div>
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Created By</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedComparison.createdBy}</p>
              </div>
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Updated By</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedComparison.updatedBy}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-canvas-200 bg-white px-5 py-4">
              <div>
                <p className="text-[18px] font-bold text-ink-950">Pricelist</p>
                <p className="text-[14px] text-ink-500">Approved vendor rates captured for this comparison.</p>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleDownloadComparisonExcel(selectedComparison, selectedComparison)}
                  className="btn-secondary"
                  disabled={downloadLoadingId === String(selectedComparison.id)}
                >
                  <Download size={15} />
                  {downloadLoadingId === String(selectedComparison.id) ? 'Downloading...' : 'Download Excel'}
                </button>
                <StatusPill status={selectedComparison.status} />
              </div>
            </div>

            {Array.isArray(selectedComparison.raw?.vendorlist) && selectedComparison.raw.vendorlist.length ? (
              <div className="overflow-hidden rounded-[20px] border border-canvas-200">
                <div className="border-b border-canvas-200 bg-canvas-50 px-5 py-4">
                  <p className="text-[18px] font-bold text-ink-950">Vendor Terms</p>
                  <p className="text-[14px] text-ink-500">Payment terms and notes saved for each vendor in this comparison.</p>
                </div>
                <div className="overflow-auto">
                  <table className="min-w-full border-collapse">
                    <thead>
                      <tr className="bg-white">
                        <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Vendor</th>
                        <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Payment Terms / Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedComparison.raw.vendorlist.map((vendor, vendorIndex) => (
                        <tr key={`${selectedComparison.id}-vendor-${vendorIndex}`}>
                          <td className="border-b border-canvas-200 px-4 py-4 text-[14px] font-semibold text-ink-950">{vendor?.vendor_name || '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">
                            {(Array.isArray(vendor?.pricelist) ? vendor.pricelist.find((item) => item?.payment_terms || item?.paymentTerms)?.payment_terms || vendor.pricelist.find((item) => item?.payment_terms || item?.paymentTerms)?.paymentTerms : '') ||
                              vendor?.payment_terms ||
                              vendor?.paymentTerms ||
                              '-'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            <div className="overflow-hidden rounded-[20px] border border-canvas-200">
              <div className="overflow-auto">
                <table className="min-w-full border-collapse">
                  <thead>
                    <tr className="bg-canvas-50">
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Vendor</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Item No</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Description</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Specification</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Brand Name</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Qty</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Rate</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {extractComparisonPricelist(selectedComparison.raw).length ? (
                      extractComparisonPricelist(selectedComparison.raw).map((item, itemIndex) => (
                        <tr key={`${selectedComparison.id}-${itemIndex}`}>
                          <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-900">{item?.vendor_name || '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-[14px] font-semibold text-ink-950">{item?.item_no || '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{item?.item_description || '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{item?.specification || item?.specifications || item?.spec || '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{item?.brand_name || item?.make || item?.brand || '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{item?.total_qty ?? '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">
                            {item?.rate !== undefined && item?.rate !== null ? Number(item.rate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}
                          </td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] font-semibold text-ink-950">
                            {item?.amount !== undefined && item?.amount !== null ? Number(item.amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-[14px] text-ink-500">
                          No pricelist items found for this comparison.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(comparisonPendingDelete)}
        onClose={() => {
          if (!deleteLoadingId) setComparisonPendingDelete(null)
        }}
        title="Delete Vendor Comparison"
        description={`Are you sure you want to delete comparison ${comparisonPendingDelete?.id ? `#${comparisonPendingDelete.id}` : ''}? This action cannot be undone.`}
        width="max-w-md"
      >
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={() => setComparisonPendingDelete(null)} className="btn-secondary" disabled={Boolean(deleteLoadingId)}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => handleDeleteComparison(comparisonPendingDelete?.id)}
            className="btn-danger"
            disabled={Boolean(deleteLoadingId)}
          >
            {deleteLoadingId ? 'Deleting…' : 'Confirm Delete'}
          </button>
        </div>
      </Modal>
    </div>
  )
}

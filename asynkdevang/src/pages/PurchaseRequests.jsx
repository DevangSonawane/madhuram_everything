import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Paperclip,
  Trash2,
  MoreHorizontal,
  Eye,
  Pencil,
  Mail,
  Download,
  FileSpreadsheet,
  Link2,
  Upload,
  Copy,
} from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import EmptyState from '../components/EmptyState'
import StatusBadge from '../components/StatusBadge'
import Modal from '../components/Modal'
import RecordHistoryPanel from '../components/RecordHistoryPanel'
import { downloadPrPdf } from '../lib/prPdf'
import { downloadPrExcel } from '../lib/prExcel'
import { toDateFilterValue } from '../lib/dateFilters'

const API_BASE_URL = 'https://api.madhuram.enterprises'
const urgencies = ['Low', 'Medium', 'High']

function formatDisplayDate(value) {
  if (!value) return '-'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleDateString('en-GB')
}

function getActorName(value) {
  if (!value) return '-'
  if (typeof value === 'string' || typeof value === 'number') {
    const text = String(value).trim()
    return text || '-'
  }
  if (typeof value !== 'object') return String(value)

  const name = value.name || value.user_name || value.full_name || [value.first_name, value.last_name].filter(Boolean).join(' ') || value.username || value.email || value.id || value.user_id
  return name ? String(name) : '-'
}

function normalizePrDetail(payload, fallbackProjectName) {
  const source = payload?.pr || payload?.data?.pr || payload?.data || payload || {}
  const itemsSource = Array.isArray(source?.items)
    ? source.items
    : Array.isArray(source?.item_description)
      ? source.item_description
      : Array.isArray(source?.pr_items)
        ? source.pr_items
        : Array.isArray(source?.line_items)
          ? source.line_items
          : []

  const purchaseOrders = Array.isArray(source?.purchase_orders)
    ? source.purchase_orders
    : Array.isArray(source?.linked_purchase_orders)
      ? source.linked_purchase_orders
      : Array.isArray(source?.pos)
        ? source.pos
        : []

  const deliveryChallans = Array.isArray(source?.delivery_challans)
    ? source.delivery_challans
    : Array.isArray(source?.linked_delivery_challans)
      ? source.linked_delivery_challans
      : Array.isArray(source?.dcs)
        ? source.dcs
        : []

  return {
    raw: source,
    id: source?.id || source?.pr_id || source?.uuid || '',
    prNumber: source?.pr_number || source?.id || source?.pr_id || '-',
    projectName: source?.project_name || fallbackProjectName || '-',
    workOrder: source?.workorder_no || source?.work_order || source?.wo_number || '-',
    floorNo: source?.floor_no || source?.floor || '-',
    flatNo: source?.flat_no || source?.flat || '-',
    mirNo: source?.mirno || source?.mir_no || '-',
    date: source?.date || source?.created_at || '',
    createdBy: getActorName(source?.created_by_name ?? source?.created_by?.name ?? source?.created_by ?? source?.createdBy),
    updatedBy: getActorName(source?.updated_by_name ?? source?.updated_by?.name ?? source?.updated_by ?? source?.updatedBy),
    urgency: source?.urgency || source?.priority || '-',
    approvedBy: source?.approved_by || source?.approvedBy || '-',
    location: source?.location || '-',
    sampleId: source?.sample_id || '-',
    remarks: source?.remarks || '-',
    items: itemsSource.map((item, index) => ({
      id: `${item?.id || item?.item_no || item?.inventory_id || index}-${index}`,
      itemNo: item?.item_no || item?.boq_no || item?.boq_item_no || item?.item_code || '-',
      description: item?.material_description || item?.description || item?.item_name || '-',
      specification: item?.specification || '-',
      unit: item?.unit || item?.uom || '-',
      qty: item?.req_qty ?? item?.quantity ?? item?.issued_qty ?? 0,
      place: item?.place_of_utilisation || item?.place || '-',
      brand: item?.make || item?.brand_name || '-',
    })),
    purchaseOrders,
    deliveryChallans,
  }
}

export default function PurchaseRequests() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { projects, authToken, user, hasFunctionAccess } = useApp()
  const project = projects.find((p) => p.id === id)
  const name = project?.name || 'Project'
  const canAddPurchaseRequest = hasFunctionAccess(
    'purchase_request_add',
    'add_purchase_request',
    'purchase_requests_add',
    'purchase_request_create',
    'create_purchase_request',
    'purchase_requests_create',
    'pr_add',
    'pr_create'
  )
  const canEditPurchaseRequest = hasFunctionAccess(
    'purchase_request_edit',
    'edit_purchase_request',
    'purchase_requests_edit',
    'pr_edit'
  )

  const [prs, setPrs] = useState([])
  const [query, setQuery] = useState('')
  const [urgencyFilter, setUrgencyFilter] = useState('All')
  const [sampleFilter, setSampleFilter] = useState('All')
  const [dateFilter, setDateFilter] = useState('')
  const [prsLoading, setPrsLoading] = useState(false)
  const [prsError, setPrsError] = useState('')
  const [prPendingDelete, setPrPendingDelete] = useState(null)
  const [selectedPrIds, setSelectedPrIds] = useState([])
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false)
  const [deleteLoadingId, setDeleteLoadingId] = useState(null)
  const [actionLoadingKey, setActionLoadingKey] = useState('')
  const [openMenu, setOpenMenu] = useState(null)
  const [menuPosition, setMenuPosition] = useState(null)
  const [selectedPrDetail, setSelectedPrDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [emailModalOpen, setEmailModalOpen] = useState(false)
  const [emailPrDetail, setEmailPrDetail] = useState(null)
  const [emailLoading, setEmailLoading] = useState(false)
  const [emailSending, setEmailSending] = useState(false)
  const [emailError, setEmailError] = useState('')
  const [emailForm, setEmailForm] = useState({
    to: '',
    cc: '',
    message: '',
    attachments: [],
  })
  const menuRef = useRef(null)

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setOpenMenu(null)
        setMenuPosition(null)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const normalizePr = (pr, index) => ({
    id: pr?.id || pr?.pr_id || pr?.uuid || `pr-${index + 1}`,
    prNumber: pr?.pr_number || pr?.prNo || pr?.pr_no || pr?.id || pr?.pr_id || `PR-${index + 1}`,
    sampleId: pr?.sample_id || pr?.sampleId || pr?.sample || '—',
    workOrder: pr?.work_order || pr?.workOrder || pr?.wo_number || '—',
    date: pr?.date || pr?.created_at || pr?.createdAt || '—',
    updatedAt: pr?.updated_at || '',
    createdBy: getActorName(pr?.created_by_name ?? pr?.created_by?.name ?? pr?.created_by ?? pr?.createdBy),
    updatedBy: getActorName(pr?.updated_by_name ?? pr?.updated_by?.name ?? pr?.updated_by ?? pr?.updatedBy),
    urgency: pr?.urgency || pr?.priority || 'Medium',
    items: Number(pr?.items ?? pr?.item_count ?? pr?.line_items_count ?? 0) || 0,
    files: Number(pr?.files ?? pr?.file_count ?? pr?.attachments_count ?? 0) || 0,
  })

  const loadPrs = async () => {
    if (!id) return

    setPrsLoading(true)
    setPrsError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/pr/project/${id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (response.status === 404) {
        setPrs([])
        return
      }

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load PRs (${response.status}).`)
      }

      const sourcePrs = Array.isArray(data)
        ? data
        : data?.prs || data?.data?.prs || data?.data || data?.items || data?.results || []

      setPrs((Array.isArray(sourcePrs) ? sourcePrs : []).map(normalizePr))
      setSelectedPrIds([])
    } catch (error) {
      setPrsError(error.message || 'Unable to load purchase requests.')
      setPrs([])
    } finally {
      setPrsLoading(false)
    }
  }

  useEffect(() => {
    loadPrs()
  }, [id, authToken])

  const sampleOptions = useMemo(
    () => Array.from(new Set(prs.map((entry) => String(entry.sampleId || '').trim()).filter((value) => value && value !== '—'))).sort(),
    [prs]
  )

  const filtered = useMemo(
    () =>
      prs
        .filter((p) => {
          const matchesQuery = `${p.prNumber} ${p.id} ${p.sampleId} ${p.workOrder}`.toLowerCase().includes(query.toLowerCase())
          const matchesUrgency = urgencyFilter === 'All' || p.urgency === urgencyFilter
          const matchesSample = sampleFilter === 'All' || String(p.sampleId) === sampleFilter
          const matchesDate = !dateFilter || toDateFilterValue(p.date) === dateFilter
          return matchesQuery && matchesUrgency && matchesSample && matchesDate
        })
        .sort((a, b) => {
          const aDate = new Date(a.date || a.updatedAt).getTime()
          const bDate = new Date(b.date || b.updatedAt).getTime()
          return (Number.isNaN(bDate) ? 0 : bDate) - (Number.isNaN(aDate) ? 0 : aDate)
        }),
    [dateFilter, prs, query, sampleFilter, urgencyFilter]
  )
  const allFilteredPrsSelected = filtered.length > 0 && filtered.every((pr) => selectedPrIds.includes(pr.id))

  const totalPRs = prs.length
  const highUrgency = prs.filter((p) => p.urgency === 'High').length
  const totalItems = prs.reduce((sum, p) => sum + (p.items || 0), 0)

  const toggleActionMenu = (index, event) => {
    if (openMenu === index) {
      setOpenMenu(null)
      setMenuPosition(null)
      return
    }

    const rect = event.currentTarget.getBoundingClientRect()
    const menuWidth = 240
    const menuHeight = 332
    const viewportPadding = 16
    const spaceBelow = window.innerHeight - rect.bottom - viewportPadding
    const spaceAbove = rect.top - viewportPadding
    const top =
      spaceBelow >= menuHeight || spaceBelow >= spaceAbove
        ? Math.min(window.innerHeight - menuHeight - viewportPadding, rect.bottom + 8)
        : Math.max(viewportPadding, rect.top - menuHeight - 8)

    setOpenMenu(index)
    setMenuPosition({
      top,
      left: Math.min(
        window.innerWidth - menuWidth - viewportPadding,
        Math.max(viewportPadding, rect.right - menuWidth + rect.width)
      ),
    })
  }

  const closeActionMenu = () => {
    setOpenMenu(null)
    setMenuPosition(null)
  }

  const openDeleteConfirm = () => {
    const pr = filtered[openMenu]
    if (!pr) return
    setPrPendingDelete(pr)
    closeActionMenu()
  }

  const fetchPrDetail = async (prId) => {
    const response = await fetch(`${API_BASE_URL}/api/pr/${prId}`, {
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
    })

    const text = await response.text()
    const data = text ? JSON.parse(text) : null

    if (!response.ok) {
      throw new Error(data?.message || data?.detail || `Failed to load PR (${response.status}).`)
    }

    return normalizePrDetail(data, name)
  }

  const handleViewPr = async () => {
    const pr = filtered[openMenu]
    if (!pr?.id) return

    setDetailLoading(true)
    setPrsError('')
    closeActionMenu()

    try {
      const detail = await fetchPrDetail(pr.id)
      setSelectedPrDetail(detail)
    } catch (error) {
      setPrsError(error.message || 'Unable to load purchase request details.')
    } finally {
      setDetailLoading(false)
    }
  }

  const handleDownloadPrPdf = async () => {
    const pr = filtered[openMenu]
    if (!pr?.id) return

    setActionLoadingKey(pr.id)
    setPrsError('')

    try {
      const detail = await fetchPrDetail(pr.id)
      downloadPrPdf(detail.raw)
      closeActionMenu()
    } catch (error) {
      setPrsError(error.message || 'Unable to download purchase request PDF.')
    } finally {
      setActionLoadingKey('')
    }
  }

  const handleDownloadPrExcel = async () => {
    const pr = filtered[openMenu]
    if (!pr?.id) return

    setActionLoadingKey(`excel-${pr.id}`)
    setPrsError('')

    try {
      const detail = await fetchPrDetail(pr.id)
      downloadPrExcel(detail.raw)
      closeActionMenu()
    } catch (error) {
      setPrsError(error.message || 'Unable to download purchase request Excel.')
    } finally {
      setActionLoadingKey('')
    }
  }

  const handleOpenEmailModal = async () => {
    const pr = filtered[openMenu]
    if (!pr?.id) return

    setEmailLoading(true)
    setEmailError('')
    closeActionMenu()

    try {
      const detail = await fetchPrDetail(pr.id)
      setEmailPrDetail(detail)
      setEmailForm({
        to: '',
        cc: '',
        message: '',
        attachments: [],
      })
      setEmailModalOpen(true)
    } catch (error) {
      setPrsError(error.message || 'Unable to load purchase request details.')
    } finally {
      setEmailLoading(false)
    }
  }

  const handleEditPr = () => {
    const pr = filtered[openMenu]
    if (!pr?.id) return
    closeActionMenu()
    navigate(`/projects/${id}/purchase-requests/${pr.id}/edit`)
  }

  const handleDuplicatePr = () => {
    const pr = filtered[openMenu]
    if (!pr?.id) return
    closeActionMenu()
    navigate(`/projects/${id}/purchase-requests/new?sourcePrId=${pr.id}&mode=duplicate`)
  }

  const handleEmailAttachmentChange = (event) => {
    setEmailForm((current) => ({
      ...current,
      attachments: Array.from(event.target.files || []),
    }))
  }

  const handleDownloadEmailPdf = () => {
    if (!emailPrDetail?.raw) return
    downloadPrPdf(emailPrDetail.raw)
  }

  const closeEmailModal = () => {
    if (emailSending) return
    setEmailModalOpen(false)
    setEmailPrDetail(null)
    setEmailError('')
    setEmailForm({
      to: '',
      cc: '',
      message: '',
      attachments: [],
    })
  }

  const handleSendEmail = async () => {
    if (!emailPrDetail?.id) return
    if (!emailForm.to.trim()) {
      setEmailError('PO officer email is required.')
      return
    }

    setEmailSending(true)
    setEmailError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/pr/${emailPrDetail.id}/send-email`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          to: emailForm.to.trim(),
          cc: emailForm.cc
            .split(/[,\n]/)
            .map((value) => value.trim())
            .filter(Boolean),
          message: emailForm.message.trim(),
          attachments: emailForm.attachments.map((file) => ({
            filePath: file.webkitRelativePath || file.name,
            originalName: file.name,
          })),
          user_id: user?.id ? String(user.id) : '',
          user_name: user?.name || '',
        }),
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to send email (${response.status}).`)
      }

      closeEmailModal()
    } catch (error) {
      setEmailError(error.message || 'Unable to send purchase request email.')
    } finally {
      setEmailSending(false)
    }
  }

  const handleDeletePr = async (prId) => {
    if (!prId) return

    setDeleteLoadingId(prId)
    setPrsError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/pr/${prId}`, {
        method: 'DELETE',
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to delete PR (${response.status}).`)
      }

      setSelectedPrIds((current) => current.filter((entry) => entry !== prId))
      setPrPendingDelete(null)
      await loadPrs()
    } catch (error) {
      setPrsError(error.message || 'Unable to delete purchase request.')
    } finally {
      setDeleteLoadingId(null)
    }
  }

  const togglePrSelection = (prId) => {
    setSelectedPrIds((current) => (current.includes(prId) ? current.filter((entry) => entry !== prId) : [...current, prId]))
  }

  const toggleSelectAllFilteredPrs = (checked) => {
    setSelectedPrIds((current) =>
      checked ? Array.from(new Set([...current, ...filtered.map((pr) => pr.id)])) : current.filter((entry) => !filtered.some((pr) => pr.id === entry))
    )
  }

  const handleBulkDeletePrs = async () => {
    if (!selectedPrIds.length) return

    setDeleteLoadingId('bulk')
    setPrsError('')

    try {
      const targets = filtered.filter((pr) => selectedPrIds.includes(pr.id))
      for (const pr of targets) {
        const response = await fetch(`${API_BASE_URL}/api/pr/${pr.id}`, {
          method: 'DELETE',
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })

        const text = await response.text()
        const data = text ? JSON.parse(text) : null
        if (!response.ok) {
          throw new Error(data?.message || data?.detail || `Failed to delete PR (${response.status}).`)
        }
      }

      setShowBulkDeleteModal(false)
      setSelectedPrIds([])
      await loadPrs()
    } catch (error) {
      setPrsError(error.message || 'Unable to delete selected purchase requests.')
    } finally {
      setDeleteLoadingId(null)
    }
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: name, to: `/projects/${id}` },
          { label: 'Purchase Requests' },
        ]}
        tint
        title="Purchase Requests"
        description="Manage PR lifecycle with project-scoped API endpoints."
        actions={
          <>
            <button onClick={loadPrs} className="btn-secondary" disabled={prsLoading}>
              <RefreshCw size={15} />
              {prsLoading ? 'Refreshing…' : 'Refresh'}
            </button>
            {canAddPurchaseRequest ? (
              <button onClick={() => navigate(`/projects/${id}/purchase-requests/new`)} className="btn-primary">
                <Plus size={15} />
                Create PR
              </button>
            ) : null}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="card p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Total PRs</p>
          <p className="num mt-2 text-3xl font-bold text-ink-950">{totalPRs}</p>
        </div>
        <div className="card p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">High Urgency</p>
          <p className="num mt-2 text-3xl font-bold text-rose-600">{highUrgency}</p>
        </div>
        <div className="card p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Total Items</p>
          <p className="num mt-2 text-3xl font-bold text-ink-950">{totalItems}</p>
        </div>
      </div>

      <div className="card mt-5 p-5">
        <h3 className="text-lg font-bold text-ink-950">Filters</h3>
        <p className="text-sm text-ink-500">Search and filter purchase requests.</p>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-500/70" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by PR no, PR ID, project, WO, location, MIR…"
              className="input pl-10"
            />
          </div>
          <select value={urgencyFilter} onChange={(e) => setUrgencyFilter(e.target.value)} className="input sm:w-48">
            <option value="All">All Urgency</option>
            {urgencies.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
          <select value={sampleFilter} onChange={(e) => setSampleFilter(e.target.value)} className="input sm:w-48">
            <option value="All">All Samples</option>
            {sampleOptions.map((sampleId) => (
              <option key={sampleId} value={sampleId}>
                {sampleId}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowBulkDeleteModal(true)}
            className="btn-danger"
            disabled={!selectedPrIds.length || Boolean(deleteLoadingId)}
          >
            <Trash2 size={15} />
            Delete Selected ({selectedPrIds.length})
          </button>
          <input type="date" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className="input sm:w-48" />
        </div>
      </div>

      <div className="card mt-5">
        <div className="border-b border-canvas-200 p-5">
          <h3 className="text-lg font-bold text-ink-950">PR List</h3>
          <p className="text-sm text-ink-500">All purchase requests for the selected scope.</p>
        </div>

        {prsError && (
          <div className="border-b border-canvas-200 bg-rose-50 px-5 py-3 text-sm text-rose-700">
            {prsError}
          </div>
        )}

        {prsLoading ? (
          <div className="px-6 py-10 text-sm text-ink-500">Loading purchase requests...</div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={ShoppingCart}
            title="No purchase requests found."
            description={
              query || urgencyFilter !== 'All' || sampleFilter !== 'All' || dateFilter
                ? 'No purchase requests match the current filters.'
                : "Create a PR to request material against this project's BOQ."
            }
            action={canAddPurchaseRequest ? (
              <button onClick={() => navigate(`/projects/${id}/purchase-requests/new`)} className="btn-primary mt-2">
                <Plus size={15} />
                Create PR
              </button>
            ) : null}
          />
        ) : (
          <div className="table-wrap rounded-none border-0">
            <table>
              <thead>
                <tr>
                  <th className="w-10 text-center">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-canvas-200 text-brand-500"
                      checked={allFilteredPrsSelected}
                      onChange={(event) => toggleSelectAllFilteredPrs(event.target.checked)}
                    />
                  </th>
                  <th>PR</th>
                  <th>Sample ID</th>
                  <th>Work Order</th>
                  <th>Date</th>
                  <th>Created By</th>
                  <th>Updated</th>
                  <th>Updated By</th>
                  <th>Urgency</th>
                  <th className="text-right">Items</th>
                  <th>Files</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <tr key={p.id}>
                    <td className="text-center">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-canvas-200 text-brand-500"
                        checked={selectedPrIds.includes(p.id)}
                        onChange={() => togglePrSelection(p.id)}
                      />
                    </td>
                    <td className="num font-semibold text-ink-950">{p.prNumber}</td>
                    <td>{p.sampleId}</td>
                    <td>{p.workOrder}</td>
                    <td className="num">{p.date}</td>
                    <td>{p.createdBy}</td>
                    <td className="num">{formatDisplayDate(p.updatedAt)}</td>
                    <td>{p.updatedBy}</td>
                    <td>
                      <StatusBadge status={p.urgency} />
                    </td>
                    <td className="num text-right">{p.items}</td>
                    <td>
                      <span className="inline-flex items-center gap-1 text-ink-500">
                        <Paperclip size={13} /> {p.files || 0}
                      </span>
                    </td>
                    <td className="text-right">
                      <div className="relative flex justify-end">
                        <button
                          type="button"
                          onClick={(event) => toggleActionMenu(filtered.findIndex((entry) => entry.id === p.id), event)}
                          className="flex h-10 w-10 items-center justify-center rounded-xl border border-canvas-200 bg-white text-ink-500 transition hover:bg-canvas-100"
                        >
                          <MoreHorizontal size={17} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {openMenu !== null && menuPosition ? (
        <div
          ref={menuRef}
          className="fixed z-[80] max-h-[calc(100vh-32px)] w-[240px] overflow-auto rounded-[18px] border border-canvas-200 bg-white py-1.5 shadow-popover"
          style={{ top: `${menuPosition.top}px`, left: `${menuPosition.left}px` }}
        >
          <button
            type="button"
            onClick={handleViewPr}
            disabled={detailLoading}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100 disabled:opacity-60"
          >
            <Eye size={17} />
            {detailLoading ? 'Loading...' : 'View'}
          </button>
          {canEditPurchaseRequest ? (
            <button
              type="button"
              onClick={handleEditPr}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100"
            >
              <Pencil size={17} />
              Edit
            </button>
          ) : null}
          {canAddPurchaseRequest ? (
            <button
              type="button"
              onClick={handleDuplicatePr}
              className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100"
            >
              <Copy size={17} />
              Duplicate
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleOpenEmailModal}
            disabled={emailLoading}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100 disabled:opacity-60"
          >
            <Mail size={17} />
            {emailLoading ? 'Loading...' : 'Email'}
          </button>
          <button
            type="button"
            disabled={actionLoadingKey === filtered[openMenu]?.id}
            onClick={handleDownloadPrPdf}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100 disabled:opacity-60"
          >
            <Download size={17} />
            {actionLoadingKey === filtered[openMenu]?.id ? 'Downloading PDF...' : 'Download PDF'}
          </button>
          <button
            type="button"
            onClick={handleDownloadPrExcel}
            disabled={actionLoadingKey === `excel-${filtered[openMenu]?.id}`}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100 disabled:opacity-60"
          >
            <FileSpreadsheet size={17} />
            {actionLoadingKey === `excel-${filtered[openMenu]?.id}` ? 'Downloading Excel...' : 'Download Excel'}
          </button>
          <button
            type="button"
            disabled
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] text-ink-400"
          >
            <Link2 size={17} />
            Link to Inventory
          </button>
          <button
            type="button"
            onClick={openDeleteConfirm}
            disabled={Boolean(deleteLoadingId)}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-2.5 text-left text-[14px] text-rose-600 transition hover:bg-rose-50 disabled:opacity-60"
          >
            <Trash2 size={17} />
            Delete
          </button>
        </div>
      ) : null}

      <Modal
        open={Boolean(prPendingDelete)}
        onClose={() => {
          if (!deleteLoadingId) setPrPendingDelete(null)
        }}
        title="Delete Purchase Request"
        description={`Are you sure you want to delete ${prPendingDelete?.prNumber || prPendingDelete?.id || 'this purchase request'}? This action cannot be undone.`}
        width="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => setPrPendingDelete(null)}
              className="btn-secondary"
              disabled={Boolean(deleteLoadingId)}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleDeletePr(prPendingDelete?.id)}
              className="btn-danger"
              disabled={Boolean(deleteLoadingId)}
            >
              {deleteLoadingId ? 'Deleting…' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={showBulkDeleteModal}
        onClose={() => {
          if (!deleteLoadingId) setShowBulkDeleteModal(false)
        }}
        title="Delete Selected Purchase Requests"
        description={`Delete ${selectedPrIds.length} selected purchase request(s)? This action cannot be undone.`}
        width="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowBulkDeleteModal(false)}
              className="btn-secondary"
              disabled={Boolean(deleteLoadingId)}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleBulkDeletePrs}
              className="btn-danger"
              disabled={Boolean(deleteLoadingId) || !selectedPrIds.length}
            >
              {deleteLoadingId ? 'Deleting…' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(selectedPrDetail)}
        onClose={() => {
          if (!detailLoading) setSelectedPrDetail(null)
        }}
        title={selectedPrDetail?.prNumber || 'PR Details'}
        description="Request details and uploaded documents."
        width="max-w-6xl"
      >
        {selectedPrDetail ? (
          <div className="space-y-6">
            <div className="grid gap-6 md:grid-cols-3">
              <div>
                <p className="text-[15px] text-ink-500">Project</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedPrDetail.projectName}</p>
              </div>
              <div>
                <p className="text-[15px] text-ink-500">Work Order</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedPrDetail.workOrder}</p>
              </div>
              <div>
                <p className="text-[15px] text-ink-500">Floor No</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedPrDetail.floorNo}</p>
              </div>
              <div>
                <p className="text-[15px] text-ink-500">Flat No</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedPrDetail.flatNo}</p>
              </div>
              <div>
                <p className="text-[15px] text-ink-500">MIR No</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedPrDetail.mirNo}</p>
              </div>
              <div>
                <p className="text-[15px] text-ink-500">Date</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{formatDisplayDate(selectedPrDetail.date)}</p>
              </div>
              <div>
                <p className="text-[15px] text-ink-500">Created By</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedPrDetail.createdBy}</p>
              </div>
              <div>
                <p className="text-[15px] text-ink-500">Updated By</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedPrDetail.updatedBy}</p>
              </div>
              <div>
                <p className="text-[15px] text-ink-500">Urgency</p>
                <div className="mt-2">
                  <StatusBadge status={selectedPrDetail.urgency} />
                </div>
              </div>
              <div>
                <p className="text-[15px] text-ink-500">Approved By</p>
                <div className="mt-2 min-h-[96px] rounded-2xl border border-canvas-200 px-4 py-3 text-[18px] font-semibold text-ink-950">
                  {selectedPrDetail.approvedBy}
                </div>
              </div>
              <div>
                <p className="text-[15px] text-ink-500">Sample ID</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedPrDetail.sampleId}</p>
              </div>
            </div>

            <div>
              <p className="text-[15px] text-ink-500">Location</p>
              <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedPrDetail.location}</p>
            </div>

            <section className="rounded-[22px] border border-canvas-200 p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-[18px] font-bold text-ink-950">Items ({selectedPrDetail.items.length})</h4>
              </div>
              <div className="overflow-auto rounded-[18px] border border-canvas-200">
                <table className="min-w-full border-collapse">
                  <thead>
                    <tr className="bg-canvas-50">
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Item No</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Description</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Specification</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Brand</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Unit</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Qty</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Place</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedPrDetail.items.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-5 py-10 text-center text-sm text-ink-500">
                          No items found in this PR.
                        </td>
                      </tr>
                    ) : (
                      selectedPrDetail.items.map((item) => (
                        <tr key={item.id}>
                          <td className="border-b border-canvas-200 px-5 py-5 text-[16px] font-semibold text-ink-950">{item.itemNo}</td>
                          <td className="border-b border-canvas-200 px-5 py-5 text-[16px] leading-8 text-ink-800">{item.description}</td>
                          <td className="border-b border-canvas-200 px-5 py-5 text-[16px] leading-8 text-ink-800">{item.specification}</td>
                          <td className="border-b border-canvas-200 px-5 py-5 text-[16px] text-ink-800">{item.brand}</td>
                          <td className="border-b border-canvas-200 px-5 py-5 text-[16px] text-ink-800">{item.unit}</td>
                          <td className="border-b border-canvas-200 px-5 py-5 text-[16px] text-ink-800">{item.qty}</td>
                          <td className="border-b border-canvas-200 px-5 py-5 text-[16px] text-ink-800">{item.place}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="rounded-[22px] border border-canvas-200 p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-[18px] font-bold text-ink-950">Linked Purchase Orders</h4>
                <span className="inline-flex items-center rounded-full bg-brand-50 px-4 py-1.5 text-sm font-semibold text-brand-800">
                  {selectedPrDetail.purchaseOrders.length} PO(s)
                </span>
              </div>
              <div className="rounded-[18px] border border-dashed border-canvas-200 px-5 py-4 text-[16px] text-ink-500">
                {selectedPrDetail.purchaseOrders.length === 0
                  ? 'No PO linked to this PR.'
                  : selectedPrDetail.purchaseOrders.map((entry, index) => entry?.po_number || entry?.id || `PO ${index + 1}`).join(', ')}
              </div>
            </section>

            <section className="rounded-[22px] border border-canvas-200 p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-[18px] font-bold text-ink-950">Linked Delivery Challans (DC)</h4>
                <span className="inline-flex items-center rounded-full bg-brand-50 px-4 py-1.5 text-sm font-semibold text-brand-800">
                  {selectedPrDetail.deliveryChallans.length} DC(s)
                </span>
              </div>
              <div className="rounded-[18px] border border-dashed border-canvas-200 px-5 py-4 text-[16px] text-ink-500">
                {selectedPrDetail.deliveryChallans.length === 0
                  ? 'No DC linked to this PR.'
                  : selectedPrDetail.deliveryChallans
                      .map((entry, index) => entry?.dc_number || entry?.challan_number || entry?.id || `DC ${index + 1}`)
                      .join(', ')}
              </div>
            </section>

            <RecordHistoryPanel
              authToken={authToken}
              section="pr"
              entityType="pr"
              recordId={selectedPrDetail.id}
              source={selectedPrDetail.raw}
            />
          </div>
        ) : null}
      </Modal>

      <Modal
        open={emailModalOpen}
        onClose={closeEmailModal}
        title="Email Purchase Request"
        description="Enter the PO officer email address to send this PR."
        width="max-w-5xl"
      >
        {emailPrDetail ? (
          <div className="space-y-6">
            {emailError ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {emailError}
              </div>
            ) : null}

            <div className="rounded-[20px] border border-canvas-200 px-5 py-4">
              <p className="text-[18px] font-semibold text-ink-950">PR: {emailPrDetail.prNumber}</p>
              <p className="mt-1 text-[18px] font-semibold text-ink-950">Project: {emailPrDetail.projectName}</p>
            </div>

            <div>
              <p className="text-[16px] font-semibold text-ink-950">Attachment (optional)</p>
              <label className="mt-3 flex cursor-pointer flex-col items-center justify-center rounded-[22px] border border-dashed border-brand-200 bg-canvas-50 px-6 py-10 text-center transition-colors hover:bg-canvas-100">
                <Upload size={34} className="text-ink-500" />
                <p className="mt-4 text-[16px] font-medium text-ink-900">Drag and drop files here, or click to upload</p>
                <p className="mt-1 text-sm text-ink-500">Selected files will be attached when you send the email.</p>
                <input type="file" multiple className="hidden" onChange={handleEmailAttachmentChange} />
              </label>
              {emailForm.attachments.length > 0 ? (
                <div className="mt-3 rounded-[18px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                  <p className="text-sm font-semibold text-ink-800">Selected files</p>
                  <div className="mt-2 space-y-1 text-sm text-ink-600">
                    {emailForm.attachments.map((file) => (
                      <div key={`${file.name}-${file.size}`}>{file.name}</div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <div>
              <p className="text-[16px] font-semibold text-ink-950">Signature</p>
              <p className="mt-2 text-[15px] text-ink-500">No signature uploaded for this PR.</p>
            </div>

            <div>
              <label className="label !mb-2 !text-[15px] !normal-case !tracking-normal">Remarks (optional)</label>
              <textarea
                className="input min-h-[140px] resize-none text-[16px]"
                value={emailForm.message}
                onChange={(event) => setEmailForm((current) => ({ ...current, message: event.target.value }))}
                placeholder="Add any note for the PO officer..."
              />
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="label !mb-2 !text-[15px] !normal-case !tracking-normal">PO Officer Email</label>
                <input
                  type="email"
                  className="input text-[16px]"
                  value={emailForm.to}
                  onChange={(event) => setEmailForm((current) => ({ ...current, to: event.target.value }))}
                  placeholder="Enter PO officer email"
                />
              </div>
              <div>
                <label className="label !mb-2 !text-[15px] !normal-case !tracking-normal">CC (optional)</label>
                <input
                  className="input text-[16px]"
                  value={emailForm.cc}
                  onChange={(event) => setEmailForm((current) => ({ ...current, cc: event.target.value }))}
                  placeholder="Comma-separated emails"
                />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-3">
              <button type="button" onClick={closeEmailModal} className="btn-secondary" disabled={emailSending}>
                Cancel
              </button>
              <button type="button" onClick={handleDownloadEmailPdf} className="btn-secondary" disabled={emailSending}>
                <Download size={18} />
                Download
              </button>
              <button type="button" onClick={handleSendEmail} className="btn-primary" disabled={emailSending}>
                <Mail size={18} />
                {emailSending ? 'Sending...' : 'Send Email'}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}

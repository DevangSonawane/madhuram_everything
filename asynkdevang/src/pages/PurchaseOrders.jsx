import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { CalendarDays, Copy, Download, Eye, History, Mail, MoreHorizontal, PencilLine, Plus, RefreshCw, Trash2, Upload } from 'lucide-react'
import { useApp } from '../context/AppContext'
import Modal from '../components/Modal'
import PageHeader from '../components/PageHeader'
import EmptyState from '../components/EmptyState'
import RecordHistoryPanel from '../components/RecordHistoryPanel'
import { downloadPurchaseOrderPdf } from '../lib/poPdf'
import { toDateFilterValue } from '../lib/dateFilters'
import { extractVendors, getVendorContacts } from '../lib/vendorApi'

const API_BASE_URL = 'https://api.madhuram.enterprises'

function pickFirstText(...values) {
  for (const value of values) {
    if (value == null) continue
    const text = String(value).trim()
    if (text) return text
  }
  return ''
}

function formatDate(value) {
  if (!value) return '-'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return String(value)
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

function formatCurrency(value) {
  if (value === null || value === undefined || value === '') return '-'
  const amount = Number(value)
  if (Number.isNaN(amount)) return String(value)
  return amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function formatPercent(value) {
  const amount = Number(String(value ?? '').replace(/,/g, '').trim())
  if (!Number.isFinite(amount) || amount === 0) return '-'
  return `${Number(amount.toFixed(2))}%`
}

function parseNumericValue(value, fallback = 0) {
  const amount = Number(String(value ?? '').replace(/,/g, '').trim())
  return Number.isFinite(amount) ? amount : fallback
}

function extractPoItems(record) {
  if (Array.isArray(record?.items)) return record.items
  if (Array.isArray(record?.po_items)) return record.po_items
  if (Array.isArray(record?.line_items)) return record.line_items
  return []
}

function extractPriceChangeLogs(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.price_change_logs)) return payload.price_change_logs
  if (Array.isArray(payload?.logs)) return payload.logs
  if (Array.isArray(payload?.data?.price_change_logs)) return payload.data.price_change_logs
  if (Array.isArray(payload?.data?.logs)) return payload.data.logs
  if (Array.isArray(payload?.data)) return payload.data
  if (Array.isArray(payload?.items)) return payload.items
  return []
}

function expandPriceChangeLogs(logs) {
  return logs.flatMap((log) => {
    const changes = Array.isArray(log?.meta?.changes) ? log.meta.changes : []
    if (!changes.length) return [log]

    return changes.map((change) => ({
      ...log,
      ...change,
      performed_by_name: log?.performed_by_name,
      created_at: log?.created_at,
      order_no: log?.order_no,
      vendor_name: change?.vendor_name || log?.vendor_name,
    }))
  })
}

function hasPriceChange(payload, logs) {
  return Boolean(
    payload?.price_changed ??
    payload?.has_price_change ??
    payload?.data?.price_changed ??
    payload?.data?.has_price_change ??
    logs.length
  )
}

function formatLogValue(value) {
  if (value == null || value === '') return '-'
  if (typeof value === 'object') return value.name || value.user_name || value.email || value.id || JSON.stringify(value)
  return String(value)
}

function getPoFinancialSummary(po) {
  const raw = po?.raw || {}
  const items = extractPoItems(raw)

  const subtotal = raw?.subtotal ?? raw?.subtotal_amount ?? items.reduce((sum, item) => sum + parseNumericValue(item?.amount ?? item?.Amount, 0), 0)
  const discountPercent = raw?.discount ?? raw?.discount_percent ?? raw?.discount?.percent ?? ''
  const discountAmount = raw?.discount_amount ?? raw?.discount?.amount ?? 0
  const cgstPercent = raw?.cgst ?? raw?.cgst_percent ?? raw?.taxes?.cgst?.percent ?? ''
  const cgstAmount = raw?.cgst_amount ?? raw?.taxes?.cgst?.amount ?? 0
  const sgstPercent = raw?.sgst ?? raw?.sgst_percent ?? raw?.taxes?.sgst?.percent ?? ''
  const sgstAmount = raw?.sgst_amount ?? raw?.taxes?.sgst?.amount ?? 0
  const totalAmount = raw?.total_amount ?? raw?.grand_total ?? raw?.amount ?? po?.totalAmount ?? 0

  return {
    subtotal,
    discountPercent,
    discountAmount,
    cgstPercent,
    cgstAmount,
    sgstPercent,
    sgstAmount,
    totalAmount,
  }
}

function getPoItemFinancials(item, summary) {
  const baseAmount = parseNumericValue(item?.amount ?? item?.Amount, 0)
  const subtotal = parseNumericValue(summary?.subtotal, 0)
  const totalDiscountAmount = parseNumericValue(summary?.discountAmount, 0)
  const totalGstAmount = parseNumericValue(summary?.cgstAmount, 0) + parseNumericValue(summary?.sgstAmount, 0)
  const afterDiscount = Math.max(0, subtotal - totalDiscountAmount)

  if (!baseAmount) {
    return {
      discountAmount: 0,
      gstAmount: 0,
      totalAmount: 0,
    }
  }

  const discountAmount = subtotal > 0 ? (totalDiscountAmount * baseAmount) / subtotal : 0
  const taxableAmount = Math.max(0, baseAmount - discountAmount)
  const gstAmount = afterDiscount > 0 ? (totalGstAmount * taxableAmount) / afterDiscount : 0

  return {
    discountAmount,
    gstAmount,
    totalAmount: taxableAmount + gstAmount,
  }
}

function normalizePo(entry, index) {
  const items = extractPoItems(entry)

  const resolvedId = entry?.id || entry?.po_id || entry?.purchase_order_id || `po-${index + 1}`

  return {
    id: resolvedId,
    projectId: String(entry?.project_id || entry?.projectId || ''),
    comparisonId: entry?.comparison_id ?? entry?.vendor_comparison_id ?? entry?.vendor_source_id ?? 0,
    poNo: `PO-${resolvedId}`,
    orderNo: pickFirstText(entry?.order_no, entry?.order_number, entry?.po_number, entry?.orderNo, '-'),
    sampleId: pickFirstText(entry?.sample_id, entry?.sampleId, entry?.sample?.sample_id, entry?.sample?.id, entry?.raw?.sample_id),
    vendorName:
      entry?.vendor_name ||
      entry?.vendor?.vendor_name ||
      entry?.vendor?.name ||
      entry?.approved_vendor_name ||
      '-',
    status: entry?.status || entry?.po_status || 'Draft',
    totalAmount:
      entry?.total_amount ??
      entry?.grand_total ??
      entry?.amount ??
      items.reduce((sum, item) => sum + (Number(item?.amount) || 0), 0),
    itemCount: entry?.item_count ?? items.length,
    createdAt: entry?.date || entry?.created_at || entry?.updated_at || '',
    updatedAt: entry?.updated_at || '',
    createdBy: getActorName(entry?.created_by_name ?? entry?.created_by?.name ?? entry?.created_by ?? entry?.createdBy),
    updatedBy: getActorName(entry?.updated_by_name ?? entry?.updated_by?.name ?? entry?.updated_by ?? entry?.updatedBy),
    vendorEmail:
      entry?.vendor_email ||
      entry?.vendor?.vendor_email ||
      entry?.vendor?.email ||
      entry?.approved_vendor_details?.vendor_email ||
      entry?.approved_vendor_details?.email ||
      '',
    raw: entry,
  }
}

function normalizeVendorOption(vendor, index) {
  const primaryContact = getVendorContacts(vendor)[0] || {}
  return {
    id: String(vendor?.id || vendor?.vendor_id || `vendor-${index + 1}`),
    name: pickFirstText(vendor?.vendor_company_name, vendor?.vendor_name, vendor?.name, vendor?.company_name, `Vendor ${index + 1}`),
    email: pickFirstText(
      primaryContact.email,
      vendor?.vendor_email,
      vendor?.email,
      vendor?.email_address,
      vendor?.company_email,
      vendor?.official_email,
      vendor?.primary_email,
      vendor?.contact?.email,
      vendor?.contact?.vendor_email
    ),
  }
}

function StatusPill({ status }) {
  const normalized = String(status || 'Draft')
  const lower = normalized.toLowerCase()
  const isSubmitted = lower.includes('submit') || lower.includes('approve')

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

function PriceChangePill({ status }) {
  const labels = {
    changed: 'Price changed',
    unchanged: 'No price change',
    unavailable: 'Status unavailable',
  }
  const styles = {
    changed: 'border-amber-200 bg-amber-50 text-amber-700',
    unchanged: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    unavailable: 'border-canvas-200 bg-canvas-50 text-ink-500',
  }
  const normalized = status || 'loading'

  return (
    <span className={`inline-flex items-center rounded-full border px-3 py-1 text-sm font-semibold ${styles[normalized] || 'border-canvas-200 bg-canvas-50 text-ink-500'}`}>
      {labels[normalized] || 'Checking...'}
    </span>
  )
}

export default function PurchaseOrders() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { projects, authToken, user, hasFunctionAccess } = useApp()
  const canAddPurchaseOrder = hasFunctionAccess(
    'purchase_order_add',
    'add_purchase_order',
    'purchase_orders_add',
    'purchase_order_create',
    'create_purchase_order',
    'purchase_orders_create',
    'po_add',
    'po_create'
  )
  const canEditPurchaseOrder = hasFunctionAccess(
    'purchase_order_edit',
    'edit_purchase_order',
    'purchase_orders_edit',
    'po_edit'
  )
  const project = projects.find((entry) => String(entry.id) === String(id))
  const name = project?.name || 'Project'

  const [purchaseOrders, setPurchaseOrders] = useState([])
  const [priceChangeStatus, setPriceChangeStatus] = useState({})
  const [priceLogsPo, setPriceLogsPo] = useState(null)
  const [priceLogs, setPriceLogs] = useState([])
  const [priceLogsLoading, setPriceLogsLoading] = useState(false)
  const [priceLogsError, setPriceLogsError] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [openMenu, setOpenMenu] = useState(null)
  const [menuPosition, setMenuPosition] = useState(null)
  const [selectedPo, setSelectedPo] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [poPendingDelete, setPoPendingDelete] = useState(null)
  const [deleteLoadingId, setDeleteLoadingId] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [actionLoadingId, setActionLoadingId] = useState('')
  const [emailPo, setEmailPo] = useState(null)
  const [emailLoading, setEmailLoading] = useState(false)
  const [emailSending, setEmailSending] = useState(false)
  const [emailError, setEmailError] = useState('')
  const [vendors, setVendors] = useState([])
  const [vendorsLoading, setVendorsLoading] = useState(false)
  const [emailForm, setEmailForm] = useState({
    vendorId: '',
    to: '',
    cc: '',
    message: '',
    attachments: [],
  })
  const [sampleFilter, setSampleFilter] = useState('All')
  const [dateFilter, setDateFilter] = useState('')
  const menuRef = useRef(null)

  const requestPriceChangeLogs = async (po) => {
    const params = new URLSearchParams({
      project_id: String(Number(id) || id || ''),
      po_id: String(po?.id || ''),
      limit: '100',
      offset: '0',
    })
    const response = await fetch(`${API_BASE_URL}/api/po/price-change-logs?${params.toString()}`, {
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
    })
    const text = await response.text()
    const data = text ? JSON.parse(text) : null
    if (!response.ok) {
      throw new Error(data?.message || data?.detail || `Failed to load price change logs (${response.status}).`)
    }
    const logs = extractPriceChangeLogs(data)
    return { logs: expandPriceChangeLogs(logs), changed: hasPriceChange(data, logs) }
  }

  const loadPriceChangeStatuses = async (pos) => {
    setPriceChangeStatus({})
    if (!pos.length) return

    const statusEntries = await Promise.all(
      pos.map(async (po) => {
        try {
          const result = await requestPriceChangeLogs(po)
          return [String(po.id), { status: result.changed ? 'changed' : 'unchanged', logs: result.logs }]
        } catch (nextError) {
          return [String(po.id), { status: 'unavailable', logs: [], error: nextError.message }]
        }
      })
    )
    setPriceChangeStatus(Object.fromEntries(statusEntries))
  }

  const loadPurchaseOrders = async () => {
    setLoading(true)
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/po/project/${id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load purchase orders (${response.status}).`)
      }

      const source = Array.isArray(data)
        ? data
        : data?.purchase_orders || data?.pos || data?.po || data?.data?.purchase_orders || data?.data || data?.items || []

      const normalized = (Array.isArray(source) ? source : []).map(normalizePo)
      setPurchaseOrders(normalized)
      // Price-change status is deliberately loaded for every PO on every list load.
      loadPriceChangeStatuses(normalized)
    } catch (nextError) {
      setError(nextError.message || 'Unable to load purchase orders.')
      setPurchaseOrders([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadPurchaseOrders()
  }, [authToken, id])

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

  const sampleOptions = useMemo(
    () => Array.from(new Set(purchaseOrders.map((entry) => String(entry.sampleId || '').trim()).filter(Boolean))).sort(),
    [purchaseOrders]
  )

  const filteredPos = useMemo(
    () =>
      purchaseOrders
        .filter(
          (entry) =>
            (!entry.projectId || entry.projectId === String(id)) &&
            (sampleFilter === 'All' || String(entry.sampleId) === sampleFilter) &&
            (!dateFilter || toDateFilterValue(entry.createdAt) === dateFilter)
        )
        .sort((a, b) => {
          const aDate = new Date(a.createdAt || a.updatedAt).getTime()
          const bDate = new Date(b.createdAt || b.updatedAt).getTime()
          return (Number.isNaN(bDate) ? 0 : bDate) - (Number.isNaN(aDate) ? 0 : aDate)
        }),
    [purchaseOrders, id, sampleFilter, dateFilter]
  )

  const totalPos = filteredPos.length
  const submittedCount = filteredPos.filter((entry) => String(entry.status).toLowerCase().includes('submit')).length
  const draftCount = totalPos - submittedCount

  const toggleActionMenu = (index, event) => {
    if (openMenu === index) {
      setOpenMenu(null)
      setMenuPosition(null)
      return
    }

    const rect = event.currentTarget.getBoundingClientRect()
    const menuWidth = 220
    const menuHeight = 304
    const viewportPadding = 16
    setOpenMenu(index)
    setMenuPosition({
      top: Math.min(
        window.innerHeight - menuHeight - viewportPadding,
        Math.max(viewportPadding, rect.bottom + 8 > window.innerHeight - menuHeight - viewportPadding ? rect.top - menuHeight - 8 : rect.bottom + 8)
      ),
      left: Math.min(window.innerWidth - menuWidth - viewportPadding, Math.max(viewportPadding, rect.right - menuWidth + rect.width)),
    })
  }

  const closeActionMenu = () => {
    setOpenMenu(null)
    setMenuPosition(null)
  }

  const handleViewPriceLogs = async (po) => {
    if (!po?.id) return

    closeActionMenu()
    setPriceLogsPo(po)
    setPriceLogs([])
    setPriceLogsError('')
    setPriceLogsLoading(true)

    try {
      const result = await requestPriceChangeLogs(po)
      setPriceLogs(result.logs)
      setPriceChangeStatus((current) => ({
        ...current,
        [String(po.id)]: { status: result.changed ? 'changed' : 'unchanged', logs: result.logs },
      }))
    } catch (nextError) {
      setPriceLogsError(nextError.message || 'Unable to load price change logs.')
    } finally {
      setPriceLogsLoading(false)
    }
  }

  const fetchPoDetail = async (poId) => {
    const response = await fetch(`${API_BASE_URL}/api/po/${poId}`, {
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
    })

    const text = await response.text()
    const data = text ? JSON.parse(text) : null

    if (!response.ok) {
      throw new Error(data?.message || data?.detail || `Failed to load purchase order (${response.status}).`)
    }

    const source = data?.purchase_order || data?.po || data?.data?.purchase_order || data?.data || data
    return normalizePo(source || {}, 0)
  }

  const handleViewPo = async (po) => {
    if (!po?.id) return

    setSelectedPo(po)
    setDetailLoading(true)
    setDetailError('')
    closeActionMenu()

    try {
      const detail = await fetchPoDetail(po.id)
      setSelectedPo(detail)
    } catch (nextError) {
      setDetailError(nextError.message || 'Unable to load purchase order details.')
    } finally {
      setDetailLoading(false)
    }
  }

  const handleEditPo = (po) => {
    if (!po?.id) return
    closeActionMenu()
    navigate(`/projects/${id}/purchase-orders/new?poId=${po.id}&mode=edit`)
  }

  const handleDuplicatePo = (po) => {
    if (!po?.id) return
    closeActionMenu()
    navigate(`/projects/${id}/purchase-orders/new?poId=${po.id}&mode=duplicate`)
  }

  const closeEmailModal = () => {
    if (emailSending) return
    setEmailPo(null)
    setEmailLoading(false)
    setEmailError('')
    setEmailForm({
      vendorId: '',
      to: '',
      cc: '',
      message: '',
      attachments: [],
    })
  }

  const handleEmailAttachmentChange = (event) => {
    setEmailForm((current) => ({
      ...current,
      attachments: Array.from(event.target.files || []),
    }))
  }

  const handleEmailPo = async (po) => {
    if (!po?.id) return

    setEmailLoading(true)
    setVendorsLoading(true)
    setEmailError('')
    setActionMessage('')
    closeActionMenu()

    try {
      const [detail, vendorsResponse] = await Promise.all([
        fetchPoDetail(po.id),
        fetch(`${API_BASE_URL}/api/vendors`, {
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        }).then(async (response) => {
          const text = await response.text()
          const data = text ? JSON.parse(text) : null
          if (!response.ok) {
            throw new Error(data?.message || data?.detail || `Failed to load vendors (${response.status}).`)
          }
          return extractVendors(data).map(normalizeVendorOption)
        }),
      ])

      setEmailPo(detail)
      setVendors(vendorsResponse)
      const matchedVendor =
        vendorsResponse.find((vendor) => vendor.email && detail.vendorEmail && vendor.email === detail.vendorEmail) ||
        vendorsResponse.find((vendor) => vendor.name === detail.vendorName) ||
        null
      setEmailForm({
        vendorId: matchedVendor?.id || '',
        to: matchedVendor?.email || detail.vendorEmail || '',
        cc: '',
        message: '',
        attachments: [],
      })
    } catch (nextError) {
      setError(nextError.message || 'Unable to load purchase order details.')
      setEmailPo(null)
      setVendors([])
    } finally {
      setEmailLoading(false)
      setVendorsLoading(false)
    }
  }

  const handleSendPoEmail = async () => {
    if (!emailPo?.id) return
    if (!emailForm.to.trim()) {
      setEmailError('Vendor email is required.')
      return
    }

    setEmailSending(true)
    setEmailError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/po/${emailPo.id}/send-email`, {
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
        throw new Error(data?.message || data?.detail || `Failed to send purchase order email (${response.status}).`)
      }

      closeEmailModal()
    } catch (nextError) {
      setEmailError(nextError.message || 'Unable to send purchase order email.')
    } finally {
      setEmailSending(false)
    }
  }

  const handleDownloadPo = (po) => {
    if (!po?.id) return

    const run = async () => {
      setActionLoadingId(String(po.id))
      setError('')
      setActionMessage('')

      try {
        const detail = await fetchPoDetail(po.id)
        await downloadPurchaseOrderPdf(detail.raw, {
          fileName: `Purchase-Order-${String(detail.poNo || detail.id || 'PO').trim()}.pdf`,
        })
      } catch (nextError) {
        setError(nextError.message || 'Unable to download purchase order PDF.')
      } finally {
        setActionLoadingId('')
      }
    }

    closeActionMenu()
    run()
  }

  const openDeleteConfirm = (po) => {
    setPoPendingDelete(po)
    closeActionMenu()
  }

  const handleDeletePo = async (poId) => {
    if (!poId) return

    setDeleteLoadingId(String(poId))
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/po/${poId}`, {
        method: 'DELETE',
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to delete purchase order (${response.status}).`)
      }

      setPurchaseOrders((current) => current.filter((entry) => String(entry.id) !== String(poId)))
      setPoPendingDelete(null)
    } catch (nextError) {
      setError(nextError.message || 'Unable to delete purchase order.')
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
          { label: 'Purchase Orders' },
        ]}
        tint
        title="Purchase Orders"
        description="Manage purchase orders and create new ones when needed."
        actions={
          <>
            <button type="button" onClick={loadPurchaseOrders} className="btn-secondary" disabled={loading}>
              <RefreshCw size={15} />
              {loading ? 'Refreshing...' : 'Refresh'}
            </button>
            {canAddPurchaseOrder ? (
              <button type="button" onClick={() => navigate(`/projects/${id}/purchase-orders/new`)} className="btn-primary">
                <Plus size={15} />
                Create PO
              </button>
            ) : null}
          </>
        }
      />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card p-5">
          <p className="text-[13px] text-ink-500">Total POs</p>
          <p className="mt-2 text-[34px] font-bold leading-none text-ink-950">{totalPos}</p>
        </div>
        <div className="card p-5">
          <p className="text-[13px] text-ink-500">Submitted</p>
          <p className="mt-2 text-[34px] font-bold leading-none text-ink-950">{submittedCount}</p>
        </div>
        <div className="card p-5">
          <p className="text-[13px] text-ink-500">Draft / Other</p>
          <p className="mt-2 text-[34px] font-bold leading-none text-ink-950">{draftCount}</p>
        </div>
      </div>

      <section className="card mt-7 overflow-hidden">
        <div className="border-b border-canvas-200 px-6 py-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:justify-end">
            <select value={sampleFilter} onChange={(event) => setSampleFilter(event.target.value)} className="input sm:w-52">
              <option value="All">All Samples</option>
              {sampleOptions.map((sampleId) => (
                <option key={sampleId} value={sampleId}>
                  {sampleId}
                </option>
              ))}
            </select>
            <input type="date" className="input sm:w-52" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} />
          </div>
        </div>
        <div className="border-b border-canvas-200 p-6">
          <h2 className="text-[20px] font-bold text-ink-950">PO List</h2>
          <p className="mt-1 text-[13px] text-ink-500">All purchase orders for the selected project.</p>
        </div>

        {error ? <div className="border-b border-canvas-200 bg-rose-50 px-7 py-3 text-sm text-rose-700">{error}</div> : null}

        {loading ? (
          <div className="px-6 py-10 text-sm text-ink-500">Loading purchase orders...</div>
        ) : filteredPos.length === 0 ? (
          <EmptyState
            title="No purchase orders yet"
            description={sampleFilter !== 'All' || dateFilter ? 'No purchase orders match the current filters.' : 'Create a purchase order to start tracking vendor orders for this project.'}
            action={canAddPurchaseOrder ? (
              <button type="button" onClick={() => navigate(`/projects/${id}/purchase-orders/new`)} className="btn-primary mt-2">
                <Plus size={15} />
                Create PO
              </button>
            ) : null}
          />
        ) : (
          <div className="p-6 pt-5">
            <div className="overflow-hidden rounded-[20px] border border-canvas-200">
              <div className="overflow-auto">
                <table className="min-w-full border-collapse">
                  <thead>
                    <tr className="bg-canvas-50">
                      <th className="border-b border-canvas-200 px-4 py-3.5 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Order No</th>
                      <th className="border-b border-canvas-200 px-4 py-3.5 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Date</th>
                      <th className="border-b border-canvas-200 px-4 py-3.5 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Created By</th>
                      <th className="border-b border-canvas-200 px-4 py-3.5 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Updated</th>
                      <th className="border-b border-canvas-200 px-4 py-3.5 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Updated By</th>
                      <th className="border-b border-canvas-200 px-4 py-3.5 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Vendor</th>
                      <th className="border-b border-canvas-200 px-4 py-3.5 text-right text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Items</th>
                      <th className="border-b border-canvas-200 px-4 py-3.5 text-right text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Total</th>
                      <th className="border-b border-canvas-200 px-4 py-3.5 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Status</th>
                      <th className="border-b border-canvas-200 px-4 py-3.5 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Price change</th>
                      <th className="border-b border-canvas-200 px-4 py-3.5 text-right text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPos.map((entry, index) => (
                      <tr key={entry.id}>
                        <td className="border-b border-canvas-200 px-4 py-4 text-[14px] font-semibold text-ink-950">{entry.orderNo}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{formatDate(entry.createdAt)}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{entry.createdBy}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{formatDate(entry.updatedAt)}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{entry.updatedBy}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{entry.vendorName}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-950">{entry.itemCount}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-950">{formatCurrency(entry.totalAmount)}</td>
                        <td className="border-b border-canvas-200 px-4 py-4">
                          <StatusPill status={entry.status} />
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-4">
                          <PriceChangePill status={priceChangeStatus[String(entry.id)]?.status} />
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-4">
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={(event) => toggleActionMenu(index, event)}
                              className="flex h-10 w-10 items-center justify-center rounded-[12px] border border-canvas-200 bg-white text-ink-700 shadow-soft transition hover:border-brand-200 hover:text-brand-700"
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
            </div>
          </div>
        )}
      </section>

      {actionMessage ? (
        <div className="mt-4 rounded-[16px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {actionMessage}
        </div>
      ) : null}

      {openMenu !== null && menuPosition ? (
        <div
          ref={menuRef}
          className="fixed z-50 w-[200px] max-w-[calc(100vw-24px)] overflow-hidden rounded-[18px] border border-canvas-200 bg-white shadow-popover"
          style={{ top: menuPosition.top, left: menuPosition.left }}
        >
          <button
            type="button"
            onClick={() => handleViewPo(filteredPos[openMenu])}
            className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-[13px] font-medium text-ink-900 transition hover:bg-canvas-50"
          >
            <Eye size={16} />
            View
          </button>
          <button
            type="button"
            onClick={() => handleViewPriceLogs(filteredPos[openMenu])}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-3.5 py-2.5 text-left text-[13px] font-medium text-ink-900 transition hover:bg-canvas-50"
          >
            <History size={16} />
            View logs
          </button>
          <button
            type="button"
            onClick={() => handleEmailPo(filteredPos[openMenu])}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-3.5 py-2.5 text-left text-[13px] font-medium text-ink-900 transition hover:bg-canvas-50"
          >
            <Mail size={16} />
            Email
          </button>
          <button
            type="button"
            onClick={() => handleDownloadPo(filteredPos[openMenu])}
            disabled={Boolean(actionLoadingId)}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-3.5 py-2.5 text-left text-[13px] font-medium text-ink-900 transition hover:bg-canvas-50 disabled:opacity-60"
          >
            <Download size={16} />
            {actionLoadingId ? 'Downloading...' : 'Download'}
          </button>
          {canEditPurchaseOrder ? (
            <button
              type="button"
              onClick={() => handleEditPo(filteredPos[openMenu])}
              className="flex w-full items-center gap-3 border-t border-canvas-200 px-3.5 py-2.5 text-left text-[13px] font-medium text-ink-900 transition hover:bg-canvas-50"
            >
              <PencilLine size={16} />
              Edit
            </button>
          ) : null}
          {canAddPurchaseOrder ? (
            <button
              type="button"
              onClick={() => handleDuplicatePo(filteredPos[openMenu])}
              className="flex w-full items-center gap-3 border-t border-canvas-200 px-3.5 py-2.5 text-left text-[13px] font-medium text-ink-900 transition hover:bg-canvas-50"
            >
              <Copy size={16} />
              Duplicate
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => openDeleteConfirm(filteredPos[openMenu])}
            disabled={Boolean(deleteLoadingId)}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-3.5 py-2.5 text-left text-[13px] font-medium text-rose-600 transition hover:bg-rose-50 disabled:opacity-60"
          >
            <Trash2 size={16} />
            Delete
          </button>
        </div>
      ) : null}

      <Modal
        open={Boolean(emailPo) || emailLoading}
        onClose={closeEmailModal}
        title="Email Purchase Order"
        description="Select vendors. The selected PO will be sent to their email addresses."
        width="max-w-4xl"
      >
        {emailLoading ? (
          <div className="py-10 text-center text-[15px] text-ink-500">Loading purchase order details...</div>
        ) : (
          <div className="space-y-6">
            {emailError ? (
              <div className="rounded-[16px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                {emailError}
              </div>
            ) : null}

            <div>
              <label className="label !mb-2 !text-[15px] !normal-case !tracking-normal">Vendors</label>
              <select
                className="input text-[16px]"
                value={emailForm.vendorId}
                onChange={(event) => {
                  const nextVendorId = event.target.value
                  const nextVendor = vendors.find((vendor) => vendor.id === nextVendorId)
                  setEmailForm((current) => ({
                    ...current,
                    vendorId: nextVendorId,
                    to: nextVendor?.email || '',
                  }))
                }}
                disabled={vendorsLoading}
              >
                <option value="">{vendorsLoading ? 'Loading vendors...' : 'Select Vendors'}</option>
                {vendors.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.email ? `${vendor.name} (${vendor.email})` : vendor.name}
                  </option>
                ))}
              </select>
              <input
                type="email"
                className="input mt-3 text-[16px]"
                value={emailForm.to}
                onChange={(event) => setEmailForm((current) => ({ ...current, to: event.target.value }))}
                placeholder="Vendor email"
              />
            </div>

            <div>
              <label className="label !mb-2 !text-[15px] !normal-case !tracking-normal">Attachment (optional)</label>
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-[22px] border border-dashed border-brand-200 bg-white px-6 py-10 text-center transition-colors hover:bg-canvas-50">
                <Upload size={30} className="text-ink-500" />
                <p className="mt-4 text-[16px] font-medium text-ink-900">Drag and drop files here, or click to upload</p>
                <p className="mt-1 text-sm text-ink-500">Selected files will be uploaded and attached when you send the email.</p>
                <input type="file" multiple className="hidden" onChange={handleEmailAttachmentChange} />
              </label>
              {emailForm.attachments.length > 0 ? (
                <div className="mt-3 rounded-[18px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                  <div className="space-y-1 text-sm text-ink-600">
                    {emailForm.attachments.map((file) => (
                      <div key={`${file.name}-${file.size}`}>{file.name}</div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <div>
              <label className="label !mb-2 !text-[15px] !normal-case !tracking-normal">Remarks (optional)</label>
              <textarea
                className="input min-h-[120px] resize-none text-[16px]"
                value={emailForm.message}
                onChange={(event) => setEmailForm((current) => ({ ...current, message: event.target.value }))}
                placeholder="Add any note for the vendor(s)..."
              />
            </div>

            <div className="flex flex-wrap justify-end gap-3">
              <button type="button" onClick={closeEmailModal} className="btn-secondary" disabled={emailSending}>
                Cancel
              </button>
              <button type="button" onClick={handleSendPoEmail} className="btn-primary" disabled={emailSending}>
                <Mail size={18} />
                {emailSending ? 'Sending...' : 'Send Email'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(priceLogsPo)}
        onClose={() => {
          if (!priceLogsLoading) {
            setPriceLogsPo(null)
            setPriceLogsError('')
          }
        }}
        title={`${priceLogsPo?.poNo || 'Purchase Order'} price logs`}
        description="Price changes recorded against the vendor comparison price."
        width="max-w-5xl"
      >
        {priceLogsLoading ? (
          <div className="py-10 text-center text-[15px] text-ink-500">Loading price change logs...</div>
        ) : priceLogsError ? (
          <div className="rounded-[18px] border border-rose-200 bg-rose-50 px-4 py-3 text-[14px] text-rose-700">{priceLogsError}</div>
        ) : priceLogs.length === 0 ? (
          <div className="rounded-[18px] border border-emerald-200 bg-emerald-50 px-4 py-4 text-[14px] text-emerald-800">No price changes recorded for this purchase order.</div>
        ) : (
          <div className="overflow-hidden rounded-[18px] border border-canvas-200">
            <div className="overflow-auto">
              <table className="min-w-full border-collapse">
                <thead>
                  <tr className="bg-canvas-50">
                    <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Item</th>
                    <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Description</th>
                    <th className="border-b border-canvas-200 px-4 py-3 text-right text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Vendor price</th>
                    <th className="border-b border-canvas-200 px-4 py-3 text-right text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">PO price</th>
                    <th className="border-b border-canvas-200 px-4 py-3 text-right text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Difference</th>
                    <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Vendor</th>
                    <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Changed by</th>
                    <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {priceLogs.map((log, index) => {
                    const itemLabel = log?.item_no || log?.item_code || log?.boq_item_code || '-'
                    const description = log?.description || log?.item_description || '-'
                    const previousPrice = log?.vendor_rate ?? log?.old_price ?? log?.previous_price ?? log?.old_rate ?? log?.previous_rate ?? log?.comparison_price ?? log?.vendor_comparison_price
                    const poPrice = log?.po_rate ?? log?.new_price ?? log?.current_price ?? log?.new_rate ?? log?.current_rate ?? log?.po_price ?? log?.rate
                    const difference = log?.difference ?? (Number.isFinite(Number(poPrice)) && Number.isFinite(Number(previousPrice)) ? Number(poPrice) - Number(previousPrice) : null)
                    const changedBy = log?.performed_by_name || log?.changed_by_name || log?.user_name || log?.changed_by || log?.created_by_name || log?.created_by
                    const vendorName = log?.vendor_name || '-'
                    const changedAt = log?.created_at || log?.changed_at || log?.updated_at || log?.date
                    return (
                      <tr key={`${priceLogsPo?.id}-${index}`}>
                        <td className="border-b border-canvas-200 px-4 py-3 text-[14px] text-ink-800">{formatLogValue(itemLabel)}</td>
                        <td className="border-b border-canvas-200 px-4 py-3 text-[14px] text-ink-800">{formatLogValue(description)}</td>
                        <td className="border-b border-canvas-200 px-4 py-3 text-right text-[14px] text-ink-800">{formatCurrency(previousPrice)}</td>
                        <td className="border-b border-canvas-200 px-4 py-3 text-right text-[14px] font-semibold text-ink-950">{formatCurrency(poPrice)}</td>
                        <td className={`border-b border-canvas-200 px-4 py-3 text-right text-[14px] font-semibold ${Number(difference) > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>{formatCurrency(difference)}</td>
                        <td className="border-b border-canvas-200 px-4 py-3 text-[14px] text-ink-800">{formatLogValue(vendorName)}</td>
                        <td className="border-b border-canvas-200 px-4 py-3 text-[14px] text-ink-800">{formatLogValue(changedBy)}</td>
                        <td className="border-b border-canvas-200 px-4 py-3 text-[14px] text-ink-800">{formatDate(changedAt)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(selectedPo)}
        onClose={() => {
          if (!detailLoading) {
            setSelectedPo(null)
            setDetailError('')
          }
        }}
        title={selectedPo?.poNo || 'Purchase Order'}
        description="Review purchase order details and line items."
        width="max-w-6xl"
      >
        {detailLoading ? (
          <div className="py-10 text-center text-[15px] text-ink-500">Loading purchase order details...</div>
        ) : detailError ? (
          <div className="rounded-[18px] border border-rose-200 bg-rose-50 px-4 py-3 text-[14px] text-rose-700">{detailError}</div>
        ) : selectedPo ? (
          <div className="space-y-6">
            {(() => {
              const summary = getPoFinancialSummary(selectedPo)
              return (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">PO No</p>
                    <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedPo.poNo}</p>
                  </div>
                  <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Vendor</p>
                    <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedPo.vendorName}</p>
                  </div>
                  <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Date</p>
                    <p className="mt-2 text-[18px] font-semibold text-ink-950">{formatDate(selectedPo.createdAt)}</p>
                  </div>
                  <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Created By</p>
                    <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedPo.createdBy}</p>
                  </div>
                  <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Updated By</p>
                    <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedPo.updatedBy}</p>
                  </div>
                  <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Total</p>
                    <p className="mt-2 text-[18px] font-semibold text-ink-950">{formatCurrency(summary.totalAmount)}</p>
                  </div>
                </div>
              )
            })()}

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {(() => {
                const summary = getPoFinancialSummary(selectedPo)
                return (
                  <>
                    <div className="rounded-[18px] border border-canvas-200 bg-white p-4">
                      <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Subtotal</p>
                      <p className="mt-2 text-[18px] font-semibold text-ink-950">{formatCurrency(summary.subtotal)}</p>
                    </div>
                    <div className="rounded-[18px] border border-canvas-200 bg-white p-4">
                      <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Discount</p>
                      <p className="mt-2 text-[18px] font-semibold text-ink-950">
                        {summary.discountPercent || summary.discountAmount ? `${summary.discountPercent || 0}% / ${formatCurrency(summary.discountAmount)}` : '-'}
                      </p>
                    </div>
                    <div className="rounded-[18px] border border-canvas-200 bg-white p-4">
                      <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">GST</p>
                      <p className="mt-2 text-[18px] font-semibold text-ink-950">
                        {summary.cgstPercent || summary.sgstPercent || summary.cgstAmount || summary.sgstAmount
                          ? `CGST ${summary.cgstPercent || 0}% / ${formatCurrency(summary.cgstAmount)} | SGST ${summary.sgstPercent || 0}% / ${formatCurrency(summary.sgstAmount)}`
                          : '-'}
                      </p>
                    </div>
                    <div className="rounded-[18px] border border-canvas-200 bg-white p-4">
                      <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Total Amount</p>
                      <p className="mt-2 text-[18px] font-semibold text-ink-950">{formatCurrency(summary.totalAmount)}</p>
                    </div>
                  </>
                )
              })()}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-canvas-200 bg-white px-5 py-4">
              <div>
                <p className="text-[18px] font-bold text-ink-950">PO Items</p>
                <p className="text-[14px] text-ink-500">Line items attached to this purchase order.</p>
              </div>
              <div className="flex items-center gap-4">
                <StatusPill status={selectedPo.status} />
                <span className="inline-flex items-center gap-2 rounded-full border border-canvas-200 bg-canvas-50 px-3 py-1.5 text-sm font-semibold text-ink-800">
                  <CalendarDays size={15} />
                  {selectedPo.itemCount} item{selectedPo.itemCount === 1 ? '' : 's'}
                </span>
              </div>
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
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Unit</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Qty</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Rate</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Amount</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Discount</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">GST</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Total Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {extractPoItems(selectedPo.raw).length ? (
                      extractPoItems(selectedPo.raw).map((item, itemIndex) => {
                        const summary = getPoFinancialSummary(selectedPo)
                        const financials = getPoItemFinancials(item, summary)
                        return (
                        <tr key={`${selectedPo.id}-${itemIndex}`}>
                          <td className="border-b border-canvas-200 px-4 py-4 text-[14px] font-semibold text-ink-950">{item?.item_no || item?.item_code || '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{item?.description || item?.material_description || '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{item?.specification || item?.specifications || item?.spec || '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{item?.brand_name || item?.make || item?.brand || '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-900">{item?.unit || item?.uom || item?.UOM || '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{item?.quantity ?? item?.qty ?? '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{formatCurrency(item?.rate ?? item?.Rate ?? item?.unit_price ?? item?.price)}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] font-semibold text-ink-950">{formatCurrency(item?.amount ?? item?.Amount ?? item?.line_total ?? item?.total_amount)}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{formatPercent(item?.discount ?? item?.discount_percentage ?? item?.discountPercent)}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">
                            {(() => {
                              const sgst = Number(item?.sgst ?? item?.sgst_percentage ?? item?.sgstPercent ?? 0) || 0
                              const cgst = Number(item?.cgst ?? item?.cgst_percentage ?? item?.cgstPercent ?? 0) || 0
                              return sgst || cgst ? `${Number((sgst + cgst).toFixed(2))}%` : '-'
                            })()}
                          </td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] font-semibold text-ink-950">{formatCurrency(financials.totalAmount)}</td>
                        </tr>
                      )})
                    ) : (
                      <tr>
                        <td colSpan={11} className="px-4 py-8 text-center text-[14px] text-ink-500">
                          No PO items found for this purchase order.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <RecordHistoryPanel
              authToken={authToken}
              section="po"
              entityType="po"
              recordId={selectedPo.id}
              source={selectedPo.raw}
            />
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(poPendingDelete)}
        onClose={() => {
          if (!deleteLoadingId) setPoPendingDelete(null)
        }}
        title="Delete Purchase Order"
        description={`Are you sure you want to delete ${poPendingDelete?.poNo || 'this purchase order'}? This action cannot be undone.`}
        width="max-w-md"
      >
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={() => setPoPendingDelete(null)} className="btn-secondary" disabled={Boolean(deleteLoadingId)}>
            Cancel
          </button>
          <button type="button" onClick={() => handleDeletePo(poPendingDelete?.id)} className="btn-danger" disabled={Boolean(deleteLoadingId)}>
            {deleteLoadingId ? 'Deleting…' : 'Confirm Delete'}
          </button>
        </div>
      </Modal>
    </div>
  )
}

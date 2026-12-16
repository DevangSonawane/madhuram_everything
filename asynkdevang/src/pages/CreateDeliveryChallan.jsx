import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, CalendarDays, Check, Eye, EyeOff, FileText, Plus, Save, Search, UploadCloud, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import { localDateKey } from '../lib/dates'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'https://api.madhuram.enterprises'

// minWidth keeps each input readable; the table scrolls sideways instead of squeezing them.
const CHALLAN_ITEM_COLUMNS = [
  { key: 'itemNo', label: 'Item No', placeholder: 'Item No', minWidth: 120 },
  { key: 'name', label: 'Name', placeholder: 'Name', minWidth: 180 },
  { key: 'description', label: 'Description', placeholder: 'Description', minWidth: 380, multiline: true },
  { key: 'specification', label: 'Specification', placeholder: 'Specification', minWidth: 200 },
  { key: 'brandName', label: 'Brand Name', placeholder: 'Brand Name', minWidth: 160 },
  { key: 'width', label: 'Width', placeholder: 'Width', minWidth: 100 },
  { key: 'length', label: 'Length', placeholder: 'Length', minWidth: 100 },
  { key: 'quantity', label: 'Quantity', placeholder: 'Quantity', minWidth: 110 },
  { key: 'unit', label: 'Unit', placeholder: 'Unit', minWidth: 100 },
]

function getCurrentDateInputValue() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function parseNumber(value, fallback = 0) {
  const parsed = Number(String(value ?? '').replace(/,/g, '').trim())
  return Number.isFinite(parsed) ? parsed : fallback
}

function asText(value) {
  if (value === null || value === undefined) return ''
  return String(value)
}

function toDateInputValue(value) {
  return localDateKey(value) || getCurrentDateInputValue()
}

function resolveInvoicePath(source = {}) {
  return asText(
    source?.invoice_upload ||
      source?.invoice_path ||
      source?.invoice_file ||
      source?.invoice_url ||
      source?.uploaded_file_path
  )
}

function resolveInvoiceName(path) {
  const value = asText(path).trim()
  if (!value) return ''
  return value.split('/').filter(Boolean).pop() || value
}

function resolveInvoiceUrl(path) {
  const value = asText(path).trim()
  if (!value) return ''
  if (/^https?:\/\//i.test(value)) return value
  return `${API_BASE_URL}${value.startsWith('/') ? value : `/${value}`}`
}

function findNestedInvoicePath(value) {
  if (!value) return ''

  if (typeof value === 'string') {
    const text = value.trim()
    if (!text) return ''
    if (text.includes('/') || text.includes('\\') || /^https?:\/\//i.test(text) || /\.[a-z0-9]{2,5}$/i.test(text)) {
      return text
    }
    return ''
  }

  if (Array.isArray(value)) {
    for (const entry of value) {
      const nested = findNestedInvoicePath(entry)
      if (nested) return nested
    }
    return ''
  }

  if (typeof value === 'object') {
    const preferredKeys = [
      'file',
      'file_path',
      'filepath',
      'path',
      'invoice_upload',
      'invoice_path',
      'url',
      'location',
      'uploaded_file_path',
    ]

    for (const key of preferredKeys) {
      const nested = findNestedInvoicePath(value?.[key])
      if (nested) return nested
    }

    for (const entry of Object.values(value)) {
      const nested = findNestedInvoicePath(entry)
      if (nested) return nested
    }
  }

  return ''
}

function extractUploadedInvoicePath(payload) {
  return asText(findNestedInvoicePath(payload))
}

function parseApiPayload(text) {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function formatDate(value) {
  if (!value) return '-'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return String(value)
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed)
}

function normalizePoOption(entry, index) {
  const rawId = entry?.id ?? entry?.po_id ?? entry?.purchase_order_id ?? index
  const orderNo = asText(entry?.order_no || entry?.po_no || entry?.po_number || entry?.number)
  return {
    id: String(rawId),
    orderNo,
    label: orderNo || '-',
  }
}

function normalizePoDetailItems(payload) {
  const raw = payload?.purchase_order || payload?.po || payload?.data?.purchase_order || payload?.data || payload || {}
  const sourceItems = Array.isArray(raw?.items) ? raw.items : Array.isArray(raw?.po_items) ? raw.po_items : Array.isArray(raw?.line_items) ? raw.line_items : []

  return {
    poId: asText(raw?.id || raw?.po_id || raw?.purchase_order_id),
    sampleId: asText(raw?.sample_id),
    orderNo: asText(raw?.order_no || raw?.po_no || raw?.po_number || raw?.number),
    workOrderNumber: asText(raw?.indent_no || raw?.pr_no || raw?.pr_number || raw?.workorder_no || raw?.work_order_no),
    orderDate: toDateInputValue(raw?.po_date || raw?.date || raw?.created_at || raw?.updated_at),
    items: sourceItems.map((item, index) => ({
      id: asText(item?.id || item?.po_item_id || item?.srno || index + 1),
      poItemId: asText(item?.id || item?.po_item_id || item?.srno || index + 1),
      itemNo: asText(item?.item_no || item?.boq_item_code || item?.boq_item_no || item?.item_code),
      name: asText(item?.name || item?.item_name || item?.material_name || item?.title),
      description: asText(item?.description || item?.material_description || item?.item_name),
      brandName: asText(item?.brand_name || item?.make || item?.brand),
      specification: asText(item?.specification || item?.specifications || item?.spec),
      width: asText(item?.width),
      length: asText(item?.length),
      quantity: asText(item?.qty ?? item?.quantity ?? item?.issued_qty ?? ''),
      originalMaxQty: parseNumber(item?.qty ?? item?.quantity ?? item?.issued_qty ?? '', 0),
      maxQty: parseNumber(item?.qty ?? item?.quantity ?? item?.issued_qty ?? '', 0),
      unit: asText(item?.UOM || item?.uom || item?.unit),
      rate: asText(item?.Rate ?? item?.rate ?? item?.unit_price ?? ''),
      amount: asText(item?.Amount ?? item?.amount ?? item?.line_total ?? item?.total ?? ''),
      boqId: asText(item?.boq_id),
      boqQty: asText(item?.boq_qty ?? item?.qty ?? item?.quantity ?? item?.issued_qty ?? ''),
    })),
  }
}

function createEmptyItem(index) {
  return {
    id: `challan-item-${Date.now()}-${index}`,
    itemNo: '',
    name: '',
    description: '',
    brandName: '',
    specification: '',
    width: '',
    length: '',
    quantity: '',
    unit: '',
    originalMaxQty: 0,
    maxQty: 0,
    boqId: '',
    poItemId: '',
  }
}

function extractDcList(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.delivery_challans)) return payload.delivery_challans
  if (Array.isArray(payload?.dcs)) return payload.dcs
  if (Array.isArray(payload?.dc)) return payload.dc
  if (Array.isArray(payload?.data?.delivery_challans)) return payload.data.delivery_challans
  if (Array.isArray(payload?.data)) return payload.data
  if (Array.isArray(payload?.items)) return payload.items
  return []
}

function extractDcItems(record) {
  if (Array.isArray(record?.items)) return record.items
  if (Array.isArray(record?.dc_items)) return record.dc_items
  if (Array.isArray(record?.line_items)) return record.line_items
  if (Array.isArray(record?.challan_items)) return record.challan_items
  if (Array.isArray(record?.data?.items)) return record.data.items
  return []
}

const normalizeChallanNumber = (value) => asText(value).trim().toLowerCase()

const normalizeDcKey = (value) => asText(value).trim().toLowerCase().replace(/\s+/g, ' ')

// Which PO line a challan row belongs to. Rows saved from a PO carry its po_item_id; older or
// hand-typed rows fall back to item no + description (item numbers alone are reused, e.g.
// two pipe sizes under (262) or "UB 1" for different materials).
function dcRowMatchesPoItem(row, poItem) {
  const rowPoItemId = asText(row?.poItemId ?? row?.po_item_id).trim()
  const poItemId = asText(poItem?.poItemId).trim()
  if (rowPoItemId && rowPoItemId !== '0' && poItemId) return rowPoItemId === poItemId

  if (normalizeDcKey(row?.itemNo ?? row?.item_no) !== normalizeDcKey(poItem?.itemNo)) return false
  const rowDescription = normalizeDcKey(row?.description ?? row?.material_description)
  const poDescription = normalizeDcKey(poItem?.description)
  return !rowDescription || !poDescription || rowDescription === poDescription
}

function findPoLineIndex(row, poLines) {
  return (Array.isArray(poLines) ? poLines : []).findIndex((poLine) => dcRowMatchesPoItem(row, poLine))
}

// Quantity already delivered against each PO line by the PO's other challans.
// excludeDcId leaves out the challan being edited, so its own quantity is not counted twice.
function computeDeliveredPerPoLine(poLines, records, poId, excludeDcId = '') {
  const delivered = (Array.isArray(poLines) ? poLines : []).map(() => 0)
  ;(Array.isArray(records) ? records : [])
    .filter((record) => String(record?.po_id || record?.purchase_order_id || record?.poId || '') === String(poId || ''))
    .filter((record) => !excludeDcId || String(record?.dc_id ?? record?.id ?? '') !== String(excludeDcId))
    .forEach((record) => {
      extractDcItems(record).forEach((item) => {
        const lineIndex = findPoLineIndex(item, poLines)
        if (lineIndex < 0) return
        delivered[lineIndex] += parseNumber(item?.quantity ?? item?.qty ?? item?.issued_qty ?? 0, 0)
      })
    })
  return delivered
}

// ---------- Find which PO has an item ----------
// Every word typed must appear in one of the item's text fields, so "cpvc 25" finds
// "CPVC pipe SDR 11 - 25 mm" but not every 25 mm item.
const ITEM_SEARCH_FIELDS = ['itemNo', 'name', 'description', 'brandName', 'specification']
const MAX_SEARCH_RESULTS = 25

function searchWords(query) {
  return asText(query).toLowerCase().split(/\s+/).filter(Boolean)
}

function itemMatchesWords(item, words) {
  if (!words.length) return false
  const haystack = ITEM_SEARCH_FIELDS.map((field) => asText(item?.[field]).toLowerCase()).join(' ')
  return words.every((word) => haystack.includes(word))
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function HighlightedText({ text, words }) {
  const value = asText(text)
  if (!value || !words.length) return value || '-'
  const parts = value.split(new RegExp(`(${words.map(escapeRegExp).join('|')})`, 'gi'))
  return parts.map((part, index) =>
    words.includes(part.toLowerCase()) ? (
      <mark key={index} className="rounded bg-amber-100 px-0.5 text-ink-950">
        {part}
      </mark>
    ) : (
      <React.Fragment key={index}>{part}</React.Fragment>
    )
  )
}

function ItemPoSearch({ query, onQueryChange, results, loading, selectedPoId, onSelectPo, disabled }) {
  const words = searchWords(query)
  const searching = words.join('').length >= 2
  const matchCount = results.reduce((total, result) => total + result.items.length, 0)

  return (
    <div className="mt-6 rounded-[20px] border border-canvas-200 bg-canvas-50/60 p-4">
      <label className="label" htmlFor="po-item-search">
        Find which PO has an item
      </label>
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
        <input
          id="po-item-search"
          className="input pl-9 pr-9"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          placeholder={loading ? 'Loading purchase orders…' : 'Type a product name, description, item no or brand'}
          disabled={loading}
          autoComplete="off"
        />
        {query ? (
          <button
            type="button"
            onClick={() => onQueryChange('')}
            className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-ink-400 hover:bg-canvas-100 hover:text-ink-700"
            aria-label="Clear item search"
          >
            <X size={15} />
          </button>
        ) : null}
      </div>

      {!searching ? null : !results.length ? (
        <p className="mt-3 text-[13px] text-ink-500">No purchase order in this project has an item matching “{query.trim()}”.</p>
      ) : (
        <>
          <p className="mt-3 text-[13px] text-ink-500">
            {matchCount} matching item{matchCount === 1 ? '' : 's'} in {results.length} PO{results.length === 1 ? '' : 's'}
            {results.length === MAX_SEARCH_RESULTS ? ' (showing the first ' + MAX_SEARCH_RESULTS + ')' : ''}.
          </p>
          <ul className="mt-3 max-h-[420px] space-y-3 overflow-auto pr-1">
            {results.map((result) => {
              const isSelected = String(selectedPoId) === String(result.poId)
              return (
                <li key={result.poId} className={`rounded-[16px] border bg-white px-4 py-3 ${isSelected ? 'border-brand-300 ring-1 ring-brand-200' : 'border-canvas-200'}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-ink-950">PO {result.orderNo || `#${result.poId}`}</p>
                      <p className="text-[12px] text-ink-500">
                        {[result.vendorName, result.poDate ? formatDate(result.poDate) : ''].filter(Boolean).join(' · ') || 'No vendor or date on this PO'}
                      </p>
                    </div>
                    {isSelected ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-3 py-1.5 text-[12px] font-semibold text-brand-700">
                        <Check size={14} />
                        Selected
                      </span>
                    ) : (
                      <button type="button" className="btn-secondary px-3 py-1.5 text-[13px]" onClick={() => onSelectPo(result.poId)} disabled={disabled}>
                        Use this PO
                      </button>
                    )}
                  </div>
                  <table className="mt-2 w-full text-left text-[13px]">
                    <thead className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-500">
                      <tr>
                        <th className="py-1 pr-3 font-semibold">Item</th>
                        <th className="py-1 pr-3 text-right font-semibold">Ordered</th>
                        <th className="py-1 text-right font-semibold">Left to deliver</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.items.map((item) => (
                        <tr key={item.id} className="border-t border-canvas-100 align-top">
                          <td className="py-1.5 pr-3 text-ink-800">
                            {item.itemNo ? (
                              <span className="mr-1.5 font-medium text-ink-500">
                                <HighlightedText text={item.itemNo} words={words} />
                              </span>
                            ) : null}
                            <HighlightedText text={item.name || item.description} words={words} />
                            {item.name && item.description && item.description !== item.name ? (
                              <span className="block text-[12px] text-ink-500">
                                <HighlightedText text={item.description} words={words} />
                              </span>
                            ) : null}
                            {item.brandName || item.specification ? (
                              <span className="block text-[12px] text-ink-500">
                                <HighlightedText text={[item.brandName, item.specification].filter(Boolean).join(' · ')} words={words} />
                              </span>
                            ) : null}
                          </td>
                          <td className="whitespace-nowrap py-1.5 pr-3 text-right tabular-nums text-ink-700">
                            {item.originalMaxQty || '-'} {item.unit}
                          </td>
                          <td className={`whitespace-nowrap py-1.5 text-right tabular-nums ${item.maxQty ? 'font-semibold text-ink-950' : 'text-ink-400'}`}>
                            {item.maxQty ? `${item.maxQty} ${item.unit}` : 'All delivered'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}

function applyAvailableDcQuantities(items, deliveredPerLine) {
  return items.map((item, index) => {
    const originalMaxQty = parseNumber(item?.originalMaxQty ?? item?.quantity ?? 0, 0)
    const availableQty = Math.max(0, originalMaxQty - (deliveredPerLine[index] || 0))
    return {
      ...item,
      originalMaxQty,
      maxQty: availableQty,
      quantity: availableQty ? String(availableQty) : '',
    }
  })
}

export default function CreateDeliveryChallan() {
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { projects, authToken, user } = useApp()
  const project = projects.find((entry) => String(entry.id) === String(id))
  const projectName = project?.name || 'Project'
  const todayInputValue = getCurrentDateInputValue()
  const challanId = searchParams.get('challanId') || ''
  const isEditMode = searchParams.get('mode') === 'edit' && Boolean(challanId)
  const isDuplicateMode = searchParams.get('mode') === 'duplicate' && Boolean(challanId)

  const [form, setForm] = useState({
    challanNumber: '',
    poId: '',
    challanDate: todayInputValue,
    workOrderNumber: '',
    orderDate: '2026-08-05',
    invoiceNumber: '',
    invoiceFile: null,
    invoiceUpload: '',
  })
  const [items, setItems] = useState([createEmptyItem(1)])
  const [poOptions, setPoOptions] = useState([])
  const [poRecords, setPoRecords] = useState([])
  const [itemQuery, setItemQuery] = useState('')
  const [poItems, setPoItems] = useState([])
  const [existingProjectDcs, setExistingProjectDcs] = useState([])
  const [originalChallanNumber, setOriginalChallanNumber] = useState('')
  const [selectedPoDetail, setSelectedPoDetail] = useState(null)
  const [poListLoading, setPoListLoading] = useState(true)
  const [poDetailLoading, setPoDetailLoading] = useState(false)
  const [saveLoading, setSaveLoading] = useState(false)
  const [invoiceUploadLoading, setInvoiceUploadLoading] = useState(false)
  const [pageError, setPageError] = useState('')
  const [visibleItemColumns, setVisibleItemColumns] = useState(() =>
    Object.fromEntries(CHALLAN_ITEM_COLUMNS.map((column) => [column.key, true]))
  )

  const appendCopySuffix = (value, fallback = 'DC') => {
    const baseValue = asText(value).trim() || fallback
    return `${baseValue} (copy)`
  }

  const pageTitle = isEditMode ? 'Edit Delivery Challan' : isDuplicateMode ? 'Duplicate Delivery Challan' : 'New Delivery Challan'

  const hasFilledChallanItems = items.some((item) => item.itemNo || item.name || item.description || item.quantity)

  // Challan numbers must be unique within the project (ignoring case and spaces). When editing,
  // keeping the challan's own number is always allowed.
  const duplicateChallanError = useMemo(() => {
    const number = normalizeChallanNumber(form.challanNumber)
    if (!number) return ''
    if (isEditMode && number === normalizeChallanNumber(originalChallanNumber)) return ''
    const clash = existingProjectDcs.find((record) => (
      normalizeChallanNumber(record?.challan_number ?? record?.challan_no ?? record?.dc_number) === number &&
      (!isEditMode || String(record?.dc_id ?? record?.id ?? '') !== String(challanId))
    ))
    return clash ? `Challan number "${form.challanNumber.trim()}" is already used in this project. Enter a different challan number.` : ''
  }, [form.challanNumber, existingProjectDcs, isEditMode, originalChallanNumber, challanId])

  const canSaveChallan = Boolean(authToken && selectedPoDetail && hasFilledChallanItems && !duplicateChallanError && !saveLoading && !invoiceUploadLoading)

  useEffect(() => {
    let active = true

    const fetchPurchaseOrders = async () => {
      if (!authToken || !id) return

      setPoListLoading(true)
      setPageError('')

      try {
        const response = await fetch(`${API_BASE_URL}/api/po/project/${id}`, {
          headers: {
            Authorization: `Bearer ${authToken}`,
          },
        })

        if (!response.ok) {
          if (response.status === 404) {
            if (active) {
              setPoOptions([])
              setPoRecords([])
            }
            return
          }
          throw new Error(`Failed to fetch purchase orders (${response.status})`)
        }

        const payload = await response.json()
        const rawItems = Array.isArray(payload)
          ? payload
          : Array.isArray(payload?.purchase_orders)
            ? payload.purchase_orders
            : Array.isArray(payload?.pos)
              ? payload.pos
              : Array.isArray(payload?.data)
                ? payload.data
                : []

        if (!active) return
        setPoOptions(rawItems.map(normalizePoOption))
        setPoRecords(rawItems)
      } catch (error) {
        if (!active) return
        setPoOptions([])
        setPoRecords([])
        setPageError(error.message || 'Unable to load purchase orders.')
      } finally {
        if (active) setPoListLoading(false)
      }
    }

    const fetchDeliveryChallans = async () => {
      if (!authToken || !id) return

      try {
        const response = await fetch(`${API_BASE_URL}/api/dc/project/${id}`, {
          headers: {
            Authorization: `Bearer ${authToken}`,
          },
        })

        if (response.status === 404) {
          if (active) setExistingProjectDcs([])
          return
        }

        if (!response.ok) {
          throw new Error(`Failed to fetch delivery challans (${response.status})`)
        }

        const payload = await response.json()
        if (!active) return
        setExistingProjectDcs(extractDcList(payload))
      } catch (error) {
        if (!active) return
        setExistingProjectDcs([])
        setPageError((current) => current || error.message || 'Unable to load delivery challans.')
      }
    }

    fetchPurchaseOrders()
    fetchDeliveryChallans()

    return () => {
      active = false
    }
  }, [authToken, id])

  // The project's PO list already carries each PO's items, so the search runs here.
  const itemSearchWords = useMemo(() => searchWords(itemQuery), [itemQuery])
  const poSearchResults = useMemo(() => {
    if (itemSearchWords.join('').length < 2) return []
    const results = []
    for (const record of poRecords) {
      const detail = normalizePoDetailItems(record)
      const poId = detail.poId || asText(record?.po_id)
      const delivered = computeDeliveredPerPoLine(detail.items, existingProjectDcs, poId)
      const available = applyAvailableDcQuantities(detail.items, delivered)
      const matches = available.filter((item) => itemMatchesWords(item, itemSearchWords))
      if (!matches.length) continue
      results.push({
        poId,
        orderNo: detail.orderNo,
        vendorName: asText(record?.vendor_name),
        poDate: record?.po_date || '',
        items: matches,
      })
      if (results.length === MAX_SEARCH_RESULTS) break
    }
    return results
  }, [existingProjectDcs, itemSearchWords, poRecords])

  const handleFormChange = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }))
  }

  const handleInvoiceFileChange = (event) => {
    const nextFile = event.target.files?.[0] || null
    setForm((current) => ({
      ...current,
      invoiceFile: nextFile,
      invoiceUpload: nextFile ? '' : current.invoiceUpload,
    }))
  }

  const uploadInvoiceFile = async (file) => {
    if (!file || !authToken) return ''

    const body = new FormData()
    body.append('file', file)

    const response = await fetch(`${API_BASE_URL}/api/dc/upload-invoice`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
      body,
    })

    const text = await response.text()
    const data = parseApiPayload(text)
    if (!response.ok) {
      throw new Error(data?.message || data?.detail || `Failed to upload invoice (${response.status}).`)
    }

    const uploadedPath = extractUploadedInvoicePath(data)
    if (!uploadedPath) throw new Error('Invoice uploaded, but no file path was returned by the server.')
    return uploadedPath
  }

  // Per PO line: ordered quantity, delivered by the PO's other challans, and what is left.
  const deliveredByOtherChallans = useMemo(
    () => (selectedPoDetail
      ? computeDeliveredPerPoLine(selectedPoDetail.items, existingProjectDcs, selectedPoDetail.poId, isEditMode ? challanId : '')
      : []),
    [selectedPoDetail, existingProjectDcs, isEditMode, challanId],
  )

  const getRowLimit = (row) => {
    const poLines = selectedPoDetail?.items || []
    const lineIndex = findPoLineIndex(row, poLines)
    if (lineIndex < 0) return null
    const ordered = parseNumber(poLines[lineIndex]?.originalMaxQty, 0)
    const delivered = deliveredByOtherChallans[lineIndex] || 0
    return { lineIndex, ordered, delivered, remaining: Math.max(0, ordered - delivered) }
  }

  // Challans load after the PO on some paths (edit, duplicate), so refresh the remaining
  // quantities shown once both are in.
  useEffect(() => {
    if (!selectedPoDetail) return
    setPoItems((current) => current.map((item, index) => {
      const ordered = parseNumber(selectedPoDetail.items[index]?.originalMaxQty, item.originalMaxQty)
      const remaining = Math.max(0, ordered - (deliveredByOtherChallans[index] || 0))
      return item.maxQty === remaining ? item : { ...item, originalMaxQty: ordered, maxQty: remaining, quantity: remaining ? String(remaining) : '' }
    }))
    setItems((current) => current.map((row) => {
      const limit = getRowLimit(row)
      if (!limit || (row.maxQty === limit.remaining && row.originalMaxQty === limit.ordered)) return row
      return { ...row, originalMaxQty: limit.ordered, maxQty: limit.remaining }
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPoDetail, deliveredByOtherChallans])

  const handleItemChange = (rowId, key, value) => {
    setPageError('')
    setItems((current) =>
      current.map((item) => {
        if (item.id !== rowId) return item
        if (key === 'quantity') {
          const limit = getRowLimit(item)
          if (limit) {
            const otherRowsQty = current
              .filter((entry) => entry.id !== rowId && getRowLimit(entry)?.lineIndex === limit.lineIndex)
              .reduce((sum, entry) => sum + parseNumber(entry.quantity, 0), 0)
            const allowed = Math.max(0, limit.remaining - otherRowsQty)
            if (parseNumber(value, 0) > allowed) {
              setPageError(
                `Quantity for item ${item.itemNo || item.description || 'selected row'} cannot exceed the remaining PO quantity ${allowed}.`
              )
              return item
            }
          }
        }
        return { ...item, [key]: value }
      })
    )
  }

  const toggleItemColumn = (key) => {
    setVisibleItemColumns((current) => ({ ...current, [key]: !current[key] }))
  }

  const handleAddItem = () => {
    setItems((current) => [...current, createEmptyItem(current.length + 1)])
  }

  const handleRemoveLastItem = () => {
    setItems((current) => (current.length > 1 ? current.slice(0, -1) : current))
  }

  const handleInsertPoItems = () => {
    if (!poItems.length) return
    setItems(
      poItems.map((item, index) => ({
        id: `po-item-${Date.now()}-${index + 1}`,
        itemNo: item.itemNo,
        name: item.name,
        description: item.description,
        brandName: item.brandName,
        specification: item.specification,
        width: item.width,
        length: item.length,
        quantity: item.quantity,
        unit: item.unit,
        originalMaxQty: item.originalMaxQty,
        maxQty: item.maxQty,
        boqId: item.boqId,
        poItemId: item.poItemId,
      })),
    )
  }

  const loadPoDetails = async (poId) => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/po/${poId}`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      })

      if (!response.ok) {
        throw new Error(`Failed to fetch purchase order details (${response.status})`)
      }

      const payload = await response.json()
      const detail = normalizePoDetailItems(payload)
      const delivered = computeDeliveredPerPoLine(detail.items, existingProjectDcs, poId, isEditMode ? challanId : '')
      const availableItems = applyAvailableDcQuantities(detail.items, delivered)

      setPoItems(availableItems)
      setSelectedPoDetail(detail)
      setForm((current) => ({
        ...current,
        poId,
        workOrderNumber: detail.workOrderNumber,
        orderDate: detail.orderDate,
      }))
    } catch (error) {
      setPoItems([])
      setSelectedPoDetail(null)
      setPageError(error.message || 'Unable to load purchase order details.')
    }
  }

  const handlePoChange = async (poId) => {
    handleFormChange('poId', poId)
    setPageError('')

    if (!poId) {
      setPoItems([])
      setSelectedPoDetail(null)
      setForm((current) => ({
        ...current,
        poId: '',
        workOrderNumber: '',
        orderDate: '2026-08-05',
        challanDate: todayInputValue,
        invoiceNumber: '',
        invoiceFile: null,
        invoiceUpload: '',
      }))
      return
    }

    setPoDetailLoading(true)

    try {
      await loadPoDetails(poId)
    } finally {
      setPoDetailLoading(false)
    }
  }

  useEffect(() => {
    const loadChallanDetails = async () => {
      if ((!isDuplicateMode && !isEditMode) || !challanId || !authToken) return

      setPoDetailLoading(true)
      setPageError('')

      try {
        const response = await fetch(`${API_BASE_URL}/api/dc/${challanId}`, {
          headers: {
            Authorization: `Bearer ${authToken}`,
          },
        })

        if (!response.ok) {
          throw new Error(`Failed to fetch delivery challan (${response.status})`)
        }

        const payload = await response.json()
        const detail = payload?.delivery_challan || payload?.dc || payload?.data?.delivery_challan || payload?.data || payload || {}
        const detailItems = Array.isArray(detail?.items)
          ? detail.items
          : Array.isArray(detail?.dc_items)
            ? detail.dc_items
            : Array.isArray(detail?.line_items)
              ? detail.line_items
              : Array.isArray(detail?.challan_items)
                ? detail.challan_items
                : []
        const duplicatePoId = String(detail?.po_id || detail?.purchase_order_id || detail?.po?.id || detail?.purchase_order?.id || '')

        if (duplicatePoId) {
          await loadPoDetails(duplicatePoId)
        }

        if (isEditMode) {
          setOriginalChallanNumber(asText(detail?.challan_number || detail?.challan_no || detail?.dc_number || detail?.dc_no))
        }

        setForm((current) => ({
          ...current,
          challanNumber: isDuplicateMode
            ? appendCopySuffix(detail?.challan_number || detail?.challan_no || detail?.dc_number || detail?.dc_no, `DC-${challanId}`)
            : asText(detail?.challan_number || detail?.challan_no || detail?.dc_number || detail?.dc_no),
          poId: duplicatePoId,
          challanDate: toDateInputValue(detail?.challan_date || detail?.date || detail?.created_at || current.challanDate),
          workOrderNumber: asText(detail?.work_order_number || detail?.workorder_no || detail?.work_order_no || current.workOrderNumber),
          orderDate: toDateInputValue(detail?.order_date || detail?.po_date || current.orderDate),
          invoiceNumber: asText(detail?.invoice_number || detail?.invoice_no || current.invoiceNumber),
          invoiceUpload: resolveInvoicePath(detail),
          invoiceFile: null,
        }))

        setItems(
          (Array.isArray(detailItems) ? detailItems : []).length
            ? detailItems.map((item, index) => ({
                id: `duplicate-challan-item-${Date.now()}-${index + 1}`,
                itemNo: asText(item?.item_no || item?.boq_item_code),
                name: asText(item?.name || item?.item_name || item?.material_name),
                description: asText(item?.description || item?.material_description),
                brandName: asText(item?.brand_name || item?.make || item?.brand),
                specification: asText(item?.specification || item?.specifications || item?.spec),
                width: asText(item?.width),
                length: asText(item?.length),
                quantity: asText(item?.quantity ?? item?.qty ?? item?.issued_qty ?? ''),
                unit: asText(item?.unit || item?.uom || item?.UOM),
                originalMaxQty: parseNumber(item?.quantity ?? item?.qty ?? item?.issued_qty ?? '', 0),
                maxQty: parseNumber(item?.quantity ?? item?.qty ?? item?.issued_qty ?? '', 0),
                boqId: asText(item?.boq_id),
                poItemId: asText(item?.po_item_id),
              }))
            : [createEmptyItem(1)]
        )
      } catch (error) {
        setPageError(error.message || 'Unable to load delivery challan details.')
      } finally {
        setPoDetailLoading(false)
      }
    }

    loadChallanDetails()
  }, [authToken, challanId, isDuplicateMode, isEditMode])

  const handleSaveChallan = async () => {
    if (!authToken || !selectedPoDetail || !hasFilledChallanItems || saveLoading) return

    if (duplicateChallanError) {
      setPageError(duplicateChallanError)
      return
    }

    setSaveLoading(true)
    setPageError('')

    try {
      const qtyPerPoLine = new Map()
      for (const item of items.filter((entry) => entry.itemNo || entry.name || entry.description || entry.quantity)) {
        const limit = getRowLimit(item)
        if (!limit) continue
        const entry = qtyPerPoLine.get(limit.lineIndex) || { limit, row: item, qty: 0 }
        entry.qty += parseNumber(item.quantity, 0)
        qtyPerPoLine.set(limit.lineIndex, entry)
      }

      for (const { limit, row, qty } of qtyPerPoLine.values()) {
        if (qty > limit.remaining) {
          const label = [row?.itemNo, row?.description].filter(Boolean).join(' ') || 'selected item'
          throw new Error(
            `${label} exceeds PO quantity. Allowed total is ${limit.ordered}, already used in other challans is ${limit.delivered}, remaining quantity is ${limit.remaining}, current challan is trying to use ${qty}.`
          )
        }
      }

      let invoiceUploadPath = form.invoiceUpload || ''
      if (form.invoiceFile) {
        setInvoiceUploadLoading(true)
        try {
          invoiceUploadPath = await uploadInvoiceFile(form.invoiceFile)
        } finally {
          setInvoiceUploadLoading(false)
        }
      }

      const payloadItems = items
        .filter((item) => item.itemNo || item.name || item.description || item.quantity)
        .map((item) => {
          const matchedPoItem = poItems.find((poItem) => dcRowMatchesPoItem(item, poItem))
          return {
            name: item.name || '',
            description: item.description || '',
            brand_name: item.brandName || '',
            specification: item.specification || '',
            width: Number(item.width || 0),
            length: Number(item.length || 0),
            quantity: Number(item.quantity || 0),
            price: Number(matchedPoItem?.rate || 0),
            uom: item.unit || matchedPoItem?.unit || '',
            UOM: item.unit || matchedPoItem?.unit || '',
            unit: item.unit || matchedPoItem?.unit || '',
            item_no: item.itemNo || '',
            boq_id: Number(item.boqId || matchedPoItem?.boqId || 0),
            boq_qty: Number(matchedPoItem?.boqQty || item.quantity || 0),
            po_item_id: Number(item.poItemId || matchedPoItem?.poItemId || 0),
          }
        })

      const payload = {
        project_id: Number(id),
        project_name: projectName,
        sample_id: selectedPoDetail.sampleId || '',
        po_id: Number(selectedPoDetail.poId || selectedPoDetail.id || 0),
        po_number: form.poNumber || selectedPoDetail.orderNo || '',
        challan_number: form.challanNumber,
        invoice_number: form.invoiceNumber || '',
        invoice_upload: invoiceUploadPath || '',
        items: payloadItems,
        challan_date: form.challanDate,
        work_order_number: form.workOrderNumber,
        order_date: form.orderDate,
        auto_sync_inventory: true,
        user_id: user?.id ? String(user.id) : '',
        user_name: user?.name || '',
      }

      const response = await fetch(isEditMode ? `${API_BASE_URL}/api/dc/${challanId}` : `${API_BASE_URL}/api/dc`, {
        method: isEditMode ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(payload),
      })

      if (!response.ok) {
        const errorPayload = await response.json().catch(() => null)
        throw new Error(errorPayload?.error || errorPayload?.message || `Failed to ${isEditMode ? 'update' : 'create'} delivery challan (${response.status})`)
      }

      navigate(`/projects/${id}/delivery-challans`)
    } catch (error) {
      setPageError(error.message || `Unable to ${isEditMode ? 'update' : 'create'} delivery challan.`)
    } finally {
      setInvoiceUploadLoading(false)
      setSaveLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1320px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: projectName, to: `/projects/${id}` },
          { label: 'Challans', to: `/projects/${id}/delivery-challans` },
          { label: isEditMode ? 'Edit' : isDuplicateMode ? 'Duplicate' : 'New' },
        ]}
        title={pageTitle}
        description={
          isEditMode
            ? 'Update challan details, items, and invoice attachment.'
            : isDuplicateMode
              ? 'Review the copied challan details, make changes if needed, and save as a new record.'
              : 'Select PO, review PO items (view only), then add challan items.'
        }
        actions={
          <button type="button" onClick={() => navigate(`/projects/${id}/delivery-challans`)} className="btn-secondary">
            <ArrowLeft size={15} />
            Back to Challans
          </button>
        }
      />

      <section className="card p-6">
        <h2 className="text-[20px] font-bold text-ink-950">Challan Details</h2>

        {pageError ? (
          <div className="mt-4 rounded-[14px] border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">
            {pageError}
          </div>
        ) : null}
        {isDuplicateMode && poDetailLoading ? (
          <div className="mt-4 rounded-[14px] border border-brand-100 bg-brand-50 px-4 py-3 text-[13px] text-brand-700">
            Loading delivery challan details...
          </div>
        ) : null}

        <ItemPoSearch
          query={itemQuery}
          onQueryChange={setItemQuery}
          results={poSearchResults}
          loading={poListLoading}
          selectedPoId={form.poId}
          onSelectPo={handlePoChange}
          disabled={poDetailLoading}
        />

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div>
            <label className="label">Challan Number</label>
            <input
              className={`input ${duplicateChallanError ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-100' : ''}`}
              value={form.challanNumber}
              onChange={(event) => handleFormChange('challanNumber', event.target.value)}
              aria-invalid={Boolean(duplicateChallanError)}
            />
            {duplicateChallanError ? <p className="mt-1 text-[12px] text-rose-600">{duplicateChallanError}</p> : null}
          </div>

          <div>
            <label className="label">PO Number</label>
            <select className="input" value={form.poId} onChange={(event) => handlePoChange(event.target.value)} disabled={poListLoading || poDetailLoading}>
              <option value="">None</option>
              {poOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label">Challan Date</label>
            <div className="relative">
              <input type="date" className="input pr-10" value={form.challanDate} onChange={(event) => handleFormChange('challanDate', event.target.value)} />
              <CalendarDays size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-400" />
            </div>
          </div>

          <div>
            <label className="label">Work Order Number</label>
            <input className="input" value={form.workOrderNumber} onChange={(event) => handleFormChange('workOrderNumber', event.target.value)} />
          </div>

          <div>
            <label className="label">Invoice Number</label>
            <input className="input" value={form.invoiceNumber} onChange={(event) => handleFormChange('invoiceNumber', event.target.value)} />
          </div>

          <div>
            <label className="label">Order Date</label>
            <div className="relative">
              <input type="date" className="input pr-10" value={form.orderDate} onChange={(event) => handleFormChange('orderDate', event.target.value)} />
              <CalendarDays size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-400" />
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="label">Invoice Upload</label>
            <label className="flex cursor-pointer items-center justify-between gap-4 rounded-[20px] border border-dashed border-brand-200 bg-brand-50/60 px-5 py-4 transition hover:border-brand-300 hover:bg-brand-50">
              <div className="flex items-center gap-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-[16px] bg-white text-brand-600 shadow-[0_8px_24px_rgba(59,130,246,0.12)]">
                  <UploadCloud size={20} />
                </div>
                <div>
                  <p className="text-[14px] font-semibold text-ink-950">{form.invoiceFile ? 'Replace invoice file' : 'Upload invoice file'}</p>
                  <p className="mt-1 text-[12px] text-ink-500">PDF, image, or supporting invoice document.</p>
                </div>
              </div>
              <span className="rounded-full border border-brand-200 bg-white px-4 py-2 text-[12px] font-semibold text-brand-700">
                Choose File
              </span>
              <input type="file" className="hidden" onChange={handleInvoiceFileChange} />
            </label>
            {form.invoiceFile ? (
              <div className="mt-3 flex items-center gap-3 rounded-[16px] border border-canvas-200 bg-white px-4 py-3">
                <FileText size={16} className="text-brand-600" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-ink-900">{form.invoiceFile.name}</p>
                  <p className="text-[12px] text-ink-500">Will be uploaded before saving the challan.</p>
                </div>
              </div>
            ) : form.invoiceUpload ? (
              <div className="mt-3 flex items-center gap-3 rounded-[16px] border border-canvas-200 bg-white px-4 py-3">
                <FileText size={16} className="text-brand-600" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-ink-900">{resolveInvoiceName(form.invoiceUpload)}</p>
                  <a
                    href={resolveInvoiceUrl(form.invoiceUpload)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[12px] font-medium text-brand-700 hover:text-brand-800"
                  >
                    View uploaded invoice
                  </a>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <div className="mt-5 flex justify-end">
        <button type="button" className="btn-secondary opacity-60" disabled>
          View in Detail
        </button>
      </div>

      <section className="card mt-5 p-6">
        <h2 className="text-[20px] font-bold text-ink-950">PO Items</h2>
        {poDetailLoading ? (
          <div className="mt-5 rounded-[18px] border border-dashed border-canvas-300 px-5 py-7 text-[14px] text-ink-500">Loading PO items...</div>
        ) : !form.poId ? (
          <div className="mt-5 rounded-[18px] border border-dashed border-canvas-300 px-5 py-7 text-[14px] text-ink-500">
            Select a PO to view linked PO items.
          </div>
        ) : !poItems.length ? (
          <div className="mt-5 rounded-[18px] border border-dashed border-canvas-300 px-5 py-7 text-[14px] text-ink-500">No PO items found.</div>
        ) : (
          <div className="mt-5 overflow-hidden rounded-[18px] border border-canvas-200">
            <div className="overflow-auto">
              <table className="min-w-full border-collapse">
                <thead>
                  <tr className="bg-white">
                    <th className="px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Item No</th>
                    <th className="px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Name</th>
                    <th className="px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Description</th>
                    <th className="px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Specification</th>
                    <th className="px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Brand Name</th>
                    <th className="px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Qty</th>
                    <th className="px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Unit</th>
                    <th className="px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Rate</th>
                    <th className="px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {poItems.map((item) => (
                    <tr key={item.id} className={itemMatchesWords(item, itemSearchWords) ? 'bg-amber-50' : undefined}>
                      <td className="border-t border-canvas-200 px-4 py-3 text-[13px] text-ink-800">{item.itemNo || '-'}</td>
                      <td className="border-t border-canvas-200 px-4 py-3 text-[13px] text-ink-800">{item.name || '-'}</td>
                      <td className="border-t border-canvas-200 px-4 py-3 text-[13px] text-ink-700">{item.description || '-'}</td>
                      <td className="border-t border-canvas-200 px-4 py-3 text-[13px] text-ink-700">{item.specification || '-'}</td>
                      <td className="border-t border-canvas-200 px-4 py-3 text-[13px] text-ink-700">{item.brandName || '-'}</td>
                      <td className="border-t border-canvas-200 px-4 py-3 text-[13px] text-ink-800">{item.maxQty || '-'}</td>
                      <td className="border-t border-canvas-200 px-4 py-3 text-[13px] text-ink-800">{item.unit || '-'}</td>
                      <td className="border-t border-canvas-200 px-4 py-3 text-[13px] text-ink-800">{item.rate || '-'}</td>
                      <td className="border-t border-canvas-200 px-4 py-3 text-[13px] text-ink-800">{item.amount || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      <section className="card mt-5 p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[20px] font-bold text-ink-950">Challan Items</h2>
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={handleInsertPoItems} className={`btn-secondary ${poItems.length ? '' : 'opacity-60'}`} disabled={!poItems.length}>
              Insert PO Items
            </button>
          </div>
        </div>

        <div className="mb-6 rounded-[20px] border border-canvas-200 bg-canvas-50/40 p-5">
          <h3 className="text-[16px] font-semibold text-ink-950">Columns</h3>
          <p className="mt-1 text-sm text-ink-500">Show or hide challan item columns here.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            {CHALLAN_ITEM_COLUMNS.map((column) => {
              const visible = visibleItemColumns[column.key] !== false
              return (
                <button
                  key={column.key}
                  type="button"
                  onClick={() => toggleItemColumn(column.key)}
                  className={`inline-flex items-center gap-2 rounded-2xl border px-4 py-2 text-[14px] font-medium transition ${
                    visible
                      ? 'border-brand-500 bg-brand-50 text-brand-700'
                      : 'border-canvas-200 bg-white text-ink-600 hover:bg-canvas-50'
                  }`}
                >
                  {visible ? <Eye size={15} /> : <EyeOff size={15} />}
                  {column.label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="overflow-hidden rounded-[18px] border border-canvas-200">
          <div className="overflow-auto">
            <table className="w-max min-w-full border-collapse">
              <thead>
                <tr className="bg-white">
                  {CHALLAN_ITEM_COLUMNS.filter((column) => visibleItemColumns[column.key]).map((column) => (
                    <th
                      key={column.key}
                      style={{ minWidth: column.minWidth }}
                      className="px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500"
                    >
                      {column.label}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, index) => (
                  <tr key={item.id}>
                    {CHALLAN_ITEM_COLUMNS.filter((column) => visibleItemColumns[column.key]).map((column) => (
                      <td key={column.key} className="border-t border-canvas-200 px-4 py-3 align-top">
                        {column.multiline ? (
                          <textarea
                            rows={Math.min(4, Math.max(2, Math.ceil(asText(item[column.key]).length / 34)))}
                            className="input min-h-[40px] resize-y py-2 text-[13px] leading-5"
                            placeholder={column.placeholder}
                            value={item[column.key] || ''}
                            onChange={(event) => handleItemChange(item.id, column.key, event.target.value)}
                          />
                        ) : (
                          <input
                            className="input h-10 text-[13px]"
                            placeholder={column.placeholder}
                            value={item[column.key] || ''}
                            onChange={(event) => handleItemChange(item.id, column.key, event.target.value)}
                          />
                        )}
                      </td>
                    ))}
                    <td className="border-t border-canvas-200 px-4 py-3">
                      <button
                        type="button"
                        onClick={index === items.length - 1 ? handleRemoveLastItem : undefined}
                        className="flex h-10 w-10 items-center justify-center rounded-[12px] border border-canvas-200 bg-white text-[20px] font-semibold text-ink-700"
                      >
                        -
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-4">
          <button type="button" onClick={handleAddItem} className="btn-secondary">
            <Plus size={15} />
            Add Item
          </button>
        </div>
      </section>

      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <button type="button" onClick={() => navigate(`/projects/${id}/delivery-challans`)} className="btn-secondary">
          Cancel
        </button>
        <button
          type="button"
          onClick={handleSaveChallan}
          className={`btn-primary ${!canSaveChallan ? 'opacity-70' : ''}`}
          disabled={!canSaveChallan}
        >
          <Save size={15} />
          {saveLoading || invoiceUploadLoading
            ? invoiceUploadLoading
              ? 'Uploading Invoice...'
              : isEditMode
                ? 'Updating...'
                : 'Saving...'
            : isEditMode
              ? 'Update Challan'
              : isDuplicateMode
                ? 'Save Duplicate Challan'
                : 'Save Challan'}
        </button>
      </div>
    </div>
  )
}

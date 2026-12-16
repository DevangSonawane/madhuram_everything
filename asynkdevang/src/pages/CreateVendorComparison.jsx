import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Check, ChevronDown, Eye, EyeOff, Maximize2, Plus, Upload, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import Modal from '../components/Modal'
import { normalizeForMatch, parseComparisonFile } from '../lib/vendorComparisonParser'
import { buildVendorPayload, extractVendors, getVendorContacts } from '../lib/vendorApi'
import { localDateKey } from '../lib/dates'

const API_BASE_URL = 'https://api.madhuram.enterprises'

function normalizePrOption(pr, index) {
  const id = pr?.id || pr?.pr_id || pr?.uuid || `pr-${index + 1}`
  const prNumber = pr?.pr_number || pr?.number || pr?.pr_no || `PR ${index + 1}`
  return {
    id: String(id),
    prNumber,
    label: String(prNumber),
  }
}

function normalizePrItems(payload) {
  const source = payload?.pr || payload?.data?.pr || payload?.data || payload || {}
  const items = Array.isArray(source?.items)
    ? source.items
    : Array.isArray(source?.item_description)
      ? source.item_description
      : Array.isArray(source?.pr_items)
        ? source.pr_items
        : Array.isArray(source?.line_items)
          ? source.line_items
          : []

  return items.map((item, index) => ({
    id: `${item?.id || item?.item_no || item?.inventory_id || index}-${index}`,
    itemNo: item?.item_no || item?.boq_no || item?.boq_item_no || item?.item_code || '-',
    hsnCode: item?.hsn_code || item?.item_code || '-',
    item: item?.material_description || item?.description || item?.item_name || '-',
    specification: item?.specification || item?.specifications || item?.spec || '-',
    brandName: item?.brand_name || item?.make || item?.brand || '-',
    unit: item?.unit || item?.uom || '-',
    qty: Number(item?.req_qty ?? item?.quantity ?? item?.issued_qty ?? 0) || 0,
  }))
}

function normalizeVendor(vendor, index) {
  const contact = getVendorContacts(vendor)[0] || {}
  return {
    id: vendor?.id || vendor?.vendor_id || `vendor-${index + 1}`,
    name: vendor?.vendor_name || vendor?.name || vendor?.vendor_company_name || vendor?.company_name || `Vendor ${index + 1}`,
    email: contact.email,
    mobileNumber: contact.mobileNumber,
    location: vendor?.location || vendor?.address || '',
    paymentTerms: vendor?.payment_terms || vendor?.paymentTerms || vendor?.notes || vendor?.remark || vendor?.remarks || '',
    status: String(vendor?.status || 'active').toLowerCase(),
    raw: vendor,
  }
}

function formatDateOutput(value) {
  if (!value) return '-'
  return localDateKey(value) || String(value)
}

function asCurrency(value) {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return '-'
  return amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function formatPercentAmountCell(percentage, amount) {
  const numericAmount = Number(amount)
  const numericPercentage = Number(percentage)
  const hasAmount = Number.isFinite(numericAmount)
  const hasPercentage = Number.isFinite(numericPercentage)
  if (!hasAmount && !hasPercentage) return '-'
  if (!hasPercentage) return hasAmount ? asCurrency(numericAmount) : '-'
  if (!hasAmount) return `${numericPercentage.toFixed(2)}%`
  return `${numericPercentage.toFixed(2)}% / ${asCurrency(numericAmount)}`
}

const PREVIEW_FIXED_COLUMN_DEFAULTS = {
  srNo: 72,
  itemNo: 104,
  description: 280,
  specification: 260,
  brandName: 170,
  qty: 92,
  uom: 88,
}

const PREVIEW_VENDOR_COLUMN_DEFAULT_WIDTH = 170
const PREVIEW_COLUMN_WIDTH_MIN = 40
const PREVIEW_COLUMN_WIDTH_MAX = 1200

const MANUAL_TABLE_COLUMN_DEFAULTS = {
  itemNo: 160,
  description: 360,
  quantity: 180,
  rate: 150,
  discountPercentage: 170,
  discountAmount: 210,
  sgstPercentage: 160,
  sgstAmount: 180,
  cgstPercentage: 160,
  cgstAmount: 180,
  totalAmount: 190,
}

function createManualComparisonRow(item, index) {
  const quantity = Number(item?.remainingQty ?? item?.qty ?? 0) || 0
  const rate = 0
  const discountPercentage = 0
  const discountAmount = 0
  const taxableAmount = quantity * rate - discountAmount
  const sgstPercentage = 9
  const sgstAmount = taxableAmount * (sgstPercentage / 100)
  const cgstPercentage = 9
  const cgstAmount = taxableAmount * (cgstPercentage / 100)
  const totalAmount = taxableAmount + sgstAmount + cgstAmount

  return {
    id: `${item?.id || item?.itemNo || index}-${index}`,
    itemNo: item?.itemNo || '',
    description: item?.item || '',
    specification: item?.specification || '',
    brandName: item?.brandName || '',
    quantity,
    rate,
    discountPercentage,
    discountAmount,
    sgstPercentage,
    sgstAmount,
    cgstPercentage,
    cgstAmount,
    totalAmount,
  }
}

function recalculateManualComparisonRow(row, changedKey, changedValue) {
  const next = { ...row, [changedKey]: changedValue }
  const quantity = Number(next.quantity) || 0
  const rate = Number(next.rate) || 0
  const baseAmount = quantity * rate
  const discountPercentage = Number(next.discountPercentage) || 0

  if (changedKey === 'discountPercentage') {
    next.discountAmount = (baseAmount * discountPercentage) / 100
  }

  const discountAmount = Number(next.discountAmount) || 0
  const taxableAmount = Math.max(0, baseAmount - discountAmount)
  const sgstPercentage = Number(next.sgstPercentage) || 0
  const cgstPercentage = Number(next.cgstPercentage) || 0
  next.sgstAmount = (taxableAmount * sgstPercentage) / 100
  next.cgstAmount = (taxableAmount * cgstPercentage) / 100
  next.totalAmount = taxableAmount + next.sgstAmount + next.cgstAmount
  return next
}

function normalizeComparisonItems(pricelist) {
  return (Array.isArray(pricelist) ? pricelist : []).map((item, index) => ({
    id: `${item?.item_no || item?.item_code || index}-${index}`,
    itemNo: item?.item_no || '-',
    hsnCode: item?.item_code || '-',
    item: item?.item_description || '-',
    specification: item?.specification || item?.specifications || item?.spec || '-',
    brandName: item?.brand_name || item?.make || item?.brand || '-',
    unit: item?.unit || item?.uom || '-',
    qty: Number(item?.total_qty ?? item?.qty ?? 0) || 0,
  }))
}

function normalizeComparisonVendorEntries(raw) {
  const vendorlist = Array.isArray(raw?.vendorlist)
    ? raw.vendorlist
    : Array.isArray(raw?.vendor_list)
      ? raw.vendor_list
      : []

  if (vendorlist.length) {
    return vendorlist.map((entry) => ({
      vendorId: String(entry?.vendor_id || ''),
      vendorName: entry?.vendor_name || '',
      paymentTerms:
        entry?.payment_terms ||
        entry?.paymentTerms ||
        (Array.isArray(entry?.pricelist) ? entry.pricelist.find((item) => item?.payment_terms || item?.paymentTerms)?.payment_terms || entry.pricelist.find((item) => item?.payment_terms || item?.paymentTerms)?.paymentTerms : '') ||
        '',
      prId: String(raw?.pr_no || ''),
      items: (Array.isArray(entry?.pricelist) ? entry.pricelist : []).map((item, index) => ({
        id: `${item?.item_no || item?.item_code || index}-${index}`,
        itemNo: item?.item_no || '',
        description: item?.item_description || '',
        specification: item?.specification || item?.specifications || item?.spec || '',
        brandName: item?.brand_name || item?.make || item?.brand || '',
        quantity: Number(item?.total_qty) || 0,
        rate: Number(item?.rate) || 0,
        discountPercentage: Number(item?.discount) || 0,
        discountAmount: 0,
        sgstPercentage: Number(item?.sgst) || 0,
        sgstAmount: 0,
        cgstPercentage: Number(item?.cgst) || 0,
        cgstAmount: 0,
        totalAmount: Number(item?.amount) || 0,
      })),
    }))
  }

  const grouped = new Map()
  ;(Array.isArray(raw?.pricelist) ? raw.pricelist : []).forEach((item, index) => {
    const vendorId = String(item?.vendor_id || item?.vendor_name || `vendor-${index + 1}`)
    const vendorName = item?.vendor_name || `Vendor ${index + 1}`
    if (!grouped.has(vendorId)) {
      grouped.set(vendorId, {
        vendorId,
        vendorName,
        paymentTerms: item?.payment_terms || item?.paymentTerms || '',
        prId: String(raw?.pr_no || ''),
        items: [],
      })
    }
    grouped.get(vendorId).items.push({
      id: `${item?.item_no || item?.item_code || index}-${index}`,
      itemNo: item?.item_no || '',
      description: item?.item_description || '',
      specification: item?.specification || item?.specifications || item?.spec || '',
      brandName: item?.brand_name || item?.make || item?.brand || '',
      quantity: Number(item?.total_qty) || 0,
      rate: Number(item?.rate) || 0,
      discountPercentage: Number(item?.discount) || 0,
      discountAmount: 0,
      sgstPercentage: Number(item?.sgst) || 0,
      sgstAmount: 0,
      cgstPercentage: Number(item?.cgst) || 0,
      cgstAmount: 0,
      totalAmount: Number(item?.amount) || 0,
    })
  })
  return Array.from(grouped.values())
}

const matchText = (value) => {
  const text = normalizeForMatch(value || '')
  return text === '-' ? '' : text
}

function itemMatchParts(item) {
  return {
    itemNo: matchText(item?.itemNo ?? item?.item_no),
    description: matchText(item?.description ?? item?.item_description ?? item?.item),
    specification: matchText(item?.specification),
    brandName: matchText(item?.brandName ?? item?.brand_name),
  }
}

// Several PR lines can share one item no (e.g. two pipe sizes under BOQ item 262, or a
// custom line added under an existing item), so match on item no first and then narrow
// by description, specification and brand until one PR line is left.
function findMatchingPrItem(row, prItems) {
  const list = Array.isArray(prItems) ? prItems : []
  if (!list.length) return null
  const target = itemMatchParts(row)
  let candidates = target.itemNo ? list.filter((item) => itemMatchParts(item).itemNo === target.itemNo) : []
  if (!candidates.length && target.description) {
    candidates = list.filter((item) => itemMatchParts(item).description === target.description)
  }
  for (const field of ['description', 'specification', 'brandName']) {
    if (candidates.length <= 1) break
    if (!target[field]) continue
    const narrowed = candidates.filter((item) => itemMatchParts(item)[field] === target[field])
    if (narrowed.length) candidates = narrowed
  }
  return candidates[0] || null
}

function isSameComparisonRow(a, b) {
  const left = itemMatchParts(a)
  const right = itemMatchParts(b)
  return (
    left.itemNo === right.itemNo &&
    left.description === right.description &&
    left.specification === right.specification &&
    left.brandName === right.brandName
  )
}

// ─── PR quantity limits ──────────────────────────────────────────────────────
// One PR can be split over several vendor comparisons (part of an item from one
// vendor, the rest from another). All comparisons of a PR together may not go over
// the PR quantity of an item. Items are matched by item no + description, the same
// way the server checks it.
const limitText = (value) => {
  const text = String(value ?? '').replace(/\u00a0/g, ' ').trim().replace(/\s+/g, ' ').toLowerCase()
  return text === '-' ? '' : text
}

function prLimitKey(item) {
  const itemNo = limitText(item?.itemNo ?? item?.item_no)
  const description = limitText(item?.description ?? item?.item_description ?? item?.material_description ?? item?.item)
  if (!itemNo && !description) return ''
  return `${itemNo}|${description}`
}

const firstQuantity = (...values) => {
  for (const value of values) {
    if (value !== null && value !== undefined && value !== '') return Number(value) || 0
  }
  return 0
}
const prLineQuantity = (item) => firstQuantity(item?.req_qty, item?.issued_qty, item?.quantity)
const comparisonLineQuantity = (item) => firstQuantity(item?.total_qty, item?.quantity, item?.qty)

function sumQuantitiesByKey(lines, getQuantity) {
  const totals = {}
  for (const line of Array.isArray(lines) ? lines : []) {
    const key = prLimitKey(line)
    if (!key) continue
    totals[key] = (totals[key] || 0) + getQuantity(line)
  }
  return totals
}

// What one saved comparison takes from its PR: the approved vendor's lines once a vendor
// is chosen, otherwise the largest quantity any vendor quoted.
function comparisonUsage(comparison) {
  const approved = comparison?.approved_vendor
  const pricelist = Array.isArray(comparison?.pricelist) ? comparison.pricelist : []
  const vendorlist = Array.isArray(comparison?.vendorlist) ? comparison.vendorlist : []
  if (approved != null && pricelist.length) {
    const byVendor = pricelist.filter((line) => String(line?.vendor_id ?? '') === String(approved))
    return sumQuantitiesByKey(byVendor.length ? byVendor : pricelist, comparisonLineQuantity)
  }
  if (approved != null) {
    const chosen = vendorlist.find((vendor) => String(vendor?.vendor_id ?? '') === String(approved))
    if (chosen) return sumQuantitiesByKey(chosen.pricelist, comparisonLineQuantity)
  }
  if (!vendorlist.length) return sumQuantitiesByKey(pricelist, comparisonLineQuantity)
  const usage = {}
  for (const vendor of vendorlist) {
    const totals = sumQuantitiesByKey(vendor?.pricelist, comparisonLineQuantity)
    for (const [key, quantity] of Object.entries(totals)) usage[key] = Math.max(usage[key] || 0, quantity)
  }
  return usage
}

const formatQuantity = (value) => String(Math.round((Number(value) || 0) * 1000) / 1000)

function remainingForKey(limits, key) {
  if (!limits || !key || !(key in limits.limit)) return null
  return Math.max(0, limits.limit[key] - (limits.used[key] || 0))
}

function withRemainingQuantities(prItems, limits) {
  if (!limits) return prItems
  return (Array.isArray(prItems) ? prItems : []).map((item) => {
    const remaining = remainingForKey(limits, prLimitKey(item))
    return remaining == null ? item : { ...item, remainingQty: remaining }
  })
}

function validateVendorPayloadQuantities(vendorlist, limits) {
  if (!limits) return ''
  for (const vendor of Array.isArray(vendorlist) ? vendorlist : []) {
    const totals = sumQuantitiesByKey(vendor?.pricelist, comparisonLineQuantity)
    for (const [key, quantity] of Object.entries(totals)) {
      const remaining = remainingForKey(limits, key)
      if (remaining == null || quantity <= remaining + 1e-9) continue
      const label = limits.label[key] || 'Selected item'
      const used = limits.used[key] || 0
      return `${label} — ${vendor?.vendor_name || 'this vendor'}: the PR quantity is ${formatQuantity(limits.limit[key])}${used ? `, other comparisons of this PR already use ${formatQuantity(used)}` : ''}, so at most ${formatQuantity(remaining)} can be compared here, but this vendor has ${formatQuantity(quantity)}.`
    }
  }
  return ''
}

function getQuantityMismatchMessage(row, limits) {
  if (row?.quantity === '' || row?.quantity == null) return ''
  const remaining = remainingForKey(limits, prLimitKey(row))
  if (remaining == null) return ''
  return (Number(row?.quantity) || 0) > remaining + 1e-9 ? `Max left on this PR: ${formatQuantity(remaining)}` : ''
}

export default function CreateVendorComparison() {
  const { id, comparisonId } = useParams()
  const navigate = useNavigate()
  const { projects, authToken, user } = useApp()
  const project = projects.find((entry) => String(entry.id) === String(id))
  const projectName = project?.name || 'Project'
  const isEditMode = Boolean(comparisonId)

  const [prOptions, setPrOptions] = useState([])
  const [vendors, setVendors] = useState([])
  const [prLoading, setPrLoading] = useState(false)
  const [vendorsLoading, setVendorsLoading] = useState(false)
  const [prItemsLoading, setPrItemsLoading] = useState(false)
  const [parseLoading, setParseLoading] = useState(false)
  const [pageError, setPageError] = useState('')
  const [selectedPrId, setSelectedPrId] = useState('')
  const [prMeta, setPrMeta] = useState(null)
  const [items, setItems] = useState([])
  const [selectedItems, setSelectedItems] = useState({})
  const [itemsConfirmed, setItemsConfirmed] = useState(false)
  const [selectedFile, setSelectedFile] = useState(null)
  const [notice, setNotice] = useState('')
  const [parsedComparison, setParsedComparison] = useState(null)
  const [selectedVendorName, setSelectedVendorName] = useState('')
  const [saveApprovalLoading, setSaveApprovalLoading] = useState(false)
  const [missingVendorsQueue, setMissingVendorsQueue] = useState([])
  const [missingVendorForm, setMissingVendorForm] = useState({
    vendorName: '',
    companyName: '',
    email: '',
    mobileNumber: '',
    location: '',
    paymentTerms: '',
    status: 'active',
  })
  const [missingVendorSaving, setMissingVendorSaving] = useState(false)
  const [manualVendorModalOpen, setManualVendorModalOpen] = useState(false)
  const [createVendorModalContext, setCreateVendorModalContext] = useState('missing')
  const [showManualCreateModal, setShowManualCreateModal] = useState(false)
  const [manualComparison, setManualComparison] = useState({
    prId: '',
    vendorId: '',
    paymentTerms: '',
    items: [],
  })
  const [manualVendorEntries, setManualVendorEntries] = useState([])
  const [manualDraftPrId, setManualDraftPrId] = useState('')
  const [manualPrItemsLoading, setManualPrItemsLoading] = useState(false)
  const [manualSaveLoading, setManualSaveLoading] = useState(false)
  const [previewColumnVisibility, setPreviewColumnVisibility] = useState({})
  const [previewColumnWidths, setPreviewColumnWidths] = useState({})
  const [manualTableColumnWidths, setManualTableColumnWidths] = useState({})
  const [showFullscreenPreview, setShowFullscreenPreview] = useState(false)
  const previewResizeStateRef = useRef(null)
  const manualTableResizeStateRef = useRef(null)
  const fileInputRef = useRef(null)

  const loadVendorOptions = async () => {
    const response = await fetch(`${API_BASE_URL}/api/vendors`, {
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
    })
    const text = await response.text()
    const data = text ? JSON.parse(text) : null
    if (!response.ok) throw new Error(data?.message || data?.detail || `Failed to load vendors (${response.status}).`)
    const normalized = extractVendors(data).map(normalizeVendor)
    setVendors(normalized)
    return normalized
  }

  const prLimitsRef = useRef({})
  const [prLimitsById, setPrLimitsById] = useState({})

  // Loads the PR's quantities and what its other comparisons already use.
  const ensurePrLimits = async (prId) => {
    const cacheKey = String(prId || '')
    if (!cacheKey) return null
    if (prLimitsRef.current[cacheKey]) return prLimitsRef.current[cacheKey]
    try {
      const headers = authToken ? { Authorization: `Bearer ${authToken}` } : {}
      const [prResponse, comparisonResponse] = await Promise.all([
        fetch(`${API_BASE_URL}/api/pr/${cacheKey}`, { headers }),
        fetch(`${API_BASE_URL}/api/vendor-comparison?project_id=${encodeURIComponent(id)}&pr_no=${encodeURIComponent(cacheKey)}`, { headers }),
      ])
      if (!prResponse.ok) return null
      const prData = await prResponse.json()
      const prSource = prData?.pr || prData?.data?.pr || prData?.data || prData || {}
      const prLines = Array.isArray(prSource?.items) ? prSource.items : Array.isArray(prData?.items) ? prData.items : []
      const comparisonData = comparisonResponse.ok ? await comparisonResponse.json() : []
      const comparisons = Array.isArray(comparisonData) ? comparisonData : comparisonData?.data || comparisonData?.items || []

      const limit = sumQuantitiesByKey(prLines, prLineQuantity)
      const label = {}
      prLines.forEach((line) => {
        const key = prLimitKey(line)
        if (key && !label[key]) label[key] = [line?.item_no, line?.material_description || line?.description].filter((part) => part && part !== '-').join(' ')
      })
      const used = {}
      comparisons
        .filter((entry) => String(entry?.pr_no) === cacheKey)
        .filter((entry) => !isEditMode || String(entry?.comparison_id ?? entry?.id) !== String(comparisonId))
        .forEach((entry) => {
          for (const [key, quantity] of Object.entries(comparisonUsage(entry))) used[key] = (used[key] || 0) + quantity
        })

      const info = { limit, used, label }
      prLimitsRef.current[cacheKey] = info
      setPrLimitsById((current) => ({ ...current, [cacheKey]: info }))
      return info
    } catch {
      return null
    }
  }

  useEffect(() => {
    if (selectedPrId) ensurePrLimits(selectedPrId)
    if (manualComparison.prId) ensurePrLimits(manualComparison.prId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPrId, manualComparison.prId, authToken])

  const fetchPrItemsForSelection = async (prId) => {
    const response = await fetch(`${API_BASE_URL}/api/pr/${prId}`, {
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
    })
    const text = await response.text()
    const data = text ? JSON.parse(text) : null
    if (!response.ok) throw new Error(data?.message || data?.detail || `Failed to load PR details (${response.status}).`)
    const source = data?.pr || data?.data?.pr || data?.data || data || {}
    const limits = await ensurePrLimits(prId)
    return { source, items: withRemainingQuantities(normalizePrItems(data), limits) }
  }

  useEffect(() => {
    const loadPrs = async () => {
      if (!id) return
      setPrLoading(true)
      setPageError('')
      try {
        const response = await fetch(`${API_BASE_URL}/api/pr/project/${id}`, {
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })
        const text = await response.text()
        const data = text ? JSON.parse(text) : null
        if (response.status === 404) {
          setPrOptions([])
          return
        }
        if (!response.ok) throw new Error(data?.message || data?.detail || `Failed to load PRs (${response.status}).`)
        const sourcePrs = Array.isArray(data) ? data : data?.prs || data?.data?.prs || data?.data || data?.items || data?.results || []
        setPrOptions((Array.isArray(sourcePrs) ? sourcePrs : []).map(normalizePrOption))
      } catch (error) {
        setPageError(error.message || 'Unable to load purchase requests.')
        setPrOptions([])
      } finally {
        setPrLoading(false)
      }
    }

    const loadVendors = async () => {
      setVendorsLoading(true)
      try {
        await loadVendorOptions()
      } catch (error) {
        setPageError((current) => current || error.message || 'Unable to load vendors.')
        setVendors([])
      } finally {
        setVendorsLoading(false)
      }
    }

    loadPrs()
    loadVendors()
  }, [id, authToken])

  useEffect(() => {
    const loadComparisonForEdit = async () => {
      if (!isEditMode || !comparisonId) return

      setPageError('')
      setParseLoading(true)
      try {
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

        const raw = data?.vendor_comparison || data?.data?.vendor_comparison || data?.data || data || {}
        const vendorEntries = normalizeComparisonVendorEntries(raw)
        const basePricelist = vendorEntries[0]?.items || normalizeComparisonItems(raw?.pricelist)
        const normalizedItems = normalizeComparisonItems(
          vendorEntries[0]?.items.map((item) => ({
            item_no: item.itemNo,
            item_code: '',
            item_description: item.description,
            specification: item.specification,
            brand_name: item.brandName,
            total_qty: item.quantity,
          })) || raw?.pricelist
        )

        setSelectedPrId(String(raw?.pr_no || ''))
        setManualDraftPrId(String(raw?.pr_no || ''))
        setManualVendorEntries(vendorEntries)
        setItems(normalizedItems)
        setSelectedItems(normalizedItems.reduce((acc, item) => ({ ...acc, [item.id]: true }), {}))
        setItemsConfirmed(Boolean(normalizedItems.length))
        setSelectedVendorName(vendorEntries[0]?.vendorName || '')
        setNotice(`Loaded vendor comparison ${comparisonId} for editing.`)
      } catch (error) {
        setPageError(error.message || 'Unable to load vendor comparison.')
      } finally {
        setParseLoading(false)
      }
    }

    loadComparisonForEdit()
  }, [authToken, comparisonId, isEditMode])

  const openMissingVendorModal = (queue) => {
    const [first] = queue
    setMissingVendorsQueue(queue)
      setMissingVendorForm({
        vendorName: first?.name || '',
        companyName: first?.name || '',
        email: '',
        mobileNumber: '',
        location: '',
        paymentTerms: '',
        status: 'active',
      })
  }

  const advanceMissingVendorQueue = (remainingQueue) => {
    if (remainingQueue.length === 0) {
      setMissingVendorsQueue([])
      setMissingVendorForm({
        vendorName: '',
        companyName: '',
        email: '',
        mobileNumber: '',
        location: '',
        paymentTerms: '',
        status: 'active',
      })
      return
    }
    const [next] = remainingQueue
    setMissingVendorsQueue(remainingQueue)
    setMissingVendorForm({
      vendorName: next?.name || '',
      companyName: next?.name || '',
      email: '',
      mobileNumber: '',
      location: '',
      paymentTerms: '',
      status: 'active',
    })
  }

  const handlePrChange = async (prId) => {
    setSelectedPrId(prId)
    setItemsConfirmed(false)
    setSelectedFile(null)
    setParsedComparison(null)
    setSelectedVendorName('')
    setNotice('')

    if (!prId) {
      setItems([])
      setSelectedItems({})
      setPrMeta(null)
      return
    }

    setPrItemsLoading(true)
    setPageError('')
    try {
      const { source, items: nextItems } = await fetchPrItemsForSelection(prId)
      setItems(nextItems)
      setPrMeta({
        prNumber: source?.pr_number || source?.pr_no || source?.number || '',
        companyName: 'Madhuram Enterprises',
        projectName,
        indentNo: source?.workorder_no || source?.work_order || source?.wo_number || '',
        indentDate: source?.date || source?.created_at || '',
        comparisonDate: '2026-08-05',
      })
      setSelectedItems(nextItems.reduce((acc, item) => ({ ...acc, [item.id]: true }), {}))
      setNotice(`PR loaded. Loaded ${nextItems.length} item${nextItems.length === 1 ? '' : 's'}.`)
    } catch (error) {
      setPageError(error.message || 'Unable to load PR items.')
      setItems([])
      setSelectedItems({})
      setPrMeta(null)
    } finally {
      setPrItemsLoading(false)
    }
  }

  const toggleItem = (itemId) => {
    setItemsConfirmed(false)
    setParsedComparison(null)
    setSelectedFile(null)
    setSelectedItems((current) => ({ ...current, [itemId]: !current[itemId] }))
  }

  const confirmedItems = useMemo(() => items.filter((item) => selectedItems[item.id]), [items, selectedItems])
  const confirmedCount = confirmedItems.length

  const handleConfirmItems = () => {
    setItemsConfirmed(true)
    setNotice(`${confirmedCount} item${confirmedCount === 1 ? '' : 's'} confirmed for vendor comparison.`)
  }

  const buildComparisonPreview = (parsed) => {
    const block = parsed?.blocks?.[0]
    if (!block) return null

    const selectedMap = new Map(
      confirmedItems.map((item) => [
        normalizeForMatch(item.itemNo || item.item),
        item,
      ])
    )
    const selectedDescMap = new Map(
      confirmedItems.map((item) => [
        normalizeForMatch(item.item),
        item,
      ])
    )

    const matchedItems = (block.sections || [])
      .flatMap((section) => (section.items || []).map((entry) => ({ ...entry, section })))
      .filter((entry) => {
        const itemNoKey = normalizeForMatch(entry.itemNo || '')
        const descKey = normalizeForMatch(entry.description || '')
        const prItem = selectedMap.get(itemNoKey) || selectedDescMap.get(descKey)
        return Boolean(prItem)
      })
      .map((entry) => {
        const itemNoKey = normalizeForMatch(entry.itemNo || '')
        const descKey = normalizeForMatch(entry.description || '')
        const prItem = selectedMap.get(itemNoKey) || selectedDescMap.get(descKey)
        return {
          ...entry,
          prItem,
        }
      })

    const vendorNames = (block.vendors || []).map((vendor) => vendor.displayName || vendor.name)
    const existingVendorNames = new Set(vendors.map((vendor) => normalizeForMatch(vendor.name)))
    const missingVendors = vendorNames
      .filter((name, index, arr) => arr.indexOf(name) === index)
      .filter((name) => !existingVendorNames.has(normalizeForMatch(name)))
      .map((name) => ({ name }))

    return {
      block,
      matchedItems,
      vendorNames,
      missingVendors,
    }
  }

  const handleChooseFile = async (event) => {
    const file = event.target.files?.[0] || null
    setSelectedFile(file)
    setParsedComparison(null)
    setSelectedVendorName('')
    if (!file) return

    setParseLoading(true)
    setPageError('')
    try {
      const parsed = await parseComparisonFile(file)
      const preview = buildComparisonPreview(parsed)
      setParsedComparison(preview)
      setSelectedVendorName(preview?.vendorNames?.[0] || '')
      setNotice(`Parsed vendor summary. Vendors: ${preview?.vendorNames?.length || 0} | Items: ${preview?.matchedItems?.length || 0}`)
      if (preview?.missingVendors?.length) {
        openMissingVendorModal(preview.missingVendors)
      }
    } catch (error) {
      setPageError(error.message || 'Unable to parse vendor comparison file.')
    } finally {
      setParseLoading(false)
    }
  }

  const clearParsedState = () => {
    setSelectedFile(null)
    setParsedComparison(null)
    setSelectedVendorName('')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const clearManualDraftState = () => {
    setManualVendorEntries([])
    setManualDraftPrId('')
    setSelectedVendorName('')
    setManualComparison({
      prId: '',
      vendorId: '',
      paymentTerms: '',
      items: [],
    })
  }

  const handleManualPrChange = async (prId) => {
    setManualComparison((current) => ({
      ...current,
      prId,
      paymentTerms: current.vendorId ? current.paymentTerms : '',
      items: [],
    }))

    if (!prId) return

    setManualPrItemsLoading(true)
    setPageError('')
    try {
      const { items: prItems } = await fetchPrItemsForSelection(prId)
      setManualComparison((current) => ({
        ...current,
        prId,
        paymentTerms: current.paymentTerms,
        items: prItems.map(createManualComparisonRow),
      }))
    } catch (error) {
      setPageError(error.message || 'Unable to load PR items.')
      setManualComparison((current) => ({
        ...current,
        prId,
        paymentTerms: current.paymentTerms,
        items: [],
      }))
    } finally {
      setManualPrItemsLoading(false)
    }
  }

  const handleManualItemChange = (rowId, key, value) => {
    setManualComparison((current) => ({
      ...current,
      items: current.items.map((row) => {
        if (row.id !== rowId) return row
        return recalculateManualComparisonRow(row, key, value)
      }),
    }))
  }

  const handleVendorEntryItemChange = (vendorId, rowId, key, value) => {
    setManualVendorEntries((current) =>
      current.map((entry) => {
        if (String(entry.vendorId) !== String(vendorId)) return entry
        return {
          ...entry,
          items: entry.items.map((row) => {
            if (row.id !== rowId) return row
            return recalculateManualComparisonRow(row, key, value)
          }),
        }
      })
    )
  }

  const openManualCreateModal = async () => {
    setPageError('')
    clearParsedState()
    const nextPrId = manualDraftPrId || selectedPrId || ''

    setShowManualCreateModal(true)
    setManualComparison((current) => ({
      ...current,
      prId: nextPrId,
      vendorId: '',
      paymentTerms: '',
      items:
        manualDraftPrId && String(manualDraftPrId) === String(nextPrId) && current.items.length
          ? current.items
          : [],
    }))

    if (!nextPrId) return

    if (manualDraftPrId && String(manualDraftPrId) === String(nextPrId) && manualVendorEntries.length) {
      return
    }

    setManualPrItemsLoading(true)
    try {
      const sourceItems = confirmedItems.length ? confirmedItems : (await fetchPrItemsForSelection(nextPrId)).items
      setManualComparison((current) => ({
        ...current,
        prId: nextPrId,
        paymentTerms: current.paymentTerms,
        items: sourceItems.map(createManualComparisonRow),
      }))
    } catch (error) {
      setPageError(error.message || 'Unable to load PR items.')
      setManualComparison((current) => ({
        ...current,
        prId: nextPrId,
        paymentTerms: current.paymentTerms,
        items: [],
      }))
    } finally {
      setManualPrItemsLoading(false)
    }
  }

  const handleSaveManualComparison = async () => {
    if (!manualComparison.prId) {
      setPageError('Select a PR before saving.')
      return
    }
    if (!manualComparison.vendorId) {
      setPageError('Select a vendor before saving.')
      return
    }
    if (!manualComparison.items.length) {
      setPageError('No PR items are available to save.')
      return
    }

    if (manualDraftPrId && String(manualDraftPrId) !== String(manualComparison.prId)) {
      setPageError('The current manual vendor comparison draft already uses another PR. Clear it first before switching PR.')
      return
    }

    const selectedVendor = vendors.find((vendor) => String(vendor.id) === String(manualComparison.vendorId))
    if (!selectedVendor) {
      setPageError('Selected vendor was not found.')
      return
    }

    setManualSaveLoading(true)
    setPageError('')
    try {
      const nextEntry = {
        vendorId: String(selectedVendor.id),
        vendorName: selectedVendor.name,
        paymentTerms: manualComparison.paymentTerms || selectedVendor.paymentTerms || '',
        prId: String(manualComparison.prId),
        items: manualComparison.items.map((row) => ({
          ...row,
          quantity: Number(row.quantity) || 0,
          rate: Number(row.rate) || 0,
          discountPercentage: Number(row.discountPercentage) || 0,
          discountAmount: Number(row.discountAmount) || 0,
          sgstPercentage: Number(row.sgstPercentage) || 0,
          sgstAmount: Number(row.sgstAmount) || 0,
          cgstPercentage: Number(row.cgstPercentage) || 0,
          cgstAmount: Number(row.cgstAmount) || 0,
          totalAmount: Number(row.totalAmount) || 0,
        })),
      }
      const nextVendorlist = [
        ...manualVendorEntries.filter((entry) => String(entry.vendorId) !== String(selectedVendor.id)),
        nextEntry,
      ].map((entry) => ({
        vendor_name: entry.vendorName,
        pricelist: entry.items.map((row) => ({
          item_no: row.itemNo || '',
          item_description: row.description || '',
          specification: row.specification || '',
          brand_name: row.brandName || '',
          total_qty: row.quantity,
        })),
      }))
      const quantityError = validateVendorPayloadQuantities(nextVendorlist, await ensurePrLimits(manualComparison.prId))
      if (quantityError) {
        setPageError(quantityError)
        return
      }

      setManualVendorEntries((current) => {
        const filteredCurrent = current.filter((entry) => String(entry.vendorId) !== String(selectedVendor.id))
        return [...filteredCurrent, nextEntry]
      })
      setManualDraftPrId(String(manualComparison.prId))
      setSelectedVendorName(selectedVendor.name)
      setShowManualCreateModal(false)
      setNotice(`Added price list for ${selectedVendor.name}. You can add more vendors before final save.`)
    } catch (error) {
      setPageError(error.message || 'Unable to save vendor comparison.')
    } finally {
      setManualSaveLoading(false)
    }
  }

  const handleSaveApproval = async () => {
    if (!activeComparison) {
      setPageError('Create or upload vendor comparison data before saving.')
      return
    }
    let vendorlist = []
    let prIdForSave = selectedPrId

    if (parsedComparison) {
      vendorlist = previewVendors.map((vendorColumn) => {
        const matchedVendor = vendors.find(
          (vendor) => normalizeForMatch(vendor.name) === normalizeForMatch(vendorColumn.displayName)
        )

        if (!matchedVendor?.id) {
          throw new Error(`Vendor "${vendorColumn.displayName}" must exist before saving.`)
        }

        return {
          vendor_id: String(matchedVendor.id),
          vendor_name: matchedVendor.name,
          pricelist: parsedComparison.matchedItems.map((entry) => {
            const vendorData = entry.vendorData.find((item) => item.vendorIndex === vendorColumn.vendorIndex)
            return {
              item_no: entry.prItem?.itemNo || entry.itemNo || '',
              item_code: entry.hsnCode || entry.prItem?.hsnCode || '',
              item_description: entry.description || entry.prItem?.item || '',
              specification: entry.specification || entry.prItem?.specification || '',
              brand_name: entry.brandName || entry.prItem?.brandName || '',
              total_qty: Number(entry.prItem?.remainingQty ?? entry.prItem?.qty ?? entry.totalQty ?? 0) || 0,
              rate: Number(vendorData?.rate ?? 0) || 0,
              amount: Number(vendorData?.amount ?? 0) || 0,
              discount: Number(vendorData?.discountPercentage ?? 0) || 0,
              sgst: Number(vendorData?.sgstPercentage ?? 0) || 0,
              cgst: Number(vendorData?.cgstPercentage ?? 0) || 0,
              payment_terms: matchedVendor.paymentTerms || '',
            }
          }),
        }
      })
    } else {
      if (!manualVendorEntries.length) {
        setPageError('Add at least one vendor before saving.')
        return
      }

      prIdForSave = manualVendorEntries[0].prId
      vendorlist = manualVendorEntries.map((entry) => ({
        vendor_id: String(entry.vendorId),
        vendor_name: entry.vendorName,
        pricelist: entry.items.map((row) => ({
          item_no: row.itemNo || '',
          item_code: '',
          item_description: row.description || '',
          specification: row.specification || '',
          brand_name: row.brandName || '',
          total_qty: Number(row.quantity) || 0,
          rate: Number(row.rate) || 0,
          amount: Number(row.totalAmount) || 0,
          discount: Number(row.discountPercentage) || 0,
          sgst: Number(row.sgstPercentage) || 0,
          cgst: Number(row.cgstPercentage) || 0,
          payment_terms: entry.paymentTerms || '',
        })),
      }))
    }

    if (!vendorlist.length) {
      setPageError('No vendor comparison rows are available to save.')
      return
    }

    const quantityError = validateVendorPayloadQuantities(vendorlist, await ensurePrLimits(prIdForSave))
    if (quantityError) {
      setPageError(quantityError)
      return
    }

    setSaveApprovalLoading(true)
    setPageError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/vendor-comparison${isEditMode ? `/${comparisonId}` : ''}`, {
        method: isEditMode ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          project_id: Number(id) || 0,
          pr_no: Number(prIdForSave) || 0,
          vendorlist,
          user_id: user?.id ? String(user.id) : '',
          user_name: user?.name || '',
        }),
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to ${isEditMode ? 'update' : 'create'} vendor comparison (${response.status}).`)
      }

      clearManualDraftState()
      navigate(`/projects/${id}/vendor-comparison`)
    } catch (error) {
      setPageError(error.message || `Unable to ${isEditMode ? 'update' : 'save'} vendor comparison.`)
    } finally {
      setSaveApprovalLoading(false)
    }
  }

  const handleCreateMissingVendor = async () => {
    if (!missingVendorForm.vendorName.trim()) {
      setPageError('Vendor name is required.')
      return
    }

    setMissingVendorSaving(true)
    setPageError('')
    try {
      const response = await fetch(`${API_BASE_URL}/api/vendors`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(buildVendorPayload({
          contacts: [{
            vendorName: missingVendorForm.vendorName,
            email: missingVendorForm.email,
            mobileNumber: missingVendorForm.mobileNumber,
          }],
          companyName: missingVendorForm.companyName,
          location: missingVendorForm.location,
          status: missingVendorForm.status,
          user,
        })),
      })
      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok) throw new Error(data?.message || data?.detail || `Failed to create vendor (${response.status}).`)

      const refreshedVendors = await loadVendorOptions()
      const createdVendor = refreshedVendors.find(
        (vendor) => normalizeForMatch(vendor.name) === normalizeForMatch(missingVendorForm.vendorName)
      )

      if (createVendorModalContext === 'manual') {
        setManualComparison((current) => ({
          ...current,
          vendorId: createdVendor?.id ? String(createdVendor.id) : current.vendorId,
          paymentTerms: createdVendor?.paymentTerms || current.paymentTerms,
        }))
        setManualVendorModalOpen(false)
      } else {
        const remaining = missingVendorsQueue.slice(1)
        advanceMissingVendorQueue(remaining)
      }
    } catch (error) {
      setPageError(error.message || 'Unable to create vendor.')
    } finally {
      setMissingVendorSaving(false)
    }
  }

  const selectedPrLabel = prOptions.find((option) => option.id === selectedPrId)?.label || 'Select a PR'
  const manualComparisonPreview = useMemo(() => {
    if (!manualVendorEntries.length) return null
    const baseVendor = manualVendorEntries[0]
    return {
      block: {
        vendors: manualVendorEntries.map((entry, index) => ({
          vendorIndex: index,
          displayName: entry.vendorName,
          name: entry.vendorName,
        })),
        summary: {},
      },
      matchedItems: baseVendor.items.map((row, rowIndex) => {
        const matchedPrItem = findMatchingPrItem(row, items) || {}

        return {
          srNo: rowIndex + 1,
          itemNo: row.itemNo,
          description: row.description,
          specification: row.specification,
          brandName: row.brandName,
          totalQty: row.quantity,
          uom: matchedPrItem.unit || '-',
          vendorData: manualVendorEntries.map((entry, vendorIndex) => {
            const vendorRow = entry.items.find((item) => isSameComparisonRow(item, row)) || entry.items[rowIndex]
            return {
              vendorIndex,
              rate: Number(vendorRow?.rate) || 0,
              discountPercentage: Number(vendorRow?.discountPercentage) || 0,
              discountAmount: Number(vendorRow?.discountAmount) || 0,
              sgstPercentage: Number(vendorRow?.sgstPercentage) || 0,
              sgstAmount: Number(vendorRow?.sgstAmount) || 0,
              cgstPercentage: Number(vendorRow?.cgstPercentage) || 0,
              cgstAmount: Number(vendorRow?.cgstAmount) || 0,
              amount: Number(vendorRow?.totalAmount) || 0,
            }
          }),
          prItem: {
            itemNo: row.itemNo,
            item: row.description,
            specification: row.specification,
            brandName: row.brandName,
            qty: row.quantity,
            unit: matchedPrItem.unit || '-',
            hsnCode: matchedPrItem.hsnCode || '-',
          },
        }
      }),
      vendorNames: manualVendorEntries.map((entry) => entry.vendorName),
      missingVendors: [],
      mode: 'manual',
    }
  }, [items, manualVendorEntries])

  const activeComparison = parsedComparison || manualComparisonPreview
  const previewBlock = activeComparison?.block
  const previewVendors = previewBlock?.vendors || []
  const manualTableColumns = [
    { key: 'itemNo', label: 'Item No', width: MANUAL_TABLE_COLUMN_DEFAULTS.itemNo, headerClassName: 'text-left' },
    { key: 'description', label: 'Description', width: MANUAL_TABLE_COLUMN_DEFAULTS.description, headerClassName: 'text-left' },
    { key: 'specification', label: 'Specification', width: 260, headerClassName: 'text-left' },
    { key: 'brandName', label: 'Brand Name', width: 170, headerClassName: 'text-left' },
    { key: 'quantity', label: 'Quantity', width: MANUAL_TABLE_COLUMN_DEFAULTS.quantity, headerClassName: 'text-right' },
    { key: 'rate', label: 'Rate', width: MANUAL_TABLE_COLUMN_DEFAULTS.rate, headerClassName: 'text-right' },
    { key: 'discountPercentage', label: 'Discount %', width: MANUAL_TABLE_COLUMN_DEFAULTS.discountPercentage, headerClassName: 'text-right' },
    { key: 'discountAmount', label: 'Discount Amount', width: MANUAL_TABLE_COLUMN_DEFAULTS.discountAmount, headerClassName: 'text-right' },
    { key: 'sgstPercentage', label: 'SGST %', width: MANUAL_TABLE_COLUMN_DEFAULTS.sgstPercentage, headerClassName: 'text-right' },
    { key: 'sgstAmount', label: 'SGST Amount', width: MANUAL_TABLE_COLUMN_DEFAULTS.sgstAmount, headerClassName: 'text-right' },
    { key: 'cgstPercentage', label: 'CGST %', width: MANUAL_TABLE_COLUMN_DEFAULTS.cgstPercentage, headerClassName: 'text-right' },
    { key: 'cgstAmount', label: 'CGST Amount', width: MANUAL_TABLE_COLUMN_DEFAULTS.cgstAmount, headerClassName: 'text-right' },
    { key: 'totalAmount', label: 'Total Amount', width: MANUAL_TABLE_COLUMN_DEFAULTS.totalAmount, headerClassName: 'text-right' },
  ]
  const fixedPreviewColumns = [
    {
      key: 'itemNo',
      label: 'Item No',
      width: PREVIEW_FIXED_COLUMN_DEFAULTS.itemNo,
      headerClassName: 'text-left',
      cellClassName: 'text-[15px] text-ink-950',
      getValue: (entry) => entry.prItem?.itemNo || entry.itemNo,
    },
    {
      key: 'description',
      label: 'Item Description',
      width: PREVIEW_FIXED_COLUMN_DEFAULTS.description,
      headerClassName: 'text-left',
      cellClassName: 'text-[15px] leading-7 text-ink-800',
      getValue: (entry) => entry.description,
    },
    {
      key: 'qty',
      label: 'Qty',
      width: PREVIEW_FIXED_COLUMN_DEFAULTS.qty,
      headerClassName: 'text-right',
      cellClassName: 'text-right text-[15px] text-ink-950',
      getValue: (entry) => entry.prItem?.remainingQty ?? (entry.prItem?.qty || entry.totalQty || 0),
    },
    {
      key: 'specification',
      label: 'Specification',
      width: PREVIEW_FIXED_COLUMN_DEFAULTS.specification,
      headerClassName: 'text-left',
      cellClassName: 'text-[15px] leading-7 text-ink-800',
      getValue: (entry) => entry.prItem?.specification || entry.specification || '-',
    },
    {
      key: 'brandName',
      label: 'Brand Name',
      width: PREVIEW_FIXED_COLUMN_DEFAULTS.brandName,
      headerClassName: 'text-left',
      cellClassName: 'text-[15px] text-ink-950',
      getValue: (entry) => entry.prItem?.brandName || entry.brandName || '-',
    },
    {
      key: 'uom',
      label: 'UOM',
      width: PREVIEW_FIXED_COLUMN_DEFAULTS.uom,
      headerClassName: 'text-left',
      cellClassName: 'text-[15px] text-ink-950',
      getValue: (entry) => entry.uom || entry.prItem?.unit || '-',
    },
  ]
  const vendorMetricColumns = previewVendors.flatMap((vendor) => [
    { key: `vendor-${vendor.vendorIndex}-rate`, label: `${vendor.displayName} Rate`, vendorIndex: vendor.vendorIndex, metric: 'rate' },
    { key: `vendor-${vendor.vendorIndex}-discount`, label: `${vendor.displayName} Discount`, vendorIndex: vendor.vendorIndex, metric: 'discount' },
    { key: `vendor-${vendor.vendorIndex}-sgst`, label: `${vendor.displayName} SGST`, vendorIndex: vendor.vendorIndex, metric: 'sgst' },
    { key: `vendor-${vendor.vendorIndex}-cgst`, label: `${vendor.displayName} CGST`, vendorIndex: vendor.vendorIndex, metric: 'cgst' },
    { key: `vendor-${vendor.vendorIndex}-amount`, label: `${vendor.displayName} Amount`, vendorIndex: vendor.vendorIndex, metric: 'amount' },
  ])
  const visibleFixedPreviewColumns = fixedPreviewColumns.filter((column) => previewColumnVisibility[column.key] !== false)
  const visibleVendorMetricColumns = vendorMetricColumns.filter((column) => previewColumnVisibility[column.key] !== false)
  const computedVendorTotals = useMemo(() => (
    previewVendors.map((vendor) => {
      const totals = activeComparison?.matchedItems?.reduce((acc, entry) => {
        const vendorData = entry.vendorData.find((item) => item.vendorIndex === vendor.vendorIndex)
        acc.rate += Number(vendorData?.rate ?? 0) || 0
        acc.amount += Number(vendorData?.amount ?? 0) || 0
        return acc
      }, { rate: 0, amount: 0 }) || { rate: 0, amount: 0 }

      return {
        vendorIndex: vendor.vendorIndex,
        vendorName: vendor.displayName,
        rate: totals.rate,
        amount: totals.amount,
      }
    })
  ), [activeComparison, previewVendors])
  const getManualTableColumnWidth = (columnKey, fallbackWidth) => {
    const width = Number(manualTableColumnWidths[columnKey])
    return Number.isFinite(width) ? width : fallbackWidth
  }
  const getPreviewColumnWidth = (columnKey, fallbackWidth) => {
    const width = Number(previewColumnWidths[columnKey])
    return Number.isFinite(width) ? width : fallbackWidth
  }
  const getStickyLeft = (columnKey) => {
    let left = getPreviewColumnWidth('srNo', PREVIEW_FIXED_COLUMN_DEFAULTS.srNo)
    for (const column of visibleFixedPreviewColumns) {
      if (column.key === columnKey) break
      left += getPreviewColumnWidth(column.key, column.width)
    }
    return left
  }
  const totalStickyPreviewWidth =
    getPreviewColumnWidth('srNo', PREVIEW_FIXED_COLUMN_DEFAULTS.srNo) +
    visibleFixedPreviewColumns.reduce((sum, column) => sum + getPreviewColumnWidth(column.key, column.width), 0)
  const summaryRows = [
    { label: 'Total Rate', values: computedVendorTotals, type: 'computed-rate' },
    { label: 'Total Amount', values: computedVendorTotals, type: 'computed-amount' },
    ...(parsedComparison && previewBlock
      ? [
          { label: 'Subtotal', values: previewBlock.summary?.subtotal || [], type: 'parsed-subtotal' },
          { label: 'Discount', values: previewBlock.summary?.discount || [], type: 'parsed-discount' },
          { label: 'GST', values: previewBlock.summary?.gst || [], type: 'parsed-gst' },
          { label: 'Total Value', values: previewBlock.summary?.totalValue || [], type: 'parsed-total-value' },
        ]
      : []),
  ]

  useEffect(() => {
    const nextKeys = {
      srNo: true,
      itemNo: true,
      description: true,
      qty: true,
      uom: true,
    }

    vendorMetricColumns.forEach((column) => {
      nextKeys[column.key] = true
    })

    setPreviewColumnVisibility((current) => {
      const merged = { ...current }
      Object.keys(nextKeys).forEach((key) => {
        if (!(key in merged)) merged[key] = true
      })
      return merged
    })
  }, [activeComparison, previewVendors.length])

  useEffect(() => {
    const nextWidths = {}

    manualTableColumns.forEach((column) => {
      nextWidths[column.key] = column.width
    })

    setManualTableColumnWidths((current) => {
      const merged = { ...current }
      Object.entries(nextWidths).forEach(([key, width]) => {
        if (!(key in merged)) merged[key] = width
      })
      return merged
    })
  }, [])

  useEffect(() => {
    const nextWidths = {}

    nextWidths.srNo = PREVIEW_FIXED_COLUMN_DEFAULTS.srNo

    fixedPreviewColumns.forEach((column) => {
      nextWidths[column.key] = column.width
    })

    vendorMetricColumns.forEach((column) => {
      nextWidths[column.key] = PREVIEW_VENDOR_COLUMN_DEFAULT_WIDTH
    })

    setPreviewColumnWidths((current) => {
      const merged = { ...current }
      Object.entries(nextWidths).forEach(([key, width]) => {
        if (!(key in merged)) merged[key] = width
      })
      return merged
    })
  }, [activeComparison, previewVendors.length])

  const togglePreviewColumn = (columnKey) => {
    setPreviewColumnVisibility((current) => ({
      ...current,
      [columnKey]: current[columnKey] === false,
    }))
  }

  useEffect(() => {
    const handleMouseMove = (event) => {
      const activeResize = previewResizeStateRef.current
      if (!activeResize) return
      const nextWidth = Math.min(
        PREVIEW_COLUMN_WIDTH_MAX,
        Math.max(PREVIEW_COLUMN_WIDTH_MIN, activeResize.startWidth + (event.clientX - activeResize.startX))
      )
      setPreviewColumnWidths((current) => ({
        ...current,
        [activeResize.columnKey]: nextWidth,
      }))
    }

    const handleMouseUp = () => {
      previewResizeStateRef.current = null
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)

    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [])

  useEffect(() => {
    const handleMouseMove = (event) => {
      const activeResize = manualTableResizeStateRef.current
      if (!activeResize) return
      const nextWidth = Math.min(
        PREVIEW_COLUMN_WIDTH_MAX,
        Math.max(PREVIEW_COLUMN_WIDTH_MIN, activeResize.startWidth + (event.clientX - activeResize.startX))
      )
      setManualTableColumnWidths((current) => ({
        ...current,
        [activeResize.columnKey]: nextWidth,
      }))
    }

    const handleMouseUp = () => {
      manualTableResizeStateRef.current = null
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)

    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [])

  const startPreviewColumnResize = (event, columnKey, fallbackWidth) => {
    event.preventDefault()
    event.stopPropagation()
    previewResizeStateRef.current = {
      columnKey,
      startX: event.clientX,
      startWidth: getPreviewColumnWidth(columnKey, fallbackWidth),
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  const startManualTableColumnResize = (event, columnKey, fallbackWidth) => {
    event.preventDefault()
    event.stopPropagation()
    manualTableResizeStateRef.current = {
      columnKey,
      startX: event.clientX,
      startWidth: getManualTableColumnWidth(columnKey, fallbackWidth),
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  const renderColumnResizeHandle = (onMouseDown) => {
    return (
      <span
        className="absolute -right-[6px] top-0 z-40 h-full w-3 cursor-col-resize select-none touch-none"
        onMouseDown={onMouseDown}
        aria-hidden="true"
      >
        <span className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-canvas-300 transition group-hover:bg-brand-400" />
      </span>
    )
  }

  const renderPreviewTable = (tableClassName = 'min-w-[1760px] border-collapse') => (
    <div className="overflow-hidden rounded-[20px] border border-canvas-200">
      <div className="overflow-auto">
        <table className={tableClassName}>
          <thead>
            <tr className="bg-canvas-50">
              <th
                className="group sticky left-0 z-30 border-b border-r border-canvas-200 bg-canvas-50 px-4 py-4 text-left text-[14px] font-semibold text-ink-500"
                style={{
                  minWidth: `${getPreviewColumnWidth('srNo', PREVIEW_FIXED_COLUMN_DEFAULTS.srNo)}px`,
                  width: `${getPreviewColumnWidth('srNo', PREVIEW_FIXED_COLUMN_DEFAULTS.srNo)}px`,
                }}
              >
                <span className="pr-3">Sr. No</span>
                {renderColumnResizeHandle((event) => startPreviewColumnResize(event, 'srNo', PREVIEW_FIXED_COLUMN_DEFAULTS.srNo))}
              </th>
              {visibleFixedPreviewColumns.map((column) => {
                const width = getPreviewColumnWidth(column.key, column.width)
                return (
                  <th
                    key={column.key}
                    className={`group sticky relative z-30 border-b border-r border-canvas-200 bg-canvas-50 px-4 py-4 text-[14px] font-semibold text-ink-500 ${column.headerClassName}`}
                    style={{ left: `${getStickyLeft(column.key)}px`, minWidth: `${width}px`, width: `${width}px` }}
                  >
                    <span className="pr-3">{column.label}</span>
                    {renderColumnResizeHandle((event) => startPreviewColumnResize(event, column.key, column.width))}
                  </th>
                )
              })}
              {visibleVendorMetricColumns.map((column) => {
                const width = getPreviewColumnWidth(column.key, PREVIEW_VENDOR_COLUMN_DEFAULT_WIDTH)
                return (
                  <th
                    key={column.key}
                    className="group relative border-b border-r border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500"
                    style={{ minWidth: `${width}px`, width: `${width}px` }}
                  >
                    <span className="pr-3">{column.label}</span>
                    {renderColumnResizeHandle((event) => startPreviewColumnResize(event, column.key, PREVIEW_VENDOR_COLUMN_DEFAULT_WIDTH))}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {activeComparison.matchedItems.map((entry) => (
              <tr key={`${entry.itemNo}-${entry.srNo}`}>
                <td
                  className="sticky left-0 z-20 border-b border-r border-canvas-200 bg-white px-4 py-5 text-[15px] text-ink-950"
                  style={{
                    minWidth: `${getPreviewColumnWidth('srNo', PREVIEW_FIXED_COLUMN_DEFAULTS.srNo)}px`,
                    width: `${getPreviewColumnWidth('srNo', PREVIEW_FIXED_COLUMN_DEFAULTS.srNo)}px`,
                  }}
                >
                  {entry.srNo}
                </td>
                {visibleFixedPreviewColumns.map((column) => {
                  const width = getPreviewColumnWidth(column.key, column.width)
                  return (
                    <td
                      key={`${entry.itemNo}-${column.key}`}
                      className={`sticky z-20 border-b border-r border-canvas-200 bg-white px-4 py-5 ${column.cellClassName}`}
                      style={{ left: `${getStickyLeft(column.key)}px`, minWidth: `${width}px`, width: `${width}px` }}
                    >
                      {column.getValue(entry)}
                    </td>
                  )
                })}
                {visibleVendorMetricColumns.map((column) => {
                  const vendorData = entry.vendorData.find((item) => item.vendorIndex === column.vendorIndex)
                  const width = getPreviewColumnWidth(column.key, PREVIEW_VENDOR_COLUMN_DEFAULT_WIDTH)
                  let content = '-'
                  if (column.metric === 'rate') content = vendorData?.rate != null ? asCurrency(vendorData.rate) : '-'
                  if (column.metric === 'discount') content = formatPercentAmountCell(vendorData?.discountPercentage, vendorData?.discountAmount)
                  if (column.metric === 'sgst') content = formatPercentAmountCell(vendorData?.sgstPercentage, vendorData?.sgstAmount)
                  if (column.metric === 'cgst') content = formatPercentAmountCell(vendorData?.cgstPercentage, vendorData?.cgstAmount)
                  if (column.metric === 'amount') content = vendorData?.amount != null ? asCurrency(vendorData.amount) : '-'
                  return (
                    <td
                      key={`${entry.itemNo}-${column.key}`}
                      className="border-b border-r border-canvas-200 px-5 py-5 text-[15px] text-ink-950"
                      style={{ minWidth: `${width}px`, width: `${width}px` }}
                    >
                      {content}
                    </td>
                  )
                })}
              </tr>
            ))}

            {summaryRows.map((row) => (
              <tr key={row.label}>
                <td
                  colSpan={1 + visibleFixedPreviewColumns.length}
                  className="sticky left-0 z-20 border-b border-r border-canvas-200 bg-white px-4 py-5 text-[15px] font-semibold text-ink-950"
                  style={{
                    minWidth: `${totalStickyPreviewWidth}px`,
                    width: `${totalStickyPreviewWidth}px`,
                  }}
                >
                  {row.label}
                </td>
                {visibleVendorMetricColumns.map((column) => {
                  const summaryValue = row.values.find((entry) => entry.vendorIndex === column.vendorIndex)
                  const width = getPreviewColumnWidth(column.key, PREVIEW_VENDOR_COLUMN_DEFAULT_WIDTH)
                  const emphasizeTotal = row.type === 'computed-rate' || row.type === 'computed-amount'
                  const rateText = row.type === 'computed-rate'
                    ? (summaryValue?.rate != null ? asCurrency(summaryValue.rate) : '-')
                    : row.label === 'Discount' || row.label === 'GST'
                      ? (summaryValue?.rate != null ? asCurrency(summaryValue.rate * 100) : '-')
                      : '-'
                  const discountText = row.label === 'Discount' ? formatPercentAmountCell((summaryValue?.rate || 0) * 100, summaryValue?.amount) : '-'
                  const gstText = row.label === 'GST' ? formatPercentAmountCell((summaryValue?.rate || 0) * 100, summaryValue?.amount) : '-'
                  const amountText = row.type === 'computed-amount' || row.type === 'parsed-subtotal' || row.type === 'parsed-total-value'
                    ? (summaryValue?.amount != null ? asCurrency(summaryValue.amount) : '-')
                    : summaryValue?.amount != null ? asCurrency(summaryValue.amount) : '-'
                  let content = '-'
                  if (column.metric === 'rate') content = rateText
                  if (column.metric === 'discount') content = discountText
                  if (column.metric === 'sgst' || column.metric === 'cgst') content = gstText
                  if (column.metric === 'amount') content = amountText
                  return (
                    <td
                      key={`${row.label}-${column.key}`}
                      className={`border-b border-r border-canvas-200 px-5 py-5 text-[15px] text-ink-950 ${emphasizeTotal ? 'font-semibold' : ''}`}
                      style={{ minWidth: `${width}px`, width: `${width}px` }}
                    >
                      {content}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )

  const renderManualComparisonTable = () => (
    <div className="overflow-hidden rounded-[20px] border border-canvas-200">
      <div className="overflow-auto">
        <table className="min-w-[1680px] border-collapse">
          <thead>
            <tr className="bg-canvas-50">
              {manualTableColumns.map((column) => {
                const width = getManualTableColumnWidth(column.key, column.width)
                return (
                  <th
                    key={column.key}
                    className={`group relative border-b border-r border-canvas-200 px-4 py-3 text-[13px] font-semibold text-ink-500 ${column.headerClassName}`}
                    style={{ minWidth: `${width}px`, width: `${width}px` }}
                  >
                    <span className="pr-3">{column.label}</span>
                    {renderColumnResizeHandle((event) => startManualTableColumnResize(event, column.key, column.width))}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {!manualComparison.prId && !manualPrItemsLoading ? (
              <tr>
                <td colSpan={13} className="border-b border-canvas-200 px-4 py-10 text-center text-sm text-ink-500">
                  Select a PR to load its items.
                </td>
              </tr>
            ) : manualPrItemsLoading ? (
              <tr>
                <td colSpan={13} className="border-b border-canvas-200 px-4 py-10 text-center text-sm text-ink-500">
                  Loading PR items...
                </td>
              </tr>
            ) : manualComparison.items.length === 0 ? (
              <tr>
                <td colSpan={13} className="border-b border-canvas-200 px-4 py-10 text-center text-sm text-ink-500">
                  No PR items found.
                </td>
              </tr>
            ) : (
              manualComparison.items.map((row) => (
                <tr key={row.id}>
                  <td className="border-b border-r border-canvas-200 px-4 py-3 text-[14px] font-medium text-ink-950" style={{ width: `${getManualTableColumnWidth('itemNo', MANUAL_TABLE_COLUMN_DEFAULTS.itemNo)}px`, minWidth: `${getManualTableColumnWidth('itemNo', MANUAL_TABLE_COLUMN_DEFAULTS.itemNo)}px` }}>{row.itemNo || '—'}</td>
                  <td className="border-b border-r border-canvas-200 px-4 py-3 text-[14px] text-ink-800" style={{ width: `${getManualTableColumnWidth('description', MANUAL_TABLE_COLUMN_DEFAULTS.description)}px`, minWidth: `${getManualTableColumnWidth('description', MANUAL_TABLE_COLUMN_DEFAULTS.description)}px` }}>{row.description || '—'}</td>
                  <td className="border-b border-r border-canvas-200 px-4 py-3 text-[14px] text-ink-800" style={{ width: `${getManualTableColumnWidth('specification', 260)}px`, minWidth: `${getManualTableColumnWidth('specification', 260)}px` }}>{row.specification || '—'}</td>
                  <td className="border-b border-r border-canvas-200 px-4 py-3 text-[14px] text-ink-800" style={{ width: `${getManualTableColumnWidth('brandName', 170)}px`, minWidth: `${getManualTableColumnWidth('brandName', 170)}px` }}>{row.brandName || '—'}</td>
                  <td className="border-b border-r border-canvas-200 px-4 py-3" style={{ width: `${getManualTableColumnWidth('quantity', MANUAL_TABLE_COLUMN_DEFAULTS.quantity)}px`, minWidth: `${getManualTableColumnWidth('quantity', MANUAL_TABLE_COLUMN_DEFAULTS.quantity)}px` }}>
                    <input className={`input text-right ${getQuantityMismatchMessage(row, prLimitsById[String(manualComparison.prId)]) ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-100' : ''}`} value={row.quantity} onChange={(event) => handleManualItemChange(row.id, 'quantity', event.target.value)} />
                    {getQuantityMismatchMessage(row, prLimitsById[String(manualComparison.prId)]) ? <p className="mt-1 text-left text-[11px] font-medium text-rose-600">{getQuantityMismatchMessage(row, prLimitsById[String(manualComparison.prId)])}</p> : null}
                  </td>
                  <td className="border-b border-r border-canvas-200 px-4 py-3" style={{ width: `${getManualTableColumnWidth('rate', MANUAL_TABLE_COLUMN_DEFAULTS.rate)}px`, minWidth: `${getManualTableColumnWidth('rate', MANUAL_TABLE_COLUMN_DEFAULTS.rate)}px` }}>
                    <input className="input text-right" value={row.rate} onChange={(event) => handleManualItemChange(row.id, 'rate', event.target.value)} />
                  </td>
                  <td className="border-b border-r border-canvas-200 px-4 py-3" style={{ width: `${getManualTableColumnWidth('discountPercentage', MANUAL_TABLE_COLUMN_DEFAULTS.discountPercentage)}px`, minWidth: `${getManualTableColumnWidth('discountPercentage', MANUAL_TABLE_COLUMN_DEFAULTS.discountPercentage)}px` }}>
                    <input className="input text-right" value={row.discountPercentage} onChange={(event) => handleManualItemChange(row.id, 'discountPercentage', event.target.value)} />
                  </td>
                  <td className="border-b border-r border-canvas-200 px-4 py-3" style={{ width: `${getManualTableColumnWidth('discountAmount', MANUAL_TABLE_COLUMN_DEFAULTS.discountAmount)}px`, minWidth: `${getManualTableColumnWidth('discountAmount', MANUAL_TABLE_COLUMN_DEFAULTS.discountAmount)}px` }}>
                    <input className="input text-right" value={row.discountAmount} onChange={(event) => handleManualItemChange(row.id, 'discountAmount', event.target.value)} />
                  </td>
                  <td className="border-b border-r border-canvas-200 px-4 py-3" style={{ width: `${getManualTableColumnWidth('sgstPercentage', MANUAL_TABLE_COLUMN_DEFAULTS.sgstPercentage)}px`, minWidth: `${getManualTableColumnWidth('sgstPercentage', MANUAL_TABLE_COLUMN_DEFAULTS.sgstPercentage)}px` }}>
                    <input className="input text-right" value={row.sgstPercentage} onChange={(event) => handleManualItemChange(row.id, 'sgstPercentage', event.target.value)} />
                  </td>
                  <td className="border-b border-r border-canvas-200 px-4 py-3 text-right text-[14px] text-ink-900" style={{ width: `${getManualTableColumnWidth('sgstAmount', MANUAL_TABLE_COLUMN_DEFAULTS.sgstAmount)}px`, minWidth: `${getManualTableColumnWidth('sgstAmount', MANUAL_TABLE_COLUMN_DEFAULTS.sgstAmount)}px` }}>{asCurrency(row.sgstAmount)}</td>
                  <td className="border-b border-r border-canvas-200 px-4 py-3" style={{ width: `${getManualTableColumnWidth('cgstPercentage', MANUAL_TABLE_COLUMN_DEFAULTS.cgstPercentage)}px`, minWidth: `${getManualTableColumnWidth('cgstPercentage', MANUAL_TABLE_COLUMN_DEFAULTS.cgstPercentage)}px` }}>
                    <input className="input text-right" value={row.cgstPercentage} onChange={(event) => handleManualItemChange(row.id, 'cgstPercentage', event.target.value)} />
                  </td>
                  <td className="border-b border-r border-canvas-200 px-4 py-3 text-right text-[14px] text-ink-900" style={{ width: `${getManualTableColumnWidth('cgstAmount', MANUAL_TABLE_COLUMN_DEFAULTS.cgstAmount)}px`, minWidth: `${getManualTableColumnWidth('cgstAmount', MANUAL_TABLE_COLUMN_DEFAULTS.cgstAmount)}px` }}>{asCurrency(row.cgstAmount)}</td>
                  <td className="border-b border-r border-canvas-200 px-4 py-3 text-right text-[14px] font-semibold text-ink-950" style={{ width: `${getManualTableColumnWidth('totalAmount', MANUAL_TABLE_COLUMN_DEFAULTS.totalAmount)}px`, minWidth: `${getManualTableColumnWidth('totalAmount', MANUAL_TABLE_COLUMN_DEFAULTS.totalAmount)}px` }}>{asCurrency(row.totalAmount)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: projectName, to: `/projects/${id}` },
          { label: 'Vendor Comparison', to: `/projects/${id}/vendor-comparison` },
          { label: isEditMode ? 'Edit' : 'New' },
        ]}
        title="Vendor Comparison"
        description={isEditMode ? 'Update vendors, rates, and taxes for this vendor comparison.' : 'Select a PR, tick the items you want, then either upload Excel or create a vendor comparison manually.'}
        actions={
          <button type="button" onClick={() => navigate(`/projects/${id}/vendor-comparison`)} className="btn-secondary">
            Back
          </button>
        }
      />

      {pageError ? (
        <div className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{pageError}</div>
      ) : null}

      {isEditMode ? (
        <section className="card p-7">
          <div className="flex flex-col gap-4 border-b border-canvas-200 pb-6 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-[20px] font-bold text-ink-950">Edit Vendors</h2>
              <p className="mt-1 text-[14px] text-ink-500">Update rate, discount, SGST, and CGST for each vendor. Item details stay fixed.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <span className="inline-flex items-center rounded-full border border-canvas-200 bg-white px-4 py-2 text-sm font-semibold text-ink-800">
                PR No: {selectedPrId || '-'}
              </span>
              <span className="inline-flex items-center rounded-full border border-canvas-200 bg-white px-4 py-2 text-sm font-semibold text-ink-800">
                Vendors: {manualVendorEntries.length}
              </span>
            </div>
          </div>

          {!manualVendorEntries.length && parseLoading ? (
            <div className="py-10 text-sm text-ink-500">Loading vendor comparison...</div>
          ) : !manualVendorEntries.length ? (
            <div className="py-10 text-sm text-ink-500">No vendor data found for this comparison.</div>
          ) : (
            <div className="mt-6 space-y-6">
              {manualVendorEntries.map((entry) => (
                <div key={entry.vendorId} className="overflow-hidden rounded-[20px] border border-canvas-200">
                  <div className="flex flex-col gap-3 border-b border-canvas-200 bg-canvas-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h3 className="text-[18px] font-semibold text-ink-950">{entry.vendorName || 'Vendor'}</h3>
                      <p className="mt-1 text-sm text-ink-500">{entry.items.length} item(s)</p>
                    </div>
                  </div>
                  <div className="overflow-auto">
                    <table className="min-w-[1280px] border-collapse">
                      <thead>
                        <tr className="bg-white">
                          <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Item No</th>
                          <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Description</th>
                          <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Specification</th>
                          <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Brand Name</th>
                          <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Qty</th>
                          <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Rate</th>
                          <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Discount %</th>
                          <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Discount Amt</th>
                          <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">SGST %</th>
                          <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">SGST Amt</th>
                          <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">CGST %</th>
                          <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">CGST Amt</th>
                          <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Total Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {entry.items.map((row) => (
                          <tr key={`${entry.vendorId}-${row.id}`}>
                            <td className="border-b border-canvas-200 px-4 py-4 text-[14px] font-semibold text-ink-950">{row.itemNo || '-'}</td>
                            <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{row.description || '-'}</td>
                            <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{row.specification || '-'}</td>
                            <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{row.brandName || '-'}</td>
                            <td className="border-b border-canvas-200 px-4 py-4">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.quantity}
                                onChange={(event) => handleVendorEntryItemChange(entry.vendorId, row.id, 'quantity', event.target.value)}
                                className="input h-[42px] min-w-[96px] text-right"
                              />
                            </td>
                            <td className="border-b border-canvas-200 px-4 py-4">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.rate}
                                onChange={(event) => handleVendorEntryItemChange(entry.vendorId, row.id, 'rate', event.target.value)}
                                className="input h-[42px] min-w-[110px] text-right"
                              />
                            </td>
                            <td className="border-b border-canvas-200 px-4 py-4">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.discountPercentage}
                                onChange={(event) => handleVendorEntryItemChange(entry.vendorId, row.id, 'discountPercentage', event.target.value)}
                                className="input h-[42px] min-w-[110px] text-right"
                              />
                            </td>
                            <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{asCurrency(row.discountAmount)}</td>
                            <td className="border-b border-canvas-200 px-4 py-4">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.sgstPercentage}
                                onChange={(event) => handleVendorEntryItemChange(entry.vendorId, row.id, 'sgstPercentage', event.target.value)}
                                className="input h-[42px] min-w-[100px] text-right"
                              />
                            </td>
                            <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{asCurrency(row.sgstAmount)}</td>
                            <td className="border-b border-canvas-200 px-4 py-4">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.cgstPercentage}
                                onChange={(event) => handleVendorEntryItemChange(entry.vendorId, row.id, 'cgstPercentage', event.target.value)}
                                className="input h-[42px] min-w-[100px] text-right"
                              />
                            </td>
                            <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{asCurrency(row.cgstAmount)}</td>
                            <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] font-semibold text-ink-950">{asCurrency(row.totalAmount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}

              <div className="flex flex-wrap justify-end gap-3">
                <button type="button" onClick={() => navigate(`/projects/${id}/vendor-comparison`)} className="btn-secondary">
                  Cancel
                </button>
                <button type="button" className="btn-primary" disabled={!manualVendorEntries.length || saveApprovalLoading} onClick={handleSaveApproval}>
                  {saveApprovalLoading ? 'Updating Comparison...' : 'Update Comparison'}
                </button>
              </div>
            </div>
          )}
        </section>
      ) : (
      <>
      <section className="card p-7">
        <h2 className="text-[18px] font-bold text-ink-950">Step 1: Purchase Request</h2>
        <p className="mt-1 text-[14px] text-ink-500">Pick a PR first, then choose the items you want to compare.</p>
        <div className="mt-8">
          <label className="label">PR</label>
          <div className="relative">
            <select value={selectedPrId} onChange={(event) => handlePrChange(event.target.value)} className="input h-[56px] appearance-none pr-12 text-[16px]" disabled={prLoading}>
              <option value="">{prLoading ? 'Loading PRs...' : 'Select a PR'}</option>
              {prOptions.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
            <ChevronDown size={18} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-ink-400" />
          </div>
        </div>
      </section>

      <section className="card mt-7 p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-[18px] font-bold text-ink-950">PR Items</h2>
            <p className="mt-1 text-[14px] text-ink-500">Tick the items you want to carry into this vendor comparison.</p>
          </div>
          <span className="inline-flex h-fit items-center rounded-full border border-canvas-200 bg-white px-4 py-1.5 text-sm font-semibold text-ink-800">{confirmedCount} selected</span>
        </div>

        <div className="mt-5 overflow-hidden rounded-[20px] border border-canvas-200">
          <div className="overflow-auto">
            <table className="min-w-[980px] border-collapse">
              <thead>
                <tr className="bg-canvas-50">
                  <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Pick</th>
                  <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Item No</th>
                  <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Item</th>
                  <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Specification</th>
                  <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Brand Name</th>
                  <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Unit</th>
                  <th className="border-b border-canvas-200 px-5 py-4 text-right text-[14px] font-semibold text-ink-500">Qty</th>
                </tr>
              </thead>
              <tbody>
                {!selectedPrId && !prItemsLoading ? (
                  <tr><td colSpan={7} className="px-5 py-10 text-center text-sm text-ink-500">Select a PR to load items.</td></tr>
                ) : prItemsLoading ? (
                  <tr><td colSpan={7} className="px-5 py-10 text-center text-sm text-ink-500">Loading PR items...</td></tr>
                ) : items.length === 0 ? (
                  <tr><td colSpan={7} className="px-5 py-10 text-center text-sm text-ink-500">No PR items found.</td></tr>
                ) : (
                  items.map((item) => (
                    <tr key={item.id}>
                      <td className="border-b border-canvas-200 px-5 py-5">
                        <button type="button" onClick={() => toggleItem(item.id)} className={`flex h-5 w-5 items-center justify-center rounded-full border transition ${selectedItems[item.id] ? 'border-brand-500 bg-brand-500 text-white' : 'border-canvas-300 bg-white text-transparent hover:border-brand-400'}`}>
                          <Check size={13} strokeWidth={3} />
                        </button>
                      </td>
                      <td className="border-b border-canvas-200 px-5 py-5 text-[16px] font-medium text-ink-950">{item.itemNo}</td>
                      <td className="border-b border-canvas-200 px-5 py-5 text-[16px] leading-8 text-ink-800">{item.item}</td>
                      <td className="border-b border-canvas-200 px-5 py-5 text-[16px] leading-8 text-ink-800">{item.specification}</td>
                      <td className="border-b border-canvas-200 px-5 py-5 text-[16px] text-ink-800">{item.brandName}</td>
                      <td className="border-b border-canvas-200 px-5 py-5 text-[16px] text-ink-800">{item.unit}</td>
                      <td className="border-b border-canvas-200 px-5 py-5 text-right text-[16px] font-medium text-ink-950">
                        {item.qty}
                        {item.remainingQty != null && item.remainingQty !== item.qty ? (
                          <p className="mt-1 text-[11px] font-medium text-amber-600">Left to compare: {formatQuantity(item.remainingQty)}</p>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-5 flex justify-end">
          <button type="button" onClick={handleConfirmItems} disabled={!items.length || confirmedCount === 0} className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60">
            Confirm Items
          </button>
        </div>
      </section>

      <section className="card mt-7 p-7">
        <h2 className="text-[18px] font-bold text-ink-950">Step 2: Upload Vendor Comparison</h2>
        <p className="mt-1 text-[14px] text-ink-500">Choose whether to upload Excel or create the vendor comparison manually. Upload stays locked until you confirm the PR items above.</p>

        <div className="mt-8 flex flex-wrap items-center gap-4">
          <input ref={fileInputRef} type="file" accept=".xls,.xlsx,.csv" className="hidden" onChange={handleChooseFile} disabled={!itemsConfirmed || parseLoading} />
          <button type="button" onClick={() => fileInputRef.current?.click()} disabled={!itemsConfirmed || parseLoading} className="btn-secondary disabled:cursor-not-allowed disabled:opacity-60">
            <Upload size={15} />
            {parseLoading ? 'Parsing...' : 'Upload Excel'}
          </button>
          <button type="button" onClick={openManualCreateModal} className="btn-primary">
            <Plus size={15} />
            Create Vendor
          </button>
          <button type="button" onClick={clearParsedState} disabled={!selectedFile} className="text-sm font-medium text-ink-500 transition hover:text-ink-800 disabled:cursor-not-allowed disabled:opacity-50">
            Remove
          </button>
        </div>

        <p className="mt-4 text-sm text-ink-500">
          Accepted: PDF / Excel / CSV.{selectedFile ? ` Selected: ${selectedFile.name}` : ''}
        </p>
      </section>

      {activeComparison ? (
        <section className="card mt-7 p-7">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-[18px] font-bold text-ink-950">Preview</h2>
              <p className="mt-1 text-[14px] text-ink-500">
                Vendors: {previewVendors.length} | Items: {activeComparison.matchedItems.length} | PR Items: {confirmedItems.length || activeComparison.matchedItems.length} | Totals: {parsedComparison ? 'parsed vendor summary' : 'manual vendor draft'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowFullscreenPreview(true)}
              className="btn-secondary"
            >
              <Maximize2 size={15} />
              Preview in Full Screen
            </button>
          </div>

          <div className="mt-6 rounded-[20px] border border-canvas-200 bg-canvas-50/40 p-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-[16px] font-semibold text-ink-950">Columns</h3>
                <p className="mt-1 text-sm text-ink-500">Show or hide columns here. Resize widths directly from the table header by dragging the column edge.</p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              {fixedPreviewColumns.map((column) => {
                const visible = previewColumnVisibility[column.key] !== false
                return (
                  <button
                    key={column.key}
                    type="button"
                    onClick={() => togglePreviewColumn(column.key)}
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
              {vendorMetricColumns.map((column) => {
                const visible = previewColumnVisibility[column.key] !== false
                return (
                  <button
                    key={column.key}
                    type="button"
                    onClick={() => togglePreviewColumn(column.key)}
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

          <div className="mt-6">
            {renderPreviewTable()}
          </div>

          <div className="mt-6 rounded-[20px] border border-canvas-200 p-5">
            <h3 className="text-[18px] font-semibold text-ink-950">Step 3: Review Vendors</h3>
            <p className="mt-2 text-[14px] text-ink-500">All vendors shown here will be saved together to the backend in one vendor comparison record.</p>
            <div className="mt-5 flex flex-wrap gap-3">
              {previewVendors.map((vendor) => (
                <button
                  key={vendor.vendorIndex}
                  type="button"
                  onClick={() => setSelectedVendorName(vendor.displayName)}
                  className={`rounded-2xl border px-4 py-2 text-[15px] font-medium transition ${
                    selectedVendorName === vendor.displayName
                      ? 'border-brand-500 bg-brand-50 text-brand-700'
                      : 'border-canvas-200 bg-white text-ink-800 hover:bg-canvas-50'
                  }`}
                >
                  {vendor.displayName}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                if (parsedComparison) {
                  clearParsedState()
                } else {
                  clearManualDraftState()
                }
              }}
              className="btn-secondary"
            >
              Clear
            </button>
            <button type="button" className="btn-primary" disabled={!previewVendors.length || saveApprovalLoading} onClick={handleSaveApproval}>
              {saveApprovalLoading ? `${isEditMode ? 'Updating' : 'Saving'} Comparison...` : `${isEditMode ? 'Update' : 'Save'} Comparison`}
            </button>
            {selectedFile ? <button type="button" className="btn-primary" onClick={() => selectedFile && window.open(URL.createObjectURL(selectedFile), '_blank')}>Download Excel</button> : null}
          </div>
        </section>
      ) : null}
      </>
      )}

      {notice ? (
        <div className="fixed bottom-6 right-6 z-40 w-[calc(100vw-48px)] max-w-[320px] rounded-[20px] border border-canvas-200 bg-white px-5 py-4 shadow-popover">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[18px] font-bold text-ink-950">{notice.startsWith('PR loaded') ? 'PR loaded' : notice.startsWith('Parsed') ? 'Preview' : 'Items confirmed'}</p>
              <p className="mt-1 text-[15px] text-ink-600">{notice}</p>
            </div>
            <button
              type="button"
              onClick={() => setNotice('')}
              className="rounded-full p-1 text-ink-400 transition hover:bg-canvas-100 hover:text-ink-700"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      ) : null}

      <Modal
        open={missingVendorsQueue.length > 0 || manualVendorModalOpen}
        onClose={() => {
          if (missingVendorSaving) return
          if (manualVendorModalOpen) {
            setManualVendorModalOpen(false)
            return
          }
          advanceMissingVendorQueue(missingVendorsQueue.slice(1))
        }}
        title="Create Vendor"
        description={manualVendorModalOpen ? 'Add a new vendor and continue with manual vendor comparison.' : 'Vendor from Excel was not found. Create it before continuing.'}
        width="max-w-2xl"
      >
        <div className="space-y-5">
          <div>
            <label className="label">Vendor Name *</label>
            <input autoFocus className="input" value={missingVendorForm.vendorName} onChange={(event) => setMissingVendorForm((current) => ({ ...current, vendorName: event.target.value }))} />
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label className="label">Status</label>
              <select className="input" value={missingVendorForm.status} onChange={(event) => setMissingVendorForm((current) => ({ ...current, status: event.target.value }))}>
                <option value="active">Active</option>
                <option value="blocked">Blocked</option>
              </select>
            </div>
            <div>
              <label className="label">Company Name</label>
              <input className="input" value={missingVendorForm.companyName} onChange={(event) => setMissingVendorForm((current) => ({ ...current, companyName: event.target.value }))} />
            </div>
            <div>
              <label className="label">Email</label>
              <input type="email" className="input" value={missingVendorForm.email} onChange={(event) => setMissingVendorForm((current) => ({ ...current, email: event.target.value }))} />
            </div>
            <div>
              <label className="label">Mobile Number</label>
              <input className="input" value={missingVendorForm.mobileNumber} onChange={(event) => setMissingVendorForm((current) => ({ ...current, mobileNumber: event.target.value }))} />
            </div>
            <div>
              <label className="label">Location</label>
              <input className="input" value={missingVendorForm.location} onChange={(event) => setMissingVendorForm((current) => ({ ...current, location: event.target.value }))} />
            </div>
          </div>
          <div>
            <label className="label">Payment Terms / Notes</label>
            <textarea
              className="input min-h-[120px] resize-none py-3"
              value={missingVendorForm.paymentTerms}
              onChange={(event) => setMissingVendorForm((current) => ({ ...current, paymentTerms: event.target.value }))}
            />
          </div>
          <div className="flex flex-wrap justify-end gap-3 pt-4">
            {manualVendorModalOpen ? (
              <button type="button" className="btn-secondary" onClick={() => setManualVendorModalOpen(false)} disabled={missingVendorSaving}>Cancel</button>
            ) : (
              <button type="button" className="btn-secondary" onClick={() => advanceMissingVendorQueue(missingVendorsQueue.slice(1))} disabled={missingVendorSaving}>Skip</button>
            )}
            <button type="button" className="btn-primary" onClick={handleCreateMissingVendor} disabled={missingVendorSaving}>
              {missingVendorSaving ? 'Creating Vendor...' : 'Create Vendor'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={showFullscreenPreview}
        onClose={() => setShowFullscreenPreview(false)}
        title="Preview"
        description={`Vendors: ${previewVendors.length} | Items: ${activeComparison?.matchedItems.length || 0}`}
        width="max-w-[96vw]"
        bodyClassName="max-h-[88vh]"
      >
        {activeComparison ? renderPreviewTable('min-w-full border-collapse') : null}
      </Modal>

      <Modal
        open={showManualCreateModal}
        onClose={() => {
          if (!manualSaveLoading && !manualPrItemsLoading) {
            setShowManualCreateModal(false)
          }
        }}
        title="Create Vendor Comparison"
        description="Select a PR, choose a vendor, update rates and tax values, then save the vendor comparison."
        width="max-w-[1400px]"
        headerActions={(
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setCreateVendorModalContext('manual')
              setMissingVendorForm({
                vendorName: '',
                companyName: '',
                email: '',
                mobileNumber: '',
                location: '',
                paymentTerms: '',
                status: 'active',
              })
              setManualVendorModalOpen(true)
            }}
          >
            <Plus size={15} />
            Add Vendor
          </button>
        )}
      >
        <div className="space-y-5">
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label className="label">PR</label>
              <select className="input" value={manualComparison.prId} onChange={(event) => handleManualPrChange(event.target.value)}>
                <option value="">{prLoading ? 'Loading PRs...' : 'Select a PR'}</option>
                {prOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Vendor</label>
              <select
                className="input"
                value={manualComparison.vendorId}
                onChange={(event) => {
                  const nextVendorId = event.target.value
                  const selectedVendor = vendors.find((vendor) => String(vendor.id) === String(nextVendorId))
                  setManualComparison((current) => ({
                    ...current,
                    vendorId: nextVendorId,
                    paymentTerms: selectedVendor?.paymentTerms || '',
                  }))
                }}
              >
                <option value="">{vendorsLoading ? 'Loading vendors...' : 'Select a vendor'}</option>
                {vendors.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="label">Payment Terms / Notes</label>
            <textarea
              className="input min-h-[110px] resize-none py-3"
              value={manualComparison.paymentTerms}
              onChange={(event) => setManualComparison((current) => ({ ...current, paymentTerms: event.target.value }))}
              placeholder="Enter payment terms for this vendor"
            />
          </div>

          {renderManualComparisonTable()}

          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" className="btn-secondary" onClick={() => setShowManualCreateModal(false)} disabled={manualSaveLoading}>
              Cancel
            </button>
            <button type="button" className="btn-primary" onClick={handleSaveManualComparison} disabled={manualSaveLoading || manualPrItemsLoading}>
              {manualSaveLoading ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}

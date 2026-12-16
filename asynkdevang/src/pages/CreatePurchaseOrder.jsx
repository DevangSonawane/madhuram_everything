import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { CalendarDays, Save } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import { localDateKey } from '../lib/dates'

const API_BASE_URL = 'https://api.madhuram.enterprises'

function getCurrentDateInputValue() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function toDateInputValue(value) {
  if (!value) return getCurrentDateInputValue()
  return localDateKey(value) || String(value).slice(0, 10) || getCurrentDateInputValue()
}

function asText(value, fallback = '') {
  if (value == null) return fallback
  const text = String(value).trim()
  return text || fallback
}

function parseNumber(value, fallback = 0) {
  const parsed = Number(String(value ?? '').replace(/,/g, '').trim())
  return Number.isFinite(parsed) ? parsed : fallback
}

function formatMoneyInput(value) {
  if (value == null || value === '') return ''
  const number = parseNumber(value, NaN)
  if (Number.isNaN(number)) return String(value)
  return String(Number(number.toFixed(2)))
}

function normalizeSampleOption(sample, index) {
  const sampleId = sample?.sample_id || sample?.id || `sample-${index + 1}`
  return {
    id: String(sampleId),
    label: String(sampleId),
    raw: sample,
  }
}

function normalizeVendorComparisonOption(entry, index) {
  const approvedVendor =
    entry?.approved_vendor_details?.vendor_name ||
    entry?.approved_vendor_details?.name ||
    entry?.approved_vendor_name ||
    entry?.vendor_name ||
    `Vendor ${index + 1}`

  return {
    id: String(entry?.id || entry?.comparison_id || `comparison-${index + 1}`),
    label: `${entry?.id || entry?.comparison_id || index + 1} - ${approvedVendor}`,
    vendorName: approvedVendor,
    projectId: String(entry?.project_id || entry?.projectId || ''),
    prId: String(entry?.pr_id || entry?.purchase_request_id || entry?.request_id || ''),
    raw: entry,
  }
}

function normalizePoItems(pricelist, vendorName) {
  return (Array.isArray(pricelist) ? pricelist : []).map((item, index) => {
    const qty = parseNumber(item?.total_qty ?? item?.quantity ?? item?.qty, 0)
    const comparisonRateValue = item?.rate ?? item?.Rate ?? item?.unit_price ?? item?.price
    const comparisonRate = parseNumber(comparisonRateValue, NaN)
    const rate = parseNumber(comparisonRateValue, 0)
    const amount = parseNumber(item?.amount, qty * rate)
    const discountPercentage = parseNumber(item?.discount ?? item?.discount_percentage ?? item?.discountPercent, 0)
    const discountAmount = parseNumber(item?.discount_amount ?? item?.discountAmount, (qty * rate * discountPercentage) / 100)
    const taxableAmount = Math.max(0, qty * rate - discountAmount)
    const sgstPercentage = parseNumber(item?.sgst ?? item?.sgst_percentage ?? item?.sgstPercent, 0)
    const sgstAmount = parseNumber(item?.sgst_amount ?? item?.sgstAmount, (taxableAmount * sgstPercentage) / 100)
    const cgstPercentage = parseNumber(item?.cgst ?? item?.cgst_percentage ?? item?.cgstPercent, 0)
    const cgstAmount = parseNumber(item?.cgst_amount ?? item?.cgstAmount, (taxableAmount * cgstPercentage) / 100)

    return {
      id: `${item?.id || item?.item_no || item?.item_description || index}-${index}`,
      srNo: index + 1,
      itemNo: asText(item?.item_no || item?.boq_item_no || item?.item_code || '-', '-'),
      itemCode: asText(item?.item_code || item?.hsn_code || item?.hsn || '', ''),
      description: asText(item?.item_description || item?.description || '-', '-'),
      specification: asText(item?.specification || item?.specifications || item?.spec || '', ''),
      brandName: asText(item?.brand_name || item?.make || item?.brand || '', ''),
      hsnCode: asText(item?.hsn_code || item?.hsn || '', ''),
      unit: asText(item?.unit || item?.uom || item?.UOM || '', ''),
      qty: qty ? String(qty) : '',
      originalMaxQty: qty || 0,
      maxQty: qty || 0,
      rate: rate ? formatMoneyInput(rate) : '',
      vendorComparisonRate: Number.isFinite(comparisonRate) ? comparisonRate : null,
      amount: amount ? formatMoneyInput(amount) : '',
      discountPercentage,
      discountAmount,
      sgstPercentage,
      sgstAmount,
      cgstPercentage,
      cgstAmount,
      remark: asText(item?.remark || item?.remarks || '', ''),
      inventoryId: item?.inventory_id ?? item?.inventoryId ?? 0,
      issuedQty: item?.issued_qty ?? item?.issuedQty ?? item?.total_qty ?? qty ?? 0,
      boqId: item?.boq_id ?? item?.boqId ?? 0,
      boqQty: item?.boq_qty ?? item?.boqQty ?? item?.total_qty ?? qty ?? 0,
      boqItemCode: asText(item?.boq_item_code || item?.boqItemCode || item?.item_code || '', ''),
      vendorName: vendorName || asText(item?.vendor_name, ''),
    }
  })
}

function extractVendorComparisonDetail(payload, projectName) {
  const raw = payload?.vendor_comparison || payload?.data?.vendor_comparison || payload?.data || payload || {}
  const approvedVendor = raw?.approved_vendor_details || raw?.vendor_details || raw?.vendor || {}
  const vendorName =
    approvedVendor?.vendor_name ||
    approvedVendor?.name ||
    raw?.approved_vendor_name ||
    raw?.vendor_name ||
    ''
  const pricelist = Array.isArray(raw?.pricelist)
    ? raw.pricelist
    : Array.isArray(raw?.price_list)
      ? raw.price_list
      : Array.isArray(raw?.items)
        ? raw.items
        : []
  const vendorlist = Array.isArray(raw?.vendorlist)
    ? raw.vendorlist
    : Array.isArray(raw?.vendor_list)
      ? raw.vendor_list
      : []
  const approvedVendorItemPaymentTerms =
    vendorlist.find((vendor) => String(vendor?.vendor_id || '') === String(raw?.approved_vendor || raw?.approved_vendor_id || ''))?.pricelist?.find((item) => item?.payment_terms || item?.paymentTerms)?.payment_terms ||
    vendorlist.find((vendor) => String(vendor?.vendor_id || '') === String(raw?.approved_vendor || raw?.approved_vendor_id || ''))?.pricelist?.find((item) => item?.payment_terms || item?.paymentTerms)?.paymentTerms ||
    vendorlist.find((vendor) => (vendor?.vendor_name || '').trim() === vendorName)?.pricelist?.find((item) => item?.payment_terms || item?.paymentTerms)?.payment_terms ||
    vendorlist.find((vendor) => (vendor?.vendor_name || '').trim() === vendorName)?.pricelist?.find((item) => item?.payment_terms || item?.paymentTerms)?.paymentTerms ||
    pricelist.find((item) => item?.payment_terms || item?.paymentTerms)?.payment_terms ||
    pricelist.find((item) => item?.payment_terms || item?.paymentTerms)?.paymentTerms ||
    ''

  const subtotal = pricelist.reduce((sum, item) => sum + parseNumber(item?.amount, 0), 0)
  const discountPercent = asText(raw?.discount_percent ?? raw?.discount?.percent ?? '', '')
  const discountAmountValue = parseNumber(raw?.discount_amount ?? raw?.discount?.amount, 0)
  const afterDiscountValue =
    raw?.after_discount_amount != null ? parseNumber(raw.after_discount_amount, subtotal - discountAmountValue) : subtotal - discountAmountValue
  const cgstPercent = asText(raw?.cgst_percent ?? raw?.taxes?.cgst?.percent ?? '', '')
  const cgstAmountValue = raw?.cgst_amount != null ? parseNumber(raw.cgst_amount, 0) : 0
  const sgstPercent = asText(raw?.sgst_percent ?? raw?.taxes?.sgst?.percent ?? '', '')
  const sgstAmountValue = raw?.sgst_amount != null ? parseNumber(raw.sgst_amount, 0) : 0
  const totalAmountValue =
    raw?.total_amount != null ? parseNumber(raw.total_amount, afterDiscountValue + cgstAmountValue + sgstAmountValue) : afterDiscountValue + cgstAmountValue + sgstAmountValue

  return {
    raw,
    vendorName,
    vendorSourceId: asText(raw?.id || raw?.comparison_id || raw?.vendor_comparison_id || raw?.source_id, ''),
    vendorId: asText(
      typeof raw?.approved_vendor === 'object'
        ? raw.approved_vendor?.vendor_id || raw.approved_vendor?.id
        : raw?.approved_vendor || raw?.approved_vendor_id || raw?.vendor_id,
      ''
    ),
    prId: asText(raw?.pr_id || raw?.purchase_request_id || raw?.request_id, ''),
    indentNo: asText(raw?.pr_no || raw?.pr_number || raw?.indent_no || '', ''),
    indentDate: toDateInputValue(raw?.created_at || raw?.date || raw?.updated_at || getCurrentDateInputValue()),
    site: asText(raw?.project_name || projectName, projectName),
    siteAddress: asText(approvedVendor?.location || approvedVendor?.address || raw?.location || '', ''),
    primaryContactName: asText(approvedVendor?.contact_person || approvedVendor?.vendor_name || approvedVendor?.name || '', ''),
    primaryContactPhone: asText(approvedVendor?.mobile_number || approvedVendor?.phone || approvedVendor?.contact_number || '', ''),
    secondaryContactName: asText(approvedVendor?.vendor_email || approvedVendor?.email || '', ''),
    secondaryContactPhone: '',
    items: normalizePoItems(pricelist, vendorName),
    subtotal: formatMoneyInput(subtotal),
    discountPercent,
    discountAmount: discountAmountValue ? formatMoneyInput(discountAmountValue) : '',
    afterDiscount: afterDiscountValue ? formatMoneyInput(afterDiscountValue) : '',
    cgstPercent,
    cgstAmount: cgstAmountValue ? formatMoneyInput(cgstAmountValue) : '',
    sgstPercent,
    sgstAmount: sgstAmountValue ? formatMoneyInput(sgstAmountValue) : '',
    totalAmount: totalAmountValue ? formatMoneyInput(totalAmountValue) : '',
    delivery: asText(raw?.delivery || raw?.summary?.delivery || '', ''),
    payment: asText(raw?.payment || raw?.summary?.payment || approvedVendorItemPaymentTerms || '', ''),
    status: asText(raw?.status || 'created', 'created'),
    notes: Array.isArray(raw?.notes) ? raw.notes.join('\n') : asText(raw?.notes || '', ''),
    terms: Array.isArray(raw?.terms_and_conditions)
      ? raw.terms_and_conditions.join('\n')
      : Array.isArray(raw?.terms)
        ? raw.terms.join('\n')
        : asText(raw?.terms_and_conditions || raw?.termsAndConditions || raw?.terms || '', ''),
  }
}

function computeAmount(qty, rate) {
  const quantity = parseNumber(qty, 0)
  const price = parseNumber(rate, 0)
  if (!quantity && !price) return ''
  return formatMoneyInput(quantity * price)
}

function formatMoneyDisplay(value) {
  if (!value) return '-'
  return formatMoneyInput(value) || '-'
}

function formatPercentDisplay(value) {
  const numericValue = parseNumber(value, 0)
  return numericValue ? `${Number(numericValue.toFixed(2))}%` : '-'
}

function getPriceChangeDetails(item) {
  const comparisonRate = parseNumber(item?.vendorComparisonRate, NaN)
  const currentRate = parseNumber(item?.rate, NaN)
  if (!Number.isFinite(comparisonRate) || !Number.isFinite(currentRate)) return null

  const difference = currentRate - comparisonRate
  if (Math.abs(difference) < 0.005) return null

  return {
    difference: Math.abs(difference),
    comparisonRate,
    direction: difference > 0 ? 'more' : 'less',
  }
}

function normalizeTextKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

function createItemLookup(payload) {
  const raw = payload?.pr || payload?.sample || payload?.data?.pr || payload?.data?.sample || payload?.data || payload || {}
  const sourceItems = Array.isArray(raw?.items)
    ? raw.items
    : Array.isArray(raw?.item_description)
      ? raw.item_description
      : Array.isArray(raw?.pr_items)
        ? raw.pr_items
        : Array.isArray(raw?.line_items)
          ? raw.line_items
          : []

  const byItemNo = new Map()
  const byDescription = new Map()

  sourceItems.forEach((item) => {
    const unit = asText(item?.unit || item?.uom || item?.UOM || '', '')
    const itemCode = asText(item?.item_code || item?.hsn_code || item?.hsn || item?.boq_item_code || '', '')
    const value = { unit, itemCode }

    const itemNoKey = normalizeTextKey(item?.item_no || item?.boq_no || item?.boq_item_no || item?.item_code || '')
    const descriptionKey = normalizeTextKey(item?.material_description || item?.description || item?.item_name || '')

    if (itemNoKey && !byItemNo.has(itemNoKey) && (unit || itemCode)) byItemNo.set(itemNoKey, value)
    if (descriptionKey && !byDescription.has(descriptionKey) && (unit || itemCode)) byDescription.set(descriptionKey, value)
  })

  return { byItemNo, byDescription }
}

function applyItemLookup(items, itemLookup) {
  if (!itemLookup) return items

  return items.map((item) => {
    const itemNoKey = normalizeTextKey(item?.itemNo || item?.boqItemCode || '')
    const descriptionKey = normalizeTextKey(item?.description || '')
    const resolved =
      itemLookup.byItemNo.get(itemNoKey) ||
      itemLookup.byDescription.get(descriptionKey) ||
      null

    if (!resolved) return item

    return {
      ...item,
      unit: item.unit || resolved.unit || '',
      itemCode: item.itemCode || resolved.itemCode || '',
      hsnCode: item.hsnCode || resolved.itemCode || '',
    }
  })
}

// One PR / comparison line = one identity. Several lines can share an item no or BOQ id
// (e.g. two pipe sizes under BOQ item 262, or a custom line added under an existing item),
// so the description, specification and brand are part of the key. Saved PO items carry
// the same fields, so quantities already used in earlier POs still line up.
function getPoItemIdentity(item) {
  const part = (value) => {
    const text = normalizeTextKey(value || '')
    return text === '-' ? '' : text
  }
  const itemNo = part(item?.itemNo || item?.item_no || item?.boq_item_code)
  const description = part(item?.description || item?.item_description || item?.material_description)
  const specification = part(item?.specification || item?.specifications || item?.spec)
  const brand = part(item?.brandName || item?.brand_name || item?.make || item?.brand)
  return `item:${itemNo}|${description}|${specification}|${brand}`
}

function extractPoList(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.purchase_orders)) return payload.purchase_orders
  if (Array.isArray(payload?.pos)) return payload.pos
  if (Array.isArray(payload?.po)) return payload.po
  if (Array.isArray(payload?.data?.purchase_orders)) return payload.data.purchase_orders
  if (Array.isArray(payload?.data)) return payload.data
  if (Array.isArray(payload?.items)) return payload.items
  return []
}

function extractPoItems(record) {
  if (Array.isArray(record?.items)) return record.items
  if (Array.isArray(record?.po_items)) return record.po_items
  if (Array.isArray(record?.line_items)) return record.line_items
  if (Array.isArray(record?.data?.items)) return record.data.items
  return []
}

function collectComparableKeys(...values) {
  return values.map((value) => asText(value, '')).filter(Boolean)
}

function extractPoScope(record) {
  const vendorComparison = record?.vendor_comparison || record?.vendorComparison || {}
  const comparisonId = record?.comparison_id ?? record?.vendor_comparison_id ?? record?.vendor_source_id
  return {
    comparisonIds: collectComparableKeys(
      comparisonId,
      record?.comparisonId,
      record?.vendorComparisonId,
      vendorComparison?.comparison_id,
      vendorComparison?.id
    ),
    vendorSourceIds: collectComparableKeys(
      record?.vendor_source_id,
      record?.vendorSourceId,
      record?.vendor_comparison_id,
      record?.comparison_id,
      record?.source_id,
      record?.vendor_comparison?.id,
      record?.vendor_comparison?.comparison_id,
      vendorComparison?.id,
      vendorComparison?.comparison_id
    ),
    vendorIds: collectComparableKeys(record?.vendor_id, record?.vendorId, record?.approved_vendor_id, record?.approvedVendorId),
    prIds: collectComparableKeys(record?.pr_id, record?.purchase_request_id, record?.request_id, record?.sourcePrId),
    indentNos: collectComparableKeys(record?.indent_no, record?.indentNo, record?.pr_no, record?.pr_number, record?.purchase_request_no),
  }
}

function scopesMatch(currentScope, recordScope) {
  // A PO must be grouped by the selected vendor comparison. Do not fall
  // back to vendor, PR, or indent matching when a comparison id is present.
  if (currentScope.comparisonIds?.length) {
    return recordScope.comparisonIds?.some((value) => currentScope.comparisonIds.includes(value))
  }

  const hasVendorScope = currentScope.vendorSourceIds.length > 0 || currentScope.vendorIds.length > 0
  if (hasVendorScope) {
    return (
      (currentScope.vendorSourceIds.length > 0 && recordScope.vendorSourceIds.some((value) => currentScope.vendorSourceIds.includes(value))) ||
      (currentScope.vendorIds.length > 0 && recordScope.vendorIds.some((value) => currentScope.vendorIds.includes(value)))
    )
  }

  if (currentScope.prIds.length > 0 && recordScope.prIds.some((value) => currentScope.prIds.includes(value))) {
    return true
  }

  if (currentScope.indentNos.length > 0 && recordScope.indentNos.some((value) => currentScope.indentNos.includes(value))) {
    return true
  }

  return false
}

function buildExistingPoUsageMap(records, currentScope, excludedPoId = '') {
  const usageMap = new Map()

  records
    .filter((record) => String(record?.id || record?.po_id || record?.purchase_order_id || '') !== String(excludedPoId || ''))
    .filter((record) => scopesMatch(currentScope, extractPoScope(record)))
    .forEach((record) => {
      extractPoItems(record).forEach((item) => {
        const key = getPoItemIdentity(item)
          usageMap.set(key, (usageMap.get(key) || 0) + (Number(item?.qty ?? item?.quantity ?? item?.issued_qty ?? 0) || 0))
      })
    })

  return usageMap
}

function applyAvailableQuantities(items, usageMap) {
  return items.map((item) => {
    const originalMaxQty = Number(item?.originalMaxQty ?? item?.maxQty ?? 0) || 0
    const usedQty = usageMap.get(getPoItemIdentity(item)) || 0
    const availableQty = Math.max(0, originalMaxQty - usedQty)

    return {
      ...item,
      originalMaxQty,
      maxQty: availableQty,
      qty: availableQty ? String(availableQty) : '',
      amount: computeAmount(availableQty ? String(availableQty) : '', item.rate),
    }
  })
}

function extractPoDetail(payload, projectName) {
  const raw = payload?.purchase_order || payload?.po || payload?.data?.purchase_order || payload?.data || payload || {}
  const itemsSource = Array.isArray(raw?.items)
    ? raw.items
    : Array.isArray(raw?.po_items)
      ? raw.po_items
      : Array.isArray(raw?.line_items)
        ? raw.line_items
        : []

  return {
    form: {
      sampleId: asText(raw?.sample_id, ''),
      comparisonId: asText(raw?.comparison_id || raw?.vendor_source_id || raw?.vendor_comparison_id || raw?.source_id, ''),
      vendorSourceId: asText(raw?.comparison_id || raw?.vendor_source_id || raw?.vendor_comparison_id || raw?.source_id, ''),
      vendorId: asText(raw?.vendor_id || raw?.vendorId || raw?.approved_vendor_id, ''),
      sourcePrId: asText(raw?.pr_id || raw?.purchase_request_id || raw?.request_id, ''),
      indentNo: asText(raw?.indent_no, ''),
      indentDate: toDateInputValue(raw?.indent_date || raw?.created_at || raw?.date),
      orderNo: asText(raw?.order_no, ''),
      poDate: toDateInputValue(raw?.po_date || raw?.date || raw?.created_at),
      vendorName: asText(raw?.vendor_name, ''),
      site: asText(raw?.site || raw?.company_name || projectName, projectName),
      siteAddress: asText(raw?.site_address, ''),
      primaryContactName: asText(raw?.primary_contact_name || raw?.contact_person, ''),
      primaryContactPhone: asText(raw?.primary_contact_number, ''),
      secondaryContactName: asText(raw?.secondary_contact_name, ''),
      secondaryContactPhone: asText(raw?.secondary_contact_number, ''),
      subtotal: formatMoneyInput(raw?.subtotal ?? 0),
      discountPercent: asText(raw?.discount, ''),
      discountAmount: formatMoneyInput(raw?.discount_amount ?? 0),
      afterDiscount: formatMoneyInput(raw?.after_discount ?? 0),
      cgstPercent: asText(raw?.cgst, ''),
      cgstAmount: formatMoneyInput(raw?.cgst_amount ?? 0),
      sgstPercent: asText(raw?.sgst, ''),
      sgstAmount: formatMoneyInput(raw?.sgst_amount ?? 0),
      totalAmount: formatMoneyInput(raw?.total_amount ?? 0),
      delivery: asText(raw?.delivery, ''),
      payment: asText(raw?.payment, ''),
      status: asText(raw?.status || 'created', 'created'),
      notes: asText(raw?.notes, ''),
      terms: asText(raw?.terms || raw?.terms_and_conditions, ''),
      usedForMir: raw?.used_for_mir !== false,
    },
    items: (Array.isArray(itemsSource) ? itemsSource : []).map((item, index) => ({
      id: `po-item-${index}-${Date.now()}`,
      srNo: Number(item?.srno ?? item?.srNo ?? index + 1) || index + 1,
      itemNo: asText(item?.item_no, ''),
      itemCode: asText(item?.hsn || item?.item_code, ''),
      description: asText(item?.description || item?.item_description || item?.material_description, ''),
      specification: asText(item?.specification || item?.specifications || item?.spec, ''),
      brandName: asText(item?.brand_name || item?.make || item?.brand, ''),
      hsnCode: asText(item?.hsn || item?.hsnCode, ''),
      unit: asText(item?.UOM || item?.unit || item?.uom, ''),
      qty: item?.qty != null ? String(item.qty) : '',
      originalMaxQty: parseNumber(item?.qty ?? item?.issued_qty ?? 0, 0),
      maxQty: parseNumber(item?.qty ?? item?.issued_qty ?? 0, 0),
      rate: item?.Rate != null ? formatMoneyInput(item.Rate) : '',
      vendorComparisonRate: item?.vendor_comparison_rate ?? item?.comparison_rate ?? item?.vendor_rate ?? null,
      amount: item?.Amount != null ? formatMoneyInput(item.Amount) : '',
      discountPercentage: parseNumber(item?.discount ?? item?.discount_percentage ?? item?.discountPercent, 0),
      discountAmount: parseNumber(item?.discount_amount ?? item?.discountAmount, 0),
      sgstPercentage: parseNumber(item?.sgst ?? item?.sgst_percentage ?? item?.sgstPercent, 0),
      sgstAmount: parseNumber(item?.sgst_amount ?? item?.sgstAmount, 0),
      cgstPercentage: parseNumber(item?.cgst ?? item?.cgst_percentage ?? item?.cgstPercent, 0),
      cgstAmount: parseNumber(item?.cgst_amount ?? item?.cgstAmount, 0),
      remark: asText(item?.remark, ''),
      inventoryId: item?.inventory_id ?? 0,
      issuedQty: item?.issued_qty ?? item?.qty ?? 0,
      boqId: item?.boq_id ?? 0,
      boqQty: item?.boq_qty ?? item?.qty ?? 0,
      boqItemCode: asText(item?.boq_item_code, ''),
      vendorName: asText(raw?.vendor_name, ''),
    })),
  }
}

export default function CreatePurchaseOrder() {
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { projects, authToken, user } = useApp()
  const project = projects.find((entry) => String(entry.id) === String(id))
  const projectName = project?.name || 'Project'
  const poId = searchParams.get('poId') || ''
  const isDuplicateMode = searchParams.get('mode') === 'duplicate' && Boolean(poId)
  const isEditMode = searchParams.get('mode') === 'edit' && Boolean(poId)
  const shouldLoadPoDetails = Boolean(poId) && (isEditMode || isDuplicateMode)
  const actionLabel = isEditMode ? 'update' : 'create'
  const pageTitle = isEditMode ? 'Edit Purchase Order' : isDuplicateMode ? 'Duplicate Purchase Order' : 'Create Purchase Order'
  const todayInputValue = getCurrentDateInputValue()

  const [samples, setSamples] = useState([])
  const [vendorSources, setVendorSources] = useState([])
  const [samplesLoading, setSamplesLoading] = useState(false)
  const [sourcesLoading, setSourcesLoading] = useState(false)
  const [sourceDetailLoading, setSourceDetailLoading] = useState(false)
  const [poLoading, setPoLoading] = useState(false)
  const [pageError, setPageError] = useState('')
  const [saveMessage, setSaveMessage] = useState('')
  const [saveLoading, setSaveLoading] = useState(false)
  const [items, setItems] = useState([])
  const [existingProjectPos, setExistingProjectPos] = useState([])
  const [form, setForm] = useState({
    sampleId: '',
    comparisonId: '',
    vendorSourceId: '',
    vendorId: '',
    sourcePrId: '',
    indentNo: '',
    indentDate: todayInputValue,
    orderNo: '',
    poDate: todayInputValue,
    vendorName: '',
    site: '',
    siteAddress: '',
    primaryContactName: '',
    primaryContactPhone: '',
    secondaryContactName: '',
    secondaryContactPhone: '',
    subtotal: '',
    discountPercent: '',
    discountAmount: '',
    afterDiscount: '',
    cgstPercent: '',
    cgstAmount: '',
    sgstPercent: '',
    sgstAmount: '',
    totalAmount: '',
    delivery: '',
    payment: '',
    status: 'created',
    notes: '',
    terms: '',
    usedForMir: true,
  })

  const appendCopySuffix = (value, fallback = 'PO') => {
    const baseValue = asText(value, fallback)
    return baseValue ? `${baseValue} (copy)` : 'PO (copy)'
  }

  useEffect(() => {
    const loadSamples = async () => {
      setSamplesLoading(true)
      try {
        const response = await fetch(`${API_BASE_URL}/api/sample/project/${id}`, {
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })
        const text = await response.text()
        const data = text ? JSON.parse(text) : null
        if (response.status === 404) {
          setSamples([])
          return
        }
        if (!response.ok) {
          throw new Error(data?.message || data?.detail || `Failed to load samples (${response.status}).`)
        }
        const source = Array.isArray(data) ? data : data?.samples || data?.data?.samples || data?.data || data?.items || []
        setSamples((Array.isArray(source) ? source : []).map(normalizeSampleOption))
      } catch (error) {
        setPageError(error.message || 'Unable to load samples.')
        setSamples([])
      } finally {
        setSamplesLoading(false)
      }
    }

    const loadVendorSources = async () => {
      setSourcesLoading(true)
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
        setVendorSources(
          (Array.isArray(source) ? source : [])
            .map(normalizeVendorComparisonOption)
            .filter((entry) => !entry.projectId || entry.projectId === String(id))
        )
      } catch (error) {
        setPageError((current) => current || error.message || 'Unable to load vendor comparisons.')
        setVendorSources([])
      } finally {
        setSourcesLoading(false)
      }
    }

    const loadExistingPos = async () => {
      try {
        const response = await fetch(`${API_BASE_URL}/api/po/project/${id}`, {
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })
        const text = await response.text()
        const data = text ? JSON.parse(text) : null
        if (response.status === 404) {
          setExistingProjectPos([])
          return
        }
        if (!response.ok) {
          throw new Error(data?.message || data?.detail || `Failed to load purchase orders (${response.status}).`)
        }
        setExistingProjectPos(extractPoList(data))
      } catch (error) {
        setPageError((current) => current || error.message || 'Unable to load purchase orders.')
        setExistingProjectPos([])
      }
    }

    loadSamples()
    loadVendorSources()
    loadExistingPos()
  }, [id, authToken])

  useEffect(() => {
    const loadPoDetails = async () => {
      if (!shouldLoadPoDetails) return

      setPoLoading(true)
      setPageError('')

      try {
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

        const detail = extractPoDetail(data, projectName)
        setForm((current) => ({
          ...current,
          ...detail.form,
          orderNo: isDuplicateMode ? appendCopySuffix(detail.form.orderNo, `PO-${poId}`) : detail.form.orderNo,
          indentDate: isDuplicateMode ? todayInputValue : detail.form.indentDate,
          poDate: isDuplicateMode ? todayInputValue : detail.form.poDate,
        }))
        const usageMap = buildExistingPoUsageMap(
          existingProjectPos,
          {
            comparisonIds: collectComparableKeys(detail.form.comparisonId),
            vendorSourceIds: collectComparableKeys(detail.form.vendorSourceId),
            vendorIds: collectComparableKeys(detail.form.vendorId),
            prIds: collectComparableKeys(detail.form.sourcePrId),
            indentNos: collectComparableKeys(detail.form.indentNo),
          },
          poId
        )
        setItems(applyAvailableQuantities(detail.items, usageMap))
      } catch (error) {
        setPageError(error.message || 'Unable to load purchase order details.')
      } finally {
        setPoLoading(false)
      }
    }

    loadPoDetails()
  }, [authToken, isDuplicateMode, poId, projectName, shouldLoadPoDetails])

  const handleFormChange = (key, value) => {
    setSaveMessage('')
    setForm((current) => ({ ...current, [key]: value }))
  }

  const handleSampleChange = async (sampleId) => {
    setSaveMessage('')
    handleFormChange('sampleId', sampleId)

    if (!sampleId || !items.length) return

    try {
      const response = await fetch(`${API_BASE_URL}/api/sample/${sampleId}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })
      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok) return

      setItems((current) => applyItemLookup(current, createItemLookup(data)))
    } catch {
      // Leave current items untouched if sample lookup fails.
    }
  }

  const handleVendorSourceChange = async (comparisonId) => {
    setSaveMessage('')
    setPageError('')
    setForm((current) => ({ ...current, comparisonId, vendorSourceId: comparisonId }))

    if (!comparisonId) {
      setItems([])
      setForm((current) => ({
        ...current,
        comparisonId: '',
        vendorSourceId: '',
        vendorId: '',
        sourcePrId: '',
        indentNo: '',
        indentDate: todayInputValue,
        poDate: todayInputValue,
        vendorName: '',
        site: '',
        siteAddress: '',
        primaryContactName: '',
        primaryContactPhone: '',
        secondaryContactName: '',
        secondaryContactPhone: '',
        subtotal: '',
        discountPercent: '',
        discountAmount: '',
        afterDiscount: '',
        cgstPercent: '',
        cgstAmount: '',
        sgstPercent: '',
        sgstAmount: '',
        totalAmount: '',
        delivery: '',
        payment: '',
        status: 'created',
        notes: '',
        terms: '',
      }))
      return
    }

    setSourceDetailLoading(true)
    try {
      const response = await fetch(`${API_BASE_URL}/api/vendor-comparison/${comparisonId}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })
      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load vendor comparison detail (${response.status}).`)
      }

      const detail = extractVendorComparisonDetail(data, projectName)
      let detailItems = detail.items

      if (detail.prId) {
        try {
          const prResponse = await fetch(`${API_BASE_URL}/api/pr/${detail.prId}`, {
            headers: {
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
          })
          const prText = await prResponse.text()
          const prData = prText ? JSON.parse(prText) : null

          if (prResponse.ok) {
            detailItems = applyItemLookup(detailItems, createItemLookup(prData))
          }
        } catch {
          // Keep vendor comparison items as-is if PR lookup fails.
        }
      }

      if (form.sampleId) {
        try {
          const sampleResponse = await fetch(`${API_BASE_URL}/api/sample/${form.sampleId}`, {
            headers: {
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
          })
          const sampleText = await sampleResponse.text()
          const sampleData = sampleText ? JSON.parse(sampleText) : null

          if (sampleResponse.ok) {
            detailItems = applyItemLookup(detailItems, createItemLookup(sampleData))
          }
        } catch {
          // Keep current items as-is if sample lookup fails.
        }
      }

      // Reload the project POs after selecting the comparison. The initial
      // project list can be stale or may not include line items, so quantity
      // limits must be calculated from the matching PO records here.
      let comparisonPos = existingProjectPos
      try {
        const poResponse = await fetch(`${API_BASE_URL}/api/po/project/${id}`, {
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })
        const poText = await poResponse.text()
        const poData = poText ? JSON.parse(poText) : null
        if (poResponse.ok) {
          const projectPos = extractPoList(poData)
          const selectedComparisonIds = collectComparableKeys(comparisonId)
          const resolvedProjectPos = await Promise.all(
            projectPos.map(async (record) => {
              const scope = extractPoScope(record)
              const hasSelectedScope = selectedComparisonIds.some((value) => scope.comparisonIds.includes(value))
              if (extractPoItems(record).length && hasSelectedScope) return record

              const recordId = record?.id || record?.po_id || record?.purchase_order_id
              if (!recordId) return record

              try {
                const detailResponse = await fetch(`${API_BASE_URL}/api/po/${recordId}`, {
                  headers: {
                    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
                  },
                })
                const detailText = await detailResponse.text()
                const detailData = detailText ? JSON.parse(detailText) : null
                return detailResponse.ok
                  ? detailData?.purchase_order || detailData?.po || detailData?.data?.purchase_order || detailData?.data || detailData
                  : record
              } catch {
                return record
              }
            })
          )
          comparisonPos = resolvedProjectPos.filter((record) => {
            const scope = extractPoScope(record)
            return selectedComparisonIds.some((value) => scope.comparisonIds.includes(value))
          })
          setExistingProjectPos(comparisonPos)
        }
      } catch {
        // Keep the previously loaded PO records as a fallback.
      }

      const currentScope = {
        comparisonIds: collectComparableKeys(comparisonId),
        vendorSourceIds: collectComparableKeys(comparisonId, detail.vendorSourceId),
        vendorIds: collectComparableKeys(detail.vendorId),
        prIds: collectComparableKeys(detail.prId),
        indentNos: collectComparableKeys(detail.indentNo),
      }
      const usageMap = buildExistingPoUsageMap(comparisonPos, currentScope, poId)
      setItems(applyAvailableQuantities(detailItems, usageMap))
      setForm((current) => ({
        ...current,
        comparisonId,
        vendorSourceId: comparisonId,
        vendorId: detail.vendorId,
        sourcePrId: detail.prId,
        indentNo: detail.indentNo,
        indentDate: todayInputValue,
        poDate: todayInputValue,
        vendorName: detail.vendorName,
        site: detail.site,
        siteAddress: detail.siteAddress,
        primaryContactName: detail.primaryContactName,
        primaryContactPhone: detail.primaryContactPhone,
        secondaryContactName: detail.secondaryContactName,
        secondaryContactPhone: detail.secondaryContactPhone,
        subtotal: detail.subtotal,
        discountPercent: detail.discountPercent,
        discountAmount: detail.discountAmount,
        afterDiscount: detail.afterDiscount,
        cgstPercent: detail.cgstPercent,
        cgstAmount: detail.cgstAmount,
        sgstPercent: detail.sgstPercent,
        sgstAmount: detail.sgstAmount,
        totalAmount: detail.totalAmount,
        delivery: detail.delivery,
        payment: detail.payment,
        status: detail.status || current.status,
        notes: detail.notes,
        terms: detail.terms,
      }))
    } catch (error) {
      setPageError(error.message || 'Unable to load vendor source detail.')
      setItems([])
    } finally {
      setSourceDetailLoading(false)
    }
  }

  const handleItemChange = (rowId, key, value) => {
    setSaveMessage('')
    setPageError('')
    setItems((current) =>
      current.map((item) => {
        if (item.id !== rowId) return item
        const next = { ...item, [key]: value }
        if (key === 'qty' || key === 'rate') {
          next.amount = computeAmount(key === 'qty' ? value : next.qty, key === 'rate' ? value : next.rate)
        }
        return next
      })
    )
  }

  const computedSubtotal = useMemo(
    () => items.reduce((sum, item) => sum + parseNumber(item.amount || computeAmount(item.qty, item.rate), 0), 0),
    [items]
  )

  const effectiveDiscountAmount = useMemo(() => {
    if (form.discountAmount) return parseNumber(form.discountAmount, 0)
    const percent = parseNumber(form.discountPercent, 0)
    if (!percent) return 0
    return (computedSubtotal * percent) / 100
  }, [form.discountAmount, form.discountPercent, computedSubtotal])

  const effectiveAfterDiscount = Math.max(0, computedSubtotal - effectiveDiscountAmount)
  const effectiveCgstAmount = form.cgstAmount ? parseNumber(form.cgstAmount, 0) : (effectiveAfterDiscount * parseNumber(form.cgstPercent, 0)) / 100
  const effectiveSgstAmount = form.sgstAmount ? parseNumber(form.sgstAmount, 0) : (effectiveAfterDiscount * parseNumber(form.sgstPercent, 0)) / 100
  const effectiveTotalAmount = form.totalAmount
    ? parseNumber(form.totalAmount, 0)
    : effectiveAfterDiscount + effectiveCgstAmount + effectiveSgstAmount
  const effectiveGstAmount = effectiveCgstAmount + effectiveSgstAmount
  const effectiveDiscountPercent = useMemo(() => {
    const explicitPercent = parseNumber(form.discountPercent, 0)
    if (explicitPercent > 0) return explicitPercent
    if (computedSubtotal > 0 && effectiveDiscountAmount > 0) {
      return (effectiveDiscountAmount / computedSubtotal) * 100
    }

    const itemBaseAmount = items.reduce((sum, item) => sum + parseNumber(item.amount || computeAmount(item.qty, item.rate), 0), 0)
    const itemDiscountAmount = items.reduce((sum, item) => {
      const baseAmount = parseNumber(item.amount || computeAmount(item.qty, item.rate), 0)
      const explicitAmount = parseNumber(item.discountAmount, 0)
      const explicitItemPercent = parseNumber(item.discountPercentage, 0)
      return sum + (explicitAmount || (baseAmount * explicitItemPercent) / 100)
    }, 0)

    return itemBaseAmount > 0 && itemDiscountAmount > 0 ? (itemDiscountAmount / itemBaseAmount) * 100 : 0
  }, [computedSubtotal, effectiveDiscountAmount, form.discountPercent, items])

  const effectiveGstPercent = useMemo(() => {
    const explicitPercent = parseNumber(form.cgstPercent, 0) + parseNumber(form.sgstPercent, 0)
    if (explicitPercent > 0) return explicitPercent
    if (effectiveAfterDiscount > 0 && effectiveGstAmount > 0) {
      return (effectiveGstAmount / effectiveAfterDiscount) * 100
    }

    const itemTaxableAmount = items.reduce((sum, item) => {
      const baseAmount = parseNumber(item.amount || computeAmount(item.qty, item.rate), 0)
      const explicitDiscountAmount = parseNumber(item.discountAmount, 0)
      const explicitDiscountPercentage = parseNumber(item.discountPercentage, 0)
      const discountAmount = explicitDiscountAmount || (baseAmount * explicitDiscountPercentage) / 100
      return sum + Math.max(0, baseAmount - discountAmount)
    }, 0)

    const itemGstAmount = items.reduce((sum, item) => {
      const baseAmount = parseNumber(item.amount || computeAmount(item.qty, item.rate), 0)
      const explicitDiscountAmount = parseNumber(item.discountAmount, 0)
      const explicitDiscountPercentage = parseNumber(item.discountPercentage, 0)
      const taxableAmount = Math.max(0, baseAmount - (explicitDiscountAmount || (baseAmount * explicitDiscountPercentage) / 100))
      const explicitSgstAmount = parseNumber(item.sgstAmount, 0)
      const explicitSgstPercentage = parseNumber(item.sgstPercentage, 0)
      const explicitCgstAmount = parseNumber(item.cgstAmount, 0)
      const explicitCgstPercentage = parseNumber(item.cgstPercentage, 0)
      const sgstAmount = explicitSgstAmount || (taxableAmount * explicitSgstPercentage) / 100
      const cgstAmount = explicitCgstAmount || (taxableAmount * explicitCgstPercentage) / 100
      return sum + sgstAmount + cgstAmount
    }, 0)

    return itemTaxableAmount > 0 && itemGstAmount > 0 ? (itemGstAmount / itemTaxableAmount) * 100 : 0
  }, [effectiveAfterDiscount, effectiveGstAmount, form.cgstPercent, form.sgstPercent, items])

  const getItemFinancials = (item) => {
    const baseAmount = parseNumber(item.amount || computeAmount(item.qty, item.rate), 0)
    if (!baseAmount) {
      return {
        baseAmount: 0,
        discountAmount: 0,
        gstAmount: 0,
        totalAmount: 0,
      }
    }

    const explicitDiscountAmount = parseNumber(item.discountAmount, 0)
    const explicitDiscountPercentage = parseNumber(item.discountPercentage, 0)
    const explicitSgstAmount = parseNumber(item.sgstAmount, 0)
    const explicitSgstPercentage = parseNumber(item.sgstPercentage, 0)
    const explicitCgstAmount = parseNumber(item.cgstAmount, 0)
    const explicitCgstPercentage = parseNumber(item.cgstPercentage, 0)

    if (
      explicitDiscountAmount || explicitDiscountPercentage ||
      explicitSgstAmount || explicitSgstPercentage ||
      explicitCgstAmount || explicitCgstPercentage
    ) {
      const discountAmount = explicitDiscountAmount || (baseAmount * explicitDiscountPercentage) / 100
      const taxableAmount = Math.max(0, baseAmount - discountAmount)
      const sgstAmount = explicitSgstAmount || (taxableAmount * explicitSgstPercentage) / 100
      const cgstAmount = explicitCgstAmount || (taxableAmount * explicitCgstPercentage) / 100
      return {
        baseAmount,
        discountAmount,
        gstAmount: sgstAmount + cgstAmount,
        totalAmount: taxableAmount + sgstAmount + cgstAmount,
      }
    }

    const discountAmount = computedSubtotal > 0
      ? (effectiveDiscountAmount * baseAmount) / computedSubtotal
      : 0
    const taxableAmount = Math.max(0, baseAmount - discountAmount)
    const gstAmount = effectiveAfterDiscount > 0
      ? (effectiveGstAmount * taxableAmount) / effectiveAfterDiscount
      : 0

    return {
      baseAmount,
      discountAmount,
      gstAmount,
      totalAmount: taxableAmount + gstAmount,
    }
  }

  const poQuantityValidationError = useMemo(() => {
    if (!items.length) return ''

    const currentScope = {
      comparisonIds: collectComparableKeys(form.comparisonId, form.vendorSourceId),
      vendorSourceIds: collectComparableKeys(form.vendorSourceId),
      vendorIds: collectComparableKeys(form.vendorId),
      prIds: collectComparableKeys(form.sourcePrId),
      indentNos: collectComparableKeys(form.indentNo),
    }

    if (!currentScope.comparisonIds.length && !currentScope.vendorSourceIds.length && !currentScope.vendorIds.length && !currentScope.prIds.length && !currentScope.indentNos.length) return ''

    const existingByIdentity = new Map()
    existingProjectPos
      .filter((record) => String(record?.id || record?.po_id || record?.purchase_order_id || '') !== String(poId || ''))
      .filter((record) => scopesMatch(currentScope, extractPoScope(record)))
      .forEach((record) => {
        extractPoItems(record).forEach((item) => {
          const key = getPoItemIdentity(item)
          existingByIdentity.set(key, (existingByIdentity.get(key) || 0) + (Number(item?.qty ?? item?.quantity ?? item?.issued_qty ?? 0) || 0))
        })
      })

    const currentByIdentity = new Map()
    items.forEach((item) => {
      const key = getPoItemIdentity(item)
      currentByIdentity.set(key, (currentByIdentity.get(key) || 0) + parseNumber(item.qty, 0))
    })

    for (const [key, currentQty] of currentByIdentity.entries()) {
      const row = items.find((item) => getPoItemIdentity(item) === key)
      const allowedQty = Number(row?.originalMaxQty ?? row?.maxQty ?? 0) || 0
      const originalMaxQty = Number(row?.originalMaxQty ?? row?.maxQty ?? 0) || 0
      const existingQty = existingByIdentity.get(key) || 0
      const totalQty = existingQty + currentQty
      if (totalQty > allowedQty) {
        const label = row?.itemNo || row?.description || 'selected item'
        return `${label} exceeds the selected comparison quantity. Allowed total is ${originalMaxQty}, already used in POs with comparison ${form.comparisonId || form.vendorSourceId} is ${existingQty}, current PO quantity is ${currentQty}, and the total would be ${totalQty}.`
      }
    }

    return ''
  }, [items, existingProjectPos, form.comparisonId, form.indentNo, form.sourcePrId, form.vendorSourceId, poId])

  const syncComputedValues = () => {
    setForm((current) => ({
      ...current,
      subtotal: formatMoneyInput(computedSubtotal),
      discountAmount: current.discountAmount ? current.discountAmount : effectiveDiscountAmount ? formatMoneyInput(effectiveDiscountAmount) : '',
      afterDiscount: formatMoneyInput(effectiveAfterDiscount),
      cgstAmount: current.cgstAmount ? current.cgstAmount : effectiveCgstAmount ? formatMoneyInput(effectiveCgstAmount) : '',
      sgstAmount: current.sgstAmount ? current.sgstAmount : effectiveSgstAmount ? formatMoneyInput(effectiveSgstAmount) : '',
      totalAmount: formatMoneyInput(effectiveTotalAmount),
    }))
  }

  useEffect(() => {
    syncComputedValues()
  }, [items, form.discountPercent, form.cgstPercent, form.sgstPercent])

  const handleSavePo = async () => {
    setPageError('')
    setSaveMessage('')

    if (!form.sampleId) {
      setPageError('Please select a sample before creating or updating the purchase order.')
      return
    }

    setSaveLoading(true)

    try {
      if (poQuantityValidationError) throw new Error(poQuantityValidationError)

      const payload = {
        sample_id: form.sampleId || '',
        vendor_id: Number(form.vendorId) || form.vendorId || 0,
        vendor_source_id: form.vendorSourceId || '',
        vendor_comparison_id: form.vendorSourceId || '',
        comparison_id: Number(form.comparisonId || form.vendorSourceId) || 0,
        source_id: form.vendorSourceId || '',
        company_name: form.site || projectName,
        company_subtitle: '',
        company_email: '',
        company_gst: '',
        indent_no: form.indentNo || '',
        indent_date: form.indentDate || todayInputValue,
        order_no: form.orderNo || '',
        po_date: form.poDate || todayInputValue,
        vendor_name: form.vendorName || '',
        site: form.site || '',
        site_address: form.siteAddress || '',
        contact_person: form.primaryContactName || '',
        vendor_address: form.siteAddress || '',
        primary_contact_name: form.primaryContactName || '',
        primary_contact_number: form.primaryContactPhone || '',
        secondary_contact_number: form.secondaryContactPhone || '',
        secondary_contact_name: form.secondaryContactName || '',
        items: items.map((item, index) => {
          const resolvedUom = item.unit || item.uom || item.UOM || ''

          return {
            srno: Number(item.srNo) || index + 1,
            hsn: item.itemCode || item.hsnCode || '',
        description: item.description || '',
            specification: item.specification || '',
            brand_name: item.brandName || '',
            qty: parseNumber(item.qty, 0),
            UOM: resolvedUom,
            Rate: parseNumber(item.rate, 0),
            Amount: parseNumber(item.amount || computeAmount(item.qty, item.rate), 0),
            remark: item.remark || '',
            discount: parseNumber(item.discountPercentage ?? item.discount, 0),
            sgst: parseNumber(item.sgstPercentage ?? item.sgst, 0),
            cgst: parseNumber(item.cgstPercentage ?? item.cgst, 0),
            inventory_id: Number(item.inventoryId) || 0,
            issued_qty: parseNumber(item.issuedQty ?? item.qty, 0),
            boq_id: Number(item.boqId) || 0,
            boq_qty: parseNumber(item.boqQty ?? item.qty, 0),
            boq_item_code: item.boqItemCode || item.itemNo || '',
            item_no: item.itemNo || '',
          }
        }),
        discount: parseNumber(form.discountPercent, 0),
        discount_amount: parseNumber(form.discountAmount || effectiveDiscountAmount, 0),
        after_discount: parseNumber(form.afterDiscount || effectiveAfterDiscount, 0),
        cgst: parseNumber(form.cgstPercent, 0),
        cgst_amount: parseNumber(form.cgstAmount || effectiveCgstAmount, 0),
        sgst: parseNumber(form.sgstPercent, 0),
        sgst_amount: parseNumber(form.sgstAmount || effectiveSgstAmount, 0),
        total_amount: parseNumber(form.totalAmount || effectiveTotalAmount, 0),
        delivery: form.delivery || '',
        payment: form.payment || '',
        notes: form.notes || '',
        status: form.status || 'created',
        used_for_mir: form.usedForMir !== false,
        user_id: user?.id ? String(user.id) : '',
        user_name: user?.name || '',
      }

      payload.project_id = Number(id) || 0

      const response = await fetch(isEditMode ? `${API_BASE_URL}/api/po/${poId}` : `${API_BASE_URL}/api/po`, {
        method: isEditMode ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(payload),
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.error || data?.message || data?.detail || `Failed to ${actionLabel} purchase order (${response.status}).`)
      }

      navigate(`/projects/${id}/purchase-orders`)
    } catch (error) {
      setPageError(error.message || `Unable to ${actionLabel} purchase order.`)
    } finally {
      setSaveLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1320px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: projectName, to: `/projects/${id}` },
          { label: 'Purchase Orders', to: `/projects/${id}/purchase-orders` },
          { label: isEditMode ? 'Edit PO' : isDuplicateMode ? 'Duplicate PO' : 'Create PO' },
        ]}
        title={pageTitle}
        description={
          isEditMode
            ? 'Update the purchase order header, items, and financial details.'
            : isDuplicateMode
              ? 'Review the copied purchase order details, make changes if needed, and save as a new record.'
              : 'Prepare the purchase order header, vendor source, items, and financial details.'
        }
        actions={
          <>
            <button type="button" onClick={() => navigate(`/projects/${id}/purchase-orders`)} className="btn-secondary">
              Back
            </button>
            <button
              type="button"
              onClick={handleSavePo}
              className="btn-primary"
              disabled={saveLoading || poLoading}
            >
              <Save size={15} />
              {saveLoading ? (isEditMode ? 'Updating...' : 'Saving...') : isEditMode ? 'Update PO' : isDuplicateMode ? 'Save Duplicate PO' : 'Save PO'}
            </button>
          </>
        }
      />

      {pageError ? <div className="mb-4 rounded-[16px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{pageError}</div> : null}
      {saveMessage ? <div className="mb-4 rounded-[16px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{saveMessage}</div> : null}
      {poLoading ? <div className="mb-4 rounded-[16px] border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-700">Loading purchase order details...</div> : null}

      <section className="card p-6">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="label">Sample ID</label>
            <select className="input" value={form.sampleId} onChange={(event) => handleSampleChange(event.target.value)} disabled={samplesLoading}>
              <option value="">{samplesLoading ? 'Loading samples...' : 'Select a sample'}</option>
              {samples.map((sample) => (
                <option key={sample.id} value={sample.id}>
                  {sample.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label">Vendor Source (Vendor ID)</label>
            <select
              className="input"
              value={form.vendorSourceId}
              onChange={(event) => handleVendorSourceChange(event.target.value)}
              disabled={sourcesLoading || sourceDetailLoading}
            >
              <option value="">{sourcesLoading ? 'Loading vendor sources...' : 'None'}</option>
              {vendorSources.map((source) => (
                <option key={source.id} value={source.id}>
                  {source.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label">Indent No (Auto)</label>
            <input className="input bg-canvas-50 text-ink-500" value={form.indentNo} disabled placeholder="Auto-filled from selected vendor source" />
            <p className="mt-1 text-[12px] text-ink-400">Locked to the selected vendor source. It cannot be edited manually.</p>
          </div>

          <div>
            <label className="label">Indent Date</label>
            <div className="relative">
              <input type="date" className="input pr-10" value={form.indentDate} onChange={(event) => handleFormChange('indentDate', event.target.value)} />
              <CalendarDays size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-400" />
            </div>
          </div>

          <div>
            <label className="label">Order No</label>
            <input className="input" value={form.orderNo} onChange={(event) => handleFormChange('orderNo', event.target.value)} />
          </div>

          <div>
            <label className="label">PO Date</label>
            <div className="relative">
              <input type="date" className="input pr-10" value={form.poDate} onChange={(event) => handleFormChange('poDate', event.target.value)} />
              <CalendarDays size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-400" />
            </div>
          </div>

          <div>
            <label className="label">Vendor Name</label>
            <input className="input" value={form.vendorName} onChange={(event) => handleFormChange('vendorName', event.target.value)} />
          </div>

          <div>
            <label className="label">Site</label>
            <input className="input" value={form.site} onChange={(event) => handleFormChange('site', event.target.value)} />
          </div>

          <div>
            <label className="label">Site Address</label>
            <input className="input" value={form.siteAddress} onChange={(event) => handleFormChange('siteAddress', event.target.value)} />
          </div>

          <div />

          <div>
            <label className="label">Primary Contact Name</label>
            <input className="input" value={form.primaryContactName} onChange={(event) => handleFormChange('primaryContactName', event.target.value)} />
          </div>

          <div>
            <label className="label">Primary Contact Phone</label>
            <input className="input" value={form.primaryContactPhone} onChange={(event) => handleFormChange('primaryContactPhone', event.target.value)} />
          </div>

          <div>
            <label className="label">Secondary Contact Name</label>
            <input className="input" value={form.secondaryContactName} onChange={(event) => handleFormChange('secondaryContactName', event.target.value)} />
          </div>

          <div>
            <label className="label">Secondary Contact Phone</label>
            <input className="input" value={form.secondaryContactPhone} onChange={(event) => handleFormChange('secondaryContactPhone', event.target.value)} />
          </div>
        </div>

        <div className="mt-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <label className="label !mb-0 text-[18px] font-bold text-ink-950">Items</label>
          </div>

          {sourceDetailLoading ? (
            <div className="rounded-[18px] border border-canvas-200 px-5 py-8 text-center text-[14px] text-ink-500">Loading vendor source items...</div>
          ) : items.length === 0 ? (
            <div className="rounded-[18px] border border-dashed border-canvas-300 px-5 py-8 text-center text-[14px] text-ink-500">No items added yet.</div>
          ) : (
            <div className="overflow-hidden rounded-[18px] border border-canvas-200">
              <div className="overflow-auto">
                <table className="min-w-[2200px] border-collapse">
                  <thead>
                    <tr className="bg-canvas-50">
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Item No</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Description</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Specification</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Brand Name</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Unit</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Qty</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Rate</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Amount</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Discount</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">GST</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Total Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => {
                      const financials = getItemFinancials(item)
                      const priceChange = getPriceChangeDetails(item)
                      return (
                      <tr key={item.id}>
                        <td className="border-b border-canvas-200 px-4 py-3">
                          <input className="input h-10 text-[13px]" value={item.itemNo} onChange={(event) => handleItemChange(item.id, 'itemNo', event.target.value)} />
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-3">
                          <input className="input h-10 text-[13px]" value={item.description} onChange={(event) => handleItemChange(item.id, 'description', event.target.value)} />
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-3">
                          <input className="input h-10 text-[13px]" value={item.specification} onChange={(event) => handleItemChange(item.id, 'specification', event.target.value)} />
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-3">
                          <input className="input h-10 text-[13px]" value={item.brandName} onChange={(event) => handleItemChange(item.id, 'brandName', event.target.value)} />
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-3">
                          <input className="input h-10 min-w-[140px] text-[13px]" value={item.unit} onChange={(event) => handleItemChange(item.id, 'unit', event.target.value)} />
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-3">
                          <input type="number" min="0" max={item.maxQty} step="0.01" className={`input h-10 min-w-[180px] text-[13px] ${parseNumber(item.qty, 0) > parseNumber(item.maxQty, 0) ? 'border-rose-400' : ''}`} value={item.qty} onChange={(event) => handleItemChange(item.id, 'qty', event.target.value)} />
                          <p className="mt-1 text-[11px] text-ink-500">Remaining: {item.maxQty || 0}</p>
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-3">
                          <input type="number" min="0" step="0.01" className="input h-10 min-w-[180px] text-[13px]" value={item.rate} onChange={(event) => handleItemChange(item.id, 'rate', event.target.value)} />
                          {priceChange ? (
                            <p className={`mt-1 text-[11px] font-semibold ${priceChange.direction === 'more' ? 'text-amber-700' : 'text-emerald-700'}`}>
                              {formatMoneyDisplay(priceChange.difference)} {priceChange.direction} than vendor comparison price ({formatMoneyDisplay(priceChange.comparisonRate)})
                            </p>
                          ) : null}
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-3">
                          <input className="input h-10 text-[13px]" value={item.amount} onChange={(event) => handleItemChange(item.id, 'amount', event.target.value)} />
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-medium text-ink-900">
                          {formatPercentDisplay(item.discountPercentage)}
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-medium text-ink-900">
                          {parseNumber(item.sgstPercentage, 0) || parseNumber(item.cgstPercentage, 0)
                            ? `${Number((parseNumber(item.sgstPercentage, 0) + parseNumber(item.cgstPercentage, 0)).toFixed(2))}%`
                            : '-'}
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-950">
                          {formatMoneyDisplay(financials.totalAmount)}
                        </td>
                      </tr>
                    )})}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
            <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Subtotal</p>
            <p className="mt-2 text-[18px] font-semibold text-ink-950">{formatMoneyInput(computedSubtotal) || '0.00'}</p>
          </div>
          <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
            <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Discount</p>
            <p className="mt-2 text-[18px] font-semibold text-ink-950">
              {formatPercentDisplay(effectiveDiscountPercent)}
            </p>
          </div>
          <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
            <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">After Discount</p>
            <p className="mt-2 text-[18px] font-semibold text-ink-950">{formatMoneyInput(effectiveAfterDiscount) || '0.00'}</p>
          </div>
          <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
            <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">GST</p>
            <p className="mt-2 text-[18px] font-semibold text-ink-950">
              {formatPercentDisplay(effectiveGstPercent)}
            </p>
          </div>
          <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4 md:col-span-2 xl:col-span-1">
            <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Total Amount</p>
            <p className="mt-2 text-[18px] font-semibold text-ink-950">{formatMoneyInput(effectiveTotalAmount) || '0.00'}</p>
          </div>
        </div>

        <div className="mt-8 grid gap-4 md:grid-cols-2">
          <div className="md:col-span-2">
            <label className="label">Use this PO for MIR?</label>
            <div className="flex flex-wrap items-center gap-3">
              {[
                { value: true, label: 'Yes' },
                { value: false, label: 'No' },
              ].map((option) => {
                const active = (form.usedForMir !== false) === option.value
                return (
                  <button
                    key={option.label}
                    type="button"
                    onClick={() => handleFormChange('usedForMir', option.value)}
                    className={`rounded-full border px-5 py-2 text-[14px] font-semibold transition ${
                      active ? 'border-brand-600 bg-brand-600 text-white' : 'border-canvas-300 bg-white text-ink-700 hover:border-canvas-400'
                    }`}
                  >
                    {option.label}
                  </button>
                )
              })}
              <span className="text-[13px] text-ink-500">
                {form.usedForMir !== false ? 'This PO will be listed when creating an MIR.' : 'This PO will not be listed when creating an MIR.'}
              </span>
            </div>
          </div>
          <div>
            <label className="label">Delivery</label>
            <textarea
              className="input min-h-[140px] resize-none py-3"
              value={form.delivery}
              onChange={(event) => handleFormChange('delivery', event.target.value)}
            />
          </div>
          <div>
            <label className="label">Payment Terms</label>
            <textarea
              className="input min-h-[140px] resize-none py-3"
              value={form.payment}
              onChange={(event) => handleFormChange('payment', event.target.value)}
            />
          </div>
          <div>
            <label className="label">Notes</label>
            <textarea className="input min-h-[180px] resize-none py-3" value={form.notes} onChange={(event) => handleFormChange('notes', event.target.value)} />
          </div>
          <div>
            <label className="label">Terms &amp; Conditions (one per line)</label>
            <textarea className="input min-h-[180px] resize-none py-3" value={form.terms} onChange={(event) => handleFormChange('terms', event.target.value)} />
          </div>
        </div>
      </section>
    </div>
  )
}

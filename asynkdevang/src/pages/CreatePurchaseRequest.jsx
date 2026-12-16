import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { CalendarDays, Plus, Save, Search, Trash2 } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import { localDateKey, todayKey } from '../lib/dates'
import { calculatedTotalQty, isCustomTotalQty, prMultiplier } from '../lib/prQuantity'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'https://api.madhuram.enterprises'
const urgencies = ['Low', 'Medium', 'High']

function formatDateInput(value) {
  return localDateKey(value) || todayKey()
}

function createEmptyItemRow() {
  return {
    id: `pr-item-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    source: 'Manual',
    itemNo: '',
    description: '',
    specification: '',
    unit: '',
    quantity: '',
    brand: '',
    place: '',
    multiplier: '',
    totalQty: '',
    totalQtyManual: false,
    inventoryId: null,
    issuedQty: 0,
    boqId: null,
    boqQty: 0,
  }
}

function toNumber(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function normalizeTextKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

function getQuantityLimitKey(item) {
  const itemNo = normalizeTextKey(item?.itemNo || item?.item_no || '')
  let description = normalizeTextKey(item?.description || item?.material_description || item?.item_name || '')
  if (description === '-') description = ''
  if (!itemNo && !description) return ''
  return `${itemNo}|${description}`
}

function extractPrList(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.prs)) return payload.prs
  if (Array.isArray(payload?.purchase_requests)) return payload.purchase_requests
  if (Array.isArray(payload?.data?.prs)) return payload.data.prs
  if (Array.isArray(payload?.data?.purchase_requests)) return payload.data.purchase_requests
  if (Array.isArray(payload?.data)) return payload.data
  if (Array.isArray(payload?.items)) return payload.items
  return []
}

function extractPrItems(record) {
  if (Array.isArray(record?.items)) return record.items
  if (Array.isArray(record?.item_description)) return record.item_description
  if (Array.isArray(record?.pr_items)) return record.pr_items
  if (Array.isArray(record?.line_items)) return record.line_items
  if (Array.isArray(record?.data?.items)) return record.data.items
  return []
}

function normalizeSampleListItem(sample, index) {
  return {
    id: sample?.id || sample?.sample_id || sample?.uuid || `sample-${index + 1}`,
    sampleId: sample?.sample_id || sample?.id || sample?.uuid || `sample-${index + 1}`,
    label:
      sample?.sample_id ||
      sample?.sample_name ||
      sample?.name ||
      `Sample ${index + 1}`,
  }
}

function normalizeSampleDetails(data) {
  const sample = data?.sample || data?.data?.sample || data?.data || data || {}
  const location = sample?.location && typeof sample.location === 'object' ? sample.location : {}
  const itemsSource = Array.isArray(sample?.item_description)
    ? sample.item_description
    : Array.isArray(sample?.items)
      ? sample.items
      : []

  return {
    sampleId: sample?.sample_id || sample?.id || '',
    workOrder: sample?.work_order || sample?.wo_number || '',
    floorNo: location?.floor || sample?.floor || '',
    flatNo: location?.flat_no || sample?.flats || '',
    location:
      location?.coordinates ||
      sample?.site_name ||
      sample?.location_name ||
      sample?.building_name ||
      '',
    remarks: sample?.remarks || '',
    items: itemsSource.map((item, index) => ({
      id: `sample-item-${index + 1}`,
      source: 'Sample',
      itemNo: item?.item_no || item?.item_code || item?.sr_no || '',
      description: item?.description || item?.item_name || '',
      specification: item?.specification || '',
      unit: item?.unit || '',
      quantity: item?.quantity ?? '',
      brand: item?.make || item?.brand_name || '',
      place: item?.place_of_utilisation || item?.place || item?.location || '',
      inventoryId: item?.inventory_id ?? null,
      issuedQty: item?.issued_qty ?? item?.quantity ?? 0,
      boqId: item?.boq_id ?? null,
      boqQty: item?.boq_qty ?? item?.quantity ?? 0,
      totalQtyManual: false,
    })),
  }
}

function normalizePrEditDetails(data, fallbackProjectId, fallbackProjectName) {
  const pr = data?.pr || data?.data?.pr || data?.data || data || {}
  const rawItems = Array.isArray(pr?.items)
    ? pr.items
    : Array.isArray(pr?.item_description)
      ? pr.item_description
      : Array.isArray(pr?.pr_items)
        ? pr.pr_items
        : Array.isArray(pr?.line_items)
          ? pr.line_items
          : []
  // Items are inserted in on-screen order, so pr_item_id keeps the original order.
  const itemsSource = [...rawItems].sort((a, b) => (Number(a?.pr_item_id) || 0) - (Number(b?.pr_item_id) || 0))
  const savedMultiplier = prMultiplier(pr?.floor_no || pr?.floor, pr?.flat_no || pr?.flat)

  return {
    form: {
      projectId: pr?.project_id || fallbackProjectId || '',
      projectName: pr?.project_name || fallbackProjectName || '',
      prNumber: pr?.pr_number || pr?.id || '',
      sampleId: pr?.sample_id || '',
      workOrderNo: pr?.workorder_no || pr?.work_order || pr?.wo_number || '',
      floorNo: pr?.floor_no || pr?.floor || '',
      flatNo: pr?.flat_no || pr?.flat || '',
      mirNo: pr?.mirno || pr?.mir_no || '',
      urgency: pr?.urgency || pr?.priority || 'Medium',
      date: formatDateInput(pr?.date || pr?.created_at),
      approvedBy: pr?.approved_by || pr?.approvedBy || '',
      location: pr?.location || '',
      remarks: pr?.remarks || '',
    },
    items: itemsSource.map((item, index) => {
      const quantity = String(item?.quantity ?? item?.boq_qty ?? item?.req_qty ?? item?.issued_qty ?? '')
      const totalQty = String(item?.req_qty ?? item?.issued_qty ?? item?.quantity ?? '')
      return {
        id: `edit-pr-item-${index + 1}-${Date.now()}`,
        source: item?.inventory_id || item?.issued_qty ? 'Sample' : 'Manual',
        itemNo: item?.item_no || item?.item_code || item?.boq_item_code || '',
        description: item?.material_description || item?.description || item?.item_name || '',
        specification: item?.specification || '',
        unit: item?.unit || item?.uom || '',
        quantity,
        brand: item?.make || item?.brand_name || '',
        place: item?.place_of_utilisation || item?.place || '',
        multiplier: '',
        totalQty,
        totalQtyManual: isCustomTotalQty(quantity, totalQty, savedMultiplier),
        inventoryId: item?.inventory_id ?? null,
        issuedQty: Number(item?.issued_qty ?? item?.req_qty ?? item?.quantity ?? 0),
        boqId: item?.boq_id ?? null,
        boqQty: Number(item?.boq_qty ?? item?.quantity ?? item?.req_qty ?? 0),
        itemName: item?.item_name || '',
        itemCode: item?.item_code || '',
        boqItemCode: item?.boq_item_code || '',
      }
    }),
    raw: pr,
  }
}

function appendCopySuffix(value, fallback) {
  const baseValue = String(value || fallback || '').trim()
  return baseValue ? `${baseValue} (copy)` : 'PR (copy)'
}

export default function CreatePurchaseRequest() {
  const { id, prId } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { projects, authToken, user } = useApp()
  const project = projects.find((entry) => String(entry.id) === String(id))
  const projectName = project?.name || 'Project'
  const duplicateSourcePrId = searchParams.get('sourcePrId') || ''
  const isDuplicateMode = searchParams.get('mode') === 'duplicate' && Boolean(duplicateSourcePrId)
  const isEditMode = Boolean(prId)
  const detailPrId = isEditMode ? prId : duplicateSourcePrId
  const actionLabel = isEditMode ? 'update' : 'create'
  const pageTitle = isEditMode ? 'Edit PR' : isDuplicateMode ? 'Duplicate PR' : 'Create PR'

  const [samples, setSamples] = useState([])
  const [samplesLoading, setSamplesLoading] = useState(false)
  const [sampleDetailsLoading, setSampleDetailsLoading] = useState(false)
  const [prDetailsLoading, setPrDetailsLoading] = useState(false)
  const [pageError, setPageError] = useState('')
  const [saveLoading, setSaveLoading] = useState(false)
  const [itemQuery, setItemQuery] = useState('')
  const [sampleItems, setSampleItems] = useState([])
  const [existingSamplePrs, setExistingSamplePrs] = useState([])
  const [sampleContext, setSampleContext] = useState({ floorNo: '', flatNo: '' })
  const [selectedItemCounts, setSelectedItemCounts] = useState({})
  const [form, setForm] = useState({
    projectId: id || '',
    projectName,
    prNumber: '',
    sampleId: '',
    workOrderNo: '',
    floorNo: '',
    flatNo: '',
    mirNo: '',
    urgency: 'Medium',
    date: formatDateInput(new Date().toISOString()),
    approvedBy: '',
    location: '',
    remarks: '',
  })
  const [prItems, setPrItems] = useState([])

  useEffect(() => {
    if (isEditMode) return
    setForm((current) => ({
      ...current,
      projectId: id || '',
      projectName,
    }))
  }, [id, projectName, isEditMode])

  useEffect(() => {
    const loadSamples = async () => {
      if (!id) return

      setSamplesLoading(true)
      setPageError('')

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

        const sourceSamples = Array.isArray(data)
          ? data
          : data?.samples || data?.data?.samples || data?.data || data?.items || data?.results || []

        setSamples((Array.isArray(sourceSamples) ? sourceSamples : []).map(normalizeSampleListItem))
      } catch (error) {
        setPageError(error.message || 'Unable to load samples.')
        setSamples([])
      } finally {
        setSamplesLoading(false)
      }
    }

    loadSamples()
  }, [id, authToken])

  const loadSampleDetails = async (sampleId, preserveCurrentFields = false) => {
    setForm((current) => ({ ...current, sampleId }))
    if (!sampleId) {
      setSampleItems([])
      setExistingSamplePrs([])
      setSampleContext({ floorNo: '', flatNo: '' })
      if (!preserveCurrentFields) setPrItems([])
      setSelectedItemCounts({})
      return
    }

    setSampleDetailsLoading(true)
    setPageError('')

    try {
      const [sampleResponse, samplePrsResponse] = await Promise.all([
        fetch(`${API_BASE_URL}/api/sample/${sampleId}`, {
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        }),
        fetch(`${API_BASE_URL}/api/pr/sample/${sampleId}`, {
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        }),
      ])

      const [sampleText, samplePrsText] = await Promise.all([sampleResponse.text(), samplePrsResponse.text()])
      const data = sampleText ? JSON.parse(sampleText) : null
      const samplePrsData = samplePrsText ? JSON.parse(samplePrsText) : null

      if (!sampleResponse.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load sample details (${sampleResponse.status}).`)
      }

      if (!samplePrsResponse.ok && samplePrsResponse.status !== 404) {
        throw new Error(samplePrsData?.message || samplePrsData?.detail || `Failed to load sample PRs (${samplePrsResponse.status}).`)
      }

      const sampleDetails = normalizeSampleDetails(data)
      setForm((current) => ({
        ...current,
        sampleId: sampleDetails.sampleId || sampleId,
        workOrderNo: preserveCurrentFields ? current.workOrderNo : current.workOrderNo || sampleDetails.workOrder,
        floorNo: preserveCurrentFields ? current.floorNo : current.floorNo || sampleDetails.floorNo,
        flatNo: preserveCurrentFields ? current.flatNo : current.flatNo || sampleDetails.flatNo,
        location: preserveCurrentFields ? current.location : current.location || sampleDetails.location,
        remarks: preserveCurrentFields ? current.remarks : current.remarks || sampleDetails.remarks,
      }))
      setSampleContext({
        floorNo: sampleDetails.floorNo || '',
        flatNo: sampleDetails.flatNo || '',
      })
      setSampleItems(sampleDetails.items)
      setExistingSamplePrs(samplePrsResponse.status === 404 ? [] : extractPrList(samplePrsData))
      if (!preserveCurrentFields) setPrItems([])
      setSelectedItemCounts({})
      return sampleDetails
    } catch (error) {
      setPageError(error.message || 'Unable to load sample details.')
      setSampleItems([])
      setExistingSamplePrs([])
      setSampleContext({ floorNo: '', flatNo: '' })
      if (!preserveCurrentFields) setPrItems([])
      throw error
    } finally {
      setSampleDetailsLoading(false)
    }
  }

  const handleSampleSelect = async (sampleId) => {
    await loadSampleDetails(sampleId)
  }

  useEffect(() => {
    const loadPrDetails = async () => {
      if (!detailPrId) return

      setPrDetailsLoading(true)
      setPageError('')

      try {
        const response = await fetch(`${API_BASE_URL}/api/pr/${detailPrId}`, {
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })

        const text = await response.text()
        const data = text ? JSON.parse(text) : null

        if (!response.ok) {
          throw new Error(data?.message || data?.detail || `Failed to load PR details (${response.status}).`)
        }

        const normalized = normalizePrEditDetails(data, id, projectName)
        setForm(
          isDuplicateMode
            ? {
                ...normalized.form,
                prNumber: appendCopySuffix(normalized.form.prNumber, normalized.id),
              }
            : normalized.form
        )
        setPrItems(normalized.items)

        if (normalized.form.sampleId) {
          await loadSampleDetails(normalized.form.sampleId, true).catch(() => {})
        }
      } catch (error) {
        setPageError(error.message || 'Unable to load purchase request details.')
      } finally {
        setPrDetailsLoading(false)
      }
    }

    loadPrDetails()
  }, [authToken, detailPrId, id, isDuplicateMode, projectName])

  const updateItem = (rowId, field, value) => {
    setPrItems((current) =>
      current.map((item) => (item.id === rowId ? { ...item, [field]: value } : item))
    )
  }

  const addRow = () => {
    setPrItems((current) => [...current, createEmptyItemRow()])
  }

  const setCustomTotalQty = (rowId, custom) => {
    setPrItems((current) =>
      current.map((item) => {
        if (item.id !== rowId) return item
        if (custom) return { ...item, totalQtyManual: true }
        const totalQty = calculatedTotalQty(item, multiplier)
        return { ...item, totalQtyManual: false, totalQty: String(totalQty), issuedQty: totalQty }
      })
    )
  }

  const removeRow = (rowId) => {
    setPrItems((current) => {
      const next = current.filter((item) => item.id !== rowId)
      return next
    })
  }

  const floors = toNumber(form.floorNo)
  const flats = toNumber(form.flatNo)
  const multiplier = prMultiplier(floors, flats)
  const sampleFloors = toNumber(sampleContext.floorNo)
  const sampleFlats = toNumber(sampleContext.flatNo)
  const sampleMultiplier = sampleFloors && sampleFlats ? sampleFloors * sampleFlats : 0

  useEffect(() => {
    setPrItems((current) =>
      current.map((item) => {
        const qtyPerFlat = toNumber(item.quantity)
        const sampleIssuedQty = toNumber(item.issuedQty)
        const resolvedTotalQty = item.totalQtyManual ? toNumber(item.totalQty) : calculatedTotalQty(item, multiplier)

        return {
          ...item,
          multiplier: qtyPerFlat > 0 && multiplier ? `${flats} x ${floors} = ${multiplier}` : '',
          totalQty: qtyPerFlat > 0 || item.totalQtyManual || (item.source === 'Sample' && sampleIssuedQty > 0) ? String(resolvedTotalQty) : '',
          issuedQty: resolvedTotalQty,
        }
      })
    )
  }, [floors, flats, multiplier])

  const filteredSampleItems = useMemo(() => {
    const query = itemQuery.trim().toLowerCase()
    if (!query) return sampleItems
    return sampleItems.filter((item) =>
      `${item.itemNo} ${item.description} ${item.specification} ${item.unit} ${item.brand} ${item.place || ''}`.toLowerCase().includes(query)
    )
  }, [sampleItems, itemQuery])

  const selectedItems = useMemo(() => {
    if (!itemQuery.trim()) return prItems
    const query = itemQuery.trim().toLowerCase()
    return prItems.filter((item) =>
      `${item.itemNo} ${item.description} ${item.specification} ${item.unit} ${item.brand}`.toLowerCase().includes(query)
    )
  }, [prItems, itemQuery])

  // All PRs of the sample together may not exceed the sample quantity of each item. Items are
  // matched by item no + description (item numbers alone are reused), repeated sample lines are
  // added together, and rows that are not in the sample are not limited. The server applies the
  // same rule when the PR is saved.
  const prQuantityValidationError = useMemo(() => {
    if (!sampleItems.length) return ''

    const availableByKey = new Map()
    sampleItems.forEach((item) => {
      const key = getQuantityLimitKey(item)
      if (!key) return
      availableByKey.set(key, (availableByKey.get(key) || 0) + (Number(item?.issuedQty ?? item?.issued_qty ?? item?.quantity ?? 0) || 0))
    })

    const existingByKey = new Map()
    existingSamplePrs
      .filter((record) => String(record?.id || record?.pr_id || record?.uuid || '') !== String(prId || ''))
      .forEach((record) => {
        extractPrItems(record).forEach((item) => {
          const key = getQuantityLimitKey(item)
          existingByKey.set(key, (existingByKey.get(key) || 0) + (Number(item?.req_qty ?? item?.issued_qty ?? item?.quantity ?? 0) || 0))
        })
      })

    const currentByKey = new Map()
    prItems.forEach((item) => {
      const key = getQuantityLimitKey(item)
      currentByKey.set(key, (currentByKey.get(key) || 0) + (Number(item?.totalQty) || Number(item?.quantity) || 0))
    })

    for (const [key, currentQty] of currentByKey.entries()) {
      if (!availableByKey.has(key)) continue
      const availableQty = availableByKey.get(key)
      const existingQty = existingByKey.get(key) || 0
      if (currentQty + existingQty > availableQty) {
        const row = prItems.find((item) => getQuantityLimitKey(item) === key)
        const label = [row?.itemNo, row?.description].filter(Boolean).join(' ') || 'selected item'
        const remaining = Math.max(0, availableQty - existingQty)
        return `${label} exceeds the sample quantity. Allowed total is ${availableQty}, already used in other PRs is ${existingQty}, so at most ${remaining} can be used here, but this PR has ${currentQty}.`
      }
    }

    return ''
  }, [sampleItems, existingSamplePrs, prItems, prId])

  const addSampleItemToPr = (item) => {
    const qtyPerFlat = Math.max(0, toNumber(item.quantity) || 0)
    const sampleIssuedQty = Math.max(0, toNumber(item.issuedQty) || 0)
    const nextMultiplier = qtyPerFlat > 0 && multiplier ? `${flats} x ${floors} = ${multiplier}` : ''
    const nextTotalQty = qtyPerFlat > 0 ? (multiplier ? qtyPerFlat * multiplier : qtyPerFlat) : sampleIssuedQty

    setPrItems((current) => [
      ...current,
      {
        id: `selected-${item.id}-${Date.now()}`,
        source: 'Sample',
        itemNo: item.itemNo,
        description: item.description,
        specification: item.specification,
        unit: item.unit,
        quantity: String(qtyPerFlat),
        brand: item.brand,
        place: item.place || '',
        multiplier: nextMultiplier,
        totalQty: nextTotalQty > 0 ? String(nextTotalQty) : '',
        totalQtyManual: false,
        inventoryId: item.inventoryId ?? null,
        issuedQty: nextTotalQty,
        boqId: item.boqId ?? null,
        boqQty: qtyPerFlat,
      },
    ])
    setSelectedItemCounts((current) => ({
      ...current,
      [item.id]: (current[item.id] || 0) + qtyPerFlat,
    }))
  }

  const buildValidItems = () =>
    prItems.filter(
      (item) => item.description?.trim() && item.unit?.trim() && (toNumber(item.quantity) > 0 || toNumber(item.totalQty) > 0)
    )

  const buildCreatePayload = (validItems) => ({
    project_id: Number(form.projectId) || 0,
    project_name: form.projectName.trim(),
    sample_id: form.sampleId || '',
    pr_number: form.prNumber.trim(),
    workorder_no: form.workOrderNo.trim(),
    location: form.location.trim(),
    mirno: form.mirNo.trim(),
    urgency: form.urgency,
    floor_no: String(form.floorNo || ''),
    flat_no: String(form.flatNo || ''),
    date: formatDateInput(form.date),
    items: validItems.map((item) => ({
      material_description: item.description?.trim() || '',
      specification: item.specification?.trim() || '',
      unit: item.unit?.trim() || '',
      req_qty: Number(item.totalQty) || Number(item.quantity) || 0,
      quantity: Number(item.quantity) || 0,
      make: item.brand?.trim() || '',
      brand_name: item.brand?.trim() || '',
      place_of_utilisation: item.place?.trim() || '',
      inventory_id: Number(item.inventoryId) || 0,
      issued_qty: Number(item.issuedQty) || Number(item.totalQty) || Number(item.quantity) || 0,
      boq_id: Number(item.boqId) || 0,
      boq_qty: Number(item.boqQty) || Number(item.quantity) || 0,
      item_no: item.itemNo?.trim() || '',
    })),
    user_id: user?.id ? String(user.id) : '',
    user_name: user?.name || '',
  })

  const buildUpdatePayload = (validItems) => ({
    project_id: Number(form.projectId) || 0,
    project_name: form.projectName.trim(),
    pr_number: form.prNumber.trim(),
    workorder_no: form.workOrderNo.trim(),
    location: form.location.trim(),
    mirno: form.mirNo.trim(),
    urgency: form.urgency,
    floor_no: String(form.floorNo || ''),
    flat_no: String(form.flatNo || ''),
    date: formatDateInput(form.date),
    approved_by: form.approvedBy.trim(),
    pr_file_path: '',
    signature_file_path: '',
    sample_id: form.sampleId || '',
    items: validItems.map((item) => ({
      material_description: item.description?.trim() || '',
      specification: item.specification?.trim() || '',
      unit: item.unit?.trim() || '',
      req_qty: Number(item.totalQty) || Number(item.quantity) || 0,
      quantity: Number(item.quantity) || 0,
      make: item.brand?.trim() || '',
      brand_name: item.brand?.trim() || '',
      place_of_utilisation: item.place?.trim() || '',
      item_no: item.itemNo?.trim() || item.description?.trim() || '',
      item_name: item.itemName?.trim() || item.description?.trim() || '',
      item_code: item.itemCode?.trim() || item.itemNo?.trim() || item.description?.trim() || '',
      boq_item_code: item.boqItemCode?.trim() || item.itemCode?.trim() || item.itemNo?.trim() || item.description?.trim() || '',
      inventory_id: Number(item.inventoryId) || 0,
      issued_qty: Number(item.issuedQty) || Number(item.totalQty) || Number(item.quantity) || 0,
      boq_id: Number(item.boqId) || 0,
      boq_qty: Number(item.boqQty) || Number(item.quantity) || 0,
    })),
    user_id: user?.id ? String(user.id) : '',
    user_name: user?.name || '',
  })

  const handleSavePr = async () => {
    const validItems = buildValidItems()

    if (!form.projectId || !form.projectName.trim() || !form.prNumber.trim() || validItems.length === 0) {
      setPageError('Project, PR number, and at least one PR item are required.')
      return
    }

    if (prQuantityValidationError) {
      setPageError(prQuantityValidationError)
      return
    }

    setSaveLoading(true)
    setPageError('')

    try {
      const response = await fetch(isEditMode ? `${API_BASE_URL}/api/pr/${prId}` : `${API_BASE_URL}/api/pr`, {
        method: isEditMode ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(isEditMode ? buildUpdatePayload(validItems) : buildCreatePayload(validItems)),
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.error || data?.message || data?.detail || `Failed to ${actionLabel} PR (${response.status}).`)
      }

      navigate(`/projects/${id}/purchase-requests`)
    } catch (error) {
      setPageError(error.message || `Unable to ${actionLabel} PR.`)
    } finally {
      setSaveLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: projectName, to: `/projects/${id}` },
          { label: 'Purchase Requests', to: `/projects/${id}/purchase-requests` },
          { label: pageTitle },
        ]}
        title={pageTitle}
        description={
          isEditMode
            ? 'Update PR header details and selected items.'
            : isDuplicateMode
              ? 'Review the copied PR details, make changes if needed, and save as a new record.'
              : 'Fill PR header details and load items from a selected sample.'
        }
        actions={
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => navigate(`/projects/${id}/purchase-requests`)} className="btn-secondary">
              Cancel
            </button>
            <button type="button" onClick={handleSavePr} className="btn-primary" disabled={saveLoading || prDetailsLoading}>
              <Save size={15} />
              {saveLoading ? (isEditMode ? 'Updating…' : 'Saving…') : isEditMode ? 'Update PR' : isDuplicateMode ? 'Save Duplicate PR' : 'Save PR'}
            </button>
          </div>
        }
      />

      {pageError && (
        <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {pageError}
        </div>
      )}

      {prDetailsLoading && (
        <div className="mb-5 rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-700">
          Loading purchase request details...
        </div>
      )}

      <div className="card p-7">
        <div>
          <h2 className="text-[20px] font-bold text-ink-950">PR Header</h2>
          <p className="mt-1 text-[15px] text-ink-500">Fill required project details and optional attachments.</p>
        </div>

        <div className="mt-6 grid gap-5 md:grid-cols-2">
          <div>
            <label className="label">Project ID *</label>
            <select
              className="input"
              value={form.projectId}
              onChange={(event) => setForm((current) => ({ ...current, projectId: event.target.value }))}
            >
              <option value={id}>{`${id} - ${projectName}`}</option>
            </select>
          </div>
          <div>
            <label className="label">Project Name *</label>
            <input
              className="input"
              value={form.projectName}
              onChange={(event) => setForm((current) => ({ ...current, projectName: event.target.value }))}
            />
          </div>

          <div>
            <label className="label">PR Number *</label>
            <input
              className="input"
              value={form.prNumber}
              onChange={(event) => setForm((current) => ({ ...current, prNumber: event.target.value }))}
              placeholder="Enter PR number"
            />
          </div>
          <div>
            <label className="label">Sample ID</label>
            <select
              className="input"
              value={form.sampleId}
              onChange={(event) => handleSampleSelect(event.target.value)}
              disabled={samplesLoading}
            >
              <option value="">{samplesLoading ? 'Loading samples...' : 'None'}</option>
              {samples.map((sample) => (
                <option key={sample.id} value={sample.sampleId}>
                  {sample.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="label">Work Order No</label>
            <input
              className="input"
              value={form.workOrderNo}
              onChange={(event) => setForm((current) => ({ ...current, workOrderNo: event.target.value }))}
            />
          </div>
          <div>
            <label className="label">Floor No *</label>
            <input
              className="input"
              value={form.floorNo}
              onChange={(event) => setForm((current) => ({ ...current, floorNo: event.target.value }))}
              placeholder="e.g. 2"
            />
          </div>

          <div>
            <label className="label">Flat No *</label>
            <input
              className="input"
              value={form.flatNo}
              onChange={(event) => setForm((current) => ({ ...current, flatNo: event.target.value }))}
              placeholder="e.g. 7"
            />
          </div>
          <div>
            <label className="label">MIR No</label>
            <input
              className="input"
              value={form.mirNo}
              onChange={(event) => setForm((current) => ({ ...current, mirNo: event.target.value }))}
              placeholder="Optional"
            />
          </div>

          <div>
            <label className="label">Urgency</label>
            <select
              className="input"
              value={form.urgency}
              onChange={(event) => setForm((current) => ({ ...current, urgency: event.target.value }))}
            >
              {urgencies.map((urgency) => (
                <option key={urgency} value={urgency}>
                  {urgency}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Date</label>
            <div className="relative">
              <input
                type="date"
                className="input pr-10"
                value={formatDateInput(form.date)}
                onChange={(event) => setForm((current) => ({ ...current, date: event.target.value }))}
              />
              <CalendarDays size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-500/70" />
            </div>
          </div>

          <div>
            <label className="label">Approved By</label>
            <input
              className="input"
              value={form.approvedBy}
              onChange={(event) => setForm((current) => ({ ...current, approvedBy: event.target.value }))}
            />
          </div>
        </div>

        <div className="mt-5">
          <label className="label">Location</label>
          <input
            className="input"
            value={form.location}
            onChange={(event) => setForm((current) => ({ ...current, location: event.target.value }))}
          />
        </div>

        <div className="mt-5">
          <label className="label">Remarks</label>
          <textarea
            className="input min-h-[110px] resize-none py-3"
            value={form.remarks}
            onChange={(event) => setForm((current) => ({ ...current, remarks: event.target.value }))}
          />
        </div>
      </div>

      <div className="card mt-6 p-7">
        <div>
          <h2 className="text-[20px] font-bold text-ink-950">PR Items</h2>
          <p className="mt-1 text-[15px] text-ink-500">Items can be loaded from a selected sample or entered manually.</p>
        </div>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label className="label">Search Items</label>
            <div className="relative">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-500/70" />
              <input
                className="input pl-10"
                value={itemQuery}
                onChange={(event) => setItemQuery(event.target.value)}
                placeholder="Search by description, make, place, or unit..."
              />
            </div>
          </div>
          <button type="button" onClick={addRow} className="btn-secondary sm:min-w-[140px]">
            <Plus size={16} />
            Add Row
          </button>
        </div>

        {sampleDetailsLoading && (
          <div className="mt-4 rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-700">
            Loading selected sample details...
          </div>
        )}

        <div className="mt-5 overflow-hidden rounded-[22px] border border-canvas-200">
          <div className="border-b border-canvas-200 bg-canvas-50 px-5 py-4">
            <h3 className="text-[16px] font-bold text-ink-950">Sample Item List</h3>
            <p className="mt-1 text-sm text-ink-500">All items from the selected sample. Set quantity and add only the required rows to this PR.</p>
          </div>
          <div className="max-h-[520px] overflow-auto">
            <div className="min-w-[1540px]">
              <div className="grid grid-cols-[100px_110px_minmax(260px,1.5fr)_90px_100px_150px_110px_130px_210px] gap-3 border-b border-canvas-200 bg-canvas-50 px-5 py-4 text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">
                <div>Status</div>
                <div>Item No</div>
                <div>Material Description</div>
                <div>Unit</div>
                <div>Qty / Flat</div>
                <div>Multiplier</div>
                <div>Total Qty</div>
                <div>Brand</div>
                <div className="text-right">Action</div>
              </div>

              {filteredSampleItems.length === 0 ? (
                <div className="px-5 py-12 text-center text-sm text-ink-500">
                  {form.sampleId ? 'No sample items match the current search.' : 'Select a sample to load its items.'}
                </div>
              ) : (
                filteredSampleItems.map((item) => {
                  const fixedQtyPerFlat = Math.max(0, toNumber(item?.quantity) || 0)
                  const issuedTotalQty = Math.max(0, toNumber(item?.issuedQty) || 0)
                  const rowTotalQty =
                    fixedQtyPerFlat > 0
                      ? (sampleMultiplier ? fixedQtyPerFlat * sampleMultiplier : fixedQtyPerFlat)
                      : issuedTotalQty

                  return (
                    <div
                      key={item.id}
                      className="grid grid-cols-[100px_110px_minmax(260px,1.5fr)_90px_100px_150px_110px_130px_210px] gap-3 border-b border-canvas-200 px-5 py-4 last:border-b-0"
                    >
                      <div className="flex items-center">
                        {selectedItemCounts[item.id] ? (
                          <span className="inline-flex rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-700">
                            Selected
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full bg-canvas-100 px-3 py-1 text-sm font-semibold text-ink-500">
                            Available
                          </span>
                        )}
                      </div>
                      <div className="flex items-center text-[15px] font-semibold text-ink-900">{item.itemNo || '—'}</div>
                      <div className="flex items-center text-[15px] leading-6 text-ink-900">{item.description || '—'}</div>
                      <div className="flex items-center text-[15px] text-ink-800">{item.unit || '—'}</div>
                      <div className="flex flex-col justify-center gap-1">
                        <div className="flex h-10 items-center rounded-xl border border-canvas-200 bg-canvas-50 px-3 text-[14px] font-semibold text-ink-900">
                          {fixedQtyPerFlat}
                        </div>
                        <span className="text-xs text-ink-500">Fixed sample qty</span>
                      </div>
                      <div className="flex items-center text-[15px] font-semibold text-ink-800">
                        {fixedQtyPerFlat > 0 && sampleMultiplier ? `${sampleFlats} x ${sampleFloors} = ${sampleMultiplier}` : '—'}
                      </div>
                      <div className="flex items-center text-[15px] font-semibold text-ink-950">{rowTotalQty}</div>
                      <div className="flex items-center text-[15px] text-ink-800">{item.brand || '—'}</div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => addSampleItemToPr(item)}
                          className="inline-flex h-10 min-w-[108px] items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white shadow-sm shadow-brand-500/20 transition hover:bg-brand-600"
                        >
                          <Plus size={15} />
                          Add Item
                        </button>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>

        <div className="mt-5 overflow-hidden rounded-[22px] border border-canvas-200">
          <div className="flex flex-wrap items-center justify-between border-b border-canvas-200 bg-canvas-50 px-5 py-4">
            <div>
              <h3 className="text-[16px] font-bold text-ink-950">Selected PR Items</h3>
              <p className="mt-1 text-sm text-ink-500">Review the final rows that will go into the PR. You can still edit quantity and details here.</p>
            </div>
          </div>

          <div className="max-h-[520px] overflow-auto">
            <div className="min-w-[1560px]">
              <div className="grid grid-cols-[100px_110px_minmax(260px,1.4fr)_200px_90px_110px_160px_110px_140px_80px] gap-3 border-b border-canvas-200 bg-canvas-50 px-5 py-4 text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">
                <div>Source</div>
                <div>Item No</div>
                <div>Material Description</div>
                <div>Specification</div>
                <div>Unit</div>
                <div>Qty / Flat</div>
                <div>Multiplier</div>
                <div>Total Qty</div>
                <div>Brand</div>
                <div className="text-right">Action</div>
              </div>

              {selectedItems.length === 0 ? (
                <div className="px-5 py-12 text-center text-sm text-ink-500">
                  No PR items selected yet. Add rows from the sample list above.
                </div>
              ) : (
                selectedItems.map((item) => (
                  <div
                    key={item.id}
                    className="grid grid-cols-[100px_110px_minmax(260px,1.4fr)_200px_90px_110px_160px_110px_140px_80px] gap-3 border-b border-canvas-200 px-5 py-4 last:border-b-0"
                  >
                    <div className="flex items-center">
                      <span className="inline-flex rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-700">
                        {item.source || 'Manual'}
                      </span>
                    </div>
                    <input
                      className="input h-10 px-3 py-2 text-[14px]"
                      value={item.itemNo}
                      onChange={(event) => updateItem(item.id, 'itemNo', event.target.value)}
                      placeholder="Item no"
                    />
                    <textarea
                      className="input min-h-[74px] resize-none px-3 py-2 text-[14px] leading-5"
                      value={item.description}
                      onChange={(event) => updateItem(item.id, 'description', event.target.value)}
                      placeholder="Description"
                    />
                    <input
                      className="input h-10 px-3 py-2 text-[14px]"
                      value={item.specification}
                      onChange={(event) => updateItem(item.id, 'specification', event.target.value)}
                      placeholder="Specification"
                    />
                    <input
                      className="input h-10 px-3 py-2 text-[14px]"
                      value={item.unit}
                      onChange={(event) => updateItem(item.id, 'unit', event.target.value)}
                      placeholder="Unit"
                    />
                    <input
                      className="input h-10 bg-canvas-50 px-3 py-2 text-[14px] text-ink-500"
                      value={item.quantity}
                      readOnly
                      placeholder="Qty"
                    />
                    <div className="flex flex-col gap-1.5">
                      {item.totalQtyManual && toNumber(item.quantity) > 0 ? (
                        <input
                          className="input h-10 bg-canvas-50 px-3 py-2 text-[14px] text-ink-500"
                          value="Not applied"
                          readOnly
                        />
                      ) : (
                        <input
                          className="input h-10 px-3 py-2 text-[14px]"
                          value={item.multiplier || (multiplier ? `${flats} x ${floors} = ${multiplier}` : '')}
                          onChange={(event) => updateItem(item.id, 'multiplier', event.target.value)}
                          placeholder="Multiplier"
                        />
                      )}
                      {toNumber(item.quantity) > 0 ? (
                        <label className="flex cursor-pointer items-center gap-2 text-[12px] font-medium text-ink-600">
                          <input
                            type="checkbox"
                            checked={Boolean(item.totalQtyManual)}
                            onChange={(event) => setCustomTotalQty(item.id, event.target.checked)}
                          />
                          Custom qty
                        </label>
                      ) : null}
                    </div>
                    <input
                      className="input h-10 px-3 py-2 text-[14px]"
                      value={item.totalQty || ''}
                      onChange={(event) =>
                        setPrItems((current) =>
                          current.map((row) =>
                            row.id === item.id
                              ? {
                                  ...row,
                                  totalQty: event.target.value,
                                  totalQtyManual: true,
                                  issuedQty: Number(event.target.value) || 0,
                                }
                              : row
                          )
                        )
                      }
                      placeholder="Total Qty"
                    />
                    <input
                      className="input h-10 px-3 py-2 text-[14px]"
                      value={item.brand}
                      onChange={(event) => updateItem(item.id, 'brand', event.target.value)}
                      placeholder="Brand"
                    />
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => removeRow(item.id)}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 transition-colors hover:bg-rose-100"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

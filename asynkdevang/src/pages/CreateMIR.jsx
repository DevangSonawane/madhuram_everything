import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ClipboardCheck } from 'lucide-react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import { localDateKey } from '../lib/dates'

const API_BASE_URL = 'https://api.madhuram.enterprises'

const FORMAT_LABELS = {
  lodha: 'Lodha',
  hiranandani: 'Hiranandani',
  rustomjee: 'Rustomjee',
}

const DISCIPLINES = ['Structural / Civil', 'Arch / Finishing', 'Landscape', 'Mechanical', 'Electrical', 'Plumbing', 'Facade', 'Others']
const RESULT_OPTIONS = [
  'Code 1 - Approved - Material can be used',
  'Code 2 - Conditionally approved. Material can be used, Resubmit incorporating comments indicated',
  'Code 3 - Revise & Resubmit. Material may not be used',
  'Code 4 - For information and records only.',
]

function getCurrentDateInputValue() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function normalizeDcItems(payload) {
  const source = payload?.delivery_challan || payload?.dc || payload?.data?.delivery_challan || payload?.data || payload || {}
  const items = Array.isArray(source?.items)
    ? source.items
    : Array.isArray(source?.dc_items)
      ? source.dc_items
      : Array.isArray(source?.line_items)
        ? source.line_items
        : Array.isArray(source?.challan_items)
          ? source.challan_items
          : []

  return items.map((item, index) => ({
    id: String(item?.id || item?.dc_item_id || item?.inventory_id || index + 1),
    print: true,
    srNo: index + 1,
    hsn: item?.hsn || item?.item_code || '',
    itemNo: item?.item_no || item?.boq_item_code || '',
    itemCode: item?.item_no || item?.item_code || item?.boq_item_code || '',
    product: item?.description || item?.item_name || item?.name || '',
    name: item?.name || item?.item_name || '',
    brandName: item?.brand_name || item?.make || item?.brand || '',
    specification: item?.specification || item?.specifications || item?.spec || '',
    uom: item?.unit || item?.uom || item?.UOM || '',
    qty: Number(item?.quantity || item?.qty || item?.issued_qty || 0) || 0,
    rate: Number(item?.price || item?.rate || 0) || 0,
    amount: Number(item?.amount || item?.total || 0) || 0,
    remark: item?.remark || '',
    boqId: Number(item?.boq_id || 0) || 0,
    boqQty: Number(item?.boq_qty || item?.quantity || item?.qty || item?.issued_qty || 0) || 0,
  }))
}

function Field({ label, children, note, className = '' }) {
  return (
    <div className={className}>
      <label className="label">{label}</label>
      {children}
      {note ? <p className="mt-1 text-[12px] text-ink-400">{note}</p> : null}
    </div>
  )
}

function TextField({ label, placeholder = '', value, type = 'text', className = '', note, onChange, readOnly = false, name }) {
  return (
    <Field label={label} className={className} note={note}>
      {onChange ? (
        <input className="input h-10 text-[13px]" name={name} type={type} value={value ?? ''} onChange={onChange} placeholder={placeholder} readOnly={readOnly} />
      ) : (
        <input className="input h-10 text-[13px]" name={name} type={type} defaultValue={value ?? ''} placeholder={placeholder} readOnly={readOnly} />
      )}
    </Field>
  )
}

function SelectField({ label, options = [], className = '', note, value, onChange, placeholder }) {
  return (
    <Field label={label} className={className} note={note}>
      <select className="input h-10 text-[13px]" value={value ?? ''} onChange={onChange}>
        <option value="">{placeholder || `Select ${label.toLowerCase()}`}</option>
        {options.map((option) => (
          <option key={option.value ?? option} value={option.value ?? option}>
            {option.label ?? option}
          </option>
        ))}
      </select>
    </Field>
  )
}

function RadioBoolean({ label, name, yesLabel = 'Yes', noLabel = 'No' }) {
  return (
    <Field label={label}>
      <div className="flex gap-5 pt-1 text-[13px] text-ink-700">
        <label className="inline-flex items-center gap-2">
          <input type="radio" name={name} value="yes" />
          <span>{yesLabel}</span>
        </label>
        <label className="inline-flex items-center gap-2">
          <input type="radio" name={name} value="no" />
          <span>{noLabel}</span>
        </label>
      </div>
    </Field>
  )
}

function toIsoDateTime(value) {
  if (!value) return ''
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}

function boolFromRadio(value) {
  if (value === 'yes') return true
  if (value === 'no') return false
  return ''
}

function normalizeInputDate(value) {
  return value ? localDateKey(String(value).trim()) : ''
}

function normalizeRadioValue(value) {
  if (value === true) return 'yes'
  if (value === false) return 'no'
  const text = String(value ?? '').trim().toLowerCase()
  if (['yes', 'true', 'approved'].includes(text)) return 'yes'
  if (['no', 'false', 'rejected'].includes(text)) return 'no'
  return ''
}

function setNamedElementValue(formElement, name, value) {
  const field = formElement?.elements?.namedItem(name)
  if (!field) return

  if (typeof RadioNodeList !== 'undefined' && field instanceof RadioNodeList) {
    Array.from(field).forEach((node) => {
      node.checked = String(node.value) === String(value)
    })
    return
  }

  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) {
    field.value = value ?? ''
  }
}

function setNamedCheckboxes(formElement, name, values = []) {
  const wanted = new Set((Array.isArray(values) ? values : []).map((value) => String(value)))
  const field = formElement?.elements?.namedItem(name)
  if (!field) return

  if (typeof RadioNodeList !== 'undefined' && field instanceof RadioNodeList) {
    Array.from(field).forEach((node) => {
      node.checked = wanted.has(String(node.value))
    })
    return
  }

  if (field instanceof HTMLInputElement) {
    field.checked = wanted.has(String(field.value))
  }
}

function upsertOption(options, option) {
  if (!option?.value) return options
  const exists = options.some((entry) => String(entry.value) === String(option.value))
  if (exists) return options
  return [...options, option]
}

function pruneEmpty(value) {
  if (Array.isArray(value)) {
    const next = value
      .map((entry) => pruneEmpty(entry))
      .filter((entry) => entry !== undefined)
    return next.length ? next : undefined
  }

  if (value && typeof value === 'object') {
    const next = Object.entries(value).reduce((acc, [key, entry]) => {
      const normalized = pruneEmpty(entry)
      if (normalized !== undefined) acc[key] = normalized
      return acc
    }, {})
    return Object.keys(next).length ? next : undefined
  }

  if (value === '' || value == null || value === false) return undefined
  return value
}

function normalizeMirDetailItems(source) {
  const items = Array.isArray(source?.items)
    ? source.items
    : Array.isArray(source?.mir_items)
      ? source.mir_items
      : []

  return items.map((item, index) => ({
    id: String(item?.id || item?.mir_item_id || item?.inventory_id || index + 1),
    print: item?.include_in_mir !== false,
    srNo: Number(item?.srno || item?.sr_no || index + 1) || index + 1,
    hsn: item?.hsn || item?.item_code || '',
    itemNo: item?.item_no || item?.boq_item_code || '',
    itemCode: item?.item_code || item?.item_no || item?.boq_item_code || '',
    product: item?.description || item?.item_name || item?.name || '',
    name: item?.name || item?.item_name || '',
    brandName: item?.brand_name || item?.make || item?.brand || '',
    specification: item?.specification || item?.specifications || item?.spec || '',
    uom: item?.uom || item?.unit || item?.UOM || '',
    qty: Number(item?.qty || item?.quantity || item?.issued_qty || 0) || 0,
    rate: Number(item?.rate || item?.price || 0) || 0,
    amount: Number(item?.amount || item?.total || 0) || 0,
    remark: item?.remark || '',
    boqId: Number(item?.boq_id || 0) || 0,
    boqQty: Number(item?.boq_qty || item?.qty || item?.quantity || item?.issued_qty || 0) || 0,
  }))
}

function extractMirDetailSource(payload) {
  return payload?.mir || payload?.data?.mir || payload?.data || payload || {}
}

function extractPoSampleId(payload) {
  const source = payload?.purchase_order || payload?.po || payload?.data?.purchase_order || payload?.data || payload || {}
  return String(
    source?.sample_id ||
      source?.sampleId ||
      source?.sample?.sample_id ||
      source?.sample?.id ||
      source?.sample_details?.sample_id ||
      source?.sample_details?.id ||
      ''
  )
}

function extractMirEditDefaults(source) {
  const contractorPart = source?.contractor_part || {}
  const lodhaPmc = source?.lodha_pmc || {}
  const inspectionReports = lodhaPmc?.inspection_reports || {}
  const signOffs = lodhaPmc?.sign_offs || {}
  const distribution = lodhaPmc?.distribution || {}
  const notes = source?.notes || {}
  const closeOut = source?.close_out || {}

  return {
    fields: {
      mir_submitted_to: source?.request_submission?.submitted_to || source?.received_by_name || '',
      approval_reference_no: contractorPart?.approval_ref_no || notes?.material_submittal_ref || '',
      previous_quantity: contractorPart?.previous_qty || '',
      current_qty: contractorPart?.current_qty || notes?.quantity_delivered || '',
      cumulative_qty: contractorPart?.cumulative_qty || '',
      boq_reference: contractorPart?.boq_reference || notes?.specification_ref || '',
      manufacturer_country: contractorPart?.manufacturer_country || notes?.manufacturer || notes?.source_country || '',
      supplier: contractorPart?.supplier || '',
      delivery_note_number: contractorPart?.delivery_note_number || '',
      receipt_date: normalizeInputDate(contractorPart?.receipt_date || notes?.delivery_date || ''),
      storage_location: contractorPart?.storage_location || source?.storage_location || source?.location || '',
      field_test_compliance: contractorPart?.field_test_compliance_note || '',
      third_party_test_contractor_scope: contractorPart?.third_party_test_contractor_compliance_note || '',
      third_party_test_lodha_scope: contractorPart?.third_party_test_lodha_compliance_note || '',
      contractor_name: contractorPart?.contractor_name || source?.mir_raised_by_name || '',
      contractor_signature: contractorPart?.contractor_signature || source?.mir_raised_by_date_signature || '',
      contractor_date: normalizeInputDate(contractorPart?.contractor_date || source?.received_by_date_signature || ''),
      civil_project_manager_sign: signOffs?.civil_project_manager || source?.issued_by_name || '',
      civil_quality_manager_sign: signOffs?.civil_quality_manager || '',
      facade_manager_sign: signOffs?.facade_manager || '',
      landscape_architect_sign: signOffs?.landscape_architect || '',
      mep_manager_sign: signOffs?.mep_manager || '',
      comments: lodhaPmc?.comments || source?.inspection_engineer_comments || closeOut?.action_taken || '',
      inspection_result: lodhaPmc?.result_code || source?.approval_code || closeOut?.status || '',
      result_name: lodhaPmc?.result_name || source?.checked_by_client_representative || closeOut?.checked_by || '',
      result_signature: lodhaPmc?.result_signature || source?.checked_by_date_signature || '',
      result_date: normalizeInputDate(lodhaPmc?.result_date || source?.issued_by_date_signature || closeOut?.date_signature || ''),
      distribution: distribution?.lodha ? 'lodha' : distribution?.contractor ? 'contractor' : '',
      distribution_others: distribution?.others || '',
      template_ref: source?.template_ref || '',
      template_revision: source?.template_revision || source?.revision || '',
      template_date: source?.template_date || '',
    },
    radios: {
      material_submittal_approved: normalizeRadioValue(contractorPart?.material_submittal_approved),
      mtc_delivered: normalizeRadioValue(contractorPart?.test_certificate_delivered),
      physical_damage: normalizeRadioValue(inspectionReports?.physical_damage),
      delivery_note_details_correct: normalizeRadioValue(inspectionReports?.delivery_note_correct),
      conform_approved_material_submittal: normalizeRadioValue(inspectionReports?.conform_approved_submittal),
      mtc_delivered_with_material: normalizeRadioValue(inspectionReports?.mtc_delivered),
      field_test_results_comply: normalizeRadioValue(inspectionReports?.field_test_compliance),
      third_party_test_contractor_scope_check: normalizeRadioValue(inspectionReports?.third_party_contractor_scope),
      third_party_test_lodha_scope_check: normalizeRadioValue(inspectionReports?.third_party_lodha_scope),
    },
    disciplines: Array.isArray(source?.request_submission?.discipline) ? source.request_submission.discipline : [],
  }
}

export default function CreateMIR() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { projects, authToken, user } = useApp()
  const project = projects.find((entry) => String(entry.id) === String(id))
  const projectName = project?.name || 'Project'
  const formatKey = searchParams.get('format') || 'lodha'
  const mirId = searchParams.get('mirId') || ''
  const isDuplicateMode = searchParams.get('mode') === 'duplicate' && Boolean(mirId)
  const isEditMode = searchParams.get('mode') === 'edit' && Boolean(mirId)
  const shouldLoadMirDetail = Boolean(mirId) && (isEditMode || isDuplicateMode)
  const preselectedChallanId = searchParams.get('challanId') || ''
  const preselectedPoId = searchParams.get('poId') || ''
  const formatLabel = FORMAT_LABELS[formatKey] || 'Lodha'
  const actionLabel = isEditMode ? 'update' : 'create'
  const todayInputValue = getCurrentDateInputValue()
  const formRef = useRef(null)
  const prefillHandledRef = useRef(false)
  const [poOptions, setPoOptions] = useState([])
  const [challanOptions, setChallanOptions] = useState([])
  const [challanItems, setChallanItems] = useState([])
  const [loadingError, setLoadingError] = useState('')
  const [editLoading, setEditLoading] = useState(false)
  const [challanLoading, setChallanLoading] = useState(false)
  const [selectedFiles, setSelectedFiles] = useState([])
  const [saveLoading, setSaveLoading] = useState(false)
  const [fieldDefaults, setFieldDefaults] = useState({})
  const [form, setForm] = useState({
    projectName,
    projectCode: '',
    clientName: formatLabel,
    pmc: '',
    contractor: '',
    vendorCode: '',
    poId: '',
    sampleId: '',
    challanId: '',
    mirReferenceNo: '',
    materialCode: '',
    inspectionDate: todayInputValue,
    clientSubmissionDate: todayInputValue,
    projectId: String(id),
  })

  const appendCopySuffix = (value, fallback = 'MIR') => {
    const baseValue = String(value || fallback).trim()
    return baseValue ? `${baseValue} (copy)` : 'MIR (copy)'
  }

  useEffect(() => {
    setForm((current) => ({
      ...current,
      projectName,
      clientName: formatLabel,
      projectId: String(id),
    }))
  }, [projectName, formatLabel, id])

  useEffect(() => {
    const loadOptions = async () => {
      if (!id) return

      setLoadingError('')

      try {
        const [poResponse, dcResponse] = await Promise.all([
          fetch(`${API_BASE_URL}/api/po/project/${id}`, {
            headers: {
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
          }),
          fetch(`${API_BASE_URL}/api/dc/project/${id}`, {
            headers: {
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
          }),
        ])

        const [poText, dcText] = await Promise.all([poResponse.text(), dcResponse.text()])
        const poData = poText ? JSON.parse(poText) : null
        const dcData = dcText ? JSON.parse(dcText) : null

        if (!poResponse.ok && poResponse.status !== 404) {
          throw new Error(poData?.message || poData?.detail || `Failed to load project POs (${poResponse.status}).`)
        }

        if (!dcResponse.ok && dcResponse.status !== 404) {
          throw new Error(dcData?.message || dcData?.detail || `Failed to load project challans (${dcResponse.status}).`)
        }

        const poSource = Array.isArray(poData)
          ? poData
          : poData?.purchase_orders || poData?.pos || poData?.data?.purchase_orders || poData?.data || poData?.items || []
        const dcSource = Array.isArray(dcData)
          ? dcData
          : dcData?.delivery_challans || dcData?.dcs || dcData?.dc || dcData?.data?.delivery_challans || dcData?.data || dcData?.items || []

        // POs marked "not for MIR" on the Create PO screen are left out, with their challans.
        const allPos = Array.isArray(poSource) ? poSource : []
        const nonMirPoIds = new Set(
          allPos.filter((entry) => entry?.used_for_mir === false).map((entry) => String(entry?.po_id ?? entry?.id ?? '')),
        )

        setPoOptions(
          allPos.filter((entry) => entry?.used_for_mir !== false).map((entry, index) => {
            const idValue = String(entry?.id || entry?.po_id || entry?.purchase_order_id || index + 1)
            const poNo = entry?.po_no || entry?.po_number || entry?.order_no || entry?.number || `PO-${idValue}`
            return { value: idValue, label: poNo }
          }),
        )

        setChallanOptions(
          (Array.isArray(dcSource) ? dcSource : [])
            .filter((entry) => !nonMirPoIds.has(String(entry?.po_id ?? '')))
            .map((entry, index) => {
            const idValue = String(entry?.id || entry?.dc_id || entry?.challan_id || index + 1)
            const challanNo = entry?.challan_no || entry?.dc_no || entry?.challan_number || entry?.dc_number || entry?.number || `DC-${idValue}`
            return { value: idValue, label: challanNo }
          }),
        )
      } catch (error) {
        setLoadingError(error.message || 'Unable to load MIR dropdown options.')
        setPoOptions([])
        setChallanOptions([])
      }
    }

    loadOptions()
  }, [id, authToken])

  const loadPoLinkedSample = async (poId) => {
    if (!poId) {
      setForm((current) => ({ ...current, sampleId: '' }))
      return
    }

    try {
      const response = await fetch(`${API_BASE_URL}/api/po/${poId}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load purchase order details (${response.status}).`)
      }

      const sampleIdValue = extractPoSampleId(data)
      setForm((current) => ({
        ...current,
        poId: String(poId),
        sampleId: sampleIdValue,
      }))
    } catch (error) {
      setLoadingError(error.message || 'Unable to load purchase order details.')
      setForm((current) => ({
        ...current,
        poId: String(poId),
        sampleId: '',
      }))
    }
  }

  const loadChallanDetails = async (challanId, providedPoId = '') => {
    setForm((current) => ({
      ...current,
      challanId,
      poId: providedPoId || current.poId,
    }))
    setChallanItems([])

    if (!challanId) return

    setChallanLoading(true)
    setLoadingError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/dc/${challanId}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load challan detail (${response.status}).`)
      }

      const detail = data?.delivery_challan || data?.dc || data?.data?.delivery_challan || data?.data || data || {}
      const derivedPoId =
        providedPoId ||
        detail?.po_id ||
        detail?.purchase_order_id ||
        detail?.po?.id ||
        detail?.purchase_order?.id ||
        ''

      setForm((current) => ({
        ...current,
        challanId,
        poId: derivedPoId ? String(derivedPoId) : current.poId,
      }))
      setChallanItems(normalizeDcItems(data))
      if (derivedPoId) {
        await loadPoLinkedSample(String(derivedPoId))
      }
    } catch (error) {
      setLoadingError(error.message || 'Unable to load challan detail.')
      setChallanItems([])
    } finally {
      setChallanLoading(false)
    }
  }

  useEffect(() => {
    if (isEditMode) return
    if (prefillHandledRef.current) return
    if (!preselectedChallanId) return
    if (!challanOptions.length) return

    const challanExists = challanOptions.some((option) => String(option.value) === String(preselectedChallanId))
    if (!challanExists) return

    prefillHandledRef.current = true
    loadChallanDetails(String(preselectedChallanId), String(preselectedPoId || ''))
  }, [challanOptions, isEditMode, preselectedChallanId, preselectedPoId])

  useEffect(() => {
    if (!formRef.current) return
    const formElement = formRef.current

    Object.entries(fieldDefaults.fields || {}).forEach(([name, value]) => {
      setNamedElementValue(formElement, name, value)
    })

    Object.entries(fieldDefaults.radios || {}).forEach(([name, value]) => {
      if (value) setNamedElementValue(formElement, name, value)
    })

    DISCIPLINES.forEach((discipline) => {
      const checkboxName = `discipline_${discipline}`
      const field = formElement.elements.namedItem(checkboxName)
      if (field instanceof HTMLInputElement) {
        field.checked = Array.isArray(fieldDefaults.disciplines) && fieldDefaults.disciplines.includes(discipline)
      }
    })
  }, [fieldDefaults])

  useEffect(() => {
    const loadMirDetail = async () => {
      if (!shouldLoadMirDetail) return

      setEditLoading(true)
      setLoadingError('')

      try {
        const response = await fetch(`${API_BASE_URL}/api/mir/${mirId}`, {
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })

        const text = await response.text()
        const data = text ? JSON.parse(text) : null

        if (!response.ok) {
          throw new Error(data?.message || data?.detail || `Failed to load MIR (${response.status}).`)
        }

        const source = extractMirDetailSource(data)
        const poIdValue = source?.po_id ? String(source.po_id) : ''
        const challanIdValue =
          source?.challan_id || source?.dc_id || source?.delivery_challan_id ? String(source?.challan_id || source?.dc_id || source?.delivery_challan_id) : ''
        const challanLabel = source?.challan_no || source?.challan_number || source?.challan_invoice_no || ''
        const poLabel = source?.purchase_order_no || source?.po_no || source?.order_no || (poIdValue ? `PO-${poIdValue}` : '')

        setForm((current) => ({
          ...current,
          projectName: source?.project_name || current.projectName,
          projectCode: source?.project_code || current.projectCode,
          clientName: source?.client_name || current.clientName,
          pmc: source?.pmc || current.pmc,
          contractor: source?.contractor || current.contractor,
          vendorCode: source?.vendor_code || current.vendorCode,
          poId: poIdValue || current.poId,
          sampleId:
            String(source?.sample_id || source?.sampleId || source?.sample?.sample_id || source?.sample?.id || '') || current.sampleId,
          challanId: challanIdValue || current.challanId,
          mirReferenceNo: isDuplicateMode
            ? appendCopySuffix(source?.mir_refrence_no || source?.mir_reference_no, `MIR-${mirId}`)
            : source?.mir_refrence_no || source?.mir_reference_no || current.mirReferenceNo,
          materialCode: source?.material_code || source?.material_to_inspect || current.materialCode,
          inspectionDate: normalizeInputDate(source?.inspection_date_time || source?.inspection_date || current.inspectionDate) || current.inspectionDate,
          clientSubmissionDate: normalizeInputDate(source?.client_submission_date || current.clientSubmissionDate) || current.clientSubmissionDate,
          projectId: String(source?.project_id || current.projectId || id),
        }))

        if (poIdValue && poLabel) {
          setPoOptions((current) => upsertOption(current, { value: poIdValue, label: poLabel }))
        }

        if (challanIdValue && challanLabel) {
          setChallanOptions((current) => upsertOption(current, { value: challanIdValue, label: challanLabel }))
        }

        const mirItems = normalizeMirDetailItems(source)
        if (mirItems.length) {
          setChallanItems(mirItems)
        } else if (challanIdValue) {
          await loadChallanDetails(challanIdValue, poIdValue)
        } else if (poIdValue) {
          await loadPoLinkedSample(poIdValue)
        }

        setFieldDefaults(extractMirEditDefaults(source))
      } catch (error) {
        setLoadingError(error.message || 'Unable to load MIR details.')
      } finally {
        setEditLoading(false)
      }
    }

    loadMirDetail()
  }, [authToken, id, isDuplicateMode, mirId, shouldLoadMirDetail])

  const handleFieldChange = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }))
  }

  const handlePoChange = async (event) => {
    const poId = event.target.value
    setLoadingError('')
    setForm((current) => ({
      ...current,
      poId,
      sampleId: '',
    }))
    await loadPoLinkedSample(poId)
  }

  const handleChallanItemChange = (rowId, key, value) => {
    setChallanItems((current) => current.map((item) => (item.id === rowId ? { ...item, [key]: value } : item)))
  }

  const handleFilesChange = (event) => {
    setSelectedFiles(Array.from(event.target.files || []))
  }

  const handleChallanChange = async (event) => {
    const challanId = event.target.value
    await loadChallanDetails(challanId)
  }

  const handleSaveMir = async () => {
    if (!authToken) return
    if (formatKey === 'rustomjee') {
      setLoadingError(`Rustomjee MIR ${actionLabel} API is not configured yet.`)
      return
    }

    const formElement = formRef.current
    if (!formElement) return
    const formData = new FormData(formElement)
    const disciplines = DISCIPLINES.filter((discipline) => formData.get(`discipline_${discipline}`) === 'on')
    const selectedChallan = challanOptions.find((entry) => entry.value === form.challanId)
    const items = challanItems
      .filter((item) => Boolean(item.print))
      .map((item) => ({
        srno: item.srNo,
        hsn: item.hsn || '',
        item_code: item.itemCode || '',
        item_no: item.itemNo || item.itemCode || '',
        description: item.product || '',
        name: item.name || '',
        brand_name: item.brandName || '',
        specification: item.specification || '',
        qty: Number(item.qty || 0) || 0,
        uom: item.uom || '',
        UOM: item.uom || '',
        rate: Number(item.rate || 0) || 0,
        Rate: Number(item.rate || 0) || 0,
        amount: Number(item.amount || 0) || 0,
        Amount: Number(item.amount || 0) || 0,
        remark: item.remark || '',
        inspected: false,
        include_in_mir: true,
        boq_id: Number(item.boqId || 0) || 0,
        boq_qty: Number(item.boqQty || 0) || 0,
      }))

    const commonPayload = {
      project_name: form.projectName,
      project_code: form.projectCode,
      client_name: form.clientName,
      ...(form.pmc ? { pmc: form.pmc } : {}),
      ...(form.contractor ? { contractor: form.contractor } : {}),
      ...(form.vendorCode ? { vendor_code: form.vendorCode } : {}),
      ...(form.poId ? { po_id: Number(form.poId || 0) || form.poId } : {}),
      ...(form.sampleId ? { sample_id: form.sampleId } : {}),
      ...(selectedChallan?.label ? { challan_no: selectedChallan.label } : {}),
      mir_refrence_no: form.mirReferenceNo,
      ...(form.materialCode ? { material_code: form.materialCode } : {}),
      ...(form.inspectionDate ? { inspection_date_time: toIsoDateTime(form.inspectionDate) } : {}),
      ...(form.clientSubmissionDate ? { client_submission_date: form.clientSubmissionDate } : {}),
      ...(selectedFiles.length ? { refrence_docs_attached: selectedFiles.map((file) => ({ file_name: file.name, file_url: '' })) } : {}),
      project_id: Number(form.projectId || id),
      mir_submited: true,
      items,
      user_id: user?.id ? String(user.id) : '',
      user_name: user?.name || '',
    }

    const lodhaPayload = pruneEmpty({
      ...commonPayload,
      request_submission: pruneEmpty({
        submitted_to: formData.get('mir_submitted_to'),
        discipline: disciplines,
      }),
      contractor_part: pruneEmpty({
        material_submittal_approved: formData.get('material_submittal_approved'),
        approval_ref_no: formData.get('approval_reference_no'),
        previous_qty: formData.get('previous_quantity'),
        current_qty: formData.get('current_qty'),
        cumulative_qty: formData.get('cumulative_qty'),
        boq_reference: formData.get('boq_reference'),
        manufacturer_country: formData.get('manufacturer_country'),
        supplier: formData.get('supplier'),
        delivery_note_number: formData.get('delivery_note_number'),
        receipt_date: formData.get('receipt_date'),
        storage_location: formData.get('storage_location'),
        test_certificate_delivered: formData.get('mtc_delivered'),
        field_test_compliance_note: formData.get('field_test_compliance'),
        third_party_test_contractor_compliance_note: formData.get('third_party_test_contractor_scope'),
        third_party_test_lodha_compliance_note: formData.get('third_party_test_lodha_scope'),
        contractor_name: formData.get('contractor_name'),
        contractor_signature: formData.get('contractor_signature'),
        contractor_date: formData.get('contractor_date'),
      }),
      lodha_pmc: pruneEmpty({
        inspection_reports: pruneEmpty({
          physical_damage: formData.get('physical_damage'),
          delivery_note_correct: formData.get('delivery_note_details_correct'),
          conform_approved_submittal: formData.get('conform_approved_material_submittal'),
          mtc_delivered: formData.get('mtc_delivered_with_material'),
          field_test_compliance: formData.get('field_test_results_comply'),
          third_party_contractor_scope: formData.get('third_party_test_contractor_scope_check'),
          third_party_lodha_scope: formData.get('third_party_test_lodha_scope_check'),
        }),
        sign_offs: pruneEmpty({
          civil_project_manager: formData.get('civil_project_manager_sign'),
          civil_quality_manager: formData.get('civil_quality_manager_sign'),
          facade_manager: formData.get('facade_manager_sign'),
          landscape_architect: formData.get('landscape_architect_sign'),
          mep_manager: formData.get('mep_manager_sign'),
        }),
        comments: formData.get('comments'),
        result_code: formData.get('inspection_result'),
        result_name: formData.get('result_name'),
        result_signature: formData.get('result_signature'),
        result_date: formData.get('result_date'),
        distribution: pruneEmpty({
          lodha: formData.get('distribution') === 'lodha' ? true : undefined,
          contractor: formData.get('distribution') === 'contractor' ? true : undefined,
          others: formData.get('distribution_others'),
        }),
      }),
      template_ref: formData.get('template_ref'),
      template_revision: formData.get('template_revision'),
      template_date: formData.get('template_date'),
    })

    const hiranandaniPayload = pruneEmpty({
      ...commonPayload,
      control_form: '',
      revision: formData.get('template_revision'),
      location: formData.get('storage_location'),
      material_to_inspect: form.materialCode || undefined,
      storage_location: formData.get('storage_location'),
      attachments: selectedFiles.length ? selectedFiles.map((file) => file.name).join(', ') : undefined,
      notes: pruneEmpty({
        manufacturer: formData.get('manufacturer_country'),
        purchase_order_no: poOptions.find((entry) => entry.value === form.poId)?.label,
        delivery_date: formData.get('receipt_date'),
        challan_invoice_no: selectedChallan?.label,
        material_submittal_ref: formData.get('approval_reference_no'),
        source_country: formData.get('manufacturer_country'),
        specification_ref: formData.get('boq_reference'),
        quantity_delivered: formData.get('current_qty'),
      }),
      material_rows: challanItems.map((item) => ({
        material: item.product || '',
        size: '',
        quantity: String(item.qty || ''),
        unit: item.uom || '',
      })),
      mir_raised_by_name: formData.get('contractor_name'),
      mir_raised_by_date_signature: formData.get('contractor_signature'),
      received_by_name: formData.get('mir_submitted_to'),
      received_by_date_signature: formData.get('contractor_date'),
      inspection_engineer_comments: formData.get('comments'),
      approval_code: formData.get('inspection_result'),
      checked_by_client_representative: formData.get('result_name'),
      checked_by_date_signature: formData.get('result_signature'),
      issued_by_name: formData.get('civil_project_manager_sign'),
      issued_by_date_signature: formData.get('result_date'),
      close_out: pruneEmpty({
        action_taken: formData.get('comments'),
        checked_by: formData.get('result_name'),
        status: formData.get('inspection_result'),
        date_signature: formData.get('result_date'),
      }),
    })

    const endpoint =
      formatKey === 'lodha'
        ? isEditMode
          ? `/api/mir/lodha/${mirId}`
          : '/api/mir/lodha'
        : isEditMode
          ? `/api/mir/hiranandani/${mirId}`
          : '/api/mir/hiranandani'
    const payload = formatKey === 'lodha' ? lodhaPayload : hiranandaniPayload

    setSaveLoading(true)
    setLoadingError('')

    try {
      const response = await fetch(`${API_BASE_URL}${endpoint}`, {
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
        throw new Error(data?.message || data?.detail || `Failed to ${actionLabel} MIR (${response.status}).`)
      }

      navigate(`/projects/${id}/mir`)
    } catch (error) {
      setLoadingError(error.message || `Unable to ${actionLabel} MIR.`)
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
          { label: 'Mir', to: `/projects/${id}/mir` },
          { label: isEditMode ? 'Edit' : isDuplicateMode ? 'Duplicate' : 'New' },
        ]}
        title={isEditMode ? 'Edit MIR' : isDuplicateMode ? 'Duplicate MIR' : 'Create MIR'}
        description={
          isEditMode
            ? 'Update the material inspection report details and save the changes.'
            : isDuplicateMode
              ? 'Review the copied MIR details, make changes if needed, and save as a new record.'
              : 'Configure the material inspection report details before saving.'
        }
        actions={
          <button type="button" onClick={() => navigate(`/projects/${id}/mir`)} className="btn-secondary">
            <ArrowLeft size={15} />
            Back to MIR
          </button>
        }
      />

      <form
        ref={formRef}
        onSubmit={(event) => {
          event.preventDefault()
          handleSaveMir()
        }}
        className="card p-6"
      >
        {loadingError ? <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{loadingError}</div> : null}
        {editLoading ? <div className="mb-5 rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-700">Loading MIR details...</div> : null}

        <div className="flex flex-col gap-4 border-b border-canvas-200 pb-5 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-[22px] font-bold text-ink-950">{formatLabel} MIR Format</h2>
            <p className="mt-1 text-[14px] text-ink-500">The selected client format is locked for this MIR draft.</p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-full bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-800">
            <ClipboardCheck size={16} />
            Format: {formatLabel}
          </div>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <TextField label="Project Name" name="project_name" value={form.projectName} onChange={handleFieldChange('projectName')} />
          <TextField label="Project Code" name="project_code" value={form.projectCode} onChange={handleFieldChange('projectCode')} />
          <TextField label="Client Name" name="client_name" value={form.clientName} onChange={handleFieldChange('clientName')} readOnly />
          <TextField label="PMC" name="pmc" value={form.pmc} onChange={handleFieldChange('pmc')} />
          <TextField label="Contractor" name="contractor" value={form.contractor} onChange={handleFieldChange('contractor')} />
          <TextField label="Vendor Code" name="vendor_code" value={form.vendorCode} onChange={handleFieldChange('vendorCode')} />
          <SelectField label="PO ID" options={poOptions} value={form.poId} onChange={handlePoChange} placeholder="Select PO ID" />
          <TextField label="Sample ID" name="sample_id" value={form.sampleId} readOnly />
          <SelectField
            label="Challan No"
            options={challanOptions}
            value={form.challanId}
            onChange={handleChallanChange}
            note="Showing challans without MIR. Used challans are hidden."
            placeholder="Select challan no"
          />
          <TextField label="MIR Reference No *" name="mir_reference_no" value={form.mirReferenceNo} onChange={handleFieldChange('mirReferenceNo')} />
          <TextField label="Material Code" name="material_code" value={form.materialCode} onChange={handleFieldChange('materialCode')} />
          <TextField label="Inspection Date" name="inspection_date" type="date" value={form.inspectionDate} onChange={handleFieldChange('inspectionDate')} />
          <TextField label="Client Submission Date" name="client_submission_date" type="date" value={form.clientSubmissionDate} onChange={handleFieldChange('clientSubmissionDate')} />
          <TextField label="Project ID" name="project_id" value={form.projectId} className="md:col-span-2" onChange={handleFieldChange('projectId')} readOnly />
        </div>

        <div className="mt-6 border-t border-canvas-200 pt-5">
          <h3 className="text-[14px] font-semibold text-ink-900">Lodha Request Submission</h3>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <TextField label="MIR Submitted To" name="mir_submitted_to" />
          </div>

          <div className="mt-5">
            <label className="label">Discipline</label>
            <div className="grid gap-3 pt-1 text-[13px] text-ink-700 md:grid-cols-4">
              {DISCIPLINES.map((discipline) => (
                <label key={discipline} className="inline-flex items-center gap-2">
                  <input type="checkbox" name={`discipline_${discipline}`} />
                  <span>{discipline}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-6 border-t border-canvas-200 pt-5">
          <h3 className="text-[14px] font-semibold text-ink-900">Part A: By the Contractor</h3>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <RadioBoolean label="Material Submittal Approved" name="material_submittal_approved" />
            <TextField label="Approval Reference No" name="approval_reference_no" />
            <TextField label="Previous Quantity" name="previous_quantity" />
            <TextField label="Current Qty" name="current_qty" />
            <TextField label="Cumulative Qty" name="cumulative_qty" />
            <TextField label="BOQ Reference" name="boq_reference" />
            <TextField label="Manufacturer - Country of Origin" name="manufacturer_country" />
            <TextField label="Supplier" name="supplier" />
            <TextField label="Supplied Quantity and Delivery Note Number" name="delivery_note_number" />
            <TextField label="Date of Receipt of Material On Site" name="receipt_date" type="date" />
            <TextField label="Storage Location" name="storage_location" />
            <RadioBoolean label="MTC Delivered" name="mtc_delivered" />
          </div>

          <div className="mt-4">
            <Field label="Field Test Compliance">
              <textarea name="field_test_compliance" className="input min-h-[70px] resize-none py-3 text-[13px]" />
            </Field>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Field label="Third Party Test is Under Contractor Scope">
              <textarea name="third_party_test_contractor_scope" className="input min-h-[62px] resize-none py-3 text-[13px]" />
            </Field>
            <Field label="Third Party Test Under Lodha Scope">
              <textarea name="third_party_test_lodha_scope" className="input min-h-[62px] resize-none py-3 text-[13px]" />
            </Field>
            <TextField label="Contractor Name" name="contractor_name" />
            <TextField label="Contractor Signature" name="contractor_signature" />
            <TextField label="Contractor Date" name="contractor_date" type="date" />
          </div>
        </div>

        <div className="mt-6 border-t border-canvas-200 pt-5">
          <h3 className="text-[14px] font-semibold text-ink-900">Part B: Lodha/PMC</h3>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <RadioBoolean label="Physical Damage" name="physical_damage" />
            <RadioBoolean label="Delivery Note Details Correct" name="delivery_note_details_correct" />
            <RadioBoolean label="Conform with Approved Material Submittal" name="conform_approved_material_submittal" />
            <RadioBoolean label="MTC Delivered with Material" name="mtc_delivered_with_material" />
            <RadioBoolean label="Field Test Results Comply" name="field_test_results_comply" />
            <RadioBoolean label="Third Party Test Contractor Scope" name="third_party_test_contractor_scope_check" />
            <RadioBoolean label="Third Party Test Lodha Scope" name="third_party_test_lodha_scope_check" />
            <TextField label="Civil Project Manager Sign" name="civil_project_manager_sign" />
            <TextField label="Civil Quality Manager Sign" name="civil_quality_manager_sign" />
            <TextField label="Facade Manager Sign" name="facade_manager_sign" />
            <TextField label="Landscape Architect Sign" name="landscape_architect_sign" />
            <TextField label="MEP Manager Sign" name="mep_manager_sign" />
          </div>

          <div className="mt-4">
            <Field label="Comments">
              <textarea name="comments" className="input min-h-[82px] resize-none py-3 text-[13px]" />
            </Field>
          </div>

          <div className="mt-4">
            <label className="label">Inspection Result</label>
            <div className="space-y-2 pt-1 text-[13px] text-ink-700">
              {RESULT_OPTIONS.map((option) => (
                <label key={option} className="flex items-start gap-2">
                  <input type="radio" name="inspection_result" value={option} className="mt-0.5" />
                  <span>{option}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <TextField label="Result Name" name="result_name" />
            <TextField label="Result Signature" name="result_signature" />
            <TextField label="Result Date" name="result_date" type="date" />
          </div>
        </div>

        <div className="mt-6 border-t border-canvas-200 pt-5">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Distribution">
              <div className="flex flex-wrap gap-5 pt-1 text-[13px] text-ink-700">
                <label className="inline-flex items-center gap-2">
                  <input type="radio" name="distribution" value="lodha" />
                  <span>Lodha</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="radio" name="distribution" value="contractor" />
                  <span>Contractor</span>
                </label>
                <input name="distribution_others" className="input h-10 w-[180px] text-[13px]" placeholder="Others" />
              </div>
            </Field>
            <div />
            <TextField label="Template Ref" name="template_ref" />
            <TextField label="Template Revision" name="template_revision" />
            <TextField label="Template Date" name="template_date" />
          </div>
        </div>

        <div className="mt-6 rounded-[18px] border border-canvas-200">
          <div className="border-b border-canvas-200 px-4 py-4">
            <h3 className="text-[14px] font-semibold text-ink-900">Item Preview</h3>
            <p className="mt-1 text-[12px] text-ink-500">Review the challan items here, edit the fields if needed, and tick the items you want to print in the MIR.</p>
          </div>
          <div className="overflow-auto">
            <table className="min-w-full border-collapse">
              <thead>
                <tr className="bg-canvas-50">
                  <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold text-ink-500">Print</th>
                  <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold text-ink-500">Sr No</th>
                  <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold text-ink-500">Item Code</th>
                  <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold text-ink-500">Product</th>
                  <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold text-ink-500">Name</th>
                  <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold text-ink-500">Specification</th>
                  <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold text-ink-500">Brand Name</th>
                  <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold text-ink-500">UOM</th>
                </tr>
              </thead>
              <tbody>
                {challanLoading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-[13px] text-ink-500">
                      Loading challan items...
                    </td>
                  </tr>
                ) : challanItems.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-[13px] text-ink-500">
                      No challan items selected.
                    </td>
                  </tr>
                ) : (
                  challanItems.map((item) => (
                    <tr key={item.id}>
                      <td className="border-b border-canvas-200 px-4 py-3">
                        <label className="inline-flex items-center gap-2 text-[13px] text-ink-700">
                          <input type="checkbox" checked={Boolean(item.print)} onChange={(event) => handleChallanItemChange(item.id, 'print', event.target.checked)} />
                          <span>Print</span>
                        </label>
                      </td>
                      <td className="border-b border-canvas-200 px-4 py-3 text-[13px] text-ink-800">{item.srNo}</td>
                      <td className="border-b border-canvas-200 px-4 py-3">
                        <input className="input h-10 w-[92px] text-[13px]" value={item.itemCode} onChange={(event) => handleChallanItemChange(item.id, 'itemCode', event.target.value)} />
                      </td>
                      <td className="border-b border-canvas-200 px-4 py-3">
                        <input className="input h-10 min-w-[420px] text-[13px]" value={item.product} onChange={(event) => handleChallanItemChange(item.id, 'product', event.target.value)} />
                      </td>
                      <td className="border-b border-canvas-200 px-4 py-3">
                        <input className="input h-10 min-w-[220px] text-[13px]" placeholder="Name" value={item.name} onChange={(event) => handleChallanItemChange(item.id, 'name', event.target.value)} />
                      </td>
                      <td className="border-b border-canvas-200 px-4 py-3">
                        <input className="input h-10 min-w-[260px] text-[13px]" placeholder="Specification" value={item.specification} onChange={(event) => handleChallanItemChange(item.id, 'specification', event.target.value)} />
                      </td>
                      <td className="border-b border-canvas-200 px-4 py-3">
                        <input className="input h-10 min-w-[170px] text-[13px]" placeholder="Brand Name" value={item.brandName} onChange={(event) => handleChallanItemChange(item.id, 'brandName', event.target.value)} />
                      </td>
                      <td className="border-b border-canvas-200 px-4 py-3">
                        <input className="input h-10 w-[88px] text-[13px]" value={item.uom} onChange={(event) => handleChallanItemChange(item.id, 'uom', event.target.value)} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-6 rounded-[18px] border border-canvas-200">
          <div className="border-b border-canvas-200 px-4 py-4">
            <h3 className="text-[14px] font-semibold text-ink-900">Uploaded Files</h3>
            <p className="mt-1 text-[12px] text-ink-500">Upload one or more reference files for this MIR. They will be stored with the request and can be reopened later.</p>
          </div>
          <div className="p-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="btn-secondary cursor-pointer px-4 py-2 text-[13px]">
                Choose Files
                <input type="file" multiple className="hidden" onChange={handleFilesChange} />
              </label>
              <span className="text-[12px] text-ink-400">{selectedFiles.length ? `${selectedFiles.length} file(s) attached` : 'No files attached yet'}</span>
            </div>
            <div className="mt-4 rounded-[14px] border border-dashed border-canvas-300 px-4 py-4 text-[13px] text-ink-500">
              {selectedFiles.length ? selectedFiles.map((file) => file.name).join(', ') : 'No uploaded files yet.'}
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button type="button" onClick={() => navigate(`/projects/${id}/mir`)} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" className="btn-primary" disabled={saveLoading}>
            {saveLoading ? (isEditMode ? 'Updating...' : 'Creating...') : isEditMode ? 'Update MIR' : isDuplicateMode ? 'Save Duplicate MIR' : 'Create MIR'}
          </button>
        </div>
      </form>
    </div>
  )
}

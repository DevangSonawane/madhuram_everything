import React, { useMemo, useState } from 'react'
import { ArrowLeft, Plus, Save, Trash2 } from 'lucide-react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'

const API_BASE_URL = 'https://api.madhuram.enterprises'

const FORMAT_LABELS = {
  lodha: 'Lodha',
  hiranandani: 'Hiranandani',
  rustomjee: 'Rustomjee',
}

const STATUS_OPTIONS = ['DRAFT', 'SUBMITTED', 'UNDER_INSPECTION', 'APPROVED', 'REJECTED', 'RESUBMITTED', 'CLOSED']
const YES_NO_NA_OPTIONS = ['Yes', 'No', 'N/A']
const QUANTITY_UNITS = ['Nos', 'Sq.m', 'RMT', 'Kg', 'Set']
const DISCIPLINES = ['Civil', 'MEP', 'Plumbing', 'Electrical', 'Fire Fighting', 'Architectural']
const INSPECTION_CODES = [
  'CODE_1 - Work may proceed',
  'CODE_2 - Conditionally approved',
  'CODE_3 - Revise and resubmit',
  'CODE_4 - For information and records only',
]

const DISCIPLINE_VALUES = {
  Civil: 'STRUCTURAL_CIVIL',
  MEP: 'MEP',
  Plumbing: 'PLUMBING',
  Electrical: 'ELECTRICAL',
  'Fire Fighting': 'MECHANICAL',
  Architectural: 'ARCH_FINISHING',
}

const ATTACHMENT_VALUES = {
  Yes: 'YES',
  No: 'NO',
  'N/A': 'NA',
}

const INSPECTION_CODE_VALUES = {
  'CODE_1 - Work may proceed': 'CODE_1',
  'CODE_2 - Conditionally approved': 'CODE_2',
  'CODE_3 - Revise and resubmit': 'CODE_3',
  'CODE_4 - For information and records only': 'CODE_4',
}

const ALLOWED_VALUES = {
  discipline: ['SURVEYING', 'STRUCTURAL_CIVIL', 'MECHANICAL', 'ARCH_FINISHING', 'ELECTRICAL', 'LANDSCAPE', 'PLUMBING', 'FACADE', 'OTHERS', 'ID'],
  status: ['DRAFT', 'SUBMITTED', 'UNDER_INSPECTION', 'APPROVED', 'REJECTED', 'RESUBMITTED', 'CLOSED'],
  attachments: ['YES', 'NO', 'NA'],
  inspection_code: {
    CODE_1: 'Work may proceed',
    CODE_2: 'Conditionally approved. Work may proceed and resubmit incorporating comments',
    CODE_3: 'Revise and Resubmit. Work may NOT proceed',
    CODE_4: 'For information and records only. Work may proceed',
  },
}

function toNumber(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

function createEmptyShaftRow(index = 0) {
  return {
    id: `shaft-${Date.now()}-${index}`,
    shaftNo: index + 1,
    staffId: '',
    staffName: '',
    staffNumber: '',
  }
}

function readListPayload(payload, keys = []) {
  if (Array.isArray(payload)) return payload
  for (const key of keys) {
    const value = payload?.[key]
    if (Array.isArray(value)) return value
  }
  if (Array.isArray(payload?.data)) return payload.data
  for (const key of keys) {
    const value = payload?.data?.[key]
    if (Array.isArray(value)) return value
  }
  return []
}

function resolveProjectCode(source) {
  return source?.project_code || source?.code || source?.project?.project_code || source?.project?.code || ''
}

function normalizePoOption(entry, index) {
  const resolvedId = entry?.id || entry?.po_id || entry?.purchase_order_id || index + 1
  const poNo = entry?.po_no || entry?.po_number || entry?.order_no || entry?.number || `PO-${resolvedId}`
  return {
    value: String(resolvedId),
    label: String(poNo),
  }
}

function normalizeMirOption(entry, index) {
  const resolvedId = entry?.id || entry?.mir_id || index + 1
  const mirNo = entry?.mir_reference_no || entry?.mir_refrence_no || entry?.reference_no || entry?.mir_no || `MIR-${resolvedId}`
  return {
    value: String(resolvedId),
    label: String(mirNo),
  }
}

function normalizeSampleOption(entry, index) {
  const resolvedId = entry?.id || entry?.sample_id || index + 1
  const sampleId = entry?.sample_id || entry?.id || `SAMPLE-${resolvedId}`
  return {
    value: String(sampleId),
    label: String(sampleId),
  }
}

function normalizeSampleDetails(payload) {
  const source = payload?.sample || payload?.data?.sample || payload?.data || payload || {}
  const itemsSource = Array.isArray(source?.item_description)
    ? source.item_description
    : Array.isArray(source?.items)
      ? source.items
      : []

  return {
    sampleId: source?.sample_id || '',
    buildingName: source?.building_name || '',
    siteName: source?.site_name || '',
    location: {
      block: source?.location?.block || '',
      wing: source?.location?.wing || '',
      floor: source?.location?.floor || '',
      flatNo: source?.location?.flat_no || '',
      coordinates: source?.location?.coordinates || '',
    },
    workDone: source?.work_done || '',
    items: itemsSource.map((item, index) => ({
      id: String(item?.id || item?.inventory_id || item?.boq_id || `${item?.item_no || index + 1}-${index}`),
      srNo: item?.sr_no || index + 1,
      itemNo: item?.item_no || item?.boq_item_code || '-',
      itemCode: item?.item_code || item?.hsn || '-',
      description: item?.description || item?.item_name || '-',
      specification: item?.specification || '-',
      unit: item?.unit || '-',
      quantity: Number(item?.issued_qty ?? item?.quantity ?? item?.qty ?? 0) || 0,
      brandName: item?.brand_name || '-',
      boqId: Number(item?.boq_id || 0) || 0,
      boqQty: Number(item?.boq_issued_qty ?? item?.boq_qty ?? item?.issued_qty ?? item?.quantity ?? item?.qty ?? 0) || 0,
    })),
  }
}

function extractPoAutofill(source, fallbackProjectName, fallbackClientName) {
  return {
    poId: String(source?.id || source?.po_id || source?.purchase_order_id || ''),
    sampleId: source?.sample_id || fallbackProjectName?.sampleId || 'Select sample',
    projectName: source?.project_name || source?.project?.project_name || source?.project?.name || fallbackProjectName,
    projectCode: resolveProjectCode(source),
    clientEmployer: source?.company_name || source?.client_name || source?.client?.name || fallbackClientName,
    contractor: source?.contact_person || source?.contractor || '',
    vendorCode: source?.vendor_code || source?.vendor?.vendor_code || source?.vendor?.id || '',
    materialCode:
      source?.items?.[0]?.hsn ||
      source?.items?.[0]?.item_code ||
      source?.po_items?.[0]?.hsn ||
      source?.po_items?.[0]?.item_code ||
      '',
    workOrderNo: source?.order_no || source?.workorder_no || source?.work_order_no || '',
  }
}

function extractMirAutofill(source, fallbackProjectName, fallbackClientName) {
  return {
    mirId: String(source?.id || source?.mir_id || ''),
    poId: source?.po_id ? String(source.po_id) : '',
    sampleId: source?.sample_id || 'Select sample',
    projectName: source?.project_name || source?.project?.project_name || source?.project?.name || fallbackProjectName,
    projectCode: resolveProjectCode(source),
    clientEmployer: source?.client_name || fallbackClientName,
    pmcEngineer: source?.pmc || source?.pmc_engineer || '',
    contractor: source?.contractor || '',
    vendorCode: source?.vendor_code || '',
    materialCode: source?.material_code || source?.items?.[0]?.item_code || '',
    workOrderNo: source?.work_order_no || source?.workorder_no || '',
    itrReferenceNo: source?.mir_reference_no || source?.mir_refrence_no || '',
    submittedTo: source?.request_submission?.submitted_to || '',
  }
}

function TextField({ label, value, onChange, placeholder, type = 'text', textarea = false, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-2 block text-[13px] font-semibold tracking-[0.01em] text-ink-500">{label}</span>
      {textarea ? (
        <textarea
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          className="input min-h-[124px] rounded-[16px] border-canvas-300 px-4 py-3 text-[14px] placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
        />
      ) : (
        <input
          type={type}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          className="input h-[52px] rounded-[16px] border-canvas-300 px-4 text-[14px] placeholder:text-ink-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
        />
      )}
    </label>
  )
}

function SelectField({ label, value, onChange, options, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-2 block text-[13px] font-semibold tracking-[0.01em] text-ink-500">{label}</span>
      <select
        value={value}
        onChange={onChange}
        className="input h-[52px] rounded-[16px] border-canvas-300 px-4 text-[14px] focus:border-brand-500 focus:ring-2 focus:ring-brand-100"
      >
        {options.map((option) => (
          <option key={typeof option === 'object' ? option.value : option} value={typeof option === 'object' ? option.value : option}>
            {typeof option === 'object' ? option.label : option}
          </option>
        ))}
      </select>
    </label>
  )
}

function OptionPills({ label, value, options, onChange, className = '' }) {
  return (
    <div className={className}>
      <span className="mb-2 block text-[13px] font-semibold tracking-[0.01em] text-ink-500">{label}</span>
      <div className="flex flex-wrap gap-2.5">
        {options.map((option) => {
          const active = value === option
          return (
            <button
              key={option}
              type="button"
              onClick={() => onChange(option)}
              className={`rounded-[16px] border px-4 py-2.5 text-[13px] font-semibold transition ${
                active
                  ? 'border-brand-500 bg-brand-500 text-white shadow-[0_10px_24px_rgba(67,97,238,0.16)]'
                  : 'border-canvas-300 bg-white text-ink-900 hover:border-brand-300 hover:bg-brand-50'
              }`}
            >
              {option}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function SectionCard({ title, description, children }) {
  return (
    <section className="card overflow-hidden">
      <div className="border-b border-canvas-200 bg-canvas-50/60 px-6 py-5 md:px-7">
        <h2 className="text-[20px] font-bold tracking-[-0.03em] text-ink-950">{title}</h2>
        {description ? <p className="mt-1.5 text-[14px] text-ink-500">{description}</p> : null}
      </div>
      <div className="p-6 md:p-7">{children}</div>
    </section>
  )
}

function SoftPanel({ title, subtitle, action, children }) {
  return (
    <div className="rounded-[20px] border border-canvas-200 bg-canvas-50/40 p-5">
      {(title || action) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title ? <h3 className="text-[16px] font-bold text-ink-950">{title}</h3> : null}
            {subtitle ? <p className="mt-1 text-[13px] text-ink-500">{subtitle}</p> : null}
          </div>
          {action}
        </div>
      )}
      {children}
    </div>
  )
}

function ClearanceRow({ title, value, onFieldChange }) {
  return (
    <div className="rounded-[18px] border border-canvas-200 bg-canvas-50/35 p-5">
      <h3 className="text-[17px] font-bold text-ink-950">{title}</h3>
      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <TextField label="Name" value={value.name} onChange={(event) => onFieldChange('name', event.target.value)} />
        <TextField label="Date" value={value.date} onChange={(event) => onFieldChange('date', event.target.value)} />
        <TextField
          label="Designation"
          value={value.designation}
          onChange={(event) => onFieldChange('designation', event.target.value)}
        />
        <TextField
          label="Signature"
          value={value.signature}
          onChange={(event) => onFieldChange('signature', event.target.value)}
        />
        <TextField
          label="Comments"
          value={value.comments}
          onChange={(event) => onFieldChange('comments', event.target.value)}
        />
      </div>
    </div>
  )
}

function SignoffRow({ title, value, onFieldChange }) {
  return (
    <div className="rounded-[18px] border border-canvas-200 bg-canvas-50/35 p-5">
      <h3 className="text-[17px] font-bold text-ink-950">{title}</h3>
      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <TextField label="Name" value={value.name} onChange={(event) => onFieldChange('name', event.target.value)} />
        <TextField
          label="Signature"
          value={value.signature}
          onChange={(event) => onFieldChange('signature', event.target.value)}
        />
        <TextField label="Date" value={value.date} onChange={(event) => onFieldChange('date', event.target.value)} />
      </div>
    </div>
  )
}

export default function CreateITR() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { projects, authToken, user } = useApp()
  const project = projects.find((entry) => String(entry.id) === String(id))
  const projectName = project?.name || 'Project'

  const formatKey = (searchParams.get('format') || 'lodha').toLowerCase()
  const formatLabel = useMemo(() => FORMAT_LABELS[formatKey] || 'Lodha', [formatKey])

  const [form, setForm] = useState({
    poId: '',
    mirId: '',
    sampleId: 'Select sample',
    projectName: project?.name || '',
    projectCode: '',
    clientEmployer: formatLabel,
    pmcEngineer: '',
    contractor: '',
    vendorCode: '',
    materialCode: '',
    workOrderNo: '',
    itrReferenceNo: '',
    revisionNo: '',
    submissionDateTime: '',
    inspectionDateTime: '',
    submittedTo: '',
    submittedBy: '',
    workflowStatus: 'DRAFT',
    towerBlockRef: '',
    floorLevel: '',
    gridReference: '',
    roomAreaRef: '',
    previousQty: '',
    currentQty: '',
    quantityUnit: 'Select unit',
    descriptionOfWork: '',
    discipline: 'Select discipline',
    drawingAttached: 'Yes',
    testCertificatesAttached: 'Yes',
    methodStatementAttached: 'Yes',
    checklistAttached: 'Yes',
    jointMeasurementAttached: 'Yes',
    specificDrawingReferenceNo: '',
    contractorComments: '',
    readyInspectionDate: '',
    readyInspectionTime: '',
    signedBy: '',
    lodhaComments: '',
    inspectionCode: 'CODE_1 - Work may proceed',
  })

  const [clearances, setClearances] = useState({
    mep: { name: '', date: '', designation: '', signature: '', comments: '' },
    surveyor: { name: '', date: '', designation: '', signature: '', comments: '' },
    interface: { name: '', date: '', designation: '', signature: '', comments: '' },
  })

  const [signoffs, setSignoffs] = useState({
    civil: { name: '', signature: '', date: '' },
    mep: { name: '', signature: '', date: '' },
    tower: { name: '', signature: '', date: '' },
    qaa: { name: '', signature: '', date: '' },
  })
  const [poOptions, setPoOptions] = useState([])
  const [mirOptions, setMirOptions] = useState([])
  const [sampleOptions, setSampleOptions] = useState([{ value: 'Select sample', label: 'Select sample' }])
  const [loadingError, setLoadingError] = useState('')
  const [loadingOptions, setLoadingOptions] = useState(false)
  const [loadingPoDetail, setLoadingPoDetail] = useState(false)
  const [loadingMirDetail, setLoadingMirDetail] = useState(false)
  const [loadingSampleDetail, setLoadingSampleDetail] = useState(false)
  const [sampleDetails, setSampleDetails] = useState(null)
  const [shaftRows, setShaftRows] = useState([])
  const [saveLoading, setSaveLoading] = useState(false)

  const updateField = (key, value) => setForm((current) => ({ ...current, [key]: value }))
  const updateClearance = (group, key, value) =>
    setClearances((current) => ({ ...current, [group]: { ...current[group], [key]: value } }))
  const updateSignoff = (group, key, value) =>
    setSignoffs((current) => ({ ...current, [group]: { ...current[group], [key]: value } }))

  const addShaftRow = () => {
    setShaftRows((current) => [...current, createEmptyShaftRow(current.length)])
  }

  const updateShaftRow = (rowId, key, value) => {
    setShaftRows((current) => current.map((row) => (row.id === rowId ? { ...row, [key]: value } : row)))
  }

  const removeShaftRow = (rowId) => {
    setShaftRows((current) => current.filter((row) => row.id !== rowId))
  }

  React.useEffect(() => {
    setForm((current) => ({
      ...current,
      projectName: project?.name || current.projectName,
      clientEmployer: current.clientEmployer || formatLabel,
    }))
  }, [project?.name, formatLabel])

  React.useEffect(() => {
    if (!id) return

    const loadOptions = async () => {
      setLoadingOptions(true)
      setLoadingError('')

      try {
        const [poResponse, mirResponse, sampleResponse] = await Promise.all([
          fetch(`${API_BASE_URL}/api/po/project/${id}`, {
            headers: {
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
          }),
          fetch(`${API_BASE_URL}/api/mir/project/${id}`, {
            headers: {
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
          }),
          fetch(`${API_BASE_URL}/api/sample/project/${id}`, {
            headers: {
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
          }),
        ])

        const [poText, mirText, sampleText] = await Promise.all([poResponse.text(), mirResponse.text(), sampleResponse.text()])
        const poData = poText ? JSON.parse(poText) : null
        const mirData = mirText ? JSON.parse(mirText) : null
        const sampleData = sampleText ? JSON.parse(sampleText) : null

        if (!poResponse.ok && poResponse.status !== 404) {
          throw new Error(poData?.message || poData?.detail || `Failed to load project POs (${poResponse.status}).`)
        }

        if (!mirResponse.ok && mirResponse.status !== 404) {
          throw new Error(mirData?.message || mirData?.detail || `Failed to load project MIRs (${mirResponse.status}).`)
        }

        if (!sampleResponse.ok && sampleResponse.status !== 404) {
          throw new Error(sampleData?.message || sampleData?.detail || `Failed to load project samples (${sampleResponse.status}).`)
        }

        const poSource = readListPayload(poData, ['purchase_orders', 'pos', 'po', 'items'])
        const mirSource = readListPayload(mirData, ['mirs', 'mir', 'items'])
        const sampleSource = readListPayload(sampleData, ['samples', 'sample', 'items'])

        setPoOptions((Array.isArray(poSource) ? poSource : []).map(normalizePoOption))
        setMirOptions((Array.isArray(mirSource) ? mirSource : []).map(normalizeMirOption))
        setSampleOptions([
          { value: 'Select sample', label: 'Select sample' },
          ...(Array.isArray(sampleSource) ? sampleSource : []).map(normalizeSampleOption),
        ])
      } catch (error) {
        setLoadingError(error.message || 'Unable to load PO and MIR options.')
        setPoOptions([])
        setMirOptions([])
        setSampleOptions([{ value: 'Select sample', label: 'Select sample' }])
      } finally {
        setLoadingOptions(false)
      }
    }

    loadOptions()
  }, [id, authToken])

  const handlePoChange = async (event) => {
    const poId = event.target.value
    updateField('poId', poId)

    if (!poId) return

    setLoadingPoDetail(true)
    setLoadingError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/po/${poId}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load PO detail (${response.status}).`)
      }

      const source = data?.purchase_order || data?.po || data?.data?.purchase_order || data?.data || data || {}
      const nextValues = extractPoAutofill(source, projectName, formatLabel)

      setForm((current) => ({
        ...current,
        poId,
        sampleId: nextValues.sampleId || current.sampleId,
        projectName: nextValues.projectName || current.projectName,
        projectCode: nextValues.projectCode || current.projectCode,
        clientEmployer: nextValues.clientEmployer || current.clientEmployer,
        contractor: nextValues.contractor || current.contractor,
        vendorCode: nextValues.vendorCode || current.vendorCode,
        materialCode: nextValues.materialCode || current.materialCode,
        workOrderNo: nextValues.workOrderNo || current.workOrderNo,
      }))
    } catch (error) {
      setLoadingError(error.message || 'Unable to load PO details.')
    } finally {
      setLoadingPoDetail(false)
    }
  }

  const handleMirChange = async (event) => {
    const mirId = event.target.value
    updateField('mirId', mirId)

    if (!mirId) return

    setLoadingMirDetail(true)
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
        throw new Error(data?.message || data?.detail || `Failed to load MIR detail (${response.status}).`)
      }

      const source = data?.mir || data?.data?.mir || data?.data || data || {}
      const nextValues = extractMirAutofill(source, projectName, formatLabel)

      setForm((current) => ({
        ...current,
        mirId,
        poId: nextValues.poId || current.poId,
        sampleId: nextValues.sampleId || current.sampleId,
        projectName: nextValues.projectName || current.projectName,
        projectCode: nextValues.projectCode || current.projectCode,
        clientEmployer: nextValues.clientEmployer || current.clientEmployer,
        pmcEngineer: nextValues.pmcEngineer || current.pmcEngineer,
        contractor: nextValues.contractor || current.contractor,
        vendorCode: nextValues.vendorCode || current.vendorCode,
        materialCode: nextValues.materialCode || current.materialCode,
        workOrderNo: nextValues.workOrderNo || current.workOrderNo,
        itrReferenceNo: current.itrReferenceNo || nextValues.itrReferenceNo || '',
        submittedTo: nextValues.submittedTo || current.submittedTo,
      }))
    } catch (error) {
      setLoadingError(error.message || 'Unable to load MIR details.')
    } finally {
      setLoadingMirDetail(false)
    }
  }

  const handleSampleChange = async (event) => {
    const sampleId = event.target.value
    updateField('sampleId', sampleId)
    setSampleDetails(null)

    if (!sampleId || sampleId === 'Select sample') return

    setLoadingSampleDetail(true)
    setLoadingError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/sample/${sampleId}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load sample details (${response.status}).`)
      }

      const nextSample = normalizeSampleDetails(data)
      setSampleDetails(nextSample)
      setShaftRows((current) =>
        current.length
          ? current
          : [
              {
                ...createEmptyShaftRow(0),
                shaftNo: 1,
                staffName: nextSample.location.block || nextSample.buildingName || '',
                staffNumber: nextSample.location.floor || '',
              },
            ],
      )
      setForm((current) => ({
        ...current,
        sampleId: nextSample.sampleId || sampleId,
        towerBlockRef: current.towerBlockRef || nextSample.location.block || nextSample.buildingName || '',
        floorLevel: current.floorLevel || nextSample.location.floor || '',
        roomAreaRef: current.roomAreaRef || nextSample.location.flatNo || '',
        descriptionOfWork: current.descriptionOfWork || nextSample.workDone || nextSample.items.map((item) => item.description).filter(Boolean).join(', '),
      }))
    } catch (error) {
      setLoadingError(error.message || 'Unable to load sample details.')
      setSampleDetails(null)
    } finally {
      setLoadingSampleDetail(false)
    }
  }

  const handleSubmitItr = async () => {
    if (!id || !authToken) return

    const workItems = Array.isArray(sampleDetails?.items)
      ? sampleDetails.items.map((item) => ({
          item_description: item.description || '',
          size: item.specification && item.specification !== '-' ? item.specification : '',
          quantity: toNumber(item.quantity),
          unit: item.unit && item.unit !== '-' ? item.unit : '',
          boq_id: toNumber(item.boqId),
          boq_qty: toNumber(item.boqQty || item.quantity),
        }))
      : []

    const nextShaftDetails = shaftRows
      .filter((row) => row.shaftNo || row.staffId || row.staffName || row.staffNumber)
      .map((row, index) => ({
        shaft_no: toNumber(row.shaftNo) || index + 1,
        staff_id: toNumber(row.staffId) || index + 1,
        staff_name: row.staffName || '',
        staff_number: row.staffNumber || '',
      }))

    const payload = {
      project_id: toNumber(id),
      po_id: toNumber(form.poId),
      mir_id: toNumber(form.mirId),
      sample_id: form.sampleId && form.sampleId !== 'Select sample' ? form.sampleId : '',
      user_id: user?.id ? String(user.id) : '',
      user_name: user?.name || '',
      project_info: {
        project_name: form.projectName || '',
        project_code: form.projectCode || '',
        client_employer: form.clientEmployer || '',
        pmc_engineer: form.pmcEngineer || '',
        contractor: form.contractor || '',
        vendor_code: form.vendorCode || '',
        material_code: form.materialCode || '',
        work_order_no: form.workOrderNo || '',
      },
      itr_header: {
        itr_ref_no: form.itrReferenceNo || '',
        rev_no: form.revisionNo || '',
        submission_datetime: form.submissionDateTime || '',
        inspection_datetime: form.inspectionDateTime || '',
        submitted_to: form.submittedTo || '',
        submitted_by: form.submittedBy || '',
      },
      location: {
        tower_block_ref: form.towerBlockRef || '',
        floor_level: form.floorLevel || '',
        room_area_ref: form.roomAreaRef || '',
        grid_reference: form.gridReference || '',
      },
      discipline: DISCIPLINE_VALUES[form.discipline] || form.discipline || '',
      quantity: {
        previous_qty: toNumber(form.previousQty),
        current_qty: toNumber(form.currentQty),
        unit: form.quantityUnit && form.quantityUnit !== 'Select unit' ? form.quantityUnit.toUpperCase() : '',
      },
      description_of_work: form.descriptionOfWork || '',
      work_items: workItems,
      shaft_details: nextShaftDetails,
      attachments: {
        drawing_attached: ATTACHMENT_VALUES[form.drawingAttached] || 'NA',
        drawing_ref_no: form.specificDrawingReferenceNo || '',
        method_statement_attached: ATTACHMENT_VALUES[form.methodStatementAttached] || 'NA',
        test_certificates_attached: ATTACHMENT_VALUES[form.testCertificatesAttached] || 'NA',
        checklist_attached: ATTACHMENT_VALUES[form.checklistAttached] || 'NA',
        joint_measurement_attached: ATTACHMENT_VALUES[form.jointMeasurementAttached] || 'NA',
      },
      part_a_contractor: {
        comments: form.contractorComments || '',
        ready_for_inspection_date: form.readyInspectionDate || '',
        ready_for_inspection_time: form.readyInspectionTime || '',
        signed_by: form.signedBy || '',
        other_section_signoffs: [
          {
            section: 'MEP Clearance',
            name: clearances.mep.name || '',
            designation: clearances.mep.designation || '',
            signed_date: clearances.mep.date || '',
            signature_url: clearances.mep.signature || '',
            comments: clearances.mep.comments || '',
          },
          {
            section: 'Surveyor Clearance',
            name: clearances.surveyor.name || '',
            designation: clearances.surveyor.designation || '',
            signed_date: clearances.surveyor.date || '',
            signature_url: clearances.surveyor.signature || '',
            comments: clearances.surveyor.comments || '',
          },
          {
            section: 'Interface Clearance',
            name: clearances.interface.name || '',
            designation: clearances.interface.designation || '',
            signed_date: clearances.interface.date || '',
            signature_url: clearances.interface.signature || '',
            comments: clearances.interface.comments || '',
          },
        ],
      },
      part_b_lodha_pmc: {
        comments: form.lodhaComments || '',
        inspection_code: INSPECTION_CODE_VALUES[form.inspectionCode] || '',
        signoffs: [
          {
            role: 'Engineer/Manager-CIVIL',
            name: signoffs.civil.name || '',
            signature_url: signoffs.civil.signature || '',
            signed_date: signoffs.civil.date || '',
          },
          {
            role: 'Engineer/Manager-MEP',
            name: signoffs.mep.name || '',
            signature_url: signoffs.mep.signature || '',
            signed_date: signoffs.mep.date || '',
          },
          {
            role: 'Tower Incharge',
            name: signoffs.tower.name || '',
            signature_url: signoffs.tower.signature || '',
            signed_date: signoffs.tower.date || '',
          },
          {
            role: 'QAA Department',
            name: signoffs.qaa.name || '',
            signature_url: signoffs.qaa.signature || '',
            signed_date: signoffs.qaa.date || '',
          },
        ],
      },
      status: form.workflowStatus || 'SUBMITTED',
      allowed_values: ALLOWED_VALUES,
    }

    setSaveLoading(true)
    setLoadingError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/itr`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(payload),
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to create ITR (${response.status}).`)
      }

      navigate(`/projects/${id}/itr`)
    } catch (error) {
      setLoadingError(error.message || 'Unable to create ITR.')
    } finally {
      setSaveLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1480px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: projectName, to: `/projects/${id}` },
          { label: 'Itr', to: `/projects/${id}/itr` },
          { label: 'New' },
        ]}
        title="Create ITR"
        description="Fill the installation test report manually and submit it to the project."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn-secondary">
              Preview
            </button>
            <button type="button" onClick={handleSubmitItr} className="btn-primary" disabled={saveLoading}>
              <Save size={15} />
              {saveLoading ? 'Submitting...' : 'Submit ITR'}
            </button>
            <button type="button" onClick={() => navigate(`/projects/${id}/itr`)} className="btn-secondary">
              <ArrowLeft size={15} />
              Back to ITR List
            </button>
          </div>
        }
      />

      <div className="mt-6 space-y-5">
        {loadingError ? (
          <div className="rounded-[16px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{loadingError}</div>
        ) : null}

        <SectionCard title="Project Info and ITR Header" description="Fields aligned with the project info and ITR header payload.">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-brand-100 bg-brand-50/50 px-4 py-3">
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-brand-700">Client Format</p>
              <p className="mt-1 text-[14px] text-ink-700">This ITR will follow the selected client template.</p>
            </div>
            <span className="rounded-full bg-brand-500 px-4 py-2 text-[13px] font-semibold text-white">{formatLabel}</span>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <SelectField
              label="PO ID"
              value={form.poId}
              onChange={handlePoChange}
              options={loadingOptions ? ['Loading POs...'] : poOptions}
              className={loadingPoDetail ? 'opacity-80' : ''}
            />
            <SelectField
              label="MIR ID"
              value={form.mirId}
              onChange={handleMirChange}
              options={loadingOptions ? ['Loading MIRs...'] : mirOptions}
              className={loadingMirDetail ? 'opacity-80' : ''}
            />
            <SelectField
              label="Sample ID"
              value={form.sampleId}
              onChange={handleSampleChange}
              options={sampleOptions}
            />

            <TextField label="Project Name" value={form.projectName} onChange={(event) => updateField('projectName', event.target.value)} />
            <TextField label="Project Code" value={form.projectCode} onChange={(event) => updateField('projectCode', event.target.value)} />
            <TextField label="Client / Employer" value={form.clientEmployer} onChange={(event) => updateField('clientEmployer', event.target.value)} />

            <TextField label="PMC Engineer" value={form.pmcEngineer} onChange={(event) => updateField('pmcEngineer', event.target.value)} />
            <TextField label="Contractor" value={form.contractor} onChange={(event) => updateField('contractor', event.target.value)} />
            <TextField label="Vendor Code" value={form.vendorCode} onChange={(event) => updateField('vendorCode', event.target.value)} />

            <TextField label="Material Code" value={form.materialCode} onChange={(event) => updateField('materialCode', event.target.value)} />
            <TextField label="Work Order No." value={form.workOrderNo} onChange={(event) => updateField('workOrderNo', event.target.value)} />
            <TextField label="ITR Reference No." value={form.itrReferenceNo} onChange={(event) => updateField('itrReferenceNo', event.target.value)} />

            <TextField label="Revision No." value={form.revisionNo} onChange={(event) => updateField('revisionNo', event.target.value)} />
            <TextField label="WIR / ITR Submission Date & Time" value={form.submissionDateTime} onChange={(event) => updateField('submissionDateTime', event.target.value)} />
            <TextField label="Inspection Date & Time" value={form.inspectionDateTime} onChange={(event) => updateField('inspectionDateTime', event.target.value)} />

            <TextField label="Submitted To" value={form.submittedTo} onChange={(event) => updateField('submittedTo', event.target.value)} />
            <TextField label="Submitted By" value={form.submittedBy} onChange={(event) => updateField('submittedBy', event.target.value)} />
          </div>

          <div className="mt-4">
            <SoftPanel title="Workflow Status" subtitle="Choose the current lifecycle state for this ITR.">
              <OptionPills label="Workflow Status" value={form.workflowStatus} options={STATUS_OPTIONS} onChange={(value) => updateField('workflowStatus', value)} />
            </SoftPanel>
          </div>
        </SectionCard>

        <SectionCard title="Location, Quantity, and Description of Work" description="Core work location and quantity details from ITR endpoints.">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <TextField label="Tower / Block Ref" value={form.towerBlockRef} onChange={(event) => updateField('towerBlockRef', event.target.value)} />
            <TextField label="Floor / Level" value={form.floorLevel} onChange={(event) => updateField('floorLevel', event.target.value)} />
            <TextField label="Grid Reference" value={form.gridReference} onChange={(event) => updateField('gridReference', event.target.value)} />
            <TextField label="Room / Area Ref" value={form.roomAreaRef} onChange={(event) => updateField('roomAreaRef', event.target.value)} />
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <TextField label="Previous Qty" value={form.previousQty} onChange={(event) => updateField('previousQty', event.target.value)} />
            <TextField label="Current Qty" value={form.currentQty} onChange={(event) => updateField('currentQty', event.target.value)} />
            <SelectField label="Quantity Unit" value={form.quantityUnit} onChange={(event) => updateField('quantityUnit', event.target.value)} options={['Select unit', ...QUANTITY_UNITS]} />
          </div>

          <div className="mt-4">
            <TextField
              label="Description of Works / Activity for Inspection"
              value={form.descriptionOfWork}
              onChange={(event) => updateField('descriptionOfWork', event.target.value)}
              placeholder="Select sample items to generate the description"
              textarea
            />
          </div>

          <div className="mt-4 max-w-[340px]">
            <SelectField label="Discipline" value={form.discipline} onChange={(event) => updateField('discipline', event.target.value)} options={['Select discipline', ...DISCIPLINES]} />
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <SoftPanel>
              <OptionPills label="Drawing Attached" value={form.drawingAttached} options={YES_NO_NA_OPTIONS} onChange={(value) => updateField('drawingAttached', value)} />
            </SoftPanel>
            <SoftPanel>
              <OptionPills label="Test Certificates Attached" value={form.testCertificatesAttached} options={YES_NO_NA_OPTIONS} onChange={(value) => updateField('testCertificatesAttached', value)} />
            </SoftPanel>
            <SoftPanel>
              <TextField
                label="Specific Drawing Reference No"
                value={form.specificDrawingReferenceNo}
                onChange={(event) => updateField('specificDrawingReferenceNo', event.target.value)}
                placeholder="Enter drawing reference number"
              />
            </SoftPanel>
            <SoftPanel>
              <OptionPills label="Method Statement Attached" value={form.methodStatementAttached} options={YES_NO_NA_OPTIONS} onChange={(value) => updateField('methodStatementAttached', value)} />
            </SoftPanel>
            <SoftPanel>
              <OptionPills label="Checklist Attached" value={form.checklistAttached} options={YES_NO_NA_OPTIONS} onChange={(value) => updateField('checklistAttached', value)} />
            </SoftPanel>
            <SoftPanel>
              <OptionPills label="Joint Measurement Attached" value={form.jointMeasurementAttached} options={YES_NO_NA_OPTIONS} onChange={(value) => updateField('jointMeasurementAttached', value)} />
            </SoftPanel>
          </div>
        </SectionCard>

        <SectionCard title="Work Items and Shaft Details" description="Line items and shaft or staff rows as documented in the API notes.">
          <div className="grid gap-4 xl:grid-cols-[1.15fr_0.85fr]">
            <SoftPanel title="Sample Items" subtitle="Select a sample to load its items here.">
              {loadingSampleDetail ? (
                <div className="rounded-[16px] border border-canvas-200 bg-white px-4 py-8 text-center text-[14px] text-ink-500">
                  Loading sample items...
                </div>
              ) : sampleDetails?.items?.length ? (
                <div className="table-wrap rounded-[16px]">
                  <table className="min-w-full">
                    <thead>
                      <tr>
                        <th>Sr No</th>
                        <th>Item No</th>
                        <th>Item Code</th>
                        <th>Description</th>
                        <th>Specification</th>
                        <th>Unit</th>
                        <th>Qty</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sampleDetails.items.map((item) => (
                        <tr key={item.id}>
                          <td>{item.srNo}</td>
                          <td>{item.itemNo}</td>
                          <td>{item.itemCode}</td>
                          <td className="min-w-[320px]">{item.description}</td>
                          <td>{item.specification}</td>
                          <td>{item.unit}</td>
                          <td>{item.quantity}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-[16px] border border-dashed border-canvas-300 bg-white px-4 py-8 text-center text-[14px] text-ink-500">
                  No sample items loaded.
                </div>
              )}
            </SoftPanel>

            <SoftPanel
              title="Shaft Details"
              subtitle="Line items for shaft or staff references."
              action={
                <button type="button" className="btn-secondary" onClick={addShaftRow}>
                  <Plus size={15} />
                  Add Shaft Row
                </button>
              }
            >
              {shaftRows.length ? (
                <div className="space-y-3">
                  {shaftRows.map((row, index) => (
                    <div key={row.id} className="grid gap-3 rounded-[16px] border border-canvas-200 bg-white p-4 md:grid-cols-[120px_1fr_1fr_44px]">
                      <TextField
                        label="Shaft No"
                        value={String(row.shaftNo)}
                        onChange={(event) => updateShaftRow(row.id, 'shaftNo', event.target.value)}
                      />
                      <TextField
                        label="Staff ID"
                        value={row.staffId}
                        onChange={(event) => updateShaftRow(row.id, 'staffId', event.target.value)}
                        placeholder={`STF-${index + 1}`}
                      />
                      <div className="grid gap-3 md:grid-cols-2">
                        <TextField
                          label="Staff Name"
                          value={row.staffName}
                          onChange={(event) => updateShaftRow(row.id, 'staffName', event.target.value)}
                        />
                        <TextField
                          label="Staff Number"
                          value={row.staffNumber}
                          onChange={(event) => updateShaftRow(row.id, 'staffNumber', event.target.value)}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => removeShaftRow(row.id)}
                        className="mt-[22px] inline-flex h-[52px] items-center justify-center rounded-[16px] border border-rose-200 bg-rose-50 text-rose-600 transition hover:bg-rose-100"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}

                  {sampleDetails ? (
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="rounded-[16px] border border-canvas-200 bg-white px-4 py-3">
                        <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Block</p>
                        <p className="mt-1 text-[14px] text-ink-900">{sampleDetails.location.block || sampleDetails.buildingName || '-'}</p>
                      </div>
                      <div className="rounded-[16px] border border-canvas-200 bg-white px-4 py-3">
                        <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Wing</p>
                        <p className="mt-1 text-[14px] text-ink-900">{sampleDetails.location.wing || '-'}</p>
                      </div>
                      <div className="rounded-[16px] border border-canvas-200 bg-white px-4 py-3">
                        <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Floor</p>
                        <p className="mt-1 text-[14px] text-ink-900">{sampleDetails.location.floor || '-'}</p>
                      </div>
                      <div className="rounded-[16px] border border-canvas-200 bg-white px-4 py-3">
                        <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Flat / Area</p>
                        <p className="mt-1 text-[14px] text-ink-900">{sampleDetails.location.flatNo || '-'}</p>
                      </div>
                      <div className="rounded-[16px] border border-canvas-200 bg-white px-4 py-3 md:col-span-2">
                        <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Coordinates</p>
                        <p className="mt-1 text-[14px] text-ink-900">{sampleDetails.location.coordinates || '-'}</p>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : sampleDetails ? (
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-[16px] border border-canvas-200 bg-white px-4 py-3">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Block</p>
                    <p className="mt-1 text-[14px] text-ink-900">{sampleDetails.location.block || sampleDetails.buildingName || '-'}</p>
                  </div>
                  <div className="rounded-[16px] border border-canvas-200 bg-white px-4 py-3">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Wing</p>
                    <p className="mt-1 text-[14px] text-ink-900">{sampleDetails.location.wing || '-'}</p>
                  </div>
                  <div className="rounded-[16px] border border-canvas-200 bg-white px-4 py-3">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Floor</p>
                    <p className="mt-1 text-[14px] text-ink-900">{sampleDetails.location.floor || '-'}</p>
                  </div>
                  <div className="rounded-[16px] border border-canvas-200 bg-white px-4 py-3">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Flat / Area</p>
                    <p className="mt-1 text-[14px] text-ink-900">{sampleDetails.location.flatNo || '-'}</p>
                  </div>
                  <div className="rounded-[16px] border border-canvas-200 bg-white px-4 py-3 md:col-span-2">
                    <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Coordinates</p>
                    <p className="mt-1 text-[14px] text-ink-900">{sampleDetails.location.coordinates || '-'}</p>
                  </div>
                </div>
              ) : (
                <div className="rounded-[16px] border border-dashed border-canvas-300 bg-white px-4 py-8 text-center text-[14px] text-ink-500">
                  No shaft rows added.
                </div>
              )}
            </SoftPanel>
          </div>
        </SectionCard>

        <SectionCard title="Clearances and Sign-off - Part A" description="MEP, Surveyor, and Interface clearance details.">
          <div className="space-y-4">
            <ClearanceRow title="MEP Clearance" value={clearances.mep} onFieldChange={(key, value) => updateClearance('mep', key, value)} />
            <ClearanceRow title="Surveyor Clearance" value={clearances.surveyor} onFieldChange={(key, value) => updateClearance('surveyor', key, value)} />
            <ClearanceRow title="Interface Clearance" value={clearances.interface} onFieldChange={(key, value) => updateClearance('interface', key, value)} />
          </div>
        </SectionCard>

        <SectionCard title="Contractor Part" description="Contractor comments and readiness metadata.">
          <TextField label="Contractor Manager / Engineer Comments" value={form.contractorComments} onChange={(event) => updateField('contractorComments', event.target.value)} textarea />
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <TextField label="Ready for Inspection Date" value={form.readyInspectionDate} onChange={(event) => updateField('readyInspectionDate', event.target.value)} />
            <TextField label="Ready for Inspection Time" value={form.readyInspectionTime} onChange={(event) => updateField('readyInspectionTime', event.target.value)} />
            <TextField label="Signed By" value={form.signedBy} onChange={(event) => updateField('signedBy', event.target.value)} />
          </div>
        </SectionCard>

        <SectionCard title="Lodha PMC Part" description="PMC comments, inspection code, and signoffs.">
          <TextField label="Comments" value={form.lodhaComments} onChange={(event) => updateField('lodhaComments', event.target.value)} textarea />

          <div className="mt-4 grid gap-4 xl:grid-cols-2">
            <SignoffRow title="Engineer/Manager - Civil" value={signoffs.civil} onFieldChange={(key, value) => updateSignoff('civil', key, value)} />
            <SignoffRow title="Engineer/Manager - MEP" value={signoffs.mep} onFieldChange={(key, value) => updateSignoff('mep', key, value)} />
            <SignoffRow title="Tower Incharge" value={signoffs.tower} onFieldChange={(key, value) => updateSignoff('tower', key, value)} />
            <SignoffRow title="QAA Department" value={signoffs.qaa} onFieldChange={(key, value) => updateSignoff('qaa', key, value)} />
          </div>

          <div className="mt-5">
            <SoftPanel title="Inspection Code" subtitle="Select the approval result for this inspection.">
              <OptionPills label="Inspection Code" value={form.inspectionCode} options={INSPECTION_CODES} onChange={(value) => updateField('inspectionCode', value)} />
            </SoftPanel>
          </div>
        </SectionCard>
      </div>
    </div>
  )
}

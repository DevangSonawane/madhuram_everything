import React, { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Layers, Plus, Save, Search, Trash2 } from 'lucide-react'
import { useApp } from '../context/AppContext'
import Modal from '../components/Modal'

const API_BASE_URL = 'https://api.madhuram.enterprises'

function createRowId(prefix = 'row') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function emptyItemRow() {
  return {
    id: createRowId(),
    srNo: '',
    itemNo: '',
    description: '',
    itemCode: '',
    brandName: '',
    specification: '',
    unit: '',
    quantity: '',
    directTotalQuantity: '',
    value: '',
    sourceItem: null,
    inventoryId: null,
    boqId: null,
  }
}

function toNumber(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

function inferDirectTotalQuantity(item, multiplier) {
  const issuedQty = toNumber(item?.issued_qty ?? item?.boq_issued_qty ?? item?.totalQuantity ?? item?.total_qty)
  const quantity = toNumber(item?.quantity ?? item?.qty)
  const computedTotal = quantity * multiplier

  if (!issuedQty) return ''
  if (multiplier > 0 && quantity > 0 && issuedQty === computedTotal) return ''
  return String(issuedQty)
}

function normalizeSampleFilePayload(files) {
  if (!Array.isArray(files)) return []
  return files
    .map((entry) => {
      if (typeof entry === 'string') return entry
      return entry?.file_url || entry?.url || entry?.path || ''
    })
    .filter(Boolean)
}

function normalizeItemRow(item, index, multiplier = 0) {
  return {
    id: createRowId('sample-row'),
    srNo: item?.sr_no || item?.srNo || index + 1,
    itemNo: item?.item_no || item?.itemNo || '',
    description: item?.description || item?.item_name || item?.name || '',
    itemCode: item?.item_code || item?.boq_item_code || item?.itemCode || '',
    brandName: item?.brand_name || item?.brandName || '',
    specification: item?.specification || item?.specifications || item?.spec || '',
    unit: item?.unit || item?.uom || '',
    quantity: String(item?.quantity ?? item?.qty ?? ''),
    directTotalQuantity: inferDirectTotalQuantity(item, multiplier),
    value: String(item?.value ?? item?.rate ?? item?.amount ?? ''),
    sourceItem: item,
    inventoryId: item?.inventory_id || item?.inventoryId || null,
    boqId: item?.boq_id || item?.boqId || item?.id || null,
  }
}

function normalizeSampleResponse(payload) {
  const source = payload?.sample || payload?.data?.sample || payload?.data || payload || {}
  const location = source?.location && typeof source.location === 'object' ? source.location : {}
  const items = Array.isArray(source?.item_description)
    ? source.item_description
    : Array.isArray(source?.items)
      ? source.items
      : []
  const sampleFiles = Array.isArray(source?.sample_files)
    ? source.sample_files
    : Array.isArray(source?.sample_file)
      ? source.sample_file
      : Array.isArray(source?.documents)
        ? source.documents
        : []
  const floors = toNumber(location?.floor ?? source?.floor ?? source?.floors)
  const flats = toNumber(source?.flats ?? location?.flat_no ?? location?.flats)
  const multiplier = floors * flats

  return {
    raw: source,
    form: {
      projectId: source?.project_id || '',
      sampleId: source?.sample_id || source?.id || '',
      buildingName: source?.building_name || source?.project_name || '',
      siteName: source?.site_name || source?.location_name || '',
      workDone: source?.work_done || '',
      floorShaft: location?.floor ?? source?.floor ?? source?.floors ?? '',
      flatZone: source?.flats ?? location?.flat_no ?? location?.flats ?? '',
      block: location?.block || '',
      wing: location?.wing || '',
      coordinates: location?.coordinates || '',
    },
    itemRows: items.map((item, index) => normalizeItemRow(item, index, multiplier)),
    sampleFiles: sampleFiles
      .map((entry) => {
        if (typeof entry === 'string') {
          return { file_name: entry.split('/').pop() || entry, file_url: entry }
        }
        return {
          file_name: entry?.file_name || entry?.name || entry?.file_url?.split('/').pop() || 'Document',
          file_url: entry?.file_url || entry?.url || entry?.path || '',
        }
      })
      .filter((entry) => entry.file_url),
  }
}

export default function CreateSample() {
  const { id, sampleId } = useParams()
  const navigate = useNavigate()
  const { projects, authToken, user } = useApp()
  const project = projects.find((entry) => String(entry.id) === String(id))
  const projectName = project?.name || 'Project'
  const isEditMode = Boolean(sampleId)

  const [boqItems, setBoqItems] = useState([])
  const [boqLoading, setBoqLoading] = useState(false)
  const [boqError, setBoqError] = useState('')
  const [documents, setDocuments] = useState([])
  const [uploadedDocuments, setUploadedDocuments] = useState([])
  const [form, setForm] = useState({
    projectId: id || '',
    sampleId: '',
    buildingName: projectName,
    siteName: '',
    workDone: '',
    floorShaft: '',
    flatZone: '',
    block: '',
    wing: '',
    coordinates: '',
  })
  const [itemRows, setItemRows] = useState([])
  const [showBoqModal, setShowBoqModal] = useState(false)
  const [boqQuery, setBoqQuery] = useState('')
  const [boqDrafts, setBoqDrafts] = useState({})
  const [boqAddedCounts, setBoqAddedCounts] = useState({})
  const [saveLoading, setSaveLoading] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [sampleLoading, setSampleLoading] = useState(false)
  const [sampleError, setSampleError] = useState('')
  const [documentUploading, setDocumentUploading] = useState(false)

  useEffect(() => {
    if (isEditMode) return

    setForm((current) => ({
      ...current,
      projectId: id || '',
      buildingName: projectName,
      floorShaft: current.floorShaft || project?.floor || '',
      flatZone: current.flatZone || project?.flats || '',
    }))
  }, [id, isEditMode, projectName, project?.floor, project?.flats])

  useEffect(() => {
    const loadBoqItems = async () => {
      if (!id) return

      setBoqLoading(true)
      setBoqError('')

      try {
        const response = await fetch(`${API_BASE_URL}/api/boq/project/${id}`, {
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })

        const text = await response.text()
        const data = text ? JSON.parse(text) : null

        if (response.status === 404) {
          setBoqItems([])
          return
        }

        if (!response.ok) {
          throw new Error(data?.message || data?.detail || `Failed to load BOQ items (${response.status}).`)
        }

        const sourceItems = Array.isArray(data)
          ? data
          : data?.boqs || data?.data?.boqs || data?.data || data?.items || data?.results || []

        setBoqItems(Array.isArray(sourceItems) ? sourceItems : [])
      } catch (error) {
        setBoqError(error.message || 'Unable to load BOQ items.')
        setBoqItems([])
      } finally {
        setBoqLoading(false)
      }
    }

    loadBoqItems()
  }, [id, authToken])

  useEffect(() => {
    const loadSample = async () => {
      if (!isEditMode || !sampleId) return

      setSampleLoading(true)
      setSampleError('')
      setSaveError('')

      try {
        const response = await fetch(`${API_BASE_URL}/api/sample/${sampleId}`, {
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })

        const text = await response.text()
        const data = text ? JSON.parse(text) : null

        if (!response.ok) {
          throw new Error(data?.message || data?.detail || `Failed to load sample (${response.status}).`)
        }

        const normalized = normalizeSampleResponse(data)
        setForm({
          ...normalized.form,
          projectId: normalized.form.projectId || id || '',
          buildingName: normalized.form.buildingName || projectName,
        })
        setItemRows(normalized.itemRows)
        setUploadedDocuments(normalized.sampleFiles || [])
      } catch (error) {
        setSampleError(error.message || 'Unable to load sample details.')
      } finally {
        setSampleLoading(false)
      }
    }

    loadSample()
  }, [authToken, id, isEditMode, projectName, sampleId])

  const floors = toNumber(form.floorShaft)
  const flatsCount = toNumber(form.flatZone)
  const multiplier = floors * flatsCount

  const previewRows = useMemo(
    () =>
      itemRows.map((row, index) => {
        const quantity = toNumber(row.quantity)
        const directTotalQuantity = toNumber(row.directTotalQuantity)
        const totalQuantity = directTotalQuantity > 0 ? directTotalQuantity : multiplier > 0 ? quantity * multiplier : quantity

        return {
          ...row,
          srNo: row.srNo || index + 1,
          quantity,
          directTotalQuantity,
          totalQuantity,
        }
      }),
    [itemRows, multiplier]
  )

  const canSaveSample =
    form.sampleId.trim() &&
    String(form.flatZone).trim() &&
    String(form.floorShaft).trim() &&
    itemRows.length > 0

  const filteredBoqItems = useMemo(() => {
    const query = boqQuery.trim().toLowerCase()
    if (!query) return boqItems
    return boqItems.filter((item) =>
      `${item?.description || ''} ${item?.category || item?.section || ''} ${item?.item_no || ''} ${item?.item_code || ''} ${item?.unit || ''}`.toLowerCase().includes(query)
    )
  }, [boqItems, boqQuery])

  const handleItemChange = (rowId, key, value) => {
    setItemRows((current) =>
      current.map((row) => (row.id === rowId ? { ...row, [key]: value } : row))
    )
  }

  const handleDeleteItem = (rowId) => {
    setItemRows((current) => current.filter((row) => row.id !== rowId))
  }

  const handleAddItem = () => {
    setItemRows((current) => [...current, { ...emptyItemRow(), srNo: current.length + 1 }])
  }

  const handleClearTable = () => {
    setItemRows([])
  }

  const handleRemoveSelectedDocument = (targetIndex) => {
    setDocuments((current) => current.filter((_, index) => index !== targetIndex))
  }

  const handleRemoveUploadedDocument = (targetIndex) => {
    setUploadedDocuments((current) => current.filter((_, index) => index !== targetIndex))
  }

  const handleImportFromBoq = () => {
    if (!boqItems.length) return
    setShowBoqModal(true)
  }

  const openBoqDraft = (key) => {
    setBoqDrafts((current) => ({
      ...current,
      [key]: current[key] || { quantity: 1 },
    }))
  }

  const changeBoqDraftByStep = (key, delta) => {
    setBoqDrafts((current) => ({
      ...current,
      [key]: {
        quantity: Math.max(0, ((current[key] && current[key].quantity) || 1) + delta),
      },
    }))
  }

  const updateBoqQuantity = (key, value) => {
    setBoqDrafts((current) => ({
      ...current,
      [key]: {
        quantity: Math.max(0, Number(value) || 0),
      },
    }))
  }

  const addBoqItemToDescription = (item) => {
    const key = item?.boq_id || item?.id || item?.item_no || item?.description
    const draft = boqDrafts[key] || { quantity: 1 }
    const quantity = draft.quantity ?? 1
    const row = {
      id: createRowId('boq-row'),
      srNo: itemRows.length + 1,
      itemNo: item?.item_no || item?.itemCode || item?.code || '',
      description: item?.description || '',
      itemCode: item?.item_code || item?.hsn || item?.sac_code || '',
      brandName: '',
      specification: item?.category || item?.section || '',
      unit: item?.unit || '',
      quantity: String(quantity),
      directTotalQuantity: '',
      value: String(item?.rate ?? item?.value ?? item?.amount ?? ''),
      sourceItem: item,
      inventoryId: item?.inventory_id || item?.inventoryId || null,
      boqId: item?.boq_id || item?.id || null,
    }

    setItemRows((current) => [...current, row])
    setBoqAddedCounts((current) => ({
      ...current,
      [key]: quantity,
    }))
    setBoqDrafts((current) => {
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  const createSamplePayload = () => ({
    sample_id: form.sampleId.trim(),
    project_id: Number(form.projectId || id),
    flats: String(form.flatZone).trim(),
    building_name: form.buildingName.trim(),
    site_name: form.siteName.trim(),
    location: {
      floor: String(form.floorShaft).trim(),
      flat_no: String(form.flatZone).trim(),
      block: form.block.trim(),
      wing: form.wing.trim(),
      coordinates: form.coordinates.trim(),
    },
    work_done: form.workDone.trim(),
    item_description: previewRows.map((row, index) => ({
      sr_no: index + 1,
      item_name: row.description?.trim() || row.itemNo?.trim() || `Item ${index + 1}`,
      item_code: row.itemCode?.trim() || row.itemNo?.trim() || '',
      item_no: row.itemNo?.trim() || '',
      brand_name: row.brandName?.trim() || '',
      description: row.description?.trim() || '',
      specification: row.specification?.trim() || '',
      unit: row.unit?.trim() || '',
      quantity: Number(row.quantity) || 0,
      value: Number(row.value) || 0,
      inventory_id: row.inventoryId,
      issued_qty: Number(row.totalQuantity) || 0,
      boq_id: row.boqId,
      boq_issued_qty: Number(row.totalQuantity) || 0,
    })),
    sample_file: normalizeSampleFilePayload(uploadedDocuments),
    add_fields: [],
    user_id: user?.id ? String(user.id) : '',
    user_name: user?.name || '',
    project_name: projectName,
  })

  const uploadSampleDocuments = async () => {
    if (!documents.length) return uploadedDocuments

    setDocumentUploading(true)
    const uploaded = []

    try {
      for (const file of documents) {
        const body = new FormData()
        body.append('file', file)

        const response = await fetch(`${API_BASE_URL}/api/sample/upload`, {
          method: 'POST',
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body,
        })

        const text = await response.text()
        const data = text ? JSON.parse(text) : null

        if (!response.ok) {
          throw new Error(data?.message || data?.detail || `Failed to upload sample document (${response.status}).`)
        }

        const filePath = Array.isArray(data?.filePaths)
          ? data.filePaths[0]
          : Array.isArray(data?.data?.filePaths)
            ? data.data.filePaths[0]
            : data?.filepath || data?.file_path || data?.path || data?.file_url || data?.url || ''

        if (filePath) {
          uploaded.push({
            file_name: file.name,
            file_url: filePath,
          })
        }
      }

      const nextUploadedDocuments = [...uploadedDocuments, ...uploaded]
      setUploadedDocuments(nextUploadedDocuments)
      setDocuments([])
      return nextUploadedDocuments
    } finally {
      setDocumentUploading(false)
    }
  }

  const saveEditedSample = async (payload) => {
    const response = await fetch(`${API_BASE_URL}/api/sample/${sampleId}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: JSON.stringify(payload),
    })

    const text = await response.text()
    const data = text ? JSON.parse(text) : null

    if (!response.ok) {
      throw new Error(data?.message || data?.detail || `Failed to update sample (${response.status}).`)
    }

    return data
  }

  const handleSaveSample = async () => {
    if (!canSaveSample) {
      setSaveError('Sample ID, flat, floor, and item description are required.')
      return
    }
    if (documents.length) {
      setSaveError('Upload selected documents first, then save the sample.')
      return
    }

    setSaveLoading(true)
    setSaveError('')

    try {
      const payload = {
        ...createSamplePayload(),
        ...(isEditMode ? {} : { sample_file: normalizeSampleFilePayload(uploadedDocuments) }),
      }

      if (isEditMode) {
        await saveEditedSample(payload)
        navigate(`/projects/${id}/samples/${sampleId}`)
      } else {
        const response = await fetch(`${API_BASE_URL}/api/sample/create-sample`, {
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
          throw new Error(data?.message || data?.detail || `Failed to create sample (${response.status}).`)
        }

        navigate(`/projects/${id}/samples`)
      }
    } catch (error) {
      const message = error.message || `Unable to ${isEditMode ? 'update' : 'create'} sample.`
      if (message.toLowerCase().includes('duplicate key')) {
        setSaveError('The sample is already created.')
      } else {
        setSaveError(message)
      }
    } finally {
      setSaveLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1840px]">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[32px] font-bold text-ink-950">{isEditMode ? 'Edit Sample' : 'Create Sample'}</h1>
          <p className="mt-1 text-[16px] text-ink-500">
            {isEditMode ? 'Update the sample details and save them to the system.' : 'Fill the sample details and save them to the system.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {isEditMode ? (
            <button
              type="button"
              onClick={() => navigate(`/projects/${id}/samples/${sampleId}`)}
              className="btn-secondary"
            >
              <ArrowLeft size={15} />
              Back to Preview
            </button>
          ) : (
            <button type="button" onClick={() => navigate(`/projects/${id}/samples`)} className="btn-secondary">
              Cancel
            </button>
          )}
          <button type="button" onClick={handleSaveSample} className="btn-primary px-8" disabled={saveLoading || sampleLoading}>
            <Save size={17} />
            {saveLoading ? (isEditMode ? 'Updating…' : 'Saving…') : isEditMode ? 'Update' : 'Save'}
          </button>
        </div>
      </div>

      <div className="card rounded-[24px] p-6">
        {sampleError ? (
          <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {sampleError}
          </div>
        ) : null}

        {sampleLoading ? (
          <div className="rounded-[18px] border border-brand-100 bg-brand-50 px-4 py-4 text-sm text-brand-700">
            Loading sample details...
          </div>
        ) : null}

        <div className="grid gap-4 xl:grid-cols-4">
          <div>
            <label className="label text-[14px] uppercase tracking-[0.02em]">Project ID</label>
            <input className="input h-10 px-3 py-2 text-[15px]" value={form.projectId} readOnly />
          </div>
          <div>
            <label className="label text-[14px] uppercase tracking-[0.02em]">Sample ID</label>
            <input
              className="input h-10 px-3 py-2 text-[15px]"
              value={form.sampleId}
              onChange={(e) => setForm({ ...form, sampleId: e.target.value })}
              placeholder="Enter sample ID (e.g. SAMPLE-001)"
            />
          </div>
          <div>
            <label className="label text-[14px] uppercase tracking-[0.02em]">Building Name</label>
            <input
              className="input h-10 px-3 py-2 text-[15px]"
              value={form.buildingName}
              onChange={(e) => setForm({ ...form, buildingName: e.target.value })}
            />
          </div>
          <div>
            <label className="label text-[14px] uppercase tracking-[0.02em]">Site Name</label>
            <input
              className="input h-10 px-3 py-2 text-[15px]"
              value={form.siteName}
              onChange={(e) => setForm({ ...form, siteName: e.target.value })}
            />
          </div>
          <div className="xl:col-span-2">
            <label className="label text-[14px] uppercase tracking-[0.02em]">Work Done</label>
            <input
              className="input h-10 px-3 py-2 text-[15px]"
              value={form.workDone}
              onChange={(e) => setForm({ ...form, workDone: e.target.value })}
            />
          </div>
          <div>
            <label className="label text-[14px] uppercase tracking-[0.02em]">Coordinates</label>
            <input
              className="input h-10 px-3 py-2 text-[15px]"
              value={form.coordinates}
              onChange={(e) => setForm({ ...form, coordinates: e.target.value })}
            />
          </div>
        </div>

        <div className="mt-6 grid gap-4 xl:grid-cols-4">
          <div>
            <label className="label text-[14px] uppercase tracking-[0.02em]">Floor/Shaft</label>
            <input
              type="number"
              className="input h-10 px-3 py-2 text-[15px]"
              value={form.floorShaft}
              onChange={(e) => setForm({ ...form, floorShaft: e.target.value })}
            />
          </div>
          <div>
            <label className="label text-[14px] uppercase tracking-[0.02em]">Flat/Zone</label>
            <input
              type="number"
              className="input h-10 px-3 py-2 text-[15px]"
              value={form.flatZone}
              onChange={(e) => setForm({ ...form, flatZone: e.target.value })}
            />
            <p className="mt-2 text-[13px] text-ink-500">Enter the flat count as a number.</p>
          </div>
          <div>
            <label className="label text-[14px] uppercase tracking-[0.02em]">Block</label>
            <input
              className="input h-10 px-3 py-2 text-[15px]"
              value={form.block}
              onChange={(e) => setForm({ ...form, block: e.target.value })}
            />
          </div>
          <div>
            <label className="label text-[14px] uppercase tracking-[0.02em]">Wing</label>
            <input
              className="input h-10 px-3 py-2 text-[15px]"
              value={form.wing}
              onChange={(e) => setForm({ ...form, wing: e.target.value })}
            />
          </div>
        </div>

        <div className="mt-5">
          <label className="label text-[14px] uppercase tracking-[0.02em]">Other documents/diagrams</label>
          <label className="flex min-h-[76px] cursor-pointer items-center justify-between rounded-[18px] border border-dashed border-canvas-200 bg-canvas-50 px-4 py-3 transition-colors hover:bg-canvas-100">
            <div className="text-[14px] text-ink-500">
              {documents.length ? `${documents.length} file(s) selected` : 'Drag and drop files here, or select multiple files'}
            </div>
            <span className="btn-secondary">Select Files</span>
            <input
              type="file"
              multiple
              className="hidden"
              onChange={(e) => setDocuments(Array.from(e.target.files || []))}
            />
          </label>
          <div className="mt-3 flex justify-end">
            <button type="button" className="btn-secondary" onClick={uploadSampleDocuments} disabled={!documents.length || documentUploading}>
              {documentUploading ? 'Uploading...' : 'Upload Documents'}
            </button>
          </div>
          {documents.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {documents.map((document, index) => (
                <div
                  key={`${document.name}-${document.size}-${index}`}
                  className="flex items-center gap-2 rounded-full border border-canvas-200 bg-canvas-50 px-3 py-1.5 text-[13px] text-ink-700"
                >
                  <span>{document.name}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveSelectedDocument(index)}
                    className="flex h-6 w-6 items-center justify-center rounded-full text-ink-500 transition-colors hover:bg-canvas-200 hover:text-rose-600"
                    aria-label={`Remove ${document.name}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          {uploadedDocuments.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {uploadedDocuments.map((document, index) => (
                <div
                  key={`${document.file_url}-${index}`}
                  className="flex items-center gap-2 rounded-full border border-canvas-200 bg-white px-3 py-1.5 text-[13px] text-ink-700"
                >
                  <span>{document.file_name}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveUploadedDocument(index)}
                    className="flex h-6 w-6 items-center justify-center rounded-full text-ink-500 transition-colors hover:bg-canvas-100 hover:text-rose-600"
                    aria-label={`Remove ${document.file_name}`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        <div className="mt-5 rounded-[24px] border border-canvas-200 bg-canvas-50/60 p-4">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div>
              <h2 className="text-[18px] font-bold text-ink-950">Item Description</h2>
              <p className="mt-1 text-[14px] text-ink-500">Editable rows with calculated total quantity from quantity x floors x flats.</p>
              <p className="mt-1 text-[13px] text-ink-500">If direct total quantity is filled, that value is used directly instead of the multiplier.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="shrink-0 text-[15px] font-semibold text-ink-700">{itemRows.length} row(s)</p>
              <button type="button" onClick={handleImportFromBoq} className="btn-primary min-w-[160px] px-3 py-2 text-sm">
                <Layers size={16} />
                View Items in BOQ
              </button>
              <button type="button" onClick={handleAddItem} className="btn-secondary min-w-[120px] px-3 py-2 text-sm">
                <Plus size={16} />
                Add Item
              </button>
              <button type="button" onClick={handleClearTable} className="btn-secondary min-w-[120px] px-3 py-2 text-sm" disabled={!itemRows.length}>
                Clear Table
              </button>
            </div>
          </div>

          {boqError ? (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {boqError}
            </div>
          ) : null}

          {boqLoading ? (
            <div className="mt-4 rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-700">
              Loading BOQ items...
            </div>
          ) : null}
        </div>

        <div className="mt-5 rounded-[24px] border border-canvas-200 bg-white p-5">
          {itemRows.length === 0 ? (
            <div className="flex min-h-[160px] flex-col items-center justify-center gap-4 text-center">
              <p className="max-w-2xl text-[15px] text-ink-500">
                No items added yet. Use View Items in BOQ or add a manual row here.
              </p>
              <button type="button" onClick={handleAddItem} className="btn-primary min-w-[170px] px-4 py-2">
                <Plus size={18} />
                Add Item
              </button>
            </div>
          ) : (
            <div className="max-h-[420px] overflow-x-auto overflow-y-auto rounded-[22px] border border-canvas-200">
              <div className="grid min-w-[1830px] grid-cols-[90px_120px_minmax(280px,1.3fr)_140px_160px_180px_90px_110px_110px_150px_130px_80px] gap-3 border-b border-canvas-200 bg-canvas-50 px-5 py-4 text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">
                <div>Sr No</div>
                <div>Item No</div>
                <div>Description</div>
                <div>Item Code</div>
                <div>Brand Name</div>
                <div>Specification</div>
                <div>Unit</div>
                <div>Quantity</div>
                <div>Value</div>
                <div>Direct Total Qty</div>
                <div>Total Quantity</div>
                <div className="text-right">Action</div>
              </div>

              <div>
                {previewRows.map((row, index) => (
                  <div
                    key={row.id}
                    className="grid min-w-[1830px] grid-cols-[90px_120px_minmax(280px,1.3fr)_140px_160px_180px_90px_110px_110px_150px_130px_80px] gap-3 border-b border-canvas-200 px-5 py-4 last:border-b-0"
                  >
                    <div className="flex items-center">
                      <input
                        className="input h-10 px-3 py-2 text-[14px]"
                        value={row.srNo || index + 1}
                        onChange={(e) => handleItemChange(row.id, 'srNo', e.target.value)}
                        placeholder="Sr No"
                      />
                    </div>

                    <div className="flex items-center">
                      <input
                        className="input h-10 px-3 py-2 text-[14px]"
                        value={row.itemNo}
                        onChange={(e) => handleItemChange(row.id, 'itemNo', e.target.value)}
                        placeholder="Item No"
                      />
                    </div>

                    <div className="flex items-center">
                      <textarea
                        className="input min-h-[74px] resize-none px-3 py-2 text-[14px] leading-5"
                        value={row.description}
                        onChange={(e) => handleItemChange(row.id, 'description', e.target.value)}
                        placeholder="Description"
                      />
                    </div>

                    <div className="flex items-center">
                      <input
                        className="input h-10 px-3 py-2 text-[14px]"
                        value={row.itemCode}
                        onChange={(e) => handleItemChange(row.id, 'itemCode', e.target.value)}
                        placeholder="Item Code"
                      />
                    </div>

                    <div className="flex items-center">
                      <input
                        className="input h-10 px-3 py-2 text-[14px]"
                        value={row.brandName}
                        onChange={(e) => handleItemChange(row.id, 'brandName', e.target.value)}
                        placeholder="Brand Name"
                      />
                    </div>

                    <div className="flex items-center">
                      <input
                        className="input h-10 px-3 py-2 text-[14px]"
                        value={row.specification}
                        onChange={(e) => handleItemChange(row.id, 'specification', e.target.value)}
                        placeholder="Specification"
                      />
                    </div>

                    <div className="flex items-center">
                      <input
                        className="input h-10 px-3 py-2 text-[14px]"
                        value={row.unit}
                        onChange={(e) => handleItemChange(row.id, 'unit', e.target.value)}
                        placeholder="Unit"
                      />
                    </div>

                    <div className="flex items-center">
                      <input
                        className="input h-10 px-3 py-2 text-[14px]"
                        value={row.quantity}
                        onChange={(e) => handleItemChange(row.id, 'quantity', e.target.value)}
                        placeholder="Quantity"
                      />
                    </div>

                    <div className="flex items-center">
                      <input
                        className="input h-10 px-3 py-2 text-[14px]"
                        value={row.value}
                        onChange={(e) => handleItemChange(row.id, 'value', e.target.value)}
                        placeholder="Value"
                      />
                    </div>

                    <div className="flex items-center">
                      <input
                        className="input h-10 px-3 py-2 text-[14px]"
                        value={row.directTotalQuantity}
                        onChange={(e) => handleItemChange(row.id, 'directTotalQuantity', e.target.value)}
                        placeholder="Direct total qty"
                      />
                    </div>

                    <div className="flex items-center">
                      <div className="px-2 text-[15px] font-semibold text-ink-950">{row.totalQuantity}</div>
                    </div>

                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => handleDeleteItem(row.id)}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 transition-colors hover:bg-rose-100"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="mt-5 rounded-[24px] border border-canvas-200 bg-white p-6">
          <div className="flex flex-col gap-5 xl:flex-row xl:items-start xl:justify-between">
            <div>
              <h2 className="text-[18px] font-bold text-ink-950">Calculated Preview</h2>
              <p className="mt-1 text-[14px] text-ink-500">Read-only totals calculated from `flats count x floors x quantity`.</p>
              <p className="mt-1 text-[13px] text-ink-500">Rows with direct total quantity use that value as final quantity.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-[18px] border border-canvas-200 px-4 py-3">
                <p className="text-[12px] uppercase tracking-[0.08em] text-ink-500">Flats Count</p>
                <p className="mt-1 text-[26px] font-bold text-ink-950">{flatsCount}</p>
              </div>
              <div className="rounded-[18px] border border-canvas-200 px-4 py-3">
                <p className="text-[12px] uppercase tracking-[0.08em] text-ink-500">Floors</p>
                <p className="mt-1 text-[26px] font-bold text-ink-950">{floors}</p>
              </div>
              <div className="rounded-[18px] border border-canvas-200 px-4 py-3">
                <p className="text-[12px] uppercase tracking-[0.08em] text-ink-500">Multiplier</p>
                <p className="mt-1 text-[26px] font-bold text-ink-950">{multiplier}</p>
              </div>
            </div>
          </div>

          {saveError ? (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {saveError}
            </div>
          ) : null}

          <div className="table-wrap mt-6 overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th>Sr No</th>
                  <th>Item No</th>
                  <th>Description</th>
                  <th>Item Code</th>
                  <th>Brand Name</th>
                  <th>Specification</th>
                  <th>Unit</th>
                  <th className="text-right">Quantity</th>
                  <th className="text-right">Value</th>
                  <th className="text-right">Direct Total Qty</th>
                  <th className="text-right">Total Quantity</th>
                </tr>
              </thead>
              <tbody>
                {previewRows.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="py-14 text-center text-[15px] text-ink-500">
                      No rows to preview
                    </td>
                  </tr>
                ) : (
                  previewRows.map((row, index) => (
                    <tr key={`preview-${row.id}`}>
                      <td className="num">{row.srNo || index + 1}</td>
                      <td className="num">{row.itemNo || '—'}</td>
                      <td className="max-w-[360px]">{row.description || '—'}</td>
                      <td className="num">{row.itemCode || '—'}</td>
                      <td>{row.brandName || '—'}</td>
                      <td>{row.specification || '—'}</td>
                      <td>{row.unit || '—'}</td>
                      <td className="num text-right">{row.quantity || 0}</td>
                      <td className="num text-right">{row.value || 0}</td>
                      <td className="num text-right">{row.directTotalQuantity || '—'}</td>
                      <td className="num text-right font-semibold text-ink-950">{row.totalQuantity}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="mt-6 flex justify-end">
            <button type="button" onClick={handleSaveSample} className="btn-primary min-w-[150px] px-4 py-2" disabled={saveLoading || sampleLoading}>
              <Save size={18} />
              {saveLoading ? (isEditMode ? 'Updating…' : 'Saving…') : isEditMode ? 'Update' : 'Save'}
            </button>
          </div>
        </div>

        <div className="mt-5 text-sm text-ink-500">
          <Link to={`/projects/${id}/boq`} className="text-brand-600 hover:text-brand-700">
            Open BOQ Management
          </Link>
          {' '}to review or refresh source items before {isEditMode ? 'updating' : 'creating'} the sample.
        </div>
      </div>

      <Modal
        open={showBoqModal}
        onClose={() => setShowBoqModal(false)}
        title="BOQ Items"
        description="Browse and add BOQ items into the sample."
        width="max-w-[2000px]"
      >
        <div className="space-y-5">
          <div className="flex flex-col gap-3 rounded-[20px] border border-canvas-200 bg-canvas-50 px-4 py-4 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative w-full min-w-0 flex-1 sm:min-w-[280px]">
              <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500/70" />
              <input
                className="input h-11 rounded-full pl-11 text-[15px]"
                value={boqQuery}
                onChange={(e) => setBoqQuery(e.target.value)}
                placeholder="Search by item no, section, unit, or description"
              />
            </div>
            <div className="inline-flex w-fit items-center rounded-full bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-700">
              {filteredBoqItems.length} item(s)
            </div>
            <button type="button" onClick={() => setBoqQuery('')} className="btn-secondary w-full justify-center px-5 py-2 sm:w-auto">
              Refresh
            </button>
          </div>

          <div className="max-h-[62vh] overflow-auto rounded-[24px] border border-canvas-200">
            <table>
              <thead>
                <tr>
                  <th>Description</th>
                  <th>Section</th>
                  <th>Item No</th>
                  <th>Item Code</th>
                  <th>UOM</th>
                  <th>Order Qty</th>
                  <th>Unit Price</th>
                  <th>Value</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredBoqItems.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-14 text-center text-[15px] text-ink-500">
                      No BOQ items found.
                    </td>
                  </tr>
                ) : (
                  filteredBoqItems.map((item, index) => {
                    const key = item?.boq_id || item?.id || item?.item_no || `${item?.description}-${index}`
                    const draftQuantity = boqDrafts[key]

                    return (
                      <tr key={key}>
                        <td className="max-w-[420px] font-medium text-ink-900">{item?.description || '—'}</td>
                        <td className="max-w-[220px] text-brand-700">{item?.category || item?.section || '—'}</td>
                        <td className="num">{item?.item_no || '—'}</td>
                        <td className="num">{item?.item_code || item?.hsn || item?.sac_code || '—'}</td>
                        <td>{item?.unit || '—'}</td>
                        <td className="num">{item?.quantity || item?.qty || '0'}</td>
                        <td className="num">{item?.rate ? `₹${Number(item.rate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}</td>
                        <td className="num">{item?.amount ? `₹${Number(item.amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}</td>
                        <td>
                          <div className="flex flex-wrap justify-end gap-2">
                            {draftQuantity ? (
                              <>
                                <div className="flex h-12 items-center overflow-hidden rounded-full border border-canvas-200 bg-white shadow-sm">
                                  <button
                                    type="button"
                                    onClick={() => changeBoqDraftByStep(key, -1)}
                                    className="flex h-full w-12 items-center justify-center text-xl text-ink-700 hover:bg-canvas-50"
                                  >
                                    -
                                  </button>
                                  <input
                                    type="number"
                                    min="0"
                                    value={draftQuantity?.quantity ?? 1}
                                    onChange={(e) => updateBoqQuantity(key, e.target.value)}
                                    className="h-full w-16 border-x border-canvas-200 bg-white px-2 text-center text-[18px] font-semibold text-ink-900 outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => changeBoqDraftByStep(key, 1)}
                                    className="flex h-full w-12 items-center justify-center text-2xl text-ink-700 hover:bg-canvas-50"
                                  >
                                    +
                                  </button>
                                </div>
                                <button type="button" onClick={() => addBoqItemToDescription(item)} className="btn-primary rounded-full px-6 py-3 shadow-sm shadow-brand-500/25">
                                  Apply
                                </button>
                              </>
                            ) : (
                              <>
                                {boqAddedCounts[key] ? (
                                  <div className="inline-flex items-center rounded-full bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-700">
                                    {boqAddedCounts[key]} added
                                  </div>
                                ) : null}
                                <button type="button" onClick={() => openBoqDraft(key)} className="btn-primary rounded-full px-6 py-3 shadow-sm shadow-brand-500/25">
                                  <Plus size={16} />
                                  Add
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>
    </div>
  )
}

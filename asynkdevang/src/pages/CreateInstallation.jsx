import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Layers, Plus, Save, Search, Trash2 } from 'lucide-react'
import { useApp } from '../context/AppContext'
import Modal from '../components/Modal'
import { createInstallationSheetsFromRows, findBoqItemForRow, getPendingInstallationExcel } from '../lib/installationExcel'

const InstallationSheetEditor = lazy(() => import('../components/InstallationSheetEditor'))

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
    totalQuantity: '',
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

function normalizeItemRow(item, index) {
  return {
    id: createRowId('installation-row'),
    srNo: item?.sr_no || item?.srNo || index + 1,
    itemNo: item?.item_no || item?.itemNo || '',
    description: item?.description || item?.item_name || item?.name || '',
    itemCode: item?.item_code || item?.boq_item_code || item?.itemCode || '',
    brandName: item?.brand_name || item?.brandName || '',
    specification: item?.specification || item?.specifications || item?.spec || '',
    unit: item?.unit || item?.uom || '',
    quantity: String(item?.quantity ?? item?.qty ?? ''),
    totalQuantity: String(item?.issued_qty ?? item?.boq_issued_qty ?? item?.totalQuantity ?? ''),
    value: String(item?.value ?? item?.rate ?? item?.amount ?? ''),
    sourceItem: item,
    inventoryId: item?.inventory_id || item?.inventoryId || null,
    boqId: item?.boq_id || item?.boqId || item?.id || null,
    flatAllocations: Array.isArray(item?.flats) ? item.flats : Array.isArray(item?.flat_allocations) ? item.flat_allocations : [],
  }
}

function normalizeInstallationResponse(payload) {
  const source = payload?.installation || payload?.data?.installation || payload?.data || payload || {}
  const location = source?.location && typeof source.location === 'object' ? source.location : {}
  const items = Array.isArray(source?.item_description)
    ? source.item_description
    : Array.isArray(source?.items)
      ? source.items
      : []

  return {
    raw: source,
    sampleId: source?.sample_id || '',
    form: {
      projectId: source?.project_id || '',
      installationId: source?.installation_no || source?.installation_id || source?.id || '',
      buildingName: source?.building_name || source?.project_name || '',
      siteName: source?.site_name || source?.location_name || '',
      workDone: source?.work_done || '',
      floorShaft: location?.floor ?? source?.floor ?? source?.floors ?? '',
      flatZone: source?.flats ?? location?.flat_no ?? location?.flats ?? '',
      block: location?.block || '',
      wing: location?.wing || '',
      coordinates: location?.coordinates || '',
    },
    itemRows: items.map(normalizeItemRow),
  }
}

function extractSamples(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.samples)) return payload.samples
  if (Array.isArray(payload?.data?.samples)) return payload.data.samples
  if (Array.isArray(payload?.data)) return payload.data
  if (Array.isArray(payload?.items)) return payload.items
  return []
}

function normalizeSampleForInstallation(payload, projectName) {
  const source = payload?.sample || payload?.data?.sample || payload?.data || payload || {}
  const location = source?.location && typeof source.location === 'object' ? source.location : {}
  const items = Array.isArray(source?.item_description) ? source.item_description : Array.isArray(source?.items) ? source.items : []

  return {
    form: {
      installationId: source?.installation_id || source?.sample_id || '',
      buildingName: source?.building_name || source?.project_name || projectName,
      siteName: source?.site_name || source?.location_name || '',
      workDone: source?.work_done || '',
      floorShaft: location?.floor ?? source?.floor ?? '',
      flatZone: source?.flats ?? location?.flat_no ?? '',
      block: location?.block || '',
      wing: location?.wing || '',
      coordinates: location?.coordinates || '',
    },
    items: items.map(normalizeItemRow),
  }
}

export default function CreateInstallation() {
  const { id, installationId } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { projects, authToken, user } = useApp()
  const project = projects.find((entry) => String(entry.id) === String(id))
  const projectName = project?.name || 'Project'
  const isEditMode = Boolean(installationId)
  const format = (searchParams.get('format') || 'hiranandani').toLowerCase()
  const [isRustomjeeFormat, setIsRustomjeeFormat] = useState(format === 'rustomjee')
  const usesSampleSource = !isEditMode && (format === 'lodha' || isRustomjeeFormat)
  const isExcelFormat = !isEditMode && format === 'excel'
  const [excelFile] = useState(() => (isExcelFormat ? getPendingInstallationExcel() : null))

  const [boqItems, setBoqItems] = useState([])
  const [boqLoading, setBoqLoading] = useState(false)
  const [boqError, setBoqError] = useState('')
  const [documents, setDocuments] = useState([])
  const [form, setForm] = useState({
    projectId: id || '',
    installationId: '',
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
  const [installationLoading, setInstallationLoading] = useState(false)
  const [installationError, setInstallationError] = useState('')
  const [samples, setSamples] = useState([])
  const [selectedSampleId, setSelectedSampleId] = useState('')
  const [samplesLoading, setSamplesLoading] = useState(false)
  const [sampleError, setSampleError] = useState('')
  const [sampleLoading, setSampleLoading] = useState(false)
  const [rustomjeeItems, setRustomjeeItems] = useState([])
  const [rustomjeeSelections, setRustomjeeSelections] = useState({})
  const [installationSheetVersion, setInstallationSheetVersion] = useState(0)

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
      if (!id || (usesSampleSource && !isEditMode)) return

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
  }, [id, authToken, isEditMode, usesSampleSource])

  useEffect(() => {
    const loadSamples = async () => {
      if (!id || (!usesSampleSource && !isExcelFormat)) return

      setSamplesLoading(true)
      setSampleError('')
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
        if (!response.ok) throw new Error(data?.message || data?.detail || `Failed to load samples (${response.status}).`)
        setSamples(extractSamples(data))
      } catch (error) {
        setSampleError(error.message || 'Unable to load project samples.')
        setSamples([])
      } finally {
        setSamplesLoading(false)
      }
    }

    loadSamples()
  }, [authToken, id, usesSampleSource, isExcelFormat])

  useEffect(() => {
    const loadInstallation = async () => {
      if (!isEditMode || !installationId) return

      setInstallationLoading(true)
      setInstallationError('')
      setSaveError('')

      try {
        const response = await fetch(`${API_BASE_URL}/api/installation/${installationId}`, {
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })

        const text = await response.text()
        const data = text ? JSON.parse(text) : null

        if (!response.ok) {
          throw new Error(data?.message || data?.detail || `Failed to load installation (${response.status}).`)
        }

        const normalized = normalizeInstallationResponse(data)
        setForm({
          ...normalized.form,
          projectId: normalized.form.projectId || id || '',
          buildingName: normalized.form.buildingName || projectName,
        })
        setItemRows(normalized.itemRows)
        setInstallationSheetVersion((current) => current + 1)
        setSelectedSampleId(normalized.sampleId)

        const hasFlatAllocations = normalized.itemRows.some((item) => item.flatAllocations.length > 0)
        if (hasFlatAllocations) {
          setIsRustomjeeFormat(true)
          setRustomjeeItems(normalized.itemRows)
          setRustomjeeSelections(
            Object.fromEntries(
              normalized.itemRows.map((item) => [
                item.id,
                {
                  selected: true,
                  rooms: item.flatAllocations.map((flat) => ({
                    id: createRowId('rustomjee-flat'),
                    roomNo: flat?.flat_no || '',
                    ckQuantity: String(flat?.['C+K'] ?? 0),
                    mQuantity: String(flat?.M ?? 0),
                  })),
                },
              ])
            )
          )
        }
      } catch (error) {
        setInstallationError(error.message || 'Unable to load installation details.')
      } finally {
        setInstallationLoading(false)
      }
    }

    loadInstallation()
  }, [authToken, id, isEditMode, projectName, installationId])

  const floors = toNumber(form.floorShaft)
  const flatsCount = toNumber(form.flatZone)
  const multiplier = floors * flatsCount

  const previewRows = useMemo(
    () =>
      itemRows.map((row, index) => {
        const quantity = toNumber(row.quantity)
        const directTotalQuantity = toNumber(row.totalQuantity)
        const totalQuantity = directTotalQuantity > 0 ? directTotalQuantity : multiplier > 0 ? quantity * multiplier : quantity

        return {
          ...row,
          srNo: row.srNo || index + 1,
          quantity,
          totalQuantity,
        }
      }),
    [itemRows, multiplier]
  )

  const canSaveInstallation =
    form.installationId.trim() &&
    String(form.flatZone).trim() &&
    String(form.floorShaft).trim() &&
    itemRows.length > 0

  const filteredBoqItems = useMemo(() => {
    const query = boqQuery.trim().toLowerCase()
    if (!query) return boqItems
    return boqItems.filter((item) =>
      `${item?.description || ''} ${item?.category || item?.section || ''} ${item?.item_no || ''} ${item?.item_code || ''} ${item?.unit || ''}`
        .toLowerCase()
        .includes(query)
    )
  }, [boqItems, boqQuery])

  const handleItemChange = (rowId, key, value) => {
    setItemRows((current) => current.map((row) => (row.id === rowId ? { ...row, [key]: value } : row)))
  }

  const handleDeleteItem = (rowId) => {
    setItemRows((current) => current.filter((row) => row.id !== rowId))
  }

  const handleAddItem = () => {
    setItemRows((current) => [...current, { ...emptyItemRow(), srNo: current.length + 1 }])
  }

  const handleExcelItemsChange = useCallback((rows) => setItemRows(rows), [])

  const handleClearTable = () => {
    setItemRows([])
  }

  // Excel mode: the sheet editor writes the sample's items into the sheet; here we only fetch them and fill the form.
  const loadSampleForExcel = useCallback(
    async (sampleId) => {
      const response = await fetch(`${API_BASE_URL}/api/sample/${sampleId}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })
      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok) throw new Error(data?.message || data?.detail || `Failed to load sample (${response.status}).`)

      const normalized = normalizeSampleForInstallation(data, projectName)
      setSelectedSampleId(sampleId)
      setForm((current) => ({
        ...current,
        ...Object.fromEntries(Object.entries(normalized.form).filter(([, value]) => value !== '' && value != null)),
        projectId: id || current.projectId,
      }))
      return normalized.items
    },
    [authToken, id, projectName]
  )

  const handleSampleSelect = async (sampleId) => {
    setSelectedSampleId(sampleId)
    setSampleError('')
    if (!sampleId) {
      if (isRustomjeeFormat) {
        setRustomjeeItems([])
        setRustomjeeSelections({})
        setItemRows([])
      }
      return
    }

    setSampleLoading(true)
    try {
      const response = await fetch(`${API_BASE_URL}/api/sample/${sampleId}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })
      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok) throw new Error(data?.message || data?.detail || `Failed to load sample (${response.status}).`)

      const normalized = normalizeSampleForInstallation(data, projectName)
      setForm((current) => ({ ...current, ...normalized.form, projectId: id || current.projectId }))
      if (isRustomjeeFormat) {
        setItemRows([])
        setRustomjeeItems(normalized.items)
        setRustomjeeSelections(
          Object.fromEntries(
            normalized.items.map((item) => [
              item.id,
              { selected: false, rooms: [] },
            ])
          )
        )
      } else {
        setItemRows(normalized.items)
      }
      setBoqAddedCounts({})
    } catch (error) {
      setSampleError(error.message || 'Unable to load sample details.')
    } finally {
      setSampleLoading(false)
    }
  }

  const updateRustomjeeSelection = (rowId, updates) => {
    setRustomjeeSelections((current) => ({
      ...current,
      [rowId]: { ...(current[rowId] || { selected: false, rooms: [] }), ...updates },
    }))
  }

  const toggleRustomjeeItem = (rowId, selected) => {
    setRustomjeeSelections((current) => {
      const selection = current[rowId] || { selected: false, rooms: [] }
      return {
        ...current,
        [rowId]: {
          ...selection,
          selected,
          rooms: selected && !selection.rooms.length ? [{ id: createRowId('rustomjee-room'), roomNo: '', ckQuantity: '', mQuantity: '' }] : selection.rooms,
        },
      }
    })
  }

  const updateRustomjeeRoom = (itemId, roomId, key, value) => {
    setRustomjeeSelections((current) => {
      const selection = current[itemId] || { selected: false, rooms: [] }
      const sampleItem = rustomjeeItems.find((item) => item.id === itemId)
      const sampleQuantity = toNumber(sampleItem?.totalQuantity || sampleItem?.quantity)
      const nextValue = key === 'ckQuantity' || key === 'mQuantity'
        ? Math.min(
            Math.max(0, toNumber(value)),
            Math.max(
              0,
              sampleQuantity - selection.rooms.reduce((total, room) => {
                if (room.id !== roomId) return total + toNumber(room.ckQuantity) + toNumber(room.mQuantity)
                return total + toNumber(key === 'ckQuantity' ? room.mQuantity : room.ckQuantity)
              }, 0)
            )
          )
        : value

      return {
        ...current,
        [itemId]: {
          ...selection,
          rooms: selection.rooms.map((room) => (room.id === roomId ? { ...room, [key]: nextValue } : room)),
        },
      }
    })
  }

  const addRustomjeeRoom = (itemId) => {
    setRustomjeeSelections((current) => ({
      ...current,
      [itemId]: {
        ...(current[itemId] || { selected: true, rooms: [] }),
        rooms: [...(current[itemId]?.rooms || []), { id: createRowId('rustomjee-room'), roomNo: '', ckQuantity: '', mQuantity: '' }],
      },
    }))
  }

  const removeRustomjeeRoom = (itemId, roomId) => {
    setRustomjeeSelections((current) => ({
      ...current,
      [itemId]: {
        ...(current[itemId] || { selected: false, rooms: [] }),
        rooms: (current[itemId]?.rooms || []).filter((room) => room.id !== roomId),
      },
    }))
  }

  const getRustomjeeItemTotal = (selection) =>
    (selection?.rooms || []).reduce((total, room) => total + toNumber(room.ckQuantity) + toNumber(room.mQuantity), 0)

  const getRustomjeeSampleQuantity = (item) => {
    const issuedQuantity = toNumber(item?.totalQuantity)
    return issuedQuantity > 0 ? issuedQuantity : toNumber(item?.quantity)
  }

  const useSelectedRustomjeeItems = () => {
    const selectedRows = rustomjeeItems
      .filter((item) => rustomjeeSelections[item.id]?.selected && getRustomjeeItemTotal(rustomjeeSelections[item.id]) > 0)
      .map((item, index) => {
        const quantityUsed = getRustomjeeItemTotal(rustomjeeSelections[item.id])
        return {
          ...item,
          id: createRowId('rustomjee-row'),
          srNo: index + 1,
          quantity: String(quantityUsed),
          // A selected quantity is the installation quantity, not a floor/flat multiplier input.
          totalQuantity: String(quantityUsed),
          flatAllocations: (rustomjeeSelections[item.id]?.rooms || []).map((room) => ({
            flat_no: room.roomNo || '',
            'C+K': toNumber(room.ckQuantity),
            M: toNumber(room.mQuantity),
            Total: toNumber(room.ckQuantity) + toNumber(room.mQuantity),
          })),
        }
      })

    setItemRows(selectedRows)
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
      totalQuantity: '',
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

  const linkExcelRowToBoq = (row) => {
    const match = findBoqItemForRow(row, boqItems)
    if (!match) return row
    return { ...row, boqId: match.boq_id || match.id || null, inventoryId: match.inventory_id || match.inventoryId || null }
  }

  const createInstallationPayload = () => ({
    installation_id: form.installationId.trim(),
    project_id: Number(form.projectId || id) || 0,
    sample_id: selectedSampleId || '',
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
    item_description: (isExcelFormat ? previewRows.map(linkExcelRowToBoq) : previewRows).map((row, index) => ({
      sr_no: Number(row.srNo) || index + 1,
      item_name: row.description?.trim() || row.itemNo?.trim() || `Item ${index + 1}`,
      item_code: row.itemCode?.trim() || row.itemNo?.trim() || '',
      item_no: row.itemNo?.trim() || '',
      brand_name: row.brandName?.trim() || '',
      description: row.description?.trim() || '',
      specification: row.specification?.trim() || '',
      unit: row.unit?.trim() || '',
      quantity: Number(row.quantity) || 0,
      value: Number(row.value) || 0,
      inventory_id: row.inventoryId ?? null,
      issued_qty: Number(row.totalQuantity) || 0,
      boq_id: row.boqId ?? null,
      boq_issued_qty: Number(row.totalQuantity) || 0,
      flats: (Array.isArray(row.flatAllocations) ? row.flatAllocations : []).map((flat) => ({
        flat_no: flat?.flat_no || flat?.roomNo || '',
        'C+K': Number(flat?.['C+K'] ?? flat?.ckQuantity) || 0,
        M: Number(flat?.M ?? flat?.mQuantity) || 0,
        Total: Number(flat?.Total ?? flat?.total) || 0,
      })),
    })),
  })

  const saveEditedInstallation = async (payload) => {
    const response = await fetch(`${API_BASE_URL}/api/installation/${installationId}`, {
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
      throw new Error(data?.message || data?.detail || `Failed to update installation (${response.status}).`)
    }

    return data
  }

  const handleSaveInstallation = async () => {
    if (!canSaveInstallation) {
      setSaveError(
        isExcelFormat
          ? 'Installation ID, flat, floor, and at least one item row in the sheet are required.'
          : 'Installation ID, flat, floor, and item description are required.'
      )
      return
    }

    setSaveLoading(true)
    setSaveError('')

    try {
      const payload = createInstallationPayload()

      if (isEditMode) {
        await saveEditedInstallation(payload)
        navigate(`/projects/${id}/installations/${installationId}`)
      } else {
        const response = await fetch(`${API_BASE_URL}/api/installation`, {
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
          throw new Error(data?.message || data?.detail || `Failed to create installation (${response.status}).`)
        }

        navigate(`/projects/${id}/installations`)
      }
    } catch (error) {
      const message = error.message || `Unable to ${isEditMode ? 'update' : 'create'} installation.`
      if (message.toLowerCase().includes('duplicate key')) {
        setSaveError('The installation is already created.')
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
          <h1 className="text-[32px] font-bold text-ink-950">{isEditMode ? 'Edit Installation' : 'Create Installation'}</h1>
          <p className="mt-1 text-[16px] text-ink-500">
            {isEditMode ? 'Update the installation details and save them to the system.' : 'Fill the installation details and save them to the system.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {isEditMode ? (
            <button
              type="button"
              onClick={() => navigate(`/projects/${id}/installations/${installationId}`)}
              className="btn-secondary"
            >
              <ArrowLeft size={15} />
              Back to Preview
            </button>
          ) : (
            <button type="button" onClick={() => navigate(`/projects/${id}/installations`)} className="btn-secondary">
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={handleSaveInstallation}
            className="btn-primary px-8"
            disabled={saveLoading || installationLoading || !canSaveInstallation}
          >
            <Save size={17} />
            {saveLoading ? (isEditMode ? 'Updating…' : 'Saving…') : isEditMode ? 'Update' : 'Save'}
          </button>
        </div>
      </div>

      <div className="card rounded-[24px] p-6">
        {installationError ? (
          <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {installationError}
          </div>
        ) : null}

        {installationLoading ? (
          <div className="rounded-[18px] border border-brand-100 bg-brand-50 px-4 py-4 text-sm text-brand-700">
            Loading installation details...
          </div>
        ) : null}

        <div className="grid gap-4 xl:grid-cols-4">
          <div>
            <label className="label text-[14px] uppercase tracking-[0.02em]">Project ID</label>
            <input className="input h-10 px-3 py-2 text-[15px]" value={form.projectId} readOnly />
          </div>
          {usesSampleSource ? (
            <div>
              <label className="label text-[14px] uppercase tracking-[0.02em]">Sample</label>
              <select
                className="input h-10 w-full px-3 py-2 text-[15px]"
                value={selectedSampleId}
                onChange={(event) => handleSampleSelect(event.target.value)}
                disabled={samplesLoading || sampleLoading}
              >
                <option value="">Select a sample</option>
                {samples.map((sample, index) => {
                  const sampleId = sample?.sample_id || sample?.id || sample?.uuid || `sample-${index + 1}`
                  return <option key={sampleId} value={sampleId}>{sample?.sample_id || sample?.sample_name || sample?.name || sampleId}</option>
                })}
              </select>
              <p className={`mt-2 text-[13px] ${sampleError ? 'text-rose-700' : 'text-ink-500'}`}>
                {sampleError || (sampleLoading ? 'Loading sample details...' : 'Select a sample to load details.')}
              </p>
            </div>
          ) : null}
          <div>
            <label className="label text-[14px] uppercase tracking-[0.02em]">Installation ID</label>
            <input
              className="input h-10 px-3 py-2 text-[15px]"
              value={form.installationId}
              onChange={(e) => setForm({ ...form, installationId: e.target.value })}
              placeholder="Enter installation ID (e.g. INSTALLATION-001)"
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
              type="text"
              className="input h-10 px-3 py-2 text-[15px]"
              value={form.floorShaft}
              onChange={(e) => setForm({ ...form, floorShaft: e.target.value })}
            />
          </div>
          <div>
            <label className="label text-[14px] uppercase tracking-[0.02em]">Flat/Zone</label>
            <input
              type="text"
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
        </div>

        {isExcelFormat || isEditMode ? (
          <Suspense fallback={<div className="mt-5 rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-700">Loading sheet editor...</div>}>
            <InstallationSheetEditor
              key={isEditMode ? `installation-sheet-${installationSheetVersion}` : 'new-installation-sheet'}
              initialFile={excelFile}
              initialSheets={isEditMode ? createInstallationSheetsFromRows(itemRows) : undefined}
              initialFileName={isEditMode ? `installation-${form.installationId || installationId}.xlsx` : ''}
              onItemsChange={handleExcelItemsChange}
              boqItems={boqItems}
              boqLoading={boqLoading}
              samples={samples}
              samplesLoading={samplesLoading}
              onLoadSample={loadSampleForExcel}
              onSave={handleSaveInstallation}
              saveLoading={saveLoading}
            />
          </Suspense>
        ) : <div className="mt-5 rounded-[24px] border border-canvas-200 bg-canvas-50/60 p-4">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div>
              <h2 className="text-[18px] font-bold text-ink-950">{isRustomjeeFormat ? 'Sample Items' : 'Item Description'}</h2>
              <p className="mt-1 text-[14px] text-ink-500">
                {isRustomjeeFormat
                  ? 'Select installed sample items and enter the quantity used for each item.'
                  : 'Editable rows with calculated total quantity from quantity x floors x flats.'}
              </p>
              {!isRustomjeeFormat ? <p className="mt-1 text-[13px] text-ink-500">If direct total quantity is filled, that value is used directly instead of the multiplier.</p> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isRustomjeeFormat ? (
                <button type="button" onClick={useSelectedRustomjeeItems} className="btn-primary" disabled={!Object.values(rustomjeeSelections).some((entry) => entry.selected && getRustomjeeItemTotal(entry) > 0)}>
                  Use Selected Items
                </button>
              ) : (
                <>
                  <p className="shrink-0 text-[15px] font-semibold text-ink-700">{itemRows.length} row(s)</p>
                  {!usesSampleSource ? (
                    <button type="button" onClick={handleImportFromBoq} className="btn-primary min-w-[160px] px-3 py-2 text-sm">
                      <Layers size={16} />
                      View Items in BOQ
                    </button>
                  ) : null}
                  <button type="button" onClick={handleAddItem} className="btn-secondary min-w-[120px] px-3 py-2 text-sm">
                    <Plus size={16} />
                    Add Item
                  </button>
                  <button type="button" onClick={handleClearTable} className="btn-secondary min-w-[120px] px-3 py-2 text-sm" disabled={!itemRows.length}>
                    Clear Table
                  </button>
                </>
              )}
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

          {isRustomjeeFormat ? (
            rustomjeeItems.length ? (
              <div className="mt-5 overflow-auto rounded-[18px] border border-canvas-200 bg-white">
                <table className="min-w-full border-collapse">
                  <thead>
                    <tr className="bg-canvas-50">
                      <th className="border-b border-canvas-200 px-5 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Select</th>
                      <th className="border-b border-canvas-200 px-5 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Item No</th>
                      <th className="border-b border-canvas-200 px-5 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Description</th>
                      <th className="border-b border-canvas-200 px-5 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Unit</th>
                      <th className="border-b border-canvas-200 px-5 py-3 text-right text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Total Quantity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rustomjeeItems.map((item) => {
                      const selection = rustomjeeSelections[item.id] || { selected: false, rooms: [] }
                      const itemTotal = getRustomjeeItemTotal(selection)
                      const sampleQuantity = getRustomjeeSampleQuantity(item)
                      return (
                        <React.Fragment key={item.id}>
                          <tr>
                            <td className="border-b border-canvas-200 px-5 py-4">
                              <input type="checkbox" className="h-4 w-4 rounded border-canvas-200 text-brand-500" checked={selection.selected} onChange={(event) => toggleRustomjeeItem(item.id, event.target.checked)} />
                            </td>
                            <td className="border-b border-canvas-200 px-5 py-4 text-[14px] font-semibold text-ink-950">{item.itemNo || '-'}</td>
                            <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{item.description || '-'}</td>
                            <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{item.unit || '-'}</td>
                            <td className="border-b border-canvas-200 px-5 py-4 text-right text-[14px] font-bold text-ink-950">{sampleQuantity}</td>
                          </tr>
                          {selection.selected ? (
                            <tr>
                              <td colSpan={5} className="border-b border-canvas-200 bg-canvas-50/60 px-5 py-4">
                                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                                  <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-ink-500">Flat-wise Quantity</p>
                                  <button type="button" onClick={() => addRustomjeeRoom(item.id)} className="btn-secondary btn-sm px-3 py-1.5 text-[12px]">
                                    <Plus size={14} />
                                    Add Flat
                                  </button>
                                </div>
                                <div className="overflow-auto rounded-xl border border-canvas-200 bg-white">
                                  <table className="min-w-[580px] border-collapse">
                                    <thead>
                                      <tr className="bg-canvas-50">
                                        <th className="border-b border-canvas-200 px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500">Flat No</th>
                                        <th className="border-b border-canvas-200 px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500">C+K</th>
                                        <th className="border-b border-canvas-200 px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500">M</th>
                                        <th className="border-b border-canvas-200 px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500">Total</th>
                                        <th className="border-b border-canvas-200 px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500">Action</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {selection.rooms.map((room) => {
                                        const roomTotal = toNumber(room.ckQuantity) + toNumber(room.mQuantity)
                                        const otherRoomsTotal = itemTotal - roomTotal
                                        const ckMax = Math.max(0, sampleQuantity - otherRoomsTotal - toNumber(room.mQuantity))
                                        const mMax = Math.max(0, sampleQuantity - otherRoomsTotal - toNumber(room.ckQuantity))
                                        return (
                                          <tr key={room.id}>
                                            <td className="border-b border-canvas-200 px-4 py-2"><input className="input h-9 min-w-[150px] px-3 py-2 text-[13px]" value={room.roomNo} onChange={(event) => updateRustomjeeRoom(item.id, room.id, 'roomNo', event.target.value)} placeholder="Flat no" /></td>
                                            <td className="border-b border-canvas-200 px-4 py-2"><input type="number" min="0" max={ckMax} className="input h-9 w-28 px-3 py-2 text-[13px]" value={room.ckQuantity} onChange={(event) => updateRustomjeeRoom(item.id, room.id, 'ckQuantity', event.target.value)} /></td>
                                            <td className="border-b border-canvas-200 px-4 py-2"><input type="number" min="0" max={mMax} className="input h-9 w-28 px-3 py-2 text-[13px]" value={room.mQuantity} onChange={(event) => updateRustomjeeRoom(item.id, room.id, 'mQuantity', event.target.value)} /></td>
                                            <td className="border-b border-canvas-200 px-4 py-2 text-right text-[13px] font-semibold text-ink-950">{roomTotal}</td>
                                            <td className="border-b border-canvas-200 px-4 py-2 text-right"><button type="button" onClick={() => removeRustomjeeRoom(item.id, room.id)} className="text-[13px] font-semibold text-rose-600 hover:text-rose-700">Remove</button></td>
                                          </tr>
                                        )
                                      })}
                                    </tbody>
                                  </table>
                                </div>
                                <div className="mt-3 flex flex-wrap items-center justify-between rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-[13px]">
                                  <span className="font-semibold text-brand-800">Total quantity selected</span>
                                  <span className="font-bold text-ink-950">{itemTotal} / {sampleQuantity}</span>
                                </div>
                              </td>
                            </tr>
                          ) : null}
                        </React.Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : <p className="mt-5 rounded-[18px] border border-dashed border-canvas-200 bg-white px-4 py-8 text-center text-[14px] text-ink-500">Select a sample to view its items.</p>
          ) : null}
        </div>}

        {!isRustomjeeFormat && !isExcelFormat ? <div className="mt-5 rounded-[24px] border border-canvas-200 bg-white p-5">
          {itemRows.length === 0 ? (
            <div className="flex min-h-[160px] flex-col items-center justify-center gap-4 text-center">
              <p className="max-w-2xl text-[15px] text-ink-500">
                No items added yet. {usesSampleSource ? 'Select a sample or add a manual row here.' : 'Use View Items in BOQ or add a manual row here.'}
              </p>
              <button type="button" onClick={handleAddItem} className="btn-primary min-w-[170px] px-4 py-2">
                <Plus size={18} />
                Add Item
              </button>
            </div>
          ) : (
            <div className="scrollbar-hidden max-h-[420px] overflow-auto rounded-[22px] border border-canvas-200">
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
                        value={row.totalQuantity}
                        onChange={(e) => handleItemChange(row.id, 'totalQuantity', e.target.value)}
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
        </div> : null}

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
                      <td className="num text-right">{row.totalQuantity || '—'}</td>
                      <td className="num text-right font-semibold text-ink-950">{row.totalQuantity}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="mt-6 flex justify-end">
            <button
              type="button"
              onClick={handleSaveInstallation}
              className="btn-primary min-w-[150px] px-4 py-2"
              disabled={saveLoading || installationLoading || !canSaveInstallation}
            >
              <Save size={18} />
              {saveLoading ? (isEditMode ? 'Updating…' : 'Saving…') : isEditMode ? 'Update' : 'Save'}
            </button>
          </div>
        </div>

        <div className="mt-5 text-sm text-ink-500">
          <Link to={`/projects/${id}/boq`} className="text-brand-600 hover:text-brand-700">
            Open BOQ Management
          </Link>
          {' '}to review or refresh source items before {isEditMode ? 'updating' : 'creating'} the installation.
        </div>
      </div>

      <Modal
        open={showBoqModal}
        onClose={() => setShowBoqModal(false)}
        title="BOQ Items"
        description="Browse and add BOQ items into the installation."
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

import React, { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Upload, Plus, RefreshCw, Search, Pencil, Trash2, Eye, Merge } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import Modal from '../components/Modal'
import { parseBoqPdf } from '../lib/boqPdf'

const API_BASE_URL = 'https://api.madhuram.enterprises'
const inr = (n) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`
const boqFormats = [
  {
    id: 'lodha',
    title: 'Lodha',
    description: 'Lodha BOQ format',
  },
  {
    id: 'hiranandani',
    title: 'Hiranandani',
    description: 'Hiranandani BOQ format',
  },
  {
    id: 'rustomjee',
    title: 'Rustomjee',
    description: 'Rustomjee table-row format',
  },
]
function toNumber(value, fallback = 0) {
  const parsed = Number(String(value ?? '').replace(/,/g, '').trim())
  return Number.isFinite(parsed) ? parsed : fallback
}

function getActorName(value) {
  if (!value) return '-'
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim() || '-'
  if (typeof value !== 'object') return String(value)
  const name = value.name || value.user_name || value.full_name || [value.first_name, value.last_name].filter(Boolean).join(' ') || value.username || value.email || value.id || value.user_id
  return name ? String(name) : '-'
}

export default function BOQManagement() {
  const pageSizeOptions = [10, 20, 30, 100, 200, 500]
  const { id } = useParams()
  const projectId = Number(id) || 0
  const { projects, authToken, user } = useApp()
  const project = projects.find((p) => p.id === id)
  const name = project?.name || 'Project'
  const [items, setItems] = useState([])
  const [query, setQuery] = useState('')
  const [showFormatModal, setShowFormatModal] = useState(false)
  const [selectedFormat, setSelectedFormat] = useState('')
  const [showImportModal, setShowImportModal] = useState(false)
  const [selectedFile, setSelectedFile] = useState(null)
  const [importLoading, setImportLoading] = useState(false)
  const [importError, setImportError] = useState('')
  const [importSummary, setImportSummary] = useState('')
  const [previewRows, setPreviewRows] = useState([])
  const [previewFile, setPreviewFile] = useState(null)
  const [showPreviewModal, setShowPreviewModal] = useState(false)
  const [previewQuery, setPreviewQuery] = useState('')
  const [syncLoading, setSyncLoading] = useState(false)
  const [syncError, setSyncError] = useState('')
  const [showAddItemModal, setShowAddItemModal] = useState(false)
  const [addItemLoading, setAddItemLoading] = useState(false)
  const [addItemError, setAddItemError] = useState('')
  const [showEditItemModal, setShowEditItemModal] = useState(false)
  const [editItemLoading, setEditItemLoading] = useState(false)
  const [editItemError, setEditItemError] = useState('')
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [selectedBoqIds, setSelectedBoqIds] = useState([])
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false)
  const [showMergeModal, setShowMergeModal] = useState(false)
  const [mergeGroups, setMergeGroups] = useState([])
  const [mergeLoading, setMergeLoading] = useState(false)
  const [mergeError, setMergeError] = useState('')
  const [detailItem, setDetailItem] = useState(null)
  const [editItem, setEditItem] = useState({
    id: '',
    category: '',
    item_no: '',
    item_code: '',
    description: '',
    floor: '',
    unit: '',
    quantity: '',
    rate: '',
    amount: '',
    boq_file: null,
  })
  const [showBulkEditModal, setShowBulkEditModal] = useState(false)
  const [bulkEditRows, setBulkEditRows] = useState([])
  const [bulkEditLoading, setBulkEditLoading] = useState(false)
  const [bulkEditError, setBulkEditError] = useState('')
  const [bulkEditQuery, setBulkEditQuery] = useState('')
  const [descriptionRemoveText, setDescriptionRemoveText] = useState('')
  const [quantityAdjustment, setQuantityAdjustment] = useState('')
  const [itemNoPrefix, setItemNoPrefix] = useState('')
  const [itemNoSuffix, setItemNoSuffix] = useState('')
  const [unitBulkValue, setUnitBulkValue] = useState('')
  const [floorBulkValue, setFloorBulkValue] = useState('')
  const [itemCodeBulkValue, setItemCodeBulkValue] = useState('')
  const [bulkEditSelectedIds, setBulkEditSelectedIds] = useState([])
  const [bulkToolsHeight, setBulkToolsHeight] = useState(320)
  const [bulkTableHeight, setBulkTableHeight] = useState(520)
  const bulkResizeRef = useRef(null)
  const [manualItem, setManualItem] = useState({
    category: '',
    item_no: '',
    item_code: '',
    description: '',
    floor: '',
    unit: '',
    quantity: '',
    rate: '',
    amount: '',
    boq_file: null,
  })
  const [itemsLoading, setItemsLoading] = useState(false)
  const [itemsError, setItemsError] = useState('')
  const [installationUsageMap, setInstallationUsageMap] = useState({})
  const [pageSize, setPageSize] = useState(10)
  const [currentPage, setCurrentPage] = useState(1)
  const fileInputRef = useRef(null)
  const selectedFormatMeta = boqFormats.find((format) => format.id === selectedFormat)

  const filtered = items
    .filter((i) => `${i.description} ${i.section} ${i.itemCode}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => {
      const aDate = new Date(a.createdAt || a.updatedAt).getTime()
      const bDate = new Date(b.createdAt || b.updatedAt).getTime()
      return (Number.isNaN(bDate) ? 0 : bDate) - (Number.isNaN(aDate) ? 0 : aDate)
    })
  const hasExistingBoqItems = items.length > 0
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const paginatedItems = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize)
  const allVisibleBoqItemsSelected = paginatedItems.length > 0 && paginatedItems.every((item) => selectedBoqIds.includes(item.boqId || item.id))
  const mergeCandidates = items.filter((item) => selectedBoqIds.some((id) => String(id) === String(item.boqId || item.id)))
  const totalAmount = filtered.reduce((sum, item) => sum + (Number(item.amount) || 0), 0)
  const cgstAmount = totalAmount * 0.09
  const sgstAmount = totalAmount * 0.09
  const finalAmount = totalAmount + cgstAmount + sgstAmount
  const filteredPreviewRows = previewRows.filter((item) =>
    `${item.description} ${item.section} ${item.itemCode} ${item.hsn} ${item.unit}`.toLowerCase().includes(previewQuery.toLowerCase())
  )
  const filteredBulkEditRows = bulkEditRows.filter((row) =>
    `${row.description} ${row.section} ${row.itemCode} ${row.hsn} ${row.floor} ${row.unit}`.toLowerCase().includes(bulkEditQuery.toLowerCase())
  )

  const normalizeBoqItem = (item, index) => {
    const qty = Number(item?.quantity ?? item?.qty ?? item?.orgQty ?? item?.original_qty ?? 0) || 0
    const used = Number(item?.used_quantity ?? item?.used ?? item?.used_qty ?? 0) || 0
    const remaining =
      Number(item?.remaining_quantity ?? item?.remaining ?? item?.remaining_qty ?? qty - used)
    const rate = Number(item?.rate ?? item?.unit_rate ?? 0) || 0
    const amount = Number(item?.amount ?? item?.total_amount ?? qty * rate) || 0

    return {
      id: item?.id || item?.uuid || item?.item_id || `boq-${index + 1}`,
      boqId: item?.boq_id || item?.id || item?.item_id || item?.uuid || '',
      description: item?.description || item?.item_description || 'Untitled item',
      section: item?.section || item?.category || '',
      itemCode: item?.item_no || item?.itemCode || item?.code || '',
      hsn: item?.hsn || item?.sac_code || '',
      floor: item?.floor || '',
      unit: item?.unit || '—',
      orgQty: qty,
      used,
      installationUsed:
        Number(
          item?.installation_used_quantity ??
          item?.installation_used ??
          item?.installation_qty_used ??
          item?.installation_qty ??
          0
        ) || 0,
      remaining: Number.isFinite(remaining) ? remaining : 0,
      rate,
      amount,
      qtyText: item?.qty_text || '',
      rateText: item?.rate_text || '',
      amountText: item?.amount_text || '',
      createdAt: item?.created_at || item?.date || item?.updated_at || '',
      updatedAt: item?.updated_at || '',
      createdBy: getActorName(item?.created_by_name ?? item?.created_by?.name ?? item?.created_by ?? item?.createdBy),
      updatedBy: getActorName(item?.updated_by_name ?? item?.updated_by?.name ?? item?.updated_by ?? item?.updatedBy),
      mergedItems:
      item?.merged_items || item?.merge_items || item?.mergedItems || item?.mergeItems || item?.merged_boq_items || item?.merged_item_ids || [],
      source: item,
    }
  }

  const getItemId = (item) => item?.boqId || item?.id

  const getMergedItems = (item) => {
    const mergedValue = item?.mergedItems
    const sourceItems = Array.isArray(mergedValue)
      ? mergedValue
      : mergedValue?.items || mergedValue?.merged_items || mergedValue?.merge_items || []
    return sourceItems.map((mergedItem) => {
      const mergedId = typeof mergedItem === 'object'
        ? mergedItem?.boq_id || mergedItem?.id || mergedItem?.item_id
        : mergedItem
      return items.find((candidate) => String(getItemId(candidate)) === String(mergedId)) || mergedItem
    })
  }

  const buildInstallationUsageMap = (installations) => {
    const usage = {}

    ;(Array.isArray(installations) ? installations : []).forEach((installation) => {
      const installationItems = Array.isArray(installation?.item_description)
        ? installation.item_description
        : Array.isArray(installation?.items)
          ? installation.items
          : []

      installationItems.forEach((item) => {
        const quantity = Number(item?.issued_qty ?? item?.boq_issued_qty ?? item?.quantity ?? item?.qty ?? 0) || 0
        if (!quantity) return

        const boqId = String(item?.boq_id ?? '').trim()
        const itemNo = String(item?.item_no ?? '').trim()
        const itemCode = String(item?.item_code ?? '').trim()

        if (boqId) usage[`boq:${boqId}`] = (usage[`boq:${boqId}`] || 0) + quantity
        if (itemNo) usage[`itemNo:${itemNo}`] = (usage[`itemNo:${itemNo}`] || 0) + quantity
        if (itemCode) usage[`itemCode:${itemCode}`] = (usage[`itemCode:${itemCode}`] || 0) + quantity
      })
    })

    return usage
  }

  const getInstallationUsedQuantity = (item) => {
    const boqId = String(item?.boqId ?? item?.source?.boq_id ?? '').trim()
    const itemNo = String(item?.source?.item_no ?? item?.itemCode ?? '').trim()
    const itemCode = String(item?.source?.item_code ?? item?.hsn ?? '').trim()

    return (
      (boqId && installationUsageMap[`boq:${boqId}`]) ||
      (itemNo && installationUsageMap[`itemNo:${itemNo}`]) ||
      (itemCode && installationUsageMap[`itemCode:${itemCode}`]) ||
      item?.installationUsed ||
      0
    )
  }

  const loadBoqItems = async () => {
    if (!id) return

    setItemsLoading(true)
    setItemsError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/boq/project/${id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (response.status === 404) {
        setItems([])
        return
      }
      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load BOQ items (${response.status}).`)
      }

      const sourceItems = Array.isArray(data)
        ? data
        : data?.boqs || data?.data?.boqs || data?.data || data?.items || data?.results || []

      setItems((Array.isArray(sourceItems) ? sourceItems : []).map(normalizeBoqItem))
      setSelectedBoqIds([])
    } catch (error) {
      setItemsError(error.message || 'Unable to load BOQ items.')
      setItems([])
    } finally {
      setItemsLoading(false)
    }
  }

  useEffect(() => {
    loadBoqItems()
  }, [id, authToken])

  useEffect(() => {
    const loadInstallationUsage = async () => {
      if (!id) return

      try {
        const response = await fetch(`${API_BASE_URL}/api/installation/project/${id}`, {
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })

        const text = await response.text()
        const data = text ? JSON.parse(text) : null

        if (response.status === 404) {
          setInstallationUsageMap({})
          return
        }

        if (!response.ok) {
          throw new Error(data?.message || data?.detail || `Failed to load installations (${response.status}).`)
        }

        const sourceInstallations = Array.isArray(data)
          ? data
          : data?.installations || data?.data?.installations || data?.data || data?.items || data?.results || []

        setInstallationUsageMap(buildInstallationUsageMap(sourceInstallations))
      } catch {
        setInstallationUsageMap({})
      }
    }

    loadInstallationUsage()
  }, [id, authToken])

  useEffect(() => {
    setCurrentPage(1)
  }, [query, pageSize])

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages)
    }
  }, [currentPage, totalPages])

  useEffect(() => {
    const handlePointerMove = (event) => {
      if (!bulkResizeRef.current) return

      const { type, startY, startHeight } = bulkResizeRef.current
      const delta = event.clientY - startY

      if (type === 'tools') {
        setBulkToolsHeight(Math.min(720, Math.max(180, startHeight + delta)))
      }

      if (type === 'table') {
        setBulkTableHeight(Math.min(900, Math.max(260, startHeight + delta)))
      }
    }

    const stopResize = () => {
      bulkResizeRef.current = null
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    window.addEventListener('mousemove', handlePointerMove)
    window.addEventListener('mouseup', stopResize)

    return () => {
      window.removeEventListener('mousemove', handlePointerMove)
      window.removeEventListener('mouseup', stopResize)
    }
  }, [])

  const toggleBoqSelection = (boqId) => {
    setSelectedBoqIds((current) =>
      current.includes(boqId) ? current.filter((entry) => entry !== boqId) : [...current, boqId]
    )
  }

  const toggleSelectVisibleBoqItems = (checked) => {
    const visibleIds = paginatedItems.map((item) => item.boqId || item.id)
    setSelectedBoqIds((current) =>
      checked
        ? Array.from(new Set([...current, ...visibleIds]))
        : current.filter((entry) => !visibleIds.includes(entry))
    )
  }

  const openMergeModal = () => {
    const selectedItems = items.filter((item) => selectedBoqIds.some((id) => String(id) === String(getItemId(item))))
    if (selectedItems.length < 2) return

    // A merge is a relationship between all selected items, not a one-way
    // relationship from the first selected item. Create one group per item
    // so the API stores every other selected item on each BOQ item.
    const selectedIds = selectedItems.map(getItemId)
    setMergeGroups(selectedIds.map((boqId) => ({
      boq_id: boqId,
      merge_items: selectedIds.filter((otherId) => String(otherId) !== String(boqId)),
    })))
    setMergeError('')
    setShowMergeModal(true)
  }

  const addMergeGroup = () => {
    const availableItem = mergeCandidates.find((item) => !mergeGroups.some((group) => String(group.boq_id) === String(getItemId(item))))
    if (!availableItem) return
    setMergeGroups((current) => [...current, { boq_id: getItemId(availableItem), merge_items: [] }])
  }

  const updateMergeGroupTarget = (groupIndex, value) => {
    setMergeGroups((current) => current.map((group, index) => {
      if (index !== groupIndex) return group
      return { ...group, boq_id: value, merge_items: group.merge_items.filter((id) => String(id) !== String(value)) }
    }))
  }

  const toggleMergeGroupItem = (groupIndex, itemId) => {
    setMergeGroups((current) => current.map((group, index) => {
      if (index !== groupIndex) return group
      const exists = group.merge_items.some((id) => String(id) === String(itemId))
      return {
        ...group,
        merge_items: exists
          ? group.merge_items.filter((id) => String(id) !== String(itemId))
          : [...group.merge_items, itemId],
      }
    }))
  }

  const removeMergeGroup = (groupIndex) => {
    setMergeGroups((current) => current.filter((_, index) => index !== groupIndex))
  }

  const submitMerge = async () => {
    const merges = mergeGroups
      .map((group) => ({
        boq_id: Number(group.boq_id) || group.boq_id,
        merge_items: group.merge_items.map((id) => Number(id) || id),
      }))
      .filter((group) => group.boq_id && group.merge_items.length)

    if (!merges.length) {
      setMergeError('Add at least one merge group with one merge item.')
      return
    }

    setMergeLoading(true)
    setMergeError('')
    try {
      const response = await fetch(`${API_BASE_URL}/api/boq/merge-items/bulk`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify({
          merges,
          user_id: user?.id ? String(user.id) : '',
          user_name: user?.name || '',
        }),
      })
      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to merge BOQ items (${response.status}).`)
      }

      setShowMergeModal(false)
      setSelectedBoqIds([])
      setImportSummary(`Merged ${merges.reduce((count, group) => count + group.merge_items.length, 0)} BOQ item(s) into ${merges.length} item(s).`)
      await loadBoqItems()
    } catch (error) {
      setMergeError(error.message || 'Unable to merge BOQ items.')
    } finally {
      setMergeLoading(false)
    }
  }

  const deleteBoqItems = async (ids) => {
    if (!ids.length) return

    setDeleteLoading(true)
    setItemsError('')

    try {
      for (const boqId of ids) {
        const response = await fetch(`${API_BASE_URL}/api/boq/${boqId}`, {
          method: 'DELETE',
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })

        const text = await response.text()
        const data = text ? JSON.parse(text) : null
        if (!response.ok) {
          throw new Error(data?.message || data?.detail || `Failed to delete BOQ item (${response.status}).`)
        }
      }

      setShowBulkDeleteModal(false)
      setSelectedBoqIds([])
      await loadBoqItems()
      setImportSummary(`Deleted ${ids.length} BOQ item(s).`)
    } catch (error) {
      setItemsError(error.message || 'Unable to delete BOQ item(s).')
    } finally {
      setDeleteLoading(false)
    }
  }

  const remove = async (rowId) => {
    await deleteBoqItems([rowId])
  }

  const startBulkResize = (type, event) => {
    bulkResizeRef.current = {
      type,
      startY: event.clientY,
      startHeight: type === 'tools' ? bulkToolsHeight : bulkTableHeight,
    }
    document.body.style.cursor = 'ns-resize'
    document.body.style.userSelect = 'none'
  }

  const openEditItemModal = (item) => {
    setEditItem({
      id: item.boqId || item.id || '',
      category: item.section || '',
      item_no: item.source?.item_no || item.itemCode || '',
      item_code: item.hsn || '',
      description: item.description || '',
      floor: item.floor || '',
      unit: item.unit || '',
      quantity: String(item.orgQty ?? ''),
      rate: String(item.rate ?? ''),
      amount: String(item.amount ?? ''),
      boq_file: null,
    })
    setEditItemError('')
    setShowEditItemModal(true)
  }

  const handleEditItemChange = (key, value) => {
    setEditItemError('')
    setEditItem((current) => {
      const next = { ...current, [key]: value }
      if (key === 'quantity' || key === 'rate') {
        const quantity = toNumber(key === 'quantity' ? value : next.quantity, 0)
        const rate = toNumber(key === 'rate' ? value : next.rate, 0)
        next.amount = String(quantity * rate)
      }
      return next
    })
  }

  const createBulkBoqPayload = (item) => ({
    id: item.source?.id || item.id || '',
    boq_id: item.source?.boq_id || item.boqId || item.id || '',
    item_id: item.source?.item_id || item.id || '',
    category: item.source?.section || item.section || '',
    item_no: item.source?.item_no || item.itemCode || '',
    item_code: item.source?.item_code || item.hsn || '',
    description: item.source?.description || item.description || '',
    floor: item.source?.floor || item.floor || '',
    unit: item.source?.unit || item.unit || '',
    quantity: toNumber(item.source?.qty_text || item.qtyText || item.orgQty || 0, 0),
    rate: toNumber(item.source?.rate_text || item.rateText || item.rate || 0, 0),
    amount: toNumber(item.source?.amount_text || item.amountText || item.amount || 0, 0),
  })

  const pushBoqItems = async (rows, options = {}) => {
    if (!projectId) {
      throw new Error('Project ID is required for bulk BOQ upload.')
    }

    const body = new FormData()
    body.append('project_id', String(projectId))
    body.append('project_name', name || '')
    body.append('items', JSON.stringify(rows.map(createBulkBoqPayload)))
    body.append('user_id', user?.id ? String(user.id) : '')
    body.append('user_name', user?.name || '')
    if (options.mode) {
      body.append('mode', options.mode)
    }
    if (options.file) {
      body.append('boq_file', options.file)
    }

    const response = await fetch(`${API_BASE_URL}/api/boq/bulk`, {
      method: 'POST',
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body,
    })

    const text = await response.text()
    const data = text ? JSON.parse(text) : null
    if (!response.ok) {
      throw new Error(data?.message || data?.detail || `Failed to bulk add BOQ items (${response.status}).`)
    }
  }

  const handleImportPdf = async (file) => {
    if (!file || !selectedFormat) return

    setSelectedFile(file)
    setImportLoading(true)
    setImportError('')

    try {
      const result = await parseBoqPdf(file, selectedFormat)
      if (!result.rows.length) {
        throw new Error('The PDF was read, but no BOQ rows could be parsed from it.')
      }

      setPreviewRows(result.rows)
      setPreviewFile(file)
      setPreviewQuery('')
      setImportSummary(`Parsed ${result.rows.length} BOQ rows from ${file.name}.`)
      setShowImportModal(false)
      setShowPreviewModal(true)
      setSelectedFile(null)
      setSyncError('')
    } catch (error) {
      setImportError(error.message || 'Unable to import BOQ PDF.')
    } finally {
      setImportLoading(false)
    }
  }

  const syncPreviewRows = async (mode) => {
    if (!previewRows.length) return

    setSyncLoading(true)
    setSyncError('')

    try {
      await pushBoqItems(previewRows, { file: previewFile, mode })
      if (mode === 'append') {
        setItems((prev) => [...prev, ...previewRows])
      } else {
        setItems(previewRows)
      }
      await loadBoqItems()
      setShowPreviewModal(false)
      setPreviewFile(null)
      setImportSummary(`Added ${previewRows.length} BOQ row(s) using ${selectedFormatMeta?.title || 'the selected'} format.`)
    } catch (error) {
      setSyncError(error.message || 'Unable to add BOQ items.')
    } finally {
      setSyncLoading(false)
    }
  }

  const openBulkEditModal = () => {
    const nextRows = filtered.map((item) => ({ ...item }))
    setBulkEditRows(nextRows)
    setBulkEditSelectedIds(nextRows.map((item) => item.id))
    setBulkEditError('')
    setBulkEditQuery('')
    setDescriptionRemoveText('')
    setQuantityAdjustment('')
    setItemNoPrefix('')
    setItemNoSuffix('')
    setUnitBulkValue('')
    setFloorBulkValue('')
    setItemCodeBulkValue('')
    setShowBulkEditModal(true)
  }

  const handleBulkRowChange = (rowId, key, value) => {
    setBulkEditRows((current) =>
      current.map((row) => {
        if (row.id !== rowId) return row

        const next = { ...row, [key]: value }
        if (key === 'orgQty' || key === 'rate') {
          const quantity = toNumber(key === 'orgQty' ? value : next.orgQty, 0)
          const rate = toNumber(key === 'rate' ? value : next.rate, 0)
          next.amount = quantity * rate
          next.remaining = Math.max(0, quantity - toNumber(next.used, 0))
        }
        if (key === 'amount') {
          next.amount = toNumber(value, 0)
        }
        return next
      })
    )
  }

  const toggleBulkEditRowSelection = (rowId) => {
    setBulkEditSelectedIds((current) =>
      current.includes(rowId) ? current.filter((id) => id !== rowId) : [...current, rowId]
    )
  }

  const applyToSelectedRows = (updater) => {
    if (!bulkEditSelectedIds.length) return

    setBulkEditRows((current) =>
      current.map((row) => (bulkEditSelectedIds.includes(row.id) ? updater(row) : row))
    )
  }

  const removeTextFromAllDescriptions = () => {
    if (!descriptionRemoveText.trim() || !bulkEditSelectedIds.length) return

    applyToSelectedRows((row) => ({
        ...row,
        description: row.description.split(descriptionRemoveText).join('').replace(/\s{2,}/g, ' ').trim(),
      }))
  }

  const adjustAllQuantities = (direction) => {
    const delta = toNumber(quantityAdjustment, 0)
    if (!delta || !bulkEditSelectedIds.length) return

    applyToSelectedRows((row) => {
        const nextQty = direction === 'add'
          ? toNumber(row.orgQty, 0) + delta
          : Math.max(0, toNumber(row.orgQty, 0) - delta)
        const nextRate = toNumber(row.rate, 0)
        return {
          ...row,
          orgQty: nextQty,
          remaining: Math.max(0, nextQty - toNumber(row.used, 0)),
          amount: nextQty * nextRate,
        }
      })
  }

  const applyItemNoAffix = (type) => {
    const affix = type === 'prefix' ? itemNoPrefix : itemNoSuffix
    if (!affix || !bulkEditSelectedIds.length) return

    applyToSelectedRows((row) => ({
        ...row,
        itemCode: type === 'prefix' ? `${affix}${row.itemCode || ''}` : `${row.itemCode || ''}${affix}`,
      }))
  }

  const applyUnitToAll = () => {
    if (!unitBulkValue.trim() || !bulkEditSelectedIds.length) return

    applyToSelectedRows((row) => ({
      ...row,
      unit: unitBulkValue.trim(),
      }))
  }

  const applyFloorToAll = () => {
    if (!floorBulkValue.trim() || !bulkEditSelectedIds.length) return

    applyToSelectedRows((row) => ({
      ...row,
      floor: floorBulkValue.trim(),
    }))
  }

  const applyItemCodeToAll = () => {
    if (!itemCodeBulkValue.trim() || !bulkEditSelectedIds.length) return

    applyToSelectedRows((row) => ({
      ...row,
      hsn: itemCodeBulkValue.trim(),
    }))
  }

  const saveBulkEdit = async () => {
    if (!bulkEditRows.length) return

    setBulkEditLoading(true)
    setBulkEditError('')

    try {
      await pushBoqItems(bulkEditRows, { mode: 'replace' })
      setItems((current) =>
        current.map((item) => {
          const edited = bulkEditRows.find((row) => row.id === item.id)
          return edited ? { ...edited } : item
        })
      )
      setShowBulkEditModal(false)
      setImportSummary(`Updated ${bulkEditRows.length} BOQ item(s) in bulk.`)
      await loadBoqItems()
    } catch (error) {
      setBulkEditError(error.message || 'Unable to update BOQ items in bulk.')
    } finally {
      setBulkEditLoading(false)
    }
  }

  const resetManualItem = () => {
    setManualItem({
      category: '',
      item_no: '',
      item_code: '',
      description: '',
      floor: '',
      unit: '',
      quantity: '',
      rate: '',
      amount: '',
      boq_file: null,
    })
    setAddItemError('')
  }

  const handleManualItemChange = (key, value) => {
    setAddItemError('')
    setManualItem((current) => {
      const next = { ...current, [key]: value }
      if (key === 'quantity' || key === 'rate') {
        const quantity = toNumber(key === 'quantity' ? value : next.quantity, 0)
        const rate = toNumber(key === 'rate' ? value : next.rate, 0)
        next.amount = quantity && rate ? String(quantity * rate) : next.amount
      }
      return next
    })
  }

  const handleSingleAddItem = async () => {
    setAddItemLoading(true)
    setAddItemError('')

    try {
      const formData = new FormData()
      formData.append('category', manualItem.category || '')
      formData.append('item_code', manualItem.item_code || '')
      formData.append('item_no', manualItem.item_no || '')
      formData.append('description', manualItem.description || '')
      formData.append('floor', manualItem.floor || '')
      formData.append('unit', manualItem.unit || '')
      formData.append('quantity', String(toNumber(manualItem.quantity, 0)))
      formData.append('rate', String(toNumber(manualItem.rate, 0)))
      formData.append('amount', String(toNumber(manualItem.amount, 0)))
      formData.append('project_id', String(Number(id) || 0))
      formData.append('project_name', name)
      formData.append('user_id', user?.id ? String(user.id) : '')
      formData.append('user_name', user?.name || '')
      if (manualItem.boq_file) {
        formData.append('boq_file', manualItem.boq_file)
      }

      const response = await fetch(`${API_BASE_URL}/api/boq`, {
        method: 'POST',
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: formData,
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to add BOQ item (${response.status}).`)
      }

      setShowAddItemModal(false)
      resetManualItem()
      await loadBoqItems()
      setImportSummary('Added 1 BOQ item.')
    } catch (error) {
      setAddItemError(error.message || 'Unable to add BOQ item.')
    } finally {
      setAddItemLoading(false)
    }
  }

  const handleSingleEditItem = async () => {
    if (!editItem.id) {
      setEditItemError('BOQ item ID is missing.')
      return
    }

    setEditItemLoading(true)
    setEditItemError('')

    try {
      const formData = new FormData()
      formData.append('category', editItem.category || '')
      formData.append('item_no', editItem.item_no || '')
      formData.append('item_code', editItem.item_code || '')
      formData.append('description', editItem.description || '')
      formData.append('floor', editItem.floor || '')
      formData.append('unit', editItem.unit || '')
      formData.append('quantity', String(toNumber(editItem.quantity, 0)))
      formData.append('rate', String(toNumber(editItem.rate, 0)))
      formData.append('amount', String(toNumber(editItem.amount, 0)))
      formData.append('project_id', String(Number(id) || 0))
      formData.append('user_id', user?.id ? String(user.id) : '')
      formData.append('user_name', user?.name || '')
      if (editItem.boq_file) {
        formData.append('boq_file', editItem.boq_file)
      }

      const response = await fetch(`${API_BASE_URL}/api/boq/${editItem.id}`, {
        method: 'PUT',
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: formData,
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to update BOQ item (${response.status}).`)
      }

      setShowEditItemModal(false)
      setImportSummary('Updated 1 BOQ item.')
      await loadBoqItems()
    } catch (error) {
      setEditItemError(error.message || 'Unable to update BOQ item.')
    } finally {
      setEditItemLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1500px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: name, to: `/projects/${id}` },
          { label: 'BOQ' },
          { label: 'Manage' },
        ]}
        title="BOQ"
        description="Upload a BOQ PDF or open one from the BOQ list."
        actions={
          <>
            <button className="btn-primary" onClick={() => setShowFormatModal(true)}>
              <Upload size={15} />
              {selectedFormatMeta ? `BOQ Format: ${selectedFormatMeta.title}` : 'Select BOQ Format'}
            </button>
            <button className="btn-secondary" disabled={!selectedFormat} onClick={() => setShowImportModal(true)}>
              <Upload size={15} />
              {selectedFormat
                ? 'Import BOQ PDF'
                : 'Select BOQ format first'}
            </button>
            <button
              className="btn-secondary"
              onClick={() => {
                resetManualItem()
                setShowAddItemModal(true)
              }}
            >
              <Plus size={15} />
              Add Item
            </button>
            <button className="btn-secondary" disabled={!filtered.length} onClick={openBulkEditModal}>
              <Pencil size={15} />
              Bulk Edit
            </button>
            <button
              className="btn-secondary"
              disabled={selectedBoqIds.length < 2 || mergeLoading}
              onClick={openMergeModal}
            >
              <Merge size={15} />
              Merge Selected ({selectedBoqIds.length})
            </button>
            <button
              className="btn-danger"
              disabled={!selectedBoqIds.length || deleteLoading}
              onClick={() => setShowBulkDeleteModal(true)}
            >
              <Trash2 size={15} />
              Delete Selected ({selectedBoqIds.length})
            </button>
            <button className="btn-ghost" onClick={loadBoqItems} disabled={itemsLoading}>
              <RefreshCw size={15} />
            </button>
          </>
        }
      />

      {importSummary && (
        <div className="mb-5 rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-700">
          {importSummary}
        </div>
      )}

      <div className="card">
        <div className="flex flex-col gap-3 border-b border-canvas-200 p-5 sm:flex-row sm:items-center sm:justify-between">
          <h3 className="text-lg font-bold text-ink-950">BOQ Items</h3>
          <div className="relative sm:w-80">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-500/70" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by section, code, description…"
              className="input pl-10"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-sm font-medium text-ink-500">Show</label>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="input w-24 py-2"
            >
              {pageSizeOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>
        </div>

        {itemsError && (
          <div className="border-b border-canvas-200 bg-rose-50 px-5 py-3 text-sm text-rose-700">
            {itemsError}
          </div>
        )}

        {itemsLoading && (
          <div className="border-b border-canvas-200 bg-brand-50 px-5 py-3 text-sm text-brand-700">
            Loading BOQ items...
          </div>
        )}

        <div className="table-wrap rounded-none border-0">
          <table>
            <thead>
              <tr>
                <th className="w-8 text-center">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-canvas-200 text-brand-500"
                    checked={allVisibleBoqItemsSelected}
                    onChange={(event) => toggleSelectVisibleBoqItems(event.target.checked)}
                  />
                </th>
                <th>Description</th>
                <th>Section</th>
                <th>Item No</th>
                <th>Floor</th>
                <th>Unit</th>
                <th className="text-right">Org Qty</th>
                <th className="text-right">Used</th>
                <th className="text-center">Installation Used</th>
                <th className="text-right">Remaining</th>
                <th className="text-right">Rate</th>
                <th className="text-right">Amount</th>
                <th>Created By</th>
                <th>Updated By</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {paginatedItems.map((item) => {
                const pctUsed = item.orgQty > 0 ? Math.min(100, Math.round((item.used / item.orgQty) * 100)) : 0
                const installationUsed = getInstallationUsedQuantity(item)
                return (
                  <tr key={item.id}>
                    <td className="text-center">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-canvas-200 text-brand-500"
                        checked={selectedBoqIds.includes(item.boqId || item.id)}
                        onChange={() => toggleBoqSelection(item.boqId || item.id)}
                      />
                    </td>
                    <td className="max-w-[220px] font-medium text-ink-900">{item.description}</td>
                    <td className="max-w-[200px] text-brand-700">{item.section}</td>
                    <td className="num">{item.itemCode}</td>
                    <td>{item.floor || '—'}</td>
                    <td>{item.unit}</td>
                    <td className="num text-right">{item.orgQty}</td>
                    <td className="num text-right">{item.used}</td>
                    <td className="num text-center">{installationUsed}</td>
                    <td>
                      <div className="flex items-center justify-end gap-2">
                        <div className="hidden h-1.5 w-14 overflow-hidden rounded-full bg-canvas-200 md:block">
                          <div className="h-full rounded-full bg-brand-500" style={{ width: `${pctUsed}%` }} />
                        </div>
                        <span className="num text-right font-medium">{item.remaining}</span>
                      </div>
                    </td>
                    <td className="num text-right">{inr(item.rate)}</td>
                    <td className="num text-right font-semibold text-ink-950">{inr(item.amount)}</td>
                    <td>{item.createdBy}</td>
                    <td>{item.updatedBy}</td>
                    <td>
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => setDetailItem(item)}
                          className="flex h-8 w-8 items-center justify-center rounded-md text-ink-500 hover:bg-canvas-100"
                          title="View BOQ item details"
                        >
                          <Eye size={14} />
                        </button>
                        <button
                          onClick={() => openEditItemModal(item)}
                          className="flex h-8 w-8 items-center justify-center rounded-md text-ink-500 hover:bg-canvas-100"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          onClick={() => remove(item.id)}
                          className="btn-danger btn-sm"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
              {filtered.length > 0 && (
                <>
                <tr className="bg-canvas-50">
                  <td colSpan={13} className="border-t border-canvas-200 py-6 pl-8 pr-4 text-lg font-bold text-ink-950">
                    Total
                  </td>
                  <td className="border-t border-canvas-200 px-4 py-6 text-right font-mono text-lg font-bold text-ink-950">
                    {inr(totalAmount)}
                  </td>
                  <td className="border-t border-canvas-200 px-4 py-6"></td>
                </tr>
                <tr className="bg-canvas-50/70">
                  <td colSpan={13} className="py-4 pl-8 pr-4 text-base font-semibold text-ink-800">
                    CGST 9%
                  </td>
                  <td className="px-4 py-4 text-right font-mono text-base font-semibold text-ink-900">
                    {inr(cgstAmount)}
                  </td>
                  <td className="px-4 py-4"></td>
                </tr>
                <tr className="bg-canvas-50/70">
                  <td colSpan={13} className="py-4 pl-8 pr-4 text-base font-semibold text-ink-800">
                    SGST 9%
                  </td>
                  <td className="px-4 py-4 text-right font-mono text-base font-semibold text-ink-900">
                    {inr(sgstAmount)}
                  </td>
                  <td className="px-4 py-4"></td>
                </tr>
                <tr className="bg-brand-50/60">
                  <td colSpan={13} className="border-t border-canvas-200 py-5 pl-8 pr-4 text-lg font-bold text-ink-950">
                    Final Amount
                  </td>
                  <td className="border-t border-canvas-200 px-4 py-5 text-right font-mono text-lg font-bold text-brand-800">
                    {inr(finalAmount)}
                  </td>
                  <td className="border-t border-canvas-200 px-4 py-5"></td>
                </tr>
                </>
              )}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={15} className="py-16 text-center text-ink-500">
                    {query ? `No BOQ items match "${query}".` : 'No BOQ items found.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {filtered.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-canvas-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-ink-500">
              Showing {(currentPage - 1) * pageSize + 1}-{Math.min(currentPage * pageSize, filtered.length)} of {filtered.length} items
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                disabled={currentPage === 1}
                className="btn-secondary py-2"
              >
                Previous
              </button>
              <div className="rounded-lg border border-canvas-200 bg-white px-3 py-2 text-sm font-medium text-ink-700">
                Page {currentPage} of {totalPages}
              </div>
              <button
                type="button"
                onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                disabled={currentPage === totalPages}
                className="btn-secondary py-2"
              >
                Next
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage(totalPages)}
                disabled={currentPage === totalPages}
                className="btn-secondary py-2"
              >
                Last
              </button>
            </div>
          </div>
        )}
      </div>

      <Modal
        open={showMergeModal}
        onClose={() => !mergeLoading && setShowMergeModal(false)}
        title="Merge BOQ Items"
        description="Each selected item will reference every other selected item as merged."
        width="max-w-4xl"
      >
        <div className="space-y-4">
          {mergeGroups.map((group, groupIndex) => {
            const target = items.find((item) => String(getItemId(item)) === String(group.boq_id))
            return (
              <div key={`${groupIndex}-${group.boq_id}`} className="rounded-xl border border-canvas-200 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <label className="min-w-[220px] flex-1">
                    <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-ink-500">Keep item</span>
                    <select
                      value={group.boq_id}
                      onChange={(event) => updateMergeGroupTarget(groupIndex, event.target.value)}
                      className="input"
                    >
                      {mergeCandidates.map((item) => (
                        <option key={getItemId(item)} value={getItemId(item)}>
                          #{getItemId(item)} — {item.description}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" className="btn-ghost text-rose-600" onClick={() => removeMergeGroup(groupIndex)} disabled={mergeGroups.length === 1}>
                    Remove group
                  </button>
                </div>
                <p className="mb-2 text-sm font-semibold text-ink-800">Merge these items into {target?.description || `#${group.boq_id}`}:</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {mergeCandidates.filter((item) => String(getItemId(item)) !== String(group.boq_id)).map((item) => {
                    const itemId = getItemId(item)
                    const checked = group.merge_items.some((id) => String(id) === String(itemId))
                    return (
                      <label key={itemId} className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm ${checked ? 'border-brand-300 bg-brand-50' : 'border-canvas-200'}`}>
                        <input
                          type="checkbox"
                          className="mt-0.5 h-4 w-4 rounded border-canvas-200 text-brand-500"
                          checked={checked}
                          onChange={() => toggleMergeGroupItem(groupIndex, itemId)}
                        />
                        <span><span className="font-medium text-ink-900">#{itemId}</span> — {item.description}</span>
                      </label>
                    )
                  })}
                </div>
              </div>
            )
          })}

          {mergeError && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{mergeError}</p>}
          <div className="flex flex-wrap justify-between gap-2 border-t border-canvas-200 pt-4">
            <button type="button" className="btn-secondary" onClick={addMergeGroup} disabled={mergeLoading || mergeGroups.length >= mergeCandidates.length}>
              <Plus size={15} /> Add merge group
            </button>
            <div className="flex gap-2">
              <button type="button" className="btn-secondary" onClick={() => setShowMergeModal(false)} disabled={mergeLoading}>Cancel</button>
              <button type="button" className="btn-primary" onClick={submitMerge} disabled={mergeLoading}>
                {mergeLoading ? 'Merging…' : 'Merge Items'}
              </button>
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(detailItem)}
        onClose={() => setDetailItem(null)}
        title="BOQ Item Details"
        description={detailItem ? `Item #${getItemId(detailItem)}` : ''}
        width="max-w-2xl"
      >
        {detailItem && (
          <div className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              {[
                ['Description', detailItem.description],
                ['Section', detailItem.section || '—'],
                ['Item No', detailItem.itemCode || '—'],
                ['Floor', detailItem.floor || '—'],
                ['Unit', detailItem.unit || '—'],
                ['Original Quantity', detailItem.orgQty],
                ['Used Quantity', detailItem.used],
                ['Remaining Quantity', detailItem.remaining],
                ['Rate', inr(detailItem.rate)],
                ['Amount', inr(detailItem.amount)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-lg bg-canvas-50 px-3 py-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</p>
                  <p className="mt-1 text-sm font-medium text-ink-900">{value}</p>
                </div>
              ))}
            </div>
            <div>
              <h4 className="mb-2 text-sm font-bold text-ink-950">Merged Items</h4>
              {getMergedItems(detailItem).length ? (
                <div className="space-y-2">
                  {getMergedItems(detailItem).map((mergedItem, index) => {
                    const mergedId = typeof mergedItem === 'object' ? getItemId(mergedItem) : mergedItem
                    const mergedDescription = typeof mergedItem === 'object' ? mergedItem.description || mergedItem.item_description : ''
                    return <div key={`${mergedId}-${index}`} className="rounded-lg border border-canvas-200 px-3 py-2 text-sm text-ink-800">#{mergedId || '—'}{mergedDescription ? ` — ${mergedDescription}` : ''}</div>
                  })}
                </div>
              ) : (
                <p className="rounded-lg bg-canvas-50 px-3 py-3 text-sm text-ink-500">No items have been merged into this BOQ item.</p>
              )}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={showFormatModal}
        onClose={() => setShowFormatModal(false)}
        title="Select BOQ Format"
        description="Choose the client format before creating the BOQ."
        width="max-w-3xl"
      >
        <div className="grid gap-4 md:grid-cols-3">
          {boqFormats.map((format) => {
            const isSelected = selectedFormat === format.id

            return (
              <button
                key={format.id}
                type="button"
                onClick={() => {
                  setSelectedFormat(format.id)
                  setShowFormatModal(false)
                  setImportError('')
                }}
                className={`rounded-2xl border px-5 py-6 text-left transition-all ${
                  isSelected
                    ? 'border-brand-500 bg-brand-50/40 shadow-[0_0_0_1px_rgba(59,130,246,0.35)]'
                    : 'border-canvas-200 bg-white hover:border-brand-300 hover:bg-canvas-50'
                }`}
              >
                <p className="text-[15px] font-semibold text-ink-950">{format.title}</p>
                <p className="mt-3 text-sm leading-7 text-ink-500">{format.description}</p>
              </button>
            )
          })}
        </div>
      </Modal>

      <Modal
        open={showBulkDeleteModal}
        onClose={() => {
          if (!deleteLoading) {
            setShowBulkDeleteModal(false)
          }
        }}
        title="Delete Selected BOQ Items"
        description={`Delete ${selectedBoqIds.length} selected BOQ item(s)? This action cannot be undone.`}
        width="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => setShowBulkDeleteModal(false)}
              className="btn-secondary"
              disabled={deleteLoading}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => deleteBoqItems(selectedBoqIds)}
              className="btn-danger"
              disabled={deleteLoading || !selectedBoqIds.length}
            >
              {deleteLoading ? 'Deleting…' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={showBulkEditModal}
        onClose={() => {
          if (!bulkEditLoading) {
            setShowBulkEditModal(false)
            setBulkEditError('')
          }
        }}
        title="Bulk Edit BOQ Items"
        description={`Edit ${bulkEditRows.length} BOQ item(s) at once. Description cleanup applies to every row in this batch.`}
        headerActions={
          <>
            <button
              type="button"
              onClick={() => setShowBulkEditModal(false)}
              className="btn-secondary"
              disabled={bulkEditLoading}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={saveBulkEdit}
              className="btn-primary"
              disabled={bulkEditLoading || !bulkEditRows.length}
            >
              {bulkEditLoading ? 'Saving…' : `Save ${bulkEditRows.length} Items`}
            </button>
          </>
        }
        width="max-w-[1700px]"
        bodyClassName="max-h-[84vh]"
      >
        <div className="space-y-4">
          {bulkEditError ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{bulkEditError}</div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-canvas-200 bg-white px-4 py-3">
            <div className="text-sm text-ink-600">
              {bulkEditSelectedIds.length} of {filteredBulkEditRows.length} visible item(s) selected for bulk actions
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setBulkEditSelectedIds(bulkEditRows.map((row) => row.id))}
                className="btn-secondary"
                disabled={!bulkEditRows.length || bulkEditLoading}
              >
                Select All
              </button>
              <button
                type="button"
                onClick={() => setBulkEditSelectedIds([])}
                className="btn-secondary"
                disabled={!bulkEditSelectedIds.length || bulkEditLoading}
              >
                Clear Selection
              </button>
            </div>
          </div>

          <div className="relative">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-500/70" />
            <input
              value={bulkEditQuery}
              onChange={(event) => setBulkEditQuery(event.target.value)}
              placeholder="Search bulk edit rows by description, item no, item code, floor, or unit..."
              className="input pl-10"
            />
          </div>

          <div className="rounded-2xl border border-canvas-200 bg-canvas-50 p-4">
            <div className="mb-4 rounded-xl border border-canvas-200 bg-white px-4 py-3">
              <p className="text-sm font-semibold text-ink-900">Bulk Features Area</p>
              <p className="text-xs text-ink-500">Drag the handle below this section to resize it.</p>
            </div>

            <div className="overflow-auto rounded-xl" style={{ height: `${bulkToolsHeight}px` }}>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">
                <div className="rounded-xl border border-canvas-200 bg-white p-4">
                  <label className="mb-2 block text-sm font-medium text-ink-700">Description Cleanup</label>
                  <input
                    className="input"
                    value={descriptionRemoveText}
                    onChange={(event) => setDescriptionRemoveText(event.target.value)}
                    placeholder="Enter text to remove from every description"
                  />
                  <div className="mt-3 flex items-end">
                    <button
                      type="button"
                      onClick={removeTextFromAllDescriptions}
                      disabled={!descriptionRemoveText.trim() || !bulkEditSelectedIds.length || bulkEditLoading}
                      className="btn-secondary"
                    >
                      Remove Text
                    </button>
                  </div>
                </div>
                <div className="rounded-xl border border-canvas-200 bg-white p-4">
                  <label className="mb-2 block text-sm font-medium text-ink-700">Item No Prefix / Suffix</label>
                  <div className="grid gap-3">
                    <input
                      className="input"
                      value={itemNoPrefix}
                      onChange={(event) => setItemNoPrefix(event.target.value)}
                      placeholder="Prefix for all item no"
                    />
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={() => applyItemNoAffix('prefix')}
                        disabled={!itemNoPrefix || !bulkEditSelectedIds.length || bulkEditLoading}
                        className="btn-secondary"
                      >
                        Add Prefix
                      </button>
                    </div>
                    <input
                      className="input"
                      value={itemNoSuffix}
                      onChange={(event) => setItemNoSuffix(event.target.value)}
                      placeholder="Suffix for all item no"
                    />
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={() => applyItemNoAffix('suffix')}
                        disabled={!itemNoSuffix || !bulkEditSelectedIds.length || bulkEditLoading}
                        className="btn-secondary"
                      >
                        Add Suffix
                      </button>
                    </div>
                  </div>
                </div>
                <div className="rounded-xl border border-canvas-200 bg-white p-4">
                  <label className="mb-2 block text-sm font-medium text-ink-700">Quantity Adjustment</label>
                  <input
                    className="input"
                    value={quantityAdjustment}
                    onChange={(event) => setQuantityAdjustment(event.target.value)}
                    placeholder="Enter quantity adjustment"
                  />
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => adjustAllQuantities('add')}
                      disabled={!toNumber(quantityAdjustment, 0) || !bulkEditSelectedIds.length || bulkEditLoading}
                      className="btn-secondary"
                    >
                      Add Quantity
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustAllQuantities('subtract')}
                      disabled={!toNumber(quantityAdjustment, 0) || !bulkEditSelectedIds.length || bulkEditLoading}
                      className="btn-secondary"
                    >
                      Subtract Quantity
                    </button>
                  </div>
                </div>
                <div className="rounded-xl border border-canvas-200 bg-white p-4">
                  <label className="mb-2 block text-sm font-medium text-ink-700">Change Unit For All Items</label>
                  <input
                    className="input"
                    value={unitBulkValue}
                    onChange={(event) => setUnitBulkValue(event.target.value)}
                    placeholder="Enter unit for all rows"
                  />
                  <div className="mt-3 flex items-end">
                    <button
                      type="button"
                      onClick={applyUnitToAll}
                      disabled={!unitBulkValue.trim() || !bulkEditSelectedIds.length || bulkEditLoading}
                      className="btn-secondary"
                    >
                      Apply Unit
                    </button>
                  </div>
                </div>
                <div className="rounded-xl border border-canvas-200 bg-white p-4">
                  <label className="mb-2 block text-sm font-medium text-ink-700">Change Floor For Selected</label>
                  <input
                    className="input"
                    value={floorBulkValue}
                    onChange={(event) => setFloorBulkValue(event.target.value)}
                    placeholder="Enter floor for selected rows"
                  />
                  <div className="mt-3 flex items-end">
                    <button
                      type="button"
                      onClick={applyFloorToAll}
                      disabled={!floorBulkValue.trim() || !bulkEditSelectedIds.length || bulkEditLoading}
                      className="btn-secondary"
                    >
                      Apply Floor
                    </button>
                  </div>
                </div>
                <div className="rounded-xl border border-canvas-200 bg-white p-4">
                  <label className="mb-2 block text-sm font-medium text-ink-700">Change Item Code For Selected</label>
                  <input
                    className="input"
                    value={itemCodeBulkValue}
                    onChange={(event) => setItemCodeBulkValue(event.target.value)}
                    placeholder="Enter item code for selected rows"
                  />
                  <div className="mt-3 flex items-end">
                    <button
                      type="button"
                      onClick={applyItemCodeToAll}
                      disabled={!itemCodeBulkValue.trim() || !bulkEditSelectedIds.length || bulkEditLoading}
                      className="btn-secondary"
                    >
                      Apply Item Code
                    </button>
                  </div>
                </div>
              </div>
            </div>
            <div
              role="separator"
              aria-orientation="horizontal"
              onMouseDown={(event) => startBulkResize('tools', event)}
              className="mt-3 flex h-4 cursor-ns-resize items-center justify-center"
            >
              <div className="h-1.5 w-24 rounded-full bg-canvas-300 transition-colors hover:bg-brand-300" />
            </div>
          </div>

          <div className="rounded-2xl border border-canvas-200 bg-white p-4">
            <div
              role="separator"
              aria-orientation="horizontal"
              onMouseDown={(event) => startBulkResize('table', event)}
              className="mb-4 flex h-4 cursor-ns-resize items-center justify-center"
            >
              <div className="h-1.5 w-24 rounded-full bg-canvas-300 transition-colors hover:bg-brand-300" />
            </div>
            <div className="mb-4 rounded-xl border border-canvas-200 bg-canvas-50 px-4 py-3">
              <p className="text-sm font-semibold text-ink-900">Item Table Area</p>
              <p className="text-xs text-ink-500">Drag the handle above this section to resize it.</p>
            </div>

            <div className="overflow-auto rounded-2xl border border-canvas-200" style={{ height: `${bulkTableHeight}px` }}>
            <table>
              <thead>
                <tr>
                  <th className="w-14 text-center">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-canvas-200 text-brand-500"
                      checked={filteredBulkEditRows.length > 0 && filteredBulkEditRows.every((row) => bulkEditSelectedIds.includes(row.id))}
                      onChange={(event) => setBulkEditSelectedIds(event.target.checked ? Array.from(new Set([...bulkEditSelectedIds, ...filteredBulkEditRows.map((row) => row.id)])) : bulkEditSelectedIds.filter((id) => !filteredBulkEditRows.some((row) => row.id === id)))}
                    />
                  </th>
                  <th>Description</th>
                  <th>Section</th>
                  <th>Item No</th>
                  <th>Item Code</th>
                  <th>Floor</th>
                  <th>Unit</th>
                  <th className="text-right">Org Qty</th>
                  <th className="text-right">Rate</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {filteredBulkEditRows.map((row) => (
                  <tr key={row.id}>
                    <td className="text-center">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-canvas-200 text-brand-500"
                        checked={bulkEditSelectedIds.includes(row.id)}
                        onChange={() => toggleBulkEditRowSelection(row.id)}
                      />
                    </td>
                    <td className="min-w-[320px]">
                      <textarea
                        className="input min-h-[88px] py-3"
                        value={row.description}
                        onChange={(event) => handleBulkRowChange(row.id, 'description', event.target.value)}
                      />
                    </td>
                    <td className="min-w-[180px]">
                      <input className="input" value={row.section} onChange={(event) => handleBulkRowChange(row.id, 'section', event.target.value)} />
                    </td>
                    <td className="min-w-[140px]">
                      <input className="input" value={row.itemCode} onChange={(event) => handleBulkRowChange(row.id, 'itemCode', event.target.value)} />
                    </td>
                    <td className="min-w-[140px]">
                      <input className="input" value={row.hsn} onChange={(event) => handleBulkRowChange(row.id, 'hsn', event.target.value)} />
                    </td>
                    <td className="min-w-[140px]">
                      <input className="input" value={row.floor} onChange={(event) => handleBulkRowChange(row.id, 'floor', event.target.value)} />
                    </td>
                    <td className="min-w-[120px]">
                      <input className="input" value={row.unit} onChange={(event) => handleBulkRowChange(row.id, 'unit', event.target.value)} />
                    </td>
                    <td className="min-w-[120px]">
                      <input className="input text-right" value={row.orgQty} onChange={(event) => handleBulkRowChange(row.id, 'orgQty', event.target.value)} />
                    </td>
                    <td className="min-w-[140px]">
                      <input className="input text-right" value={row.rate} onChange={(event) => handleBulkRowChange(row.id, 'rate', event.target.value)} />
                    </td>
                    <td className="min-w-[160px]">
                      <input className="input text-right" value={row.amount} onChange={(event) => handleBulkRowChange(row.id, 'amount', event.target.value)} />
                    </td>
                  </tr>
                ))}
                {filteredBulkEditRows.length === 0 && (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-ink-500">
                      {bulkEditQuery ? `No bulk edit rows match "${bulkEditQuery}".` : 'No BOQ items available for bulk edit.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={showEditItemModal}
        onClose={() => {
          if (!editItemLoading) {
            setShowEditItemModal(false)
            setEditItemError('')
          }
        }}
        title="Edit BOQ Item"
        description="Update the selected BOQ item and save it back to the BOQ API."
        width="max-w-3xl"
      >
        <div className="space-y-4">
          {editItemError ? <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{editItemError}</div> : null}

          <div className="grid gap-4 md:grid-cols-2">
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-ink-700">Category</span>
              <input className="input" value={editItem.category} onChange={(event) => handleEditItemChange('category', event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-ink-700">Item No</span>
              <input className="input" value={editItem.item_no} onChange={(event) => handleEditItemChange('item_no', event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-ink-700">Item Code</span>
              <input className="input" value={editItem.item_code} onChange={(event) => handleEditItemChange('item_code', event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-ink-700">Floor</span>
              <input className="input" value={editItem.floor} onChange={(event) => handleEditItemChange('floor', event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-ink-700">Unit</span>
              <input className="input" value={editItem.unit} onChange={(event) => handleEditItemChange('unit', event.target.value)} />
            </label>
            <label className="block md:col-span-2">
              <span className="mb-2 block text-sm font-medium text-ink-700">Description</span>
              <textarea className="input min-h-[110px] py-3" value={editItem.description} onChange={(event) => handleEditItemChange('description', event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-ink-700">Quantity</span>
              <input className="input" value={editItem.quantity} onChange={(event) => handleEditItemChange('quantity', event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-ink-700">Rate</span>
              <input className="input" value={editItem.rate} onChange={(event) => handleEditItemChange('rate', event.target.value)} />
            </label>
            <label className="block md:col-span-2">
              <span className="mb-2 block text-sm font-medium text-ink-700">Amount</span>
              <input className="input" value={editItem.amount} onChange={(event) => handleEditItemChange('amount', event.target.value)} />
            </label>
            <label className="block md:col-span-2">
              <span className="mb-2 block text-sm font-medium text-ink-700">BOQ File</span>
              <input
                type="file"
                className="input py-3"
                onChange={(event) => setEditItem((current) => ({ ...current, boq_file: event.target.files?.[0] || null }))}
              />
            </label>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowEditItemModal(false)}
              className="btn-secondary"
              disabled={editItemLoading}
            >
              Cancel
            </button>
            <button type="button" onClick={handleSingleEditItem} className="btn-primary" disabled={editItemLoading}>
              {editItemLoading ? 'Saving…' : 'Save Item'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={showAddItemModal}
        onClose={() => {
          if (!addItemLoading) {
            setShowAddItemModal(false)
            resetManualItem()
          }
        }}
        title="Add BOQ Item"
        description="Create a single BOQ item manually."
        width="max-w-3xl"
      >
        <div className="space-y-4">
          {addItemError ? <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{addItemError}</div> : null}

          <div className="grid gap-4 md:grid-cols-2">
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-ink-700">Category</span>
              <input className="input" value={manualItem.category} onChange={(event) => handleManualItemChange('category', event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-ink-700">Item No</span>
              <input className="input" value={manualItem.item_no} onChange={(event) => handleManualItemChange('item_no', event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-ink-700">Item Code</span>
              <input className="input" value={manualItem.item_code} onChange={(event) => handleManualItemChange('item_code', event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-ink-700">Floor</span>
              <input className="input" value={manualItem.floor} onChange={(event) => handleManualItemChange('floor', event.target.value)} />
            </label>
            <label className="block md:col-span-2">
              <span className="mb-2 block text-sm font-medium text-ink-700">Description</span>
              <textarea className="input min-h-[110px] py-3" value={manualItem.description} onChange={(event) => handleManualItemChange('description', event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-ink-700">Unit</span>
              <input className="input" value={manualItem.unit} onChange={(event) => handleManualItemChange('unit', event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-ink-700">Quantity</span>
              <input className="input" value={manualItem.quantity} onChange={(event) => handleManualItemChange('quantity', event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-ink-700">Rate</span>
              <input className="input" value={manualItem.rate} onChange={(event) => handleManualItemChange('rate', event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-medium text-ink-700">Amount</span>
              <input className="input" value={manualItem.amount} onChange={(event) => handleManualItemChange('amount', event.target.value)} />
            </label>
            <label className="block md:col-span-2">
              <span className="mb-2 block text-sm font-medium text-ink-700">BOQ File</span>
              <input
                type="file"
                className="input py-3"
                onChange={(event) => setManualItem((current) => ({ ...current, boq_file: event.target.files?.[0] || null }))}
              />
            </label>
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowAddItemModal(false)
                resetManualItem()
              }}
              className="btn-secondary"
              disabled={addItemLoading}
            >
              Cancel
            </button>
            <button type="button" onClick={handleSingleAddItem} className="btn-primary" disabled={addItemLoading}>
              {addItemLoading ? 'Saving…' : 'Save Item'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={showImportModal}
        onClose={() => {
          setShowImportModal(false)
          setImportError('')
        }}
        title="Import BOQ PDF"
        description={`Upload the BOQ PDF for ${
          boqFormats.find((format) => format.id === selectedFormat)?.title || 'the selected'
        } format.`}
        width="max-w-2xl"
      >
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full flex-col items-center justify-center rounded-2xl border border-dashed border-brand-300 bg-brand-50/40 px-6 py-10 text-center transition-colors hover:bg-brand-50"
          >
            <Upload size={24} className="text-brand-600" />
            <p className="mt-3 text-sm font-semibold text-ink-950">Upload BOQ PDF</p>
            <p className="mt-1 text-sm text-ink-500">
              Choose a `.pdf` file to import for this BOQ format.
            </p>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0] || null
              setSelectedFile(file)
              setImportError('')
              if (file) {
                await handleImportPdf(file)
              }
              e.target.value = ''
            }}
          />

          <div className="rounded-xl border border-canvas-200 bg-canvas-50 px-4 py-3 text-sm text-ink-600">
            {selectedFile ? `Selected file: ${selectedFile.name}` : 'No PDF selected yet.'}
          </div>

          {importLoading && (
            <div className="rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-700">
              Parsing BOQ PDF, please wait...
            </div>
          )}

          {importError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {importError}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setShowImportModal(false)
                setImportError('')
              }}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button type="button" className="btn-primary" disabled>
              {importLoading ? 'Parsing PDF…' : 'Select a PDF to start parsing'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={showPreviewModal}
        onClose={() => {
          setShowPreviewModal(false)
          setPreviewFile(null)
        }}
        title="Preview BOQ from PDF"
        description={`${previewRows.length} item(s) extracted from ${selectedFormatMeta?.title || 'the selected'} format. Add to BOQ.`}
        headerActions={
          <>
            <button
              type="button"
              onClick={() => setShowPreviewModal(false)}
              className="btn-secondary min-w-[120px] shadow-sm"
              disabled={syncLoading}
            >
              Cancel
            </button>
            {!hasExistingBoqItems ? (
              <button
                type="button"
                onClick={() => syncPreviewRows('replace')}
                className="btn-primary min-w-[170px] shadow-sm shadow-brand-500/25"
                disabled={syncLoading}
              >
                {syncLoading ? 'Adding…' : `Add to BOQ (${previewRows.length})`}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => syncPreviewRows('append')}
                  className="btn-secondary min-w-[160px] border-brand-200 text-brand-700 shadow-sm hover:bg-brand-50"
                  disabled={syncLoading}
                >
                  {syncLoading ? 'Adding…' : `Add BOQ (${previewRows.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => syncPreviewRows('replace')}
                  className="btn-primary min-w-[170px] shadow-sm shadow-brand-500/25"
                  disabled={syncLoading}
                >
                  {syncLoading ? 'Replacing…' : `Replace BOQ (${previewRows.length})`}
                </button>
              </>
            )}
          </>
        }
        width="max-w-[1600px]"
      >
        <div className="flex max-h-[70vh] flex-col">
          <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center rounded-full bg-brand-50 px-3 py-1 text-sm font-semibold text-brand-700">
              {filteredPreviewRows.length} item(s)
            </div>
            <div className="inline-flex items-center rounded-full border border-canvas-200 bg-white px-3 py-1 text-sm font-medium text-ink-700">
              Format: {selectedFormatMeta?.title || '—'}
            </div>
            {syncLoading && (
              <div className="inline-flex items-center rounded-full border border-brand-100 bg-brand-50 px-3 py-1 text-sm font-medium text-brand-700">
                Adding items...
              </div>
            )}
          </div>

          <div className="relative">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-500/70" />
            <input
              value={previewQuery}
              onChange={(event) => setPreviewQuery(event.target.value)}
              placeholder="Search parsed BOQ rows by description, section, item no, item code, or unit..."
              className="input pl-10"
            />
          </div>

          {syncError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {syncError}
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-canvas-200">
            <table>
              <thead>
                <tr>
                  <th>Description</th>
                  <th>Section</th>
                  <th>Item No</th>
                  <th>HSN</th>
                  <th>Unit</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right">Rate</th>
                  <th className="text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {filteredPreviewRows.map((item) => (
                  <tr key={item.id}>
                    <td className="max-w-[520px] font-medium text-ink-900">{item.description}</td>
                    <td className="max-w-[220px]">
                      {item.section ? (
                        <span className="inline-flex rounded-full border border-brand-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-brand-700">
                          {item.section}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="num">{item.itemCode || '—'}</td>
                    <td className="num">{item.hsn || '—'}</td>
                    <td>{item.unit}</td>
                    <td className="num text-right">{item.qtyText || item.orgQty}</td>
                    <td className="num text-right">{item.rateText ? `₹${Number(String(item.rateText).replace(/,/g, '')).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : inr(item.rate)}</td>
                    <td className="num text-right font-semibold text-ink-950">
                      {item.amountText ? `₹${Number(String(item.amountText).replace(/,/g, '')).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : inr(item.amount)}
                    </td>
                  </tr>
                ))}
                {filteredPreviewRows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-ink-500">
                      {previewQuery ? `No parsed BOQ rows match "${previewQuery}".` : 'No parsed BOQ rows found.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          </div>
        </div>
      </Modal>
    </div>
  )
}

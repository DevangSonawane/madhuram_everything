import React, { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Download, Edit3, FileText, Printer, Trash2 } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import { downloadBoqSummaryPdf, downloadSamplePdf } from '../lib/samplePdf'

const API_BASE_URL = 'https://api.madhuram.enterprises'

function formatDateTime(value) {
  if (!value) return '-'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
}

function toNumber(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function normalizeSampleFiles(source) {
  const files = Array.isArray(source?.sample_files)
    ? source.sample_files
    : Array.isArray(source?.sample_file)
      ? source.sample_file
      : Array.isArray(source?.documents)
        ? source.documents
        : []

  return files
    .map((entry, index) => {
      if (typeof entry === 'string') {
        return {
          id: `${entry}-${index}`,
          fileName: entry.split('/').pop() || `Document ${index + 1}`,
          fileUrl: entry,
        }
      }

      const fileUrl = entry?.file_url || entry?.url || entry?.path || ''
      if (!fileUrl) return null

      return {
        id: `${fileUrl}-${index}`,
        fileName: entry?.file_name || entry?.name || fileUrl.split('/').pop() || `Document ${index + 1}`,
        fileUrl,
      }
    })
    .filter(Boolean)
}

function resolveFileUrl(fileUrl) {
  if (!fileUrl) return ''
  if (/^https?:\/\//i.test(fileUrl)) return fileUrl
  return `${API_BASE_URL}${fileUrl.startsWith('/') ? fileUrl : `/${fileUrl}`}`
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

function normalizeSampleFilePayload(files) {
  if (!Array.isArray(files)) return []
  return files
    .map((entry) => {
      if (typeof entry === 'string') return entry
      return entry?.fileUrl || entry?.file_url || entry?.url || entry?.path || ''
    })
    .filter(Boolean)
}

function normalizeSampleDetail(payload, fallbackProjectName) {
  const source = payload?.sample || payload?.data?.sample || payload?.data || payload || {}
  const location = source?.location && typeof source.location === 'object' ? source.location : {}
  const items = Array.isArray(source?.item_description)
    ? source.item_description
    : Array.isArray(source?.items)
      ? source.items
      : []

  return {
    raw: source,
    recordId: source?.id || source?.uuid || '',
    sampleId: source?.sample_id || source?.id || '-',
    projectId: source?.project_id || '-',
    building: source?.building_name || source?.project_name || fallbackProjectName || '-',
    site: source?.site_name || source?.location_name || location?.coordinates || '-',
    flats: source?.flats ?? location?.flat_no ?? '-',
    floors: location?.floor ?? source?.floor ?? source?.floors ?? '-',
    workDone: source?.work_done || '-',
    createdAt: source?.created_at || source?.date || '',
    updatedAt: source?.updated_at || '',
    createdBy: getActorName(source?.created_by_name ?? source?.created_by?.name ?? source?.created_by ?? source?.createdBy),
    updatedBy: getActorName(source?.updated_by_name ?? source?.updated_by?.name ?? source?.updated_by ?? source?.updatedBy),
    block: location?.block || '-',
    wing: location?.wing || '-',
    coordinates: location?.coordinates || '-',
    items,
    files: normalizeSampleFiles(source),
  }
}

const normalizeUsageText = (value) => String(value ?? '')
  .replace(/\u00A0/g, ' ')
  .trim()
  .replace(/\s+/g, ' ')
  .toLowerCase()

const usageId = (value) => {
  const text = String(value ?? '').trim()
  return text && text !== '0' ? text : ''
}

function getUsageDescription(entry) {
  const text = normalizeUsageText(
    entry?.description ?? entry?.item_description ?? entry?.material_description ?? entry?.item_name ?? entry?.boq_description,
  )
  return text === '-' ? '' : text
}

function getUsageItemNo(entry) {
  return normalizeUsageText(entry?.item_no ?? entry?.itemNo)
}

// Item numbers are not unique: "UB 1" is reused for different unbudgeted materials, and one
// BOQ number such as (262) covers several pipe sizes. A PR/PO/DC line therefore only counts
// for a sample row when the item number AND the description agree. IDs and item codes are
// only used when a line has no item number or no description to compare (item codes are
// often the HSN code, which many items share, so they are never enough on their own).
function entryMatchesSampleItem(entry, item) {
  const itemNo = getUsageItemNo(item)
  const entryItemNo = getUsageItemNo(entry)
  const description = getUsageDescription(item)
  const entryDescription = getUsageDescription(entry)

  if (itemNo && entryItemNo) {
    if (itemNo !== entryItemNo) return false
    if (description && entryDescription) return description === entryDescription
    return true
  }

  if (description && entryDescription) return description === entryDescription

  const itemBoqId = usageId(item?.boq_id ?? item?.boqId)
  const entryBoqId = usageId(entry?.boq_id ?? entry?.boqId)
  if (itemBoqId && entryBoqId) return itemBoqId === entryBoqId

  const itemInventoryId = usageId(item?.inventory_id ?? item?.inventoryId)
  const entryInventoryId = usageId(entry?.inventory_id ?? entry?.inventoryId)
  if (itemInventoryId && entryInventoryId) return itemInventoryId === entryInventoryId

  const itemCode = usageId(item?.item_code ?? item?.itemCode)
  const entryCode = usageId(entry?.item_code ?? entry?.itemCode)
  return Boolean(itemCode && entryCode && itemCode === entryCode)
}

function getEntryQuantity(entry, keys) {
  return keys.reduce((found, key) => (found > 0 ? found : toNumber(entry?.[key])), 0)
}

// Returns one total per sample row. When a sample lists the same item more than once
// (e.g. two "75MM 3 MTR LONG" rows under (262)), each document's matching lines are shared
// out in order: its 1st matching line goes to the 1st such sample row, the 2nd to the 2nd,
// and any extra lines to the last one, so the same quantity is never counted twice.
function countUsageForSampleItems(records, sampleItems, keys) {
  const totals = sampleItems.map(() => 0)
  ;(Array.isArray(records) ? records : []).forEach((recordItems) => {
    const usedPerRow = new Map()
    recordItems.forEach((entry) => {
      const matches = []
      sampleItems.forEach((item, index) => {
        if (entryMatchesSampleItem(entry, item)) matches.push(index)
      })
      if (!matches.length) return
      const groupKey = matches.join(',')
      const position = usedPerRow.get(groupKey) || 0
      usedPerRow.set(groupKey, position + 1)
      const target = matches[Math.min(position, matches.length - 1)]
      totals[target] += getEntryQuantity(entry, keys)
    })
  })
  return totals
}

function flattenRecordItems(records, nestedKeys = []) {
  return groupRecordItems(records, nestedKeys).flat()
}

// The line items of each document, kept per document.
function groupRecordItems(records, nestedKeys = []) {
  if (!Array.isArray(records)) return []

  return records.map((record) => {
    for (const key of nestedKeys) {
      if (Array.isArray(record?.[key])) return record[key]
      if (Array.isArray(record?.data?.[key])) return record.data[key]
    }

    if (Array.isArray(record?.items)) return record.items
    if (Array.isArray(record?.data?.items)) return record.data.items

    if (
      record &&
      (record?.boq_id != null ||
        record?.boqId != null ||
        record?.inventory_id != null ||
        record?.inventoryId != null ||
        record?.item_no != null ||
        record?.itemNo != null ||
        record?.item_code != null ||
        record?.itemCode != null)
    ) {
      return [record]
    }

    return []
  })
}

function extractListPayload(data, keys = []) {
  if (Array.isArray(data)) return data
  for (const key of keys) {
    if (Array.isArray(data?.[key])) return data[key]
    if (Array.isArray(data?.data?.[key])) return data.data[key]
    if (data?.[key] && typeof data[key] === 'object') return [data[key]]
    if (data?.data?.[key] && typeof data.data[key] === 'object') return [data.data[key]]
  }
  if (Array.isArray(data?.data)) return data.data
  if (Array.isArray(data?.items)) return data.items
  if (data?.data && typeof data.data === 'object') return [data.data]
  return []
}

function flattenInstallationItems(records) {
  return flattenRecordItems(records, ['item_description', 'items', 'installation_items']).map((item) => {
    // Installation usage is the issued quantity. Keep the older quantity
    // fields as fallbacks for records created before issued_qty was stored.
    return {
      ...item,
      installation_qty: toNumber(item?.issued_qty ?? item?.boq_issued_qty ?? item?.quantity ?? item?.qty),
    }
  })
}

function countInstallationQuantity(collection, item) {
  if (!Array.isArray(collection)) return 0

  const description = String(item?.description ?? item?.item_name ?? item?.boq_description ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()

  if (!description) return 0

  return collection.reduce((sum, entry) => {
    const entryDescription = String(entry?.description ?? entry?.item_name ?? entry?.boq_description ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .toLowerCase()

    return entryDescription === description ? sum + toNumber(entry?.installation_qty) : sum
  }, 0)
}

function getBoqIdentityValues(item) {
  return {
    boqId: String(item?.boq_id ?? item?.boqId ?? item?.id ?? '').trim(),
    itemNo: String(item?.item_no ?? item?.itemNo ?? '').trim(),
    itemCode: String(item?.item_code ?? item?.itemCode ?? item?.boq_item_code ?? '').trim(),
  }
}

function getBoqItemNo(item) {
  return String(item?.item_no ?? item?.itemNo ?? '').trim()
}

function itemsHaveSameBoqIdentity(left, right) {
  const a = getBoqIdentityValues(left)
  const b = getBoqIdentityValues(right)

  return (
    (a.boqId && b.boqId && a.boqId === b.boqId) ||
    (a.itemNo && b.itemNo && a.itemNo === b.itemNo) ||
    (a.itemCode && b.itemCode && a.itemCode === b.itemCode)
  )
}

function getMergedBoqReferences(item) {
  const mergedValue = item?.merged_items ?? item?.merge_items ?? item?.mergedItems ?? item?.mergeItems ?? item?.merged_boq_items ?? item?.merged_item_ids
  const references = Array.isArray(mergedValue)
    ? mergedValue
    : mergedValue?.items || mergedValue?.merged_items || mergedValue?.merge_items || []

  return Array.isArray(references) ? references : []
}

function getMergedBoqItems(boqItems, sourceItem) {
  if (!sourceItem || !Array.isArray(boqItems) || !boqItems.length) return sourceItem ? [sourceItem] : []

  const mergedItems = getMergedBoqReferences(sourceItem).map((reference) => {
    if (typeof reference === 'object') {
      return boqItems.find((candidate) => itemsHaveSameBoqIdentity(candidate, reference))
    }

    const referenceValue = String(reference).trim()
    return boqItems.find((candidate) => (
      String(candidate?.boq_id ?? candidate?.id ?? '').trim() === referenceValue ||
      getBoqItemNo(candidate) === referenceValue
    ))
  }).filter(Boolean)

  return [sourceItem, ...mergedItems]
}

function findMatchingBoqItem(boqItems, item) {
  return (Array.isArray(boqItems) ? boqItems : []).find((boqItem) => itemsHaveSameBoqIdentity(boqItem, item))
}

function countInstallationQuantityForBoq(installationItems, sampleItem, boqItems) {
  const sampleItemNo = getBoqItemNo(sampleItem)
  if (!sampleItemNo) return countInstallationQuantity(installationItems, sampleItem)

  return installationItems.reduce((sum, installationItem) => {
    // Items that are directly present in the installation are always shown
    // against the matching sample item, even when BOQ has no corresponding
    // row or the BOQ row has no merge_items.
    const installationItemNo = getBoqItemNo(installationItem)
    if (!installationItemNo) return sum
    if (installationItemNo === sampleItemNo) {
      return sum + toNumber(installationItem?.installation_qty)
    }

    // Only unmatched item numbers need the merged-BOQ lookup.
    const matchedBoqItem = (Array.isArray(boqItems) ? boqItems : []).find(
      (boqItem) => getBoqItemNo(boqItem) === installationItemNo,
    )
    if (!matchedBoqItem) return sum

    // The installation item's own BOQ row and every row in merge_items are
    // eligible to receive this installation quantity in the sample summary.
    const mergedBoqItems = getMergedBoqItems(boqItems, matchedBoqItem)
    const matchesSampleItem = mergedBoqItems.some((boqItem) => getBoqItemNo(boqItem) === sampleItemNo)

    return matchesSampleItem ? sum + toNumber(installationItem?.installation_qty) : sum
  }, 0)
}

function normalizeSummaryItems(traceData, downstreamDetails, boqItems = []) {
  const sampleItems = Array.isArray(traceData?.sample?.item_description) ? traceData.sample.item_description : []
  const downstream = downstreamDetails || traceData?.downstream || {}
  const prRecords = groupRecordItems(downstream?.prs, ['items', 'pr_items', 'line_items', 'material_items'])
  const poRecords = groupRecordItems(downstream?.pos, ['items', 'po_items', 'line_items'])
  const dcRecords = groupRecordItems(downstream?.deliveryChallans, ['items', 'dc_items', 'line_items', 'challan_items'])
  const mirRecords = groupRecordItems(downstream?.mirs, ['items', 'mir_items', 'line_items'])
  const itrRecords = groupRecordItems(downstream?.itrs, ['items', 'itr_items', 'line_items', 'inventory_items'])
  const installationItems = flattenInstallationItems(downstream?.installations)

  const prTotals = countUsageForSampleItems(prRecords, sampleItems, ['issued_qty', 'req_qty', 'quantity', 'qty'])
  // PO usage is based on the ordered quantity. issued_qty is the inventory
  // issue quantity and must not be used for the BOQ PO usage total.
  const poTotals = countUsageForSampleItems(poRecords, sampleItems, ['qty', 'quantity'])
  const dcTotals = countUsageForSampleItems(dcRecords, sampleItems, ['issued_qty', 'quantity', 'qty'])
  const mirTotals = countUsageForSampleItems(mirRecords, sampleItems, ['issued_qty', 'quantity', 'qty'])
  const itrTotals = countUsageForSampleItems(itrRecords, sampleItems, ['issued_qty', 'quantity', 'qty'])

  return sampleItems.map((item, index) => ({
    id: `${item?.boq_id || item?.item_no || item?.item_code || index}-${index}`,
    itemNo: item?.item_no || '-',
    itemCode: item?.item_code || item?.boq_item_code || '-',
    description: item?.description || item?.item_name || '-',
    samples: toNumber(item?.issued_qty ?? item?.boq_issued_qty ?? item?.quantity),
    pr: prTotals[index],
    po: poTotals[index],
    dc: dcTotals[index],
    mir: mirTotals[index],
    itr: itrTotals[index],
    installation: countInstallationQuantityForBoq(installationItems, item, boqItems),
  }))
}

export default function SamplePreview() {
  const { id, sampleId } = useParams()
  const navigate = useNavigate()
  const { projects, authToken, user, hasFunctionAccess } = useApp()
  const canEditSample = hasFunctionAccess('sample_edit', 'edit_sample', 'samples_edit')
  const project = projects.find((entry) => String(entry.id) === String(id))
  const projectName = project?.name || 'Project'

  const [sample, setSample] = useState(null)
  const [traceData, setTraceData] = useState(null)
  const [boqItems, setBoqItems] = useState([])
  const [downstreamDetails, setDownstreamDetails] = useState({ prs: [], pos: [], deliveryChallans: [], mirs: [], itrs: [], installations: [] })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [downloadLoading, setDownloadLoading] = useState(false)
  const [attachmentSaving, setAttachmentSaving] = useState(false)
  const [attachmentError, setAttachmentError] = useState('')
  const [attachmentNotice, setAttachmentNotice] = useState('')

  useEffect(() => {
    const loadSample = async () => {
      if (!sampleId) return

      setLoading(true)
      setError('')

      try {
        const [sampleResponse, traceResponse, boqResponse] = await Promise.all([
          fetch(`${API_BASE_URL}/api/sample/${sampleId}`, {
            headers: {
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
          }),
          fetch(`${API_BASE_URL}/api/inventory-trace/chain/sample/${sampleId}`, {
            headers: {
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
          }),
          fetch(`${API_BASE_URL}/api/boq/project/${id}`, {
            headers: {
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
          }),
        ])

        const [sampleText, traceText, boqText] = await Promise.all([sampleResponse.text(), traceResponse.text(), boqResponse.text()])
        const sampleData = sampleText ? JSON.parse(sampleText) : null
        const nextTraceData = traceText ? JSON.parse(traceText) : null
        const boqData = boqText ? JSON.parse(boqText) : null

        if (!sampleResponse.ok) {
          throw new Error(sampleData?.message || sampleData?.detail || `Failed to load sample (${sampleResponse.status}).`)
        }

        if (!traceResponse.ok) {
          throw new Error(nextTraceData?.message || nextTraceData?.detail || `Failed to load BOQ usage summary (${traceResponse.status}).`)
        }

        const nextBoqItems = boqResponse.ok
          ? extractListPayload(boqData, ['boqs', 'items', 'results'])
          : []

        const summary = nextTraceData?.summary || {}
        const relatedRequests = []

        if (toNumber(summary?.po_count) > 0) {
          relatedRequests.push(
            fetch(`${API_BASE_URL}/api/po/sample/${sampleId}`, {
              headers: {
                ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
              },
            }).then(async (response) => {
              const text = await response.text()
              const data = text ? JSON.parse(text) : null
              if (!response.ok && response.status !== 404) {
                throw new Error(data?.message || data?.detail || `Failed to load sample PO details (${response.status}).`)
              }
              return { key: 'pos', data: response.status === 404 ? [] : extractListPayload(data, ['purchase_orders', 'pos', 'po']) }
            }),
          )
        }

        if (toNumber(summary?.pr_count) > 0) {
          relatedRequests.push(
            fetch(`${API_BASE_URL}/api/pr/sample/${sampleId}`, {
              headers: {
                ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
              },
            }).then(async (response) => {
              const text = await response.text()
              const data = text ? JSON.parse(text) : null
              if (!response.ok && response.status !== 404) {
                throw new Error(data?.message || data?.detail || `Failed to load sample PR details (${response.status}).`)
              }
              return { key: 'prs', data: response.status === 404 ? [] : extractListPayload(data, ['purchase_requests', 'prs', 'pr']) }
            }),
          )
        }

        if (toNumber(summary?.dc_count) > 0) {
          relatedRequests.push(
            fetch(`${API_BASE_URL}/api/dc/sample/${sampleId}`, {
              headers: {
                ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
              },
            }).then(async (response) => {
              const text = await response.text()
              const data = text ? JSON.parse(text) : null
              if (!response.ok && response.status !== 404) {
                throw new Error(data?.message || data?.detail || `Failed to load sample DC details (${response.status}).`)
              }
              return { key: 'deliveryChallans', data: response.status === 404 ? [] : extractListPayload(data, ['delivery_challans', 'dcs', 'dc']) }
            }),
          )
        }

        relatedRequests.push(
          fetch(`${API_BASE_URL}/api/mir/sample/${sampleId}`, {
            headers: {
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
          }).then(async (response) => {
            const text = await response.text()
            const data = text ? JSON.parse(text) : null
            if (!response.ok && response.status !== 404) {
              throw new Error(data?.message || data?.detail || `Failed to load sample MIR details (${response.status}).`)
            }
            return { key: 'mirs', data: response.status === 404 ? [] : extractListPayload(data, ['mirs', 'mir']) }
          }),
        )

        if (toNumber(summary?.itr_count) > 0) {
          relatedRequests.push(
            fetch(`${API_BASE_URL}/api/itr/sample/${sampleId}`, {
              headers: {
                ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
              },
            }).then(async (response) => {
              const text = await response.text()
              const data = text ? JSON.parse(text) : null
              if (!response.ok && response.status !== 404) {
                throw new Error(data?.message || data?.detail || `Failed to load sample ITR details (${response.status}).`)
              }
              return { key: 'itrs', data: response.status === 404 ? [] : extractListPayload(data, ['itrs', 'itr', 'inventory_items']) }
            }),
          )
        }

        relatedRequests.push(
          fetch(`${API_BASE_URL}/api/installation/sample/${sampleId}`, {
            headers: {
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
          }).then(async (response) => {
            const text = await response.text()
            const data = text ? JSON.parse(text) : null
            if (!response.ok && response.status !== 404) {
              throw new Error(data?.message || data?.detail || `Failed to load sample installation details (${response.status}).`)
            }
            const installations = extractListPayload(data, ['installations', 'installation'])
            const singleInstallation = data?.installation || data?.data?.installation
            return { key: 'installations', data: response.status === 404 ? [] : (installations.length ? installations : (singleInstallation ? [singleInstallation] : [])) }
          }),
        )

        const relatedResults = await Promise.all(relatedRequests)
        const nextDownstreamDetails = { prs: [], pos: [], deliveryChallans: [], mirs: [], itrs: [], installations: [] }
        relatedResults.forEach((entry) => {
          nextDownstreamDetails[entry.key] = Array.isArray(entry.data) ? entry.data : []
        })

        setSample(normalizeSampleDetail(sampleData, projectName))
        setAttachmentError('')
        setAttachmentNotice('')
        setTraceData(nextTraceData)
        setBoqItems(nextBoqItems)
        setDownstreamDetails(nextDownstreamDetails)
      } catch (nextError) {
        setError(nextError.message || 'Unable to load sample preview.')
      } finally {
        setLoading(false)
      }
    }

    loadSample()
  }, [sampleId, authToken, projectName, id])

  const summaryItems = useMemo(() => normalizeSummaryItems(traceData, downstreamDetails, boqItems), [traceData, downstreamDetails, boqItems])

  const handleDownload = async () => {
    if (!sample?.raw) return
    setDownloadLoading(true)
    try {
      downloadSamplePdf(sample.raw)
    } finally {
      setDownloadLoading(false)
    }
  }

  const [summaryExporting, setSummaryExporting] = useState('')
  const handleSummaryExport = async (mode) => {
    if (!sample?.raw || summaryExporting) return
    setSummaryExporting(mode)
    try {
      await downloadBoqSummaryPdf({ ...sample.raw, project_name: sample.raw?.project_name || projectName }, summaryItems, { mode })
    } finally {
      setSummaryExporting('')
    }
  }

  const handleEdit = () => {
    if (!canEditSample) return
    const editableSampleId = sample?.sampleId || sampleId
    navigate(`/projects/${id}/samples/${editableSampleId}/edit`)
  }

  const buildSampleUpdatePayload = (source, sampleFileList) => {
    const location = source?.location && typeof source.location === 'object' ? source.location : {}
    return {
      sample_id: source?.sample_id || source?.id || sampleId,
      project_id: Number(source?.project_id || id),
      flats: String(source?.flats ?? location?.flat_no ?? ''),
      building_name: source?.building_name || source?.project_name || projectName,
      site_name: source?.site_name || source?.location_name || '',
      location: {
        floor: location?.floor ?? source?.floor ?? source?.floors ?? '',
        flat_no: location?.flat_no ?? source?.flats ?? '',
        block: location?.block || '',
        wing: location?.wing || '',
        coordinates: location?.coordinates || '',
      },
      work_done: source?.work_done || '',
      item_description: Array.isArray(source?.item_description)
        ? source.item_description
        : Array.isArray(source?.items)
          ? source.items
          : [],
      sample_file: normalizeSampleFilePayload(sampleFileList),
      add_fields: Array.isArray(source?.add_fields) ? source.add_fields : [],
      user_id: user?.id ? String(user.id) : '',
      user_name: user?.name || '',
      project_name: source?.project_name || projectName,
    }
  }

  const handleRemoveAttachment = (targetId) => {
    setAttachmentError('')
    setAttachmentNotice('')
    setSample((current) =>
      current
        ? {
            ...current,
            files: current.files.filter((file) => file.id !== targetId),
          }
        : current
    )
  }

  const handleSaveAttachments = async () => {
    if (!sample?.raw) return

    setAttachmentSaving(true)
    setAttachmentError('')
    setAttachmentNotice('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/sample/${sampleId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(buildSampleUpdatePayload(sample.raw, sample.files)),
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to update sample (${response.status}).`)
      }

      const normalized = normalizeSampleDetail(data, projectName)
      setSample(normalized)
      setAttachmentNotice('Attachments updated.')
    } catch (nextError) {
      setAttachmentError(nextError.message || 'Unable to update attachments.')
    } finally {
      setAttachmentSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: projectName, to: `/projects/${id}` },
          { label: 'Samples', to: `/projects/${id}/samples` },
          { label: 'Preview' },
        ]}
        title="Sample Preview"
        description="Detailed view and attachment inspection"
        actions={
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => navigate(`/projects/${id}/samples`)} className="btn-secondary">
              Back
            </button>
            <button
              type="button"
              onClick={handleEdit}
              className="btn-secondary"
              disabled={!sample || !canEditSample}
            >
              <Edit3 size={15} />
              Edit
            </button>
            <button type="button" onClick={handleDownload} className="btn-primary" disabled={downloadLoading || !sample}>
              <Download size={15} />
              {downloadLoading ? 'Downloading…' : 'Download PDF'}
            </button>
          </div>
        }
      />

      {error && (
        <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="card p-8 text-sm text-ink-500">Loading sample preview...</div>
      ) : sample ? (
        <div className="card overflow-hidden p-7">
          <div className="flex flex-col gap-4 border-b border-canvas-200 pb-6 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <h2 className="text-[24px] font-bold text-ink-950">{`Sample #${sample.sampleId}`}</h2>
              <p className="mt-1 text-[14px] text-ink-500">Preview data synced from sample record</p>
            </div>
            <div className="inline-flex items-center rounded-full bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-800">
              ID: {sample.sampleId}
            </div>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <div className="rounded-[18px] border border-canvas-200 px-4 py-3">
              <p className="text-sm uppercase tracking-[0.08em] text-ink-500">Project</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{sample.projectId}</p>
            </div>
            <div className="rounded-[18px] border border-canvas-200 px-4 py-3">
              <p className="text-sm uppercase tracking-[0.08em] text-ink-500">Created</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{formatDateTime(sample.createdAt)}</p>
            </div>
            <div className="rounded-[18px] border border-canvas-200 px-4 py-3">
              <p className="text-sm uppercase tracking-[0.08em] text-ink-500">Updated</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{formatDateTime(sample.updatedAt)}</p>
            </div>
            <div className="rounded-[18px] border border-canvas-200 px-4 py-3">
              <p className="text-sm uppercase tracking-[0.08em] text-ink-500">Created By</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{sample.createdBy}</p>
            </div>
            <div className="rounded-[18px] border border-canvas-200 px-4 py-3">
              <p className="text-sm uppercase tracking-[0.08em] text-ink-500">Updated By</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{sample.updatedBy}</p>
            </div>
            <div className="rounded-[18px] border border-canvas-200 px-4 py-3">
              <p className="text-sm uppercase tracking-[0.08em] text-ink-500">Building</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{sample.building}</p>
            </div>
            <div className="rounded-[18px] border border-canvas-200 px-4 py-3">
              <p className="text-sm uppercase tracking-[0.08em] text-ink-500">Site</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{sample.site}</p>
            </div>
            <div className="rounded-[18px] border border-canvas-200 px-4 py-3">
              <p className="text-sm uppercase tracking-[0.08em] text-ink-500">Flats</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{sample.flats}</p>
            </div>
            <div className="rounded-[18px] border border-canvas-200 px-4 py-3">
              <p className="text-sm uppercase tracking-[0.08em] text-ink-500">Floors</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{sample.floors}</p>
            </div>
            <div className="rounded-[18px] border border-canvas-200 px-4 py-3">
              <p className="text-sm uppercase tracking-[0.08em] text-ink-500">Work Done</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{sample.workDone}</p>
            </div>
          </div>

          <div className="mt-8">
            <h3 className="text-[16px] font-bold text-ink-950">Location</h3>
            <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <input className="input" value={sample.floors} readOnly />
              <input className="input" value={sample.block} readOnly />
              <input className="input" value={sample.wing} readOnly />
              <input className="input" value={sample.coordinates} readOnly />
            </div>
          </div>

          <div className="mt-8 overflow-hidden rounded-[22px] border border-canvas-200">
            <div className="flex flex-wrap items-center justify-between border-b border-canvas-200 bg-white px-6 py-5">
              <div>
                <h3 className="text-[18px] font-bold text-ink-950">BOQ Usage Summary</h3>
                <p className="mt-1 text-sm text-ink-500">Sample, PR, PO, DC, MIR, ITR, and installation usage for each BOQ item</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center rounded-full bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-800">
                  {summaryItems.length} item(s)
                </div>
                <button
                  type="button"
                  onClick={() => handleSummaryExport('print')}
                  className="btn-secondary inline-flex items-center gap-2"
                  disabled={!sample || Boolean(summaryExporting)}
                >
                  <Printer size={16} />
                  {summaryExporting === 'print' ? 'Preparing...' : 'Print'}
                </button>
                <button
                  type="button"
                  onClick={() => handleSummaryExport('download')}
                  className="btn-primary inline-flex items-center gap-2"
                  disabled={!sample || Boolean(summaryExporting)}
                >
                  <Download size={16} />
                  {summaryExporting === 'download' ? 'Preparing...' : 'Download PDF'}
                </button>
              </div>
            </div>

            <div className="overflow-auto">
              <table className="min-w-full border-collapse">
                <thead>
                  <tr className="bg-canvas-50">
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">BOQ Item No</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Item Code</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Item Description</th>
                    <th className="border-b border-canvas-200 bg-emerald-50 px-5 py-4 text-center text-[13px] font-semibold text-emerald-900">Samples</th>
                    <th className="border-b border-canvas-200 bg-violet-50 px-5 py-4 text-center text-[13px] font-semibold text-violet-900">PR</th>
                    <th className="border-b border-canvas-200 bg-amber-50 px-5 py-4 text-center text-[13px] font-semibold text-amber-900">PO</th>
                    <th className="border-b border-canvas-200 bg-rose-50 px-5 py-4 text-center text-[13px] font-semibold text-rose-900">DC</th>
                    <th className="border-b border-canvas-200 bg-orange-50 px-5 py-4 text-center text-[13px] font-semibold text-orange-900">MIR</th>
                    <th className="border-b border-canvas-200 bg-sky-50 px-5 py-4 text-center text-[13px] font-semibold text-sky-900">ITR</th>
                    <th className="border-b border-canvas-200 bg-teal-50 px-5 py-4 text-center text-[13px] font-semibold text-teal-900">Installation</th>
                  </tr>
                </thead>
                <tbody>
                  {summaryItems.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-5 py-12 text-center text-sm text-ink-500">
                        No BOQ usage items found.
                      </td>
                    </tr>
                  ) : (
                    summaryItems.map((item) => (
                      <tr key={item.id}>
                        <td className="border-b border-canvas-200 px-5 py-5 text-[15px] font-semibold text-ink-950">{item.itemNo}</td>
                        <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-brand-600">{item.itemCode}</td>
                        <td className="border-b border-canvas-200 px-5 py-5 text-[15px] leading-8 text-ink-700">{item.description}</td>
                        <td className="border-b border-canvas-200 bg-emerald-50/50 px-5 py-5 text-center text-[18px] font-semibold text-emerald-900">{item.samples}</td>
                        <td className="border-b border-canvas-200 bg-violet-50/50 px-5 py-5 text-center text-[18px] font-semibold text-violet-900">{item.pr}</td>
                        <td className="border-b border-canvas-200 bg-amber-50/50 px-5 py-5 text-center text-[18px] font-semibold text-amber-900">{item.po}</td>
                        <td className="border-b border-canvas-200 bg-rose-50/50 px-5 py-5 text-center text-[18px] font-semibold text-rose-900">{item.dc}</td>
                        <td className="border-b border-canvas-200 bg-orange-50/50 px-5 py-5 text-center text-[18px] font-semibold text-orange-900">{item.mir}</td>
                        <td className="border-b border-canvas-200 bg-sky-50/50 px-5 py-5 text-center text-[18px] font-semibold text-sky-900">{item.itr}</td>
                        <td className="border-b border-canvas-200 bg-teal-50/50 px-5 py-5 text-center text-[18px] font-semibold text-teal-900">{item.installation}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="mt-8 overflow-hidden rounded-[22px] border border-canvas-200">
            <div className="flex flex-col gap-3 border-b border-canvas-200 px-6 py-5 md:flex-row md:items-center md:justify-between">
              <div className="flex items-center gap-3">
                <FileText size={18} className="text-brand-600" />
                <h3 className="text-[18px] font-bold text-ink-950">Attachments</h3>
              </div>
              <button type="button" onClick={handleSaveAttachments} className="btn-primary" disabled={attachmentSaving}>
                {attachmentSaving ? 'Saving...' : 'Save Attachments'}
              </button>
            </div>
            {attachmentError ? (
              <div className="border-b border-canvas-200 bg-rose-50 px-6 py-3 text-sm text-rose-700">{attachmentError}</div>
            ) : null}
            {attachmentNotice ? (
              <div className="border-b border-canvas-200 bg-emerald-50 px-6 py-3 text-sm text-emerald-700">{attachmentNotice}</div>
            ) : null}
            {sample.files.length ? (
              <div className="divide-y divide-canvas-200">
                {sample.files.map((file) => (
                  <div key={file.id} className="flex flex-col gap-3 px-6 py-4 md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-semibold text-ink-900">{file.fileName}</p>
                      <p className="mt-1 truncate text-sm text-ink-500">{file.fileUrl}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <a
                        href={resolveFileUrl(file.fileUrl)}
                        download={file.fileName}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-secondary shrink-0"
                      >
                        <Download size={15} />
                        Download
                      </a>
                      <button
                        type="button"
                        onClick={() => handleRemoveAttachment(file.id)}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 transition-colors hover:bg-rose-100"
                        aria-label={`Remove ${file.fileName}`}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="m-5 rounded-[18px] border border-dashed border-canvas-200 px-6 py-14 text-center text-sm text-ink-500">
                No attachment found
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}

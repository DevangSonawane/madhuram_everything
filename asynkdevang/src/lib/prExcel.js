import * as XLSX from 'xlsx'

function asText(value, fallback = '-') {
  if (value == null) return fallback
  const text = String(value).trim()
  return text || fallback
}

function safeName(value, fallback = 'pr') {
  return (
    asText(value, fallback)
      .replace(/[^\w.-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80) || fallback
  )
}

function formatDateDmy(value) {
  if (!value) return '-'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return asText(value)
  const dd = String(parsed.getDate()).padStart(2, '0')
  const mm = String(parsed.getMonth() + 1).padStart(2, '0')
  const yyyy = String(parsed.getFullYear())
  return `${dd}.${mm}.${yyyy}`
}

function parseList(value) {
  if (Array.isArray(value)) return value
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

function normalizePrItems(pr) {
  const source =
    pr?.items ||
    pr?.item_description ||
    pr?.pr_items ||
    pr?.line_items ||
    pr?.data?.items ||
    []

  return parseList(source).map((item, index) => ({
    srNo: String(index + 1),
    itemNo: item?.item_no || item?.boq_no || item?.boq_item_no || item?.item_code || '-',
    description: item?.material_description || item?.description || item?.item_name || '-',
    specification: item?.specification || item?.specifications || item?.spec || '-',
    brandName: item?.brand_name || item?.make || item?.brand || '-',
    unit: item?.unit || item?.uom || '-',
    qty: item?.req_qty ?? item?.quantity ?? item?.issued_qty ?? 0,
  }))
}

function getFileName(pr) {
  const prNumber = pr?.pr_number || pr?.id || 'pr'
  return `Material-Request-${safeName(prNumber)}.xlsx`
}

function setSheetColumns(worksheet) {
  worksheet['!cols'] = [
    { wch: 10 },
    { wch: 16 },
    { wch: 30 },
    { wch: 32 },
    { wch: 22 },
    { wch: 14 },
    { wch: 14 },
  ]
}

export function downloadPrExcel(prInput, { fileName } = {}) {
  const pr = prInput?.pr || prInput?.data?.pr || prInput?.data || prInput || {}
  const items = normalizePrItems(pr)

  const summaryRows = [
    ['Material Request', ''],
    [],
    ['Project Name', pr?.project_name || pr?.project || pr?.project_id || '-'],
    ['Date', formatDateDmy(pr?.date || pr?.created_at)],
    ['Work Order No.', pr?.workorder_no || pr?.work_order || pr?.wo_number || '-'],
    ['Floor No.', pr?.floor_no || pr?.floor || '-'],
    ['Location', pr?.location || '-'],
    ['Flat No.', pr?.flat_no || pr?.flat || '-'],
    ['Sample ID', pr?.sample_id || '-'],
    ['Urgency', pr?.urgency || '-'],
  ]

  const itemsRows = [
    ['Sr no', 'BOQ No.', 'Description', 'Specification', 'Brand Name', 'Unit', 'Qty'],
    ...(items.length
      ? items.map((item) => [item.srNo, item.itemNo, item.description, item.specification, item.brandName, item.unit, item.qty])
      : [['', '', 'No items found.', '', '', '', '']]),
  ]

  const workbook = XLSX.utils.book_new()
  const worksheet = XLSX.utils.aoa_to_sheet([...summaryRows, [], ...itemsRows])
  setSheetColumns(worksheet)
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Material Request')
  XLSX.writeFile(workbook, fileName || getFileName(pr))
}

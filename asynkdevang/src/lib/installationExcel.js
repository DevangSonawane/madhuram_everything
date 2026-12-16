import * as XLSX from 'xlsx'

export const INSTALLATION_EXCEL_ACCEPT = '.xlsx,.xls,.csv'

export const INSTALLATION_SHEET_COLUMNS = [
  { key: 'srNo', label: 'Sr No', width: 70 },
  { key: 'itemNo', label: 'Item No', width: 100 },
  { key: 'description', label: 'Description', width: 320 },
  { key: 'itemCode', label: 'Item Code', width: 120 },
  { key: 'brandName', label: 'Brand Name', width: 140 },
  { key: 'specification', label: 'Specification', width: 180 },
  { key: 'unit', label: 'Unit', width: 80 },
  { key: 'quantity', label: 'Quantity', width: 100 },
  { key: 'value', label: 'Value', width: 100 },
  { key: 'totalQuantity', label: 'Total Quantity', width: 130 },
]

const NUMERIC_KEYS = ['quantity', 'value', 'totalQuantity']

const HEADER_ALIASES = {
  srNo: ['sr no', 'sr', 's no', 'sl no', 'serial no', 'serial number', 'sno', 'srno', 'no'],
  itemNo: ['item no', 'item number', 'boq item no', 'boq no', 'boq sr no'],
  description: ['description', 'item description', 'description of item', 'particulars', 'item name', 'item', 'material', 'material description'],
  itemCode: ['item code', 'code', 'material code', 'hsn', 'hsn code'],
  brandName: ['brand', 'brand name', 'make'],
  specification: ['specification', 'specifications', 'spec', 'size'],
  unit: ['unit', 'units', 'uom'],
  quantity: ['quantity', 'qty'],
  value: ['value', 'rate', 'amount', 'unit price', 'price'],
  totalQuantity: ['total quantity', 'total qty', 'direct total qty', 'direct total quantity', 'total'],
}

// The file picked in the upload popup is handed to the create page through this holder,
// because a File cannot travel in the URL.
let pendingFile = null

export function setPendingInstallationExcel(file) {
  pendingFile = file || null
}

export function getPendingInstallationExcel() {
  return pendingFile
}

export function isSupportedInstallationExcel(file) {
  return /\.(xlsx|xls|csv)$/i.test(file?.name || '')
}

// The sheet importer only reads .xlsx/.csv, so legacy .xls workbooks are re-saved as .xlsx first.
export async function toImportableExcelFile(file) {
  if (!/\.xls$/i.test(file?.name || '')) return file

  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true })
  const buffer = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' })
  return new File([buffer], file.name.replace(/\.xls$/i, '.xlsx'), {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

export function createBlankInstallationSheets() {
  return [
    {
      id: 'installation-items',
      name: 'Installation Items',
      status: 1,
      order: 0,
      row: 60,
      column: 18,
      config: {
        columnlen: Object.fromEntries(INSTALLATION_SHEET_COLUMNS.map((column, index) => [index, column.width])),
      },
      celldata: INSTALLATION_SHEET_COLUMNS.map((column, index) => ({
        r: 0,
        c: index,
        v: { v: column.label, m: column.label, ct: { fa: 'General', t: 'g' }, bl: 1, bg: '#eef2ff' },
      })),
    },
  ]
}

// Installation records store the item table as JSON, so edit/preview views rebuild
// the same Excel-shaped sheet when the original uploaded workbook is unavailable.
export function createInstallationSheetsFromRows(rows) {
  const values = (Array.isArray(rows) ? rows : []).map((item, index) => ({
    srNo: item?.sr_no ?? item?.srNo ?? index + 1,
    itemNo: item?.item_no ?? item?.itemNo ?? '',
    description: item?.description ?? item?.item_name ?? item?.name ?? '',
    itemCode: item?.item_code ?? item?.boq_item_code ?? item?.itemCode ?? '',
    brandName: item?.brand_name ?? item?.brandName ?? '',
    specification: item?.specification ?? item?.specifications ?? item?.spec ?? '',
    unit: item?.unit ?? item?.uom ?? '',
    quantity: item?.quantity ?? item?.qty ?? '',
    value: item?.value ?? item?.rate ?? item?.amount ?? '',
    totalQuantity: item?.issued_qty ?? item?.boq_issued_qty ?? item?.totalQuantity ?? '',
  }))

  const celldata = INSTALLATION_SHEET_COLUMNS.flatMap((column, columnIndex) => [
    { r: 0, c: columnIndex, v: { v: column.label, m: column.label, ct: { fa: 'General', t: 'g' }, bl: 1, bg: '#eef2ff' } },
    ...values.map((row, rowIndex) => {
      const value = row[column.key]
      return { r: rowIndex + 1, c: columnIndex, v: { v: value, m: String(value ?? ''), ct: { fa: 'General', t: typeof value === 'number' ? 'n' : 'g' } } }
    }),
  ])

  return [{
    id: 'installation-items',
    name: 'Installation Items',
    status: 1,
    order: 0,
    row: Math.max(60, values.length + 1),
    column: INSTALLATION_SHEET_COLUMNS.length,
    config: { columnlen: Object.fromEntries(INSTALLATION_SHEET_COLUMNS.map((column, index) => [index, column.width])) },
    celldata,
  }]
}

// Files written by tools other than Excel can omit default sizes, which the importer turns into
// NaN and the grid then cannot draw. Drop those and make sure exactly one sheet is active.
export function sanitizeImportedSheets(sheets) {
  const list = (Array.isArray(sheets) ? sheets : []).map((sheet, index) => {
    const next = { ...sheet, order: Number.isFinite(Number(sheet?.order)) ? Number(sheet.order) : index, status: 0 }
    for (const key of ['defaultColWidth', 'defaultRowHeight']) {
      if (!Number.isFinite(Number(next[key])) || Number(next[key]) <= 0) delete next[key]
    }
    return next
  })

  if (!list.length) return createBlankInstallationSheets()

  const active = list.find((sheet) => !sheet.hide) || list[0]
  active.status = 1
  return list
}

// The grid only builds a sheet's cell matrix when that tab is opened, and formulas can only be
// worked out on built sheets. Building every matrix up front lets all tabs calculate on load.
export function withCellMatrices(sheets) {
  return (Array.isArray(sheets) ? sheets : []).map((sheet) => {
    if (Array.isArray(sheet?.data) && sheet.data.length) return sheet
    const cells = Array.isArray(sheet?.celldata) ? sheet.celldata : []
    const rowCount = Math.max(Number(sheet?.row) || 84, ...cells.map((cell) => cell.r + 1))
    const columnCount = Math.max(Number(sheet?.column) || 60, ...cells.map((cell) => cell.c + 1))
    const data = Array.from({ length: rowCount }, () => Array(columnCount).fill(null))
    for (const cell of cells) data[cell.r][cell.c] = cell.v
    return { ...sheet, row: rowCount, column: columnCount, data }
  })
}

function sheetToMatrix(sheet) {
  if (Array.isArray(sheet?.data) && sheet.data.length) return sheet.data

  const matrix = []
  for (const cell of sheet?.celldata || []) {
    if (!matrix[cell.r]) matrix[cell.r] = []
    matrix[cell.r][cell.c] = cell.v
  }
  return matrix
}

function cellText(cell) {
  if (cell == null) return ''
  if (typeof cell !== 'object') return String(cell).trim()
  if (Array.isArray(cell?.ct?.s)) return cell.ct.s.map((part) => part?.v ?? '').join('').trim()
  const value = cell.m ?? cell.v
  return value == null ? '' : String(value).trim()
}

function cellNumberText(cell) {
  if (cell && typeof cell === 'object' && typeof cell.v === 'number') return String(cell.v)
  return cellText(cell).replace(/,/g, '')
}

function normalizeHeader(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

function matchHeader(text) {
  const header = normalizeHeader(text)
  if (!header) return null

  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.includes(header)) return key
  }

  const has = (...words) => words.some((word) => header.includes(word))
  if (has('total') && has('qty', 'quantity')) return 'totalQuantity'
  if (has('description', 'particular')) return 'description'
  if (has('brand', 'make')) return 'brandName'
  if (has('spec')) return 'specification'
  if (has('rate', 'price', 'amount', 'value')) return 'value'
  if (has('qty', 'quantity')) return 'quantity'
  if (has('uom') || header.startsWith('unit')) return 'unit'
  if (has('code')) return 'itemCode'
  if (header.startsWith('item no') || header.startsWith('boq')) return 'itemNo'
  if (/^(sr|sl|s|serial) (no|number)/.test(header)) return 'srNo'
  return null
}

function findHeaderRow(matrix) {
  let best = null

  for (let rowIndex = 0; rowIndex < Math.min(matrix.length, 40); rowIndex += 1) {
    const row = matrix[rowIndex] || []
    const columns = {}
    for (let columnIndex = 0; columnIndex < row.length; columnIndex += 1) {
      const key = matchHeader(cellText(row[columnIndex]))
      if (key && columns[key] === undefined) columns[key] = columnIndex
    }

    const score = Object.keys(columns).length
    if (columns.description !== undefined && score >= 2 && (!best || score > best.score)) {
      best = { rowIndex, columns, score }
    }
  }

  return best
}

// Reads installation item rows out of the first sheet that has a recognisable header row.
export function extractInstallationItems(sheets) {
  const orderedSheets = [...(Array.isArray(sheets) ? sheets : [])].sort((a, b) => (a?.order ?? 0) - (b?.order ?? 0))

  for (const sheet of orderedSheets) {
    const matrix = sheetToMatrix(sheet)
    const header = findHeaderRow(matrix)
    if (!header) continue

    const rows = []
    for (let rowIndex = header.rowIndex + 1; rowIndex < matrix.length; rowIndex += 1) {
      const row = matrix[rowIndex] || []
      const read = (key) => {
        const columnIndex = header.columns[key]
        if (columnIndex === undefined) return ''
        return NUMERIC_KEYS.includes(key) ? cellNumberText(row[columnIndex]) : cellText(row[columnIndex])
      }

      const description = read('description')
      const itemNo = read('itemNo')
      if (!description && !itemNo) continue

      rows.push({
        id: `excel-row-${rowIndex}`,
        srNo: read('srNo') || rows.length + 1,
        itemNo,
        description,
        itemCode: read('itemCode'),
        brandName: read('brandName'),
        specification: read('specification'),
        unit: read('unit'),
        quantity: read('quantity'),
        totalQuantity: read('totalQuantity'),
        value: read('value'),
        sourceItem: null,
        inventoryId: null,
        boqId: null,
        flatAllocations: [],
      })
    }

    // First row below the item table whose mapped columns are all empty; new items are written there.
    const mappedColumns = Object.values(header.columns)
    const lastItemRow = rows.length ? Number(rows[rows.length - 1].id.replace('excel-row-', '')) : header.rowIndex
    let nextRowIndex = lastItemRow + 1
    while (nextRowIndex < matrix.length && mappedColumns.some((columnIndex) => cellText(matrix[nextRowIndex]?.[columnIndex]))) {
      nextRowIndex += 1
    }

    return {
      rows,
      sheetId: sheet?.id,
      columnIndexes: header.columns,
      nextRowIndex,
      rowCount: matrix.length,
      sheetName: sheet?.name || 'Sheet',
      headerRow: header.rowIndex + 1,
      columns: INSTALLATION_SHEET_COLUMNS.filter((column) => header.columns[column.key] !== undefined).map((column) => column.label),
    }
  }

  return { rows: [], sheetName: '', headerRow: 0, columns: [] }
}

export function getBoqItemKey(item, index = 0) {
  return String(item?.boq_id || item?.id || item?.item_no || `${item?.description}-${index}`)
}

export function boqItemToRowValues(item, quantity, srNo) {
  return {
    srNo,
    itemNo: item?.item_no || item?.itemCode || item?.code || '',
    description: item?.description || '',
    itemCode: item?.item_code || item?.hsn || item?.sac_code || '',
    specification: item?.category || item?.section || '',
    unit: item?.unit || '',
    quantity,
    value: item?.rate ?? item?.value ?? item?.amount ?? '',
  }
}

// Sheet rows carry no BOQ link, so rows are matched back to the BOQ by description (and item no when present).
export function findBoqItemForRow(row, boqItems) {
  const description = String(row?.description || '').trim().toLowerCase()
  if (!description) return null
  const itemNo = String(row?.itemNo || '').trim()
  return (
    (Array.isArray(boqItems) ? boqItems : []).find(
      (item) =>
        String(item?.description || '').trim().toLowerCase() === description &&
        (!itemNo || String(item?.item_no || '').trim() === itemNo)
    ) || null
  )
}

const MATCH_STOP_WORDS = new Set(['and', 'the', 'for', 'with', 'of', 'to', 'in', 'on', 'as', 'per', 'all', 'including', 'complete', 'etc', 'nos', 'mtr', 'mm'])

function matchTokens(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length >= 2 && !MATCH_STOP_WORDS.has(token))
  )
}

// Ranks BOQ items by how many description words they share with the given row, so the closest matches come first.
export function findRelatedBoqItems(row, boqItems, limit = 8) {
  const rowTokens = matchTokens(`${row?.description || ''} ${row?.specification || ''}`)
  if (!rowTokens.size) return []

  const rowUnit = String(row?.unit || '').trim().toLowerCase()
  const rowItemNo = String(row?.itemNo || '').trim()

  return (Array.isArray(boqItems) ? boqItems : [])
    .map((item) => {
      const itemTokens = matchTokens(`${item?.description || ''} ${item?.category || item?.section || ''}`)
      let shared = 0
      for (const token of rowTokens) if (itemTokens.has(token)) shared += 1
      let score = shared / Math.max(rowTokens.size, 1)
      if (rowItemNo && String(item?.item_no || '').trim() === rowItemNo) score += 0.5
      if (rowUnit && String(item?.unit || '').trim().toLowerCase() === rowUnit) score += 0.1
      return { item, score, shared }
    })
    .filter((entry) => entry.shared > 0 || entry.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.item)
}

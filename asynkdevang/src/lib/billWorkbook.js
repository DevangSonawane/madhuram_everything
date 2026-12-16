// Reads and adjusts the bill workbooks built by hiranandaniBill.js / lodhaBill.js:
//   - extractBillData: the quantity billed per BOQ item and the bill totals, sent to the API so
//     it can carry quantities forward from RA to RA;
//   - rollBillForward: turns RA n's workbook into RA n+1's (previous = previous + current);
//   - applyPreviousQuantities: fills the previous columns from the API's cumulative figures.
// Sheets are in the stored cell-list form (celldata). Builders without a built-in format are
// left untouched.

import { toStorableSheets } from './billingSheetStore'

const LODHA_STAGE = /^\s*(supply|installation|testing|handover)\b[^@]*@\s*([\d.]+)\s*%/i

function valueOf(cell) {
  if (cell == null) return null
  if (typeof cell !== 'object') return cell
  if (Array.isArray(cell?.ct?.s)) return cell.ct.s.map((part) => part?.v ?? '').join('')
  return cell.v ?? null
}

function numberOf(cell) {
  const value = valueOf(cell)
  if (value === '' || value == null) return null
  const number = Number(String(value).replace(/,/g, ''))
  return Number.isFinite(number) ? number : null
}

function textOf(cell) {
  const value = valueOf(cell)
  return value == null ? '' : String(value).trim()
}

const round = (value, places) => Number(Number(value).toFixed(places))
const key = (...parts) => parts.map((part) => String(part ?? '').trim().toLowerCase()).join('|')

class Grid {
  constructor(sheet) {
    this.sheet = sheet
    this.cells = new Map()
    for (const cell of sheet.celldata || []) this.cells.set(`${cell.r}_${cell.c}`, cell)
    this.rows = [...new Set((sheet.celldata || []).map((cell) => cell.r))].sort((a, b) => a - b)
  }

  get(r, c) {
    return this.cells.get(`${r}_${c}`)?.v
  }

  // Writes a plain value, keeping the cell's formatting and merge.
  put(r, c, value) {
    const existing = this.cells.get(`${r}_${c}`)
    const previous = existing?.v && typeof existing.v === 'object' ? existing.v : {}
    const { f, ...rest } = previous
    const next = {
      ...rest,
      v: value,
      m: value === '' || value == null ? '' : String(value),
      ct: { ...(previous.ct || { fa: 'General' }), t: typeof value === 'number' ? 'n' : 'g' },
    }
    if (existing) existing.v = next
    else {
      const cell = { r, c, v: next }
      this.sheet.celldata = [...(this.sheet.celldata || []), cell]
      this.cells.set(`${r}_${c}`, cell)
    }
  }
}

function findSheet(sheets, names, id) {
  const wanted = names.map((name) => name.toLowerCase())
  return sheets.find((sheet) => wanted.includes(String(sheet.name || '').trim().toLowerCase())) || sheets.find((sheet) => sheet.id === id) || null
}

function prepare(sheets) {
  return structuredClone(toStorableSheets(sheets))
}

// ---------- Lodha: CUMM BOQ (D previous, E current per payment stage) ----------
function lodhaStageRows(grid, visit) {
  let item = null
  for (const r of grid.rows) {
    const label = textOf(grid.get(r, 1))
    const stage = label.match(LODHA_STAGE)
    if (stage && item) {
      visit({ r, item, stage: stage[1].toLowerCase(), share: Number(stage[2]) })
      continue
    }
    const itemNo = textOf(grid.get(r, 0))
    if (itemNo && label && (numberOf(grid.get(r, 10)) !== null || textOf(grid.get(r, 9)))) {
      item = { item_no: itemNo, description: label, wo_qty: numberOf(grid.get(r, 2)), unit: textOf(grid.get(r, 9)), rate: numberOf(grid.get(r, 10)) ?? 0 }
    } else if (!stage && label && !itemNo) {
      item = null // a section heading ends the previous item
    }
  }
}

function findTotals(grid, labelCol, valueCol, labels) {
  const totals = {}
  for (const r of grid.rows) {
    const label = textOf(grid.get(r, labelCol)).toUpperCase()
    for (const [name, match] of Object.entries(labels)) {
      if (label === match && totals[name] === undefined) totals[name] = numberOf(grid.get(r, valueCol))
    }
  }
  return totals
}

const FORMATS = {
  lodha: {
    extract(sheets) {
      const sheet = findSheet(sheets, ['CUMM BOQ'], 'cumm')
      if (!sheet) return null
      const grid = new Grid(sheet)
      const items = []
      lodhaStageRows(grid, ({ r, item, stage, share }) => {
        items.push({ ...item, stage, share_pct: share, previous_qty: numberOf(grid.get(r, 3)) ?? 0, current_qty: numberOf(grid.get(r, 4)) ?? 0 })
      })
      const totals = findTotals(grid, 10, 12, { this_bill_amount: 'TOTAL', gst_amount: 'GST 18%', total_with_gst: 'AMOUNT' })
      return { items, totals }
    },
    roll(sheets, raNo) {
      const cumm = findSheet(sheets, ['CUMM BOQ'], 'cumm')
      if (cumm) {
        const grid = new Grid(cumm)
        lodhaStageRows(grid, ({ r }) => {
          const previous = numberOf(grid.get(r, 3))
          const current = numberOf(grid.get(r, 4))
          if (previous === null && current === null) return
          grid.put(r, 3, round((previous ?? 0) + (current ?? 0), 3))
          grid.put(r, 4, '')
        })
      }
      const challan = findSheet(sheets, ['Challan Summary'], 'challan')
      if (challan) new Grid(challan).put(3, 3, raNo)
      const invoice = findSheet(sheets, ['TAX INVOICE'], 'invoice')
      if (invoice) new Grid(invoice).put(7, 2, '')
    },
    applyPrevious(sheets, cumulative) {
      const cumm = findSheet(sheets, ['CUMM BOQ'], 'cumm')
      if (!cumm) return
      const grid = new Grid(cumm)
      lodhaStageRows(grid, ({ r, item, stage }) => {
        const qty = cumulative.get(key(item.item_no, stage)) ?? cumulative.get(key(item.description, stage))
        if (qty !== undefined) grid.put(r, 3, qty)
      })
    },
    setRaNo(sheets, raNo) {
      const challan = findSheet(sheets, ['Challan Summary'], 'challan')
      if (challan) new Grid(challan).put(3, 3, raNo)
    },
  },

  // ---------- Hiranandani: ABST (E this bill, F previous, G total from SUMM) ----------
  hiranandani: {
    itemRows(grid, visit) {
      for (const r of grid.rows) {
        if (r < 5) continue
        const srNo = numberOf(grid.get(r, 0))
        const description = textOf(grid.get(r, 2))
        if (srNo === null || !description || numberOf(grid.get(r, 8)) === null) continue
        visit(r, { item_no: textOf(grid.get(r, 1)) || String(srNo), description, wo_qty: numberOf(grid.get(r, 3)), unit: textOf(grid.get(r, 7)), rate: numberOf(grid.get(r, 8)) ?? 0 })
      }
    },
    extract(sheets) {
      const sheet = findSheet(sheets, ['ABST'], 'abst')
      if (!sheet) return null
      const grid = new Grid(sheet)
      const items = []
      this.itemRows(grid, (r, item) => {
        const previous = numberOf(grid.get(r, 5)) ?? 0
        const total = numberOf(grid.get(r, 6))
        const current = numberOf(grid.get(r, 4)) ?? (total !== null ? total - previous : 0)
        items.push({ ...item, stage: 'full', share_pct: 100, previous_qty: previous, current_qty: round(current, 3) })
      })
      const totals = findTotals(grid, 8, 9, { this_bill_amount: 'NET TOT', gst_amount: 'GST 18%', total_with_gst: 'GRD TOT' })
      return { items, totals }
    },
    roll(sheets, raNo) {
      const abst = findSheet(sheets, ['ABST'], 'abst')
      if (abst) {
        const grid = new Grid(abst)
        this.itemRows(grid, (r) => {
          const total = numberOf(grid.get(r, 6))
          const previous = numberOf(grid.get(r, 5)) ?? 0
          grid.put(r, 5, round(total ?? previous + (numberOf(grid.get(r, 4)) ?? 0), 3))
        })
      }
      this.setRaNo(sheets, raNo)
    },
    applyPrevious(sheets, cumulative) {
      const abst = findSheet(sheets, ['ABST'], 'abst')
      if (!abst) return
      const grid = new Grid(abst)
      this.itemRows(grid, (r, item) => {
        const qty = cumulative.get(key(item.item_no, 'full')) ?? cumulative.get(key(item.description, 'full'))
        if (qty !== undefined) grid.put(r, 5, qty)
      })
    },
    setRaNo(sheets, raNo) {
      const abst = findSheet(sheets, ['ABST'], 'abst')
      if (abst) new Grid(abst).put(1, 9, `R.A. Bill No :- ${raNo}`)
      const invoice = findSheet(sheets, ['INV'], 'inv')
      if (invoice) new Grid(invoice).put(22, 3, raNo)
    },
  },
}

export function hasWorkbookTools(builderId) {
  return Boolean(FORMATS[builderId])
}

// Looks up a BOQ row id by item no (when unique) or description.
export function buildBoqIndex(boqItems) {
  const byItemNo = new Map()
  const byDescription = new Map()
  for (const item of Array.isArray(boqItems) ? boqItems : []) {
    const id = item?.boq_id ?? item?.id
    if (id == null) continue
    const itemNo = key(item?.item_no ?? item?.itemNo)
    const description = key(item?.description || item?.item_name || item?.name)
    if (itemNo) byItemNo.set(itemNo, byItemNo.has(itemNo) ? null : id)
    if (description) byDescription.set(description, byDescription.has(description) ? null : id)
  }
  return (itemNo, description) => byItemNo.get(key(itemNo)) ?? byDescription.get(key(description)) ?? null
}

// Billed quantities and totals for the API, or {} for formats the app does not know.
export function extractBillData(builderId, sheets, findBoqId = () => null) {
  const data = FORMATS[builderId]?.extract(prepare(sheets))
  if (!data) return {}
  const payload = {
    items: data.items.map((item, index) => ({ ...item, boq_id: findBoqId(item.item_no, item.description), sort_order: index })),
  }
  for (const [name, value] of Object.entries(data.totals)) {
    if (value !== null && value !== undefined) payload[name] = round(value, 2)
  }
  return payload
}

// The previous bill's workbook moved on to RA `raNo`; unknown formats are copied as they are.
export function rollBillForward(builderId, sheets, raNo) {
  const next = prepare(sheets)
  FORMATS[builderId]?.roll(next, raNo)
  return next
}

export function applyPreviousQuantities(builderId, sheets, cumulativeItems, raNo) {
  const next = prepare(sheets)
  const format = FORMATS[builderId]
  if (!format) return next
  const cumulative = new Map()
  for (const item of cumulativeItems || []) {
    const qty = round(item.cumulative_qty ?? 0, 3)
    if (item.item_no) cumulative.set(key(item.item_no, item.stage), qty)
    if (item.description) cumulative.set(key(item.description, item.stage), qty)
  }
  format.applyPrevious(next, cumulative)
  if (raNo) format.setRaNo(next, raNo)
  return next
}

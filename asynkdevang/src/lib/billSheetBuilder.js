// Shared pieces for the builder-specific bill workbooks (Hiranandani, Lodha, ...): company details,
// a small builder for Fortune Sheet sheets, and BOQ normalisation.

export const COMPANY = {
  name: 'Madhuram Enterprises',
  address: '401, SUJATA BLDG, RAM NAGAR, OPP PARWANA BLDG, BORIVALI WEST. MUMBAI - 400092',
  contact: 'Cell no. +919819408257, Email Id manish.plumbing@gmail.com',
  website: 'Website: www.madhuramrealtors.com',
  gstin: '27AESPN7117D1ZA',
  pan: 'AESPN7117D',
  pf: 'KDMAL1528370000',
  esic: '35000379650001009',
  ptr: '27501078216P',
  mlwf: 'MUMUMM000664',
}

// The sheet engine reads a blank cell as text in arithmetic (#VALUE!), while SUM() counts it as 0,
// so every single-cell reference in arithmetic is wrapped in SUM().
export const AMOUNT_FORMAT = '#,##0.00'
export const HEADER_BG = '#f2f2f2'
export const INPUT_BG = '#fff2cc'

export function columnName(index) {
  let name = ''
  let n = index + 1
  while (n > 0) {
    const rem = (n - 1) % 26
    name = String.fromCharCode(65 + rem) + name
    n = Math.floor((n - 1) / 26)
  }
  return name
}

export class SheetBuilder {
  constructor(id, name, order) {
    this.sheet = { id, name, order, status: order === 0 ? 1 : 0, config: { merge: {}, borderInfo: [], columnlen: {}, rowlen: {} } }
    this.cells = new Map()
    this.maxRow = 0
  }

  set(r, c, value, style = {}) {
    const cell = typeof value === 'string' && value.startsWith('=')
      ? { f: value, ct: { fa: style.format || 'General', t: 'n' } }
      : { v: value, m: value === '' || value == null ? '' : String(style.display ?? value), ct: { fa: style.format || 'General', t: typeof value === 'number' ? 'n' : 'g' } }
    if (style.bold) cell.bl = 1
    if (style.size) cell.fs = style.size
    if (style.align === 'center') cell.ht = 0
    if (style.align === 'left') cell.ht = 1
    if (style.align === 'right') cell.ht = 2
    if (style.valign === 'top') cell.vt = 1
    cell.vt = cell.vt ?? 0
    if (style.wrap) cell.tb = '2'
    if (style.bg) cell.bg = style.bg
    this.cells.set(`${r}_${c}`, { ...(this.cells.get(`${r}_${c}`) || {}), ...cell })
    this.maxRow = Math.max(this.maxRow, r)
    return this
  }

  merge(r1, c1, r2, c2) {
    const rs = r2 - r1 + 1
    const cs = c2 - c1 + 1
    this.sheet.config.merge[`${r1}_${c1}`] = { r: r1, c: c1, rs, cs }
    for (let r = r1; r <= r2; r += 1) {
      for (let c = c1; c <= c2; c += 1) {
        const key = `${r}_${c}`
        const existing = this.cells.get(key) || {}
        this.cells.set(key, { ...existing, mc: r === r1 && c === c1 ? { r: r1, c: c1, rs, cs } : { r: r1, c: c1 } })
      }
    }
    return this
  }

  border(r1, c1, r2, c2) {
    this.sheet.config.borderInfo.push({
      rangeType: 'range',
      borderType: 'border-all',
      style: 1,
      color: '#000000',
      range: [{ row: [r1, r2], column: [c1, c2] }],
    })
    return this
  }

  height(r, value) {
    this.sheet.config.rowlen[r] = value
    return this
  }

  hideRow(r) {
    this.sheet.config.rowhidden = { ...(this.sheet.config.rowhidden || {}), [r]: 0 }
    return this
  }

  widths(list) {
    list.forEach((width, index) => {
      this.sheet.config.columnlen[index] = width
    })
    return this
  }

  build(columnCount) {
    return {
      ...this.sheet,
      row: this.maxRow + 30,
      column: Math.max(columnCount, 26),
      celldata: [...this.cells.entries()].map(([key, v]) => {
        const [r, c] = key.split('_').map(Number)
        return { r, c, v }
      }),
    }
  }
}

export function text(value) {
  return value == null ? '' : String(value).trim()
}

export function toNumberOrBlank(value) {
  if (value === '' || value == null) return ''
  const number = Number(String(value).replace(/,/g, ''))
  return Number.isFinite(number) ? number : ''
}

export function normalizeBoqItems(boqItems) {
  return (Array.isArray(boqItems) ? boqItems : [])
    .map((item) => ({
      itemNo: text(item?.item_no ?? item?.itemNo ?? item?.sap_no),
      description: text(item?.description || item?.item_name || item?.name),
      section: text(item?.category || item?.section),
      unit: text(item?.unit || item?.uom),
      quantity: toNumberOrBlank(item?.quantity ?? item?.qty),
      rate: toNumberOrBlank(item?.rate ?? item?.unit_price),
    }))
    .filter((item) => item.description)
}

export function groupBySection(items) {
  const groups = []
  for (const item of items) {
    const last = groups[groups.length - 1]
    if (last && last.section === item.section) last.items.push(item)
    else groups.push({ section: item.section, items: [item] })
  }
  return groups
}

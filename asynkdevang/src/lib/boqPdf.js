const PDFJS_VERSION = '3.11.174'

let pdfJsPromise

function loadPdfJs() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('PDF parsing is only available in the browser.'))
  }

  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib)
  if (pdfJsPromise) return pdfJsPromise

  pdfJsPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-pdfjs="true"]')
    if (existing) {
      existing.addEventListener('load', () => resolve(window.pdfjsLib), { once: true })
      existing.addEventListener('error', () => reject(new Error('Unable to load PDF parser.')), { once: true })
      return
    }

    const script = document.createElement('script')
    script.src = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.min.js`
    script.async = true
    script.dataset.pdfjs = 'true'
    script.onload = () => {
      if (!window.pdfjsLib) {
        reject(new Error('PDF parser did not initialize.'))
        return
      }

      window.pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${PDFJS_VERSION}/pdf.worker.min.js`
      resolve(window.pdfjsLib)
    }
    script.onerror = () => reject(new Error('Unable to load PDF parser.'))
    document.head.appendChild(script)
  })

  return pdfJsPromise
}

async function getPdfFromFile(file) {
  const pdfjsLib = await loadPdfJs()
  const bytes = await file.arrayBuffer()
  return pdfjsLib.getDocument({ data: bytes }).promise
}

async function extractRawText(pdf) {
  let fullText = ''
  for (let p = 1; p <= pdf.numPages; p += 1) {
    const page = await pdf.getPage(p)
    const content = await page.getTextContent()
    const items = content.items.slice().sort((a, b) => {
      const ay = Math.round(a.transform[5] / 2) * 2
      const by = Math.round(b.transform[5] / 2) * 2
      if (ay !== by) return by - ay
      return a.transform[4] - b.transform[4]
    })

    let lastY = null
    for (const item of items) {
      const y = Math.round(item.transform[5] / 2) * 2
      if (lastY !== null && Math.abs(y - lastY) > 3) fullText += '\n'
      fullText += `${item.str} `
      lastY = y
    }
    fullText += '\n'
  }
  return fullText
}

function normalizeHiranandaniItemNo(value) {
  const normalized = normalizeSpaces(value)
  if (!normalized) return ''
  const match = normalized.match(/^\(?\s*(\d+)\s*\)?/)
  return match ? `(${match[1]})` : normalized
}

function buildHiranandaniItemFromRow(row, currentSection) {
  const itemNo = normalizeHiranandaniItemNo(row?.itemNo)
  const descriptionParts = [row?.description]
  if (row?.descriptionLines?.length > 1) {
    descriptionParts.push(...row.descriptionLines.slice(1))
  }

  let description = normalizeSpaces(descriptionParts.join(' '))
    .replace(/^(\(\d+\)|\d+\))\s*/i, '')
    .trim()

  let sacCode = ''
  const sacMatch = description.match(/\b(?:SAC|Sac)(?:\s*Code)?\s*[:\-]?\s*(\d[\d\s]{3,10})\b/)
  if (sacMatch) {
    sacCode = String(sacMatch[1] || '').replace(/\s+/g, '')
    description = description.replace(sacMatch[0], '').replace(/\s*-\s*/g, ' ').trim()
  }

  const qty = toNumber(row?.qty)
  const rate = toNumber(row?.rate)
  const amount = toNumber(row?.amount)
  const unit = normalizeSpaces(row?.unit)
  if (!itemNo || !description || !unit || !Number.isFinite(qty) || !Number.isFinite(rate) || !Number.isFinite(amount)) return null

  const qtyText = toDecimalString(row?.qty)
  const rateText = toFixedDecimalString(row?.rate, 2)
  const amountText = toFixedDecimalString(row?.amount, 2)
  const escapedUnit = unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const escapedQty = qtyText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const escapedRate = rateText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const escapedAmount = amountText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  description = description
    .replace(new RegExp(`\\s+${escapedQty}\\s+${escapedUnit}\\s+${escapedRate}\\s+${escapedAmount}\\s*$`, 'i'), '')
    .replace(new RegExp(`\\s+${escapedQty}\\s+${escapedUnit}\\s+${escapedRate}\\s*$`, 'i'), '')
    .replace(new RegExp(`\\s+${escapedQty}\\s+${escapedUnit}\\s*$`, 'i'), '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!description) return null

  return {
    item_no: itemNo,
    section: currentSection,
    hsn: '',
    sac_code: sacCode,
    description,
    unit,
    qty,
    rate,
    amount,
    qty_text: qtyText,
    rate_text: rateText,
    amount_text: amountText,
  }
}

async function extractHiranandaniRows(pdf) {
  const normalizeSectionName = (value) =>
    normalizeSpaces(value)
      .replace(/\b\d{1,3}(?:,\d{3})*(?:\.\d+)?\s*$/, '')
      .replace(/\b\d+\s*AU\s*$/i, '')
      .trim()

  const classifyColumn = (x, boundaries) => {
    let best = boundaries[0].name
    for (const boundary of boundaries) {
      if (x >= boundary.at) best = boundary.name
    }
    return best
  }

  const groupCellText = (cellItems) => {
    const lines = []
    const sorted = cellItems.slice().sort((a, b) => {
      const ay = a.transform[5]
      const by = b.transform[5]
      if (Math.abs(ay - by) > 1.2) return by - ay
      return a.transform[4] - b.transform[4]
    })

    for (const item of sorted) {
      const y = item.transform[5]
      let line = lines.find((entry) => Math.abs(entry.y - y) <= 1.2)
      if (!line) {
        line = { y, items: [] }
        lines.push(line)
      }
      line.items.push(item)
    }

    return lines
      .sort((a, b) => b.y - a.y)
      .map((line) =>
        line.items
          .sort((a, b) => a.transform[4] - b.transform[4])
          .map((item) => item.str)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
      )
      .filter(Boolean)
  }

  const buildVisualLines = (items) => {
    const rows = []
    for (const item of items) {
      const y = item.transform[5]
      let row = rows.find((entry) => Math.abs(entry.y - y) <= 1.5)
      if (!row) {
        row = { y, items: [] }
        rows.push(row)
      }
      row.items.push(item)
    }
    return rows.sort((a, b) => b.y - a.y)
  }

  const allRows = []

  for (let p = 1; p <= pdf.numPages; p += 1) {
    const page = await pdf.getPage(p)
    const content = await page.getTextContent()
    const items = content.items
      .filter((item) => item.str && item.str.trim() !== '')
      .slice()
      .sort((a, b) => {
        const ay = a.transform[5]
        const by = b.transform[5]
        if (Math.abs(ay - by) > 0.5) return by - ay
        return a.transform[4] - b.transform[4]
      })

    const findHeaderX = (re) => {
      const hit = items.find((item) => re.test(normalizeSpaces(item.str)))
      return hit ? hit.transform[4] : null
    }

    const srNoX = findHeaderX(/^Sr\s*No\.?$/i)
    const descX = findHeaderX(/^(Service\s+)?Description$/i)
    const qtyX = findHeaderX(/^(Order\s+Qty\.?|Qty\.?|Quantity)$/i)
    const unitX = findHeaderX(/^(UOM|Unit)$/i)
    const rateX = findHeaderX(/^(Unit\s*Price|Rate)$/i)
    const amountX = findHeaderX(/^(Value|Amount)$/i)

    if (srNoX == null || descX == null || unitX == null || qtyX == null || rateX == null || amountX == null) continue

    const boundaries = [
      { name: 'itemNo', at: -Infinity },
      { name: 'description', at: descX - 6 },
      { name: 'qty', at: qtyX - 6 },
      { name: 'unit', at: unitX - 6 },
      { name: 'rate', at: rateX - 6 },
      { name: 'amount', at: amountX - 6 },
    ]

    let pastHeader = false
    let current = null

    for (const visualLine of buildVisualLines(items)) {
      const cells = { itemNo: [], description: [], unit: [], qty: [], rate: [], amount: [] }
      for (const item of visualLine.items) {
        const col = classifyColumn(item.transform[4], boundaries)
        cells[col].push(item)
      }

      const itemNo = normalizeSpaces(groupCellText(cells.itemNo).join(' '))
      const descriptionLines = groupCellText(cells.description)
      const description = normalizeSpaces(descriptionLines.join(' '))
      const unit = normalizeSpaces(groupCellText(cells.unit).join(' '))
      const qty = normalizeSpaces(groupCellText(cells.qty).join(' '))
      const rate = normalizeSpaces(groupCellText(cells.rate).join(' '))
      const amount = normalizeSpaces(groupCellText(cells.amount).join(' '))
      const joined = normalizeSpaces([itemNo, description, unit, qty, rate, amount].filter(Boolean).join(' '))

      if (!pastHeader) {
        if (/Sr\s*No/i.test(itemNo) || /Description/i.test(description)) {
          pastHeader = true
        }
        continue
      }

      if (!joined || /^Building\s*:/i.test(joined) || /Corporate\s*Addr/i.test(joined) || /Page\s*No\.?\s*:/i.test(joined)) continue
      if (/\b(CGST|SGST|INR)\b/i.test(joined)) continue

      const isSection = !/^\(?\d+\)?$/.test(itemNo) && !qty && !unit && !rate && (description || amount)
      if (isSection) {
        if (current) {
          allRows.push(current)
          current = null
        }
        allRows.push({ kind: 'section', section: normalizeSectionName(description || joined), page: p })
        continue
      }

      const startsNewItem = /^\(?\d+\)?$/.test(itemNo) || /^\(\d+\)/.test(joined) || /^\d+\)/.test(joined)
      const hasSrNo = Boolean(itemNo && /^\(?\d+\)?$/.test(itemNo))

      if (startsNewItem) {
        if (current) allRows.push(current)
        current = {
          kind: 'item',
          page: p,
          itemNo: itemNo || joined.match(/^\(?\d+\)?/)?.[0] || '',
          description,
          descriptionLines,
          unit,
          qty,
          rate,
          amount,
        }
        continue
      }

      if (current && !hasSrNo) {
        const continuationText = normalizeSpaces(
          [
            description,
            ...descriptionLines,
          ]
            .filter(Boolean)
            .join(' ')
        )

        if (continuationText) {
          current.description = normalizeSpaces([current.description, continuationText].filter(Boolean).join(' '))
          current.descriptionLines = [...(current.descriptionLines || []), continuationText]
        }
      }
    }

    if (current) allRows.push(current)
  }

  return allRows
}

async function extractRustomjeeRowsByLine(pdf) {
  const classifyColumn = (x, boundaries) => {
    let best = boundaries[0].name
    for (const boundary of boundaries) {
      if (x >= boundary.at) best = boundary.name
    }
    return best
  }

  const allRows = []

  for (let p = 1; p <= pdf.numPages; p += 1) {
    const page = await pdf.getPage(p)
    const content = await page.getTextContent()
    const items = content.items
      .filter((item) => item.str && item.str.trim() !== '')
      .slice()
      .sort((a, b) => {
        const ay = a.transform[5]
        const by = b.transform[5]
        if (Math.abs(ay - by) > 0.5) return by - ay
        return a.transform[4] - b.transform[4]
      })

    const findHeaderX = (re) => {
      const hit = items.find((item) => re.test(item.str.trim()))
      return hit ? hit.transform[4] : null
    }

    const srNoX = findHeaderX(/^Sr\.?\s*No\.?$/i)
    const unitX = findHeaderX(/^Unit$/i)
    const qtyX = findHeaderX(/^Qty\.?$/i)
    const rateX = findHeaderX(/^Rate$/i)
    const amountX = findHeaderX(/^Amount$/i)

    if (srNoX == null || unitX == null || qtyX == null || rateX == null || amountX == null) continue

    const boundaries = [
      { name: 'srNo', at: -Infinity },
      { name: 'description', at: srNoX + 20 },
      { name: 'unit', at: unitX - 30 },
      { name: 'qty', at: qtyX - 15 },
      { name: 'rate', at: rateX - 15 },
      { name: 'amount', at: amountX - 15 },
    ]

    const rows = []
    let currentY = null
    let currentRow = null

    for (const item of items) {
      const y = item.transform[5]
      if (currentRow == null || Math.abs(y - currentY) > 1.2) {
        currentRow = { cells: { srNo: [], description: [], unit: [], qty: [], rate: [], amount: [] } }
        rows.push(currentRow)
        currentY = y
      }
      const col = classifyColumn(item.transform[4], boundaries)
      currentRow.cells[col].push(item.str)
    }

    let pastHeader = false
    let visualRow = 0

    for (const row of rows) {
      const srNoText = row.cells.srNo.join(' ').trim()
      const descText = row.cells.description.join(' ').trim()
      if (!pastHeader) {
        if (/^Sr\.?\s*No\.?$/i.test(srNoText) || /^Description$/i.test(descText)) pastHeader = true
        continue
      }

      visualRow += 1
      allRows.push({
        page: p,
        visualRow,
        srNo: srNoText,
        description: descText,
        unit: row.cells.unit.join(' ').trim(),
        qty: row.cells.qty.join(' ').trim(),
        rate: row.cells.rate.join(' ').trim(),
        amount: row.cells.amount.join(' ').trim(),
      })
    }
  }

  return allRows
}

async function extractRustomjeeRows(pdf) {
  const classifyColumn = (x, boundaries) => {
    let best = boundaries[0].name
    for (const boundary of boundaries) {
      if (x >= boundary.at) best = boundary.name
    }
    return best
  }

  const uniqueSortedY = (values) => {
    const sorted = values.filter(Number.isFinite).sort((a, b) => b - a)
    const output = []
    for (const y of sorted) {
      if (!output.some((existing) => Math.abs(existing - y) < 1.2)) output.push(y)
    }
    return output
  }

  const getTableHorizontalLines = async (page) => {
    const opList = await page.getOperatorList()
    const lines = []

    const valuesFrom = (value) => {
      if (!value) return []
      if (Array.isArray(value) || ArrayBuffer.isView(value)) return Array.from(value)
      if (typeof value === 'object') return Object.values(value)
      return []
    }

    const bboxFromArgs = (args) => {
      const direct = valuesFrom(args?.[2]).map(Number)
      if (direct.length >= 4 && direct.every(Number.isFinite)) return direct.slice(0, 4)

      for (const part of valuesFrom(args)) {
        const nums = valuesFrom(part).map(Number).filter(Number.isFinite)
        if (nums.length === 4) return nums
      }
      return null
    }

    for (let i = 0; i < opList.fnArray.length; i += 1) {
      const bbox = bboxFromArgs(opList.argsArray[i])
      if (!bbox || bbox.length < 4) continue
      const [x1, y1, x2, y2] = bbox
      const width = Math.abs(x2 - x1)
      const height = Math.abs(y2 - y1)
      if (width > 450 && height <= 2.5 && x1 < 60 && x2 > 520) {
        lines.push((y1 + y2) / 2)
      }
    }

    return uniqueSortedY(lines)
  }

  const groupCellText = (cellItems) => {
    const lines = []
    const sorted = cellItems.slice().sort((a, b) => {
      const ay = a.transform[5]
      const by = b.transform[5]
      if (Math.abs(ay - by) > 1.2) return by - ay
      return a.transform[4] - b.transform[4]
    })

    for (const item of sorted) {
      const y = item.transform[5]
      let line = lines.find((entry) => Math.abs(entry.y - y) <= 1.2)
      if (!line) {
        line = { y, items: [] }
        lines.push(line)
      }
      line.items.push(item)
    }

    return lines
      .sort((a, b) => b.y - a.y)
      .map((line) =>
        line.items
          .sort((a, b) => a.transform[4] - b.transform[4])
          .map((item) => item.str)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
      )
      .filter(Boolean)
      .join(' ')
      .trim()
  }

  const buildRowFromItems = (pageNo, rowNo, rowItems, boundaries) => {
    const cells = { srNo: [], description: [], unit: [], qty: [], rate: [], amount: [] }
    for (const item of rowItems) {
      const col = classifyColumn(item.transform[4], boundaries)
      cells[col].push(item)
    }

    return {
      page: pageNo,
      visualRow: rowNo,
      srNo: groupCellText(cells.srNo),
      description: groupCellText(cells.description),
      unit: groupCellText(cells.unit),
      qty: groupCellText(cells.qty),
      rate: groupCellText(cells.rate),
      amount: groupCellText(cells.amount),
    }
  }

  const mergeLineRows = (lineRows, pageNo) => {
    const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim()
    const hasMeasure = (row) => clean(row.unit) || clean(row.qty) || clean(row.rate) || clean(row.amount)
    const itemOpenerRe = /^(Supply|Supplying|Providing|SITC|Installation|Install|Making|ITC|Note)\b/i
    const isSectionLine = (row) => {
      const srNo = clean(row.srNo)
      const desc = clean(row.description)
      if (hasMeasure(row)) return false
      if (/^[A-Za-z]$/.test(srNo) && desc) return true
      return !srNo && desc.length <= 90 && desc === desc.toUpperCase() && /[A-Z]/.test(desc)
    }

    const appendDesc = (target, value) => {
      const text = clean(value)
      if (text) target.description = clean(`${target.description} ${text}`)
    }

    const merged = []
    let pending = []
    let current = null

    const finishCurrent = () => {
      if (!current) return
      merged.push(current)
      current = null
    }

    for (const row of lineRows) {
      const normalized = {
        page: pageNo,
        srNo: clean(row.srNo),
        description: clean(row.description),
        unit: clean(row.unit),
        qty: clean(row.qty),
        rate: clean(row.rate),
        amount: clean(row.amount),
      }

      if (!normalized.srNo && !normalized.description && !hasMeasure(normalized)) continue

      if (isSectionLine(normalized)) {
        finishCurrent()
        if (pending.length) {
          merged.push({ page: pageNo, srNo: '', description: clean(pending.join(' ')), unit: '', qty: '', rate: '', amount: '' })
          pending = []
        }
        merged.push(normalized)
        continue
      }

      const startsRow = normalized.srNo || hasMeasure(normalized)
      if (startsRow) {
        if (current) finishCurrent()
        current = normalized
        if (pending.length) {
          current.description = clean(`${pending.join(' ')} ${current.description}`)
          pending = []
        }
        continue
      }

      if (current && hasMeasure(current) && itemOpenerRe.test(normalized.description)) {
        finishCurrent()
        pending = [normalized.description]
        continue
      }

      if (current) appendDesc(current, normalized.description)
      else pending.push(normalized.description)
    }

    finishCurrent()
    if (pending.length) {
      merged.push({ page: pageNo, srNo: '', description: clean(pending.join(' ')), unit: '', qty: '', rate: '', amount: '' })
    }

    return merged.map((row, index) => ({ ...row, visualRow: index + 1 }))
  }

  const allRows = []

  for (let p = 1; p <= pdf.numPages; p += 1) {
    const page = await pdf.getPage(p)
    const content = await page.getTextContent()
    const items = content.items
      .filter((item) => item.str && item.str.trim() !== '')
      .slice()
      .sort((a, b) => {
        const ay = a.transform[5]
        const by = b.transform[5]
        if (Math.abs(ay - by) > 0.5) return by - ay
        return a.transform[4] - b.transform[4]
      })

    const findHeaderX = (re) => {
      const hit = items.find((item) => re.test(item.str.trim()))
      return hit ? hit.transform[4] : null
    }

    const srNoX = findHeaderX(/^Sr\.?\s*No\.?$/i)
    const unitX = findHeaderX(/^Unit$/i)
    const qtyX = findHeaderX(/^Qty\.?$/i)
    const rateX = findHeaderX(/^Rate$/i)
    const amountX = findHeaderX(/^Amount$/i)
    if (srNoX == null || unitX == null || qtyX == null || rateX == null || amountX == null) continue

    const boundaries = [
      { name: 'srNo', at: -Infinity },
      { name: 'description', at: srNoX + 20 },
      { name: 'unit', at: unitX - 30 },
      { name: 'qty', at: qtyX - 15 },
      { name: 'rate', at: rateX - 15 },
      { name: 'amount', at: amountX - 15 },
    ]

    const horizontalLines = await getTableHorizontalLines(page)
    const fallbackRows = async () => mergeLineRows(await extractRustomjeeRowsByLine({ numPages: 1, getPage: async () => page }), p)
    if (horizontalLines.length < 2) {
      allRows.push(...(await fallbackRows()))
      continue
    }

    const intervals = []
    for (let i = 0; i < horizontalLines.length - 1; i += 1) {
      intervals.push({ top: horizontalLines[i], bottom: horizontalLines[i + 1], items: [] })
    }

    for (const item of items) {
      const y = item.transform[5]
      const interval = intervals.find((row) => y < row.top - 0.2 && y >= row.bottom - 1.5)
      if (interval) interval.items.push(item)
    }

    let pastHeader = false
    let visualRow = 0
    const pageRows = []
    for (const interval of intervals) {
      if (interval.items.length === 0) continue
      const candidate = buildRowFromItems(p, visualRow + 1, interval.items, boundaries)
      if (!pastHeader) {
        if (/^Sr\.?\s*No\.?$/i.test(candidate.srNo) || /^Description$/i.test(candidate.description)) {
          pastHeader = true
        }
        continue
      }
      if (!candidate.srNo && !candidate.description && !candidate.unit && !candidate.qty && !candidate.rate && !candidate.amount) continue
      visualRow += 1
      candidate.visualRow = visualRow
      pageRows.push(candidate)
    }

    const badGridMerge = pageRows.some((row) => /Note\s*:/i.test(row.description) && row.srNo)
    allRows.push(...(badGridMerge ? await fallbackRows() : pageRows))
  }

  return allRows
}

function normalizeNumber(value) {
  const cleaned = String(value || '')
    .replace(/₹/g, '')
    .replace(/,/g, '')
    .trim()

  const parsed = Number(cleaned)
  return Number.isFinite(parsed) ? parsed : 0
}

const normalizeSpaces = (value) => String(value || '').replace(/\s+/g, ' ').trim()

const toDecimalString = (value) => {
  if (value == null) return ''
  const cleaned = String(value).trim()
  const match = cleaned.match(/-?\d[\d,]*(?:\.\d+)?/)
  if (!match) return ''
  return match[0].replace(/,/g, '')
}

const toFixedDecimalString = (value, places = 2) => {
  const normalized = toDecimalString(value)
  if (!normalized) return ''
  const sign = normalized.startsWith('-') ? '-' : ''
  const absolute = sign ? normalized.slice(1) : normalized
  const [whole = '0', fraction = ''] = absolute.split('.')
  if (places <= 0) return sign + (whole.replace(/^0+(?=\d)/, '') || '0')
  const padded = (fraction + '0'.repeat(places)).slice(0, places)
  const intPart = whole.replace(/^0+(?=\d)/, '') || '0'
  return `${sign}${intPart}.${padded}`
}

const toNumber = (value) => {
  if (value == null) return NaN
  const cleaned = String(value).replace(/,/g, '').trim()
  const match = cleaned.match(/-?\d+(?:\.\d+)?/)
  if (!match) return NaN
  const parsed = Number.parseFloat(match[0])
  return Number.isFinite(parsed) ? parsed : NaN
}

const isLikelyFooterOrHeader = (line) => {
  const text = normalizeSpaces(line).toUpperCase()
  if (!text) return true
  if (text.includes('SR.NO') && text.includes('ITEM') && text.includes('DESCRIPTION')) return true
  if (text.includes('HSN') && text.includes('SAC') && text.includes('UNIT')) return true
  if (text.includes('COMPANY') && text.includes('CONTRACTOR')) return true
  if (text.includes('TOTAL OF AMOUNT')) return true
  if (text.includes('CONTRACT AMOUNT')) return true
  if (text === 'PAGE' || text.startsWith('PAGE ')) return true
  if (/\(SIGN\s*[&]\s*STAMP\)/.test(text)) return true
  if (/WORK ORDER\s*:\s*\d+/.test(text)) return true
  if (/VERSION NO\s*:\s*\d+/.test(text)) return true
  if (/^NO\.\s*CODE/.test(text)) return true
  return false
}

const splitLines = (rawText) =>
  String(rawText || '')
    .split(/\r?\n/)
    .map((line) => normalizeSpaces(line))
    .filter(Boolean)

const findAllMatches = (str, regex) => {
  const matches = []
  let match
  const clone = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : `${regex.flags}g`)
  while ((match = clone.exec(str)) !== null) matches.push(match)
  return matches
}

function normalizeLodhaItemLines(rawText) {
  const rawLines = splitLines(rawText)
  const itemNoTokenRe = /(?:\d+\.\d+\.\d+|\d+\.\d+|\d+)/
  const hierarchicalItemNoRe = /(?:\d+\.\d+\.\d+|\d+\.\d+)/
  const hierarchicalItemStartRe = new RegExp(`^${hierarchicalItemNoRe.source}\\b`)
  const partialHierarchicalStartRe = /^((?:\d+\.\d+\.)\d)\b(.*)$/
  const itemStartRe = new RegExp(`^${itemNoTokenRe.source}\\b`)
  const trailingItemRe = new RegExp(`^(.*\\S)\\s+(${hierarchicalItemNoRe.source})\\s*$`)
  const embeddedItemRe = new RegExp(`^(.*?)\\s+(${hierarchicalItemNoRe.source})\\s+(.*\\S)$`)
  const hsnRe = /\b\d{6}\b/
  const tailRe = /\b[A-Za-z]{1,10}\s+-?\d[\d,]*\.?\d*\s+-?\d[\d,]*\.?\d*\s+-?\d[\d,]*\.?\d*\s*$/
  const normalized = []
  const repairedLines = []

  for (let i = 0; i < rawLines.length; i += 1) {
    const line = rawLines[i]
    if (!line) continue
    const next = rawLines[i + 1] || ''
    const partialMatch = line.match(partialHierarchicalStartRe)
    const nextDigitMatch = next.match(/^(\d)\s*(.*)$/)

    if (partialMatch && nextDigitMatch && !hierarchicalItemStartRe.test(next)) {
      const [, partialItemNo, restOfLine] = partialMatch
      const [, trailingDigit, nextRemainder] = nextDigitMatch
      repairedLines.push(`${partialItemNo}${trailingDigit}${restOfLine}`.trim())
      if (nextRemainder) repairedLines.push(nextRemainder.trim())
      i += 1
      continue
    }

    repairedLines.push(line)
  }

  for (const line of repairedLines) {
    if (!line) continue

    const trailingMatch = line.match(trailingItemRe)
    if (trailingMatch && !itemStartRe.test(line) && hsnRe.test(trailingMatch[1]) && tailRe.test(trailingMatch[1])) {
      normalized.push(`${trailingMatch[2]} ${trailingMatch[1]}`)
      continue
    }

    const embeddedMatch = line.match(embeddedItemRe)
    if (embeddedMatch && !itemStartRe.test(line)) {
      const [, before, itemNo, after] = embeddedMatch
      const nextLine = `${itemNo} ${after}`.trim()
      if (hsnRe.test(nextLine) && tailRe.test(nextLine)) {
        normalized.push(before.trim())
        normalized.push(nextLine)
        continue
      }
    }

    normalized.push(line)
  }

  return normalized
}

function parseLodhaBoqInternal(rawText) {
  const lines = normalizeLodhaItemLines(rawText).filter((line) => !isLikelyFooterOrHeader(line))
  const sections = []
  const items = []
  const itemStartAt = []
  let currentSection = ''

  const sectionRe = /^\d+\.\d+\s+[A-Z]/
  const itemNoRe = /^(?:\d+\.\d+\.\d+|\d+\.\d+|\d+)\b/
  const hsnRe = /\b(\d{6})\b/
  const tailRe = /\b([A-Za-z]{1,10})\s+(-?\d[\d,]*\.?\d*)\s+(-?\d[\d,]*\.?\d*)\s+(-?\d[\d,]*\.?\d*)\s*$/

  const pushSection = (name) => {
    const normalized = normalizeSpaces(name)
    if (!normalized || (sections.length && sections[sections.length - 1] === normalized)) return
    sections.push(normalized)
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]

    if (sectionRe.test(line)) {
      currentSection = normalizeSpaces(line.replace(/^\d+\.\d+\s+/, ''))
      pushSection(currentSection)
      continue
    }

    if (!itemNoRe.test(line)) continue

    const itemNo = normalizeSpaces((line.match(itemNoRe) || [''])[0])
    const startLineIdx = i
    let buffer = line.slice(itemNo.length).trim()

    let consumed = 0
    let hsnMatch = buffer.match(hsnRe)
    let tailOk = tailRe.test(buffer)

    while ((!hsnMatch || !tailOk) && i + 1 < lines.length && consumed < 40) {
      const next = lines[i + 1]
      if (sectionRe.test(next)) break
      if (itemNoRe.test(next) && (next.match(itemNoRe) || [''])[0] !== itemNo) break
      if (isLikelyFooterOrHeader(next)) {
        i += 1
        consumed += 1
        continue
      }
      buffer = `${buffer} ${next}`.trim()
      i += 1
      consumed += 1
      hsnMatch = buffer.match(hsnRe)
      tailOk = tailRe.test(buffer)
    }

    if (!hsnMatch) continue
    const hsn = hsnMatch[1]
    const tailMatch = buffer.match(tailRe)
    if (!tailMatch) continue

    const [, unit, qtyRaw, rateRaw, amountRaw] = tailMatch
    const qty = toNumber(qtyRaw)
    const rate = toNumber(rateRaw)
    const amount = toNumber(amountRaw)
    const qtyText = toDecimalString(qtyRaw)
    const rateText = toFixedDecimalString(rateRaw, 2)
    const amountText = toFixedDecimalString(amountRaw, 2)

    const beforeTail = buffer.slice(0, tailMatch.index).trim()
    const hsnIndex = beforeTail.indexOf(hsn)
    const description = normalizeSpaces(hsnIndex >= 0 ? beforeTail.slice(0, hsnIndex) : beforeTail.replace(hsnRe, ''))
    if (!description) continue

    itemStartAt.push(startLineIdx)
    items.push({
      item_no: itemNo,
      section: currentSection,
      description,
      hsn,
      sac_code: '',
      unit: normalizeSpaces(unit),
      qty: Number.isFinite(qty) ? qty : 0,
      rate: Number.isFinite(rate) ? rate : 0,
      amount: Number.isFinite(amount) ? amount : 0,
      qty_text: qtyText,
      rate_text: rateText,
      amount_text: amountText,
    })
  }

  for (let li = 0; li < lines.length; li += 1) {
    const line = lines[li]
    if (!line || isLikelyFooterOrHeader(line) || sectionRe.test(line) || /^\d+\.\d+/.test(line) || hsnRe.test(line) || tailRe.test(line)) continue

    let nextIndex = -1
    for (let k = 0; k < itemStartAt.length; k += 1) {
      if (itemStartAt[k] > li) {
        nextIndex = k
        break
      }
    }

    const target = nextIndex > 0 ? nextIndex - 1 : nextIndex === -1 && items.length > 0 ? items.length - 1 : -1
    if (target >= 0) items[target].description = normalizeSpaces(`${items[target].description} ${line}`)
  }

  return { items, sections, name: 'Lodha', projectName: '' }
}

function parseHiranandaniBoqInternal(rawText) {
  const lines = splitLines(rawText)
  const sections = []
  const items = []
  let currentSection = ''

  const sectionRe = /^\d+\s+[A-Za-z].+/
  const itemStartRe = /^(?:\(\s*\d+\s*\)|\d+\))/
  const lumpSumAuRe = /^\d+\s+AU\s+[\d,]+(\.\d+)?\b/i
  // Noise that can appear *between* an item's numeric tail and a wrapped
  // description fragment (tax lines, page footers, running headers) — this
  // must be skipped over, never appended and never treated as a stop signal.
  const skipNoiseRe = /\b(CGST|SGST|INR)\b|Sr\s*No\.?\s*Service\s*Description|^Building\s*:|Corporate\s*Addr|Page\s*No\.?\s*:|^Mumbai-|Tel\s*No\.?|FAX\s*:/i

  const pushSection = (name) => {
    const normalized = normalizeSpaces(name)
    if (!normalized || (sections.length && sections[sections.length - 1] === normalized)) return
    sections.push(normalized)
  }

  // Section header lines carry their own qty/UOM/amount tail on the same
  // line (e.g. "Plumbing- Cold & hot water supply - C wi 1 AU 11,456,384.75").
  // Strip that trailing tail so only the section name remains — otherwise the
  // qty/unit/amount ends up glued onto the section name shown in the app.
  const stripSectionTail = (text) =>
    normalizeSpaces(text)
      .replace(/\s+[\d,]+(?:\.\d+)?\s+[A-Za-z]+\s+[\d,]+\.\d{2}\s*$/, '')
      .trim()

  const normalizeItemText = (value) =>
    normalizeSpaces(value)
      .replace(/\(\s*(\d+)\s*\)/g, '($1)')
      .replace(/^(\d+)\)/, '($1)')
      .replace(/\bSAC\b/g, 'Sac')
      .replace(/\bS\.?A\.?C\.?\b/gi, 'Sac')

  const extractItem = (joinedRaw, itemNo) => {
    const joined = normalizeItemText(joinedRaw)
    const sacMatch = joined.match(/Sac(?:\s*Code)?\s*[:\-]?\s*(\d[\d\s]{5,10})\b/i)
    let sacCode = sacMatch ? String(sacMatch[1] || '').replace(/\s+/g, '') : ''
    const afterSac = sacMatch ? joined.slice(sacMatch.index + sacMatch[0].length) : joined.replace(/^\(\d+\)\s*/i, '')

    const tokenMatches = findAllMatches(afterSac, /\S+/g)
    if (tokenMatches.length < 4) return null
    const tokens = tokenMatches.map((match) => match[0])

    // A token counts as a genuine "unit" (UOM) only if it is NOT itself a
    // plain number. Using toNumber()'s finiteness alone is NOT safe here:
    // units like "M3" or "M2" contain a digit, and toNumber("M3") happily
    // returns 3 (it searches for a number substring instead of requiring a
    // full match), which used to make the tail-scan misidentify the UOM as
    // part of the numeric columns and shift qty/unit/rate/amount by one
    // column for every M3-denominated row (e.g. excavation / PCC concrete).
    const isPureNumber = (token) => /^-?\d[\d,]*(?:\.\d+)?$/.test(String(token || '').trim())

    let tailIndex = -1
    let tailMode = 'QTY_UOM_RATE_VALUE'
    for (let t = tokens.length - 1; t >= 3; t -= 1) {
      const value = toNumber(tokens[t])
      const unitPrice = toNumber(tokens[t - 1])
      if (!Number.isFinite(value) || !Number.isFinite(unitPrice)) continue
      if (!isPureNumber(tokens[t]) || !isPureNumber(tokens[t - 1])) continue

      const uomA = normalizeSpaces(tokens[t - 2])
      const orderQtyA = toNumber(tokens[t - 3])
      if (Number.isFinite(orderQtyA) && isPureNumber(tokens[t - 3]) && uomA && !isPureNumber(uomA)) {
        tailIndex = t - 3
        tailMode = 'QTY_UOM_RATE_VALUE'
        break
      }

      const uomB = normalizeSpaces(tokens[t - 3])
      const orderQtyB = toNumber(tokens[t - 2])
      if (Number.isFinite(orderQtyB) && isPureNumber(tokens[t - 2]) && uomB && !isPureNumber(uomB)) {
        tailIndex = t - 3
        tailMode = 'UOM_QTY_RATE_VALUE'
        break
      }
    }

    if (tailIndex < 0) return null

    const qty = tailMode === 'QTY_UOM_RATE_VALUE' ? toNumber(tokens[tailIndex]) : toNumber(tokens[tailIndex + 1])
    const unit = tailMode === 'QTY_UOM_RATE_VALUE' ? normalizeSpaces(tokens[tailIndex + 1]) : normalizeSpaces(tokens[tailIndex])
    const rate = toNumber(tokens[tailIndex + 2])
    const amount = toNumber(tokens[tailIndex + 3])
    const qtyText = tailMode === 'QTY_UOM_RATE_VALUE' ? toDecimalString(tokens[tailIndex]) : toDecimalString(tokens[tailIndex + 1])
    const rateText = toFixedDecimalString(tokens[tailIndex + 2], 2)
    const amountText = toFixedDecimalString(tokens[tailIndex + 3], 2)
    if (!Number.isFinite(amount) || !Number.isFinite(rate) || !Number.isFinite(qty) || !unit) return null

    let descTokens = tokens.slice(0, tailIndex)
    if (!sacCode) {
      for (let j = descTokens.length - 1; j >= 0; j -= 1) {
        const token = String(descTokens[j] || '')
        const match = token.match(/^(\d[\d\s]{3,10})$/)
        if (!match) continue
        const candidate = String(match[1]).replace(/\s+/g, '')
        if (candidate.length >= 4 && candidate.length <= 10) {
          sacCode = candidate
          descTokens = descTokens.slice(0, j).concat(descTokens.slice(j + 1))
          break
        }
      }
    }

    const description = normalizeSpaces(descTokens.join(' '))
      .replace(/\(\d+\)\s*/i, '')
      .replace(/(?:SAC|Sac)\s*:\s*\d{6}\s*-\s*/i, '')
      .replace(/^-\s*/, '')
      .trim()
    if (!description) return null

    return {
      item_no: itemNo,
      section: currentSection,
      hsn: '',
      sac_code: sacCode,
      description,
      unit,
      qty,
      rate,
      amount,
      qty_text: qtyText,
      rate_text: rateText,
      amount_text: amountText,
    }
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = normalizeItemText(lines[i])
    if (!line) continue
    // The item table ends at the "Gross Price" summary row; everything after
    // that is commercial terms / annexure text and must never be mistaken
    // for section headers (they also start with a leading number, e.g.
    // "1 Payment Terms : Due within 45 days").
    if (/^Gross\s*Price\b/i.test(line) || /TERMS\s*(&|AND)\s*CONDITIONS/i.test(line)) break
    if (/Sr\s*No\.?\s*Service\s*Description/i.test(line) || /^Building\s*:/i.test(line) || /Corporate\s*Addr/i.test(line) || /Page\s*No\.?\s*:/i.test(line) || /^Mumbai-/i.test(line)) continue

    if (sectionRe.test(line) && !itemStartRe.test(line) && !lumpSumAuRe.test(line)) {
      currentSection = stripSectionTail(line.replace(/^\d+\s+/, ''))
      pushSection(currentSection)
      continue
    }

    if (lumpSumAuRe.test(line) || (!itemStartRe.test(line) && !/\bSac\s*:\s*\d[\d\s]{5,10}\b/i.test(line))) continue

    // Item-start line: in this document format the qty/UOM/rate/amount tail
    // is ALWAYS present on this same physical line (Word only wraps the
    // description text, and the wrapped fragment is placed on a line *after*
    // this one, never before it). Parse the tail from this line alone — do
    // NOT merge forward text into it first, or the numeric tail gets misread
    // (this was the root cause of qty/rate/amount getting shuffled by a
    // column for any item whose description wrapped to a second line).
    const itemNoMatch = line.match(/^\(\d+\)/) || line.match(/^\d+\)/) || line.match(/^\d+\b/)
    const itemNo = itemNoMatch ? (itemNoMatch[0].startsWith('(') ? itemNoMatch[0] : `(${itemNoMatch[0].replace(')', '')})`) : ''
    const parsed = extractItem(line, itemNo)
    if (!parsed) continue

    // Now look ahead for a wrapped description fragment that landed on its
    // own line, skipping any tax/footer noise in between, and append it to
    // the description we already parsed (never re-parse the tail with it).
    let consumed = 0
    while (i + 1 < lines.length && consumed < 20) {
      const next = normalizeItemText(lines[i + 1])
      if (!next) {
        i += 1
        consumed += 1
        continue
      }
      if (itemStartRe.test(next)) break
      if (sectionRe.test(next) && !/^Building\s*:/i.test(next)) break
      if (/^Gross\s*Price\b/i.test(next) || /TERMS\s*(&|AND)\s*CONDITIONS/i.test(next)) break
      if (skipNoiseRe.test(next) || lumpSumAuRe.test(next)) {
        i += 1
        consumed += 1
        continue
      }
      parsed.description = normalizeSpaces(`${parsed.description} ${next}`)
      i += 1
      consumed += 1
    }

    items.push(parsed)
  }

  return { items, sections, name: 'Hiranandani', projectName: '' }
}

function parseOakwoodBoqInternal(rawText) {
  const items = []
  let projectName = ''
  let category = ''
  let buffer = []

  if (!rawText || typeof rawText !== 'string') return { items, projectName, sections: [], name: 'Oakwood' }

  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  const skip = (line) => {
    if (!line) return true
    if (/^OAKWOOD\s+BUILDING|^Item\s*$|^Nos\.\s*Description|^Page\s+No\.|^--\s+\d+\s+of\s+\d+|^SCHEDULE\s+OF\s+QUANTITIES/i.test(line)) return true
    if (/^Note:\s*$|^[ivxIVX]+\.\s|^[A-Z]\)\s/.test(line)) return true
    if (/^TOTAL\s*:\s*["']?[A-G]["']?\s*CARRIED\s+TO\s+SUMMARY/i.test(line)) return true
    if (/^Description\s+Unit\s+(Qty|Total|Tower)/i.test(line)) return true
    return false
  }

  const sectionMatch = (line) => /^([A-G])\.\s+(.+)$/.exec(line)
  const unitQtyOnly = (line) =>
    /^(Nos|RM|Cum|Sft|Job|Mtr|Sqm|Kg|Kgs|Set|Pair|M|MM|Meter|Meters|Litre|Ltr|Ltrs|Ft|Feet|Pcs|Each|mm|cm|in|inch|m2|sqm|sqft|sft|Lot|Bag)\.?\s*([\d,]+\.?\d*)\s*$/i.exec(line)
  const sameLine = (line) => {
    const match = line.match(/^([A-Za-z0-9][A-Za-z0-9.-]*)\s+(.+?)\s+(Nos|RM|Cum|Sft|Job|Mtr|Sqm|Kg|Kgs|Set|Pair|M|MM|Meter|Meters|Litre|Ltr|Ltrs|Ft|Feet|Pcs|Each|mm|cm|in|inch|m2|sqm|sqft|sft|Lot|Bag)\.?\s*([\d,]+\.?\d*)(?:\s+([\d,]+\.?\d*))?(?:\s+([\d,]+\.?\d*))?\s*$/i)
    if (!match) return null
    const [, itemNo, description, unit, qty, rate, amount] = match
    return {
      item_no: itemNo.trim(),
      description: description.trim(),
      unit: unit.trim(),
      qty: String(qty).replace(/,/g, ''),
      rate: rate ? String(rate).replace(/,/g, '') : undefined,
      amount: amount ? String(amount).replace(/,/g, '') : undefined,
    }
  }
  const itemStart = (line) => /^([A-Za-z0-9][A-Za-z0-9.-]*)\s+/.exec(line)

  const sections = []
  const pushSection = (name) => {
    if (name && (!sections.length || sections[sections.length - 1] !== name)) sections.push(name)
  }

  for (const line of lines) {
    if (!projectName && /OAKWOOD\s+BUILDING|BUILDING\s+AT\s+KALYAN/i.test(line)) projectName = line.trim().slice(0, 120)
    if (skip(line)) continue

    const section = sectionMatch(line)
    if (section) {
      buffer = []
      category = section[2].replace(/\s*\([^)]*\)\s*$/, '').trim().slice(0, 80)
      pushSection(category)
      continue
    }

    const unitQty = unitQtyOnly(line)
    if (unitQty) {
      if (buffer.length) {
        let description = buffer.join(' ').trim().slice(0, 1000)
        let itemNo = ''
        const itemMatch = /^([A-Za-z0-9][A-Za-z0-9.-]*)\s+/.exec(description)
        if (itemMatch) {
          itemNo = itemMatch[1]
          description = description.slice(itemMatch[0].length).trim()
        }
        if (description) {
          items.push({
            item_no: itemNo,
            section: category,
            description,
            hsn: '',
            sac_code: '',
            unit: unitQty[1],
            qty: Number.parseFloat(unitQty[2].replace(/,/g, '')) || 0,
            rate: 0,
            amount: 0,
          })
        }
        buffer = []
      }
      continue
    }

    const same = sameLine(line)
    if (same) {
      buffer = []
      items.push({
        item_no: same.item_no,
        section: category,
        description: same.description,
        hsn: '',
        sac_code: '',
        unit: same.unit,
        qty: Number.parseFloat(same.qty) || 0,
        rate: Number.parseFloat(same.rate) || 0,
        amount: Number.parseFloat(same.amount) || 0,
        qty_text: toDecimalString(same.qty),
        rate_text: toFixedDecimalString(same.rate, 2),
        amount_text: toFixedDecimalString(same.amount, 2),
      })
      continue
    }

    if (itemStart(line)) {
      buffer = [line]
      continue
    }
    if (buffer.length) buffer.push(line)
  }

  return { items, sections, projectName, name: 'Oakwood' }
}

function parseRustomjeeBoqInternal(rows) {
  const cleaned = (Array.isArray(rows) ? rows : [])
    .map((row) => ({
      page: row?.page,
      visualRow: row?.visualRow,
      srNo: normalizeSpaces(row?.srNo),
      description: normalizeSpaces(row?.description),
      unit: normalizeSpaces(row?.unit),
      qty: normalizeSpaces(row?.qty),
      rate: normalizeSpaces(row?.rate),
      amount: normalizeSpaces(row?.amount),
    }))
    .filter((row) => row.srNo || row.description || row.unit || row.qty || row.rate || row.amount)

  const hasRustomjeeMeasureValue = (value) => {
    const normalized = normalizeSpaces(value)
    return normalized ? Number.isFinite(toNumber(normalized)) : false
  }

  const sections = []
  const seenSections = new Set()
  const addSection = (name) => {
    const normalized = normalizeSpaces(name)
    if (!normalized || seenSections.has(normalized)) return
    seenSections.add(normalized)
    sections.push(normalized)
  }

  // A row's Sr.No. cell is either a group number ("1", "2" ...) that heads a
  // block of lettered sub-items, or a bare letter ("a", "b" ...) belonging to
  // the most recent group. The group header itself often carries no qty/rate
  // (the measures live on its lettered children), so it gets filtered out
  // below — but we still need to remember its number to label those children
  // as "1a", "1b", etc. instead of dropping them or leaving them as just "a".
  let currentGroupNo = ''
  const items = cleaned.reduce((acc, row, index) => {
    const srNo = row.srNo
    if (/^\d+\.?$/.test(srNo)) currentGroupNo = srNo.replace(/\.$/, '')
    const itemNo = currentGroupNo && /^[a-zA-Z]{1,2}\.?$/.test(srNo) ? `${currentGroupNo}${srNo.replace(/\.$/, '')}` : srNo

    if (!hasRustomjeeMeasureValue(row.qty) && !hasRustomjeeMeasureValue(row.rate)) return acc

    const section = row.page ? `Page ${row.page}` : 'Table'
    addSection(section)
    acc.push({
      item_no: itemNo,
      section,
      description: row.description,
      hsn: '',
      sac_code: '995462',
      unit: row.unit,
      qty: Number.isFinite(toNumber(row.qty)) ? toNumber(row.qty) : 0,
      rate: Number.isFinite(toNumber(row.rate)) ? toNumber(row.rate) : 0,
      amount: Number.isFinite(toNumber(row.amount)) ? toNumber(row.amount) : 0,
      qty_text: row.qty,
      rate_text: row.rate,
      amount_text: row.amount,
      page: row.page,
      row_index: row.visualRow || index + 1,
      source_row: row,
    })
    return acc
  }, [])

  return { items, sections, name: 'Rustomjee', projectName: '' }
}

function parseHiranandaniRows(rows) {
  const sections = []
  const seenSections = new Set()
  let currentSection = ''
  const items = []

  const addSection = (name) => {
    const normalized = normalizeSpaces(name)
    if (!normalized || seenSections.has(normalized)) return
    seenSections.add(normalized)
    sections.push(normalized)
  }

  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row) continue

    if (row.kind === 'section') {
      currentSection = normalizeSpaces(row.section)
      addSection(currentSection)
      continue
    }

    if (row.kind !== 'item') continue

    const item = buildHiranandaniItemFromRow(row, currentSection)
    if (item) items.push(item)
  }

  return { items, sections, name: 'Hiranandani', projectName: '' }
}

function mapParsedItems(items) {
  return items.map((item, index) => {
    const qty = Number.isFinite(item.qty) ? item.qty : normalizeNumber(item.qty_text)
    const rate = Number.isFinite(item.rate) ? item.rate : normalizeNumber(item.rate_text)
    const amount = Number.isFinite(item.amount) ? item.amount : normalizeNumber(item.amount_text)

    return {
      id: `parsed-${index + 1}`,
      description: item.description || 'Untitled item',
      section: item.section || '',
      itemCode: item.item_no || '',
      hsn: item.hsn || item.sac_code || '',
      floor: '',
      unit: item.unit || '—',
      orgQty: qty || 0,
      used: 0,
      remaining: qty || 0,
      rate: rate || 0,
      amount: amount || 0,
      qtyText: item.qty_text || '',
      rateText: item.rate_text || '',
      amountText: item.amount_text || '',
      source: item,
    }
  })
}

export async function parseBoqPdf(file, format) {
  const pdf = await getPdfFromFile(file)

  if (format === 'rustomjee') {
    const parsed = parseRustomjeeBoqInternal(await extractRustomjeeRows(pdf))
    return { rawText: '', rows: mapParsedItems(parsed.items), parsed }
  }

  const rawText = await extractRawText(pdf)
  let parsed

  if (format === 'lodha') {
    parsed = parseLodhaBoqInternal(rawText)
  } else if (format === 'hiranandani') {
    const layoutParsed = parseHiranandaniRows(await extractHiranandaniRows(pdf))
    const rawParsed = parseHiranandaniBoqInternal(rawText)
    parsed = layoutParsed.items.length >= rawParsed.items.length ? layoutParsed : rawParsed
  } else {
    const options = [
      parseLodhaBoqInternal(rawText),
      parseHiranandaniBoqInternal(rawText),
      parseOakwoodBoqInternal(rawText),
    ]
    parsed = options.reduce((best, candidate) => (candidate.items.length > best.items.length ? candidate : best))
  }

  return {
    rawText,
    rows: mapParsedItems(parsed.items),
    parsed,
  }
}

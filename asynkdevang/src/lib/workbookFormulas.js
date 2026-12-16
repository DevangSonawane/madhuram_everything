import { Parser } from '@fortune-sheet/formula-parser'

// The grid only recalculates formulas inside the sheet being edited, so formulas that read other
// tabs (ABST reading SUMM, INV reading ABST, ...) go stale. This evaluates every formula in the
// workbook with the grid's own parser, reading values across tabs, and reports the cells whose
// result changed so they can be written back.

const MAX_PASSES = 6
const SIMPLE_REFERENCE = /^=(?:'?([^'!]+)'?!)?\$?([A-Z]+)\$?(\d+)$/

function columnIndex(letters) {
  return letters.split('').reduce((total, ch) => total * 26 + ch.charCodeAt(0) - 64, 0) - 1
}

function rawValue(cell) {
  if (cell == null) return null
  if (typeof cell !== 'object') return cell
  if (Array.isArray(cell?.ct?.s)) return cell.ct.s.map((part) => part?.v ?? '').join('')
  return cell.v ?? null
}

// Same rule the grid uses: numeric text counts as a number.
function asFormulaInput(value) {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return null
    const number = Number(trimmed)
    return Number.isFinite(number) ? number : value
  }
  return value
}

function cleanResult(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '#NUM!'
    return Number(value.toPrecision(12))
  }
  if (value === true) return 'TRUE'
  if (value === false) return 'FALSE'
  return value ?? ''
}

function formatResult(value, format) {
  if (typeof value !== 'number') return String(value)
  if (format && /0\.00/.test(format)) {
    return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: format.includes(',') })
  }
  return String(value)
}

function sheetMatrix(sheet) {
  if (Array.isArray(sheet?.data) && sheet.data.length) return sheet.data
  const matrix = []
  for (const cell of sheet?.celldata || []) {
    if (!matrix[cell.r]) matrix[cell.r] = []
    matrix[cell.r][cell.c] = cell.v
  }
  return matrix
}

// ---------- A small compiler for the formulas bills use ----------
// Covers references, ranges, + - * / ^ & comparisons, and SUM / SUMIF / ROUND / IF and friends.
// Each formula is compiled once into a function; anything outside this set returns null and is
// handed to the grid's own parser instead.

const ERRORS = new Set(['#VALUE!', '#REF!', '#NAME?', '#DIV/0!', '#NUM!', '#N/A', '#NULL!', '#ERROR!'])
const isError = (value) => typeof value === 'string' && ERRORS.has(value)

class FormulaError extends Error {}

function toNumber(value) {
  if (value == null || value === '') return 0
  if (typeof value === 'number') return value
  if (typeof value === 'boolean') return value ? 1 : 0
  if (isError(value)) throw new FormulaError(value)
  const number = Number(String(value).trim())
  if (!Number.isFinite(number)) throw new FormulaError('#VALUE!')
  return number
}

function toText(value) {
  if (value == null) return ''
  if (isError(value)) throw new FormulaError(value)
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  return String(value)
}

function truthy(value) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string' && !isError(value)) {
    const upper = value.trim().toUpperCase()
    if (upper === 'TRUE') return true
    if (upper === 'FALSE' || upper === '') return false
  }
  return toNumber(value) !== 0
}

function compareValues(left, right, operator) {
  let a = left ?? ''
  let b = right ?? ''
  if (typeof a === 'string' && typeof b === 'number' && a === '') a = 0
  if (typeof b === 'string' && typeof a === 'number' && b === '') b = 0
  if (typeof a === 'string') a = a.toUpperCase()
  if (typeof b === 'string') b = b.toUpperCase()
  switch (operator) {
    case '=': return a === b
    case '<>': return a !== b
    case '<': return a < b
    case '>': return a > b
    case '<=': return a <= b
    case '>=': return a >= b
    default: throw new FormulaError('#VALUE!')
  }
}

function flatten(values) {
  const out = []
  for (const value of values) {
    if (value && value.isRange) value.forEachValue((v) => out.push(v))
    else out.push(value)
  }
  return out
}

function criteriaMatcher(criteria) {
  if (typeof criteria === 'number') return (value) => typeof value === 'number' && value === criteria
  const text = toText(criteria)
  const match = text.match(/^(<=|>=|<>|=|<|>)?(.*)$/)
  const operator = match[1] || '='
  const raw = match[2]
  const asNumber = raw.trim() !== '' && Number.isFinite(Number(raw)) ? Number(raw) : null
  const target = asNumber ?? raw
  return (value) => {
    const candidate = typeof target === 'number' && typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : value
    if (typeof target === 'number' && typeof candidate !== 'number') return operator === '<>'
    return compareValues(candidate ?? '', target, operator)
  }
}

const FUNCTIONS = {
  SUM: (args) => flatten(args).reduce((total, v) => (typeof v === 'number' ? total + v : isError(v) ? (() => { throw new FormulaError(v) })() : total), 0),
  MIN: (args) => Math.min(...flatten(args).filter((v) => typeof v === 'number')),
  MAX: (args) => Math.max(...flatten(args).filter((v) => typeof v === 'number')),
  AVERAGE: (args) => {
    const numbers = flatten(args).filter((v) => typeof v === 'number')
    if (!numbers.length) throw new FormulaError('#DIV/0!')
    return numbers.reduce((a, b) => a + b, 0) / numbers.length
  },
  COUNT: (args) => flatten(args).filter((v) => typeof v === 'number').length,
  ABS: ([value]) => Math.abs(toNumber(value)),
  INT: ([value]) => Math.floor(toNumber(value)),
  ROUND: ([value, digits]) => {
    const factor = 10 ** toNumber(digits)
    const n = toNumber(value) * factor
    return (Math.sign(n) * Math.round(Math.abs(n) + 1e-9)) / factor
  },
  ROUNDUP: ([value, digits]) => {
    const factor = 10 ** toNumber(digits)
    const n = toNumber(value) * factor
    return (Math.sign(n) * Math.ceil(Math.abs(n) - 1e-9)) / factor
  },
  ROUNDDOWN: ([value, digits]) => {
    const factor = 10 ** toNumber(digits)
    const n = toNumber(value) * factor
    return (Math.sign(n) * Math.floor(Math.abs(n) + 1e-9)) / factor
  },
  SUMIF: ([range, criteria, sumRange]) => {
    if (!range?.isRange) throw new FormulaError('#VALUE!')
    const target = sumRange?.isRange ? sumRange : range
    const matches = criteriaMatcher(criteria)
    let total = 0
    range.forEachValue((value, r, c) => {
      if (matches(value)) {
        const summed = target.valueAt(r, c)
        if (typeof summed === 'number') total += summed
      }
    })
    return total
  },
  AND: (args) => flatten(args).every(truthy),
  OR: (args) => flatten(args).some(truthy),
  NOT: ([value]) => !truthy(value),
  CONCATENATE: (args) => flatten(args).map(toText).join(''),
}

function tokenize(text) {
  const tokens = []
  let i = 0
  const refPattern = /^(?:'((?:[^']|'')+)'!|([A-Za-z_][A-Za-z0-9_.]*)!)?(\$?[A-Z]{1,3}\$?\d+)(?::(\$?[A-Z]{1,3}\$?\d+))?/
  while (i < text.length) {
    const rest = text.slice(i)
    const ch = text[i]
    if (/\s/.test(ch)) { i += 1; continue }
    let m
    if ((m = rest.match(/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|^\.\d+/))) { tokens.push({ type: 'num', value: Number(m[0]) }); i += m[0].length; continue }
    if (ch === '"') {
      let j = i + 1
      let value = ''
      while (j < text.length) {
        if (text[j] === '"' && text[j + 1] === '"') { value += '"'; j += 2; continue }
        if (text[j] === '"') break
        value += text[j]
        j += 1
      }
      if (j >= text.length) return null
      tokens.push({ type: 'str', value })
      i = j + 1
      continue
    }
    if ((m = rest.match(/^([A-Z][A-Z0-9.]*)\(/i))) { tokens.push({ type: 'fn', value: m[1].toUpperCase() }); i += m[0].length; continue }
    if ((m = rest.match(refPattern))) {
      tokens.push({ type: 'ref', sheet: m[1] != null ? m[1].replace(/''/g, "'") : m[2] ?? null, start: m[3], end: m[4] ?? null })
      i += m[0].length
      continue
    }
    if ((m = rest.match(/^(TRUE|FALSE)\b/i))) { tokens.push({ type: 'bool', value: m[1].toUpperCase() === 'TRUE' }); i += m[0].length; continue }
    if ((m = rest.match(/^(<=|>=|<>|[-+*/^&=<>(),%])/))) { tokens.push({ type: 'op', value: m[1] }); i += m[1].length; continue }
    return null
  }
  return tokens
}

function parseCellLabel(label) {
  const m = label.replace(/\$/g, '').match(/^([A-Z]+)(\d+)$/)
  return { r: Number(m[2]) - 1, c: columnIndex(m[1]) }
}

function compileFormula(text) {
  const tokens = tokenize(text)
  if (!tokens) return null
  let pos = 0
  const peek = () => tokens[pos]
  const take = () => tokens[pos++]
  const isOp = (value) => peek()?.type === 'op' && peek().value === value

  const primary = () => {
    const token = take()
    if (!token) throw new Error('end')
    if (token.type === 'num') return () => token.value
    if (token.type === 'str') return () => token.value
    if (token.type === 'bool') return () => token.value
    if (token.type === 'ref') {
      const start = parseCellLabel(token.start)
      if (!token.end) return (env) => env.cell(token.sheet, start.r, start.c)
      const end = parseCellLabel(token.end)
      return (env) => env.range(token.sheet, Math.min(start.r, end.r), Math.min(start.c, end.c), Math.max(start.r, end.r), Math.max(start.c, end.c))
    }
    if (token.type === 'fn') {
      const name = token.value
      const args = []
      if (!isOp(')')) {
        args.push(comparison())
        while (isOp(',')) { take(); args.push(comparison()) }
      }
      if (!isOp(')')) throw new Error('paren')
      take()
      if (name === 'IF') {
        return (env) => {
          const condition = args[0](env)
          if (isError(condition)) throw new FormulaError(condition)
          return truthy(condition) ? (args[1] ? args[1](env) : true) : args[2] ? args[2](env) : false
        }
      }
      const fn = FUNCTIONS[name]
      if (!fn) throw new Error('unsupported')
      return (env) => fn(args.map((arg) => arg(env)))
    }
    if (token.type === 'op' && token.value === '(') {
      const inner = comparison()
      if (!isOp(')')) throw new Error('paren')
      take()
      return inner
    }
    throw new Error('unexpected')
  }
  const postfix = () => {
    let node = primary()
    while (isOp('%')) { take(); const inner = node; node = (env) => toNumber(inner(env)) / 100 }
    return node
  }
  const unary = () => {
    if (isOp('-')) { take(); const inner = unary(); return (env) => -toNumber(inner(env)) }
    if (isOp('+')) { take(); const inner = unary(); return (env) => toNumber(inner(env)) }
    return postfix()
  }
  const power = () => {
    let node = unary()
    while (isOp('^')) { take(); const left = node; const right = unary(); node = (env) => toNumber(left(env)) ** toNumber(right(env)) }
    return node
  }
  const multiplicative = () => {
    let node = power()
    while (isOp('*') || isOp('/')) {
      const op = take().value
      const left = node
      const right = power()
      node = op === '*'
        ? (env) => toNumber(left(env)) * toNumber(right(env))
        : (env) => {
            const divisor = toNumber(right(env))
            if (divisor === 0) throw new FormulaError('#DIV/0!')
            return toNumber(left(env)) / divisor
          }
    }
    return node
  }
  const additive = () => {
    let node = multiplicative()
    while (isOp('+') || isOp('-')) {
      const op = take().value
      const left = node
      const right = multiplicative()
      node = op === '+' ? (env) => toNumber(left(env)) + toNumber(right(env)) : (env) => toNumber(left(env)) - toNumber(right(env))
    }
    return node
  }
  const concat = () => {
    let node = additive()
    while (isOp('&')) { take(); const left = node; const right = additive(); node = (env) => toText(left(env)) + toText(right(env)) }
    return node
  }
  const comparison = () => {
    let node = concat()
    while (['=', '<>', '<', '>', '<=', '>='].some(isOp)) {
      const op = take().value
      const left = node
      const right = concat()
      node = (env) => {
        const a = left(env)
        const b = right(env)
        if (isError(a)) throw new FormulaError(a)
        if (isError(b)) throw new FormulaError(b)
        return compareValues(a, b, op)
      }
    }
    return node
  }

  try {
    const root = comparison()
    if (pos !== tokens.length) return null
    return (env) => {
      try {
        const value = root(env)
        if (value && value.isRange) return value.valueAt(value.r1, value.c1)
        return value
      } catch (error) {
        if (error instanceof FormulaError) return error.message
        throw error
      }
    }
  } catch {
    return null
  }
}

const compiledCache = new Map()
function getCompiled(formula) {
  if (!compiledCache.has(formula)) compiledCache.set(formula, compileFormula(formula.slice(1)))
  return compiledCache.get(formula)
}

export function recalculateWorkbook(sheets) {
  const ordered = [...(Array.isArray(sheets) ? sheets : [])].sort((a, b) => (a?.order ?? 0) - (b?.order ?? 0))
  const byId = new Map()
  const byName = new Map()
  const formulaCells = []

  for (const sheet of ordered) {
    const matrix = sheetMatrix(sheet)
    const values = matrix.map((row) => (row || []).map(rawValue))
    const entry = { sheet, values }
    byId.set(sheet.id, entry)
    byName.set(String(sheet.name).toUpperCase(), entry)
    matrix.forEach((row, r) =>
      (row || []).forEach((cell, c) => {
        if (cell && typeof cell === 'object' && typeof cell.f === 'string' && cell.f.startsWith('=')) {
          formulaCells.push({ sheetId: sheet.id, r, c, f: cell.f, cell, original: rawValue(cell) })
        }
      })
    )
  }

  const lookup = (sheetName, sheetId) => (sheetName ? byName.get(String(sheetName).toUpperCase()) : byId.get(sheetId))
  const parser = new Parser()
  parser.on('callCellValue', (coord, options, done) => {
    const entry = lookup(coord.sheetName, options?.sheetId)
    if (!entry) throw Error('#REF!')
    done(asFormulaInput(entry.values[coord.row.index]?.[coord.column.index] ?? null))
  })
  parser.on('callRangeValue', (start, end, options, done) => {
    const entry = lookup(start.sheetName, options?.sheetId)
    if (!entry) throw Error('#REF!')
    const fragment = []
    for (let r = start.row.index; r <= end.row.index; r += 1) {
      const row = []
      for (let c = start.column.index; c <= end.column.index; c += 1) row.push(asFormulaInput(entry.values[r]?.[c] ?? null))
      fragment.push(row)
    }
    done(fragment)
  })

  const envFor = (sheetId) => ({
    cell: (sheetName, r, c) => {
      const entry = lookup(sheetName, sheetId)
      if (!entry) throw new FormulaError('#REF!')
      return asFormulaInput(entry.values[r]?.[c] ?? null)
    },
    range: (sheetName, r1, c1, r2, c2) => {
      const entry = lookup(sheetName, sheetId)
      if (!entry) throw new FormulaError('#REF!')
      return {
        isRange: true,
        r1,
        c1,
        valueAt: (r, c) => asFormulaInput(entry.values[r1 + r]?.[c1 + c] ?? null),
        forEachValue: (fn) => {
          for (let r = r1; r <= r2; r += 1) for (let c = c1; c <= c2; c += 1) fn(asFormulaInput(entry.values[r]?.[c] ?? null), r - r1, c - c1)
        },
      }
    },
  })
  const envs = new Map()

  const evaluate = (item) => {
    // Plain references (e.g. =ABST!C7) are the bulk of the bill; read them directly.
    const simple = item.f.match(SIMPLE_REFERENCE)
    if (simple) {
      const entry = lookup(simple[1], item.sheetId)
      if (!entry) return '#REF!'
      const value = entry.values[Number(simple[3]) - 1]?.[columnIndex(simple[2])]
      return value == null || value === '' ? 0 : value
    }
    const compiled = getCompiled(item.f)
    if (compiled) {
      if (!envs.has(item.sheetId)) envs.set(item.sheetId, envFor(item.sheetId))
      return compiled(envs.get(item.sheetId))
    }
    // Functions this file and the parser don't know (VLOOKUP, TEXT, ...) keep the value the sheet
    // already shows rather than turning into an error.
    const { error, result } = parser.parse(item.f.slice(1), { sheetId: item.sheetId })
    return error ? item.original : result
  }

  // Cells are evaluated in workbook order, but a cell can depend on one further right or further
  // down, so repeat until nothing changes.
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    let changed = false
    for (const item of formulaCells) {
      const value = cleanResult(evaluate(item))
      const values = byId.get(item.sheetId).values
      if (!values[item.r]) values[item.r] = []
      if (values[item.r][item.c] !== value) {
        values[item.r][item.c] = value
        changed = true
      }
    }
    if (!changed) break
  }

  return formulaCells
    .map((item) => ({ ...item, value: byId.get(item.sheetId).values[item.r][item.c] }))
    .filter((item) => item.value !== item.original)
    .map((item) => ({
      id: item.sheetId,
      r: item.r,
      c: item.c,
      cell: {
        f: item.f,
        v: item.value,
        m: formatResult(item.value, item.cell?.ct?.fa),
        ...(item.cell?.ct ? { ct: item.cell.ct } : {}),
      },
    }))
}

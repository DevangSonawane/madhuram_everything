// Calendar days ("YYYY-MM-DD") for date inputs, filters and file names, read in the user's
// local time. The API sends date columns as a timestamp at the server's midnight — on an
// India-time server 2 Oct arrives as "2026-10-01T18:30:00.000Z" — so taking the UTC day
// (toISOString().slice(0, 10)) shows the day before. A plain "YYYY-MM-DD" is kept as it is.

function pad(n) {
  return String(n).padStart(2, '0')
}

export function localDateKey(value) {
  if (value === null || value === undefined || value === '') return ''
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return value.trim()
  const parsed = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`
}

export function todayKey() {
  return localDateKey(new Date())
}

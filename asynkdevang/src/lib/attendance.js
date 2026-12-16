export const IN_KEYS = [
  'check_in_time',
  'checkin_time',
  'check_in_at',
  'check_in',
  'checkin_at',
  'checkin',
  'in_time',
]
export const OUT_KEYS = [
  'check_out_time',
  'checkout_time',
  'check_out_at',
  'check_out',
  'out_time',
  'checkout_at',
  'checked_out_at',
  'checkout_datetime',
  'check_out_datetime',
  'checkout',
]

export function valueOf(item, keys) {
  for (const key of keys) {
    const value = key.split('.').reduce((obj, part) => obj?.[part], item)
    if (value !== null && value !== undefined && value !== '') return value
  }
  return ''
}
export function valuesOf(value) {
  if (Array.isArray(value)) return value
  if (typeof value === 'string')
    return value
      .split(/[;,\n]+/)
      .map((v) => v.trim())
      .filter(Boolean)
  return value === '' || value == null ? [] : [value]
}
export function dateKey(value = new Date()) {
  if (!value) return ''
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value))
    return value
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
export function displayDate(value) {
  if (!value) return '—'
  const d = new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? `${value}T00:00:00` : value,
  )
  return Number.isNaN(d.getTime())
    ? String(value)
    : d.toLocaleDateString('en-GB')
}
export function timeDate(value, baseDate = dateKey()) {
  if (!value) return null
  const text = String(value).trim()
  const match = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(am|pm))?$/i)
  let date
  if (match) {
    let hours = Number(match[1])
    const minutes = Number(match[2])
    const seconds = Number(match[3] || 0)
    if (hours > (match[4] ? 12 : 23) || minutes > 59 || seconds > 59)
      return null
    if (match[4])
      hours = (hours % 12) + (match[4].toLowerCase() === 'pm' ? 12 : 0)
    date = new Date(`${dateKey(baseDate)}T00:00:00`)
    date.setHours(hours, minutes, seconds, 0)
  } else date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}
export function displayTime(value, baseDate) {
  return (
    timeDate(value, baseDate)?.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }) || '—'
  )
}
export function timingRemark(actual, expected, baseDate, checkout = false) {
  const a = timeDate(actual, baseDate)
  const e = timeDate(expected, baseDate)
  if (!a || !e) return ''
  const diff =
    a.getHours() * 60 + a.getMinutes() - (e.getHours() * 60 + e.getMinutes())
  return diff === 0
    ? 'On time'
    : `${checkout ? 'Checked out ' : ''}${diff > 0 ? 'Late' : 'Early'} by ${Math.abs(diff)} min`
}
export function statusOf(row) {
  const value = String(
    valueOf(row, ['status', 'attendance_status', 'marked_status', 'state']) ||
      'pending',
  )
    .toLowerCase()
    .replace(/[ -]/g, '_')
  return value === 'unmarked' ? 'pending' : value
}
export function statusLabel(value) {
  return String(value || 'pending')
    .split(/[_ -]/)
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join(' ')
}
export function userId(user) {
  return String(valueOf(user, ['user_id', 'userId', 'id', '_id', 'uuid']))
}
export function attendanceUserId(row) {
  return String(
    valueOf(row, ['user_id', 'userId', 'user.id', 'user.user_id', 'user._id']),
  )
}
export function phoneOf(user) {
  return String(
    valueOf(user, [
      'phone_number',
      'mobile_number',
      'phone',
      'contact_number',
      'user.phone_number',
    ]),
  )
}
export function userName(user) {
  return String(
    valueOf(user, [
      'name',
      'user_name',
      'username',
      'employee_name',
      'user.name',
      'email',
    ]) || 'User',
  )
}
export function matchesUser(row, user) {
  const id = attendanceUserId(row)
  const uid = userId(user)
  if (id && uid) return id === uid
  const phone = phoneOf(row).replace(/\D/g, '')
  const other = phoneOf(user).replace(/\D/g, '')
  return Boolean(phone && other && phone === other)
}
export function projectIdOf(row) {
  return String(
    valueOf(row, [
      'project_id',
      'projectId',
      'project.id',
      'project.project_id',
    ]),
  )
}
export function attendanceId(row) {
  return String(valueOf(row, ['attendance_id', 'id', 'uuid']))
}
export function extractList(payload, keys = []) {
  if (Array.isArray(payload)) return payload
  for (const key of [...keys, 'items', 'data']) {
    if (Array.isArray(payload?.[key])) return payload[key]
  }
  if (payload?.data && payload.data !== payload)
    return extractList(payload.data, keys)
  return []
}
export function expandAttendance(items, users = []) {
  return items.flatMap((raw, index) => {
    const user = users.find((u) => matchesUser(raw, u))
    const checkIns = valuesOf(valueOf(raw, IN_KEYS))
    const checkOuts = valuesOf(valueOf(raw, OUT_KEYS))
    const status = statusOf(raw)
    const date = dateKey(raw.date || raw.created_at || checkIns[0])
    return Array.from(
      { length: Math.max(checkIns.length, checkOuts.length, 1) },
      (_, i) => {
        const checkIn = status === 'absent' ? '' : raw.created_at || ''
        const checkOut = status === 'absent' ? '' : checkOuts[i] || ''
        const expectedIn =
          valueOf(raw, [
            'expected_check_in_time',
            'scheduled_check_in_time',
            'user_check_in_time',
            'shift_check_in_time',
            'check_in_expected',
            'check_in_time_expected',
            'user.check_in_time',
          ]) || user?.check_in_time
        const expectedOut =
          valueOf(raw, [
            'expected_check_out_time',
            'scheduled_check_out_time',
            'user_check_out_time',
            'shift_check_out_time',
            'check_out_expected',
            'check_out_time_expected',
            'user.check_out_time',
          ]) || user?.check_out_time
        return {
          raw,
          user,
          key: `${attendanceId(raw) || index}-${i}`,
          id: attendanceId(raw),
          date,
          status,
          checkIn,
          checkOut,
          name: String(
            valueOf(raw, ['user_name', 'name', 'employee_name', 'user.name']) ||
              (user ? userName(user) : 'User'),
          ),
          phone: phoneOf(raw) || phoneOf(user),
          projectId: projectIdOf(raw),
          location:
            valueOf(raw, [
              'location',
              'check_in_location',
              'site_location',
              'address',
            ]) || '—',
          inRemark:
            status === 'absent'
              ? ''
              : timingRemark(checkIn, expectedIn, date) ||
                raw.check_in_remark ||
                raw.remark ||
                '',
          outRemark:
            status === 'absent'
              ? ''
              : timingRemark(checkOut, expectedOut, date, true) ||
                raw.check_out_remark ||
                raw.remark ||
                '',
        }
      },
    )
  })
}
export function dateRange(
  preset,
  { today = dateKey(), month = today.slice(0, 7), from = '', to = '' } = {},
) {
  const d = new Date(`${today}T00:00:00`)
  const shifted = (n) => {
    const result = new Date(d)
    result.setDate(result.getDate() + n)
    return dateKey(result)
  }
  if (preset === 'today') return { from: today, to: today }
  if (preset === 'yesterday') return { from: shifted(-1), to: shifted(-1) }
  if (preset === 'last-week') return { from: shifted(-6), to: today }
  if (preset === 'last-month')
    return {
      from: dateKey(new Date(d.getFullYear(), d.getMonth() - 1, 1)),
      to: dateKey(new Date(d.getFullYear(), d.getMonth(), 0)),
    }
  if (preset === 'monthly' && /^\d{4}-\d{2}$/.test(month)) {
    const [y, m] = month.split('-').map(Number)
    return { from: `${month}-01`, to: dateKey(new Date(y, m, 0)) }
  }
  if (preset === 'custom-range') return { from, to }
  return { from: '', to: '' }
}
export function finiteNumber(value) {
  if (value == null || String(value).trim() === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}
export function projectFence(project) {
  const map = project?.map_location || project?.location_data
  const lat = finiteNumber(
    map?.lat ?? map?.latitude ?? project?.location_latitude,
  )
  const lng = finiteNumber(
    map?.lng ?? map?.longitude ?? project?.location_longitude,
  )
  const radius = finiteNumber(map?.radius ?? project?.location_radius) ?? 300
  return lat == null ||
    lng == null ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180 ||
    radius <= 0
    ? null
    : { lat, lng, radius }
}
export function distanceMeters(lat, lng, otherLat, otherLng) {
  const rad = (n) => (n * Math.PI) / 180
  const a =
    Math.sin(rad(otherLat - lat) / 2) ** 2 +
    Math.cos(rad(lat)) *
      Math.cos(rad(otherLat)) *
      Math.sin(rad(otherLng - lng) / 2) ** 2
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)))
}
export function leaveCovers(leave, day) {
  const status = String(leave.status || 'approved').toLowerCase()
  return (
    status === 'approved' &&
    dateKey(leave.from_date || leave.start_date) <= day &&
    dateKey(leave.to_date || leave.end_date) >= day
  )
}
export function userInProject(user, project, records = [], projects = []) {
  if (!project) return true
  if (projectIdOf(user) === project) return true
  let entries =
    user.project_list ||
    user.projects ||
    user.project_ids ||
    user.assigned_projects ||
    user.project ||
    []
  if (typeof entries === 'string') {
    try {
      entries = JSON.parse(entries)
    } catch {
      entries = entries.split(',')
    }
  }
  if (!Array.isArray(entries)) entries = [entries]
  const selected = projects.find(
    (p) => String(p.id ?? p.project_id) === project,
  )
  const names = [selected?.name, selected?.project_name, selected?.slug]
    .filter(Boolean)
    .map((name) => String(name).trim().toLowerCase())
  return (
    entries.some((entry) => {
      if (entry == null) return false
      const value = String(
        typeof entry === 'object'
          ? (entry.project_id ??
              entry.id ??
              entry.value ??
              entry.name ??
              entry.project_name ??
              '')
          : entry,
      ).trim()
      return value === project || names.includes(value.toLowerCase())
    }) ||
    records.some(
      (row) => projectIdOf(row) === project && matchesUser(row, user),
    )
  )
}
export function photoPath(raw, phase, kind) {
  const keys =
    phase === 'checkout'
      ? [
          `check_out_photo_${kind}`,
          `photo_${kind}_checkout`,
          `photo_${kind}_check_out`,
          `checkout_photo_${kind}`,
          `check_out_${kind}`,
          `checkout_${kind}`,
          `photo_${kind}_out`,
        ]
      : [
          `photo_${kind}`,
          `${kind}_photo`,
          `check_in_photo_${kind}`,
          `checkin_photo_${kind}`,
          `check_in_${kind}`,
          `checkin_${kind}`,
          `photo_${kind}_check_in`,
          `photo_${kind}_in`,
        ]
  return valuesOf(valueOf(raw, keys))[0] || ''
}
export function photoUrl(path) {
  if (!path) return ''
  try {
    const url = new URL(path, 'https://api.madhuram.enterprises')
    return ['https:', 'http:'].includes(url.protocol) ? url.href : ''
  } catch {
    return ''
  }
}

// Attendance may use a stricter project radius, but never exceed 500 metres.
export function attendanceFence(project) {
  const fence = projectFence(project)
  if (!fence) return null
  return { ...fence, radius: Math.min(500, fence.radius), source: 'assigned project site' }
}

export function validateAttendancePosition(position, fence) {
  if (!fence) throw new Error('No valid assigned attendance location. Ask an administrator to set the project coordinates.')
  const lat = finiteNumber(position?.latitude)
  const lng = finiteNumber(position?.longitude)
  if (lat == null || lng == null || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error('Could not read valid GPS coordinates. Try again.')
  const distance = distanceMeters(lat, lng, fence.lat, fence.lng)
  if (distance > fence.radius) throw new Error(`Outside attendance area: you are ${Math.round(distance)}m from your ${fence.source}; you must be within ${Math.round(fence.radius)}m to check in or out.`)
  return { lat, lng, distance }
}

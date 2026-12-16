import test from 'node:test'
import assert from 'node:assert/strict'
import {
  dateRange,
  expandAttendance,
  finiteNumber,
  projectFence,
  distanceMeters,
  matchesUser,
  leaveCovers,
  dateKey,
  photoUrl,
  userInProject,
} from '../src/lib/attendance.js'
import { createAttendanceApi } from '../src/lib/attendanceApi.js'

test('date presets handle year boundaries, leap months, and user selected ranges', () => {
  assert.deepEqual(dateRange('yesterday', { today: '2027-01-01' }), {
    from: '2026-12-31',
    to: '2026-12-31',
  })
  assert.deepEqual(dateRange('last-month', { today: '2027-01-08' }), {
    from: '2026-12-01',
    to: '2026-12-31',
  })
  assert.deepEqual(dateRange('last-week', { today: '2026-09-08' }), {
    from: '2026-09-02',
    to: '2026-09-08',
  })
  assert.deepEqual(dateRange('monthly', { month: '2024-02' }), {
    from: '2024-02-01',
    to: '2024-02-29',
  })
  assert.deepEqual(
    dateRange('custom-range', { from: '2026-03-04', to: '2026-04-05' }),
    { from: '2026-03-04', to: '2026-04-05' },
  )
  assert.equal(dateKey('2026-09-08'), '2026-09-08')
})
test('multiple shifts retain their pairing without repeating unmatched checkouts', () => {
  const rows = expandAttendance(
    [
      {
        id: 9,
        user_id: 1,
        date: '2026-09-08',
        created_at: '2026-09-08T09:15:00',
        check_in_time: '09:15;13:00',
        check_out_time: ['12:00'],
        status: 'half-day',
      },
    ],
    [{ id: 1, name: 'Worker', check_in_time: '09:00' }],
  )
  assert.equal(rows.length, 2)
  assert.equal(rows[0].name, 'Worker')
  assert.equal(rows[0].checkIn, '2026-09-08T09:15:00')
  assert.equal(rows[1].checkIn, '2026-09-08T09:15:00')
  assert.equal(rows[0].inRemark, 'Late by 15 min')
  assert.equal(rows[1].checkOut, '')
  assert.equal(rows[0].status, 'half_day')
  assert.notEqual(rows[0].key, rows[1].key)
})
test('absent and half-day remain distinct from approved leave', () => {
  const [row] = expandAttendance([
    {
      status: 'absent',
      created_at: '2026-09-08T09:15:00',
      check_in_time: '09:00',
      check_out_time: '17:00',
      date: '2026-09-08',
    },
  ])
  assert.equal(row.checkIn, '')
  assert.equal(row.checkOut, '')
  assert.equal(
    leaveCovers(
      { status: 'approved', from_date: '2026-09-07', to_date: '2026-09-09' },
      '2026-09-08',
    ),
    true,
  )
  assert.equal(
    leaveCovers(
      { status: 'pending', from_date: '2026-09-07', to_date: '2026-09-09' },
      '2026-09-08',
    ),
    false,
  )
})
test('identity matching uses IDs first and phone only when IDs are missing', () => {
  assert.equal(
    matchesUser({ user_id: 1 }, { id: 1, phone_number: '123' }),
    true,
  )
  assert.equal(
    matchesUser(
      { user_id: 2, phone_number: '123' },
      { id: 1, phone_number: '123' },
    ),
    false,
  )
  assert.equal(
    matchesUser({ phone_number: '+91 123' }, { id: 1, phone_number: '91123' }),
    true,
  )
  assert.equal(
    matchesUser({ user_name: 'Same Name' }, { name: 'Same Name' }),
    false,
  )
})
test('GPS validation does not treat missing coordinates as zero', () => {
  assert.equal(finiteNumber(''), null)
  assert.equal(finiteNumber(null), null)
  assert.equal(
    projectFence({ location_latitude: '', location_longitude: '' }),
    null,
  )
  assert.equal(projectFence({ map_location: { lat: 91, lng: 0 } }), null)
  assert.deepEqual(
    projectFence({ map_location: { lat: 0, lng: 0, radius: 50 } }),
    { lat: 0, lng: 0, radius: 50 },
  )
  assert.ok(distanceMeters(19, 72, 19.01, 72) > 1000)
  assert.equal(distanceMeters(19, 72, 19, 72), 0)
})
test('project staff matching and photo URL resolution', () => {
  assert.equal(userInProject({ id: 1, project_list: '[{"id":2}]' }, '2'), true)
  assert.equal(userInProject({ id: 1, project_list: [3] }, '2'), false)
  assert.equal(
    photoUrl('/uploads/attendance/a.jpg'),
    'https://api.madhuram.enterprises/uploads/attendance/a.jpg',
  )
  assert.equal(photoUrl('javascript:alert(1)'), '')
})
test('API adapters use the original checkout, leave, upload, and status contracts', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, ...options })
    return new Response(
      JSON.stringify({
        data: url.endsWith('/upload')
          ? { file_path: '/uploads/attendance/photo.jpg' }
          : [],
      }),
    )
  })
  const api = createAttendanceApi('test-token')
  await api.checkout(7, { user_id: '1', latitude: '19' })
  await api.grantLeave({
    user_id: '1',
    from_date: '2026-09-08',
    to_date: '2026-09-09',
  })
  await api.status(7, 'half_day')
  await api.upload(new Blob(['image'], { type: 'image/jpeg' }), {
    id: '1',
    name: 'Worker',
  })
  assert.equal(
    requests[0].url,
    'https://api.madhuram.enterprises/api/attendance/checkout/7',
  )
  assert.equal(requests[0].method, 'PUT')
  assert.equal(
    requests[1].url,
    'https://api.madhuram.enterprises/api/leave/admin/grant',
  )
  assert.equal(requests[2].method, 'PATCH')
  assert.deepEqual(JSON.parse(requests[2].body), { status: 'half_day' })
  assert.equal(requests[3].body.get('user_id'), '1')
  assert.equal(requests[3].headers['Content-Type'], undefined)
  assert.equal(requests[0].headers.Authorization, 'Bearer test-token')
})
test('API errors and wrapped lists are handled without false success', async (t) => {
  const api = createAttendanceApi('')
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        JSON.stringify({ success: false, error: 'User is currently blocked' }),
        { status: 403 },
      ),
  )
  await assert.rejects(api.create({}), /currently blocked/)
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ data: { attendance: [{ id: 1 }] } }))
  assert.deepEqual(await api.list(), [{ id: 1 }])
})

test('attendance uses project coordinates, defaults to 300m, and caps the radius at 500m', async () => {
  const { attendanceFence, validateAttendancePosition } = await import('../src/lib/attendance.js')
  const project = { location_latitude: 19, location_longitude: 72, location_radius: 900 }
  const fence = attendanceFence(project)
  assert.equal(fence.lat, 19)
  assert.equal(fence.radius, 500)
  assert.doesNotThrow(() => validateAttendancePosition({ latitude: 19.004, longitude: 72 }, fence))
  assert.throws(() => validateAttendancePosition({ latitude: 19.005, longitude: 72 }, fence), /Outside attendance area/)
  assert.equal(attendanceFence({ location_latitude: 19, location_longitude: 72 }).radius, 300)
  assert.equal(attendanceFence({ location_latitude: 19 }), null)
  assert.throws(() => validateAttendancePosition({ latitude: '', longitude: '' }, fence), /valid GPS/)
  assert.equal(userInProject({ project_list: [1] }, '2'), false)
  assert.equal(userInProject({ project_list: [1] }, '1'), true)
})

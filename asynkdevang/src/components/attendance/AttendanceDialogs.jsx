import React, { useRef, useState } from 'react'
import Modal from '../Modal'
import {
  dateKey,
  displayDate,
  displayTime,
  userId,
  userName,
  phoneOf,
  attendanceFence,
  userInProject,
  validateAttendancePosition,
  attendanceId,
  matchesUser,
  projectIdOf,
  valueOf,
  OUT_KEYS,
  photoPath,
  photoUrl,
  finiteNumber,
  statusLabel,
} from '../../lib/attendance'

export function Field({ label, children }) {
  return (
    <label className="block min-w-0">
      <span className="label">{label}</span>
      {children}
    </label>
  )
}
export function StatusPill({ status }) {
  const tone =
    status === 'present'
      ? 'bg-emerald-100 text-emerald-800'
      : status === 'absent'
        ? 'bg-rose-100 text-rose-800'
        : ['half_day', 'leave'].includes(status)
          ? 'bg-amber-100 text-amber-800'
          : 'bg-sky-100 text-sky-800'
  return <span className={`badge ${tone}`}>{statusLabel(status)}</span>
}
function ErrorMessage({ error }) {
  return error ? (
    <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
      {error}
    </p>
  ) : null
}

export function AttendancePreview({ row, onClose }) {
  const [phase, setPhase] = useState('checkin')
  const raw = row.raw || {}
  const out = phase === 'checkout'
  const location = out
    ? valueOf(raw, [
        'check_out_location',
        'checkout_location',
        'checkOutLocation',
      ])
    : row.location
  return (
    <Modal open title="Attendance Preview" onClose={onClose} width="max-w-3xl">
      <div className="space-y-5">
        <div className="flex flex-wrap gap-2">
          {['checkin', 'checkout'].map((p) => (
            <button
              key={p}
              type="button"
              className={phase === p ? 'btn-primary' : 'btn-secondary'}
              aria-pressed={phase === p}
              onClick={() => setPhase(p)}
            >
              {p === 'checkin' ? 'Check-in' : 'Check-out'} photos
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {['selfie', 'site'].map((kind) => (
            <div key={kind}>
              <h4 className="mb-2 font-semibold">
                {kind === 'selfie' ? 'Selfie' : 'Site photo'}
              </h4>
              {photoUrl(photoPath(raw, phase, kind)) ? (
                <a
                  href={photoUrl(photoPath(raw, phase, kind))}
                  target="_blank"
                  rel="noreferrer"
                >
                  <img
                    className="h-56 w-full rounded-xl border object-contain"
                    src={photoUrl(photoPath(raw, phase, kind))}
                    alt={`${out ? 'Check-out' : 'Check-in'} ${kind}`}
                  />
                </a>
              ) : (
                <div className="flex h-40 items-center justify-center rounded-xl border border-dashed text-sm text-ink-500">
                  No photo uploaded
                </div>
              )}
            </div>
          ))}
        </div>
        <dl className="grid gap-4 break-words text-sm sm:grid-cols-2">
          {[
            ['Name', row.name],
            ['Phone', row.phone],
            ['Date', displayDate(row.date)],
            ['Status', statusLabel(row.status)],
            [
              out ? 'Check-out time' : 'Check-in time',
              displayTime(out ? row.checkOut : row.checkIn, row.date),
            ],
            ['Location', location],
            [
              'Latitude',
              out
                ? (raw.check_out_latitude ?? raw.checkOutLatitude)
                : raw.latitude,
            ],
            [
              'Longitude',
              out
                ? (raw.check_out_longitude ?? raw.checkOutLongitude)
                : raw.longitude,
            ],
            ['Remark', out ? row.outRemark : row.inRemark],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-ink-500">{label}</dt>
              <dd className="mt-1 font-medium">{value ?? '—'}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Modal>
  )
}

export function LeaveDialog({ target, api, onClose, onSaved }) {
  const [form, setForm] = useState({
    user_id: userId(target.user),
    user_name: userName(target.user),
    from_date: target.date,
    to_date: target.date,
    reason: '',
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const busy = useRef(false)
  const submit = async (event) => {
    event.preventDefault()
    if (busy.current) return
    if (!form.user_id) {
      setError('This user has no ID.')
      return
    }
    if (form.to_date < form.from_date) {
      setError('End date must be on or after start date.')
      return
    }
    busy.current = true
    setSaving(true)
    setError('')
    try {
      await api.grantLeave({ ...form, reason: form.reason.trim() || 'Leave' })
      await onSaved('Leave granted successfully.')
      onClose()
    } catch (e) {
      setError(e.message)
    } finally {
      busy.current = false
      setSaving(false)
    }
  }
  return (
    <Modal
      open
      title={`Grant leave — ${form.user_name}`}
      onClose={() => !saving && onClose()}
    >
      <form onSubmit={submit} className="space-y-4">
        <ErrorMessage error={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          {[
            ['from_date', 'From date'],
            ['to_date', 'To date'],
          ].map(([key, label]) => (
            <Field key={key} label={label}>
              <input
                required
                type="date"
                className="input"
                min={key === 'to_date' ? form.from_date : undefined}
                value={form[key]}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
              />
            </Field>
          ))}
        </div>
        <Field label="Reason">
          <textarea
            className="input"
            value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })}
          />
        </Field>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="btn-secondary"
            disabled={saving}
            onClick={onClose}
          >
            Cancel
          </button>
          <button className="btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Grant leave'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function AttendanceForm({
  mode,
  api,
  currentUser,
  users,
  projects,
  records,
  defaultProject,
  onClose,
  onSaved,
}) {
  const self = mode === 'self'
  const assignedUser = users.find(entry => userId(entry) === userId(currentUser)) || currentUser
  const availableProjects = self ? projects.filter(project => userInProject(assignedUser, String(project.id ?? project.project_id), [], projects)) : projects
  const initialProject = availableProjects.find(project => String(project.id ?? project.project_id) === String(defaultProject || '')) || (availableProjects.length === 1 ? availableProjects[0] : null)
  const [form, setForm] = useState({
    project_id: initialProject ? String(initialProject.id ?? initialProject.project_id) : '',
    user_id: userId(currentUser),
    user_name: userName(currentUser),
    phone_number: phoneOf(currentUser),
    date: dateKey(),
    status: 'pending',
    remark: '',
    photo_selfie: '',
    photo_site: '',
    location: '',
    latitude: '',
    longitude: '',
    check_out_photo_selfie: '',
    check_out_photo_site: '',
    check_out_location: '',
    check_out_latitude: '',
    check_out_longitude: '',
    check_out_time: '',
  })
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState({})
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState('')
  const busy = useRef(false)
  const latest = [...records]
    .reverse()
    .find(
      (r) =>
        matchesUser(r, currentUser) &&
        projectIdOf(r) === form.project_id &&
        dateKey(r.date || r.created_at) === dateKey(),
    )
  const checkedOut = Boolean(latest && valueOf(latest, OUT_KEYS))
  const checkout = self && Boolean(latest)
  const uploadingAny = Object.values(uploading).some(Boolean)
  const locked = saving || uploadingAny || locating
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }))
  const resetProject = (value) =>
    setForm((prev) => ({
      ...prev,
      project_id: value,
      photo_selfie: '',
      photo_site: '',
      latitude: '',
      longitude: '',
      location: '',
      check_out_photo_selfie: '',
      check_out_photo_site: '',
      check_out_latitude: '',
      check_out_longitude: '',
      check_out_location: '',
    }))
  const capturePosition = () => new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation is unavailable on this device.'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      position => resolve(position.coords),
      () => reject(new Error('Could not capture GPS location. Allow location access and try again.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    )
  })
  const updatePosition = (coords) => {
    const prefix = checkout ? 'check_out_' : ''
    setForm(prev => ({ ...prev,
      [`${prefix}latitude`]: String(coords.latitude),
      [`${prefix}longitude`]: String(coords.longitude),
      [`${prefix}location`]: `${coords.latitude}, ${coords.longitude}`,
    }))
  }
  const capture = async () => {
    setLocating(true)
    setError('')
    try { updatePosition(await capturePosition()) }
    catch (error) { setError(error.message) }
    finally { setLocating(false) }
  }
  const upload = async (file, key) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Choose an image file.')
      return
    }
    setUploading((prev) => ({ ...prev, [key]: true }))
    setError('')
    try {
      set(
        key,
        await api.upload(file, { id: form.user_id, name: form.user_name }),
      )
    } catch (e) {
      setError(e.message)
    } finally {
      setUploading((prev) => ({ ...prev, [key]: false }))
    }
  }
  const photoInput = (key, label, kind) => (
    <Field key={key} label={label}>
      <input
        type="file"
        accept="image/*"
        capture={
          self ? (kind === 'selfie' ? 'user' : 'environment') : undefined
        }
        className="input"
        disabled={locked || (self && checkedOut)}
        onChange={(e) => {
          upload(e.target.files?.[0], key)
          e.target.value = ''
        }}
      />
      {uploading[key] ? (
        <p className="mt-1 text-sm">Uploading…</p>
      ) : form[key] ? (
        <img
          alt={label}
          src={photoUrl(form[key])}
          className="mt-2 h-24 w-24 rounded-lg object-cover"
        />
      ) : null}
    </Field>
  )
  const submit = async (event) => {
    event.preventDefault()
    if (busy.current || locked) return
    setError('')
    try {
      if (
        !form.project_id ||
        !form.user_id ||
        !form.user_name.trim() ||
        !form.date
      )
        throw new Error('Project, staff member, name, and date are required.')
      let payload = {
        ...form,
        day: new Date(`${form.date}T00:00:00`).toLocaleDateString('en-US', {
          weekday: 'long',
        }),
      }
      if (self) {
        if (checkedOut)
          throw new Error(
            'You have already checked in and out for this project today.',
          )
        const prefix = checkout ? 'check_out_' : ''
        if (!form[`${prefix}photo_selfie`] || !form[`${prefix}photo_site`])
          throw new Error('Upload a selfie and site photo before submitting.')
        const project = availableProjects.find(p => String(p.id ?? p.project_id) === form.project_id)
        if (!project) throw new Error('You can only mark attendance for a project assigned to you.')
        const fence = attendanceFence(project)
        if (!fence) throw new Error('No valid assigned attendance location. Ask an administrator to configure it.')
        // Re-read GPS at submission so an earlier in-range reading cannot be reused after leaving.
        busy.current = true
        setSaving(true)
        const position = await capturePosition()
        updatePosition(position)
        const { lat, lng } = validateAttendancePosition(position, fence)
        payload = {
          user_id: userId(currentUser),
          photo_selfie: form[`${prefix}photo_selfie`],
          photo_site: form[`${prefix}photo_site`],
          location: `${lat}, ${lng}`,
          latitude: String(lat),
          longitude: String(lng),
        }
        if (!checkout)
          payload = {
            ...payload,
            project_id: form.project_id,
            user_name: userName(currentUser),
            phone_number: phoneOf(currentUser),
            date: dateKey(),
            day: new Date().toLocaleDateString('en-US', { weekday: 'long' }),
            status: 'pending',
          }
        if (checkout && !attendanceId(latest))
          throw new Error(
            'The check-in record has no ID. Refresh attendance and try again.',
          )
      } else {
        for (const key of [
          'latitude',
          'longitude',
          'check_out_latitude',
          'check_out_longitude',
        ]) {
          if (form[key] !== '' && finiteNumber(form[key]) == null)
            throw new Error('Coordinates must be valid numbers.')
          payload[key] = finiteNumber(form[key]) ?? undefined
        }
        payload.check_out_time = form.check_out_time
          ? new Date(form.check_out_time).toISOString()
          : undefined
      }
      busy.current = true
      setSaving(true)
      if (checkout) await api.checkout(attendanceId(latest), payload)
      else {
        const created = await api.create(payload)
        if (!self && payload.status !== 'pending' && attendanceId(created)) {
          try {
            await api.status(attendanceId(created), payload.status)
          } catch (e) {
            await onSaved(
              `Attendance created, but status update failed: ${e.message}`,
            )
            onClose()
            return
          }
        }
      }
      await onSaved(
        self
          ? checkout
            ? 'Checked out successfully.'
            : 'Checked in successfully.'
          : 'Attendance created successfully.',
      )
      onClose()
    } catch (e) {
      setError(e.message)
    } finally {
      busy.current = false
      setSaving(false)
    }
  }
  return (
    <Modal
      open
      title={self ? (checkout ? 'Check Out' : 'Check In') : 'New Attendance'}
      onClose={() => !locked && onClose()}
      width="max-w-3xl"
    >
      <form onSubmit={submit} className="space-y-5">
        <ErrorMessage error={error} />
        {self && !availableProjects.length && <p role="status" className="text-sm text-amber-700">No projects are assigned to you. Ask an administrator to assign a project before marking attendance.</p>}
        {self && checkedOut && (
          <p
            role="status"
            className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"
          >
            You have already completed attendance for this project today.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Project">
            <select
              className="input"
              required
              value={form.project_id}
              disabled={locked}
              onChange={(e) => resetProject(e.target.value)}
            >
              <option value="">Select project</option>
              {availableProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name || p.project_name}
                </option>
              ))}
            </select>
          </Field>
          {!self && (
            <>
              <Field label="Staff member">
                <select
                  className="input"
                  required
                  disabled={locked}
                  value={form.user_id}
                  onChange={(e) => {
                    const u = users.find((u) => userId(u) === e.target.value)
                    setForm((prev) => ({
                      ...prev,
                      user_id: e.target.value,
                      user_name: userName(u),
                      phone_number: phoneOf(u),
                    }))
                  }}
                >
                  {!users.some((u) => userId(u) === userId(currentUser)) && (
                    <option value={userId(currentUser)}>
                      {userName(currentUser)}
                    </option>
                  )}
                  {users.map((u) => (
                    <option key={userId(u)} value={userId(u)}>
                      {userName(u)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Name">
                <input
                  className="input"
                  required
                  value={form.user_name}
                  onChange={(e) => set('user_name', e.target.value)}
                />
              </Field>
              <Field label="Phone">
                <input
                  className="input"
                  type="tel"
                  value={form.phone_number}
                  onChange={(e) => set('phone_number', e.target.value)}
                />
              </Field>
              <Field label="Date">
                <input
                  className="input"
                  type="date"
                  required
                  value={form.date}
                  onChange={(e) => set('date', e.target.value)}
                />
              </Field>
              <Field label="Status">
                <select
                  className="input"
                  value={form.status}
                  onChange={(e) => set('status', e.target.value)}
                >
                  {['pending', 'present', 'half_day', 'absent'].map((s) => (
                    <option key={s} value={s}>
                      {statusLabel(s)}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
        </div>
        {(self ? [checkout ? 'check_out_' : ''] : ['', 'check_out_']).map(
          (prefix) => (
            <section key={prefix} className="space-y-4 rounded-xl border p-4">
              <h3 className="font-semibold">
                {prefix ? 'Check-out details' : 'Check-in details'}
              </h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {photoInput(`${prefix}photo_selfie`, 'Selfie', 'selfie')}
                {photoInput(`${prefix}photo_site`, 'Site photo', 'site')}
              </div>
              <Field label="Location">
                <input
                  className="input"
                  readOnly={self}
                  value={form[`${prefix}location`]}
                  onChange={(e) => set(`${prefix}location`, e.target.value)}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                {['latitude', 'longitude'].map((coord) => (
                  <Field key={coord} label={coord}>
                    <input
                      className="input"
                      type="number"
                      step="any"
                      min={coord === 'latitude' ? -90 : -180}
                      max={coord === 'latitude' ? 90 : 180}
                      readOnly={self}
                      value={form[`${prefix}${coord}`]}
                      onChange={(e) => set(`${prefix}${coord}`, e.target.value)}
                    />
                  </Field>
                ))}
              </div>
              {self && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={capture}
                  disabled={locked || checkedOut}
                >
                  {locating ? 'Locating…' : 'Use GPS'}
                </button>
              )}
              {!self && prefix && (
                <Field label="Check-out time">
                  <input
                    className="input"
                    type="datetime-local"
                    value={form.check_out_time}
                    onChange={(e) => set('check_out_time', e.target.value)}
                  />
                </Field>
              )}
            </section>
          ),
        )}
        {!self && (
          <Field label="Remark">
            <textarea
              className="input"
              value={form.remark}
              onChange={(e) => set('remark', e.target.value)}
            />
          </Field>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="btn-secondary"
            disabled={locked}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="btn-primary"
            disabled={locked || (self && checkedOut)}
          >
            {saving
              ? 'Saving…'
              : self
                ? checkout
                  ? 'Check Out'
                  : 'Check In'
                : 'Save attendance'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

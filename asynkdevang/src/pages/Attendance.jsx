import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Download, Eye, History, Plus, RefreshCw } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import Modal from '../components/Modal'
import {
  AttendanceForm,
  AttendancePreview,
  Field,
  LeaveDialog,
  StatusPill,
} from '../components/attendance/AttendanceDialogs'
import { createAttendanceApi } from '../lib/attendanceApi'
import { exportAttendance } from '../lib/attendanceExport'
import {
  attendanceId,
  dateKey,
  dateRange,
  displayDate,
  displayTime,
  expandAttendance,
  leaveCovers,
  matchesUser,
  phoneOf,
  projectIdOf,
  statusLabel,
  userId,
  userInProject,
  userName,
} from '../lib/attendance'

const DATE_OPTIONS = [
  ['all', 'All dates'],
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['last-week', 'Last 7 days'],
  ['last-month', 'Last month'],
  ['monthly', 'Monthly'],
  ['custom-range', 'Custom range'],
]
const STATUS_OPTIONS = ['pending', 'present', 'half_day', 'absent', 'leave']
const TABS = [
  ['attendance', 'Attendance'],
  ['checked', 'Checked In'],
  ['checked-out', 'Checked Out'],
  ['not-checked', 'Not Checked'],
  ['users', 'Staff'],
  ['leave', 'Leave'],
]
function Select({ label, value, onChange, options }) {
  return (
    <Field label={label}>
      <select
        className="input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
    </Field>
  )
}

export default function Attendance() {
  const { authToken, user: currentUser, projects, activeProjectId } = useApp()
  const { projectId: routeProject, userId: historyUserId } = useParams()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const api = useMemo(() => createAttendanceApi(authToken), [authToken])
  const initialTab = params.get('tab')
  const [tab, setTab] = useState(
    initialTab === 'today'
      ? 'attendance'
      : initialTab === 'all'
        ? 'attendance'
        : TABS.some(([key]) => key === initialTab)
          ? initialTab
          : 'attendance',
  )
  const [preset, setPreset] = useState(initialTab === 'today' ? 'today' : 'all')
  const [today, setToday] = useState(dateKey())
  const [month, setMonth] = useState(today.slice(0, 7))
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const projectFilter = routeProject || params.get('project_id') || ''
  const [userFilter, setUserFilter] = useState('')
  const [status, setStatus] = useState('')
  const [type, setType] = useState('')
  const [query, setQuery] = useState('')
  const [records, setRecords] = useState([])
  const [users, setUsers] = useState([])
  const [leaves, setLeaves] = useState([])
  const [recordsReady, setRecordsReady] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [usersReady, setUsersReady] = useState(false)
  const [leavesReady, setLeavesReady] = useState(false)
  const [formMode, setFormMode] = useState('')
  const [preview, setPreview] = useState(null)
  const [leaveTarget, setLeaveTarget] = useState(null)
  const [confirmation, setConfirmation] = useState(null)
  const [saving, setSaving] = useState(false)
  const [exporting, setExporting] = useState(false)
  const savingRef = useRef(false)
  const requestId = useRef(0)
  const currentUserId = userId(currentUser)
  const normalizedRole = String(currentUser?.role || '').trim().toLowerCase().replace(/[\s-]+/g, '_')
  const isAdmin = ['admin', 'super_admin', 'site_admin'].includes(normalizedRole)
  const viewedHistoryUserId = isAdmin ? historyUserId : ''

  useEffect(() => {
    const timer = setInterval(() => setToday(dateKey()), 30000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    const selected = params.get('tab')
    if (TABS.some(([key]) => key === selected)) setTab(selected)
    else if (selected === 'today' || selected === 'all') {
      setTab('attendance')
      setPreset(selected === 'today' ? 'today' : 'all')
    }
  }, [params])
  useEffect(() => {
    if (historyUserId && !isAdmin) {
      navigate('/attendance', { replace: true })
      return
    }
    if (viewedHistoryUserId) {
      setTab('attendance')
      setPreset('all')
      setUserFilter('')
      setStatus('')
      setType('')
      setQuery('')
    }
  }, [historyUserId, isAdmin, navigate, viewedHistoryUserId])
  useEffect(() => {
    if (
      !loading &&
      recordsReady &&
      params.get('mark_attendance') === '1' &&
      window.matchMedia('(max-width: 768px)').matches
    ) {
      setFormMode('self')
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.delete('mark_attendance')
          return next
        },
        { replace: true },
      )
    }
  }, [loading, recordsReady, params, setParams])
  const selectTab = (next) => {
    setTab(next)
    setParams(
      (prev) => {
        const nextParams = new URLSearchParams(prev)
        nextParams.set('tab', next)
        return nextParams
      },
      { replace: true },
    )
  }
  const load = useCallback(async () => {
    const id = ++requestId.current
    setLoading(true)
    setLoadError('')
    const results = await Promise.allSettled([
      api.list(isAdmin ? historyUserId : currentUserId),
      api.users(),
      api.leaves(),
    ])
    if (id !== requestId.current) return
    const problems = []
    if (results[0].status === 'fulfilled') {
      setRecords(isAdmin ? results[0].value : results[0].value.filter((record) => matchesUser(record, currentUser)))
      setRecordsReady(true)
    } else {
      setRecords([])
      setRecordsReady(false)
      problems.push(`Attendance: ${results[0].reason.message}`)
    }
    if (results[1].status === 'fulfilled') {
      setUsers(isAdmin ? results[1].value : (currentUser ? [currentUser] : []))
      setUsersReady(true)
    } else {
      setUsers([])
      setUsersReady(false)
      problems.push(`Staff: ${results[1].reason.message}`)
    }
    if (results[2].status === 'fulfilled') {
      setLeaves(isAdmin ? results[2].value : results[2].value.filter((leave) => matchesUser(leave, currentUser)))
      setLeavesReady(true)
    } else {
      setLeaves([])
      setLeavesReady(false)
      problems.push(`Leave: ${results[2].reason.message}`)
    }
    setLoadError(problems.join(' '))
    setLoading(false)
  }, [api, currentUser, currentUserId, historyUserId, isAdmin])
  useEffect(() => {
    load()
    return () => {
      requestId.current += 1
    }
  }, [load])
  const saved = async (message) => {
    setNotice(message)
    setError('')
    await load()
  }
  const expanded = useMemo(
    () => expandAttendance(records, users),
    [records, users],
  )
  const projectRows = useMemo(
    () =>
      expanded.filter(
        (row) => !projectFilter || row.projectId === projectFilter,
      ),
    [expanded, projectFilter],
  )
  const projectUsers = useMemo(
    () =>
      users.filter(
        (user) =>
          (!viewedHistoryUserId || userId(user) === viewedHistoryUserId) &&
          userInProject(user, projectFilter, records, projects),
      ),
    [users, viewedHistoryUserId, projectFilter, records, projects],
  )
  const range = dateRange(preset, { today, month, from, to })
  const invalidRange = Boolean(
    (preset === 'custom-range' && (!from || !to || from > to)) ||
      (preset === 'monthly' && !month),
  )
  const targetDate =
    preset === 'yesterday'
      ? range.from
      : preset === 'custom-range'
        ? from || today
        : today
  const onLeave = (user, day) =>
    leaves.some((leave) => matchesUser(leave, user) && leaveCovers(leave, day))
  const todayRows = projectRows.filter((row) => row.date === today)
  const pendingUsers = (
    !recordsReady || !usersReady || !leavesReady ? [] : projectUsers
  ).filter(
    (user) =>
      !projectRows.some(
        (row) => row.date === targetDate && matchesUser(row.raw, user),
      ) && !onLeave(user, targetDate),
  )
  const leaveUsers = projectUsers.filter((user) => onLeave(user, targetDate))
  const selectedUser = users.find(
    (user) => userId(user) === (viewedHistoryUserId || userFilter),
  )
  const search = (value) =>
    String(value ?? '')
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  const staffMatches = (user) =>
    (!userFilter || userId(user) === userFilter) &&
    [userName(user), phoneOf(user), user.email, user.role].some(search)
  const filteredUsers = (
    tab === 'not-checked'
      ? pendingUsers
      : tab === 'leave'
        ? leaveUsers
        : projectUsers
  ).filter(staffMatches)
  const filteredRows = projectRows.filter((row) => {
    if (invalidRange) return false
    if (userFilter && (!selectedUser || !matchesUser(row.raw, selectedUser)))
      return false
    if (
      (range.from && row.date < range.from) ||
      (range.to && row.date > range.to)
    )
      return false
    if (status && row.status !== status) return false
    if (
      (tab === 'checked' && !row.checkIn) ||
      (tab === 'checked-out' && !row.checkOut)
    )
      return false
    if (
      (tab === 'checked' || tab === 'checked-out') &&
      preset === 'all' &&
      row.date !== today
    )
      return false
    if (
      (type === 'checked_in' && !row.checkIn) ||
      (type === 'checked_out' && !row.checkOut) ||
      (type === 'not_checked_in' && (row.checkIn || row.checkOut))
    )
      return false
    return [row.name, row.phone, row.date, row.location, row.status].some(
      search,
    )
  })
  const uniquePeople = (rows) =>
    new Set(
      rows.map((row) =>
        row.user ? userId(row.user) : row.raw.user_id || row.phone || row.name,
      ),
    ).size
  const counts = {
    attendance: projectRows.length,
    checked: uniquePeople(todayRows.filter((row) => row.checkIn)),
    'checked-out': uniquePeople(todayRows.filter((row) => row.checkOut)),
    'not-checked': usersReady && leavesReady ? pendingUsers.length : '—',
    users: usersReady ? projectUsers.length : '—',
    leave: leavesReady ? leaveUsers.length : '—',
  }
  const isStaffView = ['users', 'not-checked', 'leave'].includes(tab)
  const historyName = selectedUser
    ? userName(selectedUser)
    : expanded[0]?.name || 'Staff member'

  const performStatus = async () => {
    if (!confirmation || savingRef.current) return
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      let id = confirmation.id
      if (!id) {
        // Refresh before creating so a check-in recorded since the list loaded is updated, not duplicated.
        const fresh = await api.list(isAdmin ? historyUserId : currentUserId)
        const existing = fresh.find(
          (r) =>
            matchesUser(r, confirmation.user) &&
            dateKey(r.date || r.created_at) === confirmation.date &&
            (!projectFilter || projectIdOf(r) === projectFilter),
        )
        id = attendanceId(existing)
        if (!id) {
          const pid =
            projectFilter ||
            activeProjectId ||
            projectIdOf(confirmation.user) ||
            (projects.length === 1 ? String(projects[0].id) : '')
          if (!pid)
            throw new Error('Select a project before marking attendance.')
          const uid = userId(confirmation.user)
          if (!uid) throw new Error('This staff member has no user ID.')
          const created = await api.create({
            project_id: String(pid),
            user_id: uid,
            user_name: userName(confirmation.user),
            phone_number: phoneOf(confirmation.user),
            date: confirmation.date,
            status: confirmation.status,
          })
          id = attendanceId(created)
          if (!id) {
            await saved(
              'Attendance was created. Refresh to verify its status; the server returned no record ID.',
            )
            setConfirmation(null)
            return
          }
          // Remember the created ID if PATCH fails, so retry cannot create a second record.
          setConfirmation((prev) => ({ ...prev, id }))
        }
      }
      await api.status(id, confirmation.status)
      setConfirmation(null)
      await saved(`Attendance marked ${statusLabel(confirmation.status)}.`)
    } catch (e) {
      setError(e.message)
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }
  const askStatus = (row, nextStatus, user) => {
    setError('')
    setConfirmation({
      id: row?.id || '',
      user,
      name: row?.name || userName(user),
      date: row?.date || targetDate,
      status: nextStatus,
    })
  }
  const reset = () => {
    setPreset('all')
    setMonth(today.slice(0, 7))
    setFrom('')
    setTo('')
    setStatus('')
    setType('')
    setQuery('')
    setUserFilter('')
    if (!routeProject)
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.delete('project_id')
          return next
        },
        { replace: true },
      )
  }
  const doExport = async (kind) => {
    if (exporting) return
    setExporting(true)
    setError('')
    try {
      const columns = isStaffView
        ? [
            'Name',
            'Email',
            'Phone',
            'Role',
            ...(tab === 'users' ? [] : ['Date', 'Status']),
          ]
        : [
            'Name',
            'Phone',
            'Project',
            'Date',
            'Check In',
            'Check Out',
            'Location',
            'Status',
            'Check-in Remark',
            'Check-out Remark',
          ]
      const data = isStaffView
        ? filteredUsers.map((user) => [
            userName(user),
            user.email || '—',
            phoneOf(user),
            user.role || '—',
            ...(tab === 'users'
              ? []
              : [
                  displayDate(targetDate),
                  tab === 'leave' ? 'Leave' : 'Not checked in',
                ]),
          ])
        : filteredRows.map((row) => [
            row.name,
            row.phone,
            projects.find((p) => String(p.id) === row.projectId)?.name ||
              row.projectId,
            displayDate(row.date),
            displayTime(row.checkIn, row.date),
            displayTime(row.checkOut, row.date),
            row.location,
            statusLabel(row.status),
            row.inRemark,
            row.outRemark,
          ])
      await exportAttendance({
        kind,
        title: viewedHistoryUserId
          ? `${historyName} Attendance History`
          : `Attendance ${TABS.find(([key]) => key === tab)?.[1]}`,
        metadata: {
          Project:
            projects.find((p) => String(p.id) === projectFilter)?.name ||
            'All projects',
          Dates:
            range.from || range.to
              ? `${range.from || 'Any'} to ${range.to || 'Any'}`
              : tab === 'checked' || tab === 'checked-out'
                ? today
                : 'All dates',
          Status: status ? statusLabel(status) : 'All',
          'Attendance type': type || 'All',
          Staff: selectedUser ? userName(selectedUser) : 'All staff',
          Search: query || 'All',
        },
        columns,
        rows: data,
      })
    } catch (e) {
      setError(e.message)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1500px]">
      <PageHeader
        crumbs={[
          { label: 'Projects', to: '/projects' },
          {
            label: 'Attendance',
            to: viewedHistoryUserId ? '/attendance' : undefined,
          },
          ...(viewedHistoryUserId ? [{ label: historyName }] : []),
        ]}
        title={
          viewedHistoryUserId ? `${historyName} — Attendance History` : 'Attendance'
        }
        description={
          viewedHistoryUserId
            ? [selectedUser?.email, phoneOf(selectedUser)]
                .filter(Boolean)
                .join(' · ') || 'Review staff attendance history.'
            : 'Review staff attendance, site photos, timings, and leave.'
        }
        tint
        actions={
          <>
            {isAdmin && (
              <>
                <button
                  className="btn-secondary"
                  onClick={() => doExport('excel')}
                  disabled={loading || exporting || invalidRange}
                >
                  <Download size={15} />
                  Export Excel
                </button>
                <button
                  className="btn-secondary"
                  onClick={() => doExport('pdf')}
                  disabled={loading || exporting || invalidRange}
                >
                  <Download size={15} />
                  {exporting ? 'Exporting…' : 'Export PDF'}
                </button>
              </>
            )}
            <button className="btn-secondary" onClick={load} disabled={loading}>
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
            {!viewedHistoryUserId && (
              <button
                className="btn-primary"
                onClick={() => setFormMode('self')}
                disabled={loading || !recordsReady}
              >
                <Plus size={15} />
                Mark my attendance
              </button>
            )}
            {isAdmin && (
              <button
                className="btn-secondary"
                onClick={() => setFormMode('create')}
                disabled={loading}
              >
                <Plus size={15} />
                New attendance
              </button>
            )}
          </>
        }
      />
      {(loadError || error) && (
        <p
          role="alert"
          className="mb-4 rounded-xl bg-rose-50 p-4 text-sm text-rose-700"
        >
          {error || loadError}
        </p>
      )}
      {notice && (
        <div
          role="status"
          className="mb-4 flex items-start justify-between gap-3 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800"
        >
          <p>{notice}</p>
          <button
            className="btn-ghost"
            aria-label="Dismiss notification"
            onClick={() => setNotice('')}
          >
            ×
          </button>
        </div>
      )}
      {!viewedHistoryUserId && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              className={`card min-w-0 p-3 text-left transition sm:p-5 ${tab === key ? 'ring-2 ring-brand-400 bg-brand-50' : ''}`}
              aria-pressed={tab === key}
              onClick={() => selectTab(key)}
            >
              <p className="text-sm font-semibold">{label}</p>
              <p className="num mt-4 text-3xl font-bold">{counts[key]}</p>
              <p className="mt-2 text-xs text-ink-500">
                {key === 'not-checked' || key === 'leave'
                  ? displayDate(targetDate)
                  : key === 'checked' || key === 'checked-out'
                    ? 'Today'
                    : key === 'users'
                      ? 'Registered staff'
                      : 'Attendance records'}
              </p>
            </button>
          ))}
        </div>
      )}
      <section className="card mt-6">
        <div className="space-y-4 border-b p-4 sm:p-6">
          <h2 className="text-xl font-bold">
            {viewedHistoryUserId
              ? 'Attendance History'
              : TABS.find(([key]) => key === tab)?.[1]}
          </h2>
          <div
            role="region"
            aria-label="Attendance filters"
            tabIndex={0}
            className="scrollbar-hidden grid grid-flow-col auto-cols-[200px] gap-3 overflow-x-auto overscroll-x-contain p-1 lg:grid-flow-row lg:auto-cols-auto lg:grid-cols-2 xl:grid-cols-4"
          >
            {!routeProject && (
              <Select
                label="Project"
                value={projectFilter}
                onChange={(value) =>
                  setParams(
                    (prev) => {
                      const next = new URLSearchParams(prev)
                      value
                        ? next.set('project_id', value)
                        : next.delete('project_id')
                      return next
                    },
                    { replace: true },
                  )
                }
                options={[
                  ['', 'All projects'],
                  ...projects.map((p) => [String(p.id), p.name]),
                ]}
              />
            )}
            {tab !== 'users' && (
              <Select
                label="Date period"
                value={preset}
                onChange={setPreset}
                options={DATE_OPTIONS}
              />
            )}
            {!viewedHistoryUserId && (
              <Select
                label="Staff member"
                value={userFilter}
                onChange={setUserFilter}
                options={[
                  ['', 'All staff'],
                  ...projectUsers.map((u) => [userId(u), userName(u)]),
                ]}
              />
            )}
            {!isStaffView && (
              <>
                <Select
                  label="Status"
                  value={status}
                  onChange={setStatus}
                  options={[
                    ['', 'All statuses'],
                    ...STATUS_OPTIONS.map((s) => [s, statusLabel(s)]),
                  ]}
                />
                <Select
                  label="Attendance type"
                  value={type}
                  onChange={setType}
                  options={[
                    ['', 'All types'],
                    ['checked_in', 'Checked in'],
                    ['checked_out', 'Checked out'],
                    ['not_checked_in', 'Not checked in'],
                  ]}
                />
              </>
            )}
            {preset === 'monthly' && (
              <Field label="Month">
                <input
                  type="month"
                  className="input"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                />
              </Field>
            )}
            {preset === 'custom-range' && (
              <>
                <Field label="From date">
                  <input
                    type="date"
                    className="input"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                  />
                </Field>
                <Field label="To date">
                  <input
                    type="date"
                    className="input"
                    min={from}
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                  />
                </Field>
              </>
            )}
            <Field label="Search">
              <input
                className="input"
                type="search"
                placeholder="Name, phone, date, location…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </Field>
            <div className="flex items-end">
              <button className="btn-secondary" onClick={reset}>
                Clear filters
              </button>
            </div>
          </div>
          {invalidRange && (
            <p role="alert" className="text-sm text-rose-700">
              Select a valid date range with the end on or after the start.
            </p>
          )}
          {(tab === 'not-checked' || tab === 'leave') && (
            <p className="text-sm text-ink-500">
              Showing{' '}
              {tab === 'leave'
                ? 'approved leave'
                : 'staff without an attendance record'}{' '}
              for {displayDate(targetDate)}. Use Yesterday or a custom start
              date to change the day.
            </p>
          )}
        </div>
        <div className="p-4 sm:p-6">
          {loading ? (
            <p role="status" className="py-8 text-center text-ink-500">
              Loading attendance…
            </p>
          ) : (
            <>
              {isStaffView ? (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Phone</th>
                        <th>
                          {tab === 'users' ? 'Email / Role' : 'Date / Status'}
                        </th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!invalidRange &&
                        filteredUsers.map((user) => (
                          <tr key={userId(user)}>
                            <td className="font-medium">
                              <Link
                                className="text-brand-700 hover:underline"
                                to={`/attendance/user/${userId(user)}`}
                              >
                                {userName(user)}
                              </Link>
                            </td>
                            <td>{phoneOf(user) || '—'}</td>
                            <td>
                              {tab === 'users' ? (
                                <>
                                  {user.email || '—'}
                                  <p className="mt-1 text-xs text-ink-500">
                                    {user.role}
                                  </p>
                                </>
                              ) : (
                                <>
                                  {displayDate(targetDate)}
                                  <p className="mt-1">
                                    <StatusPill
                                      status={
                                        tab === 'leave' ? 'leave' : 'pending'
                                      }
                                    />
                                  </p>
                                  {tab === 'leave' &&
                                    leaves
                                      .filter(
                                        (l) =>
                                          matchesUser(l, user) &&
                                          leaveCovers(l, targetDate),
                                      )
                                      .map((l, i) => (
                                        <p
                                          key={l.id || i}
                                          className="mt-2 text-xs text-ink-500"
                                        >
                                          {displayDate(l.from_date)} –{' '}
                                          {displayDate(l.to_date)}:{' '}
                                          {l.reason || 'Leave'}
                                        </p>
                                      ))}
                                </>
                              )}
                            </td>
                            <td>
                              <div className="flex flex-wrap gap-2">
                                <button
                                  className="btn-secondary btn-sm"
                                  onClick={() =>
                                    navigate(`/attendance/user/${userId(user)}`)
                                  }
                                >
                                  <History size={14} />
                                  History
                                </button>
                                {tab === 'not-checked' &&
                                  usersReady &&
                                  leavesReady &&
                                  ['present', 'half_day', 'absent'].map((s) => (
                                    <button
                                      key={s}
                                      className="btn-secondary btn-sm"
                                      disabled={saving}
                                      onClick={() => askStatus(null, s, user)}
                                    >
                                      {statusLabel(s)}
                                    </button>
                                  ))}
                                {isAdmin && tab !== 'leave' && (
                                  <button
                                    className="btn-secondary btn-sm"
                                    onClick={() =>
                                      setLeaveTarget({ user, date: targetDate })
                                    }
                                  >
                                    Grant leave
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      {(invalidRange || !filteredUsers.length) && (
                        <tr>
                          <td
                            colSpan={4}
                            className="py-10 text-center text-ink-500"
                          >
                            {(!usersReady || !leavesReady) && tab !== 'users'
                              ? 'Staff or leave information could not be loaded. Refresh to try again.'
                              : 'No staff found for these filters.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              ) : (
                <>
                  <div className="space-y-3 md:hidden">
                    {filteredRows.map((row) => (
                      <article className="rounded-xl border p-4" key={row.key}>
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <button
                            className="break-words text-left font-semibold text-brand-700"
                            onClick={() => setPreview(row)}
                          >
                            {row.name}
                          </button>
                          <StatusPill status={row.status} />
                        </div>
                        <p className="mt-1 text-sm text-ink-500">
                          {displayDate(row.date)} · {row.phone || 'No phone'}
                        </p>
                        <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                          <div>
                            <p className="text-ink-500">Check in</p>
                            <p>{displayTime(row.checkIn, row.date)}</p>
                            <p className="mt-1 text-xs">{row.inRemark}</p>
                          </div>
                          <div>
                            <p className="text-ink-500">Check out</p>
                            <p>{displayTime(row.checkOut, row.date)}</p>
                            <p className="mt-1 text-xs">{row.outRemark}</p>
                          </div>
                        </div>
                        <p className="mt-3 break-words text-sm text-ink-500">
                          {row.location}
                        </p>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button
                            className="btn-secondary btn-sm"
                            onClick={() => setPreview(row)}
                          >
                            <Eye size={14} />
                            View photos
                          </button>
                          {
                            <select
                              aria-label={`Status for ${row.name}`}
                              className="input w-auto"
                              disabled={!row.id || saving}
                              value={row.status}
                              onChange={(e) => askStatus(row, e.target.value)}
                            >
                              {['pending', 'present', 'half_day', 'absent'].map(
                                (s) => (
                                  <option key={s} value={s}>
                                    {statusLabel(s)}
                                  </option>
                                ),
                              )}
                            </select>
                          }
                        </div>
                      </article>
                    ))}
                  </div>
                  <div className="table-wrap hidden md:block">
                    <table>
                      <thead>
                        <tr>
                          <th>Name / Phone</th>
                          <th>Date</th>
                          <th>Check In</th>
                          <th>Check Out</th>
                          <th>Location</th>
                          <th>Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredRows.map((row) => (
                          <tr key={row.key}>
                            <td>
                              <button
                                className="text-left font-medium text-brand-700 hover:underline"
                                onClick={() => setPreview(row)}
                              >
                                {row.name}
                              </button>
                              <p className="mt-1 text-xs text-ink-500">
                                {row.phone}
                              </p>
                            </td>
                            <td className="whitespace-nowrap">
                              {displayDate(row.date)}
                            </td>
                            <td>
                              <p className="whitespace-nowrap">
                                {displayTime(row.checkIn, row.date)}
                              </p>
                              <p className="mt-1 text-xs text-ink-500">
                                {row.inRemark}
                              </p>
                            </td>
                            <td>
                              <p className="whitespace-nowrap">
                                {displayTime(row.checkOut, row.date)}
                              </p>
                              <p className="mt-1 text-xs text-ink-500">
                                {row.outRemark}
                              </p>
                            </td>
                            <td className="max-w-[220px] break-words">
                              {row.location}
                            </td>
                            <td>
                              <StatusPill status={row.status} />
                            </td>
                            <td>
                              <div className="flex flex-wrap gap-2">
                                <button
                                  className="btn-secondary btn-sm"
                                  onClick={() => setPreview(row)}
                                >
                                  <Eye size={14} />
                                  Preview
                                </button>
                                {
                                  <select
                                    aria-label={`Status for ${row.name}`}
                                    className="input w-auto"
                                    disabled={!row.id || saving}
                                    value={row.status}
                                    onChange={(e) =>
                                      askStatus(row, e.target.value)
                                    }
                                  >
                                    {[
                                      'pending',
                                      'present',
                                      'half_day',
                                      'absent',
                                    ].map((s) => (
                                      <option key={s} value={s}>
                                        {statusLabel(s)}
                                      </option>
                                    ))}
                                  </select>
                                }
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!filteredRows.length && (
                    <p className="py-10 text-center text-sm text-ink-500">
                      No attendance records found for these filters.
                    </p>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </section>
      {preview && (
        <AttendancePreview
          key={preview.key}
          row={preview}
          onClose={() => setPreview(null)}
        />
      )}
      {formMode && (
        <AttendanceForm
          mode={formMode}
          api={api}
          currentUser={currentUser}
          users={users}
          projects={projects}
          records={records}
          defaultProject={projectFilter || String(activeProjectId || '')}
          onClose={() => setFormMode('')}
          onSaved={saved}
        />
      )}
      {leaveTarget && isAdmin && (
        <LeaveDialog
          target={leaveTarget}
          api={api}
          onClose={() => setLeaveTarget(null)}
          onSaved={saved}
        />
      )}
      <Modal
        open={Boolean(confirmation)}
        title="Confirm status change"
        onClose={() => !saving && setConfirmation(null)}
      >
        <p className="text-sm">
          Mark {confirmation?.name} as {statusLabel(confirmation?.status)} for{' '}
          {displayDate(confirmation?.date)}?
        </p>
        {error && (
          <p role="alert" className="mt-3 text-sm text-rose-700">
            {error}
          </p>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            className="btn-secondary"
            disabled={saving}
            onClick={() => setConfirmation(null)}
          >
            Cancel
          </button>
          <button
            className="btn-primary"
            disabled={saving}
            onClick={performStatus}
          >
            {saving ? 'Saving…' : 'Confirm'}
          </button>
        </div>
      </Modal>
    </div>
  )
}

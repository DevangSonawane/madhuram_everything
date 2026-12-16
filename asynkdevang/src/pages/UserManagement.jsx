import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Users, Search, Plus, RefreshCw, SlidersHorizontal, Mail, Phone, MoreVertical, Eye, Pencil, Clock3, Trash2 } from 'lucide-react'
import { useApp } from '../context/AppContext'
import Modal from '../components/Modal'

const API_BASE_URL = 'https://api.madhuram.enterprises'

function getInitialAddUserForm() {
  return {
    name: '',
    username: '',
    email: '',
    phone_number: '',
    password: '',
    role: 'labour',
    check_in_time: '',
    check_out_time: '',
    selectedProjects: [],
  }
}

function extractUsersList(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.users)) return payload.users
  if (Array.isArray(payload?.items)) return payload.items
  if (Array.isArray(payload?.data)) return payload.data
  if (Array.isArray(payload?.data?.users)) return payload.data.users
  if (Array.isArray(payload?.data?.items)) return payload.data.items
  return []
}

function extractSingleUser(payload) {
  if (!payload || typeof payload !== 'object') return payload
  if (payload.user && typeof payload.user === 'object') return payload.user
  if (payload.data && typeof payload.data === 'object') {
    if (payload.data.user && typeof payload.data.user === 'object') return payload.data.user
    return payload.data
  }
  return payload
}

function pickFirst(...values) {
  for (const value of values) {
    if (value == null) continue
    const text = String(value).trim()
    if (text) return text
  }
  return ''
}

function formatRole(role) {
  const raw = String(role || '').trim()
  if (!raw) return 'user'
  return raw
}

function formatRoleLabel(role) {
  const raw = formatRole(role)
  return raw
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function normalizeUser(entry, index) {
  const name = pickFirst(
    entry?.name,
    [entry?.first_name, entry?.last_name].filter(Boolean).join(' '),
    entry?.full_name,
    entry?.username,
    entry?.email,
    `User ${index + 1}`,
  )

  const initials =
    name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'U'

  return {
    id: String(entry?.id || entry?.user_id || entry?.uuid || `user-${index + 1}`),
    name,
    username: pickFirst(entry?.username, entry?.user_name, entry?.email, name),
    email: pickFirst(entry?.email, entry?.mail) || '-',
    phone: pickFirst(entry?.phone_number, entry?.mobile_number, entry?.phone, entry?.contact_number) || '-',
    role: formatRole(entry?.role || entry?.designation || entry?.user_type || 'user'),
    initials,
    raw: entry,
  }
}

function getInitialEditUserForm() {
  return {
    name: '',
    username: '',
    email: '',
    phone_number: '',
    password: '',
    role: 'labour',
    check_in_time: '',
    check_out_time: '',
    selectedProjects: [],
  }
}

function getAssignedProjectValues(entry) {
  const sources = [
    entry?.project,
    entry?.projects,
    entry?.project_ids,
    entry?.projectIds,
    entry?.assigned_projects,
    entry?.project_list,
    entry?.project_id,
  ]

  return sources.reduce((values, source) => {
    if (source == null || source === '') return values
    const nextValues = Array.isArray(source) ? source : [source]
    return [...values, ...nextValues]
  }, [])
}

function projectValueId(value) {
  if (value == null) return ''
  if (typeof value === 'object') {
    return String(value.id || value.project_id || value.projectId || value.uuid || value.value || '')
  }
  return String(value)
}

function getAssignedProjectLabels(entry, projectOptions) {
  const seen = new Set()

  return getAssignedProjectValues(entry).reduce((labels, value) => {
    const id = projectValueId(value)
    const project = projectOptions.find((option) => id && String(option.id) === id)
    const label = typeof value === 'object'
      ? pickFirst(value.name, value.project_name, value.title, project?.name, id)
      : project?.name || id

    if (!label || seen.has(label)) return labels
    seen.add(label)
    return [...labels, label]
  }, [])
}

function mapUserToEditForm(entry) {
  const selectedProjects = getAssignedProjectValues(entry)
    .map(projectValueId)
    .filter(Boolean)

  return {
    name: pickFirst(entry?.name, entry?.full_name),
    username: pickFirst(entry?.username, entry?.user_name),
    email: pickFirst(entry?.email, entry?.mail),
    phone_number: pickFirst(entry?.phone_number, entry?.mobile_number, entry?.phone, entry?.contact_number),
    password: '',
    role: formatRole(entry?.role || entry?.designation || entry?.user_type || 'labour'),
    check_in_time: pickFirst(entry?.check_in_time, entry?.check_in, entry?.timings?.check_in),
    check_out_time: pickFirst(entry?.check_out_time, entry?.check_out, entry?.timings?.check_out),
    selectedProjects,
  }
}

function StatBox({ label, value }) {
  return (
    <div className="card p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-ink-500">{label}</p>
      <p className="mt-3 text-[38px] font-bold leading-none text-ink-950">{value}</p>
    </div>
  )
}

function RoleBadge({ role }) {
  const normalized = formatRole(role)
  const isAdmin = normalized === 'admin'
  return (
    <span
      className={`inline-flex rounded-full px-3 py-1 text-sm font-semibold ${
        isAdmin ? 'bg-brand-500 text-white' : 'bg-brand-50 text-brand-800'
      }`}
    >
      {normalized}
    </span>
  )
}

export default function UserManagement() {
  const { authToken, activeProject, projects, refreshWorkspace } = useApp()
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [openMenu, setOpenMenu] = useState(null)
  const [menuPosition, setMenuPosition] = useState(null)
  const [detailUser, setDetailUser] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [showAddModal, setShowAddModal] = useState(false)
  const [editUser, setEditUser] = useState(null)
  const [editLoading, setEditLoading] = useState(false)
  const [editError, setEditError] = useState('')
  const [editSaving, setEditSaving] = useState(false)
  const [editUserForm, setEditUserForm] = useState(getInitialEditUserForm())
  const [createLoading, setCreateLoading] = useState(false)
  const [createError, setCreateError] = useState('')
  const [addUserForm, setAddUserForm] = useState(getInitialAddUserForm())
  const [userToDelete, setUserToDelete] = useState(null)
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [selectedUserIds, setSelectedUserIds] = useState([])
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const [bulkDeleteLoading, setBulkDeleteLoading] = useState(false)
  const [bulkDeleteError, setBulkDeleteError] = useState('')
  const menuRef = useRef(null)

  const loadUsers = async () => {
    setLoading(true)
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/users`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load users (${response.status}).`)
      }

      const source = extractUsersList(data)
      setUsers((Array.isArray(source) ? source : []).map(normalizeUser))
    } catch (nextError) {
      setUsers([])
      setError(nextError.message || 'Unable to load users.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadUsers()
  }, [authToken])

  useEffect(() => {
    if (!showAddModal) {
      setAddUserForm(getInitialAddUserForm())
      setCreateError('')
      setCreateLoading(false)
    }
  }, [showAddModal])

  useEffect(() => {
    if (!editUser) {
      setEditUserForm(getInitialEditUserForm())
      setEditError('')
      setEditLoading(false)
      setEditSaving(false)
    }
  }, [editUser])

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setOpenMenu(null)
        setMenuPosition(null)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const roleOptions = useMemo(() => {
    const known = ['all', 'admin', 'operational_manager', 'po_officer', 'labour']
    const discovered = [...new Set(users.map((user) => user.role).filter(Boolean))]
    const ordered = [...known, ...discovered.filter((role) => !known.includes(role))]
    return ordered.map((role) => ({
      value: role,
      label: role === 'all' ? 'All roles' : formatRoleLabel(role),
    }))
  }, [users])

  const filteredUsers = useMemo(() => {
    const term = query.trim().toLowerCase()

    return users.filter((user) => {
      if (roleFilter !== 'all' && user.role !== roleFilter) return false
      if (!term) return true
      return [user.name, user.username, user.email, user.phone, user.role]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term))
    })
  }, [users, query, roleFilter])

  const allVisibleUsersSelected = filteredUsers.length > 0 && filteredUsers.every((user) => selectedUserIds.includes(user.id))

  const toggleUserSelection = (userId) => {
    setSelectedUserIds((current) =>
      current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId],
    )
  }

  const toggleAllVisibleUsers = () => {
    setSelectedUserIds((current) => {
      if (allVisibleUsersSelected) {
        const visibleIds = new Set(filteredUsers.map((user) => user.id))
        return current.filter((id) => !visibleIds.has(id))
      }

      return [...new Set([...current, ...filteredUsers.map((user) => user.id)])]
    })
  }

  const projectOptions = useMemo(
    () =>
      (projects || []).map((project) => ({
        id: String(project.id),
        name: project.name || `Project ${project.id}`,
      })),
    [projects],
  )

  const allProjectsSelected = useMemo(
    () => projectOptions.length > 0 && addUserForm.selectedProjects.length === projectOptions.length,
    [projectOptions, addUserForm.selectedProjects],
  )

  const stats = useMemo(
    () => ({
      total: users.length,
      admins: users.filter((user) => user.role === 'admin').length,
      operationalManagers: users.filter((user) => user.role === 'operational_manager').length,
      poOfficers: users.filter((user) => user.role === 'po_officer').length,
      labours: users.filter((user) => user.role === 'labour').length,
    }),
    [users],
  )

  const crumbs = [{ label: 'Dashboard', to: '/projects' }]
  if (activeProject?.name) crumbs.push({ label: activeProject.name })
  crumbs.push({ label: 'User Management' })

  const handleAddUserInputChange = (field, value) => {
    setAddUserForm((current) => ({
      ...current,
      [field]: value,
    }))
  }

  const handleAddUserRoleChange = (role) => {
    setAddUserForm((current) => ({
      ...current,
      role,
      check_in_time: role === 'labour' ? current.check_in_time : '',
      check_out_time: role === 'labour' ? current.check_out_time : '',
    }))
  }

  const handleProjectToggle = (projectId) => {
    setAddUserForm((current) => {
      const next = new Set(current.selectedProjects)
      if (next.has(projectId)) next.delete(projectId)
      else next.add(projectId)

      return {
        ...current,
        selectedProjects: Array.from(next),
      }
    })
  }

  const handleToggleAllProjects = () => {
    setAddUserForm((current) => ({
      ...current,
      selectedProjects: allProjectsSelected ? [] : projectOptions.map((project) => project.id),
    }))
  }

  const handleCreateUser = async () => {
    const payload = {
      username: addUserForm.username.trim(),
      name: addUserForm.name.trim(),
      email: addUserForm.email.trim(),
      phone_number: addUserForm.phone_number.trim(),
      password: addUserForm.password,
      role: addUserForm.role,
      project_id: 0,
      project: addUserForm.selectedProjects,
    }

    if (!payload.name || !payload.username || !payload.email || !payload.phone_number || !payload.password) {
      setCreateError('Fill in name, username, email, phone, and password.')
      return
    }

    if (payload.project.length === 0) {
      setCreateError('Select at least one project or use Select All.')
      return
    }

    setCreateLoading(true)
    setCreateError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/signup`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(payload),
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to create user (${response.status}).`)
      }

      await loadUsers()
      await refreshWorkspace?.()
      setShowAddModal(false)
    } catch (nextError) {
      setCreateError(nextError.message || 'Unable to create user.')
    } finally {
      setCreateLoading(false)
    }
  }

  const fetchUserById = async (userId) => {
    const response = await fetch(`${API_BASE_URL}/api/auth/users/${userId}`, {
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
    })

    const text = await response.text()
    const data = text ? JSON.parse(text) : null

    if (!response.ok) {
      throw new Error(data?.message || data?.detail || `Failed to load user (${response.status}).`)
    }

    return extractSingleUser(data)
  }

  const openDetailUser = async (userId) => {
    setDetailUser(null)
    setDetailError('')
    setDetailLoading(true)

    try {
      const data = await fetchUserById(userId)
      setDetailUser(normalizeUser(data, 0))
    } catch (nextError) {
      setDetailError(nextError.message || 'Unable to load user details.')
    } finally {
      setDetailLoading(false)
    }
  }

  const openEditUser = async (userId) => {
    setEditUser(null)
    setEditError('')
    setEditLoading(true)

    try {
      const data = await fetchUserById(userId)
      const normalized = normalizeUser(data, 0)
      setEditUser(normalized)
      setEditUserForm(mapUserToEditForm(data))
    } catch (nextError) {
      setEditError(nextError.message || 'Unable to load user details.')
    } finally {
      setEditLoading(false)
    }
  }

  const handleEditUserInputChange = (field, value) => {
    setEditUserForm((current) => ({
      ...current,
      [field]: value,
    }))
  }

  const handleEditUserRoleChange = (role) => {
    setEditUserForm((current) => ({
      ...current,
      role,
      check_in_time: role === 'labour' ? current.check_in_time : '',
      check_out_time: role === 'labour' ? current.check_out_time : '',
    }))
  }

  const handleEditProjectToggle = (projectId) => {
    setEditUserForm((current) => {
      const next = new Set(current.selectedProjects)
      if (next.has(projectId)) next.delete(projectId)
      else next.add(projectId)

      return {
        ...current,
        selectedProjects: Array.from(next),
      }
    })
  }

  const allEditProjectsSelected = projectOptions.length > 0 && editUserForm.selectedProjects.length === projectOptions.length

  const handleToggleAllEditProjects = () => {
    setEditUserForm((current) => ({
      ...current,
      selectedProjects: allEditProjectsSelected ? [] : projectOptions.map((project) => project.id),
    }))
  }

  const handleUpdateUser = async () => {
    if (!editUser?.id) return

    const payload = {
      username: editUserForm.username.trim(),
      name: editUserForm.name.trim(),
      email: editUserForm.email.trim(),
      phone_number: editUserForm.phone_number.trim(),
      role: editUserForm.role,
      project_id: 0,
      project: editUserForm.selectedProjects,
    }

    if (editUserForm.password.trim()) {
      payload.password = editUserForm.password
    }

    if (!payload.name || !payload.username || !payload.email || !payload.phone_number) {
      setEditError('Fill in name, username, email, and phone.')
      return
    }

    if (payload.project.length === 0) {
      setEditError('Select at least one project or use Select All.')
      return
    }

    setEditSaving(true)
    setEditError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/users/${editUser.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(payload),
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to update user (${response.status}).`)
      }

      await loadUsers()
      await refreshWorkspace?.()
      setEditUser(null)
    } catch (nextError) {
      setEditError(nextError.message || 'Unable to update user.')
    } finally {
      setEditSaving(false)
    }
  }

  const handleDeleteUser = async () => {
    if (!userToDelete?.id) return

    setDeleteLoading(true)
    setDeleteError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/auth/users/${userToDelete.id}`, {
        method: 'DELETE',
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to delete user (${response.status}).`)
      }

      await loadUsers()
      await refreshWorkspace?.()
      setUserToDelete(null)
    } catch (nextError) {
      setDeleteError(nextError.message || 'Unable to delete user.')
    } finally {
      setDeleteLoading(false)
    }
  }

  const handleBulkDeleteUsers = async () => {
    if (selectedUserIds.length === 0) return

    setBulkDeleteLoading(true)
    setBulkDeleteError('')

    try {
      await Promise.all(
        selectedUserIds.map((userId) =>
          fetch(`${API_BASE_URL}/api/auth/users/${userId}`, {
            method: 'DELETE',
            headers: {
              ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
            },
          }).then(async (response) => {
            const text = await response.text()
            const data = text ? JSON.parse(text) : null
            if (!response.ok) {
              throw new Error(data?.message || data?.detail || `Failed to delete user (${response.status}).`)
            }
            return data
          }),
        ),
      )

      await loadUsers()
      await refreshWorkspace?.()
      setSelectedUserIds([])
      setBulkDeleteOpen(false)
    } catch (nextError) {
      setBulkDeleteError(nextError.message || 'Unable to delete selected users.')
    } finally {
      setBulkDeleteLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-6 animate-fade-up">
        <div className="mb-3 flex items-center gap-1.5 text-sm text-ink-500">
          {crumbs.map((crumb, index) => (
            <React.Fragment key={`${crumb.label}-${index}`}>
              {index > 0 ? <span className="text-ink-500/50">›</span> : null}
              {crumb.to ? (
                <a href={crumb.to} className="transition-colors hover:text-brand-600">
                  {crumb.label}
                </a>
              ) : (
                <span className="font-medium text-ink-800">{crumb.label}</span>
              )}
            </React.Fragment>
          ))}
        </div>

        <div className="rounded-2xl border border-brand-100 bg-gradient-to-r from-brand-50 to-moss-400/10 p-7">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-5">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-600">
                <Users size={24} />
              </div>
              <div>
                <h1 className="text-[30px] font-bold text-ink-950">User Management</h1>
                <p className="mt-2 text-[15px] text-ink-500">
                  Create, edit, and maintain user accounts and project assignments.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button type="button" className="btn-secondary" onClick={loadUsers} disabled={loading}>
                <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
                Refresh
              </button>
              <button type="button" className="btn-primary" onClick={() => setShowAddModal(true)}>
                <Plus size={16} />
                Add User
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
        <StatBox label="Total Users" value={stats.total} />
        <StatBox label="Admins" value={stats.admins} />
        <StatBox label="Operational Managers" value={stats.operationalManagers} />
        <StatBox label="PO Officers" value={stats.poOfficers} />
        <StatBox label="Labours" value={stats.labours} />
      </div>

      <div className="mt-7 grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_240px]">
        <div className="relative">
          <Search size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-400" />
          <input
            className="input h-12 pl-12 text-[15px]"
            placeholder="Search by name, username, email, or role..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>

        <div className="relative">
          <SlidersHorizontal size={17} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-400" />
          <select
            className="input h-12 appearance-none pl-11 pr-10 text-[15px]"
            value={roleFilter}
            onChange={(event) => setRoleFilter(event.target.value)}
          >
            {roleOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <section className="card mt-7 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between border-b border-canvas-200 px-5 py-5">
          <div>
            <h2 className="text-[18px] font-bold text-ink-950">System Users</h2>
          </div>
          <div className="flex items-center gap-3 text-sm text-ink-500">
            {selectedUserIds.length > 0 ? (
              <button
                type="button"
                className="btn-danger px-3 py-2 text-sm"
                onClick={() => {
                  setBulkDeleteError('')
                  setBulkDeleteOpen(true)
                }}
              >
                Delete selected ({selectedUserIds.length})
              </button>
            ) : null}
            <span className="inline-flex min-w-[40px] items-center justify-center rounded-full bg-brand-50 px-3 py-1 font-semibold text-brand-700">
              {filteredUsers.length}
            </span>
            <span>results</span>
          </div>
        </div>

        {error ? (
          <div className="border-b border-canvas-200 bg-rose-50 px-5 py-3 text-sm text-rose-700">{error}</div>
        ) : null}

        <div className="overflow-x-auto">
          <table className="min-w-full border-collapse">
            <thead>
              <tr className="bg-canvas-50">
                <th className="w-12 border-b border-canvas-200 px-5 py-4 text-left">
                  <input
                    type="checkbox"
                    aria-label="Select all visible users"
                    checked={allVisibleUsersSelected}
                    onChange={toggleAllVisibleUsers}
                    disabled={loading || filteredUsers.length === 0}
                    className="h-4 w-4 accent-brand-600"
                  />
                </th>
                <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">User</th>
                <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Contact</th>
                <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Role</th>
                <th className="border-b border-canvas-200 px-5 py-4 text-right text-[13px] font-semibold text-ink-500">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-[15px] text-ink-500">
                    Loading users...
                  </td>
                </tr>
              ) : null}

              {!loading && filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-[15px] text-ink-500">
                    No users found.
                  </td>
                </tr>
              ) : null}

              {!loading &&
                filteredUsers.map((user) => (
                  <tr key={user.id}>
                    <td className="border-b border-canvas-200 px-5 py-5">
                      <input
                        type="checkbox"
                        aria-label={`Select ${user.name}`}
                        checked={selectedUserIds.includes(user.id)}
                        onChange={() => toggleUserSelection(user.id)}
                        className="h-4 w-4 accent-brand-600"
                      />
                    </td>
                    <td className="border-b border-canvas-200 px-5 py-5">
                      <div className="flex items-center gap-4">
                        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-canvas-100 text-[20px] font-medium text-ink-900">
                          {user.initials}
                        </div>
                        <div>
                          <p className="text-[16px] font-medium text-ink-950">{user.name}</p>
                        </div>
                      </div>
                    </td>
                    <td className="border-b border-canvas-200 px-5 py-5">
                      <div className="space-y-2 text-[15px] text-ink-700">
                        <p className="flex items-center gap-2">
                          <Mail size={15} className="text-ink-400" />
                          <span>{user.email}</span>
                        </p>
                        <p className="flex items-center gap-2">
                          <Phone size={15} className="text-ink-400" />
                          <span>{user.phone}</span>
                        </p>
                      </div>
                    </td>
                    <td className="border-b border-canvas-200 px-5 py-5">
                      <RoleBadge role={user.role} />
                    </td>
                    <td className="border-b border-canvas-200 px-5 py-5 text-right">
                      <button
                        type="button"
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-700 transition hover:bg-canvas-100"
                        onClick={(event) => {
                          const rect = event.currentTarget.getBoundingClientRect()
                          const menuWidth = 180
                          const menuHeight = 152
                          const viewportPadding = 8
                          const fitsBelow = rect.bottom + menuHeight + viewportPadding <= window.innerHeight
                          const top = fitsBelow
                            ? rect.bottom + viewportPadding
                            : Math.max(viewportPadding, rect.top - menuHeight - viewportPadding)
                          const left = Math.min(
                            Math.max(viewportPadding, rect.right - menuWidth),
                            window.innerWidth - menuWidth - viewportPadding,
                          )

                          setOpenMenu((current) => (current === user.id ? null : user.id))
                          setMenuPosition({ top, left })
                        }}
                      >
                        <MoreVertical size={18} />
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>

      {openMenu && menuPosition ? (
        <div
          ref={menuRef}
          className="fixed z-50 min-w-[180px] overflow-hidden rounded-[18px] border border-canvas-200 bg-white shadow-[0_20px_45px_rgba(15,23,42,0.14)]"
          style={{ top: menuPosition.top, left: menuPosition.left }}
        >
          <button
            type="button"
            className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-ink-800 transition hover:bg-canvas-50"
            onClick={() => {
              openDetailUser(openMenu)
              setOpenMenu(null)
              setMenuPosition(null)
            }}
          >
            <Eye size={16} />
            View
          </button>
          <button
            type="button"
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-3 text-left text-sm text-ink-800 transition hover:bg-canvas-50"
            onClick={() => {
              openEditUser(openMenu)
              setOpenMenu(null)
              setMenuPosition(null)
            }}
          >
            <Pencil size={16} />
            Edit
          </button>
          <button
            type="button"
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-3 text-left text-sm text-rose-600 transition hover:bg-rose-50"
            onClick={() => {
              const nextUser = users.find((entry) => entry.id === openMenu)
              setUserToDelete(nextUser || null)
              setDeleteError('')
              setOpenMenu(null)
              setMenuPosition(null)
            }}
          >
            <Trash2 size={16} />
            Delete
          </button>
        </div>
      ) : null}

      <Modal
        open={bulkDeleteOpen}
        onClose={() => {
          if (!bulkDeleteLoading) {
            setBulkDeleteOpen(false)
            setBulkDeleteError('')
          }
        }}
        title="Delete Selected Users"
        description="This action will permanently remove all selected user accounts."
        width="max-w-md"
      >
        <div className="space-y-5">
          {bulkDeleteError ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{bulkDeleteError}</div>
          ) : null}

          <p className="text-[15px] text-ink-700">
            Are you sure you want to delete <span className="font-semibold">{selectedUserIds.length}</span> selected users?
          </p>

          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setBulkDeleteOpen(false)
                setBulkDeleteError('')
              }}
              disabled={bulkDeleteLoading}
            >
              Cancel
            </button>
            <button type="button" className="btn-danger" onClick={handleBulkDeleteUsers} disabled={bulkDeleteLoading}>
              {bulkDeleteLoading ? 'Deleting...' : 'Delete Users'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(userToDelete)}
        onClose={() => {
          if (!deleteLoading) {
            setUserToDelete(null)
            setDeleteError('')
          }
        }}
        title="Delete User"
        description="This action will permanently remove the selected user account."
        width="max-w-md"
      >
        <div className="space-y-5">
          {deleteError ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{deleteError}</div>
          ) : null}

          <div className="rounded-2xl border border-canvas-200 bg-canvas-50 px-4 py-4">
            <p className="text-sm text-ink-500">User</p>
            <p className="mt-1 text-base font-semibold text-ink-950">{userToDelete?.name || '-'}</p>
            <p className="mt-1 text-sm text-ink-500">{userToDelete?.email || '-'}</p>
          </div>

          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setUserToDelete(null)
                setDeleteError('')
              }}
              disabled={deleteLoading}
            >
              Cancel
            </button>
            <button type="button" className="btn-danger" onClick={handleDeleteUser} disabled={deleteLoading}>
              {deleteLoading ? 'Deleting...' : 'Delete User'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={showAddModal}
        onClose={() => {
          if (!createLoading) setShowAddModal(false)
        }}
        title="Add New User"
        description="Create a new user account with specific role access."
        width="max-w-5xl"
      >
        <div className="space-y-5">
          {createError ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{createError}</div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-[160px_minmax(0,1fr)] items-center gap-x-6 gap-y-4">
            <label className="text-[15px] font-semibold text-ink-800">Name</label>
            <input
              className="input h-12"
              value={addUserForm.name}
              onChange={(event) => handleAddUserInputChange('name', event.target.value)}
            />

            <label className="text-[15px] font-semibold text-ink-800">Username</label>
            <input
              className="input h-12"
              value={addUserForm.username}
              onChange={(event) => handleAddUserInputChange('username', event.target.value)}
            />

            <label className="text-[15px] font-semibold text-ink-800">Email</label>
            <input
              className="input h-12"
              type="email"
              value={addUserForm.email}
              onChange={(event) => handleAddUserInputChange('email', event.target.value)}
            />

            <label className="text-[15px] font-semibold text-ink-800">Phone</label>
            <input
              className="input h-12"
              value={addUserForm.phone_number}
              onChange={(event) => handleAddUserInputChange('phone_number', event.target.value)}
            />

            <label className="text-[15px] font-semibold text-ink-800">Password</label>
            <input
              className="input h-12"
              type="password"
              value={addUserForm.password}
              onChange={(event) => handleAddUserInputChange('password', event.target.value)}
            />

            <label className="text-[15px] font-semibold text-ink-800">Role</label>
            <select
              className="input h-12"
              value={addUserForm.role}
              onChange={(event) => handleAddUserRoleChange(event.target.value)}
            >
              {roleOptions
                .filter((option) => option.value !== 'all')
                .map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
            </select>

            <label className="text-[15px] font-semibold text-ink-800">Timings</label>
            <div className="space-y-3">
              <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-canvas-200 bg-canvas-50">
                <div className="flex items-center justify-center border-r border-canvas-200 bg-white px-4 py-3 text-[15px] font-semibold text-ink-900">
                  Check In
                </div>
                <div className="flex items-center justify-center px-4 py-3 text-[15px] font-semibold text-ink-500">
                  Check Out
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="relative">
                  <input
                    type="time"
                    className="input h-12 pr-10"
                    disabled={addUserForm.role !== 'labour'}
                    value={addUserForm.check_in_time}
                    onChange={(event) => handleAddUserInputChange('check_in_time', event.target.value)}
                  />
                  <Clock3 size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-ink-400" />
                </div>
                <div className="relative">
                  <input
                    type="time"
                    className="input h-12 pr-10"
                    disabled={addUserForm.role !== 'labour'}
                    value={addUserForm.check_out_time}
                    onChange={(event) => handleAddUserInputChange('check_out_time', event.target.value)}
                  />
                  <Clock3 size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-ink-400" />
                </div>
              </div>
            </div>

            <label className="self-start pt-2 text-[15px] font-semibold text-ink-800">Projects</label>
            <div className="space-y-3">
              <button
                type="button"
                className="inline-flex items-center gap-2 text-[15px] font-medium text-ink-900"
                onClick={handleToggleAllProjects}
              >
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full border text-xs ${
                    allProjectsSelected
                      ? 'border-brand-500 bg-brand-500 text-white'
                      : 'border-brand-300 bg-white text-transparent'
                  }`}
                >
                  ✓
                </span>
                Select all projects
              </button>

              <div className="scrollbar-hidden grid max-h-[320px] grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-4 overflow-y-auto rounded-2xl border border-canvas-200 p-4">
                {projectOptions.map((project) => {
                  const checked = addUserForm.selectedProjects.includes(project.id)
                  return (
                    <button
                      key={project.id}
                      type="button"
                      className="flex items-start gap-3 text-left"
                      onClick={() => handleProjectToggle(project.id)}
                    >
                      <span
                        className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs ${
                          checked ? 'border-brand-500 bg-brand-500 text-white' : 'border-brand-300 bg-white text-transparent'
                        }`}
                      >
                        ✓
                      </span>
                      <span className="text-[15px] leading-6 text-ink-900">{project.name}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button type="button" className="btn-primary min-w-[128px]" onClick={handleCreateUser} disabled={createLoading}>
              {createLoading ? 'Creating...' : 'Create User'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={detailLoading || Boolean(detailUser) || Boolean(detailError)}
        onClose={() => {
          setDetailUser(null)
          setDetailError('')
          setDetailLoading(false)
        }}
        title={detailUser?.name || 'User Details'}
        description="Single user record."
        width="max-w-2xl"
      >
        {detailLoading ? (
          <div className="py-8 text-center text-[15px] text-ink-500">Loading user details...</div>
        ) : detailError ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{detailError}</div>
        ) : detailUser ? (
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <p className="text-sm text-ink-500">Name</p>
              <p className="mt-2 text-[17px] font-semibold text-ink-950">{detailUser.name}</p>
            </div>
            <div>
              <p className="text-sm text-ink-500">Username</p>
              <p className="mt-2 text-[17px] font-semibold text-ink-950">{detailUser.username}</p>
            </div>
            <div>
              <p className="text-sm text-ink-500">Email</p>
              <p className="mt-2 text-[17px] font-semibold text-ink-950">{detailUser.email}</p>
            </div>
            <div>
              <p className="text-sm text-ink-500">Phone</p>
              <p className="mt-2 text-[17px] font-semibold text-ink-950">{detailUser.phone}</p>
            </div>
            <div>
              <p className="text-sm text-ink-500">Role</p>
              <div className="mt-2">
                <RoleBadge role={detailUser.role} />
              </div>
            </div>
            <div className="md:col-span-2">
              <p className="text-sm text-ink-500">Assigned Projects</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {getAssignedProjectLabels(detailUser.raw, projectOptions).length > 0 ? (
                  getAssignedProjectLabels(detailUser.raw, projectOptions).map((project) => (
                    <span key={project} className="rounded-full bg-brand-50 px-3 py-1.5 text-sm font-medium text-brand-800">
                      {project}
                    </span>
                  ))
                ) : (
                  <span className="text-[17px] font-semibold text-ink-950">No projects assigned</span>
                )}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={editLoading || Boolean(editUser)}
        onClose={() => {
          if (!editSaving) {
            setEditUser(null)
            setEditError('')
            setEditLoading(false)
          }
        }}
        title={editUser ? `Edit ${editUser.name}` : 'Edit User'}
        description="Update user account details and assigned projects."
        width="max-w-5xl"
      >
        {editLoading ? (
          <div className="py-8 text-center text-[15px] text-ink-500">Loading user details...</div>
        ) : editUser ? (
          <div className="space-y-5">
            {editError ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{editError}</div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-[160px_minmax(0,1fr)] items-center gap-x-6 gap-y-4">
              <label className="text-[15px] font-semibold text-ink-800">Name</label>
              <input
                className="input h-12"
                value={editUserForm.name}
                onChange={(event) => handleEditUserInputChange('name', event.target.value)}
              />

              <label className="text-[15px] font-semibold text-ink-800">Username</label>
              <input
                className="input h-12"
                value={editUserForm.username}
                onChange={(event) => handleEditUserInputChange('username', event.target.value)}
              />

              <label className="text-[15px] font-semibold text-ink-800">Email</label>
              <input
                className="input h-12"
                type="email"
                value={editUserForm.email}
                onChange={(event) => handleEditUserInputChange('email', event.target.value)}
              />

              <label className="text-[15px] font-semibold text-ink-800">Phone</label>
              <input
                className="input h-12"
                value={editUserForm.phone_number}
                onChange={(event) => handleEditUserInputChange('phone_number', event.target.value)}
              />

              <label className="text-[15px] font-semibold text-ink-800">Password</label>
              <input
                className="input h-12"
                type="password"
                placeholder="Leave blank to keep current password"
                value={editUserForm.password}
                onChange={(event) => handleEditUserInputChange('password', event.target.value)}
              />

              <label className="text-[15px] font-semibold text-ink-800">Role</label>
              <select
                className="input h-12"
                value={editUserForm.role}
                onChange={(event) => handleEditUserRoleChange(event.target.value)}
              >
                {roleOptions
                  .filter((option) => option.value !== 'all')
                  .map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
              </select>

              <label className="text-[15px] font-semibold text-ink-800">Timings</label>
              <div className="space-y-3">
                <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-canvas-200 bg-canvas-50">
                  <div className="flex items-center justify-center border-r border-canvas-200 bg-white px-4 py-3 text-[15px] font-semibold text-ink-900">
                    Check In
                  </div>
                  <div className="flex items-center justify-center px-4 py-3 text-[15px] font-semibold text-ink-500">
                    Check Out
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="relative">
                    <input
                      type="time"
                      className="input h-12 pr-10"
                      disabled={editUserForm.role !== 'labour'}
                      value={editUserForm.check_in_time}
                      onChange={(event) => handleEditUserInputChange('check_in_time', event.target.value)}
                    />
                    <Clock3 size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-ink-400" />
                  </div>
                  <div className="relative">
                    <input
                      type="time"
                      className="input h-12 pr-10"
                      disabled={editUserForm.role !== 'labour'}
                      value={editUserForm.check_out_time}
                      onChange={(event) => handleEditUserInputChange('check_out_time', event.target.value)}
                    />
                    <Clock3 size={16} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-ink-400" />
                  </div>
                </div>
              </div>

              <label className="self-start pt-2 text-[15px] font-semibold text-ink-800">Projects</label>
              <div className="space-y-3">
                <button
                  type="button"
                  className="inline-flex items-center gap-2 text-[15px] font-medium text-ink-900"
                  onClick={handleToggleAllEditProjects}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full border text-xs ${
                      allEditProjectsSelected
                        ? 'border-brand-500 bg-brand-500 text-white'
                        : 'border-brand-300 bg-white text-transparent'
                    }`}
                  >
                    ✓
                  </span>
                  Select all projects
                </button>

                <div className="scrollbar-hidden grid max-h-[320px] grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-4 overflow-y-auto rounded-2xl border border-canvas-200 p-4">
                  {projectOptions.map((project) => {
                    const checked = editUserForm.selectedProjects.includes(project.id)
                    return (
                      <button
                        key={project.id}
                        type="button"
                        className="flex items-start gap-3 text-left"
                        onClick={() => handleEditProjectToggle(project.id)}
                      >
                        <span
                          className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs ${
                            checked ? 'border-brand-500 bg-brand-500 text-white' : 'border-brand-300 bg-white text-transparent'
                          }`}
                        >
                          ✓
                        </span>
                        <span className="text-[15px] leading-6 text-ink-900">{project.name}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-3">
              <button type="button" className="btn-secondary" onClick={() => setEditUser(null)} disabled={editSaving}>
                Cancel
              </button>
              <button type="button" className="btn-primary min-w-[128px]" onClick={handleUpdateUser} disabled={editSaving}>
                {editSaving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}

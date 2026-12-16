import React, { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, ChevronDown, RefreshCw, Save, Shield } from 'lucide-react'
import { useParams } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import { buildAccessUpdateRequest } from '../utils/accessRequests'

const API_BASE_URL = 'https://api.madhuram.enterprises'

function extractUsersList(payload) {
  if (Array.isArray(payload)) return payload
  if (Array.isArray(payload?.users)) return payload.users
  if (Array.isArray(payload?.items)) return payload.items
  if (Array.isArray(payload?.data)) return payload.data
  if (Array.isArray(payload?.data?.users)) return payload.data.users
  if (Array.isArray(payload?.data?.items)) return payload.data.items
  return []
}

function normalizeUser(entry, index) {
  const name =
    entry?.name ||
    [entry?.first_name, entry?.last_name].filter(Boolean).join(' ') ||
    entry?.full_name ||
    entry?.username ||
    entry?.email ||
    `User ${index + 1}`

  return {
    id: String(entry?.id || entry?.user_id || entry?.uuid || `user-${index + 1}`),
    name,
    username: entry?.username || entry?.user_name || name,
    email: entry?.email || '-',
    role: String(entry?.role || entry?.designation || entry?.user_type || 'user'),
    raw: entry,
  }
}

function normalizeCatalogEntry(entry, index) {
  const pagePath = entry?.page_path || entry?.pagePath || entry?.path || entry?.page || ''
  const functions = Array.isArray(entry?.functions) ? entry.functions : []

  return {
    id: String(entry?.page_id || index + 1),
    pagePath,
    title: entry?.page_title || entry?.pageTitle || entry?.title || pagePath || `Page ${index + 1}`,
    category: entry?.category || entry?.group || entry?.section || 'General',
    description: entry?.description || '',
    sortOrder: Number(entry?.sort_order || index + 1),
    functions: functions
      .map((fn, fnIndex) => ({
        id: String(fn?.function_id || `${index + 1}-${fnIndex + 1}`),
        key: fn?.function_key || fn?.key || fn?.name || '',
        label: fn?.label || fn?.name || fn?.function_key || `Function ${fnIndex + 1}`,
        description: fn?.description || '',
      }))
      .filter((fn) => fn.key),
  }
}

function normalizeAccessResponse(payload) {
  const source = payload?.data || payload || {}
  const pageMap = source?.page_map || source?.pageMap || source?.pages || {}
  const functionMap = source?.function_map || source?.functionMap || source?.functions || {}

  return {
    pages: typeof pageMap === 'object' && !Array.isArray(pageMap) ? { ...pageMap } : {},
    functions: typeof functionMap === 'object' && !Array.isArray(functionMap) ? { ...functionMap } : {},
  }
}

function cloneAccess(value) {
  return {
    pages: { ...(value?.pages || {}) },
    functions: { ...(value?.functions || {}) },
  }
}

function buildAccessFromCatalog(catalog, source = {}) {
  const normalizedSource = normalizeAccessResponse(source)
  const next = {
    pages: {},
    functions: {},
  }

  ;(catalog || []).forEach((page) => {
    next.pages[page.pagePath] = Boolean(normalizedSource.pages?.[page.pagePath])
    ;(page.functions || []).forEach((fn) => {
      next.functions[fn.key] = Boolean(normalizedSource.functions?.[fn.key])
    })
  })

  return next
}

function UserCard({ user }) {
  if (!user) return null

  return (
    <div className="rounded-2xl border border-canvas-200 bg-white p-5">
      <p className="text-[15px] font-semibold text-ink-950">{user.name}</p>
      <p className="mt-2 text-[14px] text-ink-500">{user.email}</p>
      <span className="mt-3 inline-flex rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-800">
        {user.role}
      </span>
    </div>
  )
}

function SummaryCard({ label, value, total }) {
  return (
    <div className="flex min-h-[220px] flex-col items-center justify-center rounded-2xl border border-canvas-200 bg-white p-6 text-center">
      <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-ink-500">{label}</p>
      <p className="mt-5 text-[60px] font-bold leading-none text-ink-950">
        {value}
        <span className="ml-2 text-[20px] font-semibold text-ink-500">/ {total}</span>
      </p>
    </div>
  )
}

export default function AccessControl() {
  const { id } = useParams()
  const { authToken, activeProject, projects, user } = useApp()
  const [catalog, setCatalog] = useState([])
  const [users, setUsers] = useState([])
  const [selectedUserId, setSelectedUserId] = useState('')
  const [draftAccess, setDraftAccess] = useState({ pages: {}, functions: {} })
  const [savedAccess, setSavedAccess] = useState(null)
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const [loadingUsers, setLoadingUsers] = useState(false)
  const [loadingAccess, setLoadingAccess] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saveMessage, setSaveMessage] = useState('')
  const [expandedPages, setExpandedPages] = useState({})

  const projectName =
    activeProject?.name || projects.find((project) => String(project.id) === String(id))?.name || 'Project'

  const crumbs = id
    ? [
        { label: 'Dashboard', to: `/projects/${id}` },
        { label: projectName, to: `/projects/${id}` },
        { label: 'Access Control' },
      ]
    : [{ label: 'Dashboard', to: '/projects' }, { label: 'Access Control' }]

  const selectedUser = useMemo(
    () => users.find((user) => String(user.id) === String(selectedUserId)) || null,
    [users, selectedUserId],
  )

  const enabledPages = useMemo(
    () => Object.values(draftAccess.pages || {}).filter(Boolean).length,
    [draftAccess],
  )

  const enabledFunctions = useMemo(
    () => Object.values(draftAccess.functions || {}).filter(Boolean).length,
    [draftAccess],
  )

  const totalFunctions = useMemo(
    () => catalog.reduce((sum, page) => sum + page.functions.length, 0),
    [catalog],
  )

  const loadCatalog = async () => {
    setLoadingCatalog(true)
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/access/catalog`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load access catalog (${response.status}).`)
      }

      const items = (Array.isArray(data) ? data : data?.data || data?.items || []).map(normalizeCatalogEntry)
      const normalized = items.sort((left, right) => left.sortOrder - right.sortOrder)
      setCatalog(normalized)
      setExpandedPages(
        normalized.reduce((acc, page, index) => {
          acc[page.pagePath] = index < 1
          return acc
        }, {}),
      )
    } catch (nextError) {
      setCatalog([])
      setError(nextError.message || 'Unable to load access catalog.')
    } finally {
      setLoadingCatalog(false)
    }
  }

  const loadUsers = async () => {
    setLoadingUsers(true)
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

      const nextUsers = extractUsersList(data).map(normalizeUser).sort((left, right) => left.name.localeCompare(right.name))
      setUsers(nextUsers)
      const currentUserId = user?.id ? String(user.id) : ''
      const matchedCurrentUser = currentUserId
        ? nextUsers.find((entry) => String(entry.id) === currentUserId)
        : null

      setSelectedUserId((current) => current || matchedCurrentUser?.id || nextUsers[0]?.id || '')
    } catch (nextError) {
      setUsers([])
      setError(nextError.message || 'Unable to load users.')
    } finally {
      setLoadingUsers(false)
    }
  }

  const loadUserAccess = async (userId) => {
    setSavedAccess(null)
    if (!userId) {
      setDraftAccess({ pages: {}, functions: {} })
      return
    }

    setLoadingAccess(true)
    setError('')
    setSaveMessage('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/access/user/${userId}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load user access (${response.status}).`)
      }

      const access = buildAccessFromCatalog(catalog, data)
      setDraftAccess(access)
      setSavedAccess({ userId, access: cloneAccess(access) })
    } catch (nextError) {
      setDraftAccess(buildAccessFromCatalog(catalog))
      setError(nextError.message || 'Unable to load selected user access.')
    } finally {
      setLoadingAccess(false)
    }
  }

  useEffect(() => {
    loadCatalog()
    loadUsers()
  }, [authToken, user?.id])

  useEffect(() => {
    if (!catalog.length) return
    setDraftAccess((current) => buildAccessFromCatalog(catalog, current))
  }, [catalog])

  useEffect(() => {
    if (selectedUserId) {
      loadUserAccess(selectedUserId)
    }
  }, [selectedUserId, authToken, catalog])

  const updatePageAccess = (pagePath, enabled) => {
    setDraftAccess((current) => {
      const next = cloneAccess(current)
      next.pages[pagePath] = enabled

      const page = catalog.find((entry) => entry.pagePath === pagePath)
      if (page && !enabled) {
        page.functions.forEach((fn) => {
          next.functions[fn.key] = false
        })
      }

      return next
    })
    setSaveMessage('')
  }

  const updateFunctionAccess = (pagePath, functionKey, enabled) => {
    setDraftAccess((current) => {
      const next = cloneAccess(current)
      next.functions[functionKey] = enabled
      if (enabled) next.pages[pagePath] = true
      return next
    })
    setSaveMessage('')
  }

  const setAllAccess = (enabled) => {
    setDraftAccess((current) => {
      const next = cloneAccess(current)
      catalog.forEach((page) => {
        next.pages[page.pagePath] = enabled
        page.functions.forEach((fn) => {
          next.functions[fn.key] = enabled
        })
      })
      return next
    })
    setSaveMessage('')
  }

  const handleSave = async () => {
    if (!selectedUserId || saving || loadingAccess || savedAccess?.userId !== selectedUserId) return

    if (!user?.id || !user?.name) {
      setError('Your user details are unavailable. Please sign in again before updating permissions.')
      return
    }

    const request = buildAccessUpdateRequest(selectedUserId, savedAccess.access, draftAccess, user)
    if (!request) {
      setSaveMessage('No permission changes to save.')
      return
    }

    setSaving(true)
    setError('')
    setSaveMessage('')

    try {
      const response = await fetch(`${API_BASE_URL}${request.path}`, {
        method: request.method,
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(request.body),
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to save access (${response.status}).`)
      }

      await loadUserAccess(selectedUserId)
      setSaveMessage(`Permissions updated for ${selectedUser?.name || 'selected user'}.`)
    } catch (nextError) {
      setError(nextError.message || 'Unable to save access.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        crumbs={crumbs}
        title="Access Control Settings"
        description="Set user-level page and function visibility."
        tint
        actions={
          <>
            <button type="button" className="btn-secondary" onClick={() => setAllAccess(true)} disabled={!selectedUser || saving}>
              Allow all
            </button>
            <button type="button" className="btn-secondary" onClick={() => setAllAccess(false)} disabled={!selectedUser || saving}>
              Deny all
            </button>
            <button type="button" className="btn-primary" onClick={handleSave} disabled={!selectedUser || saving || loadingAccess || loadingCatalog || savedAccess?.userId !== selectedUserId}>
              <Save size={16} />
              {saving ? 'Saving...' : 'Save'}
            </button>
          </>
        }
      />

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-4 border-b border-canvas-200 px-6 py-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
              <Shield size={20} />
            </div>
            <div>
              <h2 className="text-[18px] font-bold text-ink-950">Access Matrix</h2>
              <p className="mt-1 text-[15px] text-ink-500">
                Choose a user from dropdown, then update page and function permissions.
              </p>
            </div>
          </div>

          <button type="button" className="btn-secondary" onClick={() => { loadCatalog(); loadUsers(); }} disabled={loadingCatalog || loadingUsers || saving}>
            <RefreshCw size={16} className={loadingCatalog || loadingUsers ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>

        <div className="space-y-6 p-6">
          {error ? <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div> : null}
          {saveMessage ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
              {saveMessage}
            </div>
          ) : null}

          <div className="grid gap-4 xl:grid-cols-[minmax(280px,360px)_1fr_1fr]">
            <div className="rounded-2xl border border-canvas-200 bg-canvas-50 p-6">
              <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-ink-500">Select User</p>
              <select
                className="input mt-5 h-12"
                value={selectedUserId}
                onChange={(event) => setSelectedUserId(event.target.value)}
                disabled={loadingUsers || saving}
              >
                <option value="">{loadingUsers ? 'Loading users...' : 'Select user'}</option>
                {users.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.name} ({user.role})
                  </option>
                ))}
              </select>

              <div className="mt-4">
                <UserCard user={selectedUser} />
              </div>
            </div>

            <SummaryCard label="Pages Enabled" value={enabledPages} total={catalog.length} />
            <SummaryCard label="Functions Enabled" value={enabledFunctions} total={totalFunctions} />
          </div>

          {!selectedUser ? (
            <div className="rounded-2xl border border-canvas-200 bg-canvas-50 px-5 py-4 text-[15px] text-ink-500">
              Select a user to configure access.
            </div>
          ) : loadingCatalog || loadingAccess ? (
            <div className="rounded-2xl border border-canvas-200 bg-canvas-50 px-5 py-4 text-[15px] text-ink-500">
              Loading access matrix...
            </div>
          ) : (
            <div className="space-y-5">
              {catalog.map((page) => {
                const pageEnabled = Boolean(draftAccess.pages?.[page.pagePath])
                const expanded = Boolean(expandedPages[page.pagePath])

                return (
                  <section key={page.pagePath} className="overflow-hidden rounded-[22px] border border-canvas-200 bg-white">
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-4 px-6 py-6 text-left"
                      onClick={() =>
                        setExpandedPages((current) => ({
                          ...current,
                          [page.pagePath]: !current[page.pagePath],
                        }))
                      }
                    >
                      <div>
                        <h3 className="text-[18px] font-semibold text-ink-950">{page.title}</h3>
                        <p className="mt-2 text-[14px] text-ink-500">
                          {page.category} • {page.description}
                        </p>
                      </div>
                      <ChevronDown
                        size={18}
                        className={`shrink-0 text-ink-500 transition-transform ${expanded ? 'rotate-180' : ''}`}
                      />
                    </button>

                    {expanded ? (
                      <div className="border-t border-canvas-200 px-6 py-5">
                        <div className="rounded-2xl border border-canvas-200 bg-canvas-50 p-4">
                          <div className="flex items-start justify-between gap-4">
                            <div>
                              <p className="text-[15px] font-semibold text-ink-950">Page Access</p>
                              <p className="mt-1 text-[13px] text-ink-500">Allow this page in sidebar and direct URL.</p>
                            </div>
                            <button
                              type="button"
                              className={`relative inline-flex h-7 w-12 shrink-0 rounded-full border transition ${
                                pageEnabled ? 'border-brand-500 bg-brand-500' : 'border-canvas-300 bg-white'
                              }`}
                              onClick={() => updatePageAccess(page.pagePath, !pageEnabled)}
                              disabled={saving}
                            >
                              <span
                                className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${
                                  pageEnabled ? 'left-[25px]' : 'left-0.5'
                                }`}
                              />
                            </button>
                          </div>
                        </div>

                        <div className="mt-4 grid gap-3">
                          {page.functions.map((fn) => {
                            const functionEnabled = Boolean(draftAccess.functions?.[fn.key])

                            return (
                              <div key={fn.key} className="rounded-2xl border border-canvas-200 bg-white p-4">
                                <div className="flex items-start justify-between gap-4">
                                  <div>
                                    <p className="text-[15px] font-semibold text-ink-950">{fn.label}</p>
                                    <p className="mt-1 text-[13px] text-ink-500">{fn.description}</p>
                                  </div>
                                  <button
                                    type="button"
                                    className={`relative inline-flex h-7 w-12 shrink-0 rounded-full border transition ${
                                      functionEnabled ? 'border-brand-500 bg-brand-500' : 'border-canvas-300 bg-white'
                                    }`}
                                    onClick={() => updateFunctionAccess(page.pagePath, fn.key, !functionEnabled)}
                                    disabled={saving}
                                  >
                                    <span
                                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${
                                        functionEnabled ? 'left-[25px]' : 'left-0.5'
                                      }`}
                                    />
                                  </button>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    ) : null}
                  </section>
                )
              })}
            </div>
          )}

          {!loadingCatalog && !error && catalog.length === 0 ? (
            <div className="rounded-2xl border border-canvas-200 bg-canvas-50 px-5 py-4 text-[15px] text-ink-500">
              No access catalog found.
            </div>
          ) : null}

          {!error && !loadingCatalog && catalog.length > 0 && selectedUser ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 px-4 py-3 text-sm text-emerald-700">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={16} />
                <span>Review page and function switches, then save the updated permissions.</span>
              </div>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  )
}

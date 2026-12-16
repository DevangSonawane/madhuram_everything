import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'

const AppContext = createContext(null)

const AUTH_STORAGE_KEY = 'madhuram_auth'
const ACTIVE_PROJECT_STORAGE_KEY = 'madhuram_active_project_id'
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'https://api.madhuram.enterprises'

function readStoredAuth() {
  if (typeof window === 'undefined') return null

  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeStoredAuth(value) {
  if (typeof window === 'undefined') return

  if (!value) {
    window.localStorage.removeItem(AUTH_STORAGE_KEY)
    return
  }

  window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(value))
}

function readStoredActiveProjectId() {
  if (typeof window === 'undefined') return null

  try {
    return window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY) || null
  } catch {
    return null
  }
}

function writeStoredActiveProjectId(value) {
  if (typeof window === 'undefined') return

  if (!value) {
    window.localStorage.removeItem(ACTIVE_PROJECT_STORAGE_KEY)
    return
  }

  window.localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, String(value))
}

function getAuthToken(auth) {
  return auth?.token || auth?.access_token || auth?.accessToken || auth?.data?.token || auth?.data?.access_token || null
}

function getUserFromAuth(auth) {
  return auth?.user || auth?.data?.user || auth?.data || auth || null
}

function getUserId(user) {
  return user?.id || user?.user_id || user?.uuid || user?.userId || null
}

function getUserName(user) {
  return (
    user?.name ||
    [user?.first_name, user?.last_name].filter(Boolean).join(' ') ||
    user?.full_name ||
    user?.username ||
    user?.email ||
    'User'
  )
}

function getInitials(name) {
  return (
    name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'U'
  )
}

function normalizeUser(user) {
  const name = getUserName(user)
  return {
    ...user,
    id: getUserId(user),
    name,
    role: user?.role || user?.designation || user?.user_type || 'User',
    email: user?.email || '',
    initials: getInitials(name),
  }
}

function isAdminUser(user) {
  const role = String(user?.role || user?.designation || user?.user_type || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
  return role === 'admin' || role === 'super_admin' || role === 'site_admin'
}

function isPoOfficerUser(user) {
  const role = String(user?.role || user?.designation || user?.user_type || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
  return role === 'po_officer'
}

function normalizeProject(project, index) {
  return {
    ...project,
    id: project?.id || project?.project_id || project?.uuid || `project-${index}`,
    name: project?.name || project?.project_name || project?.title || `Project ${index + 1}`,
    client: project?.client || project?.client_name || project?.customer_name || '',
    status: project?.status || 'Active',
    location: project?.location || project?.address || 'No location specified',
    started: project?.started || project?.start_date || project?.created_at || new Date().toISOString(),
    hasWorkOrder: Boolean(project?.hasWorkOrder || project?.has_work_order || project?.work_order),
  }
}

function extractProjectIds(value, bucket = new Set()) {
  if (!value) return bucket

  if (Array.isArray(value)) {
    value.forEach((item) => extractProjectIds(item, bucket))
    return bucket
  }

  if (typeof value === 'string' || typeof value === 'number') {
    bucket.add(String(value))
    return bucket
  }

  if (typeof value !== 'object') return bucket

  const directId = value.project_id || value.projectId || value.id || value.uuid
  if (directId && (value.access !== false && value.allowed !== false && value.enabled !== false)) {
    bucket.add(String(directId))
  }

  const nestedKeys = ['projects', 'project_ids', 'projectIds', 'accessible_projects', 'allowed_projects', 'items', 'data']
  nestedKeys.forEach((key) => {
    if (key in value) extractProjectIds(value[key], bucket)
  })

  return bucket
}

function normalizeAccessMap(accessResponse) {
  const source = accessResponse?.data || accessResponse || {}
  const projectIds = Array.from(extractProjectIds(source))
  const accessContainer = source?.platform_access || source?.platformAccess || source?.access || source?.permissions || {}
  const platformAccess = accessContainer?.platform_access || accessContainer?.platformAccess || accessContainer
  const pageAccess =
    source?.page_map ||
    source?.pageMap ||
    source?.pages ||
    source?.page_access ||
    source?.page_permissions ||
    accessContainer?.page_map ||
    accessContainer?.pageMap ||
    accessContainer?.pages ||
    accessContainer?.page_access ||
    {}
  const functionAccess =
    source?.function_map ||
    source?.functionMap ||
    source?.functions ||
    source?.function_access ||
    source?.function_permissions ||
    accessContainer?.function_map ||
    accessContainer?.functionMap ||
    accessContainer?.functions ||
    accessContainer?.function_access ||
    {}

  return {
    raw: source,
    projectIds,
    platformAccess: typeof platformAccess === 'object' && !Array.isArray(platformAccess) ? platformAccess : {},
    pageAccess: typeof pageAccess === 'object' && !Array.isArray(pageAccess) ? pageAccess : {},
    functionAccess: typeof functionAccess === 'object' && !Array.isArray(functionAccess) ? functionAccess : {},
  }
}

function normalizePermissionKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/:[^/]+/g, 'id')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function permissionValue(value) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (value && typeof value === 'object') {
    if ('has_access' in value) return Boolean(value.has_access)
    if ('hasAccess' in value) return Boolean(value.hasAccess)
    if ('allowed' in value) return Boolean(value.allowed)
    if ('enabled' in value) return Boolean(value.enabled)
    if ('access' in value) return Boolean(value.access)
    if ('value' in value) return Boolean(value.value)
  }
  return Boolean(value)
}

function findPermission(map, keys) {
  const entries = Object.entries(map || {})
  if (!entries.length) return undefined

  const requested = keys.map(normalizePermissionKey).filter(Boolean)
  const comparable = (value) => value.replace(/s$/, '')
  for (const [key, value] of entries) {
    const normalizedKey = normalizePermissionKey(key)
    if (requested.some((candidate) => {
      const normalizedCandidate = comparable(candidate)
      const normalizedEntry = comparable(normalizedKey)
      return normalizedEntry === normalizedCandidate || normalizedEntry.endsWith(`_${normalizedCandidate}`)
    })) {
      return permissionValue(value)
    }
  }

  return undefined
}

const PAGE_PERMISSION_ALIASES = {
  projects: ['projects', 'project'],
  dashboard: ['dashboard', 'project_dashboard', 'projects_id'],
  boq: ['boq', 'boq_management'],
  samples: ['samples', 'sample_management'],
  installations: ['installations', 'installation_management'],
  billing: ['billing', 'bills', 'billing_management'],
  purchase_requests: ['purchase_requests', 'purchase_request'],
  vendor_comparison: ['vendor_comparison', 'vendor_comparisons', 'selected_vendors'],
  purchase_orders: ['purchase_orders', 'purchase_order'],
  delivery_challans: ['delivery_challans', 'delivery_challan', 'delivery_challan_management', 'challans', 'challan', 'dc'],
  mir: ['mir', 'mirs'],
  itr: ['itr', 'itrs'],
  vendors: ['vendors', 'vendor_management'],
  attendance: ['attendance'],
  live_location: ['live_location', 'location_tracking'],
  inventory: ['inventory', 'add_inventory'],
  search: ['search'],
  activity_history: ['activity_history', 'history'],
  notifications: ['notifications'],
  user_management: ['user_management', 'users'],
  access_control: ['access_control'],
}

async function parseResponse(response) {
  const text = await response.text()
  const data = text ? JSON.parse(text) : null

  if (!response.ok) {
    const message = data?.message || data?.detail || `Request failed with status ${response.status}`
    throw new Error(message)
  }

  return data
}

async function apiRequest(path, options = {}, token) {
  const headers = {
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  }

  const url = path.startsWith('http') ? path : `${API_BASE_URL}${path}`
  const response = await fetch(url, { ...options, headers })
  return parseResponse(response)
}

export function AppProvider({ children }) {
  const [auth, setAuth] = useState(null)
  const [authReady, setAuthReady] = useState(false)
  const [projects, setProjects] = useState([])
  const [access, setAccess] = useState({ raw: {}, projectIds: [], platformAccess: {}, pageAccess: {}, functionAccess: {}, loaded: false })
  const [notifications, setNotifications] = useState([])
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0)
  const [activeProjectId, setActiveProjectIdState] = useState(() => readStoredActiveProjectId())
  const [authError, setAuthError] = useState('')
  const [loginLoading, setLoginLoading] = useState(false)
  const [logoutLoading, setLogoutLoading] = useState(false)
  const [projectsLoading, setProjectsLoading] = useState(false)
  const [notificationsLoading, setNotificationsLoading] = useState(false)

  useEffect(() => {
    const storedAuth = readStoredAuth()
    if (storedAuth) setAuth(storedAuth)
    const storedActiveProjectId = readStoredActiveProjectId()
    if (storedActiveProjectId) setActiveProjectIdState(storedActiveProjectId)
    setAuthReady(true)
  }, [])

  const setActiveProjectId = (value) => {
    setActiveProjectIdState((current) => {
      const nextValue = typeof value === 'function' ? value(current) : value
      writeStoredActiveProjectId(nextValue)
      return nextValue
    })
  }

  const token = getAuthToken(auth)
  const rawUser = getUserFromAuth(auth)
  const user = rawUser ? normalizeUser(rawUser) : null
  const userId = user?.id || null
  const isAuthed = Boolean(auth && userId)

  async function loadWorkspace(currentUserId = userId, currentToken = token, currentUser = rawUser) {
    if (!currentUserId) return

    setProjectsLoading(true)

    try {
      const [accessResponse, projectsResponse] = await Promise.all([
        apiRequest(`/api/access/user/${currentUserId}`, {}, currentToken),
        apiRequest('/api/projects', {}, currentToken),
      ])

      const nextAccess = normalizeAccessMap(accessResponse)
      const sourceProjects = Array.isArray(projectsResponse)
        ? projectsResponse
        : projectsResponse?.data || projectsResponse?.projects || projectsResponse?.items || []

      const normalizedProjects = sourceProjects.map(normalizeProject)
      const visibleProjects =
        isAdminUser(currentUser)
          ? normalizedProjects
          : nextAccess.projectIds.length > 0
          ? normalizedProjects.filter((project) => nextAccess.projectIds.includes(String(project.id)))
          : normalizedProjects

      setAccess({ ...nextAccess, loaded: true })
      setProjects(visibleProjects)
      setActiveProjectId((prev) => {
        if (prev && visibleProjects.some((project) => String(project.id) === String(prev))) return prev
        return visibleProjects[0]?.id || null
      })
    } finally {
      setProjectsLoading(false)
    }
  }

  async function loadNotifications(currentUserId = userId, currentToken = token) {
    if (!currentUserId) return

    setNotificationsLoading(true)

    try {
      const [notificationsResponse, unreadCountResponse] = await Promise.all([
        apiRequest(`/api/notifications/user/${currentUserId}?limit=50&offset=0`, {}, currentToken),
        apiRequest(`/api/notifications/user/${currentUserId}/unread-count`, {}, currentToken),
      ])

      const nextNotifications = Array.isArray(notificationsResponse)
        ? notificationsResponse
        : notificationsResponse?.data || notificationsResponse?.notifications || notificationsResponse?.items || []

      const nextUnreadCount =
        unreadCountResponse?.count ??
        unreadCountResponse?.unread_count ??
        unreadCountResponse?.data?.count ??
        unreadCountResponse?.data?.unread_count ??
        0

      setNotifications(nextNotifications)
      setUnreadNotificationCount(Number(nextUnreadCount) || 0)
    } finally {
      setNotificationsLoading(false)
    }
  }

  useEffect(() => {
    if (!authReady || !isAuthed) return

    loadWorkspace(userId, token).catch((error) => {
      setAuthError(error.message || 'Unable to load projects.')
    })
    loadNotifications(userId, token).catch((error) => {
      setAuthError(error.message || 'Unable to load notifications.')
    })
  }, [authReady, isAuthed, userId, token])

  useEffect(() => {
    if (!isAuthed || !userId) return undefined

    const intervalId = window.setInterval(() => {
      loadNotifications(userId, token).catch(() => {})
    }, 30000)

    return () => window.clearInterval(intervalId)
  }, [isAuthed, userId, token])

  const activeProject = useMemo(
    () => projects.find((project) => String(project.id) === String(activeProjectId)) || null,
    [projects, activeProjectId]
  )

  const login = async ({ email, password }) => {
    setLoginLoading(true)
    setAuthError('')

    try {
      const response = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      })

      const nextUser = getUserFromAuth(response)
      const nextUserId = getUserId(nextUser)
      if (!nextUserId) {
        throw new Error('Login response did not include a user id.')
      }

      setAuth(response)
      writeStoredAuth(response)
      await Promise.all([
        loadWorkspace(nextUserId, getAuthToken(response), nextUser),
        loadNotifications(nextUserId, getAuthToken(response)),
      ])
      return response
    } catch (error) {
      setAuth(null)
      writeStoredAuth(null)
      setProjects([])
      setNotifications([])
      setUnreadNotificationCount(0)
      setAccess({ raw: {}, projectIds: [], platformAccess: {}, pageAccess: {}, functionAccess: {}, loaded: false })
      setAuthError(error.message || 'Unable to sign in.')
      throw error
    } finally {
      setLoginLoading(false)
    }
  }

  const clearSession = () => {
    setAuth(null)
    writeStoredAuth(null)
    setProjects([])
    setNotifications([])
    setUnreadNotificationCount(0)
    setAccess({ raw: {}, projectIds: [], platformAccess: {}, pageAccess: {}, functionAccess: {}, loaded: false })
    setActiveProjectId(null)
    setAuthError('')
  }

  const logout = async () => {
    setLogoutLoading(true)

    try {
      if (token) {
        await apiRequest('/api/auth/logout', { method: 'POST' }, token)
      }
    } finally {
      clearSession()
      setLogoutLoading(false)
    }
  }

  const addProject = (project) => {
    setProjects((prev) => [normalizeProject(project, prev.length), ...prev])
  }

  const removeProject = (id) => {
    setProjects((prev) => prev.filter((project) => String(project.id) !== String(id)))
  }

  const hasPlatformAccess = (key) => {
    if (!key) return true
    if (isAdminUser(user)) return true
    if (isPoOfficerUser(user) && key === 'vendor_comparison') return true
    if (!access.loaded) return false

    const aliases = PAGE_PERMISSION_ALIASES[key] || [key]
    const pagePermission = findPermission(access.pageAccess, aliases)
    if (pagePermission !== undefined) return pagePermission

    const legacyPermission = findPermission(access.platformAccess, aliases)
    if (legacyPermission !== undefined) return legacyPermission

    // An empty permission response is treated as unrestricted for backwards
    // compatibility with installations that do not expose the access matrix.
    const hasPermissionMatrix = Object.keys(access.pageAccess).length > 0 || Object.keys(access.platformAccess).length > 0
    return !hasPermissionMatrix
  }

  const hasFunctionAccess = (...keys) => {
    if (!keys.length) return true
    if (isAdminUser(user)) return true
    if (isPoOfficerUser(user) && keys.some((key) => normalizePermissionKey(key).startsWith('vendor_comparison'))) return true
    if (!access.loaded) return false
    const permission = findPermission(access.functionAccess, keys)
    if (permission !== undefined) return permission
    return Object.keys(access.functionAccess).length === 0
  }

  const value = {
    isAuthed,
    authReady,
    login,
    logout,
    user,
    userId,
    authToken: token,
    projects,
    projectsLoading,
    addProject,
    removeProject,
    activeProject,
    activeProjectId,
    setActiveProjectId,
    access,
    hasPlatformAccess,
    hasPageAccess: hasPlatformAccess,
    hasFunctionAccess,
    notifications,
    notificationsLoading,
    unreadNotificationCount,
    refreshNotifications: () => loadNotifications(),
    refreshWorkspace: () => loadWorkspace(),
    authError,
    setAuthError,
    loginLoading,
    logoutLoading,
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used within AppProvider')
  return ctx
}

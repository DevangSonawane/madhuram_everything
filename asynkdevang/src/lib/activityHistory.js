const API_BASE_URL = 'https://api.madhuram.enterprises'

function parseJsonSafely(text) {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function normalizeHistoryEntry(entry, index) {
  return {
    id: entry?.id || `${entry?.action || 'history'}-${index + 1}`,
    action: String(entry?.action || '').trim().toLowerCase() || 'updated',
    performedByName: entry?.performed_by_name || entry?.user_name || entry?.performed_by || '-',
    createdAt: entry?.created_at || entry?.date || entry?.updated_at || '',
    raw: entry,
  }
}

export function formatAuditDateTime(value) {
  if (!value) return '-'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return String(value)
  return parsed.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
}

export function getAuditMetadata(source = {}) {
  return {
    createdAt: source?.created_at || source?.date || '',
    updatedAt: source?.updated_at || '',
  }
}

export function summarizeHistory(history = [], source = {}) {
  const normalized = (Array.isArray(history) ? history : []).map(normalizeHistoryEntry)
  const createdEntry = normalized.find((entry) => entry.action === 'created') || null
  const updatedEntry = [...normalized].reverse().find((entry) => entry.action === 'updated') || null
  const timestamps = getAuditMetadata(source)

  return {
    createdByName: createdEntry?.performedByName || '-',
    createdAt: createdEntry?.createdAt || timestamps.createdAt || '',
    updatedByName: updatedEntry?.performedByName || (normalized.length > 1 ? '-' : createdEntry?.performedByName || '-'),
    updatedAt: updatedEntry?.createdAt || timestamps.updatedAt || '',
    history: normalized,
  }
}

async function requestActivity(path, authToken) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: {
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
  })

  const text = await response.text()
  const data = parseJsonSafely(text)
  return { response, data }
}

export async function fetchActivityHistory({
  authToken,
  userId,
  projectId,
  entityType,
  entityId,
  action,
  limit,
  offset,
}) {
  const params = new URLSearchParams()

  if (userId) params.set('user_id', String(userId))
  if (projectId) params.set('project_id', String(projectId))
  if (entityType) params.set('entity_type', String(entityType))
  if (entityId) params.set('entity_id', String(entityId))
  if (action) params.set('action', String(action))
  if (limit != null && limit !== '') params.set('limit', String(limit))
  if (offset != null && offset !== '') params.set('offset', String(offset))

  const path = `/api/dashboard/activity?${params.toString()}`
  const { response, data } = await requestActivity(path, authToken)

  if (!response.ok) {
    throw new Error(data?.message || data?.detail || `Failed to load history (${response.status}).`)
  }

  const sourceHistory = Array.isArray(data?.history)
    ? data.history
    : Array.isArray(data?.data?.history)
      ? data.data.history
      : []

  return {
    total: Number(data?.total ?? data?.data?.total ?? sourceHistory.length) || sourceHistory.length,
    history: sourceHistory.map(normalizeHistoryEntry),
  }
}

export async function fetchRecordHistory({ authToken, userId, projectId, entityType, entityId, limit = 20, offset = 0 }) {
  if (!entityId || !entityType) {
    return { total: 0, history: [] }
  }

  return fetchActivityHistory({
    authToken,
    userId,
    projectId,
    entityType,
    entityId,
    limit,
    offset,
  })
}

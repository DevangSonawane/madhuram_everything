import { extractList } from './attendance.js'
const BASE = 'https://api.madhuram.enterprises'
export function createAttendanceApi(token) {
  async function request(path, { method = 'GET', body, signal } = {}) {
    const multipart = body instanceof FormData
    const response = await fetch(`${BASE}${path}`, {
      method,
      signal,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body && !multipart ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: multipart ? body : JSON.stringify(body) } : {}),
    })
    const text = await response.text()
    let data
    try {
      data = text ? JSON.parse(text) : null
    } catch {
      throw new Error(`Invalid server response (${response.status}).`)
    }
    if (!response.ok || data?.success === false) {
      const message =
        data?.message ||
        data?.detail ||
        data?.error ||
        `Request failed (${response.status}).`
      throw new Error(
        typeof message === 'string' ? message : JSON.stringify(message),
      )
    }
    return data?.data ?? data
  }
  return {
    list: async (user, signal) =>
      extractList(
        await request(
          user
            ? `/api/attendance/user/${encodeURIComponent(user)}`
            : '/api/attendance',
          { signal },
        ),
        ['attendance', 'attendances'],
      ),
    users: async (signal) =>
      extractList(await request('/api/auth/users', { signal }), ['users']),
    leaves: async (signal) =>
      extractList(
        await request('/api/leave?status=approved&leave_type=admin_granted', {
          signal,
        }),
        ['leaves', 'leave'],
      ),
    create: (body) => request('/api/attendance', { method: 'POST', body }),
    status: (id, status) =>
      request(`/api/attendance/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: { status },
      }),
    checkout: (id, body) =>
      request(`/api/attendance/checkout/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body,
      }),
    grantLeave: (body) =>
      request('/api/leave/admin/grant', { method: 'POST', body }),
    upload: async (file, user) => {
      const body = new FormData()
      body.append('file', file)
      if (user.id) body.append('user_id', user.id)
      if (user.name) body.append('user_name', user.name)
      const data = await request('/api/attendance/upload', {
        method: 'POST',
        body,
      })
      const path =
        data?.filePath ||
        data?.file_path ||
        data?.path ||
        data?.url ||
        data?.file
      const result = Array.isArray(path) ? path[0] : path
      if (typeof result !== 'string' || !result.trim())
        throw new Error('Server did not return an uploaded photo path.')
      return result
    },
  }
}

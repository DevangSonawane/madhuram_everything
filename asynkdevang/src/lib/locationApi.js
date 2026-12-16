// Live staff locations: REST reads (/api/location) and the real-time socket (/ws/location).

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'https://api.madhuram.enterprises'

export class LocationApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

async function request(path, authToken) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
  })
  const text = await response.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = null
  }
  if (!response.ok) {
    const message =
      response.status === 404
        ? 'Live location is not available on the server yet. Ask for the location API to be deployed.'
        : data?.error || data?.message || `Request failed (${response.status}).`
    throw new LocationApiError(message, response.status)
  }
  return data
}

export function fetchLiveLocations(authToken, projectId) {
  const query = projectId ? `?project_id=${encodeURIComponent(projectId)}` : ''
  return request(`/api/location/live${query}`, authToken)
}

export function fetchLocationHistory(authToken, userId, { from, to, attendanceId, maxPoints } = {}) {
  const params = new URLSearchParams()
  if (attendanceId) params.set('attendance_id', attendanceId)
  else {
    if (from) params.set('from', new Date(from).toISOString())
    if (to) params.set('to', new Date(to).toISOString())
  }
  if (maxPoints) params.set('max_points', maxPoints)
  const query = params.toString()
  return request(`/api/location/history/${encodeURIComponent(userId)}${query ? `?${query}` : ''}`, authToken)
}

export function locationSocketUrl() {
  const url = new URL(API_BASE_URL)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.pathname = '/ws/location'
  url.search = ''
  return url.toString()
}

// Keeps a socket open for as long as the caller wants it: authenticates with the token,
// pings every 30s, and reconnects with backoff. Returns a function that closes it for good.
// onState receives 'connecting' | 'live' | 'reconnecting' | 'denied'.
export function connectLocationSocket(authToken, { onEvent, onState }) {
  let socket = null
  let closed = false
  let attempt = 0
  let pingTimer = null
  let retryTimer = null

  const open = () => {
    if (closed) return
    onState?.(attempt === 0 ? 'connecting' : 'reconnecting')
    socket = new WebSocket(locationSocketUrl())

    socket.onopen = () => {
      socket.send(JSON.stringify({ type: 'auth', token: authToken }))
    }

    socket.onmessage = (message) => {
      let event
      try {
        event = JSON.parse(message.data)
      } catch {
        return
      }
      if (event.type === 'auth_ok') {
        attempt = 0
        onState?.('live')
        clearInterval(pingTimer)
        pingTimer = setInterval(() => {
          if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'ping' }))
        }, 30000)
        return
      }
      if (event.type === 'auth_error') {
        closed = true
        onState?.('denied', event.error)
        return
      }
      if (event.type !== 'pong') onEvent?.(event)
    }

    socket.onclose = (event) => {
      clearInterval(pingTimer)
      if (closed) return
      if (event.code === 4401 || event.code === 4403) {
        closed = true
        onState?.('denied')
        return
      }
      attempt += 1
      onState?.('reconnecting')
      retryTimer = setTimeout(open, Math.min(30000, 1000 * 2 ** Math.min(attempt, 5)))
    }
  }

  open()

  return () => {
    closed = true
    clearInterval(pingTimer)
    clearTimeout(retryTimer)
    if (socket && socket.readyState <= WebSocket.OPEN) socket.close(1000, 'Closed')
  }
}

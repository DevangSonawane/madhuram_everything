import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { Battery, Crosshair, MapPin, RefreshCw, Route, Search, Signal, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import { connectLocationSocket, fetchLiveLocations, fetchLocationHistory } from '../lib/locationApi'
import { locationPoint, projectLocationFields } from '../lib/projectLocation'

const DEFAULT_CENTER = [19.076, 72.8777]
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'

const CONNECTION = {
  online: { label: 'Live', color: '#16a34a', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  stale: { label: 'Delayed', color: '#d97706', badge: 'bg-amber-50 text-amber-700 border-amber-200' },
  offline: { label: 'Offline', color: '#64748b', badge: 'bg-canvas-100 text-ink-600 border-canvas-200' },
  no_signal: { label: 'Waiting for GPS', color: '#64748b', badge: 'bg-canvas-100 text-ink-600 border-canvas-200' },
}

const STATUS_PROBLEM = {
  permission_denied: 'Location permission turned off',
  gps_off: 'GPS turned off',
  paused: 'Tracking paused',
}

const RANGES = [
  { id: 'session', label: 'This session' },
  { id: '2h', label: 'Last 2 hours' },
  { id: 'today', label: 'Today' },
  { id: 'custom', label: 'Custom' },
]

function connectionFor(recordedAt, windows, now) {
  if (!recordedAt) return 'no_signal'
  const age = (now - new Date(recordedAt).getTime()) / 1000
  if (age <= windows.online) return 'online'
  if (age <= windows.offline) return 'stale'
  return 'offline'
}

function timeAgo(value, now) {
  if (!value) return '—'
  const seconds = Math.max(0, Math.round((now - new Date(value).getTime()) / 1000))
  if (seconds < 45) return 'just now'
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ${Math.round((seconds % 3600) / 60)} min ago`
  return new Date(value).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

const clockTime = (value) =>
  value ? new Date(value).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—'

const initials = (name) =>
  String(name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || '?'

// Same measure the server uses for a route's distance.
function distanceMeters(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * 6371000 * Math.asin(Math.sqrt(h))
}

const formatDistance = (metres) => (metres >= 1000 ? `${(metres / 1000).toFixed(2)} km` : `${Math.round(metres || 0)} m`)

const toLocalInput = (date) => {
  const offset = date.getTimezoneOffset() * 60000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])

function personIcon(person, selected) {
  const problem = STATUS_PROBLEM[person.status]
  const color = (CONNECTION[person.connection] || CONNECTION.offline).color
  const ring = problem ? '#e11d48' : selected ? '#4A5FE0' : '#ffffff'
  const size = selected ? 38 : 32
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:3px solid ${ring};box-shadow:0 2px 8px rgba(15,23,42,.35);display:flex;align-items:center;justify-content:center;color:#fff;font:700 ${selected ? 13 : 12}px/1 Inter,system-ui,sans-serif">${escapeHtml(initials(person.name))}</div>`,
  })
}

const siteIcon = L.divIcon({
  className: '',
  iconSize: [14, 14],
  iconAnchor: [7, 7],
  html: '<div style="width:14px;height:14px;border-radius:3px;background:#4A5FE0;border:2px solid #fff;box-shadow:0 1px 4px rgba(15,23,42,.4)"></div>',
})

const endpointIcon = (color, label) =>
  L.divIcon({
    className: '',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    html: `<div style="width:22px;height:22px;border-radius:9999px;background:${color};border:2px solid #fff;box-shadow:0 1px 5px rgba(15,23,42,.4);display:flex;align-items:center;justify-content:center;color:#fff;font:700 10px/1 Inter,system-ui,sans-serif">${label}</div>`,
  })

export default function LiveLocation() {
  const { authToken, projects } = useApp()
  const [people, setPeople] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [socketState, setSocketState] = useState('connecting')
  const [projectFilter, setProjectFilter] = useState('')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [windows, setWindows] = useState({ online: 120, offline: 600 })
  const [now, setNow] = useState(Date.now())
  const [rangeId, setRangeId] = useState('session')
  const [customFrom, setCustomFrom] = useState(() => toLocalInput(new Date(Date.now() - 4 * 3600 * 1000)))
  const [customTo, setCustomTo] = useState(() => toLocalInput(new Date()))
  const [route, setRoute] = useState(null)
  const [routeLoading, setRouteLoading] = useState(false)
  const [routeError, setRouteError] = useState('')

  const mapNode = useRef(null)
  const mapRef = useRef(null)
  const peopleLayer = useRef(null)
  const siteLayer = useRef(null)
  const routeLayer = useRef(null)
  const markers = useRef(new Map())
  const accuracyCircle = useRef(null)
  const fittedOnce = useRef(false)
  const refreshTimer = useRef(null)
  const routeRef = useRef(null)
  routeRef.current = route

  // ─── Data ──────────────────────────────────────────────────────────────────
  const loadLive = useCallback(async () => {
    try {
      const data = await fetchLiveLocations(authToken, projectFilter || undefined)
      setPeople(Array.isArray(data?.users) ? data.users : [])
      if (data?.online_window_seconds) setWindows({ online: data.online_window_seconds, offline: data.offline_window_seconds || 600 })
      setError('')
    } catch (err) {
      setError(err.message || 'Unable to load live locations.')
    } finally {
      setLoading(false)
    }
  }, [authToken, projectFilter])

  // Coalesce bursts (several people checking in at once) into one reload.
  const scheduleReload = useCallback(() => {
    clearTimeout(refreshTimer.current)
    refreshTimer.current = setTimeout(loadLive, 800)
  }, [loadLive])

  useEffect(() => {
    setLoading(true)
    loadLive()
    const poll = setInterval(loadLive, 60000) // fallback if the socket is down
    return () => {
      clearInterval(poll)
      clearTimeout(refreshTimer.current)
    }
  }, [loadLive])

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(tick)
  }, [])

  useEffect(() => {
    if (!authToken) return undefined
    return connectLocationSocket(authToken, {
      onState: (state) => setSocketState(state),
      onEvent: (event) => {
        if (projectFilter && String(event.project_id) !== String(projectFilter)) return
        if (event.type === 'location_update') {
          setPeople((current) => {
            if (!current.some((person) => person.user_id === event.user_id)) {
              scheduleReload()
              return current
            }
            return current.map((person) =>
              person.user_id === event.user_id
                ? {
                    ...person,
                    lat: event.lat,
                    lng: event.lng,
                    accuracy: event.accuracy,
                    speed: event.speed,
                    heading: event.heading,
                    battery: event.battery,
                    is_mocked: event.is_mocked,
                    recorded_at: event.recorded_at,
                    status: event.status || person.status,
                  }
                : person
            )
          })
          const shown = routeRef.current
          if (shown && shown.userId === event.user_id && shown.live) {
            const last = shown.points[shown.points.length - 1]
            const added = last ? distanceMeters(last, event) : 0
            setRoute({
              ...shown,
              points: [...shown.points, { lat: event.lat, lng: event.lng, recorded_at: event.recorded_at }],
              totalPoints: shown.totalPoints + 1,
              distance: shown.distance + (event.accuracy == null || event.accuracy <= 100 ? added : 0),
            })
          }
        } else if (event.type === 'tracking_status') {
          if (event.status === 'started') scheduleReload()
          else if (event.status === 'stopped') setPeople((current) => current.filter((person) => person.user_id !== event.user_id))
          else setPeople((current) => current.map((person) => (person.user_id === event.user_id ? { ...person, status: event.status, status_at: event.at } : person)))
        }
      },
    })
  }, [authToken, projectFilter, scheduleReload])

  const enriched = useMemo(
    () => people.map((person) => ({ ...person, connection: connectionFor(person.recorded_at, windows, now) })),
    [people, windows, now]
  )

  const visible = useMemo(() => {
    const text = query.trim().toLowerCase()
    const order = { online: 0, stale: 1, no_signal: 2, offline: 3 }
    return enriched
      .filter((person) => !text || `${person.name} ${person.project_name || ''} ${person.phone_number || ''}`.toLowerCase().includes(text))
      .sort((a, b) => (order[a.connection] ?? 9) - (order[b.connection] ?? 9) || String(a.name).localeCompare(String(b.name)))
  }, [enriched, query])

  const counts = useMemo(() => {
    const result = { online: 0, stale: 0, offline: 0, problem: 0 }
    enriched.forEach((person) => {
      if (person.connection === 'online') result.online += 1
      else if (person.connection === 'stale') result.stale += 1
      else result.offline += 1
      if (STATUS_PROBLEM[person.status]) result.problem += 1
    })
    return result
  }, [enriched])

  const selected = enriched.find((person) => person.user_id === selectedId) || null

  const sites = useMemo(
    () =>
      (projects || [])
        .filter((project) => !projectFilter || String(project.id) === String(projectFilter))
        .map((project) => {
          const fields = projectLocationFields(project)
          const point = locationPoint(fields.location_latitude, fields.location_longitude)
          return point ? { id: project.id, name: project.name, point, radius: Number(fields.location_radius) || 0 } : null
        })
        .filter(Boolean),
    [projects, projectFilter]
  )

  // ─── Map ───────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!mapNode.current || mapRef.current) return undefined
    const map = L.map(mapNode.current, { zoomControl: true }).setView(DEFAULT_CENTER, 11)
    L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTRIBUTION }).addTo(map)
    siteLayer.current = L.layerGroup().addTo(map)
    routeLayer.current = L.layerGroup().addTo(map)
    peopleLayer.current = L.layerGroup().addTo(map)
    mapRef.current = map
    const resize = new ResizeObserver(() => map.invalidateSize())
    resize.observe(mapNode.current)
    return () => {
      resize.disconnect()
      map.remove()
      mapRef.current = null
      markers.current.clear()
    }
  }, [])

  useEffect(() => {
    const layer = siteLayer.current
    if (!layer) return
    layer.clearLayers()
    sites.forEach((site) => {
      L.marker([site.point.lat, site.point.lng], { icon: siteIcon, keyboard: false })
        .bindTooltip(`Site: ${escapeHtml(site.name)}`)
        .addTo(layer)
      if (site.radius > 0) {
        L.circle([site.point.lat, site.point.lng], { radius: site.radius, color: '#4A5FE0', weight: 1.5, fillOpacity: 0.06, interactive: false }).addTo(layer)
      }
    })
  }, [sites])

  useEffect(() => {
    const layer = peopleLayer.current
    const map = mapRef.current
    if (!layer || !map) return
    const seen = new Set()
    enriched.forEach((person) => {
      const point = locationPoint(person.lat, person.lng) || locationPoint(person.check_in_lat, person.check_in_lng)
      if (!point) return
      seen.add(person.user_id)
      const isSelected = person.user_id === selectedId
      let marker = markers.current.get(person.user_id)
      if (!marker) {
        marker = L.marker([point.lat, point.lng], { icon: personIcon(person, isSelected), riseOnHover: true })
        marker.on('click', () => setSelectedId(person.user_id))
        marker.addTo(layer)
        markers.current.set(person.user_id, marker)
      } else {
        marker.setLatLng([point.lat, point.lng])
        marker.setIcon(personIcon(person, isSelected))
      }
      marker.setZIndexOffset(isSelected ? 1000 : 0)
      marker.bindTooltip(
        `<strong>${escapeHtml(person.name)}</strong><br/>${escapeHtml(person.project_name || '')}<br/>${escapeHtml(
          person.recorded_at ? `Updated ${timeAgo(person.recorded_at, now)}` : 'Check-in location'
        )}`,
        { direction: 'top', offset: [0, -14] }
      )
    })
    for (const [userId, marker] of markers.current) {
      if (!seen.has(userId)) {
        layer.removeLayer(marker)
        markers.current.delete(userId)
      }
    }

    if (accuracyCircle.current) {
      map.removeLayer(accuracyCircle.current)
      accuracyCircle.current = null
    }
    const chosen = enriched.find((person) => person.user_id === selectedId)
    const chosenPoint = chosen && locationPoint(chosen.lat, chosen.lng)
    if (chosenPoint && chosen.accuracy > 0) {
      accuracyCircle.current = L.circle([chosenPoint.lat, chosenPoint.lng], {
        radius: chosen.accuracy,
        color: '#4A5FE0',
        weight: 1,
        fillOpacity: 0.1,
        interactive: false,
      }).addTo(map)
    }

    if (!fittedOnce.current && seen.size) {
      // The map box may still be settling into its final size; measure first, and try again on
      // a later update if it has no size yet (a fit at zero size zooms out to the whole world).
      map.invalidateSize()
      if (map.getSize().x > 0 && map.getSize().y > 0) {
        const bounds = L.latLngBounds([...markers.current.values()].map((marker) => marker.getLatLng()))
        sites.forEach((site) => bounds.extend([site.point.lat, site.point.lng]))
        map.fitBounds(bounds.pad(0.25), { maxZoom: 16 })
        fittedOnce.current = true
      }
    }
  }, [enriched, selectedId, now, sites])

  useEffect(() => {
    const layer = routeLayer.current
    if (!layer) return
    layer.clearLayers()
    const points = (route?.points || []).map((point) => locationPoint(point.lat, point.lng)).filter(Boolean)
    if (!points.length) return
    const line = L.polyline(points.map((p) => [p.lat, p.lng]), { color: '#4A5FE0', weight: 4, opacity: 0.85 }).addTo(layer)
    L.marker([points[0].lat, points[0].lng], { icon: endpointIcon('#16a34a', 'S'), keyboard: false })
      .bindTooltip(`Start · ${clockTime(route.points[0].recorded_at)}`)
      .addTo(layer)
    if (points.length > 1) {
      const last = points[points.length - 1]
      L.marker([last.lat, last.lng], { icon: endpointIcon('#e11d48', 'E'), keyboard: false })
        .bindTooltip(`Latest · ${clockTime(route.points[route.points.length - 1].recorded_at)}`)
        .addTo(layer)
    }
    if (route.fit) {
      mapRef.current?.fitBounds(line.getBounds().pad(0.2), { maxZoom: 17 })
      setRoute((current) => (current ? { ...current, fit: false } : current))
    }
  }, [route])

  const focusPerson = (person) => {
    setSelectedId(person.user_id)
    const point = locationPoint(person.lat, person.lng) || locationPoint(person.check_in_lat, person.check_in_lng)
    if (point) mapRef.current?.setView([point.lat, point.lng], Math.max(mapRef.current.getZoom(), 16))
  }

  const fitEveryone = () => {
    const map = mapRef.current
    if (!map || !markers.current.size) return
    map.invalidateSize()
    const bounds = L.latLngBounds([...markers.current.values()].map((marker) => marker.getLatLng()))
    map.fitBounds(bounds.pad(0.25), { maxZoom: 16 })
  }

  const loadRoute = async () => {
    if (!selected) return
    setRouteLoading(true)
    setRouteError('')
    try {
      let options
      if (rangeId === 'session') options = { attendanceId: selected.attendance_id }
      else if (rangeId === '2h') options = { from: new Date(Date.now() - 2 * 3600 * 1000), to: new Date() }
      else if (rangeId === 'today') {
        const start = new Date()
        start.setHours(0, 0, 0, 0)
        options = { from: start, to: new Date() }
      } else {
        const from = new Date(customFrom)
        const to = new Date(customTo)
        if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) throw new Error('Choose a start time before the end time.')
        options = { from, to }
      }
      const data = await fetchLocationHistory(authToken, selected.user_id, options)
      setRoute({
        userId: selected.user_id,
        name: selected.name,
        points: data.points || [],
        totalPoints: data.total_points || 0,
        distance: data.distance_m || 0,
        live: rangeId === 'session' || rangeId === '2h' || rangeId === 'today',
        fit: true,
      })
      if (!data.points?.length) setRouteError('No location points in this time range.')
    } catch (err) {
      setRouteError(err.message || 'Unable to load the route.')
    } finally {
      setRouteLoading(false)
    }
  }

  useEffect(() => {
    if (route && route.userId !== selectedId) setRoute(null)
    setRouteError('')
  }, [selectedId])

  // ─── View ──────────────────────────────────────────────────────────────────
  const socketPill =
    socketState === 'live'
      ? { text: 'Live updates on', className: 'border-emerald-200 bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' }
      : socketState === 'denied'
        ? { text: 'Live updates not allowed', className: 'border-rose-200 bg-rose-50 text-rose-700', dot: 'bg-rose-500' }
        : { text: socketState === 'connecting' ? 'Connecting…' : 'Reconnecting…', className: 'border-amber-200 bg-amber-50 text-amber-700', dot: 'bg-amber-500' }

  return (
    <div className="mx-auto max-w-[1840px]">
      <PageHeader
        crumbs={[{ label: 'Projects', to: '/projects' }, { label: 'Live Location' }]}
        title="Live Location"
        description="Staff who are checked in, on a live map. Locations are shared only between check-in and check-out."
        actions={
          <>
            <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[13px] font-semibold ${socketPill.className}`}>
              <span className={`h-2 w-2 rounded-full ${socketPill.dot}`} />
              {socketPill.text}
            </span>
            <select className="input h-10 w-auto min-w-[200px] text-[14px]" value={projectFilter} onChange={(event) => setProjectFilter(event.target.value)} aria-label="Project">
              <option value="">All projects</option>
              {(projects || []).map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
            <button type="button" onClick={loadLive} className="btn-secondary" disabled={loading}>
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
          </>
        }
      />

      {error ? <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div> : null}

      <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
        <div className="card flex min-h-0 flex-col lg:h-[calc(100vh-210px)] lg:min-h-[520px]">
          <div className="border-b border-canvas-200 p-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-emerald-50 px-2 py-2">
                <p className="num text-[20px] font-bold text-emerald-700">{counts.online}</p>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">Live</p>
              </div>
              <div className="rounded-lg bg-amber-50 px-2 py-2">
                <p className="num text-[20px] font-bold text-amber-700">{counts.stale}</p>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">Delayed</p>
              </div>
              <div className="rounded-lg bg-canvas-100 px-2 py-2">
                <p className="num text-[20px] font-bold text-ink-700">{counts.offline}</p>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">Offline</p>
              </div>
            </div>
            {counts.problem ? (
              <p className="mt-2 text-[12px] font-semibold text-rose-600">
                {counts.problem} with location turned off on their phone
              </p>
            ) : null}
            <div className="relative mt-3">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-500/70" />
              <input className="input h-10 pl-9 text-[14px]" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name or project" />
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {loading && !people.length ? (
              <p className="px-4 py-8 text-center text-sm text-ink-500">Loading…</p>
            ) : !visible.length ? (
              <div className="px-5 py-10 text-center">
                <MapPin size={22} className="mx-auto text-ink-500/60" />
                <p className="mt-2 text-sm font-semibold text-ink-800">{people.length ? 'No one matches your search' : 'No one is checked in right now'}</p>
                <p className="mt-1 text-[13px] text-ink-500">People appear here when they check in from the mobile app.</p>
              </div>
            ) : (
              visible.map((person) => {
                const conn = CONNECTION[person.connection] || CONNECTION.offline
                const problem = STATUS_PROBLEM[person.status]
                const isSelected = person.user_id === selectedId
                return (
                  <button
                    key={person.user_id}
                    type="button"
                    onClick={() => focusPerson(person)}
                    className={`flex w-full items-start gap-3 border-b border-canvas-200 px-4 py-3 text-left transition last:border-b-0 ${isSelected ? 'bg-brand-50' : 'hover:bg-canvas-50'}`}
                  >
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-white" style={{ background: conn.color }}>
                      {initials(person.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-[14px] font-semibold text-ink-950">{person.name}</span>
                        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${conn.badge}`}>{conn.label}</span>
                      </span>
                      <span className="block truncate text-[12px] text-ink-500">{person.project_name || 'No project'}</span>
                      <span className="mt-0.5 flex items-center gap-3 text-[12px] text-ink-500">
                        <span>{person.recorded_at ? timeAgo(person.recorded_at, now) : `Checked in ${clockTime(person.checked_in_at)}`}</span>
                        {person.battery != null ? (
                          <span className={`inline-flex items-center gap-1 ${person.battery <= 15 ? 'font-semibold text-rose-600' : ''}`}>
                            <Battery size={13} />
                            {person.battery}%
                          </span>
                        ) : null}
                      </span>
                      {problem ? <span className="mt-1 block text-[12px] font-semibold text-rose-600">{problem}</span> : null}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </div>

        {/* Below desktop width the details panel sits under the map instead of covering it. */}
        <div className="card flex flex-col overflow-hidden lg:relative lg:block lg:h-[calc(100vh-210px)] lg:min-h-[520px]">
          <div className="relative h-[420px] shrink-0 lg:absolute lg:inset-0 lg:h-auto">
          <div ref={mapNode} className="absolute inset-0 z-0" aria-label="Live location map" />

          <button
            type="button"
            onClick={fitEveryone}
            className="absolute right-3 top-3 z-[400] inline-flex items-center gap-1.5 rounded-lg border border-canvas-200 bg-white px-3 py-2 text-[13px] font-semibold text-ink-800 shadow-sm hover:bg-canvas-50"
          >
            <Crosshair size={14} />
            Show everyone
          </button>
          {!selected ? (
            <div className="pointer-events-none absolute bottom-3 left-3 z-[400] inline-flex items-center gap-2 rounded-lg bg-white/95 px-3 py-2 text-[12px] text-ink-600 shadow-sm">
              <Signal size={13} />
              Select a person to see details and their route
            </div>
          ) : null}
          </div>

          {selected ? (
            <div className="border-t border-canvas-200 bg-white p-4 lg:absolute lg:bottom-3 lg:left-3 lg:z-[400] lg:w-[440px] lg:max-w-[calc(100%-24px)] lg:rounded-xl lg:border lg:shadow-popover">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[16px] font-bold text-ink-950">{selected.name}</p>
                  <p className="truncate text-[13px] text-ink-500">
                    {selected.project_name || 'No project'}
                    {selected.phone_number ? ` · ${selected.phone_number}` : ''}
                  </p>
                </div>
                <button type="button" onClick={() => setSelectedId(null)} className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink-500 hover:bg-canvas-100" aria-label="Close">
                  <X size={16} />
                </button>
              </div>

              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px]">
                <dt className="text-ink-500">Checked in</dt>
                <dd className="num text-right text-ink-900">{clockTime(selected.checked_in_at)}</dd>
                <dt className="text-ink-500">Last update</dt>
                <dd className="text-right text-ink-900">{selected.recorded_at ? timeAgo(selected.recorded_at, now) : 'No GPS yet'}</dd>
                <dt className="text-ink-500">Accuracy</dt>
                <dd className="num text-right text-ink-900">{selected.accuracy != null ? `± ${Math.round(selected.accuracy)} m` : '—'}</dd>
                <dt className="text-ink-500">Battery</dt>
                <dd className="num text-right text-ink-900">{selected.battery != null ? `${selected.battery}%` : '—'}</dd>
              </dl>
              {STATUS_PROBLEM[selected.status] ? (
                <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-[12px] font-semibold text-rose-700">{STATUS_PROBLEM[selected.status]} — showing the last known location.</p>
              ) : null}
              {selected.is_mocked ? <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[12px] font-semibold text-amber-700">The phone reported a mock (fake) location.</p> : null}

              <div className="mt-3 border-t border-canvas-200 pt-3">
                <p className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-ink-500">
                  <Route size={13} />
                  Route
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {RANGES.map((range) => (
                    <button
                      key={range.id}
                      type="button"
                      onClick={() => setRangeId(range.id)}
                      className={`rounded-full border px-3 py-1 text-[12px] font-semibold transition ${rangeId === range.id ? 'border-brand-400 bg-brand-50 text-brand-700' : 'border-canvas-200 text-ink-600 hover:bg-canvas-50'}`}
                    >
                      {range.label}
                    </button>
                  ))}
                </div>
                {rangeId === 'custom' ? (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <input type="datetime-local" className="input h-9 px-2 text-[12px]" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} aria-label="From" />
                    <input type="datetime-local" className="input h-9 px-2 text-[12px]" value={customTo} onChange={(event) => setCustomTo(event.target.value)} aria-label="To" />
                  </div>
                ) : null}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button type="button" onClick={loadRoute} className="btn-primary btn-sm" disabled={routeLoading}>
                    <Route size={13} />
                    {routeLoading ? 'Loading…' : route && route.userId === selected.user_id ? 'Reload route' : 'Show route'}
                  </button>
                  {route && route.userId === selected.user_id ? (
                    <>
                      <span className="text-[12px] text-ink-600">
                        <span className="num font-semibold text-ink-900">{formatDistance(route.distance)}</span> · {route.totalPoints} points
                      </span>
                      <button type="button" onClick={() => setRoute(null)} className="text-[12px] font-semibold text-ink-500 hover:text-ink-800">
                        Clear
                      </button>
                    </>
                  ) : null}
                </div>
                {routeError ? <p className="mt-2 text-[12px] text-rose-600">{routeError}</p> : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

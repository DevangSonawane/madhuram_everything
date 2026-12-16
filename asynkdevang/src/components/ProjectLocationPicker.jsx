import React, { useEffect, useRef, useState } from 'react'
import { LocateFixed, MapPin } from 'lucide-react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'
import { locationNumber, locationPoint } from '../lib/projectLocation'

const pinIcon = L.icon({ iconUrl: markerIcon, iconRetinaUrl: markerIcon2x, shadowUrl: markerShadow, iconSize: [25, 41], iconAnchor: [12, 41], shadowSize: [41, 41] })
const DEFAULT_CENTER = [19.076, 72.8777]

function LocationMap({ latitude, longitude, radius, onPick, disabled }) {
  const container = useRef(null)
  const mapRef = useRef(null)
  const layersRef = useRef(null)
  const pickRef = useRef(onPick)
  const disabledRef = useRef(disabled)
  pickRef.current = onPick
  disabledRef.current = disabled
  const [tileError, setTileError] = useState(false)

  useEffect(() => {
    const point = locationPoint(latitude, longitude)
    const map = L.map(container.current, { scrollWheelZoom: false }).setView(point ? [point.lat, point.lng] : DEFAULT_CENTER, point ? 16 : 12)
    mapRef.current = map
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map)
    tiles.on('tileerror', () => setTileError(true))
    tiles.on('tileload', () => setTileError(false))
    const layers = L.layerGroup().addTo(map)
    layersRef.current = layers
    map.on('click', event => {
      if (!disabledRef.current) {
        const point = event.latlng.wrap()
        pickRef.current({ lat: Math.max(-90, Math.min(90, point.lat)), lng: point.lng })
      }
    })
    const observer = new ResizeObserver(() => map.invalidateSize())
    observer.observe(container.current)
    return () => { observer.disconnect(); map.remove(); mapRef.current = null; layersRef.current = null }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const layers = layersRef.current
    if (!map || !layers) return
    layers.clearLayers()
    const point = locationPoint(latitude, longitude)
    if (!point) return
    const position = [point.lat, point.lng]
    const marker = L.marker(position, { icon: pinIcon, draggable: !disabled, alt: 'Selected project location', title: 'Drag to move project location' }).addTo(layers)
    marker.on('dragend', () => {
      const next = marker.getLatLng().wrap()
      pickRef.current({ lat: next.lat, lng: next.lng })
    })
    const metres = locationNumber(radius) ?? 300
    if (metres > 0) L.circle(position, { radius: metres, color: '#4A5FE0', fillOpacity: 0.12, weight: 2, interactive: false }).addTo(layers)
    map.setView(position, Math.max(map.getZoom(), 15), { animate: false })
  }, [latitude, longitude, radius, disabled])

  return <div className="space-y-2">
    <div ref={container} role="region" aria-label="Project location map" className="relative z-0 h-[300px] w-full rounded-xl border sm:h-[380px]" />
    {tileError && <p role="status" className="text-sm text-amber-700">Map tiles could not load. You can still enter latitude and longitude below.</p>}
    <p className="text-xs text-ink-500">Click or tap the map to place a pin, or drag the pin to adjust it. The circle shows the attendance radius. Use + / − to zoom.</p>
  </div>
}

export default function ProjectLocationPicker({ form, onChange, disabled }) {
  const [mapOpen, setMapOpen] = useState(false)
  const [locating, setLocating] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(true)
  const disabledRef = useRef(disabled)
  disabledRef.current = disabled
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const point = locationPoint(form.location_latitude, form.location_longitude)
  const pick = ({ lat, lng }) => {
    onChange(prev => ({ ...prev, location_latitude: lat.toFixed(6), location_longitude: lng.toFixed(6), location_radius: prev.location_radius === '' ? '300' : prev.location_radius }))
    setError('')
  }
  const locate = () => {
    if (!navigator.geolocation) { setError('Location is unavailable on this device. Enter coordinates or use the map.'); return }
    setLocating(true); setError('')
    navigator.geolocation.getCurrentPosition(position => {
      if (!mounted.current) return
      setLocating(false)
      if (disabledRef.current) return
      pick({ lat: position.coords.latitude, lng: position.coords.longitude })
      setMapOpen(true)
    }, () => {
      if (!mounted.current) return
      setLocating(false); setError('Could not get your location. Allow location access, or select the site on the map.')
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 })
  }
  const update = (field, value) => onChange(prev => ({ ...prev, [field]: value }))

  return <section className="space-y-4 rounded-xl border bg-canvas-50/50 p-4">
    <div><h3 className="font-semibold">Project map location</h3><p className="mt-1 text-sm text-ink-500">Select the site on the map or enter its coordinates. This location and radius are used for attendance.</p></div>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn-secondary" aria-expanded={mapOpen} disabled={disabled} onClick={() => setMapOpen(open => !open)}><MapPin size={16} />{mapOpen ? 'Hide map' : 'Select location from map'}</button>
      <button type="button" className="btn-secondary" disabled={disabled || locating} onClick={locate}><LocateFixed size={16} />{locating ? 'Locating…' : 'Use current location'}</button>
      {(form.location_latitude !== '' || form.location_longitude !== '') && <button type="button" className="btn-ghost" disabled={disabled || locating} onClick={() => onChange(prev => ({ ...prev, location_latitude: '', location_longitude: '', location_radius: '', location_name: '' }))}>Clear map location</button>}
    </div>
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    {mapOpen && <LocationMap latitude={form.location_latitude} longitude={form.location_longitude} radius={form.location_radius} onPick={pick} disabled={disabled} />}
    <div className="grid gap-4 sm:grid-cols-2">
      <label><span className="label">Location name</span><input className="input" value={form.location_name} disabled={disabled} onChange={e => update('location_name', e.target.value)} placeholder="e.g. Main site entrance" /></label>
      <label><span className="label">Radius (metres)</span><input className="input" type="number" step="any" min="0.01" value={form.location_radius} disabled={disabled} onChange={e => update('location_radius', e.target.value)} placeholder="300" /></label>
      <label><span className="label">Latitude</span><input className="input" type="number" step="any" min="-90" max="90" value={form.location_latitude} disabled={disabled} onChange={e => update('location_latitude', e.target.value)} placeholder="19.076000" /></label>
      <label><span className="label">Longitude</span><input className="input" type="number" step="any" min="-180" max="180" value={form.location_longitude} disabled={disabled} onChange={e => update('location_longitude', e.target.value)} placeholder="72.877700" /></label>
    </div>
    {point && <p className="text-xs text-ink-500">Selected: {point.lat.toFixed(6)}, {point.lng.toFixed(6)}</p>}
  </section>
}

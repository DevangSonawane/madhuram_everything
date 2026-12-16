export function locationNumber(value) {
  if (value == null || String(value).trim() === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function locationPoint(latitude, longitude) {
  const lat = locationNumber(latitude)
  const lng = locationNumber(longitude)
  if (lat == null || lng == null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  return { lat, lng }
}

export function projectLocationFields(project = {}) {
  const map = project.map_location || project.location_data || {}
  return {
    location_name: project.location_name ?? map.label ?? map.name ?? '',
    location_latitude: project.location_latitude ?? map.lat ?? map.latitude ?? '',
    location_longitude: project.location_longitude ?? map.lng ?? map.longitude ?? '',
    location_radius: project.location_radius ?? map.radius ?? '',
  }
}

export function validateProjectLocation(form) {
  const hasLatitude = String(form.location_latitude ?? '').trim() !== ''
  const hasLongitude = String(form.location_longitude ?? '').trim() !== ''
  const hasRadius = String(form.location_radius ?? '').trim() !== ''
  if (!hasLatitude && !hasLongitude && !hasRadius) return ''
  if (!hasLatitude || !hasLongitude) return 'Enter both latitude and longitude, or select a point on the map.'
  if (!locationPoint(form.location_latitude, form.location_longitude)) return 'Latitude must be between -90 and 90, and longitude between -180 and 180.'
  if (hasRadius && (locationNumber(form.location_radius) == null || Number(form.location_radius) <= 0)) return 'Location radius must be greater than zero metres.'
  return ''
}

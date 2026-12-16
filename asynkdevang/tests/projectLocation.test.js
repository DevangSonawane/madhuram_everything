import test from 'node:test'
import assert from 'node:assert/strict'
import { locationPoint, projectLocationFields, validateProjectLocation } from '../src/lib/projectLocation.js'

test('location coordinates preserve zero and reject missing or out-of-range values', () => {
  assert.deepEqual(locationPoint('0', '0'), { lat: 0, lng: 0 })
  assert.equal(locationPoint('', ''), null)
  assert.equal(locationPoint('91', '72'), null)
  assert.equal(locationPoint('19', '-181'), null)
  assert.equal(locationPoint('abc', '72'), null)
})
test('location is optional, but partial coordinates and invalid radii cannot be saved', () => {
  assert.equal(validateProjectLocation({}), '')
  assert.match(validateProjectLocation({ location_latitude: '19' }), /both/)
  assert.match(validateProjectLocation({ location_latitude: '19', location_longitude: '72', location_radius: '-1' }), /greater than zero/)
  assert.equal(validateProjectLocation({ location_latitude: '0', location_longitude: '0', location_radius: '300' }), '')
})
test('editing supports flat and nested project location responses', () => {
  assert.deepEqual(projectLocationFields({ map_location: { lat: 0, lng: 0, radius: 400, label: 'Site' } }), { location_name: 'Site', location_latitude: 0, location_longitude: 0, location_radius: 400 })
  assert.equal(projectLocationFields({ location_latitude: 19, map_location: { lat: 18 } }).location_latitude, 19)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { calculatedTotalQty, isCustomTotalQty, prMultiplier } from '../src/lib/prQuantity.js'

test('multiplier is flats x floors only when both are set', () => {
  assert.equal(prMultiplier('4', '3'), 12)
  assert.equal(prMultiplier('', '3'), 0)
})
test('calculated total uses qty per flat, falling back to sample issued qty', () => {
  assert.equal(calculatedTotalQty({ quantity: '2' }, 12), 24)
  assert.equal(calculatedTotalQty({ quantity: '2' }, 0), 2)
  assert.equal(calculatedTotalQty({ quantity: '0', source: 'Sample', issuedQty: 7 }, 12), 7)
  assert.equal(calculatedTotalQty({ quantity: '', source: 'Manual' }, 12), 0)
})
test('saved rows are custom only when the saved total differs from the multiplier result', () => {
  assert.equal(isCustomTotalQty('2', '24', 12), false)
  assert.equal(isCustomTotalQty('2', '24.00', 12), false)
  assert.equal(isCustomTotalQty('2', '30', 12), true)
  assert.equal(isCustomTotalQty('2', '2', 0), false)
  assert.equal(isCustomTotalQty('0', '30', 12), false)
  assert.equal(isCustomTotalQty('2', '', 12), false)
})

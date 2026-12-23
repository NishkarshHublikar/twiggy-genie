import test from 'node:test'
import assert from 'node:assert/strict'
import { readCatalogue } from '../apps/api/src/data.ts'
import { deliveryEta, distanceKm, searchCommerce, simulatedOrderStatus } from '../packages/shared/src/commerce.ts'

const catalogue = readCatalogue()

test('ETA includes preparation and distance-based travel time', () => {
  const origin = { lat: 12.97, lng: 77.59 }
  assert.equal(distanceKm(origin, origin), 0)
  assert.equal(deliveryEta(12, origin, origin), 15)
  assert.ok(deliveryEta(12, origin, { lat: 13.07, lng: 77.59 }) > 15)
})

test('commerce search applies dish and restaurant filters and excludes closed restaurants', () => {
  const matches = searchCommerce(catalogue, { city: 'Bengaluru', veg: true, maxPrice: 300, minRating: 4 })
  assert.ok(matches.length > 0)
  for (const restaurant of matches) {
    assert.equal(restaurant.city, 'Bengaluru')
    assert.equal(restaurant.is_open, true)
    assert.ok(restaurant.rating >= 4)
    assert.ok(restaurant.starting_price <= 300)
    assert.ok(catalogue.dishes.some((d) => d.restaurant_id === restaurant.id && d.veg_type === 'veg' && d.price <= 300))
  }
  assert.ok(searchCommerce(catalogue, { maxEta: 30 }).every((r) => r.eta_minutes <= 30))
})

test('simulated status advances from placed to delivered using elapsed time', () => {
  const placed = 1_000_000
  const eta = 40
  const status = (minutes: number) => simulatedOrderStatus(placed, eta, placed + minutes * 60_000)
  assert.equal(status(0), 'PLACED')
  assert.equal(status(2), 'ACCEPTED')
  assert.equal(status(8), 'PREPARING')
  assert.equal(status(30), 'OUT_FOR_DELIVERY')
  assert.equal(status(40), 'DELIVERED')
  assert.equal(status(100), 'DELIVERED')
})

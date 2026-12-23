import test from 'node:test'
import assert from 'node:assert/strict'
import { readCatalogue } from '../apps/api/src/data.ts'
import { filterRestaurants } from '../packages/shared/src/catalogue.ts'

const { restaurants, dishes } = readCatalogue()

test('the supplied catalogue has 120 restaurants and 3,000 dishes', () => {
  assert.equal(restaurants.length, 120)
  assert.equal(dishes.length, 3000)
  assert.equal(new Set(restaurants.map((r) => r.city)).size, 6)
  assert.equal(new Set(restaurants.map((r) => r.id)).size, restaurants.length)
  assert.equal(new Set(dishes.map((d) => d.id)).size, dishes.length)
})

test('every dish belongs to a supplied restaurant', () => {
  const ids = new Set(restaurants.map((r) => r.id))
  assert.ok(dishes.every((d) => ids.has(d.restaurant_id)))
  assert.equal(dishes.filter((d) => d.restaurant_id === 'R001').length, 25)
})

test('restaurant filters combine city, cuisine and search', () => {
  const results = filterRestaurants(restaurants, 'Bengaluru', 'chaat hub', 'South Indian')
  assert.deepEqual(results.map((r) => r.id), ['R001'])
  assert.equal(filterRestaurants(restaurants, 'Mumbai', 'chaat hub', 'All cuisines').length, 0)
  assert.equal(filterRestaurants(restaurants, 'All cities', '', 'All cuisines').length, 120)
})

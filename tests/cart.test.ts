import test from 'node:test'
import assert from 'node:assert/strict'
import { readCatalogue } from '../apps/api/src/data.ts'
import { defaultProfile } from '../packages/shared/src/profile.ts'
import { cancelDemoOrder, demoOrderStatus, dishRestriction, emptyCart, previewCart, setCartQuantity } from '../packages/shared/src/cart.ts'

const catalogue = readCatalogue()
const profile = { ...defaultProfile(), diet: 'nonveg' as const }
const dish = catalogue.dishes.find((d) => catalogue.restaurants.some((r) => r.id === d.restaurant_id && r.is_open))!

test('cart quantities, totals and snapshots use catalogue prices', () => {
  const cart = setCartQuantity(emptyCart(), dish.id, 2, catalogue, profile)
  const preview = previewCart(cart, catalogue, profile)
  assert.equal(preview.subtotal, dish.price * 2)
  assert.equal(preview.total, dish.price * 2 + preview.deliveryFee + preview.platformFee)
  assert.equal(preview.items[0].unitPrice, dish.price)
  assert.deepEqual(setCartQuantity(cart, dish.id, 0, catalogue, profile), emptyCart())
  assert.throws(() => setCartQuantity(cart, dish.id, -1, catalogue, profile))
  const other = catalogue.dishes.find((d) => d.restaurant_id !== dish.restaurant_id &&
    catalogue.restaurants.some((r) => r.id === d.restaurant_id && r.is_open))!
  assert.throws(() => setCartQuantity(cart, other.id, 1, catalogue, profile), /another restaurant/)
})

test('diet and allergen preferences are checked when adding and reviewing', () => {
  const nonveg = catalogue.dishes.find((d) => d.veg_type === 'nonveg')!
  assert.match(dishRestriction(nonveg, defaultProfile())!, /vegetarian/)
  const allergicDish = catalogue.dishes.find((d) => d.allergens.includes('peanut') &&
    catalogue.restaurants.some((r) => r.id === d.restaurant_id && r.is_open))!
  const allergic = { ...profile, allergens: ['peanut'] }
  assert.throws(() => setCartQuantity(emptyCart(), allergicDish.id, 1, catalogue, allergic), /allergen/)
  const cart = setCartQuantity(emptyCart(), allergicDish.id, 1, catalogue, profile)
  assert.throws(() => previewCart(cart, catalogue, allergic), /allergen/)
})

test('closed restaurants cannot be added and cancellation follows order status', () => {
  const closed = catalogue.dishes.find((d) => catalogue.restaurants.some((r) => r.id === d.restaurant_id && !r.is_open))!
  assert.throws(() => setCartQuantity(emptyCart(), closed.id, 1, catalogue, profile), /closed/)
  const preview = previewCart(setCartQuantity(emptyCart(), dish.id, 1, catalogue, profile), catalogue, profile)
  const order = { ...preview, id: 'DEMO-1', placedAt: 1000 }
  const cancelled = cancelDemoOrder(order, 1001)
  assert.equal(demoOrderStatus(cancelled, 1002), 'CANCELLED')
  assert.throws(() => cancelDemoOrder(order, 1000 + preview.etaMinutes * 60_000), /prepared/)
})

test('large totals are flagged for extra confirmation', () => {
  const cart = setCartQuantity(emptyCart(), dish.id, 20, catalogue, profile)
  assert.equal(previewCart(cart, catalogue, profile).needsExtraConfirmation, true)
})

test('Mumbai cart estimates do not use a distant delivery city', () => {
  const cart = setCartQuantity(emptyCart(), 'D1078', 2, catalogue, profile)
  const mismatch = previewCart(cart, catalogue, { ...profile, city: 'Bengaluru' })
  const local = previewCart(cart, catalogue, { ...profile, city: 'Mumbai' })
  assert.equal(mismatch.total, 720)
  assert.equal(mismatch.deliveryCityMismatch, true)
  assert.equal(local.deliveryCityMismatch, false)
  assert.equal(mismatch.etaMinutes, 40)
  assert.equal(mismatch.etaMinutes, local.etaMinutes)
})

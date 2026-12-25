import test from 'node:test'
import assert from 'node:assert/strict'
import { readCatalogue } from '../apps/api/src/data.ts'
import { DemoStore } from '../apps/api/src/store.ts'
import { CommerceTools } from '../apps/api/src/tools.ts'
import { runGenie } from '../apps/api/src/genie.ts'
import type { Catalogue } from '../packages/shared/src/types.ts'
import { defaultProfile } from '../packages/shared/src/profile.ts'

function fixture() {
  const original = readCatalogue()
  const restaurant = { ...original.restaurants[0], lat: 12.9716, lng: 77.5946, is_open: true }
  const base = { ...original.dishes[0], restaurant_id: restaurant.id, veg_type: 'veg' as const, allergens: [], prep_minutes: 10 }
  const catalogue: Catalogue = { restaurants: [restaurant], dishes: [
    { ...base, id: 'D1', name: 'Spicy Paneer', price: 150, spice_level: 5 },
    { ...base, id: 'D2', name: 'Mild Paneer', price: 140, spice_level: 2 },
  ] }
  const store = new DemoStore(catalogue, ':memory:')
  return { catalogue, store, tools: new CommerceTools(catalogue, store) }
}

test('Genie clarifies, edits, previews and waits for a yes', () => {
  const { catalogue, store, tools } = fixture()
  const say = (text: string) => runGenie(text, catalogue, store, tools)
  try {
    assert.match(say('Find something spicy under ₹500').text, /What kind of food/)
    const preview = say('paneer')
    assert.match(preview.text, /Say yes/)
    assert.equal(store.orders().length, 0)
    assert.ok(preview.steps?.some((step) => step.name === 'preview_order'))
    assert.match(say('make it two').text, /Updated to 2/)
    assert.equal(store.state().cart.items[0].quantity, 2)
    assert.match(say('swap the paneer for something less spicy').text, /Mild Paneer/)
    assert.equal(store.state().cart.items[0].dishId, 'D2')
    assert.match(say('yes').text, /placed/)
    assert.equal(store.orders().length, 1)
    assert.match(say('yes').text, /no order preview/)
    assert.match(say('track my last order').text, /placed/)
  } finally { store.close() }
})

test('order confirmation expires and changes invalidate a preview', () => {
  const { store } = fixture()
  try {
    store.setQuantity('D1', 1)
    const first = store.preview(1000)
    store.setQuantity('D1', 2)
    assert.throws(() => store.place(first.confirmation_id, false, 1001), /Review/)
    const second = store.preview(2000)
    assert.throws(() => store.place(second.confirmation_id, false, second.expires_at), /Review/)
    store.place(second.confirmation_id, false, 2001)
    assert.throws(() => store.place(second.confirmation_id, false, 2002), /Review/)
  } finally { store.close() }
})

test('high-value orders require a second yes', () => {
  const { catalogue, store, tools } = fixture()
  const say = (text: string) => runGenie(text, catalogue, store, tools)
  try {
    assert.match(say('order 20 paneer').text, /Say yes/)
    assert.match(say('yes').text, /above ₹2,000/)
    assert.equal(store.orders().length, 0)
    assert.match(say('yes').text, /placed/)
    assert.equal(store.orders().length, 1)
  } finally { store.close() }
})

test('orders require a matching delivery city', () => {
  const catalogue = readCatalogue()
  const store = new DemoStore(catalogue, ':memory:')
  try {
    store.setQuantity('D1078', 2)
    assert.throws(() => store.preview(), /delivery city/)
    store.updateProfile({ ...defaultProfile(), city: 'Mumbai' })
    assert.equal(store.preview().preview.etaMinutes, 40)
  } finally { store.close() }
})

test('recommendations respect the requested city and saved diet without adding to cart', () => {
  const catalogue = readCatalogue()
  const store = new DemoStore(catalogue, ':memory:')
  const tools = new CommerceTools(catalogue, store)
  try {
    const question = 'What is the best dish I can have non veg in Mumbai?'
    assert.match(runGenie(question, catalogue, store, tools).text, /saved diet excludes/)
    store.updateProfile({ ...defaultProfile(), city: 'Mumbai', diet: 'nonveg' })
    assert.match(runGenie(question, catalogue, store, tools).text, /recommend .*Mumbai/)
    assert.equal(store.state().cart.items.length, 0)
  } finally { store.close() }
})

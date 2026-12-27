import test from 'node:test'
import assert from 'node:assert/strict'
import { readCatalogue } from '../apps/api/src/data.ts'
import { DemoStore } from '../apps/api/src/store.ts'
import { CommerceTools } from '../apps/api/src/tools.ts'
import { connectCommerceMcp } from '../apps/api/src/mcp-client.ts'
import { runModelGenie, type ModelStream } from '../apps/api/src/model-genie.ts'

test('model turns use MCP tools and wait for an explicit order confirmation', async () => {
  const catalogue = readCatalogue()
  const store = new DemoStore(catalogue, ':memory:')
  const mcp = await connectCommerceMcp(new CommerceTools(catalogue, store))
  let round = 0
  const model: ModelStream = async function* (input) {
    if (round === 0) {
      assert.ok(!input.previousId)
      yield { type: 'call', name: 'add_to_cart', arguments: '{"dish_id":"D0001","quantity":1,"mode":"set"}', callId: 'a' }
    } else {
      assert.equal(input.previousId, 'response-1')
      yield { type: 'call', name: 'preview_order', arguments: '{}', callId: 'b' }
    }
    yield { type: 'complete', id: 'response-' + (++round) }
  }
  try {
    const events = []
    for await (const event of runModelGenie('Order a dosa', catalogue, store, mcp, model)) events.push(event)
    assert.ok(events.some((event) => event.type === 'tool' && event.step.name === 'preview_order'))
    assert.equal((await store.orders()).length, 0)
    assert.equal((await store.state()).cart.items.length, 1)
    for await (const _event of runModelGenie('yes', catalogue, store, mcp, model)) { /* consume */ }
    assert.equal((await store.orders()).length, 1)
    assert.equal((await store.state()).cart.items.length, 0)
  } finally { await mcp.close(); store.close() }
})

test('model text can stream without creating an order', async () => {
  const catalogue = readCatalogue()
  const store = new DemoStore(catalogue, ':memory:')
  const mcp = await connectCommerceMcp(new CommerceTools(catalogue, store))
  const model: ModelStream = async function* () {
    yield { type: 'delta', text: 'Which dish would you like?' }
    yield { type: 'complete', id: 'response-1' }
  }
  try {
    const events = []
    for await (const event of runModelGenie('Something nice', catalogue, store, mcp, model)) events.push(event)
    assert.ok(events.some((event) => event.type === 'delta'))
    assert.equal((await store.orders()).length, 0)
  } finally { await mcp.close(); store.close() }
})

test('model cannot preview a cart above the requested budget', async () => {
  const catalogue = readCatalogue()
  const store = new DemoStore(catalogue, ':memory:')
  const mcp = await connectCommerceMcp(new CommerceTools(catalogue, store))
  let round = 0
  const model: ModelStream = async function* (input) {
    if (round++ === 0) {
      yield { type: 'call', name: 'add_to_cart', arguments: '{"dish_id":"D0001","quantity":1,"mode":"set"}', callId: 'a' }
      yield { type: 'call', name: 'preview_order', arguments: '{}', callId: 'b' }
      yield { type: 'complete', id: 'r1' }
    } else {
      assert.ok(JSON.stringify(input.input).includes('requested budget'))
      yield { type: 'delta', text: 'Please increase your budget.' }
      yield { type: 'complete', id: 'r2' }
    }
  }
  try {
    const events = []
    for await (const event of runModelGenie('Order dosa under 200', catalogue, store, mcp, model)) events.push(event)
    assert.ok(!events.some((event) => event.type === 'tool' && event.step.name === 'preview_order'))
    assert.equal((await store.orders()).length, 0)
    const replies = []
    let editRound = 0
    for await (const event of runModelGenie('make it two', catalogue, store, mcp, async function* () {
      if (editRound++ === 0) {
        yield { type: 'call', name: 'preview_order', arguments: '{}', callId: 'c' }
        yield { type: 'complete', id: 'r3' }
      } else {
        yield { type: 'delta', text: 'Please adjust the cart.' }
        yield { type: 'complete', id: 'r4' }
      }
    })) replies.push(event)
    assert.ok(!replies.some((event) => event.type === 'tool' && event.step.name === 'preview_order'))
  } finally { await mcp.close(); store.close() }
})

test('model checks requested delivery time, allergens and spice before preview', async () => {
  const catalogue = readCatalogue()
  const cases = [
    { message: 'Order dosa within 1 minute', dish: catalogue.dishes.find((d) => d.id === 'D0001')! },
    { message: 'Order food without peanuts', dish: catalogue.dishes.find((d) => d.veg_type === 'veg' && d.allergens.includes('peanut') && d.price < 466)! },
    { message: 'Order something spicy', dish: catalogue.dishes.find((d) => d.veg_type === 'veg' && d.spice_level < 4 && d.price < 466)! },
  ]
  for (const { message, dish } of cases) {
    const store = new DemoStore(catalogue, ':memory:')
    const mcp = await connectCommerceMcp(new CommerceTools(catalogue, store))
    let round = 0
    try {
      const events = []
      for await (const event of runModelGenie(message, catalogue, store, mcp, async function* () {
        if (round++ === 0) {
          yield { type: 'call', name: 'add_to_cart', arguments: JSON.stringify({ dish_id: dish.id, quantity: 1 }), callId: 'a' }
          yield { type: 'call', name: 'preview_order', arguments: '{}', callId: 'b' }
          yield { type: 'complete', id: 'r1' }
        } else {
          yield { type: 'delta', text: 'Please adjust the cart.' }
          yield { type: 'complete', id: 'r2' }
        }
      })) events.push(event)
      assert.ok(!events.some((event) => event.type === 'tool' && event.step.name === 'preview_order'), message)
      assert.equal((await store.orders()).length, 0)
    } finally { await mcp.close(); store.close() }
  }
})

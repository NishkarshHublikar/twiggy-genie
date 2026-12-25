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
    assert.equal(store.orders().length, 0)
    assert.equal(store.state().cart.items.length, 1)
    for await (const _event of runModelGenie('yes', catalogue, store, mcp, model)) { /* consume */ }
    assert.equal(store.orders().length, 1)
    assert.equal(store.state().cart.items.length, 0)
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
    assert.equal(store.orders().length, 0)
  } finally { await mcp.close(); store.close() }
})

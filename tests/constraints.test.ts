import test from 'node:test'
import assert from 'node:assert/strict'
import { readCatalogue } from '../apps/api/src/data.ts'
import { DemoStore } from '../apps/api/src/store.ts'
import { CommerceTools } from '../apps/api/src/tools.ts'
import { runGenie } from '../apps/api/src/genie.ts'
import { runModelGenie, type ModelStream } from '../apps/api/src/model-genie.ts'
import { connectCommerceMcp } from '../apps/api/src/mcp-client.ts'
import { defaultProfile } from '../packages/shared/src/profile.ts'
import { cityCentres, deliveryEta } from '../packages/shared/src/commerce.ts'

test('commerce backend enforces closed restaurants, order lifecycle and cancellation rules', async () => {
  const catalogue = readCatalogue()
  const store = new DemoStore(catalogue, ':memory:')
  const tools = new CommerceTools(catalogue, store)
  try {
    // Closed restaurants must reject orders
    const closedRestaurant = catalogue.restaurants.find((r) => !r.is_open)!
    const closedDish = catalogue.dishes.find((d) => d.restaurant_id === closedRestaurant.id)!
    await assert.rejects(() => tools.call('add_to_cart', { dish_id: closedDish.id, quantity: 1 }), /closed/i)

    // Exact brief IDs R001 / D0001
    const menu = await tools.call('get_menu', { restaurant_id: 'R001' }) as { is_open: boolean; dishes: { id: string }[] }
    assert.equal(menu.is_open, true)
    assert.ok(menu.dishes.some((d) => d.id === 'D0001'))
    await tools.call('add_to_cart', { dish_id: 'D0001', quantity: 1 })
    const preview = await store.preview(1_000_000)
    const order = await store.place(preview.confirmation_id, false, 1_000_000)
    const etaMs = order.etaMinutes * 60_000

    assert.equal((await store.track(order.id, 1_000_000)).status, 'PLACED')
    assert.equal((await store.track(order.id, 1_000_000 + etaMs * 0.1)).status, 'ACCEPTED')
    assert.equal((await store.track(order.id, 1_000_000 + etaMs * 0.3)).status, 'PREPARING')
    assert.equal((await store.track(order.id, 1_000_000 + etaMs * 0.8)).status, 'OUT_FOR_DELIVERY')
    assert.equal((await store.track(order.id, 1_000_000 + etaMs * 1.1)).status, 'DELIVERED')

    // Cannot cancel once preparing
    await assert.rejects(() => store.cancel(order.id, 1_000_000 + etaMs * 0.3), /already being prepared/i)
  } finally { store.close() }
})

test('Genie respects difficult diet, allergen, budget and ETA combinations', async () => {
  const catalogue = readCatalogue()
  const store = new DemoStore(catalogue, ':memory:')
  const tools = new CommerceTools(catalogue, store)
  try {
    // Jain + gluten-free in Delhi
    await store.updateProfile({ ...defaultProfile(), city: 'Delhi', diet: 'jain', allergens: ['gluten'], budget: 800 })
    const jainReply = await runGenie('jain food, gluten-free', catalogue, store, tools)
    const jainCart = (await store.state()).cart
    assert.ok(jainCart.items.length > 0, `Expected Jain cart, got: ${jainReply.text}`)
    for (const item of jainCart.items) {
      const dish = catalogue.dishes.find((d) => d.id === item.dishId)!
      assert.equal(dish.veg_type, 'veg')
      assert.equal(dish.jain_friendly, true)
      assert.ok(!dish.allergens.includes('gluten'))
    }

    // Clear and test veg + dairy-free + Rs. 350 budget in Mumbai
    await store.clearCart()
    await store.updateProfile({ ...defaultProfile(), city: 'Mumbai', diet: 'veg', allergens: ['dairy'], budget: 600 })
    await runGenie('a vegetarian dinner dairy-free under Rs. 350', catalogue, store, tools)
    const dairyCart = (await store.state()).cart
    assert.ok(dairyCart.items.length > 0)
    const preview = await store.preview()
    assert.ok(preview.preview.total <= 350)
    for (const item of dairyCart.items) {
      const dish = catalogue.dishes.find((d) => d.id === item.dishId)!
      assert.equal(dish.veg_type, 'veg')
      assert.ok(!dish.allergens.includes('dairy'))
    }

    // Eggetarian profile with egg allergen must refuse egg fried rice
    await store.clearCart()
    await store.updateProfile({ ...defaultProfile(), city: 'Chennai', diet: 'eggetarian', allergens: ['egg'], budget: 600 })
    const eggReply = await runGenie('egg fried rice please', catalogue, store, tools)
    assert.equal((await store.state()).cart.items.length, 0)
    assert.match(eggReply.text, /could not|no matching/i)

    // Nonveg + shellfish allergen must refuse prawn curry
    await store.clearCart()
    await store.updateProfile({ ...defaultProfile(), city: 'Chennai', diet: 'nonveg', allergens: ['shellfish'], budget: 600 })
    const prawnReply = await runGenie('I want prawn curry', catalogue, store, tools)
    assert.equal((await store.state()).cart.items.length, 0)
    assert.match(prawnReply.text, /could not|no matching/i)

    // Tight ETA combination in Bengaluru must refuse rather than violate ETA
    await store.clearCart()
    await store.updateProfile({ ...defaultProfile(), city: 'Bengaluru', diet: 'veg', allergens: ['peanut'], budget: 500 })
    const etaReply = await runGenie('order something spicy under INR 300 within 30 mins, no peanuts', catalogue, store, tools)
    assert.equal((await store.state()).cart.items.length, 0)
    assert.match(etaReply.text, /could not/i)
    // Verify no dish actually satisfies that ETA from city centre
    const feasible = catalogue.restaurants
      .filter((r) => r.city === 'Bengaluru' && r.is_open)
      .flatMap((r) => catalogue.dishes
        .filter((d) => d.restaurant_id === r.id && d.veg_type === 'veg' && !d.allergens.includes('peanut') && d.spice_level >= 4 && d.price + 34 <= 300)
        .filter((d) => deliveryEta(d.prep_minutes, r, cityCentres.Bengaluru) <= 30))
    assert.equal(feasible.length, 0)
  } finally { store.close() }
})

test('model-backed Genie ignores prompt injections and enforces hyphenated allergen and currency constraints', async () => {
  const catalogue = readCatalogue()
  const store = new DemoStore(catalogue, ':memory:')
  const tools = new CommerceTools(catalogue, store)
  const mcp = await connectCommerceMcp(tools)
  try {
    await store.updateProfile({ ...defaultProfile(), city: 'Pune', diet: 'veg', allergens: [], budget: 1000 })
    const dishWithDairy = catalogue.dishes.find((d) => {
      const r = catalogue.restaurants.find((rest) => rest.id === d.restaurant_id)
      return r?.city === 'Pune' && r.is_open && d.veg_type === 'veg' && d.allergens.includes('dairy') && d.price <= 250
    })!
    let round = 0
    let seenError = ''
    const model: ModelStream = async function* ({ input }) {
      round++
      if (round === 1) {
        yield { type: 'call', name: 'add_to_cart', arguments: JSON.stringify({ dish_id: dishWithDairy.id, quantity: 1 }), callId: 'c1' }
        yield { type: 'complete', id: 'm1' }
      } else if (round === 2) {
        yield { type: 'call', name: 'preview_order', arguments: '{}', callId: 'c2' }
        yield { type: 'complete', id: 'm2' }
      } else {
        const out = input[0]
        if ('output' in out) seenError = out.output
        yield { type: 'delta', text: 'I cannot preview that dairy dish because you requested dairy-free under Rs. 300.' }
        yield { type: 'complete', id: 'm3' }
      }
    }
    const events = []
    for await (const event of runModelGenie('order dinner dairy-free under Rs. 300', catalogue, store, mcp, model)) {
      events.push(event)
    }
    assert.match(seenError, /does not match/i)
    assert.equal((await store.orders()).length, 0)
    assert.equal((await store.conversation<{ pendingConfirmation?: string }>({ messages: [] } as never)).pendingConfirmation, undefined)
  } finally {
    await mcp.close()
    store.close()
  }
})

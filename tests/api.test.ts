import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCatalogueServer } from '../apps/api/src/app.ts'

test('catalogue API returns filtered restaurants and menus', async () => {
  const server = createCatalogueServer(':memory:')
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address() as AddressInfo
  const base = `http://127.0.0.1:${address.port}`
  try {
    const restaurants = await fetch(base + '/api/restaurants?city=Bengaluru&q=chaat%20hub').then((r) => r.json())
    assert.deepEqual(restaurants.map((r: { id: string }) => r.id), ['R001'])
    const menu = await fetch(base + '/api/restaurants/R001/menu').then((r) => r.json())
    assert.equal(menu.length, 25)
    assert.ok(menu.every((d: { restaurant_id: string }) => d.restaurant_id === 'R001'))
    assert.equal((await fetch(base + '/api/restaurants/unknown/menu')).status, 404)
    assert.equal((await fetch(base + '/api/health')).status, 200)
    const search = await fetch(base + '/api/search?city=Pune&veg=true&max_price=300&max_eta=60')
    assert.equal(search.status, 200)
    const matches = await search.json()
    assert.ok(matches.length > 0)
    assert.ok(matches.every((r: { city: string; eta_minutes: number; starting_price: number }) =>
      r.city === 'Pune' && r.eta_minutes <= 60 && r.starting_price <= 300))
    assert.equal((await fetch(base + '/api/search?lat=10')).status, 400)
    const preview = await fetch(base + '/api/demo/preview', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cart: { restaurantId: 'R001', items: [{ dishId: 'D0001', quantity: 2 }] },
        profile: { city: 'Bengaluru', diet: 'veg', allergens: [], budget: 500 },
      }),
    })
    assert.equal(preview.status, 200)
    const summary = await preview.json()
    assert.equal(summary.subtotal, 686)
    assert.equal(summary.total, 720)
    assert.equal(summary.exceedsBudget, true)
    const chat = await fetch(base + '/api/demo/chat', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Show my cart' }),
    })
    assert.equal(chat.status, 200)
    assert.match(chat.headers.get('content-type') ?? '', /text\/event-stream/)
    const events = await chat.text()
    assert.match(events, /"type":"tool"/)
    assert.match(events, /"type":"done"/)
    const state = await fetch(base + '/api/demo/state').then((r) => r.json())
    assert.equal(state.conversation.messages.length, 2)
  } finally {
    server.close()
    await once(server, 'close')
  }
})

test('production web files and API share one server', async () => {
  const root = mkdtempSync(join(tmpdir(), 'twiggy-web-'))
  mkdirSync(join(root, 'assets'))
  writeFileSync(join(root, 'index.html'), '<html>Genie</html>')
  writeFileSync(join(root, 'assets', 'app.js'), 'console.log("Genie")')
  const server = createCatalogueServer(':memory:', { webRoot: root })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  try {
    assert.equal(await (await fetch(base)).text(), '<html>Genie</html>')
    const asset = await fetch(base + '/assets/app.js')
    assert.match(asset.headers.get('content-type') ?? '', /javascript/)
    assert.equal(await asset.text(), 'console.log("Genie")')
    assert.deepEqual(await (await fetch(base + '/api/health')).json(), { status: 'ok' })
  } finally {
    server.close()
    await once(server, 'close')
    rmSync(root, { recursive: true, force: true })
  }
})

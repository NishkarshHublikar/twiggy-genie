import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createCatalogueServer } from '../apps/api/src/app.ts'
import { readCatalogue } from '../apps/api/src/data.ts'
import { DemoStore } from '../apps/api/src/store.ts'

async function startTestServer(dbPath = ':memory:') {
  const server = createCatalogueServer(dbPath)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  return {
    server,
    base: `http://127.0.0.1:${port}`,
    close: async () => {
      server.close()
      await once(server, 'close')
    },
  }
}

test('accounts support signup, login, persistent address and strict per-user isolation', async () => {
  const { base, close } = await startTestServer()
  try {
    // Signup User A (Bengaluru, veg, peanut allergy)
    const signupA = await fetch(base + '/api/auth/signup', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Asha Rao', email: ' Asha@Example.com ', password: 'password123',
        profile: { address: '12 MG Road, Bengaluru', city: 'Bengaluru', diet: 'veg', allergens: ['peanut'], budget: 600 },
      }),
    })
    assert.equal(signupA.status, 201)
    const cookieA = signupA.headers.get('set-cookie')?.split(';')[0] ?? ''
    assert.ok(cookieA.startsWith('twiggy_session='))
    const dataA = await signupA.json() as { user: { id: string; email: string }; token: string; profile: { address: string } }
    assert.equal(dataA.user.email, 'asha@example.com')
    assert.equal(dataA.profile.address, '12 MG Road, Bengaluru')

    // Duplicate email rejected
    const dup = await fetch(base + '/api/auth/signup', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Asha Clone', email: 'asha@example.com', password: 'password123' }),
    })
    assert.equal(dup.status, 409)

    const concurrentSignups = await Promise.all(['Concurrent@Example.com', 'concurrent@example.com'].map((email) =>
      fetch(base + '/api/auth/signup', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Concurrent User', email, password: 'password123' }),
      }),
    ))
    assert.deepEqual(concurrentSignups.map((response) => response.status).sort(), [201, 409])

    // Wrong password rejected
    const badLogin = await fetch(base + '/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'asha@example.com', password: 'wrongpassword' }),
    })
    assert.equal(badLogin.status, 401)

    // Login works and preserves address server-side
    const loginA = await fetch(base + '/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'asha@example.com', password: 'password123' }),
    })
    assert.equal(loginA.status, 200)
    const meA = await fetch(base + '/api/auth/me', { headers: { Cookie: cookieA } }).then((r) => r.json())
    assert.equal(meA.user.email, 'asha@example.com')
    assert.equal(meA.profile.address, '12 MG Road, Bengaluru')

    // Signup User B (Mumbai, nonveg)
    const signupB = await fetch(base + '/api/auth/signup', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Vikram Sen', email: 'vikram@example.com', password: 'password456',
        profile: { address: '7 Bandra West, Mumbai', city: 'Mumbai', diet: 'nonveg', allergens: [], budget: 800 },
      }),
    })
    assert.equal(signupB.status, 201)
    const dataB = await signupB.json() as { token: string }

    // User A adds item and places order
    const addA = await fetch(base + '/api/cart/items', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${dataA.token}` },
      body: JSON.stringify({ dish_id: 'D0001', quantity: 1 }),
    })
    assert.equal(addA.status, 200)

    // User B's cart is completely empty
    const cartB = await fetch(base + '/api/cart', { headers: { Authorization: `Bearer ${dataB.token}` } }).then((r) => r.json())
    assert.equal(cartB.cart.items.length, 0)

    const previewA = await fetch(base + '/api/orders/preview', {
      method: 'POST', headers: { Authorization: `Bearer ${dataA.token}` },
    }).then((r) => r.json()) as { confirmation_id: string }

    // User B cannot use User A's confirmation ID
    const hijack = await fetch(base + '/api/orders', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${dataB.token}` },
      body: JSON.stringify({ confirmation_id: previewA.confirmation_id }),
    })
    assert.equal(hijack.status, 400)

    // User A places order
    const placedA = await fetch(base + '/api/orders', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${dataA.token}` },
      body: JSON.stringify({ confirmation_id: previewA.confirmation_id }),
    })
    assert.equal(placedA.status, 201)
    const { order } = await placedA.json() as { order: { id: string } }

    // User B cannot view or cancel User A's order
    assert.equal((await fetch(base + `/api/orders/${order.id}`, { headers: { Authorization: `Bearer ${dataB.token}` } })).status, 404)
    assert.equal((await fetch(base + `/api/orders/${order.id}/cancel`, { method: 'POST', headers: { Authorization: `Bearer ${dataB.token}` } })).status, 404)

    // User A can track and cancel their own order
    const tracked = await fetch(base + `/api/orders/${order.id}`, { headers: { Authorization: `Bearer ${dataA.token}` } }).then((r) => r.json())
    assert.equal(tracked.status, 'PLACED')

    // Logout revokes session
    await fetch(base + '/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${dataA.token}` } })
    assert.equal((await fetch(base + '/api/auth/me', { headers: { Authorization: `Bearer ${dataA.token}` } })).status, 401)
  } finally { await close() }
})

test('remote Streamable HTTP MCP enforces Bearer eval token contract and isolates sessions', async () => {
  const prevSecret = process.env.EVAL_TOKEN_SECRET
  process.env.EVAL_TOKEN_SECRET = 'test-eval-secret-xyz'
  const { base, close } = await startTestServer()
  try {
    // Missing auth on /mcp -> 401 with WWW-Authenticate
    const unauthMcp = await fetch(base + '/mcp', { method: 'POST' })
    assert.equal(unauthMcp.status, 401)
    assert.match(unauthMcp.headers.get('www-authenticate') ?? '', /Bearer/)

    // Unauthenticated eval token mint -> 401
    const unauthMint = await fetch(base + '/api/eval/token', { method: 'POST' })
    assert.equal(unauthMint.status, 401)

    // Mint two isolated eval tokens using X-Eval-Secret
    const mint = async (label: string, city: string, diet: string) => {
      const res = await fetch(base + '/api/eval/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Eval-Secret': 'test-eval-secret-xyz' },
        body: JSON.stringify({ label, profile: { city, diet, allergens: [], budget: 1000 } }),
      })
      assert.equal(res.status, 201)
      return await res.json() as { token: string; mcp_url: string }
    }
    const token1 = await mint('eval-1', 'Bengaluru', 'veg')
    const token2 = await mint('eval-2', 'Bengaluru', 'nonveg')
    assert.ok(token1.token.startsWith('twg_eval_'))
    assert.ok(token1.mcp_url.endsWith('/mcp'))

    const connectRemote = async (token: string) => {
      const client = new Client({ name: 'remote-eval-test', version: '1.0.0' })
      const transport = new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      })
      await client.connect(transport)
      return client
    }

    const client1 = await connectRemote(token1.token)
    const client2 = await connectRemote(token2.token)
    try {
      const list = await client1.listTools()
      assert.equal(list.tools.length, 8)

      // Exact dataset IDs: get_menu R001 and add_to_cart D0001
      const menu = await client1.callTool({ name: 'get_menu', arguments: { restaurant_id: 'R001' } })
      assert.ok(!menu.isError)
      const menuData = menu.structuredContent as { restaurant_id: string; is_open: boolean; dishes: { id: string }[] }
      assert.equal(menuData.restaurant_id, 'R001')
      assert.equal(menuData.is_open, true)
      assert.ok(menuData.dishes.length > 0)

      const added = await client1.callTool({ name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 1 } })
      assert.ok(!added.isError)

      // Client 2 must see an empty cart (strict isolation)
      const cart2 = await client2.callTool({ name: 'view_cart', arguments: {} })
      assert.equal((cart2.structuredContent as { cart: { items: unknown[] } }).cart.items.length, 0)

      // Client 1 previews, places, tracks, and cancels order via remote MCP
      const preview = await client1.callTool({ name: 'preview_order', arguments: {} })
      assert.ok(!preview.isError)
      const { confirmation_id } = preview.structuredContent as { confirmation_id: string }

      const placed = await client1.callTool({ name: 'place_order', arguments: { confirmation_id } })
      assert.ok(!placed.isError)
      const { order } = placed.structuredContent as { order: { id: string } }

      const tracked = await client1.callTool({ name: 'track_order', arguments: { order_id: order.id } })
      assert.equal((tracked.structuredContent as { status: string }).status, 'PLACED')

      // Client 2 cannot track Client 1's order
      const foreignTrack = await client2.callTool({ name: 'track_order', arguments: { order_id: order.id } })
      assert.equal(foreignTrack.isError, true)

      const cancelled = await client1.callTool({ name: 'cancel_order', arguments: { order_id: order.id } })
      assert.equal((cancelled.structuredContent as { status: string }).status, 'CANCELLED')
    } finally {
      await client1.close()
      await client2.close()
    }

    // Revoking eval token blocks further MCP calls
    const revoke = await fetch(base + '/api/eval/token', {
      method: 'DELETE', headers: { Authorization: `Bearer ${token1.token}` },
    })
    assert.equal(revoke.status, 200)
    const afterRevoke = await fetch(base + '/mcp', {
      method: 'POST', headers: { Authorization: `Bearer ${token1.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    assert.equal(afterRevoke.status, 401)
  } finally {
    if (prevSecret === undefined) delete process.env.EVAL_TOKEN_SECRET
    else process.env.EVAL_TOKEN_SECRET = prevSecret
    await close()
  }
})

test('legacy single-workspace SQLite database migrates cleanly to demo user', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'twiggy-migrate-'))
  const path = join(dir, 'legacy.sqlite')
  const legacy = new DatabaseSync(path)
  legacy.exec(`
    CREATE TABLE demo_state (id INTEGER PRIMARY KEY, cart TEXT NOT NULL, profile TEXT NOT NULL, version INTEGER NOT NULL);
    CREATE TABLE confirmations (id TEXT PRIMARY KEY, cart_version INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER);
    CREATE TABLE orders (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL);
    CREATE TABLE conversation (id INTEGER PRIMARY KEY, state TEXT NOT NULL);
  `)
  legacy.prepare('INSERT INTO demo_state VALUES (1, ?, ?, 3)').run(
    JSON.stringify({ restaurantId: 'R001', items: [{ dishId: 'D0001', quantity: 2 }] }),
    JSON.stringify({ address: '', city: 'Bengaluru', diet: 'veg', allergens: ['peanut'], budget: 750 }),
  )
  legacy.close()
  const store = new DemoStore(readCatalogue(), path)
  try {
    const state = await store.state()
    assert.equal(state.version, 3)
    assert.equal(state.cart.items[0].dishId, 'D0001')
    assert.equal(state.cart.items[0].quantity, 2)
    assert.equal(state.profile.budget, 750)
  } finally {
    store.close()
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readCatalogue } from '../apps/api/src/data.ts'
import { DemoStore } from '../apps/api/src/store.ts'

test('demo orders and cart survive reopening the database', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'twiggy-test-'))
  const path = join(dir, 'demo.sqlite')
  const catalogue = readCatalogue()
  let store = new DemoStore(catalogue, path)
  try {
    await store.setQuantity('D0001', 1)
    const confirmation = await store.preview()
    const order = await store.place(confirmation.confirmation_id, false)
    store.close()
    store = new DemoStore(catalogue, path)
    assert.equal((await store.orders())[0].id, order.id)
    assert.equal((await store.state()).cart.items.length, 0)
    await store.setQuantity('D0001', 2)
    store.close()
    store = new DemoStore(catalogue, path)
    assert.equal((await store.state()).cart.items[0].quantity, 2)
  } finally {
    store.close()
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})

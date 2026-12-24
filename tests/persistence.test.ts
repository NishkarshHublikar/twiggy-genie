import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readCatalogue } from '../apps/api/src/data.ts'
import { DemoStore } from '../apps/api/src/store.ts'

test('demo orders and cart survive reopening the database', () => {
  const dir = mkdtempSync(join(tmpdir(), 'twiggy-test-'))
  const path = join(dir, 'demo.sqlite')
  const catalogue = readCatalogue()
  let store = new DemoStore(catalogue, path)
  try {
    store.setQuantity('D0001', 1)
    const confirmation = store.preview()
    const order = store.place(confirmation.confirmation_id, false)
    store.close()
    store = new DemoStore(catalogue, path)
    assert.equal(store.orders()[0].id, order.id)
    assert.equal(store.state().cart.items.length, 0)
    store.setQuantity('D0001', 2)
    store.close()
    store = new DemoStore(catalogue, path)
    assert.equal(store.state().cart.items[0].quantity, 2)
  } finally {
    store.close()
    unlinkSync(path)
    rmdirSync(dir)
  }
})

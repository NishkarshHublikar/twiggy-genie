import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { emptyCart, previewCart, setCartQuantity, cancelDemoOrder, demoOrderStatus, type Cart, type DemoOrder } from '../../../packages/shared/src/cart.ts'
import { defaultProfile, profileErrors } from '../../../packages/shared/src/profile.ts'
import type { Catalogue, FoodProfile } from '../../../packages/shared/src/types.ts'

export class DemoStore {
  private db: DatabaseSync
  private catalogue: Catalogue

  constructor(catalogue: Catalogue, path = process.env.TWIGGY_DEMO_DB ?? resolve('.local/twiggy.sqlite')) {
    this.catalogue = catalogue
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path)
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS demo_state (
        id INTEGER PRIMARY KEY, cart TEXT NOT NULL, profile TEXT NOT NULL, version INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS confirmations (
        id TEXT PRIMARY KEY, cart_version INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY, snapshot TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS conversation (
        id INTEGER PRIMARY KEY, state TEXT NOT NULL
      );
    `)
    this.db.prepare('INSERT OR IGNORE INTO demo_state VALUES (1, ?, ?, 0)')
      .run(JSON.stringify(emptyCart()), JSON.stringify(defaultProfile()))
  }

  close() { this.db.close() }

  state() {
    const row = this.db.prepare('SELECT cart, profile, version FROM demo_state WHERE id = 1').get()!
    return { cart: JSON.parse(String(row.cart)) as Cart, profile: JSON.parse(String(row.profile)) as FoodProfile, version: Number(row.version) }
  }

  updateProfile(profile: FoodProfile) {
    const clean = { ...profile, address: '' }
    if (profileErrors({ ...clean, address: 'Demo' }).length) throw new Error('Invalid food preferences.')
    this.db.prepare('UPDATE demo_state SET profile = ?, version = version + 1 WHERE id = 1').run(JSON.stringify(clean))
    return clean
  }

  setQuantity(dishId: string, quantity: number) {
    const state = this.state()
    const cart = setCartQuantity(state.cart, dishId, quantity, this.catalogue, state.profile)
    this.db.prepare('UPDATE demo_state SET cart = ?, version = version + 1 WHERE id = 1').run(JSON.stringify(cart))
    return cart
  }

  clearCart() {
    const cart = emptyCart()
    this.db.prepare('UPDATE demo_state SET cart = ?, version = version + 1 WHERE id = 1').run(JSON.stringify(cart))
    return cart
  }

  preview(now = Date.now()) {
    const state = this.state()
    const preview = previewCart(state.cart, this.catalogue, state.profile)
    if (preview.deliveryCityMismatch) throw new Error('Update your delivery city to match the restaurant before reviewing this order.')
    const confirmationId = randomUUID()
    const expiresAt = now + 5 * 60_000
    this.db.prepare('INSERT INTO confirmations VALUES (?, ?, ?, NULL)').run(confirmationId, state.version, expiresAt)
    return { confirmation_id: confirmationId, expires_at: expiresAt, preview }
  }

  place(confirmationId: string, extraConfirmed: boolean, now = Date.now()): DemoOrder {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const confirmation = this.db.prepare('SELECT * FROM confirmations WHERE id = ?').get(confirmationId)
      const state = this.state()
      if (!confirmation || confirmation.used_at !== null || Number(confirmation.expires_at) <= now ||
        Number(confirmation.cart_version) !== state.version) throw new Error('Review the current cart again before placing the order.')
      const preview = previewCart(state.cart, this.catalogue, state.profile)
      if (preview.deliveryCityMismatch) throw new Error('Update your delivery city to match the restaurant before placing this order.')
      if (preview.needsExtraConfirmation && !extraConfirmed) throw new Error('Confirm the total above ₹2,000 first.')
      const order = { ...preview, id: randomUUID(), placedAt: now }
      this.db.prepare('INSERT INTO orders VALUES (?, ?)').run(order.id, JSON.stringify(order))
      this.db.prepare('UPDATE confirmations SET used_at = ? WHERE id = ?').run(now, confirmationId)
      this.clearCart()
      this.db.exec('COMMIT')
      return order
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  orders(): DemoOrder[] {
    return this.db.prepare('SELECT snapshot FROM orders ORDER BY rowid DESC').all()
      .map((row) => JSON.parse(String(row.snapshot)) as DemoOrder)
  }

  track(id: string, now = Date.now()) {
    const order = this.orders().find((item) => item.id === id)
    if (!order) throw new Error('Order not found.')
    return { order, status: demoOrderStatus(order, now) }
  }

  cancel(id: string, now = Date.now()) {
    const { order } = this.track(id, now)
    const cancelled = cancelDemoOrder(order, now)
    this.db.prepare('UPDATE orders SET snapshot = ? WHERE id = ?').run(JSON.stringify(cancelled), id)
    return { order: cancelled, status: 'CANCELLED' as const }
  }

  conversation<T>(fallback: T): T {
    const row = this.db.prepare('SELECT state FROM conversation WHERE id = 1').get()
    return row ? JSON.parse(String(row.state)) as T : fallback
  }

  saveConversation(state: unknown) {
    this.db.prepare('INSERT OR REPLACE INTO conversation VALUES (1, ?)').run(JSON.stringify(state))
  }
}

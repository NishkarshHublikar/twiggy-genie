import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { emptyCart, previewCart, setCartQuantity, cancelDemoOrder, demoOrderStatus, type Cart, type DemoOrder } from '../../../packages/shared/src/cart.ts'
import { defaultProfile, profileErrors } from '../../../packages/shared/src/profile.ts'
import type { Catalogue, FoodProfile } from '../../../packages/shared/src/types.ts'
import { createOpaqueToken, EVAL_TOKEN_TTL_MS, hashToken, SESSION_TTL_MS } from './auth.ts'

export const DEMO_USER_ID = 'demo'

export interface PublicUser {
  id: string
  email: string
  name: string
  isEval: boolean
  createdAt: number
}

export interface CommerceStore {
  state(): { cart: Cart; profile: FoodProfile; version: number }
  updateProfile(profile: FoodProfile): FoodProfile
  setQuantity(dishId: string, quantity: number): Cart
  clearCart(): Cart
  preview(now?: number): { confirmation_id: string; expires_at: number; preview: ReturnType<typeof previewCart> }
  place(confirmationId: string, extraConfirmed: boolean, now?: number): DemoOrder
  orders(): DemoOrder[]
  track(id: string, now?: number): { order: DemoOrder; status: ReturnType<typeof demoOrderStatus> }
  cancel(id: string, now?: number): { order: DemoOrder; status: 'CANCELLED' }
  conversation<T>(fallback: T): T
  saveConversation(state: unknown): void
}

export class DemoStore implements CommerceStore {
  private db: DatabaseSync
  private catalogue: Catalogue

  constructor(catalogue: Catalogue, path = process.env.TWIGGY_DEMO_DB ?? resolve('.local/twiggy.sqlite')) {
    this.catalogue = catalogue
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.db = new DatabaseSync(path)
    if (path !== ':memory:') this.db.exec('PRAGMA journal_mode = WAL;')
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        is_eval INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS eval_tokens (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        label TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        revoked_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS user_state (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        cart TEXT NOT NULL,
        profile TEXT NOT NULL,
        version INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS user_confirmations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        cart_version INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        used_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS user_orders (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        snapshot TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS user_conversations (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        state TEXT NOT NULL
      );
    `)
    this.db.prepare('INSERT OR IGNORE INTO users (id, email, name, password_hash, is_eval, created_at) VALUES (?, ?, ?, ?, 0, ?)')
      .run(DEMO_USER_ID, 'demo@twiggy.local', 'Demo Workspace', 'disabled', Date.now())
    this.migrateLegacyDemo()
    this.ensureUserState(DEMO_USER_ID)
  }

  private migrateLegacyDemo() {
    const hasLegacy = this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'demo_state'").get()
    if (!hasLegacy) return
    const existing = this.db.prepare('SELECT user_id FROM user_state WHERE user_id = ?').get(DEMO_USER_ID)
    if (existing) return
    const legacyState = this.db.prepare('SELECT cart, profile, version FROM demo_state WHERE id = 1').get()
    if (legacyState) {
      this.db.prepare('INSERT OR IGNORE INTO user_state (user_id, cart, profile, version) VALUES (?, ?, ?, ?)')
        .run(DEMO_USER_ID, String(legacyState.cart), String(legacyState.profile), Number(legacyState.version))
    }
    const hasConfirmations = this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'confirmations'").get()
    if (hasConfirmations) {
      const rows = this.db.prepare('SELECT id, cart_version, expires_at, used_at FROM confirmations').all()
      const insert = this.db.prepare('INSERT OR IGNORE INTO user_confirmations (id, user_id, cart_version, expires_at, used_at) VALUES (?, ?, ?, ?, ?)')
      for (const row of rows) {
        insert.run(String(row.id), DEMO_USER_ID, Number(row.cart_version), Number(row.expires_at), row.used_at === null ? null : Number(row.used_at))
      }
    }
    const hasOrders = this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'orders'").get()
    if (hasOrders) {
      const rows = this.db.prepare('SELECT id, snapshot FROM orders').all()
      const insert = this.db.prepare('INSERT OR IGNORE INTO user_orders (id, user_id, snapshot) VALUES (?, ?, ?)')
      for (const row of rows) insert.run(String(row.id), DEMO_USER_ID, String(row.snapshot))
    }
    const hasConversation = this.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'conversation'").get()
    if (hasConversation) {
      const row = this.db.prepare('SELECT state FROM conversation WHERE id = 1').get()
      if (row) {
        this.db.prepare('INSERT OR IGNORE INTO user_conversations (user_id, state) VALUES (?, ?)')
          .run(DEMO_USER_ID, String(row.state))
      }
    }
  }

  private ensureUserState(userId: string, initialProfile?: Partial<FoodProfile>) {
    const profile: FoodProfile = { ...defaultProfile(), ...(initialProfile ?? {}) }
    if (profileErrors({ ...profile, address: profile.address.trim() || 'Demo' }).length) {
      throw new Error('Invalid food preferences.')
    }
    this.db.prepare('INSERT OR IGNORE INTO user_state (user_id, cart, profile, version) VALUES (?, ?, ?, 0)')
      .run(userId, JSON.stringify(emptyCart()), JSON.stringify(profile))
  }

  close() { this.db.close() }

  private toPublicUser(row: Record<string, unknown>): PublicUser {
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      isEval: Boolean(row.is_eval),
      createdAt: Number(row.created_at),
    }
  }

  createUser(input: { email: string; name: string; passwordHash: string; isEval?: boolean; profile?: Partial<FoodProfile> }, now = Date.now()): PublicUser {
    const id = randomUUID()
    try {
      this.db.prepare('INSERT INTO users (id, email, name, password_hash, is_eval, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, input.email, input.name, input.passwordHash, input.isEval ? 1 : 0, now)
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      if (message.includes('UNIQUE')) throw new Error('An account with this email already exists.')
      throw error
    }
    this.ensureUserState(id, input.profile)
    return { id, email: input.email, name: input.name, isEval: Boolean(input.isEval), createdAt: now }
  }

  findUserByEmail(email: string): (PublicUser & { passwordHash: string }) | null {
    const row = this.db.prepare('SELECT id, email, name, password_hash, is_eval, created_at FROM users WHERE email = ?').get(email)
    if (!row) return null
    return { ...this.toPublicUser(row), passwordHash: String(row.password_hash) }
  }

  getUser(userId: string): PublicUser | null {
    const row = this.db.prepare('SELECT id, email, name, is_eval, created_at FROM users WHERE id = ?').get(userId)
    return row ? this.toPublicUser(row) : null
  }

  createSession(userId: string, ttlMs = SESSION_TTL_MS, now = Date.now()) {
    const token = createOpaqueToken('twg_s_')
    const expiresAt = now + ttlMs
    this.db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .run(hashToken(token), userId, expiresAt, now)
    return { token, expiresAt }
  }

  verifySession(token: string, now = Date.now()): PublicUser | null {
    const row = this.db.prepare(`
      SELECT u.id, u.email, u.name, u.is_eval, u.created_at, s.expires_at
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `).get(hashToken(token))
    if (!row || Number(row.expires_at) <= now) return null
    return this.toPublicUser(row)
  }

  revokeSession(token: string) {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
  }

  createEvalToken(userId: string, label = 'evaluation', ttlMs = EVAL_TOKEN_TTL_MS, now = Date.now()) {
    const token = createOpaqueToken('twg_eval_')
    const expiresAt = now + ttlMs
    this.db.prepare('INSERT INTO eval_tokens (token_hash, user_id, label, expires_at, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)')
      .run(hashToken(token), userId, label.slice(0, 64), expiresAt, now)
    return { token, expiresAt, label: label.slice(0, 64) }
  }

  verifyEvalToken(token: string, now = Date.now()): { user: PublicUser; label: string; expiresAt: number } | null {
    const row = this.db.prepare(`
      SELECT u.id, u.email, u.name, u.is_eval, u.created_at, t.label, t.expires_at, t.revoked_at
      FROM eval_tokens t JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = ?
    `).get(hashToken(token))
    if (!row || row.revoked_at !== null || Number(row.expires_at) <= now) return null
    return { user: this.toPublicUser(row), label: String(row.label), expiresAt: Number(row.expires_at) }
  }

  revokeEvalToken(token: string, now = Date.now()): boolean {
    const result = this.db.prepare('UPDATE eval_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
      .run(now, hashToken(token))
    return Number(result.changes) > 0
  }

  resolveAuthToken(token: string, now = Date.now()): { user: PublicUser; kind: 'session' | 'eval'; expiresAt?: number } | null {
    if (token.startsWith('twg_eval_')) {
      const evalAuth = this.verifyEvalToken(token, now)
      return evalAuth ? { user: evalAuth.user, kind: 'eval', expiresAt: evalAuth.expiresAt } : null
    }
    const user = this.verifySession(token, now)
    return user ? { user, kind: 'session' } : null
  }

  forUser(userId: string): CommerceStore {
    this.ensureUserState(userId)
    return {
      state: () => this.state(userId),
      updateProfile: (profile) => this.updateProfile(profile, userId),
      setQuantity: (dishId, quantity) => this.setQuantity(dishId, quantity, userId),
      clearCart: () => this.clearCart(userId),
      preview: (now) => this.preview(now, userId),
      place: (confirmationId, extraConfirmed, now) => this.place(confirmationId, extraConfirmed, now, userId),
      orders: () => this.orders(userId),
      track: (id, now) => this.track(id, now, userId),
      cancel: (id, now) => this.cancel(id, now, userId),
      conversation: (fallback) => this.conversation(fallback, userId),
      saveConversation: (state) => this.saveConversation(state, userId),
    }
  }

  state(userId = DEMO_USER_ID) {
    this.ensureUserState(userId)
    const row = this.db.prepare('SELECT cart, profile, version FROM user_state WHERE user_id = ?').get(userId)!
    return { cart: JSON.parse(String(row.cart)) as Cart, profile: JSON.parse(String(row.profile)) as FoodProfile, version: Number(row.version) }
  }

  updateProfile(profile: FoodProfile, userId = DEMO_USER_ID) {
    const clean: FoodProfile = userId === DEMO_USER_ID
      ? { ...profile, address: '' }
      : { ...profile, address: (profile.address ?? '').trim().slice(0, 240) }
    if (profileErrors({ ...clean, address: clean.address || 'Demo' }).length) throw new Error('Invalid food preferences.')
    this.ensureUserState(userId)
    this.db.prepare('UPDATE user_state SET profile = ?, version = version + 1 WHERE user_id = ?')
      .run(JSON.stringify(clean), userId)
    return clean
  }

  setQuantity(dishId: string, quantity: number, userId = DEMO_USER_ID) {
    const state = this.state(userId)
    const cart = setCartQuantity(state.cart, dishId, quantity, this.catalogue, state.profile)
    this.db.prepare('UPDATE user_state SET cart = ?, version = version + 1 WHERE user_id = ?')
      .run(JSON.stringify(cart), userId)
    return cart
  }

  clearCart(userId = DEMO_USER_ID) {
    const cart = emptyCart()
    this.ensureUserState(userId)
    this.db.prepare('UPDATE user_state SET cart = ?, version = version + 1 WHERE user_id = ?')
      .run(JSON.stringify(cart), userId)
    return cart
  }

  preview(now = Date.now(), userId = DEMO_USER_ID) {
    const state = this.state(userId)
    const preview = previewCart(state.cart, this.catalogue, state.profile)
    if (preview.deliveryCityMismatch) throw new Error('Update your delivery city to match the restaurant before reviewing this order.')
    const confirmationId = randomUUID()
    const expiresAt = now + 5 * 60_000
    this.db.prepare('INSERT INTO user_confirmations (id, user_id, cart_version, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)')
      .run(confirmationId, userId, state.version, expiresAt)
    return { confirmation_id: confirmationId, expires_at: expiresAt, preview }
  }

  place(confirmationId: string, extraConfirmed: boolean, now = Date.now(), userId = DEMO_USER_ID): DemoOrder {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const confirmation = this.db.prepare('SELECT * FROM user_confirmations WHERE id = ? AND user_id = ?').get(confirmationId, userId)
      const state = this.state(userId)
      if (!confirmation || confirmation.used_at !== null || Number(confirmation.expires_at) <= now ||
        Number(confirmation.cart_version) !== state.version) throw new Error('Review the current cart again before placing the order.')
      const preview = previewCart(state.cart, this.catalogue, state.profile)
      if (preview.deliveryCityMismatch) throw new Error('Update your delivery city to match the restaurant before placing this order.')
      if (preview.needsExtraConfirmation && !extraConfirmed) throw new Error('Confirm the total above ₹2,000 first.')
      const order = { ...preview, id: randomUUID(), placedAt: now }
      this.db.prepare('INSERT INTO user_orders (id, user_id, snapshot) VALUES (?, ?, ?)').run(order.id, userId, JSON.stringify(order))
      this.db.prepare('UPDATE user_confirmations SET used_at = ? WHERE id = ? AND user_id = ?').run(now, confirmationId, userId)
      this.clearCart(userId)
      this.db.exec('COMMIT')
      return order
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  orders(userId = DEMO_USER_ID): DemoOrder[] {
    return this.db.prepare('SELECT snapshot FROM user_orders WHERE user_id = ? ORDER BY rowid DESC').all(userId)
      .map((row) => JSON.parse(String(row.snapshot)) as DemoOrder)
  }

  track(id: string, now = Date.now(), userId = DEMO_USER_ID) {
    const order = this.orders(userId).find((item) => item.id === id)
    if (!order) throw new Error('Order not found.')
    return { order, status: demoOrderStatus(order, now) }
  }

  cancel(id: string, now = Date.now(), userId = DEMO_USER_ID) {
    const { order } = this.track(id, now, userId)
    const cancelled = cancelDemoOrder(order, now)
    this.db.prepare('UPDATE user_orders SET snapshot = ? WHERE id = ? AND user_id = ?')
      .run(JSON.stringify(cancelled), id, userId)
    return { order: cancelled, status: 'CANCELLED' as const }
  }

  conversation<T>(fallback: T, userId = DEMO_USER_ID): T {
    this.ensureUserState(userId)
    const row = this.db.prepare('SELECT state FROM user_conversations WHERE user_id = ?').get(userId)
    return row ? JSON.parse(String(row.state)) as T : fallback
  }

  saveConversation(state: unknown, userId = DEMO_USER_ID) {
    this.ensureUserState(userId)
    this.db.prepare('INSERT OR REPLACE INTO user_conversations (user_id, state) VALUES (?, ?)')
      .run(userId, JSON.stringify(state))
  }
}

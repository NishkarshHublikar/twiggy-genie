import { createClient, type Client, type InValue } from '@libsql/client'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { emptyCart, previewCart, setCartQuantity, cancelDemoOrder, demoOrderStatus, type Cart, type DemoOrder } from '../../../packages/shared/src/cart.ts'
import { defaultProfile, profileErrors } from '../../../packages/shared/src/profile.ts'
import type { Catalogue, FoodProfile } from '../../../packages/shared/src/types.ts'
import { createOpaqueToken, EVAL_TOKEN_TTL_MS, hashToken, SESSION_TTL_MS, validateEmail } from './auth.ts'

export const DEMO_USER_ID = 'demo'

export type StorageMode = 'turso' | 'sqlite-file' | 'memory'

export interface PublicUser {
  id: string
  email: string
  name: string
  isEval: boolean
  createdAt: number
}

export interface CommerceStore {
  state(): Promise<{ cart: Cart; profile: FoodProfile; version: number }>
  updateProfile(profile: FoodProfile): Promise<FoodProfile>
  setQuantity(dishId: string, quantity: number): Promise<Cart>
  clearCart(): Promise<Cart>
  preview(now?: number): Promise<{ confirmation_id: string; expires_at: number; preview: ReturnType<typeof previewCart> }>
  place(confirmationId: string, extraConfirmed: boolean, now?: number): Promise<DemoOrder>
  orders(): Promise<DemoOrder[]>
  track(id: string, now?: number): Promise<{ order: DemoOrder; status: ReturnType<typeof demoOrderStatus> }>
  cancel(id: string, now?: number): Promise<{ order: DemoOrder; status: 'CANCELLED' }>
  conversation<T>(fallback: T): Promise<T>
  saveConversation(state: unknown): Promise<void>
}

function resolveDbConfig(explicitPath?: string): { url: string; authToken?: string; mode: StorageMode } {
  const target = explicitPath ?? process.env.TURSO_DATABASE_URL ?? process.env.TWIGGY_DEMO_DB ?? resolve('.local/twiggy.sqlite')
  if (target === ':memory:') return { url: ':memory:', mode: 'memory' }
  if (/^(libsql|https?|wss?):\/\//i.test(target)) {
    const authToken = process.env.TURSO_AUTH_TOKEN || undefined
    return { url: target, authToken, mode: 'turso' }
  }
  const filePath = target.startsWith('file:') ? target : pathToFileURL(resolve(target)).href
  if (!target.startsWith('file:')) mkdirSync(dirname(resolve(target)), { recursive: true })
  return { url: filePath, mode: 'sqlite-file' }
}

type SqlRow = Record<string, unknown>

export class DemoStore implements CommerceStore {
  private client: Client
  private catalogue: Catalogue
  private initPromise: Promise<void> | null = null
  readonly storageMode: StorageMode

  constructor(catalogue: Catalogue, path?: string) {
    this.catalogue = catalogue
    const config = resolveDbConfig(path)
    this.storageMode = config.mode
    this.client = createClient({
      url: config.url,
      ...(config.authToken ? { authToken: config.authToken } : {}),
    })
  }

  init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.initializeSchema().catch((error) => {
        this.initPromise = null
        throw error
      })
    }
    return this.initPromise
  }

  private async ready() {
    await this.init()
  }

  private async initializeSchema() {
    if (this.storageMode === 'sqlite-file') {
      await this.client.execute('PRAGMA journal_mode = WAL;')
      await this.client.execute('PRAGMA busy_timeout = 5000;')
    }
    await this.client.execute('PRAGMA foreign_keys = ON;')
    await this.client.executeMultiple(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        is_eval INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS users_email_nocase_unique ON users (email COLLATE NOCASE);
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
    await this.client.execute({
      sql: 'INSERT OR IGNORE INTO users (id, email, name, password_hash, is_eval, created_at) VALUES (?, ?, ?, ?, 0, ?)',
      args: [DEMO_USER_ID, 'demo@twiggy.local', 'Demo Workspace', 'disabled', Date.now()],
    })
    if (this.storageMode !== 'turso') {
      await this.migrateLegacyDemo()
    }
    await this.ensureUserStateRaw(DEMO_USER_ID)
  }

  private async queryOne(sql: string, args: InValue[] = []): Promise<SqlRow | null> {
    const result = await this.client.execute({ sql, args })
    return result.rows.length ? result.rows[0] as unknown as SqlRow : null
  }

  private async queryAll(sql: string, args: InValue[] = []): Promise<SqlRow[]> {
    const result = await this.client.execute({ sql, args })
    return result.rows as unknown as SqlRow[]
  }

  private async migrateLegacyDemo() {
    const hasLegacy = await this.queryOne("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'demo_state'")
    if (!hasLegacy) return
    const existing = await this.queryOne('SELECT user_id FROM user_state WHERE user_id = ?', [DEMO_USER_ID])
    if (existing) return
    const legacyState = await this.queryOne('SELECT cart, profile, version FROM demo_state WHERE id = 1')
    if (legacyState) {
      await this.client.execute({
        sql: 'INSERT OR IGNORE INTO user_state (user_id, cart, profile, version) VALUES (?, ?, ?, ?)',
        args: [DEMO_USER_ID, String(legacyState.cart), String(legacyState.profile), Number(legacyState.version)],
      })
    }
    const hasConfirmations = await this.queryOne("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'confirmations'")
    if (hasConfirmations) {
      const rows = await this.queryAll('SELECT id, cart_version, expires_at, used_at FROM confirmations')
      for (const row of rows) {
        await this.client.execute({
          sql: 'INSERT OR IGNORE INTO user_confirmations (id, user_id, cart_version, expires_at, used_at) VALUES (?, ?, ?, ?, ?)',
          args: [String(row.id), DEMO_USER_ID, Number(row.cart_version), Number(row.expires_at), row.used_at === null ? null : Number(row.used_at)],
        })
      }
    }
    const hasOrders = await this.queryOne("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'orders'")
    if (hasOrders) {
      const rows = await this.queryAll('SELECT id, snapshot FROM orders')
      for (const row of rows) {
        await this.client.execute({
          sql: 'INSERT OR IGNORE INTO user_orders (id, user_id, snapshot) VALUES (?, ?, ?)',
          args: [String(row.id), DEMO_USER_ID, String(row.snapshot)],
        })
      }
    }
    const hasConversation = await this.queryOne("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'conversation'")
    if (hasConversation) {
      const row = await this.queryOne('SELECT state FROM conversation WHERE id = 1')
      if (row) {
        await this.client.execute({
          sql: 'INSERT OR IGNORE INTO user_conversations (user_id, state) VALUES (?, ?)',
          args: [DEMO_USER_ID, String(row.state)],
        })
      }
    }
  }

  private async ensureUserStateRaw(userId: string, initialProfile?: Partial<FoodProfile>) {
    const profile: FoodProfile = { ...defaultProfile(), ...(initialProfile ?? {}) }
    if (profileErrors({ ...profile, address: profile.address.trim() || 'Demo' }).length) {
      throw new Error('Invalid food preferences.')
    }
    await this.client.execute({
      sql: 'INSERT OR IGNORE INTO user_state (user_id, cart, profile, version) VALUES (?, ?, ?, 0)',
      args: [userId, JSON.stringify(emptyCart()), JSON.stringify(profile)],
    })
  }

  close() { this.client.close() }

  private toPublicUser(row: SqlRow): PublicUser {
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      isEval: Boolean(row.is_eval),
      createdAt: Number(row.created_at),
    }
  }

  async createUser(input: { email: string; name: string; passwordHash: string; isEval?: boolean; profile?: Partial<FoodProfile> }, now = Date.now()): Promise<PublicUser> {
    await this.ready()
    const email = validateEmail(input.email)
    const profile: FoodProfile = { ...defaultProfile(), ...(input.profile ?? {}) }
    if (profileErrors({ ...profile, address: profile.address.trim() || 'Demo' }).length) {
      throw new Error('Invalid food preferences.')
    }
    const id = randomUUID()
    const tx = await this.client.transaction('write')
    try {
      await tx.execute({
        sql: 'INSERT INTO users (id, email, name, password_hash, is_eval, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        args: [id, email, input.name, input.passwordHash, input.isEval ? 1 : 0, now],
      })
      await tx.execute({
        sql: 'INSERT INTO user_state (user_id, cart, profile, version) VALUES (?, ?, ?, 0)',
        args: [id, JSON.stringify(emptyCart()), JSON.stringify(profile)],
      })
      await tx.commit()
    } catch (error) {
      await tx.rollback()
      const message = error instanceof Error ? error.message : ''
      if (/unique constraint failed: (?:users\.email|index ['"]?users_email_nocase_unique)/i.test(message)) {
        throw new Error('An account with this email already exists.')
      }
      throw error
    }
    return { id, email, name: input.name, isEval: Boolean(input.isEval), createdAt: now }
  }

  async findUserByEmail(email: string): Promise<(PublicUser & { passwordHash: string }) | null> {
    await this.ready()
    const normalizedEmail = validateEmail(email)
    const row = await this.queryOne('SELECT id, email, name, password_hash, is_eval, created_at FROM users WHERE email = ?', [normalizedEmail])
    if (!row) return null
    return { ...this.toPublicUser(row), passwordHash: String(row.password_hash) }
  }

  async getUser(userId: string): Promise<PublicUser | null> {
    await this.ready()
    const row = await this.queryOne('SELECT id, email, name, is_eval, created_at FROM users WHERE id = ?', [userId])
    return row ? this.toPublicUser(row) : null
  }

  async createSession(userId: string, ttlMs = SESSION_TTL_MS, now = Date.now()) {
    await this.ready()
    const token = createOpaqueToken('twg_s_')
    const expiresAt = now + ttlMs
    await this.client.execute({
      sql: 'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)',
      args: [hashToken(token), userId, expiresAt, now],
    })
    return { token, expiresAt }
  }

  async verifySession(token: string, now = Date.now()): Promise<PublicUser | null> {
    await this.ready()
    const row = await this.queryOne(`
      SELECT u.id, u.email, u.name, u.is_eval, u.created_at, s.expires_at
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `, [hashToken(token)])
    if (!row || Number(row.expires_at) <= now) return null
    return this.toPublicUser(row)
  }

  async revokeSession(token: string) {
    await this.ready()
    await this.client.execute({ sql: 'DELETE FROM sessions WHERE token_hash = ?', args: [hashToken(token)] })
  }

  async createEvalToken(userId: string, label = 'evaluation', ttlMs = EVAL_TOKEN_TTL_MS, now = Date.now()) {
    await this.ready()
    const token = createOpaqueToken('twg_eval_')
    const expiresAt = now + ttlMs
    const cleanLabel = label.slice(0, 64)
    await this.client.execute({
      sql: 'INSERT INTO eval_tokens (token_hash, user_id, label, expires_at, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)',
      args: [hashToken(token), userId, cleanLabel, expiresAt, now],
    })
    return { token, expiresAt, label: cleanLabel }
  }

  async verifyEvalToken(token: string, now = Date.now()): Promise<{ user: PublicUser; label: string; expiresAt: number } | null> {
    await this.ready()
    const row = await this.queryOne(`
      SELECT u.id, u.email, u.name, u.is_eval, u.created_at, t.label, t.expires_at, t.revoked_at
      FROM eval_tokens t JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = ?
    `, [hashToken(token)])
    if (!row || row.revoked_at !== null || Number(row.expires_at) <= now) return null
    return { user: this.toPublicUser(row), label: String(row.label), expiresAt: Number(row.expires_at) }
  }

  async revokeEvalToken(token: string, now = Date.now()): Promise<boolean> {
    await this.ready()
    const result = await this.client.execute({
      sql: 'UPDATE eval_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL',
      args: [now, hashToken(token)],
    })
    return result.rowsAffected > 0
  }

  async resolveAuthToken(token: string, now = Date.now()): Promise<{ user: PublicUser; kind: 'session' | 'eval'; expiresAt?: number } | null> {
    if (token.startsWith('twg_eval_')) {
      const evalAuth = await this.verifyEvalToken(token, now)
      return evalAuth ? { user: evalAuth.user, kind: 'eval', expiresAt: evalAuth.expiresAt } : null
    }
    const user = await this.verifySession(token, now)
    return user ? { user, kind: 'session' } : null
  }

  forUser(userId: string): CommerceStore {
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

  async state(userId = DEMO_USER_ID) {
    await this.ready()
    await this.ensureUserStateRaw(userId)
    const row = (await this.queryOne('SELECT cart, profile, version FROM user_state WHERE user_id = ?', [userId]))!
    return { cart: JSON.parse(String(row.cart)) as Cart, profile: JSON.parse(String(row.profile)) as FoodProfile, version: Number(row.version) }
  }

  async updateProfile(profile: FoodProfile, userId = DEMO_USER_ID) {
    await this.ready()
    const clean: FoodProfile = userId === DEMO_USER_ID
      ? { ...profile, address: '' }
      : { ...profile, address: (profile.address ?? '').trim().slice(0, 240) }
    if (profileErrors({ ...clean, address: clean.address || 'Demo' }).length) throw new Error('Invalid food preferences.')
    await this.ensureUserStateRaw(userId)
    await this.client.execute({
      sql: 'UPDATE user_state SET profile = ?, version = version + 1 WHERE user_id = ?',
      args: [JSON.stringify(clean), userId],
    })
    return clean
  }

  async setQuantity(dishId: string, quantity: number, userId = DEMO_USER_ID) {
    const state = await this.state(userId)
    const cart = setCartQuantity(state.cart, dishId, quantity, this.catalogue, state.profile)
    await this.client.execute({
      sql: 'UPDATE user_state SET cart = ?, version = version + 1 WHERE user_id = ?',
      args: [JSON.stringify(cart), userId],
    })
    return cart
  }

  async clearCart(userId = DEMO_USER_ID) {
    await this.ready()
    const cart = emptyCart()
    await this.ensureUserStateRaw(userId)
    await this.client.execute({
      sql: 'UPDATE user_state SET cart = ?, version = version + 1 WHERE user_id = ?',
      args: [JSON.stringify(cart), userId],
    })
    return cart
  }

  async preview(now = Date.now(), userId = DEMO_USER_ID) {
    const state = await this.state(userId)
    const preview = previewCart(state.cart, this.catalogue, state.profile)
    if (preview.deliveryCityMismatch) throw new Error('Update your delivery city to match the restaurant before reviewing this order.')
    const confirmationId = randomUUID()
    const expiresAt = now + 5 * 60_000
    await this.client.execute({
      sql: 'INSERT INTO user_confirmations (id, user_id, cart_version, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)',
      args: [confirmationId, userId, state.version, expiresAt],
    })
    return { confirmation_id: confirmationId, expires_at: expiresAt, preview }
  }

  async place(confirmationId: string, extraConfirmed: boolean, now = Date.now(), userId = DEMO_USER_ID): Promise<DemoOrder> {
    await this.ready()
    await this.ensureUserStateRaw(userId)
    const tx = await this.client.transaction('write')
    try {
      const confRes = await tx.execute({
        sql: 'SELECT * FROM user_confirmations WHERE id = ? AND user_id = ?',
        args: [confirmationId, userId],
      })
      const confirmation = confRes.rows[0] as unknown as SqlRow | undefined
      const stateRes = await tx.execute({
        sql: 'SELECT cart, profile, version FROM user_state WHERE user_id = ?',
        args: [userId],
      })
      const stateRow = stateRes.rows[0] as unknown as SqlRow
      const state = {
        cart: JSON.parse(String(stateRow.cart)) as Cart,
        profile: JSON.parse(String(stateRow.profile)) as FoodProfile,
        version: Number(stateRow.version),
      }
      if (!confirmation || confirmation.used_at !== null || Number(confirmation.expires_at) <= now ||
        Number(confirmation.cart_version) !== state.version) throw new Error('Review the current cart again before placing the order.')
      const preview = previewCart(state.cart, this.catalogue, state.profile)
      if (preview.deliveryCityMismatch) throw new Error('Update your delivery city to match the restaurant before placing this order.')
      if (preview.needsExtraConfirmation && !extraConfirmed) throw new Error('Confirm the total above ₹2,000 first.')
      const order: DemoOrder = { ...preview, id: randomUUID(), placedAt: now }
      await tx.execute({
        sql: 'INSERT INTO user_orders (id, user_id, snapshot) VALUES (?, ?, ?)',
        args: [order.id, userId, JSON.stringify(order)],
      })
      await tx.execute({
        sql: 'UPDATE user_confirmations SET used_at = ? WHERE id = ? AND user_id = ?',
        args: [now, confirmationId, userId],
      })
      await tx.execute({
        sql: 'UPDATE user_state SET cart = ?, version = version + 1 WHERE user_id = ?',
        args: [JSON.stringify(emptyCart()), userId],
      })
      await tx.commit()
      return order
    } catch (error) {
      await tx.rollback()
      throw error
    }
  }

  async orders(userId = DEMO_USER_ID): Promise<DemoOrder[]> {
    await this.ready()
    const rows = await this.queryAll('SELECT snapshot FROM user_orders WHERE user_id = ? ORDER BY rowid DESC', [userId])
    return rows.map((row) => JSON.parse(String(row.snapshot)) as DemoOrder)
  }

  async track(id: string, now = Date.now(), userId = DEMO_USER_ID) {
    const orders = await this.orders(userId)
    const order = orders.find((item) => item.id === id)
    if (!order) throw new Error('Order not found.')
    return { order, status: demoOrderStatus(order, now) }
  }

  async cancel(id: string, now = Date.now(), userId = DEMO_USER_ID) {
    const { order } = await this.track(id, now, userId)
    const cancelled = cancelDemoOrder(order, now)
    await this.client.execute({
      sql: 'UPDATE user_orders SET snapshot = ? WHERE id = ? AND user_id = ?',
      args: [JSON.stringify(cancelled), id, userId],
    })
    return { order: cancelled, status: 'CANCELLED' as const }
  }

  async conversation<T>(fallback: T, userId = DEMO_USER_ID): Promise<T> {
    await this.ready()
    await this.ensureUserStateRaw(userId)
    const row = await this.queryOne('SELECT state FROM user_conversations WHERE user_id = ?', [userId])
    return row ? JSON.parse(String(row.state)) as T : fallback
  }

  async saveConversation(state: unknown, userId = DEMO_USER_ID) {
    await this.ready()
    await this.ensureUserStateRaw(userId)
    await this.client.execute({
      sql: 'INSERT OR REPLACE INTO user_conversations (user_id, state) VALUES (?, ?)',
      args: [userId, JSON.stringify(state)],
    })
  }
}

import { createServer, type IncomingMessage } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { filterRestaurants } from '../../../packages/shared/src/catalogue.ts'
import { searchCommerce } from '../../../packages/shared/src/commerce.ts'
import { previewCart, type Cart } from '../../../packages/shared/src/cart.ts'
import { defaultProfile, profileErrors } from '../../../packages/shared/src/profile.ts'
import type { FoodProfile } from '../../../packages/shared/src/types.ts'
import { readCatalogue } from './data.ts'
import { DEMO_USER_ID, DemoStore, type PublicUser } from './store.ts'
import { CommerceTools, toolNames, type ToolName } from './tools.ts'
import { runGenie } from './genie.ts'
import { geminiStream, runModelGenie } from './model-genie.ts'
import { connectCommerceMcp } from './mcp-client.ts'
import { handleMcpHttpRequest } from './mcp-http.ts'
import {
  buildSessionCookie,
  EVAL_TOKEN_TTL_MS,
  extractBearerToken,
  hashPassword,
  isSecureRequest,
  parseCookie,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  validateEmail,
  validateName,
  validatePassword,
  verifyPassword,
} from './auth.ts'
import type { Conversation } from '../../../packages/shared/src/chat.ts'
import { setTimeout as delay } from 'node:timers/promises'

async function readBody(request: IncomingMessage): Promise<unknown> {
  let body = ''
  for await (const chunk of request) {
    body += chunk.toString()
    if (body.length > 32_000) throw new Error('Request is too large.')
  }
  if (!body.trim()) return {}
  return JSON.parse(body)
}

function safeSecretEqual(provided: string | undefined, expected: string | undefined): boolean {
  if (!provided || !expected) return false
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

function sanitizeProfileInput(raw: unknown, fallback: FoodProfile = defaultProfile()): FoodProfile {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid food preferences.')
  const input = raw as Partial<FoodProfile>
  const profile: FoodProfile = {
    address: typeof input.address === 'string' ? input.address.trim().slice(0, 240) : fallback.address,
    city: typeof input.city === 'string' ? input.city : fallback.city,
    diet: typeof input.diet === 'string' ? input.diet as FoodProfile['diet'] : fallback.diet,
    allergens: Array.isArray(input.allergens) ? input.allergens : fallback.allergens,
    budget: input.budget !== undefined ? Number(input.budget) : fallback.budget,
  }
  if (profileErrors({ ...profile, address: profile.address || 'Demo' }).length) {
    throw new Error('Invalid food preferences.')
  }
  return profile
}

type AuthResult =
  | { kind: 'authenticated'; user: PublicUser; token: string; authKind: 'session' | 'eval' }
  | { kind: 'invalid' }
  | { kind: 'none' }

export function createCatalogueServer(databasePath?: string, options?: { webRoot?: string }) {
  const catalogue = readCatalogue()
  const store = new DemoStore(catalogue, databasePath)
  const webFiles = new Map<string, { body: Buffer; contentType: string }>()
  if (options?.webRoot) {
    const root = options.webRoot
    webFiles.set('/', { body: readFileSync(join(root, 'index.html')), contentType: 'text/html; charset=utf-8' })
    const types: Record<string, string> = {
      js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
      svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', woff2: 'font/woff2',
    }
    for (const name of readdirSync(join(root, 'assets'))) {
      const contentType = types[name.split('.').at(-1) ?? '']
      if (contentType) webFiles.set('/assets/' + name, { body: readFileSync(join(root, 'assets', name)), contentType })
    }
  }

  async function resolveAuth(request: IncomingMessage): Promise<AuthResult> {
    const bearer = extractBearerToken(request.headers.authorization)
    if (bearer) {
      const resolved = await store.resolveAuthToken(bearer)
      if (!resolved) return { kind: 'invalid' }
      return { kind: 'authenticated', user: resolved.user, token: bearer, authKind: resolved.kind }
    }
    const cookie = parseCookie(request.headers.cookie, SESSION_COOKIE)
    if (cookie) {
      const user = await store.verifySession(cookie)
      if (user) return { kind: 'authenticated', user, token: cookie, authKind: 'session' }
    }
    return { kind: 'none' }
  }

  function mcpUrlFor(request: IncomingMessage): string {
    const proto = isSecureRequest(request.headers) ? 'https' : 'http'
    const host = request.headers.host ?? 'localhost:3001'
    return `${proto}://${host}/mcp`
  }

  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const send = (status: number, body: unknown, extraHeaders?: Record<string, string>) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders })
      response.end(JSON.stringify(body))
    }
    const unauthorized = (message = 'Authentication required.') =>
      send(401, { error: message }, { 'WWW-Authenticate': 'Bearer realm="twiggy-genie"' })

    // Remote Streamable HTTP MCP endpoint (bearer or session auth required)
    if (url.pathname === '/mcp') {
      if (request.method === 'OPTIONS') {
        response.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id, Last-Event-ID',
        })
        return response.end()
      }
      const auth = await resolveAuth(request)
      if (auth.kind !== 'authenticated') {
        return unauthorized(auth.kind === 'invalid' ? 'Invalid, expired, or revoked token.' : 'Bearer token or session required for MCP.')
      }
      const userTools = new CommerceTools(catalogue, store.forUser(auth.user.id))
      return handleMcpHttpRequest(request, response, userTools)
    }

    // Account & authentication routes
    if (url.pathname === '/api/auth/signup' && request.method === 'POST') {
      try {
        const input = await readBody(request) as { name?: unknown; email?: unknown; password?: unknown; profile?: unknown }
        const name = validateName(input.name)
        const email = validateEmail(input.email)
        const password = validatePassword(input.password)
        const profile = input.profile ? sanitizeProfileInput(input.profile) : defaultProfile()
        const user = await store.createUser({ email, name, passwordHash: hashPassword(password), profile })
        const session = await store.createSession(user.id)
        const cookie = buildSessionCookie(session.token, Math.floor(SESSION_TTL_MS / 1000), isSecureRequest(request.headers))
        return send(201, { user, token: session.token, expires_at: session.expiresAt, profile }, { 'Set-Cookie': cookie })
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to create account.'
        return send(message.includes('already exists') ? 409 : 400, { error: message })
      }
    }

    if (url.pathname === '/api/auth/login' && request.method === 'POST') {
      try {
        const input = await readBody(request) as { email?: unknown; password?: unknown }
        const email = validateEmail(input.email)
        const password = typeof input.password === 'string' ? input.password : ''
        const found = await store.findUserByEmail(email)
        if (!found || found.isEval || !verifyPassword(password, found.passwordHash)) {
          return send(401, { error: 'Invalid email or password.' })
        }
        const session = await store.createSession(found.id)
        const cookie = buildSessionCookie(session.token, Math.floor(SESSION_TTL_MS / 1000), isSecureRequest(request.headers))
        const { passwordHash: _hash, ...user } = found
        return send(200, { user, token: session.token, expires_at: session.expiresAt, profile: (await store.state(user.id)).profile }, { 'Set-Cookie': cookie })
      } catch (error) {
        return send(400, { error: error instanceof Error ? error.message : 'Unable to sign in.' })
      }
    }

    if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
      const auth = await resolveAuth(request)
      if (auth.kind === 'authenticated') {
        if (auth.authKind === 'session') await store.revokeSession(auth.token)
        else await store.revokeEvalToken(auth.token)
      }
      const cleared = buildSessionCookie('', 0, isSecureRequest(request.headers))
      return send(200, { ok: true }, { 'Set-Cookie': cleared })
    }

    if (url.pathname === '/api/auth/me' && request.method === 'GET') {
      const auth = await resolveAuth(request)
      if (auth.kind !== 'authenticated') return unauthorized()
      return send(200, { user: auth.user, auth_kind: auth.authKind, profile: (await store.state(auth.user.id)).profile })
    }

    // Evaluation token contract for automated MCP & API testing
    if (url.pathname === '/api/eval/token' && request.method === 'POST') {
      try {
        const input = await readBody(request) as { label?: unknown; fresh?: unknown; name?: unknown; profile?: unknown }
        const auth = await resolveAuth(request)
        const evalSecret = process.env.EVAL_TOKEN_SECRET
        const headerSecret = typeof request.headers['x-eval-secret'] === 'string' ? request.headers['x-eval-secret'] : undefined
        const bearer = extractBearerToken(request.headers.authorization) ?? undefined
        const hasValidSecret = safeSecretEqual(headerSecret, evalSecret) || safeSecretEqual(bearer, evalSecret)
        const allowPublic = process.env.ALLOW_PUBLIC_EVAL_TOKENS === 'true'
        if (!hasValidSecret && auth.kind !== 'authenticated' && !allowPublic) {
          return unauthorized('Sign in or provide a valid X-Eval-Secret header to issue an evaluation token.')
        }
        const label = typeof input.label === 'string' && input.label.trim() ? input.label.trim().slice(0, 64) : 'evaluation'
        const shouldCreateFresh = Boolean(input.fresh) || auth.kind !== 'authenticated'
        const initialProfile = input.profile ? sanitizeProfileInput(input.profile) : defaultProfile()
        let userId: string
        if (shouldCreateFresh) {
          const email = `eval-${Date.now()}-${Math.random().toString(36).slice(2, 10)}@eval.twiggy.local`
          const name = typeof input.name === 'string' && input.name.trim() ? input.name.trim().slice(0, 80) : `Eval (${label})`
          const evalUser = await store.createUser({ email, name, passwordHash: 'disabled', isEval: true, profile: initialProfile })
          userId = evalUser.id
        } else {
          userId = auth.user.id
        }
        const issued = await store.createEvalToken(userId, label, EVAL_TOKEN_TTL_MS)
        return send(201, {
          token: issued.token,
          token_type: 'Bearer',
          expires_at: issued.expiresAt,
          label: issued.label,
          user_id: userId,
          mcp_url: mcpUrlFor(request),
          profile: (await store.state(userId)).profile,
        })
      } catch (error) {
        return send(400, { error: error instanceof Error ? error.message : 'Unable to issue evaluation token.' })
      }
    }

    if (url.pathname === '/api/eval/token' && request.method === 'DELETE') {
      const bearer = extractBearerToken(request.headers.authorization)
      if (!bearer || !bearer.startsWith('twg_eval_')) return unauthorized('Provide an evaluation Bearer token to revoke.')
      const revoked = await store.revokeEvalToken(bearer)
      return send(revoked ? 200 : 404, { revoked })
    }

    // Authenticated per-user REST API
    if (url.pathname === '/api/profile') {
      const auth = await resolveAuth(request)
      if (auth.kind !== 'authenticated') return unauthorized()
      const userStore = store.forUser(auth.user.id)
      if (request.method === 'GET') return send(200, { profile: (await userStore.state()).profile })
      if (request.method === 'POST' || request.method === 'PUT') {
        try {
          const profile = sanitizeProfileInput(await readBody(request), (await userStore.state()).profile)
          return send(200, { profile: await userStore.updateProfile(profile) })
        } catch (error) { return send(400, { error: error instanceof Error ? error.message : 'Unable to save profile.' }) }
      }
      return send(405, { error: 'Method not allowed' })
    }

    if (url.pathname === '/api/cart') {
      const auth = await resolveAuth(request)
      if (auth.kind !== 'authenticated') return unauthorized()
      const userStore = store.forUser(auth.user.id)
      if (request.method === 'GET') {
        const { cart, profile } = await userStore.state()
        return send(200, { cart, preview: cart.items.length ? previewCart(cart, catalogue, profile) : null })
      }
      if (request.method === 'DELETE') return send(200, { cart: await userStore.clearCart() })
      return send(405, { error: 'Method not allowed' })
    }

    if (url.pathname === '/api/cart/items' && request.method === 'POST') {
      const auth = await resolveAuth(request)
      if (auth.kind !== 'authenticated') return unauthorized()
      const userTools = new CommerceTools(catalogue, store.forUser(auth.user.id))
      try {
        return send(200, await userTools.call('add_to_cart', await readBody(request)))
      } catch (error) { return send(400, { error: error instanceof Error ? error.message : 'Unable to update cart.' }) }
    }

    if (url.pathname === '/api/orders/preview' && request.method === 'POST') {
      const auth = await resolveAuth(request)
      if (auth.kind !== 'authenticated') return unauthorized()
      try { return send(200, await store.forUser(auth.user.id).preview()) }
      catch (error) { return send(400, { error: error instanceof Error ? error.message : 'Unable to preview order.' }) }
    }

    if (url.pathname === '/api/orders') {
      const auth = await resolveAuth(request)
      if (auth.kind !== 'authenticated') return unauthorized()
      const userStore = store.forUser(auth.user.id)
      if (request.method === 'GET') return send(200, { orders: await userStore.orders() })
      if (request.method === 'POST') {
        try {
          const input = await readBody(request) as { confirmation_id?: unknown; confirm_high_value?: unknown }
          if (typeof input.confirmation_id !== 'string') return send(400, { error: 'confirmation_id is required.' })
          const order = await userStore.place(input.confirmation_id, Boolean(input.confirm_high_value))
          return send(201, { order })
        } catch (error) { return send(400, { error: error instanceof Error ? error.message : 'Unable to place order.' }) }
      }
      return send(405, { error: 'Method not allowed' })
    }

    const orderCancelMatch = url.pathname.match(/^\/api\/orders\/([^/]+)\/cancel$/)
    if (orderCancelMatch && request.method === 'POST') {
      const auth = await resolveAuth(request)
      if (auth.kind !== 'authenticated') return unauthorized()
      try { return send(200, await store.forUser(auth.user.id).cancel(orderCancelMatch[1])) }
      catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to cancel order.'
        return send(message === 'Order not found.' ? 404 : 400, { error: message })
      }
    }

    const orderMatch = url.pathname.match(/^\/api\/orders\/([^/]+)$/)
    if (orderMatch && request.method === 'GET') {
      const auth = await resolveAuth(request)
      if (auth.kind !== 'authenticated') return unauthorized()
      try { return send(200, await store.forUser(auth.user.id).track(orderMatch[1])) }
      catch (error) {
        const message = error instanceof Error ? error.message : 'Order not found.'
        return send(message === 'Order not found.' ? 404 : 400, { error: message })
      }
    }

    // Scoped workspace endpoints (/api/demo/*): automatically isolate signed-in users,
    // fall back to the shared demo workspace when unauthenticated.
    if (url.pathname.startsWith('/api/demo/')) {
      const auth = await resolveAuth(request)
      if (auth.kind === 'invalid') return unauthorized('Invalid, expired, or revoked token.')
      const userId = auth.kind === 'authenticated' ? auth.user.id : DEMO_USER_ID
      const userStore = store.forUser(userId)
      const userTools = new CommerceTools(catalogue, userStore)

      if (url.pathname === '/api/demo/state' && request.method === 'GET') {
        return send(200, {
          ...(await userStore.state()),
          orders: await userStore.orders(),
          conversation: await userStore.conversation<Conversation>({ messages: [] }),
          provider: process.env.GENIE_PROVIDER === 'gemini' ? 'gemini' : 'rules',
          user: auth.kind === 'authenticated' ? auth.user : null,
          authKind: auth.kind === 'authenticated' ? auth.authKind : 'demo',
          mcpUrl: mcpUrlFor(request),
        })
      }
      if (url.pathname === '/api/demo/clear' && request.method === 'POST') return send(200, { cart: await userStore.clearCart() })
      if (url.pathname === '/api/demo/profile' && request.method === 'POST') {
        try {
          const profile = sanitizeProfileInput(await readBody(request), (await userStore.state()).profile)
          return send(200, { profile: await userStore.updateProfile(profile) })
        } catch (error) { return send(400, { error: error instanceof Error ? error.message : 'Unable to save profile.' }) }
      }
      if (url.pathname === '/api/demo/tools' && request.method === 'POST') {
        try {
          const input = await readBody(request) as { name: ToolName; arguments: unknown }
          if (!toolNames.includes(input.name)) return send(400, { error: 'Unknown tool.' })
          return send(200, await userTools.call(input.name, input.arguments ?? {}))
        } catch (error) { return send(400, { error: error instanceof Error ? error.message : 'Tool failed.' }) }
      }
      if (url.pathname === '/api/demo/chat' && request.method === 'POST') {
        try {
          const input = await readBody(request) as { message: string }
          if (typeof input?.message !== 'string' || !input.message.trim() || input.message.length > 1000) {
            return send(400, { error: 'Enter a message of up to 1,000 characters.' })
          }
          if (process.env.GENIE_PROVIDER === 'gemini') {
            const model = geminiStream()
            const mcp = await connectCommerceMcp(userTools)
            response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' })
            try {
              for await (const event of runModelGenie(input.message, catalogue, userStore, mcp, model)) {
                response.write(`data: ${JSON.stringify(event)}\n\n`)
              }
            } catch {
              response.write(`data: ${JSON.stringify({ type: 'error', text: 'Genie could not complete the model request. Please try again.' })}\n\n`)
            } finally { await mcp.close() }
            return response.end()
          }
          const reply = await runGenie(input.message, catalogue, userStore, userTools)
          response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' })
          const event = (data: unknown) => response.write(`data: ${JSON.stringify(data)}\n\n`)
          for (const step of reply.steps ?? []) event({ type: 'tool', step })
          for (const chunk of reply.text.match(/.{1,28}(?:\s|$)|.{1,28}/g) ?? []) {
            event({ type: 'delta', text: chunk })
            await delay(12)
          }
          event({ type: 'done', message: reply })
          return response.end()
        } catch (error) {
          if (response.headersSent) return response.end()
          return send(400, { error: error instanceof Error ? error.message : 'Unable to respond.' })
        }
      }
      if (url.pathname === '/api/demo/preview' && request.method === 'POST') {
        try {
          const input = await readBody(request) as { cart: Cart; profile: FoodProfile }
          if (!input?.cart || !Array.isArray(input.cart.items) || !input.profile ||
            typeof input.profile.city !== 'string' || typeof input.profile.diet !== 'string' ||
            !Array.isArray(input.profile.allergens) || profileErrors({ ...input.profile, address: 'Demo' }).length ||
            input.cart.items.some((item) => !item || typeof item.dishId !== 'string' || !Number.isSafeInteger(item.quantity))) {
            return send(400, { error: 'Invalid cart or profile.' })
          }
          return send(200, previewCart(input.cart, catalogue, input.profile))
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Unable to preview cart.'
          return send(message === 'Request is too large.' ? 413 : 400, { error: message })
        }
      }
    }

    if (request.method !== 'GET') return send(405, { error: 'Method not allowed' })
    if (url.pathname === '/api/health') return send(200, { status: 'ok' })
    if (url.pathname === '/api/search') {
      const number = (key: string) => url.searchParams.has(key) ? Number(url.searchParams.get(key)) : undefined
      const maxPrice = number('max_price'), minRating = number('min_rating'), maxEta = number('max_eta')
      const lat = number('lat'), lng = number('lng')
      if ([maxPrice, minRating, maxEta, lat, lng].some((n) => n !== undefined && !Number.isFinite(n)) ||
        (maxPrice !== undefined && maxPrice <= 0) || (maxEta !== undefined && maxEta <= 0) ||
        (minRating !== undefined && (minRating < 0 || minRating > 5)) ||
        ((lat === undefined) !== (lng === undefined)) ||
        (lat !== undefined && Math.abs(lat) > 90) || (lng !== undefined && Math.abs(lng) > 180)) {
        return send(400, { error: 'Invalid search values' })
      }
      return send(200, searchCommerce(catalogue, {
        city: url.searchParams.get('city') ?? undefined,
        query: url.searchParams.get('q') ?? undefined,
        cuisine: url.searchParams.get('cuisine') ?? undefined,
        maxPrice, minRating, maxEta, veg: url.searchParams.get('veg') === 'true',
        destination: lat !== undefined && lng !== undefined ? { lat, lng } : undefined,
      }))
    }
    if (url.pathname === '/api/restaurants') {
      return send(200, filterRestaurants(
        catalogue.restaurants,
        url.searchParams.get('city') ?? 'All cities',
        url.searchParams.get('q') ?? '',
        url.searchParams.get('cuisine') ?? 'All cuisines',
      ))
    }
    if (url.pathname === '/api/dishes') return send(200, catalogue.dishes)
    const menu = url.pathname.match(/^\/api\/restaurants\/([^/]+)\/menu$/)
    if (menu) {
      const restaurant = catalogue.restaurants.find((r) => r.id === menu[1])
      if (!restaurant) return send(404, { error: 'Restaurant not found' })
      return send(200, catalogue.dishes.filter((d) => d.restaurant_id === restaurant.id))
    }
    const webFile = webFiles.get(url.pathname)
    if (webFile) {
      const cacheControl = url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
      response.writeHead(200, { 'Content-Type': webFile.contentType, 'Cache-Control': cacheControl })
      return response.end(webFile.body)
    }
    const indexFile = webFiles.get('/')
    if (indexFile && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/mcp') && !url.pathname.includes('.')) {
      response.writeHead(200, { 'Content-Type': indexFile.contentType, 'Cache-Control': 'no-cache' })
      return response.end(indexFile.body)
    }
    return send(404, { error: 'Not found' })
  })
  server.on('close', () => store.close())
  return Object.assign(server, { ready: () => store.init(), storageMode: store.storageMode })
}

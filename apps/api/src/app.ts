import { createServer } from 'node:http'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { filterRestaurants } from '../../../packages/shared/src/catalogue.ts'
import { searchCommerce } from '../../../packages/shared/src/commerce.ts'
import { previewCart, type Cart } from '../../../packages/shared/src/cart.ts'
import { profileErrors } from '../../../packages/shared/src/profile.ts'
import type { FoodProfile } from '../../../packages/shared/src/types.ts'
import { readCatalogue } from './data.ts'
import { DemoStore } from './store.ts'
import { CommerceTools, toolNames, type ToolName } from './tools.ts'
import { runGenie } from './genie.ts'
import { geminiStream, runModelGenie } from './model-genie.ts'
import { connectCommerceMcp } from './mcp-client.ts'
import type { Conversation } from '../../../packages/shared/src/chat.ts'
import { setTimeout as delay } from 'node:timers/promises'

async function readBody(request: import('node:http').IncomingMessage): Promise<unknown> {
  let body = ''
  for await (const chunk of request) {
    body += chunk.toString()
    if (body.length > 32_000) throw new Error('Request is too large.')
  }
  return JSON.parse(body)
}

export function createCatalogueServer(databasePath?: string, options?: { webRoot?: string }) {
  const catalogue = readCatalogue()
  const store = new DemoStore(catalogue, databasePath)
  const tools = new CommerceTools(catalogue, store)
  const webFiles = new Map<string, { body: Buffer; contentType: string }>()
  if (options?.webRoot) {
    const root = options.webRoot
    webFiles.set('/', { body: readFileSync(join(root, 'index.html')), contentType: 'text/html; charset=utf-8' })
    const types: Record<string, string> = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
      svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', woff2: 'font/woff2' }
    for (const name of readdirSync(join(root, 'assets'))) {
      const contentType = types[name.split('.').at(-1) ?? '']
      if (contentType) webFiles.set('/assets/' + name, { body: readFileSync(join(root, 'assets', name)), contentType })
    }
  }
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify(body))
    }
    if (url.pathname === '/api/demo/state' && request.method === 'GET') {
      return send(200, { ...store.state(), orders: store.orders(), conversation: store.conversation<Conversation>({ messages: [] }),
        provider: process.env.GENIE_PROVIDER === 'gemini' ? 'gemini' : 'rules' })
    }
    if (url.pathname === '/api/demo/clear' && request.method === 'POST') return send(200, { cart: store.clearCart() })
    if (url.pathname === '/api/demo/profile' && request.method === 'POST') {
      try {
        const profile = await readBody(request) as FoodProfile
        if (!profile || typeof profile.city !== 'string' || typeof profile.diet !== 'string' || !Array.isArray(profile.allergens)) {
          return send(400, { error: 'Invalid food preferences.' })
        }
        return send(200, { profile: store.updateProfile(profile) })
      } catch (error) { return send(400, { error: error instanceof Error ? error.message : 'Unable to save profile.' }) }
    }
    if (url.pathname === '/api/demo/tools' && request.method === 'POST') {
      try {
        const input = await readBody(request) as { name: ToolName; arguments: unknown }
        if (!toolNames.includes(input.name)) return send(400, { error: 'Unknown tool.' })
        return send(200, tools.call(input.name, input.arguments ?? {}))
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
          const mcp = await connectCommerceMcp(tools)
          response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' })
          try {
            for await (const event of runModelGenie(input.message, catalogue, store, mcp, model)) {
              response.write(`data: ${JSON.stringify(event)}\n\n`)
            }
          } catch {
            response.write(`data: ${JSON.stringify({ type: 'error', text: 'Genie could not complete the model request. Please try again.' })}\n\n`)
          } finally { await mcp.close() }
          return response.end()
        }
        const reply = runGenie(input.message, catalogue, store, tools)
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
        let body = ''
        for await (const chunk of request) {
          body += chunk.toString()
          if (body.length > 32_000) return send(413, { error: 'Request is too large.' })
        }
        const input = JSON.parse(body) as { cart: Cart; profile: FoodProfile }
        if (!input?.cart || !Array.isArray(input.cart.items) || !input.profile ||
          typeof input.profile.city !== 'string' || typeof input.profile.diet !== 'string' ||
          !Array.isArray(input.profile.allergens) || profileErrors({ ...input.profile, address: 'Demo' }).length ||
          input.cart.items.some((item) => !item || typeof item.dishId !== 'string' || !Number.isSafeInteger(item.quantity))) {
          return send(400, { error: 'Invalid cart or profile.' })
        }
        return send(200, previewCart(input.cart, catalogue, input.profile))
      } catch (error) {
        return send(400, { error: error instanceof Error ? error.message : 'Unable to preview cart.' })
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
      response.writeHead(200, { 'Content-Type': webFile.contentType })
      return response.end(webFile.body)
    }
    return send(404, { error: 'Not found' })
  })
  server.on('close', () => store.close())
  return server
}

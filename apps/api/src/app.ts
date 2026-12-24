import { createServer } from 'node:http'
import { filterRestaurants } from '../../../packages/shared/src/catalogue.ts'
import { searchCommerce } from '../../../packages/shared/src/commerce.ts'
import { previewCart, type Cart } from '../../../packages/shared/src/cart.ts'
import { profileErrors } from '../../../packages/shared/src/profile.ts'
import type { FoodProfile } from '../../../packages/shared/src/types.ts'
import { readCatalogue } from './data.ts'

export function createCatalogueServer() {
  const catalogue = readCatalogue()
  return createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify(body))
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
    return send(404, { error: 'Not found' })
  })
}

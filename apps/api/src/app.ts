import { createServer } from 'node:http'
import { filterRestaurants } from '../../../packages/shared/src/catalogue.ts'
import { searchCommerce } from '../../../packages/shared/src/commerce.ts'
import { readCatalogue } from './data.ts'

export function createCatalogueServer() {
  const catalogue = readCatalogue()
  return createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const send = (status: number, body: unknown) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify(body))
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

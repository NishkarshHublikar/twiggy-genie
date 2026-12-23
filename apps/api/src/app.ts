import { createServer } from 'node:http'
import { filterRestaurants } from '../../../packages/shared/src/catalogue.ts'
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

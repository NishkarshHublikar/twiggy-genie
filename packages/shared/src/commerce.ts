import type { Catalogue, Dish, Restaurant } from './types.ts'
import { filterRestaurants } from './catalogue.ts'

export interface Coordinates { lat: number; lng: number }

// Approximate city centres used when a delivery location has not been supplied.
export const cityCentres: Record<string, Coordinates> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946 },
  Chennai: { lat: 13.0827, lng: 80.2707 },
  Delhi: { lat: 28.6139, lng: 77.2090 },
  Hyderabad: { lat: 17.3850, lng: 78.4867 },
  Mumbai: { lat: 19.0760, lng: 72.8777 },
  Pune: { lat: 18.5204, lng: 73.8567 },
}

export function distanceKm(a: Coordinates, b: Coordinates): number {
  const radians = (n: number) => n * Math.PI / 180
  const dLat = radians(b.lat - a.lat)
  const dLng = radians(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)))
}

export function deliveryEta(prepMinutes: number, restaurant: Coordinates, destination: Coordinates): number {
  const travelMinutes = Math.ceil(distanceKm(restaurant, destination) / 18 * 60)
  return prepMinutes + travelMinutes + 3
}

export interface SearchOptions {
  city?: string
  query?: string
  cuisine?: string
  maxPrice?: number
  minRating?: number
  maxEta?: number
  veg?: boolean
  destination?: Coordinates
}

export interface RestaurantMatch extends Restaurant {
  eta_minutes: number
  starting_price: number
}

export function searchCommerce(catalogue: Catalogue, options: SearchOptions): RestaurantMatch[] {
  const candidates = filterRestaurants(catalogue.restaurants, options.city ?? 'All cities',
    options.query ?? '', options.cuisine ?? 'All cuisines')
  const dishesByRestaurant = new Map<string, Dish[]>()
  for (const dish of catalogue.dishes) {
    if (options.veg && dish.veg_type !== 'veg') continue
    if (options.maxPrice !== undefined && dish.price > options.maxPrice) continue
    const dishes = dishesByRestaurant.get(dish.restaurant_id) ?? []
    dishes.push(dish)
    dishesByRestaurant.set(dish.restaurant_id, dishes)
  }
  const matches: RestaurantMatch[] = []
  for (const restaurant of candidates) {
    if (!restaurant.is_open) continue
    if (options.minRating !== undefined && restaurant.rating < options.minRating) continue
    const dishes = dishesByRestaurant.get(restaurant.id)
    const destination = options.destination ?? cityCentres[restaurant.city]
    if (!dishes?.length || !destination) continue
    const eta = deliveryEta(Math.min(...dishes.map((d) => d.prep_minutes)), restaurant, destination)
    if (options.maxEta !== undefined && eta > options.maxEta) continue
    matches.push({ ...restaurant, eta_minutes: eta, starting_price: Math.min(...dishes.map((d) => d.price)) })
  }
  return matches.sort((a, b) => a.eta_minutes - b.eta_minutes || b.rating - a.rating)
}

export type OrderStatus = 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED'

export function simulatedOrderStatus(placedAt: number, etaMinutes: number, now: number): OrderStatus {
  const progress = Math.max(0, now - placedAt) / (Math.max(1, etaMinutes) * 60_000)
  if (progress >= 1) return 'DELIVERED'
  if (progress >= 0.75) return 'OUT_FOR_DELIVERY'
  if (progress >= 0.2) return 'PREPARING'
  if (progress >= 0.05) return 'ACCEPTED'
  return 'PLACED'
}

import type { Restaurant } from './types.ts'

export function filterRestaurants(
  restaurants: Restaurant[], city: string, query: string, cuisine: string,
): Restaurant[] {
  const term = query.trim().toLowerCase()
  return restaurants.filter((restaurant) =>
    (city === 'All cities' || restaurant.city === city) &&
    (cuisine === 'All cuisines' || restaurant.cuisine === cuisine) &&
    (!term || (restaurant.name + ' ' + restaurant.cuisine).toLowerCase().includes(term)),
  )
}

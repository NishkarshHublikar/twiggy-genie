import type { Catalogue } from './types'

export async function loadCatalogue(): Promise<Catalogue> {
  const [restaurants, dishes] = await Promise.all([
    fetch('/api/restaurants'),
    fetch('/api/dishes'),
  ])
  if (!restaurants.ok || !dishes.ok) throw new Error('The catalogue could not be loaded.')
  return {
    restaurants: await restaurants.json() as Catalogue['restaurants'],
    dishes: await dishes.json() as Catalogue['dishes'],
  }
}

export { filterRestaurants } from '../../../packages/shared/src/catalogue'

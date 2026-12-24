import type { Catalogue, Dish, FoodProfile } from './types.ts'
import { cityCentres, deliveryEta, simulatedOrderStatus, type OrderStatus } from './commerce.ts'

export interface CartLine { dishId: string; quantity: number }
export interface Cart { restaurantId: string | null; items: CartLine[] }
export interface OrderLine extends CartLine { name: string; unitPrice: number }
export interface CartPreview {
  restaurantId: string
  restaurantName: string
  items: OrderLine[]
  subtotal: number
  deliveryFee: number
  platformFee: number
  total: number
  etaMinutes: number
  deliveryCityMismatch: boolean
  needsExtraConfirmation: boolean
  exceedsBudget: boolean
}
export interface DemoOrder extends CartPreview { id: string; placedAt: number; cancelledAt?: number }
export type DisplayOrderStatus = OrderStatus | 'CANCELLED'

export const emptyCart = (): Cart => ({ restaurantId: null, items: [] })

export function dishRestriction(dish: Dish, profile: FoodProfile): string | null {
  if (profile.diet === 'jain' && (!dish.jain_friendly || dish.veg_type !== 'veg')) return 'Does not match your Jain diet'
  if (profile.diet === 'veg' && dish.veg_type !== 'veg') return 'Does not match your vegetarian diet'
  if (profile.diet === 'eggetarian' && dish.veg_type === 'nonveg') return 'Does not match your eggetarian diet'
  if (!Array.isArray(dish.allergens) && profile.allergens.length) return 'Allergen information is unavailable'
  const allergen = (dish.allergens ?? []).find((a) => profile.allergens.includes(a))
  return allergen ? `Contains your listed allergen: ${allergen.replaceAll('_', ' ')}` : null
}

export function setCartQuantity(
  cart: Cart, dishId: string, quantity: number, catalogue: Catalogue, profile: FoodProfile,
): Cart {
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error('Enter a whole quantity of zero or more.')
  const dish = catalogue.dishes.find((item) => item.id === dishId)
  if (!dish) throw new Error('Dish not found.')
  if (quantity === 0) {
    const items = cart.items.filter((item) => item.dishId !== dishId)
    return items.length ? { ...cart, items } : emptyCart()
  }
  const restaurant = catalogue.restaurants.find((r) => r.id === dish.restaurant_id)
  if (!restaurant?.is_open) throw new Error('This restaurant is closed.')
  const restriction = dishRestriction(dish, profile)
  if (restriction) throw new Error(restriction)
  if (cart.restaurantId && cart.restaurantId !== dish.restaurant_id) throw new Error('Your cart already contains items from another restaurant. Clear it first.')
  const items = cart.items.filter((item) => item.dishId !== dishId)
  return { restaurantId: dish.restaurant_id, items: [...items, { dishId, quantity }] }
}

export function previewCart(cart: Cart, catalogue: Catalogue, profile: FoodProfile): CartPreview {
  const restaurant = catalogue.restaurants.find((r) => r.id === cart.restaurantId)
  if (!restaurant?.is_open || !cart.items.length) throw new Error('Your cart must contain items from an open restaurant.')
  const items = cart.items.map((line) => {
    const dish = catalogue.dishes.find((d) => d.id === line.dishId && d.restaurant_id === restaurant.id)
    if (!dish || !Number.isSafeInteger(line.quantity) || line.quantity < 1) throw new Error('A cart item is invalid.')
    const restriction = dishRestriction(dish, profile)
    if (restriction) throw new Error(restriction)
    return { ...line, name: dish.name, unitPrice: dish.price }
  })
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)
  const deliveryFee = 29, platformFee = 5
  const total = subtotal + deliveryFee + platformFee
  const prep = Math.max(...items.map((item) => catalogue.dishes.find((d) => d.id === item.dishId)!.prep_minutes))
  const deliveryCityMismatch = profile.city !== restaurant.city
  const destination = cityCentres[deliveryCityMismatch ? restaurant.city : profile.city] ?? cityCentres[restaurant.city]
  return {
    restaurantId: restaurant.id, restaurantName: restaurant.name, items, subtotal, deliveryFee, platformFee,
    total, etaMinutes: deliveryEta(prep, restaurant, destination), deliveryCityMismatch, needsExtraConfirmation: total > 2000,
    exceedsBudget: total > profile.budget,
  }
}

export function demoOrderStatus(order: DemoOrder, now: number): DisplayOrderStatus {
  return order.cancelledAt !== undefined ? 'CANCELLED' : simulatedOrderStatus(order.placedAt, order.etaMinutes, now)
}

export function cancelDemoOrder(order: DemoOrder, now: number): DemoOrder {
  const status = demoOrderStatus(order, now)
  if (status !== 'PLACED' && status !== 'ACCEPTED') throw new Error('This order is already being prepared.')
  return { ...order, cancelledAt: now }
}

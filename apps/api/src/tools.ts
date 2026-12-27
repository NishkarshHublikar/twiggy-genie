import * as z from 'zod/v4'
import { searchCommerce } from '../../../packages/shared/src/commerce.ts'
import { dishRestriction, previewCart } from '../../../packages/shared/src/cart.ts'
import type { Catalogue } from '../../../packages/shared/src/types.ts'
import type { CommerceStore } from './store.ts'

export const toolNames = ['search_restaurants', 'get_menu', 'add_to_cart', 'view_cart',
  'preview_order', 'place_order', 'track_order', 'cancel_order'] as const
export type ToolName = typeof toolNames[number]
export const toolInputs = {
  search_restaurants: z.object({ query: z.string().optional(), city: z.string().optional(),
    cuisine: z.string().optional(), max_price: z.number().positive().optional(),
    min_rating: z.number().min(0).max(5).optional(), max_eta: z.number().positive().optional(), veg: z.boolean().optional() }),
  get_menu: z.object({ restaurant_id: z.string() }),
  add_to_cart: z.object({ dish_id: z.string(), quantity: z.number().int().nonnegative(),
    mode: z.enum(['add', 'set']).default('add') }),
  view_cart: z.object({}),
  preview_order: z.object({}),
  place_order: z.object({ confirmation_id: z.string(), confirm_high_value: z.boolean().optional() }),
  track_order: z.object({ order_id: z.string() }),
  cancel_order: z.object({ order_id: z.string() }),
}

const dishSchema = z.object({ id: z.string(), restaurant_id: z.string(), name: z.string(),
  veg_type: z.enum(['veg', 'egg', 'nonveg']), jain_friendly: z.boolean(), spice_level: z.number(),
  allergens: z.array(z.string()), price: z.number(), prep_minutes: z.number(), rating: z.number() })
const restaurantSchema = z.object({ id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(),
  rating: z.number(), eta_minutes: z.number(), starting_price: z.number() })
const cartSchema = z.object({ restaurantId: z.string().nullable(), items: z.array(z.object({ dishId: z.string(), quantity: z.number() })) })
const previewSchema = z.object({ restaurantId: z.string(), restaurantName: z.string(),
  items: z.array(z.object({ dishId: z.string(), quantity: z.number(), name: z.string(), unitPrice: z.number() })),
  subtotal: z.number(), deliveryFee: z.number(), platformFee: z.number(), total: z.number(), etaMinutes: z.number(),
  needsExtraConfirmation: z.boolean(), exceedsBudget: z.boolean(), deliveryCityMismatch: z.boolean() })
const orderSchema = previewSchema.extend({ id: z.string(), placedAt: z.number(), cancelledAt: z.number().optional() })
export const toolOutputs = {
  search_restaurants: z.object({ restaurants: z.array(restaurantSchema) }),
  get_menu: z.object({
    restaurant_id: z.string(),
    restaurant_name: z.string().optional(),
    is_open: z.boolean().optional(),
    dishes: z.array(dishSchema),
  }),
  add_to_cart: z.object({ cart: cartSchema }),
  view_cart: z.object({ cart: cartSchema, preview: previewSchema.nullable() }),
  preview_order: z.object({ confirmation_id: z.string(), expires_at: z.number(), preview: previewSchema }),
  place_order: z.object({ order: orderSchema }),
  track_order: z.object({ order: orderSchema, status: z.string() }),
  cancel_order: z.object({ order: orderSchema, status: z.string() }),
}

export class CommerceTools {
  private catalogue: Catalogue
  private store: CommerceStore
  constructor(catalogue: Catalogue, store: CommerceStore) { this.catalogue = catalogue; this.store = store }

  async call(name: ToolName, input: unknown): Promise<Record<string, unknown>> {
    switch (name) {
      case 'search_restaurants': {
        const a = toolInputs[name].parse(input)
        const profile = (await this.store.state()).profile
        const restaurants = searchCommerce(this.catalogue, {
          city: a.city ?? profile.city, query: a.query, cuisine: a.cuisine, maxPrice: a.max_price,
          minRating: a.min_rating, maxEta: a.max_eta, veg: a.veg ?? (profile.diet === 'veg' || profile.diet === 'jain'),
        }).map(({ id, name, city, cuisine, rating, eta_minutes, starting_price }) =>
          ({ id, name, city, cuisine, rating, eta_minutes, starting_price }))
        return { restaurants }
      }
      case 'get_menu': {
        const a = toolInputs[name].parse(input)
        const restaurant = this.catalogue.restaurants.find((r) => r.id === a.restaurant_id)
        if (!restaurant) throw new Error('Restaurant not found.')
        const profile = (await this.store.state()).profile
        return {
          restaurant_id: a.restaurant_id,
          restaurant_name: restaurant.name,
          is_open: restaurant.is_open,
          dishes: this.catalogue.dishes.filter((d) => d.restaurant_id === a.restaurant_id && !dishRestriction(d, profile)),
        }
      }
      case 'add_to_cart': {
        const a = toolInputs[name].parse(input)
        const current = (await this.store.state()).cart.items.find((i) => i.dishId === a.dish_id)?.quantity ?? 0
        return { cart: await this.store.setQuantity(a.dish_id, a.mode === 'add' ? current + a.quantity : a.quantity) }
      }
      case 'view_cart': {
        toolInputs[name].parse(input)
        const { cart, profile } = await this.store.state()
        return { cart, preview: cart.items.length ? previewCart(cart, this.catalogue, profile) : null }
      }
      case 'preview_order':
        toolInputs[name].parse(input)
        return await this.store.preview()
      case 'place_order': {
        const a = toolInputs[name].parse(input)
        return { order: await this.store.place(a.confirmation_id, a.confirm_high_value ?? false) }
      }
      case 'track_order': return await this.store.track(toolInputs[name].parse(input).order_id)
      case 'cancel_order': return await this.store.cancel(toolInputs[name].parse(input).order_id)
    }
  }
}

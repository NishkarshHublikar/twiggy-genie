import type { Catalogue, Dish, FoodProfile } from '../../../packages/shared/src/types.ts'
import type { ChatMessage, Conversation, ToolStep } from '../../../packages/shared/src/chat.ts'
import { dishRestriction, previewCart, type Cart, type CartPreview } from '../../../packages/shared/src/cart.ts'
import { CommerceTools, type ToolName } from './tools.ts'
import type { CommerceStore } from './store.ts'
import { cityCentres, deliveryEta } from '../../../packages/shared/src/commerce.ts'

const foods = ['prawn', 'paneer', 'dosa', 'biryani', 'noodles', 'rice', 'curry', 'thali', 'roti', 'samosa', 'idli', 'pasta', 'pizza', 'upma', 'chicken', 'dal', 'chaat', 'egg', 'fried', 'salad', 'khichdi']
const numbers: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 }

export async function runGenie(message: string, catalogue: Catalogue, store: CommerceStore, tools: CommerceTools): Promise<ChatMessage> {
  const conversation = await store.conversation<Conversation>({ messages: [] })
  const steps: ToolStep[] = []
  const call = async (name: ToolName, input: unknown) => {
    if (name === 'preview_order' || name === 'place_order') {
      const constraints = conversation.constraints
      if (constraints) {
        const { cart, profile } = await store.state()
        const preview = previewCart(cart, catalogue, profile)
        const dishes = cart.items.map((item) => catalogue.dishes.find((d) => d.id === item.dishId)!)
        if (preview.total > constraints.maxTotal || (constraints.maxEta && preview.etaMinutes > constraints.maxEta) ||
          dishes.some((d) => d.allergens.some((a) => constraints.excluded.includes(a)) ||
            (constraints.veg && d.veg_type !== 'veg') || (constraints.jain && !d.jain_friendly) ||
            (constraints.spicy && d.spice_level < 4))) {
          throw new Error('Your cart no longer matches the requested budget, delivery time or food preferences. Please adjust it before ordering.')
        }
      }
    }
    if (steps.length >= 8) throw new Error('This request needs too many steps. Please narrow it down.')
    const result = await tools.call(name, input)
    steps.push({ name, detail: JSON.stringify(input) })
    return result
  }
  const text = message.trim()
  const lower = text.toLowerCase()
  if (!/^(yes|y|confirm|go ahead|place (it|the order)|sure)[.! ]*$/i.test(text)) {
    conversation.pendingConfirmation = undefined
    conversation.awaitingExtra = false
  }
  let reply = ''
  try {
    const yes = /^(yes|y|confirm|go ahead|place (it|the order)|sure)[.! ]*$/i.test(text)
    if (yes && conversation.pendingConfirmation) {
      if (conversation.awaitingExtra) {
        const result = await call('place_order', { confirmation_id: conversation.pendingConfirmation, confirm_high_value: true })
        const order = result.order as { id: string; total: number }
        reply = `Demo order ${order.id} placed for ₹${order.total}.`
        conversation.pendingConfirmation = undefined
        conversation.awaitingExtra = false
        conversation.constraints = undefined
      } else {
        const current = (await call('view_cart', {})).preview as CartPreview | null
        if (current?.needsExtraConfirmation) {
          conversation.awaitingExtra = true
          reply = 'The total is above ₹2,000. Please confirm once more by saying yes.'
        } else {
          const result = await call('place_order', { confirmation_id: conversation.pendingConfirmation })
          const order = result.order as { id: string; total: number }
          reply = `Demo order ${order.id} placed for ₹${order.total}.`
          conversation.pendingConfirmation = undefined
          conversation.constraints = undefined
        }
      }
    } else if (/\b(track|status)\b/.test(lower)) {
      const id = lower.match(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/)?.[0] ?? (await store.orders())[0]?.id
      if (!id) reply = 'There are no demo orders to track yet.'
      else {
        const result = await call('track_order', { order_id: id })
        reply = `Order ${id} is ${String(result.status).replaceAll('_', ' ').toLowerCase()}.`
      }
    } else if (/\bcancel\b/.test(lower)) {
      const id = lower.match(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/)?.[0] ?? (await store.orders())[0]?.id
      if (!id) reply = 'There are no demo orders to cancel.'
      else { await call('cancel_order', { order_id: id }); reply = `Order ${id} was cancelled.` }
    } else if (/\b(clear|empty)\b.*\bcart\b/.test(lower)) {
      const cart = (await call('view_cart', {})).cart as Cart
      for (const item of cart.items) await call('add_to_cart', { dish_id: item.dishId, quantity: 0, mode: 'set' })
      conversation.pendingConfirmation = undefined
      conversation.awaitingExtra = false
      conversation.constraints = undefined
      reply = 'Your cart is empty.'
    } else if (/\b(show|view|review|preview)\b.*\bcart\b|^cart$/.test(lower)) {
      const result = await call('view_cart', {})
      reply = result.preview ? `Your cart total is ₹${(result.preview as CartPreview).total}.` : 'Your cart is empty.'
    } else if (/\b(best|recommend|suggest|recommendation)\b/.test(lower) && /\b(dish|food|meal|have|eat|veg|nonveg|biryani)\b/.test(lower)) {
      const profile = (await store.state()).profile
      const city = Object.keys(cityCentres).find((name) => lower.includes(name.toLowerCase())) ?? profile.city
      const nonveg = /\b(non[ -]?veg|non[ -]?vegetarian|nonveg)\b/.test(lower)
      if (nonveg && (profile.diet === 'veg' || profile.diet === 'jain' || profile.diet === 'eggetarian')) {
        reply = 'Your saved diet excludes non-vegetarian dishes. Update your food profile if you want non-vegetarian recommendations.'
      } else {
        const search = await call('search_restaurants', { city, max_price: profile.budget, veg: nonveg ? false : undefined })
        const restaurants = search.restaurants as { id: string; name: string }[]
        const options: { dish: Dish; restaurant: string }[] = []
        for (const restaurant of restaurants.slice(0, 4)) {
          const menu = await call('get_menu', { restaurant_id: restaurant.id })
          for (const dish of menu.dishes as Dish[]) {
            if ((!nonveg || dish.veg_type === 'nonveg') && dish.price + 34 <= profile.budget) {
              options.push({ dish, restaurant: restaurant.name })
            }
          }
        }
        options.sort((a, b) => b.dish.rating - a.dish.rating || a.dish.price - b.dish.price)
        const best = options[0]
        reply = best ? `I recommend ${best.dish.name} from ${best.restaurant} in ${city}. It is rated ${best.dish.rating}/5 and costs ₹${best.dish.price} before fees.` :
          `I could not find a matching dish in ${city} within your current preferences and budget.`
      }
    } else if (/\b(order|checkout|check out)\b/.test(lower) && /\b(confirm|preview|review|place)\b/.test(lower) && (await store.state()).cart.items.length && !foods.some((f) => lower.includes(f))) {
      const result = await call('preview_order', {})
      const preview = result.preview as CartPreview
      conversation.pendingConfirmation = String(result.confirmation_id)
      conversation.awaitingExtra = false
      reply = `Your order from ${preview.restaurantName} totals ₹${preview.total}, with an ETA of ${preview.etaMinutes} minutes. Say yes to place it.`
    } else if (yes) {
      reply = 'There is no order preview waiting for confirmation. Ask me to review your cart first.'
    } else {
      const quantityMatch = lower.match(/\b(?:make it|quantity|set (?:it|to)|add)\s+(\d+|one|two|three|four|five)\b/)
      const swap = /\b(swap|replace|less spicy|less spice)\b/.test(lower)
      const foodText = lower.replace(/(?:allergic to|without|no)\s+\w+/g, '')
      const food = foods.find((f) => new RegExp(`\\b${f}\\b`).test(foodText))
      const cuisine = ['Chinese', 'Desserts', 'Seafood', 'North Indian', 'South Indian', 'Healthy', 'Street Food']
        .find((c) => foodText.includes(c.toLowerCase())) ?? (/\bdessert\b/.test(foodText) ? 'Desserts' : undefined)
      const generic = /\b(jain|vegetarian|veg)\b.*\b(food|lunch|dinner|meal)\b/.test(foodText) ||
        (/\bspicy\b/.test(foodText) && (/\b(vegetarian|veg|jain)\b/.test(foodText) || /\b\d+\s*(?:min|mins|minute|minutes)\b/.test(foodText)))
      const previous = catalogue.dishes.find((d) => d.id === conversation.lastDishId)
      const namedRestaurant = lower.match(/\bfrom\s+([a-z0-9][a-z0-9 &'-]{2,40}?)(?:\s*,|\s+please|\s+under|\s+for|\s+whatever|$)/i)?.[1]?.trim()
      if (namedRestaurant && !foods.some((f) => new RegExp(`\\b${f}\\b`).test(namedRestaurant)) && !cuisine && !generic && !swap) {
        const profile = (await store.state()).profile
        const city = Object.keys(cityCentres).find((name) => lower.includes(name.toLowerCase())) ?? profile.city
        const search = await call('search_restaurants', { city, query: namedRestaurant })
        const matches = search.restaurants as { id: string; name: string }[]
        const exact = matches.find((r) => r.name.toLowerCase() === namedRestaurant.toLowerCase()) ?? matches[0]
        if (!exact) {
          reply = `I could not find ${namedRestaurant} among open restaurants in ${city}. Would you like another restaurant or dish?`
        } else {
          const menu = await call('get_menu', { restaurant_id: exact.id })
          const safeDishes = (menu.dishes as Dish[])
            .filter((d) => !dishRestriction(d, profile) && d.price + 34 <= profile.budget)
            .sort((a, b) => b.rating - a.rating || a.price - b.price)
          const chosen = safeDishes[0]
          if (!chosen) {
            reply = `I could not find a dish at ${exact.name} matching your diet, allergen and budget preferences.`
          } else {
            await call('add_to_cart', { dish_id: chosen.id, quantity: 1, mode: 'set' })
            const result = await call('preview_order', {})
            const preview = result.preview as CartPreview
            conversation.lastDishId = chosen.id
            conversation.pendingConfirmation = String(result.confirmation_id)
            conversation.awaitingExtra = false
            reply = `From ${exact.name}, I added ${chosen.name} (matching your profile). Total ₹${preview.total}, ETA ${preview.etaMinutes} minutes. Say yes to place the order.`
          }
        }
      } else if (quantityMatch && !food && previous && !swap) {
        const quantity = Number(quantityMatch[1]) || numbers[quantityMatch[1]]
        await call('add_to_cart', { dish_id: previous.id, quantity, mode: 'set' })
        const result = await call('preview_order', {})
        const preview = result.preview as CartPreview
        conversation.pendingConfirmation = String(result.confirmation_id)
        conversation.awaitingExtra = false
        reply = `Updated to ${quantity} × ${previous.name}. Total ₹${preview.total}. Say yes to place the order.`
      } else if (!food && !cuisine && !generic && !swap && !conversation.pendingRequest) {
        conversation.pendingRequest = text
        reply = 'What kind of food would you like, such as dosa, paneer or biryani?'
      } else {
        const request = [conversation.pendingRequest, text].filter(Boolean).join(' ')
        const requestLower = request.toLowerCase()
        const target = food ?? foods.find((f) => new RegExp(`\\b${f}\\b`).test(
          requestLower.replace(/(?:allergic to|without|no)\s+\w+/g, ''))) ??
          (swap && previous ? foods.find((f) => previous.name.toLowerCase().includes(f)) : undefined)
        if (!target && !cuisine && !generic) {
          conversation.pendingRequest = request
          reply = 'Which dish or food type should I look for?'
        } else {
          const profile: FoodProfile = (await store.state()).profile
          const prior = swap ? conversation.constraints : undefined
          const explicitBudget = requestLower.match(/(?:under|below|budget(?: of)?|less than|max(?:imum)?)\s*(?:₹|rs\.?|inr)?\s*(\d+)(?!\d|\s*min)/)?.[1]
          const budget = Number(explicitBudget ?? prior?.maxTotal ?? profile.budget)
          const eta = Number(requestLower.match(/(?:within|under|in|by)\s*(\d+)\s*(?:min|mins|minute|minutes)/)?.[1] ?? prior?.maxEta ?? 0)
          const excluded = ['peanut', 'dairy', 'egg', 'gluten', 'shellfish', 'soy', 'tree_nut']
            .filter((a) => {
              const name = a.replace('_', '[- ]?')
              return new RegExp(`(?:no |without |allergic to )${name}s?\\b|\\b${name}s?[- ]free`).test(requestLower)
            })
          for (const allergen of prior?.excluded ?? []) if (!excluded.includes(allergen)) excluded.push(allergen as typeof excluded[number])
          const explicitNonveg = /\b(non[ -]?veg|non[ -]?vegetarian|nonveg)\b/.test(requestLower)
          const veg = !!prior?.veg || /\b(veg|vegetarian|jain)\b/.test(requestLower.replace(/\bnon[ -]?(?:veg|vegetarian)\b/g, '')) || profile.diet === 'veg' || profile.diet === 'jain'
          const city = Object.keys(cityCentres).find((name) => requestLower.includes(name.toLowerCase())) ?? profile.city
          if (city !== profile.city) throw new Error(`Your delivery profile is set to ${profile.city}. Update it to ${city} before ordering there.`)
          const requestedQuantity = requestLower.match(/\b(?:order|for|give me)\s+(\d+|one|two|three|four|five)\b/)?.[1]
          const count = requestedQuantity ? Number(requestedQuantity) || numbers[requestedQuantity] : 1
          const requestedFoods = foods.filter((f) => new RegExp(`\\b${f}\\b`).test(requestLower
            .replace(/(?:allergic to|without|no)\s+\w+/g, '')))
          conversation.constraints = { maxTotal: budget, excluded, veg, jain: /\bjain\b/.test(requestLower),
            maxEta: eta, spicy: /\bspicy\b/.test(requestLower) && !swap }
          const search = await call('search_restaurants', { city, max_price: budget, max_eta: eta || undefined, veg, cuisine })
          const restaurants = search.restaurants as { id: string }[]
          let candidates: Dish[] = []
          const relevant = restaurants.filter((r) => catalogue.dishes.some((d) =>
            d.restaurant_id === r.id && (!target || d.name.toLowerCase().includes(target)) &&
            (swap || requestedFoods.every((f) => d.name.toLowerCase().includes(f))) &&
            !dishRestriction(d, profile) && !d.allergens.some((a) => excluded.includes(a)) &&
            (!veg || d.veg_type === 'veg') && (!/\bjain\b/.test(requestLower) || d.jain_friendly) &&
            (!explicitNonveg || d.veg_type === 'nonveg') &&
            (!/\bspicy\b/.test(requestLower) || swap || d.spice_level >= 4) &&
            (!eta || deliveryEta(d.prep_minutes, catalogue.restaurants.find((item) => item.id === r.id)!,
              cityCentres[profile.city] ?? cityCentres[catalogue.restaurants.find((item) => item.id === r.id)!.city]) <= eta) &&
            (d.price * count + 34 <= budget || (!explicitBudget && d.price * count + 34 > 2000))))
          for (const restaurant of relevant.slice(0, 4)) {
            const menu = await call('get_menu', { restaurant_id: restaurant.id })
            candidates.push(...(menu.dishes as Dish[]).filter((d) => !target || d.name.toLowerCase().includes(target)))
          }
          candidates = candidates.filter((d) => {
            const restaurant = catalogue.restaurants.find((r) => r.id === d.restaurant_id)!
            return (!eta || deliveryEta(d.prep_minutes, restaurant, cityCentres[profile.city] ?? cityCentres[restaurant.city]) <= eta)
          }).filter((d) => !dishRestriction(d, profile) &&
            (swap || requestedFoods.every((f) => d.name.toLowerCase().includes(f))) &&
            (!veg || d.veg_type === 'veg') && (!/\bjain\b/.test(requestLower) || d.jain_friendly) &&
            (!explicitNonveg || d.veg_type === 'nonveg') &&
            !d.allergens.some((a) => excluded.includes(a)) &&
            (d.price * count + 34 <= budget || (!explicitBudget && d.price * count + 34 > 2000)) &&
            (!/\bspicy\b/.test(requestLower) || swap || d.spice_level >= 4) &&
            (!swap || !previous || (d.restaurant_id === previous.restaurant_id && d.spice_level < previous.spice_level)))
          candidates.sort((a, b) => b.rating - a.rating || a.price - b.price)
          const chosen = candidates[0]
          if (!chosen) {
            reply = 'I could not find a matching dish within those constraints. Would you like to change the food type or budget?'
          } else {
            const cart = (await store.state()).cart
            if (cart.restaurantId && cart.restaurantId !== chosen.restaurant_id) {
              reply = 'Your cart contains another restaurant. Please clear it first if you want to switch.'
            } else {
              const quantity = swap && previous ? cart.items.find((i) => i.dishId === previous.id)?.quantity ?? 1 : 1
              const finalCount = requestedQuantity ? count : quantity
              if (!explicitBudget && chosen.price * finalCount + 34 > 2000) conversation.constraints.maxTotal = chosen.price * finalCount + 34
              if (swap && previous) await call('add_to_cart', { dish_id: previous.id, quantity: 0, mode: 'set' })
              await call('add_to_cart', { dish_id: chosen.id, quantity: finalCount, mode: 'set' })
              const result = await call('preview_order', {})
              const preview = result.preview as CartPreview
              conversation.lastDishId = chosen.id
              conversation.pendingConfirmation = String(result.confirmation_id)
              conversation.awaitingExtra = false
              conversation.pendingRequest = undefined
              reply = `Your cart has ${chosen.name}. Total ₹${preview.total}, ETA ${preview.etaMinutes} minutes. Say yes to place the order.`
            }
          }
        }
      }
    }
  } catch (error) {
    reply = error instanceof Error ? error.message : 'I could not complete that request.'
    conversation.pendingConfirmation = undefined
    conversation.awaitingExtra = false
  }
  conversation.messages.push({ role: 'user', text }, { role: 'genie', text: reply, steps })
  await store.saveConversation(conversation)
  return conversation.messages.at(-1)!
}

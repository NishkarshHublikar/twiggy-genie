export interface Restaurant {
  id: string
  name: string
  city: string
  cuisine: string
  description: string
  lat: number
  lng: number
  rating: number
  open_hours: string
  is_open: boolean
  price_band: number
}

export interface Dish {
  id: string
  restaurant_id: string
  name: string
  veg_type: 'veg' | 'egg' | 'nonveg'
  jain_friendly: boolean
  spice_level: number
  allergens: string[]
  price: number
  prep_minutes: number
  rating: number
}

export interface Catalogue {
  restaurants: Restaurant[]
  dishes: Dish[]
}

export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg'

export interface FoodProfile {
  address: string
  city: string
  diet: Diet
  allergens: string[]
  budget: number
}

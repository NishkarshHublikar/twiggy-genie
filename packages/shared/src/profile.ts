import type { Diet, FoodProfile } from './types.ts'

export const profileCities = ['Bengaluru', 'Chennai', 'Delhi', 'Hyderabad', 'Mumbai', 'Pune'] as const
export const profileAllergens = ['dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut'] as const
export const dietOptions: { value: Diet; label: string }[] = [
  { value: 'veg', label: 'Vegetarian' },
  { value: 'jain', label: 'Jain' },
  { value: 'eggetarian', label: 'Eggetarian' },
  { value: 'nonveg', label: 'Non-vegetarian' },
]

export function defaultProfile(): FoodProfile {
  return { address: '', city: 'Bengaluru', diet: 'veg', allergens: [], budget: 500 }
}

export function profileErrors(profile: FoodProfile): string[] {
  const errors: string[] = []
  if (!profile.address.trim()) errors.push('Enter a delivery address.')
  if (!profileCities.some((city) => city === profile.city)) errors.push('Choose a supported city.')
  if (!dietOptions.some((diet) => diet.value === profile.diet)) errors.push('Choose a diet.')
  if (!Number.isFinite(profile.budget) || profile.budget < 1) errors.push('Enter a budget of at least ₹1.')
  if (!Array.isArray(profile.allergens) || profile.allergens.some((a) => !profileAllergens.some((item) => item === a))) {
    errors.push('Choose allergens from the list.')
  }
  return errors
}

export function readSavedProfile(value: string | null): FoodProfile {
  if (!value) return defaultProfile()
  try {
    const profile = JSON.parse(value) as FoodProfile
    if (typeof profile.address !== 'string' || typeof profile.city !== 'string' ||
      typeof profile.diet !== 'string' || profileErrors(profile).length) return defaultProfile()
    return profile
  } catch {
    return defaultProfile()
  }
}

import type { Cart, DemoOrder } from '../../../packages/shared/src/cart'
import type { Conversation } from '../../../packages/shared/src/chat'
import type { FoodProfile } from '../../../packages/shared/src/types'

export interface DemoState {
  cart: Cart
  profile: FoodProfile
  version: number
  orders: DemoOrder[]
  conversation: Conversation
  provider: 'rules' | 'openai'
}

export async function demoRequest<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch('/api/demo/' + path, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error ?? 'The demo request failed.')
  return result as T
}

export function demoTool<T>(name: string, args: unknown = {}): Promise<T> {
  return demoRequest<T>('tools', { name, arguments: args })
}

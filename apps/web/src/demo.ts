import type { Cart, DemoOrder } from '../../../packages/shared/src/cart'
import type { Conversation } from '../../../packages/shared/src/chat'
import type { FoodProfile } from '../../../packages/shared/src/types'

export interface AccountUser {
  id: string
  email: string
  name: string
  isEval: boolean
  createdAt: number
}

export interface DemoState {
  cart: Cart
  profile: FoodProfile
  version: number
  orders: DemoOrder[]
  conversation: Conversation
  provider: 'rules' | 'gemini'
  user: AccountUser | null
  authKind: 'demo' | 'session' | 'eval'
  mcpUrl?: string
}

async function apiFetch<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options)
  const result = await response.json()
  if (!response.ok) throw new Error(result.error ?? 'The request failed.')
  return result as T
}

export function demoRequest<T>(path: string, body?: unknown): Promise<T> {
  return apiFetch<T>('/api/demo/' + path, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
}

export function demoTool<T>(name: string, args: unknown = {}): Promise<T> {
  return demoRequest<T>('tools', { name, arguments: args })
}

export function authRequest<T>(path: string, body?: unknown): Promise<T> {
  return apiFetch<T>('/api/auth/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

export interface EvalTokenResponse {
  token: string
  token_type: 'Bearer'
  expires_at: number
  label: string
  user_id: string
  mcp_url: string
}

export function issueEvalToken(label = 'mcp-client'): Promise<EvalTokenResponse> {
  return apiFetch<EvalTokenResponse>('/api/eval/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ label, fresh: false }),
  })
}

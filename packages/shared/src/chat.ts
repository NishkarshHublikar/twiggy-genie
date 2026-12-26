export interface ToolStep { name: string; detail: string }
export interface ChatMessage { role: 'user' | 'genie'; text: string; steps?: ToolStep[] }
export interface Conversation {
  messages: ChatMessage[]
  pendingConfirmation?: string
  awaitingExtra?: boolean
  lastDishId?: string
  pendingRequest?: string
  constraints?: { maxTotal: number; excluded: string[]; veg: boolean; nonveg?: boolean; jain: boolean; maxEta: number; spicy: boolean }
}

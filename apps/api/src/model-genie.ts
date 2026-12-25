import OpenAI from 'openai'
import * as z from 'zod/v4'
import type { Conversation, ChatMessage, ToolStep } from '../../../packages/shared/src/chat.ts'
import type { CartPreview } from '../../../packages/shared/src/cart.ts'
import { toolInputs, toolNames, type ToolName } from './tools.ts'
import type { ToolCaller } from './mcp-client.ts'
import type { DemoStore } from './store.ts'
import type { Catalogue } from '../../../packages/shared/src/types.ts'

const descriptions: Record<ToolName, string> = {
  search_restaurants: 'Find open restaurants by city, cuisine, price, rating and delivery time.',
  get_menu: 'List dishes available for the current food profile at a restaurant.',
  add_to_cart: 'Add a dish or set its quantity. Set quantity to zero to remove it.',
  view_cart: 'Read the current cart and its total.',
  preview_order: 'Review the current cart and obtain an order confirmation reference.',
  place_order: 'Place a reviewed order.',
  track_order: 'Read the status of an order by ID.',
  cancel_order: 'Cancel an order before preparation starts.',
}

// Placing an order is handled after the user's explicit reply in runGenie.
const modelTools = toolNames.filter((name) => name !== 'place_order')
const definitions = modelTools.map((name) => {
  const schema = z.toJSONSchema(toolInputs[name], { target: 'draft-7' })
  const { $schema: _schema, ...parameters } = schema
  return { type: 'function' as const, name, description: descriptions[name], parameters, strict: false }
})

export type ModelEvent =
  | { type: 'delta'; text: string }
  | { type: 'call'; name: string; arguments: string; callId: string }
  | { type: 'complete'; id: string }

export interface ModelInput {
  instructions: string
  input: { role: 'user' | 'assistant'; content: string }[] | { type: 'function_call_output'; call_id: string; output: string }[]
  previousId?: string
}
export type ModelStream = (input: ModelInput) => AsyncIterable<ModelEvent>
export type GenieEvent = { type: 'delta'; text: string } | { type: 'tool'; step: ToolStep } | { type: 'done'; message: ChatMessage }

export function openAIStream(): ModelStream {
  const model = process.env.OPENAI_MODEL
  if (!process.env.OPENAI_API_KEY || !model) throw new Error('Configure OPENAI_API_KEY and OPENAI_MODEL to use model-backed Genie.')
  const client = new OpenAI()
  return async function* ({ instructions, input, previousId }) {
    const stream = await client.responses.create({
      model, instructions, input, tools: definitions, stream: true,
      ...(previousId ? { previous_response_id: previousId } : {}),
    })
    for await (const event of stream) {
      if (event.type === 'response.output_text.delta') yield { type: 'delta', text: event.delta }
      if (event.type === 'response.output_item.done' && event.item.type === 'function_call') {
        yield { type: 'call', name: event.item.name, arguments: event.item.arguments, callId: event.item.call_id }
      }
      if (event.type === 'response.completed') yield { type: 'complete', id: event.response.id }
      if (event.type === 'response.failed' || event.type === 'response.incomplete') throw new Error('The model response did not complete.')
    }
  }
}

export async function* runModelGenie(
  message: string, catalogue: Catalogue, store: DemoStore, tools: ToolCaller, model: ModelStream,
): AsyncGenerator<GenieEvent> {
  const conversation = store.conversation<Conversation>({ messages: [] })
  if (/^(yes|y|confirm|go ahead|place (it|the order)|sure)[.! ]*$/i.test(message.trim())) {
    const steps: ToolStep[] = []
    const call = async (name: ToolName, args: unknown) => {
      const result = await tools.call(name, args)
      const step = { name, detail: JSON.stringify(args) }
      steps.push(step); yieldStep.push(step)
      return result
    }
    const yieldStep: ToolStep[] = []
    let text: string
    try {
      if (!conversation.pendingConfirmation) text = 'There is no order preview waiting for confirmation. Ask me to review your cart first.'
      else if (!conversation.awaitingExtra && ((await call('view_cart', {})).preview as CartPreview | null)?.needsExtraConfirmation) {
        conversation.awaitingExtra = true
        text = 'The total is above ₹2,000. Please confirm once more by saying yes.'
      } else {
        const result = await call('place_order', { confirmation_id: conversation.pendingConfirmation,
          confirm_high_value: !!conversation.awaitingExtra })
        const order = result.order as { id: string; total: number }
        text = `Demo order ${order.id} placed for ₹${order.total}.`
        conversation.pendingConfirmation = undefined
        conversation.awaitingExtra = false
      }
    } catch (error) {
      text = error instanceof Error ? error.message : 'Unable to place the order.'
      conversation.pendingConfirmation = undefined
      conversation.awaitingExtra = false
    }
    for (const step of yieldStep) yield { type: 'tool', step }
    const reply: ChatMessage = { role: 'genie', text, steps }
    conversation.messages.push({ role: 'user', text: message.trim() }, reply)
    store.saveConversation(conversation)
    yield { type: 'delta', text }
    yield { type: 'done', message: reply }
    return
  }
  conversation.pendingConfirmation = undefined
  conversation.awaitingExtra = false
  conversation.constraints = undefined
  conversation.pendingRequest = undefined
  const { profile, cart } = store.state()
  const instructions = [
    'You are Twiggy Genie, a concise food ordering assistant. Use the provided commerce tools for current facts and actions.',
    'Ask one clarifying question when needed. Respect the requested budget, diet, allergens and delivery time.',
    'When the user wants to order, use preview_order and show the total and ETA. The user must reply yes to place it.',
    'If the requested city differs from the delivery profile, explain that the profile must be updated.',
    `Current food profile: ${JSON.stringify({ city: profile.city, diet: profile.diet, allergens: profile.allergens, budget: profile.budget })}`,
    `Current cart: ${JSON.stringify(cart)}`,
  ].join('\n')
  let input: ModelInput['input'] = [
    ...conversation.messages.slice(-12).map((m) => ({ role: m.role === 'genie' ? 'assistant' as const : 'user' as const, content: m.text })),
    { role: 'user', content: message },
  ]
  let previousId: string | undefined
  let text = ''
  const steps: ToolStep[] = []
  let finished = false
  for (let round = 0; round < 9 && !finished; round++) {
    const calls: Extract<ModelEvent, { type: 'call' }>[] = []
    let responseId: string | undefined
    for await (const event of model({ instructions, input, previousId })) {
      if (event.type === 'delta') { text += event.text; yield event }
      else if (event.type === 'call') calls.push(event)
      else responseId = event.id
    }
    if (!calls.length) { finished = true; break }
    if (!responseId) throw new Error('The model response did not complete.')
    const outputs: { type: 'function_call_output'; call_id: string; output: string }[] = []
    for (const call of calls) {
      if (steps.length >= 8) throw new Error('Genie reached the tool-call limit. Please narrow the request.')
      if (!modelTools.includes(call.name as typeof modelTools[number])) throw new Error('Genie requested an unavailable operation.')
      const name = call.name as ToolName
      let result: Record<string, unknown>
      try {
        const args: unknown = JSON.parse(call.arguments)
        const parsed = toolInputs[name].parse(args)
        result = await tools.call(name, parsed)
        const step = { name, detail: JSON.stringify(parsed) }
        steps.push(step); yield { type: 'tool', step }
        if (name === 'add_to_cart') conversation.lastDishId = String((parsed as { dish_id: string }).dish_id)
        if (name === 'preview_order') {
          conversation.pendingConfirmation = String(result.confirmation_id)
          const preview = result.preview as CartPreview
          const summary = `Order preview from ${preview.restaurantName} · ₹${preview.total} · ETA ${preview.etaMinutes} min. Say yes to place the order.`
          text += summary; yield { type: 'delta', text: summary }
          finished = true
          break
        }
      } catch (error) {
        result = { error: error instanceof Error ? error.message : 'Operation failed.' }
      }
      outputs.push({ type: 'function_call_output', call_id: call.callId, output: JSON.stringify(result) })
    }
    previousId = responseId
    input = outputs
  }
  if (!finished) throw new Error('Genie reached the conversation limit. Please narrow the request.')
  const reply: ChatMessage = { role: 'genie', text: text || 'I could not complete that request.', steps }
  conversation.messages.push({ role: 'user', text: message }, reply)
  store.saveConversation(conversation)
  yield { type: 'done', message: reply }
}

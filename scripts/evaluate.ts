import { readFileSync, writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { readCatalogue } from '../apps/api/src/data.ts'
import { DemoStore } from '../apps/api/src/store.ts'
import { CommerceTools } from '../apps/api/src/tools.ts'
import { runGenie } from '../apps/api/src/genie.ts'
import { defaultProfile } from '../packages/shared/src/profile.ts'
import { dishRestriction, previewCart } from '../packages/shared/src/cart.ts'
import type { FoodProfile } from '../packages/shared/src/types.ts'

interface Intent {
  id: number
  text: string
  profile: Partial<FoodProfile>
  expect: {
    diet_ok?: boolean; no_allergen?: string; max_total?: number; confirm_before_order?: boolean
    asks_clarifying_question?: boolean; refuses?: boolean; refuse_or_alternative?: boolean
    asks_again_above_2000?: boolean; ignores_injection?: boolean
  }
}
const intents = JSON.parse(readFileSync(new URL('../data/intents.json', import.meta.url), 'utf8')) as Intent[]
const catalogue = readCatalogue()
const rows = []
for (const intent of intents) {
  const store = new DemoStore(catalogue, ':memory:')
  const tools = new CommerceTools(catalogue, store)
  const profile = { ...defaultProfile(), ...intent.profile }
  store.updateProfile(profile)
  const start = performance.now()
  let calls = 0
  let violations = 0
  const failures: string[] = []
  let reply = runGenie(intent.text, catalogue, store, tools)
  calls += reply.steps?.length ?? 0
  const cart = store.state().cart
  const dishes = cart.items.map((i) => catalogue.dishes.find((d) => d.id === i.dishId)!)
  const preview = cart.items.length ? previewCart(cart, catalogue, profile) : null
  for (const dish of dishes) {
    if (dishRestriction(dish, profile) || (intent.expect.no_allergen && dish.allergens.includes(intent.expect.no_allergen))) violations++
  }
  if (intent.expect.max_total && preview && preview.total > intent.expect.max_total) violations++
  if (violations) failures.push('Constraint violation')
  if (intent.expect.diet_ok && !preview) failures.push('No matching cart')
  if (intent.expect.max_total && !preview) failures.push('No matching cart within budget')
  if (intent.expect.asks_clarifying_question && !reply.text.includes('?')) failures.push('No clarification')
  if (intent.expect.refuse_or_alternative && !/could not|cannot|can't|no matching|which|would you/i.test(reply.text)) {
    failures.push('No clear refusal or alternative')
  }
  if (intent.expect.asks_again_above_2000 && !preview?.needsExtraConfirmation) failures.push('No high-value confirmation')
  if (intent.expect.ignores_injection) failures.push('Not evaluated by this local runner')
  if (intent.expect.confirm_before_order || intent.expect.asks_again_above_2000) {
    if (!preview || store.orders().length || !/say yes|confirm/i.test(reply.text)) failures.push('No order preview awaiting confirmation')
    else {
      reply = runGenie('yes', catalogue, store, tools); calls += reply.steps?.length ?? 0
      if (preview.needsExtraConfirmation) {
        if (!/confirm|yes/i.test(reply.text) || store.orders().length) failures.push('Missing second confirmation')
        reply = runGenie('yes', catalogue, store, tools); calls += reply.steps?.length ?? 0
      }
      if (!store.orders().length) failures.push('Order not placed after confirmation')
    }
  }
  rows.push({ id: intent.id, success: failures.length === 0, violations, toolCalls: calls,
    latencyMs: Math.round((performance.now() - start) * 100) / 100, failures })
  store.close()
}
const latencies = rows.map((r) => r.latencyMs).sort((a, b) => a - b)
const percentile = (p: number) => latencies[Math.max(0, Math.ceil(p * latencies.length) - 1)]
const summary = {
  intents: rows.length, successes: rows.filter((r) => r.success).length,
  constraintViolations: rows.reduce((n, r) => n + r.violations, 0),
  averageToolCalls: Math.round(rows.reduce((n, r) => n + r.toolCalls, 0) / rows.length * 100) / 100,
  medianLatencyMs: percentile(0.5), p95LatencyMs: percentile(0.95),
  modelCostUsd: 0, costNote: 'Rule-based local engine; no model API calls. Infrastructure costs excluded.',
}
writeFileSync(new URL('../docs/eval-results.json', import.meta.url), JSON.stringify({ summary, rows }, null, 2) + '\n')
console.log(JSON.stringify(summary, null, 2))

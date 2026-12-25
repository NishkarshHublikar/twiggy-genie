import test from 'node:test'
import assert from 'node:assert/strict'
import { createGeminiStream } from '../apps/api/src/model-genie.ts'

test('Gemini preserves function-call parts and returns matching tool results', async () => {
  let round = 0
  const model = createGeminiStream(async (params) => {
    const current = round++
    if (current === 0) {
      assert.equal(params.config.tools[0].functionDeclarations.length, 7)
      return (async function* () {
        yield { candidates: [{ content: { role: 'model', parts: [
          { functionCall: { name: 'view_cart', id: 'provider-id', args: {} }, thoughtSignature: 'signature' },
        ] }, finishReason: 'STOP' }] }
      })()
    }
    assert.equal(params.contents[1].parts?.[0].thoughtSignature, 'signature')
    assert.deepEqual(params.contents[2].parts?.[0].functionResponse, {
      name: 'view_cart', id: 'provider-id', response: { total: 720 },
    })
    return (async function* () {
      yield { candidates: [{ content: { parts: [{ text: 'private', thought: true }, { text: 'Total ₹720' }] }, finishReason: 'STOP' }] }
    })()
  }, 'test-model')
  const first = []
  for await (const event of model({ instructions: 'test', input: [{ role: 'user', content: 'Cart?' }] })) first.push(event)
  const call = first.find((event) => event.type === 'call')
  const complete = first.find((event) => event.type === 'complete')
  assert.ok(call?.type === 'call' && complete?.type === 'complete')
  const second = []
  for await (const event of model({ instructions: 'test', previousId: complete.id,
    input: [{ type: 'function_call_output', call_id: call.callId, output: '{"total":720}' }] })) second.push(event)
  assert.deepEqual(second.filter((event) => event.type === 'delta'), [{ type: 'delta', text: 'Total ₹720' }])
})

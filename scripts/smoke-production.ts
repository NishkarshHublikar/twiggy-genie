import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'

const evalSecret = 'smoke-eval-secret-' + Date.now()
const child = spawn(process.execPath, ['scripts/start.ts'], {
  env: { ...process.env, PORT: '0', TWIGGY_DEMO_DB: ':memory:', GENIE_PROVIDER: 'rules', EVAL_TOKEN_SECRET: evalSecret },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const timeout = setTimeout(() => child.kill(), 20000)
try {
  const port = await new Promise<number>((resolve, reject) => {
    let output = ''
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString()
      const match = output.match(/listening on port (\d+)/)
      if (match) resolve(Number(match[1]))
    })
    child.once('error', reject)
    child.once('exit', () => reject(new Error('Production process exited before startup.')))
  })
  const base = `http://127.0.0.1:${port}`
  const page = await fetch(base)
  assert.equal(page.status, 200)
  const html = await page.text()
  const asset = html.match(/src="(\/assets\/[^"]+)"/)?.[1]
  assert.ok(asset, 'Built JavaScript asset is present')
  const assetRes = await fetch(base + asset)
  assert.equal(assetRes.status, 200)
  assert.match(assetRes.headers.get('cache-control') ?? '', /immutable/)
  const spaFallback = await fetch(base + '/login')
  assert.equal(spaFallback.status, 200)
  assert.match(spaFallback.headers.get('content-type') ?? '', /text\/html/)
  assert.deepEqual(await (await fetch(base + '/api/health')).json(), { status: 'ok' })

  // Auth & isolated profile check
  const signup = await fetch(base + '/api/auth/signup', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Smoke User', email: 'smoke@example.com', password: 'password123',
      profile: { address: '1 Test Street, Bengaluru', city: 'Bengaluru', diet: 'veg', allergens: [], budget: 500 },
    }),
  })
  assert.equal(signup.status, 201)

  // Remote MCP auth enforcement + eval token contract
  assert.equal((await fetch(base + '/mcp', { method: 'POST' })).status, 401)
  const minted = await fetch(base + '/api/eval/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Eval-Secret': evalSecret },
    body: JSON.stringify({ label: 'smoke', profile: { city: 'Bengaluru', diet: 'veg', allergens: [], budget: 500 } }),
  })
  assert.equal(minted.status, 201)
  const { token } = await minted.json() as { token: string }
  const client = new Client({ name: 'smoke-mcp-client', version: '1.0.0' })
  const transport = new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  })
  await client.connect(transport)
  try {
    const tools = await client.listTools()
    assert.equal(tools.tools.length, 8)
  } finally {
    await client.close()
  }
  console.log('Production page, asset, API, auth, eval-token and remote MCP checks passed.')
} finally {
  clearTimeout(timeout)
  if (child.exitCode === null) {
    const closed = once(child, 'close')
    child.kill()
    await closed
  }
}

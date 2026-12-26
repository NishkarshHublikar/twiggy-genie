import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'

const child = spawn(process.execPath, ['scripts/start.ts'], {
  env: { ...process.env, PORT: '0', TWIGGY_DEMO_DB: ':memory:', GENIE_PROVIDER: 'rules' },
  stdio: ['ignore', 'pipe', 'inherit'],
})
const timeout = setTimeout(() => child.kill(), 15000)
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
  assert.equal((await fetch(base + asset)).status, 200)
  assert.deepEqual(await (await fetch(base + '/api/health')).json(), { status: 'ok' })
  console.log('Production page, asset and API checks passed.')
} finally {
  clearTimeout(timeout)
  if (child.exitCode === null) {
    const closed = once(child, 'close')
    child.kill()
    await closed
  }
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'

test('local MCP client lists the eight tools and searches the catalogue', async () => {
  const client = new Client({ name: 'twiggy-test', version: '1.0.0' })
  const transport = new StdioClientTransport({
    command: process.execPath, args: ['apps/api/src/mcp-stdio.ts'],
    env: { ...process.env, TWIGGY_DEMO_DB: ':memory:' }, stderr: 'pipe',
  })
  await client.connect(transport)
  try {
    const list = await client.listTools()
    assert.equal(list.tools.length, 8)
    const result = await client.callTool({ name: 'search_restaurants', arguments: { city: 'Pune' } })
    assert.ok(!result.isError)
    assert.ok(result.structuredContent)
  } finally { await client.close() }
})

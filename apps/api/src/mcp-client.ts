import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { createMcpServer } from './mcp.ts'
import type { CommerceTools, ToolName } from './tools.ts'

export interface ToolCaller {
  call(name: ToolName, input: unknown): Promise<Record<string, unknown>> | Record<string, unknown>
}

export async function connectCommerceMcp(tools: CommerceTools) {
  const server = createMcpServer(tools)
  const client = new Client({ name: 'twiggy-genie', version: '0.1.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  return {
    async call(name: ToolName, input: unknown): Promise<Record<string, unknown>> {
      const result = await client.callTool({ name, arguments: input as Record<string, unknown> })
      if (result.isError) {
        const text = result.content?.find((item) => item.type === 'text')
        throw new Error(text?.type === 'text' ? text.text : 'Commerce operation failed.')
      }
      if (!result.structuredContent || typeof result.structuredContent !== 'object' || Array.isArray(result.structuredContent)) {
        throw new Error('Commerce operation returned no result.')
      }
      return result.structuredContent as Record<string, unknown>
    },
    async close() { await client.close(); await server.close() },
  }
}

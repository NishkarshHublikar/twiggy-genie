import { McpServer } from '@modelcontextprotocol/server'
import { CommerceTools, toolInputs, toolNames, toolOutputs } from './tools.ts'

export function createMcpServer(tools: CommerceTools) {
  const server = new McpServer({ name: 'twiggy-genie-local', version: '0.1.0' })
  for (const name of toolNames) {
    server.registerTool(name, {
      description: `Twiggy local demo commerce operation · ${name.replaceAll('_', ' ')}`,
      inputSchema: toolInputs[name],
      outputSchema: toolOutputs[name],
    }, async (args: unknown) => {
      try {
        const result = toolOutputs[name].parse(tools.call(name, args))
        return { content: [{ type: 'text' as const, text: JSON.stringify(result) }], structuredContent: result }
      } catch (error) {
        return { isError: true, content: [{ type: 'text' as const, text: error instanceof Error ? error.message : 'Operation failed.' }] }
      }
    })
  }
  return server
}

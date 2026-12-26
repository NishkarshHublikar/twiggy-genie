import type { IncomingMessage, ServerResponse } from 'node:http'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server'
import { createMcpServer } from './mcp.ts'
import type { CommerceTools } from './tools.ts'

async function readRawBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > 256_000) throw new Error('Request is too large.')
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

function toWebRequest(request: IncomingMessage, body: Buffer): Request {
  const protocol = request.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'
  const host = request.headers.host ?? '127.0.0.1'
  const url = `${protocol}://${host}${request.url ?? '/mcp'}`
  const headers = new Headers()
  for (const [key, value] of Object.entries(request.headers)) {
    if (value === undefined) continue
    if (Array.isArray(value)) for (const item of value) headers.append(key, item)
    else headers.set(key, value)
  }
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD' && body.length > 0
  return new Request(url, {
    method: request.method ?? 'POST',
    headers,
    body: hasBody ? new Uint8Array(body) : undefined,
  })
}

export async function handleMcpHttpRequest(
  request: IncomingMessage,
  response: ServerResponse,
  tools: CommerceTools,
) {
  const server = createMcpServer(tools, 'twiggy-genie-mcp')
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  try {
    const body = await readRawBody(request)
    const webRequest = toWebRequest(request, body)
    await server.connect(transport)
    const webResponse = await transport.handleRequest(webRequest)
    const headers: Record<string, string> = {}
    webResponse.headers.forEach((value, key) => { headers[key] = value })
    response.writeHead(webResponse.status, headers)
    if (webResponse.body) {
      const reader = webResponse.body.getReader()
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          response.write(value)
        }
      } finally {
        reader.releaseLock()
      }
    }
    response.end()
  } catch (error) {
    if (!response.headersSent) {
      response.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : 'MCP request failed.' }))
    } else {
      response.end()
    }
  } finally {
    await transport.close().catch(() => {})
    await server.close().catch(() => {})
  }
}

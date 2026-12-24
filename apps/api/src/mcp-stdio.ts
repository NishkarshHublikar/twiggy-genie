import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { readCatalogue } from './data.ts'
import { DemoStore } from './store.ts'
import { CommerceTools } from './tools.ts'
import { createMcpServer } from './mcp.ts'

const catalogue = readCatalogue()
const store = new DemoStore(catalogue)
const server = createMcpServer(new CommerceTools(catalogue, store))
await server.connect(new StdioServerTransport())

import { StdioServerTransport } from '@modelcontextprotocol/server/stdio'
import { readCatalogue } from './data.ts'
import { DEMO_USER_ID, DemoStore } from './store.ts'
import { CommerceTools } from './tools.ts'
import { createMcpServer } from './mcp.ts'

const catalogue = readCatalogue()
const store = new DemoStore(catalogue)
await store.init()
const userId = process.env.TWIGGY_USER_ID || DEMO_USER_ID
const server = createMcpServer(new CommerceTools(catalogue, store.forUser(userId)), 'twiggy-genie-local')
await server.connect(new StdioServerTransport())

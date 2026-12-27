import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createCatalogueServer } from './app.ts'

if (existsSync('.env')) process.loadEnvFile('.env')

const port = Number(process.env.PORT ?? 3001)
const host = process.env.HOST ?? '0.0.0.0'
const webRoot = process.env.NODE_ENV === 'production'
  ? fileURLToPath(new URL('../../web/dist/', import.meta.url)) : undefined
const server = createCatalogueServer(undefined, { webRoot })
await server.ready()
console.log(`Twiggy storage mode: ${server.storageMode}`)
server.listen(port, host, () => {
  const address = server.address()
  console.log(`Twiggy listening on port ${typeof address === 'object' && address ? address.port : port}`)
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(1), 5000).unref()
  })
}

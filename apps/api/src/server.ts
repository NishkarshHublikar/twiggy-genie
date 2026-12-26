import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createCatalogueServer } from './app.ts'

if (existsSync('.env')) process.loadEnvFile('.env')

const port = Number(process.env.PORT ?? 3001)
const webRoot = process.env.NODE_ENV === 'production'
  ? fileURLToPath(new URL('../../web/dist/', import.meta.url)) : undefined
const server = createCatalogueServer(undefined, { webRoot })
server.listen(port, () => {
  const address = server.address()
  console.log(`Twiggy listening on port ${typeof address === 'object' && address ? address.port : port}`)
})

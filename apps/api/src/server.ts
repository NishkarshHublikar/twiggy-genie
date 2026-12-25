import { existsSync } from 'node:fs'
import { createCatalogueServer } from './app.ts'

if (existsSync('.env')) process.loadEnvFile('.env')

const port = Number(process.env.PORT ?? 3001)
createCatalogueServer().listen(port, () => console.log(`Twiggy catalogue API listening on http://localhost:${port}`))

import { createCatalogueServer } from './app.ts'

const port = Number(process.env.PORT ?? 3001)
createCatalogueServer().listen(port, () => console.log(`Twiggy catalogue API listening on http://localhost:${port}`))

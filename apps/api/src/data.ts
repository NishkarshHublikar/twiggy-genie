import { readFileSync } from 'node:fs'
import type { Catalogue } from '../../../packages/shared/src/types.ts'

export function readCatalogue(): Catalogue {
  const read = (name: string) => JSON.parse(readFileSync(new URL(`../../../data/${name}.json`, import.meta.url), 'utf8'))
  return { restaurants: read('restaurants'), dishes: read('dishes') }
}

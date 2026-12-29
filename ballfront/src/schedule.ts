import { world } from './atlas'
import { chronicles } from './chronicle-data'
import type { Chapter } from './chronicle-types'
export const schedule: Chapter[] = chronicles
  .filter((e) => world || e.scope === 'both')
  .sort((a, b) => a.at - b.at)

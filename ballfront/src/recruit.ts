import { stats } from './balance'
import type { Country, Kind } from './contract'
import { maxBatch } from './economy'

export function affordableBatch(c: Pick<Country, 'money' | 'people' | 'oil'>, kind: Kind) {
  const { cost, people, oil } = stats[kind]
  return Math.max(
    0,
    Math.floor(Math.min(maxBatch, c.money / cost, c.people / people, oil ? c.oil / oil : Infinity)),
  )
}

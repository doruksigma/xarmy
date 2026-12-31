import { stats } from './balance'
import { land } from './contract'
import type { Country, Kind, Province, Region } from './contract'

export const maxBatch = 10

export function affordableBatch(c: Pick<Country, 'money' | 'people' | 'oil'>, kind: Kind) {
  const { cost, people, oil } = stats[kind]
  return Math.max(
    0,
    Math.floor(Math.min(maxBatch, c.money / cost, c.people / people, oil ? c.oil / oil : Infinity)),
  )
}

export const isSoldier = (kind: Kind) => (land as readonly Kind[]).includes(kind)

// One shared per-country quota for all deployed units (including embarked
// troops) and all paid orders. This never removes a starting or inherited army.
export function botSlots(c: Pick<Country, 'queue'>, area: number, deployed: number, support = 0) {
  const limit = Math.floor(area / 20)
  for (const job of c.queue) {
    deployed += job.qty
    if (!isSoldier(job.kind)) support += job.qty
  }
  const free = Math.max(0, limit - deployed)
  // Aircraft and ships may use up to a sixth of the total, never extra slots.
  return { free, support: Math.min(free, Math.max(0, Math.floor(limit / 6) - support)) }
}

// Respect the selected site, including its siege warning. When the unit
// requires a different facility, prefer a safe one over a besieged capital.
export function deploymentSite(provinces: Province[], sites: Region[], capital: number, selected?: number) {
  const safe = (r: Region) => !provinces[r.id].attacker
  return (
    sites.find((r) => r.id === selected) ??
    sites.find((r) => r.id === capital && safe(r)) ??
    sites.find(safe) ??
    sites[0]
  )
}

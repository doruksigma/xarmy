import { regions } from './atlas'
import type { Province, Unit } from './contract'

export type Front = { enemy: string; defense: boolean; ids: number[] }
export function compareRisk(provinces: Province[], a: number, b: number) {
  const risk = (id: number) => (regions[id].capital ? 2 : regions[id].city ? 1 : 0)
  return risk(b) - risk(a) || provinces[b].capture! - provinces[a].capture! || a - b
}

// The input is the player's vision projection. Neither old intelligence nor
// the list of declared wars is evidence of a live occupation.
export function frontsFor(provinces: Province[], country: string) {
  const active = new Set<number>()
  for (let id = 0; id < provinces.length; id++) {
    const p = provinces[id]
    if (
      p.visible &&
      p.owner &&
      p.attacker &&
      p.attacker !== p.owner &&
      (p.owner === country || p.attacker === country) &&
      (p.capture ?? 0) > 0
    )
      active.add(id)
  }
  const fronts: Front[] = []
  for (const start of active) {
    const { owner, attacker } = provinces[start]
    active.delete(start)
    const ids = [start]
    for (const id of ids) {
      for (const next of regions[id].neighbors) {
        const p = provinces[next]
        if (active.has(next) && p.owner === owner && p.attacker === attacker) {
          active.delete(next)
          ids.push(next)
        }
      }
    }
    ids.sort((a, b) => compareRisk(provinces, a, b))
    fronts.push({ enemy: owner === country ? attacker! : owner, defense: owner === country, ids })
  }
  const enemies = new Map<string, Front[]>()
  fronts.sort((a, b) => Number(b.defense) - Number(a.defense) || compareRisk(provinces, a.ids[0], b.ids[0]))
  for (const front of fronts) {
    const rows = enemies.get(front.enemy)
    if (rows) rows.push(front)
    else enemies.set(front.enemy, [front])
  }
  return { fronts, enemies }
}

export function cutOff(units: Unit[], country: string) {
  const groups = new Map<number, number[]>()
  for (const u of units) {
    if (u.owner !== country || u.hp <= 0 || u.supplied !== false || u.embarked) continue
    const row = groups.get(u.region)
    if (row) row.push(u.id)
    else groups.set(u.region, [u.id])
  }
  return groups
}

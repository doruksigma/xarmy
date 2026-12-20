import { land, type Game, type Unit } from './contract'

export function landBall(u: Unit) {
  return u.hp > 0 && !u.embarked && (land as readonly string[]).includes(u.kind)
}

/** Stack IDs always refer to a real unit. A delta can deliver an older ID
 * after a newer one, so never infer the leader from insertion order. */
export function stacks(g: Game, country: string): Unit[][] {
  const byID = new Map<number, Unit[]>()
  for (const u of g.units) {
    if (u.owner !== country || !landBall(u)) continue
    const key = u.stack ?? u.id
    const group = byID.get(key)
    if (group) group.push(u)
    else byID.set(key, [u])
  }
  return Array.from(byID.values(), (list) => (list.length > 1 ? list.sort((a, b) => a.id - b.id) : list))
}

// The map, selection panel and authority use the same visible groups. A
// province marker does not change combat positions, unit IDs or front orders.
// Marching soldiers separate visually as they enter different provinces.
// Keep passers-by apart from the garrison and respect deliberate splits.
export function visualStacks(units: Unit[], country?: string) {
  const groups = new Map<string, Unit[]>()
  for (const u of units) {
    if (u.hp <= 0) continue
    const land = landBall(u)
    if (country !== undefined && (u.owner !== country || !land)) continue
    const moving = u.path.length > 0 || u.tx !== undefined
    const marker =
      land && !u.separate ? (moving ? 'march' : 'post') + u.region : land ? (u.stack ?? u.id) : u.id
    const key = u.owner + '/' + marker
    const row = groups.get(key)
    if (row) row.push(u)
    else groups.set(key, [u])
  }
  for (const group of groups.values()) if (group.length > 1) group.sort((a, b) => a.id - b.id)
  return groups.values()
}

export function armyMarkers(g: Game, country: string) {
  return Array.from(visualStacks(g.units, country))
}

// Tactical formations may share a marker without sharing their physical
// path. Address each real column, including subsets selected by commander.
export function columnIds(rows: Unit[][]) {
  const ids = new Set<number>()
  for (const row of rows) for (const u of row) ids.add(u.stack ?? u.id)
  return [...ids]
}

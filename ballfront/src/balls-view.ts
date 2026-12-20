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

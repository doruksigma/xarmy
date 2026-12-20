import type { Game } from '../contract'
import { land } from '../contract'

// A balance of remaining fighting strength in contested districts, not a
// prediction of victory. Only use units sent to this particular player.
export function localBattles(g: Game, country: string) {
  const opponents = new Set(g.wars.flatMap(([a, b]) => (a === country ? [b] : b === country ? [a] : [])))
  const result = new Map<number, number>()
  if (!opponents.size) return result
  const friendly = new Map<number, number>(),
    hostile = new Map<number, number>()
  for (const u of g.units) {
    if (u.embarked || u.hp <= 0 || !land.some((kind) => kind === u.kind)) continue
    const forces = u.owner === country ? friendly : opponents.has(u.owner) ? hostile : null
    if (!forces) continue
    const strength = u.hp * (0.55 + 0.0045 * u.morale)
    forces.set(u.region, (forces.get(u.region) ?? 0) + strength)
  }
  for (const [id, own] of friendly) {
    const enemy = hostile.get(id)
    if (enemy) result.set(id, Math.max(1, Math.min(99, Math.round((100 * own) / (own + enemy)))))
  }
  return result
}

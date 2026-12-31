import type { Game } from '../contract'
import { land } from '../contract'
import { groundRegion } from './region-index'

// A balance of visible fighting strength, never a forecast. The server has
// already removed unseen units and shots from this player's snapshot.
export function localBattles(g: Game, country: string, counts?: Map<string, number>) {
  const opponents = new Set(g.wars.flatMap(([a, b]) => (a === country ? [b] : b === country ? [a] : [])))
  const result = new Map<number, number>()
  if (!opponents.size && !counts) return result
  const friendly = new Map<number, number>(),
    hostile = new Map<number, number>()
  for (const u of g.units) {
    if (u.embarked || u.hp <= 0 || !land.some((kind) => kind === u.kind)) continue
    if (g.provinces[u.region]?.visible === false) continue
    const forces = u.owner === country ? friendly : opponents.has(u.owner) ? hostile : null
    if (!forces) continue
    if (counts) counts.set(u.owner, (counts.get(u.owner) ?? 0) + 1)
    if (!opponents.size) continue
    const strength = u.hp * (0.55 + 0.0045 * u.morale)
    forces.set(u.region, (forces.get(u.region) ?? 0) + strength)
  }
  // A skirmish can start across the border, before any unit crosses it.
  // Only link positions with a visible land shot and opposing ground troops.
  // Multiple salvoes in one district must not multiply its fighting strength.
  if (!opponents.size) return result
  const contacts = new Map<number, Set<number>>()
  for (const s of g.shots) {
    if (!land.some((kind) => kind === s.kind) || g.elapsed - s.time > 1.5 || s.time > g.elapsed) continue
    const a = groundRegion(s.from),
      b = groundRegion(s.to)
    if (a === undefined || b === undefined || a === b) continue
    const [own, other] = friendly.has(a) ? [a, b] : [b, a]
    if (!friendly.has(own) || !hostile.has(other) || friendly.has(other) || hostile.has(own)) continue
    let locations = contacts.get(own)
    if (!locations) contacts.set(own, (locations = new Set()))
    locations.add(other)
  }
  for (const [id, own] of friendly) {
    let enemy = hostile.get(id) ?? 0
    for (const next of contacts.get(id) ?? []) enemy += hostile.get(next)!
    if (enemy) result.set(id, Math.max(1, Math.min(99, Math.round((100 * own) / (own + enemy)))))
  }
  return result
}

type Battles = { seat: string; shares: Map<number, number>; strength: Map<string, number>; active: number[] }
const cache = new WeakMap<Game, Battles>()

// Cache battle labels per snapshot and seat to avoid rescanning the atlas during a drag.
export function battleSnapshot(game: Game, seat: string) {
  const old = cache.get(game)
  if (old?.seat === seat) return old
  const strength = new Map<string, number>()
  const shares = localBattles(game, seat, strength)
  const active: number[] = []
  for (let i = 0; i < game.provinces.length; i++) {
    const p = game.provinces[i]
    if (p.visible === false ? p.estimated : p.capture) active.push(i)
  }
  const data = { seat, shares, strength, active }
  cache.set(game, data)
  return data
}

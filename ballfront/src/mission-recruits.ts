import type { Game } from './contract'
import { economyAction } from './economy'
import { reachable } from './ground-routes'
import { affordableBatch } from './recruit'

// Prefer the staging city. If it is contested, fall back to a barracks
// with a land route to the same front, never to an isolated territory.
export function missionRecruits(g: Game, owner: string, staging: number) {
  const c = g.countries[owner]
  if (!affordableBatch(c, 'infantry') && !affordableBatch(c, 'artillery')) return
  const ready = (id: number) => {
    const p = g.provinces[id]
    return p.owner === owner && !p.attacker && p.build.barracks
  }
  const region = ready(staging) ? staging : [...reachable(g, owner, staging)].find(ready)
  if (region === undefined) return
  const start = g.units.length
  // A gun crew can still be affordable with less than a full infantry unit's manpower.
  for (const kind of ['infantry', 'artillery'] as const) {
    let qty = affordableBatch(c, kind)
    while (qty) {
      if (economyAction(g, owner, { type: 'produce', region, kind, qty })) break
      qty = affordableBatch(c, kind)
    }
  }
  return g.units.slice(start).map((u) => u.id)
}

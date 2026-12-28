import { regions } from './atlas'
import type { Game } from './contract'
import { economyAction } from './economy'
import { reachable } from './ground-routes'
import { affordableBatch, botSlots } from './recruit'

// Only these two belligerents can transfer territory in a scripted operation.
// Recount the map on capture or restore, not every combat tick.
const missionAreas = new WeakMap<Game, { owner: string; captures: number; area: number }>()
function missionArea(g: Game, owner: string) {
  const captures =
    g.countries[owner].stats.captured + g.countries[g.operation?.country ?? 'turkey'].stats.captured
  const previous = missionAreas.get(g)
  if (previous?.owner === owner && previous.captures === captures) return previous.area
  let area = 0
  for (const r of regions) if (r.terrain !== 'sea' && g.provinces[r.id].owner === owner) area++
  missionAreas.set(g, { owner, captures, area })
  return area
}

// Prefer the staging city. If it is contested, fall back to a barracks
// with a land route to the same front, never to an isolated territory.
export function missionRecruits(g: Game, owner: string, staging: number) {
  const c = g.countries[owner]
  if (g.players[owner] || c.fallen) return
  if (!affordableBatch(c, 'infantry') && !affordableBatch(c, 'artillery')) return
  let deployed = 0
  for (const u of g.units) if (u.owner === owner && u.hp > 0) deployed++
  let room = botSlots(c, missionArea(g, owner), deployed).free
  if (!room) return
  const ready = (id: number) => {
    const p = g.provinces[id]
    return p.owner === owner && !p.attacker && p.build.barracks
  }
  const region = ready(staging) ? staging : [...reachable(g, owner, staging)].find(ready)
  if (region === undefined) return
  const start = g.units.length
  // A gun crew can still be affordable with less than a full infantry unit's manpower.
  for (const kind of ['infantry', 'artillery'] as const) {
    let qty = Math.min(room, affordableBatch(c, kind))
    while (qty) {
      if (economyAction(g, owner, { type: 'produce', region, kind, qty })) break
      room -= qty
      qty = Math.min(room, affordableBatch(c, kind))
    }
  }
  return g.units.slice(start).map((u) => u.id)
}

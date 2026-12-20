import { regions } from './atlas'
import { landBall } from './balls-view'
import type { Game, Unit } from './contract'

// Private room history survives storage, reconnects and switching countries.
// It never goes into another player's view or changes the AI's initial layout.
export type GarrisonHistory = { game: Game; garrisoned?: string[] }

export function claimGarrison(room: GarrisonHistory, owner: string) {
  const history = (room.garrisoned ??= [])
  if (history.includes(owner)) return
  history.push(owner)
  const g = room.game
  const commanders = new Map(g.commanders.filter((c) => c.owner === owner).map((c) => [c.id, c]))
  const cities = new Map<number, Unit[]>()
  for (const u of g.units) {
    if (u.owner !== owner || !landBall(u) || u.stack || u.path.length || u.tx !== undefined) continue
    const p = g.provinces[u.region]
    if (!regions[u.region].city || p.owner !== owner || p.attacker) continue
    const c = u.commander && commanders.get(u.commander)
    if (c && (c.manual || c.order !== 'stop' || c.voyage || c.path.length || c.tx !== undefined)) continue
    const row = cities.get(u.region)
    if (row) row.push(u)
    else cities.set(u.region, [u])
  }
  for (const [id, row] of cities) {
    if (row.length < 2) continue
    const key = row.reduce((min, u) => Math.min(min, u.id), Infinity)
    for (const u of row) {
      // The ball represents the actual members. Preserve identity, hit points,
      // type, morale and cooldown; do not create or heal any units here.
      u.stack = key
      u.x = regions[id].x
      u.y = regions[id].y
      delete u.commander
    }
  }
}

// Individual AI assignments must not drag followers from a previous human
// order. Only detach at the AI's next planning turn, never during a reconnect.
export function releaseForAI(forces: Unit[]) {
  for (const u of forces) {
    if (!u.stack || !u.commander || u.embarked) continue
    delete u.stack
    delete u.separate
    // Stack members follow the same path array during human control.
    u.path = u.path.slice()
  }
}

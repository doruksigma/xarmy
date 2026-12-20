import { regions } from './atlas'
import type { Game, Unit, Point } from './contract'
import { landBall } from './balls-view'
import { pauseEntity, dist, interior } from './ground-routes'

// Only completed arrivals join physical columns. The map independently
// groups troops holding posts in the same province without cancelling orders.
const arrivals = new WeakMap<Game, Set<number>>()
export function arrive(g: Game, u: Unit) {
  if (!landBall(u) || g.provinces[u.region].owner !== u.owner) return
  let pending = arrivals.get(g)
  if (!pending) {
    pending = new Set()
    arrivals.set(g, pending)
  }
  pending.add(u.region)
}

export function settle(units: Unit[], spot: Point) {
  const key = units[0].id
  for (const u of units) {
    pauseEntity(u)
    delete u.commander
    delete u.separate
    if (units.length > 1) u.stack = key
    else delete u.stack
    u.x = spot.x
    u.y = spot.y
  }
}

export function splitStack(g: Game, group: Unit[], percent: number) {
  if (group.length < 2) return 'En az iki birlik gerekli'
  if (![25, 50, 75].includes(percent)) return 'Geçersiz birlik veya emir'
  const n = Math.max(1, Math.min(group.length - 1, Math.floor((group.length * percent) / 100)))
  const first = group[0],
    prior = new Set(group)
  const occupied = g.units.filter((u) => u.region === first.region && landBall(u) && !prior.has(u))
  occupied.push(first)
  let spot: Point = first,
    best = 0
  for (let i = 0; i < 20; i++) {
    const angle = i * 2.39996323
    const p = interior(first.region, {
      x: first.x + 0.78 * Math.cos(angle),
      y: first.y + 0.78 * Math.sin(angle),
    })
    if (dist(first, p) > 0.8) continue
    const gap = occupied.reduce((d, u) => Math.min(d, dist(u, p)), Infinity)
    if (gap > best) {
      spot = p
      best = gap
    }
    if (gap >= 0.65) break
  }
  settle(group.slice(0, n), first)
  settle(group.slice(n), spot)
  for (const u of group) u.separate = true
  prune(g)
  return null
}

export function prune(g: Game, displaced?: Set<number | undefined>) {
  const active = new Set<number>()
  for (const u of g.units) if (u.hp > 0 && u.commander) active.add(u.commander)
  g.commanders = g.commanders.filter((c) => active.has(c.id) || (!c.manual && !displaced?.has(c.id)))
}

export function mergeArrivals(g: Game) {
  const pending = arrivals.get(g)
  if (!pending?.size) return
  const leaders = new Map(g.commanders.map((c) => [c.id, c]))
  const cities = new Map<number, Unit[]>()
  for (const u of g.units) {
    if (
      !pending.has(u.region) ||
      !landBall(u) ||
      u.path.length ||
      u.tx !== undefined ||
      g.provinces[u.region].owner !== u.owner
    )
      continue
    const c = u.commander && leaders.get(u.commander)
    if (c && (c.voyage || c.regroup || !['move', 'retreat', 'stop', 'defend'].includes(c.order))) continue
    const row = cities.get(u.region)
    if (row) row.push(u)
    else cities.set(u.region, [u])
  }
  pending.clear()
  for (const [id, row] of cities) {
    if (row.length > 1)
      settle(
        row.sort((a, b) => a.id - b.id),
        regions[id],
      )
  }
  prune(g)
}

// Units stay physically independent in combat (HP, cooldown, armor and supply),
// but one stack has one route. The slowest member sets its speed. Copy scalar
// coordinates only and reuse the path, which the leading unit consumes once.
export function followStack(g: Game) {
  const leads = new Map<number, Unit>()
  for (const u of g.units) if (u.stack === u.id && !u.embarked) leads.set(u.id, u)
  for (const u of g.units) {
    if (!u.stack || u.embarked || u.id === u.stack) continue
    const lead = leads.get(u.stack)
    if (!lead || u.commander !== lead.commander) continue
    u.x = lead.x
    u.y = lead.y
    u.region = lead.region
    u.path = lead.path
    u.tx = lead.tx
    u.ty = lead.ty
  }
}

/** The lead ID must always identify a live member, even during a bombardment. */
export function cleanStacks(g: Game) {
  const groups = new Map<number, Unit[]>()
  for (const u of g.units)
    if (u.stack && u.hp > 0) {
      const row = groups.get(u.stack)
      if (row) row.push(u)
      else groups.set(u.stack, [u])
    }
  for (const row of groups.values()) {
    const key = row.reduce((v, u) => Math.min(v, u.id), Infinity)
    if (row.length === 1) delete row[0].stack
    else for (const u of row) u.stack = key
  }
}

import { regions } from './atlas'
import { stats } from './balance'
import { leadership } from './squad-progress'
import { atWar } from './diplomacy'
import type { Commander, Game, Point, Unit } from './contract'
import {
  crossings,
  dist,
  dist2,
  interior,
  landAt,
  landPath,
  mix,
  reachable,
  setPath,
  travelTime,
} from './ground-routes'

export const groundSpeed = (g: Game, c: Commander | undefined, u?: Unit) =>
  (u ? stats[u.kind].speed : 4) *
  0.33 *
  (1 + ((u ? leadership(g, u, c) : c)?.skills.speed ?? 0) * 0.08) *
  (u?.supplied === false ? 0.7 : 1)

export function eta(g: Game, c: Commander, members: Unit[]) {
  let seconds = travelTime(c, groundSpeed(g, c))
  for (const u of members) seconds = Math.max(seconds, travelTime(u, groundSpeed(g, c, u)))
  c.eta = Math.ceil(seconds)
}

type Edge = { from: number; to: number; a: Point; b: Point; length: number }
type Seat = Edge & { p: Point }

function frontier(g: Game, c: Commander, country: string, accessible: Set<number>) {
  const result: Edge[] = []
  for (const from of accessible) {
    if (g.provinces[from].owner !== c.owner) continue
    for (const to of regions[from].neighbors)
      if (g.provinces[to].owner === country && landAt(to)) {
        const segments = crossings(from, to)
        if (!segments.length) {
          // Short bridge or strait: this graph edge has no shared polygon line.
          const a = mix(regions[from], regions[to], 0.4)
          result.push({ from, to, a, b: a, length: 0.3 })
        }
        for (const segment of segments) result.push({ from, to, ...segment })
      }
  }
  // A short operation fights for a single crossing. Use all reachable
  // edges of that objective instead of spreading across the continent.
  const m = g.operation
  if (m && (c.owner === m.country ? country === m.enemy : country === m.country)) {
    const sector = result.filter((e) => e.from === m.target || e.to === m.target)
    if (sector.length) return sector
  }
  return result
}

/** Sort by arc rather than the order regions were generated. Neighboring
 * armies share the total length; seeding a second one subdivides the line. */
function align(edges: Edge[]) {
  // Straight chains and coastlines often contain thousands of short edges.
  // Endpoint adjacency gives a linear walk, splitting at gaps and junctions.
  const key = (p: Point) => Math.round(p.x * 1e4) * 1e7 + Math.round(p.y * 1e4)
  const links = new Map<number, Edge[]>()
  for (const edge of edges)
    for (const p of [edge.a, edge.b]) {
      const k = key(p),
        list = links.get(k)
      if (list) list.push(edge)
      else links.set(k, [edge])
    }
  const sorted: Edge[] = [],
    seen = new Set<Edge>()
  const degree = (p: Point) => links.get(key(p))!.length
  const ends = edges.filter((e) => degree(e.a) === 1 || degree(e.b) === 1)
  for (const first of [...ends, ...edges]) {
    let edge: Edge | undefined = first,
      start = degree(first.b) === 1 ? first.b : first.a
    while (edge && !seen.has(edge)) {
      seen.add(edge)
      const aligned: Edge = key(start) === key(edge.a) ? edge : { ...edge, a: edge.b, b: edge.a }
      sorted.push(aligned)
      start = aligned.b
      edge = links.get(key(start))!.find((e) => !seen.has(e))
    }
  }
  return sorted
}

function positions(edges: Edge[], count: number) {
  const result: Seat[] = [],
    total = edges.reduce((n, e) => n + e.length, 0)
  let i = 0,
    cursor = 0
  for (let j = 0; j < count; j++) {
    const distance = (total * (j + 0.5)) / count
    while (i + 1 < edges.length && cursor + edges[i].length < distance) cursor += edges[i++].length
    const e = edges[i]
    result.push({ ...e, p: mix(e.a, e.b, (distance - cursor) / e.length) })
  }
  return result
}

function rank(u: Unit, slot: Seat, push: boolean, center: Point) {
  const r = regions[push ? slot.to : slot.from]
  const score =
    u.kind === 'heavy'
      ? r.city || r.river || r.terrain === 'mountain'
        ? 6
        : 0
      : u.kind === 'tank'
        ? r.terrain === 'plain'
          ? 6
          : 0
        : u.kind === 'artillery'
          ? -dist(slot.p, center) * 0.15
          : u.kind === 'motor'
            ? dist(slot.p, center) * 0.15
            : 0
  return score - dist(u, slot.p) * 0.03
}

export function offset(where: number, i: number): Point {
  const radius = i < 10 ? 1.03 : 0.25 + ((i - 10) % 7) * 0.21,
    angle = i < 10 ? (Math.PI * 2 * i * 3) / 10 : 2.39996323 * i
  return interior(where, {
    x: regions[where].x + radius * Math.cos(angle),
    y: regions[where].y + radius * Math.sin(angle),
  })
}

// Trial coordinates depend solely on the immutable province polygon.
// Narrow sectors often need all 48 trials for every unit in the formation.
const trialSlots = new Map<number, Point[]>()
const spacing2 = 0.58 ** 2
export function freeSlot(where: number, point: Point, used: Point[]) {
  const p = interior(where, point)
  if (used.every((s) => dist2(s, p) >= spacing2)) return p
  let trials = trialSlots.get(where)
  if (!trials) trialSlots.set(where, (trials = []))
  let best = p,
    separation = 0
  for (let i = 0; i < 48; i++) {
    const trial = (trials[i] ??= offset(where, i))
    let nearest = Infinity
    for (const s of used) {
      nearest = Math.min(nearest, dist2(s, trial))
      if (nearest <= separation) break
    }
    if (nearest > separation) {
      best = trial
      separation = nearest
    }
    if (nearest >= spacing2) break
  }
  return { x: best.x, y: best.y }
}

export function hasFront(c: Commander) {
  return !!c.border && (c.order === 'attack' || c.order === 'advance' || c.order === 'guard') && !c.voyage
}

export function formFront(g: Game, c: Commander, accessible = reachable(g, c.owner, c.region)): boolean {
  if (!c.border) return false
  const edges = frontier(g, c, c.border, accessible)
  if (!edges.length) return false
  const line = align(edges)
  const paths = new Map<number, number[] | null>()
  const plan = (from: number, to: number) => {
    const key = from * regions.length + to
    if (!paths.has(key)) paths.set(key, landPath(g, c.owner, from, to))
    // Every unit consumes its own waypoints, even on a shared route.
    return paths.get(key)?.slice() ?? null
  }
  const priority = (com: Commander) => {
    const focus = regions[com.target ?? -1] ?? com
    let best = 0
    for (let i = 1; i < line.length; i++) if (dist(line[i].a, focus) < dist(line[best].a, focus)) best = i
    return best
  }
  const groups = g.commanders
    .filter((a) => a.owner === c.owner && a.border === c.border && hasFront(a) && accessible.has(a.region))
    .map((commander) => ({ commander, priority: priority(commander), units: [] as Unit[] }))
  const lookup = new Map(groups.map((a) => [a.commander.id, a]))
  for (const u of g.units) if (u.commander && u.hp > 0 && !u.embarked) lookup.get(u.commander)?.units.push(u)
  groups.sort((a, b) => a.priority - b.priority || a.commander.id - b.commander.id)
  const slots = positions(
    line,
    groups.reduce((n, a) => n + Math.max(1, a.units.length), 0),
  )
  let index = 0
  const occupied = new Map<number, Point[]>()
  function slot(id: number, p: Point) {
    const used = occupied.get(id) ?? []
    const next = freeSlot(id, p, used)
    used.push(next)
    occupied.set(id, used)
    return next
  }
  for (const { commander, units } of groups) {
    const batch = slots.slice(index, index + Math.max(1, units.length))
    index += batch.length
    const focus = regions[commander.target ?? -1]
    const center = focus
      ? batch.reduce((a, b) => (dist(a.p, focus) <= dist(b.p, focus) ? a : b))
      : batch[Math.floor(batch.length / 2)]
    const path = plan(commander.region, center.from)
    if (path) setPath(commander, path, slot(center.from, mix(center.p, regions[center.from], 0.89)))
    commander.target = center.from
    const occupying = g.operation && g.provinces[g.operation.target].owner === c.owner
    const pushing = !occupying && commander.order !== 'guard' && atWar(g, c.owner, c.border)
    const covered = units.some((u) => u.kind !== 'artillery')
    const roles = { heavy: 0, tank: 1, motor: 2, artillery: 3, infantry: 4 } as Record<string, number>
    units.sort((a, b) => roles[a.kind] - roles[b.kind] || a.id - b.id)
    for (const u of units) {
      const push = pushing && (u.kind !== 'artillery' || !covered)
      const best = batch.reduce((a, b) => (rank(u, a, push, center.p) >= rank(u, b, push, center.p) ? a : b))
      batch.splice(batch.indexOf(best), 1)
      const goal = push ? best.to : best.from
      // Hold an occupied bridgehead until it has changed hands. Replanning
      // after a neighboring capture must not recall an active assault.
      if (push && g.provinces[u.region].owner === c.border && u.region !== goal) continue
      let route: number[] | null = []
      if (u.region !== goal) {
        route = plan(u.region, best.from)
        if (!route) continue
        if (push) route.push(goal)
      }
      const depth = push ? 0.56 : u.kind === 'artillery' ? 0.67 : u.kind === 'motor' ? 0.41 : 0.23
      setPath(u, route, slot(goal, mix(best.p, regions[goal], depth)))
    }
    eta(g, commander, units)
  }
  return true
}

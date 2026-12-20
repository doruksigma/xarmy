import { borders, regions } from './atlas'
import { canPass } from './diplomacy'
import type { Entity, Game, Point, Region } from './contract'

export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export const mix = (a: Point, b: Point, t: number): Point => ({
  x: a.x + t * (b.x - a.x),
  y: a.y + t * (b.y - a.y),
})
export const landAt = (id: unknown): id is number =>
  typeof id === 'number' && Number.isSafeInteger(id) && !!regions[id] && regions[id].terrain !== 'sea'

export type Crossing = { a: Point; b: Point; length: number }
const links = new Map<number, Crossing[]>()
const key = (a: number, b: number) => Math.min(a, b) * regions.length + Math.max(a, b)
for (const edge of borders) {
  if (!landAt(edge.a) || !landAt(edge.b)) continue
  const id = key(edge.a, edge.b)
  let list = links.get(id)
  if (!list) {
    list = []
    links.set(id, list)
  }
  for (let i = 1; i < edge.points.length; i++) {
    const a = edge.points[i - 1],
      b = edge.points[i],
      length = dist(a, b)
    if (length > 0) list.push({ a, b, length })
  }
}
for (const list of links.values()) list.sort((a, b) => b.length - a.length)

export const crossings = (a: number, b: number) => links.get(key(a, b)) ?? []

/** Coastal districts can be concave. Keep formation offsets inside the
 * district even when a narrow inlet or peninsula intersects the desired slot. */
export function contains(r: Region, p: Point): boolean {
  let inside = false
  for (let i = 0, j = r.polygon.length - 1; i < r.polygon.length; j = i++) {
    const a = r.polygon[i],
      b = r.polygon[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function interior(region: number, desired: Point): Point {
  const r = regions[region]
  let p = desired
  for (let i = 0; i < 8; i++) {
    if (contains(r, p)) return { x: p.x, y: p.y }
    p = mix(p, r, 0.35)
  }
  return { x: r.x, y: r.y }
}

/** The only legal water crossings are explicit atlas bridges. Friendly
 * routes cannot use a third country's land as a shortcut. A hostile final
 * district may be entered only via the battle order's final edge. */
export function reachable(g: Game, owner: string, from: number): Set<number> {
  if (!landAt(from)) return new Set()
  const visited = new Set([from])
  for (const id of visited)
    for (const n of regions[id].neighbors) {
      if (!visited.has(n) && landAt(n) && canPass(g, owner, g.provinces[n].owner)) visited.add(n)
    }
  return visited
}

export function reachableBorders(g: Game, owner: string, from: number): number[] {
  return [...reachable(g, owner, from)].filter(
    (id) =>
      g.provinces[id].owner === owner &&
      regions[id].neighbors.some((n) => landAt(n) && g.provinces[n].owner !== owner),
  )
}

const terrainFactor = { plain: 1, forest: 0.8, mountain: 0.58, desert: 0.86, sea: 0 }
export const friction = (region: number) =>
  terrainFactor[regions[region].terrain] * (regions[region].river ? 0.87 : 1)

/** Reusable A* workspace. The server is synchronous and no map is modified
 * during a search. Duplicate frontier entries are discarded on pop. */
const cameFrom = new Int32Array(regions.length)
const cost = new Float64Array(regions.length)
const heap: { id: number; score: number; cost: number }[] = []
function insert(id: number, length: number, goal: number) {
  const entry = { id, score: length + dist(regions[id], regions[goal]), cost: length }
  let child = heap.length
  while (child) {
    const parent = (child - 1) >> 1
    if (heap[parent].score <= entry.score) break
    heap[child] = heap[parent]
    child = parent
  }
  heap[child] = entry
}
function pop() {
  const first = heap[0],
    last = heap.pop()!
  if (heap.length) {
    let index = 0
    while (2 * index + 1 < heap.length) {
      let next = 2 * index + 1
      if (next + 1 < heap.length && heap[next + 1].score < heap[next].score) next++
      if (heap[next].score >= last.score) break
      heap[index] = heap[next]
      index = next
    }
    heap[index] = last
  }
  return first
}

export function landPath(g: Game, owner: string, from: number, goal: number): number[] | null {
  if (!landAt(from) || !landAt(goal)) return null
  if (from === goal) return []
  if (!canPass(g, owner, g.provinces[goal].owner)) return null
  heap.length = 0
  cost.fill(Infinity)
  cost[from] = 0
  insert(from, 0, goal)
  while (heap.length) {
    const here = pop()
    if (here.cost !== cost[here.id]) continue
    if (here.id === goal) {
      const path = []
      for (let to = goal; to !== from; to = cameFrom[to]) path.push(to)
      return path.reverse()
    }
    for (const next of regions[here.id].neighbors) {
      if (!landAt(next) || !canPass(g, owner, g.provinces[next].owner)) continue
      const length = here.cost + dist(regions[here.id], regions[next]) / friction(next)
      if (length >= cost[next]) continue
      cameFrom[next] = here.id
      cost[next] = length
      insert(next, length, goal)
    }
  }
  return null
}

export function pauseEntity(entity: Entity) {
  entity.path = []
  delete entity.tx
  delete entity.ty
}

export function setPath(entity: Entity, path: number[], point: Point) {
  entity.path = path
  entity.tx = point.x
  entity.ty = point.y
}

/** Use a shared edge, not a line through unrelated polygons, and distribute
 * columns across the opening. A bridge without a shared edge has one lane. */
export function gateway(entity: Entity, from: number, to: number): Point {
  const edge = crossings(from, to)[0]
  if (!edge) return mix(regions[from], regions[to], 0.5)
  return mix(edge.a, edge.b, 0.08 + ((entity.id * 7) % 11) * 0.084)
}

export function travelTime(entity: Entity, speed: number): number {
  let from = entity.region,
    previous: Point = entity,
    time = 0
  for (const to of entity.path) {
    const via = gateway(entity, from, to)
    time += dist(previous, via) / friction(from)
    from = to
    previous = via
  }
  if (entity.tx !== undefined && entity.ty !== undefined)
    time += dist(previous, { x: entity.tx, y: entity.ty }) / friction(from)
  return time / speed
}

/** At most the traveled distance speed × dt on any tick, even when an
 * order changes during a crossing. Region changes only at the shared edge. */
export function march(entity: Entity, dt: number, speed: number) {
  while (dt > 0 && (entity.path.length || (entity.tx !== undefined && entity.ty !== undefined))) {
    const target = entity.path.length
      ? gateway(entity, entity.region, entity.path[0])
      : { x: entity.tx!, y: entity.ty! }
    const d = dist(entity, target),
      v = speed * friction(entity.region)
    if (v <= 0) return
    if (v * dt < d) {
      entity.x += ((target.x - entity.x) * v * dt) / d
      entity.y += ((target.y - entity.y) * v * dt) / d
      return
    }
    entity.x = target.x
    entity.y = target.y
    dt -= d / v
    if (entity.path.length) entity.region = entity.path.shift()!
    else pauseEntity(entity)
  }
}

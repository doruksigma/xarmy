import { Earcut } from 'three/src/extras/Earcut.js'
import { borders, regions } from './atlas'
import { canPass } from './diplomacy'
import type { Entity, Game, Point, Region } from './contract'

// All world coordinates are small and finite. Squared distances suffice for
// ordering and avoid the variadic normalization work of Math.hypot in A*.
export const dist2 = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2
export const dist = (a: Point, b: Point) => Math.sqrt(dist2(a, b))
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
    for (const n of landLinks[id]) {
      if (!visited.has(n) && canPass(g, owner, g.provinces[n].owner)) visited.add(n)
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

// Only geography is immutable. Read ownership, transit and alliances at
// search time, even if this same army just received another movement order.
const landLinks = regions.map((r) => (r.home ? r.neighbors.filter(landAt) : []))
const lengths = landLinks.map((row, id) =>
  row.map((next) => dist(regions[id], regions[next]) / friction(next)),
)

/** Reusable A* workspace. The server is synchronous and no map is modified
 * during a search. Duplicate frontier entries are discarded on pop. */
const cameFrom = new Int32Array(regions.length)
const cost = new Float64Array(regions.length)
// A short trip visits only a few provinces. Stamp touched nodes instead of
// clearing the cost of the entire continent for every squad and destination.
const visitedBy = new Uint32Array(regions.length)
let search = 0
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
  if (++search > 0xffffffff) {
    visitedBy.fill(0)
    search = 1
  }
  visitedBy[from] = search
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
    const exits = landLinks[here.id],
      travel = lengths[here.id]
    for (let i = 0; i < exits.length; i++) {
      const next = exits[i],
        length = here.cost + travel[i]
      if (visitedBy[next] === search && length >= cost[next]) continue
      if (!canPass(g, owner, g.provinces[next].owner)) continue
      visitedBy[next] = search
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
  // Preserve the already triangulated polyline when a nearby front update
  // leaves both this marcher's goal and remaining crossings unchanged.
  if (
    entity.tx === point.x &&
    entity.ty === point.y &&
    entity.path.length === path.length &&
    path.every((id, i) => entity.path[i] === id)
  )
    return
  entity.path = path
  entity.tx = point.x
  entity.ty = point.y
}

/** Use a shared edge, not a line through unrelated polygons, and distribute
 * columns across the opening. A bridge without a shared edge has one lane. */
const lanes = 11
export function gateway(entity: Entity, from: number, to: number): Point {
  const edge = crossings(from, to)[0]
  if (!edge) return ferry(from, to)[1]
  return mix(edge.a, edge.b, 0.08 + ((entity.id * 7) % lanes) * 0.084)
}

// Build a navigation mesh only for provinces actually traversed. The dual
// graph of a simple polygon's triangulation is a tree: exactly one corridor
// connects the triangle under the soldier to the triangle under its target.
type Portal = { left: Point; right: Point }
type Triangle = { a: Point; b: Point; c: Point; exits: (Portal & { to: number })[] }
const meshes = new WeakMap<Region, Triangle[]>()
const turn = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
function navigation(r: Region) {
  const known = meshes.get(r)
  if (known) return known
  const ring = r.polygon
  const triangles: Triangle[] = []
  meshes.set(r, triangles)
  // Straight motion suffices everywhere within a convex province.
  let sign = 0
  for (let i = 0; i < ring.length; i++) {
    const s = Math.sign(turn(ring[i], ring[(i + 1) % ring.length], ring[(i + 2) % ring.length]))
    if (s && sign && s !== sign) break
    if (s) sign = s
    if (i === ring.length - 1) return triangles
  }
  const raw = Earcut.triangulate(ring.flatMap((p) => [p.x, p.y]))
  const edges = new Map<number, number>()
  for (let i = 0; i < raw.length; i += 3) {
    const tri: Triangle = { a: ring[raw[i]], b: ring[raw[i + 1]], c: ring[raw[i + 2]], exits: [] }
    triangles.push(tri)
    for (let k = 0; k < 3; k++) {
      const u = raw[i + k],
        v = raw[i + ((k + 1) % 3)],
        other = edges.get(v * ring.length + u)
      if (other === undefined) edges.set(u * ring.length + v, triangles.length - 1)
      else {
        // Slightly inset the two ends of the portal so that routes along
        // a shore stay on its landward side, including after serialization.
        const left = mix(ring[v], ring[u], 1e-4),
          right = mix(ring[u], ring[v], 1e-4)
        tri.exits.push({ to: other, left, right })
        triangles[other].exits.push({ to: triangles.length - 1, left: right, right: left })
      }
    }
  }
  return triangles
}
const epsilon = 1e-10
function triangleAt(triangles: Triangle[], p: Point) {
  return triangles.findIndex(
    ({ a, b, c }) => turn(a, b, p) >= -epsilon && turn(b, c, p) >= -epsilon && turn(c, a, p) >= -epsilon,
  )
}
// A straight leg is valid if its midpoint is on land and its interior
// never intersects a polygon edge. Vertex grazes go through the mesh.
function clear(r: Region, start: Point, end: Point) {
  const ring = r.polygon
  let a = ring[ring.length - 1],
    side = turn(start, end, a)
  for (const b of ring) {
    const next = turn(start, end, b)
    if (Math.abs(next) < epsilon) return false
    if (next < 0 !== side < 0) {
      const u = turn(a, b, start),
        v = turn(a, b, end)
      if (Math.abs(u) > epsilon && Math.abs(v) > epsilon && u < 0 !== v < 0) return false
    }
    a = b
    side = next
  }
  return contains(r, mix(start, end, 0.5))
}
function bends(r: Region, start: Point, end: Point): Point[] {
  if (clear(r, start, end)) return []
  const triangles = navigation(r)
  if (!triangles.length) return []
  const first = triangleAt(triangles, start),
    last = triangleAt(triangles, end)
  if (first === last || first < 0 || last < 0) return []
  const prev = new Int32Array(triangles.length).fill(-1)
  const queue = [first]
  prev[first] = first
  for (const i of queue) {
    for (const edge of triangles[i].exits) {
      if (prev[edge.to] >= 0) continue
      prev[edge.to] = i
      queue.push(edge.to)
    }
    if (prev[last] >= 0) break
  }
  if (prev[last] < 0) return []
  const portals: Portal[] = [{ left: end, right: end }]
  for (let i = last; i !== first; i = prev[i]) {
    portals.push(triangles[prev[i]].exits.find((e) => e.to === i)!)
  }
  portals.reverse()
  // Tighten the visible angle through the portals. If one side crosses
  // the other side, the last visible corner is a required turn.
  let apex = start,
    left = start,
    right = start,
    l = 0,
    h = 0
  const result: Point[] = []
  for (let i = 0; i < portals.length; i++) {
    const edge = portals[i]
    if (turn(apex, right, edge.right) >= 0) {
      if (apex === right || turn(apex, left, edge.right) <= 0) {
        right = edge.right
        h = i
      } else {
        result.push(left)
        apex = right = left
        i = l
        continue
      }
    }
    if (turn(apex, left, edge.left) <= 0) {
      if (apex === left || turn(apex, right, edge.left) >= 0) {
        left = edge.left
        l = i
      } else {
        result.push(right)
        apex = left = right
        i = h
      }
    }
  }
  return result
}

// Graph-only connections are the explicit ferries in the atlas. Cross
// between the nearest shore vertices, not the centers of the provinces.
const bridges = new Map<number, [Point, Point]>()
function ferry(a: number, b: number) {
  const k = key(a, b)
  let ends = bridges.get(k)
  if (!ends) {
    const low = regions[Math.min(a, b)],
      high = regions[Math.max(a, b)]
    let gap = Infinity
    ends = [low, high]
    for (const p of low.polygon)
      for (const q of high.polygon) {
        const d = dist(p, q)
        if (d < gap) {
          gap = d
          ends = [p, q]
        }
      }
    bridges.set(k, ends)
  }
  return a < b ? ends : [ends[1], ends[0]]
}

type Step = Point & { into?: number }
type Track = Point & { path: number[]; region: number; tx?: number; ty?: number; steps: Step[] }
const tracks = new WeakMap<Entity, Track>()

// A site poll rehydrates all entities. Between two ordinary land crossings
// only the two edges and the formation lane determine the bends. Keep two
// bounded generations of this static geometry, never orders or live positions.
let segments = new Map<number, Step[]>()
let older = new Map<number, Step[]>()
function traverse(e: Entity, prev: number, from: number, to: number, start: Point) {
  const key = ((prev * regions.length + from) * regions.length + to) * lanes + (e.id % lanes)
  const known = segments.get(key)
  if (known) return known
  let leg = older.get(key)
  if (!leg) {
    const via = gateway(e, from, to)
    leg = bends(regions[from], start, via)
    leg.push({ ...via, into: to })
  }
  if (segments.size >= 8192) {
    older = segments
    segments = new Map()
  }
  segments.set(key, leg)
  return leg
}

function itinerary(e: Entity) {
  const old = tracks.get(e)
  if (
    old &&
    old.path === e.path &&
    old.region === e.region &&
    old.tx === e.tx &&
    old.ty === e.ty &&
    old.x === e.x &&
    old.y === e.y
  )
    return old
  const steps: Step[] = []
  let previous = -1,
    from = e.region,
    p: Point = e
  for (const to of e.path) {
    if (crossings(from, to).length) {
      if (previous >= 0) {
        const leg = traverse(e, previous, from, to, p)
        steps.push(...leg)
        p = leg[leg.length - 1]
      } else {
        const via = gateway(e, from, to)
        steps.push(...bends(regions[from], p, via), { ...via, into: to })
        p = via
      }
      previous = from
    } else {
      const [start, finish] = ferry(from, to)
      // Rehydrating halfway across a strait must not send the boat back.
      if (dist(p, start) + dist(p, finish) > dist(start, finish) + epsilon)
        steps.push(...bends(regions[from], p, start), start)
      steps.push({ ...finish, into: to })
      p = finish
      previous = -1
    }
    from = to
  }
  if (e.tx !== undefined && e.ty !== undefined) {
    const target = { x: e.tx, y: e.ty }
    steps.push(...bends(regions[from], p, target), target)
  }
  const track: Track = { steps, path: e.path, region: e.region, tx: e.tx, ty: e.ty, x: e.x, y: e.y }
  tracks.set(e, track)
  return track
}

export function landWaypoints(entity: Entity): readonly Point[] {
  return itinerary(entity).steps
}

export function travelTime(entity: Entity, speed: number): number {
  if (!entity.path.length && entity.tx === undefined) return 0
  let from = entity.region,
    prev: Point = entity,
    time = 0
  for (const target of itinerary(entity).steps) {
    time += dist(prev, target) / friction(from)
    from = target.into ?? from
    prev = target
  }
  return time / speed
}

/** The UI, ETA and simulation consume the same polyline. Turns use the
 * remainder of the tick; only a completed crossing changes the region. */
export function march(entity: Entity, dt: number, speed: number) {
  const route = itinerary(entity)
  while (dt > 0 && route.steps.length) {
    const target = route.steps[0],
      d = dist(entity, target),
      v = speed * friction(entity.region)
    if (v <= 0) return
    if (v * dt < d) {
      entity.x += ((target.x - entity.x) * v * dt) / d
      entity.y += ((target.y - entity.y) * v * dt) / d
      break
    }
    entity.x = target.x
    entity.y = target.y
    dt -= d / v
    route.steps.shift()
    if (target.into !== undefined) entity.region = entity.path.shift()!
    else if (!route.steps.length) pauseEntity(entity)
  }
  route.x = entity.x
  route.y = entity.y
  route.region = entity.region
}

import { world, nation, regions } from './atlas'
import previous from './legacy-atlas.json'
import { buildings, land, sea, type Commander, type Entity, type Game, type Province } from './contract'
import { updateIncome } from './economy'
import { resupply } from './ground-combat'
import { formFront, hasFront } from './ground-front'
import { contains, dist2, interior, landPath, pauseEntity, setPath } from './ground-routes'
import { seaSpawn, waterPath } from './navy'
import { hasBuilding } from './province-state'

// Authority only. Never send this structure as a player's view. Most territory
// differs from the static atlas only by its supply state, even in a late war.
type SavedGame = Omit<Game, 'provinces'> & {
  provinces: { atlas: number; supply: string; edits: [number, Province][] }
}
export type Stored<T extends { game: Game }> = Omit<T, 'game'> & { game: SavedGame | Game }

export function archive<T extends { game: Game }>(room: T): Stored<T> {
  const edits: [number, Province][] = []
  const { game } = room
  let supply = ''
  for (let i = 0; i < game.provinces.length; i++) {
    const p = game.provinces[i]
    supply += p.supplied === undefined ? '-' : p.supplied ? '1' : '0'
    if (p.owner !== regions[i].home || p.capture !== undefined || p.attacker || hasBuilding(p))
      edits.push([i, p])
  }
  return { ...room, game: { ...game, provinces: { atlas: regions.length, supply, edits } } }
}

export function restore<T extends { game: Game }>(room: Stored<T>): T {
  const { provinces } = room.game
  if (world && (Array.isArray(provinces) ? provinces.length : provinces.atlas) !== regions.length)
    throw new Error('Kayıt haritası uyumsuz.')
  if (Array.isArray(provinces)) {
    if (provinces.length !== regions.length) upgrade(room.game as Game)
    return room as T
  }
  const { atlas, supply, edits } = provinces
  if (
    (atlas !== regions.length && atlas !== previousSize && atlas !== originalSize) ||
    typeof supply !== 'string' ||
    supply.length !== atlas ||
    !Array.isArray(edits)
  )
    throw new Error('Kayıt haritası uyumsuz.')
  // Authoritative building dictionaries must be independent and mutable.
  // Decode the OLD home country before remapping. Reused IDs can be on
  // opposite ends of the board, and unchanged owners are absent from edits.
  const cells: Province[] = new Array(atlas)
  for (let i = 0; i < atlas; i++) {
    const source = atlas === previousSize && i >= originalSize ? toNew[i - originalSize] : i
    const p: Province = { owner: regions[source].home, build: {} }
    if (supply[i] !== '-') p.supplied = supply[i] === '1'
    cells[i] = p
  }
  for (const [id, p] of edits) {
    if (!Number.isSafeInteger(id) || !cells[id] || !p?.build) throw new Error('Kayıt bölgesi geçersiz.')
    cells[id] = p
  }
  const game = { ...room.game, provinces: cells }
  if (atlas !== regions.length) upgrade(game)
  return { ...room, game } as T
}

// Both prior atlases have the same original cities, provinces and sea nodes.
// Only the 10,323-node atlas added land sectors, with different IDs and shapes.
const originalSize = 2807
const { toNew, toOld } = previous
const previousSize = originalSize + toNew.length

function upgrade(g: Game) {
  const old = g.provinces
  const refined = old.length === previousSize
  if ((!refined && old.length !== originalSize) || toOld.length + originalSize !== regions.length)
    throw new Error('Kayıt haritası uyumsuz.')
  const family: number[][] = Array.from({ length: originalSize }, (_, i) => [i])
  for (const r of regions) if (r.parent !== undefined) family[r.parent].push(r.id)
  const siblings = (id: number) => family[regions[id].parent ?? id]

  // The two scenario capitals that are not original city IDs follow their
  // named seats in 1941. In an ordinary campaign these are normal parcels.
  const capitals = new Map<number, number>()
  if (refined && g.scenario === 'barbarossa') {
    capitals.set(3649, nation.vichy.capital)
    capitals.set(3075, nation.slovakia.capital)
  }
  const locations = old.map((p, i) => {
    if (!p?.build || typeof p.owner !== 'string') throw new Error('Kayıt bölgesi geçersiz.')
    return capitals.get(i) ?? (i < originalSize ? i : toNew[i - originalSize])
  })
  function remap(i: number) {
    if (!Number.isSafeInteger(i) || locations[i] === undefined) throw new Error('Kayıt bölgesi geçersiz.')
    return locations[i]
  }
  // Sample control in the opposite direction, but move each facility and
  // occupation only once. Do not multiply them over all newly created sectors.
  g.provinces = regions.map((r) => {
    const source = r.parent === undefined ? r.id : refined ? toOld[r.id - originalSize] : r.parent
    return { owner: old[source].owner, build: {} }
  })
  for (const [from, to] of capitals) g.provinces[to].owner = old[from].owner
  const ports = new Map<number, number>()
  for (let i = 0; i < old.length; i++) {
    const p = old[i]
    const id = locations[i]
    const nearest = (coastal: boolean) => {
      let best: number | undefined
      for (const n of siblings(id)) {
        if (g.provinces[n].owner !== p.owner || (coastal && seaSpawn(n) === undefined)) continue
        if (best === undefined || dist2(regions[id], regions[n]) < dist2(regions[id], regions[best])) best = n
      }
      return best
    }
    if (g.provinces[id].owner !== p.owner) {
      const match = nearest(false)
      if (match === undefined) continue // No remaining territory of this owner in the province.
      locations[i] = match
    }
    const cell = g.provinces[locations[i]]
    if (p.attacker && (!cell.attacker || (p.capture ?? 0) > (cell.capture ?? 0))) {
      cell.attacker = p.attacker
      cell.capture = p.capture
    }
    if (!hasBuilding(p)) continue
    for (const key of buildings) {
      const level = p.build[key]
      if (!level) continue
      let target = cell
      if (key === 'port' && seaSpawn(locations[i]) === undefined) {
        const coast = nearest(true)
        if (coast === undefined) continue
        ports.set(i, coast)
        target = g.provinces[coast]
      }
      // When two sites coalesce keep the higher level without adding levels.
      target.build[key] = Math.max(level, target.build[key] ?? 0)
    }
  }
  const harbour = (id: number) => ports.get(id) ?? remap(id)
  for (const [owner, c] of Object.entries(g.countries)) {
    c.queue = c.queue.filter((job) => {
      const naval = (sea as readonly string[]).includes(job.kind)
      job.region = naval ? harbour(job.region) : remap(job.region)
      return g.provinces[job.region].owner === owner && (!naval || seaSpawn(job.region) !== undefined)
    })
    if (c.autoRecruit)
      for (const kind of land) {
        const order = c.autoRecruit[kind]
        if (!order) continue
        order.region = remap(order.region)
        if (g.provinces[order.region].owner !== owner) delete c.autoRecruit[kind]
      }
    const plans = new Set([...Object.values(c.squadOrders ?? {}), c.reinforcementOrder])
    for (const o of plans) if (o?.region !== undefined) o.region = remap(o.region)
  }
  for (const offer of g.offers) if (offer.region !== undefined) offer.region = remap(offer.region)
  const leaders = new Map(g.commanders.map((c) => [c.id, c]))
  const fronts = new Map<string, Commander>()
  function reroute(e: Entity, leader?: Commander) {
    const target = remap(e.path.at(-1) ?? e.region)
    e.region = remap(e.region)
    if (!contains(regions[e.region], e)) {
      e.region = siblings(e.region).find((i) => contains(regions[i], e)) ?? e.region
      Object.assign(e, interior(e.region, e))
    }
    if (leader && hasFront(leader)) {
      pauseEntity(e)
      fronts.set(leader.owner + '/' + leader.border, leader)
      return
    }
    const port = leader?.voyage?.port
    if (!e.path.length && e.tx === undefined && port === undefined) return
    const goal = port ?? target
    const path = landPath(g, e.owner, e.region, goal)
    if (!path) return pauseEntity(e)
    const dest =
      port === undefined && e.tx !== undefined && e.ty !== undefined
        ? interior(goal, { x: e.tx, y: e.ty })
        : regions[goal]
    setPath(e, path, dest)
  }
  for (const c of g.commanders) {
    if (c.target !== undefined) c.target = remap(c.target)
    if (c.voyage) {
      const v = c.voyage
      v.port = harbour(v.port)
      v.target = remap(v.target)
      const end = v.path.at(-2) ?? remap(c.region)
      if (v.path.length) {
        if (!regions[v.target].neighbors.includes(end))
          v.target = siblings(v.target).find((i) => regions[i].neighbors.includes(end)) ?? v.target
        v.path[v.path.length - 1] = v.target
      }
      if (v.embarked) {
        c.region = remap(c.region)
        if (regions[c.region].home) c.region = v.path.length > 1 ? v.port : v.target
        c.path = v.path
        c.target = v.target
        continue
      }
      c.target = v.port
      if (!regions[v.port].neighbors.includes(v.path[0])) {
        const start = seaSpawn(v.port)
        const path = start !== undefined && waterPath(start, end)
        if (path && start !== undefined) v.path = [start, ...path, v.target]
        else {
          delete c.voyage
          c.order = 'stop'
          pauseEntity(c)
        }
      }
    }
    reroute(c, c)
  }
  for (const u of g.units) {
    const naval = (sea as readonly string[]).includes(u.kind)
    if (u.base !== undefined) u.base = naval ? harbour(u.base) : remap(u.base)
    if (u.target !== undefined) u.target = remap(u.target)
    const leader = u.commander ? leaders.get(u.commander) : undefined
    if ((land as readonly string[]).includes(u.kind) && !u.embarked) reroute(u, leader)
    else {
      u.region = u.embarked && leader ? leader.region : remap(u.region)
      u.path = u.path.map(remap)
      if (!naval && !u.embarked && !u.mission) Object.assign(u, interior(u.region, u))
    }
  }
  resupply(g)
  updateIncome(g)
  for (const c of fronts.values()) formFront(g, c)
}

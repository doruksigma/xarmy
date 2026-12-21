import { regions } from './atlas'
import { land, sea, type Commander, type Entity, type Game, type Province } from './contract'
import { updateIncome } from './economy'
import { resupply } from './ground-combat'
import { formFront, hasFront } from './ground-front'
import { contains, interior, landPath, pauseEntity, setPath } from './ground-routes'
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
  if (Array.isArray(provinces)) {
    if (provinces.length !== regions.length) upgrade(room.game as Game)
    return room as T
  }
  const { atlas, supply, edits } = provinces
  if (atlas !== regions.length || supply.length !== atlas || !Array.isArray(edits))
    throw new Error('Kayıt haritası uyumsuz.')
  // Authoritative building dictionaries must be independent and mutable.
  const cells: Province[] = regions.map((r, i) => {
    const p: Province = { owner: r.home, build: {} }
    if (supply[i] !== '-') p.supplied = supply[i] === '1'
    return p
  })
  for (const [id, p] of edits) {
    if (!regions[id] || !p?.build) throw new Error('Kayıt bölgesi geçersiz.')
    cells[id] = p
  }
  return { ...room, game: { ...room.game, provinces: cells } } as T
}

// The 1936 district atlas appended child sectors after the 2,807 original
// land and water IDs. Only this known predecessor can be upgraded by index.
const legacySize = 2807
function upgrade(g: Game) {
  if (g.provinces.length !== legacySize || regions[legacySize]?.parent === undefined)
    throw new Error('Kayıt haritası uyumsuz.')
  const children = new Map<number, number[]>()
  for (let i = legacySize; i < regions.length; i++) {
    const root = regions[i].parent
    if (root === undefined || root >= legacySize) throw new Error('Geçersiz alt bölge.')
    const list = children.get(root)
    if (list) list.push(i)
    else children.set(root, [i])
    // A new sector inherits control, never a copy of a city or its assets.
    g.provinces.push({ owner: g.provinces[root].owner, build: {} })
  }
  // A custom-built harbour may now belong to the coastal child of an inland
  // district. Preserve its level and queue rather than duplicating the port.
  const ports = new Map<number, number>()
  for (const [root, parts] of children) {
    const p = g.provinces[root]
    if (!p.build.port || seaSpawn(root) !== undefined) continue
    const coast = parts.find((id) => seaSpawn(id) !== undefined)
    if (coast === undefined) continue
    ports.set(root, coast)
    g.provinces[coast].build.port = p.build.port
    delete p.build.port
  }
  for (const c of Object.values(g.countries))
    for (const job of c.queue)
      if ((sea as readonly string[]).includes(job.kind)) job.region = ports.get(job.region) ?? job.region
  const leaders = new Map(g.commanders.map((c) => [c.id, c]))
  const fronts = new Map<string, Commander>()
  function reroute(e: Entity, leader?: Commander) {
    const old = e.region
    const target = e.path.at(-1) ?? old
    if (!contains(regions[old], e)) {
      e.region = children.get(old)?.find((i) => contains(regions[i], e)) ?? old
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
    const dest = port === undefined && e.tx !== undefined && e.ty !== undefined
      ? interior(goal, { x: e.tx, y: e.ty })
      : regions[goal]
    setPath(e, path, dest)
  }
  for (const c of g.commanders) {
    if (c.voyage) {
      const v = c.voyage
      v.port = ports.get(v.port) ?? v.port
      const end = v.path.at(-2) ?? c.region
      const beach = [v.target, ...(children.get(v.target) ?? [])].find(
        (i) => regions[i].neighbors.includes(end),
      )
      if (beach !== undefined && v.path.length) {
        v.target = beach
        v.path[v.path.length - 1] = beach
      }
      if (v.embarked) {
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
    if (u.base !== undefined && (sea as readonly string[]).includes(u.kind))
      u.base = ports.get(u.base) ?? u.base
    if ((land as readonly string[]).includes(u.kind) && !u.embarked)
      reroute(u, u.commander ? leaders.get(u.commander) : undefined)
  }
  resupply(g)
  updateIncome(g)
  for (const c of fronts.values()) formFront(g, c)
}

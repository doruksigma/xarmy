import type { Command, Commander, Entity, Game, Kind, Point, Unit } from './contract'
import { regions, borders } from './atlas'
import { stats } from './balance'
import { atWar, notify } from './diplomacy'
import { sendToPort } from './army'
import { contains, dist, interior, landAt, pauseEntity } from './ground-routes'
import { sight } from './vision'

const aircraft = (u: Unit) => u.kind === 'fighter' || u.kind === 'bomber'
const ship = (u: Unit) => u.kind === 'destroyer' || u.kind === 'battleship' || u.kind === 'submarine'
const water = (id: number) => Number.isSafeInteger(id) && regions[id]?.terrain === 'sea'
export const missionRange = (kind: Kind) => (kind === 'fighter' ? 20 : kind === 'bomber' ? 28 : 0)
const berth = (port: number) => (landAt(port) ? regions[port].neighbors.filter(water) : [])

// Sea components do not change when a port changes hands. Flood each one
// once to choose the best sea for every port, without building a path tree
// for every coastal cell at game startup.
const waters = regions.filter((r) => r.terrain === 'sea')
const waterIndex = new Int32Array(regions.length).fill(-1)
const basinSize = new Uint32Array(regions.length)
for (const [i, r] of waters.entries()) {
  waterIndex[r.id] = i
  if (basinSize[r.id]) continue
  const queue = [r.id]
  basinSize[r.id] = 1
  for (const id of queue)
    for (const n of regions[id].neighbors)
      if (!basinSize[n] && water(n)) {
        basinSize[n] = 1
        queue.push(n)
      }
  for (const id of queue) basinSize[id] = queue.length
}

export function seaSpawn(port: number): number | undefined {
  let best: number | undefined
  for (const id of berth(port))
    if (
      best === undefined ||
      basinSize[id] > basinSize[best] ||
      (basinSize[id] === basinSize[best] &&
        dist(regions[id], regions[port]) < dist(regions[best], regions[port]))
    )
      best = id
  return best
}

// A fleet shares a breadth-first tree indexed only by water nodes. Adding
// inland provinces cannot multiply the memory footprint of cached sea paths.
const trees = new Map<number, Int32Array>()
function tree(start: number) {
  const cached = trees.get(start)
  if (cached) return cached
  const prev = new Int32Array(waters.length).fill(-1)
  const queue = [start]
  prev[waterIndex[start]] = start
  for (const head of queue)
    for (const next of regions[head].neighbors) {
      const index = waterIndex[next]
      if (index < 0 || prev[index] !== -1) continue
      queue.push(next)
      prev[index] = head
    }
  if (trees.size >= 128) trees.delete(trees.keys().next().value!)
  trees.set(start, prev)
  return prev
}

export function waterPath(from: number, to: number): number[] | null {
  if (!water(from) || !water(to)) return null
  const prev = tree(from)
  if (prev[waterIndex[to]] === -1) return null
  const path = []
  for (let id = to; id !== from; id = prev[waterIndex[id]]) path.push(id)
  return path.reverse()
}
function coastalPath(starts: number[], end: number) {
  let best: number[] | null = null
  for (const start of starts)
    for (const until of berth(end)) {
      const path = waterPath(start, until)
      if (path && (!best || path.length + 1 < best.length)) best = [start, ...path]
    }
  return best
}
const launches = new Map<number, Point>()
function shore(land: number, sea: number) {
  const key = land * regions.length + sea
  let closest = launches.get(key)
  if (closest) return closest
  const center = regions[sea]
  for (const border of borders) {
    if (!((border.a === land && border.b === sea) || (border.a === sea && border.b === land))) continue
    for (const p of border.points) if (!closest || dist(center, p) < dist(center, closest)) closest = p
  }
  const result = closest ?? regions[land]
  launches.set(key, result)
  return result
}
function move(e: Point, to: Point, budget: number) {
  const d = dist(e, to)
  if (d <= budget) {
    e.x = to.x
    e.y = to.y
    return budget - d
  }
  e.x += ((to.x - e.x) * budget) / d
  e.y += ((to.y - e.y) * budget) / d
  return 0
}
function cruise(e: Entity, budget: number) {
  while (e.path.length && budget > 0) {
    const id = e.path[0],
      target = regions[id]
    // Only transports cross a coastline. Keep both crossings tied to a
    // shared shore, including when the polity changes while at sea.
    if (water(id) !== water(e.region)) {
      const beach = water(id) ? shore(e.region, id) : shore(id, e.region)
      budget = move(e, beach, budget)
      if (dist(e, beach) > 1e-6) return
      e.region = id
    }
    budget = move(e, target, budget)
    if (dist(e, target) > 1e-6) return
    e.region = id
    e.path.shift()
  }
}
function validBase(g: Game, owner: string, id?: number): id is number {
  return id !== undefined && g.provinces[id]?.owner === owner && !!g.provinces[id].build.airfield
}
function unitsFor(g: Game, owner: string, ids: number[], eligible: (u: Unit) => boolean) {
  if (!Array.isArray(ids) || !ids.length || ids.length > g.units.length || !ids.every(Number.isSafeInteger))
    return null
  const request = new Set(ids)
  if (request.size !== ids.length) return null
  const picked = g.units.filter((u) => request.has(u.id) && u.hp > 0 && u.owner === owner && eligible(u))
  return picked.length === ids.length ? picked : null
}
const invalid = 'Geçersiz birlik veya emir'
function allowedLanding(g: Game, c: string, target: number) {
  const owner = g.provinces[target]?.owner
  return landAt(target) && (owner === c || atWar(g, c, owner))
}
function landing(g: Game, owner: string, id: number, target: number) {
  const c = g.commanders.find((c) => c.id === id && c.owner === owner)
  if (!c || c.voyage?.embarked || !g.units.some((u) => u.hp > 0 && u.commander === c.id && u.owner === owner))
    return invalid
  if (!allowedLanding(g, owner, target) || !berth(target).length)
    return 'Kendi kıyını veya savaştığın bir kıyıyı seç'
  const ports = regions
    .filter((r) => {
      const p = g.provinces[r.id]
      return p.owner === owner && !!p.build.port && !p.attacker && r.id !== target
    })
    .sort((a, b) => dist(a, c) - dist(b, c))
  for (const r of ports) {
    const path = coastalPath(berth(r.id), target)
    if (!path || !sendToPort(g, c, r.id)) continue
    c.voyage = { port: r.id, path: [...path, target], target, embarked: false }
    return null
  }
  return 'Uygun liman veya açık deniz yolu yok'
}
type Mission = Extract<Command, { type: 'sortie' }>['mission']
function sortie(g: Game, country: string, planes: Unit[], id: number, mission: Mission) {
  if (!Number.isSafeInteger(id) || !regions[id]) return invalid
  const fighter = mission === 'escort' || mission === 'patrol'
  if (!fighter && !['bomb', 'factory', 'airfield'].includes(mission)) return invalid
  const owner = g.provinces[id].owner
  if (
    owner &&
    owner !== country &&
    !atWar(g, country, owner) &&
    !(fighter && g.alliances.some((pair) => pair.includes(owner) && pair.includes(country)))
  )
    return 'Önce savaş ilan et'
  if (!fighter && mission !== 'bomb' && (!owner || !atWar(g, country, owner))) return 'Düşman bölgesi seç'
  if (mission === 'bomb' && !g.wars.some((pair) => pair.includes(country))) return 'Önce savaş ilan et'
  for (const p of planes) {
    if ((p.kind === 'fighter') !== fighter) return 'Uçak bu görev için uygun değil'
    if (!validBase(g, country, p.base) || p.region !== p.base || p.mission || p.cooldown > 0)
      return 'Uçak hazır değil'
    if (dist(p, regions[id]) > missionRange(p.kind)) return 'Menzil dışında'
  }
  for (const p of planes) {
    p.target = id
    p.mission = mission
    p.path = [id]
  }
  return null
}
export function navyAction(g: Game, country: string, cmd: Command): string | null {
  if (!g.countries[country] || g.countries[country].fallen) return invalid
  if (cmd.type === 'landing') return landing(g, country, cmd.id, cmd.region)
  if (cmd.type === 'autoAir') {
    if (typeof cmd.enabled !== 'boolean') return invalid
    g.countries[country].autoAir = cmd.enabled
    return null
  }
  if (cmd.type === 'sortie') {
    const planes = unitsFor(g, country, cmd.ids, aircraft)
    return planes ? sortie(g, country, planes, cmd.region, cmd.mission) : invalid
  }
  if (cmd.type !== 'sail' && cmd.type !== 'fleet') return invalid
  const picked = unitsFor(g, country, cmd.ids, ship)
  if (!picked) return invalid
  if (cmd.type === 'fleet') {
    const id = picked.length > 1 ? g.nextId++ : undefined
    for (const u of picked) {
      if (id !== undefined) u.fleet = id
      else delete u.fleet
    }
    return null
  }
  if (!water(cmd.region)) return 'Bir deniz bölgesi seç'
  const fleets = new Set(picked.map((u) => u.fleet).filter((id) => id !== undefined))
  const selected = new Set(picked)
  if (fleets.size)
    for (const u of g.units) {
      if (u.owner === country && ship(u) && u.hp > 0 && u.fleet !== undefined && fleets.has(u.fleet))
        selected.add(u)
    }
  const routes = new Map<Unit, number[]>()
  for (const u of selected) {
    const path = waterPath(u.region, cmd.region)
    if (!path) return 'Deniz yolu kapalı'
    // A redirection between centroids must not cut a corner through land.
    if (dist(u, regions[u.region]) > 1e-6 && path[0] !== u.path[0]) path.unshift(u.region)
    routes.set(u, path)
  }
  for (const [u, path] of routes) {
    u.path = path
    u.target = cmd.region
  }
  return null
}

// Flights do not follow sea lanes. A shallow spatial bin lookup updates the
// plane's actual region en route, not the destination's fog at takeoff.
const bins = new Map<number, number[]>()
const cell = (p: Point) => Math.floor(p.x / 4) + 80 * Math.floor(p.y / 4)
function locate(p: Unit) {
  if (!bins.size)
    for (const r of regions) {
      let left = Infinity,
        right = -Infinity,
        top = Infinity,
        bottom = -Infinity
      for (const point of r.polygon) {
        left = Math.min(left, point.x)
        right = Math.max(right, point.x)
        top = Math.min(top, point.y)
        bottom = Math.max(bottom, point.y)
      }
      for (let y = Math.floor(top / 4); y <= Math.floor(bottom / 4); y++)
        for (let x = Math.floor(left / 4); x <= Math.floor(right / 4); x++) {
          const k = x + y * 80
          if (!bins.has(k)) bins.set(k, [])
          bins.get(k)!.push(r.id)
        }
    }
  if (contains(regions[p.region], p)) return
  for (const id of bins.get(cell(p)) ?? [])
    if (contains(regions[id], p)) {
      p.region = id
      return
    }
}

// Air and sea engagements share one local index. No per-gun world scan.
function combatIndex(g: Game) {
  const buckets = new Map<number, Unit[]>(),
    enemies = new Map<string, Set<string>>()
  for (const [a, b] of g.wars) {
    if (!enemies.has(a)) enemies.set(a, new Set())
    if (!enemies.has(b)) enemies.set(b, new Set())
    enemies.get(a)!.add(b)
    enemies.get(b)!.add(a)
  }
  for (const u of g.units)
    if (u.hp > 0 && enemies.has(u.owner)) {
      const key = cell(u)
      if (!buckets.has(key)) buckets.set(key, [])
      buckets.get(key)!.push(u)
    }
  return (u: Unit) => {
    const hostile = enemies.get(u.owner)
    if (!hostile) return
    const range = stats[u.kind].range,
      depth = Math.ceil(range / 4),
      center = cell(u)
    let best: Unit | undefined,
      score = Infinity
    for (let y = -depth; y <= depth; y++)
      for (let x = -depth; x <= depth; x++) {
        const nearby = buckets.get(center + x + y * 80)
        if (!nearby) continue
        for (const v of nearby) {
          if (v.hp <= 0 || !hostile.has(v.owner)) continue
          const d = dist(u, v)
          if (d > range) continue
          let priority = d
          if (u.kind === 'fighter') {
            if (!aircraft(v) || !v.mission) continue
            // An escort will engage interceptors before attacking bombers.
            if (v.kind === (u.mission === 'escort' ? 'fighter' : 'bomber')) priority -= range
          } else {
            if (aircraft(v)) continue
            if (v.kind === 'submarine' && u.kind !== 'destroyer' && !v.cooldown) continue
            if (u.kind === 'destroyer' && v.kind === 'submarine') priority -= range
            if (u.kind !== 'bomber' && !ship(v) && !v.embarked) {
              if (u.kind !== 'battleship' || !berth(v.region).length) continue
              priority += range
            }
          }
          if (priority < score) {
            best = v
            score = priority
          }
        }
      }
    return best
  }
}
type Acquire = ReturnType<typeof combatIndex>
function strike(g: Game, u: Unit, v: Unit) {
  const attack = stats[u.kind],
    defense = stats[v.kind]
  const tech = g.countries[u.owner].tech[attack.tech] - 1
  const protection = g.countries[v.owner].tech[defense.tech] - 1
  const multiplier =
    u.kind === 'destroyer' && v.kind === 'submarine'
      ? 1.6
      : u.kind === 'submarine' && v.kind === 'battleship'
        ? 1.45
        : u.kind === 'battleship' && !ship(v)
          ? 0.55
          : 1
  const power = attack.attack * (1 + tech * 0.09) * (0.55 + (0.45 * u.morale) / 100) * multiplier
  const reduction = 1 + ((defense.defense + defense.armor) * (1 + protection * 0.08)) / 95
  const damage = Math.min(v.hp, Math.max(1, Math.round(power / reduction)))
  v.hp -= damage
  v.morale = Math.max(0, v.morale - 6)
  u.cooldown = u.kind === 'fighter' ? 2 : u.kind === 'destroyer' ? 3 : 5
  g.shots.push({
    id: g.nextId++,
    kind: u.kind,
    time: g.elapsed,
    damage,
    from: { x: u.x, y: u.y },
    to: { x: v.x, y: v.y },
  })
}
function flyHome(p: Unit) {
  p.returning = true
  p.path = [p.base!]
  delete p.stationUntil
}
function flight(g: Game, p: Unit, dt: number, acquire: Acquire) {
  if (!validBase(g, p.owner, p.base)) {
    // An occupied/destroyed airfield cannot magically launch or recover an
    // aircraft. Divert airborne survivors to another field within range.
    if (!p.mission) {
      p.hp = 0
      return
    }
    let nearest = missionRange(p.kind),
      alternate: number | undefined
    for (const r of regions)
      if (validBase(g, p.owner, r.id) && dist(p, r) < nearest) {
        nearest = dist(p, r)
        alternate = r.id
      }
    if (alternate === undefined) {
      p.hp = 0
      return
    }
    p.base = alternate
    flyHome(p)
  }
  if (!p.mission || p.target === undefined) return
  const dest = p.returning ? p.base : p.target,
    r = regions[dest]
  if (p.path.length) {
    move(p, r, stats[p.kind].speed * 0.33 * dt)
    if (dist(p, r) <= 1e-6) {
      p.region = dest
      p.path = []
      if (p.returning) {
        delete p.mission
        delete p.returning
        delete p.target
        p.cooldown = 4
        return
      }
      p.stationUntil = g.elapsed + (p.kind === 'fighter' ? 12 : 2)
    } else locate(p)
  }
  if (p.returning) return
  if (p.kind === 'fighter') {
    if (p.cooldown <= 0) {
      const target = acquire(p)
      if (target) strike(g, p, target)
    }
    if (p.stationUntil !== undefined) {
      const a = g.elapsed * 1.7 + p.id
      p.x = r.x + 0.8 * Math.cos(a)
      p.y = r.y + 0.8 * Math.sin(a)
      locate(p)
      if (g.elapsed >= p.stationUntil) flyHome(p)
    }
    return
  }
  if (p.path.length) return
  const site = g.provinces[p.target]
  // A single payload, always rechecking current hostilities at impact.
  if (p.mission === 'factory' || p.mission === 'airfield') {
    const level = site.build[p.mission] ?? 0
    if (level && atWar(g, p.owner, site.owner)) {
      if (level > 1) site.build[p.mission] = level - 1
      else delete site.build[p.mission]
      g.shots.push({
        id: g.nextId++,
        time: g.elapsed,
        kind: p.kind,
        damage: 1,
        from: { x: p.x - 0.2, y: p.y },
        to: { x: r.x, y: r.y },
      })
      notify(g, 'Hava saldırısı tesise hasar verdi.', 'Air raid damaged a facility.', site.owner)
    }
  } else {
    const target = acquire(p)
    if (target) strike(g, p, target)
  }
  flyHome(p)
}
function shipCombat(g: Game, u: Unit, acquire: Acquire) {
  if (u.cooldown > 0) return
  const target = acquire(u)
  if (target) {
    strike(g, u, target)
    return
  }
  if (u.kind !== 'submarine' || u.path.length) return
  // An unopposed submarine at a trade port intercepts shipping once per day.
  for (const id of regions[u.region].neighbors) {
    const site = g.provinces[id]
    if (!site.build.port || !atWar(g, u.owner, site.owner)) continue
    const owner = g.countries[site.owner]
    const loss = Math.min(owner.money, 30, Math.ceil(owner.income * 0.15))
    if (!loss) continue
    owner.money -= loss
    u.cooldown = 10
    notify(g, 'Denizaltı ablukası: −' + loss, 'Submarine blockade: −' + loss, site.owner)
    break
  }
}

function redirect(g: Game, c: Commander) {
  const v = c.voyage!
  // Hostilities can end during either shoreline crossing. Turn back when
  // still on the home beach, or sail from the new neutral coast.
  if (!water(c.region) && g.provinces[c.region].owner === c.owner) {
    c.target = v.target = c.region
    c.path = v.path = []
    return true
  }
  const starts = water(c.region) ? [c.region] : berth(c.region)
  for (const r of regions
    .filter((r) => g.provinces[r.id].owner === c.owner && berth(r.id).length)
    .sort((a, b) => dist(c, a) - dist(c, b))) {
    const path = coastalPath(starts, r.id)
    if (!path) continue
    c.target = v.target = r.id
    c.path = v.path = [...path, r.id]
    return true
  }
  return false
}
function convoy(g: Game, c: Commander, members: Unit[], dt: number) {
  const v = c.voyage!
  if (!members.length) {
    if (v.embarked) g.commanders = g.commanders.filter((other) => other !== c)
    else delete c.voyage
    return
  }
  if (!v.embarked) {
    const base = g.provinces[v.port]
    const blocked = (e: Entity) => e.region !== v.port && !e.path.length && e.tx === undefined
    if (
      base.owner !== c.owner ||
      !base.build.port ||
      !allowedLanding(g, c.owner, v.target) ||
      blocked(c) ||
      members.some(blocked)
    ) {
      delete c.voyage
      c.order = 'stop'
      delete c.target
      pauseEntity(c)
      for (const u of members) pauseEntity(u)
      notify(g, 'Çıkarma iptal edildi.', 'Landing cancelled.', c.owner)
      return
    }
    const ready = (e: Entity) => e.region === v.port && !e.path.length && e.tx === undefined
    if (base.attacker || !ready(c) || !members.every(ready)) return
    v.embarked = true
    c.path = v.path
    c.target = v.target
    for (const u of members) {
      pauseEntity(u)
      u.embarked = true
    }
  }
  if (!allowedLanding(g, c.owner, v.target)) {
    if (!redirect(g, c)) {
      // With no remaining friendly coast isolated transports suffer attrition.
      for (const u of members) u.hp -= dt * 3
      return
    }
  }
  const speed = 1.6
  cruise(c, speed * dt)
  v.path = c.path
  let distance = 0,
    prior: Point = c
  for (const id of c.path) {
    distance += dist(prior, regions[id])
    prior = regions[id]
  }
  c.eta = distance / speed
  for (const u of members) {
    u.region = c.region
    move(u, c, speed * 1.6 * dt)
  }
  if (c.path.length || members.some((u) => dist(c, u) > 0.1)) return
  delete c.voyage
  const enemy = g.provinces[c.region].owner
  if (enemy !== c.owner) {
    c.order = 'attack'
    c.border = enemy
    c.target = c.region
  } else {
    c.order = 'defend'
    delete c.target
  }
  for (const [i, u] of members.entries()) {
    delete u.embarked
    const a = i * 2.4,
      d = 0.2 + i * 0.04
    const slot = interior(c.region, { x: c.x + d * Math.cos(a), y: c.y + d * Math.sin(a) })
    u.tx = slot.x
    u.ty = slot.y
  }
  notify(g, 'Ordu kıyıya ulaştı.', 'Army reached the shore.', c.owner)
}

// Schedule player flights only. AI strategy, fleet orders and manual missions
// are independent. A player may disable future launches while flights are out.
function autoAir(g: Game, forces: Unit[]) {
  const ready = new Map<string, Unit[]>()
  for (const u of forces) {
    const c = g.countries[u.owner]
    if (
      !aircraft(u) ||
      !g.players[u.owner] ||
      c.fallen ||
      c.autoAir === false ||
      u.mission ||
      u.cooldown > 0 ||
      u.region !== u.base ||
      !validBase(g, u.owner, u.base)
    )
      continue
    const wing = ready.get(u.owner)
    if (wing) wing.push(u)
    else ready.set(u.owner, [u])
  }
  for (const [owner, wing] of ready) {
    const foes = new Set(g.wars.flatMap(([a, b]) => (a === owner ? [b] : b === owner ? [a] : [])))
    if (!foes.size) continue
    const intel = sight(g, owner)
    // Count contacts by province, not by rendered stack. Reserve one target
    // for each outbound aircraft so squadrons spread across nearby fronts.
    const targets = new Map<number, number>(),
      threats = new Map<number, number>(),
      cover = new Map<number, number>()
    for (const v of g.units) {
      if (!foes.has(v.owner) || !intel.canSee(v) || (aircraft(v) && !v.mission)) continue
      const territory = g.provinces[v.region].owner
      if (territory && territory !== owner && !foes.has(territory)) continue
      const contacts = aircraft(v) ? threats : targets
      contacts.set(v.region, (contacts.get(v.region) ?? 0) + 1)
    }
    for (const p of forces) {
      if (p.owner !== owner || p.returning || !p.mission || p.target === undefined) continue
      const region = p.target
      if (p.kind === 'bomber') {
        if (p.mission === 'bomb') targets.set(region, (targets.get(region) ?? 0) - 1)
        cover.set(region, (cover.get(region) ?? 0) + 1)
      } else if (p.kind === 'fighter') {
        const jobs = p.mission === 'escort' ? cover : threats
        jobs.set(region, (jobs.get(region) ?? 0) - 1)
      }
    }
    const dispatch = (p: Unit, jobs: Map<number, number>, mission: Mission) => {
      let nearest = missionRange(p.kind),
        region: number | undefined
      for (const [id, count] of jobs) {
        if (count <= 0) continue
        const d = dist(p, regions[id])
        if (d <= nearest) {
          nearest = d
          region = id
        }
      }
      if (region === undefined || sortie(g, owner, [p], region, mission)) return false
      jobs.set(region, jobs.get(region)! - 1)
      return true
    }
    for (const p of wing)
      if (p.kind === 'bomber' && dispatch(p, targets, 'bomb'))
        cover.set(p.target!, (cover.get(p.target!) ?? 0) + 1)
    for (const p of wing)
      if (p.kind === 'fighter' && !dispatch(p, threats, 'patrol')) dispatch(p, cover, 'escort')
  }
}

export function stepNavy(g: Game, dt: number) {
  const troops = new Map<number, Unit[]>()
  for (const c of g.commanders) if (c.voyage) troops.set(c.id, [])
  const forces: Unit[] = []
  for (const u of g.units) {
    if (u.hp <= 0) continue
    if (u.commander !== undefined) troops.get(u.commander)?.push(u)
    if (!aircraft(u) && !ship(u)) continue
    if (u.cooldown > 0) u.cooldown = Math.max(0, u.cooldown - dt)
    if (ship(u)) {
      cruise(u, stats[u.kind].speed * 0.33 * dt)
      if (!u.path.length) delete u.target
    }
    forces.push(u)
  }
  for (const c of g.commanders) if (c.voyage) convoy(g, c, troops.get(c.id)!, dt)
  // Once per simulation second, including after loading an old campaign.
  if (g.wars.length && Math.floor(g.elapsed + 1e-7) > Math.floor(g.elapsed - dt + 1e-7)) autoAir(g, forces)
  const acquire = g.wars.length ? combatIndex(g) : () => undefined
  for (const u of forces)
    if (u.hp > 0) {
      if (aircraft(u)) flight(g, u, dt, acquire)
      else if (g.wars.length) shipCombat(g, u, acquire)
    }
}

const navalTargets = regions.filter((r) => (r.port || r.city) && r.neighbors.some(water))
const cities = regions.filter((r) => r.city)

/** AI receives the same intelligence and validates orders exactly as humans.
 * Visible fronts first, then public enemy cities and known coastal approaches. */
export function aiNavy(g: Game, owner: string) {
  const foes = new Set(g.wars.flatMap(([a, b]) => (a === owner ? [b] : b === owner ? [a] : [])))
  if (!foes.size) return
  const intel = sight(g, owner)
  const seen = g.units.filter((u) => foes.has(u.owner) && intel.canSee(u))
  const coasts = navalTargets.filter((r) => foes.has(g.provinces[r.id].owner))
  const aircraftTarget = cities.filter((r) => foes.has(g.provinces[r.id].owner))
  const own = g.units.filter((u) => u.owner === owner && u.hp > 0)
  const cover: number[] = []
  for (const u of own)
    if (u.kind === 'bomber' && !u.mission && !u.cooldown) {
      const v = seen.filter((v) => !aircraft(v)).sort((a, b) => dist(a, u) - dist(b, u))[0]
      const fallback = aircraftTarget.sort((a, b) => dist(a, u) - dist(b, u))[0]
      const region = v && dist(u, regions[v.region]) <= missionRange(u.kind) ? v.region : fallback?.id
      if (region === undefined) continue
      const mission = region === v?.region ? 'bomb' : 'factory'
      if (!navyAction(g, owner, { type: 'sortie', ids: [u.id], region, mission })) cover.push(region)
    }
  for (const u of own) {
    if (u.kind === 'fighter' && !u.mission && !u.cooldown) {
      const nearby = seen.filter((v) => aircraft(v) && v.mission).sort((a, b) => dist(a, u) - dist(b, u))[0]
      const escort = cover.find((i) => dist(u, regions[i]) <= missionRange(u.kind))
      const region = nearby?.region ?? escort ?? u.region
      const mission = region === escort ? 'escort' : 'patrol'
      navyAction(g, owner, { type: 'sortie', ids: [u.id], region, mission })
    } else if (ship(u) && !u.path.length) {
      const enemy = seen
        .filter((v) => ship(v) && waterPath(u.region, v.region))
        .sort((a, b) => dist(a, u) - dist(b, u))[0]
      let region = enemy?.region
      if (!enemy)
        for (const r of coasts.sort((a, b) => dist(a, u) - dist(b, u))) {
          const path = coastalPath([u.region], r.id)
          if (path) {
            region = path[path.length - 1]
            break
          }
        }
      if (region !== undefined && region !== u.region)
        navyAction(g, owner, { type: 'sail', ids: [u.id], region })
    }
  }
}

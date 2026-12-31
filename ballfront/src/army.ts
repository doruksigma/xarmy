import { regions } from './atlas'
import { config } from './balance'
import { land, skills } from './contract'
import type { Command, Commander, Game, Unit } from './contract'
import { atWar, canPass } from './diplomacy'
import { newProgress } from './squad-progress'
import { reviewOrders } from './squad-orders'
import { arrive, followStack, mergeArrivals, prune, settle } from './stack-physics'
import { fight, resupply } from './ground-combat'
import { eta, formFront, groundSpeed, hasFront, offset } from './ground-front'
import { dist, landAt, landPath, march, pauseEntity, reachable, setPath } from './ground-routes'

export { reachableBorders } from './ground-routes'

const invalid = 'Geçersiz emir'
const badName = 'Geçersiz komutan adı'
const full = 'Komutan kapasitesi dolu'
const noPath = 'Bu hedefe kara yolu yok'
const transport = 'Nakliye sürüyor'
const peace = 'Önce savaş ilan et'
const validName = (name: string) =>
  typeof name === 'string' &&
  name.trim().length > 0 &&
  name.length <= 32 &&
  !/[\u0000-\u001F\u007F\u202a-\u202e]/.test(name)
const isLand = (u: Unit) => (land as readonly string[]).includes(u.kind)

/** Setup helper. All player and AI recruitment pays through armyAction. */
export function makeCommander(g: Game, owner: string, region: number, name: string): Commander {
  const { x, y } = regions[region]
  const c: Commander = {
    id: g.nextId++,
    owner,
    region,
    x,
    y,
    path: [],
    ...newProgress(name),
    order: 'stop',
  }
  g.commanders.push(c)
  return c
}

function members(g: Game, c: Commander) {
  return g.units.filter(
    (u) => u.commander === c.id && u.owner === c.owner && u.hp > 0 && !u.embarked && isLand(u),
  )
}

function cancel(c: Commander) {
  delete c.target
  delete c.voyage
  c.eta = 0
  pauseEntity(c)
}

function regroup(g: Game, c: Commander) {
  if (hasFront(c) && formFront(g, c)) return
  const batch = members(g, c)
  const goal = c.path.at(-1) ?? c.region
  batch.forEach((u, i) => {
    const route = landPath(g, c.owner, u.region, goal)
    if (route) setPath(u, route, offset(goal, i))
  })
  eta(g, c, batch)
}

/** Verify the entire route before modifying any unit or overriding its order. */
export function sendToPort(g: Game, c: Commander, target: number): boolean {
  return (
    !c.voyage?.embarked &&
    g.provinces[target]?.owner === c.owner &&
    !!g.provinces[target].build.port &&
    moveTo(g, c, target, 'move')
  )
}

function moveTo(g: Game, c: Commander, target: number, order: 'move' | 'retreat') {
  const route = landPath(g, c.owner, c.region, target)
  if (!route) return false
  // Reuse A* results for units leaving the same district. Each ball still
  // consumes a separate path and crosses the shared edge in its own lane.
  const cache = new Map<number, number[] | null>([[c.region, route]])
  const batch = members(g, c).filter((u) => !u.stack || u.id === u.stack),
    routes = batch.map((u) => {
      if (!cache.has(u.region)) cache.set(u.region, landPath(g, c.owner, u.region, target))
      return cache.get(u.region)?.slice() ?? null
    })
  if (order === 'move' && routes.some((path) => !path)) return false
  cancel(c)
  delete c.border
  c.order = order
  c.target = target
  setPath(c, route, regions[target])
  batch.forEach((u, i) => {
    const path = routes[i]
    if (path) {
      // Manual columns share their final rendezvous, not their waypoints.
      // Avoid a visible jump from a formation offset on the last frame.
      const meet = c.manual && g.provinces[target].owner === c.owner
      setPath(u, path, meet ? regions[target] : offset(target, i))
    } else pauseEntity(u) // an isolated unit cannot jump over a blockade
  })
  eta(g, c, batch)
  return true
}

function retreat(g: Game, c: Commander) {
  const friendly = [...reachable(g, c.owner, c.region)].filter((id) => g.provinces[id].owner === c.owner)
  if (!friendly.length) return false
  const danger = new Set<number>()
  for (const u of g.units)
    if (u.hp > 0 && !u.embarked && isLand(u) && atWar(g, c.owner, u.owner)) danger.add(u.region)
  const value = (id: number) => {
    const threatened = regions[id].neighbors.some(
      (n) => danger.has(n) || atWar(g, c.owner, g.provinces[n].owner),
    )
    return (
      (danger.has(id) ? 1000 : threatened ? 500 : 0) +
      (g.provinces[id].supplied === false ? 200 : 0) +
      dist(c, regions[id])
    )
  }
  const target = friendly.reduce((best, id) => (value(best) <= value(id) ? best : id))
  return moveTo(g, c, target, 'retreat')
}

function order(g: Game, c: Commander, cmd: Extract<Command, { type: 'order' }>): string | null {
  const { order, region } = cmd
  if (region !== undefined && !landAt(region)) return noPath
  if (order === 'stop' || order === 'defend') {
    cancel(c)
    c.order = order
    for (const u of members(g, c)) pauseEntity(u)
    return null
  }
  if (order === 'move') return region !== undefined && moveTo(g, c, region, order) ? null : noPath
  if (order === 'retreat') return retreat(g, c) ? null : noPath
  if (order !== 'guard' && order !== 'attack' && order !== 'advance') return invalid
  if (order !== 'guard' && !members(g, c).length) return 'Önce bir birlik ata'
  const foreign = region === undefined ? undefined : g.provinces[region].owner
  const explicit = cmd.border ?? (foreign !== c.owner ? foreign : undefined)
  if (
    explicit !== undefined &&
    (!Object.hasOwn(g.countries, explicit) || explicit === c.owner || g.countries[explicit].fallen)
  )
    return invalid
  if (explicit && order !== 'guard' && !atWar(g, c.owner, explicit)) return peace
  const available = new Map<string, number>()
  const accessible = reachable(g, c.owner, c.region)
  for (const from of accessible)
    if (g.provinces[from].owner === c.owner) {
      for (const next of regions[from].neighbors) {
        const target = g.provinces[next].owner
        if (
          !target ||
          target === c.owner ||
          (explicit && target !== explicit) ||
          (order !== 'guard' && !atWar(g, c.owner, target))
        )
          continue
        const score = dist(regions[from], region === undefined ? c : regions[region])
        if (score < (available.get(target) ?? Infinity)) available.set(target, score)
      }
    }
  if (!available.size) return order !== 'guard' && !g.wars.some((w) => w.includes(c.owner)) ? peace : noPath
  const choice =
    c.border && available.has(c.border) && region === undefined
      ? c.border
      : [...available].sort(([, a], [, b]) => a - b)[0][0]
  cancel(c)
  c.order = order
  c.border = choice
  c.target = region
  formFront(g, c, accessible)
  return null
}

export function armyAction(g: Game, owner: string, cmd: Command): string | null {
  if (!Object.hasOwn(g.countries, owner) || g.countries[owner].fallen || g.winners) return invalid
  if (cmd.type === 'create') {
    if (!validName(cmd.name)) return badName
    if (!landAt(cmd.region) || g.provinces[cmd.region].owner !== owner || g.provinces[cmd.region].attacker)
      return invalid
    if (g.countries[owner].money < config.commander) return 'Yetersiz para'
    g.countries[owner].money -= config.commander
    makeCommander(g, owner, cmd.region, cmd.name.trim())
    return null
  }
  if (cmd.type === 'remove') {
    const u = g.units.find((t) => t.id === cmd.unit && t.hp > 0 && t.owner === owner)
    if (!u || !u.commander || !isLand(u)) return invalid
    const prior = g.commanders.find((c) => c.id === u.commander)
    if (u.embarked || prior?.voyage) return transport
    delete u.commander
    pauseEntity(u)
    if (prior && hasFront(prior)) formFront(g, prior)
    return null
  }
  if (!('id' in cmd)) return invalid
  const c = g.commanders.find((v) => v.owner === owner && v.id === cmd.id)
  if (!c) return invalid
  if (cmd.type === 'rename') {
    if (!validName(cmd.name)) return badName
    c.name = cmd.name.trim()
    return null
  }
  if (cmd.type === 'skill') {
    if (c.manual || !skills.includes(cmd.skill) || g.units.some((u) => u.commander === c.id && u.squad))
      return invalid
    if (c.points < 1) return 'Özellik puanı yok'
    c.points--
    c.skills[cmd.skill]++
    return null
  }
  if (c.voyage?.embarked) return transport
  if (cmd.type === 'order') {
    const old = hasFront(c) ? c.border : undefined
    const result = order(g, c, cmd)
    if (old && !result && (old !== c.border || !hasFront(c))) {
      const other = g.commanders.find((v) => v.owner === owner && v.border === old && hasFront(v))
      if (other) formFront(g, other)
    }
    return result
  }
  if (c.voyage) return transport
  const free =
    config.capacity -
    g.units.filter((u) => u.commander === c.id && u.owner === owner && u.hp > 0 && isLand(u)).length
  if (free <= 0) return full
  if (cmd.type === 'assign') {
    const u = g.units.find((t) => t.id === cmd.unit && t.hp > 0 && t.owner === owner)
    if (!u || u.commander === c.id) return invalid
    if (!isLand(u)) return 'Yalnızca kara birlikleri atanabilir'
    const prior = g.commanders.find((a) => a.id === u.commander)
    if (u.embarked || prior?.voyage) return transport
    if (!landPath(g, owner, u.region, c.path.at(-1) ?? c.region)) return noPath
    // A single foreign key makes transfers atomic even with two clients.
    delete u.stack
    u.commander = c.id
    pauseEntity(u)
    regroup(g, c)
    if (prior && hasFront(prior) && prior.border !== c.border) formFront(g, prior)
    return null
  }
  if (cmd.type === 'reinforce') {
    const goal = c.path.at(-1) ?? c.region
    const candidates = g.units
      .filter((u) => u.owner === owner && u.hp > 0 && !u.commander && !u.embarked && isLand(u))
      .sort((a, b) => dist(a, c) - dist(b, c))
    let n = 0
    for (const u of candidates)
      if (landPath(g, owner, u.region, goal)) {
        delete u.stack
        u.commander = c.id
        pauseEntity(u)
        if (++n === free) break
      }
    if (!n) return 'Ulaşılabilir yedek yok'
    regroup(g, c)
    return null
  }
  return invalid
}

type Planning = {
  next: number
  owners: string[]
  ports: Uint8Array
  transit: Map<string, string>
  signatures: Map<number, string>
}
const plans = new WeakMap<Game, Planning>()

// A serverless room gets a new object on every read. Remember the previous
// review, including pending territory changes, without exposing it to clients.
export interface PlanningCheckpoint {
  atlas: number
  next: number
  dirty: [number, string, number][]
  transit: [string, string][]
  signatures: [number, string][]
}
export function checkpoint(g: Game): PlanningCheckpoint | undefined {
  const p = plans.get(g)
  if (!p) return
  const dirty: PlanningCheckpoint['dirty'] = []
  for (let i = 0; i < g.provinces.length; i++) {
    const cell = g.provinces[i]
    if (cell.owner !== p.owners[i] || Number(!!cell.build.port) !== p.ports[i])
      dirty.push([i, p.owners[i], p.ports[i]])
  }
  return {
    atlas: g.provinces.length,
    next: p.next,
    dirty,
    transit: [...p.transit],
    signatures: [...p.signatures],
  }
}
export function restorePlanning(g: Game, previous?: PlanningCheckpoint) {
  if (!previous || previous.atlas !== g.provinces.length) return
  const owners = new Array<string>(previous.atlas)
  const ports = new Uint8Array(previous.atlas)
  for (let i = 0; i < previous.atlas; i++) {
    owners[i] = g.provinces[i].owner
    ports[i] = g.provinces[i].build.port ? 1 : 0
  }
  for (const [i, owner, port] of previous.dirty) {
    owners[i] = owner
    ports[i] = port
  }
  plans.set(g, {
    owners,
    ports,
    next: previous.next,
    transit: new Map(previous.transit),
    signatures: new Map(previous.signatures),
  })
}

/** Respond only to material changes in the assigned theater, and only once
 * per second. Quiet armies stay put, even when another war changes the map. */
function review(g: Game, groups: Map<number, Unit[]>) {
  let plan = plans.get(g)
  const changed = new Set<string>()
  let supplyChanged = !plan
  if (!plan) {
    plan = {
      next: 0,
      owners: g.provinces.map((p) => p.owner),
      ports: new Uint8Array(g.provinces.length),
      transit: new Map(),
      signatures: new Map(),
    }
    plans.set(g, plan)
  }
  plan.next = g.elapsed + 1
  for (let i = 0; i < g.provinces.length; i++) {
    const p = g.provinces[i]
    const port = p.build.port ? 1 : 0
    if (plan.ports[i] !== port) {
      supplyChanged = true
      plan.ports[i] = port
    }
    if (plan.owners[i] === p.owner) continue
    changed.add(plan.owners[i])
    changed.add(p.owner)
    plan.owners[i] = p.owner
  }
  resupply(g, supplyChanged || changed.size > 0)
  // A treaty on another continent must not cancel every front's route.
  // Reconsider access only for its users and when a transit nation changes.
  const transit = new Map<string, string>()
  const permit = (visitor: string, host: string) => {
    transit.set(visitor, (transit.get(visitor) ?? '') + '/' + host)
  }
  for (const [a, b] of g.alliances) {
    permit(a, b)
    permit(b, a)
  }
  for (const [visitor, host] of g.access) permit(visitor, host)
  const repath = new Set<string>()
  for (const [id, access] of transit)
    if (
      access !== plan.transit.get(id) ||
      (changed.size && access.split('/').some((ally) => changed.has(ally)))
    )
      repath.add(id)
  for (const id of plan.transit.keys()) if (!transit.has(id)) repath.add(id)
  plan.transit = transit
  // Prune wiped-out squads once per review, retaining the country-wide
  // instruction for the next army. Embarked soldiers still hold their slots.
  const living = new Set<number>()
  for (const u of g.units) if (u.hp > 0 && u.squad) living.add(u.squad)
  for (const country of Object.values(g.countries)) {
    if (!country.squadProgress) continue
    for (const id of Object.keys(country.squadProgress)) {
      if (!living.has(+id)) delete country.squadProgress[+id]
    }
  }
  for (const id of Object.keys(g.players)) reviewOrders(g, id, living)
  const scheduled = new Map<string, Commander>()
  const signatures = new Map<number, string>()
  for (const c of g.commanders) {
    if (c.voyage) continue
    if (c.border && c.order !== 'guard' && hasFront(c) && !atWar(g, c.owner, c.border)) c.order = 'guard'
    const members = groups.get(c.id) ?? []
    eta(g, c, members)
    if (!hasFront(c)) continue
    const key = c.owner + '/' + c.border
    const state = key + '/' + c.order + '/' + members.map((u) => u.id).join(',')
    signatures.set(c.id, state)
    if (
      repath.has(c.owner) ||
      changed.has(c.owner) ||
      changed.has(c.border!) ||
      plan.signatures.get(c.id) !== state
    ) {
      scheduled.set(key, c)
    }
  }
  plan.signatures = signatures
  for (const c of scheduled.values()) formFront(g, c)
}

export function stepArmy(g: Game, dt: number): void {
  if (g.winners || !Number.isFinite(dt) || dt <= 0) return
  const plan = plans.get(g)
  const due = !plan || plan.next <= g.elapsed || plan.next - g.elapsed > 1.001
  const leaders = new Map<number, Commander>()
  let regroup = false
  for (const c of g.commanders) {
    leaders.set(c.id, c)
    if (c.regroup) regroup = true
  }
  // The per-commander rosters are only used by the periodic front review
  // and explicit rendezvous. Most movement ticks need neither.
  const groups = new Map<number, Unit[]>()
  if (due || regroup) {
    for (const u of g.units)
      if (u.commander && u.hp > 0 && !u.embarked && isLand(u)) {
        const list = groups.get(u.commander)
        if (list) list.push(u)
        else groups.set(u.commander, [u])
      }
    if (due) review(g, groups)
  }
  for (const c of g.commanders)
    if (!c.voyage?.embarked && (c.path.length || c.tx !== undefined)) {
      if (c.path.some((id) => !canPass(g, c.owner, g.provinces[id].owner))) pauseEntity(c)
      else march(c, dt, groundSpeed(g, c))
    }
  const pace = new Map<number, number>()
  for (const u of g.units)
    if (u.stack && !u.embarked && u.hp > 0) {
      pace.set(
        u.stack,
        Math.min(pace.get(u.stack) ?? Infinity, groundSpeed(g, leaders.get(u.commander ?? -1), u)),
      )
    }
  for (const u of g.units)
    if (
      u.hp > 0 &&
      !u.embarked &&
      isLand(u) &&
      (!u.stack || u.stack === u.id) &&
      (u.path.length || u.tx !== undefined)
    ) {
      const c = leaders.get(u.commander ?? -1)
      if (!c || c.owner !== u.owner) {
        pauseEntity(u)
        continue
      }
      if (
        u.path.some((id, i) => {
          const next = g.provinces[id].owner
          return (
            !canPass(g, u.owner, next) &&
            !(
              i === u.path.length - 1 &&
              c.border === next &&
              (c.order === 'attack' || c.order === 'advance') &&
              atWar(g, u.owner, next)
            )
          )
        })
      )
        pauseEntity(u)
      else {
        march(u, dt, (u.stack && pace.get(u.stack)) || groundSpeed(g, c, u))
        if (
          c.manual &&
          !c.regroup &&
          !c.voyage &&
          (c.order === 'move' || c.order === 'retreat') &&
          c.target === u.region &&
          !u.path.length &&
          u.tx === undefined
        )
          arrive(g, u)
      }
    }
  if (pace.size) followStack(g)
  // Visual consolidation happens only after all requested soldiers arrive.
  // A different order can still take a soldier out of the rendezvous.
  let finished = false
  for (const [id, row] of groups) {
    const c = leaders.get(id)
    if (!c?.regroup || c.target === undefined || c.order !== 'move') continue
    if (g.provinces[c.target].owner !== c.owner) {
      delete c.regroup
      continue
    }
    if (row.every((u) => u.region === c.target && !u.path.length && u.tx === undefined)) {
      settle(
        row.sort((a, b) => a.id - b.id),
        regions[c.target],
      )
      finished = true
    }
  }
  if (finished) prune(g)
  mergeArrivals(g)
  fight(g, dt, leaders)
}

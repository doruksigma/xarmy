import { armyAction, makeCommander } from './army'
import { regions } from './atlas'
import { armyMarkers, columnIds, stacks, landBall } from './balls-view'
import { config } from './balance'
import type { Command, Game, SquadOrder, Unit } from './contract'
import { atWar } from './diplomacy'
import { dist, landAt, reachable } from './ground-routes'
import { navyAction } from './navy'
import { newProgress } from './squad-progress'
import { rememberOrder, forgetSquad } from './squad-orders'
import { followStack, prune, splitStack } from './stack-physics'

const invalid = 'Geçersiz birlik veya emir'
type BallCommand = Extract<Command, { type: 'balls' | 'split' | 'embark' | 'squad' | 'disband' }>
type Plan = { groups: Unit[][]; border?: string }

// A theater may have disconnected islands. Never send a unit to a frontier
// on another landmass. Prefer nearer assignments while balancing the fronts.
function distribute(
  g: Game,
  owner: string,
  groups: Unit[][],
  guard: boolean,
  explicit?: string,
  reinforcing = false,
) {
  // A trickle of one recruit at a time should fill the least defended
  // frontier instead of always choosing the nearest one to the barracks.
  const assigned = new Map<string, number>()
  if (reinforcing && !explicit) {
    const leaders = new Map(g.commanders.map((c) => [c.id, c]))
    for (const u of g.units) {
      if (u.owner !== owner || !u.commander || !landBall(u)) continue
      const c = leaders.get(u.commander)
      if (c?.border && ['guard', 'attack', 'advance'].includes(c.order))
        assigned.set(c.border, (assigned.get(c.border) ?? 0) + 1)
    }
  }
  const plans: Plan[] = []
  const components = new Map<number, Map<string, { border: string; groups: Unit[][]; points: number[] }>>()
  for (const group of groups) {
    const first = group[0]
    let choices = components.get(first.region)
    if (!choices) {
      choices = new Map()
      const access = reachable(g, owner, first.region)
      for (const from of access) {
        if (g.provinces[from].owner !== owner) continue
        components.set(from, choices)
        for (const to of regions[from].neighbors) {
          const border = g.provinces[to].owner
          if (
            !border ||
            border === owner ||
            (explicit && explicit !== border) ||
            g.countries[border].fallen ||
            (!guard && !atWar(g, owner, border))
          )
            continue
          let plan = choices.get(border)
          if (!plan) {
            plan = { border, groups: [], points: [] }
            choices.set(border, plan)
          }
          plan.points.push(from)
        }
      }
    }
    let best: Plan | undefined,
      value = Infinity
    for (const candidate of choices.values()) {
      const score =
        1000 * (candidate.groups.length + (assigned.get(candidate.border) ?? 0)) +
        candidate.points.reduce((n, id) => Math.min(n, dist(first, regions[id])), Infinity)
      if (score < value) {
        value = score
        best = candidate
      }
    }
    if (!best) continue
    if (!best.groups.length) plans.push(best)
    best.groups.push(group)
  }
  return plans
}

// A named formation is a set of real soldiers. It survives changes to
// city markers and has no physical unit or independent damage of its own.
function commandGroup(g: Game, owner: string, cmd: Extract<BallCommand, { type: 'squad' | 'disband' }>) {
  if (cmd.type === 'disband') {
    if (!Number.isSafeInteger(cmd.id) || cmd.id <= 0) return invalid
    let found = false
    for (const u of g.units)
      if (u.owner === owner && u.squad === cmd.id) {
        delete u.squad
        delete u.squadName
        found = true
      }
    if (found) forgetSquad(g, owner, cmd.id)
    return found ? null : invalid
  }
  const name = typeof cmd.name === 'string' ? cmd.name.trim() : ''
  if (!/^[\p{Letter}\p{Number} ._'-]{1,28}$/u.test(name)) return 'Geçersiz ad'
  if (!Array.isArray(cmd.ids) || !cmd.ids.length) return invalid
  if (cmd.ids.length > config.capacity) return 'Komutan kapasitesi dolu'
  const ids = new Set(cmd.ids)
  const chosen = g.units.filter((u) => u.owner === owner && landBall(u) && ids.has(u.id))
  if (chosen.length !== cmd.ids.length) return invalid
  const prior = chosen[0].squad
  const whole =
    prior &&
    chosen.every((u) => u.squad === prior) &&
    !g.units.some((u) => u.squad === prior && !ids.has(u.id))
  // A recruit can arrive between the client snapshot and the server tick.
  // A stale rename must never turn into a paid regrouping order.
  if (cmd.rename !== undefined && (!whole || cmd.rename !== prior)) return invalid
  if (whole) {
    if (chosen[0].squadName === name) return 'Bu grubun zaten komutanı var'
    for (const u of chosen) u.squadName = name
    const c = g.countries[owner]
    const progress = ((c.squadProgress ??= {})[prior] ??= newProgress(name))
    progress.name = name
    if (c.stats.best?.squad === prior) c.stats.best.name = name
    return null
  }
  if (g.countries[owner].money < config.commander) return 'Yetersiz para'
  const previous = new Set(chosen.map((u) => u.squad))
  const key = g.nextId++
  const ledger = (g.countries[owner].squadProgress ??= {})
  ledger[key] = newProgress(name)
  g.countries[owner].money -= config.commander
  for (const u of chosen) {
    u.squad = key
    u.squadName = name
  }
  delete g.countries[owner].reinforcementOrder
  for (const id of previous) if (id && !g.units.some((u) => u.squad === id)) forgetSquad(g, owner, id)
  return null
}

function setMarker(units: Unit[]) {
  for (const u of units) {
    if (units.length === 1) delete u.stack
    else u.stack = units[0].id
  }
}

export function ballAction(g: Game, owner: string, cmd: BallCommand, reinforcing = false): string | null {
  if (cmd.type === 'squad' || cmd.type === 'disband') return commandGroup(g, owner, cmd)
  const requestedSquad = cmd.type === 'balls' ? cmd.squad : undefined
  if (cmd.type === 'balls' && requestedSquad !== undefined) {
    if (!Number.isSafeInteger(requestedSquad) || requestedSquad <= 0 || cmd.merge) return invalid
    // A newly produced soldier can have joined this squad since the last
    // snapshot. Resolve the live roster by owner, not from client-provided IDs.
    const squad = g.units.filter((u) => u.owner === owner && u.squad === requestedSquad && landBall(u))
    if (!squad.length || squad.length > config.capacity) return invalid
    const ids = columnIds([squad])
    const members = squad.map((u) => u.id)
    if (
      !Array.isArray(cmd.ids) ||
      !cmd.ids.length ||
      new Set(cmd.ids).size !== cmd.ids.length ||
      cmd.ids.some((id) => !ids.includes(id) && !members.includes(id)) ||
      (cmd.members !== undefined &&
        (!Array.isArray(cmd.members) ||
          !cmd.members.length ||
          new Set(cmd.members).size !== cmd.members.length ||
          cmd.members.some((id) => !members.includes(id))))
    )
      return invalid
    const prior = g.countries[owner].squadOrders?.[requestedSquad]
    if (cmd.order === 'defend' && prior && prior.order !== 'move') {
      cmd = { ...cmd, order: 'guard', border: prior.border, region: prior.region }
    }
    cmd = { ...cmd, ids, members }
  }
  // Split and transport are addressed by one map marker. Resolve its
  // full roster here, before checking ownership and pending naval orders.
  const marker =
    cmd.type === 'balls' ? undefined : armyMarkers(g, owner).find((row) => row.some((u) => u.id === cmd.id))
  const ids = cmd.type === 'balls' ? cmd.ids : marker?.map((u) => u.id)
  if (!Array.isArray(ids) || !ids.length) return invalid
  const unverified = new Set(ids)
  if (ids.length !== unverified.size) return invalid
  const chosen: Unit[][] = []
  for (const group of stacks(g, owner)) {
    let selected = false
    for (const u of group) if (unverified.delete(u.id)) selected = true
    if (selected) chosen.push(group)
  }
  if (unverified.size) return invalid
  const inTransit = new Set(g.commanders.filter((c) => c.voyage).map((c) => c.id))
  if (chosen.some((group) => group.some((u) => u.commander && inTransit.has(u.commander))))
    return 'Nakliye sürüyor'
  if (cmd.type === 'split') {
    if (!marker) return invalid
    const result = splitStack(g, marker, cmd.percent)
    if (!result) rememberOrder(g, owner, marker)
    return result
  }
  if (
    cmd.type === 'balls' &&
    cmd.merge &&
    (cmd.order !== 'move' ||
      cmd.members ||
      chosen.length < 2 ||
      cmd.region === undefined ||
      g.provinces[cmd.region]?.owner !== owner ||
      chosen.some((group) => group[0].region !== cmd.region))
  )
    return invalid
  // A stack may contain troops of several commanders. A selection of
  // individual IDs is accepted only inside the explicitly targeted stacks.
  const remainders: { rest: Unit[]; selected: Unit[] }[] = []
  if (cmd.type === 'balls' && cmd.members !== undefined) {
    if (!Array.isArray(cmd.members) || !cmd.members.length) return invalid
    const roster = new Set(cmd.members)
    if (roster.size !== cmd.members.length) return invalid
    const missing = new Set(roster)
    for (let i = 0; i < chosen.length; i++) {
      const all = chosen[i]
      const selected = all.filter((u) => missing.delete(u.id))
      if (!selected.length) return invalid
      if (selected.length !== all.length) {
        chosen[i] = selected
        remainders.push({ rest: all.filter((u) => !roster.has(u.id)), selected })
      }
    }
    if (missing.size) return invalid
  }
  let plans: Plan[] = [{ groups: chosen }]
  let directive: SquadOrder | undefined
  if (cmd.type === 'balls' && cmd.order === 'move' && !cmd.merge && cmd.region !== undefined)
    directive = { order: 'move', region: cmd.region }
  const spread = cmd.type === 'balls' && ['guard', 'attack', 'advance'].includes(cmd.order)
  if (spread && cmd.type === 'balls') {
    if (cmd.region !== undefined && !landAt(cmd.region)) return invalid
    const regionOwner = cmd.region === undefined ? undefined : g.provinces[cmd.region].owner
    const explicit = cmd.border ?? (regionOwner !== owner ? regionOwner : undefined)
    if (explicit && (!Object.hasOwn(g.countries, explicit) || explicit === owner)) return invalid
    const guard = cmd.order === 'guard'
    if (!guard && (explicit ? !atWar(g, owner, explicit) : !g.wars.some((w) => w.includes(owner))))
      return 'Önce savaş ilan et'
    plans = distribute(
      g,
      owner,
      chosen.flatMap((group) => group.map((unit) => [unit])),
      guard,
      explicit,
      reinforcing,
    )
    directive = { order: cmd.order as SquadOrder['order'] }
    if (explicit) directive.border = explicit
    if (cmd.region !== undefined) directive.region = cmd.region
    if (!plans.length) return 'Bu hedefe kara yolu yok'
  }
  // Only authority-validated IDs may be detached. The temporary route handles
  // are never sold, counted as troops or directly addressable over the wire.
  for (const plan of plans) {
    const members = plan.groups.flat(),
      first = members[0]
    const old = members.map((u) => u.commander)
    const oldMarkers = members.map((u) => u.stack)
    for (const group of plan.groups) setMarker(group)
    const saved = g.commanders.slice()
    const c = makeCommander(g, owner, first.region, '')
    c.manual = true
    if (cmd.type === 'balls' && cmd.merge) c.regroup = true
    c.x = first.x
    c.y = first.y
    for (const u of members) u.commander = c.id
    prune(g, new Set(old))
    const error =
      cmd.type === 'embark'
        ? navyAction(g, owner, { type: 'landing', id: c.id, region: cmd.region })
        : armyAction(g, owner, {
            type: 'order',
            order: cmd.order,
            id: c.id,
            region: cmd.region,
            border: plan.border,
          })
    if (error) {
      g.commanders = saved
      g.nextId--
      members.forEach((u, i) => {
        if (oldMarkers[i] === undefined) delete u.stack
        else u.stack = oldMarkers[i]
        if (old[i] === undefined) delete u.commander
        else u.commander = old[i]
      })
      return error
    }
    if (cmd.type === 'embark' || (cmd.order !== 'stop' && cmd.order !== 'defend'))
      for (const u of members) delete u.separate
  }
  // Remaining soldiers keep their old standing orders and never follow
  // the selected half. Old and new leaders must not share a mutable path.
  for (const { rest: row, selected } of remainders) {
    if (!plans.some((plan) => plan.groups.some((group) => group.includes(selected[0])))) continue
    setMarker(row)
    row[0].path = row[0].path.slice()
  }
  followStack(g)
  if (!reinforcing) rememberOrder(g, owner, chosen.flat(), directive)
  return null
}

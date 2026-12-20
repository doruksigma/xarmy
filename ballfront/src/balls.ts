import { armyAction, makeCommander } from './army'
import { regions } from './atlas'
import { stacks } from './balls-view'
import type { Command, Game, Unit } from './contract'
import { atWar } from './diplomacy'
import { dist, landAt, reachable } from './ground-routes'
import { navyAction } from './navy'
import { followStack, prune, splitStack } from './stack-physics'

const invalid = 'Geçersiz birlik veya emir'
type BallCommand = Extract<Command, { type: 'balls' | 'split' | 'embark' }>
type Plan = { groups: Unit[][]; border?: string }

// A theater may have disconnected islands. Never send a unit to a frontier
// on another landmass. Prefer nearer assignments while balancing the fronts.
function distribute(g: Game, owner: string, groups: Unit[][], guard: boolean, explicit?: string) {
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
        1000 * candidate.groups.length +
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

export function ballAction(g: Game, owner: string, cmd: BallCommand): string | null {
  const ids = cmd.type === 'balls' ? cmd.ids : [cmd.id]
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
  if (cmd.type === 'split') return splitStack(g, chosen[0], cmd.percent)
  let plans: Plan[] = [{ groups: chosen }]
  if (cmd.type === 'balls' && ['guard', 'attack', 'advance'].includes(cmd.order)) {
    if (cmd.region !== undefined && !landAt(cmd.region)) return invalid
    const regionOwner = cmd.region === undefined ? undefined : g.provinces[cmd.region].owner
    const explicit = cmd.border ?? (regionOwner !== owner ? regionOwner : undefined)
    if (explicit && (!Object.hasOwn(g.countries, explicit) || explicit === owner)) return invalid
    const guard = cmd.order === 'guard'
    if (!guard && (explicit ? !atWar(g, owner, explicit) : !g.wars.some((w) => w.includes(owner))))
      return 'Önce savaş ilan et'
    plans = distribute(g, owner, chosen, guard, explicit)
    if (!plans.length) return 'Bu hedefe kara yolu yok'
  }
  // Only authority-validated IDs may be detached. The temporary route handles
  // are never sold, counted as troops or directly addressable over the wire.
  for (const plan of plans) {
    const members = plan.groups.flat(),
      first = members[0]
    const old = members.map((u) => u.commander)
    const saved = g.commanders.slice()
    const c = makeCommander(g, owner, first.region, '')
    c.manual = true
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
        if (old[i] === undefined) delete u.commander
        else u.commander = old[i]
      })
      return error
    }
  }
  followStack(g)
  return null
}

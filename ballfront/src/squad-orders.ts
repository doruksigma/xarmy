import { land, type Country, type Game, type SquadOrder, type Unit } from './contract'
import { atWar } from './diplomacy'

function same(a: SquadOrder, b?: SquadOrder) {
  return a.order === b?.order && a.border === b.border && a.region === b.region
}

// Newly raised armies have no predecessor. Only carry over an unambiguous
// general directive, never copy the order of an unrelated neighbouring army.
function common(country: Country, squads: Set<number>) {
  const orders = country.squadOrders
  let first: SquadOrder | undefined
  for (const id of squads) {
    const o = orders?.[id]
    if (
      !o ||
      (first &&
        (first.order !== o.order ||
          first.border !== o.border ||
          (o.order === 'move' && first.region !== o.region)))
    ) {
      first = undefined
      break
    }
    first = first && first.region !== o.region ? { order: o.order, border: o.border } : o
  }
  if (first) country.reinforcementOrder = first
  else delete country.reinforcementOrder
}

export function rememberOrder(g: Game, owner: string, units: Unit[], plan?: SquadOrder) {
  const country = g.countries[owner]
  const squads = new Set<number>()
  if (country.waitingRecruits) {
    for (const u of units) delete country.waitingRecruits[u.id]
  }
  const selected = new Set(units)
  const addressed = new Set(units.map((u) => u.squad).filter((id): id is number => !!id))
  // A marker can be part of an army. A local detour must not commandeer
  // the rest of that army or redirect its next replacements.
  for (const u of g.units) {
    if (u.owner !== owner || u.hp <= 0 || !u.squad) continue
    squads.add(u.squad)
    if (!selected.has(u) && !u.embarked) addressed.delete(u.squad)
  }
  if (!addressed.size) return
  const orders = (country.squadOrders ??= {})
  for (const id of addressed) {
    if (plan) orders[id] = plan
    else delete orders[id]
  }
  for (const id of Object.keys(orders)) if (!squads.has(+id)) delete orders[+id]
  common(country, squads)
}

export function forgetSquad(g: Game, owner: string, id: number) {
  const country = g.countries[owner]
  if (country.squadProgress) delete country.squadProgress[id]
  if (country.squadOrders) delete country.squadOrders[id]
  delete country.reinforcementOrder
}

// Older campaigns saved the manual routing officers, but not the original
// instruction. Reconstruct a front only when the surviving officers agree.
// Never replay commands on existing soldiers as part of loading a save.
export function restoreSquadOrders(g: Game) {
  const missing = Object.keys(g.players).filter((owner) => !g.countries[owner]?.squadOrders)
  if (!missing.length) return
  const leaders = new Map(g.commanders.map((c) => [c.id, c]))
  for (const owner of missing) {
    const country = g.countries[owner]
    if (!country) continue
    const orders: Record<number, SquadOrder> = {}
    const squads = new Set<number>()
    const mixed = new Set<number>()
    for (const u of g.units) {
      if (u.owner !== owner || !u.squad || u.hp <= 0 || !(land as readonly string[]).includes(u.kind))
        continue
      const id = u.squad
      squads.add(id)
      const c = u.commander && leaders.get(u.commander)
      if (!c || !c.manual || c.voyage || c.regroup) continue
      const order = c.order
      if (order === 'move' && c.target !== undefined) {
        if (orders[id] && !same(orders[id], { order, region: c.target })) mixed.add(id)
        orders[id] = { order, region: c.target }
      } else if (order === 'guard' || order === 'attack' || order === 'advance') {
        if (orders[id] && orders[id].order !== order) mixed.add(id)
        orders[id] = orders[id] && orders[id].border !== c.border ? { order } : { order, border: c.border }
      } else mixed.add(id)
    }
    for (const id of mixed) delete orders[id]
    country.squadOrders = orders
    common(country, squads)
  }
}

// Match the existing army's transition from attack to guard when peace
// is made, and never send reinforcements to a fallen or newly hostile goal.
export function reviewOrders(g: Game, owner: string, living?: Set<number>) {
  const country = g.countries[owner]
  if (!country?.squadOrders) return
  function checked(plan: SquadOrder) {
    const { border, order, region } = plan
    if (order === 'move')
      return region !== undefined && g.provinces[region]?.owner === owner ? plan : undefined
    if (border && (!g.countries[border] || g.countries[border].fallen)) return
    if (order !== 'guard') {
      if (border && !atWar(g, owner, border)) return { ...plan, order: 'guard' as const }
      if (!border && !g.wars.some((w) => w.includes(owner))) return
    }
    return plan
  }
  for (const [id, old] of Object.entries(country.squadOrders)) {
    const next = !living || living.has(+id) ? checked(old) : undefined
    if (next) country.squadOrders[+id] = next
    else delete country.squadOrders[+id]
  }
  if (country.reinforcementOrder) {
    const next = checked(country.reinforcementOrder)
    if (next) country.reinforcementOrder = next
    else delete country.reinforcementOrder
  }
}

import { newProgress, restoreProgress } from './squad-progress'
import { ballAction } from './balls'
import { notify } from './diplomacy'
import { restoreSquadOrders, reviewOrders } from './squad-orders'
import { config } from './balance'
import { land, type Game, type Unit } from './contract'

type Squad = { id: number; name: string; count: number }
type Roster = { recruits: Unit[]; groups: Map<number, Squad>; names: Set<string> }

// One route per squad and production city, even after a delayed departure.
function deployRecruits(g: Game, owner: string, troops: Unit[], retry = false) {
  const country = g.countries[owner]
  const batches = new Map<string, { squad: number; ids: number[] }>()
  for (const u of troops) {
    if (
      !u.squad ||
      !country.squadOrders?.[u.squad] ||
      u.embarked ||
      u.commander ||
      u.path.length ||
      u.tx !== undefined
    )
      continue
    const key = u.squad + '/' + u.region
    const batch = batches.get(key)
    if (batch) batch.ids.push(u.id)
    else batches.set(key, { squad: u.squad, ids: [u.id] })
  }
  for (const { squad, ids } of batches.values()) {
    const plan = country.squadOrders![squad]
    const blocked = ballAction(g, owner, { ...plan, type: 'balls', ids, members: ids }, true)
    if (!blocked) continue
    if (!retry && !country.waitingRecruits)
      notify(
        g,
        'Kara yolu kapalı. Takviyeler yol açılınca hareket edecek.',
        'Reinforcements will depart when a land route opens.',
        owner,
      )
    const waiting = (country.waitingRecruits ??= {})
    for (const id of ids) waiting[id] = squad
  }
}

// Initial deployment and old saves get one pass. After that only newly produced
// troops are considered, so dismissing a commander survives restarts and joins.
export function assignSquads(g: Game, start?: number) {
  assign(g, start)
  if (start === undefined) restoreProgress(g)
}

function assign(g: Game, start?: number) {
  if (start === undefined && g.squadsReady) return restoreSquadOrders(g)
  const rosters = new Map<string, Roster>()
  for (let i = start ?? 0; i < g.units.length; i++) {
    const u = g.units[i]
    if (u.squad || u.hp <= 0 || !(land as readonly string[]).includes(u.kind)) continue
    const roster = rosters.get(u.owner)
    if (roster) roster.recruits.push(u)
    else rosters.set(u.owner, { recruits: [u], groups: new Map(), names: new Set() })
  }
  g.squadsReady = true
  if (!rosters.size) {
    if (start === undefined) restoreSquadOrders(g)
    return
  }

  // Count every country's occupied slots in a single pass, including dispersed
  // and embarked troops. City stacks and temporary pathfinding officers are separate.
  for (const u of g.units) {
    if (u.hp <= 0 || !u.squad || !u.squadName) continue
    const roster = rosters.get(u.owner)
    if (!roster) continue
    const group = roster.groups.get(u.squad)
    if (group) group.count++
    else {
      roster.groups.set(u.squad, { id: u.squad, name: u.squadName, count: 1 })
      roster.names.add(u.squadName)
    }
  }
  for (const [owner, { recruits, groups, names }] of rosters) {
    const country = g.countries[owner]
    const deploy = start !== undefined && !!g.players[owner]
    if (deploy) {
      if (!country.squadOrders) restoreSquadOrders(g)
      reviewOrders(g, owner)
    }
    const orders = deploy ? country.squadOrders : undefined
    const open = Array.from(groups.values()).filter((group) => group.count < config.capacity)
    if (orders) open.sort((a, b) => Number(!!orders[b.id]) - Number(!!orders[a.id]))
    let next = 0
    let number = 1
    for (const u of recruits) {
      if (next === open.length) {
        while (names.has(number + '. Ordu')) number++
        const id = g.nextId++
        const name = number + '. Ordu'
        open.push({ id, name, count: 0 })
        if (country.squadProgress) country.squadProgress[id] = newProgress(name)
        if (orders && country.reinforcementOrder) orders[id] = country.reinforcementOrder
        number++
      }
      const group = open[next]
      u.squad = group.id
      u.squadName = group.name
      if (++group.count === config.capacity) next++
    }
    // Send only the new recruits, before they merge into the city garrison.
    if (orders) deployRecruits(g, owner, recruits)
  }
  if (start === undefined) restoreSquadOrders(g)
}

// Detached provinces (e.g. East Prussia) can rejoin a front when transit
// rights change. Retry only the stranded soldiers, even in a shared garrison.
export function retryRecruits(g: Game, owner: string) {
  const c = g.countries[owner]
  const waiting = c.waitingRecruits
  if (!waiting || !g.players[owner]) return
  reviewOrders(g, owner)
  const troops = g.units.filter((u) => u.owner === owner && u.hp > 0 && u.squad && waiting[u.id] === u.squad)
  delete c.waitingRecruits
  deployRecruits(g, owner, troops, true)
}

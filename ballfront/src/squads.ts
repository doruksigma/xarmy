import { config } from './balance'
import { land, type Game, type Unit } from './contract'

type Squad = { id: number; name: string; count: number }
type Roster = { recruits: Unit[]; groups: Map<number, Squad>; names: Set<string> }

// Initial deployment and old saves get one pass. After that only newly produced
// troops are considered, so dismissing a commander survives restarts and joins.
export function assignSquads(g: Game, start?: number) {
  if (start === undefined && g.squadsReady) return
  const rosters = new Map<string, Roster>()
  for (let i = start ?? 0; i < g.units.length; i++) {
    const u = g.units[i]
    if (u.squad || u.hp <= 0 || !(land as readonly string[]).includes(u.kind)) continue
    const roster = rosters.get(u.owner)
    if (roster) roster.recruits.push(u)
    else rosters.set(u.owner, { recruits: [u], groups: new Map(), names: new Set() })
  }
  g.squadsReady = true
  if (!rosters.size) return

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
  for (const { recruits, groups, names } of rosters.values()) {
    const open = Array.from(groups.values()).filter((group) => group.count < config.capacity)
    let next = 0
    let number = 1
    for (const u of recruits) {
      if (next === open.length) {
        while (names.has(number + '. Ordu')) number++
        open.push({ id: g.nextId++, name: number + '. Ordu', count: 0 })
        number++
      }
      const group = open[next]
      u.squad = group.id
      u.squadName = group.name
      if (++group.count === config.capacity) next++
    }
  }
}

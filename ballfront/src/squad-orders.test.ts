import assert from 'node:assert/strict'
import test from 'node:test'
import { action } from '../server/schema'
import { changes } from '../server/delta'
import { nation, nations, regions } from './atlas'
import { columnIds, stacks } from './balls-view'
import type { Command, Game, Unit } from './contract'
import { command, createGame, step } from './engine'
import { claimGarrison } from './garrison'
import { merge } from './protocol'
import { pack, unpack } from './site-protocol'
import { assignSquads } from './squads'
import { visionFor } from './vision'

const owner = 'turkey'
const home = nation[owner].capital
const front = 'bulgaria'
const goal = regions.find((r) => r.home === owner && r.city === 'İstanbul')!.id
function setup() {
  const g = createGame()
  g.players = Object.fromEntries(nations.map((n) => [n.id, n.tr]))
  claimGarrison({ game: g }, owner)
  return g
}
const troops = (g: Game) => stacks(g, owner).flat()
const act = (g: Game, c: Command) => assert.equal(command(g, owner, c), null, JSON.stringify(c))
const leader = (g: Game, u: Unit) => g.commanders.find((c) => c.id === u.commander)
function recruit(g: Game, qty = 1) {
  const before = new Set(troops(g).map((u) => u.id))
  act(g, { type: 'produce', region: home, kind: 'infantry', qty })
  step(g, qty * 8)
  const fresh = troops(g).filter((u) => !before.has(u.id))
  assert.equal(fresh.length, qty)
  return fresh
}
const select = (row: Unit[]) => ({
  type: 'balls' as const,
  squad: row[0].squad!,
  ids: columnIds([row]),
  members: row.map((u) => u.id),
})
test('a commander at 10 sends newly formed armies to the ordered border, including after a reload', () => {
  const g = setup()
  const first = troops(g)
  const target = regions.find(
    (r) => r.home === front && r.neighbors.some((n) => regions[n].home === owner),
  )!.id
  const order = { ...select(first), order: 'guard' as const, region: target }
  assert.ok(action.safeParse(order).success)
  act(g, order)
  const restored: Game = JSON.parse(JSON.stringify(g))
  assignSquads(restored)
  const fresh = recruit(restored, 2)
  assert.equal(fresh[0].squad, fresh[1].squad)
  assert.notEqual(fresh[0].squad, first[0].squad)
  assert.equal(troops(restored).filter((u) => u.squad === first[0].squad).length, 10)
  for (const u of fresh) {
    assert.equal(leader(restored, u)?.order, 'guard')
    assert.equal(leader(restored, u)?.border, front)
    assert.ok(u.path.length > 0 || u.region !== home)
  }
  step(restored, 45)
  for (const u of fresh)
    assert.ok(regions[u.region].neighbors.some((i) => restored.provinces[i].owner === front))
})
test('reinforcements fill a vacancy without hijacking an unrelated squad or a manual detour', () => {
  const g = setup()
  const first = troops(g)
  const others = recruit(g, 2)
  act(g, { ...select(first), order: 'guard', border: front })
  act(g, { ...select(others), order: 'guard', border: 'greece' })
  act(g, { type: 'balls', order: 'move', ids: [first[0].id], region: goal })
  first[1].hp = 0
  step(g, 0.2)
  const [fresh] = recruit(g)
  assert.equal(fresh.squad, first[0].squad)
  assert.equal(leader(g, fresh)?.border, front)
  assert.equal(leader(g, others[0])?.border, 'greece')
  assert.equal(leader(g, first[0])?.order, 'move')
  assert.equal(leader(g, first[0])?.target, goal)
  const changed = { ...select(others), order: 'stop' as const }
  act(g, changed)
  const [idle] = recruit(g)
  assert.equal(idle.squad, others[0].squad)
  assert.equal(idle.commander, undefined)
  assert.equal(idle.region, home)
})
test('a stale commander snapshot includes its latest recruit, never other troops in a shared city marker', () => {
  const g = setup()
  const small = recruit(g)
  const order = { ...select(small), order: 'guard' as const, border: front }
  const [extra] = recruit(g)
  const before = structuredClone(g)
  assert.ok(command(g, owner, { ...order, members: [troops(g)[0].id] }))
  assert.ok(command(g, 'greece', order))
  assert.deepEqual(g, before)
  act(g, order)
  assert.equal(leader(g, extra)?.border, front)
  assert.equal(leader(g, small[0])?.border, front)
  assert.ok(
    troops(g)
      .filter((u) => u.squad !== extra.squad)
      .every((u) => !u.commander && u.tx === undefined),
  )
})
test('front orders remain private through the site packer and socket changes, defend and stop supersede attack', () => {
  const g = setup()
  const baseline = structuredClone(visionFor(g, owner))
  const delta = changes()
  delta(baseline)
  const first = troops(g)
  const squad = first[0].squad!
  g.wars.push([owner, front])
  act(g, { ...select(first), order: 'attack', border: front })
  const site = unpack(JSON.parse(JSON.stringify(pack(visionFor(g, owner)))))
  const socket = merge(baseline, JSON.parse(JSON.stringify(delta(visionFor(g, owner)))))
  for (const game of [site, socket])
    assert.deepEqual(game.countries[owner].squadOrders?.[squad], { order: 'attack', border: front })
  assert.equal(visionFor(g, 'greece').countries[owner].squadOrders, undefined)
  act(g, { ...select(first), order: 'defend' })
  assert.equal(g.countries[owner].squadOrders?.[squad].order, 'guard')
  const [fresh] = recruit(g)
  assert.equal(leader(g, fresh)?.order, 'guard')
  assert.equal(leader(g, fresh)?.border, front)
  act(g, { type: 'balls', ids: columnIds([troops(g)]), order: 'stop' })
  const [idle] = recruit(g)
  assert.equal(idle.commander, undefined)
  assert.equal(idle.region, home)
})
test('legacy save recovers active border for later recruits, then retargets, and never attacks during peace', () => {
  const g = setup()
  const first = troops(g)
  act(g, { type: 'balls', order: 'guard', ids: columnIds([first]), border: front })
  delete g.countries[owner].squadOrders
  delete g.countries[owner].reinforcementOrder
  const saved = structuredClone(first)
  assignSquads(g)
  assert.deepEqual(first, saved)
  assert.equal(leader(g, recruit(g)[0])?.border, front)
  g.wars.push([owner, 'greece'])
  act(g, { type: 'balls', order: 'advance', ids: columnIds([troops(g)]), border: 'greece' })
  const [advancing] = recruit(g)
  assert.equal(leader(g, advancing)?.order, 'advance')
  assert.equal(leader(g, advancing)?.border, 'greece')
  g.wars = []
  const [guard] = recruit(g)
  assert.equal(leader(g, guard)?.order, 'guard')
  assert.equal(leader(g, guard)?.border, 'greece')
})

test('an all-front deployment treats serial recruits as replacements for different borders', () => {
  const g = setup()
  act(g, { type: 'balls', order: 'guard', ids: columnIds([troops(g)]) })
  const first = recruit(g, 5)
  assert.ok(first.every((u) => leader(g, u)?.order === 'guard'))
  assert.ok(new Set(first.map((u) => leader(g, u)?.border)).size >= 3)
})

test('a changed rally point replaces the prior border and a disbanded commander cannot claim more recruits', () => {
  const g = setup()
  const army = troops(g)
  act(g, { ...select(army), order: 'guard', border: front })
  act(g, { ...select(army), order: 'move', region: goal })
  const [newcomer] = recruit(g)
  assert.equal(leader(g, newcomer)?.target, goal)
  step(g, 20)
  assert.equal(newcomer.region, goal)
  act(g, { type: 'disband', id: newcomer.squad! })
  const [idle] = recruit(g)
  assert.equal(idle.commander, undefined)
  assert.equal(idle.region, home)
})

test('a lost formation leaves no stale orders but the nationwide border instruction survives', () => {
  const g = setup()
  const army = troops(g)
  const id = army[0].squad!
  act(g, { ...select(army), order: 'guard', border: front })
  for (const unit of army) unit.hp = 0
  step(g, 2)
  assert.equal(g.countries[owner].squadOrders?.[id], undefined)
  const [fresh] = recruit(g)
  assert.notEqual(fresh.squad, id)
  assert.equal(leader(g, fresh)?.border, front)
})

test('a recruit cut off in East Prussia waits for transit rights and then follows its saved border order', () => {
  const g = setup()
  const port = regions.find((r) => r.city === 'Königsberg')!.id
  const soldiers = stacks(g, 'germany').flat()
  const border = 'czechoslovakia'
  assert.equal(command(g, 'germany', { ...select(soldiers), order: 'guard', border }), null)
  assert.equal(command(g, 'germany', { type: 'produce', region: port, kind: 'infantry', qty: 1 }), null)
  step(g, 12)
  const pending = g.countries.germany.waitingRecruits
  assert.ok(pending)
  const id = +Object.keys(pending)[0]
  const recruit = g.units.find((u) => u.id === id)!
  assert.equal(recruit.squad, pending[id])
  assert.equal(recruit.region, port)
  assert.equal(recruit.commander, undefined)
  const saved: Game = JSON.parse(JSON.stringify(g))
  saved.access.push(['germany', 'poland'])
  step(saved, 5)
  assert.equal(saved.countries.germany.waitingRecruits, undefined)
  const marching = saved.units.find((u) => u.id === id)!
  assert.equal(leader(saved, marching)?.border, border)
  assert.ok(marching.path.length || marching.tx !== undefined || marching.region !== port)
  assert.equal(command(g, 'germany', { ...select([recruit]), order: 'stop' }), null)
  g.access.push(['germany', 'poland'])
  step(g, 8)
  assert.equal(recruit.region, port)
  assert.ok(!recruit.path.length)
})

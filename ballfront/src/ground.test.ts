import assert from 'node:assert/strict'
import test from 'node:test'
import { armyAction, makeCommander, reachableBorders, stepArmy } from './army'
import { nation, regions } from './atlas'
import { config, stats } from './balance'
import type { Game, Unit } from './contract'
import { birth } from './economy'
import { localBattles } from './scene/battles'
import { command, createGame } from './engine'
import { landDamage, resupply } from './ground-combat'
import { contains, dist, landPath } from './ground-routes'

const initial = createGame()
const game = (): Game => structuredClone(initial)
const country = 'turkey',
  neighbor = 'bulgaria'
const capital = nation[country].capital
const front = (g: Game) =>
  reachableBorders(g, country, capital).find((r) =>
    regions[r].neighbors.some((n) => g.provinces[n].owner === neighbor),
  )!
const lead = (g: Game) => g.commanders.find((c) => c.owner === country)!
const member = (g: Game) => g.units.find((u) => u.commander === lead(g).id)!
const seconds = (g: Game, duration: number) => {
  for (let i = 0; i < duration * 5; i++) {
    g.elapsed += 0.2
    stepArmy(g, 0.2)
  }
}

test('a commander owns ten land slots regardless of level, ranks or mixed unit prices', () => {
  const g = game(),
    c = lead(g),
    id = c.id
  c.level = 10
  for (const kind of ['fighter', 'bomber', 'destroyer', 'submarine', 'battleship'] as const) {
    const u = g.units.find((x) => x.owner === country && !x.commander)!
    u.kind = kind
    assert.equal(
      armyAction(g, country, { type: 'assign', id, unit: u.id }),
      'Yalnızca kara birlikleri atanabilir',
    )
    assert.equal(u.commander, undefined)
  }
  const money = g.countries[country].money
  assert.equal(armyAction(g, country, { type: 'create', region: capital, name: 'Zırhlı Ordu' }), null)
  assert.equal(g.countries[country].money, money - config.commander)
  const tankLeader = g.commanders.at(-1)!
  for (let i = 0; i < 10; i++) {
    const u = birth(g, country, capital, 'tank')
    assert.equal(armyAction(g, country, { type: 'assign', id: tankLeader.id, unit: u.id }), null)
  }
  const before = structuredClone(g)
  const transfer = { type: 'assign', id: tankLeader.id, unit: member(g).id } as const
  assert.equal(armyAction(g, country, transfer), 'Komutan kapasitesi dolu')
  assert.deepEqual(g, before, 'failed transfer preserves the original membership')
  assert.ok(armyAction(g, neighbor, transfer))
  const tank = g.units.find((u) => u.commander === tankLeader.id)!
  assert.equal(armyAction(g, country, { type: 'remove', unit: tank.id }), null)
  assert.equal(tank.commander, undefined)
  assert.equal(armyAction(g, country, transfer), null)
  assert.equal(g.units.filter((u) => u.commander === tankLeader.id).length, 10)
  assert.equal(g.units.filter((u) => u.commander === c.id).length, 4)
})

test('reserves march to their new assignment and never cross neutral borders to reach it', () => {
  const g = game(),
    c = lead(g),
    edge = front(g)
  const u = birth(g, country, edge, 'infantry')
  const position = { x: u.x, y: u.y }
  assert.equal(armyAction(g, country, { type: 'assign', id: c.id, unit: u.id }), null)
  assert.ok(u.path.length)
  assert.equal(dist(u, position), 0)
  g.elapsed += 0.1
  stepArmy(g, 0.1)
  assert.ok(dist(u, position) > 0 && dist(u, position) <= 0.11)
  assert.ok(u.path.every((r) => g.provinces[r].owner === country))
  const water = regions.find((r) => r.terrain === 'sea')!.id
  assert.equal(landPath(g, country, capital, water), null)
  assert.equal(landPath(g, country, capital, nation[neighbor].capital), null)
  g.access.push([country, neighbor])
  assert.ok(landPath(g, country, capital, nation[neighbor].capital))
  assert.equal(
    armyAction(g, country, { type: 'order', id: c.id, order: 'move', region: nation[neighbor].capital }),
    null,
  )
  g.access = []
  seconds(g, 80)
  assert.notEqual(c.region, nation[neighbor].capital)
  assert.equal(g.countries[country].stats.captured, 0)
})

test('Turkey to Bulgaria, three commanders share 30 distinct reachable positions and obey stop and retarget', () => {
  const g = game(),
    c = lead(g)
  assert.equal(armyAction(g, country, { type: 'reinforce', id: c.id }), null)
  const armies = [c]
  for (let j = 0; j < 2; j++) {
    const other = makeCommander(g, country, capital, 'Army ' + j)
    for (let i = 0; i < 10; i++) birth(g, country, capital, 'infantry').commander = other.id
    armies.push(other)
  }
  for (const a of armies) {
    assert.equal(armyAction(g, country, { type: 'order', order: 'guard', id: a.id, border: neighbor }), null)
    assert.ok(a.path.length && a.eta! > 0)
  }
  const start = { x: c.x, y: c.y }
  seconds(g, 1)
  assert.ok(dist(start, c) > 0 && dist(start, c) <= 1.33)
  assert.equal(armyAction(g, country, { type: 'order', order: 'guard', id: c.id, border: 'greece' }), null)
  assert.equal(c.border, 'greece')
  assert.equal(armyAction(g, country, { type: 'order', order: 'stop', id: c.id }), null)
  const held = { x: c.x, y: c.y }
  seconds(g, 2)
  assert.equal(dist(c, held), 0)
  assert.equal(armyAction(g, country, { type: 'order', order: 'guard', id: c.id, border: neighbor }), null)
  seconds(g, 80)
  const troops = g.units.filter((u) => armies.some((a) => a.id === u.commander))
  assert.equal(troops.length, 30)
  assert.equal(new Set(troops.map((u) => u.x + '/' + u.y)).size, 30)
  for (const u of troops) {
    assert.ok(contains(regions[u.region], u))
    assert.ok(regions[u.region].neighbors.some((n) => g.provinces[n].owner === neighbor))
    assert.equal(u.path.length, 0)
    assert.equal(u.supplied, true)
  }
})

test('a neutral guard cannot attack until war and occupation takes time, updates the front and cancels enemy production', () => {
  const g = game(),
    c = lead(g)
  const cmd = { type: 'order', order: 'attack', id: c.id, border: neighbor } as const
  assert.equal(armyAction(g, country, cmd), 'Önce savaş ilan et')
  assert.equal(c.order, 'stop')
  g.units = g.units.filter((u) => u.owner === country)
  g.wars.push([country, neighbor])
  assert.equal(armyAction(g, country, cmd), null)
  let id = -1
  for (let t = 0; t < 60 && id < 0; t++) {
    seconds(g, 1)
    id = g.provinces.findIndex((p) => p.attacker === country)
  }
  assert.ok(id >= 0)
  assert.equal(g.provinces[id].owner, neighbor)
  assert.ok(g.provinces[id].capture! > 0 && g.provinces[id].capture! < 100)
  g.countries[neighbor].queue.push({ region: id, kind: 'tank', qty: 1, remaining: 8, duration: 8 })
  seconds(g, 16)
  assert.equal(g.provinces[id].owner, country)
  assert.equal(g.countries[neighbor].queue.length, 0)
  assert.ok(g.countries[country].stats.captured >= 1)
  const squad = member(g).squad!
  assert.ok(g.countries[country].squadProgress![squad].xp > 0)
  assert.equal(c.xp, 0, 'temporary route cannot keep a second copy of the capture award')
  assert.notEqual(c.target, front(game()))
})

test('defenders block capture, battle earns spendable levels, skill points cannot be forged', () => {
  const g = game(),
    c = lead(g),
    attacker = member(g),
    region = front(g)
  const victim = birth(g, neighbor, region, 'heavy')
  g.units = [attacker, victim]
  const place = (u: Unit, x: number) => Object.assign(u, { x, y: regions[region].y, region })
  place(attacker, regions[region].x)
  place(victim, regions[region].x + 0.3)
  g.wars.push([country, neighbor])
  // A legacy officer with no squad still uses the old skill command.
  assert.equal(command(g, country, { type: 'disband', id: attacker.squad! }), null)
  c.xp = 99
  assert.equal(armyAction(g, country, { type: 'order', order: 'defend', id: c.id }), null)
  seconds(g, 1)
  assert.ok(g.shots.length >= 2)
  const share = localBattles(g, country).get(region)
  assert.ok(share && share > 0 && share < 50)
  assert.equal(localBattles(g, 'germany').size, 0)
  assert.equal(localBattles({ ...g, units: [attacker] }, country).size, 0)
  assert.ok(victim.hp > 0 && victim.hp < stats.heavy.hp)
  assert.ok(attacker.hp > 0 && attacker.hp < stats.infantry.hp)
  assert.equal(g.provinces[region].capture, undefined)
  assert.equal(c.level, 2)
  assert.equal(c.points, 1)
  assert.deepEqual(g.countries[country].stats.best, { name: c.name, xp: c.xp, level: 2 })
  assert.equal(armyAction(g, country, { type: 'skill', id: c.id, skill: 'armor' }), null)
  assert.equal(c.skills.armor, 1)
  assert.ok(armyAction(g, country, { type: 'skill', id: c.id, skill: 'attack' }))
})

test('supply loss drains morale and firepower, restoration never heals lost hit points', () => {
  const g = game(),
    c = lead(g),
    u = member(g),
    edge = front(g),
    victim = birth(g, neighbor, edge, 'infantry')
  u.region = edge
  u.hp = 60
  resupply(g)
  assert.equal(u.supplied, true)
  const power = landDamage(g, u, victim, c)
  for (const id of regions[edge].neighbors)
    if (g.provinces[id].owner === country) g.provinces[id].owner = neighbor
  delete g.provinces[edge].build.port
  seconds(g, 10)
  assert.equal(u.supplied, false)
  assert.ok(u.morale < 90)
  assert.ok(landDamage(g, u, victim, c) < power)
  for (const id of regions[edge].neighbors) g.provinces[id].owner = regions[id].home
  const low = u.morale
  seconds(g, 10)
  assert.equal(u.supplied, true)
  assert.ok(u.morale > low)
  assert.equal(u.hp, 60)
})

test('an unoccupied capture resets after withdrawal or loading a campaign without the attacker', () => {
  const g = game()
  const edge = front(g)
  const defender = neighbor
  const target = regions[edge].neighbors.find((n) => g.provinces[n].owner === defender)!
  const leader = lead(g)
  const soldier = member(g)
  g.wars.push([country, defender])
  g.units = [soldier]
  leader.order = 'attack'
  Object.assign(soldier, { region: target, x: regions[target].x, y: regions[target].y })
  stepArmy(g, 0.2)
  assert.equal(g.provinces[target].attacker, country)
  assert.ok(g.provinces[target].capture! > 0)
  const loaded = structuredClone(g)
  for (const world of [g, loaded]) {
    world.units = []
    stepArmy(world, 0.2)
    assert.equal(world.provinces[target].owner, defender)
    assert.equal(world.provinces[target].capture, undefined)
    assert.equal(world.provinces[target].attacker, undefined)
  }
})

test('a port opening or closing restores or cuts supply even if province ownership did not change', () => {
  const g = game()
  const island = regions.find(
    (r) => r.home === country && r.port && r.id !== capital && g.provinces[r.id].build.port,
  )!
  const u = member(g)
  u.region = island.id
  // Isolate this port from nearby land supply, leaving sea access intact.
  for (const id of island.neighbors) if (g.provinces[id].owner === country) g.provinces[id].owner = neighbor
  seconds(g, 2)
  assert.equal(u.supplied, true)
  delete g.provinces[island.id].build.port
  seconds(g, 2)
  assert.equal(u.supplied, false)
  g.provinces[island.id].build.port = 1
  seconds(g, 2)
  assert.equal(u.supplied, true)
})

test('distant wars leave an unrelated border patrol marching on the same path', () => {
  const g = game()
  const c = lead(g)
  assert.equal(armyAction(g, country, { type: 'order', id: c.id, order: 'guard', border: neighbor }), null)
  seconds(g, 1)
  const unit = member(g)
  const route = unit.path
  const before = { x: unit.x, y: unit.y }
  g.wars.push(['germany', 'france'])
  seconds(g, 2)
  assert.ok(unit.path.length > 0)
  assert.equal(unit.path, route)
  assert.ok(dist(before, unit) > 0)
})

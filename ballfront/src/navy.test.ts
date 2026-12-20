import test from 'node:test'
import assert from 'node:assert/strict'
import { regions, nation } from './atlas'
import { armyAction, makeCommander, stepArmy } from './army'
import { command, createGame } from './engine'
import { birth } from './economy'
import { aiNavy, missionRange, navyAction, seaSpawn, stepNavy, waterPath } from './navy'
import { visionFor } from './vision'
import type { Game } from './contract'

function match() {
  const g = createGame()
  g.commanders = []
  g.units = []
  return g
}
function run(g: Game, seconds: number, withArmy = false) {
  for (let i = 0; i < Math.ceil(seconds * 5); i++) {
    g.elapsed += 0.2
    stepNavy(g, 0.2)
    if (withArmy) stepArmy(g, 0.2)
  }
}
const berlin = nation.germany.capital
const warsaw = nation.poland.capital

test('air operations validate ownership, role, range, base, hostilities and return after a single strike', () => {
  const g = match()
  const bomber = birth(g, 'germany', berlin, 'bomber')
  const other = birth(g, 'poland', warsaw, 'fighter')
  const infantry = birth(g, 'poland', warsaw, 'infantry')
  const attack = { type: 'sortie', mission: 'bomb', ids: [bomber.id], region: warsaw } as const
  const cmd = { ...attack, ids: [bomber.id] }
  assert.ok(navyAction(g, 'germany', cmd))
  g.wars.push(['germany', 'poland'], ['germany', 'iceland'])
  assert.ok(navyAction(g, 'germany', { ...cmd, region: nation.iceland.capital }))
  assert.ok(navyAction(g, 'germany', { ...cmd, ids: [bomber.id, other.id] }))
  assert.ok(navyAction(g, 'germany', { ...cmd, mission: 'escort' }))
  assert.equal(bomber.mission, undefined)
  delete g.provinces[berlin].build.airfield
  assert.ok(navyAction(g, 'germany', cmd))
  g.provinces[berlin].build.airfield = 1
  assert.equal(navyAction(g, 'germany', cmd), null)
  assert.ok(navyAction(g, 'germany', cmd))
  run(g, 1)
  assert.ok(bomber.x > regions[berlin].x && bomber.x < regions[warsaw].x)
  assert.equal(infantry.hp, 100)
  run(g, 25)
  assert.equal(g.shots.length, 1)
  assert.ok(infantry.hp > 0 && infantry.hp < 100)
  assert.equal(bomber.mission, undefined)
  assert.equal(bomber.region, berlin)
  assert.equal(bomber.x, regions[berlin].x)
  assert.equal(navyAction(g, 'germany', { ...cmd, mission: 'factory' }), null)
  run(g, 18)
  assert.equal(g.provinces[warsaw].build.factory, undefined)
  assert.equal(navyAction(g, 'germany', { ...cmd, mission: 'airfield' }), null)
  g.wars = []
  run(g, 15)
  assert.equal(g.provinces[warsaw].build.airfield, 1)
})

test('AI fighters intercept a bomber before it reaches its objective', () => {
  const g = match()
  g.wars.push(['germany', 'poland'])
  const interceptor = birth(g, 'germany', berlin, 'fighter')
  const raider = birth(g, 'poland', warsaw, 'bomber')
  assert.ok(missionRange('fighter') > 0)
  aiNavy(g, 'germany')
  assert.equal(interceptor.mission, 'patrol')
  assert.equal(
    navyAction(g, 'poland', { type: 'sortie', mission: 'factory', ids: [raider.id], region: berlin }),
    null,
  )
  run(g, 6)
  assert.ok(raider.hp < 160)
  assert.equal(g.shots[0].kind, 'fighter')
})

const port = (country: string, city: string) => regions.find((r) => r.home === country && r.city === city)!.id
const istanbul = port('turkey', 'İstanbul')
const varna = port('bulgaria', 'Varna')

test('fleet movement uses connected sea cells, rejects invalid commands atomically and accepts detachment', () => {
  const g = match()
  const a = birth(g, 'turkey', istanbul, 'destroyer'),
    b = birth(g, 'turkey', istanbul, 'battleship')
  const enemy = birth(g, 'bulgaria', varna, 'submarine')
  const to = seaSpawn(varna)!
  const group = { type: 'fleet' as const, ids: [a.id, b.id] }
  assert.ok(navyAction(g, 'turkey', { ...group, ids: [a.id, a.id] }))
  assert.ok(navyAction(g, 'turkey', { ...group, ids: [a.id, enemy.id] }))
  assert.equal(navyAction(g, 'turkey', group), null)
  assert.ok(a.fleet && a.fleet === b.fleet)
  const sail = { type: 'sail' as const, ids: [a.id], region: to }
  assert.ok(navyAction(g, 'turkey', { ...sail, region: berlin }))
  const caspian = seaSpawn(port('ussr', 'Bakü'))!
  assert.equal(waterPath(a.region, caspian), null)
  assert.ok(navyAction(g, 'turkey', { ...sail, region: caspian }))
  assert.equal(a.path.length, 0)
  assert.equal(navyAction(g, 'turkey', sail), null)
  assert.deepEqual(a.path, b.path)
  assert.ok(a.path.every((id) => regions[id].terrain === 'sea'))
  run(g, 15)
  assert.equal(b.region, to)
  assert.equal(a.region, to)
  assert.equal(enemy.hp, 150)
  g.wars.push(['turkey', 'bulgaria'])
  run(g, 0.2)
  assert.ok(enemy.hp < 150)
  assert.equal(navyAction(g, 'turkey', { ...group, ids: [a.id] }), null)
  assert.equal(a.fleet, undefined)
})

test('sea landing physically embarks, crosses water, disembarks and captures after combat', () => {
  const g = match()
  const c = makeCommander(g, 'turkey', istanbul, 'Anadolu')
  const u = birth(g, 'turkey', istanbul, 'infantry')
  u.commander = c.id
  const cmd = { type: 'landing' as const, id: c.id, region: varna }
  assert.ok(navyAction(g, 'turkey', cmd))
  g.wars.push(['turkey', 'bulgaria'])
  assert.equal(navyAction(g, 'turkey', cmd), null)
  for (let n = 0; n < 40 && !u.embarked; n++) run(g, 0.2, true)
  assert.equal(u.embarked, true)
  assert.ok(armyAction(g, 'turkey', { type: 'remove', unit: u.id }))
  assert.notEqual(u.region, varna)
  for (let n = 0; n < 120 && c.voyage; n++) run(g, 0.2, true)
  assert.equal(u.embarked, undefined)
  assert.equal(c.region, varna)
  assert.equal(g.provinces[varna].owner, 'bulgaria')
  run(g, 32, true)
  assert.equal(g.provinces[varna].owner, 'turkey')
})

test('peace during transit diverts the landing party to friendly territory', () => {
  for (const atSea of [false, true]) {
    const g = match()
    const c = makeCommander(g, 'turkey', istanbul, 'Marmara')
    const u = birth(g, 'turkey', istanbul, 'infantry')
    u.commander = c.id
    g.wars.push(['turkey', 'bulgaria'])
    assert.equal(navyAction(g, 'turkey', { type: 'landing', id: c.id, region: varna }), null)
    for (let n = 0; n < 100 && (!u.embarked || (atSea && regions[c.region].home)); n++) run(g, 0.2, true)
    assert.equal(u.embarked, true)
    if (atSea) assert.equal(regions[c.region].terrain, 'sea')
    g.wars = []
    run(g, 30, true)
    assert.equal(c.voyage, undefined)
    assert.equal(u.embarked, undefined)
    assert.equal(u.hp, 100)
    assert.equal(g.provinces[c.region].owner, 'turkey')
    assert.equal(g.provinces[varna].owner, 'bulgaria')
  }
})

test('a silent submarine is revealed by a destroyer or when raiding a port', () => {
  const g = match()
  g.wars.push(['turkey', 'bulgaria'])
  const sub = birth(g, 'bulgaria', varna, 'submarine')
  sub.region = seaSpawn(istanbul)!
  sub.x = regions[sub.region].x
  sub.y = regions[sub.region].y
  const seen = () => visionFor(g, 'turkey').units.some((u) => u.id === sub.id)
  assert.equal(seen(), false)
  const hunter = birth(g, 'turkey', istanbul, 'destroyer')
  assert.equal(seen(), true)
  hunter.hp = 0
  assert.equal(seen(), false)
  const country = g.countries.turkey
  country.income = 100
  const before = country.money
  run(g, 0.2)
  assert.equal(seen(), true)
  assert.equal(country.money, before - 15)
  run(g, 5)
  assert.equal(country.money, before - 15)
})

test('fog strips private orders and resources and keeps a stale observation, never live intelligence', () => {
  const g = match()
  const observer = birth(g, 'germany', berlin, 'fighter')
  const e = birth(g, 'poland', warsaw, 'tank')
  e.path = [berlin]
  g.offers = [{ id: 99, to: 'uk', from: 'france', expires: 100, treaty: 'alliance' }]
  let view = visionFor(g, 'germany')
  assert.equal(view.countries.poland.money, 0)
  assert.equal(view.units.length, 1)
  assert.equal(view.offers.length, 0)
  assert.equal(view.provinces[warsaw].visible, false)
  observer.region = warsaw
  g.elapsed = 12
  view = visionFor(g, 'germany')
  assert.deepEqual(view.units.find((u) => u.id === e.id)?.path, [])
  assert.deepEqual(e.path, [berlin])
  assert.equal(view.provinces[warsaw].estimated, 1)
  observer.region = berlin
  g.elapsed = 19
  birth(g, 'poland', warsaw, 'tank')
  view = visionFor(g, 'germany')
  assert.equal(view.provinces[warsaw].estimated, 1)
  assert.equal(view.provinces[warsaw].observed, 12)
  assert.equal(view.units.length, 1)
  assert.equal(visionFor(g, 'turkey').provinces[warsaw].estimated, undefined)
})

const poznan = port('poland', 'Poznań')
test('player aircraft automatically strike visible hostiles and escort, then return on cooldown', () => {
  const g = match()
  g.players.germany = 'Hanna'
  const bomber = birth(g, 'germany', berlin, 'bomber')
  const fighter = birth(g, 'germany', berlin, 'fighter')
  const victim = birth(g, 'poland', poznan, 'infantry')
  const neutral = birth(g, 'france', berlin, 'infantry')
  const ship = birth(g, 'germany', port('germany', 'Hamburg'), 'destroyer')
  run(g, 2)
  assert.equal(bomber.mission, undefined)
  g.wars.push(['poland', 'germany'])
  run(g, 1)
  assert.equal(bomber.target, poznan)
  assert.equal(bomber.mission, 'bomb')
  assert.equal(fighter.target, poznan)
  assert.equal(fighter.mission, 'escort')
  assert.equal(ship.target, undefined)
  run(g, 5)
  assert.equal(g.shots.filter((s) => s.kind === 'bomber').length, 1)
  assert.ok(victim.hp < 100)
  assert.equal(neutral.hp, 100)
  assert.equal(bomber.region, berlin)
  assert.ok(bomber.cooldown > 0 && !bomber.mission)
  run(g, 5)
  assert.equal(bomber.mission, 'bomb')
  g.wars = []
  const hp = victim.hp
  run(g, 15)
  assert.equal(victim.hp, hp)
  assert.equal(bomber.mission, undefined)
  assert.equal(fighter.mission, undefined)
})

test('automatic player sorties respect fog, range, field ownership and country opt-out across saves', () => {
  const g = match()
  g.players.germany = 'Hanna'
  g.wars.push(['germany', 'poland'], ['germany', 'iceland'])
  const bomber = birth(g, 'germany', berlin, 'bomber')
  const distant = nation.iceland.capital
  birth(g, 'germany', distant, 'infantry')
  birth(g, 'iceland', distant, 'tank')
  birth(g, 'poland', warsaw, 'artillery')
  run(g, 2)
  assert.equal(bomber.mission, undefined)
  assert.equal(command(g, 'germany', { type: 'autoAir', enabled: false }), null)
  birth(g, 'poland', poznan, 'tank')
  assert.equal(visionFor(g, 'poland').countries.germany.autoAir, undefined)
  const restored: Game = JSON.parse(JSON.stringify(g))
  const plane = restored.units.find((u) => u.id === bomber.id)!
  run(restored, 3)
  assert.equal(plane.mission, undefined)
  assert.equal(command(restored, 'germany', { type: 'autoAir', enabled: true }), null)
  plane.cooldown = 1.5
  run(restored, 1)
  assert.equal(plane.mission, undefined)
  run(restored, 1)
  assert.equal(plane.target, poznan)
  assert.equal(command(restored, 'germany', { type: 'autoAir', enabled: false }), null)
  assert.equal(plane.mission, 'bomb')
  run(restored, 18)
  assert.equal(plane.mission, undefined)
  assert.equal(restored.shots.length, 1)
  delete g.provinces[berlin].build.airfield
  command(g, 'germany', { type: 'autoAir', enabled: true })
  run(g, 1)
  assert.equal(bomber.mission, undefined)
})

test('fighters intercept incoming raids and automation preserves manual bomber orders', () => {
  const g = match()
  g.players.germany = 'Hanna'
  g.wars.push(['germany', 'poland'])
  const bomber = birth(g, 'germany', berlin, 'bomber')
  const fighter = birth(g, 'germany', berlin, 'fighter')
  g.provinces[poznan].build.airfield = 1
  const enemy = birth(g, 'poland', poznan, 'bomber')
  birth(g, 'poland', poznan, 'tank')
  assert.equal(
    command(g, 'germany', { type: 'sortie', ids: [bomber.id], region: warsaw, mission: 'factory' }),
    null,
  )
  assert.equal(
    command(g, 'poland', { type: 'sortie', ids: [enemy.id], region: berlin, mission: 'bomb' }),
    null,
  )
  run(g, 1)
  assert.equal(fighter.mission, 'patrol')
  assert.notEqual(fighter.target, warsaw)
  assert.equal(bomber.mission, 'factory')
  assert.equal(bomber.target, warsaw)
  run(g, 5)
  assert.ok(enemy.hp < 160)
  assert.equal(g.provinces[warsaw].build.factory, undefined)
})

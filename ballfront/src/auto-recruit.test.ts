import assert from 'node:assert/strict'
import test from 'node:test'
import { nation, regions } from './atlas'
import { land, type Kind } from './contract'
import { deploymentSite } from './recruit'
import { stats } from './balance'
import { command, createGame, step } from './engine'
import { autoRecruitError, autoRecruitPeriod, stepEconomy } from './economy'
import { transfer } from './diplomacy'
import { readSnapshot, serialize, type Snapshot } from './local-snapshot'
import { visionFor } from './vision'

const capital = nation.turkey.capital
function fixture() {
  const g = createGame()
  g.players.turkey = 'Ankara'
  const c = g.countries.turkey
  function plan(qty: number, kind: Kind = 'infantry', region = capital) {
    return command(g, 'turkey', { type: 'autoRecruit', qty, kind, region })
  }
  function tick(dt: number) {
    g.elapsed += dt
    stepEconomy(g, dt)
  }
  return { g, c, plan, tick }
}

test('one immediate paid recruit and one per period, with stable quantity edits, stop and manual production', () => {
  const { g, c, plan } = fixture()
  const start = g.units.length,
    money = c.money
  assert.equal(plan(1), null)
  assert.equal(g.units.length, start + 1)
  assert.equal(g.units.at(-1)?.region, capital)
  assert.ok(g.units.at(-1)?.squad)
  assert.equal(c.money, money - stats.infantry.cost)
  for (const qty of [1, 2, 1, 2]) assert.equal(plan(qty), null)
  const another = regions.find((r) => r.city && r.home === 'turkey' && r.id !== capital)!.id
  assert.equal(plan(2, 'infantry', another), null)
  assert.equal(c.stats.produced, 2)
  assert.equal(command(g, 'turkey', { type: 'produce', qty: 1, kind: 'infantry', region: capital }), null)
  assert.equal(c.stats.produced, 3)
  step(g, 0)
  step(g, autoRecruitPeriod - 0.01)
  assert.equal(c.stats.produced, 3)
  step(g, 0.01)
  assert.equal(c.stats.produced, 5)
  assert.ok(
    g.units
      .filter((u) => u.owner === 'turkey')
      .slice(-2)
      .every((u) => u.region === another),
  )
  assert.equal(plan(0), null)
  step(g, autoRecruitPeriod)
  assert.equal(c.stats.produced, 5)
})

test('partial training waits for resources or safety, never accumulates debt, and is canceled on transfer', () => {
  const { g, c, plan, tick } = fixture()
  c.money = 100
  assert.equal(plan(3), null)
  assert.equal(c.money, 0)
  assert.equal(c.autoRecruit?.infantry?.remaining, 2)
  assert.equal(autoRecruitError(g, 'turkey', 'infantry', capital), 'Kaynaklar yetersiz')
  c.money = 100
  tick(0.2)
  assert.equal(c.autoRecruit?.infantry?.remaining, 1)
  g.provinces[capital].attacker = 'greece'
  for (let i = 0; i < 4; i++) tick(autoRecruitPeriod)
  assert.equal(c.stats.produced, 2)
  assert.equal(c.autoRecruit?.infantry?.remaining, 3)
  delete g.provinces[capital].attacker
  tick(0.2)
  assert.equal(c.stats.produced, 5)
  transfer(g, capital, 'greece')
  assert.equal(c.autoRecruit?.infantry, undefined)
  assert.equal(g.countries.greece.autoRecruit, undefined)
  tick(autoRecruitPeriod)
  assert.equal(c.stats.produced, 5)
})

test('all land types share manual costs and facility checks, with no free units or tutorial progression', () => {
  const { g, c, plan } = fixture()
  g.tutorial = { step: 3 }
  for (const bad of [-1, 0.5, 11, Infinity, NaN]) assert.ok(plan(bad))
  for (const kind of ['bomber', 'fighter', 'destroyer', 'submarine', 'battleship', 'fake'])
    assert.ok(plan(1, kind as Kind))
  assert.ok(plan(1, 'tank', nation.france.capital))
  delete g.provinces[capital].build.armor
  assert.ok(plan(1, 'tank'))
  g.provinces[capital].build.armor = 1
  assert.equal(c.stats.produced, 0)
  for (const kind of land) {
    const { money, people, oil } = c
    assert.equal(plan(1, kind), null)
    assert.equal(c.money, money - stats[kind].cost)
    assert.equal(c.people, people - stats[kind].people)
    assert.equal(c.oil, oil - stats[kind].oil)
  }
  assert.equal(g.tutorial.step, 3)
  assert.equal(c.stats.produced, land.length)
})

test('save and restore preserve pending targets privately and skip time under AI control', () => {
  const { g, c, plan, tick } = fixture()
  const snap: Snapshot = {
    game: g,
    country: 'turkey',
    paused: true,
    room: {
      code: 'SOLO',
      name: 'Test',
      difficulty: 'normal',
      count: 1,
      free: [],
      elapsed: 0,
      private: true,
      training: true,
      locked: false,
    },
  }
  assert.ok(readSnapshot(serialize(snap)))
  c.money = 100
  assert.equal(plan(2), null)
  tick(3)
  const resumed = readSnapshot(serialize(snap))!.game
  assert.deepEqual(resumed.countries.turkey.autoRecruit, c.autoRecruit)
  assert.equal(visionFor(resumed, 'greece').countries.turkey.autoRecruit, undefined)
  assert.deepEqual(visionFor(resumed, 'turkey').countries.turkey.autoRecruit, c.autoRecruit)
  resumed.countries.turkey.money = 100
  step(resumed, 0.2)
  assert.equal(resumed.countries.turkey.stats.produced, 2)
  assert.equal(resumed.countries.turkey.autoRecruit?.infantry?.next, autoRecruitPeriod)
  delete g.players.turkey
  tick(30)
  assert.equal(c.stats.produced, 1)
  g.players.turkey = 'Another'
  tick(0.2)
  assert.equal(c.stats.produced, 3)
  c.autoRecruit!.infantry!.remaining = -1
  assert.equal(readSnapshot(serialize(snap)), undefined)
})

test('a card with a different facility can use a safe city when the capital is under siege', () => {
  const { g } = fixture()
  const cities = regions.filter((r) => r.city && r.home === 'turkey' && r.id !== capital)
  const sites = [...cities, regions[capital]]
  assert.equal(deploymentSite(g.provinces, sites, capital)?.id, capital)
  g.provinces[capital].attacker = 'greece'
  assert.equal(deploymentSite(g.provinces, sites, capital)?.id, cities[0].id)
  assert.equal(deploymentSite(g.provinces, sites, capital, capital)?.id, capital)
  assert.equal(deploymentSite(g.provinces, [], capital), undefined)
})

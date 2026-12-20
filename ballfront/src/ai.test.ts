import assert from 'node:assert/strict'
import test from 'node:test'
import { aiStep } from './ai'
import { nation, nations, regions } from './atlas'
import { aiProfiles, config, stats } from './balance'
import { command, createGame, step } from './engine'
import { stepDiplomacy } from './diplomacy'
import { land } from './contract'
import type { Difficulty, Game } from './contract'
import { stepEconomy } from './economy'
import { reachable } from './ground-routes'

// Isolate diplomatic choices from troop production and battle outcomes. The
// real dispatcher still checks every offer, acceptance and war declaration.
function diplomacyTurn(g: Game, dt: number) {
  g.elapsed += dt
  aiStep(g, dt, (world, id, cmd) =>
    cmd.type === 'diplomacy' || cmd.type === 'respond' ? command(world, id, cmd) : 'skip',
  )
  stepDiplomacy(g, dt)
}

test('opening wars are staggered, bounded by difficulty and never pile up on one country', () => {
  const starts: number[] = []
  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    const { wars: cap, grace } = aiProfiles[difficulty]
    const g = createGame(difficulty)
    g.players.turkey = 'Player'
    let first = 0
    for (let i = 0; i < 600; i += 4) {
      diplomacyTurn(g, 4)
      assert.ok(g.justifications.length <= 1)
      assert.ok(g.wars.length <= cap)
      assert.equal(new Set(g.wars.flat()).size, 2 * g.wars.length)
      if (g.wars.length && !first) first = g.elapsed
    }
    assert.ok(first >= config.justify + grace)
    assert.equal(g.wars.length, cap)
    starts.push(first)
  }
  assert.ok(starts[0] > starts[1] && starts[1] > starts[2])
})

test('ready justifications in old saves observe the shared cooldown, including across a reload', () => {
  const g = createGame()
  const profile = aiProfiles[g.difficulty]
  g.players = Object.fromEntries(nations.map((n) => [n.id, n.id]))
  delete g.players.germany
  delete g.players.greece
  g.elapsed = 900
  g.justifications = [
    { from: 'germany', to: 'poland', ready: 800 },
    { from: 'greece', to: 'turkey', ready: 800 },
  ]
  diplomacyTurn(g, profile.period)
  assert.equal(g.wars.length, 1)
  const saved = JSON.parse(JSON.stringify(g)) as Game
  diplomacyTurn(saved, profile.cooldown / 2)
  assert.equal(saved.wars.length, 1)
  diplomacyTurn(saved, profile.cooldown / 2 + profile.period)
  assert.equal(saved.wars.length, 2)
})

test('the AI cooldown leaves human diplomacy and emergency capital defense available', () => {
  const g = createGame()
  g.players = Object.fromEntries(nations.map((n) => [n.id, n.id]))
  delete g.players.germany
  g.aiNextExpansion = 600
  assert.equal(command(g, 'poland', { type: 'diplomacy', action: 'justify', target: 'germany' }), null)
  g.elapsed = config.justify
  assert.equal(command(g, 'poland', { type: 'diplomacy', action: 'war', target: 'germany' }), null)
  const army = g.commanders.find((c) => c.owner === 'germany')!
  g.provinces[army.region].attacker = 'poland'
  aiStep(g, aiProfiles[g.difficulty].period, command)
  assert.equal(army.order, 'defend')
})

test('an AI at war keeps its second army guarding the frontier while the first attacks', () => {
  const g = createGame()
  g.players = Object.fromEntries(nations.map((n) => [n.id, n.id]))
  delete g.players.germany
  const lead = g.commanders.find((c) => c.owner === 'germany')!
  assert.equal(command(g, 'germany', { type: 'create', name: '2. Ordu', region: lead.region }), null)
  const reserve = g.commanders.at(-1)!
  assert.equal(command(g, 'germany', { type: 'reinforce', id: reserve.id }), null)
  g.wars.push(['germany', 'poland'])
  g.elapsed = aiProfiles[g.difficulty].period
  aiStep(g, g.elapsed, command)
  assert.equal(lead.order, 'attack')
  assert.equal(reserve.order, 'guard')
  assert.equal(reserve.border, 'poland')
})

function controlledCountry(difficulty: Difficulty, country = 'germany') {
  const g = createGame(difficulty)
  g.players = Object.fromEntries(nations.map((n) => [n.id, n.id]))
  delete g.players[country]
  return g
}

// The real economy and command validation run; only diplomatic expansion and
// movement/combat are held out to isolate how aggressively each bot arms.
function economyTurn(g: Game) {
  g.elapsed += 0.2
  stepEconomy(g, 0.2)
  aiStep(g, 0.2, (world, id, cmd) =>
    cmd.type === 'diplomacy' || cmd.type === 'respond' || cmd.type === 'settle'
      ? 'No diplomatic expansion in this fixture'
      : command(world, id, cmd),
  )
}

test('easy and normal mobilize and research more slowly without changing unit or economy rules', () => {
  const outcomes: { produced: number; research: number; firstResearch: number }[] = []
  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    const g = controlledCountry(difficulty)
    const c = g.countries.germany
    assert.equal(
      g.units.filter((u) => u.owner === 'germany' && (land as readonly string[]).includes(u.kind)).length,
      10,
    )
    assert.deepEqual(
      { money: c.money, people: c.people, oil: c.oil },
      { money: 2500, people: 1800, oil: 350 },
    )
    for (const u of g.units) assert.equal(u.hp, stats[u.kind].hp)
    let firstResearch = 0
    for (let i = 0; i < 1200; i++) {
      economyTurn(g)
      if (c.research && !firstResearch) firstResearch = g.elapsed
    }
    assert.ok(c.money >= 0 && c.people >= 0 && c.oil >= 0)
    outcomes.push({
      produced: c.stats.produced,
      research: Object.values(c.tech).reduce((sum, n) => sum + n - 1, 0),
      firstResearch,
    })
  }
  assert.ok(outcomes[0].produced > 0)
  assert.ok(outcomes[0].produced <= outcomes[1].produced * 0.65)
  assert.ok(outcomes[1].produced <= outcomes[2].produced * 0.75)
  assert.ok(outcomes[0].research < outcomes[1].research && outcomes[1].research <= outcomes[2].research)
  assert.ok(outcomes[0].firstResearch > outcomes[1].firstResearch)
  assert.ok(outcomes[1].firstResearch > outcomes[2].firstResearch && outcomes[2].firstResearch > 0)
})

test('German land recruitment stays connected to Berlin rather than filling isolated East Prussia', () => {
  const g = controlledCountry('normal')
  const mainland = reachable(g, 'germany', nation.germany.capital)
  const firstBarracks = regions.find(
    (r) => g.provinces[r.id].owner === 'germany' && g.provinces[r.id].build.barracks,
  )!
  assert.equal(mainland.has(firstBarracks.id), false, 'the atlas puts isolated East Prussia first')
  const locations: number[] = []
  for (let i = 0; i < 250; i++) {
    g.elapsed += 0.2
    stepEconomy(g, 0.2)
    aiStep(g, 0.2, (world, id, cmd) => {
      const error = command(world, id, cmd)
      if (!error && cmd.type === 'produce' && (land as readonly string[]).includes(cmd.kind))
        locations.push(cmd.region)
      return error
    })
  }
  assert.ok(locations.length >= 2)
  assert.ok(locations.every((region) => mainland.has(region)))
})

test('two normal AIs can reinforce the German-Czech front and resolve real combat without a winner override', () => {
  const g = createGame('normal')
  const duel = new Set(['germany', 'czechoslovakia'])
  g.players = Object.fromEntries(nations.filter((n) => !duel.has(n.id)).map((n) => [n.id, n.id]))
  g.units = g.units.filter((u) => duel.has(u.owner))
  g.commanders = g.commanders.filter((c) => duel.has(c.owner))
  // Keep this one war running to measure combat, instead of the two bots
  // accepting peace and expanding into empty observer countries. All troop
  // orders, production, supply, damage and occupation still use the real engine.
  for (let i = 0; i < 1800; i++) {
    g.wars = [['germany', 'czechoslovakia']]
    g.justifications = []
    g.offers = []
    g.pacts = []
    g.alliances = []
    step(g, 0.2)
  }
  for (const id of duel) {
    assert.ok(g.countries[id].stats.produced > 0)
    assert.ok(g.countries[id].stats.lost > 0)
  }
  assert.ok(g.countries.germany.stats.captured > 0)
  assert.ok(g.units.some((u) => u.owner === 'germany' && u.hp > 0))
  assert.ok(
    regions.filter((r) => r.home === 'germany').every((r) => g.provinces[r.id].owner === 'germany'),
  )
  const mainland = reachable(g, 'germany', nation.germany.capital)
  assert.ok(g.commanders.filter((c) => c.owner === 'germany').every((c) => mainland.has(c.region)))
})

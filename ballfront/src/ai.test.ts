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

const landCount = (g: Game, id: string) => g.provinces.filter((p) => p.owner === id).length

test('independent fronts open concurrently after preparation, without piling onto one nation', () => {
  const starts: number[] = []
  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    const { grace } = aiProfiles[difficulty]
    const g = createGame(difficulty)
    g.players.turkey = 'Player'
    let first = 0
    for (let i = 0; i < 200; i += 4) {
      diplomacyTurn(g, 4)
      const plans = g.justifications.flatMap((j) => [j.from, j.to])
      const engaged = [...plans, ...g.wars.flat()]
      assert.equal(new Set(engaged).size, engaged.length)
      if (g.wars.length && !first) first = g.elapsed
    }
    assert.ok(first >= config.justify + grace)
    assert.ok(g.wars.length >= 4)
    for (const [from, to] of g.wars) assert.ok(landCount(g, from) > landCount(g, to))
    starts.push(first)
  }
  assert.ok(starts[0] > starts[1] && starts[1] > starts[2])
})

test('a smaller neighbour cannot launch a bot invasion, even with a ready justification on reload', () => {
  const g = controlledCountry('hard', 'czechoslovakia')
  g.elapsed = 900
  g.justifications = [{ from: 'czechoslovakia', to: 'germany', ready: 800 }]
  const saved = JSON.parse(JSON.stringify(g)) as Game
  diplomacyTurn(saved, aiProfiles.hard.period)
  assert.equal(saved.wars.length, 0)
  assert.ok(!saved.justifications.some((j) => j.to === 'germany'))
  assert.ok(saved.justifications.length > 0, 'replace the old plan with a smaller neighbour')
})

test('invasion size is checked on the current map, not the starting flags', () => {
  const g = controlledCountry('normal')
  g.elapsed = 900
  g.justifications = [{ from: 'germany', to: 'poland', ready: 880 }]
  for (const p of g.provinces) if (p.owner === 'ussr') p.owner = 'poland'
  diplomacyTurn(g, aiProfiles.normal.period)
  assert.ok(!g.wars.some(([from, to]) => from === 'germany' && to === 'poland'))
})

test('human diplomacy remains unrestricted and a larger AI still responds to a capital threat', () => {
  const g = controlledCountry('normal')
  assert.ok(landCount(g, 'poland') < landCount(g, 'germany'))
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

test('all difficulties keep recruiting past the old peacetime ceilings and harder bots research more', () => {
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
  assert.ok(outcomes.every((x) => x.produced >= 40 && x.firstResearch > 0))
  assert.ok(outcomes[0].research < outcomes[1].research && outcomes[1].research < outcomes[2].research)
})

test('every AI pays for full batches and deploys the starting reserve immediately, including in training', () => {
  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    const g = createGame(difficulty)
    g.players.turkey = 'human'
    if (difficulty === 'easy') g.tutorial = { step: 0 }
    const before = g.nextId
    g.elapsed = aiProfiles[difficulty].period
    aiStep(g, g.elapsed, command)
    for (const [id, country] of Object.entries(g.countries)) {
      const army = g.units.filter((u) => u.owner === id && u.id >= before)
      assert.equal(army.length, id === 'turkey' ? 0 : 19, id)
      assert.ok(army.every((u) => u.commander && u.squad))
      assert.equal(country.money, 2500 - army.reduce((n, u) => n + stats[u.kind].cost, 0))
      assert.equal(country.people, 1800 - army.reduce((n, u) => n + stats[u.kind].people, 0))
      assert.equal(country.oil, 350 - army.reduce((n, u) => n + stats[u.kind].oil, 0))
    }
    for (const c of g.commanders)
      assert.ok(g.units.filter((u) => u.commander === c.id).length <= config.capacity)
  }
})

test('Barbarossa armies above sixty still reinforce, even with no oil, and stop on takeover', () => {
  const g = createGame('normal', 'barbarossa')
  for (const id of Object.keys(g.countries)) if (id !== 'ussr') g.players[id] = id
  const c = g.countries.ussr
  c.oil = 0
  const first = g.nextId
  g.elapsed = aiProfiles.normal.period
  aiStep(g, g.elapsed, command)
  const recruits = g.units.filter((u) => u.id >= first)
  assert.equal(recruits.length, 18)
  assert.ok(recruits.every((u) => u.kind === 'infantry' && u.commander))
  assert.equal(c.people, 0)
  assert.ok(g.commanders.some((a) => a.owner === 'ussr' && a.order === 'attack'))
  g.players.ussr = 'human'
  stepEconomy(g, 0.2)
  g.elapsed += aiProfiles.normal.period
  aiStep(g, aiProfiles.normal.period, command)
  assert.equal(c.stats.produced, 18)
})

test('a bot counterattacks instead of endlessly retreating when its capital cuts supply', () => {
  const g = controlledCountry('normal')
  const capital = nation.germany.capital
  g.provinces[capital].owner = 'poland'
  g.wars.push(['poland', 'germany'])
  for (const u of g.units)
    if (u.owner === 'germany') {
      u.supplied = false
      u.morale = 20
    }
  g.elapsed = aiProfiles.normal.period
  aiStep(g, g.elapsed, command)
  const response = g.commanders.filter((c) => c.owner === 'germany' && c.border === 'poland')
  assert.ok(response.length && response.every((c) => c.order === 'attack'))
  assert.ok(g.units.some((u) => u.owner === 'germany' && u.path.includes(capital)))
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
  assert.ok(regions.filter((r) => r.home === 'germany').every((r) => g.provinces[r.id].owner === 'germany'))
  const mainland = reachable(g, 'germany', nation.germany.capital)
  assert.ok(g.commanders.filter((c) => c.owner === 'germany').every((c) => mainland.has(c.region)))
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { aiStep, reserveOrders } from './ai'
import { nation, nations, regions } from './atlas'
import { aiProfiles, config, stats } from './balance'
import { command, createGame, step } from './engine'
import { stepDiplomacy } from './diplomacy'
import { land } from './contract'
import type { Difficulty, Game } from './contract'
import { stepEconomy } from './economy'
import { botSlots, isSoldier } from './recruit'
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
    const g = createGame(difficulty, undefined, 'legacy')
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
  const g = createGame(difficulty, undefined, 'legacy')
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

test('all difficulties honour the same province cap and harder bots research more', () => {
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
  assert.ok(outcomes.every((x) => x.produced === 6 && x.firstResearch > 0))
  assert.ok(outcomes[0].research < outcomes[1].research && outcomes[1].research < outcomes[2].research)
})

test('every AI pays only for available slots across all three arms, including in training', () => {
  for (const difficulty of ['easy', 'normal', 'hard'] as const) {
    const g = createGame(difficulty)
    g.players.turkey = 'human'
    if (difficulty === 'easy') g.tutorial = { step: 0 }
    const before = g.nextId
    g.elapsed = aiProfiles[difficulty].period
    aiStep(g, g.elapsed, command)
    for (const [id, country] of Object.entries(g.countries)) {
      const army = g.units.filter((u) => u.owner === id && u.id >= before)
      const initial = g.units.filter((u) => u.owner === id && u.id < before).length
      const room = Math.max(0, Math.floor(landCount(g, id) / 20) - initial)
      const purchases = [
        ...army,
        ...country.queue.flatMap((job) => Array.from({ length: job.qty }, () => job)),
      ]
      assert.ok(purchases.length <= room, id)
      if (id === 'turkey') assert.equal(purchases.length, 0)
      else if (room > purchases.length)
        assert.ok(country.money < stats.infantry.cost || country.people < stats.infantry.people)
      assert.ok(army.every((u) => u.commander && u.squad))
      assert.equal(country.money, 2500 - purchases.reduce((n, u) => n + stats[u.kind].cost, 0))
      assert.equal(country.people, 1800 - purchases.reduce((n, u) => n + stats[u.kind].people, 0))
      assert.equal(country.oil, 350 - purchases.reduce((n, u) => n + stats[u.kind].oil, 0))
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
  const initial = g.units.filter((u) => u.owner === 'ussr').length
  g.elapsed = aiProfiles.normal.period
  aiStep(g, g.elapsed, command)
  const recruits = g.units.filter((u) => u.id >= first)
  assert.equal(recruits.length, Math.floor(landCount(g, 'ussr') / 20) - initial)
  assert.ok(recruits.every((u) => u.kind === 'infantry' && u.commander))
  assert.equal(c.people, 1800 - recruits.length * stats.infantry.people)
  assert.ok(g.commanders.some((a) => a.owner === 'ussr' && a.order === 'attack'))
  g.players.ussr = 'human'
  stepEconomy(g, 0.2)
  g.elapsed += aiProfiles.normal.period
  aiStep(g, aiProfiles.normal.period, command)
  assert.equal(c.stats.produced, recruits.length)
})

test('losses, annexation, transfers and human takeover change available recruitment slots', () => {
  const g = controlledCountry('normal')
  const id = 'germany'
  const c = g.countries[id]
  const cap = () => Math.floor(landCount(g, id) / 20)
  const troops = () => g.units.filter((u) => u.owner === id)
  const turn = () => {
    const dt = aiProfiles[g.difficulty].period
    g.elapsed += dt
    aiStep(g, dt, command)
  }
  c.money = c.people = c.oil = 100000
  troops().find((u) => isSoldier(u.kind))!.embarked = true
  turn()
  assert.equal(troops().length, cap())
  const casualty = troops().at(-1)
  g.units = g.units.filter((u) => u !== casualty)
  turn()
  assert.equal(troops().length, cap())
  const gains = g.provinces.filter((p) => p.owner === 'poland').slice(0, 41)
  for (const p of gains) p.owner = id
  turn()
  assert.equal(troops().length, cap())
  for (const p of gains) p.owner = 'poland'
  const inherited = troops().length
  assert.ok(inherited > cap())
  for (let i = 0; i < 8; i++) turn()
  assert.equal(troops().length, inherited)
  assert.equal(c.queue.length, 0)
  g.players[id] = 'human'
  assert.equal(
    command(g, id, { type: 'produce', kind: 'infantry', region: nation[id].capital, qty: 10 }),
    null,
  )
  assert.equal(troops().length, inherited + 10)
})

test('ground, air and naval orders share a single cap, including pending batches', () => {
  assert.equal(botSlots({ queue: [] }, 19, 0).free, 0)
  assert.equal(botSlots({ queue: [] }, 39, 0).free, 1)
  assert.equal(botSlots({ queue: [] }, 40, 0).free, 2)
  const job = { region: 1, duration: 1, remaining: 1 }
  const quota = botSlots(
    {
      queue: [
        { ...job, kind: 'tank', qty: 2 },
        { ...job, kind: 'fighter', qty: 1 },
        { ...job, kind: 'destroyer', qty: 1 },
      ],
    },
    480,
    19,
    1,
  )
  assert.deepEqual(quota, { free: 1, support: 1 })
  assert.deepEqual(botSlots({ queue: [] }, 480, 21, 4), { free: 3, support: 0 })
  assert.deepEqual(botSlots({ queue: [] }, 480, 25), { free: 0, support: 0 })

  const g = controlledCountry('hard', 'ussr')
  const c = g.countries.ussr
  c.money = c.people = c.oil = 100000
  const limit = Math.floor(landCount(g, 'ussr') / 20)
  let pending = false
  for (let i = 0; i < 1500; i++) {
    economyTurn(g)
    const units = g.units.filter((u) => u.owner === 'ussr')
    const orders = c.queue.reduce((sum, job) => sum + job.qty, 0)
    if (orders) pending = true
    assert.ok(units.length + orders <= limit)
    assert.ok(units.filter((u) => !isSoldier(u.kind)).length + orders <= Math.floor(limit / 6))
  }
  assert.ok(pending)
  assert.equal(g.units.filter((u) => u.owner === 'ussr').length, limit)
  assert.equal(c.queue.length, 0)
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
  const g = createGame('normal', undefined, 'legacy')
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

test('a brief Socket.IO reconnect preserves the split army before AI takeover', () => {
  const game = createGame()
  const id = nations[0].id
  const period = aiProfiles[game.difficulty].period
  const dt = period / nations.length
  reserveOrders(game, id)
  let count = 0
  const observe = (_: Game, actor: string) => {
    if (id === actor) count++
    return 'skip'
  }
  game.elapsed = dt
  aiStep(game, dt, observe)
  assert.equal(count, 0)
  game.elapsed += period
  aiStep(game, dt, observe)
  assert.ok(count > 0)
})

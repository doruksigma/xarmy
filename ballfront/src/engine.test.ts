import test from 'node:test'
import assert from 'node:assert/strict'
import { nation, nations, regions } from './atlas'
import { aiProfiles, config, stats } from './balance'
import type { Command, Deal, Game, Treaty } from './contract'
import { land } from './contract'
import { command, createGame, step } from './engine'
import { allied, atWar, canPass, checkVictory, conquer, stepDiplomacy } from './diplomacy'
import {
  buildingCost,
  income,
  jobState,
  maxQueue,
  productionDuration,
  researchCost,
  stepEconomy,
} from './economy'
import { aiStep } from './ai'

const tr = 'turkey',
  bg = 'bulgaria',
  de = 'germany'
const city = nation[tr].capital
function quiet() {
  const g = createGame()
  g.players = Object.fromEntries(nations.map((country) => [country.id, country.en]))
  return g
}
function act(g: Game, id: string, cmd: Command) {
  assert.equal(command(g, id, cmd), null, JSON.stringify(cmd))
}
function accept(g: Game, from: string, to: string, treaty: Treaty, region?: number) {
  act(g, from, { type: 'diplomacy', action: treaty, target: to, region })
  const id = g.offers.at(-1)!.id
  assert.ok(command(g, from, { type: 'respond', id, accept: true }))
  act(g, to, { type: 'respond', id, accept: true })
  assert.ok(command(g, to, { type: 'respond', id, accept: true }))
}

test('campaign starts at peace with a complete economy, command group, reserves and separate air assets for every seat', () => {
  const g = quiet()
  assert.ok(nations.length >= 30)
  assert.equal(g.elapsed, 0)
  assert.equal(g.wars.length, 0)
  const unique = new Set([...g.units, ...g.commanders].map((u) => u.id))
  assert.equal(unique.size, g.units.length + g.commanders.length)
  for (const { id, capital } of nations) {
    assert.equal(g.provinces[capital].owner, id)
    assert.ok(g.countries[id].income > 0)
    const c = g.commanders.find((c) => c.owner === id)!
    const units = g.units.filter((u) => u.owner === id)
    const army = units.filter((u) => u.base === undefined)
    assert.equal(army.length, config.capacity)
    const squad = army[0].squad!
    assert.ok(squad && !unique.has(squad))
    unique.add(squad)
    assert.ok(army.every((u) => u.squad === squad && u.squadName === '1. Ordu'))
    assert.ok(units.filter((u) => u.base !== undefined).every((u) => !u.squad && !u.squadName))
    assert.equal(units.filter((u) => u.commander === c.id).length, 5)
    assert.equal(units.filter((u) => u.base === undefined && !u.commander).length, 5)
    assert.ok(units.some((u) => u.kind === 'bomber' && u.base === capital && !u.commander))
    for (const ship of units.filter((u) => u.kind === 'destroyer')) {
      assert.equal(regions[ship.region].terrain, 'sea')
      assert.ok(g.provinces[ship.base!].build.port)
    }
  }
})

test('only authoritative production costs are debited, rejecting forged sites, amounts and missing facilities', () => {
  const g = quiet(),
    c = g.countries[tr]
  const invalid: Command[] = [
    { type: 'produce', kind: 'submarine', qty: 1, region: nation[de].capital },
    { type: 'produce', kind: 'infantry', qty: -1, region: city },
    { type: 'produce', kind: 'tank', qty: 1.5, region: city },
    { type: 'produce', kind: 'heavy', qty: 10, region: city },
    { type: 'produce', kind: 'battleship', qty: 1, region: city },
    { type: 'build', building: 'port', region: city },
    { type: 'build', building: 'fort', region: -1 },
    { type: 'diplomacy', action: 'money', target: bg, amount: -1 },
    { type: 'diplomacy', action: 'money', target: '__proto__', amount: 1 },
  ]
  const before = structuredClone(c)
  for (const cmd of invalid) assert.ok(command(g, tr, cmd), JSON.stringify(cmd))
  assert.deepEqual(c, before)
  act(g, tr, { type: 'produce', region: city, kind: 'tank', qty: 2 })
  assert.equal(c.money, before.money - 2 * stats.tank.cost)
  assert.equal(c.people, before.people - 2 * stats.tank.people)
  assert.equal(c.oil, before.oil - 2 * stats.tank.oil)
  assert.ok(command(g, '__proto__', { type: 'research', tech: 'air' }))
})

test('all five land batches deploy in the accepted command, with costs, statistics and squads', () => {
  const g = quiet(),
    c = g.countries[tr]
  c.money = c.people = c.oil = 10000
  const first = g.units.length
  for (const kind of land) {
    const { money, people, oil } = c
    assert.equal(productionDuration(g, tr, city, kind), 0)
    act(g, tr, { type: 'produce', region: city, kind, qty: 2 })
    assert.equal(c.money, money - 2 * stats[kind].cost)
    assert.equal(c.people, people - 2 * stats[kind].people)
    assert.equal(c.oil, oil - 2 * stats[kind].oil)
    assert.equal(c.queue.length, 0)
    assert.equal(c.stats.produced, g.units.length - first)
    assert.equal(g.elapsed, 0)
    assert.ok(
      g.units.slice(-2).every((u) => u.kind === kind && u.region === city && u.owner === tr && u.squad),
    )
  }
  const troops = g.units.slice(first)
  assert.equal(troops.length, 10)
  assert.ok(troops.every((u) => u.squad === troops[0].squad && u.squadName === '2. Ordu'))
  stepEconomy(g, 60)
  assert.equal(c.stats.produced, 10)
  assert.equal(g.units.length, first + 10)
})

test('full timed lines do not block instant infantry, nor does recruitment advance a timer', () => {
  const g = quiet(),
    c = g.countries[tr]
  c.money = c.oil = c.people = 100000
  for (let i = 0; i < maxQueue; i++) act(g, tr, { type: 'produce', region: city, kind: 'fighter', qty: 1 })
  const old = structuredClone(c.queue)
  assert.ok(command(g, tr, { type: 'produce', region: city, kind: 'fighter', qty: 1 }))
  act(g, tr, { type: 'produce', region: city, kind: 'infantry', qty: 10 })
  assert.equal(c.stats.produced, 10)
  assert.deepEqual(c.queue, old)
})

test('paid land orders from older saves resolve once when secure, without charging again', () => {
  const g = quiet(),
    c = g.countries[tr],
    funds = c.money
  c.queue.push({ kind: 'infantry', region: city, remaining: 2, duration: 8, qty: 3 })
  g.provinces[city].attacker = bg
  step(g, 0)
  g.elapsed += 0.1
  stepEconomy(g, 0.1)
  assert.equal(c.stats.produced, 0)
  assert.ok(command(g, tr, { type: 'produce', region: city, kind: 'tank', qty: 1 }))
  delete g.provinces[city].attacker
  step(g, 0.1)
  assert.equal(c.queue.length, 0)
  assert.equal(c.stats.produced, 3)
  assert.ok(g.units.slice(-3).every((u) => u.squad && u.kind === 'infantry'))
  step(g, 1)
  assert.equal(c.stats.produced, 3)
  assert.equal(c.money, funds)
})

test('air and naval lines advance independently and preserve order within each facility', () => {
  const g = quiet(),
    c = g.countries[tr]
  const port = regions.find((r) => r.home === tr && g.provinces[r.id].build.port)!.id
  act(g, tr, { type: 'produce', region: city, kind: 'fighter', qty: 2 })
  act(g, tr, { type: 'produce', region: city, kind: 'bomber', qty: 1 })
  act(g, tr, { type: 'produce', region: port, kind: 'destroyer', qty: 1 })
  assert.deepEqual(
    c.queue.map((j) => jobState(g, tr, j)),
    ['active', 'waiting', 'active'],
  )
  const first = g.units.length
  stepEconomy(g, 23.9)
  assert.equal(c.stats.produced, 0)
  stepEconomy(g, 0.1)
  assert.equal(c.stats.produced, 1)
  assert.equal(c.queue[0].qty, 1)
  assert.equal(c.queue[1].remaining, stats.bomber.duration)
  assert.ok(Math.abs(c.queue[2].remaining - 6) < 0.001)
  stepEconomy(g, 6)
  stepEconomy(g, 50)
  assert.deepEqual(
    g.units.slice(first).map((u) => u.kind),
    ['fighter', 'destroyer', 'fighter', 'bomber'],
  )
  assert.ok(g.units.slice(first).every((u) => !u.commander && !u.squad))
  assert.equal(c.stats.produced, 4)
  assert.equal(c.queue.length, 0)
})

test('ownership controls payments and clears the losing production queue, including partially trained units', () => {
  const g = quiet(),
    c = g.countries[tr]
  const baseline = c.income,
    enemyIncome = g.countries[bg].income
  act(g, tr, { type: 'produce', kind: 'infantry', qty: 1, region: city })
  const funds = c.money
  step(g, config.day)
  assert.equal(c.money, funds + baseline)
  act(g, tr, { type: 'produce', kind: 'fighter', qty: 1, region: city })
  g.wars.push([bg, tr])
  g.provinces[city].attacker = bg
  assert.equal(jobState(g, tr, c.queue[0]), 'blocked')
  stepEconomy(g, 1)
  assert.equal(c.queue[0].remaining, stats.fighter.duration)
  conquer(g, city, bg)
  assert.equal(g.provinces[city].owner, bg)
  assert.ok(c.income < baseline)
  assert.ok(g.countries[bg].income > enemyIncome)
  assert.equal(g.countries[bg].income, income(g, bg).money)
  assert.equal(c.queue.length, 0)
  act(g, bg, { type: 'produce', kind: 'infantry', qty: 1, region: city })
  assert.equal(g.countries[bg].queue.length, 0)
  assert.equal(g.units.at(-1)?.owner, bg)
  assert.equal(g.units.at(-1)?.region, city)
})

test('facility and research improvements stop at level 5 and affect new recruitment times', () => {
  const g = quiet(),
    c = g.countries[tr]
  c.money = 25_000
  const initial = productionDuration(g, tr, city, 'fighter')
  for (let level = 1; level <= 4; level++) {
    const before = c.money
    act(g, tr, { type: 'build', region: city, building: 'airfield' })
    act(g, tr, { type: 'research', tech: 'industry' })
    assert.equal(c.money, before - buildingCost('airfield', level) - researchCost(level))
    assert.ok(command(g, tr, { type: 'research', tech: 'air' }))
    stepEconomy(g, c.research!.duration)
    assert.equal(c.tech.industry, level + 1)
  }
  assert.ok(command(g, tr, { type: 'research', tech: 'industry' }))
  assert.ok(command(g, tr, { type: 'build', region: city, building: 'airfield' }))
  assert.ok(productionDuration(g, tr, city, 'fighter') < initial)
})

test('war requires a ready justification, ally co-belligerence works, and armistice ends the correct war only', () => {
  const g = quiet()
  accept(g, tr, de, 'alliance')
  accept(g, tr, bg, 'access')
  assert.ok(canPass(g, tr, bg) && !canPass(g, bg, tr))
  act(g, tr, { type: 'diplomacy', target: bg, action: 'justify' })
  assert.ok(g.events.some((e) => e.to === bg))
  g.elapsed += config.justify - 0.01
  assert.ok(command(g, tr, { type: 'diplomacy', target: bg, action: 'war' }))
  g.elapsed += 0.01
  act(g, tr, { type: 'diplomacy', target: bg, action: 'war' })
  assert.ok(atWar(g, tr, bg))
  assert.equal(canPass(g, tr, bg), false)
  act(g, de, { type: 'diplomacy', target: bg, action: 'join' })
  assert.ok(atWar(g, de, bg))
  const commander = g.commanders.find((c) => c.owner === tr)!
  act(g, tr, { type: 'order', id: commander.id, border: bg, order: 'attack' })
  accept(g, bg, tr, 'peace')
  assert.ok(!atWar(g, tr, bg) && atWar(g, de, bg))
  assert.equal(commander.order, 'guard')
  assert.ok(
    [commander, ...g.units.filter((u) => u.commander === commander.id)].every(
      (unit) => !unit.path.length && unit.tx === undefined && unit.ty === undefined,
    ),
  )
  accept(g, bg, tr, 'nap')
  assert.ok(command(g, tr, { type: 'diplomacy', target: bg, action: 'justify' }))
  act(g, tr, { type: 'diplomacy', target: de, action: 'leave' })
  assert.ok(!allied(g, tr, de))
})

test('approved exchanges are directional, secure and expire without charging the other side', () => {
  const g = quiet(),
    funds = g.countries[bg].money,
    region = regions.find((r) => r.home === bg && !r.capital)!.id
  act(g, tr, { type: 'diplomacy', target: bg, action: 'money', amount: 150 })
  assert.equal(g.countries[bg].money, funds + 150)
  accept(g, tr, bg, 'demand', region)
  assert.equal(g.provinces[region].owner, tr)
  act(g, bg, { type: 'diplomacy', action: 'access', target: tr })
  g.elapsed = g.offers[0].expires
  stepDiplomacy(g, 0.1)
  assert.equal(g.offers.length, 0)
  assert.ok(!canPass(g, bg, tr))
})

for (const deal of ['annex', 'puppet', 'take', 'peace', 'release'] as Deal[])
  test('capital plus city majority starts a reversible surrender, followed by ' + deal, () => {
    const g = quiet(),
      capital = nation[bg].capital
    const cityIds = regions.filter((r) => r.city && r.home === bg).map((r) => r.id)
    const extra = regions.find((r) => !r.city && r.home === bg)!.id
    g.wars.push([tr, bg])
    conquer(g, capital, tr)
    stepDiplomacy(g, 21)
    assert.ok(!g.countries[bg].fallen)
    for (const id of cityIds) conquer(g, id, tr)
    stepDiplomacy(g, 19)
    assert.ok(!g.countries[bg].fallen)
    conquer(g, capital, bg)
    stepDiplomacy(g, 1)
    assert.equal(g.countries[bg].surrender, undefined)
    conquer(g, capital, tr)
    stepDiplomacy(g, 20)
    assert.ok(g.countries[bg].fallen)
    assert.equal(g.countries[tr].stats.wins, 1)
    assert.ok(!g.units.some((u) => u.owner === bg))
    assert.ok(!atWar(g, tr, bg))
    assert.ok(command(g, de, { type: 'settle', target: bg, deal: 'annex' }))
    assert.ok(command(g, tr, { type: 'settle', target: bg, deal: 'take', regions: [nation[de].capital] }))
    act(g, tr, { type: 'settle', target: bg, deal, regions: deal === 'take' ? [extra] : undefined })
    assert.equal(g.settlements.length, 0)
    assert.equal(g.provinces[extra].owner, deal === 'annex' || deal === 'take' ? tr : bg)
    assert.equal(g.provinces[capital].owner, deal === 'annex' ? tr : bg)
    assert.equal(g.countries[bg].master, deal === 'puppet' ? tr : undefined)
    assert.equal(!!g.countries[bg].fallen, deal === 'annex')
  })

test('European victory counts regional control and requires continuous possession for an entire minute', () => {
  const g = quiet(),
    european = regions.filter((r) => r.europe && r.home)
  const cut = Math.ceil(european.length * config.threshold)
  for (const r of regions) if (r.home) g.provinces[r.id].owner = bg
  for (let i = 0; i < cut; i++) g.provinces[european[i].id].owner = i % 2 ? tr : de
  checkVictory(g, 60)
  assert.equal(g.victory, undefined)
  g.alliances.push([tr, de])
  checkVictory(g, 59.9)
  assert.ok(!g.winners)
  g.provinces[european[0].id].owner = bg
  checkVictory(g, 1)
  assert.equal(g.victory, undefined)
  g.provinces[european[0].id].owner = tr
  checkVictory(g, 60)
  assert.deepEqual(new Set(g.winners), new Set([de, tr]))
  const t = g.elapsed
  step(g, 10)
  assert.equal(g.elapsed, t)
  assert.ok(command(g, tr, { type: 'research', tech: 'navy' }))
})

test('an unoccupied seat spends real funds, assigns troops, initiates diplomacy and stops on human takeover', () => {
  const g = quiet(),
    c = g.countries[tr]
  delete g.chronicle
  delete g.players[tr]
  const issued: Command[] = [],
    human = g.countries[de].money,
    income = g.countries[de].income
  const run = () =>
    aiStep(g, 0.2, (game, id, cmd) => {
      assert.equal(id, tr)
      const error = command(game, id, cmd)
      if (!error) issued.push(cmd)
      return error
    })
  let available = c.money
  for (let i = 0; i < 600; i++) {
    g.elapsed += 0.2
    const before = c.money
    stepEconomy(g, 0.2)
    available += c.money - before
    run()
  }
  for (const type of ['produce', 'build', 'research', 'reinforce', 'order', 'diplomacy'])
    assert.ok(
      issued.some((c) => c.type === type),
      type,
    )
  assert.ok(c.money < available && c.money >= 0)
  assert.equal(g.countries[de].money, human + income * 12)
  assert.ok(g.commanders.every((c) => g.units.filter((u) => u.commander === c.id).length <= config.capacity))
  g.players[tr] = 'test'
  const previous = issued.length
  for (let i = 0; i < 60; i++) {
    g.elapsed += 0.2
    run()
  }
  assert.equal(issued.length, previous)
})

test('an island AI launches a real port-to-coast expedition against an opponent across the sea', () => {
  const g = quiet(),
    owner = 'ireland',
    enemy = 'france'
  delete g.players[owner]
  const commander = g.commanders.find((c) => c.owner === owner)!
  const start = commander.region
  g.wars.push([owner, enemy])
  g.elapsed = aiProfiles[g.difficulty].period
  aiStep(g, g.elapsed, command)
  const trip = commander.voyage
  assert.ok(trip && !trip.embarked)
  assert.equal(commander.region, start)
  assert.ok(g.provinces[trip.port].build.port)
  assert.equal(g.provinces[trip.target].owner, enemy)
  assert.ok(trip.path.slice(0, -1).every((r) => regions[r].terrain === 'sea'))
})

test('the AI repairs an airfield and resumes a paid batch after a bombing', () => {
  const g = quiet(),
    c = g.countries[tr]
  delete g.players[tr]
  act(g, tr, { type: 'produce', region: city, kind: 'fighter', qty: 1 })
  const job = c.queue[0]
  delete g.provinces[city].build.airfield
  stepEconomy(g, 1)
  assert.equal(job.remaining, job.duration)
  assert.equal(jobState(g, tr, job), 'blocked')
  g.elapsed = aiProfiles[g.difficulty].period
  aiStep(g, g.elapsed, command)
  assert.equal(g.provinces[city].build.airfield, 1)
  stepEconomy(g, 1)
  assert.equal(job.remaining, job.duration - 1)
})

test('nations can break non-aggression pacts and revoke military access', () => {
  const g = quiet()
  const other = 'greece'
  g.pacts.push([tr, other])
  g.access.push([other, tr])
  assert.ok(command(g, tr, { type: 'diplomacy', target: other, action: 'justify' }))
  act(g, tr, { type: 'diplomacy', target: other, action: 'breakNap' })
  assert.equal(g.pacts.length, 0)
  act(g, tr, { type: 'diplomacy', target: other, action: 'revokeAccess' })
  assert.equal(g.access.length, 0)
  act(g, tr, { type: 'diplomacy', target: other, action: 'justify' })
  assert.ok(g.justifications.some((j) => j.from === tr && j.to === other))
})


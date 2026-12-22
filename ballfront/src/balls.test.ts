import test from 'node:test'
import assert from 'node:assert/strict'
import { nation, nations, regions } from './atlas'
import { armyMarkers, columnIds, stacks, visualStacks } from './balls-view'
import type { Game, Command } from './contract'
import { command, createGame, step } from './engine'
import { contains, dist } from './ground-routes'
import { birth, stepEconomy } from './economy'
import { claimGarrison } from './garrison'
import { config } from './balance'
import { visionFor } from './vision'
import { assignSquads } from './squads'

const owner = 'turkey',
  home = nation[owner].capital
const land = regions[home].neighbors.find((n) => regions[n].home === owner && !regions[n].city)!
// Bolu and Ankara are now separated by playable sectors.
const city = regions.find((r) => r.home === owner && r.city === 'Bolu')!.id
const own = (g: Game) => stacks(g, owner)
const act = (g: Game, c: Command) => assert.equal(command(g, owner, c), null, JSON.stringify(c))
function game() {
  const g = createGame()
  g.players = Object.fromEntries(nations.map((n) => [n.id, n.tr]))
  return g
}
test('ten soldiers move independently, then reunite on arrival even outside cities', () => {
  const g = game(),
    start = own(g).flat()
  assert.equal(own(g).length, 10)
  // All ten must fit in the new, smaller capital sector without stacking.
  assert.ok(start.every((u) => contains(regions[home], u)))
  assert.ok(start.every((a) => start.every((b) => a === b || dist(a, b) > 0.2)))
  const points = start.map((u) => ({ x: u.x, y: u.y }))
  step(g, 1)
  act(g, { type: 'balls', order: 'move', ids: [start[0].id], region: land })
  step(g, 0.5)
  assert.ok(dist(start[0], points[0]) > 0 && dist(start[0], points[0]) < 0.55)
  assert.ok(start.slice(1).every((u, i) => dist(u, points[i + 1]) === 0))
  act(g, { type: 'balls', order: 'move', ids: start.map((u) => u.id), region: land })
  step(g, 14)
  assert.deepEqual(
    own(g).map((row) => row.length),
    [10],
  )
  assert.ok(start.every((u) => u.region === land && u.stack === start[0].id))
  assert.equal(new Set(start.map((u) => u.id)).size, 10)
})
test('automatic guard covers the borders, can retarget one unit and auto-attack uses only declared wars', () => {
  const g = game(),
    units = own(g).flat(),
    ids = units.map((u) => u.id)
  act(g, { type: 'balls', order: 'guard', ids })
  const guarded = new Set(g.commanders.filter((c) => c.manual).map((c) => c.border))
  assert.ok(guarded.size >= 3 && guarded.has('bulgaria') && guarded.has('greece'))
  const idem = units.slice(1).map((u) => u.commander)
  act(g, { type: 'balls', order: 'stop', ids: [ids[0]] })
  assert.deepEqual(
    units.slice(1).map((u) => u.commander),
    idem,
  )
  assert.equal(units[0].tx, undefined)
  const before = structuredClone(g)
  assert.ok(command(g, owner, { type: 'balls', order: 'attack', ids }))
  assert.deepEqual(g, before)
  g.wars.push([owner, 'bulgaria'], [owner, 'greece'])
  act(g, { type: 'balls', order: 'attack', ids })
  assert.deepEqual(
    new Set(g.commanders.filter((c) => c.manual).map((c) => c.border)),
    new Set(['greece', 'bulgaria']),
  )
  step(g, 40)
  assert.ok(g.countries[owner].stats.captured > 0)
})
for (const percent of [25, 50, 75] as const)
  test(
    'city arrival and ' +
      percent +
      '% split retain every real unit, independent orders and casualty-safe leadership',
    () => {
      const g = game()
      const original = own(g).flat(),
        ids = original.map((u) => u.id)
      act(g, { type: 'balls', ids, order: 'move', region: city })
      assert.equal(own(g).length, 10)
      step(g, 20)
      assert.equal(own(g).length, 1)
      assert.equal(own(g)[0].length, 10)
      const detached = Math.floor((original.length * percent) / 100)
      act(g, { type: 'split', id: ids[9], percent })
      step(g, 4)
      const [left, right] = own(g)
      assert.equal(left.length, detached)
      assert.equal(right.length, 10 - detached)
      assert.ok(dist(left[0], right[0]) > 0.2)
      assert.deepEqual(
        own(g)
          .flat()
          .map((u) => u.id),
        ids,
      )
      assert.equal(own(visionFor(g, owner)).length, 2)
      act(g, { type: 'balls', ids: [left[1].id], order: 'move', region: home })
      step(g, 1)
      assert.ok(left.every((u) => u.commander === left[0].commander && dist(u, left[0]) === 0))
      left[0].hp = 0
      step(g, 16)
      assert.ok(left.slice(1).every((u) => u.region === home))
      assert.equal(own(g).length, 2)
      assert.ok(right.every((u) => u.region === city))
      for (const group of own(g)) assert.equal(group[0].stack ?? group[0].id, group[0].id)
    },
  )
test('reinforcements enter a friendly city stack without a ten soldier cap, invalid commands stay atomic', () => {
  const g = game()
  const plane = g.units.find((u) => u.kind === 'bomber' && u.owner === owner)!
  const id = own(g)[0][0].id
  const before = structuredClone(g)
  assert.ok(command(g, owner, { type: 'balls', order: 'guard', ids: [id, plane.id] }))
  assert.ok(command(g, owner, { type: 'balls', order: 'move', ids: [id], region: nation.germany.capital }))
  assert.ok(command(g, owner, { type: 'split', id: plane.id, percent: 50 }))
  assert.deepEqual(g, before)
  act(g, { type: 'produce', region: home, kind: 'infantry', qty: 2 })
  step(g, 20)
  assert.equal(own(g).length, 1)
  assert.equal(own(g)[0].length, 12)
  assert.ok(!plane.stack)
  act(g, { type: 'balls', order: 'guard', ids: [id], border: 'bulgaria' })
  step(g, 30)
  const units = own(g).flat()
  assert.equal(own(g).length, 12)
  assert.ok(units.every((u) => u.region !== home && u.stack === undefined))
  assert.ok(new Set(units.map((u) => [u.x, u.y].join())).size === 12)
})
function crossBlackSea(airDefense: boolean) {
  const g = game()
  if (!airDefense) assert.equal(command(g, 'bulgaria', { type: 'autoAir', enabled: false }), null)
  const port = regions.find((r) => r.home === owner && r.city === 'İstanbul')!.id
  const dest = regions.find((r) => r.home === 'bulgaria' && r.city === 'Varna')!.id
  const u = birth(g, owner, port, 'infantry')
  const cmd = { type: 'embark', id: u.id, region: dest } as const
  assert.ok(command(g, owner, cmd))
  g.wars.push([owner, 'bulgaria'])
  act(g, cmd)
  for (let i = 0; i < 100 && !u.embarked; i++) step(g, 0.2)
  assert.equal(u.embarked, true)
  assert.ok(!own(g).flat().includes(u))
  step(g, 40)
  return { g, dest, u }
}

test('land units embark without a commander ID, then land and capture at hostile coast', () => {
  const { g, dest } = crossBlackSea(false)
  assert.equal(g.provinces[dest].owner, owner)
})

test('an undefended beach falls even with automatic support enabled and no ground gunner', () => {
  const { g, dest, u } = crossBlackSea(true)
  assert.equal(g.provinces[dest].owner, owner)
  assert.ok(u.hp > 0)
  assert.equal(u.hp, crossBlackSea(false).u.hp) // A destroyer can still fire on transports.
})

test('a commander can dispatch the selected five from a city of ten without moving the other five', () => {
  const g = game()
  claimGarrison({ game: g }, owner)
  const everyone = own(g)[0],
    ids = everyone.map((u) => u.id)
  const before = everyone.map((u) => [u.id, u.kind, u.hp])
  assert.equal(everyone.length, 10)
  act(g, { type: 'split', id: ids[0], percent: 50 })
  const first = ids.slice(0, 5),
    rest = ids.slice(5)
  const balance = g.countries[owner].money
  const original = everyone[0].squad!
  assert.ok(everyone.every((u) => u.squad === original))
  act(g, { type: 'squad', ids: first, name: '2. Ordu' })
  const squad = everyone[0].squad!
  assert.ok(squad > 0 && squad !== original)
  assert.equal(g.countries[owner].money, balance - config.commander)
  assert.ok(command(g, owner, { type: 'squad', ids: first, name: '2. Ordu' }))
  act(g, { type: 'balls', ids: [first[0]], order: 'move', region: city })
  step(g, 20)
  assert.ok(everyone.slice(0, 5).every((u) => u.region === city && u.squad === squad))
  assert.ok(everyone.slice(5).every((u) => u.region === home && u.squad === original))
  act(g, { type: 'balls', ids: [first[0]], order: 'move', region: home })
  step(g, 20)
  assert.equal(own(g)[0].length, 10)
  assert.deepEqual(
    own(g)[0].map((u) => [u.id, u.kind, u.hp]),
    before,
  )
  const unchanged = structuredClone(g)
  assert.ok(command(g, owner, { type: 'balls', ids: [first[0]], members: [-7], order: 'guard' }))
  assert.ok(
    command(g, owner, {
      type: 'balls',
      ids: [first[0]],
      members: first,
      order: 'move',
      region: nation.germany.capital,
    }),
  )
  assert.deepEqual(g, unchanged)
  act(g, { type: 'balls', ids: [first[0]], members: first, order: 'guard', border: 'bulgaria' })
  step(g, 42)
  assert.deepEqual(
    own(g)
      .map((row) => row.length)
      .sort(),
    [1, 1, 1, 1, 1, 5],
  )
  const stay = own(g).find((row) => row.length === 5)!
  assert.deepEqual(
    stay.map((u) => u.id),
    rest,
  )
  assert.ok(stay.every((u) => u.region === home))
  assert.ok(everyone.slice(0, 5).every((u) => u.region !== home && !u.stack && u.squad === squad))
  assert.ok(command(g, 'greece', { type: 'disband', id: squad }))
  act(g, { type: 'disband', id: squad })
  assert.ok(everyone.slice(0, 5).every((u) => !u.squad && !u.squadName))
  assert.ok(everyone.slice(5).every((u) => u.squad === original && u.squadName === '1. Ordu'))
})
test('manual rendezvous joins only chosen markers, and commands reject foreign and excess members', () => {
  const g = game()
  claimGarrison({ game: g }, owner)
  const brigade = own(g)[0]
  const id = brigade[0].id
  const ids = brigade.map((u) => u.id)
  const enemy = stacks(g, 'greece')[0][0].id
  assert.ok(command(g, owner, { type: 'squad', ids: [id, enemy], name: 'A' }))
  assert.equal(
    command(g, owner, { type: 'squad', ids: [...ids, enemy], name: 'A' }),
    'Komutan kapasitesi dolu',
  )
  const original = brigade[0].squad
  g.countries[owner].money = 0
  act(g, { type: 'squad', ids, name: 'Ankara' })
  assert.ok(brigade.every((u) => u.squad === original && u.squadName === 'Ankara'))
  assert.equal(g.countries[owner].money, 0)
  act(g, { type: 'split', id, percent: 50 })
  act(g, { type: 'split', id, percent: 50 })
  const [a, b, other] = own(g)
  act(g, { type: 'balls', ids: [a[0].id, b[0].id], order: 'move', region: home, merge: true })
  step(g, 4)
  assert.deepEqual(
    own(g).map((row) => row.length),
    [5, 5],
  )
  assert.deepEqual(
    own(g)[1].map((u) => u.id),
    other.map((u) => u.id),
  )
  assert.ok(
    own(g)
      .flat()
      .every((u) => u.squad === brigade[0].squad),
  )
})

test('production fills vacancies, counts embarked members, and creates free squads in groups of ten', () => {
  const g = game()
  const troops = own(g).flat()
  const first = troops[0].squad!
  troops[0].embarked = true
  troops[1].hp = 0
  act(g, { type: 'produce', region: home, kind: 'infantry', qty: 10 })
  act(g, { type: 'produce', region: home, kind: 'infantry', qty: 2 })
  g.countries[owner].money = 0
  for (let i = 0; i < 12; i++) {
    g.elapsed += 8
    stepEconomy(g, 8)
  }
  const fresh = own(g)
    .flat()
    .filter((u) => !troops.includes(u))
  assert.equal(fresh.length, 12)
  assert.equal(fresh[0].squad, first)
  assert.ok(fresh.slice(1, 11).every((u) => u.squad === fresh[1].squad && u.squadName === '2. Ordu'))
  assert.equal(fresh[11].squadName, '3. Ordu')
  assert.equal(new Set(fresh.map((u) => u.squad)).size, 3)
  assert.equal(g.countries[owner].money, g.countries[owner].income * Math.floor(g.elapsed / config.day))
})

test('legacy saves preserve named formations and orders, and a dismissed group stays unassigned', () => {
  const g = game()
  const troops = own(g).flat()
  const ids = troops.map((u) => u.id)
  act(g, { type: 'balls', ids, order: 'guard', border: 'bulgaria' })
  const original = troops[0].squad!
  delete g.squadsReady
  for (const u of g.units) {
    if (u === troops[0]) u.squadName = 'Trakya'
    else {
      delete u.squad
      delete u.squadName
    }
  }
  const orders = troops.map((u) => [u.commander, u.path, u.tx, u.ty])
  assignSquads(g)
  assert.ok(troops.every((u) => u.squad === original && u.squadName === 'Trakya'))
  assert.deepEqual(
    troops.map((u) => [u.commander, u.path, u.tx, u.ty]),
    orders,
  )
  assert.ok(
    stacks(g, 'greece')
      .flat()
      .every((u) => u.squadName === '1. Ordu'),
  )
  act(g, { type: 'disband', id: original })
  const resumed: Game = JSON.parse(JSON.stringify(g))
  assignSquads(resumed)
  act(resumed, { type: 'produce', region: home, kind: 'infantry', qty: 1 })
  step(resumed, 9)
  const all = own(resumed).flat()
  assert.equal(all.filter((u) => u.squad).length, 1)
  assert.ok(all.filter((u) => ids.includes(u.id)).every((u) => !u.squad))
  assert.notEqual(all.find((u) => u.squad)!.squad, original)
})

test('guard to rural rendezvous, split, save and return use the same marker and preserve the real soldiers', () => {
  const g = game()
  claimGarrison({ game: g }, owner)
  const initial = own(g)[0]
  const values = () => initial.map((u) => [u.id, u.kind, u.squad, u.hp])
  const start = values()
  const markers = () => armyMarkers(visionFor(g, owner), owner)
  const move = (target: number) =>
    act(g, { type: 'balls', order: 'move', ids: columnIds(markers()), region: target })
  act(g, { type: 'balls', ids: [initial[0].id], order: 'guard' })
  // Deployment releases each soldier immediately, while the player still
  // sees a single count until the soldiers travel into separate regions.
  assert.equal(own(g).length, 10)
  assert.deepEqual(
    markers().map((row) => row.length),
    [10],
  )
  step(g, 1)
  assert.equal(markers().flat().length, 10)
  move(land)
  step(g, 18)
  assert.deepEqual(
    markers().map((row) => [row[0].region, row.length]),
    [[land, 10]],
  )
  assert.deepEqual(
    [...visualStacks(visionFor(g, owner).units, owner)].map((row) => row.length),
    [10],
  )
  assert.deepEqual(values(), start)
  act(g, { type: 'split', id: initial[0].id, percent: 50 })
  step(g, 2)
  const restored: Game = JSON.parse(JSON.stringify(g))
  assert.deepEqual(
    armyMarkers(restored, owner).map((row) => row.length),
    [5, 5],
  )
  act(g, { type: 'balls', ids: [initial[0].id], order: 'move', region: home })
  step(g, 15)
  assert.deepEqual(
    markers().map((row) => [row[0].region, row.length]),
    [
      [home, 5],
      [land, 5],
    ],
  )
  act(g, { type: 'balls', ids: [initial[0].id], order: 'move', region: land })
  step(g, 15)
  assert.deepEqual(
    markers().map((row) => row.length),
    [10],
  )
  assert.deepEqual(values(), start)
})

test('one visual marker can command ten distinct positions without mutating standing orders or grouping passing troops', () => {
  const g = game()
  const troops = own(g).flat()
  const prior = structuredClone(troops)
  const shown = armyMarkers(g, owner)
  assert.equal(shown.length, 1)
  assert.equal(columnIds(shown).length, 10)
  assert.deepEqual(troops, prior)
  act(g, { type: 'balls', order: 'move', ids: columnIds(shown), region: land })
  // Check the first simulation step, before the fastest soldier crosses.
  step(g, 0.1)
  assert.ok(troops.every((u) => u.region === home && u.tx !== undefined))
  assert.equal(armyMarkers(g, owner).length, 1)
  act(g, { type: 'balls', order: 'stop', ids: columnIds(armyMarkers(g, owner)) })
  assert.deepEqual(
    armyMarkers(g, owner).map((row) => row.length),
    [10],
  )
  act(g, { type: 'split', id: shown[0][0].id, percent: 25 })
  assert.deepEqual(
    armyMarkers(g, owner).map((row) => row.length),
    [2, 8],
  )
  act(g, { type: 'split', id: shown[0][0].id, percent: 50 })
  assert.deepEqual(
    armyMarkers(g, owner).map((row) => row.length),
    [1, 1, 8],
  )
  assert.ok(command(g, owner, { type: 'split', id: shown[0][0].id, percent: 50 }))
})

for (const order of ['guard', 'attack', 'advance'] as const)
  test(
    'commander ' + order + ' automatically detaches one squad from a shared marker without a split command',
    () => {
      const g = game()
      claimGarrison({ game: g }, owner)
      act(g, { type: 'produce', region: home, kind: 'infantry', qty: 2 })
      step(g, 18)
      const [combined] = armyMarkers(g, owner)
      assert.equal(combined.length, 12)
      const squad = combined.filter((u) => u.squad === combined[0].squad)
      const others = combined.filter((u) => u.squad !== combined[0].squad)
      assert.equal(squad.length, 10)
      if (order !== 'guard') g.wars.push([owner, 'bulgaria'])
      act(g, {
        type: 'balls',
        order,
        ids: columnIds([squad]),
        members: squad.map((u) => u.id),
        border: 'bulgaria',
      })
      assert.ok(squad.every((u) => !u.stack && u.commander && u.tx !== undefined))
      assert.deepEqual(
        armyMarkers(g, owner).map((row) => row.length),
        [10, 2],
      )
      step(g, 15)
      assert.ok(new Set(squad.map((u) => u.region)).size > 1)
      assert.ok(others.every((u) => u.region === home && u.tx === undefined))
      const rows = armyMarkers(visionFor(g, owner), owner)
      // Fast columns can come under enemy fire before the others arrive.
      assert.equal(rows.flat().length + g.countries[owner].stats.lost, 12)
      assert.deepEqual(
        rows
          .flat()
          .map((u) => u.id)
          .sort(),
        combined
          .filter((u) => u.hp > 0)
          .map((u) => u.id)
          .sort(),
      )
      for (const row of rows) assert.ok(row.every((u) => u.region === row[0].region))
    },
  )

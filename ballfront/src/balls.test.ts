import test from 'node:test'
import assert from 'node:assert/strict'
import { nation, nations, regions } from './atlas'
import { stacks } from './balls-view'
import type { Game, Command } from './contract'
import { command, createGame, step } from './engine'
import { dist } from './ground-routes'
import { birth } from './economy'
import { visionFor } from './vision'

const owner = 'turkey',
  home = nation[owner].capital
const land = regions[home].neighbors.find((n) => regions[n].home === owner && !regions[n].city)!
const city = regions[home].neighbors.find((n) => regions[n].home === owner && regions[n].city)!
const own = (g: Game) => stacks(g, owner)
const act = (g: Game, c: Command) => assert.equal(command(g, owner, c), null, JSON.stringify(c))
function game() {
  const g = createGame()
  g.players = Object.fromEntries(nations.map((n) => [n.id, n.tr]))
  return g
}
test('ten independently controllable soldiers, individual movement and no merging in the countryside', () => {
  const g = game(),
    start = own(g).flat()
  assert.equal(own(g).length, 10)
  assert.ok(start.every((a) => start.every((b) => a === b || dist(a, b) > 0.5)))
  const points = start.map((u) => ({ x: u.x, y: u.y }))
  step(g, 1)
  act(g, { type: 'balls', order: 'move', ids: [start[0].id], region: land })
  step(g, 0.5)
  assert.ok(dist(start[0], points[0]) > 0 && dist(start[0], points[0]) < 0.55)
  assert.ok(start.slice(1).every((u, i) => dist(u, points[i + 1]) === 0))
  act(g, { type: 'balls', order: 'move', ids: start.map((u) => u.id), region: land })
  step(g, 14)
  assert.equal(own(g).length, 10)
  assert.ok(start.every((u) => u.region === land && !u.stack))
  assert.equal(new Set(start.map((u) => [u.x, u.y].join())).size, 10)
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
  assert.ok(command(g, owner, { type: 'split', id, percent: 50 }))
  assert.deepEqual(g, before)
  act(g, { type: 'produce', region: home, kind: 'infantry', qty: 2 })
  step(g, 20)
  assert.equal(own(g).length, 1)
  assert.equal(own(g)[0].length, 12)
  assert.ok(!plane.stack)
  act(g, { type: 'balls', order: 'guard', ids: [id], border: 'bulgaria' })
  step(g, 30)
  const units = own(g)[0]
  assert.ok(units.every((u) => u.region !== home && dist(u, units[0]) === 0))
})
test('land units embark without a commander ID, then land and capture at hostile coast', () => {
  const g = game()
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
  assert.equal(g.provinces[dest].owner, owner)
})

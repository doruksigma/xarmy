import assert from 'node:assert/strict'
import test from 'node:test'
import { changes } from '../server/delta'
import { nation, regions } from './atlas'
import { archive, restore } from './campaign-storage'
import { createGame, step } from './engine'
import { contains } from './ground-routes'
import { pack, unpack } from './site-protocol'
import { politicalView, visionFor } from './vision'

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

test('the new local and room archive preserves ownership, construction, combat and orders', () => {
  const game = createGame()
  step(game, 0.1)
  const a = regions.find((r) => r.parent !== undefined)!
  const b = regions.find((r) => r.parent === a.parent && r.id !== a.id)!
  const c = game.provinces[a.id]
  c.owner = 'germany'
  c.attacker = 'france'
  c.capture = 0
  c.supplied = false
  c.build.factory = 3
  const session = { game, code: 'TEST', seats: ['germany'] }
  const save = archive(session)
  const restored = restore<typeof session>(copy(save))
  assert.deepEqual(restored, copy(session))
  restored.game.provinces[b.id].build.factory = 1
  assert.equal(restored.game.provinces[a.id].build.factory, 3)
  assert.equal(restored.game.provinces[a.parent!].build.factory, undefined)
  assert.ok(JSON.stringify(save).length < JSON.stringify(session).length / 2)
  if (!Array.isArray(save.game.provinces)) save.game.provinces.atlas++
  assert.throws(() => restore(copy(save)), /uyumsuz/)
})

test('old maps preserve progress without duplicating buildings and recalculate obsolete waypoints', () => {
  const game = createGame()
  const root = nation.turkey.capital
  const city = regions.find((r) => r.city === 'İstanbul')!.id
  const child = regions.find((r) => r.parent === root)!
  const officer = game.commanders.find((c) => c.owner === 'turkey')!
  const row = game.units.filter((u) => u.commander === officer.id)
  officer.order = 'move'
  officer.target = city
  for (const u of [officer, ...row]) {
    u.region = root
    u.x = child.x
    u.y = child.y
    u.tx = regions[city].x
    u.ty = regions[city].y
    // These two cities have no direct crossing in the more detailed map.
    u.path = [city]
  }
  const foreign = regions.find((r) => r.parent !== undefined && r.home === 'germany')!
  game.provinces[foreign.parent!].owner = 'france'
  game.provinces.length = 2807
  const resumed = restore({ game: copy(game) }).game
  assert.equal(resumed.provinces.length, regions.length)
  assert.equal(resumed.provinces[foreign.id].owner, 'france')
  assert.equal(resumed.provinces[root].build.factory, 1)
  assert.deepEqual(resumed.provinces[child.id].build, {})
  const leader = resumed.commanders.find((c) => c.id === officer.id)!
  assert.equal(leader.region, child.id)
  assert.ok(contains(child, leader))
  assert.equal(leader.path.at(-1), city)
  let at = leader.region
  for (const id of leader.path) {
    assert.ok(regions[at].neighbors.includes(id))
    at = id
  }
  game.provinces.pop()
  assert.throws(() => restore({ game }), /uyumsuz/)
})

test('shared broadcasts preserve fog, never omit construction or capture deltas and reject wrong atlases', () => {
  const game = createGame()
  const id = regions.find((r) => r.parent !== undefined && r.home === 'turkey')!.id
  const delta = changes()
  const frame = politicalView(game)
  const friendly = visionFor(game, 'turkey', frame)
  const foreign = visionFor(game, 'ireland', frame)
  assert.equal(friendly.provinces[id].visible, true)
  assert.equal(foreign.provinces[id].visible, false)
  const encoded = copy(pack(friendly))
  assert.deepEqual(unpack(encoded), copy(friendly))
  assert.throws(() => unpack({ ...encoded, atlas: 1 }), /Harita/)
  delta(friendly)
  assert.equal(delta(visionFor(game, 'turkey')).provinces.length, 0)
  const p = game.provinces[id]
  p.build.fort = 1
  assert.equal(delta(visionFor(game, 'turkey')).provinces[0][1].build.fort, 1)
  p.build.fort = 2
  assert.equal(delta(visionFor(game, 'turkey')).provinces[0][1].build.fort, 2)
  p.capture = 12
  p.attacker = 'greece'
  assert.equal(delta(visionFor(game, 'turkey')).provinces[0][1].capture, 12)
  p.owner = 'greece'
  const hidden = unpack(copy(pack(visionFor(game, 'ireland')))).provinces[id]
  assert.equal(hidden.owner, 'greece')
  assert.deepEqual(hidden.build, {})
  assert.equal(hidden.capture, undefined)
})

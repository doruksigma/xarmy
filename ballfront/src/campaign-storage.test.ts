import assert from 'node:assert/strict'
import test from 'node:test'
import { changes } from '../server/delta'
import { nation, regions } from './atlas'
import { archive, restore } from './campaign-storage'
import { createGame, step } from './engine'
import type { Game, Province } from './contract'
import { contains, landPath } from './ground-routes'
import previous from './legacy-atlas.json'
import { readSnapshot } from './local-snapshot'
import { seaSpawn } from './navy'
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

test('the 10,323-node campaign remaps both save formats, standing orders, bases and merged sites', () => {
  const game = createGame()
  game.players.turkey = 'Player'
  const root = nation.turkey.capital
  const offset = 2807
  assert.equal(previous.toNew.length + offset, 10323)
  assert.equal(previous.toOld.length + offset, regions.length)
  const old = previous.toNew.findIndex((id, i) =>
    regions[id].home === 'turkey' &&
    id !== i + offset &&
    previous.toOld[id - offset] === i + offset &&
    seaSpawn(id) !== undefined &&
    !!landPath(game, 'turkey', root, id),
  ) + offset
  assert.ok(old >= offset)
  const now = previous.toNew[old - offset]
  const queue = game.countries.turkey.queue
  queue.push({ kind: 'destroyer', region: old, qty: 2, remaining: 3, duration: 8 })
  game.countries.turkey.squadOrders = { 1: { order: 'move', region: old } }
  game.countries.turkey.reinforcementOrder = { order: 'move', region: old }
  game.offers.push({ id: 90, from: 'greece', to: 'turkey', region: old, treaty: 'demand', expires: 40 })
  const officer = game.commanders.find((c) => c.owner === 'turkey')!
  Object.assign(officer, { target: old, path: [old], order: 'move' })
  const fighter = game.units.find((u) => u.owner === 'turkey' && u.kind === 'fighter')!
  Object.assign(fighter, { target: old, path: [old], mission: 'patrol' })
  const ship = game.units.find((u) => u.owner === 'turkey' && u.kind === 'destroyer')!
  ship.base = old

  // The tail of the former atlas was Yugoslavia. Merging multiple pieces
  // into one may not duplicate an active occupation or stack factory levels.
  const last = 10322
  const merged = previous.toNew.at(-1)!
  const sibling = previous.toNew.indexOf(merged) + offset
  assert.notEqual(sibling, last)
  assert.equal(regions[merged].home, 'yugoslavia')
  game.provinces.length = offset
  for (const id of previous.toNew) game.provinces.push({ owner: regions[id].home, build: {} })
  game.provinces[old].build.port = 4
  game.provinces[last].build.factory = 3
  game.provinces[sibling].build.factory = 4
  Object.assign(game.provinces[last], { attacker: 'italy', capture: 0.42 })
  const edits: [number, Province][] = []
  game.provinces.forEach((p, i) => {
    if (p.attacker || Object.keys(p.build).length) edits.push([i, p])
  })
  const packed = { atlas: 10323, supply: '-'.repeat(10323), edits }
  const room = { code: 'SOLO', training: true }
  const raw = { game, room, country: 'turkey', paused: true }
  const slot = readSnapshot(JSON.stringify(raw), 'SOLO')!
  const resumed = restore<{ game: Game }>(copy({ game: { ...game, provinces: packed } })).game
  assert.deepEqual(slot.game, resumed)
  assert.deepEqual(resumed.provinces.map((p) => p.owner), regions.map((r) => r.home))
  assert.equal(resumed.provinces[merged].build.factory, 4)
  assert.equal(resumed.provinces[merged].capture, 0.42)
  assert.equal(resumed.provinces.filter((p) => p.attacker).length, 1)
  assert.equal(resumed.provinces[now].build.port, 4)
  assert.deepEqual(resumed.countries.turkey.queue, [{ ...queue[0], region: now }])
  assert.equal(resumed.countries.turkey.squadOrders?.[1].region, now)
  assert.equal(resumed.countries.turkey.reinforcementOrder?.region, now)
  assert.equal(resumed.offers[0].region, now)
  assert.equal(resumed.units.find((u) => u.id === ship.id)?.base, now)
  assert.deepEqual(resumed.units.find((u) => u.id === fighter.id)?.path, [now])
  const leader = resumed.commanders.find((c) => c.id === officer.id)!
  assert.equal(leader.target, now)
  assert.equal(leader.path.at(-1), now)
  assert.deepEqual(restore(copy(archive({ game: resumed }))).game, copy(resumed))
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

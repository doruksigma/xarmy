import assert from 'node:assert/strict'
import test from 'node:test'
import { nation, regions } from './atlas'
import { createGame } from './engine'
import { detectPockets, formatHeadcount, pocketSubtitle } from './encirclement'
import { changes } from '../server/delta'
import { sendView } from '../server/site-frames'
import { merge } from './protocol'
import { mergeSite, unpack, type Reply } from './site-protocol'
import { visionFor } from './vision'

test('detectPockets groups cut-off visible enemy divisions and ignores supplied or peaceful troops', () => {
  const g = createGame()
  const player = 'turkey'
  const enemy = 'bulgaria'
  g.wars.push([player, enemy])

  const sofia = nation[enemy].capital
  const neighbor = regions[sofia].neighbors.find((n) => regions[n].home === enemy)!
  const enemyUnits = g.units.filter((u) => u.owner === enemy && u.kind === 'infantry').slice(0, 3)
  assert.ok(enemyUnits.length >= 3)

  // Cut off 3 enemy infantry divisions across two adjacent provinces.
  g.provinces[sofia].supplied = false
  g.provinces[neighbor].supplied = false
  for (const [i, u] of enemyUnits.entries()) {
    const r = i === 0 ? sofia : neighbor
    u.region = r
    u.x = regions[r].x
    u.y = regions[r].y
    u.supplied = false
  }

  const pockets = detectPockets(g, player)
  assert.equal(pockets.length, 1)
  assert.equal(pockets[0].enemy, enemy)
  assert.equal(pockets[0].divisions, 3)
  assert.equal(pockets[0].manpower, 45000)
  assert.ok(pockets[0].armyName)
  assert.match(pocketSubtitle(pockets[0], 'tr'), /3 TÜMENİ KUŞATTI/)
  assert.equal(formatHeadcount(45000, 'en'), '45,000')

  // Hidden fogged provinces should never leak encirclement intelligence.
  g.provinces[sofia].visible = false
  g.provinces[neighbor].visible = false
  assert.equal(detectPockets(g, player).length, 0)
})

test('visible encirclements survive Worker, Socket and Next deltas without sending enemy supply', () => {
  const g = createGame()
  const owner = 'turkey'
  const foe = 'bulgaria'
  const interior = regions.find(
    (r) => r.home === owner && !r.city && r.neighbors.length > 2 && r.neighbors.every((i) => regions[i].home === owner),
  )!
  const troop = g.units.find((u) => u.owner === foe && u.kind === 'infantry')!
  troop.region = interior.id
  troop.x = interior.x
  troop.y = interior.y
  troop.supplied = false
  const enclave = g.provinces[interior.id]
  enclave.owner = foe
  enclave.supplied = false
  const filtered = () => visionFor(g, owner)
  const first = filtered()
  const delta = changes()
  delta(first)
  const start: Reply = {}
  sendView(start, first, 'pocket', 'new')
  const roundtrip = (v: Reply) => JSON.parse(JSON.stringify(v))
  let next = unpack(roundtrip(start).game)
  let socket = first
  let revision = start.revision
  function check(expected: number) {
    const view = filtered()
    const wire: Reply = {}
    sendView(wire, view, 'pocket', revision)
    assert.ok(wire.patch)
    revision = wire.revision
    next = mergeSite(next, roundtrip(wire).patch)
    socket = merge(socket, JSON.parse(JSON.stringify(delta(view))))
    for (const snapshot of [view, socket, next]) {
      assert.equal(snapshot.provinces[interior.id].supplied, undefined)
      assert.ok(snapshot.units.filter((u) => u.owner === foe).every((u) => u.supplied === undefined))
      const pockets = detectPockets(snapshot, owner)
      assert.equal(pockets.length, expected)
      if (expected) assert.deepEqual(pockets[0].unitIds, [troop.id])
    }
  }
  check(0)
  g.wars.push([owner, foe])
  check(1)
  enclave.build.port = 1
  check(0)
  delete enclave.build.port
  check(1)
  troop.region = nation[foe].capital
  check(0)
  assert.ok(!next.units.some((u) => u.id === troop.id))
})

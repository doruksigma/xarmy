import assert from 'node:assert/strict'
import test from 'node:test'
import { nation, regions } from './atlas'
import { landBall, stacks } from './balls-view'
import { config, stats } from './balance'
import { conquer } from './diplomacy'
import { command, createGame, step } from './engine'
import { claimGarrison } from './garrison'
import { landAt, landPath } from './ground-routes'
import { readSnapshot, serialize, type Snapshot } from './local-snapshot'
import { connectedThrace, defenseDuration, recoveryDuration, setupThrace } from './thrace'

const player = 'turkey',
  rival = 'bulgaria'
function start() {
  const g = createGame('easy')
  g.players[player] = 'Ada'
  claimGarrison({ game: g }, player)
  setupThrace(g)
  return g
}
function war() {
  const g = start()
  g.elapsed = 59.9
  step(g, 0.1)
  assert.equal(g.thrace!.warAt, 60)
  return g
}

test('real city positions, no duplicate army, launch over land under ordinary war rules', () => {
  const g = start()
  const m = g.thrace!
  const own = g.units.filter((u) => u.owner === player && landBall(u))
  assert.deepEqual(
    [m.edirne, m.istanbul, m.burgaz].map((i) => regions[i].city),
    ['Edirne', 'İstanbul', 'Burgaz'],
  )
  assert.equal(own.length, 10)
  assert.ok(own.every((u) => u.region === m.istanbul && u.region !== nation[player].capital))
  assert.ok(connectedThrace(g))
  assert.ok(
    regions[m.edirne].neighbors.some(
      (n) => g.provinces[n].owner === rival && landPath(g, rival, m.burgaz, n)?.every(landAt),
    ),
  )
  assert.deepEqual(g.justifications, [{ from: rival, to: player, ready: 60 }])
  assert.ok(command(g, player, { type: 'diplomacy', action: 'justify', target: 'greece' }))
  const c = g.countries[rival]
  const { money, people } = c
  step(g, 0.1)
  // Bulgaria starts above its nine-slot quota. Keep the opening roster and funds.
  assert.equal(c.stats.produced, 0)
  assert.equal(c.money, money)
  assert.equal(c.people, people)
  step(g, 59.8)
  assert.equal(m.warAt, undefined)
  assert.deepEqual(g.wars, [])
  step(g, 0.1)
  assert.equal(m.warAt, 60)
  assert.deepEqual(g.wars, [[rival, player]])
  assert.ok(command(g, player, { type: 'diplomacy', action: 'peace', target: rival }))
  assert.ok(command(g, player, { type: 'diplomacy', action: 'surrender', target: rival }))
  const attackers = g.units.filter((u) => u.owner === rival && landBall(u) && u.path.length)
  assert.ok(attackers.length && attackers.every((u) => u.path.every(landAt)))
  step(g, 8)
  assert.ok(attackers.some((u) => u.region !== m.burgaz && regions[u.region].home === player))
})

test('Bulgarian troops are replaced up to the live land cap after casualties', () => {
  const g = start()
  const c = g.countries[rival]
  const lost = g.units.filter((u) => u.owner === rival && landBall(u)).slice(-6)
  g.units = g.units.filter((u) => !lost.includes(u))
  const before = c.money
  step(g, 0.1)
  assert.equal(c.stats.produced, 2)
  assert.equal(c.money, before - 2 * stats.infantry.cost)
  assert.equal(g.units.filter((u) => u.owner === rival).length, 9)
})

test('Thrace recomputes its production allowance when either side captures territory', () => {
  const g = war()
  const c = g.countries[rival]
  const gains = regions.filter((r) => !r.city && r.home === player).slice(0, 87)
  for (const r of gains) conquer(g, r.id, rival)
  step(g, 0.1)
  assert.equal(c.stats.produced, 1) // 193 + 87 = 280 provinces
  for (const r of gains) conquer(g, r.id, player)
  const lost = g.units.filter((u) => u.owner === rival && landBall(u)).slice(-6)
  g.units = g.units.filter((u) => !lost.includes(u))
  step(g, 0.1)
  assert.equal(c.stats.produced, 2)
  assert.equal(g.units.filter((u) => u.owner === rival).length, 9)
})

test('no orders loses, reinforcing the Bulgarian frontier holds for five minutes', () => {
  for (const defend of [false, true]) {
    const g = start()
    if (defend)
      assert.equal(
        command(g, player, {
          type: 'balls',
          ids: [stacks(g, player)[0][0].id],
          order: 'guard',
          border: rival,
        }),
        null,
      )
    for (let i = 0; i < 3600 && !g.winners; i++) {
      if (defend && i % (10 * config.day) === 0)
        assert.equal(
          command(g, player, {
            type: 'produce',
            region: g.thrace!.istanbul,
            kind: 'infantry',
            qty: i ? 2 : 10,
          }),
          null,
        )
      step(g, 0.1)
    }
    const alive = g.units.filter((u) => u.owner === rival).length
    const limit = Math.floor(g.provinces.filter((p) => p.owner === rival).length / 20)
    assert.ok(alive <= Math.max(13, limit))
    assert.equal(g.countries.greece.stats.produced, 0)
    assert.deepEqual(g.wars, [[rival, player]])
    if (defend) {
      assert.ok(g.countries[rival].stats.lost > 0)
      assert.ok(g.countries[rival].stats.produced > 0)
      assert.deepEqual(g.winners, [player])
      assert.ok(Math.abs(g.elapsed - 60 - defenseDuration) < 1e-6)
    } else {
      assert.deepEqual(g.winners, [rival])
      assert.ok(g.countries[rival].stats.captured > 0)
      assert.equal(g.thrace?.loss, 'cut')
      assert.ok(Math.abs(g.elapsed - g.thrace!.cutAt! - recoveryDuration) < 1e-6)
    }
  }
})

test('only a controlled land corridor counts, recover in time or lose after 45 seconds including after reload', () => {
  const g = war()
  const m = g.thrace!
  const exits = regions[m.edirne].neighbors.filter((i) => g.provinces[i].owner === player)
  for (const i of exits) g.provinces[i].owner = rival
  g.provinces[m.edirne].build.port = 1
  assert.ok(g.provinces[m.istanbul].build.port)
  assert.equal(connectedThrace(g), false)
  step(g, 0.1)
  assert.equal(m.cuts, 1)
  const saved: Snapshot = {
    country: player,
    game: g,
    paused: true,
    room: {
      code: 'THRACE',
      name: 'Thrace',
      private: true,
      training: true,
      difficulty: 'easy',
      elapsed: g.elapsed,
      free: [],
      count: 1,
      locked: false,
    },
  }
  const raw = serialize(saved)
  assert.equal(readSnapshot(raw, 'SOLO'), undefined)
  const copy = readSnapshot(raw, 'THRACE')!
  assert.equal(copy.paused, true)
  assert.deepEqual(copy.game.thrace, m)
  assert.equal(copy.game.elapsed, g.elapsed)
  for (const i of exits) g.provinces[i].owner = player
  g.elapsed = m.cutAt! + recoveryDuration - 0.1
  step(g, 0.1)
  assert.equal(m.cutAt, undefined)
  assert.equal(m.cuts, 1)
  assert.equal(g.winners, undefined)
  const lost = copy.game
  lost.elapsed = m.warAt! + 0.1 + recoveryDuration - 0.2
  step(lost, 0.1)
  assert.equal(lost.winners, undefined)
  step(lost, 0.1)
  assert.equal(lost.thrace?.loss, 'cut')
  assert.deepEqual(lost.winners, [rival])
})

test('İstanbul falls immediately and a final-tick Edirne capture overrides the deadline', () => {
  const g = war()
  g.provinces[g.thrace!.istanbul].owner = rival
  step(g, 0.1)
  assert.equal(g.thrace!.loss, 'istanbul')
  assert.deepEqual(g.winners, [rival])

  const last = war()
  const m = last.thrace!
  last.elapsed = m.warAt! + defenseDuration - 0.1
  const attack = last.commanders.find((c) => c.owner === rival && c.order === 'attack')!
  const invader = last.units.find((u) => u.commander === attack.id)!
  Object.assign(invader, {
    region: m.edirne,
    x: regions[m.edirne].x,
    y: regions[m.edirne].y,
    path: [],
    tx: undefined,
    ty: undefined,
  })
  Object.assign(last.provinces[m.edirne], { capture: 99.99, attacker: rival })
  step(last, 0.1)
  assert.equal(last.provinces[m.edirne].owner, rival)
  assert.equal(m.loss, 'deadline')
  assert.deepEqual(last.winners, [rival])
})

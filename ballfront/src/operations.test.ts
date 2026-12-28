import assert from 'node:assert/strict'
import test from 'node:test'
import { regions } from './atlas'
import { config } from './balance'
import { landBall, columnIds } from './balls-view'
import { command, createGame, step } from './engine'
import { claimGarrison } from './garrison'
import { affordableBatch } from './recruit'
import { operations } from './operation-list'
import { resolveOperation, setupOperation, validOperation } from './operations'
import { readSnapshot, serialize, type Snapshot } from './local-snapshot'

type Mission = (typeof operations)[number]

function start(op: Mission) {
  const g = createGame('easy')
  g.players[op.country] = 'Ada'
  claimGarrison({ game: g }, op.country)
  setupOperation(g, op.code)
  return g
}

for (const op of operations) {
  test(op.code + ' · deploy to the real frontier, withstand the reserves and win, or lose if idle', () => {
    const { country, enemy } = op
    const g = start(op)
    const m = g.operation!
    assert.ok(validOperation(g))
    assert.deepEqual(
      [m.base, m.target, m.reserve].map((id) => regions[id].city),
      [op.base, op.target, op.reserve],
    )
    const own = g.units.filter((u) => u.owner === country && landBall(u))
    const initial = g.units.filter((u) => u.owner === enemy).length
    assert.equal(own.length, 10)
    assert.ok(own.every((u) => u.region === m.base))
    assert.equal(g.units.filter((u) => u.owner === enemy && landBall(u)).length, 10)
    // Use the same identifiers as the shield and sword on the squad card.
    assert.ok(own[0].squad)
    const deploy = (order: 'guard' | 'attack') =>
      command(g, country, {
        type: 'balls',
        ids: columnIds([own]),
        members: own.map((u) => u.id),
        squad: own[0].squad,
        order,
        border: enemy,
      })
    assert.equal(deploy('guard'), null)
    for (let i = 1; i < op.prep * 10; i++) step(g, 0.1)
    assert.deepEqual(g.wars, [])
    step(g, 0.1)
    assert.ok(validOperation(g))
    assert.deepEqual(g.wars, [[enemy, country]])
    assert.ok(command(g, country, { type: 'diplomacy', action: 'peace', target: enemy }))
    if (op.kind === 'take') assert.equal(deploy('attack'), null)
    const prepared = g.countries[enemy].stats.produced
    const room = Math.floor(g.provinces.filter((p) => p.owner === enemy).length / 20) - initial
    assert.ok(prepared > 0 && prepared <= room)
    if (prepared < room) assert.equal(affordableBatch(g.countries[enemy], 'infantry'), 0)
    for (let i = 0; i < op.duration * 10 + 1 && !g.winners; i++) {
      if (i % (config.day * 10) === 0) {
        let qty = affordableBatch(g.countries[country], 'infantry')
        while (qty) {
          assert.equal(command(g, country, { type: 'produce', region: m.base, kind: 'infantry', qty }), null)
          qty = affordableBatch(g.countries[country], 'infantry')
        }
      }
      step(g, 0.1)
    }
    assert.ok(g.countries[enemy].stats.produced > prepared)
    assert.equal(g.countries.switzerland.stats.produced, 0)
    assert.deepEqual(g.winners, [country])
    assert.ok(m.reservesSent)
    assert.equal(g.provinces[m.target].owner, country)
    assert.ok(Math.abs(m.held - op.hold) < 1e-6)
    assert.ok(g.countries[enemy].stats.lost > 0)
    assert.ok(validOperation(g))

    const idle = start(op)
    step(idle, idle.operation!.until + 0.1)
    assert.deepEqual(idle.winners, [enemy])
    assert.equal(idle.operation?.loss, op.kind === 'take' ? 'deadline' : 'target')
    assert.deepEqual(idle.wars, [[enemy, country]])
  })
}

test('a single opening order no longer holds Kars against sustained, paid waves', () => {
  const op = operations[0]
  const g = start(op)
  const { country, enemy } = op
  const own = g.units.filter((u) => u.owner === country && landBall(u))
  assert.equal(
    command(g, country, { type: 'balls', ids: columnIds([own]), order: 'guard', border: enemy }),
    null,
  )
  step(g, op.prep)
  const firstNewId = g.nextId
  step(g, config.day)
  const replacements = g.units.filter((u) => u.owner === enemy && u.id >= firstNewId && landBall(u))
  assert.ok(replacements.length)
  assert.ok(replacements.every((u) => u.commander && u.path.includes(g.operation!.target)))
  step(g, op.duration)
  assert.deepEqual(g.winners, [enemy])
  assert.equal(g.operation?.loss, 'target')
})

test('paused operation persists only in its own slot, corrupt targets and altered deadlines fail validation', () => {
  const op = operations[0]
  const g = start(op)
  step(g, op.prep + 1)
  const saved: Snapshot = {
    country: op.country,
    game: g,
    paused: true,
    room: {
      code: op.code,
      name: op.tr,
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
  assert.equal(readSnapshot(raw, 'THRACE'), undefined)
  const copy = readSnapshot(raw, op.code)!
  assert.equal(copy.paused, true)
  assert.deepEqual(copy.game.operation, g.operation)
  assert.equal(copy.game.elapsed, g.elapsed)
  const m = copy.game.operation!
  m.target = m.base
  assert.equal(validOperation(copy.game), false)
  m.target = g.operation!.target
  m.until += 1
  assert.equal(validOperation(copy.game), false)
})

test('recapture resets uninterrupted control and loss of the base overrides last-tick success', () => {
  const op = operations[1]
  const g = start(op)
  const m = g.operation!
  g.elapsed = m.until - 3
  g.provinces[m.target].owner = m.country
  resolveOperation(g, 0.1)
  assert.equal(m.held, 0.1)
  g.provinces[m.target].owner = m.enemy
  resolveOperation(g, 0.1)
  assert.equal(m.held, 0)
  m.held = op.hold - 0.1
  g.elapsed = m.until
  g.provinces[m.target].owner = m.country
  g.provinces[m.base].owner = m.enemy
  resolveOperation(g, 0.1)
  assert.equal(m.loss, 'base')
  assert.deepEqual(g.winners, [m.enemy])
})

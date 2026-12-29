import assert from 'node:assert/strict'
import test from 'node:test'
import { nation, regions } from './atlas'
import { command, createGame } from './engine'
import { claimGarrison } from './garrison'
import { finished, readSnapshot, serialize, type Snapshot } from './local-snapshot'

function session(): Snapshot {
  const game = createGame('hard', undefined, 'legacy')
  game.players.turkey = 'Player'
  const s: Snapshot = {
    game,
    country: 'turkey',
    paused: true,
    room: {
      code: 'SOLO',
      name: 'Ballfront',
      difficulty: 'hard',
      count: 1,
      free: [],
      elapsed: 0,
      private: true,
      training: true,
      locked: false,
    },
  }
  claimGarrison(s, s.country)
  return s
}

test('local slots use room.code, preserve production and orders, and reject online rooms', () => {
  const s = session()
  const { game, country } = s
  const unit = game.units.find((u) => u.owner === country && u.stack)!
  assert.equal(
    command(game, country, { type: 'balls', ids: [unit.id], order: 'guard', border: 'bulgaria' }),
    null,
  )
  assert.equal(
    command(game, country, {
      type: 'produce',
      region: nation.turkey.capital,
      kind: 'infantry',
      qty: 1,
    }),
    null,
  )
  const raw = serialize(s)
  assert.deepEqual(readSnapshot(raw, 'SOLO'), JSON.parse(JSON.stringify(s)))
  assert.equal(readSnapshot(raw, 'TRAIN'), undefined)
  s.room.code = 'TRAIN'
  assert.equal(readSnapshot(serialize(s), 'TRAIN')?.country, country)
  s.room.code = 'A123BE'
  assert.equal(readSnapshot(serialize(s)), undefined)
})

test('validation upgrades known local atlas records and rejects malformed ones', () => {
  const s = session()
  s.game.provinces.length = 2807
  assert.equal(readSnapshot(JSON.stringify(s))?.game.provinces.length, regions.length)
  s.game.provinces.pop()
  assert.equal(readSnapshot(JSON.stringify(s)), undefined)
  const corrupt = session()
  corrupt.game.units[0].path = [-1]
  assert.equal(readSnapshot(serialize(corrupt)), undefined)
  assert.equal(readSnapshot('{'), undefined)
})

test('completed and eliminated campaigns cannot displace a pending settlement', () => {
  const s = session()
  assert.equal(finished(s), false)
  s.game.countries.turkey.fallen = true
  assert.equal(finished(s), true)
  s.game.settlements.push({ winner: 'bulgaria', loser: 'turkey' })
  assert.equal(finished(s), false)
  s.game.winners = ['bulgaria']
  assert.equal(finished(s), true)
})

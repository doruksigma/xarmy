import test from 'node:test'
import assert from 'node:assert/strict'
import { repository } from './db'
import { createGame } from '../src/engine'

test('a finished campaign is counted exactly once in PostgreSQL, including after a rename', async () => {
  // The test must never write to a production database.
  const db = await repository('memory://')
  try {
    const game = createGame()
    await db.user('p1', 'Ada')
    await db.user('p2', 'Ali')
    game.winners = ['turkey']
    game.countries.turkey.stats.captured = 12
    const seats = new Map([
      ['turkey', { user: 'p1' }],
      ['france', { user: 'p2' }],
    ])
    await db.finish(game, 'game1', seats)
    await db.finish(game, 'game1', seats)
    await db.user('p1', 'Ada II')
    await db.report('p1', 'p2', 'Test', 'game1')
    assert.deepEqual(await db.rank(), [
      { name: 'Ada II', games: 1, wins: 1, regions: 12 },
      { name: 'Ali', games: 1, wins: 0, regions: 0 },
    ])
  } finally {
    await db.close()
  }
})

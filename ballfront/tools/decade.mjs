// Run with: node tools/world-runtime.mjs && node --import tsx tools/decade.mjs
// Full engine ticks, including AI, combat, supply and diplomacy. No date jumps.
import assert from 'node:assert/strict'
import { daysPerSecond } from '../src/calendar.ts'

for (const [name, base] of [['Europe', '../src/'], ['World', '../.world-runtime/src/']]) {
  const { createGame, step } = await import(base + 'engine.ts')
  const { schedule } = await import(base + 'schedule.ts')
  const g = createGame()
  const h = g.chronicle
  h.seed = 314159
  const seconds = (Date.UTC(1946, 0, 1) - Date.UTC(1936, 0, 1)) / 86400000 / daysPerSecond
  for (let i = 0; i < 10 && !g.winners; i++) step(g, seconds / 10)
  assert.ok(!g.winners, name + ' test fixture ended before 1946')
  assert.equal(h.cursor, schedule.length)
  assert.deepEqual([...h.pending, ...h.waiting], [])
  assert.deepEqual(Object.keys(h.outcomes).sort(), schedule.map((e) => e.id).sort())
  const counts = { accepted: 0, declined: 0, skipped: 0 }
  for (const event of schedule) {
    const result = h.outcomes[event.id]
    assert.ok(result.at + 1e-6 >= event.at, event.id + ' processed too early')
    counts[result.result]++
  }
  console.log(name, counts, { elapsed: g.elapsed, governments: Object.keys(g.countries).length })
}

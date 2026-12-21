import test from 'node:test'
import assert from 'node:assert/strict'
import { frameBudget } from './frame-budget'

test('adapts 3D resolution to a 120 Hz display without reducing 60 Hz screens at native rate', () => {
  const update = frameBudget()
  let scale = 1
  function sample(hz: number, seconds: number) {
    for (let i = 0; i < seconds * hz; i++) scale = update(1 / hz, scale)
  }
  sample(60, 4)
  assert.equal(scale, 1)
  sample(120, 3)
  assert.equal(scale, 1)
  sample(80, 6)
  assert.equal(scale, 0.75)
  sample(120, 1)
  assert.equal(scale, 0.75)
  sample(120, 12)
  assert.equal(scale, 1)
  assert.equal(update(38, scale), 1)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { action } from '../server/schema'
import { changes } from '../server/delta'
import { nation } from './atlas'
import { stacks } from './balls-view'
import type { Command } from './contract'
import { command, createGame, step } from './engine'
import { claimGarrison } from './garrison'
import { readSnapshot, serialize, type Snapshot } from './local-snapshot'
import { merge } from './protocol'
import { restoreTutorial, tutorialNeighbors } from './tutorial'
import { visionFor } from './vision'

const owner = 'turkey',
  rival = 'bulgaria',
  city = nation[owner].capital
const justify = { type: 'diplomacy', action: 'justify', target: rival } as const
const war = { ...justify, action: 'war' } as const
function start() {
  const game = createGame('easy', undefined, 'legacy')
  game.players[owner] = 'Ada'
  const s: Snapshot = {
    game,
    country: owner,
    room: {
      training: true,
      code: 'TRAIN',
      name: 'Academy',
      elapsed: 0,
      difficulty: 'easy',
      locked: false,
      count: 1,
      free: [],
      private: true,
    },
    paused: false,
  }
  claimGarrison(s, owner)
  return s
}

test('seven academy actions require deliberate selection, real orders and an accepted infantry job', () => {
  const s = start()
  const g = s.game
  const ids = stacks(g, owner)
    .flat()
    .map((u) => u.id)
  const select = { type: 'tutorial', action: 'select', ids } as const
  const all = { ...select, action: 'all' } as const
  assert.ok(command(g, owner, select), 'an ordinary game is not training')
  restoreTutorial(g, owner)
  const lesson = () => g.tutorial!.step
  const run = (cmd: Command) => {
    assert.ok(action.safeParse(cmd).success)
    assert.equal(command(g, owner, cmd), null)
  }
  assert.equal(stacks(g, owner).length, 1)
  assert.ok(command(g, owner, all))
  assert.ok(command(g, owner, { ...select, ids: [g.units.find((u) => u.owner === rival)!.id] }))
  assert.ok(
    command(g, owner, {
      ...select,
      ids: [g.units.find((u) => u.owner === owner && u.kind === 'fighter')!.id],
    }),
  )
  step(g, 0.2)
  assert.equal(lesson(), 0)
  run(select)
  assert.ok(command(g, owner, { ...all, ids: ids.slice(0, 2) }))
  assert.ok(command(g, owner, select))
  assert.equal(lesson(), 1)
  run(all)
  const guard = { type: 'balls', order: 'guard', ids, border: rival } as const
  assert.ok(command(g, owner, { ...guard, border: 'norway' }))
  assert.equal(lesson(), 2)
  run(guard)
  const produce = { type: 'produce', kind: 'infantry', region: city, qty: 1 } as const
  assert.ok(command(g, owner, { ...produce, region: nation[rival].capital }))
  run({ ...produce, kind: 'tank' })
  assert.ok(command(g, owner, justify))
  assert.equal(lesson(), 3)
  run(produce)
  assert.equal(lesson(), 4)
  assert.ok(command(g, owner, { ...justify, target: 'norway' }))
  const delta = changes()
  const v = structuredClone(visionFor(g, owner))
  delta(v)
  run(justify)
  const updated = merge(v, structuredClone(delta(visionFor(g, owner))))
  assert.deepEqual(updated.tutorial, { step: 5, target: rival })
  assert.ok(command(g, owner, war))
  const saved = readSnapshot(serialize({ ...s, paused: true }), 'TRAIN')!
  restoreTutorial(saved.game, owner)
  assert.deepEqual(saved.game.tutorial, updated.tutorial)
  assert.equal(saved.paused, true)
  const next = saved.game
  next.elapsed = next.justifications.find((j) => j.from === owner)!.ready
  next.justifications.push({ from: owner, to: 'greece', ready: next.elapsed })
  assert.equal(command(next, owner, { ...war, target: 'greece' }), null)
  assert.equal(next.tutorial?.step, 5)
  assert.equal(command(next, owner, war), null)
  next.countries[owner].stats.captured = 7
  step(next, 0.1)
  const attack = { ...guard, order: 'attack' } as const
  assert.equal(command(next, owner, { ...attack, border: 'greece' }), null)
  assert.equal(next.tutorial?.step, 6)
  assert.equal(command(next, owner, attack), null)
  assert.equal(next.tutorial?.step, 7)
})

test('an unrelated war never counts and invalid or lost borders require a new neighbor', () => {
  for (const reason of ['counterattack', 'collapse', 'border', 'pact']) {
    const { game: g } = start()
    g.tutorial = { step: 4 }
    assert.equal(command(g, owner, justify), null)
    g.justifications.push({ from: 'france', to: 'greece', ready: 0 })
    assert.equal(command(g, 'france', { ...war, target: 'greece' }), null)
    assert.deepEqual(g.tutorial, { step: 5, target: rival })
    if (reason === 'counterattack') {
      g.justifications.push({ from: rival, to: owner, ready: 0 })
      assert.equal(command(g, rival, { ...war, target: owner }), null)
    } else if (reason === 'collapse') g.countries[rival].fallen = true
    else if (reason === 'border')
      for (const p of g.provinces) {
        if (p.owner === rival) p.owner = 'greece'
      }
    else g.pacts.push([owner, rival])
    step(g, 0.1)
    assert.deepEqual(g.tutorial, { step: 4 })
    assert.ok(!tutorialNeighbors(g, owner).includes(rival))
    assert.equal(command(g, owner, { ...justify, target: 'greece' }), null)
    assert.equal(g.tutorial?.target, 'greece')
  }
})

test('a legacy TRAIN room keeps its board and has an explicit fresh lesson', () => {
  const s = start()
  s.game.elapsed = 187
  s.game.justifications.push({ from: owner, to: rival, ready: 644 })
  const saved = readSnapshot(serialize(s), 'TRAIN')!
  restoreTutorial(saved.game, owner)
  assert.equal(saved.game.elapsed, 187)
  assert.deepEqual(saved.game.tutorial, { step: 0 })
  assert.ok(tutorialNeighbors(saved.game, owner).includes(rival))
  saved.room.code = 'SOLO'
  assert.equal(readSnapshot(serialize(saved)), undefined)
})

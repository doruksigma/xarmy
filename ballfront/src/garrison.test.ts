import test from 'node:test'
import assert from 'node:assert/strict'
import { nation, nations, regions } from './atlas'
import { stacks } from './balls-view'
import { command, createGame, step } from './engine'
import { claimGarrison, releaseForAI } from './garrison'

test('each newly controlled capital opens with one stack of ten actual soldiers', () => {
  const room = { game: createGame() }
  const g = room.game
  for (const { id, capital } of nations) {
    const before = stacks(g, id).flat()
    const values = () =>
      before.map(({ id, hp, kind, morale, cooldown }) => ({ id, hp, kind, morale, cooldown }))
    before[0].hp -= 1
    const initial = values()
    claimGarrison(room, id)
    const groups = stacks(g, id)
    assert.deepEqual(
      groups.map((s) => s.length),
      [10],
      id,
    )
    assert.deepEqual(values(), initial)
    assert.ok(
      groups[0].every(
        (u) => u.region === capital && u.x === regions[capital].x && u.y === regions[capital].y,
      ),
    )
    assert.equal(g.units.filter((u) => u.owner === id && u.stack).length, 10)
  }
})
test('a 50% capital split persists on a quiet city, a saved match and repeat seat claim', () => {
  const room = { game: createGame() }
  const g = room.game
  g.players.turkey = 'Player'
  claimGarrison(room, 'turkey')
  const id = stacks(g, 'turkey')[0][0].id
  assert.equal(command(g, 'turkey', { type: 'split', id, percent: 50 }), null)
  step(g, 16)
  const resumed = JSON.parse(JSON.stringify(room))
  claimGarrison(resumed, 'turkey')
  assert.deepEqual(
    stacks(resumed.game, 'turkey').map((s) => s.length),
    [5, 5],
  )
})
test('a player taking control from AI only groups idle soldiers in friendly cities', () => {
  const room = { game: createGame() }
  const g = room.game
  const all = stacks(g, 'turkey').flat()
  const route = regions[nation.turkey.capital].neighbors.find((i) => regions[i].home === 'turkey')!
  all[0].path = [route]
  all[1].embarked = true
  all[2].region = nation.france.capital
  all[3].tx = all[3].x + 0.1
  const before = structuredClone(all.slice(0, 4))
  claimGarrison(room, 'turkey')
  assert.deepEqual(all.slice(0, 4), before)
  assert.equal(all.filter((u) => u.stack).length, 6)
  const group = all.slice(4)
  for (const u of group) {
    u.commander = 7
    u.path = all[0].path
  }
  releaseForAI(group)
  assert.ok(group.every((u) => !u.stack))
  group[0].path.pop()
  assert.deepEqual(group[1].path, [route])
})

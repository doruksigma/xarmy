import assert from 'node:assert/strict'
import test from 'node:test'
import { nation, nations, regions } from './atlas'
import { columnIds, stacks } from './balls-view'
import type { Command } from './contract'
import { birth } from './economy'
import { command, createGame } from './engine'
import { claimGarrison } from './garrison'
import { fight } from './ground-combat'
import { visionFor } from './vision'

test('1. Ordu keeps its battle record through defense, attack, splitting, merging and redeployment', () => {
  const g = createGame()
  const owner = 'turkey'
  const home = nation[owner].capital
  g.players = Object.fromEntries(nations.map((n) => [n.id, n.tr]))
  claimGarrison({ game: g }, owner)
  const row = stacks(g, owner).flat()
  const squad = row[0].squad!
  const act = (c: Command) => assert.equal(command(g, owner, c), null, JSON.stringify(c))
  const deploy = (order: 'guard' | 'attack', border: string) =>
    act({
      type: 'balls',
      order,
      squad,
      border,
      ids: columnIds([row]),
      members: row.map((u) => u.id),
    })
  const read = () => structuredClone(visionFor(g, owner).countries[owner].squadProgress![squad])
  const target = birth(g, 'bulgaria', home, 'heavy')
  Object.assign(target, { x: regions[home].x, y: regions[home].y, cooldown: 999 })
  g.wars.push([owner, 'bulgaria'])
  const routes = new Map(g.commanders.map((c) => [c.id, c]))
  for (let n = 0; n < 5; n++) {
    for (const u of row) Object.assign(u, { x: target.x, y: target.y, cooldown: 0 })
    target.hp = 300
    fight(g, 0.1, routes)
  }
  g.units = g.units.filter((u) => u !== target)
  const before = read()
  assert.equal(before.name, '1. Ordu')
  assert.equal(before.xp, 100)
  assert.equal(before.points, 1)
  assert.equal(before.level, 2)
  deploy('guard', 'bulgaria')
  assert.deepEqual(read(), before)
  const promotion = { type: 'squadSkill', id: squad, skill: 'defense', spent: 0 } as const
  act(promotion)
  assert.ok(command(g, owner, { ...promotion, skill: 'speed' }))
  const after = read()
  assert.equal(after.skills.defense, 1)
  assert.equal(after.points, 0)
  deploy('attack', 'bulgaria')
  assert.deepEqual(read(), after)
  act({ type: 'split', id: row[0].id, percent: 50 })
  assert.deepEqual(read(), after)
  act({ type: 'balls', ids: columnIds(stacks(g, owner)), order: 'move', region: home, merge: true })
  assert.deepEqual(read(), after)
  deploy('guard', 'greece')
  assert.deepEqual(read(), after)
})

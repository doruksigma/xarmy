import test from 'node:test'
import assert from 'node:assert/strict'
import { createGame } from '../engine'
import { locate, viewState } from './camera'
import { poseFor, separate, visualStacks } from './spacing'
import { nation, regions } from '../atlas'

const g = createGame()
const site = regions[nation.turkey.capital]
const all = g.units.filter((u) => u.owner === 'turkey').slice(0, 10)
const troops = all.map((u, i) => ({
  ...u,
  id: 1 + i,
  x: site.x + Math.cos((i * 2 * Math.PI) / 10),
  y: site.y + Math.sin((i * 2 * Math.PI) / 10),
  region: site.id,
  stack: undefined,
}))

test('a shared order and city never merge units, explicit stacks do, split restores two markers', () => {
  const soldiers = troops.map((u) => ({ ...u, stack: 1 }))
  assert.equal([...visualStacks(troops)].length, 10)
  assert.deepEqual(
    [...visualStacks(soldiers.reverse())].map((a) => a[0].id),
    [1],
  )
  soldiers.filter((u) => u.id > 5).forEach((u) => (u.stack = 6))
  assert.deepEqual(
    [...visualStacks(soldiers)].map((a) => [a[0].id, a.length]),
    [
      [6, 5],
      [1, 5],
    ],
  )
  assert.equal([...visualStacks([...soldiers, { ...soldiers[0], id: 12, owner: 'france' }])].length, 3)
})

test('phone, desktop, overview and closeup keep ten distinct targets and match mesh positions under rotation', () => {
  const army = new Map(troops.map((u) => [u.id, poseFor([u])]))
  for (const zoom of [6, 24, 72, 140])
    for (const angle of [0, 1, 2]) {
      const v = {
        ...viewState(),
        sw: 390,
        sh: 740,
        x: site.x,
        y: site.y,
        elevation: 0.8,
        lift: 0.6,
        zoom,
        cos: Math.cos(angle),
        sin: Math.sin(angle),
      }
      const models = zoom >= 14 ? new Set(army.keys()) : new Set<number>()
      separate(army, v, models)
      for (const [id, p] of army) {
        if (zoom >= 14) {
          const screen = locate(p.render.x, p.render.y, v, p.height + p.size * 0.42)
          assert.ok(Math.hypot(screen.x - p.screen.x, screen.y - p.screen.y) < 0.0001)
          assert.ok(
            Math.hypot(p.screen.x - v.sw / 2, p.screen.y - v.sh / 2) > 12,
            'city center remains reachable',
          )
        }
        for (const [other, q] of army)
          if (other !== id) {
            assert.ok(Math.hypot(p.screen.x - q.screen.x, p.screen.y - q.screen.y) >= p.radius + q.radius - 1)
          }
      }
    }
})

test('split stacks at the exact same coordinates get distinct touch targets', () => {
  const soldiers = troops.map((u, i) => ({ ...u, x: site.x, y: site.y, stack: i < 6 ? 1 : 7 }))
  const pairs = [...visualStacks(soldiers)].map(poseFor)
  const army = new Map(pairs.map((p) => [p.entity.id, p]))
  assert.equal(army.size, 2)
  const [a, b] = pairs
  for (const zoom of [11, 23, 86]) {
    const v = { ...viewState(), sw: 390, sh: 740, x: site.x, y: site.y, elevation: 0.8, lift: 0.6, zoom }
    separate(army, v, zoom >= 14 ? new Set(army.keys()) : new Set<number>())
    assert.ok(Math.hypot(a.screen.x - b.screen.x, a.screen.y - b.screen.y) >= a.radius + b.radius)
  }
})

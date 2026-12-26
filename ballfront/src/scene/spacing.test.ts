import test from 'node:test'
import assert from 'node:assert/strict'
import { createGame } from '../engine'
import { locate, viewState } from './camera'
import { advancePose, closeFormation, poseFor, separate, visualStacks } from './spacing'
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

test('one marker per stationary army and province, including AI, except explicit splits', () => {
  const soldiers = troops.map((u) => ({ ...u, stack: 1, separate: true }))
  assert.deepEqual(
    [...visualStacks(troops)].map((row) => row.length),
    [10],
  )
  const marching = troops.map((u) => ({ ...u, path: [site.id] }))
  assert.equal([...visualStacks(marching)].length, 1)
  assert.equal([...visualStacks(troops.map((u) => ({ ...u, tx: u.x + 0.4 })))].length, 1)
  assert.equal([...visualStacks([...marching.slice(0, 4), ...troops.slice(4)])].length, 2)
  const others = troops.map((u) => ({ ...u, owner: 'france', id: u.id + 20 }))
  const mixed = [
    ...troops,
    ...others,
    { ...troops[0], id: 100, kind: 'fighter' as const },
    { ...troops[1], id: 101, embarked: true },
    { ...troops[2], id: 102, hp: 0 },
  ]
  assert.deepEqual(
    [...visualStacks(mixed)].map((row) => row.length),
    [10, 10, 1, 1],
  )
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

test('one, ten and twenty land troops share one size in both cameras, including LOD changes', () => {
  const view = { ...viewState(), sw: 844, sh: 390, x: site.x, y: site.y }
  for (const count of [1, 10, 20]) {
    const members = Array.from({ length: count }, (_, i) => ({ ...troops[i % 10], id: i + 1 }))
    const p = poseFor(members)
    const poses = new Map([[p.entity.id, p]])
    for (const [zoom, diameter] of [[5, 9], [20, 22], [80, 68]]) {
      view.zoom = zoom
      for (const models of [new Set<number>(), new Set(poses.keys())]) {
        separate(poses, view, models)
        assert.equal(p.radius * 2, diameter)
        assert.equal(p.size, diameter / zoom)
      }
    }
    closeFormation(poses, [p.entity.id], new Map(), 1)
    assert.equal(p.size, 0.85)
    assert.equal(p.members.length, count)
  }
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
  const soldiers = troops.map((u, i) => ({
    ...u,
    x: site.x,
    y: site.y,
    stack: i < 6 ? 1 : 7,
    separate: true,
  }))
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

test('a stalled order cannot shake a soldier, and steps stop with actual movement', () => {
  const p = poseFor([{ ...troops[0], tx: site.x, ty: site.y }])
  const k = 1 - Math.exp(-12 / 60)
  for (let i = 0; i < 120; i++) advancePose(p, 1 / 60, k)
  assert.equal(p.gait, 0)
  assert.equal(p.stride, 0)
  p.entity.x += 0.12
  advancePose(p, 1 / 60, k)
  assert.ok(p.stride > 0 && p.gait > 0)
  for (let i = 0; i < 120; i++) advancePose(p, 1 / 60, k)
  assert.equal(p.gait, 0)
  assert.equal(p.x, p.entity.x)
  const end = p.stride
  for (let i = 0; i < 120; i++) advancePose(p, 1 / 60, k)
  assert.equal(p.stride, end)
})

test('garrisons stay still through repeated updates and depart without a one-frame jump', () => {
  const u = { ...troops[0], x: site.x, y: site.y }
  const p = poseFor([u])
  const poses = new Map([[u.id, p]])
  const slots = new Map<number, number>()
  const next = () => closeFormation(poses, [u.id], slots, 0.15)
  next()
  const start = { ...p.render }
  const gap = () => Math.hypot(p.render.x - site.x, p.render.y - site.y)
  const distance = gap()
  assert.ok(distance > 1)
  for (let i = 0; i < 180; i++) next()
  assert.deepEqual(p.render, start)
  p.entity.tx = site.x + 1
  next()
  assert.ok(gap() > distance * 0.8 && gap() < distance)
  for (let i = 0; i < 120; i++) next()
  assert.equal(gap(), 0)
  assert.equal(p.entity.x, site.x)
})

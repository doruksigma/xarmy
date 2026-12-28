import test from 'node:test'
import assert from 'node:assert/strict'
import { createGame } from '../engine'
import { locate, viewState } from './camera'
import { advancePose, poseFor, samplePose, separate, visualStacks } from './spacing'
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

test('one, ten and twenty land troops share one size across zoom and detail levels', () => {
  const view = { ...viewState(), sw: 844, sh: 390, x: site.x, y: site.y }
  for (const count of [1, 10, 20]) {
    const members = Array.from({ length: count }, (_, i) => ({ ...troops[i % 10], id: i + 1 }))
    const p = poseFor(members)
    const poses = new Map([[p.entity.id, p]])
    for (const [zoom, diameter] of [
      [5, 9],
      [20, 22],
      [80, 68],
    ]) {
      view.zoom = zoom
      for (const models of [new Set<number>(), new Set(poses.keys())]) {
        separate(poses, view, models)
        assert.equal(p.radius * 2, diameter)
        assert.equal(p.size, diameter / zoom)
      }
    }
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

test('duplicate acknowledgements do not restart motion or change heading', () => {
  const p = poseFor([troops[0]])
  const dest = { ...p.entity, x: p.x + 1 }
  samplePose(p, [dest], 0.5)
  const start = p.x
  for (let i = 1; i <= 30; i++) {
    samplePose(p, [{ ...dest, hp: 90 }], 0.35)
    advancePose(p, 1 / 60, 0.2)
    assert.ok(Math.abs(p.x - (start + i / 30)) < 1e-6)
    assert.equal(p.travelYaw, Math.PI / 2)
  }
  assert.equal(p.x, dest.x)
})

for (const fps of [30, 60]) {
  test(`passing troops follow the march through cities and head-on traffic at ${fps} fps`, () => {
    const dt = 1 / fps
    for (const region of [site, regions.find((r) => !r.city && r.home === 'turkey')!])
      for (const incoming of [false, true])
        for (const count of [1, 4]) {
          const v = {
            ...viewState(),
            sw: 844,
            sh: 390,
            x: region.x,
            y: region.y,
            zoom: 48,
            lift: 0.6,
            elevation: 0.8,
          }
          const make = (id: number, x: number, y: number) =>
            poseFor([
              {
                ...troops[0],
                id,
                x: region.x + x,
                y: region.y + y,
                region: region.id,
                separate: true,
              },
            ])
          const lead = make(1, -2, 0)
          const others = Array.from({ length: count }, (_, i) => make(i + 2, incoming ? 2 : 0, i * 0.12))
          const poses = new Map([lead, ...others].map((p) => [p.entity.id, p]))
          const models = new Set(poses.keys())
          for (let i = 0; i < fps * 7; i++) {
            if (i % (fps / 2) === 0 && i < fps * 4) {
              const x = -2 + i / fps + 0.5
              samplePose(lead, [{ ...lead.entity, x: region.x + x }], 0.5)
              if (incoming) for (const p of others) samplePose(p, [{ ...p.entity, x: region.x - x }], 0.5)
            }
            const previous = [lead, ...others].map((p) => p.screen)
            for (const p of poses.values()) advancePose(p, dt, 1 - Math.exp(-dt * 12))
            separate(poses, v, models, dt)
            if (i < fps / 2) continue
            const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
              Math.hypot(a.x - b.x, a.y - b.y)
            if (i < fps * 4) {
              assert.ok(lead.screen.x >= previous[0].x - 0.001, 'a passing marker never reverses the march')
              assert.ok(distance(lead.screen, previous[0]) <= 255 * dt, 'no side-to-side teleport')
              if (count === 1) assert.ok(distance(lead.screen, others[0].screen) > lead.radius * 1.7)
            }
            if (!incoming || i > fps * 6)
              others.forEach((p, j) => {
                assert.ok(distance(p.screen, previous[j + 1]) < 0.05, 'a stationary column remains steady')
              })
            const projected = locate(lead.render.x, lead.render.y, v, lead.height + lead.size * 0.42)
            assert.ok(distance(projected, lead.screen) < 0.0001)
          }
          assert.equal(lead.x, region.x + 2)
          assert.equal(lead.gait, 0)
          assert.equal(lead.pass, 0)
        }
  })
}

import test from 'node:test'
import assert from 'node:assert/strict'
import { regions } from './atlas'
import type { Entity, Region } from './contract'
import {
  contains,
  crossings,
  dist,
  landAt,
  landWaypoints,
  march,
  mix,
  setPath,
  travelTime,
} from './ground-routes'

function unit(from: Region, to: Region): Entity {
  return {
    id: 17,
    owner: from.home,
    region: from.id,
    x: from.x,
    y: from.y,
    path: [to.id],
    tx: to.x,
    ty: to.y,
  }
}

test('a route around a coastal inlet stays on land, follows the displayed bends and uses the same ETA after a reload', () => {
  // Select real atlas edges by geometry rather than hard-coding province IDs.
  let tested = 0
  for (const a of regions) {
    if (!landAt(a.id)) continue
    for (const next of a.neighbors) {
      const b = regions[next]
      if (!crossings(a.id, next).length) continue
      const half = mix(a, b, 0.5)
      if (contains(a, half) || contains(b, half)) continue
      const e = unit(a, b)
      if (landWaypoints(e).length < 3) continue
      const seconds = travelTime(e, 1)
      const original = structuredClone(e)
      march(original, seconds + 1e-6, 1)
      assert.equal(original.region, next)
      assert.equal(original.tx, undefined)
      for (let i = 0; i < 80; i++) {
        const old = { x: e.x, y: e.y }
        march(e, seconds / 80, 1)
        assert.ok(dist(e, old) <= seconds / 80 + 1e-8)
        assert.ok(contains(regions[e.region], e), a.id + ' → ' + next)
        if (i === 39) {
          const restored = structuredClone(e)
          assert.ok(Math.abs(travelTime(restored, 1) - seconds / 2) < 1e-4)
          march(restored, seconds / 2 + 0.0001, 1)
          assert.ok(dist(restored, b) < 1e-6)
          setPath(restored, [], b)
          assert.equal(landWaypoints(restored).length, 1)
        }
      }
      assert.ok(dist(original, e) < 1e-6)
      if (++tested === 20) return
    }
  }
  assert.ok(tested > 0)
})

test('explicit ferry links remain traversable after a mid-crossing snapshot', () => {
  let links = 0
  for (const a of regions) {
    if (!landAt(a.id)) continue
    for (const id of a.neighbors) {
      if (!landAt(id) || crossings(a.id, id).length) continue
      const b = regions[id]
      const e = unit(a, b)
      const steps = landWaypoints(e)
      const index = steps.findIndex((p) => 'into' in p)
      assert.ok(index > 0)
      const depart = steps[index - 1],
        land = steps[index]
      if (dist(depart, land) < 1e-8) continue
      const midway = { ...structuredClone(e), ...mix(depart, land, 0.5) }
      assert.equal(dist(landWaypoints(midway)[0], land), 0)
      march(midway, travelTime(midway, 1) + 1e-5, 1)
      assert.equal(midway.region, b.id)
      assert.equal(midway.tx, undefined)
      assert.ok(contains(b, midway))
      links++
    }
  }
  assert.ok(links > 0)
})

test('restored multi-province marches share only exact land crossings in the same lane', () => {
  let tested = 0
  for (const b of regions) {
    if (!landAt(b.id)) continue
    const neighbors = b.neighbors.filter((id) => crossings(b.id, id).length)
    if (neighbors.length < 3) continue
    const [a, c, d] = neighbors.map((id) => regions[id])
    for (const id of [1, 2, 12, 23]) {
      const from = id === 23 ? d : a
      const e = { ...unit(from, c), id, path: [b.id, c.id] }
      // Each one-edge march starts at an arbitrary point, bypassing the
      // crossing cache. Compare the two independent legs to the full route.
      const first = landWaypoints({ ...e, path: [b.id], tx: undefined, ty: undefined })
      const gate = first[first.length - 1]
      const second = landWaypoints({ ...e, x: gate.x, y: gate.y, region: b.id, path: [c.id] })
      const expected = [...first, ...second]
      const restored = structuredClone(e)
      assert.deepEqual(landWaypoints(e), expected)
      march(e, travelTime(e, 1) + 0.01, 1)
      assert.deepEqual(landWaypoints(restored), expected)
      assert.equal(e.region, c.id)
    }
    if (++tested === 80) break
  }
  assert.equal(tested, 80)
})

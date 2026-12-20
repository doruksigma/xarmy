import test from 'node:test'
import assert from 'node:assert/strict'
import { height, nations, regions, width } from '../atlas'
import { dist, landAt } from '../ground-routes'
import { groundRegion, spawnWalker, walkStep } from './walkground'

test('spatial picking includes every district and sea tile but excludes the map exterior', () => {
  for (const r of regions) assert.equal(groundRegion(r), r.id)
  assert.equal(groundRegion({ x: -0.01, y: height / 2 }), undefined)
  assert.equal(groundRegion({ x: width + 0.01, y: height / 2 }), undefined)
})

test('every capital has a clear spawn on home land, including islands and small nations', () => {
  assert.equal(nations.length, 35)
  for (const { capital, id } of nations) {
    const p = spawnWalker(capital)
    const region = groundRegion(p)
    assert.ok(landAt(region), id)
    assert.equal(regions[region].home, id)
    assert.ok(dist(p, regions[capital]) < 2, id)
    for (const r of regions) if (r.city || r.capital) assert.ok(dist(p, r) > 0.77, id)
  }
})

test('walking freely changes only the returned coordinates', () => {
  const start = Object.freeze(spawnWalker(nations[0].capital))
  assert.deepEqual(walkStep(start, 0.1, -0.2), { x: start.x + 0.1, y: start.y - 0.2 })
  assert.deepEqual(walkStep(start, 0, 0), start)
})

test('walking diagonally into the English Channel keeps the lateral part of the movement', () => {
  const p = { x: 43, y: 48.1 }
  assert.equal(regions[groundRegion({ x: p.x + 0.13, y: p.y + 0.32 })!].terrain, 'sea')
  const next = walkStep(p, 0.13, 0.32)
  assert.ok(landAt(groundRegion(next)))
  assert.ok(next.x > p.x + 0.12 && next.y > p.y)
})

test('a single long frame cannot hop across a narrow Danish strait', () => {
  const p = { x: 61.6, y: 38.4 }
  assert.ok(landAt(groundRegion(p)))
  assert.ok(!landAt(groundRegion({ x: p.x + 0.2, y: p.y })))
  assert.ok(landAt(groundRegion({ x: p.x + 0.4, y: p.y })))
  const next = walkStep(p, 0.4, 0)
  assert.ok(landAt(groundRegion(next)))
  assert.ok(next.x < p.x + 0.2)
})

test('the map edge stops outward motion while preserving movement along it', () => {
  const p = { x: 100, y: height - 0.1 }
  const next = walkStep(p, 0.12, 0.32)
  assert.equal(next.x, p.x + 0.12)
  assert.ok(next.y >= p.y && next.y < height)
  assert.ok(landAt(groundRegion(next)))
})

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

test('the avatar walks out into the English Channel and returns without slowing at the coast', () => {
  const p = { x: 43, y: 48.1 }
  assert.ok(landAt(groundRegion(p)))
  const next = walkStep(p, 0.13, 0.32)
  assert.deepEqual(next, { x: p.x + 0.13, y: p.y + 0.32 })
  assert.equal(regions[groundRegion(next)!].terrain, 'sea')
  assert.ok(!landAt(groundRegion(next)), 'the sea remains impassable to land units')
  const back = walkStep(next, -0.13, -0.32)
  assert.ok(dist(back, p) < 1e-8)
  assert.ok(landAt(groundRegion(back)))
})

test('a Danish strait can be crossed in a single step or by walking through the water', () => {
  const p = { x: 61.6, y: 38.4 }
  const shore = walkStep(p, 0.4, 0)
  const water = walkStep(p, 0.2, 0)
  assert.ok(landAt(groundRegion(p)))
  assert.equal(regions[groundRegion(water)!].terrain, 'sea')
  assert.ok(landAt(groundRegion(shore)))
  assert.equal(shore.x, p.x + 0.4)
  assert.ok(dist(walkStep(water, 0.2, 0), shore) < 1e-8)
})

test('the avatar can traverse every sea district and stays inside the map at both corners', () => {
  for (const sea of regions) {
    if (sea.terrain !== 'sea') continue
    const moved = walkStep({ x: sea.x - 0.01, y: sea.y }, 0.01, 0)
    assert.equal(groundRegion(moved), sea.id)
  }
  for (const d of [-1, 1]) {
    const edge = walkStep({ x: width / 2, y: height / 2 }, width * d, height * d)
    assert.ok(edge.x > 0 && edge.x < width && edge.y > 0 && edge.y < height)
    assert.notEqual(groundRegion(edge), undefined)
    assert.deepEqual(walkStep(edge, d, d), edge)
  }
})

test('the map edge stops outward motion while preserving movement along it', () => {
  const p = { x: 100, y: height - 0.1 }
  const next = walkStep(p, 0.12, 0.32)
  assert.equal(next.x, p.x + 0.12)
  assert.ok(next.y >= p.y && next.y < height)
  assert.ok(landAt(groundRegion(next)))
})

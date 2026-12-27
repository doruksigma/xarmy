import test from 'node:test'
import assert from 'node:assert/strict'
import { height, regions, width } from '../atlas'
import { landAt } from '../ground-routes'
import { groundRegion } from './region-index'

test('spatial picking includes every district and sea tile but excludes the map exterior', () => {
  for (const r of regions) assert.equal(groundRegion(r), r.id)
  assert.equal(groundRegion({ x: -0.01, y: height / 2 }), undefined)
  assert.equal(groundRegion({ x: width + 0.01, y: height / 2 }), undefined)
})

test('map picking distinguishes adjacent land and sea across a strait', () => {
  const coast = (x: number) => groundRegion({ x, y: 38.4 })
  assert.ok(landAt(coast(61.6)))
  assert.equal(regions[coast(61.8)!].terrain, 'sea')
  assert.ok(landAt(coast(62)))
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { borders, nations, regions, regionWeight, sectorValue } from './atlas'
import { groundRegion } from './scene/region-index'
import { createGame, command } from './engine'

test('9,365 playable sectors are spread across all 35 countries without changing the world budget', () => {
  const land = regions.filter((r) => r.home)
  assert.equal(land.length, 9365)
  assert.equal(nations.length, 35)
  assert.ok(Math.abs(land.length * sectorValue - 1879) < 1e-8)
  const game = createGame()
  const counts = new Map<string, number>()
  for (const r of land) {
    assert.equal(game.provinces[r.id].owner, r.home)
    counts.set(r.home, (counts.get(r.home) ?? 0) + 1)
  }
  assert.equal(counts.size, nations.length)
  assert.equal(counts.get('yugoslavia'), 290)
  assert.equal(counts.get('romania'), 292)
  assert.equal(counts.get('turkey'), 364)
  assert.equal(counts.get('germany'), 390)
  assert.equal(counts.get('czechoslovakia'), 216)
  assert.equal(land.filter((r) => r.europe).length, 6938)
  assert.equal(land.filter((r) => r.city).length, 370)
  assert.equal(land.filter((r) => r.port).length, 84)
  assert.equal(regions.length - land.length, 928)
  for (const n of nations) {
    const owned = land.filter((r) => r.home === n.id)
    const was = owned.filter((r) => r.parent === undefined)
    assert.ok(owned.length > was.length && owned.length <= land.length / 10, n.id)
    assert.ok(Math.abs(owned.reduce((w, r) => w + regionWeight[r.id], 0) - was.length) < 1e-8)
    assert.ok(was.some((r) => r.id === n.capital && r.city && r.capital))
    for (const r of owned) {
      if (r.parent === undefined) continue
      assert.equal(regions[r.parent].home, n.id)
      assert.equal(groundRegion(r), r.id)
    }
  }
})

test('shared border strips have reciprocal travel links and use the exact district vertices', () => {
  for (const { a, b, points } of borders) {
    const r = regions[a],
      s = regions[b]
    assert.ok(r.neighbors.includes(b) && s.neighbors.includes(a))
    assert.ok(points.length > 1 && points.every((p) => r.polygon.includes(p)))
  }
  const reached = new Set([0])
  for (const i of reached) for (const n of regions[i].neighbors) reached.add(n)
  assert.equal(reached.size, regions.length)
})

test('a new sector is an independent construction and movement destination', () => {
  const g = createGame()
  const r = regions.find((r) => r.parent !== undefined && regions[r.parent].capital && r.home === 'turkey')!
  const u = g.units.find((u) => u.owner === r.home && u.kind === 'infantry')!
  assert.equal(command(g, r.home, { type: 'build', building: 'fort', region: r.id }), null)
  assert.equal(g.provinces[r.id].build.fort, 1)
  assert.equal(g.provinces[r.parent!].build.fort, undefined)
  assert.equal(command(g, r.home, { type: 'balls', order: 'move', ids: [u.id], region: r.id }), null)
  assert.equal(u.path.at(-1), r.id)
})

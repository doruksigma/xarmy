import assert from 'node:assert/strict'
import test from 'node:test'
import { createGame } from '../engine'
import { selectedFrontiers } from './board'
import type { Game, SceneProps } from '../contract'
import { nation, regions } from '../atlas'
import { atlasUpdates, countryColor, hostileEdge, warNeighbors } from './map-ink'

test('only visible borders with a current enemy of the player receive war stripes', () => {
  const enemies = warNeighbors(
    [
      ['japan', 'china'],
      ['ussr', 'japan'],
      ['france', 'germany'],
    ],
    'japan',
  )
  assert.equal(hostileEdge('japan', 'china', 'japan', enemies, false), true)
  assert.equal(hostileEdge('ussr', 'japan', 'japan', enemies, false), true)
  assert.equal(hostileEdge('japan', 'china', 'japan', enemies, true), false)
  assert.equal(hostileEdge('china', 'ussr', 'japan', enemies, false), false)
  assert.equal(hostileEdge('japan', 'france', 'japan', enemies, false), false)
  assert.equal(hostileEdge('japan', 'china', 'japan', warNeighbors([], 'japan'), false), false)
})

test('political inks distinguish the main East Asian powers and preserve the rest of the atlas', () => {
  const colors = ['japan', 'china', 'manchukuo', 'ussr', 'mongolia'].map(countryColor)
  assert.equal(new Set(colors).size, colors.length)
  assert.equal(countryColor('belgium'), nation.belgium.color)
})

test('online deltas and pointer movement only invalidate changed districts', () => {
  const update = atlasUpdates()
  const a = nation.turkey.capital,
    b = nation.germany.capital
  const frame = {
    country: 'turkey',
    mode: 'play',
    layer: 'political',
    game: { provinces: regions.map((r) => ({ owner: r.home, build: {} })) } as Game,
  } as SceneProps
  assert.equal(update(frame), regions)
  assert.deepEqual(update({ ...frame, game: { ...frame.game!, elapsed: 2 } }), [])
  assert.deepEqual(update(frame, a), [regions[a]])
  assert.deepEqual(update(frame, b), [regions[a], regions[b]])
  const provinces = frame.game!.provinces.slice()
  provinces[a] = { ...provinces[a], owner: 'germany' }
  const capture = { ...frame, game: { ...frame.game!, provinces } }
  assert.deepEqual(update(capture, b), [regions[a]])
  assert.deepEqual(update({ ...capture, selected: a }, b), [regions[a], regions[b]])
  assert.equal(update({ ...capture, country: 'germany' }), regions)
  for (const layer of ['military', 'diplomacy', 'sovereignty'] as const) {
    const changed = { ...capture, layer }
    assert.equal(update(changed), regions)
    assert.equal(update(changed), regions)
  }
})

test('frontier cache tracks captures, transit and the selected origin independently of movement progress', () => {
  const game = createGame()
  const unit = game.units.find((u) => u.owner === 'turkey' && u.kind === 'infantry')!
  const resolve = selectedFrontiers()
  const input = { country: 'turkey', game, unitIds: [unit.id] } as SceneProps
  const initial = resolve(input)
  const edge = initial.find((v) => v.country === 'bulgaria')!
  assert.ok(edge)
  const next = {
    ...game,
    units: [{ ...unit, x: unit.x + 0.05 }],
    provinces: game.provinces.slice(),
  }
  next.provinces[edge.region] = { ...next.provinces[edge.region], supplied: false }
  assert.equal(resolve({ ...input, game: next }), initial)
  const other = edge.e.a === edge.region ? edge.e.b : edge.e.a
  const captured = { ...next, provinces: next.provinces.slice() }
  captured.provinces[other] = { ...captured.provinces[other], owner: 'turkey' }
  const newLines = resolve({ ...input, game: captured })
  assert.ok(!newLines.some((v) => v.e === edge.e))
  const treaty: Game = { ...captured, access: [['turkey', 'bulgaria']] }
  const afterTreaty = resolve({ ...input, game: treaty })
  assert.notEqual(newLines, afterTreaty)
  const arrived = { ...treaty, units: [{ ...unit, region: other }] }
  assert.notEqual(resolve({ ...input, game: arrived }), afterTreaty)
  assert.deepEqual(resolve({ ...input, pickingRegion: true }), [])
})

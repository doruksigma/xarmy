import assert from 'node:assert/strict'
import test from 'node:test'
import { nation } from '../atlas'
import { countryColor, hostileEdge, warNeighbors } from './map-ink'

test('only visible borders with a current enemy of the player receive war stripes', () => {
  const enemies = warNeighbors([['japan', 'china'], ['ussr', 'japan'], ['france', 'germany']], 'japan')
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

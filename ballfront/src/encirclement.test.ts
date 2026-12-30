import assert from 'node:assert/strict'
import test from 'node:test'
import { nation, regions } from './atlas'
import { createGame } from './engine'
import { detectPockets, formatHeadcount, pocketSubtitle } from './encirclement'

test('detectPockets groups cut-off visible enemy divisions and ignores supplied or peaceful troops', () => {
  const g = createGame()
  const player = 'turkey'
  const enemy = 'bulgaria'
  g.wars.push([player, enemy])

  const sofia = nation[enemy].capital
  const neighbor = regions[sofia].neighbors.find((n) => regions[n].home === enemy)!
  const enemyUnits = g.units.filter((u) => u.owner === enemy && u.kind === 'infantry').slice(0, 3)
  assert.ok(enemyUnits.length >= 3)

  // Cut off 3 enemy infantry divisions across two adjacent provinces.
  g.provinces[sofia].supplied = false
  g.provinces[neighbor].supplied = false
  for (const [i, u] of enemyUnits.entries()) {
    const r = i === 0 ? sofia : neighbor
    u.region = r
    u.x = regions[r].x
    u.y = regions[r].y
    u.supplied = false
  }

  const pockets = detectPockets(g, player)
  assert.equal(pockets.length, 1)
  assert.equal(pockets[0].enemy, enemy)
  assert.equal(pockets[0].divisions, 3)
  assert.equal(pockets[0].manpower, 45000)
  assert.ok(pockets[0].armyName)
  assert.match(pocketSubtitle(pockets[0], 'tr'), /3 TÜMENİ KUŞATTI/)
  assert.equal(formatHeadcount(45000, 'en'), '45,000')

  // Hidden fogged provinces should never leak encirclement intelligence.
  g.provinces[sofia].visible = false
  g.provinces[neighbor].visible = false
  assert.equal(detectPockets(g, player).length, 0)
})

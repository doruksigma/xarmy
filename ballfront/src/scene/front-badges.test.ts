import assert from 'node:assert/strict'
import test from 'node:test'
import { nation, regions } from '../atlas'
import { createGame } from '../engine'
import { battleSnapshot, localBattles } from './battles'

const player = 'turkey'
const rival = 'bulgaria'
const ankara = regions[nation[player].capital]

function fixture() {
  const game = createGame()
  game.wars.push([player, rival])
  game.units = [player, rival].map((owner, i) => ({
    ...game.units.find((u) => u.owner === owner && u.kind === 'infantry')!,
    x: ankara.x,
    y: ankara.y,
    region: ankara.id,
    hp: i ? 60 : 40,
    morale: 100,
  }))
  Object.assign(game.provinces[ankara.id], { attacker: rival, capture: 42.4, visible: true })
  return game
}
test('the map shows occupation and fighting strength only with current intelligence', () => {
  const g = fixture()
  const snap = battleSnapshot(g, player)
  assert.equal(snap.shares.get(ankara.id), 40)
  assert.equal(snap, battleSnapshot(g, player))
  assert.deepEqual(snap.active, [ankara.id])
  const hidden = { ...g, provinces: g.provinces.slice() }
  hidden.provinces[ankara.id] = { ...g.provinces[ankara.id], visible: false, estimated: 2 }
  assert.equal(battleSnapshot(hidden, player).shares.size, 0)
  assert.deepEqual(battleSnapshot(hidden, player).active, [ankara.id])
  const unseen = { ...hidden, provinces: hidden.provinces.slice() }
  unseen.provinces[ankara.id] = { ...hidden.provinces[ankara.id], estimated: 0 }
  assert.deepEqual(battleSnapshot(unseen, player).active, [])
  assert.equal(battleSnapshot(g, 'germany').shares.size, 0)
})
test('visible cross-border fire counts each army once, with no percentage after contact ends', () => {
  const g = fixture()
  const place = regions[ankara.neighbors.find((i) => regions[i].home === player)!]
  Object.assign(g.units[1], { region: place.id, x: place.x, y: place.y })
  assert.equal(localBattles(g, player).size, 0)
  const hit = { id: 1, kind: 'infantry' as const, damage: 5, time: 0, from: ankara, to: place }
  g.shots.push(hit, { ...hit, id: 2, from: place, to: ankara })
  assert.equal(localBattles(g, player).get(ankara.id), 40)
  assert.equal(localBattles(g, rival).get(place.id), 60)
  assert.equal(localBattles({ ...g, elapsed: 2 }, player).size, 0)
  g.provinces[place.id].visible = false
  assert.equal(localBattles(g, player).size, 0)
})

test('strategic labels count live visible land units only for our own side and enemies at war', () => {
  const g = fixture()
  g.units.push(
    { ...g.units[1], owner: 'italy' },
    { ...g.units[1], kind: 'fighter' },
    { ...g.units[0], hp: 0 },
  )
  assert.deepEqual(
    [...battleSnapshot(g, player).strength],
    [
      [player, 1],
      [rival, 1],
    ],
  )
  assert.deepEqual([...battleSnapshot({ ...g, wars: [] }, player).strength], [[player, 1]])
  g.provinces[ankara.id].visible = false
  assert.equal(battleSnapshot({ ...g }, player).strength.size, 0)
})

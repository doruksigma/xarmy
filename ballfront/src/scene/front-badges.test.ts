import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera } from 'three'
import { nation, regions } from '../atlas'
import { createGame } from '../engine'
import { battleSnapshot, localBattles } from './battles'
import { frontBadges } from './closeLabels'
import { followWalker, newWalk } from './walk'

const player = 'turkey'
const rival = 'bulgaria'
const ankara = regions[nation[player].capital]
const sofia = regions[nation[rival].capital]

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
test('character and overview cameras share occupation and fighting strength, never stale intel', () => {
  const g = fixture()
  const snap = battleSnapshot(g, player)
  assert.equal(snap.shares.get(ankara.id), 40)
  assert.equal(snap, battleSnapshot(g, player))
  assert.deepEqual(snap.fronts, [ankara.id])
  const camera = new PerspectiveCamera(52, 1, 0.055, 68)
  const walk = newWalk(ankara.id)
  for (const [width, height, distance] of [
    [740, 360, 6.55],
    [375, 667, 4],
    [1280, 720, 30],
  ]) {
    walk.distance = distance
    followWalker(walk, camera, width / height)
    const badges = frontBadges(camera, { width, height }, g, player, walk.pose, [], 60, height - 60)
    const badge = badges[0]
    assert.equal(badges.length, 1)
    assert.equal(badge.name, ankara.city)
    assert.equal(badge.share, 40)
    assert.equal(badge.capture, 42.4)
    assert.ok(badge.x - badge.w >= 56 && badge.x + badge.w < width - 52)
    assert.ok(badge.y - badge.h > 60 && badge.y + badge.h < height - 60)
  }
  const hidden = { ...g, provinces: g.provinces.slice() }
  hidden.provinces[ankara.id] = { ...g.provinces[ankara.id], visible: false, estimated: 2 }
  assert.deepEqual(battleSnapshot(hidden, player).fronts, [])
  assert.deepEqual(battleSnapshot(hidden, player).active, [ankara.id])
  assert.equal(battleSnapshot(g, 'germany').fronts.length, 0)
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
test('a distant front outside the frustum is clearly identified without changing the camera', () => {
  const g = fixture()
  const cam = new PerspectiveCamera(52, 1, 0.055, 68)
  const walk = newWalk(sofia.id)
  followWalker(walk, cam, 2)
  const pose = { ...walk.pose }
  const [badge] = frontBadges(cam, { width: 740, height: 360 }, g, player, walk.pose, [], 60, 300)
  assert.equal(badge.name, ankara.city)
  assert.equal(badge.origin, undefined)
  assert.deepEqual(walk.pose, pose)
})

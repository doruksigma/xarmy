import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector2, Vector3 } from 'three'
import { nation } from '../atlas'
import { dist } from '../ground-routes'
import { GROUND } from './camera'
import { newWalk, stepWalker, jump, stopWalk, followWalker, walkTarget } from './walk'

const start = () => newWalk(nation.turkey.capital)
test('walking follows the direction of the orbit and diagonal speed is bounded', () => {
  const w = start()
  const origin = { ...w.pose }
  w.keys.add('KeyW')
  w.azimuth = -Math.PI / 2
  stepWalker(w, 0.1)
  assert.ok(w.pose.x > origin.x && Math.abs(w.pose.y - origin.y) < 1e-6)
  const previous = { ...w.pose }
  w.keys.add('KeyD')
  stepWalker(w, 0.1)
  assert.ok(Math.abs(dist(w.pose, previous) - dist(previous, origin)) < 1e-6)
})

test('keyboard and touch movement agree across frame rates, including sprint', () => {
  const a = start(),
    b = start()
  a.keys.add('ArrowLeft')
  a.keys.add('ShiftRight')
  b.stick.x = -1
  b.sprint = true
  for (let i = 0; i < 30; i++) stepWalker(a, 1 / 60)
  for (let i = 0; i < 15; i++) stepWalker(b, 1 / 30)
  assert.ok(dist(a.pose, b.pose) < 1e-6)
  assert.ok(Math.abs(dist(a.pose, start().pose) - 1.9) < 1e-6)
})

test('walk to tap stops at target and manual controls or losing focus cancel the trip', () => {
  const w = start()
  const dest = { x: w.pose.x + 0.36, y: w.pose.y }
  w.destination = dest
  for (let i = 0; i < 20; i++) stepWalker(w, 1 / 60)
  assert.equal(dist(w.pose, dest), 0)
  assert.equal(w.destination, undefined)
  w.destination = start().pose
  w.stick.y = 1
  stepWalker(w, 0.02)
  assert.equal(w.destination, undefined)
  w.keys.add('KeyA')
  stopWalk(w)
  const point = { ...w.pose }
  stepWalker(w, 0.1)
  assert.equal(dist(point, w.pose), 0)
})

test('jump has a single impulse and returns to ground', () => {
  const w = start()
  jump(w)
  stepWalker(w, 0.1)
  assert.ok(w.pose.jump > 0)
  const speed = w.vertical
  jump(w)
  assert.equal(speed, w.vertical)
  for (let i = 0; i < 50; i++) stepWalker(w, 1 / 60)
  assert.equal(w.pose.jump, 0)
  assert.equal(w.vertical, 0)
})

test('perspective picking and follow stay aligned after changing aspect, zoom and yaw', () => {
  const w = start()
  const camera = new PerspectiveCamera(52, 1, 0.055, 68)
  const target = { x: w.pose.x + 0.18, y: w.pose.y + 0.25 }
  for (const aspect of [1.64, 0.49, 2.1]) {
    w.distance += 0.75
    w.azimuth += 1.3
    w.tilt += 0.19
    followWalker(w, camera, aspect)
    const screen = new Vector3(target.x, GROUND, target.y).project(camera)
    const result = walkTarget(camera, new Vector2(screen.x, screen.y))
    assert.ok(result && dist(target, result) < 1e-5)
    const center = new Vector3(w.pose.x, GROUND + 0.5, w.pose.y).project(camera)
    assert.ok(Math.abs(center.x) < 1e-6 && center.y < 0 && center.y > -0.4)
  }
})

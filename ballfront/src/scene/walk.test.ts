import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector2, Vector3 } from 'three'
import { nation } from '../atlas'
import { dist } from '../ground-routes'
import { GROUND, viewState } from './camera'
import { bindMovement, keyOwner, newWalk, stepWalker, jump, stopWalk, followWalker, walkTarget } from './walk'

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

test('WASD always controls the walker while map arrows and orbit remain independent', () => {
  const w = start()
  const v = viewState()
  assert.equal(keyOwner('KeyW', v, w), w)
  assert.equal(keyOwner('ShiftRight', v, w), w)
  assert.equal(keyOwner('Space', v, w), w)
  assert.equal(keyOwner('ArrowLeft', v, w), v)
  assert.equal(keyOwner('KeyE', v, w), v)
  assert.equal(keyOwner('ArrowRight', undefined, w), w)
  assert.equal(keyOwner('KeyQ', undefined, w), w)
  assert.equal(keyOwner('KeyW', v), v)
  assert.equal(keyOwner('KeyV', v, w), undefined)
})

test('map stick and keyboard share the current map heading and track only active movement', () => {
  const w = start()
  const k = start()
  const v = { ...viewState(), sh: 390, sw: 844, angle: Math.PI / 2, zoom: 8, tz: 8 }
  const x = w.pose.x,
    y = w.pose.y
  w.stick.x = 1
  k.keys.add('KeyD')
  stepWalker(k, 1 / 60, v)
  stepWalker(w, 1 / 60, v)
  assert.equal(dist(w.pose, k.pose), 0)
  assert.ok(Math.abs(w.pose.x - x) < 1e-6 && w.pose.y < y)
  assert.equal(v.tx, w.pose.x)
  assert.equal(v.ty, w.pose.y)
  assert.ok(v.tz > 14)
  assert.equal(w.azimuth, 0)
  const still = { tx: v.tx, ty: v.ty }
  v.drag = true
  stepWalker(w, 1 / 30, v)
  assert.ok(w.pose.y < still.ty)
  assert.equal(v.ty, still.ty)
  v.drag = false
  v.keys.add('ArrowLeft')
  stepWalker(w, 1 / 30, v)
  assert.equal(v.tx, still.tx)
  assert.equal(v.ty, still.ty)
  v.keys.clear()
  w.stick.x = 0
  stepWalker(w, 1 / 30, v)
  assert.equal(v.ty, still.ty)
  jump(w)
  stepWalker(w, 1 / 30, v)
  assert.ok(w.pose.jump > 0)
  assert.equal(v.ty, w.pose.y)
})

test('orientation, page visibility, focus loss and unmount cancel held input and stale key repeats', () => {
  const win = Object.assign(new EventTarget(), { screen: { orientation: new EventTarget() } })
  const doc = new EventTarget()
  const previous = { window: globalThis.window, document: globalThis.document }
  const key = (code: string, repeat = false) =>
    win.dispatchEvent(Object.assign(new Event('keydown'), { code, repeat }))
  Object.assign(globalThis, { window: win, document: doc })
  try {
    const w = start(),
      v = viewState()
    const detach = bindMovement(v, w)
    for (const [target, name] of [
      [win, 'blur'],
      [doc, 'visibilitychange'],
      [win, 'orientationchange'],
      [win.screen.orientation, 'change'],
    ] as const) {
      w.stick.x = 1
      w.sprint = true
      key('KeyD')
      key('ArrowLeft')
      assert.ok(w.keys.has('KeyD') && v.keys.has('ArrowLeft'))
      target.dispatchEvent(new Event(name))
      key('KeyD', true)
      assert.equal(v.keys.size + w.keys.size, 0)
      assert.equal(w.stick.x, 0)
      assert.ok(!w.sprint)
    }
    key('Space')
    assert.ok(w.vertical > 0)
    detach()
    key('KeyD')
    assert.equal(w.keys.size, 0)
  } finally {
    Object.assign(globalThis, previous)
  }
})

test('returning to the map keeps the avatar above a tall army deck, including after rotation', () => {
  const w = start()
  w.deckHeight = 155
  const v = { ...viewState(), sh: 320, sw: 568, angle: Math.PI / 2, zoom: 40, tz: 40 }
  w.recenter = true
  stepWalker(w, 1 / 60, v)
  assert.ok(Math.abs(v.sh / 2 + (w.pose.x - v.tx) * v.tz * v.elevation - (320 - 155 - 28)) < 1e-6)
  assert.equal(w.recenter, false)
  v.ty += 1
  const y = v.ty
  stepWalker(w, 1 / 60, v)
  assert.equal(v.ty, y)
})

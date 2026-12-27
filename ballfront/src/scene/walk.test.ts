import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector2, Vector3 } from 'three'
import { height, nation, regions, width } from '../atlas'
import { dist } from '../ground-routes'
import { groundRegion } from './walkground'
import { bindControls, GROUND, viewState } from './camera'
import {
  RUN_SPEED,
  WALKER_SIZE,
  WALK_SPEED,
  firstPerson,
  viewDepth,
  bindMovement,
  bindWalk,
  zoomWalker,
  keyOwner,
  newWalk,
  stepWalker,
  jump,
  stopWalk,
  followWalker,
  walkPoint,
} from './walk'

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
  a.keys.add('KeyA')
  a.keys.add('ShiftRight')
  b.stick.x = -1
  b.sprint = true
  for (let i = 0; i < 30; i++) stepWalker(a, 1 / 60)
  for (let i = 0; i < 15; i++) stepWalker(b, 1 / 30)
  assert.ok(dist(a.pose, b.pose) < 1e-6)
  assert.ok(Math.abs(dist(a.pose, start().pose) - RUN_SPEED / 2) < 1e-6)
})

test('stopping clears keyboard and stick input', () => {
  const w = start()
  w.stick.y = 1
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
    const result = walkPoint(camera, new Vector2(screen.x, screen.y))
    assert.ok(result && dist(target, result) < 1e-5)
    const center = new Vector3(w.pose.x, GROUND + WALKER_SIZE / 2, w.pose.y).project(camera)
    assert.ok(Math.abs(center.x) < 1e-6 && center.y < 0 && center.y > -0.4)
  }
})

test('WASD always controls the walker independently of camera rotation', () => {
  const w = start()
  const v = viewState()
  assert.equal(keyOwner('KeyW', v, w), w)
  assert.equal(keyOwner('ShiftRight', v, w), w)
  assert.equal(keyOwner('Space', v, w), w)
  assert.equal(keyOwner('ArrowLeft', v, w), undefined)
  assert.equal(keyOwner('KeyE', v, w), v)
  assert.equal(keyOwner('ArrowRight', undefined, w), undefined)
  assert.equal(keyOwner('KeyQ', undefined, w), w)
  assert.equal(keyOwner('KeyW', v), undefined)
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
  assert.equal(v.tz, 8, 'movement must preserve the chosen map zoom')
  assert.equal(w.azimuth, 0)
  const still = { tx: v.tx, ty: v.ty }
  v.drag = true
  stepWalker(w, 1 / 30, v)
  assert.ok(w.pose.y < still.ty)
  assert.equal(v.ty, still.ty)
  v.drag = false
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
      key('KeyQ')
      assert.ok(w.keys.has('KeyD') && v.keys.has('KeyQ'))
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

test('the initial third-person camera sees the horizon and keeps the avatar above mobile controls', () => {
  const w = start()
  const camera = new PerspectiveCamera(52, 1, 0.055, 68)
  for (const scale of [1, 1.5, 0.7]) {
    zoomWalker(w, scale)
    for (let frame = 0; frame < 60; frame++) stepWalker(w, 1 / 60)
    followWalker(w, camera, 568 / 320)
    const direction = camera.getWorldDirection(new Vector3())
    assert.ok(direction.y < 0 && direction.y > -0.22)
    for (const y of [GROUND, GROUND + WALKER_SIZE * 1.04]) {
      const projected = new Vector3(w.pose.x, y, w.pose.y).project(camera)
      const screenY = (1 - projected.y) * 160
      assert.ok(screenY > 52 && screenY < 265, 'avatar at ' + screenY)
    }
  }
})

function inputHarness(run: (win: EventTarget, canvas: HTMLCanvasElement) => void) {
  const win = Object.assign(new EventTarget(), { screen: {} })
  const canvas = Object.assign(new EventTarget(), {
    style: {},
    clientWidth: 800,
    clientHeight: 400,
    focus: () => {},
    setPointerCapture: () => {},
    getBoundingClientRect: () => ({ left: 24, top: 20, width: 400, height: 200 }),
  }) as unknown as HTMLCanvasElement
  const old = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: win, document: new EventTarget() })
  try {
    run(win, canvas)
  } finally {
    Object.assign(globalThis, old)
  }
}

function pointer(canvas: HTMLCanvasElement, type: string, x: number, y: number, button = 0, touchId = 0) {
  canvas.dispatchEvent(
    Object.assign(new Event('pointer' + type), {
      button,
      pointerId: touchId || 1,
      pointerType: touchId ? 'touch' : 'mouse',
      clientX: x,
      clientY: y,
    }),
  )
}

test('right drag looks right and up, left tap reaches troops in local pixels and left drag does not rotate', () => {
  inputHarness((win, canvas) => {
    const w = start()
    const taps: unknown[] = []
    const off = bindWalk(canvas, w, (point, touch) => {
      taps.push({ point, touch })
    })
    pointer(canvas, 'down', 124, 70, 2)
    pointer(canvas, 'up', 124, 70, 2)
    pointer(canvas, 'down', 124, 70)
    pointer(canvas, 'up', 124, 70)
    assert.deepEqual(taps, [{ point: { x: 200, y: 100 }, touch: false }])
    pointer(canvas, 'down', 124, 70)
    pointer(canvas, 'move', 224, 50)
    pointer(canvas, 'up', 224, 50)
    assert.equal(w.orbit, undefined)
    pointer(canvas, 'down', 124, 70, 2)
    pointer(canvas, 'move', 224, 50, 2)
    pointer(canvas, 'up', 224, 50, 2)
    assert.equal(taps.length, 1)
    const angle = w.azimuth,
      tilt = w.tilt
    w.keys.add('KeyW')
    const origin = { ...w.pose }
    stepWalker(w, 1 / 60)
    assert.ok(w.azimuth < angle && w.tilt < tilt)
    assert.ok(w.pose.x > origin.x && w.pose.y < origin.y)
    assert.equal(canvas.dispatchEvent(new Event('contextmenu', { cancelable: true })), false)
    pointer(canvas, 'down', 120, 85, 2)
    win.dispatchEvent(new Event('blur'))
    pointer(canvas, 'move', 320, 90, 2)
    assert.equal(w.orbit, undefined)
    off()
    assert.equal(canvas.dispatchEvent(new Event('contextmenu', { cancelable: true })), true)
  })
})

test('a walking joystick, one-finger orbit and pinch zoom are independent of orders', () => {
  inputHarness((_, canvas) => {
    const w = start()
    let taps = 0
    const off = bindWalk(canvas, w, () => {
      taps++
    })
    const origin = { ...w.pose }
    const angle = w.azimuth,
      distance = w.distance
    w.stick.y = -1
    pointer(canvas, 'down', 170, 120, 0, 3)
    pointer(canvas, 'move', 270, 120, 0, 3)
    pointer(canvas, 'down', 140, 120, 0, 4)
    pointer(canvas, 'move', 70, 120, 0, 4)
    pointer(canvas, 'up', 70, 120, 0, 4)
    pointer(canvas, 'up', 270, 120, 0, 3)
    stepWalker(w, 1 / 30)
    assert.ok(w.azimuth < angle && w.distance < distance)
    assert.ok(dist(w.pose, origin) > 0)
    assert.equal(taps, 0)
    off()
  })
})

test('arrow keys never move the character or pan the map, even while switching views', () => {
  inputHarness((win) => {
    const w = start()
    const map = viewState()
    let following = true
    const off = bindMovement(map, w, () => following)
    const key = (type: string, code: string) =>
      win.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code }))
    for (following of [true, false]) {
      for (const code of ['ArrowUp', 'ArrowLeft', 'ArrowRight', 'ArrowDown']) {
        assert.equal(key('keydown', code), false)
        assert.equal(w.keys.size + map.keys.size, 0)
        key('keyup', code)
      }
    }
    key('keydown', 'KeyW')
    following = true
    key('keydown', 'ArrowRight')
    assert.deepEqual([...w.keys], ['KeyW'])
    key('keyup', 'KeyW')
    assert.equal(w.keys.size + map.keys.size, 0)
    off()
  })
})

test('only right mouse drag or touch pans the strategy map, while stationary clicks select or cancel', () => {
  inputHarness((_, canvas) => {
    const map = { ...viewState(), sw: 800, sh: 400 }
    const origin = map.x
    let taps = 0,
      cancels = 0
    const off = bindControls(
      canvas,
      map,
      () => taps++,
      () => cancels++,
      () => {},
    )
    pointer(canvas, 'down', 120, 120)
    pointer(canvas, 'move', 170, 120)
    pointer(canvas, 'up', 170, 120)
    assert.equal(map.x, origin)
    assert.equal(taps, 0)
    pointer(canvas, 'down', 120, 120)
    pointer(canvas, 'up', 120, 120)
    assert.equal(taps, 1)
    pointer(canvas, 'down', 120, 120, 2)
    pointer(canvas, 'move', 170, 120, 2)
    pointer(canvas, 'up', 170, 120, 2)
    assert.ok(map.x < origin && !map.drag)
    assert.equal(cancels, 0)
    pointer(canvas, 'down', 140, 120, 2)
    pointer(canvas, 'up', 140, 120, 2)
    assert.equal(cancels, 1)
    const before = map.x
    pointer(canvas, 'down', 120, 120, 0, 3)
    pointer(canvas, 'move', 170, 120, 0, 3)
    pointer(canvas, 'up', 170, 120, 0, 3)
    assert.ok(map.x < before && !map.drag)
    assert.equal(taps, 1)
    off()
  })
})

test('walking diagonally, sprint and jump remain independent until their own keyup', () => {
  inputHarness((win) => {
    const w = start()
    const off = bindMovement(viewState(), w, () => true)
    const key = (type: string, code: string) =>
      win.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code }))
    const origin = { ...w.pose }
    for (const code of ['KeyW', 'KeyD', 'ShiftLeft', 'Space']) key('keydown', code)
    stepWalker(w, 0.1)
    assert.ok(w.pose.jump > 0 && w.pose.x > origin.x && w.pose.y < origin.y)
    assert.ok(Math.abs(dist(w.pose, origin) - RUN_SPEED * 0.1) < 1e-6)
    const mid = { ...w.pose }
    key('keyup', 'KeyD')
    key('keyup', 'Space')
    stepWalker(w, 0.1)
    assert.equal(w.pose.x, mid.x)
    assert.ok(Math.abs(mid.y - w.pose.y - RUN_SPEED * 0.1) < 1e-6)
    const last = w.pose.y
    key('keyup', 'ShiftLeft')
    stepWalker(w, 0.1)
    assert.ok(Math.abs(last - w.pose.y - WALK_SPEED * 0.1) < 1e-6)
    key('keyup', 'KeyW')
    assert.equal(w.keys.size, 0)
    off()
  })
})

test('high upward drag looks near the zenith without sinking the camera through the map', () => {
  inputHarness((_, canvas) => {
    for (const scale of [1, 0.05, 20]) {
      const w = start()
      const camera = new PerspectiveCamera(52, 1, 0.055, 68)
      const off = bindWalk(canvas, w, () => {})
      zoomWalker(w, scale)
      pointer(canvas, 'down', 180, 360, 2)
      pointer(canvas, 'move', 180, -150, 2)
      pointer(canvas, 'up', 180, -150, 2)
      for (let frame = 0; frame < 60; frame++) stepWalker(w, 1 / 60)
      followWalker(w, camera, 844 / 390)
      assert.ok(camera.position.y > GROUND)
      assert.ok(camera.getWorldDirection(new Vector3()).y > 0.96)
      off()
    }
  })
})

test('picking water for naval orders intersects the sea surface below the shore', () => {
  const sea = regions.find(
    (r) => r.terrain === 'sea' && r.neighbors.every((id) => regions[id].terrain === 'sea'),
  )!
  const camera = new PerspectiveCamera(52, 1, 0.055, 68)
  camera.position.set(sea.x, 4, sea.y + 0.5)
  camera.lookAt(sea.x, 0, sea.y)
  camera.updateMatrixWorld()
  const point = walkPoint(camera, new Vector2(0, 0))
  assert.ok(point && dist(point, sea) < 1e-5)
})

test('zoom runs from the eyes to a selectable whole map and back without moving the avatar', () => {
  const w = start()
  const origin = { ...w.pose }
  const camera = new PerspectiveCamera(52, 1, 0.055, 68)
  function settle(factor: number) {
    zoomWalker(w, factor)
    for (let frame = 0; frame < 90; frame++) stepWalker(w, 1 / 60)
    followWalker(w, camera, 844 / 390)
  }
  settle(0.0001)
  assert.ok(firstPerson(camera))
  assert.ok(camera.zoom > 2)
  assert.ok(camera.position.y > GROUND + WALKER_SIZE * 0.8)
  assert.ok(Math.abs(camera.position.x - origin.x) < 1e-6)
  assert.ok(Math.abs(camera.position.z - origin.y) < 1e-6)
  settle(1e4)
  assert.ok(!firstPerson(camera) && viewDepth(camera) > 200)
  assert.ok(camera.far > viewDepth(camera) + width)
  for (const angle of [0, 1.24, -Math.PI / 2]) {
    w.azimuth = angle
    followWalker(w, camera, 844 / 390)
    for (const x of [0, width])
      for (const y of [0, height]) {
        const ndc = new Vector3(x, 0, y).project(camera)
        assert.ok(Math.abs(ndc.x) < 1 && Math.abs(ndc.y) < 1 && Math.abs(ndc.z) < 1)
      }
    for (const id of [nation.turkey.capital, nation.germany.capital, nation.france.capital]) {
      const region = regions[id]
      const projected = new Vector3(region.x, GROUND, region.y).project(camera)
      const target = walkPoint(camera, new Vector2(projected.x, projected.y))
      assert.ok(target && dist(target, region) < 1e-5)
    }
  }
  settle(start().distance / w.distance)
  assert.ok(!firstPerson(camera))
  assert.ok(Math.abs(w.distance - start().distance) < 1e-6)
  assert.deepEqual(w.pose, origin)
})

test('sprinting covers the map quickly without crossing the atlas edge', () => {
  const w = start()
  w.sprint = true
  w.keys.add('KeyA')
  const from = w.pose.x
  for (let i = 0; i < 30; i++) stepWalker(w, 1 / 30)
  assert.ok(from - w.pose.x > 30)
  for (let i = 0; i < 90; i++) stepWalker(w, 0.1)
  assert.ok(w.pose.x >= 0 && w.pose.x < 0.1)
  w.keys.clear()
  const edge = { ...w.pose }
  stepWalker(w, 0.1)
  assert.equal(dist(w.pose, edge), 0)
})

test('bare land taps select the projected province without setting the character in motion', () => {
  inputHarness((_, canvas) => {
    const w = start()
    const origin = { ...w.pose }
    const camera = new PerspectiveCamera(52, 1, 0.055, 68)
    w.distance = 180
    followWalker(w, camera, 2)
    const picked: number[] = []
    const off = bindWalk(canvas, w, (p) => {
      const ndc = new Vector2((p.x * 2) / canvas.clientWidth - 1, 1 - (p.y * 2) / canvas.clientHeight)
      const ground = walkPoint(camera, ndc)
      if (ground) picked.push(groundRegion(ground)!)
    })
    const rect = canvas.getBoundingClientRect()
    for (const [country, pointerId] of [[nation.germany, 0], [nation.turkey, 3]] as const) {
      const region = regions[country.capital]
      const screen = new Vector3(region.x, GROUND, region.y).project(camera)
      const x = rect.left + (screen.x + 1) * rect.width / 2
      const y = rect.top + (1 - screen.y) * rect.height / 2
      pointer(canvas, 'down', x, y, 0, pointerId)
      pointer(canvas, 'up', x, y, 0, pointerId)
      for (let frame = 0; frame < 20; frame++) stepWalker(w, 1 / 60)
      assert.deepEqual(w.pose, origin)
    }
    assert.deepEqual(picked, [nation.germany.capital, nation.turkey.capital])
    off()
  })
})

test('WASD survives resize and recovers held keys on return without a second press', () => {
  const win = Object.assign(new EventTarget(), { screen: {} })
  let active = true
  const doc = Object.assign(new EventTarget(), { hasFocus: () => active })
  const previous = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: win, document: doc })
  try {
    const w = start()
    const detach = bindMovement(viewState(), w)
    const key = (type: string, repeat = false) =>
      win.dispatchEvent(Object.assign(new Event(type), { key: 'w', code: 'Unidentified', repeat }))
    key('keydown')
    win.dispatchEvent(new Event('resize'))
    assert.ok(w.keys.has('KeyW'))
    active = false
    win.dispatchEvent(new Event('blur'))
    key('keydown', true)
    assert.equal(w.keys.size, 0)
    active = true
    key('keydown', true)
    assert.ok(w.keys.has('KeyW'))
    key('keyup')
    assert.equal(w.keys.size, 0)
    detach()
  } finally {
    Object.assign(globalThis, previous)
  }
})

test('a complete WASD tap between frames changes the actual position once, even on alternate layouts', () => {
  inputHarness((win) => {
    const w = start()
    w.azimuth = 0
    const off = bindMovement(viewState(), w, () => true)
    for (const [code, key, keyCode, dx, dy] of [
      ['KeyW', 'z', 0, 0, -1],
      ['KeyQ', 'a', 0, -1, 0],
      ['Unidentified', 'S', 0, 0, 1],
      ['', '', 68, 1, 0],
    ] as const) {
      const before = { ...w.pose }
      for (const type of ['keydown', 'keyup']) {
        win.dispatchEvent(Object.assign(new Event(type), { code, key, keyCode }))
      }
      stepWalker(w, 1 / 60)
      assert.equal(Math.sign(w.pose.x - before.x), dx)
      assert.equal(Math.sign(w.pose.y - before.y), dy)
      const after = { ...w.pose }
      stepWalker(w, 1 / 60)
      assert.equal(dist(w.pose, after), 0)
    }
    off()
  })
})

test('interrupts discard queued taps and holding W keeps moving without keyboard repeat events', () => {
  inputHarness((win) => {
    const w = start()
    const off = bindMovement(viewState(), w, () => true)
    const key = (type: string) => win.dispatchEvent(Object.assign(new Event(type), { code: 'KeyW' }))
    const before = { ...w.pose }
    key('keydown')
    key('keyup')
    win.dispatchEvent(new Event('blur'))
    stepWalker(w, 1 / 60)
    assert.equal(dist(before, w.pose), 0)
    key('keydown')
    for (let frame = 0; frame < 60; frame++) stepWalker(w, 1 / 60)
    assert.ok(Math.abs(dist(before, w.pose) - WALK_SPEED) < 0.00001)
    key('keyup')
    off()
  })
})

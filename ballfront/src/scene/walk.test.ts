import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector2, Vector3 } from 'three'
import { nation, regions, width, world } from '../atlas'
import { GROUND, viewState } from './camera'
import {
  bindMovement,
  bindWalk,
  effectiveZoom,
  followWalker,
  jump,
  moveWalkerTo,
  newWalk,
  panWalker,
  projectPerspective,
  projectWorld,
  stepWalker,
  walkPoint,
  walkTo,
} from './walk'
import { walkStep } from './walkground'

function keyEvent(type: 'keydown' | 'keyup', init: Partial<KeyboardEvent> & { target?: EventTarget }) {
  const { target, ...rest } = init
  const ev = Object.assign(new Event(type, { cancelable: true }), {
    code: '',
    key: '',
    keyCode: 0,
    repeat: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    isComposing: false,
    ...rest,
  })
  if (target) Object.defineProperty(ev, 'target', { value: target })
  return ev
}

test('WASD, Arrow keys and postMessage bridge drive 3D movement reliably across borders and iframe focus changes', () => {
  const hostWin = Object.assign(new EventTarget(), { screen: {} })
  const win = Object.assign(new EventTarget(), {
    screen: {},
    location: { origin: 'https://www.xarmygames.online' },
    focus: () => {},
    frameElement: { ownerDocument: { defaultView: hostWin }, focus: () => {} },
  })
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    activeElement: null as Element | null,
    hasFocus: () => true,
  })
  const canvas = Object.assign(new EventTarget(), {
    focus: () => {
      hostWin.dispatchEvent(new Event('blur'))
    },
  }) as unknown as HTMLCanvasElement
  const old = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLButtonElement: globalThis.HTMLButtonElement,
  }
  class FakeButton {
    blurred = false
    tagName = 'BUTTON'
    closest() {
      return null
    }
    blur() {
      this.blurred = true
    }
  }
  Object.assign(globalThis, { window: win, document: doc, HTMLButtonElement: FakeButton })
  try {
    const map = { ...viewState(), sw: 1280, sh: 720, zoom: 32 }
    const walk = newWalk(nation.turkey.capital)
    let blocked = false
    const off = bindMovement(
      map,
      walk,
      () => false,
      canvas,
      () => blocked,
    )

    // Holding W from a focused HUD button blurs the button and moves north.
    const btn = new FakeButton()
    doc.activeElement = btn as unknown as Element
    const startY = walk.pose.y
    win.dispatchEvent(keyEvent('keydown', { code: 'KeyW', key: 'w', target: btn as unknown as EventTarget }))
    assert.equal(btn.blurred, true)
    stepWalker(walk, 0.1, map)
    assert.ok(walk.pose.y < startY, 'W moves character north')

    // Resize must NOT wipe held WASD keys.
    win.dispatchEvent(new Event('resize'))
    const midY = walk.pose.y
    stepWalker(walk, 0.1, map)
    assert.ok(walk.pose.y < midY, 'WASD continues after resize')
    win.dispatchEvent(keyEvent('keyup', { code: 'KeyW', key: 'w' }))

    // Arrow keys move the character/camera too (immune to Video Speed / Global Speed A/S/D hijack).
    const beforeArrowY = walk.pose.y
    win.dispatchEvent(keyEvent('keydown', { code: 'ArrowDown', key: 'ArrowDown' }))
    stepWalker(walk, 0.1, map)
    assert.ok(walk.pose.y > beforeArrowY, 'ArrowDown moves south')
    win.dispatchEvent(keyEvent('keyup', { code: 'ArrowDown', key: 'ArrowDown' }))

    // Key pressed while focus is on ANY non-input element in the parent Next.js page still moves the character!
    const navLink = { tagName: 'A', closest: () => null } as unknown as EventTarget
    const startX = walk.pose.x
    hostWin.dispatchEvent(keyEvent('keydown', { code: 'KeyD', key: 'd', repeat: true, target: navLink }))
    stepWalker(walk, 0.1, map)
    assert.ok(walk.pose.x > startX, 'Parent iframe D key moves character east even on repeat')
    hostWin.dispatchEvent(keyEvent('keyup', { code: 'KeyD', key: 'd' }))

    // Same-origin postMessage bridge moves camera/character; cross-origin messages are ignored.
    const beforeBridgeX = walk.pose.x
    win.dispatchEvent(
      Object.assign(new Event('message'), {
        origin: 'https://evil.example',
        data: { type: 'ballfront:key', phase: 'down', code: 'ArrowRight', key: 'ArrowRight' },
      }),
    )
    stepWalker(walk, 0.1, map)
    assert.equal(walk.pose.x, beforeBridgeX, 'Cross-origin message rejected')

    win.dispatchEvent(
      Object.assign(new Event('message'), {
        origin: 'https://www.xarmygames.online',
        data: { type: 'ballfront:key', phase: 'down', code: 'ArrowRight', key: 'ArrowRight' },
      }),
    )
    stepWalker(walk, 0.1, map)
    assert.ok(walk.pose.x > beforeBridgeX, 'Same-origin postMessage ArrowRight moves east')
    win.dispatchEvent(
      Object.assign(new Event('message'), {
        origin: 'https://www.xarmygames.online',
        data: { type: 'ballfront:key', phase: 'up', code: 'ArrowRight', key: 'ArrowRight' },
      }),
    )

    // Space jumps even after walking.
    win.dispatchEvent(keyEvent('keydown', { code: 'Space', key: ' ' }))
    stepWalker(walk, 0.05, map)
    assert.ok(walk.pose.jump > 0, 'Space makes character jump')
    win.dispatchEvent(keyEvent('keyup', { code: 'Space', key: ' ' }))

    // Text inputs do not trigger walking.
    const input = { tagName: 'INPUT', type: 'text', closest: () => null } as unknown as EventTarget
    const beforeInputX = walk.pose.x
    win.dispatchEvent(keyEvent('keydown', { code: 'KeyA', key: 'a', target: input }))
    stepWalker(walk, 0.1, map)
    assert.equal(walk.pose.x, beforeInputX)

    // Blocked (modal open) ignores movement keys.
    blocked = true
    win.dispatchEvent(keyEvent('keydown', { code: 'KeyS', key: 's' }))
    stepWalker(walk, 0.1, map)
    assert.equal(walk.keys.has('KeyS'), false)

    off()
  } finally {
    Object.assign(globalThis, old)
  }
})

test('white character roams freely into foreign territory and sea without border locks', () => {
  const turkeyCap = regions[nation.turkey.capital]
  const bulgariaCap = regions[nation.bulgaria.capital]
  const moved = walkStep(turkeyCap, bulgariaCap.x - turkeyCap.x, bulgariaCap.y - turkeyCap.y)
  assert.ok(Math.abs(moved.x - bulgariaCap.x) < 0.01)
  assert.ok(Math.abs(moved.y - bulgariaCap.y) < 0.01)
  const edge = walkStep({ x: width - 0.5, y: 20 }, 2, 0)
  if (world) assert.ok(edge.x < 5, 'World map wraps across dateline')
  else assert.ok(edge.x < width, 'Europe map clamps cleanly inside edge')
  const w = newWalk(nation.turkey.capital)
  jump(w)
  assert.ok(w.vertical > 0)
})

test('3D mouse panWalker, on-screen spin, and avatar-free 3D perspective camera work cleanly', () => {
  const w = newWalk(nation.turkey.capital)
  w.azimuth = 0
  const cam = new PerspectiveCamera(50, 16 / 9, 0.08, 220)
  const v = { ...viewState(), sw: 1280, sh: 720, zoom: 30 }
  followWalker(w, cam, 16 / 9, 0, true)
  cam.updateMatrixWorld()

  const z = effectiveZoom(cam, 720)
  assert.ok(z > 30 && z < 90, `expected crisp Roblox 3D effectiveZoom, got ${z}`)

  // Dragging right/down pulls ground right/down, moving camera target west/north.
  const px0 = w.pose.x
  const py0 = w.pose.y
  panWalker(w, 60, 40, 720)
  assert.ok(w.pose.x < px0, 'Rightward mouse drag pans camera target west')
  assert.ok(w.pose.y < py0, 'Downward mouse drag pans camera target north')
  assert.equal(w.camX, w.pose.x)
  assert.equal(w.camY, w.pose.y)

  // On-screen spin smoothly orbits azimuth in 3D mode.
  const az0 = w.azimuth
  w.spin = 1
  stepWalker(w, 0.1)
  assert.ok(w.azimuth > az0, 'On-screen spin rotates 3D camera left')
  w.spin = 0

  // Avatar-free mode stays in true 3D perspective with centered framing.
  followWalker(w, cam, 16 / 9, 0, false)
  cam.updateMatrixWorld()
  assert.equal(cam.userData.firstPerson, false)
  assert.ok(cam.position.y > GROUND + 2, 'Free 3D camera stays elevated above terrain')

  const front = projectWorld(w.pose.x, w.pose.y, GROUND + 0.5, v, cam)
  assert.equal(front.visible, true)
  assert.ok(front.x > 300 && front.x < 980, 'target projects near horizontal center')
  assert.ok(front.y > 100 && front.y < 680, 'target projects cleanly inside viewport')

  // Point far behind the camera must be culled (visible = false) so HUD labels never mirror upside-down.
  const behind = projectWorld(
    cam.position.x + Math.sin(w.azimuth) * 40,
    cam.position.z + Math.cos(w.azimuth) * 40,
    GROUND,
    v,
    cam,
  )
  assert.equal(behind.visible, false)

  // Moving walker via minimap/focus teleports cleanly across borders while staying in 3D.
  const berlin = regions[nation.germany.capital]
  moveWalkerTo(w, berlin.x, berlin.y)
  assert.ok(Math.abs(w.pose.x - berlin.x) < 0.01)
  assert.ok(Math.abs(w.pose.y - berlin.y) < 0.01)
})

test('right-click walkTo smoothly guides the 3D character to destination and cancels on manual input', () => {
  const w = newWalk(nation.turkey.capital)
  const targetX = w.pose.x - 10
  const targetY = w.pose.y - 6
  walkTo(w, targetX, targetY)
  assert.ok(w.goal, 'walkTo sets active waypoint goal')
  const startDist = Math.hypot(w.goal!.x - w.pose.x, w.goal!.y - w.pose.y)

  stepWalker(w, 0.08)
  const midDist = Math.hypot((w.goal?.x ?? targetX) - w.pose.x, (w.goal?.y ?? targetY) - w.pose.y)
  assert.ok(midDist < startDist, 'stepWalker moves character closer to right-clicked goal')
  assert.ok(w.pose.speed > 0, 'character animates walking speed toward goal')
  assert.ok(w.pose.stride > 0, 'character animates stride toward goal')

  // Stepping until arrival lands cleanly on the goal and clears the waypoint beacon.
  for (let i = 0; i < 40 && w.goal; i++) stepWalker(w, 0.05)
  assert.equal(w.goal, undefined, 'goal clears upon reaching destination')
  assert.ok(Math.hypot(w.pose.x - targetX, w.pose.y - targetY) < 0.2, 'arrived at right-clicked point')

  // Manual directional input or mouse pan immediately cancels an active walkTo goal.
  walkTo(w, w.pose.x + 12, w.pose.y + 8)
  assert.ok(w.goal)
  w.drive.press('KeyW', 1)
  stepWalker(w, 0.05)
  assert.equal(w.goal, undefined, 'manual movement cancels walkTo goal')
  w.drive.release('KeyW', 2)

  walkTo(w, w.pose.x + 12, w.pose.y + 8)
  assert.ok(w.goal)
  panWalker(w, 20, 10, 720)
  assert.equal(w.goal, undefined, 'panWalker cancels walkTo goal')
})

test('bindWalk triggers onRightTap for short right-click while keeping right-drag for 3D orbit', () => {
  const win = Object.assign(new EventTarget(), { screen: {} })
  const doc = Object.assign(new EventTarget(), { hidden: false })
  const canvas = Object.assign(new EventTarget(), {
    tabIndex: -1,
    clientWidth: 1000,
    clientHeight: 600,
    style: { touchAction: '', cursor: '' },
    focus: () => {},
    setPointerCapture: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 600 }),
  }) as unknown as HTMLCanvasElement
  const old = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: win, document: doc })
  try {
    const w = newWalk(nation.turkey.capital)
    const leftTaps: Array<{ x: number; y: number }> = []
    const rightTaps: Array<{ x: number; y: number }> = []
    const off = bindWalk(
      canvas,
      w,
      (p) => leftTaps.push(p),
      (p) => rightTaps.push(p),
    )

    const ptr = (type: string, init: Record<string, unknown>) =>
      Object.assign(new Event(type, { cancelable: true }), {
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        clientX: 0,
        clientY: 0,
        ...init,
      })

    // Context menu is prevented so right-click works natively as walk-to-point.
    const ctx = new Event('contextmenu', { cancelable: true })
    canvas.dispatchEvent(ctx)
    assert.equal(ctx.defaultPrevented, true)

    // Short right-click tap fires onRightTap and does not orbit.
    canvas.dispatchEvent(ptr('pointerdown', { pointerId: 1, button: 2, clientX: 420, clientY: 260 }))
    canvas.dispatchEvent(ptr('pointermove', { pointerId: 1, button: 2, clientX: 421, clientY: 261 }))
    canvas.dispatchEvent(ptr('pointerup', { pointerId: 1, button: 2, clientX: 421, clientY: 261 }))
    assert.equal(rightTaps.length, 1)
    assert.equal(leftTaps.length, 0)
    assert.equal(Boolean(w.orbit), false)
    assert.ok(Math.abs(rightTaps[0].x - 421) < 1 && Math.abs(rightTaps[0].y - 261) < 1)

    // Right-click drag (>= 5px) orbits 3D camera and does NOT fire onRightTap.
    const az0 = w.azimuth
    canvas.dispatchEvent(ptr('pointerdown', { pointerId: 2, button: 2, clientX: 500, clientY: 300 }))
    canvas.dispatchEvent(ptr('pointermove', { pointerId: 2, button: 2, clientX: 580, clientY: 320 }))
    canvas.dispatchEvent(ptr('pointerup', { pointerId: 2, button: 2, clientX: 580, clientY: 320 }))
    assert.equal(rightTaps.length, 1, 'right-drag must not fire onRightTap')
    assert.ok(w.orbit && w.orbit.azimuth < az0, 'right-drag orbits camera azimuth')

    // Short left-click tap still fires onTap for selecting armies/provinces.
    canvas.dispatchEvent(ptr('pointerdown', { pointerId: 3, button: 0, clientX: 300, clientY: 200 }))
    canvas.dispatchEvent(ptr('pointerup', { pointerId: 3, button: 0, clientX: 301, clientY: 200 }))
    assert.equal(leftTaps.length, 1)
    assert.equal(rightTaps.length, 1)

    off()
  } finally {
    Object.assign(globalThis, old)
  }
})

test('click targets can be replaced, reached exactly, or interrupted with a manual step', () => {
  const w = newWalk(nation.turkey.capital)
  const berlin = regions[nation.germany.capital]
  walkTo(w, berlin.x, berlin.y)
  stepWalker(w, 1 / 60)
  assert.ok(w.goal)
  const newer = { x: w.pose.x + 2, y: w.pose.y + 3 }
  walkTo(w, newer.x, newer.y)
  walkTo(w, -1, 1)
  walkTo(w, NaN, 1)
  assert.deepEqual([w.goal?.x, w.goal?.y], [newer.x, newer.y])
  for (let i = 0; i < 20; i++) stepWalker(w, 1 / 30)
  assert.deepEqual([w.pose.x, w.pose.y], [newer.x, newer.y])
  assert.equal(w.goal, undefined)
  walkTo(w, berlin.x, berlin.y)
  w.drive.press('KeyS', 500)
  w.drive.release('KeyS', 510)
  stepWalker(w, 1 / 60)
  assert.equal(w.goal, undefined)
  assert.ok(w.pose.y > newer.y)
  walkTo(w, berlin.x, berlin.y)
  panWalker(w, 1, 1, 600)
  assert.equal(w.goal, undefined)
})

test('the ground stays pickable through maximum zoom out, including when the camera turns', () => {
  const w = newWalk(nation.turkey.capital)
  const camera = new PerspectiveCamera(50, 1, 0.08, 220)
  const v = { ...viewState(), sw: 1000, sh: 550 }
  for (const distance of [12, 55, 130, 190]) {
    w.distance = distance
    w.azimuth = 0.5
    followWalker(w, camera, 1000 / 550, 0)
    camera.updateMatrixWorld()
    const target = regions[nation.turkey.capital]
    const projected = projectWorld(target.x, target.y, GROUND, v, camera)
    assert.ok(projected.visible)
    const picked = walkPoint(camera, new Vector2(projected.x / 500 - 1, 1 - projected.y / 275))!
    assert.ok(Math.hypot(picked.x - target.x, picked.y - target.y) < 1e-5)
  }
  camera.rotation.set(0.2, 0, 0)
  camera.updateMatrixWorld()
  assert.equal(walkPoint(camera, new Vector2(0, 0)), undefined)
})

test('batched screen positions reuse one camera transform and match Three projection', () => {
  const v = { ...viewState(), sw: 1000, sh: 550 }
  const cam = new PerspectiveCamera(50, v.sw / v.sh, 0.1, 80)
  cam.position.set(20, 32, 24)
  cam.zoom = 1.3
  cam.lookAt(12, 0, 10)
  cam.updateProjectionMatrix()
  cam.updateMatrixWorld()
  const target = { x: 0, y: 0 }
  cam.updateWorldMatrix = () => assert.fail('camera matrix changed during projection')
  for (const p of [new Vector3(10, 0, 7), new Vector3(13, 1.2, 8)]) {
    const expected = p.clone().project(cam)
    const depth = -p.clone().applyMatrix4(cam.matrixWorldInverse).z
    const scale = projectPerspective(p.x, p.z, p.y, v, cam, target)
    assert.ok(Math.abs(target.x - (expected.x + 1) * v.sw * 0.5) < 1e-6)
    assert.ok(Math.abs(target.y - (1 - expected.y) * v.sh * 0.5) < 1e-6)
    assert.ok(Math.abs(scale - (v.sh * cam.zoom) / (2 * depth * Math.tan((cam.fov * Math.PI) / 360))) < 1e-6)
  }
  assert.equal(projectPerspective(20, 24, 50, v, cam, target), 0)
  assert.deepEqual(target, { x: -9999, y: -9999 })
})

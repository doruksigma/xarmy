import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera } from 'three'
import { nation, regions, width, world } from '../atlas'
import { GROUND, viewState } from './camera'
import {
  bindMovement,
  effectiveZoom,
  followWalker,
  jump,
  moveWalkerTo,
  newWalk,
  projectWorld,
  stepWalker,
} from './walk'
import { walkStep } from './walkground'

function keyEvent(type: 'keydown' | 'keyup', init: Partial<KeyboardEvent> & { target?: EventTarget }) {
  const { target, ...rest } = init
  const ev = Object.assign(new Event(type, { cancelable: true }), {
    code: '',
    key: '',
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

test('WASD drives the white character freely across borders, recovers from parent iframe elements and survives resize', () => {
  const hostWin = Object.assign(new EventTarget(), { screen: {} })
  const win = Object.assign(new EventTarget(), {
    screen: {},
    frameElement: { ownerDocument: { defaultView: hostWin } },
  })
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    activeElement: null,
    hasFocus: () => true,
  })
  const canvas = Object.assign(new EventTarget(), {
    focus: () => {
      hostWin.dispatchEvent(new Event('blur'))
    },
  }) as unknown as HTMLCanvasElement
  const old = { window: globalThis.window, document: globalThis.document, HTMLButtonElement: globalThis.HTMLButtonElement }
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
    const off = bindMovement(map, walk, () => false, canvas, () => blocked)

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

    // Key pressed while focus is on ANY non-input element in the parent Next.js page still moves the character!
    const navLink = { tagName: 'A', closest: () => null } as unknown as EventTarget
    const startX = walk.pose.x
    hostWin.dispatchEvent(keyEvent('keydown', { code: 'KeyD', key: 'd', repeat: true, target: navLink }))
    stepWalker(walk, 0.1, map)
    assert.ok(walk.pose.x > startX, 'Parent iframe D key moves character east even on repeat')
    hostWin.dispatchEvent(keyEvent('keyup', { code: 'KeyD', key: 'd' }))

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

test('Roblox 3D perspective camera computes effective zoom, projects in-front targets and culls behind-camera targets', () => {
  const w = newWalk(nation.turkey.capital)
  const cam = new PerspectiveCamera(50, 16 / 9, 0.08, 220)
  const v = { ...viewState(), sw: 1280, sh: 720, zoom: 30 }
  followWalker(w, cam, 16 / 9)
  cam.updateMatrixWorld()

  const z = effectiveZoom(cam, 720)
  assert.ok(z > 30 && z < 90, `expected crisp Roblox 3D effectiveZoom, got ${z}`)

  const front = projectWorld(w.pose.x, w.pose.y, GROUND + 0.5, v, cam)
  assert.equal(front.visible, true)
  assert.ok(front.x > 300 && front.x < 980, 'character projects near horizontal center')
  assert.ok(front.y > 100 && front.y < 680, 'character projects cleanly inside viewport')

  // Point far behind the camera must be culled (visible = false) so HUD labels never mirror upside-down.
  const behind = projectWorld(
    cam.position.x + Math.sin(w.azimuth) * 40,
    cam.position.z + Math.cos(w.azimuth) * 40,
    GROUND,
    v,
    cam,
  )
  assert.equal(behind.visible, false)

  // Moving walker via minimap/focus teleports cleanly across borders.
  const berlin = regions[nation.germany.capital]
  moveWalkerTo(w, berlin.x, berlin.y)
  assert.ok(Math.abs(w.pose.x - berlin.x) < 0.01)
  assert.ok(Math.abs(w.pose.y - berlin.y) < 0.01)
})


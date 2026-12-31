import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bindControls, viewState, locate, unproject } from './camera'
import { nation, regions } from '../atlas'
import { newWalk, bindWalk, stepWalker, walkTo } from './walk'
import { groundRegion } from './region-index'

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

test('movement and old camera shortcuts do not pan the map or change its input state', () => {
  inputHarness((win, canvas) => {
    const map = viewState()
    const off = bindControls(
      canvas,
      map,
      () => {},
      () => {},
      () => {},
    )
    const down = (code: string) =>
      win.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code }))
    for (const code of ['KeyM', 'KeyV', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft']) down(code)
    for (const code of ['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft']) assert.equal(down(code), false)
    assert.equal(map.keys.size, 0)
    down('KeyQ')
    assert.ok(map.keys.has('KeyQ'))
    win.dispatchEvent(new Event('blur'))
    assert.equal(map.keys.size, 0)
    off()
    down('KeyE')
    assert.equal(map.keys.size, 0)
  })
})

test('capital picks still resolve after a scaled canvas is dragged and zoomed', () => {
  inputHarness((_, canvas) => {
    const city = regions[nation.turkey.capital]
    const map = { ...viewState(), sw: 800, sh: 400, x: city.x, y: city.y }
    const picked: number[] = []
    const off = bindControls(
      canvas,
      map,
      (p) => picked.push(groundRegion(unproject(p, map))!),
      () => {},
      () => {},
    )
    pointer(canvas, 'down', 210, 120, 2)
    pointer(canvas, 'move', 243, 114, 2)
    pointer(canvas, 'up', 243, 114, 2)
    canvas.dispatchEvent(
      Object.assign(new Event('wheel'), { clientX: 224, clientY: 120, deltaMode: 0, deltaY: -240 }),
    )
    const point = locate(city.x, city.y, map)
    for (const id of [0, 4]) {
      pointer(canvas, 'down', 24 + point.x / 2, 20 + point.y / 2, 0, id)
      pointer(canvas, 'up', 24 + point.x / 2, 20 + point.y / 2, 0, id)
    }
    assert.deepEqual(picked, [city.id, city.id])
    off()
  })
})

test('right click on a scaled, rotated tactical board walks independently. Drag only pans', () => {
  inputHarness((win, canvas) => {
    const map = {
      ...viewState(),
      mode: 'play',
      sw: 800,
      sh: 400,
      zoom: 40,
      tx: 72,
      ty: 43,
      x: 72,
      y: 43,
      angle: 0.6,
      sin: Math.sin(0.6),
      cos: Math.cos(0.6),
      elevation: 0.78,
    }
    const w = newWalk(nation.turkey.capital)
    const fail = () => assert.fail('issued or cancelled an army order')
    const off = bindControls(
      canvas,
      map,
      fail,
      fail,
      () => {},
      (p) => walkTo(w, p.x, p.y),
    )
    const target = unproject({ x: 182, y: 150 }, map)
    pointer(canvas, 'down', 115, 95, 2)
    pointer(canvas, 'up', 115, 95, 2)
    assert.deepEqual([w.goal?.x, w.goal?.y], [target.x, target.y])
    const start = w.pose.x
    stepWalker(w, 1 / 60, map)
    assert.ok(w.pose.x < start && w.pose.x > target.x)
    for (let i = 0; i < 270; i++) stepWalker(w, 1 / 60, map)
    assert.equal(w.goal, undefined)
    assert.equal(w.pose.x, target.x)
    assert.equal(w.pose.y, target.y)
    pointer(canvas, 'down', 100, 120, 2)
    pointer(canvas, 'move', 150, 120, 2)
    pointer(canvas, 'up', 150, 120, 2)
    assert.ok(map.x !== 72)
    assert.equal(w.goal, undefined)
    off()
  })
})

test('perspective right tap is distinct from orbit, left selection, cancellation and lost capture', () => {
  inputHarness((_, canvas) => {
    const w = newWalk(nation.turkey.capital)
    const gestures: string[] = []
    const off = bindWalk(
      canvas,
      w,
      () => gestures.push('select'),
      (p) => gestures.push([p.x, p.y].join(',')),
    )
    pointer(canvas, 'down', 150, 72, 2)
    pointer(canvas, 'up', 150, 72, 2)
    pointer(canvas, 'down', 150, 72, 2)
    pointer(canvas, 'move', 210, 90, 2)
    pointer(canvas, 'move', 150, 72, 2)
    pointer(canvas, 'up', 150, 72, 2)
    assert.ok(w.orbit)
    pointer(canvas, 'down', 150, 72, 2)
    pointer(canvas, 'cancel', 150, 72, 2)
    pointer(canvas, 'up', 150, 72, 2)
    pointer(canvas, 'down', 150, 72)
    pointer(canvas, 'up', 150, 72)
    assert.deepEqual(gestures, ['252,104', 'select'])
    off()
    pointer(canvas, 'down', 150, 72, 2)
    pointer(canvas, 'up', 150, 72, 2)
    assert.equal(gestures.length, 2)
  })
})

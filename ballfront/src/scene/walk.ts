import { type PerspectiveCamera, Raycaster, type Vector2 } from 'three'
import { height, regions, width } from '../atlas'
import type { Point } from '../contract'
import { GROUND, resetOnInterrupt, type View } from './camera'
import { groundRegion, spawnWalker, walkStep } from './walkground'
import { Drive, movementCode } from './drive'
import type { WalkerPose } from './WalkerModel'

export const WALKER_SIZE = 3.5
export const WALK_SPEED = 17.2
export const RUN_SPEED = 30.4
export const OVERVIEW_DEPTH = 25
const DEFAULT_DISTANCE = 6.55
const EYE_DISTANCE = 2.15
const MIN_DISTANCE = 0.5
const MAX_DISTANCE = 260

// The map uses screen-space markers. Keep the player large without blocking
// whole provinces at the closest tactical zoom.
export const mapWalkerSize = (map: View) => Math.min(WALKER_SIZE, (map.sh * 0.4) / map.zoom)
export const viewDepth = (camera: PerspectiveCamera): number => camera.userData.viewDepth ?? DEFAULT_DISTANCE
export const firstPerson = (camera: PerspectiveCamera): boolean => !!camera.userData.firstPerson

const MAX_LOOK_UP = 1.35
const MAX_LOOK_DOWN = 1.37

export function overWater(p: Point) {
  const id = groundRegion(p)
  return id !== undefined && regions[id].terrain === 'sea'
}

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))
export function newWalk(capital: number) {
  const pose: WalkerPose = { ...spawnWalker(capital), yaw: 0, jump: 0, stride: 0, speed: 0, elevation: 0 }
  const drive = new Drive()
  const city = regions[capital]
  if (pose.y <= city.y || Math.abs(pose.x - city.x) > 1)
    pose.yaw = Math.atan2(pose.x - city.x, pose.y - city.y)
  return {
    pose,
    drive,
    keys: drive.held,
    stick: { x: 0, y: 0 },
    sprint: false,
    deckHeight: 0,
    recenter: false,
    vertical: 0,
    azimuth: pose.yaw,
    tilt: 0.225,
    distance: DEFAULT_DISTANCE,
    // Small, time-based damping keeps the orbit smooth on both touch and mouse.
    orbit: undefined as { azimuth: number; tilt: number; distance: number } | undefined,
  }
}
export type Walk = ReturnType<typeof newWalk>

export function stopWalk(w: Walk) {
  w.drive.clear()
  w.stick.x = w.stick.y = w.pose.speed = 0
  w.sprint = false
  w.orbit = undefined
}
export function jump(w: Walk) {
  if (!w.vertical && !w.pose.jump) w.vertical = 3.65
}

function orbitTarget(w: Walk) {
  return (w.orbit ??= { azimuth: w.azimuth, tilt: w.tilt, distance: w.distance })
}
export function zoomWalker(w: Walk, factor: number) {
  if (!Number.isFinite(factor) || factor <= 0) return
  const target = orbitTarget(w)
  target.distance = clamp(target.distance * factor, MIN_DISTANCE, MAX_DISTANCE)
}
function updateOrbit(w: Walk, dt: number, keyboard: number) {
  w.azimuth += keyboard
  const target = w.orbit
  if (!target) return
  target.azimuth += keyboard
  const turn = 1 - Math.exp(-dt * 38)
  w.azimuth += (target.azimuth - w.azimuth) * turn
  w.tilt += (target.tilt - w.tilt) * turn
  w.distance += (target.distance - w.distance) * (1 - Math.exp(-dt * 17))
  if (
    Math.abs(target.azimuth - w.azimuth) +
      Math.abs(target.tilt - w.tilt) +
      Math.abs(target.distance - w.distance) <
    1e-5
  ) {
    Object.assign(w, target)
    w.orbit = undefined
  }
}

export function stepWalker(w: Walk, delta: number, map?: View) {
  if (!(delta > 0)) return
  const dt = Math.min(0.1, delta)
  const { pose: p, drive, keys } = w
  if (!map) updateOrbit(w, dt, (Number(keys.has('KeyQ')) - Number(keys.has('KeyE'))) * dt * 2.1)
  const bearing = map?.angle ?? w.azimuth
  const moving = drive.sample(dt, w.stick, bearing)
  let motion = 0
  if (moving) {
    const run = w.sprint || keys.has('ShiftLeft') || keys.has('ShiftRight')
    const speed = run ? RUN_SPEED : WALK_SPEED
    const next = walkStep(p, drive.x * speed, drive.y * speed)
    const dx = next.x - p.x
    const dy = next.y - p.y
    const moved = Math.hypot(dx, dy)
    if (moved > 0) {
      p.x = next.x
      p.y = next.y
      const turn = Math.atan2(-dx, -dy) - p.yaw
      p.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 19))
      p.stride += moved * 0.82
      motion = Math.min(1, moved / (dt * WALK_SPEED))
    }
  }
  // Keep the ground still under a pending selection or drag.
  if (map && (moving || p.jump || w.vertical || w.recenter) && !map.drag) {
    if (w.recenter) map.tz = Math.max(map.tz, clamp(map.sh * 0.11, 32, 62))
    w.recenter = false
    // Project the feet above the army tray on short landscape screens.
    const clearance = clamp(w.deckHeight + 28 - map.sh / 2, 0, Math.max(0, map.sh / 2 - 92))
    const rise = (p.elevation * map.lift - clearance / map.tz) / map.elevation
    map.tx = p.x - rise * Math.sin(bearing)
    map.ty = p.y - rise * Math.cos(bearing)
  }
  p.speed += (motion - p.speed) * (1 - Math.exp(-dt * 17))
  if (w.vertical || p.jump) {
    p.jump = Math.max(0, p.jump + dt * (w.vertical - 6 * dt))
    w.vertical = p.jump ? w.vertical - 12 * dt : 0
  }
}

function smooth(low: number, high: number, x: number) {
  const t = clamp((x - low) / (high - low), 0, 1)
  return t * t * (3 - 2 * t)
}

// Dolly from eye level past the shoulder to an orbit, then gradually fit the
// theatre behind the player. The orbit doesn't change the underlying heading.
export function followWalker(w: Walk, camera: PerspectiveCamera, aspect: number) {
  const { pose: p, distance, azimuth } = w
  const eye = distance < EYE_DISTANCE
  const close = 1 - smooth(EYE_DISTANCE, DEFAULT_DISTANCE, distance)
  const wide = smooth(8, 95, distance)
  const overview = smooth(90, 235, distance)
  const elevation = clamp(w.tilt, -MAX_LOOK_UP, MAX_LOOK_DOWN)
  // Keep upward drags available even when the default view looks straight down.
  const overhead = 1.46 + (elevation - 0.225) * (elevation < 0.225 ? 1.78 : 0.084)
  const tilt = elevation + (overhead - elevation) * wide
  const framing = (0.033 + 0.026 * close) * (1 - wide)
  const shoulder = smooth(1, EYE_DISTANCE, distance) * close * 1.62
  const x = Math.sin(azimuth)
  const z = Math.cos(azimuth)
  const h =
    GROUND +
    WALKER_SIZE * (0.5 + 0.36 * close) +
    p.elevation * (0.86 + 0.14 * close) +
    p.jump * (0.35 + 0.65 * close)
  const floor = GROUND + 0.1
  const vertical = Math.sin(tilt)
  const orbit = eye ? distance * smooth(0.8, EYE_DISTANCE, distance) : distance
  const boom = vertical < 0 ? Math.min(orbit, (h - floor) / -vertical) : orbit
  const reach = Math.max(tilt < 0 && !eye ? 1.8 : 0, boom * Math.cos(tilt))
  const center = overview * smooth(0.25, 1.3, tilt)
  camera.position.set(
    p.x + (width / 2 - p.x) * center + x * reach + z * shoulder,
    Math.max(floor, h + vertical * boom),
    p.y + (height / 2 - p.y) * center + z * reach - x * shoulder,
  )
  camera.rotation.set(framing - tilt, azimuth, 0, 'YXZ')
  camera.userData.viewDepth = Math.max(MIN_DISTANCE, boom)
  camera.userData.firstPerson = eye
  // Continue zooming optically at the eyes. Move the near plane out in the
  // overview so country outlines don't flicker against the map surface.
  const zoom = Math.max(1, 1.32 / distance)
  const near = Math.max(0.055, (boom - 12) * 0.03)
  const far = Math.max(68, 3 * boom + 44)
  if (camera.aspect !== aspect || camera.zoom !== zoom || camera.near !== near || camera.far !== far) {
    camera.aspect = aspect
    camera.zoom = zoom
    camera.near = near
    camera.far = far
    camera.updateProjectionMatrix()
  }
  camera.updateMatrixWorld()
}
export function walkPoint(camera: PerspectiveCamera, ndc: Vector2) {
  const caster = new Raycaster()
  caster.setFromCamera(ndc, camera)
  const { origin, direction } = caster.ray
  if (direction.y > -0.01) return
  const at = (d: number) => ({ x: origin.x + d * direction.x, y: origin.z + d * direction.z })
  const d = (GROUND - origin.y) / direction.y
  const limit = Math.max(30, viewDepth(camera) * 2.25 + 9)
  if (d < 0 || d > limit) return
  const land = at(d)
  if (!overWater(land)) return land
  // The water is drawn at y=0, below the rim of the raised land mesh.
  const water = -origin.y / direction.y
  return water <= limit ? at(water) : undefined
}
export function bindWalk(
  canvas: HTMLCanvasElement,
  w: Walk,
  onTap: (point: Point, touch: boolean) => void,
) {
  const controller = new AbortController()
  const { signal } = controller
  const pointers = new Map<number, Point>()
  let start: Point | undefined
  let secondary = false
  canvas.tabIndex = 0
  canvas.style.touchAction = 'none'
  canvas.style.cursor = 'default'
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal })
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if ((e.button !== 0 && e.button !== 2) || pointers.size >= 2) return
      canvas.focus({ preventScroll: true })
      canvas.setPointerCapture(e.pointerId)
      const p = { x: e.clientX, y: e.clientY }
      pointers.set(e.pointerId, p)
      start = pointers.size === 1 ? p : undefined
      secondary = e.button === 2
      if (secondary) canvas.style.cursor = 'grabbing'
    },
    { signal },
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      const prev = pointers.get(e.pointerId)
      if (!prev) return
      const x = e.clientX,
        y = e.clientY
      const mouse = e.pointerType === 'mouse'
      if (start && Math.hypot(x - start.x, y - start.y) < (mouse ? 3 : 8)) return
      start = undefined
      if (pointers.size === 2) {
        const [a, b] = pointers.values()
        const other = prev === a ? b : a
        zoomWalker(
          w,
          Math.max(1, Math.hypot(prev.x - other.x, prev.y - other.y)) /
            Math.max(1, Math.hypot(x - other.x, y - other.y)),
        )
      } else if (!mouse || secondary) {
        const target = orbitTarget(w)
        // Forward is -Z at zero azimuth. Rightward motion turns toward +X.
        const sensitivity = mouse ? 0.0065 : 5.6 / Math.max(420, canvas.clientWidth)
        target.azimuth -= (x - prev.x) * sensitivity
        target.tilt = clamp(
          target.tilt + (y - prev.y) * (mouse ? 0.0045 : 1.8 / canvas.clientHeight),
          -MAX_LOOK_UP,
          MAX_LOOK_DOWN,
        )
      }
      prev.x = x
      prev.y = y
    },
    { signal },
  )
  const release = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return
    if (!pointers.size) canvas.style.cursor = 'default'
    const tap =
      start &&
      !secondary &&
      e.type === 'pointerup' &&
      e.button === 0 &&
      Math.hypot(e.clientX - start.x, e.clientY - start.y) < (e.pointerType === 'mouse' ? 3 : 8)
    start = undefined
    if (!tap) return
    const r = canvas.getBoundingClientRect()
    if (!r.width || !r.height) return
    const x = (e.clientX - r.left) / r.width,
      y = (e.clientY - r.top) / r.height
    if (x < 0 || x > 1 || y < 0 || y > 1) return
    const local = { x: x * canvas.clientWidth, y: y * canvas.clientHeight }
    // Only direct movement input can move the avatar. Taps belong to the map.
    onTap(local, e.pointerType !== 'mouse')
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(event, release, { signal })
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      zoomWalker(w, Math.exp(clamp(e.deltaY * (e.deltaMode ? 0.05 : 0.0022), -0.65, 0.65)))
    },
    { signal, passive: false },
  )
  const reset = () => {
    pointers.clear()
    start = undefined
    w.orbit = undefined
    canvas.style.cursor = 'default'
  }
  resetOnInterrupt(reset, signal)
  return () => {
    controller.abort()
    reset()
    canvas.style.cursor = ''
  }
}

// Only the character receives movement keys. Map panning uses pointer drag.
export function keyOwner(code: string, map?: View, walk?: Walk) {
  if (/^Key[WASD]$/.test(code)) return walk
  if (/^Key[QE]$/.test(code)) return map ?? walk
  if (/^Shift(Left|Right)$|^Space$/.test(code)) return walk
}

export function bindMovement(map?: View, walk?: Walk, following?: () => boolean, canvas?: HTMLCanvasElement) {
  const controller = new AbortController()
  const { signal } = controller
  const capture = { capture: true, signal }
  const reset = () => {
    map?.keys.clear()
    if (walk) stopWalk(walk)
  }
  const editing = (target: EventTarget | null) =>
    (target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false]),[aria-modal=true]')
  const down = (e: KeyboardEvent) => {
    if (editing(e.target) || document.hidden || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return
    const code = movementCode(e)
    if (code === 'Arrow') {
      e.preventDefault()
      return
    }
    const owner = keyOwner(code, following?.() ? undefined : map, walk)
    if (!owner) return
    const movement = /^Key[WASD]$/.test(code)
    if (e.defaultPrevented && !movement) return
    e.preventDefault()
    if (movement) e.stopPropagation()
    if (e.repeat && (!movement || !document.hasFocus?.())) return
    if (walk && owner === walk) {
      if (code === 'Space' && !walk.keys.has(code)) jump(walk)
      walk.drive.press(code, e.timeStamp)
    } else owner.keys.add(code)
  }
  const up = (e: KeyboardEvent) => {
    const code = movementCode(e)
    map?.keys.delete(code)
    walk?.drive.release(code, e.timeStamp)
  }
  window.addEventListener('keydown', down, capture)
  window.addEventListener('keyup', up, capture)
  window.addEventListener('focusin', (e) => {
    if (editing(e.target)) reset()
  }, capture)

  // In the site iframe a full-screen change or removing a focused button can
  // leave keyboard focus on the host body. Reclaim only a game movement key.
  const frame = window.frameElement
  const page = frame?.ownerDocument
  if (walk && canvas && frame?.closest('[data-ballfront-stage]') && page?.defaultView) {
    const host = page.defaultView
    host.addEventListener('keydown', (e) => {
      if (e.target !== page.body && e.target !== page.documentElement && e.target !== frame) return
      if (e.metaKey || e.altKey || e.ctrlKey || e.isComposing || document.hidden) return
      const code = movementCode(e)
      if (code === 'Arrow') return e.preventDefault()
      if (!/^Key[WASD]$/.test(code) || editing(document.activeElement)) return
      canvas.focus({ preventScroll: true })
      down(e)
    }, capture)
    host.addEventListener('keyup', up, capture)
    host.addEventListener('blur', reset, { signal })
  }
  resetOnInterrupt(reset, signal, () => {
    if (walk) {
      walk.stick.x = walk.stick.y = 0
      walk.sprint = false
    }
  })
  return () => {
    controller.abort()
    reset()
  }
}

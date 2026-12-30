import { type Camera, PerspectiveCamera, Raycaster, Vector3, type Vector2 } from 'three'
import { height, regions, width } from '../atlas'
import { seaDelta } from '../dateline'
import type { Point } from '../contract'
import { GROUND, locate, resetOnInterrupt, type View } from './camera'
import { groundRegion, spawnWalker, walkStep } from './walkground'
import { Drive, movementCode } from './drive'
import type { WalkerPose } from './WalkerModel'

export const WALKER_SIZE = 3.2
export const WALK_SPEED = 19.5
export const RUN_SPEED = 36.0
export const OVERVIEW_DEPTH = 25
const DEFAULT_DISTANCE = 12.2
const DEFAULT_TILT = 0.48
const EYE_DISTANCE = 2.15
const MIN_DISTANCE = 0.75
const MAX_DISTANCE = 190

// Keep the white character readable at every tactical zoom level without hiding provinces up close.
export const mapWalkerSize = (map: View) =>
  Math.max(0.75, Math.min(WALKER_SIZE, 44 / Math.max(map.zoom, 6), (map.sh * 0.34) / Math.max(map.zoom, 6)))
export const viewDepth = (camera: PerspectiveCamera): number => camera.userData.viewDepth ?? DEFAULT_DISTANCE
export const firstPerson = (camera: PerspectiveCamera): boolean => !!camera.userData.firstPerson

// Compute equivalent pixels-per-world-unit zoom for both PerspectiveCamera (Roblox 3D) and OrthographicCamera.
export function effectiveZoom(camera: Camera, viewportHeight: number): number {
  if (camera instanceof PerspectiveCamera) {
    const depth = Math.max(1.5, viewDepth(camera))
    const fovRad = (camera.fov * Math.PI) / 180
    return (Math.max(1, viewportHeight) / (2 * depth * Math.tan(fovRad * 0.5))) * camera.zoom
  }
  return Math.max(0.1, (camera as { zoom?: number }).zoom ?? 1)
}

const projectedVec = new Vector3()
const camForward = new Vector3()
const toPoint = new Vector3()

// Project a 3D world point (x, h, y) into 2D HUD canvas coordinates for either 3D Perspective or 2D Orthographic mode.
export function projectWorld(
  x: number,
  y: number,
  h: number,
  view: View,
  camera?: PerspectiveCamera,
): { x: number; y: number; scale: number; visible: boolean } {
  if (!camera) {
    const pt = locate(x, y, view, h)
    return { x: pt.x, y: pt.y, scale: view.zoom, visible: true }
  }
  projectedVec.set(x, h, y)
  camera.getWorldDirection(camForward)
  toPoint.subVectors(projectedVec, camera.position)
  const depth = toPoint.dot(camForward)
  if (depth <= camera.near + 0.08 || depth >= camera.far) {
    return { x: -9999, y: -9999, scale: 0, visible: false }
  }
  projectedVec.project(camera)
  if (projectedVec.z < -1 || projectedVec.z > 1) {
    return { x: -9999, y: -9999, scale: 0, visible: false }
  }
  const fovRad = (camera.fov * Math.PI) / 180
  const scale = (Math.max(1, view.sh) / (2 * depth * Math.tan(fovRad * 0.5))) * camera.zoom
  return {
    x: (projectedVec.x * 0.5 + 0.5) * view.sw,
    y: (-projectedVec.y * 0.5 + 0.5) * view.sh,
    scale,
    visible: true,
  }
}

const MAX_LOOK_UP = 0.25
const MAX_LOOK_DOWN = 1.42

export function overWater(p: Point) {
  const id = groundRegion(p)
  return id !== undefined && regions[id].terrain === 'sea'
}

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))

export function newWalk(capital: number) {
  const pose: WalkerPose = { ...spawnWalker(capital), yaw: 0, jump: 0, stride: 0, speed: 0, elevation: 0 }
  const drive = new Drive()
  const city = regions[capital]
  if (city && (pose.y <= city.y || Math.abs(pose.x - city.x) > 1))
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
    camX: pose.x,
    camY: pose.y,
    azimuth: pose.yaw,
    tilt: DEFAULT_TILT,
    distance: DEFAULT_DISTANCE,
    orbit: undefined as { azimuth: number; tilt: number; distance: number } | undefined,
  }
}
export type Walk = ReturnType<typeof newWalk>

export function moveWalkerTo(w: Walk, x: number, y: number) {
  w.pose.x = clamp(x, 1, width - 1)
  w.pose.y = clamp(y, 1, height - 1)
  w.camX = w.pose.x
  w.camY = w.pose.y
  w.pose.elevation = overWater(w.pose) ? -GROUND * 0.65 : 0
  w.pose.jump = 0
  w.vertical = 0
}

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
    // Scale walking speed gently with camera altitude so close-up feels natural and continent traversal feels snappy.
    const zoomScale = map
      ? clamp(28 / Math.max(map.zoom, 6), 0.75, 2.6)
      : clamp(w.distance / DEFAULT_DISTANCE, 0.65, 3.2)
    const speed = (run ? RUN_SPEED : WALK_SPEED) * zoomScale
    const next = walkStep(p, drive.x * speed, drive.y * speed)
    const dx = seaDelta(p.x, next.x)
    const dy = next.y - p.y
    const moved = Math.hypot(dx, dy)
    if (moved > 0) {
      p.x = next.x
      p.y = next.y
      const turn = Math.atan2(-dx, -dy) - p.yaw
      p.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 19))
      p.stride += moved * (0.82 / zoomScale)
      motion = Math.min(1, moved / (dt * WALK_SPEED * zoomScale))
    }
  }
  const water = overWater(p)
  const targetElevation = water ? -GROUND * 0.65 : 0
  p.elevation += (targetElevation - p.elevation) * (1 - Math.exp(-dt * 12))
  // Keep the tactical map smoothly centered on the walking white character while moving.
  if (map && (moving || p.jump || w.vertical || w.recenter) && !map.drag) {
    if (w.recenter) map.tz = Math.max(map.tz, clamp(map.sh * 0.11, 28, 60))
    w.recenter = false
    const clearance = clamp(w.deckHeight + 24 - map.sh / 2, 0, Math.max(0, map.sh / 2 - 92))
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

export function followWalker(w: Walk, camera: PerspectiveCamera, aspect: number, dt = 0) {
  const { pose: p, distance, azimuth } = w
  if (dt > 0) {
    const chase = 1 - Math.exp(-Math.min(0.1, dt) * 11)
    const dx = seaDelta(w.camX, p.x)
    w.camX = Math.abs(dx) > 12 ? p.x : w.camX + dx * chase
    w.camY = Math.abs(p.y - w.camY) > 12 ? p.y : w.camY + (p.y - w.camY) * chase
  } else {
    w.camX = p.x
    w.camY = p.y
  }
  const eye = distance < EYE_DISTANCE
  const close = 1 - smooth(EYE_DISTANCE, 8.5, distance)
  const wide = smooth(24, 115, distance)
  const overview = smooth(110, MAX_DISTANCE, distance)
  const elevation = clamp(w.tilt, -MAX_LOOK_UP, MAX_LOOK_DOWN)
  // Smoothly tilt from Roblox 3rd-person shoulder angle up toward high 3D grand-strategy angle on zoom-out.
  const highAngle = clamp(Math.max(elevation, 0.96), 0.72, 1.32)
  const tilt = elevation + (highAngle - elevation) * wide
  const framing = (0.04 + 0.025 * close) * (1 - wide)
  const shoulder = smooth(1, EYE_DISTANCE, distance) * close * 1.15
  const x = Math.sin(azimuth)
  const z = Math.cos(azimuth)
  const h =
    GROUND +
    WALKER_SIZE * (0.58 + 0.28 * close) +
    p.elevation * (0.86 + 0.14 * close) +
    p.jump * (0.35 + 0.65 * close)
  const floor = GROUND + 0.25
  const vertical = Math.sin(tilt)
  const orbit = eye ? distance * smooth(0.8, EYE_DISTANCE, distance) : distance
  const boom = vertical < 0 ? Math.min(orbit, (h - floor) / -vertical) : orbit
  const reach = Math.max(tilt < 0 && !eye ? 1.8 : 0, boom * Math.cos(tilt))
  const center = overview * 0.35
  camera.position.set(
    w.camX + (width / 2 - w.camX) * center + x * reach + z * shoulder,
    Math.max(floor, h + vertical * boom),
    w.camY + (height / 2 - w.camY) * center + z * reach - x * shoulder,
  )
  camera.rotation.set(framing - tilt, azimuth, 0, 'YXZ')
  camera.userData.viewDepth = Math.max(MIN_DISTANCE, boom)
  camera.userData.firstPerson = eye
  const zoom = Math.max(1, 1.32 / distance)
  const near = Math.max(0.08, (boom - 10) * 0.025)
  const far = Math.min(135, Math.max(60, boom * 3.5 + 28))
  if (camera.aspect !== aspect || camera.zoom !== zoom || camera.near !== near || camera.far !== far) {
    camera.aspect = aspect
    camera.zoom = zoom
    camera.near = near
    camera.far = far
    camera.updateProjectionMatrix()
  }
}

const ray = new Raycaster()
export function walkPoint(camera: PerspectiveCamera, ndc: Vector2): Point | undefined {
  ray.setFromCamera(ndc, camera)
  const dy = ray.ray.direction.y
  if (dy >= -1e-4) return
  const t = (GROUND - ray.ray.origin.y) / dy
  if (t <= 0) return
  return { x: ray.ray.origin.x + ray.ray.direction.x * t, y: ray.ray.origin.z + ray.ray.direction.z * t }
}

export function bindWalk(
  canvas: HTMLCanvasElement,
  w: Walk,
  onTap: (p: Point, touch: boolean) => void,
) {
  const controller = new AbortController()
  const { signal } = controller
  const pointers = new Map<number, Point>()
  let start: Point | undefined,
    secondary = false
  canvas.tabIndex = 0
  canvas.style.touchAction = 'none'
  canvas.addEventListener(
    'contextmenu',
    (e) => {
      e.preventDefault()
    },
    { signal },
  )
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if ((e.button !== 0 && e.button !== 2) || pointers.size >= 2) return
      canvas.focus({ preventScroll: true })
      canvas.setPointerCapture?.(e.pointerId)
      secondary = e.button === 2
      const p = { x: e.clientX, y: e.clientY }
      pointers.set(e.pointerId, p)
      start = pointers.size === 1 ? p : undefined
      if (secondary || e.pointerType !== 'mouse') canvas.style.cursor = 'grabbing'
    },
    { signal },
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      const prev = pointers.get(e.pointerId)
      if (!prev) return
      const x = e.clientX,
        y = e.clientY,
        mouse = e.pointerType === 'mouse'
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

export function keyOwner(code: string, map?: View, walk?: Walk) {
  if (/^Key[WASD]$/.test(code)) return walk
  if (/^Key[QE]$/.test(code)) return map ?? walk
  if (/^Shift(Left|Right)$|^Space$/.test(code)) return walk
}

function isTextInput(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el || typeof el.closest !== 'function') return false
  const tag = el.tagName
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type?.toLowerCase()
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'range'].includes(type)
  }
  return !!el.closest('[contenteditable]:not([contenteditable="false"])')
}

// Bulletproof WASD capture across both the game canvas and any parent Next.js iframe host.
export function bindMovement(
  map?: View,
  walk?: Walk,
  following?: () => boolean,
  canvas?: HTMLCanvasElement,
  isBlocked?: () => boolean,
) {
  const controller = new AbortController()
  const { signal } = controller
  const capture = { capture: true, signal }
  const reset = () => {
    map?.keys.clear()
    if (walk) stopWalk(walk)
  }
  const down = (e: KeyboardEvent) => {
    if (isBlocked?.() || isTextInput(e.target) || document.hidden || e.isComposing || e.ctrlKey || e.altKey || e.metaKey)
      return
    const code = movementCode(e)
    if (code === 'Arrow') {
      e.preventDefault()
      return
    }
    const owner = keyOwner(code, following?.() ? undefined : map, walk)
    if (!owner) return
    const movement = /^Key[WASD]$/.test(code) || code === 'Space' || /^Shift/.test(code)
    if (e.defaultPrevented && !movement) return
    // If a HUD button still has keyboard focus, blur it so Space/WASD never re-clicks UI buttons.
    if (movement && document.activeElement instanceof HTMLButtonElement) {
      document.activeElement.blur()
    }
    e.preventDefault()
    if (movement) e.stopPropagation()
    if (walk && owner === walk) {
      if (code === 'Space' && !walk.keys.has(code)) jump(walk)
      walk.drive.press(code, e.timeStamp)
    } else if (!e.repeat) {
      owner.keys.add(code)
    }
  }
  const up = (e: KeyboardEvent) => {
    const code = movementCode(e)
    map?.keys.delete(code)
    walk?.drive.release(code, e.timeStamp)
  }
  window.addEventListener('keydown', down, capture)
  window.addEventListener('keyup', up, capture)
  window.addEventListener(
    'focusin',
    (e) => {
      if (isTextInput(e.target)) reset()
    },
    capture,
  )

  // Recover keyboard input from the Next.js host page regardless of which non-input
  // element received focus (navbar links, wrapper sections, fullscreen toggles, etc.).
  try {
    const frame = window.frameElement
    const host = frame?.ownerDocument?.defaultView
    if (walk && host && host !== window) {
      host.addEventListener(
        'keydown',
        (e: KeyboardEvent) => {
          if (isBlocked?.() || isTextInput(e.target) || isTextInput(document.activeElement)) return
          if (e.metaKey || e.altKey || e.ctrlKey || e.isComposing || document.hidden) return
          const code = movementCode(e)
          if (code === 'Arrow') {
            e.preventDefault()
            return
          }
          if (!/^Key[WASD]$|^Space$|^Shift/.test(code)) return
          canvas?.focus?.({ preventScroll: true })
          down(e)
        },
        capture,
      )
      host.addEventListener('keyup', up, capture)
      host.addEventListener(
        'blur',
        () => {
          // Focusing the game iframe blurs the parent page; never wipe WASD while the iframe is active.
          if (typeof document.hasFocus === 'function' ? !document.hasFocus() : false) reset()
        },
        { signal },
      )
    }
  } catch {
    // Cross-origin embedding falls back cleanly to iframe-local window events.
  }

  // Keep WASD keys active across resize/fullscreen layout shifts; only clear touch stick on layout changes.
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

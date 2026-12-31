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
const DEFAULT_DISTANCE = 14.4
const DEFAULT_TILT = 0.685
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
// Scene/Forces prepare matrixWorldInverse once before projecting the frame.
// Calling getWorldDirection per unit would recompute and invert that matrix
// thousands of times while rendering the very same camera.
export function projectPerspective(
  x: number,
  y: number,
  h: number,
  view: View,
  camera: PerspectiveCamera,
  target: Point,
) {
  projectedVec.set(x, h, y).applyMatrix4(camera.matrixWorldInverse)
  const depth = -projectedVec.z
  if (depth > camera.near + 0.08 && depth < camera.far) {
    projectedVec.applyMatrix4(camera.projectionMatrix)
    if (projectedVec.z >= -1 && projectedVec.z <= 1) {
      target.x = (projectedVec.x * 0.5 + 0.5) * view.sw
      target.y = (-projectedVec.y * 0.5 + 0.5) * view.sh
      // PerspectiveCamera encodes zoom and vertical FOV in the Y scale.
      return (Math.max(1, view.sh) * camera.projectionMatrix.elements[5]) / (2 * depth)
    }
  }
  target.x = target.y = -9999
  return 0
}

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
  const point = { x: 0, y: 0, scale: 0, visible: false }
  point.scale = projectPerspective(x, y, h, view, camera, point)
  point.visible = point.scale > 0
  return point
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
    spin: 0,
    sprint: false,
    deckHeight: 0,
    recenter: false,
    vertical: 0,
    camX: pose.x,
    camY: pose.y,
    azimuth: 0,
    tilt: DEFAULT_TILT,
    distance: DEFAULT_DISTANCE,
    orbit: undefined as { azimuth: number; tilt: number; distance: number } | undefined,
    goal: undefined as { x: number; y: number; started: number } | undefined,
  }
}
export type Walk = ReturnType<typeof newWalk>

export function moveWalkerTo(w: Walk, x: number, y: number) {
  w.goal = undefined
  w.pose.x = clamp(x, 1, width - 1)
  w.pose.y = clamp(y, 1, height - 1)
  w.camX = w.pose.x
  w.camY = w.pose.y
  w.pose.elevation = overWater(w.pose) ? -GROUND * 0.65 : 0
  w.pose.jump = 0
  w.vertical = 0
}

// Smoothly walk/glide the 3D character & camera to a right-clicked world coordinate.
export function walkTo(w: Walk, x: number, y: number) {
  if (!(x >= 0 && x <= width && y >= 0 && y <= height)) return
  const dest = walkStep(w.pose, seaDelta(w.pose.x, x), y - w.pose.y)
  w.goal = { x: dest.x, y: dest.y, started: performance.now() }
}

export function stopWalk(w: Walk) {
  w.drive.clear()
  w.stick.x = w.stick.y = w.spin = w.pose.speed = 0
  w.sprint = false
  w.orbit = undefined
  w.goal = undefined
}

export function jump(w: Walk) {
  if (!w.vertical && !w.pose.jump) w.vertical = 3.65
}

function orbitTarget(w: Walk) {
  return (w.orbit ??= { azimuth: w.azimuth, tilt: w.tilt, distance: w.distance })
}

export function orbitWalker(w: Walk, dAzimuth: number, dTilt = 0) {
  const target = orbitTarget(w)
  target.azimuth += dAzimuth
  if (dTilt) target.tilt = clamp(target.tilt + dTilt, -MAX_LOOK_UP, MAX_LOOK_DOWN)
}

export function zoomWalker(w: Walk, factor: number) {
  if (!Number.isFinite(factor) || factor <= 0) return
  const target = orbitTarget(w)
  target.distance = clamp(target.distance * factor, MIN_DISTANCE, MAX_DISTANCE)
}

// Drag-pan across the 3D ground plane in camera-relative space so players can freely explore
// the entire 3D map with pure mouse dragging even if browser extensions hijack WASD keys.
export function panWalker(w: Walk, dx: number, dy: number, viewportHeight: number) {
  if (!dx && !dy) return
  w.goal = undefined
  const depth = Math.max(2.6, w.distance)
  const worldPerPx = (2 * depth * Math.tan((50 * Math.PI) / 360)) / Math.max(320, viewportHeight)
  const foreshorten = clamp(1 / Math.max(0.42, Math.sin(Math.max(0.32, w.tilt))), 1, 2.2)
  const sx = dx * worldPerPx * 1.15
  const sy = dy * worldPerPx * foreshorten * 1.15
  const cos = Math.cos(w.azimuth)
  const sin = Math.sin(w.azimuth)
  const moveX = -sx * cos - sy * sin
  const moveY = sx * sin - sy * cos
  const next = walkStep(w.pose, moveX, moveY)
  const stepDx = seaDelta(w.pose.x, next.x)
  const stepDy = next.y - w.pose.y
  const moved = Math.hypot(stepDx, stepDy)
  w.pose.x = next.x
  w.pose.y = next.y
  w.camX = next.x
  w.camY = next.y
  if (moved > 0.002) {
    const turn = Math.atan2(-stepDx, -stepDy) - w.pose.yaw
    w.pose.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * 0.25
    w.pose.stride += moved * 0.45
  }
  w.pose.elevation = overWater(w.pose) ? -GROUND * 0.65 : 0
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
  if (!map) updateOrbit(w, dt, (Number(keys.has('KeyQ')) - Number(keys.has('KeyE')) + w.spin) * dt * 2.1)
  const bearing = map?.angle ?? w.azimuth
  const moving = drive.sample(dt, w.stick, bearing)
  const zoomScale = map
    ? clamp(28 / Math.max(map.zoom, 6), 0.75, 2.6)
    : clamp(w.distance / DEFAULT_DISTANCE, 0.65, 3.2)
  let motion = 0
  let autoMoved = false
  if (moving) {
    w.goal = undefined
    const run = w.sprint || keys.has('ShiftLeft') || keys.has('ShiftRight')
    // Scale walking speed gently with camera altitude so close-up feels natural and continent traversal feels snappy.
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
  } else if (w.goal) {
    const gx = seaDelta(p.x, w.goal.x)
    const gy = w.goal.y - p.y
    const dist = Math.hypot(gx, gy)
    const speed = (dist > 2.4 ? RUN_SPEED * 0.92 : WALK_SPEED * 1.1) * zoomScale
    const stepLen = speed * dt
    if (dist <= Math.max(0.16, stepLen)) {
      p.x = w.goal.x
      p.y = w.goal.y
      w.goal = undefined
      autoMoved = true
      motion = 0.22
    } else {
      const next = walkStep(p, (gx / dist) * stepLen, (gy / dist) * stepLen)
      const dx = seaDelta(p.x, next.x)
      const dy = next.y - p.y
      const moved = Math.hypot(dx, dy)
      if (moved > 1e-5) {
        p.x = next.x
        p.y = next.y
        const turn = Math.atan2(-dx, -dy) - p.yaw
        p.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 18))
        p.stride += moved * (0.82 / zoomScale)
        motion = Math.min(1, moved / (dt * WALK_SPEED * zoomScale))
        autoMoved = true
      } else {
        w.goal = undefined
      }
    }
  }
  const water = overWater(p)
  const targetElevation = water ? -GROUND * 0.65 : 0
  p.elevation += (targetElevation - p.elevation) * (1 - Math.exp(-dt * 12))
  // Keep the tactical map smoothly centered on the walking white character while moving.
  if (map && (moving || autoMoved || p.jump || w.vertical || w.recenter) && !map.drag) {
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

export function followWalker(
  w: Walk,
  camera: PerspectiveCamera,
  aspect: number,
  dt = 0,
  avatarVisible = true,
) {
  const { pose: p, azimuth } = w
  const distance = avatarVisible ? w.distance : Math.max(4.5, w.distance)
  if (dt > 0) {
    const chase = 1 - Math.exp(-Math.min(0.1, dt) * 11)
    const dx = seaDelta(w.camX, p.x)
    w.camX = Math.abs(p.x - w.camX) > 12 ? p.x : w.camX + dx * chase
    w.camY = Math.abs(p.y - w.camY) > 12 ? p.y : w.camY + (p.y - w.camY) * chase
  } else {
    w.camX = p.x
    w.camY = p.y
  }
  const eye = avatarVisible && distance < EYE_DISTANCE
  const close = avatarVisible ? 1 - smooth(EYE_DISTANCE, 8.5, distance) : 0
  const wide = smooth(24, 115, distance)
  const overview = smooth(110, MAX_DISTANCE, distance)
  const minTilt = avatarVisible ? -MAX_LOOK_UP : 0.24
  const elevation = clamp(avatarVisible ? w.tilt : Math.max(w.tilt, 0.56), minTilt, MAX_LOOK_DOWN)
  // Smoothly tilt from Roblox 3rd-person shoulder angle up toward high 3D grand-strategy angle on zoom-out.
  const highAngle = clamp(Math.max(elevation, 0.96), 0.72, 1.32)
  const tilt = elevation + (highAngle - elevation) * wide
  const framing = avatarVisible ? (0.04 + 0.025 * close) * (1 - wide) : 0
  const shoulder = avatarVisible ? smooth(1, EYE_DISTANCE, distance) * close * 1.15 : 0
  const x = Math.sin(azimuth)
  const z = Math.cos(azimuth)
  const h = avatarVisible
    ? GROUND +
      WALKER_SIZE * (0.58 + 0.28 * close) +
      p.elevation * (0.86 + 0.14 * close) +
      p.jump * (0.35 + 0.65 * close)
    : GROUND + 0.65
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
  const far = Math.min(340, Math.max(95, boom * 3.8 + 42))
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
  const at = (d: number) => ({
    x: ray.ray.origin.x + ray.ray.direction.x * d,
    y: ray.ray.origin.z + ray.ray.direction.z * d,
  })
  const ground = at(t)
  // Water is drawn at y=0. Projecting it onto the raised land plane makes
  // distant right-clicks fall short, especially when looking at the horizon.
  const distance = overWater(ground) ? -ray.ray.origin.y / dy : t
  const depth = distance * ray.ray.direction.dot(camera.getWorldDirection(camForward))
  if (depth > camera.far || depth < camera.near) return
  return distance === t ? ground : at(distance)
}

export function bindWalk(
  canvas: HTMLCanvasElement,
  w: Walk,
  onTap: (p: Point, touch: boolean) => void,
  onRightTap?: (p: Point) => void,
) {
  const controller = new AbortController()
  const { signal } = controller
  const pointers = new Map<number, Point>()
  let start: Point | undefined,
    orbiting = false,
    button = -1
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
      if ((e.button !== 0 && e.button !== 1 && e.button !== 2) || pointers.size >= 2) return
      if (e.button === 1) e.preventDefault()
      canvas.focus({ preventScroll: true })
      canvas.setPointerCapture?.(e.pointerId)
      orbiting = e.button === 2 || e.button === 1
      const p = { x: e.clientX, y: e.clientY }
      pointers.set(e.pointerId, p)
      if (pointers.size === 1) {
        start = p
        button = e.button
      } else {
        start = undefined
        button = -1
      }
      if (e.button === 1 || e.pointerType !== 'mouse') canvas.style.cursor = 'grabbing'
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
      if (start && Math.hypot(x - start.x, y - start.y) < (mouse ? 5 : 8)) return
      start = undefined
      if (pointers.size === 2) {
        const [a, b] = pointers.values()
        const other = prev === a ? b : a
        zoomWalker(
          w,
          Math.max(1, Math.hypot(prev.x - other.x, prev.y - other.y)) /
            Math.max(1, Math.hypot(x - other.x, y - other.y)),
        )
      } else if (!mouse || orbiting) {
        canvas.style.cursor = 'grabbing'
        const target = orbitTarget(w)
        const sensitivity = mouse ? 0.0065 : 5.6 / Math.max(420, canvas.clientWidth)
        target.azimuth -= (x - prev.x) * sensitivity
        target.tilt = clamp(
          target.tilt + (y - prev.y) * (mouse ? 0.0045 : 1.8 / canvas.clientHeight),
          -MAX_LOOK_UP,
          MAX_LOOK_DOWN,
        )
      } else {
        // Left-click drag smoothly pans across the 3D world with zero keyboard needed.
        canvas.style.cursor = 'grabbing'
        panWalker(w, x - prev.x, y - prev.y, canvas.clientHeight)
      }
      prev.x = x
      prev.y = y
    },
    { signal },
  )
  const release = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return
    if (!pointers.size) canvas.style.cursor = 'default'
    const shortClick =
      !!start &&
      e.type === 'pointerup' &&
      Math.hypot(e.clientX - start.x, e.clientY - start.y) < (e.pointerType === 'mouse' ? 5 : 8)
    const clickedButton = button
    start = undefined
    button = -1
    if (!shortClick) return
    const r = canvas.getBoundingClientRect()
    if (!r.width || !r.height) return
    const x = (e.clientX - r.left) / r.width,
      y = (e.clientY - r.top) / r.height
    if (x < 0 || x > 1 || y < 0 || y > 1) return
    const local = { x: x * canvas.clientWidth, y: y * canvas.clientHeight }
    if (clickedButton === 0 && e.button === 0) onTap(local, e.pointerType !== 'mouse')
    else if (clickedButton === 2 && e.button === 2) onRightTap?.(local)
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
    orbiting = false
    button = -1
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

type KeyBridgePayload = {
  type: 'ballfront:key'
  phase: 'down' | 'up'
  code?: string
  key?: string
  keyCode?: number
  repeat?: boolean
  timeStamp?: number
}

// Bulletproof WASD + Arrow key capture across iframe document, window, parent Next.js host, and postMessage bridge.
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
  let seenDown: Event | undefined
  let seenUp: Event | undefined
  const reset = () => {
    map?.keys.clear()
    if (walk) stopWalk(walk)
  }
  const focusGame = () => {
    try {
      ;(window.frameElement as HTMLElement | null)?.focus?.({ preventScroll: true })
    } catch {
      /* ignore cross-origin */
    }
    try {
      window.focus?.()
    } catch {
      /* ignore */
    }
    canvas?.focus?.({ preventScroll: true })
  }
  const applyDown = (code: string, timeStamp: number, repeat: boolean, defaultPrevented: boolean) => {
    const owner = keyOwner(code, following?.() ? undefined : map, walk)
    if (!owner) return false
    const movement = /^Key[WASDQE]$/.test(code) || code === 'Space' || /^Shift/.test(code)
    if (defaultPrevented && !movement) return false
    if (movement && document.activeElement instanceof HTMLButtonElement) {
      document.activeElement.blur()
    }
    if (walk && owner === walk) {
      if (code === 'Space' && !walk.keys.has(code)) jump(walk)
      walk.drive.press(code, timeStamp)
    } else if (!repeat) {
      owner.keys.add(code)
    }
    return movement
  }
  const applyUp = (code: string, timeStamp: number) => {
    map?.keys.delete(code)
    walk?.drive.release(code, timeStamp)
  }
  const down = (e: KeyboardEvent) => {
    if (e === seenDown) return
    if (
      isBlocked?.() ||
      isTextInput(e.target) ||
      document.hidden ||
      e.isComposing ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey
    )
      return
    const code = movementCode(e)
    const handled = applyDown(code, e.timeStamp || performance.now(), !!e.repeat, !!e.defaultPrevented)
    if (!handled) return
    seenDown = e
    e.preventDefault()
    if (/^Key[WASD]$|^Space$|^Shift/.test(code)) e.stopPropagation()
  }
  const up = (e: KeyboardEvent) => {
    if (e === seenUp) return
    seenUp = e
    applyUp(movementCode(e), e.timeStamp || performance.now())
  }
  window.addEventListener('keydown', down, capture)
  window.addEventListener('keyup', up, capture)
  document.addEventListener('keydown', down, capture)
  document.addEventListener('keyup', up, capture)
  window.addEventListener(
    'focusin',
    (e) => {
      if (isTextInput(e.target)) reset()
    },
    capture,
  )

  // Same-origin postMessage bridge from Next.js host page for browsers that withhold direct parent-window listeners.
  window.addEventListener(
    'message',
    (e: MessageEvent<KeyBridgePayload>) => {
      const origin = window.location?.origin
      if (origin && e.origin && e.origin !== origin) return
      const data = e.data
      if (!data || data.type !== 'ballfront:key') return
      if (isBlocked?.() || document.hidden || isTextInput(document.activeElement)) return
      const code = movementCode({
        code: data.code ?? '',
        key: data.key ?? '',
        keyCode: data.keyCode ?? 0,
      })
      const ts = typeof data.timeStamp === 'number' && data.timeStamp > 0 ? data.timeStamp : performance.now()
      if (data.phase === 'down') {
        if (applyDown(code, ts, !!data.repeat, false)) focusGame()
      } else if (data.phase === 'up') {
        applyUp(code, ts)
      }
    },
    { signal },
  )

  // Recover keyboard input from the Next.js host page regardless of which non-input
  // element received focus (navbar links, wrapper sections, fullscreen toggles, etc.).
  try {
    const frame = window.frameElement
    const hostDoc = frame?.ownerDocument
    const host = hostDoc?.defaultView
    if (walk && host && host !== window) {
      const hostDown = (e: KeyboardEvent) => {
        if (e === seenDown) return
        if (isBlocked?.() || isTextInput(e.target) || isTextInput(document.activeElement)) return
        if (e.metaKey || e.altKey || e.ctrlKey || e.isComposing || document.hidden) return
        const code = movementCode(e)
        if (!/^Key[WASDQE]$|^Space$|^Shift/.test(code)) return
        focusGame()
        down(e)
      }
      host.addEventListener('keydown', hostDown, capture)
      host.addEventListener('keyup', up, capture)
      hostDoc?.addEventListener?.('keydown', hostDown, capture)
      hostDoc?.addEventListener?.('keyup', up, capture)
      host.addEventListener(
        'blur',
        () => {
          // Focusing the game iframe blurs the parent page; never wipe movement while the iframe is active.
          if (typeof document.hasFocus === 'function' ? !document.hasFocus() : false) reset()
        },
        { signal },
      )
    }
  } catch {
    // Cross-origin embedding falls back cleanly to iframe-local window events.
  }

  // Keep WASD/Arrow keys active across resize/fullscreen layout shifts; only clear touch/pad hold on layout changes.
  resetOnInterrupt(reset, signal, () => {
    if (walk) {
      walk.stick.x = walk.stick.y = walk.spin = 0
      walk.sprint = false
    }
  })
  return () => {
    controller.abort()
    reset()
  }
}

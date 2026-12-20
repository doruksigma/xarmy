import { PerspectiveCamera, Raycaster, Vector2 } from 'three'
import { regions } from '../atlas'
import type { Point } from '../contract'
import { GROUND, resetOnInterrupt, type View } from './camera'
import { groundRegion, spawnWalker, walkStep } from './walkground'
import type { WalkerPose } from './WalkerModel'

export const WALKER_SIZE = 1.4
export const WALK_SPEED = 4.3
export const RUN_SPEED = 7.6
const MAX_LOOK_UP = 1.35
const MAX_LOOK_DOWN = 1.37

export function overWater(p: Point) {
  const id = groundRegion(p)
  return id !== undefined && regions[id].terrain === 'sea'
}

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))
export function newWalk(capital: number) {
  const pose: WalkerPose = { ...spawnWalker(capital), yaw: 0, jump: 0, stride: 0, speed: 0, elevation: 0 }
  const city = regions[capital]
  if (pose.y <= city.y || Math.abs(pose.x - city.x) > 1)
    pose.yaw = Math.atan2(pose.x - city.x, pose.y - city.y)
  return {
    pose,
    keys: new Set<string>(),
    stick: { x: 0, y: 0 },
    sprint: false,
    deckHeight: 0,
    recenter: false,
    destination: undefined as Point | undefined,
    vertical: 0,
    azimuth: pose.yaw,
    tilt: 0.225,
    distance: 3.45,
    // Small, time-based damping keeps the orbit smooth on both touch and mouse.
    orbit: undefined as { azimuth: number; tilt: number; distance: number } | undefined,
  }
}
export type Walk = ReturnType<typeof newWalk>

export function stopWalk(w: Walk) {
  w.keys.clear()
  w.stick.x = w.stick.y = w.pose.speed = 0
  w.sprint = false
  w.destination = undefined
  w.orbit = undefined
}
export function jump(w: Walk) {
  if (!w.vertical && !w.pose.jump) w.vertical = 3.65
}

function orbitTarget(w: Walk) {
  return (w.orbit ??= { azimuth: w.azimuth, tilt: w.tilt, distance: w.distance })
}
export function zoomWalker(w: Walk, factor: number) {
  const target = orbitTarget(w)
  target.distance = clamp(target.distance * factor, 2.4, 9)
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
  const dt = Math.min(0.1, delta)
  const held = (code: string, alt?: string) => +(w.keys.has(code) || (!!alt && w.keys.has(alt)))
  const p = w.pose
  if (!map) updateOrbit(w, dt, (held('KeyQ') - held('KeyE')) * dt * 2.1)
  const side = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft') + w.stick.x
  const back = held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp') + w.stick.y
  // The perspective orbit and strategic map can have different headings.
  const bearing = map?.angle ?? w.azimuth
  const sin = Math.sin(bearing),
    cos = Math.cos(bearing)
  let dx = side * cos + back * sin,
    dy = back * cos - side * sin
  let distance = Math.hypot(dx, dy)
  const speed = w.sprint || held('ShiftLeft', 'ShiftRight') ? RUN_SPEED : WALK_SPEED
  let travel = dt * speed * Math.min(1, distance)
  if (distance) w.destination = undefined
  else if (w.destination) {
    dx = w.destination.x - p.x
    dy = w.destination.y - p.y
    distance = Math.hypot(dx, dy)
    travel = Math.min(distance, dt * speed)
    if (distance <= travel) w.destination = undefined
  }
  let motion = 0
  if (travel > 0) {
    const next = walkStep(p, (dx * travel) / distance, (dy * travel) / distance)
    const x = next.x - p.x,
      y = next.y - p.y
    const moved = Math.hypot(x, y)
    if (moved < 0.0001 || x * dx + y * dy <= 0) w.destination = undefined
    if (moved > 0.0001) {
      const turn = Math.atan2(-x, -y) - p.yaw
      p.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-dt * 19))
      p.stride += moved * 3.1
      p.x = next.x
      p.y = next.y
      motion = Math.min(1, moved / (dt * WALK_SPEED))
    }
  }
  // Follow only direct movement. A map drag, a pending tap or deliberate
  // arrow-key pan takes priority so the ground cannot shift under an order.
  if (
    map &&
    (distance || p.jump || w.vertical || w.recenter) &&
    !map.drag &&
    !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((k) => map.keys.has(k))
  ) {
    map.tz = Math.max(map.tz, clamp(map.sh * 0.11, 32, 62))
    w.recenter = false
    // Project the feet above the army tray on short landscape screens.
    const clearance = clamp(w.deckHeight + 28 - map.sh / 2, 0, Math.max(0, map.sh / 2 - 92))
    const rise = (p.elevation * map.lift - clearance / map.tz) / map.elevation
    map.tx = p.x - rise * sin
    map.ty = p.y - rise * cos
  }
  p.speed += (motion - p.speed) * (1 - Math.exp(-dt * 17))
  if (w.vertical || p.jump) {
    p.jump = Math.max(0, p.jump + dt * (w.vertical - 6 * dt))
    w.vertical = p.jump ? w.vertical - 12 * dt : 0
  }
}

// The camera orbits the walker, independently of the last direction of travel.
// A shallow jump follow keeps the horizon stable and the feet in frame.
export function followWalker(w: Walk, camera: PerspectiveCamera, aspect: number) {
  if (camera.aspect !== aspect) {
    camera.aspect = aspect
    camera.updateProjectionMatrix()
  }
  const { pose: p, distance, azimuth } = w
  // Let the viewing direction keep pitching up after the camera reaches
  // the surface. Retract the orbit smoothly instead of going underground.
  const tilt = clamp(w.tilt, -MAX_LOOK_UP, MAX_LOOK_DOWN)
  const x = Math.sin(azimuth),
    z = Math.cos(azimuth)
  const h = GROUND + WALKER_SIZE * 0.5 + p.elevation * 0.86 + p.jump * 0.35
  const floor = GROUND + 0.1
  const vertical = Math.sin(tilt)
  const boom = vertical < 0 ? Math.min(distance, (h - floor) / -vertical) : distance
  const reach = Math.max(tilt < 0 ? 1.28 : 0, boom * Math.cos(tilt))
  camera.position.set(p.x + x * reach, Math.max(floor, h + vertical * distance), p.y + z * reach)
  const framing = 0.08 - Math.max(0, 3.45 - distance) * 0.065
  camera.rotation.set(framing - tilt, azimuth, 0, 'YXZ')
  camera.updateMatrixWorld()
}
export function walkPoint(camera: PerspectiveCamera, ndc: Vector2) {
  const caster = new Raycaster()
  caster.setFromCamera(ndc, camera)
  const { origin, direction } = caster.ray
  if (direction.y > -0.01) return
  const at = (d: number) => ({ x: origin.x + d * direction.x, y: origin.z + d * direction.z })
  const d = (GROUND - origin.y) / direction.y
  if (d < 0 || d > 30) return
  const land = at(d)
  if (!overWater(land)) return land
  // The water is drawn at y=0, below the rim of the raised land mesh.
  const water = -origin.y / direction.y
  return water <= 30 ? at(water) : undefined
}
export function walkTarget(camera: PerspectiveCamera, ndc: Vector2) {
  const p = walkPoint(camera, ndc)
  if (!p) return
  const id = groundRegion(p)
  if (id !== undefined) return p
}

export function bindWalk(
  canvas: HTMLCanvasElement,
  w: Walk,
  camera: PerspectiveCamera,
  onTap?: (point: Point, touch: boolean) => boolean,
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
    if (onTap?.(local, e.pointerType !== 'mouse')) return
    w.destination = walkTarget(camera, new Vector2(2 * x - 1, 1 - 2 * y))
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(event, release, { signal })
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      zoomWalker(w, Math.exp(clamp(e.deltaY * (e.deltaMode ? 0.03 : 0.0015), -0.4, 0.4)))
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

// Give each key exactly one owner. In the country picker both sets of
// movement keys pan. In a match WASD always belongs to the character.
export function keyOwner(code: string, map?: View, walk?: Walk) {
  if (/^Key[WASD]$/.test(code)) return walk ?? map
  if (/^Key[QE]$|^Arrow(Up|Down|Left|Right)$/.test(code)) return map ?? walk
  if (/^Shift(Left|Right)$|^Space$/.test(code)) return walk
}

export function bindMovement(map?: View, walk?: Walk, following?: () => boolean) {
  const controller = new AbortController()
  const { signal } = controller
  const reset = () => {
    map?.keys.clear()
    if (walk) stopWalk(walk)
  }
  const editing = (target: EventTarget | null) =>
    (target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable=true],[aria-modal=true]')
  window.addEventListener(
    'focusin',
    (e) => {
      if (editing(e.target)) reset()
    },
    { signal },
  )
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.defaultPrevented || editing(e.target) || e.ctrlKey || e.altKey || e.metaKey) return
      const owner = keyOwner(e.code, following?.() ? undefined : map, walk)
      if (!owner) return
      e.preventDefault()
      if (e.repeat) return
      if (e.code === 'Space' && walk) jump(walk)
      owner.keys.add(e.code)
    },
    { signal },
  )
  // A camera switch can happen while a key is held. Release the original
  // owner too, without cancelling WASD when switching to the map.
  window.addEventListener(
    'keyup',
    (e) => {
      map?.keys.delete(e.code)
      walk?.keys.delete(e.code)
    },
    { signal },
  )
  resetOnInterrupt(reset, signal)
  return () => {
    controller.abort()
    reset()
  }
}

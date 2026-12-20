import { PerspectiveCamera, Raycaster, Vector2 } from 'three'
import { regions } from '../atlas'
import type { Point } from '../contract'
import { GROUND } from './camera'
import { groundRegion, spawnWalker, walkStep } from './walkground'
import type { WalkerPose } from './WalkerModel'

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
    destination: undefined as Point | undefined,
    vertical: 0,
    azimuth: pose.yaw,
    tilt: 0.38,
    distance: 4.15,
  }
}
export type Walk = ReturnType<typeof newWalk>

export function stopWalk(w: Walk) {
  w.keys.clear()
  w.stick.x = w.stick.y = w.pose.speed = 0
  w.sprint = false
  w.destination = undefined
}
export function jump(w: Walk) {
  if (!w.vertical && !w.pose.jump) w.vertical = 3.65
}

export function stepWalker(w: Walk, delta: number) {
  const dt = Math.min(0.1, delta)
  const held = (code: string, alt?: string) => +(w.keys.has(code) || (!!alt && w.keys.has(alt)))
  const p = w.pose
  w.azimuth += (held('KeyQ') - held('KeyE')) * dt * 2.1
  const side = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft') + w.stick.x
  const back = held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp') + w.stick.y
  const sin = Math.sin(w.azimuth),
    cos = Math.cos(w.azimuth)
  let dx = side * cos + back * sin,
    dy = back * cos - side * sin
  let distance = Math.hypot(dx, dy)
  const speed = w.sprint || held('ShiftLeft', 'ShiftRight') ? 3.8 : 2.15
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
      p.stride += moved * 6.2
      p.x = next.x
      p.y = next.y
      motion = Math.min(1, moved / (dt * 2.15))
    }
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
  const { pose: p, tilt, distance, azimuth } = w
  const x = Math.sin(azimuth),
    z = Math.cos(azimuth)
  const h = GROUND + 0.5 + p.elevation * 0.7 + p.jump * 0.35
  const reach = distance * Math.cos(tilt)
  camera.position.set(p.x + x * reach, h + distance * Math.sin(tilt), p.y + z * reach)
  camera.lookAt(p.x, h, p.y)
  // Frame the character slightly below center to expose more of the route ahead.
  camera.rotateX(0.1)
  camera.updateMatrixWorld()
}
export function walkTarget(camera: PerspectiveCamera, ndc: Vector2) {
  const caster = new Raycaster()
  caster.setFromCamera(ndc, camera)
  const { origin, direction } = caster.ray
  if (direction.y > -0.01) return
  const d = (GROUND - origin.y) / direction.y
  if (d > 30) return
  const p = { x: origin.x + d * direction.x, y: origin.z + d * direction.z }
  const id = groundRegion(p)
  if (id !== undefined && regions[id].terrain !== 'sea') return p
}

export function bindWalk(canvas: HTMLCanvasElement, w: Walk, camera: PerspectiveCamera) {
  const controller = new AbortController()
  const { signal } = controller
  const fingers = new Map<number, Point>()
  let start: Point | undefined
  const scale = (factor: number) => {
    w.distance = clamp(w.distance * factor, 2.4, 9)
  }
  canvas.tabIndex = 0
  canvas.style.touchAction = 'none'
  canvas.style.cursor = 'grab'
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal })
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button === 2) w.destination = undefined
      if (e.button !== 0 || fingers.size >= 2) return
      canvas.focus({ preventScroll: true })
      canvas.setPointerCapture(e.pointerId)
      const p = { x: e.clientX, y: e.clientY }
      fingers.set(e.pointerId, p)
      start = fingers.size === 1 ? p : undefined
      canvas.style.cursor = 'grabbing'
    },
    { signal },
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      const prev = fingers.get(e.pointerId)
      if (!prev) return
      const x = e.clientX,
        y = e.clientY
      if (start && Math.hypot(x - start.x, y - start.y) < (e.pointerType === 'mouse' ? 4 : 9)) return
      start = undefined
      if (fingers.size === 2) {
        const [a, b] = fingers.values()
        const other = prev === a ? b : a
        scale(
          Math.hypot(prev.x - other.x, prev.y - other.y) / Math.max(1, Math.hypot(x - other.x, y - other.y)),
        )
      } else {
        w.azimuth += ((x - prev.x) * 5) / Math.max(400, canvas.clientWidth)
        w.tilt = clamp(w.tilt - ((y - prev.y) * 2) / canvas.clientHeight, 0.16, 1.35)
      }
      fingers.set(e.pointerId, { x, y })
    },
    { signal },
  )
  const release = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return
    if (!fingers.size) canvas.style.cursor = 'grab'
    if (start && e.type === 'pointerup') {
      const r = canvas.getBoundingClientRect()
      const ndc = new Vector2(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        1 - ((e.clientY - r.top) / r.height) * 2,
      )
      w.destination = walkTarget(camera, ndc)
    }
    start = undefined
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(event, release, { signal })
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      scale(Math.exp(clamp(e.deltaY * (e.deltaMode ? 0.03 : 0.0015), -0.4, 0.4)))
    },
    { signal, passive: false },
  )
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        (e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable=true]') ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey
      )
        return
      if (!/^Key[WASDQE]$|^Arrow|^Shift|^Space$/.test(e.code)) return
      e.preventDefault()
      if (e.code === 'Space' && !e.repeat) jump(w)
      w.keys.add(e.code)
    },
    { signal },
  )
  window.addEventListener('keyup', (e) => w.keys.delete(e.code), { signal })
  const reset = () => {
    fingers.clear()
    start = undefined
    canvas.style.cursor = 'grab'
    stopWalk(w)
  }
  window.addEventListener('blur', reset, { signal })
  document.addEventListener('visibilitychange', reset, { signal })
  return () => {
    controller.abort()
    reset()
    canvas.style.cursor = ''
  }
}

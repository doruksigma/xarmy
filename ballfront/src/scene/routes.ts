import { Matrix4, type PerspectiveCamera } from 'three'
import { regions } from '../atlas'
import type { Game, Point, Unit } from '../contract'
import { groundSpeed } from '../ground-front'
import { landWaypoints, travelTime } from '../ground-routes'
import { locate, type View } from './camera'
import { isLand, type Pose } from './spacing'

type CameraView = {
  camera: PerspectiveCamera
  width: number
  height: number
  models: Set<number>
  badges?: Map<Pose, Point & { half: number }>
}
type ScreenPoint = Point & { depth: number }
type Batch = { lines: number[]; arrows: number[] }
const projection = new Matrix4()
const estimates = new WeakMap<readonly Point[], Point & { count: number; distance: number }>()

// landWaypoints already shares its itinerary between camera frames. Keep the
// terrain-adjusted distance next to it, but refresh when a step is consumed.
function remaining(steps: readonly Point[], u: Unit) {
  const saved = estimates.get(steps)
  if (saved && saved.x === u.x && saved.y === u.y && saved.count === steps.length) return saved.distance
  const distance = travelTime(u, 1)
  estimates.set(steps, { x: u.x, y: u.y, count: steps.length, distance })
  return distance
}

// Keep depth until each segment has been clipped. A route may cross the screen
// without either end in view, or pass behind the shoulder camera on a turn.
function projector(view: View | CameraView) {
  if (!('camera' in view)) return (p: Point, h: number) => ({ ...locate(p.x, p.y, view, h), depth: 1 })
  const { camera, width, height } = view
  const m = projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements
  return (p: Point, h: number) => {
    const depth = m[3] * p.x + m[7] * h + m[11] * p.y + m[15]
    return {
      x: (width * (depth + m[0] * p.x + m[4] * h + m[8] * p.y + m[12])) / 2,
      y: (height * (depth - m[1] * p.x - m[5] * h - m[9] * p.y - m[13])) / 2,
      depth,
    }
  }
}

function segment(
  a: ScreenPoint,
  b: ScreenPoint,
  width: number,
  height: number,
  near: number,
  far: number,
  lines: number[],
) {
  let start = 0,
    end = 1
  const clip = (u: number, v: number) => {
    if (u < 0) {
      if (v < 0) return false
      start = Math.max(start, u / (u - v))
    } else if (v < 0) end = Math.min(end, u / (u - v))
    return start < end
  }
  // Terminate long paths before the resource strip, army tray and side
  // controls so that the heading remains visible with an off-screen goal.
  const padX = Math.min(72, width * 0.15)
  const padY = Math.min(height <= 520 ? 67 : 93, height * 0.18)
  if (
    !clip(a.depth - near, b.depth - near) ||
    !clip(far - a.depth, far - b.depth) ||
    !clip(a.x - padX * a.depth, b.x - padX * b.depth) ||
    !clip((width - padX) * a.depth - a.x, (width - padX) * b.depth - b.x) ||
    !clip(a.y - padY * a.depth, b.y - padY * b.depth) ||
    !clip((height - padY) * a.depth - a.y, (height - padY) * b.depth - b.y)
  )
    return
  const s = (1 - start) * a.depth + start * b.depth
  const t = (1 - end) * a.depth + end * b.depth
  lines.push(
    ((1 - start) * a.x + start * b.x) / s,
    ((1 - start) * a.y + start * b.y) / s,
    ((1 - end) * a.x + end * b.x) / t,
    ((1 - end) * a.y + end * b.y) / t,
  )
}

// Use a single stroke and fill per layer, regardless of the number of armies.
// Only draw our own columns. Sharing a province badge does not imply sharing a
// route: commander orders can immediately send its members to different fronts.
export function movementRoutes(
  game: Game,
  country: string,
  poses: Map<number, Pose>,
  selected: Set<number>,
  view: View | CameraView,
) {
  const perspective = 'camera' in view
  const width = perspective ? view.width : view.sw
  const height = perspective ? view.height : view.sh
  const near = perspective ? view.camera.near : 0
  const far = perspective ? view.camera.far : 2
  const project = projector(view)
  const layers: Batch[] = [
    { lines: [], arrows: [] },
    { lines: [], arrows: [] },
  ]
  const times: (Point & { seconds: number })[] = []
  const cells = new Set<number>()
  const columns = new Set<number>()
  const leaders = new Map<number, Game['commanders'][number]>()
  for (const c of game.commanders) if (c.owner === country) leaders.set(c.id, c)
  for (const p of poses.values()) {
    if (p.entity.owner !== country) continue
    // One marker can hold hundreds of independently ordered units. Draw
    // a shared corridor only once, before building any navigation meshes.
    const corridors = p.members.length > 1 ? new Set<string>() : undefined
    for (const u of p.members) {
      if (u.hp <= 0 || game.provinces[u.region]?.visible === false) continue
      const leader = leaders.get(u.commander ?? -1)
      const route = u.embarked ? leader : u
      if (!route || (!route.path.length && route.tx === undefined)) continue
      const column = u.embarked ? -route.id : (u.stack ?? u.id)
      if (columns.has(column)) continue
      columns.add(column)
      const chosen =
        selected.has(u.id) ||
        (selected.size > 0 && !!u.stack && p.members.some((m) => m.stack === u.stack && selected.has(m.id)))
      if (corridors) {
        const lane = chosen + '/' + route.path[0] + '/' + route.path.at(-1) + '/' + route.tx + '/' + route.ty
        if (corridors.has(lane)) continue
        corridors.add(lane)
      }
      const { lines, arrows } = layers[Number(chosen)]
      const base = lines.length
      const land = isLand(u)
      const groundSteps = land ? landWaypoints(u) : undefined
      const steps = groundSteps ?? route.path
      const mounted = perspective && view.models.has(p.entity.id)
      const origin = perspective ? project(mounted ? p.render : p, p.height) : { ...p.screen, depth: 1 }
      const badge = perspective && view.badges?.get(p)
      let a = origin
      for (const point of steps) {
        const b = project(typeof point === 'number' ? regions[point] : point, p.height)
        segment(a, b, width, height, near, far, lines)
        a = b
      }
      if (lines.length === base) continue
      const n = lines.length
      let x = lines[n - 2],
        y = lines[n - 1]
      let dx = 0,
        dy = 0,
        length = 0
      for (let i = n - 4; i >= base; i -= 4) {
        dx = x - lines[i]
        dy = y - lines[i + 1]
        length = Math.hypot(dx, dy)
        if (length >= 9) break
      }
      if (length < 0.001) continue
      dx /= length
      dy /= length
      // Place a heading on the rim if a short move fits entirely under
      // its badge. Do not change the endpoint of the actual path.
      const radius = badge ? badge.half : perspective ? 5 : p.radius
      if (Math.hypot(x - lines[base], y - lines[base + 1]) < radius + 8) {
        x = (badge ? badge.x : lines[base]) + dx * (radius + 9)
        y = (badge ? badge.y : lines[base + 1]) + dy * (radius + 9)
      }
      // When the entire continent is visible, several badges can be
      // wider than a province. Keep a heading clear of their count pills
      // even when the source marker was hidden by the declutter pass.
      if (perspective && view.badges?.size) {
        for (let attempt = 0; attempt < 4; attempt++) {
          let advance = 0
          for (const b of view.badges.values()) {
            if (Math.abs(b.x - x) >= b.half + 8 || Math.abs(b.y - y) >= 18) continue
            const exitX = (b.half + 10 + Math.sign(dx) * (b.x - x)) / Math.abs(dx)
            const exitY = (20 + Math.sign(dy) * (b.y - y)) / Math.abs(dy)
            advance = Math.max(advance, Math.min(exitX, exitY))
          }
          if (!advance) break
          x += dx * advance
          y += dy * advance
        }
      }
      const key = Math.round(x / 13) + 8192 * Math.round(y / 13) + Number(chosen) * 16777216
      if (cells.has(key)) continue
      cells.add(key)
      arrows.push(x, y, dx, dy)
      if (chosen && groundSteps && !perspective && times.length < 12) {
        const top = y < 105 ? y + 23 : y - 23
        if (times.some((t) => Math.abs(t.x - x) < 52 && Math.abs(t.y - top) < 22)) continue
        const seconds = remaining(groundSteps, u) / groundSpeed(game, leader, u)
        if (seconds > 0) times.push({ x, y: top, seconds })
      }
    }
  }
  return { layers, times }
}

export function paintRoutes(
  c: CanvasRenderingContext2D,
  { layers }: ReturnType<typeof movementRoutes>,
  clock: number,
) {
  for (let i = 0; i < layers.length; i++) {
    const { lines, arrows } = layers[i]
    if (!lines.length) continue
    const color = i ? '#ffe46a' : '#ffe997'
    c.save()
    c.lineCap = c.lineJoin = 'round'
    c.beginPath()
    for (let j = 0; j < lines.length; j += 4) {
      if (!j || lines[j - 2] !== lines[j] || lines[j - 1] !== lines[j + 1]) c.moveTo(lines[j], lines[j + 1])
      c.lineTo(lines[j + 2], lines[j + 3])
    }
    c.strokeStyle = '#112033dc'
    c.lineWidth = i ? 5.5 : 4
    c.stroke()
    c.strokeStyle = color
    c.lineWidth = i ? 3 : 2
    c.setLineDash([8, 6])
    c.lineDashOffset = -clock * 22
    c.stroke()
    c.setLineDash([])
    c.beginPath()
    for (let k = 0; k < arrows.length; k += 4) {
      const x = arrows[k],
        y = arrows[k + 1],
        dx = arrows[k + 2],
        dy = arrows[k + 3]
      c.moveTo(x + dx * 5, y + dy * 5)
      c.lineTo(x - dx * 9 - dy * 6, y - dy * 9 + dx * 6)
      c.lineTo(x - dx * 6, y - dy * 6)
      c.lineTo(x - dx * 9 + dy * 6, y - dy * 9 - dx * 6)
      c.closePath()
    }
    c.strokeStyle = '#112033'
    c.lineWidth = 2
    c.stroke()
    c.fillStyle = color
    c.fill()
    c.restore()
  }
}

import type { PerspectiveCamera } from 'three'
import { regions, width } from '../atlas'
import { seaDelta } from '../dateline'
import type { Game, Point, Unit } from '../contract'
import { groundSpeed } from '../ground-front'
import { landWaypoints, travelTime } from '../ground-routes'
import { type View } from './camera'
import { projectWorld } from './walk'
import { isLand, type Pose } from './spacing'

type Batch = { lines: number[]; arrows: number[] }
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

// A route can cross the visible map even when both endpoints are off screen.
function segment(a: Point, b: Point, width: number, height: number, lines: number[]) {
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
    !clip(a.x - padX, b.x - padX) ||
    !clip(width - padX - a.x, width - padX - b.x) ||
    !clip(a.y - padY, b.y - padY) ||
    !clip(height - padY - a.y, height - padY - b.y)
  )
    return
  lines.push(
    (1 - start) * a.x + start * b.x,
    (1 - start) * a.y + start * b.y,
    (1 - end) * a.x + end * b.x,
    (1 - end) * a.y + end * b.y,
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
  view: View,
  camera?: PerspectiveCamera,
) {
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
      let a = p.screen,
        aVisible = p.screen.x > -5000,
        prev: Point = p
      for (const point of steps) {
        const target = typeof point === 'number' ? regions[point] : point
        const bp = projectWorld(target.x, target.y, p.height, view, camera)
        const dx = seaDelta(prev.x, target.x)
        if (dx && dx !== target.x - prev.x && !land) {
          // End the old track at the cut and resume at the opposite edge.
          // Never draw a trans-Pacific voyage through Africa and Asia.
          const edge = dx > 0 ? width : 0
          const y = prev.y + ((edge - prev.x) / dx) * (target.y - prev.y)
          const edgeA = projectWorld(edge, y, p.height, view, camera)
          if (aVisible && edgeA.visible) segment(a, edgeA, view.sw, view.sh, lines)
          const edgeB = projectWorld(width - edge, y, p.height, view, camera)
          a = edgeB
          aVisible = edgeB.visible
        }
        if (aVisible && bp.visible) segment(a, bp, view.sw, view.sh, lines)
        a = bp
        aVisible = bp.visible
        prev = target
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
      if (Math.hypot(x - lines[base], y - lines[base + 1]) < p.radius + 8) {
        x = lines[base] + dx * (p.radius + 9)
        y = lines[base + 1] + dy * (p.radius + 9)
      }
      const key = Math.round(x / 13) + 8192 * Math.round(y / 13) + Number(chosen) * 16777216
      if (cells.has(key)) continue
      cells.add(key)
      arrows.push(x, y, dx, dy)
      if (chosen && groundSteps && times.length < 12) {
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

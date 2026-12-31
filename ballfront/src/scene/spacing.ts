import type { PerspectiveCamera } from 'three'
import type { Unit, Point } from '../contract'
import { regions } from '../atlas'
import { seaDelta, oceanX } from '../dateline'
import { GROUND, locate, type View } from './camera'
import { projectPerspective } from './walk'

export { landBall as isLand } from '../balls-view'
import { landBall as isLand } from '../balls-view'

export { visualStacks } from '../balls-view'

// Counts belong on the strength badge. Use one ball scale for every land
// marker, including when a model swaps to its flat flag at the roster limit.
const LAND_SCALE = 0.85

export type Pose = Point & {
  height: number
  yaw: number
  travelYaw: number
  travel: number
  remaining: number
  // Screen-space separation, relative to the unmodified camera projection.
  offset: Point
  shown: Point
  laidOut: boolean
  resting: boolean
  pass: number
  stride: number
  gait: number
  entity: Unit
  members: Unit[]
  hit: number
  attack: number
  aim: number
  size: number
  radius: number
  // One coordinate pair for the rendered mesh, its badge and hit testing.
  screen: Point
  render: Point
}

export function displayHeight(u: Unit) {
  return u.embarked || (regions[u.region]?.terrain === 'sea' && !u.mission)
    ? 0.065
    : GROUND + (u.mission ? 1.04 : 0.018)
}

export function poseFor(members: Unit[]): Pose {
  const entity = members[0]
  return {
    x: entity.x,
    y: entity.y,
    entity,
    members,
    hit: -10,
    attack: -10,
    aim: 0,
    yaw: 0,
    travelYaw: 0,
    travel: 0,
    remaining: 0,
    offset: { x: 0, y: 0 },
    shown: { x: 0, y: 0 },
    laidOut: false,
    resting: false,
    pass: 0,
    stride: 0,
    gait: 0,
    height: displayHeight(entity),
    size: isLand(entity) ? LAND_SCALE : 0.5,
    radius: 8,
    screen: { x: 0, y: 0 },
    render: { x: entity.x, y: entity.y },
  }
}

// Hold one measured snapshot interval. Repeated command acknowledgements
// carry the same position and must not restart an unfinished movement.
export function samplePose(p: Pose, members: Unit[], interval: number) {
  const next = members[0]
  const dx = seaDelta(p.entity.x, next.x),
    dy = next.y - p.entity.y
  if (dx || dy) {
    p.remaining = Math.min(0.65, Math.max(0.06, interval))
    if (dx * dx + dy * dy > 0.000001) p.travelYaw = Math.atan2(dx, dy)
  }
  p.entity = next
  p.members = members
}

// Advance steps by the distance actually covered between frames. An order can
// stay pending while blocked, paused, or waiting for the next network packet.
function approach(from: number, to: number, k: number) {
  return Math.abs(to - from) < 0.00005 ? to : from + (to - from) * k
}

export function advancePose(p: Pose, dt: number, k: number) {
  const u = p.entity
  if (!p.remaining && !p.gait && !p.travel && p.x === u.x && p.y === u.y && p.height === displayHeight(u))
    return
  const progress = p.remaining > 0 ? Math.min(1, dt / p.remaining) : k
  p.remaining = Math.max(0, p.remaining - dt)
  const dx = seaDelta(p.x, u.x)
  const x = dx === u.x - p.x ? approach(p.x, u.x, progress) : oceanX(p.x + dx * progress)
  const y = approach(p.y, u.y, progress)
  p.travel = x === p.x && y === p.y ? 0 : Math.hypot(seaDelta(p.x, x), y - p.y)
  if (p.travel || p.gait > 0) {
    const d = p.travel
    p.stride += Math.min(d * 8, dt * 8)
    p.gait = approach(p.gait, Math.min(1, d / Math.max(0.0001, dt * 0.4)), k)
    p.x = x
    p.y = y
  }
  p.height = approach(p.height, displayHeight(u), Math.min(1, dt * 3.7))
}

type Disc = {
  screen: Point
  radius: number
  pose?: Pose
  index: number
  x: number
  y: number
  vx: number
  vy: number
  moving: boolean
}

// Choose the nearer edge of a stationary cluster only on first contact.
// Keep it until clear, including when a garrison shares its city center.
const lookAhead = 1.45
function passingSide(disks: Disc[], i: number) {
  const a = disks[i],
    p = a.pose!
  if (p.pass) return p.pass
  const speed = Math.hypot(a.vx, a.vy)
  let left = 0,
    right = 0
  for (let j = Math.max(0, i - 48); j < Math.min(disks.length, i + 49); j++) {
    const b = disks[j]
    if (b.moving) continue
    const dx = b.screen.x - a.x,
      dy = b.screen.y - a.y
    const gap = a.radius + b.radius
    if (dx * dx + dy * dy > gap * gap * 4) continue
    const side = (a.vx * dy - a.vy * dx) / speed
    left = Math.max(left, gap - side)
    right = Math.max(right, gap + side)
  }
  p.pass = left < right ? 1 : -1
  return p.pass
}

// Resolve overlapping miniatures in projected screen space, without changing
// authoritative territory, point of impact, the unit's route or simulation.
// A city has a protected central tap target even after a stack is split.
export function separate(
  poses: Map<number, Pose>,
  v: View,
  models: Set<number>,
  dt = 1 / 60,
  camera?: PerspectiveCamera,
) {
  if (camera) {
    // In 3D Roblox Perspective mode, keep every unit anchored physically on the 3D terrain
    // and project its screen center + hitbox through the active PerspectiveCamera.
    for (const p of poses.values()) {
      const u = p.entity,
        ground = isLand(u)
      p.render.x = p.x
      p.render.y = p.y
      p.size = ground ? 1.05 : u.base !== undefined && !u.mission ? 0.45 : 0.85
      const centerHeight = p.height + p.size * (ground ? 0.45 : 0.32)
      const scale = projectPerspective(p.x, p.y, centerHeight, v, camera, p.screen)
      if (!scale) {
        p.radius = 0
        p.laidOut = false
        continue
      }
      p.radius = Math.max(ground ? 7 : 5, Math.min(28, p.size * scale * (ground ? 0.5 : 0.42)))
      p.laidOut = true
    }
    return
  }
  const disks: Disc[] = [],
    cities = new Set<number>()
  const z = v.zoom,
    small = z < 14,
    // Maintain a readable footprint between overview and full 3D zoom.
    landDiameter = Math.max(9, Math.min(22, z * 1.8), z * LAND_SCALE),
    retention = Math.exp(-dt * 2.5)
  let maxR = 0
  for (const [key, p] of poses) {
    const u = p.entity,
      ground = isLand(u),
      actual = models.has(key)
    p.render.x = p.x
    p.render.y = p.y
    const pt = locate(p.x, p.y, v, p.height)
    p.screen = pt
    if (pt.x < -120 || pt.y < -120 || pt.x > v.sw + 120 || pt.y > v.sh + 120) {
      p.laidOut = false
      p.pass = 0
      continue
    }
    const n = p.members.length
    const diameter = ground
      ? landDiameter
      : actual
        ? Math.max(12, (u.base !== undefined && !u.mission ? 0.38 : 0.78) * z)
        : 14
    // A major zoom change invalidates the previous footprint.
    if (Math.abs(p.radius * 2 - diameter) > diameter * 0.25) {
      p.laidOut = false
      p.pass = 0
    }
    p.size = diameter / z
    p.radius = diameter * 0.5
    // Keep the same ground anchor on either side of the 3D model budget.
    if (actual || (ground && !small)) pt.y -= v.lift * diameter * 0.42
    const radius = p.radius + (!ground ? 1 : n > 1 ? 4 : small ? 0.8 : 2)
    const moving = p.gait > 0.05
    const vx = moving ? Math.sin(p.travelYaw) * p.gait : 0
    const vy = moving ? Math.cos(p.travelYaw) * p.gait : 0
    disks.push({
      screen: pt,
      x: pt.x,
      y: pt.y,
      radius,
      index: u.id,
      pose: p,
      moving,
      vx: vx * v.cos - vy * v.sin,
      vy: (vx * v.sin + vy * v.cos) * v.elevation,
    })
    if (p.laidOut) {
      const keep = p.resting && !moving ? 1 : retention
      pt.x += p.offset.x * keep
      pt.y += p.offset.y * keep
    }
    p.resting = false
    maxR = Math.max(maxR, radius)
    const r = regions[u.region]
    if (!small && r.city && !cities.has(r.id)) {
      cities.add(r.id)
      const point = locate(r.x, r.y, v)
      const radius = Math.max(12, z * 0.54)
      disks.push({ screen: point, x: point.x, y: point.y, radius, index: -r.id, vx: 0, vy: 0, moving: false })
      maxR = Math.max(maxR, radius)
    }
  }
  // Warm-start from each marker's previous separation, never its absolute
  // screen location. This preserves the passing side through a crossing
  // without introducing lag when the camera moves.
  for (let pass = 0; pass < 9; pass++) {
    let changed = false
    disks.sort((a, b) => a.screen.x - b.screen.x || a.index - b.index)
    for (let i = 0; i < disks.length; i++) {
      const a = disks[i],
        aa = a.screen
      for (let j = i + 1; j < Math.min(i + 48, disks.length); j++) {
        const b = disks[j],
          bb = b.screen
        let dx = bb.x - aa.x,
          dy = bb.y - aa.y
        if (dx > (a.radius + maxR) * lookAhead + 0.1) break
        const gap = a.radius + b.radius
        if (!a.pose && !b.pose) continue
        const sq = dx * dx + dy * dy
        if (a.moving !== b.moving) {
          // A slightly elongated approach gives the moving marker room
          // to slip sideways before it reaches the stationary garrison.
          if (sq > (gap * lookAhead) ** 2) continue
          const m = a.moving ? a : b
          const factor = (a.moving ? 1 : -1) / Math.hypot(m.vx, m.vy)
          const along = (dx * m.vx + dy * m.vy) * factor
          const normal = (dx * m.vy - dy * m.vx) * factor
          const approach = along > 0 ? along / lookAhead : along
          if (normal * normal + approach * approach >= (gap - 0.01) ** 2) continue
          const sign = passingSide(disks, a.moving ? i : j)
          const push = Math.sqrt(Math.max(0, gap * gap - approach * approach)) * sign + normal
          m.screen.x += m.vy * Math.abs(factor) * push
          m.screen.y -= m.vx * Math.abs(factor) * push
          changed = true
          continue
        }
        if (sq > (gap + 0.1) ** 2) continue
        if (!a.moving && (a.x - b.x) ** 2 + (a.y - b.y) ** 2 < gap * gap) {
          if (a.pose) a.pose.resting = true
          if (b.pose) b.pose.resting = true
        }
        const d = Math.sqrt(sq)
        if (d > gap - 0.01) continue
        if (d < 0.001) {
          const angle = (Math.min(a.index, b.index) * 7 + Math.max(a.index, b.index)) * 2.39996
          const sign = a.index < b.index ? 1 : -1
          dx = sign * Math.cos(angle)
          dy = sign * Math.sin(angle)
        } else {
          dx /= d
          dy /= d
        }
        // A tangential component prevents a head-on pair getting stuck
        // until its direction of separation flips by 180 degrees.
        const vx = b.vx - a.vx,
          vy = b.vy - a.vy
        const closing = -(vx * dx + vy * dy)
        if (closing > 0.015) {
          const tangent = ((vx * dy - vy * dx < -0.001 ? 1 : -1) * 2.1 * closing) / Math.hypot(vx, vy)
          const nx = dx - dy * tangent
          dy += dx * tangent
          dx = nx
        }
        const push = (gap - d) * (a.pose && b.pose ? 0.5 : 1)
        if (a.pose) {
          aa.x -= push * dx
          aa.y -= push * dy
        }
        if (b.pose) {
          bb.x += push * dx
          bb.y += push * dy
        }
        changed = true
      }
    }
    if (!changed) break
  }
  for (const d of disks) {
    const p = d.pose
    if (!p) continue
    const dx = d.screen.x - d.x,
      dy = d.screen.y - d.y
    p.offset.x = Math.abs(dx) < 0.001 ? 0 : dx
    p.offset.y = Math.abs(dy) < 0.001 ? 0 : dy
    // A newly visible city or dense column can change the solution by
    // a whole diameter. Limit the correction only, never camera or route
    // movement. The mesh, badge and pick disk all use this final position.
    let sx = dx - p.shown.x,
      sy = dy - p.shown.y
    if (p.laidOut && d.moving && p.travel > 0) {
      // Project the displacement allowed this frame onto the direction of
      // travel. A strong sideways correction may slow a march, never reverse it.
      const along = (sx * d.vx + sy * d.vy) / (d.vx * d.vx + d.vy * d.vy)
      const reverse = Math.min(0, along + (z * p.travel) / p.gait)
      sx -= reverse * d.vx
      sy -= reverse * d.vy
      d.screen.x = d.x + p.shown.x + sx
      d.screen.y = d.y + p.shown.y + sy
    }
    const step = p.radius * 10 * dt
    if (p.laidOut && p.gait > 0 && sx * sx + sy * sy > step * step) {
      const t = step / Math.hypot(sx, sy)
      d.screen.x = d.x + p.shown.x + sx * t
      d.screen.y = d.y + p.shown.y + sy * t
    }
    p.shown.x = d.screen.x - d.x
    p.shown.y = d.screen.y - d.y
    if (!d.moving || dx * dx + dy * dy < 0.16 * p.radius * p.radius) p.pass = 0
    p.laidOut = true
  }
  for (const id of models) {
    const p = poses.get(id)
    if (!p) continue
    const xx = (p.screen.x - v.sw * 0.5) / z
    const yy = ((p.screen.y - v.sh * 0.5) / z + v.lift * (p.height - GROUND + p.size * 0.42)) / v.elevation
    p.render.x = v.x + xx * v.cos + yy * v.sin
    p.render.y = v.y - xx * v.sin + yy * v.cos
  }
}

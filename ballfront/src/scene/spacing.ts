import type { Unit, Point } from '../contract'
import { regions } from '../atlas'
import { groundRegion } from './walkground'
import { GROUND, locate, type View } from './camera'

export { landBall as isLand } from '../balls-view'
import { landBall as isLand } from '../balls-view'

// Server stack identity is authoritative. Coincident positions, sharing an
// order, or occupying the same city never implicitly combine soldiers.
export function visualStacks(units: Unit[]) {
  const groups = new Map<string, Unit[]>()
  for (const u of units) {
    if (u.hp <= 0) continue
    const id = u.owner + '/' + (isLand(u) ? (u.stack ?? u.id) : u.id)
    const group = groups.get(id)
    if (group) group.push(u)
    else groups.set(id, [u])
  }
  for (const group of groups.values()) if (group.length > 1) group.sort((a, b) => a.id - b.id)
  return groups.values()
}

export type Pose = Point & {
  height: number
  yaw: number
  stride: number
  gait: number
  parking?: Point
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
    stride: 0,
    gait: 0,
    height: displayHeight(entity),
    size: 0.5,
    radius: 8,
    screen: { x: 0, y: 0 },
    render: { x: entity.x, y: entity.y },
  }
}

// Advance steps by the distance actually covered between frames. An order can
// stay pending while blocked, paused, or waiting for the next network packet.
function approach(from: number, to: number, k: number) {
  return Math.abs(to - from) < 0.00005 ? to : from + (to - from) * k
}

export function advancePose(p: Pose, dt: number, k: number) {
  const u = p.entity
  const x = approach(p.x, u.x, k)
  const y = approach(p.y, u.y, k)
  if (x !== p.x || y !== p.y || p.gait > 0) {
    const d = Math.hypot(x - p.x, y - p.y)
    p.stride += Math.min(d * 8, dt * 8)
    p.gait = approach(p.gait, Math.min(1, d / Math.max(0.0001, dt * 0.4)), k)
    p.x = x
    p.y = y
  }
  p.height = approach(p.height, displayHeight(u), Math.min(1, dt * 3.7))
}

// Apply a visual offset only. Ease out of the parking slot as the march
// begins so a unit never snaps back to the city center for one frame.
export function closeFormation(
  poses: Map<number, Pose>,
  ids: number[],
  slots: Map<number, number>,
  k: number,
) {
  slots.clear()
  for (const id of ids) {
    const p = poses.get(id)
    if (!p) continue
    const u = p.entity
    const city = regions[u.region]
    const land = isLand(u)
    p.size = land ? (p.members.length > 1 ? 0.8 : 0.5) : 0.68
    let dx = 0,
      dy = 0
    if (!u.path.length && u.tx === undefined && !u.mission) {
      const air = u.kind === 'bomber' || u.kind === 'fighter'
      if (air || (land && city.city && Math.hypot(u.x - city.x, u.y - city.y) < 0.65)) {
        const key = air ? city.id : -city.id - 1
        const slot = slots.get(key) ?? 0
        slots.set(key, slot + 1)
        const offset = air
          ? {
              x: city.x + 1.21 + (slot % 3) * 0.72,
              y: city.y + 0.15 - Math.floor(slot / 3) * 0.58,
            }
          : {
              x: city.x - (city.capital ? 1.1 : 0.72) - Math.floor(slot / 3) * 0.88,
              y: city.y + 0.45 - (slot % 3) * 0.89,
            }
        const tile = groundRegion(offset)
        if (tile !== undefined && regions[tile].home === city.home) {
          dx = offset.x - u.x
          dy = offset.y - u.y
        }
        if (air) p.size = 0.42
      }
    }
    const offset = (p.parking ??= { x: dx, y: dy })
    offset.x = approach(offset.x, dx, k)
    offset.y = approach(offset.y, dy, k)
    p.render.x = p.x + offset.x
    p.render.y = p.y + offset.y
  }
}

type Disc = { screen: Point; radius: number; fixed?: boolean; index: number }

// Resolve overlapping miniatures in projected screen space, without changing
// authoritative territory, point of impact, the unit's route or simulation.
// A city has a protected central tap target even after a stack is split.
export function separate(poses: Map<number, Pose>, v: View, models: Set<number>) {
  const disks: Disc[] = [],
    cities = new Set<number>()
  const z = v.zoom,
    small = z < 14
  let maxR = 0
  for (const [key, p] of poses) {
    const u = p.entity,
      ground = isLand(u),
      actual = models.has(key)
    p.render.x = p.x
    p.render.y = p.y
    const pt = locate(p.x, p.y, v, p.height)
    p.screen = pt
    if (pt.x < -120 || pt.y < -120 || pt.x > v.sw + 120 || pt.y > v.sh + 120) continue
    const n = p.members.length
    const diameter = ground
      ? (small ? Math.max(5, z * 0.81) : actual ? Math.max(14, z * 0.49) : 14) *
        (n > 1 ? 1.36 + Math.min(0.38, Math.log2(n) * 0.11) : 1)
      : actual
        ? Math.max(12, (u.base !== undefined && !u.mission ? 0.38 : 0.78) * z)
        : 14
    p.size = diameter / z
    p.radius = diameter * 0.5
    if (actual) pt.y -= v.lift * diameter * 0.42
    const radius = p.radius + (!ground ? 1 : n > 1 ? 4 : small ? 0.8 : 2)
    disks.push({ screen: pt, radius, index: u.id })
    maxR = Math.max(maxR, radius)
    const r = regions[u.region]
    if (!small && r.city && !cities.has(r.id)) {
      cities.add(r.id)
      const point = locate(r.x, r.y, v)
      const radius = Math.max(12, z * 0.54)
      disks.push({ screen: point, radius, fixed: true, index: -r.id })
      maxR = Math.max(maxR, radius)
    }
  }
  // A bounded sweep for the visible units only. Rebuild from their real
  // positions to avoid cumulative drift as the camera pans and rotates.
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
        if (dx > a.radius + maxR) break
        const gap = a.radius + b.radius
        if ((a.fixed && b.fixed) || dy >= gap || dy <= -gap || dx * dx + dy * dy >= gap * gap) continue
        const d = Math.sqrt(dx * dx + dy * dy)
        if (d < 0.001) {
          const angle = (a.index * 7 + b.index) * 2.39996
          dx = Math.cos(angle)
          dy = Math.sin(angle)
        } else {
          dx /= d
          dy /= d
        }
        const push = (gap - d) * (a.fixed || b.fixed ? 1.05 : 0.55)
        if (!a.fixed) {
          aa.x -= push * dx
          aa.y -= push * dy
        }
        if (!b.fixed) {
          bb.x += push * dx
          bb.y += push * dy
        }
        changed = true
      }
    }
    if (!changed) break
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

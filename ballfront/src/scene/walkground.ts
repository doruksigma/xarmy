import { height, regions, width } from '../atlas'
import { contains, dist, landAt } from '../ground-routes'
import type { Point, Region } from '../contract'

// The atlas has thousands of districts. Keep the original atlas order for
// shared-edge picking, and only visit nearby polygons during a walking frame.
const cell = 2
const stride = Math.floor(width / cell) + 1
const zones = new Map<number, Region[]>()
const key = (x: number, y: number) => Math.floor(x / cell) + stride * Math.floor(y / cell)
for (const r of regions) {
  let left = width,
    right = 0,
    top = height,
    bottom = 0
  for (const p of r.polygon) {
    left = Math.min(left, p.x)
    top = Math.min(top, p.y)
    right = Math.max(right, p.x)
    bottom = Math.max(bottom, p.y)
  }
  for (let y = Math.floor(top / cell); y <= Math.floor(bottom / cell); y++)
    for (let x = Math.floor(left / cell); x <= Math.floor(right / cell); x++) {
      const id = x + y * stride
      const zone = zones.get(id)
      if (zone) zone.push(r)
      else zones.set(id, [r])
    }
}

export function groundRegion(p: Point): number | undefined {
  if (p.x < 0 || p.y < 0 || p.x > width || p.y > height) return
  return zones.get(key(p.x, p.y))?.find((r) => contains(r, p))?.id
}

const cities = regions.filter((r) => r.city || r.capital)
const startAngle = Math.atan2(0.7, 1.75)
export function spawnWalker(capital: number): Point {
  const city = regions[capital]
  const ideal = { x: city.x + 0.7, y: city.y + 1.75 }
  const nearby = cities.filter((r) => dist(city, r) < 3)
  let best = { x: city.x, y: city.y }
  let score = Infinity
  // Look around port cities and small countries for a clear patch in the
  // home country. Prefer the south side so the capital is ahead of the camera.
  for (const radius of [Math.hypot(0.7, 1.75), 1.5, 1.2, 1, 0.8]) {
    for (let i = 0; i < 32; i++) {
      const angle = startAngle + (i * Math.PI) / 16
      const p = { x: city.x + radius * Math.sin(angle), y: city.y + radius * Math.cos(angle) }
      const id = groundRegion(p)
      if (!landAt(id) || regions[id].home !== city.home) continue
      if (nearby.some((r) => dist(p, r) < (r.capital ? 1.08 : 0.78))) continue
      const cost = dist(ideal, p) + (regions[id].terrain === 'mountain' ? 1 : 0)
      if (cost < score) {
        best = p
        score = cost
        if (cost < 1e-6) return p
      }
    }
  }
  return best
}

// Sweep the entire step against water edges so even a narrow strait between
// two valid land endpoints cannot be crossed in a single frame.
function sweep(p: Point, dx: number, dy: number, slide: boolean): Point {
  let first = 1,
    alongX = 0,
    alongY = 0
  const left = Math.floor(Math.min(p.x, p.x + dx) / cell)
  const top = Math.floor(Math.min(p.y, p.y + dy) / cell)
  const right = Math.floor(Math.max(p.x, p.x + dx) / cell)
  const bottom = Math.floor(Math.max(p.y, p.y + dy) / cell)
  for (let y = top; y <= bottom; y++)
    for (let x = left; x <= right; x++)
      for (const r of zones.get(x + y * stride) ?? []) {
        if (r.terrain !== 'sea') continue
        const ring = r.polygon
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const a = ring[j],
            b = ring[i]
          const ex = b.x - a.x,
            ey = b.y - a.y
          const det = dx * ey - dy * ex
          if (!det) continue
          const ax = a.x - p.x,
            ay = a.y - p.y
          const t = (ax * ey - ay * ex) / det
          if (t <= 0 || t >= first) continue
          const u = (ax * dy - ay * dx) / det
          if (u < 0 || u > 1) continue
          first = t
          const along = ((dx * ex + dy * ey) * (1 - t)) / (ex * ex + ey * ey)
          alongX = along * ex
          alongY = along * ey
        }
      }
  const fraction = first < 1 ? Math.max(0, first - 1e-4) : 1
  const next = { x: p.x + dx * fraction, y: p.y + dy * fraction }
  if (!landAt(groundRegion(next))) return p
  return slide && first < 1 ? sweep(next, alongX, alongY, false) : next
}

export function walkStep(p: Point, dx: number, dy: number): Point {
  if (!dx && !dy) return p
  const x = Math.max(0.0001, Math.min(width - 0.0001, p.x + dx))
  const y = Math.max(0.0001, Math.min(height - 0.0001, p.y + dy))
  return sweep(p, x - p.x, y - p.y, true)
}

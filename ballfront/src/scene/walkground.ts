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

// Only the player's avatar can cross water freely. Keep its feet inside
// the theatre, including when moving diagonally along the outermost edge.
export function walkStep(p: Point, dx: number, dy: number): Point {
  if (!dx && !dy) return p
  return {
    x: Math.max(0.0001, Math.min(width - 0.0001, p.x + dx)),
    y: Math.max(0.0001, Math.min(height - 0.0001, p.y + dy)),
  }
}

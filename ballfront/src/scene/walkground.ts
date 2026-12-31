import { height, regions, width, world } from '../atlas'
import { oceanX } from '../dateline'
import { dist, landAt } from '../ground-routes'
import type { Point } from '../contract'
import { groundRegion } from './region-index'

export { groundRegion }

const cities = regions.filter((r) => r.city || r.capital)
// Leave a clear lane to the capital garrison beside the avatar on entry.
const startAngle = Math.atan2(2.45, 1.75)

export function spawnWalker(capital: number): Point {
  const city = regions[capital]
  if (!city) return { x: width * 0.5, y: height * 0.5 }
  const ideal = { x: city.x + 2.45, y: city.y + 1.75 }
  const nearby = cities.filter((r) => dist(city, r) < 4.2)
  let best = { x: city.x, y: city.y }
  let score = Infinity
  for (const radius of [Math.hypot(2.45, 1.75), 2.3, 1.9, 1.5, 1.2, 1, 0.8]) {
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

// The player's avatar roams freely across home territory, foreign nations and seas.
// On the World chart, crossing the 180° meridian wraps smoothly to the opposite edge.
export function walkStep(p: Point, dx: number, dy: number): Point {
  if (!dx && !dy) return p
  const rawX = p.x + dx
  const x = world ? oceanX(rawX) : Math.max(0.001, Math.min(width - 0.001, rawX))
  const y = Math.max(0.001, Math.min(height - 0.001, p.y + dy))
  return { x, y }
}

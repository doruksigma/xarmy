import { height, regions, width } from '../atlas'
import { contains } from '../ground-routes'
import type { Point, Region } from '../contract'

// The atlas has thousands of districts. Keep the original atlas order for
// shared-edge picking, and only visit nearby polygons when picking a province.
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

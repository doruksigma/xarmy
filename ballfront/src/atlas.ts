import data from './atlas.json'
import type { Region, Nation, Point, Border } from './contract'

// Constant theater geometry shared by the renderer, order validation and AI.
// IDs are array offsets. Ownership changes live only in Game.provinces.
// Decode coordinate deltas once. Each scalar is an integer number of
// thousandths, so adjacent districts reconstruct exactly the same edge.
function geometry(line: string): Point[] {
  const points: Point[] = []
  let at = 0,
    x = 0,
    y = 0
  function next() {
    let result = 0
    for (let shift = 0; shift < 25 && at < line.length; shift += 5) {
      const code = line.charCodeAt(at++) - 63
      result |= (code & 31) << shift
      if (code < 32) return (result >>> 1) ^ -(result & 1)
    }
    throw new Error('Invalid atlas coordinate')
  }
  while (at < line.length) {
    x += next()
    y += next()
    points.push({ x: x / 1000, y: y / 1000 })
  }
  return points
}
export const regions: Region[] = data.regions.map((r) => ({
  ...r,
  terrain: r.terrain as Region['terrain'],
  polygon: geometry(r.polygon),
}))
export const nations = data.nations as Nation[]
export const nation: Record<string, Nation> = Object.fromEntries(nations.map((n) => [n.id, n]))
export const { width, height } = data
export const rivers = data.rivers.map(geometry)
export const borders: Border[] = data.borders.map((e) => ({ ...e, points: geometry(e.points) }))

// A province may own several selectable districts, for example offshore
// islands. Only ambiguous names need a sector number in selection lists.
let districtNames: (string | undefined)[] | undefined
export function provinceLabel(id: number) {
  if (!districtNames) {
    const counts = new Map<string, number>()
    for (const r of regions) {
      const name = r.city || r.province
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    districtNames = regions.map((r) => {
      if (r.city) return r.city
      if (r.province && counts.get(r.province)! > 1) return r.province + ' · #' + (r.id + 1)
      return r.province
    })
  }
  return districtNames[id]
}

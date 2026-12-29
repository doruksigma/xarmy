import data from './atlas.json'
import type { Game, Region, Nation, Point, Border } from './contract'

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
// The old 2,807 land/sea IDs stay stable. Additional land polygons use
// the same graph and simulation as their parents, with independent owners.
for (let i = 0; i < data.rings.length; i++) {
  const k = i * 5
  const parent = data.districts[k]
  const source = regions[parent]
  regions.push({
    id: regions.length,
    parent,
    home: source.home,
    province: source.province,
    europe: source.europe,
    x: data.districts[k + 1],
    y: data.districts[k + 2],
    terrain: data.terrains[data.districts[k + 3]] as Region['terrain'],
    river: data.districts[k + 4] === 1 || undefined,
    neighbors: data.adjacent[i],
    polygon: geometry(data.rings[i]),
  })
}
// Fraction of the original polygon for terrain detail and capture depth.
const sectors = new Uint16Array(regions.length)
for (const r of regions) sectors[r.parent ?? r.id]++
export const regionWeight = Float64Array.from(regions, (r) => 1 / sectors[r.parent ?? r.id])

// A tactical sector contributes the same base income and army budget in
// every country. Preserve the world total of the original land districts.
const baseLand = data.regions.reduce((sum, r) => sum + Number(!!r.home), 0)
export const sectorValue = baseLand / (baseLand + data.rings.length)

export const nations = data.nations as Nation[]
export const world = data.width === 360
export function mapPoint(lon: number, lat: number) {
  return world
    ? { x: lon + 180, y: 85 - lat }
    : { x: ((lon + 25) * data.width) / 84, y: ((72 - lat) * data.height) / 44 }
}
export function coordinates(r: Point) {
  return world
    ? { lon: r.x - 180, lat: 85 - r.y }
    : { lon: (r.x * 84) / data.width - 25, lat: 72 - (r.y * 44) / data.height }
}
function nearest(home: string, lon: number, lat: number) {
  const { x, y } = mapPoint(lon, lat)
  const d = (r: Region) => (r.x - x) ** 2 + (r.y - y) ** 2
  return regions
    .filter((r) => (!home ? r.home : r.home === home))
    .reduce((best, r) => (d(r) < d(best) ? r : best)).id
}
export const states1941: Nation[] = [
  {
    id: 'vichy',
    tr: 'Vichy Fransası',
    en: 'Vichy France',
    color: '#84a4c8',
    flag: '🇫🇷',
    capital: nearest('france', 3.43, 46.13),
  },
  {
    id: 'slovakia',
    tr: 'Slovakya',
    en: 'Slovakia',
    color: '#95c9be',
    flag: '🇸🇰',
    capital: nearest('czechoslovakia', 17.11, 48.15),
  },
  {
    id: 'croatia',
    tr: 'Hırvatistan',
    en: 'Croatia',
    color: '#c0838b',
    flag: '🇭🇷',
    capital:
      regions.find((r) => r.home === 'yugoslavia' && r.city === 'Zagreb')?.id ??
      nearest('yugoslavia', 16, 45.8),
  },
]
export const allNations = [...nations, ...states1941]
const successors: Nation[] = [
  {
    id: 'nationalists',
    tr: 'Milliyetçi İspanya',
    en: 'Nationalist Spain',
    color: '#d19b49',
    flag: '🇪🇸',
    capital: nearest('spain', -3.7, 42.34),
  },
  {
    id: 'bohemia',
    tr: 'Bohemya ve Moravya',
    en: 'Bohemia and Moravia',
    color: '#aa958c',
    flag: '🇨🇿',
    capital: nearest('czechoslovakia', 14.42, 50.08),
  },
  {
    id: 'rsi',
    tr: 'İtalyan Sosyal Cumhuriyeti',
    en: 'Italian Social Republic',
    color: '#6c9d89',
    flag: '🇮🇹',
    capital: nearest('italy', 10.5, 45.6),
  },
  ...(world
    ? [
        {
          id: 'vietnam',
          tr: 'Vietnam',
          en: 'Vietnam',
          color: '#b88548',
          flag: '🇻🇳',
          capital: nearest('', 105.85, 21.03),
        },
        {
          id: 'indonesia',
          tr: 'Endonezya',
          en: 'Indonesia',
          color: '#ce6844',
          flag: '🇮🇩',
          capital: nearest('', 106.85, -6.2),
        },
        {
          id: 'korea',
          tr: 'Kore',
          en: 'Korea',
          color: '#6b98b2',
          flag: '🇰🇷',
          capital: nearest('', 126.98, 37.56),
        },
      ]
    : []),
].filter((n) => !nations.some((x) => x.id === n.id))
export const registry = [...allNations, ...successors]
export function countriesFor(g: Pick<Game, 'countries' | 'chronicle'>) {
  if (g.chronicle) return registry.filter((n) => Object.hasOwn(g.countries, n.id))
  return g.countries?.vichy ? allNations : nations
}
export function capitalName(id: string) {
  return id === 'vichy' ? 'Vichy' : id === 'slovakia' ? 'Bratislava' : regions[nation[id].capital].city
}
export const nation: Record<string, Nation> = Object.fromEntries(registry.map((n) => [n.id, n]))
export const { width, height } = data
export const rivers = data.rivers.map(geometry)
// Border strips reuse the exact vertices used for picking and navigation.
export const borders: Border[] = []
for (let k = 0; k < data.strokes.length; k += 4) {
  const a = data.strokes[k],
    b = data.strokes[k + 1]
  const start = data.strokes[k + 2],
    count = data.strokes[k + 3]
  const ring = regions[a].polygon
  const points: Point[] = []
  for (let j = 0; j < Math.abs(count); j++) {
    points.push(ring[(start + Math.sign(count) * j + ring.length) % ring.length])
  }
  borders.push({ a, b, points })
}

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
    const serial = new Map<string, number>()
    districtNames = regions.map((r) => {
      if (r.city) return r.city
      if (r.province && counts.get(r.province)! > 1) {
        const index = (serial.get(r.province) ?? 0) + 1
        serial.set(r.province, index)
        return r.province + ' · ' + index
      }
      return r.province
    })
  }
  return districtNames[id]
}

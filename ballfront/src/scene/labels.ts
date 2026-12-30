import type { PerspectiveCamera } from 'three'
import { cityScale } from './city-layout'
import { cities1941 } from '../occupation1941'
import { garrisonPin, selectionSight } from './insignia'
import { nation, regions, nations, states1941, registry, mapPoint, world } from '../atlas'
import { formatHeadcount, type Pocket } from '../encirclement'
import { battleSnapshot } from './battles'
import { stats } from '../balance'
import { flagURL } from '../Models'
import { isLand, type Pose } from './spacing'
import { movementRoutes, paintRoutes } from './routes'
import { contains } from '../ground-routes'
import type { Point, SceneProps, Kind, Order } from '../contract'
import { GROUND, locate, unproject, type View } from './camera'
import { effectiveZoom, projectWorld } from './walk'

const seaLabels = (
  world
    ? [
        { lon: 119.8, lat: 38.7, tr: 'Bohai Denizi', en: 'Bohai Sea' },
        { lon: 135.2, lat: 39.5, tr: 'Japon Denizi', en: 'Sea of Japan' },
        { lon: 125.0, lat: 29.0, tr: 'Doğu Çin Denizi', en: 'East China Sea' },
        { lon: 114.0, lat: 15.0, tr: 'Güney Çin Denizi', en: 'South China Sea' },
        { lon: 34.5, lat: 43.2, tr: 'Karadeniz', en: 'Black Sea' },
        { lon: 18.5, lat: 35.4, tr: 'Akdeniz', en: 'Mediterranean' },
        { lon: 3.5, lat: 56.5, tr: 'Kuzey Denizi', en: 'North Sea' },
        { lon: -40.0, lat: 32.0, tr: 'Atlas Okyanusu', en: 'Atlantic Ocean' },
        { lon: -150.0, lat: 22.0, tr: 'Pasifik Okyanusu', en: 'Pacific Ocean' },
        { lon: 78.0, lat: -8.0, tr: 'Hint Okyanusu', en: 'Indian Ocean' },
      ]
    : [
        { lon: 34.5, lat: 43.1, tr: 'Karadeniz', en: 'Black Sea' },
        { lon: 25.2, lat: 38.2, tr: 'Ege Denizi', en: 'Aegean Sea' },
        { lon: 18.2, lat: 35.2, tr: 'Akdeniz', en: 'Mediterranean' },
        { lon: 15.8, lat: 42.9, tr: 'Adriyatik', en: 'Adriatic Sea' },
        { lon: 3.2, lat: 56.4, tr: 'Kuzey Denizi', en: 'North Sea' },
        { lon: 19.2, lat: 57.6, tr: 'Baltık Denizi', en: 'Baltic Sea' },
        { lon: -2.0, lat: 50.0, tr: 'Manş Denizi', en: 'English Channel' },
        { lon: -14.0, lat: 45.0, tr: 'Atlas Okyanusu', en: 'Atlantic' },
      ]
).map((s) => ({ ...s, ...mapPoint(s.lon, s.lat) }))

export type Hit = Point & { id: number; radius: number; region: number }
const cityRegions = regions
  .filter((r) => r.city || r.capital)
  .sort((a, b) => Number(!!b.capital) - Number(!!a.capital))
const towns = regions.flatMap((r) => r.towns ?? [])
const cityKeys = new Map(
  [...cityRegions, ...cities1941].map((r) => [
    r.id,
    (r.city ?? '').toLocaleUpperCase(r.home === 'turkey' ? 'tr' : 'en'),
  ]),
)
// Largest pieces get first choice when a province includes detached islands.
const districts = regions
  .flatMap((r) => {
    if (!r.province || r.terrain === 'sea' || r.parent !== undefined) return []
    let area = 0
    for (let i = 0, j = r.polygon.length - 1; i < r.polygon.length; j = i++) {
      const a = r.polygon[i],
        b = r.polygon[j]
      area += a.x * b.y - b.x * a.y
    }
    const text = r.province.toLocaleUpperCase(r.home === 'turkey' ? 'tr' : 'en')
    return [{ r, text, area: Math.abs(area) * 0.5 }]
  })
  .sort((a, b) => b.area - a.area)
const flags = new Map<string, HTMLImageElement>()
const glyph: Record<Kind, string> = {
  infantry: '×',
  motor: '»',
  artillery: '●',
  tank: '▰',
  heavy: '▣',
  bomber: '✈',
  fighter: '✈',
  destroyer: '◆',
  battleship: '⚓',
  submarine: '⌁',
}
const labelPositions = nations
  .map((n) => {
    // Keep the initial name over the mainland, not between overseas
    // territories. A capital's connected component covers its home region.
    const connected = new Set([n.capital])
    for (const i of connected)
      for (const j of regions[i].neighbors) {
        if (regions[j].home === n.id) connected.add(j)
      }
    const r = [...connected].map((i) => regions[i]).filter((r) => r.parent === undefined)
    const base = regions[n.capital]
    const x = r.reduce((s, p) => s + p.x, 0) / r.length,
      y = r.reduce((s, p) => s + p.y, 0) / r.length
    const score = (p: Point) => Math.hypot(p.x - x, p.y - y) + Math.hypot(p.x - base.x, p.y - base.y) * 0.27
    const best = r.reduce((a, b) => (score(a) <= score(b) ? a : b), base)
    return { id: n.id, r: best, count: r.length }
  })
  .sort((a, b) => b.count - a.count)
const labels1941 = [
  ...labelPositions,
  ...states1941.map((n) => ({ id: n.id, r: regions[n.capital], count: n.id === 'vichy' ? 60 : 16 })),
]
const historicalLabels = [
  ...labelPositions,
  ...registry.slice(nations.length).map((n) => ({ id: n.id, r: regions[n.capital], count: 16 })),
]
function flagFor(country: string) {
  if (!flags.has(country)) {
    const image = new Image()
    image.src = flagURL(country)
    flags.set(country, image)
  }
  return flags.get(country)!
}
type C = CanvasRenderingContext2D
function drawFlag(ctx: C, country: string, x: number, y: number, w: number) {
  if (!nation[country]) return
  const pic = flagFor(country)
  if (!pic.complete || !pic.naturalWidth) return
  ctx.fillStyle = '#132437'
  ctx.fillRect(x - 1, y - 1, w + 2, w * 0.64 + 2)
  ctx.drawImage(pic, x, y, w, w * 0.64)
}
function plaque(c: C, x: number, y: number, country: string, name: string, important: boolean) {
  c.font = important ? 'bold 13px Barlow, sans-serif' : 'bold 12px Barlow, sans-serif'
  const half = Math.ceil(c.measureText(name).width / 2) + 16
  c.beginPath()
  c.roundRect(x - half, y - 10, half * 2, 20, 5)
  c.fillStyle = '#102136e6'
  c.fill()
  c.strokeStyle = important ? '#f6cd6d' : '#c6e4ff66'
  c.lineWidth = 1
  c.stroke()
  drawFlag(c, country, x - half + 5, y - 4.5, 14)
  c.fillStyle = important ? '#ffebaa' : '#ffffff'
  c.fillText(name, x + 9, y)
}
function title(c: C, x: number, y: number, label: string, color: string, size: number) {
  c.font = 'bold ' + size + 'px Barlow, sans-serif'
  c.lineWidth = 3
  c.strokeStyle = '#172c40d9'
  c.strokeText(label, x, y)
  c.fillStyle = color
  c.fillText(label, x, y)
}
function marker(c: C, p: Point, text: string, green = false) {
  c.font = '700 12px Barlow, sans-serif'
  const w = c.measureText(text).width + 16
  c.fillStyle = green ? '#0e4937ed' : '#152236eb'
  c.beginPath()
  c.roundRect(p.x - w / 2, p.y - 9, w, 19, 5)
  c.fill()
  c.fillStyle = green ? '#aaffc9' : '#ffda74'
  c.fillText(text, p.x, p.y)
}
function bars(c: C, x: number, y: number, progress: number, width: number, hue: string) {
  c.fillStyle = '#0e1c2fcb'
  c.fillRect(x - width * 0.5 - 1, y - 1, width + 2, 5)
  c.fillStyle = hue
  c.fillRect(x - width * 0.5, y, width * progress, 3)
}
// The lower priority geographic names must fit inside the projected
// province after panning, pinching and rotation. Reserve city and unit HUD
// rectangles first. Only visible labels participate in collision tests.
function provinceLabels(c: C, v: View, props: SceneProps, blocked: number[], shown: Set<string>) {
  const pixels = v.zoom * v.zoom * v.elevation
  const reach = Math.hypot(v.sw, v.sh / v.elevation) / (2 * v.zoom) + 2
  for (const { r, text, area } of districts) {
    if (area * pixels < 1200) break
    if (Math.abs(r.x - v.x) > reach || Math.abs(r.y - v.y) > reach) continue
    const active = props.selected === r.id
    const province = props.game?.provinces[r.id]
    if ((r.city && !active && v.zoom < 54) || shown.has(text) || province?.capture || province?.estimated)
      continue
    const point = locate(r.x, r.y, v)
    const x = point.x,
      y = point.y + (r.city ? Math.max(56, v.zoom * 0.56 + 24) : 0)
    if (x < 0 || x > v.sw || y < 10 || y > v.sh - 10) continue
    c.font = 'bold 11px "Barlow Condensed", sans-serif'
    const half = c.measureText(text).width / 2 + 4
    if (x < half || x > v.sw - half || area * pixels < half * 75) continue
    let fits = true
    for (let i = 0; i < blocked.length; i += 4) {
      if (
        Math.abs(blocked[i] - x) < blocked[i + 2] + half &&
        Math.abs(blocked[i + 1] - y) < blocked[i + 3] + 10
      ) {
        fits = false
        break
      }
    }
    if (
      !fits ||
      !contains(r, unproject({ x: x - half, y }, v)) ||
      !contains(r, unproject({ x: x + half, y }, v)) ||
      !contains(r, unproject({ x, y: y - 7 }, v)) ||
      !contains(r, unproject({ x, y: y + 7 }, v))
    )
      continue
    blocked.push(x, y, half, 10)
    shown.add(text)
    c.strokeStyle = '#172c40b8'
    c.lineWidth = 2.5
    c.strokeText(text, x, y)
    c.fillStyle = active ? '#ffec9a' : '#fcf2dede'
    c.fillText(text, x, y)
  }
}
const fontTR = (p: SceneProps) => p.lang === 'tr'
function drawCountryBall(
  c: C,
  x: number,
  y: number,
  r: number,
  owner: string,
  fierce: boolean,
  chosen: boolean,
  own: boolean,
) {
  c.save()
  // Soft elliptical contact shadow under the Countryball.
  c.beginPath()
  c.ellipse(x + r * 0.06, y + r * 0.78, r * 0.94, r * 0.42, 0, 0, Math.PI * 2)
  c.fillStyle = 'rgba(12, 18, 28, 0.36)'
  c.fill()

  // Spherical flag fill.
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.fillStyle = nation[owner]?.color ?? '#ffffff'
  c.fill()
  const flag = flagFor(owner)
  c.save()
  c.clip()
  if (flag.complete && flag.naturalWidth) {
    c.drawImage(flag, x - r * 1.38, y - r * 1.02, r * 2.76, r * 2.04)
  }
  // Glossy 3D spherical lighting: bright top-left gleam + gentle lower rim shading.
  const gloss = c.createRadialGradient(x - r * 0.34, y - r * 0.36, r * 0.08, x, y, r * 1.05)
  gloss.addColorStop(0, 'rgba(255, 255, 255, 0.34)')
  gloss.addColorStop(0.42, 'rgba(255, 255, 255, 0.05)')
  gloss.addColorStop(0.76, 'rgba(10, 14, 24, 0.10)')
  gloss.addColorStop(1, 'rgba(8, 12, 22, 0.36)')
  c.fillStyle = gloss
  c.fillRect(x - r, y - r, r * 2, r * 2)
  c.restore()

  // Bold cartoon ink outline so every Countryball pops off light and dark terrain.
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.strokeStyle = chosen ? '#ffe66a' : own ? '#11161f' : '#18141a'
  c.lineWidth = Math.max(1.4, Math.min(2.4, r * 0.17))
  c.stroke()

  // Expressive white Countryball eyes with crisp dark outlines facing the camera.
  if (r >= 6.5) {
    const eyeY = y - r * 0.06
    const eyeX = r * 0.31
    const rx = r * 0.185
    const ry = r * (fierce ? 0.21 : 0.255)
    c.fillStyle = '#fffef8'
    c.strokeStyle = '#14171f'
    c.lineWidth = Math.max(1, r * 0.11)
    for (const side of [-1, 1]) {
      c.save()
      c.translate(x + side * eyeX, eyeY)
      if (fierce) c.rotate(side * -0.22)
      c.beginPath()
      c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
      c.fill()
      c.stroke()
      if (fierce) {
        c.beginPath()
        c.moveTo(-rx * 1.15, -ry * 0.65)
        c.lineTo(rx * 1.15, -ry * 0.25)
        c.stroke()
      }
      c.restore()
    }
  }
  c.restore()
}

function drawOrderBadge(c: C, x: number, y: number, order: Order, own: boolean) {
  const attacking = order === 'attack' || order === 'advance'
  const guarding = order === 'guard' || order === 'defend'
  if (!attacking && !guarding) return
  const rad = 8.5
  c.save()
  c.beginPath()
  c.arc(x, y, rad, 0, Math.PI * 2)
  c.fillStyle = attacking ? (own ? '#39c868' : '#e54d42') : '#3bc86e'
  c.fill()
  c.strokeStyle = '#102218'
  c.lineWidth = 1.6
  c.stroke()
  c.strokeStyle = '#ffffff'
  c.fillStyle = '#ffffff'
  c.lineWidth = 1.5
  if (guarding) {
    c.beginPath()
    c.moveTo(x, y - 4.4)
    c.lineTo(x + 3.8, y - 2.6)
    c.lineTo(x + 3.4, y + 1.2)
    c.quadraticCurveTo(x, y + 4.8, x, y + 4.8)
    c.quadraticCurveTo(x - 3.4, y + 1.2, x - 3.4, y + 1.2)
    c.lineTo(x - 3.8, y - 2.6)
    c.closePath()
    c.stroke()
  } else {
    // Crisp crossed swords
    c.beginPath()
    c.moveTo(x - 3.6, y - 3.6)
    c.lineTo(x + 3.6, y + 3.6)
    c.moveTo(x + 3.6, y - 3.6)
    c.lineTo(x - 3.6, y + 3.6)
    c.stroke()
  }
  c.restore()
}

function drawSeaCard(c: C, x: number, y: number, name: string, sub: string) {
  c.save()
  c.font = '700 11px Barlow, sans-serif'
  const textW = Math.max(c.measureText(name).width, 46)
  const w = textW + 26
  const h = 24
  c.beginPath()
  c.roundRect(x - w / 2, y - h / 2, w, h, 4)
  c.fillStyle = '#f3eedde6'
  c.fill()
  c.strokeStyle = '#2c3542'
  c.lineWidth = 1.2
  c.stroke()
  // Small blue ocean tile badge
  c.fillStyle = '#4e8ac4'
  c.beginPath()
  c.roundRect(x - w / 2 + 4, y - 7, 13, 14, 3)
  c.fill()
  c.strokeStyle = '#233b54'
  c.lineWidth = 1
  c.stroke()
  c.textAlign = 'left'
  c.fillStyle = '#232830'
  c.fillText(name, x - w / 2 + 21, y - 3.5)
  c.font = '600 9px Barlow, sans-serif'
  c.fillStyle = '#5e6b78'
  c.fillText(sub, x - w / 2 + 21, y + 6)
  c.restore()
}

function drawPocketCallout(
  c: C,
  pocket: Pocket,
  v: View,
  lang: 'tr' | 'en',
  z: number,
  camera?: PerspectiveCamera,
) {
  const p = projectWorld(pocket.x, pocket.y, GROUND + 0.5, v, camera)
  if (!p.visible || p.x < -80 || p.y < -80 || p.x > v.sw + 80 || p.y > v.sh + 80) return
  const head = lang === 'tr' ? 'DÜŞMAN CEBE ALINDI!' : 'ENEMY POCKETED!'
  const detail =
    lang === 'tr'
      ? `${pocket.divisions} düşman birliği kesildi`
      : `${pocket.divisions} enemy ${pocket.divisions === 1 ? 'division' : 'divisions'} cut off`

  // Tilted parchment sticky card above the pocket.
  c.save()
  c.translate(p.x, p.y - 34)
  c.rotate(-0.06)
  c.font = '800 11px "Barlow Condensed", Barlow, sans-serif'
  const w = Math.max(c.measureText(head).width, c.measureText(detail).width) + 22
  const h = 30
  c.fillStyle = '#f8f2e1f2'
  c.strokeStyle = '#2a2d34'
  c.lineWidth = 1.6
  c.beginPath()
  c.roundRect(-w / 2, -h / 2, w, h, 3)
  c.fill()
  c.stroke()
  c.fillStyle = '#1f8a4c'
  c.fillText(head, 0, -5)
  c.font = '600 10px Barlow, sans-serif'
  c.fillStyle = '#2a3038'
  c.fillText(detail, 0, 7)
  c.restore()

  // Bold white black-outlined trapped manpower counter underneath the pocket.
  c.save()
  const count = formatHeadcount(pocket.manpower, lang)
  const tag = lang === 'tr' ? 'sıkıştı.' : 'trapped.'
  const size = Math.min(34, Math.max(18, z * 0.62))
  c.font = `900 ${Math.round(size)}px "Barlow Condensed", Barlow, sans-serif`
  c.lineWidth = 5
  c.strokeStyle = '#12151c'
  c.strokeText(count, p.x, p.y + 32)
  c.fillStyle = '#ffffff'
  c.fillText(count, p.x, p.y + 32)
  c.font = `800 ${Math.round(size * 0.44)}px Barlow, sans-serif`
  c.lineWidth = 3.6
  c.strokeText(tag, p.x, p.y + 32 - size * 0.16)
  c.fillStyle = '#fff5cc'
  c.fillText(tag, p.x, p.y + 32 - size * 0.16)
  c.restore()
}

export function paintHUD(
  el: HTMLCanvasElement,
  props: SceneProps,
  v: View,
  hits: Hit[],
  poses: Map<number, Pose>,
  models: Set<number>,
  clock: number,
  pockets?: Pocket[],
  camera?: PerspectiveCamera,
) {
  const dpr = Math.min(window.devicePixelRatio || 1, props.quality === 0 ? 1 : props.quality >= 2 ? 2 : 1.5)
  const w = Math.round(v.sw * dpr),
    h = Math.round(v.sh * dpr)
  if (el.width !== w || el.height !== h) {
    el.width = w
    el.height = h
  }
  const c = el.getContext('2d')
  if (!c) return
  c.setTransform(dpr, 0, 0, dpr, 0, 0)
  c.clearRect(0, 0, v.sw, v.sh)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  c.lineCap = 'round'
  const g = props.game,
    z = camera ? effectiveZoom(camera, v.sh) : v.zoom
  const proj = (x: number, y: number, h = GROUND) => projectWorld(x, y, h, v, camera)
  const ids = new Set(props.unitIds ?? [])
  if (g) {
    // Roads are on the HUD canvas above WebGL. Punch out the silhouettes
    // in one pass so overlapping routes never paint over a 3D unit's face.
    const movement = movementRoutes(g, props.country, poses, ids, v, camera)
    if (movement.layers.some((layer) => layer.lines.length)) {
      paintRoutes(c, movement, clock)
      for (const eta of movement.times) {
        const seconds = Math.ceil(eta.seconds)
        marker(c, eta, Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0'))
      }
      c.save()
      c.globalCompositeOperation = 'destination-out'
      c.fillStyle = '#000'
      c.beginPath()
      for (const id of models) {
        const pose = poses.get(id)
        if (!pose || pose.screen.x < -5000) continue
        const { x, y } = pose.screen
        c.moveTo(x + pose.radius + 1, y)
        c.arc(x, y, pose.radius + 1, 0, Math.PI * 2)
      }
      c.fill()
      c.restore()
    }
  }
  const drawProvinces = !camera && z >= 32 && props.mode === 'play'
  const blocked: number[] = []
  const shown = new Set<string>()
  const occupiedCities = new Map<number, number>()
  const cityCaptions: number[] = []
  // Keep nearby city text away from troops and their strength badges.
  const troopBounds: number[] = []
  for (const p of poses.values()) {
    if (p.screen.x < -5000) continue
    const id = p.entity.region
    if (drawProvinces) {
      const { x, y } = p.screen,
        pad = p.radius + 10
      if (x >= -pad && y >= -pad && x <= v.sw + pad && y <= v.sh + pad) blocked.push(x, y, pad, pad)
    }
    if (
      z >= 17 &&
      isLand(p.entity) &&
      p.screen.x >= -40 &&
      p.screen.x <= v.sw + 40 &&
      p.screen.y >= -40 &&
      p.screen.y <= v.sh + 40
    )
      troopBounds.push(p.screen.x, p.screen.y, p.radius + 6)
    if (regions[id].city && isLand(p.entity))
      occupiedCities.set(id, Math.max(occupiedCities.get(id) ?? 0, p.screen.y + p.radius + 18))
  }
  if (drawProvinces) {
    for (const id of models) {
      const p = poses.get(id)
      if (!p) continue
      const u = p.entity,
        city = regions[u.region]
      if (u.owner !== props.country || !city.city || !isLand(u) || u.path.length || u.tx !== undefined)
        continue
      const anchor = locate(city.x, city.y, v)
      garrisonPin(c, p.screen.x, p.screen.y, p.radius, anchor.x, anchor.y)
    }
  }
  const taken = new Set<number>()
  const onMap = (p: Point, m = 40) => p.x > -m && p.x < v.sw + m && p.y > -m && p.y < v.sh + m
  if (z < 28 || props.mode === 'select') {
    for (const { id, r, count } of (g?.countries.vichy && !g.chronicle) || props.previewOwners
      ? labels1941
      : g?.chronicle
        ? historicalLabels
        : labelPositions) {
      const current =
        (props.layer === 'sovereignty' ? g?.chronicle?.titles[r.id] : undefined) ??
        g?.provinces[r.id]?.owner ??
        props.previewOwners?.[r.id] ??
        id
      if (current !== id) continue
      const p = proj(r.x, r.y)
      if (!p.visible || !onMap(p, 1)) continue
      const selected = id === props.country
      if (!selected && Math.sqrt(count) * p.scale < Math.min(38, 27 + p.scale * 0.68)) continue
      const k = Math.floor(p.y / 24) * 1000 + Math.floor(p.x / 64)
      if (!selected && (taken.has(k) || taken.has(k + 1) || taken.has(k - 1))) continue
      taken.add(k)
      const text = nation[id][props.lang].toLocaleUpperCase(fontTR(props) ? 'tr' : 'en')
      const size = selected ? 16 : Math.max(10, Math.min(16, Math.sqrt(count) * p.scale * 0.13))
      title(c, p.x, p.y, text, selected ? '#ffed99' : '#fffceb', size)
      if (selected || (props.mode === 'select' && z > 7)) drawFlag(c, id, p.x - 11, p.y - 27, 22)
    }
  }
  if (z >= 15 || props.mode === 'select')
    for (const r of (g?.countries.vichy && !g.chronicle) || props.previewOwners ? cities1941 : cityRegions) {
      if (!r.capital && z < 22) continue
      const p = proj(r.x, r.y)
      if (!p.visible || !onMap(p)) continue
      if (camera && p.scale < 12) continue
      const localZ = camera ? p.scale : z
      const province = g?.provinces[r.id],
        country = province?.owner ?? props.previewOwners?.[r.id] ?? r.home
      const occupied = occupiedCities.get(r.id)
      if (drawProvinces) {
        shown.add(cityKeys.get(r.id)!)
        const size = Math.max(32, localZ * 0.56)
        blocked.push(p.x, p.y, size, size + 10)
      }
      if (occupied) {
        const below = Math.max(p.y + 6, occupied) + 12
        const cityName = (r.capital ? '★ ' : '') + (r.city || '')
        plaque(c, p.x, below, country, cityName, true)
        cityCaptions.push(p.x, below, c.measureText(cityName).width / 2 + 18)
        if (drawProvinces)
          blocked.push(p.x, below, Math.max(48, c.measureText(r.city || '').width / 2 + 24), 12)
        continue
      }
      const y = p.y - (r.capital ? 0.77 : 0.4) * cityScale * localZ * (camera ? 0.45 : v.lift)
      if (localZ < 22 && props.mode === 'select') {
        c.beginPath()
        c.arc(p.x, p.y, 2.5, 0, Math.PI * 2)
        c.fillStyle = '#fff2b6'
        c.fill()
        continue
      }
      if (!r.capital) {
        const halfWidth = Math.max(18, (r.city?.length || 0) * 3)
        let covered = false
        for (let i = 0; i < troopBounds.length; i += 3) {
          const pad = troopBounds[i + 2]
          if (
            Math.abs(troopBounds[i] - p.x) <= halfWidth + pad &&
            Math.abs(troopBounds[i + 1] - (p.y + 12)) <= pad + 6
          ) {
            covered = true
            break
          }
        }
        if (covered) continue
      }
      if (!r.capital && localZ < 38 && taken.has(Math.floor(y / 24) * 1000 + Math.floor(p.x / 64))) continue
      taken.add(Math.floor(y / 24) * 1000 + Math.floor(p.x / 64))
      const city = (r.capital ? '★ ' : '') + (r.city || nation[r.home]?.[props.lang] || '')
      // A coastal city pair can straddle two grid cells while sharing the
      // same text span. Compare visible captions, capitals first.
      const plaqueMode = (camera ? localZ >= 30 : localZ >= 54) && props.mode === 'play'
      const half = city.length * 3.5 + (plaqueMode ? 19 : 3)
      let overlaps = false
      for (let i = 0; !r.capital && i < cityCaptions.length; i += 3) {
        if (
          Math.abs(cityCaptions[i] - p.x) < cityCaptions[i + 2] + half &&
          Math.abs(cityCaptions[i + 1] - p.y - 12) < (plaqueMode ? 22 : 16)
        ) {
          overlaps = true
          break
        }
      }
      if (overlaps) continue
      cityCaptions.push(p.x, p.y + 12, half)
      if (plaqueMode) {
        plaque(c, p.x, p.y + 12, country, city, Boolean(r.capital))
      } else {
        c.strokeStyle = '#2b3748'
        c.lineWidth = 1.8
        c.beginPath()
        c.moveTo(p.x, y - 19)
        c.lineTo(p.x, y)
        c.stroke()
        drawFlag(c, country, p.x + 1, y - 20, r.capital ? 17 : 13)
        title(c, p.x, p.y + 12, city, r.capital ? '#fff4b6' : '#ffffff', r.capital ? 13 : 11)
      }
      if (drawProvinces) blocked.push(p.x, p.y + 12, c.measureText(r.city || '').width / 2 + 13, 12)
      if (localZ > 35 && g && province?.visible !== false) {
        const f = province?.build
        if (f) {
          const tags = [
            f.airfield ? '✈' : '',
            f.port ? '⚓' : '',
            f.armor ? '▰' : '',
            f.factory ? '⚙' : '',
          ].filter(Boolean)
          if (tags.length) title(c, p.x, p.y + 26, tags.join(' '), '#ffffff', 11)
        }
      }
    }
  hits.length = 0
  if (!g) return
  if (drawProvinces) provinceLabels(c, v, props, blocked, shown)
  if (drawProvinces && v.zoom >= 48) {
    for (const town of towns) {
      const { x, y } = locate(town.x, town.y, v)
      if (x < 36 || y < 12 || x > v.sw - 36 || y > v.sh - 12) continue
      c.font = 'bold 11px "Barlow Condensed", sans-serif'
      const half = c.measureText(town.name).width / 2 + 8
      let fits = true
      for (let i = 0; i < blocked.length; i += 4) {
        if (
          Math.abs(blocked[i] - x) < blocked[i + 2] + half &&
          Math.abs(blocked[i + 1] - y) < blocked[i + 3] + 16
        ) {
          fits = false
          break
        }
      }
      if (!fits) continue
      blocked.push(x, y, half, 17)
      c.fillStyle = '#fff1d4'
      c.beginPath()
      c.arc(x, y, 2, 0, Math.PI * 2)
      c.fill()
      title(c, x, y + 10, town.name, '#fff1d4', 11)
    }
  }
  // Build fast lookup from commander ID to order for crisp green shield / crossed-sword badges.
  const orderByCommander = new Map<number, Order>()
  for (const cmd of g.commanders) orderByCommander.set(cmd.id, cmd.order)

  if (z >= 10 && z <= 64 && props.mode === 'play') {
    const seaWord = props.lang === 'tr' ? 'Deniz' : 'Sea'
    for (const s of seaLabels) {
      const sp = proj(s.x, s.y, GROUND)
      if (!sp.visible || !onMap(sp, -20)) continue
      drawSeaCard(c, sp.x, sp.y, props.lang === 'tr' ? s.tr : s.en, seaWord)
    }
  }

  for (const [key, p] of poses) {
    const u = p.entity,
      ground = isLand(u),
      own = u.owner === props.country
    if (p.screen.x < -5000 || !onMap(p.screen, 100)) continue
    const chosen = own && p.members.some((m) => ids.has(m.id))
    const { x, y } = p.screen,
      r = Math.max(ground ? 7.5 : 5, p.radius),
      size = 2 * r
    const actual = models.has(key)
    const cmdOrder = u.commander !== undefined ? orderByCommander.get(u.commander) : undefined
    const fierce = cmdOrder === 'attack' || cmdOrder === 'advance' || g.elapsed - p.attack < 1.2
    if (chosen) selectionSight(c, x, y, r + 3)
    if (own) hits.push({ id: u.id, x, y, radius: Math.max(r + 4, 14), region: u.region })
    if (!actual) {
      if (ground) {
        drawCountryBall(c, x, y, r, u.owner, fierce, chosen, own)
      } else {
        c.save()
        c.beginPath()
        c.arc(x, y, r, 0, Math.PI * 2)
        c.fillStyle = nation[u.owner]?.color ?? '#ffffff'
        c.fill()
        c.strokeStyle = '#172233'
        c.lineWidth = r < 4 ? 1 : 1.6
        c.stroke()
        title(c, x, y + 0.25, glyph[u.kind], '#ffe66c', 10)
        c.restore()
      }
    }
    if (ground && r >= 7 && u.kind !== 'infantry') {
      const d = Math.min(8.5, Math.max(5, r * 0.4)),
        a = x + r * 0.72,
        b = y - r * 0.66
      c.beginPath()
      c.arc(a, b, d, 0, Math.PI * 2)
      c.fillStyle = '#182230'
      c.fill()
      c.strokeStyle = u.kind === 'artillery' ? '#ffab64' : u.kind === 'motor' ? '#78dfeb' : '#ffdf73'
      c.lineWidth = 1.3
      c.stroke()
      c.fillStyle = '#fff'
      c.font = 'bold ' + Math.round(d * 1.45) + 'px sans-serif'
      c.fillText(u.kind === 'artillery' ? '✛' : glyph[u.kind], a, b)
    }
    const hp =
      p.members.reduce((sum, m) => sum + m.hp, 0) / p.members.reduce((sum, m) => sum + stats[m.kind].hp, 0)
    // Screenshot-style dark division counter pill + bright HP bar + green order badge.
    if (p.members.length > 1 || (ground && (chosen || r >= 7.5))) {
      const selected = chosen ? p.members.reduce((n, m) => n + Number(ids.has(m.id)), 0) : 0
      const partial = selected > 0 && selected < p.members.length
      const n = partial ? selected + '/' + p.members.length : String(p.members.length)
      const compact = r < 8.5 && !chosen
      const h = compact ? 13 : r > 15 ? 17 : 15
      const w = Math.max(compact ? 18 : 30, (compact ? 8 : 16) + n.length * 7.5)
      const b = y + r + h / 2 - 1
      const left = x - w / 2
      c.beginPath()
      c.roundRect(left, b - h / 2, w, h, 4)
      c.fillStyle = chosen ? '#343c2e' : '#232730eb'
      c.fill()
      c.strokeStyle = partial ? '#86ffce' : chosen ? '#ffe66a' : '#0f1218'
      c.lineWidth = chosen ? 2 : 1.3
      c.stroke()
      if (!compact) {
        c.fillStyle = chosen ? '#ffe66a' : own ? '#f5efe0' : '#e34842'
        c.beginPath()
        c.roundRect(left + 2.5, b - h / 2 + 2.5, 3, h - 5, 1.5)
        c.fill()
      }
      c.font = '800 ' + (h - 2) + 'px Barlow, sans-serif'
      c.fillStyle = '#ffffff'
      c.fillText(n, x + (compact ? 0 : 2), b + 0.5)
      bars(
        c,
        x,
        b + h / 2 + 3.5,
        Math.min(1, hp),
        w - 2,
        hp < 0.35 ? '#f24b3d' : own ? '#52e373' : '#ef655a',
      )
      if (ground && cmdOrder && r >= 8.5 && (own || z >= 18)) {
        drawOrderBadge(c, left + w + 10, b, cmdOrder, own)
      }
      if (own) hits.push({ id: u.id, x, y: b, radius: Math.max(h * 0.65, 12), region: u.region })
    } else if (hp < 0.995 || chosen)
      bars(
        c,
        x,
        y - r - 6,
        Math.min(1, hp),
        Math.max(14, Math.min(42, size)),
        hp < 0.35 ? '#f24b3d' : '#52e373',
      )
    if (p.members.some((m) => m.supplied === false)) {
      c.save()
      c.beginPath()
      c.arc(x - r * 0.78, y - r * 0.78, 6.5, 0, Math.PI * 2)
      c.fillStyle = '#d93829'
      c.fill()
      c.strokeStyle = '#181014'
      c.lineWidth = 1.4
      c.stroke()
      c.fillStyle = '#fff9d6'
      c.font = '900 10px Barlow, sans-serif'
      c.fillText('!', x - r * 0.78, y - r * 0.75)
      c.restore()
    }
  }
  if (pockets?.length && props.mode === 'play') {
    for (const pocket of pockets.slice(0, 4)) drawPocketCallout(c, pocket, v, props.lang, z, camera)
  }
  const battles = battleSnapshot(g, props.country)
  for (const i of battles.active) {
    const province = g.provinces[i]
    const r = regions[i],
      p = proj(r.x, r.y, GROUND)
    if (!p.visible || !onMap(p)) continue
    if (province.capture && province.visible !== false) {
      const friendly = province.attacker === props.country
      // On a busy front, tint the capture progress by direction. Reflect
      // only the filtered province data already used for the percentage.
      if (p.scale > 28) {
        const radius = Math.min(30, p.scale * 0.43)
        c.beginPath()
        c.arc(p.x, p.y, radius, -Math.PI * 0.5, Math.PI * (province.capture / 50 - 0.5))
        c.lineWidth = 5
        c.strokeStyle = '#122136bf'
        c.stroke()
        c.lineWidth = 2.4
        c.strokeStyle = friendly ? '#9bffd9' : '#ff784f'
        c.stroke()
      }
      marker(c, { x: p.x, y: p.y + 35 }, Math.floor(province.capture) + '%', friendly)
      bars(c, p.x, p.y + 46, Math.min(1, province.capture / 100), 41, friendly ? '#88f4c4' : '#ff784f')
    } else if (province.estimated && p.scale > 17 && province.visible === false) {
      title(c, p.x, p.y, '≈' + province.estimated + ' ?', '#dbc4b8', 12)
    }
  }
  for (const [id, strength] of battles.shares) {
    const r = regions[id],
      point = proj(r.x, r.y)
    if (!point.visible || !onMap(point)) continue
    const y = point.y + (g.provinces[id].capture ? -32 : point.scale > 20 ? 38 : 20)
    marker(c, { x: point.x, y }, '⚔ ' + strength + '%', strength >= 50)
    c.fillStyle = '#dd5248'
    c.fillRect(point.x - 24, y + 10, 48, 5)
    c.fillStyle = '#64e9a7'
    c.fillRect(point.x - 24, y + 10, (48 * strength) / 100, 5)
  }
  for (const s of g.shots.slice(-42)) {
    const age = g.elapsed - s.time
    if (age < 0 || age > 1.4) continue
    const p = proj(s.to.x, s.to.y, GROUND + 0.54)
    if (!p.visible) continue
    // Match the shell arrival in Salvos. A short expanding ring helps
    // locate the impact point even among stacked strength labels.
    if (p.scale > 16 && age >= 0.29 && age < 0.64 && onMap(p)) {
      const t = (age - 0.29) / 0.35
      c.globalAlpha = 0.83 * (1 - t)
      c.beginPath()
      c.arc(p.x, p.y, 4 + Math.min(28, p.scale * 0.43) * Math.sqrt(t), 0, Math.PI * 2)
      c.lineWidth = 2.8 - 1.7 * t
      c.strokeStyle = '#ffda83'
      c.stroke()
    }
    c.globalAlpha = Math.max(0, 1 - age * 0.72)
    title(c, p.x, p.y - 11 - age * 24, '−' + Math.round(s.damage), '#ffbd69', 14)
  }
  c.globalAlpha = 1
}

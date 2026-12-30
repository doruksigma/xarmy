import { cityScale } from './city-layout'
import { cities1941 } from '../occupation1941'
import { garrisonPin, selectionSight } from './insignia'
import { nation, regions, nations, states1941, registry } from '../atlas'
import { battleSnapshot } from './battles'
import { stats } from '../balance'
import { flagURL } from '../Models'
import { isLand, type Pose } from './spacing'
import { movementRoutes, paintRoutes } from './routes'
import { contains } from '../ground-routes'
import type { Point, SceneProps, Kind } from '../contract'
import { GROUND, locate, unproject, type View } from './camera'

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
export function paintHUD(
  el: HTMLCanvasElement,
  props: SceneProps,
  v: View,
  hits: Hit[],
  poses: Map<number, Pose>,
  models: Set<number>,
  clock: number,
) {
  const dpr = Math.min(window.devicePixelRatio || 1, props.quality === 0 ? 1 : 1.5)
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
    z = v.zoom
  const ids = new Set(props.unitIds ?? [])
  if (g) {
    // Roads are on the HUD canvas above WebGL. Punch out the silhouettes
    // in one pass so overlapping routes never paint over a 3D unit's face.
    const movement = movementRoutes(g, props.country, poses, ids, v)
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
        if (!pose) continue
        const { x, y } = pose.screen
        c.moveTo(x + pose.radius + 1, y)
        c.arc(x, y, pose.radius + 1, 0, Math.PI * 2)
      }
      c.fill()
      c.restore()
    }
  }
  const drawProvinces = z >= 32 && props.mode === 'play'
  const blocked: number[] = []
  const shown = new Set<string>()
  const occupiedCities = new Map<number, number>()
  const cityCaptions: number[] = []
  // Keep nearby city text away from troops and their strength badges.
  const troopBounds: number[] = []
  for (const p of poses.values()) {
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
  if (z < 23 || props.mode === 'select') {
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
      const p = locate(r.x, r.y, v)
      if (!onMap(p, 1)) continue
      const selected = id === props.country
      if (!selected && Math.sqrt(count) * z < Math.min(38, 27 + z * 0.68)) continue
      const k = Math.floor(p.y / 24) * 1000 + Math.floor(p.x / 64)
      if (!selected && (taken.has(k) || taken.has(k + 1) || taken.has(k - 1))) continue
      taken.add(k)
      const text = nation[id][props.lang].toLocaleUpperCase(fontTR(props) ? 'tr' : 'en')
      const size = selected ? 16 : Math.max(10, Math.min(16, Math.sqrt(count) * z * 0.13))
      title(c, p.x, p.y, text, selected ? '#ffed99' : '#fffceb', size)
      if (selected || (props.mode === 'select' && z > 7)) drawFlag(c, id, p.x - 11, p.y - 27, 22)
    }
  }
  if (z >= 17 || props.mode === 'select')
    for (const r of (g?.countries.vichy && !g.chronicle) || props.previewOwners ? cities1941 : cityRegions) {
      if (!r.capital && z < 26) continue
      const p = locate(r.x, r.y, v)
      if (!onMap(p)) continue
      const province = g?.provinces[r.id],
        country = province?.owner ?? props.previewOwners?.[r.id] ?? r.home
      const occupied = occupiedCities.get(r.id)
      if (drawProvinces) {
        shown.add(cityKeys.get(r.id)!)
        const size = Math.max(32, z * 0.56)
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
      const y = p.y - (r.capital ? 0.77 : 0.4) * cityScale * z * v.lift
      if (z < 22 && props.mode === 'select') {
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
      if (!r.capital && z < 38 && taken.has(Math.floor(y / 24) * 1000 + Math.floor(p.x / 64))) continue
      taken.add(Math.floor(y / 24) * 1000 + Math.floor(p.x / 64))
      const city = (r.capital ? '★ ' : '') + (r.city || nation[r.home]?.[props.lang] || '')
      // A coastal city pair can straddle two grid cells while sharing the
      // same text span. Compare visible captions, capitals first.
      const plaqueMode = z >= 54 && props.mode === 'play'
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
      if (z > 35 && g && province?.visible !== false) {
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
  for (const [key, p] of poses) {
    const u = p.entity,
      ground = isLand(u),
      own = u.owner === props.country
    if (!onMap(p.screen, 100)) continue
    const chosen = own && p.members.some((m) => ids.has(m.id))
    const { x, y } = p.screen,
      r = p.radius,
      size = 2 * r
    const actual = models.has(key)
    if (chosen) selectionSight(c, x, y, r + 2)
    if (own) hits.push({ id: u.id, x, y, radius: r + 1, region: u.region })
    if (!actual) {
      c.save()
      c.beginPath()
      c.arc(x, y, r, 0, Math.PI * 2)
      c.fillStyle = nation[u.owner]?.color ?? '#ffffff'
      c.fill()
      if (ground) {
        const flag = flagFor(u.owner)
        c.save()
        c.clip()
        if (flag.complete && flag.naturalWidth) c.drawImage(flag, x - r * 1.35, y - r, r * 2.7, r * 2)
        c.restore()
      }
      c.strokeStyle = '#172233'
      c.lineWidth = r < 4 ? 1 : 1.6
      c.stroke()
      if (!ground) title(c, x, y + 0.25, glyph[u.kind], '#ffe66c', 10)
      c.restore()
    }
    // All ground types use the same national miniature. A small insignia
    // distinguishes their role even when two adjacent balls have the same flag.
    if (ground && r >= 5 && u.kind !== 'infantry') {
      const d = Math.min(10, Math.max(5, r * 0.45)),
        a = x + r * 0.68,
        b = y + r * 0.65
      c.beginPath()
      c.arc(a, b, d, 0, Math.PI * 2)
      c.fillStyle = '#122539'
      c.fill()
      c.strokeStyle = u.kind === 'artillery' ? '#ffab64' : u.kind === 'motor' ? '#78dfeb' : '#ffdf73'
      c.lineWidth = 1.2
      c.stroke()
      c.fillStyle = '#fff'
      c.font = 'bold ' + Math.round(d * 1.6) + 'px sans-serif'
      c.fillText(u.kind === 'artillery' ? '✛' : glyph[u.kind], a, b)
    }
    const hp =
      p.members.reduce((sum, m) => sum + m.hp, 0) / p.members.reduce((sum, m) => sum + stats[m.kind].hp, 0)
    // Keep the face visible. Collapse the tab to a counter at strategic
    // zoom and omit singletons there, so long lines don't become solid bars.
    if (p.members.length > 1 || (ground && (chosen || r >= 8))) {
      const selected = chosen ? p.members.reduce((n, m) => n + Number(ids.has(m.id)), 0) : 0
      const partial = selected > 0 && selected < p.members.length
      const n = partial ? selected + '/' + p.members.length : String(p.members.length)
      const compact = r < 8 && !chosen
      const h = compact ? 12 : r > 17 ? 16 : 14
      const w = Math.max(compact ? 15 : 27, (compact ? 6 : 14) + n.length * 7)
      const b = y + r + h / 2 - 2
      const left = x - w / 2
      c.beginPath()
      c.roundRect(left, b - h / 2, w, h, 3)
      c.fillStyle = chosen ? '#414438' : '#26262e'
      c.fill()
      c.strokeStyle = partial ? '#86ffce' : chosen ? '#fff493' : own ? '#e1b868' : '#cba795'
      c.lineWidth = chosen ? 1.8 : 1
      c.stroke()
      if (!compact) {
        c.fillStyle = own ? '#efc468' : '#d78165'
        c.fillRect(left + 2, b - h / 2 + 2, 2.5, h - 4)
      }
      c.font = 'bold ' + (h - 2) + 'px Barlow, sans-serif'
      c.fillStyle = '#fff8e6'
      c.fillText(n, x + (compact ? 0 : 1), b)
      if (!compact || hp < 0.995)
        bars(c, x, b + h / 2 + 3, Math.min(1, hp), w - 2, hp < 0.35 ? '#fd5343' : own ? '#8fdd8e' : '#88b3e6')
      if (own) hits.push({ id: u.id, x, y: b, radius: h * 0.5, region: u.region })
    } else if (hp < 0.995 || chosen)
      bars(
        c,
        x,
        y - r - 6,
        Math.min(1, hp),
        Math.max(13, Math.min(42, size)),
        hp < 0.35 ? '#fd5343' : '#7bee8b',
      )
    if (p.members.some((m) => m.supplied === false)) title(c, x - r * 0.76, y - r * 0.8, '!', '#ff995a', 15)
  }
  const battles = battleSnapshot(g, props.country)
  for (const i of battles.active) {
    const province = g.provinces[i]
    const r = regions[i],
      p = locate(r.x, r.y, v, GROUND)
    if (!onMap(p)) continue
    if (province.capture && province.visible !== false) {
      const friendly = province.attacker === props.country
      // On a busy front, tint the capture progress by direction. Reflect
      // only the filtered province data already used for the percentage.
      if (z > 28) {
        const radius = Math.min(30, z * 0.43)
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
    } else if (province.estimated && z > 17 && province.visible === false) {
      title(c, p.x, p.y, '≈' + province.estimated + ' ?', '#dbc4b8', 12)
    }
  }
  for (const [id, strength] of battles.shares) {
    const r = regions[id],
      point = locate(r.x, r.y, v)
    if (!onMap(point)) continue
    const y = point.y + (g.provinces[id].capture ? -32 : z > 20 ? 38 : 20)
    marker(c, { x: point.x, y }, '⚔ ' + strength + '%', strength >= 50)
    c.fillStyle = '#dd5248'
    c.fillRect(point.x - 24, y + 10, 48, 5)
    c.fillStyle = '#64e9a7'
    c.fillRect(point.x - 24, y + 10, (48 * strength) / 100, 5)
  }
  for (const s of g.shots.slice(-42)) {
    const age = g.elapsed - s.time
    if (age < 0 || age > 1.4) continue
    const p = locate(s.to.x, s.to.y, v, GROUND + 0.54)
    // Match the shell arrival in Salvos. A short expanding ring helps
    // locate the impact point even among stacked strength labels.
    if (z > 16 && age >= 0.29 && age < 0.64 && onMap(p)) {
      const t = (age - 0.29) / 0.35
      c.globalAlpha = 0.83 * (1 - t)
      c.beginPath()
      c.arc(p.x, p.y, 4 + Math.min(28, z * 0.43) * Math.sqrt(t), 0, Math.PI * 2)
      c.lineWidth = 2.8 - 1.7 * t
      c.strokeStyle = '#ffda83'
      c.stroke()
    }
    c.globalAlpha = Math.max(0, 1 - age * 0.72)
    title(c, p.x, p.y - 11 - age * 24, '−' + Math.round(s.damage), '#ffbd69', 14)
  }
  c.globalAlpha = 1
}

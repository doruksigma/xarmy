import { Vector3, type PerspectiveCamera } from 'three'
import { nation, regions } from '../atlas'
import { stats } from '../balance'
import type { Game, SceneProps } from '../contract'
import { flagURL } from '../models/flags'
import { GROUND } from './camera'
import { movementRoutes, paintRoutes } from './routes'
import type { Hit } from './labels'
import { isLand, type Pose } from './spacing'
import { firstPerson, OVERVIEW_DEPTH, viewDepth, WALKER_SIZE } from './walk'
import type { WalkerPose } from './WalkerModel'

const cities = regions.filter((r) => r.city)
const capitals = cities.filter((r) => r.capital)
const flags = new Map<string, HTMLImageElement>()
const vector = new Vector3()
type Screen = { width: number; height: number }

// Use CSS pixels for both the overlay and the pointer hit list. Do not use the
// overhead map's projection or the GPU drawing buffer size in this view.
export function closeProjection(
  camera: PerspectiveCamera,
  size: Screen,
  x: number,
  y: number,
  height: number,
) {
  vector.set(x, height, y).applyMatrix4(camera.matrixWorldInverse)
  const depth = -vector.z
  if (depth < camera.near || depth > camera.far) return
  vector.applyMatrix4(camera.projectionMatrix)
  if (Math.abs(vector.x) > 1 || Math.abs(vector.y) > 1) return
  return {
    x: ((1 + vector.x) * size.width) / 2,
    y: ((1 - vector.y) * size.height) / 2,
    scale: (size.height * camera.projectionMatrix.elements[5]) / (2 * depth),
    depth,
  }
}
type Block = { x: number; y: number; w: number; h: number }
function overlaps(blocks: Block[], x: number, y: number, w: number, h: number) {
  return blocks.some((b) => Math.abs(b.x - x) < b.w + w && Math.abs(b.y - y) < b.h + h)
}
type Context = CanvasRenderingContext2D
function pill(c: Context, x: number, y: number, half: number, edge: string) {
  c.beginPath()
  c.roundRect(x - half, y - 10, 2 * half, 20, 6)
  c.fillStyle = '#0c2034ed'
  c.fill()
  c.lineWidth = 1
  c.strokeStyle = edge
  c.stroke()
}

// A full theater can fit on a phone. Keep the labels in screen pixels and
// place the selected army first, then our other stacks, then visible rivals.
// A fixed number of attempts per candidate bounds dense front lines.
type Marker = { pose: Pose; x: number; y: number; half: number; text: string; chosen: number; own: boolean }
const shifts = [
  [0, 0],
  [0, -24],
  [0, 24],
  [34, 0],
  [-34, 0],
]
export function overviewMarkers(
  camera: PerspectiveCamera,
  size: Screen,
  game: Game,
  poses: Map<number, Pose>,
  country: string,
  selected: Set<number>,
  blocks: Block[] = [],
) {
  const tiers: Marker[][] = [[], [], [], [], []]
  for (const pose of poses.values()) {
    const u = pose.entity
    if (game.provinces[u.region]?.visible === false) continue
    // Unmounted 3D models do not refresh pose.render while outside the roster.
    const pos = closeProjection(camera, size, pose.x, pose.y, pose.height)
    if (!pos) continue
    const own = u.owner === country
    const chosen = own && selected.size ? pose.members.reduce((n, m) => n + Number(selected.has(m.id)), 0) : 0
    const n = pose.members.length
    const text = isLand(u)
      ? chosen && chosen < n
        ? chosen + '/' + n
        : String(n)
      : stats[u.kind].tech === 'air'
        ? '✈'
        : '⚓'
    const half = 12 + text.length * 3.5
    const tier = chosen ? 0 : (own ? 1 : 3) + Number(n === 1)
    tiers[tier].push({ pose, x: pos.x, y: pos.y, half, text, chosen, own })
  }
  const placed: Marker[] = []
  const limit = Math.min(96, Math.max(12, Math.floor((size.width * size.height) / 14500)))
  for (const tier of tiers) {
    for (const marker of tier) {
      const { half } = marker
      for (const [dx, dy] of shifts) {
        const x = Math.round(marker.x + dx),
          y = Math.round(marker.y + dy)
        if (x < half || y < 11 || x > size.width - half || y > size.height - 11) continue
        if (overlaps(blocks, x, y, half + 2, 12)) continue
        blocks.push({ x, y, w: half, h: 10 })
        placed.push({ ...marker, x, y })
        if (placed.length >= limit) return placed
        break
      }
    }
  }
  return placed
}

function flagFor(owner: string) {
  let flag = flags.get(owner)
  if (!flag) {
    flag = new Image()
    flag.src = flagURL(owner)
    flags.set(owner, flag)
  }
  return flag
}

export function closeUnits(
  camera: PerspectiveCamera,
  size: Screen,
  game: Game,
  poses: Map<number, Pose>,
  models: Set<number>,
  player: ReturnType<typeof closeProjection>,
) {
  // Only the visible 3D roster is pickable. p.render includes the garrison
  // and runway offsets, which can be quite large at character height.
  const troops = []
  for (const id of models) {
    const p = poses.get(id)
    if (!p) continue
    const u = p.entity
    if (game.provinces[u.region]?.visible === false) continue
    const land = isLand(u)
    const pos = closeProjection(
      camera,
      size,
      p.render.x,
      p.render.y,
      p.height + p.size * (land ? 0.43 : 0.21),
    )
    if (!pos) continue
    const radius = Math.max(5, pos.scale * p.size * (land ? 0.45 : 0.53))
    troops.push({ p, pos, radius })
  }
  troops.sort((a, b) => a.pos.depth - b.pos.depth)
  // Prefer the foremost model if two centers coincide. The camera may
  // also be looking directly through the player's back at a garrison.
  const occupied: Block[] = []
  return troops.filter(({ pos, radius }) => {
    const { x, y } = pos
    if (
      player &&
      pos.depth > player.depth &&
      Math.abs(player.x - x) < player.scale * WALKER_SIZE * 0.3 &&
      Math.abs(player.y - y) < player.scale * WALKER_SIZE * 0.5
    )
      return false
    if (overlaps(occupied, x, y, 0, 0)) return false
    occupied.push({ x, y, w: radius * 0.55, h: radius * 0.55 })
    return true
  })
}

export function paintCloseHUD(
  el: HTMLCanvasElement,
  props: SceneProps,
  camera: PerspectiveCamera,
  size: Screen,
  hits: Hit[],
  poses: Map<number, Pose>,
  models: Set<number>,
  avatar: WalkerPose,
) {
  hits.length = 0
  const game = props.game
  const { width, height } = size
  const dpr = Math.min(window.devicePixelRatio || 1, props.quality ? 1.5 : 1)
  const pixelWidth = Math.round(width * dpr),
    pixelHeight = Math.round(height * dpr)
  if (el.width !== pixelWidth || el.height !== pixelHeight) {
    el.width = pixelWidth
    el.height = pixelHeight
  }
  const c = el.getContext('2d')
  if (!c || !game) return
  c.setTransform(dpr, 0, 0, dpr, 0, 0)
  c.clearRect(0, 0, width, height)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.font = 'bold 12px Barlow, sans-serif'
  // Reserve the centered bearing/location HUD without forcing DOM layout.
  const top = height <= 520 ? 53 : width <= 620 ? 90 : width <= 1090 || height <= 690 ? 68 : 80
  const blocks: Block[] = [{ x: width / 2, y: top + 18, w: Math.min(width * 0.225, 120), h: 18 }]
  const bottom = height - (height <= 520 ? 50 : 58)
  // Keep identifiers out of the character's silhouette even while jumping.
  const depth = viewDepth(camera)
  const wide = depth >= OVERVIEW_DEPTH
  const player = firstPerson(camera)
    ? undefined
    : closeProjection(
        camera,
        size,
        avatar.x,
        avatar.y,
        GROUND + avatar.elevation + avatar.jump + WALKER_SIZE * 0.48,
      )
  if (player)
    blocks.push({
      x: player.x,
      y: player.y,
      w: Math.max(10, player.scale * WALKER_SIZE * 0.31),
      h: Math.max(10, player.scale * WALKER_SIZE * 0.5),
    })
  const selected = new Set(props.unitIds)
  let markers: Marker[] = []
  if (wide) {
    blocks.push(
      { x: width / 2, y: 0, w: width / 2, h: top },
      { x: width / 2, y: height, w: width / 2, h: height - bottom },
    )
    if (player) {
      // Keep the player's position visible even at continent scale.
      c.beginPath()
      c.arc(player.x, player.y, Math.max(8, player.scale * WALKER_SIZE * 0.37), 0, 2 * Math.PI)
      c.lineWidth = 4
      c.strokeStyle = '#102c45'
      c.stroke()
      c.lineWidth = 2
      c.strokeStyle = '#79fcdb'
      c.stroke()
    }
    markers = overviewMarkers(camera, size, game, poses, props.country, selected, blocks)
  }
  const movement = movementRoutes(game, props.country, poses, selected, {
    camera,
    width,
    height,
    models,
    badges: wide ? new Map(markers.map((m) => [m.pose, m])) : undefined,
  })
  paintRoutes(c, movement, performance.now() * 0.001)
  if (wide) {
    for (const { pose, x, y, half, text, chosen, own } of markers) {
      const u = pose.entity
      const color = chosen ? '#ffda73' : own ? '#b7eaff' : '#ffd0b9'
      pill(c, x, y, half, color)
      const flag = flagFor(u.owner)
      if (flag.complete && flag.naturalWidth) c.drawImage(flag, x - half + 4, y - 4, 12, 8)
      c.fillStyle = color
      c.fillText(text, x + 7, y)
      if (own) {
        for (let dx = 10 - half; dx < half; dx += 14)
          hits.push({ x: x + dx, y, id: u.id, region: u.region, radius: 12 })
      }
    }
  }
  const troops = wide ? [] : closeUnits(camera, size, game, poses, models, player)
  for (const { pos, radius } of troops) {
    blocks.push({ x: pos.x, y: pos.y, w: radius, h: radius })
  }
  for (const { p, pos, radius } of troops) {
    const { x, y } = pos
    const u = p.entity
    const own = u.owner === props.country
    const chosen = own ? p.members.reduce((count, m) => count + Number(selected.has(m.id)), 0) : 0
    if (own) hits.push({ x, y, radius, id: u.id, region: u.region })
    if (chosen) {
      c.beginPath()
      c.arc(x, y, radius + 3, 0, Math.PI * 2)
      c.lineWidth = 4
      c.strokeStyle = '#1e2331c9'
      c.stroke()
      c.lineWidth = 2
      c.strokeStyle = '#ffdb68'
      c.stroke()
    }
    const count = p.members.length
    let health = 0,
      full = 0
    for (const member of p.members) {
      health += member.hp
      full += stats[member.kind].hp
    }
    const bar = chosen || health < full - 0.5
    if (count === 1 && !bar) continue
    const text = chosen && chosen < count ? chosen + '/' + count : String(count)
    const half = Math.max(12, 5 + text.length * 3.7)
    let by = y - radius - (count > 1 ? 19 : 12)
    if (by < top + 10 || by > bottom || overlaps(blocks, x, by, half, 10)) {
      if (count === 1) continue
      // Keep the strength readable on the rim when the label above the
      // helmet would be hidden behind another model or the top bar.
      by = Math.max(top + 10, Math.min(bottom, y - radius * 0.68))
    }
    blocks.push({ x, y: by, w: half, h: 10 })
    if (count > 1) {
      const color = chosen ? '#ffda73' : own ? '#ffffff' : '#ffa78a'
      pill(c, x, by, half, chosen ? color : '#a8cce58c')
      c.fillStyle = color
      c.fillText(text, x, by - (bar ? 1 : 0))
      if (own) hits.push({ x, y: by, id: u.id, region: u.region, radius: 11 })
    }
    if (bar) {
      const cy = by + (count > 1 ? 6 : 0)
      c.fillStyle = '#15253b'
      c.fillRect(x - half, cy - 1, half * 2, 4)
      c.fillStyle = health / full < 0.35 ? '#fa6756' : '#72e5b3'
      c.fillRect(x - half + 1, cy, ((half * 2 - 2) * health) / full, 2)
    }
  }
  const nearby = []
  for (const city of depth > 55 ? capitals : cities) {
    const distance = (city.x - avatar.x) ** 2 + (city.y - avatar.y) ** 2
    if (!wide && distance > (city.capital ? 130 : 56)) continue
    if (wide && !city.capital && distance > depth * depth * 0.25) continue
    const pos = closeProjection(camera, size, city.x, city.y, GROUND + (city.capital ? 1.18 : 0.58))
    if (pos) nearby.push({ city, pos, distance })
  }
  nearby.sort((a, b) => a.distance - b.distance)
  let left = wide ? (width < 700 ? 4 : 9) : width < 700 ? 2 : 3
  for (const { city, pos } of nearby) {
    const label = city.city!
    const owner = game.provinces[city.id]?.owner || city.home
    if (wide && game.provinces[city.id]?.visible === false) continue
    if (!nation[owner]) continue
    const half = Math.ceil(c.measureText(label).width / 2) + 17
    const x = Math.round(pos.x),
      y = Math.round(pos.y) - 15
    if (
      y < top + 12 ||
      y > bottom ||
      x < half + 53 ||
      x > width - half - 53 ||
      overlaps(blocks, x, y, half + 4, 14)
    )
      continue
    blocks.push({ x, y, w: half, h: 12 })
    const color = city.capital ? '#ffda87' : '#fff6e4'
    pill(c, x, y, half, city.capital ? '#d3aa66' : '#aac4d675')
    const flag = flagFor(owner)
    if (flag.complete && flag.naturalWidth) c.drawImage(flag, x - half + 6, y - 5, 15, 10)
    c.fillStyle = color
    c.fillText(label, x + 10, y)
    // Span the pill without using one tall hit circle that steals taps on
    // the ground above or below the label.
    for (let dx = 10 - half; dx < half; dx += 14)
      hits.push({ id: -1, region: city.id, x: x + dx, y, radius: 12 })
    if (!--left) break
  }
}

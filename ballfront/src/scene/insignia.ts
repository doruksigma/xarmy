import type { Order, Unit } from '../contract'
type C = CanvasRenderingContext2D
// Keep the upper edge clear for strength and health information.
export function selectionSight(c: C, x: number, y: number, r: number) {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  if (r > 12) {
    for (const angle of [0, Math.PI * 0.5, Math.PI]) {
      c.moveTo(x + Math.cos(angle - 0.22) * (r + 4), y + Math.sin(angle - 0.22) * (r + 4))
      c.arc(x, y, r + 4, angle - 0.22, angle + 0.22)
    }
  }
  c.lineWidth = 4
  c.strokeStyle = '#192237e6'
  c.stroke()
  c.lineWidth = 2
  c.strokeStyle = '#ffe06e'
  c.stroke()
}

// Connect a displaced visual stack to its actual city. This never creates
// a hit target or changes where the simulation starts a march.
export function garrisonPin(c: C, x: number, y: number, r: number, cityX: number, cityY: number) {
  const dx = x - cityX,
    dy = y - cityY
  const distance = Math.hypot(dx, dy)
  if (distance < r + 16) return
  const f = (r + 3) / distance
  // Avoid painting the line across the town roofs.
  const stop = Math.min(r * 0.85, distance - r - 10) / distance
  cityX += dx * stop
  cityY += dy * stop
  c.beginPath()
  c.moveTo(x - f * dx, y - f * dy)
  c.lineTo(cityX, cityY)
  c.lineWidth = 3
  c.strokeStyle = '#16283cce'
  c.stroke()
  c.lineWidth = 1.3
  c.strokeStyle = '#ffe6a1'
  c.stroke()
  c.beginPath()
  c.arc(cityX, cityY, 3, 0, Math.PI * 2)
  c.fillStyle = '#ffe6a1'
  c.fill()
  c.strokeStyle = '#16283c'
  c.stroke()
}

type Mark = 'attack' | 'guard' | 'cut'
// Only the player's own units expose orders and interrupted supplies.
// Hostile swords require a visible recent shot in the projected snapshot.
export function orderMark(
  members: Unit[],
  own: boolean,
  orders: ReadonlyMap<number, Order>,
  firing: boolean,
): Mark | undefined {
  if (!own) return firing ? 'attack' : undefined
  let attack = false,
    guard = false
  for (const u of members) {
    if (u.supplied === false) return 'cut'
    const order = u.commander === undefined ? undefined : orders.get(u.commander)
    if (order === 'attack' || order === 'advance') attack = true
    if (order === 'guard' || order === 'defend') guard = true
  }
  if (attack || (firing && !guard)) return 'attack'
  if (guard) return 'guard'
}

const faces = new Map<string, { full: HTMLCanvasElement; small: HTMLCanvasElement }>()
type Badge = Mark | 'hostile'
const badges = new Map<Badge, HTMLCanvasElement>()
const tau = Math.PI * 2

// Pre-filter tiny details once. Bilinear sampling from a distant 96px
// source makes the eyes and fine flag stripes shimmer as the camera moves.
function reduced(image: HTMLCanvasElement) {
  const small = document.createElement('canvas')
  small.width = small.height = 26
  const c = small.getContext('2d')!
  c.imageSmoothingQuality = 'high'
  c.drawImage(image, 0, 0, 26, 26)
  return small
}

// Ground icons are prepainted once per nation, independent of stack size.
// Preserve all three flag stripes and the central emblem at tactical zoom.
function portrait(flag: HTMLImageElement, fierce: boolean) {
  const image = document.createElement('canvas')
  image.width = image.height = 96
  const c = image.getContext('2d')!
  c.save()
  c.beginPath()
  c.arc(48, 48, 45, 0, tau)
  c.clip()
  c.drawImage(flag, -6, 2, 108, 92)
  const enamel = c.createRadialGradient(38, 30, 5, 47, 46, 47)
  enamel.addColorStop(0, '#ffffff45')
  enamel.addColorStop(0.45, '#ffffff00')
  enamel.addColorStop(0.85, '#20132c29')
  enamel.addColorStop(1, '#1b122780')
  c.fillStyle = enamel
  c.fillRect(0, 0, 96, 96)
  c.fillStyle = '#fff9'
  c.beginPath()
  c.ellipse(31, 17, 13, 5, -0.42, 0, tau)
  c.fill()
  c.restore()
  c.beginPath()
  c.arc(48, 48, 45, 0, tau)
  c.strokeStyle = '#211c22'
  c.lineWidth = 5
  c.stroke()
  c.fillStyle = '#fffef5'
  for (const x of [32, 66]) {
    c.beginPath()
    c.ellipse(x, 57, 9, fierce ? 11 : 13, 0, 0, tau)
    c.fill()
    c.stroke()
    if (fierce) {
      c.beginPath()
      c.moveTo(x - 11, x < 48 ? 46 : 54)
      c.lineTo(x + 11, x < 48 ? 54 : 46)
      c.stroke()
    }
  }
  return image
}

export function fieldBall(
  c: C,
  country: string,
  flag: HTMLImageElement,
  x: number,
  y: number,
  r: number,
  fierce = false,
) {
  const key = fierce ? country + '!' : country
  let image = faces.get(key)
  if (!image) {
    if (!flag.complete || !flag.naturalWidth) return false
    const full = portrait(flag, fierce)
    image = { full, small: reduced(full) }
    faces.set(key, image)
  }
  c.drawImage(r <= 14 ? image.small : image.full, x - r, y - r, 2 * r, 2 * r)
  return true
}

function medallion(mark: Badge) {
  const image = document.createElement('canvas')
  image.width = image.height = 56
  const c = image.getContext('2d')!
  c.translate(28, 28)
  c.lineJoin = c.lineCap = 'round'
  c.strokeStyle = '#201c21'
  c.fillStyle = mark === 'cut' || mark === 'hostile' ? '#f2694f' : mark === 'guard' ? '#8ed2ea' : '#99dc7e'
  c.lineWidth = 4
  c.beginPath()
  c.arc(0, 0, 25, 0, tau)
  c.fill()
  c.stroke()
  c.fillStyle = '#fff8dc'
  c.lineWidth = 3.2
  if (mark === 'attack' || mark === 'hostile') {
    for (const side of [-1, 1]) {
      c.save()
      c.rotate((side * Math.PI) / 4)
      c.beginPath()
      c.moveTo(0, -20)
      c.lineTo(-3.8, -13)
      c.lineTo(-3, 9)
      c.lineTo(3, 9)
      c.lineTo(3.8, -13)
      c.closePath()
      c.fill()
      c.stroke()
      c.lineWidth = 5
      c.beginPath()
      c.moveTo(-8, 10)
      c.lineTo(8, 10)
      c.moveTo(0, 10)
      c.lineTo(0, 18)
      c.stroke()
      c.restore()
    }
  } else if (mark === 'guard') {
    c.beginPath()
    c.moveTo(0, -16)
    c.lineTo(-13, -11)
    c.quadraticCurveTo(-14, 9, 0, 16)
    c.quadraticCurveTo(14, 9, 13, -11)
    c.closePath()
    c.fill()
    c.stroke()
    c.fillStyle = '#335978'
    c.beginPath()
    c.moveTo(0, -12)
    c.lineTo(9, -8)
    c.quadraticCurveTo(9, 6, 0, 11)
    c.fill()
  } else {
    c.fillStyle = '#211b21'
    c.fillRect(-4, -16, 8, 19)
    c.beginPath()
    c.arc(0, 12, 4, 0, tau)
    c.fill()
  }
  return image
}

export function orderPin(c: C, x: number, y: number, r: number, mark: Mark, own = true) {
  const key = !own && mark === 'attack' ? 'hostile' : mark
  let sprite = badges.get(key)
  if (!sprite) {
    sprite = reduced(medallion(key))
    badges.set(key, sprite)
  }
  const diameter = Math.min(24, Math.max(13, r * 1.1))
  c.drawImage(sprite, x - diameter / 2, y - diameter / 2, diameter, diameter)
}

import { CanvasTexture, SRGBColorSpace } from 'three'

// Original, simplified 1936 field insignia. The same artwork is used for
// political markers and 3D skins, independent of OS emoji / flag support.
const urls = new Map<string, string>()
const standards = new Map<string, CanvasTexture>()
const skins = new Map<string, CanvasTexture>()
const red = '#ed2532',
  white = '#fffcf2',
  navy = '#133885',
  blue = '#1971c9',
  black = '#151d28'
const green = '#12835c',
  gold = '#ffd039',
  light = '#78c5ed'

const stripes: Record<string, string[]> = {
  germany: [black, white, '#dc2533'],
  france: [navy, white, red],
  vichy: [navy, white, red],
  croatia: [red, white, navy],
  slovakia: [white, navy, red],
  italy: [green, white, red],
  poland: [white, '#e5234c'],
  czechoslovakia: [white, red],
  yugoslavia: [navy, white, red],
  spain: [red, gold, '#7f348e'],
  romania: [navy, gold, red],
  hungary: [red, white, green],
  bulgaria: [white, green, red],
  austria: [red, white, red],
  belgium: [black, gold, red],
  netherlands: ['#ce253c', white, '#2352a1'],
  luxembourg: [red, white, light],
  estonia: ['#419fe3', black, white],
  lithuania: [gold, '#138357', '#cb243a'],
  ireland: ['#069b6b', white, '#ff872e'],
  iran: [green, white, red],
  iraq: [black, white, green],
  transjordan: [black, white, green],
  syria: [green, white, black],
  lebanon: [navy, white, red],
}
const vertical = new Set(['vichy', 'france', 'belgium', 'romania', 'italy', 'ireland', 'lebanon'])
const nordic: Record<string, [string, string, string?]> = {
  iceland: ['#12579f', red, white],
  finland: [white, navy],
  denmark: ['#ce1534', white],
  norway: [red, navy, white],
  sweden: ['#076db3', gold],
}
function canvas(country: string, ball: boolean) {
  const image = document.createElement('canvas')
  image.width = ball ? 384 : 300
  image.height = ball ? 384 : 200
  const ctx = image.getContext('2d')!
  ctx.scale(image.width / 300, image.height / 200)
  const rect = (color: string, x = 0, y = 0, w = 300, h = 200) => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  const disc = (color: string, x: number, y: number, radius: number) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.ellipse(x, y, radius * (ball ? 1.5 : 1), radius, 0, 0, 2 * Math.PI)
    ctx.fill()
  }
  const polygon = (color: string, ...xy: number[]) => {
    ctx.fillStyle = color
    ctx.beginPath()
    for (let i = 0; i < xy.length; i += 2) ctx.lineTo(xy[i], xy[i + 1])
    ctx.closePath()
    ctx.fill()
  }
  const star = (color: string, x: number, y: number, r: number, n = 5) => {
    const points = []
    for (let i = 0; i < n * 2; i++) {
      const a = (i * Math.PI) / n - Math.PI * 0.5,
        d = r * (i % 2 ? 0.42 : 1)
      points.push(x + Math.cos(a) * d * (ball ? 1.5 : 1), y + Math.sin(a) * d)
    }
    polygon(color, ...points)
  }
  const emblem = ball ? 144 : 100
  const bands = stripes[country],
    cross = nordic[country]
  rect(red)
  if (bands)
    bands.forEach((color, i) => {
      if (vertical.has(country)) rect(color, (i * 300) / bands.length, 0, 300 / bands.length + 1)
      else rect(color, 0, (i * 200) / bands.length, 300, 200 / bands.length + 1)
    })
  if (cross) {
    rect(cross[0])
    for (const width of cross[2] ? [48, 23] : [39]) {
      const color = width === 48 ? cross[2]! : cross[1]
      rect(color, 0, 100 - width / 2, 300, width)
      rect(color, 100 - width / 2, 0, width)
    }
  }
  switch (country) {
    case 'croatia':
    case 'slovakia': {
      const y = emblem - 18
      polygon(white, 117, y - 3, 183, y - 3, 183, y + 30, 150, y + 45, 117, y + 30)
      polygon(red, 120, y, 180, y, 180, y + 28, 150, y + 41, 120, y + 28)
      if (country === 'croatia') {
        for (let i = 0; i < 4; i++)
          for (let j = i % 2; j < 5; j += 2) rect(white, 120 + j * 12, y + i * 7, 12, 7)
      } else {
        rect(white, 146, y + 2, 8, 31)
        rect(white, 136, y + 8, 28, 4)
        rect(white, 131, y + 17, 38, 4)
        polygon(navy, 120, y + 28, 135, y + 25, 150, y + 20, 165, y + 25, 180, y + 28, 150, y + 41)
      }
      break
    }
    case 'vichy':
      if (ball) {
        disc(navy, 150, emblem, 16)
        star(gold, 150, emblem, 11)
      }
      break
    case 'turkey': {
      const x = ball ? 132 : 114,
        r = ball ? 31 : 53
      disc(white, x, emblem, r)
      disc(red, x + r * 0.34, emblem, r * 0.8)
      star(white, ball ? 184 : 181, emblem, r * 0.49)
      break
    }
    case 'germany': {
      const x = 150,
        y = emblem,
        r = ball ? 19 : 31
      for (const width of [r + 4, r]) {
        const ink = width > r ? white : black
        rect(ink, x - width * 0.4, y - width, 0.8 * width, 2 * width)
        rect(ink, x - width, y - width * 0.4, 2 * width, 0.8 * width)
      }
      break
    }
    case 'uk': {
      rect(navy)
      for (const w of [26, 10]) {
        const color = w === 26 ? white : red
        polygon(color, 0, -w, 300, 200 - w, 300, 200 + w, 0, w)
        polygon(color, 300, -w, 0, 200 - w, 0, 200 + w, 300, w)
      }
      rect(white, 0, 68, 300, 64)
      rect(white, 118, 0, 64)
      rect(red, 0, 81, 300, 38)
      rect(red, 131, 0, 38)
      break
    }
    case 'ussr': {
      ctx.save()
      ctx.translate(ball ? 150 : 64, ball ? 148 : 57)
      ctx.rotate(-0.74)
      const unit = ball ? 0.62 : 1
      ctx.scale((ball ? 1.5 : 1) * unit, unit)
      rect(gold, -5, -23, 10, 59)
      rect(gold, -21, -28, 42, 14)
      ctx.rotate(1.46)
      ctx.beginPath()
      ctx.arc(0, 0, 29, -Math.PI * 0.55, Math.PI * 0.62)
      ctx.strokeStyle = gold
      ctx.lineWidth = 8
      ctx.stroke()
      rect(gold, -5, 25, 10, 19)
      ctx.restore()
      if (!ball) star(gold, 63, 15, 11)
      break
    }
    case 'italy': {
      const y = ball ? 140 : 98
      rect(navy, 119, y - 29, 62, 49)
      disc(navy, 150, y + 17, ball ? 20 : 31)
      rect(red, 125, y - 24, 50, 41)
      disc(red, 150, y + 16, ball ? 16 : 25)
      rect(white, 144, y - 24, 12, ball ? 56 : 65)
      rect(white, 125, y - 6, 50, 11)
      break
    }
    case 'czechoslovakia':
      polygon(navy, 0, 0, 150, 100, 0, 200)
      break
    case 'portugal': {
      rect(green, 0, 0, 120, 200)
      disc(gold, 120, emblem, ball ? 25 : 45)
      disc(red, 120, emblem, ball ? 18 : 31)
      rect(white, 102, emblem - 17, 36, 30)
      disc(white, 120, emblem + 8, 10)
      for (const [x, y] of [
        [0, -9],
        [0, 9],
        [-10, 0],
        [10, 0],
        [0, 0],
      ])
        disc(navy, 120 + x, emblem + y, 3)
      break
    }
    case 'greece':
      rect(blue)
      for (let i = 1; i < 9; i += 2) rect(white, 0, (i * 200) / 9, 300, 200 / 9)
      rect(blue, 0, 0, 111, 111)
      rect(white, 44, 0, 23, 111)
      rect(white, 0, 44, 111, 23)
      break
    case 'albania':
      ctx.save()
      ctx.translate(150, emblem)
      if (ball) ctx.scale(0.7, 0.48)
      for (let i = 0; i < 2; i++) {
        ctx.scale(-1, 1)
        polygon(
          black,
          -5,
          -18,
          33,
          -41,
          76,
          -62,
          70,
          -30,
          43,
          -6,
          77,
          -18,
          62,
          8,
          34,
          11,
          64,
          23,
          45,
          32,
          16,
          11,
          30,
          55,
          0,
          70,
        )
        polygon(black, 0, -5, 11, -57, 31, -62, 43, -50, 25, -49, 14, -18)
      }
      ctx.restore()
      break
    case 'switzerland':
      rect(white, 124, 28, 52, 144)
      rect(white, 78, 74, 144, 52)
      break
    case 'latvia':
      rect('#a82242')
      rect(white, 0, 80, 300, 40)
      break
    case 'egypt':
      rect(green)
      disc(white, 136, emblem, ball ? 34 : 61)
      disc(green, 155, emblem, ball ? 30 : 54)
      for (const i of [-1, 0, 1]) star(white, 160 + 17 * i, emblem + (i === 0 ? -11 : 5), 9)
      break
    case 'iraq':
      polygon(red, 0, 0, 43, 0, 117, 100, 43, 200, 0, 200)
      star(white, 42, 70, 15, 7)
      star(white, 42, 130, 15, 7)
      break
    case 'transjordan':
      polygon(red, 0, 0, 138, 100, 0, 200)
      star(white, 53, 100, 17, 7)
      break
    case 'saudi':
      rect('#00854b')
      rect(white, 78, 139, 157, 5)
      rect(white, 88, 130, 4, 23)
      ctx.fillStyle = white
      ctx.font = '600 21px serif'
      ctx.textAlign = 'center'
      ctx.fillText('لا إله إلا الله محمد رسول الله', 150, 100)
      break
    case 'syria':
      for (const x of [80, 150, 220]) star(red, x, 100, 20)
      break
    case 'iran':
      disc('#ecb51f', 146, 100, 22)
      polygon(
        '#9e650c',
        112,
        118,
        112,
        89,
        159,
        100,
        175,
        87,
        181,
        118,
        172,
        117,
        158,
        110,
        124,
        110,
        122,
        121,
      )
      break
  }
  return image
}
export function flagURL(country: string) {
  if (!urls.has(country)) urls.set(country, canvas(country, false).toDataURL())
  return urls.get(country)!
}
export function flagSkin(country: string) {
  if (!skins.has(country)) {
    const skin = new CanvasTexture(canvas(country, true))
    skin.colorSpace = SRGBColorSpace
    skin.anisotropy = 2
    skins.set(country, skin)
  }
  return skins.get(country)!
}

export function standard(country: string) {
  if (!standards.has(country)) {
    const texture = new CanvasTexture(canvas(country, false))
    texture.colorSpace = SRGBColorSpace
    standards.set(country, texture)
  }
  return standards.get(country)!
}

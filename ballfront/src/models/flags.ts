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
  mexico: [green, white, red],
  haiti: [navy, red],
  guatemala: [light, white, light],
  honduras: [blue, white, blue],
  elsalvador: [navy, white, navy],
  nicaragua: [blue, white, blue],
  costarica: [navy, white, red, red, white, navy],
  colombia: [gold, gold, navy, red],
  venezuela: [gold, navy, red],
  ecuador: [gold, gold, blue, red],
  peru: [red, white, red],
  bolivia: [red, gold, green],
  paraguay: [red, white, navy],
  argentina: [light, white, light],
  siam: [red, white, navy, navy, white, red],
  afghanistan: [black, red, green],
  malaya: [white, red, gold, black],
  eastindies: ['#bc303c', white, '#214988'],
  philippines: [navy, red],
  ethiopia: [green, gold, red],
  southafrica: ['#ef8731', white, navy],
  andorra: [navy, gold, red],
  monaco: ['#d82b40', white],
  sanmarino: [white, light],
  vatican: [gold, white],
  liechtenstein: [navy, red],
  rsi: [green, white, red],
  nationalists: [red, gold, gold, red],
  indonesia: [red, white],
  bohemia: [white, red, navy],
}
const vertical = new Set([
  'vichy',
  'france',
  'belgium',
  'romania',
  'italy',
  'ireland',
  'lebanon',
  'mexico',
  'guatemala',
  'peru',
  'afghanistan',
  'andorra',
  'vatican',
  'rsi',
])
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
  function union() {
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
  }
  // Small emblems sit below the sentry's eyes on the porcelain skin.
  const markX = ball ? 150 : 223
  function canton() {
    ctx.save()
    ctx.scale(0.47, 0.44)
    ctx.beginPath()
    ctx.rect(0, 0, 300, 200)
    ctx.clip()
    union()
    ctx.restore()
  }
  function rosette(x: number, y: number, r: number, colour: string, border: string) {
    star(colour, x, y, r, 12)
    disc(border, x, y, r * 0.62)
    disc(colour, x, y, r * 0.53)
  }
  function badge(colour: string, background: string, detail = gold) {
    disc(colour, 150, emblem, 22)
    disc(background, 150, emblem, 18)
    star(detail, 150, emblem, 14)
  }
  // Heraldry is intentionally reduced to readable coloured silhouettes. A
  // smaller repeat goes beneath the eyes on the projected front hemisphere.
  function crest(draw: () => void, x = 150) {
    ctx.save()
    ctx.translate(x, emblem)
    if (ball) ctx.scale(1.16, 0.86)
    draw()
    ctx.restore()
  }
  function wreath() {
    for (const side of [-1, 1]) {
      ctx.save()
      ctx.scale(side, 1)
      for (let i = 0; i < 6; i++) {
        ctx.save()
        ctx.rotate((i - 1) * 0.41)
        polygon(green, 28, 0, 35, -13, 39, -3, 32, 10)
        ctx.restore()
      }
      ctx.restore()
    }
  }
  function mount() {
    polygon('#416449', -19, 4, -5, -12, 4, -4, 11, -10, 21, 4)
    polygon(white, -10, -6, -5, -12, 1, -6)
  }
  switch (country) {
    case 'usa':
    case 'liberia': {
      const us = country === 'usa',
        count = us ? 13 : 11
      rect('#bb243b')
      const band = 200 / count
      for (let i = 1; i < count; i += 2) rect(white, 0, i * band, 300, band)
      if (us) {
        rect(navy, 0, 0, 135, band * 7)
        // Forty-eight stars, before Alaska and Hawaii joined the Union.
        for (let i = 0; i < 8; i++) for (let j = 0; j < 6; j++) star(white, 8.5 + i * 16.8, 9 + j * 17.8, 6.6)
      } else {
        rect(navy, 0, 0, 91, 91)
        star(white, 45, 46, 32)
      }
      break
    }
    case 'newfoundland':
      // Newfoundland was under the Commission of Government. The blue
      // ensign distinguishes its station from the British home command.
      rect('#132c5b')
      canton()
      crest(() => {
        disc(white, 0, 0, 40)
        polygon('#859c69', -32, 12, -20, 1, 1, 8, 15, -8, 33, 7, 25, 15, 0, 25, -20, 23)
        polygon(blue, -27, 18, 23, 18, 0, 30)
        rect('#8b563c', -2, -25, 4, 37)
        polygon('#86462b', 0, -24, 15, -16, 0, -13)
        for (const side of [-1, 1]) {
          disc('#b88144', side * 13, -7, 5)
          polygon(red, side * 13, -2, side * 8, 11, side * 20, 11)
        }
      }, markX)
      break
    case 'australia':
    case 'newzealand': {
      rect('#10285c')
      canton()
      const aus = country === 'australia'
      if (aus) star(white, 70, 144, 34, 7)
      for (const [x, y, r] of [
        [219, 34, 16],
        [182, 92, 14],
        [262, 80, 15],
        [219, 163, 17],
      ]) {
        star(white, x, y, r, aus ? 7 : 5)
        if (!aus) star(red, x, y, r * 0.74)
      }
      if (aus) star(white, 236, 115, 8)
      break
    }
    case 'canada':
    case 'india': {
      rect('#bf2233')
      canton()
      const x = ball ? 157 : 219
      if (country === 'canada') {
        polygon(
          gold,
          x - 35,
          emblem - 35,
          x + 35,
          emblem - 35,
          x + 35,
          emblem + 16,
          x,
          emblem + 38,
          x - 35,
          emblem + 16,
        )
        polygon(
          white,
          x - 30,
          emblem - 30,
          x + 30,
          emblem - 30,
          x + 30,
          emblem + 13,
          x,
          emblem + 32,
          x - 30,
          emblem + 13,
        )
        rect(navy, x - 30, emblem - 30, 60, 21)
        rect(red, x - 30, emblem - 30, 30, 21)
        for (const dx of [-14, 0, 14]) star(green, x + dx, emblem + 6 + Math.abs(dx) * 0.38, 9, 7)
      } else {
        star(gold, x, emblem, 40, 22)
        disc(light, x, emblem, 30)
        disc(navy, x, emblem, 24)
        star(white, x, emblem, 22)
      }
      break
    }
    case 'china':
      rect(navy, 0, 0, ball ? 177 : 150, ball ? 125 : 100)
      rosette(ball ? 121 : 75, ball ? 94 : 50, ball ? 27 : 41, white, navy)
      break
    case 'japan':
      rect(white)
      disc('#bb163c', 150, emblem, ball ? 39 : 60)
      break
    case 'manchukuo':
      rect('#f4c836')
      ;[red, navy, white, black].forEach((v, i) => rect(v, 0, 25 * i, 146, 25))
      break
    case 'tibet': {
      rect(navy)
      for (let i = 0; i < 12; i += 2) polygon(red, 150, 120, 25 * i, 0, 25 * (i + 1), 0)
      polygon(white, 0, 186, 150, 111, 300, 186)
      rect(gold, 0, 189, 300, 11)
      for (const x of [119, 181]) polygon(green, x - 22, 171, x, 142, x + 22, 171)
      disc(gold, 150, 111, 24)
      break
    }
    case 'xinjiang':
      polygon(gold, 150, emblem - 39, ball ? 96 : 108, emblem + 24, ball ? 204 : 192, emblem + 24)
      polygon(gold, 150, emblem + 39, ball ? 96 : 108, emblem - 24, ball ? 204 : 192, emblem - 24)
      break
    case 'tannutuva':
      rect('#bf2639')
      disc(gold, ball ? 150 : 76, emblem, 38)
      disc(light, ball ? 150 : 76, emblem, 33)
      star(gold, ball ? 150 : 76, emblem, 21, 8)
      break
    case 'mongolia':
      rect('#b11b36')
      for (const s of [-1, 1]) {
        rect(gold, 145 + 23 * s, emblem - 18, 10, 47)
        rect(gold, 138, emblem + 15 * s, 24, 5)
      }
      disc(gold, 150, emblem - 33, 10)
      disc(gold, 150, emblem + 2, 9)
      polygon(gold, 145, emblem - 43, 150, emblem - 56, 155, emblem - 43)
      break
    case 'nepal':
      rect(navy)
      polygon('#c72347', 16, 11, 230, 93, 99, 93, 274, 188, 16, 188)
      rosette(76, 149, 25, white, red)
      disc(white, 69, 68, 18)
      disc('#c72347', 69, 62, 18)
      break
    case 'bhutan':
      rect('#e08a24')
      polygon(gold, 0, 0, 300, 0, 0, 200)
      for (let i = 0; i < 11; i++) disc(white, 65 + i * 17, 151 - i * 10 + 7 * Math.sin(i * 0.95), 10)
      disc('#efae32', 228, 51, 4)
      break
    case 'indochina':
      rect(navy, 0, 0, 100)
      rect(white, 100, 0, 100)
      badge('#925629', gold, red)
      break
    case 'brunei':
      rect(gold)
      polygon(black, 0, 40, 300, 140, 300, 185, 0, 85)
      polygon(white, 0, 8, 300, 108, 300, 145, 0, 45)
      break
    case 'cuba':
      rect(navy)
      for (const y of [40, 120]) rect(white, 0, y, 300, 40)
      polygon(red, 0, 0, 168, 100, 0, 200)
      star(white, 59, 100, 29)
      break
    case 'dominican':
      rect(white)
      rect(navy, 0, 0, 130, 80)
      rect(red, 170, 0, 130, 80)
      rect(red, 0, 120, 130, 80)
      rect(navy, 170, 120, 130, 80)
      badge(green, white, red)
      break
    case 'panama':
      rect(white)
      rect(red, 150, 0, 150, 100)
      rect(navy, 0, 100, 150, 100)
      star(navy, 75, 50, 32)
      star(red, 225, 150, 32)
      break
    case 'brazil': {
      rect('#168451')
      polygon(gold, 17, 100, 150, 13, 283, 100, 150, 187)
      disc(navy, 150, 100, 46)
      ctx.save()
      ctx.beginPath()
      ctx.ellipse(150, 100, ball ? 69 : 46, 46, 0, 0, 2 * Math.PI)
      ctx.clip()
      ctx.strokeStyle = white
      ctx.beginPath()
      ctx.moveTo(74, 85)
      ctx.quadraticCurveTo(155, 73, 220, 135)
      ctx.lineWidth = 9
      ctx.stroke()
      for (const [x, y] of [
        [126, 112],
        [154, 117],
        [178, 84],
        [167, 122],
        [144, 127],
        [133, 102],
        [162, 138],
      ])
        star(white, x, y, 3)
      ctx.restore()
      break
    }
    case 'chile':
      rect(white, 0, 0, 300, 100)
      rect(navy, 0, 0, 100, 100)
      star(white, 50, 50, 34)
      break
    case 'uruguay':
      rect(white)
      for (let i = 1; i < 9; i += 2) rect(blue, 0, (i * 200) / 9, 300, 200 / 9)
      rect(white, 0, 0, 111, 111)
      rosette(55, 55, 44, gold, '#a56718')
      break
    case 'honduras':
      for (const x of [-1, 0, 1])
        for (const y of x ? [-1, 1] : [0]) star(blue, 150 + 35 * x, 100 + y * 15, 11)
      break
    case 'venezuela':
      for (let i = 0; i < 7; i++) star(white, 150 + (i - 3) * 21, 82 + (i - 3) ** 2 * 4, 9)
      break
    case 'argentina':
      rosette(150, 100, 29, gold, '#ac6016')
      break
    case 'mexico':
      crest(() => {
        wreath()
        rect(green, -6, 7, 12, 15)
        rect(green, -17, 7, 34, 6)
        polygon('#814525', -14, 0, -19, -14, -7, -23, 7, -18, 22, -23, 16, -6, 26, 9, 5, 0, 1, 9)
        polygon('#d5a220', -18, -13, -27, -8, -17, -7)
        polygon(green, -25, -10, -19, -6, -13, 2, -18, 3, -26, -3)
        disc(gold, -10, -15, 3)
        rect(red, -8, 29, 16, 5)
      })
      break
    case 'guatemala':
      crest(() => {
        wreath()
        for (const sign of [-1, 1]) {
          ctx.save()
          ctx.rotate(0.77 * sign)
          rect('#815232', -2, -34, 4, 70)
          ctx.restore()
        }
        rect('#e8ce91', -19, -11, 38, 32)
        rect('#b28947', -21, 17, 42, 6)
        for (const y of [-3, 3, 9]) rect('#6c5735', -10, y, 20, 2)
        polygon('#0a8a54', -13, -19, -2, -28, 9, -20, 25, -17, 12, -11, 22, 14, 2, -10, -12, -11)
        disc(red, -3, -16, 5)
      })
      break
    case 'afghanistan':
      crest(() => {
        for (const dx of [-1, 1]) {
          rect(white, dx * 25 - 3, -15, 6, 33)
          polygon(white, dx * 25 - 6, -16, dx * 25, -26, dx * 25 + 6, -16)
        }
        rect(white, -30, 16, 60, 5)
        rect(white, -16, -6, 32, 24)
        polygon(white, 0, -28, -17, -5, 17, -5)
        disc(red, 0, 3, 7)
        rect(red, -7, 4, 14, 12)
        star(white, 0, -35, 6)
      })
      break
    case 'haiti':
      crest(() => {
        rect(white, -42, -29, 84, 58)
        rect('#996033', -3, -15, 6, 36)
        rect('#2a8449', -31, 17, 62, 6)
        for (const side of [-1, 1]) {
          polygon(green, 0, -18, side * 14, -23, side * 24, -11, side * 8, -16, side * 12, -8, 0, -15)
          polygon(navy, side * 6, 12, side * 32, -5, side * 27, 10)
          disc('#cf9330', side * 18, 13, 7)
        }
        rect(red, -5, -24, 10, 6)
      })
      break
    case 'ecuador':
      crest(() => {
        polygon(black, -42, -34, -11, -29, 0, -23, 13, -30, 42, -34, 29, -21, 0, -15, -27, -22)
        disc(gold, 0, 0, 29)
        disc(light, 0, 0, 25)
        disc(gold, 6, -14, 7)
        mount()
        rect(blue, -20, 5, 40, 7)
        rect('#7a4527', -11, 9, 22, 5)
        polygon(white, 1, -3, 12, 7, 1, 7)
      })
      break
    case 'nicaragua':
    case 'elsalvador':
      crest(() => {
        const salvador = country === 'elsalvador'
        if (salvador) wreath()
        else {
          disc('#bc8523', 0, 0, 31)
          disc(white, 0, 0, 28)
        }
        polygon('#c49236', 0, -26, -26, 17, 26, 17)
        polygon('#b1dced', 0, -21, -21, 14, 21, 14)
        mount()
        rect(blue, -16, 6, 32, 5)
        disc(red, 1, -13, 3)
      })
      break
    case 'paraguay':
      crest(() => {
        disc(red, 0, 0, 31)
        disc(white, 0, 0, 27)
        disc(green, 0, 0, 23)
        disc(white, 0, 0, 20)
        star('#efaa19', 0, 0, 18)
      })
      break
    case 'andorra':
      crest(() => {
        rect('#ac6427', -24, -28, 48, 49)
        polygon('#ac6427', -25, 17, 0, 32, 25, 17)
        rect(white, -20, -24, 40, 42)
        rect(red, -20, -24, 18, 19)
        polygon(gold, -17, -8, -18, -16, -11, -22, -4, -16, -5, -8)
        for (let i = 0; i < 3; i++) {
          rect(red, 3 + i * 6, -24, 3, 19)
          rect(red, -19 + i * 6, 0, 3, 18)
        }
        for (const y of [2, 11]) rect('#b83326', 2, y, 16, 5)
      })
      break
    case 'sanmarino':
      crest(() => {
        wreath()
        disc('#d9ab4a', 0, 1, 25)
        disc('#609ccd', 0, 1, 22)
        for (const dx of [-12, 0, 12]) {
          rect(white, dx - 4, Math.abs(dx) * 0.45 - 12, 8, 21)
          rect('#654636', dx - 2, 4, 4, 6)
        }
        polygon(green, -17, 8, 17, 8, 0, 22)
        polygon('#d2a23d', -15, -32, 0, -26, 15, -32, 11, -19, -11, -19)
      })
      break
    case 'malaya':
      crest(() => {
        disc(white, 0, 0, 31)
        polygon(
          '#de8e16',
          -26,
          -11,
          12,
          -8,
          25,
          -16,
          30,
          -5,
          19,
          7,
          9,
          4,
          3,
          15,
          -4,
          15,
          0,
          4,
          -12,
          5,
          -22,
          16,
          -25,
          12,
          -16,
          0,
        )
        for (const dx of [-12, -3, 7]) polygon(black, dx - 3, -9, dx + 3, -9, dx, 1)
      })
      break
    case 'southafrica':
      // Three miniature historic standards on the central band.
      rect(navy, 69, 84, 54, 32)
      rect(white, 69, 96, 54, 8)
      rect(white, 92, 84, 8, 32)
      rect(red, 69, 98, 54, 4)
      rect(red, 94, 84, 4, 32)
      for (let i = 0; i < 7; i++) rect(i % 2 ? white : '#ee8628', 129 + 6 * i, 80, 6, 40)
      rect(red, 177, 84, 54, 11)
      rect(navy, 177, 105, 54, 11)
      rect(green, 177, 84, 15, 32)
      break
    case 'vatican':
      for (const side of [1, -1]) {
        ctx.save()
        ctx.translate(markX, emblem)
        ctx.rotate(side * 0.68)
        const dye = side > 0 ? '#b3b2a4' : '#e5a210'
        rect(dye, -4, -36, 8, 65)
        disc(dye, 0, 28, 10)
        disc(white, 0, 28, 4)
        rect(dye, 0, -36, 15, 13)
        ctx.restore()
      }
      break
    case 'tonga':
      rect(white, 0, 0, 146, 101)
      rect(red, 62, 12, 22, 77)
      rect(red, 35, 40, 77, 22)
      break
    case 'philippines':
      polygon(white, 0, 0, 144, 100, 0, 200)
      rosette(50, 100, 29, gold, white)
      for (const [x, y] of [
        [16, 27],
        [16, 173],
        [118, 100],
      ])
        star(gold, x, y, 10)
      break
    case 'yemen':
      rect(white, 93, 92, 114, 8)
      rect(white, 105, 78, 6, 32)
      for (const [x, y] of [
        [62, 43],
        [238, 43],
        [62, 157],
        [238, 157],
        [150, 47],
      ])
        star(white, x, y, 15)
      break
    case 'oman':
      rect('#c51732')
      break
    case 'kuwait':
      ctx.fillStyle = white
      ctx.font = 'bold 45px serif'
      ctx.textAlign = 'center'
      ctx.fillText('الكويت', 150, emblem + 10)
      break
    case 'qatar':
    case 'bahrain': {
      const steps = country === 'bahrain' ? 8 : 10
      if (country === 'qatar') rect('#842840')
      rect(white, 0, 0, 87)
      for (let i = 0; i < steps; i++)
        polygon(white, 86, (i * 200) / steps, 117, ((i + 0.5) * 200) / steps, 86, ((i + 1) * 200) / steps)
      break
    }
    case 'trucial':
      rect(white)
      rect(red, 20, 20, 260, 160)
      break
    case 'rsi':
      star('#39332e', 150, emblem, 19)
      break
    case 'vietnam':
      star(gold, 150, emblem, ball ? 38 : 63)
      break
    case 'korea':
      rect(white)
      ctx.save()
      ctx.translate(150, emblem)
      if (ball) ctx.scale(0.9, 0.64)
      ctx.rotate(0.54)
      disc(navy, 0, 0, 45)
      ctx.beginPath()
      ctx.arc(0, 0, 45, Math.PI, Math.PI * 2)
      ctx.fillStyle = red
      ctx.fill()
      disc(red, -22, 0, 22)
      disc(navy, 22, 0, 22)
      ctx.restore()
      for (const x of [-1, 1])
        for (const y of [-1, 1]) {
          ctx.save()
          ctx.translate(150 + x * 84, emblem + y * 47)
          ctx.rotate(x * y * 0.54)
          for (const i of [-1, 0, 1]) {
            rect(black, i * 11 - 4, -21, 8, 42)
            if ((x === 1 && y === 1) || (x !== y && Boolean(i) === x > 0)) rect(white, i * 11 - 4, -2, 8, 4)
          }
          ctx.restore()
        }
      break
    case 'danzig': {
      const x = ball ? 142 : 79
      const y = ball ? 141 : 88
      polygon(
        gold,
        x - 27,
        y - 54,
        x - 15,
        y - 46,
        x,
        y - 58,
        x + 15,
        y - 46,
        x + 27,
        y - 54,
        x + 22,
        y - 34,
        x - 22,
        y - 34,
      )
      for (const cy of [y - 8, y + 35]) {
        rect(white, x - 5, cy - 17, 10, 34)
        rect(white, x - 18, cy - 6, 36, 12)
      }
      break
    }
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
      // A field roundel differentiates two commands using the tricolour.
      badge(navy, '#1a356b')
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
    case 'uk':
      union()
      break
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

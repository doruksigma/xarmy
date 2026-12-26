import { black, brass, glass, gold, Kit, navy, pi, red, shade, steel, white, type Vec } from './geometry'
import { loft, rod } from './loft'

const axis: Vec = [pi / 2, 0, 0]
const frame = '#404c43',
  aluminium = '#bdc6c4'
type Station = [number, number, number, number] // length, centre height, half width, half height

function body(k: Kit, ink: string, x: number, profile: Station[]) {
  const n = k.detailed ? 20 : 8
  loft(
    k,
    ink,
    profile.map(([z, y, w, h]) =>
      Array.from({ length: n }, (_, i): Vec => {
        const t = (i * 2 * pi) / n
        return [x + w * Math.cos(t), y + h * Math.sin(t), z]
      }),
    ),
  )
}

// Airfoil stations run from the centreline to a thin, swept tip.
// A rounded leading edge and a sharp trailing edge read at tactical scale.
function wing(k: Kit, ink: string, profile: Station[]) {
  const shape = k.detailed
    ? [
        [0, -1],
        [0.62, -0.38],
        [1, 0.27],
        [0.96, 0.58],
        [0.67, 0.91],
        [0.14, 1],
        [-0.36, 0.94],
        [-0.64, 0.65],
        [-0.68, 0.21],
        [-0.44, -0.53],
      ]
    : [
        [0, -1],
        [1, 0.3],
        [0.2, 1],
        [-0.68, 0.3],
      ]
  const half = (sign: number) =>
    profile.map(([x, y, z, chord]) =>
      shape.map(([v, u]): Vec => [x * sign, y + chord * v * 0.228, z + chord * u]),
    )
  loft(k, ink, [...half(-1).reverse(), ...half(1).slice(1)])
}

function tail(k: Kit, bomber: boolean, ink: string) {
  const span = bomber ? 0.353 : 0.256
  wing(k, ink, [
    [0, 0.267, -0.443, 0.103],
    [span * 0.84, 0.273, -0.481, 0.071],
    [span, 0.276, -0.49, 0.033],
  ])
  for (const x of bomber ? [-0.268, 0.268] : [0]) {
    const layers = [
      [bomber ? 0.171 : 0.253, -0.439, 0.103],
      [0.304, -0.445, 0.112],
      [0.423, -0.493, 0.073],
      [0.455, -0.506, 0.046],
    ]
    loft(
      k,
      ink,
      layers.map(([y, z, r]) =>
        [
          [-1, 0],
          [0.54, -0.16],
          [1, 0],
          [0.54, 0.16],
        ].map(([u, v]): Vec => [x + r * v, y, z + r * u]),
      ),
    )
    k.box(red, [x, 0.433, -0.497], [0.021, 0.028, 0.115], [0.28, 0, 0])
    if (!k.detailed) continue
    k.box(white, [x, 0.411, -0.493], [0.023, 0.011, 0.125], [0.28, 0, 0])
    for (const s of [-1, 1]) {
      rod(k, shade, [x + s * 0.006, 0.278, -0.513], [x + s * 0.004, 0.424, -0.535], 0.002)
      k.box(brass, [x + s * 0.012, 0.367, -0.46], [0.006, 0.023, 0.053], [-0.09, 0, 0])
    }
  }
}

function canopy(k: Kit, bomber: boolean) {
  const offset = bomber ? 0.118 : 0
  const arches: Vec[][] = [
    [-0.197, 0.338, 0.046],
    [-0.092, 0.419, 0.075],
    [0.043, 0.432, 0.084],
    [0.103, 0.411, 0.083],
    [0.172, 0.327, 0.074],
  ].map(([z, h, w]) =>
    [
      [1, 0],
      [0.89, 0.68],
      [0.49, 0.97],
      [0, 1],
      [-0.49, 0.97],
      [-0.89, 0.68],
      [-1, 0],
    ].map(([u, v]): Vec => [w * u, 0.29 + v * (h - 0.29), z + offset]),
  )
  loft(k, glass, arches, true)
  if (!k.detailed) return
  for (let i = 0; i < arches.length; i++) {
    const a = arches[i]
    for (let j = 0; j < a.length - 1; j++) rod(k, frame, a[j], a[j + 1], 0.005)
    if (i) {
      for (const j of [1, 3, 5]) rod(k, frame, arches[i - 1][j], a[j], 0.0035)
    }
  }
  rod(k, shade, [0, 0.301, offset - 0.156], [0, 0.47, offset - 0.18], 0.008, 0.38)
  rod(k, black, [0, 0.468, offset - 0.18], [bomber ? 0.268 : 0, 0.432, -0.486], 0.0016)
}

// Each engine sits directly behind the separate animated propeller.
function engine(k: Kit, x: number, ink: string) {
  if (x)
    body(k, ink, x, [
      [-0.182, 0.214, 0.021, 0.025],
      [-0.062, 0.208, 0.073, 0.084],
      [0.203, 0.217, 0.103, 0.107],
      [0.334, 0.217, 0.098, 0.1],
    ])
  k.cylinder(ink, [x, 0.217, 0.338], 0.103, 0.109, 0.072, axis, 20)
  k.cylinder(brass, [x, 0.217, 0.373], 0.096, 0.105, 0.029, axis, 20)
  k.cylinder(black, [x, 0.217, 0.386], 0.086, 0.086, 0.008, axis, 20)
  k.cylinder(steel, [x, 0.217, 0.401], 0.032, 0.05, 0.044, axis, 16)
  if (!k.detailed) return
  for (let i = 0; i < 12; i++) {
    const a = (i * pi) / 6
    k.box(
      shade,
      [x + 0.063 * Math.sin(a), 0.217 + 0.063 * Math.cos(a), 0.392],
      [0.016, 0.038, 0.012],
      [0, 0, -a],
    )
    k.box(
      frame,
      [x + 0.105 * Math.sin(a), 0.217 + 0.105 * Math.cos(a), 0.317],
      [0.042, 0.006, 0.027],
      [0, 0, -a],
    )
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const z = 0.28 - i * 0.026
      rod(k, '#7e5742', [x + s * 0.083, 0.248, z], [x + s * 0.123, 0.251, z - 0.021], 0.009)
    }
  }
}

export function plane(k: Kit, bomber: boolean) {
  const w = bomber ? 0.843 : 0.696
  const skin = bomber ? '#69735a' : '#778b95'
  const wingPaint = bomber ? '#8b8e67' : '#a8bac0'
  body(k, skin, 0, [
    [-0.56, 0.278, 0.014, 0.023],
    [-0.462, 0.269, 0.035, 0.042],
    [-0.194, 0.24, 0.074, 0.089],
    [0.018, 0.228, 0.104, 0.112],
    [0.193, 0.217, 0.114, 0.117],
    [0.326, 0.217, 0.104, 0.104],
  ])
  wing(k, wingPaint, [
    [0, 0.219, 0.062, 0.189],
    [w * 0.26, 0.219, 0.071, 0.174],
    [w * 0.72, 0.244, 0.041, 0.125],
    [w * 0.91, 0.253, 0.035, 0.09],
    [w * 0.99, 0.257, 0.033, 0.054],
    [w, 0.257, 0.033, 0.018],
  ])
  tail(k, bomber, skin)
  canopy(k, bomber)
  for (const x of bomber ? [-0.304, 0.304] : [0]) engine(k, x, skin)
  if (bomber) {
    body(k, glass, 0, [
      [0.317, 0.217, 0.105, 0.106],
      [0.371, 0.217, 0.088, 0.096],
      [0.421, 0.219, 0.046, 0.061],
      [0.434, 0.219, 0.013, 0.021],
    ])
    if (k.detailed) {
      k.cylinder(frame, [0, 0.217, 0.333], 0.103, 0.108, 0.016, axis, 20)
      for (const side of [-1, 1]) {
        rod(k, frame, [side * 0.104, 0.218, 0.331], [side * 0.092, 0.218, 0.373], 0.005)
        rod(k, frame, [side * 0.092, 0.218, 0.373], [0, 0.218, 0.444], 0.005)
        rod(k, frame, [0, 0.217 + side * 0.107, 0.332], [0, 0.217 + side * 0.066, 0.421], 0.005)
        rod(k, frame, [0, 0.217 + side * 0.066, 0.421], [0, 0.218, 0.444], 0.005)
      }
      k.cylinder(frame, [0, 0.326, -0.133], 0.06, 0.068, 0.028)
      k.cylinder(glass, [0, 0.347, -0.133], 0.042, 0.058, 0.026)
      k.cylinder(black, [0, 0.344, -0.215], 0.007, 0.007, 0.117, axis, 6)
    }
  } else {
    k.box(shade, [0, 0.131, 0.236], [0.107, 0.082, 0.173], undefined, 0.014)
    k.box(black, [0, 0.13, 0.324], [0.079, 0.042, 0.012])
  }
  for (const s of [-1, 1]) {
    k.box(s > 0 ? '#56ecb4' : red, [s * w * 0.99, 0.257, 0.052], [0.022, 0.019, 0.047])
    if (!k.detailed) continue
    const tilt: Vec = [-0.017, 0, s * 0.03]
    const x = s * w * 0.704
    k.cylinder(navy, [x, 0.271, 0.066], 0.067, 0.067, 0.013, tilt, 24)
    k.cylinder(white, [x, 0.279, 0.066], 0.048, 0.048, 0.004, tilt, 24)
    k.cylinder(red, [x, 0.282, 0.066], 0.029, 0.029, 0.004, tilt, 20)
    rod(k, shade, [w * s * 0.39, 0.238, -0.057], [w * s * 0.9, 0.26, -0.03], 0.0026)
    rod(k, shade, [w * s * 0.57, 0.242, -0.088], [w * s * 0.57, 0.251, -0.044], 0.002)
    rod(k, aluminium, [w * s * 0.32, 0.229, 0.232], [w * s * 0.81, 0.251, 0.15], 0.005)
    for (let i = 0; i < 3; i++) {
      const t = 0.484 + i * 0.036
      const band = i === 1 ? navy : white
      k.box(band, [s * w * t, 0.239, 0.052], [0.034 * w, 0.041, 0.25 - i * 0.009], [0, -s * 0.062, s * 0.057])
      k.box(band, [s * w * t, 0.267, 0.08], [0.034 * w, 0.009, 0.163], [0, -s * 0.062, s * 0.057])
    }
    if (!bomber) {
      for (const i of [0, 1])
        k.cylinder(black, [s * (0.241 + i * 0.04), 0.221, 0.243], 0.009, 0.012, 0.1, axis, 8)
    } else {
      body(k, shade, s * 0.512, [
        [-0.084, 0.175, 0.016, 0.016],
        [-0.045, 0.175, 0.037, 0.037],
        [0.143, 0.175, 0.036, 0.036],
        [0.184, 0.175, 0.008, 0.008],
      ])
      k.box(black, [s * 0.512, 0.177, -0.063], [0.083, 0.006, 0.051])
      k.box(black, [s * 0.512, 0.177, -0.063], [0.006, 0.083, 0.051])
    }
    rod(k, aluminium, [s * 0.072, 0.225, -0.187], [s * 0.111, 0.211, 0.135], 0.004)
  }
}

export function propeller(k: Kit) {
  for (let i = 0; i < 3; i++) {
    const a = (i * pi * 2) / 3,
      x = Math.sin(a),
      y = Math.cos(a)
    k.box(black, [x * 0.108, y * 0.108, 0], [0.038, 0.169, 0.012], [0, 0, -a], 0.005)
    k.box(gold, [x * 0.185, y * 0.185, 0], [0.038, 0.024, 0.014], [0, 0, -a])
    if (k.detailed) k.box(white, [x * 0.17, y * 0.17, 0], [0.038, 0.005, 0.013], [0, 0, -a])
  }
  body(k, red, 0, [
    [-0.011, 0, 0.042, 0.042],
    [0.019, 0, 0.044, 0.044],
    [0.066, 0, 0.024, 0.024],
    [0.079, 0, 0.008, 0.008],
  ])
}

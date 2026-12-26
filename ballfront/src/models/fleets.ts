import { black, brass, glass, gold, Kit, pi, red, rubber, shade, steel, white, type Vec } from './geometry'
import { loft, rod } from './loft'

const bulkhead = '#8799a2',
  rim = '#b6c3c5',
  deck = '#a4865d'
const gun: Vec = [pi / 2, 0, 0]
type Form = [number, number][] // longitudinal position, half beam

// Fair the bow down to the waterline. Superimposed layers give the hull
// a waterline stripe, armoured belt and a continuous recessed deck.
function hull(k: Kit, stations: Form, ink: string, base: number, height: number, taper: number) {
  loft(
    k,
    ink,
    stations.map(([z, w]) => [
      [w, height, z],
      [-w, height, z],
      [-w * taper, base, z * (0.96 + taper * 0.04)],
      [w * taper, base, z * (0.96 + taper * 0.04)],
    ]),
    true,
  )
}

function railing(k: Kit, stations: Form, y: number, height: number) {
  for (const side of [-1, 1]) {
    for (let i = 1; i < stations.length; i++) {
      const [z, w] = stations[i],
        [z0, w0] = stations[i - 1]
      const p: Vec = [w * side, y + height, z]
      rod(k, rim, [w0 * side, y + height, z0], p, 0.0019)
      rod(k, steel, [w * side, y, z], p, 0.0025)
    }
  }
}

function submersible(k: Kit) {
  const n = k.detailed ? 16 : 8
  const stations = [
    [-0.598, 0.017],
    [-0.492, 0.056],
    [-0.335, 0.089],
    [-0.05, 0.105],
    [0.251, 0.097],
    [0.433, 0.08],
    [0.546, 0.043],
    [0.6, 0.009],
  ]
  loft(
    k,
    rubber,
    stations.map(([z, r]) =>
      Array.from({ length: n }, (_, i): Vec => {
        const t = (2 * pi * i) / n
        return [r * Math.cos(t), 0.055 + r * Math.sin(t), z]
      }),
    ),
  )
  const deckLine: Form = [
    [-0.559, 0.009],
    [-0.423, 0.039],
    [-0.19, 0.071],
    [0.196, 0.071],
    [0.467, 0.041],
    [0.602, 0.007],
  ]
  hull(k, deckLine, shade, 0.071, 0.162, 0.94)
  hull(k, deckLine, steel, 0.156, 0.168, 1)
  k.cylinder(shade, [0, 0.217, 0.005], 0.049, 0.062, 0.118, undefined, 16, [1, 1, 2])
  k.cylinder(steel, [0, 0.283, 0.001], 0.053, 0.041, 0.052, undefined, 16, [1, 1, 2.12])
  k.cylinder(black, [0, 0.31, 0.001], 0.042, 0.042, 0.007, undefined, 16, [1, 1, 2.3])
  for (const sign of [-1, 1]) {
    k.box(shade, [0, 0.081, sign * 0.477], [0.284, 0.014, 0.056], [0, sign * 0.038, 0])
    const y = sign > 0 ? 0.456 : 0.406,
      z = 0.032 * sign
    k.cylinder(shade, [0, 0.343, z], 0.011, 0.017, 0.086)
    k.cylinder(rim, [0, (y + 0.38) / 2, z], 0.007, 0.007, y - 0.38)
    k.box(black, [0, y, z + 0.011], [0.021, 0.019, 0.039])
    if (!k.detailed) continue
    k.box(glass, [0, y, z + 0.031], [0.015, 0.013, 0.005])
    k.box(black, [0.052 * sign, 0.237, -0.005], [0.009, 0.02, 0.092])
    for (let i = -6; i <= 6; i++) {
      const u = Math.abs(i) / 6
      k.box(black, [sign * (0.072 - 0.023 * Math.max(0, 2 * u - 1)), 0.144, 0.064 * i], [0.009, 0.009, 0.032])
    }
    rod(k, black, [0.016 * sign, 0.17, -0.544], [0.02 * sign, 0.313, -0.094], 0.002)
    rod(k, black, [0.02 * sign, 0.313, 0.087], [0.016 * sign, 0.17, 0.542], 0.002)
  }
  k.box(steel, [0, 0.093, -0.546], [0.02, 0.187, 0.078], [-0.22, 0, 0])
  if (!k.detailed) return
  for (const z of [0.401, 0.337, -0.201, -0.369]) {
    k.cylinder(black, [0, 0.17, z], 0.026, 0.029, 0.012)
    k.cylinder(bulkhead, [0, 0.178, z], 0.021, 0.024, 0.011)
  }
  k.cylinder(steel, [0, 0.192, 0.2], 0.022, 0.031, 0.05)
  k.box(shade, [0, 0.228, 0.203], [0.054, 0.038, 0.059])
  rod(k, black, [0, 0.227, 0.222], [0, 0.246, 0.347], 0.01, 0.66)
  railing(k, deckLine.slice(1, -1), 0.166, 0.028)
  k.cylinder(brass, [0, 0.268, 0.106], 0.014, 0.014, 0.007, gun, 8)
}

function battery(k: Kit, s: number, z: number, base: number, big: boolean) {
  const r = big ? 0.096 : 0.061
  k.cylinder(shade, [0, (base + 0.152) / 2, s * z], r * 0.92, r, base - 0.152)
  k.cylinder(black, [0, base, s * z], r * 0.95, r * 0.92, 0.015)
  k.box(steel, [0, base + 0.043, s * z], [2.04 * r, 0.072, 1.67 * r], undefined, 0.018)
  if (k.detailed)
    k.box(bulkhead, [0, base + 0.076, s * (z - 0.007)], [r * 1.88, 0.012, 1.43 * r], undefined, 0.005)
  const length = big ? 0.238 : 0.159
  for (const x of big ? [-0.051, 0, 0.051] : [-0.023, 0.023]) {
    const a: Vec = [x, base + 0.038, s * (z + r * 0.73)]
    const b: Vec = [x, base + 0.066, s * (z + r * 0.73 + length)]
    const c: Vec = [x, base + 0.046, s * (z + r * 0.73 + 0.052)]
    rod(k, black, a, b, big ? 0.015 : 0.011, 0.68)
    if (k.detailed) {
      rod(k, shade, a, c, big ? 0.02 : 0.014, 0.81)
      k.cylinder(black, b, big ? 0.012 : 0.009, big ? 0.012 : 0.009, 0.018, gun, 8)
    }
  }
}

function bridge(k: Kit, big: boolean) {
  const w = big ? 0.221 : 0.159
  k.box(steel, [0, 0.204, 0.017], [w, 0.093, 0.435], undefined, 0.018)
  k.box(bulkhead, [0, 0.28, 0.106], [w * 0.76, 0.092, 0.175], undefined, 0.012)
  k.box(shade, [0, 0.325, 0.107], [w * 1.18, 0.022, 0.136])
  k.box(black, [0, 0.349, 0.103], [w * 0.92, 0.036, 0.117])
  k.box(rim, [0, 0.369, 0.106], [w * 1.035, 0.014, 0.135])
  k.cylinder(steel, [0, 0.392, 0.099], 0.036, 0.041, 0.038)
  k.box(shade, [0, 0.41, 0.109], [w * 0.69, 0.021, 0.037])
  const high = big ? 0.626 : 0.562
  k.cylinder(black, [0, (high + 0.242) / 2, 0.022], 0.006, 0.018, high - 0.242, undefined, 7)
  k.box(steel, [0, high - 0.073, 0.022], [0.209, 0.011, 0.015])
  k.box(gold, [0.051, high - 0.029, 0.022], [0.102, 0.048, 0.006])
  if (!k.detailed) return
  k.box(black, [0, high - 0.027, 0.022], [0.135, 0.007, 0.01])
  k.box(white, [0.051, high - 0.031, 0.022], [0.089, 0.009, 0.007])
  for (let i = -3; i <= 3; i++) k.box(glass, [i * w * 0.126, 0.349, 0.163], [w * 0.09, 0.02, 0.006])
  for (const s of [-1, 1]) {
    rod(k, shade, [s * w * 0.39, 0.255, -0.053], [0, high - 0.127, 0.022], 0.007)
    rod(k, black, [0, high - 0.005, 0.022], [s * 0.092, high - 0.073, 0.022], 0.0018)
    rod(k, black, [s * 0.092, high - 0.073, 0.022], [s * w * 0.61, 0.175, 0.32], 0.0016)
    rod(k, black, [s * 0.092, high - 0.073, 0.022], [s * 0.045, 0.19, -0.535], 0.0016)
    for (let i = 0; i < 5; i++) k.box(black, [s * w * 0.499, 0.221, 0.155 - i * 0.045], [0.008, 0.019, 0.022])
    k.box(s > 0 ? '#62d796' : red, [s * w * 0.554, 0.344, 0.153], [0.018, 0.02, 0.03])
  }
}

export function ship(k: Kit, kind: 'destroyer' | 'battleship' | 'submarine') {
  if (kind === 'submarine') return submersible(k)
  const big = kind === 'battleship',
    w = big ? 0.203 : 0.137,
    length = big ? 0.75 : 0.61
  const plan: Form = [
    [-1, 0.29],
    [-0.939, 0.58],
    [-0.764, 0.81],
    [-0.512, 0.96],
    [-0.2, 1],
    [0.24, 1],
    [0.526, 0.87],
    [0.748, 0.58],
    [0.898, 0.287],
    [1, 0.016],
  ].map(([z, b]) => [z * length, b * w])
  hull(k, plan, '#8b4135', -0.046, 0.042, 0.75)
  hull(k, plan, shade, 0.042, 0.145, 0.98)
  hull(k, plan, rim, 0.145, 0.155, 1)
  hull(k, plan, deck, 0.155, 0.162, 1)
  bridge(k, big)
  for (const s of [-1, 1]) {
    battery(k, s, big ? 0.461 : 0.323, 0.181, big)
    if (big) battery(k, s, 0.291, 0.263, true)
    const z = big ? -0.099 + s * 0.073 : -0.108
    if (big || s === 1) {
      k.cylinder(steel, [0, 0.293, z], 0.043, 0.052, 0.14, undefined, 12, [1, 1, 1.25])
      k.cylinder(red, [0, 0.333, z], 0.047, 0.047, 0.029, undefined, 12, [1, 1, 1.25])
      k.cylinder(black, [0, 0.361, z], 0.046, 0.046, 0.032, undefined, 12, [1, 1, 1.25])
    }
    if (!k.detailed) continue
    for (let i = 1; i < plan.length; i++) {
      const [z1, w1] = plan[i - 1],
        [z2, w2] = plan[i]
      rod(k, steel, [s * w1, 0.121, z1], [s * w2, 0.121, z2], 0.004)
      if (i < 2 || i > 8) continue
      for (const u of [0.2, 0.5, 0.8])
        k.cylinder(
          black,
          [s * (w1 + (w2 - w1) * u), 0.097, z1 + (z2 - z1) * u],
          0.007,
          0.007,
          0.009,
          [0, 0, pi / 2],
          7,
        )
    }
    const x = s * w * 0.724
    k.cylinder(rim, [x, 0.206, -0.036], 0.029, 0.018, 0.027, undefined, 10, [1, 1, 2.8])
    k.cylinder('#694930', [x, 0.22, -0.036], 0.023, 0.024, 0.006, undefined, 10, [1, 1, 2.8])
    for (const z of [0.014, -0.089]) {
      rod(k, steel, [s * w * 0.459, 0.183, z], [s * w * 0.633, 0.261, z], 0.005)
      rod(k, steel, [s * w * 0.633, 0.261, z], [x, 0.218, z], 0.004)
      k.box(white, [x, 0.223, z], [0.041, 0.007, 0.008])
    }
    for (const z of [0.149, -0.176]) {
      k.cylinder(steel, [x, 0.194, z], 0.035, 0.035, 0.063)
      k.cylinder(shade, [x, 0.229, z], 0.032, 0.033, 0.014)
      rod(k, black, [x, 0.235, z], [s * w * 1.242, 0.298, z], 0.007)
    }
    rod(k, black, [0.02 * s, 0.164, length * 0.928], [0.049 * s, 0.164, length * 0.752], 0.006)
    k.cylinder(black, [0.049 * s, 0.169, length * 0.752], 0.014, 0.014, 0.021)
  }
  if (k.detailed) railing(k, plan, 0.161, 0.034)
}

import { ship } from './fleets'
import { plane, propeller } from './airframes'
import {
  Kit,
  asset,
  black,
  brass,
  glass,
  gold,
  glint,
  pi,
  red,
  rubber,
  shade,
  steel,
  white,
} from './geometry'
import type { Kind } from '../contract'

const olive = '#65724e',
  leaf = '#858f5e',
  shadeGreen = '#49533c',
  slate = '#62788a',
  trim = '#a9bec4'
const axle: [number, number, number] = [0, 0, pi * 0.5]
const gun: [number, number, number] = [pi * 0.5, 0, 0]

function panzer(k: Kit, heavy: boolean) {
  const width = heavy ? 0.32 : 0.274,
    paint = heavy ? olive : slate
  // Paired rubber tracks, metal guide plates and road wheels.
  for (const side of [-1, 1]) {
    const x = width * side
    k.box(rubber, [x, 0.14, 0], [0.19, 0.255, 0.76], undefined, 0.043)
    for (const end of [-1, 1]) k.cylinder(rubber, [x, 0.14, end * 0.375], 0.127, 0.127, 0.19, axle, 16)
    k.box('#111d22', [x + side * 0.098, 0.14, 0], [0.014, 0.172, 0.766])
    const wheels = heavy ? 6 : 5
    for (let i = 0; i < wheels; i++) {
      const r = heavy ? 0.073 : 0.087,
        z = (i / (wheels - 1) - 0.5) * 0.744
      k.cylinder('#384851', [x + side * 0.091, 0.13, z], r * 1.08, r * 1.08, 0.05, axle)
      if (k.detailed) {
        k.cylinder(paint, [x + side * 0.116, 0.13, z], r * 0.8, r * 0.8, 0.014, axle)
        k.cylinder('#27353e', [x + side * 0.127, 0.13, z], r * 0.44, r * 0.44, 0.012, axle, 8)
        k.cylinder(brass, [x + side * 0.138, 0.13, z], r * 0.21, r * 0.21, 0.015, axle, 6)
      }
    }
    k.box(heavy ? leaf : '#859aa2', [x, 0.276, 0], [0.225, 0.039, 0.997], undefined, 0.008)
    if (k.detailed) {
      for (const z of [-0.415, -0.21, 0.21, 0.415]) k.box(paint, [x, 0.293, z], [0.227, 0.022, 0.056])
      k.cylinder(black, [x, 0.35, 0.391], 0.054, 0.054, 0.081, gun)
      k.cylinder(brass, [x, 0.35, 0.438], 0.045, 0.045, 0.012, gun, 16)
      k.orb(glint, [x, 0.35, 0.445], [0.037, 0.037, 0.014])
      k.box(white, [x - 0.012, 0.361, 0.458], [0.018, 0.014, 0.005])
      // Slatted side stowage with folded leather straps and pressed latches.
      k.box(shadeGreen, [x, 0.329, -0.224], [0.179, 0.072, 0.335], undefined, 0.017)
      k.box(heavy ? '#9b9e70' : trim, [x, 0.369, -0.224], [0.168, 0.021, 0.319], undefined, 0.006)
      for (const z of [-0.32, -0.138]) {
        k.box('#503e34', [x, 0.339, z], [0.181, 0.086, 0.022])
        k.box(brass, [x + side * 0.092, 0.342, z], [0.008, 0.03, 0.027])
      }
      k.box(steel, [x, 0.266, 0.502], [0.204, 0.017, 0.012])
      for (const z of [0.33, 0.411, -0.434])
        k.cylinder(trim, [x + side * 0.084, 0.309, z], 0.009, 0.012, 0.014, undefined, 6)
      k.box(red, [x, 0.305, -0.48], [0.099, 0.062, 0.022])
    }
  }
  k.box(shade, [0, 0.183, 0], [width * 2, 0.21, 0.763], undefined, 0.019)
  k.box(paint, [0, 0.327, -0.019], [width * 1.81, 0.157, 0.812], undefined, 0.032)
  k.box(heavy ? leaf : '#748b97', [0, 0.307, 0.37], [width * 1.87, 0.152, 0.174], [-0.61, 0, 0], 0.019)
  k.box(black, [0, 0.411, -0.297], [0.31, 0.025, 0.153])
  k.cylinder(rubber, [0, 0.388, 0.023], 0.195, 0.214, 0.064, undefined, 16)
  if (k.detailed) {
    for (let i = 0; i < 7; i++) k.box(shade, [i * 0.043 - 0.129, 0.427, -0.301], [0.022, 0.019, 0.141])
    for (const side of [-1, 1]) {
      k.cylinder(steel, [side * 0.204, 0.29, -0.428], 0.031, 0.031, 0.177)
      k.cylinder(black, [side * 0.204, 0.382, -0.428], 0.022, 0.022, 0.005)
      k.ring(black, [side * 0.135, 0.24, 0.482], 0.029, 0.009)
      for (let i = 0; i < 3; i++)
        k.cylinder(trim, [side * (0.093 + i * 0.042), 0.328, 0.454], 0.009, 0.009, 0.02, gun, 6)
    }
    k.box(brass, [0, 0.321, 0.437], [0.078, 0.139, 0.033], [-0.61, 0, 0])
    k.box('#152833', [0, 0.348, 0.438], [0.121, 0.034, 0.028])
    // Guide periscope and armored engine intake.
    for (let i = -3; i <= 3; i++) {
      k.box('#253139', [i * 0.026, 0.291, -0.431], [0.014, 0.051, 0.014], [-0.2, 0, 0])
      k.box(steel, [i * 0.026, 0.328, -0.435], [0.021, 0.007, 0.017])
    }
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i++)
        k.box('#292e2c', [side * width, 0.302, 0.054 + i * 0.032], [0.123, 0.01, 0.016])
      k.box(steel, [side * width, 0.333, -0.398], [0.161, 0.069, 0.036], undefined, 0.007)
      k.box('#101a23', [side * width, 0.342, -0.42], [0.118, 0.037, 0.009])
    }
    // Two part glacis and reinforced towing eyes.
    for (const side of [-1, 1]) {
      k.box(shadeGreen, [side * 0.158, 0.37, 0.408], [0.157, 0.027, 0.104], [-0.61, 0, 0], 0.008)
      k.box(steel, [side * 0.158, 0.392, 0.427], [0.097, 0.017, 0.019], [-0.61, 0, 0])
      k.cylinder(black, [side * 0.135, 0.239, 0.46], 0.021, 0.021, 0.062, gun, 8)
      k.cylinder(steel, [side * 0.135, 0.239, 0.493], 0.017, 0.017, 0.009, gun, 8)
    }
  }
}

function turret(k: Kit, heavy: boolean) {
  const paint = heavy ? olive : slate
  k.box(paint, [0, 0.493, -0.016], [heavy ? 0.484 : 0.438, 0.179, 0.416], undefined, 0.047)
  k.box(heavy ? leaf : '#8c9fa7', [0, 0.581, -0.016], [heavy ? 0.431 : 0.403, 0.029, 0.37], undefined, 0.018)
  k.box(shade, [0.036, 0.485, 0.176], [0.186, 0.154, 0.112], undefined, 0.028)
  k.box(black, [0.036, 0.485, 0.225], [0.135, 0.126, 0.042], undefined, 0.023)
  k.cylinder(black, [-0.041, 0.598, -0.047], 0.162, 0.169, 0.043, undefined, 20)
  k.cylinder('#263438', [-0.041, 0.662, -0.185], 0.144, 0.144, 0.047, [0.983, 0, 0], 18)
  if (k.detailed) {
    for (const side of [-1, 1]) {
      const x = side * (heavy ? 0.245 : 0.222)
      k.box('#314958', [x, 0.488, 0.002], [0.015, 0.119, 0.227])
      for (const z of [-0.136, -0.067, 0, 0.071, 0.127]) {
        k.cylinder(steel, [x * 0.8, 0.597, z], 0.011, 0.014, 0.012, undefined, 6)
      }
      for (const y of [0.455, 0.527])
        k.cylinder(trim, [x + side * 0.009, y, 0.091], 0.01, 0.012, 0.007, axle, 6)
      k.box(shadeGreen, [side * 0.167, 0.492, 0.192], [0.117, 0.129, 0.026], undefined, 0.009)
      for (const offset of [-0.042, 0.042])
        k.cylinder(steel, [side * 0.167, 0.492 + offset, 0.211], 0.011, 0.012, 0.012, gun, 6)
      k.box(white, [x + side * 0.012, 0.487, 0], [0.012, 0.114, 0.027])
      k.box(white, [x + side * 0.012, 0.487, 0], [0.012, 0.027, 0.111])
      k.box(brass, [x + side * 0.012, 0.487, -0.076], [0.012, 0.116, 0.02])
    }
    k.cylinder(black, [0.167, 0.744, -0.163], 0.004, 0.009, 0.394, [0, 0, -0.09], 6)
    k.orb('#e1912b', [0.184, 0.945, -0.163], [0.017, 0.017, 0.017])
    k.box(shade, [0.153, 0.634, 0.1], [0.056, 0.112, 0.053])
    k.box(glass, [0.153, 0.67, 0.13], [0.044, 0.028, 0.021])
    k.box('#16252d', [-0.131, 0.5, 0.206], [0.104, 0.038, 0.019])
    k.box(glass, [-0.131, 0.5, 0.218], [0.076, 0.024, 0.013])
  }
}

function tankCannon(k: Kit, heavy: boolean) {
  const r = heavy ? 0.058 : 0.041,
    d = heavy ? 0.592 : 0.463
  k.cylinder('#334753', [0.036, 0.485, 0.217 + d * 0.5], r, r, d, gun, 16)
  k.cylinder('#1e3139', [0.036, 0.485, 0.28], r * 1.4, r * 1.4, 0.142, gun)
  k.cylinder(steel, [0.036, 0.485, 0.283], r * 1.44, r * 1.44, 0.068, gun)
  if (k.detailed) {
    for (const z of [0.35, 0.381, d + 0.13])
      k.cylinder(shade, [0.036, 0.485, z], r * 1.12, r * 1.12, 0.022, gun, 18)
    k.cylinder('#26313b', [0.036, 0.485, d + 0.227], r * 1.385, r * 1.385, 0.014, gun, 18)
  }
  k.cylinder(black, [0.036, 0.485, 0.206 + d], r * 1.36, r * 1.36, 0.1, gun, 16)
  k.cylinder(gold, [0.036, 0.485, 0.176 + d], r * 1.39, r * 1.39, 0.02, gun, 16)
  k.cylinder(shade, [0.036, 0.485, 0.258 + d], r * 1.02, r * 1.02, 0.013, gun, 16)
  k.cylinder('#0e171b', [0.036, 0.485, 0.266 + d], r * 0.78, r * 0.78, 0.007, gun, 16)
}

// One closed belt of linked treads around the drive wheels. Small shared
// phases are enough to shift the entire continuous track by one link.
export const treadPhases = 6
export function treads(heavy: boolean, phase: number) {
  return asset('belt.' + heavy + '.' + phase, () => {
    const k = new Kit(false)
    const x = heavy ? 0.32 : 0.274,
      r = 0.127,
      d = 0.75,
      arc = pi * r
    const links = 32,
      step = (2 * d + 2 * arc) / links
    for (let i = 0; i < links; i++) {
      const travel = step * (i + phase / treadPhases)
      let y: number, z: number, a: number
      if (travel < d) {
        y = r
        z = travel - d * 0.5
        a = 0
      } else if (travel < d + arc) {
        a = (travel - d) / r
        y = Math.cos(a) * r
        z = d * 0.5 + Math.sin(a) * r
      } else if (travel < d * 2 + arc) {
        y = -r
        z = d * 0.5 - (travel - d - arc)
        a = pi
      } else {
        a = (travel - d * 2 - arc) / r + pi
        y = Math.cos(a) * r
        z = -d * 0.5 + Math.sin(a) * r
      }
      for (const side of [-1, 1]) k.box('#53636a', [side * x, 0.14 + y, z], [0.197, 0.019, 0.046], [a, 0, 0])
    }
    return k.finish()
  })
}

function lorry(k: Kit) {
  if (k.detailed)
    for (const s of [-1, 1]) {
      k.box(rubber, [s * 0.221, 0.424, 0.123], [0.015, 0.178, 0.018])
      k.cylinder(steel, [s * 0.248, 0.458, 0.174], 0.006, 0.006, 0.104, axle, 6)
      k.box(black, [s * 0.295, 0.457, 0.188], [0.057, 0.081, 0.022], undefined, 0.008)
      k.box(trim, [s * 0.295, 0.46, 0.175], [0.045, 0.066, 0.01])
      for (let i = 0; i < 5; i++)
        k.box(shadeGreen, [s * 0.204, 0.32, 0.296 + 0.025 * i], [0.014, 0.063, 0.012])
      for (const z of [-0.466, -0.265, -0.061]) k.box(brass, [s * 0.236, 0.303, z], [0.012, 0.032, 0.032])
      k.box(red, [s * 0.17, 0.236, -0.51], [0.075, 0.039, 0.02])
      k.cylinder(steel, [s * 0.182, 0.31, 0.484], 0.044, 0.044, 0.015, gun, 20)
      k.box(black, [s * 0.154, 0.212, 0.54], [0.061, 0.012, 0.017])
    }
  k.box(shade, [0, 0.149, 0], [0.445, 0.108, 1.047])
  for (const side of [-1, 1]) {
    for (const z of [0.315, -0.145, -0.38]) {
      k.cylinder(black, [0.236 * side, 0.121, z], 0.109, 0.109, 0.109, axle, 14)
      k.cylinder('#67725a', [0.28 * side, 0.121, z], 0.067, 0.067, 0.042, axle)
      if (k.detailed) k.cylinder(brass, [0.304 * side, 0.121, z], 0.029, 0.029, 0.024, axle, 6)
    }
    k.box(olive, [0.221 * side, 0.251, 0.296], [0.137, 0.046, 0.342])
    k.box(olive, [0.221 * side, 0.251, -0.259], [0.137, 0.046, 0.461])
    k.box(glass, [0.203 * side, 0.418, 0.127], [0.016, 0.154, 0.163])
    k.cylinder(glint, [0.182 * side, 0.31, 0.478], 0.037, 0.037, 0.064, gun)
  }
  k.box(olive, [0, 0.279, 0.215], [0.407, 0.19, 0.526], undefined, 0.025)
  k.box(shadeGreen, [0, 0.407, 0.107], [0.401, 0.167, 0.252], undefined, 0.016)
  k.box(glass, [0, 0.426, 0.224], [0.351, 0.126, 0.037], [-0.166, 0, 0])
  k.box(shade, [0, 0.426, 0.246], [0.02, 0.133, 0.028], [-0.166, 0, 0])
  k.box(leaf, [0, 0.514, 0.109], [0.436, 0.041, 0.266], undefined, 0.012)
  k.box(black, [0, 0.279, 0.48], [0.214, 0.149, 0.021])
  k.box('#4c5b45', [0, 0.172, 0.512], [0.533, 0.07, 0.064])
  k.box('#887953', [0, 0.355, -0.266], [0.462, 0.286, 0.472], undefined, 0.026)
  k.box(leaf, [0, 0.489, -0.266], [0.463, 0.127, 0.471], undefined, 0.044)
  for (const z of [-0.475, -0.265, -0.061]) k.box(shadeGreen, [0, 0.389, z], [0.47, 0.335, 0.021])
  if (k.detailed) for (let i = -3; i <= 3; i++) k.box(steel, [i * 0.028, 0.279, 0.494], [0.012, 0.137, 0.009])
}
function fieldGun(k: Kit) {
  if (k.detailed) {
    k.cylinder(black, [0, 0.606, 0.652], 0.054, 0.054, 0.019, [1.103, 0, 0], 20)
    k.cylinder(shade, [0, 0.342, 0.304], 0.03, 0.035, 0.53, [1.103, 0, 0], 20)
    k.ring(brass, [0.105, 0.354, -0.096], 0.065, 0.01, [0, pi / 2, 0])
    for (const s of [-1, 1]) {
      k.cylinder(steel, [s * 0.39, 0.201, 0], 0.04, 0.04, 0.028, axle)
      k.cylinder(shade, [s * 0.169, 0.476, 0.117], 0.009, 0.009, 0.172, axle)
      for (let j = 0; j < 10; j++) {
        const a = j * pi * 0.2
        k.cylinder(
          brass,
          [s * 0.371, 0.201 + 0.092 * Math.cos(a), 0.092 * Math.sin(a)],
          0.009,
          0.01,
          0.018,
          axle,
          6,
        )
        k.box(
          '#384438',
          [s * 0.284, 0.201 + 0.184 * Math.cos(a), 0.184 * Math.sin(a)],
          [0.126, 0.018, 0.036],
          [a, 0, 0],
        )
      }
    }
  }
  k.box(shadeGreen, [0, 0.23, -0.02], [0.652, 0.083, 0.083])
  for (const side of [-1, 1]) {
    k.cylinder(black, [side * 0.288, 0.201, 0], 0.184, 0.184, 0.128, axle, 16)
    k.cylinder(leaf, [side * 0.357, 0.201, 0], 0.126, 0.126, 0.024, axle)
    k.cylinder(shadeGreen, [side * 0.371, 0.201, 0], 0.067, 0.067, 0.037, axle)
    k.box(shadeGreen, [side * 0.135, 0.142, -0.311], [0.076, 0.068, 0.729], [-0.325, -side * 0.3, 0])
    k.box(black, [side * 0.245, 0.039, -0.622], [0.134, 0.053, 0.144])
    k.box(olive, [side * 0.169, 0.321, 0.12], [0.18, 0.291, 0.053], [-0.14, 0, 0], 0.012)
    k.box(brass, [side * 0.169, 0.432, 0.11], [0.173, 0.027, 0.06], [-0.14, 0, 0])
  }
  k.box(shade, [0, 0.291, -0.001], [0.148, 0.159, 0.354], undefined, 0.025)
  k.cylinder(steel, [0, 0.407, 0.256], 0.058, 0.067, 0.824, [1.103, 0, 0])
  k.cylinder(black, [0, 0.574, 0.587], 0.081, 0.081, 0.132, [1.103, 0, 0])
  k.cylinder(gold, [0, 0.567, 0.571], 0.082, 0.082, 0.025, [1.103, 0, 0])
}

export function vehicle(kind: Exclude<Kind, 'infantry'>, full: boolean) {
  return asset(kind + full, () => {
    const k = new Kit(full, kind === 'tank' || kind === 'heavy')
    if (kind === 'tank' || kind === 'heavy') panzer(k, kind === 'heavy')
    else if (kind === 'motor') lorry(k)
    else if (kind === 'artillery') fieldGun(k)
    else if (kind === 'fighter' || kind === 'bomber') plane(k, kind === 'bomber')
    else ship(k, kind)
    return k.finish()
  })
}
const parts = { turret, tankCannon, propeller }
export function extra(part: keyof typeof parts, full: boolean, heavy = false) {
  return asset(part + full + heavy, () => {
    const k = new Kit(full)
    parts[part](k, heavy)
    return k.finish()
  })
}

// Upgrades appear as brass service stripes on the hull, wing or cap.
export function levelMarks(kind: Kind | 'commander', rank: number) {
  return asset('grade.' + kind + '.' + rank, () => {
    const k = new Kit(false)
    for (let i = 0; i < rank; i++) {
      const x = i - (rank - 1) * 0.5
      if (kind === 'commander' || kind === 'infantry') {
        const y = kind === 'commander' ? 0.517 : 0.504
        k.box(gold, [x * 0.057, y, 0.067], [0.033, 0.036, 0.108])
      } else if (kind === 'fighter' || kind === 'bomber') {
        for (const side of [-1, 1])
          k.box(gold, [side * (0.151 + i * 0.029), 0.276, 0.065], [0.013, 0.013, 0.208])
      } else if (kind === 'tank' || kind === 'heavy') {
        for (const side of [-1, 1])
          k.box(
            gold,
            [side * (kind === 'heavy' ? 0.321 : 0.272), 0.31, 0.036 + x * 0.059],
            [0.127, 0.025, 0.032],
          )
      } else if (kind === 'motor') {
        k.box(gold, [x * 0.06, 0.559, -0.246], [0.031, 0.013, 0.264])
      } else if (kind === 'artillery') {
        for (const side of [-1, 1]) k.box(gold, [side * 0.291, 0.387, x * 0.029], [0.102, 0.018, 0.014])
      } else {
        k.box(gold, [0, 0.184, -0.313 + x * 0.042], [kind === 'battleship' ? 0.297 : 0.179, 0.014, 0.021])
      }
    }
    return k.finish()
  })
}

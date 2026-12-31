import * as THREE from 'three'
import { U } from './common.js'

// World spans X: [-7000, 7000], Z: [-8500, 7500]. -Z is North (Black Sea), +Z is South (Marmara), +X is Asia, -X is Europe.
export const WORLD_SIZE = 16000
export const HALF_W = 8000

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

// Deterministic 2D value noise + fBm for natural Bosphorus hillsides & coastlines.
function h2(ix, iz) {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123
  return n - Math.floor(n)
}
export function noise2(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z)
  const fx = x - ix, fz = z - iz
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz)
  const a = h2(ix, iz), b = h2(ix + 1, iz)
  const c = h2(ix, iz + 1), d = h2(ix + 1, iz + 1)
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz
}
export function fbm2(x, z, oct = 4) {
  let v = 0, a = 0.5, f = 1
  for (let i = 0; i < oct; i++) {
    v += a * noise2(x * f, z * f)
    f *= 2.04
    a *= 0.5
  }
  return v
}

// Iconic sinuous S-curve of the Istanbul Bosphorus centerline X(z).
export function straitCenter(z) {
  return (
    260 * Math.sin(z * 0.00072 + 0.55) +
    190 * Math.sin(z * 0.00145 - 0.9) -
    110 * Math.cos(z * 0.00042)
  )
}

// Half-width of the Bosphorus (narrowest at Rumeli Hisarı z=-2700, widening into Marmara z>+3600 & Black Sea z<-6500).
export function straitHalfWidth(z) {
  const base = 540 + 135 * Math.sin(z * 0.0011 + 1.1) - 140 * Math.exp(-Math.pow((z + 2700) / 1100, 2))
  const marmara = 2600 * smooth(3300, 5600, z)
  const blackSea = 2100 * smooth(-5900, -7800, z)
  return base + marmara + blackSea
}

// Golden Horn (Haliç) inlet carving northwest on the European side from Sarayburnu/Karaköy.
function halicDist(x, z) {
  // Parametric curve from mouth (-380, 2750) to (-3400, 1450)
  const t = clamp((-380 - x) / 3100, 0, 1)
  const cz = 2750 - t * 1350 + 190 * Math.sin(t * 4.2)
  const hw = (290 * (1 - 0.52 * t) + 120 * smooth(0.15, 0, t)) * smooth(1.0, 0.88, t)
  const dxEnd = Math.max(0, x - (-240))
  const dxFar = Math.max(0, -3550 - x)
  const d = Math.hypot(dxEnd + dxFar, z - cz) - hw
  return d
}

// Maiden's Tower (Kız Kulesi) rocky islet in southern Bosphorus.
export const KIZ_KULESI = { x: 420, z: 2580 }

// Signed distance to land: < 0 in water, > 0 on land.
export function landSignedDist(x, z) {
  const cx = straitCenter(z)
  const hw = straitHalfWidth(z)
  const coastWiggle = (fbm2(x * 0.0013 + 3.1, z * 0.0013 - 1.7, 3) - 0.5) * 160
  let d = Math.abs(x - cx) - hw + coastWiggle

  // Open Sea of Marmara south of Tarihi Yarımada & Kadıköy
  const southLine = 3950 + 550 * smooth(-500, -3800, x) + 420 * smooth(600, 4200, x)
  const dMarmara = southLine - z + coastWiggle * 0.8
  d = Math.min(d, dMarmara)

  // Carve Golden Horn (Haliç) on European side
  if (x < 0 && z > 800 && z < 3500) {
    d = Math.min(d, halicDist(x, z))
  }

  // Kız Kulesi rocky islet (small island in the water)
  const dIslet = 54 - Math.hypot(x - KIZ_KULESI.x, z - KIZ_KULESI.z)
  d = Math.max(d, dIslet)

  return d
}

// Procedural elevation in meters (0 = sea level, <0 = seabed, >0 = Istanbul hills).
export function terrainHeight(x, z) {
  const d = landSignedDist(x, z)
  if (d <= 0) {
    return -clamp(-d * 0.09, 0.5, 58)
  }
  // Crisp Bosphorus seawall / waterfront embankment (yalı terrace) then rolling hills
  const seawall = 3.2 * smooth(0, 14, d)
  const rise = smooth(15, 780, d)
  const nBroad = fbm2(x * 0.00055 + 11.4, z * 0.00055 + 4.2, 4)
  const nRidge = fbm2(x * 0.0016 - 5.2, z * 0.0016 + 8.9, 3)
  let h = seawall + rise * (48 + 95 * nBroad + 26 * (nRidge - 0.5))

  // Iconic Istanbul hills:
  // 1. Büyük Çamlıca Tepesi (Asian side, 268m peak!)
  h += 188 * Math.exp(-(Math.pow(x - 2450, 2) + Math.pow(z - 1450, 2)) / (1150 * 1150))
  // 2. Beyoğlu / Galata / Taksim ridge
  h += 55 * Math.exp(-(Math.pow(x + 1250, 2) + Math.pow(z - 1650, 2)) / (750 * 750))
  // 3. Tarihi Yarımada (Sultanahmet plateau ~55m)
  h += 38 * Math.exp(-(Math.pow(x + 1350, 2) + Math.pow(z - 3250, 2)) / (650 * 650))
  // 4. Rumeli Hisarı / Bebek steep Bosphorus bluffs
  h += 72 * Math.exp(-(Math.pow(x + 1100, 2) + Math.pow(z + 2500, 2)) / (850 * 850))
  // 5. Beykoz / Anadolu Hisarı forested northern hills
  h += 88 * Math.exp(-(Math.pow(x - 1650, 2) + Math.pow(z + 3100, 2)) / (1200 * 1200))

  // Keep Kız Kulesi islet flat at +3.6m
  const dKiz = Math.hypot(x - KIZ_KULESI.x, z - KIZ_KULESI.z)
  if (dKiz < 62) {
    h = 3.6 * smooth(58, 34, dKiz)
  }
  return h
}

// Compute shore coordinates on both banks for any Z (used for bridges & waterfront yalıs).
export function bankPoints(z) {
  const cx = straitCenter(z)
  let xEu = cx, xAs = cx
  for (let dx = 100; dx < 2200; dx += 8) {
    if (landSignedDist(cx - dx, z) > 10) { xEu = cx - dx; break }
  }
  for (let dx = 100; dx < 2200; dx += 8) {
    if (landSignedDist(cx + dx, z) > 10) { xAs = cx + dx; break }
  }
  return { xEu, xAs, mid: (xEu + xAs) * 0.5, span: xAs - xEu }
}

// Precomputed key Istanbul landmarks & the 7 mythic Fire Beacons!
const b1 = bankPoints(400)
const b2 = bankPoints(-3150)

export const BRIDGE1 = { z: 400, ...b1, deckY: 68, towerH: 174, name: '15 Temmuz Şehitler Köprüsü' }
export const BRIDGE2 = { z: -3150, ...b2, deckY: 68, towerH: 162, name: 'Fatih Sultan Mehmet Köprüsü' }

export const LANDMARKS = [
  { id: 'kizkulesi', name: 'Kız Kulesi', sub: 'Boğazın İncisi', x: KIZ_KULESI.x, z: KIZ_KULESI.z, beaconY: 44 },
  { id: 'kopru1', name: '15 Temmuz Köprüsü', sub: 'İki Kıtanın Kemeri', x: BRIDGE1.mid, z: BRIDGE1.z, beaconY: BRIDGE1.deckY + 42 },
  { id: 'ortakoy', name: 'Ortaköy Camii', sub: 'Boğazın Barok Tacı', x: BRIDGE1.xEu - 28, z: BRIDGE1.z + 215, beaconY: 48 },
  { id: 'galata', name: 'Galata Kulesi', sub: 'Haliç Nöbetçisi', x: -1080, z: 2180, beaconY: terrainHeight(-1080, 2180) + 78 },
  { id: 'ayasofya', name: 'Ayasofya & Sultanahmet', sub: 'Tarihi Yarımada', x: -1240, z: 3260, beaconY: terrainHeight(-1240, 3260) + 80 },
  { id: 'rumeli', name: 'Rumeli Hisarı', sub: 'Boğazkesen Kalesi', x: BRIDGE2.xEu - 95, z: BRIDGE2.z + 460, beaconY: terrainHeight(BRIDGE2.xEu - 95, BRIDGE2.z + 460) + 64 },
  { id: 'camlica', name: 'Büyük Çamlıca', sub: 'Yedi Tepenin Zirvesi', x: 2450, z: 1450, beaconY: terrainHeight(2450, 1450) + 170 },
]

export function districtName(x, z) {
  let best = null, bestD = 900
  for (const lm of LANDMARKS) {
    const d = Math.hypot(x - lm.x, z - lm.z)
    if (d < bestD) { bestD = d; best = lm.name }
  }
  if (best) return best
  if (Math.hypot(x - BRIDGE2.mid, z - BRIDGE2.z) < 700) return BRIDGE2.name
  const d = landSignedDist(x, z)
  if (d < -40) {
    if (z > 3900) return 'Marmara Denizi'
    if (z < -6200) return 'Karadeniz Ağzı'
    if (x < -450 && z > 1200 && z < 3100) return 'Haliç (Altın Boynuz)'
    return 'İstanbul Boğazı'
  }
  if (x > straitCenter(z)) {
    if (z > 2200) return 'Üsküdar · Anadolu'
    if (z > -200) return 'Beylerbeyi · Çengelköy'
    if (z > -3600) return 'Kandilli · Anadolu Hisarı'
    return 'Beykoz Tepeleri'
  } else {
    if (z > 2750) return 'Tarihi Yarımada'
    if (z > 1300) return 'Beyoğlu · Beşiktaş'
    if (z > -1500) return 'Ortaköy · Bebek'
    return 'Emirgan · Sarıyer'
  }
}

// Bake 512x512 shore-distance & bathymetry texture for ultra-fast ocean shader lookups.
export function buildDepthMap() {
  const N = 512
  const data = new Uint8Array(N * N * 4)
  const span = U.uWorld.value // 24000m coverage centered at (0,0)
  for (let j = 0; j < N; j++) {
    const z = (j / (N - 1) - 0.5) * span
    for (let i = 0; i < N; i++) {
      const x = (i / (N - 1) - 0.5) * span
      const d = landSignedDist(x, z)
      // R = normalized water depth / distance from shore (0 at shore/land, 1 in deep channel)
      const waterDist = clamp(-d / 520, 0, 1)
      // G = fine coastal foam zone (1 right along coast)
      const shore = clamp(1 - Math.abs(d) / 68, 0, 1)
      // B = land mask
      const land = d > 0 ? 1 : 0
      const idx = (j * N + i) * 4
      data[idx] = Math.round(waterDist * 255)
      data[idx + 1] = Math.round(shore * 255)
      data[idx + 2] = Math.round(land * 255)
      data[idx + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat)
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  tex.needsUpdate = true
  U.uDepthMap.value = tex
  return tex
}

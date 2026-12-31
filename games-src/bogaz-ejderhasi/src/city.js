import * as THREE from 'three'
import { U, GLSL_COMMON, patchStandard } from './common.js'
import {
  WORLD_SIZE,
  terrainHeight,
  landSignedDist,
  straitCenter,
  straitHalfWidth,
  fbm2,
  BRIDGE1,
  BRIDGE2,
  KIZ_KULESI,
  LANDMARKS,
} from './geo.js'

// Seeded PRNG for deterministic Istanbul layout.
function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Procedural building facade + glowing night window canvas textures.
function makeFacadeTextures(modern = false) {
  const w = 128, h = 128
  const cAlb = document.createElement('canvas'); cAlb.width = w; cAlb.height = h
  const cEmi = document.createElement('canvas'); cEmi.width = w; cEmi.height = h
  const gA = cAlb.getContext('2d'), gE = cEmi.getContext('2d')
  const rng = mulberry32(modern ? 9912 : 4417)

  gA.fillStyle = modern ? '#5a6d7e' : '#d6c8b4'
  gA.fillRect(0, 0, w, h)
  gE.fillStyle = '#000000'
  gE.fillRect(0, 0, w, h)

  const cols = modern ? 8 : 6, rows = modern ? 12 : 8
  const cw = w / cols, rh = h / rows
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = c * cw + cw * 0.18, py = r * rh + rh * 0.2
      const pw = cw * 0.64, ph = rh * 0.56
      gA.fillStyle = modern ? '#263849' : '#3a424d'
      gA.fillRect(px, py, pw, ph)
      if (rng() > (modern ? 0.34 : 0.42)) {
        const warm = rng()
        gE.fillStyle = modern
          ? (warm > 0.35 ? '#ffd48a' : '#a8dcff')
          : (warm > 0.2 ? '#ffba59' : '#ffe3a8')
        gE.fillRect(px + 0.5, py + 0.5, pw - 1, ph - 1)
      }
    }
  }
  const alb = new THREE.CanvasTexture(cAlb)
  alb.colorSpace = THREE.SRGBColorSpace
  alb.wrapS = alb.wrapT = THREE.RepeatWrapping
  const emi = new THREE.CanvasTexture(cEmi)
  emi.colorSpace = THREE.SRGBColorSpace
  emi.wrapS = emi.wrapT = THREE.RepeatWrapping
  return { alb, emi }
}

const TERRAIN_VERT = /* glsl */ `
varying vec3 vW, vN;
varying float vUrban, vCoast;
attribute float aUrban;
attribute float aCoast;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vUrban = aUrban;
  vCoast = aCoast;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const TERRAIN_FRAG =
  GLSL_COMMON +
  /* glsl */ `
varying vec3 vW, vN;
varying float vUrban, vCoast;

void main() {
  if (vW.y < -1.5) discard;
  vec3 N = normalize(vN);
  float n1 = vnoise(vW.xz * 0.0085);
  float n2 = vnoise(vW.xz * 0.045);
  float slope = 1.0 - clamp(N.y, 0.0, 1.0);

  // Lush Mediterranean cypress-emerald hills, warm Anatolian limestone & Istanbul stone urban fabric
  vec3 grass = mix(vec3(0.038, 0.145, 0.038), vec3(0.115, 0.235, 0.055), n1);
  vec3 rock = mix(vec3(0.24, 0.20, 0.15), vec3(0.36, 0.30, 0.23), n2);
  vec3 urban = mix(vec3(0.18, 0.16, 0.13), vec3(0.29, 0.23, 0.17), n2);
  vec3 seawall = vec3(0.34, 0.31, 0.27);

  vec3 alb = mix(grass, urban, smoothstep(0.18, 0.78, vUrban));
  alb = mix(alb, rock, smoothstep(0.22, 0.50, slope));
  alb = mix(alb, seawall, smoothstep(0.45, 0.92, vCoast) * (1.0 - smoothstep(2.0, 9.0, vW.y)));
  alb *= 0.84 + 0.32 * n2;

  float sh = cloudShadow(vW) * dragonShadow(vW);
  vec3 col = shadeLit(alb, N, vW, 0.06, 0.90, sh);

  // Sparkling Istanbul coastal necklace & hillside street lights at dusk & night!
  float glow = smoothstep(0.08, 0.85, uNight + (1.0 - clamp(uSunTrue.y * 5.0, 0.0, 1.0)) * 0.35);
  if (glow > 0.01) {
    // Coastal promenade pearls along the entire Bosphorus shore
    float coastPearls = smoothstep(0.4, 0.95, vCoast) * (0.45 + 0.55 * sin(vW.z * 0.16 + vW.x * 0.12));
    // Urban boulevard grid & amber hillside sparkle
    vec2 gp = abs(fract(vW.xz * 0.012 + vec2(n1 * 0.35)) - 0.5);
    float road = smoothstep(0.075, 0.01, min(gp.x, gp.y));
    float sparkle = smoothstep(0.62, 0.92, vnoise(vW.xz * 0.095));
    float cityGlow = vUrban * (road * 0.55 + sparkle * 0.48) * smoothstep(2.0, 18.0, vW.y);
    col += vec3(1.15, 0.62, 0.18) * (coastPearls * 0.62 + cityGlow * 0.85) * glow;
  }

  gl_FragColor = vec4(haze(col, vW), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

function buildTerrain(scene) {
  const seg = 220
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, seg, seg)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position
  const urban = new Float32Array(pos.count)
  const coast = new Float32Array(pos.count)

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i)
    const h = terrainHeight(x, z)
    pos.setY(i, h)
    const d = landSignedDist(x, z)
    coast[i] = d > -8 && d < 55 ? 1 - Math.abs(d - 12) / 48 : 0
    // Urban density: dense south/central Istanbul, greener northern Beykoz/Sarıyer & steep hilltops
    const southDense = THREE.MathUtils.smoothstep(-z, -4800, 3800) // wait: z higher is south!
    const urbanBias = THREE.MathUtils.clamp(
      (0.32 + 0.68 * (1 - THREE.MathUtils.smoothstep(-z, 1200, 5800))) *
        (1 - THREE.MathUtils.smoothstep(h, 115, 225)) *
        (1 - THREE.MathUtils.smoothstep(Math.abs(x - straitCenter(z)), 1800, 4800) * 0.55),
      0,
      1,
    )
    void southDense
    urban[i] = d > 6 ? urbanBias : 0
  }
  geo.setAttribute('aUrban', new THREE.BufferAttribute(urban, 1))
  geo.setAttribute('aCoast', new THREE.BufferAttribute(coast, 1))
  geo.computeVertexNormals()

  const mat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: TERRAIN_VERT,
    fragmentShader: TERRAIN_FRAG,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.renderOrder = 2
  scene.add(mesh)
  return mesh
}

function makeMat(opts) {
  return patchStandard(new THREE.MeshStandardMaterial(opts))
}

// Build iconic Istanbul Suspension Bridge (15 Temmuz Şehitler or FSM) with catenary cables, hangers, towers & glowing night LEDs!
function buildBridge(scene, cfg, ledHexA, ledHexB) {
  const g = new THREE.Group()
  const { z, xEu, xAs, deckY, towerH } = cfg
  const span = xAs - xEu
  const mid = (xEu + xAs) * 0.5
  const totalLen = span + 620

  const steelMat = makeMat({ color: 0xd9dde2, roughness: 0.42, metalness: 0.58 })
  const deckMat = makeMat({ color: 0x3b4046, roughness: 0.78, metalness: 0.25 })
  const ledMat = new THREE.MeshBasicMaterial({ color: ledHexA })
  const ledMatB = new THREE.MeshBasicMaterial({ color: ledHexB })

  // Sleek aerodynamic box-girder roadway deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(totalLen, 4.4, 32), deckMat)
  deck.position.set(mid, deckY, z)
  g.add(deck)

  // Glowing roadway side edge rails
  for (const s of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(totalLen, 1.4, 1.2), ledMat)
    rail.position.set(mid, deckY + 2.4, z + s * 15.6)
    g.add(rail)
  }

  // Twin iconic portal suspension towers on both shores
  const towerXs = [xEu + 30, xAs - 30]
  for (const tx of towerXs) {
    const baseY = Math.max(-12, terrainHeight(tx, z) - 10)
    const h = towerH - baseY
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(10.5, h, 8.5), steelMat)
      leg.position.set(tx, baseY + h * 0.5, z + s * 17.5)
      g.add(leg)
      // Vertical LED light strip along tower edge
      const strip = new THREE.Mesh(new THREE.BoxGeometry(11.2, towerH - deckY + 24, 1.6), ledMatB)
      strip.position.set(tx, deckY + (towerH - deckY) * 0.5 + 8, z + s * 17.5)
      g.add(strip)
    }
    // 3 horizontal portal cross-beams
    for (const py of [deckY - 6, deckY + (towerH - deckY) * 0.52, towerH - 5]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(8.5, 6.2, 37), steelMat)
      beam.position.set(tx, py, z)
      g.add(beam)
    }
  }

  // Parabolic main suspension cables + vertical suspender hangers (with glowing LED nodes!)
  const hangMats = []
  const cablePts = (sideZ) => {
    const pts = []
    const steps = 28
    // West backspan -> West tower -> Main parabolic span -> East tower -> East backspan
    const x0 = towerXs[0] - 290, x1 = towerXs[0], x2 = towerXs[1], x3 = towerXs[1] + 290
    pts.push(new THREE.Vector3(x0, deckY + 2, sideZ))
    pts.push(new THREE.Vector3((x0 + x1) * 0.5, (deckY + towerH) * 0.48, sideZ))
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const px = THREE.MathUtils.lerp(x1, x2, t)
      const sag = 4 * t * (1 - t)
      const py = towerH - sag * (towerH - deckY - 7)
      pts.push(new THREE.Vector3(px, py, sideZ))
    }
    pts.push(new THREE.Vector3((x2 + x3) * 0.5, (deckY + towerH) * 0.48, sideZ))
    pts.push(new THREE.Vector3(x3, deckY + 2, sideZ))
    return pts
  }

  const hangerGeo = new THREE.CylinderGeometry(0.45, 0.45, 1, 5)
  const hangerMesh = new THREE.InstancedMesh(hangerGeo, ledMat, 96)
  let hIdx = 0
  const m4 = new THREE.Matrix4()
  for (const s of [-1, 1]) {
    const sz = z + s * 17.2
    const curve = new THREE.CatmullRomCurve3(cablePts(sz))
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 52, 1.35, 6, false), steelMat)
    g.add(tube)
    // Suspender cables across main span
    const nH = 38
    for (let i = 1; i < nH; i++) {
      const t = i / nH
      const px = THREE.MathUtils.lerp(towerXs[0], towerXs[1], t)
      const sag = 4 * t * (1 - t)
      const cy = towerH - sag * (towerH - deckY - 7)
      const len = cy - deckY
      if (len > 3 && hIdx < 96) {
        m4.makeTranslation(px, deckY + len * 0.5, sz).scale(new THREE.Vector3(1, len, 1))
        hangerMesh.setMatrixAt(hIdx++, m4)
      }
    }
  }
  hangerMesh.count = hIdx
  hangerMesh.instanceMatrix.needsUpdate = true
  g.add(hangerMesh)
  hangMats.push(ledMat, ledMatB)

  // Moving tiny car headlights/taillights crossing the bridge!
  const carCount = 44
  const carGeo = new THREE.BoxGeometry(4.2, 1.6, 2.2)
  const carMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
  const cars = new THREE.InstancedMesh(carGeo, carMat, carCount)
  const carMeta = []
  for (let i = 0; i < carCount; i++) {
    const dir = i % 2 === 0 ? 1 : -1
    carMeta.push({
      dir,
      u: i / carCount,
      speed: (32 + (i % 7) * 5) / totalLen,
      laneZ: z + dir * (4.5 + (i % 3) * 3.6),
    })
    cars.setColorAt(i, new THREE.Color(dir > 0 ? 0xffebb8 : 0xff3b2f))
  }
  cars.instanceColor.needsUpdate = true
  g.add(cars)

  scene.add(g)
  return {
    update(t, night) {
      // Shift 1st bridge LEDs gracefully like real Istanbul night light show
      const k = 0.5 + 0.5 * Math.sin(t * 0.45)
      const cA = new THREE.Color(ledHexA).lerp(new THREE.Color(ledHexB), k)
      const dim = THREE.MathUtils.lerp(0.32, 1.6, THREE.MathUtils.smoothstep(night, 0.05, 0.75))
      ledMat.color.copy(cA).multiplyScalar(dim)
      ledMatB.color.setHex(ledHexB).multiplyScalar(dim * 1.15)
      for (let i = 0; i < carCount; i++) {
        const cm = carMeta[i]
        const u = (cm.u + t * cm.speed * cm.dir + 100) % 1
        const px = mid - totalLen * 0.5 + u * totalLen
        m4.makeTranslation(px, deckY + 3.1, cm.laneZ)
        cars.setMatrixAt(i, m4)
      }
      cars.instanceMatrix.needsUpdate = true
    },
  }
}

// Build iconic Ottoman Imperial Mosque (Ayasofya / Sultanahmet / Ortaköy)
function buildMosque(scene, x, z, scale, minarets = 4, wallHex = 0xe8d5b8, domeHex = 0x5c6670) {
  const g = new THREE.Group()
  const y0 = terrainHeight(x, z)
  g.position.set(x, y0 - 2, z)

  const wallMat = makeMat({ color: wallHex, roughness: 0.72, metalness: 0.05 })
  const domeMat = makeMat({ color: domeHex, roughness: 0.44, metalness: 0.32 })
  const goldMat = makeMat({ color: 0xf4c45a, roughness: 0.25, metalness: 0.85 })

  // Main sanctuary & courtyard podium
  const base = new THREE.Mesh(new THREE.BoxGeometry(58 * scale, 22 * scale, 54 * scale), wallMat)
  base.position.y = 11 * scale
  g.add(base)

  // Cascading central dome + 4 flanking half-domes
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(19 * scale, 20.5 * scale, 10 * scale, 20), wallMat)
  drum.position.y = 25 * scale
  g.add(drum)
  const mainDome = new THREE.Mesh(
    new THREE.SphereGeometry(19.5 * scale, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.54),
    domeMat,
  )
  mainDome.position.y = 29 * scale
  g.add(mainDome)
  const finial = new THREE.Mesh(new THREE.ConeGeometry(1.1 * scale, 7 * scale, 8), goldMat)
  finial.position.y = 51.5 * scale
  g.add(finial)

  for (const [ox, oz] of [[20, 0], [-20, 0], [0, 19], [0, -19]]) {
    const sd = new THREE.Mesh(
      new THREE.SphereGeometry(11.5 * scale, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
      domeMat,
    )
    sd.position.set(ox * scale, 21.5 * scale, oz * scale)
    g.add(sd)
  }

  // Slender Ottoman pencil minarets with şerefe balconies & lead cones
  const mPos =
    minarets === 2
      ? [[-24, 20], [24, 20]]
      : minarets === 6
      ? [[-32, -28], [32, -28], [-32, 28], [32, 28], [-38, 0], [38, 0]]
      : [[-30, -26], [30, -26], [-30, 26], [30, 26]]
  for (const [mx, mz] of mPos) {
    const mh = (58 + (Math.abs(mx) > 34 ? -6 : 0)) * scale
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.8 * scale, 2.7 * scale, mh, 10), wallMat)
    shaft.position.set(mx * scale, mh * 0.5, mz * scale)
    g.add(shaft)
    for (const bf of [0.58, 0.82]) {
      const bal = new THREE.Mesh(new THREE.CylinderGeometry(3.2 * scale, 2.4 * scale, 2.2 * scale, 10), wallMat)
      bal.position.set(mx * scale, mh * bf, mz * scale)
      g.add(bal)
    }
    const spire = new THREE.Mesh(new THREE.ConeGeometry(2.0 * scale, 14 * scale, 10), domeMat)
    spire.position.set(mx * scale, mh + 7 * scale, mz * scale)
    g.add(spire)
  }
  scene.add(g)
  return g
}

function buildGalataTower(scene, x, z) {
  const g = new THREE.Group()
  g.position.set(x, terrainHeight(x, z) - 3, z)
  const stone = makeMat({ color: 0xcabca5, roughness: 0.82, metalness: 0.04 })
  const roof = makeMat({ color: 0x454e59, roughness: 0.48, metalness: 0.3 })
  const warmGlow = new THREE.MeshBasicMaterial({ color: 0xffc668 })

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(10.5, 12.2, 54, 18), stone)
  shaft.position.y = 27
  g.add(shaft)
  const gallery = new THREE.Mesh(new THREE.CylinderGeometry(13.2, 11.4, 5.5, 18), stone)
  gallery.position.y = 53
  g.add(gallery)
  const glowRing = new THREE.Mesh(new THREE.CylinderGeometry(11.3, 11.3, 3.6, 18), warmGlow)
  glowRing.position.y = 56.5
  g.add(glowRing)
  const cone = new THREE.Mesh(new THREE.ConeGeometry(12.2, 24, 18), roof)
  cone.position.y = 70
  g.add(cone)
  scene.add(g)
}

function buildKizKulesi(scene) {
  const g = new THREE.Group()
  g.position.set(KIZ_KULESI.x, 2.2, KIZ_KULESI.z)
  const white = makeMat({ color: 0xf2ece0, roughness: 0.65, metalness: 0.04 })
  const tile = makeMat({ color: 0xb84c35, roughness: 0.72, metalness: 0.05 })
  const slate = makeMat({ color: 0x444e5a, roughness: 0.45, metalness: 0.3 })
  const lamp = new THREE.MeshBasicMaterial({ color: 0xffe090 })

  // Stone sea bastion & red tiled terrace
  const bastion = new THREE.Mesh(new THREE.CylinderGeometry(36, 42, 6, 12), makeMat({ color: 0x8d8579, roughness: 0.85 }))
  bastion.position.y = 1
  g.add(bastion)
  const house = new THREE.Mesh(new THREE.BoxGeometry(24, 12, 20), white)
  house.position.y = 10
  g.add(house)
  const hRoof = new THREE.Mesh(new THREE.ConeGeometry(17.5, 7, 4), tile)
  hRoof.rotation.y = Math.PI / 4
  hRoof.position.y = 19.5
  g.add(hRoof)
  // Iconic central watchtower & cupola
  const tower = new THREE.Mesh(new THREE.BoxGeometry(10.5, 22, 10.5), white)
  tower.position.set(2, 21, 0)
  g.add(tower)
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 5, 10), lamp)
  lantern.position.set(2, 34, 0)
  g.add(lantern)
  const dome = new THREE.Mesh(new THREE.ConeGeometry(5.5, 9, 10), slate)
  dome.position.set(2, 40.5, 0)
  g.add(dome)
  scene.add(g)
}

function buildRumeliHisari(scene, x, z) {
  const g = new THREE.Group()
  const stone = makeMat({ color: 0x9b9282, roughness: 0.88 })
  const roof = makeMat({ color: 0x4a4f55, roughness: 0.6 })
  const towers = [
    [x, z, 15, 36],
    [x - 75, z - 60, 14, 42],
    [x - 65, z + 65, 13, 38],
  ]
  for (const [tx, tz, r, h] of towers) {
    const ty = terrainHeight(tx, tz)
    const tMesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.08, h, 14), stone)
    tMesh.position.set(tx, ty + h * 0.42, tz)
    g.add(tMesh)
    const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 1.05, 11, 14), roof)
    cap.position.set(tx, ty + h * 0.92 + 5, tz)
    g.add(cap)
  }
  // Connecting curtain walls
  for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
    const [ax, az] = towers[a], [bx, bz] = towers[b]
    const len = Math.hypot(bx - ax, bz - az)
    const wall = new THREE.Mesh(new THREE.BoxGeometry(len, 22, 6.5), stone)
    const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5
    wall.position.set(mx, terrainHeight(mx, mz) + 8, mz)
    wall.rotation.y = -Math.atan2(bz - az, bx - ax)
    g.add(wall)
  }
  scene.add(g)
}

function buildCamlicaTower(scene, x, z) {
  const g = new THREE.Group()
  g.position.set(x, terrainHeight(x, z) - 4, z)
  const white = makeMat({ color: 0xf0f2f5, roughness: 0.35, metalness: 0.25 })
  const glass = makeMat({ color: 0x3b607a, roughness: 0.15, metalness: 0.8 })
  const beacon = new THREE.MeshBasicMaterial({ color: 0xff3b30 })

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 12.5, 120, 14), white)
  stem.position.y = 60
  g.add(stem)
  const pod = new THREE.Mesh(new THREE.CylinderGeometry(16, 11, 36, 16), glass)
  pod.position.y = 108
  g.add(pod)
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 5.5, 76, 10), white)
  mast.position.y = 160
  g.add(mast)
  const tip = new THREE.Mesh(new THREE.SphereGeometry(2.6, 8, 8), beacon)
  tip.position.y = 199
  g.add(tip)
  scene.add(g)
}

// Instanced Istanbul neighborhoods (terracotta roofs + modern Levent glass skyscrapers + cypress trees).
function buildCityInstances(scene) {
  const rng = mulberry32(1453)
  const tradTex = makeFacadeTextures(false)
  const modTex = makeFacadeTextures(true)

  const tradMat = makeMat({
    map: tradTex.alb,
    emissive: 0xffc168,
    emissiveMap: tradTex.emi,
    emissiveIntensity: 0.2,
    roughness: 0.78,
    metalness: 0.06,
  })
  const roofMat = makeMat({ color: 0xb6543a, roughness: 0.82, metalness: 0.04 })
  const modMat = makeMat({
    map: modTex.alb,
    emissive: 0xffe2a8,
    emissiveMap: modTex.emi,
    emissiveIntensity: 0.3,
    roughness: 0.22,
    metalness: 0.72,
  })
  const treeMat = makeMat({ color: 0x264b2a, roughness: 0.88, metalness: 0.02 })

  const MAX_TRAD = 3400, MAX_MOD = 240, MAX_TREE = 3000
  const tradMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), tradMat, MAX_TRAD)
  const roofMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(0.76, 0.35, 4), roofMat, MAX_TRAD)
  const modMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), modMat, MAX_MOD)
  const treeMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 3.2, 6), treeMat, MAX_TREE)

  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const vPos = new THREE.Vector3(), vScale = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0)
  const cTmp = new THREE.Color()

  const nearLandmark = (x, z) => {
    for (const lm of LANDMARKS) if (Math.hypot(x - lm.x, z - lm.z) < 125) return true
    if (Math.abs(z - BRIDGE1.z) < 75 || Math.abs(z - BRIDGE2.z) < 75) return true
    return false
  }

  let nTrad = 0, nMod = 0, nTree = 0

  // 1. Levent / Maslak (European) & Ataşehir (Asian) skyscraper clusters
  const clusters = [
    { cx: -1950, cz: -750, rx: 680, rz: 950, count: 155, maxH: 185 },
    { cx: 2850, cz: 2650, rx: 720, rz: 720, count: 85, maxH: 145 },
  ]
  for (const cl of clusters) {
    for (let i = 0; i < cl.count && nMod < MAX_MOD; i++) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng())
      const x = cl.cx + Math.cos(a) * cl.rx * r
      const z = cl.cz + Math.sin(a) * cl.rz * r
      if (landSignedDist(x, z) < 120 || nearLandmark(x, z)) continue
      const y = terrainHeight(x, z)
      const w = 22 + rng() * 24, d = 22 + rng() * 24
      const h = (48 + Math.pow(1 - r, 1.3) * (cl.maxH - 48)) * (0.7 + 0.55 * rng())
      q.setFromAxisAngle(yAxis, rng() * Math.PI)
      m4.compose(vPos.set(x, y + h * 0.5 - 4, z), q, vScale.set(w, h, d))
      modMesh.setMatrixAt(nMod, m4)
      cTmp.setHSL(0.56 + rng() * 0.05, 0.16, 0.52 + rng() * 0.25)
      modMesh.setColorAt(nMod, cTmp)
      nMod++
    }
  }

  // 2. Waterfront Yalıs + dense organic Istanbul hillside terracotta neighborhoods
  let tries = 0
  while (nTrad < MAX_TRAD && tries < 28000) {
    tries++
    const z = -5400 + rng() * 9400
    const cx = straitCenter(z)
    const hw = straitHalfWidth(z)
    const side = rng() > 0.5 ? 1 : -1
    const distFromBank = Math.pow(rng(), 1.95) * 3200
    const x = cx + side * (hw + 68 + distFromBank)
    if (Math.abs(x) > 6200) continue
    const d = landSignedDist(x, z)
    // Strictly on dry terrain beyond the 72m mesh coastline transition so ZERO buildings ever touch water!
    if (d < 56 || nearLandmark(x, z)) continue
    const y = terrainHeight(x, z)
    if (y < 5.5 || y > 165 || (z < -3400 && rng() > 0.35)) continue
    if (Math.hypot(x - 2450, z - 1450) < 580) continue // Keep Çamlıca park green

    const isYali = d < 110
    const w = isYali ? 22 + rng() * 16 : 16 + rng() * 24
    const dp = isYali ? 16 + rng() * 12 : 16 + rng() * 24
    const visH = isYali ? 11 + rng() * 9 : 14 + rng() * 28 + (z > 1000 && d < 950 ? rng() * 16 : 0)
    const embed = 12 // Deep foundation embedded cleanly into hillside slope
    const totalH = visH + embed
    const yaw = rng() * Math.PI
    q.setFromAxisAngle(yAxis, yaw)
    m4.compose(vPos.set(x, y + visH - totalH * 0.5, z), q, vScale.set(w, totalH, dp))
    tradMesh.setMatrixAt(nTrad, m4)
    cTmp.setHSL(0.075 + rng() * 0.06, 0.20 + rng() * 0.16, isYali ? 0.86 : 0.62 + rng() * 0.24)
    tradMesh.setColorAt(nTrad, cTmp)

    // Shallow realistic Mediterranean hipped terracotta roof
    const roofH = Math.max(w, dp) * (0.28 + rng() * 0.18)
    q.setFromAxisAngle(yAxis, yaw + Math.PI * 0.25)
    m4.compose(vPos.set(x, y + visH + roofH * 0.17, z), q, vScale.set(w * 1.05, roofH, dp * 1.05))
    roofMesh.setMatrixAt(nTrad, m4)
    cTmp.setHSL(0.032 + rng() * 0.03, 0.46, 0.36 + rng() * 0.16)
    roofMesh.setColorAt(nTrad, cTmp)
    nTrad++
  }

  // 3. Mediterranean Cypress & Pine Trees carpeting parks, Çamlıca, Emirgan, Beykoz & ridges
  tries = 0
  while (nTree < MAX_TREE && tries < 16000) {
    tries++
    const x = -5600 + rng() * 11200
    const z = -6600 + rng() * 10400
    const d = landSignedDist(x, z)
    if (d < 20 || nearLandmark(x, z)) continue
    const y = terrainHeight(x, z)
    const forestBias =
      fbm2(x * 0.0011 + 2.5, z * 0.0011 - 4.1, 2) +
      (z < -2000 ? 0.35 : 0) +
      (y > 90 ? 0.32 : 0) +
      (Math.hypot(x - 2450, z - 1450) < 900 ? 0.45 : 0)
    if (rng() > forestBias * 0.72) continue
    const r = 6 + rng() * 8
    const h = 16 + rng() * 20
    q.setFromAxisAngle(yAxis, rng() * Math.PI * 2)
    m4.compose(vPos.set(x, y + h * 0.42 - 2, z), q, vScale.set(r, h * 0.35, r))
    treeMesh.setMatrixAt(nTree, m4)
    cTmp.setHSL(0.31 + rng() * 0.08, 0.34 + rng() * 0.18, 0.18 + rng() * 0.14)
    treeMesh.setColorAt(nTree, cTmp)
    nTree++
  }

  tradMesh.count = roofMesh.count = nTrad
  modMesh.count = nMod
  treeMesh.count = nTree
  for (const m of [tradMesh, roofMesh, modMesh, treeMesh]) {
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
    scene.add(m)
  }

  return {
    updateNight(night) {
      const k = THREE.MathUtils.smoothstep(night, 0.05, 0.75)
      tradMat.emissiveIntensity = THREE.MathUtils.lerp(0.18, 1.85, k)
      modMat.emissiveIntensity = THREE.MathUtils.lerp(0.28, 2.25, k)
    },
  }
}

// Animated Şehir Hatları Vapurları (Istanbul ferries) + cargo ships + circling seagulls!
function buildLivingBosphorus(scene) {
  const hullWhite = makeMat({ color: 0xf4f4f0, roughness: 0.45 })
  const funnelYellow = makeMat({ color: 0xe6a825, roughness: 0.4 })
  const cargoHull = makeMat({ color: 0x7b2c25, roughness: 0.62 })
  const cabinGlow = new THREE.MeshBasicMaterial({ color: 0xffd27a })
  const wakeMat = new THREE.MeshBasicMaterial({
    color: 0xdff2ff,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  })

  const vessels = []
  const mkFerry = (laneOffset, zStart, speed, isCargo) => {
    const g = new THREE.Group()
    if (isCargo) {
      const hull = new THREE.Mesh(new THREE.BoxGeometry(20, 9, 105), cargoHull)
      hull.position.y = 4
      g.add(hull)
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(16, 16, 18), hullWhite)
      bridge.position.set(0, 14, -34)
      g.add(bridge)
      const cont = new THREE.Mesh(new THREE.BoxGeometry(16, 8, 62), makeMat({ color: 0x2a5a78, roughness: 0.6 }))
      cont.position.set(0, 11, 10)
      g.add(cont)
    } else {
      // Classic double-deck white Şehir Hatları Istanbul ferry with yellow funnel!
      const hull = new THREE.Mesh(new THREE.BoxGeometry(11, 4.5, 42), hullWhite)
      hull.position.y = 2
      g.add(hull)
      const deck = new THREE.Mesh(new THREE.BoxGeometry(9.2, 4.2, 28), hullWhite)
      deck.position.y = 6
      g.add(deck)
      const win = new THREE.Mesh(new THREE.BoxGeometry(9.5, 1.8, 24), cabinGlow)
      win.position.y = 6.2
      g.add(win)
      const funnel = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.8, 6.5, 8), funnelYellow)
      funnel.position.set(0, 10.5, -2)
      g.add(funnel)
    }
    const wake = new THREE.Mesh(new THREE.ConeGeometry(isCargo ? 24 : 13, isCargo ? 115 : 68, 3), wakeMat)
    wake.rotation.x = Math.PI / 2
    wake.scale.y = 0.02
    wake.position.set(0, 0.35, isCargo ? -105 : -52)
    g.add(wake)
    scene.add(g)
    vessels.push({ g, laneOffset, z: zStart, speed, isCargo })
  }

  for (let i = 0; i < 12; i++) {
    const dir = i % 2 === 0 ? 1 : -1
    mkFerry(dir * (95 + (i % 3) * 85), -4800 + i * 820, dir * (16 + (i % 4) * 4), i % 4 === 0)
  }

  // Flocks of white Bosphorus seagulls circling Kız Kulesi, Ortaköy & Galata
  const gullCount = 54
  const gullGeo = new THREE.BufferGeometry()
  gullGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([
      0, 0, 1.1,  -2.4, 0.4, -0.4,  0, 0, -0.7,
      0, 0, 1.1,   0, 0, -0.7,      2.4, 0.4, -0.4,
    ], 3),
  )
  gullGeo.computeVertexNormals()
  const gullMat = new THREE.MeshBasicMaterial({ color: 0xf7f8fa, side: THREE.DoubleSide })
  const gulls = new THREE.InstancedMesh(gullGeo, gullMat, gullCount)
  const anchors = [
    { x: KIZ_KULESI.x, z: KIZ_KULESI.z, y: 55 },
    { x: BRIDGE1.mid, z: BRIDGE1.z + 250, y: 85 },
    { x: -1080, z: 2180, y: 120 },
  ]
  const gullData = Array.from({ length: gullCount }, (_, i) => ({
    a: anchors[i % anchors.length],
    r: 55 + (i * 19) % 190,
    spd: 0.25 + (i % 7) * 0.045,
    ph: i * 1.7,
    h: ((i * 13) % 45) - 18,
  }))
  scene.add(gulls)

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion()
  const vp = new THREE.Vector3(), vs = new THREE.Vector3(1, 1, 1), yA = new THREE.Vector3(0, 1, 0)

  return {
    update(dt, t) {
      for (const v of vessels) {
        v.z += v.speed * dt
        if (v.z > 4800) v.z = -5600
        if (v.z < -5600) v.z = 4800
        const hw = straitHalfWidth(v.z)
        const off = THREE.MathUtils.clamp(v.laneOffset, -hw * 0.52, hw * 0.52)
        const x = straitCenter(v.z) + off
        const nx = straitCenter(v.z + Math.sign(v.speed) * 40) + off
        v.g.position.set(x, 0.2, v.z)
        v.g.rotation.y = Math.atan2(nx - x, Math.sign(v.speed) * 40)
      }
      for (let i = 0; i < gullCount; i++) {
        const gd = gullData[i]
        const ang = t * gd.spd + gd.ph
        const gx = gd.a.x + Math.cos(ang) * gd.r
        const gz = gd.a.z + Math.sin(ang) * gd.r
        const gy = gd.a.y + gd.h + Math.sin(t * 2.2 + gd.ph) * 4.5
        q.setFromAxisAngle(yA, -ang)
        const flap = 0.75 + 0.35 * Math.sin(t * 9.5 + gd.ph)
        m4.compose(vp.set(gx, gy, gz), q, vs.set(1, flap, 1))
        gulls.setMatrixAt(i, m4)
      }
      gulls.instanceMatrix.needsUpdate = true
    },
  }
}

export function createIstanbul(scene) {
  buildTerrain(scene)
  const br1 = buildBridge(scene, BRIDGE1, 0xff4242, 0xffb838)
  const br2 = buildBridge(scene, BRIDGE2, 0x35c8ff, 0xffb84d)

  // Iconic Istanbul architectural silhouettes
  buildMosque(scene, -1240, 3260, 1.35, 6, 0xe8cfa8, 0x5c6875) // Ayasofya & Sultanahmet
  buildMosque(scene, -1580, 3440, 1.05, 4, 0xdfbfa0, 0x626c78) // Blue Mosque neighbor
  buildMosque(scene, BRIDGE1.xEu - 28, BRIDGE1.z + 215, 0.62, 2, 0xf2ebe0, 0x66707a) // Ortaköy Camii
  buildMosque(scene, 780, 2720, 0.75, 2, 0xe8dfd0, 0x5f6b75) // Üsküdar Mihrimah Sultan
  buildGalataTower(scene, -1080, 2180)
  buildKizKulesi(scene)
  buildRumeliHisari(scene, BRIDGE2.xEu - 95, BRIDGE2.z + 460)
  buildCamlicaTower(scene, 2450, 1450)

  const cityInst = buildCityInstances(scene)
  const living = buildLivingBosphorus(scene)

  return {
    update(dt, t, night) {
      br1.update(t, night)
      br2.update(t, night)
      cityInst.updateNight(night)
      living.update(dt, t)
    },
  }
}

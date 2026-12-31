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
import { clonePart } from './assets.js'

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

// High-res photorealistic architectural facade (albedo + bump/normal + warm glowing night windows)
function makeFacadeTextures(modern = false) {
  const w = 256, h = 256
  const cAlb = document.createElement('canvas'); cAlb.width = w; cAlb.height = h
  const cEmi = document.createElement('canvas'); cEmi.width = w; cEmi.height = h
  const gA = cAlb.getContext('2d'), gE = cEmi.getContext('2d')
  const rng = mulberry32(modern ? 9912 : 4417)

  gA.fillStyle = modern ? '#3d5163' : '#cfc5b7'
  gA.fillRect(0, 0, w, h)
  gE.fillStyle = '#000000'
  gE.fillRect(0, 0, w, h)

  // Subtle architectural floor slab cornices
  const cols = modern ? 10 : 8, rows = modern ? 16 : 10
  const cw = w / cols, rh = h / rows
  for (let r = 0; r < rows; r++) {
    gA.fillStyle = modern ? '#2b3946' : '#afa496'
    gA.fillRect(0, r * rh, w, Math.max(2, rh * 0.12))
    for (let c = 0; c < cols; c++) {
      const px = c * cw + cw * 0.16, py = r * rh + rh * 0.22
      const pw = cw * 0.68, ph = rh * 0.56
      gA.fillStyle = modern ? '#172838' : '#2a333e'
      gA.fillRect(px, py, pw, ph)
      // Subtle balcony sill shadow
      gA.fillStyle = 'rgba(0,0,0,0.22)'
      gA.fillRect(px, py, pw, 2)
      if (rng() > (modern ? 0.36 : 0.45)) {
        const warm = rng()
        gE.fillStyle = modern
          ? (warm > 0.35 ? '#ffd68f' : '#9ed8ff')
          : (warm > 0.22 ? '#ffb854' : '#ffe4ad')
        gE.fillRect(px + 1, py + 1, pw - 2, ph - 2)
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
  float n1 = vnoise(vW.xz * 0.0075);
  float n2 = vnoise(vW.xz * 0.042);
  float n3 = vnoise(vW.xz * 0.16);
  float slope = 1.0 - clamp(N.y, 0.0, 1.0);

  // Photorealistic aerial satellite texture: emerald Bosphorus woods, asphalt avenues, stone terraces, coastal promenade!
  vec2 roadUV = abs(fract(vW.xz * 0.011 + vec2(n1 * 0.18, -n1 * 0.14)) - 0.5);
  float roadMask = smoothstep(0.065, 0.018, min(roadUV.x, roadUV.y)) * smoothstep(0.2, 0.65, vUrban);

  vec3 grass = mix(vec3(0.032, 0.125, 0.034), vec3(0.095, 0.195, 0.048), n1);
  vec3 rock = mix(vec3(0.22, 0.19, 0.15), vec3(0.32, 0.28, 0.22), n2);
  vec3 urban = mix(vec3(0.16, 0.15, 0.14), vec3(0.25, 0.22, 0.19), n2);
  vec3 asphalt = vec3(0.075, 0.078, 0.085);
  vec3 seawall = vec3(0.30, 0.28, 0.25);

  vec3 alb = mix(grass, urban, smoothstep(0.18, 0.72, vUrban));
  alb = mix(alb, asphalt, roadMask * 0.85);
  alb = mix(alb, rock, smoothstep(0.22, 0.48, slope));
  alb = mix(alb, seawall, smoothstep(0.45, 0.92, vCoast) * (1.0 - smoothstep(2.0, 9.0, vW.y)));
  alb *= 0.86 + 0.28 * n3;

  // Perturb normal slightly for realistic ground surface micro-relief
  vec3 microN = normalize(N + vec3((n2 - 0.5) * 0.22, 0.0, (n3 - 0.5) * 0.22));
  float sh = cloudShadow(vW) * dragonShadow(vW);
  vec3 col = shadeLit(alb, microN, vW, mix(0.06, 0.22, roadMask), mix(0.90, 0.58, roadMask), sh);

  // Sparkling Istanbul coastal corniche pearls & boulevard streetlamps at twilight & night!
  float glow = smoothstep(0.06, 0.82, uNight + (1.0 - clamp(uSunTrue.y * 5.0, 0.0, 1.0)) * 0.38);
  if (glow > 0.01) {
    float coastPearls = smoothstep(0.42, 0.95, vCoast) * (0.45 + 0.55 * sin(vW.z * 0.16 + vW.x * 0.12));
    float sparkle = smoothstep(0.60, 0.92, vnoise(vW.xz * 0.095));
    float cityGlow = vUrban * (roadMask * 0.85 + sparkle * 0.42) * smoothstep(2.0, 18.0, vW.y);
    col += vec3(1.25, 0.66, 0.20) * (coastPearls * 0.72 + cityGlow * 0.92) * glow;
  }

  gl_FragColor = vec4(haze(col, vW), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

function buildTerrain(scene) {
  const seg = 230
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
    const urbanBias = THREE.MathUtils.clamp(
      (0.35 + 0.65 * (1 - THREE.MathUtils.smoothstep(-z, 1200, 5800))) *
        (1 - THREE.MathUtils.smoothstep(h, 120, 230)) *
        (1 - THREE.MathUtils.smoothstep(Math.abs(x - straitCenter(z)), 1900, 4800) * 0.55),
      0,
      1,
    )
    urban[i] = d > 6 ? urbanBias : 0
  }
  geo.setAttribute('aUrban', new THREE.BufferAttribute(urban, 1))
  geo.setAttribute('aCoast', new THREE.BufferAttribute(coast, 1))
  geo.computeVertexNormals()

  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({ uniforms: U, vertexShader: TERRAIN_VERT, fragmentShader: TERRAIN_FRAG }),
  )
  mesh.renderOrder = 2
  scene.add(mesh)
  return mesh
}

function makeMat(opts) {
  const m = new THREE.MeshStandardMaterial(opts)
  m.envMapIntensity = 1.4
  return patchStandard(m)
}

function buildBridge(scene, landmarksPack, cfg, ledHexA, ledHexB) {
  const g = new THREE.Group()
  const { z, xEu, xAs, deckY, towerH } = cfg
  const span = xAs - xEu
  const mid = (xEu + xAs) * 0.5
  const totalLen = span + 680

  const steelMat = makeMat({ color: 0xd9dde2, roughness: 0.34, metalness: 0.68 })
  const deckMat = makeMat({ color: 0x2a2e34, roughness: 0.72, metalness: 0.25 })
  const ledMat = new THREE.MeshBasicMaterial({ color: ledHexA })
  const ledMatB = new THREE.MeshBasicMaterial({ color: ledHexB })

  // Wide bridge roadway deck (tanks & infantry literally fight on top of this!)
  const deck = new THREE.Mesh(new THREE.BoxGeometry(totalLen, 4.6, 36), deckMat)
  deck.position.set(mid, deckY, z)
  g.add(deck)

  for (const s of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(totalLen, 1.5, 1.3), ledMat)
    rail.position.set(mid, deckY + 2.5, z + s * 17.5)
    g.add(rail)
  }

  // Mount real sculpted Blender BridgeTower models on European & Asian banks!
  const towerXs = [xEu + 30, xAs - 30]
  for (const tx of towerXs) {
    const tw = clonePart(landmarksPack, 'BridgeTower', { shadow: true, envIntensity: 1.5 })
    tw.position.set(tx, -2, z)
    tw.scale.set(1, towerH / 178, 1)
    g.add(tw)
  }

  // Parabolic main cables + vertical illuminated suspender hangers
  const cablePts = (sideZ) => {
    const pts = []
    const steps = 32
    const x0 = towerXs[0] - 310, x1 = towerXs[0], x2 = towerXs[1], x3 = towerXs[1] + 310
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
    const sz = z + s * 17.6
    const curve = new THREE.CatmullRomCurve3(cablePts(sz))
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 56, 1.45, 6, false), steelMat))
    const nH = 40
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
  scene.add(g)

  return {
    update(t, night) {
      const k = 0.5 + 0.5 * Math.sin(t * 0.45)
      const cA = new THREE.Color(ledHexA).lerp(new THREE.Color(ledHexB), k)
      const dim = THREE.MathUtils.lerp(0.38, 2.4, THREE.MathUtils.smoothstep(night, 0.05, 0.72))
      ledMat.color.copy(cA).multiplyScalar(dim)
      ledMatB.color.setHex(ledHexB).multiplyScalar(dim)
    },
  }
}

// Extract primary geometry from a Blender city archetype for high-speed hardware instancing!
function extractFirstGeometry(pack, name) {
  const src = pack.map.get(name)
  let found = null
  src?.traverse((c) => {
    if (!found && c.isMesh && c.geometry) found = c.geometry.clone()
  })
  return found || new THREE.BoxGeometry(1, 1, 1)
}

function buildCityInstances(scene, landmarksPack) {
  const rng = mulberry32(1453)
  const tradTex = makeFacadeTextures(false)
  const modTex = makeFacadeTextures(true)

  const blockGeo = extractFirstGeometry(landmarksPack, 'IstanbulBlock')
  const towerGeo = extractFirstGeometry(landmarksPack, 'GlassTower')

  const tradMat = makeMat({
    map: tradTex.alb,
    emissive: 0xffbf66,
    emissiveMap: tradTex.emi,
    emissiveIntensity: 0.25,
    roughness: 0.74,
    metalness: 0.08,
  })
  const modMat = makeMat({
    map: modTex.alb,
    emissive: 0xffe4aa,
    emissiveMap: modTex.emi,
    emissiveIntensity: 0.4,
    roughness: 0.16,
    metalness: 0.80,
  })
  // Lush layered Mediterranean cypress & pine tree canopies
  const treeMat = makeMat({ color: 0x1e4422, roughness: 0.88, metalness: 0.02 })

  const MAX_TRAD = 3800, MAX_MOD = 280, MAX_TREE = 3200
  const tradMesh = new THREE.InstancedMesh(blockGeo, tradMat, MAX_TRAD)
  const modMesh = new THREE.InstancedMesh(towerGeo, modMat, MAX_MOD)
  const treeMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 3.0, 7), treeMat, MAX_TREE)

  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const vPos = new THREE.Vector3(), vScale = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0)
  const cTmp = new THREE.Color()

  const nearLandmark = (x, z) => {
    for (const lm of LANDMARKS) if (Math.hypot(x - lm.x, z - lm.z) < 135) return true
    if (Math.abs(z - BRIDGE1.z) < 85 || Math.abs(z - BRIDGE2.z) < 85) return true
    return false
  }

  let nTrad = 0, nMod = 0, nTree = 0

  // 1. Levent / Maslak & Ataşehir reflective glass skyscrapers
  const clusters = [
    { cx: -1950, cz: -750, rx: 720, rz: 1000, count: 185, maxH: 210 },
    { cx: 2850, cz: 2650, rx: 760, rz: 760, count: 95, maxH: 165 },
  ]
  for (const cl of clusters) {
    for (let i = 0; i < cl.count && nMod < MAX_MOD; i++) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng())
      const x = cl.cx + Math.cos(a) * cl.rx * r
      const z = cl.cz + Math.sin(a) * cl.rz * r
      if (landSignedDist(x, z) < 120 || nearLandmark(x, z)) continue
      const y = terrainHeight(x, z)
      const w = 24 + rng() * 26, d = 24 + rng() * 26
      const h = (55 + Math.pow(1 - r, 1.25) * (cl.maxH - 55)) * (0.72 + 0.52 * rng())
      q.setFromAxisAngle(yAxis, rng() * Math.PI)
      m4.compose(vPos.set(x, y - 8, z), q, vScale.set(w, h + 8, d))
      modMesh.setMatrixAt(nMod, m4)
      cTmp.setHSL(0.56 + rng() * 0.05, 0.16, 0.52 + rng() * 0.28)
      modMesh.setColorAt(nMod, cTmp)
      nMod++
    }
  }

  // 2. Dense realistic architectural Istanbul hillside blocks (NO red cartoon cones!)
  let tries = 0
  while (nTrad < MAX_TRAD && tries < 32000) {
    tries++
    const z = -5400 + rng() * 9400
    const cx = straitCenter(z)
    const hw = straitHalfWidth(z)
    const side = rng() > 0.5 ? 1 : -1
    const distFromBank = Math.pow(rng(), 1.95) * 3300
    const x = cx + side * (hw + 68 + distFromBank)
    if (Math.abs(x) > 6200) continue
    const d = landSignedDist(x, z)
    if (d < 56 || nearLandmark(x, z)) continue
    const y = terrainHeight(x, z)
    if (y < 5.2 || y > 168 || (z < -3400 && rng() > 0.35)) continue
    if (Math.hypot(x - 2450, z - 1450) < 580) continue

    const isYali = d < 115
    const w = isYali ? 20 + rng() * 18 : 16 + rng() * 28
    const dp = isYali ? 15 + rng() * 12 : 16 + rng() * 26
    const visH = isYali ? 12 + rng() * 10 : 16 + rng() * 36 + (z > 900 && d < 1000 ? rng() * 18 : 0)
    const embed = 14
    const yaw = rng() * Math.PI
    q.setFromAxisAngle(yAxis, yaw)
    m4.compose(vPos.set(x, y - embed, z), q, vScale.set(w, visH + embed, dp))
    tradMesh.setMatrixAt(nTrad, m4)
    // Photorealistic Mediterranean limestone / warm stone / muted terracotta / modern concrete Istanbul palette
    const pal = rng()
    if (pal < 0.55) cTmp.setHSL(0.08 + rng() * 0.04, 0.14 + rng() * 0.12, 0.62 + rng() * 0.24)
    else if (pal < 0.82) cTmp.setHSL(0.04 + rng() * 0.03, 0.28 + rng() * 0.14, 0.52 + rng() * 0.18)
    else cTmp.setHSL(0.58 + rng() * 0.04, 0.06, 0.58 + rng() * 0.20)
    tradMesh.setColorAt(nTrad, cTmp)
    nTrad++
  }

  // 3. Mediterranean Cypress & Pine Groves
  tries = 0
  while (nTree < MAX_TREE && tries < 18000) {
    tries++
    const x = -5600 + rng() * 11200
    const z = -6600 + rng() * 10400
    const d = landSignedDist(x, z)
    if (d < 20 || nearLandmark(x, z)) continue
    const y = terrainHeight(x, z)
    const forestBias =
      fbm2(x * 0.0011 + 2.5, z * 0.0011 - 4.1, 2) +
      (z < -2000 ? 0.35 : 0) +
      (y > 88 ? 0.34 : 0) +
      (Math.hypot(x - 2450, z - 1450) < 920 ? 0.48 : 0)
    if (rng() > forestBias * 0.72) continue
    const r = 6 + rng() * 8
    const h = 16 + rng() * 22
    q.setFromAxisAngle(yAxis, rng() * Math.PI * 2)
    m4.compose(vPos.set(x, y + h * 0.42 - 2, z), q, vScale.set(r, h * 0.35, r))
    treeMesh.setMatrixAt(nTree, m4)
    cTmp.setHSL(0.32 + rng() * 0.07, 0.34 + rng() * 0.16, 0.16 + rng() * 0.13)
    treeMesh.setColorAt(nTree, cTmp)
    nTree++
  }

  tradMesh.count = nTrad
  modMesh.count = nMod
  treeMesh.count = nTree
  for (const m of [tradMesh, modMesh, treeMesh]) {
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
    scene.add(m)
  }

  return {
    updateNight(night) {
      const k = THREE.MathUtils.smoothstep(night, 0.05, 0.75)
      tradMat.emissiveIntensity = THREE.MathUtils.lerp(0.22, 2.2, k)
      modMat.emissiveIntensity = THREE.MathUtils.lerp(0.34, 2.6, k)
    },
  }
}

function buildLivingBosphorus(scene, landmarksPack) {
  const wakeMat = new THREE.MeshBasicMaterial({
    color: 0xdff2ff,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  })

  const vessels = []
  for (let i = 0; i < 10; i++) {
    const dir = i % 2 === 0 ? 1 : -1
    const g = new THREE.Group()
    const ferry = clonePart(landmarksPack, 'IstanbulFerry', { shadow: true, envIntensity: 1.4 })
    ferry.rotation.y = Math.PI // Blender +Y -> Three -Z, align hull with travel direction
    g.add(ferry)
    const wake = new THREE.Mesh(new THREE.ConeGeometry(13, 68, 3), wakeMat)
    wake.rotation.x = Math.PI / 2
    wake.scale.y = 0.02
    wake.position.set(0, 0.35, -52)
    g.add(wake)
    scene.add(g)
    vessels.push({ g, laneOffset: dir * (105 + (i % 3) * 85), z: -4600 + i * 920, speed: dir * (16 + (i % 4) * 3.5) })
  }

  return {
    update(dt) {
      for (const v of vessels) {
        v.z += v.speed * dt
        if (v.z > 4800) v.z = -5600
        if (v.z < -5600) v.z = 4800
        const hw = straitHalfWidth(v.z)
        const off = THREE.MathUtils.clamp(v.laneOffset, -hw * 0.52, hw * 0.52)
        const x = straitCenter(v.z) + off
        const nx = straitCenter(v.z + Math.sign(v.speed) * 40) + off
        v.g.position.set(x, 0.1, v.z)
        v.g.rotation.y = Math.atan2(nx - x, Math.sign(v.speed) * 40)
      }
    },
  }
}

export function createIstanbul(scene, landmarksPack) {
  buildTerrain(scene)
  const br1 = buildBridge(scene, landmarksPack, BRIDGE1, 0xff4242, 0xffb838)
  const br2 = buildBridge(scene, landmarksPack, BRIDGE2, 0x35c8ff, 0xffb84d)

  // Place sculpted Blender Istanbul monuments at their true geographic locations!
  const place = (name, x, z, scale = 1, yOffset = -2) => {
    const m = clonePart(landmarksPack, name, { shadow: true, envIntensity: 1.5 })
    m.position.set(x, terrainHeight(x, z) + yOffset, z)
    m.scale.setScalar(scale)
    scene.add(m)
    return m
  }

  place('HagiaSophia', -1240, 3260, 1.35, -3)
  place('HagiaSophia', -1610, 3480, 1.05, -3)
  place('OrtakoyMosque', BRIDGE1.xEu - 28, BRIDGE1.z + 215, 1.05, -2)
  place('OrtakoyMosque', 790, 2720, 1.15, -2) // Üsküdar Mihrimah Sultan
  place('GalataTower', -1080, 2180, 1.15, -4)
  const kiz = clonePart(landmarksPack, 'KizKulesi', { shadow: true, envIntensity: 1.5 })
  kiz.position.set(KIZ_KULESI.x, 0.8, KIZ_KULESI.z)
  scene.add(kiz)
  place('RumeliHisari', BRIDGE2.xEu - 95, BRIDGE2.z + 460, 1.05, -4)
  place('CamlicaTower', 2450, 1450, 1.12, -5)

  const cityInst = buildCityInstances(scene, landmarksPack)
  const living = buildLivingBosphorus(scene, landmarksPack)

  return {
    update(dt, t, night) {
      br1.update(t, night)
      br2.update(t, night)
      cityInst.updateNight(night)
      living.update(dt)
    },
  }
}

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

// High-res UV-aligned facade atlas:
// Top strip (y: 0..34 => UV v: 0.87..1.0) = crisp roof surface (zero windows on roofs!)
// Main area (y: 36..256 => UV v: 0.0..0.86) = realistic Istanbul facades, cornices, recessed windows & warm night glow!
function makeFacadeAtlas(kind) {
  const w = 256, h = 256
  const cAlb = document.createElement('canvas'); cAlb.width = w; cAlb.height = h
  const cEmi = document.createElement('canvas'); cEmi.width = w; cEmi.height = h
  const gA = cAlb.getContext('2d'), gE = cEmi.getContext('2d')
  const rng = mulberry32(kind === 'glass' ? 9912 : kind === 'mansion' ? 1453 : 4417)

  const wallBg = kind === 'glass' ? '#30485e' : kind === 'mansion' ? '#dfd2be' : '#d2c8ba'
  const roofBg = kind === 'glass' ? '#25313c' : kind === 'mansion' ? '#9e442c' : '#7b7872'
  gA.fillStyle = wallBg
  gA.fillRect(0, 0, w, h)
  gE.fillStyle = '#000000'
  gE.fillRect(0, 0, w, h)

  // Dedicated Roof strip at TOP of canvas (UV v > 0.87) with subtle shingle/concrete texture & ZERO glowing windows
  gA.fillStyle = roofBg
  gA.fillRect(0, 0, w, 36)
  for (let i = 0; i < 40; i++) {
    gA.fillStyle = kind === 'mansion' ? 'rgba(60,18,8,0.18)' : 'rgba(255,255,255,0.06)'
    gA.fillRect(0, (i * 36) / 40, w, 1)
  }

  // Crisp architectural floors & windows below y = 38
  const yStart = 38
  const wallH = h - yStart
  const cols = kind === 'glass' ? 10 : kind === 'mansion' ? 6 : 8
  const rows = kind === 'glass' ? 14 : kind === 'mansion' ? 6 : 9
  const cw = w / cols, rh = wallH / rows

  for (let r = 0; r < rows; r++) {
    const ry = yStart + r * rh
    // Floor slab cornice band
    gA.fillStyle = kind === 'glass' ? '#1e2c3a' : '#a89d8e'
    gA.fillRect(0, ry, w, Math.max(2, rh * 0.14))
    for (let c = 0; c < cols; c++) {
      const px = c * cw + cw * 0.16
      const py = ry + rh * 0.22
      const pw = cw * 0.68
      const ph = rh * 0.58
      gA.fillStyle = kind === 'glass' ? '#142636' : '#242e3a'
      gA.fillRect(px, py, pw, ph)
      // Subtle top lintel shadow
      gA.fillStyle = 'rgba(0,0,0,0.32)'
      gA.fillRect(px, py, pw, 2)
      // Warm glowing interior night window
      if (rng() > (kind === 'glass' ? 0.34 : 0.44)) {
        const warm = rng()
        gE.fillStyle =
          kind === 'glass'
            ? (warm > 0.35 ? '#ffd488' : '#96d8ff')
            : (warm > 0.25 ? '#ffb64f' : '#ffe3a6')
        gE.fillRect(px + 1, py + 1, Math.max(1, pw - 2), Math.max(1, ph - 2))
      }
    }
  }
  const alb = new THREE.CanvasTexture(cAlb)
  alb.colorSpace = THREE.SRGBColorSpace
  alb.wrapS = alb.wrapT = THREE.ClampToEdgeWrapping
  const emi = new THREE.CanvasTexture(cEmi)
  emi.colorSpace = THREE.SRGBColorSpace
  emi.wrapS = emi.wrapT = THREE.ClampToEdgeWrapping
  return { alb, emi }
}

// Realistic 6-lane Istanbul highway asphalt texture for 15 Temmuz & FSM Bridge decks!
function makeBridgeRoadTexture() {
  const c = document.createElement('canvas')
  c.width = 512; c.height = 128
  const g = c.getContext('2d')
  g.fillStyle = '#252930'
  g.fillRect(0, 0, 512, 128)
  // Subtle asphalt grain
  for (let i = 0; i < 1200; i++) {
    g.fillStyle = i % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)'
    g.fillRect((i * 73) % 512, (i * 37) % 128, 3, 2)
  }
  // Yellow median barrier lines
  g.fillStyle = '#e6b235'
  g.fillRect(0, 61, 512, 2)
  g.fillRect(0, 65, 512, 2)
  // Outer white shoulder lines
  g.fillStyle = '#d4dae2'
  g.fillRect(0, 9, 512, 2)
  g.fillRect(0, 117, 512, 2)
  // Dashed lane dividers
  for (const ly of [34, 92]) {
    for (let x = 0; x < 512; x += 48) g.fillRect(x, ly, 24, 2)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  tex.repeat.set(22, 1)
  return tex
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

  vec3 microN = normalize(N + vec3((n2 - 0.5) * 0.22, 0.0, (n3 - 0.5) * 0.22));
  float sh = cloudShadow(vW) * dragonShadow(vW);
  vec3 col = shadeLit(alb, microN, vW, mix(0.06, 0.22, roadMask), mix(0.90, 0.58, roadMask), sh);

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

function buildBridge(scene, landmarksPack, cfg, roadTex, ledHexA, ledHexB) {
  const g = new THREE.Group()
  const { z, xEu, xAs, deckY, towerH } = cfg
  const span = xAs - xEu
  const mid = (xEu + xAs) * 0.5

  const steelMat = makeMat({ color: 0xd9dde2, roughness: 0.34, metalness: 0.68 })
  const deckMat = makeMat({ map: roadTex, roughness: 0.72, metalness: 0.12 })
  const concreteMat = makeMat({ color: 0x8d8c88, roughness: 0.85, metalness: 0.05 })
  const ledMat = new THREE.MeshBasicMaterial({ color: ledHexA })

  // Main flat 6-lane suspension deck spanning tower-to-tower (+ short anchors)
  const mainLen = span + 60
  const deck = new THREE.Mesh(new THREE.BoxGeometry(mainLen, 4.6, 38), deckMat)
  deck.position.set(mid, deckY, z)
  g.add(deck)

  // Real sloped concrete approach viaduct ramps connecting deck seamlessly down onto European & Asian roads!
  // Matches combatGroundY() ramp geometry so tanks drive smoothly UP and DOWN the bridge with zero teleporting!
  const rampLen = 300
  for (const side of [-1, 1]) {
    const startX = side < 0 ? xEu - 30 : xAs + 30
    const endX = startX + side * rampLen
    const endY = Math.max(4, terrainHeight(endX, z))
    const dy = deckY - endY
    const hyp = Math.hypot(rampLen, dy)
    const slopeAng = Math.atan2(dy, rampLen) * side
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(hyp, 4.4, 36), deckMat)
    ramp.position.set((startX + endX) * 0.5, (deckY + endY) * 0.5, z)
    ramp.rotation.z = -slopeAng
    g.add(ramp)
    // Concrete viaduct support piers under each approach ramp
    for (let k = 1; k <= 3; k++) {
      const f = k / 4
      const px = THREE.MathUtils.lerp(startX, endX, f)
      const topY = THREE.MathUtils.lerp(deckY, endY, f)
      const botY = terrainHeight(px, z) - 6
      const ph = Math.max(6, topY - botY)
      const pier = new THREE.Mesh(new THREE.BoxGeometry(8, ph, 24), concreteMat)
      pier.position.set(px, botY + ph * 0.5, z)
      g.add(pier)
    }
  }

  for (const s of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(mainLen, 1.5, 1.3), ledMat)
    rail.position.set(mid, deckY + 2.6, z + s * 18.5)
    g.add(rail)
  }

  // Sculpted Blender BridgeTower portals on both shores
  const towerXs = [xEu + 30, xAs - 30]
  for (const tx of towerXs) {
    const tw = clonePart(landmarksPack, 'BridgeTower', { shadow: true, envIntensity: 1.5 })
    tw.position.set(tx, -2, z)
    tw.scale.set(1, towerH / 178, 1)
    g.add(tw)
  }

  const cablePts = (sideZ) => {
    const pts = []
    const steps = 32
    const x0 = towerXs[0] - 280, x1 = towerXs[0], x2 = towerXs[1], x3 = towerXs[1] + 280
    pts.push(new THREE.Vector3(x0, Math.max(20, terrainHeight(x0, z) + 8), sideZ))
    pts.push(new THREE.Vector3((x0 + x1) * 0.5, (deckY + towerH) * 0.48, sideZ))
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const px = THREE.MathUtils.lerp(x1, x2, t)
      const sag = 4 * t * (1 - t)
      const py = towerH - sag * (towerH - deckY - 7)
      pts.push(new THREE.Vector3(px, py, sideZ))
    }
    pts.push(new THREE.Vector3((x2 + x3) * 0.5, (deckY + towerH) * 0.48, sideZ))
    pts.push(new THREE.Vector3(x3, Math.max(20, terrainHeight(x3, z) + 8), sideZ))
    return pts
  }

  const hangerGeo = new THREE.CylinderGeometry(0.45, 0.45, 1, 5)
  const hangerMesh = new THREE.InstancedMesh(hangerGeo, ledMat, 96)
  let hIdx = 0
  const m4 = new THREE.Matrix4()
  for (const s of [-1, 1]) {
    const sz = z + s * 18.6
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
      const dim = THREE.MathUtils.lerp(0.38, 2.5, THREE.MathUtils.smoothstep(night, 0.05, 0.72))
      ledMat.color.copy(cA).multiplyScalar(dim)
    },
  }
}

function getSingleGeo(pack, name) {
  const src = pack.map.get(name)
  let found = null
  src?.traverse((c) => {
    if (!found && c.isMesh && c.geometry) found = c.geometry.clone()
  })
  if (!found) throw new Error(`Missing single-primitive Blender geometry: ${name}`)
  return found
}

// 3 SOLID, UV-MAPPED BLENDER ARCHITECTURAL CITY ARCHETYPES (ZERO MISSING WALLS!)
function buildCityInstances(scene, landmarksPack) {
  const rng = mulberry32(1453)
  const aptTex = makeFacadeAtlas('apt')
  const manTex = makeFacadeAtlas('mansion')
  const glassTex = makeFacadeAtlas('glass')

  const aptGeo = getSingleGeo(landmarksPack, 'IstanbulApartment')
  const manGeo = getSingleGeo(landmarksPack, 'OttomanMansion')
  const skyGeo = getSingleGeo(landmarksPack, 'GlassSkyscraper')

  const aptMat = makeMat({
    map: aptTex.alb,
    emissive: 0xffbf66,
    emissiveMap: aptTex.emi,
    emissiveIntensity: 0.25,
    roughness: 0.74,
    metalness: 0.06,
  })
  const manMat = makeMat({
    map: manTex.alb,
    emissive: 0xffba5c,
    emissiveMap: manTex.emi,
    emissiveIntensity: 0.25,
    roughness: 0.78,
    metalness: 0.04,
  })
  const skyMat = makeMat({
    map: glassTex.alb,
    emissive: 0xffe4aa,
    emissiveMap: glassTex.emi,
    emissiveIntensity: 0.42,
    roughness: 0.16,
    metalness: 0.80,
  })
  const treeMat = makeMat({ color: 0x1d4221, roughness: 0.88, metalness: 0.02 })

  const MAX_APT = 2600, MAX_MAN = 1500, MAX_SKY = 280, MAX_TREE = 3200
  const aptMesh = new THREE.InstancedMesh(aptGeo, aptMat, MAX_APT)
  const manMesh = new THREE.InstancedMesh(manGeo, manMat, MAX_MAN)
  const skyMesh = new THREE.InstancedMesh(skyGeo, skyMat, MAX_SKY)
  const treeMesh = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 3.0, 7), treeMat, MAX_TREE)

  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const vPos = new THREE.Vector3(), vScale = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0)
  const cTmp = new THREE.Color()

  const nearLandmarkOrRoad = (x, z) => {
    for (const lm of LANDMARKS) if (Math.hypot(x - lm.x, z - lm.z) < 135) return true
    // Keep bridge highway viaduct corridors 100% clear so tanks roll smoothly onto bridges!
    if (Math.abs(z - BRIDGE1.z) < 62 && x > BRIDGE1.xEu - 360 && x < BRIDGE1.xAs + 360) return true
    if (Math.abs(z - BRIDGE2.z) < 62 && x > BRIDGE2.xEu - 360 && x < BRIDGE2.xAs + 360) return true
    return false
  }

  let nApt = 0, nMan = 0, nSky = 0, nTree = 0

  // 1. Levent / Maslak & Ataşehir reflective glass skyscraper districts
  const clusters = [
    { cx: -1950, cz: -750, rx: 720, rz: 1000, count: 185, maxH: 220 },
    { cx: 2850, cz: 2650, rx: 760, rz: 760, count: 95, maxH: 175 },
  ]
  for (const cl of clusters) {
    for (let i = 0; i < cl.count && nSky < MAX_SKY; i++) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng())
      const x = cl.cx + Math.cos(a) * cl.rx * r
      const z = cl.cz + Math.sin(a) * cl.rz * r
      if (landSignedDist(x, z) < 120 || nearLandmarkOrRoad(x, z)) continue
      const y = terrainHeight(x, z)
      const w = 26 + rng() * 28, d = 26 + rng() * 28
      const h = (62 + Math.pow(1 - r, 1.25) * (cl.maxH - 62)) * (0.72 + 0.52 * rng())
      q.setFromAxisAngle(yAxis, rng() * Math.PI)
      m4.compose(vPos.set(x, y - 10, z), q, vScale.set(w, h + 10, d))
      skyMesh.setMatrixAt(nSky, m4)
      cTmp.setHSL(0.56 + rng() * 0.05, 0.14, 0.65 + rng() * 0.25)
      skyMesh.setColorAt(nSky, cTmp)
      nSky++
    }
  }

  // 2. Dense solid Istanbul hillside neighborhoods (Ottoman mansions near coast/historic peninsula + concrete apartment blocks inland)
  let tries = 0
  while (nApt + nMan < MAX_APT + MAX_MAN && tries < 36000) {
    tries++
    const z = -5400 + rng() * 9400
    const cx = straitCenter(z)
    const hw = straitHalfWidth(z)
    const side = rng() > 0.5 ? 1 : -1
    const distFromBank = Math.pow(rng(), 1.9) * 3300
    const x = cx + side * (hw + 64 + distFromBank)
    if (Math.abs(x) > 6200) continue
    const d = landSignedDist(x, z)
    if (d < 54 || nearLandmarkOrRoad(x, z)) continue
    const y = terrainHeight(x, z)
    if (y < 5.0 || y > 168 || (z < -3400 && rng() > 0.35)) continue
    if (Math.hypot(x - 2450, z - 1450) < 580) continue

    const historicZone = d < 185 || (x < -400 && z > 2200)
    const useMansion = (historicZone ? rng() < 0.62 : rng() < 0.24) && nMan < MAX_MAN
    const embed = 14
    const yaw = rng() * Math.PI
    q.setFromAxisAngle(yAxis, yaw)

    if (useMansion) {
      const w = 18 + rng() * 18, dp = 16 + rng() * 16
      const visH = 14 + rng() * 16
      m4.compose(vPos.set(x, y - embed, z), q, vScale.set(w, visH + embed, dp))
      manMesh.setMatrixAt(nMan, m4)
      cTmp.setHSL(0.08 + rng() * 0.04, 0.14 + rng() * 0.10, 0.78 + rng() * 0.18)
      manMesh.setColorAt(nMan, cTmp)
      nMan++
    } else if (nApt < MAX_APT) {
      const w = 18 + rng() * 28, dp = 18 + rng() * 26
      const visH = 18 + rng() * 38 + (z > 900 && d < 1100 ? rng() * 18 : 0)
      m4.compose(vPos.set(x, y - embed, z), q, vScale.set(w, visH + embed, dp))
      aptMesh.setMatrixAt(nApt, m4)
      cTmp.setHSL(0.07 + rng() * 0.05, 0.10 + rng() * 0.10, 0.70 + rng() * 0.24)
      aptMesh.setColorAt(nApt, cTmp)
      nApt++
    }
  }

  // 3. Mediterranean Cypress & Pine Groves
  tries = 0
  while (nTree < MAX_TREE && tries < 18000) {
    tries++
    const x = -5600 + rng() * 11200
    const z = -6600 + rng() * 10400
    const d = landSignedDist(x, z)
    if (d < 20 || nearLandmarkOrRoad(x, z)) continue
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

  aptMesh.count = nApt
  manMesh.count = nMan
  skyMesh.count = nSky
  treeMesh.count = nTree
  for (const m of [aptMesh, manMesh, skyMesh, treeMesh]) {
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
    scene.add(m)
  }

  return {
    updateNight(night) {
      const k = THREE.MathUtils.smoothstep(night, 0.05, 0.75)
      aptMat.emissiveIntensity = THREE.MathUtils.lerp(0.22, 2.3, k)
      manMat.emissiveIntensity = THREE.MathUtils.lerp(0.22, 2.1, k)
      skyMat.emissiveIntensity = THREE.MathUtils.lerp(0.35, 2.7, k)
    },
  }
}

// Rich, clearly visible Bosphorus Maritime Fleet: Şehir Hatları Ferries + 160m Container Ships + Stealth Naval Corvettes!
function buildLivingBosphorus(scene, landmarksPack) {
  // Photorealistic soft feathered foamy V-wake (twin bow-wave foam arms + turbulent central prop-wash, zero sharp edges!)
  const wc = document.createElement('canvas')
  wc.width = 128; wc.height = 256
  const wg = wc.getContext('2d')
  const img = wg.createImageData(128, 256)
  const d = img.data
  for (let y = 0; y < 256; y++) {
    const v = y / 255 // 0 = right behind ship stern, 1 = far aft tail
    const fadeLen = Math.sin(Math.min(1, v * 5.5) * Math.PI * 0.5) * Math.pow(1 - v, 1.55)
    const armX = 0.06 + v * 0.34
    const armW = 0.04 + v * 0.085
    for (let x = 0; x < 128; x++) {
      const u = Math.abs(x / 127 - 0.5) * 2.0 // 0 at center -> 1 at outer edge
      const vArm = Math.exp(-Math.pow((u - armX) / armW, 2)) * 0.85
      const propWash = Math.exp(-Math.pow(u / (0.11 + v * 0.14), 2)) * 0.58 * (1 - v * 0.4)
      const ripple = 0.65 + 0.35 * Math.sin(y * 0.55 + x * 0.25) * Math.cos(y * 0.22 - x * 0.4)
      const edgeFade = Math.max(0, 1 - Math.pow(u / 0.92, 4))
      const alpha = Math.min(1, (vArm + propWash) * fadeLen * edgeFade * ripple)
      const i = (y * 128 + x) * 4
      d[i] = 242; d[i + 1] = 248; d[i + 2] = 255
      d[i + 3] = Math.round(alpha * 210)
    }
  }
  wg.putImageData(img, 0, 0)
  const wakeTex = new THREE.CanvasTexture(wc)
  wakeTex.colorSpace = THREE.SRGBColorSpace
  const wakeMat = new THREE.MeshBasicMaterial({
    map: wakeTex,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  })

  const vessels = []
  const addVessel = (modelName, laneOffset, zStart, speed, scale, wakeW, wakeL, sternZ) => {
    const g = new THREE.Group()
    const hull = clonePart(landmarksPack, modelName, { shadow: true, envIntensity: 1.25 })
    hull.rotation.y = Math.PI // Blender +Y bow -> Three +Z forward in local vessel group
    hull.scale.setScalar(scale)
    g.add(hull)

    const wake = new THREE.Mesh(new THREE.PlaneGeometry(wakeW, wakeL), wakeMat)
    wake.rotation.x = -Math.PI / 2
    wake.position.set(0, 0.28, -wakeL * 0.5 - sternZ * scale)
    g.add(wake)

    scene.add(g)
    vessels.push({ g, laneOffset, z: zStart, speed })
  }

  // 14 Classic Şehir Hatları Vapurları crisscrossing the Bosphorus (including right near 15 Temmuz Bridge & Kız Kulesi!)
  for (let i = 0; i < 14; i++) {
    const dir = i % 2 === 0 ? 1 : -1
    const zPos = -3400 + i * 500
    addVessel('IstanbulFerry', dir * (135 + (i % 3) * 75), zPos, dir * (19 + (i % 4) * 3.5), 1.05, 34, 125, 28)
  }

  // 6 Massive 160m Container Cargo Freighters steaming down the central Bosphorus shipping lanes!
  for (let i = 0; i < 6; i++) {
    const dir = i % 2 === 0 ? -1 : 1
    const zPos = -2900 + i * 1150
    addVessel('ContainerShip', dir * 65, zPos, dir * 13.5, 1.08, 56, 220, 72)
  }

  // 6 Sleek Stealth Naval Corvettes patrolling under both bridges & around Kız Kulesi!
  for (let i = 0; i < 6; i++) {
    const dir = i % 2 === 0 ? 1 : -1
    const zPos = -2400 + i * 980
    addVessel('NavalCorvette', dir * (220 - (i % 2) * 80), zPos, dir * 24.0, 1.05, 36, 155, 36)
  }

  return {
    vessels,
    update(dt) {
      for (const v of vessels) {
        v.z += v.speed * dt
        if (v.z > 4400) v.z = -4600
        if (v.z < -4600) v.z = 4400
        const hw = straitHalfWidth(v.z)
        const off = THREE.MathUtils.clamp(v.laneOffset, -hw * 0.54, hw * 0.54)
        const x = straitCenter(v.z) + off
        const nx = straitCenter(v.z + Math.sign(v.speed) * 45) + off
        v.g.position.set(x, 0.1, v.z)
        v.g.rotation.y = Math.atan2(nx - x, Math.sign(v.speed) * 45)
      }
    },
  }
}

export function createIstanbul(scene, landmarksPack) {
  buildTerrain(scene)
  const roadTex = makeBridgeRoadTexture()
  const br1 = buildBridge(scene, landmarksPack, BRIDGE1, roadTex, 0xff4242, 0xffb838)
  const br2 = buildBridge(scene, landmarksPack, BRIDGE2, roadTex, 0x35c8ff, 0xffb84d)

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
  place('OrtakoyMosque', 790, 2720, 1.15, -2)
  place('GalataTower', -1080, 2180, 1.15, -4)
  const kiz = clonePart(landmarksPack, 'KizKulesi', { shadow: true, envIntensity: 1.5 })
  kiz.position.set(KIZ_KULESI.x, 0.8, KIZ_KULESI.z)
  scene.add(kiz)
  place('RumeliHisari', BRIDGE2.xEu - 95, BRIDGE2.z + 460, 1.05, -4)
  place('CamlicaTower', 2450, 1450, 1.12, -5)

  const cityInst = buildCityInstances(scene, landmarksPack)
  const living = buildLivingBosphorus(scene, landmarksPack)

  return {
    vessels: living.vessels,
    update(dt, t, night) {
      br1.update(t, night)
      br2.update(t, night)
      cityInst.updateNight(night)
      living.update(dt)
    },
  }
}

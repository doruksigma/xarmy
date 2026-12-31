import * as THREE from 'three'
import { terrainHeight, BRIDGE1, BRIDGE2 } from './geo.js'
import { cloneUnitMesh } from './assets.js'

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)

// Realistic close-to-mid combat ranges so armies storm bridges & flags head-on instead of sniping across the map!
export const UNIT_DEFS = {
  infantry: {
    id: 'infantry',
    name: 'Piyade',
    icon: '🪖',
    desc: 'Hızlı bayrak ele geçiren yakın çatışma timi',
    hp: 95,
    speed: 19,
    range: 145,
    haltDist: 55,
    rate: 0.42,
    dmg: 14,
    capPower: 2.4,
    air: false,
    aa: false,
    explosive: false,
  },
  motorized: {
    id: 'motorized',
    name: 'Motorize Piyade',
    icon: '🚛',
    desc: '6x6 zırhlı araç, yüksek hızla köprü baskını',
    hp: 215,
    speed: 38,
    range: 185,
    haltDist: 75,
    rate: 0.34,
    dmg: 22,
    capPower: 1.8,
    air: false,
    aa: false,
    explosive: false,
  },
  tank: {
    id: 'tank',
    name: 'Tank',
    icon: '🛡️',
    desc: 'Altay ana muharebe tankı, hareket hâlinde top atışı',
    hp: 480,
    speed: 26,
    range: 245,
    haltDist: 98,
    rate: 1.95,
    dmg: 96,
    capPower: 1.5,
    air: false,
    aa: false,
    explosive: true,
  },
  jet: {
    id: 'jet',
    name: 'Uçak',
    icon: '✈️',
    desc: 'Savaş jeti, hava üstünlüğü ve alçak roket saldırısı',
    hp: 240,
    speed: 124,
    range: 560,
    haltDist: 0,
    rate: 1.25,
    dmg: 72,
    capPower: 0.4,
    air: true,
    aa: true,
    explosive: true,
  },
  aa: {
    id: 'aa',
    name: 'Hava Savunma Tankı',
    icon: '🎯',
    desc: 'Çift 35mm uçaksavar ve radarlı hava savunma',
    hp: 300,
    speed: 22,
    range: 640,
    groundRange: 175,
    haltDist: 95,
    rate: 0.22,
    dmg: 28,
    capPower: 1.2,
    air: false,
    aa: true,
    explosive: false,
  },
}

// 7 Strategic Istanbul Objectives (A..G) placed directly on the connected road/bridge network!
export const FLAG_DEFS = [
  { key: 'A', name: 'Tarihi Yarımada', x: -1240, z: 3120, owner: 'blue', bridge: false, node: 'A' },
  { key: 'B', name: 'Galata · Haliç', x: -1060, z: 2080, owner: 'blue', bridge: false, node: 'B' },
  { key: 'C', name: 'Ortaköy · Avrupa', x: BRIDGE1.xEu - 320, z: BRIDGE1.z, owner: 'blue', bridge: false, node: 'C' },
  { key: 'D', name: '15 Temmuz Köprüsü', x: BRIDGE1.mid, z: BRIDGE1.z, owner: 'neutral', bridge: true, node: 'D' },
  { key: 'E', name: 'Beylerbeyi · Anadolu', x: BRIDGE1.xAs + 320, z: BRIDGE1.z, owner: 'red', bridge: false, node: 'E' },
  { key: 'F', name: 'Üsküdar Sahili', x: 980, z: 2560, owner: 'red', bridge: false, node: 'F' },
  { key: 'G', name: 'Rumeli Hisarı', x: BRIDGE2.xEu - 320, z: BRIDGE2.z, owner: 'red', bridge: false, node: 'G' },
]

// Connected Istanbul Road & Bridge Waypoint Network (BFS routed so tanks NEVER get stuck or oscillate!)
const ROAD_NODES = {
  A:        { x: -1240, z: 3120, bridge: false, links: ['B'] },
  B:        { x: -1060, z: 2080, bridge: false, links: ['A', 'EU_MID'] },
  EU_MID:   { x: -960,  z: 1220, bridge: false, links: ['B', 'C'] },
  C:        { x: BRIDGE1.xEu - 320, z: BRIDGE1.z, bridge: false, links: ['EU_MID', 'B1_W', 'EU_NORTH'] },
  B1_W:     { x: BRIDGE1.xEu + 25,  z: BRIDGE1.z, bridge: true,  links: ['C', 'D'] },
  D:        { x: BRIDGE1.mid,       z: BRIDGE1.z, bridge: true,  links: ['B1_W', 'B1_E'] },
  B1_E:     { x: BRIDGE1.xAs - 25,  z: BRIDGE1.z, bridge: true,  links: ['D', 'E'] },
  E:        { x: BRIDGE1.xAs + 320, z: BRIDGE1.z, bridge: false, links: ['B1_E', 'AS_MID', 'AS_NORTH'] },
  AS_MID:   { x: 1080,  z: 1480, bridge: false, links: ['E', 'F'] },
  F:        { x: 980,   z: 2560, bridge: false, links: ['AS_MID'] },
  EU_NORTH: { x: -840,  z: -1350, bridge: false, links: ['C', 'G'] },
  G:        { x: BRIDGE2.xEu - 320, z: BRIDGE2.z, bridge: false, links: ['EU_NORTH', 'B2_W'] },
  B2_W:     { x: BRIDGE2.xEu + 25,  z: BRIDGE2.z, bridge: true,  links: ['G', 'B2_MID'] },
  B2_MID:   { x: BRIDGE2.mid,       z: BRIDGE2.z, bridge: true,  links: ['B2_W', 'B2_E'] },
  B2_E:     { x: BRIDGE2.xAs - 25,  z: BRIDGE2.z, bridge: true,  links: ['B2_MID', 'AS_B2'] },
  AS_B2:    { x: BRIDGE2.xAs + 320, z: BRIDGE2.z, bridge: false, links: ['B2_E', 'AS_NORTH'] },
  AS_NORTH: { x: 980,   z: -1300, bridge: false, links: ['AS_B2', 'E'] },
}

const NODE_KEYS = Object.keys(ROAD_NODES)

function nearestNodeKey(x, z) {
  let best = 'D', bestD = Infinity
  for (const k of NODE_KEYS) {
    const n = ROAD_NODES[k]
    const d = Math.hypot(n.x - x, n.z - z)
    if (d < bestD) { bestD = d; best = k }
  }
  return best
}

// Compute exact shortest road+bridge waypoint sequence via BFS!
function findRoadPath(fromKey, toKey) {
  if (fromKey === toKey) return [toKey]
  const q = [[fromKey]]
  const seen = new Set([fromKey])
  while (q.length > 0) {
    const path = q.shift()
    const cur = path[path.length - 1]
    for (const nxt of ROAD_NODES[cur].links) {
      if (seen.has(nxt)) continue
      const np = [...path, nxt]
      if (nxt === toKey) return np
      seen.add(nxt)
      q.push(np)
    }
  }
  return [toKey]
}

// Exact drivable height matching the flat bridge deck AND the 300m sloped concrete approach viaduct ramps in city.js!
export function combatGroundY(x, z) {
  for (const br of [BRIDGE1, BRIDGE2]) {
    if (Math.abs(z - br.z) < 26) {
      if (x >= br.xEu - 30 && x <= br.xAs + 30) return br.deckY + 2.35
      // West approach viaduct ramp (xEu - 330 -> xEu - 30)
      if (x >= br.xEu - 330 && x < br.xEu - 30) {
        const t = (x - (br.xEu - 330)) / 300
        const startY = Math.max(4, terrainHeight(br.xEu - 330, br.z))
        return THREE.MathUtils.lerp(startY, br.deckY + 2.35, t)
      }
      // East approach viaduct ramp (xAs + 30 -> xAs + 330)
      if (x > br.xAs + 30 && x <= br.xAs + 330) {
        const t = 1 - (x - (br.xAs + 30)) / 300
        const endY = Math.max(4, terrainHeight(br.xAs + 330, br.z))
        return THREE.MathUtils.lerp(endY, br.deckY + 2.35, t)
      }
    }
  }
  return Math.max(2.0, terrainHeight(x, z))
}

const PART_VERT = /* glsl */ `
attribute float aLife;
attribute float aSize;
attribute vec3 aColor;
varying float vLife;
varying vec3 vCol;
void main() {
  vLife = aLife;
  vCol = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 3.0);
  gl_PointSize = clamp(aSize * (560.0 / dist), 1.0, 180.0) * step(0.001, aLife);
}
`

const EXP_FRAG = /* glsl */ `
varying float vLife;
varying vec3 vCol;
void main() {
  if (vLife <= 0.001) discard;
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(uv, uv);
  if (r2 > 1.0) discard;
  float soft = pow(1.0 - r2, 2.0);
  float a = soft * smoothstep(0.0, 0.25, vLife);
  gl_FragColor = vec4(vCol * (1.2 + 1.8 * vLife) * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const SMOKE_FRAG = /* glsl */ `
varying float vLife;
varying vec3 vCol;
void main() {
  if (vLife <= 0.001) discard;
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(uv, uv);
  if (r2 > 1.0) discard;
  float soft = pow(1.0 - r2, 1.5);
  float a = soft * smoothstep(0.0, 0.22, vLife) * min(1.0, (1.0 - vLife) * 3.5 + 0.35) * 0.58;
  gl_FragColor = vec4(vCol, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export function createWarSystem(scene, unitsPack, audio) {
  const units = []
  let nextId = 1
  let dragonKills = 0
  const wrecks = []

  // --- 1. 7 ANIMATED 3D CAPTURE FLAGS (A..G) ---
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xd0d6de, metalness: 0.78, roughness: 0.28 })
  const flags = FLAG_DEFS.map((fd) => {
    const y = combatGroundY(fd.x, fd.z)
    const g = new THREE.Group()
    g.position.set(fd.x, y, fd.z)

    const poleH = fd.bridge ? 36 : 52
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.72, poleH, 10), poleMat)
    pole.position.y = poleH * 0.5
    g.add(pole)

    const cw = fd.bridge ? 18 : 24, ch = fd.bridge ? 11 : 14
    const clothGeo = new THREE.PlaneGeometry(cw, ch, 10, 4)
    clothGeo.translate(cw * 0.5, 0, 0)
    const clothMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.08,
      emissive: 0x222630,
      emissiveIntensity: 0.35,
      side: THREE.DoubleSide,
    })
    const cloth = new THREE.Mesh(clothGeo, clothMat)
    cloth.position.set(0.5, poleH - ch * 0.55, 0)
    g.add(cloth)

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const ring = new THREE.Mesh(new THREE.RingGeometry(fd.bridge ? 13.5 : 46, fd.bridge ? 16.0 : 51, 40), ringMat)
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 0.85
    g.add(ring)

    scene.add(g)
    const basePos = clothGeo.attributes.position.array.slice()
    return {
      ...fd,
      pos: new THREE.Vector3(fd.x, y, fd.z),
      g,
      cloth,
      clothGeo,
      clothMat,
      basePos,
      ring,
      ringMat,
      progress: fd.owner === 'blue' ? 1 : fd.owner === 'red' ? -1 : 0,
      contested: false,
    }
  })

  // --- 2. COMBAT VFX POOLS ---
  const TMAX = 340
  const tPos = new Float32Array(TMAX * 6), tCol = new Float32Array(TMAX * 6)
  const tGeo = new THREE.BufferGeometry()
  tGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3))
  tGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3))
  const tracerLines = new THREE.LineSegments(
    tGeo,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  )
  tracerLines.frustumCulled = false
  tracerLines.renderOrder = 28
  scene.add(tracerLines)
  const tracers = []

  function addTracer(a, b, r, g, bl, life = 0.2) {
    if (tracers.length >= TMAX) tracers.shift()
    tracers.push({ start: a.clone(), end: b.clone(), r, g, b: bl, age: 0, maxAge: life })
  }

  const EMAX = 560
  const ePos = new Float32Array(EMAX * 3), eVel = new Float32Array(EMAX * 3)
  const eLife = new Float32Array(EMAX), eSize = new Float32Array(EMAX), eCol = new Float32Array(EMAX * 3)
  const eGeo = new THREE.BufferGeometry()
  eGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3))
  eGeo.setAttribute('aLife', new THREE.BufferAttribute(eLife, 1))
  eGeo.setAttribute('aSize', new THREE.BufferAttribute(eSize, 1))
  eGeo.setAttribute('aColor', new THREE.BufferAttribute(eCol, 3))
  const expPts = new THREE.Points(
    eGeo,
    new THREE.ShaderMaterial({
      vertexShader: PART_VERT,
      fragmentShader: EXP_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  expPts.frustumCulled = false
  expPts.renderOrder = 32
  scene.add(expPts)
  let eCur = 0

  const KMAX = 460
  const kPos = new Float32Array(KMAX * 3), kVel = new Float32Array(KMAX * 3)
  const kLife = new Float32Array(KMAX), kSize = new Float32Array(KMAX), kCol = new Float32Array(KMAX * 3)
  const kGeo = new THREE.BufferGeometry()
  kGeo.setAttribute('position', new THREE.BufferAttribute(kPos, 3))
  kGeo.setAttribute('aLife', new THREE.BufferAttribute(kLife, 1))
  kGeo.setAttribute('aSize', new THREE.BufferAttribute(kSize, 1))
  kGeo.setAttribute('aColor', new THREE.BufferAttribute(kCol, 3))
  const smokePts = new THREE.Points(
    kGeo,
    new THREE.ShaderMaterial({ vertexShader: PART_VERT, fragmentShader: SMOKE_FRAG, transparent: true, depthWrite: false }),
  )
  smokePts.frustumCulled = false
  smokePts.renderOrder = 26
  scene.add(smokePts)
  let kCur = 0

  const RMAX = 24
  const rings = []
  const ringGeo = new THREE.RingGeometry(0.75, 1.0, 28)
  for (let i = 0; i < RMAX; i++) {
    const m = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color: 0xffaa44,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    m.visible = false
    scene.add(m)
    rings.push({ m, age: 9, max: 0.7, maxScale: 40 })
  }
  let rCur = 0

  function spawnShockwave(pos, scale = 42, flat = true) {
    const r = rings[rCur++ % RMAX]
    r.m.position.copy(pos)
    if (flat) r.m.position.y += 1.5
    r.m.rotation.set(flat ? -Math.PI / 2 : Math.random() * 3, Math.random() * 3, 0)
    r.age = 0; r.max = 0.65; r.maxScale = scale; r.m.visible = true
  }

  function spawnExplosion(pos, scale = 1.0, isFlak = false) {
    const nFire = isFlak ? 8 : Math.round(14 * scale)
    for (let k = 0; k < nFire; k++) {
      const i = eCur++ % EMAX
      ePos[i * 3] = pos.x + (Math.random() - 0.5) * 6 * scale
      ePos[i * 3 + 1] = pos.y + (Math.random() - 0.5) * 4 * scale + (isFlak ? 0 : 2)
      ePos[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 6 * scale
      const spd = (isFlak ? 24 : 38) * scale * (0.4 + Math.random())
      const a = Math.random() * Math.PI * 2
      const el = isFlak ? (Math.random() - 0.5) * 1.8 : 0.25 + Math.random() * 1.2
      eVel[i * 3] = Math.cos(a) * Math.cos(el) * spd
      eVel[i * 3 + 1] = Math.sin(el) * spd
      eVel[i * 3 + 2] = Math.sin(a) * Math.cos(el) * spd
      eLife[i] = 0.72 + Math.random() * 0.28
      eSize[i] = (isFlak ? 7 : 10 + Math.random() * 11) * scale
      const hot = k < 3
      eCol[i * 3] = hot ? 2.4 : 1.7
      eCol[i * 3 + 1] = hot ? 1.65 : 0.45 + Math.random() * 0.4
      eCol[i * 3 + 2] = hot ? 0.65 : 0.06
    }
    const nSmoke = isFlak ? 6 : Math.round(10 * scale)
    for (let k = 0; k < nSmoke; k++) {
      const i = kCur++ % KMAX
      kPos[i * 3] = pos.x + (Math.random() - 0.5) * 8 * scale
      kPos[i * 3 + 1] = pos.y + (isFlak ? (Math.random() - 0.5) * 6 : 3 + Math.random() * 5)
      kPos[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 8 * scale
      kVel[i * 3] = (Math.random() - 0.5) * 10
      kVel[i * 3 + 1] = isFlak ? (Math.random() - 0.5) * 6 : 11 + Math.random() * 14
      kVel[i * 3 + 2] = (Math.random() - 0.5) * 10
      kLife[i] = 1.0
      kSize[i] = (isFlak ? 14 : 18 + Math.random() * 14) * scale
      const shade = isFlak ? 0.14 : 0.08 + Math.random() * 0.09
      kCol[i * 3] = shade; kCol[i * 3 + 1] = shade * 0.96; kCol[i * 3 + 2] = shade * 0.94
    }
    if (!isFlak && scale >= 0.85) {
      spawnShockwave(pos, 34 * scale, true)
      audio?.playExplosion?.(pos)
    }
  }

  function spawnMuzzleFlash(pos, scale = 1.0) {
    const i = eCur++ % EMAX
    ePos[i * 3] = pos.x; ePos[i * 3 + 1] = pos.y; ePos[i * 3 + 2] = pos.z
    eVel[i * 3] = eVel[i * 3 + 1] = eVel[i * 3 + 2] = 0
    eLife[i] = 0.25; eSize[i] = 9.5 * scale
    eCol[i * 3] = 2.6; eCol[i * 3 + 1] = 1.8; eCol[i * 3 + 2] = 0.65
  }

  const projectiles = []
  function fireProjectile(origin, targetPos, team, dmg, speed, isRocket) {
    const dir = new THREE.Vector3().subVectors(targetPos, origin)
    const dist = dir.length()
    const time = Math.max(0.12, dist / speed)
    const vel = dir.divideScalar(time)
    if (!isRocket) vel.y += 0.5 * 34 * time
    projectiles.push({
      pos: origin.clone(),
      prev: origin.clone(),
      vel,
      team,
      dmg,
      age: 0,
      maxAge: Math.min(time + 0.3, 4.5),
      gravity: isRocket ? 0 : 34,
      isRocket,
    })
  }

  // --- 3. SPAWN BLENDER COMBAT UNITS ON CLEAN ROAD/BRIDGE CORRIDORS ---
  function spawnUnit(team, type, locKey = 'hq') {
    if (units.length >= 240) return null
    const def = UNIT_DEFS[type]
    if (!def) return null

    let startNode = 'C'
    if (ROAD_NODES[locKey]) startNode = locKey
    else if (locKey === 'front') startNode = team === 'blue' ? 'B1_W' : 'B1_E'
    else startNode = team === 'blue' ? 'B' : 'F'

    const nObj = ROAD_NODES[startNode]
    const laneOffset = (Math.random() - 0.5) * 20 // Crisp multi-lane bridge formation!
    let px, py, pz
    if (def.air) {
      px = nObj.x + (Math.random() - 0.5) * 900
      pz = nObj.z + (Math.random() - 0.5) * 900
      py = 175 + Math.random() * 190
    } else if (nObj.bridge) {
      // Spawn cleanly ON the bridge highway lanes with disciplined convoy spacing!
      const shiftX =
        startNode === 'D'
          ? (team === 'blue' ? -1 : 1) * (105 + Math.random() * 165)
          : (team === 'blue' ? -1 : 1) * (35 + Math.random() * 190)
      px = clamp(nObj.x + shiftX, BRIDGE1.xEu - 200, BRIDGE1.xAs + 200)
      pz = nObj.z + clamp(laneOffset, -12.5, 12.5)
      py = combatGroundY(px, pz)
    } else {
      const a = Math.random() * Math.PI * 2
      const r = 12 + Math.random() * 48
      px = nObj.x + Math.cos(a) * r
      pz = nObj.z + Math.sin(a) * r
      py = combatGroundY(px, pz)
    }

    const g = new THREE.Group()
    let turret = null
    const scale = type === 'infantry' ? 2.15 : type === 'jet' ? 1.9 : 1.8

    if (type === 'infantry') {
      for (const [ox, oz] of [[0, 0], [-3.2, 2.6], [3.2, 2.4]]) {
        const s = cloneUnitMesh(unitsPack, 'Infantry', team)
        s.position.set(ox, 0, oz)
        g.add(s)
      }
    } else if (type === 'motorized') {
      g.add(cloneUnitMesh(unitsPack, 'Motorized', team))
    } else if (type === 'tank') {
      g.add(cloneUnitMesh(unitsPack, 'TankHull', team))
      turret = cloneUnitMesh(unitsPack, 'TankTurret', team)
      turret.position.set(0, 2.55, 0)
      g.add(turret)
    } else if (type === 'jet') {
      g.add(cloneUnitMesh(unitsPack, 'Jet', team))
    } else if (type === 'aa') {
      g.add(cloneUnitMesh(unitsPack, 'AATankHull', team))
      turret = cloneUnitMesh(unitsPack, 'AATankTurret', team)
      turret.position.set(0, 2.48, 0)
      g.add(turret)
    }

    g.scale.setScalar(scale)
    g.position.set(px, py, pz)
    scene.add(g)

    // Assign immediate strategic assault objective & compute BFS road+bridge path!
    const targetFlag = pickTargetFlag(team, px, pz)
    const path = def.air ? [] : findRoadPath(startNode, targetFlag.node)

    const u = {
      id: nextId++,
      team,
      type,
      def,
      g,
      turret,
      pos: g.position,
      yaw: team === 'blue' ? -Math.PI * 0.5 : Math.PI * 0.5,
      pitch: 0,
      roll: 0,
      hp: def.hp,
      maxHp: def.hp,
      cd: Math.random() * def.rate,
      targetFlag,
      path,
      pathIdx: 0,
      laneOffset: clamp(laneOffset, -12, 12),
      burnTimer: 0,
      alive: true,
      orbitPhase: Math.random() * Math.PI * 2,
    }
    units.push(u)
    return u
  }

  function pickTargetFlag(team, x, z) {
    // Prioritize contesting Flag D (15 Temmuz Bridge) and nearest enemy/neutral flag!
    let best = flags[3], bestScore = Infinity
    for (const fl of flags) {
      if (fl.owner === team) continue
      const d = Math.hypot(fl.x - x, fl.z - z) * (fl.key === 'D' ? 0.65 : 1.0)
      if (d < bestScore) { bestScore = d; best = fl }
    }
    return best
  }

  function spawnBatch(team, type, count, locKey = 'front') {
    let added = 0
    for (let i = 0; i < count; i++) if (spawnUnit(team, type, locKey)) added++
    return added
  }

  // Seed intense immediate bridge & Bosphorus assault!
  function seedInitialBattle() {
    // Immediate Blue vs Red close-range armored vanguard clashing on 15 Temmuz Bridge right at Flag D!
    spawnBatch('blue', 'tank', 3, 'D')
    spawnBatch('blue', 'motorized', 2, 'D')
    spawnBatch('blue', 'tank', 3, 'B1_W')
    spawnBatch('blue', 'tank', 2, 'C')
    spawnBatch('blue', 'motorized', 3, 'B1_W')
    spawnBatch('blue', 'infantry', 5, 'C')
    spawnBatch('blue', 'infantry', 4, 'B')
    spawnBatch('blue', 'aa', 3, 'C')
    spawnBatch('blue', 'jet', 4, 'B')

    // Red armored vanguard clashing head-on from Asia on 15 Temmuz Bridge + reinforcements rolling behind!
    spawnBatch('red', 'tank', 3, 'D')
    spawnBatch('red', 'motorized', 2, 'D')
    spawnBatch('red', 'tank', 3, 'B1_E')
    spawnBatch('red', 'tank', 2, 'E')
    spawnBatch('red', 'motorized', 3, 'B1_E')
    spawnBatch('red', 'infantry', 5, 'E')
    spawnBatch('red', 'infantry', 4, 'F')
    spawnBatch('red', 'aa', 3, 'E')
    spawnBatch('red', 'jet', 4, 'F')
  }
  seedInitialBattle()

  function damageUnit(u, amount, byDragon = false) {
    if (!u.alive) return
    u.hp -= amount
    if (byDragon) u.burnTimer = 2.6
    if (u.hp <= 0) {
      u.alive = false
      scene.remove(u.g)
      const isBig = u.type === 'tank' || u.type === 'jet' || u.type === 'aa'
      spawnExplosion(u.pos, isBig ? 1.55 : 0.95, false)
      if (byDragon) dragonKills++
      if (!u.def.air && wrecks.length < 28) wrecks.push({ pos: u.pos.clone(), life: 16.0, tick: 0 })
    }
  }

  function applyDragonFire(muzzle, fwd, dt, onKill) {
    const before = dragonKills
    const maxDist = 240
    const tmp = new THREE.Vector3()
    for (let i = 0; i < units.length; i++) {
      const u = units[i]
      if (!u.alive) continue
      tmp.subVectors(u.pos, muzzle)
      const along = tmp.dot(fwd)
      if (along < 6 || along > maxDist) continue
      const perpSq = tmp.lengthSq() - along * along
      const radius = 25 + along * 0.24
      if (perpSq <= radius * radius) {
        damageUnit(u, 285 * dt, true)
        if (Math.random() < dt * 16) spawnMuzzleFlash(u.pos, 0.95)
      }
    }
    if (dragonKills > before) onKill?.(dragonKills - before, dragonKills)
  }

  function applyRoar(origin) {
    for (const u of units) {
      if (!u.alive) continue
      const d = u.pos.distanceTo(origin)
      if (d < 170) damageUnit(u, 70 * (1 - d / 170), true)
    }
  }

  let reinforceTimer = 0
  let dragonFlakTimer = 0
  const tmpV = new THREE.Vector3()
  const tmpTarget = new THREE.Vector3()

  function update(dt, t, dragonState) {
    // 1. Animate 3D flags & update capture progress
    for (const fl of flags) {
      const posAttr = fl.clothGeo.attributes.position
      const arr = posAttr.array
      for (let i = 0; i < arr.length; i += 3) {
        const bx = fl.basePos[i]
        arr[i + 2] = Math.sin(bx * 0.24 - t * 6.5 + fl.x * 0.01) * (bx / 26) * 2.8
      }
      posAttr.needsUpdate = true

      let bluePow = 0, redPow = 0
      const capR = fl.bridge ? 135 : 165
      for (let i = 0; i < units.length; i++) {
        const u = units[i]
        if (!u.alive) continue
        if (Math.hypot(u.pos.x - fl.x, u.pos.z - fl.z) < capR) {
          if (u.team === 'blue') bluePow += u.def.capPower
          else redPow += u.def.capPower
        }
      }
      fl.contested = bluePow > 0 && redPow > 0
      const net = bluePow - redPow
      if (Math.abs(net) > 0.1) {
        fl.progress = clamp(fl.progress + clamp(net * 0.048, -0.24, 0.24) * dt, -1, 1)
        if (fl.progress >= 0.99) fl.owner = 'blue'
        else if (fl.progress <= -0.99) fl.owner = 'red'
        else if (Math.abs(fl.progress) < 0.25) fl.owner = 'neutral'
      }
      const colHex = fl.owner === 'blue' ? 0x2f8cff : fl.owner === 'red' ? 0xff3b4b : 0xf0f4fa
      fl.clothMat.color.setHex(colHex)
      fl.ringMat.color.setHex(fl.contested ? 0xffcc44 : colHex)
      fl.ringMat.opacity = fl.contested ? 0.5 + 0.45 * Math.sin(t * 9) : 0.65
    }

    // 2. Continuous reinforcements marching into the bridge & flank battles
    reinforceTimer += dt
    if (reinforceTimer > 6.5) {
      reinforceTimer = 0
      let bCount = 0, rCount = 0
      for (const u of units) if (u.alive) { if (u.team === 'blue') bCount++; else rCount++ }
      const types = ['infantry', 'motorized', 'tank', 'aa', 'jet']
      if (bCount < 26) spawnUnit('blue', types[Math.floor(Math.random() * types.length)], 'C')
      if (rCount < 26) spawnUnit('red', types[Math.floor(Math.random() * types.length)], 'E')
    }

    // 3. Step Road/Bridge BFS Pathfinding & Close-Assault Combat!
    dragonFlakTimer -= dt
    for (let i = 0; i < units.length; i++) {
      const u = units[i]
      if (!u.alive) continue

      if (u.burnTimer > 0) {
        u.burnTimer -= dt
        damageUnit(u, 18 * dt, true)
        if (!u.alive) continue
        if (Math.random() < dt * 10) {
          const ki = kCur++ % KMAX
          kPos[ki * 3] = u.pos.x; kPos[ki * 3 + 1] = u.pos.y + 4; kPos[ki * 3 + 2] = u.pos.z
          kVel[ki * 3] = 0; kVel[ki * 3 + 1] = 10; kVel[ki * 3 + 2] = 0
          kLife[ki] = 0.7; kSize[ki] = 12
          kCol[ki * 3] = 0.12; kCol[ki * 3 + 1] = 0.09; kCol[ki * 3 + 2] = 0.08
        }
      }

      // Acquire nearest valid enemy within tight realistic engagement range
      let enemy = null, enemyD = u.def.range
      for (let j = 0; j < units.length; j++) {
        const o = units[j]
        if (!o.alive || o.team === u.team) continue
        if (o.def.air && !u.def.aa) continue
        const maxR = !o.def.air && u.def.groundRange ? u.def.groundRange : u.def.range
        const d = u.pos.distanceTo(o.pos)
        if (d < Math.min(enemyD, maxR)) { enemyD = d; enemy = o }
      }

      // Re-plan road/bridge BFS route cleanly whenever flag is captured!
      if (!u.targetFlag || u.targetFlag.owner === u.team) {
        u.targetFlag = pickTargetFlag(u.team, u.pos.x, u.pos.z)
        if (!u.def.air) {
          const curNode = nearestNodeKey(u.pos.x, u.pos.z)
          u.path = findRoadPath(curNode, u.targetFlag.node)
          u.pathIdx = 0
        }
      }

      // --- MOVEMENT ---
      if (u.def.air) {
        // Low dramatic fighter jet passes over the bridge & flags!
        const goalX = enemy ? enemy.pos.x : u.targetFlag.x + Math.cos(t * 0.45 + u.orbitPhase) * 380
        const goalZ = enemy ? enemy.pos.z : u.targetFlag.z + Math.sin(t * 0.45 + u.orbitPhase) * 380
        const goalY = enemy && enemy.def.air ? clamp(enemy.pos.y, 140, 420) : 165 + Math.sin(t * 0.8 + u.orbitPhase) * 65
        const desiredYaw = Math.atan2(u.pos.x - goalX, u.pos.z - goalZ)
        let dyaw = ((desiredYaw - u.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI
        u.yaw += clamp(dyaw, -1.75 * dt, 1.75 * dt)
        u.roll += (clamp(-dyaw * 1.4, -1.1, 1.1) - u.roll) * Math.min(1, dt * 4.5)
        u.pitch = clamp((goalY - u.pos.y) * 0.005, -0.38, 0.38)
        u.pos.x -= Math.sin(u.yaw) * Math.cos(u.pitch) * u.def.speed * dt
        u.pos.z -= Math.cos(u.yaw) * Math.cos(u.pitch) * u.def.speed * dt
        u.pos.y = clamp(u.pos.y + Math.sin(u.pitch) * u.def.speed * dt, 115, 560)
        u.g.rotation.set(u.pitch, u.yaw, u.roll, 'YXZ')
      } else {
        // Follow exact BFS Road & Bridge Waypoints!
        const wpKey = u.path[u.pathIdx] || u.targetFlag.node
        const wp = ROAD_NODES[wpKey]
        // Keep tight highway lane alignment when driving on bridge or approach ramp!
        const gx = wp.x + (wp.bridge ? 0 : u.laneOffset * 1.4)
        const gz = wp.z + (wp.bridge ? u.laneOffset : u.laneOffset * 1.4)
        const dx = gx - u.pos.x, dz = gz - u.pos.z
        const distWp = Math.hypot(dx, dz)

        if (distWp < 38 && u.pathIdx < u.path.length - 1) {
          u.pathIdx++
        }

        // Advance aggressively under fire — ONLY stop when right at point-blank assault distance (< haltDist)!
        const closeStop = enemy && !enemy.def.air && enemyD < u.def.haltDist
        const arrivedFlag = u.pathIdx >= u.path.length - 1 && distWp < 32
        if (!closeStop && !arrivedFlag) {
          const desiredYaw = Math.atan2(-dx, -dz)
          let dyaw = ((desiredYaw - u.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI
          u.yaw += clamp(dyaw, -3.2 * dt, 3.2 * dt)
          // Slow down gently on sharp turns, roll at full speed straight down bridges!
          const turnThrottle = Math.max(0.35, Math.cos(dyaw))
          const step = u.def.speed * turnThrottle * dt
          u.pos.x -= Math.sin(u.yaw) * step
          u.pos.z -= Math.cos(u.yaw) * step
        }

        // Disciplined convoy separation so tanks & APCs never stack inside each other on the bridge!
        let sepX = 0, sepZ = 0
        for (let j = 0; j < units.length; j++) {
          if (i === j) continue
          const o = units[j]
          if (!o.alive || o.def.air) continue
          const sdx = u.pos.x - o.pos.x, sdz = u.pos.z - o.pos.z
          const sd2 = sdx * sdx + sdz * sdz
          if (sd2 > 0.01 && sd2 < 24 * 24) {
            const sd = Math.sqrt(sd2)
            const push = ((24 - sd) / 24) * 14 * dt
            sepX += (sdx / sd) * push
            sepZ += (sdz / sd) * push
          }
        }
        u.pos.x += sepX
        u.pos.z += sepZ
        // Keep vehicles strictly inside bridge asphalt deck guardrails while crossing!
        for (const br of [BRIDGE1, BRIDGE2]) {
          if (Math.abs(u.pos.z - br.z) < 28 && u.pos.x >= br.xEu - 280 && u.pos.x <= br.xAs + 280) {
            u.pos.z = clamp(u.pos.z, br.z - 13.0, br.z + 13.0)
          }
        }

        // Keep smoothly grounded on asphalt bridge deck, sloped viaduct ramps, and Istanbul hills!
        const yNow = combatGroundY(u.pos.x, u.pos.z)
        const yAhead = combatGroundY(u.pos.x - Math.sin(u.yaw) * 6, u.pos.z - Math.cos(u.yaw) * 6)
        u.pos.y = yNow
        const slopePitch = clamp(Math.atan2(yAhead - yNow, 6), -0.32, 0.32)
        u.g.rotation.set(slopePitch, u.yaw, 0, 'YXZ')

        if (u.turret) {
          if (enemy) {
            const aimWorld = Math.atan2(u.pos.x - enemy.pos.x, u.pos.z - enemy.pos.z)
            u.turret.rotation.y = aimWorld - u.yaw
          } else if (u.type === 'aa') {
            u.turret.rotation.y += dt * 1.6
          } else {
            u.turret.rotation.y *= Math.exp(-dt * 3)
          }
        }
      }

      // --- COMBAT FIRING ---
      u.cd -= dt
      if (enemy && u.cd <= 0) {
        u.cd = u.def.rate * (0.82 + Math.random() * 0.36)
        const muzzlePos = u.pos.clone()
        muzzlePos.y += u.def.air ? 0 : u.type === 'infantry' ? 4.5 : 5.8
        const isBlue = u.team === 'blue'

        if (u.type === 'tank') {
          spawnMuzzleFlash(muzzlePos, 1.9)
          tmpTarget.copy(enemy.pos).add(new THREE.Vector3((Math.random() - 0.5) * 10, 2, (Math.random() - 0.5) * 10))
          fireProjectile(muzzlePos, tmpTarget, u.team, u.def.dmg, 240, false)
          addTracer(muzzlePos, tmpTarget, 2.6, 1.6, 0.35, 0.22)
          audio?.playCannon?.(muzzlePos)
        } else if (u.type === 'jet') {
          tmpV.subVectors(enemy.pos, u.pos).normalize()
          const fwdX = -Math.sin(u.yaw), fwdZ = -Math.cos(u.yaw)
          if (tmpV.x * fwdX + tmpV.z * fwdZ > 0.35) {
            fireProjectile(muzzlePos, enemy.pos, u.team, u.def.dmg, 360, true)
            addTracer(muzzlePos, enemy.pos, isBlue ? 0.5 : 2.5, isBlue ? 1.8 : 0.6, isBlue ? 2.6 : 0.3, 0.26)
          }
        } else if (u.type === 'aa') {
          spawnMuzzleFlash(muzzlePos, 1.15)
          tmpTarget.copy(enemy.pos).add(new THREE.Vector3((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 18))
          addTracer(muzzlePos, tmpTarget, 2.6, 1.8, 0.45, 0.20)
          if (enemy.def.air) spawnExplosion(tmpTarget, 0.9, true)
          damageUnit(enemy, u.def.dmg * (enemy.def.air ? 1.35 : 0.55), false)
        } else {
          spawnMuzzleFlash(muzzlePos, 0.75)
          tmpTarget.copy(enemy.pos).add(new THREE.Vector3((Math.random() - 0.5) * 8, 3, (Math.random() - 0.5) * 8))
          addTracer(muzzlePos, tmpTarget, isBlue ? 0.4 : 2.5, isBlue ? 1.7 : 0.45, isBlue ? 2.6 : 0.35, 0.16)
          damageUnit(enemy, u.def.dmg, false)
        }
      } else if (u.type === 'aa' && !enemy && dragonFlakTimer <= 0 && dragonState) {
        const dd = u.pos.distanceTo(dragonState.pos)
        if (dd < 780 && dragonState.pos.y > 55) {
          dragonFlakTimer = 0.55 + Math.random() * 0.45
          const muzzlePos = u.pos.clone(); muzzlePos.y += 6
          tmpTarget.copy(dragonState.pos).add(new THREE.Vector3((Math.random() - 0.5) * 90, (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 90))
          addTracer(muzzlePos, tmpTarget, 2.6, 1.7, 0.4, 0.24)
          spawnExplosion(tmpTarget, 1.05, true)
        }
      }
    }

    for (let i = units.length - 1; i >= 0; i--) if (!units[i].alive) units.splice(i, 1)

    // 4. Projectiles -> Explosions
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i]
      p.age += dt
      p.prev.copy(p.pos)
      p.vel.y -= p.gravity * dt
      p.pos.addScaledVector(p.vel, dt)
      addTracer(p.prev, p.pos, 2.8, 1.6, 0.45, 0.12)
      const gy = combatGroundY(p.pos.x, p.pos.z)
      let hit = p.age >= p.maxAge || p.pos.y <= gy
      if (!hit) {
        for (const u of units) {
          if (u.alive && u.team !== p.team && u.pos.distanceTo(p.pos) < (u.def.air ? 26 : 16)) { hit = true; break }
        }
      }
      if (hit) {
        p.pos.y = Math.max(p.pos.y, gy)
        spawnExplosion(p.pos, p.isRocket ? 1.25 : 1.45, false)
        for (const u of units) {
          if (!u.alive || u.team === p.team) continue
          const d = u.pos.distanceTo(p.pos)
          if (d < 44) damageUnit(u, p.dmg * (1 - d / 54), false)
        }
        projectiles.splice(i, 1)
      }
    }

    // 5. Burning Wrecks
    for (let i = wrecks.length - 1; i >= 0; i--) {
      const w = wrecks[i]
      w.life -= dt; w.tick -= dt
      if (w.tick <= 0) {
        w.tick = 0.22
        const ki = kCur++ % KMAX
        kPos[ki * 3] = w.pos.x + (Math.random() - 0.5) * 4; kPos[ki * 3 + 1] = w.pos.y + 3; kPos[ki * 3 + 2] = w.pos.z + (Math.random() - 0.5) * 4
        kVel[ki * 3] = (Math.random() - 0.5) * 4; kVel[ki * 3 + 1] = 14 + Math.random() * 8; kVel[ki * 3 + 2] = (Math.random() - 0.5) * 4
        kLife[ki] = 1.0; kSize[ki] = 16
        kCol[ki * 3] = 0.08; kCol[ki * 3 + 1] = 0.075; kCol[ki * 3 + 2] = 0.075
      }
      if (w.life <= 0) wrecks.splice(i, 1)
    }

    // 6. Step VFX buffers
    let tc = 0
    for (let i = tracers.length - 1; i >= 0; i--) {
      const tr = tracers[i]
      tr.age += dt
      if (tr.age >= tr.maxAge) { tracers.splice(i, 1); continue }
      const f = tr.age / tr.maxAge
      const head = Math.min(1, f * 1.45), tail = Math.max(0, head - 0.34)
      const idx = tc * 6
      tPos[idx] = tr.start.x + (tr.end.x - tr.start.x) * tail
      tPos[idx + 1] = tr.start.y + (tr.end.y - tr.start.y) * tail
      tPos[idx + 2] = tr.start.z + (tr.end.z - tr.start.z) * tail
      tPos[idx + 3] = tr.start.x + (tr.end.x - tr.start.x) * head
      tPos[idx + 4] = tr.start.y + (tr.end.y - tr.start.y) * head
      tPos[idx + 5] = tr.start.z + (tr.end.z - tr.start.z) * head
      const fade = 1 - f
      tCol[idx] = tr.r * fade * 0.4; tCol[idx + 1] = tr.g * fade * 0.4; tCol[idx + 2] = tr.b * fade * 0.4
      tCol[idx + 3] = tr.r * fade; tCol[idx + 4] = tr.g * fade; tCol[idx + 5] = tr.b * fade
      tc++
    }
    tGeo.setDrawRange(0, tc * 2)
    tGeo.attributes.position.needsUpdate = true
    tGeo.attributes.color.needsUpdate = true

    for (let i = 0; i < EMAX; i++) {
      if (eLife[i] <= 0) continue
      eLife[i] = Math.max(0, eLife[i] - dt * 1.55)
      ePos[i * 3] += eVel[i * 3] * dt; ePos[i * 3 + 1] += eVel[i * 3 + 1] * dt; ePos[i * 3 + 2] += eVel[i * 3 + 2] * dt
      eVel[i * 3 + 1] -= 20 * dt; eSize[i] += dt * 12
    }
    eGeo.attributes.position.needsUpdate = true; eGeo.attributes.aLife.needsUpdate = true
    eGeo.attributes.aSize.needsUpdate = true; eGeo.attributes.aColor.needsUpdate = true

    for (let i = 0; i < KMAX; i++) {
      if (kLife[i] <= 0) continue
      kLife[i] = Math.max(0, kLife[i] - dt * 0.36)
      kPos[i * 3] += kVel[i * 3] * dt; kPos[i * 3 + 1] += kVel[i * 3 + 1] * dt; kPos[i * 3 + 2] += kVel[i * 3 + 2] * dt
      kSize[i] += dt * 11
    }
    kGeo.attributes.position.needsUpdate = true; kGeo.attributes.aLife.needsUpdate = true
    kGeo.attributes.aSize.needsUpdate = true; kGeo.attributes.aColor.needsUpdate = true

    for (const r of rings) {
      if (r.age >= r.max) { r.m.visible = false; continue }
      r.age += dt
      const f = r.age / r.max
      r.m.scale.setScalar(2 + f * r.maxScale)
      r.m.material.opacity = (1 - f) * (1 - f) * 0.85
    }
  }

  function getStats() {
    const blue = { total: 0, infantry: 0, motorized: 0, tank: 0, jet: 0, aa: 0, flags: 0 }
    const red = { total: 0, infantry: 0, motorized: 0, tank: 0, jet: 0, aa: 0, flags: 0 }
    for (const u of units) {
      if (!u.alive) continue
      const s = u.team === 'blue' ? blue : red
      s.total++; s[u.type]++
    }
    for (const fl of flags) {
      if (fl.owner === 'blue') blue.flags++
      else if (fl.owner === 'red') red.flags++
    }
    return { blue, red, flags, dragonKills }
  }

  return { update, spawnUnit, spawnBatch, applyDragonFire, applyRoar, getStats, flags, units }
}

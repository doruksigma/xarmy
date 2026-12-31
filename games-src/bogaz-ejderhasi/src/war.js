import * as THREE from 'three'
import { U } from './common.js'
import { terrainHeight, landSignedDist, BRIDGE1, BRIDGE2 } from './geo.js'
import { cloneUnitMesh } from './assets.js'

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)

export const UNIT_DEFS = {
  infantry: {
    id: 'infantry',
    name: 'Piyade',
    icon: '🪖',
    desc: 'Hızlı bayrak ele geçiren yakın çatışma timi',
    hp: 95,
    speed: 17,
    range: 280,
    rate: 0.42,
    dmg: 14,
    capPower: 2.2,
    air: false,
    aa: false,
    explosive: false,
  },
  motorized: {
    id: 'motorized',
    name: 'Motorize Piyade',
    icon: '🚛',
    desc: '6x6 zırhlı araç, yüksek hızla cephe baskını',
    hp: 210,
    speed: 36,
    range: 340,
    rate: 0.34,
    dmg: 22,
    capPower: 1.7,
    air: false,
    aa: false,
    explosive: false,
  },
  tank: {
    id: 'tank',
    name: 'Tank',
    icon: '🛡️',
    desc: 'Ağır zırhlı Altay tankı, yıkıcı top atışı',
    hp: 460,
    speed: 23,
    range: 520,
    rate: 2.1,
    dmg: 96,
    capPower: 1.4,
    air: false,
    aa: false,
    explosive: true,
  },
  jet: {
    id: 'jet',
    name: 'Uçak',
    icon: '✈️',
    desc: 'Savaş jeti, hava üstünlüğü ve roket saldırısı',
    hp: 240,
    speed: 122,
    range: 740,
    rate: 1.25,
    dmg: 68,
    capPower: 0.4,
    air: true,
    aa: true,
    explosive: true,
  },
  aa: {
    id: 'aa',
    name: 'Hava Savunma Tankı',
    icon: '🎯',
    desc: 'Çift namlulu uçaksavar ve radarlı hava savunma',
    hp: 290,
    speed: 20,
    range: 860,
    rate: 0.22,
    dmg: 28,
    capPower: 1.1,
    air: false,
    aa: true,
    explosive: false,
  },
}

// 7 iconic Istanbul strategic flags (A..G) spanning both continents + 15 Temmuz Bridge!
export const FLAG_DEFS = [
  { key: 'A', name: 'Tarihi Yarımada', x: -1240, z: 3120, owner: 'blue', bridge: false },
  { key: 'B', name: 'Galata · Haliç', x: -1060, z: 2080, owner: 'blue', bridge: false },
  { key: 'C', name: 'Ortaköy · Avrupa', x: BRIDGE1.xEu - 210, z: BRIDGE1.z + 120, owner: 'neutral', bridge: false },
  { key: 'D', name: '15 Temmuz Köprüsü', x: BRIDGE1.mid, z: BRIDGE1.z, owner: 'neutral', bridge: true },
  { key: 'E', name: 'Beylerbeyi · Anadolu', x: BRIDGE1.xAs + 220, z: BRIDGE1.z + 90, owner: 'neutral', bridge: false },
  { key: 'F', name: 'Üsküdar Sahili', x: 980, z: 2560, owner: 'red', bridge: false },
  { key: 'G', name: 'Rumeli Hisarı', x: BRIDGE2.xEu - 180, z: BRIDGE2.z + 360, owner: 'red', bridge: false },
]

// Ground height supporting bridge roadway decks so tanks & infantry literally fight across the Bosphorus bridges!
export function combatGroundY(x, z) {
  if (Math.abs(z - BRIDGE1.z) < 28 && x > BRIDGE1.xEu - 260 && x < BRIDGE1.xAs + 260) {
    return BRIDGE1.deckY + 2.3
  }
  if (Math.abs(z - BRIDGE2.z) < 28 && x > BRIDGE2.xEu - 260 && x < BRIDGE2.xAs + 260) {
    return BRIDGE2.deckY + 2.3
  }
  return Math.max(1.5, terrainHeight(x, z))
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

  // --- 1. BUILD 7 ANIMATED 3D CAPTURE FLAGS (A..G) ---
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xd0d6de, metalness: 0.78, roughness: 0.28 })
  const flags = FLAG_DEFS.map((fd) => {
    const y = fd.bridge ? BRIDGE1.deckY + 2.4 : Math.max(3, terrainHeight(fd.x, fd.z))
    const g = new THREE.Group()
    g.position.set(fd.x, y, fd.z)

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.95, 54, 10), poleMat)
    pole.position.y = 27
    g.add(pole)

    // Animated waving cloth flag!
    const clothGeo = new THREE.PlaneGeometry(26, 15, 10, 4)
    clothGeo.translate(13, 0, 0)
    const clothMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
    const cloth = new THREE.Mesh(clothGeo, clothMat)
    cloth.position.set(0.6, 46, 0)
    g.add(cloth)

    // Glowing capture zone ring on ground/bridge
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const ring = new THREE.Mesh(new THREE.RingGeometry(fd.bridge ? 22 : 58, fd.bridge ? 26 : 64, 40), ringMat)
    ring.rotation.x = -Math.PI / 2
    ring.position.y = 1.6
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
      progress: fd.owner === 'blue' ? 1 : fd.owner === 'red' ? -1 : 0, // +1 = blue, -1 = red
      contested: false,
    }
  })

  // --- 2. HOLLYWOOD COMBAT VFX POOLS (TRACERS, EXPLOSIONS, SMOKE, SHOCKWAVES, SHELLS) ---
  // 2a. Glowing HDR Tracer Bolts (LineSegments)
  const TMAX = 320
  const tPos = new Float32Array(TMAX * 6)
  const tCol = new Float32Array(TMAX * 6)
  const tGeo = new THREE.BufferGeometry()
  tGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3))
  tGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 3))
  const tMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
  const tracerLines = new THREE.LineSegments(tGeo, tMat)
  tracerLines.frustumCulled = false
  tracerLines.renderOrder = 28
  scene.add(tracerLines)
  const tracers = []

  function addTracer(a, b, r, g, bl, life = 0.22) {
    if (tracers.length >= TMAX) tracers.shift()
    const dir = new THREE.Vector3().subVectors(b, a)
    const dist = dir.length()
    dir.normalize()
    tracers.push({
      start: a.clone(),
      end: b.clone(),
      dir,
      dist,
      r,
      g,
      b: bl,
      age: 0,
      maxAge: life,
    })
  }

  // 2b. HDR Fireball & Spark Explosion Particles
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

  // 2c. Towering Dark War Smoke Plumes & Anti-Air Flak Clouds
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
    new THREE.ShaderMaterial({
      vertexShader: PART_VERT,
      fragmentShader: SMOKE_FRAG,
      transparent: true,
      depthWrite: false,
    }),
  )
  smokePts.frustumCulled = false
  smokePts.renderOrder = 26
  scene.add(smokePts)
  let kCur = 0

  // 2d. Expanding Shockwave Blast Rings
  const RMAX = 22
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
    r.age = 0
    r.max = 0.65
    r.maxScale = scale
    r.m.visible = true
  }

  function spawnExplosion(pos, scale = 1.0, isFlak = false) {
    // Fiery bloom core + sparks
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
    // Dark billowing smoke or flak puff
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
      kCol[i * 3] = shade
      kCol[i * 3 + 1] = shade * 0.96
      kCol[i * 3 + 2] = shade * 0.94
    }
    if (!isFlak && scale >= 0.85) spawnShockwave(pos, 34 * scale, true)
    if (!isFlak && scale >= 0.85) audio?.playExplosion?.(pos)
  }

  function spawnMuzzleFlash(pos, scale = 1.0) {
    const i = eCur++ % EMAX
    ePos[i * 3] = pos.x
    ePos[i * 3 + 1] = pos.y
    ePos[i * 3 + 2] = pos.z
    eVel[i * 3] = eVel[i * 3 + 1] = eVel[i * 3 + 2] = 0
    eLife[i] = 0.25
    eSize[i] = 9 * scale
    eCol[i * 3] = 2.6; eCol[i * 3 + 1] = 1.8; eCol[i * 3 + 2] = 0.65
  }

  // Projectiles (Tank HE shells & Jet Air-to-Ground Rockets!)
  const projectiles = []
  function fireProjectile(origin, targetPos, team, dmg, speed, isRocket) {
    const dir = new THREE.Vector3().subVectors(targetPos, origin)
    const dist = dir.length()
    const time = Math.max(0.15, dist / speed)
    const vel = dir.divideScalar(time)
    if (!isRocket) vel.y += 0.5 * 36 * time // Parabolic tank shell arc
    projectiles.push({
      pos: origin.clone(),
      prev: origin.clone(),
      vel,
      team,
      dmg,
      age: 0,
      maxAge: Math.min(time + 0.35, 5.0),
      gravity: isRocket ? 0 : 36,
      isRocket,
    })
  }

  // --- 3. SPAWN BLENDER COMBAT UNITS ---
  function findSafeLandNear(x, z, spread = 140) {
    // Allow spawning directly on 15 Temmuz Bridge if flag D!
    if (Math.abs(z - BRIDGE1.z) < 40 && x > BRIDGE1.xEu && x < BRIDGE1.xAs) {
      return { x: x + (Math.random() - 0.5) * 280, z: BRIDGE1.z + (Math.random() - 0.5) * 22, onBridge: true }
    }
    for (let t = 0; t < 24; t++) {
      const a = Math.random() * Math.PI * 2
      const r = 18 + Math.random() * spread
      const px = x + Math.cos(a) * r
      const pz = z + Math.sin(a) * r
      if (landSignedDist(px, pz) > 42) return { x: px, z: pz, onBridge: false }
    }
    return { x, z, onBridge: false }
  }

  function spawnUnit(team, type, locKey = 'hq') {
    if (units.length >= 240) return null
    const def = UNIT_DEFS[type]
    if (!def) return null

    // Resolve spawn anchor: specific flag A..G, frontline, or continental HQ
    let ax, az
    const flag = flags.find((f) => f.key === locKey)
    if (flag) {
      ax = flag.x; az = flag.z
    } else if (locKey === 'front') {
      ax = BRIDGE1.mid + (team === 'blue' ? -240 : 240)
      az = BRIDGE1.z + (Math.random() - 0.5) * 26
    } else {
      // Continental HQ: Blue = European side (Galata/Ortaköy), Red = Asian side (Üsküdar/Beylerbeyi)
      ax = team === 'blue' ? -1020 : 1080
      az = team === 'blue' ? 1480 : 1420
    }

    const g = new THREE.Group()
    let turret = null
    const scale = type === 'infantry' ? 2.1 : type === 'jet' ? 1.85 : 1.75

    if (type === 'infantry') {
      // 3 sculpted Blender soldiers moving as an infantry fireteam!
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

    let px, py, pz
    if (def.air) {
      px = ax + (Math.random() - 0.5) * 900
      pz = az + (Math.random() - 0.5) * 900
      py = 210 + Math.random() * 240
    } else {
      const p = findSafeLandNear(ax, az, flag?.bridge ? 160 : 180)
      px = p.x; pz = p.z
      py = combatGroundY(px, pz)
    }

    g.scale.setScalar(scale)
    g.position.set(px, py, pz)
    scene.add(g)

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
      targetFlag: null,
      burnTimer: 0,
      alive: true,
      orbitPhase: Math.random() * Math.PI * 2,
    }
    units.push(u)
    return u
  }

  function spawnBatch(team, type, count, locKey = 'front') {
    let added = 0
    for (let i = 0; i < count; i++) {
      if (spawnUnit(team, type, locKey)) added++
    }
    return added
  }

  // --- 4. SEED INITIAL INTENSE ISTANBUL BATTLE! ---
  function seedInitialBattle() {
    // Immediate roaring 15 Temmuz Bridge clash (Tanks + APCs + Infantry facing off on & beside the bridge!)
    spawnBatch('blue', 'tank', 4, 'C')
    spawnBatch('blue', 'tank', 2, 'D')
    spawnBatch('blue', 'motorized', 4, 'C')
    spawnBatch('blue', 'infantry', 6, 'B')
    spawnBatch('blue', 'infantry', 4, 'A')
    spawnBatch('blue', 'aa', 3, 'C')
    spawnBatch('blue', 'jet', 4, 'B')

    spawnBatch('red', 'tank', 4, 'E')
    spawnBatch('red', 'tank', 2, 'D')
    spawnBatch('red', 'motorized', 4, 'E')
    spawnBatch('red', 'infantry', 6, 'F')
    spawnBatch('red', 'infantry', 4, 'G')
    spawnBatch('red', 'aa', 3, 'E')
    spawnBatch('red', 'jet', 4, 'F')
  }
  seedInitialBattle()

  // --- 5. DAMAGE, DRAGONFIRE BURNING & WRECK CREATION ---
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
      if (!u.def.air && wrecks.length < 28) {
        wrecks.push({ pos: u.pos.clone(), life: 16.0, tick: 0 })
      }
    }
  }

  // Apply volumetric dragonfire cone damage to BOTH ground armies AND flying fighter jets!
  function applyDragonFire(muzzle, fwd, dt, onKill) {
    const before = dragonKills
    const maxDist = 235
    const tmp = new THREE.Vector3()
    for (let i = 0; i < units.length; i++) {
      const u = units[i]
      if (!u.alive) continue
      tmp.subVectors(u.pos, muzzle)
      const along = tmp.dot(fwd)
      if (along < 6 || along > maxDist) continue
      // Cone expands smoothly with distance
      const perpSq = tmp.lengthSq() - along * along
      const radius = 24 + along * 0.24
      if (perpSq <= radius * radius) {
        damageUnit(u, 275 * dt, true)
        if (Math.random() < dt * 16) spawnMuzzleFlash(u.pos, 0.9)
      }
    }
    if (dragonKills > before) onKill?.(dragonKills - before, dragonKills)
  }

  // Roar shockwave blasts & damages nearby units
  function applyRoar(origin) {
    for (const u of units) {
      if (!u.alive) continue
      const d = u.pos.distanceTo(origin)
      if (d < 160) damageUnit(u, 65 * (1 - d / 160), true)
    }
  }

  // Choose ground navigation target (routing cleanly over 15 Temmuz Bridge when switching continents!)
  function steerGroundTo(u, tx, tz) {
    const mySide = u.pos.x < BRIDGE1.mid ? -1 : 1
    const tSide = tx < BRIDGE1.mid ? -1 : 1
    // If target is on the opposite continent (Europe <-> Asia), route cleanly across 15 Temmuz Bridge!
    if (mySide !== tSide && Math.abs(u.pos.z - BRIDGE1.z) > 36) {
      const entryX = mySide < 0 ? BRIDGE1.xEu - 80 : BRIDGE1.xAs + 80
      return { x: entryX, z: BRIDGE1.z }
    }
    if (mySide !== tSide) {
      return { x: mySide < 0 ? BRIDGE1.xAs + 120 : BRIDGE1.xEu - 120, z: BRIDGE1.z }
    }
    return { x: tx, z: tz }
  }

  let reinforceTimer = 0
  let dragonFlakTimer = 0
  const tmpV = new THREE.Vector3()
  const tmpTarget = new THREE.Vector3()

  function update(dt, t, dragonState) {
    // 1. Animate 3D waving flags & update A..G capture ownership!
    for (const fl of flags) {
      // Cloth wave
      const posAttr = fl.clothGeo.attributes.position
      const arr = posAttr.array
      for (let i = 0; i < arr.length; i += 3) {
        const bx = fl.basePos[i]
        arr[i + 2] = Math.sin(bx * 0.24 - t * 6.5 + fl.x * 0.01) * (bx / 26) * 2.8
      }
      posAttr.needsUpdate = true

      // Count nearby Blue vs Red capture power
      let bluePow = 0, redPow = 0
      const capR = fl.bridge ? 130 : 165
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
        fl.progress = clamp(fl.progress + clamp(net * 0.045, -0.22, 0.22) * dt, -1, 1)
        if (fl.progress >= 0.99) fl.owner = 'blue'
        else if (fl.progress <= -0.99) fl.owner = 'red'
        else if (Math.abs(fl.progress) < 0.25) fl.owner = 'neutral'
      }
      // Color flag & ground ring vividly
      const colHex = fl.owner === 'blue' ? 0x2f8cff : fl.owner === 'red' ? 0xff3b4b : 0xf0f4fa
      fl.clothMat.color.setHex(colHex)
      fl.ringMat.color.setHex(fl.contested ? 0xffcc44 : colHex)
      fl.ringMat.opacity = fl.contested ? 0.5 + 0.45 * Math.sin(t * 9) : 0.62
    }

    // 2. Gentle automatic battle replenishment so war remains lively even before player adds more troops
    reinforceTimer += dt
    if (reinforceTimer > 7.5) {
      reinforceTimer = 0
      let bCount = 0, rCount = 0
      for (const u of units) if (u.alive) { if (u.team === 'blue') bCount++; else rCount++ }
      const types = ['infantry', 'motorized', 'tank', 'aa', 'jet']
      if (bCount < 24) spawnUnit('blue', types[Math.floor(Math.random() * types.length)], 'C')
      if (rCount < 24) spawnUnit('red', types[Math.floor(Math.random() * types.length)], 'E')
    }

    // 3. Step AI movement & intense combat for every active unit!
    dragonFlakTimer -= dt
    for (let i = 0; i < units.length; i++) {
      const u = units[i]
      if (!u.alive) continue

      // Burning embers from dragonfire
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

      // Acquire nearest valid enemy within engagement range
      let enemy = null, enemyD = u.def.range
      for (let j = 0; j < units.length; j++) {
        const o = units[j]
        if (!o.alive || o.team === u.team) continue
        if (o.def.air && !u.def.aa) continue
        const d = u.pos.distanceTo(o.pos)
        if (d < enemyD) { enemyD = d; enemy = o }
      }

      // Choose strategic capture flag target
      if (!u.targetFlag || u.targetFlag.owner === u.team || Math.random() < dt * 0.12) {
        let bestF = flags[3], bestScore = Infinity
        for (const fl of flags) {
          if (fl.owner === u.team) continue
          const d = Math.hypot(fl.x - u.pos.x, fl.z - u.pos.z) * (fl.key === 'D' ? 0.72 : 1.0)
          if (d < bestScore) { bestScore = d; bestF = fl }
        }
        u.targetFlag = bestF
      }

      // --- MOVEMENT ---
      if (u.def.air) {
        // High-speed banking Fighter Jet flight & dogfight strafing!
        const goalX = enemy ? enemy.pos.x : u.targetFlag.x + Math.cos(t * 0.4 + u.orbitPhase) * 420
        const goalZ = enemy ? enemy.pos.z : u.targetFlag.z + Math.sin(t * 0.4 + u.orbitPhase) * 420
        const goalY = enemy && enemy.def.air ? clamp(enemy.pos.y, 160, 560) : 230 + Math.sin(t * 0.7 + u.orbitPhase) * 90
        const desiredYaw = Math.atan2(u.pos.x - goalX, u.pos.z - goalZ) // -Z is forward
        let dyaw = ((desiredYaw - u.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI
        const turn = clamp(dyaw, -1.65 * dt, 1.65 * dt)
        u.yaw += turn
        u.roll += (clamp(-dyaw * 1.4, -1.1, 1.1) - u.roll) * Math.min(1, dt * 4.5)
        u.pitch = clamp((goalY - u.pos.y) * 0.004, -0.35, 0.35)
        u.pos.x -= Math.sin(u.yaw) * Math.cos(u.pitch) * u.def.speed * dt
        u.pos.z -= Math.cos(u.yaw) * Math.cos(u.pitch) * u.def.speed * dt
        u.pos.y = clamp(u.pos.y + Math.sin(u.pitch) * u.def.speed * dt, 130, 640)
        u.g.rotation.set(u.pitch, u.yaw, u.roll, 'YXZ')
      } else {
        // Ground vehicle / infantry advancing toward strategic flag (or stopping at firing distance)
        const moveGoal = steerGroundTo(u, u.targetFlag.x, u.targetFlag.z)
        const dx = moveGoal.x - u.pos.x, dz = moveGoal.z - u.pos.z
        const distToGoal = Math.hypot(dx, dz)
        const holdToShoot = enemy && enemyD < u.def.range * 0.58 && u.type !== 'motorized'
        if (!holdToShoot && distToGoal > 32) {
          const desiredYaw = Math.atan2(-dx, -dz)
          let dyaw = ((desiredYaw - u.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI
          u.yaw += clamp(dyaw, -2.6 * dt, 2.6 * dt)
          const step = u.def.speed * dt
          const nx = u.pos.x - Math.sin(u.yaw) * step
          const nz = u.pos.z - Math.cos(u.yaw) * step
          const onBridge =
            (Math.abs(nz - BRIDGE1.z) < 26 && nx > BRIDGE1.xEu - 240 && nx < BRIDGE1.xAs + 240) ||
            (Math.abs(nz - BRIDGE2.z) < 26 && nx > BRIDGE2.xEu - 240 && nx < BRIDGE2.xAs + 240)
          if (onBridge || landSignedDist(nx, nz) > 22) {
            u.pos.x = nx
            u.pos.z = nz
          }
        }
        u.pos.y = combatGroundY(u.pos.x, u.pos.z)
        u.g.rotation.set(0, u.yaw, 0)
        if (u.turret) {
          if (enemy) {
            const aimWorld = Math.atan2(u.pos.x - enemy.pos.x, u.pos.z - enemy.pos.z)
            u.turret.rotation.y = aimWorld - u.yaw
          } else if (u.type === 'aa') {
            u.turret.rotation.y += dt * 1.4 // Scanning air radar!
          }
        }
      }

      // --- COMBAT FIRING & DRAMATIC VFX ---
      u.cd -= dt
      if (enemy && u.cd <= 0) {
        u.cd = u.def.rate * (0.82 + Math.random() * 0.36)
        const muzzlePos = u.pos.clone()
        muzzlePos.y += u.def.air ? 0 : u.type === 'infantry' ? 4.5 : 5.5
        const isBlue = u.team === 'blue'

        if (u.type === 'tank') {
          spawnMuzzleFlash(muzzlePos, 1.8)
          tmpTarget.copy(enemy.pos).add(new THREE.Vector3((Math.random() - 0.5) * 14, 2, (Math.random() - 0.5) * 14))
          fireProjectile(muzzlePos, tmpTarget, u.team, u.def.dmg, 240, false)
          addTracer(muzzlePos, tmpTarget, 2.5, 1.5, 0.35, 0.25)
          audio?.playCannon?.(muzzlePos)
        } else if (u.type === 'jet') {
          // Only fire when broadly facing target
          tmpV.subVectors(enemy.pos, u.pos).normalize()
          const fwdX = -Math.sin(u.yaw), fwdZ = -Math.cos(u.yaw)
          if (tmpV.x * fwdX + tmpV.z * fwdZ > 0.35) {
            fireProjectile(muzzlePos, enemy.pos, u.team, u.def.dmg, 360, true)
            addTracer(muzzlePos, enemy.pos, isBlue ? 0.5 : 2.5, isBlue ? 1.8 : 0.6, isBlue ? 2.6 : 0.3, 0.28)
          }
        } else if (u.type === 'aa') {
          spawnMuzzleFlash(muzzlePos, 1.1)
          tmpTarget.copy(enemy.pos).add(new THREE.Vector3((Math.random() - 0.5) * 24, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 24))
          addTracer(muzzlePos, tmpTarget, 2.6, 1.8, 0.45, 0.22)
          if (enemy.def.air) spawnExplosion(tmpTarget, 0.9, true)
          damageUnit(enemy, u.def.dmg * (enemy.def.air ? 1.35 : 0.55), false)
        } else {
          // Infantry & Motorized rapid vivid faction tracer fire!
          spawnMuzzleFlash(muzzlePos, 0.75)
          tmpTarget.copy(enemy.pos).add(new THREE.Vector3((Math.random() - 0.5) * 10, 3, (Math.random() - 0.5) * 10))
          addTracer(muzzlePos, tmpTarget, isBlue ? 0.4 : 2.5, isBlue ? 1.7 : 0.45, isBlue ? 2.6 : 0.35, 0.18)
          damageUnit(enemy, u.def.dmg, false)
        }
      } else if (u.type === 'aa' && !enemy && dragonFlakTimer <= 0 && dragonState) {
        // Dramatic cinematic non-lethal AA flak bursts in the sky near your dragon!
        const dd = u.pos.distanceTo(dragonState.pos)
        if (dd < 820 && dragonState.pos.y > 55) {
          dragonFlakTimer = 0.55 + Math.random() * 0.45
          const muzzlePos = u.pos.clone(); muzzlePos.y += 6
          tmpTarget.copy(dragonState.pos).add(new THREE.Vector3((Math.random() - 0.5) * 95, (Math.random() - 0.5) * 45, (Math.random() - 0.5) * 95))
          addTracer(muzzlePos, tmpTarget, 2.6, 1.7, 0.4, 0.25)
          spawnExplosion(tmpTarget, 1.05, true)
        }
      }
    }

    // Prune dead units periodically
    if (units.length > 0) {
      for (let i = units.length - 1; i >= 0; i--) {
        if (!units[i].alive) units.splice(i, 1)
      }
    }

    // 4. Step Tank Shells & Jet Rockets -> AoE Ground/Air Explosions!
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
          if (u.alive && u.team !== p.team && u.pos.distanceTo(p.pos) < (u.def.air ? 26 : 16)) {
            hit = true
            break
          }
        }
      }
      if (hit) {
        p.pos.y = Math.max(p.pos.y, gy)
        spawnExplosion(p.pos, p.isRocket ? 1.25 : 1.45, false)
        // Splash damage to enemy units in blast radius
        for (const u of units) {
          if (!u.alive || u.team === p.team) continue
          const d = u.pos.distanceTo(p.pos)
          if (d < 46) damageUnit(u, p.dmg * (1 - d / 56), false)
        }
        projectiles.splice(i, 1)
      }
    }

    // 5. Step Smoldering Burning Vehicle Wrecks
    for (let i = wrecks.length - 1; i >= 0; i--) {
      const w = wrecks[i]
      w.life -= dt
      w.tick -= dt
      if (w.tick <= 0) {
        w.tick = 0.22
        const ki = kCur++ % KMAX
        kPos[ki * 3] = w.pos.x + (Math.random() - 0.5) * 4
        kPos[ki * 3 + 1] = w.pos.y + 3
        kPos[ki * 3 + 2] = w.pos.z + (Math.random() - 0.5) * 4
        kVel[ki * 3] = (Math.random() - 0.5) * 4; kVel[ki * 3 + 1] = 14 + Math.random() * 8; kVel[ki * 3 + 2] = (Math.random() - 0.5) * 4
        kLife[ki] = 1.0; kSize[ki] = 16
        kCol[ki * 3] = 0.08; kCol[ki * 3 + 1] = 0.075; kCol[ki * 3 + 2] = 0.075
      }
      if (w.life <= 0) wrecks.splice(i, 1)
    }

    // 6. Step VFX Buffers (Tracers, Fireballs, Smoke, Shockwave Rings)
    let tc = 0
    for (let i = tracers.length - 1; i >= 0; i--) {
      const tr = tracers[i]
      tr.age += dt
      if (tr.age >= tr.maxAge) { tracers.splice(i, 1); continue }
      const f = tr.age / tr.maxAge
      const head = Math.min(1, f * 1.45)
      const tail = Math.max(0, head - 0.32)
      const ax = tr.start.x + (tr.end.x - tr.start.x) * tail
      const ay = tr.start.y + (tr.end.y - tr.start.y) * tail
      const az = tr.start.z + (tr.end.z - tr.start.z) * tail
      const bx = tr.start.x + (tr.end.x - tr.start.x) * head
      const by = tr.start.y + (tr.end.y - tr.start.y) * head
      const bz = tr.start.z + (tr.end.z - tr.start.z) * head
      const idx = tc * 6
      tPos[idx] = ax; tPos[idx + 1] = ay; tPos[idx + 2] = az
      tPos[idx + 3] = bx; tPos[idx + 4] = by; tPos[idx + 5] = bz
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
      ePos[i * 3] += eVel[i * 3] * dt
      ePos[i * 3 + 1] += eVel[i * 3 + 1] * dt
      ePos[i * 3 + 2] += eVel[i * 3 + 2] * dt
      eVel[i * 3 + 1] -= 20 * dt
      eSize[i] += dt * 12
    }
    eGeo.attributes.position.needsUpdate = true
    eGeo.attributes.aLife.needsUpdate = true
    eGeo.attributes.aSize.needsUpdate = true
    eGeo.attributes.aColor.needsUpdate = true

    for (let i = 0; i < KMAX; i++) {
      if (kLife[i] <= 0) continue
      kLife[i] = Math.max(0, kLife[i] - dt * 0.36)
      kPos[i * 3] += kVel[i * 3] * dt
      kPos[i * 3 + 1] += kVel[i * 3 + 1] * dt
      kPos[i * 3 + 2] += kVel[i * 3 + 2] * dt
      kSize[i] += dt * 11
    }
    kGeo.attributes.position.needsUpdate = true
    kGeo.attributes.aLife.needsUpdate = true
    kGeo.attributes.aSize.needsUpdate = true
    kGeo.attributes.aColor.needsUpdate = true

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
      s.total++
      s[u.type]++
    }
    for (const fl of flags) {
      if (fl.owner === 'blue') blue.flags++
      else if (fl.owner === 'red') red.flags++
    }
    return { blue, red, flags, dragonKills }
  }

  return { update, spawnUnit, spawnBatch, applyDragonFire, applyRoar, getStats, flags, units }
}

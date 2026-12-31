import * as THREE from 'three'
import { U } from './common.js'
import { LANDMARKS } from './geo.js'

const FIRE_VERT = /* glsl */ `
attribute float aLife;
attribute float aSize;
varying float vLife;
void main() {
  vLife = aLife;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 2.0);
  gl_PointSize = clamp(aSize * (560.0 / dist), 1.0, 140.0) * step(0.001, aLife);
}
`

const FIRE_FRAG = /* glsl */ `
uniform float uGold;
varying float vLife;
void main() {
  if (vLife <= 0.001) discard;
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(uv, uv);
  if (r2 > 1.0) discard;
  float soft = pow(1.0 - r2, 2.2);
  vec3 hot = mix(vec3(1.9, 1.15, 0.32), vec3(2.2, 1.75, 0.65), uGold);
  vec3 mid = mix(vec3(1.45, 0.32, 0.03), vec3(1.65, 0.85, 0.08), uGold);
  vec3 cool = vec3(0.42, 0.04, 0.01);
  vec3 col = mix(cool, mid, smoothstep(0.0, 0.52, vLife));
  col = mix(col, hot, smoothstep(0.58, 0.96, vLife) * soft);
  float alpha = soft * smoothstep(0.0, 0.22, vLife) * 0.68;
  gl_FragColor = vec4(col * alpha, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const BEAM_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vN, vV;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = normalize(mat3(modelMatrix) * normal);
  vV = normalize(cameraPosition - wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const BEAM_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
varying vec2 vUv;
varying vec3 vN, vV;
void main() {
  // Soft radial edge fade + vertical fade so beacon reads as a delicate warm golden aura, never a hard spike!
  float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.7);
  float vFade = smoothstep(0.0, 0.14, vUv.y) * pow(1.0 - vUv.y, 2.4);
  float a = edge * vFade * uAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const SPRAY_FRAG = /* glsl */ `
varying float vLife;
void main() {
  if (vLife <= 0.001) discard;
  vec2 uv = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(uv, uv);
  if (r2 > 1.0) discard;
  float soft = pow(1.0 - r2, 1.6);
  float a = soft * vLife * 0.52;
  gl_FragColor = vec4(vec3(0.92, 0.96, 1.0), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export function createEffects(scene) {
  const uGold = { value: 0 }

  // --- 1. VOLUMETRIC DRAGONFIRE PARTICLES ---
  const FMAX = 420
  const fPos = new Float32Array(FMAX * 3)
  const fVel = new Float32Array(FMAX * 3)
  const fLife = new Float32Array(FMAX)
  const fSize = new Float32Array(FMAX)
  const fGeo = new THREE.BufferGeometry()
  fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3))
  fGeo.setAttribute('aLife', new THREE.BufferAttribute(fLife, 1))
  fGeo.setAttribute('aSize', new THREE.BufferAttribute(fSize, 1))
  const fMat = new THREE.ShaderMaterial({
    uniforms: { uGold },
    vertexShader: FIRE_VERT,
    fragmentShader: FIRE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })
  const firePts = new THREE.Points(fGeo, fMat)
  firePts.frustumCulled = false
  firePts.renderOrder = 30
  scene.add(firePts)
  let fCursor = 0

  function spawnFire(origin, dir, baseVel, count = 8, sizeMul = 1.0) {
    for (let k = 0; k < count; k++) {
      const i = fCursor++ % FMAX
      // Stagger along jet axis so the fire forms a continuous roaring flame tongue!
      const along = (k / Math.max(1, count)) * 14.0
      const spread = 0.7 + along * 0.22
      fPos[i * 3] = origin.x + dir.x * along + (Math.random() - 0.5) * spread
      fPos[i * 3 + 1] = origin.y + dir.y * along + (Math.random() - 0.5) * spread
      fPos[i * 3 + 2] = origin.z + dir.z * along + (Math.random() - 0.5) * spread
      const spd = (95 + Math.random() * 52) * sizeMul
      fVel[i * 3] = baseVel.x * 0.65 + dir.x * spd + (Math.random() - 0.5) * 16
      fVel[i * 3 + 1] = baseVel.y * 0.65 + dir.y * spd + (Math.random() - 0.5) * 14
      fVel[i * 3 + 2] = baseVel.z * 0.65 + dir.z * spd + (Math.random() - 0.5) * 16
      fLife[i] = 0.72 + Math.random() * 0.28 - (along / 60)
      fSize[i] = (2.4 + Math.random() * 2.8 + along * 0.22) * sizeMul
    }
  }

  // --- 2. WATER-SKIM SPRAY & CLOUD VAPOR STREAKS ---
  const SMAX = 220
  const sPos = new Float32Array(SMAX * 3)
  const sVel = new Float32Array(SMAX * 3)
  const sLife = new Float32Array(SMAX)
  const sSize = new Float32Array(SMAX)
  const sGeo = new THREE.BufferGeometry()
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3))
  sGeo.setAttribute('aLife', new THREE.BufferAttribute(sLife, 1))
  sGeo.setAttribute('aSize', new THREE.BufferAttribute(sSize, 1))
  const sMat = new THREE.ShaderMaterial({
    vertexShader: FIRE_VERT,
    fragmentShader: SPRAY_FRAG,
    transparent: true,
    depthWrite: false,
  })
  const sprayPts = new THREE.Points(sGeo, sMat)
  sprayPts.frustumCulled = false
  sprayPts.renderOrder = 25
  scene.add(sprayPts)
  let sCursor = 0

  function spawnSpray(pos, vel, count = 3) {
    for (let k = 0; k < count; k++) {
      const i = sCursor++ % SMAX
      sPos[i * 3] = pos.x + (Math.random() - 0.5) * 18
      sPos[i * 3 + 1] = 0.8 + Math.random() * 2.2
      sPos[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 18
      sVel[i * 3] = vel.x * 0.25 + (Math.random() - 0.5) * 24
      sVel[i * 3 + 1] = 8 + Math.random() * 14
      sVel[i * 3 + 2] = vel.z * 0.25 + (Math.random() - 0.5) * 24
      sLife[i] = 0.75 + Math.random() * 0.25
      sSize[i] = 6.5 + Math.random() * 9.0
    }
  }

  // --- 3. WINGTIP CONDENSATION TRAILS ---
  const TLEN = 34
  const makeTrail = () => {
    const arr = new Float32Array(TLEN * 3)
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3))
    const mat = new THREE.LineBasicMaterial({ color: 0xeaf4ff, transparent: true, opacity: 0.0, depthWrite: false })
    const line = new THREE.Line(geo, mat)
    line.frustumCulled = false
    scene.add(line)
    return { arr, geo, mat, line, init: false }
  }
  const trails = [makeTrail(), makeTrail()]

  // --- 4. ROAR ACOUSTIC SHOCKWAVE ---
  const roarRing = new THREE.Mesh(
    new THREE.RingGeometry(1.5, 2.2, 36),
    new THREE.MeshBasicMaterial({
      color: 0xffd27a,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  roarRing.visible = false
  scene.add(roarRing)
  let roarAge = 9

  // --- 5. THE 7 MYTHIC FIRE BEACONS OF ISTANBUL + FLOATING SKY LANTERNS! ---
  const beacons = LANDMARKS.map((lm) => {
    const g = new THREE.Group()
    g.position.set(lm.x, lm.beaconY, lm.z)

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffcf6a,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    })
    const ring = new THREE.Mesh(new THREE.TorusGeometry(22, 1.15, 10, 36), ringMat)
    g.add(ring)

    const innerRing = new THREE.Mesh(
      new THREE.TorusGeometry(17.5, 0.45, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xffe8a8, transparent: true, opacity: 0.48 }),
    )
    g.add(innerRing)

    // Delicate, edge-softened vertical golden aura (never a harsh white spike!)
    const beamUniforms = {
      uColor: { value: new THREE.Color(1.0, 0.68, 0.22) },
      uAlpha: { value: 0.26 },
    }
    const beamMat = new THREE.ShaderMaterial({
      uniforms: beamUniforms,
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    })
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(8, 13, 135, 18, 1, true), beamMat)
    beam.position.y = 66
    g.add(beam)

    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xff9d2e,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const flame = new THREE.Mesh(new THREE.OctahedronGeometry(10, 1), flameMat)
    g.add(flame)

    scene.add(g)
    return { lm, g, ring, innerRing, ringMat, beam, beamUniforms, flame, flameMat, lit: false, litTime: 0 }
  })

  // Rising golden Istanbul sky-lanterns released whenever a beacon ignites!
  const LMAX = 240
  const lanterns = []
  const lanGeo = new THREE.CylinderGeometry(1.1, 0.85, 2.2, 6)
  const lanMat = new THREE.MeshBasicMaterial({ color: 0xffbe55 })
  const lanMesh = new THREE.InstancedMesh(lanGeo, lanMat, LMAX)
  lanMesh.count = 0
  lanMesh.frustumCulled = false
  scene.add(lanMesh)

  function spawnLanterns(cx, cy, cz, count = 32) {
    for (let i = 0; i < count; i++) {
      if (lanterns.length >= LMAX) lanterns.shift()
      lanterns.push({
        x: cx + (Math.random() - 0.5) * 90,
        y: cy + (Math.random() - 0.5) * 20,
        z: cz + (Math.random() - 0.5) * 90,
        vy: 5.5 + Math.random() * 6.5,
        ph: Math.random() * 6.28,
        amp: 3 + Math.random() * 5,
      })
    }
  }

  const m4 = new THREE.Matrix4()
  const vZero = new THREE.Vector3()
  const vUp = new THREE.Vector3(0, 1, 0)

  function update(dt, t, dragon, callbacks = {}) {
    const st = dragon.state
    uGold.value = st.goldMode ? 1 : 0

    // 1. Dragonfire emission & dynamic point light uniforms
    const muz = dragon.getMuzzleWorld()
    const fwd = dragon.getForward()
    if (st.breath > 0.25) {
      spawnFire(muz, fwd, st.vel, 5, 1.0 + st.goldMode * 0.35)
      U.uFirePos.value.copy(muz).addScaledVector(fwd, 28)
      U.uFireI.value = THREE.MathUtils.lerp(U.uFireI.value, 2.2 * st.breath, Math.min(1, dt * 14))
    } else {
      U.uFireI.value = THREE.MathUtils.lerp(U.uFireI.value, 0, Math.min(1, dt * 9))
    }

    // Step fire particles
    for (let i = 0; i < FMAX; i++) {
      if (fLife[i] <= 0) continue
      fLife[i] -= dt * 1.35
      if (fLife[i] < 0) fLife[i] = 0
      fPos[i * 3] += fVel[i * 3] * dt
      fPos[i * 3 + 1] += fVel[i * 3 + 1] * dt
      fPos[i * 3 + 2] += fVel[i * 3 + 2] * dt
      fVel[i * 3 + 1] += 14.0 * dt // Buoyant fire curl upward!
      fSize[i] += dt * 15.0
    }
    fGeo.attributes.position.needsUpdate = true
    fGeo.attributes.aLife.needsUpdate = true
    fGeo.attributes.aSize.needsUpdate = true

    // 2. Water-skim crystalline spray!
    if (st.skimmingWater || (st.pos.y < 24 && st.flapPulse > 0.35)) {
      spawnSpray(st.pos, st.vel, st.flapPulse > 0.35 ? 6 : 3)
    }
    for (let i = 0; i < SMAX; i++) {
      if (sLife[i] <= 0) continue
      sLife[i] -= dt * 1.05
      if (sLife[i] < 0) sLife[i] = 0
      sPos[i * 3] += sVel[i * 3] * dt
      sPos[i * 3 + 1] += sVel[i * 3 + 1] * dt
      sPos[i * 3 + 2] += sVel[i * 3 + 2] * dt
      sVel[i * 3 + 1] -= 18.0 * dt
      sSize[i] += dt * 10.0
    }
    sGeo.attributes.position.needsUpdate = true
    sGeo.attributes.aLife.needsUpdate = true
    sGeo.attributes.aSize.needsUpdate = true

    // 3. Wingtip aerodynamic condensation trails during dives & hard banks
    const tips = dragon.getWingTips()
    const trailAlpha = THREE.MathUtils.clamp(
      Math.max((st.speed - 78) / 48, (st.gLoad - 1.38) * 1.1) * 0.45,
      0,
      0.48,
    )
    for (let k = 0; k < 2; k++) {
      const tr = trails[k]
      const tp = tips[k]
      if (!tr.init) {
        for (let i = 0; i < TLEN; i++) {
          tr.arr[i * 3] = tp.x
          tr.arr[i * 3 + 1] = tp.y
          tr.arr[i * 3 + 2] = tp.z
        }
        tr.init = true
      } else {
        for (let i = TLEN - 1; i > 0; i--) {
          tr.arr[i * 3] = tr.arr[(i - 1) * 3]
          tr.arr[i * 3 + 1] = tr.arr[(i - 1) * 3 + 1]
          tr.arr[i * 3 + 2] = tr.arr[(i - 1) * 3 + 2]
        }
        tr.arr[0] = tp.x
        tr.arr[1] = tp.y
        tr.arr[2] = tp.z
      }
      tr.geo.attributes.position.needsUpdate = true
      tr.mat.opacity += (trailAlpha - tr.mat.opacity) * Math.min(1, dt * 6)
    }

    // 4. Roar shockwave ring
    if (roarAge < 1.2) {
      roarAge += dt
      const f = roarAge / 1.2
      roarRing.visible = true
      roarRing.scale.setScalar(1 + f * 38)
      roarRing.material.opacity = (1 - f) * (1 - f) * 0.72
    } else {
      roarRing.visible = false
    }

    // 5. Update the 7 Ancient Fire Beacons of Istanbul + check ignition!
    let litCount = 0
    for (const b of beacons) {
      b.ring.rotation.y = t * 0.85
      b.innerRing.rotation.x = t * 1.35
      b.innerRing.rotation.z = t * 0.65
      if (!b.lit) {
        const dDragon = st.pos.distanceTo(b.g.position)
        const dFire = st.breath > 0.2 ? U.uFirePos.value.distanceTo(b.g.position) : 9999
        if (dDragon < 54 || dFire < 78) {
          b.lit = true
          b.litTime = t
          b.ringMat.color.setHex(0x4effb8)
          b.beamUniforms.uColor.value.setRGB(1.0, 0.56, 0.14)
          b.beamUniforms.uAlpha.value = 0.42
          b.flameMat.opacity = 0.92
          // Celebratory burst of golden fire & floating Istanbul sky-lanterns!
          spawnFire(b.g.position, vUp, vZero, 24, 1.5)
          spawnLanterns(b.g.position.x, b.g.position.y + 8, b.g.position.z, 34)
          const totalLit = beacons.filter((x) => x.lit).length
          if (totalLit === beacons.length) {
            st.goldMode = 1
            spawnLanterns(st.pos.x, st.pos.y, st.pos.z, 70)
          }
          callbacks.onBeaconLit?.(b.lm, totalLit, beacons.length)
        }
      } else {
        litCount++
        b.flame.rotation.y = t * 2.4
        b.flame.scale.setScalar(1.0 + 0.18 * Math.sin(t * 7.5 + b.litTime))
        b.beamUniforms.uAlpha.value = 0.24 + 0.10 * Math.sin(t * 3.0)
      }
    }

    // Step drifting sky-lanterns
    for (let i = 0; i < lanterns.length; i++) {
      const ln = lanterns[i]
      ln.y += ln.vy * dt
      ln.x += Math.sin(t * 0.8 + ln.ph) * ln.amp * dt
      ln.z += Math.cos(t * 0.65 + ln.ph) * ln.amp * dt
      if (ln.y > 950) ln.y = 45
      m4.makeTranslation(ln.x, ln.y, ln.z)
      lanMesh.setMatrixAt(i, m4)
    }
    lanMesh.count = lanterns.length
    if (lanterns.length > 0) lanMesh.instanceMatrix.needsUpdate = true

    return litCount
  }

  function triggerRoarWave(origin, quat) {
    roarAge = 0
    roarRing.position.copy(origin)
    roarRing.quaternion.copy(quat)
  }

  function getNearestUnlit(pos) {
    let best = null, bestD = Infinity
    for (const b of beacons) {
      if (b.lit) continue
      const d = pos.distanceTo(b.g.position)
      if (d < bestD) { bestD = d; best = b.lm }
    }
    return { landmark: best, dist: bestD }
  }

  return { update, triggerRoarWave, getNearestUnlit, beacons }
}

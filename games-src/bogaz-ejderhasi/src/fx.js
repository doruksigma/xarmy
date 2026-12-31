import * as THREE from 'three'
import { U } from './common.js'

const FIRE_VERT = /* glsl */ `
attribute float aLife;
attribute float aSize;
varying float vLife;
void main() {
  vLife = aLife;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 2.0);
  gl_PointSize = clamp(aSize * (580.0 / dist), 1.0, 165.0) * step(0.001, aLife);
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
  float soft = pow(1.0 - r2, 2.1);
  vec3 hot = mix(vec3(2.8, 1.65, 0.45), vec3(3.2, 2.4, 0.85), uGold);
  vec3 mid = mix(vec3(1.85, 0.38, 0.04), vec3(2.1, 1.05, 0.10), uGold);
  vec3 cool = vec3(0.45, 0.04, 0.01);
  vec3 col = mix(cool, mid, smoothstep(0.0, 0.52, vLife));
  col = mix(col, hot, smoothstep(0.56, 0.96, vLife) * soft);
  float alpha = soft * smoothstep(0.0, 0.22, vLife) * 0.72;
  gl_FragColor = vec4(col * alpha, alpha);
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
  float a = soft * vLife * 0.55;
  gl_FragColor = vec4(vec3(0.92, 0.96, 1.0), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export function createEffects(scene) {
  const uGold = { value: 0 }

  // 1. Volumetric Roaring Dragonfire Jet (HDR Bloom-ready!)
  const FMAX = 480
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

  function spawnFire(origin, dir, baseVel, count = 10, sizeMul = 1.0) {
    for (let k = 0; k < count; k++) {
      const i = fCursor++ % FMAX
      const along = (k / Math.max(1, count)) * 18.0
      const spread = 0.8 + along * 0.24
      fPos[i * 3] = origin.x + dir.x * along + (Math.random() - 0.5) * spread
      fPos[i * 3 + 1] = origin.y + dir.y * along + (Math.random() - 0.5) * spread
      fPos[i * 3 + 2] = origin.z + dir.z * along + (Math.random() - 0.5) * spread
      const spd = (115 + Math.random() * 62) * sizeMul
      fVel[i * 3] = baseVel.x * 0.65 + dir.x * spd + (Math.random() - 0.5) * 18
      fVel[i * 3 + 1] = baseVel.y * 0.65 + dir.y * spd + (Math.random() - 0.5) * 16
      fVel[i * 3 + 2] = baseVel.z * 0.65 + dir.z * spd + (Math.random() - 0.5) * 18
      fLife[i] = 0.78 + Math.random() * 0.22 - along / 75
      fSize[i] = (2.8 + Math.random() * 3.2 + along * 0.26) * sizeMul
    }
  }

  // 2. Bosphorus Water-Skim Spray
  const SMAX = 220
  const sPos = new Float32Array(SMAX * 3), sVel = new Float32Array(SMAX * 3)
  const sLife = new Float32Array(SMAX), sSize = new Float32Array(SMAX)
  const sGeo = new THREE.BufferGeometry()
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3))
  sGeo.setAttribute('aLife', new THREE.BufferAttribute(sLife, 1))
  sGeo.setAttribute('aSize', new THREE.BufferAttribute(sSize, 1))
  const sprayPts = new THREE.Points(
    sGeo,
    new THREE.ShaderMaterial({ vertexShader: FIRE_VERT, fragmentShader: SPRAY_FRAG, transparent: true, depthWrite: false }),
  )
  sprayPts.frustumCulled = false
  sprayPts.renderOrder = 25
  scene.add(sprayPts)
  let sCursor = 0

  function spawnSpray(pos, vel, count = 4) {
    for (let k = 0; k < count; k++) {
      const i = sCursor++ % SMAX
      sPos[i * 3] = pos.x + (Math.random() - 0.5) * 20
      sPos[i * 3 + 1] = 0.8 + Math.random() * 2.2
      sPos[i * 3 + 2] = pos.z + (Math.random() - 0.5) * 20
      sVel[i * 3] = vel.x * 0.25 + (Math.random() - 0.5) * 24
      sVel[i * 3 + 1] = 9 + Math.random() * 14
      sVel[i * 3 + 2] = vel.z * 0.25 + (Math.random() - 0.5) * 24
      sLife[i] = 0.78 + Math.random() * 0.22
      sSize[i] = 7.0 + Math.random() * 9.5
    }
  }

  // 3. Wingtip Condensation Trails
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

  // 4. Roar Shockwave Ring
  const roarRing = new THREE.Mesh(
    new THREE.RingGeometry(1.6, 2.5, 40),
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

  function update(dt, dragon) {
    const st = dragon.state
    uGold.value = st.goldMode ? 1 : 0

    const muz = dragon.getMuzzleWorld()
    const fwd = dragon.getForward()
    if (st.breath > 0.22) {
      spawnFire(muz, fwd, st.vel, 10, 1.0 + st.goldMode * 0.3)
      U.uFirePos.value.copy(muz).addScaledVector(fwd, 32)
      U.uFireI.value = THREE.MathUtils.lerp(U.uFireI.value, 2.6 * st.breath, Math.min(1, dt * 14))
    } else {
      U.uFireI.value = THREE.MathUtils.lerp(U.uFireI.value, 0, Math.min(1, dt * 9))
    }

    for (let i = 0; i < FMAX; i++) {
      if (fLife[i] <= 0) continue
      fLife[i] = Math.max(0, fLife[i] - dt * 1.25)
      fPos[i * 3] += fVel[i * 3] * dt
      fPos[i * 3 + 1] += fVel[i * 3 + 1] * dt
      fPos[i * 3 + 2] += fVel[i * 3 + 2] * dt
      fVel[i * 3 + 1] += 13.0 * dt
      fSize[i] += dt * 16.0
    }
    fGeo.attributes.position.needsUpdate = true
    fGeo.attributes.aLife.needsUpdate = true
    fGeo.attributes.aSize.needsUpdate = true

    if (st.skimmingWater || (st.pos.y < 24 && st.flapPulse > 0.35)) {
      spawnSpray(st.pos, st.vel, st.flapPulse > 0.35 ? 6 : 3)
    }
    for (let i = 0; i < SMAX; i++) {
      if (sLife[i] <= 0) continue
      sLife[i] = Math.max(0, sLife[i] - dt * 1.05)
      sPos[i * 3] += sVel[i * 3] * dt
      sPos[i * 3 + 1] += sVel[i * 3 + 1] * dt
      sPos[i * 3 + 2] += sVel[i * 3 + 2] * dt
      sVel[i * 3 + 1] -= 18.0 * dt
      sSize[i] += dt * 10.0
    }
    sGeo.attributes.position.needsUpdate = true
    sGeo.attributes.aLife.needsUpdate = true
    sGeo.attributes.aSize.needsUpdate = true

    const tips = dragon.getWingTips()
    const trailAlpha = THREE.MathUtils.clamp(
      Math.max((st.speed - 82) / 50, (st.gLoad - 1.38) * 1.1) * 0.48,
      0,
      0.52,
    )
    for (let k = 0; k < 2; k++) {
      const tr = trails[k]
      const tp = tips[k]
      if (!tr.init) {
        for (let i = 0; i < TLEN; i++) {
          tr.arr[i * 3] = tp.x; tr.arr[i * 3 + 1] = tp.y; tr.arr[i * 3 + 2] = tp.z
        }
        tr.init = true
      } else {
        for (let i = TLEN - 1; i > 0; i--) {
          tr.arr[i * 3] = tr.arr[(i - 1) * 3]
          tr.arr[i * 3 + 1] = tr.arr[(i - 1) * 3 + 1]
          tr.arr[i * 3 + 2] = tr.arr[(i - 1) * 3 + 2]
        }
        tr.arr[0] = tp.x; tr.arr[1] = tp.y; tr.arr[2] = tp.z
      }
      tr.geo.attributes.position.needsUpdate = true
      tr.mat.opacity += (trailAlpha - tr.mat.opacity) * Math.min(1, dt * 6)
    }

    if (roarAge < 1.2) {
      roarAge += dt
      const f = roarAge / 1.2
      roarRing.visible = true
      roarRing.scale.setScalar(1 + f * 48)
      roarRing.material.opacity = (1 - f) * (1 - f) * 0.78
    } else {
      roarRing.visible = false
    }
  }

  function triggerRoarWave(origin, quat) {
    roarAge = 0
    roarRing.position.copy(origin)
    roarRing.quaternion.copy(quat)
  }

  return { update, triggerRoarWave }
}

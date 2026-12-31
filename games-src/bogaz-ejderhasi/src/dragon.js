import * as THREE from 'three'
import { U, GLSL_COMMON } from './common.js'
import { terrainHeight, BRIDGE1, BRIDGE2 } from './geo.js'
import { clonePart } from './assets.js'

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)

// Translucent leathery dragon wing membrane with real backlit Subsurface Scattering (SSS)!
const WING_VERT = /* glsl */ `
varying vec3 vW, vN;
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`
const WING_FRAG =
  GLSL_COMMON +
  /* glsl */ `
uniform float uBreathGlow, uGoldMode;
varying vec3 vW, vN;
varying vec2 vUv;

void main() {
  vec3 N = normalize(gl_FrontFacing ? vN : -vN);
  vec3 V = normalize(cameraPosition - vW);
  vec3 L = normalize(uSunDir);

  float panelX = fract(vUv.x * 4.0);
  float boneMask = smoothstep(0.08, 0.0, min(panelX, 1.0 - panelX)) + smoothstep(0.16, 0.0, vUv.y);
  float veins = smoothstep(0.64, 0.90, vnoise(vUv * vec2(18.0, 26.0)) * 0.65 + vnoise(vUv * vec2(42.0, 56.0)) * 0.35);
  float thinness = clamp((1.0 - boneMask * 0.85) * (0.45 + 0.55 * vUv.y) * (1.0 - veins * 0.45), 0.08, 1.0);

  vec3 darkMem = mix(vec3(0.11, 0.024, 0.020), vec3(0.24, 0.052, 0.028), thinness);
  vec3 boneCol = vec3(0.045, 0.032, 0.030);
  if (uGoldMode > 0.01) darkMem = mix(darkMem, vec3(0.48, 0.25, 0.04), uGoldMode * 0.78);
  vec3 alb = mix(darkMem, boneCol, clamp(boneMask * 0.85, 0.0, 1.0));

  float sh = cloudShadow(vW);
  vec3 col = shadeLit(alb, N, vW, 0.26, 0.56, sh);

  // Photorealistic backlit Subsurface Scattering (sunlight glows warm ruby-amber through stretched wings!)
  float backScatter = pow(clamp(dot(V, -L + N * 0.22), 0.0, 1.0), 2.8);
  float wrapSun = clamp(dot(-N, L) * 0.65 + 0.35, 0.0, 1.0);
  vec3 sssTint = mix(vec3(1.15, 0.24, 0.05), vec3(1.35, 0.72, 0.14), uGoldMode);
  col += sssTint * uSunColor * (backScatter * 1.35 + wrapSun * 0.38) * thinness * sh * (1.0 - uNight * 0.85);

  // Distance-attenuated warm molten fire bounce along inner wing edge while breathing fire
  if (uFireI > 0.01) {
    float fFall = exp(-length(vW - uFirePos) * 0.046);
    col += vec3(0.95, 0.24, 0.03) * uFireI * thinness * fFall * 0.55;
  }

  gl_FragColor = vec4(haze(col, vW), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

// Generate high-res procedural dragon-scale normal/bump map for Blender's sculpted PBR DragonScale mesh!
function makeScaleNormalMap() {
  const N = 256
  const c = document.createElement('canvas')
  c.width = c.height = N
  const g = c.getContext('2d')
  const img = g.createImageData(N, N)
  const d = img.data
  const H = new Float32Array(N * N)
  const cells = 18
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const fy = (y / N) * cells
      const row = Math.floor(fy)
      const fx = (x / N) * cells + (row % 2) * 0.5
      const u = (fx - Math.floor(fx)) - 0.5
      const v = (fy - row) - 0.5
      const dist = Math.hypot(u * 1.15, v * 0.92)
      H[y * N + x] = Math.max(0, 1 - dist * 1.85) ** 1.35
    }
  }
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const l = H[y * N + ((x - 1 + N) % N)]
      const r = H[y * N + ((x + 1) % N)]
      const t = H[((y - 1 + N) % N) * N + x]
      const b = H[((y + 1) % N) * N + x]
      const nx = (l - r) * 2.4, ny = (t - b) * 2.4, nz = 1.0
      const inv = 1 / Math.hypot(nx, ny, nz)
      const i = (y * N + x) * 4
      d[i] = Math.round((nx * inv * 0.5 + 0.5) * 255)
      d[i + 1] = Math.round((ny * inv * 0.5 + 0.5) * 255)
      d[i + 2] = Math.round((nz * inv * 0.5 + 0.5) * 255)
      d[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  const tex = new THREE.CanvasTexture(c)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(3, 3)
  return tex
}

export function createDragon(scene, renderer, dragonPack) {
  const uBreathGlow = { value: 0 }
  const uGoldMode = { value: 0 }
  const scaleNormal = makeScaleNormalMap()

  const wingMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uBreathGlow, uGoldMode },
    vertexShader: WING_VERT,
    fragmentShader: WING_FRAG,
    side: THREE.DoubleSide,
  })

  // Track PBR materials for dynamic molten-ember throat glow & golden dragon aura
  const scaleMats = []
  const mawMats = []
  function getPart(name) {
    const obj = clonePart(dragonPack, name, { shadow: false, envIntensity: 0.95 })
    obj.traverse((c) => {
      if (!c.isMesh) return
      const arr = Array.isArray(c.material) ? c.material : [c.material]
      for (const m of arr) {
        if (m.name === 'DragonScale') {
          m.color.setRGB(0.025, 0.022, 0.028)
          m.normalMap = scaleNormal
          m.normalScale = new THREE.Vector2(1.05, 1.05)
          m.roughness = 0.36
          m.metalness = 0.24
          scaleMats.push(m)
        } else if (m.name === 'DragonBelly') {
          m.color.setRGB(0.28, 0.12, 0.045)
          m.normalMap = scaleNormal
          m.normalScale = new THREE.Vector2(0.55, 0.55)
          m.roughness = 0.34
          m.metalness = 0.52
        } else if (m.name === 'DragonMaw') {
          mawMats.push(m)
        }
      }
    })
    return obj
  }

  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)
  scene.add(root)

  // --- 1. BLENDER SCULPTED TORSO & LEGS ---
  body.add(getPart('Torso'))

  const legs = []
  for (const [side, suf] of [[-1, 'L'], [1, 'R']]) {
    const leg = new THREE.Group()
    leg.position.set(side * 1.15, -0.45, 2.05)
    leg.add(getPart(`Leg_${suf}`))
    body.add(leg)
    legs.push(leg)
  }

  // --- 2. BLENDER ARTICULATED 5-SEGMENT NECK + SCULPTED HORNED HEAD & JAW ---
  const neckSegs = []
  let neckParent = body
  for (let i = 0; i < 5; i++) {
    const g = new THREE.Group()
    g.position.set(0, i === 0 ? 0.36 : 0.08, i === 0 ? -2.75 : -0.96)
    g.add(getPart(`Neck_${i}`))
    neckParent.add(g)
    neckSegs.push(g)
    neckParent = g
  }

  const head = new THREE.Group()
  head.position.set(0, 0.08, -0.96)
  head.add(getPart('Head'))
  neckParent.add(head)

  const jaw = new THREE.Group()
  jaw.position.set(0, -0.22, -0.35)
  jaw.add(getPart('Jaw'))
  head.add(jaw)

  const muzzle = new THREE.Object3D()
  muzzle.position.set(0, -0.05, -3.1)
  head.add(muzzle)

  // --- 3. BLENDER ARTICULATED 10-SEGMENT WHIPPING TAIL + SPADE FIN ---
  const tailSegs = []
  let tailParent = body
  for (let i = 0; i < 10; i++) {
    const g = new THREE.Group()
    g.position.set(0, i === 0 ? -0.05 : 0, i === 0 ? 3.05 : 1.12)
    g.add(getPart(`Tail_${i}`))
    tailParent.add(g)
    tailSegs.push(g)
    tailParent = g
  }

  // --- 4. BLENDER SCULPTED WING BONES + LIVE DYNAMIC SSS MEMBRANE ---
  const wings = []
  const tipTrackers = []
  const fingerSpecs = [
    { len: 9.4, yaw: -0.04 },
    { len: 8.6, yaw: 0.42 },
    { len: 7.3, yaw: 0.92 },
    { len: 5.4, yaw: 1.48 },
  ]

  for (const [side, suf] of [[-1, 'L'], [1, 'R']]) {
    const shoulder = new THREE.Group()
    shoulder.position.set(side * 1.25, 0.58, -0.88)
    shoulder.add(getPart(`WingArm_${suf}`))
    body.add(shoulder)

    const elbow = new THREE.Group()
    elbow.position.set(side * 4.2, 0, 0)
    elbow.add(getPart(`WingFore_${suf}`))
    shoulder.add(elbow)

    const wrist = new THREE.Group()
    wrist.position.set(side * 5.5, 0, 0)
    wrist.add(getPart(`WingWrist_${suf}`))
    elbow.add(wrist)

    const fingers = []
    const fingerTips = []
    for (let fi = 0; fi < fingerSpecs.length; fi++) {
      const fs = fingerSpecs[fi]
      const fg = new THREE.Group()
      fg.rotation.y = -side * fs.yaw
      fg.add(getPart(`WingFinger_${suf}_${fi}`))
      const tip = new THREE.Object3D()
      tip.position.set(side * fs.len, -0.14, 0.45 * (fi + 0.6))
      fg.add(tip)
      wrist.add(fg)
      fingers.push(fg)
      fingerTips.push(tip)
    }
    tipTrackers.push(fingerTips[0])

    // Dynamically-deforming scalloped curved wing membrane anchored onto Blender wing bones!
    const PANELS = 4, SU = 5, SV = 5
    const vpp = (SU + 1) * (SV + 1)
    const posArr = new Float32Array(PANELS * vpp * 3)
    const uvArr = new Float32Array(PANELS * vpp * 2)
    const indices = []
    for (let p = 0; p < PANELS; p++) {
      const baseV = p * vpp
      for (let iv = 0; iv <= SV; iv++) {
        for (let iu = 0; iu <= SU; iu++) {
          const vi = baseV + iv * (SU + 1) + iu
          uvArr[vi * 2] = (p + iu / SU) / PANELS
          uvArr[vi * 2 + 1] = iv / SV
          if (iu < SU && iv < SV) {
            const a = vi, b = vi + 1, c = vi + (SU + 1), d = c + 1
            if (side > 0) indices.push(a, c, b, b, c, d)
            else indices.push(a, b, c, b, d, c)
          }
        }
      }
    }
    const memGeo = new THREE.BufferGeometry()
    memGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3))
    memGeo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2))
    memGeo.setIndex(indices)
    const memMesh = new THREE.Mesh(memGeo, wingMat)
    memMesh.frustumCulled = false
    body.add(memMesh)

    wings.push({ side, shoulder, elbow, wrist, fingers, fingerTips, memGeo, posArr })
  }

  const invBody = new THREE.Matrix4()
  const vS = new THREE.Vector3(), vE = new THREE.Vector3(), vW = new THREE.Vector3()
  const vTips = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  const vFlank = new THREE.Vector3(), vA = new THREE.Vector3(), vP = new THREE.Vector3()
  const vTop0 = new THREE.Vector3(), vTop1 = new THREE.Vector3()

  function updateMembranes(camber) {
    root.updateMatrixWorld(true)
    invBody.copy(body.matrixWorld).invert()

    for (const w of wings) {
      w.shoulder.getWorldPosition(vS).applyMatrix4(invBody)
      w.elbow.getWorldPosition(vE).applyMatrix4(invBody)
      w.wrist.getWorldPosition(vW).applyMatrix4(invBody)
      for (let i = 0; i < 4; i++) w.fingerTips[i].getWorldPosition(vTips[i]).applyMatrix4(invBody)
      vFlank.set(w.side * 0.92, -0.06, 2.95)

      const panels = [
        { topA: vS, topB: vW, topMid: vE, botA: vFlank, botB: vTips[3], scallop: 1.05 },
        { topA: vW, topB: vW, topMid: null, botA: vTips[3], botB: vTips[2], scallop: 0.78 },
        { topA: vW, topB: vW, topMid: null, botA: vTips[2], botB: vTips[1], scallop: 0.65 },
        { topA: vW, topB: vTips[0], topMid: null, botA: vTips[1], botB: vTips[0], scallop: 0.48 },
      ]
      const arr = w.posArr
      const SU = 5, SV = 5, vpp = 36
      for (let p = 0; p < 4; p++) {
        const pn = panels[p]
        const base = p * vpp
        for (let iv = 0; iv <= SV; iv++) {
          const tv = iv / SV
          for (let iu = 0; iu <= SU; iu++) {
            const tu = iu / SU
            if (pn.topMid) {
              const om = 1 - tu
              vTop0.set(
                om * om * pn.topA.x + 2 * om * tu * pn.topMid.x + tu * tu * pn.topB.x,
                om * om * pn.topA.y + 2 * om * tu * pn.topMid.y + tu * tu * pn.topB.y,
                om * om * pn.topA.z + 2 * om * tu * pn.topMid.z + tu * tu * pn.topB.z,
              )
            } else {
              vTop0.lerpVectors(pn.topA, pn.topB, tu)
            }
            vTop1.lerpVectors(pn.botA, pn.botB, tu)
            const sc = 4 * tu * (1 - tu) * pn.scallop
            vA.subVectors(vTop0, vTop1)
            const al = vA.length()
            if (al > 0.01) vTop1.addScaledVector(vA, (sc / al) * 0.85)

            vP.lerpVectors(vTop0, vTop1, tv)
            const billow = Math.sin(tv * Math.PI) * (0.35 + 0.65 * Math.sin(tu * Math.PI)) * camber
            vP.y += billow

            const idx = (base + iv * (SU + 1) + iu) * 3
            arr[idx] = vP.x
            arr[idx + 1] = vP.y
            arr[idx + 2] = vP.z
          }
        }
      }
      w.memGeo.attributes.position.needsUpdate = true
      w.memGeo.computeVertexNormals()
    }
  }

  // --- REAL-TIME DRAGON SHADOW PROJECTOR ---
  const shadowRT = new THREE.WebGLRenderTarget(256, 256, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  })
  U.uShadowMap.value = shadowRT.texture
  const shadowCam = new THREE.OrthographicCamera(-28, 28, 28, -28, 1, 3800)
  const shadowScene = new THREE.Scene()
  const shadowWhite = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  const shadowBg = new THREE.Color(0x000000)
  const prevClr = new THREE.Color()

  function renderShadow() {
    const L = U.uSunDir.value
    if (L.y < 0.04) return
    shadowCam.position.copy(state.pos).addScaledVector(L, 900)
    shadowCam.lookAt(state.pos)
    shadowCam.updateMatrixWorld()
    U.uShadowMatrix.value.multiplyMatrices(shadowCam.projectionMatrix, shadowCam.matrixWorldInverse)

    const prevTarget = renderer.getRenderTarget()
    renderer.getClearColor(prevClr)
    const prevAlpha = renderer.getClearAlpha()
    const prevParent = root.parent
    const prevOverride = shadowScene.overrideMaterial

    shadowScene.add(root)
    shadowScene.overrideMaterial = shadowWhite
    renderer.setRenderTarget(shadowRT)
    renderer.setClearColor(shadowBg, 1)
    renderer.clear()
    renderer.render(shadowScene, shadowCam)

    shadowScene.overrideMaterial = prevOverride
    if (prevParent) prevParent.add(root)
    renderer.setRenderTarget(prevTarget)
    renderer.setClearColor(prevClr, prevAlpha)
  }

  // --- WEIGHTED AERODYNAMIC FLIGHT STATE (UNLIMITED ALTITUDE UP TO 3600m!) ---
  const state = {
    pos: new THREE.Vector3(140, 155, 1680), // Overlooking 15 Temmuz Bridge clash & Golden Horn!
    vel: new THREE.Vector3(0, 0, -68),
    yaw: 0.04,
    pitch: -0.04,
    roll: 0,
    yawRate: 0,
    pitchRate: 0,
    rollRate: 0,
    speed: 68,
    stamina: 1.0,
    flapPhase: 0,
    flapping: false,
    flapQueued: false,
    flapPulse: 0,
    downstrokeFired: false,
    bodyHeave: 0,
    bodyHeaveVel: 0,
    tuck: 0,
    flare: 0,
    jawOpen: 0,
    breath: 0,
    roar: 0,
    goldMode: 0,
    gLoad: 1.0,
    altitude: 155,
    groundClearance: 155,
    skimmingWater: false,
    underBridgeCooldown: 0,
    tailYawHist: new Float32Array(12),
    tailPitchHist: new Float32Array(12),
    histAccum: 0,
  }

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3()
  const euler = new THREE.Euler(0, 0, 0, 'YXZ')
  const tipWorldL = new THREE.Vector3(), tipWorldR = new THREE.Vector3(), muzzleWorld = new THREE.Vector3()

  function triggerFlap() {
    if (!state.flapping) {
      state.flapping = true
      state.flapPhase = 0
      state.downstrokeFired = false
    } else if (state.flapPhase > 0.52) {
      state.flapQueued = true
    }
  }

  function update(dt, input, callbacks = {}) {
    dt = Math.min(dt, 0.05)

    const wantDive = !!input.dive
    const wantFlare = !!input.flare
    const wantFlap = !!input.flap

    const targetRoll = clamp(-input.turn * 1.12, -1.22, 1.22)
    state.rollRate += (targetRoll - state.roll) * 5.5 * dt - state.rollRate * 4.0 * dt
    state.roll = clamp(state.roll + state.rollRate * dt, -1.32, 1.32)

    // Smooth responsive pitch allowing steep climbs straight up through & above the clouds!
    const targetPitch = clamp(input.pitch * 1.02 - (wantDive ? 0.34 : 0), -1.12, 1.08)
    state.pitchRate += (targetPitch - state.pitch) * 4.8 * dt - state.pitchRate * 3.8 * dt
    if (state.speed < 28 && state.pitch > 0.28) {
      state.pitchRate -= (28 - state.speed) * 0.035 * dt
    }
    state.pitch = clamp(state.pitch + state.pitchRate * dt, -1.18, 1.12)

    const speedFactor = clamp(state.speed / 60, 0.55, 1.4)
    const targetYawRate = Math.sin(state.roll) * 1.18 * speedFactor - input.turn * 0.22
    state.yawRate += (targetYawRate - state.yawRate) * Math.min(1, dt * 4.6)
    state.yaw += state.yawRate * dt

    const diveSpeedNorm = clamp((state.speed - 82) / 60, 0, 1)
    const targetTuck = wantDive ? 1.0 : diveSpeedNorm * 0.52 * clamp(-state.pitch * 2.0, 0, 1)
    state.tuck += (targetTuck - state.tuck) * Math.min(1, dt * 5.2)
    state.flare += ((wantFlare ? 1 : 0) - state.flare) * Math.min(1, dt * 5.8)

    // Coupled heavy wingbeat cycle
    const needAutoFlap = !wantDive && !wantFlare && (state.speed < 48 || state.pitch > 0.22)
    if ((wantFlap || needAutoFlap) && state.stamina > 0.04) {
      if (!state.flapping) {
        state.flapping = true
        state.flapPhase = 0
        state.downstrokeFired = false
      } else if (state.flapPhase > 0.62) {
        state.flapQueued = true
      }
    }

    let flapThrust = 0, flapLift = 0
    let wingAngle = 0.06, elbowFold = 0.14, wristFold = 0.10, wingSweep = 0.06, camber = 0.34

    if (state.flapping) {
      const strokeRate = wantFlap ? 1.22 : 1.0
      state.flapPhase += dt * strokeRate
      const ph = state.flapPhase

      if (ph < 0.42) {
        const u = ph / 0.42
        const s = u * u * (3 - 2 * u)
        wingAngle = THREE.MathUtils.lerp(-0.18, 0.94, s)
        elbowFold = THREE.MathUtils.lerp(0.12, 0.72, Math.sin(u * Math.PI))
        wristFold = THREE.MathUtils.lerp(0.08, 0.55, Math.sin(u * Math.PI))
        wingSweep = THREE.MathUtils.lerp(0.14, -0.22, s)
        camber = -0.26 * Math.sin(u * Math.PI)
        state.bodyHeaveVel -= 5.0 * dt
      } else if (ph < 0.88) {
        const d = (ph - 0.42) / 0.46
        const power = Math.sin(d * Math.PI)
        const s = 1 - Math.cos(d * Math.PI * 0.5)
        wingAngle = THREE.MathUtils.lerp(0.94, -0.78, s)
        elbowFold = THREE.MathUtils.lerp(0.26, -0.06, power)
        wristFold = THREE.MathUtils.lerp(0.22, -0.10, power)
        wingSweep = THREE.MathUtils.lerp(-0.22, 0.28, s)
        camber = 0.98 * power

        const strength = wantFlap ? 1.15 : 0.70
        flapThrust = 42.0 * power * strength
        flapLift = 34.0 * power * strength
        state.bodyHeaveVel += 15.5 * power * strength * dt
        state.flapPulse = Math.max(state.flapPulse, power * Math.min(1, strength))
        if (wantFlap) state.stamina = Math.max(0.12, state.stamina - 0.085 * dt)

        if (!state.downstrokeFired && d > 0.18) {
          state.downstrokeFired = true
          callbacks.onWingbeat?.(Math.min(1, strength), state.pos.y)
        }
      } else if (ph < 1.0) {
        const r = (ph - 0.88) / 0.12
        wingAngle = THREE.MathUtils.lerp(-0.78, 0.06, r)
        elbowFold = THREE.MathUtils.lerp(0.02, 0.14, r)
        wristFold = THREE.MathUtils.lerp(0.0, 0.10, r)
        wingSweep = THREE.MathUtils.lerp(0.28, 0.06, r)
        camber = THREE.MathUtils.lerp(0.15, 0.34, r)
      } else {
        if (state.flapQueued && state.stamina > 0.05) {
          state.flapPhase = 0
          state.flapQueued = false
          state.downstrokeFired = false
        } else {
          state.flapping = false
          state.flapPhase = 0
          state.flapQueued = false
        }
      }
    } else {
      state.stamina = Math.min(1.0, state.stamina + (0.28 + state.tuck * 0.18) * dt)
      const breeze = Math.sin(U.uTime.value * 2.4) * 0.028
      const gFlex = clamp((state.gLoad - 1) * 0.18, -0.1, 0.32)
      wingAngle = 0.08 + breeze + gFlex - state.tuck * 0.18 + state.flare * 0.34
      elbowFold = 0.12 + state.tuck * 0.78 - state.flare * 0.10
      wristFold = 0.08 + state.tuck * 0.52
      wingSweep = 0.05 + state.tuck * 0.76 - state.flare * 0.38
      camber = 0.38 + gFlex * 0.45 + state.flare * 0.45
    }
    state.flapPulse = Math.max(0, state.flapPulse - dt * 2.8)

    state.bodyHeaveVel += -state.bodyHeave * 24.0 * dt - state.bodyHeaveVel * 4.8 * dt
    state.bodyHeave = clamp(state.bodyHeave + state.bodyHeaveVel * dt, -1.8, 2.2)

    const gravityAccel = -Math.sin(state.pitch) * 34.0
    const dragCoeff = 0.0029 * (1 - state.tuck * 0.44 + state.flare * 2.9)
    const drag = state.speed * state.speed * dragCoeff
    const diveBoost = wantDive ? 28.0 : 0
    const skimBoost = state.skimmingWater ? 12.0 : 0
    const cruiseHelp = state.speed < 52 && !wantFlare ? (52 - state.speed) * 0.72 : 0

    state.speed = clamp(
      state.speed + (gravityAccel + flapThrust + diveBoost + skimBoost + cruiseHelp - drag) * dt,
      20,
      168,
    )

    euler.set(state.pitch, state.yaw, state.roll, 'YXZ')
    root.quaternion.setFromEuler(euler)
    fwd.set(0, 0, -1).applyQuaternion(root.quaternion)
    right.set(1, 0, 0).applyQuaternion(root.quaternion)
    up.set(0, 1, 0).applyQuaternion(root.quaternion)

    const wingLift = clamp((state.speed / 48) ** 2, 0.35, 1.9) * Math.cos(state.roll) * 14.0
    const netVertical = clamp(wingLift - 13.5 + flapLift * 0.62, -24, 34)

    const targetVel = fwd.clone().multiplyScalar(state.speed)
    targetVel.y += netVertical * 0.34
    state.vel.lerp(targetVel, Math.min(1, dt * 4.8))
    state.pos.addScaledVector(state.vel, dt)

    // Wide open Istanbul airspace + free high-altitude climb up to 3,600m above the clouds!
    const maxR = 7600
    state.pos.x = clamp(state.pos.x, -maxR, maxR)
    state.pos.z = clamp(state.pos.z, -8000, 7200)
    if (state.pos.y > 3600) {
      state.pos.y = 3600
      if (state.pitch > 0) state.pitch *= 0.94
    }

    const groundY = Math.max(0, terrainHeight(state.pos.x, state.pos.z))
    const floorY = groundY > 0.5 ? groundY + 12.0 : 5.2
    if (state.pos.y < floorY) {
      state.pos.y = floorY
      if (state.vel.y < 0) state.vel.y *= 0.25
      if (state.pitch < -0.02) state.pitch += (-0.02 - state.pitch) * Math.min(1, dt * 8)
    }

    state.altitude = state.pos.y
    state.groundClearance = state.pos.y - groundY
    state.skimmingWater = groundY <= 0.5 && state.pos.y < 20.0 && state.speed > 38

    if (state.underBridgeCooldown > 0) state.underBridgeCooldown -= dt
    else {
      for (const br of [BRIDGE1, BRIDGE2]) {
        if (
          Math.abs(state.pos.z - br.z) < 30 &&
          state.pos.x > br.xEu + 45 &&
          state.pos.x < br.xAs - 45 &&
          state.pos.y < br.deckY - 6 &&
          state.pos.y > 4
        ) {
          state.underBridgeCooldown = 8.0
          callbacks.onUnderBridge?.(br.name)
        }
      }
    }

    state.gLoad = 1.0 + Math.abs(state.yawRate) * 1.15 + Math.max(0, state.pitchRate) * 1.4

    root.position.copy(state.pos)
    const highSpdVib = state.speed > 105 ? Math.sin(U.uTime.value * 34) * 0.05 * ((state.speed - 105) / 60) : 0
    body.position.set(0, state.bodyHeave * 0.45 + highSpdVib, 0)
    body.rotation.x = state.bodyHeaveVel * 0.015 + state.flare * 0.34

    // Jaw fire & molten throat glow
    const wantBreath = !!input.fire
    state.breath += ((wantBreath ? 1 : 0) - state.breath) * Math.min(1, dt * 11)
    if (state.roar > 0) state.roar = Math.max(0, state.roar - dt * 1.2)
    state.jawOpen = Math.max(state.breath * 0.85, Math.sin(state.roar * Math.PI) * 0.95)
    jaw.rotation.x = state.jawOpen * 0.72
    const glowAmt = Math.max(state.breath, state.roar * 0.7)
    uBreathGlow.value = glowAmt
    uGoldMode.value += ((state.goldMode ? 1 : 0) - uGoldMode.value) * Math.min(1, dt * 1.5)
    for (const m of mawMats) m.emissiveIntensity = 3.2 + glowAmt * 9.5
    for (const m of scaleMats) {
      m.emissive.setRGB(0.18 * glowAmt, 0.03 * glowAmt, 0.005 * glowAmt)
      m.emissiveIntensity = glowAmt * 0.16
    }

    for (const l of legs) l.rotation.x = -state.flare * 0.65

    for (let i = 0; i < neckSegs.length; i++) {
      const f = (i + 1) / neckSegs.length
      neckSegs[i].rotation.y = clamp(state.yawRate * 0.14 * f, -0.22, 0.22)
      neckSegs[i].rotation.x =
        clamp(state.pitchRate * 0.12 * f, -0.15, 0.15) - state.bodyHeave * 0.025 + Math.sin(U.uTime.value * 2.2 + i * 0.5) * 0.014
    }
    head.rotation.y = clamp(state.yawRate * 0.22, -0.32, 0.32)
    head.rotation.z = clamp(-state.roll * 0.25, -0.35, 0.35)

    state.histAccum += dt
    if (state.histAccum > 0.025) {
      state.histAccum = 0
      for (let i = 11; i > 0; i--) {
        state.tailYawHist[i] = state.tailYawHist[i - 1]
        state.tailPitchHist[i] = state.tailPitchHist[i - 1]
      }
      state.tailYawHist[0] = clamp(-state.yawRate * 0.14, -0.24, 0.24)
      state.tailPitchHist[0] = clamp(-state.pitchRate * 0.12 + state.bodyHeaveVel * 0.012, -0.18, 0.18)
    }
    const tNow = U.uTime.value
    for (let i = 0; i < tailSegs.length; i++) {
      tailSegs[i].rotation.y = state.tailYawHist[i] + Math.sin(tNow * 3.1 - i * 0.55) * 0.045
      tailSegs[i].rotation.x = state.tailPitchHist[i] + Math.cos(tNow * 2.4 - i * 0.48) * 0.032 - state.flare * 0.05
    }

    for (const w of wings) {
      const s = w.side
      const rollAsym = clamp(state.rollRate * 0.08, -0.16, 0.16) * s
      w.shoulder.rotation.z = s * (wingAngle + rollAsym)
      w.shoulder.rotation.y = -s * wingSweep
      w.shoulder.rotation.x = 0.08 + state.flare * 0.45 - state.tuck * 0.16
      w.elbow.rotation.z = -s * (elbowFold * 0.65)
      w.elbow.rotation.y = -s * (elbowFold * 0.55)
      w.wrist.rotation.z = -s * (wristFold * 0.58)
      w.wrist.rotation.y = -s * (wristFold * 0.42)
      for (let f = 0; f < w.fingers.length; f++) {
        w.fingers[f].rotation.z = -s * (0.04 + f * 0.045 + wristFold * 0.28)
      }
    }

    updateMembranes(camber)
    U.uDragonPos.value.copy(state.pos)
    tipTrackers[0].getWorldPosition(tipWorldL)
    tipTrackers[1].getWorldPosition(tipWorldR)
    muzzle.getWorldPosition(muzzleWorld)
  }

  return {
    root,
    state,
    update,
    renderShadow,
    triggerFlap,
    triggerRoar() {
      state.roar = 1.0
    },
    getMuzzleWorld: () => muzzleWorld,
    getWingTips: () => [tipWorldL, tipWorldR],
    getForward: () => fwd,
    getUp: () => up,
  }
}

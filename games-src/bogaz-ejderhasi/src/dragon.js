import * as THREE from 'three'
import { U, GLSL_COMMON } from './common.js'
import { terrainHeight, BRIDGE1, BRIDGE2 } from './geo.js'

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)

// Sculpted volcanic-bronze dragon scale shader with iridescent rim sheen & molten fire throat glow.
const SCALE_VERT = /* glsl */ `
varying vec3 vW, vN, vL;
void main() {
  vL = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`
const SCALE_FRAG =
  GLSL_COMMON +
  /* glsl */ `
uniform float uBreathGlow, uGoldMode;
varying vec3 vW, vN, vL;
void main() {
  vec3 N = normalize(vN);
  // Procedural diamond dragon scale pattern in local mesh space
  vec2 sp = vL.xz * 2.4 + vec2(0.0, vL.y * 2.4);
  vec2 g = abs(fract(sp + vec2(floor(sp.y) * 0.5, 0.0)) - 0.5);
  float sc = smoothstep(0.46, 0.14, g.x + g.y * 0.85);
  float belly = smoothstep(0.15, -0.55, N.y);

  // Volcanic obsidian-crimson dorsal scales + warm Anatolian bronze/gold belly plates
  vec3 dorsal = mix(vec3(0.065, 0.045, 0.042), vec3(0.19, 0.068, 0.045), sc);
  vec3 bellyCol = mix(vec3(0.28, 0.17, 0.085), vec3(0.46, 0.29, 0.12), sc);
  if (uGoldMode > 0.01) {
    dorsal = mix(dorsal, mix(vec3(0.26, 0.15, 0.03), vec3(0.68, 0.44, 0.10), sc), uGoldMode);
    bellyCol = mix(bellyCol, vec3(0.85, 0.62, 0.18), uGoldMode);
  }
  vec3 alb = mix(dorsal, bellyCol, belly * 0.78);

  // Perturb normal subtly along scale ridges for crispy metallic catchlights
  vec3 sN = normalize(N + vec3(g.x - 0.25, 0.0, g.y - 0.25) * 0.18);
  float sh = cloudShadow(vW);
  vec3 col = shadeLit(alb, sN, vW, mix(0.48, 0.85, sc), mix(0.48, 0.24, sc), sh);

  // Rim highlight from sun & sky so dragon silhouette pops cleanly against Istanbul clouds & Bosphorus
  vec3 V = normalize(cameraPosition - vW);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.2);
  col += (uSunColor * 0.32 + vec3(0.16, 0.10, 0.08)) * rim;

  // Molten inner ember glow along throat/chest while breathing dragonfire
  float ember = smoothstep(0.32, 0.02, g.x + g.y) * uBreathGlow;
  col += vec3(1.8, 0.52, 0.08) * ember * (0.45 + 0.55 * belly);

  gl_FragColor = vec4(haze(col, vW), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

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

  // Organic branching wing veins & membrane thinness (thinner in middle of panels, thicker near leading edge)
  float panelX = fract(vUv.x * 4.0);
  float boneMask = smoothstep(0.08, 0.0, min(panelX, 1.0 - panelX)) + smoothstep(0.16, 0.0, vUv.y);
  float veins = smoothstep(0.66, 0.92, vnoise(vUv * vec2(18.0, 26.0)) * 0.65 + vnoise(vUv * vec2(42.0, 56.0)) * 0.35);
  float thinness = clamp((1.0 - boneMask * 0.85) * (0.45 + 0.55 * vUv.y) * (1.0 - veins * 0.45), 0.08, 1.0);

  vec3 darkMem = mix(vec3(0.16, 0.032, 0.025), vec3(0.29, 0.065, 0.036), thinness);
  vec3 boneCol = vec3(0.06, 0.04, 0.038);
  if (uGoldMode > 0.01) darkMem = mix(darkMem, vec3(0.55, 0.28, 0.05), uGoldMode * 0.8);
  vec3 alb = mix(darkMem, boneCol, clamp(boneMask * 0.85, 0.0, 1.0));

  float sh = cloudShadow(vW);
  vec3 col = shadeLit(alb, N, vW, 0.22, 0.62, sh);

  // Dramatic backlit Subsurface Scattering (sunlight glows warm molten ruby-amber through stretched wings!)
  float backScatter = pow(clamp(dot(V, -L + N * 0.22), 0.0, 1.0), 2.6);
  float wrapSun = clamp(dot(-N, L) * 0.65 + 0.35, 0.0, 1.0);
  vec3 sssTint = mix(vec3(1.15, 0.26, 0.06), vec3(1.35, 0.72, 0.14), uGoldMode);
  col += sssTint * uSunColor * (backScatter * 1.45 + wrapSun * 0.42) * thinness * sh * (1.0 - uNight * 0.85);

  // Distance-attenuated warm molten dragonfire bounce glowing along the inner wing membranes!
  if (uFireI > 0.01) {
    float fFall = exp(-length(vW - uFirePos) * 0.042);
    col += vec3(0.95, 0.24, 0.03) * uFireI * thinness * fFall * 0.58;
  }

  gl_FragColor = vec4(haze(col, vW), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

// Helper to build a tapered bone/limb tube along +Z or +X
function limbMesh(r0, r1, len, mat, axis = 'x') {
  const g = new THREE.CylinderGeometry(r1, r0, len, 8)
  if (axis === 'x') {
    g.rotateZ(-Math.PI / 2)
    g.translate(len * 0.5, 0, 0)
  } else if (axis === '-z') {
    g.rotateX(-Math.PI / 2)
    g.translate(0, 0, -len * 0.5)
  } else {
    g.rotateX(Math.PI / 2)
    g.translate(0, 0, len * 0.5)
  }
  return new THREE.Mesh(g, mat)
}

export function createDragon(scene, renderer) {
  const uBreathGlow = { value: 0 }
  const uGoldMode = { value: 0 }

  const scaleMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uBreathGlow, uGoldMode },
    vertexShader: SCALE_VERT,
    fragmentShader: SCALE_FRAG,
  })
  const hornMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uBreathGlow: { value: 0 }, uGoldMode: { value: 0 } },
    vertexShader: SCALE_VERT,
    fragmentShader: SCALE_FRAG.replace('vec3(0.19, 0.068, 0.045)', 'vec3(0.11, 0.095, 0.085)'),
  })
  const wingMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uBreathGlow, uGoldMode },
    vertexShader: WING_VERT,
    fragmentShader: WING_FRAG,
    side: THREE.DoubleSide,
  })
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffb830 })
  const mawMat = new THREE.MeshBasicMaterial({ color: 0xff5a12 })

  // Root transform moves & orients with flight physics; `bodyPivot` adds tactile wingbeat heave & pitch kick!
  const root = new THREE.Group()
  const body = new THREE.Group()
  root.add(body)
  scene.add(root)

  // --- TORSO (Muscular streamlined chest + tapered pelvis + dorsal ridge spines) ---
  const chest = new THREE.Mesh(new THREE.SphereGeometry(1.55, 16, 12), scaleMat)
  chest.scale.set(0.92, 0.88, 2.05)
  chest.position.set(0, 0, -0.6)
  body.add(chest)

  const waist = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.32, 2.8, 12), scaleMat)
  waist.rotation.x = Math.PI / 2
  waist.position.set(0, -0.1, 2.0)
  body.add(waist)

  // Dorsal spine plates along back
  const spineGeo = new THREE.ConeGeometry(0.24, 0.88, 5)
  for (let i = 0; i < 6; i++) {
    const sp = new THREE.Mesh(spineGeo, hornMat)
    sp.position.set(0, 1.15 - i * 0.06, -2.0 + i * 0.92)
    sp.rotation.x = -0.35
    body.add(sp)
  }

  // Folded muscular hind legs & talons
  const legs = []
  for (const side of [-1, 1]) {
    const leg = new THREE.Group()
    leg.position.set(side * 1.05, -0.55, 2.35)
    const thigh = limbMesh(0.46, 0.30, 1.75, scaleMat, 'z')
    thigh.rotation.x = -0.35
    leg.add(thigh)
    const shin = limbMesh(0.26, 0.16, 1.6, scaleMat, 'z')
    shin.position.set(0, -0.58, 1.55)
    shin.rotation.x = 0.28
    leg.add(shin)
    for (let c = -1; c <= 1; c++) {
      const claw = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.55, 5), hornMat)
      claw.position.set(c * 0.15, -0.95, 3.05)
      claw.rotation.x = Math.PI * 0.65
      leg.add(claw)
    }
    body.add(leg)
    legs.push(leg)
  }

  // --- ARTICULATED 5-SEGMENT NECK & SCULPTED HEAD ---
  const neckSegs = []
  let neckParent = body
  for (let i = 0; i < 5; i++) {
    const g = new THREE.Group()
    g.position.set(0, i === 0 ? 0.35 : 0.12, i === 0 ? -2.95 : -0.92)
    const r0 = 0.92 - i * 0.095, r1 = 0.82 - i * 0.09
    const seg = limbMesh(r0, r1, 1.08, scaleMat, '-z')
    g.add(seg)
    const crest = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.58 - i * 0.05, 4), hornMat)
    crest.position.set(0, r0 + 0.12, -0.45)
    crest.rotation.x = -0.45
    g.add(crest)
    neckParent.add(g)
    neckSegs.push(g)
    neckParent = g
  }

  const head = new THREE.Group()
  head.position.set(0, 0.08, -0.95)
  neckParent.add(head)

  const skull = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.72, 1.55), scaleMat)
  skull.position.set(0, 0.18, -0.55)
  head.add(skull)
  const snout = new THREE.Mesh(new THREE.ConeGeometry(0.58, 2.05, 6), scaleMat)
  snout.rotation.x = -Math.PI / 2
  snout.scale.set(1.0, 1.0, 0.58)
  snout.position.set(0, 0.10, -2.0)
  head.add(snout)

  // Glowing molten maw inside jaw + hinged lower jaw
  const maw = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), mawMat)
  maw.position.set(0, -0.05, -1.25)
  head.add(maw)

  const jaw = new THREE.Group()
  jaw.position.set(0, -0.14, -0.55)
  const jawMesh = new THREE.Mesh(new THREE.ConeGeometry(0.48, 1.85, 5), scaleMat)
  jawMesh.rotation.x = -Math.PI / 2
  jawMesh.scale.set(0.95, 1.0, 0.42)
  jawMesh.position.set(0, -0.12, -1.15)
  jaw.add(jawMesh)
  head.add(jaw)

  // Sweeping curved obsidian horns + glowing amber eyes
  for (const s of [-1, 1]) {
    const hCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.42, 0.48, -0.15),
      new THREE.Vector3(s * 0.78, 0.88, 0.85),
      new THREE.Vector3(s * 1.02, 1.08, 2.15),
    ])
    head.add(new THREE.Mesh(new THREE.TubeGeometry(hCurve, 12, 0.14, 6, false), hornMat))
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), eyeMat)
    eye.position.set(s * 0.56, 0.30, -1.18)
    head.add(eye)
  }

  // Mouth muzzle point for spawning dragonfire accurately
  const muzzle = new THREE.Object3D()
  muzzle.position.set(0, -0.08, -2.95)
  head.add(muzzle)

  // --- ARTICULATED 11-SEGMENT WHIPPING TAIL WITH SPADE FIN ---
  const tailSegs = []
  let tailParent = body
  for (let i = 0; i < 11; i++) {
    const g = new THREE.Group()
    g.position.set(0, i === 0 ? -0.12 : 0, i === 0 ? 3.25 : 1.08)
    const f = i / 11
    const r0 = 0.94 * (1 - f * 0.84), r1 = 0.86 * (1 - f * 0.88)
    g.add(limbMesh(r0, r1, 1.22, scaleMat, 'z'))
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.15 * (1 - f * 0.5), 0.62 * (1 - f * 0.55), 4), hornMat)
    sp.position.set(0, r0 + 0.14, 0.55)
    sp.rotation.x = -0.35
    g.add(sp)
    tailParent.add(g)
    tailSegs.push(g)
    tailParent = g
  }
  // Sculpted dragon tail spade fin
  const finGeo = new THREE.BufferGeometry()
  finGeo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([
      0, 0.05, 0,   -1.35, 0.0, 1.5,  0, 0.05, 2.7,
      0, 0.05, 0,    0, 0.05, 2.7,    1.35, 0.0, 1.5,
    ], 3),
  )
  finGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0.5, 0, 0, 0.6, 0.5, 1, 0.5, 0, 0.5, 1, 1, 0.6], 2))
  finGeo.computeVertexNormals()
  tailParent.add(new THREE.Mesh(finGeo, wingMat))

  // --- ENORMOUS MULTI-JOINTED WINGS (28m SPAN!) + DYNAMIC SKINNED MEMBRANE ---
  // Each wing has Shoulder -> Humerus -> Elbow -> Forearm -> Wrist -> 4 Finger Spars,
  // and a live BufferGeometry membrane stretched seamlessly across the bones with scalloped trailing edge!
  const wings = []
  const tipTrackers = []

  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group()
    shoulder.position.set(side * 1.12, 0.62, -1.25)
    body.add(shoulder)

    const humLen = 4.1
    const humerus = limbMesh(0.36, 0.28, humLen, scaleMat, 'x')
    if (side < 0) humerus.scale.x = -1
    shoulder.add(humerus)

    const elbow = new THREE.Group()
    elbow.position.set(side * humLen, 0, 0)
    shoulder.add(elbow)

    const foreLen = 5.4
    const forearm = limbMesh(0.28, 0.22, foreLen, scaleMat, 'x')
    if (side < 0) forearm.scale.x = -1
    elbow.add(forearm)

    const wrist = new THREE.Group()
    wrist.position.set(side * foreLen, 0, 0)
    elbow.add(wrist)

    // Forward thumb claw on the wing wrist
    const thumb = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.15, 5), hornMat)
    thumb.rotation.x = -Math.PI * 0.45
    thumb.position.set(0, 0.12, -0.55)
    wrist.add(thumb)

    // 4 fanning bat-wing finger spars (sweep from leading edge back toward flank)
    const fingerSpecs = [
      { len: 8.8, yaw: -0.04, r: 0.16 }, // Leading wingtip spar (total half-span ~ 18m -> 36m impressive dragon!)
      { len: 8.1, yaw: 0.44, r: 0.13 },
      { len: 6.9, yaw: 0.96, r: 0.11 },
      { len: 5.1, yaw: 1.52, r: 0.10 },
    ]
    const fingers = []
    const fingerTips = []
    for (const fs of fingerSpecs) {
      const fg = new THREE.Group()
      fg.rotation.y = -side * fs.yaw
      const bone = limbMesh(fs.r, 0.045, fs.len, hornMat, 'x')
      if (side < 0) bone.scale.x = -1
      fg.add(bone)
      const tip = new THREE.Object3D()
      tip.position.set(side * fs.len, 0, 0)
      fg.add(tip)
      wrist.add(fg)
      fingers.push(fg)
      fingerTips.push(tip)
    }
    tipTrackers.push(fingerTips[0])

    // Dynamic wing membrane mesh in `body` local space: 4 panels between [flank, F3, F2, F1, F0]
    // Each panel is subdivided into 4x4 grid for smooth curved camber & scalloped trailing edge!
    const PANELS = 4, SU = 4, SV = 4
    const vertsPerPanel = (SU + 1) * (SV + 1)
    const posArr = new Float32Array(PANELS * vertsPerPanel * 3)
    const uvArr = new Float32Array(PANELS * vertsPerPanel * 2)
    const indices = []
    for (let p = 0; p < PANELS; p++) {
      const baseV = p * vertsPerPanel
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

  // Temp vectors for zero-GC membrane skinning in `body` space
  const invBody = new THREE.Matrix4()
  const vS = new THREE.Vector3(), vE = new THREE.Vector3(), vW = new THREE.Vector3()
  const vTips = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  const vFlank = new THREE.Vector3(), vA = new THREE.Vector3(), vB = new THREE.Vector3(), vP = new THREE.Vector3()
  const vTop0 = new THREE.Vector3(), vTop1 = new THREE.Vector3()

  function updateMembranes(camber) {
    body.updateMatrixWorld(true)
    invBody.copy(body.matrixWorld).invert()

    for (const w of wings) {
      w.shoulder.getWorldPosition(vS).applyMatrix4(invBody)
      w.elbow.getWorldPosition(vE).applyMatrix4(invBody)
      w.wrist.getWorldPosition(vW).applyMatrix4(invBody)
      for (let i = 0; i < 4; i++) w.fingerTips[i].getWorldPosition(vTips[i]).applyMatrix4(invBody)
      vFlank.set(w.side * 0.95, -0.08, 3.15)

      // 4 wing membrane sections from body flank -> outer wingtip:
      // Panel 0: Leading [Shoulder->Elbow->Wrist] down to [Flank -> F3 tip]
      // Panel 1: Wrist -> [F3 tip -> F2 tip]
      // Panel 2: Wrist -> [F2 tip -> F1 tip]
      // Panel 3: Wrist -> [F1 tip -> F0 tip]
      const panels = [
        { topA: vS, topB: vW, topMid: vE, botA: vFlank, botB: vTips[3], scallop: 0.95 },
        { topA: vW, topB: vW, topMid: null, botA: vTips[3], botB: vTips[2], scallop: 0.72 },
        { topA: vW, topB: vW, topMid: null, botA: vTips[2], botB: vTips[1], scallop: 0.62 },
        { topA: vW, topB: vTips[0], topMid: null, botA: vTips[1], botB: vTips[0], scallop: 0.45 },
      ]

      const arr = w.posArr
      const SU = 4, SV = 4, vpp = 25
      for (let p = 0; p < 4; p++) {
        const pn = panels[p]
        const base = p * vpp
        for (let iv = 0; iv <= SV; iv++) {
          const tv = iv / SV
          for (let iu = 0; iu <= SU; iu++) {
            const tu = iu / SU
            // Leading edge curve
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
            // Trailing edge with organic inward scallop arc
            vTop1.lerpVectors(pn.botA, pn.botB, tu)
            const sc = 4 * tu * (1 - tu) * pn.scallop
            vA.subVectors(vTop0, vTop1)
            const al = vA.length()
            if (al > 0.01) vTop1.addScaledVector(vA, (sc / al) * 0.85)

            // Aerodynamic billowing camber (wings billow upward under air pressure during downstroke!)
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

  // --- REAL-TIME DRAGON SHADOW RENDERER (256x256 top-down silhouette mask!) ---
  const shadowRT = new THREE.WebGLRenderTarget(256, 256, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  })
  U.uShadowMap.value = shadowRT.texture
  const shadowCam = new THREE.OrthographicCamera(-26, 26, 26, -26, 1, 2400)
  const shadowScene = new THREE.Scene()
  const shadowWhite = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  const shadowBg = new THREE.Color(0x000000)

  function renderShadow() {
    const L = U.uSunDir.value
    if (L.y < 0.05) return
    shadowCam.position.copy(state.pos).addScaledVector(L, 700)
    shadowCam.lookAt(state.pos)
    shadowCam.updateMatrixWorld()
    U.uShadowMatrix.value.multiplyMatrices(shadowCam.projectionMatrix, shadowCam.matrixWorldInverse)

    const prevTarget = renderer.getRenderTarget()
    const prevClear = renderer.getClearColor(new THREE.Color())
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
    renderer.setClearColor(prevClear, prevAlpha)
  }

  // --- WEIGHTED AERODYNAMIC FLIGHT STATE ---
  const state = {
    pos: new THREE.Vector3(160, 145, 2200), // Spawn south of 1st Bridge overlooking Kız Kulesi & golden Bosphorus!
    vel: new THREE.Vector3(0, 0, -64),
    yaw: 0.04,       // 0 = flying North (-Z) straight toward 15 Temmuz Bridge!
    pitch: -0.02,
    roll: 0,
    yawRate: 0,
    pitchRate: 0,
    rollRate: 0,
    speed: 64,
    stamina: 1.0,
    // Wingbeat physical state
    flapPhase: 0,
    flapping: false,
    flapQueued: false,
    flapPulse: 0,     // 0..1 impulse spike on power downstroke
    downstrokeFired: false,
    bodyHeave: 0,
    bodyHeaveVel: 0,
    tuck: 0,          // 0 = normal spread, 1 = high-speed dive tuck
    flare: 0,         // 0 = normal, 1 = wide airbrake flare
    jawOpen: 0,
    breath: 0,
    roar: 0,
    goldMode: 0,
    gLoad: 1.0,
    altitude: 145,
    groundClearance: 145,
    skimmingWater: false,
    inThermal: false,
    underBridgeCooldown: 0,
    // Smoothed wing/tail articulation history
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

    // 1. Flight controls with weighty rotational inertia (heavy dragon feel, never twitchy!)
    const wantDive = !!input.dive
    const wantFlare = !!input.flare
    const wantFlap = !!input.flap

    const targetRoll = clamp(-input.turn * 1.08, -1.18, 1.18)
    const rollSpring = 5.2
    state.rollRate += (targetRoll - state.roll) * rollSpring * dt - state.rollRate * 3.8 * dt
    state.roll = clamp(state.roll + state.rollRate * dt, -1.28, 1.28)

    const targetPitch = clamp(input.pitch * 0.82 - (wantDive ? 0.36 : 0), -0.98, 0.86)
    state.pitchRate += (targetPitch - state.pitch) * 4.4 * dt - state.pitchRate * 3.6 * dt
    // Heavy stall nose-drop if climbing steeply while too slow!
    if (state.speed < 34 && state.pitch > 0.15) {
      state.pitchRate -= (34 - state.speed) * 0.045 * dt
    }
    state.pitch = clamp(state.pitch + state.pitchRate * dt, -1.05, 0.92)

    // Bank-to-turn aerodynamics: massive banked wings carve sweeping arcs
    const speedFactor = clamp(state.speed / 62, 0.45, 1.35)
    const targetYawRate = Math.sin(state.roll) * 1.12 * speedFactor + -input.turn * 0.18
    state.yawRate += (targetYawRate - state.yawRate) * Math.min(1, dt * 4.2)
    state.yaw += state.yawRate * dt

    // 2. Smooth tuck & flare morphing
    const diveSpeedNorm = clamp((state.speed - 78) / 55, 0, 1)
    const targetTuck = wantDive ? 1.0 : diveSpeedNorm * 0.55 * clamp(-state.pitch * 2.2, 0, 1)
    state.tuck += (targetTuck - state.tuck) * Math.min(1, dt * 5.0)
    state.flare += ((wantFlare ? 1 : 0) - state.flare) * Math.min(1, dt * 5.5)

    // 3. Visceral Coupled Wingbeat Cycle!
    const needAutoFlap = !wantDive && !wantFlare && state.speed < 44 && state.pitch > -0.1
    if ((wantFlap || needAutoFlap) && state.stamina > 0.05) {
      if (!state.flapping) {
        state.flapping = true
        state.flapPhase = 0
        state.downstrokeFired = false
      } else if (state.flapPhase > 0.65) {
        state.flapQueued = true
      }
    }

    let flapThrust = 0
    let flapLift = 0
    let wingAngle = 0.06
    let elbowFold = 0.16
    let wristFold = 0.12
    let wingSweep = 0.08
    let camber = 0.32

    if (state.flapping) {
      // Heavy 1.08 Hz deliberate wingbeats (slightly faster when climbing hard or diving slow)
      const strokeRate = wantFlap ? 1.16 : 0.96
      state.flapPhase += dt * strokeRate
      const ph = state.flapPhase

      if (ph < 0.42) {
        // UPSTROKE: Wings draw upward and tuck wrist to slip cleanly through air; body dips slightly in anticipation!
        const u = ph / 0.42
        const s = u * u * (3 - 2 * u)
        wingAngle = THREE.MathUtils.lerp(-0.18, 0.92, s)
        elbowFold = THREE.MathUtils.lerp(0.12, 0.72, Math.sin(u * Math.PI))
        wristFold = THREE.MathUtils.lerp(0.08, 0.55, Math.sin(u * Math.PI))
        wingSweep = THREE.MathUtils.lerp(0.15, -0.22, s)
        camber = -0.25 * Math.sin(u * Math.PI)
        state.bodyHeaveVel -= 4.8 * dt
      } else if (ph < 0.88) {
        // POWER DOWNSTROKE: Massive full-span slam downward -> HUGE upward heave, forward surge & sub-bass whoosh!
        const d = (ph - 0.42) / 0.46
        const power = Math.sin(d * Math.PI)
        const s = 1 - Math.cos(d * Math.PI * 0.5)
        wingAngle = THREE.MathUtils.lerp(0.92, -0.78, s)
        elbowFold = THREE.MathUtils.lerp(0.28, -0.06, power)
        wristFold = THREE.MathUtils.lerp(0.24, -0.10, power)
        wingSweep = THREE.MathUtils.lerp(-0.22, 0.28, s)
        camber = 0.95 * power // Membrane billows hard against air!

        const strength = wantFlap ? 1.0 : 0.62
        flapThrust = 34.0 * power * strength
        flapLift = 26.0 * power * strength
        state.bodyHeaveVel += 14.5 * power * strength * dt
        state.flapPulse = Math.max(state.flapPulse, power * strength)
        if (wantFlap) state.stamina = Math.max(0, state.stamina - 0.14 * dt)

        if (!state.downstrokeFired && d > 0.18) {
          state.downstrokeFired = true
          callbacks.onWingbeat?.(strength, state.pos.y)
        }
      } else if (ph < 1.0) {
        // Recovery back to soaring glide posture
        const r = (ph - 0.88) / 0.12
        wingAngle = THREE.MathUtils.lerp(-0.78, 0.06, r)
        elbowFold = THREE.MathUtils.lerp(0.02, 0.16, r)
        wristFold = THREE.MathUtils.lerp(0.0, 0.12, r)
        wingSweep = THREE.MathUtils.lerp(0.28, 0.08, r)
        camber = THREE.MathUtils.lerp(0.15, 0.35, r)
      } else {
        if (state.flapQueued && state.stamina > 0.06) {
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
      // Majestic Gliding / Diving / Flaring Posture
      state.stamina = Math.min(1.0, state.stamina + (0.22 + state.tuck * 0.16) * dt)
      const breeze = Math.sin(U.uTime.value * 2.4) * 0.028
      const gFlex = clamp((state.gLoad - 1) * 0.18, -0.1, 0.32)
      wingAngle = 0.08 + breeze + gFlex - state.tuck * 0.18 + state.flare * 0.32
      elbowFold = 0.14 + state.tuck * 0.78 - state.flare * 0.12
      wristFold = 0.10 + state.tuck * 0.52
      wingSweep = 0.06 + state.tuck * 0.76 - state.flare * 0.38
      camber = 0.38 + gFlex * 0.45 + state.flare * 0.45
    }
    state.flapPulse = Math.max(0, state.flapPulse - dt * 2.8)

    // Spring-damper physical body heave from wingbeats
    state.bodyHeaveVel += -state.bodyHeave * 24.0 * dt - state.bodyHeaveVel * 4.8 * dt
    state.bodyHeave = clamp(state.bodyHeave + state.bodyHeaveVel * dt, -1.8, 2.2)

    // 4. Energy-Conserving Aerodynamic Speed & Position Update
    const gravityAccel = -Math.sin(state.pitch) * 44.0
    const dragCoeff = 0.0032 * (1 - state.tuck * 0.44 + state.flare * 2.6)
    const drag = state.speed * state.speed * dragCoeff
    const diveBoost = wantDive ? 22.0 : 0
    const skimBoost = state.skimmingWater ? 10.5 : 0
    const cruiseHelp = state.speed < 48 && !wantFlare ? (48 - state.speed) * 0.55 : 0

    state.speed = clamp(
      state.speed + (gravityAccel + flapThrust + diveBoost + skimBoost + cruiseHelp - drag) * dt,
      20,
      152,
    )

    euler.set(state.pitch, state.yaw, state.roll, 'YXZ')
    root.quaternion.setFromEuler(euler)
    fwd.set(0, 0, -1).applyQuaternion(root.quaternion)
    right.set(1, 0, 0).applyQuaternion(root.quaternion)
    up.set(0, 1, 0).applyQuaternion(root.quaternion)

    // Compute real velocity vector (forward speed + wingbeat lift + gentle gravity sink when banking steeply or flaring)
    const wingLift = clamp((state.speed / 50) ** 2, 0.2, 1.8) * Math.cos(state.roll) * 14.0
    const gravitySink = 14.0
    const netVertical = clamp(wingLift - gravitySink + flapLift * 0.55, -24, 28)

    // Smoothly blend velocity toward heading (subtle heavy aerial drift in hard turns!)
    const targetVel = fwd.clone().multiplyScalar(state.speed)
    targetVel.y += netVertical * 0.36
    state.vel.lerp(targetVel, Math.min(1, dt * 4.5))
    state.pos.addScaledVector(state.vel, dt)

    // Keep comfortably inside the grand Istanbul airspace (gentle soft turn-back near far outer rim)
    const maxR = 6800
    if (Math.abs(state.pos.x) > maxR) state.pos.x = clamp(state.pos.x, -maxR, maxR)
    if (state.pos.z > 6400) state.pos.z = 6400
    if (state.pos.z < -7200) state.pos.z = -7200
    if (state.pos.y > 1420) {
      state.pos.y = 1420
      if (state.pitch > 0) state.pitch *= 0.92
    }

    // Smooth terrain & Bosphorus water-skim ground-effect cushion!
    const groundY = Math.max(0, terrainHeight(state.pos.x, state.pos.z))
    const floorY = groundY > 0.5 ? groundY + 11.5 : 5.2
    if (state.pos.y < floorY) {
      state.pos.y = floorY
      if (state.vel.y < 0) state.vel.y *= 0.25
      if (state.pitch < -0.02) state.pitch += (-0.02 - state.pitch) * Math.min(1, dt * 8)
    }

    state.altitude = state.pos.y
    state.groundClearance = state.pos.y - groundY
    state.skimmingWater = groundY <= 0.5 && state.pos.y < 19.5 && state.speed > 38

    // Check iconic Under-Bridge stunt passes (diving cleanly beneath 15 Temmuz or FSM bridge deck!)
    if (state.underBridgeCooldown > 0) state.underBridgeCooldown -= dt
    else {
      for (const br of [BRIDGE1, BRIDGE2]) {
        if (
          Math.abs(state.pos.z - br.z) < 28 &&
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

    // G-load estimate for dynamic wing flex & camera feedback
    state.gLoad = 1.0 + Math.abs(state.yawRate) * 1.15 + Math.max(0, state.pitchRate) * 1.4

    // 5. Apply visual pose: body heave, subtle dive shake, jaw fire breath, neck anticipation, tail wave, wings!
    root.position.copy(state.pos)
    const highSpdVib = state.speed > 95 ? Math.sin(U.uTime.value * 34) * 0.05 * ((state.speed - 95) / 55) : 0
    body.position.set(0, state.bodyHeave * 0.45 + highSpdVib, 0)
    body.rotation.x = state.bodyHeaveVel * 0.015 + state.flare * 0.34

    // Breath & Roar jaw opening
    const wantBreath = !!input.fire
    state.breath += ((wantBreath ? 1 : 0) - state.breath) * Math.min(1, dt * 10)
    if (state.roar > 0) state.roar = Math.max(0, state.roar - dt * 1.2)
    state.jawOpen = Math.max(state.breath * 0.85, Math.sin(state.roar * Math.PI) * 0.95)
    jaw.rotation.x = state.jawOpen * 0.72
    maw.scale.setScalar(0.5 + state.jawOpen * 1.15)
    uBreathGlow.value = Math.max(state.breath, state.roar * 0.65)
    uGoldMode.value += ((state.goldMode ? 1 : 0) - uGoldMode.value) * Math.min(1, dt * 1.5)

    // Legs extend slightly when airbraking/flaring
    for (const l of legs) l.rotation.x = -state.flare * 0.65

    // Neck curves organically INTO the turn and pitch!
    for (let i = 0; i < neckSegs.length; i++) {
      const f = (i + 1) / neckSegs.length
      neckSegs[i].rotation.y = clamp(state.yawRate * 0.14 * f, -0.22, 0.22)
      neckSegs[i].rotation.x =
        clamp(state.pitchRate * 0.12 * f, -0.15, 0.15) - state.bodyHeave * 0.025 + Math.sin(U.uTime.value * 2.2 + i * 0.5) * 0.014
    }
    head.rotation.y = clamp(state.yawRate * 0.22, -0.32, 0.32)
    head.rotation.z = clamp(-state.roll * 0.25, -0.35, 0.35)

    // Traveling inertial wave down the 11-segment tail!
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

    // Articulate multi-jointed wings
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

    // Update shared uniforms & return world-space anchors for fire & wingtip vortices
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

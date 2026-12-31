import * as THREE from 'three'
import { U, GLSL_COMMON, CLOUD_BASE, CLOUD_TOP } from './common.js'

// Procedural tileable 2D Perlin-Worley weather texture (256x256) + 3D volumetric cloud atlas (8x8 slices of 64x64 = 512x512).
function hash3(x, y, z) {
  let n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
  return n - Math.floor(n)
}
function tileNoise3(x, y, z, period) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z)
  const fx = x - ix, fy = y - iy, fz = z - iz
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz)
  const mod = (a) => ((a % period) + period) % period
  const x0 = mod(ix), x1 = mod(ix + 1), y0 = mod(iy), y1 = mod(iy + 1), z0 = mod(iz), z1 = mod(iz + 1)
  const c000 = hash3(x0, y0, z0), c100 = hash3(x1, y0, z0)
  const c010 = hash3(x0, y1, z0), c110 = hash3(x1, y1, z0)
  const c001 = hash3(x0, y0, z1), c101 = hash3(x1, y0, z1)
  const c011 = hash3(x0, y1, z1), c111 = hash3(x1, y1, z1)
  const x00 = c000 + (c100 - c000) * ux, x10 = c010 + (c110 - c010) * ux
  const x01 = c001 + (c101 - c001) * ux, x11 = c011 + (c111 - c011) * ux
  const y0v = x00 + (x10 - x00) * uy, y1v = x01 + (x11 - x01) * uy
  return y0v + (y1v - y0v) * uz
}
function worley3(x, y, z, period) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z)
  const mod = (a) => ((a % period) + period) % period
  let minD = 9
  for (let dz = -1; dz <= 1; dz++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cx = mod(ix + dx), cy = mod(iy + dy), cz = mod(iz + dz)
        const px = ix + dx + hash3(cx, cy, cz)
        const py = iy + dy + hash3(cy + 19, cz + 7, cx + 3)
        const pz = iz + dz + hash3(cz + 31, cx + 13, cy + 5)
        const d2 = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2
        if (d2 < minD) minD = d2
      }
    }
  }
  return 1 - Math.min(1, Math.sqrt(minD))
}

function buildWeatherTex() {
  const N = 256
  const data = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N
      const c1 = tileNoise3(u * 4, v * 4, 1.3, 4)
      const c2 = tileNoise3(u * 8, v * 8, 2.7, 8)
      const c3 = tileNoise3(u * 16, v * 16, 4.1, 16)
      const cov = c1 * 0.56 + c2 * 0.29 + c3 * 0.15
      const height = tileNoise3(u * 5 + 1.2, v * 5 + 2.4, 0.5, 5)
      const idx = (y * N + x) * 4
      data[idx] = Math.round(cov * 255)
      data[idx + 1] = Math.round(height * 255)
      data[idx + 2] = Math.round((0.5 + 0.5 * Math.sin((u + v) * 6.283)) * 255)
      data[idx + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  U.uWeather.value = tex
  return tex
}

function buildCloudAtlas() {
  // 32x32x32 periodic Perlin-Worley volume packed into 8x4 tiles of 32x32 => 256x128 2D texture (fast init & blazing GPU sampling!).
  const S = 32, TX = 8, TY = 4
  const W = S * TX, H = S * TY
  const data = new Uint8Array(W * H * 4)
  for (let z = 0; z < S; z++) {
    const tx = z % TX, ty = Math.floor(z / TX)
    const fz = z / S
    for (let y = 0; y < S; y++) {
      const fy = y / S
      for (let x = 0; x < S; x++) {
        const fx = x / S
        const p =
          tileNoise3(fx * 4, fy * 4, fz * 4, 4) * 0.6 +
          tileNoise3(fx * 8, fy * 8, fz * 8, 8) * 0.28 +
          tileNoise3(fx * 16, fy * 16, fz * 16, 16) * 0.12
        const w1 = worley3(fx * 4, fy * 4, fz * 4, 4)
        const w2 = worley3(fx * 8, fy * 8, fz * 8, 8)
        // Perlin-Worley billow shape in R, fine erosion Worley in G
        const shape = Math.min(1, Math.max(0, p * 0.65 + w1 * 0.55 - 0.12))
        const detail = w1 * 0.55 + w2 * 0.45
        const px = tx * S + x, py = ty * S + y
        const idx = (py * W + px) * 4
        data[idx] = Math.round(shape * 255)
        data[idx + 1] = Math.round(detail * 255)
        data[idx + 2] = Math.round(p * 255)
        data[idx + 3] = 255
      }
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearFilter
  tex.needsUpdate = true
  U.uNoise3D.value = tex
  return tex
}

const SKY_LUT_FRAG = /* glsl */ `
uniform vec3 uSunTrue, uSunDir, uSunColor;
uniform float uNight;
varying vec2 vUv;

vec3 rayleighMie(vec3 d, vec3 sun) {
  float y = max(d.y, -0.08);
  float h = clamp(y, 0., 1.);
  float sunY = sun.y;
  float day = smoothstep(-0.14, 0.14, sunY);
  float sunset = smoothstep(-0.10, 0.03, sunY) * (1. - smoothstep(0.09, 0.42, sunY));

  // Deep sapphire-cerulean zenith -> luminous molten apricot-gold Istanbul sunset horizon
  vec3 dayZen = vec3(0.055, 0.21, 0.64);
  vec3 dayHor = vec3(0.54, 0.78, 0.96);
  vec3 setZen = vec3(0.035, 0.095, 0.28);
  vec3 setMid = vec3(0.18, 0.24, 0.44);
  vec3 setHor = vec3(1.32, 0.56, 0.22);
  vec3 nightZen = vec3(0.006, 0.014, 0.042);
  vec3 nightHor = vec3(0.028, 0.055, 0.115);

  vec3 zen = mix(nightZen, mix(dayZen, setZen, sunset * 0.88), day);
  vec3 hor = mix(nightHor, mix(dayHor, setHor, sunset * 0.95), day);

  vec3 col = mix(hor, zen, pow(h, 0.48));
  col = mix(col, setMid, sunset * smoothstep(0.02, 0.20, h) * (1. - smoothstep(0.20, 0.64, h)) * 0.52);

  // Vivid golden Mie forward scattering around the low Bosphorus sun
  float mu = max(dot(d, sun), 0.);
  float mieWide = pow(mu, 3.2) * (0.32 + 1.05 * sunset) * day;
  float mieTight = pow(mu, 28.0) * (0.85 + 1.85 * sunset) * day;
  vec3 glowCol = mix(vec3(1.0, 0.95, 0.84), vec3(1.35, 0.60, 0.18), sunset);
  col += glowCol * (mieWide * (1. - 0.52 * h) + mieTight * 0.55);

  // Silvery-blue moonlight aura at night
  float moonMu = max(dot(d, uSunDir), 0.);
  col += vec3(0.16, 0.28, 0.54) * pow(moonMu, 12.0) * uNight * 0.52;

  if (d.y < 0.) col *= mix(1.0, 0.24, clamp(-d.y * 5.0, 0., 1.));
  return max(col, vec3(0.));
}

void main() {
  float az = (vUv.x - 0.5) * 6.2831853;
  float s = (vUv.y - 0.5) * 2.0;
  float e = sign(s) * s * s * 1.5707963;
  vec3 d = vec3(sin(az) * cos(e), sin(e), -cos(az) * cos(e));
  gl_FragColor = vec4(rayleighMie(normalize(d), normalize(uSunTrue)), 1.0);
}
`

const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`

const SKY_FRAG =
  GLSL_COMMON +
  /* glsl */ `
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  vec3 col = skyLUT(d);

  // High-altitude painted cirrus cloud streaks catching fiery sunset rays
  if (d.y > 0.025) {
    vec2 cuv = d.xz / (d.y + 0.12) * 0.34 + uWind * 1.6;
    float c1 = vnoise(cuv * vec2(1.8, 4.2));
    float c2 = vnoise(cuv * vec2(5.2, 11.0) + c1 * 1.4);
    float cirrus = smoothstep(0.56, 0.86, c1 * 0.65 + c2 * 0.35) * smoothstep(0.025, 0.18, d.y) * (1.0 - smoothstep(0.45, 0.9, d.y));
    vec3 cirCol = mix(uSunColor * 1.35 + vec3(0.28, 0.22, 0.22), vec3(0.10, 0.16, 0.28), uNight);
    col = mix(col, cirCol, cirrus * 0.36);
  }

  // Blazing glowing sun disc + golden corona
  float sunDot = dot(d, normalize(uSunTrue));
  float sunDay = smoothstep(-0.08, 0.03, uSunTrue.y);
  float disk = smoothstep(0.9991, 0.99978, sunDot);
  col += uSunColor * (disk * 18.0 + pow(max(sunDot, 0.), 190.0) * 2.4) * sunDay;

  // Crisp luminous moon + twinkling starfield at night
  if (uNight > 0.01 && d.y > 0.0) {
    float mDot = dot(d, normalize(uSunDir));
    float mDisk = smoothstep(0.9993, 0.99972, mDot);
    col += vec3(0.88, 0.94, 1.0) * (mDisk * 4.5 + pow(max(mDot, 0.), 150.0) * 0.55) * uNight;

    vec3 sp = floor(d * 420.0);
    float rnd = hash13(sp);
    if (rnd > 0.9962) {
      float tw = 0.65 + 0.35 * sin(uTime * (2.5 + rnd * 9.0) + rnd * 120.0);
      vec3 starCol = mix(vec3(0.75, 0.88, 1.0), vec3(1.0, 0.90, 0.72), fract(rnd * 73.1));
      col += starCol * smoothstep(0.02, 0.25, d.y) * uNight * tw * 1.85;
    }
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

const CLOUD_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const CLOUD_FRAG =
  GLSL_COMMON +
  /* glsl */ `
uniform sampler2D uNoise3D;
varying vec3 vWorld;

vec2 sampleVol(vec3 p) {
  vec3 uvw = fract(p);
  float zf = uvw.z * 32.0;
  float z0 = mod(floor(zf), 32.0);
  float z1 = mod(z0 + 1.0, 32.0);
  float f = fract(zf);
  vec2 tile0 = vec2(mod(z0, 8.0), floor(z0 / 8.0));
  vec2 tile1 = vec2(mod(z1, 8.0), floor(z1 / 8.0));
  vec2 uv0 = (tile0 + (uvw.xy * 30.0 + 1.0) / 32.0) / vec2(8.0, 4.0);
  vec2 uv1 = (tile1 + (uvw.xy * 30.0 + 1.0) / 32.0) / vec2(8.0, 4.0);
  return mix(texture2D(uNoise3D, uv0).rg, texture2D(uNoise3D, uv1).rg, f);
}

float cloudDensity(vec3 wp, bool fine) {
  float h = (wp.y - CLOUD_BASE) / (CLOUD_TOP - CLOUD_BASE);
  if (h <= 0.0 || h >= 1.0) return 0.0;
  vec2 w = texture2D(uWeather, wp.xz / 13500.0 + uWind * 0.6).rg;
  float cov = clamp((w.r - (1.0 - uCoverage * 1.15)) / max(uCoverage, 0.05) * 1.75, 0.0, 1.0);
  if (cov < 0.02) return 0.0;

  // Sculpted cumulus cauliflower towers: crisp flat base, billowing sunlit crowns
  float topCap = mix(0.55, 1.0, w.g);
  float hGrad = smoothstep(0.0, 0.14, h) * (1.0 - smoothstep(topCap * 0.56, topCap, h));
  vec3 q = wp * 0.00038 + vec3(uWind.x * 1.4, 0.0, uWind.y * 1.4);
  vec2 vol = sampleVol(q);
  float d = (vol.r * 1.22) * hGrad * cov - 0.09;
  if (fine && d > 0.0) {
    vec2 det = sampleVol(q * 2.9 + vec3(0.1, uTime * 0.005, -0.15));
    d -= (1.0 - det.g) * 0.22 * (1.0 - h * 0.4);
  }
  return max(d, 0.0) * 1.85;
}

float hg(float mu, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (12.56637 * pow(max(1.0 + g2 - 2.0 * g * mu, 0.001), 1.5));
}

void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vWorld - ro);

  float tMin, tMax;
  if (abs(rd.y) < 1e-4) {
    if (ro.y < CLOUD_BASE || ro.y > CLOUD_TOP) discard;
    tMin = 40.0; tMax = 11500.0;
  } else {
    float t0 = (CLOUD_BASE - ro.y) / rd.y;
    float t1 = (CLOUD_TOP - ro.y) / rd.y;
    tMin = max(min(t0, t1), 25.0);
    tMax = min(max(t0, t1), 14500.0);
  }
  if (tMax <= tMin) discard;
  if (ro.y < CLOUD_BASE && rd.y < 0.012) discard;

  const int STEPS = 32;
  float seg = min((tMax - tMin) / float(STEPS), 260.0);
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float t = tMin + seg * jit;

  vec3 L = normalize(uSunTrue.y > -0.04 ? uSunTrue : uSunDir);
  float mu = dot(rd, L);
  float phase = mix(hg(mu, -0.25), hg(mu, 0.76), 0.78) * 1.75 + 0.30;

  vec3 ambTop = skyLUT(vec3(0.0, 0.78, 0.1)) * 1.15 + uSunColor * 0.24;
  vec3 ambBot = mix(vec3(0.16, 0.19, 0.32), vec3(0.025, 0.04, 0.08), uNight);
  vec3 lightCol = mix(uSunColor * 3.45, vec3(0.22, 0.34, 0.58), uNight);

  vec3 sum = vec3(0.0);
  float trans = 1.0;

  for (int i = 0; i < STEPS; i++) {
    vec3 p = ro + rd * t;
    float dens = cloudDensity(p, true);
    if (dens > 0.002) {
      float odL = 0.0;
      odL += cloudDensity(p + L * 70.0, false) * 70.0;
      odL += cloudDensity(p + L * 195.0, false) * 130.0;
      odL += cloudDensity(p + L * 420.0, false) * 220.0;
      float beer = exp(-odL * 0.016);
      float multi = exp(-odL * 0.0036) * 0.48;
      float powder = 1.0 - 0.62 * exp(-dens * seg * 0.045);
      float hFrac = clamp((p.y - CLOUD_BASE) / (CLOUD_TOP - CLOUD_BASE), 0.0, 1.0);

      vec3 direct = lightCol * (beer * powder * phase + multi * 0.72);
      vec3 amb = mix(ambBot, ambTop, smoothstep(0.0, 0.88, hFrac));
      vec3 sc = direct + amb * 0.92;

      float dFade = smoothstep(6200.0, 14200.0, t);
      vec3 horCol = skyLUT(normalize(vec3(rd.x, max(rd.y, 0.03), rd.z)));
      sc = mix(sc, horCol, dFade * 0.78);

      float stepExt = exp(-dens * seg * 0.0185);
      sum += trans * sc * (1.0 - stepExt);
      trans *= stepExt;
      if (trans < 0.02) break;
    }
    t += seg;
  }

  float alpha = (1.0 - trans) * smoothstep(0.012, 0.065, abs(rd.y) + step(CLOUD_BASE, ro.y));
  if (alpha < 0.005) discard;
  gl_FragColor = vec4(sum / max(alpha, 0.001), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export const TIME_PRESETS = [
  { key: 'sunset', label: 'Gün Batımı', elev: 6.2, az: -18, cov: 0.62 },
  { key: 'night', label: 'Gece Boğazı', elev: -18, az: -120, cov: 0.42 },
  { key: 'dawn', label: 'Şafak Vakti', elev: 9.2, az: 38, cov: 0.54 },
  { key: 'noon', label: 'Öğle Güneşi', elev: 46, az: -26, cov: 0.48 },
]

export function createSkySystem(scene, renderer) {
  buildWeatherTex()
  buildCloudAtlas()

  // Sky LUT render target (128x64)
  const lutRT = new THREE.WebGLRenderTarget(128, 64, {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
  })
  U.uSkyLUT.value = lutRT.texture

  const lutScene = new THREE.Scene()
  const lutCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const lutMat = new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: SKY_LUT_FRAG,
    depthTest: false,
    depthWrite: false,
  })
  lutScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), lutMat))

  // Sky dome (always follows camera via mat3(viewMatrix))
  const skyMesh = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 20),
    new THREE.ShaderMaterial({
      uniforms: U,
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
    }),
  )
  skyMesh.frustumCulled = false
  skyMesh.renderOrder = -10
  scene.add(skyMesh)

  // Volumetric cloud layer shell (encloses visible world; centered on camera X/Z)
  const cloudMesh = new THREE.Mesh(
    new THREE.SphereGeometry(15000, 32, 18),
    new THREE.ShaderMaterial({
      uniforms: U,
      vertexShader: CLOUD_VERT,
      fragmentShader: CLOUD_FRAG,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      depthTest: true,
    }),
  )
  cloudMesh.frustumCulled = false
  cloudMesh.renderOrder = 20
  scene.add(cloudMesh)

  // Directional Sun/Moon + Hemisphere lights for standard PBR objects (dragon, landmarks)
  const sunLight = new THREE.DirectionalLight(0xffb878, 3.0)
  const hemiLight = new THREE.HemisphereLight(0x88b4e8, 0x3b3532, 0.9)
  scene.add(sunLight, hemiLight)

  // Current sun elevation (deg) & azimuth (deg) smoothly interpolated toward preset
  let curElev = TIME_PRESETS[0].elev
  let curAz = TIME_PRESETS[0].az
  let curCov = TIME_PRESETS[0].cov
  let targetPreset = 0
  let autoCycle = false

  function setPreset(idx, instant = false) {
    targetPreset = ((idx % TIME_PRESETS.length) + TIME_PRESETS.length) % TIME_PRESETS.length
    const p = TIME_PRESETS[targetPreset]
    if (instant) {
      curElev = p.elev
      curAz = p.az
      curCov = p.cov
    }
    return p
  }

  function update(dt, camera) {
    const p = TIME_PRESETS[targetPreset]
    const k = 1 - Math.exp(-dt * 2.2)
    if (autoCycle) {
      curElev = 24 * Math.sin(U.uTime.value * 0.045) + 4
      curAz += dt * 1.4
    } else {
      curElev += (p.elev - curElev) * k
      // Shortest angular path for azimuth
      let da = ((p.az - curAz + 540) % 360) - 180
      curAz += da * k
      curCov += (p.cov - curCov) * k
    }

    const er = THREE.MathUtils.degToRad(curElev)
    const ar = THREE.MathUtils.degToRad(curAz)
    const sunTrue = U.uSunTrue.value.set(Math.sin(ar) * Math.cos(er), Math.sin(er), -Math.cos(ar) * Math.cos(er)).normalize()
    const night = THREE.MathUtils.smoothstep(-curElev, -2, 12)
    U.uNight.value = night
    U.uCoverage.value = curCov
    U.uWind.value.set(U.uTime.value * 0.0024, U.uTime.value * 0.0011)

    // Light direction switches smoothly to high silvery moon at night
    const moonDir = new THREE.Vector3(0.36, 0.56, -0.74).normalize()
    U.uSunDir.value.copy(night > 0.5 ? moonDir : sunTrue)

    // Physically plausible solar color: rich molten gold-orange at low elevation, warm ivory at noon, silver-blue moon at night
    const low = 1 - THREE.MathUtils.clamp((curElev - 1) / 28, 0, 1)
    const dayCol = new THREE.Color().setRGB(
      1.0 + low * 0.45,
      0.95 - low * 0.44,
      0.86 - low * 0.66,
    )
    const moonCol = new THREE.Color(0.28, 0.40, 0.68)
    U.uSunColor.value.copy(dayCol).lerp(moonCol, night)

    sunLight.position.copy(U.uSunDir.value).multiplyScalar(1500).add(camera.position)
    sunLight.color.copy(U.uSunColor.value)
    sunLight.intensity = THREE.MathUtils.lerp(3.1 - low * 0.4, 0.72, night)
    hemiLight.color.setRGB(
      THREE.MathUtils.lerp(0.62 + low * 0.25, 0.14, night),
      THREE.MathUtils.lerp(0.76 - low * 0.18, 0.20, night),
      THREE.MathUtils.lerp(0.95 - low * 0.28, 0.36, night),
    )
    hemiLight.groundColor.setRGB(
      THREE.MathUtils.lerp(0.34 + low * 0.12, 0.08, night),
      THREE.MathUtils.lerp(0.28, 0.07, night),
      THREE.MathUtils.lerp(0.24, 0.11, night),
    )
    hemiLight.intensity = THREE.MathUtils.lerp(0.95, 0.45, night)

    // Keep cloud shell centered on camera
    cloudMesh.position.set(camera.position.x, 0, camera.position.z)

    // Update subtle interior mist when flying inside cloud altitude band
    const cy = camera.position.y
    if (cy > CLOUD_BASE - 40 && cy < CLOUD_TOP + 40) {
      const band = Math.sin(THREE.MathUtils.clamp((cy - CLOUD_BASE) / (CLOUD_TOP - CLOUD_BASE), 0, 1) * Math.PI)
      U.uCloudFog.value = THREE.MathUtils.lerp(U.uCloudFog.value, band * curCov * 0.0042, Math.min(1, dt * 4))
    } else {
      U.uCloudFog.value = THREE.MathUtils.lerp(U.uCloudFog.value, 0, Math.min(1, dt * 5))
    }

    // Re-render Sky LUT (tiny 128x64 pass — takes <0.05ms!)
    const prevTarget = renderer.getRenderTarget()
    renderer.setRenderTarget(lutRT)
    renderer.render(lutScene, lutCam)
    renderer.setRenderTarget(prevTarget)
  }

  return {
    update,
    setPreset,
    getPreset: () => TIME_PRESETS[targetPreset],
    nextPreset: () => setPreset(targetPreset + 1),
    toggleAuto: () => (autoCycle = !autoCycle),
    sunLight,
  }
}

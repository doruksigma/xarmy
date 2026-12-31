import * as THREE from 'three'
import { U, GLSL_COMMON } from './common.js'
import { BRIDGE1, BRIDGE2 } from './geo.js'

const WATER_VERT = /* glsl */ `
uniform float uTime;
uniform vec3 uDragonPos;
varying vec3 vW;
varying float vWaveH;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  // Subtle large-scale Gerstner vertical swell close to camera
  float dist = length(wp.xz - cameraPosition.xz);
  float lod = 1.0 - smoothstep(1400.0, 5200.0, dist);
  float w1 = sin(dot(wp.xz, vec2(0.022, 0.036)) + uTime * 1.45) * 0.42;
  float w2 = sin(dot(wp.xz, vec2(-0.041, 0.025)) + uTime * 1.85) * 0.28;
  float w3 = cos(dot(wp.xz, vec2(0.015, -0.052)) + uTime * 1.15) * 0.22;
  float h = (w1 + w2 + w3) * lod;
  wp.y += h;
  vWaveH = h;
  vW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`

const WATER_FRAG =
  GLSL_COMMON +
  /* glsl */ `
uniform float uFlapPulse;
varying vec3 vW;
varying float vWaveH;

// 6-octave animated capillary + swell wave normal for sparkling Bosphorus water.
vec3 waterNormal(vec2 p, float dist) {
  float fade = 1.0 - smoothstep(900.0, 6500.0, dist);
  float t = uTime;
  vec2 g = vec2(0.0);

  // Directional Bosphorus current swells (flowing gently south + wind chop)
  float p1 = dot(p, vec2(0.028, 0.044)) + t * 1.6;
  g += vec2(0.028, 0.044) * cos(p1) * 0.9;
  float p2 = dot(p, vec2(-0.051, 0.032)) + t * 2.1;
  g += vec2(-0.051, 0.032) * cos(p2) * 0.65;
  float p3 = dot(p, vec2(0.088, -0.064)) + t * 2.7;
  g += vec2(0.088, -0.064) * cos(p3) * 0.42 * fade;
  float p4 = dot(p, vec2(-0.145, -0.112)) + t * 3.4;
  g += vec2(-0.145, -0.112) * cos(p4) * 0.28 * fade;

  // Fine wind-driven sparkling micro-ripples
  float fFade = 1.0 - smoothstep(220.0, 2200.0, dist);
  if (fFade > 0.01) {
    vec2 q1 = p * 0.085 + vec2(t * 0.35, -t * 0.55);
    vec2 q2 = p * 0.19 - vec2(t * 0.48, t * 0.28);
    float n1 = vnoise(q1) - vnoise(q1 + vec2(0.35, 0.0));
    float n2 = vnoise(q1) - vnoise(q1 + vec2(0.0, 0.35));
    float m1 = vnoise(q2) - vnoise(q2 + vec2(0.35, 0.0));
    float m2 = vnoise(q2) - vnoise(q2 + vec2(0.0, 0.35));
    g += (vec2(n1, n2) * 0.22 + vec2(m1, m2) * 0.14) * fFade;
  }

  // Dynamic concentric downwash ripples when dragon flies low over the Bosphorus!
  vec2 dd = p - uDragonPos.xz;
  float dr = length(dd);
  float low = clamp(1.0 - uDragonPos.y / 65.0, 0.0, 1.0);
  if (low > 0.01 && dr < 95.0 && dr > 0.5) {
    float env = (1.0 - smoothstep(10.0, 95.0, dr)) * low;
    float ring = sin(dr * 0.52 - uTime * 9.5) * (0.45 + 0.85 * uFlapPulse);
    g += (dd / dr) * ring * env * 0.42;
  }

  return normalize(vec3(-g.x, 1.0, -g.y));
}

void main() {
  vec2 uvDepth = vW.xz / uWorld + 0.5;
  vec3 dm = texture2D(uDepthMap, clamp(uvDepth, 0.001, 0.999)).rgb;
  float depth = dm.r; // 0 = coast, 1 = deep channel
  float shore = dm.g;

  vec3 V = normalize(cameraPosition - vW);
  float dist = length(cameraPosition - vW);
  vec3 N = waterNormal(vW.xz, dist);
  vec3 L = normalize(uSunDir);

  float sh = cloudShadow(vW) * dragonShadow(vW);
  float ndotv = max(dot(N, V), 0.005);
  // Water Schlick Fresnel (F0 = 0.02)
  float fresnel = 0.02 + 0.98 * pow(1.0 - ndotv, 5.0);

  // Rich Bosphorus watercolor: jewel emerald-teal coastal shallows -> iconic deep turquoise-sapphire strait channel
  vec3 shallowCol = vec3(0.022, 0.25, 0.24);
  vec3 midCol = vec3(0.008, 0.105, 0.185);
  vec3 deepCol = vec3(0.003, 0.032, 0.082);
  vec3 waterBody = mix(shallowCol, midCol, smoothstep(0.0, 0.28, depth));
  waterBody = mix(waterBody, deepCol, smoothstep(0.22, 0.85, depth));
  float sss = pow(max(dot(V, -L + N * 0.45), 0.0), 3.6) * (0.35 + 0.65 * clamp(vWaveH + 0.5, 0.0, 1.0));
  waterBody *= (ambientLight(vec3(0,1,0)) * 1.15 + uSunColor * max(L.y, 0.06) * sh * 0.55);
  waterBody += vec3(0.015, 0.26, 0.23) * uSunColor * sss * (1.0 - uNight) * sh * 0.72;

  // Sky reflection from dynamic Sky-View LUT, balanced so jewel-toned Bosphorus water shines beneath!
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.02);
  vec3 skyRefl = skyLUT(R) * (0.48 + 0.52 * sh);

  vec3 col = mix(waterBody, skyRefl, clamp(fresnel * 0.74 + 0.05, 0.0, 0.80));

  // Blazing liquid-gold GGX sun glitter highway dancing across the Bosphorus waves!
  vec3 H = normalize(L + V);
  float ndoth = max(dot(N, H), 0.0);
  float glintSharp = pow(ndoth, 360.0) * 9.5;
  float glintMid = pow(ndoth, 42.0) * 1.15;
  float glintBroad = pow(ndoth, 12.0) * 0.18;
  col += uSunColor * (glintSharp + glintMid + glintBroad) * max(dot(N, L), 0.04) * sh;

  // Dynamic dragonfire molten orange reflection dancing on the waves!
  if (uFireI > 0.01) {
    vec3 fd = uFirePos - vW;
    float fl = length(fd);
    vec3 fH = normalize(fd / max(fl, 1.0) + V);
    float fSpec = pow(max(dot(N, fH), 0.0), 36.0) * 3.5 + 0.35;
    col += vec3(1.2, 0.44, 0.09) * uFireI * fSpec * (2800.0 / (2800.0 + fl * fl));
  }

  // Shimmering night-time city shoreline & iconic illuminated Bosphorus bridge reflections!
  float glowAmt = smoothstep(0.15, 0.92, uNight + (1.0 - clamp(uSunTrue.y * 5.0, 0.0, 1.0)) * 0.45);
  if (glowAmt > 0.01) {
    float ripple = 0.6 + 0.4 * sin(vW.z * 0.25 + N.x * 16.0 + uTime * 3.2);
    // Warm golden waterfront yalı reflections along both banks
    float bankGlow = smoothstep(0.28, 0.0, depth) * (0.55 + 0.45 * vnoise(vW.xz * 0.018));
    col += vec3(1.05, 0.56, 0.18) * bankGlow * glowAmt * ripple * (0.14 + 0.32 * fresnel);

    // 1st Bridge ruby-gold LED shimmer on the water
    float b1d = abs(vW.z - ${BRIDGE1.z.toFixed(1)});
    float b1x = 1.0 - smoothstep(480.0, 760.0, abs(vW.x - ${BRIDGE1.mid.toFixed(1)}));
    float b1Refl = exp(-b1d * 0.0085) * b1x * (0.65 + 0.35 * sin(vW.x * 0.04 + uTime * 2.0));
    vec3 b1Col = mix(vec3(1.2, 0.28, 0.32), vec3(1.2, 0.72, 0.22), 0.5 + 0.5 * sin(uTime * 0.45 + vW.x * 0.004));
    col += b1Col * b1Refl * glowAmt * (0.35 + 0.65 * fresnel);

    // 2nd Bridge turquoise-amber shimmer
    float b2d = abs(vW.z - ${BRIDGE2.z.toFixed(1)});
    float b2x = 1.0 - smoothstep(420.0, 680.0, abs(vW.x - ${BRIDGE2.mid.toFixed(1)}));
    float b2Refl = exp(-b2d * 0.0085) * b2x;
    col += vec3(0.22, 0.82, 1.15) * b2Refl * glowAmt * (0.28 + 0.55 * fresnel);
  }

  // Animated lacy shoreline surf foam & dragon low-pass whitewater spray!
  float fNoise = vnoise(vW.xz * 0.065 + vec2(uTime * 0.25, -uTime * 0.18));
  float surfWave = 0.5 + 0.5 * sin(depth * 52.0 - uTime * 2.6 + fNoise * 4.0);
  float shoreFoam = smoothstep(0.085, 0.005, depth) * smoothstep(0.32, 0.78, fNoise * 0.7 + surfWave * 0.55) * shore;
  // Dragon skim wake foam
  float dr = length(vW.xz - uDragonPos.xz);
  float skim = clamp(1.0 - uDragonPos.y / 36.0, 0.0, 1.0);
  float skimFoam = skim * (1.0 - smoothstep(6.0, 48.0, dr)) * (0.4 + 0.6 * fNoise) * (0.55 + 0.75 * uFlapPulse);
  float foam = clamp(shoreFoam * 0.85 + skimFoam * 0.9, 0.0, 1.0);
  vec3 foamCol = mix(vec3(0.82, 0.90, 0.96), vec3(1.0, 0.86, 0.74), 1.0 - clamp(uSunTrue.y * 4.0, 0.0, 1.0)) * (0.22 + 0.78 * (1.0 - uNight));
  col = mix(col, foamCol * (0.65 + 0.35 * sh), foam * 0.82);

  gl_FragColor = vec4(haze(col, vW), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

export function createWater(scene) {
  const flapUniform = { value: 0 }
  const geo = new THREE.PlaneGeometry(24000, 24000, 220, 220)
  geo.rotateX(-Math.PI / 2)
  const mat = new THREE.ShaderMaterial({
    uniforms: { ...U, uFlapPulse: flapUniform },
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.position.y = 0
  mesh.renderOrder = 1
  scene.add(mesh)
  return {
    mesh,
    setFlapPulse(v) {
      flapUniform.value = v
    },
  }
}

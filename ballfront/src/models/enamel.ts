import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
} from 'three'

// A single mipmapped tile shared by every piece. Mips average the tiny
// brush marks away before they could shimmer on a distant model.
function patina() {
  const side = 256
  const rgba = new Uint8Array(side * side * 4)
  let seed = 1936
  for (let i = 0; i < side * side; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    const x = i % side,
      y = i >> 8
    rgba[i * 4] = seed >>> 24
    rgba[i * 4 + 1] = 128 + 42 * Math.sin(((x + y) * Math.PI) / 2) + 30 * Math.cos(((y - x) * Math.PI) / 2)
    rgba[i * 4 + 2] = (seed >>> 8) & 255
    rgba[i * 4 + 3] = 255
  }
  const map = new DataTexture(rgba, side, side)
  map.generateMipmaps = true
  map.wrapS = map.wrapT = RepeatWrapping
  map.minFilter = LinearMipmapLinearFilter
  map.magFilter = LinearFilter
  map.needsUpdate = true
  return map
}
const grain = patina()

// Keep three's scene lights, but vary the surface finish across a single
// merged mesh. Brass and glass catch sharp highlights, cloth a soft sheen.
// The mapped flag has an additional occlusion pass under the cap and eyes.
export function enamel(material: MeshStandardMaterial) {
  material.onBeforeCompile = (program) => {
    program.uniforms.patinaMap = { value: grain }
    const varyings = 'varying vec3 vMini; varying float vGloss; varying float vHull;\n'
    program.vertexShader =
      varyings +
      '#ifndef USE_MAP\nattribute vec2 polish;\n#endif\n' +
      program.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vMini = position;
        #ifdef USE_MAP
          vGloss = .49; vHull = 0.;
        #else
          vGloss = polish.x; vHull = polish.y;
        #endif
      `,
      )
    program.fragmentShader =
      varyings +
      'uniform sampler2D patinaMap;\n' +
      program.fragmentShader
        .replace(
          '#include <metalnessmap_fragment>',
          `
          #include <metalnessmap_fragment>
          vec2 uvMini = vMini.xy + vMini.z * vec2(.48,-.85);
          vec3 chip = texture2D(patinaMap, uvMini * 1.13).rgb - .5;
          float scratch = texture2D(patinaMap, uvMini * .21).r - .5;
          float finish = clamp(vGloss + .1 * chip.z + .12 * scratch,.02,1.);
          float dry = 1. - finish;
          diffuseColor.rgb *= 1. + dry * (.25 * chip.x + .19 * chip.y + .20 * scratch);
          roughnessFactor = .68 - finish * .44;
          metalnessFactor = .045 + .36 * smoothstep(.64,1.,finish);
        `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
          // Rounded studio strip reflections in camera space keep highlights
          // legible when rotating the board. No extra lights or render pass.
          vec3 look = isOrthographic ? vec3(0.,0.,1.) : normalize(vViewPosition);
          vec3 ray = reflect(-look,normal);
          float edge = 1. - max(dot(normal,look),0.);
          float rim = edge*edge;
          float strip = smoothstep(.46 + finish*.22,1.,dot(ray,vec3(-.727,.644,.241)));
          float bounce = smoothstep(.32,1.,ray.y);
          vec3 reflection = mix(vec3(.96,.98,1.),diffuseColor.rgb,metalnessFactor*1.85);
          outgoingLight += reflection * (.082 * rim + finish *
            (.082 * bounce + .62 * strip*strip + .155 * rim));
          // Crisp sky-cyan edge-light against warm flag colours and brushed brass.
          float kicker = smoothstep(.38,.96,dot(ray,vec3(.79,.52,-.317)));
          outgoingLight += vec3(.40,.66,.90) * kicker * (rim + .11) * (.35 + .65 * finish);
          #ifdef USE_MAP
            float visor = smoothstep(.065,.203,vMini.y);
            vec2 eye = (vec2(abs(vMini.x),vMini.y) - vec2(.153,.005)) * vec2(6.,7.4);
            float recess = (1. - smoothstep(.68,1.14,length(eye))) * step(.24,vMini.z);
            outgoingLight *= (1. - .59*visor) * (1. - .44*recess);
            outgoingLight *= mix(vec3(.36,.36,.54),vec3(1.),smoothstep(-.434,-.16,vMini.y));
          #else
            if (vHull > .15 && vHull < .5) {
              outgoingLight *= mix(vec3(.65,.66,.74),vec3(1.),smoothstep(-.44,-.20,vMini.y));
            } else outgoingLight *= mix(vec3(.31,.34,.42),vec3(1.),smoothstep(.034,.335,vMini.y));
            if(vHull > .5) {
              // Sun occlusion from the turret and the track guards. Bound to
              // hull coordinates so the miniature never drags a shadow trail.
              vec2 d = max(abs(vMini.xz - vec2(.044,-.067)) - vec2(.178,.154), vec2(0.));
              float shade = 1. - smoothstep(.018,.134,length(d));
              float fender = smoothstep(.20,.275,abs(vMini.x)) * (1.-smoothstep(.18,.27,vMini.y));
              outgoingLight *= 1. - .53 * max(shade, fender);
            }
          #endif
          #include <opaque_fragment>
        `,
        )
  }
  return material
}

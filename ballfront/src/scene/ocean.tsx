import { useMemo } from 'react'
import { surfaceCommon, type Surface } from './surface'

const water =
  surfaceCommon +
  `
  varying vec2 vSea;
  varying vec2 vScreen;
  varying vec3 vWorldPos;
  void main() {
    vec2 p = vSea;
    vec2 flow = vec2(.0085, -.0125) * drift;
    vec3 swell = texture2D(paper, p / 20. + flow * .13).rgb;
    float d = coastDistance(p);
    float edge = min(min(p.x, span.x - p.x), min(p.y, span.y - p.y));
    // Avoid stretching shoreline samples beyond the atlas edge.
    d = mix(d, 1., smoothstep(.0, .24, -edge));
    float shelf = 1. - smoothstep(.01, .56, d * (.70 + .60 * swell.r));
    float sand = 1. - smoothstep(.003, .165, d);
    float shallow = 1. - smoothstep(.001, .045, d);

    // Rich sapphire deep sea fading into Mediterranean azure shelf and glowing turquoise shallows.
    vec3 deepSea = mix(vec3(.009, .052, .185), vec3(.024, .148, .355), swell.r);
    vec3 col = mix(deepSea, vec3(.026, .225, .455), shelf * shelf);
    col = mix(col, vec3(.062, .395, .545), sand * sand);
    col = mix(col, vec3(.145, .575, .645), shallow * .72);

    // Blend long swells with dual animated wind ripples to build a true 3D wave normal.
    vec3 N = vec3(0., 1., 0.);
    float foam = 0.;
    if (detailLevel > 0.) {
      vec2 uv = vec2(p.x + .19 * p.y, p.y * 2.45) / 6.4;
      vec4 wave = texture2D(paper, uv + flow);
      vec4 back = texture2D(paper, uv * vec2(1.88, 1.34) - flow * .82);
      vec2 tilt = ((wave.ab - .5) + (back.ab - .5) * .76) * vec2(.82, 1.15);
      N = normalize(vec3(tilt.x * .34 * detailLevel, 1., tilt.y * .34 * detailLevel));
      col *= 1. + detailLevel * (.24 * tilt.y - .14 * tilt.x + .16 * (wave.r - back.r));

      // Animated shoreline surf waves and lacy white sea foam.
      float rim = d * 30. + drift * .28 + .52 * wave.r + .36 * back.r;
      float filterWidth = max(.034, fwidth(rim));
      float surf = 1. - smoothstep(.016, .078 + filterWidth, abs(fract(rim) - .5));
      surf *= .115 / (.058 + filterWidth) * smoothstep(.62, 1.24, wave.r + back.r);
      foam = max(.62 * (1. - smoothstep(.0, .016, d)), surf) * sand * detailLevel;
      col *= .74 + .26 * smoothstep(.003, .042, d);
    }

    // View-dependent Fresnel sky reflection and crisp golden sun glitter across the waves.
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 sunDir = normalize(vec3(-.56, .52, .65));
    vec3 H = normalize(sunDir + V);
    float ndotv = max(dot(N, V), .02);
    float fresnel = pow(1. - ndotv, 3.2) * (.32 + .52 * detailLevel);
    vec3 skyReflect = mix(vec3(.28, .58, .86), vec3(.78, .90, .98), clamp(fresnel * 1.4, 0., 1.));
    col = mix(col, skyReflect, clamp(fresnel * .62, 0., .58));

    float glintSharp = pow(max(dot(N, H), 0.), 115.);
    float glintBroad = pow(max(dot(N, H), 0.), 20.);
    col += (vec3(1.25, 1.08, .78) * glintSharp * .95 + vec3(.42, .56, .70) * glintBroad * .26) * (.32 + .68 * detailLevel);

    col = mix(col, vec3(.86, .95, 1.), .48 * foam);
    // Let the edge of the theatre blend into open ocean in the wide view.
    col *= .48 + .52 * smoothstep(-3., 0., edge);
    vec3 lit = daylight(col, p, vScreen);
    gl_FragColor = vec4(aerialHaze(lit, vWorldPos), 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`
const vertex = `
  varying vec2 vSea;
  varying vec2 vScreen;
  varying vec3 vWorldPos;
  void main(){
    vec4 wp = modelMatrix * vec4(position, 1.);
    vSea = wp.xz;
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
    vScreen = gl_Position.xy;
  }
`
export function Ocean({ surface }: { surface: Surface }) {
  const { x: width, y: height } = surface.span.value
  // Pass via constructor. Assigning JSX uniforms would copy the wrappers
  // and disconnect updates to the shared clock and asynchronous textures.
  const shader = useMemo(() => ({ uniforms: surface }), [surface])
  return (
    <mesh position={[width / 2, 0, height / 2]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={10}>
      <planeGeometry args={[width * 16, height * 16]} />
      <shaderMaterial vertexShader={vertex} fragmentShader={water} args={[shader]} />
    </mesh>
  )
}

import { useMemo } from 'react'
import type { Surface } from './surface'

const vertex = `
  varying vec3 ray;
  void main() {
    vec2 lens = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
    ray = vec3(position.xy / lens, -1.) * mat3(viewMatrix);
    gl_Position = vec4(position.xy, 1., 1.);
  }
`
const fragment = `
  const vec3 horizon = vec3(.74, .88, .96);
  const vec3 sunDirection = normalize(vec3(-.56, .52, .65));
  vec3 clearSky(float h, float sun) {
    vec3 mid = vec3(.34, .64, .91);
    vec3 zenith = vec3(.095, .31, .70);
    vec3 sky = mix(horizon, mid, smoothstep(0., .32, h));
    sky = mix(sky, zenith, smoothstep(.20, .95, pow(clamp(h, 0., 1.), .68)));
    // Warm golden atmospheric Mie scattering around the sun and horizon.
    float mie = pow(sun, 4.5) * (1. - .52 * h);
    sky += vec3(.42, .30, .14) * mie;
    sky += vec3(.18, .12, .06) * pow(1. - clamp(h, 0., 1.), 5.5) * (.45 + .55 * sun);
    return sky;
  }
  uniform sampler2D paper;
  uniform float drift, detailLevel;
  varying vec3 ray;
  void main() {
    vec3 d = normalize(ray);
    float h = max(0., d.y);
    float sun = max(0., dot(d, sunDirection));
    vec3 sky = clearSky(h, sun);
    vec2 wind = vec2(.0018, .0008) * drift;
    vec2 uv = .122 * d.xz / (h + .072) - wind;
    float base = texture2D(paper, uv).r;
    float billows = texture2D(paper, uv * 3.15 - .46 * wind).r - .5;
    float fine = texture2D(paper, uv * 7.8 + .25 * wind).r - .5;
    float density = base + .48 * billows + .16 * fine;
    float edge = texture2D(paper, uv + sunDirection.xz * .095).r;
    float cover = smoothstep(.47, .62, density);
    float rim = smoothstep(-.06, .14, base - edge + .34 * billows);
    float peak = 1. - smoothstep(.52, .81, density);
    // Warm sunlit cream-gold tops with soft atmospheric blue-lavender bases and silver solar lining.
    vec3 cloudShade = mix(vec3(.36, .49, .68), vec3(.52, .62, .77), h);
    vec3 cloudLit = vec3(1.06, 1.01, .93) + vec3(.32, .22, .09) * pow(sun, 6.);
    vec3 clouds = mix(cloudShade, cloudLit, clamp(.60 * rim + .42 * peak, 0., 1.));
    // Delicate high-altitude cirrus streaks.
    float cirrus = smoothstep(.58, .82, texture2D(paper, uv * vec2(1.4, .55) - wind * .35).r) * .22 * smoothstep(.05, .35, h);
    sky = mix(sky, vec3(.98, .97, .94), cirrus);
    sky = mix(sky, clouds, cover * .93);
    float disk = smoothstep(.99976, .99989, sun);
    sky += vec3(1.15, .90, .55) * (2.1 * disk + .68 * pow(sun, 220.) + .22 * pow(sun, 28.)) * (1. - .92 * cover);
    sky = mix(horizon, sky, smoothstep(.002, .135, h));
    gl_FragColor = vec4(sky, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function Sky({ surface }: { surface: Surface }) {
  const shader = useMemo(() => ({ uniforms: surface }), [surface])
  return (
    <mesh frustumCulled={false} renderOrder={11}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial args={[shader]} vertexShader={vertex} fragmentShader={fragment} depthWrite={false} />
    </mesh>
  )
}

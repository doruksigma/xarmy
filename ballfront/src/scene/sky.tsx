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
  const vec3 horizon = vec3(.788,.886,.93);
  const vec3 sunDirection = normalize(vec3(-.56,.52,.65));
  vec3 clearSky(float h, float sun) {
    vec3 zenith = vec3(.19,.45,.75);
    vec3 sky = mix(horizon, zenith, pow(clamp(h, 0., 1.), .52));
    return sky + vec3(.32,.24,.12) * pow(sun, 6.) * (1. - .6 * h);
  }
  uniform sampler2D paper;
  uniform float drift, detailLevel;
  varying vec3 ray;
  void main() {
    vec3 d = normalize(ray);
    float h = max(0., d.y);
    float sun = max(0., dot(d, sunDirection));
    vec3 sky = clearSky(h, sun);
    vec2 wind = vec2(.0016,.0007) * drift;
    vec2 uv = .126 * d.xz / (h + .069) - wind;
    float base = texture2D(paper, uv).r;
    float billows = texture2D(paper, uv*3.28 - .44*wind).r - .5;
    float density = base + .49 * billows;
    float edge = texture2D(paper, uv + sunDirection.xz * .089).r;
    float cover = smoothstep(.49,.60,density);
    float rim = smoothstep(-.055,.13, base - edge + .31*billows);
    float peak = 1.-smoothstep(.535,.79,density);
    vec3 clouds = mix(vec3(.348,.492,.661),vec3(.987,.968,.915),.59*rim+.41*peak);
    sky = mix(sky,clouds,cover*.95);
    float disk = smoothstep(.999805,.99989,sun);
    sky += vec3(1.,.80,.48) * (1.72*disk + .58*pow(sun,291.)) * (1.-.97*cover);
    sky = mix(horizon,sky,smoothstep(.002,.126,h));
    gl_FragColor = vec4(sky,1.);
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

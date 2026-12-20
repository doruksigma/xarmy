import { useMemo } from 'react'
import type { Surface } from './surface'

// A camera-centred sky at the far plane. Only sky pixels survive the depth
// test. Looking around changes the view of the clouds, not their direction.
const vertex = `
  varying vec3 ray;
  void main() {
    vec2 lens = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
    ray = vec3(position.xy / lens, -1.) * mat3(viewMatrix);
    gl_Position = vec4(position.xy, 1., 1.);
  }
`
const fragment = `
  uniform sampler2D paper;
  uniform float drift, detailLevel;
  varying vec3 ray;
  void main() {
    vec3 d = normalize(ray);
    float h = max(0., d.y);
    float sun = max(0., dot(d, normalize(vec3(.45, .31, -.84))));
    vec3 blue = mix(vec3(.19,.55,.92), vec3(.043,.275,.70), smoothstep(.01, .32, h));
    blue += vec3(.48,.27,.07) * pow(sun, 13.);
    // Project the board's mipmapped weather field onto a high cloud layer.
    vec2 uv = .097 * d.xz / (h + .12) - vec2(.0016, .0007) * drift;
    float cloud = texture2D(paper, uv).r;
    if (detailLevel > 0.) {
      cloud += .25 * (texture2D(paper, uv.yx * 2.7 + .00075 * drift).r - .5);
    }
    float rim = smoothstep(-.07, .12, cloud - texture2D(paper, uv * .948).r);
    vec3 lit = mix(vec3(.67,.80,.93), vec3(1.,.986,.93), rim);
    vec3 sky = mix(blue, lit, .84 * smoothstep(.435, .63, cloud));
    // Match the fog over water, buildings and terrain at the horizon.
    sky = mix(vec3(.584,.761,.847), sky, smoothstep(.0,.069,h));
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

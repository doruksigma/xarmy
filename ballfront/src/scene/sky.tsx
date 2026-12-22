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
    vec3 towardsSun = normalize(vec3(-.425, .15, -1.));
    float sun = max(0., dot(d, towardsSun));
    vec3 blue = mix(vec3(.203,.522,.9), vec3(.013,.127,.46), smoothstep(.015, .39, h));
    blue += vec3(.44,.212,.03) * pow(sun, 14.);
    // Two independently moving cloud scales share the board's mipmapped noise.
    vec2 uv = .096 * d.xz / (h + .115) - vec2(.0016, .0007) * drift;
    float density = texture2D(paper, uv).r;
    float billows = texture2D(paper, uv.yx * 2.7 + .00075 * drift).r;
    float cloud = density + .51 * (billows - .5);
    if (detailLevel > 0.) cloud += .24 * (texture2D(paper, uv * 7.).r - .5);
    float rim = smoothstep(-.14, .08, density - texture2D(paper, uv * .92).r);
    vec3 lit = mix(vec3(.47,.658,.91), vec3(1.,.984,.928), rim);
    float cover = smoothstep(.513, .648, cloud);
    vec3 sky = mix(blue, lit, .94 * cover);
    float disk = smoothstep(.99933,.9995,sun);
    sky += vec3(1.,.80,.48) * (1.5 * disk + .53 * pow(sun, 126.)) * (1.-.75*cover);
    // Match the fog over water, buildings and terrain at the horizon.
    // A cool-to-warm aerial gradient also fills the space between
    // distant terrain and the true horizon when looking down a little.
    vec3 air = mix(vec3(.584,.761,.847), vec3(.742,.806,.823), smoothstep(-.025,.028,d.y));
    sky = mix(air, sky, smoothstep(.0,.088,h));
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

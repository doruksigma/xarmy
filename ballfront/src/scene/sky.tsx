import { useMemo } from 'react'
import { atmosphere, type Surface } from './surface'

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
const fragment = atmosphere + `
  uniform sampler2D paper;
  uniform float drift, detailLevel;
  varying vec3 ray;
  void main() {
    vec3 d = normalize(ray);
    float h = max(0., d.y);
    float sun = max(0., dot(d, sunDirection));
    vec3 sky = clearSky(h, sun);

    // Project into two wind layers. The fine cloud edge and its shading
    // come from the same density field, so contours never swim apart.
    vec2 wind = vec2(.0016,.0007) * drift;
    vec2 uv = .126 * d.xz / (h + .069) - wind;
    float base = texture2D(paper, uv).r;
    float billows = texture2D(paper, uv*3.28 - .44*wind).r - .5;
    float density = base + .49 * billows;
    float edge = texture2D(paper, uv + sunDirection.xz * .089).r;
    float wisps = 0.;
    if (detailLevel > 0.) {
      density += (texture2D(paper, uv * 9. - wind).r - .5) * .19;
      vec2 high = vec2(d.x + .42*d.z, d.z) * vec2(.087,.39) / (.1+h);
      wisps = smoothstep(.53,.81,texture2D(paper, high+wind).r) * detailLevel;
    }
    sky = mix(sky,vec3(.932,.946,.972),.27 * wisps);
    float cover = smoothstep(.49,.60,density);
    float rim = smoothstep(-.055,.13, base - edge + .31*billows);
    float peak = 1.-smoothstep(.535,.79,density);
    float translucency = pow(sun,18.);
    vec3 clouds = mix(vec3(.348,.492,.661),vec3(.987,.968,.915),.59*rim+.41*peak);
    clouds += vec3(.27,.195,.107) * (rim * peak + translucency);
    sky = mix(sky,clouds,cover*.98);
    float disk = smoothstep(.999805,.99989,sun);
    sky += vec3(1.,.80,.48) * (1.72*disk + .58*pow(sun,291.)) * (1.-.97*cover);

    // Match Three's fog at the horizon, with a thinner warm scattering band.
    float air = exp(-54. * (h-.06) * (h-.06));
    sky += vec3(.122,.063,.013) * air * (1.-.58*cover);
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

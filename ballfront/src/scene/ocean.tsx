import { useMemo } from 'react'
import { surfaceCommon, type Surface } from './surface'

const water =
  surfaceCommon +
  `
  varying vec2 vSea;
  varying vec2 vScreen;
  void main() {
    vec2 p = vSea;
    vec2 flow = vec2(.007, -.011) * drift;
    vec3 swell = texture2D(paper, p / 21. + flow * .12).rgb;
    float d = coastDistance(p);
    float edge = min(min(p.x, span.x-p.x), min(p.y, span.y-p.y));
    // Avoid stretching shoreline samples beyond the atlas edge.
    d = mix(d, 1., smoothstep(.0, .24, -edge));
    float shelf = 1. - smoothstep(.01,.53,d * (.73 + .62*swell.r));
    float sand = 1. - smoothstep(.003,.138,d);
    vec3 sea = mix(vec3(.004,.024,.073),vec3(.01,.142,.235),swell.r);
    vec3 col = mix(sea,vec3(.012,.259,.361),shelf*shelf);
    col = mix(col,vec3(.092,.566,.512),sand*sand);

    // Blend long swells with shorter wind ripples. BA encodes the two
    // gradients, so two samples give the surface normal without derivatives.
    vec2 tilt = vec2(0.);
    float foam = 0.;
    if (detailLevel > 0.) {
      vec2 uv = vec2(p.x + .19*p.y, p.y*2.65) / 7.;
      vec4 wave = texture2D(paper, uv + flow);
      vec4 back = texture2D(paper, uv*vec2(1.91,1.38) - flow*.79);
      tilt = ((wave.ab - .5) + (back.ab - .5)*.72) * vec2(.78,1.13);
      col *= 1. + detailLevel * (.51*tilt.y - .27*tilt.x + .28*(wave.r-back.r));
      float sun = smoothstep(.27,.57,tilt.y - tilt.x*.62);
      col += sun * detailLevel * vec3(.68,.79,.83) * (.28 + .51*swell.r);
      // Filter thin surf bands and let the crests break into small patches.
      float rim = d * 29. + drift*.23 + .49*wave.r + .34*back.r;
      float filterWidth = max(.036, fwidth(rim));
      float surf = 1. - smoothstep(.017,.073+filterWidth, abs(fract(rim)-.5));
      surf *= .096 / (.06 + filterWidth) * smoothstep(.68,1.28,wave.r+back.r);
      foam = max(.51*(1.-smoothstep(.0,.014,d)), surf) * sand * detailLevel;
      col *= .64 + .36 * smoothstep(.003,.044,d);
    }

    if (!isOrthographic) {
      vec3 view = normalize(cameraPosition - vec3(p.x,0.,p.y));
      vec3 N = normalize(vec3(tilt.x,1.,tilt.y));
      vec3 R = reflect(-view,N);
      float spec = clamp(dot(R,sunDirection),0.,1.);
      float fresnel = .026 + .91 * pow(1. - clamp(dot(view,N),0.,1.),5.);
      // Reflect the atmosphere analytically. No mirror camera or second pass.
      vec3 air = clearSky(abs(R.y),spec);
      col = mix(col,air,fresnel*.85);
      col += vec3(1.,.865,.634) * (.26 * pow(spec,18.) + 1.77 * pow(spec,246.));
    }
    col = mix(col,vec3(.692,.937,.98),.81*foam);
    vec2 g = abs(fract(vSea/7.5)-.5);
    vec2 scale = max(fwidth(vSea/7.5),vec2(.00001));
    vec2 line = smoothstep(vec2(0.),scale*.73,g);
    col += float(isOrthographic) * .041 * (1. - .7*page) * (1.-min(line.x,line.y));
    // Let the edge of the theatre blend into open ocean in the wide view.
    col *= .45 + .55*smoothstep(isOrthographic ? -3. : -35.,0.,edge);
    gl_FragColor = vec4(daylight(col, p, vScreen),1.);
    #include <colorspace_fragment>
  }
`
const vertex = `
  varying vec2 vSea;
  varying vec2 vScreen;
  void main(){
    vec4 wp = modelMatrix*vec4(position,1.);
    vSea = wp.xz;
    gl_Position = projectionMatrix*viewMatrix*wp;
    vScreen = gl_Position.xy * projectionMatrix[3][3];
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

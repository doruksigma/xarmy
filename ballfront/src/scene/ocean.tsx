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
    float shelf = 1. - smoothstep(.0,.55,d * (.79 + .52*swell.r));
    float sand = 1. - smoothstep(.003,.13,d);
    vec3 sea = mix(vec3(.006,.033,.105),vec3(.012,.153,.272),swell.r);
    vec3 col = mix(sea,vec3(.012,.31,.44),shelf*shelf);
    col = mix(col,vec3(.059,.52,.551),sand*sand);
    if (detailLevel > 0.) {
      vec2 uv = vec2(p.x+.23*p.y, p.y*3.25) / 13.;
      vec3 wave = texture2D(paper, uv+flow).rgb;
      vec3 back = texture2D(paper, uv*1.54-flow*.68).rgb;
      float slope = wave.b + back.b;
      float sun = smoothstep(1.3,1.64,slope) * (.4 + swell.r);
      col *= 1. + (slope - 1.) * .43 * detailLevel;
      col += sun * detailLevel * vec3(.89,.91,.85);
      // Break the shore waves into windblown crests, using the same two
      // moving textures. Filter sub-pixel crests as they reach the horizon.
      float rim = d * 31. - drift * .21 + wave.r * .34 + back.r * .15;
      float pulse = abs(fract(rim) - .5);
      float filterWidth = max(.04, fwidth(rim));
      float surf = 1. - smoothstep(.013, .061 + filterWidth, pulse);
      surf *= .088 / (.055 + filterWidth) * smoothstep(.67,1.34,wave.r + back.r);
      col += vec3(.49,.8,.77) * surf * sand * detailLevel;
      // Shade below the cut edge, but leave a bright strip of foam.
      col *= .76 + .24 * smoothstep(.003,.025,d);
    }

    if(!isOrthographic) {
      vec3 view = normalize(cameraPosition-vec3(vSea.x,0.,vSea.y));
      float glancing = pow(1. - clamp(view.y,0.,1.), 3.);
      col = mix(col,vec3(.25,.66,.97),.54 * glancing);
      float light = max(0., dot(view.xz, normalize(vec2(.48,1.))));
      float sparkle = smoothstep(.57,.76,swell.b);
      col += vec3(.88,.68,.38) * pow(light,46.) * (.22+sparkle) * glancing;
    }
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

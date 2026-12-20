import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { Vector2 } from 'three'

const water = `
  varying vec2 vSea;
  varying vec2 vScreen;
  uniform float time;
  uniform float detail;
  uniform float grid;
  uniform vec2 span;
  // A broad turquoise wash and short, broken silver reflections in world
  // space. No texture readback, environment maps or reflection render pass.
  float hash(vec2 cell) {
    vec3 p=fract(vec3(cell.xyx)*vec3(.1031,.1030,.0973));
    p+=dot(p,p.yzx + 33.33);
    return fract((p.x+p.y)*p.z);
  }
  float waves(vec2 p) {
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),
      mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);
  }
  float gleam(vec2 p) {
    vec2 id=floor(p);
    float k=hash(id);
    vec2 t=fract(p);
    t.y+=.06*sin(t.x*4.+k*9.+time*.4);
    float intensity=max(0.,sin(time*1.6+k*122.));
    float width=.105+intensity*.14;
    return smoothstep(.6,1.,k)*intensity*
      (1.-smoothstep(.027,.082,abs(t.y-.5)))*
      (1.-smoothstep(.02,width,abs(t.x-.5)));
  }
  void main() {
    vec2 p=vSea + vec2(time*.025,-time*.014);
    float wash = waves(p*.065)*.6 + waves(p*.24)*.4;
    float b = smoothstep(.1,1.,wash*.82 + .3*(.5-.5*vScreen.y));
    vec3 col=mix(vec3(.035,.275,.44),vec3(.14,.655,.725),b);
    float spark = gleam(vec2(p.x*.75+p.y*.12,p.y*2.35))+
      gleam(vec2(p.x*1.3-p.y*.25,p.y*4.+5.))*.45;
    col+=spark*detail*vec3(.6,.64,.66);
    vec2 g=abs(fract(vSea/7.5)-.5);
    vec2 scale=max(fwidth(vSea/7.5),vec2(.00001));
    vec2 line=smoothstep(vec2(0.),scale*.73,g);
    float mark=1.-min(line.x,line.y);
    col+=.068*grid*mark;
    float edge=min(min(vSea.x,span.x-vSea.x),min(vSea.y,span.y-vSea.y));
    col=mix(col*.47, col,smoothstep(-3.,0.,edge));
    gl_FragColor=vec4(col,1.);
    #include <colorspace_fragment>
  }
`
const vertex = `
  varying vec2 vSea;
  varying vec2 vScreen;
  void main(){
    vec4 wp=modelMatrix*vec4(position,1.);
    vSea=wp.xz;
    gl_Position=projectionMatrix*viewMatrix*wp;
    vScreen=gl_Position.xy/gl_Position.w;
  }
`
export function Ocean({ width, height, menu }: { width: number; height: number; menu: boolean }) {
  const uniforms = useMemo(
    () => ({
      time: { value: 0 },
      detail: { value: 1 },
      grid: { value: 0 },
      span: { value: new Vector2(width, height) },
    }),
    [width, height],
  )
  useFrame(({ clock, camera }) => {
    uniforms.time.value = clock.elapsedTime
    uniforms.detail.value = Math.min(1, Math.max(0, (camera.zoom - 8) / 15))
    uniforms.grid.value = menu ? 0.35 : 0.78
  })
  return (
    <mesh position={[width / 2, 0, height / 2]} rotation={[-Math.PI / 2, 0, 0]} renderOrder={10}>
      <planeGeometry args={[width * 5, height * 5]} />
      <shaderMaterial vertexShader={vertex} fragmentShader={water} uniforms={uniforms} />
    </mesh>
  )
}

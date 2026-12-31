import * as THREE from 'three'

// Global uniforms shared (by reference) across every custom shader.
export const U = {
  uTime: { value: 0 },
  uNight: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) }, // light direction (sun or moon)
  uSunTrue: { value: new THREE.Vector3(0, 1, 0) }, // real sun direction for scattering
  uSunColor: { value: new THREE.Color(1, 1, 1) },
  uSkyLUT: { value: null },
  uWeather: { value: null },
  uNoise3D: { value: null },
  uWind: { value: new THREE.Vector2() },
  uCoverage: { value: 0.5 },
  uShadowMap: { value: null },
  uShadowMatrix: { value: new THREE.Matrix4() },
  uDragonPos: { value: new THREE.Vector3() },
  uFirePos: { value: new THREE.Vector3() },
  uFireI: { value: 0 },
  uCloudFog: { value: 0 },
  uDepthMap: { value: null },
  uWorld: { value: 24000 },
}

export const CLOUD_BASE = 390
export const CLOUD_TOP = 1180

export const GLSL_COMMON = /* glsl */ `
uniform float uTime, uNight, uFireI, uCloudFog, uCoverage, uWorld;
uniform vec3 uSunDir, uSunTrue, uSunColor, uFirePos, uDragonPos;
uniform sampler2D uSkyLUT, uWeather, uShadowMap, uDepthMap;
uniform mat4 uShadowMatrix;
uniform vec2 uWind;
#define CLOUD_BASE ${CLOUD_BASE.toFixed(1)}
#define CLOUD_TOP ${CLOUD_TOP.toFixed(1)}
float hash12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float hash13(vec3 p3){ p3=fract(p3*.1031); p3+=dot(p3,p3.zyx+31.32); return fract((p3.x+p3.y)*p3.z); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x),f.y); }
vec3 skyLUT(vec3 d){
  float az=atan(d.x,-d.z)/6.2831853+.5;
  float e=asin(clamp(d.y,-1.,1.));
  float v=.5+.5*sign(e)*sqrt(abs(e)/1.5707963);
  return texture2D(uSkyLUT,vec2(az,v)).rgb;
}
float cloudCover(vec2 xz){
  float w=texture2D(uWeather,xz/17000.+uWind*.6).r;
  return clamp((w-(1.-uCoverage))/max(uCoverage,.05)*1.6,0.,1.);
}
float cloudShadow(vec3 wp){
  vec3 L=uSunTrue; if(L.y<.02) return 1.;
  float t=(900.-wp.y)/L.y;
  float c=cloudCover(wp.xz+L.xz*t);
  return 1.-.72*smoothstep(.05,.55,c);
}
float dragonShadow(vec3 wp){
  vec4 s=uShadowMatrix*vec4(wp,1.);
  vec2 uv=s.xy*.5+.5;
  if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) return 1.;
  float r=.003+.014*clamp(length(wp-uDragonPos)/260.,0.,1.);
  float a=texture2D(uShadowMap,uv).r*.28;
  a+=texture2D(uShadowMap,uv+vec2(r,0)).r*.18; a+=texture2D(uShadowMap,uv-vec2(r,0)).r*.18;
  a+=texture2D(uShadowMap,uv+vec2(0,r)).r*.18; a+=texture2D(uShadowMap,uv-vec2(0,r)).r*.18;
  return 1.-a*.78*(1.-uNight*.8);
}
vec3 fireLight(vec3 wp, vec3 n){
  if(uFireI<=0.) return vec3(0.);
  vec3 d=uFirePos-wp; float l=length(d);
  return vec3(1.,.42,.1)*uFireI*(max(dot(n,d/l),0.)*.8+.2)*(900./(900.+l*l));
}
vec3 haze(vec3 col, vec3 wp){
  vec3 d=wp-cameraPosition; float dist=length(d); vec3 rd=d/max(dist,.001);
  float b=1./950.;
  float a=5.2e-5*(1.+uNight*.45);
  float cy=max(cameraPosition.y,0.);
  float ry=abs(rd.y)<1e-4?1e-4:rd.y;
  float od=a*exp(-b*cy)*(1.-exp(-b*ry*dist))/(b*ry);
  od+=dist*uCloudFog;
  float f=1.-exp(-od);
  vec3 fc=skyLUT(normalize(vec3(rd.x,max(rd.y,.028),rd.z)));
  float mu=max(dot(rd,uSunTrue),0.);
  fc+=uSunColor*pow(mu,8.)*.34*(1.-uNight);
  fc=mix(fc,vec3(.74,.76,.80)*(.15+.85*(1.-uNight))*max(uSunColor.g,.08)*1.25,uCloudFog>0.?clamp(uCloudFog*60.,0.,.92):0.);
  return mix(col,fc,clamp(f,0.,.88));
}
vec3 ambientLight(vec3 n){
  vec3 s=skyLUT(normalize(vec3(n.x,abs(n.y)*.55+.30,n.z)));
  vec3 groundBounce=mix(vec3(.12,.14,.09),vec3(.02,.03,.05),uNight);
  vec3 a=mix(groundBounce,s*.82,clamp(n.y*.5+.5,0.,1.))+uSunColor*.045*(1.-abs(n.y));
  return a+uNight*vec3(.012,.018,.032);
}
vec3 shadeLit(vec3 alb, vec3 n, vec3 wp, float spec, float rough, float sh){
  vec3 L=uSunDir; vec3 V=normalize(cameraPosition-wp);
  float nl=max(dot(n,L),0.);
  vec3 H=normalize(L+V);
  float p=mix(180.,8.,rough);
  float sp=pow(max(dot(n,H),0.),p)*spec*(p+8.)/50.;
  float fr=.04+.96*pow(1.-max(dot(n,V),0.),5.);
  vec3 col=alb*(uSunColor*nl*sh+ambientLight(n)+fireLight(wp,n));
  col+=uSunColor*sp*nl*sh*(.4+fr);
  col+=skyLUT(reflect(-V,n)*vec3(1,1,1))*fr*spec*.25;
  return col;
}
`

export function patchStandard(mat, { shadow = true } = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U)
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHW;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 hw=vec4(transformed,1.);
        #ifdef USE_INSTANCING
        hw=instanceMatrix*hw;
        #endif
        vHW=(modelMatrix*hw).xyz;`,
      )
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vHW;\n' + GLSL_COMMON)
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        ${shadow ? 'float shF=cloudShadow(vHW)*dragonShadow(vHW); reflectedLight.directDiffuse*=shF; reflectedLight.directSpecular*=shF;' : ''}`,
      )
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb=haze(gl_FragColor.rgb,vHW);')
  }
  return mat
}

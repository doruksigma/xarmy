import * as T from "three";

// World-space sky directions, independent of pilot position. XYZ are the
// vector to the planet's centre; W is its radius in the same units.
const worlds = [
  [0.36, -1.35, -1.18, 1.63],
  [-0.22, -0.47, -1.4, 0.95],
  [0.57, -0.86, -1.35, 1.28],
  [0.32, -0.07, -1.84, 0.58],
  [-0.13, -0.015, -1.35, 0.47],
] as const;

// Draw only the unobstructed far plane. Ray/sphere intersections keep the
// near-orbit horizon smooth at any screen resolution without a tessellated
// planet, a cube map, a depth prepass or a postprocessing framebuffer.
const vertex = /* glsl */ `
varying vec3 viewRay;
varying vec2 aperture;
varying vec3 source;
uniform vec3 sun;
void main(){
  aperture = position.xy / vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
  viewRay = vec3(aperture,-1.) * mat3(viewMatrix);
  source = mat3(viewMatrix)*sun;
  gl_Position = vec4(position.xy,1.,1.);
}`;

const fragment = /* glsl */ `
varying vec3 viewRay;
varying vec2 aperture;
varying vec3 source;
uniform vec4 world;
uniform float chronos;
uniform vec3 sun;
uniform sampler2D galactic;
uniform sampler2D surface;
#if SECTOR == 0
uniform sampler2D cities;
uniform sampler2D weather;
#endif

vec2 coordinates(vec3 p){
  return vec2(.5+atan(p.x,p.z)*.15915494, .5+asin(clamp(p.y,-1.,1.))*.31830989);
}

vec3 space(vec3 d){
  vec3 tilted = vec3(.95394*d.x-.30*d.y,.30*d.x+.95394*d.y,d.z);
  vec2 uv = coordinates(vec3(-tilted.x,tilted.y,-tilted.z));
  uv.x += .62;
  uv.y -= .07*sin(3.14159*uv.y);
  vec3 spiral = texture2D(galactic,uv).rgb;
  #if SECTOR == 1
    spiral = spiral.bgr*vec3(1.,.78,.6);
  #elif SECTOR == 2
    spiral *= vec3(.42,1.23,.95);
  #elif SECTOR == 3
    spiral = spiral.rbg*vec3(.94,.54,1.6);
  #elif SECTOR == 4
    spiral = spiral.bgr*vec3(.86,.42,1.);
  #endif
  return vec3(.008,.017,.043)+spiral*.40;
}

// A compact diffraction profile. Offset in camera space so the horizontal
// streak and the glints stay aligned with the virtual camera lens.
vec3 sunGlare(vec3 ray){
  #if SECTOR == 4
    return vec3(0.);
  #else
    float dist = max(length(ray-sun),.002);
    vec3 lamp = vec3(1.,.79,.58);
    vec3 scatter = lamp*(.013/dist + .31*exp(-dist*16.)+1.62*exp(-dist*93.));
    scatter += vec3(1.6)*(1.-smoothstep(.012,.017,dist));
    if(source.z < -.35){
      vec2 pos = source.xy / -source.z;
      vec2 ds = aperture-pos;
      float streak = exp(-abs(ds.y)*275.)*exp(-abs(ds.x)*5.3);
      float ghost = length(aperture+pos*.61);
      float glare = exp(-abs(ghost-.09)*125.)*.032+exp(-ghost*10.)*.03;
      float rayAngle=atan(ds.x,ds.y);
      float blades = pow(abs(sin(rayAngle*4.)),33.);
      scatter += vec3(.44,.62,.86)*(streak + glare*smoothstep(.35,.75,-source.z));
      scatter += .26*blades*lamp*exp(-dist*17.);
    }
    return scatter;
  #endif
}

#if SECTOR == 0
vec3 earth(vec3 n, vec3 d, float facing, float cosine){
  // Optical compression toward the horizon. The entire visible spherical
  // cap fits the survey and there is no texture seam over either pole.
  vec3 up = normalize(-world.xyz);
  vec3 east = normalize(vec3(up.y,-up.x,0.));
  vec3 north = cross(up,east);
  vec2 uv = coordinates(vec3(dot(n,east),dot(n,north),dot(n,up)));
  uv = (uv-.5)*vec2(3.74,2.35)+vec2(.53+chronos*.00019,.565);
  vec2 air = uv + vec2(.12 + chronos*.00010,-.039);
  vec2 puff = vec2(air.x*5.,air.y*4.);
  float billow = texture2D(weather,puff).r;
  float cirrus = texture2D(weather,vec2(uv.x*7.,.63+uv.y*7.)).r;
  float clouds = .83*texture2D(weather,air).r+.52*billow+.24*cirrus;
  float shadow = texture2D(weather,air+vec2(-.0021,.0049)).r+.56*texture2D(weather,puff+vec2(-.006,.009)).r;
  float highlights = texture2D(weather,puff+vec2(.0008,-.0013)).r;
  vec3 base = texture2D(surface,uv).rgb;
  float night = texture2D(cities,uv).r;
  float ocean = smoothstep(.04,.14,base.b - base.r);
  vec3 sea = vec3(.029,.135,.255)+base.b*vec3(.074,.25,.44);
  vec3 ground = mix(base*vec3(.79,.86,.86),sea,ocean);
  vec3 reflected = reflect(d,n);
  float spec = pow(max(dot(reflected,sun),0.),94.);
  ground += vec3(.87,.75,.58)*ocean*spec;
  ground *= max(.34,1.-.7*shadow);
  float cloudLight = clamp(.87 + .87*(billow-highlights)+.25*cirrus,.34,1.28);
  ground = mix(ground,vec3(.91,.95,1.)*cloudLight, smoothstep(.014,.86,clouds));
  float light = smoothstep(-.119,.112,cosine);
  float dusk = 1.-smoothstep(.016,.104,abs(cosine+.011));
  vec3 lit = mix(vec3(.084,.113,.218),vec3(1.,1.,1.),light);
  lit += dusk*vec3(.074,.056,.006);
  vec3 color = ground * lit;
  color += (1.-smoothstep(-.057,.034,cosine))*vec3(1.33,.739,.29)*
           pow(night,1.31)*max(.07,1.-.76*clouds);
  color += vec3(.009,.077,.178)*(.21+.79*light);
  return color;
}
#endif

#if SECTOR == 3
const vec3 axis = vec3(-.308,.907,.288);
float rings(vec3 offset){
  float r = length(offset)/world.w;
  float width = max(.002, fwidth(r));
  if(r < 1.18 || r>2.42) return 0.;
  float fine = texture2D(surface,vec2(r*.74,.712)).b;
  float dust = .31 + .118*sin(78.*r) + .13*sin(348.*r)*exp(-width*120.) + .06*sin(26.*r)+.22*fine;
  float cassini = smoothstep(.024,.048,abs(r-2.05))*mix(.21,1.,smoothstep(.003,.009,abs(r-2.318)));
  float inner = smoothstep(1.2,1.66,r);
  return clamp(cassini*(dust+.38*inner)*(1.-smoothstep(2.34,2.43,r)),0.,1.);
}
#endif
vec3 planet(vec3 n,vec3 ray,float facing,float cosine){
  #if SECTOR == 0
    return earth(n,ray,facing,cosine);
  #else
    vec2 uv = coordinates(vec3(n.x,.82534*n.y-.56464*n.z,.56464*n.y+.82534*n.z));
    uv.x += chronos*.00043;
    vec3 grain = texture2D(surface,uv).rgb;
    vec3 strata = texture2D(surface,uv*vec2(4.,3.)).rgb;
    float wind = grain.x * .77+.23*strata.x;
    float lit = smoothstep(-.53,.28,cosine);
    #if SECTOR == 1
      vec2 ground=uv*vec2(1.,2.);
      vec3 geology = texture2D(surface,ground).rgb;
      vec3 albedo = mix(vec3(.237,.104,.06),vec3(1.25,.74,.42),wind);
      float bowl = geology.b + .43 - geology.r;
      albedo *= max(.34,.56+1.18*bowl+.19*(grain.y-.5));
      albedo += .22*(strata.z-.5);
      albedo = mix(albedo,vec3(1.,.88,.74),smoothstep(.944,1.,n.y+.028*(grain.y-.45)));
      return albedo*mix(vec3(.34,.32,.385),vec3(1.,1.,1.),sqrt(lit))+vec3(.039,.019,.021);
    #elif SECTOR == 2
      float fracture = 1.-smoothstep(.005,.024,abs(grain.r+strata.b*.132-.41));
      vec3 ice = texture2D(surface,uv*vec2(8.,9.)).rgb;
      vec3 albedo = mix(vec3(.022,.135,.22),vec3(.87,.965,1.),smoothstep(.32,.58,wind+.12*(ice.y-.5)));
      albedo += .29*(strata.z-.5)+.17*(ice.b-.5);
      return albedo*mix(vec3(.05,.17,.305),vec3(1.),lit)+vec3(.02,.51,.53)*fracture*(1.-lit)*.5;
    #elif SECTOR == 3
      vec3 local = normalize(vec3(axis.y,-axis.x,0.));
      vec2 bands = coordinates(vec3(dot(n,local),dot(n,axis),dot(n,cross(local,axis))));
      float belt = texture2D(surface,bands+vec2(chronos*.0016,0.)).g;
      vec3 albedo = mix(vec3(.45,.219,.169),vec3(1.16,.97,.69),belt+.13*strata.x);
      float delta = -dot(n,axis)*world.w/dot(sun,axis);
      float shade = rings(n*world.w+delta*sun)*step(0.,delta);
      return albedo*mix(vec3(.27,.3,.45),vec3(1.),lit)*(1.-shade*.61);
    #else
      float cracks=1.-smoothstep(.003,.026,abs(wind-.475));
      return vec3(.019,.013,.031)+vec3(.95,.15,.067)*cracks*pow(max(.05,.95-grain.y),2.)*(1.-facing*.87);
    #endif
  #endif
}

void main(){
  vec3 ray = normalize(viewRay);
  float axisDistance = dot(ray,world.xyz);
  float along = max(axisDistance,0.);
  float distanceToLimb = (length(world.xyz-along*ray)-min(0.,axisDistance))/world.w-1.;
  vec3 rgb;
  #if SECTOR == 0
    const vec3 haze = vec3(.12,.49,1.);
  #elif SECTOR == 1
    const vec3 haze = vec3(1.,.36,.14);
  #elif SECTOR == 2
    const vec3 haze = vec3(.084,.81,1.);
  #elif SECTOR == 3
    const vec3 haze = vec3(1.,.71,.46);
  #else
    const vec3 haze = vec3(1.,.22,.054);
  #endif
  float nearHit = along-sqrt(max(0.,-distanceToLimb*(2.+distanceToLimb)))*world.w;
  vec3 n = normalize(nearHit*ray-world.xyz);
  float cosine = dot(n,sun);
  float facing = clamp(-dot(n,ray),0.,1.);
  float day = smoothstep(-.15,.33,cosine);
  float x=abs(distanceToLimb);
  #if SECTOR == 4
    day=.48+.46*dot(n,sun);
  #endif
  if(distanceToLimb<0.){
    rgb=planet(n,ray,facing,cosine);
    float path = exp(-facing*3.86);
    rgb = mix(rgb,haze*(.17+.76*day),path);
    rgb += haze*(.17+.12*day)*path;
  }else{
    rgb=space(ray);
    rgb += haze * (.21*exp(-x*29.)+.49*exp(-x*149.))*(.32+.83*day);
  }
  rgb += (.23+.86*day)*(.56*haze+.55)*exp(-x*320.);
  #if SECTOR == 2
    // Polar curtains: a ribbon of ionised gas extending past the limb.
    float polar = atan(n.x,n.y)*.15915494;
    float tilt = .010*sin(45.*polar+chronos*.16)+.004*sin(93.*polar);
    float band = .024+tilt+.007*sin(141.*polar-chronos*.14);
    float streaks = texture2D(surface,vec2(2.*polar,.223-chronos*.0013)).b;
    float curtain = exp(-abs(distanceToLimb-band)*38.)*smoothstep(-.029,.004,distanceToLimb-band);
    float latitude = smoothstep(.36,.96,n.y);
    rgb += vec3(.09,.814,.54)*latitude*curtain*streaks;
  #elif SECTOR == 3
    float ringCos = dot(ray,axis);
    float dist = dot(world.xyz,axis)/(abs(ringCos)<.0001?.0001:ringCos);
    vec3 p = dist*ray-world.xyz;
    float ring = rings(p)*step(0.,dist);
    if(distanceToLimb > 0. || dist < nearHit){
      float shadow = length(p+max(-dot(sun,p),0.)*sun)/world.w;
      vec3 ice = vec3(.92,.794,.66) * (.11+.79*smoothstep(.92,1.08,shadow));
      rgb = mix(rgb,ice,ring*.94);
    }
  #elif SECTOR == 4
    float angle = atan(n.x,n.y);
    float corona = .04+.093*pow(abs(sin(angle*11.)*cos(angle*23.)),3.);
    rgb += vec3(.99,.22,.088)*exp(-x*7.)*corona*step(0.,distanceToLimb);
    float tail=texture2D(surface,vec2(.15915494*angle+.26,.729+.029*x+.003*chronos)).r;
    float knot=texture2D(surface,vec2(.15915494*angle+.26,.56+.14*x-.001*chronos)).r;
    float gas=clamp((tail+.56*knot)-.58,0.,1.);
    rgb += vec3(.88,.28,.13)*exp(-x*9.)*gas*step(0.,distanceToLimb);
    rgb += vec3(.276,.062,.397)*exp(-x*2.)*gas*step(0.,distanceToLimb);
  #endif
  rgb += sunGlare(ray);
  rgb += (fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.0671,.005837))))-.5)/255.;
  gl_FragColor=vec4(rgb,1.);
}
`;

// A separate point batch lets even the faintest stars be one stable pixel
// at all FOVs. No sprite textures, CPU-side position updates or per-star draws.
function stars(world: T.Vector4, mobile: boolean, sector: number) {
  let seed = 16871 + sector * 7173;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const count = mobile ? 8400 : 18200;
  const vertices = new Float32Array(count * 3);
  const light = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const a = Math.PI * 2 * rand(),
      y = rand() * 2 - 1;
    const r = Math.sqrt(1 - y * y);
    vertices[3 * i] = Math.sin(a) * r;
    vertices[3 * i + 1] = y;
    vertices[3 * i + 2] = Math.cos(a) * r;
    light[2 * i] = rand() ** 4.3;
    light[2 * i + 1] = rand();
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.BufferAttribute(vertices, 3));
  geometry.setAttribute("energy", new T.BufferAttribute(light, 2));
  const material = new T.ShaderMaterial({
    uniforms: { world: { value: world }, scatter: { value: mobile ? 0.79 : 1 } },
    vertexShader: `
      uniform vec4 world;
      uniform float scatter;
      attribute vec2 energy;
      varying vec3 flux;
      void main(){
        vec3 ray = mat3(viewMatrix)*position;
        float hit = max(dot(position,world.xyz),0.);
        float visible = smoothstep(1.,1.06,length(world.xyz-hit*position)/world.w);
        flux = mix(vec3(.51,.74,1.),vec3(1.,.76,.56),energy.y);
        flux *= visible*(.18+.817*energy.x);
        gl_Position = projectionMatrix*vec4(ray,1.);
        gl_Position.z = gl_Position.w;
        gl_PointSize = (2.+1.9*energy.x+4.5*pow(energy.x,12.))*scatter;
      }
    `,
    fragmentShader: `
      varying vec3 flux;
      void main(){
        float r = length(gl_PointCoord-.5);
        gl_FragColor = vec4(flux,exp(-r*r*31.)+.137*exp(-r*r*12.));
      }
    `,
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  return new T.Points(geometry, material);
}

export function cosmos(scene: T.Scene, sector: number, mobile: boolean) {
  const index = Number.isInteger(sector) && sector >= 0 && sector < worlds.length ? sector : 0;
  const world = new T.Vector4(...worlds[index]);
  const loader = new T.TextureLoader();
  const maps: T.Texture[] = [];
  const map = (file: string, canShrink = false) => {
    const texture = loader.load("/orbit/space/" + file + (canShrink && mobile ? "-lite" : "") + ".webp");
    texture.wrapS = T.RepeatWrapping;
    if (file === "drift" || file === "vapour") texture.wrapT = T.RepeatWrapping;
    texture.anisotropy = 1;
    maps.push(texture);
    return { value: texture };
  };
  const sun = new T.Vector3(-0.58, 0.424, -1).normalize();
  const chronos = { value: 0 };
  const material = new T.ShaderMaterial({
    defines: { SECTOR: index },
    uniforms: {
      chronos,
      world: { value: world },
      sun: { value: sun },
      galactic: map("rift"),
      surface: index === 0 ? map("terra", true) : map("drift"),
      ...(index === 0 ? { cities: map("lights", true), weather: map("vapour", true) } : {}),
    },
    vertexShader: vertex,
    fragmentShader: fragment,
    depthWrite: false,
    toneMapped: false,
  });
  const skydome = new T.Mesh(new T.PlaneGeometry(2, 2), material);
  skydome.renderOrder = 10000;
  const points = stars(world, mobile, index);
  points.renderOrder = -10000;
  skydome.frustumCulled = points.frustumCulled = false;
  scene.add(skydome, points);
  return {
    update(_camera: T.PerspectiveCamera, time: number) {
      chronos.value = time;
    },
    dispose() {
      scene.remove(skydome, points);
      for (const mesh of [skydome, points]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      for (const tex of maps) tex.dispose();
    },
  };
}

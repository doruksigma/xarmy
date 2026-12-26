import * as T from "three";
import { Rock, seed } from "./flight";

function boulder(n: number, detail: number) {
  const geo = new T.IcosahedronGeometry(1, detail);
  const pos = geo.getAttribute("position");
  const color = new Float32Array(pos.count * 3);
  const wave = (x: number, y: number, z: number, f: number) =>
    Math.cos(f * x + n) * Math.sin(f * y - n) * Math.sin(f * z + x);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    const h =
      wave(x, y, z, 3) * 0.24 +
      wave(y, z, x, 6) * 0.14 +
      wave(z, x, y, 17) * 0.071 +
      wave(x, y, z, 33) * 0.046;
    const r = 0.88 + h;
    pos.setXYZ(i, x * r, y * r * 0.87, z * r * 1.14);
    const grey = 0.133 + h * 0.357 + wave(y, x, z, 34) * 0.053;
    color.set([grey * 1.07, grey, grey * 0.937], i * 3);
  }
  geo.setAttribute("color", new T.BufferAttribute(color, 3));
  geo.computeVertexNormals();
  return geo;
}
export function debris(scene: T.Scene, lite: boolean) {
  const rock = new T.MeshStandardMaterial({ roughness: 0.97, vertexColors: true });
  // Pitted regolith texture at grazing angles without repeating UV seams.
  rock.onBeforeCompile = (s) => {
    s.vertexShader =
      "varying vec3 ore;\n" +
      s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nore=position;");
    s.fragmentShader =
      "varying vec3 ore;\n" +
      s.fragmentShader.replace(
        "#include <color_fragment>",
        `
      #include <color_fragment>
      vec3 q=fract(floor(ore*138.)*vec3(.162,.158,.143));
      q+=dot(q,q.yzx+33.33);
      float fleck=fract((q.x+q.y)*q.z);
      diffuseColor.rgb*=mix(1.,.52+.85*fleck,1.-smoothstep(.007,.049,length(fwidth(ore))));
    `,
      );
  };
  const batches = [0, 1, 2, 3].map((i) => {
    const m = new T.InstancedMesh(boulder(i * 3.14, lite ? 2 : 4), rock, 70);
    m.frustumCulled = false;
    m.count = 0;
    scene.add(m);
    return m;
  });
  const random = seed(168);
  const dust = new T.BufferGeometry();
  const n = lite ? 240 : 640;
  const points = new Float32Array(3 * n);
  for (let i = 0; i < n * 3; i++) points[i] = random() * 118 - 59;
  dust.setAttribute("position", new T.BufferAttribute(points, 3));
  const haze = new T.Points(
    dust,
    new T.ShaderMaterial({
      uniforms: { eye: { value: new T.Vector3() } },
      vertexShader: `
      uniform vec3 eye;
      varying float opacity;
      void main(){
        vec3 p=mod(position-eye+59.,118.)-59.;
        opacity=(1.-smoothstep(16.,55.,length(p)))*.51;
        gl_Position=projectionMatrix*viewMatrix*vec4(p+eye,1.);
        gl_PointSize=clamp(70./length(p),1.,3.);
      }`,
      fragmentShader: `varying float opacity; void main(){gl_FragColor=vec4(.75,.88,1.,opacity);}`,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  );
  haze.frustumCulled = false;
  scene.add(haze);
  const temp = new T.Object3D();
  return {
    place(list: Rock[], menu: boolean) {
      batches.forEach((b) => (b.count = 0));
      haze.visible = !menu;
      list.forEach(({ p, r, twist }, i) => {
        const b = batches[i % 4];
        temp.position.copy(p);
        temp.rotation.set(twist, twist * 1.42, 0);
        temp.scale.setScalar(r);
        temp.updateMatrix();
        b.setMatrixAt(b.count++, temp.matrix);
      });
      for (const b of batches) b.instanceMatrix.needsUpdate = true;
    },
    update(eye: T.Vector3) {
      haze.material.uniforms.eye.value.copy(eye);
    },
    dispose() {
      for (const m of batches) {
        scene.remove(m);
        m.geometry.dispose();
        m.dispose();
      }
      rock.dispose();
      scene.remove(haze);
      haze.material.dispose();
      dust.dispose();
    },
  };
}

import * as T from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { cosmos } from "./cosmos";
import { debris } from "./debris";
import { Body, Effects, Flight, hostile, seed } from "./flight";
import type { FlightAudio } from "./audio";

const v = () => new T.Vector3();
const axes = new T.Vector3(0, 0, 1);
const cyan = 0x47ccff,
  hot = 0xff5223;
const src = ["ship", "station", "beacon", "drone", "cargo", "boss"] as const;
type Model = (typeof src)[number];
function lightDisc() {
  const el = document.createElement("canvas");
  el.width = el.height = 128;
  const ctx = el.getContext("2d")!;
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [stop, a] of [
    [0, 1],
    [0.12, 0.96],
    [0.26, 0.44],
    [0.45, 0.15],
    [0.75, 0.045],
    [1, 0],
  ])
    gradient.addColorStop(stop, "rgba(255,255,255," + a + ")");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new T.CanvasTexture(el);
}
function disposeObject(obj: T.Object3D) {
  obj.traverse((child) => {
    if (child instanceof T.Mesh) {
      child.geometry.dispose();
      for (const m of Array.isArray(child.material) ? child.material : [child.material]) {
        for (const tex of Object.values(m)) if (tex instanceof T.Texture) tex.dispose();
        m.dispose();
      }
    }
  });
}
function streaks(scene: T.Scene) {
  const g = new T.InstancedMesh(
    new T.OctahedronGeometry(1),
    new T.MeshBasicMaterial({
      transparent: true,
      blending: T.AdditiveBlending,
      toneMapped: false,
      depthWrite: false,
    }),
    640,
  );
  g.frustumCulled = false;
  g.count = 0;
  scene.add(g);
  const dummy = new T.Object3D();
  const direction = v(),
    tint = new T.Color();
  let at = 0;
  return {
    add(p: T.Vector3, q: T.Vector3, r: number, color: number, alpha = 1) {
      if (at >= 640) return;
      direction.subVectors(q, p);
      const length = direction.length();
      dummy.position.lerpVectors(p, q, 0.5);
      dummy.scale.set(r, r, Math.max(length * 0.55, r));
      if (length > 0) dummy.quaternion.setFromUnitVectors(axes, direction.normalize());
      dummy.updateMatrix();
      g.setMatrixAt(at, dummy.matrix);
      g.setColorAt(at++, tint.setHex(color).multiplyScalar(alpha));
    },
    flush() {
      g.count = at;
      at = 0;
      g.instanceMatrix.needsUpdate = true;
      if (g.instanceColor) g.instanceColor.needsUpdate = true;
    },
    dispose() {
      scene.remove(g);
      g.geometry.dispose();
      g.material.dispose();
      g.dispose();
    },
  };
}

export class Universe {
  private readonly stage = new T.Scene();
  readonly camera = new T.PerspectiveCamera(55, 1, 0.18, 6500);
  private readonly renderer: T.WebGLRenderer;
  private readonly env: T.WebGLRenderTarget;
  private readonly models = {} as Record<Model, T.Group>;
  private readonly live = new Map<Body, T.Group>();
  private readonly glint = lightDisc();
  private readonly lamps = new Map<number, T.SpriteMaterial>();
  private readonly engines: T.Sprite[] = [];
  private readonly jets: T.Mesh[] = [];
  private readonly jetMesh = new T.CylinderGeometry(0.026, 0.409, 1, 24, 6, true)
    .translate(0, 0.5, 0)
    .rotateX(Math.PI / 2);
  private readonly plasma = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    uniforms: { t: { value: 0 } },
    vertexShader: `varying float d;varying vec3 n;varying vec3 eye;
      void main(){vec4 p=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;
        d=position.z;eye=-p.xyz;gl_Position=projectionMatrix*p;}`,
    fragmentShader: `varying float d;varying vec3 n;varying vec3 eye;uniform float t;
      void main(){
        float edge=abs(dot(normalize(n),normalize(eye)));
        float pulse=1.+.23*sin(d*34.-t*21.);
        vec3 col=mix(vec3(.68,1.,1.),vec3(.035,.47,1.),smoothstep(.06,.61,d));
        gl_FragColor=vec4(col,(.043+.84*edge*edge)*pulse*pow(max(0.,1.-d),1.8));
      }`,
  });
  private readonly beam = streaks(this.stage);
  private readonly blasts: { fx: Effects; age: number; object: T.Object3D }[] = [];
  private readonly loop = new T.RingGeometry(0.982, 1, 96);
  private readonly wave = new T.MeshBasicMaterial({
    color: cyan,
    blending: T.AdditiveBlending,
    transparent: true,
    side: T.DoubleSide,
    depthWrite: false,
  });
  private readonly sun = new T.DirectionalLight(0xffedcc, 3.45);
  private space: ReturnType<typeof cosmos>;
  private rubble: ReturnType<typeof debris>;
  private lastSector = 0;
  private active?: Flight;
  private closed = false;
  private age = 0;
  private lastW = 0;
  private lastH = 0;
  private ratio = 0;
  private readonly temp = v();
  private readonly a = v();
  private readonly b = v();
  private readonly random = seed(34);
  readonly menuRotation = { yaw: 0, pitch: 0 };
  constructor(
    canvas: HTMLCanvasElement,
    private readonly mobile: boolean,
    antialias = true,
  ) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: antialias && !mobile,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    const pm = new T.PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.env = pm.fromScene(room, 0.028);
    room.dispose();
    pm.dispose();
    this.stage.environment = this.env.texture;
    this.stage.environmentIntensity = 0.41;
    this.sun.position.set(-0.58, 0.424, -1).normalize().multiplyScalar(30);
    this.sun.shadow.mapSize.set(768, 768);
    this.sun.shadow.bias = -0.00024;
    this.sun.shadow.normalBias = 0.012;
    Object.assign(this.sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 14, far: 51 });
    this.sun.shadow.camera.updateProjectionMatrix();
    const fill = new T.DirectionalLight(0xcdeaff, 2.45);
    fill.position.set(4, 7, 3);
    this.stage.add(this.sun, this.sun.target, fill, new T.HemisphereLight(0xcfe3ff, 0x54769a, 1.15));
    this.space = cosmos(this.stage, 0, mobile);
    this.rubble = debris(this.stage, mobile);
  }
  private light(color: number, size: number) {
    if (!this.lamps.has(color))
      this.lamps.set(
        color,
        new T.SpriteMaterial({
          map: this.glint,
          depthWrite: false,
          blending: T.AdditiveBlending,
          toneMapped: false,
          color,
        }),
      );
    const s = new T.Sprite(this.lamps.get(color));
    s.scale.setScalar(size);
    return s;
  }
  async load(progress: (n: number) => void) {
    const loader = new GLTFLoader();
    let loaded = 0;
    await Promise.all(
      src.map(async (key) => {
        const obj = (await loader.loadAsync("/orbit/" + key + ".glb")).scene;
        if (this.closed) {
          disposeObject(obj);
          return;
        }
        obj.traverse((node) => {
          if (node instanceof T.Mesh) {
            node.castShadow = key === "ship";
            node.receiveShadow = node.castShadow;
          }
        });
        this.models[key] = obj;
        progress(++loaded / src.length);
      }),
    );
    if (this.closed) return;
    const ship = this.models.ship;
    for (const side of [-1, 1]) {
      for (const [color, size, z] of [
        [cyan, 4.1, 4.71],
        [0xf1ffff, 1.75, 4.76],
      ]) {
        const nozzle = this.light(color, size);
        nozzle.position.set(side * 1.52, 0, z);
        this.engines.push(nozzle);
        ship.add(nozzle);
      }
      const jet = new T.Mesh(this.jetMesh, this.plasma);
      jet.position.set(side * 1.52, 0, 4.62);
      this.jets.push(jet);
      ship.add(jet);
      const nav = this.light(side === 1 ? 0x36fff2 : 0xff2017, 0.67);
      nav.position.set(side * 4.67, 0.16, 2.96);
      ship.add(nav);
    }
    this.stage.add(ship);
    this.reset();
  }
  resize(w: number, h: number, dpr: number) {
    if (this.ratio === dpr && this.lastW === w && this.lastH === h) return;
    this.lastW = w;
    this.lastH = h;
    this.ratio = dpr;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setDrawingBufferSize(w, h, dpr);
  }
  reset(game?: Flight, sector = game?.sys ?? 0) {
    this.active = game;
    if (this.lastSector !== sector) {
      this.space.dispose();
      this.space = cosmos(this.stage, sector, this.mobile);
      this.lastSector = sector;
    }
    for (const m of this.live.values()) this.stage.remove(m);
    this.live.clear();
    for (const p of this.blasts) this.stage.remove(p.object);
    this.blasts.length = 0;
    this.beam.flush();
    const station = this.models.station;
    this.stage.remove(station);
    if (game) this.rubble.place(game.rocks, false);
    else {
      this.stage.add(station);
      this.rubble.place([], true);
    }
    this.camera.fov = game ? 59 : 55;
    this.camera.updateProjectionMatrix();
  }
  private actor(b: Body) {
    let obj = this.live.get(b);
    if (obj) return obj;
    obj = this.models[b.kind].clone();
    this.live.set(b, obj);
    this.stage.add(obj);
    if (b.kind !== "station") {
      const flash = this.light(hostile(b) ? hot : 0xffaf43, b.kind === "boss" ? 12 : 4.5);
      flash.position.z = { drone: -1.93, beacon: -2.67, cargo: -1.86, boss: -6 }[b.kind];
      obj.add(flash);
    }
    return obj;
  }
  private animate(f: Flight, dt: number) {
    const ship = this.models.ship;
    const camera = this.camera;
    const s = f.flare * Math.sin(this.age * 115);
    const desired = 59 + Number(f.boost) * 10;
    if (Math.abs(camera.fov - desired) > 0.05) {
      camera.fov = T.MathUtils.damp(camera.fov, desired, 5, dt);
      camera.updateProjectionMatrix();
    }
    ship.position.copy(f.p);
    ship.rotation.set(f.pitch, -f.yaw, f.bank, "YXZ");
    const portrait = this.camera.aspect < 1;
    const follow = portrait ? Math.min(36, 17 / this.camera.aspect) : 19;
    camera.rotation.set(f.pitch, -f.yaw, f.bank * 0.15 + s * 0.011, "YXZ");
    camera.position
      .set(0.07 * s, (4.44 * follow) / 19, follow)
      .applyQuaternion(camera.quaternion)
      .add(f.p);
    for (const [b, m] of this.live)
      if (!f.bodies.includes(b)) {
        this.stage.remove(m);
        this.live.delete(b);
      }
    for (const b of f.bodies) {
      const actor = this.actor(b);
      actor.position.copy(b.p);
      if (b.kind === "station") actor.rotation.set(0.06, -0.32, f.time * 0.04);
      else if (hostile(b)) {
        this.temp.copy(b.p).sub(b.v);
        if (!b.stun) actor.lookAt(this.temp);
        actor.rotateZ(b.stun ? dt * 2 : Math.sin(f.time * 1.7 + b.id) * 0.26);
      } else actor.rotation.set(0.23 * f.time, 0.46 * f.time, b.id * 0.64);
      if (b.hit > 0) this.beam.add(b.p, b.p, b.hit * 30, hot);
    }
    for (const b of f.bullets) {
      this.temp.copy(b.p).addScaledVector(b.v, -0.067);
      this.beam.add(this.temp, b.p, 0.85, 0xff3918);
      this.beam.add(this.temp, b.p, 0.27, 0xffc783);
    }
    if (f.coupling && f.scan && f.target) {
      for (const side of [-1, 1]) {
        this.temp
          .set(side * 2.63, -0.14, -0.99)
          .applyQuaternion(ship.quaternion)
          .add(f.p);
        this.beam.add(this.temp, f.target.p, 0.12, 0x5aeeff, 0.57);
      }
    }
  }
  private tableau(t: number) {
    const ship = this.models.ship;
    const station = this.models.station;
    const camera = this.camera;
    const aspect = camera.aspect,
      portrait = aspect < 0.95;
    camera.position.set(0, 0, 0);
    camera.rotation.set(0, 0, 0);
    const d = portrait ? 12.5 / aspect : Math.max(12.6, 18.7 / aspect);
    const width = aspect * d;
    ship.position.set(
      portrait ? 0.01 * width : 0.186 * width,
      (portrait ? 0.061 : -0.024) * d + 0.096 * Math.sin(t * 0.7),
      -d,
    );
    ship.rotation.set(
      0.51 + Math.cos(t * 0.19) * 0.08 + this.menuRotation.pitch,
      -0.84 + Math.sin(t * 0.17) * 0.13 + this.menuRotation.yaw,
      -0.27 + 0.042 * Math.cos(t * 0.29),
      "YXZ",
    );
    station.position.set((portrait ? 0.26 : 0.334) * aspect * 350, 110 + Math.sin(t * 0.123) * 7, -350);
    station.rotation.set(0.31, -0.59, t * 0.025);
  }
  private effects(game: Flight, dt: number, audio: FlightAudio) {
    for (const fx of game.fx) {
      if (fx.type !== "hit") audio.play(fx.type);
      if (fx.type === "warn") continue;
      const obj =
        fx.type === "wave"
          ? new T.Mesh(this.loop, this.wave)
          : this.light(fx.type === "get" ? 0x49fff1 : fx.type === "beam" ? cyan : 0xff8220, 1);
      obj.position.copy(fx.p);
      if (fx.type === "beam")
        obj.position.add(this.temp.set(fx.scale, -0.14, -0.99).applyQuaternion(this.models.ship.quaternion));
      if (fx.type === "wave") obj.rotation.copy(this.models.ship.rotation);
      this.stage.add(obj);
      this.blasts.push({ fx, age: 0, object: obj });
    }
    game.fx.length = 0;
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const item = this.blasts[i],
        { fx, object } = item;
      const type = fx.type;
      const t =
        item.age /
        (type === "beam"
          ? 0.1
          : type === "wave"
            ? 0.53
            : type === "burst"
              ? 0.94
              : type === "get"
                ? 0.73
                : 0.25);
      item.age += dt;
      if (t >= 1) {
        this.stage.remove(object);
        this.blasts.splice(i, 1);
        continue;
      }
      if (type === "wave") {
        object.scale.setScalar(fx.scale * Math.sqrt(t));
        this.wave.opacity = 1 - t;
      } else if (type === "beam" && fx.end) {
        this.beam.add(object.position, fx.end, 0.29 * (1 - t), cyan);
        this.beam.add(object.position, fx.end, 0.105 * (1 - t), 0xf6ffff);
        object.scale.setScalar(2 * (1 - t));
      } else {
        const size = fx.scale;
        object.scale.setScalar(size * 4.8 * (1 - t) ** 2);
        const n = type === "burst" ? 42 : 13;
        for (let j = 0; j < n; j++) {
          const angle = 2.4 * j;
          this.temp.set(Math.sin(angle), Math.cos(angle), Math.sin(j * 67)).multiplyScalar(size);
          this.a.copy(fx.p).addScaledVector(this.temp, Math.sqrt(t));
          this.b.copy(fx.p).addScaledVector(this.temp, Math.sqrt(t) + 0.19 * (1 - t));
          this.beam.add(
            this.a,
            this.b,
            size * 0.049 * (1 - t),
            type === "get" ? cyan : j % 2 ? 0xffb345 : hot,
          );
        }
      }
    }
  }
  render(dt: number, sound: FlightAudio, shadows: boolean) {
    this.age += dt;
    const g = this.active;
    if (g) {
      this.animate(g, dt);
      this.effects(g, dt, sound);
    } else this.tableau(this.age);
    const ship = this.models.ship;
    const intensity = g?.boost ? 1.45 : g && g.speed < 1 ? 0.63 : 1;
    for (let i = 0; i < this.engines.length; i++) {
      const engine = this.engines[i];
      engine.scale.setScalar((i % 2 ? 1.6 : 4.6) * intensity * (1 + this.random() * 0.09));
      if (i % 2) continue;
      this.jets[i / 2].scale.z = (g?.boost ? 7 : g ? 2.6 : 3.9) * (0.88 + 0.21 * this.random());
      this.plasma.uniforms.t.value = this.age;
    }
    this.beam.flush();
    this.sun.target.position.copy(ship.position);
    this.sun.position.copy(ship.position).add(this.temp.set(-0.58, 0.424, -1).normalize().multiplyScalar(30));
    this.sun.castShadow = this.renderer.shadowMap.enabled = shadows;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.rubble.update(this.camera.position);
    this.space.update(this.camera, this.age);
    this.renderer.render(this.stage, this.camera);
  }
  dispose() {
    this.closed = true;
    this.env.dispose();
    this.space.dispose();
    this.beam.dispose();
    this.rubble.dispose();
    for (const obj of Object.values(this.models)) disposeObject(obj);
    this.glint.dispose();
    this.wave.dispose();
    this.loop.dispose();
    for (const m of this.lamps.values()) m.dispose();
    this.sun.shadow.dispose();
    this.renderer.dispose();
  }
}

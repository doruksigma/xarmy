import { FlightAudio } from "./audio";
import { Pilot } from "./campaign";
import { Flight, clamp, controls, step } from "./flight";
import { Universe } from "./universe";
import { telemetry } from "./telemetry";

const keys = [
  "Space",
  "ShiftLeft",
  "ShiftRight",
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyQ",
  "KeyR",
  "KeyE",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
];
function keyCode(e: KeyboardEvent) {
  return (!e.code || e.code === "Unidentified") && /^[wasd]$/i.test(e.key)
    ? "Key" + e.key.toUpperCase()
    : e.code;
}

export class Engine {
  readonly world: Universe;
  private readonly audio = new FlightAudio();
  private readonly overlay;
  private readonly keys = new Set<string>();
  private readonly presses = new Map<number, string>();
  private readonly input = controls();
  private readonly lifetime = new AbortController();
  private readonly touch = matchMedia("(pointer: coarse)").matches;
  private flight?: Flight;
  private paused = false;
  private closed = false;
  private drag?: { x: number; y: number; id: number; stick?: HTMLElement };
  private frame = 0;
  private prev = 0;
  private bank = 0;
  private volRate = 0;
  private scale = 1;
  private slow = 0;
  private avgTime = 0;
  private count = 0;
  private lastScene = 0;
  private w = 0;
  private h = 0;
  private stickX = 0;
  private stickY = 0;
  sound = true;
  quality = 1;
  constructor(
    private root: HTMLElement,
    private finish: (f: Flight) => void,
    private stop: () => void,
    private fail: () => void,
    quality: number,
  ) {
    const canvas = this.element("space") as HTMLCanvasElement;
    this.world = new Universe(canvas, this.touch, quality !== 0);
    this.overlay = telemetry(this.element("hud") as HTMLCanvasElement);
    const options = { signal: this.lifetime.signal };
    canvas.addEventListener(
      "webglcontextlost",
      (e) => {
        e.preventDefault();
        this.fail();
      },
      options,
    );
    window.addEventListener("keydown", this.press, options);
    window.addEventListener("keyup", (e) => this.keys.delete(keyCode(e)), options);
    root.addEventListener("pointerdown", this.down, options);
    root.addEventListener("pointermove", this.move, options);
    root.addEventListener("pointerup", this.release, options);
    root.addEventListener("pointercancel", this.release, options);
    root.addEventListener("lostpointercapture", this.release, options);
    root.addEventListener("contextmenu", (e) => e.preventDefault(), options);
    window.addEventListener("blur", this.blur, options);
    document.addEventListener("visibilitychange", this.blur, options);
  }
  private element(id: string) {
    return this.root.querySelector<HTMLElement>('[data-orbit="' + id + '"]')!;
  }
  async init(progress: (n: number) => void) {
    await this.world.load(progress);
    if (!this.closed) this.frame = requestAnimationFrame(this.tick);
  }
  private blur = () => {
    this.prev = 0;
    if (this.flight && !this.paused) {
      this.pause(true);
      this.stop();
    }
    this.audio.engine(0, false);
  };
  private press = (e: KeyboardEvent) => {
    const code = keyCode(e);
    if (!this.flight || this.paused || !keys.includes(code) || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    if (e.repeat && (!/^Key[WASD]$/.test(code) || document.hidden || !document.hasFocus())) return;
    this.keys.add(code);
    if (e.repeat) return;
    // A fresh W press can leave an autopilot stop. Holding W still allows docking.
    if (code === "KeyW" && this.flight.time > 0 && this.flight.distance < 110 && Math.abs(this.flight.speed) < 1)
      this.flight.assist = false;
    if (code === "KeyQ") this.flight.pulse();
    if (code === "KeyE") this.flight.lock();
    if (code === "KeyR") this.flight.cycle();
  };
  private down = (e: PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-press]");
    if (!el || this.paused) return;
    const name = el.dataset.press!;
    if (name === "stage" && !this.flight) {
      this.drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    } else if (this.flight) {
      this.presses.set(e.pointerId, name);
      if (name === "stage") {
        const target = this.overlay.pick(e.clientX, e.clientY);
        if (target && (target.goal || target.kind !== "station")) this.flight.lock(target);
        if (e.button === 2) this.presses.set(e.pointerId, "fire");
        else this.drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
      }
      if (name === "stick") {
        const rect = el.getBoundingClientRect();
        this.drag = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, id: e.pointerId, stick: el };
        this.move(e);
      }
    } else return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
  };
  private move = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const x = e.clientX - d.x,
      y = e.clientY - d.y;
    if (!this.flight) {
      this.world.menuRotation.yaw += x * 0.009;
      this.world.menuRotation.pitch = clamp(this.world.menuRotation.pitch + y * 0.005, -1.15, 0.82);
      d.x = e.clientX;
      d.y = e.clientY;
    } else {
      const r = Math.max(d.stick ? 34 : 74, Math.hypot(x, y));
      this.stickX = x / r;
      this.stickY = -y / r;
      if (d.stick)
        d.stick.style.setProperty("--stick", "translate(" + (x / r) * 30 + "px," + (y / r) * 30 + "px)");
    }
  };
  private release = (e: PointerEvent) => {
    this.presses.delete(e.pointerId);
    if (this.drag?.id === e.pointerId) this.resetStick();
  };
  private resetStick() {
    this.drag?.stick?.style.removeProperty("--stick");
    this.drag = undefined;
    this.stickX = this.stickY = 0;
  }
  private reset() {
    this.resetStick();
    this.presses.clear();
    this.keys.clear();
    this.prev = 0;
    this.bank = 0;
  }
  private moveShip(dt: number, f: Flight) {
    let boost = false,
      brake = false,
      fire = false;
    for (const v of this.presses.values()) {
      boost ||= v === "boost";
      brake ||= v === "brake";
      fire ||= v === "fire";
    }
    const k = this.keys,
      i = this.input;
    i.x = clamp(
      this.stickX +
        Number(k.has("KeyD") || k.has("ArrowRight")) -
        Number(k.has("KeyA") || k.has("ArrowLeft")),
      -1,
      1,
    );
    i.y = clamp(this.stickY + Number(k.has("ArrowUp")) - Number(k.has("ArrowDown")), -1, 1);
    i.boost = boost || k.has("KeyW") || k.has("ShiftLeft") || k.has("ShiftRight");
    i.brake = brake || k.has("KeyS");
    i.fire = fire || k.has("Space");
    this.bank += dt;
    while (this.bank >= step) {
      f.advance(step, i);
      this.bank -= step;
    }
    if (this.volRate <= f.time) {
      this.volRate = f.time + 0.09;
      this.audio.engine(Math.abs(f.speed), this.sound);
      const launch = this.element("trigger");
      if (launch) {
        launch.innerText = f.coupling ? "BAĞLAN" : "ATEŞ";
        this.element("pulse").innerText = f.pulseTime ? Math.ceil(f.pulseTime) + " sn" : "İYON";
      }
    }
  }
  private tick = (ms: number) => {
    if (this.closed) return;
    const dt = this.prev ? Math.min(0.13, (ms - this.prev) / 1000) : 0;
    this.prev = ms;
    this.frame = requestAnimationFrame(this.tick);
    const w = this.root.clientWidth,
      h = this.root.clientHeight;
    if (!w || !h || document.hidden) return;
    const resized = w !== this.w || h !== this.h;
    if (this.paused && !resized) return;
    const screen = this.root.dataset.page;
    if (!this.flight && !resized && (screen === "map" || screen === "guide") && ms - this.lastScene < 150)
      return;
    this.lastScene = ms;
    if (resized) {
      this.overlay.resize(w, h);
      this.w = w;
      this.h = h;
    }
    const f = this.flight;
    if (this.quality !== 2 && dt > 0) {
      // React quickly under software WebGL or severe thermal throttling.
      // Only the 3D layer is downsampled. HUD and pointer coordinates stay native.
      if (dt > 0.077) this.slow = Math.min(5, this.slow + 1);
      else if (dt < 0.04) this.slow = Math.max(0, this.slow - 0.25);
      if (this.slow >= 3) this.scale = Math.min(0.57, this.scale);
      this.avgTime += dt;
      this.count++;
      if (this.count >= 22) {
        const avg = this.avgTime / this.count;
        this.scale = clamp(this.scale + (avg > 0.031 ? -0.12 : avg < 0.019 ? 0.07 : 0), 0.43, 1);
        this.avgTime = this.count = 0;
      }
    }
    const limit = Math.min(devicePixelRatio, this.touch ? 1.25 : 1.5, 1920 / w);
    const dpr =
      this.quality === 0 ? Math.min(limit * this.scale, 0.76) : limit * (this.quality === 1 ? this.scale : 1);
    this.world.resize(w, h, dpr);
    if (f && !this.paused) this.moveShip(dt, f);
    this.world.render(
      this.paused ? 0 : dt,
      this.audio,
      this.quality === 2 || (!this.touch && this.quality === 1 && this.scale > 0.79),
    );
    if (f) {
      this.overlay.paint(f, this.world.camera, this.touch);
      if (!this.paused && f.state !== "flying") {
        this.pause(true);
        this.finish(f);
      }
    }
  };
  action(type: "pulse" | "cycle" | "lock") {
    if (!this.paused) this.flight?.[type]();
  }
  pause(value: boolean) {
    this.paused = value;
    this.reset();
    this.audio.engine(0, !value && this.sound);
  }
  unlock() {
    if (this.sound) this.audio.open();
  }
  launch(id: number, pilot: Pilot) {
    this.flight = new Flight(id, pilot);
    this.volRate = 0;
    this.world.reset(this.flight);
    this.unlock();
    this.pause(false);
  }
  home(sys = 0) {
    this.reset();
    this.flight = undefined;
    this.paused = false;
    this.overlay.clear();
    this.audio.engine(0, false);
    this.world.menuRotation.yaw = this.world.menuRotation.pitch = 0;
    this.world.reset(undefined, sys);
  }
  destroy() {
    this.closed = true;
    this.lifetime.abort();
    cancelAnimationFrame(this.frame);
    this.audio.dispose();
    this.world.dispose();
  }
}

import { MathUtils, Vector3 as V } from "three";
import { Action, briefing, deep, Pilot, Result, sectors, survival, taskNames } from "./campaign";

export const step = 1 / 60;
export const gunsRange = 365;
export const clamp = MathUtils.clamp;
export const radius = (kind: Kind) => ({ beacon: 28, cargo: 26, station: 75, drone: 5, boss: 12 })[kind];
export type Kind = "beacon" | "cargo" | "station" | "drone" | "boss";
export type Body = {
  id: number;
  kind: Kind;
  p: V;
  v: V;
  hp: number;
  max: number;
  fire: number;
  stun: number;
  hit: number;
  goal: boolean;
};
export type Rock = { p: V; r: number; twist: number };
export type Effects = {
  type: "beam" | "hit" | "burst" | "wave" | "get" | "warn";
  p: V;
  end?: V;
  scale: number;
};
export const controls = () => ({ x: 0, y: 0, boost: false, brake: false, fire: false });
export type Input = ReturnType<typeof controls>;
export const hostile = (o: Body) => o.kind === "drone" || o.kind === "boss";
export function seed(value: number) {
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}
function body(id: number, kind: Kind, p: V, hp: number, goal: boolean): Body {
  return { id, kind, p, v: new V(), hp, max: hp, fire: 1 + (id % 4) * 0.46, stun: 0, hit: 0, goal };
}
const forward = (yaw: number, pitch: number) =>
  new V(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
const wrap = (v: number) => Math.atan2(Math.sin(v), Math.cos(v));
const turn = (a: number) => clamp(a * 3.6, -1.65, 1.65);
const dist = (a: V, b: V) => a.distanceTo(b);

export class Flight {
  p = new V();
  dir = new V(0, 0, -1);
  velocity = new V();
  yaw = 0;
  pitch = 0;
  bank = 0;
  speed = 0;
  speedLimit = 0;
  boost = false;
  readonly sys: number;
  readonly station = body(0, "station", new V(143, 22, -195), 400, false);
  bodies: Body[] = [this.station];
  readonly rocks: Rock[] = [];
  readonly bullets: { p: V; v: V; life: number; power: number; station: boolean }[] = [];
  readonly fx: Effects[] = [];
  readonly spec;
  time = 0;
  cooldown = 0;
  heat = 0;
  locked = false;
  shield = 0;
  maxShield: number;
  hull = 0;
  maxHull: number;
  energy = 100;
  pulseTime = 0;
  immunity = 0;
  flare = 0;
  pulseDelay: number;
  regen = 0;
  kills = 0;
  rescued = 0;
  wave = 0;
  stage = 0;
  target: Body | null = null;
  stageStart = 0;
  progress = 0;
  scan = 0;
  assist = true;
  state: "flying" | "win" | "loss" = "flying";
  reason = "";
  message = "";
  messageTime = 0;
  private nextId = 1;
  private random: () => number;
  private remaining = 0;
  private waveDelay = 0;
  private side = 1;
  private boostEmpty = false;
  private readonly hazard: number;
  private readonly levels;
  constructor(
    readonly id: number,
    pilot: Pilot,
  ) {
    this.hazard = id === deep ? pilot.route % 3 : -1;
    this.random = seed(7584 + id * 397 + (id === deep ? pilot.route * 887 : 0));
    this.spec = briefing(id, pilot.route);
    this.sys = sectors(id, pilot.route);
    this.levels = pilot.levels.slice();
    this.hull = this.maxHull = 130 + 25 * this.levels[0];
    this.shield = this.maxShield = 78 + 15 * this.levels[1];
    this.speedLimit = 27 + this.levels[3] * 2;
    this.pulseDelay = (this.hazard === 2 ? 23 : 16) - 1.6 * this.levels[4];
    this.spawnStage();
    for (let i = 0; i < 195; i++) {
      const r = 2 + this.random() ** 3 * 19;
      const p = new V(this.random() * 1460 - 730, this.random() * 525 - 265, this.random() * 1360 - 940);
      if (
        this.bodies.some((o) => dist(p, o.p) < r + radius(o.kind) + 36) ||
        p.length() < 105 ||
        (Math.abs(p.x) < 68 && Math.abs(p.y) < 53)
      )
        continue;
      this.rocks.push({ p, r, twist: this.random() * 6.28 });
    }
  }
  get action(): Action {
    return this.spec.steps[this.stage][0];
  }
  get quota() {
    return this.id === survival ? 4 + 2 * this.wave : this.spec.steps[this.stage][1];
  }
  get objective() {
    return taskNames[this.action];
  }
  get enemies() {
    return this.bodies.filter(hostile);
  }
  get coupling() {
    return (
      !!this.target && (this.target.kind === "cargo" || this.target.kind === "beacon") && this.distance <= 62
    );
  }
  get linkTime() {
    return this.action === "scan" ? 6 : this.action === "rescue" ? 2.8 : 1.7;
  }
  get guarded() {
    return this.action === "boss" && this.bodies.some((o) => o.kind === "drone" && o.hp > 0);
  }
  get distance() {
    return this.target ? dist(this.target.p, this.p) : 0;
  }
  get result(): Result {
    return {
      id: this.id,
      win: this.state === "win",
      kills: this.kills,
      rescued: this.rescued,
      wave: this.wave,
      time: this.time,
      hull: this.hull / this.maxHull,
    };
  }
  notice(s: string, t = 2.3) {
    this.message = s;
    this.messageTime = t;
  }
  private add(kind: Kind, p: V, goal = true) {
    const hp = kind === "boss" ? 630 + this.sys * 75 : kind === "drone" ? 64 + this.sys * 11 : 1;
    const b = body(this.nextId++, kind, p, hp, goal);
    this.bodies.push(b);
    return b;
  }
  private spot(center: V, angle: number, d: number, height: number) {
    const p = center.clone().addScaledVector(forward(angle, 0), d);
    p.y = clamp(p.y + height, -235, 235);
    for (const rock of this.rocks) if (dist(p, rock.p) < rock.r + 48) p.y = rock.p.y + rock.r + 49;
    if (dist(p, this.station.p) < 115) p.x += 139;
    return p;
  }
  private spawnStage() {
    const mode = this.action;
    this.progress = 0;
    this.scan = 0;
    this.stageStart = this.time;
    this.remaining = 0;
    this.waveDelay = 0;
    this.station.goal = mode === "return";
    this.target = null;
    if (mode === "protect" || mode === "clear" || mode === "boss") {
      this.remaining = this.quota;
      this.squad();
    } else if (mode !== "return") {
      for (let i = 0; i < this.quota; i++) {
        const distance = 295 + i * 114 + Math.min(160, this.sys * 32);
        const angle = i === 0 ? -0.085 : (i % 2 ? 1 : -1) * (0.41 + this.random() * 0.82);
        this.add(
          mode === "collect" ? "cargo" : "beacon",
          this.spot(this.station.p, angle, distance, 35 - (i % 3) * 55),
        );
      }
      if (this.id > 2) {
        const count = 1 + Math.floor(this.sys * 0.65);
        for (let i = 0; i < count; i++)
          this.add("drone", this.spot(this.station.p, -0.85 + i * 0.93, 382, 65 - i * 47), false);
      }
    }
    this.acquire(true);
    if (this.time > 0) this.notice(this.id === survival ? "Dalga " + (this.wave + 1) : this.objective);
  }
  private squad() {
    const protect = this.action === "protect";
    const size = Math.min(this.remaining, this.action === "boss" ? 1 : 3 + Math.min(this.sys, 2));
    for (let i = 0; i < size; i++) {
      const center = protect ? this.station.p : this.p;
      const angle = (protect ? this.time * 0.42 : this.yaw) + (i - (size - 1) / 2) * 0.44;
      const ship = this.add(
        this.action === "boss" ? "boss" : "drone",
        this.spot(center, angle, (protect ? 338 : 232) + this.random() * 82, this.random() * 130 - 56),
      );
      ship.fire += 0.9;
    }
    this.remaining -= size;
    if (this.action === "boss") {
      for (let i = 0; i < 2; i++)
        this.add("drone", this.spot(this.p, this.yaw + (i ? 1 : -1) * 0.74, 262, -51), false);
    }
  }
  // Goals win ties. Threats are still selectable while carrying survivors.
  acquire(goalOnly = false) {
    if (this.id === deep && this.time > 0) this.assist = false;
    let best = Infinity;
    this.target = null;
    for (const b of this.bodies) {
      if (this.action === "boss" && this.guarded) {
        if (b.kind !== "drone") continue;
      } else if (!b.goal && (goalOnly || !hostile(b))) continue;
      const score = dist(b.p, this.p) * (b.goal ? 1 : 1.5);
      if (score < best) {
        best = score;
        this.target = b;
      }
    }
  }
  cycle() {
    const objects = this.bodies.filter((b) => b.goal || hostile(b));
    const i = objects.findIndex((b) => b === this.target);
    this.target = objects[(i + 1) % objects.length] ?? null;
    this.assist = true;
    this.scan = 0;
  }
  lock(b?: Body) {
    if (b && b !== this.target) {
      this.target = b;
      this.scan = 0;
    } else if (!this.target) this.acquire();
    this.assist = true;
    this.notice("Rota kilitlendi", 1.15);
  }
  private effect(type: Effects["type"], p: V, scale: number, end?: V) {
    this.fx.push({ type, p: p.clone(), scale, end });
  }
  pulse() {
    if (this.pulseTime > 0 || this.state !== "flying") return;
    this.pulseTime = this.pulseDelay;
    const range = 140 + 18 * this.levels[4];
    this.effect("wave", this.p, range);
    for (const b of this.bodies)
      if (hostile(b) && dist(this.p, b.p) < range) {
        if (b.kind !== "boss" || !this.guarded) b.hp -= 34;
        b.stun = 3;
        b.hit = 0.21;
      }
    this.bullets.length = 0;
    this.notice("İyon dalgası · Tehditler sersemledi");
  }
  private hurt(n: number) {
    if (this.immunity > 0) return;
    this.flare = 0.45;
    this.regen = 4;
    this.hull = Math.max(0, this.hull - Math.max(0, n - this.shield));
    this.shield = Math.max(0, this.shield - n);
    this.effect("warn", this.p, 1);
    if (this.hull <= 0) this.finish(false, "Gemi ağır hasar aldı");
  }
  private finish(won: boolean, reason: string) {
    if (this.state !== "flying") return;
    this.state = won ? "win" : "loss";
    this.reason = reason;
  }
  private fly(dt: number, input: Input) {
    let yawRate = input.x * 1.43;
    let pitchRate = input.y * 1.22;
    let wanted = this.speedLimit;
    if (Math.abs(input.x) + Math.abs(input.y) > 0.05) this.assist = false;
    const aim = this.target;
    if (this.assist && aim) {
      const u = aim.p.clone().sub(this.p);
      const d = u.length();
      const error = wrap(Math.atan2(u.x, -u.z) - this.yaw);
      yawRate = turn(error);
      pitchRate = turn(Math.asin(clamp(u.y / Math.max(0.01, d), -1, 1)) - this.pitch);
      const stop = hostile(aim) ? 93 : aim.kind === "station" ? 45 : 11;
      wanted = clamp((d - stop) * 0.82, hostile(aim) ? -10 : 0, wanted) * clamp(1.22 - Math.abs(error), 0, 1);
    }
    this.yaw = wrap(this.yaw + yawRate * dt);
    this.pitch = clamp(this.pitch + pitchRate * dt, -1.52, 1.52);
    this.bank = MathUtils.damp(this.bank, -yawRate * 0.31, 5, dt);
    this.dir.copy(forward(this.yaw, this.pitch));
    if (this.energy > 26) this.boostEmpty = false;
    this.boost = input.boost && !input.brake && !this.boostEmpty && (wanted > 15 || !this.assist);
    if (this.boost) {
      wanted *= 2.65;
      this.energy = Math.max(0, this.energy - dt * (this.hazard === 1 ? 2 : 1) * (23 - this.levels[3] * 2));
      if (this.energy === 0) this.boostEmpty = true;
    } else this.energy = Math.min(100, this.energy + dt * 12);
    this.speed = MathUtils.damp(this.speed, input.brake ? 0 : wanted, input.brake ? 5 : 2.9, dt);
    this.velocity.copy(this.dir).multiplyScalar(this.speed);
    this.p.addScaledVector(this.velocity, dt);
    // Field edges are soft autopilot turnbacks, never invisible instant death.
    if (dist(this.p, this.station.p) > 1380) {
      this.p.sub(this.station.p).setLength(1379).add(this.station.p);
      // At the boundary aim back toward the station, not another objective.
      this.yaw = Math.atan2(this.station.p.x - this.p.x, this.p.z - this.station.p.z);
      this.pitch = 0;
      this.speed = 0;
      this.notice("Görev alanına geri dön", 2);
    }
    const bump = (p: V, r: number) => {
      if (this.p.distanceToSquared(p) > r * r) return;
      const normal = this.p.clone().sub(p);
      if (normal.lengthSq() < 1e-5) normal.y = 1;
      this.p.copy(normal.setLength(r + 0.02)).add(p);
      if (this.immunity === 0 && this.speed > 5) {
        if (!this.assist) this.hurt(this.boost ? 26 : 12);
        this.immunity = 1.35;
      }
      if (this.assist) {
        this.p.y += dt * 26;
        this.p.x += dt * 8;
      }
    };
    bump(this.station.p, 42);
    for (const rock of this.rocks) bump(rock.p, rock.r + 3);
  }
  private shoot(dt: number, input: Input) {
    this.heat = Math.max(0, this.heat - 28 * dt);
    if (this.locked && this.heat < 25) this.locked = false;
    if (this.target && !hostile(this.target) && !this.bodies.some(hostile)) return;
    if (this.coupling || !input.fire || this.cooldown > 0 || this.locked) return;
    this.cooldown = 0.126;
    this.heat += 6.7;
    if (this.heat >= 100) {
      this.locked = true;
      this.notice("Silah soğuyor", 1.7);
    }
    let hit: Body | undefined;
    let best = Infinity;
    for (const b of this.bodies) {
      if (!hostile(b) || b.hp <= 0) continue;
      const delta = b.p.clone().sub(this.p);
      const d = delta.length();
      if (d > gunsRange) continue;
      const dot = delta.normalize().dot(this.dir);
      if (dot < 0.985 - (b.kind === "boss" ? 0.012 : 0)) continue;
      const score = (1 - dot) * 1000 + d * 0.009 - (b === this.target ? 40 : 0);
      if (score < best) {
        best = score;
        hit = b;
      }
    }
    const to = hit?.p.clone() ?? this.p.clone().addScaledVector(this.dir, gunsRange);
    this.effect("beam", this.p, this.side * 2.63, to);
    this.side *= -1;
    if (hit) {
      if (hit.kind === "boss" && this.guarded) {
        this.notice("Önce kalkan avcılarını vur · R ile hedef değiştir");
        return;
      }
      hit.hp -= 17 + 4 * this.levels[2];
      hit.hit = 0.15;
      this.effect("hit", to, 1.7);
    }
  }
  private moveThreat(b: Body, dt: number) {
    const boss = b.kind === "boss";
    const defend = this.action === "protect" && b.goal && b.id % 3 !== 0;
    const destination = defend ? this.station.p : this.p;
    const r = dist(b.p, destination);
    if (b.stun > 0) return;
    if (!b.goal && r > 580) return;
    const t = this.time * (boss ? 0.21 : 0.43) + b.id * 2.39;
    const delta = destination.clone().sub(b.p).normalize();
    b.v.copy(delta).multiplyScalar(clamp((r - (boss ? 106 : 84)) * 0.53, -18, boss ? 19 : 28));
    b.v.x += Math.cos(t) * 11;
    b.v.z += Math.sin(t) * 11;
    b.v.y += Math.cos(t * 1.3) * 7;
    b.p.addScaledVector(b.v, dt);
    b.fire -= dt;
    if (b.fire <= 0 && r < 245) {
      b.fire = (boss ? 0.89 : 2.84) + this.random() * 0.84 - this.sys * 0.085;
      const target = destination.clone();
      if (!defend) target.addScaledVector(this.velocity, Math.min(0.86, r / 180) * 0.75);
      const v = target.sub(b.p).normalize().multiplyScalar(143);
      this.bullets.push({ p: b.p.clone(), v, station: defend, life: 2.4, power: boss ? 15 : 8 + this.sys });
    }
  }
  private threats(dt: number) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.p.addScaledVector(b.v, dt);
      b.life -= dt;
      if (dist(b.p, this.p) < 5) {
        this.hurt(b.power);
        b.life = 0;
      } else if (b.station && dist(b.p, this.station.p) < 32) {
        this.station.hp = Math.max(0, this.station.hp - b.power);
        this.effect("hit", b.p, 5);
        if (!this.station.hp) this.finish(false, "İstasyonun savunması çöktü");
        b.life = 0;
      }
      if (b.life <= 0) this.bullets.splice(i, 1);
    }
  }
  advance(dt: number, input: Input) {
    if (this.state !== "flying") return;
    this.time += dt;
    for (const name of ["cooldown", "regen", "pulseTime", "immunity", "flare", "messageTime"] as const)
      this[name] = Math.max(0, this[name] - dt);
    if (!this.regen)
      this.shield = Math.min(this.maxShield, this.shield + dt * (this.hazard === 0 ? 3.1 : 7.5));
    this.fly(dt, input);
    this.shoot(dt, input);
    this.threats(dt);
    if (this.state !== "flying") return;
    for (let i = this.bodies.length - 1; i > 0; i--) {
      const b = this.bodies[i];
      b.hit = Math.max(0, b.hit - dt);
      b.stun = Math.max(0, b.stun - dt);
      if (hostile(b)) {
        if (b.hp <= 0) {
          this.effect("burst", b.p, b.kind === "boss" ? 25 : 10);
          this.kills++;
          this.shield = Math.min(this.maxShield, this.shield + 9);
        } else {
          this.moveThreat(b, dt);
          continue;
        }
      } else {
        if (this.target !== b) continue;
        this.scan = clamp(this.scan + dt * (this.coupling && input.fire ? 1 : -0.4), 0, this.linkTime);
        if (this.scan < this.linkTime) continue;
        this.scan = 0;
        if (this.action === "rescue") this.rescued++;
        if (b.kind === "cargo") this.hull = Math.min(this.maxHull, this.hull + 18);
        this.effect("get", b.p, 9);
      }
      this.bodies.splice(i, 1);
      if (b.goal) this.progress++;
      if (this.target === b) {
        this.scan = 0;
        this.acquire(true);
        if (!this.target) this.acquire();
      }
    }
    if (this.action === "return" && dist(this.p, this.station.p) <= radius("station")) {
      this.finish(true, "İstasyona dönüldü");
      return;
    }
    if (this.remaining && !this.bodies.some((b) => b.goal)) {
      this.waveDelay += dt;
      if (this.waveDelay >= 1.45) {
        this.waveDelay = 0;
        this.squad();
        this.acquire(true);
      }
    }
    if (this.progress >= this.quota) {
      if (this.id === survival) {
        this.wave++;
        this.station.hp = Math.min(this.station.max, this.station.hp + 80);
        this.hull = Math.min(this.maxHull, this.hull + 40);
      } else {
        this.stage++;
        if (this.action !== "return") this.bodies = this.bodies.filter((b) => !hostile(b));
      }
      this.spawnStage();
    }
  }
}

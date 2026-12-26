// Run from the site root: ballfront/node_modules/.bin/tsx --test scripts/orbit/test.ts
import test from "node:test";
import assert from "node:assert/strict";
import {
  fresh,
  deep,
  briefing,
  improve,
  loadPilot,
  maxLevel,
  missions,
  price,
  reward,
  savePilot,
  survival,
  systems,
  type Pilot,
} from "../../app/games/orbit/campaign";
import { controls, Flight, hostile, step, type Input } from "../../app/games/orbit/flight";

function advance(f: Flight, input: Input) {
  f.advance(step, input);
  f.fx.length = 0; // The renderer normally consumes effects after each frame.
}

// Exercise public controls only. No teleports, artificial damage or save edits.
function sortie(id: number, pilot: Pilot) {
  const f = new Flight(id, pilot);
  const input = controls();
  for (let i = 0; i < 420 / step && f.state === "flying"; i++) {
    const enemy = f.target && hostile(f.target);
    input.fire = f.coupling || !!enemy;
    input.boost = !input.fire && f.distance > 150;
    if (enemy && f.distance < 130 && !f.pulseTime) f.pulse();
    advance(f, input);
  }
  return f;
}

test("20 consecutive missions unlock in order, paying for all upgrades from earned credits", () => {
  let pilot = fresh();
  let kills = 0,
    rescued = 0;
  const visited = new Set<number>();
  assert.equal(missions.length, 20);
  for (const [id, mission] of missions.entries()) {
    assert.equal(pilot.log.length, id);
    const f = sortie(id, pilot);
    visited.add(f.sys);
    assert.equal(f.state, "win", mission.title + " stopped at " + f.action + " " + f.reason);
    assert.equal(f.action, "return");
    assert.equal(f.target, f.station);
    assert.ok(f.distance <= 75);
    assert.equal(f.rescued, mission.steps.find(([action]) => action === "rescue")?.[1] ?? 0);
    kills += f.kills;
    rescued += f.rescued;
    const r = reward(pilot, f.result);
    assert.ok(r.stars >= 1 && r.stars <= 3);
    assert.equal(r.pilot.credits, pilot.credits + r.credits);
    assert.deepEqual(r.pilot.log[id], { time: Math.ceil(f.time), stars: r.stars });
    assert.equal(r.pilot.kills, kills);
    assert.equal(r.pilot.rescued, rescued);
    pilot = r.pilot;
    for (const slot of [2, 1, 0, 3, 4]) {
      const level = pilot.levels[slot];
      if (level !== Math.min(...pilot.levels)) continue;
      const next = improve(pilot, slot);
      if (level < maxLevel && pilot.credits >= price(level)) {
        assert.equal(next.credits, pilot.credits - price(level));
        assert.equal(next.levels[slot], level + 1);
      } else assert.equal(next, pilot);
      pilot = next;
    }
  }
  assert.equal(visited.size, systems.length);
  assert.equal(pilot.log.length, missions.length);
  assert.ok(pilot.levels.every((l) => l === maxLevel));
  assert.equal(improve(pilot, 0), pilot);
  const original = pilot.log[0];
  const replay = sortie(0, pilot);
  const updated = reward(pilot, replay.result).pilot;
  assert.equal(updated.log.length, pilot.log.length);
  assert.ok(updated.log[0].time <= original.time && updated.log[0].stars >= original.stars);
});

test("autopilot requires a deliberate sustained rescue link; switching targets clears partial work", () => {
  const f = new Flight(0, fresh());
  const input = controls();
  for (let i = 0; i < 35 / step; i++) advance(f, input);
  assert.ok(f.coupling);
  assert.equal(f.rescued, 0);
  assert.equal(f.scan, 0);
  input.fire = true;
  for (let i = 0; i < 1 / step; i++) advance(f, input);
  assert.ok(f.scan > 0 && f.scan < f.linkTime);
  assert.equal(f.heat, 0);
  const first = f.target;
  f.cycle();
  assert.notEqual(f.target, first);
  assert.equal(f.scan, 0);
  assert.equal(f.rescued, 0);
  input.x = 1;
  advance(f, input);
  assert.equal(f.assist, false);
  f.lock();
  assert.equal(f.assist, true);
});

test("pulse stuns a nearby drone, clears incoming fire and cannot stack in cooldown", () => {
  const f = new Flight(2, fresh());
  const input = controls();
  for (let i = 0; i < 10 / step && (f.distance >= 120 || !f.bullets.length); i++) advance(f, input);
  const enemy = f.target;
  assert.ok(enemy && hostile(enemy) && f.distance < 120 && f.bullets.length);
  const before = enemy.hp;
  f.pulse();
  assert.equal(f.bullets.length, 0);
  assert.ok(enemy.hp < before && enemy.stun > 0);
  assert.equal(f.pulseTime, f.pulseDelay);
  const hit = enemy.hp;
  advance(f, input);
  f.pulse();
  assert.equal(hit, enemy.hp);
  assert.ok(f.pulseTime < f.pulseDelay);
});

test("failure by hull or station loss freezes simulation and leaves story progress unchanged", () => {
  for (const id of [2, survival]) {
    const p = fresh();
    const f = new Flight(id, p);
    for (let i = 0; i < 120 / step && f.state === "flying"; i++) advance(f, controls());
    assert.equal(f.state, "loss");
    if (id === survival) assert.ok(f.station.hp === 0 && f.hull > 0);
    else assert.ok(f.station.hp > 0 && f.hull === 0);
    const result = f.result;
    f.pulse();
    advance(f, { ...controls(), fire: true, boost: true });
    assert.deepEqual(f.result, result);
    const r = reward(p, result);
    assert.equal(r.stars, 0);
    assert.equal(r.credits, 0);
    assert.equal(r.pilot.log.length, 0);
  }
});

test("survival escalates, tracks best completed wave and never unlocks story chapters", () => {
  const pilot = fresh();
  const f = sortie(survival, pilot);
  assert.ok(f.wave >= 2);
  assert.equal(f.state, "loss");
  assert.equal(f.quota, 4 + f.wave * 2);
  const result = reward(pilot, f.result);
  assert.equal(result.stars, 0);
  assert.equal(result.pilot.wave, f.wave);
  assert.equal(result.pilot.log.length, 0);
  assert.equal(result.credits, 50 * f.wave);
});

test("save round-trip, invalid fields, corrupt JSON and denied storage", () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    let raw: string | null = null;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        setItem(_key: string, value: string) {
          raw = value;
        },
        getItem() {
          return raw;
        },
      },
    });
    const start = loadPilot();
    assert.deepEqual(start, fresh());
    assert.equal(improve(start, 0), start);
    const flight = sortie(0, start);
    const first = reward(start, flight.result).pilot;
    const upgraded = improve(first, 1);
    assert.equal(improve(first, -1), first);
    assert.ok(new Flight(0, upgraded).maxShield > flight.maxShield);
    assert.equal(savePilot(upgraded), true);
    assert.deepEqual(loadPilot(), upgraded);
    for (const malformed of [
      "{",
      "null",
      JSON.stringify({ ...upgraded, credits: -1 }),
      JSON.stringify({ ...upgraded, levels: [0, 0, 0, 0, maxLevel + 1] }),
      JSON.stringify({ ...upgraded, log: [{ stars: 9, time: 0 }] }),
    ]) {
      raw = malformed;
      assert.deepEqual(loadPilot(), fresh());
    }
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get() {
        throw new Error("storage denied");
      },
    });
    assert.equal(savePilot(upgraded), false);
    assert.deepEqual(loadPilot(), fresh());
  } finally {
    if (old) Object.defineProperty(globalThis, "localStorage", old);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

test("the command ship resists direct fire while guarded; sustained fire overheats and recovers", () => {
  const flight = new Flight(7, fresh());
  const input = { ...controls(), fire: true };
  for (let i = 0; i < 30 / step && !flight.guarded; i++) advance(flight, input);
  assert.equal(flight.target?.kind, "drone");
  const boss = flight.enemies.find((b) => b.kind === "boss");
  assert.ok(boss && flight.guarded);
  flight.lock(boss);
  input.fire = false;
  for (let i = 0; i < 2 / step; i++) advance(flight, input);
  input.fire = true;
  for (let i = 0; i < 8 / step && !flight.locked; i++) advance(flight, input);
  assert.equal(flight.locked, true);
  assert.equal(boss.hp, boss.max);
  assert.equal(flight.guarded, true);
  input.fire = false;
  for (let i = 0; i < 4 / step; i++) advance(flight, input);
  assert.equal(flight.locked, false);
  flight.cycle();
  assert.equal(flight.target?.kind, "drone");
});

test("deep-space hazards rotate and only a completed trip changes the saved route", () => {
  const pilot = fresh();
  const clear = sortie(0, pilot);
  const initial = reward(pilot, clear.result).pilot;
  const start = new Flight(deep, initial);
  assert.ok(start.assist);
  const f = new Flight(deep, initial);
  for (let t = 0; t < 30 / step && f.progress === 0; t++) advance(f, { ...controls(), fire: f.coupling });
  assert.equal(f.progress, 1);
  assert.equal(f.state, "flying");
  assert.equal(f.assist, false);
  assert.equal(reward(initial, f.result).pilot.route, 0);
  const input = controls();
  for (let i = 0; i < 420 / step && start.state === "flying"; i++) {
    if (!start.assist) start.lock();
    const enemy = start.target && hostile(start.target);
    input.fire = start.coupling || !!enemy;
    input.boost = !input.fire && start.distance > 150;
    if (enemy && start.distance < 130 && !start.pulseTime) start.pulse();
    advance(start, input);
  }
  assert.equal(start.state, "win");
  const next = reward(initial, start.result).pilot;
  assert.equal(next.route, 1);
  assert.deepEqual(next.log, initial.log);
  assert.notDeepEqual(briefing(deep, next.route).steps, start.spec.steps);
  assert.notEqual(new Flight(deep, next).sys, start.sys);
});

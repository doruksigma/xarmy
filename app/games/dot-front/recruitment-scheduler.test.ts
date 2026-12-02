import assert from "node:assert/strict";
import test from "node:test";
import { CITY_PRODUCTION, STEP, SUPPORT_INTERVALS, dist, units } from "./config";
import { createMatch, MAX_CLASSIC_UNITS, recruitmentStatus, step, supply } from "./engine";
import type { Match, Unit } from "./engine";
import { packMatch, unpackMatch } from "./online-protocol";
import { validMatch } from "./storage";
import { isSupplied, TERRITORY_COLS, TERRITORY_SPACING } from "./territory";

function quietTick(state: Match): void {
  for (const unit of state.units) {
    unit.stance = "manual"; unit.order = { mode: "hold" }; unit.path = [];
    unit.waypoint = 0; unit.cooldown = 100;
  }
  step(state, STEP, [], () => {});
}

function ready(state: Match, id: number): void {
  state.cities[id].build = { kind: "light", elapsed: CITY_PRODUCTION };
}

test("a conquered high-ID city shares scarce recruitment turns across full cycles, opponent spawns and online resume", () => {
  const state = createMatch("normal", "fair-captured-city", true, "plains");
  const oldCity = state.cities[0], captured = state.cities[49];
  for (const city of state.cities) if (city.owner === 1 && city !== oldCity) city.owner = 0;
  captured.owner = 1; captured.repeat = true; ready(state, captured.id); ready(state, oldCity.id);
  // A connected captured city must be tested separately from an isolated
  // occupation that correctly cannot recruit.
  for (let row = Math.floor((captured.y - 2) / TERRITORY_SPACING); row <= Math.floor((captured.y + 2) / TERRITORY_SPACING); row++) {
    for (let col = 0; col <= Math.floor((captured.x + 2) / TERRITORY_SPACING); col++) {
      const cell = row * TERRITORY_COLS + col;
      if (state.territory.owners[cell]) state.territory.owners[cell] = 1;
    }
  }
  state.territory.revision++;
  const blue = state.units.filter(unit => unit.team === 1 && unit.kind === "light").slice(0, 10);
  blue.forEach((unit, index) => Object.assign(unit, { x: 4.5 + index, y: 20.5 }));
  const red = state.units.find(unit => unit.team === 2)!;
  Object.assign(red, { x: 130.5, y: 60.5 }); state.units = [...blue, red];
  assert.ok(isSupplied(state, 1, captured));
  assert.deepEqual(supply(state, 1), { used: 10, capacity: 10 });
  quietTick(state);
  assert.equal(recruitmentStatus(state, 1).reason, "supply");
  assert.ok(validMatch(state));
  const resumed = unpackMatch(packMatch(state)); assert.ok(resumed);

  for (let turn = 0; turn < 6; turn++) {
    const expected = turn % 2 === 0 ? oldCity : captured;
    for (const match of [state, resumed]) {
      // Each freed slot arrives after both city queues could become ready
      // again; an ascending-ID scan would give every turn to the old city.
      ready(match, oldCity.id); ready(match, captured.id);
      ready(match, 25); quietTick(match);
      assert.equal(recruitmentStatus(match, 1).reason, "supply");
      match.units.find(unit => unit.team === 1)!.hp = 0;
      const nextId = match.nextId;
      quietTick(match);
      const recruit = match.units.find(unit => unit.id >= nextId && unit.team === 1)!;
      assert.ok(recruit && dist(recruit, expected) <= 1.5, `turn ${turn}: city ${expected.id} receives its reserved turn`);
      assert.equal(supply(match, 1).used, 10);
    }
    assert.deepEqual(resumed, state, "restored queue ordering remains authoritative even while the opponent recruits");
  }
});

test("ready ground, artillery and aircraft queues all resume in turn when shared supply becomes free", () => {
  const state = createMatch("normal", "shared-recruitment-turns", true, "plains"), city = state.cities[0];
  for (const other of state.cities) if (other.owner === 1 && other !== city) other.owner = 0;
  const blue = state.units.filter(unit => unit.team === 1 && unit.kind === "light").slice(0, 5);
  blue.forEach((unit, index) => Object.assign(unit, { x: 4.5 + index, y: 20.5 }));
  state.units = [...blue, state.units.find(unit => unit.team === 2)!];
  ready(state, city.id); state.support[0] = { artillery: SUPPORT_INTERVALS.artillery, aircraft: SUPPORT_INTERVALS.aircraft };
  quietTick(state);
  const expected = ["light", "artillery", "aircraft", "light"] as const;
  for (const kind of expected) {
    const status = recruitmentStatus(state, 1);
    assert.equal(status.reason, "supply"); assert.equal(status.waitingKind, kind);
    const cost = units[kind].supply, own = state.units.filter(unit => unit.team === 1);
    const exact = own.find(unit => units[unit.kind].supply === cost);
    const removed = exact ? [exact] : own.filter(unit => unit.kind === "light").slice(0, cost);
    assert.equal(removed.reduce((sum, unit) => sum + units[unit.kind].supply, 0), cost);
    for (const unit of removed) unit.hp = 0;
    const nextId = state.nextId; quietTick(state);
    assert.equal(state.units.find(unit => unit.id === nextId)?.kind, kind);
    assert.ok(supply(state, 1).used <= supply(state, 1).capacity);
    // All queues become due again between casualties; completing one must not
    // let it cut back in ahead of the already waiting request.
    ready(state, city.id); state.support[0] = { artillery: SUPPORT_INTERVALS.artillery, aircraft: SUPPORT_INTERVALS.aircraft };
    quietTick(state);
  }
});

test("the 600-entity guard stops a ready city and automatically resumes after one global slot is freed", () => {
  const state = createMatch("normal", "bounded-recruitment", true, "plains");
  const blue = state.units.filter(unit => unit.team === 1 && unit.kind === "light").slice(0, 10);
  const template = state.units.find(unit => unit.team === 2)!;
  const red: Unit[] = Array.from({ length: MAX_CLASSIC_UNITS - blue.length }, (_, index) => ({ ...structuredClone(template),
    id: state.nextId++, kind: "light", hp: units.light.hp, x: 90.5 + index % 40, y: 10.5 + Math.floor(index / 40) }));
  state.units = [...blue, ...red]; ready(state, 0);
  const firstId = state.nextId;
  quietTick(state);
  assert.equal(state.units.length, MAX_CLASSIC_UNITS); assert.equal(state.nextId, firstId);
  assert.equal(state.cities[0].build!.elapsed, CITY_PRODUCTION);
  assert.equal(recruitmentStatus(state, 1).reason, "limit");
  red[0].hp = 0; quietTick(state);
  assert.equal(state.units.length, MAX_CLASSIC_UNITS);
  assert.equal(state.units.find(unit => unit.id === firstId)?.team, 1);
  assert.equal(state.cities[0].build!.elapsed, 0);
});

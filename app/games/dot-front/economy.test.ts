import assert from "node:assert/strict";
import test from "node:test";
import { AIRCRAFT_DECAY, CITY_PRODUCTION, STEP, units } from "./config";
import type { Kind } from "./config";
import { createMatch, step } from "./engine";
import { validMatch } from "./storage";

test("legacy empty treasuries and maintenance shortages have no effect on health, orders or production", () => {
  const state = createMatch("normal", "money-removed", true, "plains"), template = state.units[0];
  state.elapsed = 30;
  state.economy = [{ money: 0, shortage: 30 }, { money: 0, shortage: 30 }];
  state.units = ([1, 2] as const).flatMap(team => (["light", "heavy", "artillery", "aircraft"] as Kind[]).map((kind, index) => ({
    ...structuredClone(template), id: state.nextId++, x: team === 1 ? 10.5 : 130.5,
    y: 20.5 + index * 6, kind, team, hp: units[kind].hp, stance: "manual" as const,
  })));
  const rich = structuredClone(state);
  rich.economy = [{ money: Number.MAX_SAFE_INTEGER, shortage: 0 }, { money: Number.MAX_SAFE_INTEGER, shortage: 0 }];
  assert.ok(validMatch(state));
  for (let tick = 0; tick < 100; tick++) {
    step(state, STEP, [], () => {});
    step(rich, STEP, [], () => {});
  }
  assert.deepEqual(state, { ...rich, economy: state.economy });
  for (const unit of state.units) {
    const expected = units[unit.kind].hp - (unit.kind === "aircraft" ? 5 * AIRCRAFT_DECAY : 0);
    assert.ok(Math.abs(unit.hp - expected) < 1e-7, `${unit.kind}: only normal aircraft aging applies`);
  }
  assert.deepEqual(state.economy, [{ money: 0, shortage: 30 }, { money: 0, shortage: 30 }]);
});

test("city and support recruitment continue with zero legacy money", () => {
  const state = createMatch("normal", "free-recruitment", true, "plains");
  for (const budget of state.economy) budget.money = 0;
  for (const city of state.cities) city.build!.elapsed = CITY_PRODUCTION - STEP;
  for (const support of state.support) { support.aircraft = 10 - STEP; support.artillery = 60 - STEP; }
  step(state, STEP, [], () => {});
  assert.equal(state.units.filter(unit => unit.kind === "light" || unit.kind === "heavy").length, 100);
  assert.equal(state.units.filter(unit => unit.kind === "artillery").length, 2);
  assert.equal(state.units.filter(unit => unit.kind === "aircraft").length, 2);
  assert.equal(state.result, null);
  assert.ok(validMatch(state));
});

import assert from "node:assert/strict";
import test from "node:test";
import { CAPITULATION_LOSS_PERCENT, STEP } from "./config";
import type { Team } from "./config";
import { homelandLoss } from "./capitulation";
import { createMatch, step } from "./engine";
import type { Match } from "./engine";
import { validMatch } from "./storage";
import { mapIds } from "./terrain";
import { createTerritory, TERRITORY_COLS } from "./territory";

function loseHomeland(state: Match, team: Team, count: number): void {
  const original = createTerritory(state.map).owners;
  for (let cell = 0; cell < original.length && count > 0; cell++) if (original[cell] === team) {
    state.territory.owners[cell] = 3 - team;
    count--;
  }
  assert.equal(count, 0);
  state.territory.revision++;
}

test("all maps count only original walkable homeland, with the exact seventy-percent threshold", () => {
  for (const map of mapIds) for (const team of [1, 2] as const) {
    const state = createMatch("normal", `homeland-${map}-${team}`, false, map);
    const original = createTerritory(map).owners;
    const total = original.filter(owner => owner === team).length;
    const threshold = Math.ceil(total * CAPITULATION_LOSS_PERCENT / 100);
    assert.deepEqual(homelandLoss(state)[team - 1], { original: total, lost: 0, capitulated: false });
    loseHomeland(state, team, threshold - 1);
    assert.deepEqual(homelandLoss(state)[team - 1], { original: total, lost: threshold - 1, capitulated: false });
    loseHomeland(state, team, threshold);
    assert.deepEqual(homelandLoss(state)[team - 1], { original: total, lost: threshold, capitulated: true });
    assert.ok(original.every((owner, cell) => owner || state.territory.owners[cell] === 0));
  }
});

test("foreign conquests do not compensate for lost homeland and cache follows revision or owner-array replacement", () => {
  const state = createMatch("normal", "homeland-counterattack", false, "plains");
  const total = homelandLoss(state)[0].original;
  loseHomeland(state, 1, Math.ceil(total * .7));
  const original = createTerritory(state.map).owners;
  for (let cell = 0; cell < original.length; cell++) if (original[cell] === 2) state.territory.owners[cell] = 1;
  state.territory.revision++;
  const losses = homelandLoss(state);
  assert.equal(losses[0].capitulated, true);
  assert.equal(losses[1].capitulated, true);
  assert.strictEqual(homelandLoss(state), losses, "unchanged simulation steps reuse counts");
  state.territory.owners = original;
  assert.equal(homelandLoss(state)[0].lost, 0, "restoring an ownership array invalidates cached counts");
});

test("crossing seventy percent transfers all remaining land and cities, removes defeated armies and cancels stale orders", () => {
  for (const defeated of [1, 2] as const) {
    const winner = (3 - defeated) as Team;
    const state = createMatch("normal", `capitulation-${defeated}`, false, "plains");
    const defeatedUnits = state.units.filter(unit => unit.team === defeated);
    const oldCities = state.cities.filter(city => city.owner === defeated);
    for (const city of oldCities) {
      city.build = { kind: "heavy", elapsed: 50 };
      city.rally = { x: 20.5, y: 20.5 };
      city.capturing = winner;
      city.progress = 12;
    }
    state.units.find(unit => unit.team === winner)!.order = { mode: "attack", target: defeatedUnits[0].id };
    state.units.find(unit => unit.team === defeated)!.kind = "aircraft";
    loseHomeland(state, defeated, Math.ceil(homelandLoss(state)[defeated - 1].original * .7));
    assert.equal(state.result, null);
    step(state, STEP, [], () => assert.fail("a defeated state must finish before new AI orders"));
    assert.equal(state.result, winner === 1 ? "won" : "lost");
    assert.equal(state.units.length, 25);
    assert.ok(state.units.every(unit => unit.team === winner && unit.hp > 0 && unit.order.mode !== "attack"));
    assert.ok(state.territory.owners.every(owner => owner === 0 || owner === winner));
    assert.ok(state.cities.every(city => city.owner === winner));
    assert.ok(oldCities.every(city => city.build?.kind === "light" && city.build.elapsed === 0 &&
      city.rally === null && city.capturing === 0 && city.progress === 0));
    assert.equal(defeated === 1 ? state.report.fallen : state.report.killed, 25);
    assert.equal(state.report.captured, winner === 1 ? 25 : 0);
    assert.ok(validMatch(state), "terminal result still satisfies save and online snapshot validation");
    const completed = structuredClone(state);
    step(state, STEP, [], () => {});
    assert.deepEqual(state, completed, "capitulation cannot repeat losses or advance finished matches");
  }
});

test("simultaneous homeland collapse produces a draw without exchanging or reviving armies", () => {
  const state = createMatch("normal", "simultaneous-capitulation", false, "plains");
  for (const team of [1, 2] as const) loseHomeland(state, team, Math.ceil(homelandLoss(state)[team - 1].original * .7));
  const owners = [...state.territory.owners];
  step(state, STEP, [], () => {});
  assert.equal(state.result, "draw");
  assert.equal(state.units.length, 0);
  assert.deepEqual(state.report, { fallen: 25, killed: 25, captured: 0 });
  assert.ok(state.cities.every(city => !city.owner && !city.build && !city.repeat && !city.progress));
  assert.deepEqual(state.territory.owners, owners, "draw cannot arbitrarily award territory to either side");
  assert.ok(validMatch(state));
});

test("a retreat below seventy percent stays playable even after losing many cities", () => {
  const state = createMatch("normal", "retreat-not-capitulation", true, "plains");
  state.units = [];
  // A contiguous western homeland strip has no extra pocket capture.
  for (let cell = 0; cell < state.territory.owners.length; cell++) {
    if (state.territory.owners[cell]) state.territory.owners[cell] = cell % TERRITORY_COLS < 46 ? 1 : 2;
  }
  state.territory.revision++;
  for (const city of state.cities) if (city.x >= 23) city.owner = 2;
  assert.equal(homelandLoss(state)[0].capitulated, false);
  assert.ok(state.cities.filter(city => city.owner === 1).length < 15);
  step(state, STEP, [], () => {});
  assert.equal(state.result, null);
});

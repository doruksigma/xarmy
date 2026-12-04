import assert from "node:assert/strict";
import test from "node:test";
import type { Kind, Point } from "../config";
import { createWorldGame, issueWorldMove, setWorldStance, stepWorld, WORLD_STEP } from "./engine";
import { CELL, countryIndexById, initialOwners, isWorldLand, ownerAt, worldCell } from "./geography";
import { coastalAccess, isWorldSea, waterLineClear } from "./naval-geography";
import { planWorldTransport, walkWorldTransport, WORLD_TRANSPORT_SPEED } from "./naval";
import { setWorldEntrenchment, worldUnitStats } from "./combat";
import { applyWorldCommand } from "./commands";
import { isWorldEmbarked } from "./transport-state";
import { packWorld, unpackWorld } from "./online-protocol";
import { validWorld } from "./storage";
import { applyWorldSimulationSnapshot, createWorldSnapshotEncoder } from "./simulation-snapshot";
import type { WorldGame, WorldUnit } from "./types";

const original = createWorldGame("germany", "naval-integration");
const german = countryIndexById.get("germany")!;
const legal = new Set([german]);
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const position = (point: Point): Point => ({ x: point.x, y: point.y });

function seaTarget(berth: Point): Point {
  for (const [dx, dy] of [[-4, 0], [0, -4], [4, 0], [0, 4]]) {
    const point = { x: berth.x + dx * CELL, y: berth.y + dy * CELL };
    if (isWorldSea(point) && waterLineClear(berth, point)) return point;
  }
  throw new Error("The Hamburg fixture needs an open adjacent sea route");
}

function fixture(kind: Kind = "light") {
  const game = structuredClone(original), city = game.cities.find(city => city.id === "germany-1")!;
  const access = coastalAccess(city, game.territory, legal, 3)!;
  assert.ok(access);
  const unit: WorldUnit = { ...access.land, id: game.nextId++, country: "germany", kind,
    hp: worldUnitStats(kind).hp, cooldown: 1000, stance: "manual", order: { mode: "hold" },
    path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false };
  game.units = [unit]; game.nextAi = Number.MAX_SAFE_INTEGER;
  return { game, city, access, unit, target: seaTarget(access.water) };
}

/** Direct walking avoids simulating every other nation during a long voyage. */
function walkUntil(game: WorldGame, unit: WorldUnit, done: () => boolean,
  observe: () => void = () => {}, permissions = legal): Point | null {
  let landed: Point | null = null;
  for (let tick = 0; tick < 10_000 && !done(); tick++) {
    const before = position(unit);
    landed = walkWorldTransport(game, unit, .05, permissions) ?? landed;
    assert.ok(distance(before, unit) <= Math.max(worldUnitStats(unit.kind).speed, WORLD_TRANSPORT_SPEED) * .05 + 1e-8,
      "a phase change must not teleport the formation");
    observe();
  }
  assert.ok(done(), `voyage stalled at ${unit.transport?.phase ?? "land"}`);
  return landed;
}

function sail(game: WorldGame, unit: WorldUnit, target: Point): void {
  assert.ok(issueWorldMove(game, [unit.id], target));
  walkUntil(game, unit, () => unit.transport?.phase === "afloat");
  assert.ok(isWorldSea(unit, game.territory)); assert.ok(distance(unit, target) < 1e-7);
}

test("ground orders visit the nearest owned coastal city before boarding and move continuously through every stage", () => {
  const { game, city, access, unit, target } = fixture(), before = position(unit), kinds = game.units.map(unit => unit.kind);
  assert.ok(issueWorldMove(game, [unit.id], target));
  assert.deepEqual(position(unit), before); assert.equal(unit.transport?.phase, "city");
  assert.equal(unit.transport?.cityId, city.id); assert.ok(distance(unit.path.at(-1)!, city) < .01);
  stepWorld(game, WORLD_STEP);
  assert.ok(distance(before, unit) > 0 && distance(before, unit) <= worldUnitStats(unit.kind).speed * WORLD_STEP + 1e-8);
  assert.ok(isWorldLand(unit, game.territory));
  let visitedCity = distance(unit, city) < .04;
  const stages = new Set<string>([unit.transport!.phase]);
  walkUntil(game, unit, () => unit.transport?.phase === "afloat", () => {
    if (distance(unit, city) < .04) visitedCity = true;
    if (unit.transport) stages.add(unit.transport.phase);
    if (isWorldEmbarked(unit)) assert.ok(visitedCity, "standing at the shore is not enough; the army first visits its launch city");
    if (unit.transport?.phase === "city" || unit.transport?.phase === "coast") assert.ok(isWorldLand(unit, game.territory));
  });
  assert.ok(visitedCity); assert.deepEqual([...stages], ["city", "coast", "sea", "afloat"]);
  assert.ok(distance(unit, target) < 1e-7); assert.deepEqual(game.units.map(unit => unit.kind), kinds);
  assert.equal(game.units.length, 1); assert.equal(unit.transport!.cityId, city.id);
  assert.deepEqual(unit.transport!.coast, access.land); assert.ok(validWorld(game));
});

test("holding and retargeting at sea retain the boat, then landing restores the same armored formation", () => {
  const { game, unit, target, access } = fixture("heavy"), id = unit.id, health = unit.hp;
  sail(game, unit, target);
  assert.ok(setWorldStance(game, [id], "hold")); const held = position(unit);
  stepWorld(game, WORLD_STEP); assert.deepEqual(position(unit), held); assert.equal(unit.transport?.phase, "afloat");
  assert.ok(setWorldStance(game, [id], "attack")); assert.equal(unit.transport?.phase, "afloat");
  assert.ok(setWorldStance(game, [id], "defend")); assert.equal(unit.transport?.phase, "afloat");
  assert.ok(issueWorldMove(game, [id], access.water));
  assert.equal(unit.transport?.phase, "sea"); assert.equal(Object.hasOwn(unit.transport!, "landing"), false);
  assert.ok(validWorld(game)); walkUntil(game, unit, () => unit.transport?.phase === "afloat");
  assert.ok(issueWorldMove(game, [id], access.land)); assert.ok(unit.transport?.landing);
  const stages = new Set<string>();
  const landed = walkUntil(game, unit, () => !unit.transport, () => { if (unit.transport) stages.add(unit.transport.phase); });
  assert.ok(stages.has("land")); assert.deepEqual(landed, access.land); assert.ok(isWorldLand(unit, game.territory));
  assert.equal(unit.id, id); assert.equal(unit.kind, "heavy"); assert.equal(unit.country, "germany"); assert.equal(unit.hp, health);
  assert.equal(game.units.length, 1); assert.ok(validWorld(game));
});

test("neutral coast orders are rejected without canceling a boat's existing voyage", () => {
  const { game, unit, target } = fixture(); sail(game, unit, target);
  const city = game.cities.find(city => city.id === "france-city-3")!;
  const coast = coastalAccess(city, game.territory, new Set([countryIndexById.get("france")!]), 3)!;
  const before = structuredClone(unit);
  assert.equal(planWorldTransport(game, unit, coast.land, legal), null);
  assert.equal(applyWorldCommand(game, "germany", { kind: "move", ids: [unit.id], point: coast.land }), false); assert.deepEqual(unit, before);
  assert.equal(ownerAt(game.territory, coast.land), countryIndexById.get("france"));
});

test("captured coastal cities can launch armies while losing a city before departure cancels safely", () => {
  const { game, unit } = fixture();
  const city = game.cities.find(city => city.id === "france-city-3")!;
  const access = coastalAccess(city, game.territory, new Set([countryIndexById.get("france")!]), 3)!;
  city.owner = "germany";
  for (const point of [...access.landPath, access.land, city]) game.territory[worldCell(point)] = german;
  game.revision++; Object.assign(unit, access.land);
  assert.ok(issueWorldMove(game, [unit.id], access.water)); assert.equal(unit.transport?.cityId, city.id);
  walkUntil(game, unit, () => unit.transport?.phase === "afloat"); assert.ok(validWorld(game));
  assert.equal(city.home, "france", "occupation does not rewrite the historical city identity");
  city.owner = "france";
  assert.ok(issueWorldMove(game, [unit.id], { x: unit.x + .1, y: unit.y }));
  walkUntil(game, unit, () => unit.transport?.phase === "afloat"); assert.ok(validWorld(game), "losing the departure city cannot invalidate a boat already at sea");
  const second = fixture(); assert.ok(issueWorldMove(second.game, [second.unit.id], second.target));
  second.city.owner = "france"; const before = position(second.unit);
  walkWorldTransport(second.game, second.unit, .1, legal);
  assert.equal(second.unit.transport, undefined); assert.deepEqual(position(second.unit), before);
  assert.equal(second.unit.order.mode, "hold"); assert.ok(isWorldLand(second.unit, second.game.territory));
});

test("aircraft cross the sea as aircraft and never visit a coastal embarkation city", () => {
  const { game, unit, target } = fixture("aircraft"), before = position(unit);
  assert.equal(planWorldTransport(game, unit, target, legal), null);
  assert.ok(issueWorldMove(game, [unit.id], target)); assert.equal(unit.transport, undefined);
  assert.deepEqual(unit.path, [target]); stepWorld(game, WORLD_STEP);
  assert.ok(distance(before, unit) > 0); assert.equal(unit.kind, "aircraft"); assert.equal(unit.transport, undefined);
  for (let tick = 0; tick < 3; tick++) stepWorld(game, WORLD_STEP);
  assert.ok(isWorldSea(unit, game.territory)); assert.equal(isWorldEmbarked(unit), false);
  assert.ok(validWorld(game));
});

test("entrenchment cancels a land-side embarkation order but rejects formations already aboard", () => {
  for (const phase of ["city", "coast"]) {
    const { game, unit, target } = fixture(); assert.ok(issueWorldMove(game, [unit.id], target));
    if (phase === "coast") walkUntil(game, unit, () => unit.transport?.phase === phase);
    assert.equal(unit.transport?.phase, phase); const before = position(unit);
    assert.ok(setWorldEntrenchment(game, [unit.id], "germany", true)); assert.equal(unit.transport, undefined);
    assert.equal(unit.order.mode, "hold"); assert.deepEqual(unit.path, []); assert.equal(unit.entrenching, true);
    stepWorld(game, WORLD_STEP); assert.deepEqual(position(unit), before); assert.ok(validWorld(game));
  }
  const { game, unit, target } = fixture(); sail(game, unit, target); const before = structuredClone(unit);
  assert.equal(setWorldEntrenchment(game, [unit.id], "germany", true), false); assert.deepEqual(unit, before);
});

test("real city, coast, sea, afloat and landing snapshots persist exactly and resume deterministically", () => {
  const { game, unit, target, access } = fixture(), snapshots = new Map<string, WorldGame>();
  const capture = () => { if (unit.transport && !snapshots.has(unit.transport.phase)) snapshots.set(unit.transport.phase, structuredClone(game)); };
  assert.ok(issueWorldMove(game, [unit.id], target)); capture();
  walkUntil(game, unit, () => unit.transport?.phase === "afloat", capture);
  assert.ok(issueWorldMove(game, [unit.id], access.land));
  walkUntil(game, unit, () => !unit.transport, capture);
  assert.deepEqual([...snapshots.keys()], ["city", "coast", "sea", "afloat", "land"]);
  for (const [stage, source] of snapshots) {
    assert.ok(validWorld(source), `${stage} must be a valid save`);
    const saved = structuredClone(source);
    const online = unpackWorld(JSON.parse(JSON.stringify(packWorld(source))))!;
    assert.ok(online, `${stage} must decode online`); assert.deepEqual(online, source);
    const mirror = structuredClone(original), encoder = createWorldSnapshotEncoder();
    const { packet, transfer } = encoder.encode(source); applyWorldSimulationSnapshot(mirror, structuredClone(packet, { transfer }));
    assert.deepEqual(mirror, source);
    for (let tick = 0; tick < 3; tick++) {
      for (const copy of [source, saved, online, mirror]) stepWorld(copy, WORLD_STEP);
      for (const copy of [saved, online, mirror]) assert.deepEqual(copy, source, `${stage} continuation diverged`);
    }
    assert.ok(validWorld(source), `${stage} continuation must remain saveable`);
  }
  assert.deepEqual(initialOwners, original.territory, "naval movement cannot mutate the immutable atlas");
});

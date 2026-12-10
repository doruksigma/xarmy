import assert from "node:assert/strict";
import test from "node:test";
import { worldUnitStats } from "./combat";
import { countries } from "./geography";
import { guestWorldShots, MAX_GUEST_SHOT_SEARCHES, MAX_GUEST_TARGET_CHECKS } from "./guest-shots";
import type { WorldGame, WorldUnit } from "./types";

function fixture(): WorldGame {
  return { version: 1, id: "guest-shots", player: "germany", elapsed: 2, nextId: 1, seed: 1,
    month: 0, nextAi: 0, territory: new Uint16Array(), revision: 0,
    countries: Object.fromEntries(countries.map(({ id }) => [id, { id, money: 0, shortage: 0,
      artillery: 0, aircraft: 0, losses: 0 }])), cities: [], units: [], wars: [{ a: "germany", b: "france", at: 0 }],
    justifications: [], events: [], nextEvent: 1, result: null };
}
function army(game: WorldGame, country = "germany", x = 230, y = 80, kind: WorldUnit["kind"] = "light"): WorldUnit {
  const unit: WorldUnit = { id: game.nextId++, country, kind, x, y, hp: worldUnitStats(kind).hp,
    cooldown: 1, stance: "manual", order: { mode: "hold" }, path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false };
  game.units.push(unit); return unit;
}

test("guest shots choose nearest hostile target, break distance ties by ID and never change combat", () => {
  const game = fixture(), shooter = army(game), lowerId = army(game, "france", 230.5, 80), higherId = army(game, "france", 229.5, 80);
  army(game, "germany", 230.1, 80);
  army(game, "italy", 230.05, 80);
  game.units = [higherId, shooter, lowerId, ...game.units.slice(3)];
  const before = structuredClone(game), shots = guestWorldShots(game, "germany", new Map([[shooter.id, 0]]));
  assert.equal(shots.length, 1);
  assert.deepEqual(shots[0].to, { x: lowerId.x, y: lowerId.y });
  assert.equal(shots[0].expires, 2.8);
  assert.deepEqual(game, before);
});

test("support shots exclude aircraft, out-of-range and dead targets", () => {
  const game = fixture(), shooter = army(game, "germany", 230, 80, "artillery");
  army(game, "france", 230.1, 80, "aircraft");
  army(game, "france", 230.2, 80).hp = 0;
  army(game, "france", 245, 80);
  const boundary = army(game, "france", 244, 80);
  const shots = guestWorldShots(game, "germany", new Map([[shooter.id, 0]]));
  assert.equal(shots.length, 1);
  assert.deepEqual(shots[0].to, { x: boundary.x, y: boundary.y });
});

test("guest effect reconstruction obeys fog and never fires from a transport boat", () => {
  const game = fixture(), shooter = army(game, "germany", 230, 80, "artillery");
  game.options = { difficulty: "normal", fog: true };
  army(game, "france", 240, 80);
  const previous = new Map([[shooter.id, 0]]);
  assert.deepEqual(guestWorldShots(game, "germany", previous), [], "hidden target within artillery range is not revealed");
  game.options.fog = false;
  assert.equal(guestWorldShots(game, "germany", previous).length, 1);
  shooter.transport = { phase: "afloat", cityId: "berlin", coast: { x: 230, y: 80 }, berth: { x: 230, y: 80 }, target: { x: 240, y: 80 } };
  assert.deepEqual(guestWorldShots(game, "germany", previous), []);
});

test("unchanged or newly arrived cooldowns do not create replayed shots", () => {
  const game = fixture(), shooter = army(game);
  army(game, "france", 230.5, 80);
  for (const previous of [new Map<number, number>(), new Map([[shooter.id, 1]]), new Map([[shooter.id, 2]])])
    assert.deepEqual(guestWorldShots(game, "germany", previous), []);
});

test("synchronized salvos have a fixed search budget even when no target survives", () => {
  const game = fixture();
  for (let i = 0; i < 15000; i++) army(game, "germany", 230 + i % 100, 80 + Math.floor(i / 100) * .1);
  let reads = 0;
  class Cooldowns extends Map<number, number> { override get() { reads++; return 0; } }
  assert.deepEqual(guestWorldShots(game, "germany", new Cooldowns()), []);
  assert.equal(reads, MAX_GUEST_SHOT_SEARCHES, "a missing target must not turn the budget into a full-world search per shooter");
});

test("dense simultaneous hits retain only the bounded cosmetic effects", () => {
  const game = fixture();
  for (let i = 0; i < 600; i++) army(game, "germany", 230, 80);
  const target = army(game, "france", 230.5, 80);
  const previous = new Map(game.units.map(unit => [unit.id, 0]));
  const shots = guestWorldShots(game, "germany", previous);
  assert.equal(shots.length, MAX_GUEST_SHOT_SEARCHES);
  assert.ok(shots.every(shot => shot.to.x === target.x && shot.to.y === target.y));
});

test("even a whole-world pileup cannot exceed the total cosmetic target budget", () => {
  const game = fixture();
  for (let i = 0; i < 600; i++) army(game, "germany", 230, 80);
  for (let i = 0; i < MAX_GUEST_TARGET_CHECKS + 100; i++) army(game, "france", 230.5, 80);
  const previous = new Map(game.units.map(unit => [unit.id, 0]));
  const shots = guestWorldShots(game, "germany", previous);
  assert.equal(shots.length, 1, "the first dense search exhausts the shared budget");
  assert.deepEqual(shots[0].to, { x: 230.5, y: 80 });
});

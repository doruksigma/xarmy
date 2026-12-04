import assert from "node:assert/strict";
import test from "node:test";
import { AIRCRAFT_DECAY, GROUND_AIR_DAMAGE, units } from "../config";
import type { Kind } from "../config";
import { WORLD_AIRCRAFT_DECAY, WORLD_GROUND_AIR_DAMAGE, WORLD_ARTILLERY_TARGET_LIMIT, WORLD_UNIT_ROLES, migrateWorldAircraftHealth, recordWorldHit, setWorldEntrenchment,
  updateWorldReadiness, worldAttackDamage, worldTerrainMovementFactor, worldUnitStats } from "./combat";
import { createWorldGame, stepWorld, WORLD_STEP } from "./engine";
import { COLS, cellPoint, countryIndexById, initialOwners } from "./geography";
import type { WorldGame, WorldUnit } from "./types";

function fixture(): WorldGame {
  return { version: 1, id: "world-readiness-test", player: "germany", elapsed: 0, nextId: 1, seed: 1,
    month: 0, nextAi: 0, territory: new Uint16Array(), revision: 0,
    countries: Object.fromEntries(["germany", "france"].map(id => [id, { id, money: 0, shortage: 0,
      artillery: 0, aircraft: 0, losses: 0 }])), cities: [], units: [], wars: [{ a: "germany", b: "france", at: 0 }],
    justifications: [], events: [], nextEvent: 1, result: null };
}
function army(game: WorldGame, kind: Kind = "light", country = "germany"): WorldUnit {
  const unit: WorldUnit = { x: 230, y: 80, id: game.nextId++, country, kind, hp: units[kind].hp,
    cooldown: 0, stance: "manual", order: { mode: "hold" }, path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false };
  game.units.push(unit); return unit;
}
function near(actual: number, expected: number) { assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`); }

test("world artillery has a bounded five-target salvo and leaves full-strength formations alive", () => {
  const game = fixture(), gun = army(game, "artillery");
  const targets = Array.from({ length: WORLD_ARTILLERY_TARGET_LIMIT }, () => army(game, "light", "france"));
  assert.equal(worldUnitStats("artillery").damage, 18);
  assert.equal(worldUnitStats("artillery").cooldown, 12);
  assert.equal(worldUnitStats("artillery").range, 14);
  assert.equal(worldUnitStats("artillery").hp, 22);
  gun.experience = 100;
  for (const victim of targets) {
    const damage = worldAttackDamage(gun, victim, "plains");
    near(damage, 18 * 1.15); assert.ok(victim.hp - damage > 0);
  }
  assert.equal(targets.length, 5);
  assert.equal(units.artillery.damage, 110, "classic artillery is not changed");
  assert.equal(worldUnitStats("light"), units.light);
  assert.deepEqual(Object.keys(WORLD_UNIT_ROLES).sort(), ["aircraft", "artillery", "heavy", "light"]);
});

test("world aircraft lose seventy percent of health and seven eighths of sustained firepower without changing classic rules", () => {
  const stats = worldUnitStats("aircraft");
  assert.equal(stats.hp, 30); assert.equal(stats.damage, 6); assert.equal(stats.cooldown, 16); assert.equal(stats.range, 2.6);
  near(stats.damage / stats.cooldown, units.aircraft.damage / units.aircraft.cooldown / 8);
  near(stats.hp / WORLD_AIRCRAFT_DECAY, units.aircraft.hp / AIRCRAFT_DECAY);
  assert.equal(stats.build, 10, "the existing ten-second reinforcement schedule is preserved");
  assert.deepEqual([units.aircraft.hp, units.aircraft.damage, units.aircraft.cooldown], [100, 24, 8]);
  assert.equal(GROUND_AIR_DAMAGE, .35, "classic ground anti-air balance is untouched");
});

test("veteran aircraft cannot erase a full formation and ordinary ground fire counters fragile planes", () => {
  const game = fixture(), plane = army(game, "aircraft"), infantry = army(game, "light", "france"), armor = army(game, "heavy", "france");
  plane.hp = worldUnitStats("aircraft").hp; plane.experience = 100;
  const bomb = worldAttackDamage(plane, infantry, "plains");
  near(bomb, 6 * 1.15); assert.ok(bomb < infantry.hp / 6);
  assert.ok(Math.ceil(infantry.hp / bomb) >= 7, "even veteran planes need repeated supported attacks");
  near(worldAttackDamage(infantry, plane), units.light.damage * WORLD_GROUND_AIR_DAMAGE);
  near(worldAttackDamage(armor, plane), units.heavy.damage * WORLD_GROUND_AIR_DAMAGE);
  assert.equal(Math.ceil(plane.hp / worldAttackDamage(armor, plane)), 4,
    "ordinary armor can shoot down an unprotected full-strength aircraft in four hits");
  assert.ok(worldUnitStats("aircraft").range < worldUnitStats("heavy").range, "armor can return fire before a bombing run");
});

test("legacy aircraft health migrates once with exact casualty fractions and no ground changes", () => {
  const game = fixture(), full = army(game, "aircraft"), wounded = army(game, "aircraft"), ground = army(game, "heavy");
  wounded.hp = 10; ground.hp = 47;
  const before = structuredClone(ground);
  migrateWorldAircraftHealth(game);
  assert.equal(game.aircraftBalance, 1); assert.equal(full.hp, 30); assert.equal(wounded.hp, 3);
  assert.deepEqual(ground, before);
  full.hp -= 4; wounded.hp -= 1;
  const saved = structuredClone(game); migrateWorldAircraftHealth(saved); migrateWorldAircraftHealth(saved);
  assert.equal(saved.units[0].hp, 26); assert.equal(saved.units[1].hp, 2, "repeat loads neither rescale nor restore casualties");
  const current = fixture(); current.aircraftBalance = 1;
  const fresh = army(current, "aircraft"); fresh.hp = worldUnitStats("aircraft").hp;
  migrateWorldAircraftHealth(current); assert.equal(fresh.hp, 30);
});

test("armor pays a larger rough-terrain penalty and airborne attacks ignore ground terrain", () => {
  const game = fixture(), heavy = army(game, "heavy"), light = army(game), target = army(game, "light", "france");
  const air = army(game, "aircraft");
  near(worldAttackDamage(heavy, target, "forest") / worldAttackDamage(heavy, target, "plains"), .7);
  near(worldAttackDamage(light, target, "forest") / worldAttackDamage(light, target, "plains"), 1);
  assert.ok(worldTerrainMovementFactor(heavy, "mountain") < worldTerrainMovementFactor(light, "mountain"));
  near(worldAttackDamage(air, target, "mountain"), worldAttackDamage(air, target, "plains"));
  assert.equal(worldAttackDamage(air, army(game, "aircraft", "france")), 0);
  const hostileAir = army(game, "aircraft", "france");
  near(worldAttackDamage(light, hostileAir, "mountain"), worldAttackDamage(light, hostileAir, "plains"));
  assert.equal(worldAttackDamage(heavy, light), 0);
});

test("experience caps at fifteen percent and morale stays within bounds for old saves", () => {
  const game = fixture(), attacker = army(game), victim = army(game, "heavy", "france");
  const base = worldAttackDamage(attacker, victim, "plains");
  attacker.experience = 500;
  near(worldAttackDamage(attacker, victim, "plains"), base * 1.15);
  attacker.morale = -100;
  near(worldAttackDamage(attacker, victim, "plains"), base * 1.15 * .7);
  attacker.experience = NaN; attacker.morale = NaN;
  near(worldAttackDamage(attacker, victim, "plains"), base);
});

test("simultaneous overkill awards only actual damage experience and never changes HP", () => {
  const game = fixture(), first = army(game), second = army(game), victim = army(game, "light", "france");
  game.elapsed = 3; victim.hp = 12;
  recordWorldHit(game, first, victim, 9); recordWorldHit(game, second, victim, 9000);
  near(first.experience! + second.experience!, 12 / units.light.hp * 4);
  near(victim.experience!, 12 / units.light.hp);
  near(victim.morale!, 100 - 12 / units.light.hp * 30);
  assert.equal(victim.hp, 12); assert.equal(first.hp, units.light.hp);
  assert.equal(first.lastCombat, 3); assert.equal(victim.lastCombat, 3);
  recordWorldHit(game, first, victim, Infinity); recordWorldHit(game, first, victim, -10);
  near(first.experience! + second.experience!, 1);
  game.elapsed = 4; first.experience = 99.9; recordWorldHit(game, first, victim, 12);
  assert.equal(first.experience, 100);
});

test("rest restores morale without healing casualties; broken supply lowers morale over time", () => {
  const game = fixture(), unit = army(game); unit.hp = 17; unit.morale = 40;
  game.elapsed = 10; updateWorldReadiness(game, 10, () => true);
  near(unit.morale, 48); assert.equal(unit.hp, 17);
  game.elapsed = 20; updateWorldReadiness(game, 10, () => false);
  near(unit.morale, 28); assert.equal(unit.hp, 17);
  game.elapsed = 120; updateWorldReadiness(game, 100, () => false);
  assert.equal(unit.morale, 0); assert.equal(unit.hp, 17);
});

test("combat fatigue and recovery produce the same result across simulation step sizes", () => {
  const first = fixture(), whole = army(first); whole.morale = 50; whole.lastCombat = 2;
  const second = structuredClone(first), split = second.units[0];
  first.elapsed = 20; updateWorldReadiness(first, 20, () => true);
  for (let step = 1; step <= 400; step++) { second.elapsed = step / 20; updateWorldReadiness(second, .05, () => true); }
  near(whole.morale!, split.morale!); near(whole.morale!, 50 - 8 * .35 + 12 * .8);
});

test("morale clamping respects chronological combat and rest at both the zero and full bounds", () => {
  for (const initial of [0, .01, 99.99, 100]) for (const connected of [false, true]) {
    const whole = fixture(), unit = army(whole); unit.morale = initial; unit.lastCombat = .1;
    const split = structuredClone(whole);
    whole.elapsed = .25; updateWorldReadiness(whole, .25, () => connected);
    for (let step = 1; step <= 5; step++) { split.elapsed = step * .05; updateWorldReadiness(split, .05, () => connected); }
    near(unit.morale!, split.units[0].morale!);
    assert.equal(unit.hp, units.light.hp);
  }
  const game = fixture(), unit = army(game); unit.lastCombat = NaN;
  game.elapsed = .05; updateWorldReadiness(game, .05, () => true);
  assert.equal(unit.morale, 100, "invalid optional combat metadata cannot poison morale with NaN");
});

test("an owned ground entrench order stops movement, builds over twenty seconds and mitigates at most a quarter", () => {
  const game = fixture(), unit = army(game), enemy = army(game, "heavy", "france");
  unit.order = { mode: "move", point: { x: 235, y: 80 } }; unit.path = [{ x: 235, y: 80 }];
  assert.equal(setWorldEntrenchment(game, [unit.id], "germany", true), true);
  assert.deepEqual(unit.order, { mode: "hold" }); assert.equal(unit.groupPaused, true); assert.equal(unit.path.length, 0);
  const unprotected = worldAttackDamage(enemy, unit, "plains");
  game.elapsed = 10; updateWorldReadiness(game, 10, () => true); near(unit.entrenchment!, .5);
  game.elapsed = 20; updateWorldReadiness(game, 10, () => true); assert.equal(unit.entrenchment, 1);
  near(worldAttackDamage(enemy, unit, "plains"), unprotected * .75);
  game.elapsed = 40; updateWorldReadiness(game, 20, () => true); assert.equal(unit.entrenchment, 1);
  assert.equal(setWorldEntrenchment(game, [unit.id], "germany", false), true); assert.equal(unit.entrenchment, 0);
});

test("entrenchment validates selections atomically and moving or airborne formations cannot dig in", () => {
  const game = fixture(), unit = army(game), foreign = army(game, "heavy", "france"), air = army(game, "aircraft");
  assert.equal(setWorldEntrenchment(game, [unit.id, foreign.id], "germany", true), false);
  assert.equal(setWorldEntrenchment(game, [unit.id, air.id], "germany", true), false);
  assert.equal(setWorldEntrenchment(game, [foreign.id], "france", true), false);
  assert.equal(unit.entrenching, undefined);
  unit.entrenching = true; unit.path = [{ x: 231, y: 80 }]; air.entrenchment = 1; air.entrenching = true;
  game.elapsed = 20; updateWorldReadiness(game, 20, () => true);
  assert.equal(unit.entrenchment, undefined); assert.equal(air.entrenchment, 0); assert.equal(air.entrenching, false);
  game.humanCountries = ["germany", "france"];
  assert.equal(setWorldEntrenchment(game, [foreign.id], "france", true), true);
});

function combatBorder() {
  const a = countryIndexById.get("germany")!, b = countryIndexById.get("poland")!;
  for (let cell = COLS; cell < initialOwners.length - COLS; cell++) {
    if (initialOwners[cell] !== a) continue;
    for (const next of [cell - COLS, cell + COLS, cell % COLS ? cell - 1 : -1, cell % COLS + 1 < COLS ? cell + 1 : -1])
      if (next >= 0 && initialOwners[next] === b) return [cellPoint(cell), cellPoint(next)];
  }
  throw new Error("German/Polish combat fixture needs a real border");
}

test("real simultaneous fire has identical damage and readiness when army array order is reversed", () => {
  const game = createWorldGame("germany", "simultaneous-readiness-order");
  game.units = []; game.nextAi = Number.MAX_SAFE_INTEGER; game.wars = [{ a: "germany", b: "poland", at: 0 }];
  const [left, right] = combatBorder(), attacker = army(game), defender = army(game, "light", "poland");
  Object.assign(attacker, left); Object.assign(defender, right);
  const reverse = structuredClone(game); reverse.units.reverse();
  stepWorld(game, WORLD_STEP); stepWorld(reverse, WORLD_STEP);
  const readiness = (state: WorldGame) => state.units.map(unit => ({ id: unit.id, hp: unit.hp,
    morale: unit.morale, experience: unit.experience, cooldown: unit.cooldown })).sort((a, b) => a.id - b.id);
  assert.deepEqual(readiness(game), readiness(reverse));
  assert.ok(attacker.hp < units.light.hp && defender.hp < units.light.hp, "both sides fired in the same step");
});

test("the actual world engine hits at most five formations with one artillery salvo and kills none at full strength", () => {
  const game = createWorldGame("germany", "bounded-artillery-integration");
  game.units = []; game.nextAi = Number.MAX_SAFE_INTEGER; game.wars = [{ a: "germany", b: "poland", at: 0 }];
  const [left, right] = combatBorder(), gun = army(game, "artillery"); Object.assign(gun, left);
  const targets = Array.from({ length: 7 }, () => { const unit = army(game, "light", "poland"); Object.assign(unit, right); unit.cooldown = 100; return unit; });
  stepWorld(game, WORLD_STEP);
  assert.equal(targets.filter(unit => unit.hp < units.light.hp).length, 5);
  assert.ok(targets.every(unit => unit.hp > 0)); assert.equal(game.units.length, 8);
  assert.equal(gun.cooldown, 12);
});

import assert from "node:assert/strict";
import test from "node:test";
import { createWorldGame, stepWorld, WORLD_STEP } from "./engine";
import { units } from "../config";
import { createWorldSupplyReader, worldSupplied } from "./logistics";
import { createWorldVisibilityReader, invalidateWorldVisibility, visibleWorldUnits, worldPointVisible, worldUnitVisible } from "./visibility";
import type { WorldUnit } from "./types";

const baseline = createWorldGame("germany", "phase-readers", ["germany", "france"], { difficulty: "hard", fog: true });

test("phase supply reads preserve every live unit and candidate position without soldier-ID caching", () => {
  const game = structuredClone(baseline), read = createWorldSupplyReader(game);
  for (const unit of game.units) {
    assert.equal(read(unit), worldSupplied(game, unit), `army ${unit.id}`);
    const retreat = { ...unit, x: unit.x + 4, y: unit.y + 2 };
    assert.equal(read(retreat), worldSupplied(game, retreat), `candidate ${unit.id}`);
    assert.equal(read({ ...unit, kind: "aircraft" }), worldSupplied(game, { ...unit, kind: "aircraft" }));
  }
  const own = game.units.find(unit => unit.country === "germany")!;
  assert.equal(read({ ...own, hp: 0 }), false);
  for (const city of game.cities) if (city.owner === "germany") city.owner = "france";
  game.treaties = [{ kind: "access", a: "france", b: "germany", at: 0 }];
  const changed = createWorldSupplyReader(game);
  for (const unit of game.units) assert.equal(changed(unit), worldSupplied(game, unit));
});

test("batched visibility equals live sight for both humans and preserves visible-array identity", () => {
  const game = structuredClone(baseline);
  for (const fog of [true, false]) {
    game.options!.fog = fog; invalidateWorldVisibility(game);
    const read = createWorldVisibilityReader(game);
    for (const country of ["germany", "france", "ussr", "china"]) {
      const first = visibleWorldUnits(game, country);
      for (const unit of game.units) {
        assert.equal(read(country, unit), worldUnitVisible(game, country, unit));
        assert.equal(read(country, unit), unit.hp > 0 && first.includes(unit));
      }
      assert.equal(visibleWorldUnits(game, country), first);
    }
  }
});

test("target reads cannot retain old position, ownership or dead-unit visibility", () => {
  const game = structuredClone(baseline), viewer = game.units.find(unit => unit.country === "germany")!;
  const enemy: WorldUnit = { ...structuredClone(viewer), id: game.nextId++, country: "france", x: viewer.x + 1 };
  game.units.push(enemy); invalidateWorldVisibility(game);
  assert.equal(worldUnitVisible(game, "germany", enemy), true);
  enemy.x = 10; enemy.y = 10;
  assert.equal(worldUnitVisible(game, "germany", enemy), worldPointVisible(game, "germany", enemy));
  assert.equal(worldUnitVisible(game, "germany", enemy), false);
  enemy.country = "germany";
  assert.equal(worldUnitVisible(game, "germany", enemy), true);
  enemy.hp = 0;
  assert.equal(worldUnitVisible(game, "germany", enemy), false);
  const read = createWorldVisibilityReader(game);
  assert.equal(read("germany", enemy), false);
});

test("movement and diplomacy invalidate a prior sight phase before the next batch", () => {
  const game = structuredClone(baseline), own = game.units.find(unit => unit.country === "germany")!;
  const enemy: WorldUnit = { ...structuredClone(own), id: game.nextId++, country: "france", x: 10, y: 10 };
  game.units.push(enemy); invalidateWorldVisibility(game);
  assert.equal(createWorldVisibilityReader(game)("germany", enemy), false);
  game.treaties = [{ kind: "alliance", a: "germany", b: "france", at: 0 }];
  invalidateWorldVisibility(game);
  assert.equal(createWorldVisibilityReader(game)("germany", enemy), true);
  game.treaties = []; own.x = 10; own.y = 10; invalidateWorldVisibility(game);
  assert.equal(createWorldVisibilityReader(game)("germany", enemy), true);
  own.x = 30; invalidateWorldVisibility(game);
  assert.equal(createWorldVisibilityReader(game)("germany", enemy), false);
});

test("country-specific hostile combat grids preserve simultaneous targeting regardless of war insertion order", () => {
  const game = structuredClone(baseline), template = game.units.find(unit => unit.country === "germany")!;
  const berlin = game.cities.find(city => city.id === "germany-0")!;
  game.units = []; game.nextAi = 1e6;
  for (const country of ["germany", "france", "poland"]) for (let index = 0; index < 24; index++) {
    const kind = (["light", "heavy", "artillery", "aircraft"] as const)[index % 4];
    game.units.push({ ...structuredClone(template), id: game.nextId++, country, kind, hp: units[kind].hp, cooldown: 0,
      x: berlin.x + (index % 3) * .1, y: berlin.y + (index % 4) * .1, stance: "manual", nextOrder: 1e6 });
  }
  game.wars = [{ a: "germany", b: "france", at: 0 }, { a: "germany", b: "poland", at: 0 }];
  const reversed = structuredClone(game); reversed.wars.reverse();
  const first: Parameters<typeof stepWorld>[2] = [], second: Parameters<typeof stepWorld>[2] = [];
  stepWorld(game, WORLD_STEP, first); stepWorld(reversed, WORLD_STEP, second);
  assert.ok(first.length > 0);
  assert.deepEqual(first, second);
  reversed.wars.reverse(); assert.deepEqual(reversed, game);
});

test("quiet ticks preserve the roster while a real casualty still replaces it and records exactly one loss", () => {
  const game = structuredClone(baseline), roster = game.units;
  stepWorld(game, WORLD_STEP); assert.equal(game.units, roster);
  const victim = game.units[0], before = game.countries[victim.country].losses;
  victim.hp = 0; stepWorld(game, WORLD_STEP);
  assert.notEqual(game.units, roster);
  assert.ok(!game.units.includes(victim));
  assert.equal(game.countries[victim.country].losses, before + 1);
});

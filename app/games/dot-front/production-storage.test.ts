import assert from "node:assert/strict";
import test from "node:test";
import { CITY_PRODUCTION, STEP } from "./config";
import { createMatch, step } from "./engine";
import { packMatch, unpackMatch } from "./online-protocol";
import { migrateMatch, validMatch } from "./storage";

test("saved and online recruitment cursors preserve the next deployment order and clocks", () => {
  const original = createMatch("normal", "persist-recruitment-order", true, "plains");
  original.productionCursor = [17, 51];
  for (const city of original.cities) city.build!.elapsed = CITY_PRODUCTION;
  original.support = [{ artillery: 60, aircraft: 10 }, { artillery: 60, aircraft: 10 }];
  const saved = migrateMatch(JSON.parse(JSON.stringify(original)));
  const online = unpackMatch(packMatch(original));
  assert.ok(saved && online);
  assert.deepEqual(saved.productionCursor, [17, 51]);
  assert.deepEqual(online.productionCursor, [17, 51]);
  step(original, STEP, [], () => {});
  step(saved, STEP, [], () => {});
  step(online, STEP, [], () => {});
  assert.deepEqual(saved, original);
  assert.deepEqual(online, original);
});

test("existing v8 saves without recruitment cursors still load and start a fair queue", () => {
  const old = createMatch("normal", "old-recruitment-order", true, "plains");
  delete old.productionCursor;
  for (const city of old.cities) city.build!.elapsed = CITY_PRODUCTION;
  assert.ok(validMatch(old));
  const restored = unpackMatch(packMatch(old));
  assert.ok(restored);
  const first = restored.nextId;
  step(restored, STEP, [], () => {});
  assert.equal(restored.units.filter(unit => unit.id >= first).length, 50);
  assert.ok(restored.productionCursor);
  assert.ok(validMatch(restored));
});

test("corrupt or out-of-range recruitment cursors cannot enter saves or online games", () => {
  const original = createMatch("normal", "invalid-recruitment-order", true, "plains");
  const invalid: unknown[] = [null, {}, [], [0], [0, 0, 0], [-1, 0], [0, 52], [0.5, 0], [Infinity, 0], [NaN, 0], ["0", 1], new Array(2)];
  for (const productionCursor of invalid) {
    assert.equal(validMatch({ ...original, productionCursor }), false, String(productionCursor));
    assert.equal(unpackMatch({ ...packMatch(original), productionCursor }), null, String(productionCursor));
  }
});

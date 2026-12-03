import assert from "node:assert/strict";
import test from "node:test";
import type { Point } from "../config";
import { createTacticalNearby, withinTacticalRange } from "./tactical-nearby";
import type { WorldUnit } from "./types";

function soldier(id: number, x: number, y: number): WorldUnit {
  return { id, country: "germany", kind: "light", hp: 100, x, y, cooldown: 0, stance: "defend",
    order: { mode: "hold" }, path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false };
}
const original = (army: readonly WorldUnit[], point: Point, range: number) =>
  army.filter(unit => Math.hypot(unit.x - point.x, unit.y - point.y) <= range);

test("tactical radius checks preserve inclusive floating-point boundaries", () => {
  const origin = { x: 128, y: 128 };
  for (const radius of [0, Number.EPSILON, 1e-9, .5, 2, 6, 8, 10, 12, 600, Infinity, -1, NaN]) {
    for (const angle of [0, Math.PI / 4, Math.PI / 2, 2.4]) for (const delta of [-1e-9, -1e-12, 0, 1e-12, 1e-9]) {
      const point = { x: origin.x + Math.cos(angle) * (radius + delta), y: origin.y + Math.sin(angle) * (radius + delta) };
      assert.equal(withinTacticalRange(point, origin, radius), Math.hypot(point.x - origin.x, point.y - origin.y) <= radius,
        `radius ${radius}, angle ${angle}, delta ${delta}`);
    }
  }
});

test("indexed tactical queries keep original object order across sparse, dense and bucket-boundary armies", () => {
  let seed = 19360101;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const query = createTacticalNearby();
  for (const count of [0, 1, 48, 49, 600, 5000]) for (const dense of [false, true]) {
    const army = Array.from({ length: count }, (_, index) => soldier(index + 1,
      dense ? 80 + random() * 6 : Math.floor(random() * 1080) / 2,
      dense ? 80 + random() * 6 : Math.floor(random() * 660) / 2));
    if (count > 48) {
      army[7] = soldier(8, 80, 80); army[31] = soldier(32, 88, 80);
      army[43] = army[7]; // Duplicate references must remain duplicate entries.
    }
    const before = army.slice();
    for (let sample = 0; sample < 30; sample++) {
      const point = sample % 3 ? { x: random() * 540, y: random() * 330 } : { x: 80, y: 80 };
      const range = [0, .5, 2, 6, 8, 10, 12, 1000][sample % 8];
      const expected = original(army, point, range), actual = query(army, point, range);
      assert.equal(actual.length, expected.length, `size ${count}, dense ${dense}, sample ${sample}`);
      assert.ok(actual.every((unit, index) => unit === expected[index]), "exact object order preserves strength summation and tie breaks");
    }
    assert.deepEqual(army, before, "a tactical query cannot reorder its source army");
  }
});

test("a fresh planning pass sees movement, replacement arrays and reordered membership", () => {
  const army = Array.from({ length: 600 }, (_, index) => soldier(index + 1, 30 + index * .5, 40));
  const at = { x: 30, y: 40 }, first = createTacticalNearby();
  assert.deepEqual(first(army, at, 1), original(army, at, 1));
  army[599].x = 30; army[0].x = 100;
  const next = createTacticalNearby();
  assert.deepEqual(next(army, at, 1), original(army, at, 1));
  const reverse = [...army].reverse();
  assert.deepEqual(next(reverse, at, 1), original(reverse, at, 1));
});

test("inclusive radius endpoints are not lost at an eight-unit bin edge", () => {
  const query = createTacticalNearby();
  for (const range of [.1, .2, .3, .5, 2, 8]) {
    const point = { x: 64 + range, y: 64 };
    const army = Array.from({ length: 600 }, (_, index) => soldier(index + 1, 200 + index % 50, 200 + Math.floor(index / 50)));
    for (const [index, delta] of [-1e-12, -Number.EPSILON * 64, 0, Number.EPSILON * 64, 1e-12].entries()) {
      army[index] = soldier(index + 1, 64 + delta, 64);
    }
    assert.deepEqual(query(army, point, range), original(army, point, range));
  }
});

test("repeated sparse local queries do not reread an entire distant army", () => {
  let reads = 0;
  const army = Array.from({ length: 5000 }, (_, index) => {
    const x = index % 100 * 5, y = Math.floor(index / 100) * 5;
    const unit = soldier(index + 1, x, y);
    Object.defineProperties(unit, {
      x: { get: () => { reads++; return x; } }, y: { get: () => { reads++; return y; } },
    });
    return unit;
  });
  const query = createTacticalNearby(), point = { x: 200, y: 150 };
  const expected = original(army, point, 6);
  query(army, point, 6); reads = 0;
  const found = query(army, point, 6);
  assert.deepEqual(found, expected);
  assert.ok(reads < 200, `a repeated local query should read only nearby bins, saw ${reads} coordinate reads`);
});

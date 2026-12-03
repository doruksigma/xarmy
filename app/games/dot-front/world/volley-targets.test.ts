import assert from "node:assert/strict";
import test from "node:test";
import type { Point } from "../config";
import type { WorldUnit } from "./types";
import { worldVolleyTargets } from "./volley-targets";

const enemy = (id: number, x: number, y: number): WorldUnit => ({ id, x, y, country: "france", kind: "light", hp: 42,
  cooldown: 0, stance: "manual", order: { mode: "hold" }, path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
function previous(attacker: Point, input: WorldUnit[], radius?: number, limit = 1) {
  const enemies = [...input].sort((a, b) => distance(attacker, a) - distance(attacker, b) || a.id - b.id);
  if (!enemies.length) return [];
  let target = enemies[0];
  if (radius === undefined) return [target];
  let best = -1;
  for (const candidate of enemies) {
    const score = enemies.filter(other => distance(candidate, other) <= radius).length;
    if (score > best) { target = candidate; best = score; }
  }
  return enemies.filter(other => distance(target, other) <= radius)
    .sort((a, b) => distance(target, a) - distance(target, b) || a.id - b.id).slice(0, limit);
}

test("spatial volleys preserve every former target and victim tie across dense, scattered and boundary positions", () => {
  let seed = 1936;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (const radius of [undefined, 1.8, 3]) for (const count of [0, 1, 2, 31, 32, 33, 90, 260]) {
    for (let scenario = 0; scenario < 5; scenario++) {
      const span = scenario === 0 ? .2 : scenario === 1 ? 3 : 28;
      const army = Array.from({ length: count }, (_, index) => enemy(count - index, 310 + random() * span, 80 + random() * span));
      if (radius) for (let index = 0; index < army.length; index += 5) {
        army[index].x = 310 + index % 4 * radius;
        army[index].y = 80 + (index % 3 - 1) * 1e-11;
      }
      const attacker = { x: 311.5, y: 81.5 }, limit = radius === 3 ? 5 : radius ? 2 : 1;
      const before = structuredClone(army);
      assert.deepEqual(worldVolleyTargets(attacker, army, radius, limit).map(unit => unit.id), previous(attacker, army, radius, limit).map(unit => unit.id));
      assert.deepEqual(army, before, "selection must not reorder or mutate combat state");
    }
  }
});

test("coincident armies and equal-distance targets retain deterministic IDs without quadratic distance calls", () => {
  const army = Array.from({ length: 600 }, (_, index) => enemy(600 - index, 310 + index % 2 * .1, 80));
  const expected = previous({ x: 309, y: 80 }, army, 3, 5).map(unit => unit.id);
  const hypot = Math.hypot; let calls = 0;
  Math.hypot = (...values) => { calls++; return hypot(...values); };
  let actual: number[];
  try { actual = worldVolleyTargets({ x: 309, y: 80 }, army, 3, 5).map(unit => unit.id); } finally { Math.hypot = hypot; }
  assert.deepEqual(actual!, expected);
  assert.ok(calls <= army.length * 3, `dense support targeting should remain linear in costly distance evaluations (${calls})`);
});

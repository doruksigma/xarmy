import assert from "node:assert/strict";
import test from "node:test";
import type { Kind, Point } from "../config";
import { units } from "../config";
import { nearestWorldAIUnit } from "./ai";
import type { WorldUnit } from "./types";

function soldier(id: number, x: number, y: number, kind: Kind = "light"): WorldUnit {
  return { id, country: "poland", x, y, kind, hp: units[kind].hp, cooldown: 0,
    stance: "defend", order: { mode: "hold" }, path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false };
}
// This is the existing tactical ordering contract, including equal-distance
// geography/kind/ID ties. The implementation must preserve its selected object.
function previousSelection(army: readonly WorldUnit[], origin: Point) {
  return [...army].sort((a, b) => Math.hypot(origin.x - a.x, origin.y - a.y) - Math.hypot(origin.x - b.x, origin.y - b.y) ||
    a.y - b.y || a.x - b.x || a.kind.localeCompare(b.kind) || a.id - b.id)[0];
}

test("AI nearest contact preserves geographic, kind and immutable-ID ties", () => {
  const origin = { x: 40, y: 50 };
  const cases = [
    [], [soldier(7, 40, 50)],
    [soldier(5, 41, 50), soldier(4, 39, 50), soldier(3, 40, 51), soldier(8, 40, 49)],
    [soldier(9, 40, 51, "light"), soldier(8, 40, 51, "artillery"), soldier(7, 40, 51, "heavy")],
    [soldier(11, 40, 51), soldier(2, 40, 51), soldier(31, 40, 51)],
    [soldier(1, 40 + Number.EPSILON * 32, 50), soldier(2, 40, 50)],
  ];
  for (const army of cases) for (const input of [army, [...army].reverse()]) {
    const before = input.map(unit => unit.id);
    assert.equal(nearestWorldAIUnit(input, origin), previousSelection(input, origin));
    assert.deepEqual(input.map(unit => unit.id), before, "selection cannot reorder a shared visible-enemy array");
  }
});

test("nearest contact matches the previous sort over deterministic 600-unit formations", () => {
  let seed = 19360101;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const kinds: Kind[] = ["light", "heavy", "artillery", "aircraft"];
  for (let scenario = 0; scenario < 80; scenario++) {
    const origin = { x: random() * 560, y: random() * 280 };
    const army = Array.from({ length: 600 }, (_, i) => soldier(i + 1,
      Math.floor(random() * 1120) / 2, Math.floor(random() * 560) / 2, kinds[Math.floor(random() * kinds.length)]));
    if (scenario % 4 === 0) {
      army[37].x = army[421].x = origin.x;
      army[37].y = army[421].y = origin.y;
    }
    assert.equal(nearestWorldAIUnit(army, origin), previousSelection(army, origin), `scenario ${scenario}`);
  }
});

test("nearest selection reads each distinct candidate position once instead of sorting distances", () => {
  let xReads = 0, yReads = 0;
  const army = Array.from({ length: 600 }, (_, index) => {
    const unit = soldier(index + 1, index + 1, 1);
    Object.defineProperties(unit, {
      x: { get: () => { xReads++; return index + 1; } },
      y: { get: () => { yReads++; return 1; } },
    });
    return unit;
  });
  assert.equal(nearestWorldAIUnit(army, { x: 0, y: 0 })?.id, 1);
  assert.equal(xReads, army.length);
  assert.equal(yReads, army.length);
});

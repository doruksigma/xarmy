import assert from "node:assert/strict";
import test from "node:test";
import { WorldPresentationIndex } from "./presentation";
import { WORLD_WIDTH, WORLD_HEIGHT } from "./geography";
import { viewOf } from "./render";
import type { WorldUnit } from "./types";

const unit = (id: number, x: number, y: number): WorldUnit => ({ id, country: "germany", kind: "light", x, y,
  hp: 48, cooldown: 0, stance: "manual", order: { mode: "hold" }, path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false });

test("120 intermediate close-view frames do not revisit thousands of offscreen coordinates", () => {
  const index = new WorldPresentationIndex(), own = unit(1, 100, 80);
  let distantReads = 0;
  const army = [own, ...Array.from({ length: 15000 }, (_, i) => {
    const soldier = unit(i + 2, WORLD_WIDTH - 30, WORLD_HEIGHT - 20);
    Object.defineProperty(soldier, "x", { get() { distantReads++; return WORLD_WIDTH - 30; } });
    return soldier;
  })];
  const view = viewOf(834, 600, { x: 100, y: 80, zoom: 12 });
  const shown = index.query(army, view);
  assert.deepEqual(shown.map(unit => unit.id), [1]);
  const reads = distantReads;
  for (let frame = 0; frame < 120; frame++) assert.equal(index.query(army, { ...view }), shown);
  assert.equal(distantReads, reads, "no high-refresh world scans");
  assert.equal(index.query(army, viewOf(834, 600, { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2, zoom: 1 })), army,
    "zooming out includes every visible unit without applying an army limit");
});

test("pan, replacement visibility, hidden units and explicit invalidation update the local presentation", () => {
  const index = new WorldPresentationIndex(), left = unit(1, 80, 80), right = unit(2, WORLD_WIDTH - 80, 80);
  const first = viewOf(800, 600, { x: left.x, y: left.y, zoom: 20 });
  const second = viewOf(800, 600, { x: right.x, y: right.y, zoom: 20 });
  const visible = [left, right];
  assert.deepEqual(index.query(visible, first).map(unit => unit.id), [1]);
  assert.deepEqual(index.query(visible, second).map(unit => unit.id), [2]);
  assert.deepEqual(index.query([left], second), [], "a newly hidden enemy cannot survive in presentation cache");
  left.x = right.x; index.clear();
  assert.deepEqual(index.query([left], second).map(unit => unit.id), [1]);
  assert.deepEqual(index.query([], second), []);
});

test("viewport edges include interpolation margins without duplicate world-edge entries", () => {
  const index = new WorldPresentationIndex(), view = viewOf(960, 600, { x: 100, y: 80, zoom: 20 });
  const edge = (view.width - view.x) / view.scale;
  const soldiers = [unit(1, edge + 5, 80), unit(2, edge + 50, 80)];
  assert.deepEqual(index.query(soldiers, view).map(unit => unit.id), [1]);
  const wide = viewOf(1600, 40, { x: WORLD_WIDTH / 2, y: 80, zoom: 5 });
  const edges = [unit(3, .001, 80), unit(4, WORLD_WIDTH - .001, 80)];
  const shown = index.query(edges, wide);
  assert.equal(new Set(shown.map(unit => unit.id)).size, shown.length);
});

test("spatial presentation preserves canonical stacking order across bins and shuffled IDs", () => {
  const index = new WorldPresentationIndex(), view = viewOf(834, 600, { x: 100, y: 80, zoom: 12 });
  const army = [unit(8, 110, 80), unit(2, 80, 80), unit(4, 100, 80)];
  assert.deepEqual(index.query(army, view).map(unit => unit.id), [8, 2, 4]);
});

import assert from "node:assert/strict";
import test from "node:test";
import { units } from "./config";
import { createMatch } from "./engine";
import { frontStrength } from "./front-strength";
import { armyTotalLabels } from "./army-total-labels";
import { toWorld, viewOf } from "./render";
import { mapIds } from "./terrain";
import { territoryOwner } from "./territory";
import { territoryCell } from "./territory";

test("map totals include rear formations and partial combat strength without replacing sector counts", () => {
  const match = createMatch("normal", "map-totals", false, "plains");
  match.units = [
    { ...match.units[0], x: 68, y: 35 },
    { ...match.units[1], x: 70, y: 37, hp: units.light.hp / 2 },
    { ...match.units[2], x: 10, y: 36 },
    { ...match.units.find(unit => unit.team === 2)!, x: 76, y: 36 },
  ];
  const view = viewOf(960, 600, { x: 72, y: 45, zoom: 1 }), before = structuredClone(match);
  const labels = armyTotalLabels(match, view);
  assert.deepEqual(labels.map(label => [label.team, label.soldiers, label.text]), [[1, 25_000, "25.000"], [2, 10_000, "10.000"]]);
  assert.deepEqual(frontStrength(match).map(group => [group.blue, group.red]), [[15_000, 10_000]]);
  assert.deepEqual(match, before, "layout never changes game state or selection");
  match.units[0].hp /= 2;
  assert.deepEqual(armyTotalLabels(match, view).map(label => label.text), ["20.000", "10.000"], "cached positions still show current casualties");
});

test("all six classic maps show both full totals on visible owned terrain in desktop, tablet and portrait views", () => {
  for (const map of mapIds) for (const [width, height] of [[960, 600], [834, 700], [390, 500]]) {
    const match = createMatch("normal", `totals-${map}-${width}`, false, map);
    const view = viewOf(width, height, { x: 72, y: 45, zoom: 1 }), labels = armyTotalLabels(match, view);
    assert.equal(labels.length, 2, `${map}, ${width}×${height}`);
    for (const label of labels) {
      assert.equal(label.text, "250.000"); assert.ok(label.fontSize >= 20 && label.fontSize <= 40);
      assert.equal(territoryOwner(match, toWorld(view, label)), label.team);
      assert.ok(label.bounds.left >= 8 && label.bounds.right <= width - 8 && label.bounds.top >= 8 && label.bounds.bottom <= height - 8);
    }
  }
});

test("camera pan and zoom relocate totals into the current owned viewport without labeling enemy land", () => {
  const match = createMatch("normal", "totals-camera", false, "plains");
  for (const [x, team] of [[20, 1], [125, 2]] as const) {
    const view = viewOf(390, 500, { x, y: 45, zoom: 8 }), labels = armyTotalLabels(match, view);
    assert.deepEqual(labels.map(label => label.team), [team]);
    assert.equal(territoryOwner(match, toWorld(view, labels[0])), team);
  }
  const view = viewOf(960, 600, { x: 72, y: 45, zoom: 1 });
  assert.equal(armyTotalLabels(match, view).length, 2, "zooming back out restores both totals");
  match.territory.owners = match.territory.owners.map(owner => owner === 1 ? 2 : owner);
  match.territory.revision++;
  assert.deepEqual(armyTotalLabels(match, view).map(label => label.team), [2], "ownership changes invalidate prior territory anchors");
});

test("whole-army figures leave room for local front cards and visible formation clusters", () => {
  const match = createMatch("normal", "totals-collision", false, "plains");
  const view = viewOf(960, 600, { x: 72, y: 45, zoom: 1 });
  const previous = armyTotalLabels(match, view);
  const reserved = previous.map(label => label.bounds);
  const labels = armyTotalLabels(match, view, reserved);
  assert.equal(labels.length, 2);
  for (const label of labels) for (const box of reserved) {
    assert.ok(label.bounds.right + 8 <= box.left || label.bounds.left - 8 >= box.right ||
      label.bounds.bottom + 8 <= box.top || label.bounds.top - 8 >= box.bottom);
  }
  const template = match.units[0], first = labels.find(label => label.team === 1)!;
  const point = toWorld(view, first);
  match.units.push({ ...template, id: 1000, x: point.x, y: point.y });
  const moved = armyTotalLabels(match, view, reserved).find(label => label.team === 1)!;
  assert.ok(moved && Math.hypot(moved.x - first.x, moved.y - first.y) > 20, "an arriving formation displaces the territory label");
});

test("distant movement retains clear totals, but occupation beneath a cached label relocates it", () => {
  const match = createMatch("normal", "totals-live-cache", false, "plains");
  const view = viewOf(960, 600, { x: 72, y: 45, zoom: 1 });
  const before = armyTotalLabels(match, view);
  for (const unit of match.units) unit.y += .2;
  match.territory.revision++;
  const after = armyTotalLabels(match, view);
  assert.deepEqual(after.map(({ x, y }) => ({ x, y })), before.map(({ x, y }) => ({ x, y })),
    "a changing distant front keeps an already clear layout stable");
  const blue = after.find(label => label.team === 1)!;
  match.territory.owners[territoryCell(toWorld(view, blue))] = 2;
  match.territory.revision++;
  const moved = armyTotalLabels(match, view).find(label => label.team === 1)!;
  assert.ok(moved && (moved.x !== blue.x || moved.y !== blue.y));
  assert.equal(territoryOwner(match, toWorld(view, moved)), 1);
});

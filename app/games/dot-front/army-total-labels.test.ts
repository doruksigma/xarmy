import assert from "node:assert/strict";
import test from "node:test";
import { units } from "./config";
import { createMatch } from "./engine";
import { frontStrength } from "./front-strength";
import { armyTotalLabels } from "./army-total-labels";
import { toWorld, viewOf } from "./render";
import { mapIds } from "./terrain";
import { TERRITORY_COLS, TERRITORY_SPACING, territoryOwner, territoryCell } from "./territory";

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

test("dense armies and a short phone viewport cannot erase either whole-army total", () => {
  const match = createMatch("normal", "totals-dense-phone", false, "plains"), template = match.units[0];
  match.units = Array.from({ length: 200 }, (_, index) => {
    const x = 3.5 + (index % 20) * 7, y = 4.5 + Math.floor(index / 20) * 8;
    return { ...template, id: index + 1, team: (x < 72 ? 1 : 2) as 1 | 2, x, y };
  });
  for (const [width, height] of [[360, 160], [390, 240], [834, 500]]) {
    const view = viewOf(width, height, { x: 72, y: 45, zoom: 1 }), labels = armyTotalLabels(match, view);
    assert.deepEqual(labels.map(label => label.text), ["1.000.000", "1.000.000"], `${width}×${height}`);
    for (const label of labels) {
      assert.ok(label.fontSize >= 20);
      assert.equal(territoryOwner(match, toWorld(view, label.anchor)), label.team);
      assert.ok(label.bounds.left >= 8 && label.bounds.right <= width - 8 && label.bounds.top >= 8 && label.bounds.bottom <= height - 8);
    }
    const [a, b] = labels;
    assert.ok(a.bounds.right + 8 <= b.bounds.left || a.bounds.left - 8 >= b.bounds.right ||
      a.bounds.bottom + 8 <= b.bounds.top || a.bounds.top - 8 >= b.bounds.bottom);
  }
});

test("a tiny visible border strip receives a readable land-anchored callout rather than disappearing", () => {
  const match = createMatch("normal", "totals-border-strip", false, "plains");
  const view = viewOf(960, 600, { x: 54.125, y: 45, zoom: 4 });
  const labels = armyTotalLabels(match, view), red = labels.find(label => label.team === 2)!;
  assert.equal(labels.length, 2); assert.equal(red.text, "250.000");
  assert.ok(red.fallback && red.fontSize >= 20);
  assert.equal(territoryOwner(match, toWorld(view, red.anchor)), 2);
  assert.ok(red.anchor.x > view.width - 4 && red.anchor.x <= view.width, "the actual visible enemy strip anchors the callout");
  assert.ok(Math.hypot(red.x - red.anchor.x, red.y - red.anchor.y) > 20, "the complete number is clamped inside the viewport with a leader");
  const entirelyBlue = viewOf(960, 600, { x: 53, y: 45, zoom: 4 });
  assert.deepEqual(armyTotalLabels(match, entirelyBlue).map(label => label.team), [1], "truly offscreen enemy land does not receive a floating number");
});

test("an advancing front relocates the losing side's total onto its narrow remaining territory", () => {
  const match = createMatch("normal", "totals-advancing-front", false, "plains");
  const view = viewOf(390, 240, { x: 72, y: 45, zoom: 1 });
  assert.equal(armyTotalLabels(match, view).length, 2);
  match.territory.owners = match.territory.owners.map((owner, cell) => !owner ? 0 :
    cell % TERRITORY_COLS * TERRITORY_SPACING >= 120 ? 2 : 1);
  match.territory.revision++;
  const labels = armyTotalLabels(match, view);
  assert.equal(labels.length, 2);
  for (const label of labels) {
    assert.equal(label.text, "250.000", "occupation does not turn the label into a local unit count");
    assert.equal(territoryOwner(match, toWorld(view, label.anchor)), label.team);
    assert.ok(label.bounds.left >= 8 && label.bounds.right <= view.width - 8);
  }
  assert.ok(toWorld(view, labels.find(label => label.team === 2)!.anchor).x >= 120);
});

test("a surviving city owner shows zero troops and crowded fallback placements reuse their bounded cache", () => {
  const match = createMatch("normal", "totals-zero-and-cache", false, "plains");
  match.units = match.units.filter(unit => unit.team === 2);
  const large = viewOf(960, 600, { x: 72, y: 45, zoom: 1 });
  assert.deepEqual(armyTotalLabels(match, large).map(label => label.text), ["0", "250.000"]);
  const phone = viewOf(360, 160, { x: 72, y: 45, zoom: 1 });
  let cellReads = 0;
  match.territory.owners = new Proxy(match.territory.owners, { get(target, key, receiver) {
    if (typeof key === "string" && /^\d+$/.test(key)) cellReads++;
    return Reflect.get(target, key, receiver);
  } });
  const first = armyTotalLabels(match, phone); assert.equal(first.length, 2);
  assert.ok(first.some(label => label.fallback));
  cellReads = 0; match.elapsed += .1;
  for (const unit of match.units) unit.y += .05;
  const next = armyTotalLabels(match, phone);
  assert.deepEqual(next.map(label => [label.x, label.y]), first.map(label => [label.x, label.y]));
  assert.ok(cellReads <= 32, `a repeated dense frame only validates anchors, not every candidate (${cellReads} reads)`);
});

test("the real dense phone resize places both totals together outside the persistent minimap", () => {
  const match = createMatch("normal", "totals-real-phone", false, "plains"), template = match.units[0];
  match.units = ([1, 2] as const).flatMap(team => Array.from({ length: 100 }, (_, index) => ({
    ...template, id: (team - 1) * 100 + index + 1, team,
    x: (team === 1 ? 62.5 : 74.5) + index % 5 * 1.3, y: 33.5 + Math.floor(index / 5) * 1.2,
  })));
  for (const height of [270, 160]) {
    const view = viewOf(356, height, { x: 70.4, y: 45.5, zoom: 20 / (356 / 144) });
    const mini = { left: 249.6, right: 349.6, top: height - 68.9, bottom: height - 6.4 };
    const labels = armyTotalLabels(match, view, [mini]);
    assert.deepEqual(labels.map(label => label.text), ["1.000.000", "1.000.000"], `real ${height}px camera and minimap`);
    for (const label of labels) {
      assert.equal(territoryOwner(match, toWorld(view, label.anchor)), label.team);
      assert.ok(label.bounds.right + 8 <= mini.left || label.bounds.left - 8 >= mini.right ||
        label.bounds.bottom + 8 <= mini.top || label.bounds.top - 8 >= mini.bottom, "the DOM minimap cannot cover any part of the total");
    }
    const repeated = armyTotalLabels(match, view, [mini]);
    assert.deepEqual(repeated, labels, "skipping a minimap raster refresh does not change label reservations or placement");
  }
});

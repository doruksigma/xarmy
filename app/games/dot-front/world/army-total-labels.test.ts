import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import { worldArmyTotalLabels, worldArmyTotals } from "./army-total-labels";
import { countries, cities, countryIndexById, initialOwners, ownerAt } from "./geography";
import { toWorld, viewOf } from "./render";
import type { WorldGame, WorldUnit } from "./types";

function game(): WorldGame {
  return { version: 1, id: "world-totals", player: "germany", elapsed: 0, nextId: 1, seed: 1, month: 0, nextAi: 0,
    territory: new Uint16Array(initialOwners), revision: 0, countries: {}, cities: [], units: [], wars: [], justifications: [], events: [], nextEvent: 1, result: null };
}
function army(id: number, country: string, x: number, y: number, hp = units.light.hp): WorldUnit {
  return { id, country, kind: "light", x, y, hp, cooldown: 0, stance: "manual", order: { mode: "hold" },
    path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false };
}

test("world white totals sum all living national formations, including offscreen and foreign-position units", () => {
  const match = game();
  match.units = [army(1, "germany", 289, 72), army(2, "germany", 450, 180, units.light.hp / 2),
    army(3, "germany", 273, 79, 0), army(4, "france", 274, 80, units.light.hp * .75)];
  const view = viewOf(960, 600, { x: 283, y: 77, zoom: 14 }), before = structuredClone(match);
  assert.deepEqual([...worldArmyTotals(match)], [["germany", 15_000], ["france", 7_500]]);
  const labels = worldArmyTotalLabels(match, view, "germany", "france");
  assert.deepEqual(labels.map(label => [label.country, label.text]), [["germany", "15.000"], ["france", "7.500"]]);
  assert.deepEqual(match, before);
  match.units[1].hp = units.light.hp / 4;
  assert.equal(worldArmyTotalLabels(match, view, "germany", "france")[0].text, "12.500", "cached placement reads current HP every frame");
});

test("every playable 1936 country can show its own white total at its capital, including tiny states", () => {
  const match = game();
  for (const country of countries) {
    const capital = cities.find(city => city.id === country.capital)!;
    match.units = [army(1, country.id, capital.x, capital.y)];
    const view = viewOf(834, 640, { x: capital.x, y: capital.y, zoom: 24 });
    const labels = worldArmyTotalLabels(match, view, country.id, country.id);
    assert.equal(labels.length, 1, country.name);
    const label = labels[0];
    assert.equal(label.country, country.id); assert.equal(label.text, "10.000");
    assert.equal(ownerAt(match.territory, toWorld(view, label)), countryIndexById.get(country.id), country.name);
    assert.ok(label.fontSize >= 20 && label.fontSize <= 36);
    assert.ok(label.bounds.left >= 6 && label.bounds.right <= view.width - 6 && label.bounds.top >= 6 && label.bounds.bottom <= view.height - 6);
  }
});

test("camera changes and same-clock territory-array replacement cannot leave totals on a foreign country's land", () => {
  const match = game(); match.units = [army(1, "germany", 289, 72), army(2, "france", 274, 80)];
  const view = viewOf(960, 600, { x: 283, y: 77, zoom: 14 });
  const original = worldArmyTotalLabels(match, view, "germany", "france");
  assert.equal(original.length, 2);
  const german = countryIndexById.get("germany")!, french = countryIndexById.get("france")!;
  match.territory = match.territory.map(owner => owner === german ? french : owner);
  const labels = worldArmyTotalLabels(match, view, "germany", "france");
  assert.deepEqual(labels.map(label => label.country), ["france"]);
  for (const label of labels) assert.equal(ownerAt(match.territory, toWorld(view, label)), french);
  const remote = viewOf(390, 540, { x: 450, y: 180, zoom: 20 });
  assert.equal(worldArmyTotalLabels(match, remote, "germany", "france").length, 0, "offscreen owned territories have no stale counters");
});

test("global country totals remain bounded, prioritize the viewer and never overlap each other", () => {
  const match = game();
  match.units = countries.map((country, index) => {
    const capital = cities.find(city => city.id === country.capital)!;
    return army(index + 1, country.id, capital.x, capital.y);
  });
  for (const width of [390, 960]) {
    const view = viewOf(width, 600, { x: 270, y: 165, zoom: 1 });
    const labels = worldArmyTotalLabels(match, view, "germany", "france");
    assert.equal(labels[0]?.country, "germany");
    assert.ok(labels.length > 3 && labels.length <= (width < 600 ? 16 : 36));
    for (let a = 0; a < labels.length; a++) for (let b = a + 1; b < labels.length; b++) {
      const x = labels[a].bounds, y = labels[b].bounds;
      assert.ok(x.right + 8 <= y.left || x.left - 8 >= y.right || x.bottom + 8 <= y.top || x.top - 8 >= y.bottom);
    }
  }
});

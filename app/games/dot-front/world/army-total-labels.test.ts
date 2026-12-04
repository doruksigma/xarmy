import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import { worldArmyTotalLabels, worldArmyTotals } from "./army-total-labels";
import { countries, cities, countryIndexById, initialOwners, ownerAt, worldCell } from "./geography";
import { toWorld, viewOf } from "./render";
import type { WorldGame, WorldUnit } from "./types";
import { invalidateWorldVisibility } from "./visibility";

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
  match.wars = [{ a: "germany", b: "france", at: 0 }];
  const view = viewOf(960, 600, { x: 283, y: 77, zoom: 14 }), before = structuredClone(match);
  assert.deepEqual([...worldArmyTotals(match)], [["germany", 15_000], ["france", 7_500]]);
  const labels = worldArmyTotalLabels(match, view, "germany", "france");
  assert.deepEqual(labels.map(label => [label.country, label.text]), [["germany", "15.000"], ["france", "7.500"]]);
  assert.deepEqual(match, before);
  match.units[1].hp = units.light.hp / 4;
  assert.equal(worldArmyTotalLabels(match, view, "germany", "france")[0].text, "12.500", "cached placement reads current HP every frame");
});

test("national map totals use full and damaged world aircraft strength on the new thirty-HP scale", () => {
  const match = game();
  const own = { ...army(1, "germany", 289, 72, 30), kind: "aircraft" as const };
  const enemy = { ...army(2, "france", 274, 80, 15), kind: "aircraft" as const };
  match.units = [own, enemy]; match.wars = [{ a: "germany", b: "france", at: 0 }];
  const view = viewOf(960, 600, { x: 283, y: 77, zoom: 14 });
  assert.deepEqual([...worldArmyTotals(match)], [["germany", 10_000], ["france", 5_000]]);
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "france").map(label => label.text), ["10.000", "5.000"]);
  own.hp = 15;
  assert.equal(worldArmyTotalLabels(match, view, "germany", "france")[0].text, "5.000", "cached placement reads current world aircraft health");
});

test("extra display frames reuse neutral projections while current damage, camera and visibility remain live", () => {
  const match = game(); match.wars = [{ a: "germany", b: "france", at: 0 }];
  const own = army(1, "germany", 289, 72), hostile = army(2, "france", 274, 80);
  let neutralReads = 0;
  const neutral = Array.from({ length: 5_000 }, (_, index) => {
    const unit = army(index + 3, "turkey", 450, 180);
    Object.defineProperty(unit, "x", { get() { neutralReads++; return 450; }, configurable: true });
    Object.defineProperty(unit, "hp", { get() { neutralReads++; return units.light.hp; }, configurable: true });
    return unit;
  });
  match.units = [own, hostile, ...neutral];
  const view = viewOf(960, 600, { x: 283, y: 77, zoom: 14 });
  worldArmyTotalLabels(match, view, "germany", "france"); neutralReads = 0; own.hp /= 2;
  const labels = worldArmyTotalLabels(match, view, "germany", "france");
  assert.equal(labels.find(label => label.country === "germany")?.text, "5.000");
  assert.equal(neutralReads, 0, "unchanged display frames do not survey unrelated armies");
  worldArmyTotalLabels(match, { ...view, x: view.x + 20 }, "germany", "france");
  assert.ok(neutralReads > 0, "camera motion recomputes obstacle coordinates");
  neutralReads = 0; invalidateWorldVisibility(match);
  worldArmyTotalLabels(match, view, "germany", "france");
  assert.ok(neutralReads > 0, "a new visibility snapshot recomputes geometry");
  hostile.hp = 0;
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "france"), [], "same-clock defeat hides stale labels");
});

test("every playable 1936 country can show its own white total at its capital, including tiny states", () => {
  const match = game();
  for (const country of countries) {
    const capital = cities.find(city => city.id === country.capital)!;
    const opponent = country.id === "brazil" ? "germany" : "brazil";
    match.units = [army(1, country.id, capital.x, capital.y), army(2, opponent, 450, 180)];
    match.wars = [{ a: country.id, b: opponent, at: 0 }];
    const view = viewOf(834, 640, { x: capital.x, y: capital.y, zoom: 24 });
    const labels = worldArmyTotalLabels(match, view, country.id, country.id);
    const label = labels.find(item => item.country === country.id)!;
    assert.ok(label, country.name);
    assert.equal(label.country, country.id); assert.equal(label.text, "10.000");
    assert.equal(ownerAt(match.territory, toWorld(view, label)), countryIndexById.get(country.id), country.name);
    assert.ok(label.fontSize >= 20 && label.fontSize <= 36);
    assert.ok(label.bounds.left >= 6 && label.bounds.right <= view.width - 6 && label.bounds.top >= 6 && label.bounds.bottom <= view.height - 6);
  }
});

test("camera changes and same-clock territory-array replacement cannot leave totals on a foreign country's land", () => {
  const match = game(); match.units = [army(1, "germany", 289, 72), army(2, "france", 274, 80)];
  match.wars = [{ a: "germany", b: "france", at: 0 }];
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

test("distant occupation reuses label sampling while a local ownership change rebuilds the same placement as a fresh snapshot", () => {
  const match = game(); match.units = [army(1, "germany", 289, 72), army(2, "france", 274, 80)];
  match.wars = [{ a: "germany", b: "france", at: 0 }];
  const view = viewOf(960, 600, { x: 283, y: 77, zoom: 14 });
  const german = countryIndexById.get("germany")!, french = countryIndexById.get("france")!;
  let anchorReads = 0;
  const anchors = [{ country: "germany", area: 100, get x() { anchorReads++; return 289; }, y: 72 }];
  const initial = worldArmyTotalLabels(match, view, "germany", "france", anchors);
  assert.ok(initial.length); anchorReads = 0;
  match.territory[worldCell({ x: 500.25, y: 250.25 })] = german; match.revision++;
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "france", anchors), initial);
  assert.equal(anchorReads, 0, "far-away occupation does not reproject or sort this camera's sample geometry");
  for (let cell = 0; cell < match.territory.length; cell++) if (match.territory[cell] === german) match.territory[cell] = french;
  match.revision++;
  const updated = worldArmyTotalLabels(match, view, "germany", "france", anchors);
  assert.ok(anchorReads > 0, "changed local sample ownership rebuilds geometry immediately");
  assert.deepEqual(updated, worldArmyTotalLabels(structuredClone(match), view, "germany", "france", anchors));
  assert.deepEqual(updated.map(label => label.country), ["france"]);
});

test("global country totals remain bounded, prioritize the viewer and never overlap each other", () => {
  const match = game();
  match.units = countries.map((country, index) => {
    const capital = cities.find(city => city.id === country.capital)!;
    return army(index + 1, country.id, capital.x, capital.y);
  });
  match.wars = countries.filter(country => country.id !== "germany").map(country => ({ a: "germany", b: country.id, at: 0 }));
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

test("peace and even a completed war justification show no white totals, including the viewer's own", () => {
  const match = game(); match.units = [army(1, "germany", 289, 72), army(2, "france", 274, 80)];
  const view = viewOf(960, 600, { x: 283, y: 77, zoom: 14 });
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "france"), []);
  match.justifications = [{ from: "germany", to: "france", started: -60, readyAt: 0 }];
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "germany"), []);
  match.wars.push({ a: "germany", b: "france", at: 0 });
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "france").map(label => label.country), ["germany", "france"],
    "declaring war reveals both countries immediately without advancing the clock");
  match.wars = [];
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "germany"), [], "ending the war cannot reuse old visible counters");
});

test("ceasefires end old national war totals without treating expiry, alliances or passage as a declaration", () => {
  const match = game(); match.units = [army(1, "germany", 289, 72), army(2, "france", 274, 80)];
  const view = viewOf(960, 600, { x: 283, y: 77, zoom: 14 });
  match.treaties = [{ a: "germany", b: "france", kind: "alliance", at: 0 }, { a: "germany", b: "france", kind: "access", at: 0 }];
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "france"), []);
  match.wars = [{ a: "germany", b: "france", at: 0 }];
  assert.equal(worldArmyTotalLabels(match, view, "germany", "france").length, 2);
  match.treaties = [{ a: "france", b: "germany", kind: "ceasefire", at: 0, until: 20 }];
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "france"), [], "the same-clock treaty cannot retain a cached white total");
  assert.deepEqual(worldArmyTotalLabels(match, view, "france", "germany"), [], "online guests share the bilateral ceasefire");
  match.elapsed = 20;
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "france"), [], "expiry never resurrects a retained old war record");
  match.wars = [{ a: "germany", b: "france", at: 20 }];
  assert.equal(worldArmyTotalLabels(match, view, "germany", "france").length, 2, "a genuinely later declaration restores national war totals");
  match.treaties[0].at = 30;
  assert.equal(worldArmyTotalLabels(match, view, "germany", "france").length, 2, "a future treaty does not apply early");
});

test("neutral selected countries and third-party wars stay hidden, and each online viewer sees only its own enemies", () => {
  const match = game();
  match.units = [army(1, "germany", 289, 72), army(2, "france", 274, 80), army(3, "poland", 301, 72), army(4, "uk", 269, 65)];
  const view = viewOf(960, 600, { x: 285, y: 75, zoom: 9 });
  match.wars = [{ a: "germany", b: "france", at: 0 }, { a: "poland", b: "uk", at: 0 }];
  assert.deepEqual(worldArmyTotalLabels(match, view, "turkey", "germany"), [], "a peaceful online guest does not inherit the host's wars");
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "uk").map(label => label.country), ["germany", "france"]);
  assert.deepEqual(worldArmyTotalLabels(match, view, "poland", "germany").map(label => label.country), ["poland", "uk"]);
  match.wars.push({ a: "germany", b: "poland", at: 0 });
  assert.deepEqual(worldArmyTotalLabels(match, view, "france", "poland").map(label => label.country), ["france", "germany"],
    "a guest does not inherit the host country's extra opponent");
});

test("historical wars against defeated countries do not keep their counters or the viewer's counter visible", () => {
  const match = game();
  match.units = [army(1, "germany", 289, 72), army(2, "france", 274, 80), army(3, "poland", 301, 72)];
  match.wars = [{ a: "germany", b: "france", at: 0 }, { a: "germany", b: "poland", at: 0 }];
  const view = viewOf(960, 600, { x: 285, y: 75, zoom: 9 });
  match.units[1].hp = 0;
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "france").map(label => label.country), ["germany", "poland"]);
  match.units[2].hp = 0;
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "germany"), [], "all opponents have fallen although the historical war records remain");
});

test("capitulated flags exclude administrative city owners and a defeated viewer immediately", () => {
  const match = game(); match.units = [army(1, "germany", 289, 72), army(2, "france", 274, 80)];
  match.wars = [{ a: "germany", b: "france", at: 0 }];
  const view = viewOf(960, 600, { x: 283, y: 77, zoom: 14 });
  assert.equal(worldArmyTotalLabels(match, view, "germany", "france").length, 2);
  match.countries.france = { id: "france", money: 0, shortage: 0, artillery: 0, aircraft: 0, losses: 0, capitulated: true };
  const paris = cities.find(city => city.id === "france-0")!;
  match.cities = [{ ...paris, home: "france", owner: "france", capturing: null, progress: 0, production: 0 }];
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "france"), [], "a capitulated administrative city owner is no active opponent");
  match.countries.france.capitulated = false;
  match.countries.germany = { id: "germany", money: 0, shortage: 0, artillery: 0, aircraft: 0, losses: 0, capitulated: true };
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "france"), [], "a fallen viewer cannot show ongoing war counters");
  match.countries.germany.capitulated = false; match.units = match.units.filter(unit => unit.country !== "germany");
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "france"), [], "an eliminated viewer with no cities or surviving units is also hidden");
});

test("fog reports only sighted enemy strength with a seen caption and hidden reserves never affect label placement", () => {
  const match = game(); match.options = { difficulty: "normal", fog: true };
  match.wars = [{ a: "germany", b: "france", at: 0 }];
  match.units = [army(1, "germany", 285, 77), army(2, "germany", 400, 200),
    army(3, "france", 280, 78, units.light.hp / 2), army(4, "france", 480, 280)];
  const view = viewOf(960, 600, { x: 283, y: 77, zoom: 14 });
  const first = worldArmyTotalLabels(match, view, "germany", "france");
  assert.deepEqual(first.map(label => [label.country, label.text, label.seen]), [["germany", "20.000", false], ["france", "5.000", true]]);
  assert.equal(first[1].name, "Fransa (görülen)");
  match.units[3].hp /= 4; match.units[3].x += 2; invalidateWorldVisibility(match);
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "france"), first, "unseen movements and casualties cannot influence displayed strength or positions");
  match.units[2].x = 480; invalidateWorldVisibility(match);
  assert.deepEqual(worldArmyTotalLabels(match, view, "germany", "france").map(label => label.country), ["germany"], "an entirely unseen enemy has no numeric counter");
  match.options.fog = false;
  const complete = worldArmyTotalLabels(match, view, "germany", "france");
  assert.equal(complete.find(label => label.country === "france")?.text, "7.500");
  assert.equal(complete.find(label => label.country === "france")?.name, "Fransa");
});

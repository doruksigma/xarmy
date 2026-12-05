import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import type { ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { CITY_PRODUCTION, units } from "../config";
import { soldiersInUnit } from "../manpower";
import { createWorldGame, worldRecruitmentPoint } from "./engine";
import { MAX_COUNTRY_UNITS } from "./limits";
import { countryIndexById, worldCell } from "./geography";
import { worldPositionSupplied } from "./logistics";
import { worldCopy as copy } from "./copy";
import type { WorldArmyGroup, WorldUnit } from "./types";

// Exercise the real TSX with React's server renderer while the engine's plain-TS
// test runner remains unchanged. CSS module names do not affect these semantics.
const source = path.join(process.cwd(), "app/games/dot-front/world/strategy-panels.tsx");
const compiled = ts.transpileModule(readFileSync(source, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
const loaded = { exports: {} as Record<string, ComponentType<Record<string, unknown>>> };
const requireHere = createRequire(__filename);
new Function("require", "module", "exports", compiled)(
  (name: string) => name.endsWith(".module.css") ? {} : requireHere(name), loaded, loaded.exports,
);
const render = (name: string, props: Record<string, unknown>) => renderToStaticMarkup(createElement(loaded.exports[name], props));
const noop = () => {};
const army = (id: number, hp: number, country = "turkey"): WorldUnit => ({ id, country, kind: "light", hp,
  x: 1, y: 1, cooldown: 0, stance: "manual", order: { mode: "hold" }, path: [], waypoint: 0, replan: 0, nextOrder: 0, pocketed: false });
const group: WorldArmyGroup = { id: 1, country: "turkey", name: "Kuzey", color: "#76b5ff", ids: [1, 2, 3, 4], order: "defend", line: [], nextUpdate: 0 };
const props = { groups: [group], units: [], selectedGroupId: 1, selectedCount: 2, canCommand: true, creationBlocked: false,
  selectedIds: () => [1, 2], command: noop, onSelect: noop, onDraw: noop };
const button = (html: string, label: string) => {
  const found = [...html.matchAll(/<button\b([^>]*)>([^<]*)<\/button>/g)].find(match => match[2] === label);
  assert.ok(found, `Missing button ${label}`); return found[1];
};

test("group panel reports only living own members and preserves all tactical order controls", () => {
  const first = { ...army(1, units.light.hp), morale: 80, experience: 20, entrenchment: .5, groupPaused: true };
  const second = { ...army(2, units.light.hp / 2), morale: 60, experience: 40, entrenchment: .1 };
  const html = render("GroupControls", { ...props, units: [first, second, army(3, units.light.hp, "germany"), army(4, 0)] });
  assert.equal(soldiersInUnit(first) + soldiersInUnit(second), 15_000);
  assert.match(html, /Toplam asker: <b>15\.000<\/b>/); assert.match(html, /Mevcut güç: <b>75%<\/b>/);
  assert.match(html, /Moral: <b>70%<\/b>/); assert.match(html, /Deneyim: <b>30\/100<\/b>/);
  assert.match(html, /Mevzi: <b>30%<\/b>/); assert.match(html, /Manuel emir alan ordu: 1/);
  assert.match(html, /Otomatik sınır/); assert.doesNotMatch(html, /<details[^>]*\bopen(?:=|>)/);
  for (const label of [copy.groupLine, copy.groupAdvance, copy.groupOrders.hold, copy.groupOrders.retreat, copy.groupOrders.reserve, copy.groupResume]) {
    assert.doesNotMatch(button(html, label), /disabled/);
  }
  for (const description of Object.values(copy.groupOrderHelp)) assert.ok(html.includes(description));
});

test("group controls disable orders during pause and block creation at capacity without disabling valid assignment", () => {
  const paused = render("GroupControls", { ...props, units: [army(1, units.light.hp)], canCommand: false });
  for (const label of [copy.groupLine, copy.groupAdvance, copy.groupOrders.hold, copy.groupOrders.retreat, copy.groupOrders.reserve, copy.groupResume]) assert.match(button(paused, label), /disabled/);
  const capped = render("GroupControls", { ...props, units: [army(1, units.light.hp)], creationBlocked: true });
  assert.match(button(capped, copy.groupCreate), /disabled/); assert.ok(capped.includes(copy.groupLimit));
  assert.doesNotMatch(button(capped, copy.groupAssign), /disabled/);
});

test("diplomacy panel disables existing directional access but keeps the opposite request available", () => {
  const game = createWorldGame("turkey");
  const base = { game, viewer: "turkey", targetId: "germany", canCommand: true, hasSelected: false,
    command: noop, onChoose: noop, onFocus: noop, onSend: noop };
  game.treaties = [{ kind: "access", a: "germany", b: "turkey", at: 0 }];
  const granted = render("DiplomacyPanel", base);
  assert.match(button(granted, `${copy.treatyNames.access} · ${copy.treatyActive}`), /disabled/);
  game.treaties = [{ kind: "access", a: "turkey", b: "germany", at: 0 }];
  const reverse = render("DiplomacyPanel", base);
  assert.doesNotMatch(button(reverse, `${copy.treatyNames.access} · ${copy.offerTreaty}`), /disabled/);
});

test("distant Oman–Bulgaria diplomacy blocks justification without disabling peaceful treaties", () => {
  const game = createWorldGame("oman");
  const html = render("DiplomacyPanel", { game, viewer: "oman", targetId: "bulgaria", canCommand: true, hasSelected: false,
    command: noop, onChoose: noop, onFocus: noop, onSend: noop });
  assert.match(button(html, copy.justify), /disabled/);
  assert.ok(html.includes(copy.warNeighborBlocked));
  for (const treaty of ["alliance", "nonaggression", "access"] as const) {
    assert.doesNotMatch(button(html, `${copy.treatyNames[treaty]} · ${copy.offerTreaty}`), /disabled/);
  }
});

test("land and nearby sea neighbors display their relation and allow preparation", () => {
  // Britain and France also share colonial land borders in the full atlas;
  // Britain/Germany isolates the nearby-sea relationship without changing data.
  for (const [viewer, targetId, label] of [["germany", "poland", copy.warLandNeighbor],
    ["uk", "france", copy.warLandNeighbor], ["uk", "germany", copy.warSeaNeighbor]]) {
    const game = createWorldGame(viewer);
    const html = render("DiplomacyPanel", { game, viewer, targetId, canCommand: true, hasSelected: false,
      command: noop, onChoose: noop, onFocus: noop, onSend: noop });
    assert.doesNotMatch(button(html, copy.justify), /disabled/);
    assert.ok(html.includes(label)); assert.ok(!html.includes(copy.warNeighborBlocked));
  }
});

test("a ready old justification cannot enable a distant declaration", () => {
  const game = createWorldGame("oman"); game.elapsed = 30;
  game.justifications = [{ from: "oman", to: "bulgaria", started: 0, readyAt: 30 }];
  const html = render("DiplomacyPanel", { game, viewer: "oman", targetId: "bulgaria", canCommand: true, hasSelected: false,
    command: noop, onChoose: noop, onFocus: noop, onSend: noop });
  assert.ok(html.includes(copy.ready)); assert.ok(html.includes(copy.warNeighborBlocked));
  assert.match(button(html, copy.declare), /disabled/);
});

test("existing distant wars keep ceasefire and peace actions without a new-declaration warning", () => {
  const game = createWorldGame("oman"); game.wars = [{ a: "oman", b: "bulgaria", at: 0 }];
  const html = render("DiplomacyPanel", { game, viewer: "oman", targetId: "bulgaria", canCommand: true, hasSelected: false,
    command: noop, onChoose: noop, onFocus: noop, onSend: noop });
  assert.ok(!html.includes(copy.warNeighborBlocked));
  assert.ok(!html.includes(copy.justify)); assert.ok(!html.includes(copy.declare));
  for (const treaty of ["ceasefire", "peace"] as const) {
    assert.doesNotMatch(button(html, `${copy.treatyNames[treaty]} · ${copy.offerTreaty}`), /disabled/);
  }
});

test("campaign header retains the country identity and speed/pause controls inside the fullscreen arena", () => {
  const source = ts.createSourceFile("client.tsx", readFileSync(path.join(process.cwd(), "app/games/dot-front/world/client.tsx"), "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let header = "", canvasAt = Infinity;
  const walk = (node: ts.Node) => {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === "header") header = node.getText(source);
    if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === "canvas" && node.getText(source).includes("copy.mapLabel")) canvasAt = node.getStart(source);
    ts.forEachChild(node, walk);
  };
  walk(source);
  assert.ok(header.includes("copy.speed") && header.includes("copy.pause"));
  assert.ok(header.includes("flagOf(viewer)") && header.includes("nameOf(viewer)"));
  assert.ok(source.text.indexOf(header) < canvasAt);
});

test("city preparation waits only for its country's living army limit, not a foreign full army", () => {
  const game = createWorldGame("turkey");
  const city = game.cities.find(city => {
    if (city.owner !== "turkey") return false;
    const point = worldRecruitmentPoint(game, "turkey", city);
    return point && worldPositionSupplied(game, "turkey", point);
  })!;
  assert.ok(city);
  for (let count = game.units.filter(unit => unit.country === "germany" && unit.hp > 0).length; count < MAX_COUNTRY_UNITS; count++) {
    game.units.push(army(game.nextId++, units.light.hp, "germany"));
  }
  const base = { game, viewer: "turkey", targetId: "turkey", selectedCity: city, canCommand: true, hasSelected: false,
    command: noop, onChoose: noop, onFocus: noop, onSend: noop };
  city.production = CITY_PRODUCTION;
  const foreignFull = render("DiplomacyPanel", base);
  assert.ok(game.units.length > MAX_COUNTRY_UNITS);
  assert.ok(foreignFull.includes(copy.productionReady)); assert.doesNotMatch(foreignFull, /Ülkenin 600 ordu sınırı dolu/);
  for (let count = game.units.filter(unit => unit.country === "turkey" && unit.hp > 0).length; count < MAX_COUNTRY_UNITS; count++) {
    game.units.push(army(game.nextId++, units.light.hp));
  }
  const ready = render("DiplomacyPanel", base);
  assert.ok(ready.includes(copy.productionReady)); assert.match(ready, /Ülkenin 600 ordu sınırı dolu/);
  assert.doesNotMatch(ready, /Hazırlığın bitmesine: 0 sn/);
  city.production = CITY_PRODUCTION - 18;
  const preparing = render("DiplomacyPanel", base);
  assert.ok(preparing.includes(`${copy.productionCountdown}: 18 sn`));
  assert.ok(!preparing.includes(copy.productionReady)); assert.match(preparing, /Ülkenin 600 ordu sınırı dolu/);
  game.units.at(-1)!.hp = 0; city.production = CITY_PRODUCTION;
  const vacancy = render("DiplomacyPanel", base);
  assert.ok(vacancy.includes(copy.productionReady)); assert.doesNotMatch(vacancy, /Ülkenin 600 ordu sınırı dolu/);
});

test("an isolated captured city keeps its preparation and explains tactical disconnection without blocking production", () => {
  const game = createWorldGame("turkey"), city = game.cities.find(city => city.owner === "germany")!;
  city.owner = "turkey"; city.production = 12;
  game.territory[worldCell(city)] = countryIndexById.get("turkey")!; game.revision++;
  const point = worldRecruitmentPoint(game, "turkey", city);
  assert.ok(point); assert.equal(worldPositionSupplied(game, "turkey", point), false);
  const html = render("DiplomacyPanel", { game, viewer: "turkey", targetId: "turkey", selectedCity: city, canCommand: true, hasSelected: false,
    command: noop, onChoose: noop, onFocus: noop, onSend: noop });
  assert.ok(html.includes(`${copy.productionCountdown}: 48 sn`)); assert.ok(html.includes(copy.citySupplyLost));
  assert.match(html, /Şehir üretmeye devam eder/); assert.doesNotMatch(html, /ordu sınırı dolu|Üretim sayacı bekler/);
});

test("production HUD uses only its own country count and replaces the legacy numeric supply budget with connection status", () => {
  const source = readFileSync(path.join(process.cwd(), "app/games/dot-front/world/client.tsx"), "utf8");
  const start = source.indexOf("function ProductionStatus"), end = source.indexOf("function CountryPreview", start);
  const status = source.slice(start, end);
  assert.ok(status.includes("value.countryUsed") && status.includes("value.countryLimit"));
  assert.ok(status.includes("copy.countryArmyLimit")); assert.doesNotMatch(status, /worldUsed|worldLimit|hideWorldCount|neededSupply/);
  assert.ok(source.includes("live.connectedArmies")); assert.doesNotMatch(source, /live\.used|live\.capacity/);
});

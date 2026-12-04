import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import { applyWorldCommand } from "./commands";
import { createWorldGame, stepWorld } from "./engine";
import { WORLD_HEIGHT, WORLD_WIDTH } from "./geography";
import { packWorld, unpackWorld } from "./online-protocol";
import { validWorld } from "./storage";
import { cleanWorldGroups, recordWorldCityChanges, validTacticalState } from "./tactical-state";
import { allied, tickTreaties } from "./treaties";
import type { WorldGame } from "./types";

const baseline = createWorldGame("germany", "tactical-state-fixture", ["germany", "france"]);
const fixture = () => structuredClone(baseline);
const wireCopy = (game: WorldGame) => {
  const copy = unpackWorld(JSON.parse(JSON.stringify(packWorld(game))));
  assert.ok(copy, "The tactical state must survive the real online codec");
  return copy;
};

function tacticalFixture(): WorldGame {
  const game = fixture(), army = game.units.filter(unit => unit.country === "germany").slice(0, 2);
  assert.ok(applyWorldCommand(game, "germany", { kind: "configure", options: { difficulty: "hard", fog: true } }));
  game.elapsed = 20; game.nextAi = 100;
  assert.ok(applyWorldCommand(game, "germany", { kind: "group-create", ids: army.map(unit => unit.id), name: "Kuzey ordusu", color: "#60a5fa" }));
  assert.ok(applyWorldCommand(game, "germany", { kind: "group-order", groupId: game.groups![0].id, order: "hold" }));
  assert.ok(applyWorldCommand(game, "germany", { kind: "entrench", ids: [army[0].id], enabled: true }));
  Object.assign(army[0], { experience: 14.5, morale: 62, entrenchment: .4, lastCombat: 10 });
  const city = game.cities.find(item => item.owner === "germany")!;
  assert.ok(applyWorldCommand(game, "germany", { kind: "production", cityId: city.id, recruit: "heavy" }));
  city.production = 59.9;
  Object.assign(game.countries.germany, { capturedCities: 3, lostCities: 2, successfulPockets: 1 });
  assert.ok(applyWorldCommand(game, "germany", { kind: "offer", target: "france", treaty: "alliance" }));
  return game;
}

test("boats cannot entrench and aircraft cannot enter transport state", () => {
  const game = fixture(), unit = game.units.find(unit => unit.kind === "light")!;
  unit.transport = { phase: "afloat", cityId: game.cities[0].id, coast: { x: 1.25, y: 1.25 }, berth: { x: .75, y: 1.25 }, target: { x: .25, y: 1.25 } };
  assert.ok(validTacticalState(game));
  unit.entrenching = true; assert.equal(validTacticalState(game), false);
  unit.entrenching = false; unit.entrenchment = .1; assert.equal(validTacticalState(game), false);
  unit.entrenchment = 0; assert.ok(validTacticalState(game));
  unit.kind = "aircraft"; assert.equal(validTacticalState(game), false);
  delete unit.transport; assert.ok(validTacticalState(game));
});

test("legacy version-one saves keep all absent tactical fields absent through validation and transport", () => {
  const game = fixture(), before = structuredClone(game);
  assert.ok(validWorld(game)); assert.ok(validTacticalState(game));
  const packed = packWorld(game), copy = unpackWorld(JSON.parse(JSON.stringify(packed)));
  assert.ok(copy); assert.deepEqual(game, before); assert.deepEqual(copy, before);
  for (const field of ["options", "groups", "nextGroupId", "treaties", "offers", "nextOfferId"]) {
    assert.equal(Object.hasOwn(copy, field), false, field);
  }
  assert.ok(packed.cities.every(city => city.length === 5));
  assert.ok(copy.units.every(unit => !("morale" in unit) && !("experience" in unit) && !("entrenchment" in unit)));
  assert.ok(copy.cities.every(city => !("recruit" in city)));
});

test("groups, readiness, pending diplomacy, production choice and metrics resume exactly after a real snapshot roundtrip", () => {
  const game = tacticalFixture(), saved = structuredClone(game), network = wireCopy(game);
  assert.ok(validWorld(saved)); assert.deepEqual(network, saved);
  const cityIndex = game.cities.findIndex(city => city.recruit === "heavy");
  assert.equal(packWorld(game).cities[cityIndex][5], "heavy");
  const offer = game.offers![0];
  for (const copy of [game, saved, network]) {
    assert.ok(applyWorldCommand(copy, "france", { kind: "respond", offerId: offer.id, accept: true }));
    for (let tick = 0; tick < 5; tick++) stepWorld(copy, .1);
    assert.ok(allied(copy, "germany", "france")); assert.ok(validWorld(copy));
  }
  assert.deepEqual(saved, game); assert.deepEqual(network, game);
  const grouped = game.units.find(unit => unit.id === game.groups![0].ids[0])!;
  assert.ok(grouped.entrenchment! > .4); assert.ok(grouped.morale! > 62);
  assert.equal(grouped.experience, 14.5); assert.equal(grouped.groupPaused, true);
  assert.ok(game.units.some(unit => unit.id >= baseline.nextId && unit.country === "germany" && unit.kind === "heavy"));
  assert.equal(game.countries.germany.capturedCities, 3);
});

test("malformed optional readiness, settings, recruitment and metrics are rejected rather than silently reset", () => {
  const mutations: [string, (game: WorldGame) => void][] = [
    ["experience overflow", game => { game.units[0].experience = 101; }],
    ["negative morale", game => { game.units[0].morale = -1; }],
    ["nonfinite morale", game => { game.units[0].morale = NaN; }],
    ["fortification overflow", game => { game.units[0].entrenchment = 1.01; }],
    ["future combat", game => { game.units[0].lastCombat = 1; }],
    ["nonboolean entrenchment", game => { Object.assign(game.units[0], { entrenching: 1 }); }],
    ["nonboolean manual suspension", game => { Object.assign(game.units[0], { groupPaused: "yes" }); }],
    ["aircraft fortification", game => { Object.assign(game.units[0], { kind: "aircraft", hp: units.aircraft.hp, entrenchment: .1 }); }],
    ["aircraft digging", game => { Object.assign(game.units[0], { kind: "aircraft", hp: units.aircraft.hp, entrenching: true }); }],
    ["unknown production", game => { Object.assign(game.cities[0], { recruit: "navy" }); }],
    ["undefined production", game => { Object.assign(game.cities[0], { recruit: undefined }); }],
    ["difficulty", game => { Object.assign(game, { options: { difficulty: "impossible", fog: false } }); }],
    ["fog", game => { Object.assign(game, { options: { difficulty: "normal", fog: 1 } }); }],
    ["extra setting", game => { Object.assign(game, { options: { difficulty: "normal", fog: false, freeUnits: true } }); }],
    ["fractional metric", game => { game.countries.germany.capturedCities = .5; }],
    ["negative metric", game => { game.countries.germany.lostCities = -1; }],
    ["unsafe metric", game => { game.countries.germany.successfulPockets = Number.MAX_SAFE_INTEGER + 1; }],
  ];
  for (const [label, mutate] of mutations) {
    const game = fixture(); mutate(game);
    assert.equal(validTacticalState(game), false, label);
    assert.equal(validWorld(game), false, `Full save validator: ${label}`);
  }
});

test("group saves enforce live same-country exclusive membership, bounded lines and monotonic IDs", () => {
  const game = tacticalFixture(), original = game.groups![0], foreign = game.units.find(unit => unit.country === "france")!;
  const mutations: [string, (copy: WorldGame) => void][] = [
    ["foreign member", copy => { copy.groups![0].ids.push(foreign.id); }],
    ["missing member", copy => { copy.groups![0].ids.push(copy.nextId + 5); }],
    ["duplicate member", copy => { copy.groups![0].ids.push(copy.groups![0].ids[0]); }],
    ["overlapping groups", copy => { copy.groups!.push({ ...structuredClone(original), id: 2 }); copy.nextGroupId = 3; }],
    ["duplicate ID", copy => { copy.groups!.push({ ...structuredClone(original), ids: [] }); }],
    ["reused ID", copy => { copy.nextGroupId = original.id; }],
    ["invalid name", copy => { copy.groups![0].name = "bad\nname"; }],
    ["invalid color", copy => { copy.groups![0].color = "url(example)"; }],
    ["unbounded line", copy => { copy.groups![0].line = Array(33).fill({ x: 1, y: 1 }); }],
    ["outside map", copy => { copy.groups![0].line = [{ x: WORLD_WIDTH, y: WORLD_HEIGHT }]; }],
    ["sparse line", copy => { copy.groups![0].line = new Array(1); }],
    ["invalid clock", copy => { copy.groups![0].nextUpdate = Infinity; }],
  ];
  for (const [label, mutate] of mutations) {
    const copy = structuredClone(game); mutate(copy);
    assert.equal(validTacticalState(copy), false, label);
  }
});

test("cleanup removes dead, transferred and capitulated memberships before the next save", () => {
  const game = tacticalFixture(), members = [...game.groups![0].ids];
  const groups = game.groups, ids = game.groups![0].ids, unchanged = structuredClone(game.groups);
  for (let step = 0; step < 90; step++) cleanWorldGroups(game);
  assert.equal(game.groups, groups); assert.equal(game.groups![0].ids, ids);
  assert.deepEqual(game.groups, unchanged, "idle cleanup preserves both values and existing arrays");
  game.units.find(unit => unit.id === members[0])!.hp = 0;
  cleanWorldGroups(game);
  assert.deepEqual(game.groups![0].ids, [members[1]]);
  assert.equal(game.groups, groups); assert.equal(game.groups![0].ids, ids);
  game.units = game.units.filter(unit => unit.hp > 0);
  assert.ok(validWorld(game));
  game.units.find(unit => unit.id === members[1])!.country = "france";
  cleanWorldGroups(game); assert.deepEqual(game.groups, []); assert.ok(validWorld(game));
  assert.equal(game.groups, groups);
  Object.defineProperty(game, "units", { get() { throw new Error("Empty groups must not scan the army"); } });
  assert.doesNotThrow(() => cleanWorldGroups(game));
  const fresh = tacticalFixture(); fresh.countries.germany.capitulated = true;
  cleanWorldGroups(fresh); assert.deepEqual(fresh.groups, []);
});

test("treaty schema treats access as directional, rejects duplicate bilateral agreements and preserves expiry until the next tick", () => {
  const game = fixture(); game.elapsed = 20;
  game.treaties = [
    { kind: "access", a: "germany", b: "france", at: 0 },
    { kind: "access", a: "france", b: "germany", at: 0 },
    { kind: "nonaggression", a: "germany", b: "france", at: 0, until: 10 },
  ];
  assert.ok(validWorld(game));
  const resumed = wireCopy(game); tickTreaties(game); tickTreaties(resumed);
  assert.deepEqual(resumed, game); assert.equal(game.treaties.length, 2);
  game.treaties.push({ kind: "alliance", a: "germany", b: "france", at: 20 });
  assert.ok(validWorld(game));
  game.treaties.push({ kind: "alliance", a: "france", b: "germany", at: 20 });
  assert.equal(validTacticalState(game), false);
});

test("offer and treaty schemas reject spoofed countries, duplicate IDs, impossible clocks and excessive state", () => {
  const game = tacticalFixture();
  const mutations: [string, (copy: WorldGame) => void][] = [
    ["unknown sender", copy => { copy.offers![0].from = "__proto__"; }],
    ["self offer", copy => { copy.offers![0].to = copy.offers![0].from; }],
    ["offer ID cursor", copy => { copy.nextOfferId = copy.offers![0].id; }],
    ["duplicate offer", copy => { copy.offers!.push({ ...copy.offers![0] }); }],
    ["duplicate pair", copy => { copy.offers!.push({ ...copy.offers![0], id: 2 }); copy.nextOfferId = 3; }],
    ["past expiry", copy => { copy.offers![0].expires = copy.offers![0].at; }],
    ["future offer", copy => { copy.offers![0].at = copy.elapsed + 1; }],
    ["offer bound", copy => { copy.offers = Array(65).fill(copy.offers![0]); }],
    ["treaty bound", copy => { copy.treaties = Array(513).fill({ kind: "alliance", a: "germany", b: "france", at: 0 }); }],
    ["unknown partner", copy => { copy.treaties = [{ kind: "alliance", a: "germany", b: "missing", at: 0 }]; }],
    ["future treaty", copy => { copy.treaties = [{ kind: "alliance", a: "germany", b: "france", at: copy.elapsed + 1 }]; }],
  ];
  for (const [label, mutate] of mutations) {
    const copy = structuredClone(game); mutate(copy);
    assert.equal(validTacticalState(copy), false, label);
  }
});

test("city metrics record actual ownership changes and a quiet resumed step never counts them again", () => {
  const game = fixture(), city = game.cities.find(item => item.owner === "france")!;
  const before = game.cities.map(item => item.owner);
  city.owner = "germany";
  recordWorldCityChanges(game, before);
  assert.equal(game.countries.germany.capturedCities, 1); assert.equal(game.countries.france.lostCities, 1);
  assert.equal(game.countries.germany.successfulPockets, undefined);
  const saved = wireCopy(game);
  stepWorld(game, .1); stepWorld(saved, .1);
  assert.deepEqual(saved, game);
  assert.equal(game.countries.germany.capturedCities, 1); assert.equal(game.countries.france.lostCities, 1);
});

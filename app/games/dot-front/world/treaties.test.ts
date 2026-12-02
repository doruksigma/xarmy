import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import type { Kind, Point } from "../config";
import { cities, countries, initialOwners } from "./geography";
import type { WorldGame, WorldOfferKind, WorldUnit } from "./types";
import { allied, leaveAlliance, MAX_WORLD_OFFERS, MAX_WORLD_TREATIES, OFFER_SECONDS,
  offerTreaty, passageAllowed, respondTreaty, tickTreaties, treatyBlocksWar, treatyDecision, TREATY_SECONDS } from "./treaties";
import { invalidateWorldVisibility, worldUnitVisible } from "./visibility";
import { declareWar, issueWorldMove, justifyWar, JUSTIFY_SECONDS, stepWorld, warBetween } from "./engine";
import { packWorld, unpackWorld } from "./online-protocol";
import { validWorld } from "./storage";
import type { WorldFlash } from "./types";

function fixture(humans?: string[]): WorldGame {
  return {
    version: 1, id: "world-treaty-fixture", player: "germany", ...(humans ? { humanCountries: humans } : {}),
    elapsed: 0, nextId: 1, seed: 19360101, month: 0, nextAi: 9,
    territory: initialOwners.slice(), revision: 0,
    countries: Object.fromEntries(countries.map(country => [country.id, { id: country.id, money: 0, shortage: 0, artillery: 0, aircraft: 0, losses: 0 }])),
    cities: cities.map(city => ({ id: city.id, name: city.name, x: city.x, y: city.y, home: city.country,
      owner: city.controller, terrain: city.terrain, port: Boolean(city.port), capturing: null, progress: 0, production: 0 })),
    units: [], wars: [], justifications: [], events: [], nextEvent: 1, result: null,
  };
}
function army(game: WorldGame, country: string, count: number, kind: Kind = "light", point?: Point): WorldUnit[] {
  const origin = point ?? game.cities.find(city => city.owner === country)!;
  const result = Array.from({ length: count }, (): WorldUnit => ({ id: game.nextId++, country, kind, hp: units[kind].hp,
    x: origin.x, y: origin.y, cooldown: 0, stance: "manual", order: { mode: "hold" }, path: [], waypoint: 0,
    replan: 0, nextOrder: 0, pocketed: false }));
  game.units.push(...result); return result;
}
function acceptHuman(game: WorldGame, kind: WorldOfferKind, from = "germany", to = "poland") {
  assert.ok(offerTreaty(game, from, to, kind));
  const offer = game.offers!.at(-1)!;
  assert.ok(respondTreaty(game, to, offer.id, true));
}

test("legacy optional diplomacy fields stay absent until a real diplomatic action", () => {
  const game = fixture(), before = structuredClone(game);
  tickTreaties(game);
  assert.equal(allied(game, "germany", "poland"), false);
  assert.equal(treatyBlocksWar(game, "germany", "poland"), false);
  assert.equal(passageAllowed(game, "germany", "poland"), false);
  assert.equal(passageAllowed(game, "germany", "germany"), true);
  assert.deepEqual(game, before);
});

test("AI accepts a useful neighboring alliance and genuinely rejects a distant weak proposal", () => {
  const game = fixture(); army(game, "germany", 6); army(game, "poland", 6); army(game, "japan", 12);
  assert.deepEqual(treatyDecision(game, "germany", "poland", "alliance").accept, true);
  assert.equal(offerTreaty(game, "germany", "poland", "alliance"), true);
  assert.equal(allied(game, "germany", "poland"), true);
  assert.equal(passageAllowed(game, "poland", "germany"), true);
  assert.equal(passageAllowed(game, "germany", "poland"), true);
  assert.match(game.events[0].text, /kabul etti/);
  assert.equal(treatyDecision(game, "germany", "japan", "alliance").accept, false);
  assert.equal(offerTreaty(game, "germany", "japan", "alliance"), true, "a rejected valid request was still processed");
  assert.equal(allied(game, "germany", "japan"), false);
  assert.match(game.events[0].text, /reddetti/);
  assert.equal(game.offers, undefined, "AI replies do not leave a phantom human offer");
});

test("a common enemy creates real alliance and passage incentives", () => {
  const game = fixture(); army(game, "germany", 1); army(game, "japan", 10);
  game.wars = [{ a: "germany", b: "france", at: 0 }, { a: "japan", b: "france", at: 0 }];
  const before = structuredClone(game);
  assert.equal(treatyDecision(game, "germany", "japan", "alliance").accept, true);
  assert.equal(treatyDecision(game, "germany", "japan", "access").accept, true);
  assert.deepEqual(game, before, "decision evaluation is read-only and consumes no random state");
});

test("human proposals remain pending, require their actual recipient, and reject without a treaty", () => {
  const game = fixture(["germany", "poland"]);
  assert.ok(offerTreaty(game, "germany", "poland", "alliance"));
  assert.equal(game.offers?.length, 1); assert.equal(game.nextOfferId, 2);
  assert.equal(allied(game, "germany", "poland"), false);
  assert.equal(respondTreaty(game, "germany", 1, true), false);
  assert.equal(respondTreaty(game, "france", 1, true), false);
  assert.ok(respondTreaty(game, "poland", 1, false));
  assert.equal(game.offers?.length, 0); assert.equal(game.treaties, undefined);
  assert.equal(respondTreaty(game, "poland", 1, true), false, "answered IDs cannot be replayed");
});

test("access requests are directional and never authorize occupation or block declarations", () => {
  const game = fixture(["germany", "poland"]);
  acceptHuman(game, "access");
  assert.deepEqual(game.treaties, [{ kind: "access", a: "poland", b: "germany", at: 0 }]);
  assert.equal(passageAllowed(game, "germany", "poland"), true);
  assert.equal(passageAllowed(game, "poland", "germany"), false);
  assert.equal(treatyBlocksWar(game, "germany", "poland"), false);
  assert.deepEqual(game.territory, initialOwners);
  game.wars.push({ a: "poland", b: "germany", at: 0 });
  assert.equal(passageAllowed(game, "germany", "poland"), false, "permission is not friendly access during war");
});

test("alliances and nonaggression block both directions while invalid or duplicate proposals do nothing", () => {
  const game = fixture(["germany", "poland"]);
  game.justifications = [{ from: "germany", to: "poland", started: 0, readyAt: 30 }, { from: "poland", to: "germany", started: 0, readyAt: 30 }];
  assert.ok(offerTreaty(game, "germany", "poland", "nonaggression"));
  assert.equal(offerTreaty(game, "poland", "germany", "nonaggression"), false);
  assert.ok(respondTreaty(game, "poland", 1, true));
  assert.equal(game.justifications.length, 0);
  assert.ok(treatyBlocksWar(game, "germany", "poland")); assert.ok(treatyBlocksWar(game, "poland", "germany"));
  const before = structuredClone(game);
  for (const [from, to, kind] of [["germany", "poland", "nonaggression"], ["germany", "germany", "alliance"],
    ["missing", "poland", "access"], ["germany", "poland", "peace"], ["germany", "poland", "ceasefire"]] as const)
    assert.equal(offerTreaty(game, from, to, kind), false);
  assert.deepEqual(game, before);
});

for (const kind of ["peace", "ceasefire"] as const) test(`${kind} ends only its war, clears hostile orders/capture and leaves ownership, clocks and economy intact`, () => {
  const game = fixture(["germany", "poland"]), blue = army(game, "germany", 3), red = army(game, "poland", 1)[0], french = army(game, "france", 1)[0];
  game.elapsed = 40;
  game.wars = [{ a: "germany", b: "poland", at: 0 }, { a: "germany", b: "france", at: 0 }];
  game.justifications = [{ from: "poland", to: "germany", started: 20, readyAt: 50 }, { from: "germany", to: "italy", started: 20, readyAt: 50 }];
  blue[0].order = { mode: "attack", target: red.id }; blue[0].path = [{ x: red.x, y: red.y }];
  blue[1].order = { mode: "move", point: { x: red.x, y: red.y } }; blue[1].path = [{ x: red.x, y: red.y }];
  blue[2].order = { mode: "route", points: [{ x: red.x, y: red.y }], next: 0 }; blue[2].path = [{ x: red.x, y: red.y }];
  french.order = { mode: "attack", target: blue[0].id };
  const city = game.cities.find(city => city.owner === "poland")!;
  city.capturing = "germany"; city.progress = 12; city.production = 17;
  const land = game.territory.slice(), money = Object.values(game.countries).map(country => country.money), hp = game.units.map(unit => unit.hp);
  acceptHuman(game, kind);
  assert.deepEqual(game.wars, [{ a: "germany", b: "france", at: 0 }]);
  assert.deepEqual(game.justifications, [{ from: "germany", to: "italy", started: 20, readyAt: 50 }]);
  assert.ok(blue.every(unit => unit.order.mode === "hold" && unit.path.length === 0));
  assert.deepEqual(french.order, { mode: "attack", target: blue[0].id });
  assert.equal(city.owner, "poland"); assert.equal(city.capturing, null); assert.equal(city.progress, 0); assert.equal(city.production, 17);
  assert.deepEqual(game.territory, land); assert.deepEqual(game.units.map(unit => unit.hp), hp);
  assert.deepEqual(Object.values(game.countries).map(country => country.money), money);
  assert.equal(game.treaties![0].kind, kind === "peace" ? "nonaggression" : "ceasefire");
  assert.equal(game.treaties![0].until, 40 + TREATY_SECONDS);
});

test("a winning AI rejects peace, while losses or multiple fronts can make it accept", () => {
  const game = fixture(); army(game, "germany", 1); army(game, "poland", 10);
  game.wars = [{ a: "germany", b: "poland", at: 0 }];
  assert.equal(treatyDecision(game, "germany", "poland", "peace").accept, false);
  game.countries.poland.losses = 7;
  assert.equal(treatyDecision(game, "germany", "poland", "peace").accept, true);
  game.countries.poland.losses = 0;
  game.wars.push({ a: "poland", b: "france", at: 0 });
  assert.equal(treatyDecision(game, "germany", "poland", "ceasefire").accept, true);
});

test("fogged enemy reinforcements never alter an AI diplomatic strength assessment", () => {
  const game = fixture(); game.options = { difficulty: "normal", fog: true };
  army(game, "poland", 10);
  const german = army(game, "germany", 1)[0];
  assert.equal(worldUnitVisible(game, "poland", german), false);
  const decision = treatyDecision(game, "germany", "poland", "alliance");
  const hidden = army(game, "germany", 40, "heavy", german);
  assert.ok(hidden.every(unit => !worldUnitVisible(game, "poland", unit)));
  assert.deepEqual(treatyDecision(game, "germany", "poland", "alliance"), decision);
  game.options.fog = false; invalidateWorldVisibility(game);
  assert.equal(treatyDecision(game, "germany", "poland", "alliance").accept, true);
});

test("ceasefire expiry permits a later declaration but never starts one automatically", () => {
  const game = fixture(["germany", "poland"]); game.wars = [{ a: "germany", b: "poland", at: 0 }];
  acceptHuman(game, "ceasefire");
  game.elapsed = TREATY_SECONDS - .1; tickTreaties(game);
  assert.ok(treatyBlocksWar(game, "germany", "poland"));
  game.elapsed = TREATY_SECONDS; tickTreaties(game);
  assert.equal(treatyBlocksWar(game, "germany", "poland"), false); assert.deepEqual(game.wars, []);
  const count = game.events.length; tickTreaties(game); assert.equal(game.events.length, count, "expiry reports once");
});

for (const elapsed of [30, 39.95, 50]) test(`restored retained ceasefire war stops combat and invasion before expiry cleanup at ${elapsed}s`, () => {
  const game = fixture(["germany", "france"]), paris = game.cities.find(city => city.id === "france-0")!;
  const blue = army(game, "germany", 3, "light", paris), red = army(game, "france", 1, "light", paris)[0];
  game.elapsed = elapsed;
  game.wars = [{ a: "germany", b: "france", at: 0 }];
  game.treaties = [{ kind: "ceasefire", a: "france", b: "germany", at: 20, until: 40 }];
  game.justifications = [{ from: "germany", to: "france", started: 0, readyAt: 30 }];
  blue[0].order = { mode: "attack", target: red.id };
  blue[1].order = { mode: "move", point: { x: paris.x + .5, y: paris.y } };
  blue[2].order = { mode: "route", points: [{ x: paris.x + .5, y: paris.y }], next: 0 };
  red.order = { mode: "attack", target: blue[0].id };
  for (const unit of game.units) unit.path = [{ x: paris.x + .5, y: paris.y }];
  paris.capturing = "germany"; paris.progress = 12;
  assert.ok(validWorld(game), "the old contradictory snapshot remains loadable");
  const restored = unpackWorld(JSON.parse(JSON.stringify(packWorld(game))));
  assert.ok(restored);
  assert.equal(warBetween(restored, "germany", "france"), false, "pre-tick queries must not expose an ended war");
  assert.equal(issueWorldMove(restored, [blue[0].id], { x: paris.x + .75, y: paris.y }), false,
    "a retained war does not authorize a fresh neutral invasion before the first step");
  const territory = restored.territory.slice(), positions = restored.units.map(unit => ({ x: unit.x, y: unit.y, hp: unit.hp }));
  const flashes: WorldFlash[] = [];
  stepWorld(restored, .1, flashes);
  stepWorld(game, .1);
  assert.deepEqual(restored, game, "the same snapshot resumes deterministically through the real engine");
  assert.deepEqual(restored.wars, []); assert.deepEqual(restored.justifications, []);
  assert.equal(flashes.length, 0, "nearby former opponents cannot fire while their border is peaceful");
  assert.deepEqual(restored.territory, territory);
  assert.deepEqual(restored.units.map(unit => ({ x: unit.x, y: unit.y, hp: unit.hp })), positions);
  assert.ok(restored.units.every(unit => unit.order.mode === "hold" && unit.path.length === 0));
  const city = restored.cities.find(city => city.id === paris.id)!;
  assert.equal(city.owner, "france"); assert.equal(city.capturing, null); assert.equal(city.progress, 0);
  restored.elapsed = 50; tickTreaties(restored);
  assert.deepEqual(restored.treaties, []); assert.deepEqual(restored.wars, [], "expiry never resurrects a retained war");
  assert.ok(justifyWar(restored, "france"));
  restored.elapsed += JUSTIFY_SECONDS;
  assert.ok(declareWar(restored, "france"));
  assert.ok(warBetween(restored, "germany", "france"), "a later explicit justified declaration still works");
});

test("a restored expired ceasefire preserves a genuinely later war and its live combat", () => {
  const game = fixture(["germany", "france"]), paris = game.cities.find(city => city.id === "france-0")!;
  const blue = army(game, "germany", 1, "light", paris)[0], red = army(game, "france", 1, "light", paris)[0];
  game.elapsed = 50;
  game.wars = [{ a: "germany", b: "france", at: 40 }];
  game.treaties = [{ kind: "ceasefire", a: "germany", b: "france", at: 20, until: 40 }];
  blue.order = { mode: "attack", target: red.id }; red.order = { mode: "attack", target: blue.id };
  for (const unit of game.units) unit.path = [{ x: paris.x + .5, y: paris.y }];
  const restored = unpackWorld(JSON.parse(JSON.stringify(packWorld(game))));
  assert.ok(restored); assert.ok(warBetween(restored, "germany", "france"));
  const flashes: WorldFlash[] = []; stepWorld(restored, .1, flashes);
  assert.deepEqual(restored.wars, game.wars); assert.deepEqual(restored.treaties, []);
  assert.equal(flashes.length, 2); assert.ok(restored.units.every(unit => unit.hp < units.light.hp));
  assert.ok(restored.units.every(unit => unit.order.mode === "attack"));
});

test("leaving an alliance removes only that alliance and keeps unrelated agreements", () => {
  const game = fixture(["germany", "poland"]);
  acceptHuman(game, "alliance");
  game.treaties!.push({ kind: "nonaggression", a: "germany", b: "poland", at: 0, until: 120 },
    { kind: "alliance", a: "germany", b: "france", at: 0 });
  assert.equal(leaveAlliance(game, "poland", "germany"), true);
  assert.equal(allied(game, "germany", "poland"), false);
  assert.equal(allied(game, "germany", "france"), true);
  assert.equal(treatyBlocksWar(game, "germany", "poland"), true, "separate NAP still applies");
  assert.equal(leaveAlliance(game, "germany", "poland"), false);
});

test("an accepted alliance joins an actual defensive war but never overrides a separate nonaggression promise", () => {
  for (const protectedAggressor of [false, true]) {
    const game = fixture(["germany", "france"]);
    acceptHuman(game, "alliance", "poland", "france");
    if (protectedAggressor) acceptHuman(game, "nonaggression", "germany", "france");
    assert.ok(justifyWar(game, "poland", "germany"));
    game.elapsed = JUSTIFY_SECONDS;
    assert.ok(declareWar(game, "poland", "germany"));
    assert.ok(warBetween(game, "germany", "poland"));
    assert.equal(warBetween(game, "germany", "france"), !protectedAggressor);
    assert.ok(allied(game, "france", "poland"));
    assert.ok(Object.values(game.countries).every(country => country.money === 0));
  }
});

test("accepted military access changes real pathfinding without capturing the host city or territory", () => {
  const game = fixture(["germany", "france"]), paris = game.cities.find(city => city.id === "france-0")!;
  const unit = army(game, "germany", 1, "light", paris)[0];
  const destination = { x: paris.x + .75, y: paris.y };
  assert.equal(issueWorldMove(game, [unit.id], destination), false, "A neutral visit cannot become a fresh march deeper into neutral land");
  acceptHuman(game, "access", "germany", "france");
  assert.ok(issueWorldMove(game, [unit.id], destination));
  assert.ok(unit.path.length > 0);
  const territory = game.territory.slice(), before = { x: unit.x, y: unit.y };
  stepWorld(game, .1);
  assert.ok(Math.hypot(unit.x - before.x, unit.y - before.y) > 0);
  assert.equal(paris.owner, "france"); assert.equal(paris.capturing, null);
  assert.deepEqual(game.territory, territory); assert.deepEqual(game.wars, []);
  assert.equal(passageAllowed(game, "france", "germany"), false);
});

test("expired and capitulated-country offers are cleared and cannot be accepted later", () => {
  const game = fixture(["germany", "poland"]);
  assert.ok(offerTreaty(game, "germany", "poland", "alliance"));
  game.elapsed = OFFER_SECONDS;
  assert.equal(respondTreaty(game, "poland", 1, true), false);
  tickTreaties(game); assert.deepEqual(game.offers, []);
  assert.ok(offerTreaty(game, "germany", "poland", "alliance"));
  game.countries.poland.capitulated = true; tickTreaties(game);
  assert.deepEqual(game.offers, []); assert.equal(respondTreaty(game, "poland", 2, true), false);
});

test("pending AI offers resolve after reload and diplomacy state resumes deterministically", () => {
  const game = fixture(); army(game, "germany", 6); army(game, "poland", 6);
  game.offers = [{ id: 1, from: "germany", to: "poland", kind: "alliance", at: 0, expires: OFFER_SECONDS }]; game.nextOfferId = 2;
  const restored = structuredClone(game);
  tickTreaties(game); tickTreaties(restored);
  assert.equal(allied(game, "germany", "poland"), true);
  assert.deepEqual(game.offers, []); assert.deepEqual(restored, game);
  game.elapsed = restored.elapsed = 120; tickTreaties(game); tickTreaties(restored);
  assert.deepEqual(restored, game);
});

test("pending offers and treaties remain bounded without evicting legitimate existing agreements", () => {
  const game = fixture(["germany", "poland"]);
  const others = countries.filter(country => !["germany", "poland"].includes(country.id) && game.cities.some(city => city.owner === country.id));
  game.offers = others.slice(0, MAX_WORLD_OFFERS).map((country, index) => ({ id: index + 1, from: country.id, to: "poland", kind: "alliance", at: 0, expires: OFFER_SECONDS }));
  game.nextOfferId = MAX_WORLD_OFFERS + 1;
  assert.equal(game.offers.length, MAX_WORLD_OFFERS);
  assert.equal(offerTreaty(game, "germany", "poland", "access"), false);
  assert.equal(game.offers.length, MAX_WORLD_OFFERS);
  game.offers = [];
  game.treaties = [];
  for (let a = 0; a < others.length && game.treaties.length < MAX_WORLD_TREATIES; a++)
    for (let b = a + 1; b < others.length && game.treaties.length < MAX_WORLD_TREATIES; b++)
      game.treaties.push({ kind: "alliance", a: others[a].id, b: others[b].id, at: 0 });
  const before = structuredClone(game.treaties);
  assert.equal(offerTreaty(game, "germany", "poland", "nonaggression"), false);
  assert.deepEqual(game.treaties, before);
});

test("completed campaigns never mutate diplomacy and events stay bounded without spending money", () => {
  const game = fixture(); army(game, "germany", 1); army(game, "japan", 10);
  for (let i = 0; i < 90; i++) offerTreaty(game, "germany", "japan", "alliance");
  assert.equal(game.events.length, 80);
  assert.equal(new Set(game.events.map(entry => entry.id)).size, 80);
  assert.ok(Object.values(game.countries).every(country => country.money === 0));
  game.result = "won";
  const before = structuredClone(game);
  assert.equal(offerTreaty(game, "germany", "poland", "alliance"), false);
  assert.equal(leaveAlliance(game, "germany", "poland"), false);
  assert.equal(respondTreaty(game, "germany", 1, true), false);
  tickTreaties(game); assert.deepEqual(game, before);
});

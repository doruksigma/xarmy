import assert from "node:assert/strict";
import test from "node:test";
import { createWorldGame, declareWar, isHumanCountry, issueWorldMove, issueWorldPlan, justifyWar, JUSTIFY_SECONDS,
  monthlyWars, setWorldStance, stepWorld, summaryWorld, worldHumanCountries, worldLogistics } from "./engine";
import { countryIndexById, nearestLand, ownerAt } from "./geography";
import type { WorldGame } from "./types";

const original = createWorldGame("germany", "human-world-fixture", ["germany", "france"]);
const fixture = () => structuredClone(original);
function advance(game: WorldGame, seconds: number) {
  for (let tick = 0; tick < Math.round(seconds * 10); tick++) stepWorld(game, .1);
}

test("two human countries receive their own supplied armies and metadata cannot alias caller input", () => {
  const ids = ["france", "germany"], game = createWorldGame("germany", "two-human-opening", ids);
  ids[0] = "poland";
  assert.deepEqual(game.humanCountries, ["germany", "france"]); assert.equal(game.player, "germany");
  for (const country of ["germany", "france"]) {
    assert.equal(game.units.filter(unit => unit.country === country).length, 25);
    assert.equal(game.units.filter(unit => unit.country === country && unit.kind === "heavy").length, 5);
    const logistics = worldLogistics(game, country); assert.equal(logistics.used, 30); assert.ok(logistics.capacity >= logistics.used);
    assert.ok(isHumanCountry(game, country));
  }
  const small = createWorldGame("germany", "small-human", ["germany", "vatican"]);
  assert.equal(small.units.filter(unit => unit.country === "vatican").length, 4);
  assert.ok(worldLogistics(small, "vatican").used <= worldLogistics(small, "vatican").capacity);
  for (const bad of [[], ["germany", "germany"], ["france"], ["germany", "missing"], ["germany", "france", "poland"], new Array(1)]) {
    assert.throws(() => createWorldGame("germany", "bad-humans", bad));
  }
});

test("legacy solo creation and explicit single-human metadata retain exactly the same simulation", () => {
  const solo = createWorldGame("germany", "same-solo"), explicit = createWorldGame("germany", "same-solo", ["germany"]);
  assert.equal(Object.hasOwn(solo, "humanCountries"), false); assert.deepEqual(worldHumanCountries(solo), ["germany"]);
  advance(solo, 3); advance(explicit, 3);
  const copy = structuredClone(explicit); delete copy.humanCountries;
  assert.deepEqual(copy, solo);
});

test("both humans and ordinary AI countries produce while peaceful without declaring war", () => {
  const game = fixture(); advance(game, 10);
  for (const country of ["germany", "france", "poland"]) {
    assert.equal(game.units.filter(unit => unit.country === country && unit.kind === "aircraft").length, 1);
    assert.ok(game.cities.filter(city => city.owner === country).every(city => city.production > 9.9));
    assert.ok(game.countries[country].artillery > 9.9);
  }
  assert.deepEqual(game.wars, []);
  assert.deepEqual(game.justifications, []);
});

test("the guest's defense stance is not commandeered into an invasion but explicit attack works", () => {
  const game = fixture(), guest = game.units.find(unit => unit.country === "france")!, host = game.units.find(unit => unit.country === "germany")!;
  const paris = game.cities.find(city => city.id === "france-0")!, berlin = game.cities.find(city => city.id === "germany-0")!;
  Object.assign(guest, nearestLand(paris, new Set([countryIndexById.get("france")!]))!, { stance: "defend", nextOrder: 0 });
  Object.assign(host, nearestLand(berlin, new Set([countryIndexById.get("germany")!]))!, { stance: "manual" });
  game.units = [guest, host]; game.wars = [{ a: "germany", b: "france", at: 0 }];
  const start = { x: guest.x, y: guest.y };
  advance(game, 3.1);
  assert.ok(Math.hypot(guest.x - start.x, guest.y - start.y) > 0, "guest Defend physically deploys toward its own side of the front");
  assert.equal(guest.order.mode, "move");
  if (guest.order.mode !== "move") throw new Error("Missing defensive deployment");
  const defensiveGoal = { ...guest.order.point }, french = countryIndexById.get("france")!;
  assert.equal(ownerAt(game.territory, guest), french);
  assert.equal(ownerAt(game.territory, defensiveGoal), french, "defense destination stays on friendly ground");
  assert.ok(guest.nextOrder > 3.1);
  // Start the next order at the actual legal defensive slot so this regression
  // tests crossing the front rather than waiting for the whole Paris march.
  Object.assign(guest, defensiveGoal, { path: [], waypoint: 0, order: { mode: "hold" } });
  const beforeAttack = game.territory.slice(), attackStart = { x: guest.x, y: guest.y };
  assert.ok(setWorldStance(game, [guest.id], "attack", "france")); advance(game, 8.1);
  assert.ok(Math.hypot(guest.x - attackStart.x, guest.y - attackStart.y) > 0, "guest Attack makes actual engine movement");
  assert.equal(ownerAt(beforeAttack, guest), countryIndexById.get("germany"), "explicit guest Attack crosses the former hostile frontier");
  assert.ok(guest.nextOrder > 3.1);
  assert.equal(host.stance, "manual"); assert.equal(game.player, "germany");
});

test("monthly matchmaking can target either human but never forges either human's declaration", () => {
  const game = fixture(), alive = new Set(["germany", "france", "poland", "italy"]);
  game.cities = game.cities.filter(city => alive.has(city.owner));
  // Exercise human declaration ownership with balanced, eligible opponents;
  // the military planner now rightly rejects a 3-vs-25 suicidal declaration.
  game.units = [...alive].flatMap(country => game.units.filter(unit => unit.country === country && unit.kind === "light").slice(0, 2));
  game.elapsed = 120;
  const wave = monthlyWars(game);
  assert.equal(wave.length, 2); assert.equal(new Set(wave.flatMap(war => [war.a, war.b])).size, 4);
  assert.ok(wave.every(war => !isHumanCountry(game, war.a)));
  assert.deepEqual(new Set(wave.map(war => war.b)), new Set(["germany", "france"]));
});

test("acting country controls its own selection and justification without changing canonical player", () => {
  const game = fixture(), guest = game.units.find(unit => unit.country === "france")!, ai = game.units.find(unit => unit.country === "poland")!;
  const goal = game.cities.find(city => city.id === "france-0")!;
  assert.equal(issueWorldMove(game, [guest.id], goal), false);
  assert.equal(setWorldStance(game, [ai.id], "attack", "poland"), false);
  assert.equal(issueWorldPlan(game, [guest.id], [goal], "poland"), false);
  assert.ok(issueWorldMove(game, [guest.id], goal, "france"));
  assert.equal(justifyWar(game, "poland", "france"), false, "a guest cannot justify a distant non-neighbor war");
  assert.ok(justifyWar(game, "italy", "france")); assert.equal(declareWar(game, "italy"), false);
  assert.equal(justifyWar(game, "germany", "poland"), false);
  game.elapsed = JUSTIFY_SECONDS; assert.ok(declareWar(game, "italy", "france"));
  assert.equal(game.wars[0].a, "france"); assert.equal(game.wars[0].b, "italy"); assert.equal(game.player, "germany");
});

function eliminate(game: WorldGame, country: string) {
  for (const city of game.cities) if (city.owner === country) city.owner = "poland";
  game.units = game.units.filter(unit => unit.country !== country);
}
test("two-human elimination is host-relative, simultaneous elimination draws, and guest summaries invert only wins/losses", () => {
  for (const eliminated of [["germany"], ["france"], ["germany", "france"]]) {
    const game = fixture(); eliminated.forEach(country => eliminate(game, country)); stepWorld(game, .1);
    const expected = eliminated.length === 2 ? "draw" : eliminated[0] === "germany" ? "lost" : "won";
    assert.equal(game.result, expected);
    assert.equal(summaryWorld(game).result, expected);
    assert.equal(summaryWorld(game, new Set(), "france").result, expected === "draw" ? "draw" : expected === "won" ? "lost" : "won");
    assert.equal(game.player, "germany");
  }
  const cityless = fixture(); for (const city of cityless.cities) if (city.owner === "france") city.owner = "germany";
  stepWorld(cityless, .1); assert.equal(cityless.result, null, "living guest armies keep fighting after their final city falls");
  cityless.countries.france.money = 123; cityless.countries.germany.money = 456;
  assert.equal("money" in summaryWorld(cityless, new Set(), "france"), false);
  assert.equal("money" in summaryWorld(cityless), false);
  assert.throws(() => summaryWorld(cityless, new Set(), "missing"));
});

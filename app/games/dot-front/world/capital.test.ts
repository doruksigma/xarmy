import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import type { Kind, Point } from "../config";
import { resolveWorldCapitulations } from "./capitulation";
import { countryAlive, createWorldGame, stepWorld, summaryWorld, warBetween, WORLD_STEP } from "./engine";
import { cellPoint, COLS, countries, countryIndexById, initialOwners, ownerAt, worldCell, worldPath } from "./geography";
import { packWorld, unpackWorld } from "./online-protocol";
import { validWorld } from "./storage";
import type { WorldGame, WorldUnit } from "./types";

const baseline = createWorldGame("france", "capital-capture-tests");
const index = (country: string) => countryIndexById.get(country)!;
const homeland = (country: string) => Array.from(initialOwners.keys()).filter(cell => initialOwners[cell] === index(country));
const capital = (game: WorldGame, country: string) => game.cities.find(city => city.id === countries.find(item => item.id === country)!.capital)!;

function fixture(player = "france"): WorldGame {
  const game = structuredClone(baseline);
  game.player = player; game.units = []; game.nextAi = Number.MAX_SAFE_INTEGER;
  return game;
}
function soldier(game: WorldGame, country: string, point: Point, kind: Kind = "light"): WorldUnit {
  const unit: WorldUnit = { ...point, id: game.nextId++, country, kind, hp: units[kind].hp,
    cooldown: 1000, stance: "manual", order: { mode: "hold" }, path: [], waypoint: 0,
    replan: 0, nextOrder: 0, pocketed: false };
  game.units.push(unit); return unit;
}

test("the actual Berlin and Moscow capital cities trigger full surrender below seventy-percent territorial loss", () => {
  for (const loser of ["germany", "ussr"]) {
    const game = fixture(), home = homeland(loser), city = capital(game, loser);
    game.wars = [{ a: loser, b: "france", at: 0 }];
    const infantry = soldier(game, loser, city), aircraft = soldier(game, loser, city, "aircraft");
    const survivor = soldier(game, "france", capital(game, "france"));
    survivor.order = { mode: "attack", target: infantry.id };
    game.justifications = [{ from: loser, to: "poland", started: 0, readyAt: 30 },
      { from: "poland", to: loser, started: 0, readyAt: 30 }];
    const oldCities = game.cities.filter(item => item.owner === loser && item !== city);
    for (const other of oldCities) { other.production = 19; other.capturing = "france"; other.progress = 3; }
    city.owner = "france";
    assert.ok(home.every(cell => game.territory[cell] === index(loser)), "capital-city ownership, not a fabricated 70% land loss, triggers this rule");
    assert.deepEqual(resolveWorldCapitulations(game), [loser]);
    assert.equal(game.countries[loser].capitulated, true); assert.equal(countryAlive(game, loser), false);
    assert.ok(home.every(cell => game.territory[cell] === index("france")));
    assert.ok(!game.cities.some(item => item.owner === loser));
    assert.ok(oldCities.every(item => item.owner === "france" && item.production === 0 && item.progress === 0 && item.capturing === null));
    assert.equal(infantry.hp, 0); assert.equal(aircraft.hp, 0); assert.equal(infantry.country, loser);
    assert.equal(game.countries[loser].losses, 2); assert.deepEqual(game.units, [survivor]);
    assert.equal(survivor.order.mode, "hold"); assert.equal(warBetween(game, loser, "france"), false);
    assert.deepEqual(game.wars, []); assert.deepEqual(game.justifications, []);
    const completed = structuredClone(game);
    assert.deepEqual(resolveWorldCapitulations(game), []); assert.deepEqual(game, completed, "cleanup cannot duplicate losses or events");
    assert.ok(validWorld(game));
  }
});

test("painting a capital's ground or almost finishing its capture cannot surrender the country", () => {
  const game = fixture(), berlin = capital(game, "germany");
  game.wars = [{ a: "france", b: "germany", at: 0 }];
  game.territory[worldCell(berlin)] = index("france"); game.revision++;
  berlin.capturing = "france"; berlin.progress = 23.99;
  assert.deepEqual(resolveWorldCapitulations(game), []);
  assert.equal(game.countries.germany.capitulated, undefined); assert.equal(berlin.owner, "germany");
  assert.equal(ownerAt(game.territory, berlin), index("france"));
  // The same object and territory revision now acquire a completed city owner.
  // The resolver's settled-state cache must observe that change immediately.
  berlin.owner = "france"; berlin.capturing = null; berlin.progress = 0;
  assert.deepEqual(resolveWorldCapitulations(game), ["germany"]);
});

test("foreign capital ownership during peace or by a neutral country cannot manufacture surrender", () => {
  const game = fixture(), berlin = capital(game, "germany");
  berlin.owner = "france";
  assert.deepEqual(resolveWorldCapitulations(game), []);
  game.wars = [{ a: "germany", b: "poland", at: 0 }];
  assert.deepEqual(resolveWorldCapitulations(game), []);
  assert.equal(game.countries.germany.capitulated, undefined);
  assert.ok(game.cities.some(city => city.owner === "germany"));
});

test("the living capital captor receives remaining land ahead of a larger occupier, whose existing conquests remain intact", () => {
  const game = fixture(), home = homeland("germany"), berlin = capital(game, "germany");
  game.wars = [{ a: "germany", b: "poland", at: 0 }, { a: "germany", b: "france", at: 0 }];
  const polish = home.filter(cell => Math.hypot(cellPoint(cell).x - berlin.x, cellPoint(cell).y - berlin.y) > 2).slice(0, Math.floor(home.length * .45));
  for (const cell of polish) game.territory[cell] = index("poland");
  game.territory[worldCell(berlin)] = index("france"); game.revision++;
  berlin.owner = "france";
  const remaining = home.filter(cell => game.territory[cell] === index("germany"));
  assert.ok(remaining.length > home.length * .5);
  assert.deepEqual(resolveWorldCapitulations(game), ["germany"]);
  assert.ok(remaining.every(cell => game.territory[cell] === index("france")), "capital capture has priority over Poland's larger occupation share");
  assert.ok(polish.every(cell => game.territory[cell] === index("poland")), "third-party occupied land must never be stolen by the surrender transfer");
  assert.equal(berlin.owner, "france"); assert.ok(validWorld(game));
});

test("an older saved campaign with an already captured hostile capital resolves on its next step", () => {
  const game = fixture("germany"), berlin = capital(game, "germany");
  game.wars = [{ a: "germany", b: "france", at: 0 }];
  soldier(game, "germany", berlin); berlin.owner = "france";
  const restored = unpackWorld(JSON.parse(JSON.stringify(packWorld(game)))); assert.ok(restored);
  assert.equal(restored.result, null); assert.equal(restored.countries.germany.capitulated, undefined);
  stepWorld(restored, WORLD_STEP);
  assert.equal(restored.result, "lost"); assert.equal(restored.countries.germany.capitulated, true);
  assert.ok(!restored.cities.some(city => city.owner === "germany"));
  assert.ok(!restored.units.some(unit => unit.country === "germany"));
  assert.deepEqual(restored.wars, []); assert.ok(validWorld(restored));
});

test("a capital captor who also falls passes the surrender to its surviving successor", () => {
  const game = fixture("poland");
  game.wars = [{ a: "germany", b: "france", at: 0 }, { a: "france", b: "poland", at: 0 }];
  capital(game, "germany").owner = "france";
  capital(game, "france").owner = "poland";
  for (const country of ["germany", "france"]) soldier(game, country, capital(game, country));
  assert.deepEqual(new Set(resolveWorldCapitulations(game)), new Set(["germany", "france"]));
  for (const country of ["germany", "france"]) {
    assert.ok(homeland(country).every(cell => game.territory[cell] === index("poland")));
    assert.ok(!game.cities.some(city => city.owner === country));
    assert.ok(!game.units.some(unit => unit.country === country));
    assert.equal(game.countries[country].losses, 1);
  }
  assert.equal(game.countries.poland.capitulated, undefined); assert.deepEqual(game.wars, []);
  assert.ok(validWorld(game));
});

test("capital defeats produce mirrored host and guest results, while simultaneous capital captures draw", () => {
  for (const loser of ["germany", "poland", "both"]) {
    const game = fixture("germany"); game.humanCountries = ["germany", "poland"];
    game.wars = [{ a: "germany", b: "poland", at: 0 }];
    for (const country of ["germany", "poland"]) {
      soldier(game, country, capital(game, country));
      if (loser === country || loser === "both") capital(game, country).owner = country === "germany" ? "poland" : "germany";
    }
    const before = game.nextId;
    stepWorld(game, WORLD_STEP);
    const expected = loser === "both" ? "draw" : loser === "germany" ? "lost" : "won";
    assert.equal(game.result, expected); assert.equal(game.nextId, before, "production cannot rescue a country after its capital has fallen");
    assert.equal(summaryWorld(game, new Set(), "germany").result, expected);
    assert.equal(summaryWorld(game, new Set(), "poland").result, expected === "draw" ? "draw" : expected === "won" ? "lost" : "won");
    assert.deepEqual(game.wars, []);
    const snapshot = unpackWorld(JSON.parse(JSON.stringify(packWorld(game)))); assert.ok(snapshot);
    assert.deepEqual(snapshot, game);
    if (loser === "both") { assert.equal(game.units.length, 0); assert.equal(game.countries.germany.losses, 1); assert.equal(game.countries.poland.losses, 1); }
  }
});

test("a real uncontested Berlin capture takes twenty-four seconds before the entire German country falls", () => {
  const game = fixture(), berlin = capital(game, "germany"), french = index("france"), german = index("germany");
  game.wars = [{ a: "france", b: "germany", at: 0 }];
  const start = homeland("france").map(cellPoint).reduce((best, point) =>
    Math.hypot(point.x - berlin.x, point.y - berlin.y) < Math.hypot(best.x - berlin.x, best.y - berlin.y) ? point : best);
  const path = worldPath(start, berlin, game.territory, new Set([french, german])); assert.ok(path.length);
  // A physically occupied corridor supplies the invader throughout the real
  // capture countdown; an isolated teleport would legitimately be pocketed.
  for (const point of [start, ...path]) {
    const cell = worldCell(point);
    for (const next of [cell, cell % COLS ? cell - 1 : -1, cell % COLS + 1 < COLS ? cell + 1 : -1, cell - COLS, cell + COLS]) {
      if (next >= 0 && next < game.territory.length && [french, german].includes(game.territory[next])) game.territory[next] = french;
    }
  }
  game.revision++;
  const invader = soldier(game, "france", berlin);
  const rear = game.cities.find(city => city.owner === "germany" && Math.hypot(city.x - berlin.x, city.y - berlin.y) > 8)!;
  soldier(game, "germany", rear);
  const tick = () => {
    // Support reinforcement behavior has its own tests; keep this capture
    // scenario isolated from unrelated newly produced automatic bombers.
    for (const country of Object.values(game.countries)) { country.aircraft = 0; country.artillery = 0; }
    stepWorld(game, WORLD_STEP);
  };
  for (let count = 0; count < 239; count++) tick();
  assert.equal(berlin.owner, "germany"); assert.equal(game.countries.germany.capitulated, undefined);
  assert.ok(Math.abs(berlin.progress - 23.9) < 1e-6); assert.ok(game.units.includes(invader));
  tick();
  assert.equal(berlin.owner, "france"); assert.equal(game.countries.germany.capitulated, true);
  assert.ok(homeland("germany").every(cell => game.territory[cell] === french));
  assert.ok(!game.cities.some(city => city.owner === "germany"));
  assert.ok(!game.units.some(unit => unit.country === "germany")); assert.deepEqual(game.wars, []);
  assert.equal(game.events.filter(event => event.kind === "capture" && event.text.includes(berlin.name)).length, 1);
  assert.equal(game.countries.germany.losses, 1); assert.ok(validWorld(game));
});

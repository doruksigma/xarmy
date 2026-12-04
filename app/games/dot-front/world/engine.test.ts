import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import { WORLD_AIRCRAFT_DECAY, worldUnitStats } from "./combat";
import type { Kind, Point } from "../config";
import { createWorldGame, countryAlive, declareWar, issueWorldMove, issueWorldPlan,
  justifyWar, JUSTIFY_SECONDS, MONTH_SECONDS, monthlyWars, setWorldStance, stepWorld,
  summaryWorld, warBetween, worldLogistics, WORLD_STEP } from "./engine";
import { CELL, COLS, ROWS, countries, countryIndexById, data, initialOwners, cellPoint, ownerAt, worldCell, worldPath } from "./geography";
import type { WorldFlash, WorldGame, WorldUnit, WorldWar } from "./types";

const original = createWorldGame("germany", "independent-world-tests");
const countryNumber = (id: string) => countryIndexById.get(id)!;
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function fixture(): WorldGame {
  const game = structuredClone(original);
  game.units = [];
  game.nextAi = Number.MAX_SAFE_INTEGER;
  return game;
}

function army(game: WorldGame, country: string, point: Point, kind: Kind = "light"): WorldUnit {
  const unit: WorldUnit = { ...point, id: game.nextId++, country, kind, hp: worldUnitStats(kind).hp,
    cooldown: 1000, stance: "manual", order: { mode: "hold" }, path: [], waypoint: 0,
    replan: 0, nextOrder: 0, pocketed: false };
  game.units.push(unit);
  return unit;
}

function advance(game: WorldGame, seconds: number) {
  let remaining = seconds;
  while (remaining > 1e-8) {
    const dt = Math.min(WORLD_STEP, remaining);
    stepWorld(game, dt);
    remaining -= dt;
  }
}

function border(a = "germany", b = "poland"): [Point, Point] {
  const ai = countryNumber(a), bi = countryNumber(b);
  for (let cell = 0; cell < initialOwners.length; cell++) {
    if (initialOwners[cell] !== ai) continue;
    for (const next of [cell % COLS + 1 < COLS ? cell + 1 : -1,
      cell % COLS > 0 ? cell - 1 : -1, cell + COLS, cell - COLS]) {
      if (next >= 0 && next < initialOwners.length && initialOwners[next] === bi)
        return [cellPoint(cell), cellPoint(next)];
    }
  }
  throw new Error(`No ${a}/${b} land border in the atlas`);
}

function ownPatch(country = "germany", width = 12, height = 10): Point {
  const owner = countryNumber(country);
  for (let row = 0; row + height < ROWS; row++) for (let col = 0; col + width < COLS; col++) {
    const origin = row * COLS + col;
    if (initialOwners[origin] !== owner) continue;
    let open = true;
    for (let y = 0; y < height && open; y++) for (let x = 0; x < width; x++)
      if (initialOwners[origin + y * COLS + x] !== owner) { open = false; break; }
    if (open) return cellPoint(origin);
  }
  throw new Error(`No clear ${width}×${height} owned patch for ${country}`);
}

function assertWave(wars: readonly WorldWar[], count: number, player: string) {
  assert.equal(wars.length, count);
  assert.equal(new Set(wars.flatMap(war => [war.a, war.b])).size, count * 2,
    "both sides of a monthly wave use distinct countries");
  assert.ok(wars.every(war => war.a !== player && war.a !== war.b), "AI never forges the player's declaration");
  assert.equal(new Set(wars.map(war => [war.a, war.b].sort().join("/"))).size, count);
}

test("1936 starts with the selected Germany, independent country ownership and universal peace", () => {
  assert.equal(original.player, "germany");
  assert.equal(original.elapsed, 0); assert.equal(original.month, 0);
  assert.equal(summaryWorld(original).date, "1 Ocak 1936");
  assert.deepEqual(original.wars, []); assert.deepEqual(original.justifications, []);
  assert.equal(Object.keys(original.countries).length, countries.length);
  const berlin = original.cities.find(city => city.id === "germany-0")!;
  assert.equal(berlin.name, "Berlin"); assert.equal(berlin.owner, "germany");
  assert.equal(ownerAt(original.territory, berlin), countryNumber("germany"));
  assert.ok(original.units.some(unit => unit.country === "germany"));
  assert.ok(original.units.every(unit => ownerAt(original.territory, unit) === countryNumber(unit.country)));
  assert.equal(summaryWorld(original).armyCount, original.units.filter(unit => unit.country === "germany").length);
  for (const country of ["austria", "czechoslovakia", "poland"]) {
    const capital = original.cities.find(city => city.id === `${country}-0`)!;
    assert.equal(capital.owner, country, `${country} is independent of Germany in the opening scenario`);
  }
  assert.throws(() => createWorldGame("not-a-country"));
});

test("campaign occupation is private state and cannot mutate the atlas or another new campaign", () => {
  const first = fixture(), second = fixture(), cell = worldCell(original.cities[0]);
  const before = initialOwners[cell]; first.territory[cell] = countryNumber("germany");
  assert.equal(initialOwners[cell], before); assert.equal(second.territory[cell], before);
  assert.notEqual(first.territory.buffer, second.territory.buffer);
});

test("nearby neutral armies neither fire nor paint across a peaceful border", () => {
  const game = fixture(), [left, right] = border();
  const german = army(game, "germany", left), polish = army(game, "poland", right);
  german.cooldown = polish.cooldown = 0;
  const territory = game.territory.slice(), cityOwners = game.cities.map(city => city.owner), flashes: never[] = [];
  for (let i = 0; i < 10; i++) stepWorld(game, WORLD_STEP, flashes);
  assert.equal(german.hp, units.light.hp); assert.equal(polish.hp, units.light.hp);
  assert.equal(flashes.length, 0); assert.deepEqual(game.territory, territory);
  assert.deepEqual(game.cities.map(city => city.owner), cityOwners); assert.equal(game.revision, 0);
});

test("standing at a neutral city's center cannot start its capture", () => {
  const game = fixture(), city = game.cities.find(item => item.id === "poland-0")!;
  army(game, "germany", city);
  advance(game, 1);
  assert.equal(city.owner, "poland"); assert.equal(city.progress, 0); assert.equal(city.capturing, null);
  assert.equal(ownerAt(game.territory, city), countryNumber("poland"));
});

test("justification takes thirty simulation seconds and readiness alone never declares war", () => {
  const game = fixture();
  assert.equal(declareWar(game, "poland"), false);
  assert.equal(justifyWar(game, "germany"), false); assert.equal(justifyWar(game, "missing"), false);
  assert.equal(justifyWar(game, "poland"), true); assert.equal(justifyWar(game, "poland"), false);
  assert.equal(game.justifications[0].readyAt, JUSTIFY_SECONDS);
  game.elapsed = JUSTIFY_SECONDS - WORLD_STEP * 2;
  stepWorld(game, WORLD_STEP); assert.equal(declareWar(game, "poland"), false);
  stepWorld(game, WORLD_STEP); assert.deepEqual(game.wars, [], "the human chooses whether to declare");
  assert.equal(declareWar(game, "poland"), true);
  assert.equal(warBetween(game, "germany", "poland"), true);
  assert.equal(warBetween(game, "poland", "germany"), true);
  assert.equal(warBetween(game, "germany", "france"), false);
  assert.equal(game.justifications.length, 0); assert.equal(declareWar(game, "poland"), false);
  assert.equal(justifyWar(game, "poland"), false); assert.equal(game.wars.length, 1);
});

test("a justified declaration enables combat only against the declared opponent", () => {
  const game = fixture(), [left, right] = border();
  const german = army(game, "germany", left), polish = army(game, "poland", right);
  const neutral = army(game, "france", { x: left.x, y: left.y + CELL });
  german.cooldown = polish.cooldown = neutral.cooldown = 0;
  assert.equal(justifyWar(game, "poland"), true); game.elapsed = JUSTIFY_SECONDS;
  assert.equal(declareWar(game, "poland"), true); stepWorld(game, WORLD_STEP);
  assert.equal(german.hp, units.light.hp - units.light.damage);
  assert.equal(polish.hp, units.light.hp - units.light.damage);
  assert.equal(neutral.hp, units.light.hp, "a third country is not collateral damage");
  assert.equal(ownerAt(game.territory, right), countryNumber("poland"), "a defender still contests its ground");
  game.units = [german]; Object.assign(german, right); stepWorld(game, WORLD_STEP);
  assert.equal(ownerAt(game.territory, right), countryNumber("germany"), "unopposed physical occupation works after declaration");
});

test("hostile city capture completes at24seconds, transfers logistics and resets the old production clock", () => {
  const game = fixture(), city = game.cities.find(item => item.owner === "poland" && item.id !== "poland-0")!;
  game.wars = [{ a: "germany", b: "poland", at: 0 }]; army(game, "germany", city);
  const capacity = worldLogistics(game, "germany").capacity;
  city.capturing = "germany"; city.progress = 23.8; city.production = 17;
  stepWorld(game, WORLD_STEP); assert.equal(city.owner, "poland");
  stepWorld(game, WORLD_STEP); assert.equal(city.owner, "germany"); assert.equal(city.home, "poland");
  assert.equal(city.capturing, null); assert.equal(city.progress, 0); assert.equal(city.production, 0);
  assert.equal(worldLogistics(game, "germany").capacity, capacity + 5);
  assert.equal(game.events.filter(event => event.kind === "capture").length, 1);
});

test("a defender contests city capture and an abandoned attack resets its unfinished progress", () => {
  const game = fixture(), city = game.cities.find(item => item.id === "poland-0")!;
  game.wars = [{ a: "germany", b: "poland", at: 0 }];
  const attacker = army(game, "germany", city); army(game, "poland", city);
  city.capturing = "germany"; city.progress = 10;
  stepWorld(game, WORLD_STEP); assert.equal(city.progress, 10);
  game.units = [attacker]; stepWorld(game, WORLD_STEP); assert.ok(Math.abs(city.progress - 10.1) < 1e-8);
  game.units = []; stepWorld(game, WORLD_STEP); assert.equal(city.progress, 0); assert.equal(city.capturing, null);
});

test("equally contested ground keeps its prior owner regardless of the unit array's order", () => {
  const first = fixture(), berlin = first.cities.find(city => city.id === "germany-0")!;
  army(first, "germany", berlin); army(first, "denmark", berlin);
  first.wars = [{ a: "germany", b: "denmark", at: 0 }];
  const second = structuredClone(first); second.units.reverse();
  stepWorld(first, WORLD_STEP); stepWorld(second, WORLD_STEP);
  assert.equal(ownerAt(first.territory, berlin), countryNumber("germany"));
  assert.equal(ownerAt(second.territory, berlin), countryNumber("germany"));
  assert.deepEqual(first.territory, second.territory, "iteration order cannot decide which country wins a contested cell");
});

test("an AI country attacks surviving enemy cities even when that enemy has no armies", () => {
  const game = fixture(), berlin = game.cities.find(city => city.id === "germany-0")!;
  const invader = army(game, "denmark", { x: berlin.x + 3, y: berlin.y });
  invader.stance = "defend"; game.nextAi = 0; game.wars = [{ a: "denmark", b: "germany", at: 0 }];
  // This is a real advancing Danish corridor, not an isolated soldier
  // teleported into Berlin that should legitimately die to encirclement.
  const [home] = border("denmark", "germany"), danish = countryNumber("denmark"), german = countryNumber("germany");
  const route = worldPath(home, invader, game.territory, new Set([danish, german]));
  assert.ok(route.length);
  for (const guide of [home, ...route]) {
    const cell = worldCell(guide);
    for (const index of [cell, cell % COLS ? cell - 1 : -1, cell % COLS + 1 < COLS ? cell + 1 : -1, cell - COLS, cell + COLS]) {
      if (index >= 0 && index < game.territory.length && [danish, german].includes(game.territory[index])) game.territory[index] = danish;
    }
  }
  game.revision++;
  const before = { x: invader.x, y: invader.y }; advance(game, 5);
  assert.ok(dist(invader, before) > .1, "having no enemy army must not stop the invasion of its remaining cities");
  assert.ok(game.units.some(unit => unit.id === invader.id), "the supplied advancing army remains alive");
  assert.equal(invader.order.mode, "move");
});

test("a city's lost local ground cannot teleport its ready recruit to a distant national possession", () => {
  const game = fixture(), city = game.cities.find(item => item.id === "uk-global-gibraltar")!;
  const anchor = data.cityAnchors.find(item => item.city === city.id)!;
  assert.ok(anchor); city.production = 59.95;
  game.wars = [{ a: "uk", b: "spain", at: 0 }]; game.territory[anchor.cell] = countryNumber("spain");
  const before = game.nextId; stepWorld(game, WORLD_STEP);
  assert.equal(game.units.filter(unit => unit.id >= before && unit.country === "uk").length, 0);
  assert.equal(city.production, 60, "the local recruit waits rather than appearing across the sea");
});

test("no monthly war begins at startup or before the120-second boundary", () => {
  const game = fixture();
  stepWorld(game, WORLD_STEP); assert.deepEqual(game.wars, []);
  game.elapsed = MONTH_SECONDS - WORLD_STEP * 2;
  stepWorld(game, WORLD_STEP); assert.deepEqual(game.wars, []); assert.equal(game.month, 0);
  stepWorld(game, WORLD_STEP); assertWave(game.wars, 10, game.player); assert.equal(game.month, 1);
  const wars = structuredClone(game.wars), seed = game.seed;
  advance(game, 1); assert.deepEqual(game.wars, wars); assert.equal(game.seed, seed);
});

test("monthly wars are deterministic, never repeat an existing pair, and use twenty distinct participants", () => {
  const first = fixture(), second = fixture();
  const already = { a: "germany", b: "poland", at: 0 };
  first.wars.push(already); second.wars.push({ ...already });
  first.elapsed = second.elapsed = MONTH_SECONDS;
  const a = monthlyWars(first), b = monthlyWars(second);
  assertWave(a, 10, first.player); assert.deepEqual(a, b); assert.equal(first.seed, second.seed);
  assert.deepEqual(first.events, second.events);
  assert.ok(a.every(war => !([war.a, war.b].includes("germany") && [war.a, war.b].includes("poland"))));
  assert.equal(first.wars.length, 11);
});

test("monthly diplomacy reports fewer wars honestly when fewer independent countries remain", () => {
  const game = fixture(), alive = new Set(["germany", "france", "poland", "italy", "austria", "turkey"]);
  game.cities = game.cities.filter(city => alive.has(city.owner));
  const wave = monthlyWars(game); assertWave(wave, 3, game.player);
  assert.match(game.events[0].text, /3 ayrı ülke çifti/);
  const ids = [...alive]; game.wars = [];
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) game.wars.push({ a: ids[i], b: ids[j], at: 0 });
  const count = game.wars.length; assert.deepEqual(monthlyWars(game), []); assert.equal(game.wars.length, count);
  assert.match(game.events[0].text, /0 ayrı ülke çifti/);
});

test("monthly matching does not waste an available second pair after choosing a popular first neighbor", () => {
  const game = fixture(), alive = ["germany", "france", "poland", "italy"];
  game.cities = game.cities.filter(city => alive.includes(city.owner));
  const available = new Set(["france/germany", "germany/poland", "france/italy"]);
  for (let i = 0; i < alive.length; i++) for (let j = i + 1; j < alive.length; j++) {
    if (!available.has([alive[i], alive[j]].sort().join("/"))) game.wars.push({ a: alive[i], b: alive[j], at: 0 });
  }
  // This deterministic ordering first prefers France/Germany. Keeping that
  // greedy edge would strand Poland and Italy, which are already at war.
  // Germany/Poland plus France/Italy can instead engage all four countries.
  game.seed = 97;
  assertWave(monthlyWars(game), 2, game.player);
});

test("the1936 calendar and war month agree after120 actual fixed simulation steps worth of seconds", () => {
  const game = fixture(); advance(game, MONTH_SECONDS);
  assert.equal(game.month, 1); assert.equal(summaryWorld(game).month, 1);
  assert.equal(summaryWorld(game).date, "1 Şubat 1936"); assertWave(game.wars, 10, game.player);
});

test("invalid, zero and accumulated background time do not advance the world", () => {
  const game = fixture(); assert.equal(justifyWar(game, "poland"), true);
  const before = structuredClone(game);
  for (const dt of [0, -WORLD_STEP, NaN, Infinity, 30, 120]) stepWorld(game, dt);
  assert.deepEqual(game, before);
});

test("commands cannot control foreign formations or send ground troops deep into a neutral country", () => {
  const game = fixture(), home = game.cities.find(city => city.id === "germany-0")!;
  const target = game.cities.find(city => city.id === "poland-0")!;
  const own = army(game, "germany", home), foreign = army(game, "poland", target);
  const before = structuredClone(game.units);
  assert.equal(issueWorldMove(game, [foreign.id], home), false);
  assert.equal(issueWorldMove(game, [own.id, foreign.id], home), false);
  assert.equal(issueWorldMove(game, [own.id], target), false);
  assert.deepEqual(game.units, before);
  assert.equal(setWorldStance(game, [foreign.id], "attack"), false);
});

test("an offensive arrow joins ahead of each army and assigns distinct perpendicular objectives", () => {
  const game = fixture(), origin = ownPatch(), center = { x: origin.x + 2, y: origin.y + 2 };
  const group = [-1.5, 0, 1.5].map(offset => army(game, "germany", { x: center.x, y: center.y + offset }));
  const axis = [{ x: origin.x, y: center.y }, { x: origin.x + 3, y: center.y }, { x: origin.x + 5, y: center.y }];
  assert.equal(issueWorldPlan(game, group.map(unit => unit.id), axis), true);
  const objectives = group.map(unit => unit.order.mode === "route" ? unit.order.points.at(-1)! : null);
  assert.ok(objectives.every(point => point && Math.abs(point.x - axis[2].x) < 1e-8));
  assert.equal(new Set(objectives.map(point => point!.y)).size, group.length);
  assert.ok(Math.max(...objectives.map(point => point!.y)) - Math.min(...objectives.map(point => point!.y)) > 2);
  advance(game, .5);
  assert.ok(group.every(unit => unit.x > center.x), "the drawn tail is behind the army; nobody walks back to it");
  assert.deepEqual(game.wars, [], "planning within your own country does not invent a war");
});

test("finished and blocked offensive plans retain bounded resumable route indices", () => {
  const game = fixture(), origin = ownPatch(), unit = army(game, "germany", { x: origin.x + 2, y: origin.y + 2 });
  const end = { x: unit.x + .5, y: unit.y };
  assert.equal(issueWorldPlan(game, [unit.id], [{ x: unit.x - 1, y: unit.y }, end]), true);
  advance(game, 5); assert.ok(dist(unit, end) < .2);
  assert.ok(unit.order.mode !== "route" || unit.order.next <= unit.order.points.length,
    "a finished plan must remain valid for saving and cannot increment forever");
  const neutral = game.cities.find(city => city.id === "poland-0")!;
  issueWorldPlan(game, [unit.id], [neutral]); advance(game, 1);
  assert.ok(unit.order.mode !== "route" || unit.order.next <= unit.order.points.length,
    "an unreachable neutral plan cannot produce an invalid saved order");
});

test("hold cancels one selected offensive lane without replacing its companions' plans", () => {
  const game = fixture(), origin = ownPatch();
  const group = [0, 1.5].map(offset => army(game, "germany", { x: origin.x + 2, y: origin.y + 1 + offset }));
  assert.equal(issueWorldPlan(game, group.map(unit => unit.id), [{ x: origin.x, y: origin.y + 2 }, { x: origin.x + 5, y: origin.y + 2 }]), true);
  const other = structuredClone(group[1].order), point = { x: group[0].x, y: group[0].y };
  assert.equal(setWorldStance(game, [group[0].id], "hold"), true); advance(game, .5);
  assert.deepEqual(group[0].order, { mode: "hold" }); assert.equal(group[0].stance, "manual");
  assert.equal(group[0].x, point.x); assert.equal(group[0].y, point.y);
  assert.deepEqual(group[1].order, other); assert.ok(group[1].x > point.x);
});

test("aircraft retain natural decay and logistics without money changes", () => {
  const game = fixture(), city = game.cities.find(item => item.id === "germany-0")!;
  const plane = army(game, "germany", city, "aircraft"), money = game.countries.germany.money;
  const logistics = worldLogistics(game, "germany"); assert.equal(logistics.used, 3);
  assert.equal(logistics.capacity, game.cities.filter(item => item.owner === "germany").length * 5);
  advance(game, 1); assert.ok(Math.abs(plane.hp - (worldUnitStats("aircraft").hp - WORLD_AIRCRAFT_DECAY)) < 1e-8);
  assert.equal(game.countries.germany.money, money);
});

test("one aircraft bombardment kills at most two enemy ground formations and later sorties can attack again", () => {
  const game = fixture(), patch = ownPatch("poland"), center = { x: patch.x + 2, y: patch.y + 2 };
  game.wars = [{ a: "germany", b: "poland", at: 0 }];
  const plane = army(game, "germany", { x: center.x - 1, y: center.y }, "aircraft");
  plane.cooldown = 0;
  const targets = [[0, -.5], [0, 0], [0, .5], [.5, 0]].map(([x, y]) => {
    const target = army(game, "poland", { x: center.x + x, y: center.y + y });
    target.hp = 1; return target;
  });
  const ally = army(game, "germany", center), neutral = army(game, "france", center);
  ally.hp = neutral.hp = 1;
  const enemyPlane = army(game, "poland", center, "aircraft");
  const remote = army(game, "poland", { x: patch.x + 5, y: patch.y + 2 });
  const effects: WorldFlash[] = [];
  stepWorld(game, WORLD_STEP, effects);
  assert.equal(targets.filter(unit => !game.units.includes(unit)).length, 2);
  assert.equal(targets.filter(unit => unit.hp === 1).length, 2, "the other clustered targets take no splash damage");
  assert.equal(game.countries.poland.losses, 2);
  assert.equal(effects.filter(effect => effect.kind === "aircraft" && effect.country === "germany").length, 2);
  assert.equal(ally.hp, 1); assert.equal(neutral.hp, 1); assert.equal(remote.hp, units.light.hp);
  assert.ok(Math.abs(enemyPlane.hp - (worldUnitStats("aircraft").hp - WORLD_AIRCRAFT_DECAY * WORLD_STEP)) < 1e-8,
    "enemy aircraft lose only natural sortie health, never bomb damage");
  assert.equal(plane.cooldown, worldUnitStats("aircraft").cooldown);

  // Return the ground observer to its own country so the wait tests only the
  // aircraft cooldown, without creating an unrelated isolated land pocket.
  Object.assign(ally, { x: original.cities.find(city => city.id === "germany-0")!.x,
    y: original.cities.find(city => city.id === "germany-0")!.y });
  advance(game, worldUnitStats("aircraft").cooldown - WORLD_STEP);
  assert.equal(game.countries.poland.losses, 2, "a third formation cannot die during the same bombardment's cooldown");
  assert.equal(targets.filter(unit => unit.hp === 1).length, 2);
  const later: WorldFlash[] = [];
  stepWorld(game, WORLD_STEP, later); stepWorld(game, WORLD_STEP, later);
  assert.equal(game.countries.poland.losses, 4, "the two-target limit is per bombardment, not a lifetime kill cap");
  assert.ok(targets.every(unit => !game.units.includes(unit)));
  assert.equal(later.filter(effect => effect.kind === "aircraft" && effect.country === "germany").length, 2);
  assert.equal(ally.hp, 1); assert.equal(neutral.hp, 1); assert.equal(remote.hp, units.light.hp);
});

test("losing every city is survivable while one army lives; losing the final army ends the campaign", () => {
  const game = fixture(), point = game.cities.find(city => city.id === "germany-0")!;
  const survivor = army(game, "germany", point);
  game.cities = game.cities.filter(city => city.owner !== "germany");
  assert.equal(countryAlive(game, "germany"), true); stepWorld(game, WORLD_STEP); assert.equal(game.result, null);
  survivor.hp = 0; stepWorld(game, WORLD_STEP);
  assert.equal(countryAlive(game, "germany"), false); assert.equal(game.result, "lost");
  const elapsed = game.elapsed; stepWorld(game, WORLD_STEP); assert.equal(game.elapsed, elapsed);
  assert.equal(game.countries.germany.losses, 1, "the final casualty is counted once");
});

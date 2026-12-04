import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { createWorldGame, stepWorld } from "./engine";
import { cities, countries, countryIndexById, initialOwners, cellPoint, nearestLand, WORLD_HEIGHT, WORLD_WIDTH } from "./geography";
import { loadWorld, saveWorld, validWorld } from "./storage";
import type { WorldGame } from "./types";
import { MAX_COUNTRY_UNITS, MAX_WORLD_UNITS } from "./limits";
import { coastalAccess } from "./naval-geography";
import { worldUnitStats } from "./combat";

const DATABASE = "xarmy:dot-front:world-1936";
const baseline = createWorldGame("germany", "world-storage-fixture");
const fixture = () => structuredClone(baseline);
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

function navalFixture() {
  const game = fixture(), city = game.cities.find(city => city.port && coastalAccess(city))!;
  const coast = coastalAccess(city)!;
  const unit = game.units.find(unit => unit.kind !== "aircraft")!;
  unit.transport = { phase: "sea", cityId: city.id, coast: coast.land, berth: coast.water, target: coast.water };
  Object.assign(unit, coast.water); unit.path = [coast.water]; unit.waypoint = 0; unit.order = { mode: "move", point: coast.water };
  return { game, unit, coast };
}

test("naval saves retain each transit phase and reject forged or aircraft transports", () => {
  const { game, unit, coast } = navalFixture();
  assert.ok(validWorld(game));
  Object.assign(unit, coast.land); assert.ok(validWorld(game), "boarding may begin at the immediately adjoining shore");
  unit.transport!.phase = "coast"; unit.path = [coast.land]; assert.ok(validWorld(game));
  unit.transport!.phase = "city"; assert.ok(validWorld(game));
  unit.transport!.phase = "land"; unit.transport!.landing = coast.land; unit.transport!.landingBerth = coast.water;
  Object.assign(unit, coast.water); assert.ok(validWorld(game), "disembarking crosses one shoreline edge");
  unit.transport!.phase = "afloat"; unit.path = []; unit.waypoint = 0; unit.order = { mode: "hold" };
  assert.ok(validWorld(game));
  const sound = structuredClone(game);
  const corruptions = [
    (u: typeof unit) => { u.kind = "aircraft"; u.hp = 10; u.entrenching = false; u.entrenchment = 0; },
    (u: typeof unit) => { delete u.transport; },
    (u: typeof unit) => { u.transport!.cityId = "missing-city"; },
    (u: typeof unit) => { u.transport!.berth = coast.land; },
    (u: typeof unit) => { u.transport!.coast = coast.water; },
    (u: typeof unit) => { delete u.transport!.landingBerth; },
    (u: typeof unit) => { u.pocketed = true; },
    (u: typeof unit) => { u.path = [coast.land]; },
    (u: typeof unit) => { Object.assign(u.transport!, { futureField: true }); },
  ];
  for (const corrupt of corruptions) {
    const bad = structuredClone(sound); corrupt(bad.units.find(value => value.id === unit.id)!); assert.equal(validWorld(bad), false);
  }
});

test("the 600-army cap is per country and larger valid worlds remain saveable without changing legacy state", () => {
  const game = fixture(), own = game.units.find(unit => unit.country === "germany")!, other = game.units.find(unit => unit.country === "france")!;
  game.units = [own, other].flatMap((source, country) => Array.from({ length: MAX_COUNTRY_UNITS }, (_, index) =>
    ({ ...structuredClone(source), id: country * MAX_COUNTRY_UNITS + index + 1 })));
  game.nextId = game.units.length + 1;
  assert.equal(MAX_WORLD_UNITS, countries.length * MAX_COUNTRY_UNITS);
  assert.ok(validWorld(game), "two countries can each retain600 armies, despite a world total above600");
  game.units.push({ ...structuredClone(own), id: game.nextId++ });
  assert.equal(validWorld(game), false, "a601st army in one country is invalid even when total world capacity remains");
  assert.ok(validWorld(fixture()), "legacy campaigns preserve their existing save format");
});
function replaceGlobal(context: TestContext, name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  context.after(() => previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name));
}

function database(options: { holdFirstWrite?: boolean; failWrites?: number[]; stallTransactions?: boolean } = {}) {
  const entries = new Map<IDBValidKey, unknown>(), names: string[] = [], versions: number[] = [];
  const history: unknown[] = [], held: (() => void)[] = [];
  let closed = 0, aborted = 0, writes = 0, storeCreated = false;
  const db = {
    objectStoreNames: { contains: (name: string) => name === "data" && storeCreated },
    createObjectStore(name: string) { assert.equal(name, "data"); storeCreated = true; },
    close() { closed++; },
    transaction(name: string, mode: string) {
      assert.equal(name, "data"); assert.ok(mode === "readonly" || mode === "readwrite");
      let stopped = false;
      const tx = {
        error: null as unknown, oncomplete: null as (() => void) | null,
        onerror: null as (() => void) | null, onabort: null as (() => void) | null,
        abort() { if (stopped) return; stopped = true; aborted++; tx.onabort?.(); },
        objectStore(store: string) {
          assert.equal(store, "data");
          const perform = (action: () => unknown, writing: boolean) => {
            const request = { result: undefined as unknown, error: null as unknown, onerror: null as (() => void) | null };
            const write = writing ? ++writes : 0;
            const complete = () => {
              if (stopped) return;
              if (write && options.failWrites?.includes(write)) {
                request.error = tx.error = new DOMException("Storage full", "QuotaExceededError"); request.onerror?.(); return;
              }
              request.result = action(); stopped = true; tx.oncomplete?.();
            };
            if (options.stallTransactions || options.holdFirstWrite && write === 1) held.push(complete);
            else queueMicrotask(complete);
            return request;
          };
          return {
            get: (key: IDBValidKey) => perform(() => structuredClone(entries.get(key)), false),
            put: (value: unknown, key: IDBValidKey) => perform(() => {
              const copy = structuredClone(value); entries.set(key, copy); history.push(copy); return key;
            }, true),
          };
        },
      };
      return tx;
    },
  };
  const factory = {
    open(name: string, version: number) {
      names.push(name); versions.push(version);
      const request = { result: db, transaction: null, onsuccess: null as (() => void) | null, onupgradeneeded: null as (() => void) | null };
      queueMicrotask(() => { if (!storeCreated) request.onupgradeneeded?.(); request.onsuccess?.(); });
      return request;
    },
  };
  return { entries, names, versions, history, held, factory, get closed() { return closed; }, get aborted() { return aborted; } };
}

test("world saves keep the 92 countries and 909 cities in a separate typed-array database", async context => {
  const db = database(); replaceGlobal(context, "indexedDB", db.factory);
  assert.equal(await loadWorld(), null);
  const game = fixture(); assert.ok(validWorld(game));
  assert.equal(Object.keys(game.countries).length, 92); assert.equal(game.cities.length, 909);
  assert.equal(game.territory.length, 712800); assert.equal(game.territory.byteLength, 1_425_600);
  await saveWorld(game);
  const saved = db.entries.get("current") as WorldGame;
  assert.ok(saved.territory instanceof Uint16Array); assert.deepEqual(saved, game);
  const restored = await loadWorld(); assert.deepEqual(restored, game);
  assert.notEqual(restored!.territory.buffer, game.territory.buffer);
  assert.equal(db.names.includes("xarmy:dot-front:matches"), false, "classic bot slots are never opened");
  assert.ok(db.names.every(name => name === DATABASE)); assert.ok(db.versions.every(version => version === 1));
  assert.equal(db.closed, 3);
});

test("saving and continuing at sea preserves the complete route and legacy aircraft health migrates only once", async context => {
  const db = database(); replaceGlobal(context, "indexedDB", db.factory);
  const { game } = navalFixture(); game.aircraftBalance = 1;
  await saveWorld(game); assert.deepEqual(await loadWorld(), game);
  const legacy = fixture(); delete legacy.aircraftBalance;
  const plane = legacy.units[0]; plane.kind = "aircraft"; plane.hp = 10; plane.entrenching = false; plane.entrenchment = 0;
  assert.ok(validWorld(legacy)); db.entries.set("current", structuredClone(legacy));
  const loaded = await loadWorld(); assert.ok(loaded); assert.equal(loaded.aircraftBalance, 1); assert.equal(loaded.units[0].hp, 3);
  assert.equal((db.entries.get("current") as WorldGame).units[0].hp, 10, "reading does not mutate the stored legacy bytes");
  await saveWorld(loaded); assert.equal((await loadWorld())!.units[0].hp, 3);
  loaded.units[0].hp = 31; assert.equal(validWorld(loaded), false);
  Object.assign(loaded, { aircraftBalance: 2 }); assert.equal(validWorld(loaded), false);
});

test("optional human countries preserve legacy saves and round-trip two-human authority and draw results", async context => {
  const db = database(); replaceGlobal(context, "indexedDB", db.factory);
  const legacy = fixture(); assert.equal(Object.hasOwn(legacy, "humanCountries"), false); assert.ok(validWorld(legacy));
  const game = createWorldGame("germany", "two-human-save", ["germany", "france"]);
  assert.ok(validWorld(game)); await saveWorld(game);
  const restored = await loadWorld(); assert.ok(restored); assert.deepEqual(restored, game);
  for (let tick = 0; tick < 20; tick++) { stepWorld(game, .1); stepWorld(restored, .1); }
  assert.deepEqual(restored, game);
  game.result = "draw"; assert.ok(validWorld(game)); await saveWorld(game); assert.deepEqual(await loadWorld(), game);
  legacy.result = "draw"; assert.equal(validWorld(legacy), false, "legacy solo campaigns do not acquire an unrelated draw result");
  for (const malformed of [undefined, null, [], ["germany", "germany"], ["france"], ["germany", "missing"], ["germany", "france", "poland"], new Array(1)]) {
    const bad = fixture(); Object.assign(bad, { humanCountries: malformed }); assert.equal(validWorld(bad), false);
  }
});

test("queued saves snapshot immediately, commit in call order and load the most recent complete state", async context => {
  const db = database({ holdFirstWrite: true }); replaceGlobal(context, "indexedDB", db.factory);
  const game = fixture(); game.countries.germany.money = 123;
  const first = saveWorld(game);
  game.countries.germany.money = 456; const second = saveWorld(game);
  game.countries.germany.money = 789;
  const reading = loadWorld(); await flush();
  assert.equal(db.names.length, 1, "later writes and reads wait behind the outstanding transaction");
  assert.equal(db.held.length, 1); db.held[0]();
  await Promise.all([first, second]); const restored = await reading; assert.ok(restored);
  assert.equal((db.history[0] as WorldGame).countries.germany.money, 123);
  assert.equal((db.history[1] as WorldGame).countries.germany.money, 456);
  assert.equal(restored.countries.germany.money, 456);
  restored.countries.germany.money = 0; restored.territory.fill(0);
  assert.equal((await loadWorld())!.countries.germany.money, 456);
  assert.ok(validWorld(await loadWorld()), "mutating a loaded clone cannot corrupt the committed record");
});

test("armies, route plans, diplomacy, occupation and exact clocks resume deterministically across a month boundary", async context => {
  const db = database(); replaceGlobal(context, "indexedDB", db.factory);
  const game = fixture(); game.elapsed = 119.9; game.nextAi = 150;
  game.wars = [{ a: "germany", b: "france", at: 50 }];
  game.justifications = [{ from: "germany", to: "poland", started: 100, readyAt: 130 }];
  game.countries.germany = { ...game.countries.germany, money: 12.25, shortage: 2.5, artillery: 59.9, aircraft: 9.9, losses: 3 };
  const city = game.cities.find(city => city.owner === "germany")!;
  city.capturing = "france"; city.progress = 13.25; city.production = 59.9;
  const ownedCell = game.territory.findIndex(owner => owner === countryIndexById.get("germany"));
  game.territory[ownedCell] = countryIndexById.get("france")!; game.revision = 7;
  const land = nearestLand({ x: 290.1, y: 71.46 }, new Set([countryIndexById.get("germany")!]))!;
  const unit = game.units.find(unit => unit.country === "germany")!;
  Object.assign(unit, land, { stance: "manual", hp: 21.25, cooldown: 2.75, path: [{ ...land }], waypoint: 0,
    order: { mode: "route", points: [{ ...land }], next: 0,
      plan: { axis: [{ ...land }], width: 8, offset: -4, depth: 1.4 } } });
  game.units.push({ ...structuredClone(unit), id: game.nextId++, kind: "aircraft", hp: 16.65, x: .25, y: .25,
    path: [], waypoint: 0, order: { mode: "hold" } });
  assert.ok(validWorld(game));
  await saveWorld(game); const restored = await loadWorld(); assert.ok(restored);
  assert.deepEqual(restored, game);
  for (let i = 0; i < 20; i++) { stepWorld(game, .1); stepWorld(restored, .1); }
  assert.deepEqual(restored, game); assert.equal(game.month, 1);
  assert.ok(validWorld(restored));
  await saveWorld(restored); assert.deepEqual(await loadWorld(), restored);
});

test("schema, atlas identities, budgets and clock corruption are rejected without erasing the original record", async context => {
  const db = database(); replaceGlobal(context, "indexedDB", db.factory);
  const corruptions: ((game: WorldGame) => void)[] = [
    game => { Object.assign(game, { version: 2 }); }, game => { game.player = "missing"; },
    game => { game.elapsed = Infinity; }, game => { game.month = 1; }, game => { game.seed = 0x100000000; },
    game => { game.nextAi = NaN; }, game => { game.nextId = 0; }, game => { game.revision = -1; },
    game => { Object.assign(game, { result: "draw" }); }, game => { delete game.countries.germany; },
    game => { game.countries.extra = { ...game.countries.germany, id: "extra" }; },
    game => { game.countries.germany.id = "france"; }, game => { game.countries.germany.money = -1; },
    game => { game.countries.germany.money = NaN; }, game => { game.countries.germany.shortage = 1; },
    game => { game.countries.germany.losses = .5; }, game => { game.countries.germany.aircraft = 10.01; },
    game => { game.countries.germany.artillery = 60.01; }, game => { game.cities.pop(); },
    game => { game.cities[1] = structuredClone(game.cities[0]); }, game => { game.cities[0].x += .001; },
    game => { game.cities[0].home = "france"; }, game => { game.cities[0].name = "Changed"; },
    game => { game.cities[0].terrain = "changed"; }, game => { game.cities[0].port = !game.cities[0].port; },
    game => { game.cities[0].owner = "missing"; }, game => { game.cities[0].production = 60.01; },
    game => { game.cities[0].progress = 24.01; }, game => { game.cities[0].capturing = "missing"; },
  ];
  for (const corrupt of corruptions) { const game = fixture(); corrupt(game); assert.equal(validWorld(game), false); }
  const invalid = { ...fixture(), version: 5 }; db.entries.set("current", invalid);
  await assert.rejects(loadWorld(), /bozuk|uyumsuz/);
  assert.deepEqual(db.entries.get("current"), invalid);
  await assert.rejects(saveWorld(invalid as never), /geçersiz/);
  assert.deepEqual(db.entries.get("current"), invalid, "invalid saves do not overwrite older data");
  db.entries.set("current", null); await assert.rejects(loadWorld(), /bozuk|uyumsuz/);
});

test("world ownership requires the original coastline and a bounded native Uint16Array", () => {
  const sea = initialOwners.findIndex(owner => owner === 0), land = initialOwners.findIndex(owner => owner > 0);
  for (const territory of [Array.from(initialOwners), new Uint8Array(initialOwners.length),
    new Uint16Array(initialOwners.length - 1), new Uint16Array(new ArrayBuffer(initialOwners.byteLength + 2), 2)]) {
    assert.equal(validWorld({ ...fixture(), territory }), false);
  }
  for (const [cell, owner] of [[sea, 1], [land, 0], [land, 93]]) {
    const game = fixture(); game.territory[cell] = owner; assert.equal(validWorld(game), false);
  }
  const game = fixture(); game.territory[land] = 92; assert.ok(validWorld(game), "land occupation may change without changing the coastline");
});

test("ground coordinates stay on atlas land while aircraft and bounded route guides may cross sea", () => {
  const game = fixture(), sea = cellPoint(initialOwners.findIndex(owner => owner === 0));
  const unit = game.units[0]; Object.assign(unit, sea, { kind: "aircraft", hp: worldUnitStats("aircraft").hp,
    path: [sea], waypoint: 0, order: { mode: "move", point: sea } });
  assert.ok(validWorld(game));
  for (const change of [{ kind: "light", hp: 48 }, { x: WORLD_WIDTH }, { y: WORLD_HEIGHT }, { x: -.01 },
    { hp: 0 }, { hp: 100.01 }, { country: "missing" }, { pocketed: true }, { path: new Array(2) },
    { path: Array.from({ length: 4097 }, () => sea) }, { waypoint: 2 }, { cooldown: NaN },
    { order: { mode: "move", point: { x: WORLD_WIDTH, y: 0 } } }]) {
    assert.equal(validWorld({ ...game, units: game.units.map((u, i) => i ? u : { ...u, ...change }) }), false);
  }
  const many = fixture(); while (many.units.filter(unit => unit.country === many.units[0].country).length <= MAX_COUNTRY_UNITS)
    many.units.push({ ...structuredClone(many.units[0]), id: many.nextId++ });
  assert.equal(validWorld(many), false); many.units.pop(); assert.ok(validWorld(many));
  many.units[1].id = many.units[0].id; assert.equal(validWorld(many), false);
});

test("planned routes validate dense world geometry and retain legitimate wide world coordinates", () => {
  const game = fixture(), unit = game.units[0];
  const plan = { axis: [{ x: 500, y: 300 }], width: 36, offset: -18, depth: 840 };
  unit.order = { mode: "route", points: [{ x: 500, y: 300 }], next: 1, plan };
  assert.ok(validWorld(game), "world routes are not limited by the classic 144x90 map");
  for (const invalid of [undefined, null, { ...plan, axis: [] }, { ...plan, axis: new Array(2) },
    { ...plan, axis: [{ x: 540, y: 300 }] }, { ...plan, width: 36.01 }, { ...plan, offset: -18.01 },
    { ...plan, depth: 841 }]) {
    const changed = structuredClone(game);
    Object.assign(changed.units[0].order, { plan: invalid }); assert.equal(validWorld(changed), false);
  }
  const bad = structuredClone(game); Object.assign(bad.units[0].order, { next: 2 }); assert.equal(validWorld(bad), false);
});

test("diplomacy and event corruption cannot invent unknown countries, duplicate wars or invalid deadlines", () => {
  const game = fixture(); game.elapsed = 30;
  game.wars = [{ a: "germany", b: "france", at: 10 }];
  game.justifications = [{ from: "germany", to: "poland", started: 1, readyAt: 31 }];
  assert.ok(validWorld(game));
  for (const wars of [[{ a: "missing", b: "france", at: 10 }], [{ a: "germany", b: "germany", at: 10 }],
    [game.wars[0], { a: "france", b: "germany", at: 20 }], [{ a: "germany", b: "france", at: 31 }], new Array(2)]) {
    assert.equal(validWorld({ ...game, wars }), false);
  }
  for (const justifications of [[{ from: "germany", to: "missing", started: 1, readyAt: 31 }],
    [{ from: "germany", to: "poland", started: 1, readyAt: 30 }], [game.justifications[0], game.justifications[0]], new Array(2)]) {
    assert.equal(validWorld({ ...game, justifications }), false);
  }
  for (const events of [[{ ...game.events[0], at: 31 }], [{ ...game.events[0], id: game.nextEvent }],
    [{ ...game.events[0], kind: "missing" }], [game.events[0], game.events[0]], new Array(2)]) {
    assert.equal(validWorld({ ...game, events }), false);
  }
  game.elapsed = 119.999999999999; game.month = 1;
  assert.ok(validWorld(game), "the engine's epsilon at a floating-point month boundary is retained");
});

test("capture participants survive IndexedDB snapshots and resume while legacy events retain absent metadata", async context => {
  const db = database(); replaceGlobal(context, "indexedDB", db.factory);
  const game = fixture(), legacyId = game.events[0].id;
  game.events.unshift({ id: game.nextEvent++, at: game.elapsed, text: "Şehir el değiştirdi.", kind: "capture", countries: ["germany", "france"] });
  game.events.unshift({ id: game.nextEvent++, at: game.elapsed, text: "Kuşatma tamamlandı.", kind: "capture", countries: ["germany", "france", "poland"] });
  const expected = structuredClone(game);
  await saveWorld(game);
  game.events[0].countries!.push("italy");
  const restored = await loadWorld(); assert.ok(restored); assert.deepEqual(restored, expected);
  assert.equal(Object.hasOwn(restored.events.find(event => event.id === legacyId)!, "countries"), false);
  stepWorld(expected, .1); stepWorld(restored, .1);
  assert.deepEqual(restored, expected); assert.ok(validWorld(restored));
});

test("event participants must be bounded unique known countries instead of corrupting fog-safe history", () => {
  for (const participants of [undefined, null, [], ["germany", "germany"], ["missing"], ["__proto__"], [1],
    new Array(1), [...countries.map(item => item.id), "germany"]]) {
    const game = fixture(); Object.assign(game.events[0], { countries: participants });
    assert.equal(validWorld(game), false, JSON.stringify(participants));
  }
  const game = fixture(); game.events[0].countries = countries.map(item => item.id);
  assert.ok(validWorld(game), "A multi-country event may name every actual participant once");
});

test("quota failures release transactions and cannot poison later world saves", async context => {
  const db = database({ failWrites: [1] }); replaceGlobal(context, "indexedDB", db.factory);
  const old = fixture(); old.countries.germany.money = 321; db.entries.set("current", old);
  await assert.rejects(saveWorld(fixture()), error => error instanceof DOMException && error.name === "QuotaExceededError");
  assert.equal(db.aborted, 1); assert.equal(db.closed, 1);
  assert.deepEqual(db.entries.get("current"), old, "quota failure leaves the last committed campaign intact");
  const game = fixture(); game.countries.germany.money = 765;
  await saveWorld(game); assert.deepEqual(await loadWorld(), game);
});

test("blocked or denied IndexedDB rejects cleanly and late open handles are closed", async context => {
  let closed = 0;
  const request = { result: { close() { closed++; } }, onblocked: null as (() => void) | null, onsuccess: null as (() => void) | null };
  replaceGlobal(context, "indexedDB", { open: () => request });
  const rejected = assert.rejects(loadWorld(), /engelleniyor/); await flush(); request.onblocked?.(); await rejected;
  request.onsuccess?.(); assert.equal(closed, 1);
  Object.defineProperty(globalThis, "indexedDB", { configurable: true, value: { open() { throw new Error("permission denied"); } } });
  await assert.rejects(saveWorld(fixture()), /permission denied/);
});

test("a ten-second deadline covers a stalled open and closes a late success", async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] }); let closed = 0;
  const request = { result: { close() { closed++; } }, onsuccess: null as (() => void) | null };
  replaceGlobal(context, "indexedDB", { open: () => request });
  const rejected = assert.rejects(loadWorld(), /zaman aşımı/); await flush();
  context.mock.timers.tick(9999); assert.equal(closed, 0);
  context.mock.timers.tick(1); await rejected;
  request.onsuccess?.(); assert.equal(closed, 1);
});

test("timed-out transactions abort so delayed stale writes cannot replace a newer save", async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const db = database({ holdFirstWrite: true }); replaceGlobal(context, "indexedDB", db.factory);
  const old = fixture(); old.countries.germany.money = 123;
  const rejected = assert.rejects(saveWorld(old), /zaman aşımı/); await flush();
  context.mock.timers.tick(10_000); await rejected;
  assert.equal(db.aborted, 1); assert.equal(db.closed, 1);
  const current = fixture(); current.countries.germany.money = 789;
  await saveWorld(current); db.held[0]();
  assert.deepEqual(await loadWorld(), current);
});

test("slow opening does not grant the subsequent transaction a second ten-second timeout", async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] }); let closed = 0, aborted = 0;
  const transaction = { error: null, oncomplete: null as (() => void) | null,
    onabort: null as (() => void) | null, abort() { aborted++; transaction.onabort?.(); },
    objectStore() { return { get: () => ({ result: undefined, error: null }) }; } };
  const request = { result: { close() { closed++; }, transaction: () => transaction }, onsuccess: null as (() => void) | null };
  replaceGlobal(context, "indexedDB", { open: () => request });
  const rejected = assert.rejects(loadWorld(), /zaman aşımı/); await flush();
  context.mock.timers.tick(6000); request.onsuccess?.();
  context.mock.timers.tick(3999); assert.equal(aborted, 0);
  context.mock.timers.tick(1); await rejected;
  assert.equal(aborted, 1); assert.equal(closed, 1);
});

test("metadata coverage is complete and the original atlas is never mutated by validation or saving", () => {
  assert.equal(new Set(cities.map(city => city.id)).size, 909); assert.equal(countries.length, 92);
  const game = fixture(), before = initialOwners.slice();
  const cell = game.territory.findIndex(owner => owner > 0); game.territory[cell] = 92;
  assert.ok(validWorld(game)); assert.deepEqual(initialOwners, before);
});

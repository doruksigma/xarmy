import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import { createWorldGame, issueWorldPlan, stepWorld, WORLD_STEP } from "./engine";
import { cities, countries, countryIndexById, initialOwners, nearestLand } from "./geography";
import { MAX_WORLD_BODY_BYTES, MAX_WORLD_SNAPSHOT_BYTES, MAX_WORLD_DECODED_UNIT_BYTES, packWorld, replaceWorldSnapshot, unpackWorld, WORLD_ATLAS_BASE } from "./online-protocol";
import { validWorld } from "./storage";
import type { WorldGame, WorldUnit } from "./types";
import { MAX_COUNTRY_UNITS, MAX_WORLD_UNITS } from "./limits";
import { deflateSync, strToU8 } from "fflate";
import { coastalAccess } from "./naval-geography";

const original = createWorldGame("germany", "world-wire-fixture");
const fixture = () => structuredClone(original);
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).byteLength;
const wire = (game: WorldGame) => JSON.parse(JSON.stringify(packWorld(game)));
const land = initialOwners.findIndex(owner => owner > 0);
const otherOwner = (cell: number) => initialOwners[cell] === 1 ? 2 : 1;

function largeWorld(count: number): WorldGame {
  const game = fixture(), templates = new Map(game.units.map(unit => [unit.country, unit]));
  game.units = Array.from({ length: count }, (_, index) => {
    const source = templates.get(countries[Math.floor(index / MAX_COUNTRY_UNITS)].id)!;
    const unit = { ...structuredClone(source), id: index + 1 };
    if (index % 3 === 0) Object.assign(unit, { experience: 0, morale: 100, entrenchment: 0, lastCombat: 0, entrenching: false, groupPaused: false });
    if (index % 11 === 0) {
      unit.order = { mode: "move", point: { x: unit.x, y: unit.y } };
      unit.path = [{ x: unit.x, y: unit.y }, { x: unit.x, y: unit.y }];
    }
    return unit;
  });
  game.nextId = count + 1; assert.ok(validWorld(game)); return game;
}

test("large per-country armies use a lossless compact version while preserving absent readiness fields and paths", () => {
  const game = largeWorld(1400), before = structuredClone(game), packet = packWorld(game);
  assert.equal(packet.encoding, "dot-front-world-delta-2"); assert.deepEqual(packet.units, []);
  assert.ok(packet.unitRows || packet.compressedUnits);
  const decoded = unpackWorld(JSON.parse(JSON.stringify(packet))); assert.deepEqual(decoded, game); assert.deepEqual(game, before);
  assert.equal(Object.hasOwn(decoded!.units[0], "entrenching"), true); assert.equal(decoded!.units[0].entrenching, false);
  assert.equal(Object.hasOwn(decoded!.units[1], "entrenching"), false);
  assert.equal(Object.hasOwn(decoded!, "compressedUnits"), false); assert.equal(Object.hasOwn(decoded!, "unitRows"), false);
  decoded!.units[0].path[0].x += .01;
  assert.deepEqual(unpackWorld(packet), game, "decoding cannot share mutable paths with another restore");
});

test("naval transports and aircraft balance round-trip object, tuple and compressed snapshots without aliasing", () => {
  for (const count of [20, 601, 2000]) {
    const game = count > 600 ? largeWorld(count) : fixture();
    if (count === 20) game.units = game.units.slice(0, count);
    const city = game.cities.find(city => city.port && coastalAccess(city))!, access = coastalAccess(city)!;
    for (const unit of game.units.slice(0, 12)) {
      unit.kind = "light"; unit.hp = units.light.hp;
      unit.transport = { phase: "afloat", cityId: city.id, coast: access.land, berth: access.water, target: access.water };
      Object.assign(unit, access.water); unit.path = []; unit.waypoint = 0; unit.order = { mode: "hold" };
    }
    game.aircraftBalance = 1;
    const packet = packWorld(game), restored = unpackWorld(JSON.parse(JSON.stringify(packet)))!;
    if (count === 20) assert.equal(packet.encoding, "dot-front-world-delta-1");
    if (count === 601) assert.ok(packet.unitRows && !packet.compressedUnits);
    if (count === 2000) assert.ok(packet.compressedUnits);
    assert.deepEqual(restored, game); assert.equal(restored.aircraftBalance, 1);
    restored.units[0].transport!.target.x += .000000000001;
    assert.deepEqual(unpackWorld(packet), game, "transport points are independently owned by each restore");
    if (packet.unitRows) {
      const corrupt = structuredClone(packet), row = corrupt.unitRows![0];
      row[row.length - 1] = true;
      assert.equal(unpackWorld(corrupt), null, "the new optional transport bit accepts only validated transport objects");
    } else if (count === 20) {
      const corrupt = structuredClone(packet); corrupt.units[0].transport!.berth = access.land;
      assert.equal(unpackWorld(corrupt), null, "object snapshots cannot forge a land berth");
    }
  }
  const game = fixture(); delete game.aircraftBalance;
  const plane = game.units[0]; plane.kind = "aircraft"; plane.hp = 100; plane.entrenching = false; plane.entrenchment = 0;
  assert.deepEqual(unpackWorld(wire(game)), game, "wire decoding remains lossless; the authority performs legacy migration once");
  const target = fixture(); target.aircraftBalance = 1; replaceWorldSnapshot(target, game);
  assert.equal(Object.hasOwn(target, "aircraftBalance"), false, "legacy rollback cannot retain a newer balance marker");
});

test("compressed large worlds preserve all armies, exact floating state, and reject malformed or oversized streams", () => {
  const game = largeWorld(4545);
  for (const unit of game.units) { unit.cooldown = .123456789012345; unit.hp /= 2; }
  const packet = packWorld(game); assert.ok(packet.compressedUnits, "large repeated tuple metadata is actually compressed");
  assert.ok(bytes(packet) < MAX_WORLD_SNAPSHOT_BYTES);
  assert.deepEqual(unpackWorld(JSON.parse(JSON.stringify(packet))), game);
  for (const change of [
    { bytes: MAX_WORLD_DECODED_UNIT_BYTES + 1 }, { bytes: 3 }, { count: MAX_WORLD_UNITS + 1 }, { count: 4544 },
    { data: "!" }, { data: packet.compressedUnits.data.slice(0, -4) }, { codec: "unknown" },
  ]) assert.equal(unpackWorld({ ...packet, compressedUnits: { ...packet.compressedUnits, ...change } }), null);
  assert.equal(unpackWorld({ ...packet, unitRows: [] }), null, "mixed compact representations are ambiguous");
  assert.equal(unpackWorld({ ...packet, units: [game.units[0]] }), null);
  assert.equal(unpackWorld({ ...packet, encoding: "dot-front-world-delta-1" }), null, "legacy framing cannot smuggle compressed armies");
  const bomb = deflateSync(strToU8("x".repeat(2 * 1024 * 1024)), { level: 9 });
  assert.equal(unpackWorld({ ...packet, compressedUnits: { codec: "deflate-utf8-1", data: Buffer.from(bomb).toString("base64"), bytes: 20_000, count: 1000 } }), null,
    "forged output size aborts the streaming decoder before expanding its whole input");
});

test("compact tuples enforce country600, known fields, exact lengths and structural army bounds", () => {
  const game = largeWorld(601), packet = packWorld(game); assert.ok(packet.unitRows && !packet.compressedUnits);
  for (const change of [
    (rows: NonNullable<typeof packet.unitRows>) => { rows[0][1] = 0; },
    (rows: NonNullable<typeof packet.unitRows>) => { rows[0][2] = 4; },
    (rows: NonNullable<typeof packet.unitRows>) => { rows[0][7] = 3; },
    (rows: NonNullable<typeof packet.unitRows>) => { rows[0][14] = 128; },
    (rows: NonNullable<typeof packet.unitRows>) => { rows[0].push(1); },
    (rows: NonNullable<typeof packet.unitRows>) => { rows[600][1] = rows[0][1]; },
  ]) {
    const altered = structuredClone(packet); change(altered.unitRows!); assert.equal(unpackWorld(altered), null);
  }
  assert.equal(unpackWorld({ ...packet, unitRows: new Array(MAX_WORLD_UNITS + 1).fill(packet.unitRows[0]) }), null);
  Object.assign(game.units[0], { futureField: "must not disappear" });
  assert.throws(() => packWorld(game), /unsupported unit state/);
  assert.ok(unpackWorld(wire(fixture())), "old object-unit packets remain supported");
});

test("15000 armies preserve pooled plans, tactical metadata and independent route geometry within the transport budget", () => {
  const game = largeWorld(15_000);
  game.options = { difficulty: "hard", fog: true };
  game.humanCountries = ["germany", "france"];
  game.groups = []; game.nextGroupId = 1; game.treaties = []; game.offers = []; game.nextOfferId = 1;
  for (const unit of game.units) {
    const axis = [{ x: unit.x, y: unit.y }, { x: unit.x + .05, y: unit.y + .05 }];
    unit.order = { mode: "route", points: structuredClone(axis), next: 0,
      plan: { axis, width: 3, offset: (unit.id % 3) - 1, depth: unit.id % 5 } };
  }
  const before = structuredClone(game), packet = packWorld(game);
  assert.ok(packet.compressedUnits); assert.ok(packet.planAxes?.length);
  assert.ok(bytes(packet) < MAX_WORLD_SNAPSHOT_BYTES);
  assert.ok(bytes({ action: "sync", snapshot: packet, snapshotSeq: 1, ack: 0, controlVersion: 1, present: true }) < MAX_WORLD_BODY_BYTES);
  const restored = unpackWorld(JSON.parse(JSON.stringify(packet)))!;
  assert.deepEqual(restored, game); assert.deepEqual(game, before);
  restored.countries.germany.losses++;
  restored.options!.fog = false;
  assert.equal(packet.countries.germany.losses, game.countries.germany.losses);
  assert.equal(packet.options!.fog, true, "the fresh unit-tree optimization still clones all wire-owned metadata");
  const first = restored.units[0].order, second = restored.units[1].order;
  assert.ok(first.mode === "route" && first.plan && second.mode === "route" && second.plan);
  const secondX = second.plan.axis[0].x; first.plan.axis[0].x += .1;
  assert.equal(second.plan.axis[0].x, secondX);
  assert.deepEqual(unpackWorld(packet), game, "dictionary hydration cannot mutate the retry snapshot");
});

test("native and fallback base64 paths decode the same bounded lossless packet", () => {
  const game = largeWorld(3000);
  for (const unit of game.units) Object.assign(unit, { morale: 100, experience: 0, entrenchment: 0, lastCombat: 0 });
  const packet = packWorld(game); assert.ok(packet.compressedUnits);
  const prototypeDescriptor = Object.getOwnPropertyDescriptor(Uint8Array.prototype, "toBase64");
  const staticDescriptor = Object.getOwnPropertyDescriptor(Uint8Array, "fromBase64");
  let encoded = 0, decoded = 0;
  try {
    Object.defineProperty(Uint8Array.prototype, "toBase64", { configurable: true, value(this: Uint8Array) { encoded++; return Buffer.from(this).toString("base64"); } });
    Object.defineProperty(Uint8Array, "fromBase64", { configurable: true, value(data: string) { decoded++; return Uint8Array.from(Buffer.from(data, "base64")); } });
    assert.deepEqual(packWorld(game), packet);
    assert.deepEqual(unpackWorld(packet), game);
    assert.equal(encoded, 1); assert.equal(decoded, 1);
    assert.equal(unpackWorld({ ...packet, compressedUnits: { ...packet.compressedUnits, data: "!" } }), null);
    assert.equal(decoded, 1, "malformed input fails before either base64 decoder");
  } finally {
    if (prototypeDescriptor) Object.defineProperty(Uint8Array.prototype, "toBase64", prototypeDescriptor);
    else Reflect.deleteProperty(Uint8Array.prototype, "toBase64");
    if (staticDescriptor) Object.defineProperty(Uint8Array, "fromBase64", staticDescriptor);
    else Reflect.deleteProperty(Uint8Array, "fromBase64");
  }
});

test("stable snapshot replacement removes absent optional fields but preserves incoming state and legacy shape", () => {
  const target = fixture(), identity = target, legacy = fixture(), sourceBefore = structuredClone(legacy);
  Object.assign(target, { options: { difficulty: "hard", fog: true }, groups: [], nextGroupId: 8,
    treaties: [], offers: [], nextOfferId: 9, productionCursor: 3, humanCountries: ["germany", "france"] });
  replaceWorldSnapshot(target, legacy);
  assert.equal(target, identity); assert.deepEqual(target, legacy); assert.deepEqual(legacy, sourceBefore);
  for (const key of ["options", "groups", "nextGroupId", "treaties", "offers", "nextOfferId", "productionCursor", "humanCountries"]) {
    assert.equal(Object.hasOwn(target, key), false, key);
  }
  const newer = fixture();
  newer.options = { difficulty: "easy", fog: true }; newer.groups = []; newer.nextGroupId = 1;
  newer.treaties = []; newer.offers = []; newer.nextOfferId = 1; newer.productionCursor = 0;
  newer.humanCountries = ["germany", "france"];
  replaceWorldSnapshot(target, newer);
  assert.deepEqual(target, newer); assert.ok(validWorld(target));
  replaceWorldSnapshot(target, target);
  assert.deepEqual(target, newer, "The already-attached callback object is safe to replace with itself");
});

test("world snapshots use empty sparse deltas at peace and preserve every original city and army", () => {
  const game = fixture(), packed = packWorld(game), decoded = unpackWorld(JSON.parse(JSON.stringify(packed)));
  assert.equal(packed.encoding, "dot-front-world-delta-1");
  assert.equal(packed.territory.base, WORLD_ATLAS_BASE); assert.deepEqual(packed.territory.runs, []);
  assert.ok(packed.cities.every(tuple => Array.isArray(tuple) && tuple.length === 5));
  assert.deepEqual(decoded, game); assert.ok(decoded!.territory instanceof Uint16Array);
  assert.equal(decoded!.cities.length, 909); assert.equal(Object.keys(decoded!.countries).length, 92);
  assert.ok(bytes(packed) < MAX_WORLD_SNAPSHOT_BYTES);
  assert.ok(bytes({ action: "sync", snapshot: packed, snapshotSeq: 1, ack: 0, controlVersion: 1, present: true }) < MAX_WORLD_BODY_BYTES);
  assert.equal(Object.hasOwn(decoded!, "encoding"), false);
});

test("online event participants round-trip losslessly and malformed history cannot reveal forged countries", () => {
  const game = fixture(), legacyId = game.events[0].id;
  game.events.unshift({ id: game.nextEvent++, at: game.elapsed, text: "Şehir ve kuşatma sonucu.", kind: "capture", countries: ["germany", "france", "poland"] });
  const packed = packWorld(game), decoded = unpackWorld(JSON.parse(JSON.stringify(packed)));
  assert.ok(decoded); assert.deepEqual(decoded, game);
  assert.equal(Object.hasOwn(decoded.events.find(event => event.id === legacyId)!, "countries"), false);
  decoded.events[0].countries!.push("italy");
  assert.deepEqual(packed.events[0].countries, ["germany", "france", "poland"]);
  for (const participants of [null, [], ["germany", "germany"], ["unknown"], ["__proto__"], [2]]) {
    const invalid = structuredClone(packed); Object.assign(invalid.events[0], { countries: participants });
    assert.equal(unpackWorld(invalid), null, JSON.stringify(participants));
  }
  assert.deepEqual(unpackWorld(packed), game);
});

test("sparse ownership changes round-trip captures across countries without modifying the shared atlas", () => {
  const game = fixture(), baseline = initialOwners.slice();
  let first = -1;
  for (let cell = 1; cell < initialOwners.length - 3; cell++) {
    if (initialOwners[cell] > 0 && initialOwners[cell] === initialOwners[cell + 1] && initialOwners[cell] === initialOwners[cell + 2]) { first = cell; break; }
  }
  assert.ok(first >= 0);
  game.territory.fill(otherOwner(first), first, first + 3);
  game.territory[land] = otherOwner(land); game.revision = 14;
  const packed = packWorld(game);
  assert.ok(packed.territory.runs.some(([start, count]) => start === first && count === 3));
  assert.deepEqual(unpackWorld(wire(game)), game); assert.deepEqual(initialOwners, baseline);
});

test("budgets, support clocks, diplomacy, events and two humans survive without advancing time", () => {
  const game = fixture();
  Object.assign(game, { humanCountries: ["germany", "france"] });
  game.elapsed = 65.25; game.month = 0; game.nextAi = 68; game.seed = 0xffffffff;
  game.wars = [{ a: "germany", b: "france", at: 31.25 }];
  game.justifications = [{ from: "france", to: "spain", started: 60, readyAt: 90 }];
  game.countries.germany.money = 0; game.countries.germany.shortage = 4.25;
  game.countries.germany.aircraft = 9.75; game.countries.france.artillery = 59.5;
  game.events = [{ id: 1, at: 31.25, kind: "war", text: "Savaş ilanı: Türkiye 🇹🇷 — uçak \"çıkışı\"\nİkinci satır" }]; game.nextEvent = 2;
  game.cities[0].production = 42.125;
  const expected = structuredClone(game);
  assert.deepEqual(unpackWorld(wire(game)), expected); assert.deepEqual(game, expected);
});

test("snapshot retries and decoded worlds are isolated from continued host mutation", () => {
  const game = fixture(), expected = structuredClone(game), packed = packWorld(game);
  game.units[0].hp--; game.units[0].path.push({ x: game.units[0].x, y: game.units[0].y });
  game.cities[0].owner = "france"; game.countries.germany.money = 0;
  game.territory[land] = otherOwner(land);
  assert.deepEqual(unpackWorld(packed), expected);
  const decoded = unpackWorld(packed)!;
  decoded.territory[land] = otherOwner(land); decoded.units[0].hp--; decoded.countries.france.aircraft = 7;
  assert.deepEqual(unpackWorld(packed), expected);
});

test("two-human participation and draw are explicit while legacy solo snapshots stay unchanged", () => {
  const game = fixture(), solo = packWorld(game);
  assert.equal(Object.hasOwn(unpackWorld(solo)!, "humanCountries"), false);
  game.humanCountries = ["germany", "france"]; game.result = "draw";
  const packed = packWorld(game); assert.deepEqual(unpackWorld(wire(game)), game);
  for (const humanCountries of [[], ["france"], ["germany", "germany"], ["germany", "france", "spain"], ["germany", "missing"]])
    assert.equal(unpackWorld({ ...packed, humanCountries }), null);
  assert.equal(unpackWorld({ ...solo, result: "draw" }), null);
  assert.equal(unpackWorld({ ...packed, humanCountries: undefined }), null);
});

test("live simulation continues identically after a JSON snapshot restore", () => {
  const game = fixture(); Object.assign(game, { humanCountries: ["germany", "france"] });
  for (let index = 0; index < 120; index++) stepWorld(game, WORLD_STEP);
  const restored = unpackWorld(wire(game))!;
  assert.ok(restored);
  for (let index = 0; index < 30; index++) { stepWorld(game, WORLD_STEP); stepWorld(restored, WORLD_STEP); }
  assert.deepEqual(restored, game);
});

test("delta validation rejects overlap, unsorted runs, invalid owners, sea and noncanonical unchanged cells", () => {
  const packed = packWorld(fixture()), owner = otherOwner(land), sea = initialOwners.findIndex(value => value === 0);
  const invalid = [
    [[land, 0, owner]], [[land, -1, owner]], [[land, .5, owner]], [[land + .1, 1, owner]],
    [[land, 1, 0]], [[land, 1, countries.length + 1]], [[land, 1, "1"]], [[-1, 1, owner]],
    [[initialOwners.length, 1, owner]], [[land, initialOwners.length, owner]],
    [[land, 1, owner], [land, 1, owner]], [[land + 1, 1, owner], [land, 1, owner]],
    [[sea, 1, 1]], [[land, 1, initialOwners[land]]], [[land, 1, owner, 0]], [null], null,
  ];
  for (const runs of invalid) assert.equal(unpackWorld({ ...packed, territory: { base: WORLD_ATLAS_BASE, runs } }), null);
  assert.equal(unpackWorld({ ...packed, territory: { ...packed.territory, owners: [] } }), null);
  assert.equal(unpackWorld({ ...packed, territory: { ...packed.territory, base: "another-atlas" } }), null);
});

test("adjacent equal runs must use one canonical run while separated changed cells remain valid", () => {
  const game = fixture(); let start = 0;
  while (!initialOwners[start] || initialOwners[start] !== initialOwners[start + 1] || initialOwners[start] !== initialOwners[start + 2]) start++;
  const owner = otherOwner(start), packed = packWorld(game);
  assert.equal(unpackWorld({ ...packed, territory: { base: WORLD_ATLAS_BASE, runs: [[start, 1, owner], [start + 1, 1, owner]] } }), null);
  game.territory[start] = owner; game.territory[start + 2] = owner;
  assert.deepEqual(unpackWorld(wire(game)), game);
});

test("strict world schema validation rejects classic/version drift, corrupt metadata and support timers", () => {
  const packed = packWorld(fixture());
  for (const version of [0, 2, 7, 8]) assert.equal(unpackWorld({ ...packed, version }), null);
  assert.equal(unpackWorld({ ...packed, encoding: "dot-front-rle-1" }), null);
  const changedCity = structuredClone(packed); changedCity.cities[0][0] += .01;
  assert.equal(unpackWorld(changedCity), null);
  const changedClock = structuredClone(packed); changedClock.countries.germany.aircraft = 10.01;
  assert.equal(unpackWorld(changedClock), null);
  const changedMoney = structuredClone(packed); changedMoney.countries.germany.money = -1;
  assert.equal(unpackWorld(changedMoney), null);
  const changedHp = structuredClone(packed); changedHp.units[0].hp = Infinity;
  assert.equal(unpackWorld(changedHp), null);
  const changedMonth = structuredClone(packed); changedMonth.month = 1;
  assert.equal(unpackWorld(changedMonth), null);
});

test("compact city tuples preserve arbitrary city order, capture progress and production exactly", () => {
  const game = fixture(); game.cities.reverse();
  game.elapsed = 40; game.wars = [{ a: "germany", b: "france", at: 20 }];
  const city = game.cities.find(city => city.owner === "france")!;
  city.capturing = "germany"; city.progress = 12.75; city.production = 59.875;
  const packed = packWorld(game), restored = unpackWorld(wire(game));
  assert.equal(packed.cities[0][0], cities.length - 1);
  assert.deepEqual(restored, game);
  assert.deepEqual(restored!.cities.map(city => city.id), game.cities.map(city => city.id));
  assert.ok(bytes(packed.cities) < 25_000, "909 cities transmit only index/ownership and dynamic timers");
  const badMetadata = structuredClone(game); badMetadata.cities[0].name += " changed";
  assert.throws(() => packWorld(badMetadata), /Invalid online world/);
  const unknownDynamic = structuredClone(game); Object.assign(unknownDynamic.cities[0], { futureProgress: 1 });
  assert.throws(() => packWorld(unknownDynamic), /city state/);
});

test("compact city decoding rejects duplicate indexes, invalid tuple shapes, countries and timers", () => {
  const packed = packWorld(fixture()), tuple = packed.cities[0];
  const bad = [[], [0, 1, 0, 0], [...tuple, 0], [-1, 1, 0, 0, 0], [cities.length, 1, 0, 0, 0],
    [0, 0, 0, 0, 0], [0, countries.length + 1, 0, 0, 0], [0, 1.5, 0, 0, 0],
    [0, 1, -1, 0, 0], [0, 1, countries.length + 1, 0, 0], [0, 1, 1, 0, 0],
    [0, 1, 0, 1, 0], [0, 1, 0, 0, 60.01], [0, 1, 0, 0, -1], [0, 1, 0, NaN, 0], null];
  for (const first of bad) assert.equal(unpackWorld({ ...packed, cities: [first, ...packed.cities.slice(1)] }), null);
  assert.equal(unpackWorld({ ...packed, cities: [packed.cities[1], ...packed.cities.slice(1)] }), null);
  assert.equal(unpackWorld({ ...packed, cities: packed.cities.slice(1) }), null);
  assert.equal(unpackWorld({ ...packed, cities: fixture().cities }), null, "unreleased verbose wire shape is not ambiguous with tuples");
});

test("aircraft over water and route plan geometry remain exact but ground cannot move into sea", () => {
  const game = fixture(), sea = initialOwners.findIndex(owner => owner === 0);
  const point = { x: (sea % 1080 + .5) * .5, y: (Math.floor(sea / 1080) + .5) * .5 };
  const aircraft: WorldUnit = { ...structuredClone(game.units[0]), ...point, id: game.nextId++, kind: "aircraft", hp: 26.2125,
    path: [{ ...point }], waypoint: 0, cooldown: 2.125, order: { mode: "route", points: [{ ...point }], next: 0,
      plan: { axis: [{ ...point }], width: 4, offset: -2, depth: 1.4 } } };
  game.units.push(aircraft);
  const packed = packWorld(game); assert.deepEqual(unpackWorld(wire(game)), game);
  const badPlan = structuredClone(packed); const order = badPlan.units.at(-1)!.order;
  if (order.mode === "route") order.plan!.offset = 2.01;
  assert.equal(unpackWorld(badPlan), null);
  packed.units.at(-1)!.kind = "light"; packed.units.at(-1)!.hp = units.light.hp;
  assert.equal(unpackWorld(packed), null);
});

test("600 actual planned ground orders fit the wire budget without simplifying saved paths", () => {
  const game = fixture(), berlin = cities.find(city => city.id === "germany-0")!;
  const point = nearestLand(berlin, new Set([countryIndexById.get("germany")!]), game.territory)!;
  const source = { ...structuredClone(game.units.find(unit => unit.country === "germany")!), ...point };
  game.units = Array.from({ length: 600 }, (_, index) => ({ ...structuredClone(source), id: index + 1, hp: units.light.hp, kind: "light" }));
  game.nextId = 601;
  const axis = Array.from({ length: 128 }, (_, index) => ({ x: point.x + index / 128 * 2, y: point.y + Math.sin(index / 10) * .2 }));
  assert.equal(issueWorldPlan(game, game.units.map(unit => unit.id), axis), true);
  assert.ok(game.units.every(unit => unit.order.mode === "route"));
  const packed = packWorld(game);
  assert.ok(bytes(packed) < MAX_WORLD_SNAPSHOT_BYTES, `600 actual plans use ${bytes(packed)} bytes`);
  const record = JSON.stringify({ mode: "world-1936", code: "123456", hostCountry: "germany", guestCountry: "france", snapshot: packed });
  const representativeCas = ["EVAL", "compare-and-swap", 1, "xarmy:dot-front:room:123456", record, record, 1_800_000_000_000];
  assert.ok(bytes(representativeCas) < 1024 * 1024, "both escaped old/new 600-unit snapshots leave room for the actual Redis CAS metadata");
  assert.deepEqual(unpackWorld(JSON.parse(JSON.stringify(packed))), game);
});

function repeatedPlanFixture() {
  const game = fixture(), berlin = cities.find(city => city.id === "germany-0")!;
  const point = nearestLand(berlin, new Set([countryIndexById.get("germany")!]), game.territory)!;
  const army = game.units.filter(unit => unit.country === "germany").slice(0, 3);
  army.forEach(unit => Object.assign(unit, point));
  assert.ok(issueWorldPlan(game, army.map(unit => unit.id), [point, { x: point.x + 1, y: point.y + .5 }, { x: point.x + 2, y: point.y }]));
  return { game, ids: army.map(unit => unit.id) };
}

test("repeated route axes are pooled losslessly while legacy inline packets and independent restored arrays remain supported", () => {
  const { game, ids } = repeatedPlanFixture(), before = structuredClone(game), packed = packWorld(game);
  assert.equal(packed.planAxes!.length, 1); assert.deepEqual(game, before);
  for (const id of ids) {
    const order = packed.units.find(unit => unit.id === id)!.order;
    assert.ok(order.mode === "route" && order.plan && "axisIndex" in order.plan);
    assert.equal(order.plan.axisIndex, 0); assert.equal(Object.hasOwn(order.plan, "axis"), false);
  }
  const decoded = unpackWorld(JSON.parse(JSON.stringify(packed)))!;
  assert.deepEqual(decoded, game); assert.equal(Object.hasOwn(decoded, "planAxes"), false);
  const first = decoded.units.find(unit => unit.id === ids[0])!.order, second = decoded.units.find(unit => unit.id === ids[1])!.order;
  assert.ok(first.mode === "route" && first.plan && second.mode === "route" && second.plan);
  assert.notEqual(first.plan.axis, second.plan.axis); assert.notEqual(first.plan.axis[0], second.plan.axis[0]);
  const originalX = second.plan.axis[0].x; first.plan.axis[0].x += .125;
  assert.equal(second.plan.axis[0].x, originalX); assert.equal(packed.planAxes![0][0].x, originalX);
  const { planAxes, ...legacy } = packed; void planAxes;
  legacy.units = structuredClone(game.units);
  assert.deepEqual(unpackWorld(legacy), game, "Previously stored inline-axis packets still restore exactly");
  assert.ok(bytes(packed) < bytes(legacy));
});

test("axis dictionaries reject ambiguous, missing, unused, duplicate and out-of-bounds references before hydration", () => {
  const { game, ids } = repeatedPlanFixture(), packed = packWorld(game);
  const mutations: [string, (packet: ReturnType<typeof packWorld>) => void][] = [
    ["missing dictionary", packet => { delete packet.planAxes; }],
    ["empty dictionary", packet => { packet.planAxes = []; }],
    ["unbounded dictionary", packet => { packet.planAxes = Array(601).fill(packet.planAxes![0]); }],
    ["sparse dictionary", packet => { packet.planAxes = new Array(1); }],
    ["empty axis", packet => { packet.planAxes![0] = []; }],
    ["unbounded axis", packet => { packet.planAxes![0] = Array(129).fill({ x: 1, y: 1 }); }],
    ["sparse axis", packet => { packet.planAxes![0] = new Array(1); }],
    ["outside map", packet => { packet.planAxes![0][0].x = 540; }],
    ["unknown point field", packet => { Object.assign(packet.planAxes![0][0], { country: "germany" }); }],
    ["duplicate axis", packet => { packet.planAxes!.push(structuredClone(packet.planAxes![0])); }],
    ["unused axis", packet => { packet.planAxes!.push([{ x: 1, y: 1 }]); }],
    ...[-1, .5, 1, NaN, Number.MAX_SAFE_INTEGER].map(index => [`index ${index}`, (packet: ReturnType<typeof packWorld>) => {
      const order = packet.units.find(unit => unit.id === ids[0])!.order;
      if (order.mode === "route" && order.plan) Object.assign(order.plan, { axisIndex: index });
    }] as [string, (packet: ReturnType<typeof packWorld>) => void]),
    ["ambiguous inline axis", packet => {
      const order = packet.units.find(unit => unit.id === ids[0])!.order;
      if (order.mode === "route" && order.plan) Object.assign(order.plan, { axis: packet.planAxes![0] });
    }],
    ["unknown plan field", packet => {
      const order = packet.units.find(unit => unit.id === ids[0])!.order;
      if (order.mode === "route" && order.plan) Object.assign(order.plan, { futurePlanState: true });
    }],
  ];
  for (const [label, mutate] of mutations) {
    const packet = structuredClone(packed); mutate(packet);
    assert.equal(unpackWorld(packet), null, label);
  }
  assert.deepEqual(unpackWorld(packed), game, "Rejected packet variants never mutate the valid packet");
});

test("wire-only axis fields never leak into saves or silently discard unknown future plan metadata", () => {
  const { game, ids } = repeatedPlanFixture();
  const reserved = structuredClone(game); Object.assign(reserved, { planAxes: [] });
  assert.throws(() => packWorld(reserved), /wire state/);
  const order = game.units.find(unit => unit.id === ids[0])!.order;
  assert.ok(order.mode === "route" && order.plan); Object.assign(order.plan, { futurePlanState: 1 });
  assert.throws(() => packWorld(game), /plan state/);
});

test("valid but excessive paths fail explicitly rather than truncating live or received state", () => {
  const game = fixture(), source = structuredClone(game.units[0]);
  const path = Array.from({ length: 4096 }, () => ({ x: source.x, y: source.y }));
  game.units = Array.from({ length: 40 }, (_, index) => ({ ...structuredClone(source), id: index + 1, path })); game.nextId = 41;
  assert.equal(validWorld(game), true);
  assert.throws(() => packWorld(game), /snapshot limit/);
  assert.equal(game.units[0].path.length, 4096);
  const packed = packWorld(fixture());
  assert.equal(unpackWorld({ ...packed, units: game.units }), null);
});

test("fragmented territory remains lossless within the expanded byte budget and oversized state still fails explicitly", () => {
  const game = fixture();
  for (let cell = 0; cell < initialOwners.length; cell++) if (initialOwners[cell]) {
    const changed = cell % 2 + 1; game.territory[cell] = initialOwners[cell] === changed ? 3 : changed;
  }
  assert.equal(validWorld(game), true);
  const expected = game.territory.slice();
  const packet = packWorld(game);
  assert.ok(bytes(packet) < MAX_WORLD_SNAPSHOT_BYTES); assert.deepEqual(unpackWorld(packet), game);
  Object.assign(game, { futureMetadata: "x".repeat(MAX_WORLD_SNAPSHOT_BYTES) });
  assert.throws(() => packWorld(game), /snapshot limit/);
  assert.deepEqual(game.territory, expected);
});

test("malformed, cyclic, oversized, sparse and accessor inputs fail before grid expansion", () => {
  const packed = packWorld(fixture()), cyclic: { self?: unknown } = {}; cyclic.self = cyclic;
  assert.equal(unpackWorld(cyclic), null);
  assert.equal(unpackWorld({ ...packed, extra: "ğ".repeat(MAX_WORLD_SNAPSHOT_BYTES / 2) }), null);
  assert.equal(unpackWorld({ ...packed, extra: "\ud800".repeat(MAX_WORLD_SNAPSHOT_BYTES / 6) }), null);
  assert.equal(unpackWorld({ ...packed, extra: new Array(MAX_WORLD_SNAPSHOT_BYTES) }), null);
  assert.equal(unpackWorld({ ...packed, extra: new Date() }), null);
  assert.equal(unpackWorld({ ...packed, extra: 1n }), null);
  let invoked = false;
  assert.equal(unpackWorld({ ...packed, get extra() { invoked = true; throw new Error("must not run"); } }), null);
  assert.equal(invoked, false);
  assert.equal(unpackWorld({ ...packed, territory: { base: WORLD_ATLAS_BASE, runs: new Array(1) } }), null);
  let deep: unknown = null; for (let depth = 0; depth < 100; depth++) deep = { child: deep };
  assert.equal(unpackWorld({ ...packed, extra: deep }), null);
});

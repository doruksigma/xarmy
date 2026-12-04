import assert from "node:assert/strict";
import test from "node:test";
import { createWorldGame, stepWorld, WORLD_STEP } from "./engine";
import { applyWorldCommand } from "./commands";
import { createWorldSnapshotEncoder, applyWorldSimulationSnapshot } from "./simulation-snapshot";
import { worldFrontSections } from "./fronts";
import { visibleWorldUnits } from "./visibility";
import type { WorldGame, WorldUnit } from "./types";

const baseline = createWorldGame("germany", "simulation-snapshot", ["germany", "france"], { difficulty: "hard", fog: true });

function link(source: WorldGame, target = structuredClone(source)) {
  const encoder = createWorldSnapshotEncoder();
  const send = (full = false) => {
    const encoded = encoder.encode(source, full);
    const packet = structuredClone(encoded.packet, { transfer: encoded.transfer });
    assert.equal(encoded.packet.values.byteLength, 0, "Only fresh transport buffers are transferred");
    applyWorldSimulationSnapshot(target, packet);
    assert.deepEqual(target, source);
    return packet;
  };
  return { encoder, target, send };
}

test("worker snapshots preserve all game fields and precise numbers without detaching the authoritative game", () => {
  const source = structuredClone(baseline), first = source.units[0];
  first.x = -0; first.hp = 1.0000000000000002; first.experience = undefined;
  first.entrenching = undefined; delete first.morale; delete first.groupPaused;
  const { send, target } = link(source);
  const full = send();
  assert.equal(full.base, null);
  assert.equal(source.territory.length, target.territory.length);
  assert.ok(source.territory.byteLength > 0);
  assert.equal(Object.is(target.units[0].x, -0), true);
  assert.equal(Object.hasOwn(target.units[0], "experience"), true);
  assert.equal(Object.hasOwn(target.units[0], "morale"), false);
  assert.equal(Object.hasOwn(target.units[0], "entrenching"), true);
  assert.equal(Object.hasOwn(target.units[0], "groupPaused"), false);
});

test("hot updates retain main identities and transmit neither unchanged paths nor unchanged metadata", () => {
  const source = structuredClone(baseline), { send, target } = link(source);
  send();
  const roster = target.units, soldier = roster[0], cityRoster = target.cities, city = cityRoster[0];
  const country = target.countries.germany, territory = target.territory, wars = target.wars, options = target.options;
  source.elapsed += .1; source.units[0].x += .03125; source.units[0].hp -= .5;
  source.units[0].morale = 27.25; source.units[0].experience = 11; source.units[0].entrenchment = .25;
  source.units[0].lastCombat = source.elapsed; source.units[0].entrenching = false; source.units[0].groupPaused = true;
  source.cities[0].production += .1; source.countries.germany.artillery += .1;
  const packet = send();
  assert.equal(packet.patches.length, 0);
  assert.equal(packet.territory.full, undefined); assert.equal(packet.territory.indices, undefined);
  assert.equal(Object.hasOwn(packet.metadata, "wars"), false); assert.equal(Object.hasOwn(packet.metadata, "options"), false);
  assert.equal(target.units, roster); assert.equal(target.units[0], soldier);
  assert.equal(target.cities, cityRoster); assert.equal(target.cities[0], city);
  assert.equal(target.countries.germany, country); assert.equal(target.territory, territory);
  assert.equal(target.wars, wars); assert.equal(target.options, options);
  delete source.units[0].experience; delete source.units[0].entrenching; source.units[0].groupPaused = undefined;
  send();
  assert.equal(Object.hasOwn(target.units[0], "experience"), false);
  assert.equal(Object.hasOwn(target.units[0], "entrenching"), false);
  assert.equal(Object.hasOwn(target.units[0], "groupPaused"), true);
});

test("orders and paths preserve in-place edits while route progress stays in the small numeric transport", () => {
  const source = structuredClone(baseline), unit = source.units[0];
  unit.order = { mode: "route", points: [{ x: 10, y: 20 }, { x: 12, y: 22 }], next: 0,
    plan: { axis: [{ x: 10, y: 20 }, { x: 12, y: 22 }], width: 3, offset: .4, depth: 2 } };
  unit.path = [{ x: 11, y: 20 }];
  const { send, target } = link(source); send();
  unit.order.next++; unit.waypoint++; unit.replan = 9;
  assert.equal(send().patches.length, 0);
  const priorOrder = target.units[0].order;
  unit.order.points[0].x = -0; unit.order.plan!.axis[1].y++;
  unit.path[0].x += .0000000000001;
  const patch = send();
  assert.equal(patch.patches.length, 1);
  assert.notEqual(target.units[0].order, priorOrder);
  assert.equal(Object.is((target.units[0].order as typeof unit.order).points[0].x, -0), true);
  unit.order = { mode: "attack", target: source.units[1].id }; send();
  unit.order = { mode: "move", point: { x: 19, y: 21 } }; send();
  unit.order.point.y++; send();
  unit.order = { mode: "hold" }; unit.path = []; send();
});

test("worker transport patches preserve boarding, sailing, landings and deletion without resending unchanged routes", () => {
  const source = structuredClone(baseline), unit = source.units[0];
  unit.transport = { phase: "city", cityId: source.cities[0].id, coast: { x: 1.25, y: 2.25 },
    berth: { x: 1.75, y: 2.25 }, target: { x: 10.000000000001, y: 4 } };
  source.aircraftBalance = 1;
  const { send, target } = link(source); send();
  assert.equal(send().patches.length, 0);
  unit.transport.phase = "coast"; assert.equal(send().patches.length, 1);
  unit.transport.phase = "sea"; unit.transport.landing = { x: 10.25, y: 4.25 };
  unit.transport.landingBerth = { x: 9.75, y: 4.25 }; send();
  unit.transport.target.x += .000000000001; send();
  unit.transport.phase = "land"; send();
  delete unit.transport;
  const packet = send(); assert.equal(packet.patches[0].transport, null);
  assert.equal(Object.hasOwn(target.units[0], "transport"), false);
  assert.equal(send().patches.length, 0);
  delete source.aircraftBalance; send(true); assert.equal(Object.hasOwn(target, "aircraftBalance"), false);
});

test("roster reordering, casualties, births, ownership and kind changes retain the exact source ordering", () => {
  const source = structuredClone(baseline), { send, target } = link(source); send();
  const survivingId = source.units[1].id, oldSurvivor = target.units[1];
  source.units.shift(); source.units.reverse();
  source.units.push({ ...structuredClone(source.units[0]), id: source.nextId++, country: "france", kind: "artillery" });
  source.units[0].country = "germany"; source.units[0].kind = "aircraft"; source.units[0].stance = "attack";
  send();
  assert.equal(target.units.find(unit => unit.id === survivingId), oldSurvivor);
  source.units = []; send();
  source.units.push(structuredClone(baseline.units[0])); send();
});

test("territory deltas span revision jumps and full rebases replace stale ownership caches", () => {
  const source = structuredClone(baseline), { send, target } = link(source); send();
  source.wars = [{ a: "germany", b: "france", at: 0 }]; send();
  worldFrontSections(target);
  const territory = target.territory;
  const cells = source.territory.reduce<number[]>((all, owner, cell) => { if (owner && all.length < 3) all.push(cell); return all; }, []);
  for (const cell of cells) source.territory[cell] = source.territory[cell] === 1 ? 2 : 1;
  source.revision += 7;
  const packet = send();
  assert.deepEqual([...packet.territory.indices!], cells);
  assert.equal(target.territory, territory);
  assert.deepEqual(worldFrontSections(target), worldFrontSections(source));
  source.territory[cells[0]] = 3;
  send(true);
  assert.notEqual(target.territory, territory);
  assert.deepEqual(worldFrontSections(target), worldFrontSections(structuredClone(source)));
});

test("metadata captures diplomatic/production/group changes and removes absent legacy optional properties", () => {
  const source = structuredClone(baseline), { send, target } = link(source); send();
  source.options = { fog: false, difficulty: "easy" };
  source.groups = [{ id: 1, country: "germany", name: "Batı", color: "#123456", ids: [source.units[0].id], order: "reserve", line: [], nextUpdate: 4 }];
  source.nextGroupId = 2; source.offers = [{ id: 1, from: "germany", to: "france", kind: "peace", at: 0, expires: 20 }];
  source.nextOfferId = 2; source.treaties = [{ a: "germany", b: "france", kind: "access", at: 0 }];
  source.cities[0].owner = "france"; source.cities[0].recruit = "heavy"; source.countries.germany.losses++;
  send();
  source.groups[0].ids.push(source.units[1].id); source.groups[0].line.push({ x: 1, y: 2 }); source.treaties[0].until = 100;
  send();
  delete source.options; delete source.groups; delete source.nextGroupId; delete source.offers; delete source.nextOfferId;
  delete source.treaties; delete source.humanCountries; delete source.productionCursor; delete source.cities[0].recruit;
  send();
  assert.equal(Object.hasOwn(target, "groups"), false);
  assert.equal(Object.hasOwn(target, "humanCountries"), false);
});

test("out-of-order, missing-baseline and unrelated-game deltas fail before corrupting the main mirror", () => {
  const source = structuredClone(baseline), { send, target, encoder } = link(source); send();
  source.elapsed++; const skipped = encoder.encode(source);
  source.elapsed++; const later = encoder.encode(source);
  const unchanged = structuredClone(target);
  assert.throws(() => applyWorldSimulationSnapshot(target, later.packet), /baseline mismatch/);
  assert.deepEqual(target, unchanged);
  assert.throws(() => applyWorldSimulationSnapshot(structuredClone(unchanged), skipped.packet), /baseline mismatch/);
  assert.throws(() => applyWorldSimulationSnapshot({ ...target, id: "other-battle" }, skipped.packet), /baseline mismatch/);
  send(true);
  source.elapsed++; send();
});

test("real command and simulation transitions match the complete authoritative state and refresh fog", () => {
  const source = structuredClone(baseline), { send, target } = link(source); send();
  const oldVisible = visibleWorldUnits(target, "germany");
  const own = source.units.filter(unit => unit.country === "germany").slice(0, 3);
  assert.equal(applyWorldCommand(source, "germany", { kind: "stance", ids: own.map(unit => unit.id), stance: "defend" }), true);
  const city = source.cities.find(city => city.owner === "germany")!;
  assert.equal(applyWorldCommand(source, "germany", { kind: "production", cityId: city.id, recruit: "heavy" }), true);
  for (let step = 0; step < 12; step++) { stepWorld(source, WORLD_STEP); send(); }
  assert.notEqual(visibleWorldUnits(target, "germany"), oldVisible);
});

test("15,000 armies use bounded transferable numeric records without resending unchanged route geometry", () => {
  const source = structuredClone(baseline), template = source.units[0];
  const countries = Object.keys(source.countries).slice(0, 25);
  source.units = Array.from({ length: 15000 }, (_, index): WorldUnit => ({ ...structuredClone(template), id: index + 1,
    country: countries[Math.floor(index / 600)], x: 1 + index % 500, y: 1 + index % 300,
    order: { mode: "route", points: [{ x: 10, y: 11 }, { x: 15, y: 12 }], next: 0 }, path: [{ x: 10, y: 11 }] }));
  source.nextId = 15001;
  const { send } = link(source); send();
  for (const unit of source.units) { unit.x += .001; unit.morale = 78.5; if (unit.order.mode === "route") unit.order.next++; }
  source.elapsed += .1;
  const packet = send();
  assert.equal(packet.patches.length, 0);
  assert.ok(packet.values.byteLength < 2.1 * 1024 * 1024);
  assert.deepEqual(Object.keys(packet.metadata), ["elapsed"]);
});

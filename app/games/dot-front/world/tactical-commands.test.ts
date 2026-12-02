import assert from "node:assert/strict";
import test from "node:test";
import { applyWorldCommand, canApplyWorldCommand, isWorldCommand, type WorldCommand } from "./commands";
import { createWorldGame, stepWorld, warBetween } from "./engine";
import { packWorld, unpackWorld } from "./online-protocol";
import { validWorld } from "./storage";
import { allied, passageAllowed, treatyBlocksWar } from "./treaties";

const baseline = createWorldGame("germany", "tactical-command-fixture", ["germany", "france"]);
const fixture = () => structuredClone(baseline);
const hostArmy = baseline.units.filter(unit => unit.country === "germany").slice(0, 3).map(unit => unit.id);
const guestArmy = baseline.units.filter(unit => unit.country === "france").slice(0, 3).map(unit => unit.id);
const hostCity = baseline.cities.find(city => city.owner === "germany")!.id;
const guestCity = baseline.cities.find(city => city.owner === "france")!.id;

test("new tactical intents survive JSON and accept only their bounded explicit wire shape", () => {
  const commands: WorldCommand[] = [
    { kind: "group-create", ids: hostArmy, name: "Kuzey", color: "#60a5fa" },
    { kind: "group-edit", groupId: 1, name: "Güney", color: "#aabbcc" },
    { kind: "group-assign", groupId: 1, ids: hostArmy }, { kind: "group-delete", groupId: 1 },
    { kind: "group-order", groupId: 1, order: "defend", line: [{ x: 280, y: 80 }, { x: 280, y: 90 }] },
    { kind: "group-order", groupId: 1, order: "reserve" },
    { kind: "entrench", ids: hostArmy, enabled: true },
    { kind: "production", cityId: hostCity, recruit: "heavy" },
    { kind: "production", cityId: hostCity, recruit: "auto" },
    { kind: "offer", target: "france", treaty: "peace" }, { kind: "respond", offerId: 1, accept: false },
    { kind: "leave-alliance", target: "france" }, { kind: "configure", options: { difficulty: "easy", fog: true } },
  ];
  for (const command of commands) {
    const wire: unknown = JSON.parse(JSON.stringify(command));
    assert.ok(isWorldCommand(wire), command.kind); assert.deepEqual(wire, command);
    assert.equal(isWorldCommand({ ...command, country: "france" }), false, `${command.kind} actor spoofing`);
  }
  const malformed: unknown[] = [
    { kind: "group-create", ids: [], name: "Kuzey", color: "#60a5fa" },
    { kind: "group-create", ids: hostArmy, name: "bad\nname", color: "#60a5fa" },
    { kind: "group-create", ids: hostArmy, name: " ", color: "#60a5fa" },
    { kind: "group-edit", groupId: 1, name: "Kuzey", color: "red" },
    { kind: "group-assign", groupId: 1, ids: [1, 1] },
    { kind: "group-delete", groupId: 1.5 },
    { kind: "group-order", groupId: 1, order: "advance", line: new Array(1) },
    { kind: "group-order", groupId: 1, order: "advance", line: Array(33).fill({ x: 1, y: 1 }) },
    { kind: "group-order", groupId: 1, order: "teleport" },
    { kind: "entrench", ids: hostArmy, enabled: 1 },
    { kind: "production", cityId: hostCity, recruit: "free-heavy" },
    { kind: "offer", target: "france", treaty: "annex" },
    { kind: "respond", offerId: 1, accept: "yes" },
    { kind: "configure", options: { difficulty: "hard", fog: true, damage: 100 } },
  ];
  for (const command of malformed) assert.equal(isWorldCommand(command), false, JSON.stringify(command));
});

test("configuration rejects inherited option properties rather than installing an invalid save", () => {
  const options = Object.assign(Object.create({ difficulty: "hard", fog: true }) as Record<string, unknown>, { damage: 100, resources: 100 });
  assert.equal(isWorldCommand({ kind: "configure", options }), false);
});

test("mixed foreign members and foreign group operations are rejected atomically for both human roles", () => {
  const game = fixture();
  applyWorldCommand(game, "germany", { kind: "group-create", ids: hostArmy.slice(0, 2), name: "Host", color: "#60a5fa" });
  applyWorldCommand(game, "france", { kind: "group-create", ids: guestArmy.slice(0, 2), name: "Guest", color: "#ff0000" });
  const group = game.groups!.find(item => item.country === "germany")!;
  const attempts: WorldCommand[] = [
    { kind: "group-edit", groupId: group.id, name: "Stolen", color: "#ffffff" },
    { kind: "group-delete", groupId: group.id },
    { kind: "group-order", groupId: group.id, order: "retreat" },
    { kind: "group-assign", groupId: group.id, ids: guestArmy },
    { kind: "group-create", ids: [guestArmy[0], hostArmy[0]], name: "Mixed", color: "#ffffff" },
    { kind: "group-assign", groupId: game.groups!.find(item => item.country === "france")!.id, ids: [guestArmy[2], hostArmy[0]] },
    { kind: "entrench", ids: [guestArmy[0], hostArmy[0]], enabled: true },
    { kind: "production", cityId: hostCity, recruit: "aircraft" },
  ];
  const before = structuredClone(game);
  for (const command of attempts) {
    assert.equal(canApplyWorldCommand(game, "france", command), false, command.kind);
    assert.equal(applyWorldCommand(game, "france", command), false, command.kind);
    assert.deepEqual(game, before, command.kind);
  }
  assert.equal(applyWorldCommand(game, "poland", { kind: "group-create", ids: hostArmy, name: "Bot takeover", color: "#ffffff" }), false);
  assert.ok(validWorld(game));
});

test("manual commands suspend only selected group members, and group resumption persists across snapshots", () => {
  const game = fixture();
  applyWorldCommand(game, "france", { kind: "group-create", ids: guestArmy, name: "Fransız cephesi", color: "#aa0000" });
  const group = game.groups![0];
  applyWorldCommand(game, "france", { kind: "group-order", groupId: group.id, order: "advance" });
  applyWorldCommand(game, "france", { kind: "stance", ids: [guestArmy[0]], stance: "hold" });
  assert.equal(game.units.find(unit => unit.id === guestArmy[0])!.groupPaused, true);
  assert.ok(game.units.filter(unit => guestArmy.slice(1).includes(unit.id)).every(unit => unit.groupPaused === false));
  const restored = unpackWorld(JSON.parse(JSON.stringify(packWorld(game)))); assert.ok(restored);
  assert.deepEqual(restored.groups, game.groups);
  for (const copy of [game, restored]) {
    applyWorldCommand(copy, "france", { kind: "group-order", groupId: group.id, order: "hold" });
    stepWorld(copy, .1);
    assert.ok(copy.units.filter(unit => guestArmy.includes(unit.id)).every(unit => unit.groupPaused === false && unit.order.mode === "hold"));
  }
  assert.deepEqual(restored, game);
});

test("group reassignment keeps one membership and stale commands acknowledge without creating phantom groups", () => {
  const game = fixture();
  applyWorldCommand(game, "germany", { kind: "group-create", ids: hostArmy.slice(0, 2), name: "Bir", color: "#60a5fa" });
  const first = game.groups![0].id;
  applyWorldCommand(game, "germany", { kind: "group-create", ids: [hostArmy[2]], name: "İki", color: "#aabbcc" });
  const second = game.groups![1].id;
  applyWorldCommand(game, "germany", { kind: "group-assign", groupId: second, ids: [hostArmy[0]] });
  assert.deepEqual(game.groups!.find(group => group.id === first)!.ids, [hostArmy[1]]);
  assert.deepEqual(game.groups!.find(group => group.id === second)!.ids, [hostArmy[2], hostArmy[0]]);
  assert.ok(validWorld(game));
  const before = structuredClone(game);
  for (const command of [
    { kind: "group-delete", groupId: 9999 },
    { kind: "group-assign", groupId: 9999, ids: [hostArmy[0]] },
    { kind: "entrench", ids: [99999], enabled: true },
    { kind: "production", cityId: "removed-city", recruit: "heavy" },
    { kind: "respond", offerId: 9999, accept: true },
  ] satisfies WorldCommand[]) assert.ok(applyWorldCommand(game, "germany", command));
  assert.deepEqual(game, before);
});

test("only the host configures an unstarted campaign and per-city recruitment keeps its existing clock", () => {
  const game = fixture();
  const configure: WorldCommand = { kind: "configure", options: { difficulty: "easy", fog: true } };
  assert.equal(applyWorldCommand(game, "france", configure), false);
  assert.equal(game.options, undefined);
  assert.ok(applyWorldCommand(game, "germany", configure));
  assert.deepEqual(game.options, { difficulty: "easy", fog: true });
  const city = game.cities.find(item => item.id === guestCity)!; city.production = 57.25;
  assert.ok(applyWorldCommand(game, "france", { kind: "production", cityId: city.id, recruit: "artillery" }));
  assert.equal(city.recruit, "artillery"); assert.equal(city.production, 57.25);
  assert.ok(applyWorldCommand(game, "france", { kind: "production", cityId: city.id, recruit: "auto" }));
  assert.equal(Object.hasOwn(city, "recruit"), false); assert.equal(city.production, 57.25);
  game.elapsed = .1;
  assert.equal(applyWorldCommand(game, "germany", { kind: "configure", options: { difficulty: "hard", fog: false } }), false);
  assert.deepEqual(game.options, { difficulty: "easy", fog: true });
});

test("a human treaty offer requires the named recipient and access grants travel in only the agreed direction", () => {
  const game = fixture();
  assert.ok(applyWorldCommand(game, "germany", { kind: "offer", target: "france", treaty: "access" }));
  const offer = game.offers![0], waiting = structuredClone(game);
  assert.equal(applyWorldCommand(game, "germany", { kind: "respond", offerId: offer.id, accept: true }), false);
  assert.deepEqual(game, waiting);
  assert.ok(applyWorldCommand(game, "france", { kind: "respond", offerId: offer.id, accept: true }));
  assert.ok(passageAllowed(game, "germany", "france"));
  assert.equal(passageAllowed(game, "france", "germany"), false);
  assert.equal(treatyBlocksWar(game, "germany", "france"), false);
  assert.ok(validWorld(game));
});

test("accepted peace cancels war, invasion orders and capture progress without changing ownership or healing armies", () => {
  const game = fixture(), host = game.units.find(unit => unit.id === hostArmy[0])!, guest = game.units.find(unit => unit.id === guestArmy[0])!;
  game.wars.push({ a: "germany", b: "france", at: 0 });
  host.order = { mode: "attack", target: guest.id }; host.stance = "manual"; host.hp -= 1;
  const city = game.cities.find(item => item.id === guestCity)!;
  city.capturing = "germany"; city.progress = 4;
  const owners = game.cities.map(item => item.owner), hp = host.hp;
  applyWorldCommand(game, "germany", { kind: "offer", target: "france", treaty: "peace" });
  const network = unpackWorld(JSON.parse(JSON.stringify(packWorld(game)))); assert.ok(network);
  applyWorldCommand(network, "france", { kind: "respond", offerId: network.offers![0].id, accept: true });
  assert.equal(warBetween(network, "germany", "france"), false);
  assert.ok(treatyBlocksWar(network, "germany", "france"));
  assert.deepEqual(network.cities.map(item => item.owner), owners);
  assert.equal(network.cities.find(item => item.id === city.id)!.capturing, null);
  assert.equal(network.cities.find(item => item.id === city.id)!.progress, 0);
  assert.equal(network.units.find(unit => unit.id === host.id)!.hp, hp);
  assert.equal(network.units.find(unit => unit.id === host.id)!.order.mode, "hold");
  assert.ok(validWorld(network));
});

test("leaving an alliance changes only the acting country's matching agreement", () => {
  const game = fixture();
  applyWorldCommand(game, "germany", { kind: "offer", target: "france", treaty: "alliance" });
  applyWorldCommand(game, "france", { kind: "respond", offerId: game.offers![0].id, accept: true });
  assert.ok(allied(game, "germany", "france"));
  game.treaties!.push({ kind: "alliance", a: "poland", b: "italy", at: 0 });
  applyWorldCommand(game, "france", { kind: "leave-alliance", target: "poland" });
  assert.ok(allied(game, "poland", "italy")); assert.ok(allied(game, "germany", "france"));
  applyWorldCommand(game, "france", { kind: "leave-alliance", target: "germany" });
  assert.equal(allied(game, "germany", "france"), false); assert.ok(allied(game, "poland", "italy"));
});

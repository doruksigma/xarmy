import assert from "node:assert/strict";
import test from "node:test";
import { applyWorldCommand, canApplyWorldCommand, isWorldCommand } from "./commands";
import { createWorldGame, JUSTIFY_SECONDS, warBetween } from "./engine";
import { WORLD_HEIGHT, WORLD_WIDTH } from "./geography";

const baseline = createWorldGame("germany", "two-human-command-fixture", ["germany", "france"]);
const fixture = () => structuredClone(baseline);

test("world wire commands bound arrays and coordinates and reject hidden actors and plan metadata", () => {
  const point = { x: 280, y: 80 }, plan = { kind: "plan", ids: [1], axis: [point] };
  for (const command of [
    { kind: "move", ids: [1], point }, plan, { kind: "stance", ids: [1001], stance: "hold" },
    { kind: "justify", target: "france" }, { kind: "declare", target: "germany" },
  ]) assert.ok(isWorldCommand(command));
  for (const command of [
    { ...plan, country: "france" }, { ...plan, actor: "france" }, { ...plan, plan: { width: 8 } },
    { ...plan, ids: [] }, { ...plan, ids: [1, 1] }, { ...plan, ids: [0] }, { ...plan, ids: [-1] },
    { ...plan, ids: [1.1] }, { ...plan, ids: [Number.MAX_SAFE_INTEGER + 1] }, { ...plan, ids: new Array(1) },
    { ...plan, ids: Array.from({ length: 601 }, (_, index) => index + 1) },
    { ...plan, axis: [] }, { ...plan, axis: new Array(1) }, { ...plan, axis: Array(129).fill(point) },
    { ...plan, axis: [{ x: NaN, y: 1 }] }, { ...plan, axis: [{ x: WORLD_WIDTH, y: 1 }] },
    { ...plan, axis: [{ x: 1, y: WORLD_HEIGHT }] }, { ...plan, axis: [{ ...point, actor: "france" }] },
    { kind: "justify", target: "missing" }, { kind: "declare", target: "france", from: "germany" },
  ]) assert.equal(isWorldCommand(command), false, JSON.stringify(command));
});

test("the authenticated country owns every living selected army and foreign mixtures never partly apply", () => {
  const game = fixture(), host = game.units.find(unit => unit.country === "germany")!, guest = game.units.find(unit => unit.country === "france")!;
  const before = structuredClone(game);
  assert.equal(applyWorldCommand(game, "france", { kind: "stance", ids: [guest.id, host.id], stance: "attack" }), false);
  assert.equal(applyWorldCommand(game, "poland", { kind: "justify", target: "germany" }), false);
  assert.equal(canApplyWorldCommand(game, "france", { kind: "declare", target: "france" }), false);
  assert.deepEqual(game, before);
  assert.ok(applyWorldCommand(game, "france", { kind: "stance", ids: [guest.id], stance: "attack" }));
  assert.equal(guest.stance, "attack"); assert.equal(host.stance, before.units.find(unit => unit.id === host.id)!.stance);
  assert.equal(game.player, "germany");
});

test("stale IDs acknowledge safely and live owned parts still execute without controlling foreign armies", () => {
  const game = fixture(), guest = game.units.find(unit => unit.country === "france")!, dead = game.units.find(unit => unit.country === "germany")!;
  dead.hp = 0;
  assert.ok(applyWorldCommand(game, "france", { kind: "stance", ids: [guest.id, dead.id, 99999], stance: "hold" }));
  assert.equal(guest.stance, "manual"); assert.notEqual(dead.stance, "manual");
  const before = structuredClone(game);
  assert.ok(applyWorldCommand(game, "france", { kind: "move", ids: [dead.id, 99999], point: { x: 270, y: 80 } }));
  assert.deepEqual(game, before);
  game.result = "draw";
  const finished = structuredClone(game);
  assert.ok(applyWorldCommand(game, "france", { kind: "stance", ids: [guest.id], stance: "attack" }));
  assert.deepEqual(game, finished);
});

test("guest diplomacy uses its own justification and duplicate or premature intents cannot poison a queue", () => {
  const game = fixture();
  assert.ok(applyWorldCommand(game, "france", { kind: "declare", target: "germany" }));
  assert.equal(game.wars.length, 0);
  assert.ok(applyWorldCommand(game, "france", { kind: "justify", target: "germany" }));
  assert.ok(applyWorldCommand(game, "france", { kind: "justify", target: "germany" }));
  assert.equal(game.justifications.length, 1); assert.equal(game.justifications[0].from, "france");
  game.elapsed = JUSTIFY_SECONDS;
  assert.ok(applyWorldCommand(game, "france", { kind: "declare", target: "germany" }));
  assert.ok(applyWorldCommand(game, "france", { kind: "declare", target: "germany" }));
  assert.equal(game.wars.length, 1); assert.equal(game.wars[0].a, "france"); assert.ok(warBetween(game, "france", "germany"));
  assert.equal(game.player, "germany");
});

test("guest offensive plans keep distinct lanes while the host's orders and canonical identity remain unchanged", () => {
  const game = fixture(), group = game.units.filter(unit => unit.country === "france").slice(0, 3);
  group.forEach((unit, index) => Object.assign(unit, { x: 273.25, y: 79.25 + index * .5 }));
  const hostOrders = game.units.filter(unit => unit.country === "germany").map(unit => structuredClone(unit.order));
  assert.ok(applyWorldCommand(game, "france", { kind: "plan", ids: group.map(unit => unit.id),
    axis: [{ x: 271.25, y: 79.75 }, { x: 276.25, y: 79.75 }] }));
  assert.ok(group.every(unit => unit.order.mode === "route" && unit.stance === "manual"));
  assert.equal(new Set(group.map(unit => unit.order.mode === "route" ? JSON.stringify(unit.order.points.at(-1)) : "hold")).size, 3);
  assert.deepEqual(game.units.filter(unit => unit.country === "germany").map(unit => unit.order), hostOrders);
  assert.equal(game.player, "germany");
});

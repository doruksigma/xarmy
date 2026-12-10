import assert from "node:assert/strict";
import test from "node:test";
import { units } from "../config";
import { applyWorldCommand } from "./commands";
import { createWorldGame, stepWorld, summaryWorld, WORLD_STEP } from "./engine";
import { worldSupplied } from "./logistics";
import { unpackWorld } from "./online-protocol";
import { createWorldSimulationRuntime } from "./simulation-runtime";
import type { WorldSimulationCommand, WorldSimulationReply, WorldSimulationResponse } from "./simulation-runtime";
import { applyWorldSimulationSnapshot } from "./simulation-snapshot";
import { validWorld } from "./storage";
import type { WorldFlash, WorldGame } from "./types";
import { visibleWorldUnits } from "./visibility";

const baseline = createWorldGame("germany", "worker-runtime", ["germany", "france"], { difficulty: "hard", fog: true });
const command = (id: number, value: WorldSimulationCommand["command"], actor = "germany"): WorldSimulationCommand => ({ id, actor, command: value });

/** A real worker transfers/detaches its packet buffers. Exercise that boundary
 * so an encoder cannot accidentally retain the previously posted live buffer. */
function deliver(reply: WorldSimulationReply): WorldSimulationResponse {
  return structuredClone(reply.message, { transfer: reply.transfer });
}
function state(reply: WorldSimulationReply, mirror: WorldGame) {
  const message = deliver(reply);
  if (message.kind !== "state") assert.fail(JSON.stringify(message));
  applyWorldSimulationSnapshot(mirror, message.packet);
  return message;
}

test("a paused worker migrates legacy aircraft health once before saving or resuming", () => {
  const legacy = structuredClone(baseline), unit = legacy.units.find(unit => unit.country === "germany")!;
  delete legacy.aircraftBalance; unit.kind = "aircraft"; unit.hp = 50;
  assert.ok(validWorld(legacy));
  const mirror = structuredClone(legacy), runtime = createWorldSimulationRuntime();
  const initial = state(runtime.handle({ kind: "init", generation: 1, requestId: 0, game: legacy }), mirror);
  assert.equal(initial.paused, true); assert.equal(mirror.elapsed, 0);
  assert.equal(mirror.aircraftBalance, 1); assert.equal(mirror.units.find(item => item.id === unit.id)!.hp, 15);
  assert.ok(validWorld(mirror));
  state(runtime.handle({ kind: "barrier", generation: 1, requestId: 1, paused: true }), mirror);
  assert.equal(mirror.units.find(item => item.id === unit.id)!.hp, 15);
  state(runtime.handle({ kind: "init", generation: 2, requestId: 2, game: structuredClone(mirror) }), mirror);
  assert.equal(mirror.units.find(item => item.id === unit.id)!.hp, 15);
});

test("worker batches preserve exact engine state and every shot without changing fixed time", () => {
  const expected = structuredClone(baseline), capital = expected.cities.find(city => city.id === "germany-0")!;
  expected.wars = [{ a: "germany", b: "france", at: 0 }];
  expected.nextAi = 1e6;
  for (const unit of expected.units.filter(unit => unit.country === "germany" || unit.country === "france").slice(0, 40)) {
    unit.x = capital.x + unit.id % 4 * .1; unit.y = capital.y + unit.id % 3 * .1;
    unit.cooldown = 0; unit.stance = "manual"; unit.order = { mode: "hold" }; unit.path = []; unit.nextOrder = 1e6;
  }
  assert.ok(validWorld(expected));
  const mirror = structuredClone(expected), runtime = createWorldSimulationRuntime();
  state(runtime.handle({ kind: "init", generation: 1, requestId: 0, game: structuredClone(expected), paused: false }), mirror);
  assert.deepEqual(mirror, expected);
  let totalShots = 0;
  for (let requestId = 1; requestId <= 4; requestId++) {
    const expectedShots: WorldFlash[] = [];
    for (let step = 0; step < 8; step++) stepWorld(expected, WORLD_STEP, expectedShots);
    const message = state(runtime.handle({ kind: "step", generation: 1, requestId, steps: 8 }), mirror);
    assert.equal(message.steps, 8); assert.deepEqual(message.shots, expectedShots); totalShots += message.shots.length;
    assert.deepEqual(mirror, expected);
  }
  assert.ok(totalShots > 0);
  assert.ok(Math.abs(mirror.elapsed - 3.2) < 1e-12);
});

test("pause and barrier flush prior commands without advancing production or combat", () => {
  const expected = structuredClone(baseline), mirror = structuredClone(baseline), runtime = createWorldSimulationRuntime();
  const initial = state(runtime.handle({ kind: "init", generation: 0, requestId: 0, game: structuredClone(expected) }), mirror);
  assert.equal(initial.paused, true);
  const frozen = state(runtime.handle({ kind: "step", generation: 0, requestId: 1, steps: 8 }), mirror);
  assert.equal(frozen.steps, 0); assert.deepEqual(mirror, expected);
  const own = expected.units.filter(unit => unit.country === "germany").slice(0, 3).map(unit => unit.id);
  const commands = [command(1, { kind: "group-create", ids: own, name: "Batı", color: "#ddaa33" }),
    command(2, { kind: "production", cityId: "germany-0", recruit: "heavy" }),
    command(3, { kind: "entrench", ids: own, enabled: true })];
  for (const item of commands) assert.equal(applyWorldCommand(expected, item.actor, item.command), true);
  const saved = state(runtime.handle({ kind: "barrier", generation: 0, requestId: 2, commands, paused: true }), mirror);
  assert.deepEqual(saved.commands, commands.map(item => ({ id: item.id, applied: true })));
  assert.equal(saved.steps, 0); assert.equal(saved.paused, true); assert.deepEqual(mirror, expected);
  state(runtime.handle({ kind: "barrier", generation: 0, requestId: 3, paused: false }), mirror);
  assert.deepEqual(mirror, expected);
  for (let step = 0; step < 4; step++) stepWorld(expected, WORLD_STEP);
  const resumed = state(runtime.handle({ kind: "step", generation: 0, requestId: 4, steps: 4 }), mirror);
  assert.equal(resumed.steps, 4); assert.deepEqual(mirror, expected);
});

test("FIFO command acknowledgements use the same ownership and group rules as the main engine", () => {
  const expected = structuredClone(baseline), mirror = structuredClone(baseline), runtime = createWorldSimulationRuntime();
  const own = expected.units.filter(unit => unit.country === "germany").slice(0, 4).map(unit => unit.id);
  const foreign = expected.units.find(unit => unit.country === "france")!;
  state(runtime.handle({ kind: "init", generation: 1, requestId: 1, game: structuredClone(expected), paused: false }), mirror);
  const groupId = expected.nextGroupId ?? 1;
  const commands = [command(1, { kind: "group-create", ids: own, name: "Birinci Ordu", color: "#55aacc" }),
    command(2, { kind: "group-order", groupId, order: "advance" }),
    command(3, { kind: "stance", ids: [own[0]], stance: "hold" }),
    command(4, { kind: "stance", ids: [foreign.id], stance: "hold" })];
  const applied = commands.map(item => ({ id: item.id, applied: applyWorldCommand(expected, item.actor, item.command) }));
  stepWorld(expected, WORLD_STEP);
  const message = state(runtime.handle({ kind: "step", generation: 1, requestId: 2, commands, steps: 1 }), mirror);
  assert.deepEqual(message.commands, applied); assert.equal(applied.at(-1)!.applied, false); assert.deepEqual(mirror, expected);
  const packed = deliver(runtime.handle({ kind: "pack", generation: 1, requestId: 3 }));
  if (packed.kind !== "packed") assert.fail(JSON.stringify(packed));
  assert.deepEqual(unpackWorld(packed.snapshot), expected);
  state(runtime.handle({ kind: "barrier", generation: 1, requestId: 4 }), mirror);
  assert.deepEqual(mirror, expected, "online packing cannot advance time or mutate canonical state");
});

test("invalid batches and duplicate/stale requests cannot partly execute or rewind authority", () => {
  const expected = structuredClone(baseline), mirror = structuredClone(baseline), runtime = createWorldSimulationRuntime();
  assert.equal(deliver(runtime.handle({ kind: "step", generation: 1, requestId: 0, steps: 1 })).kind, "error");
  state(runtime.handle({ kind: "init", generation: 1, requestId: 0, game: structuredClone(expected), paused: false }), mirror);
  const own = expected.units.find(unit => unit.country === "germany")!;
  const bad = [command(1, { kind: "production", cityId: "germany-0", recruit: "heavy" }),
    { id: 2, actor: "germany", command: { kind: "move", ids: [own.id], point: { x: NaN, y: 0 } } }];
  for (const request of [
    { kind: "step", generation: 1, requestId: 1, steps: 9 },
    { kind: "step", generation: 1, requestId: 1, steps: 1, commands: bad },
    { kind: "barrier", generation: 1, requestId: 1, commands: [bad[0], bad[0]] },
  ]) {
    const message = deliver(runtime.handle(request));
    assert.equal(message.kind, "error"); if (message.kind === "error") assert.equal(message.error, "invalid-request");
  }
  state(runtime.handle({ kind: "barrier", generation: 1, requestId: 1 }), mirror); assert.deepEqual(mirror, expected);
  const duplicate = deliver(runtime.handle({ kind: "step", generation: 1, requestId: 1, steps: 8 }));
  assert.equal(duplicate.kind, "error"); if (duplicate.kind === "error") assert.equal(duplicate.error, "stale-request");
  const replacement = createWorldGame("france", "replacement", undefined, { difficulty: "easy", fog: false });
  const replacementMirror = structuredClone(replacement);
  state(runtime.handle({ kind: "init", generation: 2, requestId: 0, game: structuredClone(replacement) }), replacementMirror);
  for (const request of [
    { kind: "step", generation: 1, requestId: 100, steps: 8 },
    { kind: "init", generation: 1, requestId: 100, game: structuredClone(expected) },
  ]) {
    const message = deliver(runtime.handle(request));
    assert.equal(message.kind, "error"); if (message.kind === "error") assert.equal(message.error, "stale-generation");
  }
  state(runtime.handle({ kind: "barrier", generation: 2, requestId: 1 }), replacementMirror);
  assert.deepEqual(replacementMirror, replacement);
});

test("worker visibility, supply and HUD use the requested player perspective after each command", () => {
  const expected = structuredClone(baseline), mirror = structuredClone(baseline), runtime = createWorldSimulationRuntime();
  const enemy = expected.units.find(unit => unit.country === "germany")!;
  enemy.hp = units[enemy.kind].hp / 2;
  const initial = state(runtime.handle({ kind: "init", generation: 1, requestId: 0,
    game: structuredClone(expected), viewer: "france" }), mirror);
  const check = (message: typeof initial) => {
    assert.deepEqual(message.visibleIds, visibleWorldUnits(expected, "france").map(unit => unit.id));
    assert.deepEqual(message.suppliedIds, expected.units.filter(unit => unit.country === "france" && unit.hp > 0 && worldSupplied(expected, unit)).map(unit => unit.id));
    assert.deepEqual(message.summary, summaryWorld(expected, new Set(), "france"));
  };
  check(initial);
  const commands = [command(1, { kind: "configure", options: { difficulty: "normal", fog: false } })];
  for (const item of commands) applyWorldCommand(expected, item.actor, item.command);
  const changed = state(runtime.handle({ kind: "barrier", generation: 1, requestId: 1, commands }), mirror);
  check(changed); assert.equal(changed.visibleIds.length, expected.units.length);
  const invalid = deliver(runtime.handle({ kind: "init", generation: 2, requestId: 0, game: structuredClone(expected), viewer: "missing" }));
  assert.equal(invalid.kind, "error"); if (invalid.kind === "error") assert.equal(invalid.error, "invalid-request");
  check(state(runtime.handle({ kind: "barrier", generation: 1, requestId: 2 }), mirror));
});

test("worker save captures preceding orders without waiting for disk before the next simulation step", async () => {
  const expected = structuredClone(baseline), mirror = structuredClone(baseline);
  let saved: WorldGame | undefined, commit!: () => void;
  const disk = new Promise<void>(resolve => { commit = resolve; });
  const runtime = createWorldSimulationRuntime(game => { saved = structuredClone(game); return disk; });
  state(runtime.handle({ kind: "init", generation: 1, requestId: 0, game: structuredClone(expected), paused: false }), mirror);
  const commands = [command(1, { kind: "production", cityId: "germany-0", recruit: "heavy" })];
  assert.equal(applyWorldCommand(expected, commands[0].actor, commands[0].command), true);
  const reply = runtime.handle({ kind: "save", generation: 1, requestId: 1, commands });
  const checkpoint = state(reply, mirror);
  assert.equal(checkpoint.steps, 0); assert.deepEqual(saved, expected); assert.deepEqual(mirror, expected);
  assert.ok(reply.completion);
  const atSave = structuredClone(saved);
  state(runtime.handle({ kind: "step", generation: 1, requestId: 2, steps: 1 }), mirror);
  stepWorld(expected, WORLD_STEP);
  assert.deepEqual(mirror, expected); assert.deepEqual(saved, atSave, "in-flight storage cannot follow later game mutations");
  commit(); assert.deepEqual(await reply.completion, { generation: 1, requestId: 1, kind: "saved" });
});

test("rejected or unavailable storage returns a nonfatal receipt and does not stop the worker", async () => {
  for (const synchronous of [false, true]) {
    const mirror = structuredClone(baseline);
    const runtime = createWorldSimulationRuntime(() => {
      if (synchronous) throw new Error("storage denied");
      return Promise.reject(new Error("storage denied"));
    });
    state(runtime.handle({ kind: "init", generation: 1, requestId: 0, game: structuredClone(mirror), paused: false }), mirror);
    const reply = runtime.handle({ kind: "save", generation: 1, requestId: 1 });
    state(reply, mirror);
    assert.deepEqual(await reply.completion, { generation: 1, requestId: 1, kind: "saved", error: "storage denied" });
    assert.equal(state(runtime.handle({ kind: "step", generation: 1, requestId: 2, steps: 1 }), mirror).steps, 1);
  }
});

test("invalid and stale save barriers cannot start persistence", () => {
  let writes = 0;
  const runtime = createWorldSimulationRuntime(() => { writes++; return Promise.resolve(); });
  runtime.handle({ kind: "init", generation: 1, requestId: 0, game: structuredClone(baseline) });
  for (const request of [
    { kind: "save", generation: 0, requestId: 1 },
    { kind: "save", generation: 1, requestId: 0 },
    { kind: "save", generation: 1, requestId: 1, paused: "false" },
    { kind: "save", generation: 1, requestId: 1, commands: [{ id: 1, actor: "germany", command: { kind: "invalid" } }] },
  ]) assert.equal(runtime.handle(request).message.kind, "error");
  assert.equal(writes, 0);
});

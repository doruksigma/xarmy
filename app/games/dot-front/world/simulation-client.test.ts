import assert from "node:assert/strict";
import test from "node:test";
import { applyWorldCommand } from "./commands";
import { createWorldGame, stepWorld, WORLD_STEP } from "./engine";
import { unpackWorld } from "./online-protocol";
import { createWorldSimulationClient } from "./simulation-client";
import type { WorldSimulationPort, WorldSimulationState } from "./simulation-client";
import { createWorldSimulationRuntime } from "./simulation-runtime";
import type { WorldSimulationRequest, WorldSimulationResponse } from "./simulation-runtime";

const baseline = createWorldGame("germany", "simulation-client", ["germany", "france"], { difficulty: "hard", fog: true });

/** Native postMessage clones synchronously, then a different task delivers the
 * response. Manual delivery makes in-flight cancellation reproducible without
 * replacing the real engine, snapshot codec, command validation or packing. */
class Port extends EventTarget implements WorldSimulationPort {
  readonly runtime = createWorldSimulationRuntime();
  readonly posted: WorldSimulationRequest[] = [];
  readonly waiting: WorldSimulationRequest[] = [];
  terminated = 0;
  throwOnPost = false;
  postMessage(message: unknown): void {
    if (this.throwOnPost) throw new Error("test worker post failure");
    const clone = structuredClone(message) as WorldSimulationRequest;
    this.posted.push(clone); this.waiting.push(clone);
  }
  terminate(): void { this.terminated++; }
  process(): WorldSimulationResponse {
    const request = this.waiting.shift(); assert.ok(request, "a request must have reached the worker");
    const reply = this.runtime.handle(request);
    return structuredClone(reply.message, { transfer: reply.transfer });
  }
  async deliver(response: WorldSimulationResponse): Promise<void> {
    await Promise.resolve();
    this.dispatchEvent(new MessageEvent("message", { data: response }));
    await Promise.resolve();
  }
  async next(): Promise<void> { await this.deliver(this.process()); }
  async drain(): Promise<void> {
    for (let count = 0; this.waiting.length; count++) {
      assert.ok(count < 50, "no unbounded request loop"); await this.next();
    }
  }
}

function setup(initiallyPaused = false) {
  const game = structuredClone(baseline), port = new Port(), states: WorldSimulationState[] = [], errors: Error[] = [];
  const client = createWorldSimulationClient(game, "germany", port, state => states.push(state), error => errors.push(error), initiallyPaused);
  return { game, port, client, states, errors };
}

test("render-side simulation admits one advance only and never shares mutable authority", async () => {
  const { game, port, client, states, errors } = setup();
  try {
    assert.equal(client.advance(1), false, "initial snapshot must be acknowledged first");
    assert.equal(port.posted.length, 1);
    await port.next(); assert.equal(states.length, 1);
    const before = structuredClone(game);
    assert.equal(client.advance(2), true);
    for (let frame = 0; frame < 120; frame++) assert.equal(client.advance(2), false);
    assert.equal(port.posted.length, 2, "120 render frames must not queue 120 simulation requests");
    const response = port.process(); assert.equal(game.elapsed, 0, "worker processing must not mutate the main mirror");
    await port.deliver(response);
    for (let step = 0; step < 2; step++) stepWorld(before, WORLD_STEP);
    assert.deepEqual(game, before); assert.equal(states.length, 2);
    assert.equal(client.advance(0), false); assert.equal(client.advance(9), false); assert.equal(client.advance(1.5), false);
    assert.deepEqual(errors, []);
  } finally { client.dispose(); }
});

test("commands, save barrier and packed checkpoint keep FIFO ownership and exact state", async () => {
  const { game, port, client, errors } = setup();
  try {
    await port.next();
    const expected = structuredClone(game), ids = expected.units.filter(unit => unit.country === "germany").slice(0, 3).map(unit => unit.id);
    const commands = [
      { kind: "group-create", ids, name: "Batı Ordu", color: "#5599aa" } as const,
      { kind: "group-order", groupId: 1, order: "advance" } as const,
      { kind: "production", cityId: "germany-0", recruit: "heavy" } as const,
    ];
    const receipts = commands.map(command => client.command("germany", command));
    const barrier = client.flush(), packed = client.pack();
    assert.equal(client.advance(1), false, "time cannot pass ahead of pending manual orders");
    assert.equal(port.waiting.length, 1);
    for (const command of commands) assert.equal(applyWorldCommand(expected, "germany", command), true);
    await port.drain();
    assert.deepEqual(await Promise.all(receipts), [true, true, true]); await barrier;
    assert.deepEqual(unpackWorld(await packed), expected); assert.deepEqual(game, expected);
    assert.deepEqual(port.posted.map(request => request.kind), ["init", "barrier", "barrier", "barrier", "barrier", "pack"]);
    assert.deepEqual(errors, []);
  } finally { client.dispose(); }
});

test("pause flushes only the already submitted step and resume has no hidden catch-up queue", async () => {
  const { game, port, client, errors } = setup();
  try {
    await port.next(); assert.equal(client.advance(2), true);
    const inFlight = port.process();
    client.setPaused(true); const pause = client.flush();
    for (let frame = 0; frame < 120; frame++) assert.equal(client.advance(8), false);
    await port.deliver(inFlight); await port.drain(); await pause;
    assert.ok(Math.abs(game.elapsed - .2) < 1e-12);
    const paused = structuredClone(game), count = port.posted.length;
    for (let frame = 0; frame < 20; frame++) await Promise.resolve();
    assert.equal(port.posted.length, count, "worker client owns no background time source");
    const checkpoint = client.flush(); await port.drain(); await checkpoint;
    assert.deepEqual(game, paused);
    client.setPaused(false); assert.equal(client.advance(1), true); await port.next();
    assert.ok(Math.abs(game.elapsed - .3) < 1e-12); assert.deepEqual(errors, []);
  } finally { client.dispose(); }
});

test("canonical replacement rejects old promises and ignores late prior-generation replies", async () => {
  const { game, port, client, states, errors } = setup();
  try {
    await port.next(); assert.equal(client.advance(2), true);
    const old = port.process();
    const command = client.command("germany", { kind: "production", cityId: "germany-0", recruit: "heavy" });
    const flush = client.flush(), pack = client.pack();
    const rejected = Promise.allSettled([command, flush, pack]);
    // An authoritative relay snapshot has already replaced the stable mirror.
    game.seed = 12345;
    const canonical = structuredClone(game);
    client.replace();
    assert.deepEqual((await rejected).map(result => result.status), ["rejected", "rejected", "rejected"]);
    const previousStates = states.length;
    await port.deliver(old); assert.equal(states.length, previousStates); assert.deepEqual(game, canonical);
    await port.next(); assert.deepEqual(game, canonical);
    assert.equal(client.advance(1), true); await port.next();
    stepWorld(canonical, WORLD_STEP); assert.deepEqual(game, canonical); assert.deepEqual(errors, []);
  } finally { client.dispose(); }
});

test("disposal terminates once, rejects every pending operation and detaches late message effects", async () => {
  const { game, port, client, states, errors } = setup();
  await port.next(); assert.equal(client.advance(1), true);
  const old = port.process(), original = structuredClone(game), statesBefore = states.length;
  const pending = Promise.allSettled([client.command("germany", { kind: "production", cityId: "germany-0", recruit: "heavy" }), client.flush(), client.pack()]);
  client.dispose(); client.dispose();
  assert.deepEqual((await pending).map(result => result.status), ["rejected", "rejected", "rejected"]);
  assert.equal(port.terminated, 1); assert.equal(client.advance(1), false);
  await port.deliver(old); port.dispatchEvent(new Event("error"));
  assert.deepEqual(game, original); assert.equal(states.length, statesBefore); assert.deepEqual(errors, []);
  await assert.rejects(client.flush()); await assert.rejects(client.pack());
});

test("worker errors reject active and queued promises once without advancing or silently replaying", async () => {
  for (const type of ["error", "messageerror", "post"] as const) {
    const { game, port, client, errors } = setup();
    try {
      await port.next(); const original = structuredClone(game);
      if (type === "post") port.throwOnPost = true;
      const pending = Promise.allSettled([client.command("germany", { kind: "production", cityId: "germany-0", recruit: "heavy" }), client.flush(), client.pack()]);
      if (type !== "post") port.dispatchEvent(new Event(type));
      assert.deepEqual((await pending).map(result => result.status), ["rejected", "rejected", "rejected"]);
      assert.equal(errors.length, 1); assert.equal(client.advance(8), false); assert.deepEqual(game, original);
      port.dispatchEvent(new Event("error")); assert.equal(errors.length, 1);
    } finally { client.dispose(); }
    assert.equal(port.terminated, 1);
  }
});

test("a worker that stops replying times out every receipt and late acknowledgements stay ignored", async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { game, port, client, errors } = setup();
  try {
    await port.next(); const original = structuredClone(game);
    const pending = Promise.allSettled([client.command("germany", { kind: "production", cityId: "germany-0", recruit: "heavy" }), client.flush(), client.pack()]);
    context.mock.timers.tick(14999); assert.deepEqual(errors, []);
    context.mock.timers.tick(1);
    assert.deepEqual((await pending).map(result => result.status), ["rejected", "rejected", "rejected"]);
    assert.equal(errors.length, 1); assert.equal(client.advance(1), false);
    await port.next(); assert.deepEqual(game, original, "an abandoned generation cannot apply late worker mutation");
  } finally { client.dispose(); }
});

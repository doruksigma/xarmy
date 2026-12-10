import assert from "node:assert/strict";
import test from "node:test";
import { createWorldGame } from "./engine";
import { createWorldDecodeRuntime } from "./online-decode-runtime";
import type { WorldDecodeRequest, WorldDecodeResponse } from "./online-decode-runtime";
import { createWorldOnlineDecoder } from "./online-decoder";
import { packWorld } from "./online-protocol";

const baseline = createWorldGame("germany", "decode-test", ["germany", "france"]);
baseline.units = baseline.units.slice(0, 8);
class Port extends EventTarget {
  readonly runtime = createWorldDecodeRuntime();
  requests: WorldDecodeRequest[] = [];
  terminated = 0;
  postMessage(value: WorldDecodeRequest) { this.requests.push(structuredClone(value)); }
  terminate() { this.terminated++; }
  process(): WorldDecodeResponse {
    const request = this.requests.shift(); assert.ok(request);
    const reply = this.runtime.handle(request);
    return structuredClone(reply.message, { transfer: reply.transfer });
  }
  deliver(value = this.process()) { this.dispatchEvent(new MessageEvent("message", { data: value })); }
}

test("online decoding is lossless and commits only after the caller applies controls", async () => {
  const port = new Port(), decoder = createWorldOnlineDecoder(() => port), source = structuredClone(baseline);
  try {
    const first = decoder.decode(packWorld(source), "germany", "france"); port.deliver();
    const commit = await first; assert.ok(commit); const mirror = commit();
    assert.deepEqual(mirror, source);
    const units = mirror.units, firstUnit = units[0], territory = mirror.territory;
    source.elapsed = 1; source.units[0].hp -= 1; source.units[0].morale = 42;
    source.units[0].order = { mode: "move", point: { x: source.units[0].x + 1, y: source.units[0].y } };
    source.units[0].path = [source.units[0].order.point];
    const next = decoder.decode(packWorld(source), "germany", "france"), reply = port.process();
    assert.notEqual(reply.packet?.base, null, "subsequent packets are deltas");
    assert.equal(reply.packet?.territory.full, undefined);
    port.deliver(reply); const commitNext = await next; assert.ok(commitNext);
    assert.equal(mirror.elapsed, 0, "even a completed decode cannot mutate the displayed state early");
    assert.notEqual(mirror.units[0].hp, source.units[0].hp);
    assert.equal(commitNext(), mirror); assert.deepEqual(mirror, source);
    assert.equal(mirror.units, units); assert.equal(mirror.units[0], firstUnit); assert.equal(mirror.territory, territory);
    assert.throws(commitNext, /iptal/, "a delta cannot be committed twice");
  } finally { decoder.dispose(); }
  assert.equal(port.terminated, 1);
});

test("invalid packets and unexpected human countries do not advance the decoder baseline", async () => {
  const port = new Port(), decoder = createWorldOnlineDecoder(() => port);
  try {
    const first = decoder.decode(packWorld(baseline), "germany", "france"); port.deliver(); (await first)!();
    for (const [value, guest] of [[{}, "france"], [packWorld(baseline), "oman"]] as const) {
      const invalid = decoder.decode(value, "germany", guest); port.deliver(); assert.equal(await invalid, null);
    }
    const next = decoder.decode(packWorld(baseline), "germany", "france"), reply = port.process();
    assert.equal(reply.packet?.base, 1); port.deliver(reply); assert.deepEqual((await next)!(), baseline);
  } finally { decoder.dispose(); }
});

test("an uncommitted snapshot is replaced by a full rebase, never applied out of order", async () => {
  const port = new Port(), decoder = createWorldOnlineDecoder(() => port);
  try {
    const first = decoder.decode(packWorld(baseline), "germany", "france"); port.deliver(); const stale = (await first)!;
    const source = structuredClone(baseline); source.elapsed = 2;
    const next = decoder.decode(packWorld(source), "germany", "france"), reply = port.process();
    assert.equal(reply.packet?.base, null); port.deliver(reply);
    assert.throws(stale, /iptal/); assert.deepEqual((await next)!(), source);
  } finally { decoder.dispose(); }
});

test("disposing a decoder rejects pending work and prevents late commits", async () => {
  const port = new Port(), decoder = createWorldOnlineDecoder(() => port);
  const pending = decoder.decode(packWorld(baseline), "germany", "france"), rejection = assert.rejects(pending, /iptal/);
  const reply = port.process(); decoder.dispose(); port.deliver(reply); await rejection;
  assert.equal(port.terminated, 1); await assert.rejects(decoder.decode(packWorld(baseline), "germany", "france"), /iptal/);
  const secondPort = new Port(), second = createWorldOnlineDecoder(() => secondPort);
  const ready = second.decode(packWorld(baseline), "germany", "france"); secondPort.deliver(); const commit = (await ready)!;
  second.dispose(); assert.throws(commit, /iptal/);
});

test("worker failure retries with the same strict decoder without reusing a partial baseline", async () => {
  const port = new Port(), decoder = createWorldOnlineDecoder(() => port);
  try {
    const pending = decoder.decode(packWorld(baseline), "germany", "france"), failure = assert.rejects(pending, /yeniden/);
    port.dispatchEvent(new Event("error")); await failure; assert.equal(port.terminated, 1);
    assert.deepEqual((await decoder.decode(packWorld(baseline), "germany", "france"))!(), baseline);
    assert.equal(await decoder.decode(packWorld(baseline), "germany", "oman"), null);
  } finally { decoder.dispose(); }
});

test("unavailable workers preserve strict decoding and legacy optional fields", async () => {
  const decoder = createWorldOnlineDecoder(() => { throw new Error("blocked worker"); });
  try {
    const legacy = structuredClone(baseline); delete legacy.options; delete legacy.groups; delete legacy.aircraftBalance;
    assert.deepEqual((await decoder.decode(packWorld(legacy), "germany", "france"))!(), legacy);
    assert.equal(await decoder.decode({ version: 1 }, "germany", "france"), null);
  } finally { decoder.dispose(); }
});

test("host rollback uses a full checkpoint even when local simulation mutated unchanged canonical fields", async () => {
  const port = new Port(), decoder = createWorldOnlineDecoder(() => port, { fullSnapshots: true });
  try {
    const first = decoder.decode(packWorld(baseline), "germany", "france"); port.deliver(); const mirror = (await first)!();
    mirror.elapsed += 5; mirror.cities[0].production += 5; mirror.countries.germany.losses++;
    mirror.units[0].hp--; mirror.units[0].path = [{ x: 1, y: 1 }]; mirror.units[0].order = { mode: "move", point: { x: 1, y: 1 } };
    mirror.units.push({ ...mirror.units[0], id: mirror.nextId++ });
    const next = decoder.decode(packWorld(baseline), "germany", "france"), reply = port.process();
    assert.equal(reply.packet?.base, null); port.deliver(reply); assert.deepEqual((await next)!(), baseline);
  } finally { decoder.dispose(); }
});

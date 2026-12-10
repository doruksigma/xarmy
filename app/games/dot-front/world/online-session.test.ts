import test from "node:test";
import assert from "node:assert/strict";
import { createWorldGame } from "./engine";
import { applyWorldCommand } from "./commands";
import type { WorldGame } from "./types";
import { connectRoom, createRoom, joinRoom, restoreRoomSession, clearRoomSession } from "./online-session";
import type { OnlineEnvironment } from "./online-session";
import { packWorld, unpackWorld, MAX_WORLD_RESPONSE_BYTES } from "./online-protocol";
import type { WorldRoomAction, WorldRoomSession, WorldRoomView } from "./online-types";
import { WORLD_ONLINE_SESSION_KEY } from "./online-types";
import { getWorldSimulationAuthority, registerWorldSimulationAuthority } from "./authority-registry";
import type { WorldSimulationAuthority } from "./authority-registry";

function campaign(id: string): WorldGame {
  const game = createWorldGame("germany", id); game.humanCountries = ["germany", "france"]; return game;
}

const host: WorldRoomSession = { code: "123456", token: "a".repeat(43), role: "host" };
const guest: WorldRoomSession = { ...host, role: "guest" };
const response = (room: WorldRoomView) => new Response(JSON.stringify({ room }), { status: 200 });
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
function view(match: WorldGame, session = host): WorldRoomView {
  return { code: session.code, role: session.role, mode: "world-1936", country: session.role === "host" ? "germany" : "france", hostCountry: "germany", guestCountry: "france", status: "playing", revision: 1,
    controlVersion: 1, paused: false, speed: 1, hostPresent: true, guestPresent: true, guestJoined: true,
    snapshot: packWorld(match), snapshotSeq: 1, commands: [], guestSeq: 0, ack: 0, expiresAt: Date.now() + 60000 };
}
function harness(handler: (body: WorldRoomAction, init: RequestInit) => Promise<Response> | Response) {
  let sequence = 0, visible = true;
  const clock = { now: 0 };
  const timers = new Map<number, { callback(): void; delay: number }>();
  const requests: { body: WorldRoomAction; init: RequestInit; url: string }[] = [];
  const visibility = new Set<() => void>(), pagehide = new Set<() => void>();
  const environment: OnlineEnvironment = {
    fetch: async (_input, init = {}) => {
      const body = JSON.parse(String(init.body)) as WorldRoomAction;
      requests.push({ body, init, url: String(_input) }); return handler(body, init);
    },
    setTimer(callback, delay) { const id = ++sequence; timers.set(id, { callback, delay }); return id as unknown as ReturnType<typeof setTimeout>; },
    clearTimer(timer) { timers.delete(timer as unknown as number); },
    now: () => clock.now, visible: () => visible,
    watchVisibility(callback) { visibility.add(callback); return () => { visibility.delete(callback); }; },
    watchPageHide(callback) { pagehide.add(callback); return () => { pagehide.delete(callback); }; },
  };
  return { environment, requests, timers, visibility, pagehide, clock,
    async poll() {
      const entry = [...timers.entries()].sort((a, b) => a[1].delay - b[1].delay)[0];
      assert.ok(entry, "a poll is scheduled"); clock.now += entry[1].delay; timers.delete(entry[0]); entry[1].callback(); await flush();
    },
    async hide() { visible = false; visibility.forEach(callback => callback()); await flush(); },
    async show() { visible = true; visibility.forEach(callback => callback()); await flush(); },
  };
}

test("worker authority registration is game-local and an old lifecycle cannot remove its successor", () => {
  const game = campaign("worker-registry"), another = campaign("worker-registry-other");
  const first: WorldSimulationAuthority = { async command() { return true; }, async flush() {}, replace() {} };
  const second = { ...first };
  const clearFirst = registerWorldSimulationAuthority(game, first);
  assert.equal(getWorldSimulationAuthority(game), first); assert.equal(getWorldSimulationAuthority(another), undefined);
  const clearSecond = registerWorldSimulationAuthority(game, second);
  clearFirst(); assert.equal(getWorldSimulationAuthority(game), second);
  clearSecond(); assert.equal(getWorldSimulationAuthority(game), undefined);
});

test("guest commands are acknowledged only after the worker applies them and its checkpoint is flushed", async () => {
  const game = campaign("worker-guest-ack"), remote = view(game), id = game.units.find(unit => unit.country === "france")!.id;
  remote.commands = [{ seq: 1, command: { kind: "stance", ids: [id], stance: "hold" } }]; remote.guestSeq = 1;
  let finish: (() => void) | undefined, commands = 0, packed = 0, flushed = false;
  const unregister = registerWorldSimulationAuthority(game, {
    command(actor, command) { commands++; return new Promise(resolve => { finish = () => resolve(applyWorldCommand(game, actor, command)); }); },
    async flush() { flushed = true; }, replace() {},
    async pack() { assert.equal(flushed, true); packed++; return packWorld(game); },
  });
  const h = harness(body => {
    if (body.action === "sync" && body.snapshot) { remote.snapshot = body.snapshot; remote.snapshotSeq = body.snapshotSeq!; remote.ack = body.ack!; }
    return response(remote);
  });
  const controller = connectRoom(host, { view() {}, status() {} }, h.environment);
  try {
    controller.attach(game); await h.poll(); assert.equal(commands, 1);
    await h.poll(); assert.equal(h.requests.length, 1, "no upload or early ack while application is pending");
    assert.equal(remote.ack, 0); finish!(); await flush();
    assert.equal(remote.ack, 1); assert.equal(packed, 1);
    assert.equal(unpackWorld(remote.snapshot)!.units.find(unit => unit.id === id)!.stance, "manual");
    await h.poll(); assert.equal(commands, 1, "duplicate guest delivery is never re-enqueued");
  } finally { controller.dispose(); unregister(); }
});

test("host pause checkpoints wait for pending worker orders before freezing the relay", async () => {
  const game = campaign("worker-own-pause"), remote = view(game), id = game.units.find(unit => unit.country === "germany")!.id;
  let finish: (() => void) | undefined;
  const unregister = registerWorldSimulationAuthority(game, {
    command(actor, command) { return new Promise(resolve => { finish = () => resolve(applyWorldCommand(game, actor, command)); }); },
    async flush() {}, replace() {}, async pack() { return packWorld(game); },
  });
  const h = harness(body => {
    if (body.action === "sync" && body.snapshot) { remote.snapshot = body.snapshot; remote.snapshotSeq = body.snapshotSeq!; remote.ack = body.ack!; }
    if (body.action === "pause") { remote.paused = true; remote.controlVersion++; }
    return response(remote);
  });
  const controller = connectRoom(host, { view() {}, status() {} }, h.environment);
  try {
    controller.attach(game); await h.poll();
    controller.command({ kind: "group-create", ids: [id], name: "İşçi emri", color: "#60a5fa" });
    const pause = controller.action({ action: "pause" }); await h.poll();
    assert.equal(h.requests.length, 1); assert.equal(remote.paused, false);
    finish!(); await pause;
    assert.deepEqual(h.requests.slice(-2).map(request => request.body.action), ["sync", "pause"]);
    assert.equal(unpackWorld(remote.snapshot)!.groups?.[0].name, "İşçi emri"); assert.equal(remote.paused, true);
  } finally { controller.dispose(); unregister(); }
});

test("a host hidden or disposed during an asynchronous worker checkpoint never uploads that frame", async () => {
  for (const action of ["hide", "dispose"] as const) {
    const game = campaign(`worker-lifecycle-${action}`), remote = view(game);
    let finish: (() => void) | undefined;
    const unregister = registerWorldSimulationAuthority(game, {
      async command() { return true; }, flush() { return new Promise(resolve => { finish = resolve; }); }, replace() {},
    });
    const h = harness(() => response(remote)), controller = connectRoom(host, { view() {}, status() {} }, h.environment);
    try {
      controller.attach(game); await h.poll(); await h.poll();
      assert.equal(h.requests.length, 1); assert.ok(finish);
      if (action === "hide") await h.hide(); else controller.dispose();
      finish!(); await flush();
      assert.ok(h.requests.every(request => request.body.action !== "sync" || !request.body.snapshot), action);
      if (action === "hide") { const body = h.requests.at(-1)!.body; assert.equal(body.action === "sync" && body.present, false); }
      else assert.equal(h.requests.length, 1);
    } finally { controller.dispose(); unregister(); }
  }
});

test("a failed worker command uses a recovery heartbeat and never acknowledges an unapplied guest intent", async () => {
  const game = campaign("worker-command-recovery"), remote = view(game), id = game.units.find(unit => unit.country === "france")!.id;
  remote.commands = [{ seq: 1, command: { kind: "stance", ids: [id], stance: "hold" } }]; remote.guestSeq = 1;
  let fail = true, replacements = 0;
  const statuses: string[] = [];
  const unregister = registerWorldSimulationAuthority(game, {
    async command(actor, command) { if (fail) { fail = false; throw new Error("worker stopped"); } return applyWorldCommand(game, actor, command); },
    async flush() {}, replace() { replacements++; assert.equal(game.elapsed, 0); },
  });
  const h = harness(body => {
    if (body.action === "sync" && body.snapshot) { remote.snapshot = body.snapshot; remote.snapshotSeq = body.snapshotSeq!; remote.ack = body.ack!; }
    return response(remote);
  });
  const controller = connectRoom(host, { view() {}, status(value) { statuses.push(value); } }, h.environment);
  try {
    controller.attach(game); await h.poll(); assert.equal(remote.ack, 0); assert.equal(statuses.at(-1), "reconnecting");
    await h.poll(); assert.deepEqual(h.requests.at(-1)!.body, { action: "sync", present: true });
    assert.equal(replacements, 2, "initial load and canonical recovery reset the worker");
    await h.poll(); assert.equal(remote.ack, 1);
    assert.equal(unpackWorld(remote.snapshot)!.units.find(unit => unit.id === id)!.stance, "manual");
  } finally { controller.dispose(); unregister(); }
});

test("canonical rollback resets worker generation after mirror replacement and ignores superseded command failures", async () => {
  const game = campaign("worker-rollback-race"), remote = view(game), id = game.units.find(unit => unit.country === "germany")!.id;
  let releaseResponse: ((value: Response) => void) | undefined, rejectCommand: ((error: Error) => void) | undefined;
  const statuses: string[] = [];
  const unregister = registerWorldSimulationAuthority(game, {
    command() { return new Promise((_resolve, reject) => { rejectCommand = reject; }); },
    async flush() {}, replace() { assert.equal(game.elapsed, 0, "canonical mirror is installed first"); rejectCommand?.(new Error("superseded generation")); },
  });
  const h = harness(body => body.action === "sync" && body.snapshot ? new Promise(resolve => { releaseResponse = resolve; }) : response(remote));
  const controller = connectRoom(host, { view() {}, status(value) { statuses.push(value); } }, h.environment);
  try {
    controller.attach(game); await h.poll(); game.elapsed = 1; await h.poll(); assert.ok(releaseResponse);
    controller.command({ kind: "stance", ids: [id], stance: "hold" });
    remote.paused = true; remote.controlVersion++; releaseResponse!(response(remote)); await flush();
    assert.equal(game.elapsed, 0); assert.equal(statuses.at(-1), "connected");
    assert.ok(!statuses.includes("reconnecting"), "old generation rejection cannot poison the restored connection");
  } finally { controller.dispose(); unregister(); }
});

test("host applies queued guest commands once and publishes their ack with the authoritative snapshot", async () => {
  const match = campaign("host-ordering"), remote = view(match);
  const enemy = match.units.find(unit => unit.country === "france")!;
  remote.commands = [{ seq: 1, command: { kind: "stance", ids: [enemy.id], stance: "hold" } }]; remote.guestSeq = 1;
  const h = harness(body => {
    if (body.action === "sync" && body.snapshot) { remote.snapshot = body.snapshot; remote.snapshotSeq = body.snapshotSeq!; remote.ack = body.ack!; }
    return response(remote);
  });
  const controller = connectRoom(host, { view() {}, status() {} }, h.environment);
  controller.attach(match); await h.poll();
  assert.equal(match.units.find(unit => unit.id === enemy.id)!.order.mode, "hold");
  assert.equal(match.units.find(unit => unit.id === enemy.id)!.stance, "manual");
  await h.poll();
  const body = h.requests[1].body;
  assert.equal(body.action, "sync");
  if (body.action !== "sync") throw new Error();
  assert.equal(body.ack, 1); assert.equal(body.snapshotSeq, 2); assert.ok(body.snapshot);
  match.units.find(unit => unit.id === enemy.id)!.stance = "defend";
  await h.poll();
  assert.equal(match.units.find(unit => unit.id === enemy.id)!.stance, "defend", "duplicate queue delivery is not reapplied");
  controller.dispose();
});

test("host rolls back rejected control-version uploads and replays only unacknowledged commands after resume", async () => {
  const match = campaign("rollback");
  match.cities[0].production = 17; match.cities[1].production = 43;
  const remote = view(match);
  const enemy = match.units.find(unit => unit.country === "france")!;
  const replacements: WorldGame[] = [], pauses: boolean[] = [];
  let reject = false;
  const h = harness(body => {
    if (reject && body.action === "sync" && body.snapshot) { remote.controlVersion++; remote.paused = true; reject = false; }
    else if (body.action === "resume") { remote.controlVersion++; remote.paused = false; }
    else if (body.action === "sync" && body.snapshot) { remote.snapshot = body.snapshot; remote.snapshotSeq = body.snapshotSeq!; remote.ack = body.ack!; }
    return response(remote);
  });
  const controller = connectRoom(host, { view(room) { pauses.push(room.paused); }, status() {}, replaceSnapshot(snapshot) { replacements.push(snapshot); } }, h.environment);
  controller.attach(match); await h.poll();
  remote.commands = [{ seq: 1, command: { kind: "stance", ids: [enemy.id], stance: "hold" } }]; remote.guestSeq = 1;
  await h.poll(); // Apply intent after the previous snapshot was accepted.
  match.elapsed = 42; match.cities[0].production = 54; match.cities[1].production = 59;
  reject = true; await h.poll();
  assert.equal(match.elapsed, 0, "rejected simulation progress is restored to server state");
  assert.equal(match.cities[0].production, 17); assert.equal(match.cities[1].production, 43);
  assert.equal(match.units.find(unit => unit.id === enemy.id)!.stance, "defend", "unacknowledged intent waits while paused");
  assert.equal(pauses.at(-1), true); assert.ok(replacements.length >= 2);
  const resumed = controller.action({ action: "resume" }); await h.poll(); await resumed;
  assert.equal(match.cities[0].production, 17); assert.equal(match.cities[1].production, 43);
  assert.equal(match.units.find(unit => unit.id === enemy.id)!.stance, "manual", "intent replays from server ack after resume");
  await h.poll();
  const body = h.requests.at(-1)!.body;
  assert.equal(body.action === "sync" && body.ack, 1);
  controller.dispose();
});

test("host pause and speed controls commit recent orders before changing controls instead of erasing them", async () => {
  for (const control of [{ action: "pause" }, { action: "speed", speed: 2 }] as const) {
    const game = campaign(`own-control-${control.action}`), remote = view(game);
    const own = game.units.find(unit => unit.country === "germany")!;
    const h = harness(body => {
      if (body.action === "sync" && body.snapshot) {
        remote.snapshot = body.snapshot; remote.snapshotSeq = body.snapshotSeq!; remote.ack = body.ack!;
      } else if (body.action === "pause") { remote.controlVersion++; remote.paused = true; }
      else if (body.action === "speed") { remote.controlVersion++; remote.speed = body.speed; }
      else if (body.action === "resume") { remote.controlVersion++; remote.paused = false; }
      return response(remote);
    });
    const controller = connectRoom(host, { view() {}, status() {} }, h.environment);
    controller.attach(game); await h.poll();
    game.elapsed = .5;
    controller.command({ kind: "group-create", ids: [own.id], name: "Yeni emir", color: "#60a5fa" });
    const pending = controller.action(control); await h.poll(); await pending;
    assert.equal(game.elapsed, .5, control.action); assert.equal(game.groups?.[0].name, "Yeni emir", control.action);
    assert.deepEqual(h.requests.slice(-2).map(item => item.body.action), ["sync", control.action]);
    assert.equal(unpackWorld(remote.snapshot)!.groups?.[0].name, "Yeni emir");
    if (control.action === "pause") {
      const resume = controller.action({ action: "resume" }); await h.poll(); await resume;
      assert.equal(game.elapsed, .5); assert.equal(game.groups?.[0].name, "Yeni emir");
    }
    controller.dispose();
  }
});

test("a checkpointed speed change keeps later local frames and applies newly arrived guest intent only once", async () => {
  const game = campaign("speed-checkpoint-latency"), remote = view(game);
  const own = game.units.find(unit => unit.country === "germany")!, guestUnit = game.units.find(unit => unit.country === "france")!;
  let groupAtControl: NonNullable<WorldGame["groups"]>[number] | undefined;
  const h = harness(body => {
    if (body.action === "sync" && body.snapshot) {
      remote.snapshot = body.snapshot; remote.snapshotSeq = body.snapshotSeq!; remote.ack = body.ack!;
      remote.commands = [{ seq: 1, command: { kind: "group-create", ids: [guestUnit.id], name: "Bir kez", color: "#ff0000" } }]; remote.guestSeq = 1;
    } else if (body.action === "speed") {
      game.elapsed = .8; groupAtControl = game.groups!.find(group => group.country === "france");
      remote.controlVersion++; remote.speed = body.speed;
    }
    return response(remote);
  });
  const controller = connectRoom(host, { view() {}, status() {} }, h.environment);
  controller.attach(game); await h.poll(); game.elapsed = .5;
  controller.command({ kind: "group-create", ids: [own.id], name: "Host", color: "#60a5fa" });
  const speed = controller.action({ action: "speed", speed: 2 }); await h.poll(); await speed;
  assert.equal(game.elapsed, .8); assert.equal(game.groups!.length, 2);
  assert.equal(game.groups!.find(group => group.country === "france"), groupAtControl);
  assert.equal(game.nextGroupId, 3);
  await h.poll();
  assert.equal(remote.ack, 1); assert.deepEqual(unpackWorld(remote.snapshot), game);
  controller.dispose();
});

test("a remote pause racing the local control checkpoint still rolls back rejected state", async () => {
  const game = campaign("control-checkpoint-race"), remote = view(game), own = game.units.find(unit => unit.country === "germany")!;
  const h = harness(body => {
    if (body.action === "sync" && body.snapshot) { remote.controlVersion++; remote.paused = true; }
    else if (body.action === "speed") { remote.controlVersion++; remote.speed = body.speed; }
    return response(remote);
  });
  const controller = connectRoom(host, { view() {}, status() {} }, h.environment);
  controller.attach(game); await h.poll(); game.elapsed = .5;
  controller.command({ kind: "group-create", ids: [own.id], name: "Reddedilen", color: "#60a5fa" });
  const speed = controller.action({ action: "speed", speed: 2 }); await h.poll(); await speed;
  assert.equal(game.elapsed, 0); assert.equal(game.groups, undefined); assert.equal(remote.paused, true);
  assert.deepEqual(game, unpackWorld(remote.snapshot));
  controller.dispose();
});

test("pause stays usable when its checkpoint is rejected for storage size", async () => {
  const game = campaign("pause-rejected-checkpoint"), remote = view(game);
  const h = harness(body => {
    if (body.action === "sync" && body.snapshot) return new Response(JSON.stringify({ error: "Snapshot too large" }), { status: 413 });
    if (body.action === "pause") { remote.controlVersion++; remote.paused = true; }
    return response(remote);
  });
  const controller = connectRoom(host, { view() {}, status() {} }, h.environment);
  controller.attach(game); await h.poll(); game.elapsed = .5;
  const pause = controller.action({ action: "pause" }); await h.poll(); await pause;
  assert.equal(remote.paused, true); assert.equal(game.elapsed, 0);
  assert.deepEqual(h.requests.slice(-2).map(item => item.body.action), ["sync", "pause"]);
  controller.dispose();
});

test("host rollback removes optimistic tactical fields absent from the accepted snapshot before replaying guest groups", async () => {
  const match = campaign("rollback-optional-state"), remote = view(match), seen: WorldGame[] = [];
  const blue = match.units.find(unit => unit.country === "germany")!, red = match.units.find(unit => unit.country === "france")!;
  let reject = false;
  const h = harness(body => {
    if (reject && body.action === "sync" && body.snapshot) {
      remote.controlVersion++; remote.paused = true; reject = false;
    } else if (body.action === "resume") { remote.controlVersion++; remote.paused = false; }
    else if (body.action === "sync" && body.snapshot) {
      remote.snapshot = body.snapshot; remote.snapshotSeq = body.snapshotSeq!; remote.ack = body.ack!;
    }
    return response(remote);
  });
  const controller = connectRoom(host, { view() {}, status() {}, replaceSnapshot(value) { seen.push(value); } }, h.environment);
  controller.attach(match); await h.poll();
  controller.command({ kind: "group-create", ids: [blue.id], name: "Yerel grup", color: "#60a5fa" });
  controller.command({ kind: "offer", target: "france", treaty: "alliance" });
  assert.ok(applyWorldCommand(match, "france", { kind: "respond", offerId: match.offers![0].id, accept: true }));
  controller.command({ kind: "offer", target: "france", treaty: "nonaggression" });
  assert.equal(match.groups!.length, 1); assert.equal(match.treaties!.length, 1); assert.equal(match.offers!.length, 1);
  remote.commands = [{ seq: 1, command: { kind: "group-create", ids: [red.id], name: "Misafir grubu", color: "#ff0000" } }];
  remote.guestSeq = 1;
  reject = true; await h.poll();
  assert.deepEqual(match, unpackWorld(remote.snapshot));
  for (const key of ["groups", "nextGroupId", "treaties", "offers", "nextOfferId"]) assert.equal(Object.hasOwn(match, key), false, key);
  assert.ok(seen.every(snapshot => snapshot === match));
  const resumed = controller.action({ action: "resume" }); await h.poll(); await resumed;
  assert.equal(match.groups!.length, 1); assert.equal(match.groups![0].country, "france");
  assert.equal(match.groups![0].id, 1); assert.equal(match.nextGroupId, 2);
  assert.equal(match.offers, undefined); assert.equal(match.treaties, undefined);
  await h.poll();
  assert.equal(remote.ack, 1); assert.deepEqual(unpackWorld(remote.snapshot), match);
  controller.dispose();
});

test("a newer guest snapshot clears removed tactical fields on the attached game instead of merging stale groups or offers", async () => {
  const game = campaign("guest-removed-state"), blue = game.units.find(unit => unit.country === "germany")!;
  assert.ok(applyWorldCommand(game, "germany", { kind: "group-create", ids: [blue.id], name: "Eski grup", color: "#60a5fa" }));
  assert.ok(applyWorldCommand(game, "germany", { kind: "offer", target: "france", treaty: "alliance" }));
  game.treaties = [{ kind: "access", a: "germany", b: "france", at: 0 }];
  game.options = { difficulty: "normal", fog: false }; game.productionCursor = 2;
  const remote = view(game, guest), seen: WorldGame[] = [], h = harness(() => response(remote));
  const controller = connectRoom(guest, { view() {}, status() {}, replaceSnapshot(value) { seen.push(value); } }, h.environment);
  controller.attach(game); await h.poll();
  const newer = campaign("guest-removed-state"); newer.elapsed = .1;
  remote.snapshot = packWorld(newer); remote.snapshotSeq++;
  await h.poll();
  assert.deepEqual(game, newer); assert.equal(seen.length, 2); assert.ok(seen.every(value => value === game));
  for (const key of ["options", "groups", "nextGroupId", "treaties", "offers", "nextOfferId", "productionCursor"]) {
    assert.equal(Object.hasOwn(game, key), false, key);
  }
  assert.deepEqual(game.humanCountries, ["germany", "france"]); assert.equal(game.player, "germany");
  controller.dispose();
});

test("guest sends intent without mutating simulation, retries the same sequence and cannot control the host or blue units", async () => {
  const match = campaign("guest-authority"), remote = view(match, guest);
  const red = match.units.find(unit => unit.country === "france")!, blue = match.units.find(unit => unit.country === "germany")!;
  const snapshots: WorldGame[] = [], statuses: string[] = [];
  let fail = true;
  const h = harness(body => {
    if (body.action === "sync" && body.commands?.length) {
      if (fail) { fail = false; throw new Error("offline"); }
      remote.guestSeq = body.commands.at(-1)!.seq;
    }
    return response(remote);
  });
  const controller = connectRoom(guest, { view() {}, status(value) { statuses.push(value); }, replaceSnapshot(value) { snapshots.push(value); } }, h.environment);
  controller.attach(match); await h.poll();
  controller.command({ kind: "stance", ids: [blue.id], stance: "hold" });
  await assert.rejects(controller.action({ action: "speed", speed: 3 }), /sahibine/);
  await assert.rejects(controller.action({ action: "resume" }), /sahibine/);
  controller.command({ kind: "stance", ids: [red.id], stance: "hold" });
  assert.equal(match.units.find(unit => unit.id === red.id)!.stance, "defend", "guest does not locally apply an order");
  await h.poll(); assert.equal(statuses.at(-1), "reconnecting");
  await h.poll(); assert.equal(statuses.at(-1), "connected");
  const sent = h.requests.filter(item => item.body.action === "sync" && item.body.commands?.length);
  assert.equal(sent.length, 2); assert.deepEqual(sent[0].body, sent[1].body);
  assert.equal(sent[0].body.action === "sync" && sent[0].body.commands?.[0].seq, 1);
  assert.ok(h.requests.every(item => item.body.action !== "sync" || !item.body.snapshot));
  assert.equal(snapshots.length, 1, "unchanged snapshot sequence never rebuilds guest state");
  controller.dispose();
});

test("polling never overlaps; dispose aborts requests, timers and presence listeners", async () => {
  const match = campaign("cleanup"), remote = view(match);
  let finish: ((response: Response) => void) | undefined;
  const h = harness(() => new Promise<Response>(resolve => { finish = resolve; }));
  const statuses: string[] = [];
  const controller = connectRoom(host, { view() {}, status(value) { statuses.push(value); } }, h.environment);
  controller.attach(match); await h.poll();
  assert.equal(h.requests.length, 1);
  assert.equal(h.timers.size, 1, "only request timeout remains while fetch is pending");
  const signal = h.requests[0].init.signal!;
  controller.dispose(); assert.equal(signal.aborted, true);
  assert.equal(h.timers.size, 0, "dispose immediately clears the request timeout");
  assert.equal(h.visibility.size, 0); assert.equal(h.pagehide.size, 0);
  finish!(response(remote)); await flush();
  assert.equal(h.timers.size, 0); assert.deepEqual(statuses, []);
});

test("hidden tabs announce absent presence without publishing simulation or commands", async () => {
  const match = campaign("presence"), remote = view(match);
  const statuses: string[] = [];
  const h = harness(() => response(remote));
  const controller = connectRoom(host, { view() {}, status(value) { statuses.push(value); } }, h.environment);
  controller.attach(match); await h.poll(); await h.hide();
  assert.equal(statuses.at(-1), "reconnecting");
  const goodbye = h.requests.at(-1)!;
  assert.deepEqual(goodbye.body, { action: "sync", present: false }); assert.equal(goodbye.init.keepalive, true);
  await h.poll();
  assert.deepEqual(h.requests.at(-1)!.body, { action: "sync", present: false });
  controller.dispose();
});

test("a lost accepted host response retries the exact snapshot and restores from the acknowledged server frame", async () => {
  const match = campaign("lost-host-response"), remote = view(match);
  let lose = true;
  const h = harness(body => {
    if (body.action === "sync" && body.snapshot && body.snapshotSeq! > remote.snapshotSeq) {
      remote.snapshot = body.snapshot; remote.snapshotSeq = body.snapshotSeq!; remote.ack = body.ack!;
      if (lose) { lose = false; throw new Error("response lost after commit"); }
    }
    return response(remote);
  });
  const controller = connectRoom(host, { view() {}, status() {} }, h.environment);
  controller.attach(match); await h.poll();
  match.elapsed = 10; await h.poll();
  match.elapsed = 14; // Simulation had run while the unanswered request was in flight.
  await h.poll();
  assert.deepEqual(h.requests[1].body, h.requests[2].body, "snapshot seq has one immutable payload until acknowledged");
  assert.equal(match.elapsed, 10, "recovery rolls back unpublished progress even when the returned sequence matches");
  controller.dispose();
});

test("large guest intent bursts drain in bounded 32-command batches without sequence gaps", async () => {
  const match = campaign("batch"), remote = view(match, guest);
  const red = match.units.find(unit => unit.country === "france")!;
  const h = harness(body => {
    if (body.action === "sync" && body.commands?.length) remote.guestSeq = body.commands.at(-1)!.seq;
    return response(remote);
  });
  const controller = connectRoom(guest, { view() {}, status() {} }, h.environment);
  controller.attach(match); await h.poll();
  for (let i = 0; i < 50; i++) controller.command({ kind: "stance", ids: [red.id], stance: "hold" });
  await h.poll(); await h.poll();
  const batches = h.requests.flatMap(request => request.body.action === "sync" && request.body.commands ? [request.body.commands] : []);
  assert.deepEqual(batches.map(batch => batch.length), [32, 18]);
  assert.deepEqual(batches.flatMap(batch => batch.map(command => command.seq)), Array.from({ length: 50 }, (_, i) => i + 1));
  controller.dispose();
});

test("a stale ownership rejection drops poisoned intent, refreshes sequence and allows a new valid command", async () => {
  const match = campaign("rejection"), remote = view(match, guest);
  const red = match.units.find(unit => unit.country === "france")!;
  let reject = true;
  const h = harness(body => {
    if (body.action === "sync" && body.commands?.length) {
      if (reject) { reject = false; return new Response(JSON.stringify({ error: "city changed ownership" }), { status: 403 }); }
      remote.guestSeq = body.commands.at(-1)!.seq;
    }
    return response(remote);
  });
  const controller = connectRoom(guest, { view() {}, status() {} }, h.environment);
  controller.attach(match); await h.poll();
  controller.command({ kind: "stance", ids: [red.id], stance: "hold" }); await h.poll();
  await h.poll();
  assert.deepEqual(h.requests.at(-1)!.body, { action: "sync", present: true }, "recovery heartbeat does not replay the forbidden command");
  controller.command({ kind: "stance", ids: [red.id], stance: "hold" }); await h.poll();
  const body = h.requests.at(-1)!.body;
  assert.equal(body.action === "sync" && body.commands?.[0].seq, 1);
  controller.dispose();
});

test("room session recovery uses only its namespace, rejects corrupt data, and aborts access on unmount", async () => {
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage"), originalFetch = globalThis.fetch;
  const preserved = ["xarmy:dot-front:bot-save", "xarmy:dot-front:online-session-v1", "xarmy:dot-front:world-1936"];
  const data = new Map<string, string>(preserved.map(key => [key, "preserved"]));
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  } });
  try {
    data.set(WORLD_ONLINE_SESSION_KEY, JSON.stringify(guest)); assert.deepEqual(restoreRoomSession(), guest);
    for (const code of ["ABCDEF", "012345", "12345", "1234567", "123-45"]) {
      data.set(WORLD_ONLINE_SESSION_KEY, JSON.stringify({ ...guest, code }));
      assert.equal(restoreRoomSession(), null); assert.equal(data.has(WORLD_ONLINE_SESSION_KEY), false);
    }
    for (const token of ["a".repeat(32), "a".repeat(44), "a".repeat(42) + "+", "a".repeat(42) + "="]) {
      data.set(WORLD_ONLINE_SESSION_KEY, JSON.stringify({ ...guest, token }));
      assert.equal(restoreRoomSession(), null); assert.equal(data.has(WORLD_ONLINE_SESSION_KEY), false);
    }
    const urlToken = { ...guest, token: "a".repeat(41) + "-_" };
    data.set(WORLD_ONLINE_SESSION_KEY, JSON.stringify(urlToken)); assert.deepEqual(restoreRoomSession(), urlToken);
    data.set(WORLD_ONLINE_SESSION_KEY, JSON.stringify({ ...guest, country: "france" })); assert.equal(restoreRoomSession(), null);
    assert.equal(data.has(WORLD_ONLINE_SESSION_KEY), false);
    data.set(WORLD_ONLINE_SESSION_KEY, JSON.stringify(host)); clearRoomSession();
    for (const key of preserved) assert.equal(data.get(key), "preserved");
    data.set(WORLD_ONLINE_SESSION_KEY, "broken{"); assert.equal(restoreRoomSession(), null);
    assert.equal(data.has(WORLD_ONLINE_SESSION_KEY), false);
    globalThis.fetch = async (_url, init) => new Promise<Response>((_resolve, reject) => {
      init!.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    });
    const abort = new AbortController(), pending = createRoom("germany", abort.signal);
    abort.abort(); await assert.rejects(pending, /Aborted/);
    assert.equal(data.has(WORLD_ONLINE_SESSION_KEY), false);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalStorage) Object.defineProperty(globalThis, "sessionStorage", originalStorage);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});

test("guest snapshots update the same attached object and preserve the host's canonical player", async () => {
  const game = campaign("stable-guest"), remote = view(game, guest), seen: WorldGame[] = [];
  const h = harness(() => response(remote));
  const controller = connectRoom(guest, { view() {}, status() {}, replaceSnapshot(value) { seen.push(value); } }, h.environment);
  controller.attach(game); await h.poll();
  const next = campaign("stable-guest"); next.elapsed = 10; next.countries.france.money = 321;
  remote.snapshot = packWorld(next); remote.snapshotSeq++;
  await h.poll(); await h.poll();
  assert.equal(seen.length, 2); assert.ok(seen.every(snapshot => snapshot === game));
  assert.equal(game.player, "germany"); assert.equal(game.elapsed, 10); assert.equal(game.countries.france.money, 321);
  assert.deepEqual(game.humanCountries, ["germany", "france"]);
  assert.ok(h.requests.every(request => request.body.action !== "sync" || !request.body.snapshot));
  controller.dispose();
});

test("lobby country changes come from the room, not the persisted session or host canonical player", async () => {
  const game = campaign("changed-country"), remote = view(game, guest);
  remote.status = "waiting"; remote.snapshot = null; remote.snapshotSeq = 0; remote.paused = true;
  const h = harness(body => {
    if (body.action === "country") { remote.country = remote.guestCountry = body.country; remote.controlVersion++; }
    if (body.action === "sync" && body.commands?.length) remote.guestSeq = body.commands.at(-1)!.seq;
    return response(remote);
  });
  const controller = connectRoom(guest, { view() {}, status() {} }, h.environment);
  await h.poll();
  const changed = controller.action({ action: "country", country: "italy" }); await h.poll(); await changed;
  game.humanCountries = ["germany", "italy"];
  remote.status = "playing"; remote.paused = false; remote.controlVersion++;
  remote.snapshot = packWorld(game); remote.snapshotSeq = 1;
  controller.attach(game); await h.poll();
  const italy = game.units.find(unit => unit.country === "italy")!, france = game.units.find(unit => unit.country === "france")!;
  controller.command({ kind: "stance", ids: [france.id], stance: "hold" });
  controller.command({ kind: "stance", ids: [italy.id], stance: "hold" });
  await h.poll();
  const commands = h.requests.flatMap(request => request.body.action === "sync" ? request.body.commands ?? [] : []);
  assert.equal(commands.length, 1); assert.deepEqual(commands[0].command, { kind: "stance", ids: [italy.id], stance: "hold" });
  assert.equal(game.player, "germany"); assert.deepEqual(guest, { code: "123456", token: "a".repeat(43), role: "guest" });
  await assert.rejects(controller.action({ action: "country", country: "france" }), /lobide/);
  controller.dispose();
});

test("world polls at one second, commands wake immediately, and guest hidden tabs retain unsent intent", async () => {
  const game = campaign("world-cadence"), remote = view(game, guest);
  const h = harness(body => {
    if (body.action === "sync" && body.commands?.length) remote.guestSeq = body.commands.at(-1)!.seq;
    return response(remote);
  });
  const controller = connectRoom(guest, { view() {}, status() {} }, h.environment);
  controller.attach(game); await h.poll();
  assert.deepEqual([...h.timers.values()].map(timer => timer.delay), [1000]);
  const unit = game.units.find(unit => unit.country === "france")!;
  controller.command({ kind: "stance", ids: [unit.id], stance: "hold" });
  assert.deepEqual([...h.timers.values()].map(timer => timer.delay), [0]);
  await h.hide(); await h.poll();
  assert.deepEqual(h.requests.at(-1)!.body, { action: "sync", present: false });
  assert.ok(h.requests.every(request => request.body.action !== "sync" || !request.body.commands));
  await h.show(); await h.poll();
  const body = h.requests.at(-1)!.body;
  assert.equal(body.action === "sync" && body.commands?.[0].seq, 1);
  controller.dispose();
});

test("host reload restores server ack before replaying only the remaining guest intent", async () => {
  const game = campaign("reload-ack"), remote = view(game), seen: WorldGame[] = [];
  const unit = game.units.find(unit => unit.country === "france")!;
  remote.ack = 7; remote.guestSeq = 8;
  remote.commands = [
    { seq: 7, command: { kind: "stance", ids: [unit.id], stance: "attack" } },
    { seq: 8, command: { kind: "stance", ids: [unit.id], stance: "hold" } },
  ];
  const h = harness(body => {
    if (body.action === "sync" && body.snapshot) { remote.snapshot = body.snapshot; remote.snapshotSeq = body.snapshotSeq!; remote.ack = body.ack!; }
    return response(remote);
  });
  const controller = connectRoom(host, { view() {}, status() {}, replaceSnapshot(snapshot) { seen.push(snapshot); } }, h.environment);
  await h.poll(); assert.equal(seen.length, 1);
  assert.equal(seen[0].units.find(candidate => candidate.id === unit.id)!.stance, "manual");
  controller.attach(seen[0]); await h.poll();
  const body = h.requests.at(-1)!.body;
  assert.equal(body.action === "sync" && body.ack, 8);
  controller.dispose();
});

test("invalid canonical identity and bounded streamed errors never replace a valid guest game", async () => {
  const game = campaign("invalid-frame"), remote = view(game, guest), statuses: string[] = [];
  let mode: "valid" | "wrong-country" | "too-large" = "valid", cancelled = false;
  const h = harness(() => {
    if (mode === "too-large") return new Response(new ReadableStream<Uint8Array>({
      start(stream) { stream.enqueue(new Uint8Array(MAX_WORLD_RESPONSE_BYTES / 2)); stream.enqueue(new Uint8Array(MAX_WORLD_RESPONSE_BYTES / 2 + 1)); },
      cancel() { cancelled = true; },
    }));
    if (mode === "wrong-country") {
      const wrong = campaign("invalid-frame"); wrong.player = "france"; wrong.humanCountries = ["france", "germany"];
      return response({ ...remote, snapshot: packWorld(wrong), snapshotSeq: 2 });
    }
    return response(remote);
  });
  let replaced = 0;
  const controller = connectRoom(guest, { view() {}, status(value) { statuses.push(value); }, replaceSnapshot() { replaced++; } }, h.environment);
  controller.attach(game); await h.poll(); mode = "wrong-country"; await h.poll();
  assert.equal(statuses.at(-1), "reconnecting"); assert.equal(replaced, 1); assert.equal(game.player, "germany");
  mode = "too-large"; await h.poll();
  assert.equal(cancelled, true); assert.equal(statuses.at(-1), "reconnecting"); assert.equal(replaced, 1);
  mode = "valid"; await h.poll(); assert.equal(statuses.at(-1), "connected");
  controller.dispose();
});

test("request timeout pauses connection and disposal rejects an in-flight control without another loop", async () => {
  const game = campaign("timeout"), remote = view(game), statuses: string[] = [];
  let stall = false;
  const h = harness((_body, init) => !stall ? response(remote) : new Promise<Response>((_resolve, reject) => {
    init.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
  }));
  const controller = connectRoom(host, { view() {}, status(value) { statuses.push(value); } }, h.environment);
  controller.attach(game); await h.poll(); stall = true;
  await h.poll(); assert.equal(h.timers.size, 1);
  await h.poll(); assert.equal(statuses.at(-1), "reconnecting");
  assert.equal(h.requests.at(-1)!.init.signal!.aborted, true);
  const pending = controller.action({ action: "pause" });
  const rejection = assert.rejects(pending, /kapalı/);
  await h.poll(); controller.dispose(); await rejection; await flush();
  assert.equal(h.timers.size, 0); assert.equal(h.visibility.size, 0); assert.equal(h.pagehide.size, 0);
});

test("create and join use world endpoints and country payloads without persisting country claims", async () => {
  const game = campaign("access");
  const h = harness(() => new Response(JSON.stringify({ room: view(game), token: host.token })));
  const created = await createRoom("germany", undefined, h.environment);
  assert.equal(h.requests[0].url, "/api/dot-front/world/rooms");
  assert.deepEqual(h.requests[0].body, { country: "germany" }); assert.deepEqual(created.session, host);
  const joined = harness(() => new Response(JSON.stringify({ room: view(game, guest), token: guest.token })));
  const result = await joinRoom(" 123456 ", "france", undefined, joined.environment);
  assert.equal(joined.requests[0].url, "/api/dot-front/world/rooms/join");
  assert.deepEqual(joined.requests[0].body, { code: "123456", country: "france" }); assert.deepEqual(result.session, guest);
  await assert.rejects(createRoom("invalid", undefined, h.environment), /Geçersiz/);
  for (const code of ["../rooms", "ABCDEF", "012345", "12345", "1234567"]) {
    await assert.rejects(joinRoom(code, "france", undefined, h.environment), /Geçersiz/);
  }
  assert.equal(h.requests.length, 1); assert.equal(joined.requests.length, 1);
  assert.equal(h.timers.size, 0); assert.equal(joined.timers.size, 0);
  const badRoom = harness(() => new Response(JSON.stringify({ room: { ...view(game), code: "ABCDEF" }, token: host.token })));
  await assert.rejects(createRoom("germany", undefined, badRoom.environment), /Geçersiz oda bilgisi/);
  const badToken = harness(() => new Response(JSON.stringify({ room: view(game), token: "a".repeat(32) })));
  await assert.rejects(createRoom("germany", undefined, badToken.environment), /Geçersiz oda oturumu/);
  assert.equal(badRoom.timers.size, 0); assert.equal(badToken.timers.size, 0);
});

test("oversized host snapshots pause without partial upload then recover by heartbeat and canonical restore", async () => {
  const game = campaign("oversize"), remote = view(game), statuses: { value: string; message?: string }[] = [];
  const initialUnits = game.units.length;
  const h = harness(body => {
    if (body.action === "sync" && body.snapshot) { remote.snapshot = body.snapshot; remote.snapshotSeq = body.snapshotSeq!; remote.ack = body.ack!; }
    return response(remote);
  });
  const controller = connectRoom(host, { view() {}, status(value, message) { statuses.push({ value, message }); } }, h.environment);
  controller.attach(game); await h.poll();
  const source = game.units[0], path = Array.from({ length: 4096 }, () => ({ x: source.x, y: source.y }));
  game.units = Array.from({ length: 40 }, (_, index) => ({ ...structuredClone(source), id: index + 1, path }));
  game.nextId = 41;
  await h.poll();
  assert.equal(h.requests.length, 1, "an oversized campaign is never partially published");
  assert.equal(statuses.at(-1)?.value, "reconnecting"); assert.match(statuses.at(-1)?.message ?? "", /duraklatıldı/);
  assert.equal(game.units.length, 40); assert.equal(game.units[0].path.length, 4096);
  await h.poll();
  assert.deepEqual(h.requests.at(-1)!.body, { action: "sync", present: true }, "recovery does not repack the oversized game");
  assert.equal(statuses.at(-1)?.value, "connected"); assert.equal(game.units.length, initialUnits);
  assert.equal(game.units[0].path.length, 0, "the last accepted whole campaign is restored rather than locally trimmed");
  await h.poll();
  const resumed = h.requests.at(-1)!.body;
  assert.equal(resumed.action === "sync" && resumed.snapshotSeq, 2);
  controller.dispose();
});

test("guest 413 drops the rejected batch, refreshes the server sequence, and accepts new intent", async () => {
  const game = campaign("guest-413"), remote = view(game, guest), statuses: string[] = [];
  remote.guestSeq = remote.ack = 11;
  let reject = true;
  const h = harness(body => {
    if (body.action === "sync" && body.commands?.length) {
      if (reject) { reject = false; return new Response(JSON.stringify({ error: "Oda verisi çok büyük." }), { status: 413 }); }
      remote.guestSeq = body.commands.at(-1)!.seq;
    }
    return response(remote);
  });
  const controller = connectRoom(guest, { view() {}, status(value) { statuses.push(value); } }, h.environment);
  controller.attach(game); await h.poll();
  const unit = game.units.find(unit => unit.country === "france")!;
  controller.command({ kind: "stance", ids: [unit.id], stance: "hold" }); await h.poll();
  assert.equal(statuses.at(-1), "reconnecting");
  await h.poll(); assert.equal(statuses.at(-1), "connected");
  assert.deepEqual(h.requests.at(-1)!.body, { action: "sync", present: true });
  controller.command({ kind: "stance", ids: [unit.id], stance: "defend" }); await h.poll();
  const accepted = h.requests.at(-1)!.body;
  assert.equal(accepted.action === "sync" && accepted.commands?.[0].seq, 12);
  assert.equal(accepted.action === "sync" && accepted.commands?.length, 1);
  assert.equal(remote.guestSeq, 12);
  controller.dispose();
});

test("host relay CAS 413 recovers with a heartbeat instead of repeatedly uploading the rejected state", async () => {
  const game = campaign("host-413"), remote = view(game), statuses: string[] = [];
  let reject = true;
  const h = harness(body => {
    if (body.action === "sync" && body.snapshot) {
      if (reject) { reject = false; return new Response(JSON.stringify({ error: "Oda işlemi çok büyük." }), { status: 413 }); }
      remote.snapshot = body.snapshot; remote.snapshotSeq = body.snapshotSeq!; remote.ack = body.ack!;
    }
    return response(remote);
  });
  const controller = connectRoom(host, { view() {}, status(value) { statuses.push(value); } }, h.environment);
  controller.attach(game); await h.poll();
  game.elapsed = 10; await h.poll(); assert.equal(statuses.at(-1), "reconnecting");
  game.elapsed = 12;
  await h.poll();
  assert.deepEqual(h.requests.at(-1)!.body, { action: "sync", present: true });
  assert.equal(game.elapsed, 0); assert.equal(statuses.at(-1), "connected");
  game.elapsed = 1; await h.poll();
  const accepted = h.requests.at(-1)!.body;
  assert.equal(accepted.action === "sync" && accepted.snapshotSeq, 2);
  assert.equal(accepted.action === "sync" && accepted.snapshot?.elapsed, 1);
  controller.dispose();
});

test("expired rooms reject queued controls and close without leaving pending timers", async () => {
  const statuses: string[] = [];
  const h = harness(() => new Response(JSON.stringify({ error: "Odanın süresi doldu." }), { status: 410 }));
  const controller = connectRoom(host, { view() {}, status(value) { statuses.push(value); } }, h.environment);
  const first = assert.rejects(controller.action({ action: "pause" }), /süresi/);
  const second = assert.rejects(controller.action({ action: "speed", speed: 2 }), /süresi/);
  await h.poll(); await first; await second;
  assert.deepEqual(statuses, ["closed"]); assert.equal(h.timers.size, 0);
  await assert.rejects(controller.action({ action: "resume" }), /kapalı/);
  controller.dispose();
});

test("asynchronous room decode commits after control and remains single flight", async () => {
  const source = campaign("async-room-decode"); source.elapsed = 3;
  const attached = structuredClone(source); attached.elapsed = 0;
  const h = harness(() => response(view(source, guest)));
  let resolve: ((commit: () => WorldGame) => void) | undefined, controlled = false, decodes = 0, disposed = 0;
  const controller = connectRoom(guest, {
    view() { assert.equal(attached.elapsed, 0); controlled = true; }, status() {},
    replaceSnapshot(snapshot) { assert.equal(controlled, true); assert.equal(snapshot.elapsed, 3); },
  }, h.environment, {
    decode() { decodes++; return new Promise(ready => { resolve = ready; }); },
    dispose() { disposed++; },
  });
  try {
    controller.attach(attached); await h.poll();
    assert.equal(decodes, 1); assert.equal(h.requests.length, 1); assert.equal(controlled, false); assert.equal(attached.elapsed, 0);
    resolve!(() => { assert.equal(controlled, true); return source; }); await flush();
    assert.equal(attached.elapsed, 3);
  } finally { controller.dispose(); }
  assert.equal(disposed, 1);
});

test("disposal during decoding or the control callback never commits a late snapshot", async () => {
  for (const duringControl of [false, true]) {
    const source = campaign(`async-decode-dispose-${duringControl}`), h = harness(() => response(view(source, guest)));
    let resolve: ((commit: () => WorldGame) => void) | undefined, commits = 0, views = 0;
    const controller = connectRoom(guest, {
      view() { views++; if (duringControl) controller.dispose(); }, status() {},
      replaceSnapshot() { assert.fail("disposed snapshot must never be presented"); },
    }, h.environment, { decode() { return new Promise(ready => { resolve = ready; }); }, dispose() {} });
    await h.poll(); if (!duringControl) controller.dispose();
    resolve!(() => { commits++; return source; }); await flush();
    assert.equal(commits, 0); assert.equal(views, Number(duringControl)); controller.dispose();
  }
});

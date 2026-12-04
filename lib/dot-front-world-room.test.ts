import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { actInWorldRoom, createWorldRoom, getWorldRoom, joinWorldRoom, worldRoomJson, RoomError, MAX_WORLD_ROOM_WIRE_BYTES } from "./dot-front-world-room";
import { actInRoom, createRoom, getRoom, joinRoom, roomResponse } from "./dot-front-room";
import { cities, countries, countryIndexById, nearestLand } from "../app/games/dot-front/world/geography";
import { packWorld, unpackWorld, MAX_WORLD_BODY_BYTES, MAX_WORLD_SNAPSHOT_BYTES, MAX_WORLD_RESPONSE_BYTES } from "../app/games/dot-front/world/online-protocol";
import { issueWorldPlan, stepWorld } from "../app/games/dot-front/world/engine";
import { worldUnitStats } from "../app/games/dot-front/world/combat";
import { applyWorldCommand } from "../app/games/dot-front/world/commands";
import type { WorldCommand } from "../app/games/dot-front/world/commands";
import type { WorldRoomView } from "../app/games/dot-front/world/online-types";

const names = ["VERCEL", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN", "XARMY_DOT_FRONT_ROOM_DIR"];
const previous = new Map(names.map(name => [name, process.env[name]]));
const originalNow = Date.now;
let directory: string, now: number;
beforeEach(async () => {
  for (const name of names) delete process.env[name];
  directory = await mkdtemp(join(tmpdir(), "dot-front-world-room-"));
  process.env.XARMY_DOT_FRONT_ROOM_DIR = directory;
  now = originalNow(); Date.now = () => now;
});
afterEach(async () => {
  Date.now = originalNow;
  for (const [name, value] of previous) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  await rm(directory, { recursive: true, force: true });
});
const status = (expected: number) => (error: unknown) => error instanceof RoomError && error.status === expected;
const rawRoom = (code: string) => readFile(join(directory, `${code}.json`), "utf8");
async function pair(start = true) {
  const host = await createWorldRoom("germany"), guest = await joinWorldRoom(host.room.code, "france");
  const room = start ? await actInWorldRoom(host.room.code, host.token, { action: "start" }) : await getWorldRoom(host.room.code, host.token);
  return { host, guest, room, code: room.code };
}
const gameOf = (room: WorldRoomView) => { const game = unpackWorld(room.snapshot); assert.ok(game); return game; };
const upload = (room: WorldRoomView, snapshot: unknown = room.snapshot, overrides = {}) => ({
  action: "sync", present: true, snapshot, snapshotSeq: room.snapshotSeq + 1,
  controlVersion: room.controlVersion, ack: room.guestSeq, ...overrides,
});
const move = (room: WorldRoomView): WorldCommand => {
  const unit = gameOf(room).units.find(unit => unit.country === room.guestCountry)!;
  return { kind: "move", ids: [unit.id], point: { x: unit.x + 1, y: unit.y } };
};

test("world rooms authenticate opaque tokens, hide hashes and expire after two hours", async () => {
  const { host, guest, room, code } = await pair(false);
  assert.equal(room.mode, "world-1936"); assert.equal(room.country, "germany"); assert.equal(guest.room.country, "france");
  assert.equal(room.hostCountry, "germany"); assert.equal(room.guestCountry, "france");
  assert.equal(room.status, "waiting"); assert.equal(room.snapshot, null);
  assert.match(code, /^[1-9][0-9]{5}$/); assert.equal(room.expiresAt, now + 7_200_000);
  const raw = await rawRoom(code);
  assert.equal(raw.includes(host.token), false); assert.equal(raw.includes(guest.token), false);
  assert.equal("hostHash" in room, false); assert.equal("guestHash" in guest.room, false);
  for (const token of ["", "bad", "A".repeat(43)]) await assert.rejects(getWorldRoom(code, token), status(401));
  await assert.rejects(getWorldRoom("../123456", host.token), status(400));
  now += 7_200_001; await assert.rejects(getWorldRoom(code, host.token), status(404));
});

test("all 92 countries are accepted for either lobby participant", async () => {
  assert.equal(countries.length, 92);
  for (let index = 0; index < countries.length; index++) {
    const hostCountry: string = countries[index].id;
    const guestCountry: string = countries[(index + 1) % countries.length].id;
    const host = await createWorldRoom(hostCountry), guest = await joinWorldRoom(host.room.code, guestCountry);
    assert.equal(host.room.country, hostCountry); assert.equal(guest.room.country, guestCountry);
  }
  for (const country of [null, "", "atlantis", "__proto__", 1]) await assert.rejects(createWorldRoom(country), status(400));
});

test("both humans change countries in the lobby; duplicate choices and changes after start are rejected", async () => {
  const { host, guest, code } = await pair(false);
  for (const country of countries) {
    // Move the other player aside, so this covers every valid country for each role.
    const view = await getWorldRoom(code, host.token);
    if (view.guestCountry === country.id) {
      const alternative = countries.find(item => item.id !== country.id && item.id !== view.hostCountry)!.id;
      await actInWorldRoom(code, guest.token, { action: "country", country: alternative });
    }
    const chosen = await actInWorldRoom(code, host.token, { action: "country", country: country.id });
    assert.equal(chosen.country, country.id);
    const other = countries.find(item => item.id !== country.id && item.id !== chosen.guestCountry)!.id;
    await actInWorldRoom(code, host.token, { action: "country", country: other });
    assert.equal((await actInWorldRoom(code, guest.token, { action: "country", country: country.id })).country, country.id);
  }
  const current = await getWorldRoom(code, host.token), before = await rawRoom(code);
  await assert.rejects(actInWorldRoom(code, host.token, { action: "country", country: current.guestCountry }), status(409));
  await assert.rejects(actInWorldRoom(code, guest.token, { action: "country", country: current.hostCountry }), status(409));
  await assert.rejects(actInWorldRoom(code, guest.token, { action: "country", country: "atlantis" }), status(400));
  assert.equal(await rawRoom(code), before);
  await actInWorldRoom(code, host.token, { action: "start" });
  await assert.rejects(actInWorldRoom(code, guest.token, { action: "country", country: "poland" }), status(409));
});

test("concurrent joins admit one guest; duplicate host country never occupies the guest slot", async () => {
  const host = await createWorldRoom("germany");
  await assert.rejects(joinWorldRoom(host.room.code, "germany"), status(409));
  assert.equal((await getWorldRoom(host.room.code, host.token)).guestJoined, false);
  const results = await Promise.allSettled([joinWorldRoom(host.room.code, "france"), joinWorldRoom(host.room.code, "poland")]);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  const rejected = results.find(result => result.status === "rejected") as PromiseRejectedResult;
  assert.ok(status(409)(rejected.reason));
});

test("classic and world codes share a namespace but wrong-mode reads, joins and actions never mutate either room", async () => {
  const classic = await createRoom("plains"), world = await createWorldRoom("germany");
  const classicRaw = await rawRoom(classic.room.code), worldRaw = await rawRoom(world.room.code);
  await assert.rejects(joinWorldRoom(classic.room.code, "france"), status(409));
  await assert.rejects(getWorldRoom(classic.room.code, classic.token), status(409));
  await assert.rejects(actInWorldRoom(classic.room.code, classic.token, { action: "leave" }), status(409));
  await assert.rejects(joinRoom(world.room.code), status(503));
  await assert.rejects(getRoom(world.room.code, world.token), status(503));
  await assert.rejects(actInRoom(world.room.code, world.token, { action: "leave" }), status(503));
  assert.equal(await rawRoom(classic.room.code), classicRaw); assert.equal(await rawRoom(world.room.code), worldRaw);
});

test("only host starts a present pair, using both selected countries and an all-peace canonical world", async () => {
  const host = await createWorldRoom("germany");
  await assert.rejects(actInWorldRoom(host.room.code, host.token, { action: "start" }), status(409));
  const guest = await joinWorldRoom(host.room.code, "france");
  await assert.rejects(actInWorldRoom(host.room.code, guest.token, { action: "start" }), status(403));
  const room = await actInWorldRoom(host.room.code, host.token, { action: "start" }), game = gameOf(room);
  assert.equal(game.player, "germany"); assert.deepEqual(game.humanCountries, ["germany", "france"]);
  assert.equal(game.elapsed, 0); assert.deepEqual(game.wars, []); assert.equal(game.result, null);
  assert.equal(game.countries.germany.money, game.countries.france.money);
  assert.equal(game.units.filter(unit => unit.country === "germany").length, 25);
  assert.equal(game.units.filter(unit => unit.country === "france").length, 25);
  const retry = await actInWorldRoom(host.room.code, host.token, { action: "start" });
  assert.deepEqual(retry.snapshot, room.snapshot); assert.equal(retry.snapshotSeq, 1);
});

test("guest move, shared plan, stance and diplomacy relay with exact sequence and canonical actor", async () => {
  const { host, guest, room, code } = await pair(), initial = gameOf(room);
  const unit = initial.units.find(unit => unit.country === "france")!;
  const commands: WorldCommand[] = [
    move(room), { kind: "plan", ids: [unit.id], axis: [{ x: unit.x - 1, y: unit.y }, { x: unit.x + 2, y: unit.y }] },
    { kind: "stance", ids: [unit.id], stance: "hold" }, { kind: "justify", target: "germany" }, { kind: "declare", target: "germany" },
  ];
  const batch = commands.map((command, index) => ({ seq: index + 1, command }));
  const sent = await actInWorldRoom(code, guest.token, { action: "sync", present: true, commands: batch });
  assert.equal(sent.guestSeq, 5); assert.deepEqual(sent.commands, []);
  await actInWorldRoom(code, guest.token, { action: "sync", present: true, commands: batch });
  const queued = await getWorldRoom(code, host.token); assert.deepEqual(queued.commands, batch);
  const game = gameOf(queued);
  for (const item of queued.commands) assert.equal(applyWorldCommand(game, queued.guestCountry!, item.command), true);
  assert.equal(game.justifications.length, 1); assert.equal(game.justifications[0].from, "france");
  assert.equal(game.justifications[0].to, "germany"); assert.deepEqual(game.wars, [], "guest still needs to finish justification");
  const accepted = await actInWorldRoom(code, host.token, upload(queued, packWorld(game)));
  assert.equal(accepted.ack, 5); assert.deepEqual(accepted.commands, []);
  assert.deepEqual((await getWorldRoom(code, guest.token)).snapshot, accepted.snapshot);
  await assert.rejects(actInWorldRoom(code, host.token, { action: "sync", present: true, ack: 5 }), status(400));
});

test("guest command authority rejects foreign selections and hidden actors without committing any prefix", async () => {
  const { host, guest, room, code } = await pair(), game = gameOf(room);
  const own = game.units.find(unit => unit.country === "france")!, foreign = game.units.find(unit => unit.country === "germany")!;
  const send = (command: unknown) => actInWorldRoom(code, guest.token, { action: "sync", present: true, commands: [{ seq: 1, command }] });
  for (const ids of [[foreign.id], [own.id, foreign.id]]) await assert.rejects(send({ kind: "move", ids, point: { x: 100, y: 100 } }), status(403));
  for (const command of [
    { ...move(room), country: "germany" }, { ...move(room), actor: "germany" },
    { kind: "justify", target: "germany", from: "germany" },
    { kind: "declare", target: "atlantis" }, { kind: "declare", target: "france" },
    { kind: "plan", ids: [own.id], axis: [{ x: 1, y: 1 }], plan: { width: 2 } },
    { kind: "move", ids: [own.id], point: { x: Infinity, y: 1 } },
  ]) await assert.rejects(send(command), status(400));
  await assert.rejects(actInWorldRoom(code, guest.token, { action: "sync", present: true, commands: [
    { seq: 1, command: move(room) }, { seq: 2, command: { ...move(room), ids: [foreign.id] } },
  ] }), status(403));
  assert.equal((await getWorldRoom(code, host.token)).guestSeq, 0);
  await assert.rejects(actInWorldRoom(code, host.token, { action: "sync", present: true, commands: [{ seq: 1, command: move(room) }] }), status(403));
});

test("stale missing-unit commands are acknowledged rather than poisoning the queue", async () => {
  const { host, guest, room, code } = await pair();
  const command = { kind: "stance", ids: [gameOf(room).nextId + 100], stance: "hold" };
  await actInWorldRoom(code, guest.token, { action: "sync", present: true, commands: [{ seq: 1, command }] });
  const queued = await getWorldRoom(code, host.token), game = gameOf(queued);
  assert.equal(applyWorldCommand(game, "france", queued.commands[0].command), true);
  assert.equal((await actInWorldRoom(code, host.token, upload(queued, packWorld(game)))).ack, 1);
});

test("queue and batch bounds reject gaps, reordering and overflow atomically", async () => {
  const { host, guest, room, code } = await pair(), command = move(room);
  const send = (commands: unknown) => actInWorldRoom(code, guest.token, { action: "sync", present: true, commands });
  await assert.rejects(send([{ seq: 2, command }]), status(409));
  await assert.rejects(send([{ seq: 1, command }, { seq: 1, command }]), status(400));
  await assert.rejects(send(Array.from({ length: 33 }, (_, index) => ({ seq: index + 1, command }))), status(400));
  for (let offset = 0; offset < 128; offset += 32) await send(Array.from({ length: 32 }, (_, index) => ({ seq: offset + index + 1, command })));
  const before = await rawRoom(code);
  await assert.rejects(send([{ seq: 129, command }]), status(429));
  assert.equal(await rawRoom(code), before); assert.equal((await getWorldRoom(code, host.token)).guestSeq, 128);
});

test("concurrent guest retries relay once and a racing host acknowledgement preserves the next command", async () => {
  const { host, guest, room, code } = await pair(), command = move(room);
  const first = { action: "sync", present: true, commands: [{ seq: 1, command }] };
  await Promise.all([actInWorldRoom(code, guest.token, first), actInWorldRoom(code, guest.token, first)]);
  const queued = await getWorldRoom(code, host.token);
  assert.equal(queued.guestSeq, 1); assert.equal(queued.commands.length, 1);
  await Promise.all([
    actInWorldRoom(code, host.token, upload(queued)),
    actInWorldRoom(code, guest.token, { action: "sync", present: true, commands: [{ seq: 2, command }] }),
  ]);
  const final = await getWorldRoom(code, host.token);
  assert.equal(final.ack, 1); assert.equal(final.guestSeq, 2);
  assert.deepEqual(final.commands, [{ seq: 2, command }]);
});

test("racing pause or resignation never lets an in-flight host snapshot resume or erase the result", async () => {
  for (const action of ["pause", "resign"] as const) {
    const { host, guest, room, code } = await pair();
    await actInWorldRoom(code, guest.token, { action: "sync", present: true, commands: [{ seq: 1, command: move(room) }] });
    const queued = await getWorldRoom(code, host.token), game = gameOf(queued); game.elapsed = 1;
    await Promise.all([
      actInWorldRoom(code, host.token, upload(queued, packWorld(game))),
      actInWorldRoom(code, guest.token, { action }),
    ]);
    const final = await getWorldRoom(code, host.token);
    assert.equal(final.paused, true);
    if (action === "resign") {
      assert.equal(final.status, "finished"); assert.equal(gameOf(final).result, "won");
      assert.equal(final.ack, 1); assert.deepEqual(final.commands, []);
    } else {
      const committed = gameOf(final).elapsed === 1;
      assert.equal(final.ack, committed ? 1 : 0);
      assert.equal(final.commands.length, committed ? 0 : 1);
      assert.equal(final.status, "playing");
    }
  }
});

test("only host uploads validated snapshots for the immutable match and ordered human countries", async () => {
  const { host, guest, room, code } = await pair();
  await assert.rejects(actInWorldRoom(code, guest.token, upload(room)), status(403));
  const changed = gameOf(room); changed.elapsed = 1;
  const accepted = await actInWorldRoom(code, host.token, upload(room, packWorld(changed)));
  for (const change of [
    (game: typeof changed) => { game.id = "another-game"; },
    (game: typeof changed) => { game.player = "france"; },
    (game: typeof changed) => { game.humanCountries = ["germany", "poland"]; },
    (game: typeof changed) => { game.humanCountries = ["germany"]; },
    (game: typeof changed) => { delete game.humanCountries; },
    (game: typeof changed) => { game.elapsed = 0; },
  ]) {
    // Mutate the public packet without asking the strict encoder to bless it.
    const snapshot = structuredClone(accepted.snapshot!);
    change(snapshot as unknown as typeof changed);
    await assert.rejects(actInWorldRoom(code, host.token, upload(accepted, snapshot)), status(400));
  }
  await assert.rejects(actInWorldRoom(code, host.token, upload(accepted, accepted.snapshot, { ack: 99 })), status(400));
  assert.deepEqual((await getWorldRoom(code, guest.token)).snapshot, accepted.snapshot);
});

test("hidden participant pauses; stale and matching control uploads cannot advance a paused world", async () => {
  const { host, guest, room, code } = await pair();
  now++;
  const paused = await actInWorldRoom(code, guest.token, { action: "sync", present: false });
  assert.equal(paused.paused, true); assert.equal(paused.guestPresent, false);
  const game = gameOf(room); game.elapsed = 1;
  const stale = await actInWorldRoom(code, host.token, upload(room, packWorld(game)));
  assert.deepEqual(stale.snapshot, room.snapshot);
  const matching = await actInWorldRoom(code, host.token, upload(paused, packWorld(game)));
  assert.deepEqual(matching.snapshot, room.snapshot);
  await assert.rejects(actInWorldRoom(code, host.token, { action: "resume" }), status(409));
  now++; await actInWorldRoom(code, guest.token, { action: "sync", present: true });
  assert.equal((await getWorldRoom(code, host.token)).paused, true, "reconnection does not silently resume");
  await assert.rejects(actInWorldRoom(code, guest.token, { action: "resume" }), status(403));
  const resumed = await actInWorldRoom(code, host.token, { action: "resume" }); assert.equal(resumed.paused, false);
  assert.equal(gameOf(await actInWorldRoom(code, host.token, upload(resumed, packWorld(game)))).elapsed, 1);
});

test("heartbeat timeout pauses on read and neither polling nor reconnect resumes it", async () => {
  const { host, guest, room, code } = await pair();
  now += 8001;
  const paused = await getWorldRoom(code, host.token);
  assert.equal(paused.paused, true); assert.ok(paused.controlVersion > room.controlVersion);
  assert.equal(paused.hostPresent, false); assert.equal(paused.guestPresent, false);
  const repeated = await getWorldRoom(code, host.token); assert.equal(repeated.controlVersion, paused.controlVersion);
  now++; await actInWorldRoom(code, host.token, { action: "sync", present: true });
  await actInWorldRoom(code, guest.token, { action: "sync", present: true });
  assert.equal((await getWorldRoom(code, host.token)).paused, true);
});

test("either player pauses but only host controls the shared speed and resume", async () => {
  const { host, guest, code } = await pair();
  assert.equal((await actInWorldRoom(code, guest.token, { action: "pause" })).paused, true);
  await assert.rejects(actInWorldRoom(code, guest.token, { action: "speed", speed: 3 }), status(403));
  await assert.rejects(actInWorldRoom(code, host.token, { action: "speed", speed: 4 }), status(400));
  for (const speed of [.5, 1, 2, 3]) assert.equal((await actInWorldRoom(code, host.token, { action: "speed", speed })).speed, speed);
  assert.equal((await actInWorldRoom(code, host.token, { action: "resume" })).paused, false);
});

test("older host snapshots cannot discard a newer state or acknowledged guest inputs", async () => {
  const { host, guest, room, code } = await pair();
  await actInWorldRoom(code, guest.token, { action: "sync", present: true, commands: [{ seq: 1, command: move(room) }] });
  const queued = await getWorldRoom(code, host.token), game = gameOf(queued); game.elapsed = 2;
  const accepted = await actInWorldRoom(code, host.token, upload(queued, packWorld(game), { snapshotSeq: 3 }));
  const stale = await actInWorldRoom(code, host.token, upload(room));
  assert.equal(stale.snapshotSeq, 3); assert.equal(stale.ack, 1); assert.deepEqual(stale.snapshot, accepted.snapshot);
});

test("lobby guest departure releases country and revokes its old token, while host departure closes lobby", async () => {
  const { host, guest, code } = await pair(false);
  const left = await actInWorldRoom(code, guest.token, { action: "leave" });
  assert.equal(left.country, "france"); assert.equal(left.guestCountry, "france"); assert.equal(left.guestJoined, false);
  assert.equal((await getWorldRoom(code, host.token)).guestCountry, null);
  await assert.rejects(getWorldRoom(code, guest.token), status(401));
  const replacement = await joinWorldRoom(code, "france"); assert.notEqual(replacement.token, guest.token);
  const closed = await actInWorldRoom(code, host.token, { action: "leave" });
  assert.equal(closed.status, "finished"); assert.equal(closed.snapshot, null);
  await assert.rejects(joinWorldRoom(code, "poland"), status(409));
});

test("host and guest forfeits are canonical host-relative and finished results cannot be overwritten", async () => {
  for (const role of ["host", "guest"] as const) {
    const pairValue = await pair(); const { host, room, code } = pairValue;
    const result = await actInWorldRoom(code, pairValue[role].token, { action: "resign" });
    assert.equal(result.status, "finished"); assert.equal(result.paused, true);
    assert.equal(gameOf(result).result, role === "host" ? "lost" : "won");
    const late = await actInWorldRoom(code, host.token, upload(room));
    assert.deepEqual(late.snapshot, result.snapshot);
    await assert.rejects(actInWorldRoom(code, host.token, { action: "start" }), status(409));
  }
});

test("canonical draw upload finishes both peers and clears outstanding guest commands", async () => {
  const { host, guest, room, code } = await pair();
  await actInWorldRoom(code, guest.token, { action: "sync", present: true, commands: [{ seq: 1, command: move(room) }] });
  const queued = await getWorldRoom(code, host.token), game = gameOf(queued); game.result = "draw";
  const ended = await actInWorldRoom(code, host.token, upload(queued, packWorld(game)));
  assert.equal(ended.status, "finished"); assert.equal(ended.ack, 1); assert.deepEqual(ended.commands, []);
  assert.equal(gameOf(await getWorldRoom(code, guest.token)).result, "draw");
});

test("world JSON reader enforces its bounded body limit and private HTTP responses preserve status", async () => {
  const request = (body: string) => new Request("https://game.test/api/dot-front/world/rooms", { method: "POST", body });
  assert.deepEqual(await worldRoomJson(request('{"country":"germany"}')), { country: "germany" });
  for (const body of ["null", "[]", "not-json"]) await assert.rejects(worldRoomJson(request(body)), status(400));
  const exact = '{"padding":"' + "x".repeat(MAX_WORLD_BODY_BYTES - 14) + '"}';
  assert.equal(Buffer.byteLength(exact), MAX_WORLD_BODY_BYTES); assert.ok(await worldRoomJson(request(exact)));
  await assert.rejects(worldRoomJson(request(exact + " ")), status(413));
  const response = await roomResponse(async () => { throw new RoomError(409, "Ülke seçimi uygun değil."); });
  assert.equal(response.status, 409); assert.match(response.headers.get("cache-control")!, /no-store/);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
});

const jsonBytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value), "utf8");
function sixHundred(game: ReturnType<typeof gameOf>) {
  const berlin = cities.find(city => city.id === "germany-0")!;
  const point = nearestLand(berlin, new Set([countryIndexById.get("germany")!]), game.territory)!;
  const source = { ...structuredClone(game.units.find(unit => unit.country === "germany")!), ...point };
  game.units = Array.from({ length: 600 }, (_, index) => ({ ...structuredClone(source), id: index + 1, hp: worldUnitStats("light").hp, kind: "light" }));
  game.nextId = 601;
  return point;
}

test("600 actual planned armies leave enough room for both escaped snapshots and later control writes", async () => {
  const { host, guest, room, code } = await pair(), game = gameOf(room), point = sixHundred(game);
  const axis = Array.from({ length: 128 }, (_, index) => ({ x: point.x + index / 128 * 2, y: point.y + Math.sin(index / 10) * .2 }));
  assert.equal(issueWorldPlan(game, game.units.map(unit => unit.id), axis), true);
  assert.ok(game.units.every(unit => unit.order.mode === "route"));
  const accepted = await actInWorldRoom(code, host.token, upload(room, packWorld(game)));
  const raw = await rawRoom(code);
  const wire = ["EVAL", "compare-and-swap", 1, `xarmy:dot-front:room:${code}`, raw, raw, accepted.expiresAt];
  assert.ok(jsonBytes(wire) + 4096 < MAX_WORLD_ROOM_WIRE_BYTES, `escaped full-record rewrite uses ${jsonBytes(wire)} bytes`);
  assert.deepEqual(gameOf(await getWorldRoom(code, guest.token)), game);
  const paused = await actInWorldRoom(code, guest.token, { action: "pause" }); assert.equal(paused.paused, true);
  const ended = await actInWorldRoom(code, guest.token, { action: "leave" }); assert.equal(gameOf(ended).result, "won");
});

test("a lossless host snapshot above the former Redis budget persists and leaves room for controls", async () => {
  const { host, guest, room, code } = await pair(), game = gameOf(room), point = sixHundred(game);
  for (const unit of game.units) unit.path = Array.from({ length: 36 }, () => ({ ...point }));
  const packet = packWorld(game); assert.ok(jsonBytes(packet) < MAX_WORLD_SNAPSHOT_BYTES);
  assert.ok(unpackWorld(packet));
  const accepted = await actInWorldRoom(code, host.token, upload(room, packet));
  const raw = await rawRoom(code), rewriteBytes = jsonBytes([raw, raw]) + 4096;
  assert.ok(rewriteBytes > 1024 * 1024, "the formerly rejected record exercises the expanded world-only budget");
  assert.ok(rewriteBytes < MAX_WORLD_ROOM_WIRE_BYTES);
  assert.ok(jsonBytes({ room: accepted }) < MAX_WORLD_RESPONSE_BYTES);
  assert.deepEqual(gameOf(await getWorldRoom(code, guest.token)), game);
  assert.equal((await actInWorldRoom(code, guest.token, { action: "pause" })).paused, true);
  assert.equal((await actInWorldRoom(code, host.token, { action: "resume" })).paused, false);
  assert.equal(gameOf(await actInWorldRoom(code, host.token, { action: "leave" })).result, "lost");
});

test("near-budget real paths and oversized queued plans roll back only the rejected batch and preserve pause and departure", async context => {
  const { host, guest, room, code } = await pair(), game = gameOf(room);
  const point = nearestLand(cities.find(city => city.id === "france-0")!, new Set([countryIndexById.get("france")!]), game.territory)!;
  sixHundred(game);
  let seed = 1936;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  game.units.forEach((unit, index) => Object.assign(unit, { ...point, country: "france", id: 1_000_000_000_000 + index,
    order: { mode: "hold" }, waypoint: 0, path: Array.from({ length: 96 }, () => ({
      x: point.x + (random() - .5) * .2, y: point.y + (random() - .5) * .2,
    })) }));
  game.nextId = 1_000_000_000_600;
  const packet = packWorld(game);
  assert.ok(jsonBytes(packet) > MAX_WORLD_SNAPSHOT_BYTES * .85 && jsonBytes(packet) < MAX_WORLD_SNAPSHOT_BYTES,
    "real independent high-precision waypoints exercise the large snapshot boundary");
  await actInWorldRoom(code, host.token, upload(room, packet));
  const command: WorldCommand = { kind: "plan", ids: game.units.map(unit => unit.id), axis: Array.from({ length: 128 }, (_, index) => ({
    x: 123.12345678901234 + index / 1000, y: 90.98765432109876 + index / 1000,
  })) };
  let accepted = 0, rejected = false;
  for (let offset = 0; offset < 128; offset += 32) {
    const original = await rawRoom(code);
    try {
      await actInWorldRoom(code, guest.token, { action: "sync", present: true, commands: Array.from({ length: 32 }, (_, index) => ({ seq: offset + index + 1, command })) });
      accepted += 32;
    } catch (error) {
      assert.ok(status(413)(error)); assert.equal(await rawRoom(code), original); rejected = true; break;
    }
  }
  assert.equal(rejected, true); assert.ok(accepted > 0);
  const readable = await getWorldRoom(code, host.token); assert.equal(readable.guestSeq, accepted); assert.equal(readable.commands.length, accepted);
  assert.ok(jsonBytes({ room: readable }) + 4096 < MAX_WORLD_RESPONSE_BYTES);
  const raw = await rawRoom(code); assert.ok(jsonBytes([raw, raw]) + 4096 < MAX_WORLD_ROOM_WIRE_BYTES);
  assert.deepEqual(gameOf(readable), game);
  assert.equal((await actInWorldRoom(code, guest.token, { action: "pause" })).paused, true);
  const finished = await actInWorldRoom(code, guest.token, { action: "leave" });
  assert.equal(gameOf(finished).result, "won"); assert.ok(jsonBytes({ room: finished }) < MAX_WORLD_RESPONSE_BYTES);
  context.diagnostic(`Near-boundary snapshot ${jsonBytes(packet)} bytes; accepted ${accepted} full 600-army/128-point plans; last usable host response ${jsonBytes({ room: readable })} bytes`);
});

test("world room creation validates tactical options and both lobby roles receive the same copied settings", async () => {
  const defaults = await createWorldRoom("germany");
  assert.deepEqual(defaults.room.options, { difficulty: "normal", fog: false });
  const options = { difficulty: "hard", fog: true };
  const host = await createWorldRoom("germany", options), guest = await joinWorldRoom(host.room.code, "france");
  options.difficulty = "easy"; options.fog = false;
  assert.deepEqual(host.room.options, { difficulty: "hard", fog: true });
  assert.deepEqual(guest.room.options, host.room.options);
  assert.deepEqual((await getWorldRoom(host.room.code, host.token)).options, host.room.options);
  for (const invalid of [null, [], {}, { difficulty: "hard" }, { difficulty: "normal", fog: 1 },
    { difficulty: "impossible", fog: false }, { difficulty: "hard", fog: true, damage: 999 }]) {
    await assert.rejects(createWorldRoom("germany", invalid), status(400));
  }
});

test("only the lobby host changes tactical options and neither later actions nor forged snapshots change them", async () => {
  const { host, guest, code } = await pair(false), initial = await rawRoom(code);
  await assert.rejects(actInWorldRoom(code, guest.token, { action: "options", options: { difficulty: "hard", fog: true } }), status(403));
  await assert.rejects(actInWorldRoom(code, host.token, { action: "options", options: { difficulty: "hard", fog: "yes" } }), status(400));
  assert.equal(await rawRoom(code), initial);
  const selected = { difficulty: "easy", fog: true };
  const lobby = await actInWorldRoom(code, host.token, { action: "options", options: selected });
  assert.deepEqual(lobby.options, selected);
  assert.deepEqual((await getWorldRoom(code, guest.token)).options, selected);
  const room = await actInWorldRoom(code, host.token, { action: "start" });
  assert.deepEqual(gameOf(room).options, selected);
  const started = await rawRoom(code);
  await assert.rejects(actInWorldRoom(code, host.token, { action: "options", options: { difficulty: "normal", fog: false } }), status(409));
  await assert.rejects(actInWorldRoom(code, guest.token, { action: "options", options: selected }), status(403));
  for (const options of [{ difficulty: "hard", fog: true }, { difficulty: "easy", fog: false }, undefined]) {
    const game = gameOf(room);
    if (options) game.options = options as NonNullable<typeof game.options>; else delete game.options;
    await assert.rejects(actInWorldRoom(code, host.token, upload(room, packWorld(game))), status(400));
  }
  assert.equal(await rawRoom(code), started);
  assert.deepEqual(gameOf(await getWorldRoom(code, guest.token)).options, selected);
});

test("guest tactical intents relay losslessly, apply in order and survive acknowledgement, pause and simulation resume", async () => {
  const { host, guest, room, code } = await pair(), initial = gameOf(room);
  const hostArmy = initial.units.filter(unit => unit.country === "germany").slice(0, 2);
  const guestArmy = initial.units.filter(unit => unit.country === "france").slice(0, 5);
  const city = initial.cities.find(item => item.owner === "france")!; city.production = 37.5;
  assert.ok(applyWorldCommand(initial, "germany", { kind: "group-create", ids: hostArmy.map(unit => unit.id), name: "Ev sahibi", color: "#60a5fa" }));
  assert.ok(applyWorldCommand(initial, "france", { kind: "group-create", ids: [guestArmy[0].id], name: "Yedek", color: "#ff0000" }));
  assert.ok(applyWorldCommand(initial, "germany", { kind: "offer", target: "france", treaty: "alliance" }));
  const incomingOffer = initial.offers![0].id, newGroupId = initial.nextGroupId!;
  await actInWorldRoom(code, host.token, upload(room, packWorld(initial)));
  const commands: WorldCommand[] = [
    { kind: "group-create", ids: [guestArmy[1].id, guestArmy[2].id], name: "Kuzey Fransız Ordusu", color: "#f59e0b" },
    { kind: "group-order", groupId: newGroupId, order: "advance", line: [{ x: city.x, y: city.y }, { x: city.x + 2, y: city.y + 1 }] },
    { kind: "group-edit", groupId: newGroupId, name: "Öncü birlik", color: "#aabbcc" },
    { kind: "group-assign", groupId: newGroupId, ids: [guestArmy[3].id] },
    { kind: "production", cityId: city.id, recruit: "heavy" },
    { kind: "offer", target: "germany", treaty: "nonaggression" },
    { kind: "respond", offerId: incomingOffer, accept: true },
    { kind: "entrench", ids: [guestArmy[1].id], enabled: true },
  ];
  const batch = JSON.parse(JSON.stringify(commands.map((command, index) => ({ seq: index + 1, command }))));
  const sent = await actInWorldRoom(code, guest.token, { action: "sync", present: true, commands: batch });
  assert.equal(sent.guestSeq, commands.length); assert.deepEqual(sent.commands, []);
  const queued = await getWorldRoom(code, host.token);
  assert.deepEqual(queued.commands, batch);
  assert.deepEqual(JSON.parse(await rawRoom(code)).commands, batch);
  const game = gameOf(queued), originalHost = structuredClone(game.units.filter(unit => unit.country === "germany"));
  for (const item of queued.commands) assert.ok(applyWorldCommand(game, queued.guestCountry!, item.command));
  const group = game.groups!.find(item => item.id === newGroupId)!;
  assert.equal(group.country, "france"); assert.equal(group.name, "Öncü birlik"); assert.equal(group.color, "#aabbcc");
  assert.equal(group.order, "advance"); assert.deepEqual(group.line, commands[1].kind === "group-order" ? commands[1].line : []);
  assert.deepEqual(group.ids, [guestArmy[1].id, guestArmy[2].id, guestArmy[3].id]);
  assert.equal(game.units.find(unit => unit.id === guestArmy[1].id)!.entrenching, true);
  assert.equal(game.units.find(unit => unit.id === guestArmy[1].id)!.groupPaused, true);
  assert.equal(game.cities.find(item => item.id === city.id)!.recruit, "heavy");
  assert.equal(game.cities.find(item => item.id === city.id)!.production, 37.5);
  assert.ok(game.treaties!.some(item => item.kind === "alliance" && item.a === "germany" && item.b === "france"));
  assert.ok(game.offers!.some(item => item.kind === "nonaggression" && item.from === "france" && item.to === "germany"));
  assert.deepEqual(game.units.filter(unit => unit.country === "germany"), originalHost);
  const accepted = await actInWorldRoom(code, host.token, upload(queued, packWorld(game)));
  assert.equal(accepted.ack, commands.length); assert.deepEqual(accepted.commands, []);
  assert.deepEqual(gameOf(await getWorldRoom(code, guest.token)), game);
  await actInWorldRoom(code, guest.token, { action: "sync", present: true, commands: batch });
  assert.deepEqual((await getWorldRoom(code, host.token)).commands, [], "Acknowledged retries cannot create a second group or offer");
  const paused = await actInWorldRoom(code, guest.token, { action: "pause" });
  assert.equal(paused.paused, true);
  const pausedGame = gameOf(paused); assert.deepEqual(pausedGame, game);
  const resumed = await actInWorldRoom(code, host.token, { action: "resume" });
  const reloaded = gameOf(resumed);
  stepWorld(game, .1); stepWorld(reloaded, .1);
  assert.deepEqual(reloaded, game, "The actual persisted tactical state resumes deterministically");
  const advanced = await actInWorldRoom(code, host.token, upload(resumed, packWorld(reloaded)));
  assert.equal(gameOf(advanced).elapsed, .1);
  assert.deepEqual(gameOf(await getWorldRoom(code, guest.token)), game);
});

test("relay rejects foreign groups, offer recipients, cities and mixed entrenchment before committing any batch prefix", async () => {
  const { host, guest, room, code } = await pair(), game = gameOf(room);
  const own = game.units.find(unit => unit.country === "france")!, foreign = game.units.find(unit => unit.country === "germany")!;
  const foreignCity = game.cities.find(city => city.owner === "germany")!;
  assert.ok(applyWorldCommand(game, "germany", { kind: "group-create", ids: [foreign.id], name: "Ev sahibi grubu", color: "#60a5fa" }));
  assert.ok(applyWorldCommand(game, "france", { kind: "offer", target: "germany", treaty: "alliance" }));
  const foreignGroup = game.groups![0].id, offer = game.offers![0].id;
  const accepted = await actInWorldRoom(code, host.token, upload(room, packWorld(game))), original = await rawRoom(code);
  const attempts: WorldCommand[] = [
    { kind: "group-create", ids: [own.id, foreign.id], name: "Karışık", color: "#ffffff" },
    { kind: "group-edit", groupId: foreignGroup, name: "Ele geçir", color: "#ffffff" },
    { kind: "group-assign", groupId: foreignGroup, ids: [own.id] },
    { kind: "group-order", groupId: foreignGroup, order: "retreat" },
    { kind: "group-delete", groupId: foreignGroup },
    { kind: "entrench", ids: [own.id, foreign.id], enabled: true },
    { kind: "production", cityId: foreignCity.id, recruit: "aircraft" },
    { kind: "respond", offerId: offer, accept: true },
    { kind: "configure", options: { difficulty: "hard", fog: true } },
  ];
  for (const command of attempts) {
    await assert.rejects(actInWorldRoom(code, guest.token, { action: "sync", present: true, commands: [
      { seq: 1, command: { kind: "entrench", ids: [own.id], enabled: true } }, { seq: 2, command },
    ] }), status(403));
    assert.equal(await rawRoom(code), original, command.kind);
  }
  const final = await getWorldRoom(code, host.token);
  assert.equal(final.guestSeq, 0); assert.equal(final.ack, 0); assert.deepEqual(final.commands, []);
  assert.deepEqual(final.snapshot, accepted.snapshot);
});

test("new relay command shapes reject extra actors and invalid tactical payloads without consuming sequence numbers", async () => {
  const { host, guest, room, code } = await pair(), own = gameOf(room).units.find(unit => unit.country === "france")!;
  const commands: unknown[] = [
    { kind: "group-create", ids: [own.id], name: "Ordu", color: "#ffffff", country: "germany" },
    { kind: "group-order", groupId: 1, order: "advance", line: Array(33).fill({ x: 1, y: 1 }) },
    { kind: "entrench", ids: [own.id], enabled: "yes" },
    { kind: "production", cityId: "france-0", recruit: "free-heavy" },
    { kind: "offer", target: "germany", treaty: "annex" },
    { kind: "respond", offerId: 1, accept: true, from: "germany" },
  ];
  const original = await rawRoom(code);
  for (const command of commands) {
    await assert.rejects(actInWorldRoom(code, guest.token, { action: "sync", present: true, commands: [{ seq: 1, command }] }), status(400));
    assert.equal(await rawRoom(code), original);
  }
  assert.equal((await getWorldRoom(code, host.token)).guestSeq, 0);
});

test("600 planned armies with full tactical state fit snapshot and room rewrite limits without dropping data", async context => {
  const { host, guest, room, code } = await pair(), game = gameOf(room), berlin = sixHundred(game);
  const paris = nearestLand(cities.find(city => city.id === "france-0")!, new Set([countryIndexById.get("france")!]), game.territory)!;
  for (const [index, unit] of game.units.entries()) {
    if (index >= 300) Object.assign(unit, { country: "france", ...paris });
    Object.assign(unit, { experience: 35.25, morale: 71.5, entrenchment: .25, lastCombat: 0, entrenching: false, groupPaused: false });
  }
  for (const country of ["germany", "france"]) {
    const army = game.units.filter(unit => unit.country === country), origin = country === "germany" ? berlin : paris;
    for (let index = 0; index < 12; index++) {
      assert.ok(applyWorldCommand(game, country, { kind: "group-create", ids: army.slice(index * 25, index * 25 + 25).map(unit => unit.id),
        name: `${country} cephe grubu ${index + 1}`, color: "#60a5fa" }));
      const group = game.groups!.at(-1)!;
      assert.ok(applyWorldCommand(game, country, { kind: "group-order", groupId: group.id, order: "advance",
        line: Array.from({ length: 32 }, (_, point) => ({ x: origin.x + point / 16, y: origin.y + Math.sin(point / 8) * .2 })) }));
    }
    const axis = Array.from({ length: 128 }, (_, index) => ({ x: origin.x + index / 128 * 2, y: origin.y + Math.sin(index / 10) * .2 }));
    assert.ok(issueWorldPlan(game, army.map(unit => unit.id), axis, country));
  }
  assert.equal(game.groups!.length, 24); assert.ok(game.groups!.every(group => group.line.length === 32));
  assert.ok(game.units.every(unit => unit.order.mode === "route" && unit.groupPaused));
  game.treaties = [];
  for (let a = 0; a < countries.length && game.treaties.length < 512; a++) {
    for (let b = a + 1; b < countries.length && game.treaties.length < 512; b++) {
      game.treaties.push({ kind: "nonaggression", a: countries[a].id, b: countries[b].id, at: 0, until: 120 });
    }
  }
  game.offers = countries.filter(country => country.id !== "germany").slice(0, 64).map((country, index) => ({
    id: index + 1, from: country.id, to: "germany", kind: "alliance", at: 0, expires: 120,
  }));
  game.nextOfferId = 65;
  for (const city of game.cities) city.recruit = "heavy";
  for (const country of Object.values(game.countries)) Object.assign(country, { capturedCities: 20, lostCities: 8, successfulPockets: 3 });
  const packet = packWorld(game), snapshotBytes = jsonBytes(packet);
  assert.ok(snapshotBytes < MAX_WORLD_SNAPSHOT_BYTES);
  const stored = JSON.parse(await rawRoom(code));
  context.diagnostic(`Raw array-grid save: ${jsonBytes({ ...game, territory: Array.from(game.territory) })} bytes; units ${jsonBytes(packet.units)}; paths ${jsonBytes(packet.units.map(unit => unit.path))}; orders ${jsonBytes(packet.units.map(unit => unit.order))}; groups ${jsonBytes(packet.groups)}; cities ${jsonBytes(packet.cities)}`);
  context.diagnostic(`Routes: ${game.units.reduce((sum, unit) => sum + unit.path.length, 0)} path points, ${game.units.reduce((sum, unit) => sum + (unit.order.mode === "route" ? unit.order.points.length : 0), 0)} guide points; readiness fields ${jsonBytes(game.units.map(({ experience, morale, entrenchment, lastCombat, entrenching, groupPaused }) => ({ experience, morale, entrenchment, lastCombat, entrenching, groupPaused })))}`);
  for (const [treaties, offers] of [[512, 64], [64, 8], [16, 2], [10, 4], [0, 0]]) {
    const variant = { ...packet, treaties: packet.treaties!.slice(0, treaties), offers: packet.offers!.slice(0, offers) };
    const future = JSON.stringify({ ...stored, snapshot: variant });
    context.diagnostic(`${treaties} treaties/${offers} offers: ${jsonBytes(variant)} snapshot bytes, ${Buffer.byteLength(future)} stored record bytes, ${jsonBytes([future, future]) + 4096} projected rewrite bytes`);
  }
  const accepted = await actInWorldRoom(code, host.token, upload(room, packet));
  assert.deepEqual(gameOf(await getWorldRoom(code, guest.token)), game);
  const raw = await rawRoom(code), wire = ["EVAL", "compare-and-swap", 1, `xarmy:dot-front:room:${code}`, raw, raw, accepted.expiresAt];
  const rewriteBytes = jsonBytes(wire) + 4096;
  assert.ok(rewriteBytes < MAX_WORLD_ROOM_WIRE_BYTES);
  context.diagnostic(`600-army tactical snapshot: ${snapshotBytes} bytes; escaped two-record rewrite plus reserve: ${rewriteBytes} bytes`);
  assert.equal((await actInWorldRoom(code, guest.token, { action: "pause" })).paused, true);
  assert.equal((await actInWorldRoom(code, host.token, { action: "resume" })).paused, false);
  assert.deepEqual(gameOf(await getWorldRoom(code, guest.token)), game);
});

function populatedWorld(game: ReturnType<typeof gameOf>, countryCount = 25) {
  const template = structuredClone(game.units[0]);
  const participants = ["germany", "france", ...countries.map(country => country.id).filter(id => !["germany", "france"].includes(id))].slice(0, countryCount);
  game.units = []; game.groups = []; game.nextGroupId = 1;
  let id = 1_000_000_000_000;
  for (const country of participants) {
    const capital = cities.find(city => city.id === countries.find(item => item.id === country)!.capital)!;
    const center = nearestLand(capital, new Set([countryIndexById.get(country)!]), game.territory)!;
    for (let index = 0; index < 600; index++) {
      const kind = (["light", "heavy", "artillery", "aircraft"] as const)[index % 4];
      const from = { x: center.x + (index % 13 - 6) / 100, y: center.y + (index % 17 - 8) / 100 };
      const point = { x: from.x + .03125, y: from.y + .015625 };
      game.units.push({ ...structuredClone(template), ...from, id: id++, country, kind,
        hp: worldUnitStats(kind).hp - (index % 23) / 10, cooldown: (index % 31) / 10, stance: "defend",
        path: [point], waypoint: 0, nextOrder: index % 19, replan: index % 7, pocketed: false,
        order: index % 3 ? { mode: "move", point } : { mode: "route", points: [point], next: 0,
          plan: { axis: [from, point], width: 1.5, offset: index % 2 * .2, depth: .1 } },
        experience: index % 101, morale: 60 + index % 41, entrenchment: kind === "aircraft" ? 0 : index % 4 / 4,
        entrenching: false, groupPaused: false, lastCombat: 0 });
    }
  }
  game.nextId = id;
  return game;
}

test("15000 armies across 25 countries retain every order and timer through host upload, guest reload, commands and departure", async context => {
  const { host, guest, room, code } = await pair(), game = populatedWorld(gameOf(room));
  game.cities.forEach((city, index) => { city.production = index % 60 + .125; });
  const packet = packWorld(game), uploaded = await actInWorldRoom(code, host.token, upload(room, packet));
  assert.equal(game.units.length, 15_000); assert.ok(jsonBytes(packet) < MAX_WORLD_SNAPSHOT_BYTES);
  assert.ok(jsonBytes(upload(room, packet)) < MAX_WORLD_BODY_BYTES);
  assert.ok(jsonBytes({ room: uploaded }) + 4096 < MAX_WORLD_RESPONSE_BYTES);
  assert.deepEqual(gameOf(await getWorldRoom(code, guest.token)), game);
  const raw = await rawRoom(code), rewriteBytes = jsonBytes([raw, raw]) + 4096;
  assert.ok(rewriteBytes < MAX_WORLD_ROOM_WIRE_BYTES);
  const guestArmy = game.units.filter(unit => unit.country === "france"), originalPosition = { x: guestArmy[0].x, y: guestArmy[0].y };
  const command: WorldCommand = { kind: "stance", ids: guestArmy.map(unit => unit.id), stance: "defend" };
  const queued = await actInWorldRoom(code, guest.token, { action: "sync", present: true, commands: [{ seq: 1, command }] });
  assert.equal(queued.guestSeq, 1);
  const hostView = await getWorldRoom(code, host.token); assert.deepEqual(hostView.commands, [{ seq: 1, command }]);
  assert.ok(applyWorldCommand(game, "france", command));
  const committed = await actInWorldRoom(code, host.token, upload(hostView, packWorld(game), { ack: 1 }));
  assert.equal(committed.ack, 1); assert.deepEqual(committed.commands, []);
  assert.deepEqual(gameOf(await getWorldRoom(code, guest.token)), game);
  await assert.rejects(actInWorldRoom(code, guest.token, { action: "sync", present: true,
    commands: [{ seq: 2, command: { kind: "move", ids: [game.units[0].id], point: originalPosition } }] }), status(403));
  const paused = await actInWorldRoom(code, guest.token, { action: "pause" }); assert.equal(paused.paused, true);
  assert.deepEqual(gameOf(paused), game);
  assert.equal((await actInWorldRoom(code, host.token, { action: "resume" })).paused, false);
  const finished = await actInWorldRoom(code, guest.token, { action: "leave" });
  assert.deepEqual(gameOf(finished), { ...game, result: "won" });
  assert.ok(jsonBytes({ room: finished }) < MAX_WORLD_RESPONSE_BYTES);
  context.diagnostic(`15000-army snapshot ${jsonBytes(packet)} bytes; escaped CAS with reserve ${rewriteBytes} bytes; result response ${jsonBytes({ room: finished })} bytes`);
});

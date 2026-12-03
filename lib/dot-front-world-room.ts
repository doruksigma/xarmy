import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { createWorldGame } from "../app/games/dot-front/world/engine";
import { countries } from "../app/games/dot-front/world/geography";
import { DEFAULT_WORLD_OPTIONS, validWorldOptions } from "../app/games/dot-front/world/options";
import type { WorldOptions } from "../app/games/dot-front/world/types";
import type { WorldGame } from "../app/games/dot-front/world/types";
import { isWorldCommand, canApplyWorldCommand } from "../app/games/dot-front/world/commands";
import type { WorldCommand } from "../app/games/dot-front/world/commands";
import { packWorld, unpackWorld, MAX_WORLD_BODY_BYTES, MAX_WORLD_RESPONSE_BYTES } from "../app/games/dot-front/world/online-protocol";
import type { PackedWorld } from "../app/games/dot-front/world/online-protocol";
import type { WorldOnlineRole, WorldOnlineSpeed, WorldQueuedCommand, WorldRoomAccess, WorldRoomView } from "../app/games/dot-front/world/online-types";
import { transactRoom, RoomError } from "./dot-front-room-store";
export { RoomError } from "./dot-front-room-store";

const LIFETIME = 2 * 60 * 60 * 1000;
const HEARTBEAT = 8000;
const MAX_QUEUE = 128;
const MAX_BATCH = 32;
// Upstash's standard request limit is 10 MB. Keep headroom while permitting
// the larger, lossless per-country worlds; classic room limits are unchanged.
export const MAX_WORLD_ROOM_WIRE_BYTES = 8 * 1024 * 1024;
// Redis REST escapes both the previous and next complete room inside one EVAL
// request. Reserve more than the Lua script, key, expiry and JSON envelope use.
const ROOM_WIRE_OVERHEAD = 4096;
const MAX_ESCAPED_RECORD_BYTES = Math.floor((MAX_WORLD_ROOM_WIRE_BYTES - ROOM_WIRE_OVERHEAD) / 2);
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const CODE = /^[1-9][0-9]{5}$/;
const speeds: readonly number[] = [.5, 1, 2, 3];
type Presence = { present: boolean; seen: number };
type RoomRecord = {
  protocol: "dot-front-world-1"; code: string; hostCountry: string; guestCountry: string | null; hostHash: string; guestHash: string | null;
  createdAt: number; expiresAt: number; revision: number; controlVersion: number;
  status: WorldRoomView["status"]; paused: boolean; speed: WorldOnlineSpeed;
  host: Presence; guest: Presence; snapshot: PackedWorld | null; snapshotSeq: number;
  commands: WorldQueuedCommand[]; guestSeq: number; ack: number; options?: WorldOptions;
};
type RoomChange<R> = { record?: RoomRecord; result: R };

function reservedRecordFootprint(room: RoomRecord): { json: number; escaped: number } {
  // Account for future counter growth and terminal controls before accepting a
  // large payload. Pause, reconnect and leave must still fit after that commit.
  const largestCounter = Number.MAX_SAFE_INTEGER;
  const reserved = {
    ...room, createdAt: largestCounter, expiresAt: largestCounter,
    revision: largestCounter, controlVersion: largestCounter,
    snapshotSeq: largestCounter, guestSeq: largestCounter, ack: largestCounter,
    status: "finished", paused: false, speed: .5,
    host: { present: false, seen: largestCounter }, guest: { present: false, seen: largestCounter },
    snapshot: room.snapshot && { ...room.snapshot, result: "lost" },
  };
  const json = JSON.stringify(reserved);
  return { json: Buffer.byteLength(json, "utf8"), escaped: Buffer.byteLength(JSON.stringify(json), "utf8") };
}

function transactWorldRoom<R>(code: string, change: (current: RoomRecord | null) => RoomChange<R>): Promise<R> {
  return transactRoom<RoomRecord, R>(code, current => {
    // The domain callback mutates current, so capture the old serialization
    // first. Every CAS retry repeats this check against its fresh prior record.
    const oldJson = current ? JSON.stringify(current) : "";
    const outcome = change(current);
    if (outcome.record) {
      const newJson = JSON.stringify(outcome.record);
      const pairBytes = Buffer.byteLength(JSON.stringify([oldJson, newJson]), "utf8") + ROOM_WIRE_OVERHEAD;
      const reserved = reservedRecordFootprint(outcome.record);
      // The host receives queued commands along with the snapshot. A packet
      // that fits storage must also leave room for the HTTP response envelope
      // and future pause/resign counters, including during reconnect.
      if (reserved.escaped > MAX_ESCAPED_RECORD_BYTES || pairBytes > MAX_WORLD_ROOM_WIRE_BYTES ||
          reserved.json + ROOM_WIRE_OVERHEAD > MAX_WORLD_RESPONSE_BYTES) {
        throw new RoomError(413, "Oda güncellemesi veri sınırını aşıyor; son durum korundu. Daha küçük birlik gruplarıyla emir verin.");
      }
    }
    return outcome;
  });
}
const tokenHash = (value: string) => createHash("sha256").update(value).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
const sequence = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));

const countryIds = new Set(countries.map(country => country.id));
function countryOf(value: unknown): string {
  if (typeof value !== "string" || !countryIds.has(value)) throw new RoomError(400, "Geçerli bir ülke seçin.");
  return value;
}

function codeOf(value: unknown): string {
  if (typeof value !== "string" || !CODE.test(value)) throw new RoomError(400, "Oda numarası 6 rakamdan oluşmalıdır.");
  return value;
}
function requireRoom(value: RoomRecord | null): RoomRecord {
  if (!value) throw new RoomError(404, "Oda bulunamadı veya süresi doldu. Yeni bir oda oluşturun.");
  if (value.protocol !== "dot-front-world-1") throw new RoomError(409, "Bu oda Dünya Seferi odası değil. Doğru oyun modundan bağlanın.");
  return value;
}
function roleOf(room: RoomRecord, token: string): WorldOnlineRole {
  if (typeof token !== "string" || !TOKEN.test(token)) throw new RoomError(401, "Oda oturumunuz geçersiz. Odaya tekrar bağlanın.");
  const hash = Buffer.from(tokenHash(token), "hex");
  if (timingSafeEqual(hash, Buffer.from(room.hostHash, "hex"))) return "host";
  if (room.guestHash && timingSafeEqual(hash, Buffer.from(room.guestHash, "hex"))) return "guest";
  throw new RoomError(401, "Bu odaya erişim yetkiniz yok.");
}
const present = (state: Presence, now: number) => state.present && now - state.seen <= HEARTBEAT;
function touch(room: RoomRecord, role: WorldOnlineRole, visible: boolean, now: number): void {
  const current = room[role];
  // Visibility keepalives can overtake a slower regular sync. A CAS retry must
  // not let that older heartbeat make a hidden participant look available.
  if (now < current.seen || (now === current.seen && !current.present && visible)) return;
  room[role] = { present: visible, seen: now };
}
function view(room: RoomRecord, role: WorldOnlineRole, now: number, departedCountry?: string): WorldRoomView {
  return {
    mode: "world-1936", code: room.code, role, country: role === "host" ? room.hostCountry : room.guestCountry ?? departedCountry!,
    // The departing guest's final response retains its country identity so the
    // session can validate the acknowledgement. The stored lobby slot is empty.
    hostCountry: room.hostCountry, guestCountry: room.guestCountry ?? (role === "guest" ? departedCountry ?? null : null),
    status: room.status, revision: room.revision, controlVersion: room.controlVersion,
    paused: room.paused, speed: room.speed, options: { ...(room.options ?? DEFAULT_WORLD_OPTIONS) },
    hostPresent: present(room.host, now), guestPresent: Boolean(room.guestHash && present(room.guest, now)),
    guestJoined: Boolean(room.guestHash), snapshot: room.snapshot, snapshotSeq: room.snapshotSeq,
    commands: role === "host" ? room.commands : [], guestSeq: room.guestSeq, ack: room.ack,
    expiresAt: room.expiresAt,
  };
}
function pauseDisconnected(room: RoomRecord, now: number): boolean {
  if (room.status !== "playing" || room.paused || (present(room.host, now) && room.guestHash && present(room.guest, now))) return false;
  room.paused = true; room.controlVersion++; room.revision++;
  return true;
}

export async function createWorldRoom(input: unknown, optionsInput?: unknown): Promise<WorldRoomAccess> {
  const country = countryOf(input);
  if (optionsInput !== undefined && !validWorldOptions(optionsInput)) throw new RoomError(400, "Geçersiz sefer ayarları.");
  const options = { ...(optionsInput as WorldOptions | undefined ?? DEFAULT_WORLD_OPTIONS) };
  for (let attempt = 0; attempt < 30; attempt++) {
    const code = String(randomInt(100000, 1000000)), token = newToken(), now = Date.now();
    const record: RoomRecord = {
      protocol: "dot-front-world-1", code, hostCountry: country, guestCountry: null, hostHash: tokenHash(token), guestHash: null,
      createdAt: now, expiresAt: now + LIFETIME, revision: 1, controlVersion: 1,
      status: "waiting", paused: true, speed: 1, options,
      host: { present: true, seen: now }, guest: { present: false, seen: 0 },
      snapshot: null, snapshotSeq: 0, commands: [], guestSeq: 0, ack: 0,
    };
    const result = await transactWorldRoom<WorldRoomAccess | null>(code, current => current
      ? { result: null } : { record, result: { room: view(record, "host", now), token } });
    if (result) return result;
  }
  throw new RoomError(503, "Oda oluşturulamadı. Birazdan tekrar deneyin.");
}

export async function joinWorldRoom(input: unknown, countryInput: unknown): Promise<WorldRoomAccess> {
  const code = codeOf(input), country = countryOf(countryInput), token = newToken(), now = Date.now();
  return transactWorldRoom<WorldRoomAccess>(code, current => {
    const room = requireRoom(current);
    if (room.guestHash || room.status !== "waiting") throw new RoomError(409, "Bu oda dolu veya oyun başladı.");
    if (room.hostCountry === country) throw new RoomError(409, "İki oyuncu farklı ülkeler seçmelidir.");
    room.guestCountry = country; room.guestHash = tokenHash(token); room.guest = { present: true, seen: now }; room.revision++;
    return { record: room, result: { room: view(room, "guest", now), token } };
  });
}

export async function getWorldRoom(input: unknown, token: string): Promise<WorldRoomView> {
  const code = codeOf(input), now = Date.now();
  return transactWorldRoom<WorldRoomView>(code, current => {
    const room = requireRoom(current), role = roleOf(room, token);
    const changed = pauseDisconnected(room, now);
    return { ...(changed ? { record: room } : {}), result: view(room, role, now) };
  });
}

function cleanCommand(command: WorldCommand): WorldCommand {
  // isWorldCommand has already strictly validated every key and bounded field.
  return structuredClone(command);
}
function ownCommand(game: WorldGame, country: string, command: WorldCommand): void {
  if ("target" in command && command.target === country) throw new RoomError(400, "Diplomasi hedefi başka bir ülke olmalıdır.");
  if (!canApplyWorldCommand(game, country, command)) throw new RoomError(403, "Bu ülke, birlik, grup veya teklif üzerinde yetkin yok.");
}

function queueGuest(room: RoomRecord, commands: unknown): void {
  if (!Array.isArray(commands) || commands.length > MAX_BATCH) throw new RoomError(400, "Bir istekte en fazla 32 emir gönderilebilir.");
  const match = room.snapshot && unpackWorld(room.snapshot);
  if (!match) throw new RoomError(409, "Maç henüz başlamadı.");
  const accepted: WorldQueuedCommand[] = [];
  let next = room.guestSeq, previous = 0;
  for (const value of commands) {
    if (!object(value) || !sequence(value.seq) || value.seq < 1 || value.seq <= previous) throw new RoomError(400, "Emir sırası geçersiz.");
    previous = value.seq;
    if (value.seq <= room.guestSeq) continue;
    if (value.seq !== next + 1) throw new RoomError(409, "Emir sırası güncel değil. Oda durumunu yenileyin.");
    if (!isWorldCommand(value.command)) throw new RoomError(400, "Geçersiz oyun emri.");
    ownCommand(match, room.guestCountry!, value.command);
    accepted.push({ seq: value.seq, command: cleanCommand(value.command) }); next = value.seq;
  }
  if (room.commands.length + accepted.length > MAX_QUEUE) throw new RoomError(429, "Emir kuyruğu dolu. Bağlantının güncellenmesini bekleyin.");
  room.commands.push(...accepted); room.guestSeq = next;
}

function acceptSnapshot(room: RoomRecord, body: Record<string, unknown>): void {
  if (!sequence(body.snapshotSeq) || body.snapshotSeq < 1 || !sequence(body.controlVersion) ||
      (body.ack !== undefined && (!sequence(body.ack) || body.ack > room.guestSeq))) throw new RoomError(400, "Oyun durumunun sıra bilgisi geçersiz.");
  // An obsolete upload must never undo a server-side pause or discard inputs.
  // Return current controls instead, allowing the host to restore the last state.
  if (body.controlVersion !== room.controlVersion || body.snapshotSeq <= room.snapshotSeq || room.status !== "playing") return;
  const snapshot = unpackWorld(body.snapshot), previous = room.snapshot && unpackWorld(room.snapshot);
  if (!snapshot || !previous || snapshot.id !== previous.id || snapshot.player !== room.hostCountry ||
      snapshot.humanCountries?.length !== 2 || snapshot.humanCountries[0] !== room.hostCountry ||
      snapshot.humanCountries[1] !== room.guestCountry || snapshot.elapsed < previous.elapsed) throw new RoomError(400, "Geçersiz maç durumu.");
  const selectedOptions = room.options ?? DEFAULT_WORLD_OPTIONS, incomingOptions = snapshot.options ?? DEFAULT_WORLD_OPTIONS;
  if (selectedOptions.difficulty !== incomingOptions.difficulty || selectedOptions.fog !== incomingOptions.fog)
    throw new RoomError(400, "Sefer ayarları maç sırasında değiştirilemez.");
  // A paused world does not continue advancing through a matching-version upload.
  if (room.paused && snapshot.elapsed > previous.elapsed + 1e-6) return;
  room.snapshot = packWorld(snapshot); room.snapshotSeq = body.snapshotSeq;
  if (body.ack !== undefined) {
    room.ack = Math.max(room.ack, body.ack as number);
    room.commands = room.commands.filter(command => command.seq > room.ack);
  }
  if (snapshot.result) {
    room.status = "finished"; room.paused = true; room.controlVersion++;
    room.commands = []; room.ack = room.guestSeq;
  }
}

function finishByDeparture(room: RoomRecord, role: WorldOnlineRole): void {
  const snapshot = room.snapshot && unpackWorld(room.snapshot);
  if (snapshot) {
    snapshot.result = role === "host" ? "lost" : "won";
    room.snapshot = packWorld(snapshot); room.snapshotSeq++;
  }
  room.status = "finished"; room.paused = true; room.controlVersion++;
  room.commands = []; room.ack = room.guestSeq;
}

export async function actInWorldRoom(input: unknown, token: string, body: unknown): Promise<WorldRoomView> {
  const code = codeOf(input), now = Date.now();
  if (!object(body) || typeof body.action !== "string") throw new RoomError(400, "Geçersiz oda işlemi.");
  return transactWorldRoom<WorldRoomView>(code, current => {
    const room = requireRoom(current), role = roleOf(room, token);
    pauseDisconnected(room, now);
    const host = role === "host", ownCountry = host ? room.hostCountry : room.guestCountry!;
    if (body.action === "sync") {
      if (typeof body.present !== "boolean") throw new RoomError(400, "Bağlantı durumu eksik.");
      touch(room, role, body.present, now);
      pauseDisconnected(room, now);
      if (!host && (body.snapshot !== undefined || body.snapshotSeq !== undefined || body.ack !== undefined || body.controlVersion !== undefined))
        throw new RoomError(403, "Maç durumunu yalnızca oda sahibi yayımlayabilir.");
      if (host && body.commands !== undefined && (!Array.isArray(body.commands) || body.commands.length))
        throw new RoomError(403, "Oda sahibi misafir adına emir gönderemez.");
      if (body.snapshot === undefined && (body.snapshotSeq !== undefined || body.ack !== undefined))
        throw new RoomError(400, "Onay sırası için maç durumu gereklidir.");
      if (room.status === "playing") {
        if (!host && body.commands !== undefined) queueGuest(room, body.commands);
        if (host && body.snapshot !== undefined) acceptSnapshot(room, body);
      }
    } else if (body.action === "leave" || body.action === "resign") {
      touch(room, role, false, now);
      if (room.status === "playing" || (room.status === "waiting" && host)) finishByDeparture(room, role);
      else if (room.status === "waiting") {
        room.guestHash = null; room.guestCountry = null; room.guestSeq = 0; room.ack = 0; room.commands = [];
      }
    } else if (body.action === "country") {
      if (room.status !== "waiting") throw new RoomError(409, "Ülke yalnızca maç başlamadan değiştirilebilir.");
      const country = countryOf(body.country);
      if (country === (host ? room.guestCountry : room.hostCountry)) throw new RoomError(409, "İki oyuncu farklı ülkeler seçmelidir.");
      if (host) room.hostCountry = country; else room.guestCountry = country;
      touch(room, role, true, now);
    } else if (body.action === "options") {
      if (!host) throw new RoomError(403, "Sefer ayarlarını yalnızca oda sahibi değiştirebilir.");
      if (room.status !== "waiting") throw new RoomError(409, "Sefer ayarları yalnızca maç başlamadan değişir.");
      if (!validWorldOptions(body.options)) throw new RoomError(400, "Geçersiz sefer ayarları.");
      room.options = { ...body.options }; touch(room, role, true, now);
    } else if (body.action === "start") {
      if (!host) throw new RoomError(403, "Maçı yalnızca oda sahibi başlatabilir.");
      touch(room, "host", true, now);
      if (room.status === "finished") throw new RoomError(409, "Bu maç sona erdi.");
      if (room.status === "waiting") {
        if (!room.guestHash || !present(room.host, now) || !present(room.guest, now)) throw new RoomError(409, "Başlamak için iki oyuncunun da bağlı olması gerekiyor.");
        room.snapshot = packWorld(createWorldGame(room.hostCountry, `world-online:${code}:${room.createdAt}`, [room.hostCountry, room.guestCountry!], room.options ?? DEFAULT_WORLD_OPTIONS));
        room.snapshotSeq = 1; room.status = "playing"; room.paused = false; room.controlVersion++;
      }
    } else if (body.action === "pause") {
      if (!room.paused) { room.paused = true; room.controlVersion++; }
      touch(room, role, true, now);
    } else if (body.action === "resume") {
      if (!host) throw new RoomError(403, "Maça yalnızca oda sahibi devam edebilir.");
      touch(room, "host", true, now);
      if (room.status !== "playing" || !room.guestHash || !present(room.host, now) || !present(room.guest, now)) throw new RoomError(409, "Devam etmek için iki oyuncunun da bağlı olması gerekiyor.");
      if (room.paused) { room.paused = false; room.controlVersion++; }
    } else if (body.action === "speed") {
      if (!host) throw new RoomError(403, "Ortak oyun hızını yalnızca oda sahibi değiştirebilir.");
      if (typeof body.speed !== "number" || !speeds.includes(body.speed)) throw new RoomError(400, "Geçersiz oyun hızı.");
      if (room.status !== "finished" && room.speed !== body.speed) { room.speed = body.speed as WorldOnlineSpeed; room.controlVersion++; }
      touch(room, "host", true, now);
    } else throw new RoomError(400, "Bilinmeyen oda işlemi.");
    room.revision++;
    return { record: room, result: view(room, role, now, ownCountry) };
  });
}

export async function worldRoomJson(request: Request): Promise<Record<string, unknown>> {
  const reader = request.body?.getReader();
  if (!reader) throw new RoomError(400, "İstek verisi eksik.");
  const chunks: Uint8Array[] = []; let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.length;
      if (size > MAX_WORLD_BODY_BYTES) { await reader.cancel(); throw new RoomError(413, "İstek verisi çok büyük."); }
      chunks.push(value);
    }
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!object(value)) throw new Error("object required");
    return value;
  } catch (error) {
    if (error instanceof RoomError) throw error;
    throw new RoomError(400, "Geçerli JSON verisi gönderin.");
  } finally { reader.releaseLock(); }
}

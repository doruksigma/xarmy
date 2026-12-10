import { applyWorldCommand, canApplyWorldCommand, isWorldCommand } from "./commands";
import type { WorldCommand } from "./commands";
import { validWorldOptions } from "./options";
import type { WorldOptions } from "./types";
import type { WorldGame } from "./types";
import { MAX_WORLD_BODY_BYTES, MAX_WORLD_RESPONSE_BYTES, packWorld, replaceWorldSnapshot, unpackWorld } from "./online-protocol";
import type { WorldRoomAccess, WorldRoomAction, WorldRoomSession, WorldRoomView, WorldQueuedCommand } from "./online-types";
import { WORLD_ONLINE_SESSION_KEY } from "./online-types";
import { countryIndexById } from "./geography";
import { getWorldSimulationAuthority } from "./authority-registry";
import type { WorldDecodedCommit, WorldOnlineDecoder } from "./online-decoder";

const BASE = "/api/dot-front/world/rooms";
const REQUEST_TIMEOUT = 4000;
export type ControlAction = Exclude<WorldRoomAction, { action: "sync" }>;
export type OnlineCallbacks = {
  view(room: WorldRoomView): void;
  status(value: "connected" | "reconnecting" | "closed", message?: string): void;
  replaceSnapshot?(game: WorldGame): void;
};
export type OnlineController = {
  attach(game: WorldGame): void;
  command(command: WorldCommand): void;
  action(action: ControlAction): Promise<void>;
  dispose(): void;
};
/** Injectable clock and fetch keep retry/cleanup tests deterministic. */
export type OnlineEnvironment = {
  fetch: typeof fetch;
  setTimer(callback: () => void, delay: number): ReturnType<typeof setTimeout>;
  clearTimer(timer: ReturnType<typeof setTimeout>): void;
  now?(): number;
  visible(): boolean;
  watchVisibility(callback: () => void): () => void;
  watchPageHide(callback: () => void): () => void;
};

class RelayError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
function browserEnvironment(): OnlineEnvironment {
  return {
    fetch: (input, init) => fetch(input, init),
    setTimer: (callback, delay) => setTimeout(callback, delay), clearTimer: timer => clearTimeout(timer),
    visible: () => typeof document === "undefined" || document.visibilityState !== "hidden",
    watchVisibility: callback => {
      if (typeof document === "undefined") return () => {};
      document.addEventListener("visibilitychange", callback);
      return () => document.removeEventListener("visibilitychange", callback);
    },
    watchPageHide: callback => {
      if (typeof window === "undefined") return () => {};
      window.addEventListener("pagehide", callback);
      return () => window.removeEventListener("pagehide", callback);
    },
  };
}
function validSession(value: unknown): value is WorldRoomSession {
  const session = value as WorldRoomSession;
  return Boolean(session && typeof session.code === "string" && /^[1-9][0-9]{5}$/.test(session.code) &&
    typeof session.token === "string" && /^[A-Za-z0-9_-]{43}$/.test(session.token) &&
    (session.role === "host" || session.role === "guest") &&
    Object.keys(session).every(key => ["code", "token", "role"].includes(key)));
}
export function restoreRoomSession(): WorldRoomSession | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(WORLD_ONLINE_SESSION_KEY) ?? "null");
    if (validSession(value)) return value;
    clearRoomSession();
  } catch { clearRoomSession(); /* Storage may be unavailable; online play still works in this tab. */ }
  return null;
}
export function clearRoomSession(): void {
  try { sessionStorage.removeItem(WORLD_ONLINE_SESSION_KEY); } catch { /* Optional reload recovery only. */ }
}
function remember(session: WorldRoomSession) {
  try { sessionStorage.setItem(WORLD_ONLINE_SESSION_KEY, JSON.stringify(session)); } catch { /* No bot-save fallback. */ }
}
async function jsonResponse(response: Response): Promise<unknown> {
  if (Number(response.headers.get("content-length")) > MAX_WORLD_RESPONSE_BYTES) {
    await response.body?.cancel(); throw new RelayError("Oda yanıtı çok büyük.", 502);
  }
  // Do not first allocate an unbounded response.text(): a faulty relay must not
  // exhaust a tablet's memory before its advertised size is checked.
  const reader = response.body?.getReader(), decoder = new TextDecoder();
  let text = "", bytes = 0;
  if (reader) {
    try {
      for (;;) {
        const chunk = await reader.read(); if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > MAX_WORLD_RESPONSE_BYTES) { await reader.cancel(); throw new RelayError("Oda yanıtı çok büyük.", 502); }
        text += decoder.decode(chunk.value, { stream: true });
      }
      text += decoder.decode();
    } finally { reader.releaseLock(); }
  }
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new RelayError("Oda sunucusundan geçersiz yanıt geldi.", 502); }
  if (!response.ok) {
    const error = value as { error?: unknown };
    throw new RelayError(typeof error?.error === "string" ? error.error : "Oda bağlantısı kurulamadı.", response.status);
  }
  return value;
}
function jsonBody(body: unknown): string {
  const text = JSON.stringify(body);
  if (new TextEncoder().encode(text).byteLength > MAX_WORLD_BODY_BYTES) throw new RelayError("Oda isteği çok büyük.", 413);
  return text;
}
function validRoom(value: unknown, session?: WorldRoomSession): value is WorldRoomView {
  const room = value as WorldRoomView;
  const integer = (number: unknown) => Number.isSafeInteger(number) && Number(number) >= 0;
  return Boolean(room && room.mode === "world-1936" && typeof room.code === "string" && /^[1-9][0-9]{5}$/.test(room.code) &&
    (room.role === "host" || room.role === "guest") && countryIndexById.has(room.hostCountry) &&
    (room.guestCountry === null || countryIndexById.has(room.guestCountry) && room.guestCountry !== room.hostCountry) &&
    room.country === (room.role === "host" ? room.hostCountry : room.guestCountry) &&
    countryIndexById.has(room.country) && (!("options" in room) || validWorldOptions(room.options)) &&
    ["waiting", "playing", "finished"].includes(room.status) && integer(room.revision) && integer(room.controlVersion) &&
    integer(room.snapshotSeq) && integer(room.guestSeq) && integer(room.ack) && room.ack <= room.guestSeq &&
    typeof room.paused === "boolean" && [.5, 1, 2, 3].includes(room.speed) &&
    [room.hostPresent, room.guestPresent, room.guestJoined].every(value => typeof value === "boolean") &&
    Array.isArray(room.commands) && room.commands.length <= 256 && room.commands.every(command =>
      command && integer(command.seq) && command.seq > 0 && isWorldCommand(command.command)) &&
    Number.isFinite(room.expiresAt) && (room.snapshot === null || typeof room.snapshot === "object") &&
    (!session || (room.code === session.code && room.role === session.role)));
}
async function access(path: string, body: unknown, signal: AbortSignal | undefined, environment: OnlineEnvironment): Promise<{ session: WorldRoomSession; room: WorldRoomView }> {
  const abort = new AbortController(), timer = environment.setTimer(() => abort.abort(), REQUEST_TIMEOUT);
  const cancel = () => abort.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) abort.abort();
  try {
    const data = await jsonResponse(await environment.fetch(path, { method: "POST", headers: { "Content-Type": "application/json" },
      body: jsonBody(body), cache: "no-store", signal: abort.signal })) as WorldRoomAccess;
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    if (!validRoom(data?.room)) throw new Error("Geçersiz oda bilgisi.");
    const session: WorldRoomSession = { code: data.room.code, token: data.token, role: data.room.role };
    if (!validSession(session)) throw new Error("Geçersiz oda oturumu.");
    remember(session); return { session, room: data.room };
  } finally { environment.clearTimer(timer); signal?.removeEventListener("abort", cancel); }
}
export function createRoom(country: string, signal?: AbortSignal, environment = browserEnvironment(), options?: WorldOptions) {
  if (!countryIndexById.has(country)) return Promise.reject(new Error("Geçersiz ülke."));
  if (options !== undefined && !validWorldOptions(options)) return Promise.reject(new Error("Geçersiz sefer ayarları."));
  return access(BASE, { country, ...(options ? { options } : {}) }, signal, environment);
}
export function joinRoom(code: string, country: string, signal?: AbortSignal, environment = browserEnvironment()) {
  const normalized = code.trim().toUpperCase();
  if (!/^[1-9][0-9]{5}$/.test(normalized) || !countryIndexById.has(country)) return Promise.reject(new Error("Geçersiz oda kodu veya ülke."));
  return access(`${BASE}/join`, { code: normalized, country }, signal, environment);
}

/** One in-flight request, bounded retries and monotonic command/snapshot sequences.
 * Only the host mutates simulation. The guest submits intent and renders snapshots.
 */
export function connectRoom(session: WorldRoomSession, callbacks: OnlineCallbacks, environment = browserEnvironment(), decoder?: WorldOnlineDecoder): OnlineController {
  if (!validSession(session)) throw new Error("Geçersiz oda oturumu.");
  let disposed = false, closed = false, running = false, failures = 0, urgent = false, recoverWithHeartbeat = false;
  let timer: ReturnType<typeof setTimeout> | undefined, abort: AbortController | undefined;
  let requestTimer: ReturnType<typeof setTimeout> | undefined;
  let room: WorldRoomView | null = null, game: WorldGame | null = null, guestApplied = 0, nextGuestSeq = 0, displayedSeq = -1;
  let retryUpload: Extract<WorldRoomAction, { action: "sync" }> | undefined;
  let outbox: WorldQueuedCommand[] = [];
  let authorityEpoch = 0, guestQueued = 0, authorityFailure: unknown;
  let authorityPending = Promise.resolve();
  type PendingAction = { value: ControlAction; resolve(): void; reject(reason: unknown): void };
  const actions: PendingAction[] = [];
  let activeAction: PendingAction | undefined;
  const now = environment.now ?? Date.now;
  const url = `${BASE}/${encodeURIComponent(session.code)}`;
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${session.token}` };
  const report = (status: "connected" | "reconnecting" | "closed", message?: string) => {
    if (!disposed) callbacks.status(status, message);
  };
  const restore = (snapshot: WorldGame) => {
    // Both roles keep the attached object stable. The guest's view country is
    // UI state, never a rewrite of the host's canonical game.player identity.
    if (game) {
      replaceWorldSnapshot(game, snapshot);
      // Reset the worker generation synchronously after replacing its mirror.
      // Late replies from unpublished history cannot resurrect that history.
      getWorldSimulationAuthority(game)?.replace();
    } else game = snapshot;
    callbacks.replaceSnapshot?.(game);
  };
  const resetAuthorityPending = () => {
    authorityEpoch++; guestQueued = guestApplied;
    authorityPending = Promise.resolve(); authorityFailure = undefined;
  };
  const authorityCommand = (country: string, command: WorldCommand, applied?: () => void): boolean => {
    const authority = game && getWorldSimulationAuthority(game);
    if (!authority) return false;
    const epoch = authorityEpoch;
    let execution: Promise<boolean>;
    try { execution = authority.command(country, command); }
    catch (error) { execution = Promise.reject(error); }
    // Enqueue immediately so host input and guest input keep their true order.
    // Completion/acknowledgement is serialized even for out-of-order adapters.
    // A valid stale-target no-op still counts as an applied intent.
    authorityPending = Promise.all([authorityPending, execution]).then(() => {
      if (!disposed && epoch === authorityEpoch) applied?.();
    });
    void authorityPending.catch(error => {
      if (disposed || epoch !== authorityEpoch || authorityFailure !== undefined) return;
      authorityFailure = error ?? new Error("Oyun işlemi tamamlanamadı.");
      failures++; recoverWithHeartbeat = true;
      report("reconnecting", "Oyun işlemi tamamlanamadı; son onaylı durum yükleniyor."); wake();
    });
    return true;
  };
  const applyGuest = () => {
    if (session.role !== "host" || !game || !room?.guestCountry || room.paused || room.status !== "playing") return;
    for (const queued of [...room.commands].sort((a, b) => a.seq - b.seq)) {
      if (queued.seq <= guestQueued) continue;
      if (queued.seq !== guestQueued + 1) break;
      guestQueued = queued.seq;
      if (!authorityCommand(room.guestCountry, queued.command, () => { guestApplied = queued.seq; })) {
        applyWorldCommand(game, room.guestCountry, queued.command); // Stale/dead targets are acknowledged no-ops.
        guestApplied = queued.seq;
      }
    }
  };
  const receive = async (next: WorldRoomView, sent?: Extract<WorldRoomAction, { action: "sync" }>, ownCheckpointedControl = false) => {
    const prior = room;
    // Responses are serialized, but an action can advance control while a host upload is in flight.
    const rejectedUpload = session.role === "host" && sent?.snapshotSeq !== undefined && next.snapshotSeq !== sent.snapshotSeq;
    const changedControl = Boolean(prior && next.controlVersion !== prior.controlVersion && !ownCheckpointedControl);
    const recovered = session.role === "host" && failures > 0;
    const initial = !prior;
    let decoded: WorldGame | null = null, commit: WorldDecodedCommit | null = null;
    const needsSnapshot = next.snapshot && (session.role === "guest" ? next.snapshotSeq > displayedSeq : initial || rejectedUpload || changedControl || recovered);
    if (needsSnapshot) {
      if (decoder) {
        // The decoder validates canonical human identities before constructing
        // its trusted packet. It cannot mutate the mirror until commit below.
        commit = await decoder.decode(next.snapshot, next.hostCountry, next.guestCountry ?? "");
        if (disposed) return;
        if (!commit) throw new RelayError("Oyun kaydı doğrulanamadı.", 502);
      } else {
        decoded = unpackWorld(next.snapshot);
        if (!decoded || decoded.player !== next.hostCountry || decoded.humanCountries?.length !== 2 ||
          decoded.humanCountries[0] !== next.hostCountry || decoded.humanCountries[1] !== next.guestCountry) {
          throw new RelayError("Oyun kaydı doğrulanamadı.", 502);
        }
      }
    }
    room = next;
    nextGuestSeq = Math.max(nextGuestSeq, next.guestSeq);
    const previousPending = outbox.length;
    outbox = outbox.filter(command => command.seq > next.guestSeq);
    if (outbox.length && outbox.length < previousPending) urgent = true;
    if (initial || rejectedUpload || changedControl || recovered) {
      guestApplied = next.ack; resetAuthorityPending();
    }
    retryUpload = undefined;
    recoverWithHeartbeat = false;
    // Pause/control is delivered before replacing or applying a state snapshot.
    callbacks.view(next);
    if (disposed) return;
    if (commit) decoded = commit();
    if (decoded) { restore(decoded); displayedSeq = next.snapshotSeq; }
    applyGuest();
    failures = 0;
    if (next.status === "finished") {
      closed = true; clearRoomSession(); report("closed");
      for (const action of actions.splice(0)) action.reject(new Error("Maç sona erdi."));
    } else report("connected");
  };
  const schedule = (delay: number) => {
    if (disposed || closed) return;
    if (timer !== undefined) environment.clearTimer(timer);
    timer = environment.setTimer(() => { timer = undefined; void pump(); }, delay);
  };
  const request = async (body: WorldRoomAction) => {
    abort = new AbortController();
    requestTimer = environment.setTimer(() => abort?.abort(), REQUEST_TIMEOUT);
    try {
      const response = await environment.fetch(url, { method: "POST", headers, body: jsonBody(body), cache: "no-store", signal: abort.signal });
      const data = await jsonResponse(response) as { room?: unknown };
      if (!validRoom(data?.room, session)) throw new RelayError("Geçersiz oda durumu.", 502);
      return data.room;
    } finally {
      if (requestTimer !== undefined) environment.clearTimer(requestTimer);
      requestTimer = undefined; abort = undefined;
    }
  };
  const sync = async (): Promise<Extract<WorldRoomAction, { action: "sync" }>> => {
    const body: Extract<WorldRoomAction, { action: "sync" }> = { action: "sync", present: environment.visible() };
    // A lost response may have committed this exact upload. Reuse it until the
    // server replies instead of silently changing the payload under the same seq.
    if (retryUpload && body.present) return retryUpload;
    // Oversized local or relay-rejected snapshots cannot become smaller merely
    // by retrying. Fetch the last accepted frame without packing this game again;
    // receive() restores it through the normal host recovery path.
    if (recoverWithHeartbeat) return body;
    if (session.role === "guest" && body.present) {
      if (outbox.length) body.commands = outbox.slice(0, 32).map(entry => ({ seq: entry.seq, command: structuredClone(entry.command) }));
    } else if (game && room?.status === "playing" && !room.paused && body.present) {
      const authority = getWorldSimulationAuthority(game), epoch = authorityEpoch;
      let checkpointAck = guestApplied;
      try {
        if (authority) {
          await authorityPending;
          await authority.flush();
          if (disposed || !environment.visible() || epoch !== authorityEpoch || authority !== getWorldSimulationAuthority(game)) {
            return { action: "sync", present: environment.visible() };
          }
          // Freeze ack before asynchronous packing: later completions must
          // never be acknowledged by an older simulation checkpoint.
          checkpointAck = guestApplied;
          body.snapshot = authority.pack ? await authority.pack() : packWorld(game);
        } else body.snapshot = packWorld(game);
      }
      catch { throw new RelayError("Dünya kaydı oda sınırını aştı veya doğrulanamadı; oyun duraklatıldı.", 413); }
      // A flush can span browser events. Hiding/disposal/replacement must not
      // publish the packet that was started before that lifecycle change.
      if (disposed || !environment.visible() || epoch !== authorityEpoch || authority !== getWorldSimulationAuthority(game)) {
        return { action: "sync", present: environment.visible() };
      }
      body.snapshotSeq = room.snapshotSeq + 1;
      body.ack = checkpointAck; body.controlVersion = room.controlVersion;
    }
    return body;
  };
  const matchesOwnControl = (next: WorldRoomView, control: ControlAction): boolean => {
    if (!room || next.snapshotSeq !== room.snapshotSeq || next.status !== "playing" ||
      next.hostCountry !== room.hostCountry || next.guestCountry !== room.guestCountry) return false;
    if (control.action === "pause") return next.paused && next.speed === room.speed &&
      next.controlVersion === room.controlVersion + Number(!room.paused);
    return control.action === "speed" && next.paused === room.paused && next.speed === control.speed &&
      next.controlVersion === room.controlVersion + Number(room.speed !== control.speed);
  };
  async function pump() {
    if (disposed || closed || running) return;
    running = true; urgent = false;
    const action = activeAction = actions.shift(), started = now();
    let body: WorldRoomAction | undefined;
    try {
      let checkpointedControl = false;
      if (session.role === "host" && action && (action.value.action === "pause" || action.value.action === "speed") &&
        game && room?.status === "playing" && !room.paused && !failures && environment.visible()) {
        // Commit recent local orders before the server freezes its last frame.
        // A speed change may span RAFs; an exactly acknowledged own control
        // must not rewind those later frames or replay already applied inputs.
        try {
          const checkpoint = await sync();
          if (disposed) return;
          if (checkpoint.snapshot) {
            retryUpload = checkpoint;
            const next = await request(checkpoint);
            if (disposed) return;
            await receive(next, checkpoint);
            checkpointedControl = next.snapshotSeq === checkpoint.snapshotSeq &&
              next.controlVersion === checkpoint.controlVersion && next.status === "playing";
          }
        } catch (error) {
          // Pause remains available even if a local snapshot is too large or
          // cannot be committed. Its canonical response performs safe rollback.
          if (action.value.action !== "pause" || error instanceof RelayError && [401, 404, 410].includes(error.status)) throw error;
          retryUpload = undefined;
        }
      }
      body = action?.value ?? await sync();
      if (disposed) return;
      if (session.role === "host" && body.action === "sync" && body.snapshot) retryUpload = body;
      const next = await request(body);
      if (!disposed) await receive(next, body.action === "sync" ? body : undefined,
        Boolean(checkpointedControl && action && matchesOwnControl(next, action.value)));
      action?.resolve();
    } catch (error) {
      action?.reject(error);
      if (!disposed) {
        if (error instanceof RelayError && error.status < 500) retryUpload = undefined;
        if (session.role === "host" && error instanceof RelayError && error.status === 413) recoverWithHeartbeat = true;
        if (session.role === "guest" && body?.action === "sync" && body.commands?.length &&
          error instanceof RelayError && [400, 403, 409, 413].includes(error.status)) {
          // Ownership can change between guest selection and server receipt.
          // Reset the rejected intent chain; a heartbeat refreshes the server sequence
          // before command() is enabled again, preventing permanent poisoned retries.
          outbox = []; nextGuestSeq = room?.guestSeq ?? 0;
        }
        failures++;
        if (error instanceof RelayError && [401, 404, 410].includes(error.status)) {
          closed = true; clearRoomSession(); report("closed", error.message);
          for (const pending of actions.splice(0)) pending.reject(error);
        } else report("reconnecting", error instanceof Error ? error.message : "Bağlantı kesildi; oyun duraklatıldı.");
      }
    } finally {
      running = false;
      activeAction = undefined;
      const cadence = 1000;
      if (!disposed && !closed) schedule(actions.length || urgent ? 0 : failures ? Math.min(8000, 500 * 2 ** Math.min(failures, 4)) : Math.max(0, cadence - (now() - started)));
    }
  }
  const wake = () => {
    urgent = true;
    if (!running) schedule(0);
  };
  const presenceOff = () => {
    if (disposed || closed) return;
    // This small keepalive never carries simulation state or acknowledges commands.
    void environment.fetch(url, { method: "POST", headers, body: JSON.stringify({ action: "sync", present: false }),
      keepalive: true, cache: "no-store" }).catch(() => {});
  };
  const removeVisibility = environment.watchVisibility(() => {
    if (!environment.visible()) { report("reconnecting", "Sekme gizlendi; oyun duraklatıldı."); presenceOff(); }
    wake();
  });
  const removePageHide = environment.watchPageHide(presenceOff);
  schedule(0);
  return {
    attach(value) { game = value; applyGuest(); },
    command(command) {
      if (disposed || closed || failures || !room || room.status !== "playing" || room.paused || !game ||
        !environment.visible() || !isWorldCommand(command) || !canApplyWorldCommand(game, room.country, command)) return;
      if (session.role === "host") {
        if (!authorityCommand(room.country, command)) applyWorldCommand(game, room.country, command);
      }
      else {
        if (outbox.length >= 64) { report("reconnecting", "Komutlar gönderilmeyi bekliyor."); return; }
        outbox.push({ seq: ++nextGuestSeq, command: structuredClone(command) });
      }
      wake();
    },
    action(value) {
      if (disposed || closed) return Promise.reject(new Error("Oda bağlantısı kapalı."));
      if (session.role === "guest" && ["start", "resume", "speed", "options"].includes(value.action)) return Promise.reject(new Error("Bu kontrol oda sahibine ait."));
      if (value.action === "country" && (room && room.status !== "waiting" || !countryIndexById.has(value.country))) {
        return Promise.reject(new Error("Ülke yalnızca lobide değiştirilebilir."));
      }
      if (actions.length >= 16) return Promise.reject(new Error("Oda kontrolleri gönderilmeyi bekliyor."));
      return new Promise<void>((resolve, reject) => { actions.push({ value: structuredClone(value), resolve, reject }); wake(); });
    },
    dispose() {
      if (disposed) return;
      disposed = true; decoder?.dispose();
      if (timer !== undefined) environment.clearTimer(timer);
      if (requestTimer !== undefined) environment.clearTimer(requestTimer);
      abort?.abort(); removeVisibility(); removePageHide();
      activeAction?.reject(new Error("Oda bağlantısı kapalı."));
      for (const action of actions.splice(0)) action.reject(new Error("Oda bağlantısı kapalı."));
      outbox = []; game = null;
      resetAuthorityPending();
    },
  };
}

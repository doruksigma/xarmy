import type { Kind, Point } from "../config";
import type { WorldGame, WorldUnit } from "./types";
import { invalidateWorldVisibility } from "./visibility";
import { updateWorldFrontCellsSince } from "./fronts";

type Metadata = Omit<WorldGame, "units" | "territory">;
type UnitPatch = { index: number; order?: WorldUnit["order"]; path?: Point[]; transport?: WorldUnit["transport"] | null };
type TerritoryPatch = { full?: Uint16Array; indices?: Uint32Array; owners?: Uint16Array; previousRevision: number };

/** Internal worker transport, not a save/network format. Numeric state retains
 * double precision; paths/orders travel only when changed. A full packet is an
 * explicit rebase. Delta packets require the immediately preceding sequence. */
export type WorldSimulationSnapshot = {
  format: 1; gameId: string; sequence: number; base: number | null;
  metadata: Partial<Metadata>; removed: (keyof Metadata)[];
  countries: string[]; values: Float64Array; patches: UnitPatch[];
  territory: TerritoryPatch;
};

const KINDS: readonly Kind[] = ["light", "heavy", "artillery", "aircraft"];
const STANCES: readonly WorldUnit["stance"][] = ["manual", "attack", "defend"];
// id/country/kind/stance/flags, x/y/hp/cooldown/waypoint/replan/nextOrder,
// experience/morale/entrenchment/lastCombat, route.next.
const WIDTH = 17;
const own = (value: object, key: PropertyKey) => Object.hasOwn(value, key);
const has = (unit: WorldUnit, key: keyof WorldUnit) => unit[key] !== undefined || own(unit, key);
type UnitBaseline = { order: WorldUnit["order"]; path: Point[]; transport?: WorldUnit["transport"]; seen: number };
type Receiver = { sequence: number; units: WorldUnit[]; territory: Uint16Array };
const receivers = new WeakMap<WorldGame, Receiver>();

function equalTree(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let index = 0; index < a.length; index++) if (!equalTree(a[index], b[index])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  let count = 0;
  for (const key in left) { if (!own(right, key) || !equalTree(left[key], right[key])) return false; count++; }
  for (const key in right) { void key; count--; }
  return count === 0;
}

function equalPoints(a: readonly Point[], b: readonly Point[]): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) {
    if (!Object.is(a[index].x, b[index].x) || !Object.is(a[index].y, b[index].y)) return false;
  }
  return true;
}

function equalOrder(a: WorldUnit["order"], b: WorldUnit["order"]): boolean {
  if (a.mode !== b.mode) return false;
  if (a.mode === "hold") return true;
  if (a.mode === "move" && b.mode === "move") return Object.is(a.point.x, b.point.x) && Object.is(a.point.y, b.point.y);
  if (a.mode === "attack" && b.mode === "attack") return a.target === b.target;
  // next is a hot numeric field: advancing a route must not recopy its axis.
  return a.mode === "route" && b.mode === "route" && equalPoints(a.points, b.points) &&
    own(a, "plan") === own(b, "plan") && equalTree(a.plan, b.plan);
}

function flagsOf(unit: WorldUnit): number {
  return Number(unit.pocketed) | (has(unit, "entrenching") ? 2 : 0) | (unit.entrenching ? 4 : 0) |
    (unit.entrenching === undefined ? 8 : 0) | (has(unit, "groupPaused") ? 16 : 0) |
    (unit.groupPaused ? 32 : 0) | (unit.groupPaused === undefined ? 64 : 0) |
    (has(unit, "experience") ? 128 : 0) | (has(unit, "morale") ? 256 : 0) |
    (has(unit, "entrenchment") ? 512 : 0) | (has(unit, "lastCombat") ? 1024 : 0);
}

/** Encoder instances belong to one worker generation. Post each returned
 * packet before advancing the game again; postMessage performs the immutable
 * clone of changed metadata/path records and transfers only fresh buffers. */
export function createWorldSnapshotEncoder() {
  let sequence = 0, gameId = "", revision = 0, territory: Uint16Array | undefined;
  let metadata: Partial<Metadata> = {};
  const units = new Map<number, UnitBaseline>();
  function reset() { sequence = 0; gameId = ""; revision = 0; territory = undefined; metadata = {}; units.clear(); }
  return {
    reset,
    encode(game: WorldGame, force = false): { packet: WorldSimulationSnapshot; transfer: Transferable[] } {
      if (gameId && gameId !== game.id) reset();
      const full = force || !sequence;
      const base = full ? null : sequence;
      sequence++; gameId = game.id;
      const { units: army, territory: owners, ...current } = game;
      const changes: Partial<Metadata> = {}, removed: (keyof Metadata)[] = [];
      const previousMetadata = metadata as Record<string, unknown>, nextMetadata = current as Record<string, unknown>;
      for (const key of Object.keys(current) as (keyof Metadata)[]) {
        if (full || !own(metadata, key) || !equalTree(previousMetadata[key], nextMetadata[key])) {
          (changes as Record<string, unknown>)[key] = nextMetadata[key];
          previousMetadata[key] = structuredClone(nextMetadata[key]);
        }
      }
      for (const key of Object.keys(metadata) as (keyof Metadata)[]) if (!own(current, key)) {
        removed.push(key); delete metadata[key];
      }
      const countries = Object.keys(game.countries), countryIndex = new Map(countries.map((id, index) => [id, index]));
      const values = new Float64Array(army.length * WIDTH), patches: UnitPatch[] = [];
      for (let index = 0; index < army.length; index++) {
        const unit = army[index], offset = index * WIDTH;
        values[offset] = unit.id; values[offset + 1] = countryIndex.get(unit.country)!;
        values[offset + 2] = KINDS.indexOf(unit.kind); values[offset + 3] = STANCES.indexOf(unit.stance);
        values[offset + 4] = flagsOf(unit);
        values[offset + 5] = unit.x; values[offset + 6] = unit.y; values[offset + 7] = unit.hp;
        values[offset + 8] = unit.cooldown; values[offset + 9] = unit.waypoint; values[offset + 10] = unit.replan;
        values[offset + 11] = unit.nextOrder;
        values[offset + 12] = unit.experience ?? NaN; values[offset + 13] = unit.morale ?? NaN;
        values[offset + 14] = unit.entrenchment ?? NaN; values[offset + 15] = unit.lastCombat ?? NaN;
        values[offset + 16] = unit.order.mode === "route" ? unit.order.next : 0;
        const previous = units.get(unit.id);
        const orderChanged = full || !previous || !equalOrder(previous.order, unit.order);
        const pathChanged = full || !previous || !equalPoints(previous.path, unit.path);
        const transportChanged = full || !previous || !equalTree(previous.transport, unit.transport);
        if (orderChanged || pathChanged || transportChanged) {
          const patch: UnitPatch = { index };
          if (orderChanged) patch.order = unit.order;
          if (pathChanged) patch.path = unit.path;
          if (transportChanged) patch.transport = unit.transport ?? null;
          patches.push(patch);
        }
        if (previous) {
          if (orderChanged) previous.order = structuredClone(unit.order);
          if (pathChanged) previous.path = unit.path.map(point => ({ ...point }));
          if (transportChanged) previous.transport = unit.transport ? structuredClone(unit.transport) : undefined;
          previous.seen = sequence;
        } else units.set(unit.id, { order: structuredClone(unit.order), path: unit.path.map(point => ({ ...point })),
          transport: unit.transport ? structuredClone(unit.transport) : undefined, seen: sequence });
      }
      for (const [id, previous] of units) if (previous.seen !== sequence) units.delete(id);
      const patch: TerritoryPatch = { previousRevision: revision };
      const transfer: Transferable[] = [values.buffer];
      if (full || !territory || territory.length !== owners.length) {
        territory = owners.slice(); patch.full = owners.slice(); transfer.push(patch.full.buffer);
      } else {
        const indices: number[] = [], changed: number[] = [];
        for (let cell = 0; cell < owners.length; cell++) if (territory[cell] !== owners[cell]) {
          territory[cell] = owners[cell]; indices.push(cell); changed.push(owners[cell]);
        }
        if (indices.length) {
          patch.indices = Uint32Array.from(indices); patch.owners = Uint16Array.from(changed);
          transfer.push(patch.indices.buffer, patch.owners.buffer);
        }
      }
      revision = game.revision;
      return { packet: { format: 1, gameId, sequence, base, metadata: changes, removed, countries, values, patches, territory: patch }, transfer };
    },
  };
}

function syncRecord(target: object, source: object): void {
  const destination = target as Record<string, unknown>, incoming = source as Record<string, unknown>;
  for (const key in destination) if (!own(incoming, key)) delete destination[key];
  for (const key in incoming) if (!Object.is(destination[key], incoming[key]) || !own(destination, key)) destination[key] = incoming[key];
}

function applyMetadata(game: WorldGame, packet: WorldSimulationSnapshot): void {
  const metadata = packet.metadata;
  if (packet.base === null) for (const key of Object.keys(game)) {
    if (key !== "units" && key !== "territory" && !own(metadata, key)) Reflect.deleteProperty(game, key);
  }
  for (const key of packet.removed) Reflect.deleteProperty(game, key);
  for (const key of Object.keys(metadata) as (keyof Metadata)[]) {
    if (key === "cities" && metadata.cities && game.cities.length === metadata.cities.length &&
      game.cities.every((city, index) => city.id === metadata.cities![index].id)) {
      for (let index = 0; index < game.cities.length; index++) syncRecord(game.cities[index], metadata.cities[index]);
    } else if (key === "countries" && metadata.countries) {
      for (const id in game.countries) if (!own(metadata.countries, id)) delete game.countries[id];
      for (const id in metadata.countries) {
        if (game.countries[id]) syncRecord(game.countries[id], metadata.countries[id]);
        else game.countries[id] = metadata.countries[id];
      }
    } else (game as unknown as Record<string, unknown>)[key] = metadata[key];
  }
}

/** Apply only trusted packets from this battle's worker generation. The caller
 * rejects stale generation IDs before this function. No simulation runs here;
 * the root object, surviving unit objects and city/territory identities remain
 * stable, avoiding global renderer cache rebuilds for every worker response. */
export function applyWorldSimulationSnapshot(game: WorldGame, packet: WorldSimulationSnapshot): void {
  const receiver = receivers.get(game), rows = packet.values, count = rows.length / WIDTH;
  if (packet.format !== 1 || packet.gameId !== game.id || !Number.isInteger(count) ||
    packet.base !== null && (!receiver || receiver.sequence !== packet.base || receiver.units !== game.units || receiver.territory !== game.territory)) {
    throw new Error("World simulation snapshot baseline mismatch");
  }
  if (packet.territory.indices?.length !== packet.territory.owners?.length) throw new Error("World simulation territory delta mismatch");
  if (packet.base === null && !packet.territory.full) throw new Error("World simulation initial territory missing");
  let sameRoster = game.units.length === count;
  if (sameRoster) for (let index = 0; index < count; index++) if (game.units[index].id !== rows[index * WIDTH]) { sameRoster = false; break; }
  if (!sameRoster) {
    const existing = new Map(game.units.map(unit => [unit.id, unit])), next: WorldUnit[] = [];
    for (let index = 0; index < count; index++) {
      const id = rows[index * WIDTH];
      next.push(existing.get(id) ?? { id, order: { mode: "hold" }, path: [] } as unknown as WorldUnit);
    }
    game.units = next;
  }
  for (const patch of packet.patches) {
    const unit = game.units[patch.index]; if (!unit) throw new Error("World simulation unit delta mismatch");
    if (patch.order) unit.order = patch.order;
    if (patch.path) unit.path = patch.path;
    if (own(patch, "transport")) {
      if (patch.transport) unit.transport = patch.transport;
      else delete unit.transport;
    }
  }
  for (let index = 0; index < count; index++) {
    const unit = game.units[index], offset = index * WIDTH, flags = rows[offset + 4];
    unit.country = packet.countries[rows[offset + 1]]; unit.kind = KINDS[rows[offset + 2]]; unit.stance = STANCES[rows[offset + 3]];
    unit.x = rows[offset + 5]; unit.y = rows[offset + 6]; unit.hp = rows[offset + 7]; unit.cooldown = rows[offset + 8];
    unit.waypoint = rows[offset + 9]; unit.replan = rows[offset + 10]; unit.nextOrder = rows[offset + 11];
    unit.pocketed = Boolean(flags & 1);
    if (flags & 2) unit.entrenching = flags & 8 ? undefined : Boolean(flags & 4); else if (own(unit, "entrenching")) delete unit.entrenching;
    if (flags & 16) unit.groupPaused = flags & 64 ? undefined : Boolean(flags & 32); else if (own(unit, "groupPaused")) delete unit.groupPaused;
    // Keep hot writes monomorphic: a dynamic property loop here touches four
    // different fields on every one of 15,000 armies at each worker reply.
    if (flags & 128) unit.experience = Number.isNaN(rows[offset + 12]) ? undefined : rows[offset + 12];
    else if (own(unit, "experience")) delete unit.experience;
    if (flags & 256) unit.morale = Number.isNaN(rows[offset + 13]) ? undefined : rows[offset + 13];
    else if (own(unit, "morale")) delete unit.morale;
    if (flags & 512) unit.entrenchment = Number.isNaN(rows[offset + 14]) ? undefined : rows[offset + 14];
    else if (own(unit, "entrenchment")) delete unit.entrenchment;
    if (flags & 1024) unit.lastCombat = Number.isNaN(rows[offset + 15]) ? undefined : rows[offset + 15];
    else if (own(unit, "lastCombat")) delete unit.lastCombat;
    if (unit.order.mode === "route") unit.order.next = rows[offset + 16];
  }
  const territory = packet.territory;
  if (territory.full) {
    // A full rebase can reuse a revision number with different ownership. Its
    // new identity explicitly discards any renderer index from the old base.
    game.territory = territory.full;
  } else if (territory.indices && territory.owners) {
    for (let index = 0; index < territory.indices.length; index++) game.territory[territory.indices[index]] = territory.owners[index];
  }
  applyMetadata(game, packet);
  if (!territory.full) updateWorldFrontCellsSince(game, territory.indices ?? [], territory.previousRevision);
  invalidateWorldVisibility(game);
  receivers.set(game, { sequence: packet.sequence, units: game.units, territory: game.territory });
}

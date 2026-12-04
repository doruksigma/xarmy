import { cities, countries, countryIndexById, data, initialOwners, WORLD_HEIGHT, WORLD_WIDTH } from "./geography";
import { validWorld } from "./storage";
import type { WorldGame, WorldUnit, WorldTransport } from "./types";
import { MAX_ROUTE_POINTS, units } from "../config";
import type { Kind, Point } from "../config";
import { deflateSync, Inflate, strFromU8, strToU8 } from "fflate";
import { MAX_COUNTRY_UNITS, MAX_WORLD_UNITS } from "./limits";

export const MAX_WORLD_BODY_BYTES = 3.5 * 1024 * 1024;
export const MAX_WORLD_RESPONSE_BYTES = 4 * 1024 * 1024;
/** Leave room for sequence/control fields and a bounded command envelope. */
export const MAX_WORLD_SNAPSHOT_BYTES = 3 * 1024 * 1024;
/** Independent of compressed/wire size. Never allocate unbounded output. */
export const MAX_WORLD_DECODED_UNIT_BYTES = 32 * 1024 * 1024;
const MAX_RUNS = Math.floor(MAX_WORLD_SNAPSHOT_BYTES / 10);
const ENCODING = "dot-front-world-delta-1";
const COMPACT_ENCODING = "dot-front-world-delta-2";

// The source hash alone does not cover later minimum-island/city anchors.
// Bind both delta ownership and rehydrated city metadata to this exact atlas.
let atlasHash = 2166136261;
for (const owner of initialOwners) atlasHash = Math.imul(atlasHash ^ owner, 16777619) >>> 0;
const staticMetadata = JSON.stringify([countries.map(country => country.id), cities.map(city =>
  [city.id, city.name, city.country, city.x, city.y, city.terrain, Boolean(city.port)])]);
for (let index = 0; index < staticMetadata.length; index++) atlasHash = Math.imul(atlasHash ^ staticMetadata.charCodeAt(index), 16777619) >>> 0;
export const WORLD_ATLAS_BASE = `${data.scenario}:${data.sourceSha256}:${atlasHash.toString(16).padStart(8, "0")}`;
const cityIndexById = new Map(cities.map((city, index) => [city.id, index]));
const cityFields = new Set(["id", "name", "home", "owner", "terrain", "port", "x", "y", "capturing", "progress", "production", "recruit"]);

type RouteOrder = Extract<WorldUnit["order"], { mode: "route" }>;
type IndexedPlan = Omit<NonNullable<RouteOrder["plan"]>, "axis"> & { axisIndex: number; axis?: never };
type PackedUnit = Omit<WorldUnit, "order"> & {
  order: WorldUnit["order"] | (Omit<RouteOrder, "plan"> & { plan: IndexedPlan });
};
type PackedUnitRow = [id: number, country: number, kind: number, x: number, y: number, hp: number,
  cooldown: number, stance: number, order: PackedUnit["order"], path: Point[], waypoint: number,
  replan: number, nextOrder: number, pocketed: boolean, optionalMask: number, ...optional: (number | boolean | WorldTransport)[]];
type CompressedUnits = { codec: "deflate-utf8-1"; data: string; bytes: number; count: number };
export type PackedWorld = Omit<WorldGame, "territory" | "cities" | "units"> & {
  encoding: typeof ENCODING | typeof COMPACT_ENCODING;
  units: PackedUnit[];
  /** Large worlds use one of these lossless alternatives, with units empty.
   * Version 2 prevents old clients interpreting an empty army as real state. */
  unitRows?: PackedUnitRow[];
  compressedUnits?: CompressedUnits;
  /** Optional lossless dictionary. Legacy packets keep axes inline. */
  planAxes?: Point[][];
  /** Static fields come from the fingerprinted atlas; tuple order is preserved. */
  cities: [atlasIndex: number, owner: number, capturing: number, progress: number, production: number, recruit?: Kind][];
  territory: { base: string; runs: [start: number, count: number, owner: number][] };
};

/** A validated snapshot replaces optional state too: a legacy/rollback frame's
 * absent fields must not retain optimistic groups, treaties or settings. Keep
 * the root object stable for the renderer and online controller. */
export function replaceWorldSnapshot(target: WorldGame, source: WorldGame): void {
  for (const key of ["options", "groups", "nextGroupId", "treaties", "offers", "nextOfferId", "productionCursor", "humanCountries", "aircraftBalance"] as const) {
    if (!Object.hasOwn(source, key)) delete target[key];
  }
  Object.assign(target, source);
}

/** Count exact JSON UTF-8 bytes without first allocating an unbounded string.
 * Only ordinary JSON trees are accepted. Shared plan axes are fine; cycles,
 * accessors, sparse arrays and non-JSON values are rejected before cloning. */
function withinBudget(value: unknown, budget = MAX_WORLD_SNAPSHOT_BYTES): boolean {
  let remaining = budget;
  const ancestors = new WeakSet<object>();
  const consume = (bytes: number) => (remaining -= bytes) >= 0;
  function string(value: string): boolean {
    if (value.length > remaining || !consume(2)) return false;
    for (let index = 0; index < value.length; index++) {
      const code = value.charCodeAt(index);
      let bytes = 1;
      if (code === 34 || code === 92) bytes = 2;
      else if (code < 32) bytes = [8, 9, 10, 12, 13].includes(code) ? 2 : 6;
      else if (code < 128) bytes = 1;
      else if (code < 2048) bytes = 2;
      else if (code >= 0xd800 && code <= 0xdbff) {
        const next = value.charCodeAt(index + 1);
        if (next >= 0xdc00 && next <= 0xdfff) { bytes = 4; index++; } else bytes = 6;
      } else bytes = code >= 0xdc00 && code <= 0xdfff ? 6 : 3;
      if (!consume(bytes)) return false;
    }
    return true;
  }
  function visit(value: unknown, depth: number): boolean {
    if (depth > 24) return false;
    if (value === null) return consume(4);
    if (typeof value === "string") return string(value);
    if (typeof value === "number") return Number.isFinite(value) && consume(String(value).length);
    if (typeof value === "boolean") return consume(value ? 4 : 5);
    if (!value || typeof value !== "object" || ancestors.has(value)) return false;
    if (!consume(2)) return false;
    ancestors.add(value);
    try {
      if (Array.isArray(value)) {
        if (value.length > Math.floor((remaining + 1) / 2)) return false;
        for (let index = 0; index < value.length; index++) {
          const entry = Object.getOwnPropertyDescriptor(value, String(index));
          if (!entry || !("value" in entry) || index > 0 && !consume(1) || !visit(entry.value, depth + 1)) return false;
        }
      } else {
        const prototype = Object.getPrototypeOf(value);
        if (prototype !== Object.prototype && prototype !== null) return false;
        let count = 0;
        for (const key in value) if (Object.hasOwn(value, key)) {
          const entry = Object.getOwnPropertyDescriptor(value, key);
          if (!entry || !("value" in entry) || count++ > 0 && !consume(1) || !string(key) || !consume(1) ||
            !visit(entry.value, depth + 1)) return false;
        }
      }
      return true;
    } finally { ancestors.delete(value); }
  }
  try { return visit(value, 0); } catch { return false; }
}

const unitKinds: readonly Kind[] = ["light", "heavy", "artillery", "aircraft"];
const unitStances: readonly WorldUnit["stance"][] = ["manual", "attack", "defend"];
const optionalUnitFields = ["experience", "morale", "entrenchment", "lastCombat", "entrenching", "groupPaused", "transport"] as const;
const unitFields = new Set(["id", "country", "kind", "x", "y", "hp", "cooldown", "stance", "order", "path", "waypoint", "replan", "nextOrder", "pocketed", ...optionalUnitFields]);
function compactUnits(source: readonly PackedUnit[]): PackedUnitRow[] {
  return source.map(unit => {
    // Future dynamic fields require an explicit protocol update, never a
    // silent loss while compacting an otherwise valid stored campaign.
    if (Object.keys(unit).some(key => !unitFields.has(key))) throw new Error("Online world snapshot limit or unsupported unit state");
    let mask = 0; const optional: (number | boolean | WorldTransport)[] = [];
    optionalUnitFields.forEach((key, bit) => {
      if (Object.hasOwn(unit, key)) { mask |= 1 << bit; optional.push(unit[key]!); }
    });
    return [unit.id, countryIndexById.get(unit.country)!, unitKinds.indexOf(unit.kind), unit.x, unit.y, unit.hp,
      unit.cooldown, unitStances.indexOf(unit.stance), unit.order, unit.path, unit.waypoint, unit.replan, unit.nextOrder, unit.pocketed, mask, ...optional];
  });
}
function restoreUnits(value: unknown): PackedUnit[] | null {
  if (!Array.isArray(value) || value.length > MAX_WORLD_UNITS) return null;
  const result: PackedUnit[] = [], countryCounts = new Uint16Array(countries.length + 1);
  for (const row of value) {
    if (!Array.isArray(row) || row.length < 15 || row.length > 15 + optionalUnitFields.length) return null;
    const [id, country, kind, x, y, hp, cooldown, stance, order, path, waypoint, replan, nextOrder, pocketed, mask] = row;
    if (!Number.isSafeInteger(country) || country < 1 || country > countries.length || ++countryCounts[country] > MAX_COUNTRY_UNITS ||
      !Number.isSafeInteger(kind) || kind < 0 || kind >= unitKinds.length || !Number.isSafeInteger(stance) || stance < 0 || stance >= unitStances.length ||
      !Number.isSafeInteger(mask) || mask < 0 || mask >= 1 << optionalUnitFields.length) return null;
    const unit: PackedUnit = { id, country: countries[country - 1].id, kind: unitKinds[kind], x, y, hp, cooldown,
      stance: unitStances[stance], order, path, waypoint, replan, nextOrder, pocketed };
    let index = 15;
    optionalUnitFields.forEach((key, bit) => {
      if (mask & 1 << bit) Object.assign(unit, { [key]: row[index++] });
    });
    if (index !== row.length) return null;
    result.push(unit);
  }
  return result;
}
function base64(bytes: Uint8Array): string {
  const native = bytes as Uint8Array & { toBase64?: () => string };
  if (typeof native.toBase64 === "function") return native.toBase64();
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 16384) binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  return btoa(binary);
}
function compressedRows(value: unknown): unknown[] | null {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 4) return null;
  const packed = value as CompressedUnits;
  if (packed.codec !== "deflate-utf8-1" || !Number.isSafeInteger(packed.count) || packed.count < 1 || packed.count > MAX_WORLD_UNITS ||
    !Number.isSafeInteger(packed.bytes) || packed.bytes < packed.count * 2 || packed.bytes > MAX_WORLD_DECODED_UNIT_BYTES ||
    typeof packed.data !== "string" || packed.data.length > MAX_WORLD_SNAPSHOT_BYTES || packed.data.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(packed.data)) return null;
  const native = Uint8Array as typeof Uint8Array & { fromBase64?: (value: string) => Uint8Array };
  let compressed: Uint8Array;
  if (typeof native.fromBase64 === "function") compressed = native.fromBase64(packed.data);
  else {
    const binary = atob(packed.data);
    compressed = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) compressed[index] = binary.charCodeAt(index);
  }
  const decoded = new Uint8Array(packed.bytes); let offset = 0, finished = false;
  const inflater = new Inflate((chunk, final) => {
    if (offset + chunk.length > decoded.length) throw new Error("Online world decoded units exceed limit");
    decoded.set(chunk, offset); offset += chunk.length; finished = final;
  });
  // Fixed 4 KiB input chunks bound temporary expansion too: even a forged
  // high-ratio stream aborts before inflating its entire claimed contents.
  // Tiny byte-sized pushes would repeatedly copy the 32 KiB history window.
  for (let start = 0; start < compressed.length; start += 4096) inflater.push(compressed.subarray(start, start + 4096), start + 4096 >= compressed.length);
  if (!finished || offset !== packed.bytes) return null;
  const rows: unknown = JSON.parse(strFromU8(decoded));
  return Array.isArray(rows) && rows.length === packed.count ? rows : null;
}

/** Stable, lossless retry snapshot. No paths, orders, timers or units are dropped. */
export function packWorld(game: WorldGame): PackedWorld {
  if (!validWorld(game)) throw new Error("Invalid online world");
  if (["planAxes", "unitRows", "compressedUnits"].some(key => Object.hasOwn(game, key))) throw new Error("Invalid online world wire state");
  const { territory, cities: liveCities, ...liveState } = game;
  const packedCities: PackedWorld["cities"] = liveCities.map(city => {
    // A future dynamic city field needs an explicit protocol change, never a
    // silent drop just because local storage currently permits extra fields.
    if (Object.keys(city).some(key => !cityFields.has(key))) throw new Error("Invalid online world city state");
    const tuple: PackedWorld["cities"][number] = [cityIndexById.get(city.id)!, countryIndexById.get(city.owner)!,
      city.capturing === null ? 0 : countryIndexById.get(city.capturing)!, city.progress, city.production];
    if (city.recruit !== undefined) tuple.push(city.recruit);
    return tuple;
  });
  const runs: PackedWorld["territory"]["runs"] = [];
  for (let cell = 0; cell < initialOwners.length; cell++) {
    const owner = territory[cell];
    if (owner === initialOwners[cell]) continue;
    const last = runs[runs.length - 1];
    if (last && last[0] + last[1] === cell && last[2] === owner) last[1]++;
    else {
      if (runs.length >= MAX_RUNS) throw new Error("Online world exceeds the snapshot limit");
      runs.push([cell, 1, owner]);
    }
  }
  // Shared drawn axes can otherwise repeat hundreds of times in a large army.
  // Only repeated axes are pooled; every unit's actual route/path stays intact.
  const axes = new Map<string, { axis: Point[]; uses: number; index?: number }>();
  for (const unit of game.units) if (unit.order.mode === "route" && unit.order.plan) {
    if (Object.keys(unit.order.plan).some(key => !["axis", "width", "offset", "depth"].includes(key))) {
      throw new Error("Invalid online world plan state");
    }
    const key = JSON.stringify(unit.order.plan.axis), existing = axes.get(key);
    if (existing) existing.uses++; else axes.set(key, { axis: unit.order.plan.axis, uses: 1 });
  }
  const planAxes: Point[][] = [];
  for (const axis of axes.values()) if (axis.uses > 1) { axis.index = planAxes.length; planAxes.push(axis.axis); }
  const packedUnits: PackedUnit[] = game.units.map(unit => {
    if (unit.order.mode !== "route" || !unit.order.plan) return unit;
    const index = axes.get(JSON.stringify(unit.order.plan.axis))!.index;
    if (index === undefined) return unit;
    const { axis, ...plan } = unit.order.plan; void axis;
    return { ...unit, order: { ...unit.order, plan: { ...plan, axisIndex: index } } };
  });
  const packed: PackedWorld = { ...liveState, units: packedUnits, ...(planAxes.length ? { planAxes } : {}),
    cities: packedCities, encoding: ENCODING, territory: { base: WORLD_ATLAS_BASE, runs } };
  if (packedUnits.length > 600) {
    const rows = compactUnits(packedUnits);
    if (!withinBudget(rows, MAX_WORLD_DECODED_UNIT_BYTES)) throw new Error("Online world decoded units exceed snapshot limit");
    const bytes = strToU8(JSON.stringify(rows));
    packed.encoding = COMPACT_ENCODING; packed.units = [];
    if (bytes.length >= 128 * 1024) {
      const compressed = deflateSync(bytes, { level: 1 });
      if (compressed.length * 4 / 3 < bytes.length * .9) packed.compressedUnits = { codec: "deflate-utf8-1", data: base64(compressed), bytes: bytes.length, count: rows.length };
      else packed.unitRows = rows;
    } else packed.unitRows = rows;
  }
  if (!withinBudget(packed)) throw new Error("Online world exceeds the snapshot limit or contains non-JSON state");
  return structuredClone(packed);
}

/** Validate bounded sparse differences before allocating the fixed 1.4 MB grid.
 * Wire and already-stored world rooms use the same strict version; classic
 * packets and other atlas revisions can never be silently reinterpreted. */
export function unpackWorld(value: unknown): WorldGame | null {
  try {
    if (!value || typeof value !== "object" || !withinBudget(value)) return null;
    const packed = value as PackedWorld;
    if (packed.version !== 1 || packed.encoding !== ENCODING && packed.encoding !== COMPACT_ENCODING || !packed.territory ||
      packed.territory.base !== WORLD_ATLAS_BASE || !Array.isArray(packed.territory.runs) ||
      packed.territory.runs.length > MAX_RUNS || Object.keys(packed.territory).some(key => key !== "base" && key !== "runs")) return null;
    if (!Array.isArray(packed.units) || packed.units.length > MAX_WORLD_UNITS) return null;
    let decodedUnits: PackedUnit[] = packed.units;
    if (packed.encoding === COMPACT_ENCODING) {
      if (packed.units.length || Object.hasOwn(packed, "unitRows") === Object.hasOwn(packed, "compressedUnits")) return null;
      const restored = restoreUnits(Object.hasOwn(packed, "compressedUnits") ? compressedRows(packed.compressedUnits) : packed.unitRows);
      if (!restored) return null;
      decodedUnits = restored;
    } else if (Object.hasOwn(packed, "unitRows") || Object.hasOwn(packed, "compressedUnits")) return null;
    if (Object.hasOwn(packed, "planAxes")) {
      if (!Array.isArray(packed.planAxes) || !packed.planAxes.length || packed.planAxes.length > MAX_WORLD_UNITS) return null;
      const unique = new Set<string>();
      for (const axis of packed.planAxes) {
        if (!Array.isArray(axis) || !axis.length || axis.length > MAX_ROUTE_POINTS || !axis.every(point =>
          point && typeof point === "object" && Object.keys(point).length === 2 && Object.hasOwn(point, "x") && Object.hasOwn(point, "y") &&
          Number.isFinite(point.x) && point.x >= 0 && point.x < WORLD_WIDTH &&
          Number.isFinite(point.y) && point.y >= 0 && point.y < WORLD_HEIGHT)) return null;
        const key = JSON.stringify(axis); if (unique.has(key)) return null; unique.add(key);
      }
    }
    const usedAxes = new Set<number>();
    for (const unit of decodedUnits) {
      if (!unit || typeof unit !== "object" || !unit.order || typeof unit.order !== "object") return null;
      if (unit.order.mode !== "route" || !unit.order.plan) continue;
      const plan = unit.order.plan;
      if (typeof plan !== "object" || Array.isArray(plan)) return null;
      if (Object.hasOwn(plan, "axisIndex")) {
        if (Object.keys(plan).length !== 4 || !["axisIndex", "width", "offset", "depth"].every(key => Object.hasOwn(plan, key)) ||
          !("axisIndex" in plan) || !Number.isSafeInteger(plan.axisIndex) || !packed.planAxes ||
          plan.axisIndex < 0 || plan.axisIndex >= packed.planAxes.length) return null;
        usedAxes.add(plan.axisIndex);
      } else if (Object.keys(plan).length !== 4 || !["axis", "width", "offset", "depth"].every(key => Object.hasOwn(plan, key))) return null;
    }
    if (packed.planAxes && usedAxes.size !== packed.planAxes.length) return null;
    if (!Array.isArray(packed.cities) || packed.cities.length !== cities.length) return null;
    const seenCities = new Set<number>();
    for (const tuple of packed.cities) {
      if (!Array.isArray(tuple) || (tuple.length !== 5 && tuple.length !== 6)) return null;
      const [index, owner, capturing, progress, production, recruit] = tuple;
      if (tuple.length === 6 && (typeof recruit !== "string" || !Object.hasOwn(units, recruit))) return null;
      if (!Number.isSafeInteger(index) || index < 0 || index >= cities.length || seenCities.has(index) ||
        !Number.isSafeInteger(owner) || owner < 1 || owner > countries.length ||
        !Number.isSafeInteger(capturing) || capturing < 0 || capturing > countries.length ||
        !Number.isFinite(progress) || progress < 0 || !Number.isFinite(production) || production < 0) return null;
      seenCities.add(index);
    }
    let end = 0, previousOwner = -1;
    for (const run of packed.territory.runs) {
      if (!Array.isArray(run) || run.length !== 3) return null;
      const [start, count, owner] = run;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(count) || !Number.isSafeInteger(owner) ||
        start < end || start < 0 || count < 1 || start >= initialOwners.length || count > initialOwners.length - start ||
        owner < 1 || owner > countries.length || start === end && previousOwner === owner) return null;
      for (let cell = start; cell < start + count; cell++) if (!initialOwners[cell] || initialOwners[cell] === owner) return null;
      end = start + count; previousOwner = owner;
    }
    const { encoding, territory, cities: cityTuples, planAxes, unitRows, compressedUnits, ...state } = packed;
    void encoding; void unitRows; void compressedUnits;
    const owners = initialOwners.slice();
    for (const [start, count, owner] of territory.runs) owners.fill(owner, start, start + count);
    const restoredCities: WorldGame["cities"] = cityTuples.map(([index, owner, capturing, progress, production, recruit]) => {
      const city = cities[index];
      return { id: city.id, name: city.name, x: city.x, y: city.y, home: city.country,
        owner: countries[owner - 1].id, terrain: city.terrain, port: Boolean(city.port),
        capturing: capturing ? countries[capturing - 1].id : null, progress, production, ...(recruit === undefined ? {} : { recruit }) };
    });
    // Compressed rows came from this call's JSON.parse: their entire tree is
    // already private. Clone the wire-owned metadata, but do not copy those
    // thousands of fresh orders/paths again. Raw tuples and legacy packets
    // still need a full clone because their nested objects belong to callers.
    const restored = packed.encoding === COMPACT_ENCODING && Object.hasOwn(packed, "compressedUnits")
      ? { ...structuredClone({ ...state, units: [] }), units: decodedUnits }
      : structuredClone({ ...state, units: decodedUnits });
    for (const unit of restored.units) if (unit.order.mode === "route" && unit.order.plan && "axisIndex" in unit.order.plan) {
      const { axisIndex, width, offset, depth } = unit.order.plan;
      // Each army owns its restored axis; neither another army nor the wire
      // snapshot can be mutated through a shared dictionary reference.
      unit.order = { ...unit.order, plan: { axis: planAxes![axisIndex].map(point => ({ ...point })), width, offset, depth } };
    }
    const game = { ...restored, cities: restoredCities, territory: owners };
    return validWorld(game) ? game : null;
  } catch { return null; }
}

import { cities, countries, countryIndexById, data, initialOwners, WORLD_HEIGHT, WORLD_WIDTH } from "./geography";
import { validWorld } from "./storage";
import type { WorldGame, WorldUnit } from "./types";
import { MAX_ROUTE_POINTS, units } from "../config";
import type { Kind, Point } from "../config";

export const MAX_WORLD_BODY_BYTES = 1024 * 1024;
/** Leave room for sequence/control fields and a bounded command envelope. */
export const MAX_WORLD_SNAPSHOT_BYTES = 960 * 1024;
const MAX_RUNS = Math.floor(MAX_WORLD_SNAPSHOT_BYTES / 10);
const ENCODING = "dot-front-world-delta-1";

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
export type PackedWorld = Omit<WorldGame, "territory" | "cities" | "units"> & {
  encoding: typeof ENCODING;
  units: PackedUnit[];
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
  for (const key of ["options", "groups", "nextGroupId", "treaties", "offers", "nextOfferId", "productionCursor", "humanCountries"] as const) {
    if (!Object.hasOwn(source, key)) delete target[key];
  }
  Object.assign(target, source);
}

/** Count exact JSON UTF-8 bytes without first allocating an unbounded string.
 * Only ordinary JSON trees are accepted. Shared plan axes are fine; cycles,
 * accessors, sparse arrays and non-JSON values are rejected before cloning. */
function withinBudget(value: unknown): boolean {
  let remaining = MAX_WORLD_SNAPSHOT_BYTES;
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

/** Stable, lossless retry snapshot. No paths, orders, timers or units are dropped. */
export function packWorld(game: WorldGame): PackedWorld {
  if (!validWorld(game)) throw new Error("Invalid online world");
  if (Object.hasOwn(game, "planAxes")) throw new Error("Invalid online world wire state");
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
    if (packed.version !== 1 || packed.encoding !== ENCODING || !packed.territory ||
      packed.territory.base !== WORLD_ATLAS_BASE || !Array.isArray(packed.territory.runs) ||
      packed.territory.runs.length > MAX_RUNS || Object.keys(packed.territory).some(key => key !== "base" && key !== "runs")) return null;
    if (!Array.isArray(packed.units) || packed.units.length > 600) return null;
    if (Object.hasOwn(packed, "planAxes")) {
      if (!Array.isArray(packed.planAxes) || !packed.planAxes.length || packed.planAxes.length > 600) return null;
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
    for (const unit of packed.units) {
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
    const { encoding, territory, cities: cityTuples, planAxes, ...state } = packed;
    void encoding;
    const owners = initialOwners.slice();
    for (const [start, count, owner] of territory.runs) owners.fill(owner, start, start + count);
    const restoredCities: WorldGame["cities"] = cityTuples.map(([index, owner, capturing, progress, production, recruit]) => {
      const city = cities[index];
      return { id: city.id, name: city.name, x: city.x, y: city.y, home: city.country,
        owner: countries[owner - 1].id, terrain: city.terrain, port: Boolean(city.port),
        capturing: capturing ? countries[capturing - 1].id : null, progress, production, ...(recruit === undefined ? {} : { recruit }) };
    });
    const restored = structuredClone(state);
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

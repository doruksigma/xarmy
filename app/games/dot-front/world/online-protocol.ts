import { cities, countries, countryIndexById, data, initialOwners } from "./geography";
import { validWorld } from "./storage";
import type { WorldGame } from "./types";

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
const cityFields = new Set(["id", "name", "home", "owner", "terrain", "port", "x", "y", "capturing", "progress", "production"]);

export type PackedWorld = Omit<WorldGame, "territory" | "cities"> & {
  encoding: typeof ENCODING;
  /** Static fields come from the fingerprinted atlas; tuple order is preserved. */
  cities: [atlasIndex: number, owner: number, capturing: number, progress: number, production: number][];
  territory: { base: string; runs: [start: number, count: number, owner: number][] };
};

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
  const { territory, cities: liveCities, ...liveState } = game;
  const packedCities: PackedWorld["cities"] = liveCities.map(city => {
    // A future dynamic city field needs an explicit protocol change, never a
    // silent drop just because local storage currently permits extra fields.
    if (Object.keys(city).some(key => !cityFields.has(key))) throw new Error("Invalid online world city state");
    return [cityIndexById.get(city.id)!, countryIndexById.get(city.owner)!,
      city.capturing === null ? 0 : countryIndexById.get(city.capturing)!, city.progress, city.production];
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
  const packed: PackedWorld = { ...liveState, cities: packedCities, encoding: ENCODING, territory: { base: WORLD_ATLAS_BASE, runs } };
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
    if (!Array.isArray(packed.cities) || packed.cities.length !== cities.length) return null;
    const seenCities = new Set<number>();
    for (const tuple of packed.cities) {
      if (!Array.isArray(tuple) || tuple.length !== 5) return null;
      const [index, owner, capturing, progress, production] = tuple;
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
    const { encoding, territory, cities: cityTuples, ...state } = packed;
    void encoding;
    const owners = initialOwners.slice();
    for (const [start, count, owner] of territory.runs) owners.fill(owner, start, start + count);
    const restoredCities: WorldGame["cities"] = cityTuples.map(([index, owner, capturing, progress, production]) => {
      const city = cities[index];
      return { id: city.id, name: city.name, x: city.x, y: city.y, home: city.country,
        owner: countries[owner - 1].id, terrain: city.terrain, port: Boolean(city.port),
        capturing: capturing ? countries[capturing - 1].id : null, progress, production };
    });
    const game = { ...structuredClone(state), cities: restoredCities, territory: owners };
    return validWorld(game) ? game : null;
  } catch { return null; }
}

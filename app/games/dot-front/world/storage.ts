import { CAPTURE, CITY_PRODUCTION, MAX_ROUTE_POINTS, SUPPORT_INTERVALS, units } from "../config";
import type { Point } from "../config";
import type { Order } from "../engine";
import { JUSTIFY_SECONDS, MONTH_SECONDS } from "./engine";
import { MAX_COUNTRY_UNITS, MAX_WORLD_UNITS } from "./limits";
import { cities, countries, initialOwners, WORLD_HEIGHT, WORLD_WIDTH, CELL, COLS, worldCell, registerWorldCoastline } from "./geography";
import type { WorldGame, WorldTransport, WorldUnit } from "./types";
import { validTacticalState } from "./tactical-state";
import { migrateWorldAircraftHealth, worldUnitStats } from "./combat";

const DATABASE = "xarmy:dot-front:world-1936";
const TIMEOUT = 10_000;
const MAX_PATH_POINTS = 4096;
const EPSILON = 1e-6;
const countryIds = new Set(countries.map(country => country.id));
const cityMetadata = new Map(cities.map(city => [city.id, city]));
const number = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
const integer = (value: unknown): value is number => number(value) && Number.isSafeInteger(value);
const object = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const country = (value: unknown): value is string => typeof value === "string" && countryIds.has(value);
const point = (value: Point | null | undefined): boolean => Boolean(value && number(value.x) && number(value.y) && value.x < WORLD_WIDTH && value.y < WORLD_HEIGHT);
const landPoint = (value: Point | null | undefined): boolean => point(value) && initialOwners[worldCell(value!)] > 0;
const seaPoint = (value: Point | null | undefined): boolean => point(value) && initialOwners[worldCell(value!)] === 0;
const dense = <T>(value: T[], predicate: (entry: T) => boolean) => {
  for (const entry of value) if (!predicate(entry)) return false;
  return true;
};
const pair = (a: string, b: string) => a < b ? `${a}:${b}` : `${b}:${a}`;

function shorePair(land: Point | null | undefined, sea: Point | null | undefined): boolean {
  if (!landPoint(land) || !seaPoint(sea)) return false;
  const a = worldCell(land!), b = worldCell(sea!);
  return (Math.abs(a - b) === COLS || Math.abs(a - b) === 1 && Math.floor(a / COLS) === Math.floor(b / COLS)) &&
    Math.hypot(land!.x - sea!.x, land!.y - sea!.y) <= CELL + EPSILON;
}
const transportFields = new Set(["phase", "cityId", "coast", "berth", "target", "landing", "landingBerth"]);
function validTransport(value: unknown, unit: WorldUnit): value is WorldTransport {
  if (!object(value) || unit.kind === "aircraft" || Object.keys(value).some(key => !transportFields.has(key)) ||
    typeof value.phase !== "string" || !["city", "coast", "sea", "land", "afloat"].includes(value.phase) ||
    typeof value.cityId !== "string" || !cityMetadata.has(value.cityId) || !point(value.target as Point) ||
    !shorePair(value.coast as Point, value.berth as Point) || Object.hasOwn(value, "landing") !== Object.hasOwn(value, "landingBerth")) return false;
  const transport = value as unknown as WorldTransport;
  if (Object.hasOwn(value, "landing") && !shorePair(transport.landing, transport.landingBerth)) return false;
  if (transport.phase === "city" || transport.phase === "coast") return landPoint(unit) && dense(unit.path, landPoint);
  if (unit.pocketed) return false;
  if (transport.phase === "afloat") return seaPoint(unit) && unit.path.length === 0 && unit.waypoint === 0 && unit.order.mode === "hold";
  if (transport.phase === "sea") return dense(unit.path, seaPoint) && (seaPoint(unit) ||
    unit.waypoint === 0 && landPoint(unit) && Math.hypot(unit.x - transport.coast.x, unit.y - transport.coast.y) <= CELL + EPSILON);
  return Boolean(transport.landing && transport.landingBerth && dense(unit.path, landPoint) &&
    Math.hypot(unit.x - transport.landing.x, unit.y - transport.landing.y) <= CELL + EPSILON);
}

function routePlan(value: unknown): boolean {
  return object(value) && Array.isArray(value.axis) && value.axis.length > 0 && value.axis.length <= MAX_ROUTE_POINTS &&
    dense(value.axis, point) && number(value.width) && value.width <= 36 &&
    typeof value.offset === "number" && Number.isFinite(value.offset) && Math.abs(value.offset) <= value.width / 2 &&
    number(value.depth) && value.depth <= MAX_COUNTRY_UNITS * 1.4;
}

function order(value: Order | null | undefined, nextId: number, flying: boolean): boolean {
  if (!value || Object.hasOwn(value, "plan") && (value.mode !== "route" || !routePlan((value as { plan?: unknown }).plan))) return false;
  if (value.mode === "hold") return true;
  if (value.mode === "move") return (flying ? point : landPoint)(value.point);
  if (value.mode === "attack") return integer(value.target) && value.target > 0 && value.target < nextId;
  return value.mode === "route" && Array.isArray(value.points) && value.points.length > 0 && value.points.length <= MAX_ROUTE_POINTS &&
    dense(value.points, point) && integer(value.next) && value.next <= value.points.length;
}

/** Validate the independent campaign format without rebuilding its history.
 * Land may change country; the atlas's coastline and city identities may not. */
export function validWorld(value: unknown): value is WorldGame {
  try {
    const game = value as WorldGame;
    if (!object(game) || game.version !== 1 || typeof game.id !== "string" || !game.id.length || game.id.length > 256 ||
      !country(game.player) || !number(game.elapsed) || !integer(game.nextId) || game.nextId < 1 ||
      !integer(game.seed) || game.seed > 0xffffffff || !integer(game.revision) || !number(game.nextAi) ||
      !integer(game.month) || game.month !== Math.floor((game.elapsed + EPSILON) / MONTH_SECONDS) ||
      !Number.isFinite(Date.UTC(1936, game.month + 1, 0)) ||
      (game.result !== null && game.result !== "won" && game.result !== "lost" && game.result !== "draw")) return false;
    if ("productionCursor" in game && (!integer(game.productionCursor) || game.productionCursor >= countries.length)) return false;
    if ("aircraftBalance" in game && game.aircraftBalance !== 1) return false;
    if ("humanCountries" in game && (!Object.hasOwn(game, "humanCountries") || !Array.isArray(game.humanCountries) ||
      game.humanCountries.length < 1 || game.humanCountries.length > 2 || !dense(game.humanCountries, country) ||
      new Set(game.humanCountries).size !== game.humanCountries.length || !game.humanCountries.includes(game.player))) return false;
    if (game.result === "draw" && game.humanCountries?.length !== 2) return false;
    if (!(game.territory instanceof Uint16Array) || game.territory.length !== initialOwners.length ||
      !(game.territory.buffer instanceof ArrayBuffer) || game.territory.byteOffset !== 0 ||
      game.territory.buffer.byteLength !== initialOwners.byteLength) return false;
    for (let i = 0; i < initialOwners.length; i++) {
      const owner = game.territory[i];
      if (initialOwners[i] === 0 ? owner !== 0 : owner < 1 || owner > countries.length) return false;
    }
    if (!object(game.countries) || Object.keys(game.countries).length !== countries.length) return false;
    for (const id of countryIds) {
      if (!Object.hasOwn(game.countries, id)) return false;
      const state = game.countries[id];
      if (!object(state) || state.id !== id || !number(state.money) || state.money > Number.MAX_SAFE_INTEGER ||
        !number(state.shortage) || state.shortage > game.elapsed + EPSILON || !integer(state.losses) ||
        ("capitulated" in state && typeof state.capitulated !== "boolean") ||
        ("productionCursor" in state && (!integer(state.productionCursor) || state.productionCursor >= cities.length + 2)) ||
        ("recruitmentMilestones" in state && (!integer(state.recruitmentMilestones) || state.recruitmentMilestones > 3)) ||
        !number(state.artillery) || state.artillery > SUPPORT_INTERVALS.artillery ||
        !number(state.aircraft) || state.aircraft > SUPPORT_INTERVALS.aircraft) return false;
    }
    if (!Array.isArray(game.wars) || game.wars.length > countries.length * (countries.length - 1) / 2) return false;
    const wars = new Set<string>();
    for (const war of game.wars) {
      if (!object(war) || !country(war.a) || !country(war.b) || war.a === war.b || !number(war.at) || war.at > game.elapsed + EPSILON) return false;
      const key = pair(war.a, war.b); if (wars.has(key)) return false; wars.add(key);
    }
    if (!Array.isArray(game.justifications) || game.justifications.length > countries.length * (countries.length - 1)) return false;
    const justifications = new Set<string>();
    for (const item of game.justifications) {
      if (!object(item) || !country(item.from) || !country(item.to) || item.from === item.to ||
        !number(item.started) || item.started > game.elapsed + EPSILON || !number(item.readyAt) ||
        Math.abs(item.readyAt - item.started - JUSTIFY_SECONDS) > EPSILON) return false;
      const key = `${item.from}:${item.to}`; if (justifications.has(key)) return false; justifications.add(key);
    }
    if (!Array.isArray(game.cities) || game.cities.length !== cities.length) return false;
    const seenCities = new Set<string>();
    for (const city of game.cities) {
      if (!object(city) || !country(city.owner) || !number(city.progress) || city.progress > CAPTURE ||
        !number(city.production) || city.production > CITY_PRODUCTION || seenCities.has(city.id)) return false;
      const original = cityMetadata.get(city.id);
      if (!original || city.name !== original.name || city.home !== original.country || city.x !== original.x || city.y !== original.y ||
        city.terrain !== original.terrain || city.port !== Boolean(original.port)) return false;
      if (city.capturing === null ? city.progress !== 0 : !country(city.capturing) || city.capturing === city.owner ||
        game.countries[city.capturing].capitulated || !game.countries[city.owner].capitulated && !wars.has(pair(city.owner, city.capturing))) return false;
      seenCities.add(city.id);
    }
    if (!Array.isArray(game.units) || game.units.length > MAX_WORLD_UNITS) return false;
    const unitIds = new Set<number>(), countryUnits = new Map<string, number>();
    for (const unit of game.units) {
      if (!object(unit) || !integer(unit.id) || unit.id < 1 || unit.id >= game.nextId || unitIds.has(unit.id) ||
        !country(unit.country) || game.countries[unit.country].capitulated || !Object.hasOwn(units, unit.kind) || !number(unit.hp) || unit.hp <= 0 ||
        unit.hp > (game.aircraftBalance === 1 ? worldUnitStats(unit.kind).hp : units[unit.kind].hp) ||
        !number(unit.cooldown) || !number(unit.replan) || !number(unit.nextOrder) || typeof unit.pocketed !== "boolean" ||
        !["manual", "attack", "defend"].includes(unit.stance)) return false;
      const flying = unit.kind === "aircraft", transported = Object.hasOwn(unit, "transport"), position = flying || transported ? point : landPoint;
      if (!position(unit) || flying && unit.pocketed || !Array.isArray(unit.path) || unit.path.length > MAX_PATH_POINTS ||
        !dense(unit.path, position) || !integer(unit.waypoint) || unit.waypoint > unit.path.length || !order(unit.order, game.nextId, flying || transported) ||
        transported && !validTransport(unit.transport, unit)) return false;
      const count = (countryUnits.get(unit.country) ?? 0) + 1;
      if (count > MAX_COUNTRY_UNITS) return false;
      countryUnits.set(unit.country, count);
      unitIds.add(unit.id);
    }
    if (!integer(game.nextEvent) || game.nextEvent < 1 || !Array.isArray(game.events) || game.events.length > 80) return false;
    const eventIds = new Set<number>();
    for (const entry of game.events) {
      if (!object(entry) || !integer(entry.id) || entry.id < 1 || entry.id >= game.nextEvent || eventIds.has(entry.id) ||
        !number(entry.at) || entry.at > game.elapsed + EPSILON || typeof entry.text !== "string" || !entry.text.length || entry.text.length > 1024 ||
        !["war", "capture", "info"].includes(entry.kind)) return false;
      if ("countries" in entry && (!Object.hasOwn(entry, "countries") || !Array.isArray(entry.countries) ||
        entry.countries.length < 1 || entry.countries.length > countries.length || !dense(entry.countries, country) ||
        new Set(entry.countries).size !== entry.countries.length)) return false;
      eventIds.add(entry.id);
    }
    // Validation above proves the immutable land/sea mask. Ownership may still
    // change; the pathfinder can safely reject travel between separate islands.
    registerWorldCoastline(game.territory);
    return validTacticalState(game);
  } catch { return false; }
}

function access<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false, database: IDBDatabase | undefined, transaction: IDBTransaction | undefined;
    // One deadline covers both opening and the transaction, rather than two
    // independent ten-second waits. Every failure releases/aborts its handles.
    const timeout = setTimeout(() => fail(new Error("Dünya seferi depolaması zaman aşımına uğradı.")), TIMEOUT);
    function fail(reason: unknown) {
      if (settled) return;
      settled = true; clearTimeout(timeout);
      try { transaction?.abort(); } catch { /* Already finished or aborted. */ }
      try { database?.close(); } catch { /* A browser can already have closed it. */ }
      reject(reason instanceof Error ? reason : new Error("Dünya seferi depolamasına erişilemedi."));
    }
    try {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => {
        if (settled) {
          try { request.transaction?.abort(); } catch { /* Late upgrade. */ }
          try { request.result.close(); } catch { /* Already aborted. */ }
          return;
        }
        database = request.result;
        transaction = request.transaction ?? undefined;
        try { if (!database.objectStoreNames.contains("data")) database.createObjectStore("data"); }
        catch (error) { fail(error); }
      };
      request.onerror = () => fail(request.error);
      request.onblocked = () => fail(new Error("Dünya seferi kaydı başka bir sekme tarafından engelleniyor."));
      request.onsuccess = () => {
        database = request.result;
        if (settled) { database.close(); return; }
        database.onversionchange = () => fail(new Error("Dünya seferi deposu değişti; sayfayı yenileyin."));
        try {
          transaction = database.transaction("data", mode);
          transaction.onabort = () => fail(transaction?.error);
          transaction.onerror = () => fail(transaction?.error);
          const operation = action(transaction.objectStore("data"));
          operation.onerror = () => fail(operation.error);
          transaction.oncomplete = () => {
            if (settled) return;
            settled = true; clearTimeout(timeout); database!.close(); resolve(operation.result);
          };
        } catch (error) { fail(error); }
      };
    } catch (error) { fail(error); }
  });
}

// Calls are ordered, but a failed or timed-out write never poisons later saves.
// Snapshotting happens before queuing, so a still-running battle cannot mutate
// the state waiting to be committed. Loads also wait for already-requested saves.
let pending: Promise<void> = Promise.resolve();
function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const next = pending.then(operation);
  pending = next.then(() => undefined, () => undefined);
  return next;
}

export function saveWorld(game: WorldGame): Promise<void> {
  try {
    if (!validWorld(game)) throw new Error("Dünya seferi kaydedilemedi: oyun durumu geçersiz.");
    const snapshot = structuredClone(game);
    return serialized(async () => { await access("readwrite", store => store.put(snapshot, "current")); });
  } catch (error) { return Promise.reject(error); }
}

export function loadWorld(): Promise<WorldGame | null> {
  return serialized(async () => {
    const saved: unknown = await access("readonly", store => store.get("current"));
    if (saved === undefined) return null;
    if (!validWorld(saved)) throw new Error("Dünya seferi kaydı bozuk veya bu sürümle uyumsuz.");
    migrateWorldAircraftHealth(saved);
    return saved;
  });
}

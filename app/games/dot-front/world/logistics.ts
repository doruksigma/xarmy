import type { Point } from "../config";
import { CELL, COLS, ROWS, cellPoint, cities as atlasCities, countries, countryIndexById, initialOwners, worldCell } from "./geography";
import { worldInitialSupplyAnchors } from "./supply-anchors";
import { isWorldEmbarked } from "./transport-state";
import type { WorldCity, WorldGame, WorldTreaty, WorldUnit, WorldWar } from "./types";

const SIZE = COLS * ROWS;
const queue = new Uint32Array(SIZE);
type Source = { cell: number; owner: number; cities: string[] };
let sources: Source[] | undefined;
type TreatyStamp = { item: WorldTreaty; a: string; b: string; kind: WorldTreaty["kind"]; at: number; until?: number; active: boolean };
type Diplomacy = { treaties: WorldGame["treaties"]; wars: WorldWar[]; treatyStates: TreatyStamp[]; warStates: { a: string; b: string }[] };
type CityLookup = { cities: WorldCity[]; size: number; byId: Map<string, WorldCity> };
type ReachDependencies = {
  diplomacy: Diplomacy; lookup: CityLookup;
  cities: { city: WorldCity; owner: string }[];
  countries: { id: string; fallen: boolean }[];
};
type Reach = { key: string; reached: Uint8Array; friendly: ReadonlySet<number>; base?: WorldCity; dependencies: ReachDependencies };
export type WorldGroundConnections = { componentAt(point: Point): number };
type Graph = {
  territory: Uint16Array; revision: number; labels: Uint32Array; owners: number[]; adjacent?: number[][];
  sources: Map<number, Source[]>; reach: Map<string, Reach>; maps: Map<string, { key: string; map: Uint8Array }>;
  connections: Map<string, WorldGroundConnections>;
};
const graphs = new WeakMap<WorldGame, Graph>();
const cityLookups = new WeakMap<WorldGame, CityLookup>();
const diplomacies = new WeakMap<WorldGame, Diplomacy>();

function treatyActive(treaty: WorldTreaty, elapsed: number) {
  return treaty.at <= elapsed && (treaty.until === undefined || treaty.until > elapsed);
}

/** Most unit and renderer queries share exactly the same diplomacy. Validate
 * small live records without allocating sets/strings; even same-step in-place
 * edits and treaty expiry invalidate this token immediately. */
function diplomacyFor(game: WorldGame): Diplomacy {
  const previous = diplomacies.get(game), treaties = game.treaties;
  let unchanged = Boolean(previous && previous.treaties === treaties && previous.wars === game.wars &&
    previous.treatyStates.length === (treaties?.length ?? 0) && previous.warStates.length === game.wars.length);
  if (unchanged && previous) {
    for (let i = 0; i < previous.treatyStates.length; i++) {
      const before = previous.treatyStates[i], now = treaties![i];
      if (now !== before.item || now.a !== before.a || now.b !== before.b || now.kind !== before.kind ||
        now.at !== before.at || now.until !== before.until || treatyActive(now, game.elapsed) !== before.active) { unchanged = false; break; }
    }
    if (unchanged) for (let i = 0; i < previous.warStates.length; i++) {
      if (game.wars[i].a !== previous.warStates[i].a || game.wars[i].b !== previous.warStates[i].b) { unchanged = false; break; }
    }
    if (unchanged) return previous;
  }
  const current: Diplomacy = { treaties, wars: game.wars,
    treatyStates: (treaties ?? []).map(item => ({ item, a: item.a, b: item.b, kind: item.kind, at: item.at, until: item.until, active: treatyActive(item, game.elapsed) })),
    warStates: game.wars.map(war => ({ a: war.a, b: war.b })) };
  diplomacies.set(game, current); return current;
}

function dependenciesCurrent(game: WorldGame, previous: ReachDependencies, diplomacy: Diplomacy, lookup: CityLookup): boolean {
  if (previous.diplomacy !== diplomacy || previous.lookup !== lookup) return false;
  for (const state of previous.cities) if (state.city.owner !== state.owner) return false;
  for (const state of previous.countries) if (Boolean(game.countries[state.id]?.capitulated) !== state.fallen) return false;
  return true;
}

function reachDependencies(game: WorldGame, country: string, sources: readonly Source[], diplomacy: Diplomacy, lookup: CityLookup): ReachDependencies {
  const seen = new Set<string>(), cities: ReachDependencies["cities"] = [], related = new Set([country]);
  for (const source of sources) for (const id of source.cities) if (!seen.has(id)) {
    seen.add(id); const city = lookup.byId.get(id); if (city) cities.push({ city, owner: city.owner });
  }
  for (const treaty of game.treaties ?? []) {
    const partner = treaty.kind === "alliance" ? treaty.a === country ? treaty.b : treaty.b === country ? treaty.a : null
      : treaty.kind === "access" && treaty.b === country ? treaty.a : null;
    if (partner) related.add(partner);
  }
  return { diplomacy, lookup, cities, countries: [...related].map(id => ({ id, fallen: Boolean(game.countries[id]?.capitulated) })) };
}

function localCell(point: Point, owners: ArrayLike<number>, owner: number, radius: number): number {
  const direct = worldCell(point);
  if (direct >= 0 && owners[direct] === owner) return direct;
  let best = -1, squared = radius * radius + 1e-9;
  const minX = Math.max(0, Math.floor((point.x - radius) / CELL)), maxX = Math.min(COLS - 1, Math.floor((point.x + radius) / CELL));
  const minY = Math.max(0, Math.floor((point.y - radius) / CELL)), maxY = Math.min(ROWS - 1, Math.floor((point.y + radius) / CELL));
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const cell = y * COLS + x;
    if (owners[cell] !== owner) continue;
    const at = cellPoint(cell), distance = (at.x - point.x) ** 2 + (at.y - point.y) ** 2;
    if (distance < squared || distance === squared && (best < 0 || cell < best)) { best = cell; squared = distance; }
  }
  return best;
}

function initialSources(): Source[] {
  if (sources) return sources;
  const anchors = worldInitialSupplyAnchors(), sourceCities = new Map<number, { priority: number; ids: string[] }>();
  const capitals = new Set(countries.map(country => country.capital));
  for (const city of atlasCities) {
    const owner = countryIndexById.get(city.controller)!, cell = localCell(city, initialOwners, owner, .75);
    if (cell < 0 || anchors[cell] !== owner) continue;
    const priority = capitals.has(city.id) && city.country === city.controller ? 3 : city.port ? 2 : 1;
    const previous = sourceCities.get(cell);
    if (!previous || priority > previous.priority) sourceCities.set(cell, { priority, ids: [city.id] });
    else if (priority === previous.priority) previous.ids.push(city.id);
  }
  sources = [];
  for (let cell = 0; cell < SIZE; cell++) if (anchors[cell]) {
    sources.push({ cell, owner: anchors[cell], cities: sourceCities.get(cell)?.ids ?? [] });
  }
  return sources;
}

function cityLookup(game: WorldGame) {
  const previous = cityLookups.get(game);
  if (previous?.cities === game.cities && previous.size === game.cities.length) return previous;
  const current = { cities: game.cities, size: game.cities.length, byId: new Map(game.cities.map(city => [city.id, city])) };
  cityLookups.set(game, current); return current;
}

function graphFor(game: WorldGame): Graph {
  const previous = graphs.get(game);
  if (previous?.territory === game.territory && previous.revision === game.revision) return previous;
  const labels = previous?.labels ?? new Uint32Array(SIZE), owners = [0], territory = game.territory;
  labels.fill(0);
  // The four explicit neighbors avoid an inner direction loop/branch chain.
  // Labels are assigned on enqueue, so every land cell enters the shared
  // bounded queue exactly once. No diagonal or row-edge crossing is possible.
  for (let start = 0; start < SIZE; start++) {
    const owner = territory[start];
    if (!owner || labels[start]) continue;
    const component = owners.length; owners.push(owner);
    let read = 0, length = 1; queue[0] = start; labels[start] = component;
    while (read < length) {
      const cell = queue[read++], x = cell % COLS;
      let next = cell - 1;
      if (x > 0 && !labels[next] && territory[next] === owner) { labels[next] = component; queue[length++] = next; }
      next = cell + 1;
      if (x + 1 < COLS && !labels[next] && territory[next] === owner) { labels[next] = component; queue[length++] = next; }
      next = cell - COLS;
      if (next >= 0 && !labels[next] && territory[next] === owner) { labels[next] = component; queue[length++] = next; }
      next = cell + COLS;
      if (next < SIZE && !labels[next] && territory[next] === owner) { labels[next] = component; queue[length++] = next; }
    }
  }
  const validSources = new Map<number, Source[]>();
  for (const source of initialSources()) if (game.territory[source.cell] === source.owner) {
    let list = validSources.get(source.owner); if (!list) validSources.set(source.owner, list = []);
    list.push(source);
  }
  const graph: Graph = { territory: game.territory, revision: game.revision, labels, owners,
    sources: validSources, reach: new Map(), maps: new Map(), connections: new Map() };
  graphs.set(game, graph); return graph;
}

/** National supply needs only component seeds. Build cross-country edges only
 * when a live alliance/access treaty actually asks for friendly passage. */
function adjacentFor(graph: Graph): number[][] {
  if (graph.adjacent) return graph.adjacent;
  const labels = graph.labels, edges = graph.owners.map(() => new Set<number>());
  for (let cell = 0; cell < SIZE; cell++) {
    const a = labels[cell]; if (!a) continue;
    const right = cell % COLS + 1 < COLS ? labels[cell + 1] : 0, below = cell + COLS < SIZE ? labels[cell + COLS] : 0;
    if (right && right !== a) { edges[a].add(right); edges[right].add(a); }
    if (below && below !== a) { edges[a].add(below); edges[below].add(a); }
  }
  return graph.adjacent = edges.map(edge => [...edge]);
}

function friendlyOwners(game: WorldGame, country: string): Set<number> {
  const own = countryIndexById.get(country), friendly = new Set<number>();
  if (!own || game.countries[country]?.capitulated) return friendly;
  friendly.add(own);
  for (const treaty of game.treaties ?? []) {
    if (treaty.at > game.elapsed || treaty.until !== undefined && treaty.until <= game.elapsed) continue;
    const partner = treaty.kind === "alliance" ? treaty.a === country ? treaty.b : treaty.b === country ? treaty.a : null
      : treaty.kind === "access" && treaty.b === country ? treaty.a : null;
    if (!partner || game.countries[partner]?.capitulated || game.wars.some(war =>
      war.a === country && war.b === partner || war.b === country && war.a === partner)) continue;
    const owner = countryIndexById.get(partner); if (owner) friendly.add(owner);
  }
  return friendly;
}

function reachFor(game: WorldGame, country: string, graph: Graph): Reach {
  const lookup = cityLookup(game), diplomacy = diplomacyFor(game), previous = graph.reach.get(country);
  if (previous && dependenciesCurrent(game, previous.dependencies, diplomacy, lookup)) return previous;
  const own = countryIndexById.get(country), friendly = friendlyOwners(game, country), sources = own ? graph.sources.get(own) ?? [] : [];
  const dependencies = reachDependencies(game, country, sources, diplomacy, lookup);
  const seeds: number[] = [];
  if (own && friendly.has(own)) for (const source of sources) {
    if (!source.cities.length || source.cities.some(id => lookup.byId.get(id)?.owner === country)) seeds.push(graph.labels[source.cell]);
  }
  const key = `${[...friendly].sort((a, b) => a - b).join(",")}|${seeds.join(",")}`;
  if (previous?.key === key) { previous.dependencies = dependencies; return previous; }
  const reached = new Uint8Array(graph.owners.length);
  let read = 0, length = 0;
  for (const component of seeds) if (component && !reached[component]) { reached[component] = 1; queue[length++] = component; }
  const adjacent = friendly.size > 1 && length ? adjacentFor(graph) : undefined;
  while (adjacent && read < length) {
    const component = queue[read++];
    for (const neighbor of adjacent[component]) if (!reached[neighbor] && friendly.has(graph.owners[neighbor])) {
      reached[neighbor] = 1; queue[length++] = neighbor;
    }
  }
  const current: Reach = { key, reached, friendly, dependencies };
  graph.reach.set(country, current); return current;
}

/** The cell must connect to an original national/colonial source through own
 * or explicitly friendly ground. Sea and mere ceasefires never bridge supply. */
export function worldPositionSupplied(game: WorldGame, country: string, point: Point): boolean {
  const own = countryIndexById.get(country);
  if (!own || game.countries[country]?.capitulated) return false;
  const graph = graphFor(game), reach = reachFor(game, country, graph);
  let cell = worldCell(point);
  if (cell < 0) return false;
  if (!game.territory[cell]) cell = localCell(point, game.territory, own, 1);
  return cell >= 0 && Boolean(reach.reached[graph.labels[cell]]);
}

export function worldSupplied(game: WorldGame, unit: WorldUnit): boolean {
  if (unit.hp <= 0 || game.countries[unit.country]?.capitulated) return false;
  if (isWorldEmbarked(unit)) {
    const launch = cityLookup(game).byId.get(unit.transport!.cityId);
    return Boolean(launch && launch.owner === unit.country && worldPositionSupplied(game, unit.country, launch));
  }
  if (unit.kind !== "aircraft") return worldPositionSupplied(game, unit.country, unit);
  // Aircraft keep their base's supply while crossing sea or bombing enemy land.
  // City ownership is read live, so a lost last base takes effect immediately.
  const own = countryIndexById.get(unit.country); if (!own) return false;
  const graph = graphFor(game), reach = reachFor(game, unit.country, graph), lookup = cityLookup(game);
  if (reach.base?.owner === unit.country && lookup.byId.get(reach.base.id) === reach.base) return true;
  reach.base = undefined;
  for (const city of game.cities) {
    if (city.owner !== unit.country) continue;
    const cell = localCell(city, game.territory, own, 1);
    if (cell >= 0 && reach.reached[graph.labels[cell]]) { reach.base = city; return true; }
  }
  return false;
}

/** A synchronous phase shares one political/supply snapshot. The caller must
 * create a new reader after territory, cities or diplomacy change. Positions
 * are read from each argument, including candidate retreat positions; nothing
 * is keyed only by a soldier ID. Standalone public queries remain live. */
export function createWorldSupplyReader(game: WorldGame): (unit: WorldUnit) => boolean {
  let graph: Graph | undefined, lookup: CityLookup | undefined;
  const reaches = new Map<string, Reach>(), air = new Map<string, boolean>();
  return unit => {
    const own = countryIndexById.get(unit.country);
    if (unit.hp <= 0 || !own || game.countries[unit.country]?.capitulated) return false;
    graph ??= graphFor(game);
    let reach = reaches.get(unit.country);
    if (!reach) { reach = reachFor(game, unit.country, graph); reaches.set(unit.country, reach); }
    if (isWorldEmbarked(unit)) {
      lookup ??= cityLookup(game);
      const launch = lookup.byId.get(unit.transport!.cityId);
      if (!launch || launch.owner !== unit.country) return false;
      const cell = localCell(launch, game.territory, own, 1);
      return cell >= 0 && Boolean(reach.reached[graph.labels[cell]]);
    }
    if (unit.kind !== "aircraft") {
      let cell = worldCell(unit);
      if (cell < 0) return false;
      if (!game.territory[cell]) cell = localCell(unit, game.territory, own, 1);
      return cell >= 0 && Boolean(reach.reached[graph.labels[cell]]);
    }
    const known = air.get(unit.country); if (known !== undefined) return known;
    lookup ??= cityLookup(game);
    if (reach.base?.owner === unit.country && lookup.byId.get(reach.base.id) === reach.base) { air.set(unit.country, true); return true; }
    reach.base = undefined;
    for (const city of game.cities) {
      if (city.owner !== unit.country) continue;
      const cell = localCell(city, game.territory, own, 1);
      if (cell >= 0 && reach.reached[graph.labels[cell]]) { reach.base = city; air.set(unit.country, true); return true; }
    }
    air.set(unit.country, false); return false;
  };
}

/** Connected ground clusters through precisely the requested owners. This
 * reuses the political component graph, never floods another full atlas.
 * A cluster is not a supply promise: separately rooted colonies stay distinct,
 * and an isolated but internally connected pocket still has a local cluster. */
export function worldGroundConnections(game: WorldGame, allowedOwners: ReadonlySet<number>): WorldGroundConnections {
  const graph = graphFor(game), allowed = [...allowedOwners].filter(owner => Number.isSafeInteger(owner) && owner > 0 && owner <= countries.length).sort((a, b) => a - b);
  const key = allowed.join(","), previous = graph.connections.get(key);
  if (previous) { graph.connections.delete(key); graph.connections.set(key, previous); return previous; }
  const permitted = new Uint8Array(countries.length + 1), cluster = new Uint32Array(graph.owners.length);
  for (const owner of allowed) permitted[owner] = 1;
  const adjacent = allowed.length > 1 ? adjacentFor(graph) : undefined;
  let nextCluster = 0;
  for (let start = 1; start < graph.owners.length; start++) {
    if (!permitted[graph.owners[start]] || cluster[start]) continue;
    const id = ++nextCluster;
    let read = 0, length = 1; queue[0] = start; cluster[start] = id;
    while (adjacent && read < length) {
      const component = queue[read++];
      for (const next of adjacent[component]) if (!cluster[next] && permitted[graph.owners[next]]) {
        cluster[next] = id; queue[length++] = next;
      }
    }
  }
  const snapshot = new Set(allowed);
  const current: WorldGroundConnections = { componentAt(point) {
    // A consumer holding a previous turn's helper must not combine old cluster
    // IDs with the shared label buffer after a repaint or online snapshot.
    if (graph.territory !== game.territory || graph.revision !== game.revision)
      return worldGroundConnections(game, snapshot).componentAt(point);
    const cell = worldCell(point);
    return cell < 0 ? 0 : cluster[graph.labels[cell]] ?? 0;
  } };
  graph.connections.set(key, current);
  if (graph.connections.size > 32) graph.connections.delete(graph.connections.keys().next().value!);
  return current;
}

export function worldFriendlyConnected(game: WorldGame, country: string, from: Point, to: Point): boolean {
  if (!countryIndexById.has(country) || game.countries[country]?.capitulated) return false;
  const graph = graphFor(game), reachable = reachFor(game, country, graph);
  const connections = worldGroundConnections(game, reachable.friendly), component = connections.componentAt(from);
  return component > 0 && component === connections.componentAt(to);
}

/** Only map layers allocate a full raster. Unit queries use the shared component
 * graph and small country reachability arrays, not 92 copies of the world grid. */
export function worldSupplyMap(game: WorldGame, country: string): Uint8Array {
  const graph = graphFor(game), reach = reachFor(game, country, graph), previous = graph.maps.get(country);
  if (previous?.key === reach.key) {
    graph.maps.delete(country); graph.maps.set(country, previous); return previous.map;
  }
  const map = new Uint8Array(SIZE);
  for (let cell = 0; cell < SIZE; cell++) map[cell] = reach.reached[graph.labels[cell]] ?? 0;
  graph.maps.set(country, { key: reach.key, map });
  if (graph.maps.size > 4) graph.maps.delete(graph.maps.keys().next().value!);
  return map;
}

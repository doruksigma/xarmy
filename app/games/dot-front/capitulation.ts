import { CAPITULATION_LOSS_PERCENT } from "./config";
import type { MapId } from "./terrain";
import { createTerritory } from "./territory";
import type { Territory, TerritorySource } from "./territory";

export type HomelandLoss = Readonly<{ original: number; lost: number; capitulated: boolean }>;
type Homeland = { owners: Uint8Array; totals: readonly [number, number] };
const homelands = new Map<MapId, Homeland>();
const losses = new WeakMap<Territory, {
  map: MapId; revision: number; owners: number[]; value: readonly [HomelandLoss, HomelandLoss];
}>();

/** Count original, walkable homeland only. Conquests cannot replace lost home
 * territory, and mountains/water never contribute to the surrender threshold.
 * Derived from the map, so existing saves and online snapshots need no new data. */
export function homelandLoss(source: TerritorySource): readonly [HomelandLoss, HomelandLoss] {
  const { map, territory } = source, cached = losses.get(territory);
  if (cached?.map === map && cached.revision === territory.revision && cached.owners === territory.owners) return cached.value;
  let homeland = homelands.get(map);
  if (!homeland) {
    const owners = Uint8Array.from(createTerritory(map).owners), totals: [number, number] = [0, 0];
    for (const owner of owners) if (owner) totals[owner - 1]++;
    homeland = { owners, totals };
    homelands.set(map, homeland);
  }
  const lost = [0, 0];
  for (let cell = 0; cell < homeland.owners.length; cell++) {
    const original = homeland.owners[cell];
    if (original && territory.owners[cell] !== original) lost[original - 1]++;
  }
  const value = homeland.totals.map((original, index) => Object.freeze({
    original, lost: lost[index], capitulated: original > 0 && lost[index] * 100 >= original * CAPITULATION_LOSS_PERCENT,
  })) as [HomelandLoss, HomelandLoss];
  Object.freeze(value);
  losses.set(territory, { map, revision: territory.revision, owners: territory.owners, value });
  return value;
}

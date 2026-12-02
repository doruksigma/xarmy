import { TERRITORY_COLS } from "./territory";
import type { TerritorySource } from "./territory";

/** Isolate supply tests without also triggering homeland capitulation. Swapping
 * just the two rear-edge columns removes both teams' supply roots while leaving
 * almost all original land intact and no grounded opponent to claim pockets. */
export function disconnectRearSupply(source: TerritorySource): void {
  source.territory.owners = source.territory.owners.map((owner, cell) => {
    if (!owner) return 0;
    const x = cell % TERRITORY_COLS;
    return x === 0 ? 2 : x === TERRITORY_COLS - 1 ? 1 : owner;
  });
  source.territory.revision++;
}

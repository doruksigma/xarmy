import type { WorldCommand } from "./commands";
import type { PackedWorld } from "./online-protocol";
import type { WorldGame } from "./types";

/** The render/relay object is a mirror when a worker owns the simulation.
 * Commands and checkpoints must cross the same ordered authority boundary. */
export interface WorldSimulationAuthority {
  command(actor: string, command: WorldCommand): Promise<boolean>;
  /** Resolves only after all previously submitted work is reflected in game. */
  flush(): Promise<void>;
  /** Called after a canonical relay rollback has replaced the mirror. */
  replace(): void;
  /** Optional worker-side validation/compression of an ordered checkpoint. */
  pack?(): Promise<PackedWorld>;
  /** Persist an ordered checkpoint without cloning the campaign on the UI thread. */
  save?(): Promise<void>;
}

const authorities = new WeakMap<WorldGame, WorldSimulationAuthority>();

export function getWorldSimulationAuthority(game: WorldGame): WorldSimulationAuthority | undefined {
  return authorities.get(game);
}

export function registerWorldSimulationAuthority(game: WorldGame, authority: WorldSimulationAuthority): () => void {
  authorities.set(game, authority);
  return () => {
    // An old React lifecycle's cleanup must not detach its replacement.
    if (authorities.get(game) === authority) authorities.delete(game);
  };
}

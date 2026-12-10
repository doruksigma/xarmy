import { unpackWorld } from "./online-protocol";
import { createWorldSnapshotEncoder } from "./simulation-snapshot";
import type { WorldSimulationSnapshot } from "./simulation-snapshot";

export type WorldDecodeRequest = { id: number; snapshot: unknown; host: string; guest: string; full?: boolean };
export type WorldDecodeResponse = { id: number; packet: WorldSimulationSnapshot | null };

/** Network data is fully validated here before any trusted presentation packet
 * is emitted. No simulation runs in this worker; it only decodes host state. */
export function createWorldDecodeRuntime() {
  const encoder = createWorldSnapshotEncoder();
  return {
    handle(request: WorldDecodeRequest): { message: WorldDecodeResponse; transfer: Transferable[] } {
      const game = unpackWorld(request.snapshot);
      if (!game || game.player !== request.host || game.humanCountries?.length !== 2 ||
        game.humanCountries[0] !== request.host || game.humanCountries[1] !== request.guest) {
        return { message: { id: request.id, packet: null }, transfer: [] };
      }
      const encoded = encoder.encode(game, request.full);
      return { message: { id: request.id, packet: encoded.packet }, transfer: encoded.transfer };
    },
  };
}

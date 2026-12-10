import { unpackWorld } from "./online-protocol";
import { applyWorldSimulationSnapshot } from "./simulation-snapshot";
import type { WorldDecodeResponse } from "./online-decode-runtime";
import type { WorldGame } from "./types";

type Port = Pick<Worker, "postMessage" | "terminate" | "addEventListener" | "removeEventListener">;
export type WorldDecodedCommit = () => WorldGame;
export type WorldOnlineDecoder = {
  decode(snapshot: unknown, host: string, guest: string): Promise<WorldDecodedCommit | null>;
  dispose(): void;
};

/** A room has at most one decode in flight. Committing is separate from decode:
 * pause/control callbacks run first, and disposed/replaced sessions cannot
 * mutate a currently displayed campaign through a late worker response. */
export function createWorldOnlineDecoder(factory?: () => Port, options: { fullSnapshots?: boolean } = {}): WorldOnlineDecoder {
  let port: Port | undefined, disabled = !factory, disposed = false, sequence = 0;
  let mirror: WorldGame | undefined, uncommitted = false;
  let pending: { id: number; resolve(value: WorldDecodedCommit | null): void; reject(error: Error): void } | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const clear = () => { if (timeout !== undefined) clearTimeout(timeout); timeout = undefined; };
  const cancelled = () => new Error("Dünya oda kaydı çözümlemesi iptal edildi.");
  function stop() {
    if (!port) return;
    port.removeEventListener("message", received as EventListener);
    port.removeEventListener("error", failed); port.removeEventListener("messageerror", failed);
    port.terminate(); port = undefined;
  }
  function failed() {
    disabled = true; clear(); stop(); mirror = undefined;
    const job = pending; pending = undefined;
    job?.reject(new Error("Dünya oda kaydı çözümlenemedi; bağlantı yeniden deneniyor."));
  }
  function received(event: MessageEvent<WorldDecodeResponse>) {
    const response = event.data;
    if (disposed || !pending || response.id !== pending.id) return;
    clear(); const job = pending; pending = undefined;
    if (!response.packet) { job.resolve(null); return; }
    const packet = response.packet;
    let committed = false; uncommitted = true;
    job.resolve(() => {
      if (disposed || disabled || committed || response.id !== sequence) throw cancelled();
      committed = true;
      if (!mirror || mirror.id !== packet.gameId) {
        mirror = { id: packet.gameId, units: [], cities: [], countries: {}, territory: new Uint16Array() } as unknown as WorldGame;
      }
      applyWorldSimulationSnapshot(mirror, packet); uncommitted = false;
      return mirror;
    });
  }
  return {
    async decode(snapshot, host, guest) {
      if (disposed) throw cancelled();
      if (pending) throw new Error("Bir oda kaydı zaten çözümleniyor.");
      if (!disabled && !port) {
        try {
          port = factory!();
          port.addEventListener("message", received as EventListener);
          port.addEventListener("error", failed); port.addEventListener("messageerror", failed);
        } catch { disabled = true; stop(); }
      }
      if (disabled) {
        const game = unpackWorld(snapshot);
        if (!game || game.player !== host || game.humanCountries?.length !== 2 ||
          game.humanCountries[0] !== host || game.humanCountries[1] !== guest) return null;
        return () => { if (disposed) throw cancelled(); return game; };
      }
      return new Promise<WorldDecodedCommit | null>((resolve, reject) => {
        const id = ++sequence; pending = { id, resolve, reject };
        timeout = setTimeout(failed, 15000);
        try { port!.postMessage({ id, snapshot, host, guest, full: uncommitted || options.fullSnapshots }); }
        catch { failed(); }
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true; clear(); stop(); mirror = undefined;
      const job = pending; pending = undefined; job?.reject(cancelled());
    },
  };
}

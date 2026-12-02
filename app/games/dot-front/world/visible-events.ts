import type { WorldEvent, WorldGame } from "./types";

/** War declarations and public news remain public. A fogged viewer always
 * knows its own captures/losses, but cannot infer another army from its events.
 * Legacy capture events without participants stay hidden rather than guessed
 * from translated text or from the current, possibly changed ownership. */
export function worldVisibleEvents(game: WorldGame, viewer: string): readonly WorldEvent[] {
  return game.options?.fog ? game.events.filter(event => event.kind !== "capture" || event.countries?.includes(viewer)) : game.events;
}

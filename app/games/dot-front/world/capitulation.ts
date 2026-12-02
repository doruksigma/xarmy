import { CAPITULATION_LOSS_PERCENT } from "../config";
import { countries, countryIndexById, initialOwners } from "./geography";
import type { WorldGame } from "./types";

const stride = countries.length + 1;
const homeland = new Uint32Array(stride);
for (const owner of initialOwners) if (owner) homeland[owner]++;
const surveys = new WeakMap<WorldGame, {
  territory: Uint16Array; revision: number; held: Uint32Array; occupiers: Uint32Array;
}>();

function survey(game: WorldGame) {
  const previous = surveys.get(game);
  if (previous?.territory === game.territory && previous.revision === game.revision) return previous;
  const held = new Uint32Array(stride), occupiers = new Uint32Array(stride * stride);
  // One pass for the entire world, shared by every country. Quiet simulation
  // steps reuse the result; conquered foreign land never replaces lost homeland.
  for (let cell = 0; cell < initialOwners.length; cell++) {
    const home = initialOwners[cell];
    if (!home) continue;
    const owner = game.territory[cell];
    if (owner === home) held[home]++;
    else occupiers[home * stride + owner]++;
  }
  const current = { territory: game.territory, revision: game.revision, held, occupiers };
  surveys.set(game, current);
  return current;
}

/** Resolve a simultaneous territorial defeat before selecting any beneficiaries. */
export function resolveWorldCapitulations(game: WorldGame): readonly string[] {
  if (game.result || !game.wars.length) return [];
  const { held, occupiers } = survey(game), enemies = new Uint8Array(stride * stride);
  for (const war of game.wars) {
    const a = countryIndexById.get(war.a)!, b = countryIndexById.get(war.b)!;
    enemies[a * stride + b] = enemies[b * stride + a] = 1;
  }
  const defeated = new Set<number>();
  for (let owner = 1; owner < stride; owner++) {
    const state = game.countries[countries[owner - 1].id];
    if (state.capitulated || !homeland[owner] ||
      (homeland[owner] - held[owner]) * 100 < homeland[owner] * CAPITULATION_LOSS_PERCENT) continue;
    // A peaceful atlas edit cannot manufacture an annexation by a neutral state.
    for (let captor = 1; captor < stride; captor++) {
      if (enemies[owner * stride + captor] && occupiers[owner * stride + captor]) { defeated.add(owner); break; }
    }
  }
  if (!defeated.size) return [];
  const recipients = new Uint16Array(stride);
  for (const owner of defeated) {
    let best = 0, fallback = 0;
    for (let captor = 1; captor < stride; captor++) {
      const amount = occupiers[owner * stride + captor];
      if (!amount || !enemies[owner * stride + captor]) continue;
      if (!fallback || amount > occupiers[owner * stride + fallback]) fallback = captor;
      if (!defeated.has(captor) && !game.countries[countries[captor - 1].id].capitulated &&
        (!best || amount > occupiers[owner * stride + best])) best = captor;
    }
    // If every occupier also falls, no neutral third party is invented as the
    // victor. These administrative owners remain capitulated and cannot recruit;
    // survivors may subsequently occupy their undefended land without a war.
    recipients[owner] = best || fallback;
  }
  const direct = recipients.slice();
  for (const owner of defeated) {
    const visited = new Set([owner]);
    let recipient = direct[owner];
    while (defeated.has(recipient) && !visited.has(recipient)) {
      visited.add(recipient); recipient = direct[recipient];
    }
    // A conqueror that also falls passes its new occupation to its surviving
    // successor. A closed mutual-defeat cycle keeps the direct administrative
    // occupier, with every member still marked defeated.
    if (!defeated.has(recipient)) recipients[owner] = recipient;
  }
  const ids = [...defeated].map(owner => countries[owner - 1].id), fallen = new Set(ids);
  for (const id of ids) {
    const state = game.countries[id];
    state.capitulated = true; state.artillery = 0; state.aircraft = 0; state.shortage = 0;
  }
  let changed = false;
  for (let cell = 0; cell < game.territory.length; cell++) {
    const recipient = recipients[game.territory[cell]];
    if (recipient) { game.territory[cell] = recipient; changed = true; }
  }
  if (changed) game.revision++;
  for (const city of game.cities) {
    const recipient = recipients[countryIndexById.get(city.owner)!];
    if (recipient) {
      city.owner = countries[recipient - 1].id; city.production = 0;
      city.capturing = null; city.progress = 0;
    } else if (city.capturing && fallen.has(city.capturing)) {
      city.capturing = null; city.progress = 0;
    }
  }
  game.units = game.units.filter(unit => {
    if (!fallen.has(unit.country)) return true;
    unit.hp = 0; game.countries[unit.country].losses++; return false;
  });
  game.justifications = game.justifications.filter(item => !fallen.has(item.from) && !fallen.has(item.to));
  // This also invalidates the diplomacy/path-access cache after flags change.
  game.wars = game.wars.slice();
  for (const owner of defeated) {
    const country = countries[owner - 1], recipient = countries[recipients[owner] - 1];
    game.events.unshift({ id: game.nextEvent++, at: game.elapsed, kind: "info",
      text: `${country.name}, başlangıç toprağının %${CAPITULATION_LOSS_PERCENT}'ini kaybederek teslim oldu. Kalan toprakları ${recipient.name} denetimine geçti.` });
  }
  game.events.length = Math.min(80, game.events.length);
  return ids;
}

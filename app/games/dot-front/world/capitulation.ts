import { CAPITULATION_LOSS_PERCENT } from "../config";
import { CELL, COLS, ROWS, cellPoint, cities as atlasCities, countries, countryIndexById, initialOwners, ownerAt } from "./geography";
import type { WorldCity, WorldGame } from "./types";

const stride = countries.length + 1;
const homeland = new Uint32Array(stride);
for (const owner of initialOwners) if (owner) homeland[owner]++;
const surveys = new WeakMap<WorldGame, {
  territory: Uint16Array; revision: number; held: Uint32Array; owned: Uint32Array; occupiers: Uint32Array;
}>();

function survey(game: WorldGame) {
  const previous = surveys.get(game);
  if (previous?.territory === game.territory && previous.revision === game.revision) return previous;
  const held = new Uint32Array(stride), owned = new Uint32Array(stride), occupiers = new Uint32Array(stride * stride);
  // One pass for the entire world, shared by every country. Quiet simulation
  // steps reuse the result; conquered foreign land never replaces lost homeland.
  for (let cell = 0; cell < initialOwners.length; cell++) {
    const home = initialOwners[cell];
    if (!home) continue;
    const owner = game.territory[cell];
    owned[owner]++;
    if (owner === home) held[home]++;
    else occupiers[home * stride + owner]++;
  }
  const current = { territory: game.territory, revision: game.revision, held, owned, occupiers };
  surveys.set(game, current);
  return current;
}

const originalCityOwners = new Map(atlasCities.map(city => [city.id, countryIndexById.get(city.controller)!]));
const capitalCountries = new Map(countries.map(country => [country.capital, countryIndexById.get(country.id)!]));

/** Coastal atlas markers can sit over sea. Use the same one-world-unit local
 * recruitment footprint, considering only surviving legitimate occupiers. */
function coastalOccupier(game: WorldGame, city: WorldCity, eligible: (owner: number) => boolean): number {
  let best = 0, squared = Infinity;
  const minX = Math.max(0, Math.floor((city.x - 1) / CELL)), maxX = Math.min(COLS - 1, Math.floor((city.x + 1) / CELL));
  const minY = Math.max(0, Math.floor((city.y - 1) / CELL)), maxY = Math.min(ROWS - 1, Math.floor((city.y + 1) / CELL));
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const cell = y * COLS + x, owner = game.territory[cell];
    if (!eligible(owner)) continue;
    const point = cellPoint(cell), distance = (point.x - city.x) ** 2 + (point.y - city.y) ** 2;
    if (distance <= 1 && distance < squared) { best = owner; squared = distance; }
  }
  return best;
}

type ResolutionStamp = {
  territory: Uint16Array; revision: number; countries: WorldGame["countries"];
  wars: WorldGame["wars"]; warCount: number; justifications: WorldGame["justifications"]; justificationCount: number;
  cities: WorldGame["cities"]; cityOwners: string[]; unitCount: number; living: Uint32Array; scratch: Uint32Array; fallen: Uint8Array;
};
const resolutions = new WeakMap<WorldGame, ResolutionStamp>();

/** Ownership can change inside an existing city object, and combat can remove
 * the last army without changing territory. Observe those small lists, but do
 * not rescan the atlas, allocate country-pair matrices, or replace collections
 * when an already resolved simulation state is otherwise unchanged. */
function unchanged(game: WorldGame): boolean {
  const stamp = resolutions.get(game);
  if (!stamp || stamp.territory !== game.territory || stamp.revision !== game.revision || stamp.countries !== game.countries ||
    stamp.wars !== game.wars || stamp.warCount !== game.wars.length || stamp.justifications !== game.justifications ||
    stamp.justificationCount !== game.justifications.length || stamp.cities !== game.cities || stamp.cityOwners.length !== game.cities.length || stamp.unitCount !== game.units.length) return false;
  for (let i = 0; i < countries.length; i++) if (stamp.fallen[i + 1] !== Number(Boolean(game.countries[countries[i].id].capitulated))) return false;
  for (let i = 0; i < game.cities.length; i++) if (stamp.cityOwners[i] !== game.cities[i].owner) return false;
  stamp.scratch.fill(0);
  for (const unit of game.units) if (unit.hp > 0) stamp.scratch[countryIndexById.get(unit.country)!]++;
  for (let owner = 1; owner < stride; owner++) if (stamp.scratch[owner] !== stamp.living[owner]) return false;
  return true;
}

function remember(game: WorldGame): void {
  let stamp = resolutions.get(game);
  if (!stamp) {
    stamp = { territory: game.territory, revision: game.revision, countries: game.countries,
      wars: game.wars, warCount: game.wars.length, justifications: game.justifications, justificationCount: game.justifications.length,
      cities: game.cities, cityOwners: [], unitCount: 0, living: new Uint32Array(stride), scratch: new Uint32Array(stride), fallen: new Uint8Array(stride) };
    resolutions.set(game, stamp);
  }
  stamp.territory = game.territory; stamp.revision = game.revision; stamp.countries = game.countries;
  stamp.wars = game.wars; stamp.warCount = game.wars.length;
  stamp.justifications = game.justifications; stamp.justificationCount = game.justifications.length;
  stamp.cities = game.cities;
  stamp.cityOwners.length = game.cities.length;
  for (let i = 0; i < game.cities.length; i++) stamp.cityOwners[i] = game.cities[i].owner;
  stamp.unitCount = game.units.length; stamp.living.fill(0);
  for (const unit of game.units) if (unit.hp > 0) stamp.living[countryIndexById.get(unit.country)!]++;
  for (let i = 0; i < countries.length; i++) stamp.fallen[i + 1] = Number(Boolean(game.countries[countries[i].id].capitulated));
}

/** Resolve capital capture, territorial defeat and old partial surrenders.
 * Beneficiaries are chosen from one snapshot, never from a preceding country's
 * transfer. Existing saves need no additional conquest-history field. */
export function resolveWorldCapitulations(game: WorldGame): readonly string[] {
  if (game.result) return [];
  if (unchanged(game)) return [];
  const previouslyFallen = new Set<number>();
  for (let owner = 1; owner < stride; owner++) if (game.countries[countries[owner - 1].id].capitulated) previouslyFallen.add(owner);
  if (!game.wars.length && !previouslyFallen.size) return [];
  const { held, owned, occupiers } = survey(game), enemies = new Uint8Array(stride * stride);
  for (const war of game.wars) {
    const a = countryIndexById.get(war.a)!, b = countryIndexById.get(war.b)!;
    enemies[a * stride + b] = enemies[b * stride + a] = 1;
  }
  const cityCounts = new Uint32Array(stride), armyCounts = new Uint32Array(stride), cityOccupiers = new Uint32Array(stride * stride);
  const capitalCaptors = new Uint16Array(stride);
  for (const city of game.cities) {
    const owner = countryIndexById.get(city.owner)!, home = originalCityOwners.get(city.id)!;
    cityCounts[owner]++;
    if (owner !== home) cityOccupiers[home * stride + owner]++;
    const capitalHome = capitalCountries.get(city.id);
    // Actual completed city ownership is decisive. Walking over its ground or
    // beginning a capture cannot surrender a country; peaceful foreign owners
    // and already fallen administrative owners are not current attackers.
    if (capitalHome && owner !== capitalHome && !previouslyFallen.has(owner) && enemies[capitalHome * stride + owner]) {
      capitalCaptors[capitalHome] = owner;
    }
  }
  for (const unit of game.units) if (unit.hp > 0) armyCounts[countryIndexById.get(unit.country)!]++;
  const defeated = new Set<number>(), eliminated = new Set<number>();
  for (let owner = 1; owner < stride; owner++) {
    if (previouslyFallen.has(owner)) continue;
    if (capitalCaptors[owner]) { defeated.add(owner); continue; }
    const lostHomeland = homeland[owner] > 0 &&
      (homeland[owner] - held[owner]) * 100 >= homeland[owner] * CAPITULATION_LOSS_PERCENT;
    const noForcesOrCities = !cityCounts[owner] && !armyCounts[owner];
    if (!lostHomeland && !noForcesOrCities) continue;
    // A peaceful atlas edit cannot manufacture defeat. Once at war, having no
    // cities or living armies is terminal even if an earlier conqueror took
    // the homeland and the current opponent only destroyed the final army.
    for (let captor = 1; captor < stride; captor++) {
      if (enemies[owner * stride + captor] && (noForcesOrCities || occupiers[owner * stride + captor] || cityOccupiers[owner * stride + captor])) {
        defeated.add(owner);
        if (!lostHomeland) eliminated.add(owner);
        break;
      }
    }
  }
  const allFallen = new Set([...previouslyFallen, ...defeated]);
  if (!allFallen.size) { remember(game); return []; }
  const recipients = new Uint16Array(stride);
  for (const owner of allFallen) {
    if (!owned[owner] && !cityCounts[owner] && !capitalCaptors[owner]) continue;
    let heldBySurvivors = 0;
    for (let captor = 1; captor < stride; captor++) if (!allFallen.has(captor)) heldBySurvivors += occupiers[owner * stride + captor];
    // Old releases kept the ended wars, providing reliable hostile ownership
    // evidence. When those records were already cleaned, a majority conquest
    // at the same surrender threshold can recover a partial legacy transfer.
    // A lone scout cannot annex an unclaimed mutual-defeat country in peace.
    const recoverWithoutWar = previouslyFallen.has(owner) && homeland[owner] > 0 &&
      heldBySurvivors * 100 >= homeland[owner] * CAPITULATION_LOSS_PERCENT;
    let best = 0, fallback = 0;
    const score = (captor: number) => occupiers[owner * stride + captor] * (game.cities.length + 1) + cityOccupiers[owner * stride + captor];
    for (let captor = 1; captor < stride; captor++) {
      if (captor === owner || !score(captor) || (!enemies[owner * stride + captor] && !recoverWithoutWar)) continue;
      if (!fallback || score(captor) > score(fallback)) fallback = captor;
      if (!allFallen.has(captor) && (!best || score(captor) > score(best))) best = captor;
    }
    // The surviving conqueror of the designated capital gets the remaining
    // country even when another enemy occupied more countryside. A capital
    // conqueror that also falls uses the existing simultaneous-successor rules.
    const capitalCaptor = capitalCaptors[owner];
    recipients[owner] = capitalCaptor && !allFallen.has(capitalCaptor) ? capitalCaptor : best || capitalCaptor || fallback;
  }
  const direct = recipients.slice();
  for (const owner of allFallen) {
    const visited = new Set([owner]);
    let recipient = direct[owner];
    while (recipient && allFallen.has(recipient) && !visited.has(recipient)) {
      visited.add(recipient); recipient = direct[recipient];
    }
    // A conqueror who also falls passes the surrender to its living successor.
    // A closed defeat cycle has no winner: keep administrative land claimable,
    // without inventing a neutral beneficiary or swapping defeated countries.
    recipients[owner] = recipient && !allFallen.has(recipient) ? recipient : 0;
  }
  const ids = [...defeated].map(owner => countries[owner - 1].id);
  const fallen = new Set([...allFallen].map(owner => countries[owner - 1].id));
  for (const id of fallen) {
    const state = game.countries[id];
    state.capitulated = true; state.artillery = 0; state.aircraft = 0; state.shortage = 0;
  }
  let changed = false;
  if (recipients.some((recipient, owner) => recipient > 0 && owned[owner] > 0)) for (let cell = 0; cell < game.territory.length; cell++) {
    const recipient = recipients[game.territory[cell]];
    if (recipient) { game.territory[cell] = recipient; changed = true; }
  }
  if (changed) game.revision++;
  for (const city of game.cities) {
    const formerOwner = countryIndexById.get(city.owner)!, recipient = recipients[formerOwner];
    if (recipient) {
      // Other belligerents keep their existing occupations. A surrendered city
      // follows its actual living occupier, so it cannot become an unusable
      // winner-owned production site stranded on another conqueror's ground.
      const eligible = (owner: number) => owner > 0 && !allFallen.has(owner) &&
        (owner === recipient || Boolean(enemies[formerOwner * stride + owner]) || previouslyFallen.has(formerOwner));
      const ground = ownerAt(game.territory, city) || coastalOccupier(game, city, eligible);
      const groundRecipient = eligible(ground) ? ground : recipient;
      delete city.recruit;
      city.owner = countries[groundRecipient - 1].id; city.production = 0;
      city.capturing = null; city.progress = 0;
    } else if (city.capturing && fallen.has(city.capturing)) {
      city.capturing = null; city.progress = 0;
    }
  }
  if (game.units.some(unit => fallen.has(unit.country))) {
    game.units = game.units.filter(unit => {
      if (!fallen.has(unit.country)) return true;
      unit.hp = 0; game.countries[unit.country].losses++; return false;
    });
    const livingIds = new Set(game.units.map(unit => unit.id));
    for (const unit of game.units) if (unit.order.mode === "attack" && !livingIds.has(unit.order.target)) {
      unit.order = { mode: "hold" }; unit.path = []; unit.waypoint = 0;
    }
  }
  if (game.justifications.some(item => fallen.has(item.from) || fallen.has(item.to))) {
    game.justifications = game.justifications.filter(item => !fallen.has(item.from) && !fallen.has(item.to));
  }
  // Replacing the array invalidates the engine's diplomacy/path-access cache.
  if (defeated.size || game.wars.some(war => fallen.has(war.a) || fallen.has(war.b))) {
    game.wars = game.wars.filter(war => !fallen.has(war.a) && !fallen.has(war.b));
  }
  for (const owner of defeated) {
    const country = countries[owner - 1], recipient = countries[recipients[owner] - 1];
    const reason = capitalCaptors[owner] ? "başkentini kaybederek" : eliminated.has(owner) ? "bütün şehirlerini ve ordularını kaybederek" : `başlangıç toprağının %${CAPITULATION_LOSS_PERCENT}'ini kaybederek`;
    game.events.unshift({ id: game.nextEvent++, at: game.elapsed, kind: "info",
      text: `${country.name}, ${reason} teslim oldu. ${recipient ? `Kalan toprakları ${recipient.name} denetimine geçti.` : "Hayatta kalan bir galip yok; sahipsiz kalan topraklar işgal edilebilir."}` });
  }
  game.events.length = Math.min(80, game.events.length);
  remember(game);
  return ids;
}

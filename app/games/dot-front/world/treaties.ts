import { worldUnitStats } from "./combat";
import { COLS, countries, countryIndexById, ownerAt } from "./geography";
import type { WorldGame, WorldOffer, WorldOfferKind, WorldTreaty, WorldTreatyKind, WorldWar } from "./types";
import { worldUnitVisible } from "./visibility";

export const TREATY_SECONDS = 120;
export const OFFER_SECONDS = 120;
export const MAX_WORLD_OFFERS = 64;
export const MAX_WORLD_TREATIES = 512;
const names = new Map(countries.map(country => [country.id, country.name]));
const kinds: readonly WorldOfferKind[] = ["alliance", "nonaggression", "access", "ceasefire", "peace"];
const labels: Record<WorldOfferKind, string> = {
  alliance: "ittifak", nonaggression: "saldırmazlık", access: "askerî geçiş", ceasefire: "ateşkes", peace: "barış",
};
const pair = (a: string, b: string) => a < b ? `${a}:${b}` : `${b}:${a}`;
const joins = (entry: { a: string; b: string }, a: string, b: string) =>
  entry.a === a && entry.b === b || entry.a === b && entry.b === a;
const active = (game: WorldGame, treaty: WorldTreaty) => treaty.until === undefined || treaty.until > game.elapsed + 1e-6;
const atWar = (game: WorldGame, a: string, b: string) => game.wars.some(war => joins(war, a, b) && !ceasefireEndedWar(game, war));
const human = (game: WorldGame, id: string) => game.humanCountries?.includes(id) ?? game.player === id;
const alive = (game: WorldGame, id: string) => names.has(id) && Boolean(game.countries[id]) && !game.countries[id].capitulated &&
  (game.cities.some(city => city.owner === id) || game.units.some(unit => unit.country === id && unit.hp > 0));

function event(game: WorldGame, text: string) {
  game.events.unshift({ id: game.nextEvent++, at: game.elapsed, text, kind: "info" });
  if (game.events.length > 80) game.events.length = 80;
}

/** Older snapshots can retain the war that a ceasefire already ended. An
 * expired treaty must not revive that war, nor cancel a later declaration. */
export function ceasefireEndedWar(game: WorldGame, war: WorldWar): boolean {
  return Boolean(game.treaties?.some(treaty => treaty.kind === "ceasefire" &&
    treaty.at <= game.elapsed + 1e-6 && joins(treaty, war.a, war.b) &&
    (war.at <= treaty.at || treaty.until === undefined || war.at < treaty.until - 1e-6)));
}

/** Bilateral blocking only. A passage permission is not a promise of peace. */
export function treatyBlocksWar(game: WorldGame, a: string, b: string): boolean {
  return a !== b && Boolean(game.treaties?.some(treaty => treaty.kind !== "access" && joins(treaty, a, b) && active(game, treaty)));
}

export function allied(game: WorldGame, a: string, b: string): boolean {
  return a !== b && !atWar(game, a, b) && Boolean(game.treaties?.some(treaty =>
    treaty.kind === "alliance" && joins(treaty, a, b) && active(game, treaty)));
}

/** Access.a grants Access.b entry. Neither access nor an alliance permits
 * occupation; the engine separately requires an actual war for that. */
export function passageAllowed(game: WorldGame, actor: string, owner: string): boolean {
  if (!names.has(actor) || !names.has(owner)) return false;
  if (actor === owner) return true;
  if (atWar(game, actor, owner)) return false;
  return allied(game, actor, owner) || Boolean(game.treaties?.some(treaty =>
    treaty.kind === "access" && treaty.a === owner && treaty.b === actor && active(game, treaty)));
}

const borders = new WeakMap<WorldGame, { territory: WorldGame["territory"]; revision: number; pairs: Set<string> }>();
function neighbors(game: WorldGame, a: string, b: string): boolean {
  let cached = borders.get(game);
  if (!cached || cached.territory !== game.territory || cached.revision !== game.revision) {
    const pairs = new Set<string>();
    for (let cell = 0; cell < game.territory.length; cell++) {
      const owner = game.territory[cell]; if (!owner) continue;
      const right = cell % COLS + 1 < COLS ? game.territory[cell + 1] : 0;
      const below = cell + COLS < game.territory.length ? game.territory[cell + COLS] : 0;
      for (const other of [right, below]) if (other && other !== owner) {
        pairs.add(pair(countries[owner - 1].id, countries[other - 1].id));
      }
    }
    cached = { territory: game.territory, revision: game.revision, pairs };
    borders.set(game, cached);
  }
  return cached.pairs.has(pair(a, b));
}

function foes(game: WorldGame, id: string): Set<string> {
  const result = new Set<string>();
  for (const war of game.wars) {
    const other = war.a === id ? war.b : war.b === id ? war.a : undefined;
    if (other && alive(game, other)) result.add(other);
  }
  return result;
}

function knownStrength(game: WorldGame, observer: string, country: string): number {
  let result = 0;
  for (const unit of game.units) if (unit.country === country && unit.hp > 0 &&
      (country === observer || worldUnitVisible(game, observer, unit))) {
    result += worldUnitStats(unit.kind).supply * unit.hp / worldUnitStats(unit.kind).hp;
  }
  return result;
}

function possible(game: WorldGame, from: string, to: string, kind: WorldOfferKind): boolean {
  if (game.result || from === to || !kinds.includes(kind) || !alive(game, from) || !alive(game, to)) return false;
  const war = atWar(game, from, to);
  if ((kind === "peace" || kind === "ceasefire") !== war) return false;
  if (kind === "access" && passageAllowed(game, from, to)) return false;
  if (kind !== "peace" && game.treaties?.some(treaty => treaty.kind === kind && active(game, treaty) &&
      (kind === "access" ? treaty.a === to && treaty.b === from : joins(treaty, from, to)))) return false;
  if ((game.treaties?.filter(treaty => active(game, treaty)).length ?? 0) >= MAX_WORLD_TREATIES) return false;
  return true;
}

/** Pure, deterministic diplomatic evaluation. Foreign troop strength is drawn
 * from exactly the same visibility predicate as the map and tactical AI. */
export function treatyDecision(game: WorldGame, from: string, to: string, kind: WorldOfferKind): { accept: boolean; reason: string } {
  if (!possible(game, from, to, kind)) return { accept: false, reason: "Mevcut ilişkiler bu anlaşmaya uygun değil." };
  const ownFoes = foes(game, to), theirFoes = foes(game, from);
  const sharedFoes = [...ownFoes].filter(id => theirFoes.has(id)).length;
  const ownPower = Math.max(1, knownStrength(game, to, to));
  const observedPower = knownStrength(game, to, from);
  const ratio = observedPower / ownPower;
  const border = neighbors(game, from, to);
  if (kind === "peace" || kind === "ceasefire") {
    const losses = game.countries[to].losses;
    const strained = ownFoes.size > 1 || losses >= Math.max(2, ownPower / 2);
    const accept = strained || ratio >= .85 || sharedFoes > 0;
    return { accept, reason: accept ? strained ? "Birden fazla cephe ve kayıplar çatışmayı bitirmeyi gerekli kılıyor."
      : "Gözlenen kuvvet dengesi anlaşmayı destekliyor." : "Askerî üstünlüğümüz sürerken çatışmayı sonlandırmak istemiyoruz." };
  }
  if (kind === "alliance") {
    const accept = sharedFoes > 0 || border && ratio >= .7;
    return { accept, reason: accept ? sharedFoes ? "Ortak düşmanlarımız birlikte savunmayı anlamlı kılıyor."
      : "Komşuluk ve gözlenen kuvvet dengesi karşılıklı savunmayı destekliyor." : "Ortak tehdit veya yeterli askerî iş birliği zemini yok." };
  }
  if (kind === "access") {
    const accept = sharedFoes > 0 || border && ratio <= 1.8;
    return { accept, reason: accept ? sharedFoes ? "Ortak cepheye ulaşmak için geçiş izni veriyoruz."
      : "Komşu birliklere sınırlı askerî geçiş izni veriyoruz." : "Geçişin askerî amacı veya sınır güvenliği yeterince açık değil." };
  }
  const accept = border || ownFoes.size > 0 || ratio >= .8;
  return { accept, reason: accept ? "Bu anlaşma güvenliğimizi artırıp yeni bir cepheyi önlüyor."
    : "Şu an saldırmazlık anlaşmasını gerekli görmüyoruz." };
}

function clearPairJustifications(game: WorldGame, a: string, b: string) {
  game.justifications = game.justifications.filter(item => !joins({ a: item.from, b: item.to }, a, b));
}

function endWar(game: WorldGame, a: string, b: string) {
  game.wars = game.wars.filter(war => !joins(war, a, b));
  clearPairJustifications(game, a, b);
  const byId = new Map(game.units.map(unit => [unit.id, unit]));
  for (const unit of game.units) {
    let invalid = false;
    if (unit.order.mode === "attack") {
      const target = byId.get(unit.order.target);
      invalid = !target || target.hp <= 0 || !atWar(game, unit.country, target.country);
    } else if (unit.country === a || unit.country === b) {
      const counterpart = unit.country === a ? b : a;
      const destination = unit.order.mode === "move" ? unit.order.point : unit.order.mode === "route" ? unit.order.points.at(-1) : undefined;
      invalid = Boolean(destination && ownerAt(game.territory, destination) === countryIndexById.get(counterpart) &&
        !passageAllowed(game, unit.country, counterpart));
    }
    if (invalid) {
      unit.order = { mode: "hold" }; unit.path = []; unit.waypoint = 0; unit.replan = 0; unit.nextOrder = game.elapsed;
    }
  }
  for (const city of game.cities) if (city.capturing && !atWar(game, city.owner, city.capturing) &&
      !game.countries[city.owner].capitulated) {
    city.capturing = null; city.progress = 0;
  }
  game.nextAi = Math.min(game.nextAi, game.elapsed);
}

function accept(game: WorldGame, from: string, to: string, kind: WorldOfferKind) {
  if (kind === "peace" || kind === "ceasefire") endWar(game, from, to);
  else if (kind === "alliance" || kind === "nonaggression") clearPairJustifications(game, from, to);
  const treatyKind: WorldTreatyKind = kind === "peace" ? "nonaggression" : kind;
  const entry: WorldTreaty = { kind: treatyKind, a: kind === "access" ? to : from, b: kind === "access" ? from : to, at: game.elapsed,
    ...(kind === "peace" || kind === "ceasefire" || kind === "nonaggression" ? { until: game.elapsed + TREATY_SECONDS } : {}) };
  game.treaties = [...(game.treaties ?? []).filter(existing => active(game, existing) && !(existing.kind === entry.kind &&
    (entry.kind === "access" ? existing.a === entry.a && existing.b === entry.b : joins(existing, entry.a, entry.b)))), entry];
  game.nextAi = Math.min(game.nextAi, game.elapsed);
}

/** True means a legitimate proposal was handled, not that it was accepted.
 * Human targets answer explicitly; an AI target gives its actual decision now. */
export function offerTreaty(game: WorldGame, actor: string, target: string, kind: WorldOfferKind): boolean {
  if (!possible(game, actor, target, kind)) return false;
  tickTreaties(game);
  if (!possible(game, actor, target, kind)) return false;
  if ((game.offers?.length ?? 0) >= MAX_WORLD_OFFERS || game.offers?.some(offer => offer.kind === kind &&
      (kind === "access" ? offer.from === actor && offer.to === target : joins({ a: offer.from, b: offer.to }, actor, target)))) return false;
  if (!human(game, target)) {
    const decision = treatyDecision(game, actor, target, kind);
    if (decision.accept) accept(game, actor, target, kind);
    event(game, `${names.get(target)}, ${labels[kind]} teklifini ${decision.accept ? "kabul etti" : "reddetti"}: ${decision.reason}`);
    return true;
  }
  const id = game.nextOfferId ?? Math.max(0, ...(game.offers ?? []).map(offer => offer.id)) + 1;
  if (!Number.isSafeInteger(id) || id < 1 || id >= Number.MAX_SAFE_INTEGER) return false;
  const offer: WorldOffer = { id, from: actor, to: target, kind, at: game.elapsed, expires: game.elapsed + OFFER_SECONDS };
  game.nextOfferId = id + 1;
  game.offers = [...game.offers ?? [], offer];
  event(game, `${names.get(actor)}, ${names.get(target)} ülkesine ${labels[kind]} teklifinde bulundu.`);
  return true;
}

export function respondTreaty(game: WorldGame, actor: string, offerId: number, accepted: boolean): boolean {
  if (game.result || !alive(game, actor) || !Number.isSafeInteger(offerId) || typeof accepted !== "boolean") return false;
  const offer = game.offers?.find(item => item.id === offerId);
  if (!offer || offer.to !== actor || offer.expires <= game.elapsed + 1e-6 || !possible(game, offer.from, offer.to, offer.kind)) return false;
  game.offers = game.offers!.filter(item => item.id !== offerId);
  if (accepted) accept(game, offer.from, offer.to, offer.kind);
  event(game, `${names.get(actor)}, ${names.get(offer.from)} ülkesinin ${labels[offer.kind]} teklifini ${accepted ? "kabul etti" : "reddetti"}.`);
  return true;
}

export function leaveAlliance(game: WorldGame, actor: string, target: string): boolean {
  if (game.result || actor === target || !alive(game, actor) || !names.has(target) ||
      !game.treaties?.some(treaty => treaty.kind === "alliance" && active(game, treaty) && joins(treaty, actor, target))) return false;
  game.treaties = game.treaties.filter(treaty => !(treaty.kind === "alliance" && joins(treaty, actor, target)));
  game.nextAi = Math.min(game.nextAi, game.elapsed);
  event(game, `${names.get(actor)}, ${names.get(target)} ile ittifaktan ayrıldı.`);
  return true;
}

/** Old saves without these optional arrays stay byte-for-byte unchanged.
 * Expiry removes protection; it never invents a declaration or resumes a war. */
export function tickTreaties(game: WorldGame): void {
  if (game.result) return;
  // Normalize before expiry removes the evidence that the old war ended.
  // Use the normal peace cleanup so stale invasion orders and captures stop.
  for (const war of game.wars) if (ceasefireEndedWar(game, war)) endWar(game, war.a, war.b);
  if (game.treaties?.length) {
    const expired = game.treaties.filter(treaty => !active(game, treaty) || !alive(game, treaty.a) || !alive(game, treaty.b));
    if (expired.length) {
      const removed = new Set(expired);
      game.treaties = game.treaties.filter(treaty => !removed.has(treaty));
      game.nextAi = Math.min(game.nextAi, game.elapsed);
      for (const treaty of expired) event(game, `${names.get(treaty.a)} ile ${names.get(treaty.b)} arasındaki ${labels[treaty.kind]} anlaşması sona erdi.`);
    }
  }
  if (!game.offers?.length) return;
  const remaining: WorldOffer[] = [];
  let changed = false;
  for (const offer of game.offers) {
    if (offer.expires <= game.elapsed + 1e-6 || !possible(game, offer.from, offer.to, offer.kind)) {
      changed = true;
      event(game, `${names.get(offer.from)} ile ${names.get(offer.to)} arasındaki ${labels[offer.kind]} teklifi artık geçerli değil.`);
    } else if (!human(game, offer.to)) {
      changed = true;
      const decision = treatyDecision(game, offer.from, offer.to, offer.kind);
      if (decision.accept) accept(game, offer.from, offer.to, offer.kind);
      event(game, `${names.get(offer.to)}, ${labels[offer.kind]} teklifini ${decision.accept ? "kabul etti" : "reddetti"}: ${decision.reason}`);
    } else remaining.push(offer);
  }
  if (changed) game.offers = remaining;
}

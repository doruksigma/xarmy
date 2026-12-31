import { nation, allNations, nations, countriesFor, regions } from './atlas'
import { homeland, owners1941 } from './occupation1941'
import { config } from './balance'
import { land, type Command, type Game, type Offer, type Treaty } from './contract'
import { updateIncome } from './economy'
import { pauseEntity } from './ground-routes'

type Pair = [string, string]
const matches = ([x, y]: Pair, a: string, b: string) => (x === a && y === b) || (x === b && y === a)
const linked = (pairs: Pair[], a: string, b: string) => pairs.some((p) => matches(p, a, b))
const living = (g: Game, id: string) => Object.hasOwn(g.countries, id) && !g.countries[id].fallen
export const atWar = (g: Game, a: string, b: string) => linked(g.wars, a, b)
export const allied = (g: Game, a: string, b: string) => linked(g.alliances, a, b)
// A successful access request adds [visitor, granting nation].
export const canPass = (g: Game, visitor: string, owner: string) =>
  visitor === owner || allied(g, visitor, owner) || g.access.some(([a, b]) => a === visitor && b === owner)
export const opponents = (g: Game, id: string) =>
  g.wars.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : []))
export const blocked = (g: Game, a: string, b: string) =>
  allied(g, a, b) || linked(g.pacts, a, b) || g.countries[a].master === b || g.countries[b].master === a

export function notify(g: Game, tr: string, en: string, to?: string) {
  if (to && !g.players[to]) return
  g.events.unshift({ id: g.nextId++, tr, en, time: g.elapsed, ...(to ? { to } : {}) })
  if (g.events.length > 80) g.events.length = 80
}

export function transfer(g: Game, region: number, owner: string, occupied = false) {
  const p = g.provinces[region],
    old = p.owner
  if (g.chronicle && old) {
    const claims = g.chronicle.titles
    if (occupied && (claims[region] ?? old) !== owner) claims[region] ??= old
    else delete claims[region]
  }
  if (!old || old === owner) return
  // No inherited queues and no enemy reinforcements from a captured province.
  g.countries[old].queue = g.countries[old].queue.filter((job) => job.region !== region)
  const plans = g.countries[old].autoRecruit
  if (plans) for (const kind of land) if (plans[kind]?.region === region) delete plans[kind]
  p.owner = owner
  delete p.attacker
  delete p.capture
  delete p.supplied
}
export function conquer(g: Game, region: number, owner: string) {
  const p = g.provinces[region]
  if (!p?.owner || p.owner === owner || !living(g, owner) || !atWar(g, owner, p.owner)) return
  const city = regions[region].city,
    old = p.owner
  transfer(g, region, owner, true)
  g.countries[owner].stats.captured++
  updateIncome(g)
  if (city) {
    notify(g, city + ' ele geçirildi.', city + ' captured.', owner)
    notify(g, city + ' kaybedildi.', city + ' lost.', old)
  }
}

function cancelPlans(g: Game, a: string, b: string) {
  g.justifications = g.justifications.filter((x) => !matches([x.from, x.to], a, b))
  g.offers = g.offers.filter((x) => !matches([x.from, x.to], a, b))
}

export function beginWar(g: Game, from: string, to: string): string | null {
  if (!living(g, from) || !living(g, to) || from === to) return 'Geçersiz ülke'
  if (blocked(g, from, to) || atWar(g, from, to)) return 'Anlaşma veya savaş sürüyor'
  cancelPlans(g, from, to)
  g.access = g.access.filter((pair) => !matches(pair, from, to))
  g.wars.push([from, to])
  notify(
    g,
    `${nation[from].tr}, ${nation[to].tr} ülkesine savaş ilan etti.`,
    `${nation[from].en} declared war on ${nation[to].en}.`,
  )
  return null
}

export function peace(g: Game, from: string, to: string) {
  g.wars = g.wars.filter((pair) => !matches(pair, from, to))
  cancelPlans(g, from, to)
  for (const p of g.provinces)
    if (p.attacker && matches([p.attacker, p.owner], from, to)) {
      delete p.capture
      delete p.attacker
    }
  for (const c of g.commanders)
    if (
      c.border &&
      matches([c.owner, c.border], from, to) &&
      (c.order === 'attack' || c.order === 'advance')
    ) {
      c.order = 'guard'
      pauseEntity(c)
      for (const u of g.units) if (u.commander === c.id) pauseEntity(u)
    }
}

function treatyError(g: Game, from: string, to: string, treaty: Treaty, region?: number) {
  if (!living(g, from) || !living(g, to) || from === to) return 'Geçersiz ülke'
  if (atWar(g, from, to) !== (treaty === 'peace')) return 'Diplomatik durum uygun değil'
  switch (treaty) {
    case 'peace':
      return null
    case 'alliance':
      return allied(g, from, to) ? 'Zaten müttefiksiniz' : null
    case 'nap':
      return linked(g.pacts, from, to) ? 'Anlaşma zaten var' : null
    case 'access':
      return canPass(g, from, to) ? 'Geçiş izni zaten var' : null
    case 'demand':
      return region === undefined ||
        !Number.isInteger(region) ||
        g.provinces[region]?.owner !== to ||
        nation[to].capital === region ||
        g.provinces[region].attacker ||
        !g.provinces.some((p, i) => i !== region && p.owner === to)
        ? 'Uygun bir bölge seç'
        : null
    default:
      return 'Geçersiz emir'
  }
}

function respond(g: Game, offer: Offer, accept: boolean) {
  const { from, to, treaty, region } = offer
  const error = treatyError(g, from, to, treaty, region)
  if (error && accept) return error
  g.offers = g.offers.filter((x) => x.id !== offer.id)
  if (accept) {
    if (treaty === 'peace') peace(g, from, to)
    if (treaty === 'alliance') g.alliances.push([from, to])
    if (treaty === 'nap') g.pacts.push([from, to])
    if (treaty === 'access') g.access.push([from, to])
    if (treaty === 'demand') {
      transfer(g, region!, from)
      updateIncome(g)
    }
    if (treaty === 'alliance' || treaty === 'nap') cancelPlans(g, from, to)
  }
  notify(
    g,
    nation[to].tr + (accept ? ' teklifini kabul etti.' : ' teklifini reddetti.'),
    nation[to].en + (accept ? ' accepted your offer.' : ' declined your offer.'),
    from,
  )
  return null
}

function dissolve(g: Game, loser: string, winner: string) {
  const c = g.countries[loser]
  c.fallen = true
  delete c.surrender
  delete c.master
  delete c.research
  delete c.autoRecruit
  c.queue = []
  for (const p of g.provinces)
    if (p.owner === loser || p.attacker === loser) {
      delete p.attacker
      delete p.capture
    }
  for (const subject of Object.values(g.countries)) if (subject.master === loser) delete subject.master
  g.wars = g.wars.filter((pair) => !pair.includes(loser))
  g.alliances = g.alliances.filter((pair) => !pair.includes(loser))
  g.pacts = g.pacts.filter((pair) => !pair.includes(loser))
  g.access = g.access.filter((pair) => !pair.includes(loser))
  g.justifications = g.justifications.filter((x) => x.from !== loser && x.to !== loser)
  g.offers = g.offers.filter((x) => x.from !== loser && x.to !== loser)
  // Captured armies are demobilized, never converted to enemy troops.
  g.units = g.units.filter((u) => u.owner !== loser)
  g.commanders = g.commanders.filter((a) => a.owner !== loser)

  // If the peace conference's chair itself falls, pass pending decisions on.
  for (const pending of g.settlements) if (pending.winner === loser) pending.winner = winner
}
// Historical unions clear outstanding diplomacy and production, but are
// not military victories and must not create an extra peace conference.
export function absorb(g: Game, loser: string, winner: string) {
  dissolve(g, loser, winner)
  g.provinces.forEach((p, i) => {
    if (p.owner === loser) transfer(g, i, winner)
  })
}

export function surrender(g: Game, loser: string, winner: string) {
  if (g.chronicle)
    (g.chronicle.defeats ??= {})[loser] = { winner, opponents: opponents(g, loser), at: g.elapsed }
  dissolve(g, loser, winner)
  g.countries[winner].stats.wins++
  g.settlements.push({ winner, loser })
  updateIncome(g)
  notify(g, nation[loser].tr + ' teslim oldu.', nation[loser].en + ' surrendered.')
}

function settle(g: Game, id: string, cmd: Extract<Command, { type: 'settle' }>) {
  const { target, deal } = cmd
  const conference = g.settlements.find((x) => x.winner === id && x.loser === target)
  if (!conference || !g.countries[target].fallen) return 'Teslimiyet kararı bulunamadı'
  if (!['annex', 'puppet', 'peace', 'take', 'release'].includes(deal)) return 'Geçersiz emir'
  const selected = new Set(cmd.regions ?? [])
  if (
    deal === 'take' &&
    (!selected.size ||
      [...selected].some(
        (r) =>
          !Number.isInteger(r) ||
          !regions[r] ||
          homeland(g, regions[r]) !== target ||
          r === nation[target].capital ||
          ![id, target].includes(g.provinces[r].owner),
      ))
  )
    return 'Uygun bir bölge seç'
  const capital = nation[target].capital
  // The victor may never dispose of third-party land. A partial settlement
  // requires at least one province in which the surrendered country survives.
  if (
    deal !== 'annex' &&
    !regions.some(
      (r) =>
        homeland(g, r) === target && [id, target].includes(g.provinces[r.id].owner) && !selected.has(r.id),
    )
  )
    return 'Uygun bir bölge seç'
  for (const r of regions) {
    const owner = g.provinces[r.id].owner
    if (deal === 'annex') {
      if (g.chronicle && homeland(g, r) === target && owner === id) delete g.chronicle.titles[r.id]
      if (owner === target) {
        transfer(g, r.id, id)
        g.countries[id].stats.captured++
      }
    } else if (homeland(g, r) === target && (owner === target || owner === id)) {
      // Peace retains the present front, except that the defeated government
      // gets its capital back. Release and puppet return occupied homeland.
      if (deal === 'take' && selected.has(r.id)) {
        if (owner !== id) g.countries[id].stats.captured++
        transfer(g, r.id, id)
      } else if (deal !== 'peace' || r.id === capital) transfer(g, r.id, target)
    }
  }
  if (deal !== 'annex') {
    const loser = g.countries[target]
    delete loser.fallen
    delete loser.master
    if (deal === 'puppet') {
      loser.master = id
      g.alliances.push([id, target])
    }
  }
  g.settlements = g.settlements.filter((s) => s !== conference)
  updateIncome(g)
  notify(
    g,
    nation[target].tr + ' için barış konferansı sona erdi.',
    'Peace conference concluded for ' + nation[target].en + '.',
  )
  return null
}

export function diplomacyAction(g: Game, id: string, cmd: Command): string | null {
  if (cmd.type === 'settle') return settle(g, id, cmd)
  if (cmd.type === 'respond') {
    const offer = g.offers.find((x) => x.id === cmd.id && x.to === id && x.expires > g.elapsed)
    if (!offer || typeof cmd.accept !== 'boolean') return 'Teklif geçersiz veya süresi doldu'
    return respond(g, offer, cmd.accept)
  }
  if (cmd.type !== 'diplomacy') return 'Geçersiz emir'
  const { action, target, region, amount } = cmd
  if (!living(g, target) || target === id) return 'Geçersiz ülke'
  const war = atWar(g, id, target),
    plans = g.justifications.find((j) => j.from === id && j.to === target)
  switch (action) {
    case 'justify':
      if (plans || war || blocked(g, id, target)) return 'Diplomatik durum uygun değil'
      g.justifications.push({ from: id, to: target, ready: g.elapsed + config.justify })
      notify(
        g,
        nation[id].tr + ' sana karşı savaş gerekçesi hazırlıyor.',
        nation[id].en + ' is justifying war against you.',
        target,
      )
      return null
    case 'war':
      if (!plans || plans.ready > g.elapsed + 1e-7) return 'Savaş gerekçesi hazır değil'
      return beginWar(g, id, target)
    case 'join': {
      // Target is an enemy of an active ally. This exception still respects pacts.
      const friends = g.alliances.filter((p) => p.includes(id)).map(([a, b]) => (a === id ? b : a))
      if (!friends.some((ally) => atWar(g, ally, target))) return 'Ortak bir savaş yok'
      return beginWar(g, id, target)
    }
    case 'surrender':
      if (!war) return 'Savaşta değilsiniz'
      surrender(g, id, target)
      return null
    case 'money':
      if (war || !amount || !Number.isSafeInteger(amount) || amount < 1 || amount > g.countries[id].money)
        return 'Geçersiz tutar'
      g.countries[id].money -= amount
      g.countries[target].money += amount
      notify(g, `${nation[id].tr} ${amount} gönderdi.`, `${nation[id].en} sent ${amount}.`, target)
      return null
    case 'leave': {
      if (!allied(g, id, target)) return 'İttifak yok'
      if (g.countries[id].master === target) return 'Kukla devlet ittifaktan ayrılamaz'
      g.alliances = g.alliances.filter((pair) => !matches(pair, id, target))
      if (g.countries[target].master === id) {
        delete g.countries[target].master
        updateIncome(g)
      }
      notify(g, nation[id].tr + ' ittifaktan ayrıldı.', nation[id].en + ' left your alliance.', target)
      return null
    }
    case 'breakNap': {
      if (!linked(g.pacts, id, target)) return 'Saldırmazlık anlaşması yok'
      g.pacts = g.pacts.filter((pair) => !matches(pair, id, target))
      notify(
        g,
        nation[id].tr + ' saldırmazlık anlaşmasını feshetti.',
        nation[id].en + ' cancelled the non-aggression pact.',
        target,
      )
      return null
    }
    case 'revokeAccess': {
      const had = g.access.some(([a, b]) => (a === id && b === target) || (a === target && b === id))
      if (!had) return 'Askerî geçiş anlaşması yok'
      g.access = g.access.filter(([a, b]) => !(a === id && b === target) && !(a === target && b === id))
      notify(
        g,
        nation[id].tr + ' askerî geçiş iznini iptal etti.',
        nation[id].en + ' revoked military access.',
        target,
      )
      return null
    }
    default: {
      const problem = treatyError(g, id, target, action, region)
      if (problem) return problem
      if (g.offers.some((x) => x.treaty === action && x.from === id && x.to === target))
        return 'Teklif zaten gönderildi'
      g.offers.push({
        id: g.nextId++,
        from: id,
        to: target,
        treaty: action,
        ...(action === 'demand' ? { region } : {}),
        expires: g.elapsed + 90,
      })
      notify(g, nation[id].tr + ' yeni bir teklif gönderdi.', nation[id].en + ' sent an offer.', target)
      return null
    }
  }
}

function keyCities(scenario: boolean) {
  return Object.fromEntries(
    (scenario ? allNations : nations).map((n) => [
      n.id,
      regions
        .filter((r) => r.id === n.capital || (r.city && (scenario ? owners1941[r.id] : r.home) === n.id))
        .map((r) => r.id),
    ]),
  )
}
const important = keyCities(false),
  important1941 = keyCities(true)
const europeanLand = regions.filter((r) => r.home && r.europe).map((r) => r.id)
const surrenderSeconds = 20

function resolveSurrenders(g: Game, dt: number) {
  for (const { id, capital } of countriesFor(g)) {
    const c = g.countries[id]
    if (c.fallen) continue
    const holder = g.provinces[capital].owner
    const cities = (g.countries.vichy && !g.chronicle ? important1941 : important)[id] ?? [capital]
    if (
      !atWar(g, id, holder) ||
      cities.filter((i) => g.provinces[i].owner !== id).length <= cities.length / 2
    ) {
      delete c.surrender
      continue
    }
    if (c.surrender === undefined) {
      c.surrender = surrenderSeconds
      notify(g, 'Teslimiyet yaklaşıyor. Başkenti geri al!', 'Surrender imminent. Retake the capital!', id)
    }
    c.surrender -= dt
    if (c.surrender <= 1e-7) surrender(g, id, holder)
  }
}

// A coalition consists of a leader and its direct allies. A chain of unrelated
// treaties cannot win the map, nor can mutually hostile members share victory.
export function checkVictory(g: Game, dt: number) {
  // The atlas groups neighboring districts by nation. Count runs instead
  // of two dictionary accesses per district per tick. Never cache the
  // result across steps: losing just one sector can reset the victory timer.
  const held: Record<string, number> = {}
  let owner = '',
    run = 0
  for (const region of europeanLand) {
    const next = g.provinces[region].owner
    if (owner !== next) {
      if (run) held[owner] = (held[owner] ?? 0) + run
      owner = next
      run = 0
    }
    run++
  }
  if (run) held[owner] = (held[owner] ?? 0) + run
  const threshold = Math.ceil(europeanLand.length * config.threshold)
  let winners: string[] = [],
    best = 0
  for (const { id } of countriesFor(g)) {
    if (g.countries[id].fallen) continue
    const bloc = [id]
    let count = held[id] ?? 0
    if (count < threshold)
      for (const pair of g.alliances)
        if (pair.includes(id)) {
          const ally = pair[0] === id ? pair[1] : pair[0]
          if (!living(g, ally) || bloc.includes(ally) || bloc.some((x) => atWar(g, ally, x))) continue
          bloc.push(ally)
          count += held[ally] ?? 0
        }
    if (count >= threshold && count > best) {
      winners = bloc.sort((a, b) => (held[b] ?? 0) - (held[a] ?? 0) || a.localeCompare(b))
      best = count
    }
  }
  if (!winners.length) {
    delete g.victory
    return
  }
  if (
    !g.victory ||
    winners.length !== g.victory.countries.length ||
    winners.some((id) => !g.victory!.countries.includes(id))
  )
    g.victory = { countries: winners, held: 0 }
  g.victory.held += dt
  if (g.victory.held >= config.victory - 1e-7) g.winners = winners
}

export function stepDiplomacy(g: Game, dt: number) {
  g.offers = g.offers.filter((x) => x.expires > g.elapsed)
  resolveSurrenders(g, dt)
  checkVictory(g, dt)
}

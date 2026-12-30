import { schedule } from './schedule'
import { homeland } from './occupation1941'
import { memo, useEffect, useState, type ReactNode } from 'react'
import {
  Castle,
  ChevronDown,
  Check,
  Crown,
  LandPlot,
  Search,
  Bird,
  Milestone,
  Clock3,
  Coins,
  Flag as Pennant,
  Handshake,
  MapPin,
  ScrollText,
  Shield,
  Swords,
  X,
} from 'lucide-react'
import { nation, countriesFor, capitalName, provinceLabel, regions } from './atlas'
import { config } from './balance'
import { Flag } from './Base'
import type { Command, Deal, Game, Region, Treaty } from './contract'
import { allied, atWar, canPass, opponents } from './diplomacy'
import { label, tr } from './labels'
import type { Common, Lang } from './panels'
import { send } from './store'
import { CountryOrb } from './CountryOrb'
import './war-office.css'

type Action = Extract<Command, { type: 'diplomacy' }>['action']
const time = (sec: number, lang: Lang) => Math.max(0, Math.ceil(sec)) + (lang === 'tr' ? ' sn' : 's')
const title = (id: number, lang: Lang) =>
  provinceLabel(id) || (lang === 'tr' ? 'Bölge ' : 'Region ') + (id + 1)
function friends(g: Game, id: string) {
  return g.alliances.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : []))
}
function agreement(kind: Treaty, lang: Lang) {
  const t = tr(lang)
  return {
    alliance: t('İttifak', 'Alliance'),
    nap: t('Saldırmazlık', 'Non-aggression'),
    peace: t('Barış', 'Peace'),
    access: t('Askerî geçiş', 'Military access'),
    demand: t('Toprak talebi', 'Territorial claim'),
  }[kind]
}

function Conference({ game: g, country, lang, focus, loser }: Common & { loser: string }) {
  const t = tr(lang)
  const [chosen, choose] = useState<Deal>('peace')
  const [claims, claim] = useState<number[]>([])
  const home = regions.filter(
    (r) => homeland(g, r) === loser && [loser, country].includes(g.provinces[r.id].owner),
  )
  const available = home.filter((r) => r.id !== nation[loser].capital)
  const keep = available.filter((r) => claims.includes(r.id)).map((r) => r.id)
  const terms: Record<Deal, string> = {
    annex: t('Kalan tüm toprakları ilhak et.', 'Annex all remaining territory.'),
    puppet: t(
      'İşgal ettiğin ana toprakları iade et ve bağlı bir müttefik kur.',
      'Return the occupied homeland and establish a dependent ally.',
    ),
    peace: t(
      'Mevcut cepheyi sınır kabul et ve başkenti iade et.',
      'Keep the current front as the border and return the capital.',
    ),
    take: t(
      'Seçtiğin bölgeleri al. Kalan ana toprakları iade et.',
      'Keep the selected regions and return the rest of the homeland.',
    ),
    release: t(
      'İşgal ettiğin ana toprakları iade et ve ülkeyi bağımsız bırak.',
      'Return occupied homeland and restore independence.',
    ),
  }
  const canTake = keep.length > 0 && home.length > keep.length
  const deal = home.length ? chosen : 'annex'
  return (
    <div className="stack">
      <div className="line gold">
        <ScrollText />
        {t('Barış konferansı', 'Peace conference')}
      </div>
      <div className="line">
        <Flag id={loser} />
        <strong>{nation[loser][lang]}</strong>
      </div>
      <select
        value={deal}
        onChange={(e) => choose(e.target.value as Deal)}
        aria-label={t('Barış koşulları', 'Peace terms')}
      >
        {(Object.keys(terms) as Deal[]).map((d) => (
          <option
            key={d}
            value={d}
            disabled={(d !== 'annex' && !home.length) || (d === 'take' && !available.length)}
          >
            {d === 'peace' ? t('Barış anlaşması', 'Peace treaty') : label(d, lang)}
          </option>
        ))}
      </select>
      <p className="note">{terms[deal]}</p>
      {deal === 'take' && (
        <>
          <div className="stack" style={{ overflowY: 'auto', maxHeight: 168 }}>
            {available.map((r) => (
              <div key={r.id} className="row">
                <button
                  aria-pressed={keep.includes(r.id)}
                  className={keep.includes(r.id) ? 'active' : ''}
                  onClick={() =>
                    claim(keep.includes(r.id) ? keep.filter((id) => id !== r.id) : [...keep, r.id])
                  }
                >
                  {keep.includes(r.id) && <Check size={14} />}
                  {title(r.id, lang)}
                </button>
                <button
                  aria-label={t('Haritada göster', 'Show on map') + ' · ' + title(r.id, lang)}
                  onClick={() => focus(r.id)}
                >
                  <MapPin size={15} />
                </button>
              </div>
            ))}
          </div>
          <small>
            {keep.length} {t('bölge seçildi', 'regions selected')}
          </small>
        </>
      )}
      <button
        className={deal === 'annex' ? 'danger' : 'success'}
        disabled={deal === 'take' && !canTake}
        onClick={() =>
          send({ type: 'settle', target: loser, deal, ...(deal === 'take' ? { regions: keep } : {}) })
        }
      >
        {t('Koşulları onayla', 'Confirm terms')}
      </button>
    </div>
  )
}

// Ownership may change every tick. Skip rebuilding potentially thousands of
// option nodes when the available regions themselves are unchanged.
const ClaimOptions = memo(
  function ClaimOptions({ rows, lang }: { rows: Region[]; lang: Lang }) {
    return rows.map((r) => (
      <option value={r.id} key={r.id}>
        {title(r.id, lang)}
      </option>
    ))
  },
  (prev, next) =>
    prev.lang === next.lang &&
    prev.rows.length === next.rows.length &&
    prev.rows.every((r, i) => r === next.rows[i]),
)

export default function Diplomacy(props: Common & { children?: ReactNode }) {
  const { game: g, country, selected, focus, select, lang } = props,
    t = tr(lang)
  const [search, setSearch] = useState('')
  const [amount, setAmount] = useState('100')
  const [concede, setConcede] = useState<string>()
  const me = g.countries[country]
  const incoming = g.offers.filter((o) => o.to === country && o.expires > g.elapsed)
  const peace = g.settlements.filter((s) => s.winner === country)
  const owner = g.provinces[selected]?.owner
  const target = owner || incoming[0]?.from || opponents(g, country)[0] || country
  useEffect(() => {
    setAmount('100')
    setConcede(undefined)
  }, [target])
  const own = target === country
  const fallen = g.countries[target].fallen
  const available = countriesFor(g).filter((n) => n.id === target || !g.countries[n.id].fallen)
  const fold = (value: string) =>
    value
      .toLocaleLowerCase(lang)
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .replaceAll('ı', 'i')
  const query = fold(search.trim())
  const roster = query
    ? available.filter((n) => fold(n[lang]).includes(query) || fold(n.id).includes(query))
    : available
  const allies = new Set(friends(g, country))
  const rivals = new Set(opponents(g, country))
  const name = (id: string) => nation[id][lang]
  const flash = (id: string) => {
    const cap = nation[id].capital
    const region = g.provinces[cap]?.owner === id ? cap : g.provinces.findIndex((p) => p.owner === id)
    if (region >= 0) {
      select(region)
      focus(region)
    }
  }
  if (me.fallen) return <p className="note">{t('Ülken teslim oldu.', 'Your country has surrendered.')}</p>
  const inbox = (
    <>
      {peace.map((s) => (
        <Conference {...props} key={s.loser} loser={s.loser} />
      ))}
      {incoming.map((o) => (
        <div className="stack" key={o.id}>
          <div className="line">
            <Flag id={o.from} />
            <strong>{name(o.from)}</strong>
            <small className="push">
              <Clock3 size={13} /> {time(o.expires - g.elapsed, lang)}
            </small>
          </div>
          <strong className="gold">
            {agreement(o.treaty, lang)}
            {o.region !== undefined ? ' · ' + title(o.region, lang) : ''}
          </strong>
          {o.treaty === 'access' && (
            <p className="note">
              {t(
                'Kabul edersen birlikleri topraklarından geçebilir.',
                'Accept to let their troops cross your territory.',
              )}
            </p>
          )}
          {o.region !== undefined && (
            <button onClick={() => focus(o.region!)}>
              <MapPin size={15} />
              {t('Bölgeyi göster', 'Show region')}
            </button>
          )}
          <div className="row">
            <button className="success" onClick={() => send({ type: 'respond', id: o.id, accept: true })}>
              <Check />
              {t('Kabul et', 'Accept')}
            </button>
            <button className="danger" onClick={() => send({ type: 'respond', id: o.id, accept: false })}>
              <X />
              {t('Reddet', 'Decline')}
            </button>
          </div>
        </div>
      ))}
    </>
  )
  const war = atWar(g, country, target),
    ally = allied(g, country, target)
  const status = own
    ? t('Ülken', 'Your country')
    : fallen
      ? t('Teslim oldu', 'Surrendered')
      : war
        ? t('Savaşta', 'At war')
        : ally
          ? t('Müttefik', 'Ally')
          : t('Barışta', 'At peace')
  const Stamp = own ? Crown : fallen ? Pennant : war ? Swords : ally ? Handshake : Bird
  const pact = g.pacts.some((pair) => pair.includes(country) && pair.includes(target))
  const passage = canPass(g, country, target)
  const blocked = ally || pact || me.master === target || g.countries[target].master === country
  const joint = friends(g, country).filter((id) => atWar(g, id, target))
  const plan = g.justifications.find((j) => j.from === country && j.to === target)
  const days = plan ? plan.ready - g.elapsed : 0
  const outgoing = g.offers.filter((o) => o.from === country && o.to === target && o.expires > g.elapsed)
  const pending = (action: Action) => outgoing.some((o) => o.treaty === action)
  const ours = (action: Action) => () => send({ type: 'diplomacy', action, target })
  const capital = nation[target].capital
  const territory = regions.filter((r) => g.provinces[r.id].owner === target)
  const claimable =
    own || fallen || war ? [] : territory.filter((r) => r.id !== capital && !g.provinces[r.id].attacker)
  const seen = g.units.filter((u) => u.owner === target).length
  const valid = Number.isSafeInteger(+amount) && +amount > 0 && +amount <= Math.min(1000000, me.money)
  const relations = (ids: string[]) => (ids.length ? ids.map(name).join(', ') : '—')
  const treaty = (action: Treaty) => {
    const Symbol = pending(action)
      ? Clock3
      : action === 'nap'
        ? Shield
        : action === 'access'
          ? Milestone
          : Handshake
    return (
      <button className={'treaty-' + action} disabled={pending(action)} onClick={ours(action)}>
        <Symbol />
        {label(action, lang)}
      </button>
    )
  }
  return (
    <div className="diplomaticDesk">
      <article className="dossier" key={target}>
        {inbox}
        <section className="dossierCover">
          <CountryOrb id={target} size={76} />
          <div className="dossierIdentity">
            <div className="dossierName">
              <h3>{name(target)}</h3>
              <ChevronDown />
              <select
                aria-label={t('Hedef ülke', 'Target country')}
                value={target}
                onChange={(e) => flash(e.target.value)}
              >
                {available.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n[lang]}
                  </option>
                ))}
              </select>
            </div>
            <strong>
              <Crown /> {g.players[target] || t('Yapay zekâ', 'AI')}
            </strong>
            <button
              className="capitalLink"
              onClick={() => focus(capital)}
              title={t('Başkente git', 'Go to capital')}
              aria-label={t('Başkente git', 'Go to capital')}
            >
              <MapPin />
              {capitalName(target) || title(capital, lang)}
            </button>
          </div>
          <strong className={'waxStamp' + (war ? ' hostile' : ally ? ' friendly' : '')}>
            <Stamp />
            {status}
          </strong>
        </section>
        {g.countries[target].master && (
          <small>
            {t('Bağlı olduğu ülke', 'Subject of')} · {name(g.countries[target].master!)}
          </small>
        )}
        {g.chronicle?.administrations?.[target] && (
          <small>{schedule.find((e) => e.id === g.chronicle?.administrations?.[target])?.[lang]}</small>
        )}
        <section className="foreignTies">
          <div className="officeLabel">
            {t('Diplomatik ilişkiler', 'Diplomatic relations')}
            {g.chronicle && !own && (
              <b> · {g.chronicle.relations[[country, target].sort().join('/')] ?? 0}</b>
            )}
          </div>
          <p>
            <b>{t('Müttefikler', 'Allies')}</b> {relations(friends(g, target))}
          </p>
          <p>
            <b>{t('Düşmanlar', 'Enemies')}</b> {relations(opponents(g, target))}
          </p>
        </section>
        <div className="officeStats">
          <span>
            <LandPlot />
            <b>{territory.length}</b>
            <small>{t('Bölge', 'Regions')}</small>
          </span>
          <span>
            <Castle />
            <b>{territory.filter((r) => r.city).length}</b>
            <small>{t('Şehir', 'Cities')}</small>
          </span>
          <span>
            <Shield />
            <b>{own || seen ? (own ? '' : '≈ ') + seen : t('Bilinmiyor', 'Unknown')}</b>
            <small>{own ? t('Kuvvet', 'Strength') : t('Görülen kuvvet', 'Observed strength')}</small>
          </span>
        </div>
        {outgoing.map((o) => (
          <small className="gold" key={o.id}>
            {agreement(o.treaty, lang)} · {t('Yanıt bekleniyor', 'Awaiting reply')} ·{' '}
            {time(o.expires - g.elapsed, lang)}
          </small>
        ))}
        {own ? (
          <section className="domesticActions">{props.children}</section>
        ) : fallen ? null : war ? (
          <>
            <div className="treatyActions">{treaty('peace')}</div>
            {concede === target ? (
              <div className="stack">
                <p>
                  {t(
                    'Teslim olursan ordun dağılır ve ülkenin kaderini rakibin belirler.',
                    'Surrender disbands your army and lets the enemy decide the fate of your country.',
                  )}
                </p>
                <div className="row">
                  <button className="danger" onClick={ours('surrender')}>
                    {t('Teslimiyeti onayla', 'Confirm surrender')}
                  </button>
                  <button onClick={() => setConcede(undefined)}>{t('Vazgeç', 'Cancel')}</button>
                </div>
              </div>
            ) : (
              <button className="danger" onClick={() => setConcede(target)}>
                <Pennant size={15} />
                {label('surrender', lang)}
              </button>
            )}
          </>
        ) : (
          <>
            {pact && (
              <small className="gold">
                {t('Saldırmazlık anlaşması yürürlükte', 'Non-aggression pact active')}
              </small>
            )}
            {passage && (
              <small className="gold">{t('Askerî geçiş iznin var', 'Military access granted')}</small>
            )}
            <section className="treatyActions">
              {!blocked && (
                <>
                  {plan ? (
                    <button className="danger" disabled={days > 0} onClick={ours('war')}>
                      <Swords />
                      {label('war', lang)}
                      {days > 0 ? ' · ' + time(days, lang) : ''}
                    </button>
                  ) : (
                    <button className="prepareWar" onClick={ours('justify')}>
                      <ScrollText size={16} />
                      {label('justify', lang)} · {time(config.justify, lang)}
                    </button>
                  )}
                  {!!joint.length && (
                    <button className="danger" onClick={ours('join')}>
                      <Swords />
                      {label('join', lang)} · {relations(joint)}
                    </button>
                  )}
                </>
              )}
              {ally
                ? me.master !== target && <button onClick={ours('leave')}>{label('leave', lang)}</button>
                : treaty('alliance')}
              {pact ? (
                <button className="danger" onClick={ours('breakNap')}>
                  {label('breakNap', lang)}
                </button>
              ) : (
                treaty('nap')
              )}
              {passage && !ally ? (
                <button onClick={ours('revokeAccess')}>{label('revokeAccess', lang)}</button>
              ) : (
                !passage && treaty('access')
              )}
            </section>
            <div className="row treatyExchange">
              <input
                type="number"
                inputMode="numeric"
                aria-label={t('Gönderilecek tutar', 'Transfer amount')}
                value={amount}
                min={1}
                max={Math.min(1000000, me.money)}
                onChange={(e) => setAmount(e.target.value)}
                style={{ width: 86, minWidth: 0 }}
              />
              <button
                disabled={!valid}
                onClick={() => send({ type: 'diplomacy', action: 'money', target, amount: +amount })}
              >
                <Coins size={15} />
                {label('money', lang)}
              </button>
            </div>
            {territory.length > 1 && !!claimable.length && (
              <div className="row treatyExchange">
                <select
                  aria-label={t('Talep edilen bölge', 'Claim region')}
                  value={claimable.some((r) => r.id === selected) ? selected : ''}
                  style={{ minWidth: 0, flex: 1 }}
                  onChange={(e) => {
                    select(+e.target.value)
                    focus(+e.target.value)
                  }}
                >
                  <option disabled value="">
                    {t('Bölge seç', 'Select region')}
                  </option>
                  <ClaimOptions rows={claimable} lang={lang} />
                </select>
                <button
                  disabled={pending('demand') || !claimable.some((r) => r.id === selected)}
                  onClick={() => send({ type: 'diplomacy', action: 'demand', target, region: selected })}
                >
                  <Pennant />
                  {label('demand', lang)}
                </button>
              </div>
            )}
          </>
        )}
      </article>
      <section className="foreignRoster">
        <label>
          <Search />
          <input
            type="search"
            aria-label={t('Ülke ara', 'Find a nation')}
            placeholder={t('Ülke ara…', 'Find a nation…')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <div className="dispatchList">
          {!roster.length && <p>{t('Ülke bulunamadı.', 'No nations found.')}</p>}
          {roster.map((n) => {
            const fighting = rivals.has(n.id)
            const partner = allies.has(n.id)
            const Icon = n.id === country ? Crown : fighting ? Swords : partner ? Handshake : Bird
            const relation =
              n.id === country
                ? t('Ülken', 'Your country')
                : fighting
                  ? t('Savaşta', 'At war')
                  : partner
                    ? t('Müttefik', 'Ally')
                    : t('Barışta', 'At peace')
            return (
              <button key={n.id} aria-pressed={target === n.id} onClick={() => flash(n.id)}>
                <CountryOrb id={n.id} size={25} />
                {n[lang]}
                <Icon aria-label={relation} className={fighting ? 'hostile' : partner ? 'friendly' : ''} />
              </button>
            )
          })}
        </div>
      </section>
    </div>
  )
}

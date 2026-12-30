import { useState, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowLeft,
  Crown,
  Globe2,
  KeyRound,
  RadioTower,
  MapPinned,
  Minus,
  Plus,
  RefreshCw,
  Search,
  UsersRound,
  X,
} from 'lucide-react'
import { allNations, capitalName, nation, nations, regions, registry, world } from './atlas'
import { config } from './balance'
import { fronts1941, type Scenario } from './calendar'
import { CountryOrb } from './CountryOrb'
import type { Difficulty, Nation } from './contract'
import { label, tr } from './labels'
import type { Lang } from './panels'
import { date, type RoomInfo } from './protocol'
import { socket, useStore } from './store'
import './NationPicker.css'

type Props = {
  country: string
  title: string
  scenario?: Scenario
  room?: RoomInfo
  server: string
  hosting: boolean
  invited: boolean
  disabled: boolean
  theatre: ReactNode
  mapPick: boolean
  setMapPick: (on: boolean) => void
  zoom: (by: number) => void
  pick: (id: string) => void
  close: () => void
  create: () => void
  privateRoom: () => void
  selectRoom: (room: RoomInfo) => void
  clearRoom: () => void
  enter: () => void
  solo?: () => void
  difficulty: Difficulty
  setDifficulty: (value: Difficulty) => void
}

// These describe the starting atlas, never a claim about a running room's government.
const regimes: [string, string, string, string][] = [
  ['empire', 'İmparatorluk', 'Empire', 'japan ethiopia'],
  ['fascist', 'Faşist', 'Fascist', 'italy rsi'],
  ['reich', 'Diktatörlük', 'Dictatorship', 'germany dominican nationalists'],
  ['socialist', 'Sosyalist', 'Socialist', 'ussr mongolia tannutuva'],
  [
    'democracy',
    'Demokratik',
    'Democratic',
    'usa uk france spain czechoslovakia switzerland belgium netherlands luxembourg denmark norway sweden finland iceland ireland canada australia newzealand costarica',
  ],
  [
    'crown',
    'Krallık',
    'Kingdom',
    'yugoslavia romania hungary bulgaria greece albania siam iraq afghanistan nepal bhutan saudi yemen egypt',
  ],
  [
    'state',
    'Otoriter',
    'Authoritarian',
    'turkey poland portugal austria china estonia latvia lithuania vichy',
  ],
  [
    'republic',
    'Cumhuriyet',
    'Republic',
    'mexico cuba haiti guatemala honduras elsalvador nicaragua panama colombia venezuela ecuador peru brazil bolivia paraguay chile argentina uruguay liberia sanmarino indonesia vietnam',
  ],
  ['crown', 'Monarşi', 'Monarchy', 'monaco liechtenstein iran oman vatican andorra'],
  ['mandate', 'Bağlı devlet', 'Dependency', 'manchukuo bohemia croatia slovakia'],
]
const government = new Map(
  regimes.flatMap(([tone, tr, en, ids]) => ids.split(' ').map((id) => [id, { tone, tr, en }] as const)),
)
function role(n: Nation, lang: Lang) {
  const g = government.get(n.id)
  if (g) return <small data-ink={g.tone}>{g[lang]}</small>
  if (n.subjectOf) return <small data-ink="mandate">{tr(lang)('Bağlı bölge', 'Dependency')}</small>
  return <small>{capitalName(n.id) || n[lang]}</small>
}
const sizes: Record<string, number> = {}
for (const r of regions) if (r.home) sizes[r.home] = (sizes[r.home] ?? 0) + 1
const preferred = (
  world
    ? 'usa uk france japan italy china india poland spain turkey canada czechoslovakia germany ussr'
    : 'turkey germany france uk italy ussr poland czechoslovakia spain'
).split(' ')
function folded(value: string) {
  return value.toLowerCase().replaceAll('ı', 'i').normalize('NFD').replace(/\p{M}/gu, '')
}

export function NationPicker(props: Props) {
  const {
    country,
    scenario,
    room,
    server,
    theatre,
    mapPick,
    setMapPick,
    zoom,
    pick,
    solo,
    hosting,
    invited,
  } = props
  const { lang, rooms, joining } = useStore()
  const t = tr(lang)
  const [query, search] = useState('')
  const [order, sort] = useState('recommended')
  const selected = nation[country]
  const full = !!room && (room.count >= config.players || !room.free.includes(country))
  const list = room?.scenario
    ? allNations
    : room
      ? registry.filter((n) => nations.includes(n) || room.free.includes(n.id))
      : nations
  const needle = folded(query.trim())
  const matches = list
    .filter((n) => !hosting || !scenario || Object.hasOwn(fronts1941, n.id))
    .filter((n) => !needle || folded([n.tr, n.en, capitalName(n.id)].join(' ')).includes(needle))
  const rank = (id: string) => {
    const index = preferred.indexOf(id)
    return index < 0 ? preferred.length : index
  }
  matches.sort((a, b) => {
    if (order === 'name') return a[lang].localeCompare(b[lang], lang)
    if (order === 'capital') return (capitalName(a.id) || '').localeCompare(capitalName(b.id) || '', lang)
    return (
      Number(!!room && !room.free.includes(a.id)) - Number(!!room && !room.free.includes(b.id)) ||
      rank(a.id) - rank(b.id)
    )
  })
  const clearSearch = () => search('')
  const active = matches.some((n) => n.id === country)
  const mapName = world ? t('Dünya', 'World') : t('Avrupa', 'Europe')
  const openGrid = () => {
    clearSearch()
    setMapPick(false)
  }
  const army = fronts1941[country as keyof typeof fronts1941]
  const browse = t('Haritadan seç', 'Pick on map')
  if (mapPick)
    return (
      <>
        <button className="nationReturn" onClick={openGrid}>
          <ArrowLeft /> <CountryOrb id={country} size={32} /> {selected[lang]}
        </button>
        <div className="pickZoom stack nationZoom">
          <button aria-label={t('Yakınlaştır', 'Zoom in')} onClick={() => zoom(1.4)}>
            <Plus />
          </button>
          <button aria-label={t('Uzaklaştır', 'Zoom out')} onClick={() => zoom(1 / 1.4)}>
            <Minus />
          </button>
        </div>
      </>
    )
  return (
    <aside className="picker nationPicker" lang={lang}>
      <header>
        <span className="nationMedal">
          <Crown />
        </span>
        <div>
          <h2>{props.title}</h2>
          <small>
            {mapName} ・ {date(room?.elapsed || 0, lang, scenario)}
          </small>
        </div>
        <button
          className="nationBrowse"
          onClick={() => {
            clearSearch()
            setMapPick(true)
          }}
          title={browse}
          aria-label={browse}
        >
          <MapPinned />
          <span>{browse}</span>
        </button>
        <button onClick={props.close}>
          <ArrowLeft />
          {t('Geri', 'Back')}
        </button>
      </header>
      <section className="nationList">
        <div className="nationFilters">
          <label>
            <Search />
            <input
              type="search"
              aria-label={t('Ülke ara', 'Find a country')}
              placeholder={t('Ülke ara…', 'Find a nation…')}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <select aria-label={t('Sırala', 'Sort by')} value={order} onChange={(e) => sort(e.target.value)}>
            <option value="recommended">{t('Önerilen', 'Recommended')}</option>
            <option value="name">{t('Ülke adı', 'Nation')} A–Z</option>
            <option value="capital">{t('Başkent', 'Capital')} A–Z</option>
          </select>
        </div>
        <div className="nations" key={order + query}>
          {matches.map((n) => {
            const taken = !!room && !room.free.includes(n.id)
            return (
              <button
                key={n.id}
                style={{ '--accent': n.color } as CSSProperties}
                className={n.id === country ? 'active' : ''}
                aria-pressed={n.id === country}
                title={[n[lang], capitalName(n.id)].filter(Boolean).join(' · ')}
                aria-label={n[lang]}
                disabled={taken}
                onClick={() => pick(n.id)}
              >
                <CountryOrb id={n.id} size={36} />
                <span>
                  <b>{n[lang]}</b>
                  {room ? <small>{taken ? t('Dolu', 'Taken') : t('Boş', 'Available')}</small> : role(n, lang)}
                </span>
              </button>
            )
          })}
        </div>
      </section>
      <section className="nationBrief">
        {active ? (
          <>
            <div className="nationIdentity">
              <div className="nationPortrait">
                <CountryOrb id={country} size={128} />
              </div>
              <div>
                <h3>{selected[lang]}</h3>
                {room ? (
                  <small>{full ? t('Dolu', 'Taken') : t('Boş', 'Available')}</small>
                ) : (
                  role(selected, lang)
                )}
              </div>
            </div>
            <div className="nationFacts">
              {capitalName(country) && (
                <span>
                  {t('Başkent', 'Capital')}
                  <b>{capitalName(country)}</b>
                </span>
              )}
              {!invited && (
                <span>
                  {scenario ? t('Kara birliği', 'Ground units') : t('Bölge', 'Regions')}
                  <b>{scenario ? army : sizes[country]}</b>
                </span>
              )}
              {server && (
                <span>
                  {t('Sunucu', 'Server')}
                  <b>{server}</b>
                </span>
              )}
            </div>
            {invited && (
              <p>
                {t(
                  'Birlikte yönetmek için boş bir ülkeyle katıl ve arkadaşının davetini kabul et.',
                  'To co-command, join as a free country and accept your friend’s invitation.',
                )}
              </p>
            )}
            <div className="nationActions">
              <button className="gold" disabled={props.disabled || full} onClick={props.enter}>
                <Globe2 />
                {joining ? t('Katılıyor…', 'Joining…') : t('Sefere Başla', 'Start campaign')}
              </button>
              {solo && (
                <div>
                  <button disabled={props.disabled} onClick={solo}>
                    {t('Tek oyunculu', 'Play solo')}
                  </button>
                  <select
                    aria-label={t('Tek oyunculu zorluk', 'Solo difficulty')}
                    value={props.difficulty}
                    onChange={(e) => props.setDifficulty(e.target.value as Difficulty)}
                  >
                    {['easy', 'normal', 'hard'].map((d) => (
                      <option value={d} key={d}>
                        {label(d, lang)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="nationPending">
            <Crown />
            <strong>
              {matches.length
                ? t('Bir ülke seç', 'Select a nation')
                : t('Ülke bulunamadı', 'No nations found')}
            </strong>
            {needle && <button onClick={clearSearch}>{t('Aramayı temizle', 'Clear search')}</button>}
          </div>
        )}
      </section>
      <section className="nationServers">
        <h3>
          <UsersRound />
          {t('Sunucular', 'Servers')}
          <button onClick={() => socket.emit('rooms')} aria-label={t('Yenile', 'Refresh')}>
            <RefreshCw />
          </button>
        </h3>
        <div className="nationRooms">
          {rooms.map((r) => (
            <button
              key={r.code}
              title={r.name}
              aria-pressed={room?.code === r.code}
              disabled={r.count >= config.players || !r.free.length}
              onClick={() => {
                clearSearch()
                props.selectRoom(r)
              }}
            >
              <span>
                <b>{r.name}</b>
                <small>{date(r.elapsed, lang, r.scenario)}</small>
              </span>
              <strong>
                {r.count}/{config.players}
              </strong>
            </button>
          ))}
          {!rooms.length && (
            <div className="nationVacant">
              <RadioTower />
              <p>
                {t(
                  'Henüz açık sunucu yok. İlk seferi sen başlat.',
                  'No public rooms yet. Start the first campaign.',
                )}
              </p>
            </div>
          )}
        </div>
        <button className="nationInvite" onClick={props.privateRoom}>
          <KeyRound />
          {t('Davet koduyla katıl', 'Join by code')}
        </button>
        <button className="nationCreate" onClick={props.create}>
          <Plus />
          {t('Sunucu oluştur', 'Create server')}
        </button>
        {theatre || (
          <button
            onClick={() => {
              clearSearch()
              props.clearRoom()
            }}
          >
            <X />
            {t('Seçimi sıfırla', 'Reset lobby')}
          </button>
        )}
      </section>
    </aside>
  )
}

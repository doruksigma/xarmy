import { owners1941 } from './occupation1941'
import { config } from './balance'
import { operations, type OperationCode } from './operation-list'
import { useEffect, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import {
  ArrowLeft,
  ChevronsRight,
  ChevronLeft,
  ChevronRight,
  Globe2,
  GraduationCap,
  Shield,
  Swords,
  KeyRound,
  LockKeyhole,
  Plus,
  Play,
  RefreshCw,
  Server,
  Signal,
  UsersRound,
  Zap,
} from 'lucide-react'
import Scene from './Scene'
import { useGraphicsReady } from './graphics'
import type { Slot, SaveCard } from './site-client'
import { Brand, Dialog, Flag, Icon, Leaderboard, Profile, SettingsView, Utilities } from './Base'
import { expandForPlay } from './Display'
import { join as joinMatch, resumeLocal, site, socket, toast, useStore } from './store'
import './theatres.css'
import { world, nation, nations, regions } from './atlas'
import { label, tr } from './labels'
import { fronts1941, type Scenario } from './calendar'
import { date, type RoomInfo } from './protocol'
import { NationPicker } from './NationPicker'
import type { Difficulty, SceneProps } from './contract'

type Screen =
  | 'operations'
  | 'east'
  | 'home'
  | 'select'
  | 'rooms'
  | 'private'
  | 'create'
  | 'settings'
  | 'profile'
  | 'rank'
type JoinInput = {
  scenario?: Scenario
  mission?: 'THRACE' | OperationCode
  solo?: boolean
  country: string
  soloDifficulty?: Difficulty
  create?: { scenario?: Scenario; training?: boolean; name: string; difficulty: Difficulty; private: boolean }
  code?: string
  password?: string
}
function Saved({ card }: { card: SaveCard }) {
  const lang = useStore((s) => s.lang)
  const t = tr(lang)
  const time = new Date(card.updated).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', {
    dateStyle: 'short',
    timeStyle: 'short',
  })
  return (
    <span className="savedInfo">
      <b>
        {nation[card.country][lang]} ·{' '}
        {date(card.elapsed, lang, card.code === 'EAST' ? 'barbarossa' : undefined)} ·{' '}
        {label(card.difficulty, lang)}
      </b>
      <small>
        {card.recovered ? t('Yedek', 'Backup') : t('Bu cihaz ve tarayıcı', 'This device and browser')} ·{' '}
        {time}
      </small>
    </span>
  )
}
export default function Menu() {
  const { lang, connected, rooms, ping, quality, joining, profile, slots, temporary } = useStore(
    useShallow((s) => ({
      lang: s.lang,
      connected: s.connected,
      rooms: s.rooms,
      ping: s.ping,
      quality: s.quality,
      joining: s.joining,
      profile: s.profile,
      slots: s.slots,
      temporary: s.temporary,
    })),
  )
  const ready = useGraphicsReady()
  const disabled = !ready || joining || !connected || (!!site && !slots)
  const [scenario, changeScenario] = useState<Scenario>()
  const east = slots?.find((c) => c.code === 'EAST')
  const solo = slots?.find((card) => card.code === 'SOLO')
  const [replace, confirm] = useState<{ card: SaveCard; input: JoinInput }>()
  const searchParams = new URLSearchParams(location.search)
  const [screen, show] = useState<Screen>(
      ['select', 'create', 'rooms', 'private'].includes(searchParams.get('page') ?? '')
        ? (searchParams.get('page') as Screen)
        : 'home',
    ),
    [featured, feature] = useState(0)
  const [country, choose] = useState('turkey'),
    [mapPick, setMapPick] = useState(false),
    [code, invite] = useState(''),
    [password, protect] = useState('')
  const [roomName, rename] = useState(''),
    [hidden, hide] = useState(false),
    [difficulty, diff] = useState<Difficulty>('normal'),
    [soloDifficulty, setSoloDifficulty] = useState<Difficulty>('easy')
  const [focus, move] = useState<SceneProps['focus']>(),
    [create, newRoom] = useState(false)
  const [zoom, scale] = useState<SceneProps['zoom']>()
  const t = tr(lang),
    hero = nations[featured],
    select = screen === 'select',
    canPlaySolo = import.meta.env.MODE === 'site' && !code && !create,
    room = rooms.find((r) => r.code === code)
  const previewOwners = select && (room?.scenario ?? scenario) === 'barbarossa' ? owners1941 : undefined
  const theatre = (
    <div className="theatre" role="group" aria-label={t('Sefer haritası', 'Theatre')}>
      {[false, true].map((w) => (
        <button
          type="button"
          key={String(w)}
          aria-pressed={w === world}
          onClick={() => {
            if (world === w) return
            const url = new URL(world ? '../index.html' : 'world/index.html', location.href)
            url.searchParams.set('page', screen)
            location.assign(url)
          }}
        >
          {w ? <Globe2 /> : <Shield />}
          {w ? t('Dünya', 'World') : t('Avrupa', 'Europe')} <span>1936</span>
        </button>
      ))}
    </div>
  )
  const close = () => show('home')
  // The map switch carries a one-time screen hint. Later exits must show the save cards.
  useEffect(() => {
    const url = new URL(location.href)
    if (url.searchParams.has('page')) {
      url.searchParams.delete('page')
      history.replaceState(history.state, '', url)
    }
  }, [])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (replace) confirm(undefined)
        else if (mapPick) setMapPick(false)
        else close()
      }
    }
    window.addEventListener('keydown', key)
    function refresh() {
      if (site && !document.hidden) void site.refreshSaves()
    }
    document.addEventListener('visibilitychange', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('keydown', key)
    }
  }, [replace, mapPick])
  function pick(id: string, center = false) {
    if (!id || (create && scenario && !Object.hasOwn(fronts1941, id))) return
    if (room && !room.free.includes(id)) return toast(t('Ülke dolu', 'Country taken'))
    choose(id)
    setMapPick(false)
    if (center)
      move({ ...regions[nation[id].capital], zoom: Math.max(10, innerWidth / 55), key: performance.now() })
  }
  function start(dest: Screen) {
    choose(hero.id)
    changeScenario(undefined)
    setMapPick(false)
    invite('')
    protect('')
    hide(false)
    newRoom(false)
    move(undefined)
    scale(undefined)
    if (dest === 'rooms' || dest === 'select') socket.emit('rooms')
    show(dest)
  }
  function selectRoom(target: RoomInfo) {
    start(target.locked ? 'private' : 'select')
    invite(target.code)
    const preferred = screen === 'select' ? country : hero.id
    choose(target.free.includes(preferred) ? preferred : target.free[0])
  }
  function resume(code: Slot) {
    if (disabled) return
    expandForPlay(lang)
    resumeLocal(code)
  }
  function join(input: JoinInput, overwrite = false) {
    if (disabled) return
    const slot =
      input.mission ??
      (input.solo ? (input.scenario ? 'EAST' : 'SOLO') : input.create?.training ? 'TRAIN' : undefined)
    const card = slots?.find((s) => s.code === slot)
    if (card && !overwrite) return confirm({ card, input })
    confirm(undefined)
    expandForPlay(lang)
    joinMatch(input)
  }
  function enter() {
    join({
      country,
      ...(create
        ? {
            create: {
              scenario,
              name: roomName.trim() || profile.name.slice(0, 20) + (scenario ? ' 1941' : ' 1936'),
              difficulty,
              private: hidden,
            },
            password: hidden ? password : undefined,
          }
        : code
          ? { code, password }
          : {}),
    })
  }
  const names = {
    home: '',
    operations: t('Özel Operasyonlar', 'Special Operations'),
    east: t('Barbarossa Harekâtı', 'Operation Barbarossa'),
    select: t('Ülkeni seç', 'Choose a country'),
    private: t('Özel Oda', 'Private room'),
    create: t('Sunucu oluştur', 'Create server'),
    rooms: t('Sunucu listesi', 'Server list'),
    profile: t('Profil', 'Profile'),
    rank: t('Liderlik tablosu', 'Leaderboard'),
    settings: t('Ayarlar', 'Settings'),
  }
  return (
    <>
      {replace && (
        <Dialog title={t('Bu yuvada bir kayıt var', 'Saved game found')} close={() => confirm(undefined)}>
          <div className="line">
            <Flag id={replace.card.country} />
            <Saved card={replace.card} />
          </div>
          <p className="note">
            {t(
              'Yeni oyun bu tarayıcıdaki mevcut kaydın yerini alacak.',
              'Starting a new game replaces this save in this browser.',
            )}
          </p>
          <button className="gold" disabled={disabled} onClick={() => resume(replace.card.code)}>
            {t('Devam et', 'Resume')}
          </button>
          <button disabled={disabled} onClick={() => join(replace.input, true)}>
            {t('Yeni oyun başlat', 'Start new game')}
          </button>
          <button onClick={() => confirm(undefined)}>{t('Vazgeç', 'Cancel')}</button>
        </Dialog>
      )}
      <Scene
        mode={select ? 'select' : 'menu'}
        country={select ? country : hero.id}
        lang={lang}
        quality={quality}
        layer="political"
        previewOwners={previewOwners}
        onRegion={(id) => pick(previewOwners?.[id] ?? regions[id].home)}
        onCancel={() => {}}
        onUnit={() => {}}
        onCommander={() => {}}
        focus={focus}
        zoom={zoom}
      />
      {!select && (
        <>
          <div className="curtain" />
          <div className="home">
            <Brand />
            <div className="playOptions">
              {theatre}
              {temporary && (
                <div role="status" className="localAlert">
                  {t('Kalıcı depolama kapalı. Kayıtlar geçici.', 'Storage unavailable. Saves are temporary.')}
                </div>
              )}
              {solo && (
                <button
                  className="resumeCard"
                  disabled={disabled}
                  onClick={() => resume('SOLO')}
                  aria-label={t('Sefere devam et', 'Continue campaign')}
                >
                  <Flag id={solo.country} />
                  <span>
                    {t('Sefere devam et', 'Continue campaign')}
                    <Saved card={solo} />
                  </span>
                  <ChevronRight className="push" />
                </button>
              )}
              <button className="gold launch" onClick={() => start('select')}>
                <Play fill="currentColor" />
                {t('Oyuna Katıl', 'Play Online')}
                <ChevronsRight className="push" />
              </button>
              <div className="secondary">
                <button
                  onClick={() =>
                    join({
                      country: hero.id,
                      ...(import.meta.env.MODE === 'site' ? { solo: true, soloDifficulty } : {}),
                    })
                  }
                  disabled={disabled}
                >
                  <Zap />
                  {t('Hızlı Oyun', 'Quick Play')}
                </button>
                <button onClick={() => start('rooms')}>
                  <Server />
                  {t('Sunucu Listesi', 'Server List')}
                </button>
                <button onClick={() => start('create')}>
                  <Plus />
                  {t('Sunucu Oluştur', 'Create Server')}
                </button>
                <button onClick={() => start('private')}>
                  <LockKeyhole />
                  {t('Özel Oda', 'Private Room')}
                </button>
              </div>
              {!world && (
                <>
                  <button
                    className={site ? 'specialOperations' : 'operationEast'}
                    onClick={() => start(site ? 'operations' : 'east')}
                  >
                    <Swords /> {site ? names.operations : names.east}
                    <strong className="push">{site ? operations.length + 2 : 1941}</strong>
                  </button>
                  <div className="practice">
                    <button
                      className="train"
                      disabled={disabled}
                      onClick={() =>
                        join({
                          country: 'turkey',
                          create: { name: 'Academy', difficulty: 'easy', private: true, training: true },
                        })
                      }
                    >
                      <GraduationCap />
                      {t('Eğitim', 'Training')}
                      {<ChevronRight className="push" />}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
          <Utilities show={show} />
          <footer className="network">
            <i className={connected ? 'up' : ''} />
            {connected ? t('Çevrimiçi', 'Online') : t('Bağlanıyor', 'Connecting')}
            <b /> <Signal />
            {ping} ms
          </footer>
          <div className="showcase">
            <Icon
              label={t('Önceki ülke', 'Previous country')}
              click={() => feature((featured - 1 + nations.length) % nations.length)}
            >
              <ChevronLeft />
            </Icon>
            <button onClick={() => start('select')}>
              <Flag id={hero.id} />
              <span>
                <small>{t('Seçili ülke', 'Selected country')}</small>
                {hero[lang]}
              </span>
            </button>
            <Icon
              label={t('Sonraki ülke', 'Next country')}
              click={() => feature((featured + 1) % nations.length)}
            >
              <ChevronRight />
            </Icon>
          </div>
        </>
      )}
      {select ? (
        <NationPicker
          country={country}
          title={names.select}
          scenario={room?.scenario ?? scenario}
          room={room}
          server={room?.name || code || (create ? roomName || names.create : '')}
          mapPick={mapPick}
          setMapPick={setMapPick}
          zoom={(by) => scale({ key: performance.now(), by })}
          pick={(id) => pick(id, true)}
          close={close}
          create={() => start('create')}
          privateRoom={() => start('private')}
          selectRoom={selectRoom}
          clearRoom={() => start('select')}
          theatre={!code && !create && theatre}
          disabled={disabled}
          enter={enter}
          solo={canPlaySolo ? () => join({ country, solo: true, soloDifficulty }) : undefined}
          difficulty={soloDifficulty}
          setDifficulty={setSoloDifficulty}
          hosting={create}
          invited={!!code}
        />
      ) : (
        screen !== 'home' &&
        !replace && (
          <Dialog title={names[screen]} close={close} wide={screen === 'rooms' || screen === 'operations'}>
            {screen === 'operations' ? (
              <div className="operationGrid">
                {[
                  {
                    code: 'EAST' as const,
                    country: 'germany',
                    name: names.east,
                    goal: t(
                      '22 Haziran 1941 · Almanya veya Sovyetler Birliği ile Doğu Cephesi’nde savaş.',
                      '22 June 1941 · Fight on the Eastern Front as Germany or the Soviet Union.',
                    ),
                    kind: 'east',
                    seconds: 0,
                  },
                  {
                    code: 'THRACE' as const,
                    country: 'turkey',
                    name: t('Trakya Hattı', 'Thrace Line'),
                    goal: t(
                      'Edirne’yi savun. İstanbul ile kara bağlantısını açık tut.',
                      'Defend Edirne. Keep the land route to Istanbul open.',
                    ),
                    kind: 'hold',
                    seconds: 360,
                  },
                  ...operations.map((o) => ({
                    code: o.code,
                    country: o.country,
                    name: o[lang],
                    goal: o.goal[lang],
                    kind: o.kind,
                    seconds: o.prep + o.duration,
                  })),
                ].map(({ code, country, name, goal, kind, seconds }, i) => (
                  <button
                    className={
                      'opCard ' + (code === 'EAST' ? 'operationEast' : code === 'THRACE' ? 'mission' : '')
                    }
                    data-code={code}
                    data-kind={kind}
                    key={code}
                    disabled={disabled}
                    aria-label={name}
                    onClick={() => {
                      if (code === 'EAST') show('east')
                      else join({ country, solo: true, soloDifficulty: 'easy', mission: code })
                    }}
                  >
                    <span className="opTag">
                      {String(i + 1).padStart(2, '0')}
                      {kind === 'hold' ? <Shield /> : <Swords />}
                      {kind === 'east'
                        ? t('Sefer', 'Campaign')
                        : kind === 'hold'
                          ? t('Savunma', 'Defend')
                          : t('Taarruz', 'Offensive')}
                      {slots?.some((c) => c.code === code) && <b>{t('Kayıtlı', 'Saved')}</b>}
                      <time>
                        {seconds
                          ? Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
                          : '1941'}
                      </time>
                    </span>
                    <strong>
                      <Flag id={country} />
                      {name}
                    </strong>
                    <small>{goal}</small>
                  </button>
                ))}
              </div>
            ) : screen === 'east' ? (
              <>
                {site && (
                  <button className="opBack" onClick={() => show('operations')}>
                    <ArrowLeft />
                    {names.operations}
                  </button>
                )}
                <div className="line">
                  <strong>{date(0, lang, 'barbarossa')}</strong> · {t('Doğu Cephesi', 'Eastern Front')}
                </div>
                <div className="note">
                  {t(
                    'Almanya ve Sovyetler Birliği savaşta. Kara birliklerin sınırda, ilk atışa 20 saniye var.',
                    'Germany and the Soviet Union are at war. Ground forces start at the front with 20 seconds to prepare.',
                  )}
                </div>
                {site && (
                  <>
                    {east && (
                      <button className="gold" disabled={disabled} onClick={() => resume('EAST')}>
                        {t('Devam et', 'Resume')} <Saved card={east} />
                      </button>
                    )}
                    <label>
                      {t('Tek oyunculu', 'Solo')}
                      <select
                        value={soloDifficulty}
                        onChange={(e) => setSoloDifficulty(e.target.value as Difficulty)}
                      >
                        {['easy', 'normal', 'hard'].map((d) => (
                          <option key={d} value={d}>
                            {label(d, lang)}
                          </option>
                        ))}
                      </select>
                    </label>
                    {Object.entries(fronts1941).map(([id, n]) => (
                      <button
                        className="eastSide"
                        key={id}
                        disabled={disabled}
                        onClick={() =>
                          join({ country: id, solo: true, scenario: 'barbarossa', soloDifficulty })
                        }
                      >
                        <Flag id={id} />
                        {nation[id][lang]}{' '}
                        <small className="push">
                          {n} {t('kara birliği', 'ground units')}
                        </small>
                      </button>
                    ))}
                  </>
                )}
                <button
                  className="gold"
                  onClick={() => {
                    start('create')
                    changeScenario('barbarossa')
                    choose('germany')
                  }}
                >
                  <Server /> {t('1941 sunucusu oluştur', 'Create 1941 server')}
                </button>
              </>
            ) : screen === 'profile' ? (
              <Profile />
            ) : screen === 'rank' ? (
              <Leaderboard />
            ) : screen === 'settings' ? (
              <SettingsView />
            ) : screen === 'rooms' ? (
              <>
                <div className="line note">
                  <Globe2 />
                  {rooms.length} {t('açık sunucu', 'public servers')}
                  <Icon click={() => socket.emit('rooms')} label={t('Yenile', 'Refresh')}>
                    <RefreshCw />
                  </Icon>
                </div>
                {rooms.map((r) => (
                  <div className="server" key={r.code}>
                    <div className="line">
                      <strong>{r.name}</strong>
                      <small>{date(r.elapsed, lang, r.scenario)}</small>
                      <button
                        className="gold push"
                        disabled={!r.free.length || r.count >= config.players}
                        onClick={() => selectRoom(r)}
                      >
                        {t('Katıl', 'Join')}
                      </button>
                    </div>
                    <div className="line note">
                      <UsersRound />
                      {r.count}/30 <Signal />
                      {ping} ms　{label(r.difficulty, lang)}
                    </div>
                    <details>
                      <summary>
                        {t('Boş ülkeler', 'Available')} ({r.free.length})
                      </summary>
                      {r.free.map((c) => nation[c][lang]).join(', ')}
                    </details>
                  </div>
                ))}
                {!rooms.length && (
                  <p>
                    {t(
                      'Henüz açık sunucu yok. İlk seferi sen başlat.',
                      'No public rooms yet. Start the first campaign.',
                    )}
                  </p>
                )}
                <button onClick={() => start('create')}>
                  <Plus />
                  {names.create}
                </button>
              </>
            ) : (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault()
                  newRoom(screen === 'create')
                  show('select')
                }}
              >
                {screen === 'private' ? (
                  <label>
                    <KeyRound />
                    {t('Davet kodu', 'Invite code')}
                    <input
                      required
                      pattern="[0-9A-F]{6}"
                      maxLength={6}
                      placeholder="A4B3CF"
                      value={code}
                      onChange={(e) => invite(e.target.value.trim().toUpperCase())}
                    />
                  </label>
                ) : (
                  <>
                    {theatre}
                    <label>
                      {t('Senaryo', 'Scenario')}
                      <select
                        value={scenario ?? ''}
                        onChange={(e) => {
                          changeScenario(e.target.value ? 'barbarossa' : undefined)
                          choose(e.target.value ? 'germany' : hero.id)
                        }}
                      >
                        <option value="">1936 · {world ? t('Dünya', 'World') : t('Avrupa', 'Europe')}</option>
                        {!world && <option value="barbarossa">1941 · Barbarossa</option>}
                      </select>
                    </label>
                    <label>
                      {t('Sunucu adı', 'Server name')}
                      <input
                        value={roomName}
                        onChange={(e) => rename(e.target.value)}
                        maxLength={28}
                        placeholder={profile.name.slice(0, 20) + (scenario ? ' 1941' : ' 1936')}
                      />
                    </label>
                    <label>
                      {t('Yapay zekâ', 'AI difficulty')}
                      <select value={difficulty} onChange={(e) => diff(e.target.value as Difficulty)}>
                        {['easy', 'normal', 'hard'].map((d) => (
                          <option key={d} value={d}>
                            {label(d, lang)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <input type="checkbox" checked={hidden} onChange={(e) => hide(e.target.checked)} />
                      {t('Sadece davet koduyla', 'Invite only')}
                    </label>
                  </>
                )}
                {(screen === 'private' || hidden) && (
                  <label>
                    {t('Şifre (isteğe bağlı)', 'Password (optional)')}
                    <input
                      type="password"
                      maxLength={48}
                      value={password}
                      onChange={(e) => protect(e.target.value)}
                    />
                  </label>
                )}
                <button className="gold">
                  {names.select}
                  <ChevronRight />
                </button>
                {screen === 'private' && (
                  <button
                    type="button"
                    onClick={() => {
                      start('create')
                      hide(true)
                    }}
                  >
                    {t('Özel sunucu oluştur', 'Create private room')}
                  </button>
                )}
              </form>
            )}
          </Dialog>
        )
      )}
    </>
  )
}

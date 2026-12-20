import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  ChevronsRight,
  ChevronLeft,
  ChevronRight,
  Globe2,
  GraduationCap,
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
import { Brand, Dialog, Flag, Icon, Leaderboard, Profile, SettingsView, Utilities } from './Base'
import { expandForPlay } from './Display'
import { join as joinMatch, socket, toast, useStore } from './store'
import { nation, nations, regions } from './atlas'
import { label, tr } from './labels'
import { date } from './protocol'
import type { Difficulty, SceneProps } from './contract'

type Screen = 'home' | 'select' | 'rooms' | 'private' | 'create' | 'settings' | 'profile' | 'rank'
export default function Menu() {
  const { lang, connected, rooms, ping, quality, joining, profile } = useStore()
  const [screen, show] = useState<Screen>('home'),
    [featured, feature] = useState(0)
  const [country, choose] = useState('turkey'),
    [query, search] = useState(''),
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
  const close = () => show('home')
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  function pick(id: string, center = false) {
    if (!id) return
    if (room && !room.free.includes(id)) return toast(t('Ülke dolu', 'Country taken'))
    choose(id)
    if (center)
      move({ ...regions[nation[id].capital], zoom: Math.max(10, innerWidth / 55), key: performance.now() })
  }
  function start(dest: Screen) {
    choose(hero.id)
    search('')
    invite('')
    protect('')
    hide(false)
    newRoom(false)
    move(undefined)
    scale(undefined)
    if (dest === 'rooms') socket.emit('rooms')
    show(dest)
  }
  function join(input: Parameters<typeof joinMatch>[0]) {
    expandForPlay(lang)
    joinMatch(input)
  }
  function enter() {
    join({
      country,
      ...(create
        ? {
            create: {
              name: roomName.trim() || profile.name.slice(0, 20) + ' 1936',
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
      <Scene
        mode={select ? 'select' : 'menu'}
        country={select ? country : hero.id}
        lang={lang}
        quality={quality}
        layer="political"
        onRegion={(id) => pick(regions[id].home)}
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
                  disabled={joining || !connected}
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
              <button
                className="train"
                disabled={joining || !connected}
                onClick={() =>
                  join({
                    country: 'turkey',
                    create: { name: 'Academy', difficulty: 'easy', private: true, training: true },
                  })
                }
              >
                <GraduationCap />
                {t('Eğitim', 'Training')}
                <ChevronRight className="push" />
              </button>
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
        <>
          <aside className="glass picker stack">
            <div className="line">
              <Icon label={t('Geri', 'Back')} click={close}>
                <ArrowLeft />
              </Icon>
              <h2>{names.select}</h2>
            </div>
            <div className="note">
              {room?.name || code || (create ? roomName || names.create : t('Açık sunucu', 'Public match'))} ·{' '}
              {date(room?.elapsed || 0, lang)}
            </div>
            <div className="countrySearch">
              <input
                type="search"
                aria-label={t('Ülke ara', 'Find a country')}
                placeholder={t('Ülke ara…', 'Find a country…')}
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {canPlaySolo && (
                <select
                  aria-label={t('Tek oyunculu zorluk', 'Solo difficulty')}
                  value={soloDifficulty}
                  onChange={(e) => setSoloDifficulty(e.target.value as Difficulty)}
                >
                  {['easy', 'normal', 'hard'].map((d) => (
                    <option key={d} value={d}>
                      {t('Bot', 'AI')} · {label(d, lang)}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="nations">
              {nations
                .filter((n) => n[lang].toLocaleLowerCase(lang).includes(query.toLocaleLowerCase(lang)))
                .map((n) => (
                  <button
                    className={country === n.id ? 'active' : ''}
                    onClick={() => pick(n.id, true)}
                    key={n.id}
                    disabled={!!room && !room.free.includes(n.id)}
                  >
                    <Flag id={n.id} />
                    {n[lang]}
                    <small className="push">{regions[n.capital].city}</small>
                  </button>
                ))}
            </div>
            <div className="line">
              <Flag id={country} />
              <strong>{nation[country][lang]}</strong>
              <span className="push note">
                {regions.filter((r) => r.home === country).length} {t('bölge', 'regions')}
              </span>
            </div>
            <div className="row">
              <button className="gold" onClick={enter} disabled={joining || !connected}>
                {joining ? t('Katılıyor…', 'Joining…') : t('Sefere Başla', 'Start campaign')}
                {!canPlaySolo && <ChevronsRight />}
              </button>
              {canPlaySolo && (
                <button
                  disabled={joining || !connected}
                  onClick={() => join({ country, solo: true, soloDifficulty })}
                >
                  {t('Tek oyunculu', 'Play solo')}
                </button>
              )}
            </div>
          </aside>
          <div className="pickZoom stack">
            {[1.4, 0.714].map((by) => (
              <button key={by} onClick={() => scale({ key: performance.now(), by })}>
                {by > 1 ? '+' : '−'}
              </button>
            ))}
          </div>
        </>
      ) : (
        screen !== 'home' && (
          <Dialog title={names[screen]} close={close} wide={screen === 'rooms'}>
            {screen === 'profile' ? (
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
                      <small>{date(r.elapsed, lang)}</small>
                      <button
                        className="gold push"
                        disabled={!r.free.length}
                        onClick={() => {
                          invite(r.code)
                          choose(r.free.includes(hero.id) ? hero.id : r.free[0])
                          show('select')
                        }}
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
                    <label>
                      {t('Sunucu adı', 'Server name')}
                      <input
                        value={roomName}
                        onChange={(e) => rename(e.target.value)}
                        maxLength={28}
                        placeholder={profile.name.slice(0, 20) + ' 1936'}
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

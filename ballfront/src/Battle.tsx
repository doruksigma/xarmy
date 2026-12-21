import { useEffect, useMemo, useState } from 'react'
import {
  Anchor,
  ArrowLeft,
  Beaker,
  Bell,
  Building2,
  CalendarDays,
  Check,
  Coins,
  Copy,
  Factory,
  Flag as Banner,
  Fuel,
  Globe2,
  GraduationCap,
  Handshake,
  Layers,
  LocateFixed,
  LogOut,
  Menu,
  MessageSquare,
  Minus,
  Pause,
  Plane,
  Play,
  Plus,
  Send,
  Shield,
  Swords,
  Trophy,
  Users,
  VolumeX,
  X,
} from 'lucide-react'
import Scene from './Scene'
import { DisplayButton } from './Display'
import { WalkButton, WalkControls } from './WalkControls'
import { newWalk, zoomWalker } from './scene/walk'
import CountrySwitch from './CountrySwitch'
import { Icon, Dialog, Flag, SettingsView } from './Base'
import { Army, CommandDeck } from './Command'
import Diplomacy from './DiplomacyPanel'
import Economy from './EconomyPanel'
import Forces from './Forces'
import Report from './Report'
import Minimap from './Minimap'
import { armyMarkers, columnIds, landBall } from './balls-view'
import { send, set, socket, toast, useStore } from './store'
import type { Aim, Common } from './panels'
import { label, tr } from './labels'
import { nation, nations, regions, provinceLabel } from './atlas'
import { air, type Layer, type Order, type Point, type SceneProps } from './contract'
import { date, type Campaign } from './protocol'
import { config } from './balance'

const tabs = {
  army: Shield,
  produce: Factory,
  build: Building2,
  tech: Beaker,
  diplomacy: Handshake,
  air: Plane,
  navy: Anchor,
}
const tools = { news: Bell, wars: Swords, rank: Trophy, chat: MessageSquare }
type Panel = keyof typeof tabs | keyof typeof tools | 'region'
const views: Layer[] = ['political', 'terrain', 'diplomacy', 'military', 'economy', 'supply']
const europa = regions.filter((r) => r.europe && r.home)
function ChatPanel() {
  const { chat, lang, muted, session } = useStore(),
    t = tr(lang)
  const [value, write] = useState(''),
    [all, broadcast] = useState(true)
  const toggle = (from: string) =>
    set({ muted: muted.includes(from) ? muted.filter((id) => id !== from) : [...muted, from] })
  return (
    <>
      <div className="row">
        <button className={all ? 'active' : ''} onClick={() => broadcast(true)}>
          {t('Genel', 'Global')}
        </button>
        <button className={!all ? 'active' : ''} onClick={() => broadcast(false)}>
          {t('İttifak', 'Alliance')}
        </button>
      </div>
      <form
        className="line"
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim()) {
            socket.emit('say', { text: value, channel: all ? 'all' : 'ally' })
            write('')
          }
        }}
      >
        <input
          placeholder={t('Mesaj yaz', 'Message')}
          maxLength={180}
          value={value}
          onChange={(e) => write(e.target.value)}
        />
        <button className="gold" aria-label={t('Gönder', 'Send')}>
          <Send />
        </button>
      </form>
      {muted.map((m) => (
        <button key={m} onClick={() => toggle(m)}>
          {nation[m][lang]} · {t('Sesi aç', 'Unmute')}
        </button>
      ))}
      {chat
        .filter((m) => !muted.includes(m.from) && m.channel === (all ? 'all' : 'ally'))
        .reverse()
        .map((m) => (
          <article key={m.id}>
            <div className="line">
              <Flag id={m.from} />
              <b>{m.name}</b>
              {session?.country !== m.from && (
                <span className="line push">
                  <Icon click={() => toggle(m.from)} label={t('Sustur', 'Mute')}>
                    <VolumeX />
                  </Icon>
                  <Icon label={t('Raporla', 'Report')} click={() => socket.emit('report', m.id)}>
                    <Banner />
                  </Icon>
                </span>
              )}
            </div>
            <p>{m.text}</p>
          </article>
        ))}
    </>
  )
}
export default function Battle({ game: g, country, room }: Campaign) {
  const { lang, quality, paused, connected, chat } = useStore(),
    t = tr(lang)
  const tutorial = room.training && room.code !== 'SOLO'
  const home = nation[country],
    capital = home.capital,
    me = g.countries[country]
  const [panel, open] = useState<Panel>(),
    [selected, select] = useState(capital),
    [landingId, setLandingId] = useState<number>(),
    [multiple, setMultiple] = useState(false),
    [squad, setSquad] = useState<number>(),
    [chosen, setChosen] = useState<number[]>([])
  const [target, setTarget] = useState<Aim>(),
    [aim, setAim] = useState<Order>(),
    [ids, setIds] = useState<number[]>([])
  const [layer, setLayer] = useState<Layer>('political'),
    [layers, pop] = useState(false),
    [menu, options] = useState(false)
  const [focus, go] = useState<SceneProps['focus']>(),
    [zoom, scale] = useState<SceneProps['zoom']>(),
    [center, locate] = useState<Point>()
  const [read, seen] = useState(0),
    [guide, teach] = useState(tutorial),
    [settings, setup] = useState(false)
  const walker = useMemo(() => newWalk(capital), [capital])
  const [walking, setWalking] = useState(true)
  const finished = !!g.winners?.length || (me.fallen && !g.settlements.some(s => s.loser === country))
  const blocked = !!(menu || paused || finished || !connected)
  const groups = useMemo(() => armyMarkers(g, country), [g.units, country])
  const membership = new Set(chosen)
  // A named command may cover only part of a city's visible stack. Keep the
  // actual selected members distinct from the map markers used to target it.
  const markers = groups.filter((row) =>
    row.some((u) => (squad === undefined ? membership.has(u.id) : u.squad === squad)),
  )
  const troopIds = markers.map((row) => row[0].id)
  const selectedGroups =
    squad === undefined ? markers : markers.map((row) => row.filter((u) => u.squad === squad))
  const allIds = selectedGroups.flatMap((row) => row.map((u) => u.id))
  const showDeck = groups.length > 0 && !panel && !target
  const hasTroops = troopIds.length > 0 && showDeck
  // Keep the real IDs selected during a frontier deployment, even while
  // awaiting the frame in which one city marker becomes several soldiers.
  // Explicit splits pin only the leader of the requested first portion.
  useEffect(() => {
    if (squad !== undefined) {
      if (!troopIds.length) setSquad(undefined)
      return
    }
    if (!chosen.length) return
    const living = new Set(allIds)
    const next = chosen.filter((id) => living.has(id))
    if (next.length !== chosen.length) setChosen(next)
  }, [g.units, chosen, squad])
  const place = regions[selected],
    p = g.provinces[selected]
  function focusRegion(id: number) {
    if (walking) {
      // Keep the avatar's position and heading controls when looking at an army.
      const dx = walker.pose.x - regions[id].x
      const dy = walker.pose.y - regions[id].y
      if (Math.hypot(dx, dy) > 0.05) {
        const turn = Math.atan2(dx, dy) - walker.azimuth
        walker.orbit = {
          azimuth: walker.azimuth + Math.atan2(Math.sin(turn), Math.cos(turn)),
          tilt: 0.225,
          distance: walker.distance,
        }
      }
      return
    }
    go({ ...regions[id], zoom: Math.min(72, Math.max(27, innerWidth / 19)), key: performance.now() })
  }
  const common: Common = { game: g, country, lang, selected, select, focus: focusRegion }
  const offers = g.offers.filter((o) => o.to === country),
    war = g.wars.filter((pair) => pair.includes(country))
  const deals = g.settlements.filter((s) => s.winner === country)
  // Camera panning also rerenders this HUD. Scan the atlas only when the
  // server publishes new provinces or we switch countries.
  const { count, progress } = useMemo(() => {
    const count: Record<string, number> = {}
    for (const r of europa) {
      const id = g.provinces[r.id].owner
      count[id] = (count[id] || 0) + 1
    }
    const progress = g.provinces.find((x) => x.attacker === country || (x.owner === country && x.attacker))
    return { count, progress }
  }, [g.provinces, country])
  const names = {
    ...Object.fromEntries(Object.keys(tabs).map((k) => [k, label(k, lang)])),
    news: t('Bildirimler', 'Notifications'),
    wars: t('Savaşlar', 'Wars'),
    rank: t('Sıralama', 'Rankings'),
    chat: t('Sohbet', 'Chat'),
    region: t('Bölge', 'Region'),
  } as Record<Panel, string>
  function clear() {
    open(undefined)
    setLandingId(undefined)
    setChosen([])
    setSquad(undefined)
    setMultiple(false)
    setIds([])
    setAim(undefined)
    setTarget(undefined)
    pop(false)
  }
  function toggleWalk() {
    if (blocked) return
    // The map is only a camera toggle. Preserve the joystick, keys and active orders.
    if (walking) {
      go({x:walker.pose.x, y:walker.pose.y, key:performance.now()})
      walker.recenter = true
    }
    pop(false)
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setWalking(!walking)
  }
  function homeView() {
    if (!walking) focusRegion(capital)
    else {
      const reset = newWalk(capital)
      // The WebGL model holds the same mutable pose across renders.
      Object.assign(walker.pose, reset.pose)
      Object.assign(walker, reset, {pose: walker.pose, deckHeight: walker.deckHeight})
    }
  }
  function choose(selection: number[]) {
    clear()
    const x = g.units.find((u) => u.id === selection[0])
    if (x) select(x.region)
    setChosen(selection)
  }
  function chooseSquad(id: number, region: number) {
    clear()
    select(region)
    setSquad(id)
  }
  function split(percent: 25 | 50 | 75) {
    if (selectedGroups.length !== 1 || selectedGroups[0].length < 2) return
    setAim(undefined)
    setMultiple(false)
    setSquad(undefined)
    setChosen([troopIds[0]])
    send({ type: 'split', id: troopIds[0], percent })
  }
  function tab(k: Panel) {
    clear()
    if (k === panel) return
    if (k === 'chat') seen(chat.at(-1)?.id || 0)
    if (!['diplomacy', 'region'].includes(k) && p.owner !== country) select(capital)
    if (k === 'navy' && markers[0]?.length === selectedGroups[0]?.length) setLandingId(troopIds[0])
    open(k)
  }
  function dialog(v: boolean) {
    if (room.training && paused !== v) socket.emit('pause')
    options(v)
    setup(false)
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName))
        return
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return
      if ((e.code === 'KeyM' || e.code === 'KeyV') && !document.querySelector('.shade')) {
        toggleWalk()
        return
      }
      if (e.key === 'Escape') {
        if (document.querySelector('.deck ~ .shade')) {
          ;(document.querySelector('.deck ~ .shade header button') as HTMLButtonElement)?.click()
          return
        }
        dialog(!(menu || paused))
      }
      if (e.code === 'KeyF' && !blocked) homeView()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [menu, paused, capital, walking, blocked])
  const members = squad === undefined ? undefined : allIds
  function squadOrder(id: number, action: 'guard' | 'attack', border?: string) {
    // Dispatch from the clicked card's soldiers, even if another commander
    // is selected or shares their province marker.
    const units = g.units.filter((u) => u.owner === country && u.squad === id && landBall(u))
    if (!units.length) return
    chooseSquad(id, units[0].region)
    if (action === 'attack' && !war.some((pair) => !border || pair.includes(border))) {
      toast(t('Önce savaş ilan et', 'Declare war first'))
      return
    }
    if (!border) {
      setAim(action)
      return
    }
    send({
      type: 'balls',
      ids: columnIds([units]),
      members: units.map((u) => u.id),
      squad: id,
      order: action,
      border,
    })
  }
  function deploy(region?: number, border?: string) {
    if (!hasTroops) return
    if (squad === undefined) setChosen(allIds)
    const action = aim === 'attack' ? 'attack' : 'guard'
    send({ type: 'balls', ids: columnIds(selectedGroups), members, squad, order: action, region, border })
    setAim(undefined)
    setMultiple(false)
  }
  function order(a: Order, region?: number) {
    if (!showDeck) return
    const all = hasTroops ? troopIds : groups.map((row) => row[0].id)
    if (!hasTroops) {
      if (a !== 'guard' && a !== 'attack') return
      choose(all)
    }
    setMultiple(false)
    if ((a === 'move' && region === undefined) || a === 'guard') {
      setAim(aim === a ? undefined : a)
      return
    }
    setAim(undefined)
    if (region !== undefined) select(region)
    if (squad === undefined && a !== 'stop' && a !== 'defend') {
      setChosen(hasTroops ? allIds : groups.flatMap((row) => row.map((unit) => unit.id)))
    }
    const border =
      squad !== undefined && (a === 'attack' || a === 'advance') && region === undefined
        ? me.squadOrders?.[squad]?.border
        : undefined
    send({
      type: 'balls',
      ids: columnIds(hasTroops ? selectedGroups : groups),
      members, squad, order: a, region, border,
    })
  }
  function point(id: number, border?: string) {
    const next = g.provinces[id]
    select(id)
    if (target) {
      if (target === 'landing' && landingId) send({ type: 'embark', id: landingId, region: id })
      else if (target === 'sail') send({ type: 'sail', ids, region: id })
      else if (target !== 'landing') send({ type: 'sortie', ids, region: id, mission: target })
      clear()
      return
    }
    if (hasTroops) {
      if (aim !== 'move' && (border || (next.owner && next.owner !== country))) {
        deploy(id, border || next.owner)
      } else if (aim === 'guard' || aim === 'attack') {
        const nearby = new Set(
          regions[id].neighbors
            .map((n) => g.provinces[n].owner)
            .filter((owner) => owner && owner !== country),
        )
        if (next.owner === country && nearby.size === 1) deploy(id, Array.from(nearby)[0])
        else toast(t('Vurgulanan sınıra dokun', 'Tap a highlighted border'))
      } else if (aim === 'move' || next.owner === country) order('move', id)
      else toast(t('Bir kara bölgesi seç', 'Choose a land province'))
      return
    }
    // Keep a base picker open when switching between our own provinces.
    // Otherwise the clicked land's current owner determines the country panel.
    if (next.owner === country && panel && ['produce', 'build', 'air', 'navy'].includes(panel)) return
    clear()
    open(next.owner ? 'diplomacy' : 'region')
  }
  function pickBall(head: number) {
    if (multiple && hasTroops && squad === undefined) {
      const next = troopIds.includes(head) ? troopIds.filter((n) => n !== head) : [...troopIds, head]
      if (!next.length) clear()
      else setChosen(next)
    } else choose([head])
  }
  function unit(id: number) {
    const u = g.units.find((x) => x.id === id)
    if (!u) return
    if (target || aim || u.owner !== country) {
      point(u.region)
      return
    }
    if (landBall(u)) {
      const row = groups.find((group) => group.some((m) => m.id === u.id))
      if (row) pickBall(row[0].id)
      return
    }
    const mode = air.some((k) => k === u.kind) ? 'air' : 'navy'
    clear()
    select(u.region)
    open(mode)
    setIds([u.id])
  }
  function focusPoint(pt: Point) {
    walker.recenter = false
    setWalking(false)
    go({ ...pt, key: performance.now() })
  }
  function magnify(by: number) {
    if (walking) zoomWalker(walker, 1 / by)
    else scale({key: performance.now(), by})
  }
  const exit = () => socket.emit('leave')
  const info = () => {
    const code = room.code
    void navigator.clipboard?.writeText(code).then(
      () => toast(t('Davet kodu kopyalandı', 'Code copied')),
      () => toast(code),
    )
    if (!navigator.clipboard) toast(code)
  }
  const incoming = offers.length + deals.length
  const right = panel && panel in tools

  const instruction = target
    ? t('Hedef bölgeyi seç', 'Select a target region')
    : aim === 'attack'
      ? t('Saldırılacak sınırı seç', 'Choose a border to attack')
    : aim === 'guard'
      ? t('Sınır seç', 'Choose a border')
      : aim === 'move'
        ? t('Gidilecek bölgeyi seç', 'Choose destination')
        : multiple && hasTroops
          ? t('Toplara dokunarak seçimi değiştir', 'Tap balls to change selection')
          : undefined
  const regionDetails = () => (
    <>
      <h3>{provinceLabel(selected) || '#' + (selected + 1)}</h3>
      {place.city && place.province && place.city !== place.province && (
        <small>{place.province}</small>
      )}
      <div>
        {p.owner && nation[p.owner][lang]} · {label(place.terrain, lang)}
      </div>
      {p.estimated && (
        <div>
          {t('Tahmini düşman', 'Estimated enemy')} ≈ {p.estimated}
          {p.observed !== undefined
            ? ' · ' + t('Son görüş', 'Last seen') + ' ' + date(p.observed, lang)
            : ''}
        </div>
      )}
      {p.owner === country && (
        <>
          <div>
            {p.supplied === false ? t('İkmal kesildi', 'Cut off') : t('İkmal bağlı', 'Supplied')}{' '}
            {place.oil ? ' · ' + t('Petrol sahası', 'Oil field') : ''}
          </div>
          {!!p.build.airfield && <button onClick={() => open('air')}>{names.air}</button>}
          {!!p.build.port && <button onClick={() => open('navy')}>{names.navy}</button>}
          <button onClick={() => open('build')}>{names.build}</button>
          <button onClick={() => open('produce')}>{names.produce}</button>
        </>
      )}
    </>
  )
  const training = [
    [
      hasTroops,
      t('Komutan kutusuna veya haritada bir topa dokun.', 'Tap Commander or a ball on the map.'),
    ],
    [allIds.length >= 2, t('Tümü ile kara kuvvetlerini seç.', 'Use All to select ground troops.')],
    [
      g.commanders.some((x) => x.owner === country && x.border),
      t('Sınıra dağıt emrini ver ve bir sınır seç.', 'Use Deploy to borders and choose a frontier.'),
    ],
    [
      !!me.queue.length || !!me.stats.produced,
      t('Üretimden piyade eğit.', 'Train infantry under Production.'),
    ],
    [
      war.length || g.justifications.some((j) => j.from === country),
      t('Diplomasiden komşuna savaş gerekçesi oluştur.', 'Justify war on a neighbor in Diplomacy.'),
    ],
    [war.length, t('Gerekçen hazır olunca savaş ilan et.', 'Declare war when the justification is ready.')],
    [
      me.stats.captured,
      t('Askerlerini seç ve Otomatik saldır emrini ver.', 'Select troops and use Auto attack.'),
    ],
  ] as const
  const [lesson, learn] = useState(0)
  useEffect(() => {
    if (tutorial && lesson < training.length && training[lesson][0]) learn(lesson + 1)
  }, [lesson, g, chosen])
  return (
    <main className={'battle ' + (walking ? 'following ' : '') + (panel ? (right ? 'hasPanel rightPanel ' : 'hasPanel ') : '') + (showDeck ? 'hasDeck ' : '')}>
      <Scene
        game={g}
        mode="play"
        walker={walker}
        walking={walking}
        blocked={blocked}
        onWalk={toggleWalk}
        lang={lang}
        quality={quality}
        country={country}
        layer={layer}
        pickingRegion={aim === 'move' || !!target}
        unitIds={hasTroops ? allIds : ids}
        selected={walking ? undefined : selected}
        onRegion={point}
        onUnit={unit}
        onCommander={() => {}}
        onCancel={clear}
        zoom={zoom}
        focus={focus}
        onCamera={(v) => locate((old) => (old && Math.hypot(old.x - v.x, old.y - v.y) < 0.02 ? old : v))}
      />
      <header className="glass hud">
        <button onClick={homeView} title={t('Başkente dön (F)', 'Return to capital (F)')}>
          <Flag id={country} />
          <span>{home[lang]}</span>
        </button>
        <div title={t('Para ve günlük gelir', 'Treasury and daily income')}>
          <Coins />
          {me.money}
          <small>+{me.income}</small>
        </div>
        <div title={t('İnsan gücü', 'Manpower')}>
          <Users />
          {me.people}
        </div>
        <div title={t('Petrol', 'Oil')}>
          <Fuel />
          {me.oil}
        </div>
        <div title={t('Avrupa kontrolü', 'Europe control')}>
          <Globe2 />
          {(((count[country] || 0) / europa.length) * 100).toFixed(1)}%
        </div>
        <div className="day">
          <CalendarDays />
          {date(g.elapsed, lang)}
        </div>
        {!room.training && (
          <button className="roomCode" onClick={info} title={t('Davet kodunu kopyala', 'Copy invite code')}>
            {room.code}
            <Copy />
          </button>
        )}
        <div className="viewButtons">
          <WalkButton lang={lang} walking={walking} toggle={toggleWalk} />
          <DisplayButton lang={lang} />
          <Icon click={() => dialog(true)} label={t('Menü', 'Menu')}>
            <Menu />
          </Icon>
        </div>
      </header>
      {!blocked && (
        <WalkControls walk={walker} map={!walking} lang={lang} game={g} />
      )}
      <nav className="rail glass">
        {(Object.keys(tabs) as (keyof typeof tabs)[]).map((k) => {
          const Glyph = tabs[k]
          return (
            <button
              aria-label={names[k]}
              title={names[k]}
              key={k}
              onClick={() => tab(k)}
              className={panel === k ? 'active' : ''}
            >
              <Glyph />
              <span>{names[k]}</span>
              {k === 'diplomacy' && incoming > 0 && <i>{incoming}</i>}
            </button>
          )
        })}
      </nav>
      <nav className="tools glass">
        {(Object.keys(tools) as (keyof typeof tools)[]).map((k) => {
          if (k === 'chat' && room.training) return null
          const Glyph = tools[k]
          return (
            <button
              aria-label={names[k]}
              title={names[k]}
              className={panel === k ? 'active' : ''}
              onClick={() => tab(k)}
              key={k}
            >
              <Glyph />
              {k === 'wars' && !!war.length ? (
                <i>{war.length}</i>
              ) : k === 'chat' && read < (chat.at(-1)?.id ?? 0) && panel !== 'chat' ? (
                <i>•</i>
              ) : null}
            </button>
          )
        })}
      </nav>
      <div className="mapTools">
        <div className="line">
          <Icon label={t('Başkent', 'Capital')} click={homeView}>
            <LocateFixed />
          </Icon>
          <Icon label={t('Görünümler', 'Map views')} click={() => pop(!layers)}>
            <Layers />
          </Icon>
          <Icon label={t('Uzaklaştır', 'Zoom out')} click={() => magnify(0.76)}>
            <Minus />
          </Icon>
          <Icon label={t('Yakınlaştır', 'Zoom in')} click={() => magnify(1.32)}>
            <Plus />
          </Icon>
        </div>
        {!walking && <div className="mini glass">
          <Minimap game={g} country={country} center={center} onFocus={focusPoint} />
        </div>}
        {layers && (
          <div className="modes glass stack">
            {views.map((v) => (
              <button
                key={v}
                className={layer === v ? 'active' : ''}
                onClick={() => {
                  setLayer(v)
                  pop(false)
                }}
              >
                {label(v, lang)}
              </button>
            ))}
          </div>
        )}
      </div>
      {!panel && !menu && (
        <div className="ticker">
          {guide && (
            <button onClick={() => teach(false)}>
              <GraduationCap />
              {lesson < training.length
                ? lesson + 1 + '/7 · ' + training[lesson][1]
                : t('Eğitim tamamlandı', 'Training complete')}
              <X />
            </button>
          )}
          {!guide && tutorial && (
            <button onClick={() => teach(true)}>
              <GraduationCap />
              {t('Eğitim', 'Training')}
            </button>
          )}
          {instruction && (
            <div className="aimOrders">
              <button className="gold" onClick={aim === 'guard' || aim === 'attack' ? () => setAim(undefined) : clear}>
                {instruction}
                <X />
              </button>
              {walking && (aim || target) && (
                <button onClick={toggleWalk}>{t('Haritada seç', 'Pick on map')}</button>
              )}
              {(aim === 'guard' || aim === 'attack') && (
                <button className={aim === 'attack' ? 'danger' : 'success'} onClick={() => deploy()}>
                  {aim === 'attack' ? t('Tüm cephelere', 'All fronts') : t('Tüm sınırlara', 'All borders')}
                </button>
              )}
            </div>
          )}
          {g.settlements.some((s) => s.loser === country) && (
            <b>{t('Barış konferansında karar bekleniyor.', 'Waiting for the peace conference.')}</b>
          )}
          {me.surrender !== undefined && (
            <b className="danger">
              {t('Teslimiyet', 'Capitulation')} · {Math.ceil(me.surrender)}s
            </b>
          )}
          {g.victory && (
            <b>
              {g.victory.countries.map((id) => nation[id][lang]).join(' + ')} ·{' '}
              {Math.ceil(config.victory - g.victory.held)}s
            </b>
          )}
          {progress && (
            <b>
              {progress.owner === country ? t('Kuşatma', 'Under attack') : t('İşgal', 'Capturing')} ·{' '}
              {Math.floor(progress.capture || 0)}%
            </b>
          )}
          {incoming > 0 && (
            <button onClick={() => tab('diplomacy')}>
              <Handshake />
              {deals.length
                ? t('Barış konferansı', 'Peace conference')
                : incoming + ' ' + t('teklif', 'offers')}
            </button>
          )}
        </div>
      )}
      {panel && (
        <aside className={'panel glass ' + (right ? 'right' : '')}>
          <header>
            <h2>{names[panel]}</h2>
            <Icon label={t('Kapat', 'Close')} click={clear}>
              <X />
            </Icon>
          </header>
          <div className="content stack" key={panel === 'diplomacy' ? p.owner : panel}>
            {panel === 'army' ? (
              <Army {...common} groups={groups} choose={choose} />
            ) : panel === 'diplomacy' ? (
              <Diplomacy {...common}>{p.owner === country && regionDetails()}</Diplomacy>
            ) : panel === 'air' || panel === 'navy' ? (
              <Forces
                {...common}
                mode={panel}
                ids={ids}
                setIds={setIds}
                landingId={landingId}
                setLandingId={setLandingId}
                target={target}
                setTarget={(aim) => {
                  setTarget(aim)
                  if (aim) open(undefined)
                }}
              />
            ) : panel === 'produce' || panel === 'build' || panel === 'tech' ? (
              <Economy {...common} mode={panel} />
            ) : panel === 'chat' ? (
              <ChatPanel />
            ) : panel === 'news' ? (
              <>
                {g.events.length ? (
                  g.events.slice(0, 35).map((e) => (
                    <p key={e.id}>
                      <small>{date(e.time, lang)}　</small>
                      {e[lang]}
                    </p>
                  ))
                ) : (
                  <p>{t('Yeni bildirim yok.', 'No events yet.')}</p>
                )}
              </>
            ) : panel === 'wars' ? (
              <>
                {!g.wars.length && <span>{t('Dünya barışta.', 'The world is at peace.')}</span>}
                {g.wars.map(([a, b]) => (
                  <button
                    key={a + b}
                    onClick={() => {
                      const target = a === country ? b : a
                      select(nation[target].capital)
                      focusRegion(nation[target].capital)
                      open('diplomacy')
                    }}
                  >
                    <Flag id={a} />
                    {nation[a][lang]}
                    <Swords />
                    <Flag id={b} />
                    {nation[b][lang]}
                  </button>
                ))}
              </>
            ) : panel === 'rank' ? (
              <>
                <span className="note">
                  {t('Avrupa’nın %75’ini 60 saniye kontrol et.', 'Hold 75% of Europe for 60 seconds.')}
                </span>
                {nations
                  .slice()
                  .sort((a, b) => (count[b.id] || 0) - (count[a.id] || 0))
                  .map((n, i) => (
                    <button className="armyRow" key={n.id} onClick={() => focusRegion(n.capital)}>
                      {i + 1}
                      <Flag id={n.id} />
                      <span>
                        {n[lang]}
                        <small>{g.players[n.id] || 'AI'}</small>
                      </span>
                      <b className="push">{count[n.id] || 0}</b>
                    </button>
                  ))}
              </>
            ) : (
              regionDetails()
            )}
          </div>
        </aside>
      )}
      {showDeck && (
        <CommandDeck
          {...common}
          framing={walker}
          groups={groups}
          selectedGroups={selectedGroups}
          pickBall={pickBall}
          chooseSquad={chooseSquad}
          squadOrder={squadOrder}
          squad={squad}
          fullStack={markers.length === 1 && markers[0].length === allIds.length}
          merge={
            squad === undefined &&
            troopIds.length > 1 &&
            markers.every((row) => row[0].region === markers[0][0].region) &&
            g.provinces[markers[0][0].region].owner === country
              ? () => {
                  setAim(undefined)
                  setMultiple(false)
                  send({
                    type: 'balls',
                    ids: columnIds(markers),
                    order: 'move',
                    region: markers[0][0].region,
                    merge: true,
                  })
                }
              : undefined
          }
          dismissAim={() => {
            setAim(undefined)
            setMultiple(false)
          }}
          aim={aim}
          close={clear}
          order={order}
          split={split}
          multiple={multiple}
          toggle={() => {
            setAim(undefined)
            setMultiple(!multiple)
          }}
          all={() => choose(groups.map((row) => row[0].id))}
        />
      )}
      {(menu || paused) && !g.winners && (
        <Dialog title={settings ? t('Ayarlar', 'Settings') : room.name} close={() => dialog(false)}>
          {settings ? (
            <>
              <SettingsView />
              <button onClick={() => setup(false)}>
                <ArrowLeft />
                {t('Geri', 'Back')}
              </button>
            </>
          ) : (
            <>
              {room.training ? (
                <label>
                  <Pause />
                  {tutorial
                    ? t('Eğitim duraklatıldı', 'Training paused')
                    : t('Oyun duraklatıldı', 'Game paused')}
                </label>
              ) : (
                <>
                  <button onClick={info}>
                    {t('Davet kodu', 'Invite code')} · {room.code}
                    <Copy />
                  </button>
                  <small>
                    {Object.keys(g.players).length}/30 ·{' '}
                    {t('Çevrimiçi maç devam ediyor.', 'The online campaign is in progress.')}
                  </small>
                </>
              )}
              <button className="gold" onClick={() => dialog(false)}>
                <Play />
                {t('Devam et', 'Resume')}
              </button>
              <CountrySwitch />
              <button onClick={() => setup(true)}>{t('Ayarlar', 'Settings')}</button>
              <button onClick={exit} className="danger">
                <LogOut />
                {t('Ana menüye dön', 'Leave for main menu')}
              </button>
            </>
          )}
        </Dialog>
      )}
      {finished && (
        <Report game={g} country={country} lang={lang} exit={exit} />
      )}
      {!connected && <div className="shade">{t('Yeniden bağlanılıyor…', 'Reconnecting…')}</div>}
    </main>
  )
}

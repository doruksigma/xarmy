import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { useShallow } from 'zustand/react/shallow'
import {
  Anchor,
  ArrowLeft,
  Beaker,
  Bell,
  Building2,
  CalendarDays,
  Check,
  Coins,
  Crown,
  Copy,
  Factory,
  Flag as Banner,
  Fuel,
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
import { FieldOrders, MapKeys } from './FieldControls'
import { CountryOrb } from './CountryOrb'
import { Partners, TeamDialog, Calendar } from './Council'
import { Gazette, DispatchAlerts } from './Gazette'
import Scene from './Scene'
import { whenGraphicsReady } from './graphics'
import { DisplayButton } from './Display'
import CountrySwitch from './CountrySwitch'
import { Icon, Dialog, Flag, SettingsView } from './Base'
import { Army, CommandDeck } from './Command'
import Diplomacy from './DiplomacyPanel'
import Economy from './EconomyPanel'
import Forces from './Forces'
import Report from './Report'
import { MissionHUD, missionFocus } from './Mission'
import { operationByCode } from './operation-list'
import { tutorialNeighbors } from './tutorial'
import { FrontPanel } from './FrontPanel'
import { cutOff, frontsFor } from './fronts'
import { detectPockets, formatHeadcount, pocketSubtitle, type Pocket } from './encirclement'
import { frontChime } from './sound'
import { Officer } from './Officer'
import Minimap from './Minimap'
import { WalkButton, WalkControls } from './WalkControls'
import { moveWalkerTo, newWalk, zoomWalker } from './scene/walk'
import { armyMarkers, columnIds, landBall } from './balls-view'
import { send, set, setGameSpeed, site, socket, toast, useStore } from './store'
import type { Aim, Common } from './panels'
import { label, tr } from './labels'
import { nation, countriesFor, regions, provinceLabel, world } from './atlas'
import { air, type Layer, type Order, type Point, type SceneProps } from './contract'
import { date, type Campaign } from './protocol'
import { config } from './balance'
import { autoRecruitPeriod } from './economy'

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
const views: Layer[] = ['political', 'sovereignty', 'terrain', 'diplomacy', 'military', 'economy', 'supply']
const landRegions = regions.filter((r) => r.europe && r.home)

function regimeTag(id: string, lang: 'tr' | 'en') {
  const dict = new Set(['germany', 'italy', 'china', 'japan', 'spain', 'nationalists', 'vichy', 'portugal', 'austria', 'hungary', 'poland', 'manchukuo', 'brazil'])
  const soviet = new Set(['ussr', 'mongolia', 'tannutuva'])
  const kingdom = new Set(['uk', 'britain', 'yugoslavia', 'romania', 'bulgaria', 'greece', 'sweden', 'norway', 'denmark', 'netherlands', 'belgium', 'egypt', 'iran', 'iraq', 'saudi', 'siam', 'ethiopia'])
  if (soviet.has(id)) return lang === 'tr' ? 'SOVYET' : 'COMMUNIST'
  if (dict.has(id)) return lang === 'tr' ? 'OTORİTER' : 'DICTATOR'
  if (kingdom.has(id)) return lang === 'tr' ? 'KRALLIK' : 'MONARCHY'
  return lang === 'tr' ? 'CUMHURİYET' : 'REPUBLIC'
}

function ChatPanel() {
  const { chat, lang, muted, country } = useStore(
    useShallow((s) => ({ chat: s.chat, lang: s.lang, muted: s.muted, country: s.session?.country })),
  )
  const t = tr(lang)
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
              {country !== m.from && (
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
export default function Battle({ game: g, country, room, coop }: Campaign) {
  const { lang, quality, paused, speed, connected, chat, saving, saved, temporary, saveError } = useStore(
    useShallow((s) => ({
      lang: s.lang,
      quality: s.quality,
      paused: s.paused,
      speed: s.speed,
      connected: s.connected,
      chat: s.chat,
      saving: s.saving,
      saved: s.saved,
      temporary: s.temporary,
      saveError: s.saveError,
    })),
  )
  const t = tr(lang)
  const mission = g.thrace ?? g.operation
  const operation = g.operation && operationByCode(g.operation.code)
  const missionTitle = operation?.[lang] ?? t('Trakya Hattı', 'Thrace Line')
  const local = !!site && room.training
  const [discard, confirmDiscard] = useState(false)
  useEffect(() => {
    if (!local) return
    const off = whenGraphicsReady(() => site?.sceneReady())
    function visibility() {
      if (document.hidden) site?.emit('pause', true)
    }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      off()
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [local])
  const tutorial = !!g.tutorial
  const lesson = g.tutorial?.step
  const lessonTarget = g.tutorial?.target
  const home = nation[country],
    capital = g.operation?.base ?? home.capital,
    me = g.countries[country]
  const [panel, open] = useState<Panel>(),
    [selected, select] = useState(g.thrace?.istanbul ?? g.operation?.base ?? capital),
    [landingId, setLandingId] = useState<number>(),
    [multiple, setMultiple] = useState(false),
    [officer, inspect] = useState<number>(),
    [squad, setSquad] = useState<number>(),
    [chosen, setChosen] = useState<number[]>([])
  const [target, setTarget] = useState<Aim>(),
    [aim, setAim] = useState<Order>(),
    [ids, setIds] = useState<number[]>([])
  const [layer, setLayer] = useState<Layer>('political'),
    [layers, pop] = useState(false),
    [menu, options] = useState(false)
  const [focus, go] = useState<SceneProps['focus']>(() =>
      mission
        ? missionFocus(mission)
        : g.scenario
          ? { x: 83, y: 45, key: 0, zoom: Math.min(innerHeight / 19, innerWidth / 27) }
          : undefined,
    ),
    [zoom, scale] = useState<SceneProps['zoom']>()
  const minimap = useRef<((p: Point) => void) | null>(null)
  const [read, seen] = useState(0),
    [guide, teach] = useState(tutorial),
    [settings, setup] = useState(false)
  const [council, showCouncil] = useState<'team' | 'date'>()
  const [article, setArticle] = useState<string>()
  const pending = g.chronicle?.pending[0]?.id ?? g.history?.pending?.id
  function readArticle(id?: string) {
    setArticle(id)
    showCouncil('date')
  }
  const invitation = coop?.incoming
  useEffect(() => {
    // Never steal a live multiplayer player's controls during a move or an invitation.
    if (pending !== undefined && (room.training || !g.chronicle)) readArticle()
  }, [pending])
  useEffect(() => {
    if (invitation) showCouncil('team')
  }, [invitation])
  const closeCouncil = () => showCouncil(undefined)
  const finished = !!g.winners?.length || (me.fallen && !g.settlements.some((s) => s.loser === country))
  const blocked = !!(council || officer !== undefined || menu || paused || finished || !connected)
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
  const showDeck =
    (groups.length > 0 || g.units.some((u) => u.owner === country && u.squad && u.embarked)) &&
    !panel &&
    !target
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
    go({ ...regions[id], zoom: Math.min(72, Math.max(27, innerWidth / 19)), key: performance.now() })
  }
  const common: Common = { game: g, country, lang, selected, select, focus: focusRegion }
  const offers = g.offers.filter((o) => o.to === country),
    war = g.wars.filter((pair) => pair.includes(country))
  const deals = g.settlements.filter((s) => s.winner === country)
  // Camera panning also rerenders this HUD. Scan the atlas only when the
  // server publishes new provinces or we switch countries.
  const count = useMemo(() => {
    const count: Record<string, number> = {}
    for (const r of landRegions) {
      const id = g.provinces[r.id].owner
      count[id] = (count[id] || 0) + 1
    }
    return count
  }, [g.provinces])
  const lines = useMemo(() => frontsFor(g.provinces, country), [g.provinces, country])
  const isolated = useMemo(() => cutOff(g.units, country), [g.units, country])
  const pockets = useMemo(() => detectPockets(g, country), [g.units, g.provinces, g.wars, country])
  const walker = useMemo(() => newWalk(capital), [country, room.code, capital])
  const [walking, setWalking] = useState(true)
  const [showAvatar, setShowAvatar] = useState(() => {
    try {
      return localStorage.getItem('ballfront:1936:avatar') !== '0'
    } catch {
      return true
    }
  })
  const infantryPlan = me.autoRecruit?.infantry
  const autoRecruit = !!infantryPlan
  const [encircledAlert, setEncircledAlert] = useState<Pocket>()
  const seenPockets = useRef(new Map<string, number>())
  useEffect(() => {
    const active = new Map<string, number>()
    let newest: Pocket | undefined
    for (const pk of pockets) {
      active.set(pk.key, pk.divisions)
      const prev = seenPockets.current.get(pk.key) ?? 0
      if (pk.divisions > prev && (!newest || pk.manpower > newest.manpower)) newest = pk
    }
    seenPockets.current = active
    if (!newest) return
    setEncircledAlert(newest)
    frontChime()
  }, [pockets])
  // Fresh server snapshots recreate the event arrays. Tie the timeout to
  // the displayed alert instead, so ordinary game ticks cannot cancel it.
  useEffect(() => {
    if (!encircledAlert) return
    const timer = window.setTimeout(() => setEncircledAlert(undefined), 4800)
    return () => window.clearTimeout(timer)
  }, [encircledAlert])
  const [newsBanner, setNewsBanner] = useState<{ id: number; text: string }>()
  const lastHeadline = useRef(0)
  useEffect(() => {
    const top = g.events[0]
    if (!top || top.id === lastHeadline.current) return
    const text = top[lang]
    const major = /teslim oldu|surrendered|savaş ilan|declared war|ele geçirildi|captured|kaybedildi|lost/i.test(text)
    lastHeadline.current = top.id
    if (!major) return
    setNewsBanner({ id: top.id, text })
  }, [g.events, lang])
  useEffect(() => {
    if (!newsBanner) return
    const timer = window.setTimeout(() => setNewsBanner(undefined), 6200)
    return () => window.clearTimeout(timer)
  }, [newsBanner])
  // Both the quick toggle and the production panel use the seat's actual
  // infantry plan. Only acknowledge changes received from the Worker/server.
  const previousPlan = useRef({ country, code: room.code, enabled: autoRecruit })
  useEffect(() => {
    const old = previousPlan.current
    if (old.country === country && old.code === room.code && old.enabled === autoRecruit) return
    previousPlan.current = { country, code: room.code, enabled: autoRecruit }
    if (old.country !== country || old.code !== room.code) return
    const t = tr(lang)
    toast(
      !infantryPlan
        ? t('Otomatik piyade üretimi kapatıldı', 'Infantry auto-training disabled')
        : infantryPlan.remaining
          ? t('Otomatik üretim açık · Piyade kaynak bekliyor', 'Auto-training active · Waiting for resources')
          : t('Otomatik piyade üretimi açık', 'Infantry auto-training enabled'),
    )
  }, [country, room.code, autoRecruit, infantryPlan, lang])
  function trainInfantry(e: MouseEvent<HTMLButtonElement>, repeat: boolean) {
    e.stopPropagation()
    e.currentTarget.blur()
    if (repeat && infantryPlan) {
      send({ type: 'autoRecruit', kind: 'infantry', qty: 0, region: infantryPlan.region })
      return
    }
    const safe = (id: number) => {
      const p = g.provinces[id]
      return p?.owner === country && !p.attacker && p.build.barracks
    }
    const homeBase = g.thrace?.istanbul ?? capital
    const region =
      infantryPlan && safe(infantryPlan.region)
        ? infantryPlan.region
        : safe(homeBase)
          ? homeBase
          : regions.find((r) => safe(r.id))?.id
    if (region === undefined) {
      toast(t('Güvenli bir kışla gerekli', 'A safe barracks is required'))
      return
    }
    send({ type: repeat ? 'autoRecruit' : 'produce', kind: 'infantry', qty: 1, region })
  }
  function toggleWalk() {
    setWalking((v) => {
      const next = !v
      if (!next) walker.recenter = true
      return next
    })
  }
  function toggleAvatar() {
    setShowAvatar((prev) => {
      const next = !prev
      try {
        localStorage.setItem('ballfront:1936:avatar', next ? '1' : '0')
      } catch {}
      toast(
        next
          ? t('3D karakter görünür', '3D character visible')
          : t('Serbest 3D kamera · Karakter gizlendi', 'Free 3D camera · Character hidden'),
      )
      return next
    })
  }
  const danger = lines.fronts[0]
  const [flash, highlight] = useState<{ id: number; units?: number[] }>()
  useEffect(() => {
    if (!flash) return
    const timeout = window.setTimeout(() => highlight(undefined), 3000)
    return () => window.clearTimeout(timeout)
  }, [flash])
  const threats = useRef(new Set<string>())
  useEffect(() => {
    const next = new Set<string>()
    for (const f of lines.fronts) if (f.defense) next.add(f.enemy)
    if (isolated.size) next.add('cut')
    if ([...next].some((key) => !threats.current.has(key))) frontChime()
    threats.current = next
  }, [lines, isolated])
  function visit(id: number, units?: number[]) {
    open(undefined)
    pop(false)
    if (units) setLayer('supply')
    highlight({ id, units })
    if (walking) {
      moveWalkerTo(walker, regions[id].x, regions[id].y)
      return
    }
    go({ ...regions[id], zoom: Math.min(86, Math.max(42, innerWidth / 17)), key: performance.now() })
  }
  // Camera updates must not invalidate the expensive reachable-border search.
  const visibleIds = useMemo(
    () => flash?.units ?? (hasTroops ? allIds : ids),
    [flash, hasTroops, ids, groups, chosen, squad],
  )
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
  function homeView() {
    walker.recenter = false
    if (walking) {
      const dest = g.operation ? missionFocus(g.operation) : regions[capital]
      moveWalkerTo(walker, dest.x, dest.y)
      return
    }
    if (g.operation) go({ ...missionFocus(g.operation), key: performance.now() })
    else focusRegion(capital)
  }
  function choose(selection: number[]) {
    clear()
    const x = g.units.find((u) => u.id === selection[0])
    if (x) select(x.region)
    setChosen(selection)
    if (lesson === 0 && selection.length) send({ type: 'tutorial', action: 'select', ids: selection })
  }
  function chooseSquad(id: number, region: number) {
    clear()
    select(region)
    setSquad(id)
    if (lesson === 0)
      send({
        type: 'tutorial',
        action: 'select',
        ids: groups
          .flat()
          .filter((u) => u.squad === id)
          .map((u) => u.id),
      })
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
    if (k === 'wars') {
      pop(false)
      open(panel === 'wars' ? undefined : 'wars')
      return
    }
    clear()
    if (k === panel) return
    if (k === 'chat') seen(chat.at(-1)?.id || 0)
    if (!['diplomacy', 'region'].includes(k) && p.owner !== country) select(capital)
    if (k === 'navy' && markers[0]?.length === selectedGroups[0]?.length) setLandingId(troopIds[0])
    open(k)
  }
  function dialog(v: boolean) {
    if (room.training && paused !== v) {
      if (local) site?.emit('pause', v)
      else socket.emit('pause')
    }
    confirmDiscard(false)
    options(v)
    setup(false)
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName))
        return
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return
      if (e.key === 'Escape') {
        if (council) return closeCouncil()
        if (officer !== undefined && !paused) return inspect(undefined)
        if (document.querySelector('.deck ~ .shade')) {
          ;(document.querySelector('.deck ~ .shade header button') as HTMLButtonElement)?.click()
          return
        }
        dialog(!(menu || paused))
      }
      if (blocked) return
      if (e.code === 'KeyF') homeView()
      if (e.code === 'KeyM') toggleWalk()
      // Let the same controls handle shortcuts, including the current
      // selection and any open split choices. Do not intercept typing.
      if (['KeyX', 'KeyC', 'KeyH'].includes(e.code)) {
        const key = e.code.slice(3)
        document.querySelector<HTMLButtonElement>('.commandDock > [aria-keyshortcuts="' + key + '"]')?.click()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [menu, paused, capital, blocked, officer, council, walking])
  const members = squad === undefined ? undefined : allIds
  function squadOrder(id: number, action: 'guard' | 'attack', border?: string) {
    // Dispatch from the clicked card's soldiers, even if another commander
    // is selected or shares their province marker.
    const units = g.units.filter((u) => u.owner === country && u.squad === id && landBall(u))
    if (!units.length) return
    chooseSquad(id, units[0].region)
    if (action === 'attack' && lesson === 6) border = lessonTarget
    if (g.operation) border = g.operation.enemy
    if (action === 'attack' && !war.some((pair) => !border || pair.includes(border))) {
      toast(
        mission
          ? t('Hazırlık süresinin bitmesini bekle.', 'Wait for deployment to end.')
          : t('Önce savaş ilan et', 'Declare war first'),
      )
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
      if (a !== 'guard' && a !== 'attack' && a !== 'advance') return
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
      lesson === 6 && a === 'attack' && region === undefined
        ? lessonTarget
        : squad !== undefined && (a === 'attack' || a === 'advance') && region === undefined
          ? me.squadOrders?.[squad]?.border
          : undefined
    send({
      type: 'balls',
      ids: columnIds(hasTroops ? selectedGroups : groups),
      members,
      squad,
      order: a,
      region,
      border,
    })
  }
  function chooseAll() {
    choose(groups.map((row) => row[0].id))
    if (lesson === 1) send({ type: 'tutorial', action: 'all', ids: groups.flat().map((u) => u.id) })
  }
  function fieldOrder(mode: 'attack' | 'guard' | 'advance') {
    if (mode !== 'guard' && !war.length) {
      toast(t('Önce savaş ilan et', 'Declare war first'))
      return
    }
    if (mode === 'advance') {
      order(mode)
      return
    }
    if (!hasTroops) chooseAll()
    setMultiple(false)
    setAim(aim === mode ? undefined : mode)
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
    if (walking) {
      moveWalkerTo(walker, pt.x, pt.y)
      return
    }
    go({ ...pt, key: performance.now() })
  }
  function magnify(by: number) {
    if (walking) zoomWalker(walker, 1 / by)
    else scale({ key: performance.now(), by })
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
  const control = ((count[country] || 0) / landRegions.length) * 100
  const soldiers = groups.reduce((sum, group) => sum + group.length, 0)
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
      {place.city && place.province && place.city !== place.province && <small>{place.province}</small>}
      <div>
        {p.owner && nation[p.owner][lang]} · {label(place.terrain, lang)}
      </div>
      {g.chronicle?.titles[selected] && (
        <small>
          {t('Egemenlik', 'Sovereignty')} · {nation[g.chronicle.titles[selected]][lang]}
        </small>
      )}
      {p.owner && g.countries[p.owner]?.master && (
        <small>
          {t('Bağlı yönetim', 'Subject of')} · {nation[g.countries[p.owner].master!][lang]}
        </small>
      )}
      {p.estimated && (
        <div>
          {t('Tahmini düşman', 'Estimated enemy')} ≈ {p.estimated}
          {p.observed !== undefined
            ? ' · ' + t('Son görüş', 'Last seen') + ' ' + date(p.observed, lang, g.scenario)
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
  const neighbors = useMemo(() => (lesson === 4 ? tutorialNeighbors(g, country) : []), [lesson, g, country])
  const targetName = lessonTarget && nation[lessonTarget]?.[lang]
  const instructions = [
    t(
      'Alttaki 1. Ordu kartının bayrağına veya bir asker topuna dokun.',
      'Tap the flag on the first army card or a troop ball.',
    ),
    t('Komutan menüsünü aç ve Tümü düğmesine bas.', 'Open Commander and press All.'),
    t(
      'Sınıra dağıt kalkanına bas. Tüm sınırlara seçeneğini veya bir sınırı seç.',
      'Press Deploy to borders, then All borders or a frontier.',
    ),
    t(
      'Üretim menüsünde Piyade seç ve Üretime al düğmesine bas.',
      'Select Infantry under Production and press Deploy now.',
    ),
    t(
      'Diplomasi menüsünde bir komşu seç ve Gerekçe oluştur.',
      'Choose a neighbor in Diplomacy and press Justify war.',
    ) +
      ' ' +
      neighbors
        .slice(0, 3)
        .map((id) => nation[id][lang])
        .join(' · '),
    (targetName ?? '') + t(' · Gerekçe hazır olunca Savaş ilan et.', ' · When ready, press Declare war.'),
    (targetName ?? '') +
      t(
        ' · Diplomasi panelini kapat. Ordunu seç ve Otomatik saldır kılıcına bas.',
        ' · Close Diplomacy. Select your army and press Auto attack.',
      ),
  ]
  const hint =
    lesson !== undefined &&
    (guide ? (
      <button className="lessonTip" onClick={() => teach(false)}>
        <GraduationCap />
        {lesson < instructions.length
          ? lesson + 1 + '/7 · ' + instructions[lesson]
          : t('Eğitim tamamlandı', 'Training complete')}
        <X />
      </button>
    ) : (
      <button className="lessonTip" onClick={() => teach(true)}>
        <GraduationCap />
        {t('Eğitim', 'Training')}
      </button>
    ))
  return (
    <main
      className={
        'battle ' +
        (walking ? 'following ' : '') +
        (panel ? (right ? 'hasPanel rightPanel ' : 'hasPanel ') : '') +
        (showDeck ? 'hasDeck ' : '')
      }
    >
      <Scene
        game={g}
        mode="play"
        walker={walker}
        walking={walking}
        showAvatar={showAvatar}
        onWalk={toggleWalk}
        pockets={pockets}
        blocked={blocked}
        lang={lang}
        quality={quality}
        country={country}
        layer={layer}
        pickingRegion={aim === 'move' || !!target}
        unitIds={visibleIds}
        selected={flash?.id ?? selected}
        onRegion={point}
        onUnit={unit}
        onCommander={() => {}}
        onCancel={clear}
        zoom={zoom}
        focus={focus}
        onCamera={(v) => minimap.current?.(v)}
      />
      <header className="glass hud grandHud">
        <div
          className="hudPill treasury"
          title={t('Para ve 10 saniyelik gelir', 'Treasury and income per 10 seconds')}
        >
          <Coins />
          <b>{me.money}</b>
          <small className="hudChip">+{me.income}</small>
        </div>
        <div className="troopBox" data-auto={autoRecruit || undefined}>
          <button
            className="hudPill troopTotal"
            aria-label={t('Hızlı üretim · 1 piyade', 'Quick training · 1 infantry')}
            title={t(
              'Dokunarak 1 piyade eğit · Diğer birlikler için Üretim',
              'Tap for 1 infantry · More units in Production',
            )}
            disabled={blocked || me.fallen}
            onClick={(e) => trainInfantry(e, false)}
          >
            <Shield />
            <b>{soldiers}</b>
            <small className={'hudChip ' + (autoRecruit ? 'autoOn' : '')}>
              {infantryPlan ? t('OTO', 'AUTO') + ' ×' + infantryPlan.qty : t('EĞİT', 'TRAIN')}
            </small>
          </button>
          <button
            type="button"
            className={'autoRecruitBtn' + (autoRecruit ? ' active' : '')}
            aria-pressed={autoRecruit}
            aria-label={t('Otomatik asker üretimi', 'Auto-recruit soldiers')}
            title={
              autoRecruit
                ? t('Otomatik piyade üretimini durdur', 'Stop infantry auto-training')
                : t('Otomatik piyade üretimini başlat', 'Start infantry auto-training') +
                  ' · 1 / ' + autoRecruitPeriod + t(' sn', 's')
            }
            disabled={blocked || me.fallen}
            onClick={(e) => trainInfantry(e, true)}
          >
            <Plus />
          </button>
        </div>
        <div className="hudPill manpower" title={t('İnsan gücü', 'Manpower')}>
          <Users />
          <b>{me.people}</b>
        </div>
        <div className="hudPill petroleum" title={t('Petrol', 'Oil')}>
          <Fuel />
          <b>{me.oil}</b>
        </div>
        <button
          className="hudPill hudNation"
          onClick={(e) => {
            e.currentTarget.blur()
            homeView()
          }}
          title={
            operation
              ? t('Operasyona dön (F)', 'Return to operation (F)')
              : t('Başkente dön (F)', 'Return to capital (F)')
          }
        >
          <CountryOrb id={country} size={26} />
          <span className="nationStack">
            <strong>{home[lang]}</strong>
            <small className="regimeTag">{regimeTag(country, lang)}</small>
          </span>
        </button>
        <div className="dayBox">
          {mission || tutorial ? (
            <div className="hudPill day">
              <CalendarDays />
              {date(g.elapsed, lang)}
            </div>
          ) : (
            <button
              className="hudPill day"
              title={
                g.chronicle
                  ? world
                    ? t('Dünya olayları', 'World events')
                    : t('Avrupa olayları', 'European events')
                  : t('Sefer takvimi', 'Campaign calendar')
              }
              onClick={(e) => {
                e.currentTarget.blur()
                readArticle()
              }}
            >
              <CalendarDays />
              {date(g.elapsed, lang, g.scenario)}
              {pending !== undefined && <i>!</i>}
            </button>
          )}
          {local && (
            <div className="speedBars" role="group" aria-label={t('Oyun hızı', 'Game speed')}>
              {[1, 2, 3, 4, 5].map((level) => (
                <button
                  key={level}
                  type="button"
                  className={speed >= level ? 'on' : ''}
                  aria-label={level + '×'}
                  title={t('Hız ', 'Speed ') + level + '×'}
                  onClick={(e) => {
                    e.currentTarget.blur()
                    setGameSpeed(level)
                  }}
                />
              ))}
            </div>
          )}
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
      {encircledAlert && !menu && !council && (
        <div className="encircledBanner" role="status" aria-live="assertive" aria-atomic="true">
          <div className="encircledCount">{formatHeadcount(encircledAlert.manpower, lang)}</div>
          <div className="encircledTitle">{t('KUŞATILDI!', 'ENCIRCLED!')}</div>
          <div className="encircledSub">{pocketSubtitle(encircledAlert, lang)}</div>
        </div>
      )}
      {!blocked && (
        <WalkControls
          walk={walker}
          map={!walking}
          lang={lang}
          showAvatar={showAvatar}
          onToggleAvatar={toggleAvatar}
        />
      )}
      {coop && !room.training && (!panel || !(panel in tools)) && !finished && (
        <Partners coop={coop} country={country} open={() => showCouncil('team')} />
      )}
      {!panel && !menu && !mission && !tutorial && !instruction && !danger && !flash && !walking && (
        <button
          className="controlMeter"
          onClick={() => tab('rank')}
          title={world ? t('Dünya kontrolü', 'World control') : t('Avrupa kontrolü', 'Europe control')}
        >
          <CountryOrb id={country} size={19} />
          <span>
            <i style={{ width: Math.min(100, control) + '%' }} />
          </span>
          <Crown />
          {control.toFixed(1)}%
        </button>
      )}
      <nav className="rail glass">
        {(Object.keys(tabs) as (keyof typeof tabs)[]).map((k) => {
          const Glyph = tabs[k]
          return (
            <button
              data-panel={k}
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
              data-panel={k}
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
          <Icon
            label={operation ? t('Operasyona dön', 'Return to operation') : t('Başkent', 'Capital')}
            click={homeView}
          >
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
        <MapKeys
          layer={layer}
          lang={lang}
          change={(value) => {
            setLayer(value)
            pop(false)
          }}
        />
        <div className="mini glass">
          <Minimap game={g} country={country} ref={minimap} onFocus={focusPoint} />
        </div>
        {layers && (
          <div className="modes glass stack">
            {views
              .filter((v) => v !== 'sovereignty' || g.chronicle)
              .map((v) => (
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
      <div className="bulletins">
        {g.chronicle && (
          <DispatchAlerts
            h={g.chronicle}
            country={country}
            lang={lang}
            visible={!blocked && !panel && !target && !aim}
            show={readArticle}
          />
        )}
        {!panel && !menu && (
          <div className="ticker">
            {mission && !finished && <MissionHUD game={g} lang={lang} compact={!!operation && !!instruction} />}
            {hint}
            {instruction && (
              <div className="aimOrders">
                <button
                  className="gold"
                  onClick={aim === 'guard' || aim === 'attack' ? () => setAim(undefined) : clear}
                >
                  {instruction}
                  <X />
                </button>
                {(aim === 'guard' || aim === 'attack') && (
                  <button className={aim === 'attack' ? 'danger' : 'success'} onClick={() => deploy()}>
                    {operation
                      ? operation.target
                      : aim === 'attack'
                        ? t('Tüm cephelere', 'All fronts')
                        : t('Tüm sınırlara', 'All borders')}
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
            {flash && (
              <b className="frontFocus" data-region={flash.id}>
                {provinceLabel(flash.id) || '#' + (flash.id + 1)}
              </b>
            )}
            {!instruction && !flash && (danger || isolated.size > 0) && (
              <button className="frontAlert" onClick={() => tab('wars')}>
                <Swords size={15} />
                {danger
                  ? (provinceLabel(danger.ids[0]) || '#' + (danger.ids[0] + 1)) +
                    ' · ' +
                    (danger.defense ? t('Savunma', 'Defense') : t('İşgal', 'Occupation')) +
                    ' ' +
                    Math.floor(g.provinces[danger.ids[0]].capture!) +
                    '%'
                  : null}
                {isolated.size > 0 && (
                  <span>
                    {t('İkmalsiz', 'Cut off')} · {isolated.size}
                  </span>
                )}
              </button>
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
        {newsBanner && !menu && !council && (
          <div className="newsRibbon" role="status" aria-live="polite">
            <span className="ribbonAccent" aria-hidden="true" />
            <p>{newsBanner.text}</p>
          </div>
        )}
      </div>
      {panel && (
        <aside
          className={
            'panel glass ' +
            (right
              ? 'right'
              : panel === 'diplomacy' && !mission
                ? 'foreignOffice'
                : panel === 'produce'
                  ? 'recruitment'
                  : '')
          }
        >
          <header>
            {panel === 'diplomacy' && !mission && <Handshake />}
            {panel === 'produce' && <Shield />}
            <h2>{names[panel]}</h2>
            {panel === 'diplomacy' && !mission && <small>{t('DIŞİŞLERİ', 'FOREIGN OFFICE')}</small>}
            {panel === 'produce' && <small>{t('ASKER EĞİT', 'TRAIN YOUR SOLDIERS')}</small>}
            <Icon label={t('Kapat', 'Close')} click={panel === 'wars' ? () => open(undefined) : clear}>
              <X />
            </Icon>
          </header>
          {mission && !finished && <MissionHUD game={g} lang={lang} compact />}
          {hint}
          <div className="content stack" key={panel}>
            {panel === 'army' ? (
              <Army {...common} groups={groups} choose={choose} />
            ) : panel === 'diplomacy' ? (
              mission ? (
                <>
                  <strong>
                    {missionTitle} · {t('Kurgusal görev', 'Fictional mission')}
                  </strong>
                  <p className="note">
                    {home[lang]} – {nation[operation?.enemy ?? 'bulgaria'][lang]}.{' '}
                    {t(
                      'Diğer ülkeler tarafsız. Bu görevde diplomasi kapalı.',
                      'Other countries remain neutral. Diplomacy is locked for this mission.',
                    )}
                  </p>
                  {regionDetails()}
                </>
              ) : (
                <Diplomacy {...common}>{p.owner === country && regionDetails()}</Diplomacy>
              )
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
                      <small>{date(e.time, lang, g.scenario)}　</small>
                      {e[lang]}
                    </p>
                  ))
                ) : (
                  <p>{t('Yeni bildirim yok.', 'No events yet.')}</p>
                )}
              </>
            ) : panel === 'wars' ? (
              <FrontPanel
                game={g}
                {...{ lang, country, lines, isolated, visit }}
                diplomacy={(target) => {
                  select(nation[target].capital)
                  focusRegion(nation[target].capital)
                  open('diplomacy')
                }}
              />
            ) : panel === 'rank' ? (
              <>
                <span className="note">
                  {operation?.goal[lang] ??
                    (mission
                      ? missionTitle
                      : world
                        ? t('Dünya’nın %75’ini 60 saniye kontrol et.', 'Hold 75% of the world for 60 seconds.')
                        : t('Avrupa’nın %75’ini 60 saniye kontrol et.', 'Hold 75% of Europe for 60 seconds.'))}
                </span>
                {countriesFor(g)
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
      {showDeck && groups.length > 0 && !blocked && (
        <FieldOrders
          lang={lang}
          aim={aim}
          action={fieldOrder}
          all={chooseAll}
          selected={allIds.length}
          total={soldiers}
        />
      )}
      {showDeck && (
        <CommandDeck
          {...common}
          inspect={inspect}
          visit={visit}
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
          all={chooseAll}
        />
      )}
      {!finished && !menu && !paused && council === 'team' && coop && (
        <TeamDialog coop={coop} country={country} game={g} close={closeCouncil} />
      )}
      {!finished &&
        !menu &&
        !paused &&
        council === 'date' &&
        (g.chronicle ? (
          <Gazette
            history={g.chronicle}
            elapsed={g.elapsed}
            lang={lang}
            initial={article}
            close={closeCouncil}
            locate={(point) =>
              go({
                ...point,
                zoom: Math.max(12, Math.min(innerWidth / 24, innerHeight / 13)),
                key: performance.now(),
              })
            }
          />
        ) : (
          <Calendar g={g} close={closeCouncil} />
        ))}
      {officer !== undefined && !council && !menu && !paused && !finished && (
        <Officer game={g} country={country} lang={lang} id={officer} close={() => inspect(undefined)} />
      )}
      {local && !menu && !paused && (saveError || temporary) && (
        <button className="storageNotice" onClick={() => dialog(true)}>
          {t('Kayıt yapılamadı · Seçenekler', 'Could not save · Options')}
        </button>
      )}
      {(menu || paused) && !finished && (
        <Dialog
          title={settings ? t('Ayarlar', 'Settings') : mission ? missionTitle : room.name}
          close={() => dialog(false)}
        >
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
              {local && (
                <div className="saveStatus" role="status">
                  {saving
                    ? t('Kaydediliyor…', 'Saving…')
                    : saveError || temporary
                      ? t(
                          'Kalıcı kayıt yapılamadı. Maç açık kaldı.',
                          'Could not save to this device. Your game is still open.',
                        )
                      : saved
                        ? t('Kaydedildi', 'Saved') + ' · ' + new Date(saved).toLocaleTimeString(lang)
                        : null}
                  {saveError && !saving && (
                    <button onClick={() => site?.emit('save')}>{t('Yeniden dene', 'Retry')}</button>
                  )}
                </div>
              )}
              {!tutorial && !mission && !(local && g.scenario) && <CountrySwitch />}
              <button onClick={() => setup(true)}>{t('Ayarlar', 'Settings')}</button>
              <button disabled={local && saving} onClick={exit} className="danger">
                <LogOut />
                {local ? t('Kaydet ve çık', 'Save and exit') : t('Ana menüye dön', 'Leave for main menu')}
              </button>
              {local && (saveError || temporary) && !saving && (
                <button onClick={() => (discard ? site?.emit('discard') : confirmDiscard(true))}>
                  {discard
                    ? t('Son değişiklikleri kaybetmeyi onayla', 'Confirm losing unsaved progress')
                    : t('Kaydetmeden çık', 'Exit without saving')}
                </button>
              )}
            </>
          )}
        </Dialog>
      )}
      {finished && <Report game={g} country={country} lang={lang} exit={exit} />}
      {!connected && <div className="shade">{t('Yeniden bağlanılıyor…', 'Reconnecting…')}</div>}
    </main>
  )
}

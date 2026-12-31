import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BookOpen, Check, ChevronRight, Clock3, Crosshair, Globe2, Radio, X } from 'lucide-react'
import { Flag, Icon } from './Base'
import { borders, height, mapPoint, nation, regions, width, world } from './atlas'
import {
  categories,
  dayAt,
  type Chapter,
  type Chronicle,
  type Reason,
  type Resolution,
} from './chronicle-types'
import { schedule } from './schedule'
import type { Point } from './contract'
import type { Lang } from './panels'
import { date } from './protocol'
import { daysPerSecond } from './calendar'
import { send } from './store'
import { tr } from './labels'
import './gazette.css'

const index = new Map(schedule.map((e) => [e.id, e]))
const stamp = (e: Chapter, lang: Lang) =>
  date(e.at, lang) + (e.end && e.end !== e.when ? ' – ' + date(dayAt(e.end), lang) : '')
const signed = (n: number) => (n > 0 ? '+' : '') + n
const countryName = (id: string, lang: Lang) => nation[id]?.[lang] ?? id
const reasons: Record<Reason, [string, string]> = {
  legacy: ['Önceki kayıtta bu olay izlenmiyordu.', 'This event predates tracking in this save.'],
  absent: ['İlgili yönetim artık etkin değil.', 'A participating government is no longer active.'],
  condition: [
    'Gerekli siyasi veya askerî koşullar oluşmadı.',
    'Political or military requirements were not met.',
  ],
  control: ['Bölgenin denetimi el değiştirdi.', 'Control of the region has changed.'],
  treaty: [
    'Mevcut diplomatik durum karara izin vermiyor.',
    'Current diplomatic commitments prevent this decision.',
  ],
  refused: ['Taraflardan biri teklifi reddetti.', 'A participant rejected the proposal.'],
  timeout: ['Karar süresi doldu.', 'The decision window expired.'],
  approved: ['Karar yürürlüğe girdi.', 'The decision took effect.'],
  reported: ['Gelişme kayda geçti.', 'The development was recorded.'],
  battle: [
    'Sahadaki sonuç tarihtekinden farklı.',
    'The battlefield outcome differs from the historical one.',
  ],
}
function implication(e: Chapter, lang: Lang) {
  const t = tr(lang)
  const from = countryName(e.from, lang),
    to = countryName(e.to, lang)
  if (e.victor || e.choice === 'report')
    return t(
      'Tarihsel sonuç, seferdeki koşullara bağlıdır.',
      'The historical outcome depends on conditions in this campaign.',
    )
  if (e.id==='anti-comintern'||e.id==='anti-italy')return t('Taraflar diplomatik iş birliğini güçlendirir.','The signatories strengthen diplomatic cooperation.')
  if (e.id==='yugoslavia-coup')return t('Yugoslavya Mihver ittifakından ayrılır.','Yugoslavia leaves the Axis.')
  if (e.id==='indochina-coup')return t('Hindiçin yönetimi Japonya’ya bağlanır.','Indochina becomes a Japanese dependency.')
  if (e.id === 'moscow-peace')
    return t(
      'Kış Savaşı sona erer. Anlaşmadaki Karelya bölgeleri SSCB’ye geçer.',
      'The Winter War ends. Agreed Karelian districts pass to the USSR.',
    )
  if (e.id === 'siam-border')
    return t(
      'Ateşkes sağlanır ve anlaşmadaki bölgeler Tayland’a geçer.',
      'Hostilities end and the agreed territories pass to Siam.',
    )
  if (e.id === 'poland-partition')
    return t(
      'Anlaşma, işgal altındaki Polonya bölgelerini Almanya ile SSCB arasında paylaştırır.',
      'The agreement partitions occupied Polish territories between Germany and the USSR.',
    )
  if (e.id === 'usa-war')
    return t(
      'ABD, Japonya ile savaş durumunu resmen tanır.',
      'The US formally recognises a state of war with Japan.',
    )
  if (e.id === 'rhineland')
    return t(
      'Ren Bölgesi yakınındaki Alman birlikleri moral kazanır. Sınırlar değişmez.',
      'German units near the Rhineland gain morale. Borders remain unchanged.',
    )
  if (e.kind === 'operation' && e.effects.war)
    return t(
      'Harekât savaşa yol açabilir. Bölgeyi birlikler ele geçirmelidir.',
      'The operation can start a war. Troops must secure the area.',
    )
  switch (e.kind) {
    case 'war':
      return t(
        'Savaş başlar. Sınırları orduların ilerleyişi belirler.',
        'War begins. Armies on the ground determine the borders.',
      )
    case 'operation':
      return t(
        'Yakındaki birlikler moral kazanır. Bölgeyi ordular ele geçirmelidir.',
        'Nearby units gain morale. Troops must secure the area.',
      )
    case 'civil':
      return t(
        'Ülke iki yönetime bölünür ve iç savaş başlar.',
        'The country splits between two governments and civil war begins.',
      )
    case 'occupation':
      return t(
        'Askerî denetim değişir. Egemenlik önceki devlette kalır.',
        'Military control changes. Sovereignty remains with the original state.',
      )
    case 'annex':
      return (
        t(
          'Bağımsız yönetim sona erer ve topraklar devredilir.',
          'The independent government ends and its territory is ceded.',
        ) +
        ' ' +
        to +
        ' → ' +
        from
      )
    case 'transfer':
      return (
        t(
          'Anlaşma kapsamındaki bölgelerin egemenliği devredilir.',
          'Sovereignty over the agreed territories changes hands.',
        ) +
        ' ' +
        to +
        ' → ' +
        from
      )
    case 'alliance':
      return t(
        'İttifak, karşılıklı geçiş ve ortak savaş olanağı sağlar.',
        'An alliance allows mutual passage and joint campaigns.',
      )
    case 'independence':
      return t('Bağımsız yönetim kurulur.', 'An independent government is established.') + ' · ' + from
    case 'puppet':
      return (
        t('Bağlı devlet kendi bayrağıyla yönetilir.', 'A dependent state forms under its own flag.') +
        ' · ' +
        from
      )
    case 'switch':
      return t(
        'Eski cepheden ayrılıp karşı tarafta savaşa girilir.',
        'The country changes sides and enters the war.',
      )
    case 'leave':
      return t('İttifakın ortak hareket hakları sona erer.', 'The alliance and its joint action rights end.')
    case 'pact':
      return t(
        'Tarafların birbirine savaş açması engellenir.',
        'The signatories cannot declare war on each other.',
      )
    case 'peace':
      return t(
        'Anlaşmaya katılan taraflar arasında savaş sona erer.',
        'Hostilities end between the signatories.',
      )
    case 'conference':
      return t('Taraflar diplomatik iş birliği kurar.', 'The parties agree to diplomatic cooperation.')
    case 'government':
      return t('Siyasi yönetim değişir.', 'The political leadership changes.')
    default:
      return ''
  }
}

// Historical locator only. Do not read live units or political control from
// this illustration, particularly when consulting an earlier campaign date.
const Locator = memo(function Locator({ event, lang }: { event: Chapter; lang: Lang }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = canvas.current?.getContext('2d')
    if (!c) return
    const center = mapPoint(event.lon, event.lat)
    const w = 480,
      h = 176,
      scale = world ? 14 : 19
    const X = (x: number) => (x - center.x) * scale + w / 2
    const Y = (y: number) => (y - center.y) * scale + h / 2
    c.setTransform(2, 0, 0, 2, 0, 0)
    c.fillStyle = '#a2bab3'
    c.fillRect(0, 0, w, h)
    const line = (points: Point[], off = 0) => {
      c.beginPath()
      for (const p of points) c.lineTo(X(p.x + off), Y(p.y))
    }
    const shifts = world && center.x < 20 ? [-width, 0] : world && center.x > width - 20 ? [0, width] : [0]
    const inside = (p: Point, off: number, margin = 0) =>
      X(p.x + off) > -margin && X(p.x + off) < w + margin && Y(p.y) > -margin && Y(p.y) < h + margin
    const cities: { name: string; x: number; y: number; major: boolean }[] = []
    for (const off of shifts) {
      for (const r of regions) {
        if (!r.home || !inside(r, off, 150)) continue
        line(r.polygon, off)
        c.closePath()
        c.fillStyle = r.home === event.from ? '#c39c77' : r.home === event.to ? '#afae83' : '#e4d6ad'
        c.strokeStyle = c.fillStyle
        c.lineWidth = 0.9
        c.fill()
        c.stroke()
        if (r.city && inside(r, off))
          cities.push({ name: r.city, x: X(r.x + off), y: Y(r.y), major: !!r.capital })
      }
      c.lineWidth = 0.95
      c.strokeStyle = '#493e2ca6'
      for (const b of borders) {
        if (regions[b.a].home === regions[b.b].home || !inside(regions[b.a], off, 150)) continue
        line(b.points, off)
        c.stroke()
      }
    }
    c.strokeStyle = '#34473532'
    c.lineWidth = 0.6
    c.beginPath()
    for (let x = 20; x < w; x += 40) {
      c.moveTo(x, 0)
      c.lineTo(x, h)
    }
    for (let y = 8; y < h; y += 40) {
      c.moveTo(0, y)
      c.lineTo(w, y)
    }
    c.stroke()
    const labels = [
      [w / 2 - 36, h / 2 - 34, w / 2 + 36, h / 2 + 34],
      [0, h - 34, w, h],
      [w - 52, 0, w, 54],
    ]
    c.font = 'italic 13px Georgia, serif'
    c.fillStyle = '#3a382e'
    for (const { name, x, y, major } of cities.sort((a, b) => Number(b.major) - Number(a.major))) {
      const end = x + c.measureText(name).width + 9
      if (
        x < 10 ||
        end > w - 3 ||
        y < 13 ||
        labels.some(([a, b, d, f]) => x - 10 < d && end > a && y - 13 < f && y + 10 > b)
      )
        continue
      labels.push([x - 10, y - 13, end, y + 10])
      c.beginPath()
      c.arc(x, y, major ? 3 : 2, 0, Math.PI * 2)
      c.fill()
      c.fillText(name, x + 6, y + 4)
    }
    c.translate(w / 2, h / 2)
    c.strokeStyle = c.fillStyle = '#942c1e'
    c.lineWidth = 1.6
    c.beginPath()
    c.arc(0, 0, 16, 0, Math.PI * 2)
    c.stroke()
    for (let i = 0; i < 4; i++) {
      c.rotate(Math.PI / 2)
      c.beginPath()
      c.moveTo(0, 11)
      c.lineTo(0, 26)
      c.stroke()
    }
    c.beginPath()
    c.arc(0, 0, 4, 0, Math.PI * 2)
    c.fill()
  }, [event])
  return (
    <figure className="gazetteMap">
      <canvas
        ref={canvas}
        width={960}
        height={352}
        role="img"
        aria-label={event.place + ' · ' + tr(lang)('1936 haritası', '1936 map')}
      />
      <figcaption>
        {event.place} <span>1936</span>
      </figcaption>
      <b aria-hidden="true">{lang === 'tr' ? 'K' : 'N'}</b>
    </figure>
  )
})

type Section = 'journal' | 'future' | 'pending'
function stateText(r: Resolution | undefined, lang: Lang) {
  const t = tr(lang)
  if (!r) return t('Karar bekleniyor', 'Pending')
  if (r.result === 'accepted') return t('Gerçekleşti', 'Enacted')
  if (r.result === 'declined') return t('Reddedildi', 'Declined')
  return t('Koşullar oluşmadı', 'Not triggered')
}

// This list can extend over ten years. Keep it independent from camera ticks
// and from the countdown in the action bar.
const EntryList = memo(function EntryList({
  items,
  lang,
  current,
  pick,
  section,
}: {
  items: { event: Chapter; status: string }[]
  lang: Lang
  current: string
  pick: (id: string) => void
  section: Section
}) {
  const [year, setYear] = useState('')
  const t = tr(lang)
  const years = Array.from(new Set(items.map(({ event }) => event.when.slice(0, 4))))
  return (
    <>
      {years.length > 1 && (
        <select
          className="gazetteYear"
          aria-label={t('Yıl', 'Year')}
          value={year}
          onChange={(e) => setYear(e.target.value)}
        >
          <option value="">{t('Tüm yıllar', 'All years')}</option>
          {years.map((y) => (
            <option key={y}>{y}</option>
          ))}
        </select>
      )}
      <div className="gazetteEntries">
        {items
          .filter(({ event }) => event.when.startsWith(year))
          .map(({ event: e, status }) => (
            <button
              key={e.id}
              onClick={() => pick(e.id)}
              aria-current={e.id === current ? 'true' : undefined}
            >
              <time dateTime={e.when}>{date(e.at, lang)}</time>
              <strong>{e[lang]}</strong>
              {status && <small>{status}</small>}
            </button>
          ))}
        {!items.length && (
          <p>
            {section === 'journal'
              ? t(
                  'Henüz kayıt yok. Tarihler, kararlar ve sonuçlar burada görünecek.',
                  'Dates, decisions and outcomes will appear here as the campaign unfolds.',
                )
              : t('Bu bölümde kayıt yok.', 'No entries in this section.')}
          </p>
        )}
      </div>
    </>
  )
})

function Details({ h, e, lang }: { h: Chronicle; e: Chapter; lang: Lang }) {
  const t = tr(lang),
    resolution: Resolution | undefined = h.outcomes[e.id],
    decision = h.pending.find((p) => p.event === e.id)
  const votes = resolution?.votes ?? decision?.votes ?? []
  const consequence = implication(e, lang)
  const delta = resolution?.tension ?? e.effects.tension
  const relation = resolution ? (resolution.relation ?? 0) : e.effects.relationship
  return (
    <div className="gazetteArticle" key={e.id}>
      <div className="gazetteStrap">
        <span>{e.id.startsWith('anti-')?t('İş birliği paktı','Cooperation pact'):categories[e.kind][lang === 'tr' ? 0 : 1]}</span>
        <time>{stamp(e, lang)}</time>
      </div>
      <h2>{e[lang]}</h2>
      <div className="gazetteParties">
        {e.countries
          .filter((country) => nation[country])
          .map((country) => (
            <span key={country}>
              <Flag id={country} />
              {countryName(country, lang)}
            </span>
          ))}
      </div>
      <div className="gazetteSpread">
        <Locator event={e} lang={lang} />
        <div className="gazetteContext">
          <b>{t('Tarihsel arka plan', 'Historical context')}</b>
          <p>{e.detail[lang]}</p>
        </div>
      </div>
      <section className="gazetteOutcome">
        <div className="gazetteStrap">
          <span>{resolution ? stateText(resolution, lang) : t('Olası sonuç', 'Potential outcome')}</span>
          {resolution && <time>{date(resolution.at, lang)}</time>}
        </div>
        {resolution && resolution.result !== 'accepted' ? (
          <p>{t(...reasons[resolution.reason])}</p>
        ) : (
          <>{(!resolution || e.choice !== 'report') && consequence && <p>{consequence}</p>}</>
        )}
        {(delta !== 0 || relation !== 0 || !!resolution?.land || resolution?.result === 'accepted') && (
          <div className="gazetteImpact">
            <span>
              {t('Gerilim', 'Tension')} <b>{signed(delta)}</b>
            </span>
            {relation !== 0 && (
              <span>
                {t('İlişkiler', 'Relations')} <b>{signed(relation)}</b>
              </span>
            )}
            {!!resolution?.land && (
              <span>
                {t('Etkilenen bölge', 'Regions affected')} <b>{resolution.land}</b>
              </span>
            )}
          </div>
        )}
        {votes.length > 0 && (
          <div className="gazetteVotes">
            {votes.map((v) => (
              <span key={v.country}>
                {v.accept ? <Check /> : <X />} {countryName(v.country, lang)} ·{' '}
                {v.human ? t('Oyuncu', 'Player') : t('Yapay zekâ', 'AI')}
                {!v.human && v.score !== undefined
                  ? ' · ' +
                    t('Kabul olasılığı %' + Math.round(v.score), Math.round(v.score) + '% acceptance chance')
                  : ''}
              </span>
            ))}
          </div>
        )}
        {decision && (
          <p className="gazetteChoice">
            {e.choice === 'agreement'
              ? t(
                  'Anlaşma tarafların onayıyla yürürlüğe girer.',
                  'This agreement requires consent from its signatories.',
                ) + ' '
              : ''}
            {e.alternative === 'neutral'
              ? t(
                  'Reddedersen bu olay savaşa yol açmaz.',
                  'Decline to prevent this event from starting a war.',
                )
              : e.alternative === 'retain'
                ? t('Reddedersen bu kararla sınırlar değişmez.', 'Decline to prevent these border changes.')
                : t('Reddedersen karar uygulanmaz.', 'Decline to block this decision.')}
          </p>
        )}
        {e.requires.length > 0 && (
          <div className="gazetteRequires">
            {t('Ön koşul', 'Requires')} · {e.requires.map((id) => index.get(id)?.[lang] ?? id).join(' · ')}
          </div>
        )}
      </section>
    </div>
  )
}

export function Gazette({
  history: h,
  elapsed,
  lang,
  initial,
  close,
  locate,
}: {
  history: Chronicle
  elapsed: number
  lang: Lang
  initial?: string
  close: () => void
  locate: (p: Point) => void
}) {
  const t = tr(lang),
    title = world ? t('Dünya olayları', 'World events') : t('Avrupa olayları', 'European events')
  const first = h.pending[0]?.event
  const latest = initial ?? first ?? Object.keys(h.outcomes).at(-1)
  const [section, setSection] = useState<Section>(
    first && latest === first ? 'pending' : latest ? 'journal' : 'future',
  )
  const [choice, choose] = useState<string | undefined>(latest)
  const [list, openList] = useState(false)
  const dialog = useRef<HTMLElement>(null)
  useEffect(() => {
    const old = document.activeElement
    dialog.current?.focus()
    return () => {
      if (old instanceof HTMLElement) old.focus()
    }
  }, [])
  useEffect(() => {
    if (first) {
      setSection('pending')
      choose(first)
      openList(false)
    }
  }, [first])
  // Resolutions are append-only. Avoid formatting hundreds of historical
  // dates on a new camera frame or a one-second change in the countdown.
  const resolved = Object.keys(h.outcomes).length
  const requests = h.pending.map((p) => p.id).join(',')
  const items = useMemo(() => {
    if (section === 'pending')
      return h.pending
        .map((p) => ({ event: index.get(p.event)!, status: t('Yanıtın bekleniyor', 'Your decision') }))
        .filter((r) => r.event)
    if (section === 'journal')
      return Object.entries(h.outcomes)
        .reverse()
        .map(([id, r]) => ({ event: index.get(id)!, status: stateText(r, lang) }))
        .filter((row) => row.event)
    return schedule.slice(h.cursor).map((event) => ({ event, status: '' }))
  }, [resolved, requests, h.cursor, section, lang])
  const entry = (choice ? index.get(choice) : undefined) ?? items[0]?.event
  const pending = h.pending.find((p) => p.event === entry?.id)
  const point = entry && mapPoint(entry.lon, entry.lat)
  const canLocate = point && point.x >= 0 && point.y >= 0 && point.x <= width && point.y <= height
  const chooseEntry = useCallback((id: string) => {
    choose(id)
    openList(false)
  }, [])
  const answer = (accept: boolean) => {
    if (!pending || pending.until <= elapsed) return
    send({ type: 'history', id: pending.id, accept })
    close()
  }
  return (
    <div
      className="shade gazetteShade"
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section
        role="dialog"
        tabIndex={-1}
        ref={dialog}
        aria-modal="true"
        onKeyDown={(ev) => {
          if (ev.key !== 'Tab') return
          const nodes = Array.from(ev.currentTarget.querySelectorAll<HTMLElement>('button,select')).filter(
            (n) => n.offsetParent,
          )
          const start = nodes.at(0),
            end = nodes.at(-1)
          if (!start || !end) return
          if (ev.shiftKey && (ev.target === start || ev.target === ev.currentTarget)) {
            end.focus()
            ev.preventDefault()
          } else if (!ev.shiftKey && ev.target === end) {
            start.focus()
            ev.preventDefault()
          }
        }}
        aria-label={title}
        className={'gazette' + (list ? ' listOpen' : '')}
      >
        <header>
          <div>
            <BookOpen />
            <h2>{title}</h2>
          </div>
          <span>
            {date(elapsed, lang)}{' '}
            <span>
              ·{' '}
              {t('Sefer', 'Campaign')}
            </span>
          </span>
          <div className="gazettePressure" title={t('Dünya gerilimi', 'World tension')}>
            <Globe2 />
            {t('Gerilim', 'Tension')} <b>{h.tension}/100</b>
          </div>
          <Icon click={close} label={t('Kapat', 'Close')}>
            <X />
          </Icon>
        </header>
        <div className="gazetteBody">
          <nav aria-label={title}>
            <div className="gazetteTabs">
              {(['journal', 'future', 'pending'] as const).map((tab) => (
                <button
                  key={tab}
                  aria-pressed={section === tab}
                  onClick={() => {
                    setSection(tab)
                    choose(undefined)
                  }}
                >
                  {tab === 'journal'
                    ? t('Günlük', 'Journal')
                    : tab === 'future'
                      ? t('Takvim', 'Schedule')
                      : t('Karar', 'Decide') + ' ' + h.pending.length}
                </button>
              ))}
            </div>
            <EntryList
              key={section}
              section={section}
              items={items}
              lang={lang}
              current={entry?.id ?? ''}
              pick={chooseEntry}
            />
            <div className="gazetteClock">
              {pending && (
                <b>{t('Süren dolarsa karar reddedilir.', 'The decision expires if you do not answer.')}</b>
              )}
              {t(
                '1 oyun saniyesi = ' + daysPerSecond + ' gün',
                '1 simulation second = ' + daysPerSecond + ' days',
              )}
            </div>
          </nav>
          <div className="gazetteSheet">
            <button className="gazetteMobile" onClick={() => openList(true)}>
              <BookOpen />
              {t('Günlük ve takvim', 'Journal and schedule')}
              {h.pending.length > 0 ? ' · ' + h.pending.length + ' ' + t('karar', 'pending') : ''}
              <ChevronRight />
            </button>
            {entry ? (
              <Details h={h} e={entry} lang={lang} />
            ) : (
              <p>
                {t(
                  'Burada henüz bir kayıt yok. Diğer sekmelerden takvime veya önceki olaylara bakabilirsin.',
                  'No entries yet. Choose another tab to see the schedule or past events.',
                )}
              </p>
            )}
            <footer>
              {pending ? (
                <>
                  <span>
                    <Clock3 />
                    {Math.max(0, Math.ceil(pending.until - elapsed))} {t('sn', 'sec')}
                  </span>
                  <button onClick={() => answer(false)} className="historyNo">
                    <X />
                    {t('Reddet', 'Decline')}
                  </button>
                  <button onClick={() => answer(true)} className="historyYes">
                    <Check />
                    {t('Kabul et', 'Accept')}
                  </button>
                </>
              ) : (
                <>
                  {entry && point && canLocate && (
                    <button
                      onClick={() => {
                        locate(point)
                        close()
                      }}
                    >
                      <Crosshair />
                      {t('Haritada göster', 'Show on map')}
                    </button>
                  )}
                  <button className="gazetteContinue" onClick={close}>
                    {t('Devam et', 'Continue')}
                    <ChevronRight />
                  </button>
                </>
              )}
            </footer>
          </div>
        </div>
      </section>
    </div>
  )
}

// Briefs never interrupt a move and never replay a saved campaign's archive.
// Decisions use the separate, explicit response dialog above.
export function DispatchAlerts({
  h,
  country,
  lang,
  visible,
  show,
}: {
  h: Chronicle
  country: string
  lang: Lang
  visible: boolean
  show: (id: string) => void
}) {
  const previous = useRef(h.outcomes)
  const [queue, publish] = useState<string[]>([])
  const head = queue[0]
  const t = tr(lang)
  useEffect(() => {
    const old = previous.current
    previous.current = h.outcomes
    const added = Object.keys(h.outcomes).filter((id) => {
      if (Object.hasOwn(old, id)) return false
      const event = index.get(id),
        result = h.outcomes[id]
      return (
        !!event &&
        (result.votes.some((v) => v.country === country && v.human) ||
          (event.importance === 3 && result.result === 'accepted'))
      )
    })
    if (added.length) publish((q) => [...q, ...added])
  }, [h.outcomes, country])
  const petition = h.pending[0]
  const pendingEvent = petition && index.get(petition.event)
  useEffect(() => {
    // Don't consume queued news while a decision or panel takes the slot.
    if (!head || !visible || pendingEvent) return
    const timer = window.setTimeout(() => publish((q) => (q[0] === head ? q.slice(1) : q)), 7000)
    return () => clearTimeout(timer)
  }, [head, visible, pendingEvent])
  if (visible && pendingEvent) return (
    <div className="dispatchAlert" role="status">
      <button type="button" onClick={() => show(pendingEvent.id)}>
        <Clock3 />
        <span>
          <small>{t('Karar bekleniyor', 'Decision required')} · {date(pendingEvent.at, lang)}</small>
          <b>{pendingEvent[lang]}</b>
          <span className="dispatchNotes">{pendingEvent.place} · {t('Karar ver', 'Decide')}</span>
        </span>
        <ChevronRight />
      </button>
    </div>
  )
  const e = index.get(head)
  if (!e || !visible || !h.outcomes[head]) return null
  const resolution = h.outcomes[head]
  return (
    <div className="dispatchAlert" role="status">
      <button
        onClick={() => {
          publish((q) => q.slice(1))
          show(e.id)
        }}
      >
        <Radio />
        <span>
          <small>
            {date(e.at, lang)} · {stateText(resolution, lang)}
          </small>
          <b>{e[lang]}</b>
          <span className="dispatchNotes">
            {e.countries
              .filter((id) => nation[id])
              .map((id) => (
                <Flag key={id} id={id} />
              ))}{' '}
            {e.place} · {t('Gerilim', 'Tension')} {signed(resolution.tension)}
          </span>
        </span>
        <ChevronRight />
      </button>
      <Icon click={() => publish((q) => q.slice(1))} label={t('Bildirimi kapat', 'Dismiss notification')}>
        <X />
      </Icon>
    </div>
  )
}

import { memo, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Coins,
  UserMinus,
  CheckCheck,
  Crosshair,
  Footprints,
  LocateFixed,
  MapPin,
  MousePointer2,
  OctagonPause,
  Scissors,
  Shield,
  ShieldCheck,
  Swords,
  Truck,
  Undo2,
  X,
  ChevronsRight,
} from 'lucide-react'
import { Portrait, flagURL } from './Models'
import { Icon } from './Base'
import { regions, provinceLabel } from './atlas'
import { stats, config } from './balance'
import { send } from './store'
import { land, type Order, type Unit, type Game } from './contract'
import { label, tr } from './labels'
import type { Common, Lang } from './panels'

function name(units: Unit[], lang: Lang) {
  return units.length === 1 ? label(units[0].kind, lang) : units.length + tr(lang)(' asker', ' troops')
}
function location(id: number) {
  return provinceLabel(id) || '#' + (id + 1)
}
function Ball({ country, count }: { country: string; count: number }) {
  return (
    <span className="unitOrb" aria-hidden="true" style={{ backgroundImage: 'url(' + flagURL(country) + ')' }}>
      {count > 1 && <b>{count}</b>}
    </span>
  )
}
function status(game: Game, us: Unit[], lang: Lang) {
  const t = tr(lang)
  const orders = new Set(us.map((u) => u.commander).filter((id) => id !== undefined))
  const instructions = game.commanders.filter((c) => orders.has(c.id))
  const eta = instructions.reduce((max, c) => Math.max(max, c.eta || 0), 0)
  const kinds = new Set(instructions.map((c) => c.order))
  const order =
    kinds.size > 1
      ? t('Farklı emirler', 'Mixed orders')
      : instructions.length
        ? label(instructions[0].order, lang)
        : us.some((u) => u.path.length)
          ? t('Yolda', 'Moving')
          : t('Hazır', 'Ready')
  return order + (eta ? ' · ' + Math.ceil(eta) + 's' : '')
}
type Groups = { groups: Unit[][] }
export function Army({
  game,
  country,
  focus,
  lang,
  groups,
  choose,
}: Common & Groups & { choose: (ids: number[]) => void }) {
  const t = tr(lang)
  const total = groups.reduce((n, row) => n + row.length, 0)
  return (
    <>
      <div className="line">
        <strong>
          {total} {t('asker', 'troops')} · {groups.length} {t('top', 'balls')}
        </strong>
        {groups.length > 0 && (
          <button className="gold push" onClick={() => choose(groups.map((row) => row[0].id))}>
            <CheckCheck />
            {t('Tümünü seç', 'Select all')}
          </button>
        )}
      </div>
      <div className="note">
        {groups.length
          ? t(
              'Bir top seç. Aynı şehre gönderdiğin askerler birleşir.',
              'Select a ball. Troops sent to the same city join together.',
            )
          : t('Üretimden kara birliği eğit.', 'Recruit land units in Production.')}
      </div>
      {groups.map((row) => {
        const u = row[0]
        return (
          <button
            className="armyRow"
            key={u.id}
            onClick={() => {
              focus(u.region)
              choose([u.id])
            }}
          >
            <Ball country={country} count={row.length} />
            <span>
              {name(row, lang)} · #{u.id}
              <small>
                {location(u.region)} · {status(game, row, lang)}
              </small>
            </span>
            <ArrowRight className="push" />
          </button>
        )
      })}
    </>
  )
}
const inventory = {
  infantry: Footprints,
  motor: Truck,
  tank: Shield,
  heavy: ShieldCheck,
  artillery: Crosshair,
}
const manual = { move: MapPin, defend: Shield, advance: ChevronsRight, stop: OctagonPause, retreat: Undo2 }
type DeckProps = Common &
  Groups & {
    framing: { deckHeight: number }
    selectedGroups: Unit[][]
    pickBall: (head: number) => void
    chooseSquad: (id: number, region: number) => void
    squad?: number
    merge?: () => void
    fullStack: boolean
    dismissAim: () => void
    aim?: Order
    close: () => void
    order: (a: Order, region?: number) => void
    split: (percent: 25 | 50 | 75) => void
    multiple: boolean
    toggle: () => void
    all: () => void
  }
type SoldierProps = {
  id: number
  stack: number
  size: number
  kind: (typeof land)[number]
  health: number
  place: string
  lang: Lang
  pressed: boolean
  left: boolean
  right: boolean
}
// Keep hundreds of offscreen portraits stable as the simulation advances.
const Soldier = memo(function Soldier({
  id,
  stack,
  size,
  kind,
  health,
  place,
  lang,
  pressed,
  left,
  right,
}: SoldierProps) {
  const Glyph = inventory[kind]
  const group = size > 1 ? ' · ' + size + tr(lang)(' asker birlikte', ' troops together') : ''
  const title =
    label(kind, lang) + ' #' + id + ' · ' + place + ' · ' + health + '/' + stats[kind].hp + ' HP' + group
  const fraction = health / stats[kind].hp
  return (
    <button
      className={'soldier' + (left ? ' linkedLeft' : '') + (right ? ' linkedRight' : '')}
      aria-pressed={pressed}
      data-id={id}
      data-stack={stack}
      title={title}
      aria-label={title}
    >
      <span className="unitOrb">
        <Glyph />
      </span>
      <span className="strength">
        <span
          style={{
            transform: 'scaleX(' + fraction + ')',
            background: fraction < 0.3 ? '#fc8574' : fraction < 0.65 ? '#ffca63' : '#69deaa',
          }}
        />
      </span>
    </button>
  )
})

function TroopStrip({
  groups,
  selectedGroups,
  lang,
  country,
  pickBall,
}: Pick<DeckProps, 'groups' | 'selectedGroups' | 'lang' | 'country' | 'pickBall'>) {
  const strip = useRef<HTMLDivElement>(null)
  const pressed = new Set(selectedGroups.flatMap((row) => row.map((u) => u.id)))
  const lead = selectedGroups.length === 1 ? selectedGroups[0][0].id : undefined
  const total = groups.reduce((count, row) => count + row.length, 0)
  const [overflow, setOverflow] = useState(false)
  // A split changes the selected stack, but the map and the strip always select
  // the same group. Keep the first member in view without scrolling the page.
  useLayoutEffect(() => {
    const row = strip.current!
    if (!lead) return
    const ball = row.querySelector<HTMLElement>('[data-id="' + lead + '"]')
    if (!ball) return
    const box = row.getBoundingClientRect(),
      item = ball.getBoundingClientRect()
    if (item.left < box.left) row.scrollLeft += item.left - box.left
    if (item.right > box.right) row.scrollLeft += item.right - box.right
  }, [lead, overflow])
  useLayoutEffect(() => {
    const row = strip.current!,
      track = row.parentElement!
    function update() {
      setOverflow(row.scrollWidth > track.clientWidth + 1)
    }
    const observer = new ResizeObserver(update)
    observer.observe(track)
    update()
    return () => observer.disconnect()
  }, [total])
  const t = tr(lang)
  const scroll = (dir: number) => {
    const row = strip.current!
    row.scrollBy({ left: dir * row.clientWidth * 0.85, behavior: 'smooth' })
  }
  return (
    <div className="troopTrack">
      {overflow && (
        <Icon label={t('Önceki askerler', 'Previous troops')} click={() => scroll(-1)}>
          <ChevronLeft />
        </Icon>
      )}
      <div
        className="troopStrip"
        role="group"
        aria-label={t('Kara askerleri', 'Ground troops')}
        ref={strip}
        style={{ '--troop-flag': 'url(' + flagURL(country) + ')' } as CSSProperties}
        onClick={(event) => {
          const button = (event.target as Element).closest<HTMLButtonElement>('button.soldier')
          if (button?.dataset.stack) pickBall(Number(button.dataset.stack))
        }}
      >
        {groups.map((row) =>
          row.map((soldier, i) => (
            <Soldier
              key={soldier.id}
              id={soldier.id}
              stack={row[0].id}
              size={row.length}
              kind={soldier.kind as (typeof land)[number]}
              health={Math.ceil(soldier.hp)}
              place={location(soldier.region)}
              lang={lang}
              pressed={pressed.has(soldier.id)}
              left={i > 0}
              right={i < row.length - 1}
            />
          )),
        )}
      </div>
      {overflow && (
        <Icon label={t('Sonraki askerler', 'Next troops')} click={() => scroll(1)}>
          <ChevronRight />
        </Icon>
      )}
    </div>
  )
}

function SquadPanel({
  groups,
  country,
  game,
  lang,
  selectedGroups,
  chooseSquad,
  done,
}: Pick<DeckProps, 'groups' | 'country' | 'game' | 'lang' | 'selectedGroups' | 'chooseSquad'> & {
  done: () => void
}) {
  const t = tr(lang)
  const [value, rename] = useState('')
  const army = groups.flat()
  const squads = new Map<number, Unit[]>()
  for (const unit of army) {
    if (unit.squad === undefined) continue
    const row = squads.get(unit.squad) ?? []
    row.push(unit)
    squads.set(unit.squad, row)
  }
  const selected = selectedGroups.length ? selectedGroups.flat() : army
  const existing = selected[0]?.squad
  const duplicate =
    existing !== undefined &&
    selected.length === squads.get(existing)?.length &&
    selected.every((unit) => unit.squad === existing)
  const names = new Set(Array.from(squads.values(), (units) => units[0].squadName))
  const placeholder = (n: number) => t(n + '. Ordu', 'Army ' + n)
  let index = 1
  while (names.has(placeholder(index))) index++
  const name = value.trim() || placeholder(index)
  const issue =
    selected.length > config.capacity
      ? t('En çok 10 asker seç. Büyük topları önce böl.', 'Select up to 10 troops. Split large stacks first.')
      : duplicate
        ? t('Bu askerler zaten aynı komutana bağlı.', 'These troops already share a commander.')
        : game.countries[country].money < config.commander
          ? t('Yeterli para yok.', 'Not enough funds.')
          : !/^[\p{Letter}\p{Number} ._'-]+$/u.test(name)
            ? t('Geçersiz ad.', 'Invalid name.')
            : undefined
  return (
    <div className="squadPanel">
      <div className="squadHeading">
        <strong>{t('Komutan', 'Commander')}</strong>
        <span>
          {selected.length}/{config.capacity} {t('asker', 'troops')}
        </span>
        <span>
          <Coins />
          {config.commander}
        </span>
        <Icon label={t('Kapat', 'Close')} click={done}>
          <X />
        </Icon>
      </div>
      {squads.size > 0 && (
        <div className="squadList">
          {Array.from(squads, ([id, row]) => (
            <div key={id} className="squadRow">
              <button
                className="squadPick"
                onClick={() => {
                  chooseSquad(id, row[0].region)
                  done()
                }}
              >
                <span>{row[0].squadName}</span>
                <b>
                  {row.length}/{config.capacity}
                </b>
              </button>
              <button
                className="squadDisband"
                title={t('Komutanı kaldır', 'Dismiss commander')}
                aria-label={t('Komutanı kaldır', 'Dismiss commander') + ' · ' + row[0].squadName}
                onClick={() => send({ type: 'disband', id })}
              >
                <UserMinus />
              </button>
            </div>
          ))}
        </div>
      )}
      <form
        className="squadCreate"
        onSubmit={(e) => {
          e.preventDefault()
          if (issue) return
          send({ type: 'squad', ids: selected.map((u) => u.id), name })
          rename('')
        }}
      >
        <input
          value={value}
          onChange={(e) => rename(e.target.value)}
          aria-label={t('Komutan adı', 'Commander name')}
          maxLength={26}
          placeholder={placeholder(index)}
        />
        <button className="gold" disabled={!!issue}>
          {t('Komutan oluştur', 'Create commander')}
        </button>
      </form>
      <small>
        {issue ||
          (selected.some((u) => u.squad !== undefined)
            ? t(
                'Seçilen askerler yeni komutana geçer.',
                'Selected troops will transfer to the new commander.',
              )
            : t('Komutanı seçip sınır veya saldırı emri ver.', 'Select a commander to deploy or attack.'))}
      </small>
    </div>
  )
}

export function CommandDeck({
  framing,
  game,
  country,
  lang,
  groups,
  selectedGroups,
  pickBall,
  chooseSquad,
  squad,
  fullStack,
  merge,
  dismissAim,
  aim,
  close,
  order,
  split,
  focus,
  multiple,
  toggle,
  all,
}: DeckProps) {
  const t = tr(lang),
    l = (k: string) => label(k, lang)
  const [managing, manage] = useState(false)
  const done = () => manage(false)
  const deck = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = deck.current!
    const parent = element.parentElement!
    function resize() {
      framing.deckHeight = element.offsetHeight
      parent.style.setProperty('--deck-height', framing.deckHeight + 'px')
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    return () => {
      observer.disconnect()
      framing.deckHeight = 0
      parent.style.removeProperty('--deck-height')
    }
  }, [framing])
  const members = selectedGroups.flat()
  const single = selectedGroups.length === 1
  const u = members[0],
    n = members.length
  const hp = members.reduce((a, b) => a + b.hp, 0),
    full = members.reduce((a, b) => a + stats[b.kind].hp, 0)
  const pathOrder = status(game, members, lang)
  const occupied = new Map<number, number>()
  for (const row of groups) occupied.set(row[0].region, (occupied.get(row[0].region) ?? 0) + row.length)
  const cities = n ? regions.filter((r) => r.city && game.provinces[r.id].owner === country) : []
  const canSplit = fullStack && n > 1 && !managing
  return (
    <div
      className={
        'glass deck ballDeck' +
        (canSplit || (merge && !managing) ? ' canSplit' : '') +
        (n ? '' : ' overview') +
        (managing ? ' managing' : '')
      }
      ref={deck}
    >
      {managing ? (
        <SquadPanel
          groups={groups}
          selectedGroups={selectedGroups}
          game={game}
          country={country}
          lang={lang}
          chooseSquad={chooseSquad}
          done={done}
        />
      ) : n === 0 ? (
        <div className="ballSummary">
          <strong>{t('Tüm ordu', 'Entire army')}</strong>
          <span>
            {groups.reduce((acc, row) => acc + row.length, 0) +
              t(' asker', ' troops') +
              ' · ' +
              groups.length +
              t(' top', ' balls')}
          </span>
          <button className="push" onClick={all}>
            <CheckCheck />
            {t('Tümü', 'All')}
          </button>
        </div>
      ) : (
        <div className="ballSummary">
          <button
            className="ballLocation"
            onClick={() => focus(u.region)}
            aria-label={t('Seçilene git', 'Center on selection')}
          >
            <Ball country={country} count={single ? n : 1} />
            <span>
              <strong>
                {squad !== undefined
                  ? u.squadName + ' · ' + n
                  : single
                    ? name(members, lang)
                    : n + t(' asker', ' troops') + ' · ' + selectedGroups.length + t(' top', ' balls')}
              </strong>
              <small>
                {single ? location(u.region) + ' · ' : ''}
                {pathOrder}
              </small>
            </span>
            <LocateFixed />
          </button>
          <div className="composition" title={members.map((m) => label(m.kind, lang)).join(', ')}>
            {land.map((k) => {
              const count = members.filter((m) => m.kind === k).length
              const Glyph = inventory[k]
              return count ? (
                <span title={l(k)} key={k}>
                  <Glyph />
                  {count}
                </span>
              ) : null
            })}
            <small>
              {Math.ceil(hp)}/{full} HP
            </small>
          </div>
          {squad === undefined && (
            <button className={multiple ? 'active' : ''} aria-pressed={multiple} onClick={toggle}>
              <MousePointer2 />
              {t('Çoklu seç', 'Multi-select')}
            </button>
          )}
          <button onClick={all}>
            <CheckCheck />
            {t('Tümü', 'All')}
          </button>
          <Icon label={t('Seçimi kaldır', 'Deselect')} click={close}>
            <X />
          </Icon>
        </div>
      )}
      {merge && !managing && (
        <div className="divide merge">
          <button onClick={merge}>
            <CheckCheck /> {t('Birleştir', 'Merge')}
          </button>
        </div>
      )}
      {canSplit && (
        <div className="divide">
          <strong>
            <Scissors />
            {t('Böl', 'Split')}
          </strong>
          {([25, 50, 75] as const).map((percent) => {
            const part = Math.max(1, Math.min(n - 1, Math.floor((n * percent) / 100)))
            const text = lang === 'tr' ? '%' + percent : percent + '%'
            return (
              <button key={percent} aria-label={t('Böl ', 'Split ') + text} onClick={() => split(percent)}>
                {text}
                <small>
                  {part} + {n - part}
                </small>
              </button>
            )
          })}
        </div>
      )}
      {n > 0 && !managing && (
        <div className="soldierOrders">
          <select
            value=""
            aria-label={t('Şehre gönder', 'Send to city')}
            onChange={(e) => {
              if (e.target.value) order('move', Number(e.target.value))
            }}
            disabled={!cities.length}
          >
            <option value="" disabled>
              {t('Şehre gönder', 'Send to city')}
            </option>
            {cities.map((city) => (
              <option key={city.id} value={city.id}>
                {city.city}
                {occupied.has(city.id) ? ' · ' + occupied.get(city.id) + ' ' + t('asker', 'troops') : ''}
              </option>
            ))}
          </select>
          {(Object.keys(manual) as (keyof typeof manual)[]).map((k) => {
            const Glyph = manual[k]
            return (
              <button className={aim === k ? 'active' : ''} key={k} onClick={() => order(k)}>
                <Glyph />
                {l(k)}
              </button>
            )
          })}
        </div>
      )}
      <div className="ballActions">
        <TroopStrip
          groups={groups}
          selectedGroups={selectedGroups}
          lang={lang}
          country={country}
          pickBall={(head) => {
            done()
            pickBall(head)
          }}
        />
        <div className="automatic">
          <button
            className="advisor"
            aria-expanded={managing}
            onClick={() => {
              dismissAim()
              manage(!managing)
            }}
          >
            <div>
              <Portrait country={country} />
            </div>
            <span>{t('Komutan', 'Commander')}</span>
          </button>
          <button
            className="success"
            aria-pressed={aim === 'guard'}
            onClick={() => {
              done()
              order('guard')
            }}
          >
            <ShieldCheck />
            {t('Sınıra dağıt', 'Deploy to borders')}
          </button>
          <button
            className="danger"
            onClick={() => {
              done()
              order('attack')
            }}
          >
            <Swords />
            {t('Otomatik saldır', 'Auto attack')}
          </button>
        </div>
      </div>
    </div>
  )
}

import { memo, useEffect, useMemo, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Coins,
  UserMinus,
  CheckCheck,
  Crosshair,
  Footprints,
  Pencil,
  Plus,
  Ellipsis,
  Medal,
  Unplug,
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
import { nation, regions, provinceLabel } from './atlas'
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
              'Aynı bölgede toplanan askerler tek topta görünür. Komutan gerektiğinde onları otomatik dağıtır.',
              'Troops gathered in one province share a ball. Commanders deploy them automatically as needed.',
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
    selectedGroups: Unit[][]
    pickBall: (head: number) => void
    visit: (id: number, units: number[]) => void
    inspect: (id: number) => void
    chooseSquad: (id: number, region: number) => void
    squadOrder: (id: number, action: 'guard' | 'attack', border?: string) => void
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
              place={[location(soldier.region), soldier.squadName].filter(Boolean).join(' · ')}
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

type Squad = { units: Unit[]; size: number; name: string }
type RosterProps = Pick<
  DeckProps,
  'groups' | 'selectedGroups' | 'game' | 'country' | 'lang' | 'chooseSquad' | 'pickBall' | 'all' | 'squad'
> & {
  squads: Map<number, Squad>
  done: () => void
}
function SquadPanel({
  groups,
  selectedGroups,
  country,
  game,
  lang,
  chooseSquad,
  pickBall,
  all,
  squad,
  squads,
  done,
}: RosterProps) {
  const t = tr(lang)
  const [editing, edit] = useState<number | 'new'>()
  const [value, rename] = useState('')
  const selected = selectedGroups.flat()
  const existing = selected[0]?.squad
  const whole =
    existing !== undefined &&
    selected.length === squads.get(existing)?.size &&
    selected.every((u) => u.squad === existing)
  const current = typeof editing === 'number' ? squads.get(editing) : undefined
  const create = editing === 'new' && selected.length > 0 && !whole
  const name = value.trim()
  const issue =
    create && selected.length > config.capacity
      ? t('Seçimi 10 askere indir veya topu böl.', 'Choose up to 10 troops or split the stack.')
      : create && game.countries[country].money < config.commander
        ? t('Yeterli para yok.', 'Not enough funds.')
        : name && !/^[\p{Letter}\p{Number} ._'-]+$/u.test(name)
          ? t('Geçersiz ad.', 'Invalid name.')
          : undefined
  const total = groups.reduce((count, row) => count + row.length, 0)
  return (
    <section className="commandPop squadPanel" aria-label={t('Komutanlar', 'Commanders')}>
      {current || create ? (
        <>
          <header>
            <Icon label={t('Geri', 'Back')} click={() => edit(undefined)}>
              <ChevronLeft />
            </Icon>
            <strong>{current?.name ?? t('Komutan oluştur', 'Create commander')}</strong>
            {create && (
              <span>
                <Coins />
                {config.commander}
              </span>
            )}
          </header>
          <form
            className="squadCreate"
            onSubmit={(e) => {
              e.preventDefault()
              if (!name || issue || current?.name === name) return
              const units = current?.units ?? selected
              send({
                type: 'squad',
                ids: units.map((u) => u.id),
                name,
                ...(typeof editing === 'number' ? { rename: editing } : {}),
              })
              edit(undefined)
            }}
          >
            <input
              value={value}
              onChange={(e) => rename(e.target.value)}
              aria-label={t('Komutan adı', 'Commander name')}
              maxLength={26}
              placeholder={t('Komutan adı', 'Commander name')}
            />
            <button
              className="gold"
              disabled={
                !!issue ||
                !name ||
                current?.name === name ||
                (current && current.units.length !== current.size)
              }
            >
              {create ? t('Oluştur', 'Create') : t('Kaydet', 'Save')}
            </button>
          </form>
          {issue && <small>{issue}</small>}
          {create && !issue && (
            <small>
              {selected.length} {t('asker yeni komutana geçer.', 'troops will transfer.')}
            </small>
          )}
          {current && typeof editing === 'number' && (
            <>
              {current.units.length !== current.size && (
                <small>
                  {t('Denizdeki askerlerin karaya çıkmasını bekle.', 'Wait for the troops at sea to land.')}
                </small>
              )}
              <button
                className="squadDisband"
                onClick={() => {
                  send({ type: 'disband', id: editing })
                  edit(undefined)
                }}
              >
                <UserMinus />
                {t('Komutanı kaldır', 'Dismiss commander')}
              </button>
            </>
          )}
        </>
      ) : (
        <>
          <header>
            <strong>{t('Komutanlar', 'Commanders')}</strong>
            <button
              onClick={() => {
                all()
                done()
              }}
            >
              <CheckCheck />
              {t('Tümü', 'All')} · {total}
            </button>
            <Icon label={t('Kapat', 'Close')} click={done}>
              <X />
            </Icon>
          </header>
          <div className="squadList">
            {Array.from(squads, ([id, row]) => (
              <div className="squadRow" key={id}>
                <button
                  className="squadPick"
                  aria-pressed={squad === id}
                  disabled={!row.units.length}
                  onClick={() => {
                    chooseSquad(id, row.units[0].region)
                    done()
                  }}
                >
                  <Medal />
                  <span>{row.name}</span>
                  <b>
                    {row.size}/{config.capacity}
                  </b>
                </button>
                <Icon
                  label={t('Düzenle', 'Edit') + ' · ' + row.name}
                  click={() => {
                    rename(row.name)
                    edit(id)
                  }}
                >
                  <Pencil />
                </Icon>
              </div>
            ))}
            {!!selected.length && !whole && (
              <button
                className="newSquad"
                onClick={() => {
                  rename('')
                  edit('new')
                }}
              >
                <Plus />
                {t('Komutan oluştur', 'Create commander')} · {selected.length}/{config.capacity}
              </button>
            )}
            {!squads.size && !selected.length && (
              <small>{t('Komutan oluşturmak için asker seç.', 'Select troops to create a commander.')}</small>
            )}
          </div>
          <TroopStrip
            groups={groups}
            selectedGroups={selectedGroups}
            lang={lang}
            country={country}
            pickBall={(id) => {
              pickBall(id)
              done()
            }}
          />
        </>
      )}
    </section>
  )
}
type CardsProps = Pick<
  DeckProps,
  'game' | 'country' | 'lang' | 'squad' | 'chooseSquad' | 'squadOrder' | 'inspect' | 'visit'
> & {
  squads: Map<number, Squad>
  done: () => void
}

function CommanderCards({
  game,
  country,
  lang,
  squad,
  chooseSquad,
  squadOrder,
  squads,
  done,
  inspect,
  visit,
}: CardsProps) {
  const t = tr(lang)
  const strip = useRef<HTMLDivElement>(null)
  const leaders = useMemo(() => new Map(game.commanders.map((c) => [c.id, c])), [game.commanders])
  const orders = game.countries[country].squadOrders
  useLayoutEffect(() => {
    const container = strip.current
    const current = container?.querySelector<HTMLElement>('.squadTile[data-selected]')
    if (!container || !current) return
    const left = current.offsetLeft - container.scrollLeft
    if (left < 0) container.scrollLeft += left
    else if (left + current.offsetWidth > container.clientWidth) {
      container.scrollLeft += left + current.offsetWidth - container.clientWidth
    }
  }, [squad, squads.size])
  return (
    <div
      className="squadStrip"
      ref={strip}
      role="group"
      aria-label={t('Komutan emirleri', 'Commander orders')}
      onWheel={(event) => {
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.currentTarget.scrollLeft += event.deltaY
      }}
    >
      {Array.from(squads, ([id, row]) => {
        // A squad may be spread across several borders. Only pin a specific
        // flag when a single frontier is assigned. Older matches have only
        // the temporary formation orders, not a standing squad directive.
        const plan = orders?.[id]
        const lead = leaders.get(row.units[0]?.commander ?? -1)
        const shared =
          lead &&
          row.units.every((u) => {
            const c = leaders.get(u.commander ?? -1)
            return c?.order === lead.order && c.border === lead.border
          })
            ? lead
            : undefined
        const current = plan ?? shared
        const guarded = current?.order === 'guard' || current?.order === 'defend'
        const attacking = current?.order === 'attack' || current?.order === 'advance'
        const border =
          (guarded || attacking) && current?.border && nation[current.border] ? current.border : undefined
        const flag = border ?? country
        const target = border ? nation[border][lang] : t('Sınır seç', 'Choose border')
        const number = row.name.match(/^(\d+)\. Ordu$/)?.[1]
        const short = number ? number.padStart(2, '0') : row.name.slice(0, 2).toLocaleUpperCase(lang)
        const name = number && lang === 'en' ? 'Army ' + number : row.name
        const title = name + ' · ' + row.size + '/' + config.capacity + ' · ' + nation[flag][lang]
        const defend = name + ' · ' + label('defend', lang) + ' · ' + target
        const attack = name + ' · ' + label('attack', lang) + ' · ' + target
        const cut = row.units.filter((u) => u.supplied === false)
        const supplyLabel = name + t(' · İkmalsiz askerler', ' · Unsupplied troops') + ' · ' + cut.length
        const points = game.countries[country].squadProgress?.[id]?.points ?? 0
        const inspectLabel =
          name + t(' · Komutan gelişimi', ' · Commander skills') + (points ? ' +' + points : '')
        const disabled = !row.units.length
        const dispatch = (action: 'attack' | 'guard') => {
          done()
          squadOrder(id, action, border)
        }
        return (
          <div
            key={id}
            className="squadTile"
            data-squad={id}
            data-cut={cut.length || undefined}
            data-selected={id === squad || undefined}
            data-border={border}
            data-order={current?.order}
            role="group"
            aria-label={title}
          >
            <button
              className="squadSelect"
              aria-pressed={squad === id}
              disabled={disabled}
              aria-label={title}
              title={title}
              onClick={() => {
                done()
                chooseSquad(id, row.units[0].region)
              }}
            >
              {!cut.length && <b>{short}</b>}
              <img className="flag" src={flagURL(flag)} alt={nation[flag][lang]} draggable={false} />
              <strong>{row.size}</strong>
            </button>
            {!!cut.length && (
              <button
                className="squadCut"
                title={supplyLabel}
                aria-label={supplyLabel}
                onClick={() => {
                  done()
                  visit(
                    cut[0].region,
                    cut.map((u) => u.id),
                  )
                }}
              >
                <Unplug />
              </button>
            )}
            <button
              className="squadGuard"
              disabled={disabled}
              title={defend}
              aria-label={defend}
              aria-pressed={guarded}
              onClick={() => dispatch('guard')}
            >
              <ShieldCheck />
            </button>
            <button
              className="squadMedal"
              title={inspectLabel}
              aria-label={inspectLabel}
              onClick={() => {
                done()
                inspect(id)
              }}
            >
              <Medal />
              {points > 0 && <b>+{points}</b>}
            </button>
            <button
              className="squadAttack"
              disabled={disabled}
              title={attack}
              aria-label={attack}
              aria-pressed={attacking}
              onClick={() => dispatch('attack')}
            >
              <Swords />
            </button>
          </div>
        )
      })}
    </div>
  )
}

export function CommandDeck({
  game,
  country,
  lang,
  groups,
  selectedGroups,
  pickBall,
  chooseSquad,
  squadOrder,
  inspect,
  visit,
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
  const [open, setOpen] = useState<'roster' | 'orders'>()
  const done = () => setOpen(undefined)
  const show = (panel: 'roster' | 'orders') => {
    setOpen(open === panel ? undefined : panel)
  }
  useEffect(() => {
    if (!open) return
    function outside(e: PointerEvent) {
      if (!deck.current?.contains(e.target as Node)) setOpen(undefined)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(undefined)
      }
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', escape, true)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', escape, true)
    }
  }, [open])
  const deck = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const element = deck.current!
    const parent = element.parentElement!
    function resize() {
      parent.style.setProperty('--deck-height', element.offsetHeight + 'px')
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    return () => {
      observer.disconnect()
      parent.style.removeProperty('--deck-height')
    }
  }, [])
  const members = selectedGroups.flat()
  const single = selectedGroups.length === 1
  const u = members[0],
    n = members.length
  const squads = useMemo(() => {
    const result = new Map<number, Squad>()
    for (const soldier of game.units) {
      if (soldier.owner !== country || !soldier.squad || !soldier.squadName || soldier.hp <= 0) continue
      let info = result.get(soldier.squad)
      if (!info) {
        info = { name: soldier.squadName, units: [], size: 0 }
        result.set(soldier.squad, info)
      }
      // Embarked troops occupy a slot but cannot take ground orders.
      if (!soldier.embarked) info.units.push(soldier)
      info.size++
    }
    return result
  }, [country, game.units])
  const occupied = new Map<number, number>()
  if (open === 'orders')
    for (const row of groups) occupied.set(row[0].region, (occupied.get(row[0].region) ?? 0) + row.length)
  const cities =
    n && open === 'orders' ? regions.filter((r) => r.city && game.provinces[r.id].owner === country) : []
  const canSplit = fullStack && n > 1
  const deployLabel = t('Sınıra dağıt', 'Deploy to borders')
  const attackLabel = t('Otomatik saldır', 'Auto attack')
  const title = t('Komutan', 'Commander')
  return (
    <div className={'deck commandDock' + (n ? ' hasSelection' : '')} ref={deck}>
      <button
        className="advisor"
        aria-label={title}
        title={title}
        aria-expanded={open === 'roster'}
        onClick={() => {
          if (aim) dismissAim()
          show('roster')
        }}
      >
        <div className="miniPortrait">
          <Portrait country={country} />
        </div>
        <span>{title}</span>
      </button>
      {!!squads.size && (
        <CommanderCards
          {...{ game, country, lang, squad, chooseSquad, squadOrder, squads, done, inspect, visit }}
        />
      )}
      {n > 0 && (
        <>
          <button
            className="ballLocation"
            onClick={() => {
              done()
              focus(u.region)
            }}
            aria-label={t('Seçilene git', 'Center on selection')}
          >
            <strong>{squad !== undefined ? u.squadName + ' · ' + n : name(members, lang)}</strong>
            <small>
              {single && !u.path.length && !u.commander ? location(u.region) : status(game, members, lang)}
            </small>
          </button>
          <button
            className="success"
            title={deployLabel}
            aria-label={deployLabel}
            aria-pressed={aim === 'guard'}
            onClick={() => {
              done()
              order('guard')
            }}
          >
            <ShieldCheck />
            <span>{t('Sınır', 'Border')}</span>
          </button>
          <button
            className="danger"
            title={attackLabel}
            aria-label={attackLabel}
            onClick={() => {
              done()
              order('attack')
            }}
          >
            <Swords />
            <span>{t('Saldır', 'Attack')}</span>
          </button>
          <button
            className="extraOrders"
            aria-keyshortcuts="X"
            aria-expanded={open === 'orders'}
            aria-label={t('Diğer emirler', 'More orders')}
            title={t('Diğer emirler', 'More orders') + ' [X]'}
            onClick={() => show('orders')}
          >
            {canSplit ? (
              <>
                <Scissors />
                <span>{t('Böl', 'Split')}</span>
              </>
            ) : (
              <Ellipsis />
            )}
          </button>
          <button
            className="haltOrder"
            aria-keyshortcuts="H"
            title={t('Seçileni durdur', 'Halt selection') + ' [H]'}
            onClick={() => {
              done()
              order('stop')
            }}
          >
            <OctagonPause />
            {t('Dur', 'Halt')} [H]
          </button>
          <button
            className="ico"
            aria-label={t('Seçimi kaldır', 'Deselect')}
            aria-keyshortcuts="C"
            title={t('Seçimi kaldır', 'Deselect') + ' [C]'}
            onClick={() => {
              done()
              close()
            }}
          >
            <X />
          </button>
        </>
      )}
      {open === 'roster' && (
        <SquadPanel
          {...{
            groups,
            selectedGroups,
            game,
            country,
            lang,
            chooseSquad,
            pickBall,
            all,
            squad,
            squads,
            done,
          }}
        />
      )}
      {open === 'orders' && n > 0 && (
        <section className="commandPop ordersPop">
          <header>
            <strong>{single ? location(u.region) : name(members, lang)}</strong>
            <span>
              {Math.ceil(members.reduce((a, b) => a + b.hp, 0))}/
              {members.reduce((a, b) => a + stats[b.kind].hp, 0)} HP
            </span>
            <Icon label={t('Kapat', 'Close')} click={done}>
              <X />
            </Icon>
          </header>
          {canSplit && (
            <div className="divide">
              <Scissors />
              {([25, 50, 75] as const).map((percent) => {
                const part = Math.max(1, Math.min(n - 1, Math.floor((n * percent) / 100)))
                const text = lang === 'tr' ? '%' + percent : percent + '%'
                return (
                  <button
                    key={percent}
                    aria-label={t('Böl ', 'Split ') + text}
                    onClick={() => {
                      done()
                      split(percent)
                    }}
                  >
                    {text}
                    <small>
                      {part}+{n - part}
                    </small>
                  </button>
                )
              })}
            </div>
          )}
          <div className="soldierOrders">
            <select
              value=""
              aria-label={t('Şehre gönder', 'Send to city')}
              onChange={(e) => {
                if (e.target.value) {
                  done()
                  order('move', Number(e.target.value))
                }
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
                <button
                  className={aim === k ? 'active' : ''}
                  key={k}
                  onClick={() => {
                    done()
                    order(k)
                  }}
                >
                  <Glyph />
                  {l(k)}
                </button>
              )
            })}
            {squad === undefined && (
              <button
                aria-pressed={multiple}
                onClick={() => {
                  done()
                  toggle()
                }}
              >
                <MousePointer2 />
                {t('Çoklu seç', 'Multi-select')}
              </button>
            )}
            {merge && (
              <button
                onClick={() => {
                  done()
                  merge()
                }}
              >
                <CheckCheck />
                {t('Birleştir', 'Merge')}
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  )
}

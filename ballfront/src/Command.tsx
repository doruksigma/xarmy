import {
  ArrowRight,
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
import { regions } from './atlas'
import { stats } from './balance'
import { land, type Order, type Unit, type Game } from './contract'
import { label, tr } from './labels'
import type { Common, Lang } from './panels'

function name(units: Unit[], lang: Lang) {
  return units.length === 1 ? label(units[0].kind, lang) : units.length + tr(lang)(' asker', ' troops')
}
function location(id: number) {
  return regions[id].city || '#' + (id + 1)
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
    selectedGroups: Unit[][]
    aim?: Order
    close: () => void
    order: (a: Order, region?: number) => void
    split: (percent: 25 | 50 | 75) => void
    multiple: boolean
    toggle: () => void
    all: () => void
  }
export function CommandDeck({
  game,
  country,
  lang,
  groups,
  selectedGroups,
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
  const members = selectedGroups.flat()
  const single = selectedGroups.length === 1
  const u = members[0],
    n = members.length
  const hp = members.reduce((a, b) => a + b.hp, 0),
    full = members.reduce((a, b) => a + stats[b.kind].hp, 0)
  const pathOrder = status(game, members, lang)
  const occupied = new Map<number, number>()
  for (const row of groups) occupied.set(row[0].region, (occupied.get(row[0].region) ?? 0) + row.length)
  const cities = regions.filter((r) => r.city && game.provinces[r.id].owner === country)
  const canSplit = single && n > 1
  return (
    <div className={'glass deck ballDeck' + (canSplit ? ' canSplit' : '')}>
      <div className="ballSummary">
        <button
          className="ballLocation"
          onClick={() => focus(u.region)}
          aria-label={t('Seçilene git', 'Center on selection')}
        >
          <Ball country={country} count={single ? n : 1} />
          <span>
            <strong>
              {single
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
        <button className={multiple ? 'active' : ''} aria-pressed={multiple} onClick={toggle}>
          <MousePointer2 />
          {t('Çoklu seç', 'Multi-select')}
        </button>
        <button onClick={all}>
          <CheckCheck />
          {t('Tümü', 'All')}
        </button>
        <Icon label={t('Seçimi kaldır', 'Deselect')} click={close}>
          <X />
        </Icon>
      </div>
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
      <div className="ballActions">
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
        <div className="automatic">
          <div className="advisor">
            <div>
              <Portrait country={country} />
            </div>
            <span>{t('Komutan', 'Commander')}</span>
          </div>
          <button className="success" onClick={() => order('guard')}>
            <ShieldCheck />
            {t('Sınıra dağıt', 'Deploy to borders')}
          </button>
          <button className="danger" onClick={() => order('attack')}>
            <Swords />
            {t('Otomatik saldır', 'Auto attack')}
          </button>
        </div>
      </div>
    </div>
  )
}

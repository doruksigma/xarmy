import { useMemo, useRef, useState } from 'react'
import {
  Anchor,
  Castle,
  Factory,
  Fuel,
  Coins,
  Users,
  Flag,
  ChevronDown,
  Ship,
  Swords,
  MapPin,
  Plane,
  Shield,
  Crosshair,
  Wrench,
} from 'lucide-react'
import { nation, provinceLabel, regions } from './atlas'
import { config, stats } from './balance'
import { air, buildings, kinds, land, sea, techs } from './contract'
import type { Building, Kind, Tech } from './contract'
import {
  buildingCost,
  jobState,
  maxBatch,
  maxQueue,
  productionDuration,
  researchCost,
  researchDuration,
} from './economy'
import { label, tr } from './labels'
import type { EconomyProps } from './panels'
import { send } from './store'
import RegimentSeal from './RegimentSeal'
import './war-office.css'

const symbols = {
  barracks: Shield,
  armor: Wrench,
  factory: Factory,
  port: Anchor,
  airfield: Plane,
  fort: Castle,
}
const stockFormat = {
  tr: new Intl.NumberFormat('tr'),
  en: new Intl.NumberFormat('en'),
}
const technology = {
  infantry: Shield,
  armor: Wrench,
  artillery: Crosshair,
  air: Plane,
  navy: Anchor,
  industry: Factory,
  supply: Fuel,
}

export default function Economy({ game: g, country, selected, focus, select, lang, mode }: EconomyProps) {
  const t = tr(lang)
  const rolls = useRef<HTMLElement>(null)
  const [kind, change] = useState<Kind>('infantry')
  const [qty, amount] = useState(1)
  const own = useMemo(
    () => regions.filter((r) => g.provinces[r.id].owner === country),
    [g.provinces, country],
  )
  const counts = useMemo(() => {
    const map = new Map<Kind, number>()
    for (const u of g.units) if (u.owner === country) map.set(u.kind, (map.get(u.kind) ?? 0) + 1)
    return map
  }, [g.units, country])
  const c = g.countries[country],
    research = c.research
  const [coin, people, oil] = [t('Para', 'Money'), t('İnsan gücü', 'Manpower'), t('Petrol', 'Oil')]
  const trTech = (tech: Tech) => (tech === 'armor' ? t('Tank', 'Tanks') : label(tech, lang))
  const techBonus = (tech: Tech) =>
    tech === 'supply'
      ? t('Kuşatmada daha az moral kaybı', 'Slower morale loss when isolated')
      : tech === 'industry'
        ? t(
            'Daha fazla gelir, daha hızlı uçak ve gemi üretimi',
            'More income and faster aircraft and ship production',
          )
        : t('Daha güçlü saldırı ve savunma', 'Stronger attack and defense')
  const disabled = c.fallen || !!g.winners
  const time = (n: number) => Math.ceil(n) + t(' sn', 's')
  const progress = (duration: number, remaining: number) => (
    <progress
      style={{ width: '100%', accentColor: '#f1c461', height: 6 }}
      max={duration}
      value={Math.max(0, duration - remaining)}
    />
  )
  if (mode === 'tech')
    return (
      <div className="stack">
        {research && (
          <div className="gold">
            {trTech(research.tech)} · {time(research.remaining)}
            {progress(research.duration, research.remaining)}
          </div>
        )}
        {techs.map((tech) => {
          const level = c.tech[tech],
            price = researchCost(level),
            Icon = technology[tech]
          return (
            <div key={tech}>
              <div className="row">
                <Icon size={17} />
                <b style={{ flex: 1 }}>
                  {trTech(tech)} · {level}/5
                </b>
                {level < 5 && (
                  <button
                    disabled={disabled || !!research || c.money < price}
                    aria-label={t('Araştır ', 'Research ') + trTech(tech)}
                    onClick={() => send({ type: 'research', tech })}
                  >
                    <Coins size={14} /> {price}
                  </button>
                )}
              </div>
              <div className="note">
                {techBonus(tech)}
                {level < 5 && ' · ' + time(researchDuration(level))}
              </div>
            </div>
          )
        })}
      </div>
    )

  const title = (id: number) => provinceLabel(id) ?? label(regions[id].terrain, lang) + ' #' + (id + 1)
  const unit = stats[kind]
  const possible = mode === 'produce' ? own.filter((r) => !!g.provinces[r.id].build[unit.building]) : own
  const here =
    possible.find((r) => r.id === selected) ??
    possible.find((r) => r.id === nation[country].capital) ??
    possible[0]
  const site = here && g.provinces[here.id]
  const duration = here ? productionDuration(g, country, here.id, kind) : unit.duration
  const instant = duration === 0
  const queueFull = !instant && c.queue.length >= maxQueue
  const low = c.money < unit.cost * qty || c.people < unit.people * qty || c.oil < unit.oil * qty
  const blocked = !site || !!site.attacker || disabled
  function pick(id: number) {
    select(id)
    focus(id)
  }
  function choose(next: Kind) {
    change(next)
    amount(1)
    if (rolls.current) rolls.current.scrollTop = 0
    const options = own.filter((r) => g.provinces[r.id].build[stats[next].building])
    if (options.length && !options.some((r) => r.id === selected))
      pick((options.find((r) => r.capital) ?? options[0]).id)
  }
  const benefit = (b: Building) =>
    b === 'fort'
      ? t('Savunma ve işgal direnci', 'Defense and occupation resistance')
      : b === 'factory'
        ? t('Günlük gelir +17', 'Daily income +17')
        : b === 'port'
          ? t('Gemiler, nakliye ve ikmal', 'Ships, transport and supply')
          : kinds
              .filter((k) => stats[k].building === b)
              .map((k) => label(k, lang))
              .join(', ')
  const unitHint: Record<Kind, string> = {
    infantry: t(
      'Ucuz savunma, açık alanda zırha karşı zayıf.',
      'Affordable defense. Vulnerable to armor in the open.',
    ),
    motor: t('Hızlı takviye, hafif zırh.', 'Rapid reinforcement, light armor.'),
    tank: t('Ovada güçlü, dağlarda yavaş.', 'Strong on plains, slower in hills.'),
    heavy: t('Geçitlerde dayanıklı, yavaş hareket eder.', 'Holds passes, moves slowly.'),
    artillery: t('Uzak ateş desteği, yakında savunmasız.', 'Ranged fire support, vulnerable up close.'),
    fighter: t('Önleme ve refakat, sınırlı menzil.', 'Interception and escort, limited reach.'),
    bomber: t(
      'Kara saldırılarını destekler. Avcılara karşı zayıftır.',
      'Supports ground attacks. Vulnerable to fighters.',
    ),
    destroyer: t('Hızlı denizaltı avcısı, hafif zırhlı.', 'Fast submarine hunter with light armor.'),
    battleship: t('Güçlü kıyı ateşi, yavaş ve pahalı.', 'Heavy coastal guns, slow and costly.'),
    submarine: t('Gizli baskın, muhriplere karşı zayıf.', 'Stealth raids, vulnerable to destroyers.'),
  }
  const location = here && (
    <div className="row">
      <select
        aria-label={t('Bölge', 'Province')}
        style={{ minWidth: 0, flex: 1 }}
        value={here.id}
        onChange={(e) => pick(Number(e.target.value))}
      >
        {possible.map((r) => (
          <option key={r.id} value={r.id}>
            {title(r.id)}
            {r.capital ? ' ★' : ''}
          </option>
        ))}
      </select>
      <button aria-label={t('Haritada göster', 'Show on map')} onClick={() => pick(here.id)}>
        <MapPin size={16} />
      </button>
    </div>
  )
  const warning = site?.attacker && (
    <div className="note">{t('Bölge saldırı altında.', 'Province under attack.')}</div>
  )
  if (mode === 'build')
    return (
      <div className="stack">
        {location}
        {warning}
        {!here && (
          <div className="note">
            {t('İnşaat için kontrol ettiğin bir bölge gerekli.', 'You need a controlled province to build.')}
          </div>
        )}
        {here && (
          <>
            {buildings.map((building) => {
              const Icon = symbols[building],
                level = site.build[building] ?? 0,
                price = buildingCost(building, level)
              const inland = building === 'port' && !here.neighbors.some((n) => regions[n].terrain === 'sea')
              return (
                <div key={building}>
                  <div className="row">
                    <Icon size={17} />
                    <b style={{ flex: 1 }}>
                      {label(building, lang)} · {level}/5
                    </b>
                    {level < 5 && !inland && (
                      <button
                        aria-label={
                          (level ? t('Yükselt ', 'Upgrade ') : t('İnşa et ', 'Build ')) +
                          label(building, lang)
                        }
                        disabled={blocked || c.money < price}
                        onClick={() => send({ type: 'build', building, region: here.id })}
                      >
                        <Coins size={14} /> {price}
                      </button>
                    )}
                  </div>
                  <div className="note">
                    {inland ? t('Kıyı bölgesi gerekli', 'Requires a coastal province') : benefit(building)}
                  </div>
                </div>
              )
            })}
          </>
        )}
      </div>
    )

  const finish = new Map<string, number>()
  const ordered = [kind, ...kinds.filter((k) => k !== kind)]
  const total = (units: readonly Kind[]) => units.reduce((sum, k) => sum + (counts.get(k) ?? 0), 0)
  const compact = stockFormat[lang]
  return (
    <div className="recruitDesk">
      <section className="recruitPaper" ref={rolls}>
        <div className="deploymentSite">
          <Flag />
          <div>
            <div className="officeLabel">{t('Sevk noktası', 'New soldiers go to')}</div>
            {location || (
              <b>
                {t('Tesis gerekli', 'Facility required')} · {label(unit.building, lang)}
              </b>
            )}
            {warning}
          </div>
        </div>
        <section className="stock">
          <div className="officeLabel">{t('Mevcut güç', 'You have')}</div>
          <div className="officeStats">
            <span title={people + ' · ' + c.people}>
              <Users />
              <b>{compact.format(c.people)}</b>
              <small>{people}</small>
            </span>
            <span title={coin + ' · ' + c.money}>
              <Coins />
              <b>{compact.format(c.money)}</b>
              <small>{coin}</small>
            </span>
            <span title={oil + ' · ' + c.oil}>
              <Fuel />
              <b>{compact.format(c.oil)}</b>
              <small>{oil}</small>
            </span>
            <span>
              <Swords />
              <b>{total(land)}</b>
              <small>{t('Kara', 'Land')}</small>
            </span>
            <span>
              <Plane />
              <b>{total(air)}</b>
              <small>{t('Hava', 'Air')}</small>
            </span>
            <span>
              <Ship />
              <b>{total(sea)}</b>
              <small>{t('Deniz', 'Naval')}</small>
            </span>
          </div>
        </section>
        <div className="recruitPicker">
          <div className="officeLabel">{t('Yeni birlik eğit', 'Train new soldiers')}</div>
          <select
            aria-label={t('Birlik türü', 'Unit type')}
            value={kind}
            onChange={(e) => choose(e.target.value as Kind)}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {label(k, lang)}
              </option>
            ))}
          </select>
        </div>
        {ordered.map((k) => {
          const active = kind === k
          const batch = active ? qty : 1
          const spec = stats[k]
          return (
            <article key={k} className={'unitRoll' + (active ? ' openRoll' : '')}>
              <button
                className="rollHeading"
                onClick={() => choose(k)}
                disabled={active}
                aria-label={label(k, lang)}
                aria-pressed={active}
              >
                <RegimentSeal kind={k} />
                <span>
                  <b>{label(k, lang)}</b>
                  <small>
                    {active && here
                      ? instant
                        ? qty + ' · ' + t('Anında', 'Instant')
                        : qty + ' × ' + time(duration)
                      : label(spec.building, lang) + ' · ×' + (counts.get(k) ?? 0)}
                  </small>
                </span>
                <span className="batchCosts">
                  <span title={people}>
                    <Users />
                    {batch * spec.people}
                  </span>
                  <span title={coin}>
                    <Coins />
                    {batch * spec.cost}
                  </span>
                  {spec.oil > 0 && (
                    <span title={oil}>
                      <Fuel />
                      {spec.oil * batch}
                    </span>
                  )}
                </span>
                {!active && <ChevronDown />}
              </button>
              {active && (
                <>
                  {here ? (
                    <div className="adjustBatch">
                      <button
                        aria-label={t('Azalt', 'Less')}
                        disabled={qty === 1}
                        onClick={() => amount(qty - 1)}
                      >
                        −
                      </button>
                      <b>{qty}</b>
                      <button
                        aria-label={t('Artır', 'More')}
                        disabled={qty === maxBatch}
                        onClick={() => amount(qty + 1)}
                      >
                        +
                      </button>
                      <button
                        className="success"
                        disabled={blocked || low || queueFull}
                        onClick={() => send({ type: 'produce', kind, qty, region: here.id })}
                      >
                        {low
                          ? t('Kaynaklar yetersiz', 'Insufficient resources')
                          : queueFull
                            ? t('Kuyruk dolu', 'Queue full')
                            : t('Üretime al', instant ? 'Deploy now' : 'Queue production')}
                      </button>
                    </div>
                  ) : (
                    <div className="note">
                      {t('Önce bu binayı inşa et', 'Build this facility first')} ·{' '}
                      {label(unit.building, lang)}
                    </div>
                  )}
                  <details>
                    <summary>
                      {t('Can', 'HP')} {unit.hp} ·{' '}
                      {kind === 'bomber'
                        ? t('Destek +%', 'Support +') + config.supportPercent + (lang === 'en' ? '%' : '')
                        : t('Saldırı', 'ATK') + ' ' + unit.attack}{' '}
                      · {t('Savunma', 'DEF')} {unit.defense}
                    </summary>
                    <p>{unitHint[kind]}</p>
                    {here && (
                      <strong>
                        {label(unit.building, lang)} · {site.build[unit.building]}/5
                        {!instant && ' · ' + time(duration * qty)}
                      </strong>
                    )}
                  </details>
                </>
              )}
            </article>
          )
        })}
      </section>
      <footer className="recruitLedger" aria-live="polite">
        {instant && (
          <div className="deployedCount">
            {t('Orduda', 'In service')} · {label(kind, lang)} ×{counts.get(kind) ?? 0}
          </div>
        )}
        {(!instant || c.queue.length > 0) && (
          <>
            <b>
              {t('Üretim kuyruğu', 'Production queue')} · {c.queue.length}/{maxQueue}
            </b>
            {c.queue.map((job, index) => {
              const state = jobState(g, country, job)
              const line = job.region + ':' + stats[job.kind].building
              const seconds = (finish.get(line) ?? 0) + job.remaining + (job.qty - 1) * job.duration
              finish.set(line, seconds)
              return (
                <div key={job.region + '-' + index}>
                  <div className="line">
                    {label(job.kind, lang)} ×{job.qty} · {time(seconds)}
                  </div>
                  <div className="note">
                    {title(job.region)} ·{' '}
                    {state === 'active'
                      ? t('Üretiliyor', 'In progress')
                      : state === 'blocked'
                        ? t('Bölgeyi savun veya tesisi yeniden kur', 'Defend the site or rebuild')
                        : t('Sırada', 'Waiting')}
                  </div>
                  {progress(job.duration, job.remaining)}
                </div>
              )
            })}
          </>
        )}
      </footer>
    </div>
  )
}

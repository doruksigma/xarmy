import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Anchor,
  Castle,
  Factory,
  Fuel,
  Coins,
  Users,
  Flag,
  ChevronDown,
  Repeat2,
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
  autoRecruitError,
  autoRecruitPeriod,
  buildingCost,
  jobState,
  maxBatch,
  maxQueue,
  productionDuration,
  researchCost,
  researchDuration,
} from './economy'
import { translate } from './errors'
import { label, tr } from './labels'
import type { EconomyProps } from './panels'
import { deploymentSite } from './recruit'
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

type Ground = (typeof land)[number]
const isGround = (kind: Kind): kind is Ground => (land as readonly Kind[]).includes(kind)
const siteName = (id: number, lang: EconomyProps['lang']) =>
  provinceLabel(id) ?? label(regions[id].terrain, lang) + ' #' + (id + 1)

function AutoTrain({
  game: g,
  country,
  kind,
  region,
  lang,
  disabled,
}: Pick<EconomyProps, 'game' | 'country' | 'lang'> & {
  kind: Ground
  region?: number
  disabled: boolean
}) {
  const t = tr(lang)
  const plan = g.countries[country].autoRecruit?.[kind]
  const target = plan?.region ?? region
  const qty = plan?.qty ?? 0
  const error = target === undefined ? 'Gerekli bina yok' : autoRecruitError(g, country, kind, target)
  const unavailable = !!error && error !== 'Kaynaklar yetersiz'
  const unitName = label(kind, lang)
  const remaining = plan && Math.max(0, Math.ceil(plan.next - g.elapsed))
  const different = plan && region !== undefined && plan.region !== region
  // A second tap may arrive before the online server has sent its first
  // update. Fold rapid taps into an absolute requested quantity. Only the
  // authoritative value is displayed and a pending value never grants troops.
  const pending = useRef<{ at: number; value: number; target: number } | undefined>(undefined)
  useEffect(() => {
    // After acknowledgement a co-op teammate or the HUD may set a new
    // quantity. A subsequent tap must start from that authoritative value.
    if (pending.current?.value === qty || pending.current?.target !== target) pending.current = undefined
  }, [qty, target])
  function step(delta: number) {
    if (target === undefined) return
    const prior = pending.current
    const at = performance.now()
    const from = prior && prior.target === target && at - prior.at < 1200 ? prior.value : qty
    const value = Math.max(0, Math.min(maxBatch, from + delta))
    pending.current = { at, value, target }
    send({ type: 'autoRecruit', kind, region: target, qty: value })
  }
  return (
    <div className="autoTrain" data-enabled={qty > 0 || undefined}>
      <div className="rateCaption">
        <b>
          <Repeat2 aria-hidden="true" />
          {t('Otomatik', 'Auto-train')} ·{' '}
          {qty ? qty + ' / ' + autoRecruitPeriod + t(' sn', 's') : t('Kapalı', 'Off')}
        </b>
        {plan && (
          <small>
            {siteName(plan.region, lang)} ·{' '}
            {plan.remaining
              ? t('Bekleyen ', 'Pending ') + plan.remaining
              : t('Sonraki ', 'Next ') + remaining + t(' sn', 's')}
          </small>
        )}
      </div>
      <button
        className="lowerRate"
        disabled={disabled || !qty}
        aria-label={unitName + t(' otomatik üretimini azalt', ' · reduce auto-training')}
        onClick={() => step(-1)}
      >
        −
      </button>
      <output aria-label={unitName + t(' otomatik üretim sayısı', ' auto-training rate')}>{qty}</output>
      <button
        className="raiseRate"
        disabled={disabled || unavailable || qty >= maxBatch}
        aria-label={unitName + t(' otomatik üretimini artır', ' · increase auto-training')}
        onClick={() => step(1)}
      >
        +
      </button>
      {different && !g.provinces[region].attacker && (
        <button
          className="retarget"
          disabled={disabled}
          onClick={() => send({ type: 'autoRecruit', kind, qty, region })}
        >
          <MapPin />
          {t('Sevk noktasını değiştir', 'Change deployment')} · {siteName(region, lang)}
        </button>
      )}
      {plan && error && (plan.remaining > 0 || unavailable) && (
        <span className="autoHold">{translate(error, lang)}</span>
      )}
    </div>
  )
}

export default function Economy({ game: g, country, selected, focus, select, lang, mode }: EconomyProps) {
  const t = tr(lang)
  const rolls = useRef<HTMLElement>(null)
  // Reuse the site's facility index during camera movement and between
  // command updates. Several cards use the very same barracks or tank works.
  const { provinces } = g
  const { own, facilities } = useMemo(() => {
    const own = mode === 'tech' ? [] : regions.filter((r) => provinces[r.id].owner === country)
    const facilities = new Map<Building, typeof own>()
    if (mode === 'produce') {
      for (const kind of kinds) {
        const facility = stats[kind].building
        if (!facilities.has(facility)) {
          facilities.set(facility, own.filter((r) => !!provinces[r.id].build[facility]))
        }
      }
    }
    return { own, facilities }
  }, [mode, provinces, country])
  const [kind, change] = useState<Kind>('infantry')
  const [qty, amount] = useState(2)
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

  const title = (id: number) => siteName(id, lang)
  const unit = stats[kind]
  const capital = nation[country].capital
  const possible = mode === 'produce' ? facilities.get(unit.building)! : own
  const here = deploymentSite(provinces, possible, capital, selected)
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
    amount(2)
    if (rolls.current) rolls.current.scrollTop = 0
    const target = deploymentSite(provinces, facilities.get(stats[next].building)!, capital, selected)
    if (target && target.id !== selected) pick(target.id)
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
        <p className="recruitHint">
          {t(
            'Kartı seçerek 1 birlik çıkar. + ile otomatik üretimi aç.',
            'Tap a card for one unit. Use + to start auto-training.',
          )}
        </p>
        {ordered.map((k) => {
          const active = kind === k
          const spec = stats[k]
          const ground = isGround(k)
          const facility = spec.building
          // Resolve the actual site before the tap. Training a different
          // land type must not first move its card or change the batch selector.
          const target = active
            ? here
            : !ground
              ? undefined
              : deploymentSite(provinces, facilities.get(facility)!, capital, here?.id)
          const missing = !target || !g.provinces[target.id].build[facility]
          const shortage = c.money < spec.cost || c.oil < spec.oil || c.people < spec.people
          const reason = missing
            ? label(facility, lang) + t(' gerekli', ' required')
            : g.provinces[target.id].attacker
              ? t('Saldırı altında', 'Under attack')
              : shortage
                ? t('Kaynaklar yetersiz', 'Insufficient resources')
                : active && queueFull
                  ? t('Kuyruk dolu', 'Queue full')
                  : undefined
          const details = !ground && !active
          const manual = active
            ? t('Üretime al', instant ? 'Deploy now' : 'Queue production')
            : details
              ? label(k, lang)
              : t('1 ', 'Train 1 ') + label(k, lang) + t(' eğit', '')
          return (
            <article key={k} data-kind={k} className={'unitRoll' + (active ? ' openRoll' : '')}>
              <button
                className="rollHeading"
                onClick={() => {
                  if (details) choose(k)
                  else if (target) send({ type: 'produce', kind: k, qty: 1, region: target.id })
                }}
                disabled={disabled || (!details && !!reason)}
                aria-label={manual}
                title={details ? manual : (reason ?? manual) + (target ? ' · ' + title(target.id) : '')}
              >
                <RegimentSeal kind={k} />
                <span>
                  <b>{label(k, lang)}</b>
                  <small className={!details && reason ? 'rollBlocked' : ''}>
                    {details
                      ? label(facility, lang) + ' · ×' + (counts.get(k) ?? 0)
                      : (reason ??
                        (active
                          ? instant
                            ? '1 · ' + t('Anında', 'Instant')
                            : '1 × ' + time(duration)
                          : '+1 · ' + (target && title(target.id))))}
                  </small>
                </span>
                <span className="batchCosts">
                  <span title={people}>
                    <Users />
                    {spec.people}
                  </span>
                  <span title={coin}>
                    <Coins />
                    {spec.cost}
                  </span>
                  {spec.oil > 0 && (
                    <span title={oil}>
                      <Fuel />
                      {spec.oil}
                    </span>
                  )}
                </span>
                {details && <ChevronDown />}
              </button>
              {ground && (
                <AutoTrain
                  key={country}
                  country={country}
                  game={g}
                  lang={lang}
                  kind={k}
                  region={target?.id}
                  disabled={disabled}
                />
              )}
              {active && (
                <details>
                  <summary>{t('Özellikler ve toplu üretim', 'Stats and batch production')}</summary>
                  <strong>
                    {t('Can', 'HP')} {unit.hp} ·{' '}
                    {kind === 'bomber'
                      ? t('Destek +%', 'Support +') + config.supportPercent + (lang === 'en' ? '%' : '')
                      : t('Saldırı', 'ATK') + ' ' + unit.attack}{' '}
                    · {t('Savunma', 'DEF')} {unit.defense}
                  </strong>
                  <p>{unitHint[kind]}</p>
                  {here && (
                    <>
                      <strong>
                        {label(unit.building, lang)} · {site.build[unit.building]}/5
                        {!instant && ' · ' + time(duration * qty)}
                      </strong>
                      <div className="adjustBatch">
                        <select
                          value={qty}
                          onChange={(e) => amount(Number(e.target.value))}
                          aria-label={t('Toplu üretim adedi', 'Batch quantity')}
                        >
                          {Array.from({ length: maxBatch - 1 }, (_, i) => (
                            <option value={i + 2} key={i}>
                              ×{i + 2}
                            </option>
                          ))}
                        </select>
                        <button
                          className="success"
                          disabled={blocked || low || queueFull}
                          onClick={() => send({ type: 'produce', kind, qty, region: here.id })}
                        >
                          {low
                            ? t('Kaynaklar yetersiz', 'Insufficient resources')
                            : queueFull
                              ? t('Kuyruk dolu', 'Queue full')
                              : t('Toplu üret', 'Train batch')}
                        </button>
                      </div>
                      <div className="batchTotal">
                        <Users />
                        {unit.people * qty} <Coins />
                        {unit.cost * qty}
                        {unit.oil > 0 && (
                          <>
                            <Fuel />
                            {unit.oil * qty}
                          </>
                        )}
                      </div>
                    </>
                  )}
                </details>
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

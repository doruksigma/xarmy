import { Anchor, Check, Crosshair, LocateFixed, Plane, Ship, ShieldCheck, Bomb, X } from 'lucide-react'
import { armyMarkers } from './balls-view'
import { provinceLabel } from './atlas'
import { config, stats } from './balance'
import { air, sea } from './contract'
import type { Unit } from './contract'
import { label, tr } from './labels'
import { missionRange } from './navy'
import type { Aim, ForcesProps } from './panels'
import { send } from './store'

export default function Forces({
  game,
  country,
  mode,
  selected,
  landingId,
  setLandingId,
  ids,
  setIds,
  target,
  setTarget,
  focus,
  select,
  lang,
}: ForcesProps) {
  const t = tr(lang)
  const autoAir = game.countries[country].autoAir !== false
  const flying = mode === 'air'
  const types: readonly string[] = flying ? air : sea
  const forces = game.units.filter((u) => u.owner === country && u.hp > 0 && types.includes(u.kind))
  const bases = game.provinces.flatMap((p, id) =>
    p.owner === country && p.build[flying ? 'airfield' : 'port'] ? [id] : [],
  )
  const picked = forces.filter((u) => ids.includes(u.id))
  const crews = armyMarkers(game, country)
  const group = crews.find((row) => row.some((u) => u.id === landingId)) ?? crews[0]
  const voyage = group && game.commanders.find((c) => c.id === group[0].commander)?.voyage
  const ready = (u: Unit) => !flying || (!u.mission && !u.cooldown && u.region === u.base)
  const base = flying && bases.includes(selected) ? selected : undefined
  const visible = forces.filter((u) => base === undefined || u.base === base)
  const title = (r: number) => provinceLabel(r) || t('Bölge ', 'Region ') + (r + 1)
  const current = picked[0]?.kind
  const armed = picked.length > 0 && picked.every((u) => ready(u) && (!flying || u.kind === current))
  const aims: Record<Aim, string> = {
    patrol: t('Hava devriyesi', 'Air patrol'),
    escort: t('Eskort', 'Escort'),
    bomb: t('Yakın destek', 'Air support'),
    factory: t('Fabrika', 'Factory'),
    airfield: t('Havaalanı', 'Airfield'),
    sail: t('Seyir emri', 'Set course'),
    landing: t('Deniz çıkarması', 'Naval landing'),
  }
  function toggle(u: Unit) {
    setTarget()
    const rest = picked.filter((v) => v !== u && (!flying || v.kind === u.kind)).map((v) => v.id)
    setIds(ids.includes(u.id) ? rest : [...rest, u.id])
  }
  function targetButton(aim: Aim) {
    const landing = aim === 'landing'
    const disabled = landing ? !group || !!voyage || !bases.length : !armed
    return (
      <button
        key={aim}
        disabled={disabled}
        className={target === aim ? 'active' : aim === 'sail' ? 'gold' : ''}
        aria-pressed={target === aim}
        onClick={() => {
          if (landing && group) {
            setLandingId(group[0].id)
            setIds([])
          }
          if (!landing) setIds(picked.map((u) => u.id))
          setTarget(target === aim ? undefined : aim)
        }}
      >
        {aim === 'patrol' || aim === 'escort' ? (
          <ShieldCheck size={15} />
        ) : aim === 'landing' ? (
          <Anchor size={15} />
        ) : aim === 'sail' ? (
          <Ship size={15} />
        ) : (
          <Bomb size={15} />
        )}{' '}
        {aims[aim]}
      </button>
    )
  }
  const orders: Aim[] = flying
    ? current === 'bomber'
      ? ['bomb', 'factory', 'airfield']
      : ['patrol', 'escort']
    : ['sail']
  return (
    <div className="stack">
      <div className="line">
        <strong>
          {flying ? t('Havaalanları', 'Airfields') : t('Limanlar', 'Ports')} · {bases.length}
        </strong>
        <span>
          {picked.length}/{forces.length}
        </span>
      </div>
      {flying && (
        <div className="autoAir">
          <button
            type="button"
            role="switch"
            aria-checked={autoAir}
            aria-label={t('Otomatik hava desteği', 'Automatic air support')}
            onClick={() => send({ type: 'autoAir', enabled: !autoAir })}
          >
            <Plane size={16} />
            {t('Otomatik hava desteği', 'Automatic air support')}
            <strong>{autoAir ? t('Açık', 'On') : t('Kapalı', 'Off')}</strong>
          </button>
          <p className="note">
            {autoAir
              ? t(
                  'Kara birliklerin ateş açınca bombardıman uçakları desteğe gider. Avcılar önleme ve eskort görevi yapar.',
                  'Bombers support your ground troops when they open fire. Fighters intercept threats and escort bombers.',
                )
              : t(
                  'Devam eden uçuşlar tamamlanır. Yeni görevleri sen verirsin.',
                  'Current flights finish. You assign the next missions.',
                )}
          </p>
        </div>
      )}
      {!!bases.length && (
        <select
          value={bases.includes(selected) ? selected : ''}
          aria-label={t('Üs seç', 'Choose base')}
          onChange={(e) => {
            const id = Number(e.target.value)
            setIds([])
            setTarget()
            select(id)
            focus(id)
          }}
        >
          <option value="" disabled>
            {t('Üs seç', 'Choose base')}
          </option>
          {bases.map((id) => (
            <option key={id} value={id}>
              {title(id)} · {forces.filter((u) => u.base === id).length}
            </option>
          ))}
        </select>
      )}
      {target && (
        <div className="line" role="status">
          <Crosshair size={17} />
          <strong>
            {target === 'sail'
              ? t('Denize tıkla', 'Choose a sea zone')
              : target === 'landing'
                ? t('Hedef kıyıya tıkla', 'Choose a shore')
                : t('Hedef bölgeye tıkla', 'Choose target region')}
          </strong>
          <button aria-label={t('İptal', 'Cancel')} onClick={() => setTarget()}>
            <X size={16} />
          </button>
        </div>
      )}
      {visible.length > 0 ? (
        <>
          <div className="row">{orders.map(targetButton)}</div>
          {flying ? (
            <div className="note">
              {current === 'bomber'
                ? t(
                    `Yakın destek ${config.supportSeconds} sn boyunca kara saldırısını %${config.supportPercent} artırır. Tesis emri binayı bir seviye düşürür.`,
                    `Close support boosts ground attack by ${config.supportPercent}% for ${config.supportSeconds}s. Manual facility raids remove one level.`,
                  )
                : t(
                    'Avcılar düşman uçaklarını önler. Eskort için bombardımanla aynı hedefi seç.',
                    'Fighters intercept enemy planes. Escort bombers by choosing the same destination.',
                  )}
              {current && ' · ' + t('Menzil ', 'Range ') + missionRange(current)}
            </div>
          ) : (
            <>
              <button
                disabled={picked.length < 2 && !picked[0]?.fleet}
                onClick={() => {
                  setTarget()
                  send({ type: 'fleet', ids: picked.map((u) => u.id) })
                }}
              >
                {picked.length === 1 && picked[0]?.fleet
                  ? t('Filodan ayır', 'Detach from fleet')
                  : t('Filo oluştur', 'Form fleet')}
              </button>
              <div className="note">
                {t(
                  'Filodan bir gemi seçerek hepsini taşı. Muhrip denizaltı avlar, savaş gemisi kıyıyı vurur, denizaltı limanları ablukaya alır.',
                  'One ship moves its entire fleet. Destroyers hunt submarines, battleships shell coasts and submarines blockade ports.',
                )}
              </div>
            </>
          )}
          <div className="stack" style={{ maxHeight: 230, overflowY: 'auto' }}>
            {visible.map((u) => (
              <div key={u.id} className="line">
                <button
                  style={{ flex: 1, textAlign: 'left' }}
                  className={ids.includes(u.id) ? 'active' : ''}
                  aria-pressed={ids.includes(u.id)}
                  disabled={!ready(u)}
                  onClick={() => toggle(u)}
                >
                  {ids.includes(u.id) ? (
                    <Check size={14} />
                  ) : flying ? (
                    <Plane size={14} />
                  ) : (
                    <Ship size={14} />
                  )}{' '}
                  {label(u.kind, lang)} #{u.id}
                  <small style={{ display: 'block' }}>
                    {Math.ceil(u.hp)}/{stats[u.kind].hp} ·{' '}
                    {u.returning
                      ? t('Dönüyor', 'Returning')
                      : u.mission
                        ? aims[u.mission as Aim]
                        : flying && u.cooldown
                          ? Math.ceil(u.cooldown) + 's'
                          : u.path.length
                            ? t('Seyirde', 'Sailing')
                            : u.fleet
                              ? t('Filo ', 'Fleet ') + u.fleet
                              : t('Hazır', 'Ready')}
                    {u.mission === 'bomb' && !u.returning && u.target !== undefined && (
                      <>
                        {' · '}
                        {title(u.target)}
                        {u.stationUntil !== undefined && u.stationUntil > game.elapsed && (
                          <>
                            {' '}
                            · {t(`+%${config.supportPercent}`, `+${config.supportPercent}%`)} ·{' '}
                            {Math.ceil(u.stationUntil - game.elapsed)}
                            {t(' sn', 's')}
                          </>
                        )}
                      </>
                    )}
                  </small>
                </button>
                <button
                  aria-label={t('Haritada bul', 'Locate on map') + ' #' + u.id}
                  onClick={() => focus(u.region)}
                >
                  <LocateFixed size={16} />
                </button>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="note">
          {!bases.length
            ? flying
              ? t('İnşaat menüsünden havaalanı kur.', 'Build an airfield in Construction.')
              : t('Kıyıda bir liman kur.', 'Build a port on the coast.')
            : flying
              ? t('Üretim menüsünden bu üsse uçak üret.', 'Produce planes for this base in Production.')
              : t('Üretim menüsünden gemi üret.', 'Produce ships in Production.')}
        </p>
      )}
      {!flying && (
        <div className="stack">
          <strong>{t('Çıkarma kuvveti', 'Landing force')}</strong>
          {group ? (
            <select
              aria-label={t('Çıkarma birliği', 'Landing troops')}
              value={group[0].id}
              onChange={(e) => {
                setTarget()
                setLandingId(Number(e.target.value))
              }}
            >
              {crews.map((row) => (
                <option key={row[0].id} value={row[0].id}>
                  {title(row[0].region)} · #{row[0].id} · {row.length} {t('asker', 'troops')}
                </option>
              ))}
            </select>
          ) : (
            <p className="note">{t('Kara birliği gerekli.', 'Land troops required.')}</p>
          )}
          {targetButton('landing')}
          <span className="note">
            {voyage
              ? voyage.embarked
                ? t('Nakliye denizde', 'Convoy at sea')
                : t('Birlikler limanda toplanıyor', 'Troops are gathering at port')
              : t(
                  'Ordu en yakın uygun limanda gemiye biner. Kendi kıyını veya savaştığın bir kıyıyı seç.',
                  'Troops embark at the nearest usable port. Choose your coast or a hostile shore.',
                )}
          </span>
        </div>
      )}
    </div>
  )
}

import { useState } from 'react'
import { LocateFixed, Swords, Unplug } from 'lucide-react'
import { Flag } from './Base'
import { nation, provinceLabel, regions } from './atlas'
import type { Game } from './contract'
import type { frontsFor } from './fronts'
import { tr } from './labels'
import type { Lang } from './panels'

export function FrontPanel({
  game,
  lang,
  country,
  lines,
  isolated,
  visit,
  diplomacy,
}: {
  game: Game
  lang: Lang
  country: string
  lines: ReturnType<typeof frontsFor>
  isolated: Map<number, number[]>
  visit: (id: number, units?: number[]) => void
  diplomacy: (target: string) => void
}) {
  const [world, showWorld] = useState(false)
  const t = tr(lang)
  function row(id: number) {
    const p = game.provinces[id]
    const defense = p.owner === country
    const region = regions[id]
    return (
      <button
        key={id}
        className="frontJump"
        data-region={id}
        data-danger={defense || undefined}
        onClick={() => visit(id)}
      >
        <span>
          <strong>{provinceLabel(id) || '#' + (id + 1)}</strong> ·{' '}
          {defense ? t('Savunma', 'Defense') : t('Taarruz', 'Offense')}
        </span>
        <span>
          {defense ? t('Düşman işgali', 'Enemy occupation') : t('İşgal', 'Occupation')}{' '}
          {Math.floor(p.capture!)}%
        </span>
        <progress aria-label={t('İşgal', 'Occupation')} max={100} value={p.capture} />
        <small>
          {defense && region.capital
            ? t('Başkent tehlikede · ', 'Capital at risk · ')
            : defense && region.city
              ? t('Şehir tehlikede · ', 'City at risk · ')
              : ''}
          {t('Cepheye git', 'Go to front')} <LocateFixed size={13} />
        </small>
      </button>
    )
  }
  return (
    <>
      <div className="row">
        <button aria-pressed={!world} className={!world ? 'active' : ''} onClick={() => showWorld(false)}>
          {t('Cephelerim', 'My fronts')} · {lines.fronts.length}
        </button>
        <button aria-pressed={world} className={world ? 'active' : ''} onClick={() => showWorld(true)}>
          {t('Dünya savaşları', 'World wars')}
        </button>
      </div>
      {world ? (
        <>
          {!game.wars.length && <span>{t('Dünya barışta.', 'The world is at peace.')}</span>}
          {game.wars.map(([a, b]) => (
            <button key={a + b} onClick={() => diplomacy(a === country ? b : a)}>
              <Flag id={a} />
              {nation[a][lang]}
              <Swords />
              <Flag id={b} />
              {nation[b][lang]}
            </button>
          ))}
        </>
      ) : (
        <>
          {!isolated.size && !lines.fronts.length && (
            <span className="note">
              {t('Görünür işgal veya ikmal kesintisi yok.', 'No visible occupations or supply cuts.')}
            </span>
          )}
          {Array.from(isolated, ([id, troops]) => (
            <button key={id} className="frontSupply" onClick={() => visit(id, troops)}>
              <Unplug />
              {provinceLabel(id) || '#' + (id + 1)} · {t('İkmalsiz', 'Cut off')} · {troops.length}
              <LocateFixed />
            </button>
          ))}
          {Array.from(lines.enemies, ([enemy, fronts]) => (
            <section key={enemy} className="frontSection">
              <button onClick={() => diplomacy(enemy)}>
                <Flag id={enemy} />
                {nation[enemy][lang]}
                <small className="push">{t('Diplomasi', 'Diplomacy')}</small>
              </button>
              {fronts.map((f) => (
                <article key={Math.min(...f.ids)}>
                  {row(f.ids[0])}
                  {f.ids.length > 1 && (
                    <details>
                      <summary>
                        +{f.ids.length - 1} {t('bölge', 'regions')}
                      </summary>
                      {f.ids.slice(1).map(row)}
                    </details>
                  )}
                </article>
              ))}
            </section>
          ))}
        </>
      )}
    </>
  )
}

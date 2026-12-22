import { levelCap, xpPerLevel } from './squad-progress'
import { Medal, Plus, Shield, Swords, Gauge, HeartPulse, Crosshair, ShieldCheck } from 'lucide-react'
import { Dialog } from './Base'
import { config } from './balance'
import { skills, type Game } from './contract'
import { tr } from './labels'
import type { Lang } from './panels'
import { send } from './store'

export function bestOfficer(game: Game, country: string, lang: Lang) {
  const best = game.countries[country].stats.best
  const t = tr(lang)
  return (
    <div className="line bestOfficer">
      <Medal />
      <span>{t('En başarılı komutan', 'Top commander')}</span>
      <strong className="push">
        {best ? best.name + ' · ' + t('Sv. ', 'Lv. ') + best.level + ' · ' + best.xp + ' XP' : '—'}
      </strong>
    </div>
  )
}

export function Officer({
  game,
  country,
  lang,
  id,
  close,
}: {
  game: Game
  country: string
  lang: Lang
  id: number
  close: () => void
}) {
  const t = tr(lang)
  const units = game.units.filter((u) => u.owner === country && u.squad === id && u.hp > 0)
  const record = game.countries[country].squadProgress?.[id]
  const level = record?.level ?? 1
  const points = record?.points ?? 0
  const xp = record?.xp ?? 0
  const morale = Math.round(units.reduce((n, u) => n + u.morale, 0) / Math.max(1, units.length))
  const details = {
    attack: [Swords, t('Saldırı', 'Attack'), t('Tüm kara saldırılarına +%6', '+6% to all ground attacks')],
    defense: [Shield, t('Savunma', 'Defense'), t('Savunma değerine +%6', '+6% to defense rating')],
    speed: [Gauge, t('Hız', 'Speed'), t('Yürüyüş hızına +%8', '+8% marching speed')],
    morale: [
      HeartPulse,
      t('Moral', 'Morale'),
      t(
        'Toparlanma × (1 + 0,1 × puan). Çatışma kaybı aynı katsayıya bölünür.',
        'Recovery × (1 + 0.1 × ranks). Battle morale loss is divided by this factor.',
      ),
    ],
    artillery: [Crosshair, t('Topçu', 'Artillery'), t('Topçu saldırısına +%6', '+6% artillery attack')],
    armor: [
      ShieldCheck,
      t('Zırhlı birlik', 'Armor'),
      t('Tank ve ağır tank saldırısına +%6', '+6% tank and heavy tank attack'),
    ],
  } as const
  const name = record?.name || units[0]?.squadName || t('Komutan', 'Commander')
  return (
    <Dialog close={close} title={name} wide>
      <section className="officer">
        <div className="line">
          <Medal />
          <strong>
            {t('Seviye', 'Level')} {level}/{levelCap}
          </strong>
          <span>
            {xp}
            {level < levelCap ? ' / ' + level * xpPerLevel : ''} XP
          </span>
          <strong className="push">
            {t('Kalan puan', 'Points left')} · {points}
          </strong>
        </div>
        <progress
          aria-label={t('Deneyim', 'Experience')}
          max={xpPerLevel}
          value={level === levelCap ? xpPerLevel : xp % xpPerLevel}
        />
        <div className="officerStats">
          <span>
            {t('Asker', 'Troops')}{' '}
            <b>
              {units.length}/{config.capacity}
            </b>
          </span>
          <span>
            {t('Ortalama moral', 'Avg. morale')} <b>{morale}%</b>
          </span>
          <span>
            {t('İkmalsiz', 'Unsupplied')} <b>{units.filter((u) => u.supplied === false).length}</b>
          </span>
        </div>
        <div className="note">
          {t(
            'İlk seviyeden sonra saldırı ve savunmaya seviye başına +%2. Aynı saldırıdaki beceri bonusları toplanır.',
            'Each level after the first adds 2% to attack and defense. Attack skill bonuses add together.',
          )}
        </div>
        <div className="officerSkills">
          {skills.map((skill) => {
            const [Icon, title, effect] = details[skill]
            return (
              <article key={skill}>
                <Icon size={19} />
                <span>
                  <strong>
                    {title} · {record?.skills[skill] ?? 0}
                  </strong>
                  <small>{effect}</small>
                </span>
                <button
                  className="ico"
                  aria-label={title + ' +1'}
                  disabled={!points || !units.length}
                  onClick={() => send({ type: 'squadSkill', id, skill, spent: level - 1 - points })}
                >
                  <Plus />
                </button>
              </article>
            )
          })}
        </div>
      </section>
    </Dialog>
  )
}

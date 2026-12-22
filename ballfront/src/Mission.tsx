import { FlagTriangleRight, Shield, Swords, Unplug } from 'lucide-react'
import { nation, regions } from './atlas'
import { operationByCode } from './operation-list'
import { config } from './balance'
import type { Game } from './contract'
import { defenseDuration, recoveryDuration } from './thrace'
import { tr } from './labels'
import type { Lang } from './panels'

export function missionFocus(m: NonNullable<Game['thrace'] | Game['operation']>) {
  const a = regions['target' in m ? m.target : m.edirne],
    b = regions['base' in m ? m.base : m.istanbul]
  const height = 'base' in m ? Math.abs(a.y - b.y) + 5.7 : 5.7
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    zoom: Math.min(130, innerWidth / (Math.abs(a.x - b.x) + 5), innerHeight / height),
    key: 0,
  }
}
export function clock(value: number) {
  const n = Math.max(0, Math.ceil(value - 1e-6))
  return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0')
}
export function MissionHUD({ game, lang, compact }: { game: Game; lang: Lang; compact?: boolean }) {
  const t = tr(lang)
  if (game.operation) {
    const m = game.operation
    const op = operationByCode(m.code)!
    const prepare = !game.wars.length
    const held = game.provinces[m.target].owner === m.country
    const Icon = prepare ? FlagTriangleRight : held ? Shield : Swords
    const phase = prepare ? t('Hazırlık', 'Deploy') : held ? t('Savun', 'Defend') : t('Ele geçir', 'Capture')
    const limit = (prepare ? m.warAt : m.until) - game.elapsed
    const keeping = !prepare && held && op.kind === 'take'
    return (
      <section className="missionHUD" data-cut={(!prepare && limit < 15) || undefined}>
        <div>
          <Icon size={15} /> {op.target} · {phase} {clock(limit)}
        </div>
        {keeping ? (
          <strong>
            {t('Kesintisiz kontrol', 'Uninterrupted control')} · {clock(Math.floor(m.held + 1e-6))} /{' '}
            {clock(op.hold)}
          </strong>
        ) : (
          !compact && <small>{op.goal[lang]}</small>
        )}
        {!compact && prepare && (
          <small>
            {nation[m.enemy][lang]} ·{' '}
            {t(
              '1. Ordu kartındaki kalkanla sınıra dizil.',
              'Tap the shield on the first army card to deploy.',
            )}
          </small>
        )}
        {!compact && !held && !prepare && (
          <small>
            {t('1. Ordu kartındaki kılıçla saldır.', 'Tap the sword on the first army card to attack.')}
          </small>
        )}
      </section>
    )
  }
  const m = game.thrace!
  const prepare = m.warAt === undefined
  const alert = m.cutAt !== undefined
  const end = m.warAt === undefined ? config.justify : m.warAt + defenseDuration
  const Icon = alert ? Unplug : prepare ? FlagTriangleRight : Shield
  return (
    <section className="missionHUD" data-cut={alert || undefined}>
      <div>
        <Icon size={15} />
        {t('Trakya Hattı', 'Thrace Line')} · {prepare ? t('Hazırlık', 'Prepare') : t('Savunma', 'Defense')}{' '}
        {clock(end - game.elapsed)}
      </div>
      {alert ? (
        <strong role="status">
          {t('Kara hattını geri al', 'Restore the land route')} ·{' '}
          {clock(m.cutAt! + recoveryDuration - game.elapsed)}
        </strong>
      ) : (
        !compact && (
          <small>
            {t(
              "Edirne'yi savun. İstanbul ile kara bağlantısını açık tut.",
              'Defend Edirne. Keep the land route to Istanbul open.',
            )}
          </small>
        )
      )}
      {prepare && !compact && (
        <small>
          {t('1. Orduyu Bulgaristan sınırına gönder.', 'Deploy the first army to the Bulgarian border.')}
        </small>
      )}
    </section>
  )
}

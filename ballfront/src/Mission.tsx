import { FlagTriangleRight, Shield, Unplug } from 'lucide-react'
import { regions } from './atlas'
import { config } from './balance'
import type { Game } from './contract'
import { defenseDuration, recoveryDuration } from './thrace'
import { tr } from './labels'
import type { Lang } from './panels'

export function missionFocus(m: NonNullable<Game['thrace']>) {
  const a = regions[m.edirne],
    b = regions[m.istanbul]
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    zoom: Math.min(130, innerWidth / (Math.abs(a.x - b.x) + 5), innerHeight / 5.7),
    key: 0,
  }
}
export function clock(value: number) {
  const n = Math.max(0, Math.ceil(value - 1e-6))
  return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0')
}
export function MissionHUD({ game, lang, compact }: { game: Game; lang: Lang; compact?: boolean }) {
  const t = tr(lang)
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

import { ChevronsRight, Flag, Scan, Shield } from 'lucide-react'
import type { Layer, Order } from './contract'
import { label, tr } from './labels'
import type { Lang } from './panels'

const palettes = {
  political: ['#e38e7b', '#e1c375', '#8bc8b3'],
  military: ['#749964', '#9ac181', '#457268'],
  terrain: ['#ddb775', '#ad8458', '#ece0b9'],
}

// The three frequently used layers are directly reachable. The existing
// layers key still gives access to every overlay, including sovereignty.
export function MapKeys({ layer, lang, change }: { layer: Layer; lang: Lang; change: (v: Layer) => void }) {
  return (
    <section className="mapKeys">
      <small>{tr(lang)('Harita modları', 'Map modes')}</small>
      <div>
        {(Object.keys(palettes) as (keyof typeof palettes)[]).map((mode) => {
          const [a, b, c] = palettes[mode]
          return (
            <button
              key={mode}
              onClick={() => change(mode)}
              aria-pressed={layer === mode}
              title={label(mode, lang)}
              aria-label={label(mode, lang)}
            >
              <svg
                viewBox="0 0 32 28"
                stroke="#2a2523"
                strokeWidth="1.4"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M2 6 11 2V22L2 26Z" fill={a} />
                <path d="M11 2 21 6V26L11 22Z" fill={b} />
                <path d="M21 6 30 2V22L21 26Z" fill={c} />
                <path d="M2 17 7 14 11 15 16 11 21 16 26 12 30 13V22L21 26 11 22 2 26Z" fill="#36190e2c" />
                <path d="M4 21 9 17 14 20 20 18 28 9" stroke="#fffa" strokeDasharray="2 2" fill="none" />
              </svg>
            </button>
          )
        })}
      </div>
      <span>{label(layer, lang)}</span>
    </section>
  )
}

export function FieldOrders({
  lang,
  aim,
  all,
  action,
  selected,
  total,
}: {
  lang: Lang
  aim?: Order
  all: () => void
  selected: number
  total: number
  action: (mode: 'attack' | 'guard' | 'advance') => void
}) {
  const t = tr(lang)
  return (
    <nav className="fieldOrders" aria-label={t('Hızlı emirler', 'Field orders')}>
      <button
        className="assault"
        aria-pressed={aim === 'attack'}
        onClick={() => action('attack')}
        title={t('Saldırılacak sınırı seç', 'Choose a border to attack')}
      >
        <ChevronsRight />
        {t('Taarruz', 'Assault')}
      </button>
      <button
        aria-pressed={selected === total}
        onClick={all}
        title={t('Tüm kara birliklerini seç', 'Select all land units')}
      >
        <Scan />
        <span>{t('Hepsini seç', 'Select all')}</span>
      </button>
      <button
        aria-pressed={aim === 'guard'}
        onClick={() => action('guard')}
        title={t('Seçtiğin sınır boyunca savunma hattı kur', 'Form a line on a selected border')}
      >
        <Shield />
        <span>{t('Hat kur', 'Form line')}</span>
      </button>
      <button
        onClick={() => action('advance')}
        title={t('Savaş cephelerinde ilerle', 'Advance on war fronts')}
      >
        <Flag />
        <span>{t('İlerle', 'Advance')}</span>
      </button>
    </nav>
  )
}

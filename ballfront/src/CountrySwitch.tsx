import { useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { nations, nation } from './atlas'
import { Flag } from './Base'
import { tr } from './labels'
import { switchCountry, useStore } from './store'

export default function CountrySwitch() {
  const { lang, session, connected, joining } = useStore()
  const [next, select] = useState('')
  if (!session) return null
  const { game, country } = session
  const t = tr(lang)
  const free = (id: string) => !game.players[id] && !game.countries[id].fallen
  return (
    <>
      <div className="line">
        <Flag id={next || country} />
        <select
          value={next}
          onChange={(e) => select(e.target.value)}
          aria-label={t('Ülke seç', 'Select country')}
          disabled={joining}
        >
          <option value="">
            {nation[country][lang]} · {t('Sen', 'You')}
          </option>
          {nations
            .filter((n) => n.id !== country)
            .map((n) => (
              <option key={n.id} value={n.id} disabled={!free(n.id)}>
                {n[lang]}
                {free(n.id)
                  ? ''
                  : game.players[n.id]
                    ? t(' · Dolu', ' · Taken')
                    : t(' · Teslim oldu', ' · Surrendered')}
              </option>
            ))}
        </select>
      </div>
      {next && (
        <small>
          {t(
            'Oyun kaldığı yerden sürer. Eski ülkeni yapay zekâ yönetir.',
            'The campaign continues. AI will take over your previous country.',
          )}
        </small>
      )}
      <button disabled={!connected || joining || !next || !free(next)} onClick={() => switchCountry(next)}>
        <ArrowLeftRight />
        {t('Ülke değiştir', 'Switch country')}
      </button>
    </>
  )
}

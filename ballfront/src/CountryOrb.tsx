import { memo } from 'react'
import { flagURL } from './models/flags'
import './country-orb.css'

const headwear: Record<string, string> = {
  germany: 'visor',
  japan: 'visor',
  ussr: 'visor',
  usa: 'visor',
  china: 'visor',
  italy: 'plume',
  france: 'kepi',
  vichy: 'kepi',
  turkey: 'kepi',
  uk: 'beret',
  britain: 'beret',
  canada: 'beret',
  spain: 'beret',
  australia: 'beret',
  austria: 'bare',
  poland: 'bare',
  switzerland: 'bare',
}
const styles = ['bare', 'beret', 'helmet', 'visor', 'kepi', 'helmet']

export const CountryOrb = memo(function CountryOrb({
  id,
  size = 30,
  className = '',
}: {
  id: string
  size?: number
  className?: string
}) {
  const n = id.charCodeAt(0) + id.length * 3 + (id.charCodeAt(2) || 0)
  const hat = headwear[id] || styles[n % styles.length]
  const cloth = ['#58653e', '#354455', '#7e6245', '#526b62', '#54454b'][n % 5]
  return (
    <span className={'countryOrb ' + className} aria-hidden="true" style={{ width: size, height: size }}>
      <span style={{ backgroundImage: 'url(' + flagURL(id) + ')' }} />
      <svg viewBox="0 0 100 100" fill="#fffef4" stroke="#211d21" strokeWidth="3.7" strokeLinejoin="round">
        <ellipse cx="38" cy="55" rx="7.6" ry="11.6" />
        <ellipse cx="68" cy="55" rx="7.6" ry="11.6" />
        <g transform={n % 2 ? 'rotate(-6 50 30)' : 'rotate(6 50 30)'}>
          {hat === 'visor' && (
            <>
              <path d="M17 29 Q-2 23 6 14 Q42 -1 86 9 Q107 17 84 29Z" fill={cloth} />
              <path d="M16 24 Q46 18 84 24 L82 33 Q52 28 18 34Z" fill="#edbf59" />
              <path d="M19 34 Q48 28 82 33 Q69 43 37 37Z" fill="#3e3631" />
              <circle cx="52" cy="19" r="5.2" fill="#ffda69" />
            </>
          )}
          {hat === 'beret' && (
            <>
              <path
                d="M21 34 Q-7 29 10 15 Q37 -5 76 17 L84 30 Q53 26 21 34Z"
                fill={id === 'britain' || id === 'uk' ? '#442b38' : cloth}
              />
              <path d="M24 34 Q58 23 82 31" fill="none" strokeWidth="6" />
              <circle cx="66" cy="20" r="5" fill="#edbd57" />
            </>
          )}
          {hat === 'kepi' && (
            <>
              <path d="M19 34 L16 13 Q43 3 80 12 L79 32Z" fill={cloth} />
              <path d="M20 26 Q51 21 79 25" fill="none" stroke="#ffcf67" />
              <path d="M19 33 Q57 24 85 33 Q80 43 19 33Z" fill="#403337" />
              <path d="m52 15 5 5 -5 5 -5 -5Z" fill="#ffc543" strokeWidth="1.6" />
            </>
          )}
          {(hat === 'helmet' || hat === 'plume') && (
            <>
              <path d="M10 34 Q18 5 49 6 Q80 4 88 32 L94 38 Q58 31 8 40Z" fill={cloth} />
              <path d="M25 24 Q33 12 53 13" stroke="#fff8" fill="none" strokeLinecap="round" />
              {hat === 'plume' && <path d="M24 22 Q4 -6 3 48 Q20 39 24 22" fill="#283131" />}
              <circle cx="61" cy="24" r="4" fill="#ffc957" strokeWidth="2" />
            </>
          )}
        </g>
      </svg>
    </span>
  )
})

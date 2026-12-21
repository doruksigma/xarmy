import { useState, type ReactNode } from 'react'
import {
  Check,
  ChevronRight,
  Globe2,
  Music,
  Settings,
  Star,
  Trophy,
  X,
  Volume2,
  VolumeX,
  UserRound,
} from 'lucide-react'
import { get, prefs, socket, useStore } from './store'
import { DisplayButton } from './Display'
import { flagURL } from './Models'
import { tr } from './labels'
import type { SceneProps } from './contract'

export function Flag({ id }: { id: string }) {
  return <img className="flag" alt="" src={flagURL(id)} />
}
export function Icon({
  label,
  click,
  children,
  active,
}: {
  label: string
  click: () => void
  children: ReactNode
  active?: boolean
}) {
  return (
    <button className={'ico ' + (active ? 'active' : '')} aria-label={label} title={label} onClick={click}>
      {children}
    </button>
  )
}
export function Dialog({
  title,
  close,
  children,
  wide,
}: {
  title: string
  close: () => void
  children: ReactNode
  wide?: boolean
}) {
  return (
    <div
      className="shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={'glass dialog ' + (wide ? 'wide' : '')}
      >
        <header>
          <h2>{title}</h2>
          <Icon label={tr(get().lang)('Kapat', 'Close')} click={close}>
            <X />
          </Icon>
        </header>
        <div className="stack content">{children}</div>
      </section>
    </div>
  )
}
export function SettingsView() {
  const { lang, quality, volume } = useStore(),
    t = tr(lang)
  return (
    <>
      <label>
        <Globe2 /> {t('Dil', 'Language')}
      </label>
      <div className="row">
        {(['tr', 'en'] as const).map((l) => (
          <button key={l} className={lang === l ? 'active' : ''} onClick={() => prefs({ lang: l })}>
            {l === 'tr' ? 'Türkçe' : 'English'}
          </button>
        ))}
      </div>
      <label>
        <Settings /> {t('Grafik kalitesi', 'Graphics quality')}
      </label>
      <div className="row">
        {[t('Düşük', 'Low'), t('Orta', 'Medium'), t('Yüksek', 'High'), 'Ultra'].map((l, i) => (
          <button
            key={l}
            className={quality === i ? 'active' : ''}
            onClick={() => prefs({ quality: i as SceneProps['quality'] })}
          >
            {l}
          </button>
        ))}
      </div>
      <label>
        <Music />
        {t('Müzik ve sesler', 'Audio')} · {Math.round(volume * 100)}%
        <input
          aria-label={t('Ses', 'Volume')}
          type="range"
          min={0}
          max={100}
          value={Math.round(volume * 100)}
          onChange={(e) => prefs({ volume: +e.target.value / 100 })}
        />
      </label>
      <DisplayButton lang={lang} text />
      <p className="note">
        {t(
          'Turkuaz sınırlar ulaşılabilir, sarı sınır ordunun hedefidir. Çapraz kılıçların yanındaki yüzde, o bölgedeki iki tarafın kalan kara gücünde senin payını gösterir.',
          'Cyan borders are reachable. Gold marks your destination. The percentage beside crossed swords is your share of remaining ground strength in the contested province.',
        )}
      </p>
      <p className="note">
        {t(
          'Aynı bölgede toplanan askerler tek topta görünür. Üstündeki sayı asker sayısıdır. Her 10 kara askerine bir komutan atanır. Karttaki bayrak hedef sınırı gösterir. Kalkanla savun, kılıçlarla saldır. Takviyeler komutanın etkin emrini izler. Bir kısmını kendin yönlendirmek için Böl ile yüzde seç.',
          'Troops gathered in a province share a ball showing their total. Each ten ground troops get a commander. The flag shows the assigned border. Use the shield to defend or swords to attack. Recruits follow active orders. Use Split to select a percentage for a manual order.',
        )}
      </p>
      <p className="note">
        {t(
          'Karada ve denizde WASD ile yürü. Koşarken zıplamak için Shift basılıyken boşluğa bas. Bakışını değiştirmek için sağ fare tuşunu basılı tutup sürükle. Tekerlekle göz hizasından tüm Avrupa’ya kadar uzaklaş. F kamerayı sıfırlayıp başkente döndürür, Esc menüyü açar.',
          'Use WASD on land and water. Hold Shift to run and press Space to jump, even while running. Hold the right mouse button and drag to look around. Scroll from eye level to a view of all Europe. F resets the camera at your capital. Esc opens the menu.',
        )}
      </p>
      <p className="note">
        {t(
          'Sol kolla yürürken aynı anda koşabilir, zıplayabilir ve sağda sürükleyerek etrafa bakabilirsin. İki parmakla yakınlaştır. Bir ülkenin toprağına dokunarak diplomasiyi aç. Birlik seçiliyse dokunduğun yer emrin hedefi olur.',
          'You can use the stick, sprint, jump and swipe to look around at the same time. Pinch to zoom. Tap a country’s territory to open diplomacy. With troops selected, tap to give an order.',
        )}
      </p>
      <p className="note">
        {t(
          'M ile taktik haritayı açıp kapat. Haritayı sağ tuşla sürükle veya ok tuşlarıyla kaydır. Karakterini iki görünümde de yönetebilirsin.',
          'Press M to toggle the tactical map. Right-drag or use the arrow keys to pan it. You can control your character in both views.',
        )}
      </p>
    </>
  )
}
export function Profile() {
  const { profile, lang } = useStore(),
    [nick, setNick] = useState(profile.name),
    t = tr(lang)
  return (
    <>
      <div className="row scores">
        {[
          [t('Oyun', 'Games'), profile.games],
          [t('Zafer', 'Wins'), profile.wins],
          [t('Fetih', 'Captures'), profile.regions],
        ].map(([k, v]) => (
          <div key={k}>
            {k}
            <b>{v}</b>
          </div>
        ))}
      </div>
      <label>{t('Oyuncu adı', 'Player name')}</label>
      <form
        className="line"
        onSubmit={(e) => {
          e.preventDefault()
          socket.emit('profile', nick)
        }}
      >
        <input value={nick} onChange={(e) => setNick(e.target.value)} maxLength={28} required />
        <button className="gold">
          <Check />
          {t('Kaydet', 'Save')}
        </button>
      </form>
      <p className="note">
        {t(
          'Profiline bu tarayıcıdan erişirsin. Tamamlanan çevrimiçi seferler sıralamaya girer.',
          'Your profile is linked to this browser. Completed online campaigns count towards your rank.',
        )}
      </p>
    </>
  )
}
export function Leaderboard() {
  const { rank, lang } = useStore(),
    t = tr(lang)
  return (
    <>
      <div className="line note">
        <Trophy />
        {t('Oyuncu', 'Player')}
        <span className="push">{t('Zafer / Oyun · Fetih', 'Wins / Games · Captures')}</span>
      </div>
      {rank.map((p, i) => (
        <div key={i} className="line">
          <strong>
            {i + 1}　{p.name}
          </strong>
          <span className="push">
            {p.wins} / {p.games} · {p.regions}
          </span>
        </div>
      ))}
      {!rank.length && (
        <p>
          {t(
            'İlk tamamlanan seferin ardından sıralama burada görünecek.',
            'The rankings will appear after the first completed campaign.',
          )}
        </p>
      )}
    </>
  )
}
export function Utilities({ show }: { show: (name: 'profile' | 'rank' | 'settings') => void }) {
  const { lang, volume, profile } = useStore(),
    t = tr(lang)
  return (
    <nav className="utils">
      <button className="ident" onClick={() => show('profile')} aria-label={t('Profil', 'Profile')}>
        <span>
          <UserRound />
        </span>
        {profile.name}
      </button>
      <Icon
        click={() => {
          show('rank')
          socket.emit('rank')
        }}
        label={t('Liderlik Tablosu', 'Leaderboard')}
      >
        <Trophy />
      </Icon>
      <Icon click={() => prefs({ volume: volume ? 0 : 0.32 })} label={t('Ses', 'Sound')}>
        {volume ? <Volume2 /> : <VolumeX />}
      </Icon>
      <DisplayButton lang={lang} />
      <Icon click={() => show('settings')} label={t('Ayarlar', 'Settings')}>
        <Settings />
      </Icon>
    </nav>
  )
}
export function Brand() {
  return (
    <div className="brand" aria-label="Ballfront 1936 World Conquest">
      <svg viewBox="0 0 480 160" aria-hidden="true">
        <defs>
          <linearGradient id="letter" x2="0" y2="1">
            <stop stopColor="#fffef0" />
            <stop offset=".6" stopColor="#fffaee" />
            <stop offset="1" stopColor="#e8d6b9" />
          </linearGradient>
          <linearGradient id="metal" x2="0" y2="1">
            <stop stopColor="#ffe48a" />
            <stop offset="1" stopColor="#efa225" />
          </linearGradient>
        </defs>
        <g transform="skewX(-6)">
          <text x="248" y="83" textLength="460" lengthAdjust="spacingAndGlyphs" className="logoDepth">
            BALLFRONT
          </text>
          <text x="248" y="78" textLength="460" lengthAdjust="spacingAndGlyphs" fill="url(#letter)">
            BALLFRONT
          </text>
          <text
            x="253"
            y="148"
            fontSize="77"
            textLength="155"
            lengthAdjust="spacingAndGlyphs"
            className="logoDepth"
          >
            1936
          </text>
          <text
            x="253"
            y="144"
            fontSize="77"
            textLength="155"
            lengthAdjust="spacingAndGlyphs"
            fill="url(#metal)"
          >
            1936
          </text>
        </g>
        {[false, true].map((v) => (
          <g key={String(v)} transform={v ? 'translate(480 0) scale(-1 1)' : ''} fill="url(#metal)">
            <path d="M20 102H106V110H30ZM40 115H106V122H49ZM61 127H106V133H69Z" />
            <path d="M135 96L140 110L156 111L144 121L148 137L135 128L121 137L125 121L113 111L129 110Z" />
          </g>
        ))}
      </svg>
      <div>WORLD CONQUEST</div>
    </div>
  )
}

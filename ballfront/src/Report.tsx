import { bestOfficer } from './Officer'
import { clock } from './Mission'
import { site, useStore } from './store'
import { defenseDuration } from './thrace'
import { Trophy } from 'lucide-react'
import { Dialog, Flag } from './Base'
import { world, nation, countriesFor, regions } from './atlas'
import { operationByCode } from './operation-list'
import type { Game } from './contract'
import { tr } from './labels'
import { date } from './protocol'

type Props = { game: Game; country: string; lang: 'tr' | 'en'; exit: () => void }

export default function Report({ game, country, lang, exit }: Props) {
  const t = tr(lang)
  const winners = game.winners ?? []
  const seconds = Math.floor(game.elapsed)
  const stats = game.countries[country].stats
  const { saving, saveError } = useStore()
  const failure = site && saveError && !saving && (
    <div role="alert" className="saveStatus">
      {t('Sonuç kaydedilemedi.', 'Could not save the result.')}
      <button onClick={() => site?.emit('save')}>{t('Yeniden dene', 'Retry')}</button>
      <button onClick={() => site?.emit('discard')}>{t('Kaydetmeden çık', 'Exit without saving')}</button>
    </div>
  )
  const m = game.thrace ?? game.operation
  if (m) {
    const op = game.operation && operationByCode(game.operation.code)
    const success = winners.includes(country)
    const duration =
      m.warAt === undefined ? 0 : Math.min(op?.duration ?? defenseDuration, game.elapsed - m.warAt)
    const victory =
      op?.kind === 'take'
        ? t('Zafer · Hedef ele geçirildi', 'Victory · Objective secured')
        : t('Zafer · Hat korundu', 'Victory · Line held')
    const reason = op
      ? m.loss === 'deadline'
        ? t('Hedef gereken süre boyunca tutulamadı.', 'The objective was not held long enough.')
        : (m.loss === 'base' ? op.base : op.target) + t(' kaybedildi.', ' fell.')
      : m.loss === 'istanbul'
        ? t('İstanbul kaybedildi.', 'Istanbul fell.')
        : m.loss === 'cut'
          ? t('Kara hattı zamanında kurulamadı.', 'The land route was not restored in time.')
          : t('Savunma sona erdiğinde hat kapalıydı.', 'The route was cut at the end of the defense.')
    return (
      <Dialog title={op?.[lang] ?? t('Trakya Hattı', 'Thrace Line')} close={exit} wide>
        <h3>{success ? victory : t('Görev başarısız', 'Mission failed')}</h3>
        {!success && <span>{reason}</span>}
        <div className="officerStats">
          <span>
            {op?.kind === 'take' ? t('Çatışma süresi', 'Battle time') : t('Savunma süresi', 'Defense time')}{' '}
            <b>{clock(duration)}</b>
          </span>
          <span>
            {t('Kayıplar', 'Losses')} <b>{stats.lost}</b>
          </span>
          <span>
            {'held' in m ? (
              <>
                {t('Kontrol süresi', 'Control time')}{' '}
                <b>
                  {clock(Math.floor(m.held + 1e-6))} / {clock(op!.hold)}
                </b>
              </>
            ) : (
              <>
                {t('İkmal kesintileri', 'Supply cuts')} <b>{m.cuts}</b>
              </>
            )}
          </span>
        </div>
        {bestOfficer(game, country, lang)}
        {failure}
        <div className="row">
          <button className="gold" disabled={saving} onClick={() => site?.emit('replay')}>
            {t('Tekrar oyna', 'Play again')}
          </button>
          <button onClick={exit}>{t('Ana menüye dön', 'Return to menu')}</button>
        </div>
      </Dialog>
    )
  }
  const held: Record<string, number> = {}
  let european = 0,
    victoryLand = 0
  for (const r of regions) {
    if (!r.home) continue
    const owner = game.provinces[r.id].owner
    held[owner] = (held[owner] ?? 0) + 1
    if (r.europe) {
      european++
      if (winners.includes(owner)) victoryLand++
    }
  }
  const rows = countriesFor(game)
    .map(({ id }) => ({
      id,
      winner: winners.includes(id),
      territories: held[id] ?? 0,
      player: game.players[id],
      wins: game.countries[id].stats.wins,
    }))
    .sort(
      (a, b) =>
        Number(b.winner) - Number(a.winner) ||
        b.territories - a.territories ||
        b.wins - a.wins ||
        a.id.localeCompare(b.id),
    )
  const won = winners.includes(country)
  const title = won
    ? t('Zafer', 'Victory')
    : winners.length
      ? t('Sefer sona erdi', 'Campaign complete')
      : t('Teslimiyet', 'Surrender')
  return (
    <Dialog title={title} wide close={exit}>
      <div className="line note">
        <Flag id={country} />
        {nation[country][lang]} · {date(game.elapsed, lang, game.scenario)}
        <span className="push">
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
        </span>
      </div>
      {winners.length > 0 ? (
        <>
          <div className="line" style={{ color: '#ffcf68' }}>
            <Trophy size={22} />
            <strong>{winners.map((id) => nation[id][lang]).join(' · ')}</strong>
            <b className="push">{((victoryLand * 100) / european).toFixed(1)}%</b>
          </div>
          <progress
            max={european}
            value={victoryLand}
            style={{ width: '100%', accentColor: '#f1c461', height: 7 }}
            aria-label={
              world ? t('Dünya kontrolü', 'World control') : t('Avrupa kontrolü', 'Control of Europe')
            }
          />
        </>
      ) : (
        <p className="note">
          {t(
            'Ülken teslim oldu. Diğer ülkeler sefere devam ediyor.',
            'Your country surrendered. The other countries are still playing.',
          )}
        </p>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 8 }}>
        {[
          [t('Alınan bölgeler', 'Regions captured'), stats.captured],
          [t('Kazanılan savaşlar', 'Wars won'), stats.wins],
          [t('Üretilen birlikler', 'Units produced'), stats.produced],
          [t('Kaybedilen birlikler', 'Units lost'), stats.lost],
        ].map(([name, value]) => (
          <div key={name} style={{ background: '#07162688', padding: 12, borderRadius: 8 }}>
            <div className="note">{name}</div>
            <strong style={{ fontSize: 23 }}>{value}</strong>
          </div>
        ))}
      </div>
      {bestOfficer(game, country, lang)}
      <strong>{t('Sıralama', 'Standings')}</strong>
      <div style={{ maxHeight: 240, overflowY: 'auto', display: 'grid', gap: 7 }}>
        {rows.map((r, i) => (
          <div
            className="line"
            key={r.id}
            style={{
              padding: 6,
              background: r.id === country ? '#d89b2326' : 'transparent',
              borderRadius: 6,
            }}
          >
            <b style={{ minWidth: 24, textAlign: 'center', color: r.winner ? '#ffd576' : 'inherit' }}>
              {i + 1}
            </b>
            <Flag id={r.id} />
            <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              <strong>{nation[r.id][lang]}</strong>
              <div className="note">{r.player || t('Yapay zekâ', 'AI')}</div>
            </div>
            <div className="push" style={{ textAlign: 'right' }}>
              <b>
                {r.territories} {t('bölge', 'regions')}
              </b>
              <div className="note">
                {r.wins} {t('zafer', 'wins')}
              </div>
            </div>
          </div>
        ))}
      </div>
      {failure}
      <button className="gold" onClick={exit}>
        {t('Ana menüye dön', 'Return to menu')}
      </button>
    </Dialog>
  )
}

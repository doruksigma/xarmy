import { useState } from 'react'
import { CountryOrb } from './CountryOrb'
import { Check, Clock3, X, ChevronRight, ChevronLeft } from 'lucide-react'
import { nation } from './atlas'
import { Flag, Dialog } from './Base'
import { daysPerSecond, timeline } from './calendar'
import type { Game } from './contract'
import type { Coop } from './protocol'
import { date } from './protocol'
import { tr } from './labels'
import { send, socket, useStore } from './store'
import './council.css'

export function Partners({ coop, country, open }: { coop: Coop; country: string; open: () => void }) {
  const lang = useStore((s) => s.lang)
  const t = tr(lang)
  const team = coop.players.filter((p) => p.country === country)
  const [expanded, expand] = useState(true)
  return (
    <section className="fieldPlayers" data-open={expanded}>
      <button
        className="togglePlayers"
        aria-label={t('Oyuncular', 'Players')}
        aria-expanded={expanded}
        onClick={() => expand(!expanded)}
      >
        {expanded ? <ChevronRight /> : <ChevronLeft />}
      </button>
      {expanded && (
        <div className="playerLedger">
          {coop.players
            .filter((p) => p.country !== country)
            .map((p) => (
              <button
                key={p.id}
                onClick={open}
                className={p.away ? 'away' : ''}
                title={nation[p.country]?.[lang]}
              >
                <CountryOrb id={p.country} size={21} />
                <b>{p.name}</b>
              </button>
            ))}
        </div>
      )}
      <button className="coopButton glass" onClick={open} title={t('Ortak yönetim', 'Co-command')}>
        <CountryOrb id={country} size={22} />
        <span>
          {team.map((p) => (
            <b key={p.id} className={p.away ? 'away' : ''}>
              {p.name}
            </b>
          ))}
        </span>
        {team.length === 1 && <small>{t('Davet', 'Invite')}</small>}
      </button>
    </section>
  )
}
export function TeamDialog({
  coop,
  country,
  close,
  game,
}: {
  coop: Coop
  country: string
  close: () => void
  game: Game
}) {
  const lang = useStore((s) => s.lang),
    t = tr(lang)
  const from = coop.players.find((p) => p.id === coop.incoming)
  const team = coop.players.filter((p) => p.country === country)
  const answer = (action: 'invite' | 'accept' | 'decline' | 'cancel', id: string) => {
    socket.emit('coop', { action, id })
    close()
  }
  return (
    <Dialog title={t('Ortak yönetim', 'Co-command')} close={close}>
      {from ? (
        <>
          <div className="line">
            <Flag id={from.country} />
            <strong>
              {from.name} · {nation[from.country][lang]}
            </strong>
          </div>
          <p>
            {t(
              'Bu ülkeyi birlikte yönetmek için davet edildin. Kabul edersen mevcut ülkeni yapay zekâ devralır.',
              'You have been invited to share control of this country. If you accept, AI will take over your present country.',
            )}
          </p>
          <div className="row">
            <button onClick={() => answer('decline', from.id)}>{t('Reddet', 'Decline')}</button>
            <button className="gold coopAccept" onClick={() => answer('accept', from.id)}>
              {t('Kabul et', 'Accept')}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="line">
            <Flag id={country} />
            {nation[country][lang]} · {team.map((p) => p.name).join(' + ')}
          </div>
          <div className="note">
            {team.length === 2
              ? t(
                  'Aynı orduyu ve kaynakları yönetiyorsunuz. Her iki oyuncu da emir verebilir.',
                  'You share troops and resources. Both players can issue orders.',
                )
              : t(
                  'Arkadaşın aynı odaya boş bir ülkeyle girsin. Buradan davet et. Kabul ederse ülkeni birlikte yönetirsiniz. Davet 90 saniye geçerli.',
                  'Have your friend join this room as any free country. Invite them here to share yours. Invitations last 90 seconds.',
                )}
          </div>
          {team.length === 1 &&
            coop.players
              .filter((p) => p.country !== country)
              .map((p) => {
                const cancel = coop.outgoing === p.id
                const busy = coop.players.some((o) => o.id !== p.id && o.country === p.country)
                return (
                  <div className="line playerRow" key={p.id}>
                    <Flag id={p.country} />
                    <span>
                      {p.name}
                      <small>{nation[p.country][lang]}</small>
                    </span>
                    <button
                      className={cancel ? 'push' : 'push coopInvite'}
                      disabled={
                        !cancel && (busy || !!p.away || !!coop.outgoing || !!game.countries[p.country].fallen)
                      }
                      onClick={() => answer(cancel ? 'cancel' : 'invite', p.id)}
                    >
                      {cancel
                        ? t('Daveti iptal et', 'Cancel invite')
                        : busy
                          ? t('Ekip dolu', 'Full team')
                          : p.away
                            ? t('Çevrimdışı', 'Offline')
                            : t('Ülkeye davet et', 'Invite to country')}
                    </button>
                  </div>
                )
              })}
        </>
      )}
    </Dialog>
  )
}

export function Calendar({ g, close }: { g: Game; close: () => void }) {
  const lang = useStore((s) => s.lang),
    t = tr(lang)
  const h = g.history,
    p = h?.pending
  const event = p && h && timeline[h.results.length]
  const format = (seconds: number) => date(seconds, lang, g.scenario)
  const title = g.scenario
    ? t('Barbarossa Harekâtı', 'Operation Barbarossa')
    : t('Sefer takvimi', 'Campaign calendar')
  const answer = (accept: boolean) => {
    if (p) send({ type: 'history', id: p.id, accept })
    close()
  }
  const status = {
    accepted: t('Uygulandı', 'Enacted'),
    declined: t('Reddedildi', 'Declined'),
    skipped: t('Koşullar oluşmadı', 'Unavailable'),
  }
  return (
    <Dialog title={event ? event[lang] : title} close={close}>
      <div className="line calendarDate">
        <Clock3 size={17} />
        {format(g.elapsed)}
        <small className="push">
          1 {t('sn', 'sec')} = {daysPerSecond} {t('gün', 'days')}
        </small>
      </div>
      {event && p ? (
        <div className="crisis stack">
          <div className="line">
            <Flag id={event.from} />
            {nation[event.from][lang]} <span>→</span>
            <Flag id={event.to} />
            {nation[event.to][lang]}
          </div>
          <b>
            {p.country === event.to
              ? t('Teklifi kabul ediyor musun?', 'Accept this proposal?')
              : event.kind === 'annex'
                ? t('Avusturya’yı ilhak etmek istiyor musun?', 'Propose annexing Austria?')
                : t('Bu kararı uygulamak istiyor musun?', 'Proceed with this decision?')}
          </b>
          <p>{event.detail[lang]}</p>
          {event.kind !== 'war' && p.country === event.from && (
            <div className="note">
              {g.players[event.to]
                ? t('Karşı oyuncunun onayı gerekir.', 'The other player must consent.')
                : t('Yapay zekânın kabul olasılığı %90.', 'AI acceptance chance is 90%.')}
            </div>
          )}
          <small>
            {Math.max(0, Math.ceil(p.until - g.elapsed))}{' '}
            {t('sn sonra yanıtsız teklif reddedilir.', 'sec until automatic decline.')}
          </small>
          <div className="row">
            <button onClick={() => answer(false)}>
              <X />
              {t('Hayır', 'No')}
            </button>
            <button className="gold historyYes" onClick={() => answer(true)}>
              <Check />
              {t('Evet', 'Yes')}
            </button>
          </div>
        </div>
      ) : g.scenario ? (
        <>
          <div className="line">
            <Flag id="germany" />
            80 <span> / </span>
            <Flag id="ussr" />
            70
          </div>
          <p>
            {t(
              '22 Haziran 1941. Doğu Cephesi’nde savaş başladı. Almanya 80, Sovyetler Birliği 70 kara birliğiyle başlar. Avrupa’nın %75’ini 60 saniye tut.',
              '22 June 1941. War on the Eastern Front. Germany starts with 80 ground units and the Soviet Union with 70. Hold 75% of Europe for 60 seconds.',
            )}
          </p>
        </>
      ) : (
        <>
          <div className="note">
            {t(
              'Her oyun saniyesinde iki takvim günü geçer. Kararlar sınırlara, diplomasiye ve oyuncu onayına bağlıdır.',
              'Each simulation second advances two calendar days. Decisions depend on borders, diplomacy and player consent.',
            )}
          </div>
          {timeline.map((e, i) => {
            const result = h?.results[i]
            const sec = Math.ceil(e.at - g.elapsed)
            return (
              <details className="calendarEntry" key={i}>
                <summary>
                  <b>{e[lang]}</b>
                  <small>
                    {format(e.at)} ·{' '}
                    {result
                      ? status[result]
                      : sec <= 0
                        ? t('Karar bekleniyor', 'Pending')
                        : Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0')}
                  </small>
                </summary>
                {e.detail[lang]}
              </details>
            )
          })}
        </>
      )}
    </Dialog>
  )
}

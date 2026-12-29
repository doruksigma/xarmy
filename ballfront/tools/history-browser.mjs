import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = new URL('/games/ballfront', process.env.BF_SITE || 'http://127.0.0.1:3000')
assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use a local Next server')

// Speed up only the wait for concurrent decisions in this isolated browser profile. Advance
// a *closed* save's clock, never its countries, attacks, outcomes or scores.
function slot({ code, elapsed }) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('ballfront:1936:campaigns')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('slots', elapsed === undefined ? 'readonly' : 'readwrite')
      const store = tx.objectStore('slots')
      const request = store.get(code)
      let save
      request.onsuccess = () => {
        const row = request.result
        save = JSON.parse(row.current.raw)
        if (elapsed !== undefined) {
          if (!save.paused || save.room.code !== 'SOLO') return tx.abort()
          save.game.elapsed = save.room.elapsed = elapsed
          row.current.raw = JSON.stringify(save)
          store.put(row)
        }
      }
      tx.oncomplete = () => resolve(save)
      tx.onabort = () => reject(tx.error)
      db.close()
    }
  })
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
})
try {
  const page = await browser.newPage({
    viewport: { width: 740, height: 360 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(60000)
  await page.route('**/*', (r) =>
    new URL(r.request().url()).origin === url.origin ? r.continue() : r.abort(),
  )
  await page.addInitScript((origin) => {
    if (location.origin !== origin) return
    localStorage.setItem('ballfront:1936:quality', '0')
    localStorage.setItem('ballfront:1936:volume', '0')
    Element.prototype.requestFullscreen = () => Promise.reject(new DOMException('Fullscreen denied'))
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (message, ...rest) {
      if (['start', 'resume', 'replay'].includes(message?.op)) window.ready = false
      if (message?.op === 'ready') window.ready = true
      return post.call(this, message, ...rest)
    }
  }, url.origin)
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  const game = page.frameLocator('[data-ballfront-stage] iframe')
  const frame = () => page.frame({ url: new URL('/ballfront/index.html', url).href })
  const button = (name) => game.getByRole('button', { name, exact: true })
  const tap = (name) => button(name).tap()

  const read = (code, elapsed) => page.evaluate(slot, { code, elapsed })
  const ready = async () => {
    await game.locator('.hud').waitFor()
    await frame().waitForFunction(() => window.ready)
  }
  const exit = async () => {
    await tap('Menü')
    await tap('Kaydet ve çık')
    await game.locator('.specialOperations').waitFor()
  }
  await tap('Oyuna Katıl')
  await game.locator('.nations button').filter({ hasText: 'Almanya' }).tap()
  await tap('Tek oyunculu')
  await ready()
  const calendar = game.locator('.gazette')
  const upcoming = calendar.locator('.gazetteEntries button')
  await game.locator('.day').tap()
  await calendar.waitFor()
  assert.ok((await upcoming.count()) > 50)
  assert.equal(await upcoming.filter({ hasText: 'Pearl Harbor' }).count(), 0)
  assert.equal(await upcoming.filter({ hasText: 'Avusturya ilhakı' }).count(), 1)
  const closeCalendar = () => calendar.locator('header button').tap()
  await closeCalendar()
  await exit()
  const date = (Date.UTC(1938, 2, 12) - Date.UTC(1936, 0, 1)) / 86400000 / 2
  const initial = await read('SOLO', date)
  assert.ok(initial.game.chronicle)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await tap('Sefere devam et')
  await ready()
  await tap('Devam et')
  // Several German proposals are now due together. Earlier votes must
  // neither suppress Austria nor multiply after a save and reload.
  const title = calendar.locator('.gazetteArticle h2')
  const yes = calendar.locator('.historyYes')
  const no = calendar.locator('.historyNo')
  await yes.waitFor()
  assert.match(await title.innerText(), /Ren Bölgesi/)
  assert.ok(await calendar.locator('.gazetteMap canvas').isVisible())
  assert.equal(await calendar.locator('.gazetteParties img').count(), 2)
  await yes.tap()
  await title.filter({ hasText: 'Roma-Berlin' }).waitFor()
  await no.tap()
  const austria = title.filter({ hasText: 'Avusturya ilhakı' })
  await austria.waitFor()
  if (process.env.BF_HISTORY_SHOT) await page.screenshot({ path: process.env.BF_HISTORY_SHOT })
  await closeCalendar()
  await exit()
  const waiting = (await read('SOLO')).game.chronicle
  assert.equal(waiting.outcomes.rhineland.result, 'accepted')
  assert.equal(waiting.outcomes['rome-berlin'].result, 'declined')
  assert.deepEqual(
    waiting.pending.map((p) => p.event),
    ['anschluss'],
  )
  await page.reload({ waitUntil: 'domcontentloaded' })
  await tap('Sefere devam et')
  await ready()
  await tap('Devam et')
  await austria.waitFor()
  await no.tap()
  await calendar.waitFor({ state: 'hidden' })
  await game.locator('.dispatchAlert').waitFor()
  await game.locator('.day').tap()
  await austria.waitFor()
  assert.match(
    (await calendar.locator('.gazetteOutcome').innerText()).toLocaleLowerCase('tr-TR'),
    /reddedildi/,
  )
  await closeCalendar()
  await exit()
  const solo = await read('SOLO')
  const h = solo.game.chronicle
  assert.equal(h.outcomes.anschluss.result, 'declined')
  assert.deepEqual(h.outcomes.anschluss.votes, [{ country: 'germany', human: true, accept: false }])
  assert.equal(Object.keys(h.outcomes).length, h.cursor)
  assert.deepEqual(h.outcomes.rhineland, waiting.outcomes.rhineland)
  assert.equal(h.pending.length, 0)
  assert.ok(!solo.game.countries.austria.fallen)
  console.log('European schedule, concurrent votes, resumed Austrian decision and outcome journal passed')
  await game.locator('.specialOperations').tap()
  assert.equal(await game.locator('.opCard').count(), 10)
  await game.locator('.operationEast').tap()
  await game.locator('.eastSide').first().tap()
  await ready()
  assert.match(await game.locator('.day').innerText(), /1941/)
  if (process.env.BF_SHOT) await page.screenshot({ path: process.env.BF_SHOT })
  await exit()
  const east = await read('EAST')
  assert.equal(east.game.scenario, 'barbarossa')
  assert.equal(east.country, 'germany')
  assert.deepEqual(east.game.wars, [['germany', 'ussr']])
  assert.deepEqual(await read('SOLO'), solo)
  await game.locator('.specialOperations').tap()
  assert.equal(await game.locator('.opCard').count(), 10)
  await game.locator('.operationEast').tap()
  await game.locator('.dialog button').filter({ hasText: 'Devam et' }).tap()
  await ready()
  await tap('Kaydet ve çık')
  await game.locator('.specialOperations').waitFor()
  assert.deepEqual((await read('EAST')).game.units, east.game.units)
  assert.deepEqual(errors, [])
  console.log('Mobile Barbarossa start and resume in EAST, preserving SOLO passed')
} finally {
  await browser.close()
}

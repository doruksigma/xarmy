import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mapReady } from './map-browser.mjs'
import atlas from '../src/atlas.json' with { type: 'json' }

const url = new URL('/games/ballfront', process.env.BF_SITE || 'http://127.0.0.1:3000')
assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use a local Next server')

// Speed up only the two long waits in this isolated browser profile. Advance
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
          if (!save.paused || save.room.code !== 'THRACE') return tx.abort()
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
  const read = (code = 'THRACE', elapsed) => page.evaluate(slot, { code, elapsed })
  const hud = game.locator('.missionHUD')
  const mission = 'Trakya Hattı'
  async function exit() {
    await tap('Kaydet ve çık')
    await game.locator('.specialOperations').waitFor()
  }
  async function resume(elapsed) {
    if (elapsed !== undefined) await read('THRACE', elapsed)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await game.locator('.specialOperations').tap()
    await tap(mission)
    await tap('Devam et')
    await button('Kaydet ve çık').waitFor()
    await frame().waitForFunction(() => window.ready)
  }
  await tap('Hızlı Oyun')
  await frame().waitForFunction(() => window.ready)
  await tap('Menü')
  await exit()
  const solo = await read('SOLO')
  await game.locator('.specialOperations').tap()
  await tap(mission)
  await hud.waitFor()
  await frame().waitForFunction(() => window.ready)
  await mapReady(game)
  await game.locator('.squadSelect').first().tap()
  await button('Sınıra dağıt').waitFor()
  if (process.env.BF_SHOT) await page.screenshot({ path: process.env.BF_SHOT })
  assert.match(await hud.innerText(), /Edirne/)
  for (const element of [button('Başkent'), button('Sınıra dağıt'), button('Otomatik saldır')]) {
    await element.tap({ trial: true })
  }
  await tap('Menü')
  await button('Kaydet ve çık').waitFor()
  assert.equal(await button('Ülke değiştir').count(), 0)
  await exit()
  const prep = await read()
  const g = prep.game
  assert.equal(prep.room.code, 'THRACE')
  assert.equal(prep.country, 'turkey')
  assert(prep.paused && g.elapsed > 0 && g.elapsed < 60)
  assert(
    !g.wars.length &&
      g.justifications.some((j) => j.from === 'bulgaria' && j.to === 'turkey' && j.ready === 60),
  )
  assert.equal(atlas.regions[g.thrace.istanbul].city, 'İstanbul')
  const soldiers = g.units.filter(
    (u) => u.owner === 'turkey' && ['infantry', 'motor', 'tank', 'heavy', 'artillery'].includes(u.kind),
  )
  assert.equal(soldiers.length, 10)
  assert(soldiers.every((u) => u.region === g.thrace.istanbul))
  await resume()
  await page.waitForTimeout(1200)
  await exit()
  assert.equal((await read()).game.elapsed, g.elapsed)
  console.log('Touch controls, Istanbul garrison, 60s preparation, paused resume and country lock passed')

  await resume(59)
  await tap('Devam et')
  await hud.filter({ hasText: 'Savunma' }).waitFor()
  await tap('Diplomasi')
  await game.getByText(/Bu görevde diplomasi kapalı/).waitFor()
  assert.equal(await game.getByRole('button', { name: /Barış/ }).count(), 0)
  await tap('Diplomasi')
  await tap('Menü')
  await exit()
  const war = (await read()).game
  assert.equal(war.thrace.warAt, 60)
  assert.deepEqual(
    war.wars.map((w) => w.slice().sort()),
    [['bulgaria', 'turkey']],
  )
  await resume(war.thrace.warAt + 299)
  await tap('Devam et')
  await button('Tekrar oyna').waitFor()
  await game.getByText('Zafer · Hat korundu').waitFor()
  const report = await game.locator('.officerStats').innerText()
  assert.match(report, /Savunma süresi\s+5:00/)
  assert.match(report, /İkmal kesintileri\s+0/)
  assert.match(report, /Kayıplar/)
  await game.locator('.bestOfficer').waitFor()
  await tap('Tekrar oyna')
  await hud.waitFor()
  await frame().waitForFunction(() => window.ready)
  await tap('Menü')
  await exit()
  const replay = await read()
  assert(replay.game.elapsed < 60 && replay.game.thrace.cuts === 0 && !replay.game.winners)
  assert.deepEqual(await read('SOLO'), solo)
  assert.deepEqual(errors, [])
  console.log(
    'Bulgarian declaration, mission diplomacy limits, final defense tick, replay and SOLO isolation passed',
  )
} finally {
  await browser.close()
}

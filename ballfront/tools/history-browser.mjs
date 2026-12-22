import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const url = new URL('/games/ballfront', process.env.BF_SITE || 'http://127.0.0.1:3000')
assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use a local Next server')

// Speed up only the wait for the first decision in this isolated browser profile. Advance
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
  await game.locator('.day').tap()
  assert.equal(await game.locator('.calendarEntry').count(), 10)
  await tap('Kapat')
  await exit()
  await read('SOLO', 399)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await tap('Sefere devam et')
  await ready()
  await tap('Devam et')
  await game.locator('.historyYes').waitFor()
  assert.match(await game.locator('.crisis').innerText(), /Avusturya/)
  await tap('Hayır')
  await game.locator('.crisis').waitFor({ state: 'hidden' })
  await exit()
  const solo = await read('SOLO')
  assert.equal(solo.game.history.results[0], 'declined')
  console.log('Germany campaign calendar, restored Austrian question and rejection passed')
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

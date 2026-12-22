import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader'],
})
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
const errors = []
context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)))
context.setDefaultTimeout(60000)
await context.addInitScript(() => {
  if (!location.protocol.startsWith('http')) return
  localStorage.setItem('ballfront:1936:quality', '0')
  localStorage.setItem('ballfront:1936:volume', '0')
})
const url = new URL('/games/ballfront', process.env.BF_SITE || 'http://127.0.0.1:3000')
assert(['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname), 'Use a local Next server')
await context.route('**/*', (route) =>
  new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort(),
)
async function open() {
  const page = await context.newPage()
  await page.goto(url.href, { waitUntil: 'domcontentloaded' })
  const frame = page.frameLocator('[data-ballfront-stage] iframe')
  const click = (name) => frame.getByRole('button', { name, exact: true }).click()
  const save = (code = 'SOLO') =>
    page.evaluate(
      (code) =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open('ballfront:1936:campaigns')
          request.onerror = () => reject(request.error)
          request.onsuccess = () => {
            const db = request.result
            const read = db.transaction('slots').objectStore('slots').get(code)
            read.onerror = () => reject(read.error)
            read.onsuccess = () => resolve(JSON.parse(read.result.current.raw))
            db.close()
          }
        }),
      code,
    )
  return { page, frame, click, save }
}
try {
  const first = await open()
  await first.click('Hızlı Oyun')
  await first.frame.locator('.squadGuard').first().click()
  await first.click('Tüm sınırlara')
  await first.frame.locator('.squadTile[data-order="guard"]').first().waitFor()
  await first.click('Üretim')
  await first.click('Üretime al')
  await first.click('Üretim')
  await first.click('Menü')
  await first.click('Kaydet ve çık')
  await first.frame.locator('.resumeCard').waitFor()
  const a = await first.save()
  const country = a.game.countries.turkey
  assert.equal(a.country, 'turkey')
  assert.ok(a.game.elapsed > 0)
  assert.ok(Object.values(country.squadOrders).some((o) => o.order === 'guard'))
  assert.ok(country.queue.some((q) => q.kind === 'infantry') || country.stats.produced)
  await first.page.close()
  const second = await open()
  await second.click('Hızlı Oyun')
  await second.click('Vazgeç')
  await second.click('Sefere devam et')
  await second.click('Kaydet ve çık')
  await second.frame.locator('.resumeCard').waitFor()
  const b = await second.save()
  assert.equal(b.country, a.country)
  assert.equal(b.game.elapsed, a.game.elapsed)
  assert.deepEqual(b.game.units, a.game.units)
  assert.deepEqual(b.game.countries.turkey, country)
  assert.deepEqual(b.game.commanders, a.game.commanders)
  console.log('SOLO border deployment, production and exact paused save across tabs passed')
  // Seed a promotion earned by the same squad. All spending and following
  // saves are made through the real card, worker and IndexedDB transaction.
  const squad = Object.keys(country.squadOrders)[0]
  await second.page.evaluate(
    (id) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('ballfront:1936:campaigns')
        open.onsuccess = () => {
          const db = open.result
          const tx = db.transaction('slots', 'readwrite')
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error)
          const store = tx.objectStore('slots')
          const read = store.get('SOLO')
          read.onsuccess = () => {
            const slot = read.result
            const copy = JSON.parse(slot.current.raw)
            Object.assign(copy.game.countries.turkey.squadProgress[id], { level: 2, xp: 100, points: 1 })
            slot.current.raw = JSON.stringify(copy)
            store.put(slot)
          }
          db.close()
        }
        open.onerror = () => reject(open.error)
      }),
    squad,
  )
  await second.page.close()
  const third = await open()
  await third.click('Sefere devam et')
  await third.click('Devam et')
  const card = third.frame.locator('.squadTile[data-squad="' + squad + '"]')
  await card.locator('.squadMedal').filter({ hasText: '+1' }).click()
  await third.click('Savunma +1')
  await third.frame.locator('.officerSkills').getByText('Savunma · 1', { exact: true }).waitFor()
  await third.click('Kapat')
  await third.click('Menü')
  await third.click('Kaydet ve çık')
  await third.frame.locator('.resumeCard').waitFor()
  const leader = (await third.save()).game.countries.turkey.squadProgress[squad]
  assert.equal(leader.points, 0)
  assert.equal(leader.skills.defense, 1)
  console.log('Medal, skill confirmation and persistence passed')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}

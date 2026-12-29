import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import atlas from '../src/world-atlas.json' with { type: 'json' }
const site = new URL(process.env.BF_SITE || 'http://127.0.0.1:3000')
assert(['127.0.0.1', 'localhost', '[::1]'].includes(site.hostname))
const dir = process.env.BF_SCREENSHOTS || '.local/browser'
await mkdir(dir, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
})
try {
  const page = await browser.newPage({
    viewport: { width: 1060, height: 611 },
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  const failures = []
  page.on('pageerror', (e) => failures.push(e.message))
  page.on('response', (r) => {
    if (r.url().startsWith(site.origin + '/ballfront/') && !r.ok()) failures.push(r.url() + ' ' + r.status())
  })
  page.setDefaultTimeout(60000)
  await page.addInitScript(() => {
    localStorage.setItem('ballfront:1936:quality', '1')
    localStorage.setItem('ballfront:1936:volume', '0')
    Element.prototype.requestFullscreen = () => Promise.reject(new Error('Unavailable'))
  })
  await page.route('**/*', (r) =>
    new URL(r.request().url()).origin === site.origin ? r.continue() : r.abort(),
  )
  await page.goto(new URL('/games/ballfront', site).href, { waitUntil: 'domcontentloaded' })
  const frame = page.frameLocator('[data-ballfront-stage] iframe')
  const tap = (label) => frame.getByRole('button', { name: label, exact: true }).tap()
  const shot = (name) => page.screenshot({ path: dir + '/world-' + name + '.png' })
  await tap('Oyuna Katıl')
  await frame.locator('.theatre button').last().tap()
  await frame.locator('.theatre [aria-pressed=true]').filter({ hasText: 'Dünya' }).waitFor()
  await frame.locator('.nations button').first().waitFor()
  assert.equal(await frame.locator('.nations button').count(), atlas.nations.length)
  assert.equal(await frame.locator('option[value=alternate]').count(), 0)
  await frame.getByRole('button', { name: 'Tek oyunculu', exact: true }).waitFor()
  await frame.locator('.picker button.gold:enabled').waitFor()
  await shot('atlas')
  await frame.locator('.nations button').filter({ hasText: 'Japonya' }).tap()
  await tap('Tek oyunculu')
  await frame.locator('.hud').waitFor()
  await frame.locator('.day').tap()
  await frame.locator('.gazette').waitFor()
  const items = frame.locator('.gazetteEntries button')
  assert.ok((await items.count()) > 230)
  assert.equal(await items.filter({ hasText: 'Pearl Harbor' }).count(), 1)
  await items.filter({ hasText: 'Pearl Harbor' }).tap()
  await frame.locator('.gazetteArticle h2').filter({ hasText: 'Pearl Harbor' }).waitFor()
  await shot('journal')
  await frame.locator('.gazette header button').tap()
  await shot('japan')
  await tap('Menü')
  await tap('Kaydet ve çık')
  await frame.locator('.resumeCard').waitFor()
  assert.match(await frame.locator('.resumeCard').innerText(), /Japonya/i)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await tap('Sefere devam et')
  await frame.locator('.hud').waitFor()
  await tap('Devam et')
  await tap('Menü')
  await tap('Kaydet ve çık')
  await frame.locator('.resumeCard').waitFor()
  await frame.locator('.theatre button').first().tap()
  await frame.locator('.specialOperations').waitFor()
  assert.equal(await frame.locator('.resumeCard').count(), 0)
  assert.deepEqual(failures, [])
  console.log(
    'World iframe, all countries, Japan, Pearl Harbor, IndexedDB resume and Europe slot isolation passed',
  )
} finally {
  await browser.close()
}

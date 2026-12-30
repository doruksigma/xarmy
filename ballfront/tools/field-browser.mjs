// Run on the local Next game page with the site Worker. No test-only game state.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const site = new URL(process.env.BF_SITE || 'http://127.0.0.1:3000')
assert(['127.0.0.1', 'localhost', '[::1]'].includes(site.hostname))
const dir = process.env.BF_SCREENSHOTS
if (dir) await mkdir(dir, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
})
try {
  const page = await browser.newPage({
    viewport: { width: 1140, height: 668 },
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(60000)
  await page.addInitScript(() => {
    localStorage.setItem('ballfront:1936:quality', '0')
    localStorage.setItem('ballfront:1936:volume', '0')
  })
  await page.goto(new URL('/games/ballfront', site).href, { waitUntil: 'domcontentloaded' })
  const f = page.frameLocator('[data-ballfront-stage] iframe')
  const button = (name) => f.getByRole('button', { name, exact: true })
  const shot = async (name) => {
    if (dir) await page.screenshot({ path: dir + '/field-' + name + '.png' })
  }
  await button('Oyuna Katıl').click()
  const cards = f.locator('.nations button')
  await cards.first().waitFor()
  assert.equal(await cards.count(), 35)
  await f.getByLabel('Sırala').selectOption('name')
  await f.getByLabel('Ülke ara').fill('Türkiye')
  await button('Türkiye').click()
  assert.equal(await cards.count(), 1)
  await button('Tek oyunculu').click()
  await f.locator('.hud').waitFor()
  await button('Hepsini seç').click()
  await f.locator('.ballLocation').filter({ hasText: '10 asker' }).waitFor()
  await page.keyboard.press('x')
  await button('Böl %50').waitFor()
  await page.keyboard.press('x')
  await button('Hat kur').click()
  await button('Tüm sınırlara').click()
  await f.locator('.squadTile[data-order="guard"]').first().waitFor()
  await shot('guard')
  await page.keyboard.press('h')
  await f.locator('.squadTile[data-order="guard"]').waitFor({ state: 'detached' })
  await page.keyboard.press('c')
  await f.locator('.ballLocation').waitFor({ state: 'detached' })
  console.log('Nation search, field deployment, X, H and C passed')
  for (const mode of ['Arazi', 'Askerî', 'Siyasi']) {
    await button(mode).tap()
    await f.locator('.mapKeys button[aria-pressed=true][aria-label="' + mode + '"]').waitFor()
  }
  for (const [width, height] of [
    [1140, 668],
    [1024, 560],
    [844, 390],
    [568, 320],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForFunction(
      (w) => document.querySelector('[data-ballfront-stage] iframe').contentWindow.innerWidth === w,
      width,
    )
    const issues = await f.locator('.battle').evaluate((battle) => {
      const doc = battle.ownerDocument
      const targets = battle.querySelectorAll(
        '.mapTools .line button, .hud .viewButtons button, .fieldOrders button, .commandDock .advisor',
      )
      return [...targets]
        .filter((el) => {
          const r = el.getBoundingClientRect()
          return r.width && !el.contains(doc.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        })
        .map((el) => el.title || el.textContent)
    })
    assert.deepEqual(issues, [], width + 'px obstructed: ' + issues)
    await button('Yakınlaştır').tap()
    await button('Uzaklaştır').tap()
    await shot(String(width))
  }
  assert.deepEqual(errors, [])
  console.log('Map mode keys and camera controls passed at four sizes')
} finally {
  await browser.close()
}

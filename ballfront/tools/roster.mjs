// Run from ballfront with the site or a fresh standalone server running.
// BF_URL may be the Next game route, its embedded page, or the dev server.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

const url = process.env.BF_URL || 'http://127.0.0.1:4173'
const dir = process.env.BF_SCREENSHOTS || '.local/roster'
await mkdir(dir, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader'],
})
const errors = []
let page
async function check(phone) {
  const width = phone ? 390 : 1366
  const wrapper = new URL(url).pathname.replace(/\/$/, '') === '/games/ballfront'
  page = await browser.newPage({
    viewport: { width, height: phone ? (wrapper ? 844 : 775) : 768 },
    isMobile: phone,
    hasTouch: phone,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(35000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    localStorage.setItem('ballfront:1936:quality', '0')
    localStorage.setItem('ballfront:1936:volume', '0')
  })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  const frame = wrapper
    ? await (await page.waitForSelector('iframe[src="/ballfront/index.html"]')).contentFrame()
    : page
  assert.ok(frame)
  const button = (name) => frame.getByRole('button', { name, exact: true })
  const act = async (control) => {
    const el = typeof control === 'string' ? button(control) : control
    if (phone) await el.tap()
    else await el.click()
  }
  const deck = frame.locator('.ballDeck')
  const item = '.troopStrip button.soldier'
  const soldiers = deck.locator(item)
  const selected = deck.locator(item + '[aria-pressed="true"]')
  const count = async (list, n) => {
    if (n > 0) await list.nth(n - 1).waitFor()
    await list.nth(n).waitFor({ state: 'detached' })
    assert.equal(await list.count(), n)
  }
  // A "visible" locator may still sit outside the frame or under another control.
  const visible = async (el) => {
    await el.waitFor()
    const state = await el.evaluate((node) => {
      const r = node.getBoundingClientRect()
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      return {
        name: node.getAttribute('aria-label') || node.innerText,
        rect: [r.x, r.y, r.width, r.height],
        viewport: [innerWidth, innerHeight],
        inside: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
        reachable: node.contains(hit),
        hit: hit?.className,
      }
    })
    assert.ok(state.inside && state.reachable, JSON.stringify(state))
  }
  const verify = async (stage) => {
    await count(soldiers, 10)
    await visible(button('Komutan'))
    await visible(button('Sınıra dağıt'))
    await visible(button('Otomatik saldır'))
    await count(soldiers.locator('.strength'), 10)
    const roster = await soldiers.evaluateAll((nodes) => nodes.map((el) => el.dataset.id))
    assert.ok(roster.every(Boolean))
    assert.equal(new Set(roster).size, 10)
    if (phone) await page.screenshot({ path: dir + '/' + stage + '.png' })
    console.log(stage, '10 soldiers, commander and both orders visible')
  }
  await act('Hızlı Oyun')
  await frame.locator('.ballDeck.overview').waitFor()
  await verify(phone ? 'portrait' : 'desktop')
  await visible(soldiers.first())
  if (await button('Sonraki askerler').isVisible()) {
    const strip = deck.locator('.troopStrip')
    const scroll = async (label, edge) => {
      await act(label)
      const stop = Date.now() + 4000
      while (
        !(await strip.evaluate(
          (node, start) =>
            start ? node.scrollLeft < 1 : node.scrollLeft + node.clientWidth >= node.scrollWidth - 1,
          edge === 'first',
        ))
      ) {
        assert.ok(Date.now() < stop, 'Soldier list did not scroll to ' + edge)
        await page.waitForTimeout(50)
      }
    }
    await scroll('Sonraki askerler', 'last')
    await visible(soldiers.last())
    await scroll('Önceki askerler', 'first')
  }
  const selectedIds = () => selected.evaluateAll((nodes) => nodes.map((n) => n.dataset.id).sort())
  const stackSizes = async () => {
    const keys = await soldiers.evaluateAll((nodes) => nodes.map((n) => n.dataset.stack))
    assert.ok(keys.every(Boolean))
    return [...new Set(keys)].map((key) => keys.filter((x) => x === key).length).sort((a, b) => a - b)
  }
  assert.deepEqual(await stackSizes(), [10])
  await act(soldiers.first())
  await count(selected, 10)
  if (phone) await page.setViewportSize({ width: 844, height: 390 })
  await verify(phone ? 'landscape-capital' : 'desktop-capital')
  for (const percent of [25, 50, 75]) await visible(button('Böl %' + percent))
  await act('Böl %50')
  await count(selected, 5)
  assert.deepEqual(await stackSizes(), [5, 5])
  const firstHalf = await selectedIds()
  const unselected = deck.locator(item + '[aria-pressed="false"]')
  await act(unselected.first())
  await count(selected, 5)
  const secondHalf = await selectedIds()
  assert.ok(secondHalf.every((id) => !firstHalf.includes(id)))
  await act('Çoklu seç')
  await act(unselected.first())
  await count(selected, 10)
  const cities = frame.getByLabel('Şehre gönder', { exact: true })
  await act('Birleştir')
  await button('Böl %50').waitFor()
  assert.deepEqual(await stackSizes(), [10])
  await act('Böl %50')
  await count(selected, 5)
  const commanded = await selectedIds()
  await act('Komutan')
  const panel = frame.locator('.squadPanel')
  await panel.getByLabel('Komutan adı').fill('Anadolu')
  await act('Komutan oluştur')
  const commander = panel.locator('.squadPick').filter({ hasText: 'Anadolu' })
  await visible(commander)
  await act(commander)
  await count(selected, 5)
  assert.deepEqual(await selectedIds(), commanded)
  await act('Seçimi kaldır')
  await frame.locator('.ballDeck.overview').waitFor()
  await count(selected, 0)
  await verify(phone ? 'landscape-rest' : 'desktop-rest')
  await act('Komutan')
  await act(commander)
  await count(selected, 5)
  assert.deepEqual(await selectedIds(), commanded)
  await act('Sınıra dağıt')
  await act('Tüm sınırlara')
  await deck
    .locator('.ballLocation')
    .getByText(/Sınırı koru/)
    .waitFor()
  await cities.locator('option').filter({ hasText: 'Ankara · 5 asker' }).waitFor({ state: 'attached' })
  console.log('Capital stack, 5+5 split, re-merge and five-soldier commander deployment passed', width)
  await page.close()
}
try {
  await check(true)
  await check(false)
  assert.deepEqual(errors, [])
} catch (e) {
  if (page && !page.isClosed()) {
    console.error((await page.locator('body').innerText()).slice(-500), errors)
    await page.screenshot({ path: dir + '/failure.png' }).catch(() => {})
  }
  throw e
} finally {
  await browser.close()
}

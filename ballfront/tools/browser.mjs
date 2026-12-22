import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

const solo = process.env.BF_SOLO === '1'
const url = process.env.BF_URL || 'http://127.0.0.1:4173'
const dir = process.env.BF_SCREENSHOTS || '.local/browser'
await mkdir(dir, { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/chromium',
  args: ['--enable-unsafe-swiftshader'],
})
const errors = []
async function page(phone) {
  const p = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 990, height: 650 },
    hasTouch: phone,
    isMobile: phone,
    reducedMotion: 'reduce',
  })
  p.setDefaultTimeout(35000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url())
  })
  await p.addInitScript(() => {
    localStorage.setItem('ballfront:1936:quality', '0')
    localStorage.setItem('ballfront:1936:volume', '0')
  })
  await p.goto(url)
  if (!solo) await p.waitForSelector('.network .up')
  else await p.getByRole('button', { name: 'Hızlı Oyun', exact: true }).waitFor()
  return p
}
const button = (p, name) => p.getByRole('button', { name, exact: true })
async function frames(p, n = 3) {
  return p.evaluate(async (n) => {
    let now = performance.now()
    for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r))
    return Math.round((n * 1000) / (performance.now() - now))
  }, n)
}
async function screenshot(p, name) {
  await frames(p)
  await p.screenshot({ path: dir + '/' + name + '.png' })
}
async function checkOrbit(p) {
  const { width, height } = p.viewportSize()
  const bearing = p.locator('.walkBearing')
  await bearing.filter({ hasText: /\d+°/ }).waitFor({ state: 'attached' })
  const before = await bearing.textContent()
  async function drag(button) {
    // Keep the entire gesture on the scene, clear of the HUD and the stick.
    await p.mouse.move(width * 0.29, height * 0.51)
    await p.mouse.down({ button })
    await p.mouse.move(width * 0.64, height * 0.51, { steps: 4 })
    await p.mouse.up({ button })
  }
  await drag('left')
  await frames(p)
  assert.equal(await bearing.textContent(), before)
  await drag('right')
  await p.waitForFunction((initial) => {
    const next = document.querySelector('.walkBearing')?.textContent
    return next && /\d+°/.test(next) && next !== initial
  }, before)
  await p.locator('.walkExit').waitFor()
}
try {
  const p = await page(true)
  if (solo) await button(p, 'Hızlı Oyun').tap()
  else {
    await button(p, 'Sunucu Oluştur').tap()
    await p.getByRole('checkbox').check()
    await p.locator('[type=password]').fill('play1936')
    await button(p, 'Ülkeni seç').tap()
    await button(p, 'Sefere Başla').tap()
  }
  await p.waitForSelector('.hud')
  const code = solo ? 'SOLO' : await p.locator('.roomCode').textContent()
  if (!solo) assert.match(code, /^[A-F0-9]{6}$/)
  console.log(solo ? 'Quick play active' : 'Private room with default name created')
  // The first command in a new match must move the avatar, with no view toggle.
  const place = p.locator('.walkPlace')
  await p.locator('.walkExit').waitFor()
  await place.filter({ hasText: 'Ankara' }).waitFor()
  // The HUD can mount before the Three canvas has finished binding input.
  await p.locator('.battle canvas[tabindex="0"]:not(.mini canvas)').first().waitFor()
  await p.keyboard.down('d')
  try {
    await place.filter({ hasNotText: 'Ankara' }).waitFor()
  } finally {
    await p.keyboard.up('d')
  }
  await p.keyboard.press('f')
  await place.filter({ hasText: 'Ankara' }).waitFor()
  await screenshot(p, 'character')
  console.log('Character camera and immediate WASD movement passed')
  const troops = p.locator('.troopStrip button.soldier')
  const selected = p.locator('.troopStrip button.soldier[aria-pressed="true"]')
  const role = p.locator('.ballLocation')
  const dock = p.locator('.commandDock')
  const advisor = dock.locator('.advisor')
  const orders = dock.locator('.extraOrders')
  const firstArmy = p.locator('.squadPick').filter({ hasText: '1. Ordu' }).first()
  const cities = p.getByLabel('Şehre gönder', { exact: true })
  await advisor.waitFor()
  const collapsed = await dock.boundingBox()
  assert.ok(collapsed.width <= 156 && collapsed.height <= 56, JSON.stringify(collapsed))
  assert.equal(await troops.first().isVisible(), false)
  await advisor.tap()
  await firstArmy.waitFor()
  assert.match(await firstArmy.innerText(), /10\s*\/\s*10/)
  await troops.nth(9).waitFor()
  assert.equal(await troops.count(), 10)
  const starting = await troops.evaluateAll((nodes) => nodes.map((n) => n.dataset.stack))
  assert.ok(starting[0])
  assert.equal(new Set(starting).size, 1)
  await firstArmy.tap()
  await firstArmy.waitFor({ state: 'hidden' })
  await role.filter({ hasText: '1. Ordu' }).waitFor()
  const active = await dock.boundingBox()
  assert.ok(active.width <= p.viewportSize().width && active.height <= 56, JSON.stringify(active))
  await checkOrbit(p)
  await role.filter({ hasText: '1. Ordu' }).waitFor()
  await p.keyboard.press('f')
  await p.keyboard.press('m')
  await p.locator('.mapWalk .walkStick').waitFor()
  await role.filter({ hasText: '1. Ordu' }).waitFor()
  await p.keyboard.press('m')
  await p.locator('.walkExit').waitFor()
  console.log('Right-button orbit, left drag and map toggle retained army selection')
  await advisor.tap()
  await selected.nth(9).waitFor()
  assert.equal(await selected.count(), 10)
  await advisor.tap()
  await button(p, 'Seçimi kaldır').tap()
  await role.waitFor({ state: 'hidden' })
  console.log('Compact dock and initial commander with ten assigned troops passed')
  await p.locator('.walkExit').waitFor()
  await place.filter({ hasText: 'Ankara' }).waitFor()
  assert.equal(await troops.count(), 0)
  const stick = await p.locator('.walkStick').boundingBox()
  assert.ok(stick)
  const input = await p.context().newCDPSession(p)
  const left = { x: stick.x + stick.width / 2, y: stick.y + stick.height / 2, id: 0 }
  const right = { ...left, x: left.x + stick.width * 0.4 }
  await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [left] })
  await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [right] })
  try {
    await place.filter({ hasNotText: 'Ankara' }).waitFor()
  } finally {
    await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await input.detach()
  }
  await p.keyboard.press('f')
  await place.filter({ hasText: 'Ankara' }).waitFor()
  await p.locator('.walkExit').tap()
  await p.locator('.mapWalk .walkStick').waitFor()
  await advisor.tap()
  await troops.first().waitFor()
  assert.deepEqual(await troops.evaluateAll((nodes) => nodes.map((n) => n.dataset.stack)), starting)
  await advisor.tap()
  console.log('Touch walk, capital return and original stack passed')
  await button(p, 'Ordu').tap()
  const armies = p.locator('.armyRow')
  await armies.first().waitFor()
  assert.equal(await armies.count(), 1)
  await armies.first().tap()
  await role.getByText('10 asker', { exact: true }).waitFor()
  await orders.tap()
  await cities.locator('option').filter({ hasText: 'Ankara · 10 asker' }).waitFor({ state: 'attached' })
  for (const n of [25, 50, 75]) assert.ok(await button(p, 'Böl %' + n).isVisible())
  await screenshot(p, 'capital')
  await button(p, 'Böl %50').tap()
  await role.getByText('5 asker', { exact: true }).waitFor()
  await advisor.tap()
  await selected.first().waitFor()
  assert.equal(await selected.count(), 5)
  const moving = await selected.evaluateAll((nodes) => nodes.map((n) => n.dataset.id))
  await orders.tap()
  await cities.selectOption({ label: 'Bolu' })
  await cities.waitFor({ state: 'hidden' })
  await orders.tap()
  for (const city of ['Bolu', 'Ankara']) {
    await cities
      .locator('option')
      .filter({ hasText: city + ' · 5 asker' })
      .waitFor({ state: 'attached' })
  }
  await advisor.tap()
  await selected.first().waitFor()
  assert.deepEqual(await selected.evaluateAll((nodes) => nodes.map((n) => n.dataset.id)), moving)
  assert.match(await firstArmy.innerText(), /10\s*\/\s*10/)
  await advisor.tap()
  await screenshot(p, 'split')
  console.log('Capital stack split in half. Five arrived in Bolu and five stayed in Ankara.')
  await button(p, 'Sınıra dağıt').tap()
  await button(p, 'Tüm sınırlara').tap()
  await role.getByText(/Sınırı koru/).waitFor()
  await button(p, 'Başkent').tap()
  await frames(p)
  // Pan in the open map area without depending on the location of a particular border.
  const touch = await p.context().newCDPSession(p)
  const { width, height } = p.viewportSize()
  const drag = async (type, x) =>
    touch.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x ? [{ x: Math.round(width * x), y: Math.round(height * 0.4) }] : [],
    })
  await drag('touchStart', 0.32)
  await drag('touchMove', 0.66)
  await drag('touchEnd')
  await frames(p)
  await role.getByText(/Sınırı koru/).waitFor()
  await p.locator('.toast').waitFor({ state: 'hidden' })
  await screenshot(p, 'front')
  console.log('Touch drag and border deployment passed. Sampled mobile rAF/s', await frames(p, 60))
  if (solo) {
    // Verify the eleventh troop using real production, without mutating game state.
    await button(p, 'Üretim').tap()
    await p.getByText('1 · Anında', { exact: true }).waitFor()
    await button(p, 'Üretime al').tap()
    await button(p, 'Üretim').tap()
    await advisor.tap()
    const secondArmy = p.locator('.squadPick').filter({ hasText: '2. Ordu' })
    await secondArmy.waitFor()
    assert.match(await secondArmy.innerText(), /1\s*\/\s*10/)
    assert.match(await firstArmy.innerText(), /10\s*\/\s*10/)
    await secondArmy.tap()
    await role.filter({ hasText: '2. Ordu' }).waitFor()
    await advisor.tap()
    assert.equal(await selected.count(), 1)
    await advisor.tap()
    console.log('Real production assigned troop eleven to a new commander')
    await button(p, 'Menü').tap()
    await p.getByText('Oyun duraklatıldı', { exact: true }).waitFor()
    await button(p, 'Devam et').tap()
    await p.locator('.walkEnter').tap()
    await p.locator('.walkExit').waitFor()
    await p.keyboard.press('Escape')
    await p.getByText('Oyun duraklatıldı', { exact: true }).waitFor()
    await button(p, 'Devam et').tap()
    await p.locator('.walkExit').waitFor()
    console.log('Solo pause and resume passed')
  } else {
    await p.reload()
    await p.waitForSelector('.hud')
    assert.equal(await p.locator('.roomCode').textContent(), code)
    await button(p, 'Ordu').tap()
    await p.locator('.armyRow').filter({ hasText: 'Sınırı koru' }).first().waitFor()
    console.log('Session and order restored')
    const guest = await page(false)
    await button(guest, 'Ayarlar').click()
    await button(guest, 'English').click()
    await button(guest, 'Close').click()
    await button(guest, 'Private Room').click()
    await guest.locator('input[placeholder=A4B3CF]').fill(code)
    await guest.locator('input[type=password]').fill('play1936')
    await button(guest, 'Choose a country').click()
    await button(guest, 'Start campaign').click()
    await guest.getByText('Country already taken', { exact: true }).waitFor()
    await guest.locator('.nations button').filter({ hasText: 'Germany' }).click()
    await guest.waitForTimeout(1100)
    await button(guest, 'Start campaign').click()
    await guest.waitForSelector('.hud')
    assert.equal(await guest.locator('.roomCode').textContent(), code)
    await guest.locator('.walkExit').waitFor()
    await checkOrbit(guest)
    await button(p, 'Sohbet').tap()
    await button(guest, 'Chat').click()
    await guest.getByPlaceholder('Message').fill('Berlin 1936')
    await button(guest, 'Send').click()
    await p.getByText('Berlin 1936', { exact: true }).waitFor()
    console.log('Second player, English, exclusive seats and chat passed')
    await button(guest, 'Chat').click()
    await guest.keyboard.press('f')
    await guest.mouse.move(486, 305)
    await guest.mouse.wheel(0, -300)
    await screenshot(guest, 'guest')
    await p.close()
    console.log('Sampled desktop rAF/s', await frames(guest, 60))
  }
  assert.deepEqual(errors, [])
} catch (e) {
  console.error(errors)
  for (const context of browser.contexts())
    for (const p of context.pages()) {
      console.error((await p.locator('body').innerText()).slice(-440))
      await p.screenshot({ path: dir + '/failed-' + p.viewportSize().width + '.png' }).catch(() => {})
    }
  throw e
} finally {
  await browser.close()
}

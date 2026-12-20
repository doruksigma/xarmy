import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

const solo = process.env.BF_SOLO === '1'
const url = process.env.BF_URL || 'http://127.0.0.1:4173'
const dir = '.local/browser'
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
  await button(p, 'Ordu').tap()
  await p.locator('.armyRow').first().tap()
  await button(p, 'Tümü').tap()
  await p.getByText('10 asker · 10 top', { exact: true }).waitFor()
  assert.equal(await p.locator('.divide').count(), 0)
  await screenshot(p, 'individual')
  const cities = p.getByLabel('Şehre gönder', { exact: true })
  await cities.selectOption({ label: 'Ankara · 10 asker' })
  await p.getByText('10 asker', { exact: true }).waitFor()
  for (const n of [25, 50, 75]) assert.ok(await button(p, 'Böl %' + n).isVisible())
  await screenshot(p, 'merged')
  await button(p, 'Böl %25').tap()
  await p.getByText('2 asker', { exact: true }).waitFor()
  await screenshot(p, 'split')
  await button(p, 'Tümü').tap()
  await p.getByText('10 asker · 2 top', { exact: true }).waitFor()
  await button(p, 'Sınıra dağıt').tap()
  await p
    .locator('.ballLocation')
    .getByText(/Sınırı koru/)
    .waitFor()
  console.log('10 balls, city merge, 25% split into 2+8, automatic deployment passed')
  await button(p, 'Başkent').tap()
  await frames(p)
  // Pan west from Ankara, then tap the land frontier near Edirne.
  const touch = await p.context().newCDPSession(p)
  const drag = async (type, x) =>
    touch.send('Input.dispatchTouchEvent', { type, touchPoints: x ? [{ x, y: 421 }] : [] })
  await drag('touchStart', 128)
  await drag('touchMove', 287)
  await drag('touchEnd')
  await frames(p)
  await p.touchscreen.tap(108, 310)
  await p
    .locator('.ballLocation')
    .getByText(/Sınırı koru/)
    .waitFor()
  await p.locator('.toast').waitFor({ state: 'hidden' })
  await screenshot(p, 'front')
  console.log('Touch drag and one-tap guard order passed. Sampled mobile rAF/s', await frames(p, 60))
  if (solo) {
    await button(p, 'Menü').tap()
    await p.getByText('Oyun duraklatıldı', { exact: true }).waitFor()
    await button(p, 'Devam et').tap()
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

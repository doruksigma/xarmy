import { chromium } from "../../ballfront/node_modules/playwright-core/index.mjs";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";

const origin = process.env.ORBIT_URL || "http://127.0.0.1:3292";
const dir = process.env.ORBIT_OUT || "/tmp/orbit-check";
const browser = await chromium.launch({
  executablePath: process.env.CHROME || "/usr/bin/chromium",
  args: ["--enable-unsafe-swiftshader", "--disable-dev-shm-usage"],
});
await mkdir(dir, { recursive: true });
const issues = [];
try {
  for (const [width, height, touch] of [
    [1040, 600, false],
    [844, 390, true],
    [390, 844, true],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    await page.addInitScript(() => {
      localStorage.setItem("xarmy:orbit:graphics", "0");
    });
    page.setDefaultTimeout(60000);
    const models = new Set();
    page.on("pageerror", (e) => issues.push(e.message));
    page.on("console", (m) => {
      if (m.type() === "error") issues.push(m.text().slice(-450));
    });
    page.on("response", (r) => {
      if (r.url().endsWith(".glb") && r.ok()) models.add(r.url());
      if (r.status() >= 400) issues.push(r.url() + " " + r.status());
    });
    page.on("crash", () => issues.push("crash"));
    const click = async (name) => {
      const btn = page.getByRole("button", { name, exact: true });
      if (touch) await btn.tap();
      else await btn.click();
    };
    const stage = async (name) => page.locator('[data-page="' + name + '"]').waitFor();
    const shot = async (name) => {
      await page.waitForTimeout(700);
      await page.screenshot({ path: dir + "/" + name + width + ".png" });
      console.log(width, name);
    };
    try {
      await page.goto(origin + "/games/orbit");
      await page.getByText("Sefere başla", { exact: true }).waitFor();
      await shot("title");
      assert.equal(models.size, 6);
      if (!touch) {
        await click("Hangar");
        await shot("bay");
        await click("Geri");
        await click("Kontroller ve ayarlar");
        await click("Ekonomik");
        await click("Geri dön");
      }
      await click("Sefere başla");
      await shot("brief");
      await click("Uçuşa geç");
      await stage("flight");
      if (!touch) {
        await page.keyboard.down("KeyW");
        await page.keyboard.down("Space");
      } else {
        const pos = async (sel) => {
          const r = await page.locator(sel).boundingBox();
          return { x: r.x + r.width * 0.5, y: r.y + r.height * 0.5 };
        };
        const p = await pos("[data-press=stick]");
        const other = await pos("[data-press=boost]");
        const session = await page.context().newCDPSession(page);
        for (const [type, touchPoints] of [
          ["touchStart", [p, other]],
          ["touchMove", [{ ...p, x: p.x + 25 }, other]],
        ]) {
          await session.send("Input.dispatchTouchEvent", { type, touchPoints });
        }
        await page.waitForTimeout(250);
        assert.match((await page.locator("[data-press=stick]").getAttribute("style")) || "", /translate/);
        await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await click("ROTA");
      }
      await shot("fly");
      if (!touch) {
        await page.getByText("Görev tamamlandı", { exact: true }).waitFor({ timeout: 175000 });
        await page.keyboard.up("KeyW");
        await page.keyboard.up("Space");
        await shot("result");
        await click("Hangar");
        await page.getByRole("button", { name: /Gövde ·/ }).click();
        await page.reload();
        await page.getByText("Sefere devam et", { exact: true }).waitFor();
        const save = await page.evaluate(() => JSON.parse(localStorage.getItem("xarmy:orbit:v1")));
        assert.equal(save.levels[0], 1);
        assert.equal(save.log.length, 1);
        await click("Keşif");
        await page.getByText("Keşif uçuşu 1", { exact: true }).waitFor();
        await click("Geri");
        await click("Sonsuz nöbet");
        await click("Uçuşa geç");
        await stage("flight");
        await shot("endless");
      }
      await click("Duraklat");
      await stage("pause");
      await click("Devam et");
      await stage("flight");
      await click("Duraklat");
      await click("Görevi bırak ve menüye dön");
      await stage("title");
    } catch (error) {
      console.error(
        await page
          .locator("body")
          .innerText()
          .then((t) => t.slice(-580)),
        issues,
      );
      await shot("failed");
      throw error;
    } finally {
      await page.close();
    }
  }
  assert.deepEqual(issues, []);
  console.log("Desktop, touch landscape, touch portrait, campaign/save and survival passed");
} finally {
  await browser.close();
}

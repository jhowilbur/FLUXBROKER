// Browser smoke tests against the production build (vite preview).
// Captures screenshots to shots/ and asserts the core flows + zero console errors.

import { expect, test, type Page } from "@playwright/test";

const SHOT = (name: string) => ({ path: `shots/${name}.png` });

function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("pageerror", (err) => errors.push(String(err)));
  return errors;
}

async function newGameSkipTutorial(page: Page): Promise<void> {
  await page.goto("/?debug=1");
  await page.click("#btn-new-game");
  await page.waitForSelector("#screen-game.active");
  await page.click("#tut-skip");
}

test.describe("Gloamward smoke", () => {
  test("title screen renders without console errors", async ({ page }) => {
    const errors = watchConsole(page);
    await page.goto("/");
    await expect(page.locator("#title-logo h1")).toHaveText("GLOAMWARD");
    await expect(page.locator("#btn-new-game")).toBeVisible();
    await page.screenshot(SHOT("01-title"));
    expect(errors).toEqual([]);
  });

  test("new game starts the tutorial and resources rise automatically", async ({ page }) => {
    const errors = watchConsole(page);
    await page.goto("/");
    await page.click("#btn-new-game");
    await page.waitForSelector("#screen-game.active");
    await expect(page.locator("#tutorial-box")).toBeVisible();
    await page.screenshot(SHOT("02-tutorial-welcome"));
    await page.click("#tut-next"); // step 2: watch production
    // lumber buffer must grow on its own (~0.8/s)
    await page.waitForFunction(() => {
      const card = document.querySelector("#fac-lumbercamp .bar-mini > div") as HTMLElement | null;
      return card && parseFloat(card.style.width) > 0;
    }, undefined, { timeout: 15_000 });
    await page.screenshot(SHOT("03-fresh-guild-producing"));
    // collect via the Collect All quick action → tutorial advances
    await page.waitForSelector("#tut-skip"); // still in tutorial
    await page.waitForFunction(() => {
      const t = document.querySelector("#tutorial-box .body")?.textContent ?? "";
      return t.includes("Collect the Timber");
    }, undefined, { timeout: 20_000 });
    await page.click("#btn-collect-all");
    await page.waitForFunction(() => {
      const t = document.querySelector("#tutorial-box .body")?.textContent ?? "";
      return t.includes("Upgrade the Lumber Camp");
    }, undefined, { timeout: 10_000 });
    expect(errors).toEqual([]);
  });

  test("idle loop: collect, upgrade, save, reload restores", async ({ page }) => {
    const errors = watchConsole(page);
    await newGameSkipTutorial(page);
    // accelerate, gather, collect

    await page.click("#dbg-warp-100");
    await page.waitForTimeout(1200);
    await page.click("#btn-collect-all");
    await page.click("#dbg-warp-1");
    // upgrade lumber camp (timber should be plentiful at ×100)
    const upgradeBtn = page.locator("#fac-lumbercamp button", { hasText: "Upgrade" });
    await expect(upgradeBtn).toBeEnabled();
    await upgradeBtn.click();
    await expect(page.locator("#fac-lumbercamp .lvl")).toContainText("Lv 2");
    await page.screenshot(SHOT("04-build-panel-upgrade"));
    // reload: state persists (autosave on action)
    await page.reload();
    await page.click("#btn-continue");
    await page.waitForSelector("#screen-game.active");
    await expect(page.locator("#fac-lumbercamp .lvl")).toContainText("Lv 2");
    expect(errors).toEqual([]);
  });

  test("offline simulation produces a collectible summary", async ({ page }) => {
    const errors = watchConsole(page);
    await newGameSkipTutorial(page);

    await page.click("#dbg-off1");
    await expect(page.locator("#offline-summary")).toBeVisible();
    await expect(page.locator("#offline-summary")).toContainText("1h");
    await expect(page.locator("#offline-summary")).toContainText("Timber");
    await page.screenshot(SHOT("05-offline-summary"));
    await page.click("#btn-collect-offline");
    await expect(page.locator("#offline-summary")).toHaveCount(0);
    // 13h absence reports the 12h cap
    await page.click("#dbg-off13");
    await expect(page.locator("#offline-summary")).toContainText("capped");
    await page.click("#btn-collect-offline");
    expect(errors).toEqual([]);
  });

  test("assigning a worker keeps the game responsive and reflects the new state", async ({ page }) => {
    const errors = watchConsole(page);
    await newGameSkipTutorial(page);
    await page.click("#dbg-grant");
    await page.click("#tab-roster");
    await page.click("#recruit-worker");
    await expect(page.locator(".member-row")).toHaveCount(1);

    // Counter to ensure the rAF loop keeps running across the change event.
    await page.evaluate(() => {
      (window as any).__frameCounter = 0;
      const orig = (window as any).requestAnimationFrame;
      (window as any).requestAnimationFrame = function (cb: any) {
        (window as any).__frameCounter++;
        return orig.call(window, cb);
      };
    });

    // Change the assignment through the dropdown.
    await page.locator(".member-row select").selectOption("lumbercamp");

    // The panel must reflect the new assignment, not stay stale.
    await expect(page.locator(".member-row")).toContainText("at Lumber Camp");

    // The frame loop must still be ticking.
    await page.waitForTimeout(1500);
    const frames = await page.evaluate(() => (window as any).__frameCounter);
    expect(frames, "rAF loop should keep running after an assign").toBeGreaterThan(30);
    expect(errors, "No console errors during assign").toEqual([]);
  });

  test("panels render: roster, expeditions, map; recruiting and assigning works", async ({ page }) => {
    const errors = watchConsole(page);
    await newGameSkipTutorial(page);

    await page.click("#dbg-grant");
    await page.click("#tab-roster");
    await page.click("#recruit-worker");
    await expect(page.locator(".member-row")).toHaveCount(1);
    // assign to lumber camp
    await page.locator(".member-row select").selectOption("lumbercamp");
    await expect(page.locator(".member-row")).toContainText("at Lumber Camp");
    await page.screenshot(SHOT("06-roster-assignment"));
    // hero + expedition
    await page.locator("button", { hasText: /^Hero — / }).click();
    await page.click("#tab-expeditions");
    await page.locator("#expedition-launcher button", { hasText: /L1$/ }).first().click();
    await page.screenshot(SHOT("07-expedition-panel"));
    await page.click("#btn-start-expedition");
    await expect(page.locator("#panel")).toContainText("Patrol the Outskirts");
    // map
    await page.click("#tab-map");
    await expect(page.locator("#panel")).toContainText("Ironroot Hills");
    await page.screenshot(SHOT("08-region-map"));
    expect(errors).toEqual([]);
  });

  test("region unlock via map after meeting requirements", async ({ page }) => {
    const errors = watchConsole(page);
    await newGameSkipTutorial(page);

    await page.click("#dbg-grant");
    // raise guild hall to 2 (requirement) — grant gave plenty
    await page.click("#tab-build");
    await page.locator("#fac-guildhall button", { hasText: "Upgrade" }).click();
    // need 300 lifetime timber: warp briefly
    await page.click("#dbg-warp-100");
    await page.waitForTimeout(1500);
    await page.click("#dbg-warp-1");
    await page.click("#btn-collect-all");
    await page.click("#tab-map");
    const unlock = page.locator("#unlock-ironroot");
    await expect(unlock).toBeEnabled({ timeout: 15_000 });
    await unlock.click();
    await expect(page.locator("#panel")).toContainText("explored");
    expect(errors).toEqual([]);
  });

  test("rival encounter: stance choice, reveal, history, policies, intel", async ({ page }) => {
    const errors = watchConsole(page);
    await newGameSkipTutorial(page);

    // unlock through moonfen
    for (let i = 0; i < 4; i++) await page.click("#dbg-unlock");
    await page.click("#dbg-grant");
    await page.click("#dbg-encounter");
    await page.waitForSelector("#tab-rival");
    await page.click("#tab-rival");
    await expect(page.locator("#encounter-card")).toContainText("choose your stance", { timeout: 10_000 });
    await page.screenshot(SHOT("09-rival-encounter"));
    await page.locator(".stance-btns button.trade").click();
    await expect(page.locator("#rival-reveal")).toBeVisible();
    await page.waitForTimeout(1000); // reveal beat
    await page.screenshot(SHOT("10-rival-reveal"));
    await page.locator("#rival-reveal button", { hasText: "Continue" }).click();
    // history shows a round; record updated
    await expect(page.locator(".history-icons .h-ico")).toHaveCount(1);
    // intel: scout lodge needed for tokens — build it via grant + build panel
    await page.click("#tab-build");
    await page.locator("#fac-scoutlodge button", { hasText: "Build" }).click();


    await page.click("#dbg-grant"); // +10 intel
    await page.click("#tab-rival");
    await page.locator("button", { hasText: "Prediction" }).click();
    await expect(page.locator("#panel")).toContainText("Scouts believe");
    // offline policy select
    await page.locator("#offline-policy").selectOption("defensive");
    await expect(page.locator("#panel")).toContainText("Prefer Guard");
    await page.screenshot(SHOT("11-rival-policy"));
    expect(errors).toEqual([]);
  });

  test("active mission opens, Esc exits safely with baseline", async ({ page }) => {
    const errors = watchConsole(page);
    await newGameSkipTutorial(page);

    await page.click("#dbg-unlock"); // ironroot
    await page.click("#dbg-unlock"); // whisperwood
    await page.click("#dbg-mission");
    await expect(page.locator("#offer-banner")).toBeVisible();
    await page.screenshot(SHOT("12-mission-offer"));
    await page.click("#btn-mission-accept");
    await expect(page.locator("#mission-overlay")).toBeVisible();
    await page.waitForTimeout(700);
    await page.screenshot(SHOT("13-mission-active"));
    await page.keyboard.press("Escape");
    await expect(page.locator("#mission-overlay")).not.toBeVisible();
    await expect(page.locator(".toast").last()).toContainText(/auto-resolved|resolved/i);
    expect(errors).toEqual([]);
  });

  test("prestige path: shrine, beacon, confirm, permanent tree", async ({ page }) => {
    const errors = watchConsole(page);
    await newGameSkipTutorial(page);

    for (let i = 0; i < 4; i++) await page.click("#dbg-unlock"); // through ashenspire
    for (let i = 0; i < 6; i++) await page.click("#dbg-grant"); // flames ×6 → but grant gives 500 each, enough
    await page.click("#tab-prestige");
    await expect(page.locator("#panel")).toContainText("ANCIENT BEACON");
    await page.click("#btn-feed-beacon");
    await expect(page.locator("#panel")).toContainText("100%");
    await page.screenshot(SHOT("14-prestige-ready"));
    await page.click("#btn-prestige");
    await expect(page.locator("#prestige-confirm")).toBeVisible();
    await page.screenshot(SHOT("15-prestige-confirm"));
    await page.click("#btn-prestige-confirm");
    // after reset: dawnshards chip exists, regions locked again
    await expect(page.locator("#chip-dawn")).toBeVisible();
    await page.click("#tab-prestige");
    const buy = page.locator("#panel button", { hasText: "Empower" }).first();
    await expect(buy).toBeEnabled();
    await buy.click();
    await page.screenshot(SHOT("16-permanent-tree"));
    await page.click("#tab-map");
    await expect(page.locator("#panel")).toContainText("Requires");
    expect(errors).toEqual([]);
  });

  test("settings: mute, reduced intensity, export/import, reset confirm", async ({ page }) => {
    const errors = watchConsole(page);
    await newGameSkipTutorial(page);
    await page.click("#tab-settings");
    await page.click("#setting-mute");
    await expect(page.locator("#btn-mute")).toHaveText("🔇");
    await page.click("#setting-reducedIntensity");
    await page.screenshot(SHOT("17-settings"));
    // export → import round trip
    await page.locator("button", { hasText: "Export" }).click();
    const text = await page.locator("textarea").inputValue();
    expect(text.startsWith("GLOAM1.")).toBe(true);
    await page.locator("button", { hasText: "Import" }).click();
    await expect(page.locator("#btn-confirm-danger")).toBeVisible();
    await page.click("#btn-confirm-danger");
    // bad import is rejected with a readable error
    await page.locator("textarea").fill("not a save");
    await page.locator("button", { hasText: "Import" }).click();
    await expect(page.locator(".toast").last()).toContainText("GLOAM1");
    // reset asks for confirmation and returns to a fresh title
    await page.locator("#panel button.danger", { hasText: "Reset save" }).click();
    await expect(page.locator("#btn-confirm-danger")).toBeVisible();
    await page.click("#btn-confirm-danger");
    await page.waitForSelector("#btn-new-game");
    expect(errors).toEqual([]);
  });

  test("mute via M key and panel hotkeys work", async ({ page }) => {
    const errors = watchConsole(page);
    await newGameSkipTutorial(page);
    await page.keyboard.press("KeyM");
    await expect(page.locator("#btn-mute")).toHaveText("🔇");
    await page.keyboard.press("Digit4"); // map tab
    await expect(page.locator("#tab-map")).toHaveClass(/active/);
    expect(errors).toEqual([]);
  });
});

"use strict";

// Run this against a copy made by make_fixtures.py and an Autoindex server.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { pathToFileURL } = require("node:url");
const { chromium } = require(process.env.PW_MODULE || "playwright");
const base = process.env.RETRO_TEST_URL;
const fixture = process.env.RETRO_TEST_SITE;
if (!base || !fixture || !path.isAbsolute(fixture)) throw new Error("Set RETRO_TEST_URL and RETRO_TEST_SITE (scratch copy).");
const nesProfile = { gameId: "demo.nes.lunar-outpost", core: "fceumm", runtime: "emulatorjs-save", content: "game-id" };
const dosProfile = { gameId: "demo.dos.terminal-zero", core: "dosbox_pure", runtime: "emulatorjs-save", content: "game-id" };

function cardHTML(card) {
  return '<script type="application/json" id="game-data">' +
    JSON.stringify(card).replaceAll("<", "\\u003c") + "</script>";
}

async function start(page, launch = () => page.getByRole("button", { name: "Играть", exact: true }).click()) {
  const element = page.locator("#session iframe");
  const frame = page.frameLocator("#session iframe");
  await launch();
  await gameReady(frame);
  const handle = await element.elementHandle();
  return { frame, context: await handle.contentFrame(), element };
}

async function gameReady(frame) {
  await frame.locator("#emulator canvas").waitFor({ timeout: 25000 });
  await frame.locator("#exit").waitFor({ state: "hidden" });
  assert.equal(await frame.locator(".ejs_start_button, #menu").count(), 0);
}

async function reopened(playing) {
  await until(() => playing.context.isDetached(), "old player closed");
  await gameReady(playing.frame);
  playing.context = await (await playing.element.elementHandle()).contentFrame();
}

async function nativeAction(playing, label) {
  await playing.context.evaluate(() => EJS_emulator.menu.open(true));
  await playing.frame.locator(".ejs_menu_bar").getByRole("button", { name: label, exact: true }).click();
}

async function finish(playing) {
  await nativeAction(playing, "Выйти из игры");
  await playing.element.waitFor({ state: "detached", timeout: 10000 });
}

async function refresh(page) {
  await page.locator("#catalog-status").click();
  const panel = page.getByRole("dialog", { name: "Статус каталога" });
  for (const name of ["Работа с сервером", "Работа без живого каталога", "Как выйти на связь"]) {
    assert.equal(await panel.getByRole("heading", { name, exact: true }).count(), 1);
  }
  await panel.getByRole("button", { name: "Перечитать каталог" }).click();
  await page.locator("#catalog-status:not([aria-busy])").waitFor();
  await panel.getByRole("button", { name: "Закрыть" }).click();
}

async function until(check, label, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(150);
  }
  throw new Error("Timed out: " + label);
}

const hash = buffer => createHash("sha256").update(buffer).digest("hex");

async function checkFooter(page, selector) {
  const hints = page.locator(selector);
  await hints.waitFor();
  const [left, button, right, footer] = await Promise.all([
    hints.locator(".hint-group").first().boundingBox(),
    page.locator("#project-about").boundingBox(),
    hints.locator(".hint-group").last().boundingBox(),
    page.locator(".library-footer").boundingBox(),
  ]);
  assert.ok(left.x + left.width <= button.x);
  assert.ok(button.x + button.width <= right.x);
  assert.ok(Math.abs(button.x + button.width / 2 - (footer.x + footer.width / 2)) < 1);
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const context = await browser.newContext({ viewport: { width: 1200, height: 880 }, acceptDownloads: true });
    const unexpected = [];
    context.on("request", request => {
      if (/^https?:/.test(request.url()) && new URL(request.url()).origin !== new URL(base).origin) {
        unexpected.push(request.url());
      }
    });
    await context.addInitScript(() => {
      const buttons = () => Array.from({ length: 17 }, () => ({ pressed: false }));
      window.appTestPad = buttons();
      window.appTestPad2 = buttons();
      window.appTestAxes = [0, 0, 0, 0];
      window.appTestAxes2 = [0, 0, 0, 0];
      window.appTestPadConnected = true;
      window.appTestPad2Connected = false;
      const gamepad = (index, id, buttons, axes) => ({ index, connected: true, mapping: "standard", id,
        buttons: buttons.map(button => ({ ...button })), axes: axes.slice(), timestamp: performance.now() });
      Object.defineProperty(navigator, "getGamepads", {
        configurable: true, value: () => window !== parent ? [] : [null, null,
          window.appTestPadConnected ? gamepad(2, "DualSense synthetic", window.appTestPad, window.appTestAxes) : null,
          null, null,
          window.appTestPad2Connected ? gamepad(5, "Second synthetic", window.appTestPad2, window.appTestAxes2) : null],
      });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    for (const relative of ["README.md", "local/nginx/access.conf", "local/server.env", "local/", "system/tools/README.md",
      "system/reference/retro_library_spec.md", "system/tools/catalog/build_catalog.py"]) {
      const response = await page.request.get(new URL(relative, base).href);
      assert.equal(response.status(), 404, relative);
    }
    const index = await page.request.get(new URL("library/", base).href);
    assert.equal(index.status(), 200);
    assert.ok(Array.isArray(await index.json()));
    const manifestUrl = new URL("system/web/manifest.webmanifest", base);
    const manifestResponse = await page.request.get(manifestUrl.href);
    assert.match(manifestResponse.headers()["content-type"], /^application\/manifest\+json/);
    const manifest = await manifestResponse.json();
    assert.equal(new URL(manifest.start_url, manifestUrl).href, base);
    assert.equal(new URL(manifest.scope, manifestUrl).href, base);
    const worker = await page.request.get(new URL("sw.js", base).href);
    assert.equal(worker.status(), 200);
    assert.match(worker.headers()["content-type"], /javascript/);
    assert.match(await worker.text(), /"system\/web\/"/);
    await page.goto(base);
    await page.getByText("На связи", { exact: true }).waitFor();
    assert.equal(await page.locator(".game-card").count(), 8);
    assert.equal(await page.evaluate(() => isSecureContext && crossOriginIsolated), true);

    const emptyPlatform = path.join(fixture, "library/gba");
    fs.mkdirSync(emptyPlatform);
    try {
      fs.writeFileSync(path.join(emptyPlatform, "platform.json"), JSON.stringify({ schemaVersion: 1, id: "gba", title: "GBA" }));
      await refresh(page);
      assert.equal(await page.getByRole("button", { name: "GBA", exact: true }).count(), 0);
      await page.goto(new URL("#/platform/gba", base).href);
      await page.getByRole("button", { name: "Все игры", exact: true, pressed: true }).waitFor();
      assert.equal(await page.locator(".game-card").count(), 8);

      const firstGame = path.join(emptyPlatform, "landscape");
      fs.mkdirSync(firstGame);
      fs.writeFileSync(path.join(firstGame, "game.html"), cardHTML({ schemaVersion: 1, id: "test.landscape",
        title: "Landscape cover", content: { kind: "single", entry: "test.gba" }, images: { cover: "art/Wide.png" } }));
      fs.writeFileSync(path.join(firstGame, "test.gba"), "fixture");
      fs.mkdirSync(path.join(firstGame, "art"));
      fs.writeFileSync(path.join(firstGame, "art/Wide.png"), Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAEUlEQVR4nGMwTpuJFTFQTwIAbI0mQUiPf4sAAAAASUVORK5CYII=", "base64"));
      await refresh(page);
      await page.getByRole("button", { name: "GBA", exact: true, pressed: true }).waitFor();
      await page.waitForFunction(() => {
        const card = document.querySelector('[data-id="test.landscape"]');
        const image = card?.querySelector(".cover img");
        if (!image?.naturalWidth || !image.src.endsWith("/art/Wide.png")) return false;
        const bounds = image.parentElement.getBoundingClientRect();
        return bounds.width > 0 && Math.abs(bounds.width / bounds.height - 2 / 3) < 0.01 &&
          getComputedStyle(image).objectFit === "contain" && image.parentElement.classList.contains("has-cover");
      });
      await page.locator("#search").fill("missing game");
      assert.equal(await page.locator(".game-card").count(), 0);
      assert.equal(await page.getByRole("button", { name: "GBA", exact: true }).count(), 1);
      await page.locator("#search").fill("");
      fs.rmSync(firstGame, { recursive: true });
      await refresh(page);
      assert.equal(await page.getByRole("button", { name: "GBA", exact: true }).count(), 0);
      await page.getByRole("button", { name: "Все игры", exact: true, pressed: true }).waitFor();
    } finally {
      fs.rmSync(emptyPlatform, { recursive: true });
    }
    await page.goto(new URL("#/", base).href);

    const scratch = path.join(fixture, "library/nes/temporary-browser-test");
    fs.mkdirSync(scratch);
    try {
      const game = path.join(scratch, "game.html");
      fs.writeFileSync(game, cardHTML({ schemaVersion: 1, id: "test.runtime-add", title: "Added at runtime",
        content: { kind: "single", entry: "empty.nes" } }));
      await refresh(page);
      await page.getByRole("link", { name: /Added at runtime/ }).waitFor();
      fs.writeFileSync(game, cardHTML({ schemaVersion: 1, id: "test.runtime-add", title: "Updated in place",
        content: { kind: "single", entry: "empty.nes" },
        descriptionFormat: "markdown", description: "<img src=x onerror=alert(1)> **safe**" }));
      await refresh(page);
      await page.getByRole("link", { name: /Updated in place/ }).click();
      await page.waitForFunction(() => document.activeElement.dataset.action === "favorite");
      assert.equal(await page.locator(".description strong").textContent(), "safe");
      assert.equal(await page.locator(".description img").count(), 0);
      assert.equal(await page.locator(".game-actions").getByText(/Играть|Скачать ROM|Файлы игры/).count(), 0);
      await page.keyboard.press("Escape");
      fs.writeFileSync(game, "{");
      await refresh(page);
      await page.getByText("Ошибки каталога").waitFor();
      assert.equal(await page.locator(".game-card").count(), 8);
    } finally {
      fs.rmSync(scratch, { recursive: true });
    }

    const lunar = page.getByRole("link", { name: /Lunar Outpost/ });
    await page.bringToFront();
    await lunar.focus();
    const hints = page.locator("#gamepad-hints");
    await hints.getByText("L1", { exact: true }).waitFor();
    await hints.getByText("Cross", { exact: true }).waitFor();
    await checkFooter(page, "#gamepad-hints");
    async function press(index, player = 1) {
      await page.evaluate(async ({ index, player }) => {
        const buttons = player === 1 ? appTestPad : appTestPad2;
        const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await settle();
        buttons[index].pressed = true;
        await settle();
        buttons[index].pressed = false;
        await settle();
      }, { index, player });
    }
    await press(0);
    await page.getByRole("heading", { name: "Lunar Outpost" }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.dataset.action), "play");
    await page.locator("#back-hint").waitFor();
    await hints.getByText("Circle", { exact: true }).waitFor();
    await page.locator("#platform-hint").waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Открыть скриншот 1" }).click();
    await page.getByRole("dialog", { name: "Скриншот 1 из 3" }).waitFor();
    await press(1);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Открыть скриншот 1");
    await press(1);
    await lunar.waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.dataset.id), nesProfile.gameId);
    await press(5);
    await page.getByRole("button", { name: "NES", exact: true, pressed: true }).waitFor();
    await press(4);
    await page.getByRole("button", { name: "Все игры", exact: true, pressed: true }).waitFor();
    await page.evaluate(() => { appTestPadConnected = false; });
    await hints.waitFor({ state: "hidden" });
    await lunar.click();
    await page.getByRole("button", { name: "В избранное", exact: true }).click();
    await page.getByRole("button", { name: "Убрать из избранного", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Избранное", exact: true }).click();
    await page.locator(".game-card").nth(1).waitFor({ state: "detached" });
    await lunar.waitFor();
    assert.equal(await page.locator(".game-card").count(), 1);
    await page.reload();
    await lunar.waitFor();
    assert.equal(await page.locator(".game-card").count(), 1);
    await lunar.click();
    await page.getByRole("button", { name: "Убрать из избранного", exact: true }).click();
    await page.getByRole("button", { name: "В избранное", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByText(/Здесь будут игры/).waitFor();
    assert.equal(await page.locator(".game-card").count(), 0);
    await page.getByRole("button", { name: "Избранное", exact: true, pressed: true }).click();
    await lunar.click();
    await page.waitForFunction(() => document.activeElement.dataset.action === "play");
    const controls = await page.locator(".game-actions > *").evaluateAll(items =>
      items.map(item => [getComputedStyle(item).borderRadius, item.getBoundingClientRect().height]));
    assert.ok(controls.every(style => style[0] === controls[0][0] && style[1] === controls[0][1]));

    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Скачать ROM", exact: true }).click();
    assert.equal((await download).suggestedFilename(), "Тест (Save) #100%+.nes");
    await page.evaluate(() => { appTestPadConnected = true; appTestPad2Connected = true; });
    await hints.waitFor();
    let playing = await start(page, async () => {
      await page.getByRole("button", { name: "Играть", exact: true }).focus();
      await press(0);
    });
    await playing.context.waitForFunction(() => EJS_emulator.gamepadSelection[0] === "DualSense synthetic_2");
    await playing.context.waitForFunction(() => EJS_emulator.gamepadSelection[1] === "Second synthetic_5");
    await playing.context.evaluate(() => {
      const manager = EJS_emulator.gameManager;
      const simulate = manager.simulateInput.bind(manager);
      window.padInputs = [];
      manager.simulateInput = (...args) => {
        window.padInputs.push(args);
        return simulate(...args);
      };
    });
    await press(0);
    assert.equal(await playing.context.evaluate(() => padInputs.some(([player, control, value]) =>
      player === 0 && control === 8 && value === 1)), true);
    await press(15);
    await playing.context.waitForFunction(() => padInputs.some(([player, control, value]) =>
      player === 0 && control === 7 && value === 1));
    await page.evaluate(() => { appTestPadConnected = false; });
    await playing.context.waitForFunction(() => EJS_emulator.gamepadSelection[0] === "");
    await page.evaluate(() => { appTestPadConnected = true; });
    await playing.context.waitForFunction(() => EJS_emulator.gamepadSelection[0] === "DualSense synthetic_2");
    await playing.context.evaluate(() => { padInputs.length = 0; });
    await press(0, 2);
    assert.deepEqual(await playing.context.evaluate(() => padInputs), [[1, 8, 1], [1, 8, 0]]);
    assert.equal(await playing.context.evaluate(() => Boolean(EJS_emulator.controls[1][8].value)), false);
    // NES has a digital D-pad. Bind both sticks to it to verify their events reach the game.
    const originalDirections = await playing.context.evaluate(() => [0, 1].map(player => {
      const directions = { 4: "RIGHT_STICK_Y:-1", 5: "RIGHT_STICK_Y:+1", 6: "LEFT_STICK_X:-1", 7: "LEFT_STICK_X:+1" };
      return Object.fromEntries(Object.entries(directions).map(([control, binding]) => {
        const item = EJS_emulator.controls[player][control];
        const original = item.value2;
        item.value2 = binding;
        return [control, original];
      }));
    }));
    await page.evaluate(() => {
      appTestAxes.splice(0, 4, 0.75, 0, 0, -0.65);
      appTestAxes2.splice(0, 4, -0.7, 0, 0, 0.62);
    });
    await playing.context.waitForFunction(() => [[0, 7], [0, 4], [1, 6], [1, 5]].every(
      ([player, control]) => padInputs.some(([p, c, value]) => p === player && c === control && value === 1)));
    await playing.context.evaluate(() => { padInputs.length = 0; });
    await page.evaluate(() => { appTestAxes[0] = -0.75; });
    await playing.context.waitForFunction(() => padInputs.some(([p, c, v]) => p === 0 && c === 7 && v === 0) &&
      padInputs.some(([p, c, v]) => p === 0 && c === 6 && v === 1));
    await playing.context.evaluate(() => { padInputs.length = 0; });
    await page.evaluate(() => {
      appTestAxes.fill(0);
      appTestAxes2.fill(0);
    });
    await playing.context.waitForFunction(() => [[0, 6], [0, 4], [1, 6], [1, 5]].every(
      ([player, control]) => padInputs.some(([p, c, value]) => p === player && c === control && value === 0)));
    await playing.context.evaluate(players => players.forEach((directions, player) => {
      for (const [control, binding] of Object.entries(directions)) EJS_emulator.controls[player][control].value2 = binding;
    }), originalDirections);
    await nativeAction(playing, "Настройки управления");
    const playerCheck = playing.frame.locator(".gamepad-check");
    await playerCheck.getByText("Проверить геймпад", { exact: true }).click();
    await playerCheck.getByText(/Игрок 1 — DualSense synthetic/).waitFor();
    await playerCheck.getByText(/Игрок 2 — Second synthetic/).waitFor();
    await page.evaluate(() => { appTestAxes[2] = 0.75; });
    await playerCheck.getByText(/Правый X 0.75 \/ 0.75/).waitFor();
    await page.evaluate(() => { appTestAxes[2] = 0; });
    await playerCheck.getByText(/Правый X 0.00 \/ 0.75/).waitFor();
    await playerCheck.getByText("Проверить геймпад", { exact: true }).click();
    await playing.frame.locator('.ejs_control_bar[data-index="0"][data-id="0"] .ejs_control_set_button').click();
    await press(3);
    await playing.context.waitForFunction(() => EJS_emulator.controls[0][0].value2 === "BUTTON_4");
    await playing.frame.getByRole("tab", { name: "Игрок 2", exact: true }).click();
    await playing.frame.locator('.ejs_control_bar[data-index="1"][data-id="0"] .ejs_control_set_button').click();
    await press(2, 2);
    await playing.context.waitForFunction(() => EJS_emulator.controls[1][0].value2 === "BUTTON_3");
    await playing.frame.locator(".ejs_popup_container:visible").getByText("Закрыть", { exact: true }).click();
    assert.equal(await playing.frame.locator(".player-bar").count(), 0);
    const volume = await playing.frame.locator('input[data-range="volume"]').evaluate(slider => {
      const style = getComputedStyle(slider);
      return { height: slider.getBoundingClientRect().height, padding: parseFloat(style.paddingTop) };
    });
    assert.ok(volume.height > 0 && volume.height <= 8 && volume.padding === 0, "Volume keeps the thin EmulatorJS track");
    await playing.context.evaluate(() => EJS_emulator.menu.close());
    await playing.frame.locator("#emulator").press("Escape");
    await playing.frame.locator(".ejs_menu_bar:not(.ejs_menu_bar_hidden)").waitFor();
    await nativeAction(playing, "Читы");
    const cheats = playing.frame.locator(".ejs_popup_container:visible").filter({ hasText: "Добавить чит" });
    await cheats.getByText("Добавить чит", { exact: true }).waitFor();
    await cheats.getByText("Закрыть", { exact: true }).click();
    await nativeAction(playing, "Настройки");
    const emulatorSettings = playing.frame.locator(".ejs_settings_parent:visible");
    const settingRows = emulatorSettings.locator(".ejs_settings_main_bar:visible");
    await settingRows.filter({ hasText: "Graphics Settings" }).click();
    await settingRows.filter({ hasText: "VSync" }).click();
    await emulatorSettings.locator('.ejs_option_row[ejs_value="disabled"]:visible').click();
    await playing.context.waitForFunction(() => EJS_emulator.getSettingValue("vsync") === "disabled");
    await playing.context.evaluate(() => EJS_emulator.closeSettingsMenu());
    await playing.context.evaluate(() => EJS_emulator.Module.AL.currentCtx.audioCtx.suspend());
    const enableAudio = playing.frame.locator("#enable-audio");
    await enableAudio.waitFor();
    await enableAudio.click();
    await enableAudio.waitFor({ state: "hidden" });
    assert.equal(await playing.context.evaluate(() => EJS_emulator.Module.AL.currentCtx.audioCtx.state), "running");
    await delay(450);
    const firstCanvas = hash(await playing.frame.locator("canvas").screenshot());
    await until(() => playing.context.evaluate(async profile => {
      const record = await Retro.SaveStore.get(profile, "save");
      return record?.files?.[0]?.data?.[0] === 0xa5;
    }, nesProfile), "NES saved SRAM");
    await finish(playing);
    playing = await start(page);
    await delay(450);
    const secondCanvas = hash(await playing.frame.locator("canvas").screenshot());
    assert.notEqual(firstCanvas, secondCanvas, "Boot screen changes only if battery RAM was loaded");
    await nativeAction(playing, "Сохранить точку");
    await playing.frame.getByText(/Точка сохранена/).waitFor();
    await nativeAction(playing, "Загрузить точку");
    await playing.frame.getByRole("button", { name: "Вернуться к точке" }).click();
    await playing.frame.getByRole("dialog", { name: "Загрузить точку" }).waitFor({ state: "hidden" });
    await nativeAction(playing, "Файлы сохранений");
    await playing.frame.getByText("Дополнительно", { exact: true }).click();
    const exported = page.waitForEvent("download");
    await playing.frame.getByRole("button", { name: "Скачать сохранённую точку" }).click();
    const exportedPath = await (await exported).path();
    const incompatible = JSON.parse(fs.readFileSync(exportedPath, "utf8"));
    const stateProfile = { ...incompatible.record.profile };
    incompatible.record.profile.runtime = "different-core-build";
    await playing.frame.locator('input[type="file"]').setInputFiles({
      name: "wrong-state.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(incompatible)),
    });
    await playing.frame.getByText("Файл предназначен для другого ROM, ядра или версии EmulatorJS.").waitFor();
    const length = await page.evaluate(async profile => {
      const source = await Retro.SaveStore.get(profile, "save");
      return source?.files?.[0]?.data?.length ?? 0;
    }, nesProfile);
    assert.ok(length, "NES save still present after loading compatible state");
    const imported = new Uint8Array(length);
    imported[0] = 7;
    await playing.frame.locator('input[type="file"]').setInputFiles({
      name: "import.srm", mimeType: "application/octet-stream", buffer: Buffer.from(imported),
    });
    await reopened(playing);
    assert.equal(await playing.context.evaluate(() => EJS_emulator.gameManager.getSaveFile(false)[0]), 7);
    await nativeAction(playing, "Файлы сохранений");
    await playing.frame.getByText("Дополнительно", { exact: true }).click();
    await playing.frame.getByRole("button", { name: "Вернуть предыдущую копию сейва" }).click();
    await reopened(playing);
    const restored = await playing.context.evaluate(async profile => (await Retro.SaveStore.get(profile, "save"))?.files?.[0]?.data?.[0], nesProfile);
    assert.equal(restored, 0xa5);
    const previousRevision = await page.evaluate(async profile => (await Retro.SaveStore.get(profile, "state")).revision, stateProfile);
    await playing.context.evaluate(() => {
      const manager = EJS_emulator.gameManager;
      const capture = manager.getState;
      manager.getState = function () {
        manager.getState = capture;
        throw new Error("Test checkpoint failure");
      };
    });
    await nativeAction(playing, "Сохранить точку и выйти");
    await playing.frame.getByText(/Игра осталась открыта.*Test checkpoint failure/).waitFor();
    assert.equal(await page.evaluate(async profile => (await Retro.SaveStore.get(profile, "state")).revision, stateProfile),
      previousRevision);
    await nativeAction(playing, "Сохранить точку и выйти");
    await playing.element.waitFor({ state: "detached" });
    assert.notEqual(await page.evaluate(async profile => (await Retro.SaveStore.get(profile, "state")).revision, stateProfile),
      previousRevision);

    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await page.getByRole("button", { name: "Дополнительные действия" }).click();
    await page.getByRole("button", { name: "Сохранить для игры без интернета" }).click();
    await page.getByText("Файлы загружены. Игра доступна без сети на этом устройстве.").waitFor({ timeout: 20000 });
    await page.getByRole("button", { name: "Закрыть" }).click();
    await page.goto(new URL("#/game/demo.snes.jade-ruins", base).href);
    await page.getByRole("button", { name: "Дополнительные действия" }).click();
    await page.getByRole("button", { name: "Сохранить для игры без интернета" }).click();
    await page.getByText("Файлы загружены. Игра доступна без сети на этом устройстве.").waitFor({ timeout: 20000 });
    await page.getByRole("button", { name: "Закрыть" }).click();
    await page.goto(new URL("#/game/demo.nes.lunar-outpost", base).href);
    await page.evaluate(async () => {
      const shell = (await caches.keys()).find(name => name.startsWith("retro-shell-"));
      const cache = await caches.open(shell);
      const url = Retro.file("local/catalog.js");
      const original = await (await cache.match(url)).text();
      const renamed = original.replace('"folder":"nes/lunar-outpost"', '"folder":"nes/Lunar_Outpost"');
      if (renamed === original) throw new Error("The test snapshot did not include the original folder");
      await cache.put(url, new Response(renamed, { headers: { "Content-Type": "text/javascript" } }));
    });
    await context.setOffline(true);
    await page.reload();
    await page.getByRole("heading", { name: "Lunar Outpost" }).waitFor();
    playing = await start(page);
    await nativeAction(playing, "Управление кэшем игр");
    const cacheManager = playing.frame.getByRole("dialog", { name: "Управление кэшем игр" });
    await cacheManager.getByRole("listitem").filter({ hasText: "Jade Ruins" }).getByText(/МиБ/).waitFor();
    await cacheManager.getByRole("button", { name: "Удалить офлайн-копию игры Jade Ruins" }).click();
    await cacheManager.getByText("Офлайн-копия игры Jade Ruins удалена.").waitFor();
    assert.deepEqual(await page.evaluate(async () => (await Retro.Offline.committed()).map(copy => copy.game.id)),
      [nesProfile.gameId]);
    await cacheManager.getByRole("button", { name: "Закрыть" }).click();
    await finish(playing);
    await context.setOffline(false);
    await page.getByRole("button", { name: "На связи", exact: true }).waitFor();

    const secondGame = path.join(fixture, "library/nes/temporary-preferences-test");
    fs.mkdirSync(secondGame);
    try {
      fs.writeFileSync(path.join(secondGame, "game.html"), cardHTML({
        schemaVersion: 1, id: "test.nes.second", title: "Second NES game",
        content: { kind: "single", entry: "second.nes" },
      }));
      fs.copyFileSync(path.join(fixture, "library/nes/lunar-outpost/Тест (Save) #100%+.nes"),
        path.join(secondGame, "second.nes"));
      await refresh(page);
      await page.goto(new URL("#/game/test.nes.second", base).href);
      await page.reload();
      await page.evaluate(() => { appTestPad2Connected = true; });
      playing = await start(page);
      await playing.context.waitForFunction(() => EJS_emulator.gamepadSelection[1] === "Second synthetic_5");
      assert.deepEqual(await playing.context.evaluate(() => {
        const ejs = EJS_emulator;
        return [ejs.getSettingValue("vsync"), ejs.controls[0][0].value2, ejs.controls[1][0].value2];
      }), ["disabled", "BUTTON_4", "BUTTON_3"]);
      await nativeAction(playing, "Настройки управления");
      await playing.frame.locator(".ejs_popup_container:visible").getByText("Сбросить", { exact: true }).click();
      await playing.frame.locator(".ejs_popup_container:visible").getByText("Закрыть", { exact: true }).click();
      await finish(playing);
      await page.goto(new URL("#/game/demo.nes.lunar-outpost", base).href);
      playing = await start(page);
      assert.deepEqual(await playing.context.evaluate(() => [
        EJS_emulator.getSettingValue("vsync"), EJS_emulator.controls[1][0].value2,
      ]), ["disabled", "BUTTON_2"]);
      await finish(playing);
    } finally {
      fs.rmSync(secondGame, { recursive: true });
    }

    await page.goto(new URL("#/game/demo.dos.terminal-zero", base).href);
    playing = await start(page);
    await until(() => playing.context.evaluate(async profile => {
      const record = await Retro.SaveStore.get(profile, "save");
      return record?.files.some(file => file.path.endsWith(".pure.zip"));
    }, dosProfile), "DOS saved overlay", 20000);
    const overlay = await playing.context.evaluate(async profile => {
      const record = await Retro.SaveStore.get(profile, "save");
      return Array.from(record.files[0].data);
    }, dosProfile);
    assert.ok(Buffer.from(overlay).includes("PROGRESS.DAT"));
    await finish(playing);
    playing = await start(page);
    const overlayAgain = await playing.context.evaluate(() => {
      const folder = "/data/saves/DOSBox-pure/";
      const name = EJS_emulator.gameManager.FS.readdir(folder).find(name => name.endsWith(".pure.zip"));
      return name && Array.from(EJS_emulator.gameManager.FS.readFile(folder + name));
    });
    assert.deepEqual(overlayAgain, overlay);
    await finish(playing);
    for (const [id, core] of [
      ["demo.snes.jade-ruins", "snes9x"], ["demo.megadrive.night-shift", "genesis_plus_gx"],
      ["demo.gb.crystal-depths", "gambatte"], ["demo.gbc.dune-courier", "gambatte"],
    ]) {
      await page.goto(new URL("#/game/" + id, base).href);
      playing = await start(page);
      assert.equal(await playing.context.evaluate(() => EJS_emulator.getCore()), core);
      assert.equal(await playing.context.evaluate(() => EJS_emulator.getSettingValue("vsync")), "enabled");
      assert.equal(await playing.frame.locator("canvas").evaluate(canvas => canvas.width > 0 && canvas.height > 0), true);
      await finish(playing);
    }
    assert.deepEqual(unexpected, []);
    await page.evaluate(async () => {
      const catalog = await Retro.SaveStore.getSetting("catalog");
      await Retro.SaveStore.setSetting("catalog", { ...catalog, psxController: "standard" });
    });
    await page.getByRole("button", { name: "Настройки", exact: true }).click();
    const preferences = page.getByRole("dialog", { name: "Настройки библиотеки" });
    await preferences.getByText("Проверить геймпад", { exact: true }).click();
    await preferences.getByText(/DualSense synthetic · стандартная раскладка/).waitFor();
    await page.evaluate(() => { window.appTestPad[1].pressed = true; });
    await preferences.getByText(/Кнопки: Circle/).waitFor();
    await preferences.getByText("Завершить проверку", { exact: true }).click();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await preferences.isVisible(), true);
    await page.evaluate(() => { window.appTestPad[1].pressed = false; });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.evaluate(() => { window.appTestPad[1].pressed = true; });
    await preferences.waitFor({ state: "hidden" });
    await page.evaluate(() => { window.appTestPad[1].pressed = false; });
    assert.equal(await preferences.getByRole("combobox", { name: "Контроллер PS1" }).count(), 0);
    await page.reload();
    await page.getByRole("button", { name: "На связи", exact: true }).waitFor();
    await page.getByRole("button", { name: "Настройки", exact: true }).click();
    const fullExport = page.waitForEvent("download");
    await preferences.getByRole("button", { name: "Скачать копию" }).click();
    const backup = await (await fullExport).path();
    const exportedBackup = JSON.parse(fs.readFileSync(backup, "utf8"));
    assert.ok(exportedBackup.records.length >= 3);
    assert.equal(Object.hasOwn(exportedBackup.preferences, "psxController"), false);
    await preferences.getByText("Игры без интернета", { exact: true }).click();
    await preferences.getByRole("button", { name: "Удалить офлайн-копии" }).click();
    await preferences.getByText("Офлайн-копии удалены.").waitFor();
    assert.equal(await page.evaluate(async profile => (await Retro.SaveStore.get(profile, "save"))?.files?.[0]?.data?.[0],
      nesProfile), 0xa5);
    const backupInput = preferences.locator('input[type="file"]');
    await backupInput.setInputFiles(backup);
    await preferences.getByText(/Восстановлено записей: [3-9]/).waitFor();
    await backupInput.setInputFiles({ name: "old-backup.json", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ format: "retro-library-backup", schemaVersion: 1, records: [],
        preferences: { sort: "year", psxController: "standard" } })) });
    await preferences.getByText("Восстановлено записей: 0.", { exact: true }).waitFor();
    assert.equal(await preferences.getByRole("combobox", { name: "Порядок игр" }).inputValue(), "year");
    assert.equal(await page.evaluate(async () => Object.hasOwn(await Retro.SaveStore.getSetting("catalog"), "psxController")), false);
    await preferences.getByRole("button", { name: "Закрыть" }).click();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(pathToFileURL(path.join(fixture, "index.html")).href);
    await page.getByRole("button", { name: "Не на связи", exact: true }).waitFor();
    assert.equal(await page.locator(".game-card").count(), 8);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await checkFooter(page, "#gamepad-hints");
    await page.evaluate(() => { appTestPadConnected = false; });
    await checkFooter(page, "#keyboard-hints");
    await page.getByRole("link", { name: /Jade Ruins/ }).click();
    await page.getByRole("heading", { name: "Jade Ruins" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Играть", exact: true }).count(), 0);
    await page.locator("#catalog-status").click();
    const filePanel = page.getByRole("dialog", { name: "Статус каталога" });
    await filePanel.getByText("Локальный снимок", { exact: false }).waitFor();
    assert.equal(await filePanel.getByRole("button", { name: "Перечитать каталог" }).count(), 0);
    await filePanel.getByRole("button", { name: "Закрыть" }).click();
    await page.setViewportSize({ width: 844, height: 390 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const plain = await browser.newContext({ serviceWorkers: "block" });
    const fallback = await plain.newPage();
    let status = 404;
    await fallback.route(new URL("library/", base).href, route => route.fulfill({ status }));
    await fallback.goto(base);
    await fallback.getByRole("button", { name: "Не на связи", exact: true }).waitFor();
    assert.equal(await fallback.locator(".game-card").count(), 8);
    await fallback.locator("#catalog-status").click();
    const fallbackPanel = fallback.getByRole("dialog", { name: "Статус каталога" });
    await fallbackPanel.getByText(/Снимок от/).waitFor();
    await fallbackPanel.getByText(/Сервер выдаёт файлы/).waitFor();
    await fallbackPanel.getByRole("button", { name: "Закрыть" }).click();
    status = 403;
    await refresh(fallback);
    await fallback.locator("#result-count").filter({ hasText: "Доступ к каталогу отклонён (HTTP 403)" }).waitFor();
    assert.equal(await fallback.locator(".game-card").count(), 0);
    await plain.close();
    console.log("Chromium: live catalog, file mode, gallery/focus, two gamepads, console preferences, NES save & restore, offline launch and one-click boot, cheats, audio recovery, DOS overlay, SNES, Mega Drive, GB and GBC passed. Private project files return 404.");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

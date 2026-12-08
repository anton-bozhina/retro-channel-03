"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const web = path.resolve(__dirname, "../web");
const script = path.join(web, "locale");

function load(language) {
  const document = { documentElement: {}, querySelectorAll: () => [] };
  const context = vm.createContext({ window: {}, document });
  vm.runInContext(fs.readFileSync(path.join(web, "site-config.js"), "utf8"), context);
  if (language !== undefined) context.window.RETRO_SITE_OVERRIDES = { language, player: { emulatorVersion: "4.2.4" } };
  vm.runInContext(fs.readFileSync(path.join(web, "app/modules/config.js"), "utf8"), context);
  for (const name of ["ru", "en", "i18n"]) {
    vm.runInContext(fs.readFileSync(path.join(script, name + ".js"), "utf8"), context);
  }
  return { document, ...context.window };
}

test("both interface dictionaries cover the same messages and placeholders", () => {
  const { RetroRussian: ru, RetroEnglish: en } = load();
  assert.deepEqual(Object.keys(ru).sort(), Object.keys(en).sort());
  const slots = text => text.match(/\{\d+\}/g)?.sort() ?? [];
  for (const key of Object.keys(ru)) assert.deepEqual(slots(ru[key]), slots(en[key]), key);

  const app = path.join(web, "app");
  const files = [path.resolve(web, "../../index.html"), path.join(web, "player.html"),
    path.join(app, "app.js"), path.join(app, "player.js"), path.join(app, "shell.js"),
    ...fs.readdirSync(path.join(app, "modules")).filter(name => name.endsWith(".js"))
      .map(name => path.join(app, "modules", name))];
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    for (const [, key] of source.matchAll(/(?:RetroLocale\.t\(|data-i18n(?:-[\w-]+)?=)"([A-Za-z0-9]+)"/g)) {
      assert.ok(Object.hasOwn(en, key), `${file}: ${key}`);
    }
  }
});

test("config selects English while the site name stays independent of the interface language", () => {
  const en = load("en");
  assert.equal(en.document.documentElement.lang, "en");
  assert.equal(en.RetroLocale.t("screenshotCount", 2, 3), "Screenshot 2 of 3");
  assert.equal(en.RetroLocale.t("brandHome", "Моя коллекция"), "Моя коллекция home");
  const invalid = load("unknown");
  assert.equal(invalid.document.documentElement.lang, "ru");
  assert.equal(invalid.RetroLocale.t("play"), "Играть");
  assert.equal(invalid.RETRO_SITE_CONFIG.title, en.RETRO_SITE_CONFIG.title);
  assert.equal(en.RETRO_SITE_CONFIG.player.emulatorVersion, "4.2.4");
  assert.equal(en.RETRO_SITE_CONFIG.player.saveIntervalMs, 2000);
  assert.equal(load().RETRO_SITE_CONFIG.player.emulatorVersion, "4.2.3");
});

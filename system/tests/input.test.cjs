"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

test("non-standard gamepad input is passed through as reported by the browser", () => {
  const pad = {
    id: "USB Gamepad", index: 3, mapping: "",
    axes: Array(10).fill(0), buttons: [{ pressed: true, value: 1 }],
  };
  const window = { navigator: { getGamepads: () => [null, pad] } };
  const Retro = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../web/app/modules/input.js"), "utf8"),
    { Retro, window, parent: window });

  for (const value of [9 / 7, -1, -3 / 7, 1 / 7, 5 / 7]) {
    pad.axes[9] = value;
    assert.equal(Retro.gamepads()[0], pad);
  }
});

test("the menu shortcut follows the assigned Select and Start buttons", () => {
  const Retro = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../web/app/modules/input.js"), "utf8"), { Retro });
  const pad = { id: "USB Gamepad", index: 3, mapping: "", axes: [] };
  const buttons = Array.from({ length: 12 }, () => ({ pressed: false }));
  const emulator = {
    gamepadSelection: [pad.id + "_3"],
    controls: [{ 2: { value2: "LEFT_STICK" }, 3: { value2: "RIGHT_STICK" } }],
    gamepad: { getButtonLabel: index => ({ 10: "LEFT_STICK", 11: "RIGHT_STICK" })[index] },
  };
  const rawPad = { ...pad, mapping: "", buttons };
  buttons[8].pressed = buttons[9].pressed = true;
  assert.equal(Retro.menuShortcutPressed(emulator, [rawPad], [8, 9]), false);
  buttons[10].pressed = buttons[11].pressed = true;
  assert.equal(Retro.menuShortcutPressed(emulator, [rawPad], [8, 9]), true);
  assert.equal(Retro.menuShortcutPressed(emulator, [rawPad], [4, 5]), false);
});

test("Switch Pro uses Nintendo face buttons when the browser exposes the standard layout", () => {
  const Retro = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../web/app/modules/input.js"), "utf8"),
    { Retro, RetroLocale: { t: key => key } });
  const pad = { id: "Nintendo Switch Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)", mapping: "standard" };
  assert.deepEqual(Array.from(Retro.gamepadNavigationButtons(pad)), [1, 0]);
  assert.deepEqual(Array.from(Retro.gamepadButtonLabels(pad).slice(0, 10)),
    ["B", "A", "Y", "X", "L", "R", "ZL", "ZR", "−", "+"]);
  assert.deepEqual(Array.from(Retro.gamepadNavigationButtons({ ...pad, mapping: "" })), [0, 1]);
  assert.deepEqual(Array.from(Retro.gamepadNavigationButtons({ id: "DualSense", mapping: "standard" })), [0, 1]);
});

test("new button bindings follow the device on a console and preserve older defaults", async () => {
  let saved = { controls: { "0:0": { value: "x", value2: "BUTTON_2" } } };
  const Retro = {
    emulatorPath: () => "",
    SaveStore: {
      editSetting: async (_, edit) => { saved = edit(saved); },
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../web/app/modules/emulator.js"), "utf8"),
    { Retro, AbortController });
  const adapter = new Retro.EmulatorAdapter({ emu: {}, game: { content: {} } },
    { player: { emulatorVersion: "4.2.3" } });
  adapter.preferences = saved;
  const emulator = {
    controls: [{}, {}, {}, {}], settings: {}, gamepadSelection: ["Switch Pro_3", "", "", ""],
    setupKeys() {}, checkGamepadInputs() {}, setVolume() {},
  };
  adapter.bindPreferences(emulator);
  emulator.controls[0][0].value2 = "GAMEPAD_17";
  emulator.saveSettings();
  await adapter.preferenceWrite;

  emulator.gamepadSelection[0] = "Custom pad_3";
  adapter.refreshGamepadBindings();
  assert.equal(emulator.controls[0][0].value2, "BUTTON_2");
  emulator.controls[0][0].value2 = "GAMEPAD_20";
  emulator.saveSettings();
  await adapter.preferenceWrite;

  emulator.gamepadSelection[0] = "Switch Pro_7";
  adapter.refreshGamepadBindings();
  assert.equal(emulator.controls[0][0].value2, "GAMEPAD_17");
  assert.equal(saved.gamepadControls['[0,"Custom pad"]'][0], "GAMEPAD_20");
  assert.equal(saved.controls["0:0"].value, "x");
  assert.equal(saved.controls["0:0"].value2, "BUTTON_2");
});

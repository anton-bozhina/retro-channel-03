"use strict";

const stickAxes = ["LEFT_STICK_X", "LEFT_STICK_Y", "RIGHT_STICK_X", "RIGHT_STICK_Y"];

Retro.gamepads = function () {
  const read = target => {
    try { return Array.from(target.navigator.getGamepads?.() ?? []).filter(pad => pad && pad.connected !== false); }
    catch { return []; }
  };
  const local = read(window);
  return parent === window ? local :
    [...local, ...read(parent).filter(pad => !local.some(item => item.index === pad.index))];
};

Retro.isPlayStationGamepad = pad => /dualsense|dualshock|playstation|054c/i.test(pad.id);
const isSwitchPro = pad => pad.mapping === "standard" &&
  /\bswitch(?:\s+2)?\s+pro\b|\bnintendo\b.*\bpro controller\b|^pro controller(?:\s*\(|$)|\b057e\b.*\b2009\b/i.test(pad.id);

Retro.gamepadNavigationButtons = pad => isSwitchPro(pad) ? [1, 0] : [0, 1];

Retro.gamepadButtonLabels = function (pad) {
  if (pad.mapping !== "standard") return [];
  const face = isSwitchPro(pad) ? ["B", "A", "Y", "X", "L", "R", "ZL", "ZR", "−", "+"]
    : Retro.isPlayStationGamepad(pad) ? ["Cross", "Circle", "Square", "Triangle", "L1", "R1", "L2", "R2", "Select", "Start"]
      : ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "Select", "Start"];
  const t = RetroLocale.t;
  return [...face, "L3", "R3", t("up"), t("down"), t("left"), t("right")];
};

Retro.gamepadCheck = function ({ players, mode, pausesNavigation = false } = {}) {
  const el = Retro.el;
  const summary = el("summary", {}, RetroLocale.t("testGamepad"));
  const readings = el("div", { class: "gamepad-readings" });
  const check = el("details", { class: "gamepad-check" },
    summary,
    pausesNavigation ? el("p", {}, RetroLocale.t("gamepadTestMode")) : null,
    mode ? el("p", {}, RetroLocale.t("ps1GamepadMode", mode)) : null,
    el("p", {}, RetroLocale.t("gamepadTestInstructions")),
    readings);
  const peaks = new Map();
  let frame;
  let timer;

  function update() {
    if (!check.open || !check.isConnected) return;
    if (document.hidden || check.closest("dialog:not([open])") || !check.getClientRects().length) {
      timer = setTimeout(update, 120);
      return;
    }
    const selection = players?.();
    const text = Retro.gamepads().flatMap(pad => {
      const key = `${pad.id}_${pad.index}`;
      const player = selection?.indexOf(key);
      if (player === -1) return [];
      const values = peaks.get(key) ?? [];
      const labels = pad.mapping === "standard" ? [RetroLocale.t("leftAxisX"), RetroLocale.t("leftAxisY"), RetroLocale.t("rightAxisX"), RetroLocale.t("rightAxisY")] : [];
      const axes = Array.from(pad.axes, (axis, index) => {
        values[index] = Math.max(values[index] ?? 0, Math.abs(axis));
        return `${labels[index] ?? RetroLocale.t("axisNumber", index)} ${axis.toFixed(2)} / ${values[index].toFixed(2)}`;
      });
      peaks.set(key, values);
      const buttons = Retro.gamepadButtonLabels(pad);
      const pressed = pad.buttons.flatMap((button, index) =>
        button.pressed ? [buttons[index] ?? `№${index + 1}`] : []);
      const device = `${selection ? RetroLocale.t("gamepadPlayer", player + 1) : ""}${pad.id} · ${pad.mapping === "standard" ? RetroLocale.t("standardMapping") : RetroLocale.t("nonstandardMapping")}`;
      return [device + "\n" + (axes.join(" · ") || RetroLocale.t("noAxes")) +
        RetroLocale.t("pressedButtons") + (pressed.join(" · ") || "—")];
    }).join("\n\n") || (selection?.some(Boolean) ? RetroLocale.t("selectedGamepadUnavailable")
      : selection ? RetroLocale.t("chooseGamepad")
        : RetroLocale.t("noGamepad"));
    if (readings.textContent !== text) readings.textContent = text;
    frame = requestAnimationFrame(update);
  }

  check.addEventListener("toggle", () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    if (pausesNavigation) summary.textContent = check.open ? RetroLocale.t("finishGamepadTest") : RetroLocale.t("testGamepad");
    peaks.clear();
    update();
  });
  return check;
};

Retro.menuShortcutPressed = function (emulator, pads, buttons) {
  if (!(buttons.includes(8) && buttons.includes(9))) {
    return pads.some(pad => buttons.every(index => pad.buttons[index]?.pressed));
  }
  return pads.some(pad => {
    const player = emulator.gamepadSelection.indexOf(`${pad.id}_${pad.index}`);
    const select = emulator.controls[player]?.[2]?.value2;
    const start = emulator.controls[player]?.[3]?.value2;
    if (select == null || start == null) {
      return pad.mapping === "standard" && buttons.every(index => pad.buttons[index]?.pressed);
    }
    return select !== start && [select, start].every(binding =>
      pad.buttons.some((button, index) => button.pressed &&
        (index === binding || emulator.gamepad.getButtonLabel(index) === binding)) ||
      pad.axes.some((value, index) => Math.abs(value) > 0.5 &&
        binding === `${stickAxes[index] ?? `EXTRA_STICK_${index}`}:${value > 0 ? "+1" : "-1"}`));
  });
};

Retro.configureEmulatorGamepads = function (emulator, { playStation, controller, onAssignment }) {
  const handler = emulator.gamepad;
  if (!handler?.listeners) return;

  handler.getGamepads = () => {
    const pads = Retro.gamepads();
    // A replacement can take the same browser slot between two polls.
    for (const pad of pads) {
      const old = handler.gamepads.findIndex(item => item?.index === pad.index && item.id !== pad.id);
      if (old < 0) continue;
      handler.dispatchEvent("disconnected", { gamepadIndex: pad.index });
      handler.gamepads.splice(old, 1);
    }
    onAssignment?.();
    return pads;
  };
  handler.on("connected", ({ gamepadIndex }) => {
    const pad = handler.gamepads.find(pad => pad?.index === gamepadIndex);
    if (!pad) return;
    const key = `${pad.id}_${pad.index}`;
    const player = emulator.gamepadSelection.indexOf("");
    if (player >= 0 && !emulator.gamepadSelection.includes(key)) emulator.gamepadSelection[player] = key;
    onAssignment?.();
    emulator.updateGamepadLabels();
  });
  // EmulatorJS 4.2.3 receives browser indices but reads a compact array.
  for (const type of ["buttondown", "buttonup", "axischanged"]) {
    const listener = handler.listeners[type];
    if (typeof listener !== "function") continue;
    handler.on(type, event => {
      const position = handler.gamepads.findIndex(pad => pad?.index === event.gamepadIndex);
      if (position < 0) return;
      const input = { ...event, gamepadIndex: position };
      if (type === "axischanged") {
        const axisIndex = event.axis.startsWith("EXTRA_STICK_") ? Number(event.axis.slice(12)) : stickAxes.indexOf(event.axis);
        const axis = handler.gamepads[position].axes[axisIndex];
        const outsideDeadZone = Math.abs(axis) > 0.5 && Math.abs(event.value) > 0.5;
        const capturing = emulator.controlPopup?.closest(".ejs_popup_container")?.hidden === false;
        if (capturing && outsideDeadZone && axis * event.value > 0) return;
        // A direct jump between digital directions also needs to release the old button.
        if (outsideDeadZone && axis * event.value < 0) {
          listener({ ...input, value: 0 });
        }
      }
      listener(input);
    });
  }

  const bindings = emulator.defaultControllers[0];
  if (playStation) {
    const faceButtons = { 0: "BUTTON_1", 8: "BUTTON_2", 1: "BUTTON_3", 9: "BUTTON_4" };
    for (const [control, button] of Object.entries(faceButtons)) {
      bindings[control].value2 = button;
      emulator.controls[0][control].value2 = button;
    }
    const labels = { 0: "Cross", 8: "Circle", 1: "Square", 9: "Triangle", 10: "L1", 11: "R1" };
    for (const row of emulator.controlMenu.querySelectorAll(".ejs_control_bar[data-id]")) {
      const label = labels[row.dataset.id];
      if (!label) continue;
      row.dataset.label = label;
      row.querySelector("label").textContent = label + ":";
    }
  }
  // Share gamepad defaults across players without duplicating the keyboard.
  for (const player of [1, 2, 3]) {
    for (const [control, { value2 }] of Object.entries(bindings)) {
      if (value2 === undefined || Object.hasOwn(emulator.defaultControllers[player], control)) continue;
      emulator.defaultControllers[player][control] = { value2 };
      emulator.controls[player][control] ??= { value2 };
    }
  }
  emulator.checkGamepadInputs();

  // The handler polls once before the game's connection listener is installed.
  for (const pad of handler.gamepads) {
    if (pad) handler.dispatchEvent("connected", { gamepadIndex: pad.index });
  }
  const mode = playStation ? (controller === "dualshock" ? "DualShock" : "Standard") : null;
  emulator.controlMenu.querySelector(".ejs_control_body")?.prepend(
    Retro.gamepadCheck({ players: () => emulator.gamepadSelection, mode }));
};

Retro.installNavigation = function ({ back, changePlatform, enabled, initialFocus, onGamepadChange, onDirection,
  gamepadTesting, activate = item => item.click(), root = () => document }) {
  let previous = [];
  let direction = "";
  let nextMove = 0;
  let activeIndex = null;
  let reportedPad = "";
  let waitForNeutral = false;
  const focusable = "button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), summary, [tabindex='0']";

  function elements() {
    return [...root().querySelectorAll(focusable)].filter(item => item.getClientRects().length &&
      !item.closest("[hidden], [inert], [data-spatial-ignore], dialog:not([open])"));
  }

  function move(key) {
    if (onDirection?.(key)) return;
    const targets = elements();
    const active = document.activeElement;
    if (!targets.includes(active)) {
      (document.documentElement.classList.contains("gamepad-active") ? initialFocus?.() ?? targets[0] : targets[0])?.focus();
      return;
    }
    const horizontal = key === "left" || key === "right";
    const sign = key === "left" || key === "up" ? -1 : 1;
    const origin = active.getBoundingClientRect();
    const ox = origin.left + origin.width / 2;
    const oy = origin.top + origin.height / 2;
    let nearest;
    let score = Infinity;
    for (const item of targets) {
      if (item === active) continue;
      const rect = item.getBoundingClientRect();
      const x = rect.left + rect.width / 2 - ox;
      const y = rect.top + rect.height / 2 - oy;
      const forward = sign * (horizontal ? x : y);
      const cross = Math.abs(horizontal ? y : x);
      if (forward <= 3) continue;
      const distance = forward + cross * 3;
      if (distance < score) [nearest, score] = [item, distance];
    }
    nearest?.focus();
  }

  document.addEventListener("pointerdown", () => document.documentElement.classList.remove("gamepad-active"));
  document.addEventListener("keydown", event => {
    if (!enabled() || event.altKey || event.metaKey || event.ctrlKey) return;
    if (event.key === "Escape" && !event.repeat) {
      event.preventDefault();
      back();
    } else if (event.key.startsWith("Arrow") && !["INPUT", "SELECT", "TEXTAREA"].includes(event.target.tagName)) {
      event.preventDefault();
      move(event.key.slice(5).toLowerCase());
    }
  });

  function frame(time) {
    requestAnimationFrame(frame);
    if (!enabled() || document.hidden) {
      activeIndex = null;
      direction = "";
      return;
    }
    const pads = Retro.gamepads();
    const inUse = pad => pad?.buttons.some(button => button.pressed) || pad?.axes.slice(0, 2).some(value => Math.abs(value) > 0.6);
    const usedPad = pads.find(inUse);
    if (usedPad) document.documentElement.classList.add("gamepad-active");
    const pad = usedPad ?? pads.find(item => item.index === activeIndex) ?? pads[0];
    const key = pad ? `${pad.index}:${pad.id}:${pad.mapping}` : "";
    if (key !== reportedPad) {
      reportedPad = key;
      activeIndex = null;
      onGamepadChange?.(pad ?? null);
    }
    if (!pad) {
      activeIndex = null;
      document.documentElement.classList.remove("gamepad-active");
      return;
    }
    const buttons = pad.buttons.map(button => button.pressed);
    const testing = gamepadTesting?.();
    if (testing || waitForNeutral) {
      waitForNeutral = testing || pads.some(inUse);
      activeIndex = pad.index;
      previous = buttons;
      direction = "";
      return;
    }
    const down = index => buttons[index] && !previous[index];
    if (pad.index !== activeIndex) {
      activeIndex = pad.index;
      previous = buttons;
      direction = "";
      return;
    }
    const [confirm, cancel] = Retro.gamepadNavigationButtons(pad);
    if (down(confirm)) {
      const targets = elements();
      if (targets.includes(document.activeElement)) activate(document.activeElement);
      else (initialFocus?.() ?? targets[0])?.focus();
      if (gamepadTesting?.()) {
        waitForNeutral = true;
        return;
      }
    }
    if (down(cancel)) back();
    if (down(4)) changePlatform?.(-1);
    if (down(5)) changePlatform?.(1);
    const [x, y] = pad.axes;
    let next = "";
    if (buttons[12] || y < -0.6) next = "up";
    else if (buttons[13] || y > 0.6) next = "down";
    else if (buttons[14] || x < -0.6) next = "left";
    else if (buttons[15] || x > 0.6) next = "right";
    if (next && (next !== direction || time >= nextMove)) {
      move(next);
      nextMove = time + (next !== direction ? 320 : 130);
    }
    direction = next;
    previous = buttons;
  }
  requestAnimationFrame(frame);
};

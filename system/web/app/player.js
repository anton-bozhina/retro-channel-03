"use strict";

(() => {
  const $ = id => document.getElementById(id);
  const store = Retro.SaveStore;
  const el = Retro.el;
  const dialog = $("player-menu");
  const startPrompt = $("start-prompt");
  const playButton = $("enable-audio");
  const session = location.hash.slice(1);
  const origin = location.origin;
  let adapter;
  let entry;
  let config;
  let current;
  let stateRecord;
  let lastCapture;
  let latestFiles;
  let interval;
  let bootTimer;
  let busy = false;
  let ready = false;
  let closing = false;
  let storageReadable = true;
  let saveError;
  let task = Promise.resolve();
  let toolbar = null;
  let resumeAfterDialog = false;
  let noticeTimer;

  function send(type) {
    parent.postMessage({ type, session }, origin);
  }

  function playerStatus(text, error = false) {
    const status = $("player-status");
    status.textContent = text;
    status.classList.toggle("error", error);
    status.hidden = !text;
  }

  function saveStatus(text) {
    if (dialog.open) {
      $("save-status").textContent = text;
      return;
    }
    clearTimeout(noticeTimer);
    playerStatus(text);
    noticeTimer = setTimeout(() => playerStatus(""), 3000);
  }

  function queue(run) {
    const result = task.then(run);
    task = result.catch(() => {});
    return result;
  }

  function equalFiles(first, second) {
    return first?.length === second?.length && first.every((a, i) =>
      a.path === second[i].path && a.data.length === second[i].data.length && a.data.every((byte, j) => byte === second[i].data[j]));
  }

  async function flush(force = false) {
    if (!ready) return;
    const files = adapter.capture();
    if (!files.length) return;
    latestFiles = files;
    if (!lastCapture) {
      lastCapture = files;
      return;
    }
    if (equalFiles(files, current?.files) || (!current && equalFiles(files, lastCapture))) return;
    if (!storageReadable) throw new Error(RetroLocale.t("exportSaveWithoutStorage"));
    if (!force && busy) return;
    current = await store.put({ profile: adapter.saveProfile, kind: "save", files }, current?.revision ?? null);
    saveError = null;
    saveStatus(RetroLocale.t("savedOnDevice"));
  }

  function updateAudioButton() {
    const state = adapter?.audioContext()?.state;
    const needsInteraction = state === "suspended" || state === "interrupted";
    if (startPrompt.hidden === !needsInteraction) return;
    const buttonFocused = document.activeElement === playButton;
    startPrompt.hidden = !needsInteraction;
    if (dialog.open) return;
    if (needsInteraction) playButton.focus({ preventScroll: true });
    else if (buttonFocused) adapter?.resumeFocus();
  }

  async function enableAudio(manual = false) {
    const audio = adapter?.audioContext();
    if (audio?.state !== "suspended" && audio?.state !== "interrupted") return;
    try { await audio.resume(); }
    catch { if (manual) playerStatus(RetroLocale.t("audioDenied"), true); }
    updateAudioButton();
  }

  function reportSave(error) {
    saveError = error;
    saveStatus(error.message);
    clearTimeout(noticeTimer);
    playerStatus(RetroLocale.t("downloadSaveOnError", error.message), true);
  }

  function onStart() {
    clearTimeout(bootTimer);
    ready = true;
    playerStatus("");
    $("exit").hidden = true;
    adapter.bindToolbar({
      saveState: [RetroLocale.t("saveCheckpoint"), () => { void saveCheckpoint(); }],
      loadState: [RetroLocale.t("loadCheckpoint"), confirmCheckpoint],
      saveSavFiles: [RetroLocale.t("saveFiles"), openFiles],
      exit: [RetroLocale.t("exitGame"), () => { void exit(); }],
      saveAndExit: [RetroLocale.t("checkpointAndExit"), () => { void exit({ checkpoint: true }); }],
      ...(Retro.Offline.available(config) ? {
        cacheManager: [RetroLocale.t("offlineCache"), () => showDialog(
          RetroLocale.t("offlineCache"), Retro.Offline.manager(() => send("offlineChanged")))],
      } : {}),
    });
    adapter.resumeFocus();
    const audio = adapter.audioContext();
    audio?.addEventListener("statechange", updateAudioButton, { signal: adapter.abort.signal });
    updateAudioButton();
    try { lastCapture = adapter.capture(); latestFiles = lastCapture; }
    catch (error) { reportSave(error); }
    if (!storageReadable) reportSave(new Error(RetroLocale.t("indexedDbUnavailable")));
    interval = setInterval(() => {
      if (!closing && !busy) queue(() => flush()).catch(reportSave);
    }, adapter.dos ? Math.max(4000, config.player?.saveIntervalMs ?? 2000) : config.player?.saveIntervalMs ?? 2000);
    send("started");
  }

  function action(text, run, labels = {}) {
    const button = el("button", { type: "button", ...labels }, text);
    button.addEventListener("click", async () => {
      if (busy || closing) return;
      busy = true;
      button.disabled = true;
      try { await queue(run); }
      catch (error) { saveStatus(error.message); }
      finally { button.disabled = false; busy = false; }
    });
    return button;
  }

  function exportRecord(record) {
    if (!record?.files.length) throw new Error(RetroLocale.t("noExportData"));
    const suffix = record.kind === "state" ? "state" : "save";
    Retro.download(`${entry.game.id}.${suffix}.json`,
      JSON.stringify({ format: "retro-library-progress", schemaVersion: 1, record: store.serialize(record) }), "application/json");
    saveStatus(RetroLocale.t("progressFileReady"));
  }

  function checkCompatibility(record) {
    const state = record.kind === "state";
    const target = state ? adapter.stateProfile : adapter.saveProfile;
    const sameFormat = record.profile.runtime === target.runtime && record.profile.content === target.content;
    const compatible = state ? adapter.manager.supportsStates() && record.profile.runtime === target.runtime &&
      (sameFormat || store.isLegacyState(record)) : sameFormat || store.isLegacySave(record);
    if (["gameId", "core"].some(key => record.profile[key] !== target[key]) || !compatible) {
      throw new Error(RetroLocale.t("incompatibleProgress"));
    }
    if (record.kind === "save") record.files.forEach(file => adapter.runtimePath(file.path));
  }

  async function applyRecord(record) {
    checkCompatibility(record);
    if (record.kind === "state") {
      stateRecord = await store.put({ ...record, profile: adapter.stateProfile }, stateRecord?.revision ?? null);
      saveStatus(RetroLocale.t("stateImported"));
    } else {
      await flush(true);
      current = await store.put({ ...record, profile: adapter.saveProfile }, current?.revision ?? null);
      await restart();
    }
  }

  async function restart() {
    closing = true;
    clearInterval(interval);
    await adapter.preferenceWrite;
    adapter.dispose();
    send("reopen");
  }

  function showDialog(title, ...content) {
    if (!dialog.open) {
      resumeAfterDialog = !adapter.isPaused();
      adapter.pause();
    }
    $("player-menu-title").textContent = title;
    $("save-status").textContent = "";
    $("save-actions").replaceChildren(...content);
    if (!dialog.open) dialog.showModal();
    $("continue").focus();
  }

  async function writeCheckpoint() {
    const record = { profile: adapter.stateProfile, kind: "state",
      files: [{ path: "state.bin", data: adapter.manager.getState() }] };
    try { stateRecord = await store.put(record, stateRecord?.revision ?? null); }
    catch (error) { exportRecord(record); throw error; }
  }

  async function saveCheckpoint() {
    if (busy || closing || !adapter.manager.supportsStates()) return;
    try {
      await queue(writeCheckpoint);
      saveStatus(RetroLocale.t("stateSaved"));
    } catch (error) { saveStatus(error.message); }
  }

  function confirmCheckpoint() {
    if (closing || !adapter.manager.supportsStates()) return;
    if (!stateRecord) {
      saveStatus(RetroLocale.t("saveStateFirst"));
      return;
    }
    showDialog(RetroLocale.t("loadCheckpoint"),
      el("p", {}, RetroLocale.t("loadStateWarning")),
      action(RetroLocale.t("returnToState"), async () => {
        checkCompatibility(stateRecord);
        await flush(true);
        adapter.manager.loadState(stateRecord.files[0].data);
        dialog.close();
        playerStatus("");
      }, { class: "primary" }));
  }

  function openFiles() {
    if (!ready || dialog.open || closing) return;
    const file = el("input", { type: "file", accept: ".json,.srm,application/json", hidden: "" });
    file.addEventListener("change", async () => {
      const selected = file.files[0];
      if (!selected || busy || closing) return;
      busy = true;
      try {
        if (selected.size > 128 * 1024 * 1024) throw new Error(RetroLocale.t("fileLimit128"));
        if (/\.srm$/i.test(selected.name)) {
          const path = adapter.nativePath();
          if (!path || !latestFiles?.some(item => item.path === path) || latestFiles.length > 1) {
            throw new Error(RetroLocale.t("singleSaveNotConfirmed"));
          }
          if (selected.size !== latestFiles[0].data.byteLength) throw new Error(RetroLocale.t("srmSizeMismatch"));
          const raw = await selected.arrayBuffer();
          await queue(() => applyRecord({ profile: adapter.saveProfile, kind: "save",
            files: [{ path, data: new Uint8Array(raw) }] }));
        } else {
          const data = JSON.parse(await selected.text());
          if (data?.format !== "retro-library-progress" || data.schemaVersion !== 1) throw new Error(RetroLocale.t("unknownProgressFormat"));
          await queue(() => applyRecord(store.deserialize(data.record)));
        }
      } catch (error) { saveStatus(error.message); }
      finally { busy = false; file.value = ""; }
    });

    const files = [
      el("p", {}, RetroLocale.t("saveFilesHelp")),
      el("div", { class: "actions" }, action(RetroLocale.t("downloadGameSave"), async () => {
        try { await flush(true); } catch (error) { reportSave(error); }
        exportRecord(latestFiles?.length ? { profile: adapter.saveProfile, kind: "save", files: latestFiles } : current);
      }), action(RetroLocale.t("openSaveFile"), () => file.click()), file),
    ];
    const extras = el("details", { class: "dialog-section" }, el("summary", {}, RetroLocale.t("advanced")));
    const extraActions = el("div", { class: "actions" });
    if (adapter.manager.supportsStates()) {
      extras.append(el("p", {}, RetroLocale.t("stateExportHelp")));
      extraActions.append(action(RetroLocale.t("downloadSavedState"), () => exportRecord(stateRecord), { disabled: stateRecord ? null : "" }));
    }
    if (current?.previous) extraActions.append(action(RetroLocale.t("restorePreviousSave"), () =>
      applyRecord({ ...current, files: current.previous.files })));
    if (extraActions.childElementCount) {
      extras.append(extraActions);
      files.push(extras);
    }
    showDialog(RetroLocale.t("saveFiles"), ...files);
    queue(() => flush(true)).catch(reportSave);
  }

  async function exit({ checkpoint = false } = {}) {
    if (closing || (checkpoint && (busy || !adapter.manager.supportsStates()))) return;
    closing = true;
    try {
      await adapter?.preferenceWrite;
      await queue(() => flush(true));
      if (saveError) throw saveError;
      if (checkpoint) {
        const wasPlaying = !adapter.isPaused();
        adapter.pause();
        try { await queue(writeCheckpoint); }
        catch (error) {
          closing = false;
          if (wasPlaying) adapter.resume();
          playerStatus(RetroLocale.t("checkpointExitFailed", error.message), true);
          return;
        }
      }
    } catch (error) {
      closing = false;
      openFiles();
      reportSave(error);
      if (!$("discard-exit")) $("save-actions").append(action(RetroLocale.t("exitWithoutSave"), finish, { id: "discard-exit" }));
      return;
    }
    finish();
  }

  function finish() {
    clearInterval(interval);
    clearTimeout(bootTimer);
    adapter?.dispose();
    send("closed");
  }

  async function init(message) {
    entry = message.entry;
    config = Retro.validate(message.config, RetroSchemas.config);
    Retro.validate(entry.game, RetroSchemas.game);
    Retro.validate(entry.platform, RetroSchemas.platform);
    entry = Retro.makeEntry(entry.game, entry.platform, entry.folder, entry.available, entry.images);
    document.title = entry.game.title;
    adapter = new Retro.EmulatorAdapter(entry, config, text => playerStatus(text, true), onStart);
    await Promise.all([adapter.prepare(), adapter.readPreferences()]);
    try {
      current = await store.getSave(adapter.saveProfile);
      current?.files.forEach(file => adapter.runtimePath(file.path));
      stateRecord = await store.getState(adapter.stateProfile);
    } catch (error) {
      storageReadable = false;
      playerStatus(error.message, true);
      saveStatus(error.message);
    }
    if (closing) return;
    if (storageReadable) playerStatus("");
    bootTimer = setTimeout(() => {
      if (!ready) playerStatus(RetroLocale.t("coreBootTimeout"), true);
    }, 120000);
    adapter.load(current);
  }

  $("exit").addEventListener("click", exit);
  $("continue").addEventListener("click", () => dialog.close());
  playButton.addEventListener("click", async () => {
    await enableAudio(true);
    if (startPrompt.hidden) adapter?.resumeFocus();
  });
  for (const type of ["keydown", "pointerup"]) {
    $("emulator").addEventListener(type, event => {
      if (event.isTrusted && !event.repeat && !startPrompt.contains(event.target)) void enableAudio();
    }, true);
  }
  dialog.addEventListener("close", () => {
    if (closing) return;
    if (resumeAfterDialog) adapter?.resume();
    else adapter?.resumeFocus();
  });

  function toggleToolbar() {
    toolbar = adapter.toggleToolbar();
    toolbar?.querySelector("button:not([hidden])")?.focus();
  }

  function backFromMenu() {
    if (dialog.open) dialog.close();
    else if (!ready) exit();
    else {
      const native = adapter.nativeMenu();
      if (native) adapter.closeNativeMenu(native);
      else toggleToolbar();
    }
  }

  document.addEventListener("fullscreenchange", () => {
    (document.fullscreenElement ?? document.body).append(dialog, startPrompt);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && ready && !closing) queue(() => flush(true)).catch(reportSave);
  });
  window.addEventListener("pagehide", () => {
    if (ready && !closing) queue(() => flush(true)).catch(() => {});
  });
  for (const event of ["dragover", "drop"]) {
    window.addEventListener(event, input => { input.preventDefault(); input.stopImmediatePropagation(); }, true);
  }
  window.addEventListener("keydown", event => {
    const menuKey = event.key === "Escape" && (!adapter?.dos || event.shiftKey);
    if (menuKey && ready && !dialog.open && !adapter.controlCaptureOpen() && !event.repeat) {
      event.preventDefault();
      event.stopImmediatePropagation();
      backFromMenu();
    }
  }, true);

  let menuHeld = false;
  function poll() {
    const buttons = config?.player?.menuButtons ?? [8, 9];
    const held = ready && adapter.menuShortcutPressed(buttons);
    if (held && !menuHeld && !document.hidden && !adapter.controlCaptureOpen()) backFromMenu();
    menuHeld = held;
    requestAnimationFrame(poll);
  }
  requestAnimationFrame(poll);

  function navigationMenu() {
    if (dialog.open) return dialog;
    if (!ready) return document;
    if (adapter.controlCaptureOpen()) return null;
    const native = adapter.nativeMenu();
    if (native) return native;
    return toolbar && !toolbar.classList.contains("ejs_menu_bar_hidden") ? toolbar : null;
  }

  Retro.installNavigation({
    back: backFromMenu,
    enabled: () => Boolean(navigationMenu()),
    root: () => {
      const menu = navigationMenu();
      return menu && menu !== dialog && menu !== document ? adapter.focusableMenu(menu) : menu ?? document;
    },
    activate: item => {
      if (item.matches(".ejs_control_bar .ejs_control_set_button")) {
        item.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      } else item.click();
    },
  });

  if (parent === window || !/^[a-f0-9]{32}$/.test(session)) {
    playerStatus(RetroLocale.t("openFromLibrary"));
    $("exit").addEventListener("click", () => { location.href = Retro.site.href; });
  } else {
    let initialized = false;
    window.addEventListener("message", event => {
      if (event.source !== parent || event.origin !== origin || event.data?.session !== session) return;
      if (event.data.type === "init" && !initialized) {
        initialized = true;
        init(event.data).catch(error => playerStatus(error.message, true));
      } else if (event.data.type === "close") exit();
    });
    send("ready");
  }
})();

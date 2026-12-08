"use strict";

Retro.EmulatorAdapter = class {
  static savedRoot = "/data/saves/";
  static romRoot = "/retro-roms/";

  constructor(entry, config, status, started) {
    this.entry = entry;
    this.runtime = Retro.emulatorPath(config);
    this.version = `emulatorjs-${config.player.emulatorVersion}-legacy`;
    this.status = status;
    this.started = started;
    this.threaded = entry.emu.core === "dosbox_pure";
    this.dos = entry.game.content.kind === "dos";
    this.core = entry.emu.core;
    this.abort = new AbortController();
    this.urls = new Map();
    this.prepared = false;
    this.manager = null;
  }

  get stateProfile() {
    return { gameId: this.entry.game.id, core: this.core,
      runtime: this.version + (this.threaded ? "-thread" : ""),
      content: "game-id" };
  }

  get saveProfile() {
    return Retro.SaveStore.saveProfile(this.stateProfile);
  }

  async readPreferences() {
    this.preferenceKey = `emulator:v1:${this.entry.platform.id}:${this.core}`;
    try {
      this.preferences = await Retro.SaveStore.getSetting(this.preferenceKey);
    } catch (error) {
      console.warn(RetroLocale.t("emulatorSettingsReadError"), error);
    }
  }

  bindPreferences(ejs) {
    for (const [key, binding] of Object.entries(this.preferences?.controls ?? {})) {
      const match = /^([0-3]):([0-9]|[12][0-9])$/.exec(key);
      if (!match) continue;
      const [, player, control] = match;
      if (binding === null) delete ejs.controls[player][control];
      else if (binding && typeof binding === "object") ejs.controls[player][control] = { ...binding };
    }
    ejs.setupKeys();
    if (this.preferences?.muted === true) ejs.setVolume(0);

    const bindings = () => Object.fromEntries(Object.entries(ejs.controls).flatMap(([player, controls]) =>
      Object.entries(controls).map(([key, binding]) => [`${player}:${key}`, { ...binding }])));
    let previous = bindings();
    const sharedControls = { ...previous };
    const gamepadControls = { ...this.preferences?.gamepadControls };
    const assigned = [];
    const profileKeys = [];
    this.refreshGamepadBindings = () => {
      let changed = false;
      ejs.gamepadSelection.forEach((selection, player) => {
        if (assigned[player] === selection) return;
        assigned[player] = selection;
        const device = selection.slice(0, selection.lastIndexOf("_"));
        const profile = device ? JSON.stringify([player, device]) : null;
        profileKeys[player] = profile;
        const overrides = gamepadControls[profile] ?? {};
        for (let control = 0; control < 30; control++) {
          const binding = ejs.controls[player][control];
          const key = `${player}:${control}`;
          const value = Object.hasOwn(overrides, control) ? overrides[control] : sharedControls[key]?.value2;
          if (value == null) {
            if (binding) delete binding.value2;
          } else {
            (ejs.controls[player][control] ??= {}).value2 = value;
          }
        }
        changed = true;
      });
      if (changed) {
        ejs.checkGamepadInputs();
        previous = bindings();
      }
    };
    this.refreshGamepadBindings();
    const options = { ...ejs.settings };
    const write = change => {
      // Merge only the settings changed in this session, including across open tabs.
      this.preferenceWrite = Retro.SaveStore.editSetting(this.preferenceKey, saved => ({
        ...saved, ...change,
        options: { ...saved?.options, ...change.options },
        controls: { ...saved?.controls, ...change.controls },
        gamepadControls: { ...saved?.gamepadControls,
          ...Object.fromEntries(Object.entries(change.gamepadControls ?? {}).map(([profile, bindings]) =>
            [profile, { ...saved?.gamepadControls?.[profile], ...bindings }])) },
      })).catch(error => this.status(RetroLocale.t("emulatorSettingsWriteError", error.message)));
    };

    ejs.saveSettings = () => {
      if (this.abort.signal.aborted) return;
      const current = bindings();
      const controls = {};
      const deviceChanges = {};
      for (const key of new Set([...Object.keys(previous), ...Object.keys(current)])) {
        const [player, control] = key.split(":");
        const profile = profileKeys[player];
        const keyboardChanged = previous[key]?.value !== current[key]?.value;
        const gamepadChanged = previous[key]?.value2 !== current[key]?.value2;
        if (profile && gamepadChanged) (deviceChanges[profile] ??= {})[control] = current[key]?.value2 ?? null;
        if (keyboardChanged || (!profile && gamepadChanged)) {
          const value = current[key]?.value;
          const value2 = profile ? sharedControls[key]?.value2 : current[key]?.value2;
          controls[key] = sharedControls[key] = value == null && value2 == null ? null : { value, value2 };
        }
      }
      for (const [profile, changes] of Object.entries(deviceChanges)) {
        gamepadControls[profile] = { ...gamepadControls[profile], ...changes };
      }
      const changed = Object.fromEntries(Object.entries(ejs.settings)
        .filter(([key, value]) => options[key] !== value && Retro.EmulatorAdapter.persistOption(key, value)));
      if (!Object.keys(controls).length && !Object.keys(deviceChanges).length && !Object.keys(changed).length) return;
      previous = current;
      Object.assign(options, changed);
      write({ controls, gamepadControls: deviceChanges, options: changed });
    };

    let { volume, muted } = ejs;
    const setVolume = ejs.setVolume.bind(ejs);
    ejs.setVolume = value => {
      setVolume(value);
      if (this.abort.signal.aborted || (volume === ejs.volume && muted === ejs.muted)) return;
      ({ volume, muted } = ejs);
      write({ volume, muted });
    };
  }

  static persistOption(key, value) {
    // Content and runtime choices belong to the game or adapter, not a console profile.
    return /^[a-z][\w-]*$/i.test(key) &&
      !["retroarch_core", "ejs_threads", "disk", "fastForward", "slowMotion", "pcsx_rearmed_multitap"].includes(key) &&
      !key.startsWith("save-") &&
      typeof value === "string" && !/["\u0000-\u001f\u007f]/.test(value);
  }

  async request(url, init = {}) {
    const local = new AbortController();
    const stop = () => local.abort();
    this.abort.signal.addEventListener("abort", stop, { once: true });
    if (this.abort.signal.aborted) stop();
    const timer = setTimeout(stop, 15000);
    try {
      const response = await fetch(url, { cache: "no-cache", ...init, signal: local.signal, redirect: "error" });
      if (!response.ok || /^text\/html/i.test(response.headers.get("content-type") ?? "")) {
        throw new Error(`HTTP ${response.status}: ${decodeURIComponent(new URL(url).pathname)}`);
      }
      return init.method === "HEAD" ? response.headers : await response.text();
    } catch (error) {
      if (error.name === "AbortError") throw new Error(RetroLocale.t("requestTimeout", decodeURIComponent(new URL(url).pathname)));
      throw error;
    } finally {
      clearTimeout(timer);
      this.abort.signal.removeEventListener("abort", stop);
    }
  }

  async prepare() {
    const { game, emu } = this.entry;
    const content = game.content;
    if (!emu.enabled || !window.WebAssembly) throw new Error(RetroLocale.t("emulationUnavailable"));
    if (this.threaded && (!isSecureContext || !crossOriginIsolated)) {
      throw new Error(RetroLocale.t("dosHttpsRequired"));
    }
    const runtime = this.runtime;
    await this.request(Retro.file(runtime + "loader.js"), { method: "HEAD" });
    const artifact = `${this.core}${this.threaded ? "-thread" : ""}-legacy-wasm.data`;
    await this.request(Retro.file(runtime + "cores/" + artifact), { method: "HEAD" });

    if (this.core === "pcsx_rearmed" && !emu.bios && !emu.hle) throw new Error(RetroLocale.t("ps1BiosRequired"));
    if (emu.bios) {
      this.bios = Retro.file("bios/" + emu.bios);
      try { await this.request(this.bios, { method: "HEAD" }); }
      catch (error) { throw new Error(RetroLocale.t("biosUnavailable", emu.bios, error.message)); }
    }
    this.primary = content.kind === "disc-set" ? content.entry : content.browserBundle ?? content.entry;
    const ext = this.primary.split(".").pop().toLowerCase();
    // EmulatorJS 4.2.3 omits CHD from the core metadata, but its bundled WASM can boot a single CHD.
    if (this.core === "pcsx_rearmed" && ext === "iso") {
      throw new Error(RetroLocale.t("ps1Formats"));
    }
    const files = content.kind === "disc-set" ? Retro.contentFiles(content) : [this.primary];
    if (content.kind !== "disc-set" && ["cue", "m3u", "ccd", "toc"].includes(ext)) throw new Error(RetroLocale.t("discDescriptorRequirements"));
    if (content.kind === "disc-set" && !["cue", "m3u"].includes(ext)) throw new Error(RetroLocale.t("discSetEntryRequired"));
    if (content.kind === "disc-set" && (files.some(path => /\.iso$/i.test(path)) ||
        (ext !== "m3u" && files.some(path => /\.chd$/i.test(path))))) {
      throw new Error(RetroLocale.t("supportedDiscDescriptors"));
    }
    this.chdFiles = new Map();
    if (!/^[a-z0-9]{1,10}$/.test(ext)) throw new Error(RetroLocale.t("unknownRomExtension"));
    const folder = this.primary.includes("/") && content.kind === "disc-set" ? this.primary.slice(0, this.primary.lastIndexOf("/") + 1) : "";
    const base = game.saveKey ?? game.id;
    this.virtualFile = Retro.EmulatorAdapter.romRoot.slice(1) + folder + base + "." + ext;
    for (const path of files) {
      const url = Retro.contentURL(this.entry, path);
      this.urls.set(path, url);
      const headers = await this.request(url, { method: "HEAD" });
      if (content.kind === "disc-set" && /\.chd$/i.test(path)) {
        this.chdFiles.set(path, { url, etag: headers.get("etag"), size: Number(headers.get("content-length")) });
      }
      if (content.kind === "disc-set" && /\.(cue|m3u)$/i.test(path)) {
        const refs = await this.checkDescriptor(path, files, url);
        if (path === this.primary && ext === "m3u") this.playlist = refs.join("\n") + "\n";
      }
    }
    this.prepared = true;
  }

  async checkDescriptor(path, files, url) {
    const lines = (await this.request(url)).replace(/^\uFEFF/, "").split(/\r?\n/);
    const cue = /\.cue$/i.test(path);
    const refs = [];
    const directory = path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "";
    for (const line of lines) {
      if (cue) {
        if (!/^\s*FILE\b/i.test(line)) continue;
        const match = /^\s*FILE\s+(?:"([^"]+)"|(\S+))\s+\S+\s*$/i.exec(line);
        if (!match) throw new Error(RetroLocale.t("invalidCueFileLine", path));
        refs.push(match[1] ?? match[2]);
      } else if (line.trim() && !line.trimStart().startsWith("#")) refs.push(line.trim());
    }
    if (!refs.length) throw new Error(RetroLocale.t("emptyDiscDescriptor", path));
    for (const ref of refs) {
      Retro.encoded(ref);
      if (!files.includes(directory + ref) || /\.m3u$/i.test(ref) || directory + ref === path) {
        throw new Error(RetroLocale.t("discDependencyMissing", path, ref));
      }
    }
    return refs;
  }

  async loadChdPlaylist(ejs) {
    const fs = ejs.gameManager.FS;
    let index = 0;
    for (const [path, { url, etag, size }] of this.chdFiles) {
      ejs.textElem.innerText = RetroLocale.t("loadingPs1Discs", ++index, this.chdFiles.size);
      const response = await fetch(url, { cache: "no-cache", signal: this.abort.signal, redirect: "error" });
      if (!response.ok || /^text\/html/i.test(response.headers.get("content-type") ?? "") ||
          (etag && response.headers.get("etag") !== etag)) throw new Error(RetroLocale.t("discDownloadFailed", path));
      const bytes = new Uint8Array(await response.arrayBuffer());
      if ((size > 0 && bytes.length !== size) ||
          new TextDecoder().decode(bytes.subarray(0, 8)) !== "MComprHD") {
        throw new Error(RetroLocale.t("invalidChd", path));
      }
      const target = Retro.EmulatorAdapter.romRoot + path;
      fs.mkdirTree(target.slice(0, target.lastIndexOf("/")));
      // MEMFS can keep the downloaded buffer without making a second copy of the disc.
      fs.writeFile(target, bytes, { canOwn: true });
    }
    ejs.gameManager.writeFile("/" + this.virtualFile, this.playlist);
    ejs.fileName = this.virtualFile;
  }

  load(save) {
    if (!this.prepared) throw new Error(RetroLocale.t("emulatorNotReady"));
    const { game, emu } = this.entry;
    const runtime = this.runtime;
    const externalFiles = Object.fromEntries([...this.urls]
      .filter(([path]) => path !== this.primary && !this.chdFiles.has(path))
      .map(([path, url]) => [Retro.EmulatorAdapter.romRoot + path, url]));
    const buttons = {
      saveState: { displayName: RetroLocale.t("saveCheckpoint") },
      loadState: { displayName: RetroLocale.t("loadCheckpoint") },
      saveSavFiles: { displayName: RetroLocale.t("saveFiles") },
      diskButton: { displayName: RetroLocale.t("discs") },
      exitEmulation: { displayName: RetroLocale.t("exitGame") },
      loadSavFiles: false, quickSave: false, quickLoad: false, netplay: false,
    };
    Object.assign(window, {
      EJS_player: "#emulator", EJS_core: this.core, EJS_gameUrl: this.urls.get(this.primary),
      EJS_gameName: game.saveKey ?? game.id, EJS_biosUrl: this.bios, EJS_pathtodata: Retro.file(runtime.slice(0, -1)) + "/",
      EJS_threads: this.threaded, EJS_forceLegacyCores: true, EJS_externalFiles: externalFiles,
      EJS_disableDatabases: true, EJS_disableLocalStorage: true, EJS_disableAutoLang: false,
      EJS_language: RetroLocale.language === "ru" ? "ru-RU" : "en-US",
      EJS_volume: this.preferences?.volume ?? emu.options?.volume ?? 0.65, EJS_backgroundColor: "#0b0a0e",
      EJS_color: "#745b40",
      EJS_defaultOptions: Object.fromEntries(Object.entries(this.preferences?.options ?? {})
        .filter(([key, value]) => Retro.EmulatorAdapter.persistOption(key, value))),
      EJS_hideSettings: ["save-state-slot", "save-state-location", "save-save-interval"],
      EJS_Buttons: buttons, EJS_ready: () => this.ready(save),
      EJS_onGameStart: () => {
        const ejs = window.EJS_emulator;
        this.manager = ejs.gameManager;
        this.bindPreferences(ejs);
        this.started();
      },
    });
    // The original loader assigns the instance after the constructor builds its controls.
    Object.defineProperty(window, "EJS_emulator", {
      configurable: true,
      set: emulator => {
        Object.defineProperty(window, "EJS_emulator", { configurable: true, writable: true, value: emulator });
        Retro.configureEmulatorGamepads(emulator, { playStation: this.core === "pcsx_rearmed", controller: emu.controller,
          onAssignment: () => this.refreshGamepadBindings?.() });
      },
    });
    const script = document.createElement("script");
    script.src = Retro.file(runtime + "loader.js");
    script.onerror = () => this.status(RetroLocale.t("emulatorLoadFailed"));
    document.head.append(script);
  }

  ready(save) {
    const ejs = window.EJS_emulator;
    const changeOption = ejs.menuOptionChanged.bind(ejs);
    ejs.menuOptionChanged = (option, value) => {
      if (option !== "disk") return changeOption(option, value);
      // EmulatorJS builds the disk menu before initialising its general settings.
      const index = Number(value);
      if (index !== ejs.gameManager.getCurrentDisk()) ejs.gameManager.setCurrentDisk(index);
    };
    if (this.chdFiles.size) {
      ejs.downloadRom = () => this.loadChdPlaylist(ejs).catch(error => {
        if (!this.abort.signal.aborted) ejs.startGameError(error.message);
        return new Promise(() => {});
      });
    }
    const mount = window.EJS_GameManager.prototype;
    mount.mountFileSystems = function () {
      this.mkdir("/data");
      this.mkdir("/data/saves");
      this.FS.mount(this.FS.filesystems.MEMFS, {}, "/data/saves");
      return Promise.resolve();
    };
    const originalName = ejs.getBaseFileName.bind(ejs);
    ejs.getBaseFileName = force => force ? this.virtualFile : originalName(force);
    const originalDownload = ejs.downloadFile.bind(ejs);
    ejs.downloadFile = (path, progress, absolute, opts) => {
      const target = new URL((absolute ? "" : ejs.config.dataPath) + path, location.href);
      if (target.origin !== location.origin) return Promise.resolve(-1);
      return originalDownload(path, progress, absolute, opts).then(result => {
        if (result === -1) {
          this.status(RetroLocale.t("fileLoadFailed", decodeURIComponent(target.pathname)));
        }
        return result;
      });
    };
    const check = ejs.checkCompression.bind(ejs);
    ejs.checkCompression = (data, message, callback) => {
      if (!callback) return check(data, message);
      if (this.dos) {
        try {
          Retro.EmulatorAdapter.checkZip(data);
          callback("!!notCompressedData", data);
          return Promise.resolve();
        } catch (error) {
          ejs.startGameError(error.message);
          return new Promise(() => {});
        }
      }
      let invalid = false;
      return check(data, message, (name, bytes) => {
        if (invalid) return;
        if (name === "!!notCompressedData") {
          callback(name, bytes);
          return;
        }
        try {
          Retro.encoded(name.replace(/\/$/, ""));
          // Filenames from archives stay in a dedicated virtual folder.
          if (!name.endsWith("/")) callback("retro-roms/" + name, bytes);
        } catch {
          invalid = true;
          ejs.startGameError(RetroLocale.t("unsafeArchivePath", name));
        }
      }).then(() => invalid ? new Promise(() => {}) : undefined);
    };
    ejs.on("saveDatabaseLoaded", () => {
      const manager = ejs.gameManager;
      if (this.entry.emu.controller === "dualshock") {
        // This RetroArch build applies the device override when passed on the command line.
        const callMain = ejs.Module.callMain.bind(ejs.Module);
        const devices = [1, 2, 3, 4].flatMap(port => ["--device", `${port}:517`]);
        ejs.Module.callMain = args => callMain([...devices, ...args]);
      }
      manager.mkdir(Retro.EmulatorAdapter.romRoot);
      const parent = this.virtualFile.slice(0, this.virtualFile.lastIndexOf("/"));
      let cursor = "";
      for (const part of parent.split("/")) {
        cursor += "/" + part;
        manager.mkdir(cursor);
      }
      for (const file of save?.files ?? []) manager.writeFile(this.runtimePath(file.path), file.data);
    });
    const fail = ejs.startGameError.bind(ejs);
    ejs.startGameError = message => {
      this.status(String(message));
      return fail(message);
    };
    const start = document.querySelector(".ejs_start_button");
    if (!start) return this.status(RetroLocale.t("emulatorStartMissing"));
    // Configure the filesystem and progress before triggering the pinned runtime's start.
    ejs.touch = matchMedia("(pointer: coarse)").matches || (ejs.isMobile && ejs.hasTouchScreen);
    ejs.checkStarted = () => {}; // The player offers audio activation without blocking gameplay.
    start.click();
  }

  audioContext() {
    return this.manager?.Module.AL?.currentCtx?.audioCtx;
  }

  bindToolbar(commands) {
    const ejs = window.EJS_emulator;
    const bottomBar = ejs.elements.bottomBar;
    const canSaveState = this.manager.supportsStates();
    for (const [name, [label, run]] of Object.entries(commands)) {
      let item = bottomBar[name]?.[0];
      if (name === "saveAndExit" && canSaveState) {
        const exitButton = bottomBar.exit?.[0];
        if (exitButton) {
          item = exitButton.cloneNode(true);
          const svg = item.querySelector("svg");
          const path = document.createElementNS(svg.namespaceURI, "path");
          path.setAttribute("d", "M3 4h10l4 4v3h-2V9H5v11h7v2H3zm3 1v2h6V5zm1 8h5v2H7zm12-2 5 5-5 5-1.4-1.4 2.6-2.6H14v-2h6.2l-2.6-2.6z");
          path.setAttribute("fill", "currentColor");
          svg.setAttribute("viewBox", "0 0 24 24");
          svg.replaceChildren(path);
          item.querySelector(".ejs_menu_text").textContent = label;
          exitButton.before(item);
        }
      }
      if (!item) continue;
      item.title = label;
      item.setAttribute("aria-label", label);
      item.addEventListener("click", event => {
        event.preventDefault();
        event.stopImmediatePropagation();
        run();
      }, { capture: true });
      if (name === "saveSavFiles" || name === "cacheManager") item.style.display = "";
      if ((name === "saveState" || name === "loadState") && !canSaveState) item.style.display = "none";
    }
    const toggle = ejs.elements.menuToggle;
    toggle?.setAttribute("aria-label", RetroLocale.t("emulatorToolbar"));
    ejs.menu.close();
  }

  controlCaptureOpen() {
    return window.EJS_emulator?.controlPopup?.closest(".ejs_popup_container")?.hidden === false;
  }

  menuShortcutPressed(buttons) {
    const ejs = window.EJS_emulator;
    return ejs?.started && Retro.menuShortcutPressed(ejs, Retro.gamepads(), buttons);
  }

  nativeMenu() {
    const ejs = window.EJS_emulator;
    if (!ejs?.started) return null;
    const visible = node => node?.getClientRects().length && !node.closest("[hidden]");
    if (ejs.isPopupOpen()) {
      const popup = [...ejs.elements.parent.querySelectorAll(".ejs_popup_container")].reverse().find(visible);
      if (popup) return popup;
    }
    if (ejs.elements.contextmenu?.style.display === "block") return ejs.elements.contextmenu;
    return ejs.disksMenuOpen ? ejs.disksMenu : ejs.settingsMenuOpen ? ejs.settingsMenu : null;
  }

  focusableMenu(menu) {
    for (const item of menu.querySelectorAll("a.ejs_button, [role='tab'], .ejs_control_set_button, .ejs_settings_main_bar")) {
      if (!item.hasAttribute("tabindex")) item.tabIndex = 0;
    }
    return menu;
  }

  closeNativeMenu(menu) {
    const ejs = window.EJS_emulator;
    const back = [...menu.querySelectorAll(".ejs_back_button")].find(item => item.getClientRects().length);
    if (back) back.click();
    else if (menu === ejs.settingsMenu) ejs.closeSettingsMenu();
    else if (menu === ejs.disksMenu) ejs.closeDisksMenu();
    else if (menu === ejs.elements.contextmenu) menu.style.display = "none";
    else if (menu === ejs.currentPopup) ejs.closePopup();
    else {
      const close = [...menu.querySelectorAll("a.ejs_button, button")].find(item =>
        item.getClientRects().length && item.textContent.trim() === ejs.localization("Close"));
      close?.click();
    }
  }

  toggleToolbar() {
    const ejs = window.EJS_emulator;
    if (!ejs?.started) return null;
    const toolbar = ejs.elements.menu;
    if (!toolbar.classList.contains("ejs_menu_bar_hidden")) {
      ejs.menu.close();
      this.resumeFocus();
      return null;
    }
    ejs.menu.open(true);
    return toolbar;
  }

  resumeFocus() {
    window.EJS_emulator?.elements?.parent?.focus();
  }

  isPaused() {
    return window.EJS_emulator?.paused ?? true;
  }

  static checkZip(bytes) {
    // ZIP central directory validation before DOSBox mounts the original package.
    const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;
    while (end >= Math.max(0, bytes.length - 65557) && data.getUint32(end, true) !== 0x06054b50) end--;
    if (end < Math.max(0, bytes.length - 65557)) throw new Error(RetroLocale.t("invalidDosArchive"));
    const count = data.getUint16(end + 10, true);
    let cursor = data.getUint32(end + 16, true);
    if (!count || count === 0xffff || data.getUint16(end + 4, true) || data.getUint16(end + 6, true) ||
        end + 22 + data.getUint16(end + 20, true) !== bytes.length) throw new Error(RetroLocale.t("dosArchiveRequirements"));
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const names = new Set();
    for (let i = 0; i < count; i++) {
      if (cursor + 46 > end || data.getUint32(cursor, true) !== 0x02014b50) throw new Error(RetroLocale.t("invalidZipDirectory"));
      const flags = data.getUint16(cursor + 8, true);
      const length = data.getUint16(cursor + 28, true);
      const next = cursor + 46 + length + data.getUint16(cursor + 30, true) + data.getUint16(cursor + 32, true);
      const mode = data.getUint32(cursor + 38, true) >>> 16;
      const start = data.getUint32(cursor + 42, true);
      if ((flags & 1) || (mode & 0xf000) === 0xa000 || next > end || start + 30 > cursor ||
          data.getUint32(start, true) !== 0x04034b50) throw new Error(RetroLocale.t("unsupportedZipEntry"));
      const filename = bytes.subarray(cursor + 46, cursor + 46 + length);
      const localName = bytes.subarray(start + 30, start + 30 + data.getUint16(start + 26, true));
      if (filename.length !== localName.length || filename.some((byte, i) => byte !== localName[i])) throw new Error(RetroLocale.t("zipHeaderNameMismatch"));
      const name = decoder.decode(filename).replace(/\/$/, "");
      Retro.encoded(name);
      if (names.has(name.toLowerCase())) throw new Error(RetroLocale.t("duplicateZipPath", name));
      names.add(name.toLowerCase());
      cursor = next;
    }
    if (cursor !== end) throw new Error(RetroLocale.t("invalidZipDirectory"));
  }

  runtimePath(path) {
    Retro.encoded(path);
    if (path.startsWith("saves/")) return Retro.EmulatorAdapter.savedRoot + path.slice(6);
    if (this.dos && /^dos\/[^/]+\.save\.zip$/i.test(path)) return Retro.EmulatorAdapter.romRoot + path.slice(4);
    throw new Error(RetroLocale.t("unsupportedSavePath"));
  }

  capture() {
    if (!this.manager) return [];
    const { FS } = this.manager;
    this.manager.saveSaveFiles();
    const files = [];
    const walk = (path, prefix, nested) => {
      if (!FS.analyzePath(path).exists) return;
      for (const name of FS.readdir(path).filter(name => name !== "." && name !== "..").sort()) {
        const file = path + name;
        if (FS.isDir(FS.stat(file).mode)) {
          if (nested) walk(file + "/", prefix + name + "/", true);
        } else if (nested || /\.save\.zip$/i.test(name)) {
          const data = FS.readFile(file);
          if (data.length) files.push({ path: prefix + name, data });
        }
      }
    };
    walk(Retro.EmulatorAdapter.savedRoot, "saves/", true);
    if (this.dos) walk(Retro.EmulatorAdapter.romRoot, "dos/", false);
    return files;
  }

  nativePath() {
    const path = this.manager?.getSaveFilePath();
    if (!path?.startsWith(Retro.EmulatorAdapter.savedRoot) || !path.endsWith(".srm")) return null;
    return "saves/" + path.slice(Retro.EmulatorAdapter.savedRoot.length);
  }

  pause() { window.EJS_emulator?.pause?.(); }
  resume() {
    window.EJS_emulator?.play?.();
    this.resumeFocus();
  }

  dispose() {
    this.abort.abort();
    this.pause();
  }
};

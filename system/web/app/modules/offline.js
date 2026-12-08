"use strict";

Retro.Offline = (() => {
  const prefix = "retro-game-1-";
  const common = ["loader.js", "emulator.min.js", "emulator.min.css", "version.json",
    "compression/extractzip.js", "compression/extract7z.js", "compression/libunrar.js", "compression/libunrar.wasm"];
  const marker = Retro.file("offline-game.json");

  function available(config) {
    return /^https?:$/.test(location.protocol) && config.offline.enabled && window.isSecureContext &&
      "serviceWorker" in navigator && "caches" in window;
  }

  async function init(config) {
    if (!available(config)) return;
    await navigator.serviceWorker.register(Retro.file("sw.js"));
  }

  async function cacheSize(cache) {
    let bytes = 0;
    for (const request of await cache.keys()) {
      if (request.url === marker) continue;
      const headers = (await cache.match(request))?.headers;
      const length = headers?.get("Content-Length");
      if (!length || !/^\d+$/.test(length) || headers.get("Content-Encoding")) return null;
      bytes += Number(length);
    }
    return bytes;
  }

  async function committed(withSize = false) {
    if (!("caches" in window)) return [];
    const games = [];
    for (const name of (await caches.keys()).filter(name => name.startsWith(prefix))) {
      const cache = await caches.open(name);
      const response = await cache.match(marker);
      if (response) {
        try {
          const record = await response.json();
          if (typeof record?.game?.id !== "string" || typeof record.game.title !== "string") continue;
          // The original offline format was pinned to EmulatorJS 4.2.3.
          games.push({ ...record, emulatorVersion: record.emulatorVersion ?? "4.2.3",
            name, size: withSize ? await cacheSize(cache) : null });
        } catch {
          // Ignore a damaged marker and keep other downloaded games usable.
        }
      }
    }
    return games;
  }

  function launchFiles(entry) {
    const { game, emu } = entry;
    const paths = emu.enabled && game.content.browserBundle && game.content.kind !== "disc-set"
      ? [game.content.browserBundle] : Retro.contentFiles(game.content);
    return paths.map(path => Retro.contentURL(entry, path));
  }

  async function pin(entry, config, onProgress, signal) {
    if (!available(config)) throw new Error(RetroLocale.t("offlineHttpsRequired"));
    await init(config);
    if (!navigator.serviceWorker.controller) throw new Error(RetroLocale.t("offlineReloadRequired"));
    const threaded = entry.emu.core === "dosbox_pure";
    const core = entry.emu.core;
    const bios = entry.emu.bios;
    const runtime = Retro.emulatorPath(config);
    const emulatorVersion = config.player.emulatorVersion;
    const existing = await committed();
    const gamePage = Retro.contentURL(entry, "game.html");
    const files = [gamePage, ...launchFiles(entry),
      ...Object.values(entry.images).map(path => Retro.contentURL(entry, path)),
      ...(bios ? [Retro.file("bios/" + bios)] : []),
      ...[...common, `cores/reports/${core}.json`,
        `cores/${core}${threaded ? "-thread" : ""}-legacy-wasm.data`].map(path => Retro.file(runtime + path))];
    const name = prefix + entry.game.id + "-" +
      Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => byte.toString(16).padStart(2, "0")).join("");
    const cache = await caches.open(name);
    try {
      const unique = [...new Set(files)];
      for (const [index, url] of unique.entries()) {
        onProgress(RetroLocale.t("offlineDownloadProgress", index + 1, unique.length));
        const response = await fetch(url, { cache: "reload", signal, redirect: "error", headers: { "X-Retro-Refresh": "1" } });
        const isHTML = /^text\/html(;|$)/i.test(response.headers.get("Content-Type") ?? "");
        if (!response.ok || isHTML !== (url === gamePage)) {
          throw new Error(`HTTP ${response.status}: ${decodeURIComponent(new URL(url).pathname)}`);
        }
        if (isHTML) {
          const card = Retro.LibraryProvider.parseCard(await response.clone().text());
          if (card.id !== entry.game.id) throw new Error(RetroLocale.t("invalidGamePage"));
        }
        await cache.put(url, response);
      }
      if (signal.aborted) throw new DOMException(RetroLocale.t("downloadAborted"), "AbortError");
      const { game, platform, folder, images } = entry;
      const resolved = Retro.contentPaths(game.content).filter(path => unique.includes(Retro.contentURL(entry, path)));
      await cache.put(marker, new Response(JSON.stringify({ game, platform, folder, images, available: resolved, emulatorVersion }), {
        headers: { "Content-Type": "application/json" },
      }));
    } catch (error) {
      await caches.delete(name);
      throw error;
    }
    await Promise.all(existing.filter(item => item.game.id === entry.game.id && item.emulatorVersion === emulatorVersion)
      .map(item => caches.delete(item.name)));
  }

  async function clear() {
    await Promise.all((await caches.keys()).filter(name => name.startsWith(prefix)).map(name => caches.delete(name)));
  }

  function manager(onChange) {
    const el = Retro.el;
    const t = RetroLocale.t;
    const output = el("p", { class: "form-status", role: "status" }, t("offlineCacheLoading"));
    const list = el("ul", { class: "offline-cache-list" });
    const clearAll = el("button", { type: "button", hidden: "" }, t("deleteOfflineCopies"));
    const number = new Intl.NumberFormat(RetroLocale.language, { maximumFractionDigits: 1 });
    const section = el("section", { class: "offline-cache" },
      el("p", {}, t("offlineCleanupHelp")), list, el("div", { class: "actions" }, clearAll), output);

    async function load() {
      const copies = new Map();
      for (const { game, name, size } of await committed(true)) {
        const copy = copies.get(game.id) ?? { title: game.title, names: [], bytes: 0 };
        copy.names.push(name);
        copy.bytes = copy.bytes === null || size === null ? null : copy.bytes + size;
        copies.set(game.id, copy);
      }
      list.replaceChildren(...Array.from(copies.values()).map(({ title, names, bytes }) => {
        const remove = el("button", { type: "button", "aria-label": t("deleteOfflineGame", title) }, t("deleteOfflineCopy"));
        remove.addEventListener("click", () => removeCopies(
          () => Promise.all(names.map(name => caches.delete(name))), t("offlineCopyDeleted", title)));
        const size = bytes === null ? t("offlineCacheUnknownSize") : t("offlineCacheSize", number.format(bytes / 1048576));
        return el("li", {}, el("span", {}, el("strong", {}, title), el("small", {}, size)), remove);
      }));
      clearAll.hidden = !copies.size;
      return copies.size;
    }

    async function removeCopies(remove, message) {
      for (const button of section.querySelectorAll("button")) button.disabled = true;
      try {
        await remove();
        await onChange?.();
        await load();
        output.textContent = message;
        (list.querySelector("button") ?? section.closest("dialog")?.querySelector(".dialog-heading button"))?.focus();
      } catch (error) {
        output.textContent = error.message;
      } finally {
        clearAll.disabled = false;
        for (const button of list.querySelectorAll("button")) button.disabled = false;
      }
    }

    clearAll.addEventListener("click", () => removeCopies(clear, t("offlineCopiesDeleted")));
    load().then(count => { output.textContent = count ? "" : t("offlineCacheEmpty"); })
      .catch(error => { output.textContent = error.message; });
    return section;
  }

  return { available, init, committed, pin, manager };
})();

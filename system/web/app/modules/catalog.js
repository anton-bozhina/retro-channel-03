"use strict";

Retro.LibraryProvider = class {
  constructor() {
    this.controller = null;
  }

  async load() {
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    try {
      const config = window.RETRO_SITE_CONFIG
        ? Retro.validate(window.RETRO_SITE_CONFIG, RetroSchemas.config) : null;
      if (!config) throw new Error(RetroLocale.t("catalogUnavailable"));
      if (location.protocol === "file:") return await this.snapshot(config, RetroLocale.t("localSnapshot"), false);
      try {
        await this.request(Retro.file("system/web/site-config.js"), controller, { head: true });
      } catch (error) {
        if (error.access || !error.unavailable) throw error;
        return await this.snapshot(config, RetroLocale.t("serverUnavailableSnapshot"), false);
      }
      if (config.catalog.mode === "snapshot") return await this.snapshot(config, RetroLocale.t("catalogSnapshot"), true);
      try {
        return await this.live(config, controller);
      } catch (error) {
        if (error.access || config.catalog.mode === "autoindex" || !error.unavailable) throw error;
        return await this.snapshot(config, RetroLocale.t("liveCatalogUnavailable"), true);
      }
    } finally {
      controller.abort();
    }
  }

  static parseCard(html) {
    const template = document.createElement("template");
    template.innerHTML = html;
    const blocks = template.content.querySelectorAll('script#game-data[type="application/json"]');
    if (blocks.length !== 1) throw new Error(RetroLocale.t("invalidGamePage"));
    return Retro.LibraryProvider.validateCard(blocks[0].textContent);
  }

  static validateCard(data) {
    return Retro.validate(JSON.parse(data), RetroSchemas.game);
  }

  static pageURL(folder) {
    return Retro.file("library/" + folder + "/game.html");
  }

  async snapshot(config, source, serverFiles) {
    delete window.RETRO_CATALOG_INDEX;
    await new Promise(resolve => {
      const script = document.createElement("script");
      script.src = Retro.file("local/catalog.js");
      const finish = () => {
        script.remove();
        resolve();
      };
      script.onload = script.onerror = finish;
      document.head.append(script);
    });
    const data = window.RETRO_CATALOG_INDEX ?? { platforms: [], games: [] };
    const platforms = new Map(data.platforms.map(platform => [platform.id, platform]));
    const issues = [];
    if (serverFiles) {
      await this.limited(data.platforms, async platform => {
        try {
          const path = Retro.file("library/" + platform.id + "/platform.json");
          platforms.set(platform.id, Retro.validate(await this.request(path, this.controller), RetroSchemas.platform));
        } catch (error) {
          if (error.access) throw error;
          issues.push(`${platform.id}: ${error.message}`);
          platforms.delete(platform.id);
        }
      });
    }
    const entries = [];
    const result = { config, platforms: [...platforms.values()], entries, issues, source,
      generatedAt: data.generatedAt ?? null, serverFiles, live: false };
    await this.limited(data.games, async item => {
      try {
        Retro.encoded(item.folder);
        const platform = platforms.get(item.folder.split("/")[0]);
        if (!platform) throw new Error(RetroLocale.t("missingPlatform"));
        const images = item.cover ? { cover: item.cover } : {};
        let entry = { game: item, platform, folder: item.folder, images, summary: true };
        if (serverFiles) {
          const html = await this.request(Retro.LibraryProvider.pageURL(item.folder), this.controller, { html: true });
          const game = Retro.LibraryProvider.parseCard(html);
          entry = Retro.makeEntry(game, platform, item.folder, Retro.contentPaths(game.content)
            .filter(file => !item.missing?.includes(file)), { ...images, ...game.images });
        }
        Retro.putUnique(entries, entry);
      } catch (error) {
        if (error.access) throw error;
        issues.push(`${item.folder}: ${error.message}`);
      }
    });
    if (window.RETRO_GAME_DOCUMENT !== undefined && !serverFiles) {
      const game = Retro.LibraryProvider.validateCard(window.RETRO_GAME_DOCUMENT);
      const folder = decodeURIComponent(location.pathname.slice(Retro.site.pathname.length))
        .replace(/^library\//, "").replace(/\/game\.html$/, "");
      const platformId = folder.split("/")[0];
      const summary = entries.find(entry => entry.game.id === game.id);
      const platform = platforms.get(platformId) ?? { id: platformId, title: platformId };
      const details = Retro.makeEntry(game, platform, folder,
        Retro.contentPaths(game.content).filter(file => !summary?.game.missing?.includes(file)),
        { ...summary?.images, ...game.images });
      if (summary) entries[entries.indexOf(summary)] = details;
      else {
        entries.push(details);
        result.platforms.push(platform);
      }
    }
    return result;
  }

  async limited(items, task) {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(6, items.length) }, async () => {
      while (next < items.length) await task(items[next++]);
    }));
  }

  async request(url, controller, { listing = false, head = false, html = false } = {}) {
    const abort = new AbortController();
    const onAbort = () => abort.abort();
    controller.signal.addEventListener("abort", onAbort, { once: true });
    if (controller.signal.aborted) onAbort();
    const timer = setTimeout(onAbort, 12000);
    try {
      let response;
      try {
        response = await fetch(url, { signal: abort.signal, cache: "no-store", redirect: "error",
          method: head ? "HEAD" : "GET", headers: head ? { "X-Retro-Refresh": "1" } : {} });
      } catch {
        const error = new Error(RetroLocale.t("catalogRequestTimeout"));
        error.unavailable = true;
        throw error;
      }
      if (!response.ok) {
        const error = new Error(response.status === 401 || response.status === 403
          ? RetroLocale.t("catalogAccessDenied", response.status)
          : `HTTP ${response.status}: ${new URL(url).pathname}`);
        error.access = [401, 403].includes(response.status);
        error.unavailable = !error.access && (listing || [404, 502, 503, 504].includes(response.status));
        throw error;
      }
      if (head) return;
      if (html) {
        if (!/^text\/html(;|$)/i.test(response.headers.get("Content-Type") ?? "")) {
          throw new Error(RetroLocale.t("invalidGamePage"));
        }
        return response.text();
      }
      if (!/^application\/(json|[^;]+\+json)(;|$)/i.test(response.headers.get("Content-Type") ?? "")) {
        const error = new Error(RetroLocale.t("catalogInvalidJson", new URL(url).pathname));
        error.unavailable = listing;
        throw error;
      }
      let data;
      try {
        data = await response.json();
      } catch {
        const error = new Error(RetroLocale.t("catalogInvalidJson", new URL(url).pathname));
        error.unavailable = listing;
        throw error;
      }
      if (listing && (!Array.isArray(data) || data.some(item => !item || typeof item.name !== "string"))) {
        const error = new Error(RetroLocale.t("invalidFileList", url));
        error.unavailable = true;
        throw error;
      }
      return data;
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener("abort", onAbort);
    }
  }

  async live(config, controller) {
    const base = Retro.file("library") + "/";
    const read = (path, listing = false) => this.request(base + path, controller, { listing });
    const directories = items => items.filter(item => item.type === "directory" && !item.name.startsWith("."))
      .map(item => item.name).sort();
    const list = await read("", true);
    const platforms = [];
    const entries = [];
    const issues = [];
    const jobs = [];

    await this.limited(directories(list), async name => {
      try {
        const prefix = Retro.encoded(name) + "/";
        const platform = Retro.validate(await read(prefix + "platform.json"), RetroSchemas.platform);
        if (name !== platform.id) throw new Error(RetroLocale.t("platformIdMismatch"));
        Retro.emulation(platform);
        const games = directories(await read(prefix, true));
        platforms.push(platform);
        for (const folder of games) jobs.push({ platform, folder: `${name}/${folder}` });
      } catch (error) {
        if (error.access) throw error;
        issues.push(`${name}: ${error.message}`);
      }
    });

    jobs.sort((a, b) => a.folder.localeCompare(b.folder));
    const loaded = new Map();
    await this.limited(jobs, async ({ platform, folder }) => {
      const prefix = Retro.encoded(folder) + "/";
      try {
        const game = Retro.LibraryProvider.parseCard(await this.request(base + prefix + "game.html", controller, { html: true }));
        const items = new Map([["", await read(prefix, true)]]);
        async function hasFile(path) {
          const parts = path.split("/");
          const name = parts.pop();
          let parent = "";
          for (const part of parts) {
            if (!items.get(parent)?.some(item => item.type === "directory" && item.name === part)) return false;
            parent += part + "/";
            if (!items.has(parent)) items.set(parent, await read(prefix + Retro.encoded(parent.slice(0, -1)) + "/", true));
          }
          return items.get(parent).some(item => item.type === "file" && item.name === name);
        }
        const images = {};
        if (game.images) {
          for (const [slot, name] of Object.entries(game.images)) {
            if (await hasFile(name)) images[slot] = name;
          }
        } else {
          const names = items.get("").filter(item => item.type === "file").map(item => item.name).sort();
          for (const slot of Retro.imageSlots) {
            const variants = Retro.extensions.flatMap(ext => names.filter(name => name.toLowerCase() === `${slot}.${ext}`));
            if (variants.length) images[slot] = variants[0];
          }
        }
        const available = [];
        for (const path of Retro.contentPaths(game.content)) {
          if (await hasFile(path)) available.push(path);
        }
        loaded.set(folder, Retro.makeEntry(game, platform, folder, available, images));
      } catch (error) {
        if (error.access) throw error;
        issues.push(`${folder}: ${error.message}`);
      }
    });
    for (const { folder } of jobs) {
      if (!loaded.has(folder)) continue;
      try {
        Retro.putUnique(entries, loaded.get(folder));
      } catch (error) {
        issues.push(`${folder}: ${error.message}`);
      }
    }
    platforms.sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999) || a.id.localeCompare(b.id));
    return { config, platforms, entries, issues, source: RetroLocale.t("liveCatalog"),
      generatedAt: null, serverFiles: true, live: true };
  }
};

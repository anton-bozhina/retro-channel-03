"use strict";

(() => {
  const $ = id => document.getElementById(id);
  const el = Retro.el;
  const store = Retro.SaveStore;
  const provider = new Retro.LibraryProvider();
  const panel = $("panel");
  const grid = $("grid");
  const catalogStatus = $("catalog-status");
  const statusLabel = catalogStatus.querySelector("span");
  const statusTitle = RetroLocale.t("catalogStatus");
  const about = $("project-about");
  const projectName = about.dataset.projectName;
  const site = window.RETRO_SITE_CONFIG ?? {};
  const isServed = location.protocol !== "file:";
  const directGame = window.RETRO_GAME_DOCUMENT !== undefined;
  let directGameId;
  if (directGame) {
    try { directGameId = Retro.LibraryProvider.validateCard(window.RETRO_GAME_DOCUMENT).id; }
    catch { directGameId = ""; }
    document.querySelector(".brand").href = Retro.file("index.html");
  }
  const state = { catalog: null, platform: "all", query: "", favorites: false,
    prefs: store.prefs(), refresh: 0, scroll: 0, selected: null, offline: new Set(), activeId: null, catalogError: "" };
  const collator = new Intl.Collator(RetroLocale.language, { numeric: true, sensitivity: "base" });
  const search = $("search");
  const searchClear = $("search-clear");
  let loading;
  let toastTimer;
  let galleryReturn;
  let moveGallery;

  function notice(text) {
    clearTimeout(toastTimer);
    $("notice").textContent = text;
    $("notice").hidden = false;
    toastTimer = setTimeout(() => { $("notice").hidden = true; }, 6000);
  }

  const player = new Retro.PlayerSession($("session"), id => {
    persist(prefs => ({ ...prefs, history: { ...prefs.history, [id]: Date.now() } }), false);
  }, notice, () => refresh());

  async function persist(edit, redraw = true) {
    if (isServed) {
      try {
        state.prefs = await store.editSetting("catalog", previous => edit(store.prefs(previous)));
      } catch (error) {
        state.prefs = edit(state.prefs);
        notice(RetroLocale.t("tabSetting", error.message));
      }
    } else {
      state.prefs = edit(state.prefs);
    }
    if (redraw && !player.session) render();
  }

  function route() {
    if (directGame) return { id: directGameId ?? "", platform: state.platform, favorites: state.favorites };
    const hash = location.hash.slice(1);
    const game = /^\/game\/([a-z0-9][a-z0-9._-]{0,127})$/.exec(hash);
    const list = /^\/platform\/([a-z0-9][a-z0-9._-]{0,127})(\/favorites)?$/.exec(hash);
    return { id: game?.[1] ?? null, platform: list?.[1] ?? (game ? state.platform : "all"),
      favorites: hash === "/favorites" || Boolean(list?.[2] || (game && state.favorites)) };
  }

  function listHash(platform = state.platform, favorites = state.favorites) {
    if (platform === "all") return favorites ? "#/favorites" : "#/";
    return `#/platform/${platform}${favorites ? "/favorites" : ""}`;
  }

  function activeGamepadCheck() {
    return panel.open && panel.querySelector(".gamepad-check[open]");
  }

  function back() {
    const check = activeGamepadCheck();
    if (check) {
      check.open = false;
      check.querySelector("summary").focus();
    } else if (panel.open) panel.close();
    else if (directGame) location.href = Retro.file("index.html") + listHash();
    else if (route().id) location.hash = listHash();
  }

  document.querySelector(".brand").addEventListener("click", event => {
    if ((!directGame && !route().id) || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    back();
  });

  function updateGamepadHints() {
    $("platform-hint").hidden = !state.catalog || Boolean(route().id) || panel.open;
    const canGoBack = Boolean(route().id) || panel.open;
    $("back-hint").hidden = !canGoBack;
    $("keyboard-back-hint").hidden = !canGoBack;
  }

  function button(text, click, attrs = {}) {
    const item = el("button", { type: "button", ...attrs }, text);
    item.addEventListener("click", click);
    return item;
  }

  function modal(title, body, restore = document.activeElement, wide = false) {
    if (!panel.open) galleryReturn = restore;
    const close = wide
      ? button("×", () => panel.close(), { class: "icon-button gallery-close", "aria-label": RetroLocale.t("close") })
      : button(RetroLocale.t("close"), () => panel.close());
    moveGallery = null;
    panel.classList.toggle("gallery-dialog", wide);
    panel.setAttribute("aria-label", title);
    panel.replaceChildren(wide ? close : el("div", { class: "dialog-heading" }, el("h2", {}, title), close),
      el("div", { class: "dialog-body" }, ...body));
    if (!panel.open) panel.showModal();
    close.focus();
    updateGamepadHints();
  }

  function webURL(value) {
    try {
      const url = new URL(value);
      if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url.href;
    } catch { /* no valid web address */ }
    return null;
  }

  function updateBrand() {
    const title = (typeof site.title === "string" && site.title.trim()) || projectName;
    document.title = title;
    $("brand-title").textContent = title;
    document.querySelector(".brand").setAttribute("aria-label", RetroLocale.t("brandHome", title));
  }

  updateBrand();
  if (site.logo) {
    const image = document.querySelector(".brand .logo");
    const favicon = document.querySelector('link[rel="icon"]');
    const defaultLogo = image.src;
    try {
      const logo = webURL(site.logo) ?? Retro.file(site.logo.replace(/^\.\//, ""));
      if (logo !== defaultLogo) {
        image.addEventListener("error", () => {
          image.src = defaultLogo;
          favicon.href = defaultLogo;
        }, { once: true });
        image.src = logo;
        favicon.href = logo;
      }
    } catch { /* use the bundled image for an invalid path */ }
  }

  const aboutTitle = RetroLocale.t("aboutProject", projectName);
  about.setAttribute("aria-label", aboutTitle);
  about.addEventListener("click", () => {
    const content = $("project-info").content.cloneNode(true);
    RetroLocale.apply(content);
    modal(aboutTitle, [content], about);
  });

  panel.addEventListener("click", event => {
    if (panel.classList.contains("gallery-dialog") && !event.target.closest("button, .gallery-full")) {
      panel.close();
    }
  });

  panel.addEventListener("close", () => {
    if (panel.open) return;
    const check = panel.querySelector(".gamepad-check[open]");
    if (check) check.open = false;
    if (galleryReturn?.isConnected && (document.activeElement === document.body || panel.contains(document.activeElement))) {
      galleryReturn.focus({ preventScroll: true });
    }
    galleryReturn = null;
    moveGallery = null;
    updateGamepadHints();
  });

  function cover(entry, style = "cover") {
    const art = el("div", { class: style }, el("span", { class: "placeholder", "aria-hidden": "true" },
      entry.platform.shortTitle ?? entry.platform.title));
    if (entry.images.cover) {
      const src = Retro.contentURL(entry, entry.images.cover);
      const image = el("img", { alt: "", loading: "lazy", decoding: "async" });
      image.addEventListener("load", () => art.classList.add("has-cover"));
      image.addEventListener("error", () => image.remove());
      image.src = src;
      art.append(image);
    }
    return art;
  }

  const backdropLayers = Array.from({ length: 2 }, () =>
    el("img", { class: "library-backdrop", alt: "", decoding: "async" }));
  document.body.prepend(...backdropLayers);
  let activeBackdrop = 0;
  let requestedBackdrop = "";

  async function showBackdrop(entry) {
    const src = entry?.images.cover ? Retro.contentURL(entry, entry.images.cover) : "";
    if (src === requestedBackdrop) return;
    requestedBackdrop = src;
    const active = backdropLayers[activeBackdrop];
    if (!src) {
      active.classList.remove("visible");
      return;
    }
    if (active.getAttribute("src") === src) {
      active.classList.add("visible");
      return;
    }
    const incoming = backdropLayers[1 - activeBackdrop];
    incoming.src = src;
    try {
      await incoming.decode();
    } catch {
      if (requestedBackdrop === src) active.classList.remove("visible");
      return;
    }
    if (requestedBackdrop !== src || incoming.getAttribute("src") !== src) return;
    incoming.classList.add("visible");
    active.classList.remove("visible");
    activeBackdrop = 1 - activeBackdrop;
  }

  function renderGrid() {
    const catalog = state.catalog;
    if (!catalog) return;
    const focusedId = document.activeElement?.dataset?.id;
    const query = state.query.trim().toLocaleLowerCase("ru");
    const entries = catalog.entries.filter(({ game, platform }) =>
      (state.platform === "all" || state.platform === platform.id) &&
      (!state.favorites || state.prefs.favorites.includes(game.id)) &&
      (!query || [game.title, ...(game.genres ?? []), ...(game.tags ?? [])].join(" ").toLocaleLowerCase("ru").includes(query)));
    const sort = state.prefs.sort;
    entries.sort((a, b) => {
      const first = sort === "year" ? (a.game.year ?? Infinity) - (b.game.year ?? Infinity) :
        sort === "recent" ? (Object.hasOwn(state.prefs.history, b.game.id) ? state.prefs.history[b.game.id] : 0) -
          (Object.hasOwn(state.prefs.history, a.game.id) ? state.prefs.history[a.game.id] : 0) : 0;
      return first || collator.compare(a.game.title, b.game.title);
    });
    const message = $("result-count");
    message.hidden = entries.length > 0;
    message.textContent = query ? RetroLocale.t("noSearchMatches") : state.favorites
      ? RetroLocale.t("emptyFavorites")
      : RetroLocale.t("emptyPlatform");
    grid.replaceChildren(...entries.map(entry => {
      const { game } = entry;
      const label = el("span", { class: "cover-title", "aria-hidden": "true" }, game.title);
      const favorite = state.prefs.favorites.includes(game.id);
      const page = Retro.LibraryProvider.pageURL(entry.folder);
      const link = el("a", { class: "game-card", href: !isServed || entry.summary ? page : `#/game/${game.id}`,
        "data-id": game.id, title: game.title, "aria-label": game.title },
        cover(entry), label, favorite ? el("span", { class: "star", "aria-hidden": "true" }, "★") : null);
      link.addEventListener("pointerenter", () => showBackdrop(entry));
      link.addEventListener("focus", () => showBackdrop(entry));
      link.addEventListener("click", event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        state.selected = game.id;
        state.scroll = $("catalog-list").scrollTop;
        try {
          sessionStorage.setItem("retro-return", JSON.stringify({ platform: state.platform, favorites: state.favorites, scroll: state.scroll, query: state.query, id: game.id }));
        } catch {}
      });
      return link;
    }));
    showBackdrop(entries.find(item => item.game.id === (focusedId ?? state.selected)) ?? entries[0]);
    if (focusedId) Array.from(grid.children).find(item => item.dataset.id === focusedId)?.focus({ preventScroll: true });
  }

  function renderPlatforms() {
    const nav = $("platforms");
    const focused = document.activeElement?.dataset?.platform;
    const items = [{ id: "all", title: RetroLocale.t("allGames") }, ...state.catalog.platforms];
    nav.replaceChildren(...items.map(platform => button(platform.shortTitle ?? platform.title, () => {
      location.hash = listHash(platform.id);
    }, {
      "data-platform": platform.id, "aria-pressed": String(state.platform === platform.id),
    })));
    $("favorites").setAttribute("aria-pressed", String(state.favorites));
    const selected = nav.querySelector('[aria-pressed="true"]');
    if (selected) {
      const bounds = selected.getBoundingClientRect();
      const viewport = nav.getBoundingClientRect();
      if (bounds.left < viewport.left) nav.scrollLeft += bounds.left - viewport.left;
      if (bounds.right > viewport.right) nav.scrollLeft += bounds.right - viewport.right;
    }
    if (focused) ([...nav.children].find(item => item.dataset.platform === focused) ?? selected)?.focus({ preventScroll: true });
  }

  function screenshot(entry, slot, className, alt = "") {
    const image = el("img", { class: className, alt, decoding: "async", loading: className ? "eager" : "lazy",
      src: Retro.contentURL(entry, entry.images[slot]) });
    image.addEventListener("error", () => image.replaceWith(el("span", { class: "media-error" }, RetroLocale.t("imageUnavailable"))));
    return image;
  }

  function gallery(entry, slides, index, restore, focus) {
    const move = step => gallery(entry, slides, (index + step + slides.length) % slides.length, restore, step);
    const previous = button("←", () => move(-1), { class: "icon-button", "aria-label": RetroLocale.t("previousScreenshot") });
    const next = button("→", () => move(1), { class: "icon-button", "aria-label": RetroLocale.t("nextScreenshot") });
    const controls = slides.length > 1 ? el("div", { class: "actions" }, previous, next) : null;
    modal(RetroLocale.t("screenshotCount", index + 1, slides.length),
      [el("div", { class: "gallery-view" }, screenshot(entry, slides[index], "gallery-full", RetroLocale.t("screenshotNumber", index + 1))), controls],
      restore, true);
    if (focus) (focus < 0 ? previous : next).focus();
    if (slides.length > 1) moveGallery = move;
  }

  function gameMedia(entry) {
    const slides = Retro.imageSlots.slice(1).filter(slot => entry.images[slot]);
    if (!slides.length) return null;
    const thumbnails = slides.map((slot, index) => {
      const control = button("", () => gallery(entry, slides, index, control),
        { "aria-label": RetroLocale.t("openScreenshot", index + 1), "aria-haspopup": "dialog" });
      control.append(screenshot(entry, slot));
      return control;
    });
    return el("section", { class: "detail-section", "aria-labelledby": "screenshots-heading" },
      el("h2", { id: "screenshots-heading" }, RetroLocale.t("screenshots")),
      el("div", { class: "gallery-thumbnails" }, ...thumbnails));
  }

  function actionIcon(name, glyph = "") {
    return el("span", { class: `action-icon icon-${name}`, "aria-hidden": "true" }, glyph);
  }

  function downloads(entry) {
    const { game, available } = entry;
    const download = game.content.download ?? (game.content.kind !== "disc-set" ? game.content.entry : null);
    const link = (path, label, action) => el("a", { class: "button", "data-action": action, href: Retro.contentURL(entry, path),
      download: path.split("/").pop(), title: RetroLocale.t("standaloneRom") }, label);
    if (download && available.includes(download)) return link(download, RetroLocale.t("downloadRom"), "download");
    const paths = Retro.contentFiles(game.content).filter(path => available.includes(path));
    if (!paths.length) return null;
    return button(RetroLocale.t("gameFiles"), () => modal(RetroLocale.t("gameFiles"), paths.map(path => el("p", {},
      link(path, path)))), { "data-action": "download" });
  }

  function canLaunch(entry) {
    const { game, emu, available } = entry;
    if (!emu.enabled || !isServed || !window.WebAssembly) return false;
    if (!state.catalog.serverFiles && !state.offline.has(game.id)) return false;
    if (emu.core === "dosbox_pure" && (!isSecureContext || !crossOriginIsolated)) return false;
    if (entry.platform.id === "psx" && !emu.bios && !emu.hle) return false;
    const required = game.content.browserBundle && game.content.kind !== "disc-set"
      ? [game.content.browserBundle] : Retro.contentFiles(game.content);
    return required.every(path => available.includes(path));
  }

  async function pin(entry, launchButton) {
    const abort = new AbortController();
    const status = el("p", { role: "status" }, RetroLocale.t("preparingDownload"));
    const cancel = button(RetroLocale.t("cancelDownload"), () => abort.abort());
    modal(RetroLocale.t("offlineGame"), [status, cancel], launchButton);
    const keep = () => abort.abort();
    panel.addEventListener("close", keep, { once: true });
    try {
      await Retro.Offline.pin(entry, state.catalog.config, text => { status.textContent = text; }, abort.signal);
      state.offline.add(entry.game.id);
      status.textContent = RetroLocale.t("offlineReady");
    } catch (error) {
      status.textContent = error.name === "AbortError" ? RetroLocale.t("downloadCancelled") : error.message;
    } finally {
      cancel.remove();
      panel.removeEventListener("close", keep);
    }
  }

  function renderDetail(id, changed) {
    const entry = state.catalog?.entries.find(item => item.game.id === id);
    $("catalog").hidden = true;
    $("detail").hidden = false;
    showBackdrop(entry);
    const active = document.activeElement?.dataset?.action;
    if (entry?.summary && !isServed) {
      location.replace(Retro.LibraryProvider.pageURL(entry.folder));
      return;
    }
    if (!entry || entry.summary) {
      const backButton = button(RetroLocale.t("back"), back, { "data-action": "back" });
      $("detail").replaceChildren(el("div", { class: "detail-heading" },
        el("h1", {}, entry ? entry.game.title : RetroLocale.t("gameNotFound")), backButton));
      if (changed) $("search").focus();
      return;
    }
    const { game, platform } = entry;
    if (directGame) document.title = game.title;
    const playable = canLaunch(entry);
    const start = playable ? button(RetroLocale.t("play"), () => player.open(entry, state.catalog.config, start),
      { class: "primary", "data-action": "play" }) : null;
    start?.prepend(actionIcon("play"));
    const favorite = state.prefs.favorites.includes(id);
    const favoriteButton = button(RetroLocale.t("favorites"),
      () => persist(prefs => ({ ...prefs, favorites: prefs.favorites.includes(id)
        ? prefs.favorites.filter(item => item !== id) : [...prefs.favorites, id] })),
      { class: "favorite-action", "data-action": "favorite", "aria-pressed": String(favorite),
        "aria-label": favorite ? RetroLocale.t("removeFavorite") : RetroLocale.t("addFavorite") });
    favoriteButton.prepend(actionIcon("star"));
    const downloadable = !isServed || state.catalog.serverFiles || state.offline.has(game.id);
    const download = downloadable ? downloads(entry) : null;
    download?.prepend(actionIcon("download"));
    const actions = el("div", { class: "actions game-actions" }, start, download, favoriteButton);
    if (playable && state.catalog.serverFiles && Retro.Offline.available(state.catalog.config)) {
      const more = button("", () => {
        const pinned = state.offline.has(id);
        modal(RetroLocale.t("offlineGame"), [
          el("p", {}, pinned ? RetroLocale.t("offlineAvailable")
            : RetroLocale.t("offlineExplanation")),
          el("div", { class: "actions" },
            button(pinned ? RetroLocale.t("refreshOffline") : RetroLocale.t("saveOffline"), () => pin(entry, more))),
        ], more);
      }, { "aria-label": RetroLocale.t("moreActions"), title: RetroLocale.t("moreActions"), "data-action": "more" });
      more.append(actionIcon("more", "⋯"));
      actions.append(more);
    }
    const desc = el("div", { class: "description" });
    if (game.description) Retro.description(desc, game.description, game.descriptionFormat);
    const data = el("dl", { class: "game-facts" });
    const translations = [];
    const tags = [];
    for (const tag of game.tags ?? []) {
      const match = /^перевод[\s:]+(.+)$/iu.exec(tag);
      if (match) translations.push(match[1]);
      else tags.push(tag);
    }
    for (const [label, value] of [
      [RetroLocale.t("publisher"), game.publishers?.join(", ")],
      [RetroLocale.t("developer"), game.developers?.join(", ")], [RetroLocale.t("genre"), game.genres?.join(", ")],
      [RetroLocale.t("players"), game.players], [RetroLocale.t("language"), game.languages?.join(", ")],
      [RetroLocale.t("translation"), translations.join(", ")], [RetroLocale.t("tags"), tags.join(", ")],
    ]) {
      if (value) data.append(el("div", {}, el("dt", {}, label), el("dd", {}, String(value))));
    }
    const infoScroll = changed ? 0 : ($("detail").querySelector(".detail-info")?.scrollTop ?? 0);
    $("detail").replaceChildren(
      el("div", { class: "detail-layout" },
        cover(entry, "cover detail-cover"),
        el("div", { class: "detail-content" },
          el("h1", {}, game.title),
          el("p", { class: "game-summary" }, [platform.title, game.year].filter(Boolean).join(" · "))),
        actions,
        el("div", { class: "detail-info scroll-content", tabindex: "0", role: "region", "aria-label": RetroLocale.t("gameDetails") },
          data.childElementCount ? el("section", { class: "detail-section" }, el("h2", {}, RetroLocale.t("aboutGame")),
            data) : null,
          game.description ? el("section", { class: "detail-section" }, el("h2", {}, RetroLocale.t("description")), desc) : null,
          gameMedia(entry))));
    $("detail").querySelector(".detail-info").scrollTop = infoScroll;
    if (changed) {
      (start ?? favoriteButton).focus({ preventScroll: true });
    } else if (active) {
      $("detail").querySelector(`[data-action="${active}"]`)?.focus({ preventScroll: true });
    }
  }

  function render() {
    updateGamepadHints();
    const { id, platform, favorites } = route();
    const previousId = state.activeId;
    state.activeId = id;
    state.favorites = favorites;
    if (id || directGame) {
      if (state.catalog) renderDetail(id, previousId !== id || $("detail").hidden);
      return;
    }
    $("catalog").hidden = false;
    $("detail").hidden = true;
    if (!state.catalog) return;
    const selectedPlatform = state.catalog.platforms.some(item => item.id === platform) ? platform : "all";
    if (!previousId && state.platform !== selectedPlatform) {
      state.scroll = 0;
      state.selected = null;
    }
    state.platform = selectedPlatform;
    renderPlatforms();
    renderGrid();
    if (previousId && document.activeElement !== $("search")) {
      const card = Array.from(grid.children).find(item => item.dataset.id === state.selected);
      (card ?? $("catalog-title")).focus({ preventScroll: true });
      $("catalog-list").scrollTop = state.scroll;
    }
  }

  async function refresh() {
    if (loading) return loading;
    catalogStatus.setAttribute("aria-busy", "true");
    loading = (async () => {
      try {
        const catalog = await provider.load();
        const pinned = isServed ? await Retro.Offline.committed().catch(() => []) : [];
        state.offline = new Set(pinned.filter(item => item.emulatorVersion === catalog.config.player.emulatorVersion)
          .map(item => item.game.id));
        if (!catalog.live && isServed && catalog.config.offline.enabled) {
          for (const item of pinned) {
            try {
              const entry = Retro.makeEntry(item.game, item.platform, item.folder, item.available, item.images);
              const index = catalog.entries.findIndex(other => other.game.id === item.game.id);
              const current = catalog.entries[index];
              if (!current) Retro.putUnique(catalog.entries, entry);
              else if (current.folder === entry.folder || (current.platform.id === entry.platform.id &&
                (current.summary || (current.game.saveKey === entry.game.saveKey &&
                  JSON.stringify(current.game.content) === JSON.stringify(entry.game.content))))) {
                // A renamed folder still has the original URLs in its committed offline cache.
                Retro.putUnique(catalog.entries.filter(other => other !== current), entry);
                catalog.entries[index] = entry;
              } else continue;
              if (!catalog.platforms.some(platform => platform.id === item.platform.id)) catalog.platforms.push(item.platform);
            } catch (error) {
              catalog.issues.push(error.message);
            }
          }
        }
        const populated = new Set(catalog.entries.map(entry => entry.platform.id));
        state.catalog = { ...catalog, platforms: catalog.platforms.filter(platform => populated.has(platform.id)) };
        state.catalogError = "";
        state.refresh = Date.now();
        statusLabel.textContent = RetroLocale.t(catalog.live ? "online" : "offline");
        catalogStatus.dataset.kind = catalog.live ? "live" : "fallback";
        $("toolbar").hidden = false;
        $("issues").hidden = !catalog.issues.length;
        $("issues").querySelector("ul").replaceChildren(...catalog.issues.map(issue => el("li", {}, issue)));
        Retro.Offline.init(catalog.config).catch(error => {
          console.warn("Service worker registration failed:", error);
          notice(RetroLocale.t("offlineUnavailable"));
        });
      } catch (error) {
        state.catalog = null;
        state.catalogError = error.message;
        $("grid").replaceChildren();
        $("platforms").replaceChildren();
        $("detail").replaceChildren();
        $("detail").hidden = true;
        $("catalog").hidden = false;
        $("result-count").textContent = error.message;
        $("result-count").hidden = false;
        $("issues").hidden = true;
        $("toolbar").hidden = true;
        statusLabel.textContent = RetroLocale.t("offline");
        catalogStatus.dataset.kind = "error";
      } finally {
        catalogStatus.removeAttribute("aria-busy");
        render();
        if (panel.open && panel.getAttribute("aria-label") === statusTitle) showCatalogStatus();
      }
    })().finally(() => { loading = null; });
    return loading;
  }

  function showCatalogStatus() {
    const { catalog, catalogError } = state;
    const current = catalogStatus.dataset.kind;
    const modeLabel = el("strong", { class: "catalog-state-value" }, statusLabel.textContent);
    const detail = el("div", { class: "catalog-state", role: "status", "data-kind": current },
      el("div", { class: "catalog-state-heading" }, el("h3", {}, RetroLocale.t("currentMode")), modeLabel),
      el("span", {}, catalogError || (catalog ? catalog.source : "")),
      catalog?.generatedAt ? el("time", { datetime: catalog.generatedAt },
        RetroLocale.t("snapshotDate", new Date(catalog.generatedAt).toLocaleString(RetroLocale.language))) : null);
    const mode = (heading, copy) => el("section", { class: "dialog-section" },
      el("h3", {}, heading), el("p", {}, copy));
    const sections = [
      mode(RetroLocale.t("liveMode"), RetroLocale.t("liveModeDescription")),
      mode(RetroLocale.t("noLiveMode"), RetroLocale.t("noLiveDescription")),
      mode(RetroLocale.t("connectHeading"), RetroLocale.t("connectDescription")),
    ];
    if (current === "fallback" && catalog?.serverFiles) {
      sections[1].append(el("p", {}, RetroLocale.t("fallbackServerAvailable")));
    }
    if (!isServed) {
      sections[1].append(el("p", {}, RetroLocale.t("snapshotRefreshHelp")));
    }
    if (isServed) {
      const retry = button(RetroLocale.t("refreshCatalog"), () => {
        retry.disabled = true;
        detail.dataset.kind = "pending";
        modeLabel.textContent = RetroLocale.t("catalogLoading");
        refresh();
      });
      sections.push(el("div", { class: "actions" }, retry));
    }
    modal(statusTitle, [detail, ...sections], catalogStatus);
  }
  catalogStatus.addEventListener("click", showCatalogStatus);

  $("settings").addEventListener("click", () => {
    const output = el("p", { role: "status", class: "form-status" });
    const sort = el("select", { "aria-label": RetroLocale.t("sortGames") },
      el("option", { value: "title" }, RetroLocale.t("sortTitle")), el("option", { value: "year" }, RetroLocale.t("sortYear")),
      el("option", { value: "recent" }, RetroLocale.t("sortRecent")));
    sort.value = state.prefs.sort;
    sort.addEventListener("change", () => persist(prefs => ({ ...prefs, sort: sort.value })));
    const catalogSettings = el("section", { class: "dialog-section" }, el("h3", {}, RetroLocale.t("catalog")),
      el("label", { class: "settings-sort" }, RetroLocale.t("sortGames"), el("span", { class: "settings-select" }, sort)));
    const body = [catalogSettings];
    const runAction = (label, run) => button(label, async event => {
      const control = event.currentTarget;
      control.disabled = true;
      try { output.textContent = await run(); }
      catch (error) { output.textContent = error.message; }
      finally { control.disabled = false; }
    });
    if (isServed) {
      body.push(el("section", { class: "dialog-section" }, Retro.gamepadCheck({ pausesNavigation: true })));
      const input = el("input", { type: "file", accept: ".json,application/json", hidden: "" });
      input.addEventListener("change", async () => {
        const selected = input.files[0];
        if (!selected) return;
        try {
          output.textContent = RetroLocale.t("restoredRecords", await store.importAll(selected));
          state.prefs = store.prefs(await store.getSetting("catalog"));
          sort.value = state.prefs.sort;
          render();
        } catch (error) { output.textContent = error.message; }
        finally { input.value = ""; }
      });
      body.push(el("section", { class: "dialog-section" }, el("h3", {}, RetroLocale.t("backup")),
        el("p", {}, RetroLocale.t("backupDescription")),
        el("div", { class: "actions" }, runAction(RetroLocale.t("downloadBackup"), async () => {
          Retro.download("retro-channel-03-backup.json", await store.exportAll(), "application/json");
          return RetroLocale.t("backupReady");
        }), button(RetroLocale.t("restoreBackup"), () => input.click()), input)));
      if (state.catalog && Retro.Offline.available(state.catalog.config)) {
        const offline = el("details", { class: "dialog-section" },
          el("summary", {}, RetroLocale.t("offlineGames")));
        offline.addEventListener("toggle", () => {
          if (offline.open && offline.childElementCount === 1) offline.append(Retro.Offline.manager(refresh));
        });
        body.push(offline);
      }
    } else {
      body.push(el("p", {}, RetroLocale.t("localSettingsNotice")));
    }
    modal(RetroLocale.t("librarySettings"), [...body, output]);
  });

  document.addEventListener("keydown", event => {
    if (event.key !== "/" || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
      panel.open || player.session || event.target.matches("input, textarea, select, [contenteditable]")) return;
    event.preventDefault();
    search.focus();
  });
  search.addEventListener("input", () => {
    state.query = search.value;
    searchClear.hidden = !search.value;
    if (directGame) {
      const index = new URL(Retro.file("index.html"));
      index.searchParams.set("q", state.query);
      location.href = index.href;
    } else if (route().id) location.hash = listHash();
    else renderGrid();
  });
  searchClear.addEventListener("click", () => {
    search.value = "";
    search.dispatchEvent(new Event("input"));
    search.focus();
  });
  $("favorites").addEventListener("click", () => { location.hash = listHash(state.platform, !state.favorites); });
  $("catalog-title").tabIndex = -1;
  window.addEventListener("hashchange", () => {
    if (panel.open) panel.close();
    render();
  });
  for (const event of ["online", "offline"]) {
    window.addEventListener(event, async () => {
      if (!isServed || player.session) return;
      await loading;
      if (!player.session) refresh();
    });
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !player.session && Date.now() - state.refresh > 120000) refresh();
  });

  Retro.installNavigation({
    back,
    enabled: () => !player.session,
    gamepadTesting: () => Boolean(activeGamepadCheck()),
    root: () => panel.open ? panel : document,
    onDirection: direction => {
      if (!panel.open || !moveGallery || !["left", "right"].includes(direction)) return false;
      moveGallery(direction === "left" ? -1 : 1);
      return true;
    },
    initialFocus: () => panel.open ? null : route().id
      ? $("detail").querySelector("[data-action='play']") ?? $("detail").querySelector(".favorite-action")
      : $("grid").firstElementChild ?? catalogStatus,
    onGamepadChange: pad => {
      $("gamepad-hints").hidden = !pad;
      $("keyboard-hints").hidden = Boolean(pad);
      if (!pad) return;
      const labels = Retro.gamepadButtonLabels(pad);
      const [confirm, cancel] = Retro.gamepadNavigationButtons(pad);
      $("pad-prev").textContent = labels[4] ?? "№5";
      $("pad-next").textContent = labels[5] ?? "№6";
      $("pad-confirm").textContent = labels[confirm] ?? `№${confirm + 1}`;
      $("pad-back").textContent = labels[cancel] ?? `№${cancel + 1}`;
    },
    changePlatform: step => {
      if (route().id || panel.open) return;
      const platforms = ["all", ...(state.catalog?.platforms ?? []).map(item => item.id)];
      const current = platforms.indexOf(state.platform);
      const next = platforms[(current + step + platforms.length) % platforms.length];
      location.hash = listHash(next);
    },
  });

  (async () => {
    const query = new URL(location.href).searchParams.get("q");
    if (query && !directGame) {
      search.value = state.query = query;
      searchClear.hidden = false;
      search.focus();
    }
    if (isServed) {
      try { state.prefs = store.prefs(await store.getSetting("catalog")); }
      catch (error) { notice(RetroLocale.t("localSettingsUnavailable", error.message)); }
    }
    if (route().id) {
      try {
        const saved = JSON.parse(sessionStorage.getItem("retro-return"));
        if (saved?.id === route().id && /^[a-z0-9._-]+$/.test(saved.platform)) {
          state.platform = saved.platform;
          state.favorites = saved.favorites === true;
          state.scroll = Number(saved.scroll) || 0;
          state.selected = saved.id;
          if (typeof saved.query === "string") {
            search.value = state.query = saved.query;
            searchClear.hidden = !saved.query;
          }
        }
      } catch {}
    }
    await refresh();
  })();
})();

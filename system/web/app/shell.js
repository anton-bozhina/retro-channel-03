"use strict";

(async () => {
  const root = new URL("../../../", document.currentScript.src);
  // Pages saved for offline play before this change may still have the old head.
  if (!document.querySelector("[data-library-styles]")) {
    document.documentElement.style.colorScheme = "dark";
    document.documentElement.style.backgroundColor = "#0e1418";
    const styles = document.createElement("link");
    styles.rel = "stylesheet";
    styles.href = new URL("system/web/app/interface.css", root).href;
    await new Promise(resolve => {
      styles.onload = styles.onerror = resolve;
      document.head.append(styles);
    });
  }
  const gameData = document.getElementById("game-data");
  if (gameData) window.RETRO_GAME_DOCUMENT = gameData.textContent;
  document.title = "Retro Channel 03";
  document.body.className = "library-page";
  document.body.innerHTML = `
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="#/" aria-label="Retro Channel 03 home">
        <img class="logo" src="./system/web/app/channel-03-mint-192.png" width="40" height="40" alt="">
        <span id="brand-title">Retro Channel 03</span>
      </a>
      <div class="search">
        <span class="search-icon" aria-hidden="true"></span>
        <label class="sr-only" for="search" data-i18n="searchGames">Search games</label>
        <input id="search" type="search" placeholder="Search games, genres, and tags" data-i18n-placeholder="searchPlaceholder">
        <button id="search-clear" type="button" aria-label="Clear search" data-i18n-label="clearSearch" hidden>×</button>
      </div>
      <div class="header-tools">
        <button class="status" id="catalog-status" type="button" aria-haspopup="dialog" aria-busy="true">
          <span aria-live="polite" data-i18n="connecting">Connecting…</span>
        </button>
        <button class="icon-button" id="settings" type="button" aria-label="Settings" title="Settings" data-i18n-label="settings" data-i18n-title="settings" aria-haspopup="dialog">
          <span class="settings-icon" aria-hidden="true"></span>
        </button>
      </div>
    </div>
  </header>
  <main id="main">
    <section id="catalog" aria-labelledby="catalog-title">
      <h1 id="catalog-title" class="sr-only" data-i18n="gameLibrary">Game library</h1>
      <div class="catalog-nav" id="toolbar" hidden>
        <nav id="platforms" class="platforms" aria-label="Platforms" data-i18n-label="platforms"></nav>
        <button id="favorites" class="favorites-tab" type="button" aria-pressed="false"><span class="action-icon icon-star" aria-hidden="true"></span><span data-i18n="favorites">Favorites</span></button>
      </div>
      <div id="catalog-list" class="scroll-content" tabindex="0" role="region" aria-label="Game list" data-i18n-label="gameList">
        <p id="result-count" class="catalog-feedback" hidden></p>
        <div id="grid" class="game-grid"></div>
        <details id="issues" hidden><summary data-i18n="catalogErrors">Catalog errors</summary><ul></ul></details>
      </div>
    </section>
    <section id="detail" hidden></section>
    <noscript>Enable JavaScript to open the game catalog.</noscript>
  </main>
  <footer class="library-footer">
    <div class="gamepad-hints" id="gamepad-hints" role="group" aria-label="Gamepad controls" data-i18n-label="gamepadNavigation" hidden>
      <div class="hint-group">
        <span><kbd>↑↓←→</kbd> <span data-i18n="navigate">Navigate</span></span>
        <span id="platform-hint" hidden><kbd id="pad-prev">LB</kbd><kbd id="pad-next">RB</kbd> <span data-i18n="sections">Sections</span></span>
      </div>
      <div class="hint-group">
        <span><kbd id="pad-confirm">A</kbd> <span data-i18n="select">Select</span></span>
        <span id="back-hint" hidden><kbd id="pad-back">B</kbd> <span data-i18n="back">Back</span></span>
      </div>
    </div>
    <div class="gamepad-hints keyboard-hints" id="keyboard-hints" role="group" aria-label="Keyboard controls" data-i18n-label="keyboardNavigation">
      <div class="hint-group">
        <span><kbd>/</kbd> <span data-i18n="search">Search</span></span>
        <span><kbd>↑↓←→</kbd> <span data-i18n="navigate">Navigate</span></span>
      </div>
      <div class="hint-group">
        <span><kbd>Enter</kbd> <span data-i18n="select">Select</span></span>
        <span id="keyboard-back-hint" hidden><kbd>Esc</kbd> <span data-i18n="back">Back</span></span>
      </div>
    </div>
    <button id="project-about" type="button" aria-haspopup="dialog" data-spatial-ignore data-project-name="Retro Channel 03">RETRO CH 03</button>
  </footer>
  <template id="project-info">
    <div class="project-info">
      <p class="muted" data-i18n="projectDescription">A local retro game library with in-browser play.</p>
      <div class="project-details">
        <span><span class="muted" data-i18n="projectVersion">Project version</span> <strong>0.1.0</strong></span>
        <a class="button" href="https://github.com/anton-bozhina/retro-channel-03" data-i18n="viewRepository" target="_blank" rel="noopener noreferrer">Open repository</a>
      </div>
      <section class="project-credits">
        <h3 data-i18n="projectDependencies">Libraries</h3>
        <ul role="list">
          <li><a href="https://github.com/EmulatorJS/EmulatorJS/tree/v4.2.3" target="_blank" rel="noopener noreferrer">EmulatorJS 4.2.3</a><a href="https://github.com/EmulatorJS/EmulatorJS/blob/v4.2.3/LICENSE" target="_blank" rel="noopener noreferrer">GPL-3.0</a></li>
          <li><a href="https://github.com/argyleink/open-props" target="_blank" rel="noopener noreferrer">Open Props</a><a href="./system/web/vendor/open-props/LICENSE">MIT</a></li>
        </ul>
      </section>
    </div>
  </template>
  <dialog id="panel" class="app-dialog" aria-label="Library" data-i18n-label="library"></dialog>
  <dialog id="session" aria-modal="true" aria-label="Game session" data-i18n-label="gameSession"></dialog>
  <div id="notice" role="status" hidden></div>
`;
  for (const node of document.body.querySelectorAll('[href^="./"], [src^="./"]')) {
    const attribute = node.hasAttribute("href") ? "href" : "src";
    node.setAttribute(attribute, new URL(node.getAttribute(attribute), root).href);
  }
  const credits = document.getElementById("project-info").content;
  for (const link of credits.querySelectorAll('[href^="./"]')) link.href = new URL(link.getAttribute("href"), root).href;
  for (const [rel, path] of [
    ["icon", "system/web/app/channel-03-mint-192.png"],
    ["apple-touch-icon", "system/web/app/channel-03-mint-192.png"],
    ["manifest", "system/web/manifest.webmanifest"],
  ]) {
    if (document.head.querySelector(`link[rel="${rel}"]`)) continue;
    const link = document.createElement("link");
    link.rel = rel;
    link.href = new URL(path, root).href;
    document.head.append(link);
  }
  if (document.querySelector("script[data-library-app]")) return;
  // Standalone game pages use the shell to load the common application scripts.
  for (const path of [
    "system/web/site-config.js",
    "local/config.js",
    "system/web/app/modules/config.js",
    "system/web/locale/ru.js",
    "system/web/locale/en.js",
    "system/web/locale/i18n.js",
    "system/web/app/modules/schemas.js",
    "system/web/app/modules/model.js",
    "system/web/app/modules/catalog.js",
    "system/web/app/modules/ui.js",
    "system/web/app/modules/input.js",
    "system/web/app/modules/save-store.js",
    "system/web/app/modules/offline.js",
    "system/web/app/modules/session.js",
    "system/web/app/app.js",
  ]) {
    const script = document.createElement("script");
    script.async = false;
    script.src = new URL(path, root).href;
    document.head.append(script);
  }
})();

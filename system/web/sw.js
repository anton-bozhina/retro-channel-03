"use strict";

const shell = "retro-shell-112";
const gamePrefix = "retro-game-1-";
const root = new URL(self.registration.scope);
const url = path => new URL(path, root).href;
const marker = url("offline-game.json");
const optionalFiles = [url("local/config.js"), url("local/catalog.js")];
const shellFiles = [
  "player.html", "site-config.js", "manifest.webmanifest",
  "locale/ru.js", "locale/en.js", "locale/i18n.js",
  "app/app.css", "app/app.js", "app/shell.js", "app/player.js", "app/channel-03-mint-192.png", "app/channel-03-mint-512.png",
  "app/interface.css", "app/controls.css", "vendor/open-props/sizes.min.css",
  ...["config", "schemas", "model", "catalog", "ui", "input", "save-store", "offline", "session", "emulator"]
    .map(module => "app/modules/" + module + ".js"),
].map(path => url("system/web/" + path)).concat(url(""), url("index.html"));
const shellSet = new Set([...shellFiles, ...optionalFiles]);

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(shell);
    await cache.addAll(shellFiles.map(path => new Request(path, { cache: "reload" })));
    await Promise.allSettled(optionalFiles.map(path => cache.add(new Request(path, { cache: "reload" }))));
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("retro-shell-") && name !== shell) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

async function committedResponse(request) {
  for (const name of await caches.keys()) {
    if (!name.startsWith(gamePrefix)) continue;
    const cache = await caches.open(name);
    if (!await cache.match(marker)) continue;
    const response = await cache.match(request.url);
    if (response) return response;
  }
}

async function respond(request, cacheKey) {
  const isShell = shellSet.has(cacheKey);
  const isHead = request.method === "HEAD";
  const networkError = async error => {
    const stored = isShell ? await (await caches.open(shell)).match(cacheKey) : await committedResponse(request);
    if (!stored) throw error;
    return isHead ? new Response(null, { status: stored.status, headers: stored.headers }) : stored;
  };

  try {
    const response = await fetch(request);
    if (optionalFiles.includes(cacheKey) && !isHead) {
      if (response.ok) await caches.open(shell).then(cache => cache.put(cacheKey, response.clone())).catch(() => {});
      else if (response.status === 404) await caches.open(shell).then(cache => cache.delete(cacheKey)).catch(() => {});
    }
    return response;
  } catch (error) {
    return networkError(error);
  }
}

self.addEventListener("fetch", event => {
  const { request } = event;
  if (!["GET", "HEAD"].includes(request.method) || !request.url.startsWith(root.href) ||
      request.headers.has("Range") ||
      request.headers.has("X-Retro-Refresh")) return;
  const target = new URL(request.url);
  target.hash = "";
  const cacheKey = target.href;
  if (shellSet.has(cacheKey) || target.pathname.startsWith(new URL("library/", root).pathname) ||
      target.pathname.startsWith(new URL("bios/", root).pathname) ||
      target.pathname.startsWith(new URL("emulators/", root).pathname)) event.respondWith(respond(request, cacheKey));
});

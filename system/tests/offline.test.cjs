"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const code = fs.readFileSync(path.join(__dirname, "../web/app/modules/offline.js"), "utf8");

function setup(protocol, isSecureContext) {
  const registered = [];
  const Retro = { file: name => name };
  vm.runInNewContext(code, {
    Retro,
    location: { protocol },
    window: { isSecureContext, caches: {} },
    navigator: { serviceWorker: { register: script => { registered.push(script); } } },
  });
  return { offline: Retro.Offline, registered };
}

test("file catalogs skip service worker registration even if the browser exposes the API", async () => {
  const { offline, registered } = setup("file:", true);
  const config = { offline: { enabled: true } };
  assert.equal(offline.available(config), false);
  await offline.init(config);
  assert.deepEqual(registered, []);
});

test("HTTPS and trustworthy localhost HTTP still register the offline worker", async () => {
  const config = { offline: { enabled: true } };
  for (const protocol of ["http:", "https:"]) {
    const { offline, registered } = setup(protocol, true);
    await offline.init(config);
    assert.deepEqual(registered, ["sw.js"]);
  }
  const { offline, registered } = setup("http:", false);
  await offline.init(config);
  assert.deepEqual(registered, []);
});

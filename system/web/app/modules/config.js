"use strict";

(() => {
  const defaults = window.RETRO_SITE_DEFAULTS;
  const overrides = window.RETRO_SITE_OVERRIDES ?? {};
  const config = { ...defaults, ...overrides };
  for (const key of ["catalog", "images", "offline", "player"]) {
    if (overrides[key] === undefined) continue;
    const value = overrides[key];
    if (value && typeof value === "object" && !Array.isArray(value)) config[key] = { ...defaults[key], ...value };
  }
  window.RETRO_SITE_CONFIG = config;
})();

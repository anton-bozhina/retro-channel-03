"use strict";

window.Retro = (() => {
  const cores = Object.freeze({
    nes: "fceumm", snes: "snes9x", megadrive: "genesis_plus_gx",
    gb: "gambatte", gbc: "gambatte", gba: "mgba", psx: "pcsx_rearmed", dos: "dosbox_pure",
  });
  const imageSlots = ["cover", "screenshot-01", "screenshot-02", "screenshot-03"];
  const extensions = ["png", "jpg", "jpeg", "webp"];
  const site = new URL("../../../../", document.currentScript.src);
  const pathSchema = RetroSchemas.game.properties.content.properties.entry;
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function validate(value, schema, field = "$") {
    const fail = reason => { throw new Error(`${field}: ${reason}`); };
    if ("const" in schema && !equal(value, schema.const)) fail(RetroLocale.t("expectedValue", JSON.stringify(schema.const)));
    if (schema.enum && !schema.enum.includes(value)) fail(RetroLocale.t("allowedValues", schema.enum.join(", ")));
    switch (schema.type) {
      case "object":
        if (!value || typeof value !== "object" || Array.isArray(value)) fail(RetroLocale.t("expectedObject"));
        for (const key of schema.required) {
          if (!Object.hasOwn(value, key)) fail(RetroLocale.t("missingField", key));
        }
        for (const [key, item] of Object.entries(value)) {
          if (!Object.hasOwn(schema.properties, key)) fail(RetroLocale.t("unknownField", key));
          validate(item, schema.properties[key], `${field}.${key}`);
        }
        break;
      case "array":
        if (!Array.isArray(value)) fail(RetroLocale.t("expectedArray"));
        if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? Infinity)) fail(RetroLocale.t("invalidItemCount"));
        if (schema.uniqueItems && new Set(value.map(item => JSON.stringify(item))).size !== value.length) fail(RetroLocale.t("duplicateItems"));
        value.forEach((item, i) => validate(item, schema.items, `${field}[${i}]`));
        break;
      case "string": {
        if (typeof value !== "string") fail(RetroLocale.t("expectedString"));
        const size = [...value].length;
        if (size < (schema.minLength ?? 0) || size > (schema.maxLength ?? Infinity)) fail(RetroLocale.t("invalidStringLength"));
        if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) fail(RetroLocale.t("invalidStringFormat"));
        break;
      }
      case "integer":
      case "number":
        if (typeof value !== "number" || !Number.isFinite(value) || (schema.type === "integer" && !Number.isInteger(value))) fail(RetroLocale.t("expectedNumber"));
        if (value < schema.minimum || value > schema.maximum) fail(RetroLocale.t("numberOutOfRange"));
        break;
      case "boolean":
        if (typeof value !== "boolean") fail(RetroLocale.t("expectedBoolean"));
        break;
    }
    return value;
  }

  function encoded(path) {
    validate(path, pathSchema);
    return path.split("/").map(part => encodeURIComponent(part).replace(/[!'()*]/g,
      character => "%" + character.charCodeAt(0).toString(16).toUpperCase())).join("/");
  }

  function file(path) {
    return new URL(encoded(path), site).href;
  }

  function contentFiles(content) {
    const files = content.files ?? [content.entry];
    if (content.kind === "disc-set" && (!content.files || files.length < 2)) {
      throw new Error(RetroLocale.t("discFilesMissing"));
    }
    if (!files.includes(content.entry)) throw new Error(RetroLocale.t("entryNotInFiles"));
    return files;
  }

  function contentPaths(content) {
    return [...new Set([...contentFiles(content), content.download, content.browserBundle].filter(Boolean))];
  }

  function contentURL(entry, name) {
    return file(`library/${entry.folder}/${name}`);
  }

  function emulation(platform, game) {
    const base = platform.emulation ?? {};
    const overrides = game?.emulation ?? {};
    const emu = { ...base, ...overrides, options: { ...base.options, ...overrides.options } };
    if (emu.controller && platform.id !== "psx") throw new Error(RetroLocale.t("ps1ControllerOnly"));
    if (!emu.enabled) return { ...emu, enabled: false, reason: emu.reason ?? RetroLocale.t("launchNotConfigured") };
    if (emu.adapter !== "emulatorjs" || !Object.hasOwn(cores, platform.id) || cores[platform.id] !== emu.core) {
      throw new Error(RetroLocale.t("corePlatformMismatch"));
    }
    if (game) {
      const content = game.content;
      if ((platform.id === "dos") !== (content.kind === "dos")) throw new Error(RetroLocale.t("dosContentRequired"));
      if (content.kind === "disc-set" && platform.id !== "psx") throw new Error(RetroLocale.t("discSetPs1Only"));
      if (content.kind === "dos" && !/\.(zip|dosz)$/i.test(content.browserBundle ?? content.entry)) {
        throw new Error(RetroLocale.t("dosArchiveRequired"));
      }
    }
    return emu;
  }

  function makeEntry(game, platform, folder, available, images) {
    const paths = contentPaths(game.content);
    if (folder.split("/").length !== 2 || folder.split("/")[0] !== platform.id) throw new Error(RetroLocale.t("gameFolderMismatch"));
    for (const [slot, name] of Object.entries(images)) {
      encoded(name);
      if (!imageSlots.includes(slot) || !extensions.includes(name.match(/\.([a-z]+)$/i)?.[1].toLowerCase())) {
        throw new Error(RetroLocale.t("invalidImageName"));
      }
    }
    return { game, platform, folder, available: paths.filter(path => available.includes(path)), images,
      emu: emulation(platform, game) };
  }

  function putUnique(entries, entry) {
    if (entries.some(item => item.game.id === entry.game.id)) throw new Error(RetroLocale.t("duplicateId", entry.game.id));
    entries.push(entry);
  }

  const emulatorPath = config => `emulators/emulatorjs/${config.player.emulatorVersion}/data/`;

  return { validate, encoded, file, site, extensions, imageSlots, contentFiles, contentPaths, emulatorPath,
    contentURL, emulation, makeEntry, putUnique };
})();

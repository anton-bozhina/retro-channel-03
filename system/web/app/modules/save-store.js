"use strict";

Retro.SaveStore = (() => {
  const limit = 64 * 1024 * 1024;
  const backupLimit = 128 * 1024 * 1024;
  const backupRecordLimit = 5000;
  const dbName = "retro-library";
  let opening;

  function database() {
    if (!window.indexedDB) return Promise.reject(new Error(RetroLocale.t("indexedDbUnavailable")));
    if (!opening) opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("progress", { keyPath: "key" });
        request.result.createObjectStore("settings");
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error(RetroLocale.t("storageBlocked")));
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          opening = null;
        };
        resolve(request.result);
      };
    }).catch(error => {
      opening = null;
      throw error;
    });
    return opening;
  }

  async function transaction(stores, mode, operation) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      let result;
      let failure;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure ?? tx.error ?? new Error(RetroLocale.t("storageAborted")));
      const setResult = value => { result = value; };
      const abort = error => { failure = error; tx.abort(); };
      try {
        operation(tx, setResult, abort);
      } catch (error) {
        abort(error);
      }
    });
  }

  function key(profile, kind) {
    return JSON.stringify([profile.gameId, profile.core, profile.runtime, profile.content, kind, "main"]);
  }

  function validateRecord(record) {
    const { profile, kind, files } = record ?? {};
    if (!profile || !/^[a-z0-9][a-z0-9._-]{0,127}$/.test(profile.gameId) ||
        !["save", "state"].includes(kind) || typeof profile.core !== "string" ||
        !/^[a-z0-9_]{2,60}$/.test(profile.core) ||
        typeof profile.runtime !== "string" || profile.runtime.length > 100 ||
        typeof profile.content !== "string" || profile.content.length > 200 ||
        !Array.isArray(files) || !files.length || files.length > 32) throw new Error(RetroLocale.t("invalidSaveMetadata"));
    let total = 0;
    const names = new Set();
    for (const file of files) {
      Retro.encoded(file.path);
      if (names.has(file.path) || !(file.data instanceof Uint8Array) || !file.data.length) throw new Error(RetroLocale.t("invalidSaveFile"));
      names.add(file.path);
      total += file.data.byteLength;
    }
    if (total > limit) throw new Error(RetroLocale.t("saveLimit64"));
    if (kind === "state" && (files.length !== 1 || files[0].path !== "state.bin")) throw new Error(RetroLocale.t("invalidStateFile"));
    return record;
  }

  function get(profile, kind) {
    return transaction("progress", "readonly", (tx, result) => {
      const request = tx.objectStore("progress").get(key(profile, kind));
      request.onsuccess = () => result(request.result);
    });
  }

  function isLegacyState(record) {
    return record.kind === "state" && /^(?:etag:)?[a-f0-9]{64}$/i.test(record.profile.content);
  }

  function isLegacySave(record) {
    return record.kind === "save" && record.profile.content === "game-id" &&
      /^emulatorjs-\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?-legacy(?:-thread)?$/.test(record.profile.runtime);
  }

  function saveProfile(profile) {
    return { ...profile, runtime: "emulatorjs-save" };
  }

  function getSave(profile) {
    return getOrMigrate(profile, "save", [profile.gameId, profile.core], isLegacySave);
  }

  function getState(profile) {
    return getOrMigrate(profile, "state", [profile.gameId, profile.core, profile.runtime], isLegacyState);
  }

  function getOrMigrate(profile, kind, scope, isLegacy) {
    return transaction("progress", "readwrite", (tx, result) => {
      const store = tx.objectStore("progress");
      const id = key(profile, kind);
      const request = store.get(id);
      request.onsuccess = () => {
        if (request.result) return result(request.result);
        // Only scan matching keys and keep legacy records in place.
        const prefix = JSON.stringify(scope).slice(0, -1) + ",";
        const scan = store.openCursor(IDBKeyRange.bound(prefix, prefix + "\uffff"));
        let newest;
        scan.onsuccess = () => {
          const cursor = scan.result;
          if (cursor) {
            const record = cursor.value;
            if (isLegacy(record) && (!newest || record.updatedAt > newest.updatedAt)) newest = record;
            cursor.continue();
          } else if (newest) {
            const migrated = { ...newest, key: id, profile };
            store.add(migrated);
            result(migrated);
          }
        };
      };
    });
  }

  function put(record, expected) {
    validateRecord(record);
    return transaction("progress", "readwrite", (tx, result, abort) => {
      const store = tx.objectStore("progress");
      const id = key(record.profile, record.kind);
      const request = store.get(id);
      request.onsuccess = () => {
        const current = request.result;
        if (expected !== undefined && (current?.revision ?? null) !== expected) {
          abort(new Error(RetroLocale.t("progressChangedElsewhere")));
          return;
        }
        const value = {
          ...record, key: id, revision: revision(), updatedAt: new Date().toISOString(),
          previous: current ? { files: current.files, updatedAt: current.updatedAt } : null,
        };
        store.put(value);
        result(value);
      };
    });
  }

  function revision() {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), value => value.toString(16).padStart(2, "0")).join("");
  }

  function getSetting(name) {
    return transaction("settings", "readonly", (tx, result) => {
      const request = tx.objectStore("settings").get(name);
      request.onsuccess = () => result(request.result);
    });
  }

  function setSetting(name, value) {
    return transaction("settings", "readwrite", tx => tx.objectStore("settings").put(value, name));
  }

  function editSetting(name, edit) {
    return transaction("settings", "readwrite", (tx, result, abort) => {
      const store = tx.objectStore("settings");
      const request = store.get(name);
      request.onsuccess = () => {
        try {
          const value = edit(request.result);
          store.put(value, name);
          result(value);
        } catch (error) {
          abort(error);
        }
      };
    });
  }

  function fromBase64(value) {
    if (typeof value !== "string" || value.length > Math.ceil(limit * 4 / 3) + 4) throw new Error(RetroLocale.t("invalidFileSize"));
    return Uint8Array.from(atob(value), character => character.charCodeAt(0));
  }

  function toBase64(bytes) {
    const chunks = [];
    for (let i = 0; i < bytes.length; i += 24 * 1024) {
      chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24 * 1024))));
    }
    return chunks.join("");
  }

  function serialize(record) {
    const pack = files => files.map(({ path, data }) => ({ path, base64: toBase64(data) }));
    return { profile: record.profile, kind: record.kind, files: pack(record.files), updatedAt: record.updatedAt,
      previous: record.previous && { files: pack(record.previous.files) } };
  }

  function deserialize(raw) {
    const unpack = files => {
      if (!Array.isArray(files) || files.length > 32) throw new Error(RetroLocale.t("corruptFileList"));
      return files.map(file => ({ path: file.path, data: fromBase64(file.base64) }));
    };
    const result = validateRecord({ profile: raw.profile, kind: raw.kind, files: unpack(raw.files) });
    if (typeof raw.updatedAt === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(raw.updatedAt)) {
      result.updatedAt = raw.updatedAt;
    }
    if (raw.previous) {
      result.previous = { files: unpack(raw.previous.files) };
      validateRecord({ ...result, files: result.previous.files });
    }
    return result;
  }

  function prefs(raw) {
    const ids = /^[a-z0-9][a-z0-9._-]{0,127}$/;
    const favorites = Array.isArray(raw?.favorites)
      ? [...new Set(raw.favorites.filter(id => typeof id === "string" && ids.test(id)))] : [];
    const history = Object.fromEntries(Object.entries(raw?.history ?? {})
      .filter(([id, time]) => ids.test(id) && Number.isFinite(time) && time >= 0));
    const sort = ["title", "year", "recent"].includes(raw?.sort) ? raw.sort : "title";
    return { favorites, history, sort };
  }

  async function exportAll() {
    const data = await transaction(["progress", "settings"], "readonly", (tx, result) => {
      const saves = tx.objectStore("progress").getAll();
      const settings = tx.objectStore("settings").get("catalog");
      settings.onsuccess = () => result({ records: saves.result, preferences: prefs(settings.result) });
    });
    if (data.records.length > backupRecordLimit) throw new Error(RetroLocale.t("backupRecordLimit"));
    const backup = JSON.stringify({ format: "retro-library-backup", schemaVersion: 1, ...data,
      records: data.records.map(serialize) });
    if (new Blob([backup]).size > backupLimit) throw new Error(RetroLocale.t("backupLimit128"));
    return backup;
  }

  async function importAll(file) {
    if (!file || file.size > backupLimit) throw new Error(RetroLocale.t("backupLimit128"));
    const data = JSON.parse(await file.text());
    if (data?.format !== "retro-library-backup" || data.schemaVersion !== 1 ||
        !Array.isArray(data.records) || data.records.length > backupRecordLimit) throw new Error(RetroLocale.t("unknownBackupFormat"));
    const records = data.records.map(deserialize);
    const byId = new Map(records.map(record => [key(record.profile, record.kind), record]));
    if (byId.size !== records.length) throw new Error(RetroLocale.t("duplicateBackupRecords"));
    const migrated = new Map();
    for (const record of records.filter(isLegacySave)) {
      const profile = saveProfile(record.profile);
      const id = key(profile, record.kind);
      const previous = migrated.get(id);
      if (!byId.has(id) && (!previous || (record.updatedAt ?? "") > (previous.updatedAt ?? ""))) {
        migrated.set(id, { ...record, profile });
      }
    }
    const incoming = prefs(data.preferences);

    await transaction(["progress", "settings"], "readwrite", tx => {
      const store = tx.objectStore("progress");
      for (const [id, record] of [...byId, ...migrated]) {
        const request = store.get(id);
        request.onsuccess = () => {
          const current = request.result;
          store.put({ ...record, key: id, revision: revision(), updatedAt: record.updatedAt ?? new Date().toISOString(),
            previous: current ? { files: current.files, updatedAt: current.updatedAt } : record.previous ?? null });
        };
      }
      const settings = tx.objectStore("settings");
      const request = settings.get("catalog");
      request.onsuccess = () => {
        const current = prefs(request.result);
        const history = { ...current.history };
        for (const [id, time] of Object.entries(incoming.history)) history[id] = Math.max(history[id] ?? 0, time);
        settings.put({ ...incoming, favorites: [...new Set([...current.favorites, ...incoming.favorites])], history }, "catalog");
      };
    });
    return records.length;
  }

  return { limit, get, getSave, getState, saveProfile, isLegacySave, isLegacyState, put, getSetting, setSetting, editSetting,
    serialize, deserialize, prefs, exportAll, importAll };
})();

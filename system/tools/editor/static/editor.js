"use strict";

const byId = id => document.getElementById(id);
const shots = ["screenshot-01", "screenshot-02", "screenshot-03"];
const platforms = { nes: "NES", snes: "SNES", psx: "PlayStation", megadrive: "Mega Drive",
  gb: "Game Boy", gbc: "Game Boy Color", gba: "Game Boy Advance", dos: "DOS", dreamcast: "Dreamcast" };
const visible = slot => slot === "cover" ? "Обложка" : `Скриншот ${Number(slot.slice(-2))}`;
let games = [];
let current;
let token;
let providerKeys = {};
let picked = {};
let overview = "";
let coverOptions = [];
let shotOptions = [];
let busy = false;
let coverRequest = 0;
let uploadSlot;
let launchboxId;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function setStatus(text = "", failed = false) {
  byId("status").textContent = text;
  byId("status").classList.toggle("error", failed);
}

async function request(url, data) {
  const response = await fetch(url, data === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Retro-Editor": token },
    body: JSON.stringify(data),
  });
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("Редактор недоступен. Проверь, запущен ли он в терминале.");
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

async function work(message, action) {
  if (busy) return;
  busy = true;
  byId("workspace").inert = true;
  byId("settings").disabled = true;
  setStatus(message);
  try {
    await action();
    if (byId("status").textContent === message) setStatus();
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    busy = false;
    byId("workspace").inert = false;
    byId("settings").disabled = false;
  }
}

function filtered() {
  const query = byId("filter").value.trim().toLocaleLowerCase();
  const platform = byId("platform").value;
  return games.filter(game => (!platform || game.platform === platform)
    && game.title.toLocaleLowerCase().includes(query)
    && (!byId("incomplete").checked || !game.description.trim() || !game.images.cover
      || !shots.some(slot => game.images[slot])));
}

function setQueue() {
  const list = filtered();
  byId("count").textContent = `${list.length} из ${games.length}`;
  byId("queue").replaceChildren(...list.map(game => {
    const item = element("li");
    const button = element("button", game.title);
    button.type = "button";
    if (game.id === current?.id) button.setAttribute("aria-current", "true");
    button.addEventListener("click", () => {
      if (game.id !== current?.id && mayLeave()) show(game);
    });
    item.append(button);
    return item;
  }));
}

function dirty() {
  return current && (Object.keys(picked).length > 0 || byId("description").value !== current.description
    || byId("format").value !== current.descriptionFormat || !!launchboxId);
}

function mayLeave() {
  return !dirty() || window.confirm("Отбросить несохранённые изменения этой игры?");
}

function show(game) {
  if (current?.id === game?.id && game) return;
  current = game;
  coverRequest++;
  launchboxId = undefined;
  picked = {};
  coverOptions = [];
  shotOptions = [];
  overview = "";
  byId("game").hidden = !game;
  byId("empty").hidden = !!game;
  setQueue();
  if (!game) return;
  byId("game-meta").textContent = [platforms[game.platform] || game.platform, game.year].filter(Boolean).join(" · ");
  byId("title").textContent = game.title;
  byId("query").value = game.title;
  byId("launchbox-query").value = game.title;
  const query = [game.title, platforms[game.platform] || game.platform, "gameplay screenshot"].join(" ");
  byId("image-search").href = "https://www.google.com/search?" + new URLSearchParams({ tbm: "isch", q: query });
  byId("description").value = game.description;
  byId("format").value = game.descriptionFormat;
  byId("source").hidden = true;
  byId("source").open = false;
  byId("use-overview").hidden = true;
  byId("launchbox-results").hidden = true;
  byId("database-id").value = "";
  byId("slot").value = shots.find(slot => !game.images[slot]) || shots[0];
  for (const id of ["matches", "covers", "screenshots", "launchbox-matches"]) byId(id).replaceChildren();
  renderCurrent();
  setStatus(game.warnings.join(" · "), game.warnings.length > 0);
  searchCovers();
}

function image(url, alt) {
  const img = element("img");
  img.alt = alt;
  img.loading = "lazy";
  img.src = url;
  return img;
}

function proposed(slot, url, preview = url) {
  picked[slot] = { url, preview };
  renderCurrent();
  renderCovers();
  renderShots();
}

function renderCurrent() {
  function card(slot) {
    const draft = picked[slot];
    const tile = element("div", "", slot === "cover" ? "preview cover-preview" : "preview");
    const src = draft ? draft.preview : current.images[slot];
    tile.append(src ? image(src, visible(slot)) : element("div", "Пусто", "placeholder"));
    const caption = element("div", "", "preview-caption");
    caption.append(element("span", draft ? `${visible(slot)} · ${src ? "выбрано" : "убрано"}` : visible(slot)));
    const choose = element("button", "Выбрать файл");
    choose.type = "button";
    choose.setAttribute("aria-label", `${visible(slot)} — выбрать файл`);
    choose.onclick = () => {
      uploadSlot = slot;
      byId("image-file").click();
    };
    caption.append(choose);
    if (src) {
      const remove = element("button", "Убрать");
      remove.type = "button";
      remove.setAttribute("aria-label", `${visible(slot)} — убрать`);
      remove.onclick = () => proposed(slot, null);
      caption.append(remove);
    }
    if (draft) {
      const undo = element("button", "Отменить");
      undo.type = "button";
      undo.onclick = () => {
        delete picked[slot];
        renderCurrent();
        renderCovers();
        renderShots();
      };
      caption.append(undo);
    }
    tile.append(caption);
    return tile;
  }
  byId("current-cover").replaceChildren(card("cover"));
  byId("current-shots").replaceChildren(...shots.map(card));
}

function renderCovers() {
  byId("covers").replaceChildren(...coverOptions.map(({ url, preview, width, height }) => {
    const label = `${width} × ${height}`;
    const button = element("button", "", "choice");
    button.type = "button";
    button.setAttribute("aria-pressed", String(picked.cover?.url === url));
    button.append(image(preview, `Обложка ${label}`), element("span", label));
    button.onclick = () => proposed("cover", url, preview);
    return button;
  }));
}

function renderShots() {
  byId("slot-label").hidden = !shotOptions.length;
  byId("screenshots").replaceChildren(...shotOptions.map((url, index) => {
    const button = element("button", "", "choice");
    button.type = "button";
    const chosenSlot = shots.find(slot => picked[slot]?.url === url);
    button.setAttribute("aria-pressed", String(!!chosenSlot));
    button.append(image(url, `Игровой кадр ${index + 1}`), element("span", chosenSlot ? visible(chosenSlot) : "Выбрать"));
    button.onclick = () => {
      if (chosenSlot && chosenSlot !== byId("slot").value) delete picked[chosenSlot];
      proposed(byId("slot").value, url);
      const next = shots.find(slot => !picked[slot] && !current.images[slot]);
      if (next) byId("slot").value = next;
    };
    return button;
  }));
}

function matchButtons(target, matches, onSelect) {
  byId(target).replaceChildren(...matches.map(({ title, year, id }) => {
    const button = element("button", [title, year].filter(Boolean).join(" · "));
    button.type = "button";
    button.onclick = () => onSelect(id);
    return button;
  }));
}

function loadLaunchBox(databaseId, query) {
  byId("launchbox-results").hidden = false;
  work("Читаем LaunchBox. При первом поиске может понадобиться скачать архив…", async () => {
    const result = await request("/api/launchbox", { id: current.id, databaseId, query });
    byId("launchbox-matches").replaceChildren();
    overview = result.description || "";
    byId("source").hidden = !overview;
    byId("overview").textContent = overview;
    byId("use-overview").hidden = !overview;
    shotOptions = result.screenshots || [];
    renderShots();
    if (result.matches?.length) {
      matchButtons("launchbox-matches", result.matches, loadLaunchBox);
      setStatus("Найдено несколько совпадений. Выбери нужную игру.");
    } else if (!result.title) {
      setStatus("Совпадений в LaunchBox нет. Попробуй другое название или поиск картинок.");
    } else {
      if (!byId("description").value.trim() && overview) {
        byId("description").value = overview;
        byId("format").value = "text";
      }
      launchboxId = Object.keys(result.fields).length ? result.databaseId : undefined;
      setStatus(`LaunchBox · ${result.title} · кадров: ${shotOptions.length}. ${shotOptions.length < 3 ? "Другие кадры можно найти по названию и добавить из файлов." : ""}`.trim());
    }
  });
}

function advance(nextGame) {
  show(nextGame);
  if (nextGame) byId("queue").querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
}

function following() {
  const options = filtered();
  const index = games.indexOf(current);
  return options.find(game => games.indexOf(game) > index);
}

async function loadCovers(id) {
  const ticket = ++coverRequest;
  const status = byId("cover-status");
  status.textContent = "Загружаем варианты обложки…";
  try {
    const result = await request("/api/covers", { id });
    if (ticket !== coverRequest) return;
    coverOptions = result;
    renderCovers();
    status.textContent = result.length ? `Обложек: ${result.length}` : "Для этой записи обложек нет.";
  } catch (error) {
    if (ticket === coverRequest) status.textContent = error.message;
  }
}

async function searchCovers() {
  const ticket = ++coverRequest;
  const status = byId("cover-status");
  if (!providerKeys.grid) {
    status.textContent = "Автопоиск запустится после добавления ключа SteamGridDB в «Источниках».";
    return;
  }
  const query = byId("query").value.trim();
  status.textContent = "Ищем обложки в SteamGridDB…";
  coverOptions = [];
  renderCovers();
  byId("matches").replaceChildren();
  try {
    const matches = await request("/api/search", { query });
    if (ticket !== coverRequest) return;
    matchButtons("matches", matches, loadCovers);
    const key = value => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    const exact = matches.filter(item => key(item.title) === key(query));
    const sameYear = exact.filter(item => current.year && item.year === current.year);
    const match = sameYear.length === 1 ? sameYear[0] : exact.length === 1 ? exact[0] : null;
    if (match) return loadCovers(match.id);
    status.textContent = matches.length ? "Выбери нужную игру." : "Совпадений нет. Попробуй другое название.";
  } catch (error) {
    if (ticket === coverRequest) status.textContent = error.message;
  }
}

byId("cover-search").addEventListener("submit", event => {
  event.preventDefault();
  if (!providerKeys.grid) return openSettings();
  searchCovers();
});

byId("image-file").onchange = event => {
  const input = event.target;
  const file = input.files[0];
  const slot = uploadSlot;
  input.value = "";
  if (!file) return;
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
    setStatus("Выбери PNG, JPG или WebP до 8 МБ.", true);
    return;
  }
  work("Читаем изображение…", async () => {
    const url = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Не удалось прочитать файл."));
      reader.readAsDataURL(file);
    });
    proposed(slot, url);
  });
};

byId("manual-translate").onclick = event => {
  const text = byId("description").value.trim();
  const params = new URLSearchParams({ sl: "auto", tl: "ru", op: "translate", text });
  if (params.toString().length > 6000) {
    params.delete("text");
    byId("description").select();
    setStatus("Описание слишком длинное для ссылки. Скопируй его и вставь в Google Переводчик.");
  }
  event.currentTarget.href = "https://translate.google.com/?" + params;
};

byId("translate").onclick = () => {
  const field = byId("description");
  if (!field.value.trim()) {
    setStatus("Сначала вставь английское описание или возьми его из LaunchBox.");
    field.focus();
    return;
  }
  const manual = () => {
    setStatus("Перевод в браузере недоступен. Нажми «Перевести в Google» и вставь результат обратно.");
  };
  if (!globalThis.Translator) {
    manual();
    field.select();
    return;
  }
  work("Переводим описание…", async () => {
    let translator;
    try {
      translator = await Translator.create({
        sourceLanguage: "en",
        targetLanguage: "ru",
        monitor(download) {
          download.addEventListener("downloadprogress", event => {
            const percent = Math.floor(event.loaded * 100);
            setStatus(percent < 100 ? `Браузер скачивает модель перевода · ${percent}%` : "Переводим описание…");
          });
        },
      });
      field.value = await translator.translate(field.value);
      setStatus("Перевод готов. Проверь текст перед сохранением.");
    } catch {
      manual();
    } finally {
      translator?.destroy();
    }
  });
};

byId("use-overview").onclick = () => {
  if (byId("description").value.trim() && !window.confirm("Заменить текст в поле описанием из LaunchBox?")) return;
  byId("description").value = overview;
  byId("format").value = "text";
};

byId("launchbox").onclick = () => loadLaunchBox();
byId("launchbox-search").onsubmit = event => {
  event.preventDefault();
  loadLaunchBox(undefined, byId("launchbox-query").value);
};
byId("launchbox-id").onsubmit = event => {
  event.preventDefault();
  loadLaunchBox(Number(byId("database-id").value));
};
byId("skip").onclick = () => advance(following());
byId("save").onclick = () => {
  const next = following();
  if (!dirty()) return advance(next);
  work("Скачиваем выбранное и сохраняем карточку…", async () => {
    const body = { id: current.id, revision: current.revision,
      images: Object.fromEntries(Object.entries(picked).map(([slot, { url }]) => [slot, url])) };
    if (launchboxId) body.launchboxId = launchboxId;
    if (byId("description").value !== current.description || byId("format").value !== current.descriptionFormat) {
      body.description = byId("description").value;
      body.descriptionFormat = byId("format").value;
    }
    const saved = await request("/api/save", body);
    games[games.findIndex(game => game.id === saved.id)] = saved;
    advance(next);
    if (!next?.warnings.length) setStatus(`Сохранено · ${saved.title}`);
  });
};

for (const id of ["filter", "platform", "incomplete"]) {
  byId(id).addEventListener("input", () => {
    setQueue();
    const list = filtered();
    if (!list.some(game => game.id === current?.id) && !dirty()) show(list[0]);
  });
}

const dialog = byId("sources");
function openSettings() {
  byId("key-error").textContent = "";
  const input = byId("grid-key");
  input.value = "";
  input.placeholder = providerKeys.grid ? "Ключ уже задан" : "";
  dialog.showModal();
}
byId("settings").onclick = openSettings;
byId("close-settings").onclick = () => dialog.close();
byId("keys").onsubmit = async event => {
  event.preventDefault();
  const value = byId("grid-key").value.trim();
  const submit = byId("keys").querySelector('button[type="submit"]');
  submit.disabled = true;
  try {
    providerKeys = await request("/api/keys", value ? { grid: value } : {});
    dialog.close();
    if (value && current) searchCovers();
  } catch (error) {
    byId("key-error").textContent = error.message;
  } finally {
    submit.disabled = false;
  }
};
window.addEventListener("beforeunload", event => {
  if (dirty() || busy) event.preventDefault();
});

work("Читаем карточки…", async () => {
  const result = await request("/api/queue");
  ({ games, token, keys: providerKeys } = result);
  for (const id of new Set(games.map(game => game.platform))) {
    byId("platform").add(new Option(platforms[id] || id, id));
  }
  show(games[0]);
  if (result.warnings.length) setStatus(result.warnings.join(" · "), true);
});

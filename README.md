# Retro Channel 03

<img src="system/web/app/channel-03-mint-192.png" alt="CH 03" width="80" height="80">

[English](#english) · [Русский](#русский)

## English

Retro Channel 03 is a personal retro game library. Game files, artwork and descriptions live together. A static web server makes the collection browsable and lets supported games run in the browser. Python is optional and only used by the library tools.

| Path | Purpose |
| --- | --- |
| `index.html` | Library home page |
| `library/` | Platform definitions, game cards, ROMs and images |
| `bios/` | Firmware supplied by the library owner |
| `emulators/` | Locally installed versions of EmulatorJS |
| `local/` | Personal settings, optional catalog snapshot and tool cache |
| `system/` | Site files, reusable examples, server configuration, tools and tests |

### Add a game

A game folder contains a `game.html` card beside its ROM and artwork. The card contains the title, description and file paths in the `game-data` block. The site supplies the shared page layout. A platform has its own `platform.json`, with a platform ID matching its folder name.

For example, an NES game can live in `library/nes/My_Game/`, with the platform definition at `library/nes/platform.json`. The [file examples](system/examples/README.md) include templates for a cartridge, a PS1 disc set and a DOS archive. The card's unique `id` ties it to its progress and favorites. File paths use forward slashes and the same case as the files. Only platforms with games appear in the catalog.

The `images` block can reference a cover and up to three screenshots. If the block is absent, the catalog can find standard names such as `cover.webp` and `screenshot-01.png`. Cards without a cover use a placeholder.

### Open the catalog

- **Live catalog.** [Nginx setup](system/server/README.md) includes plain Nginx, Docker, and Nginx Proxy Manager. With the default `catalog.mode: "auto"`, the site uses Nginx JSON directory listings to find platform files and game cards. **Reload catalog** in the header status dialog rereads them. A saved index is optional.
- **Saved snapshot.** Opening `index.html` from disk shows the list from `local/catalog.js` and opens individual game pages. A game card also opens directly from its folder. A snapshot served over HTTP(S) can launch games when the player and files are available. The default mode falls back to a snapshot when live listings are unavailable. The [catalog guide](system/tools/catalog/README.md) shows how to create the index with or without Python.

### Activate the browser player

The default compatible runtime is [EmulatorJS 4.2.3](https://github.com/EmulatorJS/EmulatorJS/releases/tag/v4.2.3). The official `4.2.3.7z` archive is unpacked into `emulators/emulatorjs/4.2.3/`. The resulting paths include `emulators/emulatorjs/4.2.3/data/loader.js` and `emulators/emulatorjs/4.2.3/data/cores/`. A supported game with the required files offers **Play** when the library is opened at its web address.

- **PS1.** The platform example uses an analog controller and `bios/psx/scph101.bin`. A card can override the BIOS path or use the `standard` controller. For a multi-disc set, the `M3U` lists the CHD files in order. The player downloads the full set before booting, the emulator's **Discs** menu switches the disc, and the set shares one memory card.
- **DOS.** DOSBox Pure uses ZIP or DOSZ files. Its browser mode requires a secure context and cross-origin isolation, which the supplied Nginx configuration enables on HTTPS or localhost.
- **DC.** The platform example supports browsing and downloading game files.

### Personal settings and library tools

An optional [config example](system/examples/config.js) can be saved as `local/config.js`. Only the fields being customized are needed. When a field or the file is absent, the site uses its [defaults](system/web/site-config.js).

- `title` sets the library heading and tab title. The footer remains **RETRO CH 03**.
- `logo` sets the library icon. A local file can live at `local/assets/logo.webp`.
- `language` selects `"ru"` or `"en"` for the interface. Game content comes from the cards.
- `player.emulatorVersion` selects the corresponding folder in `emulators/emulatorjs/`.

The [local editor](system/tools/editor/README.md) edits individual descriptions, covers and screenshots. The [LaunchBox importer](system/tools/metadata/README.md) fills missing metadata in bulk. The [tool guide](system/tools/README.md) also covers index generation and file validation. The site and player run independently of these tools. Settings served to the browser are visible to users who can open the site.

### Progress, offline games and moving the library

- Saves, checkpoints, favorites and per-console control and emulator settings stay in the browser. The library's backup includes saves, checkpoints and favorites. Per-game exports are available under **Save files** in the player.
- **Save state and exit** makes a checkpoint before closing. In-game saves follow the game ID and emulator core across EmulatorJS and BIOS changes. Checkpoints are tied to the core and EmulatorJS version. Compatible ROM and BIOS data are needed to resume a checkpoint.
- **Save for offline play** stores the game and its runtime in the current browser, on HTTPS or localhost. The cache manager can remove these copies independently of progress. **Download ROM** downloads the game file for use outside the site.
- The entire folder can move to another disk. A server installation then uses the new host path. When the site origin or browser changes, progress and favorites can be moved using the library backup. Offline games can be saved again at the new address.

### Update the library

An archive update replaces `index.html` and the complete `system/` directory. Personal files live in `library/`, `bios/`, `emulators/` and `local/`. Git installations also support `git pull`. After changes to the Nginx files, the server loads the updated configuration on reload.

EmulatorJS updates separately. Each version can have its own directory, with `player.emulatorVersion` selecting the active one. Cached games use the selected version. Checkpoints made with another version are available when that version is selected again.

[Development tests](system/tests/README.md)

---

## Русский

[English](#english)

Retro Channel 03 — личная библиотека ретроигр. Игры, обложки и описания лежат рядом. Статический веб-сервер открывает доступ к каталогу и позволяет запускать поддерживаемые игры в браузере. Python нужен только для дополнительных инструментов.

| Путь | Назначение |
| --- | --- |
| `index.html` | Главная страница библиотеки |
| `library/` | Настройки платформ, карточки, ROM и изображения |
| `bios/` | BIOS, которые добавляет владелец библиотеки |
| `emulators/` | Установленные версии EmulatorJS |
| `local/` | Личные настройки, снимок каталога и кэш инструментов |
| `system/` | Файлы сайта, примеры, конфигурация сервера, инструменты и тесты |

### Добавить игру

В папке игры рядом с ROM и обложкой лежит карточка `game.html`. Блок `game-data` содержит название, описание и пути к файлам. Разметку страницы подставляет общий шаблон сайта. У каждой платформы есть `platform.json` с ID, совпадающим с именем её папки.

Например, папка игры NES может называться `library/nes/My_Game/`, а настройки платформы находятся в `library/nes/platform.json`. В [примерах](system/examples/README.md#русский) есть шаблоны картриджа, комплекта дисков PS1 и архива DOS. Уникальный `id` связывает игру с прогрессом и избранным. Пути используют прямую косую черту и точный регистр имён файлов. В каталоге отображаются только платформы, для которых есть игры.

Блок `images` задаёт обложку и до трёх скриншотов. Если блок пропущен, каталог может найти файлы со стандартными именами, например `cover.webp` и `screenshot-01.png`. Для игр без обложки используется заглушка.

### Открыть каталог

- **Живой каталог.** [Настройка сервера](system/server/README.md#русский) описывает обычный Nginx, Docker и Nginx Proxy Manager. В режиме `catalog.mode: "auto"` сайт находит платформы и карточки по спискам папок, которые Nginx отдаёт в JSON. Кнопка **Перечитать каталог** в окне статуса обновляет список. Снимок в этом режиме необязателен.
- **Снимок каталога.** При открытии `index.html` с диска браузер показывает список из `local/catalog.js` и открывает страницы игр. Отдельная карточка открывается прямо из своей папки. Если снимок открыт с веб-сервера, игры можно запускать при наличии плеера и файлов. По умолчанию сайт переключается на снимок, когда живой каталог недоступен. [Документация каталога](system/tools/catalog/README.md#русский) описывает создание индекса с Python и вручную.

### Активировать библиотеку и запуск игр

По умолчанию плеер использует [EmulatorJS 4.2.3](https://github.com/EmulatorJS/EmulatorJS/releases/tag/v4.2.3). Официальный архив `4.2.3.7z` распаковывается в `emulators/emulatorjs/4.2.3/`. После распаковки загрузчик находится по пути `emulators/emulatorjs/4.2.3/data/loader.js`, а ядра — в соседней папке `data/cores/`. Кнопка **Играть** доступна у поддерживаемой игры с нужными файлами при открытии библиотеки по веб-адресу.

- **PS1.** Шаблон платформы использует аналоговый контроллер и `bios/psx/scph101.bin`. У отдельной игры можно указать другой BIOS или контроллер `standard`. Для нескольких дисков плейлист M3U перечисляет CHD по порядку. Плеер загружает весь комплект до запуска. Меню **Диски** переключает образ. Карта памяти общая для комплекта.
- **DOS.** DOSBox Pure открывает ZIP или DOSZ. Для работы в браузере нужны доверенный контекст и изоляция источников. Конфигурация Nginx включает нужные заголовки для HTTPS и localhost.
- **DC.** Шаблон платформы позволяет просматривать карточки и скачивать файлы игр.

### Настройки сайта и инструменты

[Пример конфига](system/examples/config.js) можно сохранить в `local/config.js`. В нём достаточно указать те поля, которые меняются. Для остальных полей и при отсутствии файла сайт использует [встроенные значения](system/web/site-config.js).

- `title` задаёт название библиотеки в шапке и во вкладке. В футере остаётся **RETRO CH 03**.
- `logo` задаёт значок библиотеки. Локальный файл может находиться по пути `local/assets/logo.webp`.
- `language` задаёт язык интерфейса, `"ru"` или `"en"`. Содержимое игр берётся из карточек.
- `player.emulatorVersion` выбирает версию в папке `emulators/emulatorjs/`.

[Локальный редактор](system/tools/editor/README.md#русский) предназначен для описаний, обложек и скриншотов отдельных игр. [Импортёр LaunchBox](system/tools/metadata/README.md#русский) массово заполняет недостающие метаданные. [Описание инструментов](system/tools/README.md#русский) также охватывает сборку индекса и проверку файлов. Сайт и плеер работают самостоятельно. Настройки, которые сервер передаёт браузеру, доступны посетителям библиотеки.

### Офлайн-игры, прогресс и перенос

- Сейвы, точки, избранное и настройки управления и эмуляции для каждой консоли хранятся в браузере. Копия прогресса из настроек библиотеки включает сейвы, точки и избранное. Прогресс отдельной игры можно выгрузить через **Файлы сохранений** в плеере.
- **Сохранить точку и выйти** записывает состояние перед закрытием. Внутриигровые сейвы привязаны к ID игры и ядру и доступны при смене EmulatorJS или BIOS. Точки привязаны к ядру и версии EmulatorJS. Для загрузки точки нужны совместимые ROM и BIOS.
- **Сохранить для игры без интернета** записывает игру и эмулятор в текущий браузер через HTTPS или localhost. Менеджер кэша удаляет копии отдельно от прогресса. **Скачать ROM** сохраняет игровой файл для использования вне сайта.
- При переносе всей папки на другой диск в настройках сервера меняется путь на хосте. Если меняется адрес сайта или браузер, прогресс и избранное можно перенести через копию из настроек библиотеки. Офлайн-игры на новом адресе сохраняются заново.

### Обновить библиотеку

При обновлении из архива заменяются `index.html` и вся папка `system/`. Личные файлы находятся в `library/`, `bios/`, `emulators/` и `local/`. Для установки через Git доступен `git pull`. После изменений в конфигурации Nginx применяет её при перезагрузке настроек.

EmulatorJS обновляется отдельно. Каждая версия хранится в своей папке, активная выбирается через `player.emulatorVersion`. Офлайн-копии используют выбранную версию. Точки, записанные другой версией, доступны при возвращении к ней.

[Проверки проекта](system/tests/README.md#русский)

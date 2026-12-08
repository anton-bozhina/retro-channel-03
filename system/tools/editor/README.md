# Local game editor

[Русский](#русский)

The editor is a browser interface for working on one game at a time. It is useful when a description needs a correction, a specific cover is preferred or a screenshot needs replacement. It opens the collection's existing cards and shows the available media slots. The [metadata importer](../metadata/README.md) handles bulk enrichment instead.

**Sources.** Images can come from local files, SteamGridDB covers or LaunchBox screenshots. SteamGridDB search requires a [personal API key](https://www.steamgriddb.com/profile/preferences/api). LaunchBox can also supply an existing description and shares its metadata archive with the importer. A compatible Chrome version can translate descriptions in the editor. Google Translate opens in a separate tab for manual translation.

**Files.** Saving modifies the selected `game.html`, the changed images and `local/catalog.js`. The cover uses the base name `cover` and screenshots use `screenshot-01` through `screenshot-03`. Optional `cwebp` converts newly added artwork to WebP. Otherwise the artwork retains its input format.

### Local interface

The Russian-language editor runs on localhost, displays its URL in the terminal and opens a browser tab. SteamGridDB cover search starts when an existing game is selected and an API key is available. The command assumes Python, the project root as the working directory and write access to the collection.

```sh
python3 -m system.tools.editor.edit_library
```

`--root` selects another project folder containing `index.html`, `system/` and `library/`. `--metadata` points to a downloaded LaunchBox archive. `--no-browser` displays the URL without opening a tab. The default port is 8765, with automatic fallback to a free port when occupied. `--port 0` always selects a free port. Ctrl+C stops the local process.

## Русский

Редактор открывает карточку игры в браузере и позволяет править описание, выбирать обложку и заменять отдельные скриншоты. Он подходит для ручной работы с одной игрой. Для массового заполнения коллекции предусмотрен [импортёр метаданных](../metadata/README.md#русский).

**Источники.** Обложки доступны через SteamGridDB с [личным API-ключом](https://www.steamgriddb.com/profile/preferences/api), а описания и скриншоты — через LaunchBox. Архив LaunchBox общий с импортёром. Изображения также могут загружаться с диска. В совместимом Chrome доступен автоматический перевод описания. Google Translate открывается отдельно для ручного перевода.

**Файлы.** При сохранении редактор обновляет выбранный `game.html`, изменённые изображения и индекс `local/catalog.js`. Обложка получает имя `cover`, скриншоты — `screenshot-01` … `screenshot-03`. Если доступна утилита `cwebp`, новые изображения сохраняются в WebP. В остальных случаях сохраняется их исходный формат.

### Локальный интерфейс

Редактор работает на localhost, выводит адрес в терминал и открывает вкладку браузера. При выборе игры поиск обложек SteamGridDB запускается автоматически, если доступен API-ключ. Пример рассчитан на запуск из корня проекта. Для записи изменений нужен доступ к папке библиотеки.

```sh
python3 -m system.tools.editor.edit_library
```

`--root` задаёт папку проекта с `index.html`, `system/` и `library/`, `--metadata` — путь к готовому архиву LaunchBox. `--no-browser` выводит адрес без открытия вкладки. По умолчанию используется порт 8765, а если он занят, редактор выбирает свободный. `--port 0` сразу выбирает свободный порт. Ctrl+C останавливает локальный процесс.

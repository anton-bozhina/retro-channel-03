# Catalog validation and indexing

[Русский](#русский)

This folder contains two tools for maintaining the files in `library/`. Both read the same platform definitions and game cards that the site uses.

- **Validation** reports broken paths, missing game files or explicitly listed images, invalid card fields and inconsistencies in multi-disc playlists. It helps locate a problem when a game is missing from the site or fails to launch. The report goes to the terminal. Validation writes no files.
- **Indexing** validates those same files and writes `local/catalog.js`. The index contains the fields needed for the game list, including titles, covers and filters. It allows `index.html` to show the collection from disk and serves as a fallback when live listings are unavailable. The live website can discover games directly from their cards. The [editor](../editor/README.md) updates the index after saving edits.

### Commands and options

Examples from the project root.

```sh
python3 -m system.tools.catalog.validate_library
python3 -m system.tools.catalog.build_catalog
```

Both commands accept `--root /path/to/project`, the directory containing `index.html`, `system/` and `library/`. The option `--allow-missing-content` reports missing game files as warnings. The builder’s `--output` specifies an alternative output path.

### Manual snapshot

A small collection can use a hand-written `local/catalog.js` with this structure. Here, `my-console` is a fictional platform for browsing. The platform ID matches the folder under `library/`, and each game’s `id` matches its card. The optional `cover` is relative to the game folder and can be omitted for the default artwork.

```js
window.RETRO_CATALOG_INDEX = {
  platforms: [{ id: "my-console", title: "My Console" }],
  games: [{ id: "my-game", title: "My Game", folder: "my-console/My_Game", cover: "cover.webp" }]
};
```

Each game’s description and launch settings remain in its own card. The builder can recreate the index from the cards as the library grows.

## Русский

В папке находятся две утилиты для обслуживания коллекции в `library/`. Обе читают те же настройки платформ и карточки игр, что и сайт.

- **Проверка** выявляет ошибочные пути, отсутствующие игровые файлы и указанные в карточке картинки, неверные поля карточек и несоответствия в плейлистах дисков. Она помогает найти причину, по которой игра пропала из каталога или не запускается. Результат выводится в терминал без изменений на диске.
- **Сборка индекса** проверяет те же файлы и записывает `local/catalog.js` с данными для списка игр, обложек и фильтров. Индекс нужен для просмотра каталога через `index.html` с диска и для резервного режима сайта. Живой каталог читает карточки напрямую. [Редактор](../editor/README.md#русский) обновляет индекс при сохранении.

### Команды и параметры

Примеры для корня проекта.

```sh
python3 -m system.tools.catalog.validate_library
python3 -m system.tools.catalog.build_catalog
```

`--root /путь/к/проекту` задаёт папку с `index.html`, `system/` и `library/`. С параметром `--allow-missing-content` отсутствие игровых файлов считается предупреждением. У сборщика `--output` задаёт путь к файлу индекса.

### Снимок вручную

Для небольшой коллекции `local/catalog.js` можно заполнить вручную. В примере `my-console` — вымышленная платформа для просмотра каталога. ID платформы совпадает с именем папки в `library/`, а ID игры — с ID в карточке. Необязательное поле `cover` задаёт путь от папки игры. Без него используется заглушка.

```js
window.RETRO_CATALOG_INDEX = {
  platforms: [{ id: "my-console", title: "My Console" }],
  games: [{ id: "my-game", title: "My Game", folder: "my-console/My_Game", cover: "cover.webp" }]
};
```

Описание и параметры запуска хранятся в карточке. Сборщик может заново составить индекс по карточкам, когда коллекция вырастет.

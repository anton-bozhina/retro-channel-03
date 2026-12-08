# LaunchBox metadata importer

[Русский](#русский)

The importer populates game cards in bulk. It uses the platform and game title to match each folder against the LaunchBox database. This is useful when a collection already contains ROMs but many cards are missing descriptions, release years or images. For individual choices and corrections, the [local editor](../editor/README.md) provides manual control.

The default preview reports matches and ambiguous titles in the terminal. It may download the metadata database to `local/cache/launchbox/Metadata.zip`. With `--apply`, the importer fills missing fields and artwork, can create a card when the launch file can be identified, and rebuilds `local/catalog.js`. Existing descriptions and selected artwork take precedence.

### Examples and options

The two commands from the project root represent preview and write mode for NES.

```sh
python3 -m system.tools.metadata.import_metadata --platform nes
python3 -m system.tools.metadata.import_metadata --platform nes --apply
```

`--game GAME_ID` selects one card, and `--match GAME_ID=LAUNCHBOX_ID` resolves an ambiguous match. `--metadata` selects an existing archive; `--refresh-metadata` refreshes the cached database. Optional `cwebp` converts newly downloaded images to WebP.

## Русский

Импортёр массово заполняет карточки игр. Он сопоставляет название и платформу каждой игры с базой LaunchBox. Утилита полезна, когда в коллекции уже есть ROM, а у многих игр ещё отсутствуют карточки, описания, годы выпуска или картинки. [Локальный редактор](../editor/README.md#русский) предназначен для ручного выбора и правок одной игры.

В режиме предпросмотра импортёр выводит найденные и неоднозначные совпадения в терминал. При необходимости он скачивает базу в `local/cache/launchbox/Metadata.zip`. В режиме записи с `--apply` он дополняет отсутствующие поля и изображения, создаёт карточки для игр с однозначно определяемым файлом запуска и обновляет `local/catalog.js`. Уже заполненные описания и выбранные картинки имеют приоритет.

### Примеры и параметры

Примеры из корня проекта охватывают предпросмотр и запись для NES.

```sh
python3 -m system.tools.metadata.import_metadata --platform nes
python3 -m system.tools.metadata.import_metadata --platform nes --apply
```

`--game ID_ИГРЫ` ограничивает импорт одной карточкой, а `--match ID_ИГРЫ=НОМЕР_LAUNCHBOX` задаёт соответствие вручную. `--metadata` указывает готовый архив, `--refresh-metadata` обновляет кэш базы. При наличии `cwebp` новые изображения конвертируются в WebP.

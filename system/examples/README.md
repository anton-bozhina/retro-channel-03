# Library file examples

[Русский](#русский)

These files are copyable inputs for the library. The game cards contain their data in the `game-data` block. Their shared stylesheet and script resolve once the card is placed at `library/<platform>/<game>/game.html`.

| Example | Purpose |
| --- | --- |
| [Platform definitions](platforms/) | Each file corresponds to `library/<platform>/platform.json`. The platform ID matches the folder name. |
| [NES cartridge card](01-single.game.html) | One cartridge and optional local artwork |
| [PS1 disc set card](02-psx-discs.game.html) | A playlist and two CHD images |
| [PS1 playlist](Example.m3u.txt) | The contents of `Example.m3u`. Each line names a disc relative to the playlist. |
| [DOS card](03-dos.game.html) | A DOSBox Pure archive |
| [Site settings](config.js) | Optional settings for `local/config.js` |

Paths in cards are relative to the game folder. BIOS paths are relative to `bios/`. `content.entry` selects the launch file, `content.files` lists the playlist and discs for a disc set, and the optional `content.download` can point to a separate archive. The example filenames represent files supplied by the library owner.

A platform used only for browsing and downloads needs `schemaVersion`, `id` and `title`. The [platform and card schemas](../schemas/) describe the remaining fields. The [catalog tools](../tools/catalog/README.md) validate the files and document the optional snapshot used by `index.html` on disk.

---

## Русский

[English](#library-file-examples)

Здесь лежат исходники для копирования в библиотеку. Данные карточки хранятся в блоке `game-data`. Общие стили и скрипт подключаются после размещения карточки по пути `library/<платформа>/<игра>/game.html`.

| Пример | Назначение |
| --- | --- |
| [Настройки платформ](platforms/) | Каждый файл соответствует пути `library/<платформа>/platform.json`. ID платформы совпадает с именем папки. |
| [Картридж NES](01-single.game.html) | Один ROM и необязательные локальные изображения |
| [Комплект дисков PS1](02-psx-discs.game.html) | Плейлист и два образа CHD |
| [Плейлист PS1](Example.m3u.txt) | Содержимое файла `Example.m3u`. В каждой строке указан путь к диску относительно плейлиста. |
| [Карточка DOS](03-dos.game.html) | Архив для DOSBox Pure |
| [Настройки сайта](config.js) | Необязательные параметры для `local/config.js` |

Пути в карточке задаются относительно папки игры. Пути к BIOS задаются относительно `bios/`. Поле `content.entry` задаёт файл запуска, `content.files` перечисляет плейлист и диски комплекта, а необязательное поле `content.download` может ссылаться на отдельный архив. Игровые файлы из примеров добавляет владелец библиотеки.

Для платформы, где нужны только карточки и скачивание, достаточно полей `schemaVersion`, `id` и `title`. Остальные поля описаны в [схемах](../schemas/). [Документация каталога](../tools/catalog/README.md#русский) охватывает проверку файлов и снимок, который `index.html` использует при открытии с диска.

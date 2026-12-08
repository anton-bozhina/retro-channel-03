# Shared library-tool code

[Русский](#русский)

These modules keep the editor, importer and catalog tools consistent. They are imported by the [tool commands](../README.md).

- `catalog.py` reads and checks cards and paths, finds artwork, and writes files atomically so other tools receive complete files.
- `artwork.py` detects image formats and prepares images for saving, with optional WebP conversion through `cwebp`.

## Русский

Здесь лежат общие функции редактора, импортёра и каталога. Они обеспечивают одинаковую обработку карточек и изображений в [командах проекта](../README.md#русский).

- `catalog.py` читает и проверяет карточки и пути, находит изображения и записывает файлы атомарно, чтобы другие инструменты получали целые файлы.
- `artwork.py` определяет формат изображения и подготавливает файл к сохранению. При наличии `cwebp` поддерживается конвертация в WebP.

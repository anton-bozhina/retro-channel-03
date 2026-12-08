# Library tools

[English](#english) · [Русский](#русский)

## English

The tools manage library files, help fill game cards and support optional maintenance. The library and browser player run independently of these tools. Commands in the guides use Python 3.11 or newer and assume the project root as the working directory. On Windows, `py -3` is equivalent to `python3`.

### Managing a collection

| Tool | What it does |
| --- | --- |
| [Catalog](catalog/README.md) | Finds library errors and builds the compact index used for browsing from disk |
| [Editor](editor/README.md) | Offers manual editing of descriptions, covers and screenshots for individual games |
| [Metadata importer](metadata/README.md) | Fills missing fields and artwork in bulk from LaunchBox |

### Maintenance and development

| Tool | What it does |
| --- | --- |
| [Schema generator](schemas/README.md) | Updates browser and JSON validation definitions after field rules change |
| [Shared modules](_shared/README.md) | Provide common card validation, safe file writes and image processing for the Python tools |

For ordinary setup, the [browser player uses the official EmulatorJS archive](../../README.md#activate-the-browser-player). The [test guide](../tests/README.md) describes the separate test library.

## Русский

Инструменты обслуживают файлы коллекции, помогают заполнять карточки и проверяют дополнительные функции проекта. Сам каталог и браузерный плеер работают отдельно от этих утилит. Команды в инструкциях рассчитаны на Python 3.11 или новее и корень проекта в качестве рабочей папки. В Windows команде `python3` соответствует `py -3`.

### Работа с коллекцией

| Инструмент | Что делает и зачем нужен |
| --- | --- |
| [Каталог](catalog/README.md#русский) | Находит ошибки в библиотеке и строит компактный индекс для просмотра с диска |
| [Редактор](editor/README.md#русский) | Позволяет вручную менять описания, обложки и скриншоты отдельных игр |
| [Импорт метаданных](metadata/README.md#русский) | Массово заполняет недостающие поля и картинки из LaunchBox |

### Обслуживание и разработка

| Инструмент | Что делает и зачем нужен |
| --- | --- |
| [Генератор схем](schemas/README.md#русский) | Обновляет определения для браузера и JSON после изменения правил проверки полей |
| [Общие модули](_shared/README.md#русский) | Содержат общие функции проверки карточек, записи файлов и обработки картинок |

При обычной установке [плеер использует официальный архив EmulatorJS](../../README.md#активировать-библиотеку-и-запуск-игр). [Инструкция по тестам](../tests/README.md#русский) описывает отдельную тестовую библиотеку.

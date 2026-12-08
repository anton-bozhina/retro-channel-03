# Test suite

[Русский](#русский)

The Python tests cover card validation, indexing, metadata and editor changes. The Node tests cover localization, gamepad mappings and offline support. Both suites run against temporary or simulated data.

```sh
python3 -B -m unittest discover -s system/tests
node --test system/tests/*.test.cjs
```

The browser suite checks the catalog, player, saves and checkpoints in Chromium without using a personal collection. `make_fixtures.py` creates synthetic game files and an index in a new directory. The browser stage needs Playwright, Chromium, the [original EmulatorJS runtime](../../README.md#activate-the-browser-player) and a local [Nginx server](../server/README.md) pointed at the test directory.

```sh
python3 -B system/tests/make_fixtures.py /tmp/retro-test-site
RETRO_TEST_SITE=/tmp/retro-test-site RETRO_TEST_URL=http://127.0.0.1:8080/ node system/tests/browser.cjs
```

`PW_MODULE` points to a separate Playwright installation. `PW_CHROMIUM` points to an existing Chromium executable.

## Русский

Python-тесты проверяют карточки, индекс, импорт метаданных и изменения через редактор. Node-тесты охватывают локализацию, настройки геймпадов и офлайн-режим. Оба набора работают на временных или имитируемых данных.

```sh
python3 -B -m unittest discover -s system/tests
node --test system/tests/*.test.cjs
```

Браузерные тесты проверяют каталог, плеер, сейвы и точки в Chromium на отдельной коллекции. `make_fixtures.py` создаёт тестовые игры и индекс в новой папке. Для браузерной проверки нужны Playwright, Chromium, [оригинальный EmulatorJS](../../README.md#активировать-библиотеку-и-запуск-игр) и локальный [Nginx](../server/README.md#русский), настроенный на тестовую папку.

```sh
python3 -B system/tests/make_fixtures.py /tmp/retro-test-site
RETRO_TEST_SITE=/tmp/retro-test-site RETRO_TEST_URL=http://127.0.0.1:8080/ node system/tests/browser.cjs
```

`PW_MODULE` задаёт путь к отдельной установке Playwright, `PW_CHROMIUM` — путь к готовому Chromium.

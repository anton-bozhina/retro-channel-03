# Validation schema generator

[Русский](#русский)

The generator keeps the site's field validation aligned with the Python tools. It is useful when project development adds a card field or changes which values are valid. Ordinary library updates use the existing schemas.

The source definitions are in `write_schemas.py`. The generator writes the JSON schema files in `system/schemas/` and browser definitions in `system/web/app/modules/schemas.js`. The Python tools use the same source definitions directly.

### Example from the project root

```sh
python3 -m system.tools.schemas.write_schemas
```

## Русский

Генератор поддерживает одинаковые правила проверки в браузере и Python-инструментах. Он нужен при разработке, когда в карточках появляются новые поля или меняются допустимые значения. При обычном добавлении игр используются готовые схемы.

Исходные правила находятся в `write_schemas.py`. Генератор записывает JSON-схемы в `system/schemas/` и определения для браузера в `system/web/app/modules/schemas.js`. Python-инструменты читают те же правила из исходного модуля.

### Пример из корня проекта

```sh
python3 -m system.tools.schemas.write_schemas
```

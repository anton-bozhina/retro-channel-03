"""Read and validate the portable file catalog."""
import json
import os
import re
import tempfile
from html.parser import HTMLParser
from pathlib import Path

from system.tools.schemas.write_schemas import SCHEMAS

CORE = dict(nes="fceumm", snes="snes9x", megadrive="genesis_plus_gx", gb="gambatte",
            gbc="gambatte", gba="mgba", psx="pcsx_rearmed", dos="dosbox_pure")
EXTENSIONS = ("png", "jpg", "jpeg", "webp")
SLOTS = ("cover", "screenshot-01", "screenshot-02", "screenshot-03")
TYPES = dict(string=str, object=dict, array=list, integer=int, number=(int, float), boolean=bool)


def check(value, schema, field="$"):
    """Validate the JSON Schema keywords used by the project."""
    def fail(reason):
        raise ValueError(f"{field}: {reason}")

    kind = schema.get("type")
    if kind and (not isinstance(value, TYPES[kind]) or isinstance(value, bool) and kind != "boolean"):
        fail(f"ожидался тип {kind}")
    if "const" in schema:
        expected = schema["const"]
        if type(value) is not type(expected) or value != expected:
            fail(f"ожидалось {expected!r}")
    if "enum" in schema and value not in schema["enum"]:
        fail(f"допустимо: {', '.join(schema['enum'])}")
    if kind == "object":
        fields = schema["properties"]
        for key in schema["required"]:
            if key not in value:
                fail(f"нет поля {key}")
        for key, item in value.items():
            if key not in fields:
                fail(f"неизвестное поле {key}")
            check(item, fields[key], f"{field}.{key}")
    if kind == "array":
        if not schema.get("minItems", 0) <= len(value) <= schema.get("maxItems", float("inf")):
            fail("недопустимое число элементов")
        if schema.get("uniqueItems") and len({json.dumps(i, sort_keys=True) for i in value}) != len(value):
            fail("повторяющиеся элементы")
        for index, item in enumerate(value):
            check(item, schema["items"], f"{field}[{index}]")
    if kind == "string":
        if not schema.get("minLength", 0) <= len(value) <= schema.get("maxLength", float("inf")):
            fail("недопустимая длина строки")
        if "pattern" in schema and not re.fullmatch(schema["pattern"], value):
            fail("недопустимый формат строки")
    if kind in ("integer", "number") and not schema["minimum"] <= value <= schema["maximum"]:
        fail("число вне допустимого диапазона")


def parse_json(text):
    def reject_constant(value):
        raise ValueError(f"недопустимое число {value}")

    return json.loads(text, parse_constant=reject_constant)


def strict_json(path):
    return parse_json(path.read_text(encoding="utf-8"))


class GameDataParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.blocks = []
        self.reading = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "script" and attrs.get("id") == "game-data" and attrs.get("type") == "application/json":
            self.blocks.append("")
            self.reading = True

    def handle_data(self, data):
        if self.reading:
            self.blocks[-1] += data

    def handle_endtag(self, tag):
        if tag == "script":
            self.reading = False


def parse_card(html):
    parser = GameDataParser()
    parser.feed(html)
    parser.close()
    if len(parser.blocks) != 1:
        raise ValueError("game.html: требуется один блок application/json с id game-data")
    card = parse_json(parser.blocks[0])
    check(card, SCHEMAS["game"])
    return card


def read_card(path):
    if path.is_symlink():
        raise ValueError("символические ссылки запрещены")
    return parse_card(path.read_text(encoding="utf-8"))


def card_html(card):
    check(card, SCHEMAS["game"])
    data = json.dumps(card, ensure_ascii=False, indent=2, allow_nan=False).replace("<", "\\u003c")
    return ('<!doctype html>\n<meta charset="utf-8">\n'
            '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n'
            '<style>html { color-scheme: dark; background: #0e1418; color: #f1f4f8; }</style>\n'
            '<link rel="stylesheet" href="../../../system/web/app/interface.css" data-library-styles>\n'
            '<script defer src="../../../system/web/app/shell.js"></script>\n'
            '<script type="application/json" id="game-data">\n' + data + '\n</script>\n')


def atomic_write(path, write):
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".retro-", delete=False) as stream:
        temp = Path(stream.name)
    try:
        write(temp)
        temp.chmod(0o644)
        os.replace(temp, path)
        # Some network mounts keep the destination mode after replacement.
        path.chmod(0o644)
    finally:
        temp.unlink(missing_ok=True)


def read_site_config(site):
    def read_assignment(path, variable):
        match = re.fullmatch(rf"\s*window\.{variable}\s*=\s*(\{{.*\}})\s*;\s*",
                             path.read_text(encoding="utf-8"), flags=re.S)
        if not match:
            raise ValueError(f"{path}: требуется объект JSON в window.{variable}")
        return parse_json(match[1])

    config = read_assignment(inside(site, "system/web/site-config.js"), "RETRO_SITE_DEFAULTS")
    local = inside(site, "local/config.js")
    if local.exists():
        overrides = read_assignment(local, "RETRO_SITE_OVERRIDES")
        for key, value in overrides.items():
            if key in ("catalog", "images", "offline", "player") and isinstance(value, dict):
                config[key] = {**config.get(key, {}), **value}
            else:
                config[key] = value
    check(config, SCHEMAS["config"])
    return config


def inside(root, relative):
    """Reject symlinks and require the on-disk case for every existing segment."""
    check(relative, SCHEMAS["game"]["properties"]["content"]["properties"]["entry"])
    current = root
    for part in relative.split("/"):
        candidate = current / part
        if current.is_dir():
            names = {child.name for child in current.iterdir()}
            if part not in names and part.casefold() in {name.casefold() for name in names}:
                raise ValueError(f"{relative}: регистр пути отличается от имени на диске")
        if candidate.is_symlink():
            raise ValueError(f"{relative}: символические ссылки запрещены")
        current = candidate
    return current


def content_paths(content):
    files = content.get("files", [content["entry"]])
    if content["kind"] == "disc-set" and ("files" not in content or len(files) < 2):
        raise ValueError("content.files: перечислите файлы составного комплекта")
    if content["entry"] not in files:
        raise ValueError("content.entry: отсутствует среди content.files")
    return list(dict.fromkeys([*files, *(content[k] for k in ("download", "browserBundle") if k in content)]))


def check_discs(folder, files):
    for filename in files:
        path = inside(folder, filename)
        extension = path.suffix.lower()
        if extension not in (".cue", ".m3u") or not path.is_file():
            continue
        lines = path.read_text(encoding="utf-8-sig").splitlines()
        if extension == ".m3u":
            refs = [line.strip() for line in lines if line.strip() and not line.lstrip().startswith("#")]
        else:
            refs = []
            for line in lines:
                if not re.match(r"^\s*FILE\b", line, re.I):
                    continue
                match = re.fullmatch(r'\s*FILE\s+(?:"([^"]+)"|(\S+))\s+\S+\s*', line, re.I)
                if not match:
                    raise ValueError(f"{filename}: некорректная строка FILE")
                refs.append(match[1] or match[2])
        if not refs:
            raise ValueError(f"{filename}: список дисков или треков пуст")
        for ref in refs:
            check(ref, SCHEMAS["game"]["properties"]["content"]["properties"]["entry"], "путь диска")
            relative = (Path(filename).parent / ref).as_posix()
            if not inside(folder, relative).is_file() or relative not in files:
                raise ValueError(f"{filename}: {ref!r} отсутствует на диске или в content.files")
            if relative == filename or relative.lower().endswith(".m3u"):
                raise ValueError(f"{filename}: вложенный или циклический M3U")


def check_image(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f"{path.name}: требуется обычный файл")
    ext = path.suffix.lower().lstrip(".")
    if ext not in EXTENSIONS:
        raise ValueError(f"{path.name}: допустимы PNG, JPG и WebP")
    with path.open("rb") as stream:
        header = stream.read(12)
    valid = (header.startswith(b"\x89PNG\r\n\x1a\n") if ext == "png" else
             header.startswith(b"\xff\xd8\xff") if ext in ("jpg", "jpeg") else
             header[:4] == b"RIFF" and header[8:12] == b"WEBP")
    if not valid:
        raise ValueError(f"{path.name}: расширение и сигнатура изображения различаются")


def detect_images(folder, warn, declared=None):
    found = {}
    if declared is not None:
        for slot, name in declared.items():
            path = inside(folder, name)
            if not path.exists():
                warn(f"{slot}: файл изображения отсутствует: {name}")
                continue
            check_image(path)
            found[slot] = name
        return found
    names = sorted(folder.iterdir())
    for slot in SLOTS:
        options = []
        for ext in EXTENSIONS:
            for path in names:
                if path.name.lower() != f"{slot}.{ext}":
                    continue
                check_image(path)
                options.append(path.name)
        if options:
            found[slot] = options[0]
        if len(options) > 1:
            warn(f"дубликаты для {slot}: {', '.join(options)}")
    for path in names:
        if re.match(r"^screenshot-\d+\.", path.name, re.I) and path.stem.lower() not in SLOTS:
            warn(f"лишний скриншот: {path.name}")
    return found


def check_emulation(platform, game=None):
    base = platform.get("emulation", {})
    emu = {**base, **(game or {}).get("emulation", {})}
    if "controller" in emu and platform["id"] != "psx":
        raise ValueError("emulation.controller: доступно для PS1")
    if emu.get("enabled", False):
        if emu.get("adapter") != "emulatorjs" or not emu.get("core") or CORE.get(platform["id"]) != emu["core"]:
            raise ValueError("emulation.core: ядро не соответствует платформе")
        if game:
            content = game["content"]
            if (platform["id"] == "dos") != (content["kind"] == "dos"):
                raise ValueError("content.kind: DOS требует комплект dos")
            if content["kind"] == "disc-set" and platform["id"] != "psx":
                raise ValueError("content.kind: disc-set доступен для PS1")
            if content["kind"] == "dos" and not content.get("browserBundle", content["entry"]).lower().endswith((".zip", ".dosz")):
                raise ValueError("content.entry: DOSBox Pure требует ZIP или DOSZ")
    return emu


def read_catalog(site, allow_missing=False):
    errors, warnings, platforms, games = [], [], [], []
    ids = {}
    site = site.resolve()

    def load(path, schema):
        if path.is_symlink():
            raise ValueError("символические ссылки запрещены")
        value = strict_json(path)
        check(value, SCHEMAS[schema])
        return value

    try:
        config = read_site_config(site)
        library = inside(site, "library")
        folders = sorted(library.iterdir())
    except (OSError, ValueError) as error:
        return None, [], [], [str(error)], warnings

    for platform_path in folders:
        if platform_path.name.startswith(".") or not platform_path.is_dir():
            continue
        try:
            if platform_path.is_symlink():
                raise ValueError("символические ссылки запрещены")
            platform = load(platform_path / "platform.json", "platform")
            if platform["id"] != platform_path.name:
                raise ValueError("id платформы отличается от имени папки")
            check_emulation(platform)
        except (OSError, ValueError) as error:
            errors.append(f"{platform_path.name}/platform.json: {error}")
            continue
        platforms.append(platform)
        for folder in sorted(platform_path.iterdir()):
            if folder.name.startswith(".") or not folder.is_dir():
                continue
            relative = folder.relative_to(library).as_posix()
            try:
                if folder.is_symlink():
                    raise ValueError("символические ссылки запрещены")
                inside(library, relative)
                game = read_card(folder / "game.html")
                if game["id"] in ids:
                    raise ValueError(f"повтор ID {game['id']!r}, уже используется в {ids[game['id']]}")
                check_emulation(platform, game)
                paths = content_paths(game["content"])
                available = [name for name in paths if inside(folder, name).is_file()]
                for name in sorted(set(paths) - set(available)):
                    message = f"{relative}: файл отсутствует: {name}"
                    (warnings if allow_missing else errors).append(message)
                check_discs(folder, game["content"].get("files", [game["content"]["entry"]]))
                images = detect_images(folder, lambda warning: warnings.append(f"{relative}: {warning}"),
                                       game.get("images"))
                ids[game["id"]] = relative
                games.append(dict(game=game, platformId=platform["id"], folder=relative,
                                  available=available, images=images))
            except (OSError, ValueError) as error:
                errors.append(f"{relative}/game.html: {error}")
    platforms.sort(key=lambda item: (item.get("order", 9999), item["id"]))
    return config, platforms, games, errors, warnings

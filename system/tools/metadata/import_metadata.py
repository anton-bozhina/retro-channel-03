#!/usr/bin/env python3
"""Дополняет карточки и изображения игр из открытого архива LaunchBox."""
import argparse
import re
import sys
import unicodedata
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile

from system.tools._shared.artwork import encode_artwork
from system.tools.catalog.build_catalog import write_index
from system.tools._shared.catalog import SCHEMAS, atomic_write, card_html, check, check_discs, check_image, detect_images, inside, read_card


ARCHIVE_URL = "https://gamesdb.launchbox-app.com/Metadata.zip"
METADATA_CACHE = Path("local/cache/launchbox/Metadata.zip")
IMAGE_URL = "https://images.launchbox-app.com/"
LEGACY_REFERENCE = ARCHIVE_URL + "#database-id="
ARCHIVE_LIMIT = 256 * 1024 * 1024
IMAGE_LIMIT = 16 * 1024 * 1024
PLATFORMS = {
    "nes": ("Nintendo Entertainment System", {".nes", ".unf", ".unif"}),
    "snes": ("Super Nintendo Entertainment System", {".sfc", ".smc"}),
    "megadrive": ("Sega Genesis", {".md", ".gen", ".bin", ".smd"}),
    "gb": ("Nintendo Game Boy", {".gb"}),
    "gbc": ("Nintendo Game Boy Color", {".gbc"}),
    "gba": ("Nintendo Game Boy Advance", {".gba"}),
    "psx": ("Sony Playstation", {".chd", ".pbp", ".img", ".iso"}),
    "dreamcast": ("Sega Dreamcast", {".chd", ".cdi", ".iso"}),
    "dos": ("MS-DOS", {".dosz", ".zip"}),
}


def title_key(title):
    title = re.sub(r"^(.*), (the|an|a)$", r"\2 \1", title.casefold().strip())
    title = unicodedata.normalize("NFKD", title.replace("&", " and "))
    title = "".join(char for char in title if not unicodedata.combining(char))
    return re.sub(r"[\W_]+", " ", title.replace("'", "").replace("’", "")).strip()


def new_card(folder, platform):
    files = sorted(p for p in folder.iterdir() if not p.name.startswith(".") and p.is_file()
                   and not p.is_symlink())
    playlists = [path.name for path in files if path.suffix.lower() == ".m3u"]
    roms = [path.name for path in files if path.suffix.lower() in PLATFORMS[platform][1]]
    title = folder.name.replace("_", " ").replace("-", " ")
    slug = re.sub(r"[^a-z0-9]+", "-", title_key(title)).strip("-")
    if not slug:
        raise ValueError("укажите id и название в game.html")
    data = {"schemaVersion": 1, "id": f"{platform}.{slug}", "title": title}
    if platform == "psx" and playlists:
        if len(playlists) != 1:
            raise ValueError("несколько M3U, укажите основной в game.html")
        entry = playlists[0]
        names = [path.relative_to(folder).as_posix() for path in sorted(folder.rglob("*"))
                 if path.is_file() and path.suffix.lower() in {".chd", ".cue", ".bin", ".img", ".pbp", ".iso", ".sub", ".ccd"}
                 and not path.is_symlink()]
        data["content"] = {"kind": "disc-set", "entry": entry, "files": [entry, *names]}
        check_discs(folder, data["content"]["files"])
        if any(Path(name).suffix.lower() == ".iso" for name in names):
            data["emulation"] = {"enabled": False, "reason": "Для этого комплекта дисков используйте отдельный эмулятор."}
    else:
        if len(roms) != 1:
            raise ValueError("укажите основной ROM в game.html")
        data["content"] = {"kind": "dos" if platform == "dos" else "single", "entry": roms[0]}
        if platform == "psx" and Path(roms[0]).suffix.lower() == ".iso":
            data["emulation"] = {"enabled": False, "reason": "Для этого ISO используйте отдельный эмулятор."}
    authors = list(dict.fromkeys(re.sub(r"_+", " ", match) for name in roms
                                 for match in re.findall(r"\[T-Rus_([^\]]+)\]", name, re.I)))
    if authors:
        data["languages"] = ["Русский"]
        data["tags"] = [f"Перевод {author}" for author in authors]
    check(data, SCHEMAS["game"])
    return data


def fetch(url, limit, output):
    request = Request(url, headers={"User-Agent": "RetroChannel03/0.1.0 (local catalog importer)"})
    with urlopen(request, timeout=30) as response:
        target = urlsplit(response.geturl())
        if target.scheme != "https" or target.hostname not in {"gamesdb.launchbox-app.com", "images.launchbox-app.com"}:
            raise ValueError("сервер вернул ссылку вне LaunchBox")
        total = 0
        while chunk := response.read(256 * 1024):
            total += len(chunk)
            if total > limit:
                raise ValueError("превышен допустимый размер файла")
            output.write(chunk)


def get_archive(path, refresh):
    if path.is_file() and not refresh:
        return

    def download(temp):
        with temp.open("wb") as stream:
            fetch(ARCHIVE_URL, ARCHIVE_LIMIT, stream)
        with ZipFile(temp) as archive:
            archive.getinfo("Metadata.xml")

    path.parent.mkdir(parents=True, exist_ok=True)
    print("Загрузка открытого архива LaunchBox…", flush=True)
    atomic_write(path, download)


def read_archive(path, targets, keys):
    records, aliases, images = {}, [], defaultdict(list)
    media_types = {"Box - Front", "Box - Front - Reconstructed", "Screenshot - Gameplay"}
    with ZipFile(path) as archive:
        info = archive.getinfo("Metadata.xml")
        if info.file_size > 1024 ** 3:
            raise ValueError("Metadata.xml больше 1 ГиБ")
        with archive.open(info) as stream:
            nodes = ElementTree.iterparse(stream, events=("start", "end"))
            _, root = next(nodes)
            if root.tag != "LaunchBox":
                raise ValueError("неизвестный формат Metadata.xml")
            depth = 1
            for event, node in nodes:
                if event == "start":
                    depth += 1
                    continue
                if depth == 2:
                    if node.tag == "Game" and node.findtext("Platform") in targets:
                        item = {field.tag: field.text or "" for field in node}
                        if item.get("DatabaseID", "").isdecimal() and item.get("Name"):
                            records[item["DatabaseID"]] = item
                    elif node.tag == "GameAlternateName":
                        name = title_key(node.findtext("AlternateName", ""))
                        if name in keys:
                            aliases.append((name, node.findtext("DatabaseID")))
                    elif node.tag == "GameImage":
                        database_id = node.findtext("DatabaseID")
                        if database_id in records and node.findtext("Type") in media_types:
                            images[database_id].append((node.findtext("Type"), node.findtext("Region", ""),
                                                        node.findtext("FileName", "")))
                    root.clear()
                depth -= 1
    by_name = defaultdict(list)
    for database_id, item in records.items():
        by_name[item["Platform"], title_key(item["Name"])].append(database_id)
    by_alias = defaultdict(list)
    for name, database_id in aliases:
        if database_id in records:
            by_alias[records[database_id]["Platform"], name].append(database_id)
    return records, by_name, by_alias, images


def describe(record):
    result = {}
    match = re.match(r"([12]\d{3})", record.get("ReleaseDate", ""))
    if match:
        result["year"] = int(match[1])
    for xml, field in (("Developer", "developers"), ("Publisher", "publishers"), ("Genres", "genres")):
        labels = [label.strip()[:180] for label in record.get(xml, "").split(";") if label.strip()]
        if labels:
            result[field] = labels[:50]
    players = record.get("MaxPlayers", "")
    if players.isdecimal() and 1 <= int(players) <= 99:
        result["players"] = int(players)
    overview = record.get("Overview", "").strip()
    if overview:
        result.update(description=overview[:50000], descriptionFormat="text")
    return result


def artwork_plan(images):
    regions = ("Russia", "North America", "Europe", "World", "Japan", "")
    images = sorted(images, key=lambda item: regions.index(item[1]) if item[1] in regions else len(regions))
    artwork = defaultdict(list)
    for kind, _, filename in images:
        if re.fullmatch(r"[a-z0-9_-]+\.(?:png|jpe?g|webp)", filename, re.I) and filename not in artwork[kind]:
            artwork[kind].append(filename)
    covers = artwork["Box - Front"] + artwork["Box - Front - Reconstructed"]
    if covers:
        yield "cover", covers[:4]
    screenshots = artwork["Screenshot - Gameplay"]
    for i, filename in enumerate(screenshots[:3], 1):
        yield f"screenshot-{i:02}", [filename, *screenshots[3:7]]


def write_artwork(folder, slot, filename):
    with BytesIO() as stream:
        fetch(IMAGE_URL + quote(filename), IMAGE_LIMIT, stream)
        image = stream.getvalue()
    suffix, image = encode_artwork(slot, image)
    name = slot + suffix
    path = inside(folder, name)
    if path.exists():
        check_image(path)
    else:
        atomic_write(path, lambda temp: temp.write_bytes(image))
    return name


def launchbox_id(card):
    if database_id := card.get("metadata", {}).get("launchboxId"):
        return str(database_id)
    return next((url.removeprefix(LEGACY_REFERENCE) for url in reversed(card.get("sources", []))
                 if url.startswith(LEGACY_REFERENCE) and url.removeprefix(LEGACY_REFERENCE).isascii()
                 and url.removeprefix(LEGACY_REFERENCE).isdecimal()), None)


def enrich(folder, card, item, images, apply):
    found = detect_images(folder, lambda warning: print(f"{card['id']}: {warning}", file=sys.stderr),
                          card.get("images"))
    updated = dict(card)
    if item:
        for field, value in describe(item).items():
            if field not in updated and (field != "descriptionFormat" or not card.get("description")):
                updated[field] = value
    database_id = item["DatabaseID"] if item else launchbox_id(card)
    if database_id:
        updated["metadata"] = {**card.get("metadata", {}), "launchboxId": int(database_id)}
    sources = card.get("sources")
    if sources is not None:
        retained = [url for url in sources if not url.startswith(LEGACY_REFERENCE)]
        if retained:
            updated["sources"] = retained
        else:
            updated.pop("sources")
    check(updated, SCHEMAS["game"])
    added, errors, used = 0, [], set()
    for slot, candidates in artwork_plan(images):
        if slot in found:
            continue
        error = "не нашлось ещё одного подходящего изображения"
        for filename in candidates:
            if filename in used:
                continue
            try:
                if apply:
                    found[slot] = write_artwork(folder, slot, filename)
            except (OSError, ValueError) as failure:
                error = str(failure)
            else:
                used.add(filename)
                added += 1
                break
        else:
            errors.append(f"{card['id']} / {slot}: {error}")
    if found or "images" in card:
        updated["images"] = {**card.get("images", {}), **found}
    path = folder / "game.html"
    if apply and (updated != card or not path.exists()):
        check(updated, SCHEMAS["game"])
        atomic_write(path, lambda temp: temp.write_text(card_html(updated), encoding="utf-8"))
    return added, errors


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[3], help="корень сайта")
    cli.add_argument("--platform", action="append", choices=PLATFORMS, help="обработать только указанную платформу")
    cli.add_argument("--game", action="append", metavar="ID", help="обработать только указанный id игры")
    cli.add_argument("--metadata", type=Path, help="путь к кэшу Metadata.zip или готовому архиву")
    cli.add_argument("--refresh-metadata", action="store_true", help="обновить кэш архива")
    cli.add_argument("--match", action="append", default=[], metavar="ID=НОМЕР", help="выбрать запись LaunchBox вручную")
    cli.add_argument("--apply", action="store_true", help="записать карточки и загрузить картинки")
    args = cli.parse_args()
    overrides = {}
    for item in args.match:
        game_id, _, database_id = item.partition("=")
        if not game_id or not database_id.isdecimal():
            cli.error("--match принимает значение ID=НОМЕР")
        overrides[game_id] = database_id

    tasks = []
    failures = 0
    try:
        for platform in args.platform or PLATFORMS:
            platform_folder = args.root / "library" / platform
            if not platform_folder.is_dir() or platform_folder.is_symlink():
                continue
            for folder in sorted(platform_folder.iterdir()):
                if folder.name.startswith(".") or not folder.is_dir() or folder.is_symlink():
                    continue
                path = folder / "game.html"
                if path.is_symlink():
                    continue
                try:
                    card = read_card(path) if path.is_file() else new_card(folder, platform)
                    check(card, SCHEMAS["game"])
                except (OSError, ValueError) as error:
                    print(f"{platform}/{folder.name}: {error}", file=sys.stderr)
                    failures += 1
                    continue
                if args.game and card["id"] not in args.game:
                    continue
                if card["id"].startswith("demo.") and not args.game:
                    continue
                tasks.append((folder, card, PLATFORMS[platform][0]))
        unknown = set([*(args.game or []), *overrides]) - {card["id"] for _, card, _ in tasks}
        if unknown:
            raise ValueError("игры не найдены: " + ", ".join(sorted(unknown)))
        if not tasks:
            print("В выбранных папках нет игр.")
            return bool(failures)
        source = args.metadata or args.root / METADATA_CACHE
        get_archive(source, args.refresh_metadata)
        records, names, aliases, images = read_archive(
            source, {platform for _, _, platform in tasks}, {title_key(card["title"]) for _, card, _ in tasks})
    except (OSError, ValueError, ElementTree.ParseError, KeyError, BadZipFile) as error:
        print(f"Ошибка: {error}", file=sys.stderr)
        return 1

    def process(task):
        folder, card, platform = task
        chosen = overrides.get(card["id"], launchbox_id(card))
        key = (platform, title_key(card["title"]))
        options = list(dict.fromkeys([chosen] if chosen else names.get(key) or aliases.get(key, [])))
        record = records.get(options[0]) if len(options) == 1 else None
        if record and record["Platform"] != platform:
            record = None
        if not record and card["id"] in overrides:
            return card["id"], "выбранная запись не найдена на этой платформе", False, 0, [
                f"{card['id']}: проверьте номер в --match"]
        details = []
        if record:
            result = f"{record['Name']} (LaunchBox {record['DatabaseID']})"
        else:
            if not options:
                words = set(key[1].split()) - {"a", "an", "the", "and"}
                candidates = []
                for (system, name), ids in names.items():
                    if system != platform:
                        continue
                    other = set(name.split()) - {"a", "an", "the", "and"}
                    shared = words & other
                    if shared and (words <= other or other <= words):
                        candidates.extend((-len(shared) / len(words | other), db_id) for db_id in ids)
                options = [db_id for _, db_id in sorted(candidates)[:6]]
            candidates = [f"{db_id} {records[db_id]['Name']}" for db_id in options if db_id in records]
            result = f"проверь вручную: {', '.join(candidates) if candidates else 'нет точного совпадения'}"
        try:
            added, details = enrich(folder, card, record, images.get(record["DatabaseID"], []) if record else [], args.apply)
        except (OSError, ValueError) as error:
            added, details = 0, [f"{card['id']}: {error}"]
        return card["id"], result, bool(record), added, details

    matched = added = 0
    print("Импорт с записью" if args.apply else "Предпросмотр без изменения карточек", flush=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        for identifier, result, found, count, details in pool.map(process, tasks):
            matched += found
            added += count
            failures += len(details)
            print(f"{identifier} → {result}, новых изображений: {count}", flush=True)
            for detail in details:
                print(detail, file=sys.stderr)
    print(f"Игр: {len(tasks)}, совпадений: {matched}, изображений: {added}, ошибок: {failures}")
    if args.apply:
        try:
            write_index(args.root)
        except (ValueError, OSError) as error:
            print(f"Не удалось обновить индекс: {error}", file=sys.stderr)
            failures += 1
    return bool(failures)


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Локальный редактор карточек ретро-библиотеки."""
import argparse
import base64
import binascii
import errno
import hashlib
import json
import mimetypes
import os
import re
import secrets
import sys
import threading
import webbrowser
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from xml.etree import ElementTree
from zipfile import BadZipFile

from system.tools._shared.artwork import encode_artwork
from system.tools.catalog.build_catalog import write_index
from system.tools._shared.catalog import SCHEMAS, SLOTS, atomic_write, card_html, check, detect_images, inside, parse_card, read_card
from system.tools.metadata.import_metadata import (
    IMAGE_LIMIT, IMAGE_URL, METADATA_CACHE, PLATFORMS, artwork_plan, describe,
    get_archive, launchbox_id, read_archive, title_key,
)

STATIC = Path(__file__).with_name("static")
GRID_HOST = "cdn2.steamgriddb.com"
IMAGE_HOSTS = {GRID_HOST, "images.launchbox-app.com"}
API_LIMIT = 1024 * 1024
UPLOAD_LIMIT = 8 * 1024 * 1024
SAVE_LIMIT = API_LIMIT + len(SLOTS) * (4 * ((UPLOAD_LIMIT + 2) // 3))


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def download(url, limit, headers=None):
    request = Request(url, headers={
        "User-Agent": "RetroChannel03/0.1.0 (local catalog editor)", **(headers or {}),
    })
    with build_opener(NoRedirect()).open(request, timeout=25) as response:
        content = response.read(limit + 1)
    if len(content) > limit:
        raise ValueError("Ответ источника слишком большой.")
    return content


def allowed_image(url, hosts=IMAGE_HOSTS):
    if not isinstance(url, str) or len(url) > 2048 or any(c.isspace() for c in url):
        return False
    parsed = urlsplit(url)
    return parsed.scheme == "https" and parsed.netloc in hosts and parsed.path.startswith("/")


def local_image(value):
    if not isinstance(value, str):
        raise ValueError("Укажите картинку PNG, JPG или WebP.")
    prefix, _, encoded = value.partition(",")
    if prefix not in {"data:image/png;base64", "data:image/jpeg;base64", "data:image/webp;base64"}:
        raise ValueError("Укажите картинку PNG, JPG или WebP.")
    try:
        data = base64.b64decode(encoded, validate=True)
    except binascii.Error as error:
        raise ValueError("Не удалось прочитать файл картинки.") from error
    if len(data) > UPLOAD_LIMIT:
        raise ValueError("Локальное изображение должно быть не больше 8 МБ.")
    return data


def grid_request(endpoint, key):
    result = json.loads(download(f"https://www.steamgriddb.com/api/v2/{endpoint}", API_LIMIT,
                                 {"Authorization": f"Bearer {key}"}))
    if not result.get("success") or not isinstance(result.get("data"), list):
        raise ValueError("SteamGridDB не вернул результаты. Проверьте ключ API.")
    return result["data"]


def release_year(value):
    try:
        return datetime.fromtimestamp(int(value), timezone.utc).year if value else None
    except (TypeError, ValueError, OverflowError, OSError):
        return None


class Editor:
    def __init__(self, root, archive):
        self.root = root
        self.archive = archive
        self.games = {}
        self.warnings = []
        self.launchbox_index = None
        self.index_lock = threading.Lock()
        self.save_lock = threading.Lock()
        self.token = secrets.token_urlsafe(32)
        self.grid_key = os.environ.get("STEAMGRIDDB_API_KEY", "")
        library = root / "library"
        if not library.is_dir() or library.is_symlink():
            raise ValueError("Папка library отсутствует или является символической ссылкой.")
        for platform in sorted(library.iterdir()):
            if not platform.is_dir() or platform.is_symlink() or platform.name.startswith("."):
                continue
            for folder in sorted(platform.iterdir()):
                path = folder / "game.html"
                if folder.name.startswith(".") or folder.is_symlink() or path.is_symlink() or not path.is_file():
                    continue
                try:
                    card = read_card(path)
                    check(card, SCHEMAS["game"])
                    game_id = card["id"]
                    if game_id in self.games:
                        raise ValueError(f"повторяющийся ID {game_id}")
                    self.games[game_id] = folder
                except (ValueError, OSError) as error:
                    self.warnings.append(f"{platform.name}/{folder.name}: {error}")

    def read(self, game_id):
        if not isinstance(game_id, str) or game_id not in self.games:
            raise ValueError("Игра отсутствует в очереди.")
        folder = self.games[game_id]
        path = inside(self.root, (folder / "game.html").relative_to(self.root).as_posix())
        raw = path.read_bytes()
        card = parse_card(raw.decode("utf-8"))
        check(card, SCHEMAS["game"])
        if card["id"] != game_id:
            raise ValueError("ID карточки изменился. Перезапустите редактор.")
        revision = hashlib.sha256(raw)
        for name in card.get("images", {}).values():
            try:
                info = (folder / name).stat()
            except FileNotFoundError:
                revision.update(b"missing\n")
            else:
                revision.update(f"{info.st_size}:{info.st_mtime_ns}:{info.st_ino}\n".encode())
        return folder, card, revision.hexdigest()

    def summary(self, game_id):
        folder, card, revision = self.read(game_id)
        warnings = []
        try:
            images = detect_images(folder, warnings.append, card.get("images"))
        except (ValueError, OSError) as error:
            warnings.append(str(error))
            images = {}
        return {
            "id": game_id, "title": card["title"], "year": card.get("year"),
            "platform": folder.parent.name, "revision": revision,
            "description": card.get("description", ""),
            "descriptionFormat": card.get("descriptionFormat", "text"),
            "images": {slot: f"/image/{quote(game_id)}/{slot}" for slot in images},
            "warnings": warnings,
        }

    def queue(self):
        cards, warnings = [], list(self.warnings)
        for game_id in self.games:
            try:
                cards.append(self.summary(game_id))
            except (OSError, ValueError) as error:
                warnings.append(f"{game_id}: {error}")
        cards.sort(key=lambda item: (item["platform"], item["title"].casefold()))
        return {"games": cards, "warnings": warnings}

    def launchbox(self, game_id, database_id, query=None):
        folder, card, _ = self.read(game_id)
        platform = PLATFORMS.get(folder.parent.name)
        if not platform:
            raise ValueError("Эта платформа пока отсутствует в списке источников LaunchBox.")
        with self.index_lock:
            if self.launchbox_index is None:
                get_archive(self.archive, False)
                keys = {title_key(item["title"]) for item in self.queue()["games"]}
                self.launchbox_index = read_archive(self.archive, {p[0] for p in PLATFORMS.values()}, keys)
        records, names, aliases, images = self.launchbox_index
        if query is not None and (not isinstance(query, str) or not query.strip() or len(query) > 180):
            raise ValueError("Введите название игры длиной до 180 символов.")
        key = (platform[0], title_key(query or card["title"]))
        db_id = str(database_id) if database_id is not None else None if query else launchbox_id(card)
        exact = list(dict.fromkeys(names.get(key) or aliases.get(key, [])))
        if not db_id and len(exact) == 1:
            db_id = exact[0]
        record = records.get(db_id)
        if not record or record["Platform"] != platform[0]:
            if database_id is not None:
                raise ValueError("Указанная запись LaunchBox не найдена на платформе игры.")
            matches = exact or [
                item for (system, name), ids in names.items()
                if system == key[0] and key[1] and key[1] in name for item in ids
            ]
            return {"matches": [{"id": item, "title": records[item]["Name"],
                                 "year": describe(records[item]).get("year")} for item in matches[:20]]}
        screenshots = dict.fromkeys(
            filename for slot, candidates in artwork_plan(images.get(db_id, []))
            if slot != "cover" for filename in candidates
        )
        details = describe(record)
        return {"title": record["Name"], "databaseId": int(db_id),
                "description": details.pop("description", ""),
                "fields": {field: value for field, value in details.items()
                           if field != "descriptionFormat" and field not in card},
                "screenshots": [IMAGE_URL + quote(name) for name in screenshots]}

    def save(self, body):
        game_id = body.get("id")
        folder, card, revision = self.read(game_id)
        if body.get("revision") != revision:
            raise ValueError("Карточка изменилась на диске. Откройте её заново.")
        updated = dict(card)
        if "launchboxId" in body:
            database_id = body["launchboxId"]
            if type(database_id) is not int or database_id <= 0:
                raise ValueError("Укажите номер игры в LaunchBox.")
            result = self.launchbox(game_id, database_id)
            updated.update(result["fields"])
            updated["metadata"] = {**card.get("metadata", {}), "launchboxId": database_id}
        if "description" in body:
            description = body["description"]
            check(description, SCHEMAS["game"]["properties"]["description"])
            if description.strip():
                updated.update(description=description.strip(), descriptionFormat=body.get("descriptionFormat", "text"))
            else:
                updated.pop("description", None)
                updated.pop("descriptionFormat", None)
        changes = body.get("images", {})
        if not isinstance(changes, dict) or changes.keys() - set(SLOTS):
            raise ValueError("Указаны неизвестные места для изображений.")
        files = {}
        superseded = set()
        if changes:
            images = dict(card["images"]) if "images" in card else detect_images(folder, lambda _: None)
            for slot, url in changes.items():
                if url is None:
                    images.pop(slot, None)
                    continue
                if isinstance(url, str) and url.startswith("data:"):
                    data = local_image(url)
                elif allowed_image(url, {GRID_HOST} if slot == "cover" else {"images.launchbox-app.com"}):
                    data = download(url, IMAGE_LIMIT)
                else:
                    raise ValueError("Допускаются только изображения, выданные выбранным источником.")
                suffix, data = encode_artwork(slot, data)
                name = slot + suffix
                previous_name = images.get(slot, "")
                if previous_name != name and re.fullmatch(rf"{slot}\.(?:png|jpe?g|webp)", previous_name):
                    superseded.add(previous_name)
                images[slot] = name
                files[name] = data
            superseded.difference_update(images.values())
            if any(list(images.values()).count(name) > 1 for name in files):
                raise ValueError("Два раздела карточки используют один файл. Сначала выберите разные изображения.")
            updated["images"] = images
        check(updated, SCHEMAS["game"])
        if updated == card and not files:
            return self.summary(game_id)
        with self.save_lock:
            _, _, latest = self.read(game_id)
            if latest != revision:
                raise ValueError("Карточка изменилась на диске. Откройте её заново.")
            originals = {}
            try:
                for name, data in files.items():
                    path = inside(folder, name)
                    previous = path.read_bytes() if path.exists() else None
                    if previous == data:
                        continue
                    atomic_write(path, lambda temp: temp.write_bytes(data))
                    originals[path] = previous
                for name in superseded:
                    path = inside(folder, name)
                    if path.exists():
                        previous = path.read_bytes()
                        path.unlink()
                        originals[path] = previous
                if updated != card:
                    path = inside(folder, "game.html")
                    originals[path] = path.read_bytes()
                    atomic_write(path, lambda temp: temp.write_text(card_html(updated), encoding="utf-8"))
                write_index(self.root)
            except (OSError, ValueError):
                for path, previous in originals.items():
                    if previous is None:
                        path.unlink(missing_ok=True)
                    else:
                        atomic_write(path, lambda temp: temp.write_bytes(previous))
                raise
            return self.summary(game_id)

    def action(self, route, body):
        if route == "/api/keys":
            if "grid" in body:
                value = body["grid"]
                if not isinstance(value, str) or not re.fullmatch(r"[!-~]{0,256}", value):
                    raise ValueError("Проверьте ключ API.")
                self.grid_key = value
            return self.keys()
        if route == "/api/search":
            if not self.grid_key:
                raise ValueError("Добавьте ключ SteamGridDB в настройках источников.")
            query = body.get("query")
            if not isinstance(query, str) or not query.strip() or len(query) > 180:
                raise ValueError("Укажите название игры длиной до 180 символов.")
            return [{"id": item["id"], "title": item["name"], "year": release_year(item.get("release_date"))}
                    for item in grid_request("search/autocomplete/" + quote(query.strip(), safe=""), self.grid_key)
                    if type(item.get("id")) is int and isinstance(item.get("name"), str)][:20]
        if route == "/api/covers":
            if not self.grid_key:
                raise ValueError("Добавьте ключ SteamGridDB в настройках источников.")
            game_id = body.get("id")
            if type(game_id) is not int or game_id <= 0:
                raise ValueError("Выберите результат поиска.")
            params = urlencode({"types": "static", "nsfw": "false", "humor": "false", "epilepsy": "false"})
            candidates = grid_request(f"grids/game/{game_id}?{params}", self.grid_key)
            covers = []
            for item in candidates:
                width, height = item.get("width"), item.get("height")
                url = item.get("url")
                if type(width) is not int or type(height) is not int or min(width, height) <= 0:
                    continue
                if not allowed_image(url, {GRID_HOST}) or urlsplit(url).path.lower().endswith((".gif", ".apng")):
                    continue
                thumb = item.get("thumb")
                covers.append({"url": url, "preview": thumb if allowed_image(thumb, {GRID_HOST}) else url,
                               "width": width, "height": height})
            return sorted(covers, key=lambda item: item["width"] >= item["height"])[:48]
        if route == "/api/launchbox":
            return self.launchbox(body.get("id"), body.get("databaseId"), body.get("query"))
        if route == "/api/save":
            return self.save(body)
        raise ValueError("Неизвестное действие.")

    def keys(self):
        return {"grid": bool(self.grid_key)}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, data, content_type, status=HTTPStatus.OK):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; "
                         "img-src 'self' data: https://cdn2.steamgriddb.com https://images.launchbox-app.com; "
                         "frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(data)

    def json(self, result, status=HTTPStatus.OK):
        self.reply(json.dumps(result, ensure_ascii=False).encode(), "application/json; charset=utf-8", status)

    def allowed_host(self):
        return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

    def do_GET(self):
        if not self.allowed_host():
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        editor = self.server.editor
        try:
            url = urlsplit(self.path)
            route = url.path
            if route == "/api/queue":
                self.json({**editor.queue(), "token": editor.token, "keys": editor.keys()})
            elif route in {"/", "/editor.js", "/editor.css"}:
                file = STATIC / (route[1:] or "index.html")
                self.reply(file.read_bytes(), mimetypes.guess_type(file)[0] + "; charset=utf-8")
            elif match := re.fullmatch(r"/image/([a-z0-9._-]+)/([a-z0-9-]+)", route):
                game_id, slot = match.groups()
                folder, card, _ = editor.read(game_id)
                images = detect_images(folder, lambda _: None, card.get("images"))
                if slot not in images:
                    self.send_error(HTTPStatus.NOT_FOUND)
                    return
                path = inside(folder, images[slot])
                if path.stat().st_size > IMAGE_LIMIT:
                    raise ValueError("Изображение слишком большое.")
                self.reply(path.read_bytes(), mimetypes.guess_type(path)[0])
            else:
                self.send_error(HTTPStatus.NOT_FOUND)
        except (OSError, ValueError) as error:
            self.json({"error": str(error)}, HTTPStatus.BAD_REQUEST)

    def do_POST(self):
        editor = self.server.editor
        origin = f"http://127.0.0.1:{self.server.server_port}"
        if (not self.allowed_host() or self.headers.get("Origin", origin) != origin
                or not secrets.compare_digest(self.headers.get("X-Retro-Editor", "").encode(), editor.token.encode())):
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            limit = SAVE_LIMIT if self.path == "/api/save" else API_LIMIT
            if not 0 < length <= limit or self.headers.get_content_type() != "application/json":
                raise ValueError("Неверный формат запроса.")
            body = json.loads(self.rfile.read(length))
            if not isinstance(body, dict):
                raise ValueError("Неверный формат запроса.")
            self.json(editor.action(self.path, body))
        except HTTPError as error:
            self.json({"error": f"Внешний сервис вернул HTTP {error.code}. Проверьте ключ, лимит или доступность сервиса."},
                      HTTPStatus.BAD_GATEWAY)
        except (URLError, TimeoutError):
            self.json({"error": "Не удалось связаться с внешним сервисом. Попробуйте ещё раз."}, HTTPStatus.BAD_GATEWAY)
        except (BadZipFile, ElementTree.ParseError, KeyError, IndexError, TypeError):
            self.json({"error": "Источник вернул данные в неожиданном формате."}, HTTPStatus.BAD_GATEWAY)
        except (OSError, ValueError) as error:
            self.json({"error": str(error)}, HTTPStatus.BAD_REQUEST)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[3], help="корень библиотеки")
    parser.add_argument("--metadata", type=Path, help="готовый архив LaunchBox Metadata.zip")
    parser.add_argument("--port", type=int, help="локальный порт, 0 — выбрать свободный автоматически")
    parser.add_argument("--no-browser", action="store_true", help="вывести адрес без открытия браузера")
    args = parser.parse_args()
    if args.port is not None and not 0 <= args.port <= 65535:
        parser.error("--port должен быть от 0 до 65535")
    root = args.root.resolve()
    try:
        editor = Editor(root, args.metadata or root / METADATA_CACHE)
        port = args.port if args.port is not None else 8765
        try:
            server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
        except OSError as error:
            if error.errno != errno.EADDRINUSE:
                raise
            if args.port is not None:
                raise ValueError(f"Порт {port} занят. Запусти без --port или укажи другой порт.") from error
            server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        with server:
            server.editor = editor
            url = f"http://127.0.0.1:{server.server_port}/"
            print(f"Редактор библиотеки: {url}", flush=True)
            if not args.no_browser:
                webbrowser.open(url)
            server.serve_forever()
    except KeyboardInterrupt:
        print("\nРедактор закрыт.")
    except (OSError, ValueError) as error:
        print(f"Ошибка запуска: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

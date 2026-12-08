"""Regression checks for file paths, isolated metadata failures, and snapshots."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

from system.tools._shared.catalog import (
    card_html, check_emulation, content_paths, inside, parse_card, read_card, read_catalog, read_site_config,
)
from system.tools.editor.edit_library import Editor
from system.tools.metadata.import_metadata import LEGACY_REFERENCE, enrich, new_card, read_archive, title_key

ROOT = Path(__file__).resolve().parents[1]


class CatalogTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.site = Path(self.directory.name)
        config = self.site / "system/web/site-config.js"
        config.parent.mkdir(parents=True)
        config.write_text((ROOT / "web/site-config.js").read_text(), encoding="utf-8")
        self.put("library/psx/platform.json", {
            "schemaVersion": 1, "id": "psx", "title": "PlayStation",
            "emulation": {"enabled": True, "adapter": "emulatorjs", "core": "pcsx_rearmed", "controller": "dualshock"},
        })

    def put(self, name, data):
        file = self.site / name
        file.parent.mkdir(parents=True, exist_ok=True)
        payload = json.dumps(data, ensure_ascii=False)
        if file.suffix == ".html":
            payload = '<script type="application/json" id="game-data">' + payload + '</script>'
        file.write_text(payload, encoding="utf-8")

    def test_portable_site_config(self):
        config = read_site_config(self.site)
        self.assertEqual(config["player"]["emulatorVersion"], "4.2.3")
        overrides = {"title": "My Games", "language": "en", "logo": "local/assets/logo.webp",
                     "player": {"emulatorVersion": "4.2.4-beta.1"}}
        local = self.site / "local/config.js"
        local.parent.mkdir()
        local.write_text("window.RETRO_SITE_OVERRIDES = " + json.dumps(overrides) + ";", encoding="utf-8")
        config.update(title="My Games", language="en", logo="local/assets/logo.webp")
        config["player"]["emulatorVersion"] = "4.2.4-beta.1"
        self.assertEqual(read_catalog(self.site)[0], config)
        local.write_text('window.RETRO_SITE_OVERRIDES = {"player":{"emulatorVersion":"../escape"}};')
        with self.assertRaises(ValueError):
            read_site_config(self.site)

    def test_examples_use_the_shared_card_template(self):
        examples = ROOT / "examples"
        for name, platform_id in (("01-single", "nes"), ("02-psx-discs", "psx"), ("03-dos", "dos")):
            with self.subTest(example=name):
                source = examples / f"{name}.game.html"
                card = read_card(source)
                platform = json.loads((examples / "platforms" / f"{platform_id}.json").read_text())
                check_emulation(platform, card)
                self.assertEqual(source.read_text(), card_html(card))
        card = read_card(examples / "02-psx-discs.game.html")
        playlist = (examples / "Example.m3u.txt").read_text().splitlines()
        self.assertEqual(card["content"]["files"], [card["content"]["entry"], *playlist])

    def game(self, folder, game_id, entry, files=None):
        content = {"kind": "disc-set" if files else "single", "entry": entry}
        if files:
            content["files"] = files
        self.put(f"library/psx/{folder}/game.html", {
            "schemaVersion": 1, "id": game_id, "title": "Test", "content": content,
        })
        return self.site / f"library/psx/{folder}"

    def test_unicode_exact_case_and_symlink_rejection(self):
        folder = self.game("disc", "disc", "Из пробела (№) #100%+.pbp")
        name = "Из пробела (№) #100%+.pbp"
        (folder / name).write_bytes(b"fixture")
        _, _, games, errors, _ = read_catalog(self.site)
        self.assertEqual(errors, [])
        self.assertEqual(games[0]["available"], [name])
        for unsafe in ("../disk", "dir/../disk", "/etc/passwd", "C:/image", "https://host/file", "a\u0000b", ".hidden", "dir\\file"):
            with self.subTest(path=unsafe), self.assertRaises(ValueError):
                inside(folder, unsafe)
        with self.assertRaises(ValueError):
            inside(folder, name.lower())
        (folder / "link.pbp").symlink_to(folder / name)
        with self.assertRaises(ValueError):
            inside(folder, "link.pbp")

    def test_composite_checks_dependencies_and_wrong_case(self):
        folder = self.game("disc", "disc", "set.m3u", ["set.m3u", "parts/start.cue", "parts/Track.bin"])
        (folder / "parts").mkdir()
        (folder / "set.m3u").write_text("# comment\nparts/start.cue\n")
        (folder / "parts/start.cue").write_text('FILE "Track.bin" BINARY\n')
        (folder / "parts/Track.bin").touch()
        game_path = folder / "game.html"
        game = read_card(game_path)
        game["emulation"] = {"controller": "standard"}
        self.put("library/psx/disc/game.html", game)
        _, platforms, games, errors, _ = read_catalog(self.site)
        self.assertEqual(errors, [])
        self.assertEqual(len(games), 1)
        self.assertEqual(check_emulation(platforms[0])["controller"], "dualshock")
        self.assertEqual(check_emulation(platforms[0], games[0]["game"])["controller"], "standard")
        (folder / "parts/start.cue").write_text('FILE "track.bin" BINARY\n')
        self.assertIn("регистр", read_catalog(self.site)[3][0])
        with self.assertRaises(ValueError):
            content_paths(dict(kind="disc-set", entry="one.cue", files=["empty.bin"]))

    def test_bad_json_and_duplicate_do_not_hide_valid_game(self):
        folder = self.game("a", "unique", "rom.pbp")
        (folder / "rom.pbp").touch()
        self.game("b", "unique", "rom.pbp")
        bad = self.game("c", "invalid", "rom.pbp") / "game.html"
        bad.write_text("{")
        _, _, games, errors, _ = read_catalog(self.site)
        self.assertEqual(len(games), 1)
        self.assertEqual(len(errors), 2)
        self.assertIn("повтор ID", errors[0])

    def test_card_html_preserves_markup_in_descriptions_as_data(self):
        game = {"schemaVersion": 1, "id": "test", "title": "Test", "description": "</script><img src=a> &",
                "content": {"kind": "single", "entry": "test.nes"}}
        html = card_html(game)
        self.assertNotIn("<img", html)
        self.assertEqual(html.count("<script defer src="), 1)
        self.assertLess(html.index("interface.css"), html.index("/app/shell.js"))
        self.assertEqual(parse_card(html), game)

    def test_editor_updates_card_and_compact_index(self):
        folder = self.game("disc", "disc", "rom.pbp")
        (folder / "rom.pbp").touch()
        editor = Editor(self.site, self.site / "Metadata.zip")
        _, _, revision = editor.read("disc")
        editor.save({"id": "disc", "revision": revision, "description": "A long description"})
        self.assertEqual(read_card(folder / "game.html")["description"], "A long description")
        index = (self.site / "local/catalog.js").read_text()
        self.assertIn('"folder":"psx/disc"', index)
        self.assertNotIn("A long description", index)

    def test_images_are_optional_and_precedence_is_stable(self):
        folder = self.game("a", "unique", "rom.pbp")
        (folder / "rom.pbp").touch()
        (folder / "cover.JPG").write_bytes(b"\xff\xd8\xff")
        (folder / "cover.png").write_bytes(b"\x89PNG\r\n\x1a\n")
        (folder / "screenshot-04.png").touch()
        _, _, games, errors, warnings = read_catalog(self.site)
        self.assertEqual(errors, [])
        self.assertEqual(games[0]["images"], {"cover": "cover.png"})
        self.assertEqual(len(warnings), 2)
        (folder / "cover.png").unlink()
        self.assertEqual(read_catalog(self.site)[2][0]["images"], {"cover": "cover.JPG"})

    def test_declared_images_are_resolved_inside_the_game(self):
        folder = self.game("artwork", "artwork", "rom.pbp")
        (folder / "rom.pbp").touch()
        (folder / "cover.jpg").write_bytes(b"\xff\xd8\xff")
        (folder / "art").mkdir()
        (folder / "art/front.png").write_bytes(b"\x89PNG\r\n\x1a\n")
        card = read_card(folder / "game.html")
        card["images"] = {"cover": "art/front.png", "screenshot-01": "art/missing.png"}
        self.put("library/psx/artwork/game.html", card)
        _, _, games, errors, warnings = read_catalog(self.site)
        self.assertEqual(errors, [])
        self.assertEqual(games[0]["images"], {"cover": "art/front.png"})
        self.assertIn("art/missing.png", warnings[0])
        card["images"]["cover"] = "../cover.jpg"
        self.put("library/psx/artwork/game.html", card)
        self.assertIn("images.cover", read_catalog(self.site)[3][0])

    def test_import_keeps_existing_card_and_cover(self):
        folder = self.game("disc", "disc", "rom.pbp")
        (folder / "rom.pbp").touch()
        (folder / "cover.jpg").write_bytes(b"\xff\xd8\xff")
        card = read_card(folder / "game.html")
        card.update(description="Моё описание", descriptionFormat="markdown",
                    sources=[LEGACY_REFERENCE + "12", "https://example.com/game"])
        archive = self.site / "Metadata.zip"
        with ZipFile(archive, "w") as metadata:
            metadata.writestr("Metadata.xml", """
                <LaunchBox>
                  <Game><DatabaseID>12</DatabaseID><Platform>Sony Playstation</Platform>
                    <Name>Game, The</Name><Overview>External description</Overview><ReleaseDate>1998-01-01</ReleaseDate>
                  </Game>
                  <GameAlternateName><DatabaseID>12</DatabaseID><AlternateName>Alt Name</AlternateName></GameAlternateName>
                  <GameImage><DatabaseID>12</DatabaseID><Type>Box - Front</Type><FileName>front.png</FileName></GameImage>
                  <GameImage><DatabaseID>12</DatabaseID><Type>Screenshot - Gameplay</Type><FileName>shot.jpg</FileName></GameImage>
                </LaunchBox>
            """)
        records, names, aliases, images = read_archive(archive, {"Sony Playstation"}, {"alt name"})
        self.assertEqual(names["Sony Playstation", title_key("The Game")], ["12"])
        self.assertEqual(aliases["Sony Playstation", "alt name"], ["12"])
        self.assertEqual(enrich(folder, card, records["12"], images["12"], False), (1, []))
        self.assertFalse((folder / "screenshot-01.png").exists())
        with (
            patch("system.tools._shared.artwork.shutil.which", return_value=None),
            patch("system.tools.metadata.import_metadata.fetch",
                  side_effect=lambda _, __, stream: stream.write(b"\x89PNG\r\n\x1a\n")) as download,
        ):
            self.assertEqual(enrich(folder, card, records["12"], images["12"], True), (1, []))
            self.assertEqual(enrich(folder, card, records["12"], images["12"], True), (0, []))
        self.assertEqual(download.call_count, 1)
        self.assertEqual((folder / "cover.jpg").read_bytes(), b"\xff\xd8\xff")
        self.assertEqual((folder / "screenshot-01.png").read_bytes(), b"\x89PNG\r\n\x1a\n")
        updated = read_card(folder / "game.html")
        self.assertEqual((updated["description"], updated["descriptionFormat"], updated["year"]),
                         ("Моё описание", "markdown", 1998))
        self.assertEqual(updated["sources"], ["https://example.com/game"])
        self.assertEqual(updated["metadata"], {"launchboxId": 12})
        self.assertEqual(updated["images"], {"cover": "cover.jpg", "screenshot-01": "screenshot-01.png"})

    def test_import_preserves_unmatched_image_paths_and_existing_files(self):
        folder = self.game("disc", "disc", "rom.pbp")
        card = read_card(folder / "game.html")
        card["images"] = {"screenshot-03": "art/later.png"}
        cover = b"\x89PNG\r\n\x1a\nold"
        (folder / "cover.png").write_bytes(cover)
        with (
            patch("system.tools._shared.artwork.shutil.which", return_value=None),
            patch("system.tools.metadata.import_metadata.fetch",
                  side_effect=lambda _, __, stream: stream.write(cover[:-3] + b"new")),
            patch("system.tools.metadata.import_metadata.sys.stderr"),
        ):
            self.assertEqual(enrich(folder, card, None, [("Box - Front", "", "front.png")], True), (1, []))
        self.assertEqual((folder / "cover.png").read_bytes(), cover)
        updated = read_card(folder / "game.html")
        self.assertEqual(updated["images"], {"cover": "cover.png", "screenshot-03": "art/later.png"})

    def test_import_enables_chd_playlist_and_checks_dependencies(self):
        folder = self.site / "library/psx/Disc_Set"
        folder.mkdir()
        (folder / "set.m3u").write_text("first_[T-Rus_Test].chd\nsecond_[T-Rus_Test].chd\n")
        (folder / "first_[T-Rus_Test].chd").touch()
        (folder / "second_[T-Rus_Test].chd").touch()
        card = new_card(folder, "psx")
        self.assertEqual(card["content"]["kind"], "disc-set")
        self.assertEqual(card["content"]["entry"], "set.m3u")
        self.assertEqual(card["content"]["files"], ["set.m3u", "first_[T-Rus_Test].chd", "second_[T-Rus_Test].chd"])
        self.assertNotIn("emulation", card)
        self.assertEqual(card["tags"], ["Перевод Test"])
        (folder / "second_[T-Rus_Test].chd").unlink()
        with self.assertRaisesRegex(ValueError, "отсутствует на диске"):
            new_card(folder, "psx")


if __name__ == "__main__":
    unittest.main()

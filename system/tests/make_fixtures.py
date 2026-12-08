"""Create original synthetic test cartridges in a separate scratch directory."""
import argparse
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from system.tools._shared.catalog import card_html, read_card  # noqa: E402

FIXTURE_LIBRARY = Path(__file__).with_name("fixtures") / "library"
DEMO_GAMES = {
    "dos": "terminal-zero", "dreamcast": "cloud-clippers", "gb": "crystal-depths",
    "gbc": "dune-courier", "megadrive": "night-shift", "nes": "lunar-outpost",
    "psx": "harbor-signal", "snes": "jade-ruins",
}


def nes_fixture():
    """On boot, show purple or green based on battery RAM; write it after 180 vblanks."""
    code = bytearray()
    labels = {}
    branches = []

    def emit(hex_bytes):
        code.extend(bytes.fromhex(hex_bytes))

    def label(name):
        labels[name] = len(code)

    def branch(opcode, destination):
        code.append(opcode)
        branches.append((len(code), destination, False))
        code.append(0)

    def jump(destination):
        code.append(0x4c)
        branches.append((len(code), destination, True))
        code.extend((0, 0))

    emit("78 d8 a2 ff 9a e8 8e 00 20 8e 01 20 2c 02 20")
    label("warmup")
    emit("2c 02 20")
    branch(0x10, "warmup")
    emit("ad 00 60 c9 a5")
    branch(0xf0, "green")
    emit("a2 24")
    jump("draw")
    label("green")
    emit("a2 29")
    label("draw")
    emit("a9 3f 8d 06 20 a9 00 8d 06 20 8e 07 20 8d 06 20 8d 06 20")
    emit("a9 0a 8d 01 20 a0 b4")
    label("wait")
    emit("2c 02 20")
    branch(0x10, "wait")
    emit("88")
    branch(0xd0, "wait")
    emit("a9 a5 8d 00 60")
    label("forever")
    jump("forever")
    for at, destination, absolute in branches:
        if absolute:
            code[at:at + 2] = (0x8000 + labels[destination]).to_bytes(2, "little")
        else:
            code[at] = (labels[destination] - at - 1) & 0xff
    program = code + bytes(16378 - len(code)) + b"\x00\x80" * 3
    return b"NES\x1a\x01\x01\x02" + bytes(9) + program + bytes(8192)



def snes_fixture():
    rom = bytearray(32768)
    # Draw the CGRAM backdrop on a LoROM cartridge.
    code = bytes.fromhex("78 d8 a9 80 8d 00 21 9c 21 21 a9 e0 8d 22 21 a9 03 8d 22 21 a9 0f 8d 00 21 80 fe")
    rom[:len(code)] = code
    rom[0x7fc0:0x7fd5] = b"RETRO CHANNEL 03 TEST"
    rom[0x7fd5:0x7fdc] = bytes((0x20, 0, 5, 0, 1, 0x33, 0))
    rom[0x7ffc:0x7ffe] = b"\x00\x80"
    checksum = (sum(rom) + 0x1fe) & 0xffff
    rom[0x7fdc:0x7fe0] = (checksum ^ 0xffff).to_bytes(2, "little") + checksum.to_bytes(2, "little")
    return rom


def gb_fixture(color):
    rom = bytearray(32768)
    # Boot directly without firmware, draw a tile, and stop.
    rom[0x100:0x104] = b"\x00\xc3\x50\x01"
    rom[0x134:0x140] = b"RETRO TEST  "
    rom[0x143] = 0x80 if color else 0
    header = rom[0x134:0x14d]
    rom[0x14d] = (-sum(header) - len(header)) & 0xff
    code = bytes.fromhex("f3 af e0 40 3e e4 e0 47 21 00 80 06 10 3e ff 22 05 20 fc 3e 91 e0 40 18 fe")
    rom[0x150:0x150 + len(code)] = code
    return rom


def megadrive_fixture():
    rom = bytearray(32768)
    rom[:8] = bytes.fromhex("00 ff fe 00 00 00 02 00")
    rom[0x100:0x110] = b"SEGA MEGA DRIVE "
    rom[0x120:0x130] = b"RETRO CHANNEL 03"
    rom[0x150:0x160] = b"RETRO CHANNEL 03"
    rom[0x1a4:0x1a8] = (len(rom) - 1).to_bytes(4, "big")
    rom[0x1a8:0x1b0] = bytes.fromhex("00 ff 00 00 00 ff ff ff")
    rom[0x1f0] = ord("U")
    code = bytes.fromhex(
        "46 fc 27 00 23 fc 53 45 47 41 00 a1 40 00 33 fc 80 04 00 c0 00 04"
        " 33 fc 81 44 00 c0 00 04 23 fc c0 00 00 00 00 c0 00 04 33 fc 00 e0 00 c0 00 00 60 fe"
    )
    rom[0x200:0x200 + len(code)] = code
    checksum = sum(int.from_bytes(rom[i:i + 2], "big") for i in range(0x200, len(rom), 2)) & 0xffff
    rom[0x18e:0x190] = checksum.to_bytes(2, "big")
    return rom


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path, help="New scratch directory, outside the project")
    args = parser.parse_args()
    path = args.destination.resolve()
    if path == ROOT or ROOT in path.parents or path.exists():
        parser.error("Use a new directory outside the project.")
    path.mkdir(parents=True)
    shutil.copyfile(ROOT / "index.html", path / "index.html")
    for name in ("web", "server"):
        shutil.copytree(ROOT / "system" / name, path / "system" / name,
                        ignore=shutil.ignore_patterns(".DS_Store", ".env", "access.conf"))
    runtime = ROOT / "emulators/emulatorjs"
    if runtime.is_dir():
        shutil.copytree(runtime, path / "emulators/emulatorjs", ignore=shutil.ignore_patterns(".DS_Store"))
    for platform, folder in DEMO_GAMES.items():
        relative = Path(platform) / folder
        shutil.copytree(FIXTURE_LIBRARY / relative, path / "library" / relative)
        shutil.copyfile(ROOT / "system/examples/platforms" / f"{platform}.json",
                        path / "library" / platform / "platform.json")
    slug = "lunar-outpost"
    folder = path / "library/nes" / slug
    source = folder / "game.html"
    data = read_card(source)
    filename = "Тест (Save) #100%+.nes"
    data["content"]["entry"] = filename
    source.write_text(card_html(data), encoding="utf-8")
    (folder / filename).write_bytes(nes_fixture())

    for folder, data in [
        ("snes/jade-ruins", snes_fixture()), ("megadrive/night-shift", megadrive_fixture()),
        ("gb/crystal-depths", gb_fixture(False)), ("gbc/dune-courier", gb_fixture(True)),
    ]:
        game_dir = path / "library" / folder
        game = read_card(game_dir / "game.html")
        (game_dir / game["content"]["entry"]).write_bytes(data)

    dos = path / "library/dos/terminal-zero/Terminal Zero.dosz"
    # COM creates a data file, writes the letter X and waits for a key.
    program = bytes.fromhex(
        "ba 29 01 31 c9 b4 3c cd 21 89 c3 ba 36 01 b9 01 00"
        " b4 40 cd 21 b4 3e cd 21 ba 37 01 b4 09 cd 21"
        " 31 c0 cd 16 b8 00 4c cd 21"
    ) + b"PROGRESS.DAT\0XFILE WRITTEN$"
    with zipfile.ZipFile(dos, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("TEST.COM", program)
        archive.writestr("DOSBOX.BAT", "@echo off\r\nif exist PROGRESS.DAT echo RESTORED\r\nTEST.COM\r\n")
    subprocess.run([
        sys.executable, "-B", "-m", "system.tools.catalog.build_catalog", "--root", str(path),
        "--allow-missing-content",
    ], check=True, cwd=ROOT)
    print(path)


if __name__ == "__main__":
    main()

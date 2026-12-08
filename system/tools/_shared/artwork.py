"""Shared image encoding for the library editor and metadata importer."""
import shutil
import subprocess
import tempfile
from pathlib import Path


def image_extension(data):
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    raise ValueError("Неподдерживаемый формат изображения. Выберите PNG, JPG или WebP.")


def encode_artwork(slot, data):
    """Encode artwork using cwebp when installed, preserving already encoded WebP."""
    suffix = image_extension(data)
    encoder = shutil.which("cwebp")
    if not encoder or suffix == ".webp":
        return suffix, data
    if slot == "cover":
        options = ["-preset", "picture", "-q", "85", "-sharp_yuv", "-m", "5"]
    elif suffix == ".png":
        options = ["-lossless", "-exact", "-z", "6"]
    else:
        options = ["-preset", "picture", "-q", "92", "-sharp_yuv", "-m", "5"]
    with tempfile.TemporaryDirectory(prefix="retro-artwork-") as folder:
        source = Path(folder) / ("input" + suffix)
        source.write_bytes(data)
        try:
            result = subprocess.run(
                [encoder, "-quiet", *options, "-metadata", "icc,exif", "-o", "-", str(source)],
                capture_output=True, timeout=45, check=True,
            )
        except (OSError, subprocess.SubprocessError) as error:
            raise ValueError(f"Не удалось конвертировать {slot} в WebP.") from error
    if image_extension(result.stdout) != ".webp":
        raise ValueError(f"Конвертер вернул неверный формат для {slot}.")
    return ".webp", result.stdout

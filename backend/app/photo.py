"""Validate new photographs and store only a normalized, metadata-free JPEG."""
import base64
import binascii
from io import BytesIO

from fastapi import HTTPException
from PIL import Image, ImageOps, UnidentifiedImageError


def clean_photo(value):
    formats = {"data:image/jpeg;base64": "JPEG", "data:image/png;base64": "PNG", "data:image/webp;base64": "WEBP"}
    try:
        prefix, payload = value.split(",", 1)
        with Image.open(BytesIO(base64.b64decode(payload, validate=True)), formats=list(formats.values())) as photo:
            if photo.format != formats.get(prefix) or photo.width * photo.height > 4_000_000 or getattr(photo, "is_animated", False):
                raise ValueError("unsupported photo")
            photo.load()
            pixels = ImageOps.exif_transpose(photo).convert("RGB")
            pixels.thumbnail((1024, 1024))
            pixels.info.clear()
            for quality in (80, 65, 45):
                output = BytesIO()
                pixels.save(output, "JPEG", quality=quality)
                encoded = base64.b64encode(output.getvalue()).decode("ascii")
                if len(encoded) + 23 <= 350_000:
                    return "data:image/jpeg;base64," + encoded
    except (ValueError, OSError, SyntaxError, binascii.Error, UnidentifiedImageError, Image.DecompressionBombError):
        pass
    raise HTTPException(422, "Choose a valid, non-animated JPEG, PNG or WebP photo up to four megapixels.")

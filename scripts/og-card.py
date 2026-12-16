"""Generate public/og-card.png, the 1200x630 card shown when the page is shared.

A one-time asset; rerun after a branding change:  python scripts/og-card.py
Downloads the brand fonts from the Google Fonts repository at run time.
"""
import io
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "og-card.png"
BADGE = ROOT / "src" / "assets" / "wpr-typewriter-badge.png"

SPRUCE = (22, 48, 44)
MINT = (165, 220, 209)
CREAM = (243, 239, 228)
SOFT = (195, 198, 189)
# The road condition colors, as spokes of the same network graphic the page shows.
GREEN, BLUE, MAGENTA, BLACK = (35, 115, 74), (42, 99, 189), (194, 50, 140), (20, 20, 20)

FRAUNCES = "https://raw.githubusercontent.com/google/fonts/main/ofl/fraunces/Fraunces%5BSOFT%2CWONK%2Copsz%2Cwght%5D.ttf"
PUBLIC_SANS = "https://raw.githubusercontent.com/google/fonts/main/ofl/publicsans/PublicSans%5Bwght%5D.ttf"


def fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request) as response:
        return response.read()


def font(data: bytes, size: int, weight: float, optical: float | None = None) -> ImageFont.FreeTypeFont:
    """A variable font at one weight (and optical size, where the face has that axis)."""
    face = ImageFont.truetype(io.BytesIO(data), size)
    values = []
    for axis in face.get_variation_axes():
        name = axis["name"].decode() if isinstance(axis["name"], bytes) else axis["name"]
        if "Weight" in name:
            values.append(weight)
        elif "Optical" in name and optical is not None:
            values.append(optical)
        else:
            values.append(axis["default"])
    face.set_variation_by_axes(values)
    return face


def spoke(draw: ImageDraw.ImageDraw, start, end, colors, thin: bool = False):
    """A route: cream casing, then equal runs of each condition color."""
    casing, line = (30, 16) if thin else (46, 28)
    half = casing // 2
    draw.line([start, end], fill=CREAM, width=casing)
    for cap in (start, end):
        draw.ellipse([cap[0] - half, cap[1] - half, cap[0] + half, cap[1] + half], fill=CREAM)
    for index, color in enumerate(colors):
        a = [start[i] + (end[i] - start[i]) * index / len(colors) for i in (0, 1)]
        b = [start[i] + (end[i] - start[i]) * (index + 1) / len(colors) for i in (0, 1)]
        draw.line([tuple(a), tuple(b)], fill=color, width=line)


def main() -> None:
    fraunces, sans = fetch(FRAUNCES), fetch(PUBLIC_SANS)
    scale = 2  # draw large, shrink once, for clean edges
    image = Image.new("RGB", (1200 * scale, 630 * scale), SPRUCE)
    draw = ImageDraw.Draw(image)
    s = lambda v: int(v * scale)

    hub = (s(930), s(262))
    # The five nearby towns first, so the long corridors draw over them at the hub.
    for end, colors in (
        ((1030, 110), (GREEN, BLUE)),
        ((1072, 178), (GREEN, GREEN)),
        ((772, 150), (BLUE, GREEN)),
        ((790, 380), (GREEN, GREEN)),
        ((856, 430), (GREEN, BLUE)),
    ):
        spoke(draw, hub, (s(end[0]), s(end[1])), colors, thin=True)
    for end, colors in (
        ((930, 60), (MAGENTA, BLACK, BLACK)),
        ((930, 452), (BLUE, GREEN, GREEN, GREEN)),
        ((700, 262), (BLUE, GREEN, GREEN)),
        ((1146, 306), (GREEN, GREEN, GREEN)),
    ):
        spoke(draw, hub, (s(end[0]), s(end[1])), colors)
    spoke(draw, (s(930), s(312)), (s(1124), s(398)), (GREEN, GREEN))
    draw.ellipse([hub[0] - s(17), hub[1] - s(17), hub[0] + s(17), hub[1] + s(17)], fill=CREAM, outline=SPRUCE, width=s(6))

    kicker = font(sans, s(22), 700)
    draw.text((s(70), s(96)), "LIVE ROAD CONDITIONS  ·  WAUSAU, WISCONSIN", font=kicker, fill=MINT)
    title = font(fraunces, s(84), 600, optical=144)
    for line, y in (("How are the", 150), ("roads right", 244), ("now?", 338)):
        draw.text((s(66), s(y)), line, font=title, fill=CREAM)
    dek = font(sans, s(25), 400)
    draw.text((s(70), s(462)), "Conditions, cameras and the snow forecast for", font=dek, fill=SOFT)
    draw.text((s(70), s(496)), "central Wisconsin and ten routes out of Wausau.", font=dek, fill=SOFT)

    # Highway centerline along the foot, as on the page.
    for x in range(0, 1200, 54):
        draw.rectangle([s(x), s(584), s(x + 30), s(588)], fill=MINT)

    image = image.resize((1200, 630), Image.LANCZOS)
    badge = Image.open(BADGE).convert("RGB").resize((76, 76), Image.LANCZOS)
    mask = Image.new("L", (76, 76), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, 75, 75], fill=255)
    image.paste(badge, (1054, 500), mask)
    name = font(sans, 20, 700)
    ImageDraw.Draw(image).text((1040, 538), "Wausau Pilot & Review", font=name, fill=CREAM, anchor="rm")
    image.save(OUT, optimize=True)
    print(f"Wrote {OUT}")


if __name__ == "__main__":
    main()

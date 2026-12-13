#!/usr/bin/env python3
"""Generate Metronode app icons + og-image from the same geometry as
public/favicon.svg. Re-run after any logo tweak:

    uv run --with pillow python3 scripts/make_icons.py

Outputs:
    public/apple-touch-icon.png   180x180
    public/icons/icon-192.png     192x192
    public/icons/icon-512.png     512x512
    public/og-image.png           1200x630
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
PUB = ROOT / "public"

BG = (10, 10, 10)
AMBER = (245, 158, 11)
BODY = (20, 20, 20)
SLOT = (38, 38, 38)
SUP = 4  # supersample factor for anti-aliasing


def _round_line(d, x1, y1, x2, y2, w, fill):
    """Thick line with round caps."""
    d.line([(x1, y1), (x2, y2)], fill=fill, width=int(w))
    r = w / 2
    for (x, y) in ((x1, y1), (x2, y2)):
        d.ellipse([x - r, y - r, x + r, y + r], fill=fill)


def draw_icon(size: int) -> Image.Image:
    """Draw the 128-unit-grid logo into a `size` px square, supersampled."""
    s = size * SUP
    k = s / 128.0
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # rounded tile
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=28 * k, fill=BG)

    # metronome body (pyramid with rounded joins)
    pts = [(46, 100), (58, 26), (70, 26), (82, 100)]
    d.polygon([(x * k, y * k) for x, y in pts], fill=BODY)
    w = 6 * k
    for i in range(4):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % 4]
        d.line([(x1 * k, y1 * k), (x2 * k, y2 * k)], fill=AMBER, width=int(w))
        r = w / 2
        d.ellipse([x1 * k - r, y1 * k - r, x1 * k + r, y1 * k + r], fill=AMBER)

    # base foot
    d.rounded_rectangle([40 * k, 98 * k, 88 * k, 110 * k], radius=6 * k, fill=AMBER)

    # pendulum slot
    _round_line(d, 62 * k, 88 * k, 66 * k, 40 * k, 8 * k, SLOT)

    # swing arc: sample the same quadratic bezier as the SVG (P0,C,P2)
    p0, c, p2 = (101, 42), (108, 28), (104, 15)
    bez = [
        (
            ((1 - u) ** 2 * p0[0] + 2 * (1 - u) * u * c[0] + u**2 * p2[0]) * k,
            ((1 - u) ** 2 * p0[1] + 2 * (1 - u) * u * c[1] + u**2 * p2[1]) * k,
        )
        for u in [i / 24 for i in range(25)]
    ]
    ARC = (245, 158, 11, 191)  # = SVG opacity 0.75
    d.line(bez, fill=ARC, width=int(4 * k), joint="curve")
    r = 2 * k
    d.ellipse([bez[0][0] - r, bez[0][1] - r, bez[0][0] + r, bez[0][1] + r], fill=ARC)
    d.ellipse([bez[-1][0] - r, bez[-1][1] - r, bez[-1][0] + r, bez[-1][1] + r], fill=ARC)

    # pendulum rod
    _round_line(d, 60 * k, 92 * k, 96 * k, 18 * k, 6.5 * k, AMBER)

    # pivot
    d.ellipse([55 * k, 87 * k, 65 * k, 97 * k], fill=BG, outline=AMBER, width=int(3 * k))

    # weight node
    d.ellipse([66.5 * k, 42.5 * k, 87.5 * k, 63.5 * k], fill=AMBER)
    d.ellipse([72.5 * k, 48.5 * k, 81.5 * k, 57.5 * k], fill=BG)

    return img.resize((size, size), Image.Resampling.LANCZOS)


def font(name: str, px: int) -> ImageFont.FreeTypeFont:
    base = "/usr/share/fonts/truetype/dejavu"
    path = f"{base}/{name}.ttf"
    return ImageFont.truetype(path, px)


def make_og() -> None:
    W, H = 1200, 630
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 6], fill=AMBER)

    icon = draw_icon(300)
    img.paste(icon, (90, 165), icon)

    x = 440
    d.text((x, 175), "Metronode", font=font("DejaVuSans-Bold", 88), fill=(224, 224, 224))
    d.text((x, 285), "Learn drums from any MIDI file", font=font("DejaVuSans", 34), fill=(154, 154, 154))
    d.text((x, 340), "even in Firefox and Safari", font=font("DejaVuSans", 34), fill=(154, 154, 154))
    d.text((x, 420), "Search · Listen · Practice · Track progress", font=font("DejaVuSans-Bold", 26), fill=AMBER)

    d.text((60, 565), "github.com/spidertje/metronode", font=font("DejaVuSansMono", 22), fill=(90, 90, 90))
    img.save(PUB / "og-image.png")


def main() -> None:
    draw_icon(180).save(PUB / "apple-touch-icon.png")
    icons = PUB / "icons"
    icons.mkdir(exist_ok=True)
    draw_icon(192).save(icons / "icon-192.png")
    draw_icon(512).save(icons / "icon-512.png")
    make_og()
    print("icons + og-image written")


if __name__ == "__main__":
    main()

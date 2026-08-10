"""Draw the Church Notes app icon and emit every Expo icon asset.

Replaces the old screenshot-cropping approach, which produced a photoreal 3D
render floating in a large empty field — at 48px that read as an illegible
smudge. This draws the mark geometrically so it fills its frame and stays
legible small.

The concept is the app itself: your own handwriting on the left page, Scripture
on the right. The right page carries the real KJV text of John 1:1-14 set in
Literata, warped into perspective, so the detail is true rather than decorative.

Brand: warm paper (#F9F7F3), ink (#1A1613), Scripture accent (#9B2C2C).

Run: python scripts/generate-app-icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

from icon_pages import notes_page, project, scripture_page

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets" / "images"
FONTS = ROOT / "node_modules" / "@expo-google-fonts" / "literata"
SERIF = str(FONTS / "400Regular" / "Literata_400Regular.ttf")
SERIF_BOLD = str(FONTS / "600SemiBold" / "Literata_600SemiBold.ttf")

PAPER = (249, 247, 243, 255)   # #F9F7F3
PAGE = (255, 255, 255, 255)
INK = (26, 22, 19, 255)        # #1A1613
ACCENT = (155, 44, 44, 255)    # #9B2C2C

SS = 4  # supersample — draw big, downscale for clean edges

# Page geometry, normalised inside the mark's box.
TOP_OUTER, TOP_CENTER = 0.16, 0.26
BOT_OUTER, BOT_CENTER = 0.66, 0.76
LX, CX, RX = 0.06, 0.5, 0.94
BLOCK = 0.055  # depth of the stacked page block


def render(size: int, scale: float, bg, mono: bool = False, with_text: bool = True) -> Image.Image:
    big = size * SS
    im = Image.new("RGBA", (big, big), bg)
    d = ImageDraw.Draw(im)

    box = big * scale
    ox = oy = (big - box) / 2.0

    def P(nx: float, ny: float) -> tuple[float, float]:
        return (ox + nx * box, oy + ny * box)

    left_page = [P(LX, TOP_OUTER), P(CX, TOP_CENTER), P(CX, BOT_CENTER), P(LX, BOT_OUTER)]
    right_page = [P(RX, TOP_OUTER), P(CX, TOP_CENTER), P(CX, BOT_CENTER), P(RX, BOT_OUTER)]

    if mono:
        # Themed-icon silhouette: one solid shape, no interior detail.
        for poly in (left_page, right_page):
            d.polygon(poly, fill=(0, 0, 0, 255))
        d.polygon(
            [P(LX, BOT_OUTER), P(CX, BOT_CENTER), P(CX, BOT_CENTER + BLOCK), P(LX, BOT_OUTER + BLOCK)],
            fill=(0, 0, 0, 255),
        )
        d.polygon(
            [P(RX, BOT_OUTER), P(CX, BOT_CENTER), P(CX, BOT_CENTER + BLOCK), P(RX, BOT_OUTER + BLOCK)],
            fill=(0, 0, 0, 255),
        )
        return im.resize((size, size), Image.LANCZOS)

    edge = max(2.0, box * 0.012)

    # Stacked page block, seen edge-on beneath each page.
    d.polygon(
        [P(LX, BOT_OUTER), P(CX, BOT_CENTER), P(CX, BOT_CENTER + BLOCK), P(LX, BOT_OUTER + BLOCK)],
        fill=INK,
    )
    d.polygon(
        [P(RX, BOT_OUTER), P(CX, BOT_CENTER), P(CX, BOT_CENTER + BLOCK), P(RX, BOT_OUTER + BLOCK)],
        fill=INK,
    )

    d.polygon(left_page, fill=PAGE, outline=INK, width=int(edge))
    d.polygon(right_page, fill=PAGE, outline=INK, width=int(edge))

    # Page contents, drawn flat then warped into perspective.
    if with_text:
        inset = 0.012
        notes_quad = [
            P(LX + inset, TOP_OUTER + inset),
            P(CX - inset, TOP_CENTER + inset),
            P(CX - inset, BOT_CENTER - inset),
            P(LX + inset, BOT_OUTER - inset),
        ]
        scripture_quad = [
            P(CX + inset, TOP_CENTER + inset),
            P(RX - inset, TOP_OUTER + inset),
            P(RX - inset, BOT_OUTER - inset),
            P(CX + inset, BOT_CENTER - inset),
        ]
        flat = (1100, 1500)
        im = Image.alpha_composite(im, project(notes_page(flat), big, notes_quad))
        im = Image.alpha_composite(
            im, project(scripture_page(flat, SERIF, SERIF_BOLD), big, scripture_quad)
        )
        d = ImageDraw.Draw(im)

    # Accent rule along each page's top edge — the one flash of Scripture red.
    d.line([P(LX, TOP_OUTER), P(CX, TOP_CENTER)], fill=ACCENT, width=int(edge * 1.6))
    d.line([P(RX, TOP_OUTER), P(CX, TOP_CENTER)], fill=ACCENT, width=int(edge * 1.6))

    # Spine + ribbon marker.
    d.line([P(CX, TOP_CENTER - 0.015), P(CX, BOT_CENTER + BLOCK)], fill=INK, width=int(edge * 1.4))
    rw = 0.019
    d.polygon(
        [
            P(CX - rw, TOP_CENTER + 0.02),
            P(CX + rw, TOP_CENTER + 0.02),
            P(CX + rw, BOT_CENTER + 0.115),
            P(CX, BOT_CENTER + 0.088),
            P(CX - rw, BOT_CENTER + 0.115),
        ],
        fill=ACCENT,
    )

    return im.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    clear = (0, 0, 0, 0)

    jobs = [
        # name, size, scale, background, mono, with_text
        ("icon.png", 1024, 0.82, PAPER, False, True),
        ("splash-icon.png", 1024, 0.62, clear, False, True),
        # Adaptive foreground: stay inside the launcher's ~66% safe zone.
        ("android-icon-foreground.png", 1024, 0.66, clear, False, True),
        ("android-icon-monochrome.png", 1024, 0.66, clear, True, False),
        # Favicon is far too small for text — keep the clean silhouette.
        ("favicon.png", 96, 0.84, PAPER, False, False),
    ]

    for name, size, scale, bg, mono, with_text in jobs:
        render(size, scale, bg, mono=mono, with_text=with_text).save(OUT / name)
        print(f"wrote {name} ({size}x{size}, scale {scale}{', text' if with_text else ''})")

    Image.new("RGBA", (1024, 1024), PAPER).save(OUT / "android-icon-background.png")
    print("wrote android-icon-background.png (1024x1024, solid paper)")


if __name__ == "__main__":
    main()

"""Page artwork for the Church Notes icon: real handwriting + real Scripture.

The right-hand page carries the actual KJV text of John 1:1-14, set in Literata
(the app's own reading serif). At 48px that resolves to texture rather than
words — same as any real book seen from across a room — but the icon is also
used large (splash, store listing, settings) and there it should reward a
closer look with something true rather than a row of meaningless dashes.
"""
from __future__ import annotations

import math

import numpy as np
from PIL import Image, ImageDraw, ImageFont

INK = (26, 22, 19, 255)
INK_SOFT = (92, 84, 76, 255)
ACCENT = (155, 44, 44, 255)

JOHN_1 = [
    (1, "In the beginning was the Word, and the Word was with God, and the Word was God."),
    (2, "The same was in the beginning with God."),
    (3, "All things were made by him; and without him was not any thing made that was made."),
    (4, "In him was life; and the life was the light of men."),
    (5, "And the light shineth in darkness; and the darkness comprehended it not."),
    (6, "There was a man sent from God, whose name was John."),
    (7, "The same came for a witness, to bear witness of the Light, that all men through him might believe."),
    (8, "He was not that Light, but was sent to bear witness of that Light."),
    (9, "That was the true Light, which lighteth every man that cometh into the world."),
    (10, "He was in the world, and the world was made by him, and the world knew him not."),
    (11, "He came unto his own, and his own received him not."),
    (12, "But as many as received him, to them gave he power to become the sons of God, even to them that believe on his name:"),
    (13, "Which were born, not of blood, nor of the will of the flesh, nor of the will of man, but of God."),
    (14, "And the Word was made flesh, and dwelt among us, (and we beheld his glory, the glory as of the only begotten of the Father,) full of grace and truth."),
]


def load_font(path: str, size: int) -> ImageFont.FreeTypeFont:
    try:
        return ImageFont.truetype(path, size)
    except Exception:
        return ImageFont.load_default()


def wrap(text: str, font: ImageFont.FreeTypeFont, width: float, first_indent: float = 0.0):
    """Greedy wrap; first line may be shortened to leave room for a verse number."""
    words, lines, cur = text.split(), [], ""
    avail = width - first_indent
    for w in words:
        trial = f"{cur} {w}".strip()
        if font.getlength(trial) <= avail or not cur:
            cur = trial
        else:
            lines.append(cur)
            cur = w
            avail = width
    if cur:
        lines.append(cur)
    return lines


def scripture_page(size: tuple[int, int], serif: str, serif_bold: str) -> Image.Image:
    """Right page — John 1, actual text."""
    W, H = size
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    mx = int(W * 0.085)
    col = W - mx * 2
    y = int(H * 0.055)

    f_kicker = load_font(serif, int(H * 0.0175))
    f_title = load_font(serif_bold, int(H * 0.055))
    f_body = load_font(serif, int(H * 0.0240))
    f_num = load_font(serif_bold, int(H * 0.0190))

    d.text((mx, y), "THE GOSPEL ACCORDING TO", font=f_kicker, fill=INK_SOFT)
    y += int(H * 0.030)
    d.text((mx, y), "JOHN 1", font=f_title, fill=INK)
    y += int(H * 0.072)

    line_h = int(H * 0.0313)
    num_gap = W * 0.030
    for num, verse in JOHN_1:
        lines = wrap(verse, f_body, col, first_indent=num_gap)
        for i, line in enumerate(lines):
            if y > H - line_h:
                return im  # page is full — a real page ends too
            if i == 0:
                d.text((mx, y + line_h * 0.12), str(num), font=f_num, fill=ACCENT)
                d.text((mx + num_gap, y), line, font=f_body, fill=INK)
            else:
                d.text((mx, y), line, font=f_body, fill=INK)
            y += line_h
        y += int(line_h * 0.12)
    return im


def notes_page(size: tuple[int, int]) -> Image.Image:
    """Left page — handwriting: uneven waves, a circled word, an underline."""
    W, H = size
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)

    mx = int(W * 0.10)
    usable = W - mx * 2
    lw = max(2, int(H * 0.0044))
    rows = 19
    top = int(H * 0.10)
    line_h = (H * 0.84) / rows
    lengths = [0.95, 0.72, 0.88, 0.60, 0.93, 0.55, 0.84, 0.68, 0.97, 0.63, 0.90, 0.50, 0.86, 0.75, 0.58]

    for i in range(rows):
        y = top + i * line_h
        x1 = mx + usable * lengths[i % len(lengths)]
        pts = []
        steps = 60
        for s in range(steps + 1):
            f = s / steps
            x = mx + (x1 - mx) * f
            wob = math.sin(f * 13.0 + i * 1.7) * (H * 0.0042)
            wob += math.sin(f * 31.0 + i) * (H * 0.0016)
            pts.append((x, y + wob))
        d.line(pts, fill=INK_SOFT, width=lw, joint="curve")

    # Circled word — the thing worth coming back to.
    cy = top + line_h * 5
    d.ellipse(
        [mx + usable * 0.16, cy - line_h * 0.52, mx + usable * 0.47, cy + line_h * 0.52],
        outline=ACCENT,
        width=max(2, int(lw * 1.15)),
    )
    # Underline under a later line.
    uy = top + line_h * 11 + line_h * 0.42
    d.line(
        [(mx + usable * 0.04, uy), (mx + usable * 0.55, uy)],
        fill=ACCENT,
        width=max(2, int(lw * 1.15)),
    )
    return im


def _coeffs(dst_quad, src_quad):
    """PERSPECTIVE coefficients mapping output coords back to the flat source."""
    m = []
    for (x, y), (u, v) in zip(dst_quad, src_quad):
        m.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        m.append([0, 0, 0, x, y, 1, -v * x, -v * y])
    A = np.array(m, dtype=float)
    B = np.array(src_quad, dtype=float).reshape(8)
    return np.linalg.solve(A, B)


def project(flat: Image.Image, canvas_size: int, quad) -> Image.Image:
    """Warp a flat page onto its quad in the icon canvas."""
    w, h = flat.size
    src = [(0, 0), (w, 0), (w, h), (0, h)]
    c = _coeffs(quad, src)
    return flat.transform((canvas_size, canvas_size), Image.PERSPECTIVE, c, Image.BICUBIC)

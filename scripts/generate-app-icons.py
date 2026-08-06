"""Crop the open-book logo from the 3D viewer screenshot and generate Expo icon assets."""
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "open-book-logo-selection.png"
OUT = ROOT / "assets" / "images"
PAPER = (249, 247, 243, 255)  # #F9F7F3 — matches app.json adaptive/splash bg


def main() -> None:
    im = Image.open(SRC).convert("RGBA")
    w, h = im.size
    print(f"source {w}x{h}")

    step = max(1, min(w, h) // 500)

    # Prefer white page pixels (the book) over full non-bg bbox (which includes UI chrome).
    minx, miny, maxx, maxy = w, h, 0, 0
    for y in range(0, h, step):
        for x in range(0, w, step):
            r, g, b, _a = im.getpixel((x, y))
            if r > 230 and g > 230 and b > 230:
                minx = min(minx, x)
                miny = min(miny, y)
                maxx = max(maxx, x)
                maxy = max(maxy, y)

    if maxx <= minx:
        raise SystemExit("Could not locate book pages in the source image")

    pad = int(0.05 * max(w, h))
    box = (
        max(0, minx - pad),
        max(0, miny - pad),
        min(w, maxx + pad),
        min(h, maxy + pad),
    )
    # Drop bottom viewer chrome if it still sneaks in (instructions / buttons).
    chrome_cut = int(h * 0.10)
    box = (box[0], box[1], box[2], min(box[3], h - chrome_cut))
    print("crop", box)

    cropped = im.crop(box)

    # Square canvas on paper background for iOS/app icon.
    side = max(cropped.size)
    square = Image.new("RGBA", (side, side), PAPER)
    ox = (side - cropped.size[0]) // 2
    oy = (side - cropped.size[1]) // 2
    square.paste(cropped, (ox, oy), cropped)

    icon = square.resize((1024, 1024), Image.Resampling.LANCZOS)
    icon_rgb = Image.new("RGB", icon.size, PAPER[:3])
    icon_rgb.paste(icon, mask=icon.split()[3])
    icon_rgb.save(OUT / "icon.png", "PNG", optimize=True)
    print("wrote icon.png 1024x1024")

    # Android adaptive foreground: logo inset ~20% so it sits in the safe zone.
    fg = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    inset = int(1024 * 0.18)
    inner = square.resize((1024 - 2 * inset, 1024 - 2 * inset), Image.Resampling.LANCZOS)
    fg.paste(inner, (inset, inset), inner)
    fg.save(OUT / "android-icon-foreground.png", "PNG", optimize=True)
    print("wrote android-icon-foreground.png")

    # Solid paper background (replace previous patterned bg).
    Image.new("RGB", (1024, 1024), PAPER[:3]).save(
        OUT / "android-icon-background.png", "PNG", optimize=True
    )
    print("wrote android-icon-background.png")

    # Simple monochrome silhouette approximation for themed icons.
    mono_src = square.convert("L").point(lambda p: 0 if p < 245 else 255)
    mono = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    mono_inner = mono_src.resize((1024 - 2 * inset, 1024 - 2 * inset), Image.Resampling.LANCZOS)
    # Black ink where content is darker than near-white.
    mono_rgba = Image.new("RGBA", mono_inner.size, (0, 0, 0, 0))
    pixels = mono_inner.load()
    out_px = mono_rgba.load()
    for yy in range(mono_inner.size[1]):
        for xx in range(mono_inner.size[0]):
            if pixels[xx, yy] < 250:
                out_px[xx, yy] = (0, 0, 0, 255)
    mono.paste(mono_rgba, (inset, inset), mono_rgba)
    mono.save(OUT / "android-icon-monochrome.png", "PNG", optimize=True)
    print("wrote android-icon-monochrome.png")

    # Splash — contained logo on paper.
    splash = Image.new("RGB", (1024, 1024), PAPER[:3])
    splash_logo = square.resize((720, 720), Image.Resampling.LANCZOS)
    sx = (1024 - 720) // 2
    sy = (1024 - 720) // 2
    splash.paste(splash_logo, (sx, sy), splash_logo)
    splash.save(OUT / "splash-icon.png", "PNG", optimize=True)
    print("wrote splash-icon.png")

    # Favicon 48x48
    fav = icon_rgb.resize((48, 48), Image.Resampling.LANCZOS)
    fav.save(OUT / "favicon.png", "PNG", optimize=True)
    print("wrote favicon.png")

    # Keep a clean master copy in assets for reference.
    square.save(OUT / "logo-open-book.png", "PNG", optimize=True)
    print("wrote logo-open-book.png")


if __name__ == "__main__":
    main()

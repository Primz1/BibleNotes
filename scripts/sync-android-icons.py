"""Push generated Expo icons into the prebuilt Android res/ mipmaps + splash."""
from __future__ import annotations

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
IMG = ROOT / "assets" / "images"
RES = ROOT / "android" / "app" / "src" / "main" / "res"
PAPER = (249, 247, 243)

# density -> (legacy launcher, adaptive layer, splash logo)
DENSITIES = {
    "mdpi": (48, 108, 288),
    "hdpi": (72, 162, 432),
    "xhdpi": (96, 216, 576),
    "xxhdpi": (144, 324, 864),
    "xxxhdpi": (192, 432, 1152),
}


def save_webp(im: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, "WEBP", quality=90, method=6)


def main() -> None:
    icon = Image.open(IMG / "icon.png").convert("RGBA")
    fg = Image.open(IMG / "android-icon-foreground.png").convert("RGBA")
    bg = Image.open(IMG / "android-icon-background.png").convert("RGBA")
    mono = Image.open(IMG / "android-icon-monochrome.png").convert("RGBA")
    splash_src = Image.open(IMG / "splash-icon.png").convert("RGBA")

    for density, (legacy, adaptive, splash) in DENSITIES.items():
        mip = RES / f"mipmap-{density}"
        # Full launcher composites (legacy + round)
        legacy_im = icon.resize((legacy, legacy), Image.Resampling.LANCZOS)
        legacy_rgb = Image.new("RGB", legacy_im.size, PAPER)
        legacy_rgb.paste(legacy_im, mask=legacy_im.split()[3])
        save_webp(legacy_rgb, mip / "ic_launcher.webp")
        save_webp(legacy_rgb, mip / "ic_launcher_round.webp")

        save_webp(fg.resize((adaptive, adaptive), Image.Resampling.LANCZOS), mip / "ic_launcher_foreground.webp")
        save_webp(bg.resize((adaptive, adaptive), Image.Resampling.LANCZOS), mip / "ic_launcher_background.webp")
        save_webp(mono.resize((adaptive, adaptive), Image.Resampling.LANCZOS), mip / "ic_launcher_monochrome.webp")

        splash_im = splash_src.resize((splash, splash), Image.Resampling.LANCZOS)
        splash_rgb = Image.new("RGB", splash_im.size, PAPER)
        splash_rgb.paste(splash_im, mask=splash_im.split()[3])
        out = RES / f"drawable-{density}" / "splashscreen_logo.png"
        out.parent.mkdir(parents=True, exist_ok=True)
        splash_rgb.save(out, "PNG", optimize=True)
        print(f"updated {density}")

    print("Android launcher + splash assets refreshed")


if __name__ == "__main__":
    main()

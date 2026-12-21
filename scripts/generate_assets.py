#!/usr/bin/env python3
"""Generate Homey App Store images, driver images, and widget previews."""

from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
FONT_REG = "/usr/share/fonts/truetype/macos/Inter-Regular.ttf"
FONT_BOLD = "/usr/share/fonts/truetype/macos/Inter-Bold.ttf"
FONT_MED = "/usr/share/fonts/truetype/macos/Inter-SemiBold.ttf"


def font(path: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(path, size)


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(len(a)))


def vertical_gradient(size, top, bottom):
    w, h = size
    img = Image.new("RGB", size, top)
    px = img.load()
    for y in range(h):
        c = lerp(top, bottom, y / max(h - 1, 1))
        for x in range(w):
            px[x, y] = c
    return img


def draw_window(draw: ImageDraw.ImageDraw, box, sky, frame):
    x0, y0, x1, y1 = box
    draw.rounded_rectangle(box, radius=18, fill=sky)
    draw.rounded_rectangle(box, radius=18, outline=frame, width=10)
    mx = (x0 + x1) // 2
    my = (y0 + y1) // 2
    draw.line((mx, y0 + 8, mx, y1 - 8), fill=frame, width=8)
    draw.line((x0 + 8, my, x1 - 8, my), fill=frame, width=8)


def draw_plant(draw: ImageDraw.ImageDraw, cx, base, scale=1.0):
    pot_w = int(70 * scale)
    pot_h = int(54 * scale)
    draw.polygon(
        [
            (cx - pot_w // 2, base - pot_h),
            (cx + pot_w // 2, base - pot_h),
            (cx + pot_w // 2 - 10, base),
            (cx - pot_w // 2 + 10, base),
        ],
        fill=(176, 92, 64),
    )
    draw.ellipse((cx - pot_w // 2 - 4, base - pot_h - 8, cx + pot_w // 2 + 4, base - pot_h + 12), fill=(196, 110, 78))
    leaves = [
        (-28, -78, 18, 46),
        (10, -92, 22, 54),
        (-8, -110, 16, 50),
        (26, -70, 16, 40),
        (-40, -58, 16, 36),
    ]
    for dx, dy, rw, rh in leaves:
        draw.ellipse(
            (
                cx + int(dx * scale) - int(rw * scale),
                base + int(dy * scale) - int(rh * scale),
                cx + int(dx * scale) + int(rw * scale),
                base + int(dy * scale) + int(rh * scale),
            ),
            fill=(46, 122, 78),
        )


def draw_station(img: Image.Image, box, with_shadow=True):
    x0, y0, x1, y1 = box
    overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    if with_shadow:
        d.rounded_rectangle((x0 + 10, y0 + 14, x1 + 10, y1 + 14), radius=18, fill=(20, 28, 24, 70))
        overlay = overlay.filter(ImageFilter.GaussianBlur(8))
        img.alpha_composite(overlay)
        overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
        d = ImageDraw.Draw(overlay)

    d.rounded_rectangle(box, radius=16, fill=(236, 232, 220, 255), outline=(70, 78, 74, 255), width=3)
    inset = 14
    screen = (x0 + inset, y0 + inset, x1 - inset, y1 - inset - 18)
    d.rounded_rectangle(screen, radius=8, fill=(232, 230, 220, 255), outline=(90, 96, 92, 255), width=2)

    sx0, sy0, sx1, sy1 = screen
    d.text((sx0 + 12, sy0 + 10), "21.4°", font=font(FONT_BOLD, max(18, (x1 - x0) // 9)), fill=(40, 48, 44, 255))
    d.text((sx0 + 12, sy0 + 42), "PM2.5  6.2", font=font(FONT_MED, max(12, (x1 - x0) // 16)), fill=(56, 92, 72, 255))
    d.text((sx0 + 12, sy0 + 64), "VOC  98", font=font(FONT_REG, max(11, (x1 - x0) // 18)), fill=(70, 78, 74, 255))

    # sparkline
    pts = []
    w = sx1 - sx0 - 24
    h = 28
    base_y = sy1 - 18
    for i in range(18):
        px = sx0 + 12 + int(i * w / 17)
        py = base_y - int((math.sin(i / 2.4) * 0.45 + 0.5) * h)
        pts.append((px, py))
    if len(pts) > 1:
        d.line(pts, fill=(46, 122, 90, 255), width=3)

    # sensor grille
    gy = y1 - 14
    for i in range(6):
        gx = x0 + 22 + i * 12
        d.ellipse((gx, gy, gx + 5, gy + 5), fill=(90, 98, 94, 255))

    img.alpha_composite(overlay)


def make_app_image(size):
    w, h = size
    base = vertical_gradient(size, (168, 198, 186), (92, 132, 118)).convert("RGBA")
    draw = ImageDraw.Draw(base)

    # floor
    draw.polygon([(0, int(h * 0.72)), (w, int(h * 0.68)), (w, h), (0, h)], fill=(122, 96, 72, 255))
    draw.rectangle((0, int(h * 0.70), w, int(h * 0.74)), fill=(150, 118, 88, 255))

    # wall panel
    draw.rectangle((0, 0, w, int(h * 0.72)), fill=(214, 206, 190, 255))
    draw.rectangle((0, int(h * 0.70), w, int(h * 0.735)), fill=(168, 132, 96, 255))

    win_w = int(w * 0.34)
    win_h = int(h * 0.46)
    draw_window(
        draw,
        (int(w * 0.08), int(h * 0.12), int(w * 0.08) + win_w, int(h * 0.12) + win_h),
        (126, 176, 206),
        (92, 78, 62),
    )
    # sunlight
    sun = Image.new("RGBA", size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(sun)
    sd.polygon(
        [
            (int(w * 0.10), int(h * 0.16)),
            (int(w * 0.38), int(h * 0.16)),
            (int(w * 0.62), int(h * 0.78)),
            (int(w * 0.18), int(h * 0.78)),
        ],
        fill=(255, 236, 190, 45),
    )
    base.alpha_composite(sun)

    draw_plant(ImageDraw.Draw(base), int(w * 0.22), int(h * 0.78), scale=w / 500)

    # shelf
    shelf_y = int(h * 0.58)
    ImageDraw.Draw(base).rounded_rectangle(
        (int(w * 0.46), shelf_y, int(w * 0.92), shelf_y + int(h * 0.035)),
        radius=4,
        fill=(120, 86, 58, 255),
    )

    station_w = int(w * 0.34)
    station_h = int(h * 0.42)
    sx0 = int(w * 0.52)
    sy0 = shelf_y - station_h + 4
    draw_station(base, (sx0, sy0, sx0 + station_w, sy0 + station_h))
    return base.convert("RGB")


def make_driver_image(size):
    w, h = size
    img = Image.new("RGBA", size, (255, 255, 255, 255))
    draw = ImageDraw.Draw(img)
    # subtle floor shadow
    shadow = Image.new("RGBA", size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.ellipse((int(w * 0.18), int(h * 0.78), int(w * 0.82), int(h * 0.90)), fill=(0, 0, 0, 40))
    img.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(10)))

    margin_x = int(w * 0.16)
    margin_y = int(h * 0.12)
    draw_station(img, (margin_x, margin_y, w - margin_x, int(h * 0.82)), with_shadow=False)

    # small SEN55 module hint under the display body
    d = ImageDraw.Draw(img)
    chip = (int(w * 0.40), int(h * 0.84), int(w * 0.60), int(h * 0.92))
    d.rounded_rectangle(chip, radius=6, fill=(48, 56, 62, 255))
    d.rectangle((int(w * 0.44), int(h * 0.865), int(w * 0.56), int(h * 0.895)), fill=(90, 160, 120, 255))
    return img.convert("RGB")


def make_widget_preview(dark: bool):
    size = 1024
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    card = (92, 180, 932, 844)
    fill = (36, 42, 48, 255) if dark else (255, 255, 255, 255)
    accent = (92, 196, 148, 255) if dark else (46, 122, 90, 255)
    muted = (92, 104, 116, 255) if dark else (214, 220, 224, 255)
    shadow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle((108, 200, 948, 864), radius=48, fill=(0, 0, 0, 50 if dark else 28))
    img.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(18)))
    d.rounded_rectangle(card, radius=48, fill=fill)

    # metric tiles
    tiles = [
        (140, 230, 430, 430),
        (454, 230, 744, 430),
        (140, 454, 332, 620),
        (348, 454, 540, 620),
        (556, 454, 748, 620),
    ]
    tile_fill = (48, 56, 64, 255) if dark else (241, 245, 243, 255)
    for box in tiles:
        d.rounded_rectangle(box, radius=28, fill=tile_fill)
        d.rounded_rectangle((box[0] + 24, box[1] + 28, box[0] + 92, box[1] + 48), radius=8, fill=muted)
        d.rounded_rectangle((box[0] + 24, box[1] + 70, box[0] + 150, box[1] + 118), radius=10, fill=accent)

    # sparkline area
    d.rounded_rectangle((140, 644, 884, 796), radius=28, fill=tile_fill)
    pts = []
    for i in range(24):
        x = 170 + i * 28
        y = 740 - int((math.sin(i / 3.1) * 0.4 + 0.45) * 70)
        pts.append((x, y))
    d.line(pts, fill=accent, width=8)
    return img


def save_png(img: Image.Image, path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, format="PNG", optimize=True)
    print(f"wrote {path} {img.size}")


def main():
    save_png(make_app_image((250, 175)), ROOT / "assets/images/small.png")
    save_png(make_app_image((500, 350)), ROOT / "assets/images/large.png")
    save_png(make_app_image((1000, 700)), ROOT / "assets/images/xlarge.png")

    save_png(make_driver_image((75, 75)), ROOT / "drivers/airquality-station/assets/images/small.png")
    save_png(make_driver_image((500, 500)), ROOT / "drivers/airquality-station/assets/images/large.png")
    save_png(make_driver_image((1000, 1000)), ROOT / "drivers/airquality-station/assets/images/xlarge.png")

    save_png(make_widget_preview(False), ROOT / "widgets/airquality-overview/preview-light.png")
    save_png(make_widget_preview(True), ROOT / "widgets/airquality-overview/preview-dark.png")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Compose a 1280x800 Chrome Web Store screenshot from the real panel capture."""
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1280, 800
PANEL_SRC = r"C:/Users/tsupa/Pictures/Screenshots/Screenshot 2026-07-03 190010.png"
ORANGE = (255, 85, 0)
BOLD = "C:/Windows/Fonts/segoeuib.ttf"
REG = "C:/Windows/Fonts/segoeui.ttf"

# --- background: dark vertical gradient -----------------------------------
bg = Image.new("RGB", (W, H))
top, bot = (22, 22, 26), (12, 12, 14)
for y in range(H):
    f = y / H
    bg.putpixel((0, y), tuple(int(top[i] + (bot[i] - top[i]) * f) for i in range(3)))
bg = bg.resize((W, H))

# soft orange glow behind where the panel sits (right side)
glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
gd = ImageDraw.Draw(glow)
gd.ellipse([760, 150, 1300, 690], fill=(255, 85, 0, 70))
glow = glow.filter(ImageFilter.GaussianBlur(120))
bg = Image.alpha_composite(bg.convert("RGBA"), glow)
d = ImageDraw.Draw(bg)

# --- left-hand text -------------------------------------------------------
kicker = ImageFont.truetype(BOLD, 24)
head = ImageFont.truetype(BOLD, 66)
sub = ImageFont.truetype(REG, 30)

x = 88
d.text((x, 150), "CHROME EXTENSION", font=kicker, fill=ORANGE)
d.text((x, 196), "Loop any part", font=head, fill=(244, 244, 245))
d.text((x, 268), "of a track", font=head, fill=(244, 244, 245))

bullets = [
    "Set start & end on the fly",
    "Fine-tune by typing M:SS",
    "Save loops per track — synced",
    "Export / import your library",
]
by = 400
for b in bullets:
    d.ellipse([x + 4, by + 12, x + 16, by + 24], fill=ORANGE)
    d.text((x + 34, by), b, font=sub, fill=(190, 190, 198))
    by += 52

# --- panel screenshot with drop shadow ------------------------------------
panel = Image.open(PANEL_SRC).convert("RGBA")
scale = 1.9
panel = panel.resize((int(panel.width * scale), int(panel.height * scale)), Image.LANCZOS)
px = W - panel.width - 110
py = (H - panel.height) // 2

shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
sd = ImageDraw.Draw(shadow)
sd.rounded_rectangle([px + 10, py + 18, px + panel.width + 10, py + panel.height + 18],
                     radius=18, fill=(0, 0, 0, 160))
shadow = shadow.filter(ImageFilter.GaussianBlur(28))
bg = Image.alpha_composite(bg, shadow)
bg.alpha_composite(panel, (px, py))

bg.convert("RGB").save("store-screenshot.png")
print("wrote store-screenshot.png", bg.size)

#!/usr/bin/env python3
"""Generate the extension icons (16/48/128) — an orange loop badge.

Rendered large and downscaled with LANCZOS for crisp small sizes.
Run once: python make_icons.py  ->  icons/icon16.png, icon48.png, icon128.png
"""
import math
import os
from PIL import Image, ImageDraw

ORANGE = (255, 85, 0, 255)   # SoundCloud orange, matches the panel header
WHITE = (255, 255, 255, 255)
S = 512                       # supersample resolution

os.makedirs("icons", exist_ok=True)

img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# Rounded-square background.
radius = int(S * 0.22)
d.rounded_rectangle([0, 0, S - 1, S - 1], radius=radius, fill=ORANGE)

# Circular loop arrow (white). Gap at the top; arrowhead on the right side.
cx = cy = S / 2
R = S * 0.27
w = int(S * 0.115)
bbox = [cx - R, cy - R, cx + R, cy + R]
# PIL angles: 0=east, 90=south, 180=west, 270=north. Draw clockwise, gap at top.
start, end = 300, 240          # 300 -> 360 -> 240 clockwise = 300 deg of arc
d.arc(bbox, start=start, end=end, fill=WHITE, width=w)

# Arrowhead at the arc's starting end (angle=300, upper-right), pointing along
# the clockwise tangent (roughly up-and-right into the gap).
a = math.radians(300)
px, py = cx + R * math.cos(a), cy + R * math.sin(a)
tan = a - math.pi / 2          # clockwise tangent direction
tx, ty = math.cos(tan), math.sin(tan)
nx, ny = math.cos(a), math.sin(a)   # outward normal
h = w * 1.7                     # arrowhead half-length
b = w * 1.25                    # arrowhead half-width
tip = (px + tx * h, py + ty * h)
base1 = (px + nx * b, py + ny * b)
base2 = (px - nx * b, py - ny * b)
d.polygon([tip, base1, base2], fill=WHITE)

for size in (128, 48, 16):
    img.resize((size, size), Image.LANCZOS).save(f"icons/icon{size}.png")
    print(f"wrote icons/icon{size}.png")

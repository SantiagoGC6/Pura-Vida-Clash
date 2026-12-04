#!/usr/bin/env python3
"""Generates every Pura Vida Clash sprite and sound from code (needs Pillow). Run from anywhere."""
import math, random, struct, wave
from pathlib import Path
from PIL import Image, ImageDraw

PUB = Path(__file__).resolve().parent.parent / "apps/client/public"
ART, SND = PUB / "art", PUB / "sound"
(ART / "characters").mkdir(parents=True, exist_ok=True)
SND.mkdir(exist_ok=True)
random.seed(7)
INK = (10, 26, 74, 255)


def rgb(h, a=255):
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (a,)


def mix(c, d, t):
    return tuple(round(c[i] + (d[i] - c[i]) * t) for i in range(3)) + (255,)


def dark(c, t=.3): return mix(c, (20, 10, 40), t)
def light(c, t=.3): return mix(c, (255, 250, 220), t)
def new(w, h): return Image.new("RGBA", (w, h))


def outline(im, color=INK):
    a = im.getchannel("A"); out = new(*im.size); w, h = im.size
    for y in range(h):
        for x in range(w):
            if a.getpixel((x, y)): continue
            if any(0 <= x + i < w and 0 <= y + j < h and a.getpixel((x + i, y + j))
                   for i, j in ((1, 0), (-1, 0), (0, 1), (0, -1))):
                out.putpixel((x, y), color)
    out.alpha_composite(im)
    return out


# ── Characters: 32x32 frames, feet on the last row, facing right ─────────────
CHARS = {
    "perezoso": dict(fur="a07c56", belly="d9c09a", face="f0dfbf", dark="5a4030"),
    "tucan": dict(fur="27304f", belly="ffd60a", face="fff3c4", dark="10162e"),
    "pizote": dict(fur="b5622f", belly="e9c49a", face="fff1dc", dark="4a2a1c"),
    "danta": dict(fur="6f7690", belly="a3a9c0", face="c3c8da", dark="3d435c"),
}


def critter(slug, bob=0, squash=0, legs=0, arm=0, dx=0, shut=False, tuck=False):
    c = CHARS[slug]; fur, belly, face, dk = (rgb(c[k]) for k in ("fur", "belly", "face", "dark"))
    im = new(32, 32); d = ImageDraw.Draw(im); X = 6 + dx; top = 8 + bob + squash; s = -2 if tuck else 0
    foot = rgb("f2a900") if slug == "tucan" else dk
    if slug == "pizote":                                         # ringed tail
        for i in range(6): d.rectangle((X - 4 + i // 3, 22 - i * 3 + s, X - 1 + i // 3, 24 - i * 3 + s), fill=dk if i % 2 else fur)
    for ox, ph in ((4, 0), (11, math.pi)):
        lx = round(math.sin(legs + ph) * 3) if legs else 0
        ly = round(max(0, math.cos(legs + ph)) * 2) if legs else 0
        d.rectangle((X + ox + lx, 26 + s - ly, X + ox + 4 + lx, 30 + s - ly), fill=foot)
    d.rounded_rectangle((X + 1, top + 8, X + 17, 28 + s), 5, fill=fur)      # body
    d.rounded_rectangle((X + 7, top + 13, X + 16, 27 + s), 3, fill=belly)
    d.rounded_rectangle((X + 1, top, X + 18, top + 13), 5, fill=fur)        # head
    def eye(x, y):
        if shut: d.line((x, y + 2, x + 2, y + 2), fill=INK)
        else:
            d.rectangle((x, y, x + 2, y + 3), fill=INK); d.point((x + 1, y), fill=(255, 255, 255, 255))
    if slug == "perezoso":
        d.rounded_rectangle((X + 5, top + 2, X + 18, top + 12), 4, fill=face)
        d.polygon([(X + 5, top + 8), (X + 7, top + 4), (X + 11, top + 4), (X + 11, top + 8)], fill=dk)
        d.rectangle((X + 14, top + 4, X + 18, top + 7), fill=dk)
        for ex in (8, 15):
            d.rectangle((X + ex, top + 5, X + ex + 1, top + 6), fill=INK if shut else (255, 255, 255, 255))
        d.rectangle((X + 12, top + 8, X + 14, top + 9), fill=INK); d.line((X + 10, top + 11, X + 15, top + 11), fill=dk)
        d.rectangle((X + 2, top - 1, X + 16, top + 1), fill=rgb("ffffff")); d.rectangle((X + 5, top - 5, X + 13, top - 1), fill=rgb("ffffff"))
        d.rectangle((X + 5, top - 1, X + 13, top - 1), fill=rgb("1f3bff"))   # chonete
    elif slug == "tucan":
        d.rounded_rectangle((X + 8, top + 3, X + 17, top + 13), 3, fill=belly)
        d.rectangle((X + 14, top + 4, X + 23, top + 9), fill=rgb("ffc61a")); d.rectangle((X + 22, top + 6, X + 25, top + 10), fill=rgb("e0483e"))
        d.rectangle((X + 14, top + 9, X + 21, top + 11), fill=rgb("4fb36b")); d.line((X + 14, top + 9, X + 22, top + 9), fill=INK)
        eye(X + 10, top + 4); d.rectangle((X + 4, top - 2, X + 8, top), fill=fur)
        d.polygon([(X - 3, 20 + s), (X + 4, 16), (X + 4, 25 + s)], fill=dk)
    elif slug == "pizote":
        for ex in (2, 11): d.rectangle((X + ex, top - 3, X + ex + 4, top + 1), fill=dk); d.point((X + ex + 2, top - 1), fill=face)
        d.rectangle((X + 7, top + 4, X + 18, top + 7), fill=dk)
        d.rounded_rectangle((X + 11, top + 7, X + 23, top + 12), 2, fill=face); d.rectangle((X + 22, top + 7, X + 24, top + 9), fill=INK)
        for ex in (9, 14):
            d.rectangle((X + ex, top + 5, X + ex + 2, top + 6), fill=dk if shut else (255, 255, 255, 255)); d.point((X + ex + 1, top + 6), fill=INK)
    else:
        d.ellipse((X + 2, top - 3, X + 7, top + 3), fill=dk); d.ellipse((X + 3, top - 2, X + 6, top + 1), fill=face)
        d.ellipse((X + 10, top - 3, X + 15, top + 3), fill=dk)
        eye(X + 12, top + 3); d.rounded_rectangle((X + 13, top + 7, X + 24, top + 12), 2, fill=belly)
        d.rectangle((X + 21, top + 9, X + 24, top + 15), fill=belly); d.point((X + 23, top + 14), fill=INK)
        d.rectangle((X + 1, top + 12, X + 17, top + 14), fill=rgb("1f3bff")); d.rectangle((X + 4, top + 15, X + 7, top + 19), fill=rgb("1f3bff"))
    d.rounded_rectangle((X + 2, top + 14 - arm, X + 6, top + 19 - arm), 2, fill=dk if slug != "perezoso" else light(fur, .2))
    return outline(im)


def sheet(slug, name, frames):
    im = new(32 * len(frames), 32)
    for i, f in enumerate(frames): im.alpha_composite(f, (32 * i, 0))
    im.save(ART / f"characters/{slug}-{name}.png")


for s in CHARS:
    tau = math.tau
    sheet(s, "idle", [critter(s, squash=round(.5 - .5 * math.cos(tau * i / 11)), shut=i == 8) for i in range(11)])
    sheet(s, "run", [critter(s, bob=-round(abs(math.sin(tau * i / 12))), legs=tau * i / 12 + .01, arm=round(math.sin(tau * i / 12) * 2)) for i in range(12)])
    sheet(s, "jump", [critter(s, bob=-1, arm=4, tuck=True)])
    sheet(s, "fall", [critter(s, bob=1, arm=6)])
    sheet(s, "double-jump", [critter(s, tuck=True, arm=3).rotate(-60 * i, center=(16, 18)) for i in range(6)])
    hit = [critter(s, squash=q, shut=True, dx=x) for q, x in ((0, -1), (0, 1), (2, 0), (5, 0), (6, 0), (4, 0), (1, 0))]
    for i in (0, 1):
        w = new(32, 32); w.paste((255, 255, 255, 255), mask=hit[i].getchannel("A")); hit[i] = w
    sheet(s, "hit", hit)
    sheet(s, "wall-jump", [critter(s, dx=4, arm=5 + i % 2, squash=i % 2) for i in range(5)])

# ── Terrain: 22x11 grid of 16px tiles (same layout the engine expects) ───────
T = new(352, 176); td = ImageDraw.Draw(T)


def box(x, y, w, h, c, bolts=False):
    td.rectangle((x, y, x + w - 1, y + h - 1), fill=INK)
    td.rectangle((x + 1, y + 1, x + w - 2, y + h - 2), fill=c)
    if w > 3 and h > 3:
        td.line((x + 1, y + 1, x + w - 2, y + 1), fill=light(c)); td.line((x + 1, y + h - 2, x + w - 2, y + h - 2), fill=dark(c))
    if bolts and w > 8 and h > 8:
        for px, py in ((3, 3), (w - 4, 3), (3, h - 4), (w - 4, h - 4)): td.point((x + px, y + py), fill=dark(c, .6))


def ring(x, y, c):                      # Inca-masonry frame + inner corners
    void = rgb("0a1a4a")
    td.rectangle((x, y, x + 79, y + 47), fill=void)
    td.rectangle((x + 48, y + 32, x + 79, y + 47), fill=(0, 0, 0, 0))
    for i in range(6):
        for bx, by in ((x + i * 8, y), (x + i * 8, y + 42), (x, y + i * 8), (x + 42, y + i * 8)):
            box(bx, by, min(8, x + 48 - bx), min(8 if bx in (x, x + 42) else 6, y + 48 - by), mix(c, dark(c), random.random() * .5))
    for cx, cy in ((58, 10), (64, 10), (58, 16), (64, 16)): box(x + cx, y + cy, 6, 6, c)


def ground(x, y, top, soil):            # 9-slice ground + inner corners
    for rx, w, h in ((x, 48, 48), (x + 48, 32, 32)):
        td.rectangle((rx, y, rx + w - 1, y + h - 1), fill=soil)
        for _ in range(w * h // 40):
            px, py = rx + random.randrange(1, w - 3), y + random.randrange(8, h - 2)
            td.line((px, py, px + 2, py), fill=random.choice([dark(soil, .2), light(soil, .18)]))
    td.rectangle((x, y, x + 47, y + 47), outline=INK)
    for i in range(1, 47):              # stepped (chakana) fringe
        n = 5 + (i // 3 % 4 if i // 3 % 4 < 3 else 1)
        td.line((x + i, y + 1, x + i, y + n), fill=top); td.point((x + i, y + 1), fill=light(top, .5)); td.point((x + i, y + n), fill=dark(top, .4))
    box(x + 57, y + 8, 14, 14, top)


def block(x, y, c):                     # thin platforms & blocks
    box(x, y, 48, 16, c, True); box(x, y + 16, 16, 16, c, True)
    box(x + 16, y + 16, 32, 32, c, True); box(x + 26, y + 26, 12, 12, dark(c, .15)); box(x + 48, y, 16, 48, c, True)
    for i in range(4, 44, 8): td.polygon([(x + i, y + 11), (x + i + 3, y + 5), (x + i + 6, y + 11)], fill=dark(c, .25))


for row, (stone, (gt, gs), bl) in enumerate([
    ("a9bbff", ("ffffff", "1430b8"), "0a1a4a"),
    ("c9d3f2", ("ffc61a", "0a1a4a"), "dce3ff"),
    ("dce3ff", ("a9bbff", "0a1a4a"), "f2a900")]):
    y = row * 64
    ring(0, y, rgb(stone)); ground(96, y, rgb(gt), rgb(gs)); block(192, y, rgb(bl))
for i, c in enumerate(("ffc61a", "1f3bff", "a9bbff")):        # weapon pedestals
    for k in range(12): box(272 + k * 4, i * 16, 4, 4, rgb(c) if k % 2 else light(rgb(c)))
for y in range(64, 112, 8):                                     # woven bricks
    for k in range(10): box(272 + k * 8, y, 8, 8, rgb("1f3bff") if (k + y // 8) % 2 else rgb("1430b8"))
for k, (w, h) in enumerate(((48, 16), (32, 32), (16, 48))):
    box(272 + (0, 16, 48)[k], 128 + (0, 16, 0)[k], w, h, rgb("ffc61a"), True)
T.save(ART / "terrain.png")

for n, c in dict(blue="1f3bff", brown="2a46f0", gray="4a63f5", green="3552ff", pink="5b72ff", purple="2436d8", yellow="1c34e0").items():
    im = Image.new("RGBA", (64, 64), rgb(c)); d = ImageDraw.Draw(im)
    for px in range(0, 64, 16):
        for py in range(0, 64, 16): d.point((px + 8, py + 8), fill=mix(rgb(c), rgb("dce3ff"), .25))
    k = mix(rgb(c), rgb("dce3ff"), .22)                          # pixel cross
    d.rectangle((30, 26, 33, 37), fill=k); d.rectangle((26, 30, 37, 33), fill=k)
    im.save(ART / f"bg-{n}.png")


def landscape():                        # volcano, palms, cloud: lobby backdrop
    W, H = 320, 90; im = new(W, H); d = ImageDraw.Draw(im)
    far, mid, ink = rgb("3f5bff"), rgb("1430b8"), rgb("0a1a4a")
    for x in range(W): d.line((x, 52 + round(3 * math.sin(x / 17)), x, H), fill=far)
    for x in range(W):
        y = 8 + abs(x - 104) * .42 + (abs(x - 104) ** 1.5) * .012
        if y < H: d.line((x, round(y), x, H), fill=mid if (x + int(y)) % 7 else rgb("1a37d0"))
    d.rectangle((98, 8, 110, 13), fill=ink)
    for i, (x, y) in enumerate(((104, 5), (108, 3), (112, 1), (117, 0), (111, 5), (121, 2))): d.rectangle((x, y, x + 2, y + 1), fill=rgb("a9bbff"))
    for y in range(58, 76, 3):
        for x in range(190 + y % 2 * 4, W, 9): d.line((x, y, x + 3, y), fill=rgb("a9bbff"))
    for x in range(W): d.line((x, 76 + round(2 * math.sin(x / 11) + math.sin(x / 5)), x, H), fill=ink)
    for bx, h in ((18, 34), (34, 24), (288, 36), (305, 26)):
        for i in range(h): d.rectangle((bx + round(i * i / 260), 78 - i, bx + 1 + round(i * i / 260), 78 - i), fill=ink)
        tx, ty = bx + round(h * h / 260), 78 - h
        for a in range(0, 360, 40):
            for r in range(13):
                x, y = tx + r * math.cos(math.radians(a)), ty + r * math.sin(math.radians(a)) * .5 + r * r * .04
                d.rectangle((x, y, x + 1, y + 1), fill=ink)
    im.save(ART / "landscape.png")
    c = new(40, 18); cd = ImageDraw.Draw(c)
    for xy in ((4, 8, 36, 15), (10, 4, 22, 8), (20, 2, 30, 8)): cd.rectangle(xy, fill=(255, 255, 255, 255))
    c.save(ART / "cloud.png")


landscape()

# ── Arena backdrops: 320x180, low contrast so fighters and platforms stand out ─
def stage(name, draw, sky="3552ff"):
    W, H = 320, 180; im = Image.new("RGBA", (W, H), rgb(sky)); d = ImageDraw.Draw(im)
    for x in range(8, W, 16):
        for y in range(8, H, 16): d.point((x, y), fill=mix(rgb(sky), rgb("dce3ff"), .25))
    draw(d, W, H); im.save(ART / f"stage-{name}.png")


B1, B2, B3, HI, LO = (rgb(c) for c in ("2a46f0", "2038d8", "1a2fc0", "5b72ff", "7f93ff"))


def hills(d, W, H, base, amp, per, c, off=0):
    for x in range(W):
        y = base + amp * math.sin((x + off) / per) + amp * .4 * math.sin((x + off) / per * 2.7)
        d.line((x, int(y) // 2 * 2, x, H), fill=c)


def peak(d, cx, top, slope, c, H):
    for x in range(320):
        y = int(top + abs(x - cx) * slope) // 2 * 2
        if y < H: d.line((x, y, x, H), fill=c)


def puff(d, x, y, c=HI):
    for a in ((0, 8, 36, 15), (6, 4, 20, 8), (16, 0, 28, 8)): d.rectangle((x + a[0], y + a[1], x + a[2], y + a[3]), fill=c)


def palm(d, bx, by, h, c):
    for i in range(h): d.rectangle((bx + i * i // 260, by - i, bx + 2 + i * i // 260, by - i), fill=c)
    tx, ty = bx + h * h // 260, by - h
    for a in range(0, 360, 40):
        for r in range(16):
            x, y = tx + r * math.cos(math.radians(a)), ty + r * math.sin(math.radians(a)) * .5 + r * r * .04
            d.rectangle((x, y, x + 2, y + 1), fill=c)


def sea(d, W, y0, H, c):
    d.rectangle((0, y0, W, H), fill=c)
    for y in range(y0 + 4, H, 6):
        for x in range(y * 7 % 23, W, 31): d.line((x, y, x + 8, y), fill=HI)


def s_volcano(d, W, H):
    for x, y in ((30, 20), (250, 36)): puff(d, x, y)
    peak(d, 160, 46, .62, B1, H); d.rectangle((150, 46, 170, 54), fill=B3)
    for i, (x, y) in enumerate(((156, 36), (164, 28), (160, 18), (172, 12), (182, 6))): d.rectangle((x, y, x + 5 + i, y + 4), fill=LO)
    for k in range(12): d.rectangle((158 + (k * 5) % 9, 56 + k * 7, 160 + (k * 5) % 9, 61 + k * 7), fill=HI)
    hills(d, W, H, 140, 6, 31, B2)


def s_forest(d, W, H):
    for layer, (c, w, gap) in enumerate(((B1, 6, 23), (B2, 10, 41), (B3, 14, 67))):
        for x in range(layer * 9, W, gap):
            d.rectangle((x, 0, x + w, H), fill=c)
            for k in range(3): d.ellipse((x - 18, -16 + k * 9 + layer * 4, x + w + 18, 10 + k * 9 + layer * 4), fill=c)
    for y in (70, 110, 150):
        for x in range(0, W, 8): d.rectangle((x, y + x * 7 % 5, x + 5, y + 1 + x * 7 % 5), fill=HI)


def s_bridges(d, W, H):
    hills(d, W, H, 96, 16, 40, B1); hills(d, W, H, 130, 12, 27, B2, 60)
    for y0, sag in ((56, 22), (104, 16)):
        pts = [(x, y0 + sag * (1 - ((x - 160) / 160) ** 2)) for x in range(0, W, 2)]
        for x, y in pts:
            d.rectangle((x, int(y), x + 1, int(y) + 2), fill=LO); d.rectangle((x, int(y) - 12, x + 1, int(y) - 11), fill=HI)
            if x % 12 == 0: d.line((x, int(y) - 12, x, int(y)), fill=HI)


def s_beach(d, W, H):
    d.rectangle((214, 34, 246, 66), fill=LO)
    for x, y in ((228, 20), (228, 74), (196, 48), (256, 48), (204, 26), (250, 26), (204, 70), (250, 70)): d.rectangle((x, y, x + 5, y + 5), fill=LO)
    puff(d, 50, 24); puff(d, 130, 50); sea(d, W, 96, H, B1); hills(d, W, H, 154, 3, 22, HI)
    for x, h in ((24, 70), (52, 50), (286, 64)): palm(d, x, 160, h, B3)


def s_reef(d, W, H):
    for x in range(0, W, 20): d.line((x, 0, x - 50, H), fill=B1, width=6)
    for x in range(10, W, 34):
        h = 30 + x * 7 % 40
        d.rectangle((x, H - h, x + 4, H), fill=B2)
        for k in range(0, h - 8, 10):
            s = -1 if k // 10 % 2 else 1
            d.rectangle((min(x, x + s * 10), H - h + k + 6, max(x, x + s * 10) + 4, H - h + k + 9), fill=B2)
            d.rectangle((x + s * 10, H - h + k, x + s * 10 + 4, H - h + k + 8), fill=B2)
    for x, y in ((60, 40), (150, 80), (240, 50), (200, 120), (90, 110)):
        d.rectangle((x, y, x + 12, y + 6), fill=LO); d.polygon([(x, y + 3), (x - 6, y - 1), (x - 6, y + 7)], fill=LO)
    for x, y in ((40, 90), (44, 70), (270, 100), (274, 84), (180, 30)): d.rectangle((x, y, x + 3, y + 3), outline=HI)


def s_summit(d, W, H):
    for i in range(40): d.rectangle((i * 83 % W, i * 37 % 100, i * 83 % W + 1, i * 37 % 100 + 1), fill=LO)
    d.rectangle((256, 22, 276, 42), fill=LO); d.rectangle((250, 20, 268, 36), fill=rgb("2436d8"))
    for cx, top, c in ((70, 70, B1), (250, 64, B1), (160, 40, B3)):
        peak(d, cx, top, .9, c, H)
        for k in range(8): d.rectangle((cx - k, top + k * 1, cx + k, top + k + 1), fill=HI)


def s_falls(d, W, H):
    d.rectangle((0, 0, 110, H), fill=B2); d.rectangle((210, 0, W, H), fill=B2)
    for i in range(0, H, 12):
        d.rectangle((104 + i * 5 % 14, i, 116 + i * 5 % 14, i + 11), fill=B2); d.rectangle((200 - i * 7 % 12, i, 212, i + 11), fill=B2)
        for x in (20, 60, 240, 290): d.rectangle((x + i * 3 % 20, i, x + 16 + i * 3 % 20, i + 2), fill=B3)
    d.rectangle((136, 0, 184, 150), fill=HI)
    for x in range(138, 184, 6):
        for y in range(x * 5 % 17, 150, 18): d.rectangle((x, y, x + 1, y + 9), fill=LO)
    sea(d, W, 150, H, B1)
    for x in range(124, 196, 7): d.rectangle((x, 143 + x % 5, x + 5, 151), fill=LO)


def s_market(d, W, H):
    d.rectangle((0, 70, W, H), fill=B1); d.polygon([(90, 70), (160, 30), (230, 70)], fill=B2); d.rectangle((154, 46, 166, 58), fill=HI)
    for x in range(0, W, 64):
        for k in range(8): d.rectangle((x + k * 8, 100, x + k * 8 + 7, 114), fill=HI if k % 2 else B3)
        for k in range(8): d.rectangle((x + k * 8, 115, x + k * 8 + 5, 118), fill=HI if k % 2 else B3)
        d.rectangle((x + 4, 142, x + 58, H), fill=B2)
        for k in range(5): d.rectangle((x + 8 + k * 10, 134, x + 14 + k * 10, 141), fill=LO if k % 2 else B3)
    for x in range(0, W, 10): y = 78 + int(5 * math.sin(x / 20)); d.polygon([(x, y), (x + 7, y), (x + 3, y + 8)], fill=LO if x // 10 % 2 else HI)


stage("volcano", s_volcano); stage("forest", s_forest, "4a63f5"); stage("bridges", s_bridges); stage("beach", s_beach, "4a63f5")
stage("reef", s_reef, "2a46f0"); stage("summit", s_summit, "2436d8"); stage("falls", s_falls); stage("market", s_market, "4a63f5")

im = new(192, 32); d = ImageDraw.Draw(im)                       # pickup burst
for f in range(6):
    r = 3 + f * 2
    for k in range(8):
        px, py = f * 32 + 16 + r * math.cos(k * math.pi / 4), 16 + r * math.sin(k * math.pi / 4)
        z = max(0, 2 - f // 2); d.rectangle((px - z, py - z, px + z, py + z), fill=(255, 236, 150, 255 - f * 30))
im.save(ART / "collected.png")
im = new(16, 16); ImageDraw.Draw(im).ellipse((2, 2, 13, 13), fill=(255, 255, 255, 255)); im.save(ART / "dust.png")


# ── Weapons (muzzles line up with GUN_CONFIG) ────────────────────────────────
def gun(name, w, parts):
    im = new(w, 32); d = ImageDraw.Draw(im)
    for kind, xy, c in parts: getattr(d, kind)(xy, fill=rgb(c))
    outline(im).save(ART / f"gun-{name}.png")


R, E = "rectangle", "ellipse"
gun("pistol", 32, [(R, (6, 8, 29, 13), "d8433a"), (R, (6, 8, 29, 9), "ff8a6b"), (R, (4, 12, 10, 24), "4fb36b"), (R, (13, 14, 16, 18), "4fb36b")])
gun("shotgun", 64, [(R, (2, 13, 18, 20), "5a4030"), (R, (16, 10, 38, 18), "f4ead2"), (R, (36, 11, 61, 14), "c9d3f2"), (R, (34, 16, 48, 19), "5a4030"), (R, (20, 18, 24, 26), "5a4030")]
    + [(R, (x, 12 + x % 3, x + 1, 13 + x % 3), "2b1a14") for x in range(18, 37, 4)])
gun("sniper", 64, [(R, (2, 14, 20, 20), "8a5a2b"), (R, (14, 12, 60, 15), "e0b25a"), (R, (24, 7, 38, 10), "1f3bff"), (R, (22, 16, 26, 25), "8a5a2b")]
    + [(R, (x, 12, x + 1, 15), "8a5a2b") for x in range(30, 60, 8)])
gun("rocket", 64, [(R, (6, 10, 54, 21), "1430b8"), (R, (2, 8, 8, 23), "0f2478"), (R, (50, 8, 60, 23), "f2a900"), (R, (54, 11, 61, 20), "ffd60a"), (R, (22, 10, 25, 21), "ffffff"), (R, (30, 22, 35, 30), "0f2478")])
gun("smg", 32, [(R, (4, 8, 24, 15), "6b4028"), (R, (22, 10, 30, 12), "ffffff"), (R, (14, 16, 18, 27), "a06a45"), (R, (4, 16, 9, 22), "a06a45"), (R, (6, 9, 20, 10), "d9c09a")])

# ── Logo & favicon ───────────────────────────────────────────────────────────
FONT = dict(P="11110 10001 10001 11110 10000 10000 10000", U="10001 10001 10001 10001 10001 10001 01110",
            R="11110 10001 10001 11110 10100 10010 10001", A="01110 10001 10001 11111 10001 10001 10001",
            V="10001 10001 10001 10001 10001 01010 00100", I="01110 00100 00100 00100 00100 00100 01110",
            D="11110 10001 10001 10001 10001 10001 11110", C="01110 10001 10000 10000 10000 10001 01110",
            L="10000 10000 10000 10000 10000 10000 11111", S="01111 10000 10000 01110 00001 00001 11110",
            H="10001 10001 10001 11111 10001 10001 10001")
logo = Image.new("RGBA", (340, 96), rgb("1f3bff")); d = ImageDraw.Draw(logo)


def word(text, x, y, k, color):
    for li, ch in enumerate(text):
        for yy, row in enumerate(FONT.get(ch, "00000").split()):
            for xx, b in enumerate(row):
                if b == "1":
                    px, py = x + li * 6 * k + xx * k, y + yy * k
                    d.rectangle((px, py, px + k - 1, py + k - 1), fill=color)


word("PURA VIDA", 64, 14, 4, (255, 255, 255, 255))
d.rectangle((118, 54, 236, 90), fill=INK); d.rectangle((112, 48, 230, 84), fill=(255, 255, 255, 255))
word("CLASH", 113, 52, 4, rgb("1f3bff"))
logo.save(ART / "logo.png")
critter("perezoso").crop((2, 2, 30, 32)).resize((256, 256), 0).save(ART / "favicon.png")

# ── Audio: taunts + 5 original pentatonic chiptunes ──────────────────────────
SR = 16000


def save(name, xs):
    with wave.open(str(SND / f"{name}.wav"), "wb") as w:
        w.setnchannels(1); w.setsampwidth(1); w.setframerate(SR)
        w.writeframes(bytes(max(0, min(255, round(128 + 120 * x))) for x in xs))


def squeak(name, f0, f1, dur, wob=0):
    ph, xs = 0, []
    for i in range(int(dur * SR)):
        t = i / SR; u = t / dur
        ph += (f0 + (f1 - f0) * u + wob * math.sin(t * 60)) / SR
        xs.append(math.sin(math.tau * ph) * math.sin(math.pi * u) * .8)
    save(name, xs)


squeak("squeak-hot", 900, 2200, .22); squeak("squeak-low", 420, 240, .35)
squeak("squeak-wob", 900, 700, .4, 250); squeak("squeak-pop", 1600, 500, .1)

PENTA = [0, 3, 5, 7, 10, 12, 15, 17, 19]
for n, (root, bpm) in enumerate([(57, 132), (55, 148), (60, 120), (52, 156), (58, 140)], 1):
    rnd = random.Random(n * 31); step = int(SR * 60 / bpm / 2)
    phr = [[rnd.choice([None] + PENTA) for _ in range(16)] for _ in range(3)]
    song = phr[0] + phr[1] + phr[0] + phr[2] + phr[1] + phr[1] + phr[0] + phr[2]
    buf = [0.0] * (step * len(song))
    for k, note in enumerate(song):
        b = 440 * 2 ** ((root - 24 + [0, 0, 5, 7][k // 8 % 4] - 69 + 12) / 12)
        f = 440 * 2 ** ((root + note - 69) / 12) if note is not None else 0
        for i in range(step):
            t = i / SR; env = math.exp(-t * 7); v = 0
            if f: v += (.16 if (t * f) % 1 < .25 else -.16) * env          # pulse lead
            v += (abs((t * b) % 1 * 4 - 2) - 1) * .26 * math.exp(-t * 3)    # triangle bass
            if k % 4 == 0: v += math.sin(math.tau * (60 * t + 4 * (1 - math.exp(-t * 30)))) * .3 * math.exp(-t * 18)
            if k % 2: v += (rnd.random() - .5) * .14 * math.exp(-t * 45)    # shaker
            buf[k * step + i] = v
    save(f"bgm-{n}", buf)
print("assets written to", ART, "and", SND)

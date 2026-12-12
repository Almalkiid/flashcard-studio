"""Premium frame for promo pictures: gradient backdrop, rounded window with shadow, headline + subline.

Usage: python3 frame.py OUT.png "Headline" "Subline" [Label::]shot.png [[Label::]shot2.png]
"""
import sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

def font(size, bold=False):
    path = "/System/Library/Fonts/SFNS.ttf"
    try:
        f = ImageFont.truetype(path, size)
        if bold:
            try: f.set_variation_by_name("Bold")
            except Exception: pass
        return f
    except Exception:
        return ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", size, index=1 if bold else 0)

def gradient(w, h, a=(124, 92, 246), b=(56, 112, 236)):
    g = Image.new("RGB", (w, h))
    px = g.load()
    for y in range(h):
        for x in range(w):
            t = (x / w * 0.6 + y / h * 0.4)
            px[x, y] = tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))
    return g

def rounded(img, r):
    m = Image.new("L", img.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, *img.size), r, fill=255)
    out = img.convert("RGBA"); out.putalpha(m); return out

def window(img, r=22, bar=True):
    """Adds a light title bar with three dots, then rounds the corners."""
    if bar:
        h = 44
        w = Image.new("RGB", (img.width, img.height + h), (246, 246, 249))
        d = ImageDraw.Draw(w)
        for i, c in enumerate([(255, 95, 87), (254, 188, 46), (40, 200, 64)]):
            d.ellipse((20 + i * 26, 15, 34 + i * 26, 29), fill=c)
        d.line((0, h - 1, img.width, h - 1), fill=(228, 228, 234))
        w.paste(img.convert("RGB"), (0, h)); img = w
    return rounded(img, r)

def frame(shots, title, sub, out, width=1600, gap=48):
    labels = [p.split("::")[0] if "::" in p else "" for p in shots]
    shots = [window(Image.open(p.split("::")[-1])) for p in shots]
    pad = 80
    avail = width - 2 * pad - gap * (len(shots) - 1)
    total = sum(s.width for s in shots)
    k = min(1.0, avail / total)
    shots = [s.resize((int(s.width * k), int(s.height * k)), Image.LANCZOS) for s in shots]
    sh = max(s.height for s in shots)
    tf, sf = font(58, True), font(30)
    head = 70 + 70 + 46 + 56 + (52 if any(labels) else 0)
    lf = font(28, True)
    H = head + sh + pad
    bg = gradient(width, H).convert("RGBA")
    d = ImageDraw.Draw(bg)
    tw = d.textlength(title, font=tf); d.text(((width - tw) / 2, 70), title, font=tf, fill="white")
    sw = d.textlength(sub, font=sf); d.text(((width - sw) / 2, 150), sub, font=sf, fill=(235, 232, 255))
    x = (width - sum(s.width for s in shots) - gap * (len(shots) - 1)) // 2
    for s, lab in zip(shots, labels):
        y = head
        if lab:
            dd = ImageDraw.Draw(bg)
            lw = dd.textlength(lab, font=lf)
            dd.text((x + (s.width - lw) / 2, head - 48), lab, font=lf, fill="white")
        shadow = Image.new("RGBA", bg.size, (0, 0, 0, 0))
        ImageDraw.Draw(shadow).rounded_rectangle((x + 6, y + 18, x + s.width + 6, y + s.height + 18), 26, fill=(20, 10, 60, 110))
        bg = Image.alpha_composite(bg, shadow.filter(ImageFilter.GaussianBlur(22)))
        bg.alpha_composite(s, (x, y)); x += s.width + gap
    bg.convert("RGB").save(out, optimize=True); print(out, bg.size)

if __name__ == "__main__":
    out, title, sub, *shots = sys.argv[1:]
    frame(shots, title, sub, out)

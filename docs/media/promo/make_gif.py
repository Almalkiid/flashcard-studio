"""Frames (f00000_<ms>.png) -> framed, looping GIF in the README house style.
Usage: python3 make_gif.py FRAMES_DIR OUT.gif "Headline" "Subline"   (pass "" "" for no headline) [--width 1100] [--fps 15] [--crop x,y,w,h]
"""
import argparse, glob, os, re, subprocess, sys, tempfile
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "."))
from PIL import Image, ImageDraw, ImageFilter
PROMO = os.environ.get("PROMO_DIR", "docs/media/promo")
sys.path.insert(0, PROMO)
from frame import font, gradient

ap = argparse.ArgumentParser()
ap.add_argument("frames"); ap.add_argument("out"); ap.add_argument("title"); ap.add_argument("sub")
ap.add_argument("--width", type=int, default=1000); ap.add_argument("--fps", type=int, default=15)
ap.add_argument("--crop", default=None); ap.add_argument("--canvas", type=int, default=1200)
a = ap.parse_args()

files = sorted(glob.glob(os.path.join(a.frames, "f*_*.png")))
times = [int(re.search(r"_(\d+)\.png$", f).group(1)) for f in files]
first = Image.open(files[0]); fw, fh = first.size
cx, cy, cw, ch = (0, 0, fw, fh) if not a.crop else [int(v) for v in a.crop.split(",")]
# scale crop coords given in CSS px to device px
scale = fw / 1280 if a.crop else 1
cx, cy, cw, ch = [int(v * scale) for v in (cx, cy, cw, ch)] if a.crop else (cx, cy, cw, ch)
vw = a.width; vh = int(ch * vw / cw)

# background: gradient + headline + window card with title bar
W = a.canvas; pad = (W - vw) // 2; bar = 40; head = 190 if a.title else pad
H = head + bar + vh + (70 if a.title else pad)
bg = gradient(W, H).convert("RGBA"); d = ImageDraw.Draw(bg)
tf, sf = font(52, True), font(28)
if a.title:
    tw = d.textlength(a.title, font=tf); d.text(((W - tw) / 2, 52), a.title, font=tf, fill="white")
    sw = d.textlength(a.sub, font=sf); d.text(((W - sw) / 2, 122), a.sub, font=sf, fill=(235, 232, 255))
x0, y0 = pad, head
sh = Image.new("RGBA", bg.size, (0, 0, 0, 0))
ImageDraw.Draw(sh).rounded_rectangle((x0 + 4, y0 + 16, x0 + vw + 4, y0 + bar + vh + 16), 20, fill=(20, 10, 60, 110))
bg = Image.alpha_composite(bg, sh.filter(ImageFilter.GaussianBlur(20)))
win = Image.new("RGBA", (vw, bar + vh), (246, 246, 249, 255)); wd = ImageDraw.Draw(win)
for i, c in enumerate([(255, 95, 87), (254, 188, 46), (40, 200, 64)]): wd.ellipse((18 + i * 24, 13, 31 + i * 24, 26), fill=c)
wd.line((0, bar - 1, vw, bar - 1), fill=(228, 228, 234))
m = Image.new("L", win.size, 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, *win.size), 20, fill=255)
bg.paste(win, (x0, y0), m)
tmp = tempfile.mkdtemp()
# rounded bottom corners for the video area (top corners sit under the title bar)
vm = Image.new("L", (vw, vh), 255); md = ImageDraw.Draw(vm)
md.rectangle((0, vh - 20, vw, vh), fill=0); md.rounded_rectangle((0, vh - 40, vw, vh), 20, fill=255)
base = bg.convert("RGB")
# resample by timestamp: for each 1/fps step take the latest frame captured at or before it; hold the last 1.2 s
step = 1000 / a.fps; end = times[-1] + 1200; n = int(end // step) + 1
j = 0; cache = {}
for k in range(n):
    t = k * step
    while j + 1 < len(times) and times[j + 1] <= t: j += 1
    if j not in cache:
        cache.clear()
        im = Image.open(files[j]).convert("RGB").crop((cx, cy, cx + cw, cy + ch)).resize((vw, vh), Image.LANCZOS)
        cache[j] = im
    out = base.copy(); out.paste(cache[j], (x0, y0 + bar), vm)
    out.save(os.path.join(tmp, f"o{k:05d}.png"))
fc = "split[s0][s1];[s0]palettegen=max_colors=256:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle"
cmd = ["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(a.fps), "-i", os.path.join(tmp, "o%05d.png"),
       "-filter_complex", fc, "-loop", "0", a.out]
subprocess.run(cmd, check=True)
print(a.out, f"{os.path.getsize(a.out)/1e6:.2f} MB", f"{n} frames over {end/1000:.1f}s", (W, H))

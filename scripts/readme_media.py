"""The README's framed pictures and demo, from the shots `pnpm readme:shots` takes.

    python scripts/readme_media.py

Needs Python 3 with Pillow, and ffmpeg on the PATH. For each language the shots have
(test-results/readme/<language>/), frames every view (a window with rounded corners and
a soft shadow on a light gradient) into docs/readme/<language>/<view>.png, and plays the
main views one after another in docs/readme/<language>/demo.gif.
"""

import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

REPO = Path(__file__).resolve().parent.parent
SHOTS = REPO / "test-results" / "readme"
OUT = REPO / "docs" / "readme"
WINDOW = (1280, 800)
PAD = 72
RADIUS = 14
# Soft tints of vity's session colours: indigo, rose, amber.
STOPS = [(224, 231, 255), (252, 231, 243), (254, 243, 199)]
DEMO = ["today", "week", "note", "mcp"]
HOLD, FADE, FPS, WIDTH = 2.6, 0.5, 15, 960


def gradient(size):
    """A diagonal gradient through STOPS."""
    w, h = size
    small = Image.new("RGB", (64, 64))
    px = small.load()
    for y in range(64):
        for x in range(64):
            t = (x + y) / 126
            i = min(int(t * (len(STOPS) - 1)), len(STOPS) - 2)
            f = t * (len(STOPS) - 1) - i
            a, b = STOPS[i], STOPS[i + 1]
            px[x, y] = tuple(round(a[k] + (b[k] - a[k]) * f) for k in range(3))
    return small.resize(size, Image.BICUBIC)


def rounded(size, radius):
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius, fill=255)
    return mask


def frame(shot: Path) -> Image.Image:
    """The shot as a window on the gradient."""
    window = Image.open(shot).convert("RGB")
    if window.size != WINDOW:
        window = window.resize(WINDOW, Image.LANCZOS)
    size = (WINDOW[0] + 2 * PAD, WINDOW[1] + 2 * PAD)
    out = gradient(size).convert("RGBA")
    shadow = Image.new("RGBA", size, (0, 0, 0, 0))
    shadow.paste((15, 23, 42, 70), (PAD, PAD + 14), rounded(WINDOW, RADIUS))
    out = Image.alpha_composite(out, shadow.filter(ImageFilter.GaussianBlur(22)))
    mask = rounded(WINDOW, RADIUS)
    out.paste(window, (PAD, PAD), mask)
    # A hairline edge, as the window has on screen.
    edge = Image.new("RGBA", size, (0, 0, 0, 0))
    ImageDraw.Draw(edge).rounded_rectangle((PAD, PAD, PAD + WINDOW[0] - 1, PAD + WINDOW[1] - 1), RADIUS, outline=(0, 0, 0, 28))
    return Image.alpha_composite(out, edge).convert("RGB")


def demo(framed: Path, out: Path):
    """The main views one after another, each fading into the next, as a GIF."""
    inputs, filters = [], []
    for name in DEMO:
        inputs += ["-loop", "1", "-t", str(HOLD + FADE), "-i", str(framed / f"{name}.png")]
    chain, offset = "[0:v]", 0.0
    for i in range(1, len(DEMO)):
        offset += HOLD
        label = f"[x{i}]"
        filters.append(f"{chain}[{i}:v]xfade=transition=fade:duration={FADE}:offset={offset:.2f}{label}")
        chain, offset = label, offset
    filters.append(f"{chain}fps={FPS},scale={WIDTH}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", ";".join(filters), "-loop", "0", str(out)], check=True)


def main():
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg is needed on the PATH")
    if not SHOTS.is_dir():
        sys.exit("No shots: run `pnpm readme:shots` first")
    for lang in sorted(p for p in SHOTS.iterdir() if p.is_dir()):
        out = OUT / lang.name
        out.mkdir(parents=True, exist_ok=True)
        for shot in sorted(lang.glob("*.png")):
            frame(shot).save(out / shot.name, optimize=True)
        demo(out, out / "demo.gif")
        print(lang.name, "->", ", ".join(sorted(p.name for p in out.iterdir())), f"(demo {(out / 'demo.gif').stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()

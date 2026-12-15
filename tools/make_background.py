#!/usr/bin/env python3
"""Turn any picture of your venue (a photo or an illustration) into the header picture the site shows.

    python3 tools/make_background.py my-venue.jpg
    python3 tools/make_background.py my-venue.jpg --focus 0.6 0.4
    python3 tools/make_background.py wide-shot.jpg --phone tall-shot.jpg

Writes public/img/hero.webp (phones, 900 x 628) and public/img/hero-wide.webp (laptops, 1536 x 620). The edges fade to
white, which the site blends into its paper colour. --focus is the point to keep in the middle of the crop, as fractions
of the width and height (0.5 0.5 is the centre). --phone uses a second picture for the phone version, for when the
wide picture loses too much once it's cropped narrower. Needs Pillow and NumPy: pip install pillow numpy
"""
import argparse, os
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'img')

def crop(im, w, h, fx, fy):
    """Cover w x h, keeping the focus point as central as the picture allows."""
    s = max(w / im.width, h / im.height)
    im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    x = min(max(round(im.width * fx - w / 2), 0), im.width - w)
    y = min(max(round(im.height * fy - h / 2), 0), im.height - h)
    return im.crop((x, y, x + w, y + h))

def fade(a, seed=3):
    """An irregular fade to white along every edge, deepest at the bottom, so the picture has no straight seam."""
    h, w = a.shape[:2]
    rng = np.random.default_rng(seed)
    def wander(n, scale):
        x = np.arange(n) / n
        return sum(np.sin(x * np.pi * f + rng.uniform(0, 6)) * amp for f, amp in ((3, .3), (7, .15), (17, .08))) * scale
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
    bottom = h * (.97 + wander(w, .025))[None, :]
    top = h * (.0 + wander(w, .02))[None, :]
    left = w * (.0 + wander(h, .012))[:, None]
    right = w * (1 + wander(h, .012))[:, None]
    soft = lambda d, width: np.clip(d / width, 0, 1)
    keep = soft(bottom - ys, h * .14) * soft(ys - top, h * .06) * soft(xs - left, w * .035) * soft(right - xs, w * .035)
    keep = keep ** 1.4
    return (a * keep[..., None] + 255 * (1 - keep[..., None])).clip(0, 255).astype(np.uint8)

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('picture')
    ap.add_argument('--focus', nargs=2, type=float, default=(.5, .5), metavar=('X', 'Y'))
    ap.add_argument('--phone', metavar='PICTURE', help='a different picture for phones')
    ap.add_argument('--no-fade', action='store_true', help='keep straight edges')
    a = ap.parse_args()
    wide = Image.open(a.picture).convert('RGB')
    phone = Image.open(a.phone).convert('RGB') if a.phone else wide
    for name, (w, h), im in (('hero.webp', (900, 628), phone), ('hero-wide.webp', (1536, 620), wide)):
        arr = np.asarray(crop(im, w, h, *a.focus)).astype(np.float32)
        out = arr.astype(np.uint8) if a.no_fade else fade(arr)
        Image.fromarray(out).save(os.path.join(OUT, name), quality=82, method=6)
        print('wrote public/img/' + name)

if __name__ == '__main__':
    main()

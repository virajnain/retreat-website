#!/usr/bin/env python3
"""Turn the picked raw art into web assets, normalised to each theme's paper so it melts into the page.
usage: python3 tools/process_art.py"""
import os
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW, OUT = os.path.join(ROOT, 'art/raw'), os.path.join(ROOT, 'public/img')
os.makedirs(OUT, exist_ok=True)
hexrgb = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)

def paper_tone(a):
    # median of the four corner patches = the blank paper
    h, w = a.shape[:2]; k = 40
    patches = np.concatenate([a[:k, :k].reshape(-1, 3), a[:k, -k:].reshape(-1, 3)])
    return np.median(patches, axis=0)

def normalise(a, target):
    # per-channel scale so the paper lands exactly on the theme's ground; ink stays put
    src = paper_tone(a)
    return np.clip(a * (target / src), 0, 255)

def bottom_dissolve(a, bg, frac=.16, seed=3):
    # bake an irregular fade along the bottom so the picture has no straight seam against the page
    h, w = a.shape[:2]; rng = np.random.default_rng(seed)
    x = np.arange(w)
    wander = sum(np.sin(x / w * np.pi * f + rng.uniform(0, 6)) * amp for f, amp in ((3, .025), (7, .012), (17, .006)))
    edge0 = h * (1 - frac) + wander * h
    y = np.arange(h)[:, None]
    t = np.clip((y - edge0[None, :]) / (h * frac * .9), 0, 1)
    t = t * t * (3 - 2 * t)
    return a * (1 - t[..., None]) + bg * t[..., None]

def cutout():
    a = np.asarray(Image.open(os.path.join(RAW, 'cutout_lodge_1.png')).convert('RGB'), float)
    bg = hexrgb('#FFFFFF')               # paper -> pure white; the page multiplies it onto its own ground
    a = normalise(a, bg)
    a = a[:900]                                  # keep the sky, lodge and the first marsh bands
    a = bottom_dissolve(a, bg)
    Image.fromarray(a.astype('uint8')).save(os.path.join(OUT, 'cutout.webp'), 'WEBP', quality=84, method=6)

def watercolor():
    a = np.asarray(Image.open(os.path.join(RAW, 'watercolor_lodge_1.png')).convert('RGB'), float)
    a = normalise(a, hexrgb('#FFFFFF'))
    Image.fromarray(a.astype('uint8')).save(os.path.join(OUT, 'watercolor.webp'), 'WEBP', quality=82, method=6)

def engraving():
    a = np.asarray(Image.open(os.path.join(RAW, 'engraving_lodge_1.png')).convert('RGB'), float)
    paper = paper_tone(a)
    lum = (a / paper).mean(axis=2)                   # 1 = paper, 0 = solid ink
    alpha = np.clip((1 - lum) / .82, 0, 1)
    alpha = np.clip((alpha - .07) / .93, 0, 1)      # noise floor: blank paper must be fully transparent
    ink = np.array([27, 26, 23], float)
    rgba = np.dstack([np.broadcast_to(ink, a.shape), alpha * 255]).astype('uint8')
    im = Image.fromarray(rgba)
    im = im.crop(im.getbbox())
    im.thumbnail((560, 560))
    im.save(os.path.join(OUT, 'engraving.webp'), 'WEBP', quality=70, method=6)

def dissolve(a, bg, top=0.0, bottom=0.0, seed=5):
    # irregular fades along the top and bottom edges so the picture melts into the page instead of ending in a straight line
    h, w = a.shape[:2]; rng = np.random.default_rng(seed); x = np.arange(w); y = np.arange(h)[:, None]
    def wander(): return sum(np.sin(x / w * np.pi * f + rng.uniform(0, 6)) * amp for f, amp in ((3, .02), (7, .01), (17, .005)))
    t = np.zeros((h, w))
    if bottom:
        e = h * (1 - bottom) + wander() * h
        t = np.maximum(t, np.clip((y - e[None, :]) / (h * bottom * .9), 0, 1))
    if top:
        e = h * top + wander() * h
        t = np.maximum(t, np.clip((e[None, :] - y) / (h * top * .9), 0, 1))
    t = t * t * (3 - 2 * t)
    return a * (1 - t[..., None]) + bg * t[..., None]

def lodge(name='lodge_edit_1.png'):
    # the Essex Woods lodge (tools/gen_lodge.py), as a wide band for laptops and a squarer crop for phones;
    # paper -> white so the page multiplies it onto its own ground
    a = normalise(np.asarray(Image.open(os.path.join(RAW, name)).convert('RGB'), float), hexrgb('#FFFFFF'))
    white = hexrgb('#FFFFFF')
    wide = dissolve(a[40:660], white, top=.1, bottom=.18, seed=5)
    Image.fromarray(wide.astype('uint8')).save(os.path.join(OUT, 'lodge-wide.webp'), 'WEBP', quality=84, method=6)
    tall = dissolve(a[20:760, 120:1180], white, top=.08, bottom=.16, seed=9)
    # soft sides too, for the sign-in page where this crop sits in a column rather than edge to edge
    tall = np.transpose(dissolve(np.transpose(tall, (1, 0, 2)), white, top=.05, bottom=.05, seed=13), (1, 0, 2))
    im = Image.fromarray(tall.astype('uint8')); im.thumbnail((900, 900))
    im.save(os.path.join(OUT, 'lodge.webp'), 'WEBP', quality=84, method=6)

if __name__ == '__main__':
    import sys
    if sys.argv[1:] == ['lodge']: lodge()
    else: cutout(); watercolor(); engraving()
    for f in sorted(os.listdir(OUT)): print(f, os.path.getsize(os.path.join(OUT, f)) // 1024, 'KB')

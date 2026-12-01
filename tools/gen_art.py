#!/usr/bin/env python3
"""Generate the bespoke pictures for the workshop portal's design directions (gpt-image-2.5-flare).

usage: python3 tools/gen_art.py [name ...]     # default: all; cached files are skipped
Raw PNGs land in art/raw/<name>_<n>.png. Pick one, then process it into public/img/ (see process()).
"""
import os, re, sys, json, base64, time, urllib.request, urllib.error, concurrent.futures as cf

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "art/raw"); os.makedirs(RAW, exist_ok=True)
MODEL = "gpt-image-2.5-flare"

SCENE = ("a large weathered-shingle New England retreat lodge with a steep roof, two brick chimneys and a long porch, set among "
         "tall dark pine trees; beyond it a salt marsh with winding tidal creeks opens onto a calm bay and a low wooded point")

JOBS = {
    # Cut-Out direction (AIST house style): Matisse gouache cut-outs, AIST teals on cream, empty sky on the left for text.
    "cutout_lodge": ("1536x1024", "high", 2,
        "A very wide scene made entirely of hand-cut painted paper in the style of Henri Matisse's late gouache cut-outs: big, "
        "simple flat shapes with confident scissor-cut edges and visible gouache brush texture, on warm cream paper (#F3EEE3). "
        f"Subject: {SCENE}. Composition: the lodge and pines sit in the right half; the marsh and the bay run along the whole "
        "bottom of the picture in wide wavy bands and off the bottom edge; the sky is plain, empty cream paper and takes up the "
        "whole left 40% and the top, with nothing in it. Strictly limited palette: the lodge, roofs and pines are cut from deep "
        "teal paper (#0F89AB and a darker #0C6D88); the water is two blues (cobalt and pale sky blue); the marsh grass is sand "
        "ochre; exactly one coral-red door. Windows are cream paper. Fewer, larger shapes; no small details, no text, no "
        "outlines, no gradients, no people, no border or vignette."),
    # Programme direction: loose watercolour on warm white paper that dissolves into the page (praxis.forum lineage).
    "watercolor_lodge": ("1536x1024", "high", 2,
        "A loose, luminous watercolour painting on warm white cold-press paper (#fbf9f4), in the manner of a 19th-century "
        f"plein-air sketch: {SCENE}. Soft wet-in-wet washes of pine green, slate blue and warm grey, a few crisp dry-brush "
        "accents on the roof and porch. The painting is a vignette: its edges dissolve irregularly into the blank paper on "
        "all sides, and the upper-left third is untouched white paper with only the faintest wash. Late afternoon November "
        "light, quiet and calm. No people, no text, no frame, no border, no signature."),
    # Bulletin direction: a small wood-engraving vignette for the masthead.
    "engraving_lodge": ("1024x1024", "high", 2,
        "A small wood engraving, black ink on off-white newsprint paper (#f6f3ec), in the style of 1930s Thomas Bewick-inspired "
        f"newspaper vignettes: {SCENE}, framed as a rounded oval vignette that fades into the paper. Fine parallel and "
        "cross-hatched lines, strong blacks, lots of white paper. Only black ink. No text, no border, no signature."),
}

def key():
    return re.search(r'^export OPENAI_API_KEY="(sk-[^"]+)"', open(os.path.expanduser("~/.zshrc")).read(), re.M).group(1)

def gen(name, i):
    size, quality, _, prompt = JOBS[name]
    out = os.path.join(RAW, f"{name}_{i}.png")
    if os.path.exists(out): return out, "cached"
    body = json.dumps({"model": MODEL, "prompt": prompt, "size": size, "quality": quality, "n": 1,
                       "output_format": "png"}).encode()
    req = urllib.request.Request("https://api.openai.com/v1/images/generations", data=body,
                                 headers={"Authorization": f"Bearer {key()}", "Content-Type": "application/json"})
    for attempt in range(6):
        try:
            r = json.load(urllib.request.urlopen(req, timeout=900)); break
        except urllib.error.HTTPError as e:
            msg = e.read().decode()[:300]
            if e.code in (429, 500, 502, 503) and attempt < 5: time.sleep(30); continue
            return out, "ERROR " + msg
        except Exception as e:
            if attempt < 5: time.sleep(20); continue
            return out, "ERROR " + str(e)
    open(out, "wb").write(base64.b64decode(r["data"][0]["b64_json"]))
    return out, "ok"

if __name__ == "__main__":
    names = sys.argv[1:] or list(JOBS)
    tasks = [(n, i) for n in names for i in range(1, JOBS[n][2] + 1)]
    with cf.ThreadPoolExecutor(3) as ex:
        for out, st in ex.map(lambda t: gen(*t), tasks):
            print(st, out, flush=True)

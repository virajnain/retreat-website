#!/usr/bin/env python3
"""The Essex Woods lodge as a Matisse cut-out, from the venue photos (art/ref/venue_2.png, venue_3.png).
usage: python3 tools/gen_lodge.py   -> art/raw/lodge_edit_<n>.png (photo-referenced) and lodge_gen_<n>.png (description only)"""
import os, re, json, base64, time, uuid, urllib.request, urllib.error, concurrent.futures as cf
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'art/raw'); os.makedirs(RAW, exist_ok=True)
REFS = [os.path.join(ROOT, 'art/ref', f) for f in ('venue_2.png', 'venue_3.png')]

PLACE = ("the Essex Woods retreat lodge in the photographs: a tall, boxy three-storey building clad in dark weathered vertical "
         "boards, with flat roofs stepping down at different heights, a large grid of square window panes high on the front, a "
         "wooden balcony with an outside staircase climbing the right side, and a glassed-in sunroom along the ground floor")
SCENE = (f"Seen from slightly above, as if from the top of a tall pine: {PLACE}, standing in a clearing among tall pines and "
         "leafy oaks whose trunks are wrapped in ivy. A pale gravel path edged with timber, with flat stepping stones, winds up "
         "from the bottom edge of the picture to the front steps, past one big grey boulder, a squat stone lantern and two "
         "Adirondack chairs. A string of small round lights hangs between two trees.")
STYLE = ("made entirely of hand-cut painted paper in the style of Henri Matisse's late gouache cut-outs: big, simple flat "
         "shapes with confident scissor-cut edges and visible gouache brush texture, on warm cream paper (#F3EEE3). Strictly "
         "limited palette: the lodge's boards are deep teal (#0C6D88) with the darker roofs nearly black-teal; the trees are "
         "round and pointed shapes in two teals (#0F89AB, #0C6D88) and a sage green; the gravel path and stepping stones are "
         "cream and sand ochre; the boulder is warm grey; the windows are cream paper; exactly one coral-red accent (the two "
         "chairs). The sky is plain, empty cream paper across the whole upper-left third, with nothing in it, and the picture "
         "is wide. Fewer, larger shapes; no small details, no text, no signs, no outlines, no gradients, no people, no border.")
PROMPT_EDIT = f"Redraw this place as a wide picture {STYLE} {SCENE} Keep the building's real shape from the photographs."
PROMPT_GEN = f"A wide picture {STYLE} {SCENE}"

def key(): return re.search(r'^export OPENAI_API_KEY="(sk-[^"]+)"', open(os.path.expanduser('~/.zshrc')).read(), re.M).group(1)

def call(req):
    for attempt in range(6):
        try: return json.load(urllib.request.urlopen(req, timeout=900))
        except urllib.error.HTTPError as e:
            msg = e.read().decode()[:300]
            if e.code in (429, 500, 502, 503) and attempt < 5: time.sleep(30); continue
            raise RuntimeError(msg)

def edit(i):
    out = os.path.join(RAW, f'lodge_edit_{i}.png')
    if os.path.exists(out): return out, 'cached'
    b = uuid.uuid4().hex
    def part(name, val, fn=None, ct=None):
        h = f'--{b}\r\nContent-Disposition: form-data; name="{name}"' + (f'; filename="{fn}"\r\nContent-Type: {ct}' if fn else '') + '\r\n\r\n'
        return h.encode() + (val if isinstance(val, bytes) else val.encode()) + b'\r\n'
    body = b''.join([part('model', 'gpt-image-2.5-sunburst'), part('prompt', PROMPT_EDIT), part('size', '1536x1024'), part('quality', 'high'), part('output_format', 'png')]
                    + [part('image[]', open(r, 'rb').read(), os.path.basename(r), 'image/png') for r in REFS]) + f'--{b}--\r\n'.encode()
    req = urllib.request.Request('https://api.openai.com/v1/images/edits', data=body, headers={'Authorization': f'Bearer {key()}', 'Content-Type': f'multipart/form-data; boundary={b}'})
    try: r = call(req)
    except Exception as e: return out, 'ERROR ' + str(e)
    open(out, 'wb').write(base64.b64decode(r['data'][0]['b64_json'])); return out, 'ok'

def gen(i):
    out = os.path.join(RAW, f'lodge_gen_{i}.png')
    if os.path.exists(out): return out, 'cached'
    body = json.dumps({'model': 'gpt-image-2.5-flare', 'prompt': PROMPT_GEN, 'size': '1536x1024', 'quality': 'high', 'n': 1, 'output_format': 'png'}).encode()
    req = urllib.request.Request('https://api.openai.com/v1/images/generations', data=body, headers={'Authorization': f'Bearer {key()}', 'Content-Type': 'application/json'})
    try: r = call(req)
    except Exception as e: return out, 'ERROR ' + str(e)
    open(out, 'wb').write(base64.b64decode(r['data'][0]['b64_json'])); return out, 'ok'

if __name__ == '__main__':
    with cf.ThreadPoolExecutor(4) as ex:
        for out, st in ex.map(lambda f: f(), [lambda: edit(1), lambda: edit(2), lambda: gen(1), lambda: gen(2)]):
            print(st, out, flush=True)

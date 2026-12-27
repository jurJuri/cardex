"""Draws phone camera frames of cards on a table, to test the finished scanner end to end.
Written separately from the training distortions on purpose.
Usage: python make_test_scenes.py <siteDir> <langImageDir> <outDir> <perLanguage>
"""
import json, sys, os, glob, math, random, urllib.request
import numpy as np, cv2
SITE, LANG, OUT, N = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]); os.makedirs(OUT, exist_ok=True)
cat = json.load(open(f'{SITE}/data/catalog.json', encoding='utf8')); random.seed(11); np.random.seed(11); FW, FH = 1080, 1920
def fetch(u): return cv2.imdecode(np.frombuffer(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0'}), timeout=20).read(), np.uint8), 1)
def table():
    base = np.array(random.choice([(70, 100, 140), (40, 60, 90), (150, 160, 170), (60, 60, 65), (120, 90, 60), (210, 215, 220)]), np.float32)
    y, x = np.mgrid[0:FH, 0:FW].astype(np.float32); n = cv2.resize(np.random.randn(FH // 40, 40).astype(np.float32), (FW, FH), interpolation=cv2.INTER_CUBIC)
    g = np.sin(x / random.uniform(14, 40) + n * 2.2) * random.uniform(0, 14) + n * 7 + np.random.randn(FH, FW).astype(np.float32) * 3
    return np.clip(base + g[..., None], 0, 255)
def scene(card, gw):
    ch, cw = card.shape[:2]; img = table(); cx, cy = FW / 2 + random.uniform(-.05, .05) * gw, FH * .35 + random.uniform(-.05, .05) * gw
    w = gw * random.uniform(.84, 1.02); h = w * 1.4; a = math.radians(random.uniform(-5, 5)); q = np.array([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]) @ np.array([[math.cos(a), math.sin(a)], [-math.sin(a), math.cos(a)]])
    q[:2] *= random.uniform(.94, 1.0); q += [cx, cy]; q += np.random.uniform(-.012, .012, (4, 2)) * gw
    M = cv2.getPerspectiveTransform(np.float32([[0, 0], [cw, 0], [cw, ch], [0, ch]]), np.float32(q)); m = np.zeros((ch, cw), np.float32); r = int(cw * .045)
    cv2.rectangle(m, (r, 0), (cw - r, ch), 1, -1); cv2.rectangle(m, (0, r), (cw, ch - r), 1, -1); [cv2.circle(m, p, r, 1, -1) for p in ((r, r), (cw - r, r), (r, ch - r), (cw - r, ch - r))]
    m = cv2.warpPerspective(m, M, (FW, FH), flags=cv2.INTER_AREA)[..., None]; c = cv2.warpPerspective(card, M, (FW, FH), flags=cv2.INTER_LINEAR).astype(np.float32)
    sh = cv2.GaussianBlur(np.roll(m[..., 0], (14, 10), (0, 1)), (0, 0), 16)[..., None]; img = img * (1 - .45 * sh); img = img * (1 - m) + c * m
    y, x = np.mgrid[0:FH, 0:FW].astype(np.float32); d = random.uniform(0, 6.28); img *= (1 + random.uniform(.05, .35) * ((x / FW - .5) * math.cos(d) + (y / FH - .5) * math.sin(d)))[..., None]
    kind = random.choice(['none', 'window', 'lamp', 'foil', 'none'])
    if kind == 'window': k = np.zeros((FH, FW), np.float32); p = np.float32([cx + random.uniform(-.4, .3) * w, cy + random.uniform(-.5, .3) * h]); cv2.fillConvexPoly(k, np.int32([p, p + [w * .28, 30], p + [w * .24, h * .3], p + [-w * .04, h * .27]]), 1); img += cv2.GaussianBlur(k, (0, 0), 9)[..., None] * random.uniform(50, 130) * m
    if kind == 'lamp': img += np.exp(-((x - cx - random.uniform(-.3, .3) * w) ** 2 + (y - cy - random.uniform(-.4, .4) * h) ** 2) / (w * random.uniform(.08, .16)) ** 2)[..., None] * 230 * m
    if kind == 'foil': t = (x * .7 + y) / random.uniform(60, 160); img += np.stack([np.sin(t), np.sin(t + 2), np.sin(t + 4)], -1) * 26 * m
    img = img * np.array([random.uniform(.82, 1.1), 1, random.uniform(.9, 1.12)]) * random.uniform(.6, 1.12); s = random.choice([0, .8, 1.3, 2.]); img = cv2.GaussianBlur(img, (0, 0), s) if s else img
    return np.clip(img + np.random.randn(FH, FW, 3) * random.uniform(2, 7), 0, 255).astype(np.uint8), kind
pick = []; pairs = sorted(int(os.path.basename(f).split('_')[0]) for f in glob.glob(f'{LANG}/*_it.webp')); W = random.sample(pairs, N * 2); pick += [(i, 'en') for i in W[:N]] + [(i, 'it') for i in W[N:]]
ja = [i for i, r in enumerate(cat['cards']) if cat['sets'][r[0]]['r'] == 'j' and r[7]]; pick += [(i, 'ja') for i in random.sample(ja, N)]; out = []
for i, l in pick:
    try: c = fetch(f"https://tcgplayer-cdn.tcgplayer.com/product/{cat['cards'][i][7]}_in_1000x1000.jpg") if l == 'ja' else cv2.imdecode(np.fromfile(f'{LANG}/{i}_{l}.webp', np.uint8), 1)
    except Exception: continue
    if c is None or c.shape[1] > c.shape[0]: continue
    im, k = scene(c, FH / 812 * 375 * .74); f = f'{len(out)}.jpg'; cv2.imwrite(f'{OUT}/{f}', im, [cv2.IMWRITE_JPEG_QUALITY, 82]); out.append({'f': f, 'i': i, 'lang': l, 'glare': k})
for n in range(6): f = f'empty{n}.jpg'; cv2.imwrite(f'{OUT}/{f}', table().astype(np.uint8)); out.append({'f': f, 'i': -1, 'lang': '', 'glare': 'none'})
json.dump(out, open(f'{OUT}/list.json', 'w')); print(len(out), 'scenes')

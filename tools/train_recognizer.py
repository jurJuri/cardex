"""Trains the small network that turns a card photo into a 128 number fingerprint.
Every catalogue card is its own class. Clean pictures are the references and heavily
distorted copies (angle, glare, blur, light, background) play the part of phone photos.
Usage: python train_recognizer.py <siteDir> <imageDir> <workDir> [pack|train|eval|export]
"""
import json, sys, os, math, time
from concurrent.futures import ThreadPoolExecutor
import numpy as np, cv2, torch, timm
import torch.nn as nn, torch.nn.functional as F

SITE, IMG, WORK, STEP = sys.argv[1:5]
W, H, DIM = 192, 256, 128
DEV = 'cuda'
TD, TP = 'https://assets.tcgdex.net', 'https://tcgplayer-cdn.tcgplayer.com/product'
name = lambda u: u.split('/', 3)[3].replace('/', '_')

def refs():
    cat = json.load(open(f'{SITE}/data/catalog.json', encoding='utf8'))
    out = []
    for r in cat['cards']:
        s = cat['sets'][r[0]]
        if s['r'] == 'w':
            u = lambda l: name(f"{TD}/{l}/{s['p']}/{r[1]}/low.webp")
            out.append((u('en') if r[6] & 1 else f'product_{r[7]}_200w.jpg' if r[7] else u('it') if r[6] & 2 else None, u('it') if r[6] & 2 else None))
        else:
            out.append((f'product_{r[7]}_200w.jpg' if r[7] else name(f"{TD}/ja/{s['p']}/{r[10]}/low.webp") if r[6] & 4 else None, None))
    return cat, out

def read(f):
    try:
        im = cv2.imdecode(np.fromfile(f'{IMG}/{f}', np.uint8), cv2.IMREAD_COLOR)
        if im is None: return None
        h, w = im.shape[:2]
        if w > h * 1.05: im = cv2.rotate(im, cv2.ROTATE_90_CLOCKWISE)
        return cv2.cvtColor(cv2.resize(im, (W, H), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB)
    except Exception: return None

def pack():
    cat, rf = refs()
    files = sorted({f for a in rf for f in a if f and os.path.exists(f'{IMG}/{f}')})
    mm = np.lib.format.open_memmap(f'{WORK}/pack.npy', 'w+', np.uint8, (len(files), 3, H, W))
    ok = np.zeros(len(files), bool)
    def job(i):
        im = read(files[i])
        if im is not None: mm[i] = im.transpose(2, 0, 1); ok[i] = True
    with ThreadPoolExecutor(14) as ex: list(ex.map(job, range(len(files))))
    mm.flush()
    pos = {f: i for i, f in enumerate(files) if ok[i]}
    m = np.array([[pos.get(a, -1), pos.get(b, -1)] for a, b in rf])
    np.save(f'{WORK}/map.npy', m)
    json.dump([c[0] for c in cat['cards']], open(f'{WORK}/setof.json', 'w'))
    print('packed', len(files), 'cards with picture', int((m[:, 0] >= 0).sum()), 'of', len(m))

class Net(nn.Module):
    def __init__(s, pre=True):
        super().__init__()
        s.b = timm.create_model('mobilenetv4_conv_small.e2400_r224_in1k', pretrained=pre, num_classes=0)
        s.f = nn.Linear(1280, DIM)
        s.register_buffer('m', torch.tensor([.485, .456, .406]).view(1, 3, 1, 1)); s.register_buffer('d', torch.tensor([.229, .224, .225]).view(1, 3, 1, 1))
    def forward(s, x): return F.normalize(s.f(s.b((x - s.m) / s.d)), dim=1)

def homography(B, hard):
    """Random placement of the card inside the camera guide."""
    src = torch.tensor([[-1., -1], [1, -1], [1, 1], [-1, 1]], device=DEV).expand(B, 4, 2)
    a = (torch.rand(B, device=DEV) * 2 - 1) * math.radians(9 * hard)
    sc = 1 + (torch.rand(B, 1, 1, device=DEV) * .34 - .22) * hard
    asp = 1 + (torch.rand(B, 1, device=DEV) - .5) * .1
    x, y = src[..., 0] * W * asp, src[..., 1] * H
    dst = torch.stack([(x * a.cos()[:, None] - y * a.sin()[:, None]) / W, (x * a.sin()[:, None] + y * a.cos()[:, None]) / H], -1) * sc
    dst = dst + (torch.rand(B, 1, 2, device=DEV) - .5) * .2 * hard + (torch.rand(B, 4, 2, device=DEV) - .5) * .11 * hard
    # solve dst -> src
    X, Y, U, V = dst[..., 0], dst[..., 1], src[..., 0], src[..., 1]
    o, z = torch.ones_like(X), torch.zeros_like(X)
    A = torch.cat([torch.stack([X, Y, o, z, z, z, -U * X, -U * Y], -1), torch.stack([z, z, z, X, Y, o, -V * X, -V * Y], -1)], 1)
    h = torch.linalg.solve(A.float(), torch.cat([U, V], 1).float().unsqueeze(-1)).squeeze(-1)
    return torch.cat([h, torch.ones(B, 1, device=DEV)], 1).view(B, 3, 3)

gy, gx = torch.meshgrid(torch.linspace(-1, 1, H, device=DEV), torch.linspace(-1, 1, W, device=DEV), indexing='ij')
GRID = torch.stack([gx, gy, torch.ones_like(gx)], -1)

def smooth(B, c, n=4): return F.interpolate(torch.rand(B, c, n + 1, n, device=DEV), (H, W), mode='bicubic', align_corners=True)

@torch.no_grad()
def photo(x, hard=1.):
    B = len(x); r = lambda *s: torch.rand(*s, device=DEV)
    p = torch.einsum('bij,hwj->bhwi', homography(B, hard), GRID); g = p[..., :2] / p[..., 2:].clamp(min=.05)
    y = F.grid_sample(x, g, mode='bilinear', padding_mode='zeros', align_corners=True)
    m = ((g.abs() <= 1).all(-1)).float().unsqueeze(1)
    # background: plain colour, soft texture or another card
    bg = r(B, 3, 1, 1) * .9 + (smooth(B, 3) - .5) * r(B, 1, 1, 1) * .8 + (r(B, 1, H, W) - .5) * .12
    other = (r(B, 1, 1, 1) < .3).float(); bg = bg * (1 - other) + torch.roll(x, 1, 0).flip(-1) * other
    y = y * m + bg.clamp(0, 1) * (1 - m)
    # shadow and uneven light, then colour temperature, contrast and gamma
    y = y * (1 + (smooth(B, 1, 3) - .5) * r(B, 1, 1, 1) * 1.1)
    y = y * (1 + (r(B, 3, 1, 1) - .5) * .36) * (.55 + r(B, 1, 1, 1) * .85)
    mu = y.mean((1, 2, 3), keepdim=True); y = (y - mu) * (.6 + r(B, 1, 1, 1) * .75) + mu
    gsc = y.mean(1, keepdim=True); y = gsc + (y - gsc) * (.45 + r(B, 1, 1, 1) * .9)
    y = y.clamp(1e-3, 1) ** (.65 + r(B, 1, 1, 1) * .8)
    # sleeve or holo glare: soft blobs and diagonal streaks, sometimes rainbow
    for k in range(2):
        cx, cy, ang = r(B, 1, 1) * 2 - 1, r(B, 1, 1) * 2 - 1, r(B, 1, 1) * math.pi
        u = (gx - cx) * ang.cos() + (gy - cy) * ang.sin(); v = -(gx - cx) * ang.sin() + (gy - cy) * ang.cos()
        blob = torch.exp(-(u / (.06 + r(B, 1, 1) * .35)) ** 2 - (v / (.2 + r(B, 1, 1) * 2)) ** 2).unsqueeze(1)
        col = 1 - r(B, 3, 1, 1) * .55 * (r(B, 1, 1, 1) < .5)
        y = y + blob * col * (r(B, 1, 1, 1) < .55) * r(B, 1, 1, 1) * .95 * hard
    rain = torch.stack([torch.sin(gx[None] * (2 + 8 * r(B, 1, 1)) + gy[None] * (8 * r(B, 1, 1) - 4) + 6.28 * r(B, 1, 1) + s) for s in (0, 2.1, 4.2)], 1)
    y = y + rain * .16 * r(B, 1, 1, 1) * (r(B, 1, 1, 1) < .4)
    # focus and motion blur, low resolution, sensor noise
    f = r(B)
    lo = F.interpolate(F.interpolate(y, scale_factor=.42, mode='area'), (H, W), mode='bilinear'); mid = F.avg_pool2d(F.pad(y, (1,) * 4, mode='replicate'), 3, 1)
    mot = F.avg_pool2d(F.pad(y, (3, 3, 0, 0), mode='replicate'), (1, 7), 1)
    f = f.view(-1, 1, 1, 1); y = torch.where(f < .2, lo, torch.where(f < .45, mid, torch.where(f < .57, mot, y)))
    y = y + torch.randn_like(y) * r(B, 1, 1, 1) * .07
    # a finger over one edge
    fx, fy = (r(B, 1, 1) < .5).float() * 2 - 1, r(B, 1, 1) * 1.6 - .5
    fin = (((gx - fx) / .28) ** 2 + ((gy - fy) / .13) ** 2 < 1).float().unsqueeze(1) * (r(B, 1, 1, 1) < .25)
    y = y * (1 - fin) + fin * torch.tensor([.8, .6, .5], device=DEV).view(1, 3, 1, 1) * (.5 + r(B, 1, 1, 1) * .6)
    return y.clamp(0, 1)

class Data:
    def __init__(s):
        s.x = np.load(f'{WORK}/pack.npy', mmap_mode='r'); s.m = np.load(f'{WORK}/map.npy'); s.sets = np.array(json.load(open(f'{WORK}/setof.json')))
        s.ids = np.where(s.m[:, 0] >= 0)[0]
        rs = np.random.RandomState(7); hold = rs.rand(s.sets.max() + 1) < .08
        s.train = s.ids[~hold[s.sets[s.ids]]]; s.held = s.ids[hold[s.sets[s.ids]]]
    def load(s, rows):
        o = np.argsort(rows); a = np.empty((len(rows), 3, H, W), np.uint8); a[o] = s.x[np.asarray(rows)[o]]
        return torch.from_numpy(a)
def gpu(a): return a.to(DEV).float().div_(255).to(memory_format=torch.channels_last)

@torch.no_grad()
def embed_all(net, d):
    net.eval(); out = []
    with ThreadPoolExecutor(4) as ex:
        todo = list(range(0, len(d.ids), 512)); q = []
        while todo or q:
            while todo and len(q) < 6: q.append(ex.submit(lambda i: d.load(d.m[d.ids[i:i + 512], 0]), todo.pop(0)))
            x = gpu(q.pop(0).result())
            with torch.autocast('cuda', torch.bfloat16): out.append(net(x).float())
    return torch.cat(out)

@torch.no_grad()
def evaluate(net, d, n=3000, hard=1., seed=0):
    E = embed_all(net, d); pos = {c: i for i, c in enumerate(d.ids)}; res = {}
    for nm, pool in (('seen sets', d.train), ('new sets', d.held)):
        torch.manual_seed(seed); np.random.seed(seed); q = np.random.choice(pool, min(n, len(pool)), replace=False); t1 = t5 = 0
        for i in range(0, len(q), 250):
            b = q[i:i + 250]; it = (d.m[b, 1] >= 0) & (np.random.rand(len(b)) < .5)
            with torch.autocast('cuda', torch.bfloat16): e = net(photo(gpu(d.load(np.where(it, d.m[b, 1], d.m[b, 0]))), hard)).float()
            S = e @ E.T; true = torch.tensor([pos[c] for c in b], device=DEV)
            # same picture reprinted elsewhere counts as found: the app lists every version
            tw = (E[true] @ E.T) > .97
            top = S.topk(5).indices; hit = tw.gather(1, top) | (top == true[:, None]); t1 += hit[:, 0].sum().item(); t5 += hit.any(1).sum().item()
        res[nm] = (round(100 * t1 / len(q), 2), round(100 * t5 / len(q), 2))
    return res, E

def train():
    minutes = float(sys.argv[5]) if len(sys.argv) > 5 else 9
    d = Data(); net = Net().to(DEV, memory_format=torch.channels_last); print('train', len(d.train), 'held', len(d.held), flush=True)
    base = [p for n, p in net.named_parameters() if n.startswith('b.')]
    logt = nn.Parameter(torch.tensor(math.log(18.), device=DEV))
    opt = torch.optim.AdamW([{'params': base, 'k': .5}, {'params': net.f.parameters(), 'k': 1.}, {'params': [logt], 'k': .1, 'weight_decay': 0}], lr=1e-3, weight_decay=.03)
    sc = torch.amp.GradScaler('cuda', enabled=False); B = 256; ex = ThreadPoolExecutor(6); near = None; t0 = time.time(); step = 0; stop = minutes * 60
    ema = {k: v.detach().clone() for k, v in net.state_dict().items()}
    trainset = set(d.train.tolist())
    def batch():
        if near is None or np.random.rand() < .35: c = np.random.choice(d.train, B, replace=False)
        else:
            s = np.random.choice(len(d.ids), B // 5, replace=False)
            c = np.unique(near[s][:, np.random.permutation(near.shape[1])[:7]].ravel()); c = np.array([k for k in d.ids[c] if k in trainset]); np.random.shuffle(c); c = c[:B]
        it = (d.m[c, 1] >= 0) & (np.random.rand(len(c)) < .5)
        return d.load(d.m[c, 0]), d.load(np.where(it, d.m[c, 1], d.m[c, 0]))
    q = [ex.submit(batch) for _ in range(12)]; mine = .22; last = 0
    while (el := time.time() - t0) < stop:
        fr = el / stop; lr = 1.4e-3 * min(1, step / 200) * (.5 + .5 * math.cos(math.pi * fr)) + 1e-6
        for g in opt.param_groups: g['lr'] = lr * g['k']
        if fr > mine:
            E = embed_all(net, d); near = torch.cat([(E[i:i + 2048] @ E.T).topk(24).indices for i in range(0, len(E), 2048)]).cpu().numpy(); mine += .16
        a, b = map(gpu, q.pop(0).result()); q.append(ex.submit(batch)); net.train()
        hard = min(1., .4 + fr * 2)
        with torch.autocast('cuda', torch.bfloat16):
            ref = net((a * (1 + (torch.rand(len(a), 1, 1, 1, device=DEV) - .5) * .1)).clamp(0, 1)); e = net(photo(b, hard).contiguous(memory_format=torch.channels_last))
        with torch.autocast('cuda', enabled=False):
            S = e.float() @ ref.float().T * logt.exp().clamp(max=60)
            same = (ref.float() @ ref.float().T > .985) & ~torch.eye(len(ref), dtype=bool, device=DEV)  # identical reprints are not mistakes
            S = S.masked_fill(same, -1e4); y = torch.arange(len(S), device=DEV)
            loss = (F.cross_entropy(S, y) + F.cross_entropy(S.T, y)) / 2
        opt.zero_grad(set_to_none=True); sc.scale(loss).backward(); sc.unscale_(opt); nn.utils.clip_grad_norm_(net.parameters(), 5.); sc.step(opt); sc.update(); step += 1
        w = min(.998, step / (step + 20))
        with torch.no_grad():
            for k, v in net.state_dict().items(): ema[k].lerp_(v, 1 - w) if v.is_floating_point() else ema[k].copy_(v)
        if el - last > 60: last = el; torch.save(ema, f'{WORK}/net.pt'); print(f'{el:.0f}s step {step} loss {loss.item():.3f} T {logt.exp().item():.1f}', flush=True)
    net.load_state_dict(ema); torch.save(net.state_dict(), f'{WORK}/net.pt'); print('steps', step, evaluate(net, d)[0], flush=True)

if STEP == 'pack': pack()
elif STEP == 'train': train()
elif STEP == 'eval':
    d = Data(); net = Net(False).to(DEV); net.load_state_dict(torch.load(f'{WORK}/net.pt'))
    for h in (.5, 1., 1.25): print('hard', h, evaluate(net, d, hard=h)[0])
elif STEP == 'export':
    net = Net(False); net.load_state_dict(torch.load(f'{WORK}/net.pt', map_location='cpu')); net.eval()
    class Out(nn.Module):
        def __init__(s, n): super().__init__(); s.n = n
        def forward(s, x): return s.n(x.permute(0, 3, 1, 2).float() / 255)
    torch.onnx.export(Out(net), torch.zeros(1, H, W, 3, dtype=torch.float32), f'{WORK}/cards.onnx', input_names=['rgb'], output_names=['fp'], opset_version=17, dynamic_axes={'rgb': {0: 'n'}, 'fp': {0: 'n'}}, dynamo=False)
    print('onnx', os.path.getsize(f'{WORK}/cards.onnx'))

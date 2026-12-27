"""Trains the small network that tells Italian print from English print.
Usage: python train_language.py <siteDir> <langImageDir> <workDir> <minutes>
"""
import json, sys, os, math, time, glob
from concurrent.futures import ThreadPoolExecutor
import numpy as np, cv2, torch, timm, torch.nn as nn, torch.nn.functional as F
SITE, DIR, WORK, MIN = sys.argv[1], sys.argv[2], sys.argv[3], float(sys.argv[4])
CW, CH, LW, LH, DEV = 560, 784, 448, 352, 'cuda'
cat = json.load(open(f'{SITE}/data/catalog.json', encoding='utf8'))
ids = sorted({int(os.path.basename(f).split('_')[0]) for f in glob.glob(f'{DIR}/*_en.webp')} & {int(os.path.basename(f).split('_')[0]) for f in glob.glob(f'{DIR}/*_it.webp')})
def rd(a):
    im = cv2.imdecode(np.fromfile(f'{DIR}/{a[0]}_{a[1]}.webp', np.uint8), 0)
    return None if im is None else cv2.resize(im, (CW, CH), interpolation=cv2.INTER_AREA if im.shape[1] >= CW else cv2.INTER_CUBIC)
with ThreadPoolExecutor(12) as ex: pics = list(ex.map(rd, [(i, l) for i in ids for l in ('en', 'it')]))
ok = [k for k in range(len(ids)) if pics[2 * k] is not None and pics[2 * k + 1] is not None]
X = torch.from_numpy(np.stack([np.stack([pics[2 * k], pics[2 * k + 1]]) for k in ok])); del pics
# Some "Italian" pictures in the source are really the English scan: skip pairs that are identical.
diff = torch.tensor([(X[k, 0].float() - X[k, 1].float()).abs().mean().item() for k in range(len(X))]); X = X[diff > 1.5]; ids = [ids[ok[k]] for k in torch.where(diff > 1.5)[0].tolist()]
sets = np.array([cat['cards'][i][0] for i in ids]); hold = np.random.RandomState(3).rand(sets.max() + 1) < .12
tr, te = np.where(~hold[sets])[0], np.where(hold[sets])[0]; print('pairs', len(X), 'train', len(tr), 'held', len(te), flush=True)

class Net(nn.Module):
    def __init__(s, pre=True):
        super().__init__(); s.b = timm.create_model('mobilenetv4_conv_small.e2400_r224_in1k', pretrained=pre, num_classes=0, in_chans=1); s.c = nn.Conv2d(960, 2, 1)
    def forward(s, x):
        # Every small area votes for English or Italian and the clearest votes decide, because
        # only a few words on a card give the language away.
        e = s.c(s.b.forward_features((x - .5) / .25)).float().flatten(2); v = torch.logsumexp(e, 2)
        return v[:, 1] - v[:, 0]
gy, gx = torch.meshgrid(torch.linspace(-.12, 1, LH, device=DEV), torch.linspace(-1, 1, LW, device=DEV), indexing='ij')
G = torch.stack([gx, gy, torch.ones_like(gx)], -1)
def shot(x, hard=1.):
    B = len(x); r = lambda *s: torch.rand(*s, device=DEV)
    a = (r(B) * 2 - 1) * math.radians(6 * hard); sc = 1 + (r(B) * .3 - .12) * hard; A = torch.zeros(B, 3, 3, device=DEV); asp = CH / CW
    A[:, 0, 0] = a.cos() * sc; A[:, 0, 1] = a.sin() * sc * asp; A[:, 1, 0] = -a.sin() * sc / asp; A[:, 1, 1] = a.cos() * sc; A[:, 2, 2] = 1
    A[:, :2, 2] = (r(B, 2) - .5) * .16 * hard; A[:, 2, :2] = (r(B, 2) - .5) * .14 * hard
    p = torch.einsum('bij,hwj->bhwi', A, G); y = F.grid_sample(x, p[..., :2] / p[..., 2:].clamp(min=.05), align_corners=True)
    y = (y - .5) * (.55 + r(B, 1, 1, 1) * .6) + .5 + (r(B, 1, 1, 1) - .5) * .4
    sh = F.interpolate(r(B, 1, 4, 4), (LH, LW), mode='bicubic', align_corners=True); y = y + (sh - .5) * r(B, 1, 1, 1) * .7 * hard
    q = r(B, 1, 1, 1); k3 = F.avg_pool2d(F.pad(y, (1,) * 4, mode='replicate'), 3, 1)
    lo = F.interpolate(F.interpolate(y, scale_factor=.7, mode='area'), (LH, LW), mode='bilinear'); y = torch.where(q < .25, k3, torch.where(q < .5, lo, y))
    return (y + torch.randn_like(y) * r(B, 1, 1, 1) * .08).clamp(0, 1)
def get(k):  # both languages of each card
    x = X[torch.as_tensor(k)].flatten(0, 1)[:, None].to(DEV).float() / 255; return x, torch.tensor([0., 1.], device=DEV).repeat(len(k))
net = Net().to(DEV, memory_format=torch.channels_last); opt = torch.optim.AdamW(net.parameters(), lr=1e-3, weight_decay=.05); ema = {k: v.clone() for k, v in net.state_dict().items()}
t0 = time.time(); step = 0; last = 0
while (el := time.time() - t0) < MIN * 60:
    fr = el / MIN / 60
    for g in opt.param_groups: g['lr'] = 5e-4 * min(1, (step + 1) / 100) * (.5 + .5 * math.cos(math.pi * fr)) + 1e-6
    x, y = get(np.random.choice(tr, 32, replace=False)); net.train()
    with torch.autocast('cuda', torch.bfloat16): o = net(shot(x, min(1., fr * 2.5)).contiguous(memory_format=torch.channels_last))
    loss = F.binary_cross_entropy_with_logits(o.float(), y * .98 + .01); opt.zero_grad(); loss.backward(); nn.utils.clip_grad_norm_(net.parameters(), 3.); opt.step(); step += 1
    with torch.no_grad():
        w = min(.997, step / (step + 20))
        for k, v in net.state_dict().items(): ema[k].lerp_(v, 1 - w) if v.is_floating_point() else ema[k].copy_(v)
    if el - last > 20: last = el; torch.save(ema, f'{WORK}/lang.pt'); print(f'{el:.0f}s step {step} loss {loss.item():.3f}', flush=True)
net.load_state_dict(ema); net.eval(); torch.manual_seed(1)
with torch.no_grad():
    one = []; many = []
    for i in range(0, len(te), 32):
        x, y = get(te[i:i + 32]); o = torch.stack([net(shot(x)).float().clamp(-4, 4) for _ in range(6)]); one.append(((o[0] > 0) == (y > 0)).float()); many.append(((o.sum(0) > 0) == (y > 0)).float())
    print('steps', step, 'held sets: one look %.2f%%  six looks %.2f%%' % (100 * torch.cat(one).mean(), 100 * torch.cat(many).mean()))
torch.save(net.state_dict(), f'{WORK}/lang.pt')
class Out(nn.Module):
    def __init__(s, n): super().__init__(); s.n = n
    def forward(s, x): return s.n(x[:, None] / 255)
torch.onnx.export(Out(net.cpu()), torch.zeros(1, LH, LW), f'{WORK}/lang.onnx', input_names=['gray'], output_names=['it'], opset_version=17, dynamo=False)

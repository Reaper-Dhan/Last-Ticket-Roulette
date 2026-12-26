"""Prepares the travellers' textures from MakeHuman CC0 packs. Usage: python3 -I textures.py <unpacked packs> <out>"""
import colorsys, glob, os, sys
import numpy as np
from PIL import Image, ImageFilter

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
SYS = 'makehuman_system_assets/'

def load(pattern, size, mode='RGB'):
    f = sorted(glob.glob(os.path.join(SRC, pattern)))[0]
    return Image.open(f).convert(mode).resize((size, size), Image.LANCZOS)

def arr(im): return np.asarray(im).astype(np.float32) / 255
def save(a, name): Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).save(os.path.join(OUT, name + '.png'))
def lum(a): return (a[..., :3] * [0.3, 0.59, 0.11]).sum(-1)
def blur(g, r): return arr(Image.fromarray((np.clip(g, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)))

def normal_from(height, strength):
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = np.dstack([-dx, dy, np.ones_like(dx)])
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return n * 0.5 + 0.5

def skin(pattern, name, gain=(1, 1, 1), sat=1.0, contrast=1.15):
    a = arr(load(pattern, 2048))
    # the body under the clothes is never seen: plain skin there
    y0, y1, x0, x1 = int(.44 * 2048), int(.80 * 2048), int(.10 * 2048), int(.52 * 2048)
    a[y0:y1, x0:x1] = a[int(.30 * 2048):int(.34 * 2048), int(.25 * 2048):int(.40 * 2048)].reshape(-1, 3).mean(0)
    g = lum(a)[..., None]
    a = g + (a - g) * sat
    low = np.dstack([blur(a[..., i], 18) for i in range(3)])
    a = (low + (a - low) * contrast) * np.array(gain)   # deeper lines, freckles, stubble
    save(a, name)
    h = lum(a)
    fine = h - blur(h, 5)
    grain = np.random.default_rng(3).normal(0, 0.012, h.shape)
    save(normal_from(np.clip(0.5 + fine * 1.4 + blur(0.5 + grain, 1) - 0.5, 0, 1), 3.2)[::2, ::2], name + '_n')

def tint(a, colour, mask=None, floor=0.0):
    g = lum(a)
    m = np.ones_like(g, bool) if mask is None else mask
    ref = np.median(g[m])
    out = a.copy()
    shade = np.clip(1 + (g / max(ref, 1e-3) - 1) * 0.8, 0.25, 1.9)[..., None]
    out[m] = (shade * np.array(colour))[m] + floor
    return out

rgb = lambda h: tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))

def weave(size, kind):  # woollen cloth relief, tiled over the pattern pieces
    y, x = np.mgrid[0:size, 0:size]
    if kind == 'twill': return 0.5 + 0.5 * np.sin((x + y) * np.pi / 1.5)
    return blur(np.random.default_rng(1).random((size, size)), 0.7)

def cloth(diff, name, colour, mask=None, normal=None, size=1024, fuzz=0.05, flat=False, quiet=0.0):
    a = arr(load(diff, size))
    if flat: a[..., :3] = 0.4 + (lum(a) > 0.1)[..., None] * 0.12  # drop a printed pattern
    m = mask(a) if mask else None
    if quiet:  # shirts and ties, faded
        g = lum(a)[..., None]
        a = (g + (a - g) * (1 - quiet)) * (1 - quiet * 0.35)
    out = tint(a, colour, m)
    w = weave(size, 'twill') * 0.25 + weave(size, 'noise') * 0.75 - 0.5
    keep = np.ones(w.shape) if m is None else m
    out = out * (1 + (w * fuzz * 4 * keep)[..., None])
    save(out, name)
    n = arr(load(normal, size)) * 2 - 1 if normal else np.dstack([np.zeros_like(w)] * 2 + [np.ones_like(w)])
    d = normal_from(0.5 + w * 0.22, 1.0) * 2 - 1
    n = np.dstack([n[..., 0] + d[..., 0], n[..., 1] + d[..., 1], n[..., 2]])
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    save(n * 0.5 + 0.5, name + '_n')

skin('skins02/skins/jartur69_old*/*.png', 'anselm', (1.0, 0.90, 0.80), 1.35, 1.3)
skin('skins02/skins/onlytheghosts_old*/*.png', 'quill', (0.94, 0.92, 0.90), 0.8, 1.35)
skin('skins01/skins/onlytheghosts_old*/*diffuse*.png', 'tamsin', (0.95, 0.90, 0.87), 0.75, 1.75)
skin('skins02/skins/mindfront_skin_male_african*/*middleage.png', 'ode', (1.25, 1.22, 1.2), 0.95, 1.2)
skin('makehuman_system_assets/skins/middleage_african_female/*diffuse.png', 'vesper', (1.35, 1.3, 1.28), 0.95, 1.15)
skin('skins02/skins/jartur69_middleage*/*.png', 'rao', (0.74, 0.60, 0.47), 1.25, 1.35)
skin('skins01/skins/toigo_light_skin_female_ginger/*ginger.png', 'ilse', (0.98, 0.95, 0.92), 0.8, 1.3)
skin('makehuman_system_assets/skins/young_asian_male/*.png', 'pell', (1.0, 0.94, 0.86), 0.95, 1.25)

dark = lambda a: (lum(a) < 0.42) & (a.max(-1) - a.min(-1) < 0.16)
navy = lambda a: (a[..., 2] > a[..., 0] * 1.12) & (lum(a) < 0.45)
pink = lambda a: (a[..., 0] - a[..., 1] > 0.18) & (a[..., 2] - a[..., 1] > 0.12)
S = 'suits01/clothes/'
cloth('shirts01/clothes/toigo_fisherman_sweater/shirt-knit.png', 'sweater', rgb('6e4a30'), normal='shirts01/clothes/toigo_fisherman_sweater/shirt-knit-NORM.png' if False else None, size=1024, fuzz=0.03)
cloth(S + 'toigo_male_suit_tie_and_jacket/*diff.png', 'quill_suit', rgb('2b4045'), dark, quiet=0.5)
cloth(S + 'toigo_female_suit_2/Fsuit2.png', 'tamsin_suit', rgb('49283f'), pink, S + 'toigo_female_suit_2/Fsuit2-norm.png', quiet=0.4)
cloth(S + 'toigo_male_double-breasted_suit/DB-suit.png', 'ode_coat', rgb('6f6040'), navy, S + 'toigo_male_double-breasted_suit/DB-suit-norm.png', quiet=0.4)
cloth(S + 'toigo_male_double-breasted_suit/DB-suit.png', 'conductor_coat', rgb('1b2336'), navy, S + 'toigo_male_double-breasted_suit/DB-suit-norm.png', quiet=0.6)
cloth(S + 'toigo_female_double-breasted_suit/DB-suit-Fem.png', 'vesper_suit', rgb('2c4a38'), dark, S + 'toigo_female_double-breasted_suit/DB-suit-Fem-norm.png', quiet=0.4)
cloth(S + 'toigo_suit_with_jacket_and_bowtie/SuitBowtie-diff2.png', 'rao_suit', rgb('5a4030'), dark, quiet=0.45)
cloth(S + 'toigo_female_suit/MHSuitsFem-diff.png', 'ilse_suit', rgb('4c5a6c'), dark, quiet=0.35)
cloth(S + 'toigo_suit_with_dinner_jacket/SuitDinnerJacket.png', 'pell_jacket', rgb('b5a685'), lambda a: lum(a) > 0.7, S + 'toigo_suit_with_dinner_jacket/SuitDinnerJacket-norm.png', quiet=0.2)
coat = arr(Image.open(os.path.join(OUT, 'conductor_coat.png')))
patch = coat[:215, 805:]; g = lum(patch)[..., None]     # the button corner of the sheet
patch[:] = np.clip(0.55 + (g / max(float(g.mean()), 1e-3) - 1) * 0.5, 0.15, 1.3) * np.array(rgb('c08a34')) * 1.5
save(coat, 'conductor_coat')
save(np.ones((64, 64, 3)) * np.array(rgb('d9d4c6')), 'gloves'); save(np.ones((64, 64, 3)) * np.array((.5, .5, 1)), 'gloves_n')
cloth('hats01/clothes/jujube_newsboy_cap/newsboy_cap.png', 'cap', rgb('4d3d2e'))
cloth('hats01/clothes/aethelraed_unraed_cloche_hat/*.png', 'cloche', rgb('3d2036'), lambda a: np.ones(a.shape[:2], bool), flat=True)
cloth(SYS + 'clothes/fedora01/fedora_diffuse.png', 'fedora', rgb('3b3029'))
for f, n in (('diffuse', 'helmet'), ('normal', 'helmet_n')):
    a = arr(load(f'hats02/clothes/mrgreaterthan_m1_helmet/M1Helmet_{f}.png', 1024))
    save(a * 1.5 if n == 'helmet' else a, n)

"""Esculpe as mãos (SDF com união suave) e grava public/models/hands.bin e fore.bin.

Unidades: cm. O ferrolho fica em y=0, com a traseira em z=0 e o cano para -Z.
Formato: para cada parte, uint32 nVert, uint32 nIdx, int16 pos[3n] (1/500 cm),
int8 nor[3n] + preenchimento até 4 bytes, uint32 idx. Ordem: ver PARTS.
"""
import numpy as np
from skimage import measure
import fast_simplification as fs

def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)

def cap(P, a, b, ra, rb=None):
    rb = ra if rb is None else rb
    a, b = np.array(a, float), np.array(b, float)
    ab = b - a
    t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(P - a - t[..., None] * ab, axis=-1) - (ra + (rb - ra) * t)

def ell(P, c, r, tilt=0.0):
    q = P - np.array(c, float)
    s, co = np.sin(tilt), np.cos(tilt)
    y, z = q[..., 1] * co + q[..., 2] * s, -q[..., 1] * s + q[..., 2] * co
    q = np.stack([q[..., 0], y, z], -1) / np.array(r, float)
    k = np.linalg.norm(q, axis=-1)
    return (k - 1) * min(r)

def chain(P, pts, rs):
    d = None
    for i in range(len(pts) - 1):
        c = cap(P, pts[i], pts[i + 1], rs[i], rs[i + 1])
        d = c if d is None else smin(d, c, 0.25)
    # vincos do couro nas dobras
    for p in pts[1:-1]:
        r = np.linalg.norm(P - np.array(p, float), axis=-1)
        d = d + 0.07 * np.exp(-((r - 1.05) / 0.13) ** 2)
    return d

def leather(P):
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    n = np.sin(2.1 * x + 1.3 * np.sin(1.7 * z)) * np.sin(1.9 * y + np.sin(2.3 * x)) * np.sin(2.4 * z + 1.1 * np.sin(1.3 * y))
    return 0.05 * n

def right(P):
    d = ell(P, (1.9, -6.6, 0.6), (1.75, 4.0, 3.1), 0.3)
    d = smin(d, cap(P, (0.3, -3.5, 0.5), (2.3, -5.4, 0.8), 1.2, 1.7), 1.0)
    d = smin(d, cap(P, (1.8, -7.6, 2.2), (2.7, -10.2, 6.2), 2.35, 2.3), 1.6)
    f = [
        ([(3.2, -3.9, -1.2), (2.7, -3.35, -4.8), (1.3, -3.6, -7.9), (-0.2, -3.8, -7.6)], [1.05, .9, .8, .68]),
        ([(3.4, -5.4, -1.2), (2.9, -5.3, -5.4), (0.4, -5.3, -7.4), (-2.0, -5.3, -5.6)], [1.1, 1.0, .92, .8]),
        ([(3.4, -7.2, -0.6), (2.9, -7.2, -4.9), (0.4, -7.2, -6.8), (-2.0, -7.2, -5.0)], [1.05, .98, .9, .78]),
        ([(3.1, -8.9, 0.1), (2.6, -9.0, -4.0), (0.4, -9.0, -5.8), (-1.8, -9.0, -4.2)], [.95, .86, .8, .7]),
    ]
    for pts, rs in f:
        d = smin(d, chain(P, pts, rs), 0.32)
        k = np.array(pts[0]) + (0.75, 0.25, 0.1)
        d = smin(d, ell(P, k, (0.75, 0.72, 1.05)), 0.12)
    d = smin(d, chain(P, [(0.2, -4.3, 1.3), (-1.8, -3.3, -1.6), (-2.05, -2.7, -5.4)], [1.3, 1.02, .8]), 0.4)
    # punho com fecho
    d = smin(d, cap(P, (2.65, -10.1, 6.0), (3.0, -11.0, 7.6), 2.62, 2.62), 0.15)
    return d + leather(P)

def left(P):
    d = ell(P, (-3.3, -6.7, -1.2), (1.6, 3.9, 3.3), 0.25)
    d = smin(d, cap(P, (-2.6, -7.2, 1.6), (-4.6, -10.4, 5.6), 2.3, 2.3), 1.7)
    ys = [-5.2, -7.0, -8.8, -10.4]
    zs = [0, .5, 1.1, 1.8]
    rr = [1.0, 1.02, .97, .85]
    for y, z, r in zip(ys, zs, rr):
        pts = [(-4.0, y, -3.4 + z), (-2.3, y, -7.9 + z), (1.6, y + .1, -9.2 + z), (3.9, y + .2, -6.6 + z)]
        d = smin(d, chain(P, pts, [r * 1.05, r, r * .95, r * .8]), 0.3)
        d = smin(d, ell(P, (-4.75, y + .1, -3.2 + z), (.75, .72, 1.05)), 0.12)
    d = smin(d, chain(P, [(-3.4, -5.0, 0.2), (-3.35, -3.2, -3.8), (-2.55, -2.25, -8.4)], [1.55, 1.08, .82]), 0.45)
    d = smin(d, cap(P, (-4.5, -10.3, 5.4), (-5.0, -11.3, 7.0), 2.62, 2.62), 0.15)
    return d + leather(P)

def fore(P):
    """Esquerda por baixo da telha das armas longas, cujo eixo passa pela origem."""
    d = ell(P, (-0.5, -3.0, 0.4), (2.5, 1.45, 3.6), 0.12)
    d = smin(d, cap(P, (-0.9, -3.4, 2.2), (-2.9, -5.6, 6.0), 2.0, 2.25), 1.5)
    for z, r in zip([-2.9, -1.0, 0.9, 2.7], [.95, 1.0, .97, .85]):
        pts = [(0.7, -3.3, z), (2.75, -2.35, z - .1), (3.05, -0.1, z - .3), (2.35, 1.5, z - .5)]
        d = smin(d, chain(P, pts, [r * 1.05, r, r * .93, r * .78]), 0.3)
    d = smin(d, chain(P, [(-1.9, -3.0, 2.0), (-3.05, -1.2, 0.2), (-2.75, 0.9, -2.2)], [1.45, 1.05, .82]), 0.45)
    d = smin(d, cap(P, (-2.8, -5.5, 5.8), (-3.5, -6.5, 7.4), 2.55, 2.55), 0.15)
    return d + leather(P)

def sleeve(a, b, r0, r1):
    a, b = np.array(a, float), np.array(b, float)
    ax = (b - a) / np.linalg.norm(b - a)
    def f(P):
        d = cap(P, a, b, r0, r1)
        t = (P - a) @ ax
        side = P[..., 0] * .7 + P[..., 1] * .5
        d = d + 0.16 * np.sin(t * 1.5 + 1.2 * np.sin(side * .9)) * np.exp(-t / 14) + 0.05 * np.sin(t * 3.7 + side)
        return np.maximum(d, -t)
    return f

def bake(f, lo, hi, h, target):
    axes = [np.arange(l, u, h) for l, u in zip(lo, hi)]
    P = np.stack(np.meshgrid(*axes, indexing="ij"), -1)
    v, t, _, _ = measure.marching_cubes(f(P), 0, spacing=(h,) * 3)
    v = v + np.array(lo)
    if len(t) > target:
        v, t = fs.simplify(v.astype(np.float32), t.astype(np.int32), target_reduction=1 - target / len(t))
    e = 0.06
    n = np.stack([f(v + np.eye(3)[i] * e) - f(v - np.eye(3)[i] * e) for i in range(3)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-9
    # garante a orientação para fora
    fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    if np.mean(np.sum(fn * n[t[:, 0]], -1)) < 0:
        t = t[:, ::-1]
    return v, n, t

PARTS = [
    bake(right, (-4.5, -15, -10), (7.5, -0.5, 11.5), 0.16, 15000),
    bake(left, (-9, -15.5, -12), (6.5, 0, 11), 0.16, 16000),
    bake(sleeve((2.95, -10.9, 7.2), (6.5, -18, 30), 2.95, 5.2), (-3, -26, 3), (14, -4, 36), 0.32, 5000),
    bake(sleeve((-4.9, -11.1, 6.7), (-9.5, -18.5, 29), 2.95, 5.2), (-17, -27, 3), (0, -4, 36), 0.32, 5000),
]
def save(path, parts):
    out = b""
    for v, n, t in parts:
        out += pack(v, n, t)
        print(len(v), len(t))
    open(path, "wb").write(out)
    print(path, len(out))

def pack(v, n, t):
    out = np.array([len(v), t.size], "<u4").tobytes()
    p = np.round(v * 500).astype("<i2").tobytes()
    q = np.round(n * 127).astype("i1").tobytes()
    return out + p + b"\0" * (-len(p) % 4) + q + b"\0" * (-len(q) % 4) + t.astype("<u4").tobytes()

save("public/models/hands.bin", PARTS)
save("public/models/fore.bin", [
    bake(fore, (-7.5, -10.5, -5.5), (5.5, 3.5, 11.5), 0.15, 15000),
    bake(sleeve((-3.4, -6.4, 7.0), (-9.5, -16, 29), 2.9, 5.2), (-17, -24, 3), (2, -1, 36), 0.32, 5000),
])

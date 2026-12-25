"""Esculpe o zumbi e a barata (SDF com união suave) e grava public/models/*.bin.

Metros, de pé no chão (y=0), olhando para +Z. Formato: uint32 nVert, nIdx, nOssos;
por osso: int32 pai, float32 xyz da junta; depois int16 pos[3n] (1/8000 m), int8 nor[3n],
uint8 tinta[4n] (material, sombra, sangue, brilho), uint8 osso[4n], uint8 peso[4n],
uint32 idx, cada bloco preenchido até 4 bytes. Os materiais viram cor em monsters.js.
"""
import numpy as np
from skimage import measure
import fast_simplification as fs

def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
def seg(P, a, b):
    a, b = np.array(a, float), np.array(b, float)
    ab = b - a
    t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(P - a - t[..., None] * ab, axis=-1), t
def cap(P, a, b, ra, rb=None):
    d, t = seg(P, a, b)
    return d - (ra + ((ra if rb is None else rb) - ra) * t)
def ell(P, c, r, rx=0.0):
    q = P - np.array(c, float)
    s, co = np.sin(rx), np.cos(rx)
    q = np.stack([q[..., 0], q[..., 1] * co + q[..., 2] * s, -q[..., 1] * s + q[..., 2] * co], -1)
    r = np.array(r, float)
    k0 = np.linalg.norm(q / r, axis=-1)
    k1 = np.linalg.norm(q / (r * r), axis=-1)
    return k0 * (k0 - 1) / (k1 + 1e-9)
def wave(P, f, seed=0.0):
    x, y, z = P[..., 0] * f + seed, P[..., 1] * f + seed * 1.7, P[..., 2] * f - seed
    return np.sin(x + 1.3 * np.sin(z * 0.8 + 1)) * np.sin(y + 1.1 * np.sin(x * 0.7)) * np.sin(z + 1.2 * np.sin(y * 0.9 + 2))
def noise(P, f, seed=0.0):
    return (wave(P, f, seed) + 0.5 * wave(P[..., [2, 0, 1]], f * 2.1, seed + 3) + 0.25 * wave(P[..., [1, 2, 0]], f * 4.3, seed + 7)) / 1.3
def mirror(P, s): return P * np.array([s, 1, 1.0])

SKIN, SHIRT, PANTS, SHOE, BONE, HAIR, EYE, FLESH, TOOTH = range(9)

# ---------- zumbi ----------
J = {
    "hips": (None, (0, .95, 0)), "spine": ("hips", (0, 1.08, 0)), "chest": ("spine", (0, 1.24, -.01)),
    "neck": ("chest", (0, 1.47, -.02)), "head": ("neck", (0, 1.555, 0)), "jaw": ("head", (0, 1.6, .012)),
}
for s, n in ((1, "L"), (-1, "R")):
    J["arm" + n] = ("chest", (.185 * s, 1.415, -.02)); J["fore" + n] = ("arm" + n, (.315 * s, 1.17, -.045)); J["hand" + n] = ("fore" + n, (.415 * s, .95, .01))
    J["leg" + n] = ("hips", (.092 * s, .92, 0)); J["shin" + n] = ("leg" + n, (.11 * s, .5, .02)); J["foot" + n] = ("shin" + n, (.12 * s, .09, -.025))
ZB = list(J)
TIP = {"head": (0, 1.74, 0), "jaw": (0, 1.545, .1), "handL": (.465, .8, .05), "handR": (-.465, .8, .05), "footL": (.13, .03, .13), "footR": (-.13, .03, .13),
       "hips": (0, 1.05, 0), "spine": (0, 1.2, 0), "chest": (0, 1.44, -.01), "neck": (0, 1.55, -.01)}
for n in "LR":
    TIP["arm" + n] = J["fore" + n][1]; TIP["fore" + n] = J["hand" + n][1]; TIP["leg" + n] = J["shin" + n][1]; TIP["shin" + n] = J["foot" + n][1]

def head_sdf(P):
    d = ell(P, (0, 1.672, -.012), (.076, .088, .097))
    d = smin(d, ell(P, (0, 1.612, .03), (.056, .07, .062)), .035)
    A = np.stack([np.abs(P[..., 0]), P[..., 1], P[..., 2]], -1)
    d = smin(d, cap(A, (.012, 1.668, .088), (.05, 1.665, .066), .012, .011), .014)            # sobrancelha ossuda
    d = smin(d, cap(A, (.045, 1.62, .062), (.066, 1.63, .02), .012, .008), .016)              # maçã do rosto
    d = smax(d, -ell(A, (.03, 1.645, .092), (.019, .016, .026)), .012)                       # órbita funda
    d = smax(d, -ell(A, (.052, 1.588, .058), (.018, .026, .02)), .02)                        # bochecha chupada
    d = smin(d, cap(P, (0, 1.65, .088), (.001, 1.618, .104), .008, .012), .012)               # nariz
    d = smax(d, -ell(A, (.008, 1.608, .11), (.006, .008, .012)), .006)
    d = smax(d, -ell(P, (.002, 1.578, .085), (.032, .017, .034)), .008)                       # boca aberta
    ear = ell(A, (.078, 1.645, -.008), (.011, .029, .019), .25)
    ear = smax(ear, -ell(A, (.088, 1.647, -.004), (.008, .018, .011)), .004)
    d = smin(d, ear, .008)
    # rasgo no crânio
    d = smax(d, -ell(P, (.055, 1.735, .02), (.03, .02, .04), .3), .008)
    d = d + .0016 * noise(P, 70) + .0008 * noise(P, 150, 4)
    hair = np.maximum(d - .007 - .006 * np.abs(noise(P * [1, .25, 1], 160)), -(P[..., 1] - 1.7 + .5 * (P[..., 2] - .03) + .03 * noise(P, 38, 9)))
    return d, hair
def jaw_sdf(P):
    A = np.stack([np.abs(P[..., 0]), P[..., 1], P[..., 2]], -1)
    d = cap(A, (.05, 1.598, .012), (.028, 1.55, .066), .013, .014)
    d = smin(d, cap(A, (.028, 1.55, .066), (0, 1.546, .083), .014, .017), .014)
    return smin(d, ell(P, (0, 1.553, .045), (.026, .009, .035)), .012) + .0014 * noise(P, 80, 2)
def teeth(P, y, up):
    d = np.full(P.shape[:-1], 9.0)
    for i, a in enumerate(np.linspace(-1.05, 1.05, 9)):
        if (up and i in (2, 6)) or (not up and i in (1, 4)): continue
        c = np.array([np.sin(a) * .027, y, .058 + np.cos(a) * .03])
        L = .008 + .004 * ((i * 7) % 3 == 0)
        d = np.minimum(d, cap(P, c, c + [0, -L if up else L, 0], .0036, .0022))
    return d
def torso_sdf(P):
    d = ell(P, (0, 1.31, -.012), (.158, .175, .108))
    d = smin(d, ell(P, (0, 1.08, -.005), (.125, .14, .09)), .07)
    d = smin(d, ell(P, (0, .955, -.005), (.148, .1, .105)), .05)
    A = np.stack([np.abs(P[..., 0]), P[..., 1], P[..., 2]], -1)
    d = smin(d, cap(A, (.05, 1.45, -.03), (.165, 1.41, -.02), .042, .046), .05)
    d = smin(d, cap(P, (0, 1.42, -.03), (0, 1.57, -.012), .05, .045), .045)
    return d
def arm_sdf(P, s):
    Q = mirror(P, s)
    d = cap(Q, (.185, 1.41, -.02), (.315, 1.17, -.045), .046, .036)
    d = smin(d, cap(Q, (.315, 1.17, -.045), (.415, .95, .01), .039, .025), .02)
    return smin(d, ell(Q, (.31, 1.175, -.06), (.03, .032, .025)), .02)
def hand_sdf(P, s):
    Q = mirror(P, s)
    d = cap(Q, (.41, .965, .006), (.432, .905, .02), .024, .029)
    q = Q - np.array([.44, .885, .025])
    d = smin(d, ell(Q, (.436, .89, .022), (.019, .042, .038)), .015)
    for i, (z, L) in enumerate([(-.012, .078), (.009, .09), (.03, .086), (.049, .068)]):
        a = np.array([.445, .862 + abs(i - 1.5) * .004, z]); b = a + [.017, -L * .5, .008]; c = b + [-.016, -L * .45, .024]
        f = smin(cap(Q, a, b, .0098, .0085), cap(Q, b, c, .0092, .0056), .004)
        nail = cap(Q, c, c + [-.008, -.012, .01], .005, .0015)
        d = smin(d, np.minimum(f, nail), .007)
    t = smin(cap(Q, (.428, .905, .045), (.425, .875, .078), .012, .0095), cap(Q, (.425, .875, .078), (.415, .845, .09), .0095, .006), .004)
    return smin(d, t, .008)
def leg_sdf(P, s):
    Q = mirror(P, s)
    d = cap(Q, (.09, .92, 0), (.11, .5, .02), .085, .056)
    d = smin(d, cap(Q, (.11, .5, .02), (.12, .1, -.025), .056, .036), .03)
    return smin(d, ell(Q, (.115, .36, -.02), (.05, .12, .055)), .04)
def foot_sdf(P, s):
    Q = mirror(P, s)
    if s > 0:  # sapato
        d = ell(Q, (.127, .045, .055), (.05, .05, .13))
        d = smin(d, cap(Q, (.12, .1, -.025), (.12, .05, -.03), .045, .045), .03)
        return np.maximum(d, .004 - P[..., 1])
    d = ell(Q, (.124, .03, .035), (.038, .03, .1), .16)
    d = smin(d, cap(Q, (.12, .1, -.025), (.12, .04, -.035), .034, .03), .03)
    for i in range(5):
        x = .095 + i * .0145
        d = smin(d, cap(Q, (x, .022, .11), (x + .002, .014, .142 - i * .006 - (i == 0) * .004), .0095, .008), .006)
    return np.maximum(d, .002 - P[..., 1])

def cloth(P):
    y = P[..., 1]
    fold = .0028 * np.sin(y * 47 + 5 * noise(P, 7, 2) + 9 * np.sin(P[..., 0] * 13) + 6 * P[..., 2]) + .005 * noise(P * [1, .6, 1], 19, 5)
    return fold
WOUND = ((.112, 1.2, .062), (.062, .068, .06))
def parts(P):
    """Cada peça com seu material; a de menor distância pinta o vértice."""
    y = P[..., 1]
    out = []
    head, hair = head_sdf(P)
    out += [(HAIR, hair), (SKIN, head), (SKIN, jaw_sdf(P)), (TOOTH, teeth(P, 1.592, True)), (TOOTH, teeth(P, 1.556, False))]
    A = np.stack([np.abs(P[..., 0]), y, P[..., 2]], -1)
    out.append((EYE, np.linalg.norm(A - np.array([.0295, 1.645, .0725]), axis=-1) - .0125))
    out.append((FLESH, ell(P, (0, 1.578, .045), (.026, .014, .03))))
    torso = torso_sdf(P)
    w = ell(P, *WOUND)
    skin_t = smax(torso, -w, .012)
    out.append((SKIN, skin_t + .0025 * noise(P, 34)))
    out.append((FLESH, np.maximum(torso + .034, w - .01) + .003 * noise(P, 90, 1)))
    ribs = np.full(y.shape, 9.0)
    for i in range(4):
        yy = 1.245 - i * .032
        ribs = np.minimum(ribs, cap(P, (.075, yy - .012, .095), (.15, yy + .012, .02), .0072, .0085))
    out.append((BONE, np.maximum(ribs, w - .006)))
    arms = [arm_sdf(P, s) for s in (1, -1)]
    out += [(SKIN, a + .002 * noise(P, 40, 2)) for a in arms]
    out += [(SKIN, hand_sdf(P, s) + .0009 * noise(P, 120)) for s in (1, -1)]
    # camisa rasgada
    f = cloth(P)
    sh = torso
    for a, L in zip(arms, (.09, .2)):
        ax = np.abs(P[..., 0]) - .185 + (1.415 - y) * .5
        sh = smin(sh, np.maximum(a - .002, ax - L - .03 * noise(P, 32, 8)), .012)
    sh = np.maximum(sh - .013 + f, .945 + .05 * noise(P * [1, .2, 1], 26, 3) - y)
    neckhole = ell(P, (0, 1.53, .02), (.085, .1, .1))
    sh = smax(sh, -neckhole, .006)
    sh = smax(sh, -ell(P, WOUND[0], (.085 , .085, .1)) + .012 * noise(P, 60, 6), .004)
    sh = np.maximum(sh, -(torso + .002))
    out.append((SHIRT, sh))
    legs = [leg_sdf(P, s) for s in (1, -1)]
    lg = smin(*legs, .012)
    out.append((SKIN, lg + .002 * noise(P, 40, 6)))
    pants = smin(lg, np.maximum(torso, y - 1.0), .03) - .013 + 1.1 * f
    side = np.where(P[..., 0] > 0, .13, .3)
    pants = np.maximum(pants, side + .035 * noise(P * [1, .2, 1], 30, 1) - y)
    knee = ell(P, (-.115, .52, .075), (.035, .045, .04))
    pants = smax(np.maximum(pants, y - 1.0), -knee, .004)
    pants = np.maximum(pants, -(np.minimum(lg, torso) + .002))
    out.append((PANTS, pants))
    out += [(SHOE, foot_sdf(P, 1)), (SKIN, foot_sdf(P, -1))]
    return out
def zombie(P): return np.min([d for _, d in parts(P)], 0)

def zombie_paint(v, n):
    ps = parts(v)
    D = np.stack([d for _, d in ps], -1)
    mat = np.array([m for m, _ in ps])[np.argmin(D, -1)]
    x, y, z = v.T
    ao = np.clip(.35 + .65 * zombie(v + n * .025) / .025, .15, 1) * np.clip(.5 + .5 * zombie(v + n * .08) / .08, .4, 1)
    spots = noise(v, 21, 11)
    shade = ao * (1 + .22 * spots + .1 * noise(v, 75, 3))
    blood = np.clip(1.15 - ell(v, WOUND[0], (.075, .085, .09)) / .035, 0, 1) * (mat != BONE)
    blood = np.maximum(blood, np.clip(1.1 - np.linalg.norm((v - [0, 1.555, .09]) * [1, .55, 1], axis=1) / .042, 0, 1) * (mat != TOOTH) * (mat != EYE))
    drip = np.clip(1.2 - np.abs(x - .01 - .012 * np.sin(y * 30)) / .045, 0, 1) * (z > 0) * np.clip((y - 1.22) / .1, 0, 1) * (y < 1.55) * (.6 + .5 * noise(v, 40, 5))
    blood = np.maximum(blood, np.clip(drip, 0, 1) * (mat != EYE))
    hands = np.clip((1.0 - y) / .1, 0, 1) * (np.abs(x) > .37)
    blood = np.maximum(blood, hands * np.clip(.35 + .8 * noise(v, 30, 2), 0, .9))
    blood = np.maximum(blood, np.clip(noise(v, 13, 21) * 2.2 - .75, 0, .85) * np.isin(mat, (SHIRT, PANTS)))
    blood = np.maximum(blood, np.clip(1 - ell(v, (.055, 1.735, .02), (.034, .024, .044), .3) / .012, 0, 1))
    blood[(mat == FLESH)] = np.maximum(blood[mat == FLESH], .65)
    dirt = np.clip((.35 - y) / .35, 0, 1) * .45
    # íris apagada com pupila; só um anel em volta acende
    r = np.linalg.norm(np.stack([np.abs(x) - .0285, y - 1.6445], -1), axis=1)
    eye = mat == EYE
    shade = np.where(eye, np.where(r < .0036, .03, np.where(r < .007, .55, .8)), shade)
    glow = eye * np.where(r < .0036, 0, np.where(r < .007, 150, 40))
    return np.stack([mat, np.clip(shade * (1 - dirt), 0, 1.25) * 200, blood * 255, glow], -1)

def weights(v, bones, tips, joints, allow):
    """Peso pela distância a cada osso, só entre os ossos permitidos à peça."""
    D = np.stack([seg(v, joints[b][1], tips[b])[0] for b in bones], -1)
    w = 1 / (D ** 4 + 1e-7) * allow
    order = np.argsort(-w, -1)[:, :4]
    w = np.take_along_axis(w, order, -1)
    w = np.where(w < w[:, :1] * .02, 0, w)
    w /= w.sum(-1, keepdims=True)
    q = np.round(w * 255).astype(int)
    q[:, 0] += 255 - q.sum(-1)
    return order.astype(np.uint8), q.astype(np.uint8)

def zombie_weights(v):
    idx = {b: i for i, b in enumerate(ZB)}
    allow = np.zeros((len(v), len(ZB)))
    x, y = v[:, 0], v[:, 1]
    tor = torso_sdf(v)
    for s, n in ((1, "L"), (-1, "R")):
        arm = np.minimum(arm_sdf(v, s), hand_sdf(v, s))
        k = np.clip((tor - arm) / .04 + .5, 0, 1) * (np.abs(x) > .1) * (x * s > 0)
        for b in ("arm", "fore", "hand"): allow[:, idx[b + n]] = np.maximum(allow[:, idx[b + n]], k)
        leg = np.clip((.98 - y) / .1, 0, 1) * np.clip(x * s / .03 + .5, 0, 1) * (np.abs(x) < .3) * (tor + .02 > np.minimum(leg_sdf(v, s), foot_sdf(v, s)) - .05)
        leg = np.where(y < .8, (x * s > 0) * (np.abs(x) < .3) * (1.0), leg)
        for b in ("leg", "shin", "foot"): allow[:, idx[b + n]] = np.maximum(allow[:, idx[b + n]], leg)
    limb = allow.max(-1)
    core = 1 - limb
    for b in ("hips", "spine", "chest", "neck"): allow[:, idx[b]] = np.maximum(allow[:, idx[b]], core * (y > .8))
    allow[:, idx["hips"]] = np.maximum(allow[:, idx["hips"]], (y > .82) * (np.abs(x) < .2) * .3)
    face = y > 1.53
    allow[face] = 0
    j = np.minimum(jaw_sdf(v), teeth(v, 1.556, False)) < np.minimum(head_sdf(v)[0], teeth(v, 1.592, True))
    allow[face, idx["head"]] = 1
    allow[face & (y < 1.57), idx["neck"]] = .4
    m = j & (y > 1.525) & (v[:, 2] > .0)
    allow[m] = 0
    allow[m, idx["jaw"]] = 1
    return weights(v, ZB, TIP, J, allow + 1e-12)

# ---------- barata (comprimento ~1; o jogo escala) ----------
RJ = {"body": (None, (0, .15, 0)), "head": ("body", (0, .16, .3))}
RT = {"body": (0, .15, -.3), "head": (0, .13, .42)}
LEGS = {"A": [(.07, .1, .22), (.27, .24, .36), (.4, .0, .5)], "B": [(.08, .1, .08), (.33, .26, .08), (.52, .0, .06)], "C": [(.08, .1, -.06), (.33, .27, -.24), (.56, .0, -.52)]}
for s, n in ((1, "L"), (-1, "R")):
    for k, (a, b, c) in LEGS.items():
        q = lambda p: (p[0] * s, p[1], p[2])
        RJ[f"f{k}{n}"] = ("body", q(a)); RJ[f"t{k}{n}"] = (f"f{k}{n}", q(b)); RT[f"f{k}{n}"] = q(b); RT[f"t{k}{n}"] = q(c)
    RJ["ant" + n] = ("head", (.035 * s, .17, .4)); RT["ant" + n] = (.35 * s, .42, .95)
RB = list(RJ)
SHELL, WING, RIM, LEGM, REYE, ANT = 0, 1, 2, 3, 4, 5
def roach_parts(P):
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    A = np.stack([np.abs(x), y, z], -1)
    ab = ell(P, (0, .145, -.14), (.185, .085, .37))
    ab = ab + .006 * np.cos(z * 85) * (y < .15)
    wing = ell(P, (0, .165, -.17), (.2, .085, .42))
    wing = np.maximum(wing, .135 + .1 * np.abs(x) - y)
    vein = .0028 * np.sin(np.abs(x) * 170 + z * 26) + .0018 * np.sin(z * 95 + np.abs(x) * 60)
    wing = wing - .004 + vein + .012 * np.exp(-((x - .03 * (z + .1)) / .007) ** 2)
    pro = ell(P, (0, .175, .2), (.165, .062, .125))
    pro = smax(pro, .14 - y, .01)
    hd = ell(P, (0, .13, .345), (.068, .062, .058), .5)
    hd = smin(hd, cap(A, (.02, .1, .385), (.012, .075, .405), .014, .008), .01)
    eye = ell(A, (.05, .15, .365), (.026, .032, .026))
    cerci = cap(A, (.05, .15, -.5), (.1, .17, -.62), .014, .004)
    leg = np.full(x.shape, 9.0)
    for a, b, c in LEGS.values():
        a, b, c = map(np.array, (a, b, c))
        leg = np.minimum(leg, smin(cap(A, a, b, .032, .021), cap(A, b, c, .017, .008), .006))
        for t in np.linspace(.12, .85, 6):
            p = b + (c - b) * t
            for sgn in (-1, 1):
                leg = np.minimum(leg, cap(A, p, p + np.array([.012, .008, .034 * sgn]), .005, .0015))
        leg = np.minimum(leg, cap(A, c, c + np.array([.03, .006, .02 if c[2] > 0 else -.03]), .007, .004))
    return [(SHELL, smin(ab, hd, .03)), (WING, wing), (RIM, pro), (LEGM, leg), (LEGM, cerci), (REYE, eye)]
def roach(P): return np.min([d for _, d in roach_parts(P)], 0)
def roach_paint(v, n):
    ps = roach_parts(v)
    mat = np.array([m for m, _ in ps])[np.argmin(np.stack([d for _, d in ps], -1), -1)]
    x, y, z = v.T
    ao = np.clip(.3 + .7 * roach(v + n * .03) / .03, .2, 1)
    shade = ao * (1 + .25 * noise(v, 14, 2))
    # o desenho claro da "carapaça de barata americana"
    pat = np.exp(-((np.hypot(x / .165, (z - .2) / .125) - .82) / .17) ** 2) + np.exp(-(x / .018) ** 2) * (z > .18)
    glow = np.where(mat == RIM, np.clip(pat, 0, 1) * 255, 0)
    return np.stack([mat, np.clip(shade, 0, 1.25) * 200, glow, (mat == REYE) * 60], -1)
def roach_weights(v):
    ps = roach_parts(v)
    mat = np.array([m for m, _ in ps])[np.argmin(np.stack([d for _, d in ps], -1), -1)]
    allow = np.zeros((len(v), len(RB)))
    leg = (mat == LEGM) & (v[:, 2] > -.6) & (roach_parts(v)[3][1] < roach_parts(v)[4][1])
    allow[~leg, 0] = 1
    allow[~leg & (v[:, 2] > .29) & (v[:, 1] < .19), 0] = 0
    allow[~leg & (v[:, 2] > .29) & (v[:, 1] < .19), 1] = 1
    for i, b in enumerate(RB):
        if b[0] in "ft" and len(b) == 3: allow[leg, i] = (v[leg, 0] * (1 if b[2] == "L" else -1) > 0)
    return weights(v, RB, RT, RJ, allow + 1e-12)
def tube(pts, rs, k=6):
    """Antena: um tubo fino, direto em malha."""
    pts = np.array(pts, float)
    v, n, t = [], [], []
    for i, p in enumerate(pts):
        d = pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]
        d /= np.linalg.norm(d)
        u = np.cross(d, [0, 1, 0]); u /= np.linalg.norm(u); w = np.cross(d, u)
        for a in np.arange(k) / k * 2 * np.pi:
            q = np.cos(a) * u + np.sin(a) * w
            v.append(p + q * rs[i]); n.append(q)
    for i in range(len(pts) - 1):
        for a in range(k):
            b = (a + 1) % k
            t += [(i * k + a, i * k + b, i * k + k + a), (i * k + b, i * k + k + b, i * k + k + a)]
    return np.array(v), np.array(n), np.array(t)

# ---------- malha ----------
def bake(f, lo, hi, h, target):
    """Um pedaço da mesma escultura, na resolução que ele merece."""
    lo, hi = np.array(lo, float), np.array(hi, float)
    axes = [np.arange(l - 2 * h, u + 3 * h, h) for l, u in zip(lo, hi)]
    shape = [len(a) for a in axes]
    D = np.empty(shape, np.float32)
    for i, x in enumerate(axes[0]):
        P = np.stack(np.meshgrid([x], axes[1], axes[2], indexing="ij"), -1)
        box = np.max(np.maximum(lo - P, P - hi), -1)
        D[i] = np.maximum(f(P), box)[0]
    v, t, _, _ = measure.marching_cubes(D, 0, spacing=(h,) * 3)
    v = v + np.array([a[0] for a in axes])
    if len(t) > target:
        v, t = fs.simplify(v.astype(np.float32), t.astype(np.int32), target_reduction=1 - target / len(t))
    e = h * .6
    n = np.stack([f(v + np.eye(3)[i] * e) - f(v - np.eye(3)[i] * e) for i in range(3)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-9
    fn = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    if np.mean(np.sum(fn * n[t[:, 0]], -1)) < 0: t = t[:, ::-1]
    return v, n, t

def save(path, meshes, bones, joints):
    V = np.concatenate([m[0] for m in meshes]); N = np.concatenate([m[1] for m in meshes])
    C = np.concatenate([m[3] for m in meshes]); I = np.concatenate([m[4] for m in meshes]); W = np.concatenate([m[5] for m in meshes])
    o, T = 0, []
    for m in meshes: T.append(m[2] + o); o += len(m[0])
    T = np.concatenate(T)
    pad = lambda b: b + b"\0" * (-len(b) % 4)
    out = np.array([len(V), T.size, len(bones)], "<u4").tobytes()
    for b in bones:
        p, j = joints[b]
        out += np.array([bones.index(p) if p else -1], "<i4").tobytes() + np.array(j, "<f4").tobytes()
    out += pad(np.round(V * 8000).astype("<i2").tobytes()) + pad(np.round(N * 127).astype("i1").tobytes())
    out += np.clip(C, 0, 255).astype("u1").tobytes() + I.tobytes() + W.tobytes() + T.astype("<u4").tobytes()
    open(path, "wb").write(out)
    print(path, len(V), "vértices", len(T), "triângulos", len(out), "bytes")

if __name__ == "__main__":
    from multiprocessing import Pool
    Z = [((-.36, .1, -.2), (.36, 1.5, .2), .0085, 9000), ((-.12, 1.49, -.14), (.12, 1.79, .14), .0028, 13000),
         ((.36, .76, -.07), (.52, 1.03, .13), .0042, 2200), ((-.52, .76, -.07), (-.36, 1.03, .13), .0042, 2200),
         ((.04, 0, -.12), (.22, .11, .22), .006, 700), ((-.22, 0, -.12), (-.04, .11, .22), .005, 1200)]
    with Pool(4) as pool:
        zs = [pool.apply_async(bake, (zombie, *a)) for a in Z]
        r = pool.apply_async(bake, (roach, (-.64, -.01, -.68), (.64, .33, .58), .0062, 11000))
        zs = [a.get() for a in zs]; r = r.get()
    save("public/models/zombie.bin", [(v, n, t, zombie_paint(v, n), *zombie_weights(v)) for v, n, t in zs], ZB, J)
    ms = [(*r, roach_paint(r[0], r[1]), *roach_weights(r[0]))]
    for s, n in ((1, "L"), (-1, "R")):
        u = np.linspace(0, 1, 16)[:, None]
        pts = np.array([.035 * s, .17, .4]) + u * np.array([.3 * s, .1, .62]) + np.sin(u * np.pi) * np.array([.02 * s, .16, 0])
        v, nn, t = tube(pts, np.linspace(.008, .0025, 16))
        k = len(v)
        ms.append((v, nn, t, np.tile([ANT, 180, 0, 0], (k, 1)), np.tile(np.array([RB.index("ant" + n), 0, 0, 0], np.uint8), (k, 1)), np.tile(np.array([255, 0, 0, 0], np.uint8), (k, 1))))
    save("public/models/roach.bin", ms, RB, RJ)

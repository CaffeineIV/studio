"""Build the lab's patient from MPFB2 (MakeHuman, CC0 body) into ../assets/patient.{json,bin}.

  blender --background --python build_patient.py

Makes one neutral adult, then records how every point moves for each body variation, facial
feature and expression. Also fits the simple capsules that cloth and hair bump into.
No clicking in Blender is needed. Axes in the output: x = patient's left, y = up, z = front.
"""
import json, os
import numpy as np
from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.targetservice import TargetService
from bl_ext.blender_org.mpfb.entities.objectproperties import HumanObjectProperties
import bl_ext.blender_org.mpfb as mpfb

DATA = os.path.join(os.path.dirname(mpfb.__file__), "data")
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets")
both = lambda name, w: [(name.replace("*", "l"), w), (name.replace("*", "r"), w)]

# MakeHuman itself blends in straight lines between these four ages, so recording them gives real years.
AGES = {"1": 0.0, "10": 0.1875, "25": 0.5, "90": 1.0}
SEX = {"f": 0.0, "m": 1.0}
# Its "male" is mild in the face, so grown men also get a heavier brow, jaw and neck.
MALE_FACE = [("eyebrows/eyebrows-trans-down", 0.3), ("eyebrows/eyebrows-trans-forward", 0.45), ("eyebrows/eyebrows-angle-down", 0.1),
             ("chin/chin-width-incr", 0.55), ("chin/chin-prominent-incr", 0.35), ("chin/chin-height-incr", 0.3), ("chin/chin-bones-incr", 0.6), ("head/head-rectangular", 0.3),
             ("neck/neck-scale-horiz-incr", 0.45), ("neck/neck-scale-depth-incr", 0.35), ("nose/nose-scale-horiz-incr", 0.25), ("nose/nose-volume-incr", 0.25),
             ("mouth/mouth-upperlip-volume-decr", 0.6), ("mouth/mouth-lowerlip-volume-decr", 0.45)] + both("eyes/*-eye-scale-decr", 0.15) + both("eyes/*-eye-height2-decr", 0.1) + both("cheek/*-cheek-volume-decr", 0.35)
# Builds, recorded against the same sex and age: (key shape, setting, value)
BUILD = {}
for sx in SEX:
    for yr in ("10", "25"):
        BUILD[sx + yr + "thin"] = (sx, yr, "weight", 0.0); BUILD[sx + yr + "heavy"] = (sx, yr, "weight", 1.0)
    BUILD[sx + "25soft"] = (sx, "25", "muscle", 0.0); BUILD[sx + "25strong"] = (sx, "25", "muscle", 1.0)
# Its heaviest weight only adds about 2 cm, so real obesity is built on top from the separate fat targets.
FAT = sum((both(f"{a}/*-{b}-fat-incr", 1) for a, b in (("arms", "upperarm"), ("arms", "lowerarm"), ("legs", "upperleg"), ("legs", "lowerleg"))), []) + both("cheek/*-cheek-volume-incr", 0.8) + [
    ("buttocks/buttocks-volume-incr", 1), ("torso/measure-waist-circ-incr", 1), ("torso/measure-underbust-circ-incr", 1), ("torso/measure-bust-circ-incr", 0.8), ("torso/torso-scale-depth-incr", 0.8),
    ("stomach/stomach-tone-decr", 1), ("neck/neck-double-incr", 0.8), ("neck/measure-neck-circ-incr", 0.8), ("head/head-fat-incr", 0.6)]
OBESE = {"f": [("torso/measure-hips-circ-incr", 1), ("stomach/stomach-pregnant-incr", 0.25)], "m": [("torso/measure-hips-circ-incr", 0.5), ("stomach/stomach-pregnant-incr", 0.5)]}
DETAIL = {
    "jaw-": [("chin/chin-width-decr", 0.8), ("chin/chin-triangle", 0.5)], "jaw+": [("chin/chin-width-incr", 0.8), ("head/head-square", 0.6)],
    "nose-": [("nose/nose-scale-horiz-decr", 0.7), ("nose/nose-volume-decr", 0.5)], "nose+": [("nose/nose-scale-horiz-incr", 0.7), ("nose/nose-volume-incr", 0.6), ("nose/nose-hump-incr", 0.4)],
    "lips-": [("mouth/mouth-upperlip-volume-decr", 0.8), ("mouth/mouth-lowerlip-volume-decr", 0.8)], "lips+": [("mouth/mouth-upperlip-volume-incr", 0.9), ("mouth/mouth-lowerlip-volume-incr", 0.9)],
    "cheeks-": both("cheek/*-cheek-volume-decr", 0.9) + both("cheek/*-cheek-bones-incr", 0.6), "cheeks+": both("cheek/*-cheek-volume-incr", 0.9),
    "eyes-": both("eyes/*-eye-scale-decr", 0.7), "eyes+": both("eyes/*-eye-scale-incr", 0.7),
    # whole-head shapes (one direction only)
    "round": [("head/head-round", 1), ("head/head-fat-incr", 0.2)], "oval": [("head/head-oval", 1)], "square": [("head/head-square", 1)], "oblong": [("head/head-rectangular", 1)],
    "diamond": [("head/head-diamond", 1)], "heart": [("head/head-invertedtriangular", 1)], "pear": [("head/head-triangular", 1)],
    # finer parts
    "length-": [("head/head-scale-vert-decr", 0.6)], "length+": [("head/head-scale-vert-incr", 0.6)],
    "forehead-": [("forehead/forehead-scale-vert-decr", 1.5), ("forehead/forehead-trans-backward", 0.5)], "forehead+": [("forehead/forehead-scale-vert-incr", 1.6), ("forehead/forehead-trans-forward", 0.5)],
    "brow-": [("eyebrows/eyebrows-trans-up", 0.7), ("eyebrows/eyebrows-trans-backward", 0.6)], "brow+": [("eyebrows/eyebrows-trans-down", 0.7), ("eyebrows/eyebrows-trans-forward", 0.8)],
    "gap-": both("eyes/*-eye-trans-in", 0.6), "gap+": both("eyes/*-eye-trans-out", 0.6),
    "tilt-": both("eyes/*-eye-corner2-down", 0.8), "tilt+": both("eyes/*-eye-corner2-up", 0.8),
    "lids-": both("eyes/*-eye-height2-decr", 0.8) + both("eyes/*-eye-height1-decr", 0.4) + both("eyes/*-eye-eyefold-down", 0.5), "lids+": both("eyes/*-eye-height2-incr", 0.7) + both("eyes/*-eye-height1-incr", 0.4),
    "bones-": both("cheek/*-cheek-bones-decr", 0.9), "bones+": both("cheek/*-cheek-bones-incr", 1) + both("cheek/*-cheek-trans-up", 0.4),
    "nlong-": [("nose/nose-scale-vert-decr", 0.8)], "nlong+": [("nose/nose-scale-vert-incr", 0.8)],
    "bridge-": [("nose/nose-curve-concave", 0.7), ("nose/nose-greek-decr", 0.4)], "bridge+": [("nose/nose-hump-incr", 0.9), ("nose/nose-greek-incr", 0.5), ("nose/nose-scale-depth-incr", 0.4)],
    "tip-": [("nose/nose-point-down", 0.8)], "tip+": [("nose/nose-point-up", 0.8), ("nose/nose-base-up", 0.4)],
    "mouth-": [("mouth/mouth-scale-horiz-decr", 0.8)], "mouth+": [("mouth/mouth-scale-horiz-incr", 0.8)],
    "chin-": [("chin/chin-prominent-decr", 0.8), ("chin/chin-height-decr", 0.6)], "chin+": [("chin/chin-prominent-incr", 0.8), ("chin/chin-height-incr", 0.6)],
    "ears-": both("ears/*-ear-scale-decr", 0.7) + both("ears/*-ear-wing-decr", 0.5), "ears+": both("ears/*-ear-scale-incr", 0.7) + both("ears/*-ear-wing-incr", 0.6),
}
HEADS = ["round", "oval", "square", "oblong", "diamond", "heart", "pear", "length-", "length+"]
RACES = {"african": "african", "asian": "asian", "european": "caucasian"} # faces only; see below
def unit(name, w):
    names = [name.replace("*", "left"), name.replace("*", "right")] if "*" in name else [name]
    return [(f"expression/units/{race}/{n}", w / 3) for n in names for race in ("african", "asian", "caucasian")]
def face(**units):
    return [t for n, w in units.items() for t in unit(n.replace("_", "-").replace("SIDE", "*"), w)]
EXPRESSION = {
    "breathless": face(mouth_open=0.6, nose_SIDE_dilatation=1, eyebrows_SIDE_inner_up=1, eye_SIDE_opened_up=0.35, mouth_depression=0.35, neck_platysma=0.7),
    "cough": face(eye_SIDE_closure=0.95, eyebrows_SIDE_down=1, mouth_open=0.75, nose_compression=0.7, neck_platysma=1),
    "smile": face(mouth_corner_puller=0.75, eye_SIDE_slit=0.12, eyebrows_SIDE_up=0.15),
    "blink": face(eye_SIDE_closure=1),
    # speech and brows, used by motion.js
    "open": face(mouth_open=0.5, mouth_part_later=0.15),
    "wide": face(mouth_retraction=0.5, mouth_part_later=0.3),
    "oh": face(mouth_pursing=0.55, mouth_protusion=0.45),
    "shut": face(mouth_compression=0.6),
    "brows": face(eyebrows_SIDE_up=0.6, eyebrows_SIDE_extern_up=0.25),
    "worry": face(eyebrows_SIDE_inner_up=0.8),
}

assert not set(EXPRESSION) & (set(DETAIL) | set(RACES) | set(BUILD)), "an expression and a face slider share a name"
human = HumanService.create_human(mask_helpers=False)
HumanService.add_builtin_rig(human, "game_engine")
mesh = human.data
DEFAULT = TargetService.get_default_macro_info_dict()

def read():
    """Current shape, feet on the floor, in output axes."""
    n = len(mesh.vertices); keys = mesh.shape_keys.key_blocks
    def co(k):
        a = np.empty(n * 3, np.float32); k.data.foreach_get("co", a); return a.reshape(-1, 3).astype(np.float64)
    basis = co(keys[0]); p = basis.copy()
    for k in keys[1:]:
        if k.value: p += (co(k) - basis) * k.value
    p[:, 2] -= p[:13380, 2].min()
    return np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1)

def macro(**change):
    for k, v in {**DEFAULT, **change}.items():
        if k != "race": HumanObjectProperties.set_value(k, v, entity_reference=human)
    TargetService.reapply_macro_details(human)

def with_targets(targets):
    made = []
    for i, (t, w) in enumerate(targets):
        path = os.path.join(DATA, "targets", *t.split("/")) + ".target.gz"
        key = f"tmp{i}"; TargetService.load_target(human, path, weight=w, name=key); made.append(key)
    s = read()
    for key in made: human.shape_key_remove(mesh.shape_keys.key_blocks[key])
    return s

base = read()
shapes = {}
for sx, g in SEX.items():
    for yr, a in AGES.items():
        macro(gender=g, age=a); shapes[sx + yr] = with_targets(MALE_FACE) if sx == "m" and yr in ("25", "90") else read()
for name, (sx, yr, what, v) in BUILD.items():
    macro(gender=SEX[sx], age=AGES[yr]); plain = read()
    macro(gender=SEX[sx], age=AGES[yr], **{what: v}); shapes[name] = base + read() - plain
for sx, extra in OBESE.items():
    macro(gender=SEX[sx], age=0.5, weight=1.0); plain = read(); shapes[sx + "25obese"] = base + with_targets(FAT + extra) - plain
plain = {}
for g in SEX.values(): macro(gender=g, age=0.5); plain[g] = read()
for name, race in RACES.items(): # how the face differs from MakeHuman's even mix, averaged over both sexes
    for r in RACES.values(): HumanObjectProperties.set_value(r, 1.0 if r == race else 0.0, entity_reference=human)
    d = 0
    for g in SEX.values(): macro(gender=g, age=0.5); d = d + (read() - plain[g]) / 2
    shapes[name] = base + d
for r in RACES.values(): HumanObjectProperties.set_value(r, 0.33, entity_reference=human)
macro()
assert np.abs(read() - base).max() < 1e-4, "did not return to neutral"
for name, targets in {**DETAIL, **EXPRESSION}.items():
    shapes[name] = with_targets(targets)
    assert np.abs(shapes[name] - base).max() > 1e-4, f"{name} changed nothing"
BODY_KEYS = [k for k in shapes if k not in DETAIL and k not in EXPRESSION and k not in RACES]

# ---- vertex groups: skeleton weights, scalp, lips, joint markers
names = {g.index: g.name for g in human.vertex_groups}; groups = {}
for v in mesh.vertices:
    for e in v.groups: groups.setdefault(names[e.group], []).append((v.index, e.weight))
rig = json.load(open(os.path.join(DATA, "rigs", "standard", "rig.game_engine.json")))
rig = rig.get("bones", rig)
order = []
def visit(p):
    for n, b in rig.items():
        if b["parent"] == p: order.append(n); visit(n)
visit("")
def head_of(bone, pts):
    h = rig[bone]["head"]; s = h["strategy"]
    if s == "CUBE": ids = [i for i, _ in groups[h["cube_name"]]]
    elif s == "MEAN": ids = h["vertex_indices"]
    else: ids = [h["vertex_index"]]
    return pts[ids].mean(0)

keep = np.r_[0:13606, 14598:15128]; new = np.full(len(base), -1); new[keep] = np.arange(len(keep))
part = np.zeros(len(base)); part[13380:13606] = 4; part[14598:14742] = 1; part[14742:14992] = 2; part[14992:15128] = 3
W = np.zeros((len(base), len(order)))
for b, n in enumerate(order):
    for i, w in groups.get(n, []): W[i, b] = w
W[(W.sum(1) < 1e-6), order.index("head")] = 1
top = np.argsort(-W, 1)[:, :4]; tw = np.take_along_axis(W, top, 1); tw /= tw.sum(1, keepdims=True)

edges = np.array([e.vertices[:] for e in mesh.edges]); edges = edges[(edges < 13380).all(1)]
def soft_mask(group, passes):
    m = np.zeros(len(base)); m[[i for i, _ in groups[group]]] = 1
    for _ in range(passes):
        s = m.copy(); c = np.ones(len(base))
        np.add.at(s, edges[:, 0], m[edges[:, 1]]); np.add.at(s, edges[:, 1], m[edges[:, 0]]); np.add.at(c, edges.ravel(), 1); m = s / c
    return m
# Keep only the head of the race shapes: take out the body's change in height, then fade to nothing down the neck.
on = np.clip((base[:, 1] - 1.40) / 0.06, 0, 1) * np.clip(W[:, order.index("head")] + 0.5 * W[:, order.index("neck_01")], 0, 1)
for n in RACES:
    d = shapes[n] - base; skull = (W[:, order.index("head")] > 0.9) & (np.arange(len(base)) < 13380) & (base[:, 1] > 1.58); d = d - [0, *d[skull].mean(0)[1:]]
    shapes[n] = base + d * on[:, None]
tris = []
for f in mesh.polygons:
    v = new[list(f.vertices)]
    if (v < 0).any(): continue
    # wind so faces point outwards after the axis change
    for i in range(1, len(v) - 1): tris.append((v[0], v[i], v[i + 1]))
tris = np.array(tris)

# ---- breath: the rib cage widens and lifts
P = base.copy(); t = tris[(tris < 13380).all(1)]; K = base[keep]
nor = np.zeros_like(K); fn = np.cross(K[t[:, 1]] - K[t[:, 0]], K[t[:, 2]] - K[t[:, 0]])
for c in range(3): np.add.at(nor, t[:, c], fn)
nor /= np.linalg.norm(nor, axis=1, keepdims=True) + 1e-12
outward = (nor[:13380] * (K[:13380] - K[:13380].mean(0))).sum(1).mean()
if outward < 0: tris = tris[:, ::-1]; nor = -nor
chest = W[:, order.index("spine_03")] + 0.6 * W[:, order.index("spine_02")]
P[:13380] += nor[:13380] * (chest[:13380] * 0.011)[:, None]; P[:, 1] += 0.007 * (W[:, order.index("spine_03")] + sum(W[:, i] for i, n in enumerate(order) if n not in ("pelvis", "Root", "spine_01", "spine_02", "spine_03") and not n.startswith(("thigh", "calf", "foot", "ball"))))
shapes["breath"] = P

# ---- capsules: start from the joints, then slide and resize them until they match the skin
CAPS = [  # tag, bone, start joint + offset, end joint + offset, radii, blend
    ("chest", "spine_03", "spine_03", (0.075, 0.17, 0.02), "spine_03", (0.06, 0.02, 0.03), 0.1, 0.09, 0.04),
    ("shoulder", "clavicle_l", "spine_03", (0.05, 0.26, -0.01), "upperarm_l", (-0.01, 0, 0), 0.045, 0.055, 0.04),
    ("bust", "spine_03", "spine_03", (0.075, 0.13, 0.07), "spine_03", (0.075, 0.09, 0.07), 0.05, 0.05, 0.03),
    ("belly", "spine_01", "spine_02", (0.045, 0.05, 0.03), "spine_01", (0.05, -0.01, 0.03), 0.09, 0.095, 0.05),
    ("pelvis", "pelvis", "pelvis", (0.06, 0.03, 0.01), "pelvis", (0.08, -0.03, 0), 0.1, 0.09, 0.04),
    ("glute", "pelvis", "pelvis", (0.065, 0.0, -0.04), "pelvis", (0.065, -0.05, -0.04), 0.075, 0.07, 0.03),
    ("arm", "upperarm_l", "upperarm_l", (0, 0, 0), "lowerarm_l", (0, 0, 0), 0.05, 0.037, 0.03),
    ("fore", "lowerarm_l", "lowerarm_l", (0, 0, 0), "hand_l", (0, 0, 0), 0.038, 0.026, 0.015),
    ("hand", "hand_l", "hand_l", (0, 0, 0), "middle_01_l", (0, 0, 0), 0.028, 0.026, 0.02),
    ("fingers", "hand_l", "middle_01_l", (0, 0, 0), "middle_03_l", (0, 0, 0), 0.022, 0.016, 0.02),
    ("thumb", "hand_l", "thumb_01_l", (0, 0, 0), "thumb_03_l", (0, 0, 0), 0.014, 0.011, 0.012),
    ("thigh", "thigh_l", "thigh_l", (0, -0.02, 0), "calf_l", (0, 0, 0), 0.085, 0.052, 0.02),
    ("shin", "calf_l", "calf_l", (0, 0, 0), "foot_l", (0, 0.03, 0), 0.05, 0.034, 0.015),
    ("calf", "calf_l", "calf_l", (0, -0.09, -0.02), "calf_l", (0, -0.2, -0.02), 0.05, 0.04, 0.03),
    ("foot", "foot_l", "foot_l", (0, -0.02, -0.01), "ball_l", (0, 0.02, 0.02), 0.04, 0.03, 0.03),
    ("neck", "neck_01", "neck_01", (0, 0, 0), "head", (0, 0.03, 0), 0.055, 0.05, 0.03),
    ("skull", "head", "head", (0, 0.07, -0.01), "head", (0, 0.065, 0.03), 0.075, 0.075, 0.02),
    ("face", "head", "head", (0, 0.02, 0.05), "head", (0, -0.05, 0.075), 0.06, 0.03, 0.02),
    ("jaw", "head", "head", (0.035, -0.01, 0.03), "head", (0.02, -0.045, 0.06), 0.03, 0.025, 0.02),
]
MID = {"neck", "skull", "face"}
mine = [np.array([c[1] == n or (c[1] == "hand_l" and n.endswith("_l") and n.split("_")[0] in ("hand", "thumb", "index", "middle", "ring", "pinky")) or (c[1] == "foot_l" and n == "ball_l") or (c[1] == "spine_03" and n == "clavicle_l") or (c[1] == "spine_01" and n in ("spine_02", "pelvis")) or (c[1] in ("pelvis", "thigh_l") and n in ("pelvis", "thigh_l", "spine_01")) or (c[1] == "spine_03" and n == "spine_02") or (c[1] == "clavicle_l" and n in ("upperarm_l", "spine_03", "neck_01")) or (c[1] == "neck_01" and n in ("head", "clavicle_l")) for n in order]) for c in CAPS]

def start(pts):
    J = {n: head_of(n, pts) for n in order}
    f = pts[:13380, 1].max() / base[:13380, 1].max()  # children start from smaller capsules
    return np.array([[*(J[c[2]] + np.multiply(c[3], f)), c[6] * f, *(J[c[4]] + np.multiply(c[5], f)), c[7] * f] for c in CAPS])
ears = {i for i, _ in groups["ears"]}
side = np.array([i for i in range(13380) if base[i, 0] >= -1e-4 and i not in ears])
owner = order and np.array([order[i] for i in top[:, 0]])
allowed = np.stack([np.isin(owner[side], [n for n, ok in zip(order, m) if ok]) for m in mine], 1)

def fit(pts, x0, rounds, stay):
    v = pts[side]; x = x0.copy(); m1 = np.zeros_like(x); m2 = np.zeros_like(x)
    for it in range(1, rounds + 1):
        a, ra, b, rb = x[:, :3], x[:, 3], x[:, 4:7], x[:, 7]
        ab = b - a; L = (ab ** 2).sum(1) + 1e-9
        d = v[:, None] - a[None]; tt = np.clip((d * ab).sum(2) / L, 0, 1); q = d - ab * tt[..., None]; dist = np.sqrt((q ** 2).sum(2)) + 1e-9
        e = dist - (ra + (rb - ra) * tt); e2 = np.where(allowed, e, 9.0)
        j = e2.argmin(1); r = np.arange(len(v)); err = e2[r, j]
        if it == rounds: return x, err
        n = q[r, j] / dist[r, j][:, None]; s = np.clip(err, -0.03, 0.03)[:, None]; T = tt[r, j][:, None]
        g = np.zeros_like(x); c = np.bincount(j, minlength=len(x))[:, None] + 20
        np.add.at(g, j, np.concatenate([-s * n * (1 - T), -s * (1 - T), -s * n * T, -s * T], 1))
        g = g / c + stay * (x - x0)
        m1 = 0.9 * m1 + 0.1 * g; m2 = 0.99 * m2 + 0.01 * g * g
        x = x - 0.0012 * (1 - it / rounds) ** 0.5 * (m1 / (1 - 0.9 ** it)) / (np.sqrt(m2 / (1 - 0.99 ** it)) + 1e-5)
        for i, cdef in enumerate(CAPS):
            if cdef[0] in MID: x[i, [0, 4]] = 0
        x[:, [3, 7]] = np.maximum(x[:, [3, 7]], 0.008)

BODY = BODY_KEYS + list(DETAIL) + list(RACES) + ["breath"]
caps0, err = fit(base, start(base), 900, 0.004)
report = {"neutral": err}; caps = {}
for name in BODY:
    if name in DETAIL and not name.startswith(("jaw", "cheeks", "chin")) and name not in HEADS: caps[name] = caps0; continue
    s0 = caps0 + (start(shapes[name]) - start(base)); caps[name], report[name] = fit(shapes[name], s0, 350, 0.02)
for k, e in report.items(): print(f"FIT {k:9s} average {abs(e).mean()*1000:4.1f} mm, 95% within {np.percentile(abs(e), 95)*1000:4.1f} mm, skin outside by up to {e.max()*1000:4.1f} mm")

# ---- write
os.makedirs(OUT, exist_ok=True); blob = bytearray(); table = {}
def put(name, arr, kind):
    while len(blob) % 4: blob.append(0)
    a = np.ascontiguousarray(arr, dtype=kind); table[name] = [len(blob), int(a.size), np.dtype(kind).name]; blob.extend(a.tobytes())
put("position", K, "f4"); put("index", tris, "u2"); put("bones", top[keep], "u1")
w8 = np.round(tw[keep] * 255).astype(int); w8[:, 0] += 255 - w8.sum(1); put("weights", w8, "u1")
put("marks", np.stack([soft_mask("scalp", 3)[keep] * 255, soft_mask("lips", 1)[keep] * 255, part[keep], np.isin(keep, [i for i, _ in groups["fingernails"] + groups["toenails"]]) * 255, soft_mask("ears", 1)[keep] * 255], 1), "u1")
morphs = {}
for name, s in shapes.items():
    d = (s - base)[keep]; hit = np.where(np.abs(d).max(1) > 1.2e-4)[0]; scale = np.abs(d).max() / 32767
    put(name + ".at", hit, "u2"); put(name + ".by", np.round(d[hit] / scale), "i2"); morphs[name] = float(scale)
J0 = np.array([head_of(n, base) for n in order]); r5 = lambda a: np.round(a, 5).tolist()
eye = [r5(base[14598:14670].mean(0)), r5(base[14670:14742].mean(0))]
json.dump({
    "source": "MPFB 2.0.18 / MakeHuman base mesh and targets, CC0", "tables": table, "morphs": morphs, "expressions": list(EXPRESSION), "shapes": BODY,
    "bones": [{"name": n, "parent": order.index(rig[n]["parent"]) if rig[n]["parent"] else -1} for n in order],
    "joints": r5(J0), "jointMoves": {n: r5(np.array([head_of(b, shapes[n]) for b in order]) - J0) for n in BODY_KEYS},
    "caps": [{"tag": c[0], "bone": c[1], "mid": c[0] in MID, "k": c[8]} for c in CAPS], "capFit": r5(caps0), "capMoves": {n: r5(caps[n] - caps0) for n in BODY if np.abs(caps[n] - caps0).max() > 1e-5},
    "eyes": eye,
}, open(os.path.join(OUT, "patient.json"), "w"), separators=(",", ":"))
open(os.path.join(OUT, "patient.bin"), "wb").write(blob)
print(f"DONE {len(keep)} points, {len(tris)} triangles, {len(blob)/1e6:.2f} MB; heights", {n: round(float(shapes[n][:13380, 1].max()), 2) for n in BODY_KEYS}, "eyes", eye, "shoulder", r5(J0[order.index('upperarm_l')]))

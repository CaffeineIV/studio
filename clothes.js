// Clothes are cut from the body: take the body capsules, loosen them, mesh the result as one
// sewn piece, then cut the neckline, cuffs and hem. Each piece is then simulated as cloth.
import * as THREE from 'three';
import { makeSdf, gradient, mesh, boneWeights, HEAD, TORSO, ARM_L, ARM_R, LEG_L, LEG_R } from './body.js';
import { Soft, TRUNK } from './physics.js';

let GRID = 0.0235; // weave size; finer on small children

// ease = extra room per body part (metres). Lengths are measured from joints, so they fit any body:
// hem/waist = [joint, offset up]; sleeve = share of the upper arm, cuff = share of the forearm.
// vee = depth of a V-neck, open = an open front, layer = what lies over what, tint = which colour it takes.
const TEE = { ease: { chest: 0.015, shoulder: 0.01, bust: 0.013, belly: 0.024, pelvis: 0.03, glute: 0.028, arm: 0.022 }, hem: ['thigh_l', -0.05], neck: 0.078, sleeve: 0.62, full: 1.02, soft: 20, margin: 0.013, style: 3, over: true, layer: 1, tint: 'spot' };
const SHIRT = { ...TEE, ease: { chest: 0.02, shoulder: 0.012, bust: 0.016, belly: 0.03, pelvis: 0.034, glute: 0.03, arm: 0.024, fore: 0.026 }, hem: ['thigh_l', -0.065], neck: 0.08, cuff: 0.9, full: 1.03, style: 2 };
const GOWN = { ...TEE, ease: { chest: 0.022, shoulder: 0.014, bust: 0.018, belly: 0.03, pelvis: 0.035, glute: 0.03, arm: 0.034 }, skirt: { r0: 0.13, r1: 0.185, x0: 0.05, x1: 0.115 }, hem: ['calf_l', 0], neck: 0.088, sleeve: 0.85, full: 1.05, soft: 30, margin: 0.018, style: 1, over: false };
const TOPS = {
  gown: GOWN, shirt: SHIRT, tee: TEE,
  vest: { ...TEE, sleeve: 0.1, neck: 0.085 },
  jumper: { ...SHIRT, ease: { chest: 0.026, shoulder: 0.018, bust: 0.022, belly: 0.036, pelvis: 0.034, glute: 0.032, arm: 0.03, fore: 0.03 }, hem: ['thigh_l', -0.03], neck: 0.07, cuff: 0.96, soft: 12, style: 8 },
  buttoned: { ...SHIRT, ease: { ...SHIRT.ease, belly: 0.024, pelvis: 0.028, arm: 0.018, fore: 0.018 }, neck: 0.072, cuff: 0.97, vee: 0.1, style: 9 },
  scrub: { ...TEE, ease: { ...TEE.ease, chest: 0.018, belly: 0.028, pelvis: 0.034, arm: 0.028 }, hem: ['thigh_l', -0.08], sleeve: 0.72, vee: 0.155, style: 6 },
  tunic: { ...GOWN, ease: { ...GOWN.ease, chest: 0.018, arm: 0.024, fore: 0.024 }, skirt: { r0: 0.13, r1: 0.155, x0: 0.05, x1: 0.1 }, hem: ['calf_l', 0.04], neck: 0.078, cuff: 0.94, vee: 0.12, weave: 1.1, style: 6 },
  dress: { ...GOWN, sleeve: 0.5, neck: 0.092, ease: { ...GOWN.ease, chest: 0.016, arm: 0.022, belly: 0.024 }, hem: ['calf_l', -0.06], style: 8 },
  abaya: { ...GOWN, ease: { ...GOWN.ease, arm: 0.036, fore: 0.042 }, skirt: { r0: 0.13, r1: 0.21, x0: 0.05, x1: 0.12, to: ['foot_l', 0.02] }, hem: ['foot_l', 0.015], neck: 0.072, cuff: 1, weave: 1.25, style: 8 },
  coat: { ...SHIRT, ease: { chest: 0.034, shoulder: 0.024, bust: 0.032, belly: 0.046, pelvis: 0.052, glute: 0.046, arm: 0.036, fore: 0.036 }, skirt: { r0: 0.135, r1: 0.185, x0: 0.06, x1: 0.1 }, hem: ['calf_l', 0.11], neck: 0.086, cuff: 0.96, open: true, weave: 1.2, full: 1.02, soft: 8, margin: 0.029, style: 5, layer: 2, tint: 'coat' },
};
const LOOSE = { ease: { belly: 0.005, pelvis: 0.006, glute: 0.006, thigh: 0.018, shin: 0.034, calf: 0.026 }, waist: ['spine_01', 0.0], hem: ['foot_l', 0.01], full: 1.03, soft: 25, margin: 0.007, style: 4, layer: 0, tint: 'cloth' };
const BOTTOMS = { loose: LOOSE, scrub: { ...LOOSE, tint: 'spot' }, shorts: { ...LOOSE, hem: ['calf_l', 0.07], ease: { ...LOOSE.ease, thigh: 0.026 } } };
const VEIL = { ease: { skull: 0.018, face: 0.008, jaw: 0.022, neck: 0.042, shoulder: 0.034, chest: 0.036, bust: 0.04, arm: 0.04 }, full: 1.09, soft: 10, margin: 0.03, style: 7, layer: 3, tint: 'scarf' };
const OVERCOAT = { ease: { ...VEIL.ease, shoulder: 0.044, chest: 0.044, bust: 0.046, arm: 0.052 }, margin: 0.046 }; // clear of a coat's loose sleeves
const UNDER = { ease: { ...VEIL.ease, neck: 0.03, shoulder: 0.005, chest: 0.008, bust: 0.008, arm: 0.004 }, full: 1.01, margin: 0.007 };
/** Worn on the head, with any outfit. Hair is tucked away underneath. */
export const HEADWEAR = {
  none: { label: 'Nothing' },
  hijab: { sex: 'f', label: 'Hijab', part: { ...VEIL, head: 'hijab', drop: 0.1 } },
  tucked: { sex: 'f', label: 'Hijab, tucked into the top', part: { ...VEIL, ...UNDER, head: 'hijab', drop: 0.06, layer: 0.5 } },
  niqab: { sex: 'f', label: 'Niqab', part: { ...VEIL, head: 'niqab', drop: 0.15, style: 10 }, colour: '#26242a' },
  niqabin: { sex: 'f', label: 'Niqab, under the coat', part: { ...VEIL, ease: { ...VEIL.ease, chest: 0.028, bust: 0.03, shoulder: 0.02, arm: 0.014 }, margin: 0.021, head: 'niqab', drop: 0.15, style: 10, layer: 1.5 }, colour: '#26242a' },
  cap: { label: 'Theatre cap', part: { ...VEIL, ease: { skull: 0.016 }, head: 'cap' }, colour: '#4f8f93' },
};

const WARD = { spot: '#ff6f59', cloth: '#3f5a73' };
export const OUTFITS = {
  gown: { label: 'Hospital gown', group: 'Patient', parts: [TOPS.gown], colours: WARD },
  pyjamas: { label: 'Pyjamas', group: 'Patient', parts: [BOTTOMS.loose, TOPS.shirt], colours: WARD },
  none: { label: 'Underclothes', group: 'Patient', parts: [] },
  tee: { label: 'T-shirt and trousers', group: 'Everyday', parts: [BOTTOMS.loose, TOPS.tee], colours: WARD },
  jumper: { label: 'Jumper and trousers', group: 'Everyday', parts: [BOTTOMS.loose, TOPS.jumper], colours: { spot: '#d9a441', cloth: '#4a4f57' } },
  buttoned: { label: 'Shirt and trousers', group: 'Everyday', parts: [BOTTOMS.loose, TOPS.buttoned], colours: { spot: '#9fc1dd', cloth: '#3d3a3f' } },
  shorts: { label: 'Vest top and shorts', group: 'Everyday', parts: [BOTTOMS.shorts, TOPS.vest], colours: { spot: '#f2c14e', cloth: '#3f7d8c' } },
  dress: { sex: 'f', label: 'Dress', group: 'Everyday', parts: [TOPS.dress], colours: { spot: '#7d5ba6' } },
  abaya: { sex: 'f', label: 'Abaya', group: 'Everyday', parts: [TOPS.abaya], colours: { spot: '#2e2b33' } },
  scrubs: { label: 'Scrubs', group: 'Doctor', parts: [BOTTOMS.scrub, TOPS.scrub], stethoscope: true, colours: { spot: '#2f8f8b' } },
  tunic: { label: 'Long scrub tunic', group: 'Doctor', parts: [BOTTOMS.scrub, TOPS.tunic], stethoscope: true, colours: { spot: '#2b4f9e' } },
  coattunic: { label: 'White coat over a long scrub tunic', group: 'Doctor', parts: [BOTTOMS.scrub, TOPS.tunic, TOPS.coat], stethoscope: true, colours: { spot: '#2b4f9e' } },
  coat: { label: 'White coat over a shirt', group: 'Doctor', parts: [BOTTOMS.loose, TOPS.buttoned, TOPS.coat], stethoscope: true, colours: { spot: '#8fb4d6', cloth: '#34404f' } },
  coatscrubs: { label: 'White coat over scrubs', group: 'Doctor', parts: [BOTTOMS.scrub, TOPS.scrub, TOPS.coat], stethoscope: true, colours: { spot: '#3a5f9a' } },
  coatdress: { sex: 'f', label: 'White coat over a long dress', group: 'Doctor', parts: [TOPS.abaya, TOPS.coat], stethoscope: true, colours: { spot: '#4a4358' } },
};

/** Where the eyes and chin are on this head, in the cutting pose. */
function facts(body) { const g = body.guard(), chin = body.prims.filter((p) => p.tag === 'face').map((p) => Math.min(p.a[1] - p.ra, p.b[1] - p.rb))[0]; const s = body.size ** 0.5, q = body.mesh.geometry.attributes.position; let back = 9; for (let i = 0; i < body.skinCount; i++) if (q.getY(i) > body.top - 0.1 * s) back = Math.min(back, q.getZ(i)); return { eye: g.a[1] - 0.01, chin, s, top: body.top, back }; }
/** The same as cutter() below, for something worn on the head. */
function headCutter(spec, body) {
  const { eye, chin, s } = facts(body), f = body.size, mid = body.prims.find((p) => p.tag === 'skull').a[2], slant = spec.layer > 1 ? 0.5 : 0, collar = body.joint('clavicle_l')[1] - (spec.drop || 0) * f, top = eye + 0.046 * s, low = chin + 0.002;
  const cut = (x, y, z) => {
    if (spec.head === 'cap') return (y - eye - 0.04 * s + 0.75 * Math.max(0, mid + 0.02 - z)) * 0.8;
    const hem = collar - slant * Math.min(0.2 * f, Math.max(-0.13 * f, x)); // one end is longer, thrown across the chest
    let g = 0.245 * f - Math.hypot(x * 0.95, Math.min(0, y - hem - 0.245 * f)) + 0.3 * Math.max(0, z) - 0.014 * Math.sin(x * 9 / f + 0.6); // a round, slightly uneven hem
    if (z < mid + 0.02) return g;
    if (spec.head === 'niqab') { const a = Math.abs(x) - 0.054 * s, b = Math.abs(y - eye - 0.003 * s) - 0.0155 * s - 0.04 * Math.min(0.05 * s, Math.abs(x)); return Math.min(g, Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(0, Math.max(a, b))); }
    const ax = 0.061 * s, ay = (top - low) / 2; return Math.min(g, (Math.hypot(x / ax, (y - (top + low) / 2) / ay) - 1) * ax);
  };
  return { cut, inSleeve: () => -1, hem: collar };
}

/** Distance inside every cut line (negative = trimmed off), and which points belong to a sleeve. */
function cutter(spec, prims, pat, body) {
  if (spec.head) return headCutter(spec, body);
  const arm = prims.find((p) => p.tag === 'arm'), from = spec.cuff ? prims.find((p) => p.tag === 'fore') : arm;
  const d = from.b.map((v, c) => v - from.a[c]), l = Math.hypot(...d), isArm = (p) => p.tag === 'arm' || p.tag === 'fore';
  const trunk = makeSdf(pat.filter((p) => !isArm(p))), sleeves = spec.waist ? null : makeSdf(pat.filter(isArm));
  const hem = body.joint(spec.hem[0])[1] + spec.hem[1] * body.size, waist = spec.waist && body.joint(spec.waist[0])[1] + spec.waist[1];
  const collar = body.joint('neck_01'), reach = l * (spec.cuff || spec.sleeve);
  const inSleeve = (x, y, z) => trunk(x, y, z) - sleeves(x, y, z); // > 0: nearer the sleeve than the body
  const cut = (x, y, z) => {
    let g = y - hem;
    if (spec.waist) return Math.min(g, waist - y);
    g = Math.min(g, Math.hypot(x, (y - collar[1] + 0.002) * 0.9, z - collar[2] - 0.022) - spec.neck * body.size ** 0.6);
    const f = body.size, ax = Math.abs(x), front = z > collar[2];
    if (spec.vee && front) g = Math.min(g, (ax - (y - collar[1] + spec.vee * f) * 0.46) * 0.9);
    if (spec.open && front) { const v = collar[1] - 0.3 * f; g = Math.min(g, ax - f * (0.016 + 0.055 * Math.min(1, Math.max(0, (y - v) / (0.3 * f))) + 0.035 * Math.min(1, Math.max(0, (v - y) / (0.6 * f))))); }
    if (inSleeve(x, y, z) > 0)
      g = Math.min(g, reach - ((Math.abs(x) - from.a[0]) * d[0] + (y - from.a[1]) * d[1] + (z - from.a[2]) * d[2]) / l);
    return g;
  };
  return { cut, inSleeve, hem, waist };
}

function pattern(spec, prims, body) {
  const out = [];
  for (const p of prims) {
    const e = spec.ease[p.tag]; if (e === undefined || (p.tag === 'fore' && !spec.cuff)) continue;
    const f = Math.min(1, body.size), q = { ...p, ra: p.ra + e * f, rb: p.rb + e * f }, end = p.tag === 'fore' ? spec.cuff : p.tag === 'arm' && !spec.cuff ? spec.sleeve : 0; // sleeves stop at the cuff
    if (end) { const t = Math.min(1, end + 0.04); q.b = p.b.map((v, c) => p.a[c] + (v - p.a[c]) * t); q.k = 0.02; }
    out.push(q);
  }
  if (spec.skirt) {
    const s = spec.skirt, belly = prims.find((p) => p.tag === 'belly'), z = belly.b[2], f = body.size, hip = prims.find((p) => p.tag === 'pelvis');
    const y0 = body.joint('spine_03')[1], y1 = s.to ? body.joint(s.to[0])[1] + s.to[1] : body.joint('calf_l')[1] - 0.05, more = Math.max(0, hip.b[0] + hip.rb - 0.17 * f);
    for (const m of [1, -1]) out.push({ tag: 'skirt', a: [s.x0 * m * f, y0, z], ra: s.r0 * f, b: [s.x1 * m * f, y1, z * 0.6], rb: s.r1 * f + more, k: 0.05 });
  }
  if (spec.head) { // one smooth dome over the skull and the hair gathered behind, never the two bumps of the skull capsules
    const { top, back, s } = facts(body), e = spec.ease.skull * s, tag = 'dome', k = 0.07 * s, hair = spec.head === 'cap' ? 0.004 * s : 0.014 * s; out.splice(0, out.length, ...out.filter((p) => p.tag !== 'skull'));
    out.push({ tag, k, a: [0, top - 0.071 * s, 0.066 * s], ra: 0.062 * s + e, b: [0, top - 0.072 * s, back + 0.066 * s], rb: 0.069 * s + e }, { tag, k, a: [0, top - 0.08 * s, back + 0.062 * s], ra: 0.066 * s + hair, b: [0, top - 0.115 * s, back + 0.058 * s], rb: 0.058 * s + hair });
  }
  if (spec.head === 'niqab') { const { eye } = facts(body), f = body.size; out.push({ tag: 'veil', a: [0, eye - 0.035 * f, 0.1], ra: 0.048 * f ** 0.6, b: [0, body.joint('clavicle_l')[1] - 0.1 * f, 0.1 * f], rb: 0.085 * f, k: 0.03 }); } // falls straight from the nose
  return out;
}

/** Trim a mesh along g = 0. Points already near the line snap to it, so edges are clean and no slivers appear. */
function trim({ pos, tris }, g) {
  const P = pos.slice(), G = [], eps = GRID * 0.38;
  for (let i = 0; i < P.length / 3; i++) {
    const o = i * 3; let v = g(P[o], P[o + 1], P[o + 2]);
    if (Math.abs(v) < eps) {
      const e = 0.0015, d = [0, 1, 2].map((c) => { const a = [P[o], P[o + 1], P[o + 2]], b = a.slice(); a[c] += e; b[c] -= e; return (g(...a) - g(...b)) / (2 * e); });
      const l = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
      if (l > 0.2 && l < 4) { for (let c = 0; c < 3; c++) P[o + c] -= d[c] * v / l; v = 0; }
    }
    G.push(v);
  }
  const made = new Map(), out = [];
  const cross = (a, b) => {
    const key = a < b ? a + '_' + b : b + '_' + a;
    if (!made.has(key)) {
      const t = G[a] / (G[a] - G[b]); made.set(key, P.length / 3);
      for (let c = 0; c < 3; c++) P.push(P[a * 3 + c] + (P[b * 3 + c] - P[a * 3 + c]) * t);
      G.push(0);
    }
    return made.get(key);
  };
  for (let t = 0; t < tris.length; t += 3) {
    const v = [tris[t], tris[t + 1], tris[t + 2]], poly = [];
    if (!v.some((i) => G[i] > 0)) continue;
    for (let e = 0; e < 3; e++) {
      const a = v[e], b = v[(e + 1) % 3];
      if (G[a] >= 0) poly.push(a);
      if ((G[a] > 0 && G[b] < 0) || (G[a] < 0 && G[b] > 0)) poly.push(cross(a, b));
    }
    for (let i = 2; i < poly.length; i++) out.push(poly[0], poly[i - 1], poly[i]);
  }
  // Keep the largest connected piece only, and drop unused points.
  const up = [...Array(P.length / 3).keys()], find = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let t = 0; t < out.length; t += 3) { up[find(out[t])] = find(out[t + 1]); up[find(out[t + 1])] = find(out[t + 2]); }
  const size = new Map(); out.forEach((i) => size.set(find(i), (size.get(find(i)) || 0) + 1));
  const main = [...size].sort((a, b) => b[1] - a[1])[0][0], id = new Map(), np = [], nt = [];
  for (let t = 0; t < out.length; t += 3) {
    if (find(out[t]) !== main) continue;
    for (let c = 0; c < 3; c++) { const i = out[t + c]; if (!id.has(i)) { id.set(i, np.length / 3); np.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); } nt.push(id.get(i)); }
  }
  return { pos: np, tris: nt };
}

/** Tie points to the capsules around them, so a garment can follow the body to a new shape without being cut again. */
function bind(pos, pat) {
  const n = pos.length / 3, K = 4, who = new Uint8Array(n * K), w = new Float64Array(n * K), at = new Float64Array(n * K * 5); // share along, direction, distance outside
  const all = pat.map(() => [0, 0, 0, 0, 0, 0]);
  for (let i = 0; i < n; i++) {
    pat.forEach((p, j) => {
      const bx = p.b[0] - p.a[0], by = p.b[1] - p.a[1], bz = p.b[2] - p.a[2], x = pos[i * 3] - p.a[0], y = pos[i * 3 + 1] - p.a[1], z = pos[i * 3 + 2] - p.a[2];
      const t = Math.min(1, Math.max(0, (x * bx + y * by + z * bz) / (bx * bx + by * by + bz * bz || 1e-9))), qx = x - bx * t, qy = y - by * t, qz = z - bz * t, d = Math.hypot(qx, qy, qz) || 1e-9;
      all[j] = [j, t, qx / d, qy / d, qz / d, d - p.ra - (p.rb - p.ra) * t];
    });
    const near = [...all].sort((a, b) => a[5] - b[5]).slice(0, K), sum = near.reduce((s, e) => s + Math.exp(-(e[5] - near[0][5]) / 0.015), 0);
    near.forEach((e, k) => { who[i * K + k] = e[0]; w[i * K + k] = Math.exp(-(e[5] - near[0][5]) / 0.015) / sum; at.set(e.slice(1), (i * K + k) * 5); });
  }
  return (now, out) => {
    const f = makeSdf(now), g = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      let X = 0, Y = 0, Z = 0;
      for (let k = i * K; k < i * K + Math.min(K, pat.length); k++) {
        const p = now[who[k]], o = k * 5, t = at[o], r = p.ra + (p.rb - p.ra) * t + at[o + 4];
        X += w[k] * (p.a[0] + (p.b[0] - p.a[0]) * t + at[o + 1] * r); Y += w[k] * (p.a[1] + (p.b[1] - p.a[1]) * t + at[o + 2] * r); Z += w[k] * (p.a[2] + (p.b[2] - p.a[2]) * t + at[o + 3] * r);
      }
      const d = f(X, Y, Z); gradient(f, X, Y, Z, g); out[i * 3] = X - g[0] * d; out[i * 3 + 1] = Y - g[1] * d; out[i * 3 + 2] = Z - g[2] * d;
    }
  };
}

class Garment {
  constructor(spec, body, material) {
    GRID = 0.0235 * (spec.weave || 1) * Math.min(1, Math.max(0.55, body.size));
    const prims = body.prims, pat = pattern(spec, prims, body), { cut, inSleeve, hem, waist } = cutter(spec, prims, pat, body);
    const lo = [9, 9, 9], hi = [-9, -9, -9], f = body.size;
    for (const p of pat) for (const [q, r] of [[p.a, p.ra], [p.b, p.rb]]) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], q[c] - r - 0.05); hi[c] = Math.max(hi[c], q[c] + r + 0.05); }
    lo[1] = Math.max(lo[1], hem - 0.06);
    const { pos, tris } = trim(mesh(makeSdf(pat), lo, hi, GRID), cut);
    const hip = body.joint('thigh_l')[1], rib = body.joint('spine_02')[1], shoulder = body.joint('upperarm_l')[1], belt = body.joint('spine_01')[1];
    this.waist = waist; this.hip = hip; this.collar = body.joint('neck_01')[1];
    this.spec = spec; this.mould = bind(pos, pat); this.size = f; this.cut = cut; this.inSleeve = inSleeve; this.inside = makeSdf(pat);
    if (spec.head === 'niqab') this.#brow(body, pos);
    const n = pos.length / 3, soft = this.soft = new Soft(n); soft.room = new Float64Array(n);
    const chin = spec.head && facts(body).chin;
    const mask = new Float32Array(n * 3);
    this.weights = []; this.rest = Float64Array.from(pos); this.held = [];
    for (let i = 0; i < n; i++) {
      const [x, y, z] = pos.slice(i * 3, i * 3 + 3), edge = cut(x, y, z), sleeve = spec.waist ? -1 : inSleeve(x, y, z);
      const bw = this.weights[i] = boneWeights(prims, x, y, z);
      body.place(bw, x, y, z, soft.pos, i * 3);
      mask.set([edge, sleeve, 0], i * 3);
      soft.margin[i] = (spec.over && y < belt + 0.05 ? (spec.layer > 1 ? spec.margin + 0.004 : 0.026) : spec.margin) * Math.min(1, f); // leave room for the waistband underneath, and for a top under a coat
      const left = x > 0;
      let hit = HEAD | TORSO;
      // How far it may stray: little at the shoulders and sleeves, more towards a hem, most in a skirt.
      const down = Math.min(1, Math.max(0, (shoulder - y) / (shoulder - hip))), hang = Math.min(1, Math.max(0, (hip - y) / (hip - hem || 1)));
      soft.room[i] = f * (spec.waist ? 0.03 + 0.05 * Math.min(1, Math.max(0, (hip - y) / (hip - hem || 1))) : spec.head ? 0.05 : sleeve > -0.01 ? 0.045 : 0.04 + 0.035 * down + (spec.skirt ? (spec.open ? 0.1 : 0.2) * hang : 0));
      if (spec.head) { if (spec.layer > 2 && spec.head !== 'cap' && z > 0 && y < shoulder - 0.05 * f) { hit |= ARM_L | ARM_R | TRUNK; soft.margin[i] *= 0.62; } /* folded arms press the front in */ } else if (spec.waist) hit |= y > hip - 0.1 ? LEG_L | LEG_R : left ? LEG_L : LEG_R;
      else if (sleeve > -0.01) hit |= left ? ARM_L : ARM_R;
      else hit |= LEG_L | LEG_R | (y < rib + 0.04 && y > hip + 0.11 * f ? ARM_L | ARM_R : 0); // not the hem or skirt: a hand there would hook it and drag it up
      if (!spec.waist && !spec.head && sleeve <= -0.01) hit |= TRUNK; // an arm may press this cloth in, but never hook it outwards
      soft.hits[i] = hit;
      // Trousers are fitted over the hips and hang from there; tops hang from the collar.
      const collar = spec.head ? y > chin - 0.012 || spec.head === 'cap' : !spec.waist && y > shoulder - 0.06 && Math.abs(x) < 0.13 * f && edge < 0.012;
      if (collar || (spec.waist && y > hip - 0.035)) { soft.w[i] = 0; this.held.push(i); }
    }
    const edges = new Map(), sx = body.root.scale.x, sy = body.root.scale.y;
    const len = (a, b, f) => {
      const dx = (pos[a * 3] - pos[b * 3]) * sx, dy = (pos[a * 3 + 1] - pos[b * 3 + 1]) * sy, dz = (pos[a * 3 + 2] - pos[b * 3 + 2]) * sx;
      return Math.hypot(dx * f, dy, dz * f); // a little extra width gives the cloth something to fold
    };
    for (let t = 0; t < tris.length; t += 3) for (let e = 0; e < 3; e++) {
      const a = tris[t + e], b = tris[t + (e + 1) % 3], c = tris[t + (e + 2) % 3], key = a < b ? a * n + b : b * n + a;
      if (edges.has(key)) { const o = edges.get(key); soft.links.push([o, c, len(o, c, spec.full), spec.soft]); }
      else { edges.set(key, c); const held = soft.w[a] === 0 && soft.w[b] === 0; if (!held) soft.links.push([a, b, len(a, b, spec.full), 0.02]); }
    }
    soft.freeze();
    this.ratio = Float64Array.from(soft.la, (a, k) => soft.lr[k] / len(a, soft.lb[k], 1)); // slack sewn into each thread

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(soft.nor, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (spec.head) { const { eye, s } = facts(body); for (let i = 0; i < n; i++) geo.attributes.uv.setXY(i, pos[i * 3] / s, (pos[i * 3 + 1] - eye) / s); } // drawn lines follow the face
    geo.setAttribute('aRest', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aMask', new THREE.BufferAttribute(mask, 3));
    geo.setIndex(tris);
    this.tris = Uint32Array.from(tris);
    this.mesh = new THREE.Mesh(geo, material(spec));
    this.mesh.name = 'cloth'; this.mesh.frustumCulled = false;
    this.sync();
  }

  #place(body, out) { for (let i = 0; i < this.soft.n; i++) body.place(this.weights[i], this.rest[i * 3], this.rest[i * 3 + 1], this.rest[i * 3 + 2], out, i * 3); }

  /** Round the opening for the eyes a veil lies on the face, so one never looks behind it. */
  #brow(body, pos) {
    const q = body.mesh.geometry.attributes.position, f = body.size ** 0.5, { eye } = facts(body); this.brow = [];
    for (let i = 0; i < pos.length / 3; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; if (z < 0.02 || Math.abs(y - eye) > 0.07 * f) continue;
      const a = Math.abs(x) - 0.058 * f, b = Math.abs(y - eye - 0.003 * f) - 0.02 * f, k = 1 - Math.min(1, Math.max(0, (Math.hypot(Math.max(a, 0), Math.max(b, 0)) / f - 0.018) / 0.03)); if (!k) continue;
      let best = 9, s = 0; for (let j = 0; j < body.skinCount; j++) { const d = (q.getX(j) - x) ** 2 + (q.getY(j) - y) ** 2 + (q.getZ(j) - z) ** 2; if (d < best) { best = d; s = j; } }
      this.brow.push([i, s, k * k * (3 - 2 * k)]);
    }
    this.#press(body, pos);
  }
  #press(body, out) {
    if (!this.brow) return; const q = body.mesh.geometry.attributes.position, N = body.mesh.geometry.attributes.normal;
    for (const [i, s, k] of this.brow) { const o = i * 3, nx = N.getX(s), ny = N.getY(s), nz = N.getZ(s), off = ((out[o] - q.getX(s)) * nx + (out[o + 1] - q.getY(s)) * ny + (out[o + 2] - q.getZ(s)) * nz - 0.004) * k; out[o] -= nx * off; out[o + 1] -= ny * off; out[o + 2] -= nz * off; }
  }

  /** Draw every point a little towards its neighbours, cut edges only along the edge: takes out spikes and folded corners. */
  smooth(share) {
    const { pos, w, n, grab } = this.soft, m = this.mesh.geometry.attributes.aMask.array, seam = this.spec.layer === 2 ? this.hip + (this.collar - this.hip) * 0.55 : 9, { from, to, open } = this.web(), old = this.flat ||= new Float64Array(pos.length); old.set(pos);
    for (let i = 0; i < n; i++) {
      if (!w[i] || grab?.i === i) continue; let x = 0, y = 0, z = 0, c = 0; const o = i * 3;
      for (let k = from[i]; k < from[i + 1]; k++) { const j = to[k]; if (open[i] && !open[j]) continue; x += old[j * 3]; y += old[j * 3 + 1]; z += old[j * 3 + 2]; c++; }
      if (c > 1) { const s = this.rest[o + 1] > seam && Math.abs(m[o + 1]) < 0.09 ? 0.55 : seam < 9 && this.rest[o + 1] < this.hip ? 0.12 : share; pos[o] += (x / c - old[o]) * s; pos[o + 1] += (y / c - old[o + 1]) * s; pos[o + 2] += (z / c - old[o + 2]) * s; } // a coat: most where a sleeve meets the body, which folds when the arms do, a little in the skirt, and not between, where it would sink over a folded hand
    }
  }

  /** A hand always lies outside the coat, so the coat beside it is drawn up to 4 cm further away: folded arms would lose their fingers in it. */
  behindHands(body) {
    const { pos, n } = this.soft, m = this.mesh.geometry.attributes.aMask, f = Math.min(1, body.size), a = new THREE.Vector3(), b = new THREE.Vector3();
    const hands = ['l', 'r'].map((s) => { body.bones[body.B['lowerarm_' + s]].getWorldPosition(b); body.bones[body.B['hand_' + s]].getWorldPosition(a); const d = a.clone().sub(b).multiplyScalar(0.75); return [a.x, a.y, a.z, d.x, d.y, d.z, d.lengthSq()]; });
    for (let i = 0, o = 0; i < n; i++, o += 3) {
      let z = this.under?.length ? m.array[o + 2] : 0;
      if (m.array[o + 1] <= 0) for (const [x, y, w, dx, dy, dz, l] of hands) { const rx = pos[o] - x, ry = pos[o + 1] - y, rz = pos[o + 2] - w, t = Math.min(1, Math.max(0, (rx * dx + ry * dy + rz * dz) / l)), e = Math.hypot(rx - dx * t, ry - dy * t, rz - dz * t) / f; if (e < 0.11) z = Math.max(z, 1.5 * Math.min(1, (0.11 - e) / 0.04)); }
      m.array[o + 2] = z;
    }
    m.needsUpdate = true;
  }

  /** A coat's hem is doubled over and heavy: a piece of it that rides up is drawn back down to the height of the hem beside it. */
  hem() {
    const { pos, vel, w, n, grab } = this.soft, R = this.rest, m = this.mesh.geometry.attributes.aMask.array, f = this.size || 1;
    if (!this.band) {
      let low = 9; for (let i = 0; i < n; i++) if (m[i * 3 + 1] <= 0) low = Math.min(low, R[i * 3 + 1]);
      const tall = 0.14 * f, ids = []; for (let i = 0; i < n; i++) if (m[i * 3 + 1] <= 0 && R[i * 3 + 1] < low + tall) ids.push(i);
      this.band = ids.map((i) => ({ i, share: 0.75 * (1 - (R[i * 3 + 1] - low) / tall), by: ids.filter((j) => Math.abs(R[j * 3 + 1] - R[i * 3 + 1]) < 0.025 * f && Math.hypot(R[j * 3] - R[i * 3], R[j * 3 + 2] - R[i * 3 + 2]) < 0.14 * f) }));
      this.drop = new Float64Array(ids.length);
    }
    this.band.forEach(({ i, by }, k) => { let sum = 0; for (const j of by) sum += pos[j * 3 + 1] - R[j * 3 + 1]; this.drop[k] = pos[i * 3 + 1] - R[i * 3 + 1] - sum / by.length - 0.002 * f; });
    this.band.forEach(({ i, share }, k) => { if (this.drop[k] <= 0 || !w[i] || grab?.i === i) return; pos[i * 3 + 1] -= this.drop[k] * share; if (vel && vel[i * 3 + 1] > 0) vel[i * 3 + 1] *= 1 - share; });
  }

  /** Call before the body's bones move on to a new shape. */
  mark(body) { this.#place(body, this.was ||= new Float64Array(this.rest.length)); }
  /** Take on the body's new shape, keeping the folds it hangs in now. */
  follow(body) {
    const { soft, rest, was } = this, { sx, sy } = body, k = body.size / this.size, room = Math.min(1, body.size) / Math.min(1, this.size); this.size = body.size;
    this.mould(pattern(this.spec, body.prims, body), rest); this.#press(body, rest); this.#place(body, soft.target);
    for (let o = 0; o < rest.length; o++) { soft.pos[o] = soft.target[o] + (soft.pos[o] - was[o]) * k; soft.vel[o] = 0; }
    for (let i = 0; i < soft.n; i++) { soft.margin[i] *= room; soft.room[i] *= k; }
    for (let i = 0; i < soft.la.length; i++) {
      const a = soft.la[i] * 3, b = soft.lb[i] * 3;
      soft.lr[i] = this.ratio[i] * Math.hypot((rest[a] - rest[b]) * sx, (rest[a + 1] - rest[b + 1]) * sy, (rest[a + 2] - rest[b + 2]) * sx);
    }
    this.sync();
  }

  step(body, wind) {
    this.#place(body, this.soft.target);
    if (this.coated) this.soft.snug += ((body.colliders.box ? 0.35 : 1) - this.soft.snug) * 0.05; // seated, a coat and what is under it stay gathered to the legs
    this.soft.step(body.colliders, wind);
    if (this.stack) { if (this.stack.at(-1) === this) { nest(this.stack, body); body.scope?.ride(this.stack); } } else this.sync(); // the outermost piece moves last, then all are laid in order
  }

  /** Who is next to whom in the weave, and which points lie on a cut edge. */
  web() {
    if (this.ring) return this.ring;
    const n = this.soft.n, t = this.tris, all = Array.from({ length: n }, () => new Set()), seen = new Map(), open = new Uint8Array(n);
    for (let k = 0; k < t.length; k += 3) for (let e = 0; e < 3; e++) { const a = t[k + e], b = t[k + (e + 1) % 3], key = a < b ? a * n + b : b * n + a; all[a].add(b); all[b].add(a); seen.set(key, (seen.get(key) || 0) + 1); }
    for (const [key, c] of seen) if (c === 1) { open[key % n] = 1; open[Math.floor(key / n)] = 1; }
    const from = new Uint32Array(n + 1); all.forEach((s, i) => { from[i + 1] = from[i] + s.size; });
    return this.ring = { from, to: Uint32Array.from(all.flatMap((s) => [...s])), open };
  }

  sync() {
    const { pos, nor } = this.soft, t = this.tris;
    nor.fill(0);
    for (let k = 0; k < t.length; k += 3) {
      const a = t[k] * 3, b = t[k + 1] * 3, c = t[k + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      nor[a] += x; nor[a + 1] += y; nor[a + 2] += z; nor[b] += x; nor[b + 1] += y; nor[b + 2] += z; nor[c] += x; nor[c + 1] += y; nor[c + 2] += z;
    }
    // Share normals with neighbours once, so shadow edges run smoothly across the weave.
    const raw = this.raw ||= new Float32Array(nor.length); raw.set(nor);
    for (let k = 0; k < t.length; k += 3) for (let c = 0; c < 3; c++) {
      const a = t[k] * 3 + c, b = t[k + 1] * 3 + c, d = t[k + 2] * 3 + c, sum = (raw[a] + raw[b] + raw[d]) * 0.22;
      nor[a] += sum; nor[b] += sum; nor[d] += sum;
    }
    for (let o = 0; o < nor.length; o += 3) { const l = Math.hypot(nor[o], nor[o + 1], nor[o + 2]) || 1; nor[o] /= l; nor[o + 1] /= l; nor[o + 2] /= l; }
    const g = this.mesh.geometry.attributes;
    g.position.array.set(pos); g.position.needsUpdate = true; g.normal.needsUpdate = true;
  }
}

/**
 * Two layers know each other: every point of the lower piece remembers the nearest point of the upper one and walks along its weave
 * from there, so a sleeve is only ever compared with its own sleeve. Wherever the upper piece covers it, the point is kept inside.
 */
class Layer {
  constructor(low, high) {
    this.low = low; this.high = high; this.gap = 0.007 * Math.min(1, low.size); this.most = (high.spec.layer > 2 ? 0.012 : 0.08) * low.size; /* a scarf on top is drawn nearer already, and must not drag the coat about */ this.reach = 0.1 * Math.max(0.5, low.size);
    const a = low.rest, b = high.rest, n = low.soft.n, m = high.soft.n, near = this.near = new Int32Array(n).fill(-1), sa = low.mesh.geometry.attributes.aMask, sb = high.mesh.geometry.attributes.aMask;
    const own = (k) => (high.spec.head || low.spec.head || low.spec.waist ? 0 : k);
    for (let i = 0; i < n; i++) {
      let best = this.reach ** 2; const x = a[i * 3], y = a[i * 3 + 1], z = a[i * 3 + 2], s = own(Math.sign(sa.getY(i)));
      for (let j = 0; j < m; j++) { const dx = b[j * 3] - x; if (dx > 0.1 || dx < -0.1) continue; const dy = b[j * 3 + 1] - y, dz = b[j * 3 + 2] - z, d = dx * dx + dy * dy + dz * dz; if (d < best && (!s || Math.sign(sb.getY(j)) === s || Math.abs(sb.getY(j)) < 0.03)) { best = d; near[i] = j; } }
    }
    this.cover = new Float32Array(n);
  }
  lay() {
    const { low, high, near, cover, gap, most } = this, p = low.soft.pos, q = high.soft.pos, N = high.soft.nor, { from, to, open } = high.web(), edge = high.mesh.geometry.attributes.aMask.array, held = low.soft.grab ? low.soft.grab.i : -1, far = this.reach ** 2 * 4;
    for (let i = 0, o = 0; i < near.length; i++, o += 3) {
      let j = near[i]; cover[i] = 0; if (j < 0) continue;
      const x = p[o], y = p[o + 1], z = p[o + 2]; let d = (q[j * 3] - x) ** 2 + (q[j * 3 + 1] - y) ** 2 + (q[j * 3 + 2] - z) ** 2;
      for (let turn = 0; turn < 8; turn++) { const at = j; for (let k = from[at]; k < from[at + 1]; k++) { const c = to[k], e = (q[c * 3] - x) ** 2 + (q[c * 3 + 1] - y) ** 2 + (q[c * 3 + 2] - z) ** 2; if (e < d) { d = e; j = c; } } if (j === at) break; }
      near[i] = j; if (d > far) continue;
      const h = j * 3, nx = N[h], ny = N[h + 1], nz = N[h + 2], rx = x - q[h], ry = y - q[h + 1], rz = z - q[h + 2], out = rx * nx + ry * ny + rz * nz;
      let deep = edge[h]; // how far inside the upper piece's cut edge; below 0 = beyond it
      if (open[j]) {
        let ex = 0, ey = 0, ez = 0; for (let k = from[j]; k < from[j + 1]; k++) { const c = to[k] * 3; ex += q[h] - q[c]; ey += q[h + 1] - q[c + 1]; ez += q[h + 2] - q[c + 2]; }
        const e = ex * nx + ey * ny + ez * nz; ex -= nx * e; ey -= ny * e; ez -= nz * e; const l = Math.hypot(ex, ey, ez) || 1; deep = -(rx * ex + ry * ey + rz * ez) / l;
      }
      cover[i] = (Math.min(1, Math.max(0, (deep + 0.03) / 0.02)) + 0.4 * Math.min(1, Math.max(0, deep / 0.02))) * Math.min(1, Math.max(0, (0.08 - Math.sqrt(d)) / 0.03)); // drawn further away, but not where the upper piece has swung clear
      const w = Math.min(1, Math.max(0, (deep + 0.02) / 0.02)), over = Math.min(out + gap, most);
      if (over > 0 && w > 0 && i !== held && low.soft.w[i]) { p[o] -= nx * over * w; p[o + 1] -= ny * over * w; p[o + 2] -= nz * over * w; }
    }
  }
}
/** Lay the pieces in order, from the outermost inwards. */
function nest(stack, body) {
  for (let k = stack.length - 1; k >= 0; k--) {
    const p = stack[k]; if (p.spec.layer === 2 || (p.spec.layer > 2 && p.spec.head !== 'cap')) { p.smooth(p.spec.head ? 0.3 : 0); if (!p.spec.head) { p.smooth(0); if (p.soft.snug > 0.95) p.hem(); } }
    if (p.under?.length) {
      const m = p.mesh.geometry.attributes.aMask, n = p.soft.n; for (const l of p.under) l.lay(); if (p.coated) p.soft.relax(); // even out the weave where points were moved
      for (let i = 0; i < n; i++) { let c = p.fixed[i]; for (const l of p.under) c += l.cover[i]; m.array[i * 3 + 2] = c; }
      m.needsUpdate = true;
    }
    if (p.spec.layer === 2) p.behindHands(body);
    p.sync();
  }
}
/** What goes under a coat is cut a little narrower than the coat, so it has room inside it. */
function fitUnder(spec, all) {
  const top = !spec.head && all.find((q) => q.layer === 2 && spec.layer < 2); if (!top || spec.waist) return spec;
  const ease = { ...spec.ease }; for (const k in ease) if (top.ease[k] !== undefined) ease[k] = Math.min(ease[k], Math.max(0.006, top.ease[k] - 0.014));
  return { ...spec, ease, cuff: spec.cuff && Math.min(spec.cuff, top.cuff - 0.03), margin: Math.min(spec.margin, top.margin - 0.013) };
}

/** Dress the body. Returns the simulated pieces, lowest layer first, and marks the skin under them. */
export function dress(name, body, material, headwear = 'none') {
  const parts = [...OUTFITS[name].parts, HEADWEAR[headwear].part].filter(Boolean).sort((a, b) => a.layer - b.layer).map((s, _, all) => (s.head && s.layer > 2 && s.head !== 'cap' && all.some((q) => q.layer === 2) ? { ...s, ...OVERCOAT } : s)).map((s, _, all) => fitUnder(s, all)), pieces = parts.map((spec) => new Garment(spec, body, material));
  const clamp = (x) => Math.min(1, Math.max(0, x)), under = (p, x, y, z) => (p.inside(x, y, z) > 0.035 ? 0 : clamp((Math.min(p.cut(x, y, z), p.spec.waist ? p.waist - y : 9) - 0.003) / (p.spec.waist ? 0.014 : 0.026)));
  // 1 = under one layer; more under several, and under trousers, so that nothing shows through even when they are pushed back themselves
  const skin = (list) => (x, y, z) => { let most = 0, sum = 0; for (const p of list) { const c = under(p, x, y, z) * (p.spec.waist ? 1.6 : 1); sum += c; most = Math.max(most, c); } return most + 0.6 * (sum - most); };
  body.thick = Math.max(0, ...parts.filter((s) => !s.waist && !s.head).map((s) => s.margin + (s.layer === 2 && body.size > 0.8 ? 0.014 : 0.005 * (s.layer === 2)))) + (parts.some((s) => s.layer > 2 && s.head && s.head !== 'cap') ? 0.016 : 0); body.veil = parts.some((s) => s.layer > 2 && s.head && s.head !== 'cap'); body.mover.stale = true; // folded arms leave room for it
  const head = pieces.filter((p) => p.spec.head); body.cover(skin(pieces), head.length ? skin(head) : null);
  pieces.forEach((p, k) => { // the same for a piece under another, so it cannot show through either
    const m = p.mesh.geometry.attributes.aMask, over = pieces.slice(k + 1).filter((q) => q.spec.layer > p.spec.layer); if (p.spec.layer > 2 && p.spec.head !== 'cap') for (let i = 0; i < p.soft.n; i++) m.setZ(i, -0.25 - 0.5 * clamp(1 - p.cut(p.rest[i * 3], p.rest[i * 3 + 1], p.rest[i * 3 + 2]) / 0.06)); // an outer scarf is drawn up to 2 cm nearer, so its loose hem wins over the coat
    if (!over.length) return;
    const near = over.filter((q) => q.spec.layer > 1 && q.spec.head !== 'cap'), far = over.filter((q) => !near.includes(q));
    if (near.length) { p.under = near.map((q) => new Layer(p, q)); p.fixed = new Float32Array(p.soft.n); m.setUsage(THREE.DynamicDrawUsage); }
    for (let i = 0; i < p.soft.n; i++) { const at = [p.rest[i * 3], p.rest[i * 3 + 1], p.rest[i * 3 + 2]]; const c = far.reduce((s, q) => s + (q.spec.head && q.inside(...at) > 0.05 ? 0 : clamp((q.cut(...at) - 0.002) / 0.02)), 0); m.setZ(i, c); if (p.fixed) p.fixed[i] = c; }
  });
  if (pieces.some((p) => p.under)) pieces.forEach((p) => { p.stack = pieces; p.coated = parts.some((s) => s.layer === 2); });
  return pieces;
}

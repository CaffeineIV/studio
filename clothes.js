// Clothes are cut from the body: take the body capsules, loosen them, mesh the result as one
// sewn piece, then cut the neckline, cuffs and hem. Each piece is then simulated as cloth.
import * as THREE from 'three';
import { makeSdf, gradient, mesh, boneWeights, HEAD, TORSO, ARM_L, ARM_R, LEG_L, LEG_R } from './body.js';
import { Soft, TRUNK } from './physics.js';

let GRID = 0.0235; // weave size; finer on small children

// ease = extra room per body part (metres). Lengths are measured from joints, so they fit any body:
// hem/waist = [joint, offset up]; sleeve = share of the upper arm, cuff = share of the forearm.
const TOPS = {
  gown: {
    ease: { chest: 0.022, shoulder: 0.014, bust: 0.018, belly: 0.03, pelvis: 0.035, glute: 0.03, arm: 0.034 },
    skirt: { r0: 0.13, r1: 0.185, x0: 0.05, x1: 0.115 },
    hem: ['calf_l', 0.0], neck: 0.088, sleeve: 0.85, full: 1.05, soft: 30, margin: 0.018, style: 1,
  },
  shirt: {
    ease: { chest: 0.02, shoulder: 0.012, bust: 0.016, belly: 0.03, pelvis: 0.034, glute: 0.03, arm: 0.024, fore: 0.026 },
    hem: ['thigh_l', -0.065], neck: 0.08, cuff: 0.9, full: 1.03, soft: 20, margin: 0.013, style: 2, over: true,
  },
  tee: {
    ease: { chest: 0.015, shoulder: 0.01, bust: 0.013, belly: 0.024, pelvis: 0.03, glute: 0.028, arm: 0.022 },
    hem: ['thigh_l', -0.05], neck: 0.078, sleeve: 0.62, full: 1.02, soft: 20, margin: 0.013, style: 3, over: true,
  },
};
const BOTTOMS = {
  loose: { ease: { belly: 0.005, pelvis: 0.006, glute: 0.006, thigh: 0.018, shin: 0.034, calf: 0.026 }, waist: ['spine_01', 0.0], hem: ['foot_l', 0.01], full: 1.03, soft: 25, margin: 0.007, style: 4 },
};

export const OUTFITS = {
  gown: { label: 'Hospital gown', parts: [TOPS.gown] },
  pyjamas: { label: 'Pyjamas', parts: [BOTTOMS.loose, TOPS.shirt] },
  tee: { label: 'T-shirt and trousers', parts: [BOTTOMS.loose, TOPS.tee] },
  none: { label: 'Underclothes', parts: [] },
};

/** Distance inside every cut line (negative = trimmed off), and which points belong to a sleeve. */
function cutter(spec, prims, pat, body) {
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
    const y0 = body.joint('spine_03')[1], y1 = body.joint('calf_l')[1] - 0.05, more = Math.max(0, hip.b[0] + hip.rb - 0.17 * f);
    for (const m of [1, -1]) out.push({ tag: 'skirt', a: [s.x0 * m * f, y0, z], ra: s.r0 * f, b: [s.x1 * m * f, y1, z * 0.6], rb: s.r1 * f + more, k: 0.05 });
  }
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
    GRID = 0.0235 * Math.min(1, Math.max(0.55, body.size));
    const prims = body.prims, pat = pattern(spec, prims, body), { cut, inSleeve, hem, waist } = cutter(spec, prims, pat, body);
    const lo = [9, 9, 9], hi = [-9, -9, -9], f = body.size;
    for (const p of pat) for (const [q, r] of [[p.a, p.ra], [p.b, p.rb]]) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], q[c] - r - 0.05); hi[c] = Math.max(hi[c], q[c] + r + 0.05); }
    lo[1] = Math.max(lo[1], hem - 0.06);
    const { pos, tris } = trim(mesh(makeSdf(pat), lo, hi, GRID), cut);
    const hip = body.joint('thigh_l')[1], rib = body.joint('spine_02')[1], shoulder = body.joint('upperarm_l')[1], belt = body.joint('spine_01')[1];
    this.waist = waist; this.hip = hip; this.collar = body.joint('neck_01')[1];
    this.spec = spec; this.mould = bind(pos, pat); this.size = f; this.cut = cut; this.inSleeve = inSleeve; this.inside = makeSdf(pat);
    const n = pos.length / 3, soft = this.soft = new Soft(n);
    const mask = new Float32Array(n * 3);
    this.weights = []; this.rest = Float64Array.from(pos); this.held = [];
    for (let i = 0; i < n; i++) {
      const [x, y, z] = pos.slice(i * 3, i * 3 + 3), edge = cut(x, y, z), sleeve = spec.waist ? -1 : inSleeve(x, y, z);
      const bw = this.weights[i] = boneWeights(prims, x, y, z);
      body.place(bw, x, y, z, soft.pos, i * 3);
      mask.set([edge, sleeve, 0], i * 3);
      soft.margin[i] = (spec.over && y < belt + 0.05 ? 0.026 : spec.margin) * Math.min(1, f); // leave room for the waistband underneath
      const left = x > 0;
      let hit = HEAD | TORSO;
      if (spec.waist) hit |= y > hip - 0.1 ? LEG_L | LEG_R : left ? LEG_L : LEG_R;
      else if (sleeve > -0.01) hit |= left ? ARM_L : ARM_R;
      else hit |= LEG_L | LEG_R | (y < rib + 0.04 ? ARM_L | ARM_R : 0);
      if (!spec.waist && sleeve <= -0.01) hit |= TRUNK; // an arm may press this cloth in, but never hook it outwards
      soft.hits[i] = hit;
      // Trousers are fitted over the hips and hang from there; tops hang from the collar.
      const collar = !spec.waist && y > shoulder - 0.06 && Math.abs(x) < 0.13 * f && edge < 0.012;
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
    geo.setAttribute('aRest', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aMask', new THREE.BufferAttribute(mask, 3));
    geo.setIndex(tris);
    this.tris = Uint32Array.from(tris);
    this.mesh = new THREE.Mesh(geo, material(spec));
    this.mesh.name = 'cloth'; this.mesh.frustumCulled = false;
    this.sync();
  }

  #place(body, out) { for (let i = 0; i < this.soft.n; i++) body.place(this.weights[i], this.rest[i * 3], this.rest[i * 3 + 1], this.rest[i * 3 + 2], out, i * 3); }

  /** Call before the body's bones move on to a new shape. */
  mark(body) { this.#place(body, this.was ||= new Float64Array(this.rest.length)); }
  /** Take on the body's new shape, keeping the folds it hangs in now. */
  follow(body) {
    const { soft, rest, was } = this, { sx, sy } = body, k = body.size / this.size, room = Math.min(1, body.size) / Math.min(1, this.size); this.size = body.size;
    this.mould(pattern(this.spec, body.prims, body), rest); this.#place(body, soft.target);
    for (let o = 0; o < rest.length; o++) { soft.pos[o] = soft.target[o] + (soft.pos[o] - was[o]) * k; soft.vel[o] = 0; }
    for (let i = 0; i < soft.n; i++) soft.margin[i] *= room;
    for (let i = 0; i < soft.la.length; i++) {
      const a = soft.la[i] * 3, b = soft.lb[i] * 3;
      soft.lr[i] = this.ratio[i] * Math.hypot((rest[a] - rest[b]) * sx, (rest[a + 1] - rest[b + 1]) * sy, (rest[a + 2] - rest[b + 2]) * sx);
    }
    this.sync();
  }

  step(body, wind) {
    for (const i of this.held) body.place(this.weights[i], this.rest[i * 3], this.rest[i * 3 + 1], this.rest[i * 3 + 2], this.soft.target, i * 3);
    this.soft.step(body.colliders, wind);
    this.sync();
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

/** Dress the body. Returns the simulated pieces and marks the skin under them. */
export function dress(name, body, material) {
  const pieces = OUTFITS[name].parts.map((spec) => new Garment(spec, body, material));
  body.cover((x, y, z) => {
    let c = 0;
    for (const { spec, cut, inside, waist } of pieces) {
      if (inside(x, y, z) > 0.035) continue;
      const g = spec.waist ? Math.min(cut(x, y, z), waist - y) : cut(x, y, z);
      c = Math.max(c, Math.min(1, Math.max(0, (g - 0.004) / 0.03)));
    }
    return c;
  });
  // Where a top hangs over the trousers, mark the trousers, so they cannot show through it either.
  const top = pieces.find((p) => !p.spec.waist);
  for (const p of pieces) if (p !== top && top) {
    const m = p.mesh.geometry.attributes.aMask;
    for (let i = 0; i < p.soft.n; i++) m.setZ(i, Math.min(1, Math.max(0, (top.cut(p.rest[i * 3], p.rest[i * 3 + 1], p.rest[i * 3 + 2]) - 0.002) / 0.02)));
  }
  return pieces;
}

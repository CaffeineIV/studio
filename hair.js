// Hair as one shaped mass. A solid cap (the scalp itself, pushed out by the shader) gives a clean
// hairline, and wide overlapping sections lie on top of it, ordered along a parting. Each section is
// a short chain, softly tied to its neighbours: together they move as one, and the ends split in wind.
import * as THREE from 'three';
import { makeSdf, gradient, HEAD, TORSO, FACE } from './body.js';
import { Soft } from './physics.js';

// cap = thickness of the solid part (m), len = longest section, cut = height where it is cut (on an adult),
// hold / tip = how firmly roots and ends keep their shape, air = how strongly wind takes them,
// curl / turn = size of the waves and length of one turn (m), tuck = ears lie flat under the hair,
// fade = a soft taper: [height where the hair starts to get longer, height of the change, how much that line drops towards the nape];
// short hair always reaches down to the natural hairline, round the ear and to the nape,
// sex / from = who it is offered to (see fits() in people.js). thin = where the scalp shows. The length slider stretches len and cut; on styles without sections, cap.
const LOOSE = { layout: 'parted', cap: 0.007, sections: 42, tuck: 1, air: 1.25 };
const BOB = { ...LOOSE, sections: 38, len: 0.4, cut: 1.515, hold: 0.006, tip: 0.0002, points: 10 };
const LONG = { ...LOOSE, len: 0.68, cut: 1.25, hold: 0.004, tip: 0.00003, points: 13 };
const CURLS = { cap: 0.016, layout: 'curls', sections: 230, len: 0.15, width: 0.017, hold: 0.012, tip: 0.0016, air: 0.7, points: 10, curl: 0.0085, turn: 0.072, tuck: 0.6 };
const TIED = { cap: 0.009, layout: 'tied', comb: 'tie', len: 0.38, hold: 0.004, tip: 0.00003, air: 1.25, points: 12 };
const CROP = { cap: 0.008, hold: 0.03, tip: 0.0012, air: 1.8, points: 7, len: 0.1 };
const BACK = [[0, 0.12, -1]], SIDES2 = [[0.95, 0.12, -0.35], [-0.95, 0.12, -0.35]], NAPE2 = [[0.62, -0.5, -0.62], [-0.62, -0.5, -0.62]];
const horseshoe = (v, x, y, z) => v - 0.9 * ease(1.612, 1.64, y + 0.25 * Math.max(0, z - 0.02)), temples = (v, x, y, z) => v - 0.8 * ease(0, 0.022, z - 0.088 + 1.15 * Math.min(0.04, Math.abs(x)));
export const STYLES = {
  none: { label: 'None', group: 'Very short', cap: 0 },
  buzz: { label: 'Buzz cut', group: 'Very short', cap: 0.0035 },
  crew: { label: 'Crew cut', group: 'Very short', cap: 0.0085 },
  balding: { sex: 'm', from: 20, label: 'Bald on top', group: 'Very short', cap: 0.0055, thin: horseshoe },
  receding: { sex: 'm', from: 20, label: 'Receding', group: 'Very short', cap: 0.0055, thin: temples },
  short: { label: 'Side part', group: 'Short', ...CROP, layout: 'crop' },
  forward: { label: 'Fringe forward', group: 'Short', ...CROP, layout: 'round', fringe: 0.052, side: 0.02, sweep: 0.35, len: 0.13, blunt: 0.8, air: 0.9 },
  swept: { label: 'Combed back', group: 'Short', ...CROP, layout: 'back', comb: 'tie', ties: [[0, -0.2, -1]], len: 0.2, points: 9 },
  pixie: { label: 'Pixie', group: 'Short', ...CROP, layout: 'round', fringe: 0.036, side: -0.012, sweep: 0.9, len: 0.17, points: 8, tuck: 0.5, blunt: 0.6, air: 0.6 },
  bowl: { label: 'Bowl cut', group: 'Short', ...CROP, layout: 'round', fringe: 0.034, side: -0.02, sweep: 0, len: 0.26, points: 9, drop: 0.6, tuck: 1, blunt: 0.84, air: 0.5 },
  fadecurls: { sex: 'm', label: 'Curly fringe, fade', group: 'Fades', ...CURLS, layout: 'mop', cap: 0.013, sections: 230, len: 0.088, width: 0.018, hold: 0.026, tip: 0.009, points: 8, curl: 0.0065, turn: 0.062, tuck: 0, fade: [1.572, 0.036, 0.6], puff: 0.012, ahead: 1.1, fringe: 0.004, sharp: 0.75, drape: true },
  texture: { sex: 'm', label: 'Textured crop, taper', group: 'Fades', ...CROP, layout: 'mop', cap: 0.011, sections: 340, len: 0.072, width: 0.0165, tip: 0.009, air: 0.6, points: 7, hold: 0.05, fade: [1.544, 0.028, 0.62], puff: 0.015, ahead: 1.3, fringe: 0.022, sharp: 0.45, mess: 0.4 },
  blowout: { sex: 'm', label: 'Blowout taper', group: 'Fades', ...CROP, layout: 'mop', cap: 0.031, sections: 330, len: 0.1, width: 0.021, tip: 0.006, air: 0.6, points: 8, curl: 0.005, turn: 0.1, fade: [1.558, 0.036, 0.7], puff: 0.013, ahead: 0.35, fringe: 0.018, sharp: 0.5, mess: 0.15 },
  curtains: { label: 'Curtains', group: 'Medium', ...BOB, cut: 1.56, middle: true, sections: 34, points: 9 },
  bob: { label: 'Bob', group: 'Medium', ...BOB },
  fringe: { sex: 'f', label: 'Bob with fringe', group: 'Medium', ...BOB, bangs: true },
  shoulder: { label: 'Shoulder length, wavy', group: 'Medium', ...LONG, cut: 1.42, points: 12, curl: 0.006, turn: 0.13 },
  long: { label: 'Long, straight', group: 'Long', ...LONG },
  longfringe: { sex: 'f', label: 'Long with fringe', group: 'Long', ...LONG, middle: true, bangs: true },
  wavy: { label: 'Long, wavy', group: 'Long', ...LONG, cut: 1.3, curl: 0.009, turn: 0.13 },
  ringlets: { label: 'Long, curly', group: 'Long', ...CURLS, cap: 0.012, sections: 170, len: 0.34, width: 0.02, hold: 0.007, tip: 0.0002, points: 12, curl: 0.011, turn: 0.085, tuck: 1 },
  tail: { label: 'Ponytail', group: 'Tied up', ...TIED, ties: BACK, knot: 'tail' },
  hightail: { label: 'High ponytail', group: 'Tied up', ...TIED, ties: [[0, 0.95, -0.7]], knot: 'tail' },
  bun: { label: 'Low bun', group: 'Tied up', ...TIED, ties: [[0, -0.3, -1]], knot: 'bun', len: 0.036 },
  topknot: { label: 'Top knot', group: 'Tied up', ...TIED, ties: [[0, 1, -0.45]], knot: 'bun', len: 0.03 },
  braid: { label: 'Braid', group: 'Tied up', ...TIED, ties: [[0, -0.3, -1]], knot: 'braid', len: 0.42 },
  braids: { sex: 'f', label: 'Two braids', group: 'Tied up', ...TIED, ties: NAPE2, comb: 'ties', knot: 'braid', len: 0.36 },
  pigtails: { sex: 'f', label: 'Pigtails', group: 'Tied up', ...TIED, ties: SIDES2, comb: 'ties', knot: 'tail', len: 0.2, points: 9 },
  puffs: { sex: 'f', label: 'Two puffs', group: 'Tied up', ...TIED, ties: [[0.72, 0.75, -0.2], [-0.72, 0.75, -0.2]], comb: 'ties', knot: 'puff', len: 0.075, hold: 0.02, tip: 0.004, air: 0.5, points: 6, curl: 0.008, turn: 0.05 },
  shortcurls: { label: 'Short curls', group: 'Curly', ...CURLS, cap: 0.013, sections: 260, len: 0.075, hold: 0.02, tip: 0.004, points: 7, curl: 0.0075, turn: 0.05, tuck: 0 },
  curls: { label: 'Curls', group: 'Curly', ...CURLS },
  afro: { label: 'Afro', group: 'Curly', ...CURLS, cap: 0.034, sections: 300, len: 0.045, width: 0.02, hold: 0.04, tip: 0.012, air: 0.3, points: 5, curl: 0.008, turn: 0.045, tuck: 0.7, round: true },
};
const SIDES = 8, ring = [...Array(SIDES).keys()].map((s) => s / SIDES * Math.PI * 2), COS = ring.map(Math.cos), SIN = ring.map(Math.sin);
const rand = (s) => { const x = Math.sin(s * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** How far up a taper a point of the neutral head is: below 0 shortest, 1 and beyond full length. The same line is in `shapes` in ink.js. */
const left = ([y0, band, slope], y, z) => (y - y0 - slope * (Math.min(z, 0.08) - 0.045) + 1.5 * Math.max(0, z - 0.08)) / band;

export class Hair {
  /** size = length slider (1 = as designed), curl = extra waves, fall = front curls over the face, both from 0 to 1. */
  constructor(name, body, material, { size = 1, curl = 0, fall = 0 } = {}) {
    const st = this.style = { ...STYLES[name] }, L = this.L = st.layout ? size : 1; this.body = body; this.fall = fall; this.locks = []; this.soft = null; this.mesh = null;
    if (st.layout) { st.len *= L; st.points = Math.max(st.knot === 'bun' ? 12 : 5, Math.round(st.points * Math.min(1.6, L ** 0.8) * Math.min(1, body.size) ** 0.6)); } else st.cap *= size;
    if (st.layout && curl) { st.turn = (st.turn || 0.14) * (1 - 0.45 * curl); st.curl = (st.curl || 0) + 0.011 * curl; }
    body.thin(st.thin);
    this.comb = this.#findHead();
    if (!st.layout) return;
    this[st.layout]();
    this.#simulate(); this.#bind(); this.#draw(material); this.reset();
  }

  /* ---------- the head this hair sits on ---------- */
  #findHead() {
    const { body } = this, P = body.mesh.geometry.attributes.position.array, N = body.mesh.geometry.attributes.normal.array, M = body.mesh.geometry.attributes.aMask.array;
    this.head = []; this.scalp = [];
    for (let i = 0; i < body.skinCount; i++) if (body.base[i * 3 + 1] > 1.44) {
      if (body.ear[i] > 0.2) continue; // hair lies over the ears as if they were flat
      const v = { p: [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], n: [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], i, left: this.style.fade ? left(this.style.fade, body.base[i * 3 + 1], body.base[i * 3 + 2]) : 9 };
      this.head.push(v); if (M[i * 3] > 0.12) this.scalp.push(v);
    }
    this.cells = new Map(); for (const v of this.head) { const k = this.#cell(v.p[0], v.p[1], v.p[2]); if (!this.cells.has(k)) this.cells.set(k, []); this.cells.get(k).push(v); }
    const skull = body.prims.find((p) => p.tag === 'skull');
    this.mid = [0, body.top - 0.09, (skull.a[2] + skull.b[2]) / 2];
    const eye = body.guard(); this.eye = eye.a[1] - 0.01; this.brow = this.eye + 0.031 * body.size;
    this.crown = this.onTop(0, this.mid[2] - 0.045).p; this.ties = (this.style.ties || []).map((d) => this.#tieAt(d));
    this.around = makeSdf([...body.prims.filter((p) => p.group === HEAD), ...body.prims.filter((p) => p.group === TORSO).map((p) => ({ ...p, ra: p.ra + 0.024, rb: p.rb + 0.024 })), body.guard()]);
    // Where the strands drawn on the cap run to or from, as a point on the neutral head.
    const c = this.style.comb ? this.ties[0].p : this.crown, near = this.scalp.reduce((a, b) => (dist(a.p, c) < dist(b.p, c) ? a : b)).i * 3;
    return [this.style.comb === 'ties' ? body.base[near] : 0, body.base[near + 1], body.base[near + 2]];
  }
  /** Scalp point seen from straight above (x, z). */
  onTop(x, z) {
    const near = this.scalp.filter((v) => v.n[1] > 0.15).map((v) => [Math.hypot(v.p[0] - x, v.p[2] - z) + 1e-5, v]).sort((a, b) => a[0] - b[0]).slice(0, 4), sum = near.reduce((s, e) => s + 1 / e[0], 0);
    const mix = (k) => [0, 1, 2].map((c) => near.reduce((s, e) => s + e[1][k][c] / e[0] / sum, 0));
    return { p: mix('p'), n: norm(mix('n')) };
  }
  /** Where a ponytail or bun sits: the scalp in a given direction from the middle of the head. */
  #tieAt(d) {
    const u = norm(d), v = this.scalp.reduce((a, b) => (dot(norm(sub(a.p, this.mid)), u) > dot(norm(sub(b.p, this.mid)), u) ? a : b)), c = Math.abs(d[0]) < 0.01;
    return { p: v.p.map((x, k) => (c && !k ? 0 : x) + v.n[k] * 0.005), n: norm(c ? [0, v.n[1], v.n[2]] : v.n) };
  }
  hairline(x) { return Math.max(...this.scalp.filter((v) => Math.abs(v.p[0] - x) < 0.014).map((v) => v.p[2])); }
  #cell(x, y, z) { return Math.floor(x / 0.05) + 64 + 128 * (Math.floor(y / 0.05) + 128 * (Math.floor(z / 0.05) + 64)); }
  /** Keep a point at least `gap` outside the real skin. */
  #clear(p, gap) {
    let best = 0.0025, v = null;
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) {
      const list = this.cells.get(this.#cell(p[0] + i * 0.05, p[1] + j * 0.05, p[2] + k * 0.05)); if (!list) continue;
      for (const h of list) { const a = p[0] - h.p[0], b = p[1] - h.p[1], c = p[2] - h.p[2], d = a * a + b * b + c * c; if (d < best) { best = d; v = h; } }
    }
    if (!v) return [p, null];
    const d = dot(sub(p, v.p), v.n);
    return [d < gap ? p.map((x, c) => x + v.n[c] * (gap - d)) : p, v.n, d, v.left];
  }
  /** Ease out any sharp corner, so no section can knot, whatever the head looks like. */
  #relax(pts, limit = 0.82) { // cosine of the sharpest bend allowed, about 35 degrees
    for (let round = 0; round < 400; round++) {
      let sharp = false;
      for (let k = 1; k < pts.length - 1; k++) {
        const a = norm(sub(pts[k], pts[k - 1])), b = norm(sub(pts[k + 1], pts[k])); if (dot(a, b) > limit) continue;
        sharp = true;
        for (const q of [k, k + 1, k - 1]) if (q > 0 && q < pts.length - 1) pts[q] = pts[q].map((x, c) => x + ((pts[q - 1][c] + pts[q + 1][c]) / 2 - x) * 0.5);
      }
      if (!sharp) return;
    }
  }

  /** Grow one section from a root, combed along `aim`, and add it to the mass. */
  grow(root, n0, seed, o) {
    const step = 0.006, cap = this.style.cap, full = cap + (o.gap ?? 0.003), path = [root.map((x, c) => x + n0[c] * cap * 0.7)], g = [0, 0, 0], floor = o.cut ?? -1;
    let dir = null, gap = full, p = path[0].slice(), fell = false; // past the widest part of the head, hair only falls
    const zone = (this.body.top - this.eye) / 0.125, wide = 0.058 * zone, front = this.mid[2] + 0.04 * zone;
    for (let l = 0; l < o.len && p[1] > floor; l += step) {
      if (!o.fringe && p[1] < this.brow + 0.012 && p[1] > this.eye - 0.09 * zone && Math.abs(p[0]) < wide && p[2] > front) break; // never over the eyes or mouth
      const [, n, off, hair] = this.#clear(p, -1), over = !fell && n && off < 0.05;
      if (!o.fringe && n && (hair < 1.3 || (this.style.fade && p[2] > this.mid[2] + 0.045 * zone && p[1] < this.brow + 0.034 * this.body.size))) break; // the mass thins out towards a fade and ends above it
      if (n) gap = full * (o.fringe ? 1 - (o.lie || 0) * ease(0.05, 0.02, (p[1] - this.brow) / this.body.size) : ease(0, 2, hair));
      if (o.fall && p[1] < this.mid[1] + 0.03) fell = true;
      let w = over || !o.fall ? o.aim.slice() : [o.aim[0] * 0.1, -1, o.aim[2] * 0.1 - 0.04], d = 1;
      if (o.warp) w = w.map((x, c) => x + o.warp[c] * (l / o.len));
      if (n && over) { const into = dot(w, n); w = w.map((x, c) => x - n[c] * (into + Math.min(1, Math.max(0, off - gap) * 30))); }
      else if ((d = this.around(...p)) < gap + 0.012) { // sliding over the neck or shoulders, never back up
        gradient(this.around, ...p, g); if (g[1] > 0.4) w[2] += p[2] > this.mid[2] - 0.02 ? 0.5 : -0.5;
        const into = Math.min(0, dot(w, g)); w = w.map((x, c) => x - g[c] * into); w[1] = Math.min(w[1], -0.05);
      }
      w = norm(w);
      dir ||= norm(w.map((x, c) => x * (1 - o.lift) + n0[c] * o.lift));
      dir = norm(dir.map((x, c) => x * 0.76 + w[c] * 0.24));
      p = p.map((x, c) => x + dir[c] * step);
      if (over) p = this.#clear(p, Math.min(gap, cap * 0.7 + 0.001 + l * 0.2))[0];
      if (over && this.style.fade) { /* keep the outline close to the head */ const [, m, high] = this.#clear(p, -1); if (m && high > gap) p = p.map((x, c) => x - m[c] * (high - gap) * 0.35 * (1 - (this.style.mess || 0) * ease(1.5, 3, hair) * 2)); }
      if (!over && n && off < gap && p[1] > this.mid[1] - 0.09) { const m = Math.max(0.3, Math.hypot(n[0], n[2])), s = Math.min(0.004, gap - off) / m; p = [p[0] + n[0] * s, p[1], p[2] + n[2] * s]; }
      else if (!over && (d = this.around(...p)) < gap) { // push outwards; only shoulders may also push up
        gradient(this.around, ...p, g); if (g[1] < 0.4) { const m = Math.hypot(g[0], g[2]) || 1; g[0] /= m; g[1] = 0; g[2] /= m; }
        p = p.map((x, c) => x + g[c] * Math.min(0.004, gap - d));
      }
      path.push(p.slice());
    }
    if (path.length < 4) return;
    this.cm = Math.max(this.cm || 0, path.length * step * 100 * this.body.sy);
    const pts = [], count = o.points ?? this.style.points;
    for (let i = 0; i < count; i++) {
      const u = i / (count - 1) * (path.length - 1), a = Math.min(path.length - 2, Math.floor(u)), f = u - a;
      pts.push(path[a].map((x, k) => x + (path[a + 1][k] - x) * f));
    }
    this.#relax(pts, this.style.fade ? 0.91 : 0.82);
    this.locks.push({ pts, out: n0.slice(), seed, row: o.row, width: o.width, sharp: o.sharp ?? 0.6, max: o.max ?? 0.052, braid: o.braid, fringe: o.fringe && !o.veil });
  }

  /* ---------- styles ---------- */
  parted() { // one curtain from the left of the parting, round the back, to the right; a second layer beneath fills the gaps
    const st = this.style, f = Math.min(1.1, this.body.size), px = st.middle ? 0 : 0.02, cut = this.body.top - (1.746 - st.cut) * f * this.L;
    for (const under of [1, 0]) {
      const n = st.sections - under, front = this.hairline(px) - 0.004, back = this.crown[2];
      for (let j = 0; j < n; j++) {
        const u = (j + under / 2) / (st.sections - 1), a = (-0.1 + 1.2 * u) * Math.PI, side = Math.min(1, Math.min(u, 1 - u) / 0.34), s = side ** 1.1;
        const at = this.onTop(px * (1 - s), front + (back - front) * s), seed = j + under * 100;
        this.grow(at.p, at.n, seed, {
          aim: [Math.cos(a), -0.12, -Math.sin(a) - 0.25 * (1 - side)], fall: true, lift: 0.28, gap: under ? 0.001 : 0.006 + 0.003 * rand(seed), row: under,
          len: st.len * f, cut: cut + 0.035 * (rand(seed + 2) - 0.5) + under * 0.012, sharp: under ? 0.75 : 0.5 + 0.2 * rand(seed + 5),
        });
      }
    }
    if (st.bangs) for (const row of [2, 3]) for (let j = 0; j < 11; j++) {
      const x = (j / 10 - 0.5) * 0.094, at = this.onTop(x * 0.8, this.hairline(x * 0.8) - 0.03 + 0.008 * row);
      this.grow(at.p, at.n, 300 + j + 20 * row, { aim: [x * 4, 0, 1], lift: 0.3, gap: 0.003 * row - 0.004, len: 0.14, cut: this.brow + 0.004 * rand(j + row), row, sharp: 0.8, max: 0.03, points: 6, fringe: true });
    }
  }
  round() { // from the crown in every direction: fringe in front, clear of the ears or over them at the sides
    const st = this.style, f = this.body.size, n = 26, mid = this.crown;
    for (const under of [1, 0]) for (let j = 0; j < n - under; j++) {
      const a = (j + under / 2) / (n - 1) * 2 * Math.PI - Math.PI, front = ease(-0.1, 0.75, Math.cos(a)), seed = j + under * 100; // 0 = forwards
      const r = 0.012 + 0.02 * front, at = this.onTop(mid[0] + Math.sin(a) * r, mid[2] + Math.cos(a) * r), side = ease(0.2, 0.9, Math.abs(Math.sin(a)));
      const low = this.eye + (st.fringe * front + (1 - front) * (st.side * side - 0.045 * (1 - side))) * f;
      this.grow(at.p, at.n, seed, {
        aim: [Math.sin(a) - st.sweep * front * 0.35, -(st.drop || 0), Math.cos(a)], warp: [-st.sweep * front, 0, 0], lift: 0.22, gap: under ? 0.001 : 0.005 + 0.003 * rand(seed), row: under,
        len: st.len * f, cut: low + (1 - this.L) * 0.04 * (1 - front) + (st.sweep ? 0.012 : 0.002) * rand(seed + 2), sharp: st.blunt, max: 0.04, fringe: front > 0.3,
      });
    }
  }
  back() { // combed straight back from the hairline
    const st = this.style, f = this.body.size;
    for (const [row, set] of [[0, 0.004], [1, 0.034], [2, 0.066]]) for (let j = 0; j < 11; j++) {
      const x = (j / 10 - 0.5) * (0.094 + 0.012 * row) * f, at = this.onTop(x, this.hairline(x) - set * f), seed = j + 20 * row;
      this.grow(at.p, at.n, seed, { aim: [x * 2.2, 0.1, -1], lift: 0.42 - 0.12 * row, gap: 0.004 + 0.002 * row + 0.004 * rand(seed), len: st.len * f * (0.8 + 0.2 * rand(seed + 1)), cut: this.eye - 0.07 * f * this.L, row, sharp: 0.5, max: 0.034 });
    }
  }
  crop() { // side parting, top swept across, sides left to the cap
    const px = 0.034, front = this.hairline(px) - 0.003, back = this.crown[2], rows = 8; let seed = 0;
    for (const [x, len, gap, row] of [[-0.014, 0.085, 0.001, 0], [px, 0.1, 0.005, 1]]) for (let j = 0; j < rows; j++) {
      const t = j / (rows - 1), z = Math.min(front + (back - front) * t, this.hairline(x) - 0.003), at = this.onTop(x, z), quiff = (1 - t) ** 2;
      this.grow(at.p, at.n, seed++, { aim: [-1, 0.1, 0.35 * quiff - 0.3 * t], warp: [0, 0, -1.1 * quiff], lift: 0.3 + 0.35 * quiff, gap: gap + 0.011 * quiff, len: len * (1 - 0.15 * rand(seed)), row, sharp: 0.45, max: 0.04 });
    }
    for (let j = 0; j < 6; j++) { const t = j / 5, at = this.onTop(px + 0.003, front + (back - front) * t - 0.004); this.grow(at.p, at.n, seed++, { aim: [1, -0.4, -0.35], lift: 0.12, gap: 0.001, len: 0.05, row: 2, sharp: 0.35, max: 0.034 }); }
    for (const [r, len, gap, row] of [[0.03, 0.06, 0.0005, 3], [0.002, 0.065, 0.003, 4]]) for (let j = 0; j < 11; j++) {
      const a = (-0.02 + 1.04 * j / 10) * Math.PI, at = this.onTop(Math.cos(a) * r, back - Math.sin(a) * r);
      this.grow(at.p, at.n, seed++, { aim: [Math.cos(a), -0.3, -Math.sin(a)], lift: 0.15, gap, len: len * (0.85 + 0.3 * rand(seed)), row, sharp: 0.4, max: 0.034 });
    }
  }
  tied() { // the cap is combed to the ties; only what hangs from them is loose
    const st = this.style, f = Math.min(1, this.body.size);
    this.ties.forEach(({ p, n }, t) => {
      const u = norm([n[2], 0, -n[0]]), v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], S = t * 40; // across the tie
      const spot = (a, r) => p.map((x, c) => x + r * (Math.cos(a) * u[c] + Math.sin(a) * v[c])), side = Math.sign(n[0]) * (Math.abs(n[0]) > 0.2);
      if (st.knot === 'bun') { // strands swirl from the rim up to the middle
        const R = st.len * (0.75 + 0.25 * f), N = 11;
        for (let i = 0; i < N; i++) {
          const pts = [...Array(st.points).keys()].map((k) => { const s = k / (st.points - 1), phi = (1.9 - 1.85 * s), a = i / N * 2 * Math.PI + 1.9 * s, q = spot(a, R * Math.sin(phi)); return q.map((x, c) => x + n[c] * (R * 0.45 + R * 0.78 * Math.cos(phi))); });
          const q = spot(i / N * 2 * Math.PI, 1), out = norm(sub(q, p)); this.locks.push({ pts, out, seed: S + i, width: R * 0.95, sharp: 0.35, held: true });
        }
      } else if (st.knot === 'braid') this.grow(p, n, S, { aim: [side * 0.25, -1, -0.15], fall: true, lift: 0.5, gap: 0.012, len: st.len * f, width: 0.021 * (0.6 + 0.4 * f), sharp: 0.72, braid: 0.0105 * (0.6 + 0.4 * f) });
      else if (st.knot === 'puff') for (let i = 0; i < 90; i++) {
        const z = 1 - 1.5 * (i + 0.5) / 90, a = i * 2.39996, r = Math.sqrt(1 - z * z), q = spot(a, r), d = norm(q.map((x, c) => x - p[c] + n[c] * z)), len = st.len * (0.7 + 0.3 * f);
        const pts = [...Array(st.points).keys()].map((k) => p.map((x, c) => x + n[c] * 0.034 * f + d[c] * len * (0.35 + 0.65 * k / (st.points - 1))));
        this.locks.push({ pts, out: norm([d[1], d[2], d[0]]), seed: S + i, width: 0.021 * f, sharp: 0.88 });
      }
      else for (let i = 0; i < 13; i++) {
        const a = i * 2.39996, r = 0.011 * f * Math.sqrt(i / 13), q = spot(a, 1), d = norm(n.map((x, c) => x + 0.35 * (q[c] - p[c])));
        this.grow(spot(a, r), d, 900 + S + i, { aim: [n[0] * 0.6 + 0.1 * Math.cos(a), n[1] * 0.4 - 0.1, n[2] * 0.6], fall: true, warp: [0, -1.6, 0], lift: 0.85, gap: 0.004, len: st.len * f * (0.85 + 0.15 * rand(i)), width: 0.027 * (0.5 + 0.5 * f), sharp: 0.45 });
      }
    });
  }
  curls() {
    const st = this.style, all = this.scalp, f = 0.4 + 0.6 * Math.min(1, this.body.size);
    for (let i = 0; i < st.sections; i++) {
      const v = all[Math.floor((i + rand(i)) / st.sections * all.length)], away = sub(v.p, this.mid), brow = ease(0.03, 0.07, away[2]) * ease(0.07, 0.03, Math.abs(away[0]) - 0.02), sideways = Math.sign(v.p[0] + 0.004) * brow * (st.len > 0.2 ? 1.6 : 0.5); // front curls go up and back, clear of the eyes
      if (st.round) { // a ball of curls standing out from the head
        const d = norm([away[0], away[1] + 0.035, away[2] + 0.01].map((x, c) => x + 0.02 * (rand(i + 7 + c) - 0.5))), len = st.len * f * (0.8 + 0.3 * rand(i + 1));
        if (v.p[1] < this.brow && v.p[2] > this.mid[2] + 0.03) continue;
        this.locks.push({ pts: [...Array(st.points).keys()].map((k) => v.p.map((x, c) => x + v.n[c] * st.cap * 0.75 + d[c] * len * k / (st.points - 1))), out: norm([d[1], d[2], d[0]]), seed: i, width: st.width, sharp: 0.85 }); continue;
      }
      if (brow > 0.15 && rand(i + 5) < this.fall) { // falls forward over the forehead and face; one eye stays in view
        this.grow(v.p, v.n, i, { aim: [away[0] * 5 + 0.5 * (rand(i + 7) - 0.5), -0.3, 1], fall: true, fringe: true, veil: true, lift: 0.7, gap: 0.004 + 0.012 * rand(i + 3), len: (st.len + 0.045 * this.fall * (st.len < 0.1)) * f * (0.75 + 0.25 * rand(i + 1)), cut: this.eye + (0.03 - this.fall * (v.p[0] > 0.012 ? 0.015 : 0.04 + 0.05 * rand(i + 6))) * this.body.size, width: st.width * (0.8 + 0.45 * rand(i + 4)), sharp: 0.8 }); continue;
      }
      const aim = [away[0] * 8 + sideways + rand(i + 7) - 0.5, -0.35 + 0.75 * brow, (away[2] * 8 - 0.1) * (1 - brow) - 0.9 * brow + (rand(i + 8) - 0.5) * (1 - brow)];
      this.grow(v.p, v.n, i, { aim, fall: true, lift: 0.75, gap: 0.004 + 0.01 * rand(i + 3), len: st.len * f * (0.75 + 0.25 * rand(i + 1)) * (1 - (st.len > 0.2 ? 0 : 0.45 * brow)), width: st.width * (0.8 + 0.45 * rand(i + 4)), sharp: 0.8 });
    }
  }
  mop() { // loose on top, swept away from the crown and forwards; the fade stays clear
    const st = this.style, f = 0.45 + 0.55 * Math.min(1, this.body.size), N = st.sections; if (st.curl) st.curl *= f ** 1.5;
    for (let i = 0; i < N; i++) {
      const h = 1 - 1.5 * (i + 0.5) / N, a = i * 2.39996, r = Math.sqrt(1 - h * h), d = [r * Math.sin(a), h, r * Math.cos(a)];
      const near = this.scalp.map((v) => [1 - dot(norm(sub(v.p, this.mid)), d) + 1e-4, v]).sort((x, y) => x[0] - y[0]).slice(0, 3); if (near[0][0] > 0.02) continue;
      const sum = near.reduce((s, e) => s + 1 / e[0], 0), mix = (get) => near.reduce((s, e) => s + get(e[1]) / e[0] / sum, 0), hair = mix((v) => v.left); if (hair < 1.4) continue;
      const p = [0, 1, 2].map((c) => mix((v) => v.p[c])), n = norm([0, 1, 2].map((c) => mix((v) => v.n[c])));
      const away = [p[0] - this.crown[0], 0, p[2] - this.crown[2]], out = away.map((x) => x / Math.max(0.035, Math.hypot(...away))), front = ease(-0.1, 0.65, d[2]) * ease(0.85, 0.5, Math.abs(d[0])), top = ease(0, 0.6, h), full = ease(1.2, 3, hair);
      this.grow(p, n, i, {
        aim: [out[0] * (1 - 0.3 * front) + (0.7 + (st.mess || 0)) * (rand(i + 7) - 0.5), -0.6 * (1 - top) - 0.5 * front, out[2] + st.ahead * Math.max(front, 0.6 * top) + 0.7 * (rand(i + 8) - 0.5)],
        lift: (0.3 + 0.3 * rand(i + 2) + (st.mess || 0) * rand(i + 9) * top) * (d[2] < -0.2 ? 0.6 : 1) * (1 - 0.6 * ease(0.85, 1, h)) * (0.2 + 0.8 * full), gap: st.puff * (0.3 + 0.7 * rand(i + 3)), len: st.len * f * (0.7 + 0.3 * rand(i + 1)) * (0.7 + 0.3 * full) * (1 + (st.drape ? 0.7 * this.fall * front : 0)), width: st.width * (0.5 + 0.5 * f) * (0.85 + 0.4 * rand(i + 4)), sharp: st.sharp,
        fringe: front > 0.4, lie: 0.6 * (1 - this.fall), cut: front > 0.4 ? this.brow + (st.fringe + Math.max(0, Math.abs(p[0]) - 0.03) + 0.012 * rand(i + 5) - (st.drape ? 0.06 * this.fall * (p[0] > 0.012 ? 0.5 : 1) : 0)) * this.body.size : -1,
      });
    }
  }

  /* ---------- physics ---------- */
  #simulate() {
    const n = this.locks.reduce((s, l) => s + l.pts.length, 0), soft = this.soft = new Soft(n), st = this.style, { sx, sy } = this.body;
    this.size0 = this.body.size; this.grown = 1; this.rest = new Float64Array(n * 3); this.lift = new Float64Array(n); this.bw = { idx: [this.body.B.head], w: [1] };
    soft.drag = 0; soft.friction = 0.12;
    const len = (a, b) => Math.hypot((a[0] - b[0]) * sx, (a[1] - b[1]) * sy, (a[2] - b[2]) * sx);
    let i = 0, last = null;
    for (const l of this.locks) {
      l.first = i; l.n = l.pts.length; l.prev = last && l.row !== undefined && last.row === l.row ? last : null; last = l;
      l.pts.forEach((p, k) => {
        this.rest.set(p, i * 3);
        const t = k / (l.n - 1), pull = soft.pull[i] = st.hold * (1 - t) ** 3 + st.tip;
        this.lift[i] = Math.min(0.02, 9.8 / (pull * 230400)); // carry its own weight, so the style doesn't sag
        soft.w[i] = k < 2 || l.held ? 0 : 1; soft.hits[i] = l.fringe ? HEAD : HEAD | TORSO | FACE; // a fringe is cut above the eyes, so it may lie on the forehead
        const low = ease(this.mid[1] - 0.11, this.mid[1] - 0.18, p[1]); soft.margin[i] = (1 - low) * (0.003 + (l.row || st.fade ? 0 : 0.005)) + low * 0.026 * (0.5 + 0.5 * Math.min(1, this.body.size)) + (l.braid ? 0.008 : 0); // lie on the clothes, not in them
        if (k) soft.links.push([i - 1, i, len(p, l.pts[k - 1]), 0]);
        if (k > 1) soft.links.push([i - 2, i, len(p, l.pts[k - 2]), l.braid ? 3 : 8]);
        if (l.prev && k > 2) soft.links.push([l.prev.first + k, i, len(p, l.prev.pts[k]), 25 + 60 * t]); // looser towards the ends
        i++;
      });
    }
    soft.freeze();
    // Sections are as wide as the space to their neighbours, so the mass has no holes.
    this.locks.forEach((l, j) => {
      const next = this.locks[j + 1]?.prev === l ? this.locks[j + 1] : null;
      const w = l.pts.map((p, k) => {
        if (l.width) return l.width;
        const d = [l.prev, next].filter(Boolean).map((m) => dist(p, m.pts[k]));
        return Math.min(l.max, Math.max(0.011, 1.55 * d.reduce((a, b) => a + b, 0) / (d.length || 1)));
      });
      const along = l.braid || this.style.curl ? 3 : 2; l.sub = along; l.rings = (l.n - 1) * along + 1; l.w = new Float64Array(l.rings);
      l.long = l.pts.reduce((s, p, k) => s + (k && dist(p, l.pts[k - 1])), 0);
      for (let k = 0; k < l.rings; k++) {
        const t = k / (l.rings - 1), a = Math.min(l.n - 2, Math.floor(k / along)), v = k / along - a, wide = w[a] + (w[a + 1] - w[a]) * v;
        l.w[k] = (wide * (0.6 + 0.4 * ease(0, 0.2, t)) * Math.sqrt(Math.max(0, 1 - ease(l.sharp, 1.02, t))) * 0.5 + 0.0004) * sx;
      }
    });
  }

  /** Tie every point to the skin nearby, so the style follows the body to a new shape without being combed again. */
  #bind() {
    const { body, rest } = this, P = body.mesh.geometry.attributes.position.array, K = 8, near = [], n = rest.length / 3, low = body.joint('spine_02')[1];
    for (let i = 0; i < body.skinCount; i += 2) if (P[i * 3 + 1] > low && Math.abs(P[i * 3]) < 0.2 * body.size && body.ear[i] < 0.2) near.push(i);
    const who = new Uint16Array(n * K), w = new Float64Array(n * K), from = Float32Array.from(P), first = rest.slice(), size = body.size, d = new Float64Array(near.length);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < near.length; j++) { const o = near[j] * 3; d[j] = (P[o] - rest[i * 3]) ** 2 + (P[o + 1] - rest[i * 3 + 1]) ** 2 + (P[o + 2] - rest[i * 3 + 2]) ** 2; }
      let sum = 0;
      for (let k = 0; k < K; k++) { let b = 0; for (let j = 1; j < d.length; j++) if (d[j] < d[b]) b = j; who[i * K + k] = near[b]; sum += w[i * K + k] = 1 / (d[b] + 1e-4); d[b] = 9; }
      for (let k = 0; k < K; k++) w[i * K + k] /= sum;
    }
    this.mould = () => {
      const k = body.size / size;
      for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) {
        let v = 0; for (let q = i * K; q < i * K + K; q++) { const o = who[q] * 3 + c; v += w[q] * (P[o] + (first[i * 3 + c] - from[o]) * k); }
        rest[i * 3 + c] = v;
      }
    };
  }
  /** Take on the body's new shape in the middle of a slider drag. */
  follow() {
    const { soft, body, rest } = this; if (!soft) return;
    const was = soft.target.slice(), { sx, sy } = body, k = body.size / (this.was ?? this.size0); this.was = body.size;
    this.mould(); this.#targets();
    for (let o = 0; o < rest.length; o++) { soft.pos[o] = soft.target[o] + (soft.pos[o] - was[o]) * k; soft.vel[o] = 0; }
    for (let i = 0; i < soft.la.length; i++) { const a = soft.la[i] * 3, b = soft.lb[i] * 3; soft.lr[i] = Math.hypot((rest[a] - rest[b]) * sx, (rest[a + 1] - rest[b + 1]) * sy, (rest[a + 2] - rest[b + 2]) * sx); }
    this.grown = body.size / this.size0; this.sync();
  }

  /* ---------- drawing ---------- */
  #draw(material) {
    let rings = 0; this.tubes = []; // a braid is one chain drawn as three strands
    for (const l of this.locks) for (let s = 0; s < (l.braid ? 3 : 1); s++) { this.tubes.push({ l, s, ring: rings, seed: l.seed + s * 7 }); rings += l.rings; }
    const pos = new Float32Array(rings * SIDES * 3), nor = new Float32Array(rings * SIDES * 3), uv = new Float32Array(rings * SIDES * 2), tris = [];
    for (const { l, ring: first, seed } of this.tubes) for (let k = 0; k < l.rings; k++) for (let s = 0; s < SIDES; s++) {
      const a = (first + k) * SIDES + s;
      uv.set([COS[s] + 10 * Math.floor(1 + rand(seed) * 90), k / (l.rings - 1)], a * 2);
      if (k) { const b = (first + k) * SIDES + (s + 1) % SIDES, c = a - SIDES, d = b - SIDES; tris.push(c, a, d, d, a, b); }
    }
    this.line = new Float64Array(256 * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(tris);
    this.mesh = new THREE.Mesh(geo, material());
    this.mesh.name = 'hair'; this.mesh.frustumCulled = false;
  }

  reset() { this.#targets(); this.soft.pos.set(this.soft.target); this.soft.prev.set(this.soft.target); this.soft.vel.fill(0); this.sync(); }

  #targets() {
    const r = this.rest, T = this.soft.target;
    for (let i = 0; i < this.soft.n; i++) { this.body.place(this.bw, r[i * 3], r[i * 3 + 1], r[i * 3 + 2], T, i * 3); if (this.soft.w[i]) T[i * 3 + 1] += this.lift[i]; }
  }

  step(wind) {
    if (!this.soft) return;
    const was = (this.before ||= new Float64Array(this.soft.pos.length)), T = this.soft.target; was.set(T);
    this.#targets();
    // Hair travels with the head, fully at the roots and less towards the tips; only the rest of a sudden jerk swings it.
    const S = (this.soft.carry ||= new Float64Array(was.length)), jerk = this.body.size * 0.1; S.fill(0);
    for (const l of this.locks) for (let k = 2; k < l.n; k++) {
      const o = (l.first + k) * 3, dx = T[o] - was[o], dy = T[o + 1] - was[o + 1], dz = T[o + 2] - was[o + 2], d = Math.hypot(dx, dy, dz); if (d < 1e-7) continue;
      const c = d > jerk ? 1 : Math.min(0.97, 0.94 * Math.exp(-l.long * k / (l.n - 1) / 0.22) + 0.35 * Math.min(1, d / 0.02)); S[o] = dx * c; S[o + 1] = dy * c; S[o + 2] = dz * c; // the faster the jerk, the more it is carried along
    }
    const { pos, vel } = this.soft, air = [0, 0, 0], k0 = this.style.air / 60, calm = Math.min(1, 0.3 + 0.2 * wind.speed || 0.3); // light air barely moves hair
    for (const l of this.locks) {
      const own = 0.8 + 0.4 * rand(l.seed + 9); // no two sections catch the air alike
      for (let k = 2; k < l.n; k++) {
        const o = (l.first + k) * 3, f = k0 * own * (0.8 + 3.4 * k / (l.n - 1)) * calm; // sheltered at the roots, free at the ends
        wind.at(pos[o], pos[o + 1], pos[o + 2], air);
        vel[o] += (air[0] - vel[o]) * f; vel[o + 1] += (air[1] - vel[o + 1]) * f; vel[o + 2] += (air[2] - vel[o + 2]) * f;
      }
    }
    this.soft.step(this.body.colliders, air);
    this.sync();
  }

  // Turn each chain into a flattened tube whose wide side faces outwards. Plain numbers, no arrays:
  // this runs for every point on every frame.
  sync() {
    const S = this.soft.pos, P = this.line, { position, normal } = this.mesh.geometry.attributes, A = position.array, N = normal.array;
    const e = this.body.skin[this.body.B.head].elements, curl = (this.style.curl || 0) * this.grown, turn = 6.2832 / (this.style.turn || 0.1);
    for (const { l, s: strand, ring: first } of this.tubes) {
      const r = l.out, end = l.rings - 1, sub = l.sub, wave = this.style.layout === 'parted' ? 0.6 * Math.sin(l.seed * 2.4) : l.seed; // loose waves run together, curls go their own way
      for (let k = 0; k < l.n; k++) { // points, then a smooth curve between them
        const i = (l.first + k) * 3, h = k ? i - 3 : i, j = k < l.n - 1 ? i + 3 : i, m = k < l.n - 2 ? i + 6 : j;
        for (let q = 0; q < (k < l.n - 1 ? sub : 1); q++) {
          const v = q / sub, v2 = v * v, v3 = v2 * v, a = (-v3 + 2 * v2 - v) / 2, b = (3 * v3 - 5 * v2 + 2) / 2, d = (-3 * v3 + 4 * v2 + v) / 2, g = (v3 - v2) / 2, o = (k * sub + q) * 3;
          for (let c = 0; c < 3; c++) P[o + c] = a * S[h + c] + b * S[i + c] + d * S[j + c] + g * S[m + c];
        }
      }
      let ox = e[0] * r[0] + e[4] * r[1] + e[8] * r[2], oy = e[1] * r[0] + e[5] * r[1] + e[9] * r[2], oz = e[2] * r[0] + e[6] * r[1] + e[10] * r[2], lx = 0, ly = 0, lz = 0;
      for (let k = 0; k <= end; k++) {
        const i = k, a = Math.min(i + 1, end) * 3, b = Math.max(i - 1, 0) * 3, t = k / end;
        let tx = P[a] - P[b], ty = P[a + 1] - P[b + 1], tz = P[a + 2] - P[b + 2], m = 1 / (Math.sqrt(tx * tx + ty * ty + tz * tz) || 1);
        tx *= m; ty *= m; tz *= m;
        if (k) { // carry the facing smoothly round the bend
          const ax = ly * tz - lz * ty, ay = lz * tx - lx * tz, az = lx * ty - ly * tx, cs = lx * tx + ly * ty + lz * tz, q = (ax * ox + ay * oy + az * oz) / (1 + Math.max(-0.95, cs));
          const x = ox * cs + ay * oz - az * oy + ax * q, y = oy * cs + az * ox - ax * oz + ay * q, z = oz * cs + ax * oy - ay * ox + az * q;
          ox = x; oy = y; oz = z;
        }
        const al = ox * tx + oy * ty + oz * tz; ox -= tx * al; oy -= ty * al; oz -= tz * al;
        m = 1 / (Math.sqrt(ox * ox + oy * oy + oz * oz) || 1); ox *= m; oy *= m; oz *= m; lx = tx; ly = ty; lz = tz;
        const sx = ty * oz - tz * oy, sy = tz * ox - tx * oz, sz = tx * oy - ty * ox;
        const w = l.w[k] * this.grown, thick = Math.min(w * (l.braid ? 0.75 : 0.42), l.braid ? 0.009 : 0.0062), amp = l.held ? 0 : curl * Math.sqrt(t), wrap = curl || l.braid ? 0 : 4.6 * (1 - 0.7 * t), way = wave + t * l.long * turn;
        let cx = amp && amp * Math.cos(way), cy = amp && amp * (1 + Math.sin(way));
        if (l.braid) { const p = t * l.long * 84 + strand * 2.0944, A = l.braid * this.grown * (1 - 0.6 * t * t * t); cx += A * Math.sin(p); cy += A * 0.5 * Math.sin(2 * p); }
        for (let s = 0, v = (first + k) * SIDES * 3; s < SIDES; s++, v += 3) {
          const ca = COS[s], sa = SIN[s], u = ca * w, h = sa * thick + cy - wrap * u * u; // edges wrap round the head
          A[v] = P[i * 3] + sx * (u + cx) + ox * h; A[v + 1] = P[i * 3 + 1] + sy * (u + cx) + oy * h; A[v + 2] = P[i * 3 + 2] + sz * (u + cx) + oz * h;
          const q = ca * 0.55; N[v] = sx * q + ox * sa; N[v + 1] = sy * q + oy * sa; N[v + 2] = sz * q + oz * sa;
        }
      }
    }
    position.needsUpdate = true; normal.needsUpdate = true;
  }
}

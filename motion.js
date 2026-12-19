// How the patient moves. A clip is a function of time that fills in a list of plain numbers (CHANNELS): joint
// angles in radians, where the feet stand, where the eyes look. The Mover blends clips and turns the numbers into bones.
//
// What keeps it alive, and where it lives:
//   order of joints   every joint reads the same curve a little later than the one that leads it (`lag`)
//   anticipation      spring() first dips the other way, then goes, then settles
//   weight            feet are planted and the legs are solved from them, so the hips carry the movement
//   no exact repeats  events and noise come from a running random number, never a fixed loop
// Axes: x = patient's left, y = up, z = front. Trunk: .x bends forward, .y turns to the patient's left, .z leans to the patient's right.
import * as THREE from 'three';
import { makeSdf } from './body.js';

const { PI, sin, cos, abs, min, max, hypot, exp, floor, sqrt, sign } = Math, TAU = PI * 2;
const clamp = (x, a = 0, b = 1) => min(b, max(a, x)), mix = (a, b, t) => a + (b - a) * t, ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const rnd = (n) => { const x = sin(n * 127.1 + 311.7) * 43758.5453; return x - floor(x); };
/** Smooth wandering between -1 and 1. */
const noise = (t, seed) => { const i = floor(t), u = t - i, s = u * u * u * (u * (6 * u - 15) + 10); return mix(rnd(i + seed * 57), rnd(i + 1 + seed * 57), s) * 2 - 1; };
const bump = (x) => (x <= 0 || x >= 1 ? 0 : sin(PI * x) ** 2);

/** A move from 0 to 1 that starts at x = 0 (seconds): a small dip backwards, the move, a soft settle. */
export function spring(x, hz = 1.4, damp = 0.82, anti = 0) {
  if (x <= 0) return 0;
  const wait = anti ? 0.13 / hz : 0, back = anti * bump(x * hz / 0.42), y = x - wait; if (y <= 0) return -back;
  const w = TAU * hz, d = w * sqrt(1 - damp * damp), e = exp(-damp * w * y);
  return 1 - e * (cos(d * y) + damp * w / d * sin(d * y)) - back;
}

/** Values that change at random moments; each joint asks for them with its own lag and stiffness. */
class Events {
  constructor(seed, next, first = 0) { this.seed = seed; this.next = next; this.list = [{ t: -99, v: next(-1, rnd, null).v.map(() => 0) }]; this.at = first; this.n = 0; }
  grow(t) {
    while (this.at <= t) { const last = this.list.at(-1), e = this.next(this.n, (k) => rnd(this.seed * 91 + this.n * 7.3 + k), last); this.list.push({ t: this.at, v: e.v }); this.at += e.hold; this.n++; if (this.list.length > 7) { this.list.shift(); } }
  }
  get(c, t, lag, hz, damp, anti) {
    const l = this.list; let x = l[0].v[c];
    for (let i = 1; i < l.length; i++) x += (l[i].v[c] - l[i - 1].v[c]) * spring(t - l[i].t - lag, hz, damp, anti);
    return x;
  }
  /** Moments ago the last change began, and how big it was. */
  last(c = 0) { const l = this.list; return [l.at(-1).t, l.length > 1 ? l.at(-1).v[c] - l.at(-2).v[c] : 0]; }
}

/** Smooth closed curve through [phase, value] keys, without overshooting them. */
function loop(keys) {
  const n = keys.length, at = (i) => [keys[(i + n) % n][0] + floor(i / n), keys[(i + n) % n][1]], slope = keys.map((_, i) => {
    const [a, b, c] = [at(i - 1), at(i), at(i + 1)], p = (b[1] - a[1]) / (b[0] - a[0]), q = (c[1] - b[1]) / (c[0] - b[0]);
    return p * q <= 0 ? 0 : 2 * p * q / (p + q);
  });
  return (p) => {
    p -= floor(p); let i = n - 1; while (i >= 0 && keys[i][0] > p) i--;
    const [x0, y0] = at(i), [x1, y1] = at(i + 1), h = x1 - x0, u = (p - x0) / h, a = slope[(i + n) % n] * h, b = slope[(i + 1) % n] * h;
    return y0 + u * (a + u * (3 * (y1 - y0) - 2 * a - b + u * (a + b - 2 * (y1 - y0))));
  };
}

/* ---------- channels ---------- */
const TRUNK = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head'];
const ARM = ['shrug', 'fore', 'flex', 'out', 'twist', 'elbow', 'turn', 'wrist', 'side', 'curl', 'spread', 'thumb', 'point'];
const FOOT = ['x', 'y', 'z', 'yaw', 'pitch', 'toe'];
export const FACE = ['open', 'wide', 'oh', 'shut', 'brows', 'worry', 'smile', 'cough', 'breathless', 'squint'];
const CHANNELS = ['x', 'y', 'z', 'yaw', ...TRUNK.flatMap((b) => ['x', 'y', 'z'].map((c) => `${b}.${c}`)), ...['l', 'r'].flatMap((s) => ARM.map((c) => `${s}.${c}`)), 'gaze.x', 'gaze.y', ...FACE];
const FEET = ['l', 'r'].flatMap((s) => FOOT.map((c) => `${s}foot.${c}`));
// Half-life in seconds of what is left over from the last clip: hips give way first, finger tips last.
const FADE = { x: 0.16, y: 0.13, z: 0.16, yaw: 0.16, pelvis: 0.13, spine_01: 0.14, spine_02: 0.155, spine_03: 0.17, neck_01: 0.17, head: 0.18, shrug: 0.17, fore: 0.17, flex: 0.19, out: 0.19, twist: 0.2, elbow: 0.22, turn: 0.23, wrist: 0.26, side: 0.26, curl: 0.28, spread: 0.28, thumb: 0.28, point: 0.2, gaze: 0.04 };
const HALF = CHANNELS.map((c) => FADE[c] ?? FADE[c.split('.')[0]] ?? FADE[c.split('.')[1]] ?? 0.06);

/* ---------- clips ---------- */

/** What a person's size, age and weight do to the way they move. */
function manner(body) {
  const { age, sex } = body.values, f = body.size, hip = body.prims.find((p) => p.tag === 'pelvis'), thigh = body.prims.find((p) => p.tag === 'thigh');
  const old = ease((age - 55) / 35), kid = 1 - ease((age - 2) / 9), heavy = clamp(body.fat / 2), ankle = body.joint('foot_l');
  return {
    f, old, kid, heavy, tempo: 1 / sqrt(max(0.35, f)) * (1 - 0.22 * old) * (1 - 0.12 * heavy), // short limbs swing faster
    woman: sex === 'f' ? ease((age - 11) / 6) : 0,
    tall: body.cm / 100, leg: (body.joint('thigh_l')[1] - body.low) * body.sy,
    feet: (ankle[0] - 0.055 * f + 0.6 * max(0, thigh.ra - 0.095 * f)) * body.sx, // how far each foot stands from the middle
    out: min(0.3, max(0, hip.b[0] + hip.rb - 0.17 * f) * 2.5) + max(0, 0.8 - f) * 0.4, // wide hips hold the arms further out, and small children do so anyway
  };
}

/** The relaxed standing figure every clip starts from. */
function rest(P, m, breath) {
  P.reach = { l: [], r: [] }; P['r.lift'] = 0; for (const c of CHANNELS) P[c] = 0; for (const c of FEET) P[c] = 0;
  for (const [s, k] of [['l', 1], ['r', -1]]) {
    P[s + 'foot.x'] = k * m.feet; P[s + 'foot.z'] = 0; P[s + 'foot.yaw'] = k * (0.13 + 0.06 * m.old + 0.05 * m.heavy);
    P[s + '.out'] = m.out; P[s + '.elbow'] = 0.3 + 0.12 * m.kid + 0.06 * m.old; P[s + '.curl'] = 0.4; P[s + '.spread'] = 0.12; P[s + '.thumb'] = 0.08; P[s + '.wrist'] = -0.1; P[s + '.flex'] = -0.05 - 0.05 * m.old; P[s + '.fore'] = 0.03 + 0.06 * m.old;
  }
  P['r.elbow'] += 0.05; P['r.curl'] += 0.1; P['l.flex'] -= 0.03; // nobody hangs both arms alike
  // age rounds the back; the neck lifts the eyes back to level
  P['spine_01.x'] = 0.02 + 0.03 * m.old; P['spine_02.x'] = 0.07 * m.old; P['spine_03.x'] = 0.12 * m.old; P['neck_01.x'] = 0.03 * m.old; P['head.x'] = -0.17 * m.old; P['pelvis.x'] = -0.02; P.y = -0.012 * m.old * m.tall;
  // a breath travels up: chest, collarbones, then the head gives a little
  const b = breath.v, h = breath.hard, late = breath.late;
  P['spine_03.x'] -= (0.018 + 0.035 * h) * b; P['spine_02.x'] += 0.006 * b; P['neck_01.x'] += (0.008 + 0.02 * h) * late; P['head.x'] += (0.006 - 0.05 * h) * late;
  for (const s of 'lr') { P[s + '.shrug'] += (0.02 + 0.1 * h) * b + 0.06 * h; P[s + '.out'] += 0.012 * late + 0.03 * h * late; }
}

/** Looking somewhere: eyes jump, the head follows through a small dip, then neck, chest and hips. `size` scales how far. */
function looker(seed, size, holds, first = 0.6) {
  let blinked = -1, eyeT = 0; const ev = new Events(seed, (n, r, last) => {
    let yaw = (r(1) * 2 - 1) * 1.05, pitch = (r(2) - 0.35) * 0.42; if (n >= 0 && abs(yaw - last.v[0] / (size || 1)) < 0.35) yaw = -yaw;
    if (r(3) < 0.3) { yaw *= 0.1; pitch *= 0.2; } // back to whoever is in front
    return { v: [yaw * size, pitch * size], hold: mix(holds[0], holds[1], r(4) ** 1.6) };
  }, first);
  return (P, t, body, part = 1) => {
    ev.grow(t); const g = (c, lag, hz, anti = 0) => ev.get(c, t, lag, hz, 0.86, anti) * part;
    const [began, dy] = ev.last(), big = clamp(abs(dy) / 0.9), dip = 0.13 * big * bump((t - began - 0.06) / 0.5) * part, slow = mix(2.1, 1.35, big); // a longer way takes longer
    const chest = g(0, 0.17, slow * 0.85), neck = g(0, 0.11, slow), head = g(0, 0.07, slow * 1.12, 0.03);
    P['pelvis.y'] += 0.05 * g(0, 0.26, slow * 0.7); P['spine_01.y'] += 0.04 * chest; P['spine_02.y'] += 0.07 * chest; P['spine_03.y'] += 0.1 * chest;
    P['neck_01.y'] += 0.27 * neck; P['head.y'] += 0.36 * head; P['head.z'] -= 0.07 * neck; P['spine_03.z'] += 0.02 * chest;
    P['neck_01.x'] += 0.3 * g(1, 0.11, slow) + dip * 0.3; P['head.x'] += 0.5 * g(1, 0.07, slow) + dip * 0.7;
    const turned = 0.21 * chest + 0.27 * neck + 0.36 * head + 0.05 * chest, nod = 0.3 * g(1, 0.11, slow) + 0.5 * g(1, 0.07, slow);
    if (t > eyeT) { eyeT = t + 0.35 + 1.3 * rnd(t + seed); } // the eyes never rest on one spot for long
    const j = eyeT * 7.7, quick = 0.035 * part;
    P['gaze.x'] += clamp(g(0, 0, 7) - turned, -0.5, 0.5) + quick * (rnd(j) * 2 - 1); P['gaze.y'] += clamp(-g(1, 0, 7) + nod, -0.3, 0.3) + quick * 0.5 * (rnd(j + 1) * 2 - 1);
    if (abs(dy) > 0.35 * size && began !== blinked && t > began + 0.05) { blinked = began; body.blink(); }
  };
}

/** Shifting the weight from one leg to the other now and then, and never standing quite still. */
function weight(m, seed, every = [4.5, 9.5], first = 1.2) {
  const ev = new Events(seed, (n, r) => ({ v: [(n % 2 ? -1 : 1) * mix(0.55, 1, r(1)), r(2) * 2 - 1], hold: mix(every[0], every[1], r(3)) }), first);
  const hz = 0.72 * m.tempo, k = 1 - 0.35 * m.old;
  return (P, t) => {
    ev.grow(t); const w = (lag, anti = 0) => ev.get(0, t, lag, hz, 0.8, anti) * k, hips = w(0, 0.12);
    P.x += (0.034 + 0.01 * m.heavy) * m.tall / 1.65 * hips + 0.004 * noise(t * 0.5, seed); P.z += 0.005 * noise(t * 0.37, seed + 1) - 0.004;
    P['pelvis.z'] += (0.05 + 0.025 * m.woman) * hips; P['pelvis.y'] += 0.045 * w(0.05); P['pelvis.x'] += 0.01 * noise(t * 0.3, seed + 2);
    P['spine_01.z'] -= 0.035 * w(0.07); P['spine_02.z'] -= 0.04 * w(0.13); P['spine_03.z'] -= 0.022 * w(0.2) - 0.006 * noise(t * 0.4, seed + 3); P['spine_02.y'] -= 0.03 * w(0.16);
    P['neck_01.z'] += 0.02 * w(0.26); P['head.z'] += 0.035 * w(0.33) + 0.014 * noise(t * 0.31, seed + 4); P['head.y'] += 0.03 * noise(t * 0.23, seed + 5); P['head.x'] += 0.015 * noise(t * 0.27, seed + 6);
    for (const [s, q] of [['l', 1], ['r', -1]]) { // arms hang, so they swing a moment after the body
      const swing = w(0.2) - w(0.42), j = seed + (q + 1) * 5;
      P[s + '.out'] += q * 0.1 * swing + 0.012 * noise(t * 0.33, j); P[s + '.flex'] += 0.02 * noise(t * 0.29, j + 1) + 0.04 * max(0, -q * w(0.3)); P[s + '.elbow'] += 0.05 * noise(t * 0.21, j + 2) + 0.07 * max(0, -q * w(0.36));
      P[s + '.wrist'] += 0.07 * noise(t * 0.26, j + 3); P[s + '.curl'] += 0.12 * noise(t * 0.24, j + 4); P[s + '.shrug'] -= q * 0.018 * w(0.22);
    }
  };
}

function stand(m, seed) {
  const shift = weight(m, seed), look = looker(seed + 3, 0.28, [2, 6], 2);
  return (P, t, body) => { shift(P, t); look(P, t, body); };
}

function lookAround(m, seed) {
  const shift = weight(m, seed, [5, 9], 2.5), look = looker(seed + 3, 1, [0.9, 3], 0.25);
  return (P, t, body) => { shift(P, t); look(P, t, body); };
}

/** Feet roll from heel to toe on ground that slides backwards; the hips ride on them and everything above answers. */
function walk(m, seed) {
  const { old, kid, heavy, f } = m, rate = mix(mix(106, 96, old), 152, kid) * (1 - 0.08 * heavy), T = 120 / rate; // seconds per two steps
  const long = m.tall * mix(mix(0.375, 0.27, old), 0.33, kid) * (1 - 0.14 * heavy), st = 0.61 + 0.035 * old + 0.03 * heavy + 0.02 * kid, travel = long * 2 * st;
  const heel = mix(mix(0.3, 0.14, old), 0.1, kid), push = mix(mix(0.98, 0.55, old), 0.6, kid), up = m.leg * mix(mix(0.03, 0.018, old), 0.055, kid), apart = m.feet * (0.72 + 0.16 * kid + 0.12 * old + 0.12 * heavy);
  const roll = loop([[0, heel], [0.11, 0], [0.24, 0], [0.38, -0.08 * push], [0.5, -0.46 * push], [st, -0.94 * push], [st + 0.07, -push], [st + 0.2, -0.3 * push], [0.93, heel * 0.85]]);
  const foot = (P, s, k, p, A) => {
    p -= floor(p); const w = (p - st) / (1 - st); let z = travel / 2 - travel * p / st, y = 0, pitch = roll(p);
    if (w > 0) { const e = -travel / st * (1 - st), w2 = w * w, w3 = w2 * w; z = -travel / 2 * (2 * w3 - 3 * w2 + 1) + e * (w3 - 2 * w2 + w) + travel / 2 * (3 * w2 - 2 * w3) + e * (w3 - w2); y = up * bump(w * 0.92 + 0.04); }
    P[s + 'foot.x'] = k * mix(m.feet, apart + (w > 0 ? 0.012 * f * bump(w) : 0), A); P[s + 'foot.z'] = A * (z - travel * 0.1); P[s + 'foot.y'] = A * y; P[s + 'foot.pitch'] = A * pitch; P[s + 'foot.yaw'] = k * mix(0.13, 0.09 + 0.07 * old + 0.06 * heavy, A);
    P[s + 'foot.toe'] = A * clamp(-pitch, 0, 0.75) * (1 - ease((p - st - 0.02) / 0.13));
  };
  // How low the hips must ride so that a leg never has to stretch: found once by walking through the cycle.
  const bob = m.leg * mix(0.027, 0.016, old) * (1 - 0.4 * kid), rise = (p) => -bob * cos(2 * TAU * (p - 0.07)), look = looker(seed + 3, 0.34, [1.6, 5], 2.2);
  let base = null, shape = 0; const Q = {};
  const clip = (P, t, body) => {
    const key = body.cm + body.kg * 1e3; if (key !== shape) { shape = key; base = 0; for (let i = 0; i < 40; i++) { const p = i / 40; foot(Q, 'l', 1, p, 1); if (p < st) base = min(base, body.mover.reach(Q, 'l', -0.1 * cos(TAU * p), 0) - rise(p)); } }
    const p = 0.5 + t / T, A = ease(t / (T * 0.9)), c = (lag = 0) => cos(TAU * (p - lag)) * A, s = (lag = 0) => sin(TAU * (p - lag)) * A, two = (lag = 0) => cos(2 * TAU * (p - lag)) * A; // p: left heel lands at 0, right at 0.5
    clip.speed = A * travel / st / T;
    foot(P, 'l', 1, p, A); foot(P, 'r', -1, p + 0.5, A); P.y = mix(P.y, base + rise(p) / (A || 1) * A, A);
    const sway = (0.017 + 0.016 * heavy + 0.008 * old + 0.008 * kid) * m.tall / 1.65, list = 0.06 + 0.035 * m.woman + 0.03 * heavy, turn = mix(0.09, 0.05, old);
    P.x += sway * s(0.06); P.z += 0.008 * two(0.2) * m.tall; P['pelvis.y'] -= turn * c(0); P['pelvis.z'] += list * s(-0.04); P['pelvis.x'] += A * (0.03 + 0.02 * two(0.1));
    P['spine_01.y'] += turn * 0.7 * c(0.02); P['spine_02.y'] += turn * 0.65 * c(0.045); P['spine_03.y'] += turn * 0.6 * c(0.07); // shoulders turn against the hips, a little later
    P['spine_01.z'] -= list * 0.55 * s(-0.02); P['spine_02.z'] -= list * 0.5 * s(0.02); P['spine_03.z'] -= list * 0.25 * s(0.05) - 0.02 * heavy * s(0.06);
    P['spine_02.x'] += A * (0.025 + 0.05 * old) - 0.012 * two(0.1); P['spine_03.x'] += A * 0.015 - 0.015 * two(0.14); P['neck_01.x'] -= A * (0.02 + 0.03 * old); P['head.x'] += 0.022 * two(0.2);
    P['neck_01.y'] -= turn * 0.45 * c(0.07); P['head.y'] -= turn * 0.45 * c(0.09); P['neck_01.z'] += list * 0.12 * s(0.06); P['head.z'] += list * 0.16 * s(0.1);
    const reach = mix(mix(0.36, 0.2, old), 0.34, kid) * (1 - 0.2 * heavy);
    for (const [a, q] of [['l', 1], ['r', -1]]) { // the arm goes with the other leg; elbow, wrist and fingers trail
      const j = reach * (1 + q * 0.06 + 0.08 * noise(t * 0.4, seed + q)), w = (lag) => -q * c(lag), front = (lag) => max(0, w(lag));
      P[a + '.flex'] += j * w(0.035) + A * 0.02; P[a + '.out'] += A * 0.03 + 0.035 * kid * A - 0.05 * j * w(0.05); P[a + '.twist'] -= 0.3 * j * w(0.06); P[a + '.elbow'] += A * (0.02 + 0.35 * kid) + 0.7 * j * front(0.09) - 0.25 * j * front(0.59);
      P[a + '.wrist'] += 0.18 * j * w(0.15); P[a + '.curl'] += A * 0.08 + 0.2 * j * w(0.19); P[a + '.fore'] += 0.12 * j * w(0.06); P[a + '.shrug'] += 0.02 * two(0.12);
    }
    look(P, t, body, A);
  };
  return clip;
}

/** Turning on the spot: eyes and head choose, the trunk unwinds, and the feet step round one after the other. */
function turn(m, seed) {
  const cycle = 3.8 / m.tempo, big = 0.9;
  return (P, t, body) => {
    const n = floor(t / cycle), u = (t - n * cycle) * m.tempo, dir = n % 2 ? 1 : -1, from = n ? -dir * big : 0, way = dir * big - from, go = (lag, hz, anti = 0) => spring(u - lag, hz, 0.88, anti);
    const hips = go(0.34, 0.62, 0.04), chest = go(0.2, 0.85, 0.05), head = go(0.08, 0.95, 0.03);
    P.yaw = from + way * hips; const wind = (x) => 1.05 * Math.tanh(way * (x - hips) / 1.05), c = wind(chest), h = wind(head) - c;
    P['spine_01.y'] += 0.25 * c; P['spine_02.y'] += 0.35 * c; P['spine_03.y'] += 0.4 * c; P['neck_01.y'] += 0.42 * h; P['head.y'] += 0.5 * h; P['head.x'] += 0.14 * bump((u - 0.1) / 0.65); P['gaze.x'] += clamp(way * (go(0, 6) - head), -0.45, 0.45);
    if (u < 0.12 && u > 0.08) body.blink();
    const steps = { l: [], r: [] }, lead = dir > 0 ? 'l' : 'r', trail = dir > 0 ? 'r' : 'l'; // the foot on the side of the turn opens the way
    steps[lead].push([0.42, 0.45], [1.22, 0.4]); steps[trail].push([0.84, 0.42], [1.58, 0.38]);
    for (const [s, k] of [['l', 1], ['r', -1]]) {
      let a = from, y = 0, pitch = 0; const own = P[s + 'foot.yaw'];
      steps[s].forEach(([at, d], i) => { const x = (u - at) / d; a += way * (i ? 0.45 : 0.55) * ease(x); y += 0.045 * m.f * bump(x); pitch -= 0.5 * bump(x * 1.5) - 0.12 * bump(x * 2 - 1); P.x -= k * cos(P.yaw) * 0.02 * m.tall / 1.65 * bump(x * 0.8 + 0.1); P.z += k * sin(P.yaw) * 0.02 * bump(x * 0.8 + 0.1); });
      const x = k * m.feet; P[s + 'foot.x'] = x * cos(a); P[s + 'foot.z'] = -x * sin(a); P[s + 'foot.yaw'] = own + a; P[s + 'foot.y'] = y; P[s + 'foot.pitch'] = pitch; P[s + 'foot.toe'] = max(0, -pitch) * 0.6;
      const drag = way * (go(0.5, 0.8) - chest); P[s + '.flex'] += k * 0.22 * drag; P[s + '.out'] += 0.09 * abs(drag); P[s + '.elbow'] += 0.12 * abs(way * (go(0.62, 0.8) - chest));
    }
    P.y -= 0.012 * m.tall * bump((u - 0.3) / 1.5);
  };
}

/** Speech: phrases with a breath between them. Syllables move the mouth; the stressed ones also move brows, head and hand. */
function talk(m, seed) {
  const shift = weight(m, seed, [4, 8], 2), look = looker(seed + 3, 0.3, [1.4, 3.6], 1.5), beats = [], syllables = []; let at = 0.45, n = 0, breathIn = [];
  const phrase = () => {
    const r = (k) => rnd(seed * 31 + n * 17.7 + k), count = 5 + floor(r(1) * 9), hand = r(2) < 0.42 ? (r(3) < 0.68 ? 'r' : 'l') : r(2) < 0.6 ? 'lr' : '', start = at; let stress = 1 + floor(r(4) * 2);
    breathIn.push(at - 0.42); if (breathIn.length > 4) breathIn.shift();
    for (let i = 0; i < count; i++) {
      const strong = i === stress, d = (strong ? 0.25 : mix(0.13, 0.19, r(i + 20))) * (i === count - 1 ? 1.5 : 1), kind = r(i + 40);
      syllables.push({ t: at, d, open: (strong ? 0.85 : mix(0.3, 0.62, r(i + 60))), wide: kind < 0.4 ? 0.6 : 0, round: kind > 0.68 ? 0.85 : 0, shut: r(i + 80) < 0.34 });
      if (strong) { beats.push({ t: at + 0.03, v: mix(0.6, 1, r(i + 100)), hand, tilt: r(i + 120) * 2 - 1 }); stress += 3 + floor(r(i + 140) * 3); }
      at += d;
    }
    for (const b of beats) if (b.t >= start) { b.from = start; b.till = at; }
    at += mix(0.5, 1.15, r(5)); n++;
  };
  return (P, t, body) => {
    while (at < t + 2) phrase();
    while (syllables[0]?.t < t - 2) syllables.shift(); while (beats.length && beats[0].till < t - 3) beats.shift();
    shift(P, t); look(P, t, body);
    let open = 0, wide = 0, round = 0, shut = 0;
    for (const s of syllables) {
      const x = (t - s.t) / s.d; open += s.open * bump((x + 0.35) / 1.6); wide += s.wide * bump((x + 0.45) / 1.9); round += s.round * bump((x + 0.5) / 1.9); // lips shape the sound before it comes
      if (s.shut) shut = max(shut, bump((x + 0.42) / 0.62));
    }
    P.open = clamp(open) * (1 - 0.95 * shut); P.wide = clamp(wide); P.oh = clamp(round); P.shut = 0.8 * shut;
    for (const b of breathIn) P.open = max(P.open, 0.22 * bump((t - b) / 0.5)); // the small breath before speaking
    const said = {};
    for (const b of beats) {
      const x = t - b.t; P.brows += 0.6 * b.v * bump((x + 0.2) / 0.75); P['head.x'] += 0.085 * b.v * bump((x + 0.06) / 0.5) - 0.04 * b.v * bump((x + 0.26) / 0.4); P['neck_01.x'] += 0.035 * b.v * bump((x + 0.02) / 0.6); P['spine_03.x'] += 0.015 * b.v * bump(x / 0.7);
      for (const s of b.hand) { // the hand comes down on the word, forearm first, wrist and fingers after
        const g = said[s] ||= { from: b.from, till: b.till }; if (b.from > g.from) Object.assign(g, { was: g.was || [], from: b.from, till: b.till });
        P[s + '.elbow'] += b.v * (0.16 * bump((x + 0.32) / 0.5) - 0.2 * bump((x + 0.07) / 0.45)); P[s + '.wrist'] += b.v * (0.26 * bump((x + 0.24) / 0.46) - 0.32 * bump((x - 0.02) / 0.5)); P[s + '.curl'] -= b.v * 0.3 * bump((x - 0.05) / 0.6);
      }
    }
    const held = { l: 0, r: 0 }, open2 = new Set(); // raise the hand before the phrase, let it sink after
    for (const b of beats) for (const s of b.hand) { const id = s + b.from; if (open2.has(id)) continue; open2.add(id); held[s] += spring(t - b.from + 0.3, 1.05, 0.85, 0.06) - spring(t - b.till - 0.2, 0.75, 0.9); P['head.z'] += 0.05 * b.tilt * bump((t - b.from) / (b.till - b.from + 0.8)); }
    for (const [s, k] of [['l', 1], ['r', -1]]) {
      const h = clamp(held[s], -0.1, 1.06), j = seed + k * 3; P[s + '.elbow'] += 1.0 * h; P[s + '.flex'] += 0.3 * h; P[s + '.out'] += 0.05 * h; P[s + '.twist'] -= 0.42 * h; P[s + '.turn'] -= 0.75 * h; P[s + '.wrist'] -= 0.1 * h; P[s + '.curl'] -= 0.1 * h; P[s + '.thumb'] += 0.45 * h; P[s + '.spread'] += 0.25 * h; P[s + '.shrug'] += 0.025 * h;
      P[s + '.flex'] += 0.06 * h * noise(t * 0.8, j); P[s + '.twist'] += 0.14 * h * noise(t * 0.7, j + 1);
    }
  };
}

/* ---------- things done with the hands ---------- */
// `reach(P, side, spot, w)` sends a hand to a spot on the body (see #spots in Mover); w runs from 0 (hanging) to 1 (there).
const reach = (P, s, spot, w) => { if (w > 0.001) P.reach[s].push([spot, min(1, w)]); };
/** 0 to 1 between two moments: goes at `a`, comes back at `b`. */
const during = (t, a, b, hz = 1, back = hz * 0.8) => spring(t - a, hz, 0.88) - spring(t - b, back, 0.92);
/** A jolt: there in a blink, then a slower give. */
const hit = (x, r = 0.1) => (x <= 0 ? 0 : x / r * exp(1 - x / r));

function crossed(m, seed) {
  const shift = weight(m, seed, [5, 10], 1.6), look = looker(seed + 3, 0.42, [1.8, 5], 1.4);
  return (P, t, body) => {
    const go = (lag) => spring(t - lag, 0.85 * m.tempo, 0.88, 0.04), r = go(0.05), l = go(0.2); shift(P, t); look(P, t, body); // the right arm goes in first, the left one folds over it
    reach(P, 'r', 'bicep', r); reach(P, 'l', 'ribs', l);
    P['spine_02.x'] += 0.04 * l - 0.03 * bump(t / 0.5); P['spine_03.x'] += 0.03 * l; P['neck_01.x'] -= 0.04 * l; P['head.x'] -= 0.03 * l; P['pelvis.x'] -= 0.02 * l;
    for (const [s, w] of [['l', l], ['r', r]]) { P[s + '.shrug'] += 0.05 * bump(t / 0.9); P[s + '.fore'] += 0.21 * w; }
    P['l.curl'] -= 0.15 * l; P['l.thumb'] -= 0.2 * l; P['r.curl'] += 0.06 * r + 0.08 * max(0, noise(t * 0.5, seed)); P['r.thumb'] += 0.3 * r; P['r.spread'] += 0.15 * r;
  };
}

function clasped(m, seed) {
  const shift = weight(m, seed, [5, 10], 1.6), look = looker(seed + 3, 0.34, [1.8, 5], 1.4);
  return (P, t, body) => {
    const go = (lag) => spring(t - lag, 0.9 * m.tempo, 0.88, 0.04), l = go(0), r = go(0.16); shift(P, t); look(P, t, body);
    reach(P, 'l', 'low', l); reach(P, 'r', 'over', r); P['spine_03.x'] += 0.02 * r; P['head.x'] += 0.01 * r;
    P['l.curl'] -= 0.05 * l; P['l.thumb'] -= 0.5 * l; P['r.curl'] += 0.12 * r; P['r.thumb'] += 0.1 * r + 0.16 * r * bump((t % 5.3) / 1.1); // the thumb rubs the other hand now and then
    for (const s of 'lr') P[s + '.fore'] += 0.12 * go(0.1);
  };
}

/* ---------- sitting ---------- */
/** Seconds from the first lean to sitting, and from the first lean to standing. Age and weight make both slower. */
const slow = (m) => 1 + 0.55 * m.old + 0.3 * m.heavy - 0.15 * m.kid;
/** The body between standing (d = 0) and seated (d = 1), with the trunk leaning forward to keep the balance on the way. */
function lower(P, m, d, lean, settle = 0) {
  const s = m.sit, k = clamp(d), back = ease(min(1, k * 1.12)); // the hips go back a little before they go down
  P.y = mix(P.y, s.y, k ** 1.25) - 0.012 * settle * m.f; P.z = mix(P.z, s.z, back); P.x *= 1 - k;
  P['pelvis.x'] += 0.62 * lean - 0.1 * k; P['spine_01.x'] += 0.2 * lean + 0.08 * k; P['spine_02.x'] += 0.12 * lean + 0.07 * k + 0.03 * settle; P['spine_03.x'] += 0.06 * k + 0.04 * settle; P['neck_01.x'] -= 0.2 * lean + 0.03 * k; P['head.x'] -= 0.24 * lean + 0.04 * k - 0.04 * settle;
  for (const [f, c] of SIDES) { P[f + 'foot.x'] += c * 0.012 * m.f * k; P[f + '.flex'] += 0.25 * lean; P[f + '.elbow'] += 0.25 * lean; }
}
const sitting = (m, x) => { const z = slow(m), d = ease((x - 0.38 * z) / (1.15 * z)); return { d, lean: ease((x - 0.12 * z) / (0.75 * z)) * (1 - ease((x - 1.15 * z) / (0.95 * z))), settle: hit(x - 1.45 * z, 0.14), z }; };
const rising = (m, x) => { const z = slow(m), d = 1 - ease((x - 0.6 * z) / (1.15 * z)); return { d, lean: ease((x - 0.05) / (0.7 * z)) * (1 - ease((x - 0.8 * z) / (1.05 * z))), settle: 0, z }; };
function onChair(m, seed, plan, from = { on: { l: 1, r: 1 } }) {
  const look = looker(seed + 3, 0.4, [1.8, 5], 3), shift = weight(m, seed, [5, 9], 0.5);
  const clip = (P, t, body) => {
    const { down, at, end } = plan(t), u = t - at, s = down ? sitting(m, u) : rising(m, u), still = 1 - s.d; shift(P, t);
    for (const c of ['x', 'pelvis.z', 'spine_01.z', 'spine_02.z', 'spine_03.z', 'pelvis.y']) P[c] *= still; look(P, t, body); lower(P, m, s.d, s.lean, s.settle);
    const push = 0.25 + 0.75 * clamp(m.old + 0.7 * m.heavy); // the old and the heavy push off with their hands
    for (const f of 'lr') {
      const lag = f === 'r' ? 0.1 : 0, on = down ? ease((u - 1.05 * s.z - lag) / 0.75) : 1 - ease((u - (0.35 + 0.75 * push) * s.z - lag) / (0.6 * s.z)); if (!down && clip.base) clip.base[f] ??= max(0.01, on); clip.on[f] = on * (down ? mix(clip.was?.[f] ?? 1, 1, ease((t - 4) / 0.7)) : from.on[f] / (clip.base?.[f] ?? 1)); reach(P, f, 'lap', clip.on[f]);
      P[f + '.curl'] -= 0.16 * on; P[f + '.thumb'] += 0.2 * on; P[f + '.shrug'] += 0.05 * s.lean * on;
    }
    if (down) { const peek = during(u, 0, 0.5 * s.z, 1.6); P['head.y'] -= 0.42 * peek; P['neck_01.y'] -= 0.2 * peek; P['gaze.x'] -= 0.35 * peek; P['gaze.y'] -= 0.2 * peek; } // a look back at the chair
    P.open = max(P.open, (down ? 0.25 * hit(u - 1.45 * s.z, 0.2) : 0.2 * s.lean) * clamp(m.old + m.heavy)); clip.low = s.d; clip.done = !down && u > end;
  };
  clip.seat = true; clip.low = 0; clip.on = { l: 0, r: 0 }; return clip;
}
const sit = (m, seed) => onChair(m, seed, () => ({ down: true, at: 0 }));
const rise = (m, seed, was) => { // from wherever the last movement left off
  const clip = onChair(m, seed, () => ({ down: false, at: 0, end: 2 * slow(m) }), { on: { ...was.on } }); let x = 0; if (was.low < 0.995) while (rising(m, x).d > was.low) x += 0.01; clip.start = x; clip.base = {}; return clip;
};
/** Down, a rest, up, a rest, and again. */
const upAndDown = (m, seed) => onChair(m, seed, (t) => { const z = slow(m), a = 1.9 * z + 3, all = a + 2 * z + 2.2, i = floor(t / all) * all, x = t - i; return x < a ? { down: true, at: i } : { down: false, at: i + a, end: 1e9 }; });

function onHip(m, seed) {
  const shift = weight(m, seed, [6, 11], 1.2), look = looker(seed + 3, 0.45, [1.5, 4.5], 1);
  return (P, t, body) => {
    const r = spring(t - 0.05, 0.95 * m.tempo, 0.84, 0.05); shift(P, t); look(P, t, body); reach(P, 'r', 'hip', r);
    P.x -= 0.02 * r * m.tall / 1.65; P['pelvis.z'] -= 0.05 * r; P['spine_02.z'] += 0.04 * r; P['spine_03.z'] += 0.03 * r; P['r.curl'] -= 0.12 * r; P['r.thumb'] += 0.5 * r; P['r.spread'] += 0.2 * r; P['r.shrug'] += 0.04 * r;
  };
}

/** Waiting and not at ease: every few seconds a small habit. */
function restless(m, seed) {
  const shift = weight(m, seed, [2.6, 5.5], 0.8), look = looker(seed + 3, 0.6, [0.9, 3], 0.4), acts = ['neck', 'nose', 'arm', 'rub']; let now = null, next = 1.2, n = 0;
  return (P, t, body) => {
    shift(P, t); look(P, t, body); if (t > next) { now = { what: acts[(n + floor(rnd(seed + n) * 2)) % acts.length], t: next, long: mix(1.6, 2.6, rnd(seed * 3 + n)) }; next += now.long + mix(2.2, 4.2, rnd(seed * 5 + n)); n++; }
    if (!now) return; const x = t - now.t, w = during(x, 0.1, now.long, 1.05 * m.tempo), rub = w * sin(TAU * 1.5 * x) * ease((x - 0.6) * 3) * ease((now.long - x) * 3);
    if (now.what === 'neck') { reach(P, 'r', 'nape', w); P['r.side'] += 0.16 * rub; P['head.x'] += 0.16 * w + 0.03 * rub; P['head.z'] += 0.12 * w; P['head.y'] += 0.1 * w; P['r.shrug'] += 0.16 * w; P['r.curl'] += 0.15 * w + 0.15 * rub; }
    if (now.what === 'nose') { reach(P, 'r', 'nose', w); P['head.x'] += 0.1 * w; P['r.curl'] += 0.5 * w; P['r.point'] += 0.8 * w; P['head.y'] += 0.04 * rub; P['r.wrist'] += 0.1 * rub; P.squint += 0.35 * w; }
    if (now.what === 'arm') { reach(P, 'r', 'bicep', w); P['r.fore'] += 0.15 * w; P['r.curl'] += 0.15 * w + 0.12 * rub; P['head.x'] += 0.08 * w; P['head.y'] += 0.16 * w; P['l.shrug'] += 0.05 * w; P['gaze.y'] -= 0.12 * w; }
    if (now.what === 'rub') { reach(P, 'l', 'low', w); reach(P, 'r', 'over', w * 0.99); P['l.curl'] += 0.15 * w + 0.12 * rub; P['r.curl'] += 0.2 * w - 0.12 * rub; P['head.x'] += 0.13 * w; P['gaze.y'] -= 0.2 * w; }
  };
}

/* ---------- medical ---------- */

/** A fit: a sharp breath in, bursts of coughs that fold the body further each time, a gasp, more coughs, then getting the breath back. */
function coughing(m, seed) {
  const shift = weight(m, seed, [6, 11], 5), look = looker(seed + 3, 0.22, [2, 5], 4), fits = []; let next = 0.5, n = 0;
  const clip = (P, t, body) => {
    while (next < t + 2) {
      const r = (k) => rnd(seed * 17 + n * 9.1 + k), coughs = [], gasps = [next]; let at = next + 0.62, size = 1; const sets = 2 + (r(1) < 0.4);
      for (let g = 0; g < sets; g++) {
        const c = 2 + floor(r(g + 2) * 3); for (let i = 0; i < c; i++) { coughs.push({ t: at, a: size * mix(0.75, 1, r(g * 7 + i + 5)) * (i ? 1 : 1.1) }); at += mix(0.32, 0.46, r(g * 5 + i + 30)); size *= 0.94; }
        if (g < sets - 1) { gasps.push(at + 0.02); at += 0.55; }
      }
      fits.push({ from: next, till: at, coughs, gasps }); next = at + mix(4.5, 7, r(60)); n++; if (fits.length > 2) fits.shift();
    }
    shift(P, t); look(P, t, body); let fold = 0, tired = 0, hand = 0, gasp = 0, inside = 0;
    const c = (lag) => { let v = 0; for (const f of fits) for (const k of f.coughs) v += k.a * (hit(t - k.t - lag) - 0.22 * bump((t - k.t - lag + 0.13) / 0.13)); return v; };
    for (const f of fits) {
      fold += during(t, f.from + 0.55, f.till + 0.25, 0.55, 0.42); hand += during(t, f.from + 0.02, f.till + 0.5, 1.5 * m.tempo, 1.15); tired += during(t, f.till - 0.2, f.till + 3.2, 0.8, 0.35); inside += during(t, f.from + 0.4, f.till, 2.2, 1.2);
      for (const g of f.gasps) gasp += bump((t - g) / 0.62);
    }
    const jolt = c(0), chest = c(0.018), head = c(0.045), k = 1 - 0.25 * m.old;
    P['pelvis.x'] += 0.1 * fold + 0.035 * jolt * k; P['spine_01.x'] += 0.05 * fold + 0.045 * jolt * k - 0.02 * gasp; P['spine_02.x'] += 0.08 * fold + 0.065 * chest * k - 0.05 * gasp; P['spine_03.x'] += 0.1 * fold + 0.07 * chest * k - 0.08 * gasp;
    P['neck_01.x'] += 0.05 * fold + 0.035 * head - 0.04 * gasp; P['head.x'] += 0.04 * fold + 0.065 * head - 0.1 * gasp; P['head.y'] += 0.07 * fold; P['spine_02.y'] += 0.03 * fold + 0.02 * chest;
    P.y -= m.tall * (0.016 * fold + 0.01 * jolt); P.z -= m.tall * (0.022 * fold + 0.006 * jolt);
    for (const s of 'lr') { P[s + '.shrug'] += 0.08 * chest + 0.1 * gasp + 0.06 * fold; P[s + '.fore'] += 0.1 * fold + 0.08 * chest; P[s + '.elbow'] += 0.1 * fold + 0.14 * c(0.05); P[s + '.flex'] += 0.1 * fold; P[s + '.curl'] += 0.2 * fold + 0.12 * c(0.06); }
    reach(P, 'r', 'fist', hand); P['r.curl'] += 0.85 * hand; P['r.thumb'] -= 0.7 * hand; P['r.out'] += 0.05 * hand; reach(P, 'l', 'belly', 0.97 * fold); P['l.spread'] += 0.15 * fold;
    P.cough = clamp(0.5 * inside + 0.6 * jolt); P.open = clamp(0.6 * gasp + 0.25 * tired); P.breathless = 0.45 * clamp(tired); P['gaze.y'] -= 0.2 * fold;
    const spent = clamp(inside); clip.hold = clamp(spent + gasp); clip.air = clamp(0.9 * gasp + 0.25 * spent - 0.35 * jolt); clip.rate = 16 + 14 * clamp(tired); clip.hard = 0.75 * clamp(tired);
  };
  return clip;
}

/** Short of breath, propped on the thighs ("tripod"): the arms carry the shoulders, so every breath lifts the chest. */
function tripod(m, seed) {
  const look = looker(seed + 3, 0.2, [2.5, 6], 3);
  const clip = (P, t, body) => {
    const pace = m.tempo * (1 - 0.15 * m.old), go = (lag, hz = 0.62, anti = 0) => spring(t - lag, hz * pace, 0.86, anti), hips = go(0.06, 0.6, 0.05), trunk = go(0.2), hands = go(0.1, 0.72), up = go(0.75, 0.55), j = body.mover.breath.v, late = body.mover.breath.late;
    look(P, t, body, up); clip.rate = mix(16, mix(30, 38, m.kid), clamp(trunk)); clip.hard = clamp(trunk);
    P.z -= 0.16 * m.leg * hips; P.y -= 0.075 * m.leg * hips - 0.006 * m.leg * late * up; P['pelvis.x'] += 0.56 * hips; P['spine_01.x'] += 0.1 * trunk; P['spine_02.x'] += (0.1 - 0.03 * j) * trunk; P['spine_03.x'] += (0.05 - 0.05 * j) * trunk;
    P['neck_01.x'] -= 0.1 * trunk + 0.2 * up + 0.03 * late * up; P['head.x'] += 0.14 * trunk - 0.42 * up - 0.06 * late * up; P['head.z'] += 0.03 * noise(t * 0.35, seed) * up; P['pelvis.z'] += 0.02 * noise(t * 0.2, seed + 1) * up; P['spine_02.y'] += 0.03 * noise(t * 0.17, seed + 2) * up;
    for (const s of 'lr') { P[s + 'foot.x'] *= 1.12; reach(P, s, 'knee', s === 'l' ? hands : go(0.2, 0.72)); P[s + '.shrug'] += 0.16 * trunk + 0.06 * j * up; P[s + '.fore'] += 0.1 * trunk; P[s + '.curl'] -= 0.05 * hands; P[s + '.thumb'] += 0.7 * hands; P[s + '.spread'] += 0.35 * hands; }
    P.breathless = clamp(0.35 + 0.65 * up) * clamp(trunk + 0.2); P.open = 0.12 * j * up; P.worry = 0.5 * clamp(trunk);
  };
  return clip;
}

/** The steps taught for a metered-dose inhaler: shake, breathe out, seal the lips, press and breathe in slowly, hold for ten seconds, breathe out. */
const PUFF = { look: 0.1, shake: 1.3, out: 2.7, up: 3.5, press: 4.9, full: 9, down: 9.8, release: 19, rest: 21.6, again: 24.5 };
function inhaler(m, seed) {
  const shift = weight(m, seed, [7, 12], 11), look = looker(seed + 3, 0.2, [2.5, 6], 10), K = PUFF;
  const clip = (P, t0, body) => {
    const t = t0 % K.again, w = (a, b, hz = 1, back) => during(t, a, b, hz * sqrt(m.tempo), back), before = t0 >= K.again ? 1 - spring(t - 0.1, 0.8) : 0;
    const see = w(K.look, K.up - 0.15, 0.9), mouth = w(K.up - 0.12, K.down, 1.05, 0.75), low = w(K.down + 0.05, K.again + 9, 0.7) + before, shake = ease((t - K.shake) * 5) * ease((K.out - 0.25 - t) * 5), sh = sin(TAU * 3.6 * (t - K.shake)) * shake;
    shift(P, t0); look(P, t0, body, 1 - clamp(see + mouth));
    reach(P, 'r', 'see', see); reach(P, 'r', 'puff', mouth); reach(P, 'r', 'carry', low); P['r.lift'] = 0.028 * m.f * sh; P['spine_03.y'] += 0.012 * sh;
    P['r.curl'] += 0.32; P['r.thumb'] = -0.35; P['r.point'] = -0.35 + 0.1 * w(K.press, K.press + 0.6, 3); clip.press = w(K.press, K.press + 0.7, 4, 2);
    P['head.x'] += 0.2 * see - 0.09 * mouth; P['head.y'] -= 0.12 * see; P['gaze.y'] -= 0.25 * see + 0.12 * mouth; P['gaze.x'] -= 0.1 * see; P['r.shrug'] += 0.05 * see + 0.07 * mouth; P['r.fore'] += 0.06 * see + 0.1 * mouth;
    const exhale = w(K.out, K.press - 0.1, 0.8, 1.2), full = clamp((t - K.press) / (K.full - K.press)), holding = t > K.press && t < K.release, letOut = clamp((t - K.release) / 2.6);
    const air = t < K.out || t > K.release + 2.6 ? 0.3 : t < K.press ? 0.3 * (1 - ease((t - K.out) / 1.5)) : holding ? ease(full) : 1 - ease(letOut) * 0.7; clip.air = air; clip.hold = ease((t - K.out) * 2) * (1 - ease((t - K.release - 2.4) * 2));
    const chest = t > K.press ? (holding ? ease(full) : 1 - ease(letOut)) : 0; P['spine_02.x'] += 0.05 * exhale; P['spine_03.x'] += 0.06 * exhale - 0.05 * chest; P['l.shrug'] -= 0.03 * exhale; for (const s of 'lr') P[s + '.shrug'] += 0.05 * chest;
    P.oh = 0.5 * mouth + 0.45 * during(t, K.release, K.release + 2.3, 1.5) + 0.3 * exhale * (1 - mouth); P.shut = 0.3 * clamp(mouth) + 0.5 * during(t, K.down + 0.1, K.release, 1.5); P.open = 0.25 * bump((t - K.up - 0.35) / 0.9) + 0.12 * exhale * (1 - mouth); P.brows = 0.25 * mouth; P.smile = 0.25 * during(t, K.rest, K.again, 0.8);
  };
  clip.prop = true; return clip;
}

/** Pain in the chest: the hand pressed over the breastbone, shoulders curled round it, small careful breaths, and waves that fold the body. */
function chestPain(m, seed) {
  const look = looker(seed + 3, 0.18, [2.5, 6], 4), shift = weight(m, seed, [7, 12], 6), waves = new Events(seed + 9, (n, r) => ({ v: [n % 2 ? 0 : mix(0.6, 1, r(1))], hold: n % 2 ? mix(2.6, 4.8, r(2)) : mix(1.3, 2.3, r(3)) }), 1.1);
  const clip = (P, t, body) => {
    waves.grow(t); shift(P, t); look(P, t, body); const go = (lag, hz = 0.9) => spring(t - lag, hz * m.tempo, 0.86, 0.03), r = go(0, 1.5), l = go(0.55, 0.8), on = go(0.15, 0.7), w = (lag) => waves.get(0, t, lag, 0.95, 0.8), p = w(0), shake = 0.012 * p * (noise(t * 9, seed) + noise(t * 13, seed + 1));
    reach(P, 'r', 'heart', r); reach(P, 'l', 'across', 0.97 * l); P['r.curl'] += (0.32 + 0.4 * p) * r; P['r.thumb'] += 0.3 * r; P['l.curl'] += 0.06 * p - 0.1 * l;
    P['pelvis.x'] += 0.05 * on + 0.08 * w(0.04); P['spine_01.x'] += 0.04 * on + 0.06 * w(0.02); P['spine_02.x'] += 0.07 * on + 0.1 * p + shake; P['spine_03.x'] += 0.1 * on + 0.1 * w(0.03); P['neck_01.x'] += 0.02 * on + 0.06 * w(0.1); P['head.x'] += 0.07 * on + 0.13 * w(0.14) + shake; P['head.z'] -= 0.05 * on + 0.04 * w(0.16); P['spine_02.z'] -= 0.04 * on + 0.02 * p; P['spine_03.y'] += 0.05 * on;
    for (const s of 'lr') { P[s + '.shrug'] += 0.07 * on + 0.07 * w(0.02); P[s + '.fore'] += 0.16 * on + 0.06 * p; }
    P.y -= m.tall * (0.008 * on + 0.014 * w(0.06)); P.z -= 0.012 * m.tall * w(0.05); P.worry = 0.8 * clamp(on); P.cough = 0.42 * clamp(w(0.02)); P.squint = 0.6 * clamp(w(0.02)); P.breathless = 0.3 * clamp(on); P['gaze.y'] -= 0.14 * on;
    clip.rate = 24; clip.hard = 0.35 * clamp(on);
  };
  return clip;
}

export const MOTIONS = {
  stand: { group: 'Everyday', label: 'Standing', make: stand }, walk: { group: 'Everyday', label: 'Walking', make: walk }, turn: { group: 'Everyday', label: 'Turning', make: turn },
  look: { group: 'Everyday', label: 'Looking around', make: lookAround }, talk: { group: 'Everyday', label: 'Talking', make: talk },
  sit: { group: 'Everyday', label: 'Sitting down', make: sit }, updown: { group: 'Everyday', label: 'Sitting down and standing up', make: upAndDown },
  cross: { group: 'Waiting', label: 'Arms crossed', make: crossed }, clasp: { group: 'Waiting', label: 'Hands folded', make: clasped }, hip: { group: 'Waiting', label: 'Hand on hip', make: onHip }, restless: { group: 'Waiting', label: 'Restless', make: restless },
  cough: { group: 'Medical', label: 'Coughing fit', make: coughing }, tripod: { group: 'Medical', label: 'Breathless, leaning forward', make: tripod }, inhaler: { group: 'Medical', label: 'Using an inhaler', make: inhaler }, chest: { group: 'Medical', label: 'Holding the chest', make: chestPain },
};

/* ---------- from numbers to bones ---------- */
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), vec = () => new THREE.Vector3(), quat = () => new THREE.Quaternion();
const A = vec(), B = vec(), C = vec(), D = vec(), q1 = quat(), q2 = quat(), q3 = quat(), E = new THREE.Euler(), M = new THREE.Matrix4(), SIDES = [['l', 1], ['r', -1]];
/** Rotation whose frame has `dir` along it and `hinge` (made square to dir) across it. */
const frame = (dir, hinge, out) => { const a = A.copy(dir).normalize(), b = B.copy(hinge).addScaledVector(a, -hinge.dot(a)).normalize(); return out.setFromRotationMatrix(M.makeBasis(a, b, C.crossVectors(a, b))); };

export class Mover {
  constructor(body) { this.body = body; this.out = {}; this.next = {}; this.left = CHANNELS.map(() => 0); this.fast = CHANNELS.map(() => 0); this.t = 0; this.seed = 1; this.name = null; this.phase = 0; this.speed = 0; this.breath = { v: 0, late: 0, hard: 0 }; this.global = body.bones.map(() => ({ q: quat(), p: vec() })); }

  /** Measure the limbs after the body changed shape. */
  measure() {
    const b = this.body, J = (n) => new THREE.Vector3(...b.joint(n)); this.m = manner(b); this.limb = {};
    for (const [s] of SIDES) {
      const hip = J('thigh_' + s), knee = J('calf_' + s), ankle = J('foot_' + s), sh = J('upperarm_' + s), el = J('lowerarm_' + s), wr = J('hand_' + s), ix = J('index_01_' + s), pk = J('pinky_01_' + s);
      const L = this.limb[s] = { thigh: knee.clone().sub(hip), shin: ankle.clone().sub(knee), upper: el.clone().sub(sh), fore: wr.clone().sub(el), ankle: ankle.y - b.low, ball: J('ball_' + s).sub(ankle), heel: 0.045 * b.size };
      L.bend = vec().crossVectors(L.upper, L.fore).normalize(); L.flexed = L.upper.angleTo(L.fore);
      L.back = vec().crossVectors(ix.clone().sub(wr), pk.clone().sub(wr)).normalize().multiplyScalar(s === 'l' ? 1 : -1); // out of the back of the hand
      L.point = J('middle_01_' + s).sub(wr); L.palm = L.point.clone().multiplyScalar(0.9).addScaledVector(L.back, -0.017 * b.size); L.point.normalize(); L.radial = vec().crossVectors(L.point, L.back).multiplyScalar(s === 'l' ? 1 : -1).normalize(); // towards the thumb
      L.handRest = frame(L.point, L.back, quat()).invert(); L.upperRest = frame(L.upper, L.bend, quat()).invert(); L.foreRest = frame(L.fore, L.bend, quat()).invert();
      L.grip = vec().crossVectors(ix.add(pk).multiplyScalar(0.5).sub(wr), L.back).negate().normalize();
      L.fingers = ['index', 'middle', 'ring', 'pinky', 'thumb'].map((f, i) => [1, 2, 3].map((k) => {
        const a = b.B[`${f}_0${k}_${s}`], from = J(`${f}_0${min(k, 2)}_${s}`), to = J(`${f}_0${min(k, 2) + 1}_${s}`);
        return { bone: a, i, k, along: to.sub(from).clone().normalize(), axis: vec().crossVectors(to, L.back).negate().normalize(), much: i === 4 ? [0.1, 0.35, 0.45][k - 1] : [0.7, 1.15, 0.6][k - 1] * [0.62, 0.86, 1.02, 1.16][i] };
      })).flat();
      const middle = L.fingers[3].along; for (const f of L.fingers) if (f.k === 1 && f.i < 4) f.splay = Math.atan2(vec().crossVectors(f.along, middle).dot(L.back), f.along.dot(middle)); // how far it stands off the middle finger
      const d = L.fingers[12].along, aim = (a, r, p) => vec().addScaledVector(L.point, a).addScaledVector(L.radial, r).addScaledVector(L.back, p).normalize(); L.thumb = [quat().setFromUnitVectors(d, aim(0.5, 0.06, -0.85)), quat().setFromUnitVectors(d, aim(0.87, 0.36, -0.34)), quat()]; // across the palm, resting, stretched out
      L.thighRest = frame(L.thigh, X, quat()).invert(); L.shinRest = frame(L.shin, X, quat()).invert();
    }
    // Sitting: the hips come to rest on a seat at knee height, one thigh's length behind the feet.
    const hip = J('thigh_l'), f = b.size, glute = b.prims.find((p) => p.tag === 'glute'), seat = (this.limb.l.ankle + this.limb.l.shin.length() - 0.03 * f) * b.sy, above = (hip.y - min(glute.a[1] - glute.ra, glute.b[1] - glute.rb)) * 0.86;
    this.m.sit = { seat, y: seat + (above - hip.y + b.low) * b.sy, z: -(this.limb.l.thigh.length() * 0.97) * b.sx, front: -0.1 * f * b.sx, deep: 0.46 * f * b.sx, w: (0.23 + 0.06 * clamp(this.m.heavy)) * f * b.sx };
    this.#spots();
  }

  /** Swing the elbow, and lift the hand if need be, until the forearm clears the trunk with room for cloth. Changes the spot; returns the arm it found. */
  #clear(S, left, solid, room) {
    const b = this.body, f = b.size, L = this.limb[left ? 'l' : 'r'], fore = b.prims.find((p) => p.tag === 'fore'), u = this.#vec(left ? 'upperarm_l' : 'upperarm_r'); u.z += 0.03 * f; u.x *= 0.96;
    const turn = frame(S.f, S.n, quat()).multiply(L.handRest), palm = L.palm.clone().applyQuaternion(turn), a = L.upper.length(), c = L.fore.length(); let best = null;
    for (let lift = 0; lift < 8; lift++) {
      const w = S.p.clone().addScaledVector(S.n, lift * 0.012 * f).sub(palm), to = w.clone().sub(u), d = min(to.length(), (a + c) * 0.985); to.normalize(); w.copy(u).addScaledVector(to, d);
      const x = (a * a - c * c + d * d) / (2 * d), y = sqrt(max(0, a * a - x * x)), pole = S.pole.clone().addScaledVector(to, -S.pole.dot(to)).normalize();
      for (let i = -14; i <= 14; i++) {
        const dir = pole.clone().applyAxisAngle(to, i * 0.13), e = u.clone().addScaledVector(to, x).addScaledVector(dir, y); let bad = 0;
        for (const t of [0.05, 0.3, 0.55, 0.8, 1]) { const q = e.clone().lerp(w, t); bad += max(0, room + mix(fore.ra, fore.rb, t) - solid(q.x, q.y, q.z)) ** 2; }
        const cost = bad / (f * f) * 4000 + (i * 0.13) ** 2 * 0.5 + lift * 0.12 + max(0, dir.y) * 3; if (!best || cost < best.cost) best = { cost, e, w, u, dir, lift };
      }
    }
    S.pole = best.dir; S.p.addScaledVector(S.n, best.lift * 0.012 * f); return best;
  }
  /** Arms crossed as people do it: the right forearm lies on the belly with its hand on the left upper arm, and the left
   *  forearm folds over it with the hand tucked in under the right arm. Elbows and forearms are nudged until all of it fits this body. */
  #fold(S, trunk, v) {
    const b = this.body, f = b.size, of = (t) => b.prims.find((p) => p.tag === t), arm = of('arm'), fl = of('fore'), cap = (a, c, ra, rb) => ({ a: a.toArray(), b: c.toArray(), ra, rb, k: 0.004 });
    const solve = (side, k, solid, target, start, gap) => {
      const L = this.limb[side], a = L.upper.length(), c = L.fore.length(), hand = 0.075 * f, u = this.#vec('upperarm_' + side); u.x *= 0.9; u.z += 0.045 * f; // the shoulders come forward
      const at = ([out, fwd, yaw, up]) => { // elbow out and forward, forearm turned away from the body and raised
        const e = v(k * sin(out), -cos(out) * cos(fwd), cos(out) * sin(fwd)).multiplyScalar(a).add(u), d = v(-k * cos(yaw) * cos(up), sin(up), sin(yaw) * cos(up)); return { u, e, d, w: e.clone().addScaledVector(d, c) };
      };
      const cost = (x) => {
        const { e, d, w } = at(x); let sum = 0;
        for (const t of [0.1, 0.35, 0.6, 0.85, 1.1]) { const q = e.clone().lerp(w, t), off = (solid(q.x, q.y, q.z) - gap - mix(fl.ra, fl.rb, min(1, t))) / f; sum += off < 0 ? 5000 * off * off : 60 * off * off; }
        for (const t of [0.5, 0.95]) { const q = u.clone().lerp(e, t), off = (trunk(q.x, q.y, q.z) + 0.012 * f - mix(arm.ra, arm.rb, t)) / f; if (off < 0) sum += 900 * off * off; }
        sum += 160 * w.clone().addScaledVector(d, hand).distanceToSquared(target) / (f * f); start.forEach((s0, i) => { sum += 0.35 * (x[i] - s0) ** 2; }); return sum + 20 * max(0, -0.6 - x[0]) + 20 * max(0, x[0] - 0.7);
      };
      let x = start.slice(), now = cost(x);
      for (let h = 0.24; h > 0.012; h *= 0.6) for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) for (const q of [h, -h]) { const y = x.slice(); y[i] += q; const n = cost(y); if (n < now) { x = y; now = n; } }
      return at(x);
    };
    const place = (name, side, A, n, along) => { // a spot whose solved arm is exactly the one found here
      const L = this.limb[side]; n.normalize(); const turn = frame(along, n, quat()).multiply(L.handRest), s0 = this.#vec('upperarm_' + side); let pole = A.e.clone().sub(A.u); const to = A.w.clone().sub(A.u).normalize(); pole.addScaledVector(to, -pole.dot(to)).normalize();
      S[name] = { bone: 'spine_03', p: A.w.clone().sub(A.u).add(s0).lerp(A.w, 0.5).add(L.palm.clone().applyQuaternion(turn)), n, f: along.normalize(), pole, own: true };
    };
    const sh = this.#vec('upperarm_l'), thick = b.thick || 0, snug = (thick + 0.003 - 0.018 * this.m.heavy) * f, sleeves = max(0, thick - 0.018) * 1.2 * f, R = solve('r', -1, trunk, v(sh.x * 0.95, sh.y - 0.07 * f, sh.z + 0.165 * f), [-0.2, 0.6, 0, 0.5], snug);
    const right = makeSdf([cap(R.e, R.w.clone().addScaledVector(R.d, 0.08 * f), fl.ra, fl.rb * 0.95)]), both = (x, y, z) => min(trunk(x, y, z) - snug, right(x, y, z) + 0.006 * f - sleeves);
    const Lf = solve('l', 1, both, v(-sh.x * 0.85, sh.y - 0.2 * f, sh.z + 0.12 * f), [-0.08, 0.6, 0.1, 0.1], 0);
    const axis = Lf.e.clone().sub(Lf.u).normalize(), out = v(0.25, 0.1, 1); out.addScaledVector(axis, -axis.dot(out)).normalize();
    place('bicep', 'r', R, out, R.d.clone().add(v(0.35, 0.12, -0.12))); place('ribs', 'l', Lf, v(-0.5, 0.1, 0.85), Lf.d.clone().add(v(-0.1, 0, -0.62)));
  }

  /** The chair, sized to the sitter: the seat is as high as the knees. */
  #chair() {
    const s = this.m.sit, on = !!this.clip.seat; this.box = on ? { x: s.w, z0: s.front - s.deep, z1: s.front, y: s.seat, f: this.m.f } : null; this.body.colliders.box = on && this.clip.low > 0.6 ? this.box : null;
  }
  #vec(n) { return new THREE.Vector3(...this.body.joint(n)); }

  /** Places hands go to, found on this body's own surface, so they fit any build. Written for the right hand; the left one mirrors them. */
  #spots() {
    const b = this.body, f = b.size, J = (n) => b.joint(n), v = (x, y, z) => new THREE.Vector3(x, y, z), trunk = makeSdf(b.prims.filter((p) => ['chest', 'shoulder', 'bust', 'belly', 'pelvis', 'glute'].includes(p.tag)));
    const on = (from, dir) => { dir = dir.clone().normalize(); const p = from.clone().addScaledVector(dir, 0.6); for (let i = 0; i < 60; i++) { const e = trunk(p.x, p.y, p.z); if (e < 0.0008) break; p.addScaledVector(dir, -e * 0.8); } return p; }; // from outside onto the surface
    const face = b.mesh.geometry.attributes.position.array, base = b.base;
    if (this.lips === undefined) {
      const near = (y) => { let best = 0, d = 9; for (let i = 0; i < b.skinCount; i++) if (base[i * 3 + 2] > 0.09) { const e = hypot(base[i * 3], base[i * 3 + 1] - y); if (e < d) { d = e; best = i; } } return best; };
      this.lips = near(1.486); this.noseTip = near(1.522);
    }
    const at = (i) => v(face[i * 3], face[i * 3 + 1], face[i * 3 + 2]), lips = at(this.lips), nose = at(this.noseTip), y = (a, c, t) => mix(J(a)[1], J(c)[1], t), S = this.spots = {}, front = v(0, 0, 1), R = this.limb.r;
    const add = (name, bone, p, n, along, more = {}) => { n = n.clone().normalize(); S[name] = { bone, p: p.clone().addScaledVector(n, more.pad ?? 0.018 * f), n, f: along.clone().normalize(), pole: v(-0.5, -0.8, -0.35), ...more }; };
    const chestY = y('spine_03', 'clavicle_l', 0.52), lowY = y('pelvis', 'spine_01', -0.2), beltY = y('spine_01', 'spine_02', 0.4), low = v(-0.75, -0.55, -0.3);
    add('heart', 'spine_03', on(v(0.022 * f, chestY, 0), front).add(v(0, 0, this.body.veil ? 0.024 * f : 0)), v(0.05, 0.12, 1), v(0.9, 0.42, 0)); add('belly', 'spine_01', on(v(-0.03 * f, beltY, 0), front), front, v(0.98, 0.16, 0)); add('across', 'spine_01', on(v(-0.035 * f, y('spine_02', 'spine_03', 0.2), 0), front), front, v(0.97, 0.22, 0));
    add('low', 'pelvis', on(v(0.005 * f, lowY, 0), front), front, v(0.5, -0.86, 0.1), { pole: low, pad: 0.018 * f }); add('over', 'pelvis', on(v(0.004 * f, lowY + 0.012 * f, 0), front), v(-0.12, 0, 1), v(0.62, -0.78, -0.05), { pole: low, pad: 0.05 * f });
    add('hip', 'pelvis', on(v(0, y('pelvis', 'spine_01', 0.75), 0.02 * f), v(-1, 0, 0.12)), v(-1, 0.1, 0.1), v(0.1, -0.5, 0.85), { pole: v(-0.85, -0.1, -0.5) });
    this.#fold(S, trunk, v);
    for (const n of ['heart', 'belly', 'across', 'low', 'over']) this.#clear(S[n], false, trunk, (n === 'over' ? 0.04 : 0.024) * f);
    const leg = b.prims.find((p) => p.tag === 'thigh'), k = 0.74; add('knee', 'thigh_r', v(-mix(leg.a[0], leg.b[0], k), mix(leg.a[1], leg.b[1], k), mix(leg.a[2], leg.b[2], k) + mix(leg.ra, leg.rb, k)), v(-0.12, 0, 1), v(0.42, -0.9, 0), { pole: v(-0.8, 0.25, -0.3), pad: 0.034 * f });
    add('lap', 'thigh_r', v(-mix(leg.a[0], leg.b[0], 0.62), mix(leg.a[1], leg.b[1], 0.62), mix(leg.a[2], leg.b[2], 0.62) + mix(leg.ra, leg.rb, 0.62)), v(-0.1, 0, 1), v(0.2, -0.97, 0), { pole: v(-0.75, -0.6, -0.4), pad: 0.03 * f });
    // near the face: the hand comes with its thumb side towards it
    const thumbFirst = (x, up) => { const r = v(0, 0, -1), al = v(x, up, 0).normalize(); return [vec().crossVectors(al, r), al]; }, [fn, ff] = thumbFirst(0.62, 0.78), [pn, pf] = thumbFirst(0.34, 0.94);
    add('fist', 'head', lips.clone().add(v(0, -0.006 * f, 0.016 * f)), fn, ff, { pad: 0, pole: v(-0.6, -0.8, 0.15), anchor: R.point.clone().multiplyScalar(0.085 * f).addScaledVector(R.radial, 0.03 * f).addScaledVector(R.back, -0.018 * f) });
    add('nose', 'head', nose.clone().add(v(-0.004 * f, -0.008 * f, 0.004 * f)), v(-0.75, 0.35, 0.55), v(0.45, 0.85, -0.28), { pad: 0, pole: v(-0.6, -0.8, 0.1), anchor: R.point.clone().multiplyScalar(0.15 * f).addScaledVector(R.radial, 0.026 * f).addScaledVector(R.back, -0.035 * f) });
    const neck = b.prims.find((p) => p.tag === 'neck'); add('nape', 'neck_01', v(-0.02 * f, mix(neck.a[1], neck.b[1], 0.45), neck.a[2] - neck.ra), v(-0.35, 0.1, -1), v(0.85, -0.35, -0.35), { pole: v(-0.9, 0.45, 0.5), pad: 0.01 * f });
    // the inhaler: `anchor` is its mouthpiece, so the mouthpiece lands on the lips
    this.grip = { at: R.point.clone().multiplyScalar(0.088 * f).addScaledVector(R.radial, 0.034 * f).addScaledVector(R.back, -0.046 * f), turn: frame(pf, pn, quat()).multiply(R.handRest).invert() };
    const anchor = v(0, -0.03, -0.047).divide(v(b.sx, b.sy, b.sx)).applyQuaternion(this.grip.turn).add(this.grip.at), ahead = on(v(0, chestY, 0), front).z;
    add('puff', 'head', lips.clone().add(v(0, 0, -0.006 * f)), pn, pf, { pad: 0, anchor, pole: v(-0.65, -0.75, 0.1) });
    add('see', 'spine_03', v(-0.03 * f, chestY + 0.01 * f, ahead + 0.2 * f), fn, ff, { pad: 0, anchor, pole: v(-0.5, -0.85, -0.1) });
    add('carry', 'spine_01', v(-0.13 * f, beltY, on(v(-0.1 * f, beltY, 0), front).z + 0.1 * f), v(-0.85, 0.3, 0.45), v(0.3, 0.1, 0.95), { pad: 0, anchor, pole: v(-0.6, -0.8, -0.4) });
  }

  /** How high the hips (metres above standing height) can be for this foot before the leg is out of length. */
  reach(P, s, yaw = 0, z = P.z || 0) {
    const b = this.body, L = this.limb[s], hip = b.joint('thigh_' + s), k = s === 'l' ? 1 : -1, pitch = P[s + 'foot.pitch'] || 0, a = this.#ankle(L, pitch, D);
    const dx = P[s + 'foot.x'] - k * hip[0] * cos(yaw) * 1 * b.sx, dz = P[s + 'foot.z'] + a.z * b.sx - (hip[2] * b.sx - k * hip[0] * b.sx * sin(yaw)) - z + b.joint('foot_' + s)[2] * b.sx, len = 0.985 * (L.thigh.length() + L.shin.length()) * b.sy;
    return P[s + 'foot.y'] + a.y * b.sy + sqrt(max(0.01, len * len - dx * dx - dz * dz)) - (hip[1] - b.low) * b.sy;
  }
  /** Ankle above a foot that rolls over its heel (toes up, pitch > 0) or its ball (heel up), from where the ankle is when flat. */
  #ankle(L, pitch, out) { const py = -L.ankle, pz = pitch > 0 ? -L.heel : L.ball.z, c = cos(-pitch), s = sin(-pitch); return out.set(0, L.ankle + py - (py * c - pz * s), pz - (py * s + pz * c)); }

  /** Begin a movement. `fresh` forgets what came before (for test sheets). */
  play(name, fresh = false) {
    const had = this.name && !fresh; if (fresh) this.next_ = null; this.ghost = had && this.aims ? { l: this.aims.l, r: this.aims.r } : null; this.name = name; this.t = 0; this.seed = fresh ? 1 : this.seed + 1; if (!this.m || fresh) this.measure();
    if (fresh) { this.phase = 0; this.breath.v = this.breath.late = 0; this.body.blinkAt = 2; }
    const low = had && this.clip.low > 0.6, on = this.clip?.on; this.clip = (name === 'rise' ? rise : MOTIONS[name].make)(this.m, this.seed, this.clip); this.age = 0; this.t = this.clip.start || 0; if (low && name !== 'rise' && this.clip.seat) { this.t = 4; this.clip.low = 1; this.clip.was = { ...on }; } /* already on the chair */ this.shape = this.m; this.join = had; this.steps = null; if (!had) { this.left.fill(0); this.fast.fill(0); }
  }

  /** Breathing in takes about 2/5 of a breath; slow breathing also pauses before the next one. */
  #breathe(dt, rate, hard) {
    rate = max(rate, this.clip?.rate || 0); hard = max(hard, this.clip?.hard || 0); this.phase += dt * rate / 60; const p = this.phase % 1, pause = 0.14 * clamp(1 - rate / 30), into = 0.4 - pause / 2, depth = rate === 0 ? 0 : 0.35 + min(1, rate / 30) * 0.65;
    const c = this.clip || {}, v = p < into ? (1 - cos(PI * p / into)) / 2 : p < 1 - pause ? ((1 + cos(PI * (p - into) / (1 - pause - into))) / 2) ** 1.35 : 0, b = this.breath;
    b.v = mix(v * depth, c.air || 0, clamp(c.hold || 0)); b.late += (b.v - b.late) * 0.12; b.hard += (hard - b.hard) * 0.03;
  }

  /** One step of dt seconds. Returns the breath, 0 to 1. */
  tick(dt, name, { rate = 14, hard = 0 } = {}) {
    if (name !== this.asked) { // someone sitting stands up first
      this.asked = name; if (this.name && this.clip.low > 0.02 && !['sit', 'updown'].includes(name)) { this.next_ = name; if (this.name !== 'rise') this.play('rise'); } else if (name !== this.name) { this.next_ = null; this.play(name); }
    }
    if (this.next_ && this.clip.done) { const n = this.next_; this.next_ = null; this.play(n); }
    if (this.stale) { this.measure(); this.stale = false; if (this.clip && !this.shape) this.play(this.name); }
    const { out, next, left, fast, m } = this; this.#breathe(dt, rate, hard); this.t += dt; this.age += dt;
    if (this.shape !== m) { Object.assign(this.shape, m); this.m = this.shape; } // clips keep reading the same object
    rest(next, this.m, this.breath); this.clip(next, this.t, this.body); this.speed = this.clip.speed || 0;
    if (this.join) { // keep going from exactly where the body was, at the speed it had
      CHANNELS.forEach((c, i) => { left[i] = this.seen[i] - next[c]; fast[i] = clamp(this.rush[i], -6, 6); });
      const gone = SIDES.map(([s]) => ({ s, from: FOOT.map((c) => out[`${s}foot.${c}`]), far: hypot(out[s + 'foot.x'] - next[s + 'foot.x'], out[s + 'foot.z'] - next[s + 'foot.z']) + abs(out[s + 'foot.yaw'] - next[s + 'foot.yaw']) * 0.15 + out[s + 'foot.y'] * 4 + abs(out[s + 'foot.pitch']) * 0.3 })).sort((a, b) => b.far - a.far);
      let at = 0; const d = 0.44 / m.tempo; this.steps = gone.map((g) => { const r = { ...g, at, d, up: g.far > 0.02 ? min(0.05, 0.02 + g.far * 0.1) * m.f : 0 }; if (r.up) at += d * 0.82; return r; }); this.join = false; this.joined = 0;
    }
    this.seen ||= CHANNELS.map(() => 0); this.rush ||= CHANNELS.map(() => 0);
    CHANNELS.forEach((c, i) => {
      const y = 1.386 / HALF[i], j = fast[i] + left[i] * y, e = exp(-y * dt); left[i] = e * (left[i] + j * dt); fast[i] = e * (fast[i] - j * y * dt);
      const v = next[c] + left[i]; this.rush[i] = (v - this.seen[i]) / dt; this.seen[i] = v; out[c] = v;
    });
    for (const c of FEET) out[c] = next[c];
    out.reach = next.reach; out['r.lift'] = next['r.lift'];
    if (this.steps) { // feet never slide to a new place, they step there, one at a time, and the hips move over the other foot
      this.joined += dt; let busy = false;
      for (const g of this.steps) {
        const x = (this.joined - g.at) / g.d, u = ease(x), k = g.s === 'l' ? 1 : -1; if (x < 1) busy = true; else continue;
        FOOT.forEach((c, i) => { const n = `${g.s}foot.${c}`; out[n] = mix(g.from[i], next[n], c === 'y' || c === 'pitch' ? ease(x * 1.6) : u); });
        out[g.s + 'foot.y'] += g.up * bump(x); out[g.s + 'foot.pitch'] -= g.up * 7 * bump(x * 1.3); out[g.s + 'foot.toe'] += g.up * 3 * bump(x * 1.3); if (g.up) out.x -= k * 0.022 * m.tall / 1.65 * bump(x * 0.7 + 0.25);
      }
      if (!busy) this.steps = null;
    }
    this.solve(out); this.#chair(); this.held?.show(!!this.clip.prop, dt, this.clip.press || 0, this); return this.breath.v;
  }

  /** Set the bones from the numbers. */
  solve(P) {
    const b = this.body, G = this.global, { B: I, bones, root, joints: J } = b, set = (name) => { // world rotation and place of a bone, inside the root
      const i = typeof name === 'number' ? name : I[name], p = b.info.bones[i].parent, g = G[i], h = G[p]; if (p < 0) { g.q.copy(bones[i].quaternion); g.p.copy(bones[i].position); return g; }
      g.q.multiplyQuaternions(h.q, bones[i].quaternion); g.p.copy(bones[i].position).applyQuaternion(h.q).add(h.p); return g;
    };
    this.#gather(P); root.rotation.set(0, P.yaw, 0); bones[0].quaternion.identity(); set(0);
    for (const n of TRUNK) if (n === 'pelvis' || n.startsWith('spine')) { bones[I[n]].rotation.set(P[n + '.x'], P[n + '.y'], P[n + '.z'], 'YXZ'); set(n); }

    // Hips as high as the feet allow, so the standing leg is straight but never stretched.
    let top = Infinity; const tight = []; root.position.set(P.x, 0, P.z); q1.setFromAxisAngle(Y, -P.yaw);
    for (const [s] of SIDES) {
      const L = this.limb[s], hip = set('thigh_' + s).p, a = this.#ankle(L, P[s + 'foot.pitch'], vec()); L.hip = hip;
      const yaw = P[s + 'foot.yaw'], back = J[I['foot_' + s]][2]; // feet are placed by the spot under the ankle, plus the ankle's own setback
      L.to = new THREE.Vector3(P[s + 'foot.x'] + (a.z * sin(yaw)) * b.sx - P.x, P[s + 'foot.y'] + a.y * b.sy, P[s + 'foot.z'] + (a.z * cos(yaw) + back) * b.sx - P.z).applyQuaternion(q1); L.to.x /= b.sx; L.to.z /= b.sx; L.to.y = L.to.y / b.sy + b.low;
      const len = 0.992 * (L.thigh.length() + L.shin.length()), dx = L.to.x - hip.x, dz = L.to.z - hip.z; tight.push(L.to.y + sqrt(max(0.01, len * len - dx * dx - dz * dz)) - hip.y);
    }
    const e = 0.004, [h0, h1] = tight; top = (h0 + h1 - sqrt((h0 - h1) ** 2 + e * e)) / 2; // the lower of the two, without a kink
    const want = P.y / b.sy, d = top - want; const lift = (top + want - sqrt(d * d + e * e)) / 2;
    root.position.y = (lift - b.low) * b.sy;
    for (const [s] of SIDES) { const L = this.limb[s]; L.to.y -= lift; this.#leg(s, L, P); }

    for (const n of ['neck_01', 'head']) { bones[I[n]].rotation.set(P[n + '.x'], P[n + '.y'], P[n + '.z'], 'YXZ'); set(n); }

    // Arms hang from the shoulders by their own weight: they take the turn of the chest but only some of its lean.
    for (const [s, k] of SIDES) {
      const L = this.limb[s], c = bones[I['clavicle_' + s]]; c.rotation.set(0, -k * P[s + '.fore'], k * P[s + '.shrug']); const g = set('clavicle_' + s);
      A.set(0, 0, 1).applyQuaternion(g.q); q1.setFromAxisAngle(Y, Math.atan2(A.x, A.z)); q1.slerp(g.q, 0.2); // hanging frame
      const up = bones[I['upperarm_' + s]]; q2.setFromEuler(E.set(-P[s + '.flex'], 0, k * (P[s + '.out'] - 0.5), 'XYZ')); q1.multiply(q2).multiply(q3.setFromAxisAngle(A.copy(L.upper).normalize(), -k * P[s + '.twist']));
      up.quaternion.copy(q2.copy(g.q).invert().multiply(q1)); set('upperarm_' + s);
      bones[I['lowerarm_' + s]].quaternion.setFromAxisAngle(L.bend, P[s + '.elbow'] - L.flexed).multiply(q3.setFromAxisAngle(A.copy(L.fore).normalize(), k * P[s + '.turn'])); set('lowerarm_' + s);
      bones[I['hand_' + s]].quaternion.setFromAxisAngle(L.grip, P[s + '.wrist']).multiply(q3.setFromAxisAngle(L.back, k * P[s + '.side'])); set('hand_' + s);
      if (this.aims[s].length) this.#hand(s, k, L, set);
      const spread = P[s + '.spread'], th = clamp(P[s + '.thumb'], -1, 1), curl = P[s + '.curl'];
      for (const f of L.fingers) {
        const own = f.i === 0 ? curl - P[s + '.point'] * 0.8 : f.i === 4 ? 0.25 + curl * 0.5 : curl, o = bones[f.bone].quaternion.setFromAxisAngle(f.axis, f.much * max(-0.15, own));
        if (f.splay !== undefined) o.premultiply(q3.setFromAxisAngle(L.back, f.splay * (1 - spread))); // fingers rest side by side, not fanned out
        if (f.i === 4 && f.k === 1) o.premultiply(th < 0 ? q3.copy(L.thumb[1]).slerp(L.thumb[0], -th) : q3.copy(L.thumb[1]).slerp(L.thumb[2], th));
      }
    }
  }

  /** Where the hands are going, with what is left of the last movement fading out. */
  #gather(P) {
    const R = P.reach; this.aims = { l: [...R.l], r: [...R.r] }; this.lifted = P['r.lift'];
    if (this.ghost) { const g = 1 - ease((this.age - 0.02) / 0.6); if (g <= 0) this.ghost = null; else for (const s of 'lr') for (const [n, w] of [...this.ghost[s]].reverse()) {
      const same = this.aims[s].findIndex((a) => a[0] === n); if (same < 0) this.aims[s].unshift([n, w * g]); else if (this.aims[s][same][1] < w * g) this.aims[s][same] = [n, w * g]; // still on its way to the same place
    } }
  }

  /** Bring a hand to its spot. Only the finished pose is solved; the arm then swings there joint by joint, the elbow bending
   *  a little ahead, so the hand comes forward first and then in, like a real one, and never cuts through the body. */
  #hand(s, k, L, set) {
    const b = this.body, { B: I, bones, joints: J } = b, G = this.global, f = b.size, shoulder = G[I['upperarm_' + s]].p, flip = (v, o, m) => { o.copy(v); if (m) o.x = -o.x; return o; };
    const turn = quat(), n1 = vec(), f1 = vec(), p1 = vec(), pole = vec(), to = vec(), now = [G[I['upperarm_' + s]].q.clone(), bones[I['lowerarm_' + s]].quaternion, bones[I['hand_' + s]].quaternion];
    for (const [name, w] of this.aims[s]) {
      const S = this.spots[name], m = s === 'l' && !S.own, i = I[m ? S.bone.replace(/_r$/, '_l') : S.bone], g = G[i]; if (w < 1e-4) continue;
      frame(flip(S.f, f1, m).applyQuaternion(g.q), flip(S.n, n1, m).applyQuaternion(g.q), turn).multiply(L.handRest);
      flip(S.p, p1, m).addScaledVector(flip(S.n, n1, m), S.bone.startsWith('spine') ? 0.01 * f * this.breath.v : 0); p1.x -= J[i][0]; p1.y -= J[i][1]; p1.z -= J[i][2]; p1.applyQuaternion(g.q).add(g.p);
      to.copy(p1).sub((S.anchor ? flip(S.anchor, D, m) : D.copy(L.palm)).applyQuaternion(turn)).sub(shoulder); to.y += s === 'r' ? this.lifted : 0; flip(S.pole, pole, m).applyQuaternion(G[I.spine_03].q); // where the elbow points
      const a = L.upper.length(), c = L.fore.length(), far = (a + c) * 0.995, soft = 0.03 * f; let d = to.length(); to.divideScalar(d || 1); if (d > far - soft) d = far - soft * exp(-(d - far + soft) / soft);
      pole.addScaledVector(to, -pole.dot(to)).normalize(); const x = (a * a - c * c + d * d) / (2 * d), y = sqrt(max(0, a * a - x * x)), elbow = to.clone().multiplyScalar(x).addScaledVector(pole, y), low = to.clone().multiplyScalar(d).sub(elbow), hinge = vec().crossVectors(elbow, low).normalize();
      const upper = frame(elbow, hinge, quat()).multiply(L.upperRest), fore = frame(low, hinge, quat()).multiply(L.foreRest); q1.copy(fore).invert().multiply(turn); // what the hand has to turn in all; the forearm takes most of the roll
      A.copy(L.fore).normalize(); let roll = 2 * Math.atan2(q1.x * A.x + q1.y * A.y + q1.z * A.z, q1.w); roll -= TAU * Math.round((roll - k * 0.2) / TAU); fore.multiply(q3.setFromAxisAngle(A, 0.7 * clamp(roll, -2.4, 2.4)));
      const hand = fore.clone().invert().multiply(turn).normalize(); if (hand.w < 0) hand.set(-hand.x, -hand.y, -hand.z, -hand.w); const bent = 2 * Math.acos(min(1, hand.w)), most = 1.35; if (bent > most) hand.slerp(q2.identity(), 1 - most / bent); // a wrist only goes so far
      fore.premultiply(q1.copy(upper).invert()); now[0].slerp(upper, w); now[1].slerp(fore, w ** 0.72); now[2].slerp(hand, w);
    }
    bones[I['upperarm_' + s]].quaternion.copy(G[I['clavicle_' + s]].q).invert().multiply(now[0]);
    set('upperarm_' + s); set('lowerarm_' + s); set('hand_' + s);
  }

  #leg(s, L, P) {
    const b = this.body, { bones, B: I } = b, G = this.global, a = L.thigh.length(), c = L.shin.length(), to = D.copy(L.to).sub(L.hip); let d = to.length(); to.divideScalar(d); d = min(d, (a + c) * 0.9995);
    const turn = P[s + 'foot.yaw'] - P.yaw, fwd = vec().set(sin(turn * 0.75 + P['pelvis.y'] * 0.25), 0, cos(turn * 0.75 + P['pelvis.y'] * 0.25)), hinge = vec().crossVectors(fwd, to).normalize(), bend = vec().crossVectors(to, hinge); // knee points the way the foot does
    const x = (a * a - c * c + d * d) / (2 * d), y = sqrt(max(0, a * a - x * x)), knee = vec().copy(to).multiplyScalar(x).addScaledVector(bend, y), shin = vec().copy(to).multiplyScalar(d).sub(knee);
    const thigh = G[I['thigh_' + s]], calf = G[I['calf_' + s]]; frame(knee, hinge, thigh.q).multiply(L.thighRest); frame(shin, hinge, calf.q).multiply(L.shinRest);
    bones[I['thigh_' + s]].quaternion.copy(G[I.pelvis].q).invert().multiply(thigh.q); bones[I['calf_' + s]].quaternion.copy(thigh.q).invert().multiply(calf.q);
    q1.setFromEuler(E.set(-P[s + 'foot.pitch'], turn, 0, 'YXZ')); bones[I['foot_' + s]].quaternion.copy(calf.q).invert().multiply(q1); bones[I['ball_' + s]].rotation.set(-P[s + 'foot.toe'], 0, 0);
  }
}

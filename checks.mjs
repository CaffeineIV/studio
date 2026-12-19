// Checks hair and clothes over many people, without a browser:  node checks.mjs [hair|clothes|layers|hem|drag|pull|motion] [filter]
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Body } from './body.js';
import { dress, HEADWEAR, OUTFITS } from './clothes.js';
import { Hair, STYLES } from './hair.js';
import { MOTIONS } from './motion.js';

const info = JSON.parse(readFileSync(new URL('assets/patient.json', import.meta.url))), bin = readFileSync(new URL('assets/patient.bin', import.meta.url));
const ink = () => new THREE.MeshBasicMaterial(), still = { at: (x, y, z, o) => { o[0] = o[1] = o[2] = 0; return o; } };
export const load = () => new Body(info, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));
export const PEOPLE = [];
for (const sex of ['f', 'm']) for (const age of [3, 8, 25, 50, 80]) for (const build of ['thin', 'normal', 'heavy']) PEOPLE.push({ sex, age, build });
export function become(body, { sex, age, build }) { // normal is the typical weight; thin and heavy are near the ends of the slider
  body.person({ sex, age, kg: 1 }); const [lo, hi] = body.kgRange;
  body.kg = 0; body.person({ sex, age });
  if (build !== 'normal') body.person({ kg: build === 'thin' ? lo * 1.03 : body.kg + (hi - body.kg) * 0.6 });
}
export const settle = (body) => { body.armsOut(); body.updateColliders(); body.updateColliders(); };
/** Joints that bend more than `limit` degrees, over every section. */
export function bends(hair, P, scale = [1, 1, 1], limit = 70) {
  let n = 0, worst = 0;
  for (const l of hair.locks) for (let k = 1; k < l.n - 1; k++) {
    const i = (l.first + k) * 3, a = [0, 1, 2].map((c) => (P[i + c] - P[i - 3 + c]) * scale[c]), b = [0, 1, 2].map((c) => (P[i + 3 + c] - P[i + c]) * scale[c]);
    const deg = Math.acos(Math.min(1, Math.max(-1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b) || 1)))) * 57.3;
    if (deg > limit) n++; worst = Math.max(worst, deg);
  }
  return [n, Math.round(worst)];
}
const over = ({ tight, la, lb, lr, pos }) => {
  let n = 0;
  for (let k = 0; k < tight; k++) { const a = la[k] * 3, b = lb[k] * 3; if (Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]) > 1.3 * lr[k]) n++; }
  return 100 * n / (tight || 1);
};
const finite = (soft) => soft.pos.every(Number.isFinite);
const ride = (q, body) => {
  const { rest, soft, weights } = q, out = [0, 0, 0]; let low = Infinity, high = -Infinity;
  for (let i = 1; i < rest.length; i += 3) if (rest[i] < low) low = rest[i];
  for (let i = 0; i < soft.n; i++) if (rest[i * 3 + 1] < low + 0.02) {
    body.place(weights[i], rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2], out);
    const g = soft.pos[i * 3 + 1] - out[1];
    if (!Number.isFinite(g)) return NaN;
    if (g > high) high = g;
  }
  return high;
};
const [what = 'hair', filter = ''] = process.argv[1]?.endsWith("checks.mjs") ? process.argv.slice(2) : ["none"];
// Every movement, then a switch to every other one halfway: feet on the floor, no sliding, no joint that jumps.
if (what === 'motion') for (const name of Object.keys(MOTIONS).filter((n) => n.includes(filter))) {
  const worst = { under: [0, ''], slide: [0, ''], jump: [0, ''], miss: [0, ''] }, note = (k, v, who) => { if (!(v <= worst[k][0])) worst[k] = [v, who]; };
  for (const p of PEOPLE) {
    const body = load(); become(body, p); const M = body.mover, others = Object.keys(MOTIONS).filter((n) => n !== name), V = () => new THREE.Vector3();
    let was = null, rate = null, age = 0, now = name; const who = `${p.sex}${p.age}${p.build}`;
    for (let i = 0; i < 60 * (6 + 5 * others.length); i++) {
      if (i >= 360 && (i - 360) % 150 === 0) { const k = (i - 360) / 150; now = k % 2 ? name : others[(k / 2) % others.length]; age = 0; }
      body.move(1 / 60, now, 16); body.root.updateMatrixWorld(true); age++;
      const P = M.out, feet = ['l', 'r'].map((s) => { const at = (n, d) => body.bones[body.B[n + '_' + s]].localToWorld(d), f = M.limb[s]; return { s, heel: at('foot', V().set(0, -f.ankle, -f.heel)), ball: at('foot', V().set(0, -f.ankle, f.ball.z)), up: P[s + 'foot.y'], z: P[s + 'foot.z'], pitch: P[s + 'foot.pitch'] }; });
      for (const f of feet) {
        const low = Math.min(f.heel.y, f.ball.y); note('under', -low * 100, who + ' ' + now); note('miss', (low - f.up) * 100, who + ' ' + now);
        const old = was?.find((x) => x.s === f.s), c = f.pitch > 0 ? 'heel' : 'ball', down = old && f.up < 0.0005 && old.up < 0.0005 && f.pitch > 0 === old.pitch > 0; // the point that touches the floor
        if (down) note('slide', Math.hypot(f[c].x - old[c].x, f[c].z - old[c].z + M.speed / 60) * 100 * (now === 'walk' && age < 100 ? 0 : 1), who + ' ' + now);
      }
      const q = body.bones.map((b) => b.quaternion.clone()), r = rate && q.map((x, k) => rate.q[k].angleTo(x));
      if (r && rate.r) r.forEach((x, k) => { const n = body.bones[k].name; if (!/foot|ball|thigh|calf/.test(n)) note('jump', Math.abs(x - rate.r[k]) * 57.3, `${who} ${now} ${n} ${(age / 60).toFixed(2)}s`); });
      rate = { q, r }; was = feet;
    }
  }
  console.log(`${name}: through the floor ${worst.under[0].toFixed(2)} cm (${worst.under[1]}), foot short of its place ${worst.miss[0].toFixed(2)} cm (${worst.miss[1]}), slide ${worst.slide[0].toFixed(2)} cm a frame (${worst.slide[1]}), sharpest change ${worst.jump[0].toFixed(1)} degrees a frame (${worst.jump[1]})`);
}
if (what === 'clothes') for (const [name, { parts }] of Object.entries(OUTFITS)) if (parts.length && (!filter || name === filter)) for (const motion of ['stand', 'walk', 'cross', 'cough', 'tripod', 'sit']) {
  let wo = -1, ow = '', wr = -Infinity, rw = ''; const flagged = [];
  for (const p of ['gown', 'pyjamas', 'tee'].includes(name) ? PEOPLE : PEOPLE.filter((_, i) => i % 3 === 1 || i % 10 === 2)) {
    const body = load(); become(body, p); settle(body);
    const who = `${p.sex}${p.age}${p.build}`, pieces = dress(name, body, ink);
    for (let i = 0; i < 200; i++) { body.move(1 / 60, motion, 16); body.updateColliders(); for (const q of pieces) q.step(body, [0, 0, 0]); }
    let o = 0, r = -Infinity, b = false;
    for (const q of pieces) {
      const v = over(q.soft); if (v > o) o = v;
      if (!finite(q.soft)) b = true;
      const d = ride(q, body); if (d > r) r = d;
    }
    if (o > wo) { wo = o; ow = who; }
    if (r > wr) { wr = r; rw = who; }
    if (b || o > 5 || r > 0.12) flagged.push(`${who}${b ? ' bad' : ''} (over ${o.toFixed(1)}, ride ${r.toFixed(3)})`);
  }
  console.log(`${name} ${motion}: worst over ${wo.toFixed(1)}% (${ow}), worst ride ${wr.toFixed(3)} m (${rw}); flagged: ${flagged.join(', ') || 'none'}`);
}
if (what === 'drag') for (const [name, { parts }] of Object.entries(OUTFITS)) if (parts.length) {
  const body = load(); become(body, { sex: 'f', age: 25, build: 'normal' }); settle(body);
  const pieces = dress(name, body, ink), hair = new Hair('long', body, ink);
  let sum = 0, most = 0, n = 0;
  const tick = () => { body.move(1 / 60, 'stand', 16); body.updateColliders(); for (const q of pieces) q.step(body, [0, 0, 0]); hair.step(still); };
  for (let i = 0; i < 30; i++) tick();
  const step = (change) => {
    change(); for (const q of pieces) q.mark(body); body.updateColliders(); body.updateColliders();
    const t = performance.now(); for (const q of pieces) q.follow(body); hair.follow(); const ms = performance.now() - t;
    sum += ms; if (ms > most) most = ms; n++; tick();
  };
  const report = (when) => {
    const ov = pieces.map((q) => `${q.spec.waist ? 'trousers' : 'top'} ${over(q.soft).toFixed(1)}%`).join(', ');
    const ok = [...pieces.map((q) => q.soft), hair.soft].every(finite);
    console.log(`${name} ${when}: over ${ov}, hair ${over(hair.soft).toFixed(1)}%; ${ok ? 'all finite' : 'NOT finite'}; hair bends ${bends(hair, hair.soft.pos).join('/')}`);
  };
  for (let age = 24; age >= 3; age--) step(() => body.person({ age }));
  report('age 3');
  for (let age = 4; age <= 80; age++) { step(() => body.person({ age })); if (age === 80) report('age 80'); }
  const kg0 = body.kg, hi = body.kgRange[1];
  for (let k = 1; k <= 20; k++) step(() => body.person({ kg: kg0 + (hi - kg0) * k / 20 }));
  report('end');
  console.log(`${name}: follow avg ${(sum / n).toFixed(2)} ms, max ${most.toFixed(2)} ms over ${n} changes`);
}
if (what === 'hair') for (const name of Object.keys(STYLES).filter((s) => STYLES[s].layout && s.includes(filter))) {
  const bad = []; let joints = 0, slow = 0;
  for (const p of PEOPLE) {
    const body = load(); become(body, p); body.move(1 / 60, 'stand', 16); body.updateColliders(); body.updateColliders(); // hair is cut in the pose the body is in, as in the lab
    const t = performance.now(), hair = new Hair(name, body, ink); slow = Math.max(slow, performance.now() - t);
    const rest = bends(hair, hair.rest, [body.sx, body.sy, body.sx]);
    for (let i = 0; i < 100; i++) { body.move(1 / 60, 'stand', 16); body.updateColliders(); hair.step(still); }
    let after = bends(hair, hair.soft.pos); // then walk and cough in still air
    for (const m of ['walk', 'cough']) for (let i = 0; i < 100; i++) { body.move(1 / 60, m, 16); body.updateColliders(); hair.step(still); if (i % 10 === 9) { const b = bends(hair, hair.soft.pos, [1, 1, 1], 110); if (b[0] > after[0]) after = b; } }
    joints += rest[0] + after[0];
    if (rest[0] + after[0]) bad.push(`${p.sex}${p.age}${p.build} ${rest[0]}/${after[0]}`);
  }
  console.log(`${name}: ${bad.length}/${PEOPLE.length} people with sharp bends, ${joints} in all, slowest cut ${slow.toFixed(0)} ms`); if (bad.length) console.log('   rest/after:', bad.join(', '));
}
// Pull each outfit about by hand, 30 times, while moving; a second after letting go it must hang where it belongs.
if (what === 'pull') for (const [name, { parts }] of Object.entries(OUTFITS)) if (parts.length && name.includes(filter)) {
  let worst = 0, who = '', bad = 0, most = 0; let seed = 1; const r = () => { const x = Math.sin(seed++ * 127.1) * 43758.5453; return x - Math.floor(x); };
  for (const p of PEOPLE.filter((_, i) => i % 4 === 1)) {
    const body = load(); become(body, p); settle(body); const pieces = dress(name, body, ink, r() < 0.4 ? 'hijab' : 'none'), names = ['stand', 'walk', 'cross', 'cough', 'clasp'];
    for (let k = 0; k < 8; k++) {
      const q = pieces[Math.floor(r() * pieces.length)].soft, i = Math.floor(r() * q.n), to = [0, 1, 2].map(() => (r() - 0.5) * 0.8), m = names[k % names.length], tick = () => { body.move(1 / 60, m, 16); body.updateColliders(); for (const g of pieces) g.step(body, [0, 0, 0]); };
      if (q.w[i]) { const at = [0, 1, 2].map((c) => q.pos[i * 3 + c]); for (let f = 0; f < 30; f++) { const u = Math.min(1, f / 15); q.grab = { i, x: at[0] + to[0] * u, y: at[1] + to[1] * u, z: at[2] + to[2] * u }; tick(); } q.grab = null; }
      for (let f = 0; f < 60; f++) tick();
      for (const g of pieces) { const s = g.soft; if (!finite(s)) bad++; most = Math.max(most, over(s)); for (let j = 0; j < s.n; j++) { const d = Math.hypot(s.pos[j * 3] - s.target[j * 3], s.pos[j * 3 + 1] - s.target[j * 3 + 1], s.pos[j * 3 + 2] - s.target[j * 3 + 2]) - s.room[j]; if (d > worst) { worst = d; who = `${p.sex}${p.age}${p.build} ${m}`; } } }
    }
  }
  console.log(`${name}: after being pulled, furthest out of place ${(worst * 100).toFixed(1)} cm (${who}), most overstretched ${most.toFixed(1)}%, broken ${bad}`);
}
// Does a piece come through the one over it? Share of well-covered points more than 2.7 cm outside (nearer ones are hidden by the way layers are drawn), the furthest, and the time a step takes.
if (what === 'layers') for (const [name, { parts }] of Object.entries(OUTFITS)) if (parts.some((q) => q.layer === 2) && name.includes(filter)) for (const head of Object.keys(HEADWEAR)) {
  const worst = {}; let ms = 0, n = 0;
  for (const p of PEOPLE.filter((x) => x.age === 25 && x.build !== 'normal')) for (const motion of ['stand', 'walk', 'cross', 'tripod', 'sit']) {
    const body = load(); become(body, p); settle(body); const pieces = dress(name, body, ink, head), got = worst[motion] ||= [0, 0, ''];
    const t = performance.now(); for (let i = 0; i < 260; i++) { body.move(1 / 60, motion, 16); body.updateColliders(); for (const q of pieces) q.step(body, [0, 0, 0]); } ms += performance.now() - t; n += 260;
    for (const low of pieces) for (const high of pieces) if (high.spec.layer > low.spec.layer && high.spec.layer > 1 && !low.spec.waist && high.spec.head !== 'cap') {
      let seen = 0, through = 0; const a = low.soft.pos, b = high.soft.pos, N = high.soft.nor, r = low.rest, side = low.mesh.geometry.attributes.aMask, on = high.mesh.geometry.attributes.aMask;
      for (let i = 0; i < low.soft.n; i++) if (high.cut(r[i * 3], r[i * 3 + 1], r[i * 3 + 2]) > 0.03 && high.inside(r[i * 3], r[i * 3 + 1], r[i * 3 + 2]) < 0.03) {
        let best = 9, k = 0; for (let j = 0; j < high.soft.n; j++) { if (!high.spec.head && !low.spec.head && side.getY(i) * on.getY(j) < 0) continue; /* a scarf may lie in the sleeve too */ const d = (a[i * 3] - b[j * 3]) ** 2 + (a[i * 3 + 1] - b[j * 3 + 1]) ** 2 + (a[i * 3 + 2] - b[j * 3 + 2]) ** 2; if (d < best) { best = d; k = j; } }
        seen++; if (on.getX(k) < 0.012) continue; const out = [0, 1, 2].reduce((s, c) => s + (a[i * 3 + c] - b[k * 3 + c]) * N[k * 3 + c], 0); if (out > 0.027) { through++; if (out > got[1]) got[1] = out; }
      }
      const share = 100 * through / (seen || 1); if (share > got[0]) { got[0] = share; got[2] = `${p.sex}${p.build} ${low.spec.layer} through ${high.spec.layer}`; }
    }
  }
  console.log(`${name} + ${head}: ` + Object.entries(worst).map(([m, [s, d, who]]) => `${m} ${s.toFixed(1)}% ${(d * 100).toFixed(1)} cm${s ? ` (${who})` : ''}`).join(', ') + `; ${(ms / n).toFixed(1)} ms a step`);
}
// Does a patch of the coat's back hem fold up for a moment? How far it rises above the hem within 14 cm of it, at every step from 40 to 300: the worst, and the share of steps over 2.5 cm.
if (what === 'hem') for (const [name, { parts }] of Object.entries(OUTFITS)) if (parts.some((q) => q.layer === 2) && (!filter || name === filter)) for (const head of ['none', 'hijab', 'niqabin']) for (const motion of ['stand', 'walk']) {
  let worst = 0, who = '', bad = 0, all = 0;
  for (const p of PEOPLE.filter((x) => x.age === 25)) {
    const body = load(); become(body, p); settle(body); const pieces = dress(name, body, ink, head), q = pieces.find((x) => x.spec.layer === 2), r = q.rest, P = q.soft.pos, m = q.mesh.geometry.attributes.aMask;
    let low = 9; for (let i = 0; i < q.soft.n; i++) if (m.getY(i) <= 0) low = Math.min(low, r[i * 3 + 1]);
    const ids = []; for (let i = 0; i < q.soft.n; i++) if (m.getY(i) <= 0 && r[i * 3 + 1] < low + 0.012 && r[i * 3 + 2] < 0) ids.push(i);
    const by = ids.map((i) => ids.filter((j) => Math.hypot(r[i * 3] - r[j * 3], r[i * 3 + 2] - r[j * 3 + 2]) < 0.14));
    for (let t = 0; t < 300; t++) {
      body.move(1 / 60, motion, 16); body.updateColliders(); for (const x of pieces) x.step(body, [0, 0, 0]); if (t < 40) continue; let top = 0;
      ids.forEach((i, k) => { let s = 0; for (const j of by[k]) s += P[j * 3 + 1] - r[j * 3 + 1]; top = Math.max(top, P[i * 3 + 1] - r[i * 3 + 1] - s / by[k].length); });
      all++; if (top > 0.025) bad++; if (top > worst) { worst = top; who = `${p.sex}${p.build} step ${t + 1}`; }
    }
  }
  console.log(`${name} + ${head} ${motion}: worst ${(worst * 100).toFixed(1)} cm (${who}), over 2.5 cm in ${(100 * bad / all).toFixed(1)}% of steps`);
}

// Checks hair and clothes over many people, without a browser:  node checks.mjs [hair|clothes|drag] [filter]
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { Body } from './body.js';
import { dress, OUTFITS } from './clothes.js';
import { Hair, STYLES } from './hair.js';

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
export function bends(hair, P, scale = [1, 1, 1], limit = 60) {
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
const [what = 'hair', filter = ''] = process.argv.slice(2);
if (what === 'clothes') for (const [name, { parts }] of Object.entries(OUTFITS)) if (parts.length) for (const motion of ['stand', 'walk']) {
  let wo = -1, ow = '', wr = -Infinity, rw = ''; const flagged = [];
  for (const p of PEOPLE) {
    const body = load(); become(body, p); settle(body);
    const who = `${p.sex}${p.age}${p.build}`, pieces = dress(name, body, ink);
    for (let i = 0; i < 200; i++) { body.pose(i / 60, motion); body.updateColliders(); for (const q of pieces) q.step(body, [0, 0, 0]); }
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
  let frame = 0, sum = 0, most = 0, n = 0;
  const tick = () => { body.pose(frame++ / 60, 'stand'); body.updateColliders(); for (const q of pieces) q.step(body, [0, 0, 0]); hair.step(still); };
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
    const body = load(); become(body, p); settle(body);
    const t = performance.now(), hair = new Hair(name, body, ink); slow = Math.max(slow, performance.now() - t);
    const rest = bends(hair, hair.rest, [body.sx, body.sy, body.sx]);
    for (let i = 0; i < 100; i++) { body.pose(i / 60, 'stand'); body.updateColliders(); hair.step(still); }
    const after = bends(hair, hair.soft.pos); joints += rest[0] + after[0];
    if (rest[0] + after[0]) bad.push(`${p.sex}${p.age}${p.build} ${rest[0]}/${after[0]}`);
  }
  console.log(`${name}: ${bad.length}/${PEOPLE.length} people with sharp bends, ${joints} in all, slowest cut ${slow.toFixed(0)} ms`); if (bad.length) console.log('   rest/after:', bad.join(', '));
}

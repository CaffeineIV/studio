import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { inkUniforms, makeInkMaterial, outline } from './ink.js';
import { Body, FEATURES, SHAPES } from './body.js';
import { BEARDS, beard, FACES, face, MAKEUP, randomFace } from './faces.js';
import { band, breaths, fits, grey, suited } from './people.js';
import { Wind } from './wind.js';
import { dress, HEADWEAR, OUTFITS } from './clothes.js';
import { Hair, STYLES } from './hair.js';
import { DT } from './physics.js';
import { MOTIONS } from './motion.js';
import { Chair, Inhaler, Stethoscope } from './props.js';

const LABELS = {
  round: 'Round', oval: 'Oval', square: 'Square', oblong: 'Long', diamond: 'Diamond', heart: 'Heart', pear: 'Pear', african: 'African', asian: 'East Asian', european: 'European',
  length: 'Face length', forehead: 'Forehead size', brow: 'Brow ridge', jaw: 'Jaw width', chin: 'Chin', cheeks: 'Cheeks', bones: 'Cheekbones', eyes: 'Eye size', gap: 'Eye spacing', tilt: 'Eye tilt', lids: 'Eye opening',
  nose: 'Nose width', nlong: 'Nose length', bridge: 'Nose bridge', tip: 'Nose tip', lips: 'Lips', mouth: 'Mouth width', ears: 'Ears',
};
const MOODS = { calm: { label: 'Calm' }, breathless: { label: 'Short of breath' }, cough: { label: 'Coughing' }, smile: { label: 'Relieved' } };
const $ = (id) => document.getElementById(id);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
$('stage').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 50);
camera.position.set(1.35, 1.35, 4.0);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.86, 0);
controls.enableDamping = true; controls.minDistance = 0.8; controls.maxDistance = 8;

const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 48), new THREE.MeshBasicMaterial({ color: '#4b3f78', transparent: true, opacity: 0.22 }));
shadow.rotation.x = -Math.PI / 2; shadow.scale.set(1, 0.6, 1); shadow.position.y = 0.002;
scene.add(shadow);

// The key light follows the view (upper left), so the drawing reads well from every side.
inkUniforms.uLightDir.value.set(-0.62, 0.55, 0.62).normalize();
const state = { body: null, pieces: [], hair: null, outfit: 'gown', head: 'none', hairstyle: 'long', size: 1, curl: 0, fall: 0, motion: 'stand', wind: new Wind(), colour: new THREE.Color(), rate: 14, ms: 0 };

const put = {}; // sets a slider from code: put.age(40)

/* ---------- dressing ---------- */
function drop(m) { scene.remove(m, m.userData.outline); m.geometry.dispose(); m.material.dispose(); m.userData.outline.material.dispose(); }
const still = () => { state.body.updateColliders(); state.body.updateColliders(); }; // twice: nothing is moving

function setOutfit(name = state.outfit) {
  state.outfit = name; state.pieces.forEach((p) => drop(p.mesh)); grab.end();
  const back = state.body.armsOut(); still(); // cut with the arms out, so no hand starts inside the cloth
  state.pieces = dress(name, state.body, (spec) => makeInkMaterial({ kind: 1, style: spec.style, tint: spec.tint }), state.head); if (state.scope) state.scope.over = HEADWEAR[state.head].part?.layer > 2 ? (OUTFITS[state.outfit].parts.some((q) => q.layer === 2) ? 0.068 : 0.054) : 0; state.scope?.show(!!OUTFITS[name].stethoscope);
  for (const p of state.pieces) { scene.add(p.mesh); outline(p.mesh, 0.0042); p.mark(state.body); }
  back(); still(); state.pieces.forEach((p) => { p.follow(state.body); for (let k = 0; k < 24; k++) p.step(state.body, [0, 0, 0]); }); // bent to the pose the body is in and settled, all out of sight
}
const calm = { speed: 0, at: (x, y, z, out) => { out[0] = out[1] = out[2] = 0; return out; } }; // still air, for settling
function setHair(name = state.hairstyle) {
  state.hairstyle = name; if (state.hair?.mesh) drop(state.hair.mesh); state.hair = null; grab.end();
  still();
  state.hair = new Hair(state.head === 'none' ? name : 'none', state.body, () => makeInkMaterial({ kind: 2 }), state);
  const u = inkUniforms, st = state.hair.style; u.uScalp.value = st.cap ? 1 : 0; u.uCap.value = st.cap; u.uComb.value.fromArray(state.hair.comb); u.uCombBack.value = st.comb === 'tie' ? 1 : st.comb === 'ties' ? 2 : 0; u.uTuck.value = state.head === 'none' ? st.tuck || 0 : 1; u.uFade.value.fromArray(st.fade || [0, 0, 0]);
  for (let k = 0; k < 12; k++) state.hair.step(calm);
  if (state.hair.mesh) { scene.add(state.hair.mesh); outline(state.hair.mesh, 0.0024); }
  put.size?.(state.size);
}

/** While a slider moves: bend clothes and hair along with the body. On release they are cut afresh. */
function follow() {
  state.pieces.forEach((p) => p.mark(state.body)); still();
  state.pieces.forEach((p) => p.follow(state.body)); state.hair?.follow(); if (state.scope?.group.visible) state.scope.fit();
}
const waiting = new Map(); // slider changes, applied at most once per frame
const soon = (key, fn) => waiting.set(key, fn);
function flush() { const all = [...waiting.values()]; waiting.clear(); all.forEach((fn) => fn()); return all.length; }

/* ---------- grab cloth or hair with the pointer ---------- */
const grab = {
  soft: null, plane: new THREE.Plane(), ray: new THREE.Raycaster(), hit: new THREE.Vector3(),
  aim(e) { const r = renderer.domElement.getBoundingClientRect(); this.ray.setFromCamera(new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), camera); },
  start(e) {
    if (!state.body || e.button) return;
    this.aim(e);
    const list = [...state.pieces, state.hair].filter((p) => p?.mesh);
    const found = this.ray.intersectObjects([state.body.mesh, ...list.map((p) => p.mesh)], false)[0];
    const owner = found && list.find((p) => p.mesh === found.object);
    if (!owner) return;
    const s = owner.soft; let best = -1, near = 0.06;
    for (let i = 0; i < s.n; i++) {
      if (s.w[i] === 0) continue;
      const d = Math.hypot(s.pos[i * 3] - found.point.x, s.pos[i * 3 + 1] - found.point.y, s.pos[i * 3 + 2] - found.point.z);
      if (d < near) { near = d; best = i; }
    }
    if (best < 0) return;
    this.soft = s; s.grab = { i: best, x: s.pos[best * 3], y: s.pos[best * 3 + 1], z: s.pos[best * 3 + 2] };
    this.home = new THREE.Vector3(s.grab.x, s.grab.y, s.grab.z);
    this.plane.setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()), this.home);
    controls.enabled = false; $('hint')?.remove();
  },
  move(e) {
    if (!this.soft) return;
    this.aim(e);
    if (!this.ray.ray.intersectPlane(this.plane, this.hit)) return;
    this.hit.sub(this.home).clampLength(0, 0.45).add(this.home); // can't tear the cloth off
    Object.assign(this.soft.grab, { x: this.hit.x, y: this.hit.y, z: this.hit.z });
  },
  end() { if (this.soft) this.soft.grab = null; this.soft = null; controls.enabled = true; },
};
renderer.domElement.addEventListener('pointerdown', (e) => grab.start(e), true);
addEventListener('pointermove', (e) => grab.move(e));
addEventListener('pointerup', () => grab.end());
addEventListener('pointercancel', () => grab.end());

/* ---------- panel ---------- */
function slider(box, label, min, max, step, value, show, live, done) {
  const row = document.createElement('label'); row.className = 'row';
  const out = document.createElement('output'), input = Object.assign(document.createElement('input'), { type: 'range', min, max, step, value });
  const put = (v, lo = input.min, hi = input.max) => { input.min = lo; input.max = hi; input.value = v; out.textContent = show(Number(v)); };
  put(value); input.setAttribute('aria-label', label); row.append(label, out);
  input.addEventListener('input', () => { out.textContent = show(Number(input.value)); live(Number(input.value)); });
  if (done) input.addEventListener('change', () => { flush(); done(); });
  $(box).append(row, input);
  return put;
}
const options = (id, all, value) => {
  const sets = {};
  for (const [k, v] of Object.entries(all)) (v.group ? sets[v.group] ||= $(id).appendChild(Object.assign(document.createElement('optgroup'), { label: v.group })) : $(id)).append(new Option(v.label, k, false, k === value));
};
const fill = (id, all, value, fn) => {
  options(id, all, value); $(id).addEventListener('change', (e) => fn(e.target.value)); };
/** Show only the choices that suit this person, and swap any that no longer do. Says whether clothes or hair must be made again. */
let offered = '';
const CHOICES = { outfit: OUTFITS, headwear: HEADWEAR, hairstyle: STYLES, beard: BEARDS };
const INSTEAD = { abaya: 'buttoned', coatdress: 'coat' }; // the nearest thing for a man
const choose = (id, name, who = state.body.values) => suited(CHOICES[id], name, who, { outfit: INSTEAD[name] || 'tee', headwear: 'none', beard: 'none', hairstyle: who.sex === 'm' ? 'short' : 'long' }[id]);
function offer() {
  const who = state.body.values, now = { outfit: state.outfit, headwear: state.head, hairstyle: state.hairstyle, beard: $('beard').value || 'none' };
  const key = Object.entries(CHOICES).map(([id, list]) => Object.keys(list).filter((k) => fits(list[k], who))).join(); if (key === offered) return false; offered = key;
  for (const [id, list] of Object.entries(CHOICES)) {
    const keep = choose(id, now[id]); $(id).replaceChildren(); options(id, Object.fromEntries(Object.entries(list).filter(([, v]) => fits(v, who))), keep); $(id).value = keep; now[id] = [now[id], keep];
  }
  const makeup = fits(MAKEUP, who); $('makeup').closest('label').hidden = !makeup; if (!makeup) $('makeup').checked = false;
  $('beard').closest('label').hidden = $('beard').options.length < 2;
  const changed = (id) => now[id][0] !== now[id][1];
  if (changed('outfit')) { state.outfit = now.outfit[1]; tint(OUTFITS[state.outfit].colours); }
  if (changed('headwear')) { state.head = now.headwear[1]; headColour(); }
  if (changed('hairstyle')) { state.hairstyle = now.hairstyle[1]; state.size = 1; }
  return changed('outfit') || changed('headwear') || changed('hairstyle');
}
const colour = (id, u) => { const set = () => inkUniforms[u].value.set($(id).value); $(id).addEventListener('input', set); set(); };

function wire() {
  colour('spot', 'uSpot'); colour('cloth', 'uCloth'); colour('scarf', 'uScarf');
  $('hair').addEventListener('input', look); $('makeup').addEventListener('change', look);
  for (const hex of ['#f1d0b5', '#e3b48f', '#c98d6a', '#a86b4a', '#7c4a32', '#54301f']) {
    const b = Object.assign(document.createElement('button'), { className: 'swatch', type: 'button' });
    b.setAttribute('aria-label', `Skin ${hex}`); b.style.background = hex;
    b.addEventListener('click', () => inkUniforms.uSkin.value.set(hex)); $('skins').append(b);
  }
  $('iris').addEventListener('input', look); $('thick').addEventListener('input', look);
  fill('motion', MOTIONS, 'stand', (m) => { state.motion = m; });
  $('hatch').addEventListener('input', () => { inkUniforms.uHatch.value = Number($('hatch').value); });
  $('boil').addEventListener('change', () => { inkUniforms.uBoil.value = $('boil').checked ? 1 : 0; });
}

/* ---------- load ---------- */
wire();
const t0 = performance.now(), body = state.body = await Body.load(), t1 = performance.now();
$('source').textContent = 'MakeHuman body';
scene.add(body.root);
body.mover.held = new Inhaler(body); state.scope = new Stethoscope(body); state.chair = new Chair(scene); body.mesh.material = makeInkMaterial({ kind: 0 }); outline(body.mesh, 0.0028, true);
const refit = () => { setOutfit(); setHair(); };
const percent = (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;
let hairPicked = false;
function person(change) { body.person(change); const swap = offer(); if (swap) refit(); else follow(); numbers(); look(); }
const live = (change) => soon(Object.keys(change)[0], () => person(change));
Object.assign(put, {
  age: slider('sliders', 'Age', 3, 90, 1, 25, (v) => `${v} years`, (age) => { live({ age }); put.rate(Math.round((breaths(age)[0] + breaths(age)[1]) / 2)); state.rate = Number($('usual').dataset.mid); }, refit),
  cm: slider('sliders', 'Height', 80, 205, 1, 163, (v) => `${v} cm`, (cm) => live({ cm }), refit),
  kg: slider('sliders', 'Weight', 30, 140, 0.5, 60, (v) => `${Math.round(v)} kg`, (kg) => live({ kg }), refit),
  muscle: slider('sliders', 'Muscle', -1, 1, 0.01, 0, percent, (v) => soon('muscle', () => { body.values.muscle = v; person({}); }), refit),
  rate: slider('sliders', 'Breathing', 0, 60, 1, 16, (v) => `${v} / min`, (v) => { state.rate = v; numbers(); }),
});
for (const n of Object.keys(FEATURES)) {
  const one = SHAPES.includes(n);
  put[n] = slider(n === 'forehead' ? 'forehead' : one ? 'heads' : 'features', LABELS[n], one ? 0 : -1, 1, 0.01, 0, percent, (v) => soon(n, () => { body.set(n, v); follow(); }), () => setHair());
}
function wear({ v, thick, iris }) { // put on a whole face at once
  body.face(v); follow(); for (const n of Object.keys(FEATURES)) put[n](v[n]);
  $('thick').value = thick; $('iris').value = iris; look(); setHair();
}
fill('face', FACES, 'plain', (n) => wear(face(n)));
$('newface').addEventListener('click', () => { $('face').value = ''; wear(randomFace()); });
put.size = slider('cut', 'Length', 0.4, 2, 0.05, 1, () => (state.hair?.cm ? `${Math.round(state.hair.cm)} cm` : state.hair?.style.cap ? `${(state.hair.style.cap * 1000).toFixed(0)} mm` : ''), (v) => soon('size', () => { state.size = v; setHair(); }));
slider('cut', 'Extra curl', 0, 1, 0.05, 0, percent, (v) => soon('curl', () => { state.curl = v; setHair(); }));
slider('cut', 'Falls forward', 0, 1, 0.05, 0, percent, (v) => soon('fall', () => { state.fall = v; setHair(); }));
slider('air', 'Wind', 0, 10, 0.1, 1, (v) => `${v} m/s`, (v) => { state.wind.speed = v; });
slider('air', 'Blows from', -180, 180, 5, -60, (v) => (Math.abs(v) < 23 ? 'front' : Math.abs(v) > 157 ? 'behind' : v < 0 ? 'patient\'s right' : 'patient\'s left'), (v) => { state.wind.from = v; });
for (const b of document.querySelectorAll('input[name=sex]')) b.addEventListener('change', () => {
  if (!hairPicked) { state.hairstyle = b.value === 'm' ? 'short' : 'long'; state.size = 1; }
  person({ sex: b.value }); $('hairstyle').value = state.hairstyle;
  refit();
});

/** Show the person's real numbers, and what is usual for the age. */
function numbers() {
  const { age } = body.values, h = body.cm / 100, bmi = body.kg / h / h, [lo, hi] = breaths(age), word = band(age, bmi);
  const range = age < 18 ? 0.8 : 0.87;
  put.cm(body.cm.toFixed(0), Math.round(body.usualCm * range), Math.round(body.usualCm * 1.15)); put.kg(body.kg.toFixed(1), Math.ceil(body.kgRange[0]), Math.floor(body.kgRange[1]));
  $('usual').dataset.mid = Math.round((lo + hi) / 2);
  $('usual').textContent = `BMI ${bmi.toFixed(1)}${word && `, ${word}`}. Usual breathing at this age: ${lo}–${hi} / min.`;
}

/** Everything drawn on the face that depends on sex and age. */
function look() {
  const { sex, age } = body.values, u = inkUniforms, man = sex === 'm' ? Math.min(1, Math.max(0, (age - 11) / 8)) : 0, mix = (a, b) => a + (b - a) * man;
  u.uSize.value = Math.min(1, body.size); u.uIris.value.set($('iris').value);
  u.uBrow.value.set(mix(0.0027, 0.004) * $('thick').value, mix(12, 5), mix(0.0212, 0.0178));
  u.uTop.value = sex === 'f' ? 1 : 0; u.uLash.value = mix(0.4, 0); u.uLips.value = mix(0.5, 0.22); u.uMakeup.value = $('makeup').checked ? 1 : 0;
  u.uAge.value = Math.min(1, Math.max(0, (age - 38) / 37));
  const [a, b, c] = beard($('beard').value || 'none'); u.uBeard.value.fromArray(a); u.uJaw.value.fromArray(b); u.uChin.value.fromArray(c);
  u.uHair.value.set($('hair').value).lerp(state.colour.set('#bdb8b0'), grey(age));
}
fill('expression', MOODS, 'calm', (m) => { body.mood.name = m; });
const tint = (c = {}) => { for (const [k, v] of Object.entries(c)) { $(k).value = v; $(k).dispatchEvent(new Event('input')); } };
fill('outfit', OUTFITS, state.outfit, (n) => { tint(OUTFITS[n].colours); setOutfit(n); });
function headColour() { $('scarfrow').hidden = state.head === 'none'; tint({ scarf: HEADWEAR[state.head].colour || '#5f7f9c' }); }
function wearHead(n) { state.head = n; headColour(); refit(); }
fill('headwear', HEADWEAR, 'none', wearHead);
fill('hairstyle', STYLES, state.hairstyle, (n) => { hairPicked = true; state.size = 1; setHair(n); });
fill('beard', BEARDS, 'none', look);
person({}); put.rate(16); state.rate = 16;
setOutfit(); const t2 = performance.now(); setHair();
state.build = [t1 - t0, t2 - t1, performance.now() - t2].map(Math.round);

function resize() {
  renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight;
  // Frame the figure in the space the panel leaves free.
  const W = innerWidth, H = innerHeight, box = document.querySelector('.panel').getBoundingClientRect(), sheet = box.width > W * 0.8;
  const free = sheet ? Math.max(0.35, box.top / H) : 1, zoom = 1 / free;
  camera.setViewOffset(W, H, sheet ? -W * (zoom - 1) / 2 : (W - box.left) / 2, 0, W * zoom, H * zoom);
  inkUniforms.uPeriod.value = 4.2 * renderer.getPixelRatio();
}
addEventListener('resize', resize); resize();

/* ---------- loop: body, cloth and hair advance together at a fixed 60 steps a second ---------- */
const air = [0, 0, 0];
let clock = performance.now(), owed = 0;
function step() {
  const s = state, P = s.body.mover.out;
  s.body.move(DT, s.motion, s.rate); s.body.updateColliders();
  inkUniforms.uGaze.value.set(P['gaze.x'], P['gaze.y']); shadow.position.x = P.x; shadow.position.z = P.z; shadow.scale.set(s.body.size, 0.6 * s.body.size, 1); s.chair.follow(s.body.mover.box, DT);
  s.wind.extra[2] = -s.body.mover.speed; s.wind.tick(DT); // walking makes its own headwind
  for (const p of s.pieces) p.step(s.body, s.wind.at(0, 0.8, 0, air));
  s.hair?.step(s.wind);
}
renderer.setAnimationLoop(() => {
  if (lab.paused) return;
  const now = performance.now(); owed = Math.min(owed + (now - clock) / 1000, DT * 2); clock = now;
  flush();
  const a = performance.now(); let n = 0;
  while (owed >= DT) { step(); owed -= DT; n++; }
  if (n) state.ms += ((performance.now() - a) / n - state.ms) * 0.05;
  inkUniforms.uTime.value = now / 1000;
  controls.update();
  renderer.render(scene, camera);
});
const lab = window.lab = { THREE, scene, camera, controls, state, inkUniforms, step, renderer, wearHead, tint, OUTFITS, setOutfit, setHair, person, look, wear, face, randomFace, refit, flush, choose };

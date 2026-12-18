// The patient: a real human body (MPFB2 / MakeHuman, CC0) built by blender/build_patient.py.
// The file also holds tapered capsules fitted to the skin ("prims"). They are the pattern the
// clothes are cut from and what cloth and hair bump into, and they follow every slider.
import * as THREE from 'three';
import { usual } from './people.js';

export const HEAD = 1, TORSO = 2, ARM_L = 4, ARM_R = 8, LEG_L = 16, LEG_R = 32, FACE = 64;
const GROUP = { neck: HEAD, skull: HEAD, face: HEAD, jaw: HEAD, arm: ARM_L, fore: ARM_L, hand: ARM_L, fingers: ARM_L, thumb: ARM_L, thigh: LEG_L, shin: LEG_L, calf: LEG_L, foot: LEG_L };

// Facial features run from -1 to 1 between two recorded shapes ('jaw-' and 'jaw+'); the ones in SHAPES run from 0 to 1.
const TWO_WAY = ['jaw', 'chin', 'length', 'forehead', 'brow', 'cheeks', 'bones', 'eyes', 'gap', 'tilt', 'lids', 'nose', 'nlong', 'bridge', 'tip', 'lips', 'mouth', 'ears'];
export const SHAPES = ['round', 'oval', 'square', 'oblong', 'diamond', 'heart', 'pear', 'african', 'asian', 'european'];
export const FEATURES = Object.fromEntries([...TWO_WAY.map((n) => [n, [n + '-', n + '+']]), ...SHAPES.map((n) => [n, [null, n]])]);
const AGES = [1, 10, 25, 90]; // ages the body was recorded at

/** Distance function of a prim list (smooth union). */
export function makeSdf(prims) {
  const n = prims.length, d = new Float64Array(n * 11);
  prims.forEach((p, i) => {
    const o = i * 11, ab = p.b.map((x, c) => x - p.a[c]);
    d.set([...p.a, p.ra, ...ab, p.rb - p.ra, p.k, 1 / Math.max(1e-9, ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2), 0], o);
  });
  return (x, y, z) => {
    let r = 1e3;
    for (let o = 0; o < d.length; o += 11) {
      const px = x - d[o], py = y - d[o + 1], pz = z - d[o + 2];
      let t = (px * d[o + 4] + py * d[o + 5] + pz * d[o + 6]) * d[o + 9];
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = px - d[o + 4] * t, qy = py - d[o + 5] * t, qz = pz - d[o + 6] * t;
      const e = Math.sqrt(qx * qx + qy * qy + qz * qz) - d[o + 3] - d[o + 7] * t, k = d[o + 8];
      const h = Math.max(k - Math.abs(r - e), 0) / k;
      r = Math.min(r, e) - h * h * k * 0.25;
    }
    return r;
  };
}

export function gradient(f, x, y, z, out, e = 0.002) {
  out[0] = f(x + e, y, z) - f(x - e, y, z);
  out[1] = f(x, y + e, z) - f(x, y - e, z);
  out[2] = f(x, y, z + e) - f(x, y, z - e);
  const l = Math.hypot(out[0], out[1], out[2]) || 1;
  out[0] /= l; out[1] /= l; out[2] /= l;
  return out;
}

/** Surface nets: turn a distance function into a regular triangle mesh. */
export function mesh(f, min, max, h) {
  const n = [0, 1, 2].map((c) => Math.ceil((max[c] - min[c]) / h));
  const [nx, ny, nz] = n, sx = nx + 1, sy = ny + 1;
  const val = new Float32Array(sx * sy * (nz + 1));
  const at = (i, j, k) => i + sx * (j + sy * k);
  for (let k = 0; k <= nz; k++) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++)
    val[at(i, j, k)] = f(min[0] + i * h, min[1] + j * h, min[2] + k * h);
  const cell = new Int32Array(sx * sy * (nz + 1)).fill(-1), pos = [], tris = [], g = [0, 0, 0];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let c = 0, x = 0, y = 0, z = 0;
    const edge = (i0, j0, k0, ax) => {
      const a = val[at(i + i0, j + j0, k + k0)], b = val[at(i + i0 + (ax === 0), j + j0 + (ax === 1), k + k0 + (ax === 2))];
      if ((a < 0) === (b < 0)) return;
      const t = a / (a - b); c++;
      x += i0 + (ax === 0 ? t : 0); y += j0 + (ax === 1 ? t : 0); z += k0 + (ax === 2 ? t : 0);
    };
    for (let p = 0; p < 2; p++) for (let q = 0; q < 2; q++) { edge(0, p, q, 0); edge(p, 0, q, 1); edge(p, q, 0, 2); }
    if (!c) continue;
    cell[at(i, j, k)] = pos.length / 3;
    let px = min[0] + (i + x / c) * h, py = min[1] + (j + y / c) * h, pz = min[2] + (k + z / c) * h;
    for (let s = 0; s < 2; s++) { const d = f(px, py, pz); gradient(f, px, py, pz, g); px -= g[0] * d; py -= g[1] * d; pz -= g[2] * d; }
    pos.push(px, py, pz);
  }
  const quad = (a, b, c, d, out, odd) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (!out) [b, d] = [d, b];
    if (odd) tris.push(a, b, c, a, c, d); else tris.push(b, c, d, b, d, a);
  };
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) {
    const a = val[at(i, j, k)] < 0, odd = (i + j + k) & 1;
    if (a !== val[at(i + 1, j, k)] < 0) quad(cell[at(i, j - 1, k - 1)], cell[at(i, j, k - 1)], cell[at(i, j, k)], cell[at(i, j - 1, k)], a, odd);
    if (a !== val[at(i, j + 1, k)] < 0) quad(cell[at(i - 1, j, k - 1)], cell[at(i - 1, j, k)], cell[at(i, j, k)], cell[at(i, j, k - 1)], a, odd);
    if (a !== val[at(i, j, k + 1)] < 0) quad(cell[at(i - 1, j - 1, k)], cell[at(i, j - 1, k)], cell[at(i, j, k)], cell[at(i - 1, j, k)], a, odd);
  }
  return { pos, tris };
}

const primDist = (p, x, y, z) => {
  const ab = [p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]];
  const l = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1e-9;
  const t = Math.min(1, Math.max(0, ((x - p.a[0]) * ab[0] + (y - p.a[1]) * ab[1] + (z - p.a[2]) * ab[2]) / l));
  return [Math.hypot(x - p.a[0] - ab[0] * t, y - p.a[1] - ab[1] * t, z - p.a[2] - ab[2] * t) - p.ra - (p.rb - p.ra) * t, t];
};

/** Four strongest bones for a point in the A-pose. */
export function boneWeights(prims, x, y, z) {
  const acc = new Map(), ds = prims.map((p) => primDist(p, x, y, z)[0]), lo = Math.min(...ds);
  prims.forEach((p, i) => acc.set(p.bone, (acc.get(p.bone) || 0) + Math.exp(-(ds[i] - lo) / 0.018)));
  const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s, e) => s + e[1], 0);
  return { idx: top.map((e) => e[0]), w: top.map((e) => e[1] / sum) };
}

export class Body {
  static async load(url = 'assets/patient') {
    const [info, buf] = await Promise.all([fetch(url + '.json').then((r) => r.json()), fetch(url + '.bin').then((r) => r.arrayBuffer())]);
    return new Body(info, buf);
  }

  constructor(info, buf) {
    const types = { float32: Float32Array, uint16: Uint16Array, int16: Int16Array, uint8: Uint8Array };
    const get = (n) => { const [at, size, type] = info.tables[n]; return new types[type](buf, at, size); };
    this.info = info; this.base = get('position'); this.n = this.base.length / 3;
    this.moves = Object.fromEntries(Object.entries(info.morphs).map(([n, scale]) => [n, { at: get(n + '.at'), by: get(n + '.by'), scale }]));
    this.B = Object.fromEntries(info.bones.map((b, i) => [b.name, i]));
    this.values = { sex: 'f', age: 25, muscle: 0, ...Object.fromEntries(Object.keys(FEATURES).map((n) => [n, 0])) };
    this.fat = 0; this.cm = usual('f', 25).cm; this.kg = 0; this.sx = this.sy = 1;
    this.breath = 0; this.mood = 'calm'; this.blinkAt = 2;
    this.root = new THREE.Group();
    this.bones = info.bones.map((b) => Object.assign(new THREE.Bone(), { name: b.name }));
    info.bones.forEach((b, i) => (b.parent < 0 ? this.root : this.bones[b.parent]).add(this.bones[i]));
    this.skeleton = new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4()));
    this.skin = this.bones.map(() => new THREE.Matrix4());

    const marks = get('marks'), n = this.n, mask = new Float32Array(n * 3), face = new Float32Array(n * 3), ear = this.ear = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const m = i * 5; ear[i] = marks[m + 4] / 255;
      mask[i * 3] = (marks[m] / 255) * (1 - ear[i]) - 0.5; mask[i * 3 + 1] = marks[m + 3] / 255 - ear[i]; // scalp; nails above 0, ears below 0; third is how covered the skin is, 0 to 1
      face[i * 3] = marks[m + 1] / 255; face[i * 3 + 1] = marks[m + 2];                                   // lips, part
    }
    // Where a beard grows: under the nose, round the mouth, along the jaw and up to the ears.
    const ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let i = 0; i < n; i++) {
      const x = Math.abs(this.base[i * 3]), y = this.base[i * 3 + 1], z = this.base[i * 3 + 2];
      const top = x < 0.03 ? 1.507 : x < 0.052 ? 1.507 - (x - 0.03) * 0.5 : 1.496 + (x - 0.052) * 2.4;
      face[i * 3 + 2] = i < 13380 ? ease(-0.004, 0.007, top - y) * ease(1.418, 1.434, y) * ease(0.02, 0.04, z) * (1 - face[i * 3]) * (1 - ear[i]) : 0;
    }
    this.hairy = Float32Array.from({ length: n }, (_, i) => mask[i * 3]); // scalp as recorded, before any balding
    this.skinCount = 13380; // points after this are tongue, eyes, lashes and teeth
    const geo = new THREE.BufferGeometry(), idx = get('index');
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.setAttribute('position', new THREE.BufferAttribute(this.base.slice(), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    geo.setAttribute('aRest', new THREE.BufferAttribute(this.base, 3));
    geo.setAttribute('aMask', new THREE.BufferAttribute(mask, 3));
    geo.setAttribute('aFace', new THREE.BufferAttribute(face, 3));
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(get('bones')), 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(get('weights'), 4, true));
    geo.morphTargetsRelative = true;
    geo.morphAttributes.position = [...info.expressions, 'breath'].map((name) => {
      const d = new Float32Array(n * 3), m = this.moves[name];
      for (let i = 0; i < m.at.length; i++) for (let c = 0; c < 3; c++) d[m.at[i] * 3 + c] = m.by[i * 3 + c] * m.scale;
      const a = new THREE.BufferAttribute(d, 3); a.name = name; return a;
    });
    this.mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
    this.mesh.name = 'body'; this.mesh.frustumCulled = false; this.mesh.updateMorphTargets();
    this.root.add(this.mesh); this.mesh.bind(this.skeleton, new THREE.Matrix4());
    this.scalp = []; // triangles hair can grow from
    for (let t = 0; t < idx.length; t += 3) if (mask[idx[t] * 3] > 0.12 && mask[idx[t + 1] * 3] > 0.12 && mask[idx[t + 2] * 3] > 0.12) this.scalp.push([idx[t], idx[t + 1], idx[t + 2]]);
    const count = info.caps.reduce((s, c) => s + (c.mid ? 1 : 2), 0) + 1;
    this.colliders = { n: count, cur: new Float64Array(count * 8), prev: null, group: null };
    this.person({});
  }

  /** Active shapes as [name, amount]. */
  #mix(fat = this.fat) {
    const { sex, age, muscle } = this.values, i = age < 10 ? 0 : age < 25 ? 1 : 2, t = (age - AGES[i]) / (AGES[i + 1] - AGES[i]), grown = Math.min(1, Math.max(0, (age - 10) / 15));
    const out = [[sex + AGES[i], 1 - t], [sex + AGES[i + 1], t]], build = fat < 0 ? 'thin' : 'heavy';
    out.push([`${sex}10${build}`, Math.min(1, Math.abs(fat)) * (1 - grown)], [`${sex}25${build}`, Math.min(1, Math.abs(fat)) * grown], [sex + '25obese', Math.max(0, fat - 1) * (0.5 + 0.5 * grown)], [sex + '25' + (muscle < 0 ? 'soft' : 'strong'), Math.abs(muscle) * grown]);
    for (const [n, [lo, hi]] of Object.entries(FEATURES)) { const v = this.values[n]; if (v) out.push([v < 0 ? lo : hi, Math.abs(v)]); }
    return out.filter((m) => m[1]);
  }

  set(name, v) { this.values[name] = v; this.person({}); }
  /** Change several face sliders at once. */
  face(values) { Object.assign(this.values, values); this.person({}); }

  /** Set sex ('f' or 'm'), age in years, height in cm, weight in kg. What you leave out stays as typical as it was. */
  person({ sex = this.values.sex, age = this.values.age, cm, kg }) {
    const was = usual(this.values.sex, this.values.age), now = usual(sex, age), moved = sex !== this.values.sex || age !== this.values.age;
    const plump = this.kg ? this.kg / (this.cm / 100) ** 2 / was.bmi : 1;
    Object.assign(this.values, { sex, age });
    this.cm = cm ?? now.cm * this.cm / was.cm;
    if (kg ?? (moved || !this.kg)) this.kg = kg ?? now.bmi * plump * (this.cm / 100) ** 2;
    this.usualCm = now.cm; this.#weigh(now.cm);
    this.reshape();
  }

  /** Find the build whose real volume gives the wanted weight (the body is about as dense as water). */
  #weigh(typical) {
    const q = this.scratch ||= new Float32Array(this.skinCount * 3), idx = this.mesh.geometry.index.array;
    const mass = (fat) => {
      this.#blend(this.#mix(fat), q);
      let v = 0, low = 9, top = -9;
      for (let i = 1; i < q.length; i += 3) { if (q[i] < low) low = q[i]; if (q[i] > top) top = q[i]; }
      for (let t = 0; t < idx.length; t += 3) {
        const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3; if (a >= q.length) continue;
        const ay = q[a + 1] - 1, by = q[b + 1] - 1, cy = q[c + 1] - 1;
        v += q[a] * (by * q[c + 2] - q[b + 2] * cy) + ay * (q[b + 2] * q[c] - q[b] * q[c + 2]) + q[a + 2] * (q[b] * cy - by * q[c]);
      }
      this.sy = this.cm / 100 / (top - low); this.sx = typical / 100 / (top - low) * (0.5 + 0.5 * this.cm / typical);
      return Math.abs(v) / 6 * 1000 * this.sx ** 2 * this.sy;
    };
    const xs = [-1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5], ys = xs.map(mass), most = ys.length - 1; this.kgRange = [ys[0], ys[most]];
    this.kg = Math.min(ys[most], Math.max(ys[0], this.kg));
    let i = 1; while (i < most && this.kg > ys[i]) i++;
    this.fat = xs[i - 1] + 0.5 * (this.kg - ys[i - 1]) / (ys[i] - ys[i - 1]); mass(this.fat);
    this.root.scale.set(this.sx, this.sy, this.sx);
  }

  #blend(mix, p) {
    p.set(p.length === this.base.length ? this.base : this.base.subarray(0, p.length));
    for (const [name, v] of mix) {
      const m = this.moves[name], k = v * m.scale;
      for (let i = 0; i < m.at.length; i++) { const o = m.at[i] * 3; if (o >= p.length) break; p[o] += m.by[i * 3] * k; p[o + 1] += m.by[i * 3 + 1] * k; p[o + 2] += m.by[i * 3 + 2] * k; }
    }
  }

  /** Apply the sliders to skin, skeleton and capsules. */
  reshape() {
    const mix = this.#mix(), geo = this.mesh.geometry, p = geo.attributes.position.array; this.#blend(mix, p);
    let low = Infinity, top = -Infinity; for (let i = 0; i < this.skinCount; i++) { low = Math.min(low, p[i * 3 + 1]); top = Math.max(top, p[i * 3 + 1]); }
    this.top = top; this.low = low; this.size = (top - low) / 1.659;
    geo.attributes.position.needsUpdate = true; geo.computeVertexNormals();
    const J = this.joints = this.info.joints.map((j) => j.slice());
    for (const [name, v] of mix) this.info.jointMoves[name]?.forEach((d, i) => { for (let c = 0; c < 3; c++) J[i][c] += d[c] * v; });
    this.info.bones.forEach((b, i) => {
      const q = b.parent < 0 ? [0, 0, 0] : J[b.parent];
      this.bones[i].position.set(J[i][0] - q[0], J[i][1] - q[1], J[i][2] - q[2]);
      this.skeleton.boneInverses[i].makeTranslation(-J[i][0], -J[i][1], -J[i][2]);
    });
    this.refit();
  }

  joint(name) { return this.joints[this.B[name]]; }

  /** Capsules for the current shape and breath, mirrored to both sides. */
  refit() {
    const mix = this.#mix(); if (this.breath) mix.push(['breath', this.breath]);
    this.prims = [];
    this.info.caps.forEach((c, i) => {
      const x = this.info.capFit[i].slice();
      for (const [name, v] of mix) { const d = this.info.capMoves[name]; if (d) for (let k = 0; k < 8; k++) x[k] += d[i][k] * v; }
      const g = GROUP[c.tag] || TORSO, P = { tag: c.tag, k: c.k, group: g, bone: this.B[c.bone], a: [x[0], x[1], x[2]], ra: x[3], b: [x[4], x[5], x[6]], rb: x[7] };
      this.prims.push(P);
      if (!c.mid) this.prims.push({ ...P, group: g === ARM_L ? ARM_R : g === LEG_L ? LEG_R : g, bone: this.B[c.bone.replace(/_l$/, '_r')], a: [-x[0], x[1], x[2]], b: [-x[4], x[5], x[6]] });
    });
  }

  setBreath(v) { this.breath = v; this.#morph('breath', v); this.refit(); }
  #morph(name, v) { const m = this.mesh; m.morphTargetInfluences[m.morphTargetDictionary[name]] = v; }

  /** Ease the face towards the chosen mood, with natural blinks. */
  express(t) {
    const m = this.mesh, d = m.morphTargetDictionary;
    for (const e of this.info.expressions) if (e !== 'blink') m.morphTargetInfluences[d[e]] += ((e === this.mood ? 1 : 0) - m.morphTargetInfluences[d[e]]) * 0.1;
    if (t > this.blinkAt + 0.2) this.blinkAt = t + 1.8 + 3 * Math.random();
    const shut = m.morphTargetInfluences[d.cough] || 0;
    this.#morph('blink', Math.max(0, 1 - Math.abs(t - this.blinkAt) / 0.1) * (1 - shut));
  }

  /** Back to the neutral pose the clothes are cut in; pose() then lowers the arms again. */
  armsOut() {
    for (const b of this.bones) b.rotation.set(0, 0, 0);
    this.root.position.y = -this.low * this.sy;
  }

  /** Aim for the pose at time t and glide towards it, so switching movement never yanks the clothes. */
  pose(t, motion) {
    const g = {}, at = (n) => (g[n] ||= [0, 0, 0]); let yaw = 0, lift = 0;
    const hip = this.prims.find((p) => p.tag === 'pelvis'), wide = Math.min(0.3, Math.max(0, hip.b[0] + hip.rb - 0.17 * this.size) * 2.5) + Math.max(0, 0.8 - this.size) * 0.4;
    at('upperarm_l')[2] = wide - 0.5; at('upperarm_r')[2] = 0.5 - wide; // wide hips hold the arms further out, and small children do so anyway
    at('lowerarm_l')[0] = at('lowerarm_r')[0] = 0.42;
    at('thigh_l')[2] = -0.06; at('thigh_r')[2] = 0.06; at('foot_l')[2] = 0.06; at('foot_r')[2] = -0.06;
    if (motion === 'walk') {
      const p = t * Math.PI * 2 * 0.85, s = Math.sin(p), c = Math.cos(p);
      at('thigh_l')[0] = -0.44 * s; at('thigh_r')[0] = 0.44 * s;
      at('calf_l')[0] = 0.06 + 0.85 * Math.max(0, c) ** 2; at('calf_r')[0] = 0.06 + 0.85 * Math.max(0, -c) ** 2;
      at('foot_l')[0] = 0.22 * s - 0.1 * Math.max(0, c); at('foot_r')[0] = -0.22 * s - 0.1 * Math.max(0, -c);
      at('upperarm_l')[0] = 0.4 * s; at('upperarm_r')[0] = -0.4 * s; at('lowerarm_l')[0] = at('lowerarm_r')[0] = 0.2;
      at('pelvis')[1] = 0.1 * s; at('spine_03')[1] = -0.18 * s; at('head')[1] = 0.07 * s;
      lift = 0.013 * Math.cos(2 * p) - 0.012;
    } else if (motion === 'turn') {
      const T = 2.2, k = Math.floor(t / T), u = Math.min(1, (t - k * T) / 0.75), dir = k % 2 ? 1 : -1;
      yaw = dir * (2 * u * u * (3 - 2 * u) - 1) * 0.95; at('head')[1] = dir * 0.3 * Math.sin(Math.PI * u);
    } else {
      const s = Math.sin(t * 0.9);
      at('spine_02')[2] = 0.012 * s; at('head')[2] = -0.02 * s; at('head')[1] = 0.05 * Math.sin(t * 0.37);
    }
    const k = 0.13, zero = [0, 0, 0];
    for (const b of this.bones) { const r = b.rotation, q = g[b.name] || zero; r.set(r.x + (q[0] - r.x) * k, r.y + (q[1] - r.y) * k, r.z + (q[2] - r.z) * k); }
    this.root.rotation.y += (yaw - this.root.rotation.y) * k;
    this.root.position.y += (lift - this.low * this.sy - this.root.position.y) * k;
  }

  /** Move an A-pose point to where the body has it now. */
  place(bw, x, y, z, out, o = 0) {
    let X = 0, Y = 0, Z = 0;
    for (let c = 0; c < bw.idx.length; c++) {
      const e = this.skin[bw.idx[c]].elements, w = bw.w[c];
      X += w * (e[0] * x + e[4] * y + e[8] * z + e[12]); Y += w * (e[1] * x + e[5] * y + e[9] * z + e[13]); Z += w * (e[2] * x + e[6] * y + e[10] * z + e[14]);
    }
    out[o] = X; out[o + 1] = Y; out[o + 2] = Z;
  }

  /** World-space capsules for cloth and hair to bump into (plus a face guard for hair). */
  updateColliders() {
    const c = this.colliders, r = this.sx;
    this.root.updateMatrixWorld(true);
    this.bones.forEach((x, i) => this.skin[i].multiplyMatrices(x.matrixWorld, this.skeleton.boneInverses[i]));
    const all = [...this.prims, this.guard()];
    const old = c.prev; c.prev = c.cur; c.cur = old || new Float64Array(c.n * 8);
    c.group = all.map((p) => p.group);
    const e = this.root.matrixWorld.elements, l = Math.hypot(e[0], e[1], e[2]); c.left = [e[0] / l, e[1] / l, e[2] / l]; // towards the patient's left
    all.forEach((p, i) => {
      const bw = { idx: [p.bone], w: [1] };
      this.place(bw, ...p.a, c.cur, i * 8); c.cur[i * 8 + 3] = p.ra * r;
      this.place(bw, ...p.b, c.cur, i * 8 + 4); c.cur[i * 8 + 7] = p.rb * r;
    });
  }

  /** Invisible shape in front of the face that keeps hair out of the eyes. */
  guard() {
    const p = this.mesh.geometry.attributes.position.array, o = 13606 * 3; let y = 0, z = 0; // middle of the left eye
    for (let i = 0; i < 72; i++) { y += p[o + i * 3 + 1] / 72; z += p[o + i * 3 + 2] / 72; }
    return { bone: this.B.head, group: FACE, k: 0.01, a: [0, y + 0.01, z - 0.03], ra: 0.056 * this.size ** 0.5, b: [0, y - 0.075 * this.size, z - 0.028], rb: 0.05 * this.size ** 0.5 };
  }

  /** Where hair grows: fn gets the recorded scalp value and the point on the neutral head. */
  thin(fn) {
    const m = this.mesh.geometry.attributes.aMask, b = this.base;
    for (let i = 0; i < this.skinCount; i++) m.setX(i, fn ? fn(this.hairy[i], b[i * 3], b[i * 3 + 1], b[i * 3 + 2]) : this.hairy[i]);
    m.needsUpdate = true;
  }

  /** Mark skin under clothing, 0 to 1. It is still drawn, but a little smaller and further back, so it can never poke through. */
  cover(fn) {
    const m = this.mesh.geometry.attributes.aMask, p = this.mesh.geometry.attributes.position;
    const { skinIndex: who, skinWeight: w } = this.mesh.geometry.attributes, head = this.B.head;
    for (let i = 0; i < this.skinCount; i++) {
      let own = 0; for (let k = 0; k < 4; k++) if (who.getComponent(i, k) === head) own += w.getComponent(i, k); // never the face: a toddler's chin rests on the collar
      m.setZ(i, own > 0.3 ? 0 : fn(p.getX(i), p.getY(i), p.getZ(i)));
    }
    m.needsUpdate = true;
  }
}

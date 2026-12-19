// Things the patient holds, drawn in the same ink. The inhaler stands upright with its mouthpiece towards the face (-z).
import * as THREE from 'three';
import { makeInkMaterial, outline } from './ink.js';
import { makeSdf, gradient } from './body.js';

/** A rounded block, w wide, h high, d deep. */
function block(w, h, d, r) {
  const s = new THREE.Shape(), x = w / 2, y = d / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
  return new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelSize: 0.0012, bevelThickness: 0.0012, bevelSegments: 2, curveSegments: 6 }).rotateX(-Math.PI / 2).translate(0, -h / 2, 0);
}

const inked = (geo, colour, line = 0.0016) => {
  const material = makeInkMaterial({ kind: 3 }), mesh = new THREE.Mesh(geo, material), holder = new THREE.Group(); material.uniforms.uSkin = { value: new THREE.Color(colour) };
  mesh.frustumCulled = false; holder.add(mesh); outline(mesh, line); return holder;
};

/** A plain clinic chair that fits whoever sits on it. */
export class Chair {
  constructor(scene) {
    const g = this.group = new THREE.Group(), slab = (w, h, d, r, colour) => inked(block(w, h, d, r), colour, 0.004); g.visible = false; this.size = 0; scene.add(g); // built for a half width, seat height and depth of 1
    this.seat = slab(0.46, 0.05, 0.46, 0.05, '#7fa7a2'); this.back = slab(0.44, 0.3, 0.035, 0.015, '#7fa7a2'); this.legs = [0, 1, 2, 3].map(() => inked(new THREE.CylinderGeometry(0.0125, 0.0125, 1, 12), '#b9bec4', 0.004)); this.posts = [0, 1].map(() => inked(new THREE.CylinderGeometry(0.0115, 0.0115, 1, 12), '#b9bec4', 0.004));
    g.add(this.seat, this.back, ...this.legs, ...this.posts);
  }
  follow(box, dt) {
    if (box) this.box = box; this.size += ((box ? 1 : 0) - this.size) * Math.min(1, dt * 10); const g = this.group, b = this.box; g.visible = this.size > 0.03; if (!g.visible) return;
    const w = b.x, d = (b.z1 - b.z0) / 2, z = (b.z0 + b.z1) / 2, f = b.f, under = b.y - 0.05 * f; g.position.set(0, 0, z); g.scale.setScalar(this.size);
    this.seat.scale.set(w / 0.23, f, d / 0.23); this.seat.position.y = b.y - 0.025 * f; this.back.scale.set(w / 0.23, f, f); this.back.position.set(0, b.y + 0.42 * f, -d - 0.05 * f); this.back.rotation.x = -0.12;
    this.legs.forEach((l, i) => { l.scale.set(f, under, f); l.position.set((i & 1 ? 1 : -1) * (w - 0.03 * f), under / 2, (i & 2 ? 1 : -1) * (d - 0.03 * f)); });
    this.posts.forEach((l, i) => { l.scale.set(f, 0.36 * f, f); l.position.set((i ? 1 : -1) * (w - 0.05 * f), b.y + 0.15 * f, -d - 0.005 * f); l.rotation.x = -0.12; });
  }
}

/** A stethoscope round the neck, laid over whatever is worn. */
export class Stethoscope {
  constructor(body) { this.body = body; body.scope = this; this.group = new THREE.Group(); this.group.visible = false; body.bones[body.B.spine_03].add(this.group); }
  show(on) { this.group.visible = on; if (on) this.fit(); }
  fit() {
    const { body, group } = this, f = body.size, J = (n) => body.joint(n), home = J('spine_03'), skin = makeSdf(body.prims.filter((p) => ['chest', 'shoulder', 'bust', 'belly', 'neck'].includes(p.tag))), n = [0, 0, 0];
    group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); group.clear();
    const off = (this.over || 0.046) * Math.min(1, f), on = (x, y, z, o = off) => { const p = [x * f, y, z * f]; for (let i = 0; i < 12; i++) { const d = skin(...p) - o; gradient(skin, ...p, n); for (let c = 0; c < 3; c++) p[c] -= n[c] * d * 0.8; } return new THREE.Vector3(p[0] - home[0], p[1] - home[1], p[2] - home[2]); };
    const y = J('clavicle_l')[1], half = (s, low) => [on(0.05 * s, y + 0.075 * f, -0.06), on(0.078 * s, y + 0.06 * f, 0), on(0.088 * s, y + 0.015 * f, 0.06), on(0.085 * s, y - 0.06 * f, 0.11), on(0.08 * s, y - low * f, 0.13)], A = half(1, 0.15), B = half(-1, 0.2);
    const tube = (pts, r, colour) => group.add(inked(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 8, r * f, 8), colour)), nape = on(0, y + 0.085 * f, -0.09), dark = '#2c3440', steel = '#c3c8ce';
    tube([...A.slice().reverse(), nape, ...B], 0.0058, dark);
    const end = A[4], l = end.clone().add(new THREE.Vector3(-0.022 * f, -0.085 * f, 0.004)), r = end.clone().add(new THREE.Vector3(0.022 * f, -0.085 * f, 0.004)); for (const e of [l, r]) tube([end, end.clone().lerp(e, 0.5).add(new THREE.Vector3((e.x - end.x) * 0.35, 0, 0)), e], 0.0032, steel);
    const bell = inked(new THREE.CylinderGeometry(0.021 * f, 0.019 * f, 0.011 * f, 24).rotateX(Math.PI / 2), steel); bell.position.copy(B[4]).add(new THREE.Vector3(0, -0.016 * f, 0.004)); group.add(bell);
    // Every ring of the tube can be lifted off the body on its own, so the whole lies on whatever the cloth does under it.
    const count = 11 * 8 + 1, c = new THREE.Vector3(), way = [0, 0, 0], path = new THREE.CatmullRomCurve3([...A.slice().reverse(), nape, ...B]); this.f = f; this.hint = new Map();
    this.rings = Array.from({ length: count }, (_, k) => { path.getPointAt(k / (count - 1), c); gradient(skin, c.x + home[0], c.y + home[1], c.z + home[2], way); return { c: c.clone(), n: new THREE.Vector3(...way).normalize(), up: 0 }; });
    this.parts = group.children.map((h, k) => { const mesh = h.children.find((o) => !o.userData.isOutline), g = mesh.geometry, m = new Float32Array(g.attributes.position.count * 3); for (let i = 2; i < m.length; i += 3) m[i] = -0.05; g.setAttribute('aMask', new THREE.BufferAttribute(m, 3)); g.attributes.position.setUsage(THREE.DynamicDrawUsage); return { g, base: g.attributes.position.array.slice(), ring: k === 0 ? null : k === 3 ? count - 1 : 0 }; }); // a hair nearer
  }
  /** Lie on the outermost clothes as they hang now. */
  ride(stack) {
    if (!this.group.visible || !this.rings) return; const bone = this.body.bones[this.body.B.spine_03], M = bone.matrixWorld, p = new THREE.Vector3(), d = new THREE.Vector3(), { rings, f } = this, want = new Float64Array(rings.length), top = new Float32Array(rings.length), far = (0.05 * f) ** 2;
    for (const q of stack) {
      if (q.spec.waist || q.spec.head === 'cap') continue; const { from, to } = q.web(), P = q.soft.pos, n = q.soft.n, arm = q.mesh.geometry.attributes.aMask.array; let near = this.hint.get(q); const first = !near; if (first) this.hint.set(q, near = new Int32Array(rings.length));
      rings.forEach((r, k) => {
        p.copy(r.c).applyMatrix4(M); d.copy(r.n).transformDirection(M); const at = (j) => (P[j * 3] - p.x) ** 2 + (P[j * 3 + 1] - p.y) ** 2 + (P[j * 3 + 2] - p.z) ** 2; let j = near[k], e = at(j);
        if (first) for (let i = 0; i < n; i++) { const x = at(i); if (x < e) { e = x; j = i; } }
        for (let turn = 0; turn < 12; turn++) { const a = j; for (let i = from[a]; i < from[a + 1]; i++) { const x = at(to[i]); if (x < e) { e = x; j = to[i]; } } if (a === j) break; }
        near[k] = j;
        for (let i = from[j] - 1; i < from[j + 1]; i++) { const v = i < from[j] ? j : to[i]; if (!q.spec.head && arm[v * 3 + 1] > 0) continue; /* folded arms lie over the tube, not under it */ const x = P[v * 3] - p.x, y = P[v * 3 + 1] - p.y, z = P[v * 3 + 2] - p.z, out = x * d.x + y * d.y + z * d.z; if (x * x + y * y + z * z - out * out < far * 0.36 && out < 0.07 * f) { want[k] = Math.max(want[k], out + 0.007 * f); if (q.spec.layer > 2) top[k] = 1; } }
      });
    }
    // Where a folded forearm or hand lies on the tube, the tube goes behind it.
    const under = rings.map(() => false); for (const s of ['l', 'r']) {
      const { bones, B } = this.body, e = bones[B['lowerarm_' + s]].getWorldPosition(new THREE.Vector3()), h = bones[B['hand_' + s]].getWorldPosition(new THREE.Vector3()), arm = new THREE.Line3(e, h.clone().lerp(e, -0.55)), q = new THREE.Vector3();
      rings.forEach((r, k) => { p.copy(r.c).applyMatrix4(M); d.copy(r.n).transformDirection(M); arm.closestPointToPoint(p, true, q).sub(p); const out = q.dot(d); if (out > -0.03 * f && out < 0.14 * f && q.lengthSq() - out * out < (0.045 * f) ** 2) { under[k] = true; want[k] = 0; } });
    }
    const last = rings.length - 1; for (let turn = 0; turn < 3; turn++) { const w = want.slice(); for (let k = 0; k <= last; k++) want[k] = Math.max(turn ? 0 : w[k], (w[Math.max(0, k - 1)] + w[k] + w[Math.min(last, k + 1)]) / 3); }
    rings.forEach((r, k) => { r.up += (want[k] - r.up) * 0.35; let on = 0; for (let i = Math.max(0, k - 3); i <= Math.min(last, k + 3); i++) on = Math.max(on, top[i]); r.lie = under[k] ? 1.4 : on ? -0.85 : -0.05; }); // over a scarf, which is itself drawn nearer, the tube must be too
    for (const { g, base, ring } of this.parts) {
      const a = g.attributes.position.array, m = g.attributes.aMask.array, v = base.length / 3; for (let i = 0; i < v; i++) { const r = rings[ring ?? Math.floor(i / 9)]; a[i * 3] = base[i * 3] + r.n.x * r.up; a[i * 3 + 1] = base[i * 3 + 1] + r.n.y * r.up; a[i * 3 + 2] = base[i * 3 + 2] + r.n.z * r.up; m[i * 3 + 2] = r.lie; } g.attributes.aMask.needsUpdate = true; g.attributes.position.needsUpdate = true;
    }
  }
}

export class Inhaler {
  constructor(body) {
    const g = this.group = new THREE.Group(); this.body = body; this.size = 0; g.visible = false;
    const part = (geo, colour) => {
      const material = makeInkMaterial({ kind: 3 }), mesh = new THREE.Mesh(geo, material), holder = new THREE.Group(); material.uniforms.uSkin = { value: new THREE.Color(colour) };
      mesh.frustumCulled = false; holder.add(mesh); outline(mesh, 0.0016); g.add(holder); return holder;
    };
    part(block(0.027, 0.058, 0.026, 0.009), '#2f6fb5').position.y = -0.006; // the blue reliever case
    const spout = part(block(0.024, 0.036, 0.017, 0.006), '#2f6fb5'); spout.rotation.x = -Math.PI / 2 - 0.12; spout.position.set(0, -0.03, -0.028);
    this.can = part(new THREE.CylinderGeometry(0.0103, 0.0103, 0.05, 20), '#c9ccd2'); body.bones[body.B.hand_r].add(g);
  }
  /** Shown or put away, and how far the can is pressed down (0 to 1). */
  show(on, dt, press, mover) {
    this.size += ((on ? 1 : 0) - this.size) * Math.min(1, dt * 12); const g = this.group, { body } = this, k = this.size; g.visible = k > 0.02; if (!g.visible) return;
    g.position.copy(mover.grip.at); g.quaternion.copy(mover.grip.turn); g.scale.set(k / body.sx, k / body.sy, k / body.sx); this.can.position.y = 0.033 - 0.005 * press;
  }
}

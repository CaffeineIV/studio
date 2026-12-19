// Small position-based physics, shared by cloth and hair.
// Many tiny sub-steps with one solver pass each: stable and not stretchy.
export const DT = 1 / 60, SUB = 8;
const H = DT / SUB, MAXC = 6, ARM_L = 4, ARM_R = 8;
export const TRUNK = 128; // flag in `hits`: cloth of the trunk, which arms only push inwards

export class Soft {
  constructor(n) {
    this.n = n;
    this.pos = new Float64Array(n * 3); this.prev = new Float64Array(n * 3); this.vel = new Float64Array(n * 3);
    this.nor = new Float32Array(n * 3);
    this.w = new Float64Array(n).fill(1);       // 0 = held in place
    this.hits = new Int32Array(n).fill(-1);     // which body parts this point can touch (bit mask)
    this.margin = new Float64Array(n).fill(0.008);
    this.target = new Float64Array(n * 3);      // where held points must go, or what hair springs back to
    this.pull = new Float64Array(n);            // spring-back strength per sub-step (hair)
    this.links = [];                            // [a, b, rest, softness]
    this.drag = 2; this.friction = 0.5; this.gravity = 9.8;
    this.cand = new Int32Array(n * MAXC); this.count = new Uint8Array(n);
    this.carry = null;                          // how far each point is moved along with the body this step (hair)
    this.room = null; this.loose = 0; this.snug = 1;           // how far each point may stray from `target` (cloth), extra slack while it is being pulled, and how much of the leash is left (layers keep close together on a chair)
    this.grab = null;                           // { i, x, y, z }
  }

  freeze() {
    const l = this.links.sort((a, b) => (a[3] >= 1) - (b[3] >= 1)), n = l.length; // stretch links first, then folds
    this.tight = l.filter((x) => x[3] < 1).length;
    this.la = new Int32Array(n); this.lb = new Int32Array(n); this.lr = new Float64Array(n); this.ls = new Float64Array(n);
    l.forEach(([a, b, r, s], i) => { this.la[i] = a; this.lb[i] = b; this.lr[i] = r; this.ls[i] = s; });
    this.links = null;
    this.prev.set(this.pos); this.target.set(this.pos);
  }

  step(col, wind) {
    const { pos, prev, vel, w, nor, la, lb, lr, ls, target, pull, n, carry } = this;
    this.loose = this.grab ? 0.45 : Math.max(0, this.loose - DT * 1.1); this.#near(col);
    const start = Float64Array.from(pos), lerp = new Float64Array(col.n * 8), move = new Float64Array(col.n * 8);
    for (let i = 0; i < move.length; i++) move[i] = (col.cur[i] - col.prev[i]) / SUB;
    const gi = this.grab ? this.grab.i : -1, air = this.drag, fall = this.gravity * H, wx = wind[0], wy = wind[1], wz = wind[2];
    const cap = (v) => (v > 6 ? 6 : v < -6 ? -6 : v);
    for (let s = 1; s <= SUB; s++) {
      const u = s / SUB;
      for (let i = 0; i < lerp.length; i++) lerp[i] = col.prev[i] + (col.cur[i] - col.prev[i]) * u;
      for (let i = 0, o = 0; i < n; i++, o += 3) {
        prev[o] = pos[o]; prev[o + 1] = pos[o + 1]; prev[o + 2] = pos[o + 2];
        if (i === gi) {
          pos[o] = start[o] + (this.grab.x - start[o]) * u; pos[o + 1] = start[o + 1] + (this.grab.y - start[o + 1]) * u; pos[o + 2] = start[o + 2] + (this.grab.z - start[o + 2]) * u;
          continue;
        }
        if (w[i] === 0) {
          for (let c = 0; c < 3; c++) pos[o + c] = start[o + c] + (target[o + c] - start[o + c]) * u;
          continue;
        }
        // Air pushes along the surface normal: gives both billowing and natural drag.
        let vx = vel[o], vy = vel[o + 1] - fall, vz = vel[o + 2];
        if (air) {
          const nx = nor[o], ny = nor[o + 1], nz = nor[o + 2], a = (nx * (wx - vx) + ny * (wy - vy) + nz * (wz - vz)) * air * H;
          vx += nx * a; vy += ny * a; vz += nz * a;
        }
        if (carry) for (let c = 0; c < 3; c++) prev[o + c] = pos[o + c] += carry[o + c] / SUB;
        const x = pos[o], y = pos[o + 1], z = pos[o + 2], k = pull[i];
        pos[o] = x + cap(vx * 0.9985) * H + (target[o] - x) * k;
        pos[o + 1] = y + cap(vy * 0.9985) * H + (target[o + 1] - y) * k;
        pos[o + 2] = z + cap(vz * 0.9985) * H + (target[o + 2] - z) * k;
      }
      // Folding resistance and contact only need every other sub-step.
      const even = (s & 1) === 0, links = even ? la.length : this.tight;
      for (let k = 0; k < links; k++) {
        const i = la[k], j = lb[k], wi = i === gi ? 0 : w[i], wj = j === gi ? 0 : w[j], sum = wi + wj;
        if (sum === 0) continue;
        const a = i * 3, b = j * 3, dx = pos[a] - pos[b], dy = pos[a + 1] - pos[b + 1], dz = pos[a + 2] - pos[b + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9, f = (d - lr[k]) / (d * (sum + ls[k]));
        pos[a] -= dx * f * wi; pos[a + 1] -= dy * f * wi; pos[a + 2] -= dz * f * wi;
        pos[b] += dx * f * wj; pos[b + 1] += dy * f * wj; pos[b + 2] += dz * f * wj;
      }
      if (even && this.room) this.#leash(gi);
      if (even) { this.#collide(lerp, move, gi, col); if (col.box && this.room) this.#seat(col.box); }
      for (let o = 0; o < n * 3; o++) vel[o] = (pos[o] - prev[o]) / H;
    }
  }

  /** Two light passes over the threads, without adding speed: after points were moved from outside. */
  relax() {
    const { pos, w, la, lb, lr, tight } = this, gi = this.grab ? this.grab.i : -1;
    for (let turn = 0; turn < 2; turn++) for (let k = 0; k < tight; k++) {
      const i = la[k], j = lb[k], wi = i === gi ? 0 : w[i], wj = j === gi ? 0 : w[j], sum = wi + wj; if (!sum) continue;
      const a = i * 3, b = j * 3, dx = pos[a] - pos[b], dy = pos[a + 1] - pos[b + 1], dz = pos[a + 2] - pos[b + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9; if (d < lr[k] * 1.05) continue;
      const f = (d - lr[k]) / (d * sum); pos[a] -= dx * f * wi; pos[a + 1] -= dy * f * wi; pos[a + 2] -= dz * f * wi; pos[b] += dx * f * wj; pos[b + 1] += dy * f * wj; pos[b + 2] += dz * f * wj;
    }
  }

  /** Cloth that was pulled, hooked or knotted always finds its way back: past its leash a point is drawn home, without gaining speed. */
  #leash(gi) {
    const { pos, prev, w, target, room, loose, snug, n } = this;
    for (let i = 0, o = 0; i < n; i++, o += 3) {
      if (w[i] === 0 || i === gi) continue;
      const x = target[o] - pos[o], y = target[o + 1] - pos[o + 1], z = target[o + 2] - pos[o + 2], d = Math.sqrt(x * x + y * y + z * z), far = d - room[i] * snug - loose; if (far <= 0) continue;
      const k = 0.3 * far / d; pos[o] += x * k; pos[o + 1] += y * k; pos[o + 2] += z * k; prev[o] += x * k; prev[o + 1] += y * k; prev[o + 2] += z * k;
    }
  }

  // Once per step, list the few body parts close enough to matter for each point.
  #near(col) {
    const { pos, cand, count, hits, n } = this, c = col.cur, S = 0.035, ball = new Float64Array(col.n * 4), group = Int32Array.from(col.group);
    for (let j = 0, o = 0; j < col.n; j++, o += 8) { // bounding sphere per body part, for a quick reject
      ball[j * 4] = (c[o] + c[o + 4]) / 2; ball[j * 4 + 1] = (c[o + 1] + c[o + 5]) / 2; ball[j * 4 + 2] = (c[o + 2] + c[o + 6]) / 2;
      ball[j * 4 + 3] = (Math.hypot(c[o + 4] - c[o], c[o + 5] - c[o + 1], c[o + 6] - c[o + 2]) / 2 + Math.max(c[o + 3], c[o + 7]) + S) ** 2;
    }
    for (let i = 0; i < n; i++) {
      count[i] = 0;
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      for (let j = 0; j < col.n && count[i] < MAXC; j++) {
        if (!(group[j] & hits[i])) continue;
        const b = j * 4, ex = x - ball[b], ey = y - ball[b + 1], ez = z - ball[b + 2];
        if (ex * ex + ey * ey + ez * ez > ball[b + 3]) continue;
        const o = j * 8, bx = c[o + 4] - c[o], by = c[o + 5] - c[o + 1], bz = c[o + 6] - c[o + 2], px = x - c[o], py = y - c[o + 1], pz = z - c[o + 2];
        let t = (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1e-9); t = t < 0 ? 0 : t > 1 ? 1 : t;
        const R = c[o + 3] + (c[o + 7] - c[o + 3]) * t + S, qx = px - bx * t, qy = py - by * t, qz = pz - bz * t;
        if (qx * qx + qy * qy + qz * qz < R * R) cand[i * MAXC + count[i]++] = j;
      }
    }
  }

  /** The seat of a chair: a box that cloth lies on or hangs round. */
  #seat(b) {
    const { pos, prev, w, n } = this, m = 0.006, top = b.y + m, deep = b.y - 0.05 * b.f - m;
    for (let i = 0, o = 0; i < n; i++, o += 3) {
      const x = pos[o], y = pos[o + 1], z = pos[o + 2]; if (w[i] === 0 || y > top || y < deep || Math.abs(x) > b.x + m || z > b.z1 + m || z < b.z0 - m) continue;
      const up = top - y, side = b.x + m - Math.abs(x), fore = b.z1 + m - z, aft = z - b.z0 + m, least = Math.min(up, side, fore, aft), s = Math.sign(x) || 1;
      if (least === up) { pos[o + 1] = top; pos[o] += (prev[o] - x) * 0.4; pos[o + 2] += (prev[o + 2] - z) * 0.4; } else if (least === side) pos[o] = s * (b.x + m); else if (least === fore) pos[o + 2] = b.z1 + m; else pos[o + 2] = b.z0 - m;
    }
  }

  #collide(c, move, gi, { group, away }) {
    const { pos, prev, w, cand, count, margin, friction, n, hits, loose } = this;
    for (let i = 0; i < n; i++) {
      if (w[i] === 0 || i === gi) continue;
      const p = i * 3;
      for (let k = 0; k < count[i]; k++) {
        const o = cand[i * MAXC + k] * 8, bx = c[o + 4] - c[o], by = c[o + 5] - c[o + 1], bz = c[o + 6] - c[o + 2];
        const px = pos[p] - c[o], py = pos[p + 1] - c[o + 1], pz = pos[p + 2] - c[o + 2];
        let t = (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz || 1e-9); t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = px - bx * t, qy = py - by * t, qz = pz - bz * t, d = Math.sqrt(qx * qx + qy * qy + qz * qz) || 1e-9;
        const deep = c[o + 3] + (c[o + 7] - c[o + 3]) * t + margin[i] - d;
        if (deep <= 0) continue;
        const nx = qx / d, ny = qy / d, nz = qz / d;
        if (hits[i] & TRUNK && group[o / 8] & (ARM_L | ARM_R) && (loose > 0.01 || nx * away[o / 8 * 3] + ny * away[o / 8 * 3 + 1] + nz * away[o / 8 * 3 + 2] > -0.2)) continue; // and not at all while it falls back into place
        pos[p] += nx * deep; pos[p + 1] += ny * deep; pos[p + 2] += nz * deep;
        // Friction against the moving body, limited by how hard it presses.
        let rx = pos[p] - prev[p] - move[o] - (move[o + 4] - move[o]) * t, ry = pos[p + 1] - prev[p + 1] - move[o + 1] - (move[o + 5] - move[o + 1]) * t, rz = pos[p + 2] - prev[p + 2] - move[o + 2] - (move[o + 6] - move[o + 2]) * t;
        const rn = rx * nx + ry * ny + rz * nz; rx -= nx * rn; ry -= ny * rn; rz -= nz * rn;
        const f = Math.min(1, friction * deep / (Math.sqrt(rx * rx + ry * ry + rz * rz) || 1e-9));
        pos[p] -= rx * f; pos[p + 1] -= ry * f; pos[p + 2] -= rz * f;
      }
    }
  }
}

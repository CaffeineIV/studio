// Wind as a moving field: gusts come and go, and waves of faster air travel downwind, so hair and
// cloth ripple one part after another instead of all swinging together.
export class Wind {
  constructor() { this.speed = 1; this.from = -60; this.t = 0; this.extra = [0, 0, 0]; } // m/s, degrees round the patient

  tick(dt) {
    const t = this.t += dt, a = this.from * Math.PI / 180;
    this.gust = Math.max(0.15, 0.8 + 0.34 * Math.sin(t * 0.83) + 0.22 * Math.sin(t * 2.1 + 1) + 0.12 * Math.sin(t * 4.7 + 2));
    this.dx = -Math.sin(a); this.dz = -Math.cos(a); // 0 degrees blows into the patient's face
  }

  /** Air speed at a point, written into out. */
  at(x, y, z, out) {
    const s = this.speed * this.gust, p = 13 * (x * this.dx + z * this.dz) - 6.5 * this.t, along = s * (1 + 0.38 * Math.sin(p + y * 7)), side = s * 0.3 * Math.sin(p * 1.6 + y * 11 + 1);
    out[0] = this.dx * along - this.dz * side + this.extra[0];
    out[1] = s * (0.1 + 0.24 * Math.sin(p * 1.27 + y * 5 + 2)) + this.extra[1];
    out[2] = this.dz * along + this.dx * side + this.extra[2];
    return out;
  }
}

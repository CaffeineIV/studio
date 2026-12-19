// Ready-made faces and a way to make up new ones. Values are the face sliders in body.js (-1 to 1; head
// shapes and origins 0 to 1). `thick` is the weight of the eyebrows and `iris` the colour of the eyes.
import { FEATURES, SHAPES } from './body.js';

export const IRIS = ['#2b1308', '#4a2812', '#6b4a1e', '#5d6b3a', '#4f6f86', '#6c7a80'];
export const FACES = {
  plain: { label: 'Plain', v: {} },
  soft: { label: 'Round and soft', thick: 0.85, v: { round: 0.9, cheeks: 0.6, nose: 0.3, tip: 0.5, lips: 0.4, chin: -0.5, bridge: -0.5, eyes: 0.3 } },
  lean: { label: 'Long and lean', thick: 1, v: { oblong: 0.7, length: 0.6, cheeks: -0.8, bones: 0.5, nose: -0.5, nlong: 0.7, bridge: 0.6, lips: -0.4, mouth: 0.2, jaw: -0.3, european: 0.6 }, iris: 4 },
  square: { label: 'Square jaw', thick: 1.35, v: { square: 0.9, jaw: 0.8, chin: 0.6, brow: 0.7, cheeks: -0.3, gap: -0.2, mouth: 0.5, lips: -0.2, length: -0.2 }, iris: 2 },
  heart: { label: 'Heart-shaped', thick: 0.8, v: { heart: 1, jaw: -0.7, bones: 0.6, eyes: 0.6, forehead: 0.5, nose: -0.6, tip: 0.5, lips: 0.5, mouth: -0.2, nlong: -0.4 }, iris: 3 },
  cheekbones: { label: 'High cheekbones', thick: 0.75, v: { diamond: 0.8, asian: 1, bones: 0.9, cheeks: -0.1, lids: -0.4, tilt: 0.4, bridge: -0.5, nose: 0.1, length: -0.2 } },
  broad: { label: 'Broad and warm', thick: 1.1, v: { african: 1, round: 0.3, nose: 0.7, lips: 0.7, mouth: 0.5, bones: 0.4, bridge: -0.3, forehead: 0.3, gap: 0.3 } },
  fine: { label: 'Fine and angular', thick: 0.9, v: { african: 0.8, oval: 0.8, length: 0.4, bones: 0.8, cheeks: -0.5, lips: 0.4, nose: -0.2, jaw: -0.4, tilt: 0.3, forehead: 0.4 } },
  eagle: { label: 'Strong nose', thick: 1.45, v: { oval: 0.6, bridge: 1, nlong: 0.6, nose: 0.2, tip: -0.6, brow: 0.5, gap: -0.4, lids: -0.2, chin: 0.2, lips: 0.2, european: 0.5 } },
  pear: { label: 'Heavy jaw', thick: 1.15, v: { pear: 1, jaw: 0.4, cheeks: 0.7, eyes: -0.5, nose: 0.6, forehead: -0.4, lips: -0.2, ears: 0.5 }, iris: 2 },
  bright: { label: 'Wide-eyed', thick: 0.9, v: { oval: 0.5, eyes: 0.9, lids: 0.6, gap: 0.5, brow: -0.6, nlong: -0.5, tip: 0.6, mouth: -0.3, ears: 0.6, chin: -0.2, european: 0.4 }, iris: 4 },
  stern: { label: 'Deep-set eyes', thick: 1.3, v: { oblong: 0.5, brow: 1, lids: -0.6, eyes: -0.4, tilt: -0.5, lips: -0.6, mouth: 0.4, bones: 0.3, nlong: 0.3, chin: 0.5 }, iris: 5 },
};
// Beards. len = thickness (m), long = extra length at the chin, stubble = 0 to 1, tache = moustache, jaw = grows along the jaw,
// drop / rise = how far the cheek and neck lines are trimmed, strap = only the edge of the jaw, chin = half width of a chin beard, ring = joined to the moustache.
const MAN = { sex: 'm', from: 18 };
export const BEARDS = {
  none: { label: 'Clean shaven' },
  stubble: { ...MAN, label: 'Light stubble', stubble: 0.35 },
  heavy: { ...MAN, label: 'Heavy stubble', stubble: 1 },
  boxed: { ...MAN, label: 'Short, boxed', len: 0.004, tache: true, jaw: true, drop: 0.011, rise: 0.012 },
  full: { ...MAN, label: 'Full', len: 0.008, tache: true, jaw: true },
  long: { ...MAN, label: 'Long and full', len: 0.013, long: 0.036, tache: true, jaw: true },
  strap: { ...MAN, label: 'Chin strap', len: 0.0035, jaw: true, strap: true, rise: 0.006 },
  goatee: { ...MAN, label: 'Goatee', len: 0.007, long: 0.01, chin: 0.021 },
  circle: { ...MAN, label: 'Circle beard', len: 0.005, tache: true, chin: 0.034, ring: true },
  vandyke: { ...MAN, label: 'Moustache and goatee', len: 0.006, long: 0.012, tache: true, chin: 0.018 },
  tache: { ...MAN, label: 'Moustache', len: 0.005, tache: true },
  tachestubble: { ...MAN, label: 'Moustache and stubble', len: 0.005, tache: true, stubble: 0.6 },
};
/** A beard as the numbers the shader wants: uBeard, uJaw, uChin. */
export const beard = (name) => { const b = BEARDS[name], on = (x) => (x ? 1 : 0); return [[b.len || 0, b.long || 0, b.stubble || 0, on(b.tache)], [on(b.jaw), b.drop || 0, b.rise || 0, on(b.strap)], [b.chin || 0, on(b.ring)]]; };
export const MAKEUP = { sex: 'f', from: 13 };

const empty = () => Object.fromEntries(Object.keys(FEATURES).map((n) => [n, 0]));
/** A named face as { v, thick, iris }, with every slider filled in. */
export const face = (name) => { const f = FACES[name]; return { v: { ...empty(), ...f.v }, thick: f.thick ?? 1, iris: IRIS[f.iris ?? 0] }; };

/** A new face: one or two head shapes, a mix of origins, and each feature spread like real people (mostly mild, some strong). */
export function randomFace(random = Math.random) {
  const v = empty(), pick = (list) => list[Math.floor(random() * list.length)], bell = () => random() + random() + random() - 1.5, heads = SHAPES.slice(0, 7), races = SHAPES.slice(7);
  v[pick(heads)] += 0.35 + 0.45 * random(); const two = pick(heads); v[two] = Math.max(v[two], 0.35 * random());
  const a = pick(races), b = pick(races), share = 0.4 + 0.6 * random(); v[a] = share; if (b !== a) v[b] = (1 - share) * random();
  for (const n of Object.keys(FEATURES)) if (!SHAPES.includes(n)) v[n] = Math.round(Math.max(-1, Math.min(1, bell() * 0.8)) * 100) / 100;
  return { v, thick: 0.75 + 0.7 * random(), iris: random() < 0.55 ? IRIS[0] : pick(IRIS) };
}

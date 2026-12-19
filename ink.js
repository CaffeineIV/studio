// Ink look: 3-band toon shading + screen-space hatching + inverted-hull outline.
// Draws the body, simulated cloth and hair.
import * as THREE from 'three';

const deformChunks = /* glsl */ `
  #include <beginnormal_vertex>
  #include <morphinstance_vertex>
  #include <morphnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
`;

// The scalp is pushed out into a solid cap of hair, and the jaw into a beard. Both are drawn in the same places by `frag`.
const shapes = /* glsl */ `
  uniform vec3 uFade; // taper: see left() in hair.js
  float left(vec3 p) { return uFade.y > 0.0 ? (p.y - uFade.x - uFade.z * (min(p.z, 0.08) - 0.045) + 1.5 * max(0.0, p.z - 0.08)) / uFade.y : 9.0; }
  // Beards (BEARDS in faces.js), in metres on the neutral head. uBeard: thickness, extra length at the chin, stubble, moustache.
  // uJaw: 1 = along the jaw, how far the cheek line drops, how far the neck line rises, 1 = only a strap. uChin: half width of a chin beard, 1 = joined to the moustache.
  uniform vec4 uBeard, uJaw; uniform vec2 uChin; uniform float uCap;
  float jaw(vec3 p, float drop, float rise, float strap) { // how far inside the beard a point is; below 0 is outside
    float ax = abs(p.x), side = smoothstep(0.135, 0.062, p.z), low = 1.43 + rise + 0.024 * smoothstep(0.1, 0.05, p.z) + 0.034 * smoothstep(0.068, 0.04, p.z);
    float top = mix(mix(1.499, 1.4875, smoothstep(0.02, 0.05, ax)), 1.53, side * side) - drop * (1.0 - 0.5 * side);
    top = mix(top, mix(1.461, 1.4815, smoothstep(0.125, 0.075, p.z)) + 0.05 * smoothstep(0.085, 0.066, p.z), strap);
    float back = mix(0.044, 0.0615, smoothstep(1.48, 1.508, p.y)), burn = min(p.z - back, mix(0.083, 0.078, smoothstep(1.52, 1.56, p.y)) - p.z); // the sideburn runs up into the hair, or tapers off on a bald head
    burn = min(burn, (uCap > 0.0 ? 1.566 : 1.532) - p.y);
    return min(min(max(top - p.y, min(burn, p.y - 1.49)), p.y - low), min(p.z - back, 0.085 - ax));
  }
  float tache(vec3 p) {
    float ax = abs(p.x), low = 1.4935 - 0.0125 * smoothstep(0.014, 0.032, ax);
    return min(min(1.5085 - 0.16 * ax - 7.0 * ax * ax - p.y, p.y - low), min(0.0355 - ax, p.z - 0.1));
  }
  float chin(vec3 p) {
    float ax = abs(p.x), wide = uChin.x * (1.0 - 0.3 * smoothstep(1.455, 1.474, p.y)) * mix(0.8, 1.0, smoothstep(1.437, 1.45, p.y));
    float d = min(min(wide - ax, p.y - 1.437), min(1.4735 - p.y, p.z - 0.1));
    d = max(d, min(min(0.0065 - ax, 1.479 - p.y), p.y - 1.46));                       // under the lip
    return max(d, uChin.y > 0.5 ? min(min(ax - 0.0265, 0.0375 - ax), min(min(p.y - 1.446, 1.495 - p.y), p.z - 0.1)) : -1.0);
  }
  float grown(vec3 p, float lips, float ear) { // the solid part
    float d = -1.0;
    if (uBeard.x > 0.0 && p.y > 1.4 && p.z > 0.0) {
      if (uJaw.x > 0.5) d = jaw(p, uJaw.y, uJaw.z, uJaw.w);
      if (uChin.x > 0.0) d = max(d, chin(p));
      if (uBeard.w > 0.5) d = max(d, tache(p)); else if (uJaw.x > 0.5) d = min(d, max(1.479 - p.y, abs(p.x) - 0.04)); // bare above the mouth
    }
    return min(d, min((0.45 - lips) * 0.03, (0.35 - ear) * 0.05));
  }
`;
const growth = /* glsl */ `
  ${shapes}
  vec3 growth(vec3 mask, vec3 face, vec3 rest, vec3 normal) {
    vec3 by = normal * uCap * smoothstep(0.0, 0.42, mask.x) * mix(0.22, 1.0, smoothstep(0.0, 1.9, left(rest)));
    if (face.y > 0.5) return by;
    float full = smoothstep(0.0, 0.009, grown(rest, face.x, max(0.0, -mask.y))), tip = smoothstep(0.045, 0.005, abs(rest.x)) * smoothstep(1.478, 1.447, rest.y) * smoothstep(0.066, 0.115, rest.z);
    return by + (normal * uBeard.x * mix(1.0, 0.45, smoothstep(1.535, 1.555, rest.y)) + vec3(0.0, -1.0, 0.12) * uBeard.y * tip) * full;
  }
  // Skin under clothes sits a little inside its true place; under long hair the ears lie flat.
  vec3 tuck(vec3 mask, vec3 rest, vec3 normal) { return -normal * 0.007 * min(mask.z, 1.4) - vec3(sign(rest.x) * uTuck * max(0.0, abs(rest.x) - 0.066) * smoothstep(0.0, 0.6, -mask.y), 0.0, 0.0); }
`;
// Covered skin is drawn as if 4.5 cm further away, so cloth always wins over it; covered trousers 2.7 cm, so the top wins over
// them; teeth and tongue 1.3 cm, so closed lips win over them.
const behind = (amount) => /* glsl */ `
    { vec4 back = projectionMatrix * vec4(mvPosition.xy, mvPosition.z - (${amount}), 1.0); gl_Position.z = back.z / back.w * gl_Position.w; }
`;

const vert = /* glsl */ `
  #include <common>
  #include <morphtarget_pars_vertex>
  #include <skinning_pars_vertex>
  attribute vec3 aRest, aMask, aFace;
  uniform float uKind, uTuck, uSize;
  varying vec3 vN, vRest, vMask, vFace;
  varying vec2 vUv;
  ${growth}
  void main() {
    ${deformChunks}
    if (uKind < 0.5) transformed += growth(aMask, aFace, aRest, normalize(objectNormal)) + tuck(aMask, aRest, normalize(objectNormal));
    #include <skinning_vertex>
    #include <project_vertex>
    ${behind('(uKind < 0.5 ? 0.045 : 0.027) * aMask.z + 0.013 * step(2.5, aFace.y) * step(uKind, 0.5)')}
    vN = normalize(transformedNormal);
    vUv = uv;
    vRest = aRest; vMask = aMask; vFace = aFace;
  }
`;

const frag = /* glsl */ `
  uniform vec3 uLightDir;   // view space
  uniform vec2 uGaze;       // where the eyes turn: left, up (radians)
  uniform vec3 uInk, uTint, uSkin, uHair, uUnder, uWarm, uShadow, uTrim, uBrow, uComb, uIris;
  uniform float uTime, uBoil, uPeriod, uHatch, uScalp, uCombBack, uMakeup, uLash, uLips, uAge, uTop;
  uniform float uKind;      // 0 body, 1 cloth, 2 hair
  uniform float uStyle;     // 1 gown, 2 pyjama top, 3 T-shirt, 4 trousers, 5 white coat, 6 scrub top, 7 scarf, 8 plain, 9 buttoned shirt, 10 niqab
  ${shapes}
  varying vec3 vN, vRest, vMask, vFace;
  varying vec2 vUv;
  const vec3 EYE = vec3(0.02888, 1.55332, 0.11814); // left eye, in the neutral body

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  // One family of wobbly hand-drawn lines at angle a; width grows with darkness d (0..1).
  float hatch(vec2 p, float a, float d, float seed, float bend) {
    vec2 r = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;
    float wob = (noise(r * vec2(0.02, 0.6) + seed) - 0.5) * 1.6;
    float f = fract((r.y + wob + bend) / uPeriod);
    float w = clamp(d, 0.0, 1.0) * 0.55;
    if (w < 0.02) return 0.0;
    float broken = step(0.18, noise(r * vec2(0.035, 0.9) + seed * 7.0));
    return (1.0 - smoothstep(w - 0.08, w + 0.08, abs(f - 0.5) * 2.0)) * broken;
  }
  // Crisp line / area helpers in metres, antialiased by pixel size.
  float under(float d) { float w = fwidth(d) * 0.75 + 1e-6; return 1.0 - smoothstep(-w, w, d); }

  // Short separate hairs, staggered like brush strokes; size = room for one hair, d = how much of it is filled. Far away they melt into a tone.
  float hairs(vec2 q, vec2 size, float d) {
    q /= size; float nth = floor(q.x); q.y += hash(vec2(nth, 3.0)) * 9.0; float k = floor(q.y); vec2 f = fract(q) - 0.5; f.x += (hash(vec2(nth, k)) - 0.5) * 0.35 + f.y * 0.3 * (hash(vec2(k, nth)) - 0.5);
    float far = smoothstep(0.35, 0.9, fwidth(q.x)), w = 0.5 * d * (1.0 - 1.1 * max(0.0, abs(f.y) - 0.1)), soft = clamp(fwidth(q.x), 0.05, 0.4);
    return mix(1.0 - smoothstep(w - soft, w + soft, abs(f.x)), d * 0.8, far);
  }

  void main() {
    vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
    float ndl = dot(n, normalize(uLightDir));
    float boil = floor(uTime * 8.0) * uBoil;
    vec2 p = gl_FragCoord.xy + vec2(hash(vec2(boil, 1.0)), hash(vec2(boil, 2.0))) * 3.0;

    vec3 base = uSkin; float skin = 0.0, line = 0.0, glint = 0.0, hairy = 0.0, strand = 1.0;
    if (uKind < 0.5) {
      skin = 1.0;
      float ax = abs(vRest.x), dx = ax - EYE.x, dy = vRest.y - EYE.y, part = vFace.y;
      if (part > 0.5) {
        skin = 0.0;
        if (part < 1.5) {                                    // eyeball
          vec2 look = uGaze * 0.0135; dx = vRest.x - sign(vRest.x) * EYE.x - look.x; float dyLid = dy; dy -= look.y;
          float d = length(vec2(dx, dy));
          base = mix(vec3(0.9, 0.87, 0.82), uIris, under(d - 0.0062));
          line = max(under(abs(d - 0.0062) - 0.0005), under(d - 0.0028));
          glint = under(length(vec2(dx + 0.0022, dy - 0.0024)) - 0.0013);
          base *= 1.0 - 0.3 * smoothstep(0.002, 0.0065, dyLid);  // the lid's shadow
        } else if (part < 2.5) {                             // lashes: only a soft upper line unless made up
          if (dy < 0.0 && uMakeup < 0.5) discard;
          base = uSkin * 0.3; line = max(uLash, uMakeup);
        }
        else base = part < 3.5 ? vec3(0.86, 0.82, 0.74) : vec3(0.5, 0.13, 0.12);
      } else {
        base = mix(base, uSkin * mix(vec3(0.93, 0.68, 0.64), vec3(0.88, 0.32, 0.32), uMakeup), max(uLips, uMakeup * 0.9) * smoothstep(0.3, 0.75, vFace.x));
        base = mix(base, uSkin * vec3(1.08, 0.92, 0.88) + 0.03, smoothstep(0.4, 0.6, vMask.y) * 0.7);
        if (vRest.z > 0.09 && dy > 0.0 && dy < 0.05) {       // brows: solid, with hairs showing only at the edge
          float u = dx + 0.0185, arch = uBrow.z - uBrow.y * (dx - 0.004) * (dx - 0.004) + 0.05 * dx;
          float hairs = abs(fract((dx * 1.1 - dy * 0.8) * 300.0 + noise(vec2(dx * 500.0, 3.0))) - 0.5) * 2.0;
          float brow = max(abs(dy - arch) - uBrow.x * smoothstep(-0.004, 0.006, u) * (1.0 - 0.75 * smoothstep(0.016, 0.039, u)), max(-u, u - 0.039)) + 0.0013 * (hairs - 0.35);
          base = mix(base, mix(uHair * 0.62, uSkin * 0.3, 0.25), 0.92 * under(brow));
        }
        if (uAge > 0.01 && vRest.z > 0.06) {                 // lines that come with age
          float w = 0.00035 + 0.0004 * uAge, old = 0.0;
          for (int i = 0; i < 3; i++) {
            float k = float(i), y = dy - 0.041 - 0.0095 * k + 0.0016 * sin(vRest.x * 95.0 + k * 2.0);
            old = max(old, under(abs(y) - w * (1.0 - smoothstep(0.012, 0.034 - 0.004 * k, ax))) * smoothstep(0.25 * k, 0.25 * k + 0.5, uAge));
          }
          float q = (1.517 - vRest.y) / 0.04;                // nose to mouth corner
          if (q > 0.0 && q < 1.0) old = max(old, under(abs(ax - 0.0195 - 0.0135 * q - 0.0035 * sin(q * 3.14)) - w * 1.5 * sin(q * 3.14)));
          float bag = length(vec2(dx / 0.0165, (dy + 0.003) / 0.0125));
          if (dy < -0.008) old = max(old, 0.7 * under(abs(bag - 1.0) * 0.0125 - w));
          if (dx > 0.021 && dx < 0.032) old = max(old, 0.8 * smoothstep(0.4, 1.0, uAge) * under(abs(abs(dy - 0.001) - (dx - 0.019) * 0.45) - w * (1.0 - smoothstep(0.024, 0.032, dx))));
          base = mix(base, uSkin * vec3(0.45, 0.28, 0.25), old * (0.35 + 0.45 * uAge));
        }
        if (uBeard.x + uBeard.z > 0.0 && vRest.y > 1.4 && vRest.z > 0.0) {
          float ear = max(0.0, -vMask.y), round = atan(vRest.x, vRest.z - 0.03), rough = noise(vec2(round * 90.0, vRest.y * 260.0));
          float there = min(jaw(vRest, -0.007, 0.0, 0.0), min((0.45 - vFace.x) * 0.04, (0.35 - ear) * 0.05)), up = tache(vRest);
          vec2 q = vec2(round * 0.1, vRest.y); if (up > 0.0) q = vec2(vRest.y + 0.3 * abs(vRest.x), vRest.x); // a moustache is combed sideways
          there = max(there, min(3.0 * up, (0.45 - vFace.x) * 0.04));
          if (uBeard.z > 0.0 && there > 0.0) {               // stubble: an ashy shadow in the colour of the hair, and short hairs. Always darker than the skin
            float soft = smoothstep(0.0, 0.026, there), light = dot(uSkin, vec3(0.3, 0.6, 0.1)), full = soft * mix(0.42, 0.72, uBeard.z);
            vec3 ash = mix(light * vec3(0.94, 0.96, 1.22), uHair, 0.55), hair = uHair; ash *= min(1.0, 0.5 * light / dot(ash, vec3(0.3, 0.6, 0.1))); hair *= min(1.0, 0.28 * light / dot(hair, vec3(0.3, 0.6, 0.1)));
            base = mix(base, ash, full); base = mix(base, hair, soft * hairs(q + 0.0012 * (vec2(noise(vRest.xy * 900.0), noise(vRest.yx * 900.0 + 7.0)) - 0.5), vec2(0.0019, 0.0023), mix(0.2, 0.42, uBeard.z) * (0.6 + 0.8 * rough))); skin *= 1.0 - full;
          }
          float d = grown(vRest, vFace.x, ear), solid = under(0.0035 * (rough - 0.45) - d);
          if (solid > 0.0) {
            float tone = hairs(q, vec2(0.0034, 0.013), 0.5);
            base = mix(base, uHair * (0.9 + 0.2 * rough), solid); hairy = solid; strand = 1.0 - tone;
          }
        }
        // Plain underclothes: shorts, and a short top unless it is a man. The belly shows as skin.
        float vest = max(max(0.745 - vRest.y, ax - 0.215), vRest.y - 0.935);
        if (uTop > 0.5) vest = min(vest, max(max(1.125 - vRest.y, ax - 0.215 + 0.55 * max(0.0, vRest.y - 1.12)), vRest.y - 1.255 - 1.1 * max(0.0, ax - 0.05)));
        float worn = under(vest); base = mix(base, uUnder, worn); skin *= 1.0 - worn;
        line = max(line, 0.8 * under(abs(vest) - 0.0012));
        vec3 c = uCombBack > 1.5 ? vec3(0.0, vRest.y - uComb.y, vRest.z - uComb.z) : vRest - uComb;                              // strands on the cap run from the crown, or to the tie
        float turn = uCombBack > 1.5 ? atan(c.y, c.z) + 0.3 * step(0.0, vRest.x) : uCombBack > 0.5 ? atan(c.x, c.y) : atan(c.x, c.z), fine = noise(vec2(turn * 26.0, 1.0));
        float scalp = under((0.1 * (fine - 0.6) - vMask.x) * 0.03) * uScalp;
        float clipped = 0.0;
        if (uFade.y > 0.0 && scalp > 0.0) {                  // a soft taper: hair down to its line, only shorter there, so a little skin shows between the hairs
          clipped = 1.0 - smoothstep(0.2, 1.7, left(vRest)); float edge = smoothstep(0.0, 0.3, vMask.x), thick = mix(0.62 + 0.3 * edge, 1.0, 1.0 - clipped);
          vec2 q = vec2(atan(vRest.x, vRest.z - 0.02) * 0.085 + 0.2 * vRest.y, vRest.y);
          base = mix(base, mix(uHair, mix(uSkin * 0.62, uHair, 0.4 + 0.4 * edge) * 1.12, clipped), scalp);
          base = mix(base, uHair * 0.5, scalp * mix(0.6, 1.0, clipped) * hairs(q, vec2(0.0032, 0.0095), thick * 0.62));
        } else base = mix(base, uHair, scalp);
        if (scalp > 0.5) { hairy = 1.0; strand = abs(fract(turn * 9.0 + 0.5 * fine) - 0.5) * 2.0 + 0.4 * noise(vec2(turn * 12.0, length(c) * 60.0)); strand = mix(strand, 1.0, clipped); }
        if (uCombBack > 1.5) line = max(line, 0.8 * scalp * under(ax - 0.0011)); // the parting between two ties
        skin *= 1.0 - hairy;
      }
    } else if (uKind < 1.5) {
      base = uTint;
      float edge = vMask.x, sleeve = vMask.y, ax = abs(vRest.x); bool front = vRest.z > 0.0;
      #define IS(k) (abs(uStyle - k) < 0.5)
      if (IS(1.0)) {                                         // small woven diamonds
        vec2 q = sleeve > 0.0 ? vRest.zy : vec2(atan(vRest.x, vRest.z * 1.5) * 0.17, vRest.y);
        q = q / 0.043; q.x += 0.5 * mod(floor(q.y), 2.0); q = fract(q) - 0.5;
        base = mix(base, uTrim, 0.85 * (1.0 - smoothstep(0.1, 0.1 + 1.5 * fwidth(vRest.y) / 0.043, abs(q.x) + abs(q.y))));
      }
      float band = IS(4.0) ? 0.028 : IS(5.0) ? 0.012 : IS(8.0) ? 0.022 : IS(7.0) || IS(10.0) ? 0.009 : 0.016;
      if (IS(1.0) || IS(2.0)) base = mix(base, uTrim, under(edge - band));
      if (IS(6.0)) base = mix(base, base * 0.78, under(edge - band));
      line = max(line, (IS(7.0) || IS(10.0) ? 0.45 : 0.8) * under(abs(edge - band) - 0.0007));
      if (!IS(4.0) && !IS(7.0) && !IS(10.0)) line = max(line, 0.75 * under(abs(sleeve) - 0.0009) * step(1.2, vRest.y));
      if (IS(7.0) || IS(10.0)) {                             // folds of the scarf, wrapped across under the chin; vUv = from between the eyes, in metres
        vec2 q = vUv; float low = smoothstep(-0.085, -0.125, q.y), veil = IS(10.0) ? step(0.074 - 0.12 * q.y, abs(q.x)) : 1.0;
        if (front) for (int i = 0; i < 6; i++) { float k = float(i), c = q.y + 0.145 + 0.028 * k - (0.5 + 0.08 * k) * q.x - 1.5 * q.x * q.x - 0.004 * sin(q.x * 40.0 + k * 2.0), at = 0.02 * sin(k * 2.4);
          line = max(line, 0.75 * low * veil * under(abs(c) - 0.0012 * (1.0 - smoothstep(0.05 + 0.008 * k, 0.12 + 0.01 * k, abs(q.x - at))))); }
        if (IS(10.0) && front) {                             // the band tied round the forehead, and the veil that hangs from it
          float band = abs(q.y - 0.05 + 1.1 * q.x * q.x), side = abs(q.x) - 0.07 + 0.12 * min(0.0, q.y);
          float seam = max(under(band - 0.0011), step(q.y, 0.05) * under(abs(side) - 0.0011)); line = max(line, 0.9 * seam); base = mix(base, base * 1.35 + 0.02, seam * 0.0 + step(q.y, 0.05 - 1.1 * q.x * q.x) * under(side) * 0.55);
        }
      }
      if ((IS(2.0) || IS(9.0)) && front) {                   // button front
        line = max(line, 0.9 * under(abs(vRest.x + 0.013) - 0.0008));
        vec2 b = vec2(vRest.x, mod(vRest.y - 0.89, 0.095) - 0.0475);
        float r = length(b); base = mix(base, uTrim, under(r - 0.0065)); line = max(line, under(abs(r - 0.0068) - 0.001));
      }
      if (IS(9.0) && front && vRest.y > 1.24) {              // a folded collar
        float c = edge - 0.034 + 0.4 * max(0.0, 1.31 - vRest.y); base = mix(base, min(vec3(1.0), base * 1.12 + 0.04), under(c)); line = max(line, 0.9 * under(abs(c) - 0.0009));
      }
      if ((IS(5.0) || IS(6.0)) && front && sleeve < 0.0) {   // pockets: one on the chest, two at the hips
        vec2 q = abs(vec2(vRest.x - 0.092, vRest.y - 1.185)) - vec2(0.036, 0.042);
        float pocket = max(q.x, q.y); line = max(line, 0.8 * under(abs(pocket) - 0.0008)); line = max(line, 0.8 * under(abs(vRest.y - 1.213) - 0.0006) * under(pocket));
        vec2 h = abs(vec2(ax - 0.118, vRest.y - (IS(5.0) ? 0.85 : 0.9))) - vec2(0.05, IS(5.0) ? 0.075 : 0.055);
        float big = max(h.x, h.y); line = max(line, 0.8 * under(abs(big) - 0.0008));
        if (IS(5.0)) { // a pen, and the lapels
          vec2 n = abs(vec2(vRest.x - 0.108, vRest.y - 1.226)) - vec2(0.0032, 0.016); float pen = max(n.x, n.y); base = mix(base, vec3(0.16, 0.25, 0.5), under(pen)); line = max(line, under(abs(pen) - 0.0007));
          float t = clamp((vRest.y - 1.12) / 0.22, 0.0, 1.0), lapel = edge - 0.062 * sqrt(t) * (1.0 - 0.45 * smoothstep(0.75, 1.0, t)); if (vRest.y > 1.12) line = max(line, under(abs(lapel) - 0.0011));
          line = max(line, 0.9 * step(1.12, vRest.y) * under(lapel) * under(abs(vRest.y - 1.315 + 0.35 * (ax - 0.07)) - 0.0009)); // the notch
          if (vRest.y < 1.1 && vRest.x > 0.0) { vec2 b = vec2(edge - 0.024, mod(vRest.y - 0.76, 0.12) - 0.06); line = max(line, under(abs(length(b) - 0.006) - 0.001)); }
        }
      }
      if (!gl_FrontFacing && !(IS(5.0) && edge > 0.028 && vRest.y > 1.1)) base *= 0.62;                     // inside of the cloth
    } else if (uKind < 2.5) {
      float id = floor((vUv.x + 5.0) / 10.0), across = vUv.x - 10.0 * id;
      hairy = 1.0; base = uHair * (0.86 + 0.3 * hash(vec2(id, 4.0)));
      // A few long strokes per section, starting and ending at different heights.
      float nth = floor(across * 2.2 + 0.5 + id * 0.37), from = hash(vec2(id, nth)) * 0.5;
      strand = mix(1.0, abs(fract(across * 2.2 + id * 0.37) - 0.5) * 2.0, smoothstep(from, from + 0.12, vUv.y) * (1.0 - smoothstep(from + 0.35, from + 0.55, vUv.y)));
    }

    // Three bands with hand-cut edges.
    float edgeN = (noise(p * 0.025) - 0.5) * 0.05;
    float mid = 1.0 - smoothstep(0.28 + edgeN, 0.34 + edgeN, ndl);
    float deep = 1.0 - smoothstep(-0.22 + edgeN, -0.16 + edgeN, ndl);

    // Warm key light, cool coloured shadows, warm glow at the shadow edge on skin.
    vec3 lit = base * uWarm;
    vec3 shade = base * mix(vec3(1.0), uShadow, 0.6) * 0.8;
    if (uKind < 0.5 && vFace.y > 2.5) shade = base * 0.7;    // no violet shadows inside the mouth
    vec3 col = mix(lit, shade, mid);
    col = mix(col, shade * 0.66, deep * 0.75);
    float term = mid * (1.0 - smoothstep(0.0, 0.22, 0.31 - ndl)) * skin;
    col += vec3(0.22, 0.04, 0.015) * term * uSkin;

    vec3 inkCol = mix(base * 0.28 * uShadow + uInk * 0.35, uInk, deep * 0.5);
    if (hairy > 0.5) {
      // Hair: flat tones, a soft ring of light round the head, and a few strokes along the strands.
      col = mix(base * 1.12, base * vec3(0.52, 0.48, 0.58), mid); col = mix(col, base * 0.34, deep * 0.8);
      float halo = smoothstep(0.5, 0.62, n.y + 0.14 * strand) * (1.0 - smoothstep(0.72, 0.84, n.y + 0.1 * strand)) * smoothstep(0.15, 0.4, ndl);
      col = mix(col, base * 1.75 + 0.07, halo * 0.75);
      float w = 0.1 + 0.16 * mid;
      col = mix(col, base * 0.22, (1.0 - smoothstep(w, w + 0.14, strand)) * (0.35 + 0.65 * uHatch));
    } else {
      // Hatching bends round the form. The face keeps clean flat shadows.
      float bend = (n.x * 9.0 - n.y * 5.0) * uPeriod * (uKind > 0.5 ? 0.25 : 0.5), face = uKind < 0.5 ? smoothstep(1.43, 1.45, vRest.y) : 0.0;
      float ink = max(hatch(p, 0.785, mid * 0.42 * (1.0 - face), 1.0, bend), hatch(p, -0.6, deep * mix(0.75, 0.3, face), 5.0, -bend));
      if (uKind < 0.5 && vFace.y > 0.5) ink = 0.0;
      col = mix(col, inkCol, ink * uHatch);
    }
    col = mix(col, uInk, line);
    col = mix(col, vec3(1.0), glint);

    // Ink where the surface turns away.
    float rim = 1.0 - smoothstep(0.05, 0.17, abs(n.z));
    col = mix(col, uInk, rim * (hairy > 0.5 ? 0.55 : uKind > 0.5 ? 0.85 : 0.7));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

const outlineVert = /* glsl */ `
  #include <common>
  #include <morphtarget_pars_vertex>
  #include <skinning_pars_vertex>
  uniform float uWidth, uBody, uTuck, uSize;
  uniform vec3 uLightDir;
  attribute vec3 aRest, aMask, aFace;
  ${growth}
  void main() {
    ${deformChunks}
    #include <skinning_vertex>
    // Thin towards the light, heavy on the shadow side, like a pressed pen.
    float pen = mix(0.45, 1.25, smoothstep(0.6, -0.6, dot(normalize(transformedNormal), uLightDir)));
    pen *= 0.88 + 0.12 * sin(position.x * 41.0 + position.y * 29.0);
    transformed += normalize(objectNormal) * (uWidth * uSize * pen * step(aFace.y, 0.5));
    if (uBody > 0.5) transformed += growth(aMask, aFace, aRest, normalize(objectNormal));
    if (uBody > 0.5) transformed += tuck(aMask, aRest, normalize(objectNormal));
    #include <project_vertex>
    float mouth = uBody * (1.0 - smoothstep(0.75, 1.0, length((aRest.xy - vec2(0.0, 1.486)) / vec2(0.036, 0.022)))) * step(0.05, aRest.z); // or its corners show black
    ${behind('(uBody > 0.5 ? 0.045 : 0.027) * aMask.z + 0.012 * uSize * mouth')}
  }
`;

const OUTLINE_FRAG = `
  uniform vec3 uInk;
  void main() {
    gl_FragColor = vec4(uInk, 1.0);
    #include <colorspace_fragment>
  }
`;

export const inkUniforms = {
  uLightDir: { value: new THREE.Vector3(0.5, 0.6, 0.6) },
  uTrim: { value: new THREE.Color('#fbe9d8') },
  uScalp: { value: 1 }, // uSize below: lines get finer on small children
  uInk: { value: new THREE.Color('#161514') },
  uSpot: { value: new THREE.Color('#ff6f59') },
  uCloth: { value: new THREE.Color('#3f5a73') },
  uSkin: { value: new THREE.Color('#c98d6a') },
  uHair: { value: new THREE.Color('#3a2318') },
  uCoat: { value: new THREE.Color('#f3f7ff') }, uScarf: { value: new THREE.Color('#5f7f9c') }, uTop: { value: 1 }, // uTop: 1 = wears a top under the clothes
  uUnder: { value: new THREE.Color('#e6ddd0') },
  uWarm: { value: new THREE.Color('#fff2e0') },
  uShadow: { value: new THREE.Color('#6a5aa8') },
  uBrow: { value: new THREE.Vector3(0.0028, 13, 0.0215) }, // half thickness, arch, height above the eye
  uGaze: { value: new THREE.Vector2() },
  uIris: { value: new THREE.Color('#2b1308') },
  uLash: { value: 0.4 }, uLips: { value: 0.45 }, uMakeup: { value: 0 }, uAge: { value: 0 },
  uBeard: { value: new THREE.Vector4() }, uJaw: { value: new THREE.Vector4() }, uChin: { value: new THREE.Vector2() }, uCap: { value: 0.007 }, uTuck: { value: 0 }, uSize: { value: 1 }, uComb: { value: new THREE.Vector3() }, uCombBack: { value: 0 }, uFade: { value: new THREE.Vector3() },
  uHatch: { value: 0.7 },
  uTime: { value: 0 },
  uBoil: { value: 1 },
  uPeriod: { value: 5.0 },
};

const TINTS = { spot: 'uSpot', cloth: 'uCloth', coat: 'uCoat', scarf: 'uScarf' };
export function makeInkMaterial({ kind = 0, style = 0, tint = 'spot' } = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag,
    uniforms: { ...inkUniforms, uKind: { value: kind }, uStyle: { value: style }, uTint: inkUniforms[TINTS[tint]] },
    side: kind === 1 ? THREE.DoubleSide : THREE.FrontSide,
  });
}

export function makeOutlineMaterial(width, body = false) {
  return new THREE.ShaderMaterial({
    vertexShader: outlineVert,
    fragmentShader: OUTLINE_FRAG,
    uniforms: { uInk: inkUniforms.uInk, uLightDir: inkUniforms.uLightDir, uCap: inkUniforms.uCap, uFade: inkUniforms.uFade, uBeard: inkUniforms.uBeard, uJaw: inkUniforms.uJaw, uChin: inkUniforms.uChin, uTuck: inkUniforms.uTuck, uSize: inkUniforms.uSize, uWidth: { value: width }, uBody: { value: body ? 1 : 0 } },
    side: THREE.BackSide,
  });
}

/** Add the ink outline: a twin that shares geometry, skeleton and morph values. */
export function outline(m, width, body = false) {
  const material = makeOutlineMaterial(width, body);
  const line = m.isSkinnedMesh ? new THREE.SkinnedMesh(m.geometry, material) : new THREE.Mesh(m.geometry, material);
  if (m.isSkinnedMesh) line.bind(m.skeleton, m.bindMatrix);
  if (m.morphTargetInfluences) { line.morphTargetInfluences = m.morphTargetInfluences; line.morphTargetDictionary = m.morphTargetDictionary; }
  line.position.copy(m.position); line.quaternion.copy(m.quaternion); line.scale.copy(m.scale);
  line.name = m.name; line.frustumCulled = false; line.userData.isOutline = true;
  m.userData.outline = line; m.parent.add(line);
  return line;
}

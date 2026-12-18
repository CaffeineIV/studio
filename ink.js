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

// The scalp is pushed out into a solid cap of hair, and the jaw into a beard.
const growth = /* glsl */ `
  float growth(vec3 mask, vec3 face) { return uCap * smoothstep(0.0, 0.42, mask.x) + 0.008 * step(0.75, uBeard) * smoothstep(0.35, 0.95, face.z); }
  // Skin under clothes sits a little inside its true place; under long hair the ears lie flat.
  vec3 tuck(vec3 mask, vec3 rest, vec3 normal) { return -normal * 0.007 * mask.z - vec3(sign(rest.x) * uTuck * max(0.0, abs(rest.x) - 0.066) * smoothstep(0.0, 0.6, -mask.y), 0.0, 0.0); }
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
  uniform float uKind, uCap, uBeard, uTuck, uSize;
  varying vec3 vN, vRest, vMask, vFace;
  varying vec2 vUv;
  ${growth}
  void main() {
    ${deformChunks}
    if (uKind < 0.5) transformed += normalize(objectNormal) * growth(aMask, aFace) + tuck(aMask, aRest, normalize(objectNormal));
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
  uniform vec3 uInk, uSpot, uCloth, uSkin, uHair, uUnder, uWarm, uShadow, uTrim, uBrow, uComb, uIris;
  uniform float uTime, uBoil, uPeriod, uHatch, uScalp, uCombBack, uMakeup, uLash, uLips, uAge, uBeard;
  uniform float uKind;      // 0 body, 1 cloth, 2 hair
  uniform float uStyle;     // 1 gown, 2 pyjama top, 3 T-shirt, 4 trousers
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
          float d = length(vec2(dx, dy));
          base = mix(vec3(0.9, 0.87, 0.82), uIris, under(d - 0.0062));
          line = max(under(abs(d - 0.0062) - 0.0005), under(d - 0.0028));
          glint = under(length(vec2(vRest.x - sign(vRest.x) * EYE.x + 0.0022, dy - 0.0024)) - 0.0013);
          base *= 1.0 - 0.3 * smoothstep(0.002, 0.0065, dy);  // the lid's shadow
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
        if (uBeard > 0.01) {
          float grain = noise(vRest.xy * 1500.0), full = step(0.75, uBeard);
          float rough = noise(vec2(atan(vRest.x, vRest.z - 0.03) * 70.0, vRest.y * 60.0));
          float solid = under((0.42 - vFace.z + 0.3 * (rough - 0.5)) * 0.02);
          base = mix(base, mix(uSkin * 0.62, uHair, 0.45), (1.0 - full) * smoothstep(0.1, 0.9, vFace.z) * (0.45 + 0.4 * step(0.6, grain)));
          base = mix(base, uHair, full * solid); hairy = full * solid;
          strand = abs(fract(atan(vRest.x, vRest.z - 0.03) * 22.0 + rough * 0.7) - 0.5) * 2.0;
        }
        // Plain underclothes, so the body is never bare under a lifted hem.
        float vest = max(max(0.715 - vRest.y, ax - 0.215 + 0.55 * max(0.0, vRest.y - 1.12)), vRest.y - 1.255 - 1.1 * max(0.0, ax - 0.05));
        float worn = under(vest); base = mix(base, uUnder, worn); skin *= 1.0 - worn;
        line = max(line, 0.8 * under(abs(vest) - 0.0012));
        vec3 c = uCombBack > 1.5 ? vec3(0.0, vRest.y - uComb.y, vRest.z - uComb.z) : vRest - uComb;                              // strands on the cap run from the crown, or to the tie
        float turn = uCombBack > 1.5 ? atan(c.y, c.z) + 0.3 * step(0.0, vRest.x) : uCombBack > 0.5 ? atan(c.x, c.y) : atan(c.x, c.z), fine = noise(vec2(turn * 26.0, 1.0));
        float scalp = under((0.1 * (fine - 0.6) - vMask.x) * 0.03) * uScalp; base = mix(base, uHair, scalp);
        if (scalp > 0.5) { hairy = 1.0; strand = abs(fract(turn * 9.0 + 0.5 * fine) - 0.5) * 2.0 + 0.4 * noise(vec2(turn * 12.0, length(c) * 60.0)); }
        if (uCombBack > 1.5) line = max(line, 0.8 * scalp * under(ax - 0.0011)); // the parting between two ties
        skin *= 1.0 - hairy;
      }
    } else if (uKind < 1.5) {
      base = uStyle > 3.5 ? uCloth : uSpot;
      float edge = vMask.x, sleeve = vMask.y;
      if (uStyle < 1.5) {                                    // small woven diamonds
        vec2 q = sleeve > 0.0 ? vRest.zy : vec2(atan(vRest.x, vRest.z * 1.5) * 0.17, vRest.y);
        q = q / 0.043; q.x += 0.5 * mod(floor(q.y), 2.0); q = fract(q) - 0.5;
        base = mix(base, uTrim, 0.85 * (1.0 - smoothstep(0.1, 0.1 + 1.5 * fwidth(vRest.y) / 0.043, abs(q.x) + abs(q.y))));
      }
      float band = uStyle > 3.5 ? 0.028 : 0.016;
      if (uStyle < 3.5) base = mix(base, uTrim, under(edge - band) * (uStyle > 2.5 ? 0.0 : 1.0));
      line = max(line, 0.8 * under(abs(edge - band) - 0.0007));
      if (uStyle < 3.5) line = max(line, 0.75 * under(abs(sleeve) - 0.0009) * step(1.2, vRest.y));
      if (uStyle > 1.5 && uStyle < 2.5 && vRest.z > 0.0) {   // button front
        line = max(line, 0.9 * under(abs(vRest.x + 0.013) - 0.0008));
        vec2 b = vec2(vRest.x, mod(vRest.y - 0.89, 0.095) - 0.0475);
        float r = length(b); base = mix(base, uTrim, under(r - 0.0065)); line = max(line, under(abs(r - 0.0068) - 0.001));
      }
      if (!gl_FrontFacing) base *= 0.62;                     // inside of the cloth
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
  uniform float uWidth, uBody, uCap, uBeard, uTuck, uSize;
  uniform vec3 uLightDir;
  attribute vec3 aRest, aMask, aFace;
  ${growth}
  void main() {
    ${deformChunks}
    #include <skinning_vertex>
    // Thin towards the light, heavy on the shadow side, like a pressed pen.
    float pen = mix(0.45, 1.25, smoothstep(0.6, -0.6, dot(normalize(transformedNormal), uLightDir)));
    pen *= 0.88 + 0.12 * sin(position.x * 41.0 + position.y * 29.0);
    transformed += normalize(objectNormal) * (uWidth * uSize * pen * step(aFace.y, 0.5) + uBody * growth(aMask, aFace));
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
  uUnder: { value: new THREE.Color('#e6ddd0') },
  uWarm: { value: new THREE.Color('#fff2e0') },
  uShadow: { value: new THREE.Color('#6a5aa8') },
  uBrow: { value: new THREE.Vector3(0.0028, 13, 0.0215) }, // half thickness, arch, height above the eye
  uIris: { value: new THREE.Color('#2b1308') },
  uLash: { value: 0.4 }, uLips: { value: 0.45 }, uMakeup: { value: 0 }, uAge: { value: 0 },
  uBeard: { value: 0 }, uCap: { value: 0.007 }, uTuck: { value: 0 }, uSize: { value: 1 }, uComb: { value: new THREE.Vector3() }, uCombBack: { value: 0 },
  uHatch: { value: 0.7 },
  uTime: { value: 0 },
  uBoil: { value: 1 },
  uPeriod: { value: 5.0 },
};

export function makeInkMaterial({ kind = 0, style = 0 } = {}) {
  return new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag,
    uniforms: { ...inkUniforms, uKind: { value: kind }, uStyle: { value: style } },
    side: kind === 1 ? THREE.DoubleSide : THREE.FrontSide,
  });
}

export function makeOutlineMaterial(width, body = false) {
  return new THREE.ShaderMaterial({
    vertexShader: outlineVert,
    fragmentShader: OUTLINE_FRAG,
    uniforms: { uInk: inkUniforms.uInk, uLightDir: inkUniforms.uLightDir, uCap: inkUniforms.uCap, uBeard: inkUniforms.uBeard, uTuck: inkUniforms.uTuck, uSize: inkUniforms.uSize, uWidth: { value: width }, uBody: { value: body ? 1 : 0 } },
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

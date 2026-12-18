# character lab

> Work-in-progress snapshot of a test bench, shared for comparison. Expect rough edges.

## Getting started

```
npm install
node serve.mjs
```

Then open http://localhost:4175/ (set `PORT` to use another port).

Test bench for the Route 3 patient: one changeable body with simulated clothes and hair, drawn in an inked comic style.

No build step. three.js 0.187 comes from `node_modules` through an import map.

| File | What |
|---|---|
| `main.js` | Scene, camera, panel, dragging, main loop (60 fixed steps a second) |
| `body.js` | Loads the patient. Sliders, skeleton, moods, blinking, breathing, walk and turn |
| `faces.js` | Ready-made faces and the random face maker. Add a face in `FACES` |
| `clothes.js` | Cuts outfits from the body and simulates them. Add an outfit in `OUTFITS` |
| `hair.js` | Hairstyles: a solid cap plus overlapping simulated sections. Add a style in `STYLES` |
| `wind.js` | Wind as a moving field with gusts, in m/s |
| `people.js` | Typical height, BMI, breathing rate and greying by sex and age |
| `physics.js` | Physics shared by cloth and hair, 8 sub-steps per 1/60 s |
| `ink.js` | Ink look: toon shading, hatching, outlines, eyes, brows, fabric pattern |
| `checks.mjs` | Checks many people without a browser (below) |
| `sheet.js` | Draws many people on one page for checking by eye; how to use it is at the top of the file |
| `blender/build_patient.py` | Makes `assets/patient.json` and `assets/patient.bin` |

## How it fits together

- **Moving a slider** bends the clothes and hair along with the body (`follow()`), at most once per frame. Letting go cuts them afresh. Clothes are tied to the body's capsules, hair to the nearby skin.
- **The whole body is always there.** Skin under clothes (and trousers under a top) is drawn slightly smaller and as if a few centimetres further away (`behind` in `ink.js`), so it cannot poke through but shows when cloth lifts. The head is never marked as covered.
- **Arms** can press the trunk of a garment inwards but never hook it outwards (`TRUNK` in `physics.js`).
- **Hair** sections are smoothed until no joint bends more than about 35 degrees, so they cannot knot. Hair ignores the ears, and long styles flatten them.

## Checks

```
node checks.mjs hair [style]   sharp bends at rest and after 100 steps; should be 0 everywhere
node checks.mjs clothes        stretch and riding up, standing and walking
node checks.mjs drag           a long slider drag through age and weight
```

Each runs over both sexes, ages 3, 8, 25, 50 and 80, and thin, normal and heavy (`drag` follows one person). `hair` and `clothes` take a few minutes.

## Rebuilding the patient

Needs Blender 5.3 with the MPFB add-on (2.0.18 tested). No clicking in Blender is needed:

```
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python blender\build_patient.py
```

- People are recorded at 1, 10, 25 and 90 years for each sex (`AGES`, `SEX`, `MALE_FACE`), with builds in `BUILD` and `OBESE`. Ages in between are blended. Facial features are in `DETAIL`, moods in `EXPRESSION`. A new feature also needs its name in `TWO_WAY` or `SHAPES` in `body.js` and a label in `main.js`; a new mood needs one in `MOODS` in `main.js`.
- Weight in kg is real: `body.js` measures the volume of the body and finds the build that weighs that much.
- The script also fits the capsules that cloth and hair bump into, and prints how closely they match the skin.
- The body mesh and its variations are MakeHuman core assets (CC0). The add-on itself is GPL and is not shipped.

## Known limits

- Sliders add up in straight lines, so extreme mixes (old + heavy + strong, or several strong face shapes) are approximations.
- Under 3 years is not offered yet: babies need their own proportions and poses.
- On release the clothes are cut afresh, so the arms lift for a moment.
- Cloth does not collide with itself or with other clothes. Hands can still crease a gown.
- In strong wind long curls blow across the face.
- Physics takes about 6 to 9 ms of the 16.7 ms available per frame on the development laptop. Full frame rate has not been measured in a normal browser window, and nothing was tested on a phone.

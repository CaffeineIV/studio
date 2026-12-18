# character lab

> Work-in-progress snapshot of a test bench, shared for comparison. Expect rough edges.

## Getting started

```
npm install
node serve.mjs
```

Then open http://localhost:4175/ (set `PORT` to use another port).

Test bench for the Route 3 patient: one changeable body with simulated clothes and hair, drawn in an inked comic style.

```
node serve.mjs   ->  http://localhost:4175/
```

No build step. three.js 0.187 comes from `node_modules` through an import map.

| File | What |
|---|---|
| `main.js` | Scene, camera, panel, dragging, main loop (60 fixed steps a second) |
| `body.js` | Loads the patient. Sliders, skeleton, moods, blinking, breathing, walk and turn |
| `clothes.js` | Cuts outfits from the body and simulates them. Add an outfit in `OUTFITS` |
| `hair.js` | Hairstyles: a solid cap plus overlapping simulated sections. Add a style in `STYLES` |
| `wind.js` | Wind as a moving field with gusts, in m/s |
| `people.js` | Typical height, BMI, breathing rate and greying by sex and age |
| `physics.js` | Physics shared by cloth and hair, 8 sub-steps per 1/60 s |
| `ink.js` | Ink look: toon shading, hatching, outlines, eyes, brows, fabric pattern |
| `blender/build_patient.py` | Makes `assets/patient.json` and `assets/patient.bin` |

## Rebuilding the patient

Needs Blender 5.3 with the MPFB add-on (2.0.18 tested). No clicking in Blender is needed:

```
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python blender\build_patient.py
```

- People are recorded at 1, 10, 25 and 90 years for each sex (`AGES`, `SEX`, `MALE_FACE`), with builds in `BUILD` and `OBESE`. Ages in between are blended. Facial features are in `DETAIL`, moods in `EXPRESSION`. A new feature also needs a line in `FEATURES` in `body.js`; a new mood needs one in `MOODS` in `main.js`.
- Weight in kg is real: `body.js` measures the volume of the body and finds the build that weighs that much.
- The script also fits the capsules that cloth and hair bump into, and prints how closely they match the skin.
- The body mesh and its variations are MakeHuman core assets (CC0). The add-on itself is GPL and is not shipped.

## Known limits

- Sliders add up in straight lines, so extreme mixes (old + heavy + strong) are approximations.
- Under 3 years is not offered yet: babies need their own proportions and poses.
- On the smallest children a little skin can show through the gown near the hands.
- Cloth does not collide with itself or with other clothes.
- Not tested on a phone.

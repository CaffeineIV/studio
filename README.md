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
| `body.js` | Loads the patient. Sliders, skeleton, moods, blinking, soft belly |
| `motion.js` | All movement: the clips, blending between them, breathing, legs solved from planted feet. Add a movement in `MOTIONS` |
| `faces.js` | Ready-made faces, the random face maker, beards and who may wear makeup. Add a face in `FACES`, a beard in `BEARDS` |
| `clothes.js` | Cuts outfits from the body and simulates them. Add an outfit in `OUTFITS`, something worn on the head in `HEADWEAR` |
| `hair.js` | Hairstyles: a solid cap plus overlapping simulated sections. Add a style in `STYLES` |
| `wind.js` | Wind as a moving field with gusts, in m/s |
| `props.js` | Inhaler, chair, stethoscope |
| `people.js` | Typical height, BMI, breathing rate and greying by sex and age, and who each choice suits (`fits`) |
| `physics.js` | Physics shared by cloth and hair, 8 sub-steps per 1/60 s |
| `ink.js` | Ink look: toon shading, hatching, outlines, eyes, brows, fabric pattern |
| `checks.mjs` | Checks many people without a browser (below) |
| `sheet.js` | Draws many people on one page for checking by eye; how to use it is at the top of the file |
| `blender/build_patient.py` | Makes `assets/patient.json` and `assets/patient.bin` |

## How it fits together

- **Moving a slider** bends the clothes and hair along with the body (`follow()`), at most once per frame. Letting go cuts them afresh. Clothes are tied to the body's capsules, hair to the nearby skin.
- **The whole body is always there.** Skin under clothes (and trousers under a top) is drawn slightly smaller and as if a few centimetres further away (`behind` in `ink.js`), so it cannot poke through but shows when cloth lifts. The head is never marked as covered.
- **Arms** can press the trunk of a garment inwards but never hook it outwards (`TRUNK` in `physics.js`).
- **Layers:** an outfit is a list of pieces, each with a `layer` (0 trousers, 1 top, 1.5 scarf under a coat, 2 coat, 3 scarf on top). Each piece is marked as covered where a higher one lies over it, and the skin counts how many layers cover it.
- **Pulling clothes:** every cloth point has a leash (`Soft.room`), the furthest it may hang from its place on the body. It is slack while a piece is held and tightens after letting go, so cloth always finds its way back.
- **Head covers** are cut over one smooth dome made from the top and back of this head (`dome` in `clothes.js`), not over the skull capsules, which would show as two bumps. Hair is hidden underneath. `tucked` and `niqabin` go under the top or coat. The band, veil seams and folds are drawn lines (styles 7 and 10 in `ink.js`).
- **An outer scarf** keeps clear of a coat's loose sleeves (`OVERCOAT`), is drawn up to 2 cm nearer so its edge wins over the coat, and is pressed in by folded arms.
- **Fades** (`fade` in `STYLES`) are a soft taper: hair always reaches the natural hairline, round the ear and to the nape, and is only shorter there. `left()` in `hair.js` and in `shapes` in `ink.js` must match. The "Falls forward" slider brings curls over the forehead.
- **Beards** are shapes measured on the neutral head (`jaw`, `tache`, `chin` in `ink.js`), used both to push the skin out and to draw the hairs. Stubble is only drawn. The long beard has no physics.
- **Who sees what:** give an entry in any list `sex: 'f'` or `'m'` and/or `from: age`. The panel hides it for everyone else and swaps it when the person changes; `INSTEAD` in `main.js` names the nearest outfit.
- **Layers know each other** (`Layer`, `nest` in `clothes.js`): after each step, every point of a lower piece finds the nearest point of the piece over it and is kept inside wherever it is covered. This applies under coats and scarves, not to trousers under a plain top. `fitUnder` cuts whatever goes under a coat narrower than the coat. When seated, the coat and what is under it are held closer to the legs (`snug` in `physics.js`).
- **Hair** sections are smoothed until no joint bends more than about 35 degrees, so they cannot knot. Hair ignores the ears, and long styles flatten them.

## How movement works

- **A clip** fills in plain numbers (`CHANNELS`): joint angles, where each foot stands, where the eyes look, mouth shapes. `Mover.solve()` turns them into bones. `body.move(dt, motion, rate)` runs one step.
- **Order of joints:** every joint reads the same curve a little later than the one leading it. `spring()` gives a move its small dip backwards, its speed and its settle. `Events` and `noise` keep anything from repeating exactly.
- **Looking:** eyes jump first, the head follows through a small dip with a blink, then neck, chest and hips.
- **Feet** are placed on the floor and the legs are solved from them; the hips ride as high as the feet allow. In the walk the floor slides backwards under the planted foot.
- **Sitting:** the chair seat is as high as this person's knees (`m.sit`). The body leans forward, the hips go back and down, then the back straightens. Anyone who is seated and gets another movement stands up first (`rise`).
- **Crossed arms** are solved for each body (`#fold()`): the left forearm lies against the belly, the right one over it with the hand on the left upper arm, leaving room for the sleeves.
- **Changing movement** carries on from the pose and speed the body had (hips give way first, fingers last). Feet step to their new place one at a time.
- **`manner()`** is what age, size, sex and weight do: toddlers step fast and flat with arms out, old people take short steps with a rounded back, heavy people sway more.
- **Hands** go to named spots (`#spots()` in `motion.js`) found on this body's own surface: `reach(P, 'r', 'heart', w)`. `#clear()` swings the elbow until the forearm clears the trunk with room for cloth. The finished pose is solved, then the arm moves there joint by joint, elbow first.
- **Fingers** rest side by side, curling more towards the little finger. `curl`, `spread`, `thumb` (-1 across the palm, 1 stretched out) and `point` (index) shape the hand.
- **Breath** can be taken over by a movement (`clip.air`, `clip.hold`, `clip.rate`), as in the cough and the inhaler.
- **Inhaler steps** and their times are in `PUFF`: look, shake, breathe out, seal the lips, press and breathe in slowly, hold about ten seconds, breathe out.
- **Belly and cheeks:** above a usual BMI (body mass index) for the age they lag on soft springs (`jiggle()` in `body.js`); the clothes ride on the belly.
- **Hair** travels partly with the head (`carry`), fully at the roots, so a sudden jerk cannot fling or fold it.

## Checks

```
node checks.mjs hair [style]   bends over 70 degrees at rest and after 100 steps, over 110 while walking and coughing in still air; should be 0 everywhere (one root joint sits near 60)
node checks.mjs clothes [outfit]  stretch and riding up, over six movements
node checks.mjs layers [outfit]  share of covered points more than 2.7 cm through the piece above (nearer ones are hidden by the drawing)
node checks.mjs hem             folds in a coat's hem
node checks.mjs pull [outfit]  clothes pulled about by hand while moving; they must hang right a second later
node checks.mjs drag           a long slider drag through age and weight
node checks.mjs motion [name]  feet through the floor, sliding feet and jumping joints, also while switching movement
```

Each runs over both sexes, ages 3, 8, 25, 50 and 80, and thin, normal and heavy (`drag` follows one person). `hair` and `clothes` take a few minutes.

## Rebuilding the patient

Needs Blender 5.3 with the MPFB add-on (2.0.18 tested). No clicking in Blender is needed:

```
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python blender\build_patient.py
```

- People are recorded at 1, 10, 25 and 90 years for each sex (`AGES`, `SEX`, `MALE_FACE`), with builds in `BUILD` and `OBESE`. Ages in between are blended. Facial features are in `DETAIL`, moods in `EXPRESSION`. A new feature also needs its name in `TWO_WAY` or `SHAPES` in `body.js` and a label in `main.js`; a new mood needs one in `MOODS` in `main.js`. A mood and a slider must never share a name (the script stops if they do): one would overwrite the other.
- Weight in kg is real: `body.js` measures the volume of the body and finds the build that weighs that much.
- The script also fits the capsules that cloth and hair bump into, and prints how closely they match the skin.
- The body mesh and its variations are MakeHuman core assets (CC0). The add-on itself is GPL and is not shipped.

## Known limits

- Sliders add up in straight lines, so extreme mixes (old + heavy + strong, or several strong face shapes) are approximations.
- Under 3 years is not offered yet: babies need their own proportions and poses.
- Letting go of a slider cuts and settles the clothes out of sight, which holds the picture for about half a second.
- Feet slide up to about 1 mm a frame while landing from a switch.
- The patient walks on the spot; nothing shows the floor moving.
- Cloth does not collide with itself or with other clothes. Hands press a top or gown only down to just above the hips; below that they lie on top, or they would hook the hem and drag it up. Very heavy older people have arms too short to cross fully clear of the chest.
- In strong wind long curls blow across the face. With "Falls forward" at 100% ringlets hide most of it.
- While sitting, up to 10% of trouser links are overstretched (21% for shorts on a heavy 3-year-old) and hems ride up, so `checks.mjs clothes` flags that movement; by eye it looks natural. Coats also ride up in the cough and the breathless lean.
- `texture` has one sharply bent lock on 50-year-old men.
- With folded arms over a white coat: small marks on an outer hijab, a thin grey line at some shoulders, and a grey strip down the front on heavy men. Part of the shoulder crease is only painted in the outside colour; going further needs a new sleeve cut or a separate folded-arm shape.
- A white coat over a tunic with a scarf is the heaviest outfit (timing below).
- Physics takes about 6 to 14.5 ms of the 16.7 ms available per frame on the development laptop (coat + dress 10, coat + tunic + niqab 14.5 with nothing else running). Full frame rate has not been measured in a normal browser window, and nothing was tested on a phone.

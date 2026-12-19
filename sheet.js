// Draws many patients on one page for checking by eye. In the browser console of the lab:
//   const { sheet } = await import('/sheet.js'); await sheet([{ sex: 'm', age: 50, outfit: 'tee', hair: 'long' }, ...], { view: 'head' })
// Each entry: sex, age, build ('thin' | 'heavy'), outfit, hair, size, curl, fall, beard, makeup (true), face, motion, turn (degrees), skin, hairColour,
// at = seconds to run before drawing; { go: true, at: 0.2, motion } = the same person 0.2 s later, perhaps in another movement,
// bone: 'hand_l' = close-up of that bone (span in metres, up in degrees),
// drag: true = reach the person by a live slider drag, without the fresh cut on release. Click the sheet to close it.
const box = { body: [0, 0.5, 1.28], head: [0, 0.915, 0.4], chest: [0, 0.72, 0.6], hips: [0, 0.5, 0.55], face: [0, 0.925, 0.2], bust: [0, 0.84, 0.46] }; // centre and height as a share of the patient's height
export async function sheet(list, { view = 'body', w = 150, h = 260, cols = 6, steps = 100, turn = 18 } = {}) {
  const { state, camera, renderer, person, setOutfit, setHair, step, wear, face, inkUniforms, look } = lab, $ = (id) => document.getElementById(id), { body } = state;
  lab.paused = true; document.getElementById('sheet')?.remove();
  const out = Object.assign(document.createElement('canvas'), { id: 'sheet', width: w * cols, height: h * Math.ceil(list.length / cols) }), g = out.getContext('2d');
  g.fillStyle = '#e9e4d9'; g.fillRect(0, 0, out.width, out.height); g.font = '11px sans-serif';
  const old = renderer.getPixelRatio(); camera.clearViewOffset(); renderer.setPixelRatio(1); renderer.setSize(w, h); camera.aspect = w / h;
  for (const [i, o] of list.entries()) {
    if (!o.go) {
    const who = { sex: o.sex || 'f', age: o.age || 25 }, pick = (id, name) => lab.choose(id, name, who); // never a beard on a woman or a veil on a man
    const shape = () => { person({ sex: o.sex || 'f', age: o.age || 25, kg: 1 }); const [lo, hi] = body.kgRange; body.kg = 0; person({ sex: o.sex || 'f', age: o.age || 25 }); if (o.build) person({ kg: o.build === 'thin' ? lo * 1.03 : body.kg + (hi - body.kg) * 0.6 }); };
    state.outfit = pick('outfit', o.outfit || 'gown'); state.head = pick('headwear', o.head || 'none'); $('spot').value = '#ff6f59'; lab.tint({ ...lab.OUTFITS[state.outfit].colours, scarf: { niqab: '#26242a', niqabin: '#26242a', cap: '#4f8f93' }[state.head] || '#5f7f9c' }); state.hairstyle = pick('hairstyle', o.hair || 'long'); state.size = o.size || 1; state.curl = o.curl || 0; state.fall = o.fall || 0; state.motion = o.motion || 'stand'; 
    body.mover.play(state.motion, true); if (o.drag) { setOutfit(); setHair(); for (let k = 0; k < 20; k++) step(); shape(); } else { shape(); body.move(1 / 60, state.motion, 16); setOutfit(); setHair(); }
    if (o.face) wear(typeof o.face === 'string' ? face(o.face) : o.face);
    if (o.skin) inkUniforms.uSkin.value.set(o.skin); if (o.hairColour) $('hair').value = o.hairColour; $('beard').value = pick('beard', o.beard || 'none'); $('makeup').checked = !!o.makeup && !$('makeup').closest('label').hidden; look();
    } else if (o.motion) state.motion = o.motion; // go: true = the same person a little later, to see one movement over time
    for (let k = 0; k < (o.at !== undefined ? Math.round(o.at * 60) : o.steps ?? steps); k++) step();
    const H = body.cm / 100 * (body.top / body.size > 2 ? 1 : 1), [, mid, tall] = box[o.view || view], a = (o.turn ?? turn) * Math.PI / 180, small = view === 'body' ? 1 : 1.15 - 0.15 * Math.min(1, body.cm / 160) + (body.cm < 130 ? 0.25 : 0);
    const far = H * tall * small / 2 / Math.tan(camera.fov * Math.PI / 360), y = H * (mid - (body.cm < 130 && view !== 'body' ? 0.03 : 0));
    camera.position.set(Math.sin(a) * far, y + far * 0.04, Math.cos(a) * far); camera.lookAt(0, y, 0);
    if (o.bone) { const at = new lab.THREE.Vector3().setFromMatrixPosition(body.bones[body.B[o.bone]].matrixWorld), near = (o.span || 0.34) * body.size / 2 / Math.tan(camera.fov * Math.PI / 360), up = (o.up || 0) * Math.PI / 180; at.y -= (o.drop ?? 0.06) * body.size; camera.position.set(at.x + Math.sin(a) * Math.cos(up) * near, at.y + Math.sin(up) * near, at.z + Math.cos(a) * Math.cos(up) * near); camera.lookAt(at); } camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    renderer.render(lab.scene, camera); const x = (i % cols) * w, top = Math.floor(i / cols) * h; g.drawImage(renderer.domElement, x, top, w, h);
    g.fillStyle = '#b3261e'; g.fillText(`${o.sex || 'f'}${o.age || 25} ${o.build || ''} ${o.hair || ''} ${o.label || ''}`, x + 4, top + 12);
  }
  renderer.setPixelRatio(old); out.style.cssText = 'position:fixed;left:0;top:0;z-index:99'; out.onclick = () => { out.remove(); lab.paused = false; dispatchEvent(new Event('resize')); };
  document.body.append(out); return [out.width, out.height];
}

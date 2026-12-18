// Draws many patients on one page for checking by eye. In the browser console of the lab:
//   const { sheet } = await import('/sheet.js'); await sheet([{ sex: 'm', age: 50, outfit: 'tee', hair: 'long' }, ...], { view: 'head' })
// Each entry: sex, age, build ('thin' | 'heavy'), outfit, hair, size, curl, beard, face, motion, turn (degrees), skin, hairColour,
// drag: true = reach the person by a live slider drag, without the fresh cut on release. Click the sheet to close it.
const box = { body: [0, 0.5, 1.28], head: [0, 0.915, 0.4], chest: [0, 0.72, 0.6], hips: [0, 0.5, 0.55], face: [0, 0.925, 0.2], bust: [0, 0.84, 0.46] }; // centre and height as a share of the patient's height
export async function sheet(list, { view = 'body', w = 150, h = 260, cols = 6, steps = 100, turn = 18 } = {}) {
  const { state, camera, renderer, person, setOutfit, setHair, step, wear, face, inkUniforms, look } = lab, $ = (id) => document.getElementById(id), { body } = state;
  lab.paused = true; document.getElementById('sheet')?.remove();
  const out = Object.assign(document.createElement('canvas'), { id: 'sheet', width: w * cols, height: h * Math.ceil(list.length / cols) }), g = out.getContext('2d');
  g.fillStyle = '#e9e4d9'; g.fillRect(0, 0, out.width, out.height); g.font = '11px sans-serif';
  const old = renderer.getPixelRatio(); camera.clearViewOffset(); renderer.setPixelRatio(1); renderer.setSize(w, h); camera.aspect = w / h;
  for (const [i, o] of list.entries()) {
    const shape = () => { person({ sex: o.sex || 'f', age: o.age || 25, kg: 1 }); const [lo, hi] = body.kgRange; body.kg = 0; person({ sex: o.sex || 'f', age: o.age || 25 }); if (o.build) person({ kg: o.build === 'thin' ? lo * 1.03 : body.kg + (hi - body.kg) * 0.6 }); };
    state.outfit = o.outfit || 'gown'; state.hairstyle = o.hair || 'long'; state.size = o.size || 1; state.curl = o.curl || 0; state.motion = o.motion || 'stand'; state.t = 0; $('beard').value = o.beard || 'none';
    if (o.drag) { setOutfit(); setHair(); for (let k = 0; k < 20; k++) step(); shape(); } else { shape(); setOutfit(); setHair(); }
    if (o.face) wear(typeof o.face === 'string' ? face(o.face) : o.face);
    if (o.skin) inkUniforms.uSkin.value.set(o.skin); if (o.hairColour) $('hair').value = o.hairColour; look();
    for (let k = 0; k < (o.steps ?? steps); k++) step();
    const H = body.cm / 100 * (body.top / body.size > 2 ? 1 : 1), [, mid, tall] = box[o.view || view], a = (o.turn ?? turn) * Math.PI / 180, small = view === 'body' ? 1 : 1.15 - 0.15 * Math.min(1, body.cm / 160) + (body.cm < 130 ? 0.25 : 0);
    const far = H * tall * small / 2 / Math.tan(camera.fov * Math.PI / 360), y = H * (mid - (body.cm < 130 && view !== 'body' ? 0.03 : 0));
    camera.position.set(Math.sin(a) * far, y + far * 0.04, Math.cos(a) * far); camera.lookAt(0, y, 0); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    renderer.render(lab.scene, camera); const x = (i % cols) * w, top = Math.floor(i / cols) * h; g.drawImage(renderer.domElement, x, top, w, h);
    g.fillStyle = '#b3261e'; g.fillText(`${o.sex || 'f'}${o.age || 25} ${o.build || ''} ${o.hair || ''} ${o.label || ''}`, x + 4, top + 12);
  }
  renderer.setPixelRatio(old); out.style.cssText = 'position:fixed;left:0;top:0;z-index:99'; out.onclick = () => { out.remove(); lab.paused = false; dispatchEvent(new Event('resize')); };
  document.body.append(out); return [out.width, out.height];
}

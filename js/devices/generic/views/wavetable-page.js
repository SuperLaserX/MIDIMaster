// The Wavetables page: the shared wavetable tools for a device that sets def.wavetables (core/wavetable/hook.js has
// the contract; docs/devices/wavetable-tools.md the user's side). One table is edited at a time:
//   - displayed as the Fairlight CMI's 3D wave view (fairwave's), or as WaveEdit's waterfall or grid;
//   - each frame drawn and its harmonics set by hand (WaveEdit's waveform and harmonic displays);
//   - generated (shapes, additive, spectral, sweeps, random, formula), imported (WAV / AIFF / raw: frames, one cycle,
//     stretched, or resynthesised from a long sample by its pitch), built (morph, keys, resize, ping-pong), processed
//     (normalize, offset, smooth, band-limit, ...), given WaveEdit's effects across frames, randomized;
//   - heard (Web Audio: the table at a note, its position set or scanned);
//   - read from and sent to the device's slots, and opened / saved as files (WAV with a clm chunk, the device's own).
// The table stays on the device context (g.wavetable) while the pages change.

import { h, clear, toast, dialog, confirmDialog, downloadBlob, pickFiles, shortNote, safeFileName } from '../../../core/ui/dom.js';
import { icon } from '../../../core/ui/icons.js';
import { cloneTable, withFrames, createTable, resizeFrames, resizeLength, FRAME_LENGTHS, MAX_FRAMES, peakOf } from '../../../core/wavetable/table.js';
import * as D from '../../../core/wavetable/dsp.js';
import { GENERATORS, generate, defaults, FORMULA_EXAMPLES, shape } from '../../../core/wavetable/generate.js';
import { readSound, readFrames, frameLengthOf, tableToWav, byName, RAW_KINDS } from '../../../core/wavetable/files.js';
import { harmonics, fromHarmonics } from '../../../core/wavetable/fft.js';
import { wavetableHook, fitTable, limitsText, fitName, slotsOf } from '../../../core/wavetable/hook.js';
import { createPreview } from '../../../core/wavetable/preview.js';
import { drawFairlight, drawWaterfall, drawGrid, drawWave, drawHarmonics, drawThumb, TRACE_CHOICES } from './wavetable-draw.js';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 1}`;
const SCANS = [[0, 'Off'], [0.05, '0.05 Hz'], [0.1, '0.1 Hz'], [0.25, '0.25 Hz'], [0.5, '0.5 Hz'], [1, '1 Hz'], [2, '2 Hz'], [4, '4 Hz']];
const VIEWS = [['fairlight', 'Fairlight 3D', 'The Fairlight CMI\'s wave view, as fairwave draws it: the frames stacked into a surface, the read line in white'],
  ['waterfall', 'Waterfall', 'WaveEdit\'s waterfall: every frame in 3D; Scale and Angle shape it'], ['grid', 'Grid', 'WaveEdit\'s grid: the frames as cells']];
const UNDO_MAX = 40;
const canDraw = (c) => !!c?.getContext;
const nextFrame = (fn) => (globalThis.requestAnimationFrame ? globalThis.requestAnimationFrame(fn) : setTimeout(fn, 16));

/** The page's state on the device context: one per hook key. */
function stateOf(g, hook) {
  g.wavetable ??= {};
  return (g.wavetable[hook.key] ??= {
    table: hook.init(), undo: [], redo: [], cur: 0, a: 0, b: 0, keys: new Set(), view: 'fairlight', traces: 32, scale: 0.35, angle: 0.62,
    tool: 'pencil', slot: null, dirty: false, from: 'new', clip: null,
    pv: { note: 48, position: 0, scan: 0, shape: 'tri', interpolate: true, volume: 0.25, at: 0 },
  });
}

/** def.wavetables -> the page (generic/module.js adds it). */
export function wavetablePage(root, g, params, def) {
  const hook = wavetableHook(def);
  const S = stateOf(g, hook);
  const preview = createPreview();
  let destroyed = false, raf = 0;
  const el = {};

  // ------------------------------------------------------------------ changes and history
  const T = () => S.table;
  const n = () => T().frames.length;
  const range = () => [Math.min(S.a, S.b), Math.max(S.a, S.b)];
  const inSel = (k) => { const [a, b] = range(); return k >= a && k <= b; };
  function change(table, what = '') {
    S.undo.push(S.table); if (S.undo.length > UNDO_MAX) S.undo.shift();
    S.redo = [];
    S.table = table;
    S.dirty = true;
    S.cur = Math.min(S.cur, n() - 1); S.a = Math.min(S.a, n() - 1); S.b = Math.min(S.b, n() - 1);
    for (const k of [...S.keys]) if (k >= n()) S.keys.delete(k);
    if (preview.playing) preview.load(T());
    if (what) toast(what, 'good', 1500);
    render();
  }
  const undo = () => { if (!S.undo.length) return; S.redo.push(S.table); S.table = S.undo.pop(); if (preview.playing) preview.load(T()); render(); };
  const redo = () => { if (!S.redo.length) return; S.undo.push(S.table); S.table = S.redo.pop(); if (preview.playing) preview.load(T()); render(); };
  /** Frames [a, b] (or all) through fn(frame, k) -> frame. */
  const onFrames = (fn, all = false) => withFrames(T(), T().frames.map((f, k) => (all || inSel(k) ? fn(f, k) : Float32Array.from(f))));
  const select = (k, extend = false) => { S.cur = Math.max(0, Math.min(n() - 1, k)); if (extend) S.b = S.cur; else { S.a = S.cur; S.b = S.cur; } S.pv.position = n() > 1 ? S.cur / (n() - 1) : 0; preview.set({ position: S.pv.position }); render(); };

  // ------------------------------------------------------------------ the device
  const slots = () => { try { return slotsOf(hook, g); } catch { return []; } };
  async function busy(text, fn) { g.setBusy?.(1, text); try { return await fn(); } catch (err) { g.error?.(err, text); return null; } finally { g.setBusy?.(0); } }
  const words = hook.labels || {}; // (hook.js: other words where the buttons do not reach the unit itself)
  async function readSlot() {
    if (!hook.read) return;
    const r = await busy(words.read?.text ?? 'Reading the wavetable', () => hook.read(g, S.slot));
    if (!r) return;
    const t = Array.isArray(r) ? r[0] : r;
    change(t, `Read ${t.name || 'the wavetable'}`);
    S.dirty = false; S.from = 'device'; render();
  }
  async function sendSlot() {
    if (!hook.send) return;
    const slot = slots().find((s) => s.id === S.slot);
    if (slots().length && !slot) { toast('Select a slot first', 'warn', 2500); return; }
    if (slot?.readOnly) { toast(`${slot.label} cannot be written`, 'warn', 3000); return; }
    const { table, notes } = fitTable(T(), hook);
    const where = slot ? slot.label : 'the device';
    const msg = words.send?.ask?.(table, S.slot, g) ?? `Write "${table.name}" (${table.frames.length} frame${table.frames.length > 1 ? 's' : ''}) to ${where}? It replaces what is there.${notes.length ? ` Fitted to the device: ${notes.join('; ')}.` : ''}`;
    if (!(await confirmDialog(words.send?.text ?? 'Send the wavetable', msg, words.send ? 'OK' : 'Send', true))) return;
    const ok = await busy(words.send?.text ?? 'Sending the wavetable', async () => { await hook.send(g, table, S.slot); return true; });
    if (ok) { S.dirty = false; toast(words.send?.done ?? `Sent to ${where}`, 'good', 2000); render(); }
  }

  // ------------------------------------------------------------------ files
  const devExts = () => (hook.files || []).map((f) => f.ext);
  async function openFile() {
    const files = await pickFiles(['.wav', '.wave', '.aif', '.aiff', '.aifc', '.raw', '.bin', '.pcm', ...devExts()].join(','), true);
    if (!files.length) return;
    const ext = (f) => (f.name.match(/\.[^.]+$/)?.[0] || '').toLowerCase();
    const dev = (hook.files || []).find((x) => x.ext === ext(files[0]));
    if (dev) {
      try {
        const tables = dev.read(await files[0].arrayBuffer(), files[0].name);
        if (!tables.length) { toast(`${files[0].name} holds no wavetable`, 'warn', 3500); return; }
        const t = tables.length === 1 ? tables[0] : await pickTable(tables, files[0].name);
        if (t) { change(t, `Opened ${t.name || files[0].name}`); S.from = 'file'; }
      } catch (err) { toast(`${files[0].name}: ${err.message}`, 'bad', 6000); }
      return;
    }
    await importDialog(files);
  }
  async function pickTable(tables, name) {
    const s = h('select', tables.map((t, i) => h('option', { value: String(i) }, `${i + 1}. ${t.name || '(no name)'} (${t.frames.length} frames)`)));
    const v = await dialog(`${name}: ${tables.length} wavetables`, h('div.col', h('label.field', 'Open which', s)), [{ label: 'Cancel', value: null }, { label: 'Open', value: () => Number(s.value), primary: true }]);
    return v == null ? null : tables[v];
  }
  async function saveFile() {
    const fmts = [['wav32', 'WAV wavetable, 32-bit float (frame length in a clm chunk)'], ['wav16', 'WAV wavetable, 16-bit'],
      ...(hook.files || []).filter((f) => f.write).map((f, i) => [`dev${i}`, `${f.label} (${f.ext})`])];
    const s = h('select', fmts.map(([v, l]) => h('option', { value: v }, l)));
    const fit = h('input', { type: 'checkbox', checked: true });
    const v = await dialog('Save the wavetable', h('div.col', h('label.field', 'As', s), h('label.row.small', { title: 'First shape the table to the unit (its frame length, frame count and depth)' }, fit, 'Fitted to the unit')),
      [{ label: 'Cancel', value: null }, { label: 'Save', value: () => ({ f: s.value, fit: fit.checked }), primary: true }]);
    if (!v) return;
    const t = v.fit ? fitTable(T(), hook).table : T();
    const base = safeFileName(t.name || 'wavetable');
    try {
      if (v.f.startsWith('dev')) {
        const f = (hook.files || []).filter((x) => x.write)[Number(v.f.slice(3))];
        downloadBlob(f.write(fitTable(T(), hook).table, { slot: S.slot }), `${base}${f.ext}`); // the device's own files are always fitted
      } else downloadBlob(tableToWav(t, { bits: v.f === 'wav16' ? 16 : 32 }), `${base}.wav`, 'audio/wav');
    } catch (err) { toast(err.message, 'bad', 6000); }
  }

  // ------------------------------------------------------------------ dialogs' parts
  /** A form for a parameter list: returns {el, values()} (fires onChange on edits). */
  function paramForm(list, values, onChange) {
    const inputs = {};
    const el = h('div.wt-form', list.map((q) => {
      let inp;
      if (q.type === 'select') inp = h('select', q.options.map(([v, l]) => h('option', { value: String(v), selected: String(values[q.key]) === String(v) }, l)));
      else if (q.type === 'text') inp = h('input', { type: 'text', value: values[q.key] ?? '', spellcheck: false, class: 'wt-wide' });
      else if (q.type === 'check') inp = h('input', { type: 'checkbox', checked: !!values[q.key] });
      else inp = h('input', { type: 'number', min: q.min, max: q.max, step: q.step ?? 1, value: values[q.key] });
      inp.addEventListener(q.type === 'text' || q.type === 'number' ? 'input' : 'change', () => onChange?.());
      inputs[q.key] = inp;
      return h('label.field', { title: q.help || '' }, q.label, inp);
    }));
    const vals = () => Object.fromEntries(list.map((q) => {
      const i = inputs[q.key];
      return [q.key, q.type === 'number' ? Number(i.value) : q.type === 'check' ? i.checked : i.value];
    }));
    return { el, values: vals, inputs };
  }
  /** A small picture of some frames for a dialog (the page's display style). */
  function miniView(frames, frameLength) {
    const c = h('canvas.wt-mini');
    const draw = (fr) => {
      if (!canDraw(c) || !fr?.length) return;
      const t = { name: '', frameLength: fr[0].length || frameLength, frames: fr };
      if (S.view === 'fairlight') drawFairlight(c, t, { traces: Math.min(32, fr.length), position: null, title: 'PREVIEW', info: [`${fr.length} FRAMES`] });
      else drawWaterfall(c, t, { scale: S.scale, angle: S.angle });
    };
    nextFrame(() => draw(frames));
    return { el: c, draw };
  }
  const targetField = () => h('select', h('option', { value: 'sel' }, `The selected frames (${range()[0] + 1}-${range()[1] + 1})`), h('option', { value: 'all' }, `All ${n()} frames`));

  // ------------------------------------------------------------------ Generate
  async function generateDialog() {
    let gen = S.lastGen || 'shapes';
    let vals = { ...defaults(gen), ...(S.genVals?.[gen] || {}) };
    const box = h('div.col');
    const list = h('select', [...new Set(GENERATORS.map((x) => x.group))].map((grp) => h('optgroup', { label: grp }, GENERATORS.filter((x) => x.group === grp).map((x) => h('option', { value: x.id, selected: x.id === gen }, x.label)))));
    const frames = h('input', { type: 'number', min: 1, max: MAX_FRAMES, value: Math.min(hook.frames.max, 64) });
    const length = h('select', FRAME_LENGTHS.map((L) => h('option', { value: String(L), selected: L === T().frameLength }, String(L))));
    const into = h('select', h('option', { value: 'new' }, 'A new table'), h('option', { value: 'sel' }, `The selected frames (${range()[1] - range()[0] + 1})`));
    const mini = miniView([], T().frameLength);
    const err = h('div.small.wt-warn');
    let form = null, timer = 0, result = null;
    const examples = h('select', { title: 'Formula examples' }, h('option', { value: '' }, 'Examples...'), FORMULA_EXAMPLES.map(([f, l]) => h('option', { value: f }, l)));
    examples.addEventListener('change', () => { if (examples.value && form?.inputs.formula) { form.inputs.formula.value = examples.value; examples.value = ''; update(); } });
    function build() {
      form = paramForm(GENERATORS.find((x) => x.id === gen).params, vals, update);
      clear(box).append(shortNote(GENERATORS.find((x) => x.id === gen).help), form.el, gen === 'formula' ? examples : null);
      update();
    }
    function run() {
      const count = into.value === 'sel' ? range()[1] - range()[0] + 1 : Math.max(1, Math.min(MAX_FRAMES, Number(frames.value) || 1));
      const L = into.value === 'sel' ? T().frameLength : Number(length.value);
      return generate(gen, form.values(), { frames: count, frameLength: L });
    }
    function update() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        try { result = run(); err.textContent = ''; mini.draw(result); } catch (e) { result = null; err.textContent = e.message; }
      }, 120);
    }
    list.addEventListener('change', () => { S.genVals = { ...S.genVals, [gen]: form.values() }; gen = list.value; vals = { ...defaults(gen), ...(S.genVals?.[gen] || {}) }; build(); });
    for (const x of [frames, length, into]) x.addEventListener('change', update);
    const body = h('div.wt-dialog', h('div.wt-dialog-cols', h('div.col', h('label.field', 'Generator', list), box,
      h('div.row.wrap', h('label.field', 'Frames', frames), h('label.field', 'Frame length', length), h('label.field', 'Into', into)), err), mini.el));
    build();
    const ok = await dialog('Generate a wavetable', body, [{ label: 'Cancel', value: false }, { label: 'Generate', value: true, primary: true }], { wide: true });
    S.lastGen = gen; S.genVals = { ...S.genVals, [gen]: form.values() };
    if (!ok) return;
    try { result = run(); } catch (e) { toast(e.message, 'bad', 5000); return; }
    if (into.value === 'sel') { const [a] = range(); change(onFrames((f, k) => Float32Array.from(result[k - a])), `${GENERATORS.find((x) => x.id === gen).label}: frames ${range()[0] + 1}-${range()[1] + 1}`); }
    else { change({ ...cloneTable(T()), frameLength: result[0].length, frames: result, name: T().name }, `${GENERATORS.find((x) => x.id === gen).label}: ${result.length} frames`); S.cur = 0; S.a = 0; S.b = 0; S.keys.clear(); render(); }
  }

  // ------------------------------------------------------------------ Import (sound files)
  async function importDialog(files) {
    files.sort((x, y) => byName(x.name, y.name));
    const raw = h('select', RAW_KINDS.map(([v, l]) => h('option', { value: v }, l)));
    const sounds = [];
    const isRaw = (f) => /\.(raw|bin|pcm)$/i.test(f.name);
    try {
      for (const f of files) sounds.push({ name: f.name, buf: await f.arrayBuffer(), raw: isRaw(f) });
    } catch (e) { toast(e.message, 'bad', 5000); return; }
    const readAll = () => sounds.map((s) => ({ ...s, sound: readSound(s.buf, { raw: raw.value }) }));
    let read;
    try { read = readAll(); } catch (e) { toast(`${files[0].name}: ${e.message}`, 'bad', 6000); return; }
    const one = read.length === 1;
    const fl = frameLengthOf(read[0].sound);
    const how = h('select',
      h('option', { value: 'frames', selected: one && fl.from !== 'cycle' }, 'Frames: cut by a frame length (a wavetable file)'),
      h('option', { value: 'cycle', selected: !one || fl.from === 'cycle' }, one ? 'One cycle: the whole file is one frame' : 'One cycle each: a frame a file, in name order'),
      one ? h('option', { value: 'stretch' }, 'Stretched over the frames (the whole sound)') : null,
      one ? h('option', { value: 'pitch' }, 'Resynthesised: a cycle at its pitch, at each frame (a long sample)') : null,
      !one ? h('option', { value: 'frames' }, 'Frames of each, one file after another') : null);
    const cut = h('select', FRAME_LENGTHS.map((L) => h('option', { value: String(L), selected: L === fl.length }, `${L}${L === fl.length ? (fl.guessed ? ' (guessed)' : ` (stated: ${fl.from})`) : ''}`)));
    const frames = h('input', { type: 'number', min: 1, max: MAX_FRAMES, value: Math.min(hook.frames.max, 64) });
    const length = h('select', FRAME_LENGTHS.map((L) => h('option', { value: String(L), selected: L === T().frameLength }, String(L))));
    const place = h('select', h('option', { value: 'replace' }, 'Replace the table'), h('option', { value: 'at' }, `Replace from frame ${S.cur + 1} on`),
      h('option', { value: 'insert' }, `Insert after frame ${S.cur + 1}`), h('option', { value: 'mix' }, 'Mix into the table'), h('option', { value: 'ring' }, 'Ring-modulate the table'));
    const norm = h('input', { type: 'checkbox', checked: true });
    const dc = h('input', { type: 'checkbox', checked: true });
    const info = h('div.small.muted');
    const mini = miniView([], T().frameLength);
    const s0 = read[0].sound;
    info.textContent = one
      ? `${read[0].name}: ${s0.samples.length} samples, ${s0.rate} Hz, ${s0.channels > 1 ? `${s0.channels} channels mixed` : 'mono'}. ${fl.guessed ? (fl.from === 'cycle' ? 'Nothing divides it: one cycle.' : `${fl.length} divides it evenly (a guess).`) : `The file states frames of ${fl.length} (${fl.from}).`}`
      : `${read.length} files.`;
    let result = null, timer = 0;
    const err = h('div.small.wt-warn');
    function run() {
      const L = Number(length.value);
      const opts = { how: how.value, length: L, cut: Number(cut.value), frames: Number(frames.value), max: MAX_FRAMES };
      let out = [];
      for (const r of readAll()) out.push(...readFrames(r.sound, opts).frames);
      if (out.length > MAX_FRAMES) out = resizeFrames({ frames: out, frameLength: L }, MAX_FRAMES, 'pick').frames;
      if (dc.checked) out = out.map(D.removeDC);
      if (norm.checked) out = D.normalize(out);
      return out;
    }
    function update() {
      const pitch = how.value === 'pitch', stretch = how.value === 'stretch';
      cut.parentNode.hidden = how.value !== 'frames';
      frames.parentNode.hidden = !(pitch || stretch);
      clearTimeout(timer);
      timer = setTimeout(() => { try { result = run(); err.textContent = `${result.length} frames`; mini.draw(result); } catch (e) { result = null; err.textContent = e.message; } }, 150);
    }
    for (const x of [how, cut, frames, length, norm, dc, raw]) x.addEventListener('change', update);
    const body = h('div.wt-dialog', h('div.wt-dialog-cols', h('div.col', info,
      sounds.some((s) => s.raw) ? h('label.field', 'Raw data', raw) : null,
      h('label.field', 'Read as', how), h('label.field', 'Cut by (samples)', cut), h('label.field', 'Frames', frames),
      h('label.field', 'Frame length of the table', length), h('label.field', 'Place', place),
      h('div.row.wrap', h('label.row.small', dc, 'Remove the offset'), h('label.row.small', norm, 'Normalize')), err), mini.el));
    update();
    const ok = await dialog('Import sound', body, [{ label: 'Cancel', value: false }, { label: 'Import', value: true, primary: true }], { wide: true });
    if (!ok) return;
    try { result = run(); } catch (e) { toast(e.message, 'bad', 6000); return; }
    placeFrames(result, place.value, files.length === 1 ? files[0].name.replace(/\.[^.]+$/, '') : null);
  }
  /** New frames into the table: replace, from the current frame, insert, mix or ring-modulate (WaveEdit's import modes). */
  function placeFrames(frames, how, name = null) {
    const t = T();
    const L = t.frameLength;
    const fit = (fr) => (fr.length === L ? fr : D.normalize([fr])[0] && resizeLength({ frames: [fr], frameLength: fr.length }, L).frames[0]);
    if (how === 'replace') { change({ ...cloneTable(t), name: name || t.name, frameLength: frames[0].length, frames }, `${frames.length} frames imported`); S.cur = 0; S.a = 0; S.b = 0; render(); return; }
    const fr = frames.map(fit);
    let out = t.frames.map((f) => Float32Array.from(f));
    if (how === 'at') fr.forEach((f, k) => { out[S.cur + k] = f; });
    else if (how === 'insert') out.splice(S.cur + 1, 0, ...fr);
    else out = out.map((f, k) => { const x = fr[k]; if (!x) return how === 'ring' ? new Float32Array(L) : f; return Float32Array.from(f, (v, i) => (how === 'ring' ? v * x[i] : v + x[i])); });
    if (out.length > MAX_FRAMES) { out = out.slice(0, MAX_FRAMES); toast(`Kept the first ${MAX_FRAMES} frames`, 'warn', 3000); }
    change(withFrames(t, out), `${fr.length} frames placed`);
  }

  // ------------------------------------------------------------------ Build, Process, Effects, Randomize
  async function buildDialog() {
    const acts = [
      ['morph', 'Morph across the selected frames (first to last)'], ['keys', 'Fill between the key frames'],
      ['resize', 'Change the number of frames'], ['length', 'Change the frame length'], ['duplicate', 'Copy the current frame to the selected frames'],
      ['reverse', 'Reverse the order of the frames'], ['pingpong', 'Add the way back (ping-pong)'],
    ];
    const act = h('select', acts.map(([v, l]) => h('option', { value: v }, l)));
    const how = h('select', h('option', { value: 'spectral' }, 'Spectral'), h('option', { value: 'linear' }, 'Crossfade'), h('option', { value: 'step' }, 'Step (hold each)'));
    const count = h('input', { type: 'number', min: 1, max: MAX_FRAMES, value: n() });
    const resizeHow = h('select', h('option', { value: 'blend' }, 'Read between frames'), h('option', { value: 'pick' }, 'Pick the nearest frames'));
    const len = h('select', FRAME_LENGTHS.map((L) => h('option', { value: String(L), selected: L === T().frameLength }, String(L))));
    const note = h('div.small.muted');
    const upd = () => {
      const a = act.value;
      how.parentNode.hidden = !['morph', 'keys'].includes(a);
      count.parentNode.hidden = a !== 'resize'; resizeHow.parentNode.hidden = a !== 'resize';
      len.parentNode.hidden = a !== 'length';
      note.textContent = a === 'keys' ? `Keys: ${S.keys.size ? [...S.keys].sort((x, y) => x - y).map((k) => k + 1).join(', ') : 'none yet (tick Key on a frame)'}. The first and last frames count as keys too.`
        : a === 'morph' ? `Frames ${range()[0] + 1} to ${range()[1] + 1}: those between are made from the two ends.` : '';
    };
    act.addEventListener('change', upd);
    const body = h('div.col', h('label.field', 'Build', act), h('label.field', 'Morph', how), h('label.field', 'Frames', count), h('label.field', 'How', resizeHow), h('label.field', 'Frame length', len), note);
    upd();
    if (!(await dialog('Build the table', body, [{ label: 'Cancel', value: false }, { label: 'Build', value: true, primary: true }]))) return;
    const t = T(), [a, b] = range();
    switch (act.value) {
      case 'morph': {
        if (b - a < 2) { toast('Select at least three frames (shift-click the last one)', 'warn', 3500); return; }
        const m = how.value === 'step' ? null : D.morph(t.frames[a], t.frames[b], b - a + 1, how.value);
        change(onFrames((f, k) => (m ? m[k - a] : Float32Array.from(t.frames[a]))), 'Morphed'); break;
      }
      case 'keys': {
        const ks = [...new Set([0, n() - 1, ...S.keys])].sort((x, y) => x - y);
        const out = D.spread(ks.map((k) => ({ at: n() > 1 ? k / (n() - 1) : 0, frame: t.frames[k] })), n(), how.value);
        change(withFrames(t, out), `Filled between ${ks.length} keys`); break;
      }
      case 'resize': change(resizeFrames(t, Math.max(1, Math.min(MAX_FRAMES, Number(count.value))), resizeHow.value), `${count.value} frames`); break;
      case 'length': change(resizeLength(t, Number(len.value)), `Frames of ${len.value} samples`); break;
      case 'duplicate': change(onFrames(() => Float32Array.from(t.frames[S.cur])), 'Copied'); break;
      case 'reverse': change(withFrames(t, D.reverseOrder(t.frames)), 'Reversed'); break;
      case 'pingpong': change(withFrames(t, D.pingPong(t.frames).slice(0, MAX_FRAMES)), 'Ping-pong'); break;
      default:
    }
  }

  const PROCESSES = [
    ['normalize', 'Normalize (one gain for all)', (f) => f], ['normalizeEach', 'Normalize each frame', (f) => f],
    ['dc', 'Remove the offset (DC)', D.removeDC], ['smooth', 'Smooth', null], ['bandlimit', 'Band-limit', null],
    ['odd', 'Odd harmonics only', (f) => D.keepHarmonics(f, 'odd')], ['even', 'Fundamental and even harmonics only', (f) => D.keepHarmonics(f, 'even')],
    ['invert', 'Invert', D.invert], ['reverse', 'Reverse in time', D.reverse], ['align', 'Line up the phases', D.alignPhase],
    ['close', 'Close the cycle (take away the jump)', D.closeCycle], ['gain', 'Gain', null], ['bits', 'Quantize', null], ['clip', 'Clip to full scale', D.clip],
  ];
  async function processDialog() {
    const act = h('select', PROCESSES.map(([v, l]) => h('option', { value: v }, l)));
    const target = targetField();
    const amount = h('input', { type: 'range', min: 0, max: 100, value: 50 });
    const harm = h('input', { type: 'number', min: 1, max: T().frameLength / 2 - 1, value: Math.min(64, T().frameLength / 2 - 1) });
    const soft = h('input', { type: 'checkbox', checked: true });
    const db = h('input', { type: 'number', min: -48, max: 24, step: 0.5, value: -1 });
    const bits = h('input', { type: 'number', min: 1, max: 24, value: 8 });
    const upd = () => {
      const a = act.value;
      amount.parentNode.hidden = a !== 'smooth';
      harm.parentNode.hidden = a !== 'bandlimit'; soft.parentNode.hidden = a !== 'bandlimit';
      db.parentNode.hidden = !['gain', 'normalize', 'normalizeEach'].includes(a);
      bits.parentNode.hidden = a !== 'bits';
      db.parentNode.firstChild.textContent = a === 'gain' ? 'Gain (dB)' : 'Peak (dB)';
      if (a !== 'gain' && Number(db.value) > 0) db.value = -1;
    };
    act.addEventListener('change', upd);
    const body = h('div.col', h('label.field', 'Process', act), h('label.field', 'Apply to', target), h('label.field', 'Amount', amount),
      h('label.field', 'Keep harmonics up to', harm), h('label.row.small', soft, 'Soft edge'), h('label.field', 'Peak (dB)', db), h('label.field', 'Bits', bits));
    upd();
    if (!(await dialog('Process', body, [{ label: 'Cancel', value: false }, { label: 'Apply', value: true, primary: true }]))) return;
    const all = target.value === 'all', a = act.value, label = PROCESSES.find((x) => x[0] === a)[1];
    if (a === 'normalize' || a === 'normalizeEach') {
      const level = 10 ** (Math.min(0, Number(db.value)) / 20);
      const idx = T().frames.map((_, k) => k).filter((k) => all || inSel(k));
      const done = D.normalize(idx.map((k) => T().frames[k]), { level, per: a === 'normalize' ? 'table' : 'frame' });
      change(onFrames((f, k) => done[idx.indexOf(k)], all), label);
      return;
    }
    const fn = a === 'smooth' ? (f) => D.smooth(f, Number(amount.value) / 100)
      : a === 'bandlimit' ? (f) => D.bandLimit(f, Number(harm.value), { soft: soft.checked })
        : a === 'gain' ? (f) => D.gain(f, Number(db.value))
          : a === 'bits' ? (f) => D.clip(Float32Array.from(f, (v) => Math.round(v * 2 ** (Number(bits.value) - 1)) / 2 ** (Number(bits.value) - 1)))
            : PROCESSES.find((x) => x[0] === a)[2];
    change(onFrames(fn, all), label);
  }

  async function effectsDialog() {
    const eff = h('select', D.EFFECTS.map((e) => h('option', { value: e.id, title: e.help }, e.label)));
    const from = h('input', { type: 'range', min: 0, max: 100, value: 0 });
    const to = h('input', { type: 'range', min: 0, max: 100, value: 60 });
    const target = targetField();
    const help = h('div.small.muted');
    const c = h('canvas.wt-mini');
    const show = () => {
      help.textContent = D.effectById(eff.value).help;
      const all = target.value === 'all';
      const [a, b] = all ? [0, n() - 1] : range();
      const out = D.effectAcross(T().frames, eff.value, { from: Number(from.value) / 100, to: Number(to.value) / 100, first: a, last: b });
      if (canDraw(c)) drawWave(c, out[S.cur], { ghost: T().frames[S.cur], fairlight: S.view === 'fairlight' });
    };
    for (const x of [eff, from, to, target]) x.addEventListener('input', show);
    const body = h('div.wt-dialog', h('div.wt-dialog-cols', h('div.col', h('label.field', 'Effect', eff), help, h('label.field', 'Amount on the first frame', from), h('label.field', 'Amount on the last frame', to), h('label.field', 'Apply to', target),
      shortNote('An effect drawn across frames: its amount goes from the first value on the first frame to the second on the last (WaveEdit\'s effects, baked in).')), c));
    nextFrame(show);
    if (!(await dialog('Effects', body, [{ label: 'Cancel', value: false }, { label: 'Apply', value: true, primary: true }], { wide: true }))) return;
    const all = target.value === 'all', [a, b] = all ? [0, n() - 1] : range();
    change(withFrames(T(), D.effectAcross(T().frames, eff.value, { from: Number(from.value) / 100, to: Number(to.value) / 100, first: a, last: b })), D.effectById(eff.value).label);
  }

  async function randomizeDialog() {
    const how = h('select', h('option', { value: 'harmonics' }, 'Harmonic levels'), h('option', { value: 'phases' }, 'Harmonic phases (same sound, new shape)'), h('option', { value: 'samples' }, 'Add noise'));
    const amount = h('input', { type: 'range', min: 0, max: 100, value: 30 });
    const seed = h('input', { type: 'number', min: 1, max: 999999, value: Math.floor(Math.random() * 999999) + 1 });
    const target = targetField();
    const body = h('div.col', h('label.field', 'Change', how), h('label.field', 'Amount', amount), h('label.field', 'Seed', seed), h('label.field', 'Apply to', target),
      h('div.small.muted', 'The same seed gives the same result.'));
    if (!(await dialog('Randomize', body, [{ label: 'Cancel', value: false }, { label: 'Randomize', value: true, primary: true }]))) return;
    const all = target.value === 'all';
    const idx = T().frames.map((_, k) => k).filter((k) => all || inSel(k));
    const out = D.randomize(idx.map((k) => T().frames[k]), { amount: Number(amount.value) / 100, how: how.value, seed: Number(seed.value) });
    change(onFrames((f, k) => out[idx.indexOf(k)], all), 'Randomized');
  }

  async function newDialog() {
    const frames = h('input', { type: 'number', min: 1, max: MAX_FRAMES, value: hook.frames.max });
    const length = h('select', FRAME_LENGTHS.map((L) => h('option', { value: String(L), selected: L === hook.frameLength }, String(L))));
    const start = h('select', [['sine', 'Sine'], ['saw', 'Saw'], ['square', 'Square'], ['triangle', 'Triangle'], ['silence', 'Silence']].map(([v, l]) => h('option', { value: v }, l)));
    const v = await dialog('New wavetable', h('div.col', h('label.field', 'Frames', frames), h('label.field', 'Frame length', length), h('label.field', 'Every frame', start)),
      [{ label: 'Cancel', value: null }, { label: 'New', value: () => ({ n: Number(frames.value), L: Number(length.value), s: start.value }), primary: true }]);
    if (!v) return;
    const f = v.s === 'silence' ? null : shape(v.s, v.L);
    change(createTable({ name: 'New', frameLength: v.L, frames: Math.max(1, Math.min(MAX_FRAMES, v.n)), fill: f ? () => f : null }), 'New table');
    S.cur = 0; S.a = 0; S.b = 0; S.keys.clear(); S.from = 'new'; render();
  }

  // ------------------------------------------------------------------ frame actions
  const frameOps = {
    copy: () => { S.clip = Float32Array.from(T().frames[S.cur]); toast(`Frame ${S.cur + 1} copied`, 'good', 1200); render(); },
    paste: () => { if (S.clip) change(onFrames(() => (S.clip.length === T().frameLength ? Float32Array.from(S.clip) : resizeLength({ frames: [S.clip], frameLength: S.clip.length }, T().frameLength).frames[0])), 'Pasted'); },
    clear: () => change(onFrames((f) => new Float32Array(f.length)), 'Cleared'),
    insert: () => { if (n() >= MAX_FRAMES) return; const out = T().frames.map((f) => Float32Array.from(f)); out.splice(S.cur + 1, 0, Float32Array.from(T().frames[S.cur])); S.cur += 1; S.a = S.b = S.cur; change(withFrames(T(), out), 'Frame inserted'); },
    remove: () => { if (n() <= 1) return; const [a, b] = range(); const out = T().frames.filter((_, k) => k < a || k > b).map((f) => Float32Array.from(f)); if (!out.length) return; S.cur = Math.min(a, out.length - 1); S.a = S.b = S.cur; change(withFrames(T(), out), 'Deleted'); },
  };

  // ------------------------------------------------------------------ drawing by hand
  function attachDraw(canvas, kind) {
    canvas.addEventListener('pointerdown', (e) => {
      if (!canDraw(canvas)) return;
      e.preventDefault();
      canvas.setPointerCapture?.(e.pointerId);
      const box = canvas.getBoundingClientRect();
      const xy = (ev) => [ev.clientX - box.left, ev.clientY - box.top];
      const frame = Float32Array.from(T().frames[S.cur]);
      const before = Float32Array.from(frame);
      let shown = kind === 'wave' ? drawWave(canvas, frame, { fairlight: S.view === 'fairlight' }) : drawHarmonics(canvas, frame, { fairlight: S.view === 'fairlight' });
      const H = kind === 'harm' ? harmonics(frame, shown.count) : null;
      const start = kind === 'wave' ? shown.at(...xy(e)) : null;
      let last = start;
      const apply = (ev) => {
        if (kind === 'harm') {
          const { k, m } = shown.at(...xy(ev));
          H.mag[k] = S.tool === 'erase' ? 0 : m;
          if (H.phase[k] === 0 && k > 0) H.phase[k] = -Math.PI / 2;
          const out = fromHarmonics(H.mag, H.phase, frame.length);
          frame.set(out);
          shown = drawHarmonics(canvas, frame, { top: shown.top, fairlight: S.view === 'fairlight' });
          return;
        }
        const p = shown.at(...xy(ev));
        if (S.tool === 'line') { frame.set(before); const [a, b] = start.i <= p.i ? [start, p] : [p, start]; for (let i = a.i; i <= b.i; i++) frame[i] = a.v + (b.v - a.v) * (b.i === a.i ? 1 : (i - a.i) / (b.i - a.i)); }
        else if (S.tool === 'smooth') { const r = Math.max(2, Math.round(frame.length / 64)); for (let i = p.i - r; i <= p.i + r; i++) { const j = (i + frame.length) % frame.length; frame[j] += ((frame[(j + 1) % frame.length] + frame[(j - 1 + frame.length) % frame.length]) / 2 - frame[j]) * 0.5; } }
        else {
          const v = S.tool === 'erase' ? 0 : p.v;
          const d = Math.abs(p.i - last.i);
          for (let s2 = 0; s2 <= d; s2++) { const i = last.i + Math.sign(p.i - last.i) * s2; frame[i] = last.v + ((S.tool === 'erase' ? 0 : v) - last.v) * (d ? s2 / d : 1); if (S.tool === 'erase') frame[i] = 0; }
          last = { i: p.i, v };
        }
        shown = drawWave(canvas, frame, { ghost: before, fairlight: S.view === 'fairlight' });
      };
      apply(e);
      const move = (ev) => apply(ev);
      const up = () => { canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); change(onFrames((f, k) => (k === S.cur ? frame : Float32Array.from(f)), false)); };
      canvas.addEventListener('pointermove', move);
      canvas.addEventListener('pointerup', up);
    });
  }

  // ------------------------------------------------------------------ the display
  let hit = null;
  function drawDisplay() {
    const c = el.display;
    if (!canDraw(c)) return;
    const t = T();
    if (S.view === 'grid') {
      const sel = new Set(); const [a, b] = range(); for (let k = a; k <= b; k++) sel.add(k);
      hit = drawGrid(c, t, { selected: sel, current: S.cur });
      c.style.height = `${hit.height}px`;
      return;
    }
    c.style.height = '';
    const pos = preview.playing ? S.pv.at : S.pv.position;
    if (S.view === 'waterfall') { const sel = new Set(); const [a, b] = range(); if (b > a) for (let k = a; k <= b; k++) sel.add(k); hit = drawWaterfall(c, t, { scale: S.scale, angle: S.angle, position: pos, selected: sel }); }
    else hit = drawFairlight(c, t, { traces: S.traces, position: pos, title: t.name || 'WAVE VIEW', info: [`POS ${Math.round(pos * 100)}%`, `FRAME ${Math.round(pos * (n() - 1)) + 1}`, `TRACES ${Math.min(S.traces, n())}`] });
  }
  function attachDisplay(c) {
    c.addEventListener('pointerdown', (e) => {
      if (!hit) return;
      const box = c.getBoundingClientRect();
      const at = (ev) => [ev.clientX - box.left, ev.clientY - box.top];
      if (S.view === 'grid') { const f = hit.hit(...at(e)); if (f >= 0) select(f, e.shiftKey); return; }
      c.setPointerCapture?.(e.pointerId);
      const set = (ev) => { const p = hit.hit(...at(ev)); S.pv.position = p; S.cur = Math.round(p * (n() - 1)); if (!ev.shiftKey) { S.a = S.b = S.cur; } preview.set({ position: p }); drawDisplay(); };
      set(e);
      const move = (ev) => set(ev);
      const up = () => { c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); render(); };
      c.addEventListener('pointermove', move);
      c.addEventListener('pointerup', up);
    });
  }
  preview.onPosition = (at) => { S.pv.at = at; if (!raf && !destroyed && S.view !== 'grid') raf = nextFrame(() => { raf = 0; drawDisplay(); if (el.pos && S.pv.scan) el.pos.value = String(Math.round(at * 1000)); }); };

  // ------------------------------------------------------------------ the parts of the page
  function header() {
    const ss = slots();
    if (ss.length && !ss.some((s) => s.id === S.slot)) S.slot = ss.find((s) => !s.readOnly)?.id ?? ss[0].id;
    const slotSel = ss.length ? h('select', { title: words.slot ?? 'The slot on the unit', onchange: (e) => { const s = ss[e.target.selectedIndex]; S.slot = s.id; } },
      ss.map((s) => h('option', { selected: s.id === S.slot }, `${s.label}${s.name ? ` ${s.name}` : ''}${s.readOnly ? ' (read only)' : ''}`))) : null;
    const can = (x) => (x?.needs ? g.can?.(x.needs) !== false : true);
    return h('div.row.obj-head', h('h1', hook.page), h('div.obj-actions',
      slotSel ? h('label.row.target', h('span.muted', 'Slot'), slotSel) : null,
      hook.read ? h('button.btn', { onclick: readSlot, disabled: !can(hook), title: words.read?.title ?? 'Read the wavetable of the slot from the unit' }, icon('download'), words.read?.text ?? 'Get from device') : null,
      hook.send ? h('button.btn.primary', { onclick: sendSlot, disabled: !can(hook), title: words.send?.title ?? 'Send this table to the slot (fitted to the unit)' }, icon('paper-plane'), words.send?.text ?? 'Send to device') : null,
      h('button.btn', { onclick: openFile, title: `WAV, AIFF or raw sound${devExts().length ? `, or ${devExts().join(' / ')}` : ''}` }, icon('folder-open'), 'Open...'),
      h('button.btn', { onclick: saveFile, title: 'Save this table as a file' }, icon('floppy-disk'), 'Save...')));
  }
  function tableBar() {
    const t = T();
    const fitNotes = fitTable(t, hook).notes;
    const name = h('input.wt-name', { type: 'text', value: t.name || '', maxlength: hook.names?.length || 64, spellcheck: false, title: hook.names?.length ? `Up to ${hook.names.length} characters` : 'The table\'s name' });
    name.addEventListener('change', () => { const v = fitName(name.value, hook.names); if (v !== t.name) change({ ...cloneTable(T()), name: v }); });
    return h('div.row.wrap.wt-bar', h('label.row', 'Name', name),
      h('span.small.muted', `${n()} frame${n() > 1 ? 's' : ''} x ${t.frameLength}${S.dirty ? ', changed' : S.from === 'device' ? ', as read' : ''}`),
      fitNotes.length ? h('span.small.wt-warn', { title: `Sending or saving fitted: ${fitNotes.join('; ')}` }, 'Fitted to the unit on Send or Save') : null,
      h('span.grow'),
      h('button.btn.small', { onclick: newDialog }, 'New...'),
      h('button.btn.small', { onclick: generateDialog, title: 'Shapes, harmonics, vowels, sync, FM, phase distortion, folding, random, your own formula' }, 'Generate...'),
      h('button.btn.small', { onclick: async () => { const fs = await pickFiles('.wav,.wave,.aif,.aiff,.aifc,.raw,.bin,.pcm', true); if (fs.length) await importDialog(fs); }, title: 'WAV / AIFF / raw: a wavetable, single cycles, or a long sample' }, 'Import...'),
      h('button.btn.small', { onclick: buildDialog, title: 'Morph, fill between keys, resize, ping-pong' }, 'Build...'),
      h('button.btn.small', { onclick: processDialog, title: 'Normalize, offset, smooth, band-limit, invert, reverse, align, gain, quantize' }, 'Process...'),
      h('button.btn.small', { onclick: effectsDialog, title: 'WaveEdit\'s effects, drawn across frames' }, 'Effects...'),
      h('button.btn.small', { onclick: randomizeDialog }, 'Randomize...'),
      h('button.btn.small', { onclick: undo, disabled: !S.undo.length, title: 'Undo (Ctrl+Z)' }, 'Undo'),
      h('button.btn.small', { onclick: redo, disabled: !S.redo.length, title: 'Redo (Ctrl+Y)' }, 'Redo'));
  }
  function display() {
    el.display = h('canvas.wt-display' + (S.view === 'grid' ? '.wt-grid' : ''));
    attachDisplay(el.display);
    const opts = S.view === 'fairlight'
      ? h('label.row.small', 'Traces', h('select', { onchange: (e) => { S.traces = Number(e.target.value); drawDisplay(); } }, TRACE_CHOICES.map((x) => h('option', { value: String(x), selected: x === S.traces }, String(x)))))
      : S.view === 'waterfall' ? h('span.row',
        h('label.row.small', 'Scale', h('input', { type: 'range', min: 0, max: 100, value: Math.round(S.scale * 100), oninput: (e) => { S.scale = Number(e.target.value) / 100; drawDisplay(); } })),
        h('label.row.small', 'Angle', h('input', { type: 'range', min: 0, max: 100, value: Math.round(S.angle * 100), oninput: (e) => { S.angle = Number(e.target.value) / 100; drawDisplay(); } })))
        : null;
    return h('div.card.wt-card', h('div.card-head.row.wrap',
      h('div.wt-seg', VIEWS.map(([v, l, tip]) => h(`button.btn.small${S.view === v ? '.primary' : ''}`, { title: tip, onclick: () => { S.view = v; render(); } }, l))),
      opts, h('span.grow'), h('span.small.muted', S.view === 'grid' ? 'Click a frame; shift-click to select to it' : 'Click or drag to move the position')),
    el.display);
  }
  function strip() {
    const pk = peakOf(T().frames) || 1;
    return h('div.wt-strip', T().frames.map((f, k) => {
      const c = h('canvas.wt-thumb', { title: `Frame ${k + 1}${S.keys.has(k) ? ' (key)' : ''}` });
      nextFrame(() => { if (canDraw(c)) drawThumb(c, f, { peak: pk, selected: inSel(k), current: k === S.cur, fairlight: S.view === 'fairlight' }); });
      return h(`div.wt-cell${k === S.cur ? '.current' : ''}${inSel(k) ? '.selected' : ''}`, { onclick: (e) => select(k, e.shiftKey) }, c, h('span.small', `${k + 1}${S.keys.has(k) ? ' K' : ''}`));
    }));
  }
  function editor() {
    el.wave = h('canvas.wt-wave');
    el.harm = h('canvas.wt-harm');
    attachDraw(el.wave, 'wave');
    attachDraw(el.harm, 'harm');
    const tools = [['pencil', 'Pencil', 'Draw the samples'], ['line', 'Line', 'Drag a straight line'], ['smooth', 'Smooth', 'Smooth where you drag'], ['erase', 'Eraser', 'Set samples (or harmonics) to zero']];
    const [a, b] = range();
    return h('div.card.wt-card', h('div.card-head.row.wrap',
      h('h2', `Frame ${S.cur + 1} of ${n()}`), b > a ? h('span.small.muted', `selected ${a + 1}-${b + 1}`) : null,
      h('label.row.small', { title: 'A key frame stays when Build fills between keys' }, h('input', { type: 'checkbox', checked: S.keys.has(S.cur), onchange: (e) => { if (e.target.checked) S.keys.add(S.cur); else S.keys.delete(S.cur); render(); } }), 'Key'),
      h('span.grow'),
      h('div.wt-seg', tools.map(([v, l, tip]) => h(`button.btn.small${S.tool === v ? '.primary' : ''}`, { title: tip, onclick: () => { S.tool = v; render(); } }, l))),
      h('button.btn.small', { onclick: frameOps.copy }, 'Copy'), h('button.btn.small', { onclick: frameOps.paste, disabled: !S.clip, title: 'Paste into the selected frames' }, 'Paste'),
      h('button.btn.small', { onclick: frameOps.clear, title: 'Silence the selected frames' }, 'Clear'), h('button.btn.small', { onclick: frameOps.insert, disabled: n() >= MAX_FRAMES, title: 'A copy of this frame after it' }, 'Insert'),
      h('button.btn.small', { onclick: frameOps.remove, disabled: n() <= 1, title: 'Delete the selected frames' }, 'Delete')),
    h('div.small.muted.wt-label', 'Waveform'), el.wave, h('div.small.muted.wt-label', 'Harmonics (bar 0 is the offset)'), el.harm);
  }
  function previewBar() {
    const P = S.pv;
    const note = h('select', { title: 'The note it plays at', onchange: (e) => { P.note = Number(e.target.value); preview.set({ note: P.note }); } },
      Array.from({ length: 61 }, (_, i) => 24 + i).map((m) => h('option', { value: String(m), selected: m === P.note }, noteName(m))));
    el.pos = h('input', { type: 'range', min: 0, max: 1000, value: Math.round(P.position * 1000), title: 'Position in the table',
      oninput: (e) => { P.position = Number(e.target.value) / 1000; S.cur = Math.round(P.position * (n() - 1)); preview.set({ position: P.position }); drawDisplay(); } });
    el.pos.addEventListener('change', () => { S.a = S.b = S.cur; render(); });
    const scan = h('select', { title: 'Sweep the position', onchange: (e) => { P.scan = Number(e.target.value); preview.set({ rate: P.scan }); } }, SCANS.map(([v, l]) => h('option', { value: String(v), selected: v === P.scan }, l)));
    const shapeSel = h('select', { title: 'Sweep up only, or up and down', onchange: (e) => { P.shape = e.target.value; preview.set({ shape: P.shape }); } }, h('option', { value: 'saw', selected: P.shape === 'saw' }, 'Up'), h('option', { value: 'tri', selected: P.shape === 'tri' }, 'Up and down'));
    const play = h('button.btn.small' + (preview.playing ? '.primary' : ''), { title: 'Play / stop (Space)', onclick: togglePlay }, preview.playing ? 'Stop' : 'Play');
    return h('div.card.wt-preview.row.wrap', play,
      h('label.row.small', 'Note', note), h('label.row.small.grow', 'Position', el.pos), h('label.row.small', 'Scan', scan, shapeSel),
      h('label.row.small', { title: 'Blend between frames (off: step from one to the next)' }, h('input', { type: 'checkbox', checked: P.interpolate, onchange: (e) => { P.interpolate = e.target.checked; preview.set({ interpolate: P.interpolate }); } }), 'Blend'),
      h('label.row.small', 'Volume', h('input', { type: 'range', min: 0, max: 100, value: Math.round(P.volume * 200), oninput: (e) => { P.volume = Number(e.target.value) / 200; preview.set({ volume: P.volume }); } })));
  }
  async function togglePlay() {
    try {
      if (preview.playing) preview.stop();
      else { const P = S.pv; await preview.start(T(), { note: P.note, position: P.position, rate: P.scan, shape: P.shape, interpolate: P.interpolate, volume: P.volume }); }
    } catch (err) { toast(`Cannot play: ${err.message}`, 'warn', 4000); }
    render();
  }

  function render() {
    if (destroyed) return;
    clear(root);
    root.classList?.add('wt-page');
    root.append(header(),
      shortNote(`${hook.note || limitsText(hook)}${hook.help ? ` ${hook.help}` : ''} Changes stay here until sent or saved.`),
      tableBar(), display(), previewBar(), strip(), editor());
    nextFrame(() => {
      if (destroyed) return;
      drawDisplay();
      if (canDraw(el.wave)) drawWave(el.wave, T().frames[S.cur], { fairlight: S.view === 'fairlight' });
      if (canDraw(el.harm)) drawHarmonics(el.harm, T().frames[S.cur], { fairlight: S.view === 'fairlight' });
    });
  }

  // ------------------------------------------------------------------ keys and size
  const onKey = (e) => {
    if (!root.isConnected || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName || '') || document.querySelector('wa-dialog[open]')) return;
    if (e.key === ' ') { e.preventDefault(); togglePlay(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); select(S.cur + (e.key === 'ArrowLeft' ? -1 : 1), e.shiftKey); }
  };
  globalThis.document?.addEventListener?.('keydown', onKey);
  const ro = globalThis.ResizeObserver ? new ResizeObserver(() => { if (!destroyed) drawDisplay(); }) : null;
  ensureStyles();
  render();
  ro?.observe(root);
  return {
    destroy() {
      destroyed = true;
      if (raf) globalThis.cancelAnimationFrame?.(raf);
      globalThis.document?.removeEventListener?.('keydown', onKey);
      ro?.disconnect();
      preview.destroy();
    },
  };
}

/** The page's own stylesheet (css/wavetable.css), added once. */
function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById?.('wt-styles')) return;
  const link = document.createElement('link');
  link.id = 'wt-styles';
  link.rel = 'stylesheet';
  link.href = new URL('../../../../css/wavetable.css', import.meta.url).href;
  document.head?.appendChild(link);
}


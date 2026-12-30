// The pages of the Nina that work on whole files: the 16-step sequencer of the preset that is open, the pattern banks and the layer setups. Notes are
// shown in the shared pattern views. Nothing here goes over MIDI. docs/devices/melbourne-instruments-nina.md.
import { h, clear, toast, shortNote, confirmDialog, formDialog, downloadBlob, pickFiles } from '../../core/ui/dom.js';
import { view as grooveView } from '../generic/views/groove-pattern.js';
import * as X from './melbourne-nina-protocol.js';
import * as S from './melbourne-nina-sound.js';
import * as K from './melbourne-nina-bank.js';
import * as P from './melbourne-nina-pattern.js';
import * as L from './melbourne-nina-layers.js';
import { LAYER_ROWS, ZONE_ROWS } from './melbourne-nina-layers.js';

const three = (n) => String(n).padStart(3, '0'), PLACES = 127, range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from), stepsText = (n) => `${n} step${n === 1 ? '' : 's'}`;
const guarded = (g) => (what, fn) => async () => { try { await fn(); } catch (err) { if (!err?.cancelled) g.error(err, what); } };
const field = (label, el, title = '') => h('label.small', { title, style: 'margin-right: 1em; display: inline-flex; gap: 0.4em; align-items: center' }, h('span.muted', label), el);
const select = (label, value, options, onchange) => h('select', { 'aria-label': label, onchange: (e) => onchange(e.target.value) }, ...options.map(([v, t]) => h('option', { value: String(v), selected: String(v) === String(value) }, t)));
/** One stored value, shown as on the unit. It stays as it is in the file until it is edited. */
export function control(r, v, put, label = r.label) {
  const name = `${label}`; if (r.list) return field(r.label, select(name, S.placeOf(v ?? 0, r.list.length), r.list.map((t, i) => [i, t]), (i) => put(Number(i) / r.list.length)), r.help);
  const [from, n] = r.count ?? [], [a, b] = r.count ? [from, from + n - 1] : r.shows ?? [0, 100], text = r.count ? String(from + S.placeOf(v ?? 0, n)) : S.textOf(r, v ?? 0);
  return field(r.label, h('input', { type: 'text', size: 5, value: text, 'aria-label': name, onchange: (e) => { const x = Number(e.target.value.trim().replace(',', '.')); if (!e.target.value.trim() || !Number.isFinite(x) || x < a || x > b) { e.target.value = text; toast(`${label}: ${a} to ${b}.`, 'warn'); return; } put(r.count ? Math.round(x - from) / n : (x - a) / (b - a)); } }), [r.help, `${a} to ${b}`].filter(Boolean).join('. '));
}
const transport = { tempo: { min: 10, max: 240 }, clock: 'none', unit: false };
/** The notes of a step hold what belongs to the whole step: after an edit the page shows what the file has. */
const again = (g, a, b) => { const key = (l) => l.map((e) => [e.tick, e.note, e.ctl, e.vel, e.gate, e.value, e.tie, e.chance, e.late].join()).sort().join(';'); if (key(a) !== key(b)) queueMicrotask(() => g.emit?.('groove-batch', { reload: true })); };

// ------------------------------------------------------------------ the 16-step sequencer
export const seqCount = (d) => S.placeOf(X.valueOf(d, X.COMMON, '/seq/num_steps') ?? 0, 16) + 1;
const texts = (d) => range(16).map((i) => X.seqStep(d, i));
export function seqGroove(g) {
  const now = () => g.objectData.patch, model = () => { const d = now(), n = seqCount(d); return { name: X.nameOf(d), ppq: P.PPQ, length: n * P.STEP, timeSig: [4, 4], tempo: X.valueOf(d, X.COMMON, '/cmn/tempo_bpm') ?? 120, swing: 0.5, parts: [{ key: 'x', label: 'Steps', kind: 'melodic', channel: g.channel ?? 0 }], events: P.seqEvents(texts(d), n) }; };
  return { groove: {
    ppq: P.PPQ,
    patterns: {
      label: 'Notes', banks: [['x', 'Preset']], count: 1, slotLabel: () => '', embedded: true, open: model, writable: () => true, grids: [[P.STEP, 'Step']], lengthTicks: true, lengths: () => range(16, 1).map((n) => [n * P.STEP, stepsText(n)]), limits: { grid: P.STEP, gateGrid: P.GATE, length: 16 * P.STEP, velocity: [127, 127] },
      keep: (_a, _b, _i, p) => {
        const d = Uint8Array.from(now()), n = Math.max(1, Math.min(16, Math.round(p.length / P.STEP))), { texts: out, left } = P.seqTexts(texts(d), n, p.events); out.forEach((t, i) => X.setSeqStep(d, i, t)); if (n !== seqCount(d)) X.setValue(d, X.COMMON, '/seq/num_steps', Math.fround((n - 1) / 16));
        g.setObjectData('patch', d, { edit: true, key: 'steps' }); if (left) toast(`${left} notes left out: a step holds ${P.SEQ_NOTES} notes, and none can start under a tie.`, 'warn', 4000); again(g, p.events, P.seqEvents(texts(d), n));
      },
    },
    transport, preview: { label: 'Editor plays', note: 'Plays these notes on the sound that is loaded on the Nina, one step as a 16th note.', channel: (part) => part.channel ?? null }, record: { live: true, tracker: true },
  } };
}
export function stepsView(root, g) {
  const top = h('div.obj-top.groove-top'), pane = h('div'), before = g.grooveState; let view = null, known = null, mine = false; root.append(top, pane);
  function render() {
    view?.destroy?.(); view = null; clear(top); clear(pane); if (!g.objectData.patch) g.setObjectData('patch', X.initPatch()); known = g.objectData.patch;
    top.append(h('h1', 'Step sequencer'), h('span.muted', X.nameOf(known)), shortNote('The steps are part of the preset on the Patch page: save that one in a bank. A note is half a step long; drag it over more steps for a tie. The Nina plays every note with velocity 127, and moves all of them so that the first note of step 1 is the key that you hold. Note value and Hold: Patch page, Patch tab.'));
    const gr = seqGroove(g), keep = gr.groove.patterns.keep; gr.groove.patterns.keep = (...a) => { mine = true; try { keep(...a); } finally { mine = false; } known = g.objectData.patch; }; g.grooveState = {}; view = grooveView(pane, g, gr);
  }
  const off = g.on?.('object', (key) => { if (key === 'patch' && !mine && g.objectData.patch !== known) render(); }); render();
  return { destroy() { off?.(); view?.destroy?.(); g.grooveState = before; } };
}

// ------------------------------------------------------------------ pattern banks
export const PATTERN_FILE = 'NINA_PATTERN_BANK';
export const patternState = (g) => (g.ninaPatterns ??= { bank: null, n: 1, track: 0, lock: '', undo: null });
const jsonOf = (item) => (item ? (item.j ??= P.readPattern(item.bytes)) : null);
/** A demo pattern of our own. */
export function demoPattern() {
  const j = P.initPattern(), put = (t, i, notes, more = {}) => P.putEvents(j, t, { length: P.STEP * 16, events: [...P.trackEvents(j, t).events, ...notes.map((note) => ({ part: 'x', tick: i * P.STEP, note, vel: 100, gate: P.GATE, ...more }))] });
  for (const i of [0, 4, 8, 12]) put(0, i, [36]); for (const i of [2, 6, 10, 14]) put(1, i, [60, 63, 67], { vel: 80 }); for (const [i, n] of [[0, 48], [3, 48], [6, 51], [11, 46]]) put(2, i, [n], { gate: 24 }); for (const i of [0, 7]) put(3, i, [79], { chance: 5 });
  P.setStep(j, 2, 6, P.lockText([[22, 0xa000]]), 'params'); return j;
}
const demoPatterns = () => { const b = K.newBank('DEMO'), j = demoPattern(); b.items.set(1, { name: 'OWN_DEMO', bytes: P.writePattern(j) }); return b; };
export const patternBankFile = (b) => { for (const x of b.items.values()) if (x.edited) x.bytes = P.writePattern(x.j); return K.writeBank(b); };
const lockLabel = (k) => { const r = S.rowOf(P.LOCKS[k]); return `${r.group ? `${r.group}: ` : ''}${r.label}`; };

/** def.groove of a track of the pattern that is open. changed(): after an edit. */
export function trackGroove(g, j, t, changed = () => {}) {
  const st = patternState(g), ch = S.placeOf(P.layer(j, t, '~Midi_Channel_Filter') ?? 0, 17), tempo = X.valueOf(P.presetOf(j, 0) ?? X.initPatch(), X.COMMON, '/cmn/tempo_bpm') ?? 120;
  const model = () => ({ name: '', ppq: P.PPQ, timeSig: [4, 4], tempo, swing: 0.5, parts: [{ key: 'x', label: `Track ${t + 1}`, kind: 'melodic', channel: ch ? ch - 1 : g.channel ?? 0 }], ...P.trackEvents(j, t) });
  return { groove: {
    ppq: P.PPQ,
    patterns: {
      label: 'Notes', banks: [['x', 'Track']], count: 1, slotLabel: () => '', embedded: true, open: model, writable: () => true, grids: [[P.STEP, 'Step']], lengthTicks: true, lengths: () => range(P.STEPS, 1).map((n) => [n * P.STEP, stepsText(n)]), limits: { grid: P.STEP, gateGrid: 1, length: P.STEPS * P.STEP, velocity: [1, 127] },
      keep: (_a, _b, _i, p) => { const { left } = P.putEvents(j, t, p); changed(); if (left) toast(`${left} notes left out: a step holds 3 notes.`, 'warn', 3500); again(g, p.events, P.trackEvents(j, t).events); },
      noteFields: [{ key: 'chance', label: 'Chance', default: 0, options: P.CHANCES.map((c, i) => [i, c]), help: 'How often the step plays; 1 of 4: the first of every four rounds. 100 %: the track probability counts' }, { key: 'late', label: 'Timing', min: -P.LATE, max: P.LATE, default: 0, help: `${-P.LATE} to ${P.LATE}: half a step early or late` }, { key: 'tie', label: 'Tie', default: 0, options: [[0, 'Off'], [1, 'On']], help: 'The step has no note off of its own' }],
    },
    motion: { perStep: true, controls: (p) => { const used = new Set((p?.events ?? []).filter((e) => e.ctl !== undefined).map((e) => Number(e.ctl))); if (st.lock !== '') used.add(Number(st.lock)); return [...used].sort((a, b) => a - b).map((k) => ({ key: k, label: lockLabel(k), min: 0, max: P.UNLOCK, format: (v) => S.textOf(S.rowOf(P.LOCKS[k]), v / P.UNLOCK) })); } },
    transport, preview: { label: 'Editor plays', note: 'Plays the notes of this track on the sound that is loaded on the Nina: forward, at clock multiplier 1, without chance, timing, shuffle and locks. The Nina needs Note passthrough on.', channel: (part) => part.channel ?? null }, record: { live: true, tracker: true },
  } };
}

export function patternsView(root, g) {
  const st = patternState(g), guard = guarded(g), top = h('div.obj-top.groove-top'), body = h('div'), set = h('div.card.wide'), tabs = h('div.row', { role: 'tablist', style: 'gap: 0.4em; margin: 0.6em 0' }), track = h('div.card.wide'), pane = h('div'), before = g.grooveState; let view = null;
  root.append(top, body); if (g.demo && !st.bank) st.bank = demoPatterns();
  const item = () => st.bank?.items.get(st.n) ?? null, touched = () => { const x = item(); if (x) { x.edited = true; st.bank.dirty = true; } }, drop = async () => !st.bank?.dirty || confirmDialog('Open another bank', 'Changes in this pattern bank that you have not saved as a file are lost.', 'Open', true);
  const freeName = (t) => { const n = K.cleanName(t); if (!n) throw new Error('The pattern needs a name.'); if (/^(BLANK|BASIC)$/.test(n)) throw new Error(`The Nina takes ${n} as an empty place. Choose another name.`); return n; };
  const place = async (x, what) => { if (!st.bank) st.bank = K.newBank(); const old = item(); if (old && !(await confirmDialog(what, `${three(st.n)} is ${old.name}. Replace it in the bank?`, 'Replace', true))) return; st.undo = { n: st.n, item: old }; st.bank.items.set(st.n, x); st.bank.dirty = true; render(); };
  function head() {
    const b = st.bank; clear(top);
    top.append(h('h1', 'Patterns'), h('button.btn.small.primary', { onclick: guard('Open the bank', async () => { const [f] = await pickFiles('.zip', false) ?? []; if (!f || !(await drop())) return; const r = await K.readBank(new Uint8Array(await f.arrayBuffer()), f.name, P.readPattern); if (!r?.bank.items.size) throw new Error('This is no bank of Nina patterns.'); Object.assign(st, { bank: r.bank, n: Math.min(...r.bank.items.keys()), track: 0, undo: null }); toast(`${r.bank.items.size} patterns.${r.left.length ? ` Left out: ${r.left.slice(0, 3).join(', ')}` : ''}`, r.left.length ? 'warn' : 'good', 3000); render(); }) }, 'Open a bank'),
      h('button.btn.small', { onclick: guard('New bank', async () => { if (await drop()) { Object.assign(st, { bank: K.newBank(), n: 1, undo: null }); render(); } }) }, 'New bank'),
      h('button.btn.small', { disabled: !b?.items.size, title: `${PATTERN_FILE}_<name>.zip`, onclick: guard('Save the bank', () => { downloadBlob(patternBankFile(b), K.bankFile(b, PATTERN_FILE), 'application/zip'); b.dirty = false; }) }, 'Save the bank'),
      h('button.btn.small', { disabled: !st.undo, title: 'The pattern that was replaced or removed last', onclick: guard('Put back', () => { const u = st.undo; if (u.item) b.items.set(u.n, u.item); else b.items.delete(u.n); st.undo = null; st.n = u.n; render(); }) }, 'Put back'),
      shortNote('Copy the file to a USB stick (FAT32), outside of any folder. On the Nina: SYSTEM, Import Pattern Bank. OVERWRITE replaces the patterns with the same numbers. MERGE fills empty places and leaves out names that the bank has. A pattern holds the presets that its four tracks play. Make a backup on the Nina first.'));
  }
  const setValue = (put) => (r) => (v) => { put(r, v); touched(); render(); };
  function render() {
    view?.flush?.(); view?.destroy?.(); view = null; head(); clear(body); const b = st.bank;
    if (!b) { body.append(h('div.card.wide', h('div.empty', 'No bank open. Open a NINA_PATTERN_BANK file, or make a new bank.'))); return; }
    const x = item(), j = jsonOf(x); for (const el of [set, tabs, track, pane]) clear(el); body.append(set, tabs, track, pane);
    set.append(h('div.row', { style: 'flex-wrap: wrap' }, field('Name of the bank', h('input', { type: 'text', size: 16, maxLength: K.NAME_LENGTH, value: K.cleanName(b.name), 'aria-label': 'Name of the bank', onchange: (e) => { e.target.value = b.name = K.cleanName(e.target.value) || 'BANK'; } })),
      field('Pattern', select('Pattern', st.n, range(PLACES, 1).map((n) => [n, `${three(n)} ${b.items.get(n)?.name ?? '(empty)'}`]), (v) => { st.n = Number(v); render(); })),
      h('button.btn.small', { title: 'An empty pattern in this place', onclick: guard('New pattern', async () => { const f = await formDialog('New pattern', [{ key: 'name', label: 'Name', type: 'text', value: 'NEW' }], 'Make'); if (f) await place({ name: freeName(f.name), j: P.initPattern(), edited: true }, 'New pattern'); }) }, 'New pattern'),
      ...(x ? [h('button.btn.small', { title: 'This pattern in another place too', onclick: guard('Copy', async () => { const f = await formDialog('Copy the pattern', [{ key: 'n', label: 'To', type: 'select', value: String(range(PLACES, 1).find((n) => !b.items.has(n)) ?? 1), options: range(PLACES, 1).map((n) => ({ value: String(n), label: `${three(n)} ${b.items.get(n)?.name ?? '(empty)'}` })) }], 'Copy'); if (!f) return; const copy = { name: x.name, j: structuredClone(j), edited: true }; if (Number(f.n) === st.n) return; st.n = Number(f.n); await place(copy, 'Copy the pattern'); render(); }) }, 'Copy to...'),
        h('button.btn.small', { title: 'Out of this bank file. Put back undoes it', onclick: guard('Remove', () => { st.undo = { n: st.n, item: x }; b.items.delete(st.n); b.dirty = true; render(); }) }, 'Remove'),
        h('button.btn.small', { disabled: !x.edited || !x.bytes, title: 'As it was in the file', onclick: guard('Undo changes', async () => { if (await confirmDialog('Undo changes', `All changes in ${x.name} since the bank was opened or saved are lost.`, 'Undo', true)) { x.j = null; x.edited = false; render(); } }) }, 'Undo changes')] : [])));
    if (!j) { set.append(h('div.empty', 'This place is empty.')); return; }
    set.append(h('div.row', { style: 'flex-wrap: wrap; margin-top: 0.6em' }, field('Name', h('input', { type: 'text', size: 18, maxLength: K.NAME_LENGTH, value: x.name, 'aria-label': 'Name of the pattern', onchange: guard('Name', () => { const el = set.querySelector?.('[aria-label="Name of the pattern"]'); x.name = freeName(el?.value ?? x.name); b.dirty = true; render(); }) })), ...[...P.PATTERN_ROWS, ...ZONE_ROWS].map((r) => control(r, P.common(j, r.p), setValue((q, v) => P.setCommon(j, q.p, v))(r)))));
    tabs.append(...range(P.TRACKS).map((t) => h(`button.btn.small${t === st.track ? '.primary' : ''}`, { role: 'tab', 'aria-selected': String(t === st.track), onclick: () => { st.track = t; render(); } }, `Track ${t + 1}: ${P.presetName(j, t) || 'no name'}`)));
    const t = st.track, on = `/drm/track_on_${t}`, put = setValue((q, v) => P.setLayer(j, t, q.p, v));
    track.append(h('div.row', { style: 'flex-wrap: wrap' }, field('Track on', h('input', { type: 'checkbox', checked: P.common(j, on) === 1, 'aria-label': 'Track on', onchange: (e) => { P.setCommon(j, on, e.target.checked ? 1 : 0); touched(); } })), ...[...P.TRACK_ROWS, ...LAYER_ROWS].map((r) => control(r, P.layer(j, t, r.p), put(r)))),
      h('div.row', { style: 'flex-wrap: wrap; margin-top: 0.6em' }, h('button.btn.small', { title: 'The preset inside this track, on the Patch page. Changes there do not come back by themselves', onclick: guard('Open its preset', () => { const d = P.presetOf(j, t); if (!d) throw new Error('This track holds no preset that can be read.'); g.setObjectData('patch', d, { unsent: true }); toast(`${X.nameOf(d)} is on the Patch page.`, 'good', 2500); }) }, 'Open its preset'),
        h('button.btn.small', { title: 'The sound of the Patch page into this track', onclick: guard('Take the preset', async () => { const d = g.objectData.patch; if (!d) throw new Error('No sound on the Patch page yet.'); if (!(await confirmDialog('Take the preset', `Track ${t + 1} plays ${P.presetName(j, t) || 'a preset without a name'}. Replace it with ${X.nameOf(d)}?`, 'Replace', true))) return; P.setPreset(j, t, d); touched(); render(); }) }, 'Take from the Patch page'),
        field('Show a lock', select('Show a lock', st.lock, [['', 'only those in use'], ...P.LOCKS.map((_, k) => [k, lockLabel(k)])], (v) => { st.lock = v; render(); }), 'A lane under the notes: a value that counts for one step'), t === 0 ? h('span.small.muted', 'The tempo of the pattern is that of this preset.') : null));
    g.grooveState = {}; view = grooveView(pane, g, trackGroove(g, j, t, touched));
  }
  render(); return { destroy() { view?.destroy?.(); g.grooveState = before; } };
}

// ------------------------------------------------------------------ layer setups
export const layersState = (g) => (g.ninaLayers ??= { items: new Map(), n: 1, dirty: false });
export function layersView(root, g) {
  const st = layersState(g), guard = guarded(g), top = h('div.obj-top.groove-top'), body = h('div'); root.append(top, body); if (g.demo && !st.items.size) st.items.set(1, { name: 'OWN_DEMO', j: L.initLayers() });
  const named = (t) => { const n = K.cleanName(t); if (!n) throw new Error('The layer setup needs a name.'); return n; };
  function render() {
    clear(top); clear(body); const x = st.items.get(st.n);
    top.append(h('h1', 'Layers'), h('button.btn.small.primary', { title: 'patches_backup_NNNN.zip, as Backup on the Nina writes it', onclick: guard('Open a backup', async () => { const [f] = await pickFiles('.zip', false) ?? []; if (!f || (st.dirty && !(await confirmDialog('Open a backup', 'Changes in the layer setups that you have not saved are lost.', 'Open', true)))) return; const r = await L.readBackup(new Uint8Array(await f.arrayBuffer()), f.name); if (!r) throw new Error('This is no backup of a Nina.'); if (!r.items.size) throw new Error('This backup has no layer setups.'); Object.assign(st, { items: r.items, n: Math.min(...r.items.keys()), dirty: false }); toast(`${r.items.size} layer setups.`, 'good', 2500); render(); }) }, 'Open a backup'),
      h('button.btn.small', { disabled: !st.items.size, title: `${L.BACKUP} with these layer setups and nothing else`, onclick: guard('Save the layer setups', async () => { if (!(await confirmDialog('Save the layer setups', `The file has the name ${L.BACKUP}, the one that Restore on the Nina reads. Make a backup on the Nina first, and do not put this file over a backup of yours. Restore replaces the layer setups with the same numbers. It has no presets and no patterns for the Nina to replace.`, 'Save'))) return; downloadBlob(L.writeBackup(st.items), L.BACKUP, 'application/zip'); st.dirty = false; }) }, 'Save for Restore'),
      shortNote('The Nina gives layer setups out only with a backup (SYSTEM, Backup) and takes them back with Restore. Use a USB stick without other backup files: Restore also loads a wavetables_backup.zip. It writes a new backup of the Nina to the stick before it starts, and brings presets of old versions to the format of today.'));
    body.append(h('div.small', { style: 'margin: 0.4em 0 0.8em' }, h('b', 'Make a backup on the Nina first.'), ` Restore replaces the layer setups that have the same numbers as in the file. If the ${L.BACKUP} on the stick is a full backup, it replaces presets and whole pattern banks too.`));
    const line = h('div.row', { style: 'flex-wrap: wrap' }, field('Layer setup', select('Layer setup', st.n, range(PLACES, 1).map((n) => [n, `${three(n)} ${st.items.get(n)?.name ?? '(not in this file)'}`]), (v) => { st.n = Number(v); render(); })));
    const card = h('div.card.wide', line); body.append(card);
    if (!x) { line.append(h('button.btn.small', { onclick: guard('New layer setup', async () => { const f = await formDialog('New layer setup', [{ key: 'name', label: 'Name', type: 'text', value: 'LAYERS' }], 'Make'); if (!f) return; st.items.set(st.n, { name: named(f.name), j: L.initLayers() }); st.dirty = true; render(); }) }, 'New layer setup')); return; }
    const { j } = x, done = () => { st.dirty = true; render(); };
    line.append(field('Name', h('input', { type: 'text', size: 18, maxLength: K.NAME_LENGTH, value: x.name, 'aria-label': 'Name of the layer setup', onchange: (e) => guard('Name', () => { x.name = named(e.target.value); done(); })() })), h('button.btn.small', { title: 'Out of this file. On the Nina it stays', onclick: guard('Remove', async () => { if (!(await confirmDialog('Remove', `Take ${x.name} out of this file?`, 'Remove', true))) return; st.items.delete(st.n); done(); }) }, 'Remove'), ...ZONE_ROWS.map((r) => control(r, L.valueIn(j.common, r.p), (v) => { L.putIn(j.common, r.p, v); done(); })));
    const voices = range(4).reduce((a, t) => a + S.placeOf(L.valueIn(L.layerOf(j, t).params, '~Layer_Num_Voices') ?? 0, 13), 0); if (voices > 12) card.append(h('div.small.warn', `The layers ask for ${voices} voices. The Nina has 12.`));
    const list = range(PLACES, 1).map((n) => [n, String(n)]), with0 = (v) => (v >= 1 && v <= PLACES ? list : [[v, String(v)], ...list]);
    for (const t of range(4)) { const l = L.layerOf(j, t); body.append(h('div.card.wide', h('h3', `Layer ${t + 1}`), h('div.row', { style: 'flex-wrap: wrap' }, field('Bank', select(`Layer ${t + 1} bank`, l.bank_num, with0(l.bank_num), (v) => { l.bank_num = Number(v); done(); })), field('Preset', select(`Layer ${t + 1} preset`, l.patch_num, with0(l.patch_num).map(([n, s]) => [n, l.bank_num && K.bankOf(g)?.items.get(n) ? `${s} (${K.bankOf(g).items.get(n).name} in the open bank)` : s]), (v) => { l.patch_num = Number(v); done(); })), ...LAYER_ROWS.map((r) => control(r, L.valueIn(l.params, r.p), (v) => { L.putIn(l.params, r.p, v); done(); }, `Layer ${t + 1} ${r.label.toLowerCase()}`))))); }
  }
  render(); return { destroy() {} };
}

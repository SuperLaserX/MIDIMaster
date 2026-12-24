// Pages of the 3rd Wave editors beside the settings: the multisample slots, the sequences of the program shown, the unit's display.

import { h, clear, toast, formDialog, downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { pianoRoll } from '../../core/ui/pianoroll.js';
import { parseWav, writeWav, floatToInt16, mixToMono } from '../../core/wav.js';
import { writeSmf } from '../../core/midi/smf.js';
import { noteName } from '../../core/music.js';
import * as X from './groove-3rdwave-codec.js';
import { countOf, known, PATTERNS } from './groove-3rdwave-params.js';

const { C, S } = X;
const LOOPS = ['off', 'on when note on', 'always on'];
const FADES = ['off', 'equal volume', 'equal power'];
const DEPTHS = ['8 bit', '12 bit', '16 bit'];
const select = (list) => list.map((label, i) => ({ value: String(i), label }));
const NOTES = Array.from({ length: 128 }, (_, i) => ({ value: String(i), label: noteName(i) }));

// ------------------------------------------------------------------ multisamples
/** Asks for a slot: `more` is what each sample comes in, after a first message that counts them. */
export async function readSlot(g, request, first, more, timeout) {
  const got = [];
  const enough = () => { const head = got.find((m) => m.id === first); return !!head && got.length > head.count; };
  await g.client.request(request, {
    match: () => false, timeout, quiet: timeout,
    collect: (_m, raw) => { const id = X.idOf(raw); if (id !== first && id !== more) return false; const m = X.parse(raw); if (m) got.push(m); return !!m; },
    complete: enough,
  });
  const head = got.find((m) => m.id === first);
  return { name: head.text ?? '', samples: got.filter((m) => m.id === more).map((m) => m.sample) };
}
/** Samples in the order the unit wants them: by assigned note. */
export const inOrder = (list) => [...list].sort((a, b) => a.root - b.root);

/** Sends a multisample, one message at a time, each after the unit's word for the last. */
export async function sendSlot({ M, ask, rate }, g, n, name, samples, { progress = () => {}, cancelled = () => false } = {}) {
  const list = inOrder(samples);
  await ask(g, M.multisample(n, name, list.length), (m) => m.id === C.waveDone && m.type === S && m.n === n, 15000);
  for (const [i, s] of list.entries()) {
    if (cancelled()) throw new Error(`Stopped after ${i} of ${list.length} samples: the slot is not complete.`);
    progress(i / list.length, `Sending sample ${i + 1} of ${list.length}: ${s.name}`);
    const bytes = M.sample(n, s, s.little ?? true);
    await ask(g, bytes, (m) => m.id === C.sampleDone, 60000 + 1.5 * rate(g, bytes.length));
  }
}
/** Changes the settings of a slot's samples; the audio stays. */
export async function sendSettings({ M, ask }, g, n, samples) {
  await ask(g, M.params(n, samples.length), (m) => m.id === C.paramsReady, 10000);
  for (const s of samples) await ask(g, M.sampleParams(s, s.little ?? true), (m) => m.id === C.sampleParamsDone, 60000);
}
/** One WAV as a sample for a key range. */
export function sampleOf(wav, name, { root, low, high }) {
  const data = floatToInt16(mixToMono(wav.channels));
  const last = Math.max(0, data.length - 1);
  const loop = wav.loop && wav.loop.end > wav.loop.start ? wav.loop : null;
  return { name: name.slice(0, X.NAME), rate: wav.sampleRate, start: 0, end: last, loopStart: loop ? loop.start : 0, loopEnd: loop ? Math.min(last, loop.end) : last, crossfade: 0, volume: 1, pitch: 0, root, low, high, loop: loop ? 2 : 0, crossfadeType: 0, depth: 2, data };
}
/** Key ranges around the notes: each sample reaches half way to its neighbours. */
export function spread(roots) {
  return roots.map((r, i) => ({ root: r, low: i ? Math.floor((roots[i - 1] + r) / 2) + 1 : 0, high: i < roots.length - 1 ? Math.floor((r + roots[i + 1]) / 2) : 127 }));
}
/** The note a file name ends with ("Choir C4", "piano_60"), or null. */
export function noteIn(text) {
  const base = text.replace(/\.wav$/i, '');
  const m = /(?:^|[^a-z])([a-g])([#b]?)(-?\d)$/i.exec(base);
  if (m) { const n = 'c d ef g a b'.indexOf(m[1].toLowerCase()) + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (Number(m[3]) + 1); return n >= 0 && n < 128 ? n : null; }
  const d = /(?:^|\D)(\d{2,3})$/.exec(base);
  return d && Number(d[1]) < 128 ? Number(d[1]) : null;
}

export const samplesPage = (tools) => (root, g) => {
  const { M, ask, rate, refresh, waveName } = tools;
  const st = { slot: 0, samples: null, name: '', free: null, busy: false, stop: false };
  const [slotBox, detail, freeText, text, bar] = [h('div'), h('div'), h('span.small.muted'), h('div.small'), h('div')];
  const box = h('div.card.col', { hidden: true }, h('div.row', text, h('span.grow'), h('button.btn.small', { title: 'Stops after the sample being sent', onclick: () => { st.stop = true; } }, 'Stop')), h('div.progress', bar));
  const progress = (f, t) => { bar.style.width = `${Math.round(f * 100)}%`; if (t) text.textContent = t; };
  const label = (n) => X.waveLabel(S, n);
  const nameOf = (n) => g.slotNames?.wave?.get(`${S}:${n}`) ?? '';

  async function job(title, fn) {
    if (st.busy) { toast('A transfer is already running.', 'warn'); return null; }
    if (!g.connected) { toast('Choose the MIDI ports on the Connect page first.', 'warn'); return null; }
    st.busy = true; st.stop = false; box.hidden = false; progress(0, title);
    try { return await fn(); } catch (err) { g.error(err, title); return null; } finally { st.busy = false; box.hidden = true; }
  }
  const readFree = async () => { st.free = (await ask(g, M.freeReq(), (m) => m.id === C.free)).samples; showFree(); };
  const showFree = () => { freeText.textContent = st.free === null ? '' : `Free: ${st.free.toLocaleString('en')} samples (${(st.free / 48000).toFixed(1)} s at 48 kHz)`; };
  const open = (n) => job(`Reading ${label(n)}`, async () => {
    st.slot = n; st.samples = null;
    const r = await readSlot(g, M.paramsReq(n), C.params, C.sampleParams, 8000);
    st.samples = r.samples; st.name = nameOf(n);
    render();
  });
  const audio = () => job(`Reading the audio of ${label(st.slot)}`, () => { progress(0, `Reading the audio of ${label(st.slot)}: this can take minutes over MIDI cables`); return readSlot(g, M.waveReq(S, st.slot), C.wave, C.sample, 60000 + rate(g, 4000000)); });
  async function saveWavs() {
    const r = await audio();
    if (!r) return;
    for (const s of r.samples) downloadBlob(writeWav([s.data], Math.round(s.rate), s.loop && s.loopEnd > s.loopStart ? { start: s.loopStart, end: s.loopEnd } : null), `${safeFileName(`${label(st.slot)}_${r.name}_${noteName(s.root)}`)}.wav`, 'audio/wav');
    toast(`${r.samples.length} sample${r.samples.length === 1 ? '' : 's'} saved`, 'good');
  }
  async function sendWavs() {
    const files = await pickFiles('.wav,audio/wav', true);
    if (!files?.length) return;
    if (files.length > X.MAX_SAMPLES) { toast(`A multisample holds ${X.MAX_SAMPLES} samples at most.`, 'warn'); return; }
    let wavs;
    try { wavs = await Promise.all(files.map(async (f) => ({ name: f.name.replace(/\.wav$/i, ''), wav: parseWav(await f.arrayBuffer()) }))); } catch (err) { g.error(err, 'WAV'); return; }
    const count = countOf(S);
    const guess = wavs.map((w, i) => noteIn(w.name) ?? Math.min(127, 60 + 12 * i));
    const r = await formDialog('Send a multisample', [
      { key: 'slot', label: 'Slot', type: 'select', value: String(Math.min(count, X.LIMITS[S] - 1)), options: Array.from({ length: Math.min(X.LIMITS[S], count + 1) }, (_, i) => ({ value: String(i), label: i === count ? `${label(i)} (new)` : `${label(i)} ${nameOf(i)}` })) },
      { key: 'name', label: 'Name', type: 'text', value: wavs[0].name.slice(0, X.NAME) },
      ...wavs.map((w, i) => ({ key: `r${i}`, label: `${w.name}: assigned note`, type: 'select', value: String(guess[i]), options: NOTES })),
    ], 'Send', 'Stereo files are mixed to mono. A slot in use is replaced.');
    if (!r) return;
    const parts = wavs.map((w, i) => ({ ...w, root: Number(r[`r${i}`]) })).sort((a, b) => a.root - b.root);
    if (new Set(parts.map((p) => p.root)).size < parts.length) { toast('Each sample needs an assigned note of its own.', 'warn'); return; }
    const zones = spread(parts.map((p) => p.root));
    const samples = parts.map((p, i) => sampleOf(p.wav, p.name, zones[i]));
    const need = samples.reduce((k, s) => k + s.data.length, 0);
    const n = Number(r.slot);
    const ok = await job(`Sending ${label(n)}`, async () => {
      try { await readFree(); } catch { /* it says so itself when it is full */ }
      if (st.free !== null && need > st.free) throw new Error(`These samples need ${need.toLocaleString('en')} samples of memory; ${st.free.toLocaleString('en')} are free.`);
      await sendSlot(tools, g, n, r.name, samples, { progress, cancelled: () => st.stop });
      await refresh(g, S, n, r.name);
      try { await readFree(); } catch { /* shown as it was */ }
      return true;
    });
    if (ok) { toast(`${label(n)} "${r.name}" sent`, 'good'); await open(n); }
  }
  async function edit(i) {
    const s = st.samples[i];
    const num = (key, title, max) => ({ key, label: title, type: 'number', min: 0, max, value: s[key] });
    const r = await formDialog(`Sample ${i + 1}: ${s.name}`, [
      { key: 'name', label: 'Name', type: 'text', value: s.name },
      { key: 'root', label: 'Assigned note', type: 'select', value: String(s.root), options: NOTES }, { key: 'low', label: 'Lowest key', type: 'select', value: String(s.low), options: NOTES }, { key: 'high', label: 'Highest key', type: 'select', value: String(s.high), options: NOTES },
      { key: 'volume', label: 'Volume (0 to 2)', type: 'number', min: 0, max: 2, step: 0.01, value: Number(s.volume.toFixed(3)) }, { key: 'pitch', label: 'Pitch (-1 to 1)', type: 'number', min: -1, max: 1, step: 0.01, value: Number(s.pitch.toFixed(3)) },
      num('start', 'Start', 2 ** 32 - 1), num('end', 'End', 2 ** 32 - 1), { key: 'loop', label: 'Loop', type: 'select', value: String(s.loop), options: select(LOOPS) }, num('loopStart', 'Loop start', 2 ** 32 - 1), num('loopEnd', 'Loop end', 2 ** 32 - 1),
      { key: 'crossfadeType', label: 'Crossfade', type: 'select', value: String(s.crossfadeType), options: select(FADES) }, num('crossfade', 'Crossfade samples', 2 ** 32 - 1),
    ], 'Store');
    if (!r) return;
    const x = { ...s, name: String(r.name).slice(0, X.NAME) };
    for (const k of ['root', 'low', 'high', 'volume', 'pitch', 'start', 'end', 'loop', 'loopStart', 'loopEnd', 'crossfadeType', 'crossfade']) x[k] = Number(r[k]);
    if (x.low > x.high || x.start >= x.end || x.loopStart > x.loopEnd) { toast('Each start must come before its end.', 'warn'); return; }
    const list = inOrder(st.samples.map((y, k) => (k === i ? x : y)));
    if (await job(`Storing the settings of ${label(st.slot)}`, async () => { await sendSettings(tools, g, st.slot, list); return true; })) { toast('Stored', 'good'); await open(st.slot); }
  }
  async function rename() {
    const r = await formDialog(`Name of ${label(st.slot)}`, [{ key: 'name', label: 'Name', type: 'text', value: nameOf(st.slot) }], 'Store');
    if (!r) return;
    const n = st.slot, text2 = r.name.slice(0, X.NAME);
    await job(`Naming ${label(n)}`, async () => { await g.client.send(M.waveName(S, n, text2)); await waveName(g, S, n); });
    render();
  }
  function render() {
    const count = known.counts ? countOf(S) : 0;
    clear(slotBox).append(count ? h('div.row.wrap', h('label.field', 'Multisample', h('select', { onchange: (e) => open(Number(e.target.value)) }, ...(st.samples ? [] : [h('option', { value: '' }, 'Choose a slot')]), ...Array.from({ length: count }, (_, i) => h('option', { value: String(i), selected: st.samples && i === st.slot }, `${label(i)} ${nameOf(i)}`))))) : h('div.small.muted', known.counts ? 'No multisamples yet.' : 'Connect the unit to see its multisamples.'));
    clear(detail);
    if (!st.samples) return;
    detail.append(h('div.row.wrap', h('button.btn', { onclick: rename }, 'Rename'), h('button.btn', { onclick: saveWavs, title: 'Reads the audio from the unit' }, 'Save as WAV files')),
      h('div.table-wrap', h('table', h('thead', h('tr', ...['Sample', 'Note', 'Keys', 'Volume', 'Pitch', 'Start - end', 'Loop', 'Crossfade', 'Depth', ''].map((t) => h('th', t)))),
        h('tbody', ...st.samples.map((s, i) => h('tr', h('td', s.name || `Sample ${i + 1}`), h('td', noteName(s.root)), h('td', `${noteName(s.low)} - ${noteName(s.high)}`), h('td', s.volume.toFixed(2)), h('td', s.pitch.toFixed(2)), h('td', `${s.start} - ${s.end}`),
          h('td', s.loop ? `${LOOPS[s.loop] ?? s.loop}: ${s.loopStart} - ${s.loopEnd}` : 'off'), h('td', s.crossfadeType ? `${FADES[s.crossfadeType]}, ${s.crossfade}` : 'off'), h('td', DEPTHS[s.depth] ?? ''), h('td', h('button.btn.small', { onclick: () => edit(i) }, 'Edit'))))))));
  }
  const off = g.on?.('names', (key) => { if (key === 'wave' && !st.busy) render(); });
  root.append(h('h1', 'Samples'), h('div.sub', 'Multisamples of up to 8 samples: the S wavetables of an oscillator.'),
    h('div.card.col', h('div.row.wrap', h('button.btn.primary', { onclick: sendWavs, title: 'Up to 8 WAV files become one multisample' }, 'Send WAV files'), h('button.btn', { onclick: () => job('Reading the free memory', readFree) }, 'Free memory'), freeText), slotBox, detail), box);
  render();
  return { destroy() { off?.(); st.stop = true; } };
};

// ------------------------------------------------------------------ sequences
const MEASURE = 4 * X.BEAT;
export function patternMidi(list, name, bpm, measures) {
  const parts = [0, 1, 2, 3].map((p) => ({ p, notes: list.filter((n) => n.part & (1 << p)) })).filter((x) => x.notes.length);
  return writeSmf({ ppq: X.BEAT, tempo: Math.round(60000000 / bpm), tracks: parts.map(({ p, notes }) => ({ name: `${name} part ${p + 1}`, end: measures * MEASURE, events: notes.flatMap((n) => [{ tick: n.at, bytes: [0x90 | p, n.note, Math.max(1, n.velocity)] }, { tick: n.at + n.length, bytes: [0x80 | p, n.note, 0] }]) })) });
}
export function sequencesPage(root, g) {
  const box = h('div.card.col');
  let pattern = 0, part = 0;
  function render() {
    clear(box);
    const d = g.objectData?.program;
    const all = d ? X.notes(d) : [];
    const used = Array.from({ length: PATTERNS }, (_, i) => i).filter((i) => all.some((n) => n.sequence === i));
    if (!used.length) { box.append(h('div.small.muted', d && X.events(d).length ? 'This program\'s sequences hold no notes that can be shown.' : 'This program has no recorded sequences.')); return; }
    if (!used.includes(pattern)) pattern = used[0];
    const here = all.filter((n) => n.sequence === pattern);
    const parts = [0, 1, 2, 3].filter((p) => here.some((n) => n.part & (1 << p)));
    if (!parts.includes(part)) part = parts[0];
    const shown = here.filter((n) => n.part & (1 << part));
    const measures = Math.max(1, X.get(d, 78 + pattern));
    const name = X.nameOf(d);
    const pick = (label, value, list, set) => h('label.field', label, h('select', { onchange: (e) => { set(Number(e.target.value)); render(); } }, ...list.map(([v, t]) => h('option', { value: String(v), selected: v === value }, t))));
    const lo = Math.max(0, Math.min(...shown.map((n) => n.note)) - 4), hi = Math.min(127, Math.max(...shown.map((n) => n.note)) + 4);
    const roll = pianoRoll({ notes: shown.map((n) => ({ tick: n.at, note: n.note, gate: n.length, vel: n.velocity })), length: measures * MEASURE, snap: 1, beat: X.BEAT, bar: MEASURE, range: [lo, hi], onChange: () => {} });
    roll.style.pointerEvents = 'none'; // shown, not edited
    box.append(h('div.row.wrap', pick('Pattern', pattern, used.map((i) => [i, `Pattern ${i + 1}`]), (v) => { pattern = v; }), pick('Part', part, parts.map((p) => [p, `Part ${p + 1}`]), (v) => { part = v; }),
      h('button.btn', { title: 'All parts of this pattern', onclick: () => downloadBlob(patternMidi(here, name, X.get(d, 468) / 10, measures), `${safeFileName(`${name}_pattern_${pattern + 1}`)}.mid`, 'audio/midi') }, 'Save as MIDI file')),
    h('div.small.muted', `${shown.length} notes, ${measures} measure${measures === 1 ? '' : 's'}`), h('div', { style: { overflowX: 'auto' } }, roll));
  }
  root.append(h('h1', 'Sequences'), h('div.sub', 'The recorded patterns of the program on the Program page. Shown only; they stay in the program when it is sent back.'), box);
  render();
  const off = g.on?.('object', (key) => { if (key === 'program') render(); });
  return { destroy() { off?.(); } };
}

// ------------------------------------------------------------------ the unit's display, as text
export const screenPage = ({ M, ask }) => (root, g) => {
  const out = ['Header', 'Main', 'Buttons'].map((label) => ({ label, el: h('pre.mono', { style: { whiteSpace: 'pre-wrap', margin: 0 } }, '') }));
  let busy = false;
  async function read() {
    if (busy) return;
    if (!g.connected) { toast('Choose the MIDI ports on the Connect page first.', 'warn'); return; }
    busy = true;
    try { for (const [k, x] of out.entries()) x.el.textContent = (await ask(g, M.screenReq(k), (m) => m.id === C.screen[k])).text; } catch (err) { g.error(err, 'Unit display'); } finally { busy = false; }
  }
  root.append(h('h1', 'Unit display'), h('div.sub', 'The text on the unit\'s screen now, from OS 1.7.'), h('div.card.col', h('div.row', h('button.btn.primary', { onclick: read }, 'Read')), ...out.map((x) => h('div', h('div.small.muted', x.label), x.el))));
  if (g.connected) read();
  return { destroy() {} };
};

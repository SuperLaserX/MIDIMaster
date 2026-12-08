// The Evolver's Waveshapes page (dsi-evolver.js def.pages): the 32 user waveshapes 97-128 (F0 01 20 01 0A nn <293
// packed>: 128 signed 16-bit words). Each is read and sent on its own (0B nn / 0A nn); drawn with the mouse, shaped
// and edited with the Prophet VS page's tools (the ROM shapes 1-95 are the VS's waves 32-126), imported from WAV /
// AIFF files (one cycle), copied from any shape the Evolver holds (1-128), saved and loaded as .syx.

import { h, svg, clear, toast, confirmDialog, downloadBlob, pickFiles, shortNote, splitSysex } from '../../core/ui/dom.js';
import { sendOut } from '../generic/objects.js';
import { parseWav, parseAiff, mixToMono, writeWav } from '../../core/wav.js';
import { cycleFrom, WAVE_SHAPES, waveShape, WAVE_EDITS, waveEdit } from './sequential-prophet-vs.js';
import { requestWave, waveFrame, decodeWave, isWave, WAVESHAPES } from './dsi-evolver.js';

const FIRST = 96, COUNT = 32, N = 128;
const stateOf = (g) => (g.evolver ??= { waves: new Map(), sel: FIRST, live: true, dirty: new Set(), clip: null });
const to12 = (s) => Array.from(s, (v) => Math.max(-2048, Math.min(2047, Math.round(v / 16))));
const from12 = (s) => Int16Array.from(s, (v) => v * 16);
const blank = () => new Int16Array(N);
const points = (s, w, hgt, pad = 2) => Array.from(s, (v, i) => `${(pad + (i * (w - 2 * pad)) / (N - 1)).toFixed(1)},${(hgt / 2 - (v / 32768) * (hgt / 2 - pad)).toFixed(1)}`).join(' ');
const ask = (g, bytes, match, timeout = 3000) => g.client.request(Uint8Array.from(bytes), { match: (_m, r) => match(r), timeout }).then((r) => r.raw ?? r);

export function wavesView(root, g) {
  const S = stateOf(g);
  const wave = (n) => S.waves.get(n) || blank();
  let cur = null;

  function put(n, samples) {
    S.waves.set(n, Int16Array.from(samples));
    if (S.live && g.transport?.output) { sendOut(g, [waveFrame(n, S.waves.get(n))]); S.dirty.delete(n); } else S.dirty.add(n);
    render();
  }
  async function readOne(n = S.sel) {
    try {
      const raw = await ask(g, requestWave(n), (r) => isWave(r) && r[5] === n);
      return decodeWave(raw).samples;
    } catch (err) { g.error(err, `Waveshape ${n + 1}`); return null; }
  }
  async function getThis() { const s = await readOne(); if (s) { S.waves.set(S.sel, s); S.dirty.delete(S.sel); render(); } }
  async function getAll() {
    g.setBusy?.(1, 'Reading the user waveshapes');
    try {
      for (let n = FIRST; n < FIRST + COUNT; n++) { const s = await readOne(n); if (!s) break; S.waves.set(n, s); S.dirty.delete(n); }
      toast('User waveshapes read', 'good', 2000);
    } finally { g.setBusy?.(0); render(); }
  }
  async function sendAll() {
    if (!(await confirmDialog('Send the user waveshapes', 'Write the 32 user waveshapes (97-128) to the Evolver? They replace the ones stored there.', 'Send', true))) return;
    sendOut(g, Array.from({ length: COUNT }, (_, k) => waveFrame(FIRST + k, wave(FIRST + k))));
    S.dirty.clear();
    render();
  }
  async function copyFrom() {
    const n = Number(prompt('Copy which waveshape (1-128) into this one?', '1')) - 1;
    if (!Number.isInteger(n) || n < 0 || n > 127) return;
    const s = await readOne(n);
    if (s) put(S.sel, s);
  }
  const save = () => downloadBlob(Uint8Array.from(Array.from({ length: COUNT }, (_, k) => waveFrame(FIRST + k, wave(FIRST + k))).flat()), 'Evolver waveshapes.syx');
  async function load() {
    const [f] = await pickFiles('.syx');
    if (!f) return;
    const ws = splitSysex(await f.arrayBuffer()).filter(isWave).map(decodeWave).filter((w) => w.n >= FIRST);
    if (!ws.length) { toast(`${f.name} holds no Evolver user waveshapes`, 'warn', 4000); return; }
    for (const w of ws) { S.waves.set(w.n, w.samples); S.dirty.add(w.n); }
    render();
  }
  async function importFiles() {
    let n = S.sel;
    for (const f of await pickFiles('.wav,.aif,.aiff,.aifc', true)) {
      if (n >= FIRST + COUNT) { toast('No more user waveshapes after 128: the other files were not imported', 'warn', 5000); break; }
      try {
        const buf = await f.arrayBuffer();
        const tag = String.fromCharCode(...new Uint8Array(buf.slice(0, 4)));
        const ch = tag === 'RIFF' ? parseWav(buf).channels : tag === 'FORM' ? parseAiff(buf).channels : null;
        if (!ch) throw new Error('not a WAV or AIFF file');
        S.sel = n;
        put(n, from12(cycleFrom(mixToMono(ch))));
        n++;
      } catch (err) { toast(`${f.name}: ${err.message}`, 'warn', 6000); }
    }
  }
  const exportWav = () => downloadBlob(writeWav([Int16Array.from(wave(S.sel))], 44100, { start: 0, end: N - 1 }), `Evolver waveshape ${S.sel + 1}.wav`, 'audio/wav');

  function editor() {
    const W = 512, H = 256;
    const s = Array.from(wave(S.sel));
    const line = svg('polyline', { points: points(s, W, H, 4), class: 'curve-mine' });
    const pad = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'motion-draw vs-wave-edit' }, svg('title', 'Draw the waveshape with the mouse'),
      svg('line', { x1: 0, x2: W, y1: H / 2, y2: H / 2, class: 'grid-major' }), ...[1, 2, 3].map((k) => svg('line', { x1: (k * W) / 4, x2: (k * W) / 4, y1: 0, y2: H, class: 'grid-minor' })), line);
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      pad.setPointerCapture(e.pointerId);
      cur = s;
      const box = pad.getBoundingClientRect();
      const at = (ev) => ({ i: Math.max(0, Math.min(N - 1, Math.round(((((ev.clientX - box.left) / box.width) * W - 4) / (W - 8)) * (N - 1)))),
        v: Math.max(-32768, Math.min(32767, Math.round(((H / 2 - ((ev.clientY - box.top) / box.height) * H) / (H / 2 - 4)) * 32768))) });
      let last = at(e);
      cur[last.i] = last.v;
      line.setAttribute('points', points(cur, W, H, 4));
      const move = (ev) => {
        const p = at(ev), n = Math.abs(p.i - last.i);
        for (let k = 0; k <= n; k++) cur[last.i + Math.sign(p.i - last.i) * k] = Math.round(last.v + (p.v - last.v) * (n ? k / n : 1));
        last = p;
        line.setAttribute('points', points(cur, W, H, 4));
      };
      const up = () => { pad.removeEventListener('pointermove', move); pad.removeEventListener('pointerup', up); put(S.sel, cur); cur = null; };
      pad.addEventListener('pointermove', move);
      pad.addEventListener('pointerup', up);
    });
    return pad;
  }

  function thumbs() {
    return h('div.vs-wave-grid', Array.from({ length: COUNT }, (_, k) => {
      const n = FIRST + k;
      return h(`div.vs-wave-cell${n === S.sel ? '.selected' : ''}`, { role: 'button', tabindex: 0, title: `${WAVESHAPES[n][1]}${S.dirty.has(n) ? ' (not sent)' : ''}`, onclick: () => { S.sel = n; render(); } },
        svg('svg', { viewBox: '0 0 128 48', class: 'vs-wave-thumb' }, svg('polyline', { points: points(wave(n), 128, 48) })),
        h('span.small', `${n + 1}${S.dirty.has(n) ? '*' : ''}`));
    }));
  }

  function tools() {
    const s12 = () => to12(wave(S.sel));
    const pick = (label, list, fn) => h('select', { title: label, onchange: (e) => { const v = e.target.value; e.target.value = ''; if (v) fn(v); } },
      h('option', { value: '' }, label), list.map(([k, l]) => h('option', { value: k }, l)));
    return h('div.row.wrap',
      pick('Shape...', WAVE_SHAPES, (k) => put(S.sel, from12(waveShape(k)))),
      pick('Edit...', WAVE_EDITS, (k) => put(S.sel, from12(waveEdit(k, s12())))),
      h('button.btn.small', { title: 'Copy this waveshape', onclick: () => { S.clip = Int16Array.from(wave(S.sel)); toast(`Waveshape ${S.sel + 1} copied`, 'good', 1200); render(); } }, 'Copy'),
      h('button.btn.small', { disabled: !S.clip, onclick: () => put(S.sel, S.clip) }, 'Paste'),
      h('button.btn.small', { title: 'Read any of the Evolver\'s 128 waveshapes (1-95 are the Prophet VS ROM waves) into this one', onclick: copyFrom }, 'Copy from shape...'),
      h('button.btn.small', { title: 'WAV or AIFF files, each one cycle: several fill the waveshapes from this one on', onclick: importFiles }, 'Import files...'),
      h('button.btn.small', { onclick: exportWav }, 'Export WAV'),
      h('span.grow'),
      h('button.btn.small', { onclick: getThis }, 'Get this one'),
      h('button.btn.small', { onclick: () => { sendOut(g, [waveFrame(S.sel, wave(S.sel))]); S.dirty.delete(S.sel); render(); } }, 'Send this one'),
      h('label.row.small', { title: 'Each change goes to the Evolver at once' }, h('input', { type: 'checkbox', checked: S.live, onchange: (e) => { S.live = e.target.checked; } }), 'Send each change'));
  }

  function render() {
    clear(root);
    root.append(
      h('div.row.obj-head', h('h1.grow', 'Waveshapes'),
        h('button.btn.primary', { onclick: getAll }, 'Get all from device'), h('button.btn', { onclick: sendAll }, 'Send all'),
        h('button.btn', { onclick: save }, 'Save .syx'), h('button.btn', { onclick: load }, 'Load .syx')),
      shortNote('Waveshapes 97-128 are the user waves oscillators 3 and 4 can pick (the Evolver ships them as copies of 1-32). 128 samples of 16 bits each, read and sent one at a time.'),
      thumbs(),
      h('div.card', h('div.card-head', h('h2.grow', WAVESHAPES[S.sel][1]), h('span.small.muted', S.waves.has(S.sel) ? (S.dirty.has(S.sel) ? 'edited, not sent' : '') : 'not read yet')), editor(), tools()));
  }

  render();
  return { destroy() {} };
}

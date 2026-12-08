// The Prophet VS's own pages (sequential-prophet-vs.js def.pages, loaded when opened): Vector Surgeon's windows
// (its source: d:\midi\vectorsurgeon-src; the user, 2026-12-08: "implement all of Vector Surgeon's functionality"):
//   Waves  the 32 user waves (F0 01 0A 7F, 0xFFA008 in the OS): drawn with the mouse, imported from WAV / AIFF / raw
//          files as Vector Surgeon does (the whole file is one cycle), shapes and edits, copy / paste / swap, heard,
//          read from the VS and sent, saved and loaded as .syx
//   Bank   the 100 programs (F0 01 0A 64): read, sent, saved, loaded; copy / paste / swap paste and drag; a program
//          into the editor, the editor's program into a slot, one program stored on the VS
//   Vary   Vector Surgeon's Vary window: 100 programs made from the editor's program, into the Bank page
// The data stays on the device context (g.vs) while the pages change.

import { h, svg, clear, toast, confirmDialog, downloadBlob, pickFiles, shortNote, splitSysex, safeFileName } from '../../core/ui/dom.js';
import { sendOut } from '../generic/objects.js';
import { parseWav, parseAiff, mixToMono, writeWav } from '../../core/wav.js';
import {
  WAVE_COUNT, WAVE_SAMPLES, WAVES_BYTES, waveSamples, setWaveSamples, wavesFrame, wavesOf, isWaves, isBank, isProgram, bankPrograms, bankFrame,
  programFrame, decodeProgram, requestFrame, BANK, WAVES, cycleFrom, rawCycle, WAVE_SHAPES, waveShape, WAVE_EDITS, waveEdit, nameOf, initProgram,
  VARY_PARAMS, VARY_WAYS, varyRange, varyBank, sdsRequest, sdsWave, isSdsHeader, isSdsPacket, sdsSamples, fromMemory,
} from './sequential-prophet-vs.js';

const pp2 = (i) => String(i).padStart(2, '0');
const stateOf = (g) => (g.vs ??= { waves: null, wavesFrom: '', wavesDirty: false, sel: 0, waveClip: null, live: true, bank: null, bankMem: 0, slot: 0, progClip: null, vary: [] });
// a change sent as it is made: only with an output (else each message would say there is none)
const live = (g, out) => { if (g.transport?.output) sendOut(g, out); };
const emptyWaves = () => new Uint8Array(WAVES_BYTES).map((_, i) => ((i % 192) < 128 ? 0x80 : 0));
const busy = async (g, text, fn) => { g.setBusy?.(1, text); try { return await fn(); } finally { g.setBusy?.(0); } };
const ask = (g, bytes, match, timeout) => g.client.request(Uint8Array.from(bytes), { match: (_m, r) => match(r), timeout }).then((r) => r.raw ?? r);
const linePoints = (s, w, hgt, pad = 2) => Array.from(s, (v, i) => `${(pad + (i * (w - 2 * pad)) / (WAVE_SAMPLES - 1)).toFixed(1)},${(hgt / 2 - (v / 2048) * (hgt / 2 - pad)).toFixed(1)}`).join(' ');

// ------------------------------------------------------------------ the sound of a wave (Listen)
let audio = null;
function listen(samples, note = 48) {
  try {
    audio ??= new AudioContext();
    const f = 440 * 2 ** ((note - 57) / 12); // C3 = 48 here: about 131 Hz
    const buf = audio.createBuffer(1, WAVE_SAMPLES, Math.round(WAVE_SAMPLES * f));
    buf.getChannelData(0).set(Float32Array.from(samples, (v) => v / 2048));
    const src = audio.createBufferSource();
    src.buffer = buf; src.loop = true;
    const gain = audio.createGain();
    const t = audio.currentTime;
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(0.2, t + 0.02); gain.gain.setValueAtTime(0.2, t + 0.9); gain.gain.linearRampToValueAtTime(0, t + 1);
    src.connect(gain).connect(audio.destination);
    src.start(t); src.stop(t + 1.05);
  } catch (err) { toast(`Cannot play: ${err.message}`, 'warn', 4000); }
}

// ------------------------------------------------------------------ Waves
export function wavesView(root, g) {
  const S = stateOf(g);
  let cur = null; // the selected wave's samples while it is drawn

  const setWaves = (mem, from, dirty = false) => { S.waves = mem; S.wavesFrom = from; S.wavesDirty = dirty; render(); };
  async function read() {
    try {
      const raw = await busy(g, 'Reading the user waves', () => ask(g, requestFrame(WAVES), isWaves, 12000));
      setWaves(wavesOf(raw), 'read from the VS');
      toast('User waves read', 'good', 2000);
    } catch (err) { g.error(err, 'User waves'); }
  }
  async function send() {
    if (!(await confirmDialog('Send the user waves', 'Write the 32 user waves to the Prophet VS? They replace the waves 0-31 stored there (and change the programs that use them).', 'Send', true))) return;
    sendOut(g, [wavesFrame(S.waves)]);
    S.wavesDirty = false;
    toast('User waves sent', 'good', 2000);
    render();
  }
  async function load() {
    const [f] = await pickFiles('.syx');
    if (!f) return;
    const m = splitSysex(await f.arrayBuffer()).find(isWaves);
    if (!m) { toast(`${f.name} holds no Prophet VS user waves`, 'warn', 4000); return; }
    setWaves(wavesOf(m), f.name, true);
  }
  const save = () => downloadBlob(Uint8Array.from(wavesFrame(S.waves)), 'Prophet VS waves.syx');

  // one wave changed: the memory, its thumbnail, the drawing
  function put(n, samples, also = []) {
    setWaveSamples(S.waves, n, samples);
    if (S.live && g.transport?.output) live(g, [n, ...also].flatMap((k) => sdsWave(k, waveSamples(S.waves, k))));
    else S.wavesDirty = true;
    render();
  }
  // one wave by sample dump: quick (about half a second), so each change can go at once
  async function readOne() {
    try {
      const r = await busy(g, `Reading wave ${S.sel}`, () => g.client.request(Uint8Array.from(sdsRequest(S.sel)), {
        collect: (_m, raw) => isSdsHeader(raw) || isSdsPacket(raw), complete: (list) => list.filter((m) => isSdsPacket(m.raw ?? m)).length >= 3, quiet: 3000, timeout: 4000 }));
      const msgs = r.messages.map((m) => m.raw ?? m);
      const head = msgs.find(isSdsHeader);
      if (!head) throw new Error('No sample dump header came back');
      S.waves ??= emptyWaves();
      setWaveSamples(S.waves, S.sel, sdsSamples(head, msgs.filter(isSdsPacket)));
      if (!S.wavesFrom) S.wavesFrom = 'read from the VS';
      render();
      toast(`Wave ${S.sel} read`, 'good', 1500);
    } catch (err) { g.error(err, `Wave ${S.sel}`); }
  }
  async function importFiles() {
    const files = await pickFiles('.wav,.aif,.aiff,.aifc,.raw,.bin,.pcm', true);
    let n = S.sel;
    for (const f of files) {
      if (n >= WAVE_COUNT) { toast('No more waves after 31: the other files were not imported', 'warn', 5000); break; }
      try {
        const buf = await f.arrayBuffer();
        const tag = String.fromCharCode(...new Uint8Array(buf.slice(0, 4)));
        let s;
        if (tag === 'RIFF') s = cycleFrom(mixToMono(parseWav(buf).channels));
        else if (tag === 'FORM') s = cycleFrom(mixToMono(parseAiff(buf).channels));
        else {
          if (buf.byteLength < 128 || buf.byteLength > 2048) throw new Error('a raw file is one cycle of 8-bit samples: 128 to 2048 bytes');
          s = rawCycle(new Uint8Array(buf));
        }
        setWaveSamples(S.waves, n, s);
        if (S.live && g.transport?.output) live(g, sdsWave(n, s)); else S.wavesDirty = true;
        n++;
      } catch (err) { toast(`${f.name}: ${err.message}`, 'warn', 6000); }
    }
    render();
  }
  function exportWav() {
    const s = waveSamples(S.waves, S.sel);
    const pcm = Int16Array.from(s, (v) => v * 16);
    downloadBlob(writeWav([pcm], 44100, { start: 0, end: WAVE_SAMPLES - 1 }), `Prophet VS wave ${S.sel}.wav`, 'audio/wav');
  }

  // the drawing of the selected wave: drawn with the mouse, each sample along the stroke
  function editor() {
    const W = 512, H = 256;
    const s = Array.from(waveSamples(S.waves, S.sel));
    const line = svg('polyline', { points: linePoints(s, W, H, 4), class: 'curve-mine' });
    const pad = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', class: 'motion-draw vs-wave-edit' }, svg('title', 'Draw the wave with the mouse'),
      svg('line', { x1: 0, x2: W, y1: H / 2, y2: H / 2, class: 'grid-major' }),
      ...[1, 2, 3].map((k) => svg('line', { x1: (k * W) / 4, x2: (k * W) / 4, y1: 0, y2: H, class: 'grid-minor' })),
      line);
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      pad.setPointerCapture(e.pointerId);
      cur = s;
      const box = pad.getBoundingClientRect();
      const at = (ev) => {
        const x = ((ev.clientX - box.left) / box.width) * W, y = ((ev.clientY - box.top) / box.height) * H;
        return { i: Math.max(0, Math.min(WAVE_SAMPLES - 1, Math.round(((x - 4) / (W - 8)) * (WAVE_SAMPLES - 1)))), v: Math.max(-2048, Math.min(2047, Math.round(((H / 2 - y) / (H / 2 - 4)) * 2048))) };
      };
      let last = at(e);
      cur[last.i] = last.v;
      line.setAttribute('points', linePoints(cur, W, H, 4));
      const move = (ev) => {
        const p = at(ev);
        const n = Math.abs(p.i - last.i);
        for (let k = 0; k <= n; k++) { const i = last.i + Math.sign(p.i - last.i) * k; cur[i] = Math.round(last.v + ((p.v - last.v) * (n ? k / n : 1))); }
        last = p;
        line.setAttribute('points', linePoints(cur, W, H, 4));
      };
      const up = () => { pad.removeEventListener('pointermove', move); pad.removeEventListener('pointerup', up); pad.removeEventListener('pointercancel', up); put(S.sel, cur); cur = null; };
      pad.addEventListener('pointermove', move);
      pad.addEventListener('pointerup', up);
      pad.addEventListener('pointercancel', up);
    });
    return pad;
  }

  function thumbs() {
    return h('div.vs-wave-grid', Array.from({ length: WAVE_COUNT }, (_, n) => {
      const cell = h(`div.vs-wave-cell${n === S.sel ? '.selected' : ''}`, {
        role: 'button', tabindex: 0, draggable: true, title: `Wave ${n} (user wave ${n + 1}). Drag onto another wave to swap them (Ctrl: copy).`,
        onclick: () => { S.sel = n; render(); },
        ondragstart: (e) => e.dataTransfer.setData('text/vs-wave', String(n)),
        ondragover: (e) => e.preventDefault(),
        ondrop: (e) => {
          e.preventDefault();
          const from = Number(e.dataTransfer.getData('text/vs-wave'));
          if (!Number.isInteger(from) || from === n) return;
          const a = waveSamples(S.waves, from), b = waveSamples(S.waves, n);
          if (!e.ctrlKey) setWaveSamples(S.waves, from, b);
          S.sel = n;
          put(n, a, e.ctrlKey ? [] : [from]);
        },
      },
      svg('svg', { viewBox: '0 0 128 48', class: 'vs-wave-thumb' }, svg('polyline', { points: linePoints(waveSamples(S.waves, n), 128, 48) })),
      h('span.small', String(n)));
      return cell;
    }));
  }

  function tools() {
    const s = () => waveSamples(S.waves, S.sel);
    const pick = (label, list, fn) => h('select', { title: label, onchange: (e) => { const v = e.target.value; e.target.value = ''; if (v) fn(v); } },
      h('option', { value: '' }, label), list.map(([k, l]) => h('option', { value: k }, l)));
    return h('div.row.wrap',
      pick('Shape...', WAVE_SHAPES, (k) => put(S.sel, waveShape(k))),
      pick('Edit...', WAVE_EDITS, (k) => put(S.sel, waveEdit(k, s()))),
      h('button.btn.small', { title: 'Copy this wave', onclick: () => { S.waveClip = { from: S.sel, samples: s() }; toast(`Wave ${S.sel} copied`, 'good', 1200); render(); } }, 'Copy'),
      h('button.btn.small', { disabled: !S.waveClip, title: 'Replace this wave with the copied one', onclick: () => put(S.sel, S.waveClip.samples) }, 'Paste'),
      h('button.btn.small', { disabled: !S.waveClip || S.waveClip.from === S.sel, title: 'Vector Surgeon\'s swap paste: the copied wave here, this wave where the copy came from',
        onclick: () => { const mine = s(), from = S.waveClip.from; setWaveSamples(S.waves, from, mine); S.waveClip = { from: S.sel, samples: S.waveClip.samples }; put(S.sel, S.waveClip.samples, [from]); } }, 'Swap'),
      h('button.btn.small', { title: 'WAV, AIFF or raw 8-bit files, each one cycle (Vector Surgeon\'s import): several fill the waves from this one on', onclick: importFiles }, 'Import files...'),
      h('button.btn.small', { title: 'This wave as a one-cycle WAV file (16-bit, looped)', onclick: exportWav }, 'Export WAV'),
      h('button.btn.small', { title: 'Play this wave for a second (C3, on the computer)', onclick: () => listen(s()) }, 'Listen'),
      h('span.grow'),
      h('button.btn.small', { title: 'Read this wave from the VS (sample dump)', onclick: readOne }, 'Get this wave'),
      h('button.btn.small', { title: 'Send this wave to the VS (sample dump)', onclick: () => sendOut(g, sdsWave(S.sel, s())) }, 'Send this wave'),
      h('label.row.small', { title: 'Each change goes to the VS at once as a sample dump of that wave' },
        h('input', { type: 'checkbox', checked: S.live, onchange: (e) => { S.live = e.target.checked; } }), 'Send each change'));
  }

  function render() {
    clear(root);
    root.append(
      h('div.row.obj-head',
        h('h1.grow', 'Waves', h('span.muted', S.waves ? `  ${S.wavesFrom}${S.wavesDirty ? ' (edited, not sent)' : ''}` : '')),
        h('button.btn.primary', { onclick: read }, 'Get from device'),
        S.waves ? h('button.btn', { onclick: send }, 'Send to Prophet VS') : null,
        S.waves ? h('button.btn', { onclick: save }, 'Save .syx') : null,
        h('button.btn', { onclick: load }, 'Load .syx')),
      shortNote('Waves 0-31 are the user waves a program can pick (32-127 are in ROM). All 32 go as one dump (about 4 seconds); one wave as a sample dump (about half a second), which is how each change is sent.'));
    if (!S.waves) {
      root.append(h('div.row', h('p.grow', 'Read the user waves from the VS or load a .syx.'),
        h('button.btn', { onclick: () => setWaves(emptyWaves(), 'new', true) }, 'Start empty')));
      return;
    }
    root.append(thumbs(), h('div.card', h('div.card-head', h('h2.grow', `Wave ${S.sel}`), h('span.small.muted', `user wave ${S.sel + 1}; 128 samples of 12 bits`)), editor(), tools()));
  }

  render();
  return { destroy() {} };
}

// ------------------------------------------------------------------ Bank
export function bankView(root, g) {
  const S = stateOf(g);
  const setBank = (progs, from, dirty = false) => { S.bank = { progs, from, dirty }; render(); };
  const editorProgram = () => g.objectData.program || initProgram();

  async function read() {
    try {
      const api = { ctx: g.ctx, send: (out) => sendOut(g, out) };
      const raw = await busy(g, 'Reading the 100 programs', () => fromMemory(api, S.bankMem, () => ask(g, requestFrame(BANK), isBank, 15000)));
      setBank(bankPrograms(raw), S.bankMem ? 'read from the cartridge' : 'read from the VS');
      toast('Programs read', 'good', 2000);
    } catch (err) { g.error(err, 'Programs'); }
  }
  async function send() {
    if (!(await confirmDialog('Send the programs', 'Write all 100 programs to the Prophet VS? They replace the programs stored there.', 'Send', true))) return;
    sendOut(g, [bankFrame(S.bank.progs)]);
    S.bank.dirty = false;
    toast('Programs sent', 'good', 2000);
    render();
  }
  async function load() {
    const [f] = await pickFiles('.syx');
    if (!f) return;
    const msgs = splitSysex(await f.arrayBuffer());
    const b = msgs.find(isBank);
    if (b) { setBank(bankPrograms(b), f.name, true); return; }
    const singles = msgs.filter(isProgram);
    if (!singles.length) { toast(`${f.name} holds no Prophet VS programs`, 'warn', 4000); return; }
    const progs = S.bank?.progs.map((p) => Uint8Array.from(p)) ?? Array.from({ length: 100 }, () => initProgram());
    for (const m of singles) { const { pp, data } = decodeProgram(m); progs[pp] = data; }
    setBank(progs, `${f.name} (${singles.length} program${singles.length > 1 ? 's' : ''})`, true);
  }
  const save = () => downloadBlob(Uint8Array.from(bankFrame(S.bank.progs)), `${safeFileName(S.bank.from.replace(/\.syx$/i, '')) || 'Prophet VS'} programs.syx`);
  const change = (fn) => { fn(S.bank.progs); S.bank.dirty = true; render(); };

  function toEditor(i) {
    g.setObjectData('program', Uint8Array.from(S.bank.progs[i]));
    toast(`${pp2(i)} ${nameOf(S.bank.progs[i]).trim()} is in the editor (Send there puts it on the VS)`, 'good', 3000);
    g.nav('program');
  }
  async function store(i) {
    if (!(await confirmDialog('Store a program', `Write ${pp2(i)} ${nameOf(S.bank.progs[i]).trim()} into program ${pp2(i)} of the Prophet VS?`, 'Store', true))) return;
    sendOut(g, [programFrame(S.bank.progs[i], i)]);
    toast(`Program ${pp2(i)} stored`, 'good', 2000);
  }

  function grid() {
    return h('div.vs-bank-grid', S.bank.progs.map((p, i) => h(`div.vs-bank-cell${i === S.slot ? '.selected' : ''}`, {
      role: 'button', tabindex: 0, draggable: true, title: 'Double-click: edit. Drag onto another program to swap them (Ctrl: copy).',
      onclick: () => { S.slot = i; render(); },
      ondblclick: () => toEditor(i),
      ondragstart: (e) => e.dataTransfer.setData('text/vs-program', String(i)),
      ondragover: (e) => e.preventDefault(),
      ondrop: (e) => {
        e.preventDefault();
        const from = Number(e.dataTransfer.getData('text/vs-program'));
        if (!Number.isInteger(from) || from === i) return;
        S.slot = i;
        change((ps) => { const a = ps[from]; if (e.ctrlKey) ps[i] = Uint8Array.from(a); else { ps[from] = ps[i]; ps[i] = a; } });
      },
    }, h('span.mono.muted', pp2(i)), ' ', h('span.mono', nameOf(p)))));
  }

  function tools() {
    const i = S.slot;
    const name = nameOf(S.bank.progs[i]).trim() || '(no name)';
    return h('div.row.wrap',
      h('strong', `${pp2(i)} ${name}`),
      h('button.btn.small', { title: 'Open this program in the Program page', onclick: () => toEditor(i) }, 'Edit'),
      h('button.btn.small', { title: 'Put the Program page\'s program here', onclick: () => change((ps) => { ps[i] = Uint8Array.from(editorProgram()); }) }, 'From the editor'),
      h('button.btn.small', { onclick: () => { S.progClip = { from: i, data: Uint8Array.from(S.bank.progs[i]) }; toast(`${pp2(i)} copied`, 'good', 1200); render(); } }, 'Copy'),
      h('button.btn.small', { disabled: !S.progClip, onclick: () => change((ps) => { ps[i] = Uint8Array.from(S.progClip.data); }) }, 'Paste'),
      h('button.btn.small', { disabled: !S.progClip || S.progClip.from === i, title: 'Vector Surgeon\'s swap paste: the copy here, this program where the copy came from',
        onclick: () => change((ps) => { ps[S.progClip.from] = ps[i]; ps[i] = Uint8Array.from(S.progClip.data); S.progClip = { from: i, data: Uint8Array.from(ps[i]) }; }) }, 'Swap'),
      h('button.btn.small', { title: 'The INIT program here', onclick: () => change((ps) => { ps[i] = initProgram(); }) }, 'Initialise'),
      h('button.btn.small', { title: 'Write this program into the same number on the VS', onclick: () => store(i) }, 'Store on the VS'));
  }

  function render() {
    clear(root);
    root.append(
      h('div.row.obj-head',
        h('h1.grow', 'Bank', h('span.muted', S.bank ? `  ${S.bank.from}${S.bank.dirty ? ' (edited, not sent)' : ''}` : '')),
        h('select', { title: 'The memory Get from device reads: a cartridge needs to be in the VS (without one it answers with the internal programs); MIDI cannot write a cartridge', onchange: (e) => { S.bankMem = Number(e.target.value); } },
          h('option', { value: 0, selected: !S.bankMem }, 'Internal'), h('option', { value: 1, selected: !!S.bankMem }, 'Cartridge')),
        h('button.btn.primary', { onclick: read }, 'Get from device'),
        S.bank ? h('button.btn', { onclick: send }, 'Send to Prophet VS') : null,
        S.bank ? h('button.btn', { onclick: save }, 'Save .syx') : null,
        h('button.btn', { onclick: load }, 'Load .syx'),
        h('button.btn', { title: 'Make 100 programs from the editor\'s program (Vector Surgeon\'s Vary)', onclick: () => g.nav('vary') }, 'Vary...')),
      shortNote('The 100 programs as a set: arrange them here, then send them all (about 5 seconds) or store one. A program dump from the VS (PROGRAM DUMP) lands in the Program page.'));
    if (!S.bank) {
      root.append(h('div.row', h('p.grow', 'Read the 100 programs from the VS or load a .syx (a bank, or single programs).'),
        h('button.btn', { onclick: () => setBank(Array.from({ length: 100 }, () => initProgram()), 'new', true) }, 'Start with INIT programs')));
      return;
    }
    root.append(grid(), tools());
  }

  render();
  return { destroy() {} };
}

// ------------------------------------------------------------------ Vary
export function varyView(root, g) {
  const S = stateOf(g);
  const src = () => g.objectData.program || initProgram();
  const byKey = new Map(VARY_PARAMS.map((p) => [p.key, p]));
  const groups = [...new Set(VARY_PARAMS.map((p) => p.group))];
  const paramSelect = (value, onchange) => h('select', { onchange: (e) => onchange(e.target.value) },
    groups.map((gr) => h('optgroup', { label: gr }, VARY_PARAMS.filter((p) => p.group === gr).map((p) => h('option', { value: p.key, selected: p.key === value }, `${p.label}`)))));
  const label = (p, v) => p.options?.find(([x]) => x === v)?.[1] ?? String(v);
  // a value: a list where the parameter has one, else a number in its range
  function valueInput(p, v, onchange) {
    const [lo, hi] = varyRange(p);
    if (p.options) return h('select', { onchange: (e) => onchange(Number(e.target.value)) }, p.options.map(([x, l]) => h('option', { value: x, selected: x === v }, l)));
    return h('input', { type: 'number', min: lo, max: hi, value: v, style: 'width:5em', onchange: (e) => onchange(Math.max(lo, Math.min(hi, Math.round(Number(e.target.value) || 0)))) });
  }
  function row(r, n) {
    const p = byKey.get(r.key);
    const [lo, hi] = varyRange(p);
    const set = (k, v) => { r[k] = v; render(); };
    let args = null;
    if (r.way === 'random') args = h('span.row', 'from', valueInput(p, r.min ?? lo, (v) => set('min', v)), 'to', valueInput(p, r.max ?? hi, (v) => set('max', v)));
    else if (r.way === 'set') args = valueInput(p, r.value ?? lo, (v) => set('value', v));
    else if (r.way === 'copy') args = paramSelect(r.from ?? 'waveA', (v) => set('from', v));
    else args = h('span.small.muted', r.way === 'number' ? `0 to 99${hi < 99 ? ` (at most ${label(p, hi)})` : ''}` : `32 to 127${hi < 127 ? ` (at most ${label(p, hi)})` : ''}`);
    return h('tr',
      h('td', paramSelect(r.key, (k) => { r.key = k; delete r.min; delete r.max; delete r.value; render(); })),
      h('td', h('select', { onchange: (e) => set('way', e.target.value) }, VARY_WAYS.map(([k, l]) => h('option', { value: k, selected: k === r.way }, l)))),
      h('td', args),
      h('td', h('button.btn.small', { title: 'Remove this row', onclick: () => { S.vary.splice(n, 1); render(); } }, '×')));
  }
  async function make() {
    if (S.bank?.dirty && !(await confirmDialog('Replace the bank', 'The Bank page holds programs that were edited and not sent. Replace them with the 100 new ones?', 'Replace', true))) return;
    const name = nameOf(src()).trim() || 'INIT';
    S.bank = { progs: varyBank(src(), S.vary), from: `made by Vary from ${name}`, dirty: true };
    S.slot = 0;
    toast('100 programs made: the Bank page', 'good', 2500);
    g.nav('bank');
  }
  function render() {
    clear(root);
    const name = nameOf(src()).trim() || 'INIT';
    root.append(
      h('div.row.obj-head', h('h1.grow', 'Vary', h('span.muted', `  from the Program page's ${name}`)),
        h('button.btn.primary', { disabled: !S.vary.length, onclick: make }, 'Make 100 programs')),
      shortNote('Vector Surgeon\'s Vary: 100 copies of the program, each row changing one parameter in every copy (Random, a value, another parameter\'s value, the copy\'s number, the number + 32 for the ROM waves). The result goes to the Bank page.'),
      h('div.table-wrap', h('table.list.vs-vary',
        h('thead', h('tr', h('th', 'Parameter'), h('th', 'Change'), h('th', ''), h('th', ''))),
        h('tbody', S.vary.map(row)))),
      h('div.row',
        h('button.btn', { onclick: () => { S.vary.push({ key: 'wave', way: 'romNumber' }); render(); } }, 'Add a row'),
        h('button.btn', { disabled: !S.vary.length, onclick: () => { S.vary = []; render(); } }, 'Clear')));
  }
  render();
  return { destroy() {} };
}

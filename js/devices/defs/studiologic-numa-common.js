// Studiologic Numa Compact 2x, 2 and SE: one definition for the family. The programs, the messages and the values come from the units'
// own programs, run in an emulator (tools/studiologic/numa_emu.mjs); docs/devices/studiologic-numa-compact-2.md.
//
// Settings with a controller are heard at once; the others reach the unit in a stored program only. The unit moves its programs as one
// file: a store changes one of them in the copy read before and sends them all back.
import { emptyReport, COMMON_MODEL } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy, clamp, nearestName } from './translate-helpers.js';
import * as M from './studiologic-numa-format.js';
import { SOUNDS, CC } from './studiologic-numa-data.js';

const { seq } = M, FAMILY = 'studiologic-numa', NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const note = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;
const opts = (l) => l.map((t, i) => [i, t]);
const plus = (mid) => (v) => `${v > mid ? '+' : ''}${v - mid}`;
const ONOFF = opts(['Off', 'On']), ASSIGN = opts(['To left', 'To right', 'To all']);
const FX1 = opts(['Off', 'Drive', 'Chorus', 'Phaser', 'Flanger']), FX2 = opts(['Off', 'Rotary', 'Tremolo', 'Pan tremolo', 'Delay']);
const REVERB = opts(['Off', 'Room', 'Hall', 'Plate', 'Spring']);
const FEET = ['16\'', '5 1/3\'', '8\'', '4\'', '2 2/3\'', '2\'', '1 3/5\'', '1 1/3\'', '1\''];
const SYNTH = ['Cutoff', 'Resonance', 'Filter attack', 'Filter decay', 'Filter release', 'LFO rate', 'LFO depth', 'Amp attack', 'Amp release'];
const START = { 0: [64, 64, 64, 64, 64, 64, 64, 64, 64], 1: [8, 8, 8, 0, 0, 0, 0, 0, 0], 2: [100, 0, 0, 64, 40, 0, 0, 0, 30] };
const PART_NAMES = ['Upper', 'Lower', 'Part 3', 'Part 4'], ZONE_NAMES = ['Zone B (right)', 'Zone A (left)'];
const BULK = 'GLOBAL EDIT > PROGRAMS BULK', STORED = 'Goes to the unit in a stored program only.';
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const COMMON_CH = 15, SAVING = 1500; // ms for the flash memory after a file

export function buildNuma({ id, model, name: NAME }) {
  const L = M.MODELS[model], P = M.PART[model], Z = M.ZONE[model], C = M.COM, own = SOUNDS[model] ?? null, sliders = P.slider !== undefined;
  const states = new WeakMap(), none = {};
  const stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x ?? none; if (!states.has(key)) states.set(key, { file: null, at: 0, sounds: null }); return states.get(key); };
  const pAt = (i) => M.partAt(L, i), zAt = (i) => M.zoneAt(L, i);

  // ---------------------------------------------------------------- sounds
  const soundsOf = (ctx) => stateOf(ctx).sounds ?? own;
  const soundNo = (d, i) => d[pAt(i) + P.low] | (d[pAt(i) + P.high] << 7);
  const soundOf = (d, i, ctx) => soundsOf(ctx)?.find((s) => s.number === soundNo(d, i)) ?? null;
  let heard = own; // the list read last, for a change of the data where no unit is at hand
  const heardAt = (d, i) => heard?.find((s) => s.number === soundNo(d, i)) ?? null;
  const engineOf = (d, i, ctx) => soundOf(d, i, ctx)?.engine ?? 0;
  const soundText = (n, ctx) => { const s = soundsOf(ctx)?.find((x) => x.number === n); return s ? `${n + 1} ${s.name}` : `Sound ${n + 1}`; };

  // ---------------------------------------------------------------- live messages: controllers of a part, on its channel
  const cc = (ch, c, v) => [0xb0 | ch, c, v & 127];
  const LIVE = { volume: 7, expression: 11, fx1: 102, fx2: 103, amount1: 92, amount2: 93, fxPar1: 110, fxPar2: 111, reverb: 91 };
  const sliderMsg = (d, i, k, e) => { const v = d[pAt(i) + P.slider + k]; return e === 1 ? cc(i, 12 + k, Math.min(127, (8 - Math.min(8, v)) * 16)) : e === 2 || k < 2 ? cc(i, 70 + k, v) : null; };
  function buttonMsgs(d, i, k, e) {
    const v = d[pAt(i) + P.button + k];
    if (e === 1) return [cc(i, 21 + (k === 0 ? 0 : k === 2 ? 1 : 2), v)];
    if (e !== 2 || model !== 'se') return [];
    if (k === 0) return v === 0 ? [cc(i, 65, 0)] : v === 4 ? [cc(i, 65, 127), cc(i, 5, d[pAt(i) + P.glide])] : [];
    return k === 1 ? [cc(i, 68, v ? 127 : 0)] : [cc(i, v ? 127 : 126, 0)];
  }
  const settings = (d, i, e) => [
    ...['volume', 'expression', 'fx1', 'fx2', 'amount1', 'amount2', 'fxPar1', 'fxPar2', 'reverb'].map((k) => cc(i, LIVE[k], d[pAt(i) + P[k]])),
    ...(sliders ? seq(9, (k) => sliderMsg(d, i, k, e)).filter(Boolean) : []), ...(sliders ? seq(3, (k) => buttonMsgs(d, i, k, e)).flat() : []),
    ...(P.tine !== undefined && !e ? [cc(i, 24, d[pAt(i) + P.tine])] : []),
  ];
  /** The unit gives a new sound its own slider and effect values: the part's settings go after it. */
  function partMsgs(d, i, ctx) { const s = soundOf(d, i, ctx); return s ? [cc(i, 0, s.bank), [0xc0 | i, s.program], ...settings(d, i, s.engine)] : settings(d, i, 0); }
  const common = (d) => [cc(COMMON_CH, 7, d[M.COMMON + C.volume]), cc(COMMON_CH, 104, d[M.COMMON + C.reverb]), cc(COMMON_CH, 91, d[M.COMMON + C.reverbLevel])];
  const sendAll = (d, ctx) => [...common(d), ...seq(L.parts).flatMap((i) => partMsgs(d, i, ctx))];

  // ---------------------------------------------------------------- parameters
  /** The key ranges follow the split settings, as when they change on the unit. */
  function ranges(d) {
    const at = (a, R) => { [d[a + R.keyLow], d[a + R.keyHigh]] = M.range(d[M.COMMON + C.split], d[M.COMMON + C.point], d[a + R.assign]); };
    seq(L.parts).forEach((i) => at(pAt(i), P)); seq(2).forEach((i) => at(zAt(i), Z));
  }
  const splitting = (offset) => ({ get: (d) => d[offset], set: (d, v) => { d[offset] = v; ranges(d); }, relayout: true });
  const com = (k, label, group, x) => ({ key: k, label, group, section: 'program', offset: M.COMMON + C[k], ...x });
  const programParams = [
    com('volume', 'Volume', 'Program', { max: 127, live: 7 }),
    com('split', 'Split', 'Keyboard', { options: ONOFF, control: 'switch', help: STORED, ...splitting(M.COMMON + C.split) }),
    com('point', 'Split point', 'Keyboard', { min: M.SPLIT_MIN, max: M.SPLIT_MAX, format: note, help: `The first key of the right side. ${STORED}`, ...splitting(M.COMMON + C.point) }),
    com('reverb', 'Reverb', 'Reverb', { options: REVERB, live: 104 }), com('reverbLevel', 'Level', 'Reverb', { max: 127, live: 91 }),
    ...(sliders ? [com('organ', 'Organ model', 'Organ and rotary', { options: opts(['Tone wheel', 'Elektro']), help: STORED })] : []),
    com('overdrive', 'Rotary overdrive', sliders ? 'Organ and rotary' : 'Rotary', { max: 64, format: (v) => (v ? String(v) : 'Off'), help: STORED }),
    com('micPosition', 'Mic position', sliders ? 'Organ and rotary' : 'Rotary', { options: opts(['Close', 'Far']), help: STORED }),
    com('micSetup', 'Mic setup', sliders ? 'Organ and rotary' : 'Rotary', { options: opts(['Stereo', 'Mono']), help: STORED }),
  ];
  const partParams = (i) => {
    const a = pAt(i), s = `p${i}`, is = (e) => (d, ctx) => ({ hidden: engineOf(d, i, ctx) !== e });
    const p = (k, label, group, x = {}) => ({ key: `${s}.${k}`, label, group, section: s, offset: a + P[k], part: i, ...(LIVE[k] ? { max: 127, live: LIVE[k] } : { help: STORED }), ...x });
    const slide = (e, k, label, group, x) => ({ key: `${s}.${e === 1 ? 'bar' : e === 2 ? 'syn' : 'flt'}${k}`, label, group, section: s, offset: a + P.slider + k, part: i, slider: k, max: 127, dynamic: is(e), ...x });
    const button = (e, k, label, group, x) => ({ key: `${s}.${e === 1 ? 'org' : 'solo'}${k}`, label, group, section: s, offset: a + P.button + k, part: i, button: k, dynamic: is(e), ...x });
    const inUse = (k) => (d) => ({ hidden: !d[a + P[k]] });
    return [
      p('on', 'On', 'Sound', { options: ONOFF, control: 'switch', help: i > 1 ? `The part answers on MIDI channel ${i + 1} only. ${STORED}` : STORED }),
      {
        ...p('low', 'Sound', 'Sound'), key: `${s}.sound`, sound: true, relayout: true, keyRange: false, help: own ? undefined : `The names come from the ${NAME}: select Read sounds.`,
        options: (own ?? seq(512, (n) => ({ number: n, name: '' }))).map((x) => [x.number, x.name ? `${x.number + 1} ${x.name}` : `Sound ${x.number + 1}`]),
        get: (d) => soundNo(d, i), set: (d, v) => { if (v === soundNo(d, i)) return; const was = heardAt(d, i)?.engine ?? 0; d[a + P.low] = v & 127; d[a + P.high] = v >> 7; newSound(d, i, was); },
        dynamic: (d, ctx) => { const l = soundsOf(ctx), n = soundNo(d, i); if (!l) return {}; const o = l.map((x) => [x.number, `${x.number + 1} ${x.name}`]); return { options: o.some(([v]) => v === n) ? o : [[n, `Sound ${n + 1}`], ...o] }; },
      },
      p('volume', 'Volume', 'Sound'), p('expression', 'Expression', 'Sound'),
      ...(P.fine !== undefined ? [p('fine', 'Fine tune', 'Sound', { max: 127, format: plus(64), help: STORED })] : []),
      ...(P.tine !== undefined ? [p('tine', 'Tine', 'Sound', { max: 127, live: 24, help: 'The bell or noise at the start of most electric piano notes.', dynamic: is(0) })] : []),
      p('transpose', 'Transpose', 'Keys', { max: 24, format: plus(12) }), p('octave', 'Octave', 'Keys', { max: 6, format: plus(3) }),
      p('assign', 'Split assign', 'Keys', { options: ASSIGN, ...splitting(a + P.assign), help: `Heard with Split on. ${STORED}` }),
      p('keyLow', 'Lowest key', 'Keys', { max: 127, readOnly: true, keyRange: false, format: note, help: 'Follows Split, Split point and Split assign.' }), p('keyHigh', 'Highest key', 'Keys', { max: 127, readOnly: true, keyRange: false, format: note, help: 'Follows Split, Split point and Split assign.' }),
      ...(sliders ? [
        ...FEET.map((f, k) => slide(1, k, f, 'Drawbars', { max: 8, control: 'drawbar' })),
        button(1, 0, 'Vibrato', 'Vibrato and percussion', { options: opts(['Off', 'Chorus 1', 'Chorus 2', 'Vibrato 1', 'Vibrato 2']) }), button(1, 2, 'Percussion', 'Vibrato and percussion', { options: opts(['Off', '2nd', '3rd']) }), button(1, 1, 'Decay', 'Vibrato and percussion', { options: opts(['Fast', 'Slow']) }),
        ...SYNTH.slice(0, 2).map((t, k) => slide(0, k, t, 'Tone')),
        ...SYNTH.map((t, k) => slide(2, k, t, k < 5 ? 'Filter' : k < 7 ? 'LFO' : 'Amplifier')),
        ...(model === 'se' ? [
          button(2, 0, 'Portamento', 'Solo', { options: opts(['Off', 'Fixed 1', 'Fixed 2', 'Fixed 3', 'Own time']), help: 'Fixed 1 to 3 go to the unit in a stored program only.' }),
          { ...p('glide', 'Portamento time', 'Solo', { max: 127, button: 0, help: 'Used with Portamento on Own time.' }), dynamic: (d, ctx) => ({ hidden: engineOf(d, i, ctx) !== 2 || d[a + P.button] !== 4 }) },
          button(2, 1, 'Legato', 'Solo', { options: ONOFF }), button(2, 2, 'Voices', 'Solo', { options: opts(['Mono', 'Poly']) }),
        ] : []),
      ] : []),
      p('fx1', 'FX1', 'Effects', { options: FX1, relayout: true }), p('amount1', 'FX1 amount', 'Effects', { dynamic: inUse('fx1') }), p('fxPar1', 'FX1 parameter', 'Effects', { dynamic: inUse('fx1'), help: 'What Stick 2 moves, for example the speed.' }),
      p('fx2', 'FX2', 'Effects', { options: FX2, relayout: true }), p('amount2', 'FX2 amount', 'Effects', { dynamic: inUse('fx2') }), p('fxPar2', 'FX2 parameter', 'Effects', { dynamic: inUse('fx2'), help: 'What Stick 2 moves, for example the speed.' }),
      p('reverb', 'Reverb send', 'Effects'),
      p('pedal1', 'Pedal 1', 'Controllers', { options: ONOFF }), p('pedal2', 'Pedal 2', 'Controllers', { options: opts(['Off', 'Sound', 'Rotary']), help: `FX AUTOSET on the unit chooses for you while it is on. ${STORED}` }),
      p('stick1', 'Stick 1', 'Controllers', { options: ONOFF }), p('stick2', 'Stick 2', 'Controllers', { options: opts(['Off', 'Sound', 'FX1', 'FX2']), help: `FX AUTOSET on the unit chooses for you while it is on. ${STORED}` }), p('touch', 'Aftertouch', 'Controllers', { options: ONOFF }),
    ];
  };
  const CCS = [[0, 'Off'], ...CC.map((t, n) => [n + 1, `${n} ${t}`])];
  const zoneParams = (i) => {
    const a = zAt(i), s = `z${i}`, z = (k, label, group, x = {}, at = Z[k]) => ({ key: `${s}.${k}`, label, group, section: s, offset: a + at, ...x });
    const one = (kind, n) => (Z[kind] === undefined ? [] : seq(n)), used = (at) => (d) => ({ hidden: !d[a + at] });
    return [
      z('on', 'On', 'Zone', { options: ONOFF, control: 'switch' }), z('channel', 'MIDI channel', 'Zone', { options: seq(16, (n) => [n, String(n + 1)]) }),
      z('programOn', 'Send program', 'Zone', { options: ONOFF, control: 'switch', relayout: true, help: 'The program change and the banks go out with the program.' }),
      z('program', 'Program', 'Zone', { dynamic: used(Z.programOn), options: seq(128, (n) => [n, String(n + 1)]), help: 'A program of the connected instrument.' }),
      z('msb', 'Bank MSB', 'Zone', { max: 127, input: 'number', dynamic: used(Z.programOn) }), z('lsb', 'Bank LSB', 'Zone', { max: 127, input: 'number', dynamic: used(Z.programOn) }),
      z('volumeOff', 'Send volume', 'Zone', { options: ONOFF, control: 'switch', relayout: true, get: (d) => (d[a + Z.volumeOff] ? 0 : 1), set: (d, v) => { d[a + Z.volumeOff] = v ? 0 : 1; } }),
      z('volume', 'Volume', 'Zone', { max: 127, dynamic: (d) => ({ hidden: !!d[a + Z.volumeOff] }) }),
      z('transpose', 'Transpose', 'Keys', { max: 22, format: plus(11) }), z('octave', 'Octave', 'Keys', { max: 6, format: plus(3) }),
      z('assign', 'Split assign', 'Keys', { options: ASSIGN, ...splitting(a + Z.assign), help: 'Used with Split on.' }),
      z('keyLow', 'Lowest key', 'Keys', { max: 127, readOnly: true, keyRange: false, format: note, help: 'Follows Split, Split point and Split assign.' }), z('keyHigh', 'Highest key', 'Keys', { max: 127, readOnly: true, keyRange: false, format: note, help: 'Follows Split, Split point and Split assign.' }),
      ...[['pedal1', 'Pedal 1'], ['pedal2', 'Pedal 2'], ['stick1', 'Stick 1'], ['stick2', 'Stick 2'], ['touch', 'Aftertouch']].map(([k, t]) => z(k, t, 'Controllers', { options: ONOFF })),
      ...one('slider', 9).flatMap((n) => { const u = used(Z.slider + n), g = 'Sliders', x = {}; return [
        z(`slider${n}`, `Slider ${n + 1}`, g, { options: CCS, control: 'list', relayout: true, lineStart: true }, Z.slider + n), z(`min${n}`, 'Lowest', g, { max: 127, dynamic: u, ...x }, Z.min + n), z(`max${n}`, 'Highest', g, { max: 127, dynamic: u, ...x }, Z.max + n), z(`value${n}`, 'Start value', g, { max: 127, dynamic: u, help: 'Goes out when the program is selected.', ...x }, Z.value + n)]; }),
      ...one('button', 3).flatMap((n) => [z(`button${n}`, `Button ${n + 1}`, 'Buttons', { options: CCS, control: 'list', relayout: true, lineStart: true }, Z.button + n), z(`state${n}`, 'Start state', 'Buttons', { options: ONOFF, dynamic: used(Z.button + n) }, Z.state + n)]),
    ];
  };
  const params = [...programParams, ...seq(L.parts).flatMap(partParams), ...zoneParams(1), ...zoneParams(0)];
  for (const p of params) { p.min ??= 0; if (p.options) p.max = Math.max(...p.options.map(([v]) => v)); if (p.help === undefined) delete p.help; }
  /** A new kind of sound starts with fitting slider values: the unit's own when it told them. */
  function newSound(d, i, was) {
    const s = heardAt(d, i); if (!sliders || !s || (s.engine === was && !s.sliders)) return;
    if (s.engine || was) d.set(s.engine && s.sliders ? s.sliders.map((v) => Math.min(v, s.engine === 1 ? 8 : 127)) : START[s.engine], pAt(i) + P.slider);
    if (s.engine !== was) d.set(s.engine === 2 && model === 'se' ? [0, 0, 1] : [0, 0, 0], pAt(i) + P.button);
  }

  function sendParam(p, _v, d, ctx) {
    if (p.sound) return soundOf(d, p.part, ctx) ? partMsgs(d, p.part, ctx) : null;
    if (p.slider !== undefined) { const m = sliderMsg(d, p.part, p.slider, engineOf(d, p.part, ctx)); return m ? [m] : null; }
    if (p.button !== undefined) { const l = buttonMsgs(d, p.part, p.button, engineOf(d, p.part, ctx)); return l.length ? l : null; }
    return p.live ? [cc(p.part ?? COMMON_CH, p.live, d[p.offset])] : null;
  }

  // ---------------------------------------------------------------- the files of the unit
  const line = (g) => ({
    send: (b) => g.transport.send(Uint8Array.from(b)),
    wait: (ms) => new Promise((r) => { setTimeout(r, ms); }),
    waitFor: (match, ms) => new Promise((resolve) => {
      let timer = null; const off = g.transport.on('sysex', (raw) => { if (match(raw)) done(Array.from(raw)); });
      const done = (v) => { clearTimeout(timer); off?.(); resolve(v); };
      timer = setTimeout(() => done(null), ms);
    }),
  });
  /** One file from the unit, each packet answered. */
  async function readFile(io, kind, progress) {
    const size = kind === 'sounds' ? L.list.size : M.fileSize(L), name = kind === 'sounds' ? L.sounds : L.file;
    let why = '';
    for (let turn = 0; turn < 3; turn++) {
      let wait = io.waitFor((r) => { const m = M.parse(r); return m?.kind === 'header' && m.name === name; }, 2500);
      io.send(M.request(L, kind));
      if (!(await wait)) { why = `The ${NAME} does not answer. Use its USB port KEYBOARD for input and output.`; continue; }
      const out = []; let k = 0;
      const next = () => io.waitFor((r) => ['packet', 'eof', 'cancel'].includes(M.parse(r)?.kind), 1500);
      wait = next(); io.send(M.hand('ack', 0));
      for (;;) {
        const m = M.parse((await wait) ?? []);
        if (m?.kind === 'eof' && out.length === size) return Uint8Array.from(out);
        if (m?.kind !== 'packet' || !m.ok || m.num !== (k & 127)) { why = `The file of the ${NAME} arrived incomplete.`; break; }
        out.push(...m.data); progress?.(out.length, size);
        wait = next(); io.send(M.hand('ack', k++));
      }
      io.send(M.hand('cancel', 0)); await io.wait(400);
    }
    throw new Error(why);
  }
  function keep(g, st, file) { st.file = file; st.at = Date.now(); g?.emit?.('names', 'program'); }
  async function readPrograms(g, io = line(g), progress = null) { const st = stateOf(g), file = await readFile(io, 'program', progress); keep(g, st, file); return st; }
  async function readSounds(g, io = line(g)) {
    const st = stateOf(g), list = M.parseSounds(L, await readFile(io, 'sounds'));
    if (list.length) { st.sounds = list; heard = list; }
    return list.length;
  }
  const busy = async (g, text, f) => { g.setBusy?.(1, text); try { return await f((n, all) => g.setBusy?.(1, `${text}: ${Math.round((n / all) * 100)} %`)); } finally { g.setBusy?.(0); } };
  const need = async (g) => { const st = stateOf(g); return st.file ? st : busy(g, 'Reading the programs', (on) => readPrograms(g, line(g), on)); };
  /** The unit takes a file only while PROGRAMS BULK is on RECEIVE, and a read sets it to SEND: ask with the header until it agrees. */
  async function receiving(api) {
    const g = api.g, io = line(g); let gone = false, told = false;
    const off = g.on?.('destroyed', () => { gone = true; });
    try {
      for (let n = 0; n < 100 && !gone; n++) {
        const wait = io.waitFor((r) => M.parse(r)?.kind === 'ack', 900);
        io.send(M.header(L));
        if (await wait) { io.send(M.hand('cancel', 0)); await io.wait(300); return true; }
        if (!told) { told = true; g.setBusy?.(1, `On the ${NAME}: set ${BULK} to RECEIVE`); api.toast?.(`On the ${NAME}: set ${BULK} to RECEIVE and select YES. The programs go when it is ready.`, 'info', 20000); }
      }
    } finally { off?.(); if (told) g.setBusy?.(0); }
    if (gone) return false;
    throw new Error(`The ${NAME} did not get ready. Nothing was stored. Set ${BULK} to RECEIVE, then store again.`);
  }
  /** The whole file to the unit, each packet answered. */
  async function writeFile(io, file, progress) {
    const msgs = M.fileMessages(L, file);
    for (let k = 0, again = 0; k < msgs.length - 1;) {
      const wait = io.waitFor((r) => ['ack', 'nak', 'cancel'].includes(M.parse(r)?.kind), 3000);
      io.send(msgs[k]);
      const kind = M.parse((await wait) ?? [])?.kind;
      if (kind === 'ack') { k++; again = 0; progress?.(k, msgs.length); } else if (kind !== 'nak' || !k || ++again > 3) { io.send(M.hand('cancel', 0)); throw new Error(`The ${NAME} stopped the transfer. Nothing was stored. Set ${BULK} to RECEIVE and store again.`); }
    }
    io.send(msgs.at(-1)); await io.wait(SAVING);
  }
  // ---------------------------------------------------------------- after a store: read back and compare, when the user wants it
  const used = model === '2' ? L.size : L.size - 2; // (the others end a program with a check sum of their own)
  async function checkStore(api, file) {
    const g = api.g;
    try {
      const back = await busy(g, 'Reading the programs back', (on) => readFile(line(g), 'program', on));
      keep(g, stateOf(g), back);
      const bad = seq(L.count).filter((i) => { const a = M.programOf(L, back, i), b = M.programOf(L, file, i); return seq(used).some((k) => a[k] !== b[k]); }).map((i) => i + 1);
      if (bad.length) api.toast?.(`The ${NAME} holds other values in program ${bad.slice(0, 8).join(', ')}${bad.length > 8 ? ` and ${bad.length - 8} more` : ''}. Set ${BULK} to RECEIVE and store again.`, 'bad');
      else api.toast?.(`All ${L.count} programs in the ${NAME} are as stored. The unit answers from its working memory: to test the flash memory too, switch it off and on, then select Check programs.`, 'good', 12000);
      return bad;
    } catch (err) { api.toast?.(`Not checked. ${err.message}`, 'bad'); return null; }
  }
  /** The unit answers each packet, but not the end of the store: a message offers the check. */
  const offerCheck = (api, file) => { stateOf(api.g).stored = file; setTimeout(() => {
    if (!api.g.destroyed) api.toast?.(`To make sure that the ${NAME} kept the programs, read them back and compare them.`, 'info', 20000, { actions: [{ label: 'Check', title: `Reads all programs. Sets ${BULK} to SEND`, run: () => checkStore(api, file) }] });
  }, 700); };
  /**
   * A store is one or more pairs of a program (the editor's own message) and its program change (slots.store). Here the unit gets them:
   * all in one file. The pairs themselves go afterwards: the unit ignores the first and selects the program with the second.
   */
  async function beforeWrite(api, msgs) {
    const g = api.g, st = stateOf(g), pairs = [];
    (msgs ?? []).forEach((m, k) => { const x = M.readProgramSyx(m), n = msgs[k + 1]; if (x?.model === model && n?.[0] === (0xc0 | COMMON_CH)) pairs.push([n[1], x.data]); });
    if (pairs.length) {
      let { file } = await need(g);
      for (const [i, d] of pairs) file = M.withProgram(L, file, i, d);
      if (!(await receiving(api))) return false;
      st.file = null; // (not known while it is on its way)
      await busy(g, 'Storing', (on) => writeFile(line(g), file, on));
      keep(g, st, file); offerCheck(api, file);
      return true;
    }
    const heads = (msgs ?? []).map((m) => M.parse(m)).filter((m) => m?.kind === 'header');
    if (!heads.length) return true;
    const files = M.filesIn(msgs);
    if (files.length !== heads.length || files.some((f) => f.model !== model)) throw new Error(`This file is damaged or from another model. Nothing was sent to the ${NAME}.`);
    if (!(await receiving(api))) return false;
    keep(g, st, files.at(-1).file);
    return true;
  }

  /** The same offer after a file with all programs went out. */
  function afterSend(api, msgs) { const f = M.filesIn(msgs).at(-1); if (f?.model === model) offerCheck(api, f.file); return { lost: [], unread: [] }; }

  // ---------------------------------------------------------------- program
  const sections = [{ key: 'parts', label: 'Parts' }, { key: 'program', label: 'Program' }, ...seq(L.parts, (i) => ({ key: `p${i}`, label: PART_NAMES[i] })), { key: 'z1', label: ZONE_NAMES[1] }, { key: 'z0', label: ZONE_NAMES[0] }];
  const zoneNote = { note: 'A zone plays a connected instrument. Its settings go to the unit in a stored program only.' };
  const program = {
    key: 'program', page: 'Program', icon: '▦', label: 'Program', size: L.size, cols: 4, init: () => M.initProgram(model), params, sections, sendParam, autoLoad: false,
    nameField: { length: M.NAME, get: M.nameOf, set: M.setName, help: 'Up to 10 letters, digits and signs. The name goes to the unit in a stored program.' },
    name: M.nameOf,
    groupInfo: { Zone: zoneNote, Drawbars: { wide: true }, Tone: { envelope: false }, Filter: { envelope: false }, Amplifier: { envelope: false }, Effects: { note: 'With FX AUTOSET on, the unit gives each sound its own effects.' } },
    multi: {
      tab: 'parts', label: 'Parts', count: L.parts, section: (i) => `p${i}`, partLabel: (i) => PART_NAMES[i], on: (i, d) => !!d[pAt(i)],
      columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Split assign', params: ['Split assign'] }, { label: 'Reverb send', params: ['Reverb send'] }],
      note: `Upper answers on MIDI channel 1, Lower on 2${L.parts > 2 ? ', parts 3 and 4 on 3 and 4 (over MIDI only)' : ''}.`,
    },
    note: `The ${NAME} does not send the program in its edit memory. Select Edit at a program to open it here and on the unit. Sounds, volumes and effects are heard at once; the other settings after Store.`,
    sendAll: { label: 'Send all', title: `Sounds, volumes, effects and reverb of this page to the ${NAME}. The other settings need Store`, memory: false, build: sendAll },
    toSyx: (d) => [M.programSyx(model, d)],
    fromSyx: (msgs) => { for (const r of msgs) { const x = M.readProgramSyx(r); if (x?.model === model) return x.data; } return null; },
    actions: [
      { label: 'Read programs', title: `Read all programs again, after changes made on the ${NAME}`, needs: 'reply', run: async (api) => { await busy(api.g, 'Reading the programs', (on) => readPrograms(api.g, line(api.g), on)); api.toast('Read.', 'good', 2500); api.refresh?.(); } },
      { label: 'Check programs', title: `Read all programs and compare them with your last store. Best after you switched the ${NAME} off and on`, needs: 'reply', run: async (api) => { const f = stateOf(api.g).stored; if (f) await checkStore(api, f); else api.toast('Nothing was stored since you connected.', 'info'); return false; } },
      ...(own ? [] : [{ label: 'Read sounds', title: `Read the sound names of the ${NAME}`, needs: 'reply', run: async (api) => { const n = await busy(api.g, 'Reading the sounds', () => readSounds(api.g)); api.toast(n ? `${n} sounds read.` : 'The list came without names.', n ? 'good' : 'warn', 3000); api.refresh?.(); } }]),
    ],
    slots: {
      label: 'Programs', banks: [['u', 'Programs']], count: () => L.count, slotLabel: (_b, i) => String(i + 1).padStart(L.count > 99 ? 3 : 2, '0'),
      names: (_b, ctx) => { const st = stateOf(ctx); return st.file ? seq(L.count, (i) => M.nameOf(M.programOf(L, st.file, i))) : null; },
      name: M.nameOf, namesOnOpen: false, needs: 'reply',
      scanBank: async (api, _b, onName) => { const st = await readPrograms(api.g); if (!own && !st.sounds) await readSounds(api.g).catch(() => 0); seq(L.count).forEach((i) => onName(i, M.nameOf(M.programOf(L, st.file, i)))); },
      fetch: async (api, _b, i) => { const st = await need(api.g); if (!own && !st.sounds) await readSounds(api.g).catch(() => 0); api.send?.([[0xc0 | COMMON_CH, i]]); return M.programOf(L, st.file, i); },
      recall: (_b, i) => [0xc0 | COMMON_CH, i],
      store: (_b, i, _ctx, d) => [M.programSyx(model, d), [0xc0 | COMMON_CH, i]], // (beforeWrite gives it to the unit)
      storeQuestion: (_b, i, ctx) => { const st = stateOf(ctx), was = st.file && M.nameOf(M.programOf(L, st.file, i)); return `Store into program ${i + 1}${was ? `, over "${was}"` : ''}? The ${NAME} takes only all ${L.count} programs together: ${st.file ? `the others go back as they were read at ${clock(st.at)}, so programs stored on the unit after that are lost` : 'they are read first, then sent back'}. ${BULK} on the unit has to be on RECEIVE.`; },
      note: `The ${NAME} sends all ${L.count} programs together. Each read sets ${BULK} to SEND; a store needs RECEIVE again.`,
    },
    generator: { exclude: (p) => /\.on$|^split$|^point$|\.assign$|\.transpose$|\.octave$|\.fine$|\.expression$|^z/.test(p.key) },
    toCommon, fromCommon,
  };
  function toCommon(d) {
    const parts = seq(L.parts, (i) => { const a = pAt(i), s = own?.find((x) => x.number === soundNo(d, i)); return { label: PART_NAMES[i], on: !!d[a], channel: i, name: s?.name ?? `Sound ${soundNo(d, i) + 1}`, ...(s ? { program: { bank: s.bank << 7, number: s.program } } : {}), level: d[a + P.volume] / 127, transpose: d[a + P.transpose] - 12 + 12 * (d[a + P.octave] - 3), keyLow: d[a + P.keyLow], keyHigh: d[a + P.keyHigh] }; });
    return { model: COMMON_MODEL, kind: 'performance', name: M.nameOf(d), keyMode: d[M.COMMON + C.split] ? 'split' : 'layer', parts, extra: { family: FAMILY, model, data: toBase64(d), match: hashBytes(d) } };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), d = Uint8Array.from(base?.length === L.size ? base : M.initProgram(model));
    if (c?.extra?.family === FAMILY && c.extra.data) {
      const from = c.extra.model, raw = fromBase64(c.extra.data);
      if (from === model && raw.length === L.size) { r.mapped.push('every setting'); return { data: raw, report: r }; }
      if (M.MODELS[from]?.size === raw.length) return { data: convert(raw, from, d, r), report: tidy(r) };
    }
    if (c?.name) { M.setName(d, c.name.slice(0, M.NAME)); r.mapped.push('name'); }
    const names = own?.map((s) => s.name) ?? [];
    seq(L.parts).forEach((i) => { d[pAt(i)] = 0; });
    (c?.parts ?? []).forEach((p, n) => {
      if (n >= L.parts) { r.dropped.push(`part ${n + 1}: the ${NAME} has ${L.parts} parts`); return; }
      const a = pAt(n), k = p?.name ? nearestName(p.name, names) : -1;
      d[a] = p?.on === false ? 0 : 1;
      if (k >= 0) { const was = engineOf(d, n); d[a + P.low] = k & 127; d[a + P.high] = k >> 7; newSound(d, n, was); r.approximated.push(`${PART_NAMES[n]}: ${own[k].name} for ${p.name}`); } else if (p?.name) r.dropped.push(`${PART_NAMES[n]}: the sound ${p.name}`);
      if (Number.isFinite(p?.level)) { d[a + P.volume] = clamp(p.level * 127, 0, 127); r.mapped.push(`${PART_NAMES[n]}: volume`); }
    });
    return { data: d, report: tidy(r) };
  }
  /** A program of another Numa Compact: the same settings, in the places of this model. */
  function convert(raw, from, d, r) {
    const A = M.MODELS[from], Q = M.PART[from], Y = M.ZONE[from], names = SOUNDS[from];
    d.set(raw.subarray(0, M.NAME), 0);
    for (const k of ['volume', 'split', 'point', 'reverb', 'reverbLevel', 'overdrive', 'micPosition', 'micSetup', ...(from !== '2' && sliders ? ['organ'] : [])]) d[M.COMMON + C[k]] = raw[M.COMMON + C[k]];
    r.mapped.push('name, split, reverb and rotary');
    seq(L.parts).forEach((i) => {
      if (i >= A.parts) { d[pAt(i)] = 0; return; }
      const a = pAt(i), b = M.partAt(A, i), n = raw[b + Q.low] | (raw[b + Q.high] << 7), name = names?.find((s) => s.number === n)?.name;
      for (const k of Object.keys(P)) if (Q[k] !== undefined && !['low', 'high', 'slider', 'button'].includes(k)) d[a + P[k]] = raw[b + Q[k]];
      const s = name && own?.find((x) => x.name === name);
      if (s) { const was = engineOf(d, i); d[a + P.low] = s.number & 127; d[a + P.high] = s.number >> 7; if (sliders && Q.slider !== undefined) d.set(raw.subarray(b + Q.slider, b + Q.slider + 12), a + P.slider); else newSound(d, i, was); r.mapped.push(`${PART_NAMES[i]}: every setting`); } else { r.mapped.push(`${PART_NAMES[i]}: the settings`); r.dropped.push(`${PART_NAMES[i]}: the sound ${name ?? `number ${n + 1}`}`); }
    });
    if (A.parts > L.parts) seq(A.parts - L.parts).forEach((k) => { if (raw[M.partAt(A, L.parts + k)]) r.dropped.push(PART_NAMES[L.parts + k]); });
    seq(2).forEach((i) => { const a = zAt(i), b = M.zoneAt(A, i); if (Y.slider && Z.slider) d.set(raw.subarray(b, b + 64), a); else { for (const k of Object.keys(Z)) if (Y[k] !== undefined && typeof Z[k] === 'number' && !['slider', 'button', 'min', 'max', 'value', 'state'].includes(k)) d[a + Z[k]] = raw[b + Y[k]]; } });
    r.mapped.push('zones');
    return d;
  }

  // ---------------------------------------------------------------- demo mode: the unit's side, as its program does it
  function simulate() {
    const start = () => { const f = new Uint8Array(M.fileSize(L)); seq(L.count).forEach((i) => { const d = M.initProgram(model); if (i < 3 && own) { M.setName(d, ['Piano', 'Organ', 'Pad'][i]); const s = own.find((x) => x.engine === i) ?? own[10 * i]; newSoundAt(d, 0, s.number); } else M.setName(d, `Prog ${i + 1}`); d[M.NUMBER] = i; f.set(d, L.head + i * L.size); }); return f; };
    function newSoundAt(d, i, n) { const was = engineOf(d, i); d[pAt(i) + P.low] = n & 127; d[pAt(i) + P.high] = n >> 7; newSound(d, i, was); }
    const list = () => { const b = new Uint8Array(L.list.size), l = own ?? [['Demo Piano', 1, 0], ['Demo Organ', 5, 1], ['Demo Synth', 6, 2]].map(([name, family, engine], number) => ({ name, family, engine, number, bank: 0, program: number })); l.forEach((s, k) => { const o = k * L.list.rec; [...s.name].forEach((c, j) => { b[o + j] = c.charCodeAt(0); }); b[o + L.list.lo] = s.number & 127; b[o + L.list.hi] = s.number >> 7; b[o + L.list.family] = s.family; b[o + 0x17] = s.bank; b[o + 0x18] = s.program; b[o + 0x1b] = s.engine; b.set(START[s.engine].map((v) => (s.engine ? v : 0)), o + 0x1f); }); b[L.list.count] = l.length; return b; };
    const st = { file: start(), send: false, refused: 0, out: null, in: null, program: 0, edit: null, bank: [0, 0, 0, 0] };
    st.edit = M.programOf(L, st.file, 0);
    const reply = () => { const o = st.out; if (!o) return []; const at = o.k * M.PACKET; if (at >= o.bytes.length) { st.out = null; return [M.hand('eof', o.k)]; } return [M.packet(o.k++, o.bytes.subarray(at, at + M.PACKET))]; };
    return {
      state: st,
      handle(raw) {
        const b = Array.from(raw);
        if ((b[0] & 0xf0) === 0xc0) { if ((b[0] & 15) === COMMON_CH && b[1] < L.count) { st.program = b[1]; st.edit = M.programOf(L, st.file, b[1]); } return []; }
        const m = M.parse(b); if (!m) return [];
        if (m.kind === 'request') { const kind = m.type === '.prf' && m.name === L.file ? 'program' : m.type === '.dsc' && m.name === L.sounds ? 'sounds' : null; if (!kind) return []; st.send = true; st.refused = 0; const bytes = kind === 'program' ? st.file : list(); st.out = { bytes, k: 0 }; const n = bytes.length, h = M.header(L); h.splice(6, 4, ...[...m.type].map((c) => c.charCodeAt(0))); h.splice(10, 4, n & 127, (n >> 7) & 127, (n >> 14) & 127, 0); h.splice(14, 8, ...[...m.name].map((c) => c.charCodeAt(0))); return [h]; }
        if (m.kind === 'ack') return reply();
        if (m.kind === 'cancel') { st.out = null; st.in = null; return []; }
        if (m.kind === 'header') { if (m.name !== L.file || m.length !== st.file.length) return []; if (st.send && ++st.refused < 3) return []; st.send = false; st.out = null; st.in = { bytes: [], k: 0 }; return [M.hand('ack', 0x7f)]; } // (as if RECEIVE were selected on the unit)
        if (m.kind === 'packet' && st.in) { if (!m.ok) return [M.hand('nak', m.num)]; if (m.num !== (st.in.k & 127)) { st.in = null; return [M.hand('cancel', m.num)]; } st.in.k++; st.in.bytes.push(...m.data); return [M.hand('ack', m.num)]; }
        if (m.kind === 'eof' && st.in) { if (st.in.bytes.length === st.file.length) st.file = Uint8Array.from(st.in.bytes); st.in = null; }
        return [];
      },
    };
  }

  // ---------------------------------------------------------------- texts and library
  const ours = (m) => m && (m.name === L.file || m.name === L.sounds);
  function describe(raw) {
    const x = M.readProgramSyx(raw); if (x) return x.model === model ? `${NAME} program "${M.nameOf(x.data)}"` : 'Numa Compact program of another model';
    const m = M.parse(raw); if (!m) return null;
    if (m.kind === 'header' || m.kind === 'request') return ours(m) ? `${NAME} ${m.type === '.prf' ? 'programs' : 'sound list'}, ${m.kind}` : null;
    return m.kind === 'packet' ? `${NAME} file data, packet ${m.num}` : { eof: 'End of file', ack: 'Packet taken', nak: 'Packet wrong, send it again', cancel: 'Transfer stopped', wait: 'Wait' }[m.kind];
  }
  const recognise = (raw) => { const m = M.parse(raw); return M.readProgramSyx(raw)?.model === model || (m?.kind === 'header' && m.name === L.file && m.length === M.fileSize(L)); };
  const libraryItems = (msgs) => [
    ...msgs.map((r) => M.readProgramSyx(r)).filter((x) => x?.model === model).map((x, k) => ({ key: `one${k}`, label: 'Program', name: M.nameOf(x.data), object: 'program', data: x.data, msgs: [M.programSyx(model, x.data)] })),
    ...M.filesIn(msgs).filter((f) => f.model === model).flatMap((f, n) => seq(L.count, (i) => { const data = M.programOf(L, f.file, i); return { key: `${n}/${i}`, label: `Program ${i + 1}`, name: M.nameOf(data), object: 'program', data, msgs: [M.programSyx(model, data)] }; })),
  ];
  const isFile = (raw) => M.parse(raw)?.kind === 'header' && ours(M.parse(raw));
  return {
    simulate, sysex: { manufacturer: [0x7e] }, deviceId: false, identity: false, sds: false,
    coverage: `Edits all settings of the ${L.count} programs: ${L.parts} parts, ${sliders ? 'drawbars, synth sliders, ' : ''}effects, split and the two zones. Sounds, volumes and effects are heard at once, the other settings after Store. The settings of GLOBAL EDIT are on the unit only. Checked with its own program in an emulator, not on hardware.`,
    unitSetup: [
      { name: 'USB port', value: 'KEYBOARD', need: 'editing and programs.', more: 'The unit has two ports. CONTROLLER only sends what the zones play.' },
      { name: 'PROGRAMS BULK', value: 'RECEIVE', where: 'GLOBAL EDIT', need: 'storing programs.', more: 'Each read by the editor sets it to SEND again. The editor tells you when to change it.' },
    ],
    recognise, describe, libraryItems, beforeWrite, afterSend,
    tidySend: (msgs) => msgs, // several stores of the library go together, as one file
    isOwn: (raw) => !!M.readProgramSyx(raw) || isFile(raw), isRequest: (raw) => M.parse(raw)?.kind === 'request' && ours(M.parse(raw)),
    refusal: (raw, ctx) => { if (M.parse(raw)?.kind !== 'cancel') return null; stateOf(ctx).file = null; return 'It stopped the transfer. Set PROGRAMS BULK to RECEIVE and store again'; },
    skipOnSend: (raw) => (M.readProgramSyx(raw) ? 'a single program: open it on the Program page and store it' : null),
    sendQuestion: (msgs) => (msgs.some(isFile) ? `This replaces all ${L.count} programs of the ${NAME}. Go on?` : null),
    gapAfter: (m) => { const k = m[0] === 0xf0 ? M.parse(m)?.kind : null; return k === 'packet' || k === 'header' ? 20 : k === 'eof' ? SAVING : (m[0] & 0xf0) === 0xc0 ? 30 : 0; },
    fullDump: [{
      label: `All ${L.count} programs`, entry: 'Programs', seconds: 10,
      run: async (io) => { const file = await readFile(io, 'program', null); const st = io.ctx ? stateOf(io.ctx) : null; if (st) { st.file = file; st.at = Date.now(); } return M.fileMessages(L, file); },
    }],
    objects: [program],
    midiNotes: [
      `Channels 1 and 2 play Upper and Lower${L.parts > 2 ? ', 3 and 4 the parts 3 and 4' : ''}. Channel 16 selects a program (program change) and has the program volume, reverb type and reverb level.`,
      'A sound is chosen by bank MSB and program change. The unit then loads the slider and effect values of that sound, so the editor sends the settings of the part again.',
      'Programs travel as one file in the File Dump messages of the MIDI standard (F0 7E 00 07), 64 bytes in a packet.',
    ],
    _test: { checkStore, model, L, P, Z, stateOf, partMsgs, sendAll, readFile, writeFile, line, ranges, settings },
  };
}

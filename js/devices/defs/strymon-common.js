// Strymon TimeLine, BigSky and Mobius: what the three have in common. Messages F0 00 01 55 12 <1 TimeLine, 2 Mobius, 3 BigSky> <op> .. F7 (docs/devices/strymon.md).
//
//   63 number            ask for a preset -> 62 number data sum, or .. 47 when it is not there
//   62 number data sum   write a preset -> .. 45 done, .. 46 not done; the number after the last preset is the one that plays (not stored)
//   26                   show the new preset on the display
//
// A preset is 639 bytes. Offsets here count from the start of the message, so the first byte of a preset is 9.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';
import { ask } from './akai-sampler-common.js';
import { openTable, sw } from './cc-unknown.js';

const FIRST = 9, SIZE = 639, WHOLE = 650, SUM = 648, NAME = 632, LENGTH = 16, CHARS = String.fromCharCode(...Array.from({ length: 65 }, (_, i) => 32 + i)); // space to `: no small letters
export const MACHINE = 9, SLOTS = 26, SLOTS_END = 42, TIME = { early: 42, late: 75 };
export const upTo = (n) => Array.from({ length: n }, (_, i) => i), at = (n) => n - FIRST;

// ------------------------------------------------------------------ kinds of settings
const spread = (...t) => ({ options: t.map((x, i) => [i, x]) });
export const pick = spread;
export const onOff = { ...spread('Off', 'On'), control: 'switch' };
/** n + 1 bars on the display, the first one always lit. */
export const bars = (n = 17) => ({ max: n, format: (v) => String(v + 1), parse: (t) => { const v = Number(/\d+/.exec(t)?.[0] ?? NaN); return Number.isFinite(v) ? clamp(v - 1, 0, n) : null; } });
/** A word for 0, then n bars. */
export const orBars = (word = 'Off', n = 18) => ({ max: n, format: (v) => (v ? String(v) : word), parse: (t) => { const s = String(t).trim(); if (s.toLowerCase() === word.toLowerCase()) return 0; const v = Number(/^\d+/.exec(s)?.[0] ?? NaN); return Number.isFinite(v) ? clamp(v, 0, n) : null; } });
/** 21 places around a middle. */
export const middle = { max: 20, format: (v) => (v > 10 ? `+${v - 10}` : String(v - 10)), parse: (t) => { const v = Number(/^\s*([-+]?\d+)/.exec(t)?.[1] ?? NaN); return Number.isFinite(v) ? clamp(v, -10, 10) + 10 : null; } };
/** 21 places from one signal to another. */
export const blend = { max: 20, format: (v) => `${v * 5} %`, parse: (t) => { const v = Number(/\d+(\.\d+)?/.exec(t)?.[0] ?? NaN); return Number.isFinite(v) ? clamp(v / 5, 0, 20) : null; } };
const boost = { max: 60, format: (v) => `${v > 30 ? '+' : ''}${((v - 30) / 10).toFixed(1)} dB`, parse: (t) => { const v = Number(/[-+]?\d+(\.\d+)?/.exec(t)?.[0] ?? NaN); return Number.isFinite(v) ? clamp(v * 10, -30, 30) + 30 : null; } };
export const seconds = (l) => spread(...l.map((s) => `${s} s`));
export const BOOST = ['boost', 'Boost', 23, { ...boost, start: 30, help: 'Volume of the preset, to match it with the others' }];
/** A row of a machine: [key, label, controller, kind]. `start`: the value of a new preset. */
const START = (k) => k.start ?? (k === middle ? 10 : 0);

export const SAMPLE_RATES = pick('750 Hz', '1 kHz', '1.5 kHz', '2 kHz', '3 kHz', '4 kHz', '5 kHz', '6 kHz', '7 kHz', '8 kHz', '9 kHz', '10 kHz', '11 kHz', '12 kHz', '14 kHz', '16 kHz', '19 kHz', '24 kHz', '32 kHz', '48 kHz', '96 kHz');
export const BIT_DEPTHS = pick(...['4', '4.5', '5', '5.5', '6', '6.5', '7', '7.5', '8', '9', '10', '11', '12', '13', '14', '15', '16', '18', '20', '24', '32'].map((b) => `${b} bits`));
export const LOFI_FILTERS = pick('Off', '1: Portable vintage amp', '2: Victrola phonograph', '3: 70s clock radio', '4: Bullhorn megaphone', '5: Cheerleader\'s megaphone', '6: Antique telephone ear piece', '7: Cell phone', '8: Apartment intercom');

// ------------------------------------------------------------------ messages
function messages(M) {
  const head = [0xf0, 0x00, 0x01, 0x55, 0x12, M.member], msg = (op, ...data) => Uint8Array.from([...head, op, ...data, 0xf7]), num = (n) => [n >> 7, n & 127];
  const isUnit = (b) => b?.length > 7 && b[b.length - 1] === 0xf7 && head.every((x, i) => b[i] === x);
  const sum = (d) => d.reduce((a, x) => a + x, 0) & 127;
  /** { number, data } of a whole preset with the right check sum, else null. `file`: also as the maker's files of factory presets hold it (65), which is never sent. */
  const preset = (b, file = false) => { if (!isUnit(b) || b.length !== WHOLE || !(b[6] === 0x62 || (file && b[6] === 0x65))) return null; const data = Uint8Array.from(b.slice(FIRST, SUM)); return sum(data) === b[SUM] ? { number: b[7] * 128 + b[8], data } : null; };
  const answer = (b) => (isUnit(b) && b.length <= 12 && [0x45, 0x46, 0x47].includes(b[b.length - 2]) ? b[b.length - 2] : null);
  return { msg, isUnit, preset, answer, read: (n) => msg(0x63, ...num(n)), write: (n, d) => msg(0x62, ...num(n), ...d, sum(Array.from(d))), show: () => msg(0x26) };
}

// ------------------------------------------------------------------ the bytes of a preset
export function bytesOf(M) {
  const rows = (m) => M.machines[m]?.rows ?? [], machine = (d) => d[at(MACHINE)], count = (d) => rows(machine(d)).length;
  /** The common settings stand behind the machine's own, so their place depends on the machine. */
  const place = (d, i) => at(SLOTS) + count(d) + i;
  const nameOf = (d) => Array.from(d.slice(at(NAME), at(NAME) + LENGTH), (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
  const rename = (d, t) => { const s = String(t).toUpperCase().replace(/[^ -~]/g, '').slice(0, LENGTH).padEnd(LENGTH); for (let i = 0; i < LENGTH; i++) d[at(NAME) + i] = s.charCodeAt(i); return d; };
  /** The time in ms. The Mobius keeps it a second time, as a number of 32 bits with a fraction. */
  const T = at(M.time.at), time = (d) => (d[T] << 14) | (d[T + 1] << 7) | d[T + 2];
  const setTime = (d, ms) => { const v = clamp(ms, 1, 0x1fffff); d.set([v >> 14, (v >> 7) & 127, v & 127], T); if (M.time.twice) { const w = new DataView(new ArrayBuffer(4)); w.setFloat32(0, v); const x = w.getUint32(0); d.set([28, 21, 14, 7, 0].map((s) => (x >>> s) & 127), at(TIME.late)); } return d; };
  const setMachine = (d, m) => {
    const tail = Array.from(d.slice(place(d, 0), at(SLOTS_END))); d[at(MACHINE)] = m; const r = rows(m), all = [...r.map((x) => START(x[3])), ...tail];
    for (let i = 0; i < SLOTS_END - SLOTS; i++) d[at(SLOTS) + i] = all[i] ?? 1;
    if (M.assign) d.set([0, 1], at(71)); const [lo, hi] = M.time.range(d, m); return setTime(d, clamp(time(d) || M.time.start, lo, hi));
  };
  const init = () => {
    const d = new Uint8Array(SIZE).fill(0x7f), put = (from, to, f) => { for (let o = from; o <= to; o++) d[at(o)] = f(o); }; // places without a use hold their own number
    put(9, 25, (o) => o - 9); put(SLOTS, SLOTS_END - 1, () => 1); put(42, 45, () => 0); put(46, 61, () => 63); put(62, 79, (o) => o - (o < 69 ? 44 : 68)); put(80, 119, (o) => o - 68); for (const [k, v] of Object.entries(M.fill)) d.set(v, at(Number(k)));
    d[at(MACHINE)] = 0; M.machines[0].rows.forEach((r, i) => { d[at(SLOTS) + i] = START(r[3]); }); M.common.forEach((r, i) => { d[place(d, i)] = START(r[3]); });
    for (const k of M.knobs) d[at(k.at)] = k.start ?? 64; setMachine(d, M.first); setTime(d, M.time.start); return rename(d, 'NEW PRESET');
  };
  return { rows, machine, place, nameOf, rename, time, setTime, setMachine, init };
}

// ------------------------------------------------------------------ the editor of one pedal
export function makeStrymon(M) {
  const X = messages(M), B = bytesOf(M), N = M.name, LETTERS = 'ABC', PER = M.count / 100, here = (d) => B.machine(d), chan = (ctx) => (ctx?.channel ?? 0) & 15;
  const slotLabel = (_b, i) => `${String(Math.floor(i / PER)).padStart(2, '0')}${LETTERS[i % PER]}`, slotNumber = (label) => Number(label.slice(0, 2)) * PER + LETTERS.indexOf(label[2]);

  /** The Mobius shows its time as a speed: hundredths of a hertz. */
  const centihertz = (d) => clamp(1e5 / Math.max(1, B.time(d)), 10, 1000);
  const view = (kind) => { const { start, ...k } = kind; return { size: 1, min: 0, ...(k.options ? { max: k.options.at(-1)[0], control: 'list' } : {}), ...k }; };
  const knobs = M.knobs.map((k) => ({ key: k.key, label: k.label, group: 'Knobs', offset: at(k.at), size: 1, min: 0, max: 127, cc: k.cc, again: k.again, help: k.help, ...(k.again ? { generator: false } : {}), dynamic: (d) => { const n = k.names?.[M.machines[here(d)]?.name]; return n ? { label: n } : {}; } }));
  const own = M.machines.flatMap((mc, m) => mc.rows.map(([key, label, cc, kind], i) => ({ key: `${mc.key}_${key}`, label, group: 'Machine settings', offset: at(SLOTS) + i, cc, ...view(kind), dynamic: (d) => (here(d) === m ? {} : { hidden: true }) })));
  const common = M.common.flatMap(([key, label, cc, kind], i) => (!label ? [] : [{ key, label, group: 'Preset', cc, ...view(kind), get: (d) => d[B.place(d, i)], set: (d, v) => { d[B.place(d, i)] = v; } }]));
  const settingNames = (d) => { const l = [...B.rows(here(d)).map((r) => r[1]), ...(M.assignCommon ?? [])]; return l.map((t, i) => [i, t]); };
  const assign = (M.assign ? [[71, 'assign1', 'Param 1 moves'], [72, 'assign2', 'Param 2 moves']] : []).map(([o, key, label]) => ({
    key, label, group: 'Preset', offset: at(o), size: 1, min: 0, max: 15, control: 'list', options: upTo(16).map((i) => [i, `Setting ${i + 1}`]), generator: false, help: 'The setting of the machine that this knob of the pedal changes',
    dynamic: (d) => { const l = settingNames(d), v = d[at(o)]; return { options: v < l.length ? l : [...l, [v, `Setting ${v + 1}`]] }; },
  }));
  const params = [
    { key: 'machine', label: M.machineWord, group: 'Preset', size: 1, min: 0, max: 11, control: 'list', options: M.panel.map((m) => [m, M.machines[m].name]), relayout: true, get: here, set: (d, v) => { if (v !== here(d) && M.machines[v]) B.setMachine(d, v); }, help: 'Another machine starts with settings of its own. The knobs stay' },
    { key: 'time', label: M.time.label, group: 'Preset', size: 3, min: 1, max: 0x1fffff, generator: false, get: B.time, set: B.setTime, help: M.time.help, dynamic: (d) => { const [min, max] = M.time.range(d, here(d)); return { min: Math.min(min, B.time(d)), max: Math.max(max, B.time(d)), ...(M.time.names?.[M.machines[here(d)].name] ? { label: M.time.names[M.machines[here(d)].name] } : {}) }; }, ...M.time.view, ...(M.time.twice ? { get: centihertz, set: (d, v) => { if (v !== centihertz(d)) B.setTime(d, 1e5 / v); } } : {}) },
    ...common, ...knobs, ...own, ...assign,
  ];
  const seen = (d) => params.filter((p) => p.cc !== undefined && !p.dynamic?.(d).hidden);

  // The number after the last preset is the one that plays.
  const NOW = M.count, whole = (d) => [X.write(NOW, d), X.show()];
  const readPreset = async (api, n) => {
    const b = await ask(api, X.read(n), (r) => X.preset(r)?.number === n || X.answer(r) === 0x47, 3000), p = b && X.preset(b);
    if (!p) throw new Error(n === NOW ? `The ${N} did not send the preset that plays. Load one from the list of presets.` : `The ${N} did not send preset ${slotLabel(0, n)}.`);
    return p.data;
  };
  const preset = {
    key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', autoLoad: true, cols: 3, size: SIZE, init: B.init, patchKinds: ['effect'], params,
    layout: [{ group: 'Preset' }, { group: 'Knobs' }, { group: 'Machine settings', wide: true }], groupInfo: { Knobs: { note: M.knobNote } },
    name: B.nameOf, nameField: { length: LENGTH, upper: true, chars: CHARS, get: B.nameOf, set: (d, t) => B.rename(Uint8Array.from(d), t), send: whole, help: '16 characters, capitals' },
    note: 'The preset that plays. Changes are heard at once. Store keeps them.', fetch: (api) => readPreset(api, NOW),
    sendParam: (q, v, d, ctx) => (q.cc === undefined || v > (M.ccMost?.[q.key] ?? 127) ? whole(d) : [[0xb0 | chan(ctx), q.cc, v], ...(q.again ? [X.read(NOW)] : [])]),
    receive: (raw, d, ctx) => {
      const p = X.preset(raw); if (p) return p.number === NOW ? p.data : null; if (raw[0] !== (0xb0 | chan(ctx))) return null;
      const q = seen(d).find((x) => x.cc === raw[1]); if (!q) return null; const v = clamp(raw[2], q.min, q.max), n = Uint8Array.from(d); if (q.set) q.set(n, v); else n[q.offset] = v; return n;
    },
    sendAll: { memory: false, label: 'Send', title: 'Play this preset on the pedal. It is not stored', build: whole },
    slots: {
      label: 'Preset', banks: [[0, 'Presets']], count: M.count, slotLabel, name: B.nameOf, writable: () => true, namesOnOpen: false, note: `Read names reads all ${M.count} presets, which takes ${M.count > 200 ? 'about two minutes' : 'more than a minute'} on MIDI cables.`,
      fetch: (api, _b, i) => readPreset(api, i), recall: (_b, i, ctx) => [[0xb0 | chan(ctx), 0, i >> 7], [0xc0 | chan(ctx), i & 127]],
      store: (_b, i, _ctx, d) => [X.write(i, d)], stored: async (api, _b, i, d) => String(await readPreset(api, i)) === String(d),
    },
    generator: true, toSyx: (d) => X.write(NOW, d), fromSyx: (msgs) => msgs.map((b) => X.preset(b, true)).find(Boolean)?.data ?? null, toCommon: (d) => toCommon(M, B, d), fromCommon: (c, base) => fromCommon(M, B, c, base),
  };

  // ---------------------------------------------------------------- pedals and switches: controllers only
  const bit = (key, group, label, cc, help) => ({ key, section: 'all', group, label, cc, options: [[0, 'Off'], [1, 'On']], control: 'switch', def: null, help });
  const T = openTable([
    { ...sw('engaged', 'all', 'Pedal', 'Effect', 102, { def: null, help: 'Off: bypass' }) }, ...(M.hold ? [sw('hold', 'all', 'Pedal', M.hold, 97, { def: null, help: 'What a held footswitch does' })] : []),
    { key: 'pedal', section: 'all', group: 'Pedal', label: 'Expression pedal', cc: 100, def: null, help: 'Moves what the expression pedal moves' },
    ...(M.persist ? [bit('persist', 'Preset switches', 'Persist', 22, 'On: the tail goes on after bypass')] : []), bit('ep', 'Preset switches', 'Expression pedal on', 60, 'The preset follows the expression pedal'), bit('clock', 'Preset switches', 'MIDI clock', M.clock, M.clockHelp),
    ...(M.looper ? [{ key: 'loop_level', section: 'all', group: 'Looper', label: 'Looper level', cc: 98, def: null }] : []),
  ], { channel: chan, programs: true });
  const press = (label, title, cc, up) => ({ label, title, run: (api) => { const s = 0xb0 | chan(api.ctx ?? api.g?.ctx); api.send([s, cc, 127]); if (up) api.send([s, cc, 0]); } });
  const pedal = T.page({
    key: 'pedal', page: 'Pedal', icon: '▤', label: 'Pedal and switches', unit: N, plainAction: false, generator: false, mainlib: false, sections: undefined,
    actions: [...M.switches.map(([label, cc]) => press(`Press ${label}`, `The same as footswitch ${label}`, cc, true)), press('Tap tempo', 'Press it in time: each press is one tap', 93), ...(M.resetsPhase ? [press('Restart the LFO', 'Starts the modulation from its beginning', 125)] : []), ...(M.looper ?? []).map(([label, title, cc]) => press(label, title, cc))],
  });

  pedal.note = 'The pedal does not send these: each shows "?" until you set it here or move it on the pedal. Store the preset on the pedal to keep its switches.';

  // ---------------------------------------------------------------- files, dumps, words
  const OPS = { 0x62: 'preset', 0x63: 'ask for a preset', 0x26: 'show the preset' }, whereIs = (n) => (n === NOW ? 'the one that plays' : n < NOW ? slotLabel(0, n) : `number ${n}`);
  return {
    X, B, preset, pedal, slotNumber, NOW,
    def: {
      coverage: `Presets of the ${N} with all 12 machines and their settings, the knobs, the name, storing and backup, and the pedal and switches. From the maker's manual, its page of factory settings and its open Preset Librarian; checked against ${M.count} presets that the maker publishes. Not checked on hardware.`,
      fromDocs: true, sysex: { manufacturer: [0x00, 0x01, 0x55] }, deviceId: false, defaultChannel: 0, minGap: 5, speedTest: { only: true, read: { dump: 'preset' } }, identity: (r) => r[5] === 0 && r[6] === 1 && r[7] === 0x55 && r[8] === 0x12 && r[10] === M.member,
      gapAfter: (b) => (!X.isUnit(b) ? 0 : b[6] === 0x62 ? (b[7] * 128 + b[8] === NOW ? 60 : 300) : b[6] === 0x63 ? 230 : 0),
      awaitOnSend: (b) => (X.isUnit(b) && b[6] === 0x62 ? { answer: (r) => [0x45, 0x46].includes(X.answer(r)), ok: (r) => X.answer(r) === 0x45, timeout: 3000 } : null),
      isOwn: X.isUnit, isRequest: (b) => X.isUnit(b) && b[6] === 0x63, recognise: (b) => !!X.preset(b, true),
      describe: (b) => { if (!X.isUnit(b)) return null; const p = X.preset(b, true), a = X.answer(b); return `${N}: ${p ? `preset ${B.nameOf(p.data)}, ${whereIs(p.number)}` : a ? { 0x45: 'done', 0x46: 'not done', 0x47: 'no such preset' }[a] : b[6] === 0x63 ? `ask for preset, ${whereIs(b[7] * 128 + b[8])}` : OPS[b[6]] ?? `message ${b[6].toString(16)}`}`; },
      libraryItems: (msgs) => msgs.flatMap((b, i) => { const p = X.preset(b, true); return p ? [{ key: `preset${i}`, label: p.number < NOW ? slotLabel(0, p.number) : 'Preset', name: B.nameOf(p.data), object: 'preset', data: p.data, msgs: whole(p.data) }] : []; }), sendItems: true,
      // Restart, update, serial number, the factory memory and the start of all presets have codes of their own: none of them is ever sent.
      skipOnSend: (b) => { if (!X.isUnit(b)) return null; if (!OPS[b[6]]) return 'a message to the inside of the pedal: restart, update, serial number or factory memory'; if (b[6] === 0x62) { const p = X.preset(b); return !p ? 'a damaged preset' : p.number > NOW ? 'a preset with a number that does not exist' : null; } return b.length === (b[6] === 0x63 ? 10 : 8) ? null : 'a damaged message'; },
      sendQuestion: (msgs) => { const n = msgs.map((b) => X.preset(b)).filter((p) => p && p.number < NOW).length; return n ? { title: `Store on the ${N}`, text: `This file replaces ${n === 1 ? 'one preset' : `${n} presets`} in the memory of the ${N}, at the same numbers.`, ok: 'Store', dumpFirst: true } : null; },
      fullDump: upTo(M.count).map((n) => ({ entry: 'Presets', group: 'Presets', label: `Preset ${slotLabel(0, n)}`, bytes: X.read(n), accept: (b) => X.preset(b)?.number === n, expect: 1, timeout: 3000, retry: 1, seconds: 0.25 })),
      unitSetup: [
        { name: 'MIDI CC', value: 'ON', where: 'Hold VALUE for the global menu, turn to MIDICC', need: 'changing settings while the preset plays.', required: true, more: 'The names on the display can be shorter than in the manual, which calls it "MIDI Continuous Controllers".' },
        { name: 'MIDI patch change', value: 'ON', where: 'Hold VALUE for the global menu', need: 'Play in the list of presets.', required: true },
        { name: 'MIDI channel', value: '1 to 16', where: 'Hold VALUE for the global menu', need: 'the same channel as on the Connect page.', required: true },
        { name: 'MIDI through', value: 'OFF', where: 'Hold VALUE for the global menu', need: 'following the knobs of the pedal.', more: 'With THRU the pedal sends nothing of its own. MERGE works too, but then what the editor sends comes back.' },
      ],
      objects: [preset, pedal], simulate: () => simulate(M, X, B, seen, T), credits: { text: `The messages of the ${N} follow the Strymon Preset Librarian, which its maker publishes. We used it for reference; no code was copied. Thanks to Strymon.`, link: 'The project', href: 'https://github.com/strymon/spl' },
      midiNotes: ['Connect both MIDI IN and MIDI OUT: the pedal answers on its OUT.', 'Preset names have 16 characters, capitals.', 'Restart, update, factory memory and a new start of all presets are never sent. Presets can be lost with them.'],
      _test: { X, B, M, preset, pedal, T, NOW, slotNumber },
    },
  };
}

// ------------------------------------------------------------------ Head Library: one effect
function toCommon(M, B, d) {
  return { model: COMMON_MODEL, kind: 'effect', name: B.nameOf(d), effects: M.toEffects(d, B), extra: { family: M.family, model: M.name, memory: toBase64(d), match: hashBytes(d) } };
}
function fromCommon(M, B, c, base) {
  const r = emptyReport(), own = c?.extra?.family === M.family && c.extra.memory ? fromBase64(c.extra.memory) : null;
  if (own?.length === SIZE) { r.mapped.push('Preset (exact)'); return { data: Uint8Array.from(own), report: tidy(r) }; }
  const d = Uint8Array.from(base?.length === SIZE ? base : B.init()), fx = c?.effects ?? {}, on = (k) => fx[k] && (fx[k].level ?? 1) > 0, used = M.fromEffects(d, Object.fromEntries(Object.entries(fx).filter(([k]) => on(k))), B, r);
  if (c?.name) B.rename(d, c.name); for (const k of Object.keys(fx)) if (on(k) && !used.includes(k)) r.dropped.push(`Effect ${k}`); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode: a pedal with presets of our own
function simulate(M, X, B, seen, T) {
  const demo = (n) => { const d = B.init(), m = M.panel[n % 12]; B.setMachine(d, m); M.machines[m].rows.forEach((r, i) => { const top = r[3].options ? r[3].options.length : r[3].max + 1; d[at(SLOTS) + i] = (START(r[3]) + n * (i + 1) * 3) % top; }); M.knobs.forEach((k, i) => { d[at(k.at)] = (40 + n * 7 * (i + 1)) % 128; }); const [lo, hi] = M.time.range(d, m); B.setTime(d, clamp(M.time.start + n * 11, lo, hi)); return B.rename(d, `${M.machines[m].name} ${Math.floor(n / 12) + 1}`); };
  const st = { presets: new Map(), edit: demo(0), number: 0, bank: 0, pedal: T.simulate() }, get = (n) => st.presets.get(n) ?? demo(n), ok = (op) => X.msg(...[op]);
  return { state: st, handle(b) {
    const s = b[0] & 0xf0; if (b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0, 1, 0x55, 0x12, 0, M.member, 0, 0, 0, 0, 0, 0xf7])];
    if (s === 0xb0) {
      st.pedal.handle(b); if (b[1] === 0) { st.bank = b[2]; return []; } const q = seen(st.edit).find((x) => x.cc === b[1]); if (!q) return []; const v = clamp(b[2], q.min, q.max); if (q.set) q.set(st.edit, v); else st.edit[q.offset] = v;
      if (q.again === 'time') { const [lo, hi] = M.time.range(st.edit, B.machine(st.edit)); B.setTime(st.edit, lo * (hi / lo) ** (v / 127)); }
      if (Number.isInteger(q.again)) { const i = st.edit[at(q.again)], r = B.rows(B.machine(st.edit))[i]; if (r) st.edit[at(SLOTS) + i] = Math.floor((v * ((r[3].options ? r[3].options.length : r[3].max + 1))) / 128); } return [];
    }
    if (s === 0xc0) { const n = st.bank * 128 + b[1]; if (n < M.count) { st.number = n; st.edit = Uint8Array.from(get(n)); } return []; }
    if (!X.isUnit(b)) return []; const n = b[7] * 128 + b[8];
    if (b[6] === 0x63) return n > M.count ? [ok(0x47)] : [X.write(n, n === M.count ? st.edit : get(n))];
    if (b[6] === 0x62) { const p = X.preset(b); if (!p || n > M.count) return [ok(0x46)]; if (n === M.count) st.edit = Uint8Array.from(p.data); else st.presets.set(n, Uint8Array.from(p.data)); return [ok(0x45)]; }
    return [];
  } };
}

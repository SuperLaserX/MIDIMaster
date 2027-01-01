// Clavia Nord Stage 3 (88, HP76, Compact), OS 2.6x. The unit has no System Exclusive for its sounds: its settings are control changes on its Global
// Channel, both ways, and its programs are files (.ns3f) of its sound manager, read and written here completely. Files: clavia-nord-cbin.js; values:
// clavia-nordstage3-data.js; controls: clavia-nordstage3-params.js; evidence: docs/devices/clavia-nordstage3.md.
import * as D from './clavia-nordstage3-data.js';
import { BODY, HEAD, u32, soundsOf, base } from './clavia-nord-cbin.js';
import { program as programParams, SECTIONS, LAYOUT, GROUP_INFO, PARTS, G, presetName, setPresetName } from './clavia-nordstage3-params.js';
import { programToCommon, programFromCommon, programCategory } from './clavia-nordstage3-translate.js';
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';

const { P, Y, SLOTS } = D, NAME = 'Nord Stage 3', range = (n) => Array.from({ length: n }, (_, i) => i), chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const LIVE = 5, PROGRAMS = 400, LETTERS = 32, NAME_AT = P.size, PLACE = NAME_AT + LETTERS, MSB = PLACE + 2, LSB = PLACE + 3, EXTRA = PLACE + 4;
/** Programs as the display writes them: bank A to P, then page 1 to 5 and program 1 to 5. */
export const placeOf = (i) => `${String.fromCharCode(65 + Math.floor(i / 25))}:${Math.floor((i % 25) / 5) + 1}${(i % 5) + 1}`;
/** Not in a program: what is played now. */
const PLAY = [[2, 'live', 'Live Mode', 2], [3, 'song', 'Song Mode', 2], [5, 'songPart', 'Song Part', 5], [1, 'wheel', 'Modulation Wheel'], [11, 'pedal', 'Control Pedal'], [64, 'sustain', 'Sustain Pedal'], [66, 'sostenuto', 'Sostenuto Pedal'], [67, 'soft', 'Soft Pedal'], [7, 'volume', 'Volume', 0, 127], [10, 'pan', 'Pan', 0, 64], [4, 'swell', 'Organ Swell', 0, 127]].map(([cc, key, label, n, start], i) => ({ cc, key, label, n: n ?? 0, start: start ?? 0, at: EXTRA + i }));
const SIZE = EXTRA + PLAY.length;
/** The play controls as the unit has them after power on. */
const playing = (d) => { for (const p of PLAY) d[p.at] = p.start; return d; };

const nameOf = (d) => { let t = ''; for (let i = 0; i < LETTERS && d[NAME_AT + i]; i++) t += String.fromCharCode(d[NAME_AT + i]); return t; };
const withName = (d, t) => { const o = Uint8Array.from(d), s = String(t).replace(/[^ -~]/g, '').slice(0, 16); o.fill(0, NAME_AT, PLACE); for (let i = 0; i < s.length; i++) o[NAME_AT + i] = s.charCodeAt(i); return o; };
const init = () => { const d = playing(P.blank(SIZE - P.size)); d[16] = 0x11; P.write(d, 'organOnA', 1); for (const s of SLOTS) { setPresetName(d, s, ''); for (const x of ['I', 'II']) for (let n = 4; n < 10; n++) P.write(d, `bar${n}${x}${s}`, 0); } return withName(d, 'Init'); };
/** Is it a whole program of this editor? */
const fits = (d) => d.length === SIZE && !P.refuse(P.file(d));
/** A program of the Head Library: without the play controls, or with those of an earlier version. They start as after power on. */
const stored = (b) => { if (b.length < EXTRA || b.length > SIZE) return null; const d = playing(new Uint8Array(SIZE)); d.set(b.subarray(0, EXTRA)); return fits(d) ? d : null; };
const fromFile = (b, name) => { const d = playing(new Uint8Array(SIZE)); d.set(b); const n = b[12] * 25 + b[14]; if (b[12] < 16 && b[14] < 25) { d[PLACE] = (n + 1) & 255; d[PLACE + 1] = (n + 1) >> 8; } return withName(d, base(name)); };
/** The synth of a preset file into a panel. */
export function withSynth(d, s, y, name) {
  const o = Uint8Array.from(d); for (const k of D.SYNTH) { P.write(o, k + s, Y.read(y, k)); Y.F[k].morph.forEach((_, n) => P.setMorph(o, k + s, n, Y.morph(y, k, n))); }
  setPresetName(o, s, base(name)); P.write(o, `preset${s}`, 0); P.write(o, `presetId${s}`, 0); P.write(o, `synthOn${s}`, 1); return o;
}

// ------------------------------------------------------------------ messages
const cc = (ch, n, v) => [0xb0 | ch, n, v], hasCc = (f) => f && f.cc !== null && f.cc < 128;
const message = (d, k, ch) => { const f = P.F[k], v = hasCc(f) ? D.ccOf(f, P.read(d, k)) : null; return v === null ? [] : [cc(ch, f.cc, v)]; };
const slotOf = (f) => (f.suffix ? f.suffix.at(-1) : null), presetOf = (f) => (f.suffix.length > 1 ? f.suffix.slice(0, -1) : null);
/** The panel of a setting comes into focus first: control changes reach the panel in focus. Nothing for a panel that is off. */
function change(d, k, ch) {
  const f = P.F[k], s = slotOf(f); if (!s) return message(d, k, ch); const i = SLOTS.indexOf(s); if (!(P.read(d, 'panels') & (i + 1)) || !hasCc(f)) return [];
  const own = message(d, k, ch); if (!own.length || P.read(d, 'focus') === i) return own; P.write(d, 'focus', i); return [...message(d, 'focus', ch), ...own];
}
const keysOf = (test) => Object.values(P.F).filter((f) => hasCc(f) && test(f)).map((f) => f.key), COMMON = keysOf((f) => !f.suffix && !['focus', 'panels'].includes(f.key));
const OWN = keysOf((f) => f.suffix === 'A' && f.plain !== 'organPreset').map((k) => k.slice(0, -1)), BAR = keysOf((f) => f.suffix === 'IA').map((k) => k.slice(0, -2));
/** Every setting that has a control change, panel by panel; the drawbars of both presets, then the preset that is chosen. */
function whole(d, ch) {
  const out = message(d, 'panels', ch), focus = P.F.focus, preset = P.F.organPresetA;
  for (const i of [1 - P.read(d, 'focus'), P.read(d, 'focus')]) if (P.read(d, 'panels') & (i + 1)) {
    const s = SLOTS[i]; out.push(cc(ch, focus.cc, D.ccOf(focus, i)), ...OWN.flatMap((k) => message(d, k + s, ch)));
    const now = P.read(d, `organPreset${s}`) & 1; for (const x of [1 - now, now]) out.push(cc(ch, preset.cc, D.ccOf(preset, x)), ...BAR.flatMap((k) => message(d, k + 'I'.repeat(x + 1) + s, ch))); out.push(...message(d, `organPreset${s}`, ch));
  }
  return [...out, ...COMMON.flatMap((k) => message(d, k, ch))];
}
const byCc = new Map(Object.values(P.F).filter((f) => hasCc(f) && !f.suffix.startsWith('I') && f.suffix !== 'B').map((f) => [f.cc, [f.plain, !!f.suffix, false]]));
for (const k of BAR) byCc.set(P.F[`${k}IA`].cc, [k, true, true]);
/** A control change of the unit, for the panel in focus. */
function take(d, n, v) {
  const x = byCc.get(n), o = Uint8Array.from(d), play = PLAY.find((p) => p.cc === n);
  if (play) o[play.at] = play.n ? (v * play.n) >> 7 : v; else if (n === 0) o[MSB] = v; else if (n === 32) o[LSB] = v; else if (!x) return null;
  else { const s = SLOTS[P.read(d, 'focus')], k = x[0] + (x[2] ? (P.read(d, `organPreset${s}`) & 1 ? 'II' : 'I') : '') + (x[1] ? s : ''); P.write(o, k, D.valueOf(P.F[k], v)); }
  return o.some((b, i) => b !== d[i]) ? o : null;
}
const pick = (ch, msb, lsb, n) => [cc(ch, 0, msb), cc(ch, 32, lsb), [0xc0 | ch, n]];
/** 1 to 400: programs; 401 to 405: Live 1 to 5; 0: none chosen here. */
const recall = (n, ch) => (n < 1 || n > PROGRAMS + LIVE ? [] : n > PROGRAMS ? pick(ch, 6, 0, n - PROGRAMS - 1) : pick(ch, 0, Math.floor((n - 1) / 125), (n - 1) % 125));
const placeOfPc = (d, n) => (d[MSB] === 6 && !d[LSB] && n < LIVE ? PROGRAMS + 1 + n : d[MSB] === 0 && n < 125 && d[LSB] * 125 + n < PROGRAMS ? d[LSB] * 125 + n + 1 : 0);

// ------------------------------------------------------------------ files
const ENDINGS = '.ns3f,.ns3y,.ns3l,.ns3fb,.ns3yb,.ns3b,.zip';
const what = (b) => (b[8] === 0x6e && b[11] === 0x79 ? Y : P);
/** A Live program (.ns3l) is a program with another kind. */
const asProgram = (b) => { if (b[8] !== 0x6e || b[11] !== 0x6c || b.length !== P.size) return b; const o = Uint8Array.from(b); o[11] = 0x66; o[12] = 255; return o; };
async function openSound(api, kinds) {
  const [f] = await (api.pickFiles ?? pickFiles)(ENDINGS, false) ?? []; if (!f) return null;
  let list; try { list = await soundsOf(f, kinds); } catch (err) { api.toast(`${f.name}: ${err.message}`, 'warn'); return null; }
  if (!list.length) { api.toast(`${f.name} has no ${kinds.includes('ns3y') ? 'synth presets' : 'programs'} of the ${NAME}.`, 'warn'); return null; }
  let at = 0; if (list.length > 1) { const x = await api.form(`${list.length} sounds in ${f.name}`, [{ key: 'n', label: 'Open', type: 'select', value: '0', options: list.map((e, i) => ({ value: String(i), label: e.path.replace(/^[^/]*\//, '').replace(/\.[^.]*$/, '') })) }], 'Open'); if (!x) return null; at = Number(x.n); }
  const b = asProgram(Uint8Array.from(await list[at].bytes())), kind = kinds.includes('ns3y') ? Y : P, no = kind.refuse(b);
  if (no) { api.toast(`${list[at].name}: ${no}`, 'warn', 10000); return null; }
  return { name: list[at].name, bytes: b };
}
const openProgram = async (api) => { const x = await openSound(api, ['ns3f', 'ns3l']); if (!x) return; api.setData(fromFile(x.bytes, x.name)); api.toast(`${x.name} is in the editor. Send puts the settings that have a control change into the unit; for all of it, save the file and load it with the sound manager.`, 'info', 10000); };
const openSynth = async (api) => {
  const x = await openSound(api, ['ns3y']); if (!x) return; const on = P.read(api.data, 'panels'); let s = SLOTS[P.read(api.data, 'focus')];
  if (on === 3) { const y = await api.form(x.name, [{ key: 's', label: 'Panel', type: 'select', value: s, options: SLOTS.map((v) => ({ value: v, label: v })) }], 'Open'); if (!y) return; s = y.s; }
  api.setData(withSynth(api.data, s, x.bytes, x.name)); api.toast(`${x.name} is the synth of panel ${s}. Nothing was sent.`, 'good');
};
/** The file as the sound manager takes it: only the sound counts, so the place is left as it is. */
export const programFile = (d) => P.file(d);
const saveProgram = async (api) => { const n = nameOf(api.data).trim() || 'Program'; (api.save ?? downloadBlob)(programFile(api.data), `${n.replace(/[\\/:*?"<>|]/g, '-')}.ns3f`); api.toast('Saved. Load it into the unit with the sound manager.', 'good'); };
/** For the Head Library: a program file. */
function readFile(name, bytes) { const b = asProgram(bytes); if (P.refuse(b)) return null; const d = fromFile(b, name), n = d[PLACE] | (d[PLACE + 1] << 8); return [{ object: 'program', name: nameOf(d), label: n ? `Program ${placeOf(n - 1)}` : 'Program', data: d, msgs: [] }]; }

// ------------------------------------------------------------------ the page
const plain = { section: 'common', noRandom: true, generator: false };
const placeParam = {
  ...plain, key: 'program', label: 'Program', group: G.about, control: 'list', offset: PLACE, bytes: 2, options: [[0, '-'], ...range(PROGRAMS).map((i) => [i + 1, placeOf(i)]), ...range(LIVE).map((i) => [PROGRAMS + i + 1, `Live ${i + 1}`])],
  get: (d) => d[PLACE] | (d[PLACE + 1] << 8), set: (d, v) => { d[PLACE] = v & 255; d[PLACE + 1] = v >> 8; }, send: (v, ctx) => recall(v, chOf(ctx)), help: 'Chooses it on the unit. The unit does not send its settings: this page keeps what it shows',
};
const playParams = PLAY.map((p) => ({ ...plain, key: p.key, label: p.label, group: 'Now playing', offset: p.at, help: `Control change ${p.cc}. Not part of a program`, ...(p.n ? { options: range(p.n).map((i) => [i, p.n === 2 ? ['Off', 'On'][i] : String(i + 1)]), ...(p.n === 2 ? { control: 'switch' } : {}) } : { min: 0, max: 127, control: 'knob' }) }));
const played = new Map(PLAY.map((p) => [p.key, p]));
const program = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: SIZE, cols: 3, needs: 'cc', init, name: nameOf, category: programCategory,
  nameField: [
    { length: 16, get: nameOf, set: withName, help: 'The name of the file: the unit shows it as the name of the program.' },
    ...SLOTS.map((s) => ({ length: 16, label: 'Name', section: `synth${s}`, card: G.preset, get: (d) => presetName(d, s), set: (d, t) => { const o = Uint8Array.from(d); setPresetName(o, s, t.slice(0, 16)); return o; }, help: 'The name of the synth preset, as the program keeps it.' })),
  ],
  params: [...programParams(placeParam), ...playParams], sections: SECTIONS, maxTabs: SECTIONS.length, layout: [{ group: G.about }, { group: 'Now playing' }, ...LAYOUT.filter((x) => x.group !== G.about)], groupInfo: GROUP_INFO,
  note: 'The unit cannot be read. Its programs come as files of the sound manager: Open file.',
  sendParam: (p, _v, d, ctx) => { const ch = chOf(ctx), x = played.get(p.key); if (x) return [cc(ch, x.cc, x.n ? Math.ceil((d[x.at] * 127) / (x.n - 1)) : d[x.at])]; return p.morph === undefined && P.F[p.key] ? (p.key === 'panels' ? [...message(d, 'panels', ch), ...message(d, 'focus', ch)] : change(d, p.key, ch)) : []; },
  receive: (raw, d, ctx) => {
    const s = raw[0] & 0xf0; if ((raw[0] & 15) !== chOf(ctx) || (s !== 0xb0 && s !== 0xc0)) return null; if (s === 0xb0) return take(d, raw[1], raw[2]);
    const n = placeOfPc(d, raw[1]); if (!n || n === placeParam.get(d)) return null; const o = Uint8Array.from(d); placeParam.set(o, n); return o;
  },
  sendAll: { label: 'Send', title: 'Every setting that has a control change, to the program that plays now. Nothing is stored', memory: false, build: (d, ctx) => whole(d, chOf(ctx)) }, toSyx: null,
  actions: [
    { label: 'Open file', title: 'A program (.ns3f), or one out of a backup or a bundle of the sound manager', run: openProgram }, { label: 'Save file', title: 'The whole program as a file for the sound manager (.ns3f)', run: saveProgram },
    { label: 'Open synth preset', title: 'A synth preset (.ns3y) into a panel', run: openSynth }, { label: 'Init', title: 'A plain organ. Nothing is sent before you change something or press Send', run: (api) => api.setData(init()) },
  ],
  multi: {
    tab: 'zones', label: 'Sections and zones', count: PARTS.length, section: (i) => PARTS[i].key, partLabel: (i) => PARTS[i].label,
    columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'KB Zone', params: ['KB Zone'] }, { label: 'Octave', params: ['Octave Shift'] }, { label: 'Level', params: ['Level'] }, { label: 'MIDI out channel', params: ['Channel'] }],
    on: (i, d) => (P.read(d, 'panels') & (SLOTS.indexOf(PARTS[i].slot) + 1)) > 0 && P.read(d, `${PARTS[i].id}On${PARTS[i].slot}`) === 1, note: 'Panel A, Panel B and Dual KB can have MIDI channels of their own: MIDI menu of the unit. The Extern sections play other instruments.',
  },
  toCommon: (d) => programToCommon(d, nameOf(d)), fromCommon: (c, b) => programFromCommon(c, { base: b?.length === SIZE ? b : null, init, withName, stored }),
};

const words = (n, v) => { const x = byCc.get(n), p = PLAY.find((y) => y.cc === n); if (p) return p.label; if (!x) return null; const k = x[0] + (x[2] ? 'I' : '') + (x[1] ? 'A' : ''), q = program.params.find((y) => y.key === k), val = D.valueOf(P.F[k], v); return q ? `${q.group} ${q.label}: ${q.options ? q.options.find(([o]) => o === val)?.[1] ?? val : q.format?.(val) ?? val}` : null; };
const MENU = 'SHIFT + MIDI (Program 3)';
export default {
  id: 'clavia-nordstage3', name: NAME, sysex: null, noSysex: true, identity: false, sds: false, deviceId: false, minGap: 2, gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 300 : 0), isOwn: () => false, recognise: () => false,
  link: () => ({ key: 'midi', label: 'MIDI or USB', short: 'MIDI', can: ['cc', 'notes', 'pc', 'bend', 'touch', 'pressure'], note: 'The unit takes and sends its settings as control changes on both connections. Its programs are files.' }),
  linkNeeds: { sysex: 'System Exclusive for its sounds: the unit has none', reply: 'messages that ask for its memories: the unit has none' },
  objects: [program], readFile,
  simulate: (o = {}) => { const ctx = { channel: o.channel ?? 0 }, state = { data: init(), sysex: 0 }; return { state, handle(b) { if (b[0] === 0xf0) state.sysex++; state.data = program.receive(b, state.data, ctx) ?? state.data; return []; } }; },
  describe: (raw) => ((raw?.[0] & 0xf0) === 0xb0 ? words(raw[1], raw[2]) : null),
  unitSetup: [
    { name: 'MIDI Global Channel', value: 'The channel chosen here', where: MENU, need: 'everything here.', required: true },
    { name: 'CC', value: 'Send & Receive', where: MENU, need: 'every setting, both ways.', required: true }, { name: 'PC', value: 'Send & Receive', where: MENU, need: 'choosing programs.' },
  ],
  coverage: 'Every value of a program, from and to the files of the sound manager (OS 2.6x). Live, both ways: every setting that has a control change. Programs and Live programs by number. Not by MIDI: reading and storing, morphs, splits, zones, Extern. Not covered: songs and the menus.',
  midiNotes: [
    'The unit has no System Exclusive for its sounds. Its programs go to a computer only through the maker\'s sound manager.', 'A control change on the Global Channel reaches the panel in focus. Control change 8 changes the focus: the editor sends it before a setting of the other panel.',
    'Fast Attack is control change 81. The manual does not list it.', 'Delay Tempo is control change 94, in 128 steps: a program has 16384.',
  ],
  _test: { init, recall, whole, change, take, nameOf, withName, fits, fromFile, SIZE, PLACE, HEAD, BODY, u32, COMMON, OWN, BAR },
};

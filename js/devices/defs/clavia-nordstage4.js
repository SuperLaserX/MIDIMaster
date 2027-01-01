// Clavia Nord Stage 4 (88, 73, Compact), OS 1.6x. The unit has no System Exclusive for its sounds: its settings are control changes and NRPNs on its
// Global Channel, both ways, and its programs are files (.ns4p) of its sound manager, read and written here completely. Files: clavia-nord-cbin.js;
// values: clavia-nordstage4-data.js; controls: clavia-nordstage4-params.js; evidence: docs/devices/clavia-nordstage4.md.
import * as D from './clavia-nordstage4-data.js';
import { soundsOf, base } from './clavia-nord-cbin.js';
import { hasCc } from './clavia-nord-controls.js';
import { program as programParams, SECTIONS, LAYOUT, GROUP_INFO, PARTS, G, EFFECT, SECTION, scene, layerOn, shares } from './clavia-nordstage4-params.js';
import { programToCommon, programFromCommon, programCategory } from './clavia-nordstage4-translate.js';
import { downloadBlob, pickFiles } from '../../core/ui/dom.js';

const { P, PRESETS, CHAINS } = D, NAME = 'Nord Stage 4', range = (n) => Array.from({ length: n }, (_, i) => i), chOf = (ctx) => (ctx?.channel ?? 0) & 15, rd = (d, k) => P.read(d, k);
const LIVE = 8, PROGRAMS = 512, LETTERS = 32, NAME_AT = P.size, PLACE = NAME_AT + LETTERS, MSB = PLACE + 2, LSB = PLACE + 3, EXTRA = PLACE + 4;
/** Programs as the display writes them: bank A to H, then page 1 to 8 and program 1 to 8. */
export const placeOf = (i) => `${String.fromCharCode(65 + (i >> 6))}:${((i >> 3) & 7) + 1}${(i & 7) + 1}`;
/** Not in a program: what is played now. The last two are foot switches. */
const PLAY = [['wheel', 'Modulation Wheel', 1], ['pedal', 'Control Pedal', 11], ['sustain', 'Sustain Pedal', 64], ['sostenuto', 'Sostenuto Pedal', 66], ['soft', 'Soft Pedal', 67], ['volume', 'Volume', 7, 127], ['pan', 'Pan', 10, 64], ['swell', 'Organ Swell', 4, 127],
  ['vibPedal', 'Synth Vibrato Pedal', 15, 0, true], ['pumpPedal', 'Pump Pedal', 87, 0, true]].map(([key, label, cc, start = 0, lamp = false], i) => ({ key, label, cc, start, lamp, at: EXTRA + i }));
const SIZE = EXTRA + PLAY.length;
/** The play controls as the unit has them after power on. */
const playing = (d) => { for (const p of PLAY) d[p.at] = p.start; return d; };

const nameOf = (d) => { let t = ''; for (let i = 0; i < LETTERS && d[NAME_AT + i]; i++) t += String.fromCharCode(d[NAME_AT + i]); return t; };
const withName = (d, t) => { const o = Uint8Array.from(d), s = String(t).replace(/[^ -~]/g, '').slice(0, 16); o.fill(0, NAME_AT, PLACE); for (let i = 0; i < s.length; i++) o[NAME_AT + i] = s.charCodeAt(i); return o; };
const init = () => { const d = playing(P.blank(SIZE - P.size)); d[16] = 17; for (const x of ['I', 'II']) { P.write(d, `organOn${x}`, 1); P.write(d, `pianoOn${x}`, 0); } P.write(d, 'fxFocus', 0); return withName(d, 'Init'); };
/** Is it a whole program of this editor? */
const fits = (d) => d.length === SIZE && !P.refuse(P.file(d));
/** A program of the Head Library: without the play controls, or with those of an earlier version. They start as after power on. */
const stored = (b) => { if (b.length < EXTRA || b.length > SIZE) return null; const d = playing(new Uint8Array(SIZE)); d.set(b.subarray(0, EXTRA)); return fits(d) ? d : null; };
const fromFile = (b, name) => { const d = playing(new Uint8Array(SIZE)); d.set(b); const n = b[12] * 64 + b[14]; if (b[12] < 8 && b[14] < 64) { d[PLACE] = (n + 1) & 255; d[PLACE + 1] = (n + 1) >> 8; } return withName(d, base(name)); };
const KINDS = { ns4o: ['organ', 'Organ'], ns4n: ['piano', 'Piano'], ns4y: ['synth', 'Synth'] };
/** A preset of one section into the program, as the unit does it: its layers and effects, for the scene that plays. */
export function withPreset(d, kind, b) {
  const o = Uint8Array.from(d), K = PRESETS[kind], [sec] = KINDS[kind];
  for (const k of Object.keys(K.F)) { P.write(o, k, K.read(b, k)); K.F[k].morph.forEach((_, n) => P.setMorph(o, k, n, K.morph(b, k, n))); }
  P.write(o, `${sec}On${scene(o)}`, 1); P.write(o, 'fxFocus', ['organ', 'piano', 'synth'].indexOf(sec)); return o;
}

// ------------------------------------------------------------------ messages
const cc = (ch, n, v) => [0xb0 | ch, n, v], RAW = 'sampleId';
/** From 256 on a number is an NRPN: four control changes. */
const emit = (ch, f, v) => { const n = f.plain === RAW ? v : D.ccOf(f, v); return f.cc < 256 ? [cc(ch, f.cc, n)] : [cc(ch, 99, f.cc >> 7), cc(ch, 98, f.cc & 127), cc(ch, 6, n >> 7), cc(ch, 38, n & 127)]; };
/** Speed and Stop Mode of the rotary speaker share a control change: 0 stop, 43 slow, 85 fast with Stop Mode, 127 fast. */
const ROTOR = 108, rotorCc = (d) => [43, 127, 0, 85][rd(d, 'stopMode') * 2 + rd(d, 'rotSpeed')], isRotor = (k) => k === 'rotSpeed' || k === 'stopMode';
const message = (d, k, ch) => (isRotor(k) ? [cc(ch, ROTOR, rotorCc(d))] : hasCc(P.F[k]) ? emit(ch, P.F[k], rd(d, k)) : []);
const isFx = (f) => CHAINS.includes(f.suffix) && EFFECT.has(f.plain), LAYER = { O: 'organ', P: 'piano', S: 'synth' };
/** What must be in focus for a setting: [[key, value]]. Control changes reach the layer in focus, effects the section in focus too. */
function route(d, f) {
  const s = f.suffix; if (!s) return []; const out = []; if (isFx(f)) out.push(['fxFocus', SECTION[s[0]]]); if (s.length > 1) out.push([`${LAYER[s[0]]}Focus${scene(d)}`, 'ABC'.indexOf(s[1])]); return out;
}
const focused = (d, f) => route(d, f).every(([k, v]) => rd(d, k) === v);
/** One setting: the focus moves first where it must. Nothing for a layer that is off: Send brings its settings. */
function change(d, k, ch) {
  const f = P.F[k], own = message(d, k, ch); if (!own.length) return own; const all = f.suffix ? shares(d, f) : ['']; if (all.some((s) => focused(d, P.F[f.plain + s]) && (!s || layerOn(d, s)))) return own;
  if (!layerOn(d, f.suffix)) return []; const out = []; for (const [key, v] of route(d, f)) if (rd(d, key) !== v) { P.write(d, key, v); out.push(...message(d, key, ch)); } return [...out, ...own];
}
const keysOf = (test) => Object.values(P.F).filter((f) => hasCc(f) && test(f)).map((f) => f.key), STATE = /^(scene|fxFocus|(organ|piano|synth)(Focus|Layers|On)II?)$/, GROUPING = /Group$|Global$|^group/;
const COMMON = keysOf((f) => !f.suffix && !STATE.test(f.key) && !GROUPING.test(f.key)), GROUPS = keysOf((f) => !f.suffix && GROUPING.test(f.key)), OF = Object.fromEntries([...CHAINS, 'OA', 'OB'].map((s) => [s, keysOf((f) => f.suffix === s)]));
/** Every setting that has a controller. All layers of the scene are on while they get their settings; then the program's own layers and focus. */
function whole(d, ch) {
  const x = scene(d), out = [...message(d, 'scene', ch), ...GROUPS.flatMap((k) => message(d, k, ch))], go = (k, v) => out.push(...emit(ch, P.F[k], v));
  for (const [s, n] of [['O', 2], ['P', 2], ['S', 3]]) {
    const sec = LAYER[s]; go(`${sec}Layers${x}`, 2 ** n - 1); go('fxFocus', SECTION[s]); if (s === 'O') out.push(...OF.O.flatMap((k) => message(d, k, ch)));
    const last = rd(d, `${sec}Focus${x}`); for (const i of [...range(n).filter((q) => q !== last), last]) { go(`${sec}Focus${x}`, i); out.push(...OF[s + 'ABC'[i]].flatMap((k) => message(d, k, ch))); }
  }
  return [...out, ...message(d, 'rotSpeed', ch), ...COMMON.flatMap((k) => message(d, k, ch)), ...keysOf((f) => STATE.test(f.key) && f.key !== 'scene').flatMap((k) => message(d, k, ch))];
}
/** Controller number -> [setting, the section of its layer or '', is it an effect]. */
const byCc = new Map(Object.values(P.F).filter((f) => hasCc(f)).map((f) => [f.cc, [f.plain, isFx(f) ? 'fx' : f.suffix[0] ?? '']]));
/** One value of the unit, for the layer in focus. */
function take(d, n, v) {
  if (n === ROTOR) { const o = Uint8Array.from(d), q = v >> 5; P.write(o, 'rotSpeed', q >> 1); P.write(o, 'stopMode', q & 1 ? 0 : 1); return o.some((b, i) => b !== d[i]) ? o : null; }
  const x = byCc.get(n); if (!x) return null; const o = Uint8Array.from(d), [plain, sec] = x, of = (s) => s + (s === 'O' && sec === 'fx' ? '' : 'ABC'[rd(o, `${LAYER[s]}Focus${scene(o)}`)]);
  const s = !sec ? '' : sec === 'fx' ? of('OPS'[rd(o, 'fxFocus')]) : of(sec), f = P.F[plain + s]; if (!f) return null; const now = f.plain === RAW ? v : D.valueOf(f, Math.min(127, v));
  for (const y of s ? shares(o, f) : ['']) P.write(o, plain + y, now); return o.some((b, i) => b !== d[i]) ? o : null;
}
const pick = (ch, msb, lsb, n) => [cc(ch, 0, msb), cc(ch, 32, lsb), [0xc0 | ch, n]];
/** 1 to 512: programs; 513 to 520: Live 1 to 8; 0: none chosen here. */
const recall = (n, ch) => (n < 1 || n > PROGRAMS + LIVE ? [] : n > PROGRAMS ? pick(ch, 1, 0, n - PROGRAMS - 1) : pick(ch, 0, (n - 1) >> 7, (n - 1) & 127));
const placeOfPc = (d, n) => (d[MSB] === 1 && !d[LSB] && n < LIVE ? PROGRAMS + 1 + n : d[MSB] === 0 && d[LSB] < 4 ? d[LSB] * 128 + n + 1 : 0);
/** Follows what the unit sends; it keeps the number of an NRPN between its messages. */
function follower() {
  let hi = 127, lo = 127, top = 0;
  return (raw, d, ctx) => {
    const s = raw[0] & 0xf0, [, n, v] = raw; if ((raw[0] & 15) !== chOf(ctx) || (s !== 0xb0 && s !== 0xc0)) return null;
    if (s === 0xc0) { const p = placeOfPc(d, n); if (!p || p === placeParam.get(d)) return null; const o = Uint8Array.from(d); placeParam.set(o, p); return o; }
    if (n === 99) { hi = v; top = 0; return null; } if (n === 98) { lo = v; return null; } if (n === 6) { top = v; return null; } if (n === 38) return take(d, hi * 128 + lo, top * 128 + v);
    const p = PLAY.find((x) => x.cc === n), at = n === 0 ? MSB : n === 32 ? LSB : p?.at, now = p?.lamp ? v >> 6 : v; if (at === undefined) return take(d, n, v); if (d[at] === now) return null; const o = Uint8Array.from(d); o[at] = now; return o;
  };
}

// ------------------------------------------------------------------ files
const ENDINGS = '.ns4p,.ns4l,.ns4o,.ns4n,.ns4y,.ns4b,.ns4pb,.ns4yb,.ns4nb,.ns4ob,.zip';
/** A Live program (.ns4l) is a program with another kind. */
const asProgram = (b) => { if (b[8] !== 0x6e || b[11] !== 0x6c || b.length !== P.size) return b; const o = Uint8Array.from(b); o[11] = 0x70; o[12] = 255; return o; };
async function openSound(api, kinds) {
  const [f] = await (api.pickFiles ?? pickFiles)(ENDINGS, false) ?? []; if (!f) return null;
  let list; try { list = await soundsOf(f, kinds); } catch (err) { api.toast(`${f.name}: ${err.message}`, 'warn'); return null; }
  if (!list.length) { api.toast(`${f.name} has no ${kinds.includes('ns4y') ? 'presets' : 'programs'} of the ${NAME}.`, 'warn'); return null; }
  let at = 0; if (list.length > 1) { const x = await api.form(`${list.length} sounds in ${f.name}`, [{ key: 'n', label: 'Open', type: 'select', value: '0', options: list.map((e, i) => ({ value: String(i), label: e.path.replace(/^[^/]*\//, '').replace(/\.[^.]*$/, '') })) }], 'Open'); if (!x) return null; at = Number(x.n); }
  const b = asProgram(Uint8Array.from(await list[at].bytes())), kind = kinds.includes('ns4y') ? list[at].kind ?? 'ns4y' : 'ns4p', no = (PRESETS[kind] ?? P).refuse(b);
  if (no) { api.toast(`${list[at].name}: ${no}`, 'warn', 10000); return null; }
  return { name: list[at].name, kind, bytes: b };
}
const openProgram = async (api) => { const x = await openSound(api, ['ns4p', 'ns4l']); if (!x) return; api.setData(fromFile(x.bytes, x.name)); api.toast(`${x.name} is in the editor. Send puts the settings that have a control change into the unit; for all of it, save the file and load it with the sound manager.`, 'info', 10000); };
const openPreset = async (api) => { const x = await openSound(api, Object.keys(PRESETS)); if (!x) return; api.setData(withPreset(api.data, x.kind, x.bytes)); api.toast(`${x.name} is the ${KINDS[x.kind][1].toLowerCase()} section now. Nothing was sent.`, 'good'); };
const store = (api, bytes, name, end) => { (api.save ?? downloadBlob)(bytes, `${(name || 'Sound').replace(/[\\/:*?"<>|]/g, '-')}.${end}`); api.toast('Saved. Load it into the unit with the sound manager.', 'good'); };
/** The file as the sound manager takes it: only the sound counts, so the place is left as it is. */
export const programFile = (d) => P.file(d);
/** One section of a program as a preset file. */
export function presetFile(d, kind) { const K = PRESETS[kind], b = K.blank(); b[16] = 17; for (const k of Object.keys(K.F)) { K.write(b, k, rd(d, k)); K.F[k].morph.forEach((_, n) => K.setMorph(b, k, n, P.morph(d, k, n))); } return K.file(b); }
const savePreset = async (api) => { const x = await api.form('Save a preset', [{ key: 'k', label: 'Section', type: 'select', value: 'ns4y', options: Object.entries(KINDS).map(([value, [, label]]) => ({ value, label })) }], 'Save'); if (x) store(api, presetFile(api.data, x.k), nameOf(api.data).trim(), x.k); };
/** For the Head Library: a program file. */
function readFile(name, bytes) { const b = asProgram(bytes); if (P.refuse(b)) return null; const d = fromFile(b, name), n = d[PLACE] | (d[PLACE + 1] << 8); return [{ object: 'program', name: nameOf(d), label: n ? `Program ${placeOf(n - 1)}` : 'Program', data: d, msgs: [] }]; }

// ------------------------------------------------------------------ the page
const plain = { section: 'common', noRandom: true, generator: false };
const placeParam = {
  ...plain, key: 'program', label: 'Program', group: G.about, control: 'list', offset: PLACE, bytes: 2, options: [[0, '-'], ...range(PROGRAMS).map((i) => [i + 1, placeOf(i)]), ...range(LIVE).map((i) => [PROGRAMS + i + 1, `Live ${i + 1}`])],
  get: (d) => d[PLACE] | (d[PLACE + 1] << 8), set: (d, v) => { d[PLACE] = v & 255; d[PLACE + 1] = v >> 8; }, send: (v, ctx) => recall(v, chOf(ctx)), help: 'Chooses it on the unit. The unit does not send its settings: this page keeps what it shows',
};
const playParams = PLAY.map((p) => ({ ...plain, key: p.key, label: p.label, group: 'Now playing', offset: p.at, help: `Control change ${p.cc}. Not part of a program`, ...(p.lamp ? { options: [[0, 'Off'], [1, 'On']], control: 'switch' } : { min: 0, max: 127, control: 'knob' }) }));
const played = new Map(PLAY.map((p) => [p.key, p]));
const program = {
  key: 'program', page: 'Program', icon: '♫', label: 'Program', size: SIZE, cols: 3, needs: 'cc', init, name: nameOf, category: programCategory,
  nameField: { length: 16, get: nameOf, set: withName, help: 'The name of the file: the unit shows it as the name of the program.' },
  params: [...programParams(placeParam), ...playParams], sections: SECTIONS, maxTabs: SECTIONS.length, layout: [{ group: G.about }, { group: 'Now playing' }, ...LAYOUT.filter((x) => x.group !== G.about)], groupInfo: GROUP_INFO,
  note: 'The unit cannot be read. Its programs come as files of the sound manager: Open file.',
  sendParam: (p, _v, d, ctx) => { const ch = chOf(ctx), x = played.get(p.key), k = p.key.replace(/^sampleCat/, RAW); if (x) return [cc(ch, x.cc, x.lamp ? d[x.at] * 127 : d[x.at])]; return p.morph === undefined && P.F[k] ? change(d, k, ch) : []; },
  receive: follower(),
  sendAll: { label: 'Send', title: 'Every setting that has a control change, to the program that plays now. Nothing is stored', memory: false, build: (d, ctx) => whole(d, chOf(ctx)) }, toSyx: null,
  actions: [
    { label: 'Open file', title: 'A program (.ns4p), or one out of a backup or a bundle of the sound manager', run: openProgram }, { label: 'Save file', title: 'The whole program as a file for the sound manager (.ns4p)', run: async (api) => store(api, programFile(api.data), nameOf(api.data).trim(), 'ns4p') },
    { label: 'Open preset', title: 'An organ, piano or synth preset (.ns4o, .ns4n, .ns4y) into this program', run: openPreset }, { label: 'Save preset', title: 'One section of this program as a preset file', run: savePreset },
    { label: 'Init', title: 'A plain organ. Nothing is sent before you change something or press Send', run: (api) => api.setData(init()) },
  ],
  multi: {
    tab: 'zones', label: 'Layers and zones', count: PARTS.length, section: (i) => PARTS[i].key, partLabel: (i) => PARTS[i].label,
    columns: [{ label: 'KB Zone', params: ['KB Zone'] }, { label: 'Octave', params: ['Octave Shift'] }, { label: 'Level', params: ['Level'] }, { label: 'Sustped', params: ['Sustped'] }, { label: 'PStick', params: ['PStick'] }],
    on: (i, d) => rd(d, `${PARTS[i].id}On${scene(d)}`) === 1 && layerOn(d, PARTS[i].s), note: 'Sections and layers are switched on in Common. Each layer can have a MIDI channel of its own: MIDI menu of the unit.',
  },
  toCommon: (d) => programToCommon(d, nameOf(d)), fromCommon: (c, b) => programFromCommon(c, { base: b?.length === SIZE ? b : null, init, withName, stored }),
};

const words = (n, v) => { const p = PLAY.find((y) => y.cc === n), x = byCc.get(n); if (p) return p.label; if (!x) return null; const [plainKey, sec] = x, k = plainKey + (sec === 'fx' ? 'O' : sec ? `${sec}A` : ''), q = program.params.find((y) => y.key === k); if (!q) return null; const val = D.valueOf(P.F[k], v); return `${q.group} ${q.label}: ${q.options ? q.options.find(([o]) => o === val)?.[1] ?? val : q.format?.(val) ?? val}`; };
const MENU = 'SHIFT + MIDI (Program 7)';
export default {
  id: 'clavia-nordstage4', name: NAME, sysex: null, noSysex: true, identity: false, sds: false, deviceId: false, minGap: 2, gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 300 : 0), isOwn: () => false, recognise: () => false,
  link: () => ({ key: 'midi', label: 'MIDI or USB', short: 'MIDI', can: ['cc', 'notes', 'pc', 'bend', 'touch', 'pressure'], note: 'The unit takes and sends its settings as control changes on both connections. Its programs are files.' }),
  linkNeeds: { sysex: 'System Exclusive for its sounds: the unit has none', reply: 'messages that ask for its memories: the unit has none' },
  objects: [program], readFile,
  simulate: (o = {}) => { const ctx = { channel: o.channel ?? 0 }, state = { data: init(), sysex: 0 }, follow = follower(); return { state, handle(b) { if (b[0] === 0xf0) state.sysex++; state.data = follow(b, state.data, ctx) ?? state.data; return []; } }; },
  describe: (raw) => ((raw?.[0] & 0xf0) === 0xb0 ? words(raw[1], raw[2]) : null),
  unitSetup: [
    { name: 'Global Channel', value: 'The channel chosen here', where: MENU, need: 'everything here.', required: true },
    { name: 'Ctrl', value: 'Send & Receive', where: MENU, need: 'every setting, both ways.', required: true }, { name: 'Type', value: 'CC & NRPN', where: MENU, need: 'the settings that have an NRPN.', required: true }, { name: 'PC', value: 'Send & Receive', where: MENU, need: 'choosing programs.' },
  ],
  coverage: 'Every value of a program, from and to the files of the sound manager (OS 1.6x), and organ, piano and synth presets. Live, both ways: every setting that has a control change. Programs and Live programs by number. Not by MIDI: reading and storing, morphs, splits, zones, Extern, arpeggiator patterns. Not covered: the menus.',
  midiNotes: [
    'The unit has no System Exclusive for its sounds. Its programs go to a computer only through the maker\'s sound manager.', 'A control change on the Global Channel reaches the layer in focus, an effect the section in Effects Focus. The editor moves the focus before a setting of another layer.',
    'Send switches the layers of the scene on for a moment, so that all of them take their settings, and then back.', 'Delay Tempo is control change 94, in 128 steps: a program has 16384.', 'The manual exchanges Vibrato Rate and Amount: control change 45 is the rate, 46 the amount.',
  ],
  _test: { init, recall, whole, change, take, nameOf, withName, fits, fromFile, follower, SIZE, PLACE, COMMON, GROUPS, OF },
};

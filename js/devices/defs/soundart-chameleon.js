// Soundart Chameleon with the program Australis 1.21 or Amp-O-Matic 1.0, from their manuals (js/devices/engines.js: one entry, two programs).
// Both programs are encrypted and were not opened. The formats of their dumps are not published, so the editor sends no SysEx at all:
//   - A new program goes to the unit as SysEx. The editor never sends one, and it never offers a reset.
//   - Australis: 105 control changes and 84 polyphonic pressures. "Snapshot" of the unit sends a sound as these messages, so a page can take it.
//   - Amp-O-Matic: control changes on two channels, one for the amp, one for the effects.
// docs/devices/soundart-chameleon.md
import { AUSTRALIS, AUSTRALIS_PLAY, AMP, AMP_PLAY, BANKS, EFFECTS, LOOSE, PAIRS, SIZE, EFX, POLY, SLOTS, TONES, preampSets, range } from './soundart-chameleon-data.js';
import { soundToCommon, soundFromCommon, ampToCommon, ampFromCommon } from './soundart-chameleon-translate.js';

const ID = 'soundart-chameleon', NAME = 'Chameleon', chOf = (ctx) => (ctx?.channel ?? 0) & 15, u8 = (d) => Uint8Array.from(d);
const signed = (v) => (v > 64 ? `+${v - 64}` : String(v - 64)), typed = (t) => { const m = /-?\d+/.exec(String(t).replace('−', '-')); return m ? Number(m[0]) : null; }, inside = (v) => Math.max(0, Math.min(127, v));
const KINDS = {
  level: {}, signed: { format: signed, parse: (t) => { const n = typed(t); return n === null ? null : inside(n + 64); } },
  off: { format: (v) => (v ? String(v) : 'Off'), parse: (t) => (/off/i.test(t) ? 0 : typed(t)) }, free: { format: (v) => (v ? String(v) : 'Free'), parse: (t) => (/free/i.test(t) ? 0 : typed(t)) },
  send: { format: (v) => (v === 0 ? 'Dry' : v > 125 ? 'Wet' : String(v)), parse: (t) => (/dry/i.test(t) ? 0 : /wet/i.test(t) ? 126 : typed(t)) }, step: { input: 'number' },
};
const paramOf = (r) => ({
  key: r.key, label: r.label, group: r.group, section: r.section, offset: r.at, help: r.help || undefined, ...(r.relayout ? { relayout: true } : {}),
  ...(r.kind === 'list' ? { options: r.options, control: 'list' } : { min: 0, max: 127, control: r.kind === 'step' ? 'number' : 'knob', ...KINDS[r.kind ?? 'level'] }),
  ...(r.effect ? { dynamic: (d) => effectView(d, r.effect) } : r.tone > 3 ? { dynamic: (d) => ({ hidden: TONES[d[29]] !== 'Parametric' }) } : r.preamp !== undefined ? { dynamic: (d) => { const label = preampSets(d[17])[r.preamp]; return label ? { label } : { hidden: true }; } } : {}),
});
/** One numbered setting of an effect slot, in the words of the effect that is in it. */
function effectView(d, { sel, types, i }) {
  const type = types[d[sel]], sets = EFFECTS[type]; if (sets === null) return { label: `Param ${i}`, help: LOOSE[type] };
  const s = sets?.[i]; if (!s) return { hidden: true }; const [label, what] = s, help = `Param ${i} of the unit's MIDI table`;
  return what === 'on' ? { label, options: [[0, 'Off'], [1, 'On']], control: 'list', help } : Array.isArray(what) ? { label, options: what.map((t, v) => [v, t]), control: 'list', help } : { label, help: `${what}. ${help}` };
}
const groupsOf = (rows) => { const seen = new Map(); for (const r of rows) seen.set(r.group, r.section); return [...seen].map(([group, section]) => ({ group, section })); };
const chosen = (rows) => new Map(rows.filter((r) => r.kind === 'list').map((r) => [r.at, r.options]));

/** The message of a place in the data, or null: the two channels of Amp-O-Matic must differ. */
const australisMessage = (at, d, ch) => (at < POLY ? [0xb0 | ch, at, d[at]] : [0xa0 | ch, at - POLY, d[at]]);
const ampMessage = (at, d, ch) => (at < EFX ? [0xb0 | ch, at, d[at]] : d[SIZE] === ch ? null : [0xb0 | d[SIZE], at - EFX, d[at]]);
/** Messages of a list of settings: the choices first, so that the numbers after them fall on the right model. */
const all = (rows, d, ch, message) => [...rows].sort((a, b) => (b.kind === 'list') - (a.kind === 'list')).map((r) => message(r.at, d, ch)).filter(Boolean);
/** The page's data after a message of the unit, or null. at: its place; to: the places it sets. */
function take(d, places, lists, v) {
  if (v > 127) return null; let o = null; for (const at of places) { const list = lists.get(at), x = list && !list.some(([n]) => n === v) ? (list.length === 2 && list[1][1] === 'On' ? (v ? list[1][0] : 0) : null) : v; if (x === null || d[at] === x) continue; o ??= u8(d); o[at] = x; } return o;
}

// ------------------------------------------------------------------ Australis
/** Our own start sound: two sawtooth waves through a low-pass filter. */
const SOUND0 = { wave1: 2, wave2: 2, pitch1: 64, pitch2: 64, detune2: 12, pw1: 64, pw2: 64, track1: 1, track2: 1, mix1: 100, mix2: 80, color: 64, transpose: 64, bend: 66, cutoff1: 90, reso1: 20, fenv1: 30, ftrack1: 64, cutoff2: 127, ftrack2: 64, balance: 64, a1: 0, d1: 60, s1: 60, r1: 40, a2: 0, d2: 60, s2: 110, r2: 30, volume: 100, pan: 64, lclock1: 0, lspeed1: 64, lspeed2: 64, lpw1: 64, lpw2: 64, dgain: 64, dvol: 100, cdelay: 40, cdepth: 40, cspeed: 64, pfreq: 64, pdepth: 40, pspeed: 64, etime: 40, efeed: 40, efilter: 64, eping: 64, ilevel: 0, ibal: 64, agate: 64, alen: 15, tempo: 55, unidet: 20 };
const soundInit = () => { const d = new Uint8Array(SIZE); for (const r of AUSTRALIS) d[r.at] = SOUND0[r.key] ?? (r.kind === 'signed' ? 64 : 0); return d; };
const soundLists = chosen(AUSTRALIS), soundAt = new Set(AUSTRALIS.map((r) => r.at));
const initAction = (init) => ({ label: 'Init', title: 'Our own start values. Nothing is sent before you change something or press Send', run: (api) => api.setData(init()) });
const SOUND_TABS = [['osc', 'Oscillators'], ['filter', 'Filters, amp'], ['lfo', 'LFOs'], ['mod', 'Modulation'], ['fx', 'Effects'], ['arp', 'Arpeggiator']].map(([key, label]) => ({ key, label }));
const sound = {
  key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', size: SIZE, cols: 4, needs: 'cc', init: soundInit, params: AUSTRALIS.map(paramOf), layout: groupsOf(AUSTRALIS), sections: SOUND_TABS, name: () => '', category: () => 'none',
  note: 'To get the sound of the unit: hold EDIT for System Mode, then Dump, Snapshot, VALUE UP. Or press Send to give it this page. Store on the unit.',
  sendParam: (p, _v, d, ctx) => [australisMessage(p.offset, d, chOf(ctx))],
  receive: (raw, d, ctx) => { const s = raw[0] & 0xf0; if ((s !== 0xb0 && s !== 0xa0) || (raw[0] & 15) !== chOf(ctx)) return null; const at = raw[1] + (s === 0xa0 ? POLY : 0), places = PAIRS[at] ?? (soundAt.has(at) ? [at] : null); return places && take(d, places, soundLists, raw[2]); },
  sendAll: { label: 'Send', title: 'All settings of this page. Nothing is stored', memory: false, build: (d, ctx) => all(AUSTRALIS, d, chOf(ctx), australisMessage) }, toSyx: null,
  toCommon: soundToCommon, fromCommon: (c) => soundFromCommon(c, soundInit), actions: [initAction(soundInit)],
};

// ------------------------------------------------------------------ Amp-O-Matic
const AMP0 = { insel: 2, inlevel: 100, thresh: 30, pre: 1, pre0: 80, pre1: 50, eq: 1, eq0: 64, eq1: 64, eq2: 64, eq3: 64, eq4: 64, eq5: 64, eq6: 64, eq7: 64, eq8: 64, eq9: 64, eq10: 64, eq11: 64, power: 1, speaker: 1, master: 100, mixl: 64, mixr: 64, mixlink: 1 };
const CHANNEL = { key: 'efx', label: 'EFX MIDI Channel', group: 'Channel of the effects', section: 'pedals', offset: SIZE, options: range(16).map((i) => [i, String(i + 1)]), control: 'list', noRandom: true, generator: false, help: 'As in the System menu of the unit. It must not be the channel of the amp' };
const ampInit = () => { const d = new Uint8Array(SIZE + 1); d[SIZE] = 1; for (const r of AMP) { const own = /\.(inlevel|l|r)$/.test(r.key) ? 100 : /\.(wet|p\d+)$/.test(r.key) ? 64 : 0; d[r.at] = AMP0[r.key] ?? own; } for (const [k] of SLOTS) for (const i of range(15)) { const at = AMP.find((r) => r.key === `${k}.p${i}`).at; d[at] = 0; } return d; };
const ampLists = chosen(AMP), ampAt = new Set(AMP.map((r) => r.at)), clash = (d, ctx) => d[SIZE] === chOf(ctx);
const slotNote = (sel, types) => (d) => LOOSE[types[d[EFX + sel]]] ?? '';
const amp = {
  key: 'amp', page: 'Preset', icon: '◆', label: 'Preset', size: SIZE + 1, cols: 4, needs: 'cc', init: ampInit, params: [...AMP.map(paramOf), CHANNEL], layout: [...groupsOf(AMP).filter((g) => g.section === 'amp'), { group: CHANNEL.group, section: 'pedals' }, ...groupsOf(AMP).filter((g) => g.section !== 'amp')],
  sections: [{ key: 'amp', label: 'Amp' }, { key: 'pedals', label: 'Pedals' }, { key: 'fx', label: 'Effects after the amp' }], name: () => '', category: () => 'none',
  note: 'Press Send first: the editor cannot read the preset of the unit. Then each change is heard. Store on the unit.',
  groupInfo: { [CHANNEL.group]: { note: 'Set the same number on the unit. With the channel of the amp here, the editor does not send the effects.' }, ...Object.fromEntries(SLOTS.map(([, name, types, , sel]) => [name, { note: slotNote(sel, types) }])) },
  sendParam: (p, _v, d, ctx) => (p.offset === SIZE ? [] : [ampMessage(p.offset, d, chOf(ctx))].filter(Boolean)),
  receive: (raw, d, ctx) => { if ((raw[0] & 0xf0) !== 0xb0) return null; const c = raw[0] & 15, at = c === chOf(ctx) ? raw[1] : c === d[SIZE] ? raw[1] + EFX : -1; return ampAt.has(at) ? take(d, [at], ampLists, raw[2]) : null; },
  sendAll: { label: 'Send', title: 'All settings of this page. Nothing is stored', memory: false, build: (d, ctx) => all(AMP, d, chOf(ctx), ampMessage) }, toSyx: null,
  toCommon: ampToCommon, fromCommon: (c) => ampFromCommon(c, ampInit), actions: [initAction(ampInit)],
};

// ------------------------------------------------------------------ programs, pedals
function playPage(rows, banks) {
  const at = { program: SIZE, bank: SIZE + 1 }, group = 'Preset', lists = chosen(rows), places = new Set(rows.map((r) => r.at)), extra = { group, section: 'play', control: 'list', noRandom: true };
  const program = (d, ch) => (d[at.program] ? [...(banks ? [[0xb0 | ch, 0, banks[d[at.bank]][0]]] : []), [0xc0 | ch, d[at.program] - 1]] : []);
  const own = [...(banks ? [{ ...extra, key: 'bank', label: 'Bank', offset: at.bank, options: banks.map(([, t], i) => [i, t]), send: (_v, ctx, d) => program(d, chOf(ctx)), help: 'Multi: the unit changes to Multi Preset Mode' }] : []), { ...extra, key: 'program', label: 'Program', offset: at.program, options: [[0, '-'], ...range(128).map((i) => [i + 1, String(i + 1).padStart(3, '0')])], send: (_v, ctx, d) => program(d, chOf(ctx)), help: 'What you changed on the unit and did not store is lost' }];
  const init = () => { const d = new Uint8Array(SIZE + 2); for (const [k, v] of [[7, 100], [10, 64], [11, 127]]) if (places.has(k)) d[k] = v; return d; };
  return {
    key: 'play', page: 'Play', icon: '♬', label: 'Play', size: SIZE + 2, cols: 4, needs: 'cc', init, params: [...own, ...rows.map((r) => paramOf({ group: 'Controllers', section: 'play', ...r }))], layout: [{ group }, { group: 'Controllers' }], sections: [{ key: 'play', label: 'Play' }], name: () => '', mainlib: false, generator: false,
    note: 'After a change of the program, the other page does not show the new preset.',
    sendParam: (p, _v, d, ctx) => (places.has(p.offset) ? [[0xb0 | chOf(ctx), p.offset, d[p.offset]]] : []),
    receive: (raw, d, ctx) => {
      if ((raw[0] & 15) !== chOf(ctx)) return null; const s = raw[0] & 0xf0, set = (o, v) => { if (d[o] === v) return null; const n = u8(d); n[o] = v; return n; };
      if (s === 0xc0) return set(at.program, raw[1] + 1); if (s !== 0xb0) return null; if (banks && (raw[1] === 0 || raw[1] === 32)) { const i = banks.findIndex(([n]) => n === raw[2]); return i < 0 ? null : set(at.bank, i); }
      return places.has(raw[1]) ? take(d, [raw[1]], lists, raw[2]) : null;
    },
    toSyx: null, ...(banks ? { actions: [{ label: 'Notes off', title: 'Ends all notes', run: (api) => api.send([64, 123].map((c) => [0xb0 | chOf(api.ctx), c, 0])) }] } : {}),
  };
}

// ------------------------------------------------------------------ the definition
const AUSTRALIS_OBJECTS = [sound, playPage(AUSTRALIS_PLAY, BANKS)], AMP_OBJECTS = [amp, playPage(AMP_PLAY, null)];
function describer(rows, what) { const names = new Map(rows.map((r) => [r.at, r])); return (raw) => { const s = raw?.[0] & 0xf0; if (s !== 0xb0 && !(what === 'Australis' && s === 0xa0)) return null; const r = names.get(raw[1] + (s === 0xa0 ? POLY : 0)); return r ? `${what} ${r.group ? `${r.group} ` : ''}${r.label}: ${r.options?.find(([v]) => v === raw[2])?.[1] ?? raw[2]}` : null; }; }
/** The demo unit: it takes the messages of the manual and answers nothing. */
const simulator = (objects) => (o = {}) => { const ctx = { channel: o.channel ?? 0 }, st = { data: Object.fromEntries(objects.map((x) => [x.key, x.init()])), sysex: 0 }; return { state: st, handle(b) { if (b[0] === 0xf0) st.sysex++; for (const x of objects) st.data[x.key] = x.receive(b, st.data[x.key], ctx) ?? st.data[x.key]; return []; } }; };
const can = ['cc', 'notes', 'pc', 'bend', 'touch', 'poly', 'pressure'], setup = (name, value, where, need, more = {}) => ({ name, value, where, need, ...more });
const base = {
  fromDocs: true, sysex: null, noSysex: true, identity: false, sds: false, deviceId: false, minGap: 2, isOwn: () => false, recognise: () => false,
  link: () => ({ key: 'midi', label: 'MIDI IN and OUT', short: 'MIDI', can, note: 'The unit takes and sends its settings as channel messages.' }), linkNeeds: { sysex: 'the format of its System Exclusive, which is not published', reply: 'messages that ask for its memories: the manuals have none' },
};
const australis = {
  ...base, objects: AUSTRALIS_OBJECTS, simulate: simulator(AUSTRALIS_OBJECTS), describe: describer(AUSTRALIS, 'Australis'),
  unitSetup: [
    setup('Global Chan', 'The channel chosen here', 'Hold EDIT, then MIDI', 'everything here.', { required: true }), setup('Rx CtlChg', 'ON', 'Hold EDIT, then MIDI', 'every setting that the editor sends.', { required: true }),
    setup('Tx CtlChg', 'ON', 'Hold EDIT, then MIDI', 'the page to follow the unit.'), setup('Rx PrgChg', 'ON', 'Hold EDIT, then MIDI', 'program changes.'),
  ],
  coverage: 'For the unit with Australis or with Amp-O-Matic: choose the one that is in it. Australis: every setting of the MIDI tables live, both ways. Amp-O-Matic: every control change of the amp and the effects. From the manuals, not checked on hardware. Storing and dumps are done on the unit.',
  midiNotes: [
    'Continuous settings are control changes. The rest are polyphonic pressure messages: the note number is the setting.', 'Multi: a sound page edits the part that has the channel chosen here.',
    'Not by MIDI: names, storing, what the knobs, the wheel and the pedals move, the settings of a Multi, arpeggiator patterns. The dumps of the unit are SysEx in a format that is not published.', 'The editor never sends a program (soundskin) to the unit and has no reset.',
  ],
};
const ampomatic = {
  ...base, objects: AMP_OBJECTS, simulate: simulator(AMP_OBJECTS), describe: describer(AMP, 'Amp-O-Matic'), coverage: australis.coverage,
  unitSetup: [
    setup('Amp MIDI Channel', 'The channel chosen here', 'Hold EDIT for the System menu', 'the amp and program changes.', { required: true }), setup('EFX MIDI Channel', 'Another channel, as on the Pedals tab', 'Hold EDIT for the System menu', 'pedals and effects.', { required: true }),
    setup('Rx CtlChg', 'On', 'Hold EDIT for the System menu', 'every setting that the editor sends.', { required: true }), setup('Tx CtlChg', 'On', 'Hold EDIT for the System menu', 'the page to follow the unit.'), setup('Rx PrgChg', 'On', 'Hold EDIT for the System menu', 'program changes.'),
  ],
  midiNotes: [
    'The amp is on one MIDI channel, the pedals and effects on another one.', 'The manual numbers the settings of an effect but does not name them. The names here follow the order of its tables; Delay and Pitch shifter stay numbered.',
    'Not by MIDI: names, storing, Fx Routing (set it to Expert on the unit to use InSel), what the knobs move. The dumps of the unit are SysEx in a format that is not published.', 'The editor never sends a program (soundskin) to the unit and has no reset.',
  ],
};
// No message tells which program the unit runs, so nothing is asked.
const def = { id: ID, name: NAME, engines: { find: async () => null }, ...australis, _test: { australis, ampomatic, soundInit, ampInit, AMP_OBJECTS, AUSTRALIS_OBJECTS } };
/** Which program the unit runs: chosen in the sidebar (js/devices/engines.js). The unit gives no message that tells it. */
def.variant = (s) => (s?.engine === 'amp' ? { ...def, ...ampomatic } : def);
export default def;

// Roland TD-6 (2001): V-Drums module, 11 inputs. 99 kits, the triggers and the setup, over its own messages. Built from its owner's manual alone
// (roland-td6-model.js, docs/devices/roland-td-6.md); nothing ran in an emulator or on hardware. Shared with the TD-10 and TD-5: roland-td-early.js.
import * as P from './roland-td6-model.js';
import { tdEditor, soundTable, upTo } from './roland-td-early.js';
import { tdTranslate } from './roland-td-early-translate.js';
import { clamp } from './translate-helpers.js';

const { M, I, PADS, SOUNDS, AT, OFF } = P, dev = (ctx) => (ctx?.deviceId ?? 0x10) & 31, NO_CURVE = { envelope: false };
const U = tdEditor({ M, dev, named: { kit: P.name.get }, WHERE: { kit: (n) => `Kit ${n + 1}` } });
const { stateOf } = U;
/** The channel of the drum kit: from the setup once it was read; null when it is OFF. */
const drums = (ctx) => { const s = stateOf(ctx).setup, c = s ? s[AT[6] + 5] : 9; return c < 16 ? c : null; };

const midi = (v) => clamp(v * 127, 0, 127), padPan = (i) => P.padAt(SOUNDS[i].pad) + 0x26, at = (label) => SOUNDS.findIndex((s) => s.label === label);
const T = tdTranslate({
  id: 'roland-td-6', what: 'kit', size: M.objects.kit.size, first: P.firstKit, names: I.names, forNote: P.forNote, nameOf: P.name.get, setName: P.name.put,
  places: SOUNDS.map((s) => ({ label: s.label, note: (d) => d[s.at + 0x0e] })), byNote: { ...Object.fromEntries(SOUNDS.map((s, i) => [s.note, i])), 35: at('KICK'), 37: at('SNARE RIM'), 42: at('HI-HAT'), 43: at('TOM 3'), 47: at('TOM 2'), 59: at('RIDE RIM') },
  spare: ['AUX', 'TOM 4', 'SNARE RIM', 'TOM 1 RIM', 'CRASH 1 RIM', 'CRASH 2 RIM', 'RIDE RIM', 'HI-HAT RIM'].map(at),
  get: (d, i) => { const o = SOUNDS[i].at, n = P.wide(d, o), pan = d[padPan(i)]; return { inst: n >= OFF ? null : n, level: d[o + 0x10] / 127, pan: pan <= 30 ? (pan - 15) / 15 : 0, send: d[o + 0x11] / 127 }; },
  set: (d, i, x) => {
    const o = SOUNDS[i].at; P.putWide(d, o, x.inst); d[o + 0x0e] = x.note;
    if (x.level !== undefined) d[o + 0x10] = midi(x.level);
    if (x.pan !== undefined) d[padPan(i)] = clamp(15 + x.pan * 15, 0, 30);
    if (x.send !== undefined) d[o + 0x11] = midi(x.send);
  },
  off: (d, i) => P.putWide(d, SOUNDS[i].at, OFF), reverb: (d) => (d[0x10] ? d[9] / 127 : null),
});
const kit = U.memoryObject('kit', {
  label: 'Drum kits', slotLabel: (_b, i) => String(i + 1), ...U.nameSlots('kit', P.NAME), recall: (_b, i, ctx) => { const ch = drums(ctx); return ch === null ? [] : [0xc0 | ch, i]; },
  note: () => 'Edit reads a kit. The TD-6 has no edit buffer: changes go into that kit at once.',
}, {
  page: 'Drum kit', icon: '▦', label: 'Drum kit', cols: 3, init: P.firstKit, params: P.KIT_PARAMS, name: (d) => P.name.get(d) || '(no name)', nameField: U.nameField('kit', P.NAME),
  sections: [{ key: 'pads', label: 'Instruments' }, { key: 'kit', label: 'Kit' }, ...PADS.map((label, i) => ({ key: `p${i}`, label }))],
  kit: soundTable(SOUNDS, (d, s) => I.name(P.wide(d, s.at)), [['group', 'Group'], ['0', 'Instrument'], ['16', 'Level'], ['38', 'Pan'], ['4', 'Pitch'], ['8', 'Decay'], ['17', 'Ambience'], ['14', 'Note']], P.soundParam),
  groupInfo: { Ambience: { note: 'The room around the kit.' }, Equalizer: { eq: false }, ...Object.fromEntries(PADS.flatMap((n, p) => [[P.sideGroup(p, 0), NO_CURVE], [P.sideGroup(p, 1), NO_CURVE], [`${n} pad`, { note: 'For the whole pad.' }]])) },
  category: () => 'none', patchKinds: ['rhythm'], toCommon: T.toCommon, fromCommon: T.fromCommon,
});
const trig = U.setupObject({ page: 'Triggers', icon: '◎', label: 'Triggers', init: P.firstTrig, params: P.TRIG_PARAMS, sections: [{ key: 't', label: 'Inputs' }], note: 'How the pads are read. Choose the trigger type of each input first. Changes go to the TD-6 at once.' }, 'trig');
const setup = U.setupObject({ page: 'Setup', icon: '⚙', label: 'Setup', init: P.firstSetup, params: P.SETUP_PARAMS, sections: [{ key: 'play', label: 'Playing' }, { key: 'midi', label: 'MIDI' }], note: 'One for the whole TD-6. Changes go into it at once.' });

// ---------------------------------------------------------------- the user songs, dumps
const SONG = 0x10, isEnd = (b) => b[0] >= SONG && b[0] <= SONG + 1 && b[1] === 0x7f && b[2] === 0x7f && b[3] === 0x7f, body = (m) => M.bodyOf(Uint8Array.from(m?.raw ?? m ?? []));
const lib = U.library({ label: 'user songs', test: (b) => b[0] === SONG || b[0] === SONG + 1, end: isEnd });
const parts = ['setup', 'trig'], of = (raw) => M.parse(Uint8Array.from(raw))?.key;
const setupAll = { label: 'Setup and triggers', bytes: (ctx) => M.bulkRequest(dev(ctx), 'setupAll', 0), accept: (raw) => parts.includes(of(raw)), expect: (l) => { const all = M.gather(l); return parts.every((key) => all.get(`${key} 0`)?.whole); }, timeout: 4000, quiet: 1500, gap: 100, seconds: 3 };
const kits = { label: 'All kits', bytes: (ctx) => M.bulkRequest(dev(ctx), 'kit', 127), accept: (raw) => of(raw) === 'kit', expect: (l) => { const all = M.gather(l); return upTo(P.KITS).every((n) => all.get(`kit ${n}`)?.whole); }, timeout: 4000, quiet: 1500, gap: 100, seconds: 70 };
const songs = { label: 'User songs 151-250', bytes: (ctx) => M.message(dev(ctx), 0x11, [SONG, 0, 0, 0, 0, 0, 0, 0]), accept: (raw) => [SONG, SONG + 1].includes(body(raw)?.[0]), expect: (l) => { const b = body(l.at(-1)); return !!b && isEnd(b); }, timeout: 5000, quiet: 3000, gap: 100, seconds: 60 };
const requests = [setupAll, kits, songs];

// ---------------------------------------------------------------- demo mode
export function simulate() {
  const own = { kit: [], trig: [P.firstTrig()], setup: [P.firstSetup()] };
  for (let i = 0; i < P.KITS; i++) {
    const d = P.name.put(P.firstKit(), `Demo ${i + 1}`), put = (label, first, n) => P.soundParam(at(label), '0').set(d, first + ((i * 7) % n));
    put('KICK', 0, 90); put('SNARE', 129, 106); put('TOM 1', 324, 160); put('HI-HAT', 560, 38); put('CRASH 1', 598, 36); put('RIDE', 634, 45); own.kit.push(d);
  }
  return U.simulator({
    own, device: 0x10, identity: [0x41, 0x3f, 0x01, 0, 0, 0, 2, 0, 0],
    answer: ([a, n, x, y]) => {
      const all = (key) => upTo(own[key].length).flatMap((i) => M.messages(key, i, own[key][i], 0x10).map((m) => { const b = m.slice(M.HEAD + 1, -2); b[0] += 0x40; return M.message(0x10, 0x12, b); }));
      if (x || y) return [];
      return a === 0x41 && n === 0x7f ? all('kit') : n ? [] : a === 0x40 ? [...all('trig'), ...all('setup')] : a === SONG ? [M.message(0x10, 0x12, [SONG, 1, 0, 0, 0]), M.message(0x10, 0x12, [SONG + 1, 0x7f, 0x7f, 0x7f, 0])] : [];
    },
    short: (b, st) => { const s = own.setup[0]; if (b[0] >> 4 === 12 && s[AT[7]] && (b[0] & 15) === s[AT[6] + 5] && b[1] < P.KITS) st.kit = b[1]; },
  });
}

export const def = {
  simulate, fromDocs: true,
  coverage: 'Edits the TD-6\'s 99 kits, its triggers and its setup as you change them. Built from its manual, not checked on a unit. User songs are only saved and sent back.',
  sysex: { manufacturer: [0x41], model: M.model, deviceIdDefault: 0x10 }, defaultChannel: 9, identity: { family: [0x3f, 0x01] },
  gapAfter: (raw) => (!M.isOwn(raw) || M.isRequest(raw) ? 0 : 45),
  unitSetup: [
    { name: 'Device ID', value: '17', where: 'SHIFT + EDIT (SETUP), MIDI COMMON', need: 'reading and storing.', required: true, more: 'Another number works too: set it on the Connect page, counted from 0 (17 is 16).' },
    { name: 'Rx PC Sw', value: 'ON', where: 'SHIFT + EDIT (SETUP), MIDI COMMON', need: 'Play: choosing a kit from the editor.', more: 'The drum kit needs a channel. It is read with the setup; until then the editor uses 10.' },
    { name: 'GM Mode', value: 'OFF', where: 'SHIFT + EDIT (SETUP), MIDI COMMON', need: 'playing the kits over MIDI.', more: 'It is OFF after switching on.' },
  ],
  ...lib, requests, fullDump: requests, objects: [kit, trig, setup],
  midiNotes: [
    'Each pad sends and is played by its own note, set in the kit, on the channel of the drum kit.',
    'Program changes 1-99 on that channel select a kit; on the channel of the percussion part 1-10 a percussion set. Those sets cannot be read or changed.',
    'Part 1-4 play the backing instruments.',
    'The TD-6 has no edit buffer: what is changed here is changed in its memory.',
  ],
};
export default def;
export const _test = { U, drums };

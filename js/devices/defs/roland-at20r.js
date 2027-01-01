// Roland Atelier AT-20R and AT-30R organs (1999), built from their MIDI Implementation and Owner's Manuals, not from a program and not checked on an
// organ: docs/devices/roland-at20r.md. Two sound sources, both send only:
//   GS (model 42): the pages of roland-kr17.js without an insertion effect, as on the HP-555G
//   the keyboards (model 62), with MIDI IN Mode 2: the page of roland-atelier-keys.js with the settings that these organs have
import { wholeTranslator } from './roland-air-control.js';
import { krPiano } from './roland-kr17.js';
import { atelierKeys } from './roland-atelier-keys.js';
import { KITS } from './roland-kr375.js';
import { AT_ALL, DRUM_SETS, TONES, VOICES } from './roland-at20r-data.js';

/** Settings of the shared page that these organs have, by address. The Symphonic layers are in the AT-30R only. */
const PARTS = { 0: [3, 4], 0x10: [0, 3, 4], 0x20: [1, 3, 4], 0x30: [1, 2] };
const has = ([a, b, c], big) => (a === 0 ? c <= 3 || (c >= 0x20 && c <= 0x28) : a === 1 && (PARTS[b]?.includes(c) ?? ([1, 3, 0x11, 0x13, 0x21, 0x31, 0x41, ...(big ? [2, 0x12] : [])].includes(b) && c < 8)));
/** Starting values as the document prints them, where the shared page starts with others. */
const FIRST = { revType: 4, rotary: 1, rotaryFast: 1, uSustainLength: 2, lSustainLength: 1, pSustainLength: 1, pSustain: 1 };

export function atelierR({ id, name, big }) {
  const voices = Object.fromEntries(Object.entries(VOICES).map(([kind, rows]) => [kind, rows.filter((r) => big || !r[3])]));
  const adapt = (settings) => [
    ...settings.filter((f) => has(f[6].at, big)).map(([key, label, group, what, first, help, more]) => [key, label, group, what, FIRST[key] ?? (/Reverb$/.test(key) ? 64 : first), /Voice$/.test(key) ? '' : help, more]),
    ['pHold', 'Pedal bass hold', 'Pedalboard', { options: [[0, 'Off'], [1, 'On']], control: 'switch' }, 0, 'A pedal note sounds until the next one.', { at: [1, 0x20, 0], section: 'pedal' }],
  ];
  const KEYS = atelierKeys({ name, small: true, lists: { voices, drums: DRUM_SETS, perc: [] }, adapt, variation: false }), page = KEYS.page;
  Object.assign(page, wholeTranslator('roland-atelier-r', 'program', () => KEYS.T.init(), ''));
  page.sections = page.sections.filter((s) => s.key !== 'organ');

  const GS = krPiano({ id, name, effects: null, tones: TONES, models: [[5, 3]], voices: 64, allTones: AT_ALL, kits: KITS, remainOnly: true, coverage: '' }), base = GS.def;
  const own = (raw) => !!KEYS.is(raw), revision = big ? 1 : 0;
  /** MODE 1: family 42 00, number 05 03; MODE 2: family 62 00, number 00 00; then 00 the AT-20R, 01 the AT-30R. */
  const isUnit = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 2 && raw[5] === 0x41 && !raw[7] && ((raw[6] === 0x42 && raw[8] === 5 && raw[9] === 3) || (raw[6] === 0x62 && !raw[8] && !raw[9])) && raw[10] === revision;
  function simulate() {
    const u = base.simulate(), state = { ...u.state, keys: KEYS.T.init() };
    return {
      state,
      handle(b) {
        if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x42, 0, 5, 3, revision, 1, 0, 0, 0xf7])];
        const k = KEYS.is(b); if (k) { KEYS.take(state.keys, k); return null; }
        return u.handle(b);
      },
    };
  }
  const def = {
    ...base, objects: [...base.objects, page], simulate, identity: isUnit, fromDocs: true, minGap: 50,
    coverage: `Edits both sound sources of the ${name}: 16 GS parts, both drum maps, reverb and chorus, and the voices and settings of the keyboards (page Keyboards). The organ cannot send any of it. Not covered: registrations, rhythms and songs, which have no messages. Built from its manuals, not checked on an organ.`,
    unitSetup: [
      { name: 'Computer switch', value: 'MIDI', where: 'On the bottom of the organ. Move it only while the organ is off.', need: 'the MIDI connectors.', required: true },
      { name: 'MIDI IN Mode', value: 'MODE 1 or MODE 2', where: 'Utility button, MIDI IN Mode', need: 'the GS pages (MODE 1) or the page Keyboards (MODE 2).', required: true, more: 'MODE 1: all channels play GS parts. MODE 2: 9 plays the drums, 12 Lower, 13 Upper, 14 Pedal, 16 Solo; 1 to 8 and 10 GS.' },
    ],
    recognise: (raw) => base.recognise(raw) || own(raw), isOwn: (raw) => base.isOwn(raw) || own(raw), describe: (raw) => KEYS.describe(raw) ?? base.describe(raw),
    libraryItems(msgs) {
      const mine = msgs.filter(own), data = mine.length ? KEYS.fromMessages(mine) : null;
      return [...base.libraryItems(msgs.filter((m) => !own(m))), ...(data ? [{ key: 'keys', label: 'Keyboards', name: '', object: 'keys', data, msgs: mine }] : [])];
    },
    midiNotes: ['The voices of the keyboards change by System Exclusive only, not by program changes.', 'The button All tones has every GS tone and drum set. Tones with * need Receive bank LSB On in their part.'],
  };
  return { def, _test: { ...GS._test, KEYS } };
}
const AT20R = atelierR({ id: 'roland-at20r', name: 'AT-20R', big: false });
export const _test = AT20R._test;
export default AT20R.def;

// Roland EM-20 Creative Keyboard (1999), from its MIDI Implementation and manual: roland-e96-common.js, docs/devices/roland-em20.md. The EM-30 and
// EM-50 (roland-em30.js, roland-em50.js) have the same sounds with other styles and take part switches with their NRPN filter on.
import { intelligentSynth } from './roland-e96-common.js';
import { EM20_STYLES, KITS, MAP_TONES, TONES } from './roland-em20-data.js';

const K = 'Keyboard parts', S = 'Style parts', G = 'Groups';
/** Label, group, second number of NRPN 4Fh. */
export const SWITCHES = [['Upper 1', K, 0x10], ['Upper 2', K, 0x13], ['Lower', K, 0x11], ['Man. Bass', K, 0x12], ['Man. Drums', K, 0x14],
  ['Acc. Drums', S, 0x1a], ['Acc. Bass', S, 0x1b], ...[0x1c, 0x1d, 0x1e, 0x1f, 0x18, 0x19].map((n, i) => [`Acc. ${i + 1}`, S, n]), ['Accompaniment', G, 0x20], ['Upper', G, 0x21], ['Bass', G, 0x23], ['Drums', G, 0x24]];
const LIST = MAP_TONES.map(([pc, msb, lsb, name], i) => ({ value: String(i), label: `${String(pc + 1).padStart(3, '0')} ${name}`, msb, lsb, pc }));
const MORE_TONES = {
  label: 'SC-88 tones', title: 'Select one of the tones that only a MIDI channel can call', sends: true,
  run: async (api) => {
    const r = await api.form('Select a tone', [
      { key: 'ch', label: 'MIDI channel', type: 'select', value: '3', options: Array.from({ length: 16 }, (_, c) => ({ value: String(c), label: String(c + 1) })) },
      { key: 'tone', label: 'Tone', type: 'select', value: '0', options: LIST.map(({ value, label }) => ({ value, label })) },
    ], 'Send', 'Goes out as CC 0, CC 32 and a program change. The Tone list of this page does not have these tones, so it stays as it is.');
    const t = r && LIST[Number(r.tone)]; if (!t) return false; const ch = Number(r.ch);
    api.send([[0xb0 | ch, 0, t.msb], [0xb0 | ch, 32, t.lsb], [0xc0 | ch, t.pc]]); return true;
  },
};
export const creativeKeyboard = ({ id, name, others, styles, unitSetup, notCovered }) => intelligentSynth({
  id, name, sameAs: others, tones: TONES, kits: KITS, styles, switches: SWITCHES, basic: 12, actions: [MORE_TONES], options: { voices: 24, receiveBank: true, receiveBankLsb: true },
  coverage: `Edits the GS sound module of the ${name}: 16 parts, both drum maps, reverb, chorus and master settings. Chooses styles and their sections, and switches the parts of the arranger. Not covered: ${notCovered}. Made from the manuals, not checked on a unit.`,
  unitSetup,
  midiNotes: ['Parts of the arranger: 1 Acc. 1, 2 Acc. Bass, 3 Acc. 2, 4 Upper 1, 5 Acc. 3, 6 Upper 2, 7 Acc. 4, 8 Acc. 5, 9 Acc. 6, 10 Acc. Drums, 11 Lower, 12 Man. Bass, 16 Man. Drums.',
    'The manual does not print the values of the drum sets: read the drum maps before you change one.'],
});
export default creativeKeyboard({
  id: 'roland-em20', name: 'EM-20', others: ['roland-em30', 'roland-em50'], styles: EM20_STYLES, notCovered: 'user programs and the song of the recorder, which do not go over MIDI',
  unitSetup: [{ name: 'Local', value: 'On', where: 'Hold [METRONOME] and use TEMPO [-] / [+]', need: 'its own keys and recorder to play its sounds.', more: 'All parts always receive MIDI. The unit returns to On when you switch it off.' }],
});

// Yamaha Electone EL-57, from its manual (docs/devices/yamaha-electone.md). The factory: yamaha-electone.js.
import { ON, range } from './live-rows.js';
import { TEMPO, button, electone, event } from './yamaha-electone.js';

const LEVEL = { def: 100 }, SECTIONS = [['Upper', 2, 14], ['Lower', 3, 14], ['Lead', 6, 5], ['Pedal', 7, 5]];
export default electone({
  id: 'yamaha-electone-el-57', name: 'Electone EL-57', modelId: 0x3d, tempo: [0x7f],
  objects: [{ key: 'panel', page: 'Panel', icon: '▣', label: 'Panel', rows: [
    ...SECTIONS.flatMap(([l, cc, n]) => [event(`voice${cc}`, 'Voices', `${l} Voice Button`, cc, button(n)), event(`volume${cc}`, 'Voices', `${l} Volume`, 0x10 + cc, LEVEL, 'turned')]), event('leadLower', 'Voices', 'Lead To Lower', 0x36, ON), event('pedalLower', 'Voices', 'Pedal To Lower', 0x37, ON),
    TEMPO('Rhythm'), event('rhythm', 'Rhythm', 'Rhythm Button', 0x0b, button(12)), event('rhythmVolume', 'Rhythm', 'Rhythm Volume', 0x1a, LEVEL, 'turned'), ...range(4).map((i) => event(`seq${i}`, 'Rhythm', `Sequence ${i + 1}`, 0x61 + i, ON)), event('kbpLower', 'Rhythm', 'Lower Percussion', 0x5b, ON), event('kbpPedal', 'Rhythm', 'Pedal Percussion', 0x5c, ON),
    event('reverb', 'Effects', 'Reverb', 0x1b, LEVEL, 'turned'), event('tremolo', 'Effects', 'Tremolo', 0x60, { options: [[0, 'Chorus'], [1, 'Tremolo']], on: 1 }), ...['Upper', 'Lower', 'Pedal'].map((l, i) => event(`sustain${i}`, 'Effects', `${l} Sustain`, 0x50 + i, ON)), event('disable', 'Effects', 'Disable', 0x5f, { ...ON, help: 'On: a new registration leaves the rhythm as it is' }),
  ] }],
  dumps: [[0x11, 'Registrations'], [0x12, 'Rhythm sequences'], [0x14, 'User patterns 1'], [0x15, 'User patterns 2'], [0x16, 'User voices']],
  coverage: 'Works the panel of the EL-57 over MIDI (voice and rhythm buttons, volumes, sustain, sequences, tempo) and follows it. Backs up its memories as whole dumps. MIDI cannot ask for the settings.',
  unitSetup: [{ name: 'SYNC.', value: 'INT.', where: 'EXP. PITCH/MIDI, MIDI CONTROL page', need: 'the tempo of this editor.' }, { name: 'EXP.', value: 'AUTO', where: 'EXP. PITCH/MIDI, MIDI CONTROL page', need: 'the expression pedal of the unit.' }],
  midiNotes: ['Program changes 1 to 16 on channel 16 choose the registration.', 'Sending a dump back is not checked on a unit: it can replace all memories of its kind.', 'A registration that you choose on the unit makes the values unknown again.'],
});

// Yamaha SY22 (vector synthesizer, 1990), the unit before the SY35. Its own program is not here. Its form of a voice and of the memory is what the SY35
// and the TG33 take: the TG33's program (1990) has a reader for it, which was run (tests/yamaha-sy22.test.js). The waves are the TG33's, as the
// SY22's manual lists them. Limits and texts are the SY35's. docs/devices/yamaha-sy22.md.
import * as SY35 from './yamaha-sy35-fw.js';
import { AWM_WAVES, FM_WAVES, WAVE_AWM, WAVE_FM, PRESET_AWM, PRESET_FM } from './yamaha-tg33-fw.js';
import { vectorSynth } from './yamaha-sy35-family.js';

const list = (s) => s.split('|');
// what a wave loads, from the TG33: an element lies there as in this unit
const rows = (table, keys) => table.map((r) => keys.map((k) => (r[k] ?? 0).toString(16).padStart(2, '0')).join('')).join('');
const envelope = (at) => Array.from({ length: 9 }, (_, i) => at + i);
const F = { ...SY35, AWM_WAVES, FM_WAVES, WAVE_AWM: rows(WAVE_AWM, SY35.AWM_KEYS), WAVE_FM: rows(WAVE_FM, SY35.FM_KEYS), PRESET_AWM: rows(PRESET_AWM, envelope(11)), PRESET_FM: rows(PRESET_FM, envelope(25)) };

const unit = vectorSynth({
  F, U: 'SY22', id: 'yamaha-sy22', own: false,
  names: {
    voices: list('Genesis|DXlegend|Full Str|Dist Gtr|Itopia|PowerBrs|RainNite|Nostromo|Matrix22|Arpegi8|SadAngel|DynaPad|IceField|Nautilus|VectaSeq|Thriller|Piano|PinPiano|Elekroad|MalletEP|Clavi|ThinClav|RokOrgan|JazOrgan|PipeOrgn|Trumpet|Trombone|Fr Horn|BrasSect|Fanfare|FatBrass|Flute|Oboe|Sax|12String|Mute Gtr|WoodBass|PlukBass|FunkBass|SlapBass|Fretless|Syn Bass|Strings|Chamber|Syn Str|BoyChoir|Marimba|Bell Wah|Inca|Voyager|Crystals|VCO Sync|VCO Lead|MiniLead|Groover|Digicord|SuperPad|Prophecy|Industry|Evolver|VectaEko|Zombie|Rap Perc|Dr.Kit'),
    multis: list('Orchstra|SuperBrs|StrPiano|MonoLead|PinPad|SyncPad|PanPad|Haunted|FltCncrt|Wb/Piano|Fb/E.Pno|RytmSect|<Pop>|<Rock>|<Jazz>|<Demo>'),
  },
  coverage: 'Edits voices live (AWM and FM elements, common settings, the two vectors) and multis (MIDI channels page); reads and stores the internal ones. Built from its manual and the programs of the SY35 and TG33; not checked on an SY22.',
  empty: 'The SY22 sent an empty voice. Send it from the unit: Edit/Utility key, MIDI, 1 VOICE TRANSMIT.',
  more: {
    fromDocs: true,
    midiNotes: [
      'If the SY22 does not answer a request, send from the unit: Edit/Utility key, MIDI, 1 VOICE TRANSMIT or ALL V/M TRANSMIT.',
      '1 VOICE TRANSMIT also sends preset and card voices: they open on the Voice page.',
      'Program changes 1-64 select voices, 65-80 multis (PROG.CHANGE common), in the memory selected on the unit.',
    ],
  },
});
export const { VOICE, MULTI, initVoice, initMulti, _test } = unit;
export default unit.def;

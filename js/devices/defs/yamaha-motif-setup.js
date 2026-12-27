// Yamaha Motif ES line: the fields of a song's setup (700h bytes) and a pattern's (D00h) in its files, and of the mixer behind it (700h): the output
// of each track and the mixing, which is the object of the live Mixing page byte for byte. The setup is the RS7000's (yamaha-rs7000-setup.js);
// what that unit has and the Motif ES does not use is left out here and kept as it is in the file.

import * as RS from './yamaha-rs7000-setup.js';
import { SONG_SETUP, STYLE_SETUP } from './yamaha-motif-files.js';
import { fileForm } from './yamaha-motif-family.js';

export { getField, setField, TRANSPOSE, SCENE, USER, NONE, LISTS } from './yamaha-rs7000-setup.js';
const TRACK = 92, OUT = 0x88, MIX = 0xb8, NAME = 10;
const f = (at, { n = 1, step = 1, max = 127 } = {}) => ({ at, size: 1, n, step, min: 0, max, zero: 0, text: false, signed: false, per: 0, group: 0 });
const base = (isStyle) => (isStyle ? STYLE_SETUP : SONG_SETUP);
/** The levels a scene keeps of each of the 16 parts, then the three plug-in parts. */
export const LEVELS = ['Volume', 'Pan', 'Reverb send', 'Chorus send', 'Cutoff', 'Resonance', 'Attack', 'Release'];

/** The outputs of the 16 tracks. switches: 1 the unit's own sounds, 2 MIDI out. */
const outputs = (isStyle) => { const at = base(isStyle) + OUT, a = (o, max) => f(at + o, { n: 16, step: 3, max }); return { midiOut: a(0, 15), toTg: a(0, 15), port: a(1, 3), switches: a(2, 3) }; };
const NOT_HERE = ['adSource', 'adStereo', 'adVolume', 'adPan', 'adReverb', 'adDelay', 'adVariation', 'adDry', 'midiOutB', 'arpType', 'arpSort', 'arpHold', 'arpOctave', 'knobParam', 'knobTrack'];
const own = (fields) => Object.fromEntries(Object.entries(fields).filter(([k]) => !NOT_HERE.includes(k)));
export const SONG_FIELDS = { ...own(RS.SONG_FIELDS), name: { ...RS.SONG_FIELDS.name, size: NAME }, loop: f(0x5e + 26, { n: 16, step: TRACK, max: 1 }), ...outputs(false) };
export const STYLE_FIELDS = { ...own(RS.STYLE_FIELDS), name: { ...RS.STYLE_FIELDS.name, size: NAME }, ...outputs(true) };

const mixingObject = (def) => def.objects.find((o) => o.key === 'mixing');
/** Settings of part i (from 0) of a mixing, by their name on the Mixing page. place: where a byte of the object stands in a file; 16 parts and three plug-in parts. */
const partsOf = (object, place) => Array.from({ length: 19 }, (_, i) => new Map(object.params.filter((p) => p.section === (i < 16 ? `part${i + 1}` : `plug${i - 15}`)).reverse()
  .map((p) => [p.label, { ...p, offset: place(p.offset) }]))); // the first of a name counts: the receive switches repeat some

/** def: the unit; layout: the unit whose bytes its files have (yamaha-motif-family.js); levels: the bytes of the levels of a scene and how many parts they are for. */
export function motifSetup({ def, layout = def, levels: { bytes: LEVEL_BYTES, parts: LEVEL_PARTS } = { bytes: 256, parts: 19 } }) {
  const FORM = fileForm(layout.format, def.format), LIVE = mixingObject(def);
  if (!LIVE) return { FORM, MIXING: null, MIXING_SIZE: 0, LEVEL_ROWS: 0 }; // a unit without songs and patterns
  const FULL = mixingObject(layout), at = (o) => FORM.at('mixing', o);
  const PARTS = partsOf(LIVE, at), ALL = layout === def ? PARTS : partsOf(FULL, (o) => o), SIZE = FULL.size;
  /** The mixing of a song or pattern: a view of its bytes. */
  const mixingOf = (setup, isStyle) => setup.subarray(base(isStyle) + MIX, base(isStyle) + MIX + SIZE);
  /** The mixing as the Mixing page starts. */
  const newMixing = () => FORM.toFile('mixing', LIVE.init(), FULL.init());
  const partParam = (i, label) => PARTS[i].get(label);
  /** Of the arpeggio buttons: bank and number. */
  const ARP_CHOICE = at(LIVE.params.find((p) => p.label === 'ARP 1').offset);

  // ---- Scenes: what the sequencer keeps (as the RS7000), and the levels of the parts ----------------------------------
  const levelAt = (part, k) => ALL[part].get(LEVELS[k])?.offset;
  function makeLevels(mixing) {
    const b = new Uint8Array(LEVEL_BYTES).fill(255);
    for (let p = 0; p < LEVEL_PARTS; p++) for (let k = 0; k < 8; k++) { const o = levelAt(p, k); b[p * 8 + k] = o === undefined ? 64 : mixing[o]; }
    if (LEVEL_BYTES > LEVEL_PARTS * 8) b[LEVEL_PARTS * 8] = 0;
    return b;
  }
  function useLevels(mixing, b) { for (let p = 0; p < LEVEL_PARTS; p++) for (let k = 0; k < 8; k++) { const o = levelAt(p, k); if (o !== undefined) mixing[o] = b[p * 8 + k]; } }
  /** Parts whose levels a scene shows: 16, and the plug-in parts the unit has. */
  const LEVEL_ROWS = PARTS.filter((p) => p.size).length;
  return { FORM, MIXING: LIVE, MIXING_SIZE: SIZE, ARP_CHOICE, LEVEL_ROWS, mixingOf, newMixing, partParam, makeLevels, useLevels };
}
export const { makeScene, useScene } = RS;

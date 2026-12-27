// Roland RD-300SX: the address map of its MIDI Implementation, tone and setup lists of its owner's manual. Blocks that are printed as on
// the RD-700SX use the rows of that unit, first values included: the document prints none. docs/devices/roland-rd300sx.md
import { ROWS as SX } from './roland-rd700sx-fw.js';

const of = (row, ...names) => names.map((name) => { const r = SX[row].find((x) => x[4] === name); if (!r) throw new Error(`${row}: ${name}`); return r.slice(0, 5); });
const kept = (n = 1, first = 0, max = 127) => Array.from({ length: n }, () => [1, 0, max, first, 'Reserved']), on = (name) => [1, 0, 1, 0, name];
const numbers = (zone, most) => most.map((max, i) => [3, 0, max, 0, `${zone} Tone ${i + 1}`]), MOST = [9, 9, 6, 11, 12, 9, 7, 269];
const send = (names) => names.flatMap((s) => { const i = SX.external.findIndex((x) => x[4] === `Transmit ${s} Switch`); return SX.external.slice(i, i + 2).map((r) => r.slice(0, 5)); });
/** Blocks of the map: [bytes (4 bits each when several), min, max, first value, name in the document, how many times]. */
export const ROWS = {
  system: of('system', 'Master Tune', 'SETUP Control Channel', 'Damper Polarity', 'FC1 Polarity'),
  sound: SX.sound.map((r) => r.slice(0, 5)),
  vlink: of('vlink', 'Switch', 'Transmit Channel'),
  common: [
    ...of('common', 'SETUP Tempo'), ...numbers('Upper', MOST), ...numbers('Lower', MOST), [1, 0, 5, 0, 'FC 1 Assign'], ...of('common', 'Key Touch Velocity'), [1, 2, 4, 3, 'Key Touch Curve Type'], ...kept(1, 0, 1), ...kept(),
    on('Split Switch (Internal)'), ...kept(1, 0, 1), on('MFX Switch'), on('MFX Source'), [1, 0, 1, 1, 'Reverb Switch'], ...kept(2, 0, 1),
  ],
  play: [...of('play', 'Rhythm Pattern'), ...kept(4)],
  mfx: [[1, 0, 78, 0, 'MFX Type'], ...kept(8), [4, 12768, 52768, 32768, 'MFX Parameter', 32]],
  chorus: [...of('chorus', 'Chorus Type', 'Chorus Level'), ...kept(2, 0, 3), [4, 12768, 52768, 32768, 'Chorus Parameter', 20]],
  reverb: [[1, 0, 6, 0, 'Reverb Type'], ...of('reverb', 'Reverb Level'), ...kept(1, 0, 3), [4, 12768, 52768, 32768, 'Reverb Parameter', 20]],
  internal: [...of('internal', 'Keyboard Range Lower', 'Keyboard Range Upper'), ...kept(4), ...of('internal', 'keyboard Transpose', 'Zone Switch', 'Damper Switch', 'FC1 Switch', 'Modulation Switch', 'Bender Switch')],
  external: [...kept(6), ...of('external', 'keyboard Transpose'), ...kept(8), ...of('external', 'Transmit Channel'), ...send(['Bank Select MSB', 'Bank Select LSB', 'Program Change', 'Level', 'Pan', 'Coarse Tune', 'Fine Tune', 'Cutoff', 'Resonance', 'Attack Time', 'Decay Time', 'Release Time', 'Pitch Bend Range', 'Modulation Depth', 'Chorus Level', 'Reverb Level'])],
  part: SX.part.map((r) => r.slice(0, 5)),
};
/** Tones of the TONE SELECT buttons before the GM2 tones: 'msb.lsb.program~name|name ...'; a name without a bank has the next program. */
export const TONES = [
  ['Piano', '87.64.0~X-Ultimate|Grand RD|X-Pure Grand|Mellow Piano|X-PureMellow|Piano+Strings|Rock Piano|Honky-tonk|X-Pure Mono|GrandRD Mono'],
  ['E.Piano', "87.65.0~Vintage EP 1|Vintage EP 2|70's E.Piano|60's E.Piano|FM E.Piano|Clav|Natural Hps.|Vibraphone|Marimba|Morning Lite"],
  ['Organ', '87.66.0~Zepix Organ|FullDraw Org|X Perc Organ|Gospel Spin|Mellow Bars|Rock Organ|Massive Pipe'],
  ['Strings / pad', '87.67.0~SX Strings|Studio Sect.|OrchestraPad|ChmbrStrings|Pizzicato|JP Strings|Soft Pad|Silky Way|Nu Epic Pad|Strings Pad|Flange Dream|InfinitePhsr'],
  ['Guitar / bass', '87.68.0~Dyna Nylon|Steel Gtr|Jz Gtr Hall|Blusey OD|Punker|SX Ac.Bass|FingerMaster|SX Fretnot|Slap Bass|Bass+RideCym|Punch MG|101 Bass|Synth Bass'],
  ['Brass / winds', '87.69.0~StackTp Sect|VoyagerBrass|Wood Symphny|Bigband Sax|Soprano Sax|Tenor Sax|Flute|Bend SynBrs|Jump For KY|Afro Horns'],
  ['Voice / synth', '87.70.0~Jazz Scat|Morning Star|Choir Aahs|Female Aahs|Galactic SX|Saw Lead|Square Lead|SuperSawSlow'],
  ['Rhythm / GM2', '86.64.0~SX Pop Kit|SX Rock Kit|SX Jazz Kit|SX R&B Kit|SX House Kit|120.0.0~GM2 STANDARD|120.0.8~GM2 ROOM|120.0.16~GM2 POWER|120.0.24~GM2 ELECTRIC|GM2 ANALOG|120.0.32~GM2 JAZZ|120.0.40~GM2 BRUSH|120.0.48~GM2 ORCHESTRA|120.0.56~GM2 SFX'],
];

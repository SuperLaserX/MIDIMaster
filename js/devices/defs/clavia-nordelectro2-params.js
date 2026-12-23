// Nord Electro 2: the controls of a program (byte layout: clavia-nordelectro2-data.js). Lists, ranges and units are read
// off the unit's OS, its lamps and its display (docs/devices/clavia-nordelectro2.md).
import * as D from './clavia-nordelectro2-data.js';

const { range } = D;
const named = (list) => list.map((l, i) => [i, l]);
const OFF_ON = named(['Off', 'On']);
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;
const signed = (v, unit) => { const s = v.toFixed(1); return `${v > 0.04 ? '+' : ''}${s === '-0.0' ? '0.0' : s} ${unit}`; };

export const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"];
/** The kinds of piano the OS knows; its own short names in brackets. */
export const PIANOS = ['Gen', 'Electric Grand (ElGr)', 'E.Piano (Rhod)', 'Wurlitzer (Wur)', 'Clavinet (Clav)', 'Acoustic Grand (Ac)', 'Pia', 'Mel'];
export const pianoName = (t) => PIANOS[t] ?? `Type ${t}`;
export const CLAVINET = 4;
/** With a Clavinet the Presence knobs choose its filter switches and pickups instead. */
export const clavinet = (d) => d[D.INSTRUMENT] === 0 && d[D.PIANO] === CLAVINET && d[D.SUBTYPE] < 10;
const SWITCHES = ['Soft', 'Medium', 'Treble', 'Brilliant'];
const CLAV_FILTERS = range(16).map((i) => [i * 8, i === 15 ? 'by: Bypass' : `${i + 1}: ${SWITCHES.filter((_, b) => ((i + 1) >> b) & 1).join(' + ')}`]);
const CLAV_PICKUPS = ['C.b: Bridge', 'C.A: Neck', 'd.A: Both, out of phase', 'd.b: Both, in phase'].map((l, i) => [i * 32, l]);
const SPLITS = [[0, 'Standard (F4 with 61 keys, C4 with more)'], ...range(72).map((i) => [i + 1, `${noteName(31 + i)} up`])];

const G = { program: 'Program', up: 'Upper Drawbars', low: 'Lower Drawbars', perc: 'Percussion', vib: 'Vibrato', manuals: 'Manuals', piano: 'Piano', presence: 'Presence', mod: 'Modulation', fx: 'Effects', drive: 'Overdrive', rotary: 'Rotary Speaker', eq: 'EQ' };

function build() {
  const out = [];
  const add = (section, at, key, label, group, more = {}) => {
    const { get, ...rest } = more;
    out.push({ key, at, offset: at, label, group, ...(section ? { section } : {}), ...(rest.options ? {} : { min: 0, max: D.MAX[at] }), ...rest, ...(get ? { get: (d) => get(d), set: (d, v) => { d[at] = v; } } : {}) });
  };
  const lamp = { options: OFF_ON, control: 'switch' };
  /** A section has a switch for organ sounds and one for piano sounds; the one of the instrument in use shows. */
  const switches = (name, group) => D.ON[name].forEach((at, piano) => add('fx', at, `${name}On${piano ? 'Piano' : 'Organ'}`, 'On', group, {
    ...lamp, help: 'Kept apart for organ and piano sounds: this is the one in use now', dynamic: (d) => (d[D.INSTRUMENT] === (piano ? 0 : 1) ? {} : { hidden: true }),
  }));

  add(null, D.INSTRUMENT, 'instrument', 'Instrument', G.program, { options: [[1, 'Organ'], [0, 'Piano']], relayout: true });
  add(null, D.LEVEL, 'level', 'Output Level', G.program);

  for (const [lower, g, k] of [[false, G.up, 'up'], [true, G.low, 'low']]) FEET.forEach((f, n) => add('organ', D.drawbar(n, lower), `${k}${n + 1}`, f, g, { control: 'fader', help: 'Drawbar, 0-8' }));
  add('organ', D.PERC, 'percOn', 'On', G.perc, { ...lamp, help: 'Upper manual only' });
  add('organ', D.PERC_HARM, 'percHarmonic', 'Harmonic', G.perc, { options: [[0, '2nd'], [1, '3rd']] });
  add('organ', D.PERC_MODE, 'percMode', 'Decay and Level', G.perc, { options: named(['Slow, Soft', 'Slow, Normal', 'Fast, Normal', 'Fast, Soft']) });
  add('organ', D.VIB_UP, 'vibUpper', 'Upper', G.vib, lamp);
  add('organ', D.VIB_LOW, 'vibLower', 'Lower', G.vib, lamp);
  add('organ', D.VIB_TYPE, 'vibType', 'Type', G.vib, { options: named(['V1', 'C1', 'V2', 'C2', 'V3', 'C3']), help: 'V: vibrato, C: chorus' });
  const octave = { options: range(5).map((i) => [i, i > 2 ? `+${i - 2}` : String(i - 2)]) };
  add('organ', D.OCT_UP, 'octUpper', 'Upper Octave', G.manuals, octave);
  add('organ', D.OCT_LOW, 'octLower', 'Lower Octave', G.manuals, octave);
  add('organ', D.SPLIT, 'split', 'Split', G.manuals, { ...lamp, help: 'Lower manual on the left of the keyboard' });
  add('organ', D.SPLIT_POINT, 'splitPoint', 'Upper Manual From', G.manuals, { options: SPLITS, help: 'Where the upper manual starts when Split is on' });
  add('organ', D.MANUAL, 'manual', 'Panel Shows', G.manuals, { options: [[0, 'Upper'], [1, 'Lower']], help: 'Which manual the drawbar buttons of the unit set' });

  add('piano', D.PIANO, 'pianoType', 'Kind', G.piano, { options: named(PIANOS), relayout: true, help: 'Another piano plays when the unit does not hold this one' });
  add('piano', D.SUBTYPE, 'pianoSub', 'Sub Type', G.piano, { input: 'number', relayout: true, help: 'Which piano of this kind. As shipped: E.Piano 1, the others 0' });
  add('piano', D.OCT_PIANO, 'octPiano', 'Octave', G.piano, { ...octave, help: 'The unit limits this to the keys the piano has' });
  const whenClav = (options, label) => (d) => (clavinet(d) ? { options, label } : {});
  add('piano', D.PRES_ON, 'presenceOn', 'On', G.presence, lamp);
  add('piano', D.PRES_FREQ, 'presenceFreq', 'Frequency', G.presence, {
    format: (v) => { const hz = 200 * 20 ** (v / 127); return hz < 1000 ? `${Math.round(hz)} Hz` : `${(hz / 1000).toFixed(2)} kHz`; },
    get: (d) => (clavinet(d) ? d[D.PRES_FREQ] & 0x78 : d[D.PRES_FREQ]), dynamic: whenClav(CLAV_FILTERS, 'Filter Switches'),
  });
  add('piano', D.PRES_AMOUNT, 'presenceAmount', 'Amount', G.presence, {
    format: (v) => signed((v - 64) * 18 / 64, 'dB'), get: (d) => (clavinet(d) ? d[D.PRES_AMOUNT] & 0x60 : d[D.PRES_AMOUNT]), dynamic: whenClav(CLAV_PICKUPS, 'Pickups'),
  });

  switches('mod', G.mod);
  add('fx', D.MOD, 'modType', 'Type', G.mod, { options: named(['RingMod', 'Pan', 'Tremolo', 'Wah-Wah 1 (pedal)', 'Wah-Wah 2 (LFO)', 'Auto-Wah']), relayout: true });
  add('fx', D.MOD + 1, 'modRate', 'Rate', G.mod, { dynamic: (d) => (d[D.MOD] === 3 ? { label: 'Position' } : d[D.MOD] === 5 ? { label: 'Attack' } : {}) });
  add('fx', D.MOD + 2, 'modAmount', 'Amount', G.mod);
  switches('fx', G.fx);
  add('fx', D.FX, 'fxType', 'Type', G.fx, { options: named(['Phaser 1', 'Phaser 2', 'Flanger 1', 'Flanger 2', 'Chorus 1', 'Chorus 2 (stereo)']) });
  add('fx', D.FX + 1, 'fxRate', 'Rate', G.fx);
  add('fx', D.FX + 2, 'fxAmount', 'Amount', G.fx);
  switches('drive', G.drive);
  add('fx', D.DRIVE, 'driveAmount', 'Amount', G.drive);
  switches('rotary', G.rotary);
  add('fx', D.FAST, 'rotaryFast', 'Speed', G.rotary, { options: [[0, 'Slow'], [1, 'Fast']] });
  add('fx', D.STOP, 'rotaryStop', 'Rotors', G.rotary, { options: [[0, 'Run'], [1, 'Stop']] });
  switches('eq', G.eq);
  const db = { format: (v) => signed((v - 64) * 15 / 64, 'dB') };
  add('fx', D.TREBLE, 'treble', 'Treble', G.eq, db);
  add('fx', D.BASS, 'bass', 'Bass', G.eq, db);
  return out;
}
export const PARAMS = build();
export const LAYOUT = Object.values(G).map((group) => (group === G.up || group === G.low ? { group, wide: true } : { group }));
export const SECTIONS = [{ key: 'organ', label: 'Organ' }, { key: 'piano', label: 'Piano' }, { key: 'fx', label: 'Effects' }];
export const GROUP_INFO = { [G.presence]: { note: 'With a Clavinet: its filter switches and pickups.' } };
/** Values the OS keeps and sends but never reads: its "Future Expansion" 1, 2, 3, 5 and 6. */
export const UNUSED = [51, 52, 53, 55, 56];

/** What a program is, for a unit that has no names: "Organ 888000000" or its piano. */
export const describeProgram = (d) => (d[D.INSTRUMENT] ? `Organ ${range(9).map((n) => d[D.drawbar(n)]).join('')}` : `${pianoName(d[D.PIANO])}${d[D.SUBTYPE] ? ` ${d[D.SUBTYPE]}` : ''}`);

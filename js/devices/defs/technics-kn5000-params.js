// Technics SX-KN5000: the settings of the current panel and of a panel memory, with the texts of the unit's display.
//   The two have the same sections (docs/devices/technics-kn5000.md): one table makes both lists. `single` is the address of
//   a setting that the unit takes and gives on its own; everything else goes with the whole performance only.
import * as D from './technics-kn5000-data.js';

const { A } = D, list = (names, from = 0) => names.map((n, i) => [i + from, n]);
const OFF_ON = [[0, 'Off'], [1, 'On']], NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const sign = (v) => (v > 0 ? `+${v}` : `${v}`);
/** Middle C (60) is C3 on the display. */
export const noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`;
export const panText = (v) => (v === 64 ? 'Center' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
/** The first 128 values are -100 to 0, 128 is 0 too, the rest is +1 to +100. */
export const centText = (v) => sign(v < 128 ? Math.min(0, Math.round((v * 100) / 127) - 100) : Math.round(((v - 128) * 100) / 127));
const FIRST = 'The unit loads values of its own for a new type. Read the performance again to see them.';
const TYPES = (ids) => ids.map((t) => [t, D.FX[t].name]);
const CHORDS = ['Close', 'Open 1', 'Open 2', 'Duet 2', 'Country', 'Theatre', 'Hymn', 'Block', 'Big band brass', 'Big band reeds', 'Octave', 'Hard rock', 'Fanfare', 'Duet 1'];
const SCALE = [[0, 'Off'], [3, 'Pythagorean'], [4, 'Werckmeister'], [5, 'Kirnberger'], [16, 'Arabic 1'], [17, 'Arabic 2'], [18, 'Arabic 3'], [19, 'Arabic 4'], [20, 'Arabic 5'], [21, 'Slendro'], [22, 'Pelog'], [64, 'Random'], [65, 'Piano'], [66, 'Orchestra'], [128, 'User']];
export const MSP_BANKS = ['Effect 1', 'Effect 2', 'Comical', 'Movie', 'Entertainer', 'Arpeggio', 'Rock 1', 'Rock 2', 'Dance', 'Funk', 'Jazz', 'Latin', 'Hit & Crescendo', 'User bank 1', 'User bank 2'];
const PEDAL = [[0, 'Off'], [64, 'Sustain'], [150, 'Glide'], [151, 'Digital effect'], [152, 'DSP effect'], [153, 'Techni-chord'], [173, 'Rotary slow / fast'], [181, 'Part expression'], [182, 'Total expression'], [136, 'Start / stop'], [146, 'Fill in 1'], [147, 'Fill in 2'], [148, 'Intro and ending 1'], [149, 'Intro and ending 2'],
  [184, 'Fade in'], [185, 'Fade out'], [176, 'Punch record'], [177, 'APC hold'], [144, 'Panel memory, next'], [145, 'Panel memory, previous'], [178, 'Panel memory, next and previous'], [179, 'Panel memory bank, next'], [180, 'Panel memory bank, previous'], ...Array.from({ length: 8 }, (_, i) => [192 + i, `Panel memory ${i + 1}`])];
const FILTER = [[7, 0, 'Rhythm selection'], [7, 1, 'Tempo'], [7, 4, 'APC and its memory'], [7, 2, 'Split point'], [7, 3, 'Transpose'], [8, 2, 'Foot controllers'], [8, 3, 'Mic level and reverb'], [8, 4, 'Fade in / out'], [8, 5, 'Right 1 / 2 octave'], [8, 6, 'Vocalist'], [7, 5, 'MIDI'], [7, 7, 'Reverb'], [8, 0, 'DSP effect'], [8, 7, 'Acoustic illusion'], [9, 0, 'Equalizer'], [8, 1, 'Parts 4 to 16'], [7, 6, 'Key scale'], [9, 1, 'MSP bank']];
/** A list that also shows a value outside it. */
const open = (p, text = (v) => `Value ${v}`) => ({ ...p, dynamic: (d) => { const v = (d[p.offset] >> (p.shift ?? 0)) & ((2 ** (p.bits ?? 8)) - 1); return p.options.some(([x]) => x === v) ? {} : { options: [...p.options, [v, text(v)]] }; } });

/** The settings with the first byte of the panel (0) or of a memory (-32) as their start. */
function table(start, whole) {
  const out = [], at = (s, b = 0) => D.place(s, b) + start; let section, group;
  const add = (p) => { out.push({ section, group, ...p }); };
  const num = (key, label, s, b, max, more = {}) => add({ key, label, offset: at(s, b), min: 0, max, ...more });
  const pick = (key, label, s, b, options, more = {}) => add({ key, label, offset: at(s, b), options, ...more });
  const flag = (key, label, s, b, shift, more = {}) => pick(key, label, s, b, OFF_ON, { shift, bits: 1, control: 'switch', ...more });
  const single = (h, l, more) => ({ single: A(h, 0, l), ...more });
  const isOn = { bytes: (v) => [v ? 127 : 0], take: (b) => (b ? 1 : 0) };

  // ---- main: what the unit takes on its own
  section = 'main'; group = 'Tune and touch';
  if (whole) pick('tune', 'Master tune', 0x91, 0, D.TUNES, { signed: true, control: 'list', ...single(0, 0) });
  pick('transpose', 'Transpose', 0x70, 2, list(['G', 'G#', 'A', 'A#', 'B', 'C', 'C#', 'D', 'D#', 'E', 'F', 'F#']).map(([v, n]) => [v, `${n} (${sign(v - 5)})`]), single(0, 2));
  if (whole) num('touch', 'Overall touch sensitivity', 0x93, 0, 9, { shift: 0, bits: 4, ...single(0, 3) });
  open_('octave', 'Right 1 / 2 octave', 0x90, 4, [[0x28, '-2'], [0x34, '-1'], [0x40, '0'], [0x4c, '+1'], [0x58, '+2']], single(0, 8));
  function open_(key, label, s, b, options, more = {}, text) { add(open({ key, label, offset: at(s, b), options, ...more }, text)); }
  group = 'Rhythm';
  open_('rhythm', 'Rhythm', 0x48, 0, D.RHYTHMS, { size: 2, wide: true, ...single(10, 0, { bytes: (v) => [v >> 8, v & 255] }) });
  { const p = out.at(-1), o = p.offset, own = new Set(D.RHYTHMS.map(([v]) => v)); p.dynamic = (d) => { const v = d[o] * 256 + d[o + 1]; return own.has(v) ? {} : { options: [...D.RHYTHMS, [v, `Rhythm ${d[o]}/${d[o + 1]}`]] }; }; }
  pick('variation', 'Variation', 0x48, 7, list(['1', '2', '3', '4']), { shift: 4, bits: 2, ...single(10, 9) });
  group = 'Auto play chord';
  pick('apc', 'Mode', 0x48, 3, list(['Off', 'One finger', 'Fingered', 'Pianist']), { shift: 0, bits: 3, ...single(10, 2) });
  flag('apcMemory', 'Memory', 0x48, 3, 3, single(10, 3)); flag('onBass', 'On bass', 0x90, 3, 1, single(10, 4));
  if (whole) { group = 'Music style arranger'; pick('arranger', 'Mode', 0x98, 3, [[1, 'Rhythm'], [2, 'Sound and rhythm'], [3, 'Panel memory']], { shift: 4, bits: 3, ...single(0, 0x13) }); flag('msa', 'Arranger', 0x98, 3, 0, { ...single(0, 0x12, { take: null }), help: 'The unit changes many part settings with it. Read the performance again to see them.' }); }
  group = 'Manual sequence pads'; pick('mspBank', 'MSP bank', 0x72, 6, list([...MSP_BANKS, 'Compile bank 1', 'Compile bank 2', 'Control preset 1', 'Control preset 2']), { shift: 0, bits: 7 });
  if (whole) { group = 'Composer'; num('composerBend', 'Bend range', 0x93, 4, 12); }
  group = 'Techni-chord'; flag('techni', 'Techni-chord', 0x48, 4, 6, single(1, 8)); pick('techniType', 'Type', 0x70, 4, list(CHORDS), { shift: 0, bits: 4, ...single(1, 9) });
  group = 'Effects'; flag('reverbOn', 'Reverb', 0x60, 1, 7, single(1, 0x10, isOn)); flag('illusionOn', 'Acoustic illusion', 0x60, 1, 6, single(1, 0x30)); flag('vocalOn', 'Vocal reverb', 0x43, 0, 7, single(1, 0x40)); num('mic', 'Mic balance', 0x43, 1, 127, { shift: 0, bits: 7, ...single(10, 0x18, { take: null }), help: 'The unit takes this value, but does not send it on its own.' });
  if (whole) {
    group = 'Panel memory'; pick('pmem', 'Panel memory', 0x98, 1, [[0, 'None'], ...Array.from({ length: D.MEMORIES }, (_, i) => [i + 1, D.memoryText(i)])], { shift: 0, bits: 7, ...single(0, 0x10), help: 'The unit recalls the panel memory. Read the performance again to see its settings.' });
    pick('pmMode', 'Recall', 0x98, 0, [[0, 'Sounds and balance'], [1, 'All settings']], { shift: 6, bits: 1, ...single(0, 0x11), help: 'NORMAL and EXPAND on the unit (CONTROL > PANEL MEMORY MODE).' });
  }

  // ---- parts
  for (const { id, key, label } of D.PARTS) {
    section = key; const k = (x) => `${key}${x}`; group = 'Sound';
    { const o = at(id); open_(k('Sound'), 'Sound', id, 0, D.SOUNDS, { size: 2, wide: true, help: 'The display shows names that are not in the updates of the unit. Here: the group, the place in it, and number / bank.' }); out.at(-1).dynamic = (d) => { const v = d[o] * 256 + d[o + 1]; return D.soundText.has(v) ? {} : { options: [...D.SOUNDS, [v, `Sound ${d[o]}/${d[o + 1]}`]] }; }; }
    num(k('Volume'), 'Volume', id, 3, 127, { shift: 0, bits: 7 }); num(k('Pan'), 'Pan', id, 8, 127, { shift: 0, bits: 7, format: panText }); num(k('Reverb'), 'Reverb depth', id, 7, 127, { shift: 0, bits: 7 }); num(k('Dsp'), 'DSP effect depth', id, 5, 127, { shift: 0, bits: 7 }); flag(k('Digital'), 'Digital effect', id, 4, 6);
    group = 'Pitch'; num(k('Shift'), 'Key shift', id, 9, 0x4c, { min: 0x34, format: (v) => sign(v - 64) }); num(k('Tuning'), 'Tuning', id, 10, 255, { format: (v) => sign(v - 128) }); num(k('Bend'), 'Bend range', id, 11, 12, { shift: 0, bits: 7 });
    group = 'Sustain and pedals'; flag(k('Sustain'), 'Sustain', id, 4, 3); num(k('Length'), 'Sustain length', id, 4, 7, { shift: 0, bits: 3, format: (v) => String(v + 1) }); flag(k('SustainPedal'), 'Sustain pedal', id, 4, 4); flag(k('Glide'), 'Glide pedal', id, 12, 5);
    group = 'MIDI'; { const o = at(id, 13); add({ key: k('Channel'), label: 'MIDI channel', offset: o, options: [...Array.from({ length: 16 }, (_, c) => [c, `Channel ${c + 1}`]), [16, 'Off']], get: (d) => (d[o] & 0x40 ? 16 : d[o] & 15), set: (d, v) => { d[o] = v > 15 ? d[o] | 0x40 : (d[o] & 0xb0) | v; } }); }
    open_(k('Octave'), 'MIDI octave', id, 12, [[5, '-3'], [6, '-2'], [7, '-1'], [0, '0'], [1, '+1'], [2, '+2'], [3, '+3']], { shift: 0, bits: 3 }); pick(k('Local'), 'Local', id, 13, [[1, 'Off'], [0, 'On']], { shift: 5, bits: 1 });
  }

  // ---- drawbars of the three keyboard parts
  section = 'drawbar';
  [[0x44, 'Right 1'], [0x45, 'Right 2'], [0x46, 'Left']].forEach(([s, label], i) => {
    group = `${label} drawbars`; const k = `d${i + 1}`;
    [["16'", 3, 0], ["5 1/3'", 4, 0], ["8'", 3, 4], ["4'", 4, 4], ["2 2/3'", 5, 0], ["2'", 5, 4], ["1 3/5'", 6, 0], ["1 1/3'", 6, 4], ["1'", 7, 0]].forEach(([t, b, shift], n) => num(`${k}b${n + 1}`, t, s, b, 8, { shift, bits: 4, control: 'drawbar' }));
    group = `${label} percussion and envelope`; flag(`${k}P1`, "Percussive 4'", s, 7, 4); flag(`${k}P2`, "Percussive 2 2/3'", s, 7, 5);
    [['Attack time', 2, 4], ['Release time', 2, 0], ['Decay', 1, 0], ['Level', 1, 4]].forEach(([t, b, shift], n) => num(`${k}E${n + 1}`, t, s, b, 7, { min: -8, shift, bits: 4, signed: true, format: sign }));
  });
  group = 'Rotary'; pick('tremolo', 'Tremolo', 0x70, 0, [[0, 'Slow'], [1, 'Fast']], { shift: 2, bits: 1, control: 'switch' });

  // ---- effects
  section = 'effects';
  const effect = (key, title, s, ids, more, names = {}) => {
    group = title; const o = at(s); add(open({ key: `${key}Type`, label: 'Type', offset: o, options: TYPES(ids), help: FIRST, ...more }, (v) => (D.FX[v]?.name ?? `Type ${v}`)));
    const most = Math.max(...ids.map((t) => D.FX[t].settings.length));
    for (let i = 0; i < most; i++) add({ key: `${key}P${i + 1}`, label: `Setting ${i + 1}`, offset: o + 1 + i, min: 0, max: 255, slot: true, dynamic: (d) => { const x = D.FX[d[o]]?.settings[i]; if (!x) return { hidden: true }; const { at: b, len, no: _no, label, ...how } = x; return { ...(how.signed ? { format: sign } : {}), ...how, label: names[label] ?? label, offset: o + b, size: len, ...(how.options ? { control: how.options.length > 3 ? 'knob' : undefined } : {}) }; } });
  };
  effect('reverb', 'Reverb', 0x63, D.FX_LISTS.reverb, single(1, 0x11)); effect('dsp', 'DSP effect', 0x61, D.FX_LISTS.dsp, single(1, 0x21));
  effect('illusion', 'Acoustic illusion', 0x65, [0x39, 0x3a, 0x3b, 0x3c], single(1, 0x31)); effect('vocal', 'Vocal reverb', 0x66, [0x58, 0x59, 0x5a, 0x5b], single(1, 0x41), { 'High emphasis frequency': 'Exciter frequency', 'Emphasis gain': 'Exciter gain' });
  effect('eq', 'Equalizer', 0x64, [0x4f], { hidden: true }, Object.fromEntries([['Low emphasis', 'Low'], ['High emphasis', 'High']].flatMap(([a, b]) => [[`${a} frequency`, `${b} frequency`], [`${a} gain`, `${b} gain`]]).concat([1, 2].flatMap((n) => ['frequency', 'gain'].map((x) => [`Band emphasis ${x} ${n}`, `${n === 1 ? 'Mid-low' : 'Mid-high'} ${x}`])))));
  flag('eqOn', 'Equalizer', 0x60, 1, 5);

  // ---- the keyboard
  section = 'keys'; group = 'Keyboard';
  num('tempo', 'Tempo', 0x48, 8, 511, { min: 40, max: 300, get: (d) => d[at(0x48, 8)] | ((d[at(0x48, 9)] & 1) << 8), set: (d, v) => { d[at(0x48, 8)] = v & 255; d[at(0x48, 9)] = (d[at(0x48, 9)] & 254) | (v >> 8); }, input: 'number' });
  pick('orchestrator', 'Techni-chord orchestrator', 0x70, 3, [...D.PARTS.filter((p) => p.id < 16).map((p) => [p.id, p.label]), [16, 'Conductor'], [255, 'Conductor (start value)']]);
  pick('split', 'Split', 0x70, 0, [[0, 'Split point in use'], [1, 'Position 2'], [2, 'Position 3'], [3, 'Position 4']], { shift: 0, bits: 2, help: 'The four positions of the SPLIT button. The display shows the split point with the first one only.' });
  num('splitKey', 'Split point', 0x70, 1, 108, { min: 21, shift: 0, bits: 7, format: noteName, control: 'list' }); flag('leftHold', 'Left hold', 0x90, 3, 0);
  open_('conductor', 'Right conductor', 0x90, 0, [[1, 'Right 1'], [2, 'Right 2'], [3, 'Right 1 and 2']], { shift: 0, bits: 5 }); flag('conductorLeft', 'Left conductor', 0x90, 1, 1);
  if (whole) { group = 'After touch'; flag('atOn', 'After touch', 0x93, 6, 7); num('atThreshold', 'Threshold', 0x93, 6, 127, { shift: 0, bits: 7 }); num('atCurve', 'Curve', 0x93, 5, 10, { min: 1 }); }
  group = 'Key scaling'; open_('scale', 'Type', 0x92, 0, SCALE, {}, (v) => `No type (${v})`); num('scaleShift', 'Shift', 0x92, 1, 11, { shift: 0, bits: 4, options: NOTES.map((n, i) => [i, `${i} (key ${n})`]) }); pick('scaleMode', 'Mode', 0x92, 1, [[0, 'Total'], [1, 'Sound']], { shift: 7, bits: 1 });
  group = 'User scale'; NOTES.forEach((n, i) => num(`user${i}`, n, 0x92, 2 + i, 255, { format: centText }));
  group = 'Fade in and out'; num('fadeIn', 'Fade in', 0x70, 5, 16, { min: 1, format: (v) => `${v} measure${v > 1 ? 's' : ''}` }); num('fadeOut', 'Fade out', 0x70, 6, 16, { min: 1, format: (v) => `${v} measure${v > 1 ? 's' : ''}` });
  flag('fadeReset', 'Auto reset', 0x70, 7, 2); flag('fadeRhythm', 'Rhythm auto stop', 0x70, 7, 0); flag('fadeSeq', 'Sequencer auto stop', 0x70, 7, 1);

  // ---- controllers
  section = 'pedals'; group = 'Foot controllers';
  [['Foot switch 1', 4], ['Foot switch 2', 5], ['Foot cont. switch 1', 6], ['Foot cont. switch 2', 7], ['Foot cont. switch 3', 8], ['Foot cont. switch 4', 9], ['Expression pedal', 2]].forEach(([t, b]) => open_(`foot${b}`, t, 0x99, b, PEDAL));
  if (whole) { group = 'Panel memory in the mode "All settings" recalls'; for (const [b, bit, t] of FILTER) flag(`ex${b}${bit}`, t, 0x98, b, bit); }

  // ---- MIDI
  section = 'midi'; group = 'Common setting';
  flag('noteOnly', 'Note only', 0x80, 0, 4, { help: 'On: the unit takes no SysEx.' }); flag('realtimeSysex', 'Realtime SysEx', 0x80, 6, 3, { help: 'Off: the unit does not take changes from this editor.' }); flag('introControl', 'Intro, fill in, ending', 0x80, 9, 6); flag('apcControl', 'APC control', 0x80, 9, 5); flag('fadeControl', 'Fade in / out', 0x80, 1, 2); flag('songSelect', 'Song select', 0x80, 1, 3);
  flag('programToMemory', 'Program change to panel memory', 0x80, 0, 3); open_('programMode', 'Program change mode', 0x80, 0, [[0, 'Normal'], [1, 'Technics'], [3, 'GM']], { shift: 0, bits: 2 }); open_('drumsType', 'Drums type', 0x80, 2, [[0, 'Normal'], [1, 'Technics'], [3, 'GM']], { shift: 3, bits: 2 });
  group = 'Realtime messages'; flag('realtime', 'Realtime commands', 0x80, 2, 2); pick('clock', 'Clock', 0x80, 0, [[0, 'Internal'], [1, 'MIDI']], { shift: 2, bits: 1 });
  group = 'Input and output'; pick('right1In', 'Right 1 input', 0x80, 3, [[0, 'Conductor'], [1, 'Direct']], { shift: 0, bits: 1 }); flag('apcIn', 'Auto play chord input', 0x80, 3, 2); pick('velocityIn', 'Velocity input', 0x80, 10, [[0, 'Direct'], [1, 'Offset'], [2, 'Fix']], { shift: 0, bits: 2 });
  num('velocityOffset', 'Velocity offset', 0x80, 11, 255, { signed: true, min: -128, max: 127, format: sign, dynamic: (d) => ((d[at(0x80, 10)] & 3) === 1 ? {} : { hidden: true }) }); num('velocityFix', 'Fixed velocity', 0x80, 12, 127, { dynamic: (d) => ((d[at(0x80, 10)] & 3) === 2 ? {} : { hidden: true }) });
  flag('techniOut', 'Techni-chord output', 0x80, 3, 7); flag('transposeOut', 'Transpose output', 0x80, 0, 5); flag('drumsOut', 'Drum pattern output', 0x80, 0, 6); flag('apcOut', 'Auto play chord output', 0x80, 3, 6);
  group = 'Control messages'; for (const [key, t, b, s] of [['Program', 'Program change', 7, 4], ['Bank', 'Bank select', 8, 7], ['Bend', 'Pitch bend', 7, 6], ['Volume', 'Volume', 8, 2], ['Expression', 'Expression', 8, 3], ['Pan', 'Pan', 8, 4], ['Sustain', 'Sustain', 8, 0], ['Effect', 'Effect and reverb', 8, 5], ['Modulation', 'Modulation', 8, 1], ['Tuning', 'Tuning', 7, 1], ['Range', 'Bend range', 7, 0], ['Touch', 'After touch', 7, 5], ['Reset', 'Reset all controllers', 9, 0]]) flag(`cm${key}`, t, 0x80, b, s);

  // ---- vocalist
  section = 'vocalist'; group = 'Vocalist workstation';
  open_('voChannel', 'MIDI channel', 0x47, 1, [...list(Array.from({ length: 16 }, (_, i) => String(i + 1))), [16, 'Omni'], [17, 'Off']], { shift: 0, bits: 5 });
  open_('voProgram', 'Program', 0x47, 2, list(Array.from({ length: 100 }, (_, i) => String(i + 1))), { shift: 0, bits: 7 });
  num('voHarmony', 'Harmony', 0x47, 3, 7, { shift: 0, bits: 3, format: (v) => String(v + 1) }); pick('voKey', 'Key', 0x47, 3, list(NOTES), { shift: 4, bits: 4 });
  pick('voOption', 'Program change', 0x47, 4, [[0, 'Off'], [1, 'Receive'], [2, 'Transmit'], [3, 'Receive and transmit']], { shift: 6, bits: 2 }); open_('voControl', 'Control volume', 0x47, 5, [...Array.from({ length: 120 }, (_, i) => [i, `CC ${i}`]), [120, 'After touch'], [121, 'None']], { shift: 0, bits: 7 });
  for (const [k, t, b] of [['voVocoder', 'Vocoder', 6], ['voChordal', 'Chordal', 7]]) { pick(`${k}Side`, `${t} keys`, 0x47, b, [[0, 'Below'], [1, 'Above']], { shift: 7, bits: 1 }); num(`${k}Key`, `${t} split`, 0x47, b, 127, { shift: 0, bits: 7, format: noteName, control: 'list' }); }
  group = 'Send'; ['MIDI channel', 'Program', 'Harmony', 'Key', 'Program change', 'Control volume', 'Vocoder', 'Chordal'].forEach((t, i) => flag(`voSend${i}`, t, 0x47, 0, i));
  return out.map(({ hidden, dynamic, ...p }) => (hidden ? { ...p, dynamic: () => ({ hidden: true }) } : dynamic ? { ...p, dynamic } : p)).map((p) => { if (whole) return p; const { single: _s, bytes, take, ...q } = p; return q; });
}
export const PANEL = table(0, true), MEMORY = table(-32, false);
const SECTION_NAMES = [['main', 'Main'], ...D.PARTS.map((p) => [p.key, p.label]), ['drawbar', 'Drawbars'], ['effects', 'Effects'], ['keys', 'Keyboard'], ['pedals', 'Controllers'], ['midi', 'MIDI'], ['vocalist', 'Vocalist']];
export const PARAM_SECTIONS = SECTION_NAMES.map(([key, label]) => ({ key, label }));

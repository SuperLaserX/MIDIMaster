// Nord C1 and C2: the controls of a program (fields: clavia-nordc-data.js). Names are the panels'; the order of every list was
// read off the lamps that the units' own programs light for each value (docs/devices/clavia-nordc.md).
import * as D from './clavia-nordc-data.js';

const { range } = D;
const named = (list) => list.map((l, i) => [i, l]);
const lamp = { options: named(['Off', 'On']), control: 'switch' };
const TEN = { format: (v) => (v / 12.7).toFixed(1) };
const DB = { format: (v) => { const x = ((v - 64) * 15) / 64; return `${x > 0.04 ? '+' : ''}${x.toFixed(1)} dB`; } };
export const REVERBS = ['Room', 'Stage Soft', 'Stage', 'Hall Soft', 'Hall'];
export const SPEAKERS = { c1: ['Off', 'Rotary', 'Amp 1', 'Amp 2'], c2: ['Off', 'Rotary', 'JC', 'Twin'] };
export const VIBRATOS = ['V1', 'C1', 'V2', 'C2', 'V3', 'C3'];
export const ORGANS = { c1: ['Tonewheel', 'Electric-V', 'Electric-F'], c2: ['B3', 'VX', 'Farf', 'Pipe'] };
const TONES = ['Sub', 'Sub3', 'Fund', '2nd', '3rd', '4th', '5th', '6th', '8th'], TABS = ['Bass16', 'Str16', 'Flute8', 'Oboe8', 'Trmp8', 'Str8', 'Flute4', 'Str4', '2 2/3'];
/** Drawbars and stops as printed on the panels: [upper, lower]. */
export const BARS = {
  c1: { b: [TONES, TONES], v: [["16'", "8'", "4'", 'II', 'III', 'Sine', 'Triangle'], ["16'", "8'", "4'", "2'", 'IV', 'Sine', 'Triangle']], f: [TABS, TABS] },
  c2: { b: [TONES, TONES], v: range(2).map(() => ["16'", "8'", "4'", "2'", 'II', 'III', 'IV', 'Sine', 'Triangle']), f: [TABS, TABS],
    p: [['Fugara 8', 'Rohrfl\u00f6te 8', 'Principal 4', 'Spitzfl\u00f6te 4', 'Nasat 3', 'Fl\u00f6te 2', 'Vox Celeste', 'Scharf II-III', 'Oboe 8'], ['Principal 8', 'Gamba 8', 'Gedackt 8', 'Octava 4', 'Rohrfl\u00f6te 4', 'Qvinta 3', 'Octava 2', 'Mixtur III-IV', 'Trumpet 8']] },
};
const LETTERS = { c1: ['b', 'v', 'f'], c2: ['b', 'v', 'f', 'p'] };

export function organ(k) {
  const two = k === 'c2', F = two ? D.F2 : D.F1, [UP, LOW, BASS] = two ? ['Swell', 'Great', 'Pedal'] : ['Upper', 'Lower', 'Bass'];
  const G = { organ: 'Organ', vib: two ? 'Vibrato / Chorus / Tremulant' : 'Vibrato / Chorus', perc: 'Percussion', couple: 'Couplers', bass: `${BASS} Drawbars`, delay: 'Delay', drive: 'Drive and Speaker', eq: 'Equalizer', verb: 'Reverb', unison: 'Unison' };
  const M = [['U', UP], ['L', LOW]], bars = (m, p) => `${M[m][1]} Preset ${p}`;
  const out = [], read = (d, id) => D.get(d, F[id]);
  const add = (section, id, label, group, { field = id, ...more } = {}) => {
    const f = F[field];
    out.push({ key: id, id, label, group, offset: f.at >> 3, section, ...(more.options ? {} : { min: 0, max: f.max }), get: (d) => D.get(d, f), set: (d, v) => D.set(d, f, v), ...more });
  };
  const when = (test) => ({ dynamic: (d) => (test(d) ? {} : { hidden: true }) });
  const model = (...n) => when((d) => n.includes(read(d, 'organ')));

  add('organ', 'organ', 'Organ Model', G.organ, { options: named(ORGANS[k]), relayout: true });
  add('organ', 'split', two ? 'Great Man' : 'Lower Man.', G.organ, { ...lamp, help: `Splits the ${LOW.toLowerCase()} manual: its two low octaves play the ${BASS.toLowerCase()} sound` });
  if (two) add('organ', 'selP', 'Preset', G.organ, { options: named(range(6).map((i) => String(i + 1))), relayout: true, ...model(3), help: 'Stops of both manuals and the pedals, tremulant and couplers' });
  for (const [m, [mk, name]] of M.entries()) LETTERS[k].slice(0, 3).forEach((l, n) => add('organ', `sel${l.toUpperCase()}${mk}`, `${name} Preset`, G.organ, { options: named(['1', '2', '3']), ...model(n), help: `The drawbars${m ? '' : ' and percussion'} the ${name.toLowerCase()} manual plays` }));

  const VIB = { options: named(VIBRATOS), help: 'V: vibrato, C: chorus' };
  add('organ', 'vibB', 'Mode', G.vib, { ...VIB, ...model(0) });
  for (const [mk, name] of M) add('organ', `vibBOn${mk}`, name, G.vib, { ...lamp, ...model(0) });
  if (two) {
    add('organ', 'vibV', 'Mode', G.vib, { ...VIB, ...model(1), help: 'V3 is the original\'s vibrato' }); add('organ', 'vibVOn', 'On', G.vib, { ...lamp, ...model(1), help: 'Both manuals' });
    add('organ', 'vibF', 'Mode', G.vib, { ...VIB, ...model(2), help: 'V1, V2 and V3 are the original\'s vibratos' }); add('organ', 'vibFOn', 'On', G.vib, { ...lamp, ...model(2), help: 'Both manuals' });
    add('organ', 'trem', 'Tremulant', G.vib, { ...VIB, ...model(3), help: 'V and C: the two rates. 1 to 3: the depth' });
  } else {
    add('organ', 'vibVOn', 'On', G.vib, { ...lamp, ...model(1), help: 'Both manuals' });
    add('organ', 'vibF', 'Mode', G.vib, { options: named(['V1: light, slow', 'C1: heavy, slow', 'V2: light, fast', 'C2: heavy, fast']), ...model(2) }); add('organ', 'vibFOn', 'On', G.vib, { ...lamp, ...model(2), help: 'Both manuals' });
    range(3).forEach((p) => add('organ', `perc${p + 1}`, `On, Preset ${p + 1}`, G.perc, { ...lamp, ...model(0) }));
    for (const [id, label, help] of [['percSoft', 'Soft', 'Off: normal level'], ['percFast', 'Fast', 'Off: slow decay'], ['percThird', 'Third', 'Off: the 2nd harmonic']]) add('organ', id, label, G.perc, { ...lamp, help, ...model(0) });
  }

  // drawbars and stops
  M.forEach(([mk], m) => LETTERS[k].forEach((l, n) => range(l === 'p' ? 6 : 3).forEach((p) => {
    const shown = l === 'p' ? when((d) => read(d, 'organ') === 3 && read(d, 'selP') === p) : model(n), section = m ? 'lower' : 'upper', group = l === 'p' ? `${M[m][1]} Stops` : bars(m, p + 1);
    BARS[k][l][m].forEach((label, i) => add(section, `${l}${mk}${p + 1}${i + 1}`, label, group, { ...(l === 'f' || l === 'p' ? lamp : { control: 'fader', help: 'Drawbar, 0 to 8' }), ...shown }));
    if (two && l === 'b' && !m) for (const [id, label, help] of [['perc', 'Percussion', ''], ['percSoft', 'Soft', 'Off: normal level'], ['percFast', 'Fast', 'Off: slow decay'], ['percThird', 'Third', 'Off: the 2nd harmonic']]) add(section, `${id}${p + 1}`, label, group, { ...lamp, ...(help ? { help } : {}), ...shown });
    if (l === 'p') add('organ', `trem${mk}${p + 1}`, M[m][1], G.vib, { ...lamp, ...shown });
  })));
  if (two) range(6).forEach((p) => {
    const w = when((d) => read(d, 'organ') === 3 && read(d, 'selP') === p), n = p + 1;
    add('organ', `pedGr${n}`, 'Ped/Gr Low', G.couple, { ...lamp, ...w, help: 'The lowest key of the great manual plays the pedal stops, up to F3' });
    add('organ', `swGr${n}`, 'Swell to Great', G.couple, { options: named(['Off', 'SW 16/GR: an octave down', 'SW/GR']), ...w, help: 'The great manual plays the swell stops too' });
    add('organ', `swell${n}`, 'Swell', G.couple, { options: named(['Off', 'Swell 16: and an octave down', 'Swell 4: and an octave up']), ...w });
    add('organ', `toPed${n}`, 'To the Pedals', G.couple, { options: named(['Off', 'SW/PED: swell stops', 'GR/PED: great stops']), ...w });
    add('pedal', `sub${n}`, 'Sub / Fagot 16', G.bass, { options: named(['Off', 'Sub', 'Sub + Fagot']), ...w }); add('pedal', `gedackt${n}`, 'Gedackt 8', G.bass, { ...lamp, ...w });
  });
  const syn = (d) => { const m = read(d, 'organ'); return m === 0 ? read(d, 'synth') === 1 : m !== 3; };
  add('pedal', 'synth', 'Synth Bass', G.bass, { ...lamp, relayout: true, ...model(0) });
  ['Sub', 'Fund'].forEach((l, i) => { add('pedal', `bass${i + 1}`, l, G.bass, { control: 'fader', help: 'Drawbar, 0 to 8', ...when((d) => read(d, 'organ') === 0 && !syn(d)) }); add('pedal', `syn${i + 1}`, l, G.bass, { control: 'fader', help: 'Drawbar of the synth bass, 0 to 8', ...when(syn) }); });
  add('pedal', 'pluck', 'Pluck', G.bass, { control: 'fader', help: 'Level of the attack', ...when(syn) }); add('pedal', 'release', 'Release', G.bass, { control: 'fader', ...when(syn) });

  const noPipe = { help: 'Not heard with the pipe organ' };
  // the C2 keeps On apart for each organ
  const effect = (id, label, group, more = {}) => (two ? range(4).forEach((n) => add('fx', `${id}${'BVFP'[n]}`, label, group, { ...lamp, help: 'Kept apart for each organ model', ...more, ...model(n) })) : add('fx', id, label, group, { ...lamp, ...more }));
  if (!two) add('fx', 'unison', 'Unison', G.unison, { options: named(['Off', '1: medium', '2: heavy']) });
  effect('delayOn', 'On', G.delay);
  add('fx', 'tempo', 'Tempo', G.delay, two ? { min: 0, max: 127, format: TEN.format, get: (d) => Math.round(D.get(d, F.tempo) / 127), set: (d, v) => D.set(d, F.tempo, Math.max(0, Math.min(127, v)) * 127) } : { ...TEN, set: (d, v) => { D.set(d, F.tempo, v); D.set(d, F.fine, 0); } });
  add('fx', 'amount', 'Amount', G.delay, TEN);
  add('fx', 'feedback', 'Feedback', G.delay, { options: named(['1 repeat', '1', '2', '1 + 2: many']), help: 'As the two lamps show it' });
  add('fx', 'delaySwell', two ? 'Swell Only' : 'Upper Only', G.delay, lamp);
  effect('driveOn', 'Drive On', G.drive); add('fx', 'drive', 'Drive', G.drive, TEN);
  add('fx', 'speaker', 'Speaker', G.drive, { options: named(SPEAKERS[k]), ...(two ? noPipe : {}) });
  if (two) add('fx', 'rotary', 'Rotary Speed', G.drive, { options: [[0, 'Slow'], [5, 'Stop'], [2, 'Fast'], [6, 'Fast (Stop Mode)']], help: 'With Stop Mode on, the other speed is Stop instead of Slow' });
  effect('eqOn', 'On', G.eq); add('fx', 'bass', 'Bass', G.eq, DB); add('fx', 'mid', 'Mid', G.eq, DB); add('fx', 'treble', 'Treble', G.eq, DB);
  effect('verbOn', 'On', G.verb); add('fx', 'verb', 'Type', G.verb, { options: named(REVERBS) }); add('fx', 'wet', 'Amount', G.verb, TEN);

  const order = [G.organ, G.vib, G.perc, G.couple, ...[0, 1].flatMap((m) => [...range(3).map((p) => bars(m, p + 1)), `${M[m][1]} Stops`]), G.bass, G.drive, G.delay, G.eq, G.verb, G.unison], used = new Set(out.map((p) => p.group));
  return {
    F, params: out,
    layout: order.filter((g) => used.has(g)).map((group) => (/Preset \d|Stops/.test(group) ? { group, wide: true } : { group })),
    sections: [{ key: 'organ', label: 'Organ' }, { key: 'upper', label: UP }, { key: 'lower', label: LOW }, { key: 'pedal', label: BASS }, { key: 'fx', label: 'Effects' }],
  };
}

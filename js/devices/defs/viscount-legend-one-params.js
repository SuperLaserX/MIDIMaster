// Viscount Legend One: the settings of a program (652 bytes) and the general settings (96 bytes), with the texts of its display.
// `cc` is the controller that the unit takes for a setting; a setting without one goes with a file. See viscount-legend-one-data.js.
import * as F from './viscount-legend-one-data.js';

const SW = [[0, 'Off'], [1, 'On']], list = (l) => l.map((n, i) => [i, n]), upTo = (n) => Array.from({ length: n }, (_, i) => i), signed = (v) => (v > 0 ? `+${v}` : String(v));
const around = (v) => signed((v / 12.7 - 5).toFixed(1)).replace('-0.0', '0.0'), middle = { min: 0, max: 127, format: around };
const ten = { min: 0, max: 127, format: (v) => (v / 12.7).toFixed(1) }, plain = { min: 0, max: 127 }, octaves = { min: 60, max: 68, format: (v) => signed(v - 64) }, dB = { min: 4, max: 124, format: (v) => `${signed(((v - 64) / 5).toFixed(1)).replace(/^(?=[1-9]|0\.[1-9])/, '+')} dB` };
const hz = (min, max) => ({ min, max, format: (v) => `${F.HZ[v - F.HZ_FIRST]} Hz` }), Q = ['0.5', '0.6', '0.8', '1.0', '1.2', '1.5', '2.0', '2.5', '3.0', '3.5', '4.0', '5.0', '6.5', '7.0', '8.0'];
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']; export const keyName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
const key = { min: 0, max: 127, format: keyName }, percent = (from, span) => ({ min: 0, max: 127, format: (v) => `${from + Math.floor((v * span) / 127)} %` }), offOr = (most = 127) => ({ min: 0, max: most + 1, format: (v) => (v ? String(v - 1) : 'Off') });
const VELOCITY = { options: [...upTo(11).map((i) => [59 + i, signed(i - 5)]), [70, 'Fixed: 127'], [71, 'Fixed: 100'], [72, 'Fixed: 64']] }, ROUTES = list(['Main L-R', 'Aux1 Mono', 'Aux2 Mono', 'Aux1-2']), PARTS = list(['Upper', 'Lower', 'Upper and Lower']), SENDS = list(['Off', 'On', 'Inverted']);
const make = (section, group) => (id, label, at, o = {}) => ({ key: id, label, offset: at, section, group, ...o }), sw = { options: SW, control: 'switch' };
const mode = (d) => d[226], FILE = ' (file)';

// ------------------------------------------------------------------ organ
const TW = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"], VX = ["16'", "8'", "4'", "2'", 'II', 'III', 'IV', 'Sine', 'Triangle'], FARF = ["Bass 16'", "Strings 16'", "Flute 8'", "Oboe 8'", "Trumpet 8'", "Strings 8'", "Flute 4'", "Strings 4'", "2 2/3'"];
/** The registers of the pipe organs: Upper and Lower. */
const PIPES = [
  [["Bourdon 16'", "Diapason 8'", "Gedackt 8'", "Unda Maris 8' II", "Principal 4'", "Flöte Douce 4'", "Block Flöte 2'", 'Mixture IV', "Oboe 8'"], ["Principal 16'", "Principal 8'", "Holzflöte 8'", "Rohrflöte 8'", "Octave 4'", "Spitzflöte 4'", "Superoctave 2'", 'Mixture V', "Trompete 8'"]],
  [["Quintaton 16'", "Principal 8'", "Flûte Traverse 8'", "Voix Céleste 8' II", "Gemshorn 4'", "Flûte Octaviante 4'", "Octavin 2'", 'Cymbale III', "Hautbois 8'"], ["Montre 16'", "Montre 8'", "Flûte Harmonique 8'", "Bourdon 8'", "Prestant 4'", "Flûte Harmonique 4'", "Doublette 2'", 'Plein Jeu IV', "Trompette 8'"]],
  [["Lieblich Gedackt 16'", "Geigen Diapason 8'", "Rohrflute 8'", "Celeste 8' II", "Octave 4'", "Flute Octaviante 4'", "Flautino 2'", 'Cymbale III', "Oboe 8'"], ["Double Diapason 16'", "Diapason 8'", "Claribel Flute 8'", "Doppel Flute 8'", "Principal 4'", "Flute 4'", "Fifteenth 2'", 'Mixture IV', "Trumpet 8'"]],
], PEDALS = [["Subbass 16'", "Posaune 16'"], ["Soubasse 16'", "Bombarde 16'"], ["Subbass 16'", "Trombone 16'"]];
/** Pipe and Farf registers are on from the middle down. */
const tab = { format: (v) => (v > 63 ? 'On' : 'Off') };
export function drawbarName(d, set, i) { const m = Math.min(10, d[89]), low = set && mode(d) ? 1 : 0; return m < 6 ? TW[i] : m < 9 ? PIPES[m - 6][low][i] : m === 9 ? FARF[i] : VX[i]; }
const bar = (set, i) => make('organ', `Drawbars ${'AB'[set]}`)(`bar${'AB'[set]}${i}`, TW[i], 617 + 9 * set + i, { ...plain, control: 'drawbar', cc: 12 + 9 * set + i, dynamic: (d) => ({ label: drawbarName(d, set, i), ...(d[89] > 5 && d[89] < 10 ? tab : {}) }) });
function organ() {
  const o = make('organ', 'Organ'), f = make('organ', `Organ${FILE}`), p = make('organ', 'Percussion'), pf = make('organ', `Percussion${FILE}`), v = make('organ', 'Vibrato and chorus'), r = make('organ', 'Rotary'), rf = make('organ', `Rotary${FILE}`), c = make('organ', `Rotary cabinet${FILE}`);
  const own = (id, label, at, x) => c(id, label, at, { ...x, dynamic: (d) => (d[142] ? { hidden: true } : {}) }), db = dB;
  return [
    o('organ.on', 'Plays', 90, { ...sw, cc: 33 }), o('organ.model', 'Model', 89, { options: list(F.ORGANS), cc: 35, relayout: true, set: (d, x) => { d[89] = x; d[615] = F.organKind(x); } }), o('organ.volume', 'Volume', 92, { ...plain, control: 'fader', cc: 34 }), o('organ.click', 'Key click', 96, { ...ten, cc: 36 }), o('organ.crosstalk', 'Crosstalk', 97, { ...ten, cc: 37 }),
    ...[0, 1].flatMap((s) => upTo(9).map((i) => bar(s, i))),
    p('perc.on', 'Percussion', 219, { ...sw, cc: 39 }), p('perc.soft', 'Volume', 221, { options: list(['Normal', 'Soft']), cc: 40 }), p('perc.fast', 'Decay', 223, { options: list(['Slow', 'Fast']), cc: 41 }), p('perc.third', 'Harmonic', 220, { options: list(['Second', 'Third']), cc: 42 }),
    pf('perc.amount', 'Volume amount', 222, plain), pf('perc.time', 'Decay time', 224, plain), pf('perc.one', "Drawbar 1'", 225, { ...sw, help: "Off: the 1' drawbar is silent while the percussion is on, as on the original" }),
    v('vc.upper', 'Upper', 138, { ...sw, cc: 43 }), v('vc.lower', 'Lower', 139, { ...sw, cc: 44 }), v('vc.type', 'Type', 140, { options: [[4, 'V1'], [0, 'V2'], [2, 'V3'], [5, 'C1'], [1, 'C2'], [3, 'C3']], cc: 45 }), v('vc.preset', 'Preset', 137, { options: list(['Type A', 'Type B', 'Type C', 'Type D']), cc: 46 }),
    r('rotary.on', 'Rotary', 141, { ...sw, cc: 47 }), r('rotary.fast', 'Speed', 143, { options: list(['Slow', 'Fast']), cc: 49 }), r('rotary.stop', 'Slow is', 144, { options: list(['Slow', 'Stopped']), cc: 49 }), r('rotary.drive', 'Drive', 145, { ...ten, cc: 48 }),
    f('organ.route', 'Output', 91, { options: ROUTES }), f('organ.send', 'Reverb send', 93, { ...ten, help: 'Not in use while the organ goes through the MFX' }), f('organ.reverb', 'Reverb', 105, { options: list(['Before the rotary', 'After the rotary']) }), f('organ.octaveU', 'Octave Upper', 94, octaves), f('organ.octaveL', 'Octave Lower', 95, octaves),
    f('organ.release', 'Click on release', 103, ten), f('organ.dirt', 'Click dirt', 104, { min: 0, max: 4, format: (x) => String(x + 1) }), f('organ.hum', 'Hum', 98, ten), f('organ.preamp', 'Preamp AO-28', 99, ten), f('organ.compress', 'Key compress', 100, ten), f('organ.swell', 'Swell at minimum', 101, { options: list(['Mute', 'Classic']) }), f('organ.exp', 'Expression changes', 102, { options: list(['Swell', 'Volume']) }),
    rf('rotary.preset', 'Preset', 142, { options: list(['Custom', 'Classic Rear', 'Classic Front', 'Side Wide', 'Rear Mono', 'Front Mono', 'Rear Drum Ste', 'Studio Rear', 'Stage Rear']), relayout: true }), rf('rotary.direct', 'Direct level', 146, ten), rf('rotary.memphis', 'Memphis style', 147, sw), rf('rotary.position', 'Stop position', 148, { options: list(['Free', 'Rear', 'Front', 'Auto']) }),
    own('cab.model', 'Model', 149, { options: list(['Model A', 'Model B', 'Model C']) }), own('cab.level', 'Output level', 150, { ...plain, format: (x) => { const t = ((x / 127) * 12 - 6).toFixed(1).replace('-0.0', '0.0'); return `${Number(t) > 0 ? '+' : ''}${t} dB`; } }), own('cab.balance', 'Drum/horn balance', 151, percent(0, 100)), own('cab.mic', 'Microphones', 160, { options: list(['Rear 90', 'Front 90', 'Side 180', 'Rear Mono', 'Front Mono', 'Rear Drum St', 'Rear 60 Far', 'Rear 60']) }),
    ...[['horn', 'Horn', 152], ['drum', 'Drum', 156]].flatMap(([k, n, at]) => [own(`cab.${k}Slow`, `${n} slow`, at, { min: 0, max: 120, format: (x) => `${(Math.floor(300 + x * 2.5) / 10).toFixed(1)} RPM` }), own(`cab.${k}Fast`, `${n} fast`, at + 1, { min: 0, max: 120, format: (x) => `${(360 + x / 2).toFixed(1)} RPM` }), own(`cab.${k}Rise`, `${n} rise time`, at + 2, percent(50, 150)), own(`cab.${k}Fall`, `${n} fall time`, at + 3, percent(50, 150))]),
    own('cab.low', 'EQ low', 161, db), own('cab.mid', 'EQ mid', 162, db), own('cab.high', 'EQ high', 163, db),
  ];
}

// ------------------------------------------------------------------ sounds and pedals
function sound(s) {
  const b = F.SOUND_AT[s], n = 70 + 32 * s, id = (k) => `s${s + 1}.${k}`, w = (group) => { const m = make(`sound${s + 1}`, group); return (k, label, i, o) => m(id(k), label, b + i, o); }, o = w('Sound'), e = w('Filter and envelope'), f = w(`Sound${FILE}`), names = (d) => F.TIMBRES[Math.min(5, d[b])][1];
  const help = 'A new sound starts with its own values, as on the unit', control = (k, i) => o(k, k === 'one' ? 'Control 1' : 'Control 2', 14 + i, { ...ten, cc: n + 10 + i, dynamic: (d) => ({ label: F.controlsOf(d[b], d[b + 1])[i][0] }) });
  return [
    o('on', 'Plays', 2, { ...sw, cc: n }), o('category', 'Category', 0, { options: list(F.TIMBRES.map((t) => t[0])), cc: n + 2, help, relayout: true, set: (d, v) => { if (d[b] !== v) F.putTimbre(d, b, v, 0); } }),
    o('timbre', 'Sound', 1, { cc: n + 3, help, relayout: true, options: list(F.TIMBRES[0][1]), dynamic: (d) => ({ options: list(names(d)) }), set: (d, v) => { if (d[b + 1] !== v) F.putTimbre(d, b, d[b], v); } }),
    o('volume', 'Volume', 4, { ...plain, control: 'fader', cc: n + 1 }), o('send', 'Reverb send', 13, { ...ten, cc: n + 9, help: 'Only with the output Main L-R, and not while the sound goes through the MFX' }), control('one', 0), control('two', 1), o('brilliance', 'Brilliance', 16, { ...middle, cc: n + 12 }),
    ...[['cutoff', 'Cutoff'], ['resonance', 'Resonance'], ['attack', 'Attack'], ['decay', 'Decay'], ['release', 'Release']].map(([k, l], i) => e(k, l, 8 + i, { ...middle, cc: n + 4 + i, ...(i < 2 && { dynamic: (d) => ({ hidden: F.fixedFilter(d[b], d[b + 1]) }) }) })),
    f('route', 'Output', 3, { options: ROUTES }), f('octave', 'Octave shift', 5, octaves), f('detune', 'Detune', 6, { min: 14, max: 114, help: 'Cents', format: (v) => signed(v - 64) }), f('velocity', 'Velocity sensitivity', 7, VELOCITY),
  ];
}
function pedals() {
  const o = make('pedals', 'Pedals'), f = make('pedals', `Pedals${FILE}`), m = make('pedals', `To Manual${FILE}`), names = (d) => (d[108] > 0 && d[108] < 4 ? PEDALS[d[108] - 1] : ["16'", "8'"]);
  return [
    o('ped.on', 'Plays', 109, { ...sw, cc: 115 }), o('ped.model', 'Model', 108, { options: list(F.BASSES), cc: 117, relayout: true, help: 'A new model starts with cutoff 5.0 and sustain 0.0, as on the unit', set: (d, v) => { if (d[108] !== v) { d[108] = v; d[616] = F.bassKind(v); d[114] = 64; d[115] = 0; } } }), o('ped.volume', 'Volume', 111, { ...plain, control: 'fader', cc: 116 }),
    o('ped.cutoff', 'Cutoff', 114, { ...ten, cc: 118, dynamic: (d) => ({ hidden: d[108] < 7 }) }), o('ped.sustain', 'Sustain', 115, { ...plain, cc: 119, format: (v) => `${ten.format(v)} ${v > 12 ? 'Mono' : 'Poly'}` }),
    ...[0, 1].map((i) => make('pedals', 'Pedal drawbars')(`barP${i}`, ["16'", "8'"][i], 635 + i, { ...plain, control: 'drawbar', cc: 30 + i, bar: 'brown', dynamic: (d) => ({ label: names(d)[i], ...(d[108] > 0 && d[108] < 5 ? tab : {}) }) })),
    f('ped.route', 'Output', 110, { options: list(['Main L-R', 'Organ, Lower V/C', 'Pedals']) }), f('ped.send', 'Reverb send', 112, { ...ten, help: 'Not in use while the pedals go through the MFX' }), f('ped.octave', 'Octave shift', 113, octaves), f('ped.velocity', 'Velocity sensitivity', 121, VELOCITY), f('ped.thud', 'Thud key', 119, { min: 35, max: 67, format: (v) => (v === 35 ? 'Leftmost' : keyName(v)) }), f('ped.thudTime', 'Thud time', 120, { options: list(['Until pressed', 'Short', 'Medium', 'Long']) }),
    m('ped.manual', 'Mode', 116, { options: list(['Layer', 'Split']), help: 'How the pedals sound on the keyboard when Pedals is "Manual" (Keyboard)' }), m('ped.high', 'Highest key', 117, { min: 36, max: 67, format: keyName }), m('ped.manualVel', 'Fixed velocity', 118, { ...plain, format: (v) => (v ? String(v) : 'Off') }),
  ];
}

// ------------------------------------------------------------------ effects
const AMOUNT = ['LFO depth', 'Dry/wet', 'Dry/wet', 'Feedback', 'Resonance', 'Drive', 'Dry/wet', 'Dry/wet', 'Mid gain', 'Mid gain', 'EQ 2 gain', 'Threshold', 'Drive'], SPEED = { options: list(['Slow', 'Brake', 'Fast']) };
const amount = (v) => (v > 7 && v < 11 ? dB : v === 11 ? { min: 79, max: 127, format: (x) => `${x - 127} dB` } : ten), time = { ...plain, format: (v) => `${F.TIMES[v]} ms` };
function rate(d, b) { const v = F.effectOf(d, b); return v === 4 ? [['Control', plain], ['LFO speed', ten], ['Sensitivity', ten]][Math.min(2, d[b + 7])] : v === 5 ? ['Treble', dB] : v === 6 ? ['Time', time] : v === 7 ? ['Frequency and LFO speed', ten] : v < 8 ? ['LFO speed', ten] : v < 10 ? ['Mid frequency', hz(23, 108)] : v === 10 ? ['EQ 4 gain', dB] : v === 11 ? ['Output level', plain] : ['Speed', SPEED]; }
const q = { options: list(Q) }, LOW = hz(16, 56), MID = hz(23, 108), HIGH = hz(84, 120);
/** What an effect has besides, by its number: byte, name, values. The equalizers with the preset "Custom" only. */
const MORE = {
  5: { 18: ['Bass', dB], 19: ['Middle', dB] },
  8: { 10: ['Low gain', dB], 11: ['Low frequency', LOW], 14: ['Mid Q', q], 15: ['High gain', dB], 16: ['High frequency', HIGH] },
  9: { 10: ['Low gain', dB], 11: ['Low frequency', LOW], 14: ['Mid Q', q], 15: ['Mid 2 gain', dB], 16: ['Mid 2 frequency', MID], 17: ['Mid 2 Q', q], 18: ['Mid 3 gain', dB], 19: ['Mid 3 frequency', MID], 20: ['Mid 3 Q', q], 21: ['High gain', dB], 22: ['High frequency', HIGH] },
  10: { 10: ['EQ 1 gain', dB], 12: ['EQ 3 gain', dB], 14: ['EQ 5 gain', dB] },
}, PLACES = [...new Set(Object.values(MORE).flatMap((m) => Object.keys(m).map(Number)))].sort((x, y) => x - y);
const SOURCES = ['None', 'Organ', 'Sound 1', 'Sound 2', 'Pedals', 'Sound 1-2', 'All'];
function effect(id, label, cc) {
  const b = F.FX[id], w = (group) => { const m = make('effects', group); return (k, l, i, o) => m(`${id}.${k}`, l, b + i, o); }, o = w(label), f = w(`${label}${FILE}`), kind = (d) => F.effectOf(d, b), clean = { options: undefined, format: undefined, min: undefined, max: undefined };
  return [
    o('on', label, 0, { ...sw, cc: cc[0] }), o('type', 'Effect', 2, { options: list(F.EFFECTS.map((e) => e[0])), cc: cc[1], relayout: true, get: (d) => kind(d), set: (d, v) => { if (kind(d) !== v) F.putEffect(d, b, v); } }),
    o('preset', 'Preset', 3, { cc: cc[2], options: list(F.EFFECTS[0][1]), dynamic: (d) => ({ options: list(F.EFFECTS[kind(d)][1]) }), help: 'A preset brings its own values, as on the unit', relayout: true, set: (d, v) => { if (d[b + 3] !== v) F.putPreset(d, b, v); } }),
    o('amount', 'Amount', 5, { min: 0, max: 127, cc: cc[3], dynamic: (d) => ({ label: AMOUNT[kind(d)], ...clean, ...amount(kind(d)) }) }), o('rate', 'Rate', 6, { min: 0, max: 127, cc: cc[4], dynamic: (d) => { const [l, x] = rate(d, b); return { label: l, ...clean, ...x }; } }),
    f('source', 'Source', 1, { options: list(id === 'mfx' ? SOURCES : SOURCES.slice(0, 5)) }), ...(id === 'mfx' ? [f('send', 'Reverb send', 4, ten)] : []),
    ...PLACES.map((i) => f(`x${i}`, 'More', i, { min: 0, max: 127, dynamic: (d) => { const k = kind(d), x = MORE[k]?.[i]; return x && (k === 5 || !d[b + 3]) ? { label: x[0], ...clean, ...x[1] } : { hidden: true }; } })),
  ];
}
function reverb() {
  const o = make('effects', 'Reverb'), f = make('effects', `Reverb${FILE}`);
  return [o('reverb.on', 'Reverb', 124, { ...sw, cc: 89 }), o('reverb.type', 'Type', 125, { options: list(F.REVERBS), cc: 90 }), o('reverb.mix', 'Dry/wet', 126, { ...ten, cc: 91 }), f('reverb.time', 'Time', 127, ten), f('reverb.damp', 'High damp', 128, ten), f('reverb.low', 'EQ low', 129, dB), f('reverb.high', 'EQ high', 130, dB)];
}

// ------------------------------------------------------------------ keyboard, zones, controllers
function keyboard() {
  const k = make('keyboard', `Keyboard${FILE}`), r = make('keyboard', `Key ranges${FILE}`), t = make('keyboard', `Transpose${FILE}`), p = make('keyboard', `Panel${FILE}`), parts = { options: PARTS, dynamic: (d) => (mode(d) ? {} : { hidden: true }) };
  return [
    k('key.mode', 'Mode', 226, { options: list(['Single', 'Split', 'Dual']), relayout: true, help: 'Dual: a second keyboard at the MIDI input plays the other part' }), k('key.split', 'Split point', 227, { ...key, dynamic: (d) => (mode(d) === 1 ? {} : { hidden: true }) }), k('key.organ', 'Organ', 228, parts), k('key.s1', 'Sound 1', 229, parts), k('key.s2', 'Sound 2', 230, parts), k('key.pedals', 'Pedals', 231, { options: list(['MIDI', 'Manual']), help: 'Manual: the pedals sound on the keyboard' }),
    ...['Organ', 'Sound 1', 'Sound 2', 'External 1', 'External 2'].flatMap((n, i) => [[0, 'lowest', (m) => m !== 1], [1, 'highest', (m) => m !== 1], [2, 'Lower lowest', (m) => m === 2], [3, 'Lower highest', (m) => m === 2]].map(([j, l, when]) => r(`range${i}.${j}`, `${n} ${l}`, 588 + 4 * i + j, { ...key, dynamic: (d) => (when(mode(d)) ? {} : { hidden: true }) }))),
    t('trans.on', 'Transpose', 638, sw), t('trans.by', 'Transpose by', 639, { min: 58, max: 70, format: (v) => signed(v - 64), help: 'Semitones' }), t('trans.octave', 'Keyboard octave', 641, { min: 62, max: 66, format: (v) => signed(v - 64) }),
    ...[['A', 608], ['B', 609]].flatMap(([s, at]) => [p(`set${s}`, `Set ${s} plays`, at, { options: list(['The stored drawbars', "The panel's drawbars"]) }), p(`set${s}.for`, `Set ${s} is for`, at + 2, { options: list(['Organ', 'Sound 1', 'Sound 2']) })]),
    p('panel.fx', 'Effect controls', 612, { options: list(['IFX 1', 'IFX 2', 'MFX']) }), p('panel.view', 'Display', 640, { options: list(['Sections', 'External zones']) }),
  ];
}
const GM = 'Acoustic Grand|Bright Acoustic|Electric Grand|Honky-Tonk|Electric Piano 1|Electric Piano 2|Harpsichord|Clavinet|Celesta|Glockenspiel|Music Box|Vibraphone|Marimba|Xylophone|Tubular Bells|Dulcimer|Drawbar Organ|Percussive Organ|Rock Organ|Church Organ|Reed Organ|Accordion|Harmonica|Bandoneon|Nylon Guitar|Steel Guitar|Jazz Guitar|Clean Guitar|Muted Guitar|Overdrive Guitar|Distortion Guitar|Gtr Harmonics|Acoustic Bass|Finger Bass|Picked Bass|Fretless Bass|Slap Bass 1|Slap Bass 2|Synth Bass 1|Synth Bass 2|Violin|Viola|Cello|Contrabass|Tremolo Strings|Pizzicato Str|Orchestral Str|Timpani|Str Ensemble 1|Str Ensemble 2|SynthStrings 1|SynthStrings 2|Choir Aahs|Voice Oohs|Synth Voice|Orchestra Hit|Trumpet|Trombone|Tuba|Muted Trumpet|French Horn|Brass Section|SynthBrass 1|SynthBrass 2|Soprano Sax|Alto Sax|Tenor Sax|Baritone Sax|Oboe|English Horn|Bassoon|Clarinet|Piccolo|Flute|Recorder|Pan Flute|Blown Bottle|Skakuhachi|Whistle|Ocarina|Square Lead|Sawtooth Lead|Calliope Lead|Chiff Lead|Charang Lead|Voice Lead|Fifths Lead|Bass & Lead|New age Pad|Warm Pad|Polysynth Pad|Choir Pad|Bowed Pad|Metallic Pad|Halo Pad|Sweep Pad|Rain|Soundtrack|Crystal|Atmosphere|Brightness|Goblins|Echoes|Sci-fi|Sitar|Banjo|Shamisen|Koto|Kalimba|Bagpipe|Fiddle|Shanai|Tinkle Bell|Agogo|Steel Drums|Woodblock|Taiko Drum|Melodic Tom|Synth Drum|Reverse Cymbal|Guitar Noise|Breath Noise|Seashore|Bird Tweet|Telephone Ring|Helicopter|Applause|Gunshot'.split('|');
function zones() {
  return upTo(3).flatMap((z) => {
    const b = F.ZONE_AT[z], m = make('zones', `Zone ${z + 1}${FILE}`), o = (k, label, i, x) => m(`z${z + 1}.${k}`, label, b + i, x);
    return [o('on', 'Plays', 0, sw), o('part', 'Part', 1, { options: PARTS, dynamic: (d) => (mode(d) ? {} : { hidden: true }) }), o('volume', 'Volume', 2, offOr()), o('port', 'Output', 3, { options: list(['MIDI', 'USB']) }), o('channel', 'Channel', 4, { options: upTo(16).map((i) => [i, String(i + 1)]) }), o('octave', 'Octave shift', 5, octaves),
      o('program', 'Program', 6, { options: [[0, 'Off'], ...GM.map((n, i) => [i + 1, `${i + 1} ${n}`])] }), o('msb', 'Bank MSB', 7, { options: [[0, 'Off'], ...upTo(128).map((i) => [i + 1, String(i)])] }), o('lsb', 'Bank LSB', 8, { options: [[0, 'Off'], ...upTo(128).map((i) => [i + 1, String(i)])] })];
  });
}
const CONTROLS = ['Off', 'Expression', 'Modulation', 'IFX 1 amount', 'IFX 1 rate', 'IFX 2 amount', 'IFX 2 rate', 'MFX amount', 'MFX rate', 'Reverb dry/wet', 'Reverb send', 'Rotary drive', 'Rotary speed', 'Filter cutoff', 'Filter resonance', 'Control 1', 'Control 2', 'Brilliance'];
const SWITCHES = ['Off', 'Rotary speed', 'Rotary on', 'V/C Upper', 'V/C Lower', 'Reverb on', 'Percussion on', 'Pedals thud', 'IFX 1 on', 'IFX 1 tap', 'IFX 2 on', 'IFX 2 tap', 'MFX on', 'MFX tap', 'Section on', 'Damper', 'Sostenuto', 'Soft'];
function controllers() {
  const card = (id, label) => make('controllers', `${label}${FILE}`), to = (c, id, b, o, first) => ['Sound 1', 'Sound 2', 'Organ', 'Pedals', 'Zone 1', 'Zone 2', 'Zone 3'].map((n, i) => c(`${id}.${i}`, `To ${n}`, b + i, i === 2 && first ? { options: first } : o));
  const bend = card('bend', 'Pitch bend'), wheel = card('wheel', 'Modulation wheel'), damper = card('damper', 'Damper pedal'), exp = card('exp', 'Expression pedal'), foot = card('foot', 'Foot control'), button = card('button', 'Foot switch'), send = { options: SENDS };
  return [
    bend('bend.range', 'Range', 169, { min: 1, max: 24, help: 'Semitones' }), ...to(bend, 'bend', 170, sw), wheel('wheel.does', 'Changes', 177, { options: list(CONTROLS) }), wheel('wheel.min', 'Minimum', 178, plain), wheel('wheel.max', 'Maximum', 179, plain), ...to(wheel, 'wheel', 180, send),
    ...to(damper, 'damper', 187, sw, list(['Off', 'Holds Upper', 'Holds Lower', 'Holds both'])), exp('exp.min', 'Minimum', 637, plain), ...to(exp, 'exp', 194, send), foot('foot.does', 'Changes', 201, { options: list(CONTROLS) }), foot('foot.min', 'Minimum', 202, plain), foot('foot.max', 'Maximum', 203, plain), ...to(foot, 'foot', 204, send),
    button('button.does', 'Changes', 211, { options: list(SWITCHES) }), ...to(button, 'button', 212, sw),
  ];
}
export const SECTIONS = [['organ', 'Organ'], ['sound1', 'Sound 1'], ['sound2', 'Sound 2'], ['pedals', 'Pedals'], ['effects', 'Effects'], ['keyboard', 'Keyboard'], ['zones', 'Zones'], ['controllers', 'Wheels and pedals']].map(([key, label]) => ({ key, label }));
export const programParams = () => [...organ(), ...sound(0), ...sound(1), ...pedals(), ...effect('ifx1', 'IFX 1', [53, 54, 55, 56, 57]), ...effect('ifx2', 'IFX 2', [59, 60, 61, 62, 63]), ...effect('mfx', 'MFX', [85, 86, 87, 93, 94]), ...reverb(), ...keyboard(), ...zones(), ...controllers()];

// ------------------------------------------------------------------ general settings
const CCS = { 0: 'Bank MSB', 1: 'Mod. wheel', 2: 'Breath', 4: 'Foot', 5: 'Portamento time', 6: 'Data MSB', 7: 'Volume', 8: 'Balance', 10: 'Pan', 11: 'Expression', 32: 'Bank LSB', 64: 'Damper', 65: 'Portamento', 66: 'Sostenuto', 67: 'Soft', 71: 'Resonance', 72: 'Release', 73: 'Attack', 74: 'Cutoff', 75: 'Decay', 91: 'Reverb send', 93: 'Chorus send' };
export function settingsParams() {
  const card = (group) => (id, label, S, o) => ({ key: id, label, offset: S - 0x25dc, group, ...o }), t = card('Tuning and keyboard'), e = card('Master equalizer'), m = card('MIDI'), p = card('Pedals'), r = card('Rotary speaker'), u = card('Utility'), x = card('External drawbars'), shelf = (d) => (d[5] ? {} : { hidden: true });
  const channel = { options: [[0, 'Off'], ...upTo(16).map((i) => [i + 1, `MIDI ${i + 1}`]), ...upTo(16).map((i) => [i + 17, `USB ${i + 1}`])] }, ways = { options: list(['Off', 'Send and receive', 'Send', 'Receive']) }, hold = { options: list(['Reset', 'Hold']) }, polarity = { options: list(['Auto', 'Open', 'Closed']) }, eq = { options: list(Q.slice(0, 11)) }, wiring = { options: list(['RTS', 'TRS']) };
  return [
    t('tune', 'Fine tuning', 0x25dd, { min: 14, max: 114, live: true, format: (v) => `${signed(v - 64)} (${(440 * 2 ** ((v - 64) / 1200)).toFixed(1)} Hz)`, help: 'Cents. The unit takes it over MIDI' }), t('transpose', 'Transpose', 0x25dc, { min: 58, max: 70, format: (v) => signed(v - 64), help: 'Semitones' }), t('octave', 'Keyboard octave', 0x25de, { min: 62, max: 66, format: (v) => signed(v - 64) }),
    t('curve', 'Velocity curve', 0x25df, { options: list(['Hard 2', 'Hard 1', 'Normal', 'Soft 1', 'Soft 2', 'Fixed']), relayout: true }), t('fixed', 'Fixed velocity', 0x25e0, { min: 1, max: 127, dynamic: (d) => (d[3] === 5 ? {} : { hidden: true }) }), t('trigger', 'Organ keys', 0x2617, { options: list(['Trigger low', 'Trigger high']) }),
    e('eq.type', 'Low and high', 0x25e1, { options: list(['Shelving', 'Peaking']), relayout: true }), e('eq.low', 'Low frequency', 0x25e2, hz(23, 48)), e('eq.lowQ', 'Low Q', 0x25e3, { ...eq, dynamic: shelf }), e('eq.mid', 'Mid frequency', 0x25e4, hz(48, 88)), e('eq.midQ', 'Mid Q', 0x25e5, eq), e('eq.high', 'High frequency', 0x25e6, hz(88, 111)), e('eq.highQ', 'High Q', 0x25e7, { ...eq, dynamic: shelf }),
    m('midi.global', 'Global channel', 0x25e8, channel), m('midi.local', 'Local control', 0x25e9, sw), m('midi.dual', 'Dual keyboard channel', 0x25ea, channel), m('midi.role', 'Dual keyboard plays', 0x25eb, { options: list(['Upper', 'Lower']) }), m('midi.pedals', 'Pedals channel', 0x25ed, channel), m('midi.program', 'Program changes', 0x25ef, ways), m('midi.cc', 'Controllers', 0x25f0, ways), m('midi.trans', 'Send transpose and octave', 0x25ee, sw), m('midi.thru', 'Soft thru', 0x25f2, { options: list(['Off', 'MIDI In to MIDI Out', 'MIDI In to USB', 'USB to MIDI Out']) }), m('midi.extra', 'Rotary extra CC', 0x262e, { options: list(['Off', 'Vortex/SpinT']) }),
    p('ped.rotary', 'Rotary switch', 0x25f3, { options: list(['Rotary speed', 'Program +/-']) }), p('ped.rotaryMode', 'Rotary switch mode', 0x25f4, { options: list(['Toggle A-B', 'Toggle B-A', 'Hold A-B', 'Hold B-A']) }), p('ped.rotaryPol', 'Rotary switch polarity', 0x25f5, polarity), p('ped.damper', 'Damper', 0x2605, { options: list(['Half damper', 'Switch']) }), p('ped.damperPol', 'Damper polarity', 0x2606, { options: [[0, 'Auto'], [1, 'Open or Type 1'], [2, 'Closed or Type 2']] }), p('ped.exp', 'Expression pedal', 0x25f6, wiring), p('ped.switchPol', 'Foot switch polarity', 0x2607, polarity), p('ped.foot', 'Foot control', 0x25f9, wiring),
    r('rot.source', 'Source', 0x2614, { options: list(['Organ', 'Main L-R']) }), r('rot.gain', 'Output gain', 0x2615, { options: list(['-6 dB', '0 dB', '+6 dB']) }),
    u('ut.confirm', 'Confirm programs', 0x2608, sw), u('ut.notes', 'All notes off with a new program', 0x260f, sw), u('ut.exp', 'Expression with a new program', 0x2610, hold), u('ut.wheel', 'Modulation with a new program', 0x2613, hold), u('ut.damper', 'Damper with a new program', 0x2612, hold), u('ut.foot', 'Foot control with a new program', 0x2611, hold), u('ut.catch', 'Drawbars catch', 0x2618, { options: list(['Off', 'Organ', 'Sounds', 'All']) }), u('ut.pedals', 'Pedal drawbars with a new program', 0x2619, { options: list(['Program', 'Hold']) }),
    u('ut.octave', 'Octave buttons', 0x2616, { options: list(['Octave down and up', 'Set A and B']) }), u('ut.trans', 'Transpose and octave', 0x25f1, { options: list(['Global', 'With the program']) }), u('ut.contrast', 'Display contrast', 0x2609, { min: 0, max: 7, format: (v) => String(v + 1) }), u('ut.leds', 'LED brightness', 0x260a, { min: 0, max: 7, format: (v) => String(v + 1) }), u('ut.usb', 'USB to device', 0x260b, { options: list(['Flash drive', 'Charger']) }), u('ut.audio', 'USB audio level', 0x260c, plain), u('ut.lock', 'Memory lock', 0x260d, sw), u('ut.power', 'Auto power off', 0x260e, { options: list(['Off', '30 min', '120 min']) }),
    ...upTo(20).map((i) => x(`ext${i}`, i < 9 ? `Set A, ${i + 1}` : i < 18 ? `Set B, ${i - 8}` : `Pedals, ${i - 17}`, 0x261a + i, { options: [[0, 'Off'], ...upTo(120).map((c) => [c + 1, `CC ${c}${CCS[c] ? ` ${CCS[c]}` : ''}`])] })),
  ];
}

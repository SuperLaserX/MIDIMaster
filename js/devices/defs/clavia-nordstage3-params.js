// Nord Stage 3: the controls of a program, in the order of its panel. Names, lists and texts are the ones of its display
// (docs/devices/clavia-nordstage3.md); bits: clavia-nordstage3-data.js.
import * as D from './clavia-nordstage3-data.js';
import { CATEGORIES } from './clavia-nordstage2-data.js';
import { SHOW } from './clavia-nordwave2-data.js';

const { P, SLOTS } = D, F = P.F, range = (n) => Array.from({ length: n }, (_, i) => i), rd = (d, k) => P.read(d, k);
const named = (list) => list.map((l, i) => [i, l]), signed = (v) => (v > 0 ? `+${v}` : String(v)), hide = { hidden: true };
const lamp = { options: named(['Off', 'On']), control: 'switch' };
const sizeOf = (t) => { const m = /-?\d+(\.\d+)?/.exec(String(t).replace(',', '.')); return m ? Number(m[0]) * (/kHz|\d\s*s$/i.test(t) ? 1000 : 1) : null; };
/** What the user types goes to the nearest value whose text it is: 440 Hz, 1.2 s, -3.5. */
const reader = (texts, lo = 0) => (t) => { const same = texts.findIndex((x) => x.toLowerCase() === String(t).trim().toLowerCase()); if (same >= 0) return same + lo; const n = sizeOf(t); if (n === null) return null; let best = -1; texts.forEach((x, i) => { const s = sizeOf(x); if (s !== null && (best < 0 || Math.abs(s - n) < Math.abs(sizeOf(texts[best]) - n))) best = i; }); return best < 0 ? null : best + lo; };
const show = (texts, lo = 0) => ({ format: (v) => texts[v - lo] ?? String(v), parse: reader(texts, lo) });
const TEN = show(D.TEN), DB = show(range(121).map((i) => SHOW.db(i - 60)), -60);
export const MORPHS = ['Wheel', 'A.Touch', 'Ctrl.Pedal'];
const SOURCES = { options: named(['Organ', 'Piano', 'Synth']) };
const BARS = [
  ['Sub', 'Sub3', 'Fund', '2nd', '3rd', '4th', '5th', '6th', '8th'], ['16 ft', '8 ft', '4 ft', '2 ft', 'II', 'III', 'IV', 'Soft', 'Bright'],
  ['Bass 16', 'Strings 16', 'Flute 8', 'Oboe 8', 'Trumpet 8', 'Strings 8', 'Flute 4', 'Strings 4', '2 2/3'], ...[0, 1].map(() => ['16 ft', '5 1/3 ft', '8 ft', '4 ft', '2 2/3 ft', '2 ft', '1 3/5 ft', '1 1/3 ft', '1 ft']),
];
/** Timbre of an acoustic or digital piano, of an electric piano, of a Clavinet. */
const TIMBRE = [['None', 'Soft', 'Mid', 'Bright'], ['None', 'Soft', 'Mid', 'Bright', 'Dyno 1', 'Dyno 2'], ['None', 'Soft', 'Treble', 'Soft+Treble', 'Brilliant', 'Soft+Brilliant', 'Treble+Brilliant', 'Soft+Treble+Brilliant']];
export const G = {
  about: 'Program', panels: 'Panels', zones: 'Keyboard Zones', tempo: 'Master Clock and Transpose', shared: 'Both panels', rotor: 'Rotary Speaker', out: 'Outputs',
  organ: 'Organ', bars: 'Drawbars', perc: 'Percussion', vib: 'Vibrato', piano: 'Piano', synth: 'Synth', preset: 'Synth Preset', osc: 'Oscillator', filter: 'Filter', mod: 'Mod Envelope', amp: 'Amp Envelope', voice: 'Voice', lfo: 'LFO', arp: 'Arpeggiator',
  fx1: 'Effect 1', fx2: 'Effect 2', delay: 'Delay', sim: 'Amp Sim / EQ', comp: 'Compressor', verb: 'Reverb', ext: 'Extern', extValues: 'Extern Values', extSend: 'Extern Sends',
};
const morphGroup = (n) => `Morph: ${MORPHS[n]}`;
const FILE_ONLY = 'In the program only: it has no control change';

/** Adds controls to `out`; keys without the letter of the panel. */
function adder(out, slot, section) {
  return (id, label, group, more = {}) => {
    const f = F[id + slot] ?? F[more.field + slot], live = f.cc !== null && f.cc < 128 && !more.field;
    out.push({
      key: id + slot, label, group, section, offset: f.at >> 3, ...(more.options ? {} : { min: f.lo, max: f.hi }), get: (d) => P.read(d, f.key), set: (d, v) => P.write(d, f.key, v), ...more,
      help: [more.help, live ? `Control change ${f.cc}` : id === 'delRate' ? 'In the program only: its control change 94 reaches only the slowest tempos' : FILE_ONLY].filter(Boolean).join('. '),
    });
  };
}
const only = (when, more = {}) => ({ ...more, dynamic: (d) => (when(d) ? more.dynamic?.(d) ?? {} : hide) });
const id32 = (key, slot, help) => ({ control: 'number', input: 'number', min: 0, max: 0xffffffff, generator: false, noRandom: true, get: (d) => P.read(d, key + slot) >>> 0, set: (d, v) => P.write(d, key + slot, Math.max(-0x7fffffff, v | 0)), help });
/** A rate: free, or a part of a bar with the Master Clock. */
const clocked = (clk, texts, division, last = 127) => { const free = show(texts), parts = range(128).map((v) => D.division(division, v)), beat = { format: (v) => parts[last > 127 ? v >> 7 : v], parse: (t) => { const n = parts.findIndex((x) => x.toLowerCase() === String(t).trim().toLowerCase()); return n < 0 ? null : last > 127 ? n << 7 : n; } }; return { ...(last > 127 ? texts : free), dynamic: (d) => (rd(d, clk) ? beat : {}) }; };
const DELAY = { format: (v) => `${Math.round(D.delayMs(v))} ms`, parse: (t) => { const n = sizeOf(t); if (n === null) return null; let lo = 0, hi = 16383; while (lo < hi) { const m = (lo + hi) >> 1; if (D.delayMs(m) > n) lo = m + 1; else hi = m; } return lo; } };

const twoWay = (left, right) => { const t = range(121).map((i) => (i === 60 ? '0.0' : `${i < 60 ? left : right} ${(Math.abs(i - 60) / 6).toFixed(1)}`)); return { format: (v) => t[v + 60], parse: (s) => { const same = t.findIndex((x) => x.toLowerCase() === String(s).trim().toLowerCase()); if (same >= 0) return same - 60; const n = sizeOf(s); return n === null ? null : Math.max(-60, Math.min(60, Math.round(n * 6) * (new RegExp(`^\\s*${left}`, 'i').test(s) ? -1 : 1))); } }; };
const bankOf = (d, s) => rd(d, `bank${s}`), waveList = (b) => (D.WAVES[b] ?? range(D.WAVE_COUNT[b]).map((i) => String(i + 1)));
const placeOfPreset = (i) => `${Math.floor(i / 50) + 1}:${String((i % 50) + 1).padStart(2, '0')}`;

function synthParams(out, s) {
  const add = adder(out, s, `synth${s}`), g = (k) => (d) => rd(d, k + s), config = g('config'), noId = (d) => P.write(d, `sampleId${s}`, 0);
  add('bank', 'Waveform', G.osc, { options: named(D.OSC_BANKS), relayout: true, set: (d, v) => { P.write(d, `bank${s}`, v); if (rd(d, `wave${s}`) >= D.WAVE_COUNT[v]) P.write(d, `wave${s}`, 0); noId(d); } });
  add('wave', 'Select', G.osc, { control: 'list', options: named(D.WAVES[0]), relayout: true, dynamic: (d) => ({ options: named(waveList(bankOf(d, s))) }), get: (d) => Math.min(rd(d, `wave${s}`), D.WAVE_COUNT[bankOf(d, s)] - 1), set: (d, v) => { P.write(d, `wave${s}`, v); noId(d); }, help: 'Super waves and samples by number: the unit does not send their names. From 129 on: in the program only' });
  add('sampleId', 'Sample ID', G.osc, only((d) => bankOf(d, s) === 4, id32('sampleId', s, 'The number that names the sample. 0: by its place in the list')));
  add('config', 'Configuration', G.osc, { control: 'list', options: named(D.CONFIGS), relayout: true, dynamic: (d) => (bankOf(d, s) < 3 ? {} : { options: named(D.CONFIGS).filter(([v]) => v === config(d) || ![1, 2, 3, 4, 12, 13].includes(v)) }) });
  add('pitch', 'Osc 2 / Pitch', G.osc, { ...show(range(61).map((i) => `${signed(i - 12)} semi`)), dynamic: (d) => ([0, 1, 2, 3, 10].includes(config(d)) ? hide : {}), help: 'The second oscillator against the first' });
  add('ctrl', 'Osc Ctrl', G.osc, only((d) => config(d) > 0, { dynamic: (d) => { const t = range(128).map((v) => D.ctrlText(config(d), v)); return { format: (v) => t[v], parse: reader(t), label: { 4: 'Fine Detune' }[config(d)] ?? 'Osc Ctrl' }; }, help: 'What it changes depends on the configuration' }));
  add('oscMod', 'Osc Modulation', G.osc, { ...twoWay('LFO', 'Env'), help: 'Left of the middle the LFO moves Osc Ctrl, right of it the Mod Envelope' });
  add('fast', 'Fast Attack', G.osc, { ...lamp, help: 'For samples: without the slow start' });
  add('filter', 'Type', G.filter, { options: named(['LP12', 'LP24', 'Mini Moog', 'LP+HP', 'BP24', 'HP24']) });
  add('freq', 'Frequency', G.filter, show(D.CUTOFF)); add('res', 'Resonance', G.filter, TEN);
  add('track', 'KB Track', G.filter, { options: named(['Off', '1/3', '2/3', '1']) }); add('drive', 'Drive', G.filter, { options: named(['Off', '1', '2', '3']) });
  add('freqLfo', 'LFO Amount', G.filter, TEN); add('freqMod', 'Vel / Mod Env', G.filter, { ...twoWay('Vel', 'Env'), help: 'Left of the middle velocity moves the frequency, right of it the Mod Envelope' });
  add('modA', 'Attack', G.mod, show(D.ATTACK)); add('modD', 'Decay', G.mod, show(D.DECAY)); add('modR', 'Release', G.mod, show(D.MOD_RELEASE)); add('modVel', 'Velocity', G.mod, lamp);
  add('ampA', 'Attack', G.amp, show(D.ATTACK)); add('ampD', 'Decay', G.amp, { ...show(D.DECAY), help: 'Sustain: the level holds until the key is released' }); add('ampR', 'Release', G.amp, show(D.RELEASE)); add('ampVel', 'Velocity', G.amp, { options: named(['Off', '1', '2', '3']) });
  add('lfoWave', 'Wave', G.lfo, { options: named(['Triangle', 'Saw', 'Neg Saw', 'Square', 'S/H']) }); add('lfoRate', 'Rate', G.lfo, clocked(`lfoClk${s}`, D.LFO_RATE, D.CLOCK.lfo)); add('lfoClk', 'Master Clock', G.lfo, { ...lamp, relayout: true });
  add('voice', 'Mode', G.voice, { options: named(['Poly', 'Legato', 'Mono']) }); add('unison', 'Unison', G.voice, { options: named(['Off', '1', '2', '3']) }); add('glide', 'Glide', G.voice, TEN); add('vibrato', 'Vibrato', G.voice, { options: named(['Off', 'Delay 1', 'Delay 2', 'Delay 3', 'Wheel', 'After Touch']) });
  add('arpOn', 'Run', G.arp, lamp); add('hold', 'KB Hold', G.arp, lamp); add('arpDir', 'Pattern', G.arp, { options: named(['Up', 'Down', 'Up/Down', 'Random']) }); add('arpRange', 'Range', G.arp, { options: named(['1 Octave', '2 Octaves', '3 Octaves', '4 Octaves']) });
  add('arpRate', 'Rate', G.arp, clocked(`arpClk${s}`, D.ARP, D.CLOCK.arp)); add('arpClk', 'Master Clock', G.arp, { ...lamp, relayout: true }); add('arpSync', 'KB Sync', G.arp, lamp);
}

/** Morph amounts of [id, label, texts(d)?, shown(d)?], one group a source. */
function morphParams(out, s, list) {
  for (const n of range(3)) for (const [id, label, texts, when] of list) {
    const f = F[id + s], { top } = f.morph[n];
    out.push({
      key: `m${'WTP'[n]}${id}${s}`, morph: n, label, group: morphGroup(n), section: `morph${s}`, offset: f.morph[n].at >> 3, min: -top, max: top, format: signed,
      get: (d) => Math.max(-top, Math.min(top, P.morph(d, f.key, n))), set: (d, v) => P.setMorph(d, f.key, n, v),
      dynamic: (d) => { if (when && !when(d)) return hide; const t = texts?.(d); return t ? { format: (v) => (v ? `${signed(v)}: ${t(Math.max(f.lo, Math.min(f.hi, rd(d, f.key) + v)))}` : '0') } : {}; },
    });
  }
}

function slotParams(out, s) {
  const g = (k) => (d) => rd(d, k + s), model = g('organ'), sec = (k) => adder(out, s, k + s), two = (d) => (g('organPreset')(d) & 1 ? 'II' : 'I');
  const part = (k, group, stick) => {
    const add = sec(k);
    add(`${k}On`, 'On', group, lamp); if (k !== 'extern') add(`${k}Level`, 'Level', group, show(D.LEVEL));
    add(`${k}Zone`, 'KB Zone', group, { control: 'list', options: named(D.ZONES), help: 'The keyboard zones this section plays in. Off: Dual KB plays it' }); add(`${k}Oct`, 'Octave Shift', group, { options: range(13).map((i) => [i - 6, signed(i - 6)]) });
    if (stick) add(`${k}Stick`, 'PStick', group, { ...lamp, help: 'The pitch stick bends this section' });
    add(`${k}Sust`, 'Sustped', group, { ...lamp, help: 'The sustain pedal works on this section' });
    return add;
  };
  let add = part('organ', G.organ, false);
  add('organ', 'Model', G.organ, { options: named(D.MODELS), relayout: true });
  add('organPreset', 'Preset', G.organ, { options: named(['Preset I', 'Preset II', 'Preset I, Drawbar Live', 'Preset II, Drawbar Live']), relayout: true, help: 'Drawbar Live: the real drawbars of the Compact model set the sound' });
  const rocker = { format: (v) => (v > 4 ? `On (${v})` : `Off (${v})`), parse: (t) => (/^\s*on/i.test(t) ? 8 : /^\s*off/i.test(t) ? 0 : /^\s*[0-8]\s*$/.test(t) ? Number(t) : null) };
  for (const x of ['I', 'II']) {
    range(9).forEach((n) => { const at = `bar${n + 1}${x}`; add(at, `Drawbar ${n + 1}`, G.bars, only((d) => two(d) === x, { control: 'fader', dynamic: (d) => ({ label: BARS[model(d)]?.[n], ...(model(d) === 2 ? rocker : {}) }) })); });
    add(`vib${x}`, 'On', G.vib, only((d) => two(d) === x, { ...lamp, help: 'With Pipe 2: less exact tuning' }));
    const b3 = (d) => two(d) === x && model(d) === 0;
    add(`perc${x}`, 'Percussion', G.perc, only(b3, lamp)); add(`percThird${x}`, 'Harmonic', G.perc, only(b3, { options: named(['Second', 'Third']) })); add(`percFast${x}`, 'Decay', G.perc, only(b3, { options: named(['Slow', 'Fast']) })); add(`percSoft${x}`, 'Volume', G.perc, only(b3, { options: named(['Hard', 'Soft']) }));
  }
  add = part('piano', G.piano, true);
  const noId = (k) => (d, v) => { P.write(d, k + s, v); P.write(d, `pianoId${s}`, 0); };
  add('type', 'Type', G.piano, { options: named(D.PIANOS), relayout: true, set: noId('type') }); add('model', 'Model', G.piano, { control: 'list', options: range(20).map((i) => [i, String(i + 1)]), set: noId('model'), help: 'By number: the unit does not send the names' });
  add('variation', 'Variation', G.piano, { options: range(4).map((i) => [i, String(i + 1)]), set: noId('variation'), dynamic: (d) => (g('type')(d) === 3 ? { options: named(['A: neck', 'B: bridge', 'C: both, in phase', 'D: both, out of phase']) } : {}), help: 'Of a Clavinet: its pick-ups' });
  add('pianoId', 'Piano ID', G.piano, id32('pianoId', s, 'The number that names the piano. 0: by its type and model'));
  add('touch', 'Kbd Touch', G.piano, { options: named(['Normal', '1', '2', '3']) }); add('acoustics', 'Acoustics', G.piano, { options: named(['Off', 'String Res', 'Soft Release', 'String+Soft']) }); add('pedalNoise', 'Pedal Noise', G.piano, { ...lamp, help: 'Heard with a Nord Triple Pedal' });
  add('pianoEq', 'Timbre', G.piano, { control: 'list', options: named(TIMBRE[0]), dynamic: (d) => { const t = TIMBRE[{ 2: 1, 3: 2 }[g('type')(d)] ?? 0], v = g('pianoEq')(d); return { options: v < t.length ? named(t) : [...named(t), [v, `${t[v % t.length]} (${v})`]] }; } });
  add = part('synth', G.synth, true);
  add('preset', 'Preset Place', G.synth, { control: 'list', options: range(800).map((i) => [i, placeOfPreset(i)]), help: 'Where the synth sound came from: bank and number' });
  synthParams(out, s);
  add = sec('fx');
  const same = (d) => (k) => g(k)(d);
  add('rotOn', 'On', G.rotor, lamp); add('rotSrc', 'Source', G.rotor, SOURCES);
  add('fx1On', 'On', G.fx1, lamp); add('fx1Src', 'Source', G.fx1, SOURCES); add('fx1Type', 'Type', G.fx1, { options: named(D.FX1) }); add('fx1Rate', 'Rate', G.fx1, clocked(`fx1Clk${s}`, D.TEN, D.CLOCK.fx)); add('fx1Clk', 'Master Clock', G.fx1, { ...lamp, relayout: true }); add('fx1Amt', 'Amount', G.fx1, TEN);
  add('fx2On', 'On', G.fx2, lamp); add('fx2Src', 'Source', G.fx2, SOURCES); add('fx2Type', 'Type', G.fx2, { options: named(D.FX2) }); add('fx2Rate', 'Rate', G.fx2, TEN); add('fx2Amt', 'Amount', G.fx2, TEN);
  add('ampOn', 'On', G.sim, lamp); add('ampSrc', 'Source', G.sim, SOURCES); add('ampType', 'Type', G.sim, { options: named(D.AMPS), relayout: true }); add('ampDrive', 'Drive', G.sim, TEN);
  const lowpass = (d) => same(d)('ampType') > 3;
  add('high', 'Treble', G.sim, DB); add('mid', 'Mid / Resonance', G.sim, DB); add('midFreq', 'Mid Freq', G.sim, { ...show(D.MID), dynamic: (d) => (lowpass(d) ? { label: 'Frequency' } : {}) }); add('low', 'Bass', G.sim, DB);
  add('delOn', 'On', G.delay, lamp); add('delSrc', 'Source', G.delay, SOURCES); add('delRate', 'Tempo', G.delay, clocked(`delClk${s}`, DELAY, D.CLOCK.delay, 16383)); add('delClk', 'Master Clock', G.delay, { ...lamp, relayout: true });
  add('delMix', 'Amount', G.delay, TEN); add('delFb', 'Feedback', G.delay, TEN); add('delFilter', 'Filter', G.delay, { options: named(['Bypass', 'LP', 'HP', 'BP']) }); add('pong', 'Ping Pong', G.delay, lamp); add('delMode', 'Mode', G.delay, { options: named(['Normal', 'Analog']) });
  add('compOn', 'On', G.comp, lamp); add('comp', 'Amount', G.comp, TEN); add('compFast', 'Response', G.comp, { options: named(['Normal', 'Fast']) });
  add('verbOn', 'On', G.verb, lamp); add('verb', 'Type', G.verb, { options: named(D.REVERBS) }); add('wet', 'Amount', G.verb, TEN); add('bright', 'Bright', G.verb, lamp);
  add('out', 'Output', G.out, { options: named(['1-2', '3-4', '3', '4', '1-4']), help: 'Used when Output Routing in the System menu is Program' }); add('sub', 'Sub Source', G.out, { options: named(['Off', 'Organ', 'Piano', 'Synth']), help: 'This section goes to outputs of its own' }); add('subDest', 'Sub Output', G.out, only((d) => g('sub')(d) > 0, { options: named(['1-2', '3-4', '3', '4']) }));

  add = part('extern', G.ext, true);
  add('extCh', 'Channel', G.ext, { control: 'list', options: range(17).map((i) => [i, i ? String(i) : 'Off']), help: 'Used when MIDI Channel Mode in the Extern menu is Per Program' }); add('extParam', 'Param Select', G.ext, { options: named(['MIDI CC', 'Program', 'Volume']), help: 'What the Extern knob sends' }); add('extCurve', 'Vel Curve', G.ext, { options: named(['Light', 'Medium', 'Heavy']) });
  const bank = { control: 'list', options: [[0, 'Off'], ...range(128).map((i) => [i + 1, String(i)])] };
  add('extProg', 'Program', G.extValues, { control: 'list', options: range(128).map((i) => [i, String(i)]), help: 'Of the instrument that Extern plays' }); add('extMsb', 'Bank MSB', G.extValues, bank); add('extLsb', 'Bank LSB', G.extValues, bank); add('extVol', 'Volume', G.extValues); add('extCc', 'CC Number', G.extValues, { control: 'cc' }); add('extVal', 'CC Value', G.extValues);
  for (const [id, label] of [['extProgLoad', 'Program on Load'], ['extVolLoad', 'Volume on Load'], ['extCcLoad', 'CC on Load'], ['extWheel', 'Wheel'], ['extTouch', 'After Touch'], ['extPedal', 'Control Pedal'], ['extSwell', 'Swell Pedal'], ['extVolPedal', 'Volume Pedal']]) add(id, label, G.extSend, lamp);

  const T = (list) => () => (v) => list[v], ten = T(D.TEN), level = T(D.LEVEL), rate = (clk, texts, div) => (d) => (v) => (g(clk)(d) ? D.division(div, v) : texts[v]);
  morphParams(out, s, [
    ['organLevel', 'Organ Level', level], ['pianoLevel', 'Piano Level', level], ['synthLevel', 'Synth Level', level],
    ...['I', 'II'].flatMap((x) => range(9).map((n) => [`bar${n + 1}${x}`, `Drawbar ${n + 1}`, () => String, (d) => two(d) === x])),
    ['arpRate', 'Arpeggiator Rate', rate('arpClk', D.ARP, D.CLOCK.arp)], ['lfoRate', 'LFO Rate', rate('lfoClk', D.LFO_RATE, D.CLOCK.lfo)], ['ctrl', 'Osc Ctrl', (d) => (v) => D.ctrlText(g('config')(d), v)], ['oscMod', 'Osc Modulation', () => (v) => twoWay('LFO', 'Env').format(v)],
    ['freq', 'Filter Frequency', T(D.CUTOFF)], ['res', 'Resonance', ten], ['freqLfo', 'Filter LFO Amount', ten], ['fx1Rate', 'Effect 1 Rate', rate('fx1Clk', D.TEN, D.CLOCK.fx)], ['fx1Amt', 'Effect 1 Amount', ten], ['fx2Amt', 'Effect 2 Amount', ten],
    ['delRate', 'Delay Tempo', (d) => (v) => (g('delClk')(d) ? D.division(D.CLOCK.delay, v >> 7) : DELAY.format(v))], ['delMix', 'Delay Amount', ten], ['delFb', 'Delay Feedback', ten], ['midFreq', 'Amp Mid Freq', T(D.MID)], ['ampDrive', 'Amp Drive', ten], ['wet', 'Reverb Amount', ten],
    ['extVal', 'Extern CC Value', () => String], ['extProg', 'Extern Program', () => String], ['extVol', 'Extern Volume', () => String],
  ]);
}

/** The name of the synth preset: eight numbers of four letters. */
export const presetName = (d, s) => { let t = ''; for (let n = 1; n < 9; n++) { let v = P.read(d, `n${n}${s}`) >>> 0; for (let i = 0; i < 4; i++) { const c = v & 255; if (!c) return t; t += String.fromCharCode(c); v >>>= 8; } } return t; };
export const setPresetName = (d, s, name) => { const t = String(name).replace(/[^ -~]/g, '').slice(0, 31); for (let n = 0; n < 8; n++) { let v = 0; for (let i = 3; i >= 0; i--) v = v * 256 + (t.charCodeAt(n * 4 + i) || 0); P.write(d, `n${n + 1}${s}`, v | 0); } };

function programParams(place) {
  const out = [], add = adder(out, '', 'common'), split = (d) => rd(d, 'split') === 1, zone = (id, more) => only((d) => split(d) && rd(d, `split${id}On`) === 1, more);
  out.push(place, { key: 'category', label: 'Category', group: G.about, section: 'common', offset: 16, options: CATEGORIES, generator: false, dynamic: (d) => (CATEGORIES.some(([v]) => v === d[16]) ? {} : { options: [[d[16], `No Cat (${d[16]})`], ...CATEGORIES] }), help: FILE_ONLY });
  add('panels', 'Panels On', G.panels, { options: [[1, 'A'], [2, 'B'], [3, 'A + B']], relayout: true, set: (d, v) => { P.write(d, 'panels', v); if (v < 3) P.write(d, 'focus', v - 1); } });
  add('focus', 'In Focus', G.panels, { options: named(['A', 'B']), set: (d, v) => { P.write(d, 'focus', v); if (!(rd(d, 'panels') & (v + 1))) P.write(d, 'panels', 3); }, help: 'The panel that the unit shows and that control changes reach' });
  add('dualKb', 'Dual KB', G.panels, { ...lamp, relayout: true, help: 'A second keyboard plays a part' }); add('dualStyle', 'Dual KB Style', G.panels, only((d) => rd(d, 'dualKb') === 1, { options: named(['Panel', 'Organ', 'Piano', 'Synth']) }));
  const zadd = adder(out, '', 'common');
  zadd('split', 'Split', G.zones, { ...lamp, relayout: true });
  for (const [id, label] of [['Low', 'Low'], ['Mid', 'Mid'], ['High', 'High']]) {
    zadd(`split${id}On`, `${label} Split`, G.zones, only(split, { ...lamp, relayout: true })); zadd(`split${id}`, `${label} Note`, G.zones, zone(id, { options: named(D.SPLITS) })); zadd(`width${id}`, `${label} Width`, G.zones, zone(id, { options: named(['1 key', '6 keys', '12 keys']), help: 'How wide the two zones fade into each other' }));
  }
  add('tempo', 'Tempo', G.tempo, { control: 'number', input: 'number', format: (v) => `${v} bpm`, parse: (t) => { const n = parseInt(t, 10); return Number.isFinite(n) ? Math.max(30, Math.min(240, n)) : null; } }); add('transOn', 'Transpose', G.tempo, lamp); add('trans', 'Transpose Amount', G.tempo, { options: range(13).map((i) => [i - 6, `${signed(i - 6)} semi`]) });
  add('bend', 'Synth Pitch Stick Range', G.shared, { control: 'list', options: named(D.BENDS) }); add('organStick', 'Organ PStick', G.shared, lamp); add('vibType', 'Organ Vibrato Type', G.shared, { options: named(['V1', 'C1', 'V2', 'C2', 'V3', 'C3']) }); add('detune', 'Piano Layer Detune', G.shared, { options: named(['Off', '1', '2', '3']) });
  add('rotSpeed', 'Speed', G.rotor, { options: [[0, 'Stop'], [1, 'Slow'], [2, 'Fast'], [3, 'Fast (3)']] }); add('rotDrive', 'Drive', G.rotor, TEN);
  for (const n of range(3)) out.push({ key: `m${'WTP'[n]}rotSpeed`, morph: n, label: `Speed by ${MORPHS[n]}`, group: G.rotor, section: 'common', offset: F.rotSpeed.morph[n].at >> 3, min: -3, max: 3, format: signed, get: (d) => P.morph(d, 'rotSpeed', n), set: (d, v) => P.setMorph(d, 'rotSpeed', n, v), help: FILE_ONLY });
  add('hornAngle', 'Horn Stopped At', G.rotor, { generator: false, help: 'The unit writes it' }); add('rotAngle', 'Rotor Stopped At', G.rotor, { generator: false, help: 'The unit writes it' });
  return out;
}
export const program = (place) => { const out = programParams(place); SLOTS.forEach((s) => slotParams(out, s)); return out; };

const TABS = [['organ', 'Organ'], ['piano', 'Piano'], ['synth', 'Synth'], ['fx', 'Effects'], ['extern', 'Extern'], ['morph', 'Morph']];
export const SECTIONS = [{ key: 'zones', label: 'Zones' }, { key: 'common', label: 'Common' }, ...SLOTS.flatMap((s) => TABS.map(([k, l]) => ({ key: k + s, label: `${l} ${s}` })))];
const MORPH_GROUPS = MORPHS.map((_, n) => morphGroup(n)), WIDE = new Set([G.bars, ...MORPH_GROUPS]);
export const LAYOUT = [...Object.values(G), ...MORPH_GROUPS].map((group) => (WIDE.has(group) ? { group, wide: true } : { group }));
export const GROUP_INFO = Object.fromEntries(MORPHS.map((_, n) => [morphGroup(n), { note: `How far each value moves with ${['the wheel at the top', 'full aftertouch', 'the control pedal pressed'][n]}. 0: not at all. In the program only: morphs have no control change.` }]));
export const PARTS = SLOTS.flatMap((s) => TABS.filter(([k]) => !['fx', 'morph'].includes(k)).map(([k, l]) => ({ key: k + s, id: k, slot: s, label: `${l} ${s}` })));

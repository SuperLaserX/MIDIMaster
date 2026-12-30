// Nord Stage 2 and 2 EX: the controls of a program and of a synth sound (bits: clavia-nordstage2-data.js). Names, lists and
// texts are the ones the OS shows (docs/devices/clavia-nordstage2.md).
import * as D from './clavia-nordstage2-data.js';
import * as T from './clavia-nordstage2-texts.js';

const { range, SLOTS } = D;
const named = (list) => list.map((l, i) => [i, l]);
const lamp = { options: named(['Off', 'On']), control: 'switch' };
const show = (list) => ({ format: (v) => list[v] ?? String(v) });
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const TEN = show(T.SCALE), DB = show(T.AMPEQ);
const hide = { hidden: true };
export const MODELS = ['B3', 'Vox', 'Farf'];
export const PIANOS = ['Grand', 'Upright', 'EPiano1', 'EPiano2', 'Clavinet', 'Harps'];
export const KINDS = ['Triangle', 'Saw', 'Pulse', 'Samples', 'FM', 'Wavetable'];
export const MORPHS = ['Wheel', 'A.Touch', 'Ctrl.Pedal'];
const SOURCES = { options: named(['Organ', 'Piano', 'Synth']) };
const SPLITS = ['F2', 'C3', 'F3', 'C4', 'F4', 'C5', 'F5', 'C6', 'F6', 'C7'];
export const ZONES = ['Lo', 'Lo+Up', 'Up', 'Up+Hi', 'Hi', 'All', 'Off'];
const BARS = [
  ['Sub', 'Sub3', 'Fund', '2nd', '3rd', '4th', '5th', '6th', '8th'],
  ['16Foot', '8Foot', '4Foot', '2Foot', 'II', 'III', 'IV', 'Sin', 'Tri'],
  ['Bass16', 'String16', 'Flute8', 'Oboe8', 'Trumpet8', 'String8', 'Flute4', 'String4', '2 2/3'],
];
const FX1 = ['Auto Pan', 'Tremolo', 'Ring Mod', 'Wah Wah', 'Auto Wah 1', 'Auto Wah 2'], FX2 = ['Phaser 1', 'Phaser 2', 'Flanger', 'Vibe', 'Chorus 1', 'Chorus 2'];

export const G = {
  about: 'Category', slots: 'Slots', zones: 'Keyboard Zones', tempo: 'Master Clock and Transpose', rotor: 'Rotary Speaker', rotorMorph: 'Rotor Speed Morph', comp: 'Compressor', verb: 'Reverb', out: 'Outputs',
  organ: 'Organ', bars: 'Drawbars', stops: 'Register Selectors', perc: 'Percussion', vib: 'Vibrato',
  piano: 'Piano', clav: 'Clavinet', synth: 'Synth', osc: 'Oscillator', filter: 'Filter', mod: 'Mod Envelope', amp: 'Amp Envelope', voice: 'Voice', lfo: 'LFO', arp: 'Arpeggiator',
  fx1: 'Effect 1', fx2: 'Effect 2', delay: 'Delay', sim: 'AmpSim Eq', ext: 'Extern', extValues: 'Extern Values', extSend: 'Extern Sends',
};
const morphGroup = (n) => `Morph: ${MORPHS[n]}`;

/** Adds controls of one slot ('' for the shared ones) to `out`; ids without the slot. */
function adder(out, F, slot, section) {
  return (id, label, group, more = {}) => {
    const f = F[id + slot] ?? F[more.field + slot];
    out.push({ key: id + slot, id: f.id, label, group, offset: f.at >> 3, ...(section ? { section } : {}), ...(more.options ? {} : { min: 0, max: f.max }), get: (d) => D.getBits(d, f), set: (d, v) => D.setBits(d, f, v), ...more });
  };
}
const reader = (F, slot) => (d, id) => D.read(d, id + slot, F);

const category = (more) => ({ key: 'category', id: 'category', label: 'Category', group: G.about, offset: 32, options: D.CATEGORIES, generator: false, dynamic: (d) => (D.CATEGORIES.some(([v]) => v === d[32]) ? {} : { options: [[d[32], `No Cat (${d[32]})`], ...D.CATEGORIES] }), get: (d) => d[32], set: (d, v) => { d[32] = v; }, ...more });

/** The controls whose place in the program follows another value: shown while `when` holds. */
const only = (when, more = {}) => ({ ...more, dynamic: (d) => (when(d) ? more.dynamic?.(d) ?? {} : hide) });

function synthParams(add, F, slot) {
  const rd = reader(F, slot), v = (id) => F[id + slot];
  const kind = (d) => rd(d, 'kind'), shape = (d) => D.shapeOf(kind(d), rd(d, 'wave'));
  const noId = (d) => D.setId(d, 's', slot, 0, F);
  add('kind', 'Waveform', G.osc, { options: named(KINDS), relayout: true, set: (d, x) => { D.setBits(d, v('kind'), x); if (rd(d, 'wave') >= D.WAVE_COUNT[x]) D.setBits(d, v('wave'), 0); } });
  add('wave', 'Select', G.osc, only((d) => kind(d) !== 3, { options: named(T.ANALOG[0]), relayout: true, dynamic: (d) => ({ options: named(T.wavesOf(kind(d)) || ['']) }), get: (d) => Math.min(rd(d, 'wave'), D.WAVE_COUNT[kind(d)] - 1) }));
  add('sample', 'Sample', G.osc, only((d) => kind(d) === 3, { field: 'wave', control: 'number', input: 'number', min: 1, max: 1000, generator: false, get: (d) => rd(d, 'wave') + 1, set: (d, x) => { D.setBits(d, v('wave'), x - 1); noId(d); }, help: 'Which of the samples in the unit. The unit does not tell their names over MIDI' }));
  add('sampleId', 'Sample ID', G.osc, only((d) => kind(d) === 3, { field: 's1', control: 'number', input: 'number', min: 0, max: 0xffffffff, generator: false, get: (d) => D.idOf(d, 's', slot, F), set: (d, x) => D.setId(d, 's', slot, x, F), help: 'The number that names the sample. The unit looks for this one first, wherever it is in the list. 0: it goes by Sample' }));
  add('shape', 'Shape', G.osc, only((d) => shape(d) === 'shape', { ...TEN, dynamic: (d) => (kind(d) === 4 ? { label: 'FM Amount' } : {}) }));
  add('pitch', 'Detune', G.osc, only((d) => shape(d) === 'pitch', { format: (x) => `${signed(x - 12)} semi`, help: 'The second oscillator against the first, in semitones' }));
  add('skip', 'Skip Attack', G.osc, only((d) => shape(d) === 'skip', { ...lamp, help: 'The sample starts after its attack' }));
  add('shapeMod', 'Shape Mod', G.osc, { ...show(T.twoWay('LFO')), help: 'Left of the middle the LFO moves Shape, right of it the Mod Envelope' });
  add('filter', 'Type', G.filter, { options: named(['LP 12dB/Oct', 'LP 24dB/Oct', 'Highpass', 'Notch', 'Bandpass']) });
  add('freq', 'Frequency', G.filter, show(T.FREQ));
  add('res', 'Resonance', G.filter, show(T.CUT));
  add('kbt', 'KBT', G.filter, { ...lamp, help: 'The frequency follows the keyboard' });
  add('freqLfo', 'Freq Mod 1 (LFO)', G.filter, show(T.CUT));
  add('freqEnv', 'Freq Mod 2', G.filter, { ...show(T.twoWay('Vel')), help: 'Left of the middle velocity moves the frequency, right of it the Mod Envelope' });
  for (const [k, group] of [['mod', G.mod], ['amp', G.amp]]) {
    add(`${k}A`, 'Attack', group, show(T.ATTACK)); add(`${k}D`, 'Decay', group, { ...show(T.DECAY), help: 'At the top the level holds until the key is released' });
    add(`${k}R`, 'Release', group, show(T.DECAY)); add(`${k}Vel`, 'Velocity', group, lamp);
  }
  add('lfoWave', 'Wave', G.lfo, { options: named(['Square', 'Sawtooth', 'Triangle', 'Sample&Hold']) });
  if (slot) {
    add('lfoClk', 'MstClk', G.lfo, { ...lamp, relayout: true, help: 'The LFO follows the Master Clock' });
    add('lfoDiv', 'MstClk Div', G.lfo, only((d) => rd(d, 'lfoClk'), { options: named(T.DIVISIONS) }));
    add('lfoRate', 'Rate', G.lfo, only((d) => !rd(d, 'lfoClk'), show(T.LFO)));
  } else add('lfoRate', 'Rate', G.lfo, show(T.LFO));
  add('voice', 'Mode', G.voice, { options: named(['Poly', 'Legato', 'Mono']) });
  add('unison', 'Unison', G.voice, { options: named(['Off', '1', '2', '3', 'Multi 1', 'Multi 2', 'Multi 3']) });
  add('glide', 'Glide Rate', G.voice, TEN);
  add('vibrato', 'Vibrato', G.voice, { options: named(['Off', 'Delayed 1', 'Delayed 2', 'Delayed 3', 'AfterTouch', 'Wheel']) });
}

/** Morph amounts of the values [id, label, shown(d)?, text list?] in one group for each source. */
function morphParams(out, F, slot, section, list) {
  for (const n of range(3)) for (const [id, label, when, text] of list) {
    const f = F[id + slot], m = f.morph[n];
    out.push({
      key: `m${['W', 'T', 'P'][n]}${id}${slot}`, id: f.id, morph: n, label, group: morphGroup(n), ...(section ? { section } : {}), offset: m.at >> 3, min: -f.max, max: f.max, format: signed,
      get: (d) => Math.max(-f.max, Math.min(f.max, D.getBits(d, m))), set: (d, v) => D.setBits(d, m, v),
      dynamic: (d) => (when && !when(d) ? hide : text ? { format: (v) => { const l = typeof text === 'function' ? text(d) : text; return v ? `${signed(v)}: ${l[Math.max(0, Math.min(f.max, D.getBits(d, f) + v))]}` : '0'; } } : {}),
    });
  }
}
const synthMorphs = (F, slot) => {
  const rd = reader(F, slot), at = (k) => (d) => D.shapeOf(rd(d, 'kind'), rd(d, 'wave')) === k;
  return [['shape', 'Shape', at('shape'), T.SCALE], ['pitch', 'Detune', at('pitch'), range(25).map((i) => signed(i - 12))], ['skip', 'Skip Attack', at('skip'), ['Off', 'On']], ['freq', 'Filter Frequency', null, T.FREQ]];
};

function slotParams(out, s) {
  const F = D.FIELDS, rd = reader(F, s), sec = (k) => adder(out, F, s, k + s), model = (d) => D.read(d, 'organ');
  const preset = (d) => (rd(d, `sel${'BVF'[model(d)]}`) ? 'II' : 'I');
  const octave = { options: range(14).map((i) => [i, signed(i - 7)]) };
  const zone = { options: named(ZONES), help: 'The keyboard zones this section plays in' };
  const part = (k, group, stick) => {
    const add = sec(k);
    add(`${k}On`, 'On', group, lamp);
    add(`${k}Level`, 'Level', group, k === 'extern' ? {} : show(T.LEVEL));
    // with fewer zones the unit offers fewer choices; another one that is stored stays to be seen
    add(`${k}Zone`, 'KB Zone', group, { ...zone, dynamic: (d) => { const z = D.read(d, 'zones'), now = rd(d, `${k}Zone`); return z === 2 ? {} : { options: named(ZONES).filter(([v]) => (z ? [0, 2, 5, 6] : [5, 6]).includes(v) || v === now) }; } });
    add(`${k}Oct`, 'Octave Shift', group, octave);
    if (stick) add(`${k}Stick`, 'PStick', group, { ...lamp, help: 'The pitch stick bends this section' });
    add(`${k}Sust`, 'Sustped', group, { ...lamp, help: 'The sustain pedal works on this section' });
    if (k !== 'extern') { add(`${k}Latch`, 'Latch Ped', group, { ...lamp, help: 'The latch pedal holds the notes down at that moment' }); add(`${k}Gate`, 'KB Gate', group, { ...lamp, help: 'While the latch pedal is down, the keyboard does not play this section' }); }
    return add;
  };
  // organ
  let add = part('organ', G.organ, false);
  MODELS.forEach((_, m) => {
    const l = 'BVF'[m], is = (d) => model(d) === m;
    add(`sel${l}`, 'Preset', G.organ, only(is, { options: named(['I', 'II']), relayout: true }));
    for (const two of ['I', 'II']) BARS[m].forEach((label, n) => add(`${l.toLowerCase()}${n + 1}${two}`, label, m < 2 ? G.bars : G.stops, only((d) => is(d) && preset(d) === two, m < 2 ? { control: 'fader' } : lamp)));
    if (!m) for (const two of ['I', 'II']) {
      add(`vibBOn${two}`, 'Vibrato', G.vib, only((d) => is(d) && preset(d) === two, lamp));
      add(`perc${two}`, 'Percussion', G.perc, only((d) => is(d) && preset(d) === two, { ...lamp, help: 'With both slots playing, only slot B has percussion' }));
    }
  });
  // what both slots share stands beside each slot's own
  const share = adder(out, F, '', `organ${s}`), both = (id, label, group, more) => { share(id, label, group, { ...more, help: more.help || 'Both slots share this' }); out[out.length - 1].key = id + s; };
  both('organ', 'Model', G.organ, { options: named(MODELS), relayout: true });
  const at = (m) => (d) => model(d) === m;
  both('organStick', 'PStick', G.organ, { ...lamp, help: 'The pitch stick bends the organ, in both slots' });
  both('vibB', 'Type', G.vib, only(at(0), { options: named(['V1', 'C1', 'V2', 'C2', 'V3', 'C3']) }));
  both('vibVOn', 'Vibrato', G.vib, only(at(1), lamp)); both('vibV', 'Type', G.vib, only(at(1), { options: named(['Less', 'More', 'Original']) }));
  both('vibFOn', 'Vibrato', G.vib, only(at(2), lamp)); both('vibF', 'Type', G.vib, only(at(2), { options: named(['Light/Slow', 'Light/Fast', 'Heavy/Slow', 'Heavy/Fast']) }));
  both('third', 'Harmonic', G.perc, only(at(0), { options: named(['2nd', '3rd']) }));
  both('fast', 'Decay', G.perc, only(at(0), { options: named(['Slow', 'Fast']) }));
  both('hard', 'Volume', G.perc, only(at(0), { options: named(['Soft', 'Hard']) }));

  // piano
  add = part('piano', G.piano, true);
  const clav = (d) => rd(d, 'type') === 4, noId = (d) => D.setId(d, 'p', s, 0);
  add('type', 'Type', G.piano, { options: named(PIANOS), relayout: true, set: (d, v) => { D.write(d, `type${s}`, v); noId(d); } });
  add('m', 'Model', G.piano, { control: 'list', options: range(50).map((i) => [i, String(i + 1)]), set: (d, v) => { D.write(d, `m${s}`, v); noId(d); }, help: 'Which piano of this type in the unit. The unit does not tell their names over MIDI' });
  add('pianoId', 'Piano ID', G.piano, { field: 'p1', control: 'number', input: 'number', min: 0, max: 0xffffffff, generator: false, get: (d) => D.idOf(d, 'p', s), set: (d, v) => D.setId(d, 'p', s, v), help: 'The number that names the piano. The unit looks for this one first, wherever it is in the list. 0: it goes by Type and Model' });
  add('dynamics', 'Dynamics', G.piano, { options: named(['Normal', '1', '2', '3']), help: 'Higher: loud notes come easier' });
  add('acoustics', 'Acoustic', G.piano, { options: named(['Off', 'StrRes', 'Release', 'Str+Rls']), help: 'String resonance and a longer release, for pianos that have them' });
  add('pedalNoise', 'Pedal Noise', G.piano, { ...lamp, help: 'Heard with a Nord Triple Pedal' });
  both('detune', 'Slot Detune', G.piano, { options: named(['Off', '1', '2', '3', '4']), help: 'Detunes the pianos of the two slots against each other' });
  out[out.length - 1].section = `piano${s}`;
  add('clavSel', 'Pick-up', G.clav, only(clav, { control: 'list', options: [...named(['A: neck', 'B: bridge', 'C: both, in phase', 'D: both, out of phase']), ...range(46).map((i) => [i + 4, String(i + 5)])], help: 'The unit\'s Clavinets have the first four' }));
  add('clavHigh', 'Clavinet EQ High', G.clav, only(clav, { options: named(['Off', 'Treble', 'Brilliant', 'Treb+Brill']) }));
  add('clavLow', 'Clavinet EQ Low', G.clav, only(clav, { options: named(['Off', 'Soft', 'Medium', 'Soft+Medium']) }));

  // synth
  add = part('synth', G.synth, true);
  synthParams(add, F, s);
  add('arpOn', 'Run', G.arp, lamp);
  add('arpHold', 'Hold', G.arp, { ...lamp, help: 'It goes on when the keys are released' });
  add('arpDir', 'Pattern', G.arp, { options: named(['Up', 'Down', 'Up/Down', 'Random']) });
  add('arpRange', 'Range', G.arp, { options: named(['1 Oct', '2 Oct', '3 Oct', '4 Oct']) });
  add('arpClk', 'MstClk', G.arp, { ...lamp, relayout: true, help: 'The arpeggiator follows the Master Clock' });
  add('arpDiv', 'MstClk Div', G.arp, only((d) => rd(d, 'arpClk'), { options: named(T.ARP_DIVISIONS), set: (d, v) => { if (rd(d, 'arpDiv') === v) return; D.write(d, `arpDiv${s}`, v); D.write(d, `arpRate${s}`, D.toCc(F.arpDivA, v)); } })); // one knob moves both (the same value again moves nothing: it is not sent either)
  add('arpRate', 'Rate', G.arp, only((d) => !rd(d, 'arpClk'), { ...show(T.ARP), max: 127, set: (d, v) => { if (rd(d, 'arpRate') === v) return; D.write(d, `arpRate${s}`, v); D.write(d, `arpDiv${s}`, D.fromCc(F.arpDivA, v)); } }));

  // effects
  add = sec('fx');
  const clocked = (k, group, div, rate) => {
    add(`${k}Clk`, 'MstClk', group, { ...lamp, relayout: true, help: 'The rate follows the Master Clock' });
    add(`${k}Div`, 'MstClk Div', group, only((d) => rd(d, `${k}Clk`), { options: named(div) }));
    add(`${k}Rate`, 'Rate', group, only((d) => !rd(d, `${k}Clk`), rate));
  };
  for (const [k, group, types] of [['fx1', G.fx1, FX1], ['fx2', G.fx2, FX2]]) {
    add(`${k}On`, 'On', group, lamp); add(`${k}Src`, 'Source', group, SOURCES); add(`${k}Type`, 'Type', group, { options: named(types) });
    clocked(k, group, T.DIVISIONS, {}); add(`${k}Amt`, 'Amount', group, TEN);
  }
  add('delOn', 'On', G.delay, lamp); add('delSrc', 'Source', G.delay, SOURCES); clocked('del', G.delay, T.DELAY_DIVISIONS, { ...show(T.DELAY), max: 127 });
  add('delAmt', 'Amount', G.delay, TEN); add('delFb', 'Feedback', G.delay, TEN); add('pong', 'Mode', G.delay, { options: named(['Normal', 'Ping Pong']) });
  add('ampOn', 'On', G.sim, lamp); add('ampSrc', 'Source', G.sim, SOURCES); add('ampType', 'Type', G.sim, { options: named(['Clean', 'Small', 'JC', 'Twin']) });
  add('drive', 'Drive', G.sim, TEN); add('high', 'Treble', G.sim, DB); add('mid', 'Mid', G.sim, DB); add('midFreq', 'Mid Freq', G.sim, show(T.MIDFREQ)); add('low', 'Bass', G.sim, DB);

  // extern
  add = part('extern', G.ext, true);
  add('extPort', 'Port', G.ext, { options: named(['MIDI', 'USB']), help: 'Used when Extern MIDI Mode in the Extern menu is Program' });
  add('extCh', 'Channel', G.ext, { options: range(16).map((i) => [i, String(i + 1)]), help: 'Used when Extern MIDI Mode in the Extern menu is Program' });
  add('extParam', 'Param Select', G.ext, { options: named(['CC Value', 'Prog Change', 'Volume']), help: 'What the Extern knob sends' });
  // a value and the mark whether it is sent, as the unit shows them: a number or Off
  const orOff = (id, label, plus = 0) => { const v = F[id + s], on = F[`${id}On${s}`]; add(id, label, G.extValues, { control: 'list', options: [[-1, 'Off'], ...range(128).map((i) => [i, String(i + plus)])], get: (d) => (D.getBits(d, on) ? D.getBits(d, v) : -1), set: (d, x) => { D.setBits(d, on, x < 0 ? 0 : 1); if (x >= 0) D.setBits(d, v, x); } }); };
  orOff('extVol', 'Volume'); orOff('extProg', 'Prog Change', 1); orOff('extB0', 'BankSel cc00'); orOff('extB32', 'BankSel cc32');
  add('extCc', 'CC Number', G.extValues, { control: 'cc' });
  orOff('extVal', 'CC Value');
  for (const [id, label] of [['extWheel', 'Send Wheel'], ['extTouch', 'Send A.Touch'], ['extPedal', 'Send CtrlPed'], ['extSwell', 'Send Swell']]) add(id, label, G.extSend, lamp);
  add('extCurve', 'Vel Curve', G.extSend, { options: named(['Soft', 'Norm', 'Hard']) });

  // morphs
  const clk = (k, on) => (d) => rd(d, `${k}Clk`) === on;
  const bars = MODELS.flatMap((_, m) => ['I', 'II'].flatMap((two) => BARS[m].map((l, n) => [`${'bvf'[m]}${n + 1}${two}`, l, (d) => model(d) === m && preset(d) === two, m === 2 ? ['Off', 'On'] : range(9).map(String)])));
  morphParams(out, F, s, `morph${s}`, [
    ['organLevel', 'Organ Level', null, T.LEVEL], ['pianoLevel', 'Piano Level', null, T.LEVEL], ['synthLevel', 'Synth Level', null, T.LEVEL], ['externLevel', 'Extern Level'], ...synthMorphs(F, s),
    ...[['fx1', 'Effect 1', T.DIVISIONS], ['fx2', 'Effect 2', T.DIVISIONS], ['del', 'Delay', T.DELAY_DIVISIONS]].flatMap(([k, l, div]) => [[`${k}Rate`, `${l} Rate`, clk(k, 0), k === 'del' ? T.DELAY : null], [`${k}Div`, `${l} MstClk Div`, clk(k, 1), div], [`${k}Amt`, `${l} Amount`, null, T.SCALE]]),
    ['extVol', 'Extern Volume'], ['extVal', 'Extern CC Value'], ...bars,
  ]);
}

function programParams() {
  const out = [], F = D.FIELDS, add = adder(out, F, '', 'common'), zones = (d) => D.read(d, 'zones');
  out.push(category({ section: 'common' }));
  add('playing', 'Playing', G.slots, {
    field: 'dual', options: [[0, 'Slot A'], [1, 'Slot B'], [2, 'A + B, A in focus'], [3, 'A + B, B in focus']], control: 'list', relayout: true,
    get: (d) => D.read(d, 'dual') * 2 + D.read(d, 'focus'), set: (d, v) => { D.write(d, 'dual', v >> 1); D.write(d, 'focus', v & 1); },
  });
  add('dualKb', 'Dual KB', G.slots, { ...lamp, help: 'Slot B is played from a second keyboard' });
  SLOTS.forEach((s) => { adder(out, F, s, 'common')('fxFocus', `Effect in focus, ${s}`, G.slots, { options: named(['Effect 1', 'Effect 2', 'Delay']), help: 'The effect that the panel\'s Rate and Amount knobs move' }); });
  add('zones', 'KB Zones', G.zones, { options: named(['1', '2', '3']), relayout: true });
  add('splitLo', 'Lo Split', G.zones, only((d) => zones(d) > 0, { options: named(SPLITS), help: 'Where the upper zone starts' }));
  add('splitHi', 'Hi Split', G.zones, only((d) => zones(d) === 2, { options: named(SPLITS), help: 'Where the high zone starts' }));
  add('tempo', 'Tempo', G.tempo, { control: 'number', input: 'number', min: 30, max: 240, get: (d) => D.read(d, 'tempo') + 30, set: (d, v) => D.write(d, 'tempo', v - 30), help: 'BPM' });
  add('transOn', 'Transpose', G.tempo, lamp);
  add('trans', 'Transpose Amount', G.tempo, { options: range(13).map((i) => [i, `${signed(i - 6)} semi`]) });
  add('rotOn', 'On', G.rotor, lamp); add('rotSrc', 'Source', G.rotor, SOURCES); add('rotDrive', 'Drive', G.rotor, TEN);
  add('rotFast', 'Speed', G.rotor, { options: named(['Slow / Stop', 'Fast']) }); add('rotStop', 'Stop Mode', G.rotor, { ...lamp, help: 'The slow speed stops the rotors' });
  add('y1', 'Horn Stopped At', G.rotor, { generator: false, help: 'Where the horn stood when it stopped: the unit writes it' });
  add('y2', 'Rotor Stopped At', G.rotor, { generator: false, help: 'Where the bass rotor stood when it stopped: the unit writes it' });
  add('rotWheel', 'Wheel', G.rotorMorph, lamp); add('rotTouch', 'A.Touch', G.rotorMorph, lamp); add('rotPedal', 'Ctrl.Pedal', G.rotorMorph, lamp);
  add('compOn', 'On', G.comp, lamp); add('comp', 'Amount', G.comp, TEN);
  add('verbOn', 'On', G.verb, lamp); add('verb', 'Type', G.verb, { options: named(['Room 1', 'Room 2', 'Stage 1', 'Stage 2', 'Hall 1', 'Hall 2']) }); add('wet', 'Dry/Wet', G.verb, TEN);
  SLOTS.forEach((s) => { const o = adder(out, F, s, 'common'); for (const k of ['Organ', 'Piano', 'Synth']) o(`out${k}`, `${k} ${s}`, G.out, { options: named(['1&2', '3&4', '3', '4']), help: 'Used when Output Routing in the System menu is Program' }); });
  return out;
}
export const PROGRAM = (() => { const out = programParams(); SLOTS.forEach((s) => slotParams(out, s)); return out; })();
export const SOUND = (() => { const out = [category({ help: 'Counts when the sound is stored' })], F = D.SOUND_FIELDS; synthParams(adder(out, F, '', null), F, ''); morphParams(out, F, '', null, synthMorphs(F, '')); return out; })();

const TABS = [['organ', 'Organ'], ['piano', 'Piano'], ['synth', 'Synth'], ['fx', 'Effects'], ['extern', 'Extern'], ['morph', 'Morph']];
export const SECTIONS = [{ key: 'zones', label: 'Zones' }, { key: 'common', label: 'Common' }, ...SLOTS.flatMap((s) => TABS.map(([k, l]) => ({ key: k + s, label: `${l} ${s}` })))];
const MORPH_GROUPS = MORPHS.map((_, n) => morphGroup(n)), WIDE = new Set([G.bars, ...MORPH_GROUPS]);
const cards = (names) => names.map((group) => (WIDE.has(group) ? { group, wide: true } : { group }));
export const LAYOUT = cards([...Object.values(G), ...MORPH_GROUPS]);
export const SOUND_LAYOUT = cards([G.about, G.osc, G.filter, G.mod, G.amp, G.lfo, G.voice, ...MORPH_GROUPS]);
export const GROUP_INFO = Object.fromEntries(MORPHS.map((_, n) => [morphGroup(n), { note: `How far each value moves with ${['the wheel at the top', 'full aftertouch', 'the control pedal pressed'][n]}. 0: not at all.` }]));
/** The eight sections of the parts table. */
export const PARTS = SLOTS.flatMap((s) => TABS.slice(0, 5).filter(([k]) => k !== 'fx').map(([k, l]) => ({ key: k + s, id: k, slot: s, label: `${l} ${s}` })));

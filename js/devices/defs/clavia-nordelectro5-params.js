// Nord Electro 5: the controls of a program (bits: clavia-nordelectro5-data.js). Names, lists and texts are the ones the OS
// shows (docs/devices/clavia-nordelectro5.md).
import * as D from './clavia-nordelectro5-data.js';
import * as T from './clavia-nordelectro5-texts.js';

const { range, read, write, organOf } = D;
const named = (list) => list.map((l, i) => [i, l]);
const lamp = { options: named(['Off', 'On']), control: 'switch' };
const show = (list) => ({ format: (v) => list[v] ?? String(v) });
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const TEN = show(T.SCALE), DB = show(T.AMPEQ);
export const PARTS = ['Lower', 'Upper'], ENGINES = ['Organ', 'Piano', 'Synth'];
export const MODELS = ['B3', 'B3 + Bass', 'Pipe', 'Vx', 'Farf'];
export const PIANOS = ['Grand', 'Upright', 'EPiano1', 'EPiano2', 'Clavinet', 'Harpsi'];
export const FX1 = ['Tremolo 1', 'Tremolo 2', 'Tremolo 3', 'Pan 1', 'Pan 2', 'Pan 3', 'WahWah', 'RingMod'], FX2 = ['Small Stone', 'Mu-Tron', 'Flanger', 'Chorus 1', 'Chorus 2', 'Vibe'];
export const AMPS = ['Dist', 'Small', 'JC', 'Twin', 'Rotary', 'Compressor'], REVERBS = ['Room', 'Stage Soft', 'Stage', 'Hall Soft', 'Hall'];
const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"];
const BARS = {
  b: FEET, p: FEET, v: ['16Foot', '8Foot', '4Foot', '2Foot', 'II', 'III', 'IV', 'Sin', 'Tri'],
  f: ['Bass16', 'String16', 'Flute8', 'Oboe8', 'Trumpet8', 'String8', 'Flute4', 'String4', '2 2/3'],
};
export const G = {
  part: 'Part', split: 'Keyboard Split', trans: 'Transpose', out: 'Mix and Gain', organ: 'Organ', vib: 'Vibrato / Chorus', perc: 'Percussion', one: 'Preset 1', two: 'Preset 2',
  piano: 'Piano', sample: 'Sample', env: 'Envelope', dyn: 'Dynamics', fx1: 'Effect 1', fx2: 'Effect 2', amp: 'Spkr / Comp', rotary: 'Rotary Speaker', delay: 'Delay', eq: 'EQ', verb: 'Reverb',
};
const PRESET = [G.one, G.two];

function build() {
  const out = [];
  const add = (section) => (id, label, group, more = {}) => {
    const f = D.FIELDS[more.field ?? id];
    out.push({ key: id, id: f.id, label, group, section, offset: f.at >> 3, ...(more.options ? {} : { min: 0, max: f.max }), get: (d) => D.getBits(d, f), set: (d, v) => D.setBits(d, f, v), ...more });
  };
  /** A control that shows while `when` holds. */
  const only = (when, more = {}) => ({ ...more, dynamic: (d) => (when(d) ? more.dynamic?.(d) ?? {} : { hidden: true }) });

  // parts
  PARTS.forEach((_, i) => {
    const a = add(`part${i}`), x = 'LU'[i], octave = { options: range(14).map((v) => [v, signed(v - 7)]) };
    a(`on${x}`, 'On', G.part, lamp);
    a(i ? 'upper' : 'lower', 'Engine', G.part, { options: named(ENGINES), help: 'Both parts use the same organ, piano and synth settings of the program' });
    a(`oct${x}`, 'Octave Shift', G.part, { ...octave, help: 'With KB Split the unit offers more octaves up or down than without' });
    a(`sust${x}`, 'SustPed', G.part, { ...lamp, help: 'The sustain pedal works on this part' });
    a(`ctrl${x}`, 'CtrlPed', G.part, { ...lamp, help: 'The control pedal is this part\'s volume' });
  });
  let a = add('common');
  a('split', 'KB Split', G.split, { ...lamp, relayout: true, help: 'Part Lower on the left, Part Upper on the right' });
  a('point', 'Split Point', G.split, only((d) => read(d, 'split') === 1, { options: named(['C3', 'F3', 'C4', 'F4', 'C5', 'F5', 'MIDI Upper']), help: 'MIDI Upper: Part Upper is played over MIDI only. It needs an Upper Split channel in the MIDI menu' }));
  a('transOn', 'Transpose', G.trans, lamp);
  a('trans', 'Amount', G.trans, { options: range(13).map((v) => [v, `${signed(v - 6)} semi`]) });
  a('mix', 'Part Mix', G.out, { ...show(T.MIX), help: 'The levels of Part Lower and Part Upper' });
  a('gain', 'Gain', G.out, { ...TEN, help: 'The volume of the program' });

  // organ
  a = add('organ');
  const at = (x) => (d) => organOf(d) === x;
  a('organ', 'Model', G.organ, { options: named(MODELS), relayout: true, help: 'B3 + Bass: with KB Split and Organ in both parts, Part Lower has the two bass drawbars' });
  for (const x of 'bpvf') {
    a(`sel${x}`, 'Preset', G.organ, only(at(x), {
      options: named(['1', '2']), relayout: true, set: (d, v) => { write(d, `sel${x}`, v); write(d, `sel${x}U`, v); },
      help: 'The drawbars that sound. With KB Split and Organ in both parts, Part Lower plays preset 1 and Part Upper preset 2',
    }));
  }
  a('live', 'Drwb Live', G.organ, { ...lamp, help: 'Electro 5D: the drawbars of the panel sound as they stand. The unit then writes them into preset 2' });
  for (const n of [1, 2]) {
    const g = PRESET[n - 1];
    for (const x of 'bpvf') {
      BARS[x].forEach((label, i) => a(`${x}${i + 1}${n}`, label, g, only(at(x), x === 'f'
        ? { ...lamp, get: (d) => (read(d, `f${i + 1}${n}`) > 3 ? 1 : 0), set: (d, v) => { const k = `f${i + 1}${n}`; if (read(d, k) > 3 !== v > 0) write(d, k, v ? 8 : 0); } } : { control: 'fader' })));
      if (x !== 'p') a(`${x}Vib${n}`, 'Vib/Chorus', g, only(at(x), lamp));
    }
    a(`perc${n}`, 'Percussion', g, only(at('b'), lamp));
    a(`bass1${n}`, "Bass 16'", g, only((d) => read(d, 'organ') === 1, { control: 'fader' })); a(`bass2${n}`, "Bass 8'", g, only((d) => read(d, 'organ') === 1, { control: 'fader' }));
  }
  a('vibB', 'Type', G.vib, only(at('b'), { options: named(['V1', 'C1', 'V2', 'C2', 'V3', 'C3']) }));
  a('vibV', 'Type', G.vib, only(at('v'), { options: named(['Less', 'More', 'Original']) }));
  a('vibF', 'Type', G.vib, only(at('f'), { options: named(['Light/Slow', 'Light/Fast', 'Heavy/Slow', 'Heavy/Fast']) }));
  a('third', 'Harmonic', G.perc, only(at('b'), { options: named(['2nd', '3rd']) }));
  a('level', 'Decay / Level', G.perc, only(at('b'), { options: named(['Slow/Norm', 'Fast/Norm', 'Slow/Soft', 'Fast/Soft']) }));

  // piano
  a = add('piano');
  const noId = (id) => ({ set: (d, v) => { write(d, id, v); D.setId(d, 'p', 0); } });
  a('type', 'Type', G.piano, { options: named(PIANOS), relayout: true, ...noId('type') });
  a('m', 'Model', G.piano, { control: 'list', options: range(50).map((i) => [i, String(i + 1)]), ...noId('m'), help: 'Which piano of this type in the unit. The unit does not tell their names over MIDI' });
  a('var', 'Pick-up', G.piano, only((d) => read(d, 'type') === 4, { control: 'list', options: range(50).map((i) => [i, String.fromCharCode(65 + i)]), ...noId('var'), help: 'The letter behind the Clavinet\'s name: A to D for the unit\'s own' }));
  a('pianoId', 'Piano ID', G.piano, { field: 'p1', control: 'number', input: 'number', min: 0, max: 0xffffffff, generator: false, get: (d) => D.idOf(d, 'p'), set: (d, v) => D.setId(d, 'p', v), help: 'The number that names the piano. The unit looks for this one first, wherever it is in the list. 0: it goes by Type and Model' });
  a('acoustics', 'Acoustics', G.piano, { options: named(['Off', 'StrRes', 'Release', 'Str+Rls']), help: 'String resonance and a longer release, for pianos that have them' });
  a('touch', 'Kbd Touch', G.piano, { options: named(['0', '1', '2', '3']), help: 'Higher: loud notes come easier' });
  a('mono', 'Mono', G.piano, { ...lamp, help: 'Stereo pianos play in mono' });

  // sample synth
  a = add('synth');
  a('sample', 'Sample', G.sample, { control: 'list', options: range(159).map((i) => [i, i < 99 ? String(i) : `${'ABCDEF'[Math.floor((i - 99) / 10)]}${(i - 99) % 10}`]), set: (d, v) => { write(d, 'sample', v); D.setId(d, 's', 0); }, help: 'Which sample in the unit, by its place in the list. The unit does not tell their names over MIDI' });
  a('sampleId', 'Sample ID', G.sample, { field: 's1', control: 'number', input: 'number', min: 0, max: 0xffffffff, generator: false, get: (d) => D.idOf(d, 's'), set: (d, v) => D.setId(d, 's', v), help: 'The number that names the sample. The unit looks for this one first, wherever it is in the list. 0: it goes by Sample' });
  a('attack', 'Attack', G.env, show(T.ATTACK));
  a('release', 'Decay / Release', G.env, { ...show(T.RELEASE), dynamic: (d) => ({ label: ['Decay', 'Decay / Release', 'Release'][Math.sign(read(d, 'release') - 64) + 1] }), help: 'Below the middle the sample decays while the key is held; above it, that is how long it sounds after the key' });
  a('dynamics', 'Dynamics', G.dyn, { options: named(['Off', '12dB', '24dB', '36dB']), help: 'How much softer a soft note is' });
  a('filVel', 'Filter Vel', G.dyn, { ...lamp, help: 'Soft notes sound darker' });

  // effects
  a = add('fx');
  const part = { options: named(['Part L', 'Part U']) };
  a('fx1On', 'On', G.fx1, lamp); a('fx1Part', 'Source', G.fx1, part); a('fx1', 'Type', G.fx1, { options: named(FX1) }); a('rate1', 'Rate', G.fx1, TEN); a('fx1Ped', 'PedCtrl', G.fx1, { ...lamp, help: 'The control pedal moves this effect' });
  a('fx2On', 'On', G.fx2, lamp); a('fx2Part', 'Source', G.fx2, part); a('fx2', 'Type', G.fx2, { options: named(FX2) });
  a('rate2', 'Rate', G.fx2, { dynamic: (d) => show(T.RATE2[Math.min(5, read(d, 'fx2'))]) }); a('deep', 'Deep', G.fx2, { ...lamp, help: 'A stronger effect' });
  a('ampOn', 'On', G.amp, lamp); a('ampPart', 'Source', G.amp, part); a('amp', 'Type', G.amp, { options: named(AMPS) });
  a('drive', 'Drive', G.amp, { ...TEN, dynamic: (d) => (read(d, 'amp') === 5 ? { label: 'Compression' } : {}) });
  a('fast', 'Speed', G.rotary, { options: named(['Slow', 'Fast']), dynamic: (d) => (read(d, 'stop') ? { options: named(['Stop', 'Fast']) } : {}) }); a('stop', 'Stop Mode', G.rotary, { ...lamp, relayout: true, help: 'The slow speed stops the rotors' });
  a('y1', 'Horn Stopped At', G.rotary, { generator: false, help: 'Where the horn stood when it stopped: the unit writes it' });
  a('y2', 'Rotor Stopped At', G.rotary, { generator: false, help: 'Where the bass rotor stood when it stopped: the unit writes it' });
  a('delOn', 'On', G.delay, lamp); a('delPart', 'Source', G.delay, part); a('tempo', 'Tempo', G.delay, show(T.TEMPO)); a('delWet', 'Dry/Wet', G.delay, TEN); a('feedback', 'Feedback', G.delay, { options: named(['0', '1', '2', '3']) }); a('pong', 'Ping Pong', G.delay, lamp);
  a('eqOn', 'On', G.eq, lamp); a('eqPart', 'Source', G.eq, { options: named(['Part L', 'Part U', 'Part L+U']) });
  a('treble', 'Treble', G.eq, DB); a('mid', 'Mid', G.eq, DB); a('midFreq', 'Mid Freq', G.eq, show(T.MIDFREQ)); a('bass', 'Bass', G.eq, DB);
  a('verbOn', 'On', G.verb, lamp); a('verb', 'Type', G.verb, { options: named(REVERBS) }); a('wet', 'Dry/Wet', G.verb, TEN);
  return out;
}
export const PROGRAM = build();
export const SECTIONS = [{ key: 'parts', label: 'Parts' }, { key: 'common', label: 'Common' }, ...PARTS.map((l, i) => ({ key: `part${i}`, label: `Part ${l}` })), { key: 'organ', label: 'Organ' }, { key: 'piano', label: 'Piano' }, { key: 'synth', label: 'Synth' }, { key: 'fx', label: 'Effects' }];
export const LAYOUT = Object.values(G).map((group) => (PRESET.includes(group) ? { group, wide: true } : { group }));
export const GROUP_INFO = {
  [G.one]: { note: 'Sounds when Preset is 1. With KB Split and Organ in both parts: Part Lower.' },
  [G.two]: { note: 'Sounds when Preset is 2. With KB Split and Organ in both parts: Part Upper.' },
};

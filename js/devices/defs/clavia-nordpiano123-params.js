// Nord Piano, Piano 2 and Piano 3: the controls of a program (bits: clavia-nordpiano123-data.js). Names and words are the ones
// that each unit's own text routines give (docs/devices/clavia-nordpiano123.md).
import { getBits, setBits, range } from './clavia-nordpiano123-data.js';
import { SCALE, ATTACK, AMPEQ, MIDFREQ, RELEASE, TEMPO } from './clavia-nordelectro5-texts.js';
import { DECAY } from './clavia-nordstage-texts.js';

const named = (list) => list.map((l, i) => [i, l]);
const lamp = { options: named(['Off', 'On']), control: 'switch' };
const show = (list) => ({ format: (v) => list[v] ?? String(v) });
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const TEN = show(SCALE);
// Piano: the gain of the EQ rests for nine steps in the middle, and the frequency goes up in two straight lines
const GAIN1 = range(128).map((v) => { const x = v < 60 ? v / 4 - 15 : v > 68 ? ((v - 68) * 15) / 59 : 0, t = Math.abs(x) * 10, n = t % 1 === 0.5 ? 2 * Math.round(t / 2) : Math.round(t); return `${x > 0 ? '+' : n ? '-' : ''}${(n / 10).toFixed(1)}dB`; }); // a half goes to the even tenth
const FREQ1 = range(128).map((v) => (v < 64 ? `${Math.round(200 + (v * 799) / 63)}Hz` : `${(1 + (v - 64) / 9).toFixed(1)}kHz`));
const LEVEL = range(128).map((v) => (v ? `${(40 * Math.log10(v / 127)).toFixed(1).replace('-0.0', '0.0')}dB` : 'Off'));
/** Piano 2: the tempo with its time. The unit has 187ms at 80bpm(x4), where a half goes down. */
const TEMPO2 = TEMPO.map((t, v) => (v > 110 ? t : `${t} ${v === 80 ? 187 : Math.round(60000 / (80 + (v % 40) * 2) / 2 ** Math.floor(v / 40))}ms`));
const KEYS = range(88).map((i) => { const n = i + 9; return `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][n % 12]}${Math.floor(n / 12)}`; });

const NUMBERED = (base, n) => range(n).map((i) => `${base} ${i + 1}`);
const PANS = [...NUMBERED('Tremolo', 3), ...NUMBERED('Pan', 3)];
const FX1 = { p1: [...PANS, 'Auto Wah 1', 'Auto Wah 2'], p2: [...PANS, 'Auto Wah 1', 'Auto Wah 2'], p3: [...PANS, 'WahWah', 'RingMod'] };
const NINE = [...NUMBERED('Phaser', 3), ...NUMBERED('Flanger', 3), ...NUMBERED('Chorus', 3)];
const FX2 = { p1: NINE, p2: NINE, p3: ['Small Stone', 'Mu-Tron', 'Flanger', 'Chorus 1', 'Chorus 2', 'Vibe'] };
const AMPS = { p1: ['Small', 'JC', 'Twin', 'Comp'], p2: ['Dist', 'Small', 'JC', 'Twin', 'Compressor'], p3: ['Small', 'JC', 'Twin', 'Dist', 'Compressor'] };
const SIX = ['Room 1', 'Room 2', 'Stage 1', 'Stage 2', 'Hall 1', 'Hall 2'], REVERBS = { p1: SIX, p2: SIX, p3: ['Room', 'Stage', 'Hall'] };
export const words = (key) => ({ fx1: FX1[key], fx2: FX2[key], amp: AMPS[key], verb: REVERBS[key] });

export const G = {
  piano: 'Piano', acoustic: 'Acoustics', split: 'Keyboard Split', trans: 'Transpose', pedal: 'Pedals', synth: 'Sample Synth', env: 'Envelope', dyn: 'Dynamics',
  fx1: 'Effect 1', fx2: 'Effect 2', amp: 'Amp / Comp', delay: 'Delay', eq: 'Equalizer', verb: 'Reverb',
};

export function controls(key, U) {
  const out = [], W = words(key);
  const add = (section) => (id, label, group, more = {}) => {
    const f = U.FIELDS[more.field ?? id]; if (!f) return; // this unit has no such setting
    out.push({ key: id, id: f.id, label, group, section, offset: f.at >> 3, ...(more.options ? {} : { min: 0, max: f.max }), get: (d) => getBits(d, f), set: (d, v) => U.write(d, f.id, v), ...more });
  };
  const only = (when, more = {}) => ({ ...more, dynamic: (d) => (when(d) ? more.dynamic?.(d) ?? {} : { hidden: true }) });
  const noId = (id, k) => ({ set: (d, v) => { setBits(d, U.FIELDS[id], v); U.setId(d, k, 0); } });
  const idBox = (k, what) => ({ field: `${k}1`, control: 'number', input: 'number', min: 0, max: 0xffffffff, generator: false, get: (d) => U.idOf(d, k), set: (d, v) => U.setId(d, k, v), help: `The number that names the ${what}. The unit looks for this one first, wherever it is in the list. 0: it goes by its place in the list` });
  const octave = { options: range(14).map((v) => [v, signed(v - 7)]) }, level = key === 'p2' ? show(LEVEL) : TEN;

  let a = add('piano');
  a('pianoOn', 'On', G.piano, lamp);
  a('type', 'Type', G.piano, { options: named(U.pianos), relayout: true, ...noId('type', 'p') });
  a('m', 'Model', G.piano, { control: 'list', options: range(U.FIELDS.m.max + 1).map((i) => [i, String(i + 1)]), ...noId('m', 'p'), help: 'Which piano of this type in the unit. The unit does not tell their names over MIDI' });
  a('var', 'Pick-up', G.piano, only((d) => U.read(d, 'type') === 4, { control: 'list', options: range(U.FIELDS.var.max + 1).map((i) => [i, String.fromCharCode(65 + (i % 26)).repeat(1 + Math.floor(i / 26))]), ...noId('var', 'p'), help: 'The letter behind the Clavinet\'s name: A to D for the unit\'s own' }));
  a('pianoLvl', 'Level', G.piano, level);
  a('pianoOct', 'Octave Shift', G.piano, octave);
  a('pianoId', 'Piano ID', G.piano, idBox('p', 'piano'));
  a('touch', 'Kbd Touch', G.acoustic, { options: named(key === 'p3' ? ['1', '2', '3'] : ['Off', '1', '2', '3']), help: 'Higher: loud notes come easier' });
  a('res', 'String Resonance', G.acoustic, { ...lamp, help: 'For pianos that have it' });
  a('acoustics', 'Acoustics', G.acoustic, { options: named(['Off', 'StrRes', 'Release', 'Str+Rls']), help: 'String resonance and a longer release, for pianos that have them' });
  a('noise', 'Pedal Noise', G.acoustic, { ...lamp, help: 'The sound of the sustain pedal, for pianos that have it' });
  a('mono', 'Mono', G.acoustic, { ...lamp, help: 'Stereo pianos play in mono' });
  const pedal = { options: named(['Off', 'Sustain', 'Volume', 'Vol & Sust']) };
  a('pianoPed', 'Piano Pedals', G.pedal, { ...pedal, help: 'Which pedals work on the piano' });
  a('synPed', 'Synth Pedals', G.pedal, { ...pedal, help: 'Which pedals work on the sample synth' });
  a('sustPed', 'Sustain Pedal', G.pedal, { options: named(['Both On', 'Piano Off', 'Synth Off']), help: 'Which sound the sustain pedal leaves alone' });
  a('split', 'Mode', G.split, { options: named(key === 'p2' ? ['Off', 'Pno/Syn', 'Syn/Pno'] : ['Off', 'Piano/Synth', 'Synth/Piano']), relayout: true, help: 'Left / right of the split point' });
  a('point', 'Split Point', G.split, only((d) => U.read(d, 'split') > 0, { ...(key === 'p2' ? { control: 'list' } : {}), options: named(key === 'p2' ? KEYS : ['C3', 'F3', 'C4', 'F4', 'C5', 'F5', 'C6']) }));
  a('transOn', 'Transpose', G.trans, lamp);
  a('trans', 'Amount', G.trans, { options: range(13).map((v) => [v, `${signed(v - 6)} semi`]) });

  a = add('synth');
  a('synOn', 'On', G.synth, lamp);
  a('sample', 'Sample', G.synth, { control: 'list', options: range((U.FIELDS.sample?.max ?? -1) + 1).map((i) => [i, String(i + 1)]), ...noId('sample', 's'), help: 'Which sample in the unit, by its place in the list. The unit does not tell their names over MIDI' });
  a('synLvl', 'Level', G.synth, level);
  a('synOct', 'Octave Shift', G.synth, octave);
  a('sampleId', 'Sample ID', G.synth, { ...idBox('s', 'sample'), field: 's1' });
  a('attack', 'Attack', G.env, show(ATTACK));
  a('release', key === 'p2' ? 'Release' : 'Decay / Release', G.env, key === 'p2' ? show(DECAY) : { ...show(RELEASE), dynamic: (d) => ({ label: ['Decay', 'Decay / Release', 'Release'][Math.sign(U.read(d, 'release') - 64) + 1] }), help: 'Below the middle the sample decays while the key is held; above it, that is how long it sounds after the key' });
  a('dynamics', 'Dynamics', G.dyn, { options: named(['Off', 'Amp', 'Filter', 'Amp & Filt']), help: 'What a soft note changes: the level, the filter or both' });
  a('filVel', 'Filter Vel', G.dyn, { ...lamp, help: 'A setting of the unit without a button or a control change' });

  a = add('fx');
  const part = { options: named(['Piano', 'Synth']) };
  a('fx1On', 'On', G.fx1, lamp); a('fx1Part', 'Source', G.fx1, part); a('fx1', 'Type', G.fx1, { options: named(W.fx1) }); a('rate1', 'Rate', G.fx1, TEN); a('fx1Ped', 'PedCtrl', G.fx1, { ...lamp, help: 'The control pedal moves this effect' });
  a('fx2On', 'On', G.fx2, lamp); a('fx2Part', 'Source', G.fx2, part); a('fx2', 'Type', G.fx2, { options: named(W.fx2) }); a('rate2', 'Rate', G.fx2, TEN); a('deep', 'Deep', G.fx2, { ...lamp, help: 'A stronger effect' });
  a('ampOn', 'On', G.amp, lamp); a('ampPart', 'Source', G.amp, part); a('amp', 'Type', G.amp, { options: named(W.amp) }); a('drive', 'Drive', G.amp, { ...TEN, dynamic: (d) => (U.read(d, 'amp') === W.amp.findIndex((x) => /^Comp/.test(x)) ? { label: 'Compression' } : {}) });
  a('delOn', 'On', G.delay, lamp); a('delPart', 'Source', G.delay, part); a('tempo', 'Tempo', G.delay, show(key === 'p2' ? TEMPO2 : TEMPO)); a('delWet', 'Dry/Wet', G.delay, TEN); a('feedback', 'Feedback', G.delay, { options: named(['0', '1', '2', '3']) });
  a('eqOn', 'On', G.eq, lamp); a('eqPart', 'Source', G.eq, { options: named(key === 'p3' ? ['Piano', 'Synth', 'Piano&Synth'] : ['Piano', 'Synth']) });
  const gain = show(key === 'p1' ? GAIN1 : AMPEQ);
  a('treble', 'Treble', G.eq, gain); a('mid', 'Mid', G.eq, gain); a('midFreq', 'Mid Freq', G.eq, show(key === 'p1' ? FREQ1 : MIDFREQ)); a('bass', 'Bass', G.eq, gain);
  a('verbOn', 'On', G.verb, lamp); a('verb', 'Type', G.verb, { options: named(W.verb) }); a('bright', 'Bright', G.verb, lamp); a('wet', 'Dry/Wet', G.verb, TEN);
  return out;
}
export const sections = (U) => [{ key: 'piano', label: 'Piano' }, ...(U.has('synOn') ? [{ key: 'synth', label: 'Synth' }] : []), { key: 'fx', label: 'Effects' }];
export const layout = (list) => Object.values(G).filter((g) => list.some((p) => p.group === g)).map((group) => ({ group }));

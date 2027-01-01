// Nord Stage 4: the controls of a program, in the order of its panel. Names, lists and texts are the ones of its display and its panel
// (docs/devices/clavia-nordstage4.md); bits: clavia-nordstage4-data.js; shared pieces: clavia-nord-controls.js.
import * as D from './clavia-nordstage4-data.js';
import { SHOW } from './clavia-nordwave2-data.js';
import { controlsOf, range, named, signed, hide, lamp, show, only, FILE_ONLY } from './clavia-nord-controls.js';

const { P, SYN, TWO, CHAINS } = D, F = P.F, rd = (d, k) => P.read(d, k);
/** The settings of an effect chain, and those of a synth layer that its Group switches share. */
export const EFFECT = new Set(Object.values(F).filter((f) => f.suffix === 'O').map((f) => f.plain));
const GLOBAL = [['compGlobal', /^comp/], ['delGlobal', /^(del|pong)/], ['verbGlobal', /^(verb|wet|colour)/]];
const GROUPS = [['groupFilter', /^(filter|freq|res$|track$|drive$)/], ['groupArp', /^(arp|pat|zigzag)/], ['groupLfo', /^lfo/]];
/** The chains or layers that hold the same value of a setting now: Global of an effect, Group of a section, Group of a synth card. */
export function shares(d, f) {
  const fx = EFFECT.has(f.plain) && CHAINS.includes(f.suffix), side = f.suffix[0];
  if (fx) { if (GLOBAL.some(([k, re]) => re.test(f.plain) && rd(d, k))) return CHAINS; return side === 'P' && rd(d, 'pianoGroup') ? ['PA', 'PB'] : side === 'S' && rd(d, 'synthGroup') ? ['SA', 'SB', 'SC'] : [f.suffix]; }
  return side === 'S' && f.suffix.length === 2 && GROUPS.some(([k, re]) => re.test(f.plain) && rd(d, k)) ? ['SA', 'SB', 'SC'] : [f.suffix];
}
const link = (d, f) => { const s = shares(d, f); return s.length > 1 ? s.map((x) => f.plain + x) : [f.key]; };
const { adder, id32, clocked, DELAY, morphs } = controlsOf(P, { ...D, link });
const TEN = show(D.TEN), DB = show(range(121).map((i) => SHOW.db(i - 60)), -60), BI = { format: (v) => (v ? `${v > 0 ? '+' : '-'}${(Math.abs(v) / 6).toFixed(1)}` : '0.0'), parse: (t) => { const n = parseFloat(String(t).replace(',', '.')); return Number.isFinite(n) ? Math.max(-60, Math.min(60, Math.round(n * 6))) : null; } };
/** The program calls the section of a chain or layer by one of these numbers. */
export const SECTION = { O: 0, P: 1, S: 2 };
export const scene = (d) => (rd(d, 'scene') ? 'II' : 'I');
/** Is a layer on in the scene that plays? 'OA', 'PB', 'SC'; the chain of the organ has no layer of its own. */
export const layerOn = (d, s) => { const m = { O: 'organ', P: 'piano', S: 'synth' }[s[0]], mask = rd(d, `${m}Layers${scene(d)}`); return s.length < 2 ? mask > 0 : (mask >> 'ABC'.indexOf(s[1]) & 1) === 1; };

const FEET = ['16 ft', '5 1/3 ft', '8 ft', '4 ft', '2 2/3 ft', '2 ft', '1 3/5 ft', '1 1/3 ft', '1 ft'];
const BARS = [FEET, ['16 ft', '8 ft', '4 ft', '2 ft', 'II', 'III', 'IV', 'Soft', 'Bright'], ['Bass 16', 'Strings 16', 'Flute 8', 'Oboe 8', 'Trumpet 8', 'Strings 8', 'Flute 4', 'Strings 4', '2 2/3'], FEET, FEET, ['16 ft', '8 ft']];
/** Timbre of an acoustic or digital piano, of an electric piano, of a Clavinet. */
const TIMBRE = [['None', 'Soft', 'Mid', 'Bright'], ['None', 'Soft', 'Mid', 'Bright', 'Dyno 1', 'Dyno 2'], ['None', 'Soft', 'Treble', 'Soft+Treble', 'Brilliant', 'Soft+Brilliant', 'Treble+Brilliant', 'Soft+Treble+Brilliant']];
export const MORPHS = ['Wheel', 'A.Touch', 'Ctrl.Pedal'];
export const G = {
  about: 'Program', scenes: 'Layer Scene', sceneI: 'Scene I', sceneII: 'Scene II', zones: 'Keyboard Zones', tempo: 'Master Clock and Transpose', fxAll: 'Layer Effects', rotor: 'Rotary Speaker', aux: 'Aux Keyboard', out: 'Output Buses',
  organ: 'Organ', layer: 'Layer', bars: 'Drawbars', perc: 'Percussion', vib: 'Vibrato', piano: 'Piano', sound: 'Sound', shared: 'All Layers',
  osc: 'Oscillator', pitch: 'Pitch', oscEnv: 'Osc Envelope', filter: 'Filter', filterEnv: 'Filter Envelope', amp: 'Amp Envelope', voice: 'Voice', vibrato: 'Synth Vibrato', lfo: 'LFO', arp: 'Arpeggiator', pattern: 'Pattern',
  ext: 'Extern', extSend: 'Extern Sends', fx1: 'Mod 1', fx2: 'Mod 2', sim: 'Amp Sim / EQ', comp: 'Compressor', delay: 'Delay', verb: 'Reverb',
};
const layerNames = (n) => ({ options: range(2 ** n).map((v) => [v, [...'ABC'].filter((_, i) => v >> i & 1).join(' + ') || 'Off']), ...(n > 2 ? { control: 'list' } : {}) });
const zone = { control: 'list', options: named(D.ZONES), help: 'The keyboard zones this layer plays in' }, octave = { options: range(13).map((i) => [i - 6, signed(i - 6)]) };
const rocker = { format: (v) => (v > 4 ? `On (${v})` : `Off (${v})`), parse: (t) => (/^\s*on/i.test(t) ? 8 : /^\s*off/i.test(t) ? 0 : /^\s*[0-8]\s*$/.test(t) ? Number(t) : null) };

function commonParams(out, place) {
  const add = adder(out, '', 'common'), split = (d) => rd(d, 'split') === 1, point = (id, more) => only((d) => split(d) && rd(d, `split${id}On`) === 1, more);
  out.push(place, { key: 'category', label: 'Category', group: G.about, section: 'common', offset: 16, control: 'list', options: D.CATEGORIES, generator: false, dynamic: (d) => (D.CATEGORIES.some(([v]) => v === d[16]) ? {} : { options: [[d[16], `Other (${d[16]})`], ...D.CATEGORIES] }), help: FILE_ONLY });
  add('scene', 'Layer Scene', G.scenes, { options: named(['I', 'II']), relayout: true, help: 'Two sets of sections, layers and focus in one program' });
  for (const x of ['I', 'II']) for (const [k, l, n] of [['organ', 'Organ', 2], ['piano', 'Piano', 2], ['synth', 'Synth', 3]]) {
    const g = G[`scene${x}`]; add(`${k}On${x}`, l, g, lamp); add(`${k}Layers${x}`, `${l} Layers`, g, { ...layerNames(n), relayout: true });
    add(`${k}Focus${x}`, `${l} Focus`, g, { options: named([...'ABC'].slice(0, n)), help: 'The layer that the panel shows and that control changes reach' });
  }
  add('split', 'Split', G.zones, { ...lamp, relayout: true });
  for (const id of ['Low', 'Mid', 'High']) { add(`split${id}On`, `${id} Split`, G.zones, only(split, { ...lamp, relayout: true })); add(`split${id}`, `${id} Note`, G.zones, point(id, { options: named(D.SPLITS) })); add(`width${id}`, `${id} xFade`, G.zones, point(id, { options: named(['Off', '±6 keys', '±12 keys']) })); }
  add('tempo', 'Tempo', G.tempo, { control: 'number', input: 'number', format: (v) => `${v} bpm`, parse: (t) => { const n = parseInt(t, 10); return Number.isFinite(n) ? Math.max(30, Math.min(240, n)) : null; } }); add('clockSync', 'KB Sync', G.tempo, { options: named(['Off', 'Soft', 'Hard']) }); add('tapPedal', 'Pedal Tap', G.tempo, lamp);
  add('transOn', 'Transpose', G.tempo, lamp); add('trans', 'Transpose Amount', G.tempo, { options: range(13).map((i) => [i - 6, `${signed(i - 6)} semi`]) }); add('scenePedal', 'Scene II by Pedal', G.scenes, lamp);
  add('fxOn', 'Layer Effects', G.fxAll, { ...lamp, help: 'All effects together' }); add('fxFocus', 'Effects Focus', G.fxAll, { options: named(['Organ', 'Piano', 'Synth']), help: 'The section whose effects the panel shows and control changes reach' });
  const same = (keys, from) => (key) => ({ ...lamp, relayout: true, set: (d, v) => { P.write(d, key, v); if (v) spread(d, keys, from(d)); } });
  const focusChain = (d) => { const s = ['O', 'P', 'S'][rd(d, 'fxFocus')]; return s === 'O' ? s : s + 'ABC'[rd(d, `${s === 'P' ? 'piano' : 'synth'}Focus${scene(d)}`)]; };
  for (const [key, label, re] of [['compGlobal', 'Compressor Global', /^comp/], ['delGlobal', 'Delay Global', /^(del|pong)/], ['verbGlobal', 'Reverb Global', /^(verb|wet|colour)/]]) add(key, label, G.fxAll, { ...same([...EFFECT].filter((k) => re.test(k)).map((k) => [k, CHAINS]), focusChain)(key), help: 'One setting for all sections and layers' });
  add('rotOn', 'Organ to Rotary', G.rotor, lamp); add('rotSpeed', 'Speed', G.rotor, { options: named(['Slow / Stop', 'Fast']), via: 108 }); add('stopMode', 'Stop Mode', G.rotor, { ...lamp, via: 108, help: 'The slow speed is a stop then' }); add('rotDrive', 'Drive', G.rotor, TEN); add('micClose', 'Close Mic', G.rotor, lamp);
  add('stopAt', 'Stop Angle', G.rotor, { control: 'list', options: named(['Free', 'Front Center', 'Front Left', 'Front Right', 'Back Left', 'Back Right', 'Back Center', '7']) });
  add('hornAngle', 'Horn Stopped At', G.rotor, { generator: false, help: 'The unit writes it' }); add('rotAngle', 'Rotor Stopped At', G.rotor, { generator: false, help: 'The unit writes it' });
  morphs(out, [['rotSpeed', 'Speed']], (n) => ({ section: 'common', group: G.rotor, label: (l) => `${l} by ${MORPHS[n]}` }));
  add('aux', 'Aux KB', G.aux, { ...lamp, help: 'A second keyboard plays the layers below' }); add('auxCurve', 'Velocity Curve', G.aux, { options: named(['Soft', 'Medium', 'Hard']) }); add('organAux', 'Organ Layers', G.aux, layerNames(2)); add('pianoAux', 'Piano Layers', G.aux, layerNames(2)); add('synthAux', 'Synth Layers', G.aux, layerNames(3));
  const bus = (more) => ({ options: named(['Main', 'Sub I', 'Sub II', 'Sub III', ...more]), help: 'Used when Output Routing in the Output menu is Per Program' });
  add('busOrgan', 'Organ', G.out, bus([])); add('busRotor', 'Rotary', G.out, bus(['As the organ', 'Auto'])); add('busPianoA', 'Piano A', G.out, bus([])); add('busPianoB', 'Piano B', G.out, bus(['As Piano A'])); add('busSynthA', 'Synth A', G.out, bus([])); add('busSynthB', 'Synth B', G.out, bus(['As Synth A'])); add('busSynthC', 'Synth C', G.out, bus(['As Synth B']));
}
/** Copies settings with their morphs from one chain or layer to others: what the unit does when Group or Global is switched on. */
function spread(d, list, from) { for (const [plain, to] of list) { const a = plain + from; for (const s of to) if (s !== from) { const b = plain + s; P.write(d, b, rd(d, a)); F[a].morph.forEach((_, n) => P.setMorph(d, b, n, P.morph(d, a, n))); } } }

function organParams(out) {
  const add = adder(out, '', 'organ'), models = (d) => TWO.map((s) => rd(d, `modelO${s}`));
  add('organStick', 'PStick', G.shared, { ...lamp, help: 'The pitch stick bends the organ' }); add('polyPerc', 'Poly Percussion', G.shared, lamp);
  add('vibB3', 'B3 Vibrato', G.shared, only((d) => models(d).some((m) => m === 0 || m === 5), { options: named(['V1', 'C1', 'V2', 'C2', 'V3', 'C3']) })); add('vibVox', 'Vox Vibrato', G.shared, only((d) => models(d).includes(1), { options: named(['Light', 'Medium', 'Heavy']) })); add('vibFarf', 'Farfisa Vibrato', G.shared, only((d) => models(d).includes(2), { options: named(['Light / Slow', 'Light / Fast', 'Heavy / Slow', 'Heavy / Fast']) }));
  for (const s of TWO) {
    const x = `O${s}`, more = adder(out, x, `organ${s}`), model = (d) => rd(d, `model${x}`), lev = adder(out, '', `organ${s}`), b3 = (d) => model(d) === 0;
    lev(`organLevel${s}`, 'Level', G.organ, show(D.LEVEL)); more('model', 'Model', G.organ, { options: named(D.MODELS), relayout: true });
    more('zone', 'KB Zone', G.organ, zone); more('oct', 'Octave Shift', G.organ, octave); more('sust', 'Sustped', G.organ, { ...lamp, help: 'The sustain pedal works on this layer' }); more('presetOn', 'Preset', G.organ, { ...lamp, help: 'Off: the real drawbars set the sound (Drawbar Live)' });
    range(9).forEach((n) => more(`bar${n + 1}`, `Drawbar ${n + 1}`, G.bars, { control: 'fader', dynamic: (d) => (BARS[model(d)][n] ? { label: BARS[model(d)][n], ...(model(d) === 2 ? rocker : {}) } : hide) }));
    more('vib', 'On', G.vib, { ...lamp, help: 'With a pipe organ: less exact tuning. The type is with the settings of both layers' });
    more('perc', 'Percussion', G.perc, only(b3, lamp)); more('percThird', 'Harmonic', G.perc, only(b3, { options: named(['Second', 'Third']) })); more('percFast', 'Decay', G.perc, only(b3, { options: named(['Slow', 'Fast']) })); more('percSoft', 'Volume', G.perc, only(b3, { options: named(['Normal', 'Soft']) }));
  }
}

function pianoParams(out, s) {
  const x = `P${s}`, add = adder(out, x, `piano${s}`), type = (d) => rd(d, `type${x}`);
  adder(out, '', `piano${s}`)(`pianoLevel${s}`, 'Level', G.layer, show(D.LEVEL));
  add('zone', 'KB Zone', G.layer, zone); add('oct', 'Octave Shift', G.layer, octave); add('stick', 'PStick', G.layer, lamp); add('sust', 'Sustped', G.layer, lamp);
  add('type', 'Type', G.sound, { options: named(D.PIANOS), relayout: true }); add('model', 'Model', G.sound, { control: 'list', options: range(20).map((i) => [i, String(i + 1)]), help: 'By number: the unit does not send the names' });
  add('variation', 'Variation', G.sound, { options: range(4).map((i) => [i, String(i + 1)]), dynamic: (d) => (type(d) === 3 ? { options: named(['A: neck', 'B: bridge', 'C: both, in phase', 'D: both, out of phase']) } : {}), help: 'Of a Clavinet: its pick-ups' });
  add('pianoId', 'Piano ID', G.sound, id32('pianoId', x, 'A program file finds its piano by this number, not by Type and Model'));
  add('timbre', 'Timbre', G.sound, { control: 'list', options: named(TIMBRE[0]), dynamic: (d) => { const t = TIMBRE[{ 2: 1, 3: 2 }[type(d)] ?? 0], v = rd(d, `timbre${x}`); return { options: v < t.length ? named(t) : [...named(t), [v, `${t[v % t.length]} (${v})`]] }; } });
  add('touch', 'KBD Touch', G.sound, { options: named(['Heavy', 'Medium', 'Light']) }); add('dynComp', 'Dyn Comp', G.sound, { options: named(['Off', '1', '2', '3']) }); add('unison', 'Unison', G.sound, { options: named(['Off', '1', '2', '3']) });
  add('acoustics', 'Acoustics', G.sound, { options: named(['Off', 'String Res', 'Soft Release', 'String+Soft']) }); add('pedalNoise', 'Pedal Noise', G.sound, { ...lamp, help: 'Heard with a Nord Triple Pedal' });
}

const PLAIN_CTRL = 'It does nothing with this waveform', CTRL = [['', 'Mix of the two oscillators', 'Pitch of the synced oscillator', 'Shape', 'From a sine to the waveform', 'Detune', 'Detune', 'Pitch of the modulator (Bell)'], 'Amount of FM', 'Amount of FM', ''];
function synthParams(out, s) {
  const x = `S${s}`, add = adder(out, x, `synth${s}`), g = (k) => (d) => rd(d, k + x), lev = adder(out, '', `synth${s}`), extern = (d) => g('externOn')(d) === 1, analog = (d) => !extern(d) && g('mode')(d) === 1, sample = (d) => !extern(d) && g('mode')(d) === 0, inner = (d) => !extern(d);
  const own = (id, label, group, more = {}) => add(id, label, group, only(inner, more)), bank = g('bank'), cat = (d) => Math.min(g('cat')(d), D.OSC_CATS[bank(d)].length - 1), waves = (d) => D.WAVES[bank(d)][cat(d)];
  const pick = (d) => { if (g('cat')(d) >= D.OSC_CATS[bank(d)].length) P.write(d, `cat${x}`, 0); if (g('wave')(d) >= waves(d).length) P.write(d, `wave${x}`, 0); };
  lev(`synthLevel${s}`, 'Level', G.layer, show(D.LEVEL)); lev(`pan${s}`, 'Pan', G.layer, { format: (v) => (v ? `${v < 0 ? 'L' : 'R'} ${(Math.abs(v) / 6).toFixed(1)}` : 'C'), parse: (t) => { const n = parseFloat(String(t).replace(/[^\d.]/g, '')); return /^\s*c/i.test(t) ? 0 : Number.isFinite(n) ? Math.max(-60, Math.min(60, Math.round(n * 6) * (/^\s*(l|-)/i.test(t) ? -1 : 1))) : null; } });
  add('zone', 'KB Zone', G.layer, zone); add('oct', 'Octave Shift', G.layer, octave); add('sust', 'Sustped', G.layer, lamp); add('stick', 'PStick', G.layer, lamp); own('bend', 'PStick Range', G.layer, { control: 'list', options: named(D.BENDS) });
  add('externOn', 'Extern', G.layer, { ...lamp, relayout: true, help: 'The layer plays another instrument over MIDI' });
  own('mode', 'Synth Mode', G.osc, { options: named(['Samples', 'Analog']), relayout: true });
  add('bank', 'Type', G.osc, only(analog, { options: named(D.OSC_BANKS), relayout: true, set: (d, v) => { P.write(d, `bank${x}`, v); pick(d); } }));
  add('cat', 'Category', G.osc, only(analog, { options: named(D.OSC_CATS[0]), relayout: true, dynamic: (d) => ({ options: named(D.OSC_CATS[bank(d)]) }), get: cat, set: (d, v) => { P.write(d, `cat${x}`, v); pick(d); } }));
  add('wave', 'Waveform', G.osc, only(analog, { control: 'list', options: named(D.WAVES[0][0]), dynamic: (d) => ({ label: ['Waveform', 'Partial', 'Pitch', 'Waveform'][bank(d)], options: named(waves(d)) }), get: (d) => Math.min(g('wave')(d), waves(d).length - 1) }));
  add('ctrl', 'Osc Ctrl', G.osc, only((d) => analog(d) && bank(d) < 3 && (bank(d) > 0 || cat(d) > 0), { ...TEN, dynamic: (d) => ({ help: `${bank(d) ? CTRL[bank(d)] : CTRL[0][cat(d)] || PLAIN_CTRL}. Control change 56` }) }));
  const id = `sampleId${x}`, write = (d, c, n) => P.write(d, id, c * 100 + n);
  out.push(
    { key: `sampleCat${x}`, label: 'Category', group: G.osc, section: `synth${s}`, offset: F[id].at >> 3, control: 'list', options: named(D.SAMPLE_CATS), get: (d) => Math.min(25, Math.floor(rd(d, id) / 100)), set: (d, v) => write(d, v, rd(d, id) % 100), dynamic: (d) => (sample(d) ? {} : hide), help: ccHelp(id) },
    { key: id, label: 'Sample', group: G.osc, section: `synth${s}`, offset: F[id].at >> 3, control: 'list', options: range(100).map((i) => [i, String(i)]), get: (d) => rd(d, id) % 100, set: (d, v) => write(d, Math.min(25, Math.floor(rd(d, id) / 100)), v), dynamic: (d) => (sample(d) ? {} : hide), help: `By number: the unit does not send the names. ${ccHelp(id)}` },
  );
  add('sampleHash', 'Sample ID', G.osc, only(sample, id32('sampleHash', x, 'A program file finds its sample by this number, not by the category and the place'))); add('sampleDyn', 'Dynamics', G.osc, only(sample, { options: named(['Natural', 'No Dyn', 'No Dyn + Fast Atk', 'Fast Atk']) })); add('bright', 'Bright', G.osc, only(sample, lamp));
  own('unison', 'Unison', G.osc, { options: named(['Off', '1', '2', '3']) }); own('coarse', 'Coarse', G.pitch, { format: (v) => `${signed(v)} semi` }); own('fine', 'Fine', G.pitch, { format: (v) => `${signed(v)} cent` });
  own('oscAmt', 'Env Amount', G.oscEnv, BI); own('oscDest', 'Env To', G.oscEnv, { options: named(['Osc Ctrl', 'Pitch']) }); own('oscA', 'Attack', G.oscEnv, show(D.ATTACK)); own('oscD', 'Decay', G.oscEnv, show(D.FALL)); own('oscR', 'Release', G.oscEnv, show(D.RELEASE)); own('oscVel', 'Velocity', G.oscEnv, lamp);
  own('filterOn', 'On', G.filter, lamp); own('filter', 'Type', G.filter, { options: named(['LP12', 'LP24', 'LP M', 'LP+HP', 'BP', 'HP']), relayout: true }); own('freq', 'Frequency', G.filter, show(D.CUTOFF)); own('res', 'Resonance', G.filter, { ...TEN, dynamic: (d) => (g('filter')(d) === 3 ? { label: 'HP Frequency' } : {}) });
  own('track', 'KB Track', G.filter, { options: named(['Off', '1/3', '2/3', '3/3']) }); own('drive', 'Drive', G.filter, { options: named(['Off', '1', '2', '3']) });
  own('freqAmt', 'Amount', G.filterEnv, TEN); own('freqA', 'Attack', G.filterEnv, show(D.ATTACK)); own('freqD', 'Decay', G.filterEnv, show(D.FALL)); own('freqR', 'Release', G.filterEnv, show(D.RELEASE)); own('freqVel', 'Velocity', G.filterEnv, lamp);
  own('ampA', 'Attack', G.amp, show(D.ATTACK)); own('ampD', 'Decay', G.amp, show(D.FALL)); own('ampR', 'Release', G.amp, show(D.RELEASE)); own('ampVel', 'Velocity', G.amp, { options: named(['Off', '1', '2', '3']) });
  own('voice', 'Mode', G.voice, { options: named(['Poly', 'Mono', 'Legato']) }); own('priority', 'Priority', G.voice, { options: named(['Normal', 'Low', 'High']) }); own('glide', 'Glide', G.voice, TEN);
  own('vibMode', 'Mode', G.vibrato, { options: named(['Off', 'On', 'Delay', 'Wheel', 'After Touch', 'Pedal']) }); own('vibRate', 'Rate', G.vibrato, show(D.VIB_RATE)); own('vibAmt', 'Amount', G.vibrato, show(range(51).map((v) => (v / 5).toFixed(1)))); own('vibDelay', 'Delay', G.vibrato, show(range(30).map((v) => `${((v + 1) / 10).toFixed(1)} s`), 1));
  own('lfoDest', 'Destination', G.lfo, { options: named(['Off', 'Osc Ctrl', 'Pitch', 'Filter Frequency']) }); own('lfoWave', 'Wave', G.lfo, { options: named(['Triangle', 'Saw (falling)', 'Saw (rising)', 'Square', 'S/H']) }); own('lfoAmt', 'Amount', G.lfo, TEN);
  own('lfoRate', 'Rate', G.lfo, clocked(`lfoClk${x}`, D.LFO_RATE, D.CLOCK.lfo)); own('lfoClk', 'Master Clock', G.lfo, { ...lamp, relayout: true });
  add('arpOn', 'Run', G.arp, lamp); add('hold', 'KB Hold', G.arp, lamp); add('arpMode', 'Mode', G.arp, { options: named(['Arpeggiator', 'Poly', 'Gate']) }); add('arpDir', 'Direction', G.arp, { options: named(['Up', 'Down', 'Up/Down', 'Random']) }); add('zigzag', 'ZigZag', G.arp, lamp); add('arpRange', 'Range', G.arp);
  add('arpRate', 'Rate', G.arp, clocked(`arpClk${x}`, D.ARP, D.CLOCK.arp)); add('arpClk', 'Master Clock', G.arp, { ...lamp, relayout: true }); add('arpSync', 'KB Sync', G.arp, lamp);
  add('patOn', 'Pattern', G.pattern, lamp); add('patLen', 'Length', G.pattern, { options: range(15).map((i) => [i + 2, String(i + 2)]), relayout: true, get: (d) => g('patLen')(d) + 1, set: (d, v) => shares(d, F[`patLen${x}`]).forEach((y) => P.write(d, `patLen${y}`, v - 1)) });
  for (const [k, label, words, help] of [['patDur', 'Gate', ['On', 'Long', 'Tie', 'Rest'], 'How long the step sounds'], ['patAcc', 'Accent', ['Off', 'On'], 'A louder step'], ['patPan', 'Pan', ['Centre', 'Left', 'Right'], 'Where the step sounds']]) for (const n of range(16)) {
    const f = F[k + x], bit = 2 * n, get = (d) => ((rd(d, f.key) >>> bit) & 3) % words.length;
    out.push({ key: `${k}${n + 1}${x}`, label: `Step ${n + 1} ${label}`, group: G.pattern, section: `synth${s}`, offset: f.at >> 3, options: named(words), get, set: (d, v) => { for (const y of shares(d, f)) { const q = k + y, now = rd(d, q); P.write(d, q, (now & ~(3 << bit)) | (v << bit)); } }, dynamic: (d) => (n > g('patLen')(d) ? hide : {}), help: `${help}. ${FILE_ONLY}` });
  }
  const ex = (id2, label, group, more = {}) => add(id2, label, group, only(extern, more)), bankNo = { control: 'list', options: [[0, 'Off'], ...range(128).map((i) => [i + 1, String(i)])] };
  ex('extCurve', 'Velocity Curve', G.ext, { options: named(['Soft', 'Medium', 'Hard']) }); ex('extProg', 'Program', G.ext, { control: 'list', options: range(128).map((i) => [i, String(i + 1)]), help: 'Of the instrument that the layer plays' }); ex('extMsb', 'Bank MSB', G.ext, bankNo); ex('extLsb', 'Bank LSB', G.ext, bankNo);
  ex('extCc1', 'CC 1 Number', G.ext, { control: 'cc' }); ex('extVal1', 'CC 1 Value', G.ext); ex('extCc2', 'CC 2 Number', G.ext, { control: 'cc' }); ex('extVal2', 'CC 2 Value', G.ext);
  for (const [k, l] of [['extLoad', 'Send on Load'], ['extWheel', 'Wheel'], ['extTouch', 'After Touch'], ['extPedal', 'Control Pedal'], ['extSwell', 'Swell Pedal'], ['extVolPedal', 'Volume Pedal']]) ex(k, l, G.extSend, lamp);
}
const ccHelp = (key) => `NRPN ${F[key].cc >> 7}:${F[key].cc & 127}`;

function sharedSynth(out) {
  const add = adder(out, '', 'common'), layers = ['SA', 'SB', 'SC'], focus = (d) => `S${'ABC'[rd(d, `synthFocus${scene(d)}`)]}`, own = Object.values(F).filter((f) => f.suffix === 'SA' && !EFFECT.has(f.plain)).map((f) => f.plain);
  const on = (key, list, from) => ({ ...lamp, relayout: true, set: (d, v) => { P.write(d, key, v); if (v) spread(d, list, from(d)); } });
  for (const [[key, re], label] of GROUPS.map((x, i) => [x, ['Filter Group', 'Arpeggiator Group', 'LFO Group'][i]])) add(key, label, G.shared, { ...on(key, own.filter((k) => re.test(k)).map((k) => [k, layers]), focus), help: 'The three synth layers share the settings of the layer in focus' });
  add('holdAll', 'KB Hold All', G.shared, { ...lamp, help: 'KB Hold for the synth layers together' });
  add('pianoGroup', 'Piano Effects Group', G.shared, { ...on('pianoGroup', [...EFFECT].map((k) => [k, ['PA', 'PB']]), (d) => `P${'AB'[rd(d, `pianoFocus${scene(d)}`)]}`), help: 'Both piano layers share the effects of the layer in focus' }); add('synthGroup', 'Synth Effects Group', G.shared, { ...on('synthGroup', [...EFFECT].map((k) => [k, layers]), focus), help: 'The three synth layers share the effects of the layer in focus' });
}

function effectParams(out, s) {
  const add = adder(out, s, `fx${s}`), type = (d) => rd(d, `ampType${s}`), cut = (d) => type(d) > 7;
  add('fx1On', 'On', G.fx1, lamp); add('fx1Type', 'Type', G.fx1, { control: 'list', options: named(D.FX1) }); add('fx1Rate', 'Rate', G.fx1, clocked(`fx1Clk${s}`, D.TEN, D.CLOCK.fx)); add('fx1Clk', 'Master Clock', G.fx1, { ...lamp, relayout: true }); add('fx1Amt', 'Amount', G.fx1, TEN);
  add('fx2On', 'On', G.fx2, lamp); add('fx2Type', 'Type', G.fx2, { control: 'list', options: named(D.FX2) }); add('fx2Rate', 'Rate', G.fx2, TEN); add('fx2Amt', 'Amount', G.fx2, TEN);
  add('ampOn', 'On', G.sim, lamp); add('ampType', 'Type', G.sim, { control: 'list', options: named(D.AMPS), relayout: true }); add('ampDrive', 'Drive', G.sim, TEN); add('high', 'Treble', G.sim, DB); add('mid', 'Mid', G.sim, { ...DB, dynamic: (d) => (cut(d) ? { label: 'Resonance' } : {}) }); add('midFreq', 'Mid Freq', G.sim, { ...show(D.MID), dynamic: (d) => (cut(d) ? { label: 'Frequency' } : {}) }); add('low', 'Bass', G.sim, DB);
  add('compOn', 'On', G.comp, lamp); add('comp', 'Amount', G.comp, TEN); add('compFast', 'Response', G.comp, { options: named(['Normal', 'Fast']) });
  add('delOn', 'On', G.delay, lamp); add('delRate', 'Tempo', G.delay, clocked(`delClk${s}`, DELAY, D.CLOCK.delay, 16383)); add('delClk', 'Master Clock', G.delay, { ...lamp, relayout: true }); add('delMix', 'Dry / Wet', G.delay, TEN); add('delFb', 'Feedback', G.delay, TEN);
  add('delFx', 'Effects', G.delay, { control: 'list', options: named(D.DELAY_FX), help: 'In the feedback' }); add('delFilter', 'Filter', G.delay, { options: named(['Bypass', 'Low-pass', 'High-pass', 'Band-pass']) }); add('pong', 'Ping-Pong', G.delay, lamp); add('delMode', 'Mode', G.delay, { options: named(['Normal', 'Analog']) });
  add('verbOn', 'On', G.verb, lamp); add('verb', 'Type', G.verb, { control: 'list', options: named(D.REVERBS) }); add('colour', 'Tone', G.verb, { options: named(['Normal', 'Dark', 'Bright']) }); add('wet', 'Dry / Wet', G.verb, TEN);
}

const T = (list) => () => (v) => list[v], ten = T(D.TEN), level = T(D.LEVEL), rate = (clk, texts, div) => (d) => (v) => (rd(d, clk) ? D.division(div, v) : texts[v]);
const TITLE = { O: 'Organ Effects', PA: 'Piano A Effects', PB: 'Piano B Effects', SA: 'Synth A Effects', SB: 'Synth B Effects', SC: 'Synth C Effects' };
function morphParams(out) {
  const at = (group) => (n) => ({ section: `morph${n}`, group });
  morphs(out, [...TWO.map((s) => [`organLevel${s}`, `Organ ${s}`, level]), ...TWO.map((s) => [`pianoLevel${s}`, `Piano ${s}`, level]), ...SYN.map((s) => [`synthLevel${s}`, `Synth ${s}`, level])], at('Levels'));
  for (const s of TWO) morphs(out, range(9).map((n) => [`bar${n + 1}O${s}`, `Drawbar ${n + 1}`, () => String, (d) => !!BARS[rd(d, `modelO${s}`)][n]]), at(`Organ ${s} Drawbars`));
  for (const s of SYN) { const x = `S${s}`, inner = (d) => !rd(d, `externOn${x}`), analog = (d) => inner(d) && rd(d, `mode${x}`) === 1, ext = (d) => !inner(d), q = (list) => list.map(([k, ...r]) => [k + x, ...r]); morphs(out, q([
    ['ctrl', 'Osc Ctrl', ten, analog], ['oscAmt', 'Osc Env Amount', () => BI.format, inner], ['freq', 'Filter Frequency', T(D.CUTOFF), inner], ['res', 'Resonance', ten, inner], ['freqAmt', 'Filter Env Amount', ten, inner], ['lfoRate', 'LFO Rate', rate(`lfoClk${x}`, D.LFO_RATE, D.CLOCK.lfo), inner], ['lfoAmt', 'LFO Amount', ten, inner],
    ['arpRate', 'Arpeggiator Rate', rate(`arpClk${x}`, D.ARP, D.CLOCK.arp)], ['arpRange', 'Arpeggiator Range', () => String], ['extVal1', 'CC 1 Value', () => String, ext], ['extVal2', 'CC 2 Value', () => String, ext],
  ]), at(`Synth ${s}`)); }
  for (const s of CHAINS) morphs(out, [
    ['fx1Rate', 'Mod 1 Rate', rate(`fx1Clk${s}`, D.TEN, D.CLOCK.fx)], ['fx1Amt', 'Mod 1 Amount', ten], ['fx2Rate', 'Mod 2 Rate', ten], ['fx2Amt', 'Mod 2 Amount', ten], ['midFreq', 'Amp Mid Freq', T(D.MID)], ['ampDrive', 'Amp Drive', ten],
    ['delRate', 'Delay Tempo', (d) => (v) => (rd(d, `delClk${s}`) ? D.division(D.CLOCK.delay, v >> 7) : DELAY.format(v))], ['delMix', 'Delay Dry / Wet', ten], ['delFb', 'Delay Feedback', ten], ['wet', 'Reverb Dry / Wet', ten],
  ].map(([k, ...r]) => [k + s, ...r]), at(TITLE[s]));
}

export function program(place) {
  const out = []; commonParams(out, place); sharedSynth(out); organParams(out); TWO.forEach((s) => pianoParams(out, s)); SYN.forEach((s) => synthParams(out, s)); CHAINS.forEach((s) => effectParams(out, s)); morphParams(out); return out;
}
export const PARTS = [...TWO.map((s) => ({ key: `organ${s}`, s: `O${s}`, id: 'organ', slot: s, label: `Organ ${s}` })), ...TWO.map((s) => ({ key: `piano${s}`, s: `P${s}`, id: 'piano', slot: s, label: `Piano ${s}` })), ...SYN.map((s) => ({ key: `synth${s}`, s: `S${s}`, id: 'synth', slot: s, label: `Synth ${s}` }))];
export const SECTIONS = [{ key: 'zones', label: 'Layers' }, { key: 'common', label: 'Common' }, { key: 'organ', label: 'Organ' }, ...PARTS.map(({ key, label }) => ({ key, label })), ...CHAINS.map((s) => ({ key: `fx${s}`, label: s === 'O' ? 'FX Organ' : `FX ${s[0] === 'P' ? 'Piano' : 'Synth'} ${s[1]}` })), ...MORPHS.map((m, n) => ({ key: `morph${n}`, label: `Morph ${m}` }))];
const MORPH_GROUPS = ['Levels', ...TWO.map((s) => `Organ ${s} Drawbars`), ...SYN.map((s) => `Synth ${s}`), ...CHAINS.map((s) => TITLE[s])], WIDE = new Set([G.bars, G.pattern, ...MORPH_GROUPS]);
export const LAYOUT = [...new Set([...Object.values(G), ...MORPH_GROUPS])].map((group) => (WIDE.has(group) ? { group, wide: true } : { group }));
const FAR = 'How far each value moves with this source. 0: not at all. In the program only: morphs have no control change.';
export const GROUP_INFO = {
  Levels: { note: FAR },
  [G.pattern]: { note: 'What each step of the arpeggiator does: how long it sounds, a louder step, and its side.', steps: { lanes: { Gate: 'Gate', Accent: 'Accent', Pan: 'Pan' }, short: { Gate: ['on', 'long', 'tie', '-'], Accent: ['-', 'on'], Pan: ['C', 'L', 'R'] } } },
};

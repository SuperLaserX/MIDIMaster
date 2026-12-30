// TC-Helicon Perform-VE: the controls of a preset and of the setup, and the translator, for the unit of tchelicon-vl2-common.js. A parameter is known by
// its name in the table of the unit. What the values do was read in the unit's own program (docs/devices/tchelicon-perform-ve.md).
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { AT, clampTo, nameOf, range } from './tchelicon-vl2-common.js';
import { FAMILY } from './tchelicon-play-preset.js';
import { numberIn, shape } from './tchelicon-vl2-preset.js';

const ONOFF = [[0, 'Off'], [1, 'On']], FULL = 16383, MIDDLE = 8192;
/** The first number in a text, for typing a value. */
const typed = (f) => (t) => { const x = numberIn(t); return x === null ? null : clampTo(f(x), 0, FULL); };
/** Values of the synth: 14 bits, shown as what the program makes of them. */
const PERCENT = { format: (v) => `${(v / FULL * 100).toFixed(1)} %`, parse: typed((x) => x / 100 * FULL) }, WIDTH = { format: (v) => `${(6.25 + 87.5 * v / FULL).toFixed(1)} %`, parse: typed((x) => (x - 6.25) / 87.5 * FULL) };
const CENTS = { format: (v) => `${v > MIDDLE ? '+' : ''}${Math.round((v - MIDDLE) / MIDDLE * 800)} ct`, parse: typed((x) => MIDDLE + x / 800 * MIDDLE) }, SEMIS = { format: (v) => `${v > MIDDLE ? '+' : ''}${((v - MIDDLE) / MIDDLE * 36).toFixed(2)} semitones`, parse: typed((x) => MIDDLE + x / 36 * MIDDLE) };
const RATE = { format: (v) => `${(0.05 * 1880 ** (v / FULL)).toFixed(2)} Hz`, parse: typed((x) => (x > 0.05 ? Math.log(x / 0.05) / Math.log(1880) * FULL : 0)) }, DELAY = { format: (v) => `${(2 * v / FULL).toFixed(2)} s`, parse: typed((x) => x / 2 * FULL) };
/** Below 0 the low pass moves down from the top, above 0 the high pass moves up from the bottom: 24 steps are an octave. */
const hertz = (f) => (f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(2)} kHz`), CUTOFF = { format: (v) => (v ? `${v < 0 ? 'low' : 'high'} pass ${hertz(20 * 2 ** ((v < 0 ? 240 + v : v) / 24))}` : 'Off'), parse: (t) => { const f = numberIn(t); if (f === null) return /off/i.test(t) ? 0 : null; if (!/pass|hz/i.test(t)) return clampTo(f, -240, 240); const k = clampTo(24 * Math.log2(Math.max(20, f) / 20), 0, 240); return /low/i.test(t) || f < 0 ? k - 240 : k; } };
/** The octave of an oscillator: five equal parts of the 14 bits. */
const octaveOf = (v) => Math.min(4, Math.floor(v * 5 / 16384)), OCTAVES = range(5).map((i) => [i, i === 2 ? '0' : `${i > 2 ? '+' : ''}${i - 2}`]);

/** Presets of our own for the demo: one effect after the other. */
export const DEMO = [['Octave below', { 'on.dbl': 1, 'dbl.style': 1 }], ['Saw robot', { 'on.morph': 1, 'morph.style': 2 }], ['Tuned in C', { 'on.ht': 1, key: 1, 'ht.amount': 100 }], ['Quarter echo', { 'on.echo': 1, 'echo.delay': 60, 'delay.division': 5 }], ['Phone line', { 'on.filter': 1, 'filter.style': 1 }]];

export function makeVeControls(u) {
  const { PRESET, SETUP, at, atSetup, get, put: putIn, val, setVal, setupVal, setSetup, textsOf, textFor, clean, initPreset, setName } = u, P = [], byRole = new Map(); let section = '';
  /** Values that no single message sets: a whole edit buffer takes them. */
  const WHOLE = ['morph.style', 'morph.mode'];
  const add = (role, label, group, more = {}) => { const i = at(role), p = { key: `p.${role}`, label, section, group, index: i, id: WHOLE.includes(role) ? null : PRESET[i][0], ...shape(u, PRESET[i], more), get: (d) => val(d, i), set: (d, v) => setVal(d, i, v), ...(more.zone ? { get: (d) => octaveOf(val(d, i)), set: (d, v) => { if (octaveOf(val(d, i)) !== v) setVal(d, i, Math.round((v + 0.5) * 16384 / 5)); } } : {}) }; delete p.zone; P.push(p); byRole.set(role, p); };
  /** "dbl.style Style; dbl.level Level" and so on, into one group. */
  const put = (group, text, more = {}) => text.split(';').forEach((s) => { const m = /^\s*(\S+)\s+(.*?)\s*$/.exec(s); add(m[1], m[2], group, more[m[1]] || {}); });
  const LIST = { control: 'list' }, forStyle = (role, l, more = {}) => ({ ...more, dynamic: (d) => (l.includes(get(d, role)) ? {} : { hidden: true }) }), xfx = (...l) => forStyle('xfx.style', l), many = (l, m) => Object.fromEntries(l.map((k) => [k, m]));

  section = 'preset';
  put('Effects', 'on.dbl Double; on.morph Morph; on.ht HardTune; on.xfx XFX; on.echo Echo; on.filter Filter');
  put('Double', 'dbl.style Style; dbl.level Level');
  put('HardTune', 'ht.amount Amount; key Key', { key: { ...LIST, help: 'NATURALPLAY: the unit follows the notes that it gets over MIDI. CHROMATIC: every semitone' } });
  put('Echo', 'echo.delay Delay; delay.division Time; echo.reverb Reverb; rev.style Reverb style', { 'echo.delay': { help: 'Level and feedback together. The unit works them out' }, 'delay.division': { ...LIST, help: 'Follows the tempo' }, 'echo.reverb': { help: 'Level. Near the top the reverb also gets longer' } });
  put('Sampler', 'sample.mode Mode', { 'sample.mode': { help: 'How the sample plays from the keys. The sample itself is not in a preset' } });
  section = 'morph';
  put('Morph', 'morph.style Style; morph.shift Shift; morph.gender Gender; morph.mode Play mode', { 'morph.style': { ...LIST, help: 'The unit then loads the sound of the style into the synth values. For this, set the MIDI channel of this page to that of the unit' }, 'morph.shift': { help: 'Semitones' }, 'morph.gender': { help: 'From deep to thin' }, 'morph.mode': { ...LIST, help: 'POLY plays chords; a higher release fades longer. MONO plays one note; portamento slides to it' } });
  const PULSE = 'Heard with the wave PULSE';
  [1, 2].forEach((n) => put(`Oscillator ${n}`, `osc${n}.wave Wave; osc${n}.level Level; osc${n}.octave Octave; osc${n}.tune Fine tune; osc${n}.width Pulse width; osc${n}.pwm Pulse width from LFO 2; osc${n}.vibrato Pitch from LFO 1`, { [`osc${n}.level`]: PERCENT, [`osc${n}.octave`]: { options: OCTAVES, zone: true }, [`osc${n}.tune`]: CENTS, [`osc${n}.width`]: { ...WIDTH, help: PULSE }, [`osc${n}.pwm`]: { ...PERCENT, help: PULSE }, [`osc${n}.vibrato`]: SEMIS }));
  const WAVE = { help: 'LAST WAVE: the wave stays as it was before this preset' };
  put('LFO 1', 'lfo1.wave Wave; lfo1.rate Rate; lfo1.delay Delay; lfo1.tremolo Level of both oscillators', { 'lfo1.wave': WAVE, 'lfo1.rate': RATE, 'lfo1.delay': { ...DELAY, help: 'After the start of a note. Then the LFO fades in, twice as long' }, 'lfo1.tremolo': PERCENT });
  put('LFO 2', 'lfo2.wave Wave; lfo2.rate Rate', { 'lfo2.wave': WAVE, 'lfo2.rate': RATE });
  section = 'fx';
  put('Filter', 'filter.style Style; filter.pass Cutoff; filter.mod Amount', { 'filter.pass': forStyle('filter.style', [0], { ...CUTOFF, help: 'Below 0: low pass. Above 0: high pass' }), 'filter.mod': forStyle('filter.style', [1, 2, 3, 4]) });
  put('XFX', 'xfx.style Style; stutter.division Stutter length; stutter.level Stutter level; chop.division Chopper speed; chop.depth Chopper depth; ring.freq Ring mod frequency; ring.level Ring mod level; flange.speed Flanger speed; flange.depth Flanger depth; duck.threshold Pumping threshold; duck.release Pumping release', {
    'stutter.division': { ...LIST, ...xfx(0) }, 'stutter.level': xfx(0), 'chop.division': { ...LIST, ...xfx(1, 2) }, 'chop.depth': xfx(1, 2), 'ring.freq': xfx(3), 'ring.level': xfx(3), 'flange.speed': xfx(4, 5), 'flange.depth': xfx(4, 5), 'duck.threshold': forStyle('xfx.style', [6], { help: 'The drum sounds make the other sounds softer' }), 'duck.release': forStyle('xfx.style', [6], { help: 'In steps. Higher is slower' }),
  });
  for (const r of ['filter.style', 'xfx.style']) byRole.get(r).relayout = true;
  const SECTIONS = Object.entries({ preset: 'Preset', morph: 'Morph', fx: 'Filter, XFX' }).map(([key, label]) => ({ key, label })), WIDE = ['Effects', 'Morph', 'Oscillator 1', 'Oscillator 2', 'XFX'], LAYOUT = [...new Set(P.map((p) => p.group))].map((group) => (WIDE.includes(group) ? { group, wide: true } : { group }));
  const GROUPS = { Morph: { note: 'Shift and Gender change your own voice. Style and Play mode change the voices that you play over MIDI.' }, 'Oscillator 1': { note: 'The two oscillators and the LFOs make the synth sound of the vocoder styles. NATURAL SHIFT and WARP SHIFT do not use them.' }, Echo: { note: 'The tempo is not in a preset: tap it on the unit.' } };

  // ---------------------------------------------------------------- the setup
  const setupParams = [], S = (group, sec, text, more = {}) => text.split(';').forEach((s) => { const m = /^\s*(\S+)\s+(.*?)\s*$/.exec(s), role = m[1], i = atSetup(role); setupParams.push({ key: `s.${role}`, label: m[2], section: sec, group, index: i, id: SETUP[i][0], ...shape(u, SETUP[i], more[role] || {}), get: (d) => setupVal(d, i), set: (d, v) => setSetup(d, i, v) }); });
  S('Input', 'main', 'mic.gain Microphone gain; phantom Phantom power; mic.builtin Gain of the built-in microphone; tone.on Tone; tone.style Tone style', { 'mic.gain': { help: 'In steps. The unit can find it by itself' }, phantom: { options: ONOFF, help: 'For condenser microphones, and for the buttons of a TC-Helicon microphone' }, 'mic.builtin': { help: 'While you sing into the microphone of the unit, with nothing in the microphone input' }, 'tone.on': { options: ONOFF, help: 'Equalizer, compressor, de-esser and gate' } });
  S('Output', 'main', 'phones.level Headphone level; lead.delay Lead delay; tune Tuning', { 'phones.level': { help: 'In steps' }, 'lead.delay': { help: 'Delays your dry voice, so that it is in time with the effects' } });
  S('Drums', 'main', 'drum.level Level; kit.kick Kick; kit.snare Snare; kit.hat Hi-hat', { 'kit.snare': { help: 'The unit then also takes the hi-hat that belongs to it' }, 'kit.hat': { help: 'Named by the snare it comes with' } });
  S('MIDI', 'midi', 'midi.channel Channel; midi.split Split direction; midi.splitnote Split note; midi.semis Transpose; midi.bend Pitch bend range', { 'midi.channel': { ...LIST, help: 'After a change, set the same channel for this editor' }, 'midi.split': { help: 'Which notes of the keyboard the unit takes' }, 'midi.splitnote': LIST, 'midi.semis': { help: 'In semitones' }, 'midi.bend': { help: 'In semitones' } });
  const keys = { control: 'list', options: ['Nothing', 'Double', 'Morph', 'HardTune', 'XFX', 'Echo', 'Filter', 'Sample: record', 'Sample: play', 'Looper', 'Next preset', 'Preset 1', 'Preset 2', 'Preset 3', 'Tap tempo'].map((t, i) => [i, t]) }, BUTTONS = ['mp75', 'right', 'bottom', 'left', 'top'].map((k) => `btn.${k}`).concat(range(3).map((i) => `btn3.${i + 1}`), range(6).map((i) => `btn6.${i + 1}`)), TAP = 14;
  S('Switches', 'switches', range(3).map((i) => `btn3.${i + 1} Switch-3: switch ${i + 1}`).concat(range(6).map((i) => `btn6.${i + 1} Switch-6: switch ${i + 1}`)).join(';'), many(BUTTONS, keys));
  S('Microphone buttons', 'switches', 'mic.mode Mic Control; btn.mp75 MP-75 button; btn.top MP-76 top; btn.left MP-76 left; btn.right MP-76 right; btn.bottom MP-76 bottom', { ...many(BUTTONS, keys), 'mic.mode': { help: 'For TC-Helicon microphones with buttons. It works with phantom power on' } });
  /** The unit keeps a mark for each button that is Tap tempo: its panel then times the taps. */
  const MASK = atSetup('tap.mask'), fixSetup = (d) => { setSetup(d, MASK, BUTTONS.reduce((m, r, i) => m | (setupVal(d, atSetup(r)) === TAP ? 2 << i : 0), 1)); return d; };
  for (const p of setupParams) { const { set } = p; if (p.key.startsWith('s.btn')) p.set = (d, v) => { set(d, v); fixSetup(d); }; if (p.key === 's.kit.snare') p.set = (d, v) => { set(d, v); setSetup(d, atSetup('kit.hat'), v); }; }
  const SETUP_SECTIONS = [{ key: 'main', label: 'Setup' }, { key: 'midi', label: 'MIDI' }, { key: 'switches', label: 'Switches' }], SETUP_LAYOUT = [...new Set(setupParams.map((p) => p.group))].map((group) => (group === 'Output' ? { group } : { group, wide: true }));

  // ---------------------------------------------------------------- translator: values move to and from the Play family by their names there
  const rowOf = (role) => PRESET[at(role)], text = (d, role) => textFor(rowOf(role), get(d, role)).trim(), linear = (v) => (v <= -36 ? 0 : 10 ** (Math.min(0, v) / 20)), dB = (x) => (x > 0.001 ? clampTo(20 * Math.log10(Math.min(1, x)), -35, 0) : -36);
  /** Echo knobs against decibels, as the unit works them out at 0, 50 and 100. */
  const KNOB = { 'echo.reverb': [-36, -19, -9], 'echo.delay': [-36, -22, -5] }, toDb = (role, v) => { const [a, b, c] = KNOB[role]; return v <= 50 ? a + (b - a) * v / 50 : b + (c - b) * (v - 50) / 50; }, toKnob = (role, x) => { const [a, b, c] = KNOB[role]; return clampTo(x <= b ? 50 * (x - a) / (b - a) : 50 + 50 * (x - b) / (c - b), 0, 100); };
  const DBL = ['1 VOICE TIGHT', '1 VOICE OCT DOWN', '1 VOICE OCT UP', 'OCT UP & OCT DN'], TR = [null, 'RADIO', 'MEGAPHONE', 'COMBO', 'OVERDRIVE'], TIMES = { HALF: null, 'DOTTED 1/4': 'DOTTED 1/4', QUARTER: 'QUARTER', 'DOTTED 1/8': 'DOTTED 1/8', EIGHTH: 'EIGHTH', SIXTEENTH: 'SIXTEENTH', 'CLASSIC SLAP': 'CLASSIC SLAP' }, yes = (q) => (q ? 'ON' : 'OFF'), named = PRESET.map((r, i) => [r[5], i]).filter(([r]) => r);
  const flanger = (d) => get(d, 'on.xfx') === 1 && [4, 5].includes(get(d, 'xfx.style'));
  function shared(d) {
    const o = { 'on.harm': 'OFF', 'on.dbl': yes(get(d, 'on.dbl')), 'dbl.style': DBL[get(d, 'dbl.style')], 'dbl.level': text(d, 'dbl.level'), 'on.ht': yes(get(d, 'on.ht')), 'ht.style': text(d, 'key') === 'CHROMATIC' ? 'CORRECT CHROMATIC' : 'CORRECT NATURAL', 'on.delay': yes(get(d, 'on.echo') && get(d, 'echo.delay')), 'on.rev': yes(get(d, 'on.echo') && get(d, 'echo.reverb')), 'rev.style': text(d, 'rev.style'), 'on.mod': yes(flanger(d)), 'on.tr': yes(get(d, 'on.filter') && get(d, 'filter.style')) };
    const k = text(d, 'key'), tr = TR[get(d, 'filter.style')], time = TIMES[text(d, 'delay.division').replace(' PING PONG', '')], db = (role) => `${Math.round(toDb(role, get(d, role)))} dB`; if (!/NATURAL|CHROM/.test(k)) o.key = k; if (tr) o['tr.style'] = tr; if (time) o['delay.style'] = time;
    if (flanger(d)) { o['mod.style'] = get(d, 'xfx.style') === 4 ? 'FLANGER' : 'MONO FLANGE'; } o['rev.level'] = db('echo.reverb'); o['delay.level'] = db('echo.delay'); return o;
  }
  function toCommon(d0) {
    const d = clean(d0), e = {}, octave = [[], [-12], [12], [12, -12]][get(d, 'dbl.style')];
    if (get(d, 'on.dbl') && octave.length) e.harmonizer = { type: 'Shift', level: linear(get(d, 'dbl.level')), voices: octave.map((semitones) => ({ semitones, level: 1 })) };
    if (get(d, 'on.echo') && get(d, 'echo.delay')) e.delay = { type: 'DELAY', level: linear(toDb('echo.delay', get(d, 'echo.delay'))) }; if (get(d, 'on.echo') && get(d, 'echo.reverb')) e.reverb = { type: text(d, 'rev.style'), level: linear(toDb('echo.reverb', get(d, 'echo.reverb'))) };
    if (flanger(d)) e.chorus = { type: text(d, 'xfx.style'), rate: numberIn(text(d, 'flange.speed')), level: get(d, 'flange.depth') / 100 }; if (get(d, 'on.filter') && get(d, 'filter.style') > 2) e.distortion = { type: text(d, 'filter.style'), drive: get(d, 'filter.mod') / 100, level: 1 };
    return { model: 1, kind: 'effect', name: nameOf(d), effects: e, extra: { family: FAMILY, model: u.MODEL, data: Array.from(d), head: Array.from(d.subarray(0, AT.values)), values: shared(d), match: hashBytes(d) } };
  }
  const find = (role, t) => textsOf(rowOf(role)).findIndex((n) => n.trim() === String(t ?? '').trim()), isOn = (v) => (typeof v === 'number' ? v % 2 === 1 : v !== undefined && !/^off$/i.test(String(v).trim()));
  /** From another unit of the family. This unit has other styles, so only what is like them moves. */
  function fromFamily(x) {
    const d = initPreset(), r = emptyReport(), v = x.values, on = (role, q) => putIn(d, `on.${role}`, +q); d.set(Uint8Array.from(x.head).subarray(0, AT.values)); r.mapped.push('Name');
    if (isOn(v['on.dbl'])) { const t = String(v['dbl.style']), k = DBL.indexOf(t.trim()); on('dbl', true); putIn(d, 'dbl.style', k >= 0 ? k : /UP.*(DN|DOWN)/.test(t) ? 3 : /OCT UP/.test(t) ? 2 : /OCT D/.test(t) ? 1 : 0); const l = find('dbl.level', v['dbl.level']); if (l >= 0) putIn(d, 'dbl.level', l - 36); r.approximated.push('Double: the nearest style, and the level'); }
    if (isOn(v['on.ht']) && v['ht.style'] !== undefined) { const k = find('key', v.key); on('ht', true); putIn(d, 'ht.amount', 100); putIn(d, 'key', /CHROMATIC/.test(v['ht.style']) ? 13 : k > 0 ? k : 0); r.approximated.push('HardTune: on, and the key'); } else if (isOn(v['on.ht'])) r.dropped.push('HardTune');
    const wet = isOn(v['on.rev']), late = isOn(v['on.delay']), db = (t) => numberIn(t) ?? -36; if (wet || late) on('echo', true);
    if (wet) { const k = find('rev.style', v['rev.style']); putIn(d, 'rev.style', k >= 0 ? k : /SPRING/.test(v['rev.style']) ? 2 : /PLATE/.test(v['rev.style']) ? 3 : /ARENA|CHURCH|WAREHOUSE|MUSEUM/.test(v['rev.style']) ? 1 : 0); putIn(d, 'echo.reverb', toKnob('echo.reverb', db(v['rev.level']))); r.approximated.push('Reverb: the nearest style, and the level'); }
    if (late) { const k = find('delay.division', v['delay.style']); putIn(d, 'delay.division', k >= 0 ? k : /PING/.test(v['delay.style']) ? 4 : 5); putIn(d, 'echo.delay', toKnob('echo.delay', db(v['delay.level']))); r.approximated.push('Delay: the nearest division, and the level'); }
    if (isOn(v['on.tr']) && v['tr.style'] !== undefined) { const t = String(v['tr.style']); on('filter', true); putIn(d, 'filter.style', /RADIO|PHONE/.test(t) ? 1 : /MEGA/.test(t) ? 2 : /TWEED|COMBO|STACK|AMP/.test(t) ? 3 : 4); r.approximated.push('Transducer: the nearest style of Filter'); }
    if (isOn(v['on.mod'])) { const t = String(v['mod.style']); if (/FLANG/.test(t)) { on('xfx', true); putIn(d, 'xfx.style', /MONO/.test(t) ? 5 : 4); putIn(d, 'flange.depth', 60); r.approximated.push('Mod: flanger in XFX'); } else r.dropped.push('Mod: its style'); }
    if (isOn(v['on.harm'])) r.dropped.push('Harmony'); if (Object.keys(v).some((k) => /^(amp|gmod|gdelay|grev|gtr|comp|body|boost|spk)\b/.test(k))) r.dropped.push('Guitar values'); return { data: clean(d), report: tidy(r) };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY) { if (x.model === u.MODEL && Array.isArray(x.data) && x.data.length === u.SIZE) { r.mapped.push('Preset (exact)'); return { data: clean(Uint8Array.from(x.data)), report: tidy(r) }; } if (Array.isArray(x.head) && x.head.length === AT.values && x.values) return fromFamily(x); }
    const d = clean(base || initPreset()), fx = c?.effects || {}, used = new Set(), on = (role, q) => putIn(d, `on.${role}`, +((q.level ?? 1) > 0));
    if (fx.harmonizer) { const steps = (fx.harmonizer.voices || []).map((q) => q?.semitones).filter(Number.isFinite), up = steps.some((s) => s >= 9), down = steps.some((s) => s <= -9); if (up || down) { on('dbl', fx.harmonizer); putIn(d, 'dbl.style', up && down ? 3 : up ? 2 : 1); if (Number.isFinite(fx.harmonizer.level)) putIn(d, 'dbl.level', dB(fx.harmonizer.level)); used.add('harmonizer'); r.approximated.push('Harmony: only its octaves, in Double'); } }
    if (fx.reverb) { const q = fx.reverb, t = String(q.type || ''), k = find('rev.style', t.toUpperCase()); on('echo', q); putIn(d, 'rev.style', k >= 0 ? k : /spring/i.test(t) ? 2 : /plate/i.test(t) ? 3 : 0); putIn(d, 'echo.reverb', toKnob('echo.reverb', dB(q.level ?? 0.1))); used.add('reverb'); r.approximated.push('Reverb: type and level'); }
    if (fx.delay) { const q = fx.delay; if ((q.level ?? 1) > 0) putIn(d, 'on.echo', 1); putIn(d, 'echo.delay', toKnob('echo.delay', dB(q.level ?? 0.1))); used.add('delay'); r.approximated.push('Delay: only the level. The unit takes the time from its tempo'); }
    if (fx.chorus) { const q = fx.chorus, l = textsOf(rowOf('flange.speed')); on('xfx', q); putIn(d, 'xfx.style', /mono/i.test(q.type || '') ? 5 : 4); if (Number.isFinite(q.rate)) putIn(d, 'flange.speed', 5 + l.reduce((b, t, k) => (Math.abs(numberIn(t) - q.rate) < Math.abs(numberIn(l[b]) - q.rate) ? k : b), 0)); if (Number.isFinite(q.level)) putIn(d, 'flange.depth', clampTo(100 * q.level, 0, 100)); used.add('chorus'); r.approximated.push('Chorus: as a flanger, with speed and depth'); }
    if (fx.distortion) { const q = fx.distortion; on('filter', q); putIn(d, 'filter.style', /amp|combo|tweed/i.test(q.type || '') ? 3 : 4); if (Number.isFinite(q.drive)) putIn(d, 'filter.mod', clampTo(100 * q.drive, 0, 100)); used.add('distortion'); r.approximated.push('Distortion: type and amount, in Filter'); }
    for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`); if (used.size) { if (c.name) setName(d, c.name); } else r.dropped.push('Nothing in the source sound that a vocal effects unit has: the preset keeps its values');
    return { data: clean(d), report: tidy(r) };
  }
  const shown = new Set(P.map((p) => p.index)), shownSetup = new Set(setupParams.map((p) => p.index)), HAT = atSetup('kit.hat'), SNARE = atSetup('kit.snare');
  /** A new style: the whole edit buffer, then controller 24 with another style and with this one. Only then the unit loads the synth sound of the style. */
  const LIVE = (p, d, ctx) => { if (p.key !== 'p.morph.style') return null; const v = get(d, 'morph.style'), c = 0xb0 | ((ctx?.channel ?? 0) & 15); return [Uint8Array.of(c, 24, v ? v - 1 : 1), Uint8Array.of(c, 24, v)]; };
  return { presetParams: P, byRole, SECTIONS, LAYOUT, GROUPS, setupParams, SETUP_SECTIONS, SETUP_LAYOUT, SETUP_GROUPS: {}, /* worked out from the headphone level */ SETUP_DERIVED: new Set([SETUP.findIndex(([n]) => n === 263)]), KEPT: range(PRESET.length).filter((i) => !shown.has(i)), SETUP_KEPT: range(SETUP.length).filter((i) => !shownSetup.has(i)), LOADS: new Set([at('morph.style')]), SETUP_LOADS: new Set(), SETUP_TOUCHES: new Set(), SETUP_ALSO: (i) => (BUTTONS.some((r) => atSetup(r) === i) ? [MASK] : i === SNARE ? [HAT] : []), fixSetup, LIVE, sync: (d) => d, toCommon, fromCommon };
}

// Viscount Legend, Legend Live, Legend Solo and Legend Exp: the settings and what they show, from their own program (1.09); see docs/devices/viscount-legend.md.
export const range = (n) => Array.from({ length: n }, (_, i) => i), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const num = (t) => { const v = parseFloat(String(t).replace(',', '.')); return Number.isFinite(v) ? v : null; };

// ------------------------------------------------------------------ the units
/** type: the number in the unit's answers. presets: what controller 25 takes on the upper manual. */
export const UNITS = {
  legend: { type: 3, name: 'Legend', presets: 9, sets: true, lower: true, soft: true },
  live: { type: 4, name: 'Legend Live', presets: 2, sets: true, lower: true, soft: true },
  solo: { type: 5, name: 'Legend Solo', presets: 4, sets: false, lower: false, soft: false, percussion: true },
  exp: { type: 6, name: 'Legend Exp', presets: 0, sets: false, lower: false, soft: false },
};
export const typeName = (t) => Object.values(UNITS).find((u) => u.type === t)?.name ?? 'other organ';

// ------------------------------------------------------------------ the panel: one byte for each controller, as the unit sends it
export const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"], CANCEL = 0, SET_A = 10, SET_B = 11;
const PANEL = [];
const place = (ch, cc) => { let i = PANEL.findIndex((x) => x.ch === ch && x.cc === cc); if (i < 0) i = PANEL.push({ ch, cc }) - 1; return i; };
/** Choices first: with a new set or preset the unit takes its own drawbars, so the drawbars follow. */
export const AT = { upper: place(0, 25), lower: place(1, 25) };
const bars = { u: range(9).map((i) => place(0, 12 + i)), l: range(9).map((i) => place(1, 12 + i)), p: range(2).map((i) => place(2, 12 + i)) };
export const BARS = bars;
for (const cc of [22, 73, 71, 72, 70, 84, 107, 89, 90, 9, 92, 95, 93, 91, 10, 26, 69, 68, 4, 5, 23, 105, 7, 106, 103, 100, 104, 102]) place(0, cc); place(1, 95);
export const PANEL_SIZE = PANEL.length, controllerAt = (i) => PANEL[i], offsetOf = (ch, cc) => PANEL.findIndex((x) => x.ch === ch && x.cc === cc);

const percent = (v) => `${Math.round(v / 1.27)}%`, fromPercent = (t) => { const v = num(t); return v === null ? null : clamp(Math.round(v * 1.27), 0, 127); };
const signed = (v) => (v === 64 ? '0' : `${v > 64 ? '+' : ''}${v - 64}`), fromSigned = (t) => { const v = num(t); return v === null ? null : clamp(Math.round(v) + 64, 0, 127); };
const at = (cc, ch = 0) => offsetOf(ch, cc);
const knob = (key, label, cc, group, help, more = {}) => ({ key, label, group, section: 'panel', offset: at(cc), min: 0, max: 127, format: percent, parse: fromPercent, help, ...more });
const two = (key, label, cc, group, names, help, more = {}) => { const o = more.offset ?? at(cc); return { key, label, group, section: 'panel', get: (d) => +(d[o] > 63), set: (d, v) => { if (+(d[o] > 63) !== +v) d[o] = v ? 127 : 0; }, options: [[0, names[0]], [1, names[1]]], help, ...more, offset: undefined, at: o }; };
const pick = (key, label, o, group, options, get, set, help, more = {}) => ({ key, label, group, section: 'panel', at: o, control: 'list', options, get: (d) => get(d[o]), set: (d, v) => { if (get(d[o]) !== Number(v)) d[o] = set(Number(v)); }, exact: (v) => set(get(v)), help, ...more });
const OFF_ON = ['Off', 'On'], VIB = ['V1', 'V2', 'V3', 'C1', 'C2', 'C3'];
export const WHEELS = ["Tonewheel '30", "Tonewheel '50", "Tonewheel '70"];
/** Names of the six organ models; the unit tells the names of the three alternatives. */
export const wheelOptions = (names) => range(6).map((i) => [i, i < 3 ? WHEELS[i] : names?.[i] || `Alternative ${i - 2}`]);
const presetOptions = (u) => [...(u.sets ? [[SET_A, 'Set A'], [SET_B, 'Set B'], [CANCEL, 'Cancel']] : [[CANCEL, 'Drawbars']]), ...range(u.presets).map((i) => [i + 1, `Preset ${i + 1}`])];
const presetOf = (u) => (v) => (v <= u.presets ? v : u.sets ? (v === SET_B ? SET_B : SET_A) : CANCEL);

export function panelParams(u, namesOf) {
  const bar = (m, i) => ({ key: `${m}${i}`, label: m === 'p' ? ["16'", "8'"][i] : FEET[i], group: 'Drawbars', section: 'panel', offset: bars[m][i], at: bars[m][i], min: 0, max: 127, control: 'drawbar', ...(m === 'p' ? { bar: 'brown' } : {}), format: (v) => (v / 127 * 8).toFixed(1).replace('.0', ''), parse: (t) => { const v = num(t); return v === null ? null : clamp(Math.round(v * 127 / 8), 0, 127); } });
  const G = { p: 'Percussion', v: 'Vibrato and chorus', o: 'Organ', d: 'Overdrive', r: 'Reverb', s: 'Rotary speaker', b: 'Pedals', q: 'Tone and volume', n: 'Drawbar sets' };
  const list = [
    ...range(9).map((i) => bar('u', i)), ...range(9).map((i) => bar('l', i)), ...range(2).map((i) => bar('p', i)),
    ...(u.presets ? [pick('preset.u', 'Upper', AT.upper, G.n, presetOptions(u), presetOf(u), (v) => v, 'What the upper manual plays', { relayout: true }), ...(u.lower ? [pick('preset.l', 'Lower', AT.lower, G.n, presetOptions(u), presetOf(u), (v) => v, 'What the lower manual plays', { relayout: true })] : [])] : []),
    pick('wheels', 'Tonewheel model', at(22), G.o, wheelOptions(), (v) => Math.min(5, v), (v) => v, 'The organ that is played', { dynamic: () => ({ options: wheelOptions(namesOf?.()) }) }),
    knob('click', 'Key click', 89, G.o, 'The noise of the key contacts'), knob('crosstalk', 'Crosstalk', 90, G.o, 'Tones of the other wheels'),
    two('perc.on', 'Percussion', 73, G.p, OFF_ON, u.sets ? 'Plays with Set B of the upper manual' : 'A short tone at the start of a note'), two('perc.soft', 'Volume', 71, G.p, ['Normal', 'Soft'], 'Soft is quieter'), two('perc.fast', 'Decay', 70, G.p, ['Slow', 'Fast'], 'How fast the tone ends'), two('perc.third', 'Harmonic', 72, G.p, ['2nd', '3rd'], 'The pitch of the percussion'),
    ...(u.percussion ? [knob('perc.level', 'Volume amount', 84, G.p, 'The highest volume of the percussion')] : []), knob('perc.time', 'Decay time', 107, G.p, 'The length of the percussion'),
    two('vib.u', 'Upper', 95, G.v, OFF_ON, 'For the upper manual'), two('vib.l', 'Lower', 95, G.v, OFF_ON, 'For the lower manual', { offset: at(95, 1) }), pick('vib.type', 'Type', at(93), G.v, VIB.map((t, i) => [i, t]), (v) => Math.min(5, Math.floor(v / 22)), (v) => v * 22, 'V: vibrato. C: chorus. 3 is the strongest'),
    knob('drive', 'Drive', 9, G.d, 'The level of the overdrive'), two('drive.type', 'Type', 92, G.d, ['Classic', 'Rock'], 'The kind of overdrive'),
    two('reverb.type', 'Type', 10, G.r, ['Hall', 'Spring'], 'The kind of reverb'), knob('reverb', 'Level', 91, G.r, 'The level of the reverb'), ...(u.type === 6 ? [two('reverb.place', 'Position', 26, G.r, ['After the rotary', 'Before the rotary'], 'Where the reverb is in the signal')] : []),
    pick('rotary.speed', 'Speed', at(68), G.s, [[0, 'Stop'], [1, 'Slow'], [2, 'Fast']], (v) => (v < 32 ? 0 : v < 96 ? 1 : 2), (v) => [0, 64, 127][v], 'The speed of the rotors'), two('rotary.type', 'Type', 69, G.s, ['Classic', 'Rock'], 'How the speaker is heard'), two('rotary.direct', 'Rotary direct', 4, G.s, OFF_ON, 'On: the main outputs give the sound without the rotary speaker'),
    two('pedal.direct', 'Pedals direct', 5, G.b, OFF_ON, 'On: the pedals do not go through the rotary speaker'), ...(u.type === 6 ? [] : [two('pedal.lower', 'Pedals to lower', 23, G.b, OFF_ON, 'The lower manual plays the pedal sound')]), knob('pedal.sustain', 'Sustain', 105, G.b, 'How long the pedals sound after the release'),
    knob('volume', 'Volume', 7, G.q, 'The volume of the instrument'), ...(u.soft ? [two('soft', 'Volume tab', 106, G.q, ['Normal', 'Soft'], 'Soft is quieter')] : []), ...[['bass', 'Bass', 103], ['middle', 'Middle', 100], ['treble', 'Treble', 104]].map(([k, t, c]) => knob(k, t, c, G.q, '0 is the middle position', { format: signed, parse: fromSigned })), knob('tuning', 'Tuning', 102, G.q, 'Half a semitone down to half a semitone up', { format: signed, parse: fromSigned }),
  ];
  for (const p of list) { p.at ??= p.offset; if (p.offset === undefined) delete p.offset; }
  return list;
}
export function initPanel() {
  const d = new Uint8Array(PANEL_SIZE), set = (cc, v, ch = 0) => { d[at(cc, ch)] = v; };
  d[AT.upper] = SET_B; d[AT.lower] = SET_B; for (const m of ['u', 'l']) for (const i of [0, 1, 2]) d[bars[m][i]] = 127; d[bars.p[0]] = 127; set(22, 1); set(7, 127); set(84, 64); set(107, 64); set(89, 64); set(90, 32); set(91, 32); set(68, 64); for (const cc of [100, 102, 103, 104]) set(cc, 64); set(93, 88); return d;
}

// ------------------------------------------------------------------ the sound settings: 85 numbers (32-bit), which nobody checks in the unit
export const COUNT = 85, SOUND_SIZE = COUNT * 4;
/** The start values of the program 1.09. */
export const DEF = [100, 100, 100, 30, 6, 100, 5000, 0.7, 3, -6, 360, 1, 0, 1, 1.6, 0.3, -2, 360, 1, 5, 1, 3, 2, 2.2, 4, 90, 0, 5.52, 80, 6.8567, -1, -9.5, 1600, -15, -2.5, 0.15, 0.22, 1730, 8, 25, 31, 41, 44, 405, 1.5, 1.5, 2, 0.7, 0.7, 1, 46, 390, 10.5, 9.5, 20, 4, 1.3, 3.8,
  -1.2, -1.6, 180, -3, 180, 500, -3, 50, 0, -1.2, -1.6, 180, -2, 0, 500, -3, 250, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
export const real = (d, i) => new DataView(d.buffer, d.byteOffset, d.byteLength).getFloat32(4 * i, true), putReal = (d, i, v) => new DataView(d.buffer, d.byteOffset, d.byteLength).setFloat32(4 * i, v, true);
export const initSound = () => { const d = new Uint8Array(SOUND_SIZE); DEF.forEach((v, i) => putReal(d, i, v)); return d; };

const DRIVES = [['Standard Classic', [-6, 360, 1, 0, 1, 1.6, 0.3]], ['Standard Rock', [-2, 360, 1, 5, 1, 3, 2]], ['JdF Classic', [-6, 360, 0.3, 5, 1, 3, 3]], ['JdF Rock', [6, 430, 1, 12, 0.15, 1.6, 1]], ['Classic 1.2', [-3, 1500, 0.3, 3, 1, 3, 0.1]], ['Rock 1.2', [-3, 360, 0.3, 5, 1, 3, 3]], ['Analog', [-5, 360, 1, 6, 0.85, 2.7, 2.6]], ['Crunch', [-6, 430, 1, 12, 0.15, 2.3, 0.8]]];
const near = (a, b) => Math.abs(a - b) < 1e-3 * Math.max(1, Math.abs(b));
const SOUND = [], S = { a: 'Click', b: 'Drawbars and pedals', c: 'Overdrive', d: 'Reverb', e: 'Vibrato and chorus', f: 'Rotary motors', g: 'Rotary speaker' };
/** A control over numbers of the table. The value of the control is a whole number of steps; read(d) and write(d, value) work in the shown unit. */
function real1(key, label, group, section, ids, min, max, step, unit, read, write, help = '') {
  const k = Math.round(1 / step) || 1, big = step > 1 ? step : 1, places = step >= 1 ? 0 : step >= 0.1 ? 1 : 2, toStep = (v) => clamp(Math.round(v * k / big), Math.round(min * k / big), Math.round(max * k / big)), show = (v) => `${unit === ' dB' && v > 0 ? '+' : ''}${(v * big / k).toFixed(places)}${unit}`;
  SOUND.push({ key, label, group, section, ids, min: toStep(min), max: toStep(max), get: (d) => toStep(read(d)), set: (d, v) => { if (toStep(read(d)) !== Number(v)) write(d, Number(v) * big / k); }, format: show, parse: (t) => { const v = num(t); return v === null ? null : toStep(v); }, help });
}
const plain = (key, label, group, section, i, min, max, step, unit, help) => real1(key, label, group, section, [i], min, max, step, unit, (d) => real(d, i), (d, v) => putReal(d, i, v), help);
const gain = (key, label, group, ids, help) => real1(key, label, group, 'organ', ids, -12, 12, 0.1, ' dB', (d) => 20 * Math.log10(Math.max(1e-3, real(d, ids[0])) / 100), (d, v) => ids.forEach((i) => putReal(d, i, 100 * 10 ** (v / 20))), help);
const share = (key, label, group, section, ids, main, min, max, help) => real1(key, label, group, section, ids, min, max, 1, '%', (d) => real(d, main) / DEF[main] * 100, (d, v) => ids.forEach((i) => putReal(d, i, DEF[i] * v / 100)), help);
const drive = (key, label, from) => SOUND.push({ key, label, group: S.c, section: 'effects', ids: range(7).map((i) => from + i), control: 'list', options: [...DRIVES.map(([t], i) => [i, t]), [DRIVES.length, 'Other']], get: (d) => { const i = DRIVES.findIndex(([, v]) => v.every((x, k) => near(real(d, from + k), x))); return i < 0 ? DRIVES.length : i; }, set: (d, v) => DRIVES[v]?.[1].forEach((x, k) => putReal(d, from + k, x)), help: `The overdrive that the panel choice "${label}" plays` });
gain('click.keys', 'Manuals', S.a, [0, 1], 'The click of both manuals'); gain('click.perc', 'Percussion', S.a, [2], 'The click of the percussion'); gain('click.bass', 'Pedals', S.a, [3], 'The click of the pedals');
plain('click.freq', 'Frequency', S.a, 'organ', 6, 500, 7000, 10, ' Hz', 'Equalizer of the click'); plain('click.q', 'Q', S.a, 'organ', 7, 0.3, 2, 0.05, '', 'A high value makes a narrow band'); plain('click.gain', 'Gain', S.a, 'organ', 8, -12, 12, 0.1, ' dB', 'Equalizer of the click');
FEET.forEach((t, i) => plain(`level${i}`, t, S.b, 'organ', 76 + i, -6, 3, 0.1, ' dB', 'The level of this drawbar')); plain('pedals', 'Pedals', S.b, 'organ', 4, -12, 12, 0.1, ' dB', 'The level of the pedals'); plain('tone', 'Tone control', S.b, 'organ', 5, 0, 100, 1, '%', 'The treble of the preamplifier');
drive('drive.classic', 'Classic', 9); drive('drive.rock', 'Rock', 16);
plain('hall.time', 'Hall time', S.d, 'effects', 23, 0.5, 4, 0.1, ' s', 'The length of the reverb'); plain('hall.damp', 'Hall damping', S.d, 'effects', 24, 1, 8, 0.1, ' kHz', 'The treble above it ends sooner'); plain('hall.size', 'Hall size', S.d, 'effects', 25, 0, 100, 1, '', 'The size of the room');
plain('spring.time', 'Spring time', S.d, 'effects', 26, -20, 0.5, 0.1, '', 'The length of the reverb'); plain('spring.damp', 'Spring damping', S.d, 'effects', 27, 0.5, 10, 0.05, ' kHz', 'The treble above it ends sooner'); plain('spring.size', 'Spring size', S.d, 'effects', 28, 0, 100, 1, '', 'The size of the spring');
plain('vib.rate', 'Speed', S.e, 'effects', 29, 6, 7, 0.01, ' Hz', 'Vibrato and chorus'); share('vib.depth', 'Depth', S.e, 'effects', [39, 40, 41], 39, 50, 110, 'V1 to V3 and C1 to C3. 100% is the start value');
real1('vib.level', 'Vibrato level', S.e, 'effects', [30], -6, 6, 0.1, ' dB', (d) => real(d, 30) - DEF[30], (d, v) => putReal(d, 30, DEF[30] + v), '0 is the start value');
const chorus = (d) => { const a = real(d, 31) - DEF[31], b = real(d, 34) - DEF[34], mix = (a - b) / 0.18; return { mix: 100 + mix, level: a - 0.12 * mix }; }, putChorus = (d, { mix, level }) => { putReal(d, 31, DEF[31] + (mix - 100) * 0.12 + level); putReal(d, 34, DEF[34] - (mix - 100) * 0.06 + level); };
real1('chorus.mix', 'Chorus mix', S.e, 'effects', [31, 34], 50, 150, 1, '%', (d) => chorus(d).mix, (d, v) => putChorus(d, { ...chorus(d), mix: v }), '100% is the start value'); real1('chorus.level', 'Chorus level', S.e, 'effects', [31, 34], -6, 6, 0.1, ' dB', (d) => chorus(d).level, (d, v) => putChorus(d, { ...chorus(d), level: v }), '0 is the start value');
real1('vib.am', 'Tremolo', S.e, 'effects', [35, 36], 0, 100, 1, '%', (d) => real(d, 35) * 100, (d, v) => { putReal(d, 35, v / 100); putReal(d, 36, DEF[36] * Math.min(1, v / (DEF[35] * 100))); }, 'The change of volume in vibrato and chorus');
plain('vib.freq', 'Equalizer frequency', S.e, 'effects', 32, 200, 3000, 10, ' Hz', 'Equalizer of vibrato and chorus'); plain('vib.gain', 'Equalizer gain', S.e, 'effects', 33, -15, 12, 0.1, ' dB', 'Equalizer of vibrato and chorus'); plain('chorus.freq', 'Chorus frequency', S.e, 'effects', 37, 200, 3000, 10, ' Hz', 'Equalizer of the chorus'); plain('chorus.gain', 'Chorus gain', S.e, 'effects', 38, -12, 12, 0.1, ' dB', 'Equalizer of the chorus');
for (const [k, t, slow, up, down, a, b] of [['horn', 'Horn', 42, [44, 45, 47], [46, 48, 49], 45, 49], ['drum', 'Drum', 50, [52, 53, 55], [54, 56, 57], 53, 57]]) {
  plain(`${k}.slow`, `${t} slow`, S.f, 'rotary', slow, 30, 60, 1, ' RPM', 'The slow speed'); plain(`${k}.fast`, `${t} fast`, S.f, 'rotary', slow + 1, 360, 420, 1, ' RPM', 'The fast speed');
  share(`${k}.up`, `${t} rise`, S.f, 'rotary', up, a, 50, 150, 'How the rotor gets faster. 100% is the start value'); share(`${k}.down`, `${t} fall`, S.f, 'rotary', down, b, 50, 150, 'How the rotor gets slower. 100% is the start value');
}
for (const [k, t, o] of [['c', 'Classic', 58], ['r', 'Rock', 67]]) {
  const g = `${S.g}: ${t}`, one = (id, label, i, ...x) => plain(`${k}.${id}`, label, g, 'rotary', o + i, ...x);
  one('level', 'Horn level', 0, -12, 12, 0.1, ' dB', 'The horn against the drum'); one('leak', 'Horn leakage', 1, -60, 12, 0.1, ' dB', 'The direct sound of the horn'); one('hornf', 'Horn color frequency', 5, 500, 4000, 10, ' Hz', 'Equalizer of the horn'); one('horng', 'Horn color gain', 6, -6, 6, 0.1, ' dB', 'Equalizer of the horn');
  one('dlevel', 'Drum level', 3, -12, 12, 0.1, ' dB', 'The drum against the horn'); one('drumf', 'Drum color frequency', 7, 50, 400, 1, ' Hz', 'Equalizer of the drum'); one('drumg', 'Drum color gain', 8, -6, 6, 0.1, ' dB', 'Equalizer of the drum'); one('horna', 'Horn microphones', 2, 0, 180, 1, '°', 'The angle between the two microphones'); one('druma', 'Drum microphones', 4, 0, 180, 1, '°', 'The angle between the two microphones');
}
export const SOUND_PARAMS = SOUND;
/** What each number may be: the ends of its control, its start value and the overdrives. */
export const LIMITS = range(COUNT).map((i) => {
  if (i === 31) return [DEF[31] - 12, DEF[31] + 12]; if (i === 34) return [DEF[34] - 9, DEF[34] + 9];
  const all = [DEF[i]], p = SOUND.find((x) => x.ids.includes(i)); if (p.options) all.push(...DRIVES.map(([, v]) => v[p.ids.indexOf(i)])); else for (const v of [p.min, p.max]) { const d = initSound(), other = p.min === v ? p.max : p.min; p.set(d, other); p.set(d, v); all.push(real(d, i)); }
  return [Math.min(...all), Math.max(...all)];
});
export const allowed = (i, v) => i < COUNT && Number.isFinite(v) && v >= LIMITS[i][0] - 1e-3 * Math.max(1, Math.abs(LIMITS[i][0])) && v <= LIMITS[i][1] + 1e-3 * Math.max(1, Math.abs(LIMITS[i][1]));
/** The same settings with every number in its limits. */
export function cleanSound(d) { const o = Uint8Array.from(d); for (const i of range(COUNT)) { const v = real(o, i); if (!Number.isFinite(v)) putReal(o, i, DEF[i]); else if (!allowed(i, v)) putReal(o, i, clamp(v, ...LIMITS[i])); } return o; }

// ------------------------------------------------------------------ the additional functions
export const MODEL = 12, USB_MODE = 1, FUNCTIONS = 14;
const FN = [['Gospel set', ['Off', 'On'], 'Exchanges the drawbars of the two manuals'], ['USB MIDI', ['Expander', 'Sequencer'], 'Sequencer: the unit sends its panel over USB'], ['Upper layer', ['Off', 'On'], 'On: the upper manual also sends notes with velocity to other instruments'], ['Lower layer', ['Off', 'On'], 'On: the lower manual also sends notes with velocity to other instruments'],
  ['Pedals to lower mode', ['Split', 'Layer'], 'Layer: the pedal sound is on the whole manual'], ['Expression at rest', ['Silent', 'Quiet'], 'What the lowest pedal position gives'], ['Expression to MIDI', ['Off', 'On'], 'The pedal also sends controller 11'], ['Analog input', ['Before the effects', 'After the effects'], 'Where the input joins the organ'],
  ['External effects', ['Whole organ', 'Upper manual'], 'What goes to the effects loop'], ['Reverb', ['After the rotary', 'Before the rotary'], 'Where the reverb is in the signal'], ['Hold pedal', ['Internal and external', 'External'], 'Which sounds the hold pedal holds'], ['Rotary pedal', ['Switch', 'Hold'], 'Hold: the other speed only while you press the pedal'], null, ['Memphis style', ['Off', 'On'], 'The drum of the rotary speaker stays still']];
/** The Solo has no Gospel set and no upper layer. The Exp takes the organ model only, which is on the Panel page. */
export const functionParams = (u) => (u.type === 6 ? [] : FN.flatMap((f, i) => (!f || (u.type === 5 && (i === 0 || i === 2)) ? [] : [{ key: `f${i}`, index: i, label: f[0], group: i === 1 || i === 2 || i === 3 || i === 6 || i === 10 ? 'MIDI' : i === 5 || i === 11 || i === 4 ? 'Pedals' : 'Sound', section: 'functions', offset: i, options: f[1].map((t, k) => [k, t]), control: 'list', help: f[2] }])));
export const initFunctions = () => { const d = new Uint8Array(FUNCTIONS); d[1] = d[4] = d[5] = 1; d[MODEL] = 2; return d; };

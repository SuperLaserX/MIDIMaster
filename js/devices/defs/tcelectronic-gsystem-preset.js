// TC Electronic G-System: the controls of a preset, with the texts of the unit's own display, and the translator.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { BLOCKS, KEYS, NAMES, NOTED, ON, SIZE, TARGETS, TEXTS, ccOn, clampTo, follow, initPreset, isOn, modifier, nameOf, pair, range, rowsOf, setCcOn, setModifier, setName, setOn, setType, setVal, setWhole, tidyPreset, typeOf, val, whole } from './tcelectronic-gsystem-common.js';

/** The tap tempo of the connected unit: note lengths are counted from it. It is not in a preset. */
export const clock = { tempo: 500 };
export const opts = (l) => l.map((t, i) => [i, t]), ONOFF = { options: opts(['Off', 'On']) };
const signed = (v) => (v > 0 ? `+${v}` : `${v}`), number = (t) => Number.parseFloat(String(t).replace(',', '.')), scaled = (t) => number(t) * (/k/i.test(t) ? 1000 : /mhz/i.test(t) ? 0.001 : 1);
/** The value whose text is nearest to a typed one. */
const typed = ([first, list]) => (t) => { const s = String(t).trim().toLowerCase(), same = list.findIndex((x) => x.toLowerCase() === s); if (same >= 0) return first + same; const want = scaled(s); if (!(want > 0)) return NaN; const far = (x) => { const v = scaled(x); return v > 0 ? Math.abs(Math.log(v / want)) : Infinity; }; return first + list.reduce((best, x, i) => (far(x) < far(list[best]) ? i : best), 0); };
const UNIT = {
  pct: { format: (v) => `${v}%` }, num: { format: (v, min) => (min < 0 ? signed(v) : `${v}`) }, sec: { format: (v) => `${(v / 10).toFixed(1)} s`, parse: (t) => Math.round(10 * number(t)) }, ms: { format: (v) => `${v} ms` }, ms10: { format: (v) => `${(v / 10).toFixed(1)} ms`, parse: (t) => Math.round(10 * number(t)) }, db: { format: (v) => `${v} dB` }, dbs: { format: (v) => `${v} dB/s` }, cent: { format: (v) => `${signed(v)} cent` },
  pan: { format: (v) => (v ? `${Math.abs(v)}${v < 0 ? 'L' : 'R'}` : 'Center'), parse: (t) => (/^c/i.test(t) ? 0 : number(String(t).replace(/[lr]/gi, '')) * (/l/i.test(t) ? -1 : 1)) },
};
const KNOBS = ['freq', 'speed', 'width'];
/** Longer texts where the display cuts a word. */
const LONG = { tempo: { 0: 'Off' }, dtempo: { 0: 'Off' }, order: ['2nd order', '4th order'], wave: ['Triangle', 'Sine'], locolor: { 6: 'No bass' }, octaves: ['1 octave', '2 octaves'], select: ['Speed 1', 'Speed 2'], autoon: { 7: 'Always on' }, scale: ['Ionian (major)', 'Dorian', 'Phrygian', 'Lydian', 'Mixolydian', 'Aeolian (minor)', 'Locrian', 'Minor pentatonic', 'Major pentatonic', 'Blues', 'Diminished, half-whole', 'Diminished, whole-half', 'Whole tone', 'Melodic minor', 'Harmonic minor', 'Super Locrian', 'Lydian flat 7', 'Phrygian major'] };
const SCALE_NOTES = ['0 2 4 5 7 9 11', '0 2 3 5 7 9 10', '0 1 3 5 7 8 10', '0 2 4 6 7 9 11', '0 2 4 5 7 9 10', '0 2 3 5 7 8 10', '0 1 3 5 6 8 10', '0 3 5 7 10', '0 2 4 7 9', '0 3 5 6 7 10', '0 1 3 4 6 7 9 10', '0 2 3 5 6 8 9 11', '0 2 4 6 8 10', '0 2 3 5 7 9 11', '0 2 3 5 7 8 11', '0 1 3 4 6 8 10', '0 2 4 6 7 9 10', '0 1 4 5 7 8 10'].map((l) => l.split(' ').map(Number));
const listOf = (kind) => TEXTS[kind][1].map((t, i) => LONG[kind]?.[i] ?? t), kindFor = (k, row) => (k === 'pit' && row[2] === 'num' ? (/^Pan/.test(row[1]) ? 'pan' : 'cent') : k === 'dly' && /^Pan/.test(row[1]) ? 'pan' : row[2]);
export function textOf(k, row, v) { const kind = kindFor(k, row); return UNIT[kind] ? UNIT[kind].format(v, row[3]) : listOf(kind)[v - TEXTS[kind][0]]; }
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, ''), TITLE = { cmp: 'Compressor', flt: 'Filter', mod: 'Modulation', pit: 'Pitch', rev: 'Reverb', gate: 'Noise gate', dly: 'Delay', eq: 'Equalizer' }, SECTION = { cmp: 'dyn', gate: 'dyn', eq: 'dyn', flt: 'mod', mod: 'mod', pit: 'mod', dly: 'space', rev: 'space' };
export const BLOCK_NAMES = TITLE, SECTIONS = [{ key: 'main', label: 'Preset' }, { key: 'dyn', label: 'Dynamics and EQ' }, { key: 'mod', label: 'Filter, modulation, pitch' }, { key: 'space', label: 'Delay and reverb' }, { key: 'pedal', label: 'Pedals and encoders' }];
const NO_MENU = 'The unit has no menu for this value, but its sound uses it';
const HELP = {
  Tempo: 'A note length sets the speed or the time from the tap tempo of the unit', 'Tempo 1': 'A note length sets the first value from the tap tempo of the unit', 'Tempo 2': 'A note length sets the second value from the tap tempo of the unit',
  'cmp.Drive': 'More drive: more compression, and more level', 'flt.Auto on': 'The wah comes on when you move the pedal, and goes off after this time', 'mod.Bypass': 'The way of the dry signal while the effect is off', 'mod.Attack': 'The time from speed 1 to speed 2', 'mod.Release': 'The time from speed 2 to speed 1', 'mod.Golden ratio': 'The depth follows the speed', 'dly.Damping': 'How far the repeats go down while you play', 'dly.Sensitivity': 'The level of your playing that turns the repeats down', 'dly.Offset': 'Moves the right repeats against the left ones', 'gate.Damping': 'How far the gate turns the signal down', 'pit.Pitch': 'How far the pitch is from the dry sound',
};

export const presetParams = [], main = (key, label, group, more) => presetParams.push({ key, label, section: 'main', group, get: (d) => whole(d, key), set: (d, v) => setWhole(d, key, v), live: { whole: key }, ...more });
const CLOSED = range(16).map((v) => [v, v ? range(4).filter((i) => v >> i & 1).map((i) => i + 1).join(', ') : 'None']);
main('routing', 'Routing', 'Preset', { options: opts(['Serial', 'Parallel', 'Semi-parallel', 'Serial 2']), help: 'The order of the effects. With the routing lock on, the unit keeps its own' });
for (const [key, label] of [['left', 'Left output'], ['right', 'Right output']]) main(key, label, 'Preset', { min: -100, max: 0, signed: true, format: UNIT.db.format });
main('boost', 'On', 'Boost', ONOFF); main('boostLevel', 'Level', 'Boost', { min: 0, max: 10, format: UNIT.db.format, help: 'The unit limits it with Boost max of its settings' });
for (const n of [1, 2, 3, 4]) main(`loop${n}`, `Loop ${n}`, 'Loops', ONOFF); main('insert', 'Insert', 'Loops', { ...ONOFF, help: 'The loop for the preamp' });
main('relay', 'In use', 'Relay jacks', { options: opts(['A', 'B']), help: 'The relay contacts can switch the channels of an amplifier' }); for (const x of ['A', 'B']) main(`jack${x}`, `Closed in ${x}`, 'Relay jacks', { options: CLOSED, control: 'list', help: `The contacts (1-4) that are closed while ${x} is in use` });
range(18).forEach((i) => presetParams.push({ key: `cc${i + 1}`, label: `#${i + 1}`, section: 'main', group: 'MIDI CC switches', ...ONOFF, get: (d) => ccOn(d, i), set: (d, v) => setCcOn(d, i, v), live: { cc: true }, help: 'Only for a switch whose function is MIDI CC, see Settings' }));

for (const k of KEYS) {
  const { rows } = BLOCKS[k], names = NAMES[k], base = { section: SECTION[k], group: TITLE[k] };
  presetParams.push({ key: `${k}.on`, label: 'On', ...base, ...ONOFF, get: (d) => +isOn(d, k), set: (d, v) => setOn(d, k, v), live: { k, i: ON[k] } });
  if (names.length) presetParams.push({ key: `${k}.type`, label: 'Type', ...base, options: opts(names), relayout: true, get: (d) => typeOf(d, k), set: (d, v) => setType(d, k, v), live: { k } });
  for (const row of rows) {
    const [i, label, , min, max, types, bare] = row, kind = kindFor(k, row), T = TEXTS[kind], id = `${k}.${slug(label)}`, key = presetParams.some((p) => p.key === id) ? `${id}.${types[0]}` : id, noted = NOTED.find((n) => n.k === k && n.tempo === i && n.types.some((t) => types.includes(t)));
    const p = { key, label, ...base, get: (d) => clampTo(val(d, k, i), min, max), set: (d, v) => { setVal(d, k, i, clampTo(v, min, max)); pair(d, k); if (noted) follow(d, clock.tempo, noted); }, live: noted ? { k } : { k, i }, ...(noted ? { relayout: true } : {}) };
    if (T && !KNOBS.includes(kind)) p.options = listOf(kind).slice(min - T[0], max - T[0] + 1).map((t, n) => [min + n, t]); else Object.assign(p, { min, max, ...(min < 0 ? { signed: true } : {}), format: (v) => textOf(k, row, v) }, T ? { parse: typed(T) } : UNIT[kind].parse ? { parse: UNIT[kind].parse } : {});
    const help = bare ? NO_MENU : HELP[`${k}.${label}`] ?? HELP[label]; if (help) p.help = help; if (types.length < (names.length || 1)) p.dynamic = (d) => (types.includes(typeOf(d, k)) ? {} : { hidden: true }); presetParams.push(p);
  }
}

/** What a modifier can move with the type of now: the row of the value, or nothing. */
export const targetOf = (d, k, n) => { const i = TARGETS[k].places[typeOf(d, k)][n]; return i === undefined ? null : rowsOf(d, k).find((r) => r[0] === i) ?? null; };
const SOURCES = ['None', 'Volume pedal', 'Expression pedal', 'Encoder A', 'Encoder B', 'Encoder C'];
for (const [k, { first, places }] of Object.entries(TARGETS)) range(Math.max(...places.map((l) => l.length))).forEach((n) => {
  const m = first + n, base = { section: 'pedal', group: `${TITLE[k]} moved by`, live: { m } }, title = (d) => targetOf(d, k, n)?.[1];
  presetParams.push({ key: `m${m}.source`, label: `Value ${n + 1}`, ...base, options: opts(SOURCES), relayout: true, get: (d) => modifier(d, m)[0], set: (d, v) => { const x = modifier(d, m); x[0] = v; setModifier(d, m, x); }, dynamic: (d) => (title(d) ? { label: title(d) } : { hidden: true }) });
  [['min', 'lowest', 'at its lowest'], ['mid', 'middle', 'at its middle'], ['max', 'highest', 'at its highest']].forEach(([key, label, where], j) => presetParams.push({ key: `m${m}.${key}`, label: `Value ${n + 1}, ${label}`, ...base, min: 0, max: 100, format: UNIT.pct.format, get: (d) => modifier(d, m)[1 + j], set: (d, v) => { const x = modifier(d, m); x[1 + j] = clampTo(v, 0, 100); setModifier(d, m, x); }, help: `The value with the pedal or encoder ${where} position, in percent of its range`, dynamic: (d) => (title(d) && modifier(d, m)[0] ? { label: `${title(d)}, ${label}` } : { hidden: true }) }));
});
/** What is on, for lists and pictures. */
export const summary = (d) => KEYS.filter((k) => isOn(d, k)).map((k) => NAMES[k][typeOf(d, k)] ?? TITLE[k]).join(', ') || 'No effect on';

// ------------------------------------------------------------------ translator
const FAMILY = 'tcelectronic-gsystem', num = (v) => typeof v === 'number' && Number.isFinite(v), unit = (v) => Math.max(0, Math.min(1, v)), on = (e) => (e && (e.level ?? 1) > 0 ? e : null);
const row = (d, k, label) => rowsOf(d, k).find((r) => r[1] === label), read = (d, k, label) => { const r = row(d, k, label); return r ? val(d, k, r[0]) : undefined; }, shown = (d, k, label) => { const r = row(d, k, label); return r ? textOf(k, r, val(d, k, r[0])) : ''; };
const put = (d, k, label, v) => { const r = row(d, k, label); if (r && num(v)) { setVal(d, k, r[0], clampTo(v, r[3], r[4])); pair(d, k); } }, near = (d, k, label, want) => { const r = row(d, k, label); if (r && num(want) && want > 0) setVal(d, k, r[0], clampTo(typed([TEXTS[r[2]][0], TEXTS[r[2]][1]])(String(want)), r[3], r[4])); };
const qOf = (octaves) => 1 / (2 * Math.sinh((Math.LN2 / 2) * octaves)), octavesOf = (q) => (2 / Math.LN2) * Math.asinh(1 / (2 * q));
function voiceCents(d, n) { const v = read(d, 'pit', `Voice ${n}`); if (typeOf(d, 'pit') !== 4) return v; const s = SCALE_NOTES[read(d, 'pit', 'Scale')], l = s.length, at = Math.sign(v) * (Math.abs(v)); return 100 * (12 * Math.floor(at / l) + s[((at % l) + l) % l]); }
export function toCommon(d0) {
  const d = tidyPreset(d0), e = {}, stages = [], type = (k) => NAMES[k][typeOf(d, k)], level = (k) => (read(d, k, 'Mix') ?? 100) / 100;
  if (isOn(d, 'cmp')) stages.push({ type: 'compressor', style: type('cmp'), ...(row(d, 'cmp', 'Threshold') ? { threshold: read(d, 'cmp', 'Threshold'), ratio: shown(d, 'cmp', 'Ratio') === 'inf:1' ? 100 : number(shown(d, 'cmp', 'Ratio')) || 1 } : { amount: read(d, 'cmp', 'Drive') / 20 }) });
  if (isOn(d, 'gate')) stages.push({ type: 'gate', threshold: read(d, 'gate', 'Threshold') }); if (stages.length) e.dynamics = { type: stages[0].type, level: 1, stages };
  if (isOn(d, 'eq')) e.eq = { type: 'EQ', bands: [1, 2, 3].map((n) => ({ name: `Band ${n}`, kind: 'peak', hz: scaled(shown(d, 'eq', `Band ${n} frequency`)), gain: read(d, 'eq', `Band ${n} gain`), q: Math.round(100 * qOf(number(shown(d, 'eq', `Band ${n} width`)))) / 100 })) };
  if (isOn(d, 'flt')) e.wah = { type: type('flt'), level: 1, ...(row(d, 'flt', 'Speed') ? { hz: scaled(shown(d, 'flt', 'Speed')) } : {}) };
  if (isOn(d, 'mod')) { const speed = row(d, 'mod', 'Speed') ? 'Speed' : `Speed ${read(d, 'mod', 'Speed in use') + 1}`, fb = read(d, 'mod', 'Feedback'); e.modulation = { type: type('mod'), rate: unit(read(d, 'mod', speed) / 208), hz: scaled(shown(d, 'mod', speed)), depth: read(d, 'mod', 'Depth') / 100, ...(fb === undefined ? {} : { feedback: fb / 100 }), level: level('mod') }; }
  if (isOn(d, 'pit')) { const t = type('pit'), dir = read(d, 'pit', 'Direction') ? 1 : -1, cents = { Whammy: dir * 12 * (1 + read(d, 'pit', 'Range')) * read(d, 'pit', 'Pitch'), Octaver: dir * 1200 * (1 + read(d, 'pit', 'Range')), Detune: read(d, 'pit', 'Voice left'), Doubler: read(d, 'pit', 'Pitch') }[t], cents2 = t === 'Detune' ? read(d, 'pit', 'Voice right') : read(d, 'pit', 'Voice 2') === undefined ? undefined : voiceCents(d, 2); e.pitch = { type: t, cents: cents ?? voiceCents(d, 1), ...(cents2 === undefined ? {} : { cents2 }), level: level('pit') }; }
  if (isOn(d, 'dly')) { const n = type('dly') === 'Dual Delay' ? ' 1' : '', ms = read(d, 'dly', `Delay${n}`); e.delay = { type: type('dly'), ms, time: ms / 1000, feedback: read(d, 'dly', `Feedback${n}`) / 100, level: level('dly') }; }
  if (isOn(d, 'rev')) { const seconds = read(d, 'rev', 'Decay') / 10; e.reverb = { type: type('rev'), seconds, time: unit(seconds / 10), preDelayMs: read(d, 'rev', 'Pre delay'), preDelay: unit(read(d, 'rev', 'Pre delay') / 500), level: level('rev') }; }
  const data = Array.from(d); return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects: e, extra: { family: FAMILY, model: 'G-System', type: summary(d), data, match: hashBytes(data) } };
}
export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Preset (exact)'); const d = Uint8Array.from(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: tidyPreset(d), report: tidy(r) }; }
  const d = initPreset(c?.name || 'Init'), fx = c?.effects ?? {}, done = new Set(), exact = (k, t) => NAMES[k].findIndex((n) => n.toLowerCase() === String(t ?? '').toLowerCase()), use = (k, key, type, what) => { if (type !== null) setType(d, k, type); setOn(d, k, true); done.add(key); r.mapped.push(what); }, mix = (k, e) => put(d, k, 'Mix', num(e.level) ? 100 * unit(e.level) : NaN);
  const dyn = on(fx.dynamics) ?? on(fx.compressor), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [{ ...dyn, type: dyn.type || 'compressor' }]) : [];
  for (const s of stages) {
    if (/gate|suppress/i.test(s?.type ?? '')) { use('gate', 'dynamics', null, 'Noise gate'); put(d, 'gate', 'Threshold', s.threshold); }
    else if (/comp|limit|dyna/i.test(s?.type ?? '')) { const simple = num(s.amount) && !num(s.threshold); use('cmp', 'dynamics', simple ? Math.max(1, exact('cmp', s.style)) : 0, 'Compressor'); if (simple) put(d, 'cmp', 'Drive', 20 * s.amount); else { put(d, 'cmp', 'Threshold', s.threshold); if (num(s.ratio)) near(d, 'cmp', 'Ratio', Math.max(1.12, s.ratio)); } }
  } if (stages.length && fx.compressor) done.add('compressor');
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain && num(b.hz));
  if (bands.length) { use('eq', 'eq', null, 'EQ as three bands'); bands.slice(0, 3).forEach((b, i) => { near(d, 'eq', `Band ${i + 1} frequency`, b.hz); put(d, 'eq', `Band ${i + 1} gain`, b.gain); if (b.q > 0) near(d, 'eq', `Band ${i + 1} width`, octavesOf(b.q)); }); if (bands.some((b) => /low|high/.test(b.kind ?? ''))) r.approximated.push('EQ shelves as peaks'); if (bands.length > 3) r.dropped.push(`${bands.length - 3} EQ band${bands.length > 4 ? 's' : ''}`); }
  const wah = on(fx.wah); if (wah) { const t = String(wah.type ?? ''), same = exact('flt', t); use('flt', 'wah', same >= 0 ? same : /touch|env/i.test(t) ? 4 : /auto/i.test(t) ? 5 : 3, 'Wah'); if (num(wah.hz)) near(d, 'flt', 'Speed', wah.hz); }
  for (const [key, m] of [['modulation', on(fx.modulation)], ['modulation2', on(fx.modulation2)], ['chorus', fx.chorus && !fx.modulation ? { type: 'chorus', ...on(fx.chorus) } : null]]) {
    if (!m) continue; const t = String(m.type ?? ''), same = exact('mod', t), type = same >= 0 ? same : /flang/i.test(t) ? 2 : /uni-?vib|rotar|leslie/i.test(t) ? 9 : /phas/i.test(t) ? 5 : /vibr/i.test(t) ? 4 : /trem/i.test(t) ? 7 : /pan/i.test(t) ? 8 : 0;
    if (isOn(d, 'mod')) { done.add(key); r.dropped.push(`${t || 'A second modulation'}: the modulation block is in use`); continue; } use('mod', key, type, `${t || 'Modulation'} as ${NAMES.mod[type].toLowerCase()}`); const speed = type > 8 ? 'Speed 1' : 'Speed';
    if (num(m.hz)) near(d, 'mod', speed, m.hz); else if (num(m.rate)) { put(d, 'mod', speed, 208 * unit(m.rate)); r.approximated.push('Modulation speed'); } if (num(m.depth)) put(d, 'mod', 'Depth', 100 * unit(m.depth)); if (num(m.feedback)) put(d, 'mod', 'Feedback', 100 * m.feedback); mix('mod', m);
  }
  const pitch = on(fx.pitch) ?? (Array.isArray(fx.harmonizer?.voices) && on(fx.harmonizer) ? { type: 'harmonizer', cents: 100 * (fx.harmonizer.voices[0]?.semitones ?? 0), cents2: num(fx.harmonizer.voices[1]?.semitones) ? 100 * fx.harmonizer.voices[1].semitones : undefined, level: fx.harmonizer.level } : null);
  if (pitch) {
    const cents = num(pitch.cents) ? pitch.cents : num(pitch.semitones) ? 100 * pitch.semitones : 0, t = String(pitch.type ?? ''), type = /whammy/i.test(t) ? 2 : /octav/i.test(t) ? 1 : /detune|doubl/i.test(t) && Math.abs(cents) <= 100 ? 3 : 0; use('pit', fx.pitch ? 'pitch' : 'harmonizer', type, `Pitch as ${NAMES.pit[type].toLowerCase()}`);
    if (type === 1 || type === 2) { put(d, 'pit', 'Direction', +(cents > 0)); put(d, 'pit', 'Range', +(Math.abs(cents) > 1800)); if (type === 2) put(d, 'pit', 'Pitch', Math.abs(cents) / (12 * (Math.abs(cents) > 1800 ? 2 : 1))); } else if (type === 3) { put(d, 'pit', 'Voice left', cents); put(d, 'pit', 'Voice right', pitch.cents2 ?? -cents); } else { put(d, 'pit', 'Voice 1', cents); put(d, 'pit', 'Voice 2', pitch.cents2 ?? cents); if (!num(pitch.cents2)) put(d, 'pit', 'Level 2', -100); } mix('pit', pitch);
  }
  const delay = on(fx.delay); if (delay) { const t = String(delay.type ?? ''), same = exact('dly', t), type = same >= 0 ? same : /pan|cross|ping/i.test(t) ? 4 : /duck|dynam/i.test(t) ? 5 : /dual|stereo/i.test(t) ? 6 : /tape|analog/i.test(t) ? 1 : /revers/i.test(t) ? 2 : 0, n = type === 6 ? ' 1' : ''; use('dly', 'delay', type, 'Delay'); const ms = delay.ms ?? (num(delay.time) ? 1000 * delay.time : NaN), most = row(d, 'dly', `Delay${n}`)[4]; if (ms > most) r.approximated.push(`Delay ${Math.round(ms)} ms -> ${most} ms`); put(d, 'dly', `Delay${n}`, ms); if (num(delay.feedback)) put(d, 'dly', `Feedback${n}`, 100 * unit(delay.feedback)); mix('dly', delay); if (same < 0) r.approximated.push('Delay type'); }
  const rev = on(fx.reverb); if (rev) { const t = String(rev.type ?? ''), same = NAMES.rev.findIndex((n) => new RegExp(n, 'i').test(t)); use('rev', 'reverb', same >= 0 ? same : /ambien|chamber|studio|early/i.test(t) ? 2 : 1, 'Reverb'); if (same < 0) r.approximated.push('Reverb type'); put(d, 'rev', 'Decay', 10 * (rev.seconds ?? (num(rev.time) ? 10 * unit(rev.time) : NaN))); put(d, 'rev', 'Pre delay', rev.preDelayMs); mix('rev', rev); }
  for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`); if (!done.size) r.dropped.push('Nothing the unit has: all effects are off'); return { data: tidyPreset(d), report: tidy(r) };
}

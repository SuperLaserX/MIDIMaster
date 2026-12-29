// TC Electronic floor units (Nova System, G-Natural): the controls of a preset, with the texts of the unit's own display, and the translator.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { AT, beats, clampTo, nameOf, opts, range, setName, setWord, word } from './tcelectronic-floor-common.js';

const ONOFF = { options: opts(['Off', 'On']) }, signed = (v) => (v > 0 ? `+${v}` : `${v}`), number = (t) => Number.parseFloat(String(t).replace(',', '.')), scaled = (t) => number(t) * (/k/i.test(t) ? 1000 : 1);
/** The value whose text is nearest to a typed one. */
const typed = ([first, list]) => (t) => { const s = String(t).trim().toLowerCase(), same = list.findIndex((x) => x.toLowerCase() === s); if (same >= 0) return first + same; const want = scaled(s); if (!Number.isFinite(want)) return NaN; if (want <= 0) { const i = list.findIndex((x) => scaled(x) === want); return i < 0 ? NaN : first + i; } let best = 0; list.forEach((x, i) => { const v = scaled(x); if (Number.isFinite(v) && Math.abs(Math.log(v / want)) < Math.abs(Math.log((scaled(list[best]) || 1e9) / want))) best = i; }); return first + best; };
const UNIT = {
  pct: { format: (v) => `${v}%` }, num: { format: (v, min) => (min < 0 ? signed(v) : `${v}`) }, sec: { format: (v) => `${(v / 10).toFixed(1)} s`, parse: (t) => Math.round(10 * number(t)) }, ms: { format: (v) => `${v} ms` }, ms10: { format: (v) => `${(v / 10).toFixed(1)} ms`, parse: (t) => Math.round(10 * number(t)) }, db: { format: (v) => `${v} dB` }, dbs: { format: (v) => `${v} dB/s` }, cent: { format: (v) => `${signed(v)} cent` },
  pan: { format: (v) => (v ? `${Math.abs(v)}${v < 0 ? 'L' : 'R'}` : 'Center'), parse: (t) => (/^c/i.test(t) ? 0 : number(String(t).replace(/[lr]/gi, '')) * (/l/i.test(t) ? -1 : 1)) },
  voicelevel: { format: (v) => (v <= -100 ? 'Off' : `${v} dB`), parse: (t) => (/^off/i.test(t) ? -100 : number(t)) },
};
const KNOBS = ['hicut', 'locut', 'speed', 'eqfreq'];
/** Longer texts where the display cuts a word. */
const LONG = { active: ['On', 'Off'], tempo: { 0: 'Off' }, shape: ['Round', 'Curved', 'Square'], size: { 3: 'Medium' }, color: { 4: 'Bright' }, locolor: { 6: 'No bass' }, octaves: ['1 octave', '2 octaves'], scale: ['Ionian (major)', 'Dorian', 'Phrygian', 'Lydian', 'Mixolydian', 'Aeolian (minor)', 'Locrian', 'Minor pentatonic', 'Major pentatonic', 'Blues', 'Diminished, half-whole', 'Diminished, whole-half', 'Whole tone', 'Melodic minor', 'Harmonic minor', 'Super Locrian', 'Lydian flat 7', 'Phrygian major'] };
/** The notes of the scales, in semitones from the root. */
const SCALE_NOTES = ['0 2 4 5 7 9 11', '0 2 3 5 7 9 10', '0 1 3 5 7 8 10', '0 2 4 6 7 9 11', '0 2 4 5 7 9 10', '0 2 3 5 7 8 10', '0 1 3 5 6 8 10', '0 3 5 7 10', '0 2 4 7 9', '0 3 5 6 7 10', '0 1 3 4 6 7 9 10', '0 2 3 5 6 8 9 11', '0 2 4 6 8 10', '0 2 3 5 7 9 11', '0 2 3 5 7 8 11', '0 1 3 4 6 8 10', '0 2 4 6 7 9 10', '0 1 4 5 7 8 10'].map((l) => l.split(' ').map(Number));
export const degree = (v, n) => (!v ? 'Unison' : `${v < 0 ? '-' : '+'}${v % n ? Math.abs(v) + 1 : `${Math.abs(v / n)} oct`}`);
const degrees = (n) => ({ format: (v) => degree(v, n), parse: (t) => { const s = String(t).trim(), v = Math.abs(number(s)), sign = s.startsWith('-') ? -1 : 1; return /^u/i.test(s) ? 0 : /oct/i.test(s) ? sign * n * (v || 1) : v >= 1 ? sign * (v - 1) : NaN; } });
const NO_MENU = 'The unit has no menu for this value, but it uses it';
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '');
export const listOf = (TEXTS, kind, more) => { const l = TEXTS[kind][1], x = more?.[kind] ?? LONG[kind]; return x ? l.map((t, i) => x[i] ?? t) : l; };

/** The controls and the translator of one model. X: floorModel(); GROUPS: [group, section, values of the equalizer, its group, its key] of each block, SECTIONS, PEDAL: the values that the pedal can move (data file), HELP: help by block key and label. TWINS: {block: its twin} for units with one block for each input, PEDAL_MORE: [[number, name]] that are always there, PEDAL_TOP: the highest number, PEDAL_IF(d, key): has this block its numbers now? TYPE_HELP, LONG: longer texts. */
export function floorPreset(X, { SECTIONS, GROUPS, PEDAL, HELP, FAMILY, UNIT_NAME, TWINS = {}, PEDAL_MORE = [], PEDAL_TOP = 19, PEDAL_IF = () => true, TYPE_HELP = {}, LONG: MORE }) {
  const { SWAP, BLOCK, BLOCKS, NAMES, NOTED, SELF, SHIFTER, TEXTS, algorithm, at, fit, follow, initPreset, isOn, limitFeedback, room, rowsOf, setAlgorithm, setOn, setVal, val } = X;
  const SCALE = BLOCKS[at('pit')].find((r) => r[1] === 'Scale'), notesOf = (d) => SCALE_NOTES[d && SCALE ? val(d, at('pit'), SCALE[0], 0, SCALE_NOTES.length - 1) : 0];
  const textOf = (row, v, d) => { if (row[2] === 'degree') return degree(v, notesOf(d).length); const [, , kind, min, max] = row; return UNIT[kind] ? UNIT[kind].format(v, min) : listOf(TEXTS, kind, MORE)[clampTo(v, min, max) - TEXTS[kind][0]]; };
  const whole = { section: 'main', group: 'Preset' }, retime = (d) => { follow(d); };

  const presetParams = [
    { key: 'tap', label: 'Tap tempo', ...whole, min: 100, max: 3000, format: (v) => `${v} ms (${Math.round(60000 / v)} BPM)`, parse: (t) => (/bpm/i.test(t) && !/ms/i.test(t) ? Math.round(60000 / number(t)) : number(t)), get: X.tapOf, set: (d, v) => { setWord(d, AT.tap, clampTo(v, 100, 3000)); retime(d); }, relayout: true, help: 'The time of one beat. Effects with a note length follow it. You can type BPM' },
    { key: 'routing', label: 'Routing', ...whole, options: opts(['Serial', 'Semi-parallel', 'Parallel']), get: (d) => clampTo(word(d, AT.routing), 0, 2), set: (d, v) => setWord(d, AT.routing, v), help: 'The order of the effects. With the routing lock on, the unit keeps its own' },
    ...[['left', 'Left output'], ['right', 'Right output']].map(([key, label]) => ({ key, label, ...whole, min: -100, max: 0, signed: true, format: (v) => `${v} dB`, get: (d) => clampTo(word(d, AT[key]), -100, 0), set: (d, v) => setWord(d, AT[key], v) })),
  ];
  const DEAD = 'Nothing';
  /** The values that the pedal can move with the algorithms of now: [number, name]. */
  function pedalOptions(d) { const l = [[-1, 'Off']]; for (const [key, { first, names }] of Object.entries(PEDAL)) { if (d && !PEDAL_IF(d, key)) continue; const k = at(key); names[d ? algorithm(d, k) : 0].forEach((t, i) => l.push([first + i, `${GROUPS[k][0]}: ${t.toLowerCase()}`])); } l.push(...PEDAL_MORE); const v = d ? clampTo(word(d, AT.pedal), -1, PEDAL_TOP) : -1; return l.some(([x]) => x === v) ? l : [...l, [v, `${DEAD} (${v})`]]; }
  const pedal = { section: 'main', group: 'Pedal' };
  presetParams.push({ key: 'pedal', label: 'Pedal moves', ...pedal, control: 'list', options: pedalOptions(null), get: (d) => clampTo(word(d, AT.pedal), -1, PEDAL_TOP), set: (d, v) => setWord(d, AT.pedal, v), dynamic: (d) => ({ options: pedalOptions(d) }), help: 'The choice depends on the types of the effects' });
  for (const [key, label, where] of [['min', 'Lowest', 'at its lowest'], ['mid', 'Middle', 'at its middle'], ['max', 'Highest', 'at its highest']]) presetParams.push({ key: `pedal.${key}`, label, ...pedal, min: 0, max: 100, format: (v) => `${v}%`, get: (d) => clampTo(word(d, AT[key]), 0, 100), set: (d, v) => setWord(d, AT[key], v), help: `The value with the pedal ${where} position, in percent of its range` });

  BLOCK.forEach(({ key, name }, k) => {
    const names = NAMES[k], [group, section, second] = GROUPS[k], noted = NOTED.filter((n) => n.k === k);
    presetParams.push({ key: `${key}.on`, label: 'On', section, group, ...ONOFF, get: (d) => +isOn(d, k), set: (d, v) => { setOn(d, k, v); if (k === SELF.k) fit(d); }, relayout: k === SELF.k, help: HELP[`${key}.On`] ?? `${name} on or off`, ...(SWAP?.k === k ? { dynamic: (d) => (algorithm(d, k) === SWAP.alg ? { hidden: true } : {}) } : {}) });
    if (names.length) presetParams.push({ key: `${key}.type`, label: 'Type', section, group, options: opts(names), relayout: true, ...(TYPE_HELP[key] ? { help: TYPE_HELP[key] } : {}), get: (d) => algorithm(d, k), set: (d, v) => setAlgorithm(d, k, v) });
    for (const row of BLOCKS[k]) {
      const [i, label, kind, min, max, algs, bare] = row, T = TEXTS[kind], list = T && !UNIT[kind], other = second && second.test(label), base = other ? `${GROUPS[k][4] ?? 'eq'}.${label === 'Equalizer' ? 'on' : slug(label)}` : `${key}.${slug(label)}`;
      const p = { key: presetParams.some((q) => q.key === base) ? `${base}.${algs[0]}` : base, label: label === 'Equalizer' ? 'On' : label, section, group: other ? GROUPS[k][3] : group, get: (d) => val(d, k, i, min, max), set: (d, v) => setVal(d, k, i, clampTo(v, min, max)) };
      if (list && !KNOBS.includes(kind)) p.options = range(max - min + 1).map((n) => [min + n, listOf(TEXTS, kind, MORE)[min + n - T[0]]]); else if (kind === 'degree') Object.assign(p, { min, max, signed: true, ...degrees(7) }); else Object.assign(p, { min, max, ...(min < 0 ? { signed: true } : {}), format: (v) => textOf(row, v) }, list ? { parse: typed(T) } : UNIT[kind].parse ? { parse: UNIT[kind].parse } : {});
      if (kind === 'active') Object.assign(p, ONOFF, { get: (d) => 1 - val(d, k, i, 0, 1), set: (d, v) => setVal(d, k, i, v ? 0 : 1) });
      const help = bare ? NO_MENU : HELP[`${key}.${label}`] ?? HELP[label]; if (help) p.help = help; const show = (d) => algs.includes(algorithm(d, k)); if (algs.length < (names.length || 1)) p.dynamic = (d) => (!show(d) ? { hidden: true } : kind === 'degree' ? degrees(notesOf(d).length) : {});
      const note = noted.find((n) => n.tempo === i && n.algs.some((s) => algs.includes(s))); if (note) Object.assign(p, { relayout: true, set: (d, v) => { setVal(d, k, i, v); for (const n of noted) if (n.tempo === i) follow(d, n); } });
      const timed = noted.find((n) => n.value === i && n.speed); if (timed) p.set = (d, v) => { setVal(d, k, i, clampTo(v, min, max)); if (SELF.k === k && SELF.algs.includes(algorithm(d, k))) setVal(d, k, timed.tempo, 0); };
      if (k === SHIFTER.k && algs.includes(SHIFTER.alg) && i === SHIFTER.first) Object.assign(p, { get: (d) => Math.min(val(d, k, i, min, max), room(d)), set: (d, v) => setVal(d, k, i, clampTo(v, min, room(d))), dynamic: (d) => (show(d) ? { max: room(d) } : { hidden: true }) });
      if (k === SHIFTER.k && algs.includes(SHIFTER.alg) && i === SHIFTER.second) Object.assign(p, { relayout: true, set: (d, v) => { setVal(d, k, i, clampTo(v, min, max)); limitFeedback(d); } });
      presetParams.push(p);
    }
  });
  /** What is on, for lists and pictures. */
  const summary = (d) => BLOCK.map((b, k) => (isOn(d, k) ? NAMES[k][algorithm(d, k)] ?? b.name : null)).filter(Boolean).join(', ') || 'No effect on';

  // ------------------------------------------------------------------ translator
  const [CMP, DRV, MOD, DLY, REV, GATE, PIT] = ['cmp', 'drv', 'mod', 'dly', 'rev', 'gate', 'pit'].map(at);
  const num = (v) => typeof v === 'number' && Number.isFinite(v), unit = (v) => Math.max(0, Math.min(1, v)), row = (d, k, label) => rowsOf(d, k).find((r) => r[1] === label), typeOf = (d, k) => NAMES[k][algorithm(d, k)];
  const read = (d, k, label) => { const r = row(d, k, label); return r ? val(d, k, r[0], r[3], r[4]) : undefined; }, shown = (d, k, label) => { const r = row(d, k, label); return r ? textOf(r, read(d, k, label), d) : ''; };
  const write = (d, k, label, v) => { const r = row(d, k, label); if (r && num(v)) setVal(d, k, r[0], clampTo(v, r[3], r[4])); }, near = (d, k, label, want) => { const r = row(d, k, label); if (r && num(want) && want > 0) setVal(d, k, r[0], clampTo(typed(TEXTS[r[2]])(String(want)), r[3], r[4])); }, qOf = (octaves) => 1 / (2 * Math.sinh((Math.LN2 / 2) * octaves));
  const diatonicCents = (d) => { const v = read(d, PIT, 'Voice 1'), s = notesOf(d), n = s.length; return 100 * (12 * Math.floor(v / n) + s[(v % n + n) % n]); };
  function toCommon(d0) {
    const d = Uint8Array.from(d0), e = {}, stages = [], dual = () => (typeOf(d, DLY) === 'Dual' ? ' 1' : '');
    if (isOn(d, CMP)) { const t = typeOf(d, CMP), adv = !!row(d, CMP, 'Threshold'); stages.push({ type: 'compressor', style: t, ...(adv ? { threshold: read(d, CMP, 'Threshold'), ratio: shown(d, CMP, 'Ratio') === 'inf:1' ? 100 : number(shown(d, CMP, 'Ratio')) || 1 } : { amount: read(d, CMP, 'Drive') / 20 }) }); }
    if (GATE >= 0 && isOn(d, GATE)) stages.push({ type: 'gate', threshold: read(d, GATE, 'Threshold') }); if (stages.length) e.dynamics = { type: stages[0].type, level: 1, stages };
    if (DRV >= 0 && isOn(d, DRV)) e.distortion = { type: typeOf(d, DRV).toLowerCase(), drive: read(d, DRV, 'Gain') / 30, tone: read(d, DRV, 'Tone') / 100, level: unit((read(d, DRV, 'Level') + 60) / 75) || 0.01 };
    if (read(d, GATE, 'Equalizer')) e.eq = { type: 'EQ', bands: [1, 2, 3].map((n) => ({ name: `Band ${n}`, kind: 'peak', hz: scaled(shown(d, GATE, `Band ${n} frequency`)) || 20000, gain: shown(d, GATE, `Band ${n} frequency`) === 'Off' ? 0 : read(d, GATE, `Band ${n} gain`), q: Math.round(100 * qOf(number(shown(d, GATE, `Band ${n} width`)))) / 100 })) };
    if (isOn(d, MOD)) { const fb = read(d, MOD, 'Feedback'); e.modulation = { type: typeOf(d, MOD), rate: read(d, MOD, 'Speed') / 208, hz: scaled(shown(d, MOD, 'Speed')), depth: read(d, MOD, 'Depth') / 100, ...(fb === undefined ? {} : { feedback: fb / 100 }), level: (read(d, MOD, 'Mix') ?? 100) / 100 }; }
    if (isOn(d, PIT)) { const t = typeOf(d, PIT), up = read(d, PIT, 'Direction') ? 1 : -1; e.pitch = { type: t ?? BLOCK[PIT].name, cents: t === 'Intelligent shifter' ? diatonicCents(d) : read(d, PIT, 'Voice 1') ?? up * 1200 * read(d, PIT, 'Range'), level: (read(d, PIT, 'Mix') ?? 100) / 100 }; }
    if (isOn(d, DLY)) { const ms = read(d, DLY, `Delay${dual()}`); e.delay = { type: `${typeOf(d, DLY)} delay`, ms, time: ms / 1000, feedback: read(d, DLY, `Feedback${dual()}`) / 100, level: read(d, DLY, 'Mix') / 100 }; }
    if (isOn(d, REV)) { const seconds = read(d, REV, 'Decay') / 10; e.reverb = { type: typeOf(d, REV), seconds, time: unit(seconds / 10), preDelayMs: read(d, REV, 'Pre delay'), preDelay: unit(read(d, REV, 'Pre delay') / 500), level: read(d, REV, 'Mix') / 100 }; }
    const data = Array.from(d); return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects: e, extra: { family: FAMILY, model: UNIT_NAME, type: summary(d), data, match: hashBytes(data) } };
  }
  function fromCommon(c) {
    const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === X.SIZE) { r.mapped.push('Preset (exact)'); const d = Uint8Array.from(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
    const d = initPreset(c?.name || 'Init'), fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), done = new Set(), index = (k, re, or) => { const i = NAMES[k].findIndex((n) => re.test(n)); return i < 0 && or ? index(k, or) : Math.max(0, i); }, having = (k, label) => Math.max(0, NAMES[k].findIndex((_, s) => BLOCKS[k].some((r) => r[1] === label && r[5].includes(s)))), use = (k, key, alg, what) => { setOn(d, k, true); if (alg !== null) setAlgorithm(d, k, alg); done.add(key); r.mapped.push(what); }, level = (k, e) => write(d, k, 'Mix', num(e.level) ? 100 * unit(e.level) : NaN);
    const exact = (k, t) => NAMES[k].findIndex((n) => String(t ?? '').toLowerCase().startsWith(n.toLowerCase()));
    const dyn = live(fx.dynamics) ?? live(fx.compressor), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [{ ...dyn, type: dyn.type || 'compressor' }]) : [];
    for (const s of stages) {
      if (/gate|suppress/i.test(s?.type ?? '')) { use(GATE, 'dynamics', null, 'Noise gate'); write(d, GATE, 'Threshold', s.threshold); }
      else if (/comp|limit|dyna/i.test(s?.type ?? '')) { const simple = num(s.amount) && !num(s.threshold); use(CMP, 'dynamics', simple ? (exact(CMP, s.style) >= 0 ? exact(CMP, s.style) : having(CMP, 'Drive')) : having(CMP, 'Threshold'), 'Compressor'); if (simple) write(d, CMP, 'Drive', 20 * s.amount); else { write(d, CMP, 'Threshold', s.threshold); if (num(s.ratio)) near(d, CMP, 'Ratio', Math.max(1.1, s.ratio)); } }
    } if (stages.length && fx.compressor) done.add('compressor');
    const drive = live(fx.distortion); if (drive && DRV >= 0) { const t = String(drive.type ?? ''); use(DRV, 'distortion', /over|amp|soft|crunch/i.test(t) ? 0 : 1, 'Drive'); if (num(drive.drive)) write(d, DRV, 'Gain', 30 * unit(drive.drive)); if (num(drive.tone)) write(d, DRV, 'Tone', 100 * unit(drive.tone)); if (num(drive.level)) write(d, DRV, 'Level', 75 * unit(drive.level) - 60); if (!/^(overdrive|distortion)$/i.test(t)) r.approximated.push('Drive type'); }
    const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain && num(b.hz));
    if (bands.length) { done.add('eq'); write(d, GATE, 'Equalizer', 1); bands.slice(0, 3).forEach((b, i) => { near(d, GATE, `Band ${i + 1} frequency`, b.hz); write(d, GATE, `Band ${i + 1} gain`, b.gain); if (b.q > 0) near(d, GATE, `Band ${i + 1} width`, (2 / Math.LN2) * Math.asinh(1 / (2 * b.q))); }); (bands.some((b) => /low|high/.test(b.kind ?? '')) ? r.approximated : r.mapped).push('EQ as three bands'); if (bands.length > 3) r.dropped.push(`${bands.length - 3} EQ band${bands.length > 4 ? 's' : ''}`); }
    for (const [key, m] of [['modulation', live(fx.modulation)], ['modulation2', live(fx.modulation2)], ['chorus', fx.chorus && !fx.modulation ? { type: 'chorus', ...live(fx.chorus) } : null]]) {
      if (!m) continue; const t = String(m.type ?? ''), same = exact(MOD, t), alg = same >= 0 ? same : index(MOD, /flang/i.test(t) ? /flang/i : /uni-?vib|phas/i.test(t) ? /phas/i : /vibr/i.test(t) ? /vibr/i : /trem/i.test(t) ? /trem/i : /pan|rotar|leslie/i.test(t) ? /pan/i : /chorus/i, /trem|pan|rotar|leslie/i.test(t) ? /trem/i : /chorus/i);
      if (isOn(d, MOD)) { done.add(key); r.dropped.push(`${t || 'A second modulation'}: the modulation block is in use`); continue; } use(MOD, key, alg, `${t || 'Modulation'} as ${NAMES[MOD][alg].toLowerCase()}`); if (num(m.hz)) near(d, MOD, 'Speed', m.hz); else if (num(m.rate)) { write(d, MOD, 'Speed', 208 * unit(m.rate)); r.approximated.push('Modulation speed'); }
      if (num(m.depth)) write(d, MOD, 'Depth', 100 * unit(m.depth)); if (num(m.feedback)) write(d, MOD, 'Feedback', 100 * m.feedback); level(MOD, m);
    }
    const pitch = live(fx.pitch) ?? (Array.isArray(fx.harmonizer?.voices) && live(fx.harmonizer) ? { type: 'harmonizer', cents: 100 * (fx.harmonizer.voices[0]?.semitones ?? 0), cents2: num(fx.harmonizer.voices[1]?.semitones) ? 100 * fx.harmonizer.voices[1].semitones : undefined, level: fx.harmonizer.level } : null);
    const cents = num(pitch?.cents) ? pitch.cents : num(pitch?.semitones) ? 100 * pitch.semitones : 0, far = !NAMES[PIT].length && Math.abs(cents) > 100;
    if (pitch && far) { done.add(fx.pitch ? 'pitch' : 'harmonizer'); r.dropped.push(`Pitch by ${Math.round(cents)} cent: the unit has 100 at most`); }
    else if (pitch) {
      const t = String(pitch.type ?? ''), alg = index(PIT, /detune/i.test(t) && Math.abs(cents) <= 100 ? /detune/i : /whammy/i.test(t) ? /whammy/i : /octav/i.test(t) ? /octav/i : /^pitch/i); use(PIT, fx.pitch ? 'pitch' : 'harmonizer', NAMES[PIT].length ? alg : null, `Pitch as ${(NAMES[PIT][alg] ?? BLOCK[PIT].name).toLowerCase()}`); if (SWAP && !isOn(d, SWAP.k)) setVal(d, SWAP.k, 0, SWAP.alg);
      if (row(d, PIT, 'Direction')) { write(d, PIT, 'Direction', +(cents > 0)); write(d, PIT, 'Range', Math.abs(cents) > 1800 ? 2 : 1); } else { write(d, PIT, 'Voice 1', cents); write(d, PIT, 'Voice 2', pitch.cents2 ?? (!NAMES[PIT].length || alg === index(PIT, /detune/i) ? -cents : cents)); if (!num(pitch.cents2)) write(d, PIT, 'Level 2', -100); } level(PIT, pitch);
    }
    const delay = live(fx.delay); if (delay) { const t = String(delay.type ?? ''), same = exact(DLY, t), alg = same >= 0 ? same : index(DLY, /pan|cross|ping/i.test(t) ? /ping/i : /duck|dynam/i.test(t) ? /dynam/i : /dual|stereo/i.test(t) ? /dual/i : /tape/i.test(t) ? /tape/i : /analog/i.test(t) ? /analog/i : /clean/i), n = NAMES[DLY][alg] === 'Dual' ? ' 1' : ''; use(DLY, 'delay', alg, 'Delay'); write(d, DLY, 'Width', 100); const ms = delay.ms ?? (num(delay.time) ? 1000 * delay.time : NaN), most = row(d, DLY, `Delay${n}`)[4]; if (ms > most) r.approximated.push(`Delay ${Math.round(ms)} ms -> ${most} ms`); write(d, DLY, `Delay${n}`, ms); if (num(delay.feedback)) write(d, DLY, `Feedback${n}`, 100 * unit(delay.feedback)); level(DLY, delay); if (same < 0) r.approximated.push('Delay type'); }
    const rev = live(fx.reverb); if (rev) { const t = String(rev.type ?? ''), same = NAMES[REV].findIndex((n) => new RegExp(n, 'i').test(t)); use(REV, 'reverb', same >= 0 ? same : index(REV, /ambien|chamber|studio|early/i.test(t) ? /room/i : /hall/i), 'Reverb'); if (same < 0) r.approximated.push('Reverb type'); const s = rev.seconds ?? (num(rev.time) ? 10 * unit(rev.time) : NaN); write(d, REV, 'Decay', 10 * s); write(d, REV, 'Pre delay', rev.preDelayMs); level(REV, rev); }
    for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`); if (!done.size) r.dropped.push('Nothing the unit has: all effects are off'); for (const [from, to] of Object.entries(TWINS)) for (let i = 0; i < 16; i++) setWord(d, X.place(at(to), i), word(d, X.place(at(from), i)));
    return { data: fit(d), report: tidy(r) };
  }
  return { NAMES, SECTIONS, textOf, presetParams, pedalOptions, summary, beats, notesOf, toCommon, fromCommon };
}

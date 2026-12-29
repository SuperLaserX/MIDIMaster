// TC Electronic G-Major and G-Major 2: the controls of a preset, with the texts of the unit's own display, and the translator.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { AT, BLOCK, CHO, COM, DLY, FLT, MOD, MODS, NG, PIT, REV, SIZE, bits, clampTo, nameOf, opts, range, setBits, setName, setVal, setWord, val, word } from './tcelectronic-gmajor-common.js';

const ONOFF = { options: opts(['Off', 'On']) }, signed = (v) => (v > 0 ? `+${v}` : `${v}`), number = (t) => Number.parseFloat(String(t).replace(',', '.'));
const scaled = (t) => number(t) * (/k/i.test(t) ? 1000 : 1);
/** The value whose text is nearest to a typed one. */
const typed = ([first, list]) => (t) => { const s = String(t).trim().toLowerCase(), same = list.findIndex((x) => x.toLowerCase() === s); if (same >= 0) return first + same; const want = scaled(s); if (!Number.isFinite(want)) return NaN; if (want <= 0) { const i = list.findIndex((x) => scaled(x) === want); return i < 0 ? NaN : first + i; } let best = 0; list.forEach((x, i) => { const v = scaled(x); if (Number.isFinite(v) && Math.abs(Math.log(v / want)) < Math.abs(Math.log((scaled(list[best]) || 1e9) / want))) best = i; }); return first + best; };
const UNIT = {
  pct: { format: (v) => `${v}%` }, num: { format: (v, min) => (min < 0 ? signed(v) : `${v}`) }, sec: { format: (v) => `${(v / 10).toFixed(1)} s`, parse: (t) => Math.round(10 * number(t)) }, ms: { format: (v) => `${v} ms` }, ms10: { format: (v) => `${(v / 10).toFixed(1)} ms`, parse: (t) => Math.round(10 * number(t)) }, db: { format: (v) => `${v} dB` }, dbs: { format: (v) => `${v} dB/s` }, cent: { format: (v) => `${signed(v)} cent` },
  pan: { format: (v) => (v ? `${Math.abs(v)}${v < 0 ? 'L' : 'R'}` : 'Center'), parse: (t) => (/^c/i.test(t) ? 0 : number(String(t).replace(/[lr]/gi, '')) * (/l/i.test(t) ? -1 : 1)) },
};
const KNOBS = ['hicut', 'locut', 'speed', 'eqfreq', 'gate', 'vibespeed', 'vibetime'], HELP = {
  Tempo: 'A note length follows the tempo of the preset. Ignored: the time or the speed set here counts', 'Golden ratio': 'Sets the speed that belongs to the depth', 'Speed up': 'How long the change from the slow to the fast speed takes', 'Speed used': 'A modifier can switch between the two speeds', 'Phase reverse': 'Turns the phase of the right channel over', Offset: 'Moves the right delay against the left one',
};
export const SECTIONS = [{ key: 'main', label: 'Preset' }, { key: 'dynamics', label: 'Dynamics and EQ' }, { key: 'modulation', label: 'Modulation and pitch' }, { key: 'space', label: 'Delay and reverb' }, { key: 'modifiers', label: 'Modifiers' }];
const GROUP = ['Compressor', 'Filter and modulation', 'Pitch', 'Chorus and flanger', 'Delay', 'Reverb'], SECTION = ['dynamics', 'modulation', 'modulation', 'modulation', 'space', 'space', 'dynamics'];
export const MOD_GROUPS = [FLT, PIT, CHO, DLY, REV].map((k) => `${GROUP[k]}: modifiers`);
/** The notes of the scales of the diatonic shifter, in semitones from the root. */
const SCALE_NOTES = ['0 2 4 5 7 9 11', '0 2 3 5 7 9 10', '0 1 3 5 7 8 10', '0 2 4 6 7 9 11', '0 2 4 5 7 9 10', '0 2 3 5 7 8 10', '0 1 3 5 6 8 10', '0 3 5 7 10', '0 2 4 7 9', '0 3 5 6 7 10', '0 1 3 4 6 7 9 10', '0 2 3 5 6 8 9 11', '0 2 4 6 8 10', '0 2 3 5 7 9 11', '0 2 3 5 7 8 11', '0 1 3 4 6 8 10', '0 2 4 6 7 9 10', '0 1 4 5 7 8 10'].map((l) => l.split(' ').map(Number));

/** The controls and the translator of one model. X: the functions of gmajorModel(); NAMES: the algorithms with their names written out (the display has room for eight characters); LONG: longer texts for lists. */
export function gmajorPreset(X, { BLOCKS, TEXTS, NAMES, ROUTING, ROUTING_HELP, LONG = {}, FAMILY, UNIT_NAME }) {
  const { algorithm, initPreset, isOn, movable, movableIn, limitFeedback, room, rowsOf, setAlgorithm, setOn } = X;
  /** A step of the diatonic shifter as the display shows it: 1 step is a second (2), as many steps as the scale has notes are an octave. */
  const notesOf = (d) => SCALE_NOTES[d ? val(d, PIT, 8, 0, SCALE_NOTES.length - 1) : 0], degree = (v, n) => (!v ? 'Unison' : `${v < 0 ? '-' : '+'}${v % n ? Math.abs(v) + 1 : `${Math.abs(v / n)} oct`}`);
  const degrees = (n) => ({ format: (v) => degree(v, n), parse: (t) => { const s = String(t).trim(), v = Math.abs(number(s)), sign = s.startsWith('-') ? -1 : 1; return /^u/i.test(s) ? 0 : /oct/i.test(s) ? sign * n * (v || 1) : v >= 1 ? sign * (v - 1) : NaN; } });
  const textOf = (row, v, d) => { if (row[2] === 'degree') return degree(v, notesOf(d).length); const [, , kind, min] = row, T = TEXTS[kind]; return T ? T[1][clampTo(v, min, row[4]) - T[0]] : UNIT[kind].format(v, min); };

  const presetParams = [
    { key: 'level', label: 'Output level', section: 'main', group: 'Preset', min: -100, max: 0, signed: true, format: (v) => `${v} dB`, get: (d) => clampTo(bits(d, AT.flags, 2, 7), 0, 100) - 100, set: (d, v) => setBits(d, AT.flags, 2, 7, clampTo(v, -100, 0) + 100) },
    { key: 'tempo', label: 'Tempo', section: 'main', group: 'Preset', min: 100, max: 3000, format: (v) => `${v} ms (${Math.round(60000 / v)} BPM)`, parse: (t) => (/bpm/i.test(t) && !/ms/i.test(t) ? Math.round(60000 / number(t)) : number(t)), get: (d) => clampTo(word(d, AT.tempo), 100, 3000), set: (d, v) => setWord(d, AT.tempo, clampTo(v, 100, 3000)), help: 'The time of one beat, for effects with a note length. You can type BPM' },
    { key: 'routing', label: 'Routing', section: 'main', group: 'Preset', options: opts(ROUTING), get: (d) => clampTo(bits(d, AT.flags, 0, 2), 0, ROUTING.length - 1), set: (d, v) => setBits(d, AT.flags, 0, 2, v), help: ROUTING_HELP },
    ...[1, 2].map((n) => ({ key: `relay${n}`, label: `Relay ${n} (${n === 1 ? 'tip' : 'ring'})`, section: 'main', group: 'Preset', options: opts(['Open', 'Closed']), get: (d) => bits(d, AT.flags, 8 + n, 1), set: (d, v) => setBits(d, AT.flags, 8 + n, 1, v), help: 'Switches a channel of the amplifier through the jack on the back' })),
  ];
  const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '');
  BLOCK.forEach(({ key, name }, k) => {
    const names = NAMES[k], group = k === NG ? 'Noise gate' : GROUP[k];
    presetParams.push({ key: `${key}.on`, label: 'On', section: SECTION[k], group, ...ONOFF, get: (d) => +isOn(d, k), set: (d, v) => setOn(d, k, v), help: `${name} on or off` });
    if (names.length) presetParams.push({ key: `${key}.type`, label: 'Type', section: SECTION[k], group, options: opts(names), get: (d) => algorithm(d, k), set: (d, v) => setAlgorithm(d, k, v) });
    for (const row of BLOCKS[k]) {
      const [i, label, kind, min, max, algs] = row; if (!label) continue; const T = TEXTS[kind], eq = k === NG && i > 3, base = eq && i === 4 ? 'eq.on' : `${key}.${slug(label)}`, p = { key: presetParams.some((q) => q.key === base) ? `${base}.${algs[0]}` : base, label, section: SECTION[k], group: eq ? 'Equalizer' : group, get: (d) => val(d, k, i, min, max), set: (d, v) => setVal(d, k, i, clampTo(v, min, max)) };
      if (T && !KNOBS.includes(kind)) p.options = range(max - min + 1).map((n) => [min + n, (LONG[kind] ?? T[1])[min + n - T[0]]]); else if (kind === 'degree') Object.assign(p, { min, max, signed: true, ...degrees(7) }); else Object.assign(p, { min, max, ...(min < 0 ? { signed: true } : {}), format: (v) => textOf(row, v) }, T ? { parse: typed(T) } : UNIT[kind].parse ? { parse: UNIT[kind].parse } : {});
      if (HELP[label]) p.help = HELP[label]; if (algs.length < names.length) p.dynamic = (d) => (!algs.includes(algorithm(d, k)) ? { hidden: true } : kind === 'degree' ? degrees(notesOf(d).length) : {});
      if (k === PIT && label === 'Feedback 1') Object.assign(p, { get: (d) => Math.min(val(d, k, i, min, max), room(d)), set: (d, v) => setVal(d, k, i, clampTo(v, min, room(d))), dynamic: (d) => (algs.includes(algorithm(d, k)) ? { max: room(d) } : { hidden: true }), help: 'The unit has room for 100% of feedback in all: Feedback 2 comes first' });
      if (k === PIT && label === 'Feedback 2') p.set = (d, v) => { setVal(d, k, i, clampTo(v, min, max)); limitFeedback(d); };
      presetParams.push(p);
    }
  });
  const SOURCES = ['Off', 'Modifier 1', 'Modifier 2', 'Modifier 3', 'Modifier 4'], ENDS = [['min', 'Min', 'lowest'], ['mid', 'Mid', 'middle'], ['max', 'Max', 'highest']];
  [FLT, PIT, CHO, DLY, REV].forEach((k, g) => {
    const { key, first } = BLOCK[k], count = (BLOCK[k + 1]?.first ?? MODS) - first;
    range(count).forEach((i) => {
      if (!NAMES[k].some((_, s) => movableIn(k, s)[i]?.[1])) return; // no algorithm uses this modifier
      const w = AT.mod + first + i, field = (f) => ({ get: (d) => Math.min(f === 'source' ? 4 : 100, bits(d, w, ...MOD[f])), set: (d, v) => setBits(d, w, ...MOD[f], v) }), rowOf = (d) => movable(d, k)[i], at = { section: 'modifiers', group: MOD_GROUPS[g] };
      presetParams.push({ key: `${key}.m${i + 1}`, label: `Value ${i + 1}`, ...at, options: opts(SOURCES), ...field('source'), dynamic: (d) => { const r = rowOf(d); return r?.[1] ? { label: r[1] } : { hidden: true }; }, help: 'Which modifier moves this value' });
      for (const [f, t, where] of ENDS) presetParams.push({ key: `${key}.m${i + 1}.${f}`, label: `Value ${i + 1} ${t}`, ...at, min: 0, max: 100, ...field(f), format: (v) => `${v}%`, dynamic: (d) => { const r = rowOf(d); return r?.[1] && bits(d, w, ...MOD.source) ? { label: `${r[1]} ${t}` } : { hidden: true }; }, help: `The value, in percent of its range, with the pedal or controller at its ${where} position` });
    });
  });
  /** What a block shows in the picture of the preset. */
  const summary = (d) => BLOCK.map((b, k) => (isOn(d, k) ? NAMES[k][algorithm(d, k)] ?? b.name : null)).filter(Boolean).join(', ') || 'No effect on';

  // ------------------------------------------------------------------ translator
  const byKey = new Map(presetParams.map((p) => [p.key, p])), num = (v) => typeof v === 'number' && Number.isFinite(v), unit = (v) => Math.max(0, Math.min(1, v)), row = (d, k, label) => rowsOf(d, k).find((r) => r[1] === label);
  const effect = (name) => { for (const k of [CHO, FLT]) { const i = NAMES[k].indexOf(name); if (i >= 0) return [k, i]; } return null; }, SPEED = (d, k) => (row(d, k, 'Speed') ? 'Speed' : 'Speed 1'), TEMPO = (d, k) => (row(d, k, 'Tempo') ? 'Tempo' : 'Tempo 1');
  const read = (d, k, label) => { const r = row(d, k, label); return r ? val(d, k, r[0], r[3], r[4]) : undefined; }, shown = (d, k, label) => { const r = row(d, k, label); return r ? textOf(r, read(d, k, label)) : ''; };
  const write = (d, k, label, v) => { const r = row(d, k, label); if (r && num(v)) setVal(d, k, r[0], clampTo(v, r[3], r[4])); }, near = (d, k, label, want) => { const r = row(d, k, label); if (r && num(want) && want > 0) setVal(d, k, r[0], clampTo(typed(TEXTS[r[2]])(String(want)), r[3], r[4])); };
  /** Beats of a note length: 1/4 is one beat, D a dotted note, T a triplet. */
  const beats = (t) => { const m = /^1(?:\/(\d+))?([DT])?$/.exec(t); return m ? (4 / Number(m[1] || 1)) * ({ D: 1.5, T: 2 / 3 }[m[2]] ?? 1) : 0; };
  const timeOf = (d, label) => { const n = beats(shown(d, DLY, label.replace('Delay', 'Tempo'))); return n ? Math.round(n * byKey.get('tempo').get(d)) : read(d, DLY, label); };
  const qOf = (octaves) => 1 / (2 * Math.sinh((Math.LN2 / 2) * octaves));
  /** The first voice of the diatonic shifter from the root of the key, in cents: scale steps up or down. */
  const diatonicCents = (d) => { const v = read(d, PIT, 'Voice 1'), s = notesOf(d), n = s.length; return 100 * (12 * Math.floor(v / n) + s[(v % n + n) % n]); };
  function modulationOf(d, k) { const t = NAMES[k][algorithm(d, k)], fb = read(d, k, 'Feedback'), speed = read(d, k, SPEED(d, k)), depth = read(d, k, 'Depth') ?? read(d, k, 'Width'), n = beats(shown(d, k, TEMPO(d, k))); return { type: t, ...(speed === undefined ? {} : { rate: speed / 208, hz: n ? 1000 / (n * Math.max(200, byKey.get('tempo').get(d))) /* the unit counts less than 200 ms as 200 for a speed */ : (scaled(shown(d, k, SPEED(d, k))) || 0) }), ...(depth === undefined ? {} : { depth: depth / 100 }), ...(fb === undefined ? {} : { feedback: fb / 100 }), level: (read(d, k, 'Mix') ?? 100) / 100 }; }
  function toCommon(d0) {
    const d = Uint8Array.from(d0), e = {}, stages = [];
    if (isOn(d, COM)) stages.push({ type: 'compressor', threshold: read(d, COM, 'Threshold'), ratio: shown(d, COM, 'Ratio') === 'inf:1' ? 100 : number(shown(d, COM, 'Ratio')) || 1 }); if (isOn(d, NG)) stages.push({ type: 'gate', threshold: read(d, NG, 'Threshold') }); if (stages.length) e.dynamics = { type: stages[0].type, level: 1, stages };
    if (read(d, NG, 'On')) e.eq = { type: 'EQ', bands: [1, 2, 3].map((n) => ({ name: `Band ${n}`, kind: 'peak', hz: scaled(shown(d, NG, `Band ${n} frequency`)) || 20000, gain: shown(d, NG, `Band ${n} frequency`) === 'Off' ? 0 : read(d, NG, `Band ${n} gain`), q: Math.round(100 * qOf(number(shown(d, NG, `Band ${n} width`)))) / 100 })) };
    if (isOn(d, CHO)) e.modulation = modulationOf(d, CHO); if (isOn(d, FLT)) { const m = modulationOf(d, FLT); if (m.type === 'Resonance filter') e.filter = { type: m.type, hz: scaled(shown(d, FLT, 'High cut')), resonance: read(d, FLT, 'Resonance') / 100, level: m.level }; else if (/wah|resonance/i.test(m.type)) e.wah = { type: m.type === 'Auto resonance' ? 'Auto wah' : m.type, level: m.level }; else if (e.modulation) e.modulation2 = m; else e.modulation = m; }
    if (isOn(d, PIT)) { const a = algorithm(d, PIT), up = read(d, PIT, 'Direction') ? 1 : -1; e.pitch = { type: NAMES[PIT][a], cents: a === 0 ? read(d, PIT, 'Left voice') : a === 3 ? read(d, PIT, 'Voice 1') : NAMES[PIT][a] === 'Diatonic shifter' ? diatonicCents(d) : up * 1200 * read(d, PIT, 'Range'), level: (read(d, PIT, 'Mix') ?? 100) / 100 }; }
    if (isOn(d, DLY)) { const dual = algorithm(d, DLY) === 2 ? ' 1' : ''; e.delay = { type: `${NAMES[DLY][algorithm(d, DLY)]} delay`, ms: timeOf(d, `Delay${dual}`), time: timeOf(d, `Delay${dual}`) / 1000, feedback: read(d, DLY, `Feedback${dual}`) / 100, level: read(d, DLY, 'Mix') / 100 }; }
    if (isOn(d, REV)) { const seconds = read(d, REV, 'Decay') / 10; e.reverb = { type: NAMES[REV][algorithm(d, REV)], seconds, time: unit(seconds / 10), preDelayMs: read(d, REV, 'Pre delay'), preDelay: unit(read(d, REV, 'Pre delay') / 500), level: read(d, REV, 'Mix') / 100 }; }
    const data = Array.from(d); return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects: e, extra: { family: FAMILY, model: UNIT_NAME, type: summary(d), data, match: hashBytes(data) } };
  }
  function fromCommon(c) {
    const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Preset (exact)'); const d = Uint8Array.from(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
    const d = initPreset(c?.name || 'Init'), fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), done = new Set(), use = (k, key, alg, what) => { setOn(d, k, true); if (alg !== null) setAlgorithm(d, k, alg); done.add(key); r.mapped.push(what); }, level = (k, e) => write(d, k, 'Mix', num(e.level) ? 100 * unit(e.level) : NaN);
    const dyn = live(fx.dynamics) ?? live(fx.compressor), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [{ ...dyn, type: dyn.type || 'compressor' }]) : [];
    for (const s of stages) { if (/gate|suppress/i.test(s?.type ?? '')) { use(NG, 'dynamics', null, 'Noise gate'); if (num(s.threshold)) write(d, NG, 'Threshold', s.threshold); } else if (/comp|limit|dyna/i.test(s?.type ?? '')) { use(COM, 'dynamics', null, 'Compressor'); write(d, COM, 'Threshold', s.threshold); if (num(s.ratio)) near(d, COM, 'Ratio', Math.max(1.12, s.ratio)); } } if (stages.length && fx.compressor) done.add('compressor');
    const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain && num(b.hz));
    if (bands.length) { done.add('eq'); write(d, NG, 'On', 1); bands.slice(0, 3).forEach((b, i) => { near(d, NG, `Band ${i + 1} frequency`, b.hz); write(d, NG, `Band ${i + 1} gain`, b.gain); if (b.q > 0) near(d, NG, `Band ${i + 1} width`, (2 / Math.LN2) * Math.asinh(1 / (2 * b.q))); }); (bands.some((b) => /low|high/.test(b.kind ?? '')) ? r.approximated : r.mapped).push('EQ as three bands'); if (bands.length > 3) r.dropped.push(`${bands.length - 3} EQ band${bands.length > 4 ? 's' : ''}`); }
    const mods = [['modulation', live(fx.modulation)], ['modulation2', live(fx.modulation2)], ['chorus', fx.chorus && !fx.modulation ? { type: 'chorus', ...live(fx.chorus) } : null], ['wah', live(fx.wah)]];
    for (const [key, m] of mods) {
      if (!m) continue; const t = String(m.type ?? ''), same = [FLT, CHO].map((k) => [k, NAMES[k].findIndex((n) => n.toLowerCase() === t.toLowerCase())]).find(([, i]) => i >= 0);
      const [k, alg] = same ?? (/flang/i.test(t) ? effect('Advanced flanger') : /uni-?vib/i.test(t) ? effect('Vintage univibe') ?? effect('Smooth phaser') : /vibr/i.test(t) ? effect('Vibrato') : /phas/i.test(t) ? effect('Smooth phaser') : /trem/i.test(t) ? effect('Tremolo') : /pan/i.test(t) ? effect('Panner') : /wah|touch|resonan/i.test(t) ? effect('Touch wah') ?? effect('Auto resonance') : effect('Classic chorus'));
      if (isOn(d, k)) { done.add(key); r.dropped.push(`${t || 'A second modulation'}: ${GROUP[k]} is in use`); continue; } use(k, key, alg, `${t || 'Modulation'} as ${NAMES[k][alg]}`); if (num(m.hz)) near(d, k, SPEED(d, k), m.hz); else if (num(m.rate)) { write(d, k, SPEED(d, k), 208 * unit(m.rate)); r.approximated.push('Modulation speed'); }
      if (num(m.depth)) { write(d, k, 'Depth', 100 * unit(m.depth)); write(d, k, 'Width', 100 * unit(m.depth)); } if (num(m.feedback)) write(d, k, 'Feedback', 100 * m.feedback); level(k, m);
    }
    const filter = live(fx.filter); if (filter && num(filter.hz) && !isOn(d, FLT)) { use(FLT, 'filter', NAMES[FLT].indexOf('Resonance filter'), 'Filter'); near(d, FLT, 'High cut', filter.hz); if (num(filter.resonance)) write(d, FLT, 'Resonance', 100 * unit(filter.resonance)); level(FLT, filter); }
    const pitch = live(fx.pitch) ?? (Array.isArray(fx.harmonizer?.voices) && live(fx.harmonizer) ? { type: 'harmonizer', cents: 100 * (fx.harmonizer.voices[0]?.semitones ?? 0), cents2: num(fx.harmonizer.voices[1]?.semitones) ? 100 * fx.harmonizer.voices[1].semitones : undefined, level: fx.harmonizer.level } : null);
    if (pitch) {
      const cents = num(pitch.cents) ? pitch.cents : num(pitch.semitones) ? 100 * pitch.semitones : 0, small = /detune/i.test(pitch.type ?? '') && Math.abs(cents) <= 100, whammy = /whammy/i.test(pitch.type ?? ''), octaver = /octav/i.test(pitch.type ?? ''); use(PIT, fx.pitch ? 'pitch' : 'harmonizer', small ? 0 : whammy ? 1 : octaver ? 2 : 3, `Pitch as ${NAMES[PIT][small ? 0 : whammy ? 1 : octaver ? 2 : 3]}`);
      if (small) { write(d, PIT, 'Left voice', cents); write(d, PIT, 'Right voice', -cents); } else if (whammy || octaver) { write(d, PIT, 'Direction', +(cents > 0)); write(d, PIT, 'Range', Math.abs(cents) > 1800 ? 2 : 1); } else { write(d, PIT, 'Voice 1', cents); write(d, PIT, 'Voice 2', pitch.cents2 ?? cents); if (!num(pitch.cents2)) write(d, PIT, 'Level 2', -100); } level(PIT, pitch);
    }
    const delay = live(fx.delay); if (delay) { const same = NAMES[DLY].findIndex((n) => new RegExp(n, 'i').test(delay.type ?? '')), alg = same >= 0 ? same : /pan|cross/i.test(delay.type ?? '') ? 0 : /duck/i.test(delay.type ?? '') ? 1 : 0, n = alg === 2 ? ' 1' : ''; use(DLY, 'delay', alg, 'Delay'); const ms = delay.ms ?? (num(delay.time) ? 1000 * delay.time : NaN); const most = row(d, DLY, `Delay${n}`)[4]; if (ms > most) r.approximated.push(`Delay ${Math.round(ms)} ms -> ${most} ms`); write(d, DLY, `Delay${n}`, ms); if (num(delay.feedback)) write(d, DLY, `Feedback${n}`, 100 * unit(delay.feedback)); level(DLY, delay); if (same < 0) { write(d, DLY, 'Width', 0); r.approximated.push('Delay type'); } }
    const rev = live(fx.reverb); if (rev) { const t = String(rev.type ?? ''), same = NAMES[REV].findIndex((n) => new RegExp(n, 'i').test(t)); use(REV, 'reverb', same >= 0 ? same : /ambien|chamber|studio|early/i.test(t) ? 2 : 1, 'Reverb'); if (same < 0) r.approximated.push('Reverb type'); const s = rev.seconds ?? (num(rev.time) ? 10 * unit(rev.time) : NaN); write(d, REV, 'Decay', 10 * s); write(d, REV, 'Pre delay', rev.preDelayMs); level(REV, rev); }
    for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`); if (!done.size) r.dropped.push('Nothing the unit has: all effects are off'); return { data: d, report: tidy(r) };
  }
  return { NAMES, textOf, presetParams, summary, beats, toCommon, fromCommon };
}

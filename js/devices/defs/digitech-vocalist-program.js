// The controls of a program of the Studio Vocalist and the Vocalist Workstations: styles, mix and the eight harmonies, with the texts of the
// units' own pages. makeProgram(X, C) builds them for one unit: X from digitech-vocalist-core.js, C: { more?(tools), moreLayout?, plain?(d, AT) }.

export function makeProgram(X, C = {}) {
  const { AT, TYPES, HARMONIES, VOICES, NONE, CUSTOM, unit, known, textOf, textBytes } = X;
  const s8 = (v) => (v > 127 ? v - 256 : v), range = (n) => Array.from({ length: n }, (_, i) => i);
  const signed = (v) => (v > 0 ? `+${v}` : String(v));
  const HTYPE = ['Chromatic', 'Scalic', 'Chordal', 'Vocoder', 'Pitch correction'];
  const SCALE = ['Major', 'Minor', 'Whole tone', 'Diminished', 'Blues', 'Dorian', 'Harmonic minor', 'Melodic minor'];
  const CHORD = ['maj', 'maj7', 'min', 'min7', 'dom7', 'm7#5', 'dim7', 'aug7', 'sus', 'sus7'];
  const VOCODER = ['1 voice', '1 voice layered', '2 voices', '2 voices layered', '3 voices', '4 voices', '4 MIDI channels'];
  const WAVES = ['Sine', 'Square', 'Saw 1', 'Saw 2'], RANDOM = ['Off', 'Low', 'Medium', 'High'];
  const DEGREE = ['Key note', 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7'];
  const opts = (a) => a.map((t, i) => [i, t]);
  const ORDINAL = (n) => { const k = Math.abs(n) + 1, o = Math.floor((k - 1) / 7), r = (k - 1) % 7 + 1; return `${n > 0 ? '+' : '-'}${r === 1 ? '' : { 2: '2nd', 3: '3rd' }[r] || `${r}th`}${o ? `${r === 1 ? '' : ' '}${o} oct` : ''}`; };
  /** What a voicing number means for each kind of harmony. */
  const VOICING = [
    range(49).map((i) => [i + 1, i === 24 ? 'Unison' : `${signed(i - 24)} st`]),
    range(29).map((i) => [i + 1, i === 14 ? 'Unison' : ORDINAL(i - 14)]),
    range(12).map((i) => [i + 1, i === 0 ? 'Bass' : i === 6 ? 'Unison' : `${signed(i - 6)} chord note${Math.abs(i - 6) > 1 ? 's' : ''}`]),
  ];
  // Whole tone and Blues have 6 notes in an octave, Diminished has 8: the voicing then counts these notes, two octaves down and up
  const NOTES = [7, 7, 6, 8, 6, 7, 7, 7], STEPS = (n, per) => { const k = Math.abs(n), o = Math.floor(k / per), r = k % per; return `${n > 0 ? '+' : '-'}${[o ? `${o} oct` : '', r ? `${r} step${r > 1 ? 's' : ''}` : ''].filter(Boolean).join(' ')}`; };
  const IN_SCALE = NOTES.map((per) => (per === 7 ? VOICING[1] : range(4 * per + 1).map((i) => [i + 1, i === 2 * per ? 'Unison' : STEPS(i - 2 * per, per)])));
  const voicingOf = (kind, scale) => (kind === 1 ? IN_SCALE[scale] || IN_SCALE[0] : VOICING[kind]);
  /** Another scale: each voice keeps its octave and its steps, as far as the new scale has them. */
  function setScale(d, i, scale) {
    const at = AT.harmony[i], a = NOTES[d[at + 19]] || 7, b = NOTES[scale]; d[at + 19] = scale; if (a === b) return;
    for (let q = at + 21; q < at + 25; q++) { const n = d[q] - 1 - 2 * a, o = Math.trunc(n / a); d[q] = Math.max(1, Math.min(4 * b + 1, 1 + 2 * b + o * b + n - o * a)); }
  }
  /** What the unit sets when the kind of a harmony changes: voicing 1-4, motion, bending, pitch bend, vocoder mode. */
  const START = [[13, 20, 32, 37, 0, 0, 2, 0], [13, 15, 17, 19, 0, 1, 2, 0], [5, 6, 8, 9, 0, 2, 2, 0], [13, 15, 17, 19, 0, 1, 2, 5], [13, 15, 17, 19, 0, 1, 2, 0]];

  // ------------------------------------------------------------------ custom notes: 6 bits each, highest bit first
  const bitAt = (i, v, k) => [AT.custom[i] + 9 * v + ((6 * k) >> 3), 10 - ((6 * k) & 7)];
  const noteOf = (d, i, v, k) => { const [o, sh] = bitAt(i, v, k); return (((d[o] << 8 | (k * 6 % 8 > 2 ? d[o + 1] : 0)) >> sh) & 63); };
  function setNote(d, i, v, k, x) { const [o, sh] = bitAt(i, v, k), two = k * 6 % 8 > 2, w = ((d[o] << 8 | (two ? d[o + 1] : 0)) & ~(63 << sh)) | (x & 63) << sh; d[o] = w >> 8; if (two) d[o + 1] = w & 255; }
  const NO_NOTE = 63;
  const isCustom = (d, i) => d[AT.harmony[i] + 18] !== NONE && d[AT.harmony[i] + 17] < 3;

  // ------------------------------------------------------------------ styles and harmonies the unit holds
  const part = (d, k, i) => { const at = i === undefined ? AT[k] : AT[k][i]; return d.slice(at, at + TYPES[k].size); };
  const equal = (a, b) => a.every((v, i) => v === b[i]);
  const recordName = (k, r) => textOf(r, 1, k === 'harmony' ? 16 : 10);
  /** The records of a kind as a list: [number, name], each once, without the unused ones. */
  function list(k) {
    const t = TYPES[k], seen = new Set(), out = [];
    unit.records[k].forEach((r, q) => { const key = r.join(); if (r[0] & 128 || seen.has(key)) return; seen.add(key); out.push([q, `${q < t.factory ? `F${q + 1}` : `U${q - t.factory + 1}`} ${recordName(k, r)}`]); });
    return out;
  }
  const current = (k, d, i) => {
    const mine = part(d, k, i); if (k !== 'harmony' || mine[18] === NONE) return unit.records[k].findIndex((r) => equal(mine, r));
    const notes = part(d, 'custom', i); return unit.records.harmony.findIndex((r) => r[18] !== NONE && unit.records.custom[r[18]] && mine.every((v, q) => q === 18 || v === r[q]) && equal(notes, unit.records.custom[r[18]]));
  };
  const picker = (k, i, extra) => ({
    key: i === undefined ? `${k}_from` : `h${i}_from`, label: 'Stored on the unit', control: 'list', relayout: true, min: -1, max: TYPES[k].factory + TYPES[k].user - 1, ...extra,
    help: 'Takes the values of a style the unit holds. The list comes with Read names.',
    get: (d) => (known() ? current(k, d, i) : -1),
    set: (d, q) => { const r = known() && q >= 0 ? unit.records[k][q] : null; if (!r) return; d.set(r, i === undefined ? AT[k] : AT[k][i]); if (k === 'harmony') { const c = r[18] === NONE ? null : unit.records.custom[r[18]]; d.set(c || new Array(TYPES.custom.size).fill(0), AT.custom[i]); if (c) d[AT.harmony[i] + 18] = CUSTOM; } },
    options: [[-1, 'Own values']], dynamic: () => (known() ? { options: [[-1, 'Own values'], ...list(k)] } : { hidden: true, options: [[-1, 'Own values']] }),
  });

  // ------------------------------------------------------------------ the controls
  const P = [];
  /** One card for each harmony, because its rows name that harmony's controls. */
  const notesTitle = (i) => `Custom notes of harmony ${i + 1}`;
  const add = (section, group, key, label, offset, more) => P.push({ key, label, section, group, offset, ...more });
  const num = (min, max, format, more) => ({ min, max, ...(format ? { format } : {}), ...more });
  const s8param = (min, max, unitText) => ({ size: 1, signed: true, min, max, format: (v) => `${signed(v)}${unitText}` });
  const VOICE_NAMES = range(VOICES).map((v) => `Voice ${v + 1}`);
  const each = (section, group, key, label, at, more) => range(VOICES).forEach((v) => add(section, group, `${key}${v + 1}`, `${label} ${v + 1}`, at + v, more));

  for (const [k, title] of [['detune', 'Detune'], ['vibrato', 'Vibrato'], ['timing', 'Timing'], ['scoop', 'Scoop'], ['gender', 'Gender']]) P.push(picker(k, undefined, { section: 'styles', group: title }));
  each('styles', 'Detune', 'detune', 'Amount', AT.detune + 11, s8param(-100, 100, ' cents'));
  each('styles', 'Detune', 'detrand', 'Random', AT.detune + 15, num(0, 25));
  add('styles', 'Detune', 'pitchrand', 'Pitch randomize', AT.detune + 19, { options: opts(RANDOM) });
  each('styles', 'Vibrato', 'vibtype', 'Wave', AT.vibrato + 11, { options: opts(WAVES) });
  each('styles', 'Vibrato', 'vibdepth', 'Depth', AT.vibrato + 15, num(0, 100, (v) => `${v} cents`));
  each('styles', 'Vibrato', 'vibrate', 'Rate', AT.vibrato + 19, num(0, 99, (v) => `${(v / 10).toFixed(1)} Hz`));
  each('styles', 'Vibrato', 'vibdelay', 'Delay', AT.vibrato + 23, num(0, 250, (v) => `${(v / 100).toFixed(2)} s`));
  each('styles', 'Vibrato', 'vibrand', 'Random', AT.vibrato + 27, num(0, 10));
  each('styles', 'Timing', 'delay', 'Delay', AT.timing + 11, num(0, 80, (v) => `${v} ms`));
  each('styles', 'Timing', 'delayrand', 'Random', AT.timing + 17, num(0, 10));
  add('styles', 'Timing', 'attack', 'Vocoder attack', AT.timing + 15, num(0, 250, (v) => `${(v / 100).toFixed(2)} s`));
  add('styles', 'Timing', 'release', 'Vocoder release', AT.timing + 16, num(0, 250, (v) => `${(v / 100).toFixed(2)} s`));
  each('styles', 'Scoop', 'scooprate', 'Rate', AT.scoop + 11, num(0, 10));
  each('styles', 'Scoop', 'scoopamt', 'Amount', AT.scoop + 15, num(0, 90, (v) => `${v * 10} cents`));
  add('styles', 'Scoop', 'scoopocc', 'Occurrence', AT.scoop + 19, num(0, 100, (v) => `${v} %`));
  P.push({ key: 'scoopthr', label: 'Vocoder threshold', section: 'styles', group: 'Scoop', min: 0, max: 128, get: (d) => (d[AT.scoop + 20] > 127 ? 128 : d[AT.scoop + 20]), set: (d, v) => { d[AT.scoop + 20] = v > 127 ? 255 : v; }, format: (v) => (v > 127 ? 'Off' : `Velocity ${v}`) });
  each('styles', 'Gender', 'gendersel', 'Voice', AT.gender + 11, { options: [[0, 'Setting 1'], [1, 'Setting 2']] });
  range(2).forEach((q) => add('styles', 'Gender', `gender${q + 1}`, `Setting ${q + 1}`, AT.gender + 15 + q, s8param(-50, 50, '')));
  for (const [k, title] of [['detune', 'Detune'], ['vibrato', 'Vibrato'], ['timing', 'Timing'], ['scoop', 'Scoop'], ['gender', 'Gender']]) P.push({ key: `${k}_name`, label: 'Style name', section: 'styles', group: title, name: true, offset: AT[k] + 1, length: 10 });

  C.more?.({ add, num, opts, each, picker, P, AT, range, signed });
  const pan = (v) => (v === 50 ? 'Center' : v < 50 ? `L${50 - v}` : `R${v - 50}`);
  P.push({ key: 'wet', label: 'Wet / dry', section: 'mix', group: 'Balance', min: 0, max: 100, get: (d) => d[AT.mix], set: (d, v) => { d[AT.mix] = v; d[AT.mix + 1] = 100 - v; }, format: (v) => `${v} / ${100 - v} %`, help: 'The unit keeps the sum of both at 100 %' });
  add('mix', 'Balance', 'drypan', 'Dry pan', AT.mix + 10, num(0, 100, pan));
  const OFF = -41;
  range(VOICES).forEach((v) => {
    const o = AT.mix + 2 + v; P.push({ key: `level${v + 1}`, label: 'Level', section: 'mix', group: VOICE_NAMES[v], min: OFF, max: 0, get: (d) => (s8(d[o]) > 0 ? 0 : Math.max(OFF, s8(d[o]))), set: (d, x) => { d[o] = x <= OFF ? 160 : x & 255; }, format: (x) => (x <= OFF ? 'Off' : `${x} dB`) });
    add('mix', VOICE_NAMES[v], `pan${v + 1}`, 'Pan', AT.mix + 6 + v, num(0, 100, pan));
  });

  /** A harmony becomes another kind: the values the new kind reads anew are set as the unit sets them. */
  function setHarmonyType(d, i, t) { const at = AT.harmony[i]; if (d[at + 17] === t) return; d[at + 17] = t; d.set(START[t], at + 21); if (t === 1) { const scale = d[at + 19]; d[at + 19] = 0; setScale(d, i, scale < SCALE.length ? scale : 0); } if (t === 2 && d[at + 20] >= CHORD.length) d[at + 20] = 0; d[at + 18] = NONE; d.fill(0, AT.custom[i], AT.custom[i] + TYPES.custom.size); /* as the unit: a new type starts without custom notes */ }
  for (let i = 0; i < HARMONIES; i++) {
    const at = AT.harmony[i], section = `h${i}`, g = 'Harmony', type = (d) => d[at + 17], only = (f) => (d) => (f(type(d), d) ? {} : { hidden: true });
    P.push(picker('harmony', i, { section, group: g }));
    P.push({ key: `h${i}_type`, label: 'Type', section, group: g, options: opts(HTYPE), relayout: true, get: (d) => Math.min(4, d[at + 17]), set: (d, v) => setHarmonyType(d, i, v) });
    add(section, g, `h${i}_scale`, 'Scale', at + 19, { options: opts(SCALE), relayout: true, get: (d) => d[at + 19], set: (d, v) => setScale(d, i, v), dynamic: only((t) => t === 1) });
    add(section, g, `h${i}_chord`, 'Chord', at + 20, { options: opts(CHORD), dynamic: only((t) => t === 2) });
    add(section, g, `h${i}_mode`, 'Vocoder mode', at + 28, { options: opts(VOCODER), dynamic: only((t) => t === 3) });
    range(VOICES).forEach((v) => add(section, 'Voicing', `h${i}_v${v + 1}`, VOICE_NAMES[v], at + 21 + v, { min: 1, max: 49, control: 'list', format: String, dynamic: (d) => (type(d) < 3 && !isCustom(d, i) ? { min: 1, max: voicingOf(type(d), d[at + 19]).length, options: voicingOf(type(d), d[at + 19]) } : { hidden: true }) }));
    P.push({ key: `h${i}_trans`, label: 'Transpose', section, group: g, min: -3, max: 4, get: (d) => s8(d[at + 29]), set: (d, v) => { d[at + 29] = v & 255; }, options: range(8).map((q) => [q - 3, q === 7 ? 'Auto' : `${signed(q - 3)} oct`]), dynamic: only((t) => t > 2) });
    add(section, 'Movement', `h${i}_motion`, 'Harmony motion', at + 25, { options: [[0, 'Normal'], [1, 'Fixed']], dynamic: only((t) => t === 2) });
    add(section, 'Movement', `h${i}_bending`, 'Bending', at + 26, { options: [[0, 'Smooth'], [1, 'Stepped']], dynamic: only((t) => t < 2) });
    add(section, 'Movement', `h${i}_bend`, 'Pitch bend', at + 27, num(0, 12, (v) => `${v} st`));
    add(section, 'Movement', `h${i}_porta`, 'Portamento rate', at + 30, num(0, 10));
    P.push({ key: `h${i}_custom`, label: 'Notes', section, group: g, options: [[0, 'From the voicing'], [1, 'Custom']], relayout: true, dynamic: only((t) => t < 3), get: (d) => (isCustom(d, i) ? 1 : 0),
      set: (d, on) => { if (!!on === isCustom(d, i)) return; d[at + 18] = on ? CUSTOM : NONE; for (let v = 0; v < VOICES; v++) for (let k = 0; k < 12; k++) setNote(d, i, v, k, on ? 32 + (type(d) === 0 ? d[at + 21 + v] - 25 : 0) : 0); } });
    range(VOICES).forEach((v) => range(12).forEach((k) => P.push({ key: `h${i}_n${v}_${k}`, label: DEGREE[k], section, group: notesTitle(i), control: 'list', min: -24, max: 25, options: [...range(49).map((q) => [q - 24, q === 24 ? 'Unison' : `${signed(q - 24)} st`]), [25, 'None']],
      dynamic: (d) => (isCustom(d, i) ? {} : { hidden: true }), get: (d) => { const x = noteOf(d, i, v, k); return x === NO_NOTE ? 25 : Math.max(-24, Math.min(24, x - 32)); }, set: (d, x) => setNote(d, i, v, k, x > 24 ? NO_NOTE : x + 32) })));
  }
  const NAME_FIELDS = P.filter((p) => p.name);
  const programParams = P.filter((p) => !p.name);
  const nameField = (at, length, more) => ({ length, get: (d) => textOf(d, at, length), set: (d, t) => { d.set(textBytes(t, length), at); return d; }, help: `Up to ${length} characters`, ...more });
  const programLayout = [
    ...[['Detune', ['detune', 'detrand'], ['detune_from', 'pitchrand']], ['Vibrato', ['vibtype', 'vibdepth', 'vibrate', 'vibdelay', 'vibrand'], ['vibrato_from'], true],
      ['Timing', ['delay', 'delayrand'], ['timing_from', 'attack', 'release']], ['Scoop', ['scooprate', 'scoopamt'], ['scoop_from', 'scoopocc', 'scoopthr']]]
      .map(([group, voice, all, wide]) => ({ group, wide, rows: [...VOICE_NAMES.map((label, v) => ({ label, keys: voice.map((k) => `${k}${v + 1}`) })), { label: all.length > 1 ? 'All voices' : '', keys: all }] })),
    { group: 'Gender' }, ...(C.moreLayout || []), { group: 'Balance' }, ...VOICE_NAMES.map((group) => ({ group })),
    { group: 'Harmony' }, { group: 'Voicing' }, { group: 'Movement' }, ...range(HARMONIES).map((i) => ({ group: notesTitle(i), wide: true, rows: range(VOICES).map((v) => ({ label: VOICE_NAMES[v], keys: range(12).map((k) => `h${i}_n${v}_${k}`) })) })),
  ];
  /** The first program: chromatic, scale and chord harmonies, every voice audible. */
  function initProgram(name = 'New program') {
    const d = X.blank(); X.setName(d, name); C.plain?.(d, AT);
    for (const k of X.STYLES) { d[AT[k]] = 0x0a; d.set(textBytes(k === 'gender' ? 'Plain' : 'None', 10), AT[k] + 1); }
    d[AT.scoop + 20] = 255; d.set([50, 50, 253, 253, 253, 253, 30, 70, 10, 90, 50, 0xa0, 0xa0], AT.mix); d[AT.vibrato + 27] = 0; range(VOICES).forEach((v) => { d[AT.vibrato + 19 + v] = 50; });
    range(HARMONIES).forEach((i) => { const at = AT.harmony[i], t = [2, 2, 1, 1, 0, 0, 3, 4][i]; d[at] = 0x10; d[at + 18] = NONE; d[at + 17] = 9; setHarmonyType(d, i, t); d[at + 20] = i === 1 ? 2 : 0; d[at + 19] = i === 3 ? 1 : 0; if (t === 0) d.set([25, 25, 25, 25].map((v, q) => v + [[-12, 0, 7, 12], [-5, 0, 4, 7]][i - 4][q]), at + 21); d[at + 30] = 3; d.set(textBytes(['maj', 'min', 'Major', 'Minor', 'Octaves', 'Close', 'Vocoder', 'Correction'][i], 16), at + 1); });
    return d;
  }
  return { HTYPE, VOICING, voicingOf, noteOf, setNote, NO_NOTE, notesTitle, setHarmonyType, NAME_FIELDS, programParams, nameField, programLayout, initProgram };
}

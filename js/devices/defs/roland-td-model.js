// Roland V-Drums modules with one program (TD-20, TD-12): the parameters of their objects, made from the unit's own table (roland-td20-data.js, roland-td12-data.js),
// and what it sets by itself with an instrument, an effect type and a trigger type. Parameters have the numbers of the TD-20's table; 1000 and up: only the TD-12 has it. No DOM.
import { bulk } from './roland-td-bulk.js';

/** cfg: { name, model bytes, sizes of the setup and a kit, pads, notes by sound, first instrument and trigger type by pad, outputs [row, label, first value], eq { at, names }, second: it has the hidden second multi-effect }; D: the data module. */
export function tdModel(cfg, D) {
  const NAME = cfg.name, PADS = cfg.pads, USER = D.PATTERNS.length; // USER: the first pattern of the user
  const B = bulk({
    name: NAME, model: cfg.model,
    objects: {
      setup: { at: 0x70, count: 1, size: cfg.sizes.setup, word: 'setup' },
      trigs: { at: 0x71, count: 4, size: 0x64c, word: 'trigger bank' },
      kits: { at: 0x72, count: 50, size: cfg.sizes.kits, word: 'drum kit' },
      percs: { at: 0x73, count: 8, size: 0x82c, word: 'percussion set' },
      headers: { at: 0x74, count: 1, size: 0x3070, word: 'pattern list' },
      events: { at: 0x75, count: 1, size: 0x22d68, word: 'pattern memory' },
    },
  });
  const SIDES = ['HEAD', 'RIM'];
  const upTo = (n) => Array.from({ length: n }, (_, i) => i);
  /** The sounds of a kit, by their place: pad * 2 + side. */
  const SOUNDS = upTo(2 * PADS.length).map((i) => `${PADS[i >> 1]} ${SIDES[i & 1]}`);
  const PAD = 0x94, PAD_SIZE = 0x44, OFF = 560;
  const padAt = (i) => PAD + i * PAD_SIZE;
  const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
  const noteText = (v) => (v === 128 ? 'OFF' : `${v} (${NOTE[v % 12]}${Math.floor(v / 12) - 1})`);
  const instText = (n) => `${n + 1} ${D.INSTS[n] ?? '?'}`;
  const patternText = (n) => (n < USER ? `P${n + 1} ${D.PATTERNS[n]}` : `U${n + 1}`);
  const u16 = (d, a) => d[a] | (d[a + 1] << 8);
  const put16 = (d, a, v) => { d[a] = v & 255; d[a + 1] = (v >> 8) & 255; };
  const s16 = (d, a) => (u16(d, a) << 16) >> 16;
  const nameOf = (d, at = 0) => String.fromCharCode(...d.subarray(at, at + 12)).trimEnd();
  const putName = (d, at, text) => { for (let i = 0; i < 12; i++) { const c = String(text).charCodeAt(i); d[at + i] = c >= 32 && c < 127 ? c : 32; } return d; };

  // ---------------------------------------------------------------- instruments
  const groupOf = (n) => D.GROUPS.findLastIndex(([first]) => first <= n);
  const typeOf = (n) => D.GROUPS[groupOf(n)][2];
  const inchesOf = (n) => D.INCHES[n - 292] ?? 0;
  /** Puts an instrument on a sound of the kit, with all the unit sets with it. */
  function setInst(d, i, n) {
    const o = padAt(i), was = Math.min(OFF, u16(d, o + 12)), type = typeOf(n);
    putName(d, o, D.WAVES[n]);
    put16(d, o + 12, n); put16(d, o + 14, type);
    const set = D.VEDIT[type][groupOf(was) === groupOf(n) ? 1 : 0].slice();
    if (type === 2) { const s = D.SHELLS[n - 70]; set[5] = s & 63; set[6] = s >> 6; if (n >= 90) set[7] = 1; }
    set.forEach((v, k) => { if (v !== null) d[o + 0x38 + k] = v; });
    d[o + 0x21] = 1;
  }
  /** Chooses an effect type, with the unit's first values for it. */
  function setMfx(d, t) {
    if (d[0x31] === t) return;
    d[0x31] = t;
    const [level, ...values] = D.MFX_SET[t];
    if (level !== null) d[0x32] = level;
    values.forEach((v, k) => { if (v !== null) put16(d, 0x34 + 2 * k, v); });
    // what the unit leaves as it was must still be a value of the new type
    for (const [, , off, , lo, hi, step] of D.MFX[t]) { const v = s16(d, 0x34 + off), ok = Math.max(lo, Math.min(hi, v)); put16(d, 0x34 + off, step > 1 ? Math.round(ok / step) * step : ok); }
  }
  const trigAt = (pad) => 0x34 + pad * 0x68;
  /** TD-12: a trigger type senses where this side of the pad is hit. */
  const detects = (pad, s, t) => !!((D.DETECT?.[t] ?? 0) & (1 << s)) && D.POSITION.includes(2 * pad + s);
  /** Chooses the trigger type of a pad, with the values the unit sets for it. */
  function setTrig(d, pad, t) {
    const o = trigAt(pad);
    d[o] = t;
    D.TRIG_SET[t].forEach((v, k) => { if (v !== null) d[o + 1 + k] = v; });
    if (PADS[pad] === 'HIHAT') d[0x13] = t === 19 ? 0 : 1; // Hi-Hat Type: a VH-12, or another pad with a foot pedal
    for (const s of [0, 1]) if (detects(pad, s, t)) d[o + 0x4c + s] = 1;
  }

  // ---------------------------------------------------------------- a row of the unit's table as a parameter
  const LISTS = D.LISTS.map((x) => x.split('|'));
  const plus = (v) => (v > 0 ? `+${v}` : String(v));
  const CC = [0, 1, 2, 4, 11, 16, 17, 18, 19]; // the other numbers show OFF
  const list = (n, text, first = 0) => ({ options: upTo(n).map((i) => [first + i, text(first + i)]) });
  const KINDS = {
    inst: () => list(561, instText), note: (r) => list(r[5] + 1, noteText), pattern: () => list(USER + 100, patternText), padpattern: () => list(USER + 101, (v) => (v ? patternText(v - 1) : 'OFF')),
    '#': (r) => (r[5] < 50 ? list(r[5] - r[4] + 1, (v) => String(v + 1), r[4]) : { min: r[4], max: r[5], format: (v) => String(v + 1), parse: (t) => Number(t) - 1 }),
    '+': (r) => ({ min: r[4], max: r[5], format: plus }), '.': (r) => ({ min: r[4], max: r[5], format: (v) => (v / 10).toFixed(1) }),
    tune: (r) => ({ min: r[4], max: r[5], format: (v) => `${((4153 + v) / 10).toFixed(1)}Hz` }), chain: () => list(51, (v) => (v < 50 ? String(v + 1) : 'END')),
    min: () => ({}), tone: () => ({ min: 0, max: 127 }),
  };
  /** Names of the table written out; the rest are the unit's own. */
  const LABELS = {
    'Thre(dB)': 'Threshold (dB)', 'Threshold(dB)': 'Threshold (dB)', 'Atck(ms)': 'Attack Time (ms)', 'Hold(ms)': 'Hold (ms)', 'Rels(ms)': 'Release (ms)', 'Gain(dB)': 'Gain (dB)', 'PreDly(ms)': 'Pre Delay (ms)', 'HiCut(Hz)': 'High Cut (Hz)',
    'HiDamp(Hz)': 'High Damp (Hz)', 'Hold(s)': 'Hold (s)', 'Delay(ms)': 'Delay (ms)', 'Time(ms)': 'Time (ms)', 'TimeL(ms)': 'Time L (ms)', 'TimeR(ms)': 'Time R (ms)', 'Freq(Hz)': 'Freq (Hz)', 'BPF Gain(dB)': 'BPF Gain (dB)', 'Gate Time(s)': 'Gate Time (s)',
    'Xtalk Cancel': 'Crosstalk Cancel', 'Xtalk Cancel Grp': 'Crosstalk Group', 'Scan Time(ms)': 'Scan Time (ms)', 'Mask Time(ms)': 'Mask Time (ms)', 'RimShot Adjust': 'Rim Shot Adjust', 'XStick Thrshld': 'Cross Stick Threshold',
    'XStick Sw': 'Cross Stick Switch', 'XStick Volume': 'Cross Stick Volume', 'XStick Note No.': 'Cross Stick Note No.', 'Tap Ptn Mute Grp': 'Tap Pattern Mute Group', 'Pad Ptn Velocity': 'Pad Pattern Velocity', 'PadPtn Velocity': 'Pad Pattern Velocity', 'PadPtn Master Sw': 'Pad Patterns', 'PedalBend CC Max': 'Pedal Bend CC Max', 'Amb Sw': 'Ambience Switch',
    'Amb Send Level': 'Ambience Send', 'Mfx Send Level': 'MFX Send', 'Cho Send Level': 'Chorus Send', 'Rev Send Level': 'Reverb Send', 'Tx Sw': 'Transmit', 'Tx Channel': 'Transmit Channel', 'Single/Multi': 'Pad Trigger', 'Inst': 'Instrument', 'Perc Inst': 'Instrument',
    '(Ride & Edge)': 'Ride and Edge', 'Btm Head Tension': 'Bottom Head Tension', 'Strainer Adj.': 'Strainer', 'Tx PC Sw': 'Transmit Program Change', 'Rx PC Sw': 'Receive Program Change',
  };
  const label = (t) => LABELS[t] ?? t;
  /** r: a row; at: where its object part starts. */
  function param(r, at, key, extra = {}) {
    const [i, name, off, size, lo, hi, step, , shown] = r;
    const p = { key, label: label(name), offset: at + off, size: size > 1 ? 2 : 1, ...(size > 1 ? { littleEndian: true } : {}), ...(size === 0 || size === 2 ? { signed: true } : {}), id: i };
    if (typeof shown === 'number') { const t = LISTS[shown]; Object.assign(p, step === 1 && t.length <= 32 && !(lo < 0 && t.length > 24) ? { options: t.map((x, k) => [lo + k, x]) } : { min: lo, max: hi, format: (v) => t[v - lo] ?? String(v) }); } else if (shown) Object.assign(p, KINDS[shown](r));
    else Object.assign(p, { min: lo, max: hi });
    if (i >= 396 && i <= 399) p.options = p.options.filter(([v]) => CC.includes(v));
    if (shown === 'min') { // 0 to 10 in the unit's steps; the TD-12 goes on to 15 in steps twice as wide
      const { offset } = p, low = 128 + 10 * step, top = 10 + Math.max(0, low - lo) / 8;
      Object.assign(p, { get: (d) => (d[offset] >= low ? Math.round((128 - d[offset]) / -step) : 10 + Math.floor((low - d[offset]) / 8)), set: (d, v) => { d[offset] = v <= 10 ? 128 + step * v : low - 8 * (v - 10); }, min: 0, max: top });
    }
    if (step > 1) { // the unit's own steps: the control counts them
      const text = p.format ?? String, { signed, size: bytes, offset } = p, read = (d) => (bytes === 2 ? (signed ? s16(d, offset) : u16(d, offset)) : signed ? (d[offset] << 24) >> 24 : d[offset]);
      Object.assign(p, { get: (d) => Math.round(read(d) / step), set: (d, v) => { if (bytes === 2) put16(d, offset, v * step); else d[offset] = (v * step) & 255; }, min: Math.ceil(lo / step), max: Math.floor(hi / step), format: (v) => (i === 527 && !v ? 'OFF' : text(v * step)), parse: (t) => (i === 527 && /off/i.test(t) ? 0 : Math.round(Number(t) / step)) });
      delete p.options; delete p.signed;
    }
    return { ...p, ...extra };
  }

  // ---------------------------------------------------------------- the drum kit
  const in_ = (i, a, b = a) => i >= a && i <= b;
  const KIT_PLACE = (i) => (i <= 175 || i === 1167 ? ['kit', 'Kit'] : i === 176 ? ['kit', 'Brushes'] : i === 177 || i === 180 || i === 188 ? ['kit', 'Cross stick'] : i === 179 ? ['kit', 'Brushes'] : i <= 186 ? ['kit', 'Hi-hat pedal'] : i === 187 ? ['kit', 'Hi-hat pedal'] : i === 189 ? ['kit', 'Kit']
    : i <= 196 ? ['fx', 'Ambience'] : i <= 199 ? ['fx', 'Multi-effect'] : i <= 279 ? ['master', 'Master compressor'] : i <= 291 ? ['master', 'Master equalizer'] : ['master', 'On / off']);
  const KIT_LABEL = { 174: 'Use Kit Tempo', 176: 'Brush Switch', 181: 'Pedal Note No.', 182: 'Closed (Bow) Note No.', 183: 'Closed (Edge) Note No.', 184: 'Pedal Gate Time (s)', 185: 'Closed (Bow) Gate Time (s)', 186: 'Closed (Edge) Gate Time (s)', 197: 'MFX Switch', 305: 'Pad Equalizers', 306: 'Pad Compressors', 307: 'Multi-effect', 308: 'Master Compressor and EQ' };
  const KIT_HELP = { 175: 'The percussion set that comes with the kit. EACH PATTERN: the one of the pattern', 197: 'The multi-effect in this kit', 307: 'All of the kit\'s effects, off or on at once', 305: 'All pad equalizers, off or on at once', 306: 'All pad compressors, off or on at once', 308: 'The master compressor and equalizer, off or on at once', 174: 'ON: the kit brings its own tempo', 1167: 'ON: hits start the patterns of the pads' };
  const peaks = (type) => (d) => ({ hidden: !d[type] }); // a shelf has no Q
  const kitParams = D.KIT.filter((r) => r[1]).map((r) => { // (two switches without a name: nothing reads them)
    const i = r[0], [section, group] = KIT_PLACE(i), x = { section, group, ...(KIT_LABEL[i] ? { label: KIT_LABEL[i] } : {}), ...(KIT_HELP[i] ? { help: KIT_HELP[i] } : {}) };
    if (i === 173) x.dynamic = (d) => ({ hidden: !d[0x0e] });
    if (i === 198) { x.set = (d, v) => setMfx(d, v); x.get = (d) => d[0x31]; x.relayout = true; x.help = `A new type starts with the ${NAME}'s first values`; }
    if (i === 283) x.dynamic = peaks(0x60);
    if (i === 290) x.dynamic = peaks(0x67);
    return param(r, 0, `k${i}`, x);
  });
  const mfxParams = D.MFX.flatMap((rows, t) => rows.map((r) => param(r, 0x34, `m${r[0]}`, { section: 'fx', group: 'Multi-effect', dynamic: (d) => ({ hidden: d[0x31] !== t }) })));

  /** TD-20: a second multi-effect that its program plays and none of its pages show (253D04h). It has a part of the effects chip that only LO-FI and RING MOD use beside it. */
  const SECOND = 'Second multi-effect (not in the manual)';
  const SECOND_FIRST = [[], [2, 4, 0, 0], [2, 4, 50, 0], [50, 90, 0, 0], [64, 100, 0, 0]]; // our own first values
  const secondAt = (k) => 0x70 + 2 * k;
  const secondParams = !cfg.second ? [] : [
    [{ label: 'Type', offset: 0x6d, options: ['OFF', 'LO-FI', 'LO-FI WITH FILTER', 'DISTORTION', 'RING MOD'].map((x, k) => [k, x]), relayout: true, get: (d) => Math.min(4, d[0x6d]), set: (d, v) => { if (v === d[0x6d]) return; d[0x6d] = v; SECOND_FIRST[v].forEach((x, k) => put16(d, secondAt(k), x)); },
      help: 'It works with the switch Multi-effect. Leave it OFF when the multi-effect itself is LO-FI or RING MOD: they use the same part of the unit. The TD-20 has no page for it' }],
    [{ label: 'Level', offset: 0x6e, min: 0, max: 127 }, 1, 2, 3, 4],
    ...[
      [0, 'Fs Rate', { options: LISTS[50].map((x, k) => [k, x]) }, 1, 2], [1, 'Bit', { options: LISTS[51].map((x, k) => [k, x]) }, 1, 2], [2, 'BPF Cutoff', { min: 0, max: 100 }, 2], [3, 'BPF Gain (dB)', { min: 0, max: 24, format: plus }, 2],
      [0, 'Drive', { min: 0, max: 100 }, 3], [1, 'Gain', { min: 0, max: 100 }, 3], [0, 'Freq', { min: 0, max: 127 }, 4], [1, 'Effect Level', { min: 0, max: 127 }, 4], [2, 'Dry Level', { min: 0, max: 127 }, 4],
    ].map(([k, label, x, ...types]) => [{ label, offset: secondAt(k), size: 2, littleEndian: true, ...x }, ...types]),
  ].map(([p, ...types]) => ({ key: `f${p.offset.toString(16)}${p.size ? `.${types[0]}` : ''}`, size: 1, section: 'fx', group: SECOND, ...(types.length ? { dynamic: (d) => ({ hidden: !types.includes(d[0x6d]) }) } : {}), ...p }));

  const VEDIT_OF = (i) => (i <= 132 ? [1] : i <= 139 ? [2] : i <= 146 ? [3] : i <= 151 ? [4] : i <= 155 ? [5, 6] : [7, 8, 9, 10, 11, 13, 14]);
  const PAD_GROUP = (i) => (i <= 97 ? '' : in_(i, 98, 101) ? 'MIDI' : in_(i, 102, 107) ? 'Control' : in_(i, 108, 117) ? 'compressor' : in_(i, 118, 125) ? 'equalizer' : 'V-Edit');
  const PAD_GROUPS = ['', 'V-Edit', 'compressor', 'equalizer', 'Control', 'MIDI'];
  const padGroup = (i, g) => `${SOUNDS[i]}${g ? `: ${g}` : ''}`;
  const PAD_HELP = {
    95: 'The softest hit is at least this loud', 96: 'How much goes to the ambience', 97: 'How much goes to the multi-effect', 98: 'The note it sends and is played by', 99: 'ON: hits are sent to MIDI OUT', 100: 'GLOBAL: the channel of the part DRUM',
    102: 'The pattern a hit starts', 103: 'ON: the hit sets how loud the pattern plays', 104: 'Patterns of one group stop each other', 105: 'SINGLE: a new hit stops the sound of the one before', 106: 'How far the hi-hat pedal bends the pitch, in semitones', 107: 'ON: where you hit changes the sound. Only with a trigger type that senses it',
  };
  /** Size of hi-hats and cymbals: whole inches; the unit keeps five steps an inch away from the real size. */
  const sizeParam = (o) => ({
    get: (d) => Math.max(1, Math.min(40, inchesOf(u16(d, o + 12)) - Math.round(s16(d, o + 0x38) / 5))), set: (d, v) => put16(d, o + 0x38, 5 * (inchesOf(u16(d, o + 12)) - v)),
    min: 1, max: 40, format: (v) => `${v}"`, parse: (t) => parseInt(t, 10), help: 'In inches',
  });
  const PAD_KEYS = new Map();
  const padParams = upTo(SOUNDS.length).flatMap((s) => D.PAD.filter((r) => r[0] !== 92).map((r) => {
    const i = r[0], o = padAt(s), key = `s${s}.${i}`, g = PAD_GROUP(i);
    const x = { section: `p${s >> 1}`, group: padGroup(s, g), ...(PAD_HELP[i] ? { help: PAD_HELP[i] } : {}) };
    if (i === 91) Object.assign(x, { get: (d) => u16(d, o + 12), set: (d, v) => { if (v !== u16(d, o + 12)) setInst(d, s, v); }, relayout: true, help: 'V-Edit starts afresh with an instrument of another group' });
    if (i === 109) x.label = 'Attack';
    if (i === 107 && !D.POSITION.includes(s)) x.dynamic = () => ({ hidden: true }); // the unit has it on these pads only
    if (g === 'V-Edit') { const types = VEDIT_OF(i); x.dynamic = (d) => ({ hidden: !types.includes(d[o + 14]) }); }
    if (i === 147 || i === 152) Object.assign(x, sizeParam(o));
    const p = param(r, o, key, {});
    Object.assign(p, x);
    if (i === 147 || i === 152) delete p.signed;
    PAD_KEYS.set(key, p);
    return p;
  }));
  const padParam = (s, i) => PAD_KEYS.get(`s${s}.${i}`) ?? null;
  const KIT_PARAMS = [...kitParams, ...mfxParams, ...secondParams, ...padParams];

  const put = (r, at, d, v = Math.max(r[4], Math.min(r[5], r[7]))) => { const o = at + r[2]; if (r[3] > 1) put16(d, o, v); else d[o] = v & 255; };
  /** The notes the unit gives its sounds by itself. */
  const NOTES = cfg.notes;
  /** A plain kit of our own: the table's first values, one instrument for each pad. */
  function firstKit() {
    const d = new Uint8Array(B.objects.kits.size);
    putName(d, 0, 'New Kit');
    for (const r of D.KIT) put(r, 0, d);
    put16(d, 12, 120); d[0x31] = 1; setMfx(d, 0); d[0x30] = 0; d[0x6e] = 127;
    for (let s = 0; s < SOUNDS.length; s++) {
      const o = padAt(s);
      for (const r of D.PAD) if (r[0] < 126) put(r, o, d);
      put16(d, o + 12, 292); setInst(d, s, 560); setInst(d, s, cfg.insts[s >> 1]);
      d[o + 0x12] = 128; d[o + 0x18] = NOTES[s];
      d[o + 0x14] = 40; d[o + 0x15] = 0; d[o + 0x10] = 100;
    }
    return d;
  }

  // ---------------------------------------------------------------- the percussion set: an instrument for each of the 128 notes
  const percAt = (note) => 0x2c + 16 * note;
  const PERC_PARAMS = upTo(128).flatMap((n) => D.PERC.map((r) => param(r, percAt(n), `n${n}.${r[0]}`, { group: noteText(n), ...(r[0] === 328 ? { help: 'Its number for control changes' } : {}) })));
  const PERC_KEYS = new Map(PERC_PARAMS.map((p) => [p.key, p]));
  const percParam = (note, i) => PERC_KEYS.get(`n${note}.${i}`) ?? null;
  function firstPerc() {
    const d = new Uint8Array(B.objects.percs.size);
    putName(d, 0, 'New Set');
    for (let n = 0; n < 128; n++) { for (const r of D.PERC) put(r, percAt(n), d); put16(d, percAt(n), n >= 36 && n < 84 ? 383 + n - 36 : OFF); d[percAt(n) + 4] = 100; d[percAt(n) + 7] = d[percAt(n) + 8] = 30; }
    return d;
  }

  // ---------------------------------------------------------------- trigger bank
  const BANK_GROUP = (i) => (i <= 502 ? 'Two pads in one jack' : i === 509 || i === 510 ? 'Three-way cymbals' : i === 511 || i === 512 ? 'Control changes' : i === 513 ? 'Cross stick' : 'Hi-hat');
  const BANK_LABEL = { 499: 'AUX1', 500: 'AUX2', 501: 'AUX3', 502: 'AUX4', 503: 'Offset', 504: 'Range', 506: 'Foot Splash Sens (VH-12)', 507: 'Foot Splash Sens (VH-11/FD)', 509: 'Ride and Edge', 510: 'Crash and AUX', 513: 'Threshold' };
  const BANK_HELP = { 509: 'ON: the jacks RIDE and EDGE are one three-way cymbal', 510: 'Two jacks as one three-way cymbal', 513: 'For the snare, with a trigger type that has a rim sensor' };
  const TRIG_GROUP = (i) => (i > 1000 ? 'Position detect' : i <= 517 ? 'Pad' : i <= 525 ? 'Sensing' : i <= 528 ? 'Crosstalk' : 'Set with the trigger type');
  const rim = (d, pad) => D.RIM[d[trigAt(pad)]] ?? 0;
  const TRIG_HELP = { 514: 'The pad model. It sets everything the module knows about it', 515: 'Rim and head as two sounds of one pad', 526: 'What the pad is mounted on', 528: 'Pads of one group are kept from sounding each other', 517: 'Muting by grabbing the edge', 1542: 'Where the head is hit changes the sound', 1543: 'Where the rim is hit changes the sound' };
  const bankParams = D.BANK.map((r) => param(r, 0, `b${r[0]}`, { section: 'bank', group: BANK_GROUP(r[0]), label: BANK_LABEL[r[0]] ?? r[1], ...(BANK_HELP[r[0]] ? { help: BANK_HELP[r[0]] } : {}),
    ...(r[0] === 506 ? { dynamic: (d) => ({ hidden: d[0x13] !== 0 }) } : r[0] === 507 ? { dynamic: (d) => ({ hidden: d[0x13] !== 1 }) } : r[0] === 513 ? { dynamic: (d) => ({ hidden: !rim(d, 1) }) } : {}) }));
  const trigParams = upTo(PADS.length).flatMap((pad) => D.TRIG.map((r) => {
    const i = r[0], o = trigAt(pad), x = { section: `t${pad}`, group: TRIG_GROUP(i), ...(TRIG_HELP[i] ? { help: TRIG_HELP[i] } : {}) };
    if (i === 514) Object.assign(x, { get: (d) => d[o], set: (d, v) => { if (v !== d[o]) setTrig(d, pad, v); }, relayout: true });
    if (i === 519) x.dynamic = (d) => ({ hidden: !rim(d, pad) });
    if (i === 524) x.dynamic = (d) => ({ hidden: rim(d, pad) !== 2 });
    if (i > 1000) x.dynamic = (d) => ({ hidden: !detects(pad, i - 1542, d[o]) });
    else if (i >= 529) x.input = 'number';
    return { ...param(r, o, `t${pad}.${i}`), ...x };
  }));
  const TRIG_PARAMS = [...bankParams, ...trigParams];
  const trigParam = (pad, i) => trigParams[pad * D.TRIG.length + D.TRIG.findIndex((r) => r[0] === i)];
  function firstTrig() {
    const d = new Uint8Array(B.objects.trigs.size);
    putName(d, 0, 'New Bank');
    for (const r of D.BANK) put(r, 0, d);
    for (let pad = 0; pad < PADS.length; pad++) { for (const r of D.TRIG) put(r, trigAt(pad), d); setTrig(d, pad, cfg.trigs[pad]); d[trigAt(pad) + 5] = 0; d[trigAt(pad) + 0x12] = pad & 7; }
    return d;
  }

  // ---------------------------------------------------------------- the setup
  const PARTS = ['MELODY', 'BASS', 'BACK 1', 'BACK 2', 'PERC', 'DRUM'];
  const at = (i) => D.SETUP.find((r) => r[0] === i)[2], row = (i) => D.LISTED.find((x) => x[0][0] === i);
  /** Places in the setup: the program changes, the name. */
  const AT = { kits: row(409)[1], sets: row(410)[1], name: B.objects.setup.size - 12 };
  const SETUP_PLACE = (i) => (i > 1000 ? { 1396: ['midi', 'Control changes of the pads'], 1417: ['pads', 'PREVIEW button'], 1418: ['pads', 'PREVIEW button'], 1419: ['pads', 'PREVIEW button'], 1458: ['out', 'Outputs'], 1459: ['out', 'Outputs'] }[i] ?? ['out', 'Mix In'] : i <= 373 ? ['play', 'Now playing'] : i <= 378 ? ['play', 'Module'] : in_(i, 394, 395) || in_(i, 401, 404) ? ['midi', 'MIDI'] : in_(i, 396, 400) || i === 408 ? ['midi', 'Control changes of the pads'] : in_(i, 405, 407) ? ['midi', 'V-LINK']
    : in_(i, 413, 416) || in_(i, 470, 474) ? ['out', 'Outputs'] : in_(i, 417, 427) ? ['click', 'Click'] : i === 428 || i === 429 ? ['pads', 'Tap tempo'] : in_(i, 431, 432) ? ['pads', 'PREVIEW button (not in the manual)'] : in_(i, 434, 436) ? ['pads', 'Foot switches'] : in_(i, 437, 441) ? ['pads', 'Pads as switches'] : i <= 447 ? ['master', 'Master compressor'] : ['master', 'Master equalizer']);
  const SETUP_LABEL = { 415: 'Click Out', 416: 'Mix In Out', 413: 'Backing Out', 414: 'Percussion Out', 417: 'During Play', 418: 'During Recording', 424: 'Beats', 425: 'Beat Unit', 434: 'Function', 435: 'Switch 1', 436: 'Switch 2', 438: 'Pad 1 Head', 439: 'Pad 1 Rim', 440: 'Pad 2 Head', 441: 'Pad 2 Rim', 470: 'Level Meter Source', 472: 'Ambience Output', 473: 'MFX Output', 474: 'Master Comp/EQ', 431: 'Strike Dynamics', 432: 'Fixed Velocity', 427: 'Ambience Send', 404: 'Device ID', 1459: 'MFX Output' };
  const SETUP_HELP = { 474: 'INDIVIDUAL: each kit has its own. GLOBAL: the ones here', 404: 'Set the same one on the Connect page', 375: 'The pitch of A4', 400: 'Closed hi-hat below this pedal position, open above', 378: 'ON: nothing can be changed on the unit', 402: 'OFF: the pads play only what is connected to MIDI OUT', 403: 'What sets the tempo', 431: 'ON: the force on the button sets how loud the sound is. OFF: always the same velocity', 432: 'How loud the button plays when Strike Dynamics is OFF' };
  const user = (at, v) => (d) => ({ hidden: d[at] !== v });
  const setupRows = D.SETUP.map((r) => {
    const i = r[0], [section, group] = SETUP_PLACE(i);
    return param(r, 0, `s${i}`, { section, group, ...(SETUP_LABEL[i] ? { label: SETUP_LABEL[i] } : {}), ...(SETUP_HELP[i] ? { help: SETUP_HELP[i] } : {}),
      ...(i === 432 ? { dynamic: (d) => ({ hidden: !!d[at(431)] }) } : i === 435 || i === 436 ? { dynamic: user(at(434), 4) } : in_(i, 438, 441) ? { dynamic: user(at(437), 7) } : i === 451 ? { dynamic: (d) => ({ hidden: !d[at(452)] }) } : i === 458 ? { dynamic: (d) => ({ hidden: !d[at(459)] }) } : {}) });
  });
  const listed = (i, count, name, extra) => { const [r, at, step] = row(i); return upTo(count).map((n) => param(r, at + n * step, `s${i}.${n}`, { label: name(n), ...extra(n) })); };
  /** The four output equalizers beside the master's own. */
  const EQ_NAMES = cfg.eq.names;
  const side = (i, name, group) => { const [r, at] = row(i); return upTo(SOUNDS.length).map((s) => param(r, at + s, `s${i}.${s}`, { label: `${SOUNDS[s]} ${name}`, section: 'pads-out', group: PADS[s >> 1] })); };
  const chainAt = (c) => 12 + 0x30 * c;
  const CHAIN = 44, CHAINS = 16;
  /** A kit chain: a name and 32 steps, each a kit or END. */
  const CHAIN_PARAMS = upTo(32).map((k) => param(row(391)[0], 12 + k, `c${k}`, { label: `Step ${k + 1}`, group: 'Steps' }));
  const firstChain = () => putName(new Uint8Array(CHAIN).fill(50), 0, 'New Chain');
  const SETUP_PARAMS = [
    ...setupRows,
    ...upTo(6).flatMap((n) => [...listed(392, 6, () => 'Receive', (k) => ({ section: `part${k}`, group: PARTS[k] })).slice(n, n + 1), ...listed(393, 6, () => 'MIDI Channel', (k) => ({ section: `part${k}`, group: PARTS[k] })).slice(n, n + 1)]),
    ...listed(409, 50, (n) => `Kit ${n + 1}`, () => ({ section: 'pc', group: 'Program change of each drum kit', input: 'number' })),
    ...listed(410, 8, (n) => `Set ${n + 1}`, () => ({ section: 'pc', group: 'Program change of each percussion set', input: 'number' })),
    ...cfg.outputs.flatMap(([i, name]) => side(i, name)),
    ...upTo(EQ_NAMES.length).flatMap((n) => D.OUTEQ.map((r) => param(r, cfg.eq.at + 8 * n, `e${n}.${r[0]}`, { section: 'eq', group: EQ_NAMES[n] }))),
  ];
  function firstSetup() {
    const d = new Uint8Array(B.objects.setup.size);
    for (const r of D.SETUP) put(r, 0, d);
    for (let c = 0; c < 16; c++) { putName(d, chainAt(c), `CHAIN-${String(c + 1).padStart(2, '0')}`); d.fill(50, chainAt(c) + 12, chainAt(c) + 44); }
    d.fill(1, 0x30c, 0x312); d.set([0, 1, 2, 3, 10, 9], 0x312);
    for (let i = 0; i < 50; i++) d[AT.kits + i] = i;
    for (let i = 0; i < 8; i++) d[AT.sets + i] = i;
    for (const [i, , v] of cfg.outputs) d.fill(v, row(i)[1], row(i)[1] + SOUNDS.length);
    putName(d, AT.name, NAME);
    return d;
  }

  // ---------------------------------------------------------------- the head of a user pattern (its notes are in the pattern memory)
  const HEAD_GROUP = (i) => (i <= 348 ? 'Pattern' : i === 354 || i === 349 || i === 350 ? 'Reverb' : 'Chorus');
  const HEAD_LABEL = { 341: 'Length (measures)', 343: 'Beats', 344: 'Beat Unit', 354: 'Switch', 355: 'Switch' };
  const PART_AT = (n) => 0x40 + 12 * n;
  const HEADER_SIZE = 0x7c;
  const tones = (prog) => (D.TONES[prog] ?? '').split('|').map((x) => { const k = x.indexOf(':'); return [Number(x.slice(0, k)), `${x.slice(0, k)} ${x.slice(k + 1)}`]; });
  const PATTERN_PARAMS = [
    ...D.HEADER.map((r) => param(r, 0, `h${r[0]}`, { group: HEAD_GROUP(r[0]), ...(HEAD_LABEL[r[0]] ? { label: HEAD_LABEL[r[0]] } : {}), ...(r[0] === 341 || r[0] === 343 || r[0] === 344 ? { help: 'Stored, notes after the end are cut; a longer pattern gets silence' } : {}) })),
    ...upTo(5).flatMap((n) => D.PART.map((r) => param(r, PART_AT(n), `h${n}.${r[0]}`, { group: PARTS[n], ...(n === 4 && r[0] === 362 ? { label: 'Percussion Set', options: upTo(8).map((v) => [v, String(v + 1)]) } : n === 4 && r[0] === 363 ? { dynamic: () => ({ hidden: true }) } : r[0] === 363 ? { options: tones(0), dynamic: (d) => ({ options: tones(d[PART_AT(n)]) }) } : r[0] === 362 ? { options: D.TONES.map((_, k) => [k, `${k + 1} ${tones(k)[0][1].slice(2)}`]), relayout: true, set: (d, v) => { d[PART_AT(n)] = v; if (!tones(v).some(([x]) => x === d[PART_AT(n) + 1])) d[PART_AT(n) + 1] = 0; }, get: (d) => d[PART_AT(n)] } : {}) }))),
  ];
  function firstPattern() {
    const d = new Uint8Array(HEADER_SIZE);
    putName(d, 0, 'New Pattern');
    for (const r of D.HEADER) put(r, 0, d);
    for (let n = 0; n < 5; n++) for (const r of D.PART) put(r, PART_AT(n), d);
    return d;
  }
  return {
    NAME, B, SIDES, upTo, SOUNDS, PAD, padAt, noteText, instText, patternText, u16, put16, s16, nameOf, putName, groupOf,
    typeOf, inchesOf, setInst, setMfx, trigAt, setTrig, LABELS, param, PAD_GROUPS, padGroup, padParam, KIT_PARAMS, NOTES,
    firstKit, percAt, PERC_PARAMS, percParam, firstPerc, TRIG_PARAMS, trigParam, firstTrig, PARTS, AT, EQ_NAMES, chainAt,
    CHAIN, CHAIN_PARAMS, firstChain, SETUP_PARAMS, firstSetup, PART_AT, HEADER_SIZE, PATTERN_PARAMS, firstPattern, PADS,
    USER, PAD_SIZE, OFF, CHAINS,
  };
}

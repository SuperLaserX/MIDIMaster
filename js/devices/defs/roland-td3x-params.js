// The V-Drums modules built on the TD-30's program (TD-30, TD-25): the values of a kit and of a trigger bank, with the texts of the display from the unit's own data module (run from its
// program). What a unit stores and shows on no page stands in groups of its own.
import { rowsOf } from './roland-td-rows.js';

export const HIDDEN = 'Not on the display';
/** D = the unit's data module, F = its files module. U: { sides: the sides of pads it has, inputs: [[place, name]] of its trigger inputs, columns: of the table of all sounds, sound(s, prefix,
 *  section, group, table): parameters of its own before the instrument, kitRows, padRows, bankRows: labels in place of these, fxType: changes to the choice of the effect, patterns(off, ctx): the patterns a pad can start }. */
export function tdParams(D, F, U = {}) {
  const UNIT = F.M.name;
  const { get, put, upTo } = F, { plain: raw, note } = rowsOf(D.LISTS, F);
  const rowOf = (rows, name) => { const r = rows.find(([n]) => n === name); if (!r) throw new Error(name); return r; }, help = (t) => (t ? { param: { help: t } } : {});
  const plus = (v) => (v > 0 ? `+${v}` : String(v)), three = (n) => String(n + 1).padStart(3, '0');
  const NOTE_OR_OFF = { options: [...upTo(128).map((n) => [n, note(n)]), [128, 'Off']], control: 'list' };
  /** A row as a parameter, with the unit's own name of the value (prm); numbers with a sign show it, places the unit shows as --- are left out of its lists. */
  function plain(row, ...rest) {
    const isNote = row[5] === 'note', p = { ...raw(isNote ? [...row.slice(0, 5), 0] : row, ...rest), prm: row[0] };
    if (isNote) return { ...p, min: undefined, max: undefined, ...NOTE_OR_OFF };
    if (row[6]) p.options = p.options.map(([v, t]) => [row[6].indexOf(v), t]); // the order of the display, the numbers of the memory
    if (p.options) return { ...p, options: p.options.filter(([, t]) => !/^-{2,}$/.test(t)) };
    return row[3] < 0 && !p.format ? { ...p, format: plus } : p;
  }
  const noteText = note;

  // ---------------------------------------------------------------- a kit
  const KIT_ROWS = { // name -> [label, group, section, help]
    MixerGroupVolume: ['Volume', 'Kit', 'kit'], MixerPedalHHVolume: ['Pedal hi-hat volume', 'Kit', 'kit'], MixerXStickVolume: ['Cross stick volume', 'Kit', 'kit'], TempoSw: ['Use kit tempo', 'Kit', 'kit', 'On: the kit brings its own tempo'], Tempo: ['Tempo', 'Kit', 'kit'], KitPadPtnSw: ['Pad patterns', 'Kit', 'kit', 'On: hits start the patterns of the pads'],
    BrushSw: ['Brushes', 'Snare', 'kit', 'On: the snare is played with brushes'], BrushNote: ['Brush note', 'Snare', 'kit'], Xstick: ['Cross stick', 'Snare', 'kit'], XStickNote: ['Cross stick note', 'Snare', 'kit'],
    PedalHHNote: ['Pedal note', 'Hi-hat', 'kit'], CloseHHNote: ['Closed note', 'Hi-hat', 'kit', 'The bow'], CloseHHRimNote: ['Closed edge note', 'Hi-hat', 'kit'], PedalHHGateTime: ['Pedal gate time', 'Hi-hat', 'kit', 'In seconds'], CloseHHGateTime: ['Closed gate time', 'Hi-hat', 'kit', 'In seconds'], CloseHHRimGateTime: ['Closed edge gate time', 'Hi-hat', 'kit', 'In seconds'],
    KitAmbOHMicSw: ['Switch', 'Overhead mics', 'room'], KitAmbOHMicLvl: ['Level', 'Overhead mics', 'room'], KitAmbOHMicHi: ['Height', 'Overhead mics', 'room'], KitAmbOHMicWidth: ['Width', 'Overhead mics', 'room', 'Distance between the two microphones'],
    AmbRoomSw: ['Switch', 'Room', 'room'], AmbRoomLvl: ['Level', 'Room', 'room'], AmbRoomType: ['Type', 'Room', 'room'], AmbRoomSize: ['Size', 'Room', 'room'], AmbRoomWallType: ['Wall', 'Room', 'room'], AmbRoomMicPos: ['Mic position', 'Room', 'room'], AmbRoomGateTime: ['Shape', 'Room', 'room'], AmbRoomOutputGain: ['Output gain (dB)', 'Room', 'room'],
    KitAmbRvbSw: ['Switch', 'Reverb', 'room'], KitAmbRvbLvl: ['Level', 'Reverb', 'room'], KitAmbRvbTime: ['Time (s)', 'Reverb', 'room'], KitAmbRvbHFDFreq: ['High damp freq (Hz)', 'Reverb', 'room'], KitAmbRvbHFDDamp: ['High damp', 'Reverb', 'room'], KitAmbRvbLoCut: ['Low cut (Hz)', 'Reverb', 'room'], KitAmbRvbMidFreq: ['Mid freq (Hz)', 'Reverb', 'room'], KitAmbRvbMidGain: ['Mid gain (dB)', 'Reverb', 'room'],
    CompSw: ['Pad compressors', 'On / off', 'master', 'All of the kit\'s pad compressors, off or on at once'], EqSw: ['Pad equalizers', 'On / off', 'master', 'All of the kit\'s pad equalizers, off or on at once'], MasterSw: ['Master comp and EQ', 'On / off', 'master'],
    Unused183: ['Switch 183', HIDDEN, 'kit', `The ${UNIT} stores this switch and shows it nowhere. What it does is not known`],
  };
  /** Compressor and equalizer over everything: in a kit, and in the setup. */
  const MASTER = (kind) => ({ // rows KitCmp... or MasterCmp...
    [`${kind}CmpType`]: ['Type', 'Master compressor'], [`${kind}CmpThre`]: ['Threshold (dB)', 'Master compressor'], [`${kind}CmpRatio`]: ['Ratio', 'Master compressor'], [`${kind}CmpAttack`]: ['Attack (ms)', 'Master compressor'], [`${kind}CmpRelease`]: ['Release (ms)', 'Master compressor'], [`${kind}CmpKnee`]: ['Knee', 'Master compressor'], [`${kind}CmpGain`]: ['Gain (dB)', 'Master compressor'],
    ...Object.fromEntries([['Lo', 'Low'], ['Mid1', 'Mid 1'], ['Mid2', 'Mid 2'], ['Hi', 'High']].flatMap(([k, t]) => [...(k[0] === 'M' ? [] : [[`${kind}Eq${k}Type`, [`${t} type`, 'Master equalizer']]]), [`${kind}Eq${k}Freq`, [`${t} freq (Hz)`, 'Master equalizer']], [`${kind}Eq${k}Gain`, [`${t} gain (dB)`, 'Master equalizer']], [`${kind}Eq${k}Q`, [`${t} Q`, 'Master equalizer', k[0] === 'M' ? '' : 'Used with the type PEAK']]])),
    [`${kind}EqHiCut`]: ['EQ high cut', HIDDEN], [`${kind}EqLvl`]: ['EQ level', HIDDEN],
  });
  function masterParams(kind, rows) {
    return Object.entries(MASTER(kind)).map(([name, [label, group, h]]) => {
      const row = rowOf(rows, name), p = plain(row[4] === 256 ? [...row.slice(0, 4), 255, 0] : row, name.toLowerCase(), label, group, 'master', undefined, help(h)), band = /Eq(Lo|Hi)Q$/.exec(name)?.[1];
      if (/Type$/.test(name)) p.relayout = true;
      if (band) { const at = rowOf(rows, `${kind}Eq${band}Type`)[1]; p.dynamic = (d) => ({ hidden: !d[at] }); }
      return p;
    });
  }
  const PAD_ROWS = { // name -> [column, label, group, help]
    PadMixerVol: ['level', 'Volume', 'Mix'], PadMixerPan: ['pan', 'Pan', 'Mix'], PadMixerMin: ['min', 'Minimum volume', 'Mix', 'The softest hit is at least this loud'], PadEfxOHMicSendLvl: ['oh', 'Overhead mics', 'Mix', 'How much the overhead microphones hear of it'], PadMixerAmbSendLvl: ['room', 'Room send', 'Mix'], PadEfxRvbSendLvl: ['reverb', 'Reverb send', 'Mix'],
    PadMixerMfxSendLvl: ['fx', 'Effect send', 'Mix', 'How much goes to the multi-effect'], KitMfxDryOffSw: ['dryoff', 'Effect only', 'Mix', 'On: the sound is heard through the multi-effect only'],
    PadCompSw: ['comp', 'Switch', 'Compressor'], PadCompType: ['comp.type', 'Type', 'Compressor'], PadCompDepth: ['comp.depth', 'Depth', 'Compressor'], PadCompTime: ['comp.time', 'Time', 'Compressor'], PadCompThre: ['comp.thre', 'Threshold (dB)', 'Compressor'], PadCompRatio: ['comp.ratio', 'Ratio', 'Compressor'], PadCompAttack: ['comp.attack', 'Attack (ms)', 'Compressor'], PadCompHold: ['comp.hold', 'Hold (ms)', 'Compressor'], PadCompRelease: ['comp.release', 'Release (ms)', 'Compressor'], PadCompGain: ['comp.gain', 'Gain (dB)', 'Compressor'],
    PadCompSgPreAttack: ['comp.pre', 'Compressor pre attack', HIDDEN], PadCompSgAttack: ['comp.sgattack', 'Compressor second attack', HIDDEN],
    PadEqSw: ['eq', 'Switch', 'Equalizer'], PadEqLoFreq: ['eq.lofreq', 'Low freq (Hz)', 'Equalizer'], PadEqLoGain: ['eq.logain', 'Low gain (dB)', 'Equalizer'], PadEqMidFreq: ['eq.midfreq', 'Mid freq (Hz)', 'Equalizer'], PadEqMidGain: ['eq.midgain', 'Mid gain (dB)', 'Equalizer'], PadEqMidQ: ['eq.midq', 'Mid Q', 'Equalizer'], PadEqHiFreq: ['eq.hifreq', 'High freq (Hz)', 'Equalizer'], PadEqHiGain: ['eq.higain', 'High gain (dB)', 'Equalizer'],
    PadMidiNoteNum: ['note', 'MIDI note', 'MIDI', 'The note the pad sends and is played by'], PadMidiCh: ['channel', 'MIDI channel', 'MIDI', 'GLOBAL: the channel of the part DRUM'], PadMidiGateTime: ['gate', 'Gate time', 'MIDI', 'In seconds'],
    PadPtnNum: ['ptn', 'Pattern', 'Control', 'The pattern a hit starts'], PadPtnVelo: ['ptn.vel', 'Pattern velocity', 'Control', 'On: the hit sets how loud the pattern plays'], PadPtnMuteGrp: ['ptn.mute', 'Pattern mute group', 'Control', 'Patterns of one group stop each other'], PadPdlBendRange: ['bend', 'Pedal bend range', 'Control', 'How far the hi-hat pedal bends the pitch, in semitones'], PadPosCtrlSw: ['pos', 'Position detect', 'Control', 'On: where you hit changes the sound. Only with instruments and trigger types that know it'],
    PadPtnMulti: ['multi', 'Pattern multi', HIDDEN, 'One switch for both sides of a pad'],
  };
  const VEDIT = { // name without its kind -> [label, help]
    HeadTune: ['Head tuning'], HeadType: ['Head type'], MicPos: ['Mic position'], Muffl: ['Muffling'], ShellDepth: ['Shell depth'], SnrBuzzSens: ['Snare buzz', 'How much the snare wires sound with this drum'], BeaterType: ['Beater'], Reso: ['Resonance'], Woofer: ['Speaker'], ShellMaterial: ['Shell'], StrainerAdj: ['Strainer', 'Tension of the snare wires'], AddTambourine: ['Added sound'], TambLvl: ['Added sound level'],
    AddSizzle: ['Added sound'], Type: ['Hi-hat', 'NORMAL: follows the pedal. FIXED: stays at one opening'], SizzleLvl: ['Added sound level'], Decay: ['Decay'], Pitch: ['Pitch'], DynamicPitchDepth: ['Dynamic bend', 'On: harder hits bend more'], PitchDepth: ['Bend depth'], PitchDecay: ['Bend time'],
    KickAdd: ['Added switch'], SnrAdd: ['Added switch'], TomAdd: ['Added switch'], _HHAdd: ['Added switch'], CymAdd: ['Added switch'], ElecAdd: ['Added switch'], ClutchAdj: ['Clutch'], AddForPdlHH: ['Added sound with the pedal'], PitchBendLvl: ['Bend depth'], PitchBendDecay: ['Bend time'], DynmicPitchDepth: ['Dynamic bend depth'],
  };
  const PREFIX = { kick: 'PadKick', snare: 'PadSnr', tom: 'PadTom', hihat: 'PadHH', cymbal: 'PadCym', elec: 'PadElec', tdw: 'PadTDWElec' };
  const UNSEEN = /Add$|ClutchAdj|AddForPdlHH|PadElec(PitchBend|Dynmic)/;
  /** Columns of the table of all sounds. */
  const COLUMNS = U.columns ?? [['group', 'Group', 'Another group takes its first instrument'], ['inst', 'Instrument'], ['level', 'Volume'], ['pan', 'Pan'], ['oh', 'Overhead'], ['room', 'Room'], ['reverb', 'Reverb'], ['fx', 'Effect'], ['note', 'Note', 'The note the pad sends and is played by']];
  const TABLE = new Set(COLUMNS.map(([k]) => k)), has = (rows) => ([name]) => name === 'PadMixerMin' || rows.some(([n]) => n === name); // a unit that has no row for a value has no use for it
  const SIDES = U.sides ?? upTo(F.SIDES), sideOf = (d) => (SIDES.includes(d[F.KIT - 1]) ? d[F.KIT - 1] : SIDES[0]);
  /** 16 steps of the display and what the unit stores: 128, 124 ... 88, then steps of 8. */
  const minStored = (v) => (v <= 10 ? 128 - 4 * v : 88 - 8 * (v - 10));
  const FX_WORD = { Bal: 'Balance', EqLo: 'Low gain (dB)', EqHi: 'High gain (dB)', Lvl: 'Level', Level: 'Level', HFDamp: 'High damp (Hz)', LFDamp: 'Low damp (Hz)', Fbk: 'Feedback (%)', CntFdbk: 'Center feedback (%)', XFbl: 'Cross feedback (%)', XFbk: 'Cross feedback (%)', FbkMode: 'Feedback mode', PhsL: 'Phase L', PhsR: 'Phase R', Phs: 'Phase', Filt: 'Filter', Splt: 'Split freq (Hz)', Man: 'Manual', ManL: 'Manual', Reso: 'Resonance', Thrsld: 'Threshold', Intns: 'Intensity', SatGain: 'Gain', SatDrv: 'Drive', SatLvl: 'Saturator level', CompDepth: 'Comp depth', CompLvl: 'Comp level', Dly: 'Pre delay (ms)', TM: 'Time', Pan: 'Pan',
    DlyRFbk: 'Reverse feedback (%)', DlyRHF: 'Reverse high damp (Hz)', DlyRPan: 'Reverse pan', DlyRLvl: 'Reverse level', Dly1Lvl: 'Delay level', LvlL: 'Level L', LvlR: 'Level R', LvlCL: 'Level C', DlyDev: 'Pre delay deviation', DepthDev: 'Depth deviation', PanDev: 'Pan deviation', PreLpf: 'Pre low-pass (Hz)', PreHpf: 'Pre high-pass (Hz)', PRE_HPF: 'Pre high-pass (Hz)', PkgFreq: 'Peaking freq (Hz)', PkgGain: 'Peaking gain (dB)', PkgQ: 'Peaking Q', LID: 'LID', LoFreq: 'Low freq', LoGain: 'Low gain (dB)', MidFreq: 'Mid freq (Hz)', MidGain: 'Mid gain (dB)', MidQ: 'Mid Q', HiFreq: 'High freq', HiGain: 'High gain (dB)',
    FiltType: 'Filter type', FiltSlope: 'Filter slope (dB)', FiltCurOff: 'Cutoff', FiltReso: 'Resonance', FiltGain: 'Filter gain (dB)', ModSw: 'Modulation', ModModSw: 'Modulation wave', InvSw: 'Invert', StepOfst: 'Step offset', CutOff: 'Cutoff', Limit: 'Limiter', Drv: 'Drive', DRIVE: 'Drive', TONE: 'Tone', WET: 'Effect level', DRY: 'Dry level', Wet: 'Effect level', Dry: 'Dry level', TonSw: 'Tone switch', PreFilt: 'Pre filter', LofiType: 'Lo-fi type', PostFilt: 'Post filter', IsoLo: 'Low', IsoMidD: 'Mid', IsoHi: 'High', Freq: 'Freq', ModeWave: 'Wave', Crs1: 'Coarse 1', Crs2: 'Coarse 2', Fine1: 'Fine 1', Fine2: 'Fine 2', Pan1: 'Pan 1', Pan2: 'Pan 2', Lvl1: 'Level 1', Lvl2: 'Level 2',
    WfSlowSpeed: 'Woofer slow speed', WfFastSpeed: 'Woofer fast speed', WfAccel: 'Woofer acceleration', WfLvl: 'Woofer level', TwSlowSpeed: 'Tweeter slow speed', TwFastSpeed: 'Tweeter fast speed', TwAccel: 'Tweeter acceleration', TwLvl: 'Tweeter level', Sepa: 'Separation' };
  const OF_TIME = /^(DlyL|DlyR|DlyC|Dly1|Dly|Rate|SRate)(Sync|M[Ss]ec|Ms|Hz|Note)$/, TIME_WORD = { DlyL: 'Delay L', DlyR: 'Delay R', DlyC: 'Delay C', Dly1: 'Delay', Dly: 'Delay', Rate: 'Rate', SRate: 'Step rate' };
  function fxLabel(key, effect) {
    const m = OF_TIME.exec(key); if (!m) return FX_WORD[key] ?? key.replace(/([a-z])(\d)/, '$1 $2').replace(/^CutOff/, 'Cutoff');
    const what = /^REVERSE/.test(effect) && m[1] === 'DlyR' ? 'Reverse time' : TIME_WORD[m[1]]; return `${what}${{ Sync: ' sync', Note: ' note', Hz: '' }[m[2]] ?? ' (ms)'}`;
  }
  /** Where the switch stands that makes a time or rate a note value; -1 = there is none. */
  function syncAt(rows, key) { const m = OF_TIME.exec(key); if (!m || m[2] === 'Sync') return -1; const own = rows.findIndex(([n]) => n === `${m[1]}Sync`); return own >= 0 ? own : rows.findIndex(([n]) => n === 'DlySync'); }

  function kitParams() {
    const out = [], rowsOfPad = Object.entries({ ...PAD_ROWS, ...U.padRows }).filter(has(D.PAD)), groupOf = (k) => F.GROUP_OF[k];
    /** The parameters of one side: s(d) = which. */
    const cells = (s, prefix, section, group) => {
      const at = (d) => F.sideAt(s(d)), now = (d) => F.instOf(d, s(d)), table = prefix !== 'pad.';
      return [
        ...(U.sound?.(s, prefix, section, group, table) ?? []),
        { key: `${prefix}group`, label: 'Group', group: group('Instrument'), section, offset: 0, options: F.GROUPS.flatMap((g, i) => (g.list.length ? [[i, g.name]] : [])), control: 'list', relayout: true, help: 'Another group takes its first instrument', get: (d) => groupOf(now(d)) ?? 0, set: (d, v) => { if (v !== groupOf(now(d))) F.setInst(d, s(d), F.GROUPS[v].list[0]); } },
        { key: `${prefix}inst`, label: 'Instrument', group: group('Instrument'), section, offset: 0, options: F.INSTS.map((n, i) => [i, n]), control: 'list', relayout: true, help: 'V-Edit starts afresh with an instrument of another kind', get: now, set: (d, v) => { if (v !== now(d)) F.setInst(d, s(d), Math.min(v, F.INSTS.length - 1)); }, dynamic: (d) => ({ options: F.GROUPS[groupOf(now(d)) ?? 0].list.map((i) => [i, F.INSTS[i]]) }) },
        ...rowsOfPad.filter(([, [key]]) => !table || TABLE.has(key)).map(([name, [key, label, g, h]]) => {
          const row = name === 'PadMixerMin' ? [name, 34, 1, 0, 15, 0] : rowOf(D.PAD, name), p = plain(row, prefix + key, label, group(g), section, at, help(h));
          if (key === 'min') Object.assign(p, { get: (d) => { const v = d[at(d) + 34]; return v >= 88 ? Math.round((128 - v) / 4) : 10 + Math.round((88 - v) / 8); }, set: (d, v) => { d[at(d) + 34] = minStored(v); } });
          if (key === 'fx') p.set = (d, v) => F.setFxSend(d, s(d), { level: v });
          if (key === 'dryoff') p.set = (d, v) => F.setFxSend(d, s(d), { dryOff: v });
          if (key === 'ptn' && U.patterns) Object.assign(p, { options: U.patterns(true), dynamic: (_d, ctx) => ({ options: U.patterns(true, ctx) }) });
          if (key === 'multi') { const head = (d) => F.sideAt(s(d) & ~1) + 59; p.get = (d) => d[head(d)]; p.set = (d, v) => { d[head(d)] = v; }; }
          return p;
        }),
      ];
    };
    out.push({ key: 'pad', label: 'Pad', group: 'Pad', section: 'pad', offset: F.KIT - 1, options: SIDES.map((i) => [i, F.SOUNDS[i]]), control: 'list', relayout: true, help: 'The pad this tab shows', get: sideOf, set: (d, v) => { d[F.KIT - 1] = v; } });
    out.push(...cells(sideOf, 'pad.', 'pad', (g) => g));
    // V-Edit of the pad on its tab
    const at = (d) => F.sideAt(sideOf(d));
    for (const [page, rows] of Object.entries(D.VEDIT)) {
      const shown = (d) => ({ hidden: F.pageOf(d, sideOf(d)) !== page }), key = (n) => `v.${page}.${n.toLowerCase()}`;
      if (page === 'hihat' || page === 'cymbal') out.push({ key: key('size'), label: 'Size', group: 'V-Edit', section: 'pad', offset: 0, min: 1, max: 40, format: (v) => `${v}"`, parse: (t) => parseInt(t, 10), help: 'In inches. The unit stores the distance from the instrument\'s own size', dynamic: shown,
        get: (d) => Math.max(1, Math.min(40, F.inchesOf(F.instOf(d, sideOf(d))) - Math.trunc(get(d, at(d) + 108, 2, true) / 5))), set: (d, v) => put(d, at(d) + 108, 5 * (F.inchesOf(F.instOf(d, sideOf(d))) - v), 2) });
      for (const row of rows) {
        const n = row[0].slice(PREFIX[page].length), [label, h] = VEDIT[n] ?? [n], third = /TambLvl|SizzleLvl/.test(n), fine = /^Pitch$/.test(n) && (page === 'hihat' || page === 'cymbal');
        const p = plain(third ? [row[0], row[1], 1, -3, 3, 0] : row, key(n), fine ? 'Pitch' : label, UNSEEN.test(row[0]) || fine || (page === 'hihat' && n === 'Decay') ? HIDDEN : 'V-Edit', 'pad', at, help(fine ? 'The size in steps of a fifth of an inch: minus is larger' : h));
        if (third) Object.assign(p, { get: (d) => Math.trunc(get(d, at(d) + row[1], 1, true) / 3), set: (d, v) => put(d, at(d) + row[1], 3 * v) });
        out.push({ ...p, dynamic: shown });
      }
    }
    for (const [name, [label, group, section, h]] of Object.entries({ ...KIT_ROWS, ...U.kitRows }).filter(has(D.KIT))) { const p = plain(rowOf(D.KIT, name), name.toLowerCase(), label, group, section, undefined, help(h)); if (name === 'TempoSw') p.relayout = true; if (name === 'Tempo') p.dynamic = (d) => ({ hidden: !d[14] }); out.push(p); }
    // the multi-effect
    out.push({ key: 'fx.type', label: 'Type', group: 'Multi-effect', section: 'fx', offset: F.FX_TYPE, options: D.EFFECTS.map(([n, hidden], i) => [i, hidden ? `${n} (not in the unit's list)` : n]).sort((a, b) => D.EFFECTS[a[0]][1] - D.EFFECTS[b[0]][1]), control: 'list', relayout: true, help: `Another type starts with the ${UNIT}'s own first values`, set: (d, v) => { if (d[F.FX_TYPE] !== v) F.setFxType(d, v); }, ...U.fxType });
    out.push(plain(rowOf(D.KIT, 'MFXSw'), 'fx.sw', 'Switch', 'Multi-effect', 'fx'), plain(rowOf(D.KIT, 'KitMfxLevel'), 'fx.level', 'Output level', 'Multi-effect', 'fx'));
    D.EFFECTS.forEach(([effect, , rows], t) => rows.forEach(([name, min, max, , texts, unseen], i) => {
      if (min === max) return; // the fine tuning of PITCH SHIFT: the unit allows only 0
      const sync = syncAt(rows, name), note = /Note$/.test(name), ms = /M[Ss]ec$|Ms$/.test(name);
      out.push({ ...plain([name, F.FX + 2 * i, 2, min, max, texts], `fx.${t}.${i}`, fxLabel(name, effect), unseen ? HIDDEN : 'Multi-effect', 'fx', undefined, { list: /Freq$|Splt|Damp$|HF$|[LH]pf$|HPF$/.test(name) }), ...(ms && !texts ? { format: (v) => String(v) } : {}), ...(/Sync$/.test(name) ? { relayout: true } : {}),
        dynamic: (d) => ({ hidden: d[F.FX_TYPE] !== t || (sync >= 0 && !!get(d, F.FX + 2 * sync, 2) !== note) }) });
    }));
    out.push(...masterParams('Kit', D.KIT));
    SIDES.forEach((s) => out.push(...cells(() => s, `p${s}.`, 'pads', () => F.SOUNDS[s])));
    return out;
  }

  // ---------------------------------------------------------------- a trigger bank
  const INPUTS = U.inputs ?? F.PADS.map((t, i) => [i, t]), inputOf = (d) => (INPUTS.some(([i]) => i === d[F.TRIG - 1]) ? d[F.TRIG - 1] : INPUTS[0][0]);
  const BANK_ROWS = {
    HiHatCtrlType: ['Hi-hat', 'Hi-hat', 'What plays the hi-hat'], HiHatMaxCC: ['Largest pedal CC', 'Hi-hat', '90: as other V-Drums send it'], Ride3Way: ['Ride and edge', 'Bank', 'On: the jacks RIDE and EDGE are one three-way cymbal'], XstickThre: ['Cross stick threshold', 'Bank', 'For the snare, with a pad that has a rim sensor'],
    VH13Calib: ['VH-13 offset', 'Hi-hat'], VH13NoiseCancel: ['VH-13 noise cancel', 'Hi-hat'], VH13FootSplashSens: ['VH-13 foot splash', 'Hi-hat'], VH12Calib: ['VH-12 offset', 'Hi-hat'], VH12NoiseCancel: ['VH-12 noise cancel', 'Hi-hat'], VH12FootSplashSens: ['VH-12 foot splash', 'Hi-hat'], FDFootSplashSens: ['Foot splash', 'Hi-hat', 'With a VH-11 or an FD pedal'],
  };
  const INPUT_ROWS = {
    TrigSens: ['Sensitivity', 'Basic'], TrigThreshold: ['Threshold', 'Basic', 'Softer hits than this do not sound'], Curve: ['Curve', 'Basic', 'How the volume follows the force'], RimGain: ['Rim gain', 'Rim'], RimShotAdjust: ['Rim shot adjust', 'Rim', 'For pads with a rim sensor'],
    ScanTime: ['Scan time (ms)', 'Advanced'], MaskTime: ['Mask time (ms)', 'Advanced', 'A second hit within it is left out'], RetrigCancel: ['Retrigger cancel', 'Advanced'], ExtNoiseCancel: ['External noise cancel', 'Advanced', 'For acoustic drum triggers of the RT series'], PosHead: ['Position on the head', 'Advanced', 'Where the head is hit changes the sound'], PosRim: ['Position on the rim', 'Advanced', 'Where the rim is hit changes the sound'],
  };
  function trigParams() {
    const at = (d) => F.inputAt(inputOf(d)), out = [];
    for (const [name, [label, group, h]] of Object.entries({ ...BANK_ROWS, ...U.bankRows })) {
      const p = plain(rowOf(D.BANK, name), name.toLowerCase(), label, group, 'bank', undefined, help(h)), of = { VH13: 0, VH12: 1, FDFo: 2 }[name.slice(0, 4)];
      if (of !== undefined) p.dynamic = (d) => ({ hidden: d[20] !== of });
      if (name === 'HiHatCtrlType') Object.assign(p, { relayout: true, set: (d, v) => { d[20] = v; const o = F.inputAt(6); d[o] = d[o + 1] = [16, 17, 18][v]; } }); // the unit sets the pad of the hi-hat input with it
      out.push(p);
    }
    out.push({ key: 'input', label: 'Input', group: 'Input', section: 'inputs', offset: F.TRIG - 1, options: INPUTS, control: 'list', relayout: true, help: 'The trigger input this tab shows', get: inputOf, set: (d, v) => { d[F.TRIG - 1] = v; } });
    out.push({ key: 'trig.type', label: 'Pad', group: 'Input', section: 'inputs', offset: 0, options: D.TRIG_TYPES.map(([n], i) => [i, n]), control: 'list', relayout: true, help: 'The pad connected to this input. It sets the values below as the unit does', get: (d) => F.trigTypeOf(d, inputOf(d)), dynamic: (d) => (F.trigTypeOf(d, inputOf(d)) < 0 ? { options: [[-1, 'Not one of its types'], ...D.TRIG_TYPES.map(([n], i) => [i, n])] } : {}), set: (d, v) => { if (v !== F.trigTypeOf(d, inputOf(d))) F.setTrigType(d, inputOf(d), v); } });
    for (const [name, [label, group, h]] of Object.entries(INPUT_ROWS)) out.push(plain(rowOf(D.INPUT, name), `trig.${name.toLowerCase()}`, label, group, 'inputs', at, help(h)));
    INPUTS.forEach(([i, pad]) => out.push({ ...plain(['XTalk', 24 + i, 1, 0, 80, 0], `trig.xtalk${i}`, pad, 'Crosstalk cancel', 'inputs', at, help(`How much a hit on ${pad} keeps this input quiet`)), dynamic: (d) => ({ hidden: inputOf(d) === i }) }));
    return out;
  }
  return { raw, plain, note, rowOf, help, plus, three, masterParams, COLUMNS, sideOf, kitParams, inputOf, trigParams };
}

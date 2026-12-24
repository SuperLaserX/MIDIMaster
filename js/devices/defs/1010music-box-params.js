// 1010music blackbox and nanobox Tangerine: the settings of a preset and of the unit as the editor's controls. Labels, ranges and texts are
// each unit's own (1010music-<unit>-data.js); which settings a pad mode shows: its own screen pages.
import { PARSE } from './1010music-values.js';

/** Labels that say too little beside others. */
const ALL_LABELS = { lfowave: 'LFO Waveform', lforate: 'LFO Rate', lforatebeatsync: 'LFO Rate (beats)', lfoamount: 'LFO Depth', lfobeatsync: 'LFO Beat Sync', lfokeytrig: 'LFO Trig', loopmodes: 'Loop Mode', lfodepth: 'LFO Depth', dealybeatsync: 'Beat Sync', delaypingpong: 'Ping Pong', filtquality: 'Filter Width', filtenable: 'Filter On', cutoff: 'Filter Cutoff', fx1send: 'FX1 Send (Delay)', fx2send: 'FX2 Send (Reverb)', delaymustime: 'Delay (beats)', slicemode: 'Slice Mode' };
const ALL_HELP = {
  gaindb: 'Level of the pad', dualfilcutoff: 'Below 0 a low-pass, above 0 a high-pass filter', polymode: 'How many notes of the pad sound together', polymodeslice: 'How many notes of the pad sound together',
  chokegrp: 'Pads of one group cut each other off', okegrp: 'Pads of one group cut each other off', midimode: 'Notes on this MIDI channel play this pad at their pitch', rootnote: 'The note that plays the sample at its own pitch', padnote: 'The note that plays this pad on the Global In channel. Default: 36 to 51 for pads 1 to 16',
  samtrigtype: 'Trigger: plays to the end. Gate: while held. Toggle: start and stop', actslice: 'The slice the pad plays', slicestepmode: 'Which slice comes next', beatcount: 'Length of the sample in beats', quantsize: 'A clip waits for this beat to start', samlen: 'In sample frames', samstart: 'In sample frames', loopstart: 'In sample frames', loopend: 'In sample frames',
};

/** F: boxFormat. O: { TEXTS, PAGES, DESTS, show, modes, always (names every pad shows), groups: [[group, [names]]], columns (names in the table
 *  of all pads), hidden (names no page shows), loaded(d, pad, F): what the unit sets for a file in an empty pad, fxDests(d, kind, F),
 *  settings: [[group, [names]]], labels, help, songOrder (names), song (more of their controls),
 *  hideFull: modulations no setting has room for are not shown }. */
export function boxParams(F, O) {
  const { TEXTS, PAGES, DESTS, show, modes: MODES, groups: PAD_GROUPS, hidden: HIDDEN, settings: SET_PAGES } = O, { CELLS } = F.M;
  const LABELS = { ...ALL_LABELS, ...O.labels }, HELP = { ...ALL_HELP, ...O.help }, COLUMNS = new Set(O.columns);
  const spec = (type, name) => CELLS[type].find(([n]) => n === name);
  /** The shape of a setting's control. */
  function shape(type, name) {
    const [, label, kind, , a, b] = spec(type, name);
    if (b === undefined) return { label, options: TEXTS[a].map((t, i) => [i, t]), control: 'list' };
    if (kind === 4) return { label, options: [[0, 'Off'], [1, 'On']], control: 'switch', on: true };
    if (kind === 13) return { label, min: 0, max: 0x7fffffff, control: 'number' };
    return { label, min: a, max: b, ...(a < 0 && b > 0 ? { center: 0 } : {}), ...(PARSE[kind] ? { format: (v) => show(kind, v), parse: PARSE[kind] } : {}) };
  }
  const labelOf = (type, name) => LABELS[name] ?? spec(type, name)[1];
  const base = (type, name, more) => { const s = shape(type, name), { on, ...rest } = s; return { offset: 0, ...rest, label: labelOf(type, name), ...(HELP[name] ? { help: HELP[name] } : {}), ...more, ...(on ? { get: (d) => (more.get(d) ? 1 : 0) } : {}) }; };

  // ---------------------------------------------------------------- what is chosen on the page: kept in the image, not in the file
  const SEL = { pad: 2, section: 3, zone: 4 };
  const padOf = (d) => d[SEL.pad] % F.PADS, sectionOf = (d) => d[SEL.section] & 31, zoneOf = (d) => d[SEL.zone] | (d[SEL.zone + 1] << 8);
  const pick = (d, what, v) => { d[SEL[what]] = v & 255; if (what === 'zone') d[SEL.zone + 1] = v >> 8; };

  // ---------------------------------------------------------------- WAV files of the open card: their paths as a preset names them
  let waves = [], frames = new Map();
  /** list: [{ path, frames }]; frames: the length, given to a pad that gets the file (as the unit does). */
  const setWaves = (list) => { frames = new Map(list.map((w) => [w.path, w.frames])); waves = [...frames.keys()]; };
  const waveList = () => waves;
  /** File choices with the one in use, whether it is on the open card or not. Option 0: none. */
  function fileOptions(now) { const l = waves.map((w, i) => [i + 1, w]); return [[0, 'No file'], ...(now && !waves.includes(now) ? [[waves.length + 1, now]] : []), ...l]; }
  const fileValue = (now) => (now ? (waves.includes(now) ? waves.indexOf(now) + 1 : waves.length + 1) : 0);
  const fileParam = (key, more, read, write) => ({ key, label: 'File', offset: 0, control: 'list', options: [[0, 'No file']], relayout: true, help: 'A WAV file of the open card, in the preset\'s folder (.\\) or anywhere on the card', ...more, get: (d) => fileValue(read(d)), set: (d, v) => { const now = read(d); write(d, v === 0 ? '' : v > waves.length ? now : waves[v - 1]); }, dynamic: (d) => ({ options: fileOptions(read(d)) }) });

  // ---------------------------------------------------------------- pads
  const isMulti = (d, p) => F.get(d, 'pad', p, 'multisammode') !== 0 && F.get(d, 'pad', p, 'cellmode') === 0;
  /** The page set of the unit's screen for a pad: s, c, l, g or m. */
  const modeOf = (d, p) => (isMulti(d, p) ? 'm' : 'sclg'[F.get(d, 'pad', p, 'cellmode')] ?? 's');
  const padShows = (d, p) => { const l = PAGES[modeOf(d, p)].flat(); return l.includes('lforate') && F.get(d, 'pad', p, 'lfobeatsync') ? l.map((n) => (n === 'lforate' ? 'lforatebeatsync' : n)) : l; };
  const RELAYOUT = new Set(['lfobeatsync', 'beatcount']);
  function padParams(prefix, section, pad, group = null) {
    const at = (name) => ({ get: (d) => F.get(d, 'pad', pad(d), name), set: (d, v) => F.put(d, 'pad', pad(d), name, v) });
    return [
      fileParam(`${prefix}file`, { group: group ?? 'Pad', section }, (d) => F.fileOf(d, pad(d)), (d, t) => choose(d, pad(d), t)),
      { key: `${prefix}mode`, label: 'Pad Mode', group: group ?? 'Pad', section, offset: 0, options: MODES, control: 'list', relayout: true, help: 'What the pad does with its sample', get: (d) => F.get(d, 'pad', pad(d), 'cellmode'), set: (d, v) => F.put(d, 'pad', pad(d), 'cellmode', v), dynamic: (d) => { const v = F.get(d, 'pad', pad(d), 'cellmode'); return isMulti(d, pad(d)) ? { options: [[0, 'Multisample']], readOnly: true } : v > 3 ? { options: [...MODES, [v, ['New Rec', 'New Multi'][v - 4] ?? `${v}`]] } : {}; } },
      ...PAD_GROUPS.flatMap(([g, names]) => names.filter((n) => !group || COLUMNS.has(n)).map((name) => base('sample', name, {
        key: prefix + name, group: group ?? g, section, ...at(name), ...(RELAYOUT.has(name) ? { relayout: true } : {}),
        dynamic: (d) => ({ hidden: !(O.always.includes(name) || padShows(d, pad(d)).includes(name)) }),
      }))),
    ];
  }
  /** Another file for a pad: played whole, as the unit does with a file it loads. */
  function choose(d, p, t) {
    if (t === F.fileOf(d, p)) return;
    const was = F.isSample(d, p), n = frames.get(t) ?? 0; F.setFile(d, p, t);
    if (!t) return;
    for (const [k, v] of [['samstart', 0], ['samlen', n], ['loopstart', 0], ['loopend', n]]) F.put(d, 'pad', p, k, v);
    if (!was) O.loaded(d, p, F);
  }
  // ---------------------------------------------------------------- modulations: twelve a place, three for one setting
  const SRC = [['velocity', 'VEL'], ['lfo1', 'LFO'], ['pitchbend', 'PTCH'], ['modwheel', 'MODW'], ['midivol', 'MVOL'], ['midipan', 'MPAN'], ['midicc', 'CC']];
  const FX_SRC = SRC.slice(2);
  const SLOTS = 3;
  const ALL_DESTS = [...new Set([...F.ROWS.pad, ...F.ROWS.delay, ...F.ROWS.reverb].map((r) => r.name))];
  const destLabel = (n) => labelOf(['sample', 'delay', 'reverb'].find((t) => spec(t, n)) ?? 'samtempl', n);
  function destsFor(d, kind, i) {
    if (kind === 'pad') { const l = padShows(d, i); return DESTS.filter((n) => l.includes(n)); }
    return O.fxDests(d, kind, F);
  }
  const freeSlot = (d, kind, i, dest, not) => { for (let s = 0; s < SLOTS; s++) { const m = F.findMod(d, kind, i, dest, s); if (m < 0 || m === not) return s; } return -1; };
  function modParams(prefix, group, section, kind, at) {
    const sources = kind === 'pad' ? SRC : FX_SRC;
    return Array.from({ length: F.MODS }, (_, m) => {
      const read = (d) => F.readMod(d, kind, at(d), m), edit = (d, x) => { const was = read(d); if (was) F.writeMod(d, kind, at(d), m, { ...was, ...x }); };
      const row = (key, label, more) => ({ key: `${prefix}${m}.${key}`, label: `${label} ${m + 1}`, group, section, offset: 0, ...more });
      return [
        row('src', 'Source', { options: [[0, 'none']], control: 'list', relayout: true, help: 'none removes the modulation. VEL: velocity. PTCH: pitch bend. MODW: modulation wheel. MVOL, MPAN: MIDI volume and pan (CC 7, CC 10)',
          get: (d) => { const x = read(d); return x ? F.SOURCES.indexOf(x.src) + 1 : 0; },
          set: (d, v) => { if (!v) return F.writeMod(d, kind, at(d), m, null); const src = F.SOURCES[v - 1]; if (read(d)) return edit(d, { src }); const dest = destsFor(d, kind, at(d)).find((n) => freeSlot(d, kind, at(d), n, -1) >= 0); if (dest) F.writeMod(d, kind, at(d), m, { src, dest, slot: freeSlot(d, kind, at(d), dest, -1), chan: 0, cc: 1, amount: 0 }); },
          dynamic: (d) => { const x = read(d); if (O.hideFull && !x && !destsFor(d, kind, at(d)).some((n) => freeSlot(d, kind, at(d), n, -1) >= 0)) return { hidden: true }; const l = sources.map(([n, t]) => [F.SOURCES.indexOf(n) + 1, t]); return { options: [[0, 'none'], ...l, ...(x && !sources.some(([n]) => n === x.src) ? [[F.SOURCES.indexOf(x.src) + 1, x.src]] : [])] }; } }),
        row('dest', 'Destination', { options: [[0, '']], control: 'list', relayout: true, help: 'The setting it moves: up to three modulations for one',
          get: (d) => ALL_DESTS.indexOf(read(d)?.dest), set: (d, v) => { const dest = ALL_DESTS[v], slot = freeSlot(d, kind, at(d), dest, m); if (slot >= 0) edit(d, { dest, slot }); },
          dynamic: (d) => { const x = read(d); if (!x) return { hidden: true }; const l = destsFor(d, kind, at(d)).filter((n) => n === x.dest || freeSlot(d, kind, at(d), n, m) >= 0); return { options: [...new Set([...l, x.dest])].map((n) => [ALL_DESTS.indexOf(n), l.includes(n) ? destLabel(n) : `${destLabel(n)} (not in this mode)`]) }; } }),
        row('amount', 'Amount', { min: -1000, max: 1000, center: 0, format: (v) => show(9, v), parse: PARSE[9], get: (d) => read(d)?.amount ?? 0, set: (d, v) => edit(d, { amount: v }), dynamic: (d) => ({ hidden: !read(d) }) }),
        row('chan', 'MIDI Ch', { options: Array.from({ length: 16 }, (_x, c) => [c, `Ch ${c + 1}`]), control: 'list', get: (d) => read(d)?.chan ?? 0, set: (d, v) => edit(d, { chan: v }), dynamic: (d) => ({ hidden: read(d)?.src !== 'midicc' }) }),
        row('cc', 'Controller', { min: 0, max: 119, control: 'cc', get: (d) => read(d)?.cc ?? 0, set: (d, v) => edit(d, { cc: v }), dynamic: (d) => ({ hidden: read(d)?.src !== 'midicc' }) }),
      ];
    }).flat();
  }
  const modLayout = (prefix, group) => ({ group, wide: true, rows: Array.from({ length: F.MODS }, (_, m) => ({ label: `${m + 1}`, keys: ['src', 'dest', 'amount', 'chan', 'cc'].map((k) => `${prefix}${m}.${k}`) })) });

  // ---------------------------------------------------------------- slices of the pad: positions in sample frames
  const sliceParams = () => Array.from({ length: F.SLICES }, (_, s) => ({ key: `slice${s}`, label: `Slice ${s + 1}`, group: 'Slices', section: 'slices', offset: 0, min: 0, max: 0x7fffffff, control: 'number', get: (d) => F.slices(d, padOf(d))[s] ?? 0, set: (d, v) => { const l = F.slices(d, padOf(d)); if (s < l.length) { l[s] = v; F.setSlices(d, padOf(d), l); } }, dynamic: (d) => ({ hidden: F.get(d, 'pad', padOf(d), 'cellmode') !== 2 || s >= F.slices(d, padOf(d)).length }) }));

  // ---------------------------------------------------------------- multisample zones
  const zonesOf = (d, p) => Array.from({ length: F.ZONES }, (_, i) => i).filter((i) => F.zoneOn(d, i) && F.get(d, 'zone', i, 'asssrcrow') * 4 + F.get(d, 'zone', i, 'asssrccol') === p);
  /** The zone shown: the one chosen, when it belongs to the pad. */
  const zoneNow = (d) => { const l = zonesOf(d, padOf(d)); return l.includes(zoneOf(d)) ? zoneOf(d) : l[0] ?? -1; };
  const short = (t) => t.replace(/^.*[\\/]/, '');
  function zoneParams() {
    const none = (d) => ({ hidden: zoneNow(d) < 0 });
    return [
      { key: 'zone', label: 'Zone', group: 'Multisample', section: 'multi', offset: 0, options: [[0, '']], control: 'list', relayout: true, get: zoneNow, set: (d, v) => pick(d, 'zone', v), dynamic: (d) => ({ hidden: zoneNow(d) < 0, options: zonesOf(d, padOf(d)).map((i, n) => [i, `${n + 1}: ${short(F.zoneFile(d, i))}`]) }) },
      fileParam('zone.file', { group: 'Multisample', section: 'multi' }, (d) => (zoneNow(d) < 0 ? '' : F.zoneFile(d, zoneNow(d))), (d, t) => { if (zoneNow(d) >= 0 && t) F.setZoneFile(d, zoneNow(d), t); }),
      ...['keyrangebottom', 'keyrangetop', 'rootnote', 'velrangebottom', 'velrangetop', 'velroot'].map((name) => base('asset', name, { key: `zone.${name}`, group: 'Multisample', section: 'multi', get: (d) => (zoneNow(d) < 0 ? 0 : F.get(d, 'zone', zoneNow(d), name)), set: (d, v) => { if (zoneNow(d) >= 0) F.put(d, 'zone', zoneNow(d), name, v); }, dynamic: none })),
    ].map((p) => (p.key === 'zone.file' ? { ...p, dynamic: (d) => ({ ...none(d), options: fileOptions(zoneNow(d) < 0 ? '' : F.zoneFile(d, zoneNow(d))).slice(1) }) } : p));
  }
  /** One more zone for the pad, over all notes. false: the preset has no place left. */
  function addZone(d, p) {
    const i = Array.from({ length: F.ZONES }, (_, k) => k).find((k) => !F.zoneOn(d, k)); if (i === undefined) return false;
    F.setZoneOn(d, i, true); for (const [n, v] of [['rootnote', 60], ['keyrangebottom', 1], ['keyrangetop', 127], ['velrangebottom', 0], ['velrangetop', 127], ['velroot', 64], ['asssrcrow', p >> 2], ['asssrccol', p & 3]]) F.put(d, 'zone', i, n, v);
    F.setZoneFile(d, i, F.fileOf(d, p)); F.put(d, 'pad', p, 'multisammode', 1); pick(d, 'zone', i); return true;
  }
  function removeZone(d) { const i = zoneNow(d); if (i < 0) return; F.setZoneOn(d, i, false); F.setZoneFile(d, i, ''); if (!zonesOf(d, padOf(d)).length) F.put(d, 'pad', padOf(d), 'multisammode', 0); }

  // ---------------------------------------------------------------- song and sections
  const SEQ_ITEM = [[0, 'No change'], [1, 'Off'], [2, 'Layer A'], [3, 'Layer B'], [4, 'Layer C'], [5, 'Layer D']], PAD_ITEM = [[0, 'No change'], [1, 'Off'], [2, 'On']];
  const sectionCount = (d) => Math.max(1, Math.min(F.SECTIONS, F.get(d, 'song', 0, 'sectcount')));
  const SONG = { sectcount: { label: 'Sections', relayout: true }, globtempo: { label: 'BPM' }, sectloop: { label: 'Loop' }, songmode: { label: 'Song Mode' }, ...O.song };
  function songParams() {
    const at = (type, kind, i, name, more) => base(type, name, { key: `${kind}.${name}`, get: (d) => F.get(d, kind, i(d), name), set: (d, v) => F.put(d, kind, i(d), name, v), ...more });
    return [
      ...O.songOrder.map((name) => at('song', 'song', () => 0, name, { group: 'Song', section: 'song', ...(SONG[name] ?? {}) })),
      ...(F.SECTIONS ? sectionParams(at) : []),
    ];
  }
  const sectionParams = (at) => [
      { key: 'section', label: 'Section', group: 'Section', section: 'song', offset: SEL.section, options: [[0, '1']], control: 'list', relayout: true, help: 'The section the rest of this tab shows', get: sectionOf, set: (d, v) => pick(d, 'section', v), dynamic: (d) => ({ options: Array.from({ length: Math.max(sectionCount(d), sectionOf(d) + 1) }, (_, i) => [i, `${i + 1}${F.sectionName(d, i) ? ` ${F.sectionName(d, i)}` : ''}`]) }) },
      at('section', 'section', sectionOf, 'sectionrepeats', { group: 'Section', section: 'song' }),
      ...Array.from({ length: 32 }, (_, n) => ({ key: `item${n}`, label: n < 16 ? `Seq ${n + 1}` : `Pad ${n - 15}`, group: n < 16 ? 'Sequences in the section' : 'Clips in the section', section: 'song', offset: 0, options: n < 16 ? SEQ_ITEM : PAD_ITEM, control: 'list', get: (d) => F.item(d, sectionOf(d), n), set: (d, v) => F.setItem(d, sectionOf(d), n, v), dynamic: (d) => (F.item(d, sectionOf(d), n) === 6 ? { options: [...(n < 16 ? SEQ_ITEM : PAD_ITEM), [6, 'Left alone']] } : {}) })),
  ];

  // ---------------------------------------------------------------- effects
  function fxParams() {
    const at = (type, name, more = {}) => base(type, name, { key: `${type}.${name}`, section: 'fx', group: { delay: 'FX1 Delay', reverb: 'FX2 Reverb' }[type], get: (d) => F.get(d, type, 0, name), set: (d, v) => F.put(d, type, 0, name, v), ...more });
    const beat = (d) => F.get(d, 'delay', 0, 'dealybeatsync') !== 0;
    return [
      ...['dealybeatsync', 'delaymustime', 'delay', 'feedback', 'delaypingpong', 'filtenable', 'cutoff', 'filtquality'].map((n) => at('delay', n, n === 'dealybeatsync' ? { relayout: true } : n === 'delay' ? { dynamic: (d) => ({ hidden: beat(d) }) } : n === 'delaymustime' ? { dynamic: (d) => ({ hidden: !beat(d) }) } : {})),
      ...['decay', 'predelay', 'damping'].map((n) => at('reverb', n)),
      ...(F.has('eq', 'eqbypass') ? [at('eq', 'eqbypass', { group: 'EQ', section: 'eq' }), ...[['', 1], ['2', 2], ['3', 3], ['4', 4]].flatMap(([s, b]) => ['eqenable', 'eqtype', 'eqcutoff', 'eqgain', 'eqres'].map((n) => at('eq', n + s, { group: `EQ band ${b}`, section: 'eq' })))] : []),
      ...modParams('dm', 'FX1 modulations', 'fx', 'delay', () => 0), ...modParams('rm', 'FX2 modulations', 'fx', 'reverb', () => 0),
    ];
  }

  function presetParams() {
    const chosen = { key: 'pad', label: 'Pad', group: 'Pad', section: 'pad', offset: SEL.pad, options: Array.from({ length: F.PADS }, (_, p) => [p, `Pad ${p + 1}`]), control: 'list', relayout: true, help: 'The pad shown here. Pad 1 is at the top left', get: padOf, set: (d, v) => pick(d, 'pad', v) };
    const twin = (section, group) => ({ ...chosen, key: `pad@${section}`, section, group });
    return [chosen, ...padParams('pad.', 'pad', padOf), twin('mods', 'Pad for modulations'), ...modParams('m', 'Modulations', 'mods', 'pad', padOf), twin('slices', 'Pad for slices'), ...sliceParams(), twin('multi', 'Pad for zones'), ...zoneParams(),
      ...Array.from({ length: F.PADS }, (_, p) => padParams(`p${p}.`, `pad${p}`, () => p, 'Pads')).flat(), ...songParams(), ...fxParams()];
  }
  const presetLayout = [
    { group: 'Pads' }, { group: 'Pad' }, ...PAD_GROUPS.map(([group]) => ({ group })), { group: 'Pad for modulations' }, modLayout('m', 'Modulations'), { group: 'Pad for slices' }, { group: 'Slices', wide: true }, { group: 'Pad for zones' }, { group: 'Multisample' },
    { group: 'Song' }, ...(F.SECTIONS ? [{ group: 'Section' }, { group: 'Sequences in the section', wide: true }, { group: 'Clips in the section', wide: true }] : []), { group: 'FX1 Delay' }, { group: 'FX2 Reverb' }, modLayout('dm', 'FX1 modulations'), modLayout('rm', 'FX2 modulations'), ...(F.has('eq', 'eqbypass') ? [{ group: 'EQ' }, ...[1, 2, 3, 4].map((b) => ({ group: `EQ band ${b}` }))] : []),
  ];

  // ---------------------------------------------------------------- the unit's own settings
  const SETTINGS_SHOWN = SET_PAGES.flatMap(([, l]) => l);
  const settingParams = () => SET_PAGES.flatMap(([group, l]) => l.map((name) => base('settings', name, { key: name, group, get: (d) => F.getSetting(d, name), set: (d, v) => F.putSetting(d, name, v) })));
  const settingLayout = SET_PAGES.map(([group]) => ({ group }));
  return {
    HIDDEN, show, choose,
    shape, padOf, pick, setWaves, waveList, isMulti, modeOf, padShows, FX_SRC, destLabel, destsFor, modParams, modLayout, zonesOf, zoneNow,
    addZone, removeZone, presetParams, presetLayout, SETTINGS_SHOWN, settingParams, settingLayout, sectionOf, zoneOf,
  };
}

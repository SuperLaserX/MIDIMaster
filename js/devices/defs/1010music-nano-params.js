// 1010music nanobox Lemondrop, Fireball and Razzmatazz: the settings of a preset and of the unit as the editor's controls. Labels, ranges and
// texts are each unit's own (1010music-<unit>-data.js); which settings a page shows, and which a modulation can move, follow its screen code:
// docs/devices/1010music-nanobox.md.
import * as V from './1010music-values.js';
import { MAPS, MODS, NONE, SOURCES, STEPS, BARS } from './1010music-nano-files.js';

/** As the nanoboxes write it: as the blackbox does, but semitones without the unit. */
export const show = (kind, v) => (kind === 12 ? V.show(12, v).replace(' sem', '') : V.show(kind, v));
const HELP = {
  gaindb: 'Level of the pad', wavepos: 'Which of the waves in the file is heard', grainjitter: 'Moves each grain a little in time', gainssrcwin: 'How much of the file the grains are taken from', grainsaveattack: 'Keeps the attack of the sound', graindetune: 'Spreads the pitch of the grains',
  oscphasereset: 'Each note starts the waves at the same place', midibend: 'In semitones', velamount: 'How much velocity changes the envelope\'s level', lfokeytrig: 'Each note starts the LFO again', seqkeytrig: 'Each note starts the steps again', seqquant: 'Rounds the steps to 1/12: semitones when they move the pitch',
  macroxsnap: 'Where X returns to when the finger leaves the pad', macroysnap: 'Where Y returns to when the finger leaves the pad', chokegrp: 'Pads of one group cut each other off', filtparallel: 'How the two filters are joined', stackfiltmode: 'How the two filters are joined',
  selseq: 'The pattern shown when the preset is loaded', selpad: 'The pad shown when the preset is loaded', fmmodoff: 'Pitch of the modulator, in semitones', vfxratered: 'Lowers the sample rate', vfxbitcrush: 'Lowers the number of bits', transtype: 'The click at the start of the sound', samlaycount: 'How often the file is struck', macpitchmod: '',
  midiglobchan: 'The channel the unit listens to', midircvprogchng: 'Lets program changes choose presets', macroxcc: 'The controller that moves X', macroycc: 'The controller that moves Y', liveinputamt: 'Level of the line input at the output', clockinppq: 'What an analog clock pulse is worth', enablelowpowermode: 'Lets the unit sleep when it is not used', recthresh: 'Recording starts at this level', recusethres: 'Recording waits for the level below',
  midilearn: 'Lets a controller be assigned on the unit', midiautosel: 'A note also chooses its pad on the screen', attachwavonrecord: 'A new recording becomes the file of the pad',
};
const LABELS = { velamount: 'Velocity', grainsaveattack: 'Preserve Attack', grainpanrnd: 'Pan Random', envattack: 'Attack', recusethres: 'Use Threshold', recthresh: 'Rec Threshold', ingain: 'Rec Gain', midilearn: 'MIDI Learn', midircvprogchng: 'MIDI Prog Chg', miditypeoutput: 'MIDI Out Type', attachwavonrecord: 'Rec Attach WAV', metgain: 'Metronome Level', liveinputamt: 'Line Thru', samlaycount: 'Ratchet Count', samlayspread: 'Ratchet Time', samlayrachetmode: 'Ratchet Mode', oscwavmix: 'Osc/Wave Mix', selpad: 'Selected Pad', dealybeatsync: 'Beat Sync' };
const NEVER = new Set(['wavesel', 'samstart', 'drummodeltype']); // wavesel: the place in the unit's own list of files; samstart: follows Start Pos

/** opts: { TEXTS, DESTS, sources: { cell, fx }, tabs, hidden(ctx, name), pads (names or 0), settings: [[group, [names]]], parts: [[key, label]] } */
export function nanoParams(F, opts) {
  const { M } = F, { TEXTS } = opts, PADS = F.SYNTHS, padOf = (d) => (PADS ? d[2] & 7 : 0), partOf = (d) => Math.min(d[3], opts.parts.length - 1);
  const sel = (at) => (d, v) => { d[at] = v; };
  const spec = (type, name) => M.cells[type].find(([n]) => n === name);
  const labelOf = (type, name) => LABELS[name] ?? opts.labels?.[name] ?? spec(type, name)[1];
  function shape(type, name) {
    const [, , kind, , a, b] = spec(type, name), label = labelOf(type, name);
    if (name === 'selseq') return { label, options: Array.from({ length: F.PATTERNS }, (_, i) => [i, `S${i + 1}`]), control: 'list' };
    if (name === 'selpad') return { label, options: Array.from({ length: PADS }, (_, i) => [i, `Pad ${i + 1}`]), control: 'list' };
    if (name === 'transtype') return { label, options: TEXTS[a].map((t, i) => [i, t]).slice(1), control: 'list' };
    if (name === 'actslice') return { label, min: a, max: b, control: 'number' };
    if (b === undefined) return { label, options: TEXTS[a].map((t, i) => [i, t]), control: 'list' };
    if (kind === 4) return { label, options: [[0, 'Off'], [1, 'On']], control: 'switch', on: true };
    return { label, min: a, max: b, ...(a < 0 && b > 0 ? { center: 0 } : {}), ...(V.PARSE[kind] ? { format: (v) => show(kind, v), parse: V.PARSE[kind] } : {}) };
  }
  const base = (type, name, more) => { const { on, ...rest } = shape(type, name); return { offset: 0, ...rest, ...(HELP[name] ? { help: HELP[name] } : {}), ...more, ...(on ? { get: (d) => (more.get(d) ? 1 : 0) } : {}) }; };

  // ---- what a page shows
  function visible(d, s, name) {
    if (NEVER.has(name) || opts.unshown?.includes(name) || !F.hasNow(d, s, name)) return false;
    const type = F.typeOf(d, s), v = (n) => F.get(d, s, n);
    if (F.has(s, 'lfobeatsync')) { if (name === 'lforate') return !v('lfobeatsync'); if (name === 'lforatebeatsync') return v('lfobeatsync') !== 0; }
    if (type === 'delay') { if (name === 'delay') return !v('dealybeatsync'); if (name === 'delaymustime') return v('dealybeatsync') !== 0; }
    if (name === 'filtparallel') return s.key === 'filt2';
    if (type === 'grainosc') {
      if (name === 'graindensity') return !v('grainbeatsync'); if (name === 'grainbeatrate') return v('grainbeatsync') !== 0;
      const live = v('grainliveinput') !== 0, fixed = v('grainfreezemode') === 1;
      if (name === 'grainliveinpos') return live;
      if (name === 'grainfreezepos') return !live && fixed;
      if (['samstartpercent', 'grainreadspeed', 'loopmodes'].includes(name)) return !live && !fixed;
      if (name === 'grainsaveattack') return !live;
    }
    return opts.visible?.(d, s, name) ?? true;
  }
  const dynLabel = (d, s, name) => {
    if (F.typeOf(d, s) !== 'filter') return null; const t = F.get(d, s, 'filtertype');
    return name === 'cutoff' && t >= 2 ? 'Center Freq' : name === 'res' && t >= 2 ? (t === 2 ? 'Width' : 'Q') : null;
  };
  const RELAYOUT = new Set(['lfobeatsync', 'dealybeatsync', 'grainbeatsync', 'grainliveinput', 'grainfreezemode', 'filtertype']);

  // ---- WAV files of the open card
  let waves = [], frames = new Map();
  const setWaves = (list) => { frames = new Map(list.map((w) => [w.path, w.frames])); waves = [...frames.keys()]; }, waveList = () => waves;
  const valueOf = (now) => (now ? (waves.includes(now) ? waves.indexOf(now) + 1 : waves.length + 1) : 0);
  function choose(d, s, t) { F.setFile(d, s, t); if (F.has(s, 'samstart')) { const n = frames.get(t); F.raw(d, s, 'samstart', n ? Math.floor(n * F.get(d, s, 'samstartpercent') / 1000) : 0); } }
  const fileParam = (key, at, more) => ({ key, label: opts.fileLabel ?? 'File', offset: 0, control: 'list', options: [[0, 'No file']], help: 'A WAV file of the open card', ...more,
    get: (d) => valueOf(F.fileOf(d, at(d))), set: (d, v) => { const now = F.fileOf(d, at(d)); choose(d, at(d), v === 0 ? '' : v > waves.length ? now : waves[v - 1]); },
    dynamic: (d) => { const now = F.fileOf(d, at(d)); return { options: [[0, 'No file'], ...(now && !waves.includes(now) ? [[waves.length + 1, now]] : []), ...waves.map((w, i) => [i + 1, w])], ...(more.dynamic?.(d) ?? {}) }; } });

  // ---- the settings of one place, for the pad shown or a given one
  function cellParams(key, prefix, group, section, pad = padOf, names = null, hide = null) {
    const first = F.slot(key), at = (d) => F.slot(key, pad(d));
    const l = [...(first.types.length > 1 && key !== 'model' ? [{ key: `${prefix}type`, label: 'Type', group, section, offset: 0, control: 'list', relayout: true, options: first.types.map((t, i) => [i, opts.typeNames[t]]), help: 'Another type starts with its own values', get: (d) => d[at(d).at], set: (d, v) => { if (v !== d[at(d).at]) F.setType(d, at(d), first.types[v]); } }] : []),
      ...(first.file && !names ? [fileParam(`${prefix}file`, at, { group, section })] : [])];
    for (const name of names ?? first.names) {
      if (NEVER.has(name) || opts.unshown?.includes(name) || (name === 'filtparallel' && key !== 'filt2')) continue;
      const type = first.types.find((t) => spec(t, name));
      l.push(base(type, name, { key: prefix + name, group, section, ...(RELAYOUT.has(name) ? { relayout: true } : {}), get: (d) => F.get(d, at(d), name),
        set: (d, v) => { F.put(d, at(d), name, v); if (name === 'samstartpercent') { const n = frames.get(F.fileOf(d, at(d))); if (n) F.raw(d, at(d), 'samstart', Math.floor(n * v / 1000)); } },
        dynamic: (d) => { const label = dynLabel(d, at(d), name); return { hidden: !visible(d, at(d), name) || !!hide?.includes(name), ...(label ? { label } : {}) }; } }));
    }
    return l;
  }

  // ---- modulations: twelve a place, three for one setting
  const kindOf = (s) => (s.fx ? 'fx' : 'cell');
  const destName = (d, s, n) => dynLabel(d, s, n) ?? labelOf(s.types.find((t) => spec(t, n)), n);
  /** What can be moved in a place now; an LFO's two rates are one. */
  const destsFor = (d, s) => (opts.sources[kindOf(s)] ? s.names.filter((n) => (opts.DESTS.includes(n) && n !== 'lforatebeatsync' && (visible(d, s, n) || (n === 'lforate' && visible(d, s, 'lforatebeatsync')))) || (n === 'macpitchmod')) : []);
  const slotsFor = (n) => (n === 'macpitchmod' ? 2 : 3);
  const freeSlot = (d, s, dest, not) => { for (let k = 0; k < slotsFor(dest); k++) { const m = F.findMod(d, s, dest, k); if (m < 0 || m === not) return k; } return -1; };
  const partSlot = (d) => F.slot(opts.parts[partOf(d)][0], padOf(d));
  const modRow = (m) => {
    const at = partSlot, read = (d) => F.readMod(d, at(d), m), edit = (d, x) => { const was = read(d); if (was) F.writeMod(d, at(d), m, { ...was, ...x }); };
    const row = (key, label, more) => ({ key: `m${m}.${key}`, label: `${label} ${m + 1}`, group: 'Modulations', section: 'mods', offset: 0, ...more });
    const l = [
      row('src', 'Source', { options: [[0, 'none']], control: 'list', relayout: true, help: 'none removes the modulation',
        get: (d) => { const x = read(d); return x ? SOURCES.indexOf(x.src) + 1 : 0; },
        set: (d, v) => { const s = at(d); if (!v) return F.writeMod(d, s, m, null); const src = SOURCES[v - 1]; if (read(d)) return edit(d, { src }); const dest = destsFor(d, s).find((n) => freeSlot(d, s, n, -1) >= 0); if (dest) F.writeMod(d, s, m, { src, dest, slot: freeSlot(d, s, dest, -1), chan: 0, cc: 1, amount: 0 }); },
        dynamic: (d) => { const x = read(d), l2 = (opts.sources[kindOf(at(d))] ?? []).map(([n, t]) => [SOURCES.indexOf(n) + 1, t]); return { hidden: !x && !destsFor(d, at(d)).length, options: [[0, 'none'], ...l2, ...(x && !l2.some(([v]) => v === SOURCES.indexOf(x.src) + 1) ? [[SOURCES.indexOf(x.src) + 1, x.src]] : [])] }; } }),
      row('dest', 'Destination', { options: [[0, '']], control: 'list', relayout: true, help: 'The setting it moves: up to three modulations for one',
        get: (d) => F.ALL.indexOf(read(d)?.dest), set: (d, v) => { const dest = F.ALL[v], k = freeSlot(d, at(d), dest, m); if (k >= 0) edit(d, { dest, slot: k }); },
        dynamic: (d) => { const x = read(d); if (!x) return { hidden: true }; const s = at(d), l2 = destsFor(d, s).filter((n) => n === x.dest || freeSlot(d, s, n, m) >= 0); return { options: [...new Set([...l2, x.dest])].map((n) => [F.ALL.indexOf(n), l2.includes(n) ? destName(d, s, n) : `${F.has(s, n) ? destName(d, s, n) : n} (not in use now)`]) }; } }),
      row('amount', 'Amount', { min: -1000, max: 1000, center: 0, format: (v) => show(9, v), parse: V.PARSE[9], get: (d) => read(d)?.amount ?? 0, set: (d, v) => edit(d, { amount: v }), dynamic: (d) => ({ hidden: !read(d) }) }),
    ];
    if (MIDICC) l.push(row('chan', 'MIDI Ch', { options: Array.from({ length: 16 }, (_x, c) => [c, `Ch ${c + 1}`]), control: 'list', get: (d) => read(d)?.chan ?? 0, set: (d, v) => edit(d, { chan: v }), dynamic: (d) => ({ hidden: read(d)?.src !== 'midicc' }) }),
      row('cc', 'Controller', { min: 0, max: 119, control: 'cc', get: (d) => read(d)?.cc ?? 0, set: (d, v) => edit(d, { cc: v }), dynamic: (d) => ({ hidden: read(d)?.src !== 'midicc' }) }));
    return l;
  };
  const MIDICC = opts.sources.cell.some(([n]) => n === 'midicc');
  const partParam = { key: 'part', label: 'Part', group: 'Part to modulate', section: 'mods', offset: 3, options: opts.parts.map(([, t], i) => [i, t]), control: 'list', relayout: true, help: 'The part whose modulations are shown', get: partOf, set: sel(3), dynamic: (d) => ({ options: opts.parts.map(([k, t], i) => { const n = F.mods(d, F.slot(k, padOf(d))).length; return [i, n ? `${t} (${n})` : destsFor(d, F.slot(k, padOf(d))).length ? t : `${t} (nothing to move)`]; }) }) };
  const modParams = () => [partParam, ...Array.from({ length: MODS }, (_, m) => modRow(m)).flat()];
  const modLayout = { group: 'Modulations', wide: true, rows: Array.from({ length: MODS }, (_, m) => ({ label: `${m + 1}`, keys: ['src', 'dest', 'amount', ...(MIDICC ? ['chan', 'cc'] : [])].map((k) => `m${m}.${k}`) })) };

  // ---- steps
  const stepParam = (key, group, section, i, read, write) => ({ key, label: `Step ${i + 1}`, group, section, offset: 0, min: -1000, max: 1000, center: 0, format: (v) => show(9, v), parse: V.PARSE[9], get: (d) => { const v = read(d, i); return v === NONE ? 0 : v; }, set: (d, v) => write(d, i, v) });
  const seqmodSteps = (section) => Array.from({ length: STEPS }, (_, i) => stepParam(`seq.s${i}`, 'Steps', section, i, (d, k) => F.getStep(d, F.slot('seq'), k), (d, k, v) => F.setStep(d, F.slot('seq'), k, v)));
  const patternOf = (d) => d[4] & 15;
  const patternParams = () => [
    { key: 'pattern', label: 'Pattern', group: 'Pattern', section: 'patterns', offset: 4, options: Array.from({ length: F.PATTERNS }, (_, i) => [i, `S${i + 1}`]), control: 'list', relayout: true, help: 'The pattern shown here; its notes are on the Patterns page', get: patternOf, set: sel(4) },
    ...[...F.seqIndex.keys()].map((n) => base('noteseq', n, { key: `pat.${n}`, group: 'Pattern', section: 'patterns', get: (d) => F.getSeq(d, patternOf(d), n), set: (d, v) => F.putSeq(d, patternOf(d), n, v) })),
    ...Array.from({ length: BARS }, (_, i) => stepParam(`auto.s${i}`, 'AUTO', 'patterns', i, (d, k) => F.getBar(d, patternOf(d), k), (d, k, v) => F.setBar(d, patternOf(d), k, v))),
  ];

  // ---- the MIDI map: a controller or note for a setting
  const places = opts.mapParts ?? [], canMap = (d, s, n) => visible(d, s, n);
  function mapRow(i) {
    const read = (d) => F.readMap(d, i), edit = (d, x) => { const was = read(d); if (was) F.writeMap(d, i, { ...was, ...x }); };
    const row = (key, label, more) => ({ key: `map${i}.${key}`, label, group: `MIDI map ${i + 1}`, section: 'map', offset: 0, ...more }), on = (d) => ({ hidden: !read(d) });
    const placeOf = (x) => { const s = F.slots[x.slot]; return places.findIndex((p) => p.slots.some(([k, y]) => F.slot(k, y) === s && (!p.names || p.names.includes(x.name)))); };
    const list = (d, p) => p.slots.flatMap(([k, y]) => { const s = F.slot(k, y); return s.names.filter((n) => canMap(d, s, n) && n !== 'macpitchmod').map((n) => [s.i * 1024 + F.ALL.indexOf(n), `${p.titles?.[k] ?? opts.partNames[k] ?? k} ${destName(d, s, n)}`]); });
    return [
      row('type', 'Type', { options: [[0, 'none'], [1, 'CC'], [2, 'Note']], control: 'list', relayout: true, help: 'none removes the line. CC: moves the setting from its lowest to its highest value. Note: highest while the note is held',
        get: (d) => ({ cc: 1, note: 2 }[read(d)?.msg] ?? 0),
        set: (d, v) => { if (!v) return F.writeMap(d, i, null); if (read(d)) return edit(d, { msg: v === 2 ? 'note' : 'cc' }); const [id] = list(d, places[0])[0]; F.writeMap(d, i, { msg: v === 2 ? 'note' : 'cc', chan: 0, ctrl: 1, slot: id >> 10, name: F.ALL[id & 1023] }); },
        dynamic: (d) => ({ hidden: !read(d) && i > 0 && !read(d, i - 1) && F.maps(d).length < i }) }),
      row('chan', 'MIDI Ch', { options: Array.from({ length: 16 }, (_x, c) => [c, `Ch ${c + 1}`]), control: 'list', get: (d) => read(d)?.chan ?? 0, set: (d, v) => edit(d, { chan: v }), dynamic: on }),
      row('ctrl', 'Number', { min: 0, max: 127, control: 'number', help: 'The controller or the note', get: (d) => read(d)?.ctrl ?? 0, set: (d, v) => edit(d, { ctrl: v }), dynamic: on }),
      row('place', 'Where', { options: places.map((p, k) => [k, p.label]), control: 'list', relayout: true, get: (d) => { const x = read(d); return x ? Math.max(0, placeOf(x)) : 0; }, set: (d, v) => { const l = list(d, places[v]); if (l.length) edit(d, { slot: l[0][0] >> 10, name: F.ALL[l[0][0] & 1023] }); }, dynamic: on }),
      row('what', 'Setting', { options: [[0, '']], control: 'list', get: (d) => { const x = read(d); return x ? x.slot * 1024 + F.ALL.indexOf(x.name) : 0; }, set: (d, v) => edit(d, { slot: v >> 10, name: F.ALL[v & 1023] }),
        dynamic: (d) => { const x = read(d); if (!x) return { hidden: true }; const l = list(d, places[Math.max(0, placeOf(x))]), id = x.slot * 1024 + F.ALL.indexOf(x.name); return { options: l.some(([v]) => v === id) ? l : [[id, `${x.name} (not in use now)`], ...l] }; } }),
    ];
  }
  const mapParams = () => Array.from({ length: MAPS }, (_, i) => mapRow(i)).flat();
  const mapLayout = Array.from({ length: MAPS }, (_, i) => ({ group: `MIDI map ${i + 1}` })); // a card a line: the unused ones are not shown

  // ---- the unit's settings
  const settingParams = () => opts.settings.flatMap(([group, l]) => l.map((n) => base('settings', n, { key: n, group, get: (d) => F.getSetting(d, n), set: (d, v) => F.putSetting(d, n, v) })));
  return { shape, base, visible, destsFor, destName, setWaves, waveList, choose, fileParam, cellParams, modParams, modLayout, partSlot, partOf, seqmodSteps, patternOf, patternParams, mapParams, mapLayout, settingParams, settingLayout: opts.settings.map(([group]) => ({ group })), padOf, show };
}

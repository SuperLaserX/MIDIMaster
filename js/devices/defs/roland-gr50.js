// Roland GR-50, the guitar synthesizer. The tones, timbres and rhythm setup are la()'s (roland-la-common.js); here are the GR-50's
// own parts: its patches (two tones for every string, two external branches), parts, system and patch chains. docs/devices/roland-gr50.md
//
//   03 00 00  the timbres of parts 1 and 2, 2 x 16      04 00 00  temporary tones, 14: strings 1-6 (1st, 2nd), parts 1 and 2
//   50 00 00  the patch that plays (188 bytes)          51 00 00  patches I-11 to I-88
//   52 00 00  system (19)    52 01 00  parts (3 x 8)    52 02 00  patch chains IA-IE, 5 x 25 x 2
//
// The GR-50 stores a tone number that comes over MIDI and goes on playing the tone it has. So after a change of a number the editor
// sends the tone itself: an internal one from the memory, a preset one from part 1, which loads it with a program change.
import { la, AT, TONE, TIMBRE, readText, writeText } from './roland-la-common.js';
import { D110_R, GR50_A, GR50_B, PCM1, PCM2 } from './roland-la-fw.js';
import { addrToInt } from '../../core/midi/roland.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';

const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
export const GR_AT = { temp: A('50 00 00'), patches: A('51 00 00'), system: A('52 00 00'), parts: A('52 01 00'), chain: A('52 02 00') };
export const PATCH = 188, SYSTEM = 19, PARTS_SIZE = 24, STEPS = 125, CHAIN = STEPS * 2;
const NAME_LENGTH = 16, STRINGS = [0, 1, 2, 3, 4, 5], NONE = 16;
const three = (n) => String(n).padStart(3, '0');
const list = (names, from = 0) => names.map((t, i) => [i + from, t]);
const ON_OFF = list(['OFF', 'ON']);
const slotLabel = (_b, i) => `I-${(i >> 3) + 1}${(i & 7) + 1}`;
const timbreLabel = (n) => `${n < 64 ? 'A' : 'B'}${((n & 63) >> 3) + 1}${(n & 7) + 1}`;
const stringAt = (q) => 20 + q * 20;
const toneAt = (place) => stringAt(place >> 1) + (place & 1 ? 11 : 2); // place 0-11: string 1 1st, string 1 2nd, string 2 1st ...
const branchAt = (k) => 140 + 24 * k;
export const PLACES = [...STRINGS.flatMap((q) => [`String ${q + 1}, 1st tone`, `String ${q + 1}, 2nd tone`]), 'Part 1', 'Part 2'];

function extend(K) {
  const { devOf, write, read, requestOf, block, imageOf, bankItem, make, cleanBy, blank, receiver, toneOptions, sendAll, signed, PAN, CHANNELS, target, timbreTarget, toneBase } = K;
  const three50 = { max: 100, default: 50, format: (v) => signed(v - 50), parse: (t) => Number(t) + 50 };
  const shift = { max: 48, default: 24, format: (v) => signed(v - 24), parse: (t) => Number(t) + 24 };

  // ------------------------------------------------------------ patch
  const params = [];
  const add = (o) => params.push(make({ send: (_v, ctx, d) => write(devOf(ctx), GR_AT.temp + o.offset, d.slice(o.offset, o.offset + (o.size || 1))), ...o }));
  const common = (o) => add({ section: 'common', ...o });
  common({ key: 'rtype', offset: 16, label: 'Reverb Type', group: 'Reverb', options: list(['1', '2', '3', '4', '5', '6', '7', '8']), default: 1 });
  common({ key: 'rtime', offset: 17, label: 'Reverb Time', group: 'Reverb', options: list(['1', '2', '3', '4', '5', '6', '7', '8']), default: 3 });
  common({ key: 'rlevel', offset: 18, label: 'Reverb Level', group: 'Reverb', max: 7, default: 3 });
  common({ key: 'curve', offset: 19, label: 'Velo Curve', group: 'Velocity', options: list(['1', '2', '3', '4']), default: 3, help: 'How the picking strength becomes velocity.' });
  for (const q of STRINGS) {
    const at = stringAt(q), section = `st${q + 1}`;
    add({ key: `s${q + 1}mode`, offset: at, section, label: 'Mode', group: 'String', options: list(['1st single', '2nd single', 'Dual', 'Velo Switch', 'Velo X-fade', 'Velo Mix']), relayout: true, help: 'Which of the two tones the string plays. The Velo modes select or mix them by the picking strength.' });
    add({ key: `s${q + 1}sense`, offset: at + 1, section, label: 'Mode Sense', group: 'String', options: list(['1', '2', '3', '4']), help: 'How the Velo modes follow the picking strength.', dynamic: (d) => ({ hidden: (d?.[at] ?? 0) < 3 }) });
    for (const [k, group] of [[0, '1st tone'], [1, '2nd tone']]) {
      const o = at + (k ? 11 : 2), key = `s${q + 1}t${k + 1}`;
      add({ key: `${key}tone`, offset: o, size: 2, section, label: 'Tone', group, options: toneOptions(null), default: k ? 64 : 0, get: (d) => d[o] * 64 + d[o + 1], set: (d, v) => { d[o] = v >> 6; d[o + 1] = v & 63; }, dynamic: (_d, ctx) => ({ options: toneOptions(ctx) }), send: (_v, ctx, d) => { want(2 * q + k, d); return write(devOf(ctx), GR_AT.temp + o, d.slice(o, o + 2)); } });
      add({ key: `${key}level`, offset: o + 2, section, label: 'Output Level', group, max: 100, default: 100 });
      add({ key: `${key}pan`, offset: o + 3, section, label: 'Pan', group, options: PAN, default: 7 });
      add({ key: `${key}shift`, offset: o + 4, section, label: 'Key Shift', group, ...shift });
      add({ key: `${key}fine`, offset: o + 5, section, label: 'Fine Tune', group, ...three50 });
      add({ key: `${key}chrom`, offset: o + 6, section, label: 'Chromatic SW', group, options: ON_OFF, help: 'ON: the pitch moves in semitones when you bend a string.' });
      add({ key: `${key}reverb`, offset: o + 8, section, label: 'Reverb SW', group, options: ON_OFF, default: 1 });
    }
  }
  for (const k of [0, 1]) {
    const at = branchAt(k), section = `ext${k}`, key = `e${'ab'[k]}`;
    add({ key: `${key}chan`, offset: at, section, label: 'MIDI Channel', group: 'Branch', options: CHANNELS, default: k ? NONE : 0, dynamic: (d) => (d?.[at + 1] ? { options: CHANNELS.filter(([c]) => c <= 10 || c === NONE || c === d[at]) } : {}), help: 'In Mono the strings use this channel and the five after it: select 1 to 11. Above 11 the GR-50 sends wrong messages.' });
    add({ key: `${key}mode`, offset: at + 1, section, label: 'MIDI Mode', group: 'Branch', options: list(['Poly', 'Mono']), help: 'Poly: all strings on one channel, with the program of string 1. Mono: six channels, each string with its own program.', after: (d, v) => (v && d[at] > 10 && d[at] < NONE ? 'Mono needs six channels: select MIDI Channel 1 to 11.' : null) });
    add({ key: `${key}level`, offset: at + 2, section, label: 'Output Level', group: 'Branch', max: 100, default: 100 });
    add({ key: `${key}bend`, offset: at + 3, section, label: 'Bender Range', group: 'Branch', options: [[0, 'CHR'], ...list(Array.from({ length: 64 }, (_, i) => String(i + 1)), 1)], default: 12, help: 'Set the same range on the instrument that plays. CHR: semitones only.' });
    for (const q of STRINGS) {
      const o = at + 6 + q * 3, group = `String ${q + 1}`;
      add({ key: `${key}s${q + 1}prog`, offset: o, section, label: 'Program No.', group, options: list(Array.from({ length: 128 }, (_, i) => String(i + 1))) });
      add({ key: `${key}s${q + 1}trans`, offset: o + 1, section, label: 'Transpose', group, ...shift });
      add({ key: `${key}s${q + 1}on`, offset: o + 2, section, label: 'Str Select', group, options: ON_OFF, default: 1 });
    }
  }
  const init = () => writeText(blank(PATCH, params), 0, 'Init Patch', NAME_LENGTH);
  const clean = (d) => writeText(cleanBy(params, PATCH)(d), 0, readText(d, 0, NAME_LENGTH), NAME_LENGTH);
  const name = (d) => readText(d, 0, NAME_LENGTH);

  // ------------------------------------------------------------ tones the GR-50 does not load by itself
  // has: the number of the tone each place plays; wants: the number the editor gave it. A change waits a moment, so that a list
  // turned fast loads only the last one.
  const live = { api: null, has: Array(14).fill(null), wants: Array(14).fill(null), timer: null, run: Promise.resolve(), presets: new Map() };
  const seen = (api) => { live.api = api; };
  const soon = () => { if (!live.api) return; clearTimeout(live.timer); live.timer = setTimeout(() => { settle().catch((err) => live.api.toast?.(err.message, 'error')); }, 150); live.timer?.unref?.(); };
  function want(place, d, at = toneAt(place)) { live.wants[place] = d[at] * 64 + d[at + 1]; if (live.wants[place] !== live.has[place]) soon(); }
  /** Sends every tone whose number changed; what the page shows follows. */
  function settle() {
    clearTimeout(live.timer);
    live.run = live.run.catch(() => {}).then(async () => {
      for (let p = 0; p < 14; p++) while (live.api && live.wants[p] !== null && live.wants[p] !== live.has[p]) await loadTone(live.api, p, live.wants[p]);
    });
    return live.run;
  }
  async function loadTone(api, place, n) {
    const d = await toneData(api, n);
    api.send(write(devOf(api.ctx), toneBase(place), d));
    live.has[place] = n; live.wants[place] ??= n;
    if (place === target.part && api.ctx?.loaded?.has?.('patch')) api.g?.setObjectData?.('patch', Uint8Array.from(d));
  }
  async function toneData(api, n) {
    if (n >> 6 === 3) return read(api, AT.tones + (n & 63) * 256, TONE);
    if (!live.presets.has(n)) live.presets.set(n, await presetTone(api, n));
    return live.presets.get(n);
  }
  const freeChannel = (sys, parts) => { const used = [sys[1], parts[4], parts[12], parts[20]]; return CHANNELS.map(([c]) => c).reverse().find((c) => c < NONE && !used.includes(c)); };
  /** A preset tone's bytes. Only a program change loads one, so part 1 plays it for a moment: timbre B88 is borrowed, then all is put back. */
  async function presetTone(api, n) {
    const dev = devOf(api.ctx), slot = AT.timbres + 127 * TIMBRE;
    const [sys, parts, was, part, tone] = [await read(api, GR_AT.system, 2), await read(api, GR_AT.parts, PARTS_SIZE), await read(api, slot, TIMBRE), await read(api, AT.parts, TIMBRE), await read(api, toneBase(12), TONE)];
    const c = freeChannel(sys, parts);
    api.send([...write(dev, slot, [n >> 6, n & 63, 24, 50, 12, 0, 1, 0]), ...write(dev, GR_AT.parts + 4, [c]), [0xc0 | c, 127], ...write(dev, slot, was)]);
    try { return await read(api, toneBase(12), TONE); } finally {
      api.send([...write(dev, AT.parts, part), ...write(dev, GR_AT.parts, parts.slice(0, 5)), ...write(dev, toneBase(12), tone)]);
    }
  }
  /** Tone n at a place, its number too. */
  async function selectTone(api, place, n) {
    seen(api);
    const bytes = [n >> 6, n & 63], dev = devOf(api.ctx), data = api.ctx?.data;
    const show = (key, at) => { if (data?.[key] && api.ctx.loaded?.has?.(key)) data[key].set(bytes, at); };
    if (place < 12) { api.send(write(dev, GR_AT.temp + toneAt(place), bytes)); show('gr50patch', toneAt(place)); } else { api.send(write(dev, AT.parts + (place - 12) * 16, bytes)); if (timbreTarget.part === place - 12) show('timbre', 0); }
    live.wants[place] = n;
    await loadTone(api, place, n);
  }
  const known = (place, n) => { live.has[place] = live.wants[place] = n; };
  const tonesOf = (d) => Array.from({ length: 12 }, (_, p) => d[toneAt(p)] * 64 + d[toneAt(p) + 1]);

  // ------------------------------------------------------------ patch memory
  /** Plays a stored patch. The GR-50 takes the program change on a play page only; on another page the patch itself is sent. */
  async function playPatch(api, i) {
    seen(api);
    const dev = devOf(api.ctx);
    const d = clean(await read(api, GR_AT.patches + i * PATCH, PATCH));
    const sys = await read(api, GR_AT.system, 2), parts = await read(api, GR_AT.parts, PARTS_SIZE);
    const clash = sys[1] >= NONE || [parts[4], parts[12]].includes(sys[1]);
    const c = clash ? freeChannel(sys, parts) : sys[1];
    api.send([...(clash ? write(dev, GR_AT.system + 1, [c]) : []), [0xc0 | c, i], ...(clash ? write(dev, GR_AT.system + 1, [sys[1]]) : [])]);
    const now = clean(await read(api, GR_AT.temp, PATCH));
    if (now.every((v, k) => v === d[k])) tonesOf(d).forEach((n, p) => known(p, n));
    else { api.send(write(dev, GR_AT.temp, d)); tonesOf(d).forEach((n, p) => { live.wants[p] = n; }); await settle(); }
    return d;
  }
  const patch = {
    key: 'gr50patch', page: 'Patch', icon: '▦', label: 'Patch', size: PATCH, init, params, cols: 3, autoLoad: true,
    fetch: async (api) => { seen(api); const d = clean(await read(api, GR_AT.temp, PATCH)); tonesOf(d).forEach((n, p) => known(p, n)); return d; },
    receive: receiver(() => [[GR_AT.temp, PATCH, 0]]),
    sections: [{ key: 'common', label: 'Common' }, ...STRINGS.map((q) => ({ key: `st${q + 1}`, label: `String ${q + 1}` })), { key: 'ext0', label: 'EXT branch A' }, { key: 'ext1', label: 'EXT branch B' }],
    name, setName: (d, s) => writeText(d, 0, s, NAME_LENGTH),
    nameField: { length: NAME_LENGTH, help: 'Up to 16 characters: letters, digits, signs and space', get: name, set: (d, s) => writeText(d, 0, s, NAME_LENGTH), send: (d, ctx) => write(devOf(ctx), GR_AT.temp, d.slice(0, NAME_LENGTH)) },
    note: () => 'Two tones for each string, and two branches that send the strings to other instruments over MIDI. Edit the tones on the Tone page; a patch keeps their numbers only.',
    actions: [{
      label: 'Copy a string', title: 'Give all six strings the settings of one',
      run: async (api) => {
        const r = await api.form('Copy a string', [{ key: 'q', label: 'From', type: 'select', value: '0', options: STRINGS.map((q) => ({ value: String(q), label: `String ${q + 1}` })) }], 'Copy', 'Its mode and both tones go to the other five strings. The EXT branches stay.');
        if (!r) return;
        const d = Uint8Array.from(api.data), from = d.slice(stringAt(Number(r.q)), stringAt(Number(r.q)) + 20);
        for (const q of STRINGS) d.set(from, stringAt(q));
        api.setData(d); api.send(whole(d, api.ctx)); api.refresh?.();
      },
    }],
    toCommon, fromCommon,
    sendAll: sendAll((d, ctx) => whole(d, ctx), 'Send the whole patch (not stored)'),
    toSyx: (d, ctx) => write(devOf(ctx), GR_AT.temp, clean(d)).flat(),
    fromSyx: (msgs) => { const img = imageOf(msgs); for (const at of [GR_AT.temp, ...Array.from({ length: 64 }, (_, i) => GR_AT.patches + i * PATCH)]) { const d = block(img, at, PATCH); if (d) return clean(d); } return null; },
    slots: {
      label: 'Patches', banks: [[0, 'Internal']], count: 64, slotLabel, name, recall: () => null,
      play: async (api, _b, i) => { await playPatch(api, i); },
      fetch: (api, _b, i) => playPatch(api, i),
      fetchName: async (api, _b, i) => readText(await read(api, GR_AT.patches + i * PATCH, NAME_LENGTH), 0, NAME_LENGTH),
      store: (_b, i, ctx, d) => write(devOf(ctx), GR_AT.patches + i * PATCH, clean(d)),
      writable: () => true, autoNames: [0],
      note: () => 'Store keeps the patch with the numbers of its tones. Store an edited tone on the Tone page first and select it here.',
    },
  };
  function whole(d, ctx) { const c = clean(d); for (let p = 0; p < 12; p++) want(p, c); return write(devOf(ctx), GR_AT.temp, c); }

  // ------------------------------------------------------------ parts
  const partParams = [];
  const partNames = ['Part 1', 'Part 2', 'Rhythm part'];
  for (let p = 0; p < 3; p++) {
    const at = p * 8, section = `part${p}`;
    const live8 = (from, n) => (_v, ctx, d) => write(devOf(ctx), GR_AT.parts + from, d.slice(from, from + n));
    if (p < 2) partParams.push(make({ key: `p${p}timbre`, offset: at + 1, label: 'Timbre', group: 'Part', section, options: Array.from({ length: 128 }, (_, n) => [n, timbreLabel(n)]), default: [98, 90][p], dynamic: (_d, ctx) => ({ options: Array.from({ length: 128 }, (_, n) => [n, `${timbreLabel(n)} ${ctx?.names?.timbre?.get?.(`0:${n}`) ?? ''}`.trimEnd()]) }), send: (v, ctx, d) => { wantTimbre(p, v); return live8(at, 2)(v, ctx, d); } }));
    partParams.push(make({ key: `p${p}level`, offset: at + 2, label: 'Output Level', group: 'Part', section, max: 100, default: 100, send: live8(at + 2, 1) }));
    if (p < 2) partParams.push(make({ key: `p${p}pan`, offset: at + 3, label: 'Pan', group: 'Part', section, options: PAN, default: 7, send: live8(at + 3, 1) }));
    partParams.push(make({ key: `p${p}chan`, offset: at + 4, label: 'MIDI Channel', group: 'Part', section, options: CHANNELS, default: [0, 1, 9][p], send: live8(at + 4, 1) }));
  }
  /** The timbre of a part: its seven bytes, then its tone. */
  function wantTimbre(p, i) {
    const api = live.api; if (!api) return;
    live.run = live.run.catch(() => {}).then(async () => { const d = await read(api, AT.timbres + i * TIMBRE, TIMBRE); api.send(write(devOf(api.ctx), AT.parts + p * 16, d.slice(0, 7))); await loadTimbre(api, p, i, d); });
    live.run.catch((err) => api.toast?.(err.message, 'error'));
  }
  async function loadTimbre(api, p, i, d) {
    seen(api);
    const parts = api.ctx?.loaded?.has?.('performance') ? api.ctx.data.performance : null;
    api.send(write(devOf(api.ctx), GR_AT.parts + p * 8, [0, i]));
    if (parts) { parts[p * 8] = 0; parts[p * 8 + 1] = i; }
    if (timbreTarget.part === p && api.ctx?.loaded?.has?.('timbre')) api.g?.setObjectData?.('timbre', Uint8Array.from([...d.slice(0, 7), 0]));
    const n = d[0] * 64 + d[1];
    live.wants[12 + p] = n;
    await loadTone(api, 12 + p, n);
  }
  const cleanParts = cleanBy(partParams, PARTS_SIZE);
  const partsMessages = (d, ctx) => write(devOf(ctx), GR_AT.parts, cleanParts(d));
  const partsObject = {
    key: 'performance', page: 'Parts', icon: '▤', label: 'Parts', size: PARTS_SIZE, mainlib: false, autoLoad: true, cols: 3, params: partParams,
    init: () => blank(PARTS_SIZE, partParams),
    sections: partNames.map((label, p) => ({ key: `part${p}`, label })), sectionLabel: 'Part',
    fetch: async (api) => { seen(api); return cleanParts(await read(api, GR_AT.parts, PARTS_SIZE)); },
    receive: receiver(() => [[GR_AT.parts, PARTS_SIZE, 0]]),
    note: () => 'The parts that play over MIDI beside the guitar: two with a timbre each, and the rhythm part. Kept at power off.',
    multi: {
      page: 'MIDI channels', label: 'Parts', count: 3, section: (i) => `part${i}`, partLabel: (i) => partNames[i],
      columns: [{ label: 'Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Timbre', params: ['Timbre'], role: 'patch' }, { label: 'Level', params: ['Output Level'] }, { label: 'Pan', params: ['Pan'] }],
      on: (i, d) => d[i * 8 + 4] < NONE, channels: CHANNELS.slice(0, 16),
      note: 'A program change on the channel of part 1 or 2 selects one of the 128 timbres. Patches change on the control channel (System).',
    },
    sendAll: sendAll((d, ctx) => { for (const p of [0, 1]) wantTimbre(p, cleanParts(d)[p * 8 + 1]); return partsMessages(d, ctx); }, 'Send the three parts'),
    toSyx: (d, ctx) => partsMessages(d, ctx).flat(),
    fromSyx: (msgs) => { const d = block(imageOf(msgs), GR_AT.parts, PARTS_SIZE); return d && cleanParts(d); },
  };

  // ------------------------------------------------------------ system
  const systemParams = [];
  const sys = (o) => systemParams.push(make({ section: 'common', send: (_v, ctx, d) => write(devOf(ctx), GR_AT.system + o.offset, d.slice(o.offset, o.offset + 1)), ...o }));
  const JOBS = (dir) => list(['OFF', `Patch Chain ${dir}`, 'Modulation', 'Sostenuto-S', 'Octave Up']);
  sys({ key: 'tune', offset: 0, label: 'MasterTune', group: 'System', options: list(Array.from({ length: 128 }, (_, v) => `${(433.6 + v / 10).toFixed(1)} Hz`)), default: 64, control: 'list', help: 'MIDI reaches 433.6 to 446.3 Hz. The TUNE button goes further, and such a tuning reads wrong here.' });
  sys({ key: 'control', offset: 1, label: 'Control Ch.', group: 'System', options: CHANNELS, default: NONE, help: 'Program changes 1-64 on this channel select a patch while a play page shows.' });
  sys({ key: 'display', offset: 2, label: 'Display Mode', group: 'System', options: list(['1', '2']) });
  sys({ key: 'bend', offset: 3, label: 'Bender Range', group: 'MIDI Control', options: list(['OFF', ...Array.from({ length: 24 }, (_, i) => String(i + 1))]), default: 12 });
  sys({ key: 'mod', offset: 4, label: 'Modulation', group: 'MIDI Control', options: ON_OFF, default: 1 });
  sys({ key: 'vol', offset: 5, label: 'Volume', group: 'MIDI Control', options: ON_OFF, default: 1 });
  for (const [o, group, dir, def] of [[6, 'GK-2 S1', 'Down', 1], [8, 'GK-2 S2', 'Up', 1], [10, 'FC Switch', 'Up', 3]]) {
    sys({ key: `job${o}`, offset: o, label: `Assign ${group}`, group, options: JOBS(dir), default: def });
    sys({ key: `latch${o}`, offset: o + 1, label: `${group} Mode`, group, options: list(['Unlatch', 'Latch']) });
  }
  sys({ key: 'ev5', offset: 12, label: 'Assign FC EV-5', group: 'FC EV-5', options: list(['OFF', 'Modulation', 'Volume', 'Bender Up', 'Bender Down']), default: 3 });
  for (const q of STRINGS) sys({ key: `sens${q + 1}`, offset: 13 + q, label: `String ${q + 1} Sens`, group: 'Sensitivity', options: list(['1', '2', '3', '4', '5', '6', '7', '8']), default: 4, help: 'Pick each string hard and set it with the level bar on the unit (TUNE/SENS).' });
  const cleanSystem = cleanBy(systemParams, SYSTEM);
  const systemMessages = (d, ctx) => write(devOf(ctx), GR_AT.system, cleanSystem(d));
  const systemObject = {
    key: 'system', page: 'System', icon: '⚙', label: 'System', size: SYSTEM, autoLoad: true, mainlib: false, cols: 3, params: systemParams, init: () => blank(SYSTEM, systemParams),
    fetch: async (api) => cleanSystem(await read(api, GR_AT.system, SYSTEM)), receive: receiver(() => [[GR_AT.system, SYSTEM, 0]]),
    note: 'Kept at power off. Memory protect and the exclusive unit number are only on the unit (SYSTEM).',
    actions: [{ label: 'Show a text', title: 'Show up to 32 characters on the unit\'s display', run: K.show }],
    sendAll: sendAll((d, ctx) => systemMessages(d, ctx), 'Send the system settings'), toSyx: (d, ctx) => systemMessages(d, ctx).flat(),
    fromSyx: (msgs) => { const d = block(imageOf(msgs), GR_AT.system, SYSTEM); return d && cleanSystem(d); },
  };

  // ------------------------------------------------------------ patch chains
  const chainParams = Array.from({ length: STEPS }, (_, i) => make({
    key: `c${i}`, offset: i * 2, size: 2, label: `Step ${(i % 25) + 1}`, group: ['Steps 1-9', 'Steps 10-18', 'Steps 19-25'][Math.floor((i % 25) / 9)], section: `chain${Math.floor(i / 25)}`, default: i & 63,
    options: Array.from({ length: 128 }, (_, n) => [n, `${n < 64 ? 'I' : 'C'}-${((n & 63) >> 3) + 1}${(n & 7) + 1}`]),
    get: (d) => (d[i * 2] & 1) * 64 + (d[i * 2 + 1] & 63), set: (d, v) => { d[i * 2] = v >> 6; d[i * 2 + 1] = v & 63; },
    dynamic: (_d, ctx) => ({ options: Array.from({ length: 128 }, (_, n) => [n, n < 64 ? `${slotLabel(0, n)} ${ctx?.names?.gr50patch?.get?.(`0:${n}`) ?? ''}`.trimEnd() : `C-${((n & 63) >> 3) + 1}${(n & 7) + 1} (card)`]) }),
    send: (_v, ctx, d) => write(devOf(ctx), GR_AT.chain + i * 2, d.slice(i * 2, i * 2 + 2)),
  }));
  const cleanChain = cleanBy(chainParams, CHAIN);
  const chainMessages = (d, ctx) => write(devOf(ctx), GR_AT.chain, cleanChain(d));
  const chainObject = {
    key: 'chain', page: 'Patch chains', icon: '⛓', label: 'Patch chains', size: CHAIN, mainlib: false, cols: 3, params: chainParams, init: () => blank(CHAIN, chainParams),
    sections: ['IA', 'IB', 'IC', 'ID', 'IE'].map((label, k) => ({ key: `chain${k}`, label: `Chain ${label}` })), sectionLabel: 'Chain',
    fetch: async (api) => cleanChain(await read(api, GR_AT.chain, CHAIN)), receive: receiver(() => [[GR_AT.chain, CHAIN, 0]]),
    note: 'Five chains of 25 patches, stepped through with the guitar\'s or the foot switch. A change is kept at once.',
    sendAll: sendAll((d, ctx) => chainMessages(d, ctx), 'Replaces the five chains of the GR-50'), toSyx: (d, ctx) => chainMessages(d, ctx).flat(),
    fromSyx: (msgs) => { const d = block(imageOf(msgs), GR_AT.chain, CHAIN); return d && cleanChain(d); },
  };

  // ------------------------------------------------------------ shared model: the tones of string 1, as far as it plays them
  function toCommon(d) {
    const at = stringAt(0), mode = d[at];
    const one = (k) => { const o = at + (k ? 11 : 2); return { on: true, program: { number: d[o] * 64 + d[o + 1] }, level: d[o + 2] / 100, pan: (7 - d[o + 3]) / 7, transpose: d[o + 4] - 24, fine: d[o + 5] - 50, low: 0, high: 127 }; };
    return {
      model: COMMON_MODEL, kind: 'performance', keyMode: mode < 2 ? 'single' : 'dual', parts: mode < 2 ? [one(mode)] : [one(0), one(1)],
      extra: { family: 'roland-la', model: 'roland-gr50', rom: 'd110', gr50patch: toBase64(d), match: hashBytes(d.subarray(NAME_LENGTH)) },
    };
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    const raw = c.extra?.family === 'roland-la' && c.extra.gr50patch ? fromBase64(c.extra.gr50patch) : null;
    if (raw?.length === PATCH) { r.mapped.push('Everything'); return { data: clean(raw), report: tidy(r) }; }
    const d = clean(Uint8Array.from(base || init()));
    const parts = (c.parts || []).filter((p) => p && p.on !== false && !p.rhythm);
    for (const q of STRINGS) {
      const at = stringAt(q);
      d[at] = parts.length > 1 ? 2 : 0;
      parts.slice(0, 2).forEach((p, k) => {
        const o = at + (k ? 11 : 2);
        if (p.level !== undefined) d[o + 2] = clamp(p.level * 100, 0, 100);
        if (typeof p.pan === 'number') d[o + 3] = clamp(7 - p.pan * 7, 0, 14);
        if (typeof p.transpose === 'number') d[o + 4] = clamp(24 + p.transpose, 0, 48);
        if (typeof p.fine === 'number') d[o + 5] = clamp(50 + p.fine, 0, 100);
      });
    }
    parts.slice(0, 2).forEach((_, k) => r.mapped.push(`${k ? '2nd' : '1st'} tone of every string: level, pan, tuning`));
    if (parts.length) r.approximated.push('Tones left to choose');
    if (parts.some((p) => (p.low ?? 0) > 0 || (p.high ?? 127) < 127)) r.dropped.push('Key ranges (a guitar has none)');
    if (parts.length > 2) r.dropped.push(parts.length > 3 ? `Parts 3-${parts.length}` : 'Part 3');
    if (typeof c.tempo === 'number') r.dropped.push('Tempo');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    if (Object.values(c.effects || {}).some(Boolean)) r.dropped.push('Effects');
    writeText(d, 0, String(c.name || name(d)), NAME_LENGTH);
    return { data: d, report: tidy(r) };
  }

  const within = (a, at, n) => a >= at && a < at + n;
  const AREAS = [['sys', 'System', 'system', GR_AT.system, SYSTEM], ['parts', 'Parts', 'performance', GR_AT.parts, PARTS_SIZE], ['chain', 'Patch chains', 'chain', GR_AT.chain, CHAIN]];
  return {
    live, settle, params, partParams, systemParams, chainParams, init, clean, selectTone, loadTimbre,
    toneChanged: (part, d) => want(12 + part, d, 0),
    timbreRead: (api, part, d) => { seen(api); known(12 + part, d[0] * 64 + d[1]); },
    requests: [
      requestOf('Patch memory', GR_AT.patches, 64 * PATCH), requestOf('System', GR_AT.system, SYSTEM), requestOf('Parts', GR_AT.parts, PARTS_SIZE), requestOf('Patch chains', GR_AT.chain, CHAIN),
      requestOf('Timbres of the parts', AT.parts, 32), requestOf('Patch that plays', GR_AT.temp, PATCH),
    ],
    objects(objects) {
      const at = (key) => objects.findIndex((o) => o.key === key);
      objects[at('performance')] = partsObject; objects[at('system')] = systemObject;
      objects.splice(at('patch'), 0, patch); objects.splice(at('system'), 0, chainObject);
      objects.find((o) => o.key === 'rhythm').kit.channel = (_m, g) => { const c = g.objectData?.performance?.[20] ?? 9; return c >= NONE ? null : c; };
    },
    where: (a) => (within(a, GR_AT.temp, PATCH) ? 'patch that plays' : within(a, GR_AT.patches, 64 * PATCH) ? `patch ${slotLabel(0, Math.floor((a - GR_AT.patches) / PATCH))}` : AREAS.find(([, , , at, n]) => within(a, at, n))?.[1].toLowerCase() ?? null),
    items(img, items, take, dev) {
      for (const [key, label, object, at, n] of AREAS) { const d = block(img, at, n); if (d) { items.push(bankItem(key, label, object, '', write(dev, at, d))); take(at, n); } }
      const timbres = block(img, AT.parts, 32);
      if (timbres) { items.push(bankItem('ptimbres', 'Timbres of the parts', null, '', write(dev, AT.parts, timbres))); take(AT.parts, 32); }
      const t = block(img, GR_AT.temp, PATCH);
      if (t) { items.push(bankItem('gtemp', 'Patch that plays', 'gr50patch', name(t), write(dev, GR_AT.temp, t))); take(GR_AT.temp, PATCH); }
      for (let i = 0; i < 64; i++) { const at = GR_AT.patches + i * PATCH, d = block(img, at, PATCH); if (d) { items.push(bankItem(`gp${i}`, `Patch ${slotLabel(0, i)}`, 'gr50patch', name(d), write(dev, at, d))); take(at, PATCH); } }
    },
    sim(put, _rhythm, { mem, get, tone }) {
      for (let i = 0; i < 64; i++) { const d = init(); for (const q of STRINGS) { d[stringAt(q)] = i % 6; d[toneAt(q * 2) + 1] = i; d[toneAt(q * 2 + 1) + 1] = (i * 5) & 63; } put(GR_AT.patches + i * PATCH, writeText(d, 0, `Demo Patch ${i + 1}`, NAME_LENGTH)); }
      put(GR_AT.system, systemObject.init()); put(GR_AT.parts, partsObject.init()); put(GR_AT.chain, chainObject.init());
      put(AT.parts, new Uint8Array(32)); put(GR_AT.temp, new Uint8Array(PATCH)); put(AT.tone, new Uint8Array(14 * TONE));
      simPatch({ get, put, tone }, 0); for (const p of [0, 1]) simPart({ mem, get, put, tone }, p, partsObject.init()[p * 8 + 1]);
    },
    simProgram(b, sim) {
      const c = b[0] & 15;
      if (sim.mem.get(GR_AT.system + 1) === c && b[1] < 64) simPatch(sim, b[1]);
      for (const p of [0, 1]) if (sim.mem.get(GR_AT.parts + p * 8 + 4) === c) simPart(sim, p, b[1]);
    },
  };
  function simPatch({ get, put, tone }, i) { const d = get(GR_AT.patches + i * PATCH, PATCH); put(GR_AT.temp, d); tonesOf(d).forEach((n, p) => put(AT.tone + p * TONE, tone(n >> 6, n & 63))); }
  function simPart({ mem, get, put, tone }, p, i) { const d = get(AT.timbres + i * TIMBRE, TIMBRE); mem.set(GR_AT.parts + p * 8 + 1, i); put(AT.parts + p * 16, d); put(AT.tone + (12 + p) * TONE, tone(d[0], d[1])); }
}

export default la({
  id: 'roland-gr50', model: 'GR-50', rom: 'd110', places: PLACES, rhythmFirst: true, channels: false, lcd: 32, keyRange: false,
  names: [GR50_A, GR50_B, [...D110_R, 'OFF'], []],
  waves: [...PCM1, ...PCM2].map((n, i) => `${three(i + 1)} ${n}`),
  prefer: (img) => ([...img.keys()].some((a) => a >= GR_AT.temp && a < GR_AT.chain + CHAIN) ? 1.6 : 0.7),
  unitSetup: [
    { name: 'Exclu Unit#', value: '17', where: 'SYSTEM, then PARAMETER right twice', need: 'everything this editor reads and sends.', required: true, more: '17 from the factory: device ID 10 (hex). For another number set the device ID on this page to it.' },
    { name: 'Play page', value: 'a patch name', where: 'PLAY', need: 'patches selected here to change the number on the display.' },
  ],
  toneNote: 'Every string plays its own copies of two tones, parts 1 and 2 one each. You edit the copy selected under Edit. Store keeps it as an internal tone.',
  rhythmNote: 'The rhythm sound each key of the rhythm part plays. There is one setup; changes are kept.', rhythmKept: true,
  extend,
  coverage: 'Edits the GR-50\'s patches, tones, timbres, parts, rhythm setup, patch chains and system (OS 1.14). Reads and writes the internal memory. Not covered: a memory card (panel only). Checked with its own OS in an emulator, not on hardware.',
});

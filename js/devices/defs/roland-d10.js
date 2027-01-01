// Roland D-10. The tones, timbres, parts and rhythm setup are la()'s (roland-la-common.js); here are the D-10's own parts: its
// patches (two tones over the keyboard), the stored rhythm setup, the rhythm patterns and the rhythm track
// (roland-d10-rhythm.js). docs/devices/roland-d10.md. The D-20 has them too: roland-d20.js.
//
//   03 04 00  the patch that plays (38 bytes; taken only while the D-10 plays patches, not in its multi timbral mode)
//   07 00 00  patches, 128 x 38        09 00 00  rhythm setup kept at power off (03 01 10 is the one that plays)
import { la, readText, writeText, noteName, KEY0, KEYS, RHYTHM } from './roland-la-common.js';
import { D110_A, D110_B, D110_R, PCM1, PCM2 } from './roland-la-fw.js';
import { addrToInt } from '../../core/midi/roland.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import { d10Groove, buildPattern, toNibbles, PATTERNS, PATTERN_WIRE, TRACK, patternNumber, trackMessages } from './roland-d10-rhythm.js';

const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
export const D10_AT = { temp: A('03 04 00'), patches: A('07 00 00'), rhythm: A('09 00 00'), patterns: A('0A 00 00'), track: A('0C 00 00'), effect: A('03 04 40'), effects: A('0D 00 00') };
const EFFECT = 6;
export const PATCH = 38;
const PARTS_AT = A('03 00 00'), SETUP_AT = A('03 01 10'), TONES_AT = A('04 00 00'), SYSTEM_AT = A('10 00 00');
const NAME = 21, NAME_LENGTH = 16;
const three = (n) => String(n).padStart(3, '0');
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const list = (names) => names.map((t, i) => [i, t]);
const slotLabel = (_b, i) => `I-${i < 64 ? 'A' : 'B'}${((i & 63) >> 3) + 1}${(i & 7) + 1}`;

/** dry (D-5): no reverb, no rhythm patterns or track, but a patch effect: six more bytes after the patch, at addresses of their own. */
function extend(K, id, dry) {
  const { model, devOf, write, read, requestOf, block, imageOf, bankItem, make, cleanBy, blank, receiver, toneOptions, rhythmTone, cleanRhythm, sendAll } = K;
  const params = [];
  const SIZE = PATCH + (dry ? EFFECT : 0);
  const patchAt = (i) => D10_AT.patches + i * PATCH, effectAt = (i) => D10_AT.effects + i * EFFECT;
  const writePatch = (dev, at, fx, d) => [...write(dev, at, d.slice(0, PATCH)), ...(dry ? write(dev, fx, d.slice(PATCH, SIZE)) : [])];
  const writeTemp = (ctx, d) => writePatch(devOf(ctx), D10_AT.temp, D10_AT.effect, clean(d));
  const readPatch = async (api, at, fx) => { const d = new Uint8Array(SIZE); d.set(await read(api, at, PATCH)); if (dry) d.set(await read(api, fx, EFFECT), PATCH); return clean(d); };
  const patchBlock = (img, at, fx) => { const d = block(img, at, PATCH); if (!d) return null; const out = new Uint8Array(SIZE); out.set(d); if (dry) out.set(block(img, fx, EFFECT) || init().subarray(PATCH), PATCH); return out; };
  const add = (o) => params.push(make({ section: 'common', send: (_v, ctx, d) => write(devOf(ctx), D10_AT.temp + o.offset, d.slice(o.offset, o.offset + (o.size || 1))), ...o }));
  add({ key: 'mode', offset: 0, label: 'Key Mode', group: 'Keyboard', options: list(['WHOLE', 'DUAL', 'SPLIT']), relayout: true, help: 'WHOLE: the upper tone on all keys. DUAL: both. SPLIT: the lower tone below the split point.' });
  add({ key: 'split', offset: 1, label: 'Split Point', group: 'Keyboard', options: list(Array.from({ length: 62 }, (_, v) => noteName(36 + v))), default: 24, dynamic: (d) => ({ hidden: d?.[0] !== 2 }) });
  add({ key: 'balance', offset: 19, label: 'Tone Balance', group: 'Keyboard', max: 100, default: 50, format: (v) => `${100 - v} / ${v}`, parse: (t) => Number(String(t).split('/').pop()), help: 'Lower / upper: 0 is the lower tone only, 100 the upper tone only.', dynamic: (d) => ({ hidden: d?.[0] === 0 }) });
  add({ key: 'level', offset: 20, label: 'Patch Level', group: 'Keyboard', max: 100, default: 100 });
  if (!dry) add({ key: 'rtype', offset: 16, label: 'Reverb Type', group: 'Reverb', options: list(['1', '2', '3', '4', '5', '6', '7', '8', 'OFF']), default: 3 });
  if (!dry) add({ key: 'rtime', offset: 17, label: 'Reverb Time', group: 'Reverb', max: 7, format: (v) => String(v + 1), parse: (t) => Number(t) - 1, default: 4 });
  if (!dry) add({ key: 'rlevel', offset: 18, label: 'Reverb Level', group: 'Reverb', max: 7, default: 3 });
  // the lower tone's byte comes first in every pair
  for (const [k, name] of [[1, 'Upper'], [0, 'Lower']]) {
    const hide = k ? {} : { dynamic: (d) => ({ hidden: d?.[0] === 0 }) };
    const at = 2 + 2 * k, key = name.toLowerCase();
    add({ key: `${key}Tone`, offset: at, size: 2, label: `${name} Tone`, group: name, options: toneOptions(null), get: (d) => d[at] * 64 + d[at + 1], set: (d, v) => { d[at] = v >> 6; d[at + 1] = v & 63; }, dynamic: (d, ctx) => ({ options: toneOptions(ctx), hidden: !k && d?.[0] === 0 }) });
    add({ key: `${key}Shift`, offset: 6 + k, label: `${name} Key Shift`, group: name, max: 48, default: 24, format: (v) => signed(v - 24), parse: (t) => Number(t) + 24, ...hide });
    add({ key: `${key}Fine`, offset: 8 + k, label: `${name} Fine Tune`, group: name, max: 100, default: 50, format: (v) => signed(v - 50), parse: (t) => Number(t) + 50, ...hide });
    add({ key: `${key}Bender`, offset: 10 + k, label: `${name} Bender Range`, group: name, max: 24, default: 12, ...hide });
    add({ key: `${key}Assign`, offset: 12 + k, label: `${name} Assign Mode`, group: name, options: list(['1', '2', '3', '4']), help: '1 and 2: a repeated key replaces its own note. 3 and 4: it sounds again beside it. When the partials run out, 1 and 3 favour new notes, 2 and 4 held notes.', ...hide });
    if (!dry) add({ key: `${key}Reverb`, offset: 14 + k, label: `${name} Reverb Switch`, group: name, options: list(['OFF', 'ON']), default: 1, ...hide });
  }
  if (dry) {
    const fx = (o) => add({ group: 'Patch Effect', send: (_v, ctx, d) => write(devOf(ctx), D10_AT.effect + o.offset, d.slice(PATCH + o.offset, PATCH + o.offset + 1)), ...o, offset: PATCH + o.offset });
    const only = (...modes) => ({ dynamic: (d) => ({ hidden: !modes.includes(d?.[PATCH]) }) });
    fx({ key: 'effect', offset: 0, label: 'Patch Effect Select', options: list(['OFF', 'Chord Play', 'Harmony', 'Chase', 'Arpeggio']), relayout: true, help: 'The split point divides the keyboard for Chord Play, Harmony and Arpeggio, also with Key Mode WHOLE or DUAL.' });
    fx({ key: 'rate', offset: 1, label: 'Effect Rate', max: 100, default: 50, ...only(3, 4) });
    fx({ key: 'harmony', offset: 2, label: 'Harmony Balance', max: 12, default: 12, format: (v) => String(v - 12), parse: (t) => Number(t) + 12, ...only(2) });
    fx({ key: 'chaseShift', offset: 3, label: 'Chase Shift', max: 24, default: 12, format: (v) => signed(v - 12), parse: (t) => Number(t) + 12, help: 'Semitones from one repeat to the next.', ...only(3) });
    fx({ key: 'chaseLevel', offset: 4, label: 'Chase Level', max: 100, default: 70, ...only(3) });
    fx({ key: 'arpeggio', offset: 5, label: 'Arpeggio Mode', options: list(['UP', 'DOWN', 'U&D', 'RND']), ...only(4) });
  }
  const init = () => writeText(blank(SIZE, params), NAME, 'Init Patch', NAME_LENGTH);
  const clean = (d) => writeText(cleanBy(params, SIZE)(d), NAME, readText(d, NAME, NAME_LENGTH), NAME_LENGTH);
  const name = (d) => readText(d, NAME, NAME_LENGTH);

  /** Does the unit play patches now? It takes the last letter of the patch name only then; the letter is put back. */
  async function playsPatches(api) {
    const at = D10_AT.temp + NAME + NAME_LENGTH - 1;
    const [was] = await read(api, at, 1);
    const other = was === 32 ? 45 : 32;
    api.send(write(devOf(api.ctx), at, [other]));
    const [now] = await read(api, at, 1);
    if (now === other) api.send(write(devOf(api.ctx), at, [was]));
    return now === other;
  }

  const patch = {
    key: 'd10patch', page: 'Patch', icon: '▦', label: 'Patch', size: SIZE, init, params, cols: 3,
    fetch: async (api) => {
      const d = await readPatch(api, D10_AT.temp, D10_AT.effect);
      api.ctx.d10plays = (await playsPatches(api)) ? 'patch' : 'parts';
      return d;
    },
    receive: receiver(() => [[D10_AT.temp, PATCH, 0], ...(dry ? [[D10_AT.effect, EFFECT, PATCH]] : [])]),
    name, setName: (d, s) => writeText(d, NAME, s, NAME_LENGTH),
    nameField: { length: NAME_LENGTH, help: 'Up to 16 characters: letters, digits, signs and space', get: name, set: (d, s) => writeText(d, NAME, s, NAME_LENGTH), send: (d, ctx) => write(devOf(ctx), D10_AT.temp + NAME, d.slice(NAME, NAME + NAME_LENGTH)) },
    note: (ctx) => `One or two tones over the keyboard. ${ctx?.d10plays === 'parts' ? `The ${model} is in its multi timbral mode now and takes no changes here: switch it to patches, then press Get from device.` : `The ${model} must play patches (its display shows a patch name).`} On the Tone page, part 1 is the upper tone and part 2 the lower one.`,
    toCommon, fromCommon,
    sendAll: sendAll((d, ctx) => writeTemp(ctx, d), 'Send the whole patch (not stored)'),
    toSyx: (d, ctx) => writeTemp(ctx, d).flat(),
    fromSyx: (msgs) => { const img = imageOf(msgs); for (const at of [[D10_AT.temp, D10_AT.effect], ...Array.from({ length: 128 }, (_, i) => [patchAt(i), effectAt(i)])]) { const d = patchBlock(img, ...at); if (d) return clean(d); } return null; },
    slots: {
      label: 'Patches', banks: [[0, 'Internal']], count: 128, slotLabel, name, recall: () => null,
      play: async (api, _b, i) => { api.send(writeTemp(api.ctx, await readPatch(api, patchAt(i), effectAt(i)))); },
      fetch: async (api, _b, i) => { const d = await readPatch(api, patchAt(i), effectAt(i)); api.send(writeTemp(api.ctx, d)); return d; },
      fetchName: async (api, _b, i) => readText(await read(api, D10_AT.patches + i * PATCH + NAME, NAME_LENGTH), 0, NAME_LENGTH),
      store: (_b, i, ctx, d) => writePatch(devOf(ctx), patchAt(i), effectAt(i), clean(d)),
      writable: () => true, autoNames: [0],
      note: () => 'Play and Edit send the patch as the one that plays. The number on the display does not change.',
    },
  };

  // ------------------------------------------------------------ shared model
  function toCommon(d) {
    const v = (key) => { const p = params.find((x) => x.key === key); return p.get ? p.get(d) : d[p.offset]; };
    const split = 36 + d[1], mode = d[0];
    const part = (side, level, low, high) => ({ on: true, program: { number: v(`${side}Tone`) }, level, transpose: v(`${side}Shift`) - 24, fine: v(`${side}Fine`) - 50, low, high });
    const bal = d[19] / 100, level = d[20] / 100;
    const upper = part('upper', level * (mode ? Math.min(1, 2 * bal) : 1), mode === 2 ? split : 0, 127);
    return {
      model: COMMON_MODEL, kind: 'performance', keyMode: ['single', 'dual', 'split'][mode], ...(mode === 2 ? { splitPoint: split } : {}),
      parts: mode ? [upper, part('lower', level * Math.min(1, 2 * (1 - bal)), 0, mode === 2 ? split - 1 : 127)] : [upper],
      extra: { family: 'roland-la', model: id, rom: 'd110', d10patch: toBase64(d), match: hashBytes(d.subarray(0, NAME)) },
    };
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    const raw = c.extra?.family === 'roland-la' && c.extra.d10patch ? fromBase64(c.extra.d10patch) : null;
    if (raw?.length === PATCH || raw?.length === PATCH + EFFECT) { r.mapped.push('Everything'); const d = init(); d.set(raw.subarray(0, Math.min(raw.length, SIZE))); if (raw.length > SIZE && raw[PATCH]) r.dropped.push('Patch effect'); return { data: clean(d), report: tidy(r) }; }
    const d = clean(Uint8Array.from(base || init()));
    const parts = (c.parts || []).filter((p) => p && p.on !== false && !p.rhythm);
    const [a, b] = parts;
    const apart = a && b && ((a.low ?? 0) > (b.high ?? 127) || (b.low ?? 0) > (a.high ?? 127));
    d[0] = !b ? 0 : c.keyMode === 'split' || apart ? 2 : 1;
    const [up, lo] = !b || d[0] !== 2 || (a.low ?? 0) >= (b.low ?? 0) ? [a, b] : [b, a];
    if (d[0] === 2) { const s = c.splitPoint ?? (up.low || 60); d[1] = clamp(s - 36, 0, 61); r.mapped.push('Split point'); if (s < 36 || s > 97) r.approximated.push(`Split point ${noteName(s)} → ${noteName(36 + d[1])}`); }
    for (const [k, p] of [[1, up], [0, lo]]) {
      if (!p) continue;
      if (typeof p.transpose === 'number') d[6 + k] = clamp(24 + p.transpose, 0, 48);
      if (typeof p.fine === 'number') d[8 + k] = clamp(50 + p.fine, 0, 100);
      r.mapped.push(k ? 'Upper: tuning, level' : 'Lower: tuning, level');
    }
    if (up && lo) { const u = up.level ?? 1, l = lo.level ?? 1, top = Math.max(u, l); d[20] = clamp(100 * top, 0, 100); d[19] = top ? clamp(u >= l ? 100 - 50 * (l / u) : 50 * (u / l), 0, 100) : 50; } else if (up) d[20] = clamp(100 * (up.level ?? 1), 0, 100);
    if (up) r.approximated.push('Tones left to choose');
    if (parts.length > 2) r.dropped.push(parts.length > 3 ? `Parts 3-${parts.length}` : 'Part 3');
    if (typeof c.tempo === 'number') r.dropped.push('Tempo');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    if (Object.values(c.effects || {}).some(Boolean)) r.dropped.push('Effects');
    writeText(d, NAME, String(c.name || name(d)), NAME_LENGTH);
    return { data: d, report: tidy(r) };
  }

  const rhythmSlots = {
    label: 'Kept rhythm setup', banks: [[0, 'Memory']], count: 1, slotLabel: () => 'Setup', name: () => 'Rhythm setup', names: () => ['Rhythm setup'], recall: () => null,
    fetch: async (api) => { const d = cleanRhythm(await read(api, D10_AT.rhythm, RHYTHM)); api.send(write(devOf(api.ctx), SETUP_AT, d)); return d; },
    store: (_b, _i, ctx, d) => write(devOf(ctx), D10_AT.rhythm, cleanRhythm(d)),
    writable: () => true, note: () => `The setup the ${model} starts with when it is switched on.`,
  };
  /** The keys of the rhythm setup that plays, named as its tones (the rows of the pattern grid). */
  const kit = async (api) => {
    const d = api.ctx?.loaded?.has?.('rhythm') ? api.ctx.data.rhythm : await read(api, SETUP_AT, RHYTHM);
    return Array.from({ length: KEYS }, (_, i) => [KEY0 + i, d[i * 4]]).filter(([, n]) => n !== 127).map(([note, n]) => { const label = rhythmTone(n, api.ctx).replace(/^[ir]\d\d /, ''); return { note, sound: label, pad: '', label }; });
  };
  const within = (a, at, n) => a >= at && a < at + n;

  return {
    params, init, clean, playsPatches,
    requests: [
      requestOf('Patch memory', D10_AT.patches, 128 * PATCH), requestOf('Kept rhythm setup', D10_AT.rhythm, RHYTHM),
      ...(dry ? [requestOf('Patch effects', D10_AT.effects, 128 * EFFECT), requestOf('Effect of the patch that plays', D10_AT.effect, EFFECT)]
        : [requestOf('Rhythm patterns', D10_AT.patterns, PATTERNS * PATTERN_WIRE), requestOf('Rhythm track', D10_AT.track, TRACK)]), requestOf('Patch that plays', D10_AT.temp, PATCH),
    ],
    objects(objects) {
      objects.splice(2, 0, patch);
      objects.find((o) => o.key === 'rhythm').slots = rhythmSlots;
      const parts = objects.find((o) => o.key === 'performance'), { fetch, note } = parts;
      parts.fetch = async (api) => { const d = await fetch(api); api.ctx.d10plays = (await playsPatches(api)) ? 'patch' : 'parts'; return d; };
      parts.note = (ctx) => `${note}${ctx?.d10plays === 'patch' ? ` The ${model} plays a patch now and takes no changes here: switch it to multi timbral, then press Get from device.` : ''}`;
    },
    where: (a) => (within(a, D10_AT.temp, PATCH) ? 'patch that plays' : within(a, D10_AT.patches, 128 * PATCH) ? `patch ${slotLabel(0, Math.floor((a - D10_AT.patches) / PATCH))}` : within(a, D10_AT.rhythm, RHYTHM) ? 'kept rhythm setup' : dry ? (within(a, D10_AT.effect, EFFECT) ? 'effect of the patch that plays' : within(a, D10_AT.effects, 128 * EFFECT) ? `effect of patch ${slotLabel(0, Math.floor((a - D10_AT.effects) / EFFECT))}` : null)
      : within(a, D10_AT.patterns, PATTERNS * PATTERN_WIRE) ? `rhythm pattern ${patternNumber(32 + Math.floor((a - D10_AT.patterns) / PATTERN_WIRE))}` : within(a, D10_AT.track, TRACK) ? 'rhythm track' : null),
    items(img, items, take, dev) {
      const t = patchBlock(img, D10_AT.temp, D10_AT.effect);
      if (t) { items.push(bankItem('d10temp', 'Patch that plays', 'd10patch', name(t), writePatch(dev, D10_AT.temp, D10_AT.effect, t))); take(D10_AT.temp, PATCH); if (dry) take(D10_AT.effect, EFFECT); }
      for (let i = 0; i < 128; i++) { const at = patchAt(i), d = patchBlock(img, at, effectAt(i)); if (d) { items.push(bankItem(`dp${i}`, `Patch ${slotLabel(0, i)}`, 'd10patch', name(d), writePatch(dev, at, effectAt(i), d))); take(at, PATCH); if (dry) take(effectAt(i), EFFECT); } }
      for (const [key, label, at, n] of [['rmem', 'Kept rhythm setup', D10_AT.rhythm, RHYTHM], ...(dry ? [] : [['patterns', 'Rhythm patterns', D10_AT.patterns, PATTERNS * PATTERN_WIRE], ['track', 'Rhythm track', D10_AT.track, TRACK]])]) {
        const d = block(img, at, n);
        if (d) { items.push(bankItem(key, label, null, '', key === 'track' ? trackMessages((a, x) => write(dev, a, x), at, d) : write(dev, at, d))); take(at, n); }
      }
    },
    sim(put, rhythm) {
      for (let i = 0; i < 128; i++) { const d = init(); d[0] = i % 3; d[2] = 1; d[3] = i & 63; d[5] = (i * 5) & 63; writeText(d, NAME, `Demo Patch ${i + 1}`, NAME_LENGTH); if (dry) d[PATCH] = i % 5; put(patchAt(i), d.slice(0, PATCH)); if (dry) put(effectAt(i), d.slice(PATCH)); if (!i) { put(D10_AT.temp, d.slice(0, PATCH)); if (dry) put(D10_AT.effect, d.slice(PATCH)); } }
      put(D10_AT.rhythm, rhythm);
      if (dry) return;
      const beat = [[0, 36, 96], [0, 42, 64], [12, 42, 64], [24, 38, 80], [24, 42, 64], [36, 42, 64], [48, 36, 80], [48, 42, 64], [60, 42, 64], [72, 38, 80], [72, 42, 64], [84, 42, 64]];
      for (let i = 0; i < PATTERNS; i++) put(D10_AT.patterns + i * PATTERN_WIRE, toNibbles(buildPattern({ beats: 4, events: beat.filter((_, k) => k % (1 + (i & 3)) === 0) })));
      put(D10_AT.track, [4, 0, 0, 0, 32, 33, ...Array(TRACK - 6).fill(0)]);
    },
    // the tones of the patch that plays go to parts 1 (upper) and 2 (lower)
    simApply(a, data, mem, loadPart) {
      for (const [p, off] of [[0, 4], [1, 2]]) if (a <= D10_AT.temp + off + 1 && a + data.length > D10_AT.temp + off) { mem.set(PARTS_AT + p * 16, mem.get(D10_AT.temp + off)); mem.set(PARTS_AT + p * 16 + 1, mem.get(D10_AT.temp + off + 1)); loadPart(p); }
    },
    def: dry ? {} : {
      // a dump sent back: the track's length goes on its own, as when the editor writes it (trackMessages)
      rewriteOnSend: (raw) => (raw[0] === 0xf0 && raw[1] === 0x41 && raw[3] === 0x16 && raw[4] === 0x12 && raw[5] === 0x0c && !raw[6] && !raw[7] && raw.length > 12 ? trackMessages((at, d) => write(raw[2], at, d), D10_AT.track, Array.from(raw.slice(8, -2))) : null),
      groove: d10Groove({ read, write: (ctx, at, d) => write(devOf(ctx), at, d), patternAt: D10_AT.patterns, trackAt: D10_AT.track, kit, model, unitNote: K.unitNote }),
    },
  };
}

const ownAddress = (a) => (a >= D10_AT.temp && a < TONES_AT) || (a >= D10_AT.patches && a < A('08 00 00')) || (a >= D10_AT.rhythm && a < SYSTEM_AT);

/** The D-10 and the D-20: one sound board, one SysEx map. unitNote: how the unit plays its patterns, track or song. */
export const d10Family = ({ id, model, unitNote, ...cfg }) => la({
  id, model, rom: 'd110', d10: true, channels: false, lcd: 32, keyRange: false,
  names: [D110_A, D110_B, [], D110_R],
  waves: [...PCM1, ...PCM2].map((n, i) => `${three(i + 1)} ${n}`),
  prefer: (img) => ([...img.keys()].some(ownAddress) ? 1.6 : 0.8),
  // while the unit plays patches it takes the tones of parts 1 and 2 only as the patch's upper and lower tone
  alsoTone: (part, n) => (part < 2 ? [[D10_AT.temp + (part ? 2 : 4), [n >> 6, n & 63]]] : []),
  partBusy: (part) => `The ${model} plays a patch now, so part ${part + 1} takes no tone. Edit part 1 (upper) or 2 (lower), or select the multi timbral mode on the ${model}.`,
  partsNote: ` For the multi timbral mode; not kept at power off. The MIDI channels are set on the ${model} only (MIDI, Part1 CH to PartR CH).`,
  rhythmNote: `The tone each key of the rhythm part plays now. Store keeps it: the ${model} starts with the stored setup.`,
  extend: (K) => extend({ ...K, unitNote }, id, cfg.reverb === false),
  ...cfg,
});

export default d10Family({
  id: 'roland-d10', model: 'D-10', deviceIds: ['roland-d110', 'roland-d20'],
  unitSetup: [
    { name: 'Exclu Unit#', value: '17', where: 'MIDI, then PAGE until Exclu Unit# shows', need: 'everything this editor reads and sends.', required: true, more: '17 is device ID 10 (hex). For another number set the device ID on this page to it.' },
    { name: 'ROM Play', value: 'Off', where: 'leave ROM Play', need: 'any answer: the D-10 answers nothing while it is on.', required: true },
  ],
  readHint: (at) => (at >= A('05 00 00') ? 'An old OS (1.02) takes stored sounds, patterns and tuning over MIDI but cannot send them back.' : ''),
  systemNote: 'The D-10 forgets a tuning set here when it is switched off. MIDI channels, memory protect, tempo and clock mode are only on the unit.',
  coverage: 'Edits the D-10\'s tones, timbres, patches, parts, rhythm setup, rhythm patterns, rhythm track and tuning (OS 1.06). Reads and writes the internal memory. Not covered: a memory card (panel only). Checked with its own OS in an emulator, not on hardware.',
});

// The guitar synthesizers Roland GR-30 (1996) and GR-33 (2000): one editor, two address maps. Built from their owner's manuals alone; nothing ran
// in an emulator or on hardware (docs/devices/roland-gr-30.md, roland-gr-33.md). The units: roland-gr-30.js and roland-gr-33.js.
//
//   F0 41 10 00 mm 12 aa bb cc dd <data> cs F7      DT1; RQ1 is the same with 11 and a size of four bytes. The device ID is always 10h
//   00 00 00 00 system   01 nn 00 00 user patch nn (A11-D84)   02 00 00 00 the patch that plays
//   GR-30 only: 03 nn 00 00 and 04 00 00 00, the arpeggio pattern of these patches. Here it is part of the patch, after its 80 bytes.
//
// The GR-33 answers and takes SysEx only on its page BULK LOAD, and only messages with more than two data bytes: a changed value goes with
// its neighbours. The GR-30 takes a single value at any time.

import { toast } from '../../core/ui/dom.js';
import { clampParam, readParam, writeParam } from '../../core/model/memmap.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, nearestName, paramIO, tidy } from './translate-helpers.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const DEVICE = 0x10, PATCHES = 128, STRINGS = upTo(6), ALL_STRINGS = [1, 2, 3, 4, 5, 6];
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// ------------------------------------------------------------------ parameters
export const G = {
  tone1: '1st tone', tone2: '2nd tone', mix: 'Patch', layer: 'Layer by string', trans1: '1st tone transpose by string', trans2: '2nd tone transpose by string',
  play: 'Playing', pan: 'Pan', pedals: 'Pedals', reverb: 'Reverb', chorus: 'Chorus', mfx: 'Multi-effect', arp: 'Arpeggio and harmony', harmony: 'Harmony', pattern: 'Arpeggio pattern',
  prog: 'Program change by string', cc0: 'Bank select CC 0 by string', cc32: 'Bank select CC 32 by string', midiTrans: 'MIDI transpose by string',
};
const signed = (v) => (v > 0 ? `+${v}` : String(v)), semitones = (v) => `${signed(v)} st`;
export const list = (names) => names.map((n, i) => [i, n]);
export const knob = (key, label, group, offset, min, max, more) => ({ key, label, group, offset, min, max, ...more });
export const pick = (key, label, group, offset, names, more) => ({ key, label, group, offset, options: list(names), ...more });
/** -50 to +50, stored with 64 in the middle. */
export const around = (key, label, group, offset, more) => ({ key, label, group, offset, bias: 64, min: -50, max: 50, format: signed, ...more });
export const onOff = (key, label, group, offset, more) => pick(key, label, group, offset, ['Off', 'On'], more);
/** Two bytes of 7 bits, the lower one first. */
export const wide = (offset) => ({ offset, span: 2, get: (d) => (d[offset] & 127) | ((d[offset + 1] & 127) << 7), set: (d, v) => { d[offset] = v & 127; d[offset + 1] = v >> 7; } });
export const byString = (key, group, offset, make) => STRINGS.map((i) => make(`${key}${i + 1}`, `String ${i + 1}`, group, offset + i, i));
export const transposes = (key, group, offset) => byString(key, group, offset, (k, l, g, o) => ({ key: k, label: l, group: g, offset: o, bias: 64, min: -36, max: 24, format: semitones }));
export const toneOf = (n, group, offset, tones) => ({ key: `tone${n}`, label: 'Tone', group, ...wide(offset), options: tones.map((t, i) => [i, `${i + 1} ${t}`]), control: 'list' });

const five = (name) => ALL_STRINGS.slice(0, 5).map((n) => `${name} ${n}`), sets = ['all', '1st tone', '2nd tone', '1st and 2nd tone', 'external', 'external and 1st', 'external and 2nd'];
export const LAYERS = ['Mute', '1st tone', '2nd tone', 'Both tones', 'Both, weak detune', 'Both, strong detune'];
export const WAHS = [...['Wah', 'Auto wah', 'Brightness', 'Narrow wah', 'Reverse wah', 'Reverse brightness', 'Reverse narrow wah'].flatMap(five), 'Modulation'];
export const HOLDS = [...['Damper', 'Sostenuto'].flatMap((n) => sets.map((s) => `${n}, ${s}`)), 'String'];
export const ARP_HOLDS = ['Damper', 'Sostenuto', 'Latch type A', 'Latch type B'];
const FEEL = ['Normal', 'Finger', 'Hard', 'Soft', 'Tapping', 'No dynamics', 'Envelope 1', 'Envelope 2'];
export const FEELS = [...FEEL, ...FEEL.map((n) => `${n}, accelerator`)];
export const PANS = ['1-6: string 1 left to 6 right', '6-1: string 6 left to 1 right', 'Odd strings left, even right', 'Even strings left, odd right', 'Random', 'Random, 1st tone', 'Random, 2nd tone', 'Alternate', 'Alternate, 1st tone', 'Alternate, 2nd tone'];
export const ARPEGGIOS = sets.map((s) => `Arpeggio, ${s}`), HARMONIES = sets.map((s) => `Harmony, ${s}`);
export const STYLES = ['7th down', '6th down', '5th down', '4th down', '3rd down', '2nd down', '2nd up', '3rd up', '4th up', '5th up', '6th up', '7th up', 'Diminished'];
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const KEYS = [...NOTES, ...NOTES.map((n) => `${n}m`)];
export const CHROMATICS = ['Off', 'Type 1', 'Type 2: a new note at each semitone', 'Type 3: as type 2, at the peak of each note'];
export const glides = (types) => [...types.map((t, i) => `Down ${i + 1}: ${t}`).reverse(), ...types.map((t, i) => `Up ${i + 1}: ${t}`)];
export const ccs = (from, to) => upTo(to - from + 1).map((i) => `CC ${from + i}`);
export const BENDS = ['0', '1', '2', '4', '5', '7', '12', '24'].map((n) => `${n} semitones`), CHANNELS = [...upTo(11).map((i) => `Mono ${i + 1}`), ...upTo(16).map((i) => `Poly ${i + 1}`)];
export const HELP = {
  layer: 'What this string plays', feel: 'How picking strength changes the sound. Envelope: the sound follows the level of the string',
  chromatic: 'Pitch moves in semitones instead of bending', wah: 'What pedal 1 does', glide: 'What pedal 2 does', hold: 'What pedal 3 does while the arpeggiator is off', arpHold: 'What pedal 3 does while the arpeggiator is on',
  remote: 'MIDI notes set the key', mode: 'Mono: one channel for each string, from this one up. Poly: one channel for all strings',
};
/** Pickup sensitivity of the four guitars, six strings each. */
export const senses = (offset) => upTo(4).flatMap((g) => byString(`sens${g + 1}_`, `Pickup sensitivity, guitar ${g + 1}`, offset + 6 * g, (k, l, gr, o) => knob(k, l, gr, o, 0, 7, { format: (v) => String(v + 1) })));

// ------------------------------------------------------------------ places and messages
export const placeLabel = (i, preset = false) => `${'ABCDEFGH'[(preset ? 4 : 0) + (i >> 5)]}${((i >> 2) & 7) + 1}${(i & 3) + 1}`;
const digits = (n) => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127];
const AREA = 1 << 21, SLOT = 1 << 14;

/** cfg.blocks: [[area of the user patches, area of the patch that plays, size]] in the order of the patch data. */
export function messages(cfg) {
  const size = cfg.blocks.reduce((s, b) => s + b[2], 0), starts = cfg.blocks.map((_, i) => cfg.blocks.slice(0, i).reduce((s, b) => s + b[2], 0));
  const build = (cmd, at, rest) => { const body = [...digits(at), ...rest]; return [0xf0, 0x41, DEVICE, 0, cfg.model, cmd, ...body, (128 - (body.reduce((s, x) => s + x, 0) & 127)) & 127, 0xf7]; };
  const dt1 = (at, data) => build(0x12, at, Array.from(data)), rq1 = (at, n) => build(0x11, at, digits(n));
  const isOwn = (m) => m?.[0] === 0xf0 && m[1] === 0x41 && m[3] === 0 && m[4] === cfg.model, isRequest = (m) => isOwn(m) && m[5] === 0x11;
  function parse(m) {
    const n = m?.length ?? 0; if (n < 13 || !isOwn(m) || m[5] !== 0x12 || m[n - 1] !== 0xf7) return null;
    let sum = 0; for (let i = 6; i < n - 1; i++) { if (m[i] > 127) return null; sum += m[i]; } if (sum & 127) return null;
    return { at: m[6] * AREA + m[7] * SLOT + (m[8] << 7) + m[9], data: Uint8Array.from(Array.from(m).slice(10, n - 2)) };
  }
  /** Every value in its range; bytes without a function are 0. */
  const legal = (d, init, params) => { const c = init(), s = Uint8Array.from(c, (x, i) => d?.[i] ?? x); for (const p of params) writeParam(c, p, clampParam(p, readParam(s, p))); if (cfg.nameField && params === cfg.params) for (const i of upTo(cfg.nameField.length)) c[i] = s[i] > 31 && s[i] < 128 ? s[i] : 32; return cfg.settle && params === cfg.params ? cfg.settle(c) : c; };
  const legalPatch = (d) => legal(d, cfg.initPatch, cfg.params), legalSystem = (d) => legal(d, cfg.initSystem, cfg.systemParams);
  /** Block b of a patch in its data: a user patch, or (n null) the patch that plays. */
  const place = (n, b) => (n === null ? cfg.blocks[b][1] * AREA : cfg.blocks[b][0] * AREA + n * SLOT);
  const patchMessages = (d, n = null) => { const c = legalPatch(d); return cfg.blocks.map((b, i) => dt1(place(n, i), c.slice(starts[i], starts[i] + b[2]))); };
  const systemMessages = (d) => [dt1(0, legalSystem(d))];
  const requests = (n) => cfg.blocks.map((b, i) => [place(n, i), b[2]]);
  /** The message for data[from] to data[from + length - 1] of the patch that plays or of the system. */
  function change(base, d, from, length, end) {
    let a = from, z = from + length;
    if (cfg.least) { z = Math.max(z, a + cfg.least); if (z > end) { z = end; a = Math.min(a, end - cfg.least); } while (cfg.inside?.(base, a)) a--; while (z < end && cfg.inside?.(base, z)) z++; }
    return [dt1(base + a, d.slice(a, z))];
  }
  const patchChange = (d, from, length) => { const b = starts.findLastIndex((s) => from >= s), part = legalPatch(d).slice(starts[b], starts[b] + cfg.blocks[b][2]); return change(place(null, b), part, from - starts[b], length, part.length); };
  const systemChange = (d, from, length) => change(0, legalSystem(d), from, length, cfg.systemSize);
  /** The patches (128: the one that plays) and the system in a list of messages; `rest`: messages that are no whole part of them. */
  function collect(msgs) {
    const c = { patches: new Map(), system: null, rest: 0 }, parts = new Map();
    for (const raw of msgs || []) {
      const m = parse(raw); if (!m) { c.rest++; continue; }
      if (m.at === 0 && m.data.length === cfg.systemSize) { c.system = legalSystem(m.data); continue; }
      const area = Math.floor(m.at / AREA), n = (m.at % AREA) >> 14, b = cfg.blocks.findIndex((x) => x[0] === area || x[1] === area);
      if (b < 0 || m.at % SLOT || m.data.length !== cfg.blocks[b][2] || (area === cfg.blocks[b][1] && n)) { c.rest++; continue; }
      const key = area === cfg.blocks[b][1] ? PATCHES : n; if (!parts.has(key)) parts.set(key, []); parts.get(key)[b] = m.data;
    }
    for (const [key, p] of [...parts].sort((x, y) => x[0] - y[0])) {
      if (!p[0]) { c.rest += p.filter(Boolean).length; continue; }
      const d = cfg.initPatch(); p.forEach((x, b) => x && d.set(x, starts[b])); c.patches.set(key, legalPatch(d));
    }
    return c;
  }
  return { size, dt1, rq1, isOwn, isRequest, parse, legalPatch, legalSystem, patchMessages, systemMessages, requests, patchChange, systemChange, collect };
}

// ------------------------------------------------------------------ translators
const FAMILY = 'roland-gr3x';
/** Settings that mean the same on both units: their key and the text of their value. */
const shared = (p) => !['tone1', 'tone2'].includes(p.key) && !/^(reverb|delay|mfx|cho|arp(Rhythm|Duration|Pattern|Steps)|s\d)/.test(p.key);
const textOf = (p, d) => { const v = readParam(d, p); return p.options ? p.options.find(([x]) => x === v)?.[1] : v; };
const REVERBS = [['pan', 'Pan delay'], ['delay', 'Delay'], ['hall', 'Hall'], ['room', 'Room']];

export function translators(cfg, M) {
  const by = (key) => cfg.params.find((p) => p.key === key), roles = (i) => cfg.groups.findLast(([from]) => i + 1 >= from)?.[1];
  const played = (d, n) => STRINGS.some((i) => { const v = readParam(d, by(`layer${i + 1}`)); return v >= 3 || v === n; });
  return {
    toCommon(raw) {
      const d = M.legalPatch(raw), io = paramIO(cfg.params), fx = cfg.effects.read(d, io), balance = io.get(d, 'balance') / 50;
      const parts = [1, 2].map((n) => {
        const tone = io.get(d, `tone${n}`), t = STRINGS.map((i) => io.get(d, `trans${n}_${i + 1}`));
        return { on: played(d, n), program: tone, name: cfg.tones[tone], role: roles(tone), drum: roles(tone) === 'Drums', level: Math.min(1, n === 1 ? 1 - balance : 1 + balance), pan: 0, transpose: t[0], fine: 0 };
      });
      return {
        model: COMMON_MODEL, kind: 'performance', name: cfg.name(d), keyMode: 'layer', parts, effects: fx,
        extra: { family: FAMILY, model: cfg.id, patch: toBase64(d), match: hashBytes([...d]), same: Object.fromEntries(cfg.params.filter((p) => shared(p) && !p.dynamic?.(d)?.hidden).map((p) => [p.key, textOf(p, d)])) },
      };
    },
    fromCommon(c) {
      const r = emptyReport(), x = c?.extra?.family === FAMILY ? c.extra : null;
      if (x?.model === cfg.id && x.patch) { const data = fromBase64(x.patch); if (data.length === M.size) { r.mapped.push('every setting'); return { data: M.legalPatch(data), report: r }; } }
      const d = cfg.initPatch(), io = paramIO(cfg.params, r), parts = (c?.parts || []).filter((p) => p && (x || p.on !== false));
      if (c?.name) cfg.setName?.(d, c.name);
      [1, 2].forEach((n) => {
        const p = parts[n - 1], name = p?.name || (n === 1 ? c?.name : null); if (!p && n === 2) return; const at = name ? nearestName(name, cfg.tones) : -1;
        if (at >= 0) { io.set(d, `tone${n}`, at); (cfg.tones[at].toLowerCase() === name.toLowerCase() ? r.mapped : r.approximated).push(`${n === 1 ? '1st' : '2nd'} tone: ${cfg.tones[at]}`); } else r.dropped.push(`The sound ${name || n}: the unit has no tone with a name near it`);
        if (num(p?.transpose)) for (const i of ALL_STRINGS) io.set(d, `trans${n}_${i}`, p.transpose, 'Transpose');
      });
      const same = { ...x?.same }; for (const p of cfg.params) if (p.like && !(p.key in same) && p.like in same) same[p.key] = same[p.like];
      if (x) for (const [key, text] of Object.entries(same)) {
        const p = by(key), v = !p ? undefined : p.options ? p.options.find(([, t]) => t === text)?.[0] : num(text) ? text : undefined;
        if (v === undefined) { if (p) r.approximated.push(`${p.label}: this unit has no "${text}"`); continue; } writeParam(d, p, v); r.mapped.push(p.group);
      }
      else {
        const [a, b] = parts.map((p) => (num(p.level) ? p.level : 1)); for (const i of ALL_STRINGS) io.set(d, `layer${i}`, parts.length > 1 ? 3 : 1);
        if (parts.length > 1 && a !== b) io.set(d, 'balance', 50 * (a < b ? 1 - a / b : b / a - 1), 'Balance'); if (parts.length > 2) r.dropped.push(`${parts.length - 2} part(s): a patch holds two tones`);
        r.dropped.push('The sound itself: the unit plays only its own tones');
      }
      cfg.effects.write(d, io, c?.effects ?? {}, r);
      return { data: M.legalPatch(d), report: tidy(r) };
    },
  };
}
/** Which of the unit's reverbs a type name means: 'pan', 'delay', 'hall' or 'room'. */
export const reverbKind = (type) => { const t = String(type ?? '').toLowerCase(); return REVERBS.find(([k]) => (k === 'pan' ? /pan.*delay/ : new RegExp(k)).test(t))?.[0] ?? 'hall'; };

// ------------------------------------------------------------------ the editor
/** The definition of a unit. cfg: its map (messages), params, systemParams, sections, texts (open, ready, write) and identity. */
export function guitarSynth(cfg) {
  const M = messages(cfg), T = translators(cfg, M), ch = (ctx) => (ctx?.channel ?? 0) & 15, gate = cfg.gate;
  const needs = gate ? ` The unit must show ${gate}.` : '';
  async function ask(api, at, size) {
    try { return await api.request(M.rq1(at, size), (raw) => { const m = M.parse(raw); return m?.at === at && m.data.length === size; }, (raw) => M.parse(raw).data); } catch (e) {
      if (!gate || e?.cancelled || !/^No reply/.test(e?.message ?? '')) throw e; throw new Error(`The unit did not answer. It must show ${gate}: ${cfg.open}.`);
    }
  }
  const read = async (api, n) => { const d = []; for (const [at, size] of M.requests(n)) d.push(...await ask(api, at, size)); return M.legalPatch(d); };
  const recall = (bank, i, ctx) => [[0xb0 | ch(ctx), 0, Number(bank)], [0xc0 | ch(ctx), i]];
  const common = { fetchOnOpen: !gate, ...(gate ? { readNeedsButton: `show ${gate} on the unit` } : {}) };

  const patch = {
    key: 'patch', page: 'Patch', icon: '♪', label: 'Patch', size: M.size, init: cfg.initPatch, params: cfg.params, cols: 3, sections: cfg.sections, layout: cfg.layout.map((group) => ({ group })), groupInfo: cfg.groupInfo, ...common,
    name: cfg.name, setName: cfg.setName, nameField: cfg.nameField && { ...cfg.nameField, send: (d) => M.patchChange(d, 0, cfg.nameField.length) }, ...(gate ? { warning: () => `The unit takes data only while it shows ${gate}. To play again, press [PLAY] on the unit.` } : {}), note: cfg.note,
    fetch: (api) => read(api, null),
    sendParam: (p, _v, d, _ctx, from) => M.patchChange(p.fresh && !from ? p.fresh(Uint8Array.from(d)) : d, p.offset, p.sent ?? p.span ?? 1),
    sendAll: { label: 'Send', title: `To the patch that plays. It is not stored.${needs}`, memory: false, build: (d) => M.patchMessages(d) },
    actions: [{ label: 'Init', title: cfg.initTitle, run: async (api) => api.setData(cfg.initPatch()) }],
    toSyx: (d) => M.patchMessages(d), fromSyx: (msgs) => [...M.collect(msgs).patches.values()][0] ?? null,
    slots: {
      label: 'Patches', banks: [[0, 'User A-D'], [1, 'Preset E-H']], count: PATCHES, slotLabel: (b, i) => placeLabel(i, Number(b) === 1), name: cfg.name, writable: (b) => Number(b) === 0, scannable: (b) => Number(b) === 0,
      names: (b) => (Number(b) ? cfg.presets : null), namesOnOpen: false, recall,
      fetch: async (api, b, i) => { if (!Number(b)) return read(api, i); if (gate) throw new Error('The unit sends only its user patches.'); await api.send(recall(1, i, api.ctx)); await new Promise((ok) => { setTimeout(ok, 150); }); return read(api, null); },
      store: (_b, i, _ctx, d) => M.patchMessages(d, i),
      storeQuestion: (_b, i, ctx) => { const was = ctx?.names?.patch?.get?.(`0:${i}`); return `Replace patch ${placeLabel(i)}${was ? ` (${was.trim()})` : ''} on the unit?${needs} After a single patch, also write it on the unit: ${cfg.write}.`; },
      note: (b) => (Number(b) ? (gate ? 'The presets can only be selected.' : 'Reading a preset selects it on the unit.') : gate ? `Reading and storing need ${gate} on the unit.` : null),
    },
    generator: cfg.generator, toCommon: T.toCommon, fromCommon: T.fromCommon,
  };
  const system = {
    key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, size: cfg.systemSize, init: cfg.initSystem, params: cfg.systemParams, cols: 3, layout: cfg.systemLayout.map((group) => ({ group })), ...common,
    fetch: async (api) => M.legalSystem(await ask(api, 0, cfg.systemSize)),
    sendParam: (p, _v, d) => M.systemChange(d, p.offset, p.span ?? 1),
    sendAll: { label: 'Send (writes the system)', memory: true, question: () => `Replace the system settings on the unit?${needs}`, build: (d) => M.systemMessages(d) },
    toSyx: (d) => M.systemMessages(d), fromSyx: (msgs) => M.collect(msgs).system,
  };

  // the demo unit: always ready for data
  function simulate() {
    const unit = { patches: cfg.demo(), system: cfg.initSystem(), bank: 0 }; unit.now = Uint8Array.from(unit.patches[0]);
    const mem = (at) => { const area = Math.floor(at / AREA), n = (at % AREA) >> 14, off = at % SLOT, b = cfg.blocks.findIndex((x) => x[0] === area || x[1] === area); if (at < AREA) return [unit.system, at, cfg.systemSize]; return b < 0 ? null : [area === cfg.blocks[b][1] ? unit.now : unit.patches[n], cfg.blocks.slice(0, b).reduce((s, x) => s + x[2], 0) + off, cfg.blocks[b][2] - off]; };
    unit.dump = () => [...M.systemMessages(unit.system), ...unit.patches.flatMap((d, i) => M.patchMessages(d, i))];
    unit.handle = (raw) => {
      const m = Array.from(raw), kind = m[0] & 0xf0;
      if (kind === 0xb0 && m[1] === 0) { unit.bank = m[2] ? 1 : 0; return []; } if (kind === 0xc0) { unit.now = Uint8Array.from(unit.patches[m[1]]); return []; }
      if (m[1] === 0x7e && m[3] === 6 && m[4] === 1) return cfg.identity ? [cfg.identity] : [];
      if (M.isRequest(m)) { const v = (o) => m[o] * AREA + m[o + 1] * SLOT + (m[o + 2] << 7) + m[o + 3], p = mem(v(6)); return p ? [M.dt1(v(6), p[0].slice(p[1], p[1] + Math.min(v(10), p[2])))] : []; }
      const p = M.parse(m); if (!p) return null; if (cfg.least && p.data.length < cfg.least) return []; const to = mem(p.at); if (to) to[0].set(p.data.slice(0, to[2]), to[1]); return [];
    };
    return unit;
  }

  const inWords = (c) => { const own = [...c.patches.keys()].filter((n) => n < PATCHES); return [own.length ? (own.length === 1 ? `patch ${placeLabel(own[0])}` : `${own.length} user patches`) : null, c.system ? 'the system settings' : null].filter(Boolean); };
  const step = (label, group, at, size) => ({ label, entry: group, group, bytes: () => M.rq1(at, size) });
  const id = cfg.identity;
  const def = {
    fromDocs: true, coverage: cfg.coverage, sysex: { manufacturer: [0x41], deviceIdDefault: DEVICE }, deviceId: false, controllers: false,
    identity: id ? (raw) => id.slice(3, 9).every((x, i) => raw?.[3 + i] === x) : false, minGap: 20, gapAfter: (b) => (M.isOwn(b) && !M.isRequest(b) ? 25 : 0), unitSetup: cfg.unitSetup,
    isOwn: M.isOwn, isRequest: M.isRequest, recognise: (raw) => !!M.parse(raw),
    fullDump: [step('System', 'System', 0, cfg.systemSize), ...upTo(PATCHES).flatMap((i) => M.requests(i).map(([at, size], b) => step(`Patch ${placeLabel(i)}${b ? ', arpeggio' : ''}`, `Patches ${'ABCD'[i >> 5]}`, at, size)))],
    panelDump: { text: cfg.panelDump, quiet: 3000 },
    describe: (raw) => {
      if (M.isRequest(raw)) return 'Data request'; const m = M.parse(raw); if (!m) return M.isOwn(raw) ? 'Damaged message' : null; if (m.at < AREA) return 'System settings';
      const area = Math.floor(m.at / AREA), b = cfg.blocks.findIndex((x) => x.includes(area)), n = (m.at % AREA) >> 14, where = area === cfg.blocks[b]?.[1] ? 'Current patch' : `Patch ${placeLabel(n)}`;
      return b < 0 ? 'Data' : `${where}${b ? ', arpeggio pattern' : m.at % SLOT === 0 && m.data.length === cfg.blocks[0][2] ? `: ${cfg.name(M.legalPatch(m.data)).trim()}` : ', part'}`;
    },
    libraryItems: (msgs) => {
      const c = M.collect(msgs);
      return [...[...c.patches].map(([n, data]) => ({ key: `patch${n}`, label: n < PATCHES ? `Patch ${placeLabel(n)}` : 'Current patch', name: cfg.name(data).trim(), object: 'patch', data, msgs: M.patchMessages(data, n < PATCHES ? n : null) })),
        ...(c.system ? [{ key: 'system', label: 'System', name: 'System', object: 'system', data: c.system, msgs: M.systemMessages(c.system) }] : [])];
    },
    sendQuestion: (msgs) => { const l = inWords(M.collect(msgs)); return l.length ? `This replaces ${l.join(' and ')} on the unit.${needs}` : null; },
    /** Files send whole patches and the system only, each value in its range. */
    tidySend: (msgs) => {
      const roland = (m) => m[0] === 0xf0 && m[1] === 0x41; if (!msgs.some(roland)) return msgs;
      const own = msgs.filter((m) => M.isOwn(m) && !M.isRequest(m)), c = M.collect(own), out = [...(c.system ? M.systemMessages(c.system) : []), ...[...c.patches].flatMap(([n, d]) => M.patchMessages(d, n < PATCHES ? n : null))];
      const left = c.rest + msgs.filter((m) => roland(m) && !M.isOwn(m)).length; if (left) toast(`${left} message(s) left out: not a whole patch or the system of this unit.`, 'warn', 8000);
      return [...msgs.filter((m) => !roland(m) || M.isRequest(m)), ...out];
    },
    simulate, objects: [patch, system],
  };
  return { def, M, T };
}

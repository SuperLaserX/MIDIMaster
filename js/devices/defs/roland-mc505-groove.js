// Roland MC-505 and JX-305: the pattern in use on the Pattern settings page and the groove pages, one copy for both. The unit gives
// it at any time and takes it only while its display says BULK: RECEIVE, so sending is a guided step and is read back.
import { named } from '../../core/model/memmap.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { byteName, charRange } from '../generic/namefield.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { RANGES, TEXTS } from './roland-mc505-fw.js';
import { LISTS as JV } from './roland-jv2080-ui.js';
import * as P from './roland-mc505-pattern.js';
import { efxType, efxParams, delayRows, reverbRows, partName, efxSource } from './roland-mc505-common.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const OFFON = named(['OFF', 'ON']);
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const from = (centre) => ({ format: (v) => plus(v - centre) });
const PAN = (v) => (v === 64 ? '0' : v < 64 ? `L${String(64 - v).padStart(2, '0')}` : `${String(v - 64).padStart(2, '0')}R`);
const NOTE = (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`;
const redraw = (g) => g.emit?.('groove-batch', { reload: true });

const states = new WeakMap();
/** x: the device module or its ctx. data: the pattern as edited (null: none read), read: as the unit has it. */
export function stateOf(x) {
  const key = x.loadedKeys ?? x.loaded ?? x;
  if (!states.has(key)) states.set(key, { data: null, read: null, at: 0 });
  return states.get(key);
}
const bytesEqual = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);

const OWN_KEYS = (d) => ({ hidden: !P.hasKeyboard(d) });

export function patternObject(cfg) {
  const { head, name: N } = cfg, L = P.layout(head);
  const main = (label, group, extra) => ({ label, group, section: 'common', ...extra });
  const partBit = (label, code, bit, group, texts) => main(label, group, { offset: P.codeAt(code + (bit >> 3)), nibbles: 2, shift: bit & 7, bits: 1, options: named(texts), control: 'switch' });
  const outs = [...P.PART_KEYS.map((_k, i) => [i, partName(i === 7 ? 9 : i), i === 7 ? 9 : i]), [8, 'Mute and tempo', P.MUTE_PART]];
  /** What the pattern has events for: the unit works these out itself (codes 20-23, 28-31) and passes over them in a pattern it takes. */
  const holds = (label, texts, code) => main(label, 'In the pattern', { offset: P.codeAt(code), nibbles: 2, readOnly: true, input: 'number', get: (d) => P.contents(d, head)[code === 20 ? 0 : 1], set: () => {}, max: 0xffff, format: (v) => texts.filter((_t, i) => v >> i & 1).join(', ') || 'none' });
  const init = P.initPattern(head);
  const effectParams = [
    { label: 'Transpose', ...from(12) }, { label: 'EFX source', options: efxSource }, efxType(), ...efxParams(),
    { label: 'EFX output assign', options: named(JV[57]) }, { label: 'EFX level' }, { label: 'EFX to delay' }, { label: 'EFX to reverb' },
    ...[1, 2].flatMap((n) => [{ label: `EFX control source ${n}`, options: named(JV[20].slice(0, 11)) }, { label: `EFX control depth ${n}`, ...from(63) }]), { label: 'EFX switch', options: OFFON },
    ...reverbRows, { label: 'Reverb switch', options: OFFON }, ...delayRows(['level', 'type', 'time', 'damp', 'feedback', 'out']), { label: 'Delay switch', options: OFFON },
  ];
  // ranges of the same values in the setup
  const S = RANGES.setup, ranges = [[12, 0, 24], ...upTo(18).map((i) => S[12 + i]), ...S.slice(0x1e, 0x22), [1, 0, 1], ...S.slice(0x28, 0x2c), [1, 0, 1], S[0x22], S[0x23], S[0x25], S[0x24], S[0x26], S[0x27], [1, 0, 1]];
  const params = [
    ...upTo(P.NAME).map((i) => main(`Name ${i + 1}`, 'Name', { offset: i, min: 32, max: 125, hidden: true })),
    main('Beats in a measure', 'Pattern', { offset: 16, min: 1, max: 32, input: 'number' }), main('Beat', 'Pattern', { offset: 17, options: [2, 4, 8, 16].map((v) => [v, `1/${v}`]) }),
    main('Measures', 'Pattern', { offset: 18, min: 1, max: 128, input: 'number', readOnly: true, get: (d) => d[18] + 1, set: (d, v) => { d[18] = v - 1; }, help: 'Length: on the Pattern page' }),
    main('Tempo', 'Pattern', { offset: 19, nibbles: 4, min: 2000, max: 24000, format: (v) => (v / 100).toFixed(2), parse: (t) => Math.round(parseFloat(t) * 100) }),
    ...P.PART_KEYS.map((_k, i) => partBit(partName(i === 7 ? 9 : i), 24, i === 7 ? 9 : i, 'Part mute', ['Plays', 'Muted'])), partBit('Mute and tempo', 24, P.MUTE_PART, 'Part mute', ['Plays', 'Muted']),
    ...[...P.GROUPS, P.OTHER_KEYS].map((g, i) => partBit(g, 32, i, 'Rhythm mute', ['Plays', 'Muted'])),
    holds('Parts with events', upTo(15).map((i) => (i === P.MUTE_PART ? 'Mute and tempo' : i === 9 ? 'R' : String(i + 1))), 20), holds('Rhythm groups with notes', [...P.GROUPS, P.OTHER_KEYS], 28),
    ...outs.map(([, label, code]) => main(label, 'Plays on', { offset: P.codeAt(36 + code), nibbles: 2, options: named(['INT', 'EXT', 'BOTH']) })),
    ...(cfg.keyboard ? [
      main('Keyboard settings', 'Keyboard', { offset: 127, options: named(['The unit\'s own', 'Of this pattern']), relayout: true, get: (d) => (P.hasKeyboard(d) ? 1 : 0), set: (d, v) => P.setKeyboard(d, v), help: 'Which keyboard mode the unit uses with this pattern' }),
      main('Keyboard mode', 'Keyboard', { offset: P.codeAt(68), nibbles: 2, options: named(['SINGLE', 'SPLIT', 'DUAL']), dynamic: OWN_KEYS }), main('Split point', 'Keyboard', { offset: P.codeAt(69), nibbles: 2, min: 0, max: 127, format: NOTE, dynamic: OWN_KEYS }),
      ...['Lower part', 'Upper part'].map((l, i) => main(l, 'Keyboard', { offset: P.codeAt(70 + i), nibbles: 2, options: [...upTo(7), 9].map((v) => [v, partName(v)]), dynamic: OWN_KEYS })),
    ] : []),
    ...effectParams.map((q, i) => ({ section: 'fx', group: i < 1 ? 'Pattern' : i < 24 ? 'EFX' : i < 29 ? 'Reverb' : 'Delay', min: ranges[i][1], max: ranges[i][2], ...q, offset: L.fx + i })),
    ...P.PART_KEYS.flatMap((_k, i) => {
      const o = L.parts + i * P.PART, code = i === 7 ? cfg.R_PART : i, banks = i === 7 ? cfg.RHYTHM_BANKS : cfg.BANKS, at = (k, label, extra) => ({ section: `p${i}`, group: k < 3 ? 'Sound' : 'Mix', label, offset: o + k, min: 0, max: 127, ...extra });
      const bankNow = (d) => banks.findIndex((b) => b.msb === d[o] && b.lsb === d[o + 1]);
      return [
        at(0, 'Bank', { relayout: true, get: (d) => d[o] * 128 + d[o + 1], set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; }, max: 16383, dynamic: (d) => { const v = d[o] * 128 + d[o + 1], list = banks.map((b) => [b.msb * 128 + b.lsb, b.label]); return { options: list.some(([x]) => x === v) ? list : [...list, [v, `Bank select ${d[o]} / ${d[o + 1]}`]] }; } }),
        at(2, i === 7 ? 'Rhythm set' : 'Patch', { dynamic: (d, ctx) => { const k = bankNow(d), b = banks[k]; return { options: upTo(b?.count ?? 128).map((v) => { const n = cfg.known(code, ctx, k, v); return [v, `${b ? cfg.slotText(code, b, v) : v + 1}${n ? ` ${n}` : ''}`]; }) }; } }),
        at(3, 'Level'), at(4, 'Pan', { format: PAN }), at(5, 'Key shift', { min: 16, max: 112, ...from(64) }), at(6, 'Reverb send'), at(7, 'Delay send'), at(8, 'Output assign', { max: 4, options: named([...TEXTS.out, 'RHY']) }),
      ];
    }),
  ].map((q, i) => { const { dynamic, after, ...x } = { ...q, ...cfg.words?.(q) }, y = { ...x, key: `m${i}`, default: 0, send: () => null }; if (dynamic) y.dynamic = (d, ctx) => dynamic(d, ctx, y); if (after) y.after = (d, v, ctx) => after(d, v, ctx, y); return y; });
  for (const q of params) q.default = q.get ? q.get(init) : q.shift !== undefined ? (P.pairAt(init, q.offset) >> q.shift) & 1 : upTo(q.nibbles ?? 0).reduce((v, k) => v * 16 + init[q.offset + k], q.nibbles ? 0 : init[q.offset]);
  const field = { ...byteName({ at: 0, length: P.NAME }), chars: charRange(32, 125), group: 'Name', help: 'Letters, digits, space and ASCII punctuation except ~', send: () => null };
  return {
    key: 'pattern', page: 'Pattern settings', icon: '♫', label: 'Pattern', init: () => P.initPattern(head), params, cols: 3, needs: 'sysex', notLive: true, name: P.nameOf, setName: P.setName, nameField: field,
    sections: [{ key: 'common', label: 'Pattern' }, { key: 'fx', label: 'Effects' }, ...P.PART_KEYS.map((_k, i) => ({ key: `p${i}`, label: partName(i === 7 ? 9 : i) }))],
    note: () => `The pattern in use, with the notes of the Pattern page. Changes wait here until Send on the Pattern page.`,
    sendParam: (_q, _v, d, ctx) => { const st = stateOf(ctx); st.data = Uint8Array.from(d); return null; },
    fetch: async ({ g }) => readPattern(g, cfg),
    actions: [{ label: 'Init', title: 'An empty pattern, here only', run: (api) => { const d = P.initPattern(head); stateOf(api.g).data = d; api.setData(d); redraw(api.g); api.refresh?.(); } }],
    toSyx: (d, ctx) => P.patternMessages(d, head, ctx?.deviceId ?? 0x10).flat(),
    fromSyx: (msgs) => { const c = P.collector(head); let n = 0; for (const m of msgs) if (c.take(m)) n++; return n && c.complete() ? c.data() : null; },
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: P.nameOf(d), extra: { family: 'roland-mc505-pattern', model: cfg.id, memory: toBase64(d), match: hashBytes(d.subarray(P.NAME)) } }),
    fromCommon: (c, base) => {
      const r = emptyReport(), d = c?.extra?.family === 'roland-mc505-pattern' && c.extra.memory ? fromBase64(c.extra.memory) : null;
      if (d && c.extra.model === cfg.id) { r.mapped.push('all of it'); return { data: d, report: tidy(r) }; }
      if (d) { // the other unit's pattern: only the head differs
        const other = head === 119 ? 143 : 119, out = new Uint8Array(d.length - other + head);
        out.set(P.initPattern(head).subarray(0, head)); out.set(d.subarray(0, 119)); out.set(d.subarray(other), head);
        r.mapped.push('Notes, tempo, mutes, effects and part settings'); r.approximated.push(`The patches are chosen by number: the ${N} has other sounds in its preset banks`);
        return { data: out, report: tidy(r) };
      }
      r.dropped.push('patterns of another model (they do not translate)');
      return { data: Uint8Array.from(base?.length >= L.events ? base : P.initPattern(head)), report: tidy(r) };
    },
  };
}

/** Reads the pattern in use; a pattern without events sends none, so the read ends when the unit falls silent. */
export async function readPattern(g, cfg) {
  const c = P.collector(cfg.head);
  await g.client.request(Uint8Array.from(P.patternRequest(g.ctx.deviceId)), { collect: (m, raw) => c.take(raw ?? m.raw), complete: () => c.ready(), quiet: g.demo ? 60 : 900, resolveOnQuiet: true, timeout: 3000 });
  if (!c.complete()) throw new Error('Only a part of the pattern came. Read it again.');
  const st = stateOf(g), d = c.data();
  Object.assign(st, { data: d, read: Uint8Array.from(d), at: Date.now() });
  return d;
}
/** What of `sent` the unit does not give back ([] when all is there): fillers between events may differ. */
export function differences(sent, got, head) {
  const L = P.layout(head), text = (e) => [e.part, e.tick, e.note ?? '', e.vel ?? '', e.gate ?? '', e.ctl ?? '', e.value ?? ''].join(), lines = [], count = (a, b) => { let n = 0; for (let i = a; i < b; i++) if (sent[i] !== got[i]) n++; return n; };
  if (count(0, P.codeAt(20)) || count(P.codeAt(24), P.codeAt(28)) || count(P.codeAt(32), head)) lines.push('name, measure, tempo, mutes or outputs');
  if (count(L.fx, L.parts)) lines.push('effects');
  if (count(L.parts, L.events)) lines.push('part settings');
  const left = P.patternModel(got, head).events.map(text);
  let gone = 0;
  for (const t of P.patternModel(sent, head).events.map(text)) { const i = left.indexOf(t); if (i < 0) gone++; else left.splice(i, 1); }
  if (gone || left.length) lines.push(`${Math.max(gone, left.length)} events`);
  return lines;
}

export function patternGroove(cfg) {
  const { head, name: N } = cfg, model = (d) => P.patternModel(d, head);
  const fault = (p) => { const den = p.timeSig?.[1] ?? 4; return ![2, 4, 8, 16].includes(den) ? `The ${N} has no 1/${den} beats` : null; };
  const keep = ({ g }, _b, _i, p) => {
    const bad = fault(p);
    if (bad) throw new Error(`${bad}.`);
    const st = stateOf(g); st.data = P.patternBytes(p, st.data ?? P.initPattern(head), head); g.setObjectData?.('pattern', st.data);
  };
  const edited = (st) => !!st.data && !bytesEqual(st.data, st.read);
  const pending = ({ g }) => {
    const st = stateOf(g);
    return edited(st) ? [{ key: 'pattern', label: `Pattern ${P.nameOf(st.data)}`.trim(), detail: st.read ? '' : 'not read before: it replaces the pattern in use', undo: () => { st.data = st.read ? Uint8Array.from(st.read) : null; g.setObjectData?.('pattern', st.data ?? P.initPattern(head)); redraw(g); } }] : [];
  };
  async function send(api) {
    const { g } = api, st = stateOf(g);
    if (!edited(st)) return null;
    if (!(await api.confirm(`Send the pattern to the ${N}`, `Stop the ${N}. On it, go to SYS and on to the page that says BULK: RECEIVE. It takes a pattern on that page only. Then press Send. This replaces the pattern in use: one that you changed and did not keep with WRITE is lost.`, 'Send'))) return null;
    const d = Uint8Array.from(P.fitted(st.data, head));
    let got;
    try {
      g.setBusy?.(1, `Sending the pattern to the ${N}`);
      for (const m of P.patternMessages(d, head, g.ctx.deviceId)) await g.client.send(Uint8Array.from(m));
      await new Promise((r) => setTimeout(r, g.demo ? 5 : 500));
      g.setBusy?.(1, 'Reading it back');
      got = await readPattern(g, cfg);
    } finally { g.setBusy?.(0); if (!got) st.data = d; }
    const lines = differences(d, got, head);
    if (lines.length) { st.data = d; redraw(g); return [`The ${N} did not take the pattern (${lines.join(', ')}). Does its display say BULK: RECEIVE? Your changes are still here.`]; }
    g.setObjectData?.('pattern', got); redraw(g);
    api.toast(`The ${N} has the pattern. Press WRITE on it to keep it.`, 'good', 6000);
    return [];
  }
  const cc = Object.entries(cfg.ccNames).map(([n, label]) => [Number(n), label]).filter(([n]) => ![0, 6, 32, 38].includes(n) && n < 120);
  const onOff = (key, label) => ({ key, label, min: 0, max: 1, format: (v) => (v ? 'muted' : 'plays') });
  const LANES = cc.map(([n, label]) => ({ key: n, label, min: 0, max: 127, cc: n })).concat([{ key: 'bend', label: 'Pitch bend', min: 0, max: 16383, format: (v) => plus(v - 8192) }, { key: 'pressure', label: 'Aftertouch', min: 0, max: 127 }]);
  const TEMPO = { key: 'tempo', label: 'Tempo', min: 2000, max: 24000, format: (v) => (v / 100).toFixed(2) };
  const MUTES = [TEMPO, ...P.PART_KEYS.map((k) => onOff(`mute${k}`, `Mute ${k}`)), ...P.GROUPS.map((g, i) => onOff(`rhythm${i}`, `Mute ${g}`))];
  const lane = (ctl) => [...LANES, ...MUTES].find((x) => x.key === ctl);
  const channel = (part, ctx) => { if (part.channel == null) return null; const o = ctx?.loaded?.has?.('setup') ? ctx.data.setup[68 + 26 * part.channel + 1] : null; return o ?? part.channel; };
  let shown = null; // the ctx the preview plays for
  return {
    pages: ['pattern'], ppq: P.PPQ, parts: P.PATTERN_PARTS, kits: () => P.KIT, kitsLocal: true,
    patterns: {
      label: 'Pattern', banks: [[0, 'In use']], count: 1, slotLabel: () => `The pattern the ${N} plays`, itemKey: () => 'pattern',
      empty: () => model(P.initPattern(head)), open: ({ g }) => { const st = stateOf(g); return st.data ? model(st.data) : null; },
      read: async ({ g }) => { const d = await readPattern(g, cfg); g.setObjectData?.('pattern', d); return model(d); },
      writable: () => true, keep, write: async (api, b, i, p) => { keep(api, b, i, p); return (await send(api)) ?? []; },
      grids: [[6, '1/64'], [12, '1/32'], [24, '1/16'], [16, '1/16 triplet'], [32, '1/8 triplet'], [48, '1/8'], [96, '1/4']], lengths: upTo(32).map((i) => [i + 1, `${i + 1} measure${i ? 's' : ''}`]),
      limits: { velocity: [1, 127], maxGate: 0xffff }, noteFields: [{ key: 'offVel', label: 'Note-off velocity', min: 0, max: 127, default: 64 }],
      note: () => `MIDI reaches the pattern in use only: select another one on the ${N}, then Get. Songs, pattern sets and RPS sets are not on MIDI.`,
    },
    motion: { controls: (_pattern, part) => ((part?.key ?? part) === 'M' ? MUTES : LANES) },
    ctlLabel: (ctl) => lane(ctl)?.label ?? (typeof ctl === 'number' ? `CC ${ctl}` : ctl === 'program' ? 'Program' : /^poly/.test(ctl) ? `Aftertouch of key ${NOTE(Number(ctl.slice(4)))}` : ctl === 'codef0' ? 'SysEx' : 'Other event'),
    ctlRange: (ctl) => { const x = lane(ctl); return x ? { min: x.min, max: x.max } : { min: 0, max: 127 }; },
    record: { live: true, trRec: true, tracker: true },
    transport: {
      tempo: { min: 20, max: 240, step: 0.01 }, start: () => [0xfa], cont: () => [0xfb], stop: () => [0xfc], clock: 'always',
      unitNote: `The ${N} plays its pattern as it has it, not the changes waiting here. It follows the tempo here with Sync Mode on SLAVE (SYS on the unit).`,
    },
    preview: {
      label: 'Editor plays', unitLabel: `${N} plays`, note: `Editor plays: the notes and controllers as they are here, with the sounds the parts have now. Mutes and tempo changes are heard only when the ${N} plays.`,
      prepare: async (api) => { shown = api.g.ctx; return false; }, channel: (part) => channel(part, shown),
      knob: (_part, ctl, v, ch) => (typeof ctl === 'number' ? [[0xb0 | ch, ctl, v]] : ctl === 'bend' ? [[0xe0 | ch, v & 127, v >> 7]] : ctl === 'pressure' ? [[0xd0 | ch, v]] : []),
    },
    batch: {
      pending, send, refresh: async (api) => { const st = stateOf(api.g), mine = edited(st) ? st.data : null; const d = await readPattern(api.g, cfg); if (mine) st.data = mine; api.g.setObjectData?.('pattern', mine ?? d); redraw(api.g); },
      age: ({ g }) => { const st = stateOf(g); return st.at ? { text: `Read at ${new Date(st.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, title: `The ${N} does not say when its pattern changes: Get reads it again.` } : null; },
      empty: ({ g }) => (stateOf(g).data ? null : `Not read yet: Get reads the pattern the ${N} has in use.`), note: `The ${N} takes a pattern only while its display says BULK: RECEIVE.`,
    },
  };
}

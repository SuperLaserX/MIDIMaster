// Korg Pa arrangers with an open program: what they take over MIDI. One unit = a call of paArranger with its own tables.
// The unit answers an identity request and nothing else, so every page only sends: nothing is read, nothing can be backed up.
//   Control    style, style elements, Single Touch Settings and SongBook entry, on the channel set to "Control" on the unit
//   Channels   sound, mix and sound controllers of the 16 channels (its MIDI table in the manual)
//   Effects    the two effects of FX A and of FX B with their settings (korg-pa-fx.js)
//   Tuning     master volume, transpose and the 12 notes of the scale
// Notes: docs/devices/korg-pa300.md.
import { h } from '../../core/ui/dom.js';
import { sendOut } from '../generic/objects.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as C from './korg-pa-codec.js';
import { effectSet, getBits, putBits } from './korg-pa-fx.js';

const CHANNELS = 16, NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], OFF_ON = [[0, 'Off'], [1, 'On']];
const signed = (v) => (v > 0 ? `+${v}` : String(v)), centre = (v) => signed(v - 64), lim = (v, a, b) => Math.max(a, Math.min(b, v));
const cc = (i, n, v) => [0xb0 | i, n, v], s8 = (v) => (v > 127 ? v - 256 : v), word = (o) => ({ size: 2, get: (d) => d[o] * 256 + d[o + 1], set: (d, v) => { d[o] = v >> 8; d[o + 1] = v & 255; } });

// ------------------------------------------------------------------ Control: program changes, counted from 0
const ELEMENTS = [
  ['Intro', [['Intro 1', 80], ['Intro 2', 81], ['Intro 3 / Count In', 82]]], ['Variation', [83, 84, 85, 86].map((n, i) => [`Variation ${i + 1}`, n])],
  ['Fill', [...[87, 88, 89, 90].map((n, i) => [`Fill ${i + 1}`, n]), ['Break', 91]]], ['Ending', [92, 93, 94].map((n, i) => [`Ending ${i + 1}`, n])],
  ['Switches', [['Auto Fill', 97], ['Memory', 98], ['Bass Inversion', 99], ['Manual Bass', 100], ['Tempo Lock', 101]]], ['Start / Stop', [['Style', 103], ['Player', 104]]], ['Single Touch Settings', [64, 65, 66, 67].map((n, i) => [`STS ${i + 1}`, n])],
];
const CTL = { channel: 0, style: 1, book: 3, size: 5 };
const command = (d, n) => (d[CTL.channel] ? [[0xc0 | (d[CTL.channel] - 1), n]] : []);
const bookMessages = (d) => { const i = d[CTL.channel] - 1, n = d[CTL.book] * 256 + d[CTL.book + 1]; return i < 0 ? [] : [cc(i, 99, 2), cc(i, 98, 64), cc(i, 6, Math.floor(n / 100)), cc(i, 38, n % 100)]; };

// ------------------------------------------------------------------ Channels
const F = { msb: 0, lsb: 1, prog: 2, volume: 3, expression: 4, pan: 5, fx1: 6, fx2: 7, ctl1: 8, ctl2: 9, shape: 10, porta: 18, time: 19, bend: 20, fine: 21, coarse: 23 }, REC = 24;
const SHAPE = [[74, 'Cutoff'], [71, 'Resonance'], [73, 'Attack'], [75, 'Decay'], [72, 'Release'], [76, 'Vibrato rate'], [77, 'Vibrato depth'], [78, 'Vibrato delay']];
const MIX = [['volume', 'Volume', 7, 100], ['expression', 'Expression', 11, 127], ['pan', 'Pan', 10, 64], ['fx1', 'FX 1 send', 91, 40], ['fx2', 'FX 2 send', 93, 0], ['ctl1', 'Sound Controller 1', 80, 0], ['ctl2', 'Sound Controller 2', 81, 0]];
const code = (m, l, p) => (m << 14) | (l << 7) | p, at = (i, f = 0) => i * REC + f;
const rpn = (i, n, hi, lo) => [cc(i, 101, 0), cc(i, 100, n), cc(i, 6, hi), ...(lo === undefined ? [] : [cc(i, 38, lo)]), cc(i, 101, 127), cc(i, 100, 127)];

// ------------------------------------------------------------------ Effects: 4 records of send, track, number, 64 bytes
const FX = { send: 0, track: 1, number: 2, data: 3, size: 3 + C.BYTES }, SLOTS = [[0, 0], [0, 1], [1, 0], [1, 1]], GROUPS = ['FX A', 'FX B'], WHO = ['Style and Pads', 'Keyboard'];
const slotKey = (b, s) => `${'ab'[b]}${s + 1}`, OFF = 255;

// ------------------------------------------------------------------ Tuning
const TUN = { volume: 0, coarse: 2, scale: 3, on: 15, size: 16 }, LIMIT = 99;
/** The unit's own scales in cents, as its program has them. "Stretch" changes over the keyboard: no message sets it. */
export const SCALES = [
  ['Equal', Array(12).fill(0)], ['Pure Major', [16, -14, 20, 31, 2, 14, 16, 18, 12, 0, 33, 4]], ['Pure Minor', [16, 49, 20, 31, 2, 14, 47, 18, 29, 0, 33, 4]], ['Arabic', [0, 0, 0, 0, -52, 0, 0, 0, 0, 0, 0, -52]],
  ['Pythagoras', [0, 14, 4, -6, 8, -2, 12, 2, 16, 6, -4, 10]], ['Werckmeister', [0, -10, -8, -6, -10, -2, -12, -4, -8, -12, -4, -8]], ['Kirnberger', [0, -9, -7, -6, -13, -2, -9, -3, -8, -10, -4, -12]],
  ['Slendro', [0, 0, 63, 0, 0, -14, 0, 39, 0, 75, 0, 0]], ['Pelog', [0, 0, -33, 0, 12, 37, 0, -17, 0, 35, 0, 0]],
];

/**
 * @param {object} u id, name, member [low, high] of its identity, styles [[bank, CC 32, names]], sounds [[bank, [[name, CC 0, CC 32, program]]]],
 *   kits [[name, CC 0, CC 32, program]], fx { LABELS, TEXTS, EFFECTS, MENU, SINGLE }, coverage
 */
export function paArranger({ id, name: NAME, member, styles, sounds, kits, fx, coverage }) {
  const CANNOT = `The ${NAME} cannot send its settings: nothing here is read from it, and nothing can be backed up over MIDI.`;
  const page = (x) => ({ name: () => '', generator: false, autoLoad: false, mainlib: false, ...x, warning: CANNOT });

  // ---------------------------------------------------------------- Control
  const STYLES = styles.flatMap(([bank, lsb, names]) => names.map((n, i) => [n, lsb, i, `${bank} ${i + 1}: ${n}`]));
  const styleMessages = (d) => { const i = d[CTL.channel] - 1, s = STYLES[d[CTL.style] * 256 + d[CTL.style + 1]]; return i < 0 || !s ? [] : [cc(i, 0, 0), cc(i, 32, s[1]), [0xc0 | i, s[2]]]; };
  const needs = (d) => (d[CTL.channel] ? {} : { hidden: true });
  const buttons = (groups) => ({ data, g }) => (data[CTL.channel] ? h('div.col', groups.map(([title, l]) => h('div.row', h('span.small.muted', title), l.map(([label, n]) => h('button.btn', {
    type: 'button', onclick: () => { if (!g?.connected) { g?.toast?.(`Connect the ${NAME} first`, 'info'); return; } sendOut(g, command(data, n)); },
  }, label))))) : h('div'));
  const control = page({
    key: 'control', page: 'Control', icon: '▶', label: 'Control', cols: 3, size: CTL.size, init: () => new Uint8Array(CTL.size),
    layout: [{ group: 'Channel' }, { group: 'SongBook' }, { group: 'Style', wide: true }],
    params: [
      { key: 'channel', label: 'Control channel', group: 'Channel', offset: CTL.channel, options: [[0, 'Not set'], ...Array.from({ length: CHANNELS }, (_, i) => [i + 1, String(i + 1)])], relayout: true, send: () => [], help: 'The channel that has the track Control in Global, MIDI, Midi In Channels' },
      { key: 'style', label: 'Style', group: 'Style', offset: CTL.style, ...word(CTL.style), min: 0, max: STYLES.length - 1, options: STYLES.map((s, i) => [i, s[3]]), dynamic: needs, send: (_v, _c, d) => styleMessages(d) },
      { key: 'book', label: 'Entry', group: 'SongBook', offset: CTL.book, ...word(CTL.book), min: 0, max: 9999, input: 'number', anew: true, dynamic: needs, send: (_v, _c, d) => bookMessages(d), help: 'The number of the entry (Book Edit 3 on the unit). Style Play or Song Play mode' },
    ],
    groupInfo: {
      Channel: { note: 'Choose the channel first. Nothing is sent before.' },
      Style: { draw: buttons(ELEMENTS), envelope: false },
    },
    actions: [
      { label: 'Send style', title: 'Chooses the style again', run: (api) => again(api, styleMessages) },
      { label: 'Call entry', title: 'Calls the SongBook entry again', run: (api) => again(api, bookMessages) },
    ],
  });
  const again = (api, build) => { const m = build(api.data); if (!m.length) { api.toast('Choose the Control channel first', 'info'); return false; } m.forEach((x) => api.send(x)); return true; };

  // ---------------------------------------------------------------- Channels
  const LIST = [], NAMES = new Map(), KITS = new Set(kits.map(([, m, l, p]) => code(m, l, p)));
  for (const [group, list] of [...sounds, ['Drum Kit', kits]]) list.forEach(([n, m, l, p], k) => { const c = code(m, l, p); if (!NAMES.has(c)) { NAMES.set(c, n); LIST.push([c, `${group} ${k + 1}: ${n}`]); } });
  for (const [group, m, banks] of [['User Sound', 121, [64, 65]], ['User Drum Kit', 120, [64]]]) banks.forEach((l, b) => { for (let p = 0; p < 128; p++) { const c = code(m, l, p), n = `${group} ${b * 128 + p + 1}`; if (m === 120) KITS.add(c); NAMES.set(c, n); LIST.push([c, n]); } });
  const codeAt = (d, i) => code(d[at(i)], d[at(i, 1)], d[at(i, 2)]), isDrums = (d, i) => d[at(i)] === 120 || KITS.has(codeAt(d, i));
  const channel = (i) => {
    const o = at(i), P = [], add = (what, label, group, off, x = {}) => P.push({ what, ch: i, key: `${what}${i + 1}`, label, group, section: `ch${i + 1}`, offset: o + off, size: 1, min: 0, max: x.options ? Math.max(...x.options.map((q) => q[0])) : 127, ...x });
    add('sound', 'Sound', 'Channel', 0, { size: 3, max: code(127, 127, 127), options: LIST, get: (d) => codeAt(d, i), set: (d, v) => { d[o] = (v >> 14) & 127; d[o + 1] = (v >> 7) & 127; d[o + 2] = v & 127; } });
    for (const [what, label, n] of MIX) add(what, label, what.startsWith('ctl') ? 'Playing' : 'Channel', F[what], { cc: n, ...(what === 'pan' ? { format: centre } : {}), ...(what.startsWith('ctl') ? { help: 'What it changes depends on the sound' } : {}) });
    SHAPE.forEach(([n, label], k) => add(`shape${k}`, label, 'Sound', F.shape + k, { cc: n, format: centre, help: 'Moves the sound\'s own value; 0 leaves it' }));
    add('porta', 'Portamento', 'Playing', F.porta, { options: OFF_ON, control: 'switch' }); add('time', 'Portamento time', 'Playing', F.time, { cc: 5 });
    add('bend', 'Bend range', 'Playing', F.bend, { max: 12, format: (v) => `${v} semitones` });
    add('coarse', 'Coarse tuning', 'Playing', F.coarse, { min: 40, max: 88, format: (v) => `${centre(v)} semitones` });
    add('fine', 'Fine tuning', 'Playing', F.fine, { size: 2, max: 16383, control: 'number', get: (d) => (d[o + F.fine] << 7) | d[o + F.fine + 1], set: (d, v) => { d[o + F.fine] = v >> 7; d[o + F.fine + 1] = v & 127; }, format: (v) => `${signed(Math.round(((v - 8192) * 1000) / 8192) / 10)} cents` });
    return P;
  };
  const CH_PARAMS = Array.from({ length: CHANNELS }, (_, i) => channel(i)).flat();
  function channelInit() {
    const d = new Uint8Array(CHANNELS * REC), grand = sounds[0][1][0];
    for (let i = 0; i < CHANNELS; i++) {
      const o = at(i); d.set((i === 9 ? kits[0] : grand).slice(1, 4), o); for (const [what, , , v] of MIX) d[o + F[what]] = v;
      d.fill(64, o + F.shape, o + F.shape + 8); d[o + F.bend] = 2; d[o + F.fine] = 64; d[o + F.coarse] = 64;
    }
    return d;
  }
  function channelMessages(p, d) {
    const i = p.ch, o = at(i);
    if (p.cc) return [cc(i, p.cc, d[p.offset])];
    if (p.what === 'sound') return [cc(i, 0, d[o]), cc(i, 32, d[o + 1]), [0xc0 | i, d[o + 2]]];
    if (p.what === 'porta') return [cc(i, 65, d[p.offset] ? 127 : 0)];
    return p.what === 'bend' ? rpn(i, 0, d[p.offset], 0) : p.what === 'fine' ? rpn(i, 1, d[p.offset], d[p.offset + 1]) : rpn(i, 2, d[p.offset], 0);
  }
  const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ''), BY_NAME = [new Map(), new Map()];
  for (const [c, n] of NAMES) { const m = BY_NAME[KITS.has(c) ? 1 : 0]; if (!m.has(norm(n))) m.set(norm(n), c); }
  const toCommon = (d) => ({
    model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi',
    parts: Array.from({ length: CHANNELS }, (_, i) => { const o = at(i); return { label: `Channel ${i + 1}`, on: true, channel: i, rhythm: isDrums(d, i), name: NAMES.get(codeAt(d, i)) ?? '', program: { bank: (d[o] << 7) | d[o + 1], number: d[o + 2] }, level: (d[o + F.volume] * d[o + F.expression]) / (127 * 127), pan: (d[o + F.pan] - 64) / 64 }; }),
    extra: { family: 'korg-pa', model: id, data: toBase64(d), match: hashBytes(d) },
  });
  function fromCommon(c, base) {
    const d = Uint8Array.from(base?.length === CHANNELS * REC ? base : channelInit()), r = emptyReport();
    if (c?.extra?.model === id && c.extra.data) { r.mapped.push('all settings (same model)'); return { data: fromBase64(c.extra.data), report: r }; }
    (c?.parts || []).forEach((p, k) => {
      if (!p) return;
      const i = Number.isInteger(p.channel) ? p.channel : k, o = at(i);
      if (i < 0 || i >= CHANNELS) { r.dropped.push(`Part ${k + 1}: the ${NAME} has 16 channels`); return; }
      const s = BY_NAME[p.rhythm ? 1 : 0].get(norm(p.name));
      if (s !== undefined) d.set([s >> 14, (s >> 7) & 127, s & 127], o); else { if (!!p.rhythm !== isDrums(d, i)) d.set((p.rhythm ? kits[0] : sounds[0][1][0]).slice(1, 4), o); r.dropped.push(`channel ${i + 1}: the sound ${p.name || ''}`.trimEnd()); }
      if (p.on === false) { d[o + F.volume] = 0; r.mapped.push(`channel ${i + 1}: off, as volume 0`); return; }
      if (Number.isFinite(p.level)) { d[o + F.volume] = Math.round(lim(p.level, 0, 1) * 127); d[o + F.expression] = 127; }
      if (Number.isFinite(p.pan)) d[o + F.pan] = Math.round(lim(p.pan, -1, 63 / 64) * 64) + 64;
      r.mapped.push(`channel ${i + 1}: volume, pan${s === undefined ? '' : ', sound'}`);
    });
    return { data: d, report: tidy(r) };
  }
  const channels = {
    ...page({
      key: 'channels', page: 'Channels', icon: '⇶', label: 'Channels', cols: 4, size: CHANNELS * REC, init: channelInit, params: CH_PARAMS,
      sections: [{ key: 'all', label: 'All channels' }, ...Array.from({ length: CHANNELS }, (_, i) => ({ key: `ch${i + 1}`, label: `Channel ${i + 1}` }))],
      multi: {
        tab: 'all', label: 'Channels', count: CHANNELS, section: (i) => `ch${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, drumPart: (i, d) => isDrums(d, i),
        columns: [{ label: 'Sound', params: ['Sound'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' }, { label: 'FX 1', params: ['FX 1 send'] }, { label: 'FX 2', params: ['FX 2 send'] }],
      },
      groupInfo: { Sound: { envelope: false } },
      note: 'Each channel plays the track that it has in Global, MIDI, Midi In Channels.',
      sendParam: (p, _v, d) => channelMessages(p, d),
      sendAll: { label: 'Send all', title: 'Every setting of the 16 channels', memory: false, build: (d) => CH_PARAMS.flatMap((p) => channelMessages(p, d)) },
      toCommon, fromCommon,
    }), mainlib: undefined,
  };

  // ---------------------------------------------------------------- Effects
  const E = effectSet(fx), menu = fx.MENU.map((n, i) => [n, `${i}: ${E.name(n)}`]), MENUS = [menu.slice(0, fx.SINGLE), menu];
  const fxAt = (k, f = 0) => k * FX.size + f, record = (d, k) => ({ number: d[fxAt(k, FX.number)], send: d[fxAt(k, FX.send)], track: d[fxAt(k, FX.track)], data: d.slice(fxAt(k, FX.data), fxAt(k + 1)) });
  const TRACKS = [[OFF, 'Off'], ...['Lower', 'Upper 1', 'Upper 2', 'Upper 3', 'Drum', 'Percussion', 'Bass', 'Acc 1', 'Acc 2', 'Acc 3', 'Acc 4', 'Acc 5', ...Array.from({ length: 16 }, (_, i) => `Player track ${i + 1}`)].map((n, i) => [i, n])];
  const slotParams = SLOTS.flatMap(([block, slot], k) => {
    const key = slotKey(block, slot), section = `fx${key}`, o = fxAt(k), of = (d) => E.settings(d[o + FX.number]), base = { section, slot: k };
    return [
      { ...base, what: 'number', key: `${key}type`, label: 'Effect', group: 'Effect', offset: o + FX.number, options: MENUS[slot], relayout: true, get: (d) => d[o + FX.number], set: (d, v) => { if (v === d[o + FX.number]) return; d[o + FX.number] = v; d.set(E.start(v), o + FX.data); }, help: slot ? 'The list of the unit. A new effect starts with its own values' : 'The list of the unit. Double-size effects are on FX 2 only. A new effect starts with its own values' },
      { ...base, what: 'track', key: `${key}track`, label: 'Modulating track', group: 'Effect', offset: o + FX.track, max: 255, options: TRACKS, help: 'The track whose controllers move the sources of this effect. Style tracks: Style Play mode. Player tracks: Song Play and Sequencer mode' },
      ...(slot ? [{ ...base, what: 'send', key: `${key}send`, label: 'FX 2 to FX 1', group: 'Effect', offset: o + FX.send, min: 0, max: 127, help: 'How much of FX 2 goes through FX 1' }] : []),
      ...Array.from({ length: E.most }, (_, i) => ({
        ...base, what: 'setting', key: `${key}set${i + 1}`, label: `Setting ${i + 1}`, group: 'Settings', offset: o + FX.data, size: 1, min: -32768, max: 32767,
        get: (d) => { const s = of(d)[i]; return s ? getBits(d, o + FX.data, s) : 0; }, set: (d, v) => { const s = of(d)[i]; if (s) putBits(d, o + FX.data, s, lim(v, s.min, s.max)); },
        dynamic: (d) => {
          const s = of(d)[i]; if (!s) return { hidden: true, min: 0, max: 0 };
          const words = s.list && s.list.length <= 64 && s.list.filter((t) => !/^[+-]?[\d.]+k?$/.test(t)).length > 2;
          return { label: s.label, min: s.min, max: s.max, ...(words ? { options: s.list.map((_, j) => [s.min + j, s.text(s.min + j)]) } : s.list?.length === 2 ? { options: s.list.map((t, j) => [s.min + j, t]) } : { format: s.text }) };
        },
      })),
    ];
  });
  const effectOf = (d, k) => C.effectMessage(...SLOTS[k], record(d, k));
  const effects = page({
    key: 'effects', page: 'Effects', icon: '✦', label: 'Effects', cols: 3, size: SLOTS.length * FX.size,
    init: () => { const d = new Uint8Array(SLOTS.length * FX.size); SLOTS.forEach((_, k) => { d[fxAt(k, FX.track)] = OFF; }); return d; },
    sections: SLOTS.map(([b, s]) => ({ key: `fx${slotKey(b, s)}`, label: `${GROUPS[b]} ${s + 1}: ${WHO[b]}` })), params: slotParams, layout: [{ group: 'Effect' }, { group: 'Settings', wide: true }], groupInfo: { Settings: { envelope: false, eq: false } },
    note: 'Each change sends the whole effect with the values shown here.',
    sendParam: (p, v, d) => (p.what === 'track' ? [C.trackMessage(...SLOTS[p.slot], v)] : p.what === 'send' ? [C.sendMessage(SLOTS[p.slot][0], v)] : [effectOf(d, p.slot)]),
    sendAll: { label: 'Send all', title: 'The four effects with their settings', memory: false, build: (d) => SLOTS.map((_, k) => effectOf(d, k)) },
  });

  // ---------------------------------------------------------------- Tuning
  const cents = (d) => Array.from(d.slice(TUN.scale, TUN.scale + 12), s8), named = (d) => SCALES.findIndex(([, l]) => l.every((c, i) => c === cents(d)[i])), scaleOf = (d) => (d[TUN.on] ? C.scaleMessage(cents(d)) : C.SCALE_OFF);
  const tuning = page({
    key: 'tuning', page: 'Tuning', icon: '♯', label: 'Tuning', cols: 4, size: TUN.size, init: () => { const d = new Uint8Array(TUN.size); d.set([63, 255], TUN.volume); return d; },
    params: [
      { key: 'volume', what: 'volume', label: 'Master volume', group: 'Master', offset: TUN.volume, ...word(TUN.volume), min: 0, max: 16383, format: (v) => `${Math.round(v / 163.83)} %` },
      { key: 'coarse', what: 'coarse', label: 'Transpose', group: 'Master', offset: TUN.coarse, size: 1, signed: true, min: -12, max: 12, format: (v) => `${signed(v)} semitones` },
      { key: 'on', what: 'scale', label: 'Scale', group: 'Scale', offset: TUN.on, options: OFF_ON, control: 'switch', help: 'Off: the scale that the unit has itself' },
      { key: 'preset', what: 'scale', label: 'Preset', group: 'Scale', offset: TUN.scale, size: 12, min: 0, max: SCALES.length, options: SCALES.map(([n], i) => [i, n]), relayout: true, get: (d) => { const i = named(d); return i < 0 ? SCALES.length : i; }, set: (d, v) => { if (SCALES[v]) { d.set(SCALES[v][1].map((c) => c & 255), TUN.scale); d[TUN.on] = 1; } }, dynamic: (d) => (named(d) < 0 ? { options: [...SCALES.map(([n], i) => [i, n]), [SCALES.length, 'Own values']] } : {}), help: 'The scales of the unit, in the key of C' },
      ...NOTES.map((n, i) => ({ key: `note${i}`, what: 'scale', label: n, group: 'Notes', offset: TUN.scale + i, size: 1, signed: true, min: -LIMIT, max: LIMIT, format: (v) => `${signed(v)} cents` })),
    ],
    groupInfo: { Notes: { note: 'Used while Scale is on.' } },
    sendParam: (p, v, d) => (p.what === 'volume' ? [C.volumeMessage(v)] : p.what === 'coarse' ? [C.transposeMessage(v)] : [scaleOf(d)]),
    sendAll: { label: 'Send all', title: 'Master volume, transpose and scale', memory: false, build: (d) => [C.volumeMessage(d[TUN.volume] * 256 + d[TUN.volume + 1]), C.transposeMessage(s8(d[TUN.coarse])), scaleOf(d)] },
  });

  // ---------------------------------------------------------------- demo unit: takes what the pages send, answers the identity request only
  const IDENTITY = [0xf0, 0x7e, 0, 6, 2, 0x42, 0x60, 0, ...member, 1, 0, 0, 0, 0xf7];
  function simulate() {
    const st = { channels: channelInit(), effects: effects.init(), tuning: tuning.init(), style: null, element: null, book: null, control: 0, bank: Array.from({ length: CHANNELS }, () => [0, 0]), par: Array.from({ length: CHANNELS }, () => ({ rpn: [127, 127], nrpn: null, msb: 0 })) };
    const take = (b) => {
      const x = C.open(b);
      if (x) {
        const [type, version, slot, block] = x, k = SLOTS.findIndex(([p, q]) => p === block && q === slot);
        if (type === 0x14 && version === 2 && k >= 0) st.effects.set([slot ? x[5] : 0, x[6], x[8], ...x.slice(9, 9 + C.BYTES)], fxAt(k));
        else if (type === 0x17 && !version && k >= 0) st.effects[fxAt(k, FX.track)] = x[4];
        else if ((type === 0x10 || type === 0x11) && !version) st.effects[fxAt(type === 0x11 ? 1 : 3, FX.send)] = x[2];
        else if (type === 0x7d && !version) { st.tuning.set(x.slice(2, 14), TUN.scale); st.tuning[TUN.on] = 1; } else if (type === 0x7e && !version) st.tuning[TUN.on] = 0;
        return;
      }
      if (b[0] === 0xf0) { if (b[1] === 0x7f && b[3] === 4) { if (b[4] === 1) { const v = b[5] | (b[6] << 7); st.tuning.set([v >> 8, v & 255], TUN.volume); } else if (b[4] === 4 && b[6] >= 52 && b[6] <= 76) st.tuning[TUN.coarse] = (b[6] - 64) & 255; } return; }
      const i = b[0] & 15, o = at(i), kind = b[0] & 0xf0, p = st.par[i];
      if (st.control === i + 1) {
        if (kind === 0xc0) { if (b[1] >= 64 && b[1] <= 104) st.element = b[1]; else st.style = [...st.bank[i], b[1]]; } else if (b[1] === 0 || b[1] === 32) st.bank[i][b[1] ? 1 : 0] = b[2]; else if (b[1] === 99) p.nrpn = [b[2], 0]; else if (b[1] === 98 && p.nrpn) p.nrpn[1] = b[2]; else if (b[1] === 6) p.msb = b[2]; else if (b[1] === 38 && p.nrpn?.join() === '2,64') st.book = p.msb * 100 + b[2];
        return;
      }
      if (kind === 0xc0) { st.channels.set([...st.bank[i], b[1]], o); return; }
      if (kind !== 0xb0) return;
      const [, n, v] = b, q = CH_PARAMS.find((y) => y.ch === i && y.cc === n);
      if (q) st.channels[q.offset] = v; else if (n === 0 || n === 32) st.bank[i][n ? 1 : 0] = v; else if (n === 65) st.channels[o + F.porta] = v > 63 ? 1 : 0; else if (n === 101) p.rpn[0] = v; else if (n === 100) p.rpn[1] = v;
      else if ((n === 6 || n === 38) && !p.rpn[0] && p.rpn[1] < 3 && (n === 6 || p.rpn[1] === 1)) st.channels[o + [F.bend, F.fine, F.coarse][p.rpn[1]] + (n === 38 ? 1 : 0)] = v;
    };
    return { state: st, handle(b) { if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from(IDENTITY)]; take(Array.from(b)); return []; } };
  }

  const isIdentity = (b) => b?.[1] === 0x7e && b[3] === 6 && b[4] === 2 && b[5] === 0x42 && b[6] === 0x60 && b[7] === 0 && b[8] === member[0] && b[9] === member[1];
  function describe(b) {
    const x = C.open(b); if (!x) return null;
    return x[0] === 0x14 ? `${GROUPS[x[3]] ?? 'FX'} ${x[2] + 1}: ${E.name(x[8])}` : x[0] === 0x17 ? 'modulating track' : x[0] === 0x10 || x[0] === 0x11 ? 'FX 2 to FX 1' : x[0] === 0x7d ? 'scale' : x[0] === 0x7e ? 'scale off' : null;
  }
  return {
    id, name: `Korg ${NAME}`, coverage, deviceId: false, identity: isIdentity, sds: false, noDump: CANNOT, neverSend: C.harmful, skipOnSend: C.harmful, recognise: () => false, isOwn: () => false, requests: [],
    unitSetup: [
      { name: 'MIDI Preset', value: 'Master Kbd', where: 'Global, MIDI, General Controls', need: 'the page Control.', more: 'It gives channel 2 to Control. Or choose Control for a channel in Global, MIDI, Midi In Channels, and write the preset.' },
      { name: 'Midi In Filters', value: 'Off', where: 'Global, MIDI, Midi In Filters', need: 'everything this editor sends.', more: 'SysExcl is needed for Effects and Tuning, PrgChange and All CC for Control and Channels.', required: true },
    ],
    linkNeeds: { reply: `a unit that sends its settings, which the ${NAME} does not` }, describe, simulate, objects: [control, channels, effects, tuning],
    midiNotes: ['Notes on all 16 channels. CC 1 and CC 2: joystick up and down. CC 18: slider. CC 64 damper, CC 66 sostenuto, CC 67 soft.', 'MIDI clock, Start and Stop, with Clock Source on External USB in Style Play or Sequencer mode.', `The ${NAME} calls performances over the Control channel too. Their numbers are not in its manual, so they are not here.`],
    _test: { E, STYLES, NAMES, SLOTS, IDENTITY, styleMessages, bookMessages, command, channelMessages, effectOf, record, fxAt, FX, CTL, TUN, F, at, ELEMENTS },
  };
}

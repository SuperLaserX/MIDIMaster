// DigiTech RP-20 (OS 1.50), a guitar preamp and effects floor unit with a tube: the editor from its OS; see
// docs/devices/digitech-rp20.md. Messages and the unit's state: digitech-rp20-common.js.
import * as P from './digitech-rp20-program.js';
import * as X from './digitech-rp20-common.js';
import { blockChain } from './fx-blocks.js';
import { fxGenerator } from './fx-generator.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { startTransfer } from '../generic/dumpjob.js';

const { AT, START, OUT, TONE, EFFECT, LINKS, SLOTS, OWN, FREE, SIZE, listOf, maxOf, minOf } = P, { unit, UNIT, N, S, chOf, parse } = X;
const ON = [[0, 'Off'], [1, 'On']];
const timeText = (v) => (v < 1000 ? `${v} ms` : `${(v / 1000).toFixed(2)} s`);
const withValue = (list, v) => (list.some(([x]) => x === v) ? list : [...list, [v, String(v)]]);

// ------------------------------------------------------------------ sources of the links
const codeOf = (x) => x.module * 64 + x.param;
const LFO = [138, 139], DYN = [148, 149];
const SOURCES = [[FREE, 'Not linked'], [158, 'Expression pedal'], ...Array.from({ length: 10 }, (_, i) => [159 + i, `Footswitch ${i + 1}, on and off`]), ...Array.from({ length: 10 }, (_, i) => [169 + i, `Footswitch ${i + 1}, while held`]),
  [138, 'LFO 1'], [139, 'LFO 2'], [148, 'Input level 1'], [149, 'Input level 2'], [128, 'Channel pressure'], ...Array.from({ length: 128 }, (_, i) => [i, `CC ${i}`])];
/** An LFO and an input level source run while a link uses them. */
function runSources(d) { const used = (s) => P.linksOf(d).some((x) => x.source === s) ? 1 : 0; for (const q of [0, 1]) { d[AT.lfo + 3 * q] = used(LFO[q]); d[AT.dyn + 6 * q] = used(DYN[q]); } }
const SOURCESPAN = [AT.lfo, 18], LINKSPAN = [AT.links, 7 * LINKS];
/** build with the links off meanwhile: a source would move values that are not its own any more, and row numbers change. */
const withoutLinks = (d, was, ch, list) => { const any = [d, was].some((x) => x && P.linksOf(x).some((l) => l.source !== FREE)); return any ? [X.noLinks(ch), ...list, ...linkMessages(d, null, ch)] : list; };
/** The values that a link moved and no longer moves, from the editor: the unit has them where the source left them. */
const released = (d, was, ch) => { const spot = (x) => x.source === FREE ? -1 : codeOf(x), now = new Set(P.linksOf(d).map(spot)); return !was ? [] : P.linksOf(was).filter((x) => x.source !== FREE && !now.has(spot(x))).flatMap((x) => { if (x.module < EFFECT) { const both = (x.module === 2 || x.module === 4) && (x.param === 4 || x.param === 6) ? [0, 1] : [0]; return both.map((q) => X.valueMessage(d, x.module, x.param + q, P.row(d, START[x.module] + x.param + q), ch)); } const k = x.module - EFFECT, p = P.moduleOf(d, k)?.params.find((q) => q.p === x.param); return !P.known(d, k) || (x.param && !p) ? [] : [...(p?.time ? [X.valueMessage(d, x.module, x.param - 1, P.value(d, k, x.param - 1), ch)] : []), X.valueMessage(d, x.module, x.param, P.value(d, k, x.param), ch)]; }); };
/** What the links and their sources need after a change from was to d. */
const linkMessages = (d, was, ch) => { const diff = (a, n) => !was || Array.from({ length: n }, (_, i) => a + i).some((i) => d[i] !== was[i]); return [...(diff(AT.lfo, 6) ? [X.lfoMessage(d, ch)] : []), ...(diff(AT.dyn, 12) ? [X.dynMessage(d, ch)] : []), ...(diff(...LINKSPAN) ? [...X.readBefore(d, ch), X.linkMessage(d, ch)] : [])]; };

// ------------------------------------------------------------------ the preamp, output and tone values
const HELP_PRESET = 'One of the unit\'s own settings of this block, or a user preset stored on the unit. Changing a value below makes it Own values';
const SECTION = { 0: 'preamp', 1: 'preamp', 2: 'preamp', 3: 'preamp', 4: 'preamp', 5: 'preamp', 6: 'preamp', 7: 'output', 8: 'output', 9: 'output' };
/** Has the unit the values of preamp module m, or of the effect at place k, that the editor shows? */
const sameRows = (d, was, m) => { if (!was || !P.preKnown(was, m)) return false; for (let r = START[m]; r < START[m + 1]; r++) if (r !== START[m] + 1 && P.row(d, r) !== P.row(was, r)) return false; return true; };
const sameEffect = (d, was, k) => { const o = P.slotAt(k); if (!was || !P.known(was, k)) return false; for (let i = o; i < o + P.SLOT; i++) if (i !== o + 2 && d[i] !== was[i]) return false; return true; };
const rowParams = P.PREAMP.flatMap(({ m, name, rows }) => rows.filter((r) => (r.list && !(m === OUT && r.p === 1)) || r.preset).map((r) => {
  const o = AT.rows + r.row, base = { key: `r${r.row}`, group: m === 7 ? 'Output' : name, section: SECTION[m], label: r.label, sendKey: `r${r.row}` };
  if (r.preset) {
    return { ...base, relayout: true, control: 'list', options: [[OWN, 'Own values'], ...P.prePresets(m).map((t, v) => [v, t])], help: HELP_PRESET, get: (d) => d[o],
      set: (d, v) => { if (v === d[o]) return; d[o] = v; P.setPreKnown(d, m, v === OWN); if (v === OWN) return; for (let i = r.row + 1; i < START[m + 1]; i++) P.setRow(d, i, P.ROW[i].start); },
      live: (d, was) => ({ spans: [[AT.rows + START[m] + (d[o] === OWN ? 0 : 1), START[m + 1] - START[m] - (d[o] === OWN ? 0 : 1)], [AT.known, 1]], wait: m, build: (ch) => (d[o] === OWN && sameRows(d, was, m) ? [] : [d[o] === OWN ? X.moduleMessages(d, m, ch)[0] : X.valueMessage(d, m, 1, d[o], ch)]) }) };
  }
  const own = m < 7 && P.hasPresets(m) && r.p > 1;
  return { ...base, options: r.list, help: r.help, ...(((m === 3 || m === 5) && r.p > 3) || r.label === 'Threshold' || r.label === 'Ratio' || m === 9 ? { control: 'knob' } : {}), get: (d) => (r.list.length > 2 ? d[o] : Math.min(1, d[o])), set: (d, v) => { d[o] = v; if (own) d[AT.rows + START[m] + 1] = OWN; P.fixWet(d); },
    dynamic: (d) => ({ hidden: own && !P.preKnown(d, m), options: withValue(r.list, d[o]) }),
    live: (d) => ({ spans: [[o, 1], ...(own ? [[AT.rows + START[m] + 1, 1]] : []), ...(m === OUT && r.p === 0 ? [[o + 1, 1]] : [])], build: (ch) => [X.valueMessage(d, m, r.p, d[o], ch)] }) };
}));

// ------------------------------------------------------------------ effects
const ROOM = Array.from({ length: SLOTS }, (_, k) => Math.max(...P.CONFIGS.filter((c) => c.sizes[k] !== undefined).map((c) => Math.max(...P.ALG[c.sizes[k]].map((m) => m.params.length)))));
const gone = (d, k) => P.configOf(d).sizes[k] === undefined;
const span = (k) => [P.slotAt(k), P.SLOT];
const effectParams = Array.from({ length: SLOTS }, (_, k) => {
  const base = { group: `Effect ${k + 1}`, section: 'effects' }, m = EFFECT + k, o = P.slotAt(k), e = (d) => P.moduleOf(d, k);
  return [
    { ...base, key: `e${k}_alg`, sendKey: `e${k}`, label: 'Algorithm', relayout: true, control: 'list', options: P.ALG[0].map((x, v) => [v, x.name]), help: 'What this effect is. It starts with neutral values',
      get: (d) => (gone(d, k) ? 0 : d[o]), set: (d, v) => { if (!gone(d, k) && v !== d[o]) { P.setAlgorithm(d, k, v); runSources(d); } },
      dynamic: (d) => (gone(d, k) ? { hidden: true } : { hidden: false, options: P.ALG[P.configOf(d).sizes[k]].map((x, v) => [v, x.name]) }),
      live: (d, was) => ({ spans: [span(k), LINKSPAN, SOURCESPAN], fresh: [k], build: (ch) => withoutLinks(d, was, ch, X.moduleMessages(d, m, ch)) }) },
    { ...base, key: `e${k}_on`, sendKey: `e${k}`, label: 'Effect', options: ON, help: 'Off: the signal passes without this effect', get: (d) => (gone(d, k) || d[o + 1] ? 1 : 0), set: (d, v) => { if (!gone(d, k)) d[o + 1] = v; },
      dynamic: (d) => ({ hidden: gone(d, k) }), live: (d) => ({ spans: [[o + 1, 1]], k, build: (ch) => [X.onMessage(d, k, ch)] }) },
    { ...base, key: `e${k}_pre`, sendKey: `e${k}`, label: 'Preset', relayout: true, control: 'list', options: [[OWN, 'Own values']], help: HELP_PRESET,
      get: (d) => (gone(d, k) || P.custom(d, k) ? OWN : d[o + 2]),
      set: (d, v) => { if (gone(d, k) || !e(d)?.presets.length || v === d[o + 2]) return; if (v === OWN && !P.known(d, k)) { const on = d[o + 1], links = d.slice(AT.links, AT.lfo); P.setAlgorithm(d, k, d[o]); d[o + 1] = on; d.set(links, AT.links); return; } d[o + 2] = v; if (v !== OWN) d.fill(0, o + 3, o + P.SLOT); },
      dynamic: (d) => { const x = gone(d, k) ? null : e(d); return x?.presets.length ? { hidden: false, options: [[OWN, 'Own values'], ...P.fxPresets(x).map((t, v) => [v, t])] } : { hidden: true }; },
      live: (d, was) => { const own = P.custom(d, k), kept = own && sameEffect(d, was, k); return { spans: [own ? span(k) : [o + 2, P.SLOT - 2]], ...(own ? { fresh: [k] } : { k, wait: m }), build: (ch) => (kept ? [] : own ? X.moduleMessages(d, m, ch) : [X.valueMessage(d, m, 2, d[o + 2], ch)]) }; } },
    ...Array.from({ length: ROOM[k] }, (_v, j) => {
      const at = (d) => { const p = gone(d, k) ? null : e(d)?.params[j]; return p && !p.hidden && P.known(d, k) ? p : null; };
      return { ...base, key: `e${k}_v${j}`, sendKey: `e${k}_v${j}`, label: `Value ${j + 1}`, min: 0, max: 255, help: 'A value of the algorithm above',
        get: (d) => { const p = at(d); return !p ? 0 : p.time ? P.value(d, k, p.p - 1) << 8 | P.value(d, k, p.p) : P.value(d, k, p.p); },
        set: (d, v) => { const p = at(d); if (!p) return; if (p.time) P.setValue(d, k, p.p - 1, v >> 8); P.setValue(d, k, p.p, v & 255); if (e(d).presets.length) d[o + 2] = OWN; },
        dynamic: (d) => { const p = at(d); if (!p) return { hidden: true, options: undefined }; return p.time ? { hidden: false, label: p.label, options: undefined, min: 0, max: p.time, format: timeText, knobScale: 'raw' } : { hidden: false, label: p.label, options: withValue(P.choices(d, k, p), P.value(d, k, p.p)) }; },
        live: (d) => { const p = at(d); return p ? { spans: [[o + 1 + p.p - (p.time ? 1 : 0), p.time ? 2 : 1], [o + 2, 1]], k, build: (ch) => [...(p.time ? [X.valueMessage(d, m, p.p - 1, P.value(d, k, p.p - 1), ch)] : []), X.valueMessage(d, m, p.p, P.value(d, k, p.p), ch)] } : null; } };
    }),
  ];
}).flat();

// ------------------------------------------------------------------ links
const linkOf = (d, l) => P.linksOf(d)[l], SWITCHSPANS = Array.from({ length: LINKS }, (_, l) => [AT.links + 7 * l, 1]);
const linkParams = Array.from({ length: LINKS }, (_, l) => {
  const base = { group: `Link ${l + 1}`, section: 'links', sendKey: `l${l}`, live: (d, was) => ({ spans: [[AT.links + 7 * l, 7], ...SWITCHSPANS, SOURCESPAN], build: (ch) => [...linkMessages(d, was, ch), ...released(d, was, ch)] }) };
  const off = (d) => linkOf(d, l).source === FREE, target = (d) => P.targetOf(d, linkOf(d, l)), whole = (t) => ({ min: t.p ? minOf(t.p) : 0, max: t.max });
  const limit = (key, label) => ({ ...base, key: `l${l}_${key}`, label, min: 0, max: 10000, help: `The value with the source at its ${key === 'min' ? 'lowest' : 'highest'}`, get: (d) => linkOf(d, l)[key], set: (d, v) => { if (!off(d)) P.setLink(d, l, { ...linkOf(d, l), [key]: v }); },
    dynamic: (d) => { if (off(d)) return { hidden: true, options: undefined }; const t = target(d), v = linkOf(d, l)[key]; if (!t) return { hidden: false, options: undefined }; if (t.p?.time) return { hidden: false, options: undefined, min: 0, max: t.max, format: timeText, knobScale: 'raw' }; return { hidden: false, options: withValue(t.list || P.choices(d, t.module - EFFECT, t.p), v) }; } });
  return [
    { ...base, key: `l${l}_src`, label: 'Source', control: 'list', options: SOURCES, get: (d) => linkOf(d, l).source, help: 'What moves the value: the pedal, a footswitch, an LFO, the input level or MIDI. A linked footswitch no longer loads a program, and it works the same way (on and off, or while held) in all its links',
      set: (d, v) => { if (v === FREE) P.clearLink(d, l); else if (!off(d) && !(target(d) && P.tooSlow(target(d), v))) P.setLink(d, l, { ...linkOf(d, l), source: v }); else { const t = P.targets(d).find((x) => x.module === 7) || P.targets(d)[0]; P.setLink(d, l, { module: t.module, param: t.param, source: v, ...whole(t) }); } P.matchSwitch(d, l); runSources(d); } },
    { ...base, key: `l${l}_to`, label: 'Moves', control: 'list', options: [[0, 'Value']], help: 'The value the source moves, over its whole range at first', get: (d) => (off(d) ? 0 : codeOf(linkOf(d, l))),
      set: (d, v) => { if (off(d)) return; const t = P.targets(d).find((x) => codeOf(x) === v); if (t) P.setLink(d, l, { module: t.module, param: t.param, source: linkOf(d, l).source, ...whole(t) }); },
      dynamic: (d) => { if (off(d)) return { hidden: true }; const v = codeOf(linkOf(d, l)), L = P.targetsFor(d, linkOf(d, l).source).map((t) => [codeOf(t), t.label]); return { hidden: false, options: L.some(([x]) => x === v) ? L : [...L, [v, target(d)?.label || 'Another value']] }; } },
    limit('min', 'Minimum'), limit('max', 'Maximum'),
  ];
}).flat();
const steps = (f) => Array.from({ length: 253 }, (_, v) => [v, f(v)]), ENV = steps((v) => timeText(v <= 20 ? v : v <= 56 ? 5 * v - 80 : 50 * v - 2600)), LEVEL = Array.from({ length: 100 }, (_, v) => [v, `${v - 99} dB`]);
const sourceParams = [0, 1].flatMap((q) => {
  const one = (key, group, src, o, label, options, help, build) => ({ key, group, section: 'links', label, offset: o, options, help, dynamic: (d) => ({ hidden: !P.linksOf(d).some((x) => x.source === src), ...(options.length > 50 ? { options: withValue(options, d[o]) } : {}) }), live: (d) => ({ spans: [[o, 1]], build: (ch) => [build(d, ch)] }) });
  const f = AT.lfo + 3 * q, y = AT.dyn + 6 * q, L = `LFO ${q + 1}`, D = `Input level ${q + 1}`;
  return [one(`lfo${q}w`, L, LFO[q], f + 1, 'Waveform', [[0, 'Sine'], [1, 'Triangle'], [2, 'Special 1'], [3, 'Special 2']], 'The wave: SIN, TRI, SP1 or SP2 on the unit', X.lfoMessage), one(`lfo${q}s`, L, LFO[q], f + 2, 'Speed', listOf('9c'), 'The speed', X.lfoMessage),
    one(`dyn${q}l`, D, DYN[q], y + 2, 'Low threshold', LEVEL, 'The input level that gives the minimum', X.dynMessage), one(`dyn${q}h`, D, DYN[q], y + 1, 'High threshold', LEVEL, 'The input level that gives the maximum', X.dynMessage),
    one(`dyn${q}a`, D, DYN[q], y + 3, 'Attack', ENV, 'How soon it follows a louder signal', X.dynMessage), one(`dyn${q}o`, D, DYN[q], y + 5, 'Hold', steps((v) => timeText(2 * v)), 'How long it stays after the signal', X.dynMessage), one(`dyn${q}r`, D, DYN[q], y + 4, 'Release', ENV, 'How soon it goes back', X.dynMessage)];
});

export const programParams = [
  { key: 'config', group: 'Configuration', section: 'effects', label: 'Configuration', options: P.CONFIGS.map((c) => [c.v, c.name]), relayout: true, control: 'list', get: (d) => d[AT.config], set: (d, v) => { if (v !== d[AT.config]) { P.setConfig(d, v); P.fixWet(d); runSources(d); } },
    help: 'How many effects the program has, how big each may be and how they are connected. > feeds the next one, + is side by side, | separates the tube path from the distortion path',
    live: (d, was) => ({ spans: [[AT.config, 1], [AT.rows + START[7], 1], [AT.fx, AT.lfo - AT.fx], SOURCESPAN], fresh: [0, 1, 2, 3], build: (ch) => withoutLinks(d, was, ch, X.placeMessages(d, ch)) }) },
  ...effectParams, ...rowParams, ...linkParams, ...sourceParams,
];

// ------------------------------------------------------------------ settings
const nameText = (ctx, bank, i) => { const n = ctx?.names?.program?.get?.(`${bank}:${i}`); return `${i + 1}${n ? ` ${n}` : ''}`; };
const programs = (ctx, f) => [...Array.from({ length: N }, (_, i) => [f(0, i), `User ${nameText(ctx, 0, i)}`]), ...Array.from({ length: N }, (_, i) => [f(1, i), `Factory ${nameText(ctx, 1, i)}`])];
const CHANNELS = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), CCS = [[128, 'Off'], ...Array.from({ length: 128 }, (_, i) => [i, `CC ${i}`])];
const shown = (d) => Math.min(X.BANKS - 1, d[X.SYS]), sw = (d, i) => S.switches + 3 * (shown(d) * X.SWITCHES + i), bankAt = (d) => S.banks + 17 * shown(d);
const mapOptions = (ctx) => [...programs(ctx, X.code), [X.code(2, 0), 'Bypass on'], [X.code(2, 1), 'Bypass off'], [X.code(2, 2), 'Bypass on / off']];
const unitParam = (key, group, label, offset, options, help) => ({ key, group, section: 'unit', label, offset, options, help });
export const settingsParams = [
  unitParam('channel', 'MIDI', 'Receive channel', S.channel, [...CHANNELS, [16, 'All channels'], [17, 'Off']], 'The channel of program changes and controllers. SysEx has its own: SysEx Channel, on the unit only'),
  unitParam('transmit', 'MIDI', 'Transmit channel', S.transmit, CHANNELS, 'The channel of what the footswitches and the pedal send'), unitParam('merge', 'MIDI', 'MIDI merge', S.merge, ON, 'On: what comes in goes out again. The unit then takes no settings and no stored programs over MIDI: switch it off on the unit first'),
  unitParam('pedal', 'MIDI', 'Expression pedal sends', S.pedal, CCS, 'The controller the expression pedal sends'),
  unitParam('cabinet', 'Output', 'Cabinet emulator', S.cabinet, [[0, 'As in the program'], [1, 'On for all'], [2, 'Off for all']], 'For every program, or as each program says'), unitParam('output', 'Output', 'Output', S.output, [[0, 'Mono'], [1, 'Stereo']], 'How the outputs are used'),
  { key: 'bank', group: 'Bank', section: 'switches', label: 'Bank', options: Array.from({ length: X.BANKS }, (_, i) => [i, String(i + 1)]), relayout: true, get: shown, set: (d, v) => { d[X.SYS] = v; }, help: 'Which bank of ten footswitches is shown below' },
  ...Array.from({ length: X.SWITCHES }, (_, i) => { const base = { group: `Footswitch ${i + 1}`, section: 'switches' }, word = (d) => d[sw(d, i)] | (d[sw(d, i) + 1] << 8), put = (d, v) => { d[sw(d, i)] = v & 255; d[sw(d, i) + 1] = v >> 8; };
    return [{ ...base, key: `sw${i}p`, label: 'Program', control: 'list', options: programs(null, (b, n) => n + 400 * b), get: (d) => word(d) & 0x1fff, set: (d, v) => put(d, (word(d) & 0x6000) | v), dynamic: (_d, ctx) => ({ options: programs(ctx, (b, n) => n + 400 * b) }), help: 'The program this footswitch loads. A second press goes back to the program before' },
      { ...base, key: `sw${i}m`, label: 'Works as', options: [[0, 'Program'], [1, 'Link, on and off'], [2, 'Link, while held']], get: (d) => (word(d) >> 13) & 3, set: (d, v) => put(d, (word(d) & 0x1fff) | (v << 13)), help: 'Program loads the program above. Link moves the values linked to this footswitch and loads nothing. When you send a link to this footswitch, the unit changes this to Link itself' },
      { ...base, key: `sw${i}c`, label: 'Sends', options: CCS, get: (d) => d[sw(d, i) + 2], set: (d, v) => { d[sw(d, i) + 2] = v; }, help: 'The controller this footswitch sends' }]; }).flat(),
  ...Array.from({ length: 128 }, (_, i) => ({ key: `map${i}`, section: 'map', group: 'Received program changes', label: `MIDI program ${i + 1}`, options: mapOptions(null), get: (d) => X.code(d[S.map + 2 * i], d[S.map + 2 * i + 1]), set: (d, v) => { d[S.map + 2 * i] = v >> 8; d[S.map + 2 * i + 1] = v & 255; },
    dynamic: (_d, ctx) => ({ options: mapOptions(ctx) }), help: `What a received program change ${i + 1} does` })),
  { key: 'transmitmap', section: 'sent', group: 'Sent program changes', label: 'Send program changes', offset: S.transmitMap, options: ON, relayout: true, help: 'On: a loaded program sends the number below' },
  ...Array.from({ length: 128 }, (_, i) => ({ key: `out${i}`, section: 'sent', group: 'Sent program changes', label: i < N ? `User ${i + 1}` : `Factory ${i - N + 1}`, offset: S.out + i, options: Array.from({ length: 128 }, (_v, v) => [v, String(v + 1)]), dynamic: (d) => ({ hidden: !d[S.transmitMap] }), help: 'The MIDI program number the unit sends when it loads this program' })),
];

// ------------------------------------------------------------------ monitor, library, dumps
function describe(raw) {
  if (!X.isRP20(raw)) return null; const m = parse(raw), hex = (v) => v.toString(16).toUpperCase().padStart(5, '0'), of = (n) => `module ${n + 1}`;
  switch (m?.kind) {
    case 'askProgram': return `${UNIT} request: ${m.bank ? 'factory' : 'user'} program ${m.n + 1}`; case 'program': return `${UNIT} ${m.bank ? 'factory' : 'user'} program ${m.n + 1} "${P.nameOf(m.data)}"`;
    case 'read': return `${UNIT} memory request: ${m.n} bytes at ${hex(m.at)}`; case 'memory': return `${UNIT} memory: ${m.n} bytes at ${hex(m.at)}`;
    case 'askSettings': return `${UNIT} request: settings`; case 'settings': return `${UNIT} settings`; case 'askName': return `${UNIT} request: OS and playing program`; case 'name': return `${UNIT} plays program ${m.n + 1} "${m.name}"`;
    case 'askModule': return `${UNIT} request: values of ${m.module === 0x7f ? 'all modules' : of(m.module)}`; case 'modules': return `${UNIT} values of ${m.mods.length > 1 ? `${m.mods.length} modules` : of(m.mods[0]?.module ?? 0)}`;
    case 'value': return `${UNIT} value: ${of(m.module)}, number ${m.param} = ${m.value}`; case 'askPreset': return `${UNIT} request: user preset ${m.n + 1} of module type ${m.id}`; case 'preset': return `${UNIT} user preset ${m.n + 1} of module type ${m.id}${m.data.length ? '' : ' (empty)'}`;
    case 'askLinks': case 'askLfo': case 'askDyn': return `${UNIT} request: ${{ askLinks: 'links', askLfo: 'LFOs', askDyn: 'input level sources' }[m.kind]}`; case 'links': return `${UNIT} links`; case 'lfo': return `${UNIT} LFOs`; case 'dyn': return `${UNIT} input level sources`;
    case 'setName': return `${UNIT} program name "${m.name}"`; case 'store': return `${UNIT} store as user program ${m.n + 1}`;
    default: return m ? `${UNIT} command ${m.cmd.toString(16).toUpperCase().padStart(2, '0')}h` : `${UNIT} message`;
  }
}
const PLAYS = new Set(['value', 'modules', 'links', 'lfo', 'dyn', 'setName']);
/** The program made of the messages that make the unit play one, from a file; null without them. */
export function fromMessages(list) {
  const first = list.findIndex((m) => m?.kind === 'value' && m.module === 7 && m.param === 0 && P.CONFIGS[m.value]); if (first < 0) return null;
  const d = P.make(list[first].value, ''); for (const m of list.slice(first + 1)) { if (m?.kind === 'value' && m.module === 7 && m.param === 0) break; if (PLAYS.has(m?.kind) || (m?.kind === 'askPreset' && m.id === 0xff)) X.apply(d, m); } return d;
}
const fileMessages = (d, ch) => { if (d[AT.whole] === OWN) return X.playMessages(d, ch); const c = Uint8Array.from(d); c[AT.whole] = OWN; return [...X.playMessages(c, ch), X.askPreset(0xff, d[AT.whole] - P.WHOLE.length & 255, ch)]; };
function libraryItems(msgs) {
  const items = [], list = msgs.map(parse); let run = null;
  list.forEach((m, i) => {
    const bytes = [Uint8Array.from(msgs[i])];
    if (m?.kind === 'value' && m.module === 7 && m.param === 0) { run = { from: i, msgs: [] }; items.push({ key: `e${i}`, label: 'Program', object: 'program', run }); }
    if (run && (PLAYS.has(m?.kind) || m?.kind === 'askPreset')) { run.msgs.push(...bytes); return; } run = null;
    if (m?.kind === 'program') items.push({ key: `${m.bank ? 'f' : 'p'}${m.n}`, label: `${m.bank ? 'Factory' : 'Program'} ${m.n + 1}`, name: P.nameOf(m.data), object: 'program', data: m.data, msgs: bytes });
    else if (m?.kind === 'settings') items.push({ key: 'settings', label: 'Settings', name: '', object: 'settings', data: Uint8Array.from([...m.data, 0]), msgs: bytes });
    else items.push({ key: `x${i}`, label: describe(msgs[i]) || 'Other message', name: '', object: null, msgs: bytes });
  });
  return items.map(({ run: r, ...x }) => { if (!r) return x; const data = fromMessages(r.msgs.map(parse)); return { ...x, name: P.nameOf(data), data, msgs: r.msgs }; });
}
const PRESET_SIZE = new Map([...P.MODS.map((e) => [e.id, [5, e.params.length + 10]]), ...[0, 2, 3, 4, 5, 6].map((m) => [0x80 + m, [P.userPresets(m), P.PREAMP[m].rows.length + 8]]), [0xff, [20, 78]]]);
/** Why a message from a file does not go to the unit: only programs, user presets, settings and what a program that plays needs do. */
export function skipOnSend(raw) {
  if (!X.isRP20(raw)) return null; const m = parse(raw), p = m?.kind;
  if (PLAYS.has(p)) return p === 'modules' && !m.sets ? 'an answer of the unit' : null;
  if (p === 'program') return m.bank ? 'factory program(s): the unit does not store them' : null;
  if (p === 'settings') { const bad = X.badSettings(m.data); return bad ? `settings that would stop the ${UNIT} (${bad})` : null; }
  if (p === 'preset') { const x = PRESET_SIZE.get(m.id); return x && m.n < x[0] && m.data.length === x[1] ? null : 'empty or unknown user preset(s)'; }
  if (p === 'askSettings') return null;
  if (p === 'store') return m.n < N ? null : 'a store command with a wrong number';
  return `message(s) that are no program, preset or settings: they could restart or clear the ${UNIT}`;
}
async function completeDump(g) {
  return startTransfer(g, {
    title: 'Complete dump', text: 'The stored user programs, the user presets and the settings.', direction: 'read', exclusive: false, hold: false,
    run: async (io) => {
      const api = { g, ctx: g.ctx }, ch = chOf(g.ctx), out = [...X.settingsMessage(await X.readSettings(api), ch)], places = await X.storedPlaces(api), wanted = [...PRESET_SIZE].filter(([id]) => id !== 0xff).flatMap(([id, [n]]) => Array.from({ length: n }, (_, i) => [id, i])).concat(Array.from({ length: 5 }, (_, i) => [0xff, i]));
      const total = places.length + wanted.length; let n = 0, presets = 0; const step = (t) => { if (io.signal.aborted) throw new Error('Stopped.'); io.progress(n++, total, t); };
      for (const [id, i] of wanted) { step('User presets'); const m = await X.ask(api, X.askPreset(id, i, ch), (x) => x.kind === 'preset' && x.id === id && x.n === i); if (m.data.length && m.data[0]) { const b = X.msg(ch, 0x14, X.pairs([id, i, 1, m.data.length, ...m.data])); out.push(...b); io.tally(b.length); presets++; } }
      for (const i of places) { step(`Program ${i + 1}`); const raw = await X.request(api, X.msg(ch, 0x01, X.pairs([i, 0])), (m) => m.kind === 'program' && m.n === i, 8000); out.push(...raw); io.tally(raw.length); g.setSlotName?.('program', 0, i, P.nameOf(parse(raw).data)); }
      await g.host.library.put({ device: g.entry.id, name: `User programs, presets and settings ${new Date().toLocaleString()}`, bytes: Uint8Array.from(out), kind: 'sysex', notes: `${places.length} user programs, ${presets} user presets and the settings. Places that play their factory program are left out.` });
      g.emit?.('library'); return out.length;
    },
    done: (t) => `${UNIT} read (${t}): the user programs, the user presets and the settings are in the Branch Library.`,
  });
}

// ------------------------------------------------------------------ Head Library translator
// The effects become effects.reverb / delay / chorus / modulation / eq, the path that is on effects.distortion: values as
// fractions of their range, from the first effect of the kind that is on. The exact program goes into extra.
const FAMILY = 'digitech-rp20', KINDS = [['reverb', /Reverb|Echo/], ['chorus', /Chorus/], ['flanger', /Flang/], ['delay', /Delay/], ['phaser', /Phaser/], ['pitch', /Pitch|Detune|Harmony|Whammy/], ['eq', /EQ/]];
const kindOf = (e) => (e ? KINDS.find(([, re]) => re.test(e.name))?.[0] : null);
const RE = { time: /^(Decay|Time|Delay time)$/, pre: /^Pre-?delay/i, feedback: /^Feedback/, rate: /^Speed/, depth: /^Depth/, level: /^Effect level$/ };
const like = (e, re) => e.params.find((p) => !p.hidden && re.test(p.label)), valueAt = (d, k, p) => (p.time ? P.value(d, k, p.p - 1) << 8 | P.value(d, k, p.p) : P.value(d, k, p.p));
const putAt = (d, k, p, v) => { if (p.time) P.setValue(d, k, p.p - 1, v >> 8); P.setValue(d, k, p.p, v & 255); };
const drop = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)), DIRT = ['Warm Clean', 'Bright Clean', 'Dirty Tube', 'Saturated Tube'], FUZZ = ['Grunge', 'Fuzz', 'Overdrive', 'Heavy Sustain'];
export function toCommon(d) {
  const on = P.configOf(d).sizes.map((_z, k) => ({ k, e: P.moduleOf(d, k) })).filter((x) => P.value(d, x.k, 0) && P.known(d, x.k)), first = (t) => on.find((x) => kindOf(x.e) === t), effects = {};
  const frac = (x, re) => { const p = like(x.e, re); return p ? Math.min(1, valueAt(d, x.k, p) / Math.max(1, maxOf(p))) : undefined; }, rv = first('reverb'), dl = first('delay'), eq = first('eq');
  if (rv) effects.reverb = drop({ type: rv.e.name, time: frac(rv, RE.time) ?? 0.5, preDelay: frac(rv, RE.pre), level: frac(rv, RE.level) ?? 1 });
  if (dl) effects.delay = drop({ type: dl.e.name, time: frac(dl, RE.time) ?? 0.5, feedback: frac(dl, RE.feedback) ?? 0, level: frac(dl, RE.level) ?? 1 });
  for (const t of ['chorus', 'flanger', 'phaser']) { const x = first(t); if (x && !effects.modulation) effects.modulation = drop({ type: t.toUpperCase(), rate: frac(x, RE.rate) ?? 0.5, depth: frac(x, RE.depth) ?? 0.5, feedback: frac(x, RE.feedback), level: frac(x, RE.level) ?? 1 }); }
  if (effects.modulation?.type === 'CHORUS') effects.chorus = { ...effects.modulation }; if (eq) effects.eq = { type: eq.e.name, level: 1 };
  for (const [m, names] of [[4, FUZZ], [2, DIRT]]) if (!effects.distortion && P.row(d, START[m]) === 2 && P.preKnown(d, m)) effects.distortion = { type: names[P.row(d, START[m] + 2)] || '', drive: Math.min(1, P.row(d, START[m] + 3) / 100), level: Math.min(1, P.row(d, START[m] + 4) / 100) };
  return { model: 1, kind: 'effect', name: P.nameOf(d), effects, extra: { family: FAMILY, model: 'digitech-rp20', configuration: P.configOf(d).name, places: P.configOf(d).sizes.map((_z, k) => P.moduleOf(d, k).name), data: Array.from(d), match: hashBytes(d) } };
}
const byName = (z, re) => P.ALG[z].findIndex((m) => re.test(m.name));
export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push('Program (exact)'); return { data: Uint8Array.from(x.data, (v) => v & 255), report: tidy(r) }; }
  const fx = c?.effects || {}, on = (e) => e && (e.level ?? 1) > 0, mod = String(fx.modulation?.type || ''), want = [];
  if (on(fx.chorus) || (on(fx.modulation) && /CHORUS/i.test(mod))) want.push(['chorus', /^Dual Chorus$/, fx.chorus || fx.modulation]); else if (on(fx.modulation) && /FLANG/i.test(mod)) want.push(['flanger', /^Dual Flanger$/, fx.modulation]); else if (on(fx.modulation) && /PHASE/i.test(mod)) want.push(['phaser', /^Dual Phaser$/, fx.modulation]);
  if (on(fx.delay)) want.push(['delay', /^Delay$/, fx.delay]); if (on(fx.reverb)) want.push(['reverb', /^(Stereo )?Reverb$/, fx.reverb]);
  if (!want.length && !on(fx.distortion)) { r.dropped.push('No effect in the source sound: the program keeps its effects and values'); return { data: Uint8Array.from(base || init()), report: tidy(r) }; }
  const cfg = P.CONFIGS.find((q) => q.rec === (want.length > 2 ? 1 : 4)), d = P.make(cfg.v, c?.name || 'Program'), dirt = on(fx.distortion);
  want.forEach(([t, re, e], q) => {
    const z = cfg.sizes[q]; P.setAlgorithm(d, q, byName(z, re)); r.mapped.push(`Effect ${t}`); const y = P.moduleOf(d, q);
    const put = (rx, v, what) => { const p = like(y, rx); if (!p || typeof v !== 'number' || Number.isNaN(v)) return; putAt(d, q, p, Math.max(minOf(p), Math.round(Math.max(0, Math.min(1, v)) * maxOf(p)))); r.approximated.push(what); };
    put(RE.time, e.time, `${t} time`); put(RE.pre, e.preDelay, `${t} pre-delay`); put(RE.feedback, e.feedback === undefined ? undefined : e.feedback * 0.9, `${t} feedback`); put(RE.rate, e.rate, `${t} rate`); put(RE.depth, e.depth, `${t} depth`); put(RE.level, e.level, `${t} level`);
  });
  if (dirt) { const e = fx.distortion, t = String(e.type || ''), m = /tube|clean|blues/i.test(t) ? 2 : 4, a = m === 2 ? DIRT : FUZZ, i = a.indexOf(t); P.setRow(d, START[2], m === 2 ? 2 : 0); P.setRow(d, START[4], m === 4 ? 2 : 0); P.setRow(d, START[m] + 2, i >= 0 ? i : m === 2 ? 2 : /fuzz|rat/i.test(t) ? 1 : /grunge|metal/i.test(t) ? 0 : 2); P.setRow(d, START[m] + 3, Math.round(100 * Math.max(0, Math.min(1, e.drive ?? 0.5)))); r.mapped.push('Effect distortion'); }
  for (const k of Object.keys(fx)) if (!want.some(([w]) => w === k) && !['modulation', 'chorus', ...(dirt ? ['distortion'] : [])].includes(k)) r.dropped.push(`Effect ${k}`);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ definition
/** The first sound: the clean tube path, a delay and a reverb in a row. */
export function init() { const v = P.CONFIGS.find((c) => c.rec === 4).v, d = P.make(v, 'Init'); P.setAlgorithm(d, 0, byName(1, /^Stereo Delay$/)); P.setAlgorithm(d, 1, byName(1, /^Stereo Reverb$/)); return d; }
/** A configuration as blocks: each place with its size and what feeds it. */
export function drawConfig({ value }) {
  const c = P.CONFIGS[value]; if (!c) return blockChain([]); const who = (x) => ({ P: 'preamp', T: 'tube path', D: 'distortion path' })[x] || `effect ${x + 1}`;
  return blockChain([...c.sizes.map((z, k) => ({ label: `${k + 1} ${P.PLACE[z]}`, sub: `from ${[].concat(c.from[k]).map(who).join(', ')}` })), { label: 'Out', sub: `from ${c.out.map((k) => k + 1).join(', ')}` }]);
}
const STORE_TIME = 'It takes 1 to 2 minutes.';
const replaces = (n, d, ctx) => { const more = X.switchQuestion(d, ctx), now = ctx?.names?.program?.get?.(`0:${n}`); return `Store "${P.nameOf(d)}" as user program ${n + 1}? It replaces ${now ? `"${now}"` : 'what is there'}. ${STORE_TIME}${more ? ` ${more}` : ''}`; };
const liveNote = (ctx) => {
  const d = ctx?.data?.program, wait = d ? X.waiting(d) : [], more = wait.length ? ' Some values are those of a preset the editor has not read. Read preset values shows them.' : '';
  return (X.isLive(ctx, d) ? `Changes go to the program the ${UNIT} plays now. Its programs change only with Store.` : `The ${UNIT} does not play this program: changes stay in the editor. Send makes the unit play it, in 1 to 2 minutes; its stored programs stay as they are.`) + (d && P.linksOf(d).some((x) => x.source > 158 && x.source < 179) ? ' A linked footswitch is also set to Link in the settings of the unit, and then loads no program. Put back footswitches sets it as before.' : '') + more;
};
export const def = {
  unitSetup: [
    { name: 'SysEx Channel', value: 'The editor\'s MIDI channel', where: 'Utility key, then Parameter to the SysEx Channel page', need: 'reading and writing programs and settings.', required: true, more: 'It is 1 when the unit is new. The editor never changes it, because another channel would end the connection.' },
    { name: 'MIDI RcvChnl', value: 'The same channel, or all channels', where: 'Utility key, then Parameter to the MIDI channel page', need: 'loading a program from the editor.', required: true, more: 'Program changes and controllers use this channel. The Settings page can set it too.' },
  ],
  coverage: `Edits the ${UNIT}'s programs (15 configurations, every effect with its values and presets, both distortion paths, equalizers, compressor, gate, wah, 16 links, LFOs), the settings, footswitch banks and program maps. Reads the user and factory programs and stores user programs. OS 1.50. Checked with the unit's own OS in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x00, 0x00, 0x10], model: X.PRODUCT }, deviceId: false, identity: false, keyboard: false, minGap: 20, gapAfter: X.gapAfter, describe, recognise: X.isRP20, isOwn: X.isRP20, isRequest: X.isRequest,
  requests: [{ label: 'OS and the program that plays', bytes: (ctx) => X.msg(chOf(ctx), 0x28), timeout: 3000 }],
  completeDump, completeDumpTitle: 'Read the user programs, the user presets and the settings and save them in the Branch Library',
  skipOnSend, simulate: X.simulate, libraryItems, sendQuestion: X.sendQuestion,
  rewriteOnSend: (raw, ctx) => { const m = parse(raw); return m?.kind === 'links' && X.sendQuestion([raw], ctx) ? [X.msg(chOf(ctx), 0x11), raw] : null; }, // the settings before a link to a footswitch changes them
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: SIZE, init, fetch: X.readPlaying, receive: X.receive, params: programParams,
      sections: [{ key: 'effects', label: 'Effects' }, { key: 'preamp', label: 'Preamp' }, { key: 'output', label: 'Output' }, { key: 'links', label: 'Links' }],
      sendParam: X.sendParam, warning: liveNote,
      actions: [{ label: 'Read preset values', title: 'Read from the unit the values of the presets this program uses', available: (g) => { const d = g?.objectData?.program; return !!d && X.waiting(d).length > 0; },
        run: async (api) => { const d = Uint8Array.from(api.data), was = X.isLive(api.ctx, d); await X.readPresets(api, d); if (was) unit.mirror = Uint8Array.from(d); api.setData(d); } },
      { label: 'Put back footswitches', title: 'Set the footswitches that links changed as they were before', available: () => X.canPutBack(), run: async (api) => { await X.putBack(api); api.g?.emit?.('refresh'); } }],
      name: P.nameOf, setName: P.setName, nameField: { length: P.NAME, get: P.nameOf, set: (d, t) => { P.setName(d, t); return d; }, help: 'Up to 24 characters: letters, digits and symbols' },
      category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, cols: 4,
      target: { label: 'User program', title: 'The user program that Store overwrites', options: (ctx) => Array.from({ length: N }, (_, i) => [i, nameText(ctx, 0, i)]), value: () => unit.target, set: (v) => { unit.target = Number(v); } },
      namesFrom: ['program'], note: `Read shows the program the ${UNIT} plays, with the changes made on the unit. It needs a few seconds for each new effect: wait until the sending is done.`,
      toSyx: (d, ctx) => Uint8Array.from(fileMessages(d, chOf(ctx)).flatMap((m) => Array.from(m))),
      fromSyx: (msgs) => { const list = msgs.map(parse); return fromMessages(list) || list.find((m) => m?.kind === 'program')?.data || null; },
      sendAll: { label: 'Send', question: (d, ctx) => X.switchQuestion(d, ctx) || null, build: (d, ctx) => X.write(d, null, ctx) },
      generator: fxGenerator({
        params: programParams, alg: ['config', ...Array.from({ length: SLOTS }, (_, k) => `e${k}_alg`)], label: 'Configuration and algorithms',
        algOf: (d, p) => { const k = /^e(\d)_/.exec(p?.key || '')?.[1]; return k === undefined ? d[AT.config] : `${P.configOf(d).sizes[+k]}:${P.moduleOf(d, +k)?.index}`; },
        exclude: (p) => /_pre$/.test(p.key) || p.section === 'links' || (/^r\d+$/.test(p.key) && P.ROW[+p.key.slice(1)].preset) || ['r14', 'r16', 'r36', 'r38', 'r61', 'r62', 'r67'].includes(p.key), // presets, pedal positions, the master level
        note: `A result with new effects needs 1 to 2 minutes to reach the ${UNIT}. Its memory stays as it is.`,
      }),
      galleries: [{ key: 'configs', page: 'Configurations', icon: '▦', param: 'config', after: 'effects', note: 'The effects of each configuration; the small line says what feeds each one.', label: (v) => P.CONFIGS[v]?.name ?? '', draw: drawConfig }],
      slots: {
        label: 'Programs', banks: [[0, `User 1-${N}`], [1, `Factory 1-${N}`]], count: () => N, slotLabel: (_bank, i) => String(i + 1), writable: (bank) => bank === 0, name: P.nameOf,
        note: (bank) => (bank ? 'Built into the unit. Play needs a place for the program in the program map (Settings page).' : 'A user program that was never stored plays the factory program of its number.'),
        play: (api, bank, i) => X.play(api, bank, i),
        fetch: async (api, bank, i) => { const d = await X.readProgram(api, bank, i); if (!bank) unit.target = i; await X.play(api, bank, i, d).catch(() => {}); return d; },
        scanBank: (api, bank, onName, stop) => X.readNames(api, bank, onName, stop),
        store: (_bank, i, ctx, d) => X.write(d, i, ctx), storeQuestion: (_bank, i, ctx, d) => replaces(i, d, ctx),
      },
    },
    {
      key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: X.SYS + 1, notLive: true, mainlib: false, generator: false, namesFrom: ['program'], init: X.initSettings, fetch: X.readSettings, params: settingsParams, cols: 4,
      nameField: { label: 'Name', section: 'switches', card: 'Bank name', length: X.BANKNAME, help: 'The name of the bank shown below: up to 16 characters', get: (d) => String.fromCharCode(...d.slice(bankAt(d), bankAt(d) + X.BANKNAME).filter((c) => c >= 32 && c < 127)).trimEnd(),
        set: (d, t) => { const e = String(t).padEnd(X.BANKNAME); for (let i = 0; i < X.BANKNAME; i++) { const c = e.charCodeAt(i); d[bankAt(d) + i] = c >= 32 && c < 127 ? c : 32; } d[bankAt(d) + X.BANKNAME] = 0; return d; } },
      sections: [{ key: 'unit', label: 'Unit and MIDI' }, { key: 'switches', label: 'Footswitches' }, { key: 'map', label: 'Program map' }, { key: 'sent', label: 'Sent programs' }],
      toSyx: (d, ctx) => X.settingsMessage(d, chOf(ctx)), fromSyx: (msgs) => { const m = msgs.map(parse).find((x) => x?.kind === 'settings'); return m ? Uint8Array.from([...m.data, 0]) : null; },
      note: `Changes stay here until you send them. When settings arrive, the ${UNIT} loads its stored program again: changes that are not stored are lost.`,
      actions: [{ label: `Send to the ${UNIT}`, sends: true, title: 'Read the settings, write what differs, read them back', run: async (api) => { if (!(await api.confirm('Send the settings', `Write these settings into the ${UNIT}? Read them first, so that you change only what you want. The ${UNIT} then loads its stored program again: store your changes first.`, 'Send'))) return false; await X.sendSettings(api); return true; } }],
    },
  ],
  midiNotes: [
    'SysEx F0 00 00 10 <SysEx channel - 1> 4B <command> ... F7. A byte travels as two: bit 7, then bits 6-0.',
    'The editor asks for the playing program (23h, 28h, 5Ch, 5Eh, 64h), stored programs (01h), user presets (13h), memory (06h: names and preset values) and settings (11h). It sends values (18h), whole modules (24h), links and their sources (5Dh, 5Fh, 65h), the name (5Ah), Store (5Bh) and settings (12h).',
    'Commands 20h, 21h and 22h restart the unit or clear its memory, 02h, 30h, 40h, 41h and 47h write into its memory or sound processor, 48h replaces its whole memory and 55h presses its keys: the editor never sends them and leaves them out of dumps sent back.',
    'A program change loads a program through the program map. Controllers and channel pressure move the values linked to them. Notes do nothing.',
  ],
};
export const M = { def, P, X, unit, N, programParams, settingsParams, drawConfig, init, toCommon, fromCommon, fromMessages, skipOnSend, runSources };
export default def;

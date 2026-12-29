// Dynacord DRP 20 / DRP 20X (1980s stereo reverb and effects processor), host V4.2. Read from the host processor's program, run
// in an emulator (tools/dynacord/drp20/board.mjs); no unit was connected. Bytes, texts and messages: dynacord-drp20-data.js;
// docs/devices/dynacord-drp20.md.
//
// - The unit only receives (its transmitter is never on), so nothing is read back. A program sent goes into a user memory and
//   is heard once a program change selects it. So edits are heard through program 128, which is overwritten.
// - Programs sent from here are kept on this computer: that gives the memory list its names and lets Edit open them again.
// - The 100 factory programs can only be selected. Their settings come from the user's firmware (Load from firmware).
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { programChoices, programList } from '../generic/program-list.js';
import { blockChain } from './fx-blocks.js';
import { fxGenerator } from './fx-generator.js';
import { firmwarePresets, findRecords, withFirmware } from './firmware-presets.js';
import * as M from './dynacord-drp20-data.js';

const { upTo, PROGRAM, PROGRAMS, FACTORY, KINDS, ALGORITHMS } = M;
const UNIT = 'DRP 20', FAMILY = 'dynacord-drp20', SCRATCH = 127, KEPT = 'drp20Programs';
const three = (n) => String(n + 1).padStart(3, '0');
const called = (d) => M.nameOf(d).trim(); // (the unit's own names are centred with spaces)
const pc = (ctx, n) => Uint8Array.from([0xc0 | ((ctx?.channel ?? 0) & 15), n]);

// ------------------------------------------------------------------ what this session knows of the unit
const states = new WeakMap(); // by the open device's objects: { programs: what was sent into each memory, hear: edits are heard }
const stateOf = (ctx) => { const key = ctx?.data ?? ctx?.objectData ?? states; if (!states.has(key)) states.set(key, { programs: new Map(), hear: false }); return states.get(key); };
const heldBy = (ctx, n) => stateOf(ctx).programs.get(n);
function opened(g) {
  const s = stateOf(g);
  if (!g.demo) for (const [n, t] of Object.entries(g.host.device.value[KEPT] ?? {})) { try { const d = fromBase64(t); if (d.length === PROGRAM) s.programs.set(Number(n), d); } catch { /* not readable: not kept */ } }
  let timer = null;
  const save = () => { clearTimeout(timer); timer = null; if (!g.demo) g.host.device.update({ [KEPT]: Object.fromEntries([...s.programs].map(([n, d]) => [n, toBase64(d)])) }); };
  // every program that goes out, whatever sent it: edits, Store, a dump of the Branch Library
  g.offs.push(g.transport.on('traffic', (e) => {
    const m = e.dir === 'out' ? M.parse(e.data) : null;
    if (m?.kind !== 'program') return;
    const was = s.programs.get(m.n); s.programs.set(m.n, m.data);
    if (!was || called(was) !== called(m.data)) g.setSlotName('program', 0, m.n, called(m.data));
    timer ??= setTimeout(save, 1500);
  }));
  g.offs.push(() => { if (timer) save(); });
}

// ------------------------------------------------------------------ the settings of a program
const small = (t) => { const s = t.toLowerCase().replace(/\b(vco|hf)\b/g, (x) => x.toUpperCase()).replace(/ r$/, ' R').replace(/ l$/, ' L').replace(/ ([lr])(\d)$/, (_, a, b) => ` ${a.toUpperCase()} ${b}`); return s[0].toUpperCase() + s.slice(1); };
export function groupOf(name, alg) {
  if (/^ORIGINAL|^EFFECT/.test(name)) return 'Levels';
  if (/^(BASS|TREBLE)/.test(name)) return 'Tone';
  if (/^DELAY-(TIME|GAIN) .?\d$/.test(name)) return 'Taps';
  if (/CLUSTER (LEFT|RIGHT)|CLUSTER-TIME|BALANCE/.test(name)) return 'Clusters';
  if (/ECHO|VCO|HF-DAMP|DELAY-TIME (LEFT|RIGHT)/.test(name)) return 'Echo';
  if (alg >= 24) return 'Modulation';
  if (/^FEEDBACK/.test(name)) return 'Echo';
  if (/THRESHOLD O/.test(name)) return 'Freeze';
  if (/THRESHOLD|GATE-TIME/.test(name)) return 'Gate';
  if (/REFL|PRE-DELAY/.test(name)) return 'Reflections';
  return 'Reverb';
}
const HELP = {
  offset: 'How much later the reverb starts than the reflexions. Its range follows the reflex cluster and the pre-delay.',
  room: 'The volume of the room. A larger room leaves less time for the echo.',
  reflex: 'The pattern of the first reflexions. A larger one leaves less pre-delay.',
  gate: 'How long the gate stays open: 1 ms to 60 s',
  decay: 'How much is left of the sound each time it goes round: 0 dB does not die away',
};
const LAYOUT = ['Program', 'Levels', 'Tone', 'Echo', 'Taps', 'Clusters', 'Modulation', 'Reverb', 'Reflections', 'Freeze', 'Gate'];
/** One control per place, kind and card; the algorithm says which are there, and names them. */
function settingParams() {
  const found = new Map();
  ALGORITHMS.forEach(([, , slots], a) => slots.forEach((s) => {
    if (s[1] < 0) return;
    const group = groupOf(s[0], a), key = `${group.toLowerCase()}${s[1]}${s[2]}`;
    if (!found.has(key)) found.set(key, { key, group, slots: [] });
    found.get(key).slots[a] = s;
  }));
  return [...found.values()].map(({ key, group, slots }) => {
    const one = slots.find(Boolean), kind = one[2], K = KINDS[kind], timed = kind === 'time' || kind === 'offset';
    const now = (d) => slots[M.algOf(d)];
    const side = kind === 'level' && one[1] === 2 ? 0 : kind === 'level' && one[1] === 3 ? 1 : null;
    return {
      key, label: small(one[0]), group, section: 'settings',
      get: (d) => (now(d) ? M.shown(d, now(d)) : K.min ?? 0),
      set: (d, v) => { const s = now(d); if (!s) return; M.put(d, s, timed ? M.samples(v) : v); d.set(M.fit(d)); },
      min: kind === 'offset' ? -300 : K.min ?? 0, max: timed ? 1410 : Math.max(...slots.filter(Boolean).map(M.maxOf)),
      ...(K.options ? { options: K.options } : timed ? { unit: ' ms' } : K.format ? { format: K.format } : { unit: K.unit }),
      ...(K.parse ? { parse: K.parse } : {}),
      ...(HELP[kind] ? { help: HELP[kind] } : {}),
      dynamic: (d) => {
        const s = now(d);
        if (!s) return { hidden: true };
        const [min, max] = M.range(d, s);
        const off = side !== null && !M.originalPlays(d, side);
        return { label: small(s[0]), ...(K.options ? {} : { min, max }), ...(off ? { readOnly: true, help: `Off: Connection is ${M.CONNECTIONS[M.connection(d)][1]}` } : {}) };
      },
    };
  });
}
const flag = (key, label, bit, help) => ({ key, label, group: 'Program', section: 'settings', options: [[0, 'Off'], [1, 'On']], control: 'switch', get: (d) => (d[M.FLAGS] & bit ? 1 : 0), set: (d, v) => { d[M.FLAGS] = (d[M.FLAGS] & ~bit) | (v ? bit : 0); }, help });
export const params = [
  { key: 'alg', label: 'Algorithm', group: 'Program', section: 'settings', stored: true, options: ALGORITHMS.map(([n], i) => [i, `${i + 1} ${n}`]), relayout: true, get: M.algOf, set: (d, v) => { d.set(M.withAlgorithm(d, v)); }, help: 'Settings that the new algorithm has too keep their values' },
  { key: 'connection', label: 'Connection', group: 'Program', section: 'settings', options: M.CONNECTIONS, relayout: true, get: M.connection, set: M.setConnection, help: 'LOOP: no original (for a send and return). MONO SERIES: only the left original' },
  flag('mute', 'Mute', M.FLAG.mute, 'The program loads with MUTE on'),
  flag('effectOff', 'Effect off', M.FLAG.effectOff, 'The program loads with EFFECT OFF on'),
  flag('patches', 'Use controller patches', M.FLAG.patches, 'On: the unit loads the controller patches that name this program (page Controller patches)'),
  ...settingParams(),
];

// ------------------------------------------------------------------ hearing edits: program 128
const play = (d, ctx) => [M.programMsg(SCRATCH, d), pc(ctx, SCRATCH)];
const live = (d, ctx) => (stateOf(ctx).hear ? play(d, ctx) : null);
const WARN = `The ${UNIT} has no edit buffer over MIDI and cannot send a program back. The editor writes the program into user program ${three(SCRATCH)} and selects it. What ${three(SCRATCH)} holds now is lost.`;
async function hearOn(api) {
  if (!(await api.confirm('Hear edits', `${WARN} Each change is then sent the same way.`, 'Start'))) return false;
  stateOf(api.g).hear = true;
  api.send(play(api.g.objectData?.program ?? api.data, api.g.ctx));
  api.refresh?.();
  return true;
}

// ------------------------------------------------------------------ the factory programs, from the user's firmware
const FULL = [0, 1, 5]; // names of all 16 characters: none of them starts or ends with a space
const SIGNATURE = upTo(6).map((i) => (FULL.includes(i) ? Uint8Array.from(M.nameBytes(M.FACTORY_NAMES[i])) : null));
export const firmware = firmwarePresets({
  id: FAMILY, unit: UNIT, what: 'factory programs', file: "the DRP 20's host EPROM (64 KB)", size: PROGRAM * FACTORY,
  find: (b) => {
    const at = findRecords(b, SIGNATURE, PROGRAM);
    const all = at < 0 ? null : b.slice(at, at + PROGRAM * FACTORY);
    return all?.length === PROGRAM * FACTORY && upTo(FACTORY).every((i) => all[i * PROGRAM + M.ALG] < ALGORITHMS.length) ? all : null;
  },
});
const factoryOf = (i) => { const t = firmware.whole(); return t ? M.fit(t.subarray(i * PROGRAM, i * PROGRAM + PROGRAM)) : null; };

// ------------------------------------------------------------------ the translator
const u01 = (x, max) => Math.max(0, Math.min(1, x / max));
const gain = (v, zero) => (v ? 10 ** (Math.min(0, v - zero) / 20) : 0);
const toLevel = (x, zero) => (x > 0.0001 ? Math.max(1, Math.round(zero + 20 * Math.log10(Math.min(1, x)))) : 0);
const ECHO = ['ECHO DELAYTIME', 'DELAY-TIME LEFT', 'DELAY-TIME L1', 'DELAY-TIME 1', 'CLUSTER-TIME L'];
const any = (d, names) => names.map((n) => M.find(d, n)).find(Boolean);
function toCommon(data) {
  const d = M.fit(data), name = ALGORITHMS[M.algOf(d)][0], val = (...n) => { const s = any(d, n); return s ? M.shown(d, s) : null; };
  const effects = {}, tail = val('DECAY'), back = val('ECHO RETURN'), level = Math.max(val('EFFECT LEFT') ?? 0, val('EFFECT RIGHT', 'REVERB RETURN R') ?? 0);
  if (tail !== null) {
    effects.reverb = { type: M.find(d, 'PROPORTION') ? `${name} ${M.PROPORTIONS[val('PROPORTION')]}` : name, time: u01(tail, 100), level: gain(level, 80), damping: 1 - u01(val('HI-DAMP') ?? 25, 25) };
    const pre = val('PRE-DELAY'); if (pre !== null) { effects.reverb.preDelayMs = pre; effects.reverb.preDelay = u01(pre, 250); }
    const gate = M.find(d, 'GATE-TIME'); if (gate) effects.reverb.gateMs = M.shown(d, gate) + (gate[2] === 'ms1' ? 1 : 0);
  }
  const echo = any(d, ECHO);
  if (echo) { const ms = M.shown(d, echo), fb = val('ECHO FEEDBACK', 'FEEDBACK LEFT', 'FEEDBACK'); effects.delay = { type: name, ms, time: u01(ms, 1400), feedback: Math.abs((fb ?? 99) - 99) / 99, level: gain(back ?? (level || val('L ECHO RETURN') || 0), 80) }; }
  if (M.algOf(d) >= 24) effects.modulation = { type: M.algOf(d) === 24 ? 'FLANGER' : 'CHORUS', depth: u01(val('MODULATION DEPTH'), 100), rate: u01(val('MODULATION SPEED'), M.algOf(d) === 24 ? 200 : 100), feedback: Math.abs(val('FEEDBACK') - 99) / 99, level: gain(level, 80) };
  return { model: 1, kind: 'effect', name: called(d), effects, extra: { family: FAMILY, model: UNIT, algorithm: name, data: Array.from(d), match: hashBytes(d) } };
}
function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === PROGRAM) { r.mapped.push('Program (exact)'); return { data: c.name && c.name !== called(M.fit(x.data)) ? M.withName(M.fit(x.data), c.name) : M.fit(x.data), report: tidy(r) }; }
  const fx = c?.effects ?? {}, on = (e) => !!e && (e.level ?? 1) > 0, t = String(fx.reverb?.type ?? ''), mod = [fx.chorus, fx.modulation, fx.flanger].find(on);
  const reverb = on(fx.reverb), echo = on(fx.delay), gated = /gate|non ?lin/i.test(t), plate = /plate/i.test(t);
  const alg = reverb ? (gated ? (echo ? 20 : 19) : (echo ? 5 : 3) + (plate ? 0 : 1)) : echo ? 1 : mod ? (/flang/i.test(mod.type ?? (mod === fx.flanger ? 'flanger' : '')) ? 24 : 25) : null;
  if (alg === null) { r.dropped.push('No reverb, delay, chorus or flanger in the source: the program keeps its effect'); return { data: M.withName(M.fit(base?.length === PROGRAM ? base : M.initProgram()), c?.name ?? ''), report: tidy(r) }; }
  const d = M.withName(M.initProgram(alg), c.name ?? '');
  const put = (names, v, what) => { const s = any(d, names); if (!s || !Number.isFinite(v)) return; const [lo, hi] = M.range(d, s), w = Math.max(lo, Math.min(hi, Math.round(v))); M.put(d, s, s[2] === 'time' ? M.samples(w) : w); r.approximated.push(what); };
  if (reverb) {
    const secs = fx.reverb.seconds, room = /hall|church|cathedral/i.test(t) ? 130 : /chamber/i.test(t) ? 100 : 79;
    if (!gated) { put(['ROOM-SIZE'], room, 'Reverb type as algorithm and ROOM-SIZE'); }
    put(['DECAY'], Number.isFinite(secs) ? 100 - 25 / Math.max(0.3, secs) : 40 + 55 * (fx.reverb.time ?? 0.5), 'Reverb time as DECAY');
    put(['HI-DAMP'], 25 * (1 - (fx.reverb.damping ?? 0.1)), 'Reverb damping as HI-DAMP');
    put(['PRE-DELAY'], fx.reverb.preDelayMs ?? (fx.reverb.preDelay ?? 0) * 250, 'Pre-delay');
    if (Number.isFinite(fx.reverb.gateMs)) put(['GATE-TIME'], fx.reverb.gateMs - 1, 'Gate time');
    const l = toLevel(fx.reverb.level ?? 1, 80); put(['EFFECT LEFT'], l, 'Reverb level'); put(['EFFECT RIGHT'], l, 'Reverb level');
  }
  if (echo) {
    const ms = fx.delay.ms ?? (fx.delay.time ?? 0.25) * 1400, fb = 99 + 99 * Math.min(0.99, Math.abs(fx.delay.feedback ?? 0.2));
    put(['ECHO DELAYTIME', 'DELAY-TIME LEFT'], ms, 'Delay time'); if (!reverb) put(['DELAY-TIME RIGHT'], ms, 'Delay time');
    put(['ECHO FEEDBACK', 'FEEDBACK LEFT'], fb, 'Delay feedback'); if (!reverb) put(['FEEDBACK RIGHT'], fb, 'Delay feedback');
    const l = toLevel(fx.delay.level ?? 1, 80); put(reverb ? ['ECHO RETURN'] : ['EFFECT LEFT'], l, 'Delay level'); if (!reverb) put(['EFFECT RIGHT'], l, 'Delay level');
  }
  if (mod && !reverb && !echo) { put(['MODULATION DEPTH'], 100 * (mod.depth ?? 0.25), 'Modulation depth'); put(['MODULATION SPEED'], (alg === 24 ? 200 : 100) * (mod.rate ?? 0.1), 'Modulation speed'); put(['FEEDBACK'], 99 + 99 * Math.min(0.99, Math.abs(mod.feedback ?? 0)), 'Modulation feedback'); } else if (mod) r.dropped.push('Chorus or flanger: one algorithm at a time');
  for (const k of Object.keys(fx)) if (!['reverb', 'delay', 'chorus', 'modulation', 'flanger'].includes(k)) r.dropped.push(`Effect ${k}`);
  return { data: M.fit(d), report: tidy(r) };
}

// ------------------------------------------------------------------ the program page
const storeQuestion = (_b, i, ctx) => { const d = heldBy(ctx, i); return `Store into user program ${three(i)}? This replaces ${d ? `"${called(d)}"` : 'what is there'}. The ${UNIT} cannot send it back first.`; };
const program = {
  key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM, cols: 4, init: () => M.initProgram(), name: called, category: () => 'none', patchKinds: ['effect'],
  params, sections: [{ key: 'settings', label: 'Settings' }], layout: LAYOUT.map((group) => ({ group })),
  galleries: [{ key: 'algorithms', page: 'Algorithms', param: 'alg', after: 'settings', note: 'The effects of each algorithm. L and R: that channel only.', label: (_v, l) => l, draw: ({ value }) => blockChain([...(ALGORITHMS[value][1].length ? ALGORITHMS[value][1] : ['ORIGINAL'])]) }],
  nameField: { length: M.NAME, upper: true, chars: String.fromCharCode(...upTo(95).map((i) => 32 + i)).replace(/[a-z]/g, ''), get: M.nameOf, set: M.withName, send: live, help: 'Capitals, digits and the usual signs. A factory name can hold a letter with its point as one character' },
  note: `The ${UNIT} only receives MIDI. Hear edits plays every change through user program ${three(SCRATCH)}. Store keeps the program in another memory.`,
  warning: (ctx) => (ctx && stateOf(ctx).hear ? null : 'Changes stay in the editor until Hear edits, Send or Store.'),
  sendParam: (_p, _v, d, ctx) => live(d, ctx),
  sendAll: { label: 'Send', title: `Write user program ${three(SCRATCH)} and select it`, build: play, question: (_d, ctx) => (stateOf(ctx).hear ? null : `${WARN} Go on?`) },
  actions: [
    { label: 'Hear edits', title: `Play every change, through user program ${three(SCRATCH)}`, available: (g) => !stateOf(g).hear, sends: true, run: hearOn },
    { label: 'Stop hearing edits', title: 'Changes stay in the editor again', available: (g) => stateOf(g).hear, sends: false, run: (api) => { stateOf(api.g).hear = false; api.refresh?.(); } },
    { label: 'Init', title: 'A plain room reverb', run: (api) => { const d = M.initProgram(), out = live(d, api.g.ctx); api.setData(d); if (out) api.send(out); } },
  ],
  slots: {
    label: 'Programs', banks: [[0, 'User 001-128'], [1, 'Factory 001-100']], count: (b) => (b ? FACTORY : PROGRAMS), slotLabel: (_b, i) => three(i), name: called, local: true, namesOnOpen: false, needs: [], recallNeeds: 'pc', storeNeeds: 'sysex',
    names: (b, ctx) => (b ? M.FACTORY_NAMES : upTo(PROGRAMS).map((i) => { const d = heldBy(ctx, i); return d ? called(d) : ''; })),
    writable: (b) => b === 0,
    cannotRead: (b, i, ctx) => (b ? (firmware.own ? null : `The ${UNIT} does not send its factory programs. Click Load from firmware to edit them.`) : heldBy(ctx, i) ? null : `The ${UNIT} cannot send a program. Edit works for programs stored from this computer.`),
    fetch: async (api, b, i) => {
      const d = b ? factoryOf(i) : heldBy(api.ctx, i);
      if (!d) throw new Error(b ? 'Click Load from firmware first.' : `User program ${three(i)} was not stored from this computer.`);
      const out = live(d, api.ctx); if (out) api.send(out);
      return Uint8Array.from(d);
    },
    recall: (_b, i, ctx) => pc(ctx, i),
    store: (_b, i, _ctx, d) => M.programMsg(i, d),
    storeQuestion,
    note: (b) => (b ? `Play works while map 2 is selected as MIDI TO DRP CONV. on the ${UNIT}, with the entries it has after a reset. Select PROG-CHANGE FIX again before you send or hear edits.` : 'The names are those of programs sent from this computer.'),
  },
  toSyx: (d) => M.programMsg(SCRATCH, d),
  fromSyx: (msgs) => { for (const m of msgs) { const x = M.parse(m); if (x?.kind === 'program') return M.fit(x.data); } return null; },
  toCommon, fromCommon,
};
program.generator = fxGenerator({ params, layout: program.layout, alg: 'alg', depends: (p) => !['alg', 'connection', 'mute', 'effectOff', 'patches'].includes(p.key), exclude: ['mute', 'effectOff', 'patches', 'connection'], send: 'all' });

// ------------------------------------------------------------------ controller patches
const PART = 10;
/** The settings a patch can move, by the algorithm of the program it names (known when it was sent from here). */
export function targetOptions(d) {
  const slots = d ? M.slotsOf(d) : null;
  return upTo(20).map((i) => [i, slots ? (slots[i] ? `${i + 1} ${small(slots[i][0])}` : `${i + 1} (none in this algorithm)`) : i < 2 ? `${i + 1} ${small(ALGORITHMS[0][2][i][0])}` : `Setting ${i + 1}`]);
}
const programs = { object: 'program', values: [M.FREE, ...upTo(PROGRAMS)], label: (v) => (v === M.FREE ? 'Free' : three(v)), slot: (v) => (v === M.FREE ? null : [0, v]) };
const patchParams = upTo(M.PATCHES).flatMap((i) => {
  const at = i * M.PATCH, section = `p${Math.floor(i / PART)}`, group = `Patch ${i + 1}`, used = (o) => (d) => (d[at] === M.FREE ? { hidden: true } : o?.(d) ?? {});
  return [
    { key: `p${i}.program`, label: 'Program', group, section, offset: at, ...programList(programs), relayout: true, help: 'The user program the patch works in' },
    { key: `p${i}.source`, label: 'Source', group, section, offset: at + 1, options: M.SOURCES, dynamic: used() },
    { key: `p${i}.target`, label: 'Setting', group, section, offset: at + 3, options: targetOptions(null), dynamic: (d, ctx) => (d[at] === M.FREE ? { hidden: true } : { options: targetOptions(heldBy(ctx, d[at])) }), help: 'The names show once the program was sent from this computer' },
    { key: `p${i}.amount`, label: 'Amount', group, section, offset: at + 2, min: 0, max: M.AMOUNT_MAX, format: (v) => (v > 100 ? `+${v - 100}` : String(v - 100)), dynamic: used() },
  ];
});
const patches = {
  key: 'patches', page: 'Controller patches', icon: '⚙', label: 'Controller patches', size: M.PATCHES * M.PATCH, cols: 4, init: M.initPatches, mainlib: false, generator: false, notLive: true, namesFrom: ['program'],
  params: patchParams, sections: upTo(M.PATCHES / PART).map((i) => ({ key: `p${i}`, label: `${i * PART + 1}-${i * PART + PART}` })), layout: upTo(M.PATCHES).map((i) => ({ group: `Patch ${i + 1}` })),
  note: `60 patches for all programs together: a MIDI controller moves one setting of one user program. In that program, set Use controller patches to On.`,
  sendAll: { label: 'Send', title: 'Send all 60 patches', build: (d) => M.patchesMsg(d), question: () => `This replaces all 60 controller patches of the ${UNIT}. It cannot send them back first. Go on?` },
  toSyx: (d) => M.patchesMsg(d),
  fromSyx: (msgs) => { for (const m of msgs) { const x = M.parse(m); if (x?.kind === 'patches') return M.fitPatches(x.data); } return null; },
};

// ------------------------------------------------------------------ program change maps
const HALF = 64;
const entries = { object: 'program', values: [...upTo(PROGRAMS + FACTORY), M.FREE] };
const entryOptions = (ctx) => programChoices(ctx, { ...entries, label: (v) => (v < PROGRAMS ? `USER ${three(v)}` : M.entryName(v)), slot: (v) => (v < PROGRAMS ? [0, v] : null) });
const plain = entryOptions(null);
const mapParams = upTo(M.MAPS * 128).map((k) => {
  const m = k >> 7, n = k & 127, first = n - (n % 16);
  return { key: `m${m}.${n}`, label: `Program ${n + 1}`, group: `Map ${m + 1}: ${first + 1}-${first + 16}`, section: `m${m}${n < HALF ? 'a' : 'b'}`, offset: k, options: plain, dynamic: (_d, ctx) => (ctx?.names?.program?.size ? { options: entryOptions(ctx) } : {}), help: `What program change ${n + 1} selects while map ${m + 1} is on` };
});
const maps = {
  key: 'maps', page: 'Program change maps', icon: '▦', label: 'Program change maps', size: M.MAPS * 128, cols: 4, init: M.initMaps, mainlib: false, generator: false, notLive: true, namesFrom: ['program'],
  params: mapParams, sections: upTo(M.MAPS).flatMap((m) => [{ key: `m${m}a`, label: `Map ${m + 1}: 1-64` }, { key: `m${m}b`, label: `Map ${m + 1}: 65-128` }]), layout: [...new Set(mapParams.map((p) => p.group))].map((group) => ({ group })),
  note: `A map counts while it is selected as MIDI TO DRP CONV. on the ${UNIT}. The page starts with the maps of a unit after its reset.`,
  sendAll: { label: 'Send', title: 'Send all five maps', build: (d) => upTo(M.MAPS).map((m) => M.mapMsg(m, d)), question: () => `This replaces all five program change maps of the ${UNIT}. It cannot send them back first. Go on?` },
  actions: [{
    label: 'Send one map…', title: 'Send one of the five maps', sends: false,
    run: async (api) => {
      const f = await api.form('Send one map', [{ key: 'm', label: 'Map', type: 'select', value: '0', options: upTo(M.MAPS).map((m) => ({ value: String(m), label: `Map ${m + 1}` })) }], 'Send');
      if (!f || !(await api.confirm('Send one map', `This replaces map ${Number(f.m) + 1} of the ${UNIT}. It cannot send it back first. Go on?`, 'Send'))) return;
      api.send([M.mapMsg(Number(f.m), api.data)]);
    },
  }],
  toSyx: (d) => upTo(M.MAPS).flatMap((m) => Array.from(M.mapMsg(m, d))),
  fromSyx: (msgs) => { let d = null; for (const m of msgs) { const x = M.parse(m); if (x?.kind === 'map') (d ??= M.initMaps()).set(M.fitMaps(x.data).subarray(0, 128), x.n * 128); } return d; },
};

// ------------------------------------------------------------------ demo mode: the unit as its program acts (it never answers)
export function simulate({ channel = 0 } = {}) {
  const made = (i) => M.withName(M.initProgram(i % ALGORITHMS.length), `DEMO ${i + 1}`);
  const st = { programs: upTo(PROGRAMS).map(made), patches: M.initPatches(), maps: M.initMaps(), at: 0, playing: null };
  st.playing = st.programs[0].slice();
  return {
    state: st,
    handle(b) {
      if (b[0] === (0xc0 | channel)) { st.at = b[1]; st.playing = st.programs[st.at].slice(); return []; }
      const m = M.parse(b);
      if (m?.kind === 'program') st.programs[m.n] = m.data;
      if (m?.kind === 'patches') st.patches = m.data;
      if (m?.kind === 'map') st.maps.set(m.data, m.n * 128);
      return [];
    },
  };
}

// ------------------------------------------------------------------ messages
/** Why a message must not go to the unit, or null. */
export function neverSend(b) {
  if (b[0] === 0xff) return `A MIDI reset (FF) restarts the ${UNIT}.`;
  if (M.isOwn(b) && !M.parse(b)) return b[3] === 0x0b ? `This message makes the ${UNIT} run whatever its memory holds. It can hang or lose its programs.` : `This is not a whole program, patch or map message of the ${UNIT}. It can overwrite its working memory.`;
  return null;
}
function describe(b) {
  if (!M.isOwn(b)) return null;
  const m = M.parse(b);
  return m ? (m.kind === 'program' ? `${UNIT} user program ${three(m.n)}: ${called(m.data)}` : m.kind === 'patches' ? `${UNIT} controller patches` : `${UNIT} program change map ${m.n + 1}`) : `${UNIT} message that is not whole (never sent)`;
}
function libraryItems(msgs) {
  const out = []; let map = null;
  msgs.forEach((raw, i) => {
    const m = M.parse(raw), key = String(i);
    if (m?.kind === 'program') { const data = M.fit(m.data); out.push({ key, label: `User program ${three(m.n)}`, name: called(data), object: 'program', data, msgs: [raw] }); }
    if (m?.kind === 'patches') out.push({ key, label: 'Controller patches', name: '', object: 'patches', data: M.fitPatches(m.data), msgs: [raw] });
    if (m?.kind === 'map') { if (!map) out.push(map = { key, label: 'Program change maps', name: '', object: 'maps', data: M.initMaps(), msgs: [] }); map.data.set(M.fitMaps(m.data).subarray(0, 128), m.n * 128); map.msgs.push(raw); }
  });
  return out;
}
function sendQuestion(msgs) {
  const list = msgs.map(M.parse).filter(Boolean), n = new Set(list.filter((m) => m.kind === 'program').map((m) => m.n)).size, m = new Set(list.filter((x) => x.kind === 'map').map((x) => x.n)).size;
  const what = [n ? `${n} user program${n === 1 ? '' : 's'}` : '', list.some((x) => x.kind === 'patches') ? 'the controller patches' : '', m ? `${m} program change map${m === 1 ? '' : 's'}` : ''].filter(Boolean);
  return what.length ? `This replaces ${what.join(' and ')} of the ${UNIT}. It cannot send them back first. Go on?` : null;
}

const def = {
  coverage: `Edits all settings of the 26 algorithms, the controller patches and the five program change maps, and stores the 128 user programs. The ${UNIT} has no MIDI OUT: nothing is read back. Edits are heard through user program ${three(SCRATCH)}. Not covered, because only the panel sets them: the MIDI settings, mute and effect off triggers. Checked with the unit's own program V4.2 in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x30] }, deviceId: false, identity: false, deviceIds: ['dynacord-drp20'], keyboard: false,
  sendOnly: true, simulate, opened,
  link: ({ output = '' } = {}) => ({ key: 'din', label: `MIDI IN ("${output}")`, short: 'MIDI IN', can: ['sysex', 'cc', 'pc', 'notes'], note: `The ${UNIT} only receives: nothing comes back.` }),
  linkNeeds: { reply: `a MIDI OUT, which the ${UNIT} does not use` },
  // (it works a program change off in 20 ms and loses MIDI meanwhile; five times that for the sound processor's part, which the emulator does not have)
  gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 100 : M.isOwn(b) ? 10 : 0),
  unitSetup: [
    { name: 'MIDI-CONTROL', value: 'POLY and the channel selected here', where: 'the MIDI menu', required: true, need: 'everything this editor sends.', when: 'or OMNI', more: 'With MIDI-CONTROL OFF, the unit ignores MIDI.' },
    { name: 'MIDI TO DRP CONV.', value: 'PROG-CHANGE FIX', where: 'the MIDI menu', required: true, need: 'Hear edits, Send and Play.', more: 'With it, program changes select the user programs. A map works too if its program 128 selects user program 128, as maps 1, 4 and 5 do after a reset.' },
    { name: 'PARAM.', value: 'closed', where: 'press ENTER', required: true, need: 'Hear edits, Send and Play.', more: 'While a menu is open, the unit ignores program changes.' },
  ],
  recognise: (raw) => !!M.parse(raw), isOwn: M.isOwn, describe, libraryItems, sendQuestion, neverSend, skipOnSend: neverSend,
  objects: [program, patches, maps],
  midiNotes: [
    'F0 30 14 <what> <data> F7: 00 <0-127> a user program (44 bytes), 01 the controller patches (240 bytes), 02 <0-4> a program change map (128 bytes). Each byte goes as two: its low 7 bits, then its high bit.',
    'The unit sends nothing, and there is no message for one setting.',
    'Program change 1-128 selects a user program (PROG-CHANGE FIX), or the user or factory program that the selected map names.',
    'Controllers 0-31 and 64-95, pitch wheel, pressure, velocity and notes move settings through the controller patches.',
  ],
};
export default withFirmware(def, firmware, ['program']);
export const _test = { stateOf, play, program, patches, maps, factoryOf, opened, SCRATCH, small, groupOf };

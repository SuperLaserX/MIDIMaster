// Roland MKS-70 (Super JX rack). From the unit's own operating systems (1.08 and 1.03), run in an emulator;
// docs/devices/roland-mks70.md.
//
// - Two tones and a patch play at once; each setting has its own message (IPR), a whole tone or patch another (APR), a memory
//   place a third (BLD). It answers no request, but sends a patch and its two tones when a program change chooses it.
// - 1.03 puts single changes of tone B into tone A: tone B always goes whole. A whole patch sent with a CHROMATIC SHIFT below 0
//   plays at a wrong pitch: the shift goes once more by itself.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import { firmwarePresets, withFirmware } from './firmware-presets.js';
import * as T from './roland-jx-tone.js';
import * as S from './roland-superjx.js';

const { TONE, upTo } = T, { TONES, PATCHES, MODEL, SENT } = S, NAME = 'MKS-70';
const CTONE = 0x20, CPATCH = 0x30, HALVES = ['a', 'b'], DUMP = TONES + PATCHES;
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const PNAME = S.names(S.PNAME, T.CHARS);
/** The tone the page edits, and the two that play as far as they are known. */
const unit = { half: 'a', now: { a: null, b: null } };

// ------------------------------------------------------------------ messages
const head = (op, ch, level, part = 1) => [0xf0, 0x41, op, ch & 15, MODEL, level, part];
export const iprMsg = (ch, level, ...pairs) => [...head(0x36, ch, level), ...pairs, 0xf7];
export const toneMsg = (ch, half, d) => [...head(0x35, ch, CTONE, half === 'b' ? 2 : 1), ...S.sevens(T.tidyTone(d)), 0xf7];
/** A whole patch; the shifts below 0 again, which the whole one gets wrong. */
export const patchMsgs = (ch, w) => {
  const d = S.tidyPatch(w), low = [30, 39].filter((i) => d[i] & 64);
  return [[...head(0x35, ch, CPATCH), ...d.slice(0, SENT), 0xf7], ...(low.length ? [iprMsg(ch, CPATCH, ...low.flatMap((i) => [i, d[i]]))] : [])];
};
/** {op: 'whole', kind, half, data} | {op: 'change', kind, half, changes} | {op: 'place', kind, half, n} | {op: 'store', kind, i, data} | null */
export function parse(b) {
  if (!S.isOwn(b)) return null;
  const st = S.storeOf(b); if (st) return { op: 'store', ...st };
  const kind = { [CTONE]: 'tone', [CPATCH]: 'patch' }[b[5]], half = HALVES[b[6] - 1], body = Array.from(b.slice(7, -1));
  if (!kind || !half || (kind === 'patch' && half === 'b') || body.some((v) => v > 127)) return null;
  if (b[2] === 0x35) return body.length === (kind === 'tone' ? TONE : SENT) ? { op: 'whole', kind, half, data: kind === 'tone' ? T.tidyTone(body) : S.tidyPatch(body) } : null;
  if (b[2] === 0x36) return body.length && body.length % 2 === 0 ? { op: 'change', kind, half, changes: upTo(body.length / 2).map((i) => [body[2 * i], body[2 * i + 1]]) } : null;
  if (b[2] === 0x34 && body.length === 2) return { op: 'place', kind, half, n: body[0] };
  return null;
}
const changed = (x, d) => { const out = Uint8Array.from(d), size = x.kind === 'tone' ? TONE : SENT; for (const [n, v] of x.changes) if (n < size) out[n] = v; return x.kind === 'tone' ? T.tidyTone(out) : S.tidyPatch(out); };

// ------------------------------------------------------------------ what the unit sent
const states = new WeakMap();
/** The sounds of its memories as they came: 'tone' 0-49; 'patch' 0-63 internal, 64-127 cartridge. */
const stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x; if (!states.has(key)) states.set(key, { tone: new Map(), patch: new Map(), waiting: null }); return states.get(key); };
const placeOf = (kind, n) => (kind === 'tone' ? [0, n] : [n >> 6, n & 63]);
function keep(x, kind, n, d) {
  stateOf(x)[kind].set(n, d);
  x.setSlotName?.(kind, ...placeOf(kind, n), (kind === 'tone' ? T.getName(d) : S.patchName(d)).trim());
}
/** Follows the messages of a choice: gives (kind, place or null, data, half). A cartridge's patch plays the cartridge's tones. */
function follower(on) {
  const at = { tone: null, patch: null }; let bank = null;
  return (raw) => {
    const x = parse(raw); if (!x) return;
    if (x.op === 'store') on(x.kind, x.i, x.data, null);
    else if (x.op === 'place') { at[x.kind] = x.n; if (x.kind === 'patch') bank = x.n >> 6; } else if (x.op === 'whole') {
      const n = at[x.kind]; at[x.kind] = null;
      on(x.kind, n === null || (x.kind === 'tone' && (n >= TONES || bank !== 0)) ? null : n, x.data, x.half);
    }
  };
}
/** Listens until `take(kind, n, data, half)` gives true, or `first` / `next` ms pass; then whether anything came. */
function hear(g, take, { first, next, start = null }) {
  const tr = g?.transport, s = tr?.on ? stateOf(g) : null;
  if (!s) return Promise.reject(new Error('No MIDI input is open.'));
  if (s.waiting) return Promise.reject(new Error(`Already listening to the ${NAME}.`));
  s.waiting = true;
  return new Promise((resolve, reject) => {
    let timer = null, some = false, off = null;
    const end = () => { clearTimeout(timer); off?.(); s.waiting = null; resolve(some); };
    const wait = (ms) => { clearTimeout(timer); timer = setTimeout(end, ms); timer.unref?.(); };
    off = tr.on('sysex', follower((kind, n, d, half) => {
      some = true;
      if (half && kind === 'tone') unit.now[half] = d;
      if (n !== null) keep(g, kind, n, d);
      if (take(kind, n, d, half)) end(); else wait(next);
    }));
    wait(first);
    Promise.resolve().then(() => start?.()).catch((err) => { clearTimeout(timer); off(); s.waiting = null; reject(err); });
  });
}
const SILENT = `Nothing arrived. SYSTEM EXCLUSIVE and PATCH PROG CHANGE must be ON in the ${NAME}'s MIDI settings, and CONTROL CHANNEL the channel chosen here.`;
/** Chooses a patch and waits for it and its two tones. */
async function choose(g, n) {
  let patch = null, tones = 0;
  await hear(g, (kind, _n, d) => { if (kind === 'patch') patch = d; else tones++; return patch && tones >= 2; }, { first: 3000, next: 1000, start: () => g.client.send(Uint8Array.from([0xc0 | chOf(g.ctx), n])) });
  if (!patch) throw new Error(n > 63 ? `${SILENT} A cartridge must be in.` : SILENT);
  keep(g, 'patch', n, patch); // (a patch that came without its number)
  return patch;
}
const DUMPING = `On the ${NAME}: press WRITE, then MIDI, turn the dial until the display shows MIDI BULK DUMP, and press WRITE again`;
async function hearDump(api) {
  let count = 0;
  api.toast?.(`${DUMPING}.`, 'info', 20000);
  await hear(api.g, (_k, _n, _d, half) => { if (half === null) { count++; api.g.setBusy?.(1, `Bulk dump: ${count} of ${DUMP}`); } return count >= DUMP; }, { first: 120000, next: 8000, start: () => demo(api.g, (sim) => sim.panelDump()) }).finally(() => api.g.setBusy?.(0));
  if (!count) throw new Error(`Nothing arrived. SYSTEM EXCLUSIVE must be ON in the ${NAME}'s MIDI settings.`);
  if (count < DUMP) api.toast?.(`${count} of ${DUMP} sounds arrived.`, 'warn', 8000);
}
const demo = (g, f) => { const tr = g.transport; if (tr.sim?.panelDump && typeof tr._reply === 'function') f(tr.sim).forEach((m) => tr._reply(m, 40)); }; // demo mode: as if the buttons were pressed
/** The tone or patch playing: the unit sends it only when one is chosen. */
async function hearPlaying(api, kind) {
  let got = null;
  api.toast?.(`Choose a patch on the ${NAME} now: it sends it with its two tones.`, 'info', 15000);
  await hear(api.g, (k, _n, d, half) => { if (k === kind && (k === 'patch' || half === unit.half)) got = d; return !!got; }, { first: 60000, next: 3000, start: () => demo(api.g, (sim) => sim.panelPatch()) });
  if (!got) throw new Error(SILENT);
  return got;
}

// ------------------------------------------------------------------ pages
const fw = firmwarePresets({ id: 'roland-mks70', unit: NAME, what: 'preset tones', why: `The ${NAME} sends a preset only while it plays.`, file: `the ${NAME}'s program EPROM (ROM A, 32 KB)`, size: S.PRESETS * TONE, find: S.findPresets });
const preset = (i) => { const t = fw.tables(); if (!t) throw new Error(`Use Load from firmware for the presets, or choose a patch that plays this one.`); return T.tidyTone(t.subarray(TONE * i, TONE * i + TONE)); };
const PROTECT = 'The memory protect of the unit must be OFF, or nothing is stored.';
const halfOf = (d) => { unit.now[unit.half] = Uint8Array.from(d); };
const wholeTone = (d, ctx) => { halfOf(d); return toneMsg(chOf(ctx), unit.half, d); };
const wholePatch = (d, ctx) => patchMsgs(chOf(ctx), d);
const fromSyx = (kind) => (msgs) => { for (const m of msgs) { const x = parse(m); if ((x?.op === 'whole' || x?.op === 'store') && x.kind === kind) return x.data; } return null; };

const tone = {
  key: 'tone', page: 'Tone', icon: '◆', label: 'Tone', size: TONE, init: T.initTone, name: T.getName, params: S.TONE_PARAMS, cols: 3, layout: T.PG800, groupInfo: T.GROUP_INFO, autoLoad: false, fetchOnOpen: false, generator: true,
  target: { label: 'Tone', title: 'Which of the two tones of the patch to edit', options: () => [['a', 'Tone A'], ['b', 'Tone B']], value: () => unit.half, set: (v) => { unit.half = v === 'b' ? 'b' : 'a'; } },
  note: 'Every change is heard at once and stays out of the memory until you store it.',
  fetch: async (api) => { const have = unit.now[unit.half]; return have ? Uint8Array.from(have) : hearPlaying(api, 'tone'); },
  sendParam: (p, _v, d, ctx) => { halfOf(d); return unit.half === 'b' ? toneMsg(chOf(ctx), 'b', d) : iprMsg(chOf(ctx), CTONE, p.offset, d[p.offset]); },
  sendAll: { label: 'Send', title: `Play it on the ${NAME} without storing it`, build: wholeTone },
  receive: (raw, d) => {
    const x = parse(raw); if (x?.kind !== 'tone' || (x.op !== 'whole' && x.op !== 'change')) return null;
    const was = x.half === unit.half ? d : unit.now[x.half], now = x.op === 'whole' ? x.data : was && changed(x, was);
    if (!now) return null;
    unit.now[x.half] = now; return x.half === unit.half ? now : null;
  },
  toSyx: wholeTone, fromSyx: fromSyx('tone'),
  nameField: { length: T.NAME, chars: T.CHARS, get: T.getName, set: T.setName, send: wholeTone, help: 'Up to 10 capital letters, numbers, spaces and - . * / \\' },
  slots: {
    label: 'Tones', count: TONES, banks: [[0, 'Internal 1-50'], [1, 'Preset 51-100']], slotLabel: (b, i) => String(50 * b + i + 1), name: T.getName, namesOnOpen: false, needs: 'reply', storeNeeds: 'sysex',
    writable: (b) => b === 0, names: (b) => (b ? S.PRESET_NAMES : null),
    scanBank: async (api, _b, onName) => { await hearDump(api); for (const [i, d] of stateOf(api.g).tone) onName(i, T.getName(d).trim()); },
    scanNote: () => `After this: ${DUMPING}. All tones and patches arrive, about 25 seconds.`,
    fetch: async (api, b, i) => {
      if (b) return preset(i);
      const d = stateOf(api.g).tone.get(i); if (!d) throw new Error('Not read yet: use Read names, or get a patch that plays it.');
      return Uint8Array.from(d);
    },
    store: (b, i, ctx, d) => { if (b) return null; stateOf(ctx).tone.set(i, T.tidyTone(d)); return S.storeMsg(chOf(ctx), 'tone', i, T.tidyTone(d)); },
    storeQuestion: (_b, i) => `This replaces tone ${i + 1} on the ${NAME}. ${PROTECT} Patches that use it change too.`,
    note: (b) => (b ? 'Edit: from Load from firmware.' : 'Play one: choose it as TONE on the Patch page.'),
  },
  toCommon: T.toCommon, fromCommon: T.fromCommon,
};
const PARAMS = S.patchParams({ upper: ['A', 'A'], lower: ['B', 'B'], balance: 'A / B' });
/** The messages of one changed patch setting. */
const PAIRS = { bend: [23, 52] };
const patch = {
  key: 'patch', page: 'Patch', icon: '▤', label: 'Patch', kind: 'performance', size: S.PATCH, init: S.initPatch, name: S.patchName, params: PARAMS, cols: 2, layout: S.patchLayout('A', 'B', false), autoLoad: false, fetchOnOpen: false, generator: false, namesFrom: ['tone'],
  note: 'How the two tones are played. Choosing a TONE loads both from the memory again.',
  fetch: (api) => hearPlaying(api, 'patch'),
  sendParam: (p, _v, d, ctx) => {
    if (p.key === 'aTone' || p.key === 'bTone') { unit.now.a = unit.now.b = null; return wholePatch(d, ctx); } // a number alone changes no sound
    // 1.03 takes X-fade and T-voice only in a whole patch, which loads the tones again: theirs follow. Any mode but Dual ends both, so Dual goes by way of Split; the unit switches chase play off with it
    if (p.key === 'mode') return d[51] ? [...wholePatch(d, ctx), ...HALVES.filter((h) => unit.now[h]).map((h) => toneMsg(chOf(ctx), h, unit.now[h]))] : [...[...(d[24] ? [] : [1]), d[24]].map((v) => [24, v]), ...(d[50] ? [[50, 1]] : [])].map((x) => iprMsg(chOf(ctx), CPATCH, ...x));
    return iprMsg(chOf(ctx), CPATCH, ...(PAIRS[p.key] ?? [p.offset]).flatMap((n) => [n, d[n]]));
  },
  sendAll: { label: 'Send', title: `Play it on the ${NAME} without storing it`, build: (d, ctx) => { unit.now.a = unit.now.b = null; return wholePatch(d, ctx); } },
  receive: (raw, d) => { const x = parse(raw); return x?.kind !== 'patch' ? null : x.op === 'whole' ? x.data : x.op === 'change' ? changed(x, d) : null; },
  toSyx: wholePatch, fromSyx: fromSyx('patch'),
  nameField: { length: S.PNAME, chars: T.CHARS, get: PNAME.get, set: PNAME.set, send: (d, ctx) => iprMsg(chOf(ctx), CPATCH, ...upTo(S.PNAME).flatMap((i) => [i, d[i]])), help: 'Up to 18 capital letters, numbers, spaces and - . * / \\' },
  slots: {
    label: 'Patches', count: PATCHES, banks: [[0, 'Internal'], [1, 'Cartridge']], slotLabel: (b, i) => `${b ? 'C' : 'I'}-${S.patchLabel(i)}`, name: S.patchName, namesOnOpen: false, needs: 'reply', storeNeeds: 'sysex', recallNeeds: 'channel',
    writable: (b) => b === 0,
    scanBank: async (api, b, onName) => { for (const i of upTo(PATCHES)) onName(i, S.patchName(await choose(api.g, 64 * b + i)).trim()); },
    scanNote: () => `The ${NAME} chooses the 64 patches one after another, about 30 seconds, and stays on the last one.`,
    fetch: async (api, b, i) => { const d = await choose(api.g, 64 * b + i), now = unit.now[unit.half]; if (now) api.g.setObjectData?.('tone', Uint8Array.from(now)); return d; },
    recall: (b, i, ctx) => [0xc0 | chOf(ctx), 64 * b + i],
    store: (b, i, ctx, d) => { if (b) return null; const w = S.tidyPatch(d); stateOf(ctx).patch.set(i, w); return S.storeMsg(chOf(ctx), 'patch', i, S.pack(w)); },
    storeQuestion: (_b, i) => `This replaces patch I-${S.patchLabel(i)} on the ${NAME}. ${PROTECT}`,
    note: (b) => (b ? 'The cartridge is read only from here. Its patches bring their tones to the Tone page.' : 'Edit chooses the patch and brings its two tones to the Tone page.'),
  },
  toCommon: S.patchToCommon, fromCommon: S.patchFromCommon(false, T.CHARS),
};

// ------------------------------------------------------------------ the unit's side of the messages, for demo mode
function simulate() {
  const im = S.demoCart(), st = { ch: 0, tones: upTo(TONES).map((i) => S.cartTone(im, i)), patches: upTo(PATCHES).map((i) => S.unpack(S.cartPatch(im, i))), a: null, b: null, patch: null, at: 0 };
  const at = (n) => { if (n < TONES) return st.tones[n].slice(); try { return preset(n - TONES); } catch { return T.makeTone({ cutoff: 40 + n % 60 }, S.PRESET_NAMES[n - TONES]); } };
  const load = () => { st.a = at(st.patch[29]); st.b = at(st.patch[38]); };
  const u8 = (l) => l.map((m) => Uint8Array.from(m));
  const place = (level, part, n) => [...head(0x34, st.ch, level, part), n, 0, 0xf7];
  const pick = (n) => { st.at = n; st.patch = st.patches[n & 63].slice(); load(); return u8([place(CPATCH, 1, n), [...head(0x35, st.ch, CPATCH), ...st.patch.slice(0, SENT), 0xf7], place(CTONE, 1, st.patch[29]), toneMsg(st.ch, 'a', st.a), place(CTONE, 2, st.patch[38]), toneMsg(st.ch, 'b', st.b)]); };
  pick(0);
  return {
    state: st,
    panelPatch: () => pick(st.at),
    panelDump: () => u8([...st.patches.map((d, i) => S.storeMsg(st.ch, 'patch', i, S.pack(d))), ...st.tones.map((d, i) => S.storeMsg(st.ch, 'tone', i, d))]),
    handle(b) {
      if (b[0] === (0xc0 | st.ch)) return pick(b[1] & 127);
      const x = parse(b); if (!x || b[3] !== st.ch) return null;
      if (x.op === 'store') { if (x.kind === 'tone') st.tones[x.i] = x.data; else st.patches[x.i] = x.data; } else if (x.op !== 'place') {
        const k = x.kind === 'patch' ? 'patch' : x.half; st[k] = x.op === 'whole' ? x.data : changed(x, st[k]);
        if (k === 'patch' && x.op === 'whole') load();
      }
      return null;
    },
  };
}

// ------------------------------------------------------------------ monitor text, library
const nameOf = (kind, d) => (kind === 'tone' ? T.getName(d) : S.patchName(d)).trim();
const numberOf = (kind, n) => (kind === 'tone' ? String(n + 1) : `${n > 63 ? 'C' : 'I'}-${S.patchLabel(n & 63)}`);
function describe(raw) {
  if (!S.isOwn(raw)) return null;
  const x = parse(raw), ch = ` (channel ${(raw[3] & 15) + 1})`, what = x && (x.kind === 'tone' ? `tone${x.half ? ` ${x.half.toUpperCase()}` : ''}` : 'patch');
  if (!x) return `${NAME}: ${raw[2] >= 0x40 ? 'cartridge transfer' : 'message'}${ch}`;
  if (x.op === 'whole') return `${NAME} ${what} "${nameOf(x.kind, x.data)}"${ch}`;
  if (x.op === 'store') return `${NAME}: store ${what} ${numberOf(x.kind, x.i)} "${nameOf(x.kind, x.data)}"${ch}`;
  if (x.op === 'place') return `${NAME} ${what} ${numberOf(x.kind, x.n)} chosen${ch}`;
  const name = (n) => (x.kind === 'tone' ? (n < T.NAME ? `name character ${n + 1}` : T.PARAMS.find((p) => p.offset === n)?.shown) : n < S.PNAME ? `name character ${n + 1}` : ({ 51: 'X-FADE / T-VOICE', 52: 'BEND RANGE 12' }[n] ?? PARAMS.find((p) => p.offset === n)?.label)) ?? `setting ${n}`;
  return `${NAME} ${what}: ${x.changes.length > 8 ? `${x.changes.length} changes` : x.changes.map(([n, v]) => `${name(n)} ${v}`).join(', ')}${ch}`;
}
/** Each tone and patch once, one with a place in the internal memory as the message that stores it there. */
function libraryItems(msgs) {
  const out = [], where = new Map(); let k = 0;
  const add = (kind, n, data, raw) => {
    const mine = n !== null && n < (kind === 'tone' ? TONES : PATCHES), ch = raw[3] & 15, id = `${kind}${n}`;
    const item = { key: `m${k}`, label: `${kind === 'tone' ? 'Tone' : 'Patch'}${n === null ? '' : ` ${numberOf(kind, n)}`}`, name: nameOf(kind, data), object: kind, data, msgs: mine ? [S.storeMsg(ch, kind, n, kind === 'tone' ? data : S.pack(data))] : kind === 'tone' ? [raw] : patchMsgs(ch, data) };
    if (n !== null && where.has(id)) out[where.get(id)] = item; else { if (n !== null) where.set(id, out.length); out.push(item); }
  };
  let raw = null; const follow = follower((kind, n, d) => add(kind, n, d, raw));
  for (raw of msgs) { follow(raw); k++; }
  S.cartImages(msgs).forEach((im, i, all) => out.push(...S.cartItems(im, 0, `c${i}`, all.length > 1 ? `Cartridge ${i + 1},` : 'Cartridge')));
  return out;
}

const def = {
  simulate,
  coverage: `Edits both tones and the patch being played, live, with their names, and stores them. The ${NAME} answers no requests: the editor chooses a patch and it sends it. From its own operating systems (1.08 and 1.03); checked against those running in an emulator, not on a real ${NAME}.`,
  sysex: { manufacturer: [0x41] },
  deviceId: false, identity: false, // the messages carry the MIDI channel; no answer to an identity request or a data request
  deviceIds: compatibleIds('roland-mks70'),
  gapAfter: (b) => (b[0] === 0xf0 ? (b[2] === 0x37 ? 20 : b[2] === 0x35 && b[5] === CPATCH ? 150 : b[2] === 0x35 ? 40 : 10) : (b[0] & 0xf0) === 0xc0 ? 60 : 0),
  unitSetup: [
    { name: 'CONTROL CHANNEL', value: 'the channel chosen here', where: 'MIDI settings, 12 on the display', required: true, need: 'everything this editor does.' },
    { name: 'SYSTEM EXCLUSIVE', value: 'ON', where: 'MIDI settings, 14 on the display', required: true, need: 'editing, storing and reading.' },
    { name: 'PATCH PROG CHANGE', value: 'ON', where: 'MIDI settings, 13 on the display', required: true, need: 'choosing and reading patches.' },
    { name: 'CHANNEL A and CHANNEL B', value: 'other channels', where: 'MIDI settings, 21 and 31 on the display', need: 'the two tones to stay as the patch has them.', more: 'On the same channel a program change could choose a tone instead of a patch.' },
    { name: 'Memory protect', value: 'OFF', where: 'On the unit', need: 'storing.' },
  ],
  recognise: (raw) => ['whole', 'store'].includes(parse(raw)?.op) || !!S.blockOf(raw), isOwn: S.isOwn, isRequest: () => false,
  panelDump: { text: DUMPING.replace(/^On the MKS-70: /, ''), expect: DUMP, quiet: 5000 },
  sendItems: true, describe, libraryItems,
  rewriteOnSend: (raw, ctx) => (parse(raw) ? [Uint8Array.from(raw, (v, i) => (i === 3 ? chOf(ctx) : v))] : null),
  skipOnSend: (raw) => (S.isOwn(raw) && raw[2] >= 0x40 ? 'parts of a cartridge, whose sounds go one by one' : null),
  /** With sounds to store, only these go: the messages that chose them on the panel would only play them. */
  tidySend: (msgs) => (msgs.some((m) => parse(m)?.op === 'store') ? msgs.filter((m) => parse(m)?.op === 'store') : msgs.filter((m) => parse(m)?.op !== 'place')),
  sendQuestion: (msgs, ctx) => {
    const to = msgs.map(parse).filter((x) => x?.op === 'store');
    if (!to.length) return null;
    for (const x of to) stateOf(ctx)[x.kind].delete(x.i); // no longer what the unit holds
    const n = (kind) => new Set(to.filter((x) => x.kind === kind).map((x) => x.i)).size, say = [['tone', n('tone')], ['patch', n('patch')]].filter(([, c]) => c).map(([w, c]) => `${c} ${w}${c > 1 ? (w === 'patch' ? 'es' : 's') : ''}`);
    return `This replaces ${say.join(' and ')} in the memory of the ${NAME}. ${PROTECT} Go on?`;
  },
  objects: [tone, patch],
  midiNotes: [
    'Program change on the CONTROL CHANNEL: 1-64 the internal patches, 65-128 the cartridge\'s.',
    'Program change on CHANNEL A or B: tones 1-100 of that half.',
    'Aftertouch, volume and program change can be switched on and off for each tone in the MIDI settings.',
  ],
  _test: { stateOf, fw, unit },
};
withFirmware(def, fw, ['tone']);
export default def;

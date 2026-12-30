// Yamaha V50 (1989 workstation): 4-operator voices with an effect, performances of eight instruments, the settings, eight
// sequencer songs and the rhythm machine. The voice is the family's (yamaha-dx4.js) with 12 more bytes (121-132 of the
// editor's voice). Parameters: yamaha-v50-params.js; rhythm machine: yamaha-v50-rhythm.js; sequences in the YS200's form:
// yamaha-ys200-seq.js. Every message was run through the V1.03 program (tools/yamaha/check_v50.mjs); not checked on a unit.
//
//   F0 43 1n 12 pp vv F7   voice: VCED 00-5C (KVS 0-7 = 0..+7, 8-14 = -7..-1), 5D operator switches
//   F0 43 1n 13 pp vv F7   voice: ACED 00-16, after touch 17-1A, fixed range Hi / Lo 1B-1E, level scaling signs 1F, effect 21-27
//   F0 43 1n 10 pp vv F7   performance 00-6D; 10 6E n vv: its bytes 110 + n
//   F0 43 1n 10 7B b vv    settings: RAM 2280h + b (b < 40h), the sequencer's 22C4h + b - 4Fh (b >= 51h)
//   F0 43 1n 10 70 b vv    rhythm settings; 71 volumes and pans, 72 MIDI notes, 73 USER 1 and 2
//   F0 43 1n 10 7C/78/79/7A, 7D/7E, 7F   performance effects 1-4, micro tunings, program change table
//   F0 43 1n 10 76 kk vv   a panel key (KEY below), pressed (7F) and released (0). 38h restarts the V50: never sent.
//   F0 43 1n 24 07 g / 10 75 01 g   the 25 voices / performances the next bulk message carries

import { toast, confirmDialog } from '../../core/ui/dom.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { bulk, bulkHeader, parseBulk, dumpRequest, dumpRequestHeader } from './yamaha-dx-sysex.js';
import { buildDX4, packVoice4, unpackVoice4, voiceName4, VMEM4, ACED_AT, ACED4, AT_AT, OPON4, opBase4, acedBase4, fixHz } from './yamaha-dx4.js';
import { longChange, fxParams, mtParams, initMt, mtToCommon, mtFromCommon } from './yamaha-tx81z.js';
import { INIT } from './yamaha-ys200-base.js';
import { DX11_TEXTS } from './yamaha-dx11.js';
import { textAt } from './yamaha-dx-voice.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { barTicks } from '../generic/groove/model.js';
import { ctlLabel, ctlOfMessage, knobMessages } from './kurzweil-k2000-songgroove.js';
import { LCD_A00, byteName, charRange, changedAt } from '../generic/namefield.js';
import * as P from './yamaha-v50-params.js';
import * as R from './yamaha-v50-rhythm.js';
import * as S from './yamaha-ys200-seq.js';
import { PRESET_VOICES, PRESET_PERFORMANCES } from './yamaha-v50-presets.js';
import { keepOf, keepReads } from '../generic/groove/keep.js';

export const FIXRM = 121, LS_SIGN = 125, FX = 126, SIZE = 133;
export const VOICES = 'int-voices', PERFS = 'int-performances', RHYTHM = 'rhythm-memory';
const AT = 'LM  8023AE', AE = 'LM  8976AE', XE = 'LM  8073AE';
const PE = 'LM  8976PE', XP = 'LM  8073PE', PM = 'LM  8976PM', XM = 'LM  8073PM';
const S0 = 'LM  8976S0', S0B = 'LM  8023S0', S0C = 'LM  8073S0', S1 = 'LM  8976S1';
const SQ = 'LM  8073SQ', SS = 'LM  8073SS', RS = 'LM  8073RS', RI = 'LM  8073RI', K0 = 'LM  8073K0', K1 = 'LM  8073K1', RY = 'LM  8073RY';
const NAME_HELP = 'ASCII as the LCD shows it: ¥ for \\, → and ← for ~ and DEL';
const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const chOf = (ctx) => ctx?.channel ?? 0;

// ------------------------------------------------------------------ panel keys
export const KEY = { PERFORMANCE: 0, SINGLE: 1, INT: 2, CARD: 3, PRESET: 4, SEQ: 5, RHYTHM: 6, STOP: 9, START: 0x0a, JOB: 0x0c, P1: 0x0d, ZERO: 0x15, YES: 0x20, STORE: 0x34, COMPARE: 0x35 };
const key = (c, k, down) => longChange(c, 0x76, k, down ? 127 : 0);
export const press = (c, ...keys) => keys.flatMap((k) => [key(c, k, true), key(c, k, false)]);
const digits = (n) => [KEY.ZERO + Math.floor(n / 10), KEY.ZERO + (n % 10)];
/** Bank 0 INT, 1 PRESET. */
export const select = (c, mode, bank, i) => press(c, mode, bank ? KEY.PRESET : KEY.INT, ...digits(i));
export const selectSong = (c, i) => press(c, KEY.SEQ, KEY.ZERO + 1 + i);
/** The unit stores its edit buffer as its STORE key does: that one place. */
const storeKeys = (c, i) => [key(c, KEY.STORE, true), ...press(c, KEY.INT, ...digits(i)), key(c, KEY.STORE, false), ...press(c, KEY.YES)];
const protectOff = (c) => longChange(c, 0x7b, 8, 0);

// ------------------------------------------------------------------ messages
const body = (raw, header, size) => { const b = parseBulk(raw); return b?.ok && b.header === header && b.body.length === size ? Uint8Array.from(b.body) : null; };
const isBank = (raw) => { const b = parseBulk(raw); return !!(b?.ok && b.format === 4 && b.data.length === 32 * VMEM4); };
const headerOf = (raw) => parseBulk(raw)?.header ?? (R.parseRhythm(raw) ? RY : null);
const own = (raw) => /^LM {2}8073/.test(headerOf(raw) ?? '');
/** The 25 voices or performances the next bulk message carries, from the message before it. */
const groupOf = (raw) => (raw?.[0] === 0xf0 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0x10
  ? raw.length === 7 && raw[3] === 0x24 && raw[4] === 7 ? { voices: raw[5] } : raw.length === 8 && raw[3] === 0x10 && raw[4] === 0x75 ? { perfs: raw[6] } : null : null);
const PER = 25;
const pad = (d, n, fill = 0) => { const o = new Uint8Array(n).fill(fill); o.set(d.subarray(0, n)); return o; };

let base = null; // the family's own voice functions (buildDX4 extend)
export const init = () => { const d = pad(base.init(), SIZE); d[LS_SIGN] = 15; d[FX + 2] = 100; return d; };
const wide = (d121, more) => { const d = init(); d.set(d121.subarray(0, FIXRM)); if (more) d.set(more, FIXRM); return d; };
const kvsAt = (op) => opBase4(op) + 9;

/** A voice of the 32-voice message (128 bytes). */
export function fromMem(m) {
  const u = unpackVoice4(m);
  const d = wide(base.full(u.vced, u.aced, u.at));
  d[LS_SIGN] = 0;
  for (let k = 0; k < 4; k++) {
    if (m[10 * k + 9] & 0x20) d[13 * k + 9] = (m[10 * k + 6] & 7) ? 15 - (m[10 * k + 6] & 7) : 0;
    if (m[10 * k + 9] & 0x40) d[LS_SIGN] |= [1, 4, 2, 8][k];
    d[FIXRM + k] = (m[73 + 2 * k] >> 6) & 1;
  }
  d.set(m.subarray(94, 101), FX);
  return d;
}
export function toMem(d) {
  const m = packVoice4(d.subarray(0, 93), d.subarray(ACED_AT, ACED_AT + ACED4), d.subarray(AT_AT, AT_AT + 4));
  for (let k = 0; k < 4; k++) {
    const v = d[13 * k + 9];
    m[10 * k + 6] = (m[10 * k + 6] & 0x78) | (v > 7 ? 15 - v : v);
    m[10 * k + 9] |= (v > 7 ? 0x20 : 0) | (d[LS_SIGN] & [1, 4, 2, 8][k] ? 0x40 : 0);
    m[73 + 2 * k] |= (d[FIXRM + k] & 1) << 6;
  }
  m.set(d.subarray(FX, SIZE), 94);
  return m;
}
export const voiceMsgs = (c, d) => [
  bulkHeader(c, XE, [...d.subarray(FX, SIZE), ...Array(13).fill(0)]), bulkHeader(c, AT, [...d.subarray(AT_AT, LS_SIGN + 1), 0]),
  bulkHeader(c, AE, d.subarray(ACED_AT, AT_AT)), bulk(c, 3, d.subarray(0, 93)),
];
const wholeVoice = (c, d) => [...voiceMsgs(c, d), ...((d[OPON4] & 15) !== 15 ? [[0xf0, 0x43, 0x10 | c, 0x12, OPON4, d[OPON4] & 15, 0xf7]] : [])];
export const perfMsgs = (c, d) => [bulkHeader(c, XP, [...d.subarray(110, P.PERF_SIZE), ...Array(10).fill(0)]), bulkHeader(c, PE, d.subarray(0, 110))];
const voiceOf = (msgs) => {
  const v = msgs.findLast?.((m) => base.isV(m));
  if (!v) return null;
  const find = (h, n) => msgs.map((m) => body(m, h, n)).findLast(Boolean);
  const t = find(AT, 10), x = find(XE, 20);
  return wide(base.full(parseBulk(v).data, find(AE, ACED4) ?? null, t), t || x ? [...(t ? t.subarray(4, 9) : [0, 0, 0, 0, 15]), ...(x ? x.subarray(0, 7) : init().subarray(FX))] : null);
};
const perfOf = (msgs) => {
  const a = msgs.map((m) => body(m, PE, 110)).findLast(Boolean), x = msgs.map((m) => body(m, XP, 33)).findLast(Boolean);
  if (!a) return null;
  const d = P.initPerf(); d.set(a); if (x) d.set(x.subarray(0, 23), 110);
  return d;
};
const systemMsgs = (c, d) => [bulkHeader(c, S0C, [...d.subarray(36, 64), 0, 0, 0, 0]), bulkHeader(c, S0B, [...d.subarray(27, 36), ...Array(7).fill(0)]), bulkHeader(c, S0, d.subarray(0, 27))];
/** The settings with what the messages carry of them (null: nothing). */
const systemWith = (msgs, d0) => {
  const d = Uint8Array.from(d0 ?? P.initSystem());
  let any = false;
  for (const m of msgs) for (const [h, n, at, k] of [[S0, 27, 0, 27], [S0B, 16, 27, 9], [S0C, 32, 36, 28]]) { const b = body(m, h, n); if (b) { d.set(b.subarray(0, k), at); any = true; } }
  return any ? d : null;
};
const setupWith = (msgs, d0) => {
  const d = Uint8Array.from(d0 ?? initSetup());
  let any = false;
  for (const m of msgs) { const s = body(m, SS, 33), r = body(m, RS, 16); if (s) d.set(s, 0); if (r) d.set(P.rhythmFromWire(r), 33); any ||= !!(s || r); }
  return any ? d : null;
};
const initSetup = () => Uint8Array.from([...P.initSequencer(), ...P.initRhythm()]);
const keysWith = (msgs, d0) => {
  const d = Uint8Array.from(d0 ?? P.initKeys());
  let any = false;
  for (const m of msgs) [K0, K1].forEach((h, u) => { const b = body(m, h, 61); if (b) { d.set(b, 61 * u); any = true; } });
  return any ? d : null;
};

// ------------------------------------------------------------------ asking the unit
const NO_ANSWER = 'No answer from the V50. Check that Midi is on, that Device No. is this page\'s MIDI channel or all (MIDI page on the unit), and that its sequencer and rhythm are stopped.';
async function ask(api, bytes, match, timeout) {
  try {
    const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => match(raw), timeout: timeout ?? api.g.client.s.timeout + 1500 });
    return r.raw ?? r;
  } catch (e) { if (/^No reply from/.test(e?.message ?? '')) throw new Error(NO_ANSWER); throw e; }
}
async function collect(api, bytes, done, timeout) {
  const got = [];
  await ask(api, bytes, (r) => { got.push(r); return done(r, got); }, timeout);
  return got;
}
const askFor = async (api, header, size, timeout) => { let b = null; await ask(api, dumpRequestHeader(chOf(api.ctx), header), (r) => { b = body(r, header, size); return !!b; }, timeout); return b; };
const readVoice = async (api) => voiceOf(await collect(api, dumpRequestHeader(chOf(api.ctx), XE), (r) => base.isV(r)));
const readPerf = async (api) => perfOf(await collect(api, dumpRequestHeader(chOf(api.ctx), XP), (r) => !!body(r, PE, 110)));

/** Voices (100 x 128) or performances (100 x 97) out of the messages of a bank request, by the group before each. */
function voicesOf(msgs, into = new Uint8Array(100 * VMEM4)) {
  let g = 0;
  const groups = new Set();
  for (const m of msgs) {
    const s = groupOf(m)?.voices;
    if (s !== undefined) { g = s; continue; }
    if (!isBank(m)) continue;
    if (g >= 1 && g <= 4) into.set(parseBulk(m).data.subarray(0, PER * VMEM4), (g - 1) * PER * VMEM4);
    groups.add(g);
  }
  return { all: into, groups };
}
const PM_SIZE = 32 * 76, XM_SIZE = 32 * 25;
function perfsOf(msgs, into = new Uint8Array(100 * P.PERF_REC)) {
  let g = 0;
  const groups = new Set();
  for (const m of msgs) {
    const s = groupOf(m)?.perfs;
    if (s !== undefined) { g = s; continue; }
    const a = body(m, PM, PM_SIZE), x = body(m, XM, XM_SIZE);
    if (g > 3 || !(a || x)) continue;
    for (let i = 0; i < PER; i++) { const at = (g * PER + i) * P.PERF_REC; if (a) into.set(a.subarray(i * 76, i * 76 + 76), at); else into.set(x.subarray(i * 25, i * 25 + 21), at + 76); }
    if (a) groups.add(g);
  }
  return { all: into, groups };
}
const keep = (api, k, d) => { api.g.objectData[k] = d; api.g.loadedKeys?.add(k); return d; };
const cache = (ctx, k) => (ctx?.data?.[k] && ctx.loaded?.has?.(k) ? ctx.data[k] : null);
async function readBank(api, k, bytes, of, name, onName) {
  const { all } = of(await collect(api, bytes, (r, got) => of(got).groups.size === 4, 20000));
  for (let i = 0; i < 100; i++) onName?.(i, name(all, i));
  return keep(api, k, all);
}
const voiceName = (all, i) => textAt(all, i * VMEM4 + 57);
const perfName = (all, i) => textAt(all, i * P.PERF_REC + 66);
const readVoices = (api, onName) => readBank(api, VOICES, dumpRequest(chOf(api.ctx), 4), voicesOf, voiceName, onName);
const readPerfs = (api, onName) => readBank(api, PERFS, dumpRequestHeader(chOf(api.ctx), XM), perfsOf, perfName, onName);

// ------------------------------------------------------------------ voice
const TEXTS = {
  ...DX11_TEXTS, POLYMONO: ['poly', 'mono'], PORTA: ['Full Time Porta', 'Fingered Porta'], FIXMODE: ['ratio', 'fix'],
  L: { ...DX11_TEXTS.L, fix: 'MODE', fixrg: 'RANGE', fin: 'FINE', lfw: 'WAVE', lfs: 'SPD', lfd: 'DLY', sy: 'SYNC', pmd: 'PMD', amd: 'AMD', pms: 'PMS', su: 'FSW', mo: 'Mode', pbr: 'PBR', pm: 'Porta Mode', port: 'Porta Time', prN: ['PR1', 'PR2', 'PR3'], plN: ['PL1', 'PL2', 'PL3'] },
};
const LO_RANGES = ['1Hz', '2Hz', '4Hz', '7Hz', '14Hz', '25Hz', '50Hz', '100Hz'];
const loHz = (hz) => (hz < 16 ? '0.00' : (Math.floor(hz * 0.334) / 100).toFixed(2)); // the lowest range with CRS 0-3: 0.00

function voicePage(def, tools) {
  const o = def.objects.find((x) => x.key === 'voice');
  base = tools;
  const F = { ...o };
  const p = (k) => o.params.find((x) => x.key === k);
  for (let op = 1; op <= 4; op++) {
    const b = opBase4(op), a = ACED_AT + acedBase4(op), k = acedBase4(op) / 5, lo = FIXRM + k, bit = [1, 4, 2, 8][k];
    p(`op${op}_ar`).min = 1;
    Object.assign(p(`op${op}_kvs`), { max: 14, options: seq(15, (i) => [i < 7 ? i + 8 : i - 7, P.signed(i - 7)]) });
    Object.assign(p(`op${op}_ls`), {
      min: -99, max: 99, format: (v, d) => (v || !d ? P.signed(v) : '0'), sign: bit,
      get: (d) => (d[LS_SIGN] & bit ? -d[b + 5] : d[b + 5]),
      set: (d, v) => { d[b + 5] = Math.abs(v); if (v) d[LS_SIGN] = v < 0 ? d[LS_SIGN] | bit : d[LS_SIGN] & ~bit; },
      help: 'Level over the keyboard: minus falls towards the high keys, plus rises.',
    });
    const fixed = (d) => !!d[a];
    Object.assign(p(`op${op}_fixrg`), { dynamic: (d) => ({ hidden: !fixed(d), ...(d[lo] ? { options: P.opts(LO_RANGES) } : {}) }), help: 'The highest frequency of the range.' });
    // the frequencies of the low range (0.05 to 114 Hz)
    for (const [q, at, other] of [[`op${op}_crs`, b + 11, a + 2], [`op${op}_fin`, a + 2, b + 11]]) {
      const x = p(q), dyn = x.dynamic;
      x.dynamic = (d) => {
        const r = dyn(d);
        if (!fixed(d) || !d[lo]) return r;
        const hz = (v) => (at === b + 11 ? fixHz(v, d[other], d[a + 1]) : fixHz(d[other], v, d[a + 1]));
        return { ...r, options: r.options.map(([v]) => [v, `${loHz(hz(v))}Hz${at === b + 11 ? ` (${v})` : ''}`]) };
      };
    }
    o.params.splice(o.params.indexOf(p(`op${op}_fixrg`)), 0, { key: `op${op}_lo`, label: 'Fix', offset: lo, min: 0, max: 1, group: `OP${op} Oscillator`, section: `op${op}`, relayout: true, options: [[0, 'Hi'], [1, 'Lo']], dynamic: (d) => ({ hidden: !fixed(d) }), help: 'Hi: 8 Hz to 32 kHz, Lo: below 115 Hz.' });
  }
  p('op1_shft').hidden = true; p('ch').hidden = true; // the V50 always holds 0 there
  Object.assign(p('su'), { options: [[0, 'por'], [1, 'sus']], help: 'What the foot switch does: portamento or sustain.' });
  p('po').hidden = true;
  o.params.push({ key: 'ls_signs', label: 'Scaling signs', offset: LS_SIGN, min: 0, max: 15, group: 'Voice', section: 'voice', hidden: true }, ...P.effectParams(FX, 'fx', 'voice'));
  o.layout = [o.layout[0], { group: 'Effect' }, ...o.layout.slice(1)];
  const change = (c, g, n, v) => [0xf0, 0x43, 0x10 | c, g, n, v & 127, 0xf7];
  let group = 0;
  Object.assign(o, {
    size: SIZE, init, autoLoad: true, fetch: readVoice,
    note: 'Changes play at once in SINGLE mode. Store keeps the voice in one INT place.',
    sendParam: (q, v, d, ctx) => {
      const c = chOf(ctx);
      if (q.sign) return [change(c, 0x13, 0x1f, d[LS_SIGN]), change(c, 0x12, q.offset, d[q.offset])];
      return q.offset >= FX ? change(c, 0x13, 0x21 + q.offset - FX, d[q.offset]) : F.sendParam(q, v, d, ctx);
    },
    sendAll: { label: 'Send to edit buffer', title: 'Send the whole voice with its effect', build: (d, ctx) => wholeVoice(chOf(ctx), d) },
    toSyx: (d, ctx) => voiceMsgs(chOf(ctx), d),
    fromSyx: (msgs) => { const v = voiceOf(msgs); if (v) return v; const b = msgs.find(isBank); return b ? fromMem(parseBulk(b).data.subarray(0, VMEM4)) : null; },
    receive: (raw, d, ctx) => {
      const g = groupOf(raw)?.voices;
      if (g !== undefined) { group = g; return null; }
      const n = Uint8Array.from(d);
      const x = body(raw, XE, 20), t = body(raw, AT, 10);
      if (x) { n.set(x.subarray(0, 7), FX); return n; }
      if (t) { n.set(t.subarray(0, 9), AT_AT); return n; }
      if (raw.length === 7 && (raw[2] & 0xf0) === 0x10 && raw[3] === 0x13 && raw[4] >= 0x1b && (raw[2] & 15) === chOf(ctx)) {
        if (raw[4] <= 0x1f) n[FIXRM + raw[4] - 0x1b] = raw[5]; else if (raw[4] === 0x21) { if (raw[5] < 33) P.setEffect(n, FX, raw[5]); } else if (raw[4] > 0x21 && raw[4] <= 0x27) n[FX + raw[4] - 0x21] = raw[5]; else return null;
        return n;
      }
      if (isBank(raw)) {
        if (!ctx?.data || group < 1 || group > 4) return null;
        voicesOf([change(0, 0x24, 7, group), raw], ctx.data[VOICES] ??= new Uint8Array(100 * VMEM4));
        if (group === 4) { ctx.loaded?.add?.(VOICES); toast('100 INT voices received', 'good', 2000); }
        return null;
      }
      return F.receive(raw, d, ctx);
    },
    actions: [
      { label: 'Init', title: 'An initial voice without effect, not sent until you press Send', run: (api) => api.setData(init()) },
      { label: 'Get 100 voices', title: 'Read the INT voices from the V50', run: async (api) => { await readVoices(api, (i, name) => api.g.setSlotName('voice', 0, i, name)); api.toast('100 INT voices received', 'good', 2000); api.setData(Uint8Array.from(api.data)); } },
      { label: 'Compare', title: 'COMPARE: the V50 plays the stored voice instead of the edited one; press again to go back', run: (api) => api.send(press(chOf(api.ctx), KEY.COMPARE)) },
    ],
    slots: slots({ object: 'voice', mode: KEY.SINGLE, presets: PRESET_VOICES, key: VOICES, name: voiceName4, nameAt: voiceName, readAll: readVoices, read: readVoice, whole: (c, d) => voiceMsgs(c, d), put: (all, i, d) => all.set(toMem(d), i * VMEM4) }),
    toCommon: (d) => {
      const x = Uint8Array.from(d.subarray(0, FIXRM));
      const kvs = [1, 2, 3, 4].map((op) => d[kvsAt(op)]);
      [1, 2, 3, 4].forEach((op) => { if (x[kvsAt(op)] > 7) x[kvsAt(op)] = 0; }); // the other models have no falling sensitivity
      const c = F.toCommon(x);
      const more = Uint8Array.from([...kvs, ...d.subarray(FIXRM, SIZE)]);
      c.extra.v50 = toBase64(more);
      c.extra.match += `.${hashBytes(more)}`;
      const kind = P.effectKind(d[FX]), level = d[FX + 1] / 99 * d[FX + 2] / 100;
      if (kind === 'delay' || kind === 'reverb') c.effects = { [kind]: { type: P.EFFECTS[d[FX]].name, time: Math.min(1, d[FX + 4] / ((P.EFFECTS[d[FX]].params[0].values.length - 1) || 1)), level } };
      return c;
    },
    fromCommon: (c, b0) => {
      const { data, report } = F.fromCommon(c, b0 ? b0.subarray(0, FIXRM) : null);
      const d = wide(data);
      if (c?.extra?.v50) {
        const more = fromBase64(c.extra.v50);
        [1, 2, 3, 4].forEach((op, i) => { d[kvsAt(op)] = more[i]; });
        d.set(more.subarray(4, 4 + SIZE - FIXRM), FIXRM);
        report.mapped.push('the V50\'s own settings and the effect');
        return { data: d, report: tidy(report) };
      }
      const { reverb, delay } = c?.effects ?? {};
      const e = delay?.level > 0 && !(reverb?.level > delay.level) ? delay : reverb?.level > 0 ? reverb : null;
      if (e) {
        const n = e === delay ? 4 : 1;
        P.setEffect(d, FX, n);
        if (e.time !== undefined) d[FX + 4] = P.clamp(e.time * (P.EFFECTS[n].params[0].values.length - 1), 0, P.EFFECTS[n].params[0].values.length - 1);
        d[FX + 1] = P.clamp(e.level * 99, 0, 99);
        report.approximated.push(`${n === 4 ? 'Delay' : 'Reverb Hall'} as the voice's one effect`);
        report.dropped = report.dropped.filter((x) => x !== 'effects');
        if (c.effects.modulation || (reverb && delay)) report.dropped.push('the other effects');
      }
      return { data: d, report: tidy(report) };
    },
  });
}

/** The INT and PRESET places of voices or performances. */
function slots({ object, mode, presets, key: k, name, nameAt, readAll, read, whole, put }) {
  const what = object === 'voice' ? 'voice' : 'performance';
  return {
    label: object === 'voice' ? 'Voices' : 'Performances', banks: [[0, 'INT'], [1, 'PRESET']], count: 100, slotLabel: (b, i) => `${'IP'[b]}${P.two(i)}`,
    names: (b, ctx) => { if (b) return presets; const all = cache(ctx, k); return all ? seq(100, (i) => nameAt(all, i)) : null; },
    scannable: (b) => b === 0, scanBank: (api, _b, onName) => readAll(api, onName), name,
    note: (b) => (b ? `Edit and Play select the ${what} on the V50.` : `Edit and Play select the ${what} on the V50. Store writes that place only and turns Mem Protect INT off.`),
    recall: (b, i, ctx) => select(chOf(ctx), mode, b, i),
    fetch: async (api, b, i) => { api.send(select(chOf(api.ctx), mode, b, i)); return read(api); },
    writable: (b) => b === 0,
    store: (_b, i, ctx, d) => { const c = chOf(ctx), all = cache(ctx, k); if (all) put(all, i, d); return [...press(c, mode), ...whole(c, d), protectOff(c), ...storeKeys(c, i), ...select(c, mode, 0, i)]; },
  };
}

// ------------------------------------------------------------------ settings without a shared form
const FAMILY = 'yamaha-v50';
const rawToCommon = (kind, field) => (d) => ({ model: COMMON_MODEL, kind, extra: { family: FAMILY, model: 'V50', [field]: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } });
const rawFromCommon = (field, start, what) => (c) => {
  const report = emptyReport();
  const x = c?.extra?.[field] ? fromBase64(c.extra[field]) : null;
  if (x?.length === start().length) { report.mapped.push(`the whole ${what}`); return { data: x, report }; }
  report.dropped.push(`the source has no V50 ${what}: the initial one`);
  return { data: start(), report };
};
/** An object the V50 keeps as one bulk message. */
const simple = (header, size, o) => ({
  size, header,
  request: (ctx) => dumpRequestHeader(chOf(ctx), header), match: (r) => !!body(r, header, size), decode: (r) => body(r, header, size),
  sendAll: { memory: true, label: 'Send', title: `Send all of it to the V50 (replaces its ${o.label.toLowerCase()})`, build: (d, ctx) => [protectOff(chOf(ctx)), bulkHeader(chOf(ctx), header, d)] },
  toSyx: (d, ctx) => bulkHeader(chOf(ctx), header, d),
  fromSyx: (msgs) => msgs.map((m) => body(m, header, size)).find(Boolean) ?? null,
  receive: (raw) => body(raw, header, size),
  ...o,
});
const nameField = (at, length, more = {}) => ({ ...byteName({ at, length, map: LCD_A00 }), chars: charRange(32, 127, LCD_A00), help: NAME_HELP, ...more });
const choice = (key, label, options, value = 0) => ({ key, label, type: 'select', value: String(value), options: options.map(([v, l]) => ({ value: String(v), label: l })) });
const initAction = (start, title) => ({ label: 'Init', title: `${title}, not sent until you press Send`, run: (api) => api.setData(start()) });

// ------------------------------------------------------------------ performance
const PERF_NAME = nameField(100, 10, { keys: seq(10, (i) => `name${i + 1}`), send: (d, ctx, before) => changedAt(d, before, 100, 10).map((i) => longChange(chOf(ctx), i, d[i])) });
const perfChange = (c, o, d) => (o < 110 ? longChange(c, o, d[o]) : longChange(c, 0x6e, o - 110, d[o]));
const fitted = (d) => { const n = Uint8Array.from(d); if (n[97] !== 2) P.shareNotes(n); return P.noteRules(n); };
let perfGroup = 0;
const performance = {
  key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', size: P.PERF_SIZE, init: P.initPerf, params: P.PERFORMANCE, cols: 3,
  sections: [{ key: 'common', label: 'Common' }, ...seq(P.PARTS, (i) => ({ key: `part${i}`, label: `Inst ${i + 1}` }))],
  namesFrom: ['voice'],
  name: (d) => textAt(d, 100), setName: (d, n) => PERF_NAME.set(d, n), nameField: PERF_NAME,
  note: 'Changes play at once and put the V50 in PERFORMANCE mode. Store keeps the performance in one INT place.',
  fetch: readPerf,
  sendParam: (p, _v, d, ctx) => perfChange(chOf(ctx), p.offset, d),
  sendAll: { label: 'Send', title: 'Send the performance to the V50\'s edit buffer', build: (d, ctx) => [...press(chOf(ctx), KEY.PERFORMANCE), ...perfMsgs(chOf(ctx), fitted(d))] },
  toSyx: (d, ctx) => perfMsgs(chOf(ctx), d),
  fromSyx: (msgs) => { const d = perfOf(msgs); if (d) return d; const { all, groups } = perfsOf(msgs); return groups.size ? P.unpackPerf(all.subarray(0, P.PERF_REC)) : null; },
  receive: (raw, d, ctx) => {
    const g = groupOf(raw)?.perfs;
    if (g !== undefined) { perfGroup = g; return null; }
    const a = body(raw, PE, 110), x = body(raw, XP, 33);
    if (a || x) { const n = Uint8Array.from(d); if (a) n.set(a); else n.set(x.subarray(0, 23), 110); return n; }
    if (ctx?.data && (body(raw, PM, PM_SIZE) || body(raw, XM, XM_SIZE))) { perfsOf([longChange(0, 0x75, 1, perfGroup), raw], ctx.data[PERFS] ??= new Uint8Array(100 * P.PERF_REC)); if (perfGroup === 3 && body(raw, PM, PM_SIZE)) ctx.loaded?.add?.(PERFS); }
    return null;
  },
  actions: [
    initAction(P.initPerf, 'One instrument with all 16 notes'),
    { label: 'Get 100 performances', title: 'Read the INT performances from the V50', run: async (api) => { await readPerfs(api, (i, name) => api.g.setSlotName('performance', 0, i, name)); api.toast('100 INT performances received', 'good', 2000); api.setData(Uint8Array.from(api.data)); } },
  ],
  slots: slots({ object: 'performance', mode: KEY.PERFORMANCE, presets: PRESET_PERFORMANCES, key: PERFS, name: (d) => textAt(d, 100), nameAt: perfName, readAll: readPerfs, read: readPerf, whole: (c, d) => perfMsgs(c, fitted(d)), put: (all, i, d) => all.set(P.packPerf(fitted(d)), i * P.PERF_REC) }),
  multi: {
    page: 'MIDI channels', label: 'Instruments', count: P.PARTS, section: (i) => `part${i}`, partLabel: (i) => `Inst ${i + 1}`,
    on: (i, d) => (d[97] === 2 ? d[110 + 2 * i] : d[i * 12]) > 0,
    columns: [
      { label: 'MIDI channel', params: ['Receive Ch'], role: 'channel' }, { label: 'Notes', params: ['Max Notes', 'Reserved notes'] }, { label: 'Voice', params: ['Voice bank', 'Voice No.'], role: 'patch' },
      { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Output', params: ['Output'] }, { label: 'Effect', params: ['Effect'] },
      { label: 'Limit low', params: ['Limit low'] }, { label: 'Limit high', params: ['Limit high'] }, { label: 'NoteShift', params: ['NoteShift'] },
    ],
    note: 'The V50 plays 16 notes in all: Max Notes shares them out, and 0 silences an instrument. Lower one before raising another.',
  },
  toCommon: (d) => ({
    model: COMMON_MODEL, kind: 'performance', keyMode: 'multi',
    parts: seq(P.PARTS, (i) => { const b = d.subarray(i * 12, i * 12 + 12); return { on: (d[97] === 2 ? d[110 + 2 * i] : b[0]) > 0, channel: b[3] & 15, low: b[4], high: b[5], bank: b[1] ? 'preset' : 'internal', program: b[2], level: b[8] / 99, transpose: b[7] - 24, pan: [0, -1, 1, 0][b[9]] }; }),
    extra: { family: FAMILY, model: 'V50', v50perf: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d.filter((_, i) => i < 100 || i >= 110))) },
  }),
  fromCommon: (c) => {
    const d = P.initPerf(), r = emptyReport();
    if (c?.extra?.v50perf) { d.set(fromBase64(c.extra.v50perf).subarray(0, P.PERF_SIZE)); r.mapped.push('the whole performance'); return { data: d, report: r }; }
    const parts = (c?.parts || []).filter((p) => p && p.on !== false), used = parts.slice(0, P.PARTS);
    if (parts.length > P.PARTS) r.dropped.push(`${parts.length - P.PARTS} part(s) beyond the V50's eight`);
    for (let i = 0; i < P.PARTS; i++) {
      const b = i * 12, p = used[i];
      d[b] = p ? Math.floor(16 / used.length) + (i < 16 % used.length ? 1 : 0) : used.length ? 0 : d[b];
      if (!p) continue;
      if (Number.isInteger(p.channel)) d[b + 3] = P.clamp(p.channel, 0, 15);
      d[b + 4] = P.clamp(p.low ?? 0, 0, 127); d[b + 5] = Math.max(d[b + 4], P.clamp(p.high ?? 127, 0, 127));
      if (typeof p.level === 'number') d[b + 8] = P.clamp(p.level * 99, 0, 99);
      if (typeof p.transpose === 'number') { d[b + 7] = P.clamp(p.transpose, -24, 24) + 24; if (Math.abs(p.transpose) > 24) r.approximated.push(`Instrument ${i + 1}: transpose limited to two octaves`); }
      if (typeof p.pan === 'number') d[b + 9] = p.pan < -0.34 ? 1 : p.pan > 0.34 ? 2 : 3;
    }
    if (used.length) {
      r.mapped.push('Parts: channel, key range, level, transpose');
      r.approximated.push('Pan as left, both or right', 'The 16 notes shared equally', 'Voices left to choose (another instrument\'s program numbers do not apply)');
    }
    if (c?.effects && Object.keys(c.effects).length) r.dropped.push('Effects');
    if (c?.tempo) r.dropped.push('Tempo and arpeggio');
    return { data: d, report: tidy(r) };
  },
};

// ------------------------------------------------------------------ settings, tables, performance effects, micro tunings
const MESSAGE = nameField(P.MESSAGE, 16, { label: 'Message', group: 'Texts', help: `Shown at power on. ${NAME_HELP}`, keys: seq(16, (i) => `msg${i + 1}`), send: (d, ctx, before) => changedAt(d, before, P.MESSAGE, 16).map((i) => longChange(chOf(ctx), 0x7b, i, d[i])) });
const system = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: P.SYSTEM_SIZE, init: P.initSystem, params: P.SYSTEM, cols: 3,
  note: 'The V50\'s SETUP, MIDI and MEM PROTECT pages. Each change is sent as you make it.',
  name: (d) => textAt(d, P.MESSAGE, 16), nameField: MESSAGE,
  fetch: async (api) => systemWith(await collect(api, dumpRequestHeader(chOf(api.ctx), S0C), (r) => !!body(r, S0, 27))),
  sendParam: (p, _v, d, ctx) => longChange(chOf(ctx), 0x7b, p.offset, d[p.offset]),
  sendAll: { label: 'Send', title: 'Send all settings to the V50', build: (d, ctx) => [protectOff(chOf(ctx)), ...systemMsgs(chOf(ctx), d)] },
  toSyx: (d, ctx) => systemMsgs(chOf(ctx), d),
  fromSyx: (msgs) => systemWith(msgs),
  receive: (raw, d) => systemWith([raw], d),
  actions: [
    initAction(P.initSystem, 'The initial settings, Midi on and Device No. 1'),
    {
      label: 'Text…', title: 'The V50\'s 24 characters of text', run: async (api) => {
        const field = nameField(P.TEXT, 24);
        const r = await api.form('Text', [{ key: 't', label: 'Text (24 characters)', type: 'text', value: field.get(api.data).trimEnd(), maxlength: 24 }]);
        if (!r) return;
        const d = Uint8Array.from(api.data); field.set(d, r.t);
        api.setData(d); api.send(changedAt(d, api.data, P.TEXT, 24).map((i) => longChange(chOf(api.ctx), 0x7b, i, d[i])));
      },
    },
  ],
};
const programs = simple(S1, 256, {
  key: 'programs', page: 'Program changes', icon: '⇄', label: 'Program change table', init: P.initPrograms, params: P.PROGRAMS, cols: 4, namesFrom: ['voice', 'performance'],
  sections: seq(4, (i) => ({ key: `p${i}`, label: `PGM ${i * 32 + 1}-${i * 32 + 32}` })),
  note: 'What each received program change selects. Each change is sent as you make it.',
  sendParam: (p, _v, d, ctx) => { const n = p.offset >> 1; return longChange(chOf(ctx), 0x7f, n, d[2 * n], d[2 * n + 1]); },
  actions: [initAction(P.initPrograms, 'PGM 1-100 = I00-I99, 101-128 = P00-P27, as the V50\'s Init')],
  toCommon: rawToCommon('program-map', 'v50pgm'), fromCommon: rawFromCommon('v50pgm', P.initPrograms, 'program change table'),
});
// the V50's own first values of the four sets: delay and pan, then the chords (keys C to B, four notes each)
const FX_INIT = [
  [22, 24, 7, 99, 2, 0, 99,
    28, 31, 33, 36, 28, 31, 34, 36, 27, 31, 34, 36, 27, 31, 34, 36, 27, 29, 32, 36, 28, 31, 33, 36, 28, 31, 33, 36, 28, 31, 33, 36, 28, 31, 33, 36, 27, 29, 32, 36, 27, 29, 32, 36, 27, 30, 32, 36],
  [11, 24, 7, 99, 1, 0, 99,
    30, 33, 36, 27, 27, 33, 36, 30, 30, 33, 27, 36, 27, 30, 33, 36, 27, 30, 33, 36, 30, 33, 27, 36, 33, 27, 36, 30, 30, 33, 27, 36, 33, 30, 36, 27, 33, 30, 27, 36, 30, 33, 36, 27, 36, 30, 27, 33],
  [6, 20, 7, 99, 0, 1, 73,
    33, 24, 28, 38, 33, 24, 38, 28, 28, 33, 38, 24, 24, 28, 33, 38, 24, 33, 38, 28, 24, 33, 28, 38, 24, 33, 38, 28, 33, 28, 38, 24, 38, 33, 28, 24, 38, 33, 28, 24, 24, 38, 33, 28, 38, 33, 24, 28],
  [2, 27, 7, 96, 0, 1, 50,
    24, 34, 40, 45, 24, 40, 45, 34, 40, 45, 24, 34, 45, 34, 40, 24, 24, 40, 45, 34, 34, 40, 24, 45, 40, 45, 34, 24, 40, 24, 45, 34, 24, 45, 40, 34, 45, 24, 40, 34, 45, 34, 40, 24, 45, 24, 40, 34],
];
const FX_NUM = [0x7c, 0x78, 0x79, 0x7a];
const pefct = seq(4, (n) => {
  const start = () => Uint8Array.from(FX_INIT[n]);
  const params = fxParams().map((p) => (p.offset < 7 ? { ...p, group: p.offset < 4 ? `Delay ${n + 1}` : `Pan ${n + 1}`, ...(p.offset === 4 ? { options: P.opts(['LFO', 'vel', 'note']) } : p.offset === 5 ? { options: [[0, 'L→R'], [1, 'R→L']], help: undefined } : {}) } : { ...p, group: `Chord ${n + 1}` }));
  return simple(`LM  8976S${n + 2}`, 55, {
    key: `pefct${n + 1}`, page: `P.Effect ${n + 1}`, icon: '◎', label: `Performance effects ${n + 1}`, init: start, params, cols: 4,
    sections: [{ key: 'fx', label: 'Delay and pan' }, { key: 'chord', label: 'Chords' }],
    note: `Used by performances whose PFM effect is delay${n + 1}, pan${n + 1} or chord${n + 1}. Each change is sent as you make it.`,
    sendParam: (p, _v, d, ctx) => longChange(chOf(ctx), FX_NUM[n], p.offset === 4 ? 5 : p.offset === 5 ? 4 : p.offset, d[p.offset]), // 4 = Direction, 5 = Select, as the TX81Z
    actions: [initAction(start, 'The V50\'s own first values')],
    toCommon: rawToCommon('effects-setup', 'v50fx'), fromCommon: rawFromCommon('v50fx', start, 'performance effects'),
  });
});
const tunes = [12, 128].map((keys, n) => simple(`LM  MCRTE${n}`, 2 * keys, {
  key: n ? 'microtune-full' : 'microtune-oct', page: n ? 'Micro tune full' : 'Micro tune octave', icon: '♯', label: n ? 'Micro tuning (Full Kbd)' : 'Micro tuning (Octave)',
  init: () => initMt(keys), params: mtParams(keys), cols: 4,
  sections: n ? seq(11, (o) => ({ key: `o${o}`, label: `${P.noteName(o * 12)}-${P.noteName(Math.min(127, o * 12 + 11))}` })) : [{ key: 'oct', label: 'C3-B3' }],
  note: `For performances with Micro tune ${n ? 'Full Kbd' : 'Octave'}, in the instruments whose MicroTune is on. Each key is sent as you change it.`,
  sendParam: (p, _v, d, ctx) => { const k = p.offset >> 1; return longChange(chOf(ctx), 0x7d + n, k, d[2 * k], d[2 * k + 1]); },
  actions: [initAction(() => initMt(keys), 'Equal temperament')],
  toCommon: (d) => mtToCommon(d, keys), fromCommon: (c) => mtFromCommon(c, keys),
}));

// ------------------------------------------------------------------ sequencer: song setup and settings
const SONG_NAME = nameField(P.SONG_NAME, 8, { keys: seq(8, (i) => `name${i + 1}`), send: () => [] });
export const songName = (d) => SONG_NAME.get(d).trim();
const songMsg = (c, d) => bulkHeader(c, SQ, d);
const readSetup = (api) => askFor(api, SQ, P.SONG_SIZE);
const songLabel = (i) => `Song ${i + 1}`;
const song = {
  ...simple(SQ, P.SONG_SIZE, { label: 'Song setup' }), key: 'song', page: 'Song setup', icon: '♫', init: P.initSong, params: P.SONG, cols: 2, notLive: true, namesFrom: ['voice', 'performance'],
  layout: [{ group: 'Song' }, { group: 'Sound' }, { group: 'Tracks' }],
  name: songName, setName: (d, n) => SONG_NAME.set(d, n), nameField: SONG_NAME,
  note: 'Tempo, time, tracks and sound of a sequencer song; its notes are on the Sequencer page. The V50 takes a setup only into an empty song, so "Write to a song…" reads the song\'s notes, clears it and writes both.',
  sendAll: null,
  slots: {
    label: 'Songs', banks: [[0, 'Songs']], count: 8, slotLabel: (_b, i) => songLabel(i), names: () => null,
    scannable: () => true,
    scanBank: async (api, _b, onName) => { for (let i = 0; i < 8; i++) { api.send(selectSong(chOf(api.ctx), i)); onName(i, songName(await readSetup(api))); } },
    note: () => 'Reading a song selects it on the V50 (its SEQ page). To write one: "Write to a song…".',
    name: songName, recall: (_b, i, ctx) => selectSong(chOf(ctx), i),
    fetch: async (api, _b, i) => { api.send(selectSong(chOf(api.ctx), i)); return readSetup(api); },
  },
  actions: [{ ...initAction(P.initSong, 'An empty setup, not sent until you write it'), title: 'An empty setup, not sent until you write it to a song' }, {
    label: 'Write to a song…', title: 'Replace the setup of a song and keep its notes', run: async (api) => {
      const r = await api.form('Write to a song', [choice('n', 'Song', seq(8, (i) => [i, songLabel(i)]))]);
      if (!r) return;
      await writeSetup(api, Number(r.n), Uint8Array.from(api.data));
      api.toast(`${songLabel(Number(r.n))} written`, 'good', 2000);
    },
  }],
  toCommon: rawToCommon('song-setup', 'v50song'), fromCommon: rawFromCommon('v50song', P.initSong, 'song setup'),
};
/** A song with its Own setup on makes the V50 ask "with SETUP ?" or "Song only ?", and it takes no notes until told: F6, song only. */
const songOnly = (c, d) => (d[0] ? press(c, KEY.P1 + 5) : []);
/** A song's setup into its place; chosen again, the V50 plays by it. */
const storeSetup = (c, i, d) => [...selectSong(c, i), songMsg(c, d), ...selectSong(c, i)];

const rhythmByte = (c, o, v) => (o === 11 ? longChange(c, 0x7b, 0x7b, v) : o === 10 ? [longChange(c, 0x70, 10, v >= 100 ? 1 : 0), longChange(c, 0x70, 11, v % 100)] : longChange(c, 0x70, o > 10 ? o + 1 : o, v));
/** It takes a pattern number only while Rec is Real: switched there and back. */
const setupChange = (c, o, d) => (o < 33 ? longChange(c, 0x7b, 0x4f + o, d[o]) : o === 43 && d[46] ? [rhythmByte(c, 13, 0), ...rhythmByte(c, 10, d[43]), rhythmByte(c, 13, 1)] : rhythmByte(c, o - 33, d[o]));
const SETUP_PARAMS = [...P.SEQUENCER.map((p) => ({ ...p, section: 'seq' })), ...P.RHYTHM.map((p) => ({ ...p, offset: p.offset + 33, section: 'rhythm' }))];
const flat = (l) => l.flatMap((m) => (Array.isArray(m[0]) ? m : [m]));
const setup = {
  key: 'setup', page: 'Sequencer and rhythm setup', icon: '⚙', label: 'Sequencer and rhythm setup', size: 48, init: initSetup, params: SETUP_PARAMS, cols: 2,
  sections: [{ key: 'seq', label: 'Sequencer' }, { key: 'rhythm', label: 'Rhythm' }],
  note: 'Each change is sent as you make it.',
  fetch: async (api) => { const s = await askFor(api, SS, 33); const r = await askFor(api, RS, 16); return Uint8Array.from([...s, ...P.rhythmFromWire(r)]); },
  sendParam: (p, _v, d, ctx) => setupChange(chOf(ctx), p.offset, d),
  sendAll: { label: 'Send', title: 'Send the sequencer and rhythm settings', build: (d, ctx) => flat(SETUP_PARAMS.filter((p) => !p.readOnly).map((p) => setupChange(chOf(ctx), p.offset, d))) },
  toSyx: (d, ctx) => { const r = d.subarray(33); return [bulkHeader(chOf(ctx), SS, d.subarray(0, 33)), bulkHeader(chOf(ctx), RS, [...r.subarray(0, 9), r[9] >> 7, r[9], r[10], ...r.subarray(11, 15)])]; },
  fromSyx: (msgs) => setupWith(msgs), receive: (raw, d) => setupWith([raw], d),
  actions: [initAction(initSetup, 'Click for recording, internal sync'), {
    label: 'Rhythm song names…', title: 'Rename the eight rhythm songs', run: async (api) => {
      const mem = await readRhythm(api);
      const f = nameField(0, 8);
      const open = R.openArea(mem);
      const r = await api.form('Rhythm song names', open.songs.map((s, i) => ({ key: `s${i}`, label: songLabel(i), type: 'text', value: f.get(Uint8Array.from(s.name)).trimEnd(), maxlength: 8 })));
      if (!r) return;
      await editRhythm(api, (a) => a.songs.forEach((s, i) => { const d = new Uint8Array(8); f.set(d, r[`s${i}`] ?? ''); s.name = [...d]; }));
      api.toast('Rhythm song names sent', 'good', 2000);
    },
  }, {
    label: 'Pattern time…', title: 'The time signature of a rhythm pattern', run: async (api) => {
      const r = await api.form('Pattern time', [
        choice('n', 'Pattern', P.patternOptions.slice(0, 100)), choice('b', 'Time', P.BEATS.map(([n, d], i) => [i, `${n}/${d}`]), 3),
      ]);
      if (!r) return;
      await editRhythm(api, (a) => {
        const p = R.toPattern(a.patterns[Number(r.n)]), bars = a.patterns[Number(r.n)].bars;
        p.timeSig = P.BEATS[Number(r.b)]; p.length = barTicks(p) * bars;
        a.patterns[Number(r.n)] = R.fromPattern(p);
      });
      api.toast('Pattern sent; notes past its new end are gone', 'good', 2500);
    },
  }],
};
const instruments = simple(RI, P.KIT_SIZE, {
  key: 'instruments', page: 'Rhythm instruments', icon: '◍', label: 'Rhythm instruments', init: P.initKit, params: P.KIT, cols: 4,
  sections: seq(4, (i) => ({ key: `i${i}`, label: `${R.INSTRUMENTS[i * 16]} - ${R.INSTRUMENTS[Math.min(60, i * 16 + 15)]}` })),
  note: 'Volume, pan and MIDI note of the 61 rhythm sounds. Each change is sent as you make it.',
  sendParam: (p, _v, d, ctx) => (p.offset < 122 ? longChange(chOf(ctx), 0x71, p.offset, d[p.offset]) : longChange(chOf(ctx), 0x72, p.offset - 122, d[p.offset])),
  actions: [initAction(P.initKit, 'Middle volume and pan, notes C1 to C6')],
  toCommon: rawToCommon('drum-map', 'v50kit'), fromCommon: rawFromCommon('v50kit', P.initKit, 'rhythm instruments'),
});
const rhythmKeys = {
  key: 'rhythm-keys', page: 'Rhythm keys', icon: '⌨', label: 'Rhythm keys', size: P.KEYS_SIZE, init: P.initKeys, params: P.KEYS, cols: 4,
  sections: [{ key: 'u0', label: 'USER 1' }, { key: 'u1', label: 'USER 2' }],
  note: 'Which sound each key plays with Assign USER 1 or USER 2 (Sequencer and rhythm setup). Each change is sent as you make it.',
  fetch: async (api) => { const a = await askFor(api, K0, 61); const b = await askFor(api, K1, 61); return Uint8Array.from([...a, ...b]); },
  sendParam: (p, _v, d, ctx) => longChange(chOf(ctx), 0x73, p.offset, d[p.offset]),
  sendAll: { memory: true, label: 'Send', title: 'Replace both key tables of the V50', build: (d, ctx) => [protectOff(chOf(ctx)), ...keyMsgs(chOf(ctx), d)] },
  toSyx: (d, ctx) => keyMsgs(chOf(ctx), d), fromSyx: (msgs) => keysWith(msgs), receive: (raw, d) => keysWith([raw], d),
  actions: [initAction(P.initKeys, 'The sounds in order from C1')],
  toCommon: rawToCommon('drum-map', 'v50keys'), fromCommon: rawFromCommon('v50keys', P.initKeys, 'rhythm keys'),
};
const keyMsgs = (c, d) => [bulkHeader(c, K0, d.subarray(0, 61)), bulkHeader(c, K1, d.subarray(61))];

// ------------------------------------------------------------------ rhythm memory: read whole, written whole
async function readRhythm(api) {
  let m = null;
  await ask(api, dumpRequestHeader(chOf(api.ctx), RY), (r) => { m = R.parseRhythm(r); return !!m; }, 20000);
  if (!m.ok) throw new Error('The rhythm memory arrived damaged (checksum). Read it again.');
  keepOf(api.g).set('rhythm', m.bytes);
  return keep(api, RHYTHM, m.bytes);
}
/** Change something in the rhythm memory: read it, send it back changed, compare. */
async function editRhythm(api, change) {
  const a = R.openArea(await readRhythm(api));
  change(a);
  const next = R.closeArea(a);
  api.send([protectOff(chOf(api.ctx)), R.rhythmMessage(chOf(api.ctx), next)]);
  await api.g.client.drain?.();
  const now = await readRhythm(api);
  if (now.length !== next.length || now.some((b, i) => b !== next[i])) throw new Error('The V50 did not take the rhythm memory. Stop its sequencer and rhythm and send again.');
}

// ------------------------------------------------------------------ sequencer songs
const readSeq = async (api) => {
  let s = null;
  await ask(api, dumpRequest(chOf(api.ctx), 0x0a), (r) => { s = S.parseSeqMessage(r); return !!s; }, 40000);
  if (!s.ok) throw new Error('The song arrived damaged (checksum). Read it again.');
  return s.bytes;
};
const seqPattern = (bytes, d, i) => {
  const p = S.toPattern(bytes, { timeSig: P.BEATS[d[1]] ?? [4, 4], tempo: P.tempoOf(d), name: songName(d) });
  return { ...p, v50song: i, parts: p.parts.map((x, t) => ({ ...x, channel: d[12 + t] > 15 ? null : d[12 + t] })) };
};
/** The V50 keeps even ticks (48 a quarter note). */
const even = (p) => ({ ...p, events: p.events.map((e) => ({ ...e, tick: 2 * Math.round(e.tick / 2) })) });
export const seqBytes = (p) => S.fromPattern(even(p));
const eventList = (bytes) => S.toPattern(bytes).events.map((e) => JSON.stringify(e)).sort().join();
/** Setup and notes into song i: the V50 takes them only while the song is empty (JOB, Song, GO, yes clears it). */
async function putSong(api, i, d, bytes, full) {
  const c = chOf(api.ctx);
  api.send(protectOff(c));
  if (full) {
    api.send([...press(c, KEY.JOB, KEY.P1 + 2, KEY.P1 + 5, KEY.YES), ...selectSong(c, i)]);
    if (S.decodeTracks(await readSeq(api)).length) throw new Error(`The V50 did not clear song ${i + 1}. Stop its sequencer and send again.`);
  }
  api.send([...storeSetup(c, i, d), ...songOnly(c, d), ...(bytes.length ? [S.seqMessage(c, bytes)] : [])]);
  await api.g.client.drain?.();
  if (eventList(await readSeq(api)) !== eventList(bytes)) throw new Error(`Song ${i + 1} did not arrive whole: the V50's sequencer memory may be full.`);
  const now = await readSetup(api);
  if (now.some((b, k) => b !== d[k])) throw new Error(`The V50 did not take the setup of song ${i + 1}. Stop its sequencer and send again.`);
}
/** The song as it is on the unit, selected: { d, bytes }. */
async function openSong(api, i) {
  const c = chOf(api.ctx);
  api.send(selectSong(c, i));
  const d = await readSetup(api);
  api.send(songOnly(c, d));
  return { d, bytes: await readSeq(api) };
}
const notQuiet = () => { const e = new Error('Not sent.'); e.quiet = true; return e; };
export async function writeSetup(api, i, d) {
  const was = await openSong(api, i), full = S.decodeTracks(was.bytes).length > 0;
  if (full && !(await (api.confirm ?? confirmDialog)(`Replace the setup of song ${i + 1}`, `The V50 has to clear song ${i + 1} for this. Its notes were read and go back with the new setup.`, 'Replace', true))) throw notQuiet();
  await putSong(api, i, d, full ? was.bytes : new Uint8Array(0), full);
}
async function writeSong(api, i, p) {
  const bytes = seqBytes(p);
  const beat = P.BEATS.findIndex(([n, k]) => n === p.timeSig?.[0] && k === p.timeSig?.[1]);
  if (beat < 0) throw new Error(`The V50's songs have no ${p.timeSig?.join('/')} time.`);
  if (!(await (api.confirm ?? confirmDialog)(`Replace song ${i + 1}`, `This clears song ${i + 1} on the V50 and sends the notes shown here. Its sequencer must be stopped.`, 'Replace', true))) throw notQuiet();
  const { d, bytes: was } = await openSong(api, i);
  d[1] = beat; P.setTempo(d, P.clamp(p.tempo ?? 120, 30, 240));
  await putSong(api, i, d, bytes, S.decodeTracks(was).length > 0);
  api.g.setObjectData?.('song', d);
  return [...(p.events.some((e) => e.ctl === 'poly') ? ['Left out: poly pressure (the V50 keeps none).'] : []), ...(p.events.some((e) => e.tick % 2) ? ['Times rounded to the V50\'s 48 steps a quarter note.'] : [])];
}

// the rhythm memory as last read: its patterns and songs open from it
const rhythmKept = (api) => { const b = keepOf(api.g).get('rhythm'); return b && R.openArea(b); };
const rhythmAge = (api) => keepOf(api.g).age('rhythm');
let back = null; // what the editor's own playing changed on the unit
let drumCh = 9;
const groove = {
  pages: ['pattern', 'song'], labels: { pattern: 'Sequencer', song: 'Rhythm songs' }, ppq: S.PPQ, parts: S.partsOf(), kits: () => R.kit(),
  patterns: keepReads({
    label: 'Sequencer', open: (api, b, i) => { const a = b === 'r' ? rhythmKept(api) : null; return a && R.toPattern(a.patterns[i]); }, age: rhythmAge, banks: [['s', 'Songs'], ['r', 'Rhythm patterns']], count: (b) => (b === 's' ? 8 : 100), slotLabel: (b, i) => (b === 's' ? songLabel(i) : `INT ${P.two(i)}`), window: { bars: 8 },
    note: (b) => (b === 's' ? 'Get selects the song on the V50. Send clears that song and writes the notes, tempo and time.' : 'Get reads the whole rhythm memory. Send reads it again, changes this pattern and writes it back.'),
    read: async (api, b, i) => {
      if (b === 'r') return R.toPattern(R.openArea(await readRhythm(api)).patterns[i]);
      api.send(selectSong(chOf(api.ctx), i));
      const d = await readSetup(api);
      api.setData('song', d); api.g.loadedKeys?.add('song');
      api.send(songOnly(chOf(api.ctx), d));
      return seqPattern(await readSeq(api), d, i);
    },
    write: async (api, b, i, p) => { if (b === 's') return writeSong(api, i, p); const x = R.fromPattern(p); await editRhythm(api, (a) => { a.patterns[i] = x; }); return null; },
    writable: () => true,
    empty: (b, i) => (b === 'r' ? R.toPattern({ bytes: null }) : seqPattern([], P.initSong(), i)),
    lengths: (p) => { const n = p.ppq === R.PPQ ? 4 : Math.min(999, Math.max(64, Math.ceil(p.length / barTicks(p)) + 32)); return seq(n, (i) => [i + 1, `${i + 1} bar${i ? 's' : ''}`]); },
    limits: { velocity: [1, 127], maxGate: 0xfff * 4 },
    toSyx: (p, b, _i, ctx) => (b === 'r' ? null : S.seqMessage(chOf(ctx), seqBytes(p))),
  }, { key: (b, i) => (b === 'r' ? null : `song${i}`), why: (_api, b) => (b === 's' ? 'Select Get to read this song. The V50 then goes to it' : null) }),
  songs: keepReads({
    label: 'Rhythm song', open: (api, i) => { const s = rhythmKept(api)?.songs[i]; return s ? R.toSong(String.fromCharCode(...s.name).trim(), s.bytes) : null; }, age: rhythmAge, count: R.SONGS, slotLabel: (i) => songLabel(i), patternChoices: () => P.patternOptions, repeats: null, columns: R.SONG_COLUMNS,
    note: 'Get reads the whole rhythm memory. Send reads it again, changes this song and writes it back.',
    read: async (api, i) => { const s = R.openArea(await readRhythm(api)).songs[i]; return R.toSong(String.fromCharCode(...s.name).trim(), s.bytes); },
    write: async (api, i, s) => editRhythm(api, (a) => { a.songs[i].bytes = R.fromSong(s); }),
    slotNote: (_api, _i, s) => s.name || null,
  }, { key: () => null }),
  transport: { tempo: { min: 30, max: 240, step: 1 }, start: (ctx) => press(chOf(ctx), KEY.START), stop: (ctx) => press(chOf(ctx), KEY.STOP), clock: 'none', note: 'V50 plays: its own START and STOP keys, with the song or pattern selected on it. The editor waits with reading and sending until it is stopped.' },
  audition: (part, note, vel, ctx) => {
    const ch = part.kind === 'drum' ? drumCh : part.channel ?? 0;
    const n = part.kind === 'drum' ? cache(ctx, 'instruments')?.[122 + note - R.NOTE0] ?? note : note;
    return [[0x90 | ch, n, vel], [0x80 | ch, n, 0]];
  },
  preview: {
    label: 'Editor plays', unitLabel: 'V50 plays', preparing: 'Setting the V50 up',
    note: 'Songs play with the sound the V50 has for them. Rhythm patterns play on its rhythm channel; Stop puts its MIDI notes back.',
    channel: (part) => (part.kind === 'drum' ? drumCh : part.channel ?? null),
    knob: (_part, ctl, value, ch, e) => knobMessages(ctl, value, ch, e),
    async prepare(api, p, { current }) {
      const c = chOf(api.ctx);
      if (p.ppq !== R.PPQ) { if (p.v50song !== undefined) api.send(selectSong(c, p.v50song)); await api.g.client.drain?.(); return true; }
      const kit = await askFor(api, RI, P.KIT_SIZE), rs = await askFor(api, RS, 16);
      if (!current()) return false;
      drumCh = rs[4] > 15 ? 9 : rs[4];
      back = kit;
      api.send(bulkHeader(c, RI, [...kit.subarray(0, 122), ...seq(61, (i) => R.NOTE0 + i)]));
      await api.g.client.drain?.();
      return true;
    },
    async finish(api) { if (!back) return; api.send(bulkHeader(chOf(api.ctx), RI, back)); back = null; await api.g.client.drain?.(); },
  },
  motion: { controls: (p, part) => {
    if (part?.kind === 'drum') return [];
    const used = new Set([1]);
    for (const e of p?.events ?? []) if (e.part === part?.key && e.ctl !== undefined && !['prog', 'poly'].includes(e.ctl)) used.add(e.ctl);
    return [...used].map((k) => ({ key: k, label: ctlLabel(k), min: 0, max: k === 'bend' ? 16383 : 127 }));
  } },
  ctlLabel: (k) => ctlLabel(k), ctlRange: (k) => (k === 'bend' ? { min: 0, max: 16383 } : null),
  record: { live: { ctl: (part, b) => (part.kind === 'drum' ? null : ctlOfMessage(b)), note: 'Notes and controllers go into the track.' }, trRec: true, tracker: true },
};

// ------------------------------------------------------------------ libraries
function libraryItems(msgs) {
  const items = [];
  const objects = { [S1]: programs, [SQ]: song, [RI]: instruments, 'LM  MCRTE0': tunes[0], 'LM  MCRTE1': tunes[1], ...Object.fromEntries(pefct.map((o) => [o.header, o])) };
  const parts = { system: [], setup: [], 'rhythm-keys': [] };
  const belongs = { [S0]: 'system', [S0B]: 'system', [S0C]: 'system', [SS]: 'setup', [RS]: 'setup', [K0]: 'rhythm-keys', [K1]: 'rhythm-keys' };
  let pend = [], g = { voices: 0, perfs: 0 };
  msgs.forEach((m, k) => {
    const s = groupOf(m);
    if (s) { g = { ...g, ...s }; return; }
    const h = headerOf(m), c = m[2] & 15;
    if ([XE, AT, AE, XP, XM].includes(h)) { pend.push(m); return; }
    const copy = (l) => l.map((x) => Uint8Array.from(x));
    if (base.isV(m)) { const d = voiceOf([...pend, m]); items.push({ key: `v${k}`, label: `Voice "${voiceName4(d)}"`, name: voiceName4(d), object: 'voice', data: d, msgs: [...pend, m] }); } else if (h === PE) { const d = perfOf([...pend, m]); items.push({ key: `p${k}`, label: `Performance "${textAt(d, 100)}"`, name: textAt(d, 100), object: 'performance', data: d, msgs: [...pend, m] }); } else if (isBank(m)) {
      const n = g.voices ? PER : 32, first = g.voices ? (g.voices - 1) * PER : 0;
      for (let i = 0; i < n; i++) { const d = fromMem(parseBulk(m).data.subarray(i * VMEM4, (i + 1) * VMEM4)); items.push({ key: `b${k}-${i}`, label: `I${P.two(first + i)} ${voiceName4(d)}`, name: voiceName4(d), object: 'voice', data: d, msgs: copy(voiceMsgs(c, d)) }); }
    } else if (h === PM) {
      const { all } = perfsOf([longChange(0, 0x75, 1, 0), ...pend, m]);
      for (let i = 0; i < PER; i++) { const d = P.unpackPerf(all.subarray(i * P.PERF_REC, (i + 1) * P.PERF_REC)); items.push({ key: `pm${k}-${i}`, label: `PF I${P.two(g.perfs * PER + i)} ${textAt(d, 100)}`, name: textAt(d, 100), object: 'performance', data: d, msgs: copy(perfMsgs(c, d)) }); }
    } else if (belongs[h]) parts[belongs[h]].push(m);
    else if (objects[h]) { const o = objects[h]; const d = o.fromSyx([m]); if (d) items.push({ key: `o${k}`, label: h === SQ ? `Song setup "${songName(d)}"` : o.label, name: h === SQ ? songName(d) : '', object: o.key, data: d, msgs: [m] }); } else if (h === RY) items.push({ key: `r${k}`, label: 'Rhythm patterns and songs (replaces all of them)', name: '', msgs: [m] });
    else if (S.parseSeqMessage(m)) items.push({ key: `n${k}`, label: `Sequence, ${S.decodeTracks(S.parseSeqMessage(m).bytes).length} tracks (the V50 takes it into an empty song)`, name: '', msgs: [m] });
    else items.push({ key: `m${k}`, label: `Message ${k + 1}`, name: '', msgs: [m] });
    pend = [];
  });
  for (const o of [system, setup, rhythmKeys]) if (parts[o.key].length) items.push({ key: o.key, label: o.label, name: '', object: o.key, data: o.fromSyx(parts[o.key]), msgs: parts[o.key] });
  return items;
}

const REQ = (label, bytes, timeout) => ({ label, bytes, ...(timeout ? { timeout } : {}) });
const hreq = (label, h, timeout) => REQ(label, (ctx) => dumpRequestHeader(chOf(ctx), h), timeout);
const SINGLES = [[S1, 'Program change table'], ...pefct.map((o) => [o.header, o.label]), ...tunes.map((o) => [o.header, o.label]), [RI, 'Rhythm instruments'], [K0, 'Rhythm keys USER 1'], [K1, 'Rhythm keys USER 2'], [SS, 'Sequencer settings'], [RS, 'Rhythm settings']];

const CLEAR_MS = 2500; // the V50 hears nothing for up to 2 s while it clears a song
const SELECT_MS = 250; // and a sequence sent within 0.1 s of choosing a song is lost
let after = null; // the last JOB, SEQ or STORE key sent
const def = buildDX4({
  id: 'yamaha-v50', name: 'V50', T: TEXTS, init: INIT, aced: true, at: true, peg: true, requests: true, oponScreen: '"E1111" on its edit pages',
  notKept: { 70: 0, 113: 0 }, finLimit: true, noAnswer: NO_ANSWER,
  recognise: (raw) => own(raw), formats: [0x0a, 0x7e], prefer: (msgs) => (msgs.some(own) ? 3 : 0.8),
  coverage: 'Edits the V50\'s voices, performances (MIDI channels page), settings, micro tunings, sequencer songs and rhythm machine. Reads and stores the 100 INT voices and performances one by one. Not covered: cards, disks, the notes of the preset rhythm patterns. Checked with its own OS in an emulator, not on hardware.',
  unitSetup: [
    { name: 'Midi', value: 'on', where: 'MIDI key', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device No.', value: 'same as MIDI channel here, or all', where: 'MIDI key', need: 'everything this editor reads and sends.', required: true, more: 'Set to off, the V50 ignores the editor and answers nothing.' },
    { name: 'Sequencer and rhythm', value: 'stopped', where: '{stop} STOP key', need: 'reading and sending.', required: true },
    { name: 'Mem Protect INT', value: 'off', where: 'MEM PROTECT key', need: 'sending a complete dump back.', when: 'Sending a dump back', more: 'With it on the V50 refuses banks, settings, tables, songs and rhythm. The editor\'s own Send and Store buttons switch it off.' },
  ],
  extend(d, tools) { voicePage(d, tools); d.objects.push(performance, system, programs, ...pefct, ...tunes, song, setup, instruments, rhythmKeys); },
});
const describe0 = def.describe;
Object.assign(def, {
  libraryItems, groove,
  // the V50 works 0.3 s on a new VelCurve, and loses what comes within 0.3 to 0.5 s of the settings "8976S0"
  gapAfter: (m) => {
    const k = m[3] === 0x10 && m[4] === 0x76 ? m[5] : null;
    if ([KEY.JOB, KEY.SEQ, KEY.STORE].includes(k)) after = k;
    else if (k !== null && !m[6] && ((after === KEY.JOB && k === KEY.YES) || (after === KEY.SEQ && k > KEY.ZERO))) { const was = after; after = null; return was === KEY.JOB ? CLEAR_MS : SELECT_MS; }
    return m[3] === 0x10 && m[4] === 0x7b && m[5] === 62 ? 320 : m.length === 45 && headerOf(m) === S0 ? 500 : 0;
  },
  // songs in a dump: the V50 takes one, into the song selected on it, and only while that is empty
  sendQuestion: (msgs) => (msgs.some((m) => S.parseSeqMessage(m)) ? { title: 'Send a song', text: 'The V50 takes a song only into the song selected on it, and only while that song is empty.', more: 'Of several songs only the first arrives. The rest of the dump is not affected. To replace a song, open it on the Sequencer page and send it there.', ok: 'Send' } : null),
  describe: (raw) => {
    const s = S.parseSeqMessage(raw);
    if (s) return `V50 sequence, ${S.decodeTracks(s.bytes).length} tracks${s.ok ? '' : ' (damaged)'}`;
    if (R.parseRhythm(raw)) return 'V50 rhythm patterns and songs';
    const g = groupOf(raw);
    if (g) return g.voices !== undefined ? `V50 voices: group ${g.voices}` : `V50 performances: group ${g.perfs + 1}`;
    if (raw?.[0] === 0xf0 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0x10 && raw[3] === 0x10) {
      const [p, a, v] = [raw[4], raw[5], raw[6]];
      if (p < 0x6e) return `V50 performance byte ${p} = ${a}`;
      const what = { 0x6e: 'performance byte 110 +', 0x70: 'rhythm setting', 0x71: 'rhythm volume / pan', 0x72: 'rhythm MIDI note', 0x73: 'rhythm key', 0x76: 'panel key', 0x7b: 'setting', 0x7c: 'performance effect 1', 0x78: 'performance effect 2', 0x79: 'performance effect 3', 0x7a: 'performance effect 4', 0x7d: 'octave micro tuning', 0x7e: 'full micro tuning', 0x7f: 'program change table' }[p];
      if (what) return `V50 ${what} ${a} = ${v}`;
    }
    return describe0(raw);
  },
  requests: [
    hreq('Voice', XE), hreq('Performance', XP), REQ('INT voices', (ctx) => dumpRequest(chOf(ctx), 4), 20000), hreq('INT performances', XM, 20000), hreq('Settings', S0C),
    ...SINGLES.map(([h, label]) => hreq(label, h)),
    hreq('Rhythm patterns and songs', RY, 20000),
    ...seq(8, (i) => REQ(`${songLabel(i)} (selects it on the V50)`, (ctx) => [...selectSong(chOf(ctx), i), dumpRequestHeader(chOf(ctx), SQ), dumpRequest(chOf(ctx), 0x0a)], 40000)),
  ],
  fullDump: [
    // sent back, the performance brings its own voices along: the V50 plays one of the two
    { request: 'Voice', expect: 4, entry: 'Voice' }, { request: 'Performance', expect: 2, entry: 'Performance' },
    { request: 'INT voices', expect: 8, seconds: 6, entry: 'INT voices' }, { request: 'INT performances', expect: 12, seconds: 6, entry: 'INT performances' },
    { request: 'Settings', expect: 3, entry: 'Settings' },
    ...SINGLES.map(([h, label]) => ({ request: label, expect: 1, accept: (r) => headerOf(r) === h, entry: label })),
    { request: 'Rhythm patterns and songs', expect: 1, accept: (r) => !!R.parseRhythm(r), seconds: 7, entry: 'Rhythm patterns and songs' },
    ...seq(8, (i) => ({ request: `${songLabel(i)} (selects it on the V50)`, expect: 2, accept: (r) => headerOf(r) === SQ || !!S.parseSeqMessage(r), seconds: 3, entry: songLabel(i) })),
  ],
  simulate: () => simulator(),
});

// ------------------------------------------------------------------ demo mode: a unit in memory
function simulator() {
  const make = (name, i) => { const d = init(); d[52] = i & 7; d[opBase4(2) + 10] = 40 + (i * 7) % 40; for (let k = 0; k < 10; k++) d[77 + k] = name.charCodeAt(k) || 32; P.setEffect(d, FX, i % 33); return d; };
  const makeP = (name, i) => { const d = P.initPerf(name); for (let k = 0; k < 8; k++) { d[k * 12] = k < 4 ? 4 : 0; d[k * 12 + 2] = (i + k * 9) % 100; } P.setEffect(d, P.PERF_FX, i % 33); return d; };
  const beat = S.PPQ;
  const demo = { ppq: S.PPQ, timeSig: [4, 4], length: 8 * beat, events: [...[60, 64, 67, 72, 67, 64, 60, 55].map((note, i) => ({ part: 't1', tick: i * beat, note, vel: 100, gate: 72 })), ...[36, 43, 36, 43].map((note, i) => ({ part: 't2', tick: i * 2 * beat, note, vel: 90, gate: 150 }))] };
  const area = R.openArea(R.emptyArea());
  const hit = (tick, i, vel = 64) => ({ part: 'r', tick, note: R.NOTE0 + i, vel, gate: 6 });
  area.patterns[0] = R.fromPattern({ ppq: R.PPQ, timeSig: [4, 4], length: 384, events: [...seq(16, (k) => hit(k * 24, 28, k % 2 ? 40 : 64)), ...[0, 120, 192, 312].map((t) => hit(t, 0, 127)), ...[48, 144, 240, 336].map((t) => hit(t, 6, 86))] });
  area.songs[0] = { name: [...'DemoSong'].map((c) => c.charCodeAt(0)), bytes: R.fromSong(R.toSong('', [0xc8, 0, 100, 0xc9, 2, 0xc9, 0xca, 5, 0xca, 0])) };
  const d0 = {
    voices: [PRESET_VOICES.map((n, i) => make(i < 40 ? n : 'INIT VOICE', i)), PRESET_VOICES.map(make)], perfs: [PRESET_PERFORMANCES.map((n, i) => makeP(i < 40 ? n : 'INIT PERF ', i)), PRESET_PERFORMANCES.map(makeP)],
    system: P.initSystem(), setup: initSetup(), rhythm: R.closeArea(area),
    songs: seq(8, (i) => { const d = P.initSong(); if (!i) SONG_NAME.set(d, 'DEMO'); return d; }), seqs: seq(8, (i) => (i ? new Uint8Array(0) : S.fromPattern(demo))),
  };
  const unit = { ...d0, voice: Uint8Array.from(d0.voices[1][0]), perf: Uint8Array.from(d0.perfs[1][0]), mode: KEY.SINGLE, bank: 1, digits: [], song: 0, group: 0, pgroup: 0, storing: null, clearing: 0,
    ...Object.fromEntries([programs, ...pefct, ...tunes, instruments, rhythmKeys].map((o) => [o.key, o.init()])) };
  const c = () => (unit.system[7] ? (unit.system[7] - 1) & 15 : 0);
  const list = () => (unit.mode === KEY.SINGLE ? unit.voices : unit.perfs);
  const load = (n) => { if (unit.mode === KEY.SINGLE) unit.voice = Uint8Array.from(unit.voices[unit.bank][n]); else unit.perf = Uint8Array.from(unit.perfs[unit.bank][n]); };
  const pressKey = (k, down) => {
    if (k === KEY.STORE) { if (down) { unit.storing = { d: [] }; } return; }
    if (!down) return;
    if (k === KEY.SINGLE || k === KEY.PERFORMANCE) { unit.mode = k; unit.digits = []; unit.inSeq = false; } else if (k === KEY.SEQ) { unit.inSeq = true; unit.clearing = 0; } else if (unit.inSeq) {
      if (k > KEY.ZERO && k <= KEY.ZERO + 8 && !unit.clearing) unit.song = k - KEY.ZERO - 1;
      if (k === KEY.JOB) unit.clearing = 1; else if (unit.clearing && k === KEY.YES) { unit.seqs[unit.song] = new Uint8Array(0); unit.songs[unit.song] = P.initSong(); unit.clearing = 0; }
    } else if (k >= KEY.ZERO && k < KEY.ZERO + 10) {
      if (unit.storing) unit.storing.d.push(k - KEY.ZERO); else { unit.digits.push(k - KEY.ZERO); if (unit.digits.length === 2) { load(unit.digits[0] * 10 + unit.digits[1]); unit.digits = []; } }
    } else if (k === KEY.YES && unit.storing) { const n = unit.storing.d[0] * 10 + unit.storing.d[1]; if (!unit.system[8]) list()[0][n] = Uint8Array.from(unit.mode === KEY.SINGLE ? unit.voice : unit.perf); unit.storing = null; } else if (!unit.storing && (k === KEY.INT || k === KEY.PRESET)) { unit.bank = k === KEY.INT ? 0 : 1; unit.digits = []; }
  };
  const tables = [programs, ...pefct, ...tunes, instruments];
  const bank32 = (from, n, make1, size) => { const o = new Uint8Array(32 * size); for (let i = 0; i < n; i++) o.set(make1(from + i), i * size); return o; };
  return {
    unit,
    handle(d) {
      if (d[0] >= 0xc0 && d[0] <= 0xcf) return [];
      if (d[0] !== 0xf0 || d[1] !== 0x43) return null;
      if (!unit.system[27] || !unit.system[7] || (unit.system[7] < 17 && unit.system[7] - 1 !== (d[2] & 15))) return [];
      const kind = d[2] & 0xf0, n = c();
      if (kind === 0x10) {
        const [g, p, a, v] = [d[3], d[4], d[5], d[6]];
        if (g === 0x12 && p <= OPON4) unit.voice[p] = a;
        else if (g === 0x13) { if (p < 0x20) unit.voice[ACED_AT + p] = a; else if (p === 0x21) P.setEffect(unit.voice, FX, a); else if (p > 0x21 && p < 0x28) unit.voice[FX + p - 0x21] = a; } else if (g === 0x24 && p === 7) unit.group = a;
        else if (g === 0x10) {
          if (p < 0x6e) unit.perf[p] = a; else if (p === 0x6e) { if (a === 16) P.setEffect(unit.perf, P.PERF_FX, v); else unit.perf[110 + a] = v; } else if (p === 0x70) { if (a === 10) unit.preset = v; else unit.setup[33 + (a > 10 ? a - 1 : a)] = a === 11 ? v + 100 * (unit.preset || 0) : v; } else if (p === 0x71) unit.instruments[a] = v; else if (p === 0x72) unit.instruments[122 + a] = v; else if (p === 0x73) unit['rhythm-keys'][a] = v;
          else if (p === 0x75) unit.pgroup = v; else if (p === 0x76) pressKey(a, v >= 64); else if (p === 0x7b) { if (a < 64) unit.system[a] = v; else if (a === 0x7b) unit.setup[44] = v; else if (a >= 0x4f) unit.setup[a - 0x4f] = v; } else if (p === 0x7f) unit.programs.set([v, d[7]], 2 * a); else if (p === 0x7d || p === 0x7e) unit[tunes[p - 0x7d].key].set([v, d[7]], 2 * a);
          else if (FX_NUM.includes(p)) unit[`pefct${FX_NUM.indexOf(p) + 1}`][a === 4 ? 5 : a === 5 ? 4 : a] = v;
        }
        return [];
      }
      if (kind === 0x20) {
        if (d[3] === 3) return [bulk(n, 3, unit.voice.subarray(0, 93))];
        if (d[3] === 4) return seq(4, (g) => [[0xf0, 0x43, 0x10 | n, 0x24, 7, g + 1, 0xf7], bulk(n, 4, bank32(g * PER, PER, (i) => toMem(unit.voices[0][i]), VMEM4))]).flat();
        if (d[3] === 0x0a) return [S.seqMessage(n, unit.seqs[unit.song])];
        const h = String.fromCharCode(...d.slice(4, 14));
        const from = { [XE]: 0, [AT]: 1, [AE]: 2 }[h];
        if (from !== undefined) return voiceMsgs(n, unit.voice).slice(from);
        if (h === XP || h === PE) return perfMsgs(n, unit.perf).slice(h === PE ? 1 : 0);
        if (h === XM) return seq(4, (g) => [longChange(n, 0x75, 1, g), bulkHeader(n, XM, bank32(g * PER, PER, (i) => P.packPerf(unit.perfs[0][i]).subarray(76), 25)), bulkHeader(n, PM, bank32(g * PER, PER, (i) => P.packPerf(unit.perfs[0][i]).subarray(0, 76), 76))]).flat();
        if (h === S0C || h === S0B || h === S0) return systemMsgs(n, unit.system).slice(h === S0C ? 0 : h === S0B ? 1 : 2, h === S0C ? 3 : h === S0B ? 2 : 3);
        if (h === SS) return [setup.toSyx(unit.setup, { channel: n })[0]];
        if (h === RS) return [setup.toSyx(unit.setup, { channel: n })[1]];
        if (h === K0 || h === K1) return [keyMsgs(n, unit['rhythm-keys'])[h === K1 ? 1 : 0]];
        if (h === SQ) return [songMsg(n, unit.songs[unit.song])];
        if (h === RY) return [R.rhythmMessage(n, unit.rhythm)];
        const t = tables.find((o) => o.header === h);
        return t ? [bulkHeader(n, h, unit[t.key])] : [];
      }
      const s = S.parseSeqMessage(d), ry = R.parseRhythm(d);
      if (s?.ok) { if (!S.decodeTracks(unit.seqs[unit.song]).length) unit.seqs[unit.song] = s.bytes; return []; }
      if (ry?.ok) { unit.rhythm = ry.bytes; return []; }
      const q = body(d, SQ, P.SONG_SIZE), x = body(d, XE, 20), t = body(d, AT, 10), a = body(d, AE, ACED4), pe = body(d, PE, 110), xp = body(d, XP, 33);
      if (q) { if (!S.decodeTracks(unit.seqs[unit.song]).length) unit.songs[unit.song] = q; } else if (x) unit.voice.set(x.subarray(0, 7), FX); else if (t) unit.voice.set(t.subarray(0, 9), AT_AT); else if (a) unit.voice.set(a, ACED_AT);
      else if (base.isV(d)) { unit.voice.set(parseBulk(d).data); unit.voice[OPON4] = 15; } else if (pe) unit.perf.set(pe); else if (xp) unit.perf.set(xp.subarray(0, 23), 110);
      else if (isBank(d) && !unit.system[8] && unit.group) { for (let i = 0; i < PER; i++) unit.voices[0][(unit.group - 1) * PER + i] = fromMem(parseBulk(d).data.subarray(i * VMEM4, (i + 1) * VMEM4)); } else {
        unit.system = systemWith([d], unit.system) ?? unit.system; unit['rhythm-keys'] = keysWith([d], unit['rhythm-keys']) ?? unit['rhythm-keys'];
        for (const o of tables) unit[o.key] = o.fromSyx([d]) ?? unit[o.key];
      }
      return [];
    },
  };
}

export const _test = { storeSetup, setupChange, FX_INIT };
export default def;

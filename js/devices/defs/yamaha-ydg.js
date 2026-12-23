// Yamaha YDG2030 (stereo 1/3 octave graphic EQ) and YDP2006 (parametric EQ), OS V1.1: the editors of both, from the one
// EPROM they share (see docs/devices/yamaha-ydg2030.md). Ranges, value texts and factory memories come from it
// (yamaha-ydg-fw.js, written by tools/yamaha/ydg/ydg_fw.mjs), the messages are in yamaha-ydg-common.js, and all of it is
// checked against the OS in an emulator (tools/yamaha/ydg/check_editor.mjs).
//   effect    a memory: title, mode, BYPASS, and for each channel delay, input attenuator, EQ, four notch filters, HPF and
//             LPF. Each change goes to what the unit plays (while that has the same mode); the mode and the title travel
//             with the whole memory only
//   system    the program change tables of the banks A-D and the settings
// The unit takes and answers nothing while a UTILITY page is shown or SOFTWARE PROTECT is on.

import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { programChoices } from '../generic/program-list.js';
import { eqGraph, eqResponse } from '../../core/ui/eqgraph.js';
import { FIRMWARE, FREQ, Q, SHELF, ATT, RANGES, DELAY, CHARS, TITLES, FACTORY, START, GEQ_Q } from './yamaha-ydg-fw.js';
import * as M from './yamaha-ydg-common.js';

export { FIRMWARE };
/** The modes, named by the titles of the factory memories. */
export const MODES = TITLES.map((t) => t.replace(/\s+/g, ' ').trim());
const { O, S, P, SIZE, SYS_SIZE, MEMORIES, PROGRAMS, BYPASS } = M;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const BANK_NAMES = ['A', 'B', 'C', 'D'];
const SIDES = [['left', 'Left', O.left, 0], ['right', 'Right', O.right, M.P_RIGHT]];
const NOTCHES = 4, BANDS = 6;
export const GEQ_HZ = [25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250, 320, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3200, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000];
export const MODES_OF = { ydg2030: [0, 1], ydp2006: [2, 3, 4, 5] };

// ------------------------------------------------------------------ values
export const modeOf = (d) => d[O.mode] & 7;
const graphic = (mode) => mode < 2;
export const isMono = (mode) => mode >= 4;
export const hzOf = (i) => { const t = FREQ[i] || ''; return parseFloat(t) * (/k$/.test(t) ? 1000 : 1); };
export const freqText = (i) => { const t = FREQ[i] ?? String(i); return /k$/.test(t) ? `${t.slice(0, -1)} kHz` : `${t} Hz`; };
export const gainText = (v) => `${v > 0 ? '+' : ''}${(v / 2).toFixed(1)} dB`;
export const attText = (v) => (v ? `${ATT[v]} dB` : '∞');
/** A delay as the unit shows it: 0 SECONDS, 1 METERS, 2 FEET (its tables add a rounded share for each hex digit). */
export function delayText(v, unit = 0) {
  const t = DELAY[unit].reduce((a, row, g) => a + row[(v >> (4 * g)) & 15], 0);
  if (unit === 0) return `${(t / 1000).toFixed(3)} ms`;
  if (unit === 1) return t < 10000 ? `${(t / 10).toFixed(1)} mm` : `${Math.floor(t / 10000)} m ${Math.floor((t % 10000) / 10)} mm`;
  return t < 1200 ? `${(t / 100).toFixed(2)} in` : `${Math.floor(t / 1200)} ft ${(Math.floor((t % 1200) / 10) / 10).toFixed(1)} in`;
}
/** A typed delay ("12.5", "12.5 ms", "3.4 m", "10 ft") as the nearest step. */
export function parseDelay(text) {
  const m = /(-?[\d.]+)\s*(ms|mm|m|ft|in|s)?/i.exec(String(text)), n = m ? parseFloat(m[1]) : NaN;
  if (!Number.isFinite(n)) return null;
  const ms = { s: 1000, m: 1000 / 340, mm: 1 / 340, ft: 304.8 / 340, in: 25.4 / 340 }[(m[2] || 'ms').toLowerCase()] ?? 1;
  return Math.round(n * ms * 44.1);
}
export const titleOf = (d) => Array.from(d.subarray(0, M.TITLE), (c) => { const ch = String.fromCharCode(c); return CHARS.includes(ch) ? ch : ' '; }).join('').trimEnd();
export function setTitle(d, text) {
  const t = [...String(text ?? '')].filter((c) => CHARS.includes(c));
  for (let i = 0; i < M.TITLE; i++) d[i] = i < t.length ? t[i].charCodeAt(0) : 0x20;
  return d;
}
/** A factory memory of a mode. */
export function preset(mode) {
  const d = new Uint8Array(SIZE);
  d.set(M.unhex(FACTORY[mode]), O.left); d[O.mode] = mode;
  return setTitle(d, TITLES[mode]);
}
export const nameOf = (d) => titleOf(d).trim() || MODES[modeOf(d)] || 'Memory';
const own = (model, d) => MODES_OF[model].includes(modeOf(d));
/** The value of a parameter change: 16 bits for a delay, else a byte, signed for the gains (the unit sends FFh for -1). */
const valueOf = (x) => (x.p % M.P_RIGHT === 0 ? x.v & 0xffff : RANGES[x.mode]?.[x.p]?.[0] < 0 ? M.signed(x.v & 255) : x.v);
const sideBase = (p) => (p >= M.P_RIGHT ? [O.right, p - M.P_RIGHT] : [O.left, p]);
/** Parameter p (0-6Dh) of a memory, and set it. */
export function get(d, p) {
  const [base, q] = sideBase(p);
  if (q === 0) return M.word(d, base);
  const x = d[base + M.at(q)];
  return (RANGES[modeOf(d)]?.[p]?.[0] ?? 0) < 0 ? M.signed(x) : x;
}
export function put(d, p, v) {
  const [base, q] = sideBase(p);
  if (q === 0) { d[base] = (v >> 8) & 255; d[base + 1] = v & 255; } else d[base + M.at(q)] = v & 255;
}
/** Values inside the ranges of the memory's mode (the unit reports an error for others when it is switched on). */
export function fit(d, model) {
  let out = Uint8Array.from(d);
  if (!own(model, out)) out = preset(MODES_OF[model][0]);
  const mode = modeOf(out), clean = preset(mode);
  out[O.mode] &= BYPASS | 7;
  RANGES[mode].forEach((r, p) => put(out, p, r ? clamp(get(out, p), ...r) : get(clean, p)));
  for (let i = 0; i < M.TITLE; i++) if (!CHARS.includes(String.fromCharCode(out[i]))) out[i] = 0x20;
  return out;
}

// ------------------------------------------------------------------ the curve: the filters as the OS works them out
// A band is (s2 + G/Q s + 1) / (s2 + s/Q + 1) for a boost and its inverse for a cut; a shelf ((s + root G) / (s + 1))2; a
// notch (s2 + 1) / (s2 + s/Q + 1); HPF and LPF two sections, 24 dB/oct Butterworth. eqgraph's own forms (their Q and
// frequency move with the gain) give the same with the Q and frequency worked out here.
const NOTCH_DB = -60, CUT_Q = [0.5412, 1.3066];
const half = (db) => 10 ** (Math.abs(db) / 40);
const peakQ = (q, db) => (db >= 0 ? q / half(db) : q * 10 ** (db / 40));
/** The filters of one channel: [{type, f, g, q, on, keys..., label}] with eqgraph's forms. */
export function filtersOf(d, side) {
  const mode = modeOf(d), [key, , , first] = SIDES[side], v = (p) => get(d, p + first), out = [];
  const has = (p) => !!RANGES[mode][p + first];
  if (graphic(mode)) {
    GEQ_HZ.forEach((hz, i) => { const g = v(P.eq + i) / 2; out.push({ type: 'peak', f: hz, g, q: peakQ(GEQ_Q[Math.max(0, Math.abs(g * 2) - 1)], g), gain: `${key}g${i}`, label: hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`, on: true, nominal: GEQ_Q[Math.max(0, Math.abs(g * 2) - 1)] }); });
  } else {
    for (let n = 0; n < BANDS; n++) {
      const p = P.eq + 4 * n, g = v(p + 1) / 2, qi = v(p + 2), hz = hzOf(v(p)), low = qi === 13 && RANGES[mode][p + 2 + first][0] === 13;
      const type = !low ? 'peak' : n === 0 ? 'lowshelf' : 'highshelf', keys = { freq: `${key}b${n}f`, gain: `${key}b${n}g`, q: `${key}b${n}q`, on: `${key}b${n}on` };
      const move = type === 'peak' ? 1 : Math.sqrt(half(g)) ** (n === 0 ? 1 : -1);
      out.push({ type, f: hz * move, move, hz, g, q: type === 'peak' ? peakQ(parseFloat(Q[qi]), g) : 0.5, nominal: type === 'peak' ? parseFloat(Q[qi]) : null, on: v(p + 3) !== 0, keys, label: `${sideName(mode, side)} ${n + 1}` });
    }
  }
  for (let n = 0; n < NOTCHES; n++) {
    const p = P.notch + 3 * n, hz = hzOf(v(p)), q = parseFloat(Q[v(p + 1)]);
    out.push({ type: 'peak', notch: true, f: hz, hz, g: NOTCH_DB, q: q / 10 ** (NOTCH_DB / 40), nominal: q, on: v(p + 2) !== 0, keys: { freq: `${key}n${n}f`, q: `${key}n${n}q`, on: `${key}n${n}on` }, label: `NOT${n + 1}` });
  }
  for (const [name, type, p, on] of [['HPF', 'lowcut', P.hpf, P.hpfOn], ['LPF', 'highcut', P.lpf, P.lpfOn]]) {
    if (!has(p)) continue;
    for (const q of CUT_Q) out.push({ type, f: hzOf(v(p)), hz: hzOf(v(p)), g: 0, q, on: v(on) !== 0, keys: { freq: `${key}${name.toLowerCase()}`, on: `${key}${name.toLowerCase()}on` }, label: name });
  }
  return out;
}
const sideName = (mode, side) => (isMono(mode) ? ['MONO.L', 'MONO.R'][side] : ['Lch', 'Rch'][side]);
/** What a channel's curve is made of: in the Mono modes the 12 bands and 8 notches are one chain. */
const chainOf = (d, side) => (isMono(modeOf(d)) ? [...filtersOf(d, 0), ...filtersOf(d, 1)] : filtersOf(d, side));
/** The response in dB of a channel at each frequency (Hz). */
export const responseOf = (d, side, freqs) => eqResponse(chainOf(d, side), freqs);

/** The curve of a card (groupInfo.draw): its bands to drag, the filters that are on. */
const drawCurve = (side) => ({ data, params, set, prev, ctx }) => {
  const by = new Map(params.map((p) => [p.key, p]));
  const read = (key) => {
    const p0 = by.get(key);
    if (!p0) return null;
    const p = p0.dynamic ? { ...p0, ...p0.dynamic(data, ctx) } : p0, v = p.get(data);
    const xs = p.options.map(([x]) => x), text = (x) => p.options.find(([y]) => y === x)?.[1] ?? String(x);
    return { v, min: Math.min(...xs), max: Math.max(...xs), text: text(v), label: p.label, format: text };
  };
  // the filters that are on, then the bands, whose handles lie on top
  const all = chainOf(data, side), isBand = (b) => !!(b.gain || b.keys?.gain);
  const bands = [...all.filter((b) => b.on && !isBand(b)), ...all.filter(isBand)].map((b) => ({
    type: b.type, label: b.label, freq: b.keys?.freq ?? b.f, gain: b.keys?.gain ?? b.gain ?? b.g, on: b.keys?.on,
    ...(b.keys?.q ? { q: b.keys.q, qv: () => b.q } : { q: b.q }), hz: (v) => hzOf(v) * (b.move ?? 1), db: (v) => v / 2,
  }));
  return eqGraph({ spec: { bands, range: 18 }, get: read, set, prev });
};

// ------------------------------------------------------------------ the two units
export function build(model) {
  const NAME = M.MODELS[model].name, FAMILY = `yamaha-${model}`, GEQ = model === 'ydg2030', OWN = MODES_OF[model];
  /** What the editor knows of the unit: the mode of what it plays, the bank in use, the memory Send writes. */
  const unit = { playing: null, bank: null, target: 1, sysRead: false, link: 0 };
  const linked = (d) => unit.link === 1 && !isMono(modeOf(d));

  // ---------------------------------------------------------------- the memory
  /** A parameter of one channel; values a mode does not have are hidden or left out of the list. */
  function field(side, p, key, label, group, texts, extra = {}) {
    const [skey, , , first] = SIDES[side], q = p + first, all = OWN.map((m) => RANGES[m][q]).filter(Boolean);
    const lo = Math.min(...all.map((r) => r[0])), hi = Math.max(...all.map((r) => r[1]));
    const big = p === 0, optionsOf = (r) => range(...r).map((v) => [v, texts(v)]);
    const other = side ? -M.P_RIGHT : M.P_RIGHT;
    const shapes = new Map(OWN.map((m) => [m, RANGES[m][q] ? (big ? { min: RANGES[m][q][0], max: RANGES[m][q][1] } : { options: optionsOf(RANGES[m][q]) }) : { hidden: true }]));
    return {
      key: `${skey}${key}`, label, group: `${SIDES[side][1]}: ${group}`, section: skey, p: q, offset: M.at(p) + SIDES[side][2],
      get: (d) => get(d, q), set: (d, v) => put(d, q, v),
      ...(big ? { size: 2, min: lo, max: hi, format: texts, parse: parseDelay } : { options: optionsOf([lo, hi]) }),
      after: (d) => { if (linked(d)) put(d, q + other, get(d, q)); },
      ...extra,
      dynamic: (d, ctx) => ({ ...(shapes.get(modeOf(d)) || {}), ...(extra.dynamic?.(d, ctx) || {}) }),
    };
  }
  const onOff = (v) => (v ? 'ON' : 'OFF');
  const params = [
    {
      key: 'mode', label: 'Mode', group: 'Memory', get: modeOf, set: (d, v) => { d[O.mode] = (d[O.mode] & BYPASS) | v; }, offset: O.mode, options: OWN.map((m) => [m, MODES[m]]), relayout: true, generator: false,
      help: `${GEQ ? 'The range of the bands' : 'Two channels of 6 bands, or one of 12 (Mono), and the range of the bands'}. The unit changes it only with a whole memory: use Send`,
      after: (d) => { d.set(fit(d, model)); },
    },
    { key: 'bypass', label: 'BYPASS', group: 'Memory', offset: O.mode, shift: 7, bits: 1, options: [[0, 'OFF'], [1, 'ON']], control: 'switch', generator: false, help: 'The BYPASS key: the signal passes without EQ, filters and attenuator. Kept with the memory' },
    { key: 'link', label: 'Edit both channels', group: 'Memory', offset: O.mode, get: () => unit.link, set: (_d, v) => { unit.link = v; }, options: [[0, 'OFF'], [1, 'ON']], control: 'switch', generator: false, local: true, help: 'ON: each change is made to the left and the right channel. A setting of this editor, not kept in the memory', dynamic: (d) => (isMono(modeOf(d)) ? { hidden: true } : {}) },
  ];
  const layout = [{ group: 'Memory' }], groupInfo = { Memory: { note: 'Mode and title reach the unit with Send.' } };
  SIDES.forEach(([skey, sname], side) => {
    const card = (g) => `${sname}: ${g}`;
    if (GEQ) {
      GEQ_HZ.forEach((hz, i) => params.push(field(side, P.eq + i, `g${i}`, hz >= 1000 ? `${hz / 1000}k` : String(hz), 'Graphic EQ', gainText, { control: 'fader', help: `${hz} Hz` })));
      layout.push({ group: card('Graphic EQ'), wide: true });
    } else {
      const rows = [];
      for (let n = 0; n < BANDS; n++) {
        const p = P.eq + 4 * n, k = `b${n}`, shelf = (mode) => RANGES[mode][p + 2 + SIDES[side][3]][0] === 13;
        params.push(
          field(side, p, `${k}f`, 'F', 'Parametric EQ', freqText, { help: `Band ${n + 1}: frequency` }),
          field(side, p + 1, `${k}g`, 'G', 'Parametric EQ', gainText, { help: `Band ${n + 1}: gain` }),
          field(side, p + 2, `${k}q`, 'Q', 'Parametric EQ', (v) => (v === 13 ? SHELF[n ? 1 : 0] : Q[v]), { help: `Band ${n + 1}: Q${OWN.some(shelf) ? `; ${n ? 'HSH a high shelf' : 'LSH a low shelf'}` : ''}` }),
          field(side, p + 3, `${k}on`, 'On', 'Parametric EQ', onOff, { control: 'switch', help: `Band ${n + 1}` }),
        );
        rows.push({ label: String(n + 1), keys: ['f', 'g', 'q', 'on'].map((x) => `${skey}${k}${x}`) });
      }
      layout.push({ group: card('Parametric EQ'), rows, wide: true });
    }
    groupInfo[card(GEQ ? 'Graphic EQ' : 'Parametric EQ')] = { draw: drawCurve(side), note: GEQ ? undefined : (side ? 'In the Mono modes MONO.R: six more bands of the same channel.' : 'In the Mono modes MONO.L.') };
    const rows = [];
    for (let n = 0; n < NOTCHES; n++) {
      const p = P.notch + 3 * n;
      params.push(
        field(side, p, `n${n}f`, 'F', 'Filters', freqText, { help: `NOT${n + 1}: the frequency the notch filter takes out` }),
        field(side, p + 1, `n${n}q`, 'Q', 'Filters', (v) => Q[v], { help: `NOT${n + 1}: Q` }),
        field(side, p + 2, `n${n}on`, 'On', 'Filters', onOff, { control: 'switch', help: `NOT${n + 1}` }),
      );
      rows.push({ label: `NOT${n + 1}`, keys: ['f', 'q', 'on'].map((x) => `${skey}n${n}${x}`) });
    }
    for (const [name, p, on, what] of [['HPF', P.hpf, P.hpfOn, 'High'], ['LPF', P.lpf, P.lpfOn, 'Low']]) {
      const k = name.toLowerCase();
      params.push(field(side, p, k, 'F', 'Filters', freqText, { help: `${what} pass filter, 24 dB/oct` }), field(side, on, `${k}on`, 'On', 'Filters', onOff, { control: 'switch', help: `${what} pass filter` }));
      rows.push({ label: name, keys: [`${skey}${k}`, `${skey}${k}on`] });
    }
    layout.push({ group: card('Filters'), rows });
    params.push(
      field(side, P.delay, 'delay', 'DLY.TIME', 'Delay and level', (v) => delayText(v), { dynamic: (d) => { const v = get(d, SIDES[side][3]); return { help: `${v} samples at 44.1 kHz; ${delayText(v, 1)}, ${delayText(v, 2)}. Type a time or a distance (12.5 ms, 3 m, 10 ft)` }; } }),
      field(side, P.delayOn, 'dlyon', 'DLY', 'Delay and level', onOff, { control: 'switch', help: 'The delay' }),
      field(side, P.att, 'att', 'INP.ATT', 'Delay and level', attText, { help: 'Input attenuator: how far the input is turned down, 0.0 to 50 dB, ∞ off' }),
    );
    layout.push({ group: card('Delay and level') });
  });

  const liveOk = (d) => unit.playing === null || unit.playing === modeOf(d);
  const sysOf = (ctx) => (ctx?.data?.system?.length === SYS_SIZE ? ctx.data.system : initSystem());
  const hears = (sys, b, ch) => { const c = sys[S.channel + b]; return c === 0 || c === ch + 1; };
  /** The messages that make the unit play memory m: a program change of the bank in use, else of another bank this channel
   *  reaches, with the bank select before it; none when no table holds m. */
  function playMessages(m, ctx) {
    const sys = sysOf(ctx), ch = chOf(ctx), cur = unit.bank ?? sys[S.bank];
    for (const b of [cur, ...range(0, 3).filter((x) => x !== cur && hears(sys, x, ch))]) {
      const p = sys.subarray(PROGRAMS * b, PROGRAMS * (b + 1)).indexOf(m);
      if (p < 0) continue;
      const out = b === unit.bank ? [] : [M.selectBank(model, ch, b + 1)];
      unit.bank = b;
      return [...out, [0xc0 | ch, p]];
    }
    return [];
  }
  const memorySend = (m, d, ctx) => {
    const play = playMessages(m, ctx);
    if (play.length) unit.playing = modeOf(d);
    return [M.memoryDump(model, chOf(ctx), m, d), ...play];
  };
  const memName = (m, ctx) => ctx?.names?.effect?.get?.(`0:${m - 1}`);
  const storeQuestion = (m, d, ctx) => { const now = memName(m, ctx); return `Write "${nameOf(d)}" into memory ${m} of the ${NAME}${now ? `, which holds "${String(now).trim()}"` : ', replacing what it holds'}, and play it? SOFTWARE PROTECT must be OFF and no UTILITY page shown.`; };
  const request = async (api, msg, ok, what) => {
    const reply = await api.g.client.request(Uint8Array.from(msg), { match: (_x, raw) => { const y = M.parse(raw); return y?.model === model && ok(y); }, timeout: 3000 });
    const y = M.parse(reply.raw ?? reply);
    if (!y.ok) throw new Error(`${what}: the checksum does not match`);
    return y;
  };
  const readMemory = async (api, m) => (await request(api, M.request(model, chOf(api.ctx), 'M', m), (y) => y.kind === 'memory' && y.m === m, `Memory ${m}`)).data;
  const editMemory = async (api, m) => {
    const d = await readMemory(api, m), out = playMessages(m, api.ctx);
    if (out.length) { api.send(out); unit.playing = modeOf(d); }
    return d;
  };
  /** A memory after a parameter change the unit sent (or got). */
  function applyParam(d, x) {
    if (x.p === null || x.mode !== modeOf(d)) return null;
    const out = Uint8Array.from(d);
    if (x.p === M.P_BYPASS) { out[O.mode] = (out[O.mode] & 7) | (x.v & BYPASS); return out; }
    const r = RANGES[x.mode]?.[x.p], v = valueOf(x);
    if (!r || v < r[0] || v > r[1]) return null;
    put(out, x.p, v);
    if (x.both) { const q = x.p < M.P_RIGHT ? x.p + M.P_RIGHT : x.p - M.P_RIGHT; if (RANGES[x.mode][q]) put(out, q, v); }
    return out;
  }

  const copySide = (from, to, label) => ({
    label, title: `Every setting of the ${from ? 'right' : 'left'} channel to the ${to ? 'right' : 'left'} one. Send writes it`,
    disabled: (g) => (isMono(modeOf(g.objectData?.effect || preset(OWN[0]))) ? 'The Mono modes have one channel' : null),
    run: (api) => { const d = Uint8Array.from(api.data); d.copyWithin(SIDES[to][2], SIDES[from][2], SIDES[from][2] + M.SIDE); api.setData(d); },
  });
  const effect = {
    key: 'effect', page: 'Memory', icon: '◆', label: 'Memory', size: SIZE, cols: 4, namesFrom: ['effect'],
    init: () => preset(OWN[0]),
    params, layout, groupInfo,
    sections: SIDES.map(([key, label]) => ({ key, label })),
    nameField: { length: M.TITLE, get: titleOf, set: setTitle, chars: CHARS, label: 'Title', help: 'The characters of TITLE EDIT. Sent with the whole memory' },
    warning: (ctx) => { const d = ctx?.data?.effect; return !d || liveOk(d) ? null : `The ${NAME} plays a memory in "${MODES[unit.playing]}": changes reach it after Send.`; },
    note: () => `Each change goes to what the ${NAME} plays; Send stores this memory as ${unit.target} and plays it.`,
    target: {
      label: 'Memory', title: 'The memory Get reads and Send writes',
      options: (ctx) => range(1, MEMORIES).map((m) => { const n = memName(m, ctx); return [m, n ? `${m} ${String(n).trim()}` : String(m)]; }),
      value: () => unit.target, set: (v) => { unit.target = Number(v); },
    },
    fetch: (api) => editMemory(api, unit.target),
    receive: (raw, data) => {
      const x = M.parse(raw);
      if (x?.model !== model) return null;
      if (x.kind === 'memory' && x.ok) { unit.target = x.m; return x.data; }
      return x.kind === 'param' ? applyParam(data, x) : null;
    },
    name: nameOf, category: () => 'none', patchKinds: ['effect'],
    sendParam: (p, v, d, ctx) => {
      if (p.local || p.key === 'mode' || !liveOk(d)) return [];
      if (p.key === 'bypass') return [M.param(model, chOf(ctx), modeOf(d), M.P_BYPASS, v ? BYPASS : 0)];
      return [M.param(model, chOf(ctx), modeOf(d), p.p, v, linked(d))];
    },
    sendAll: { label: 'Send', title: 'Write this memory into the one chosen above and play it', question: (d, ctx) => storeQuestion(unit.target, d, ctx), build: (d, ctx) => memorySend(unit.target, d, ctx) },
    actions: [
      copySide(0, 1, 'Copy left to right'), copySide(1, 0, 'Copy right to left'),
      { label: 'Flat', title: 'The settings of this mode\'s factory memory: every gain 0.0 dB, notch filters, HPF and LPF off', run: (api) => { const d = preset(modeOf(api.data)); d.set(api.data.subarray(0, M.TITLE)); api.setData(d); } },
    ],
    slots: {
      label: 'Memories', banks: [[0, 'Memories 1-40']], count: () => MEMORIES, slotLabel: (_b, i) => String(i + 1),
      note: 'Edit reads a memory and plays it; Store writes the editor\'s memory there and plays it; Play sends the program change a table gives for it.',
      writable: () => true, name: nameOf,
      fetch: (api, _b, i) => { unit.target = i + 1; return editMemory(api, i + 1); },
      fetchName: async (api, _b, i) => nameOf(await readMemory(api, i + 1)),
      recall: (_b, i, ctx) => { const out = playMessages(i + 1, ctx); if (out.length) unit.playing = null; return out; },
      store: (_b, i, ctx, d) => { unit.target = i + 1; return memorySend(i + 1, d, ctx); },
      storeQuestion: (_b, i, ctx, d) => storeQuestion(i + 1, d, ctx),
    },
    toSyx: (d, ctx) => M.memoryDump(model, chOf(ctx), unit.target, d),
    fromSyx: (msgs) => { for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'memory' && x.ok && x.model === model) return x.data; } return null; },
    toCommon, fromCommon,
  };

  // ---------------------------------------------------------------- program change tables and settings
  function initSystem() {
    const d = new Uint8Array(SYS_SIZE);
    for (let i = 0; i < 4 * PROGRAMS; i++) d[i] = ((i % PROGRAMS) % MEMORIES) + 1;
    d.set(M.unhex(START[model].settings), S.channel);
    return d;
  }
  const MEM_LIST = { object: 'effect', values: range(0, MEMORIES), label: (v) => (v ? String(v) : '--'), slot: (v) => (v ? [0, v - 1] : null) };
  const set = (key, label, group, offset, options, help, extra = {}) => ({ key, label, group, section: 'set', offset, options, help, ...extra });
  const networkNote = 'Y-485 NETWORK: units linked by the Y-485 connectors.';
  const sysParams = [
    ...BANK_NAMES.map((n, b) => set(`ch${b}`, `CH ${n}`, 'MIDI control', S.channel + b, [[0, 'OMNI'], ...range(1, 16).map((c) => [c, String(c)]), [17, 'OFF']], `The channel the unit listens on while bank ${n} is in use`)),
    set('bank', 'BANK', 'MIDI control', S.bank, BANK_NAMES.map((n, b) => [b, n]), 'The bank whose table program changes use'),
    set('emphasis', 'EMPHASIS', 'System set up', S.emphasis, [[0, 'OFF'], [1, 'ON']], 'SYSTEM SET UP: EMPHASIS', { control: 'switch' }),
    ...(GEQ ? [] : [set('input', 'INP.MODE', 'System set up', S.input, [[0, 'L-MONO'], [1, 'R-MONO']], 'The input the Mono modes take')]),
    set('delayUnit', 'DELAY DISPLAY', 'System set up', S.delayUnit, [[0, 'SECONDS'], [1, 'METERS'], [2, 'FEET']], 'How the unit shows its delay times'),
    set('protect', 'SOFTWARE PROTECT', 'System set up', S.protect, [[0, 'OFF'], [1, 'ON']], 'Set it on the unit: with ON it takes nothing over MIDI, not even OFF', { readOnly: true }),
    set('commIo', 'COMM.I/O', 'Y-485', S.commIo, [[0, 'OFF'], [1, 'PGM CHANGE'], [2, 'ALL']], 'What goes over the Y-485 connection'),
    set('group', 'REMOTE GROUP', 'Y-485', S.group, [[0, '*'], ...range(1, 7).map((v) => [v, String(v)])], 'The group of units addressed (* all)'),
    set('device', 'REMOTE DEVICE', 'Y-485', S.device, [[0, '*'], ...range(1, 31).map((v) => [v, String(v)])], 'The unit addressed (* all)'),
    set('localGroup', 'LOCAL GROUP', 'Y-485', S.localGroup, range(1, 7).map((v) => [v, String(v)]), 'This unit\'s own group, set on the unit', { readOnly: true }),
    set('localDevice', 'LOCAL DEVICE', 'Y-485', S.localDevice, range(1, 31).map((v) => [v, String(v)]), 'This unit\'s own number, set on the unit', { readOnly: true }),
    set('rate', 'RATE', 'Y-485', S.rate, [[0, '38400'], [1, '9600']], 'The speed of the network, set on the unit', { readOnly: true }),
    ...range(0, 3).flatMap((b) => range(0, PROGRAMS - 1).map((p) => ({
      key: `b${b}p${p}`, label: `PGM ${p + 1}`, section: BANK_NAMES[b], group: `Bank ${BANK_NAMES[b]}, PGM ${p - (p % 16) + 1}-${p - (p % 16) + 16}`, offset: b * PROGRAMS + p, bank: b,
      options: programChoices(null, MEM_LIST), dynamic: (_d, ctx) => ({ options: programChoices(ctx, { ...MEM_LIST, names: ctx?.names?.effect }) }),
      help: `Program change ${p + 1} (value ${p}) plays this memory while bank ${BANK_NAMES[b]} is in use (-- nothing)`,
    }))),
  ];
  const tableDump = (b, d, ctx) => M.bankDump(model, chOf(ctx), b + 1, d.subarray(b * PROGRAMS, (b + 1) * PROGRAMS));
  // a sent ON could not be taken back over MIDI: the settings always go out with PROTECT OFF
  const settings = (d, ctx) => { const x = Uint8Array.from(d); x[S.protect] = 0; return M.settingsDump(model, chOf(ctx), x); };
  const allDumps = (d, ctx) => [...range(0, 3).map((b) => tableDump(b, d, ctx)), settings(d, ctx)];
  function intoSystem(d, x) {
    if (x?.model !== model || !x.ok) return false;
    if (x.kind === 'bank' && x.b >= 1 && x.b <= 4) d.set(x.table, (x.b - 1) * PROGRAMS); else if (x.kind === 'settings') d.set(x.data, S.channel); else return false;
    return true;
  }
  const system = {
    key: 'system', mainlib: false, page: 'System', icon: '⚙', label: 'System', size: SYS_SIZE, cols: 4, autoLoad: true, namesFrom: ['effect'],
    init: initSystem, params: sysParams, groupInfo: { 'Y-485': { note: networkNote } },
    sections: [{ key: 'set', label: 'Settings' }, ...BANK_NAMES.map((n) => ({ key: n, label: `Program changes ${n}` }))],
    warning: () => (unit.sysRead ? null : 'These settings have not been read from the unit: changes stay here until Get from device or Send.'),
    note: 'A change is stored on the unit at once.',
    fetch: async (api) => {
      const d = Uint8Array.from(api.data), ch = chOf(api.ctx);
      for (let b = 0; b < 4; b++) intoSystem(d, await request(api, M.request(model, ch, 'T', b + 1), (y) => y.kind === 'bank' && y.b === b + 1, `Program changes ${BANK_NAMES[b]}`));
      intoSystem(d, await request(api, M.request(model, ch, 'S'), (y) => y.kind === 'settings', 'Settings'));
      unit.sysRead = true; unit.bank = d[S.bank];
      return d;
    },
    receive: (raw, data) => { const d = Uint8Array.from(data), x = M.parse(raw); if (!intoSystem(d, x)) return null; if (x.kind === 'settings') unit.bank = d[S.bank]; return d; },
    sendParam: (p, _v, d, ctx) => {
      if (!unit.sysRead) return [];
      if (p.bank !== undefined) return [tableDump(p.bank, d, ctx)];
      unit.bank = d[S.bank];
      return [settings(d, ctx)];
    },
    sendAll: {
      label: 'Send', title: 'Send the four program change tables and the settings',
      question: () => (unit.sysRead ? `Replace the four program change tables and the settings of the ${NAME}?` : `The unit's settings have not been read. Replace the program change tables and settings of the ${NAME} by the ones shown here? Cancel and use Get from device to see its own first.`),
      build: (d, ctx) => { unit.sysRead = true; unit.bank = d[S.bank]; return allDumps(d, ctx); },
    },
    actions: [{ label: 'Factory settings', title: 'The tables and settings the factory initialisation writes; Send stores them', run: (api) => api.setData(initSystem()) }],
    toSyx: (d, ctx) => allDumps(d, ctx).flat(),
    fromSyx: (msgs) => { const d = initSystem(); let any = false; for (const raw of msgs) any = intoSystem(d, M.parse(raw)) || any; return any ? d : null; },
  };

  // ---------------------------------------------------------------- translation
  const bandOf = (b) => ({ name: b.label, kind: b.notch ? 'notch' : b.type, hz: b.hz ?? b.f, ...(b.notch || /cut$/.test(b.type) ? {} : { gain: b.g }), ...(b.nominal ? { q: b.notch ? b.nominal : b.q } : {}) });
  const bandsOf = (list) => list.filter((b, i) => b.on && !(/cut$/.test(b.type) && list[i - 1]?.label === b.label && list[i - 1]?.type === b.type)).map(bandOf);
  function toCommon(d) {
    const mode = modeOf(d), left = bandsOf(chainOf(d, 0)), right = isMono(mode) ? null : bandsOf(filtersOf(d, 1));
    const att = get(d, P.att), delays = [0, M.P_RIGHT].filter((x) => RANGES[mode][x]).map((x) => (get(d, x + P.delayOn) ? get(d, x) / 44.1 : 0));
    const eq = { type: MODES[mode], bands: left, level: att ? 10 ** (-parseFloat(ATT[att]) / 20) : 0, bypass: (d[O.mode] & BYPASS) !== 0, ...(right ? { sections: [left, right] } : {}) };
    return {
      model: 1, kind: 'effect', name: nameOf(d), effects: { eq, ...(delays.some((x) => x) ? { delay: { leftMs: delays[0], rightMs: delays[1] ?? delays[0] } } : {}) },
      extra: { family: FAMILY, model: NAME, type: MODES[mode], data: Array.from(d.slice(0, SIZE)), match: hashBytes(d.slice(0, SIZE)) },
    };
  }
  const nearest = (values, want, f) => values.reduce((a, x) => (Math.abs(f(x) - want) < Math.abs(f(a) - want) ? x : a));
  const nearHz = (hz) => nearest(range(1, 241), Math.log(hz), (i) => Math.log(hzOf(i)));
  const nearQ = (q) => nearest(range(14, 40), Math.log(q), (i) => Math.log(parseFloat(Q[i])));
  /** The bands of a source as eqgraph's forms. */
  const spec = (src) => src.flatMap((b) => {
    const f = b.hz, q = Number(b.q) || undefined;
    if (b.kind === 'notch') return [{ type: 'peak', f, g: NOTCH_DB, q: (q || 1) / 10 ** (NOTCH_DB / 40) }];
    if (b.kind === 'lowcut' || b.kind === 'highcut') return [{ type: b.kind, f, q }];
    return [{ type: ['lowshelf', 'highshelf'].includes(b.kind) ? b.kind : 'peak', f, g: Number(b.gain) || 0, q }];
  });
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra;
    if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === SIZE) { r.mapped.push(`Memory (exact, ${x.type || NAME})`); return { data: fit(Uint8Array.from(x.data, (y) => y & 255), model), report: tidy(r) }; }
    const like = base?.length === SIZE && own(model, base) ? modeOf(base) : OWN[0], eq = c?.effects?.eq;
    const clean = (list) => (Array.isArray(list) ? list : []).filter((b) => Number.isFinite(b?.hz) && b.hz > 0);
    const sections = Array.isArray(eq?.sections) && eq.sections.length > 1 ? eq.sections.map(clean) : null, both = [sections?.[0] ?? clean(eq?.bands), sections?.[1] ?? clean(eq?.bands)];
    if (!both[0].length && !both[1].length) {
      const d = base?.length === SIZE ? fit(base, model) : preset(like);
      if (c?.name) setTitle(d, c.name);
      r.dropped.push('No EQ bands in the source: the memory keeps its EQ');
      return { data: d, report: tidy(r) };
    }
    const d = preset(like), limit = RANGES[like][GEQ ? P.eq : P.eq + 1][1];
    setTitle(d, c?.name || TITLES[like]);
    const step = (g) => clamp(Math.round((Number(g) || 0) * 2), -limit, limit);
    const spare = [];
    SIDES.forEach(([, , , first], side) => {
      if (isMono(like) && side) return;
      const src = both[side], notches = src.filter((b) => b.kind === 'notch'), cuts = src.filter((b) => /cut$/.test(b.kind)), rest = src.filter((b) => !notches.includes(b) && !cuts.includes(b));
      notches.slice(0, NOTCHES).forEach((b, n) => { const p = P.notch + 3 * n + first; put(d, p, nearHz(b.hz)); put(d, p + 1, nearQ(b.q || 1)); put(d, p + 2, 1); });
      for (const b of cuts) { const [p, on] = b.kind === 'lowcut' ? [P.hpf, P.hpfOn] : [P.lpf, P.lpfOn]; put(d, p + first, nearHz(b.hz)); put(d, on + first, 1); }
      if (notches.length > NOTCHES) spare.push(`${notches.length - NOTCHES} notch filters`);
      if (GEQ) {
        // the gains whose summed curve comes nearest to the source's at the bands: neighbours reach into each other
        const want = eqResponse(spec(rest), GEQ_HZ).map((v) => clamp(v, -limit / 2, limit / 2)), g = want.map((v) => step(v));
        for (let pass = 0; pass < 12; pass++) {
          g.forEach((v, i) => put(d, P.eq + i + first, v));
          const now = eqResponse(filtersOf(d, side).filter((b) => b.gain), GEQ_HZ);
          g.forEach((v, i) => { g[i] = clamp(v + Math.round((want[i] - now[i]) * 1.4), -limit, limit); });
        }
        return;
      }
      const lowOk = RANGES[like][P.eq + 2 + first][0] === 13, highOk = RANGES[like][P.eq + 4 * 5 + 2 + first][0] === 13;
      const low = lowOk ? rest.find((b) => b.kind === 'lowshelf') : null, high = highOk ? rest.find((b) => b.kind === 'highshelf') : null;
      const peaks = rest.filter((b) => b !== low && b !== high && !/shelf$/.test(b.kind)).sort((a, b) => Math.abs(b.gain || 0) - Math.abs(a.gain || 0));
      const places = range(0, BANDS - 1).filter((n) => !(low && n === 0) && !(high && n === 5));
      const used = peaks.slice(0, places.length).sort((a, b) => a.hz - b.hz);
      const write = (n, b, q) => { const p = P.eq + 4 * n + first; put(d, p, nearHz(b.hz)); put(d, p + 1, step(b.gain)); put(d, p + 2, q); put(d, p + 3, 1); };
      if (low) write(0, low, 13);
      if (high) write(5, high, 13);
      used.forEach((b, i) => write(places[i], b, nearQ((Number(b.q) || 1) * half(b.gain || 0))));
      if (peaks.length > used.length) spare.push(`${peaks.length - used.length} more bands (${places.length} fit)`);
    });
    if (Number.isFinite(eq.level)) for (const [, , , first] of SIDES) if (RANGES[like][P.att + first]) put(d, P.att + first, eq.level > 0 ? nearest(range(1, 141), Math.max(0, -20 * Math.log10(eq.level)), (i) => parseFloat(ATT[i])) : 0);
    if (eq.bypass) d[O.mode] |= BYPASS;
    const dl = c.effects?.delay;
    if (Number.isFinite(dl?.leftMs)) [dl.leftMs, dl.rightMs].forEach((ms, side) => { const p = SIDES[side][3], rg = RANGES[like][p]; if (rg && Number.isFinite(ms)) { put(d, p, clamp(Math.round(ms * 44.1), ...rg)); put(d, p + 1, 1); } });
    r.approximated.push(GEQ ? `EQ as ${MODES[like]}: the source's curve at the 30 bands` : `EQ as ${MODES[like]}: frequency, gain and Q to the nearest steps`);
    for (const s of new Set(spare)) r.dropped.push(s);
    for (const k of Object.keys(c?.effects || {})) if (k !== 'eq' && !(k === 'delay' && Number.isFinite(dl?.leftMs))) r.dropped.push(`Effect ${k}`);
    return { data: fit(d, model), report: tidy(r) };
  }

  // ---------------------------------------------------------------- demo mode: the unit as its OS acts
  function simulate() {
    const mem = range(1, MEMORIES).map((m) => preset(Number(START[model].modes[m - 1])));
    const st = { memories: mem, system: initSystem(), playing: 1, buffer: Uint8Array.from(mem[0]) };
    const mine = (ch) => { const c = st.system[S.channel + st.system[S.bank]]; return c === 0 || c === ch + 1; };
    const out = () => Math.max(0, st.system[S.channel + st.system[S.bank]] - 1) & 15;
    return {
      state: st,
      handle(b) {
        if (st.system[S.protect]) return [];
        if ((b[0] & 0xf0) === 0xc0) {
          const m = mine(b[0] & 15) ? st.system[PROGRAMS * st.system[S.bank] + (b[1] & 127)] : 0;
          if (m >= 1 && m <= MEMORIES) { st.playing = m; st.buffer = Uint8Array.from(st.memories[m - 1]); }
          return [];
        }
        const x = M.parse(b);
        if (x?.model !== model || !mine(x.ch)) return [];
        if (x.kind === 'param') { st.buffer = applyParam(st.buffer, x) || st.buffer; return []; }
        if (x.kind === 'request') {
          if (x.what === 'M') return x.n >= 1 && x.n <= MEMORIES ? [M.memoryDump(model, out(), x.n, st.memories[x.n - 1])] : [];
          if (x.what === 'T') return x.n >= 1 && x.n <= 4 ? [tableDump(x.n - 1, st.system, { channel: out() })] : [];
          return [M.settingsDump(model, out(), st.system)];
        }
        if (x.kind === 'select') { if (x.b >= 1 && x.b <= 4) st.system[S.bank] = x.b - 1; return []; }
        if (x.kind === 'memory' && x.ok && x.m >= 1 && x.m <= MEMORIES) st.memories[x.m - 1] = Uint8Array.from(x.data);
        else if (x.ok) { const keep = st.system.slice(S.localGroup, S.protect); intoSystem(st.system, x); st.system.set(keep, S.localGroup); }
        return [];
      },
    };
  }

  // ---------------------------------------------------------------- messages by name, files
  const labelOf = new Map(params.filter((p) => p.p !== undefined).map((p) => [p.p, p]));
  function describe(raw) {
    const x = raw?.length ? M.parse(raw) : null;
    if (x?.model !== model) return null;
    const bad = x.ok === false ? ', bad checksum' : '';
    if (x.kind === 'param') {
      if (x.p === null) return `${NAME} panel: another filter or band selected`;
      if (x.p === M.P_BYPASS) return `${NAME} BYPASS ${x.v & BYPASS ? 'ON' : 'OFF'}`;
      const p = labelOf.get(x.p), row = p && layout.find((l) => l.group === p.group)?.rows?.find((y) => y.keys.includes(p.key))?.label;
      const v = valueOf(x);
      return p ? `${NAME} ${x.both ? 'both channels' : p.group.split(':')[0]}${row ? ` ${row}` : ''} ${p.label} = ${p.format ? p.format(v) : p.options.find(([y]) => y === v)?.[1] ?? v}` : `${NAME} parameter ${x.p} = ${x.v}`;
    }
    if (x.kind === 'request') return `${NAME} request ${x.what === 'M' ? `memory ${x.n}` : x.what === 'T' ? `program changes ${BANK_NAMES[x.n - 1] ?? x.n}` : 'settings'}`;
    if (x.kind === 'select') return `${NAME} select bank ${BANK_NAMES[x.b - 1] ?? x.b}`;
    if (x.kind === 'memory') return `${NAME} memory ${x.m}: ${nameOf(x.data)} (${MODES[modeOf(x.data)] ?? 'unknown mode'})${bad}`;
    return `${NAME} ${x.kind === 'bank' ? `program changes ${BANK_NAMES[x.b - 1] ?? x.b}` : 'settings'}${bad}`;
  }
  function libraryItems(msgs) {
    const items = [];
    let sys = null;
    for (const raw of msgs) {
      const x = M.parse(raw);
      if (x?.model !== model || !x.ok) continue;
      if (x.kind === 'memory') items.push({ key: String(items.length), label: `Memory ${x.m}`, name: nameOf(x.data), object: 'effect', data: x.data, msgs: [raw] });
      else { sys = sys || initSystem(); if (intoSystem(sys, x)) items.push({ key: String(items.length), label: x.kind === 'bank' ? `Program changes ${BANK_NAMES[x.b - 1]}` : 'Settings', name: '', object: 'system', data: Uint8Array.from(sys), msgs: [raw] }); }
    }
    return items;
  }
  /** The pause after a message (def.gapAfter): its time on the wire and the time the OS works on it (emulator). */
  const TIMES = { param: 45, memory: 45, bank: 40, settings: 60, select: 20 };
  function gapAfter(bytes) {
    const wire = bytes.length * 0.32;
    if ((bytes[0] & 0xf0) === 0xc0) return wire + 200;
    const x = M.parse(bytes);
    return x ? wire + (TIMES[x.kind] ?? 0) + (x.both ? 20 : 0) : 0;
  }
  // the unit waits 0.4 s after a dump before it sends the next one
  const step = (kind, n, label, group, entry, is) => ({ label, group, entry, bytes: (ctx) => M.request(model, chOf(ctx), kind, n), expect: 1, timeout: 3000, seconds: 0.5, accept: (raw) => { const x = M.parse(raw); return x?.model === model && is(x); } });

  const def = {
    coverage: `Edits the ${NAME}'s memories (${GEQ ? 'both graphic EQs of 30 bands in both ranges' : 'the parametric bands with their shelves in the Stereo and Mono modes'}, notch filters, HPF, LPF, delay, input attenuator, BYPASS, title, with the ranges and value texts of its display) live, reads and writes memories 1-40, plays any memory, and edits the program change tables A-D and the settings. Validated in an emulator of its OS (V${FIRMWARE.version}), not on hardware.`,
    deviceId: false, // its messages carry the MIDI channel only
    identity: false, // and it answers no identity request (checked in the emulator)
    keyboard: false, // notes and controllers do nothing
    unitSetup: [
      { name: 'UTILITY pages', value: 'closed', where: 'the display shows the EQ, a filter or the title', need: 'everything this editor reads and sends.', required: true },
      { name: 'SOFTWARE PROTECT', value: 'OFF', where: 'UTILITY, SOFTWARE PROTECT: OPERATION', need: 'everything this editor sends.', required: true },
      { name: 'MIDI channel', value: 'the channel here, or OMNI', where: 'UTILITY, MIDI CONTROL: CH', need: 'everything this editor reads and sends.', required: true, more: 'Each bank A-D has its own channel; the one of the bank in use counts. OMNI on a fresh unit.' },
    ],
    minGap: 10,
    gapAfter,
    requests: [
      { label: 'Memory (the one chosen on the Memory page)', bytes: (ctx) => M.request(model, chOf(ctx), 'M', unit.target), timeout: 3000 },
      ...BANK_NAMES.map((n, b) => ({ label: `Program changes ${n}`, bytes: (ctx) => M.request(model, chOf(ctx), 'T', b + 1), timeout: 3000 })),
      { label: 'Settings', bytes: (ctx) => M.request(model, chOf(ctx), 'S'), timeout: 3000 },
    ],
    fullDump: [
      ...range(1, MEMORIES).map((m) => step('M', m, `Memory ${m}`, 'the 40 memories', 'Memories 1-40', (x) => x.kind === 'memory' && x.m === m)),
      ...range(1, 4).map((b) => step('T', b, `Program changes ${BANK_NAMES[b - 1]}`, 'the program change tables', 'Program changes and settings', (x) => x.kind === 'bank' && x.b === b)),
      step('S', 0x20, 'Settings', 'the settings', 'Program changes and settings', (x) => x.kind === 'settings'),
    ],
    isOwn: (raw) => M.parse(raw)?.model === model,
    recognise: (raw) => { const x = M.parse(raw); return x?.model === model && ['memory', 'bank', 'settings'].includes(x.kind) && x.ok; },
    describe, libraryItems, simulate,
    objects: [effect, system],
    midiNotes: [
      'SysEx is taken on the channel of the bank in use, any channel with OMNI, nothing with OFF. Nothing is taken with SOFTWARE PROTECT ON or while a UTILITY page is shown.',
      `Parameter change F0 43 1n 1E 0${M.MODELS[model].code} sl ph pl 00 v v v v F7, live, also sent by the unit for each edit on its panel: s the mode (refused when the unit is in another), l 1 for both channels, p in nybbles (0-36h left, 37h-6Dh right, 6Eh BYPASS), v 16 bits in nybbles.`,
      `Requests F0 43 2n 7E "${String.fromCharCode(...M.MODELS[model].header)}" k m F7: M (memory 1-40), T (program changes, bank 1-4), S 20 (settings).`,
      'Dumps F0 43 0n 7E, the count (7 bits each), the same name, k m, the data, F7 after a checksum: -(sum of the counted bytes) & 7Fh. A memory is stored and not played: a program change plays it.',
      'Bank select: the request with U and the bank 1-4, then six bytes 00.',
      'Program change n plays the memory entry n of the current bank\'s table gives. Notes, control changes, pressure and pitch bend do nothing.',
    ],
  };
  return { def, _test: { model, unit, effect, system, params, sysParams, layout, groupInfo, toCommon, fromCommon, applyParam, playMessages, describe, libraryItems, gapAfter, simulate, initSystem, liveOk, fit: (d) => fit(d, model) } };
}

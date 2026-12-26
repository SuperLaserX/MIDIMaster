// The MC-808's samples over MIDI: names, the settings of a sample, playing it, and the unit's own sample processing. No manual names these
// messages: they were found in the unit's OS 1.03 (docs/devices/roland-mc808.md, "Samples").
//   DT1 0F 01 00 00  bank (2 USER, 3 CARD), number (2 x 7 bits): the sample the other messages are for
//   0F 02 00 00      the settings of that sample, 215 bytes
//   DT1 0F 01 20 00  1 plays it, 0 stops it
//   DT1 0F 01 11 ... 0F 01 17  processing; the unit sends its progress (0F 01 10 00), then the number of the result (0F 01 00 00) or an error (0F 01 10 01)
// The audio: roland-sample-audio.js, which makes the page of this one. Changes are in the unit's sample memory: they are gone at power off until the samples are written on the unit.

import { dt1, rq1, parseDt1, addrToInt, intToAddr } from '../../core/midi/roland.js';
import { byteName, charRange } from '../generic/namefield.js';
import { noteName } from './roland-xv-map.js';
import { namesPage } from './roland-mc909-names.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const SELECT = [0x0f, 1, 0, 0], PROGRESS = [0x0f, 1, 0x10, 0], ERROR = [0x0f, 1, 0x10, 1], PLAY = [0x0f, 1, 0x20, 0], SETTINGS = [0x0f, 2, 0, 0], NAMES = [0x0f, 0, 7, 2], TOTAL = [0x0f, 0, 0x0f, 0], FREE = [0x0f, 0, 0x0f, 1];
export const SAMPLE_SIZE = 215;
const PAGE = 50; // names in one answer
const KINDS = [{ bank: 2, label: 'USER', count: 2000, page: 0 }, { bank: 3, label: 'CARD', count: 7000, page: 32 * 128 }];
export const SAMPLE_BANKS = KINDS.flatMap((k) => range(Math.ceil(k.count / 128), (i) => ({ ...k, from: i * 128, n: Math.min(128, k.count - i * 128), label: `${k.label} ${i * 128 + 1}-${Math.min(k.count, i * 128 + 128)}`, short: k.label })));
const num4 = (n) => String(n).padStart(4, '0');

/** The unit's own table (8C0DE700, entries 1819 up): offset, bytes, bits of the first byte, lowest, highest, first value. */
const VALUE = (at, bytes) => ({
  get: (d) => { let v = 0; for (let i = 0; i < bytes; i++) v = v * (bytes === 2 ? 16 : 128) + d[at + i]; return v; },
  set: (d, v) => { for (let i = bytes - 1; i >= 0; i--) { const m = bytes === 2 ? 16 : 128; d[at + i] = v % m; v = Math.floor(v / m); } },
});
const signed = (v) => (v > 64 ? `+${v - 64}` : String(v - 64));
const POINT_MAX = 2 ** 28 - 1; // what the unit keeps of the 32 bits
const DEF = [
  ['Start', 'Points', 16, 5, 0, POINT_MAX, 0], ['Loop start', 'Points', 21, 5, 0, POINT_MAX, 0], ['End', 'Points', 26, 5, 0, POINT_MAX, 0], ['Last point', 'Points', 31, 5, 0, POINT_MAX, 0, { readOnly: true }],
  ['Beats in the sample', 'Beats', 36, 1, 0, 31, 0], ['Start beat', 'Beats', 37, 1, 0, 31, 0], ['End beat', 'Beats', 38, 1, 0, 31, 0],
  ...range(32, (i) => [`Beat ${i + 1}`, 'Beat points', 39 + 5 * i, 5, 0, POINT_MAX, 0]),
  ['Start fine', 'Points', 199, 2, 0, 255, 0], ['Loop start fine', 'Points', 201, 2, 0, 255, 0], ['End fine', 'Points', 203, 2, 0, 255, 0],
  ['Loop mode', 'Play', 205, 1, 0, 3, 0, { options: ['FWD', 'ONE-SHOT', 'REV', 'REV-ONE'].map((s, i) => [i, s]) }],
  ['Loop tune', 'Play', 206, 1, 14, 114, 64, { format: signed }],
  ['Original key', 'Play', 207, 1, 0, 127, 60, { format: noteName }],
  ['Time stretch type', 'Play', 208, 1, 0, 9, 0, { options: range(10, (i) => [i, `TYPE${String(i + 1).padStart(2, '0')}`]) }],
  ['BPM', 'Play', 209, 3, 500, 30000, 12000, { format: (v) => (v / 100).toFixed(2), knobScale: 'raw' }],
  ['Gain', 'Play', 212, 1, 0, 2, 1, { help: '1 is the value of a new sample. The unit has no text for this setting.' }],
  ['Level', 'Play', 213, 1, 1, 127, 127], ['Fine tune', 'Play', 214, 1, 14, 114, 64, { format: signed }],
];

/** The processes: form fields and the message. Each makes a new sample, or replaces the one that is selected. */
const PROCESS = {
  normalize: { label: 'Normalize', at: 0x13, bytes: () => [] },
  truncate: { label: 'Truncate (cut before Start and after End)', at: 0x11, bytes: () => [] },
  pre: { label: 'Pre-emphasis', at: 0x12, bytes: () => [0] },
  de: { label: 'De-emphasis', at: 0x12, bytes: () => [1] },
  amp: { label: 'Amp (louder or softer)', at: 0x14, fields: [{ key: 'rate', label: 'Amp rate (0-400 %, 100: no change)', type: 'number', min: 0, max: 400, value: 100 }], bytes: (f) => [f.rate >> 7, f.rate & 127] },
  stretch: {
    label: 'Time stretch (always a new sample)', at: 0x15, own: true,
    fields: [{ key: 'rate', label: 'Rate (50.0-200.0 %)', type: 'number', min: 50, max: 200, value: 100 }, { key: 'type', label: 'Type (1-10)', type: 'number', min: 1, max: 10, value: 1 }, { key: 'quality', label: 'Quality adjust (1-10)', type: 'number', min: 1, max: 10, value: 1 }],
    bytes: (f) => { const v = Math.round(f.rate * 10) * 100; return [v >> 14, (v >> 7) & 127, v & 127, f.type, f.quality]; },
  },
};
const ERRORS = { 1: 'the sample is too short', 11: 'there is no such sample' }; // the unit's own checks before it starts
const clampField = (x, v) => Math.min(x.max, Math.max(x.min, Number.isFinite(v) ? v : x.value));

/** io: { N, MODEL, read(api, address, size, opts), list: the number of its list of samples (namesPage), cards: false: it has no memory card } */
export function sampleObject({ N, MODEL, read, list = 7, cards = true }) {
  const say = (ctx, at, data) => dt1(MODEL, ctx.deviceId, at, data);
  const isAt = (raw, at) => { const p = raw && parseDt1(Uint8Array.from(raw), MODEL); return p?.ok && p.addr.every((b, i) => b === at[i]) ? p.data : null; };
  const params = DEF.map(([label, group, offset, bytes, min, max, def, more = {}]) => ({
    key: `sm${offset}`, label, group, section: 'sample', offset, wide: bytes, min, max, def, ...(bytes > 1 ? VALUE(offset, bytes) : {}), ...(bytes === 5 || bytes === 2 ? { control: 'number' } : {}), ...more,
    send: (_v, ctx, d) => (more.readOnly ? [] : say(ctx, intToAddr(addrToInt(SETTINGS) + offset), Array.from(d.slice(offset, offset + bytes)))),
  }));
  const init = () => { const d = new Uint8Array(SAMPLE_SIZE).fill(32, 0, 16); for (const p of params) { if (p.set) p.set(d, p.def); else d[p.offset] = p.def; } return d; };
  const nameOf = (d) => String.fromCharCode(...d.slice(0, 16));
  const selectMsg = (ctx, bank, number) => say(ctx, SELECT, [bank, number >> 7, number & 127]);
  const numberOf = (bank, i) => SAMPLE_BANKS[bank].from + i + 1;
  async function selected(api) {
    const [bank, hi, lo] = await read(api, addrToInt(SELECT), 3);
    return hi * 128 + lo ? { bank, number: hi * 128 + lo } : null;
  }
  const settings = (api) => read(api, addrToInt(SETTINGS), SAMPLE_SIZE);
  async function scanBank(api, bank, onName, stop) {
    const b = SAMPLE_BANKS[bank], first = Math.floor(b.from / PAGE), last = Math.floor((b.from + b.n - 1) / PAGE);
    const names = range(b.n, () => '');
    for (let p = first; p <= last && !stop?.(); p++) for (const { number, name } of await namesPage(api, MODEL, b.page + p, list)) if (number > b.from && number <= b.from + b.n) names[number - b.from - 1] = name;
    if (!stop?.()) names.forEach((n, i) => onName(i, n));
  }

  /** Sends a process and follows the unit's progress to its result: the number of the sample it made. */
  async function run(api, msg, label) {
    api.g.setBusy?.(1, `${label}: the ${N} is working`);
    let end = null;
    try {
      await api.g.client.request(Uint8Array.from(msg), {
        collect: (_m, raw) => { const d = isAt(raw, PROGRESS); if (d) api.g.setBusy?.(1, `${label}: ${d[0]} %`); return !!d; },
        match: (_m, raw) => { const e = isAt(raw, ERROR), s = isAt(raw, SELECT); if (!e && !s) return false; end = e ? { error: e[0] } : { bank: s[0], number: s[1] * 128 + s[2] }; return true; },
        timeout: 8000, quiet: 15000,
      });
    } catch { api.toast(`The ${N} did not say how "${label}" ended. Look at its screen.`, 'warn', 9000); return null; } finally { api.g.setBusy?.(0); }
    if (end.error !== undefined) { api.toast(`The ${N} could not do "${label}": ${ERRORS[end.error] ?? `its error ${end.error}`}.`, 'warn', 9000); return null; }
    api.toast(`${label}: done. The result is ${KINDS.find((k) => k.bank === end.bank)?.label ?? ''} ${num4(end.number)}. Write the samples on the ${N} to keep it.`, 'good', 9000);
    return end;
  }
  const NOTE = `The manual does not name this function and it was not checked on a real ${N}. Keep your own copy of samples you need: over USB, or written on the unit.`;
  const show = async (api) => { api.setData(await settings(api)); api.refresh?.(); };
  async function process(api) {
    const now = await selected(api).catch(() => null);
    if (!now) { api.toast('Choose a sample in the list first.', 'warn'); return false; }
    const f = await api.form('Process the sample', [
      { key: 'what', label: 'Process', type: 'select', options: Object.entries(PROCESS).map(([k, p]) => [k, p.label]) },
      { key: 'to', label: 'Result', type: 'select', options: [['new', 'A new sample'], ['same', 'Replace this sample']] },
    ], 'Next', NOTE);
    const p = f && PROCESS[f.what];
    if (!p) return false;
    const more = p.fields ? await api.form(p.label, p.fields, 'Start') : {};
    if (!more) return false;
    for (const x of p.fields ?? []) more[x.key] = clampField(x, more[x.key]);
    const label = p.label.replace(/ \(.*/, ''), same = f.to === 'same' && !p.own;
    if (same && !(await api.confirm(label, `Replace ${KINDS.find((k) => k.bank === now.bank)?.label} ${num4(now.number)} "${nameOf(api.data).trim()}" with the result? The ${N} cannot undo this.`, 'Replace'))) return false;
    if (!(await run(api, say(api.ctx, [0x0f, 1, p.at, 0], [...(p.own ? [] : [same ? 1 : 0]), ...p.bytes(more)]), label))) return false;
    await show(api);
    return true;
  }
  async function combine(api) {
    const f = await api.form('Combine samples', [
      { key: 'bank', label: 'Bank', type: 'select', options: KINDS.map((k) => [String(k.bank), k.label]) },
      { key: 'list', label: 'Sample numbers, in order (2 to 16)', value: '1, 2' },
    ], 'Combine', `The samples are joined one after the other to a new sample. ${NOTE}`);
    if (!f) return false;
    const kind = KINDS.find((k) => String(k.bank) === f.bank), list = f.list.split(/[^\d]+/).filter(Boolean).map(Number);
    if (list.length < 2 || list.length > 16 || list.some((n) => n < 1 || n > kind.count)) { api.toast(`Give 2 to 16 numbers from 1 to ${kind.count}.`, 'warn'); return false; }
    api.send([selectMsg(api.ctx, kind.bank, list[0])]);
    if (!(await run(api, say(api.ctx, [0x0f, 1, 0x17, 0], list.flatMap((n) => [1, kind.bank, n >> 7, n & 127])), 'Combine'))) return false;
    await show(api);
    return true;
  }
  async function memory(api) {
    const five = (d) => d.reduce((a, b) => a * 128 + b, 0), get = (at) => api.request(rq1(MODEL, api.ctx.deviceId, at, 1), (raw) => isAt(raw, at)?.length === 5, (raw) => isAt(raw, at));
    const total = five(await get(TOTAL)), free = five(await get(FREE));
    api.toast(total ? `Sample memory: ${Math.round((free / total) * 1000) / 10} % free.` : `The ${N} has no sample memory to show.`, 'info', 8000);
  }

  const slotLabel = (bank, i) => `${SAMPLE_BANKS[bank].short} ${num4(numberOf(bank, i))}`;
  return {
    key: 'sample', page: 'Samples', icon: '∿', label: 'Sample', mainlib: false, size: SAMPLE_SIZE, init, params, cols: 3,
    sections: [{ key: 'sample', label: 'Sample' }], name: nameOf,
    nameField: { ...byteName({ at: 0, length: 16 }), chars: charRange(32, 126), help: 'Up to 16 letters, figures and signs.', send: (d, ctx) => say(ctx, SETTINGS, Array.from(d.slice(0, 16))) },
    fetch: async (api) => { if (!(await selected(api))) throw new Error('Choose a sample in the list first.'); return settings(api); },
    receive: (raw, data) => {
      const p = parseDt1(Uint8Array.from(raw), MODEL), at = p?.ok ? addrToInt(p.addr) - addrToInt(SETTINGS) : -1;
      if (at < 0 || at + p.data.length > SAMPLE_SIZE) return null;
      const d = Uint8Array.from(data); d.set(p.data, at); return d;
    },
    note: `The settings of the sample selected in the list. They count at once and are gone at power off, until you write the samples on the ${N}.`,
    actions: [
      { label: 'Play', title: 'The unit plays the sample', run: (api) => { api.send([say(api.ctx, PLAY, [1])]); } },
      { label: 'Stop', title: 'Stops the sample', run: (api) => { api.send([say(api.ctx, PLAY, [0])]); } },
      { label: 'Process', title: 'Normalize, truncate, emphasis, amp or time stretch, done by the unit', run: process },
      { label: 'Combine', title: 'Joins samples to a new one', run: combine },
      { label: 'Sample memory', title: 'How much sample memory is free', run: memory },
    ],
    slots: {
      label: 'Samples', banks: () => SAMPLE_BANKS.map((b, i) => [i, b.label]).filter(([i]) => cards || SAMPLE_BANKS[i].bank !== 3), count: (b) => SAMPLE_BANKS[b].n, slotLabel, name: nameOf,
      recall: (bank, i, ctx) => [selectMsg(ctx, SAMPLE_BANKS[bank].bank, numberOf(bank, i)), say(ctx, PLAY, [1])],
      fetch: async (api, bank, i) => { api.send([selectMsg(api.ctx, SAMPLE_BANKS[bank].bank, numberOf(bank, i))]); return settings(api); },
      scanBank, namesOnOpen: () => true, writable: () => false,
      note: (bank) => `Play selects the sample and plays it; Edit reads its settings.${SAMPLE_BANKS[bank].bank === 3 ? ' Needs a memory card with samples.' : ''}`,
    },
    _test: { PROCESS, NAMES, SELECT, PROGRESS, ERROR, PLAY, SETTINGS, isAt, selectMsg, run },
  };
}

/** Samples of the simulated unit. */
export function simulatedSamples({ MODEL, init, list: which = 7 }) {
  const NAMES = [0x0f, 0, which, 2];
  const list = new Map([[1, 'Demo Loop'], [2, 'Demo Kick'], [60, 'Demo Voice'], [130, 'Demo Pad']].map(([n, name]) => { const d = init(); d.set(Array.from(name.padEnd(16), (c) => c.charCodeAt(0))); d.set([0, 0, 2, 88, 63], 26); d.set([0, 0, 2, 88, 63], 31); return [n, d]; }));
  const sel = { bank: 0, number: 0 }, state = { list, sel, playing: false, jobs: [] };
  const here = () => (sel.bank === 2 ? list.get(sel.number) : null);
  const key = (a) => a.join();
  state.dt1 = (p, reply) => {
    const d = Array.from(p.data);
    if (key(p.addr) === key(SELECT)) { Object.assign(sel, { bank: d[0], number: d[1] * 128 + d[2] }); return []; }
    if (key(p.addr) === key(PLAY)) { state.playing = !!d[0]; return []; }
    if (p.addr[1] === 2) { const s = here(), at = p.addr[2] * 128 + p.addr[3]; if (s) d.forEach((b, i) => { if (at + i < SAMPLE_SIZE) s[at + i] = b; }); return []; }
    if (p.addr[1] === 1 && [0x11, 0x12, 0x13, 0x14, 0x15, 0x17].includes(p.addr[2])) {
      const s = p.addr[2] === 0x17 ? list.get(d[2] * 128 + d[3]) : here();
      state.jobs.push([p.addr[2], ...d]);
      if (!s) return [reply(ERROR, [11])];
      const over = p.addr[2] !== 0x15 && p.addr[2] !== 0x17 && d[0] === 1;
      let n = sel.number;
      if (!over) { n = 1; while (list.has(n)) n++; list.set(n, Uint8Array.from(s)); sel.number = n; }
      return [reply(PROGRESS, [50]), reply(PROGRESS, [100]), reply(SELECT, [2, n >> 7, n & 127])];
    }
    return null;
  };
  state.rq1 = (addr, size, reply) => {
    if (key(addr) === key(SELECT)) return [reply(SELECT, [sel.bank, sel.number >> 7, sel.number & 127])];
    if (key(addr) === key(TOTAL)) return [reply(TOTAL, [0, 32, 0, 0, 0])];
    if (key(addr) === key(FREE)) return [reply(FREE, [0, 24, 0, 0, 0])];
    if (key(addr) === key(NAMES)) {
      const page = size[1] * 128 + size[2], out = [];
      for (let n = page * PAGE + 1; n <= page * PAGE + PAGE; n++) { const s = list.get(n); if (s) out.push(reply(NAMES, [0, n >> 12, (n >> 8) & 15, (n >> 4) & 15, n & 15, 0, ...s.slice(0, 16), 0, 0, 0, 0, 0])); }
      return [...out, reply(NAMES, Array(27).fill(0))];
    }
    if (addr[1] === 2) { const s = here() ?? init(), at = addr[2] * 128 + addr[3], n = Math.min(addrToInt(size), SAMPLE_SIZE - at), out = []; for (let i = 0; i < n; i += 128) out.push(reply(intToAddr(addrToInt(addr) + i), Array.from(s.slice(at + i, at + Math.min(n, i + 128))))); return out; }
    return null;
  };
  return state;
}

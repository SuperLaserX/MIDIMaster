// The audio of a sample over MIDI, from the unit to the editor: a "Save as WAV" button for the Samples page (roland-mc808-samples.js). No manual
// names the message; it was found and run in the units' own OS (docs/devices/roland-fantom-x.md, "Samples"; docs/devices/roland-mc808.md).
//   DT1 0F 01 30 00  bank (2 USER, 3 CARD), number (2 x 7 bits), first point (5 x 7), step (3 x 7), how many (1-117)
//   the unit answers DT1 0F 01 30 01: the same fields without the last, two bytes for each point, then how many points it read
// With step 1 the two bytes are the point itself, the upper 14 of its 16 bits. The unit does not look whether the sample exists or whether the
// point is in it, and then reads other memory: the editor asks for the names first and never goes past the end.
// The Fantom-G keeps both sides of a stereo sample under one number: its question and answer have the side (0, 1) after the number (io.sided).

import { dt1, rq1, parseDt1, addrToInt, intToAddr } from '../../core/midi/roland.js';
import { writeWav } from '../../core/wav.js';
import { downloadBlob, safeFileName } from '../../core/ui/dom.js';
import { startTransfer } from '../generic/dumpjob.js';
import { noteName } from './roland-xv-map.js';
import { sampleObject, simulatedSamples, SAMPLE_BANKS, SAMPLE_SIZE } from './roland-mc808-samples.js';

const ASK = [0x0f, 1, 0x30, 0], ANSWER = [0x0f, 1, 0x30, 1], namesAt = (list) => [0x0f, 0, list, 2], SELECT = [0x0f, 1, 0, 0], SETTINGS = [0x0f, 2, 0, 0];
const MOST = 117, PAGE = 50, HEAD = 11, RATE = 44100; // the unit writes every WAV file with this rate
const five = (v) => [28, 21, 14, 7, 0].map((s) => Math.floor(v / 2 ** s) % 128);
const back = (d) => d.reduce((a, b) => a * 128 + b, 0);
const at = (MODEL, raw, to) => { const p = raw && parseDt1(Uint8Array.from(raw), MODEL); return p?.ok && p.addr.every((b, i) => b === to[i]) ? p.data : null; };
const LEFT = 1, RIGHT = 2;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

// ---- the settings of a sample on the Fantom-X and -XR: 556 bytes, the MC-808 has 215 (OS tables: Fantom-X 8C6B3550 from entry 0941, Fantom-XR 8C5449D0 from 0949)
const SIZE = 556, BEATS = 100, POINT_MAX = 2 ** 28 - 1;
const signed = (v) => (v > 64 ? `+${v - 64}` : String(v - 64));
const ORDER = 'The unit keeps Start, Loop start and End in this order and inside the sample. It can change the value, or move the points next to it. Read the sample again to see them.';
/** label, card, offset, bytes, lowest, highest, first value, more; two bytes hold 4 bits each, others 7. */
const LAYOUT = [
  ['Start', 'Points', 16, 5, 0, POINT_MAX, 0, { help: ORDER }], ['Loop start', 'Points', 21, 5, 0, POINT_MAX, 0, { help: ORDER }], ['End', 'Points', 26, 5, 0, POINT_MAX, 0, { help: ORDER }], ['Last point', 'Points', 31, 5, 0, POINT_MAX, 0, { readOnly: true, help: 'How long the sample is.' }],
  ['Beats in the sample', 'Beats', 36, 1, 0, BEATS, 0], ['Start beat', 'Beats', 37, 1, 0, BEATS - 1, 0], ['Loop start beat', 'Beats', 38, 1, 0, BEATS - 1, 0], ['End beat', 'Beats', 39, 1, 0, BEATS - 1, 0],
  ...range(BEATS, (i) => [`Beat ${i + 1}`, `Beat points ${25 * Math.floor(i / 25) + 1}-${25 * Math.floor(i / 25) + 25}`, 40 + 5 * i, 5, 0, POINT_MAX, 0]),
  ['Start fine', 'Points', 540, 2, 0, 255, 0], ['Loop start fine', 'Points', 542, 2, 0, 255, 0], ['End fine', 'Points', 544, 2, 0, 255, 0],
  ['Loop mode', 'Play', 546, 1, 0, 3, 0, { options: ['FWD', 'ONE-SHOT', 'REV', 'REV-ONE'].map((t, i) => [i, t]) }],
  ['Loop tune', 'Play', 547, 1, 14, 114, 64, { format: signed }], ['Original key', 'Play', 548, 1, 0, 127, 60, { format: noteName }],
  ['Time stretch type', 'Play', 549, 1, 0, 9, 0, { options: range(10, (i) => [i, String(i + 1)]) }],
  ['BPM', 'Play', 550, 3, 500, 30000, 12000, { format: (v) => (v / 100).toFixed(2), knobScale: 'raw' }],
  ['Gain', 'Play', 553, 1, 0, 2, 1, { options: ['0 dB', '+6 dB', '+12 dB'].map((t, i) => [i, t]) }],
  ['Level', 'Play', 554, 1, 1, 127, 127], ['Fine tune', 'Play', 555, 1, 14, 114, 64, { format: signed }],
];
function settingsOf(MODEL) {
  const params = LAYOUT.map(([label, group, offset, bytes, min, max, def, more = {}]) => {
    const base = bytes === 2 ? 16 : 128;
    return {
      key: `sm${offset}`, label, group, section: 'sample', offset, wide: bytes, min, max, def, ...(bytes === 5 || bytes === 2 ? { control: 'number' } : {}), ...more,
      ...(bytes === 1 ? {} : {
        get: (d) => { let v = 0; for (let i = 0; i < bytes; i++) v = v * base + d[offset + i]; return v; },
        set: (d, v) => { for (let i = bytes - 1; i >= 0; i--) { d[offset + i] = v % base; v = Math.floor(v / base); } },
      }),
      send: (_v, ctx, d) => (more.readOnly ? [] : dt1(MODEL, ctx.deviceId, intToAddr(addrToInt(SETTINGS) + offset), Array.from(d.slice(offset, offset + bytes)))),
    };
  });
  return {
    size: SIZE, params,
    init: () => { const d = new Uint8Array(SIZE).fill(32, 0, 16); for (const p of params) { if (p.set) p.set(d, p.def); else d[p.offset] = p.def; } return d; },
    receive: (raw, data) => { const p = parseDt1(Uint8Array.from(raw), MODEL), to = p?.ok ? addrToInt(p.addr) - addrToInt(SETTINGS) : -1; if (to < 0 || to + p.data.length > SIZE) return null; const d = Uint8Array.from(data); d.set(p.data, to); return d; },
  };
}

/** The samples of the page of names that holds `number`: Map number -> {name, side: 0 mono, 1 left, 2 right, points}. */
async function listed(api, MODEL, bank, number, list = 7) {
  const NAMES = namesAt(list);
  const page = SAMPLE_BANKS.find((b) => b.bank === bank).page + Math.floor((number - 1) / PAGE), got = new Map();
  const take = (raw) => { const d = at(MODEL, raw, NAMES); return d?.length >= 27 ? d : null; };
  await api.g.client.request(Uint8Array.from(rq1(MODEL, api.ctx.deviceId, NAMES, addrToInt([0, page >> 7, page & 127, 1]))), {
    collect: (_m, raw) => { const d = take(raw); if (!d?.some((b) => b)) return false; got.set(((d[1] & 15) << 12) + ((d[2] & 15) << 8) + ((d[3] & 15) << 4) + (d[4] & 15), { name: String.fromCharCode(...d.slice(6, 22)).trim(), side: d[5], points: back(Array.from(d.slice(22, 27))) / 2 }); return true; },
    match: (_m, raw) => { const d = take(raw); return !!d && !d.some((b) => b); }, timeout: 3000, quiet: 1500, resolveOnQuiet: true,
  });
  return got;
}
/** What to read for a sample: {name, points, numbers: [one, or left and right]}; null when there is no such sample. */
export async function audioOf(api, MODEL, bank, number, { list: which, sided } = {}) {
  const list = await listed(api, MODEL, bank, number, which), here = list.get(number);
  if (!here || !(here.points >= 1)) return null;
  if (sided) return { name: here.name, side: 0, points: Math.floor(here.side ? here.points / 2 : here.points), numbers: here.side ? [number, number] : [number], sides: here.side ? [0, 1] : [0] }; // the length counts both sides
  // the two sides of a stereo sample are two samples, one after the other
  const other = here.side === LEFT ? number + 1 : here.side === RIGHT ? number - 1 : 0;
  const pair = other > 0 ? list.get(other) ?? (await listed(api, MODEL, bank, other)).get(other) : null;
  const both = pair && pair.side === LEFT + RIGHT - here.side && pair.points === here.points;
  return { name: here.name, side: here.side, points: Math.floor(here.points), numbers: both ? [Math.min(number, other), Math.max(number, other)] : [number] };
}
export const askAudio = (MODEL, deviceId, bank, number, first, count, side) => dt1(MODEL, deviceId, ASK, [bank, number >> 7, number & 127, ...(side === undefined ? [] : [side]), ...five(first), 0, 0, 1, count]);
/** The points of an answer as 16-bit words, or null when it is not the answer to this question. */
export function audioFrom(MODEL, raw, bank, number, first, count, side) {
  let d = at(MODEL, raw, ANSWER);
  if (d && side !== undefined) { if (d[3] !== side) return null; d = Uint8Array.from([...d.slice(0, 3), ...d.slice(4)]); }
  if (!d || d.length !== HEAD + 2 * count + 1 || d[0] !== bank || d[1] * 128 + d[2] !== number || back(Array.from(d.slice(3, 8))) !== first || back(Array.from(d.slice(8, 11))) !== 1 || d.at(-1) !== count) return null;
  return Int16Array.from({ length: count }, (_, i) => ((d[HEAD + 2 * i] * 128 + d[HEAD + 2 * i + 1]) << 2) - 32768);
}
/** Reads the audio through a transfer's io: one Int16Array for each number. */
export async function readAudio(io, { MODEL, deviceId, bank, numbers, points, sides = [] }) {
  const out = numbers.map(() => new Int16Array(points)), total = points * numbers.length;
  let done = 0;
  for (const [c, number] of numbers.entries()) {
    for (let first = 0; first < points;) {
      const count = Math.min(MOST, points - first);
      let words = null, heard = false;
      for (let again = 0; again < 3 && !words; again++) {
        const wait = io.waitFor((b) => { if (!at(MODEL, b, ANSWER)) return false; heard = true; return !!audioFrom(MODEL, b, bank, number, first, count, sides[c]); }, 1500);
        io.send(askAudio(MODEL, deviceId, bank, number, first, count, sides[c]));
        const raw = await wait;
        words = raw && audioFrom(MODEL, raw, bank, number, first, count, sides[c]);
      }
      if (!words) throw new Error(heard ? 'The unit gave less of the sample than it should. It may have changed. Try again.' : 'The unit stopped answering. Try again.');
      out[c].set(words, first);
      first += count; done += count;
      io.progress(done, total, `${Math.floor(done / RATE / numbers.length)} of ${Math.ceil(points / RATE)} s`);
    }
  }
  return out;
}
const time = (s) => (s < 90 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`);
/** Seconds the audio needs over a MIDI cable: question and answer. */
export const cableSeconds = (points, sides) => (Math.ceil(points / MOST) * sides * (22 + 20 + 2 * MOST)) / 3125;

/** io: { N, MODEL, read } as sampleObject() takes them, list, cards: as there, size: bytes of settings, 556 or the MC-808's 215, sided: one number for both sides of a stereo sample. The same page with the audio. */
export function samplesWithAudio({ N, MODEL, read, list, cards, sided, size: bytes = SIZE }) {
  const from0 = addrToInt(SETTINGS), page = (r) => sampleObject({ N, MODEL, read: r, list, cards });
  // the page asks for the MC-808's 215 bytes
  const base = bytes === SAMPLE_SIZE ? page(read) : { ...page((api, a, size, opts) => read(api, a, a === from0 ? bytes : size, opts)), ...settingsOf(MODEL) }, value = (d, label) => base.params.find((p) => p.label === label).get(d);
  async function save(api) {
    const [bank, hi, lo] = await read(api, addrToInt(SELECT), 3), number = hi * 128 + lo;
    if (!number) { api.toast('Choose a sample in the list first.', 'warn'); return false; }
    const s = await audioOf(api, MODEL, bank, number, { list, sided });
    if (!s) { api.toast('There is no sample with sound in this place.', 'warn'); return false; }
    const stereo = s.numbers.length > 1;
    if (!(await api.confirm('Save as WAV', `Read "${s.name}" from the ${N}? It is ${(s.points / RATE).toFixed(1)} s long, ${stereo ? 'stereo' : s.side ? 'one side of a stereo sample' : 'mono'}. Over a MIDI cable this takes about ${time(cableSeconds(s.points, s.numbers.length))}. You can stop it. It changes nothing on the unit.`, 'Read'))) return false;
    const d = await read(api, from0, bytes);
    const [from, to] = [value(d, 'Loop start'), Math.min(value(d, 'End'), s.points - 1)], loops = d[base.params.find((p) => p.label === 'Loop mode').offset] === 0 && from < to;
    const sides = await startTransfer(api.g, { title: 'Reading the sample', direction: 'read', stopped: 'Stopped. Nothing was saved.', done: () => null, run: (io) => readAudio(io, { MODEL, deviceId: api.ctx.deviceId, bank, ...s }) });
    if (!sides) return false;
    (api.download ?? downloadBlob)(new Uint8Array(writeWav(sides, RATE, loops ? { start: from, end: to } : null)), `${safeFileName(s.name) || `sample ${number}`}.wav`, 'audio/wav');
    api.toast(`"${s.name}" is saved as a WAV file.`, 'good');
    return true;
  }
  const [play, stop, ...rest] = base.actions;
  return {
    ...base,
    fetchOnOpen: false, // nothing is selected before the names are read
    note: `The settings of the sample selected in the list. They count at once and are gone at power off, until you write the samples on the ${N}. Save as WAV reads the audio in 14 bits. To send audio to the unit, use its USB drive. The manual does not name these functions.`,
    actions: [play, stop, { label: 'Save as WAV', title: 'Reads the audio of the sample over MIDI. It changes nothing on the unit.', run: save }, ...rest],
    _test: { ...base._test, save },
  };
}

/** The samples of the simulated unit, with audio: 3 and 4 are the sides of a stereo sample; sided: 3 is the stereo sample. */
export function simulatedAudio({ MODEL, init, list, sided }) {
  const NAMES = namesAt(list ?? 7), sim = simulatedSamples({ MODEL, init, list });
  [[3, 'Demo Stereo'], ...(sided ? [] : [[4, 'Demo Stereo']])].forEach(([n, name]) => { const d = init(); d.set(Array.from(name.padEnd(16), (c) => c.charCodeAt(0))); d.set(five(5000), 26); d.set(five(5000), 31); sim.list.set(n, d); });
  sim.list.forEach((d) => { d.set(d.slice(31, 36), 26); });
  const same = (a, b) => a.every((x, i) => x === b[i]), length = (d) => back(Array.from(d.slice(31, 36))), side = (n) => (n === 3 ? LEFT : n === 4 ? RIGHT : 0);
  const point = (n, i) => Math.round(9000 * Math.sin(i / (n === 4 ? 25 : 50)) * Math.exp(-i / 20000));
  const { dt1: write, rq1: ask } = sim;
  return Object.assign(sim, {
    point, asked: [],
    dt1(p, reply) {
      if (p.addr[1] === 2) { const d = sim.sel.bank === 2 && sim.list.get(sim.sel.number), to = addrToInt(p.addr) - addrToInt(SETTINGS); if (d) p.data.forEach((b, i) => { if (to + i < d.length) d[to + i] = b; }); return []; }
      if (!same(p.addr, ASK)) return write(p, reply);
      const d = Array.from(p.data), right = sided ? d.splice(3, 1)[0] : 0, number = d[1] * 128 + d[2], first = back(d.slice(3, 8)), s = d[0] === 2 && sim.list.get(number);
      sim.asked.push([number, first, d[11], ...(sided ? [right] : [])]);
      const n = s ? Math.max(0, Math.min(d[11], length(s) - first)) : 0;
      if (n < d[11]) sim.outside = true; // a real unit reads other memory
      return [reply(ANSWER, [...d.slice(0, 3), ...(sided ? [right] : []), ...d.slice(3, 11), ...Array.from({ length: n }, (_, i) => { const v = (point(right ? 4 : number, first + i) + 32768) >> 2; return [v >> 7, v & 127]; }).flat(), n])];
    },
    rq1(addr, size, reply) {
      if (addr[1] === 2) { // a place without a sample does not answer
        const d = sim.sel.bank === 2 && sim.list.get(sim.sel.number), to = addrToInt(addr) - addrToInt(SETTINGS), n = Math.min(addrToInt(size), (d?.length ?? 0) - to), out = [];
        if (d) for (let i = 0; i < n; i += 128) out.push(reply(intToAddr(addrToInt(addr) + i), Array.from(d.slice(to + i, to + Math.min(n, i + 128)))));
        return out;
      }
      if (!same(addr, NAMES)) return ask(addr, size, reply);
      const page = size[1] * 128 + size[2], out = [];
      for (const [n, d] of [...sim.list].sort((a, b) => a[0] - b[0])) if (n > page * PAGE && n <= page * PAGE + PAGE) out.push(reply(NAMES, [0, n >> 12, (n >> 8) & 15, (n >> 4) & 15, n & 15, side(n), ...d.slice(0, 16), ...five(2 * length(d) * (sided && side(n) ? 2 : 1)), 0, 0, 64]));
      return [...out, reply(NAMES, Array(27).fill(0))];
    },
  });
}

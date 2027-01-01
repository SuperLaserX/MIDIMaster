// Small Roland pianos with the model ID 1A: HP-330 / 530 / 245 (roland-hp330.js), FP-9 and the harpsichords C-20 / C-50. Built from their MIDI Implementations
// and Owner's Manuals, not checked on a unit: docs/devices/roland-small-piano.md.
// They send what their panel changes and take the same messages; no message asks for the settings. Everything goes over the basic channel n:
//   F0 41 0n 1A 12 aa bb data sum F7   a setting       Cn pp   the tone       Bn cc vv   volume, reverb and chorus switch
//   Bn 65 00 64 01 06 mm 26 ll 64 7F 65 7F   master tuning, +-100 cents
//
//   smallPiano({ id, name, tones, fields, ... })
//     tones          [[program from 0, name], ...]
//     fields         [key, label, group, what, first value, help] with what:
//                      { at: [aa, bb], steps: [[lowest byte, label, byte to send], ...] }   a setting with a list
//                      { cc, onOff }  a controller      { temper: names }  temperament and root note at 00 05      { rx }  receive switches at 01 10
//                      { tune }  master tuning
//     fixedDevice    the device number is always 0 (C-20), otherwise it is the channel
//     identity       see identify.js
import { dt1, parseDt1 } from '../../core/midi/roland.js';

const MODEL = [0x1a], NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], OFFON = [[0, 'Off'], [1, 'On']], upTo = (n) => Array.from({ length: n }, (_, i) => i);
const cents = (v) => ((v - 8192) * 100) / 8192, tuneText = (v) => `${(440 * 2 ** (cents(v) / 1200)).toFixed(1)} Hz`;
const channel = (ctx) => (ctx?.channel ?? 0) & 15;
/** Steps of 16 (or the given lowest bytes): the unit takes a range of bytes for each and sends the lowest one. */
export const steps = (labels, from = (i) => i * 16) => labels.map((l, i) => [from(i), l, from(i)]);

export function smallPiano({ id, name, tones, fields, coverage, unitSetup, identity, reply = null, fixedDevice = false, midiNotes = [], follows }) {
  const set = (addr, data, ctx) => dt1(MODEL, fixedDevice ? 0 : channel(ctx), addr, Array.from(data));
  const params = [{ key: 'tone', label: 'Tone', group: 'Tone', offset: 0, options: tones, control: 'list', send: (v, ctx) => [0xc0 | channel(ctx), v] }], first = [tones[0][0]];
  /** What one message each carries: { send(d, ctx) -> messages, take: { aabb: (d, data) } or { cc } }. */
  const whole = [(d, ctx) => [[0xc0 | channel(ctx), d[0]]]], byAddress = new Map(), byCc = new Map(); let tuneAt = -1;
  for (const [key, label, group, what, start, help = ''] of fields) {
    const offset = first.length, more = help ? { help } : {};
    if (what.steps) {
      const write = (d, ctx) => set(what.at, [what.steps[d[offset]][2]], ctx); first.push(start); whole.push((d, ctx) => [write(d, ctx)]);
      params.push({ key, label, group, offset, options: what.steps.map(([, l], i) => [i, l]), control: what.steps.length === 2 && /^Off$/.test(what.steps[0][1]) ? 'switch' : 'list', ...more, send: (_v, ctx, d) => write(d, ctx) });
      byAddress.set(what.at[0] * 256 + what.at[1], (d, data) => { let hit = -1; what.steps.forEach(([low], i) => { if (data[0] >= low && (hit < 0 || low > what.steps[hit][0])) hit = i; }); if (hit >= 0) d[offset] = hit; });
    } else if (what.cc) {
      const write = (d, ctx) => [0xb0 | channel(ctx), what.cc, what.onOff ? (d[offset] ? 127 : 0) : d[offset]]; first.push(start); whole.push((d, ctx) => [write(d, ctx)]);
      params.push({ key, label, group, offset, ...(what.onOff ? { options: OFFON, control: 'switch' } : { min: 0, max: 127 }), ...more, send: (_v, ctx, d) => write(d, ctx) }); byCc.set(what.cc, (d, v) => { d[offset] = what.onOff ? (v > 63 ? 1 : 0) : v; });
    } else if (what.temper) {
      const write = (d, ctx) => set([0, 5], [d[offset]], ctx); first.push(start); whole.push((d, ctx) => [write(d, ctx)]);
      params.push({ key, label, group, offset, shift: 4, bits: 3, options: what.temper.map((x, i) => [i, x]), control: 'list', ...more, send: (_v, ctx, d) => write(d, ctx) },
        { key: 'root', label: 'Root note', group, offset, shift: 0, bits: 4, options: NOTES.map((x, i) => [i, x]), control: 'list', help: 'The key that the temperament is made for. Equal is the same in every key.', send: (_v, ctx, d) => write(d, ctx) });
      byAddress.set(5, (d, data) => { d[offset] = Math.min(data[0] >> 4, what.temper.length - 1) * 16 + Math.min(data[0] & 15, 11); });
    } else if (what.rx) { // the 16 switches go together: only the first may start a message
      const write = (d, ctx) => set([1, 0x10], d.slice(offset, offset + 16), ctx); first.push(1, ...Array(15).fill(0)); whole.push((d, ctx) => [write(d, ctx)]);
      upTo(16).forEach((i) => params.push({ key: `${key}${i + 1}`, label: `Channel ${i + 1}`, group, offset: offset + i, options: OFFON, control: 'switch', ...more, send: (_v, ctx, d) => write(d, ctx) }));
      byAddress.set(0x110, (d, data) => data.slice(0, 16).forEach((v, i) => { d[offset + i] = v ? 1 : 0; }));
    } else {
      tuneAt = offset; first.push(0x40, 0);
      const write = (d, ctx) => { const b = 0xb0 | channel(ctx); return [[b, 0x65, 0], [b, 0x64, 1], [b, 6, d[offset]], [b, 0x26, d[offset + 1]], [b, 0x64, 0x7f], [b, 0x65, 0x7f]]; }; whole.push(write);
      params.push({ key, label, group, offset, size: 2, min: 0, max: 16383, get: (d) => (d[offset] << 7) | d[offset + 1], set: (d, v) => { d[offset] = v >> 7; d[offset + 1] = v & 127; return d; }, format: tuneText, help: help || 'The pitch of A4.', send: (_v, ctx, d) => write(d, ctx) });
    }
  }
  const init = () => Uint8Array.from(first), messages = (d, ctx) => whole.flatMap((w) => w(d, ctx));

  // ------------------------------------------------------------------ what comes in: from the panel, from a file
  const own = (raw) => { const x = raw?.[0] === 0xf0 && raw.length > 9 ? parseDt1(raw, MODEL, 2) : null; return x?.ok && byAddress.has(x.addr[0] * 256 + x.addr[1]) ? x : null; };
  const rpn = new WeakMap(), noCtx = {};
  function put(d0, raw, ctx, any = false) {
    const d = Uint8Array.from(d0), x = own(raw);
    if (x) { byAddress.get(x.addr[0] * 256 + x.addr[1])(d, x.data); return d; }
    const kind = raw?.[0] & 0xf0; if (!any && (raw?.[0] & 15) !== channel(ctx)) return null;
    if (kind === 0xc0) { if (!tones.some(([t]) => t === raw[1])) return null; d[0] = raw[1]; return d; }
    if (kind !== 0xb0) return null;
    const key = ctx ?? noCtx, now = rpn.get(key) ?? [127, 127], [, cc, v] = raw;
    if (cc === 0x65 || cc === 0x64) { now[cc === 0x65 ? 0 : 1] = v; rpn.set(key, now); return null; }
    if (byCc.has(cc)) { byCc.get(cc)(d, v); return d; }
    if (tuneAt < 0 || (cc !== 6 && cc !== 0x26) || now[0] !== 0 || now[1] !== 1) return null;
    if (cc === 6) { d[tuneAt] = v; d[tuneAt + 1] = 0; } else d[tuneAt + 1] = v;
    return d;
  }
  /** Channel messages of a file are split up first: a file holds them one after the other. */
  const split = (msgs) => msgs.flatMap((m) => { if (m[0] === 0xf0) return [m]; const out = []; for (let i = 0; i < m.length;) { const n = (m[i] & 0xf0) === 0xc0 ? 2 : 3; out.push(m.slice(i, i + n)); i += n; } return out; });
  const fromSyx = (msgs) => { let d = init(), hit = false; const ctx = {}; for (const m of split(msgs)) { const x = put(d, m, ctx, true); if (x) { d = x; hit ||= !!own(m); } } return hit ? d : null; };
  const title = (d) => tones.find(([t]) => t === d[0])?.[1] ?? '';

  function simulate() {
    const st = { data: init() }, ctx = { channel: 0 };
    return { state: st, handle(b) { if (reply && b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0x41, ...reply, 0xf7])]; if (b[0] === 0xf0 && b[2]) return null; const d = put(st.data, b, ctx); if (d) st.data = d; return null; } };
  }
  const page = {
    key: 'piano', page: 'Piano', icon: '▥', label: 'Settings', size: first.length, params, init, cols: 4, generator: false, name: title, mainlib: false,
    receive: (raw, d, ctx) => put(d, raw, ctx), sendAll: { label: `Send to ${name}`, title: 'Tone and all settings of this page', memory: false, build: messages }, toSyx: (d, ctx) => messages(d, ctx).flat(), fromSyx,
    note: `${follows} The ${name} cannot be asked for its settings: click Send to ${name} to start with the values shown here.`,
  };
  const def = {
    deviceIds: [id], simulate, objects: [page], sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0 }, deviceId: false, ...(identity ? { identity } : {}), minGap: 25, coverage, unitSetup, midiNotes,
    recognise: (raw) => !!own(raw), isOwn: (raw) => !!own(raw), describe: (raw) => { const x = own(raw); return x ? `${name} setting ${x.addr.map((v) => v.toString(16).padStart(2, '0')).join(' ')}` : null; },
    libraryItems: (msgs) => { const data = fromSyx(msgs); return data ? [{ key: 'piano', label: 'Settings', name: title(data), object: 'piano', data, msgs }] : []; }, fullDump: [], requests: [],
  };
  return { def, _test: { messages, put, fromSyx, init } };
}

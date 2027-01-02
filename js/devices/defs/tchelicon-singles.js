// TC-Helicon Singles: the pedals without presets (VoiceTone C1, D1, E1, H1, R1, T1, X1, Harmony Singer 1 and 2, Mic Mechanic 1 and 2, Duplicator, Critical Mass,
// Talkbox Synth). They hold one sound. SysEx reads one value (47) and sets one value (22) at once; there is no message with the whole sound. The values of each
// pedal are in tchelicon-singles-table.js. Read in the units' own programs and checked in an emulator; see docs/devices/tchelicon-singles.md.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { clampTo, equal, flat, range } from './tchelicon-vl2-common.js';
import { usbSetup } from './tchelicon-voicetone-small.js';
import { FORMATS, UNITS, textsOf } from './tchelicon-singles-table.js';

const clock = () => Date.now(), get4 = (d, o) => d[o] << 24 | d[o + 1] << 16 | d[o + 2] << 8 | d[o + 3], put4 = (d, o, v) => { d[o] = v >> 24 & 255; d[o + 1] = v >> 16 & 255; d[o + 2] = v >> 8 & 255; d[o + 3] = v & 255; };
const two = (n) => [n >> 7 & 127, n & 127], four = (v) => [v >> 21 & 127, v >> 14 & 127, v >> 7 & 127, v & 127], un2 = (b, o) => b[o] << 7 | b[o + 1], un4 = (b, o) => (b[o] << 25 | b[o + 1] << 18 | b[o + 2] << 11 | b[o + 3] << 4) >> 4;
const READ = 0x47, SET = 0x22, FAMILY = 'tchelicon-single', DANGER = { 0x45: 'ask for a preset', 0x50: 'delete a preset', 0x51: 'start an update', 0x52: 'write an update', 0x53: 'end an update', 0x54: 'use service functions', 0x55: 'use service functions', 0x57: 'use the test functions', 0x7a: 'use the test functions', 0x7e: 'use the test functions' };

export function makeSingle(id, { coverage, notes = [] } = {}) {
  const spec = UNITS[id], { name: UNIT, model: MODEL, values: VALUES, sections } = spec, SIZE = 4 * VALUES.length, places = new Map(VALUES.map((v, i) => [v.n, i])), byRole = new Map(VALUES.flatMap((v, i) => (v.role ? [[v.role, i]] : [])));
  const val = (d, i) => get4(d, 4 * i), setVal = (d, i, v) => put4(d, 4 * i, v), msg = (...body) => Uint8Array.from([0xf0, 0, 1, 0x38, 0, MODEL, ...body, 0xf7]);
  const askValue = (n) => msg(READ, ...two(n)), valueMessage = (n, v) => msg(SET, ...two(n), ...four(v));
  const init = () => { const d = new Uint8Array(SIZE); VALUES.forEach((v, i) => setVal(d, i, v.def)); return d; };
  const clean = (d0) => { const d = init(); d.set(Uint8Array.from(d0).subarray(0, SIZE)); VALUES.forEach((v, i) => setVal(d, i, clampTo(val(d, i), v.lo, v.hi))); return d; };
  const isOurs = (b) => b?.[0] === 0xf0 && b[1] === 0 && b[2] === 1 && b[3] === 0x38 && b[5] === MODEL && b.at(-1) === 0xf7;
  function parse(b0) {
    const b = b0 && Uint8Array.from(b0); if (!isOurs(b) || b.subarray(1, -1).some((v) => v > 127)) return null;
    if (b[6] === READ && b.length >= 10) return { what: 'ask', n: un2(b, 7) }; if (b[6] === SET) return b.length === 14 ? { what: 'value', n: un2(b, 7), v: un4(b, 9) } : { what: 'broken', op: SET }; return { what: 'other', op: b[6] };
  }
  /** The whole sound: a style sets other values, so it goes before them. VALUES has that order already. */
  const messages = (d) => VALUES.map((v, i) => valueMessage(v.n, val(d, i)));
  /** The sound in a list of messages, or null. A file with only some of the values leaves the others as in base. */
  function collect(msgs, base) { let d = null; for (const raw of msgs) { const m = parse(raw), i = m?.what === 'value' ? places.get(m.n) : undefined; if (i === undefined) continue; d ??= Uint8Array.from(base ?? init()); setVal(d, i, m.v); } return d && clean(d); }

  // ------------------------------------------------------------------ reading and live changes
  const unit = { g: null, timer: null, sentAt: 0 };
  async function ask(api, n) {
    for (let k = 0; k < 2; k++) { let got; try { await api.g.client.request(askValue(n), { collect: (_m, raw) => { const m = parse(raw); if (m?.what !== 'value' || m.n !== n) return false; got = m.v; return true; }, complete: () => got !== undefined, quiet: 400, timeout: 800 }); if (got !== undefined) return got; } catch { /* once more */ } }
    throw new Error('No answer. Connect the USB cable. The device ID here must be 0.');
  }
  async function readSound(api) { unit.g = api.g; const d = init(); for (const [i, v] of VALUES.entries()) setVal(d, i, await ask(api, v.n)); return clean(d); }
  /** The unit sets the values of a style by itself. The editor reads them when the changes stop. */
  function readSoon() {
    clearTimeout(unit.timer); const g = unit.g; if (!g) return; const again = () => { unit.timer = setTimeout(go, 500); unit.timer?.unref?.(); };
    const go = async () => { unit.timer = null; if (g.destroyed || !g.connected || g.job) return; if (clock() - unit.sentAt < 400) { again(); return; } const at = unit.sentAt; let d; try { d = await readSound({ g, ctx: g.ctx }); } catch { return; } if (at !== unit.sentAt) { again(); return; } if (g.objectData?.sound) g.setObjectData('sound', d, { edit: true, key: 'style', sent: true }); }; again();
  }
  function live(p, _v, d) { unit.sentAt = clock(); if (VALUES[p.index].loads || /^(Tempo|Division)/.test(p.label)) readSoon(); return Object.assign([valueMessage(p.id, clampTo(val(d, p.index), VALUES[p.index].lo, VALUES[p.index].hi))], { sendKey: `sound:${p.id}` }); }

  // ------------------------------------------------------------------ the controls
  /** A number that chooses something (a style, a type, a knob position) is a list, not a knob. */
  const CHOICE = /^(Style|Style knob|Key knob|Harmony knob|(Humanize|Vibrato) style(, both)?|Type|Shape|Wave \d|Voicing, both voices|Tuning reference|Voice setting|Routing|Output mode)$/;
  const params = VALUES.map((v, i) => { const l = textsOf(v) ?? (v.t === '#' && CHOICE.test(v.label) ? range(v.hi - v.lo + 1).map((k) => String(v.lo + k)) : null); return { key: `v${v.n}`, label: v.label, section: v.section, group: v.group, index: i, id: v.n, ...(v.help ? { help: v.help } : {}), ...(l ? { options: l.map((t, k) => [v.lo + k, t]), ...(l.length > 14 ? { control: 'list' } : {}) } : { min: v.lo, max: v.hi, format: (x) => FORMATS[v.t](x, v.lo) }), get: (d) => val(d, i), set: (d, x) => setVal(d, i, clampTo(x, v.lo, v.hi)) }; }).sort((a, b) => a.id - b.id);
  const LAYOUT = [...new Set(spec.order)].map((group) => ({ group, ...(params.filter((p) => p.group === group).length > 6 ? { wide: true } : {}) }));

  // ------------------------------------------------------------------ the translator
  const role = (d, r) => (byRole.has(r) ? val(d, byRole.get(r)) : undefined), put = (d, r, v) => { const i = byRole.get(r); if (i !== undefined) setVal(d, i, clampTo(v, VALUES[i].lo, VALUES[i].hi)); }, textIn = (r, d) => { const i = byRole.get(r); return i === undefined ? '' : textsOf(VALUES[i])?.[val(d, i) - VALUES[i].lo] ?? ''; };
  const seconds = (t) => { const m = /^([\d.]+) (m?s)$/.exec(t || ''); return m ? +m[1] / (m[2] === 'ms' ? 1000 : 1) : undefined; };
  function toCommon(d0) {
    const d = clean(d0), e = {}, on = !role(d, 'bypass');
    if (byRole.has('reverb.decay')) e.reverb = { type: textIn('reverb.style', d) || 'Reverb', time: seconds(textIn('reverb.decay', d)) ?? 1, level: on ? 1 : 0 };
    if (byRole.has('delay.time')) e.delay = { type: 'DELAY', time: role(d, 'delay.time') / 1000, feedback: role(d, 'delay.feedback') / 100, level: on ? 1 : 0 };
    return { model: 1, kind: 'effect', name: UNIT, ...(byRole.has('tempo') ? { tempo: role(d, 'tempo') } : {}), effects: e, extra: { family: FAMILY, model: MODEL, data: Array.from(d), match: hashBytes(d) } };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && x.model === MODEL && x.data?.length === SIZE) { r.mapped.push('Sound (exact)'); return { data: clean(x.data), report: tidy(r) }; }
    const d = clean(base || init()), fx = c?.effects || {}, used = new Set();
    if (fx.reverb && byRole.has('reverb.decay')) { const i = byRole.get('reverb.decay'), l = textsOf(VALUES[i]), t = fx.reverb.time || 1.5; setVal(d, i, VALUES[i].lo + l.reduce((b, q, k) => (Math.abs(seconds(q) - t) < Math.abs(seconds(l[b]) - t) ? k : b), 0)); r.approximated.push('Reverb: the decay time'); used.add('reverb'); }
    if (fx.delay && byRole.has('delay.time')) { const t = Math.round(1000 * (fx.delay.time || 0.3)); for (const k of ['delay.time', 'delay.time2']) put(d, k, t); for (const k of ['delay.feedback', 'delay.feedback2']) put(d, k, 100 * (fx.delay.feedback ?? 0.3)); r.approximated.push('Delay: time and feedback'); used.add('delay'); if (c.tempo) put(d, 'tempo', c.tempo); }
    for (const k of Object.keys(fx)) if (!used.has(k)) r.dropped.push(`Effect ${k}`); if (!used.size) r.dropped.push('Nothing in the source sound that this pedal has: it keeps its values'); return { data: clean(d), report: tidy(r) };
  }

  // ------------------------------------------------------------------ sending, files, the demo
  async function keep(g, name, bytes, notes) { if (!g.host?.library?.put) return; await g.host.library.put({ device: g.entry.id, name, bytes, kind: 'sysex', notes: `${UNIT}, ${new Date().toLocaleString()}: ${notes}` }); g.emit?.('library'); }
  const undo = [], many = (msgs) => msgs.filter((m) => parse(m)?.what === 'value').length > 3;
  async function beforeWrite(api, msgs) { if (!many(msgs)) return true; const d = await readSound(api); undo.push(d); if (undo.length > 20) undo.shift(); await keep(api.g, 'Before a send', flat(messages(d)), 'the sound that was replaced. Send it to put it back.'); return true; }
  /** With the time from the tempo, the unit works the delay times out itself. */
  const ownWork = (d, i) => /^delay\.time/.test(VALUES[i].role) && role(d, 'delay.source') !== 0;
  async function check(api, want) { const now = await readSound(api); return VALUES.filter((v, i) => val(now, i) !== val(want, i) && !ownWork(want, i)).map((v) => v.label); }
  async function afterSend(api, msgs) { if (!many(msgs)) return { lost: [], unread: [] }; const want = collect(msgs); if (!want || msgs.length < VALUES.length) return { lost: [], unread: [] }; try { let lost = await check(api, want); if (lost.length) { for (const m of messages(want)) await api.g.client.send(m); lost = await check(api, want); } return { lost, unread: [] }; } catch { return { lost: [], unread: ['the sound'] }; } }
  const putBack = { label: 'Put back', title: 'Undo the last send: set what it replaced', available: () => undo.length > 0, run: async (api) => { const d = undo.at(-1); if (!d || !(await api.confirm('Put back', 'Set all values again as they were before the last send?', 'Put back'))) return false; for (const m of messages(d)) await api.g.client.send(m); undo.pop(); const lost = await check(api, d); api.toast(lost.length ? `Not put back: ${lost.slice(0, 5).join(', ')}.` : 'The last send is undone.', lost.length ? 'warn' : 'good'); api.g.emit?.('refresh'); return true; } };
  const refused = (raw) => { const m = parse(raw); if (!m || m.what === 'ask') return null; if (m.what === 'broken') return 'message(s) that are damaged'; if (m.what === 'other') return DANGER[m.op] ? 'message(s) for presets, updates or tests, which this pedal must not get' : 'message(s) of an unknown kind'; const v = VALUES[places.get(m.n)]; return !v ? 'message(s) for values that the editor does not know' : m.v < v.lo || m.v > v.hi ? 'message(s) with values that the unit does not know' : null; };
  /** For the console: what can stop the program of the pedal, or belongs to updates, tests and presets. */
  const neverSend = (raw) => { const m = parse(raw); if (m?.what === 'other' && DANGER[m.op]) return `this message can ${DANGER[m.op]}`; if (m?.what !== 'value' || !spec.stops.includes(m.n)) return null; const v = VALUES[places.get(m.n)]; return !v ? `value ${m.n} can stop the program of the pedal` : m.v < v.lo || m.v > v.hi ? `value ${m.n} (${v.group}, ${v.label}) at ${m.v} can stop the program of the pedal. It goes from ${v.lo} to ${v.hi}` : null; };
  const describe = (raw) => { const m = parse(raw); if (!m) return null; const v = VALUES[places.get(m.n)], label = v ? `${v.group}, ${v.label}` : `value ${m.n}`; return m.what === 'ask' ? `${UNIT} request: ${label}` : m.what === 'value' ? `${UNIT}: ${label} is ${(v && (textsOf(v)?.[m.v - v.lo] ?? FORMATS[v.t]?.(m.v, v.lo))) ?? m.v}` : m.what === 'broken' ? `${UNIT}: damaged message` : DANGER[m.op] ? `${UNIT}: ${DANGER[m.op]}` : `${UNIT} message ${m.op.toString(16)}h`; };
  function simulate() {
    const st = { data: init() }; return { state: st, handle(b) { if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0, 1, 0x38, MODEL, 0, 0xf7])]; const m = b[4] === 0 ? parse(b) : null; if (!m) return []; const i = places.get(m.n); if (i === undefined) return []; if (m.what === 'ask') return [valueMessage(m.n, val(st.data, i))]; if (m.what === 'value') setVal(st.data, i, clampTo(m.v, VALUES[i].lo, VALUES[i].hi)); return []; } };
  }
  /** The complete dump: one message 22 for each value, as the pedal sends them. */
  const fullDump = [{ label: 'Sound', seconds: Math.ceil(VALUES.length / 60) + 1, run: async (io) => {
    const l = []; for (const v of VALUES) { const mine = (raw) => { const m = parse(raw); return m?.what === 'value' && m.n === v.n; }; let got = null; for (let k = 0; k < 3 && !got; k++) { const wait = io.waitFor(mine, 800); await io.send(askValue(v.n)); got = await wait; } if (!got) throw new Error('No answer. Connect the USB cable.'); l.push(got); if (l.length % 10 === 0) io.progress?.(l.length); } return l;
  } }];
  const libraryItems = (msgs) => { const d = collect(msgs); return d ? [{ key: 'sound', label: 'Sound', name: UNIT, object: 'sound', data: d, msgs: msgs.filter((m) => parse(m)?.what === 'value') }] : []; };

  const model = MODEL.toString(16).toUpperCase().padStart(2, '0'), object = {
    key: 'sound', page: 'Sound', icon: '♫', label: 'Sound', size: SIZE, init, params, cols: 4, sections, layout: LAYOUT, category: () => 'none', patchKinds: ['effect'], toCommon, fromCommon, name: () => UNIT, sendParam: live,
    note: 'Changes play at once. The pedal keeps one sound and no presets: use the Branch Library to keep more.', fetch: readSound, toSyx: (d) => flat(messages(clean(d))), fromSyx: (msgs) => collect(msgs),
    sendAll: { label: 'Send', title: 'Set all values of the pedal', question: () => 'Set all values of the pedal? The editor reads the old ones first and keeps them in the Branch Library.', build: (d) => { unit.sentAt = clock(); return messages(clean(d)); } }, actions: [putBack],
  };
  const def = {
    unitSetup: [usbSetup], coverage, sysex: { manufacturer: [0x00, 0x01, 0x38], model: MODEL, deviceIdDefault: 0 }, identity: (r) => r[5] === 0 && r[6] === 1 && r[7] === 0x38 && r[8] === MODEL, keyboard: false, controllers: false, panic: false, minGap: 2,
    gapAfter: (b) => { const m = b[0] === 0xf0 ? parse(b) : null; return m?.what === 'value' ? (VALUES[places.get(m.n)]?.loads ? 120 : 8) : 0; }, describe, recognise: isOurs, isOwn: isOurs, isRequest: (raw) => parse(raw)?.what === 'ask',
    neverSend, skipOnSend: refused, fullDump, simulate, libraryItems, beforeWrite, afterSend,
    sendQuestion: (msgs) => (many(msgs) ? { title: 'Send', ok: 'Send', text: 'This replaces the sound of the pedal.', more: 'The editor reads the old one first and keeps it in the Branch Library.' } : null), objects: [object],
    midiNotes: [
      `SysEx F0 00 01 38 00 ${model} <command> <data> F7. The device ID is always 0. Numbers have seven bits in a byte, the high ones first: a number two bytes, a value four (28 bits with sign).`,
      'Request: 47 <number>. The unit answers with 22 <number> <value>. The same message 22 sets a value at once; there is no answer.', 'There is no message with the whole sound: the editor reads the values one by one. A .syx file holds one message 22 for each.',
      'A style sets other values. Send the style first, then the values that differ.', 'The unit takes no program change and no controllers. The editor does not send 45, 50 to 55, 57, 7A and 7E (presets, update, service and tests).', ...notes,
    ],
  };
  return { def, M: { UNIT, spec, VALUES, places, byRole, init, clean, val, setVal, equal, parse, askValue, valueMessage, messages, collect, readSound, ownWork, refused, describe, object, unit, params, simulate, range } };
}

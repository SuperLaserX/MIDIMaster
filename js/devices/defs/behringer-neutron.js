// Behringer Neutron (2018): semi-modular analog synthesizer. Its knobs are analog and it stores no sounds; on MIDI are its
// settings, the ones on buttons and the ones only an app reaches. From its own program 2.0.3 (STM32F0), run in an emulator
// (tools/behringer/neutron_emu.py); docs/devices/behringer-neutron.md.
//
// Each setting is a message of its own, stored by the unit at once. Reading gives all of them and lets the unit tell of changes
// for the next two seconds. Never sent: restore defaults (0B), calibration (10), erase and restart (77).
//
// The program misreads the last byte of a shape or a start (38, 3A) when it falls just after the end of its 256 byte ring:
// about one such message in 256. Over USB the settings are therefore asked for after them, and what came out wrong goes again.
import * as N from './behringer-neutron-params.js';

const { CMD, idOf, message, parse, dumpOf, OFFSET } = N;
const NAME = 'Neutron', USB = /neutron/i;
const ask = async (g, bytes, take, timeout = 1000) => { const r = await g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => !!take(raw), timeout }); return take(Uint8Array.from(r.raw ?? r)); };
const readSettings = async (g) => { const d = await ask(g, message(idOf(g.ctx), CMD.ASK), dumpOf); stateOf(g).want.clear(); return d; };
const versionIn = (raw) => { const m = parse(raw); return m?.cmd === CMD.VERSION ? String.fromCharCode(...m.data.slice(1)) : null; };

// ------------------------------------------------------------------ the shapes and starts, checked
const states = new WeakMap();
/** want: the values sent and not seen yet, [value, how often sent]. */
function stateOf(x) {
  const key = x.loadedKeys ?? x.loaded ?? x;
  if (!states.has(key)) states.set(key, { want: new Map(), watched: null });
  return states.get(key);
}
const checked = N.PARAMS.filter((p) => p.index !== undefined);
const replies = (ctx) => ctx?.link?.key === 'usb';
function setParam(p, v, _d, ctx) {
  const set = N.setOne(idOf(ctx), p, v);
  if (p.index === undefined || !replies(ctx)) return set;
  stateOf(ctx).want.set(p.key, [v, 1]);
  return [set, message(idOf(ctx), CMD.ASK)];
}
function setAll(d, ctx) {
  const out = N.setAll(idOf(ctx), d);
  if (!replies(ctx)) return out;
  for (const p of checked) stateOf(ctx).want.set(p.key, [d[p.offset], 1]);
  return [...out, message(idOf(ctx), CMD.ASK)];
}
/** Its settings came: what is not as sent goes again, four times at most. */
async function check(g, raw) {
  const d = dumpOf(raw), { want } = stateOf(g), again = [];
  if (!d || !want.size) return;
  for (const p of checked) {
    const w = want.get(p.key);
    if (!w) continue;
    if (d[p.offset] === w[0] || w[1] > 3) want.delete(p.key); else { w[1]++; again.push(N.setOne(idOf(g.ctx), p, w[0])); }
  }
  for (const m of again.length ? [...again, message(idOf(g.ctx), CMD.ASK)] : []) await g.client.send(Uint8Array.from(m));
}
function watch(g) {
  const st = stateOf(g);
  if (st.watched === g.client) return;
  st.watched = g.client;
  g.client.on('unsolicited', (_m, raw) => { if (raw) check(g, raw).catch((err) => { if (!err?.cancelled) g.error?.(err, 'Send'); }); });
}
/** What the page shows of a message; a value on its way again stays as it was picked. */
function receive(raw, data, ctx) {
  const d = dumpOf(raw);
  if (!d) return N.said(raw, data);
  for (const [key, [v, times]] of stateOf(ctx).want) if (times < 4) d[OFFSET[key]] = v;
  return d;
}

async function tuner(api) {
  const { g } = api;
  const t = await ask(g, message(idOf(g.ctx), CMD.ASK), N.tunerOf, 1500).catch((err) => { if (err?.cancelled) throw err; return null; });
  if (!t) { api.toast('No tuning came. The Neutron measures while a note plays: hold a note and try again.', 'warn', 6000); return; }
  api.toast(`Oscillator 1: ${N.pitchText(t.cycles[0])}. Oscillator 2: ${N.pitchText(t.cycles[1])}. Note played: ${N.note(t.note)}.`, 'good', 12000);
}

const settings = {
  key: 'system', page: 'Settings', icon: '\u2699', label: 'Settings', size: N.SIZE, init: N.init, needs: 'sysex', autoLoad: true, cols: 3,
  params: N.PARAMS, sections: N.SECTIONS, layout: N.LAYOUT, groupInfo: N.INFO, name: () => '',
  note: 'Each change goes to the Neutron at once and stays there. After a change on its buttons, use Get.',
  fetch: ({ g }) => readSettings(g),
  receive, sendParam: setParam,
  sendAll: { label: 'Send settings', title: 'Every setting on these pages', memory: true, build: setAll, question: () => `Replaces every setting of the ${NAME}.` },
  actions: [
    { label: 'Tuner', title: 'Measures both oscillators once. Hold a note', needs: 'reply', run: tuner },
    { label: 'Init', title: 'The settings of a new Neutron, here only', run: (api) => { api.setData(N.init()); api.refresh?.(); } },
  ],
  toSyx: (d) => N.dump(0, d),
  fromSyx: (msgs) => { for (const m of msgs) { const d = dumpOf(m); if (d) return d; } return null; },
};

const CMDS = { [CMD.ASK]: 'request settings', [CMD.DEFAULTS]: 'restore defaults', [CMD.CALIBRATE]: 'calibration', [CMD.TUNER]: 'tuner', [CMD.ASK_VERSION]: 'request version', [CMD.ERASE]: 'erase and restart' };
function describe(raw) {
  const m = parse(raw);
  if (!m) return N.isOwn(raw) ? `${NAME} message` : null;
  if (m.cmd === CMD.SETTINGS) return `${NAME} settings`;
  if (m.cmd === CMD.VERSION) return `${NAME} program ${versionIn(raw)}`;
  if (m.cmd === CMD.SET || m.cmd === CMD.SAID) {
    const [address, a, b] = m.cmd === CMD.SET ? m.data : m.data.slice(1), five = N.PARAMS.filter((x) => x.address === address && x.index !== undefined);
    const p = five.length ? (b === undefined ? null : five[a]) : N.PARAMS.find((x) => x.address === address), v = five.length ? b ?? a : a;
    const title = p ? `${p.group}, ${p.label.toLowerCase()}` : five[0]?.group ?? `setting ${address}`;
    return `${NAME} ${title}: ${(p ?? five[0])?.options?.find(([o]) => o === v)?.[1] ?? v}`;
  }
  return `${NAME} ${CMDS[m.cmd] ?? 'message'}`;
}
const BLOCKED = { [CMD.DEFAULTS]: 'message that restores the default settings', [CMD.CALIBRATE]: 'calibration message', [CMD.ERASE]: 'message that erases the settings and the tuning' };

export default {
  simulate: N.simulate,
  coverage: `Edits every setting of a ${NAME} with program 2.0: oscillators, filter, LFO, MIDI, key range. Not covered: its sound (analog knobs, not on MIDI; it stores no sounds). Checked with its own program 2.0.3 in an emulator, not on hardware.`,
  sysex: { manufacturer: [0x00, 0x20, 0x32], deviceIdDefault: 127 },
  identity: false,
  ports: { input: USB, output: USB },
  link: ({ input, output }) => (USB.test(output) && USB.test(input)
    ? { key: 'usb', label: 'USB', can: ['sysex', 'cc', 'notes', 'reply'], gap: 5, note: 'Everything works here.' }
    : { key: 'din', label: 'MIDI IN', can: ['sysex', 'cc', 'notes'], note: `The ${NAME} has no MIDI OUT: settings can be sent, not read. Use USB for both directions.` }),
  linkNeeds: { reply: `the ${NAME}'s own USB port in both directions` },
  // it writes its flash memory after each setting, now and then a page is erased first: it takes no MIDI meanwhile
  gapAfter: (b) => (parse(b)?.cmd === CMD.SET ? 40 : 0),
  unitSetup: [
    { name: 'Connection', value: 'USB', need: 'reading its settings.', more: 'It has no MIDI OUT. MIDI IN takes notes and settings.' },
    { name: 'Program', value: '2.0 or later', need: 'these settings.', more: 'Behringer\'s Neutron app installs it. The editor was made from 2.0.3, which calls itself 2.0.2 over MIDI.' },
  ],
  connectTasks: [{ label: 'Reading the version', needs: 'reply', run: async (api) => {
    watch(api.g);
    const v = await ask(api.g, message(idOf(api.ctx), CMD.ASK_VERSION), versionIn).catch(() => null);
    if (v && !v.startsWith('2.0')) api.toast(`This ${NAME} has program ${v}: the editor was made from 2.0.3.`, 'warn', 9000);
  } }],
  describe, isOwn: N.isOwn, isRequest: (raw) => [CMD.ASK, CMD.ASK_VERSION].includes(parse(raw)?.cmd),
  recognise: (raw) => !!dumpOf(raw),
  libraryItems: (msgs) => msgs.flatMap((raw, i) => { const d = dumpOf(raw); return d ? [{ key: `settings${i}`, label: 'Settings', name: '', object: 'system', data: d, msgs: [raw] }] : []; }),
  // it does not take its own settings message back: each setting goes by itself
  rewriteOnSend: (raw, ctx) => { const d = dumpOf(raw); return d ? setAll(d, ctx) : null; },
  skipOnSend: (raw) => BLOCKED[parse(raw)?.cmd] ?? null,
  sendQuestion: (msgs) => (msgs.some((m) => dumpOf(m)) ? { title: `Send to the ${NAME}`, text: `Replaces every setting of the ${NAME}.`, ok: 'Send' } : null),
  objects: [settings],
  requests: [{ label: 'Version', bytes: (ctx) => message(idOf(ctx), CMD.ASK_VERSION), needs: 'reply' }, { label: 'Settings', bytes: (ctx) => message(idOf(ctx), CMD.ASK), needs: 'reply' }],
  fullDump: [{ group: 'Settings', label: 'Settings', bytes: (ctx) => message(idOf(ctx), CMD.ASK), expect: 1, timeout: 1500, quiet: 200, seconds: 0.05, retry: 1, accept: (raw) => !!dumpOf(raw) }],
  midiNotes: [
    'Notes, pitch bend, modulation (controllers 1 and 33), sustain (64) and channel aftertouch are taken, on the channel in use. Modulation, velocity and aftertouch go to the filter and to the ASSIGN socket by the settings here.',
    'Controllers 120, 121 and 123 to 127 stop the notes. It takes no other controller and no program change.',
    'MIDI clock drives the LFO with MIDI sync on.',
  ],
};
export const _test = { tuner, stateOf, watch };

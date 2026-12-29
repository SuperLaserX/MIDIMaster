// Peavey DPM SX (program 2.02): records a sound and sends it to a sampler. Bytes and messages: peavey-sx-data.js; recording and WAV:
// peavey-sx-page.js; docs/devices/peavey-sx.md. What the unit does was seen in its own program, run in an emulator.
import { ask } from './black-corporation-kx.js';
import * as D from './peavey-sx-data.js';
import { recordingPage } from './peavey-sx-page.js';
import { simulate } from './peavey-sx-sim.js';

const NAME = 'SX', { M, parse } = D, NO_ANSWER = `The ${NAME} did not answer. Check the cables in both directions.`;
const NOTES = 'C/C#/D/D#/E/F/F#/G/G#/A/A#/B'.split('/'), KEYS = Array.from({ length: 128 }, (_, v) => [v, `${NOTES[v % 12]}${Math.floor(v / 12) - 1}`]), num = (t) => { const n = parseFloat(String(t).replace(/,/g, '')); return Number.isFinite(n) ? n : null; };
const words = (v) => `${v.toLocaleString('en-US')} words`, MODES = (one) => [[0, 'off'], [1, `only this ${one}`], [2, `all but this ${one}`], [3, `any ${one}`]];
const place = (at, n) => ({ offset: at, get: (d) => D.get7(d, at, n), set: (d, v) => { D.put7(d.subarray(at, at + n), 0, n, v); } });
const bits = (k, label, shift, one, help) => ({ key: k, label, group: 'Start', offset: 11, shift, bits: 2, min: 0, max: 3, options: MODES(one), control: 'list', help });
const params = [
  { key: 'rate', label: 'Sample rate', group: 'Sound', min: 12000, max: 48000, control: 'number', help: 'In Hz, 12000 to 48000, in steps of 10. The unit changes it only while it does not record, wait or send.', relayout: true, ...place(1, 3), get: (d) => Math.max(12000, Math.min(48000, Math.round(1e8 / D.periodOf(d)) * 10)), set: (d, v) => { D.put7(d.subarray(1, 4), 0, 3, Math.max(D.PERIOD[0], Math.min(D.PERIOD[1], Math.round(1e9 / v)))); }, format: (v) => `${(v / 1000).toFixed(2)} kHz`, parse: (t) => { const n = num(t); return n === null ? null : Math.round((n > 1000 ? n / 1000 : n) * 100) * 10; } },
  { key: 'length', label: 'Length', group: 'Sound', min: 1, max: 0xfffffff, control: 'number', help: 'The recording stops here, or at Stop. The unit takes no more than its memory. It does not report this value.', ...place(4, 4), parse: num, dynamic: (d) => ({ max: Math.max(1, D.memoryOf(d)), format: (v) => `${words(v)}, ${((v * D.periodOf(d)) / 1e9).toFixed(2)} s` }) },
  { key: 'pre', label: 'Pre-trigger', group: 'Sound', offset: 0, min: 0, max: 127, control: 'knob', help: 'How much of the sound before the start is kept', format: (v) => words(v * D.PAGE), parse: (t) => { const n = num(t); return n === null ? null : Math.round(n / D.PAGE); } },
  { key: 'threshold', label: 'Threshold', group: 'Start', offset: 14, min: 0, max: 42, control: 'knob', help: 'An armed unit starts at this input level', format: (v) => (v ? `-${v} dB` : '0 dB'), parse: (t) => { const n = num(String(t).replace('−', '-')); return n === null ? null : Math.abs(Math.round(n)); } },
  bits('noteMode', 'Notes', 0, 'note', 'Which notes on its channel start an armed unit'), { key: 'note', label: 'Note', group: 'Start', offset: 12, min: 0, max: 127, options: KEYS, control: 'list' },
  bits('ccMode', 'Controllers', 2, 'controller', 'Which controllers on its channel start an armed unit. "Any" and "all but" leave out 0, 32 and 121 to 127.'), { key: 'cc', label: 'Controller', group: 'Start', offset: 13, min: 0, max: 127, control: 'cc' },
  { key: 'number', label: 'MIDI channel', group: 'Unit', offset: D.NUMBER, min: 0, max: 15, options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), control: 'list', help: 'For the notes and controllers, and its number for system exclusive messages. It is 1 after power on.' },
  { key: 'memory', label: 'Memory', group: 'Unit', min: 0, max: 0xfffffff, readOnly: true, noSend: true, control: 'number', ...place(D.MEMORY, 4), format: words },
  { key: 'partWords', label: 'Length of a part', group: 'Sending', min: 1, max: D.PART, control: 'number', help: 'A sample dump sends one part of the recording, at most this long. The Recording page reads all parts.', ...place(8, 3), format: words, parse: num },
  { key: 'part', label: 'Part', group: 'Sending', offset: 15, min: 0, max: 127, control: 'number', help: 'Which part a sample dump sends. 0 is the first.' },
];
// The unit does not report the length: what was sent last is kept here for each connection.
const lengths = new WeakMap(), sent = (ctx, d) => { if (ctx) lengths.set(ctx, D.lengthOf(d)); };
async function readSettings(g) {
  let m; try { m = await ask(g, M.status(), (raw) => { const x = parse(raw); return x?.kind === 'status' ? x : null; }, 2000); } catch (err) { if (err?.cancelled) throw err; throw new Error(NO_ANSWER); }
  return D.fromStatus(m, g.ctx ? lengths.get(g.ctx) : undefined);
}
const fromFile = (msgs) => {
  let d = null; for (const m of msgs.map((r) => parse(r))) { if (m?.kind === 'status') d = D.fromStatus(m); if (m?.kind === 'all') { d ??= D.init(); d.set(m.data); } if (m?.kind === 'one') { d ??= D.init(); d.set(m.data, m.at); } } return d;
};
const FIRST = { 1: 1, 4: 4, 8: 8, 11: 11, 12: 11, 13: 11 };
const settings = {
  key: 'settings', page: 'Settings', icon: '⚙', label: 'Settings', size: D.SIZE, init: D.init, params, layout: ['Sound', 'Start', 'Sending', 'Unit'].map((group) => ({ group })), cols: 2, needs: 'sysex', mainlib: false,
  note: 'Changes work at once. The unit forgets them at power off.', fetch: ({ g }) => readSettings(g),
  sendParam: (p, _v, d, ctx) => { if (p.key === 'length') sent(ctx, d); return M.one(d, FIRST[p.offset] ?? p.offset); },
  sendAll: { label: 'Send the settings', title: 'All of them, without the MIDI channel', memory: false, build: (d, ctx) => { sent(ctx, d); return M.all(d); } }, toSyx: (d) => M.all(d), fromSyx: fromFile,
};

const START = 'it starts or stops a recording', sds = (raw) => raw[0] === 0xf0 && raw[1] === 0x7e && [1, 2, 3, 0x7c, 0x7d, 0x7e, 0x7f].includes(raw[3]);
const TEXT = { arm: 'arm', start: 'start recording', stop: 'stop', askStatus: 'request for the settings', askClips: 'request for the clipped samples', askLevel: 'request for the level', all: 'all settings', time: 'length by time', status: 'settings', clips: 'clipped samples', level: 'input level' };
const ONE = { 0: 'pre-trigger', 1: 'sample rate', 4: 'length', 8: 'length of a part', 11: 'notes and controllers', 14: 'threshold', 15: 'part' };
const def = {
  simulate, deviceId: false, sds: false, /* the Recording page has the sample dump */ sysex: { manufacturer: [0, 0, 0x1b], deviceIdDefault: 0x7f }, identity: (raw) => [0, 0, 0x1b, 2, 0, 3, 0].every((x, i) => raw[5 + i] === x),
  coverage: 'Every setting that the unit has over MIDI, arm, start and stop, the input level, and its recording as a WAV file. The unit takes no sounds. Checked with the unit\'s own program 2.02 in an emulator, not yet on hardware.',
  unitSetup: [{ name: 'MIDI cables', value: 'both directions', where: 'MIDI IN and MIDI OUT of the unit', need: 'the settings, the level and the recording.' }],
  midiNotes: [
    'F0 00 00 1B 02 03 7F 04 7F F7 asks for the settings. 01 arms, 02 starts, 03 stops. 7F is any unit.',
    '05 pre-trigger, 06 sample period in ns, 07 length, 08 length of a part, 09 notes and controllers, 0A threshold, 0B part, 0C all of them.',
    'The recording: MIDI Sample Dump Standard, any sample number, with the number of the unit (0 after power on).',
  ],
  gapAfter: (b) => { const m = parse(b); return !m ? 0 : m.kind === 'all' || (m.kind === 'one' && m.at === 1) ? 1200 : 40; },
  link: () => ({ key: 'din', label: 'MIDI', can: ['sysex', 'cc', 'notes', 'reply'], note: 'Everything works here. Reading needs a cable from its MIDI OUT.' }),
  isOwn: D.isOwn, describe: (raw) => { const m = parse(raw); return m ? `${NAME} ${m.kind === 'one' ? ONE[m.at] : m.kind === 'number' ? `MIDI channel ${m.n + 1}` : TEXT[m.kind]}` : D.isOwn(raw) ? `${NAME} message` : null; },
  recognise: (raw) => ['status', 'all', 'one'].includes(parse(raw)?.kind), isRequest: (raw) => /^ask/.test(parse(raw)?.kind ?? '') || (sds(raw) && raw[3] === 3),
  // (a saved answer goes back as the settings in it)
  rewriteOnSend: (raw) => { const m = parse(raw); return m?.kind === 'status' ? D.statusOut(D.fromStatus(m)) : null; },
  skipOnSend: (raw) => {
    const m = parse(raw); if (m) return ['arm', 'start', 'stop'].includes(m.kind) ? START : m.kind === 'clips' || m.kind === 'level' ? 'an answer of the unit' : null;
    return D.isOwn(raw) ? 'a test of the factory, or not a message that the SX knows' : sds(raw) ? ([1, 2].includes(raw[3]) ? 'the SX takes no sounds' : null) : raw[0] === 0xf0 && raw[1] !== 0x7e ? 'not a message of the SX' : null;
  },
  prefer: (msgs) => (msgs.some((m) => D.isOwn(m)) ? 2 : 0), deviceIds: ['peavey-sx'], sendItems: true, objects: [settings], pages: [recordingPage()],
  libraryItems: (msgs) => { const d = fromFile(msgs); return d ? [{ key: 'settings', label: 'Settings', name: 'Settings', object: 'settings', data: d, msgs: [M.all(d)] }] : []; },
  fullDump: [{ entry: 'Settings', group: 'Settings', label: 'Settings', bytes: () => M.status(), expect: 1, timeout: 2000, quiet: 100, retry: 1, seconds: 0.1, silentOk: false, accept: (raw) => parse(raw)?.kind === 'status' }],
  requests: [{ label: 'Settings', bytes: () => M.status(), needs: 'reply' }, { label: 'Input level', bytes: () => M.level(), needs: 'reply' }, { label: 'Clipped samples', bytes: () => M.clips(), needs: 'reply' }],
};
export default def;
export const _test = { readSettings, fromFile, params };

// Yamaha REV500: the 34 controllers of its manual, live, and its bulk data as whole blocks: complete dump, a copy before each store, Put back.
// fromDocs: the manual gives the frames of the bulk data, but not what their bytes mean. See docs/devices/yamaha-rev500.md.
import { partsDump } from '../generic/partsdump.js';
import { openTable, fx } from './cc-unknown.js';
import { effectTranslator } from './cc-effect-unit.js';

const row = (group, label, cc, help, more) => fx(`c${cc}`, 'all', group, label, cc, { def: null, help, ...more }), pct = '0 to 100 on the display';
export const ROWS = [
  row('Reverb', 'Pre delay', 12, '0 to 200 ms on the display, 299.9 ms with Echo > reverb'), row('Reverb', 'Reverb time', 13, '0.3 to 99 seconds on the display'), row('Reverb', 'High ratio', 14, 'Time of the high frequencies: 0.1 to 1.0 times the reverb time'), row('Reverb', 'Low ratio', 17, 'Time of the low frequencies: 0.1 to 2.4 times the reverb time'),
  row('Reverb', 'Early reflections', 15, `Level of the first reflections: ${pct}`), row('Reverb', 'Diffusion', 18, 'How wide the sound spreads: 0 to 10 on the display'), row('Reverb', 'High pass', 19, 'Off, then 20 Hz to 1 kHz on the display'), row('Reverb', 'Low pass', 20, 'Off, or 500 Hz to 20 kHz on the display'), row('Reverb', 'Effect level', 16, pct),
  row('Reverb only', 'Density', 21, pct), row('Reverb only', 'Liveness', 22, '0 dead, 10 live on the display'), row('Reverb only', 'Reflections to reverb', 23, 'Time from the first reflections to the reverb: 0 to 100 ms'),
  row('Gate', 'Threshold', 24, '-60 to 0 dB on the display'), row('Gate', 'Hold', 25, 'How long the gate stays open: 1 to 5759 ms'), row('Gate', 'Decay', 26, 'How long it takes to close: 1 to 24000 ms'), row('Gate', 'Detect', 27, 'Where the level is measured: PRE or POST. Read the display'),
  row('Resonator', 'Sensitivity', 28, '1 to 10 on the display'), row('Resonator', 'Resonance', 29, pct), row('Resonator', 'Decay', 30, 'How fast it falls back: 6 to 24000 ms'), row('Resonator', 'Mix', 31, 'Balance of reverb and resonator'),
  row('Dynamic filter', 'Sensitivity', 70, '0 to 10 on the display'), row('Dynamic filter', 'Offset', 71, 'Where the filter starts: 0 to 64 on the display'), row('Dynamic filter', 'Resonance', 72, '0 to 20 on the display'), row('Dynamic filter', 'Decay', 73, 'How fast it falls back: 6 to 24000 ms'),
  row('Chorus, flanger, symphonic', 'Speed', 74, '0.05 to 10 Hz on the display'), row('Chorus, flanger, symphonic', 'Depth', 75, pct), row('Chorus, flanger, symphonic', 'Feedback', 76, `Flanger only: ${pct}`), row('Chorus, flanger, symphonic', 'Mix', 77, pct),
  row('Tremolo', 'Speed', 78, '0.05 to 10 Hz on the display'), row('Tremolo', 'Depth', 79, pct), row('Tremolo', 'Phase', 80, 'Between left and right: 0 to 354 degrees'), row('Tremolo', 'Wave', 81, 'Sine, triangle or square. Read the display'),
  row('Echo', 'Feedback', 82, 'To its own side: -100 to +100 on the display'), row('Echo', 'Cross feedback', 83, 'To the other side: -100 to +100 on the display'),
];
const table = openTable(ROWS), TYPES = { 'Reverb only': 'REV', Gate: 'REV > GATE', Resonator: 'REV > RESO', 'Dynamic filter': 'REV > DFILT', 'Chorus, flanger, symphonic': 'REV + CHO, REV > CHO, FLG or SYM', Tremolo: 'REV > TRM', Echo: 'ECHO > REV' };
const tr = effectTranslator({ id: 'yamaha-rev500', table, plain: table.init,
  out: (v) => { const got = (o) => Object.fromEntries(Object.entries(o).filter(([, x]) => x !== undefined)), some = (o) => (Object.keys(o).length ? o : null), rev = some(got({ decay: v('c13'), level: v('c16') })), mod = some(got({ rate: v('c74'), depth: v('c75'), feedback: v('c76') })); return { ...(rev ? { reverb: { type: 'Reverb', level: 1, ...rev } } : {}), ...(mod ? { modulation: { type: 'Chorus', level: 1, ...mod } } : {}) }; },
  take: (set, e) => { const done = [], m = e.modulation; if (e.reverb) { set('c13', e.reverb.decay); set('c16', e.reverb.level); done.push('reverb'); } if (m) { const trem = /trem|pan/i.test(m.type ?? ''); set(trem ? 'c78' : 'c74', m.rate); set(trem ? 'c79' : 'c75', m.depth); if (/flang/i.test(m.type ?? '')) set('c76', m.feedback); done.push('modulation'); } return done; } });

// ------------------------------------------------------------------ bulk data: F0 43 0n 7E, count, "LM  8A99", name, number, data, checksum, F7
const HEAD = Array.from('LM  8A99', (c) => c.charCodeAt(0)), PROGRAMS = 100, KINDS = { M: [0x4d, 62], T: [0x54, 256], S: [0x53, 66] }, TYPE = ['HALL', 'ROOM', 'PLATE', 'SPECIAL'];
const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i), wait = (ms) => new Promise((f) => { setTimeout(f, ms); }), flat = (l) => Uint8Array.from(l.flatMap((m) => Array.from(m))), equal = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Programs 1 to 100: 25 of each type, in the order of the panel. */
export const programName = (n) => `${TYPE[Math.floor((n - 1) / 25)]} ${(n - 1) % 25 + 1}`;
const numberOf = (kind, n) => (kind === 'M' ? n : kind === 'T' ? 1 : 0x20), sum = (a) => -a.reduce((x, v) => x + v, 0) & 127;
export const block = (channel, kind, n, data) => { const body = [...HEAD, KINDS[kind][0], numberOf(kind, n), ...data]; return Uint8Array.from([0xf0, 0x43, channel & 15, 0x7e, body.length >> 7, body.length & 127, ...body, sum(body), 0xf7]); };
export const request = (channel, kind, n = 0) => Uint8Array.from([0xf0, 0x43, 0x20 | (channel & 15), 0x7e, ...HEAD, KINDS[kind][0], numberOf(kind, n), 0xf7]);
/** {what: 'block', kind, n, data} | request | parameter | broken | null when it is not from this unit. */
export function parse(b) {
  if (b?.[0] !== 0xf0 || b[1] !== 0x43 || b[b.length - 1] !== 0xf7) return null; const top = b[2] >> 4, channel = b[2] & 15; if (b[3] === 0x1e) return b[4] === 6 && (top === 1 || top === 3) ? { what: 'parameter', channel } : null; if (b[3] !== 0x7e || (top !== 0 && top !== 2)) return null;
  const at = top ? 4 : 6; if (!HEAD.every((v, i) => b[at + i] === v)) return null; const kind = Object.keys(KINDS).find((k) => KINDS[k][0] === b[at + 8]), n = b[at + 9]; if (!kind) return null; if (top) return { what: 'request', kind, n, channel };
  const data = Array.from(b.slice(16, -2)), good = data.length === KINDS[kind][1] && b[4] * 128 + b[5] === data.length + 10 && data.every((v) => v < 16) && sum(Array.from(b.slice(6, -2))) === b[b.length - 2] && (kind === 'M' ? n <= PROGRAMS : n === numberOf(kind)); return { what: good ? 'block' : 'broken', kind, n, channel, data };
}
const nameFor = (m) => (m.kind === 'M' ? (m.n ? `user program ${programName(m.n)}` : 'what plays') : m.kind === 'T' ? 'program change table' : 'system settings');

const session = { undo: [], pause: null }, NO_ANSWER = 'No answer. The REV500 must be on the MIDI channel of this page, not OMNI or OFF, and its MIDI OUT must come back to the computer.';
const pause = (ms) => wait(session.pause ?? ms), gapAfter = (raw) => (parse(raw)?.what === 'block' ? 200 : 0);
async function read(api, kind, n = 0) {
  const ch = table.channel(api.ctx); for (let k = 0; k < 2; k++) { try { const r = await api.g.client.request(request(ch, kind, n), { match: (_m, raw) => { const m = parse(raw); return m?.what === 'block' && m.kind === kind && (kind !== 'M' || m.n === n); }, timeout: 2000 }); return parse(r.raw ?? r); } catch (err) { if (err?.cancelled) throw err; if (k) throw new Error(NO_ANSWER, { cause: err }); } } return null;
}
const blocks = (msgs) => [...new Map(msgs.map(parse).filter((m) => m?.what === 'block' && (m.kind !== 'M' || m.n)).map((m) => [`${m.kind}${m.n}`, m])).values()];
const said = (list) => { const p = list.filter((m) => m.kind === 'M'); return [p.length === 1 ? nameFor(p[0]) : p.length ? `${p.length} user programs` : '', ...list.filter((m) => m.kind !== 'M').map((m) => `the ${nameFor(m)}`)].filter(Boolean).join(' and '); };
async function beforeWrite(api, msgs) {
  const list = blocks(msgs); if (!list.length) return true; const ch = table.channel(api.ctx), undo = []; for (const m of list) { const was = await read(api, m.kind, m.n); undo.push(block(ch, m.kind, m.n, was.data)); }
  if (api.g.host?.library?.put) { await api.g.host.library.put({ device: api.g.entry.id, name: `Before a store: ${said(list)}`, bytes: flat(undo), kind: 'sysex', notes: `REV500, ${new Date().toLocaleString()}: what a store replaced. Send it to put it back.` }); api.g.emit?.('library'); }
  session.undo.push(undo); if (session.undo.length > 20) session.undo.shift(); return true;
}
async function afterSend(api, msgs) { const lost = [], unread = []; for (const m of blocks(msgs)) { try { if (!equal((await read(api, m.kind, m.n)).data, m.data)) lost.push(nameFor(m)); } catch (err) { if (err?.cancelled) throw err; unread.push(nameFor(m)); if (unread.length > 2) break; } } return { lost, unread }; }
async function write(api, msgs, done) { for (const m of msgs) { await api.g.client.send(m); await pause(gapAfter(m)); } const r = await afterSend(api, msgs), bad = [...r.lost, ...r.unread]; if (bad.length) api.toast(`Not confirmed by the unit: ${bad.join(', ')}.`, 'warn', 10000); else api.toast(done, 'good'); return !bad.length; }
/** Stores what plays: reads the edit buffer of the unit and writes the same bytes to a user program. */
const store = { label: 'Store what plays...', title: 'Copies the sound that plays now into a user program of the unit', run: async (api) => {
  const now = await read(api, 'M', 0), f = await api.form('Store what plays', [{ key: 'n', label: 'User program', type: 'select', value: '1', options: range(PROGRAMS, 1).map((n) => ({ value: String(n), label: programName(n) })) }], 'Store', 'This replaces the user program. A copy of it goes to the Branch Library first. Take a place of the same type (HALL, ROOM, PLATE, SPECIAL): the panel allows no other.'); if (!f) return;
  const n = Math.max(1, Math.min(PROGRAMS, Number(f.n) || 1)), msgs = [block(table.channel(api.ctx), 'M', n, now.data)]; await beforeWrite(api, msgs); await write(api, msgs, `Stored as ${programName(n)}.`);
} };
const putBack = { label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => session.undo.length > 0, run: async (api) => {
  const last = session.undo.at(-1); if (!last || !(await api.confirm('Put back', `Write back what the last store replaced: ${said(blocks(last))}?`, 'Put back'))) return; if (await write(api, last, 'The last store is undone.')) session.undo.splice(session.undo.indexOf(last), 1); api.g.emit?.('refresh');
} };
const dumpSpec = (g) => { const api = { g, get ctx() { return g.ctx; }, toast() {} }, take = async (kind, n) => block(table.channel(api.ctx), kind, n, (await read(api, kind, n)).data); return {
  text: 'The 100 user programs, the program change table and the system settings. It takes about a minute.', name: 'Everything', what: 'the user programs, the program change table and the system settings', notes: 'REV500: the 100 user programs, the program change table and the system settings (they include the MIDI channel). Send it to put them back.',
  plan: async () => [...range(PROGRAMS, 1).map((n) => ({ label: `User ${programName(n)}`, read: () => take('M', n) })), { label: 'Program change table', read: () => take('T') }, { label: 'System settings', read: () => take('S') }] }; };

function simulate() {
  const s = table.simulate(), bytes = (n, k) => range(k).map((i) => (n * 7 + i * i) % 16), st = Object.assign(s.state, { user: range(PROGRAMS).map((n) => bytes(n, 62)), table: bytes(3, 256), system: bytes(5, 66), buffer: bytes(0, 62) });
  return { state: st, handle(raw) {
    const m = parse(raw); if (raw[0] !== 0xf0) { if (raw[0] === 0xb0 && ROWS.some((r) => r.cc === raw[1])) st.buffer = st.buffer.with(raw[1] % 31 * 2, raw[2] >> 4).with(raw[1] % 31 * 2 + 1, raw[2] & 15); if (raw[0] === 0xc0) st.buffer = [...st.user[raw[1] % PROGRAMS]]; return s.handle(raw); }
    if (m?.what === 'request') return m.kind === 'M' ? (m.n <= PROGRAMS ? [block(0, 'M', m.n, m.n ? st.user[m.n - 1] : st.buffer)] : []) : [block(0, m.kind, 0, m.kind === 'T' ? st.table : st.system)];
    if (m?.what === 'block') { if (m.kind === 'T') st.table = m.data; else if (m.kind === 'S') st.system = m.data; else if (m.n) st.user[m.n - 1] = m.data; return []; } return s.handle(raw);
  } };
}
const describe = (raw) => { const m = parse(raw); return m ? `REV500: ${m.what === 'block' ? nameFor(m) : m.what === 'request' ? `request: ${nameFor(m)}` : m.what === 'parameter' ? 'parameter message' : 'damaged message'}` : null; };

export const def = {
  fromDocs: true, sysex: { manufacturer: [0x43] }, identity: false, deviceId: false, keyboard: false, minGap: 20, gapAfter, describe, simulate,
  isOwn: (b) => !!parse(b), isRequest: (b) => parse(b)?.what === 'request', recognise: (b) => parse(b)?.what === 'block',
  objects: [table.page({
    key: 'program', page: 'Program', icon: '◆', label: 'Program', unit: 'REV500', follows: false, plainAction: false, note: 'The numbers from 0 to 127 are not ms or dB: read the display. Only the cards of the effect type that plays do something.',
    groupInfo: Object.fromEntries(Object.entries(TYPES).map(([g, t]) => [g, { note: `Only when the display shows ${t}.` }])), choose: { count: 128, word: 'program', text: 'The MIDI program change table of the unit says which program each number is.' }, actions: [store, putBack], ...tr,
  })],
  completeDump: (g) => partsDump(g, dumpSpec(g)), missingParts: (g, entry) => partsDump(g, dumpSpec(g), entry), completeDumpTitle: 'Read the user programs, the table and the settings and save them in the Branch Library', beforeWrite, afterSend,
  libraryItems: (msgs) => msgs.map((raw, i) => { const t = describe(raw)?.slice(8); return { key: `b${i}`, label: t ? t[0].toUpperCase() + t.slice(1) : 'Other message', name: '', object: null, msgs: [Uint8Array.from(raw)] }; }),
  sendQuestion: (msgs) => { const list = blocks(msgs); return list.length ? { title: 'Store', ok: 'Send', text: `This replaces ${said(list)}.`, more: `The editor reads what is replaced first and keeps it in the Branch Library.${list.some((m) => m.kind === 'S') ? ' The system settings include the MIDI channel.' : ''}` } : null; },
  skipOnSend: (raw) => { if (raw?.[0] === 0xff) return 'a reset message'; const m = parse(raw); if (!m) return null; return m.what === 'broken' ? 'message(s) that are damaged' : m.what === 'request' ? 'request(s)' : m.what === 'parameter' ? 'parameter message(s) whose numbers are not documented' : m.kind === 'M' && !m.n ? 'sound(s) from the edit buffer, which the manual does not list as received' : null; },
  rewriteOnSend: (raw, ctx) => { const m = parse(raw), ch = ctx ? table.channel(ctx) : m?.channel; return m?.what === 'block' && m.channel !== ch ? [block(ch, m.kind, m.n, m.data)] : null; },
  unitSetup: [{ name: 'MIDI channel', value: 'the channel on this page, not OMNI', where: 'UTILITY > MIDI CHANNEL', need: 'everything.', required: true }, { name: 'MIDI OUT', value: 'connected, ECHO BACK OFF', where: 'UTILITY > MIDI OUT', need: 'dumps and Store what plays.' }],
  coverage: 'Every controller of the REV500, live. Stores what plays, and saves and restores the 100 user programs, the program change table and the settings as whole blocks. The unit does not tell its settings one by one: a setting is unknown ("?") until it is set here. Built from the manual, not checked with the unit\'s own program or on hardware.',
  midiNotes: ['Controllers 12 to 31 and 70 to 83 set the program that plays; the unit does not send them.', 'Bulk data: F0 43 0n 7E, then LM  8A99 and M (program 1 to 100, 0 is what plays), T (program change table) or S (system settings). 2n asks for one.', 'Holding STORE at power on clears the user programs, the table and the settings. No message does it.'],
};
export default def;
export const _test = { table, session, read, store, putBack, dumpSpec, blocks };

// Technics SX-KN5000: the copies of the unit's memories that the pages share, and how they are read, sent, saved and opened.
import { h, toast, confirmDialog, pickFiles, downloadBlob, splitSysex } from '../../core/ui/dom.js';
import { requestAndRecord, syxBytes } from '../generic/fulldump.js';
import * as D from './technics-kn5000-data.js';
import * as T from './technics-kn5000-tracks.js';
import * as S from './technics-kn5000-sound.js';

const { CMD } = D;
/** What the pages hold beside the edited data. `past` and `next`: the steps of each copy for Undo and Redo. */
export const unit = {};
export const reset = (g = null) => Object.assign(unit, { g, store: null, memory: 0, sent: false, sounds: null, composer: null, sequencer: null, msp: null, sound: 0, note: 36, past: {}, next: {}, song: 0, track: 0, pattern: 0, part: 0, pad: 0 });
reset();
export const BULK_PAGE = 'On the unit: press MIDI, then select SYSEX BULK DUMP. Leave that page open until the end.';
export const BANKS = [
  { key: 'sounds', label: 'User sounds and drum kit', what: 'all 40 user sounds and the user drum kit', seconds: 35, send: 60, holds: '40 user sounds, and the user drum kit with 128 drum sounds' },
  { key: 'sequencer', label: 'Sequencer', what: 'all 10 songs of the sequencer', seconds: 35, send: 25, holds: '10 songs of 16 tracks' },
  { key: 'composer', label: 'Composer', what: 'all 30 patterns of the composer', seconds: 50, send: 40, holds: 'memories A, B and C: 30 patterns of 5 parts' },
  { key: 'msp', label: 'MSP', what: 'the user and compile banks of the pads', seconds: 10, send: 10, holds: '2 user banks and 2 compile banks of the manual sequence pads' },
];
const LONG = { sequencer: 9000 }; // the unit packs its songs before it answers
export const whole = (got) => got.some(D.isEnd);
export const bankStep = (key) => ({ bytes: () => T.askBank(key), accept: D.isOwn, expect: whole, timeout: LONG[key] ?? 5000, quiet: 5000 });
export const bankIn = (key, msgs) => { const b = T.bankOf(key, D.blocksOf(msgs)); return key === 'sounds' && b && !S.isBank(b) ? null : b; };
export const bankMessages = (key, img) => D.bulkMessages(T.bankBlocks(key, key === 'sounds' ? S.sealBank(img.slice()) : img));

/** A new copy: from the unit or a file (no step back), or after a change (`edit`). */
export function setBank(g, key, img, { edit = false } = {}) {
  if (edit && unit[key]) { (unit.past[key] ??= []).push(unit[key]); if (unit.past[key].length > 40) unit.past[key].shift(); } else unit.past[key] = []; unit.next[key] = [];
  unit[key] = img; if (key === 'sounds') S.learnBank(img); told(g, key);
}
const told = (g, key) => { g?.emit?.('kn5000', key); if (key === 'sounds') for (const k of ['sound', 'kit', 'drum']) g?.emit?.('names', k); };
export function stepBank(g, key, back) { const [from, to] = back ? ['past', 'next'] : ['next', 'past'], x = unit[from][key]?.pop(); if (!x) return; (unit[to][key] ??= []).push(unit[key]); unit[key] = x; told(g, key); }

export const NO_ANSWER = 'The unit did not answer. Set REALTIME SYSEX to ON and NOTE ONLY to OFF on it (MIDI > COMMON SETTING).';
export async function readBank(g, key, how = {}) {
  const r = await requestAndRecord({ transport: g.transport, client: g.client, ctx: g.ctx }, { label: '', ...bankStep(key) }, how); if (how.cancelled?.()) return null;
  const img = bankIn(key, r); if (!img) throw new Error(r.length ? 'The dump was not complete. Try again.' : NO_ANSWER); setBank(g, key, img); return img;
}
/** Sends the messages of a dump: first the start, and the rest when the unit says that it is ready. */
export async function sendDump(g, list, say = () => {}) {
  say('Asking the unit...');
  try { await g.client.request(list[0], { match: (_m, r) => r[1] === 0x50 && r[2] === CMD.ready, timeout: 2500 }); } catch (err) { if (err?.cancelled) throw err; throw new Error(`The unit is not ready. ${BULK_PAGE}`); }
  for (let i = 1; i < list.length; i++) { await g.client.send(list[i]); if (i % 20 === 0) say(`Sending: ${Math.round((100 * i) / list.length)} %`); }
}
/** The buttons of one memory: read, send, save, open. Used on the Memories page and on the page of the memory. */
export function bankButtons(g, bank, { busy, run, say, gone }) {
  const { key, label, what } = bank, img = unit[key], b = (text, onclick, more = {}) => h('button.btn', { onclick, ...more, disabled: busy || more.disabled }, text);
  return [
    b('Read', run('Reading', async () => { say(`Reading: about ${bank.seconds} seconds. Do not press keys on the unit.`); return (await readBank(g, key, { cancelled: gone })) ? `${label}: read` : null; }), { disabled: !g.connected, title: `Reads ${bank.holds} (about ${bank.seconds} seconds)` }),
    b('Send…', run('Sending', async () => { if (!(await confirmDialog(`Send: ${label}`, `This replaces ${what} in the unit. ${BULK_PAGE} Do not switch the unit off while it writes.`, 'Send', true))) return null; await sendDump(g, bankMessages(key, unit[key]), say); return `${label}: sent`; }), { disabled: !g.connected || !img, title: `Replaces ${what} in the unit` }),
    b('Save .syx', () => downloadBlob(syxBytes(bankMessages(key, unit[key])), `KN5000-${key}.syx`), { disabled: !img }),
    b('Open .syx…', run('Opening the file', async () => { const [f] = await pickFiles('.syx'); if (!f) return null; const x = bankIn(key, splitSysex(await f.arrayBuffer())); if (!x) throw new Error(`There is no KN5000 dump of this memory in the file: ${label}.`); setBank(g, key, x); return 'Opened. The unit still has its own.'; })),
  ];
}
/** What the buttons need: one job at a time, a status line, and a page that may be gone when it ends. */
export function jobs(g, render) {
  const status = h('p.small', { role: 'status' }), J = { busy: false, status, ended: false, say: (t) => { status.textContent = t; }, gone: () => J.ended };
  J.run = (what, f) => async () => { if (J.busy) return; J.busy = true; render(); try { const t = await f(); if (t) toast(t, 'good'); } catch (err) { if (!err?.cancelled) g.error(err, what); } finally { J.busy = false; } if (!J.ended) { J.say(''); render(); } };
  return J;
}

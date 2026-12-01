// Stage 7 live check: a Branch Library dump sent back to the EX5 through the Branch Library page's own send path
// (js/devices/generic/views/librarian.js sendMessages: def.rewriteOnSend, def.skipOnSend, then the app's DeviceClient
// with def.gapAfter and the app's default pace: minimum gap max(def.minGap, 150 ms), 2900 bytes per second). The
// messages and the times the client gives them are recorded as a plan for `python -I tools/yamaha/ex5live.py seq`
// (message i + 1 starts gaps[i] + 40 ms after message i).
//
//   node tools/yamaha/ex5_sendback.mjs BACKUP_DIR PLAN.json [--swap] [--expect DIR] [--files a.syx,b.syx,...]
//     the dump: the backup files in that order (default: Int1 001 / 011 / 019 / 128, Int2 126 and Pre2 123, which
//     the page leaves out); --swap: each internal voice's data addressed to the slot before it (a rotation: every
//     store changes its slot); --expect DIR: each internal slot's bulk as the unit should then answer it (bit 7 of
//     AWM element byte 124 cleared, as the editor sends it), for
//     `python -I tools/yamaha/ex5live.py verify DIR/*.syx`.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { installFakeDom, settle, byText } from '../../tests/helpers/fakedom.js';
import { parseExBulk, exBulk, unpack7, pack7, EX_ID } from '../../js/devices/defs/yamaha-ex-sysex.js';
import { isDrumData } from '../../js/devices/defs/yamaha-ex-drum.js';
import def from '../../js/devices/defs/yamaha-ex5.js';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args.splice(i, 2)[1] : d; };
const flag = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? !!args.splice(i, 1) : false; };
const swap = flag('swap');
const expectDir = opt('expect', null);
const files = opt('files', 'voice-int1-001.syx,voice-int1-011.syx,voice-int1-019.syx,voice-int1-128.syx,voice-int2-126.syx,voice-pre2-123.syx').split(',');
const [dir, planFile] = args;
if (!dir || !planFile) { console.log('usage: node tools/yamaha/ex5_sendback.mjs BACKUP_DIR PLAN.json [--swap] [--expect DIR] [--files ...]'); process.exit(1); }

const read = (f) => Array.from(readFileSync(`${dir}/${f}`));
const msgs = files.map(read);
const internal = msgs.map((m, k) => ({ m, k, b: parseExBulk(m) })).filter((x) => x.b.addr[0] === 0x53 || x.b.addr[0] === 0x54);
const dump = msgs.slice();
const expected = [];
internal.forEach((x, j) => {
  const src = swap ? internal[(j + 1) % internal.length] : x;
  dump[x.k] = exBulk(x.b.dev, EX_ID, x.b.addr, Array.from(src.b.raw)); // the same data, addressed to this slot
  // what the slot then holds: the data as dumped, apart from bit 7 of AWM element byte 124, which the editor does not
  // send (stage 8: withoutB124 in yamaha-ex5.js)
  const u = Uint8Array.from(unpack7(src.b.raw));
  if (!isDrumData(u)) for (let k = 0, n = [0, 1, 2, 3].filter((e) => (u[14] >> e) & 1).length; k < n; k++) if ((u[236 + k * 132] & 7) === 0) u[236 + k * 132 + 124] &= 0x7f;
  expected.push({ addr: x.b.addr, name: files[x.k], from: files[src.k], bytes: exBulk(x.b.dev, EX_ID, x.b.addr, Array.from(pack7(u)).slice(0, src.b.raw.length)) });
});

// ------------------------------------------------------------ the Branch Library page, sending the dump
const restoreDom = installFakeDom();
globalThis.document.hidden = true; // the client schedules everything ahead (schedule.js look-ahead): no waiting here
const { librarianView } = await import('../../js/devices/generic/views/librarian.js');
const { getDevice } = await import('../../js/devices/registry.js');
const { DeviceClient } = await import('../../js/core/midi/device-client.js');
const { MainLibrary, MemoryFolder, KvStore } = await import('../../js/core/mainlib/store.js');
const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
const ctx = { deviceId: 0, channel: 0, data: {} }; // the unit: Device No 1 (n = 0), voice channel 1
const sent = [];
const transport = { on: () => () => {}, send: (bytes, at) => sent.push({ bytes: Array.from(bytes), at: at ?? performance.now() }) };
const client = new DeviceClient(transport, { deviceId: 0, minGap: Math.max(def.minGap ?? 0, 150), bytesPerSecond: 2900 });
client.gapAfterFn = (bytes) => def.gapAfter(bytes, ctx);
const entries = [{ id: 1, device: 'yamaha-ex5', name: 'EX5 send-back', bytes: Uint8Array.from(dump.flat()), created: 1, notes: '' }];
const toastBox = document.createElement('div');
document.getElementById = (id) => (id === 'toasts' ? toastBox : null);
const g = {
  entry: getDevice('yamaha-ex5'), def, ctx, connected: true, cannot: () => null,
  host: { library: { list: async () => entries }, shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: 2900 } } } },
  transport, client, loadedKeys: new Set(), objectData: {}, slotNames: {},
  error: (e) => { throw e; }, setObjectData() {}, nav() {}, job: null, on: () => () => {},
};
const root = document.createElement('div');
const view = librarianView(root, g);
await settle();
byText(byText(root, 'tr', 'EX5 send-back'), 'button', 'Open').click();
await settle();
byText(root, 'button', 'Send selected').click();
const toasts = new Set();
for (;;) {
  for (const el of toastBox.childNodes) toasts.add(el.textContent);
  if (toastBox.textContent.includes('Sent ')) break;
  await settle(20);
}
view.destroy();
restoreDom();

// ------------------------------------------------------------ the plan
const t0 = sent[0].at;
const gaps = sent.map((s, i) => Math.max(0, Math.round((i + 1 < sent.length ? sent[i + 1].at - s.at : def.gapAfter(s.bytes, ctx)) - 40)));
const label = `${swap ? 'swapped' : 'backup'} dump: ${files.join(' ')}`;
writeFileSync(planFile, JSON.stringify([{ label, msgs: sent.map((s) => s.bytes), gaps, read: 'none', wait: 1, times: sent.map((s) => Math.round(s.at - t0)) }]));
console.log(`${label}\n${sent.length} messages, ${((sent.at(-1).at - t0) / 1000).toFixed(1)} s; toasts: ${[...toasts].join(' | ')}`);
for (const e of expected) console.log(`  ${e.name}: gets the data of ${e.from}`);
if (expectDir) {
  mkdirSync(expectDir, { recursive: true });
  for (const e of expected) writeFileSync(`${expectDir}/${e.name}`, Uint8Array.from(e.bytes));
  console.log(`expected slot bulks in ${expectDir}`);
}

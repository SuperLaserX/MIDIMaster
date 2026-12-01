// Stage 3: the Branch Library send-back of MS2000 dumps through the page's own code: librarianView
// (js/devices/generic/views/librarian.js, sendMessages with the definition's rewriteOnSend / skipOnSend /
// awaitOnSend) on a fake DOM, a DeviceClient with the app's default MIDI settings, and a transport to the unit
// (tools/korg/midi_bridge.py) or to the OS 1.05 in the emulator (tools/korg/ms2000_texts.mjs).
//
//   node tools/korg/ms2000_sendback.mjs emu OUT.json
//       the OS 1.05 as the unit: a complete dump read, a rotated one sent back (128 writes + global + edit
//       buffer), compared with the same dump sent whole (50) to a second OS: user flash sector, all data, edit buffer
//   node tools/korg/ms2000_sendback.mjs live BACKUP_DIR OUT.json [--port "2- MS2000"]
//       the unit: its complete dump sent back and read back equal; a dump with programs rotated sent back and
//       read back; the backup (current program + all data) sent back; everything compared byte for byte
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Emitter } from '../../js/core/emitter.js';
import { DeviceClient } from '../../js/core/midi/device-client.js';
import { sysexMessages } from '../../js/core/midi/smf.js';
import { MainLibrary, MemoryFolder, KvStore } from '../../js/core/mainlib/store.js';
import { getDevice } from '../../js/devices/registry.js';
import { installFakeDom, byText } from '../../tests/helpers/fakedom.js';
import def, * as MS from '../../js/devices/defs/korg-ms2000.js';

const fnOf = (m) => (m[0] === 0xf0 && m[1] === 0x42 && (m[2] & 0xf0) === 0x30 && m[3] === 0x58 ? m[4] : -1);
const hex = (b) => Buffer.from(b).toString('hex');
const unpackDump = (m) => MS.unpack(m.slice(5, -1));
export const join = (msgs) => { const out = new Uint8Array(msgs.reduce((a, m) => a + m.length, 0)); let o = 0; for (const m of msgs) { out.set(m, o); o += m.length; } return out; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The Branch Library page of the MS2000 (or `opts.def` / `opts.device`: the microKorg) on a fake DOM (installFakeDom() first), sending through `client`.
 * send(name, bytes, labels) shows the page with one entry, opens it, keeps all its items selected (or only the
 * items whose labels are given), presses Send selected and resolves with the toast text when the page is done.
 */
export async function libraryPage(client, ctx = { deviceId: 0, channel: 0 }, { def: pageDef = def, device = 'korg-ms2000' } = {}) {
  const { librarianView } = await import('../../js/devices/generic/views/librarian.js');
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const entries = [];
  const g = {
    entry: getDevice(device), def: pageDef, ctx, connected: true, cannot: () => null,
    host: { library: { list: async () => entries }, shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: client.s.bytesPerSecond } } } },
    transport: { on: () => () => {} }, client,
    loadedKeys: new Set(), objectData: {}, slotNames: {},
    error: (e) => { failed = e; }, setObjectData() {}, nav() {}, job: null, on: () => () => {},
  };
  let failed = null;
  const toastBox = document.createElement('div');
  document.getElementById = (id) => (id === 'toasts' ? toastBox : null);
  const settle = async (n = 6) => { for (let i = 0; i < n; i++) await sleep(5); };
  let id = 0;
  return {
    toasts: toastBox,
    async send(name, bytes, labels = null) {
      entries.splice(0, entries.length, { id: ++id, device, name, bytes, created: Date.now(), notes: '' });
      const root = document.createElement('div');
      const view = librarianView(root, g);
      try {
        await settle();
        byText(byText(root, 'tr', name), 'button', 'Open').click();
        await settle();
        if (labels) {
          // the item table is drawn again after each tick: find each row afresh
          byText(root, 'button', 'Select none').click();
          await settle(1);
          for (const label of labels) { byText(root, 'tr', label).click(); await settle(1); }
        }
        const before = toastBox.textContent.length;
        byText(root, 'button', 'Send selected').click();
        failed = null;
        for (let t = 0; !/Sent /.test(toastBox.textContent.slice(before)); t++) {
          if (failed) throw failed;
          if (t > 50 * 60 * 30) throw new Error('the send did not end');
          await sleep(20);
        }
        return toastBox.textContent.slice(before);
      } finally { view.destroy?.(); }
    },
  };
}

// ------------------------------------------------------------ transports
/** The unit through tools/korg/midi_bridge.py: messages go out when they are due (the client gives the time). */
export class BridgeTransport extends Emitter {
  constructor(port) {
    super();
    this.p = spawn('python', ['-I', 'tools/korg/midi_bridge.py', port], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.log = [];
    createInterface({ input: this.p.stdout }).on('line', (line) => {
      if (line.startsWith('recv ')) {
        const m = Uint8Array.from(Buffer.from(line.slice(5), 'hex'));
        this.log.push({ dir: 'in', t: Date.now(), f: fnOf(m), n: m.length });
        if (m[0] === 0xf0) this.emit('sysex', m);
      } else if (line === 'ready') this.ready = true;
      else if (line.startsWith('error')) this.error = line;
    });
  }
  async start() { const t = Date.now(); while (!this.ready) { if (this.error || Date.now() - t > 10000) throw new Error(this.error || 'bridge did not start'); await sleep(50); } }
  send(bytes, at) {
    const out = () => { this.log.push({ dir: 'out', t: Date.now(), f: fnOf(bytes), n: bytes.length }); this.p.stdin.write(`send ${hex(bytes)}\n`); };
    const wait = at ? at - performance.now() : 0;
    if (wait > 1) setTimeout(out, wait); else out();
  }
  quit() { this.p.stdin.write('quit\n'); }
}

/** The OS 1.05 in the emulator as the unit: each message is run to its answer, one at a time. */
export class EmuTransport extends Emitter {
  constructor(os) {
    super();
    this.os = os;
    this.chain = Promise.resolve();
    this.log = [];
  }
  send(bytes) {
    const m = Array.from(bytes);
    this.chain = this.chain.then(async () => {
      await sleep(0);
      this.log.push({ dir: 'out', f: fnOf(m), n: m.length });
      const { replies } = this.os.send(m, { settle: false });
      for (const r of replies) { this.log.push({ dir: 'in', f: fnOf(r), n: r.length }); this.emit('sysex', r); }
    });
  }
}

// ------------------------------------------------------------ reading the unit
export async function readUnit(client, ctx) {
  const ask = async (bytes, want, timeout) => (await client.request(Uint8Array.from(bytes), { match: (_m, r) => fnOf(r) === want, timeout })).raw;
  const cur = await ask(MS.msg.programRequest(ctx), 0x40, 5000);
  const all = await ask(MS.msg.allDataRequest(ctx), 0x50, 40000);
  const mode = await ask(MS.msg.modeRequest(ctx), 0x42, 5000);
  return { cur, all, current: unpackDump(cur).slice(0, 254), data: unpackDump(all), mode: mode[5] };
}

/** A complete dump as the definition's fullDump reads it (current program, all data), as the page saves it. */
export function completeDump(state) { return join([state.cur, state.all]); }

/** The dump with programs `from` moved one place on (the last into the first), the edit buffer given. */
export function rotated(data, from, edit, ctx) {
  const d = Uint8Array.from(data);
  const P = 254;
  from.forEach((slot, k) => { const src = from[(k + from.length - 1) % from.length]; d.set(data.slice(src * P, (src + 1) * P), slot * P); });
  return { data: d, bytes: join([Uint8Array.from(MS.msg.program(ctx, edit)), Uint8Array.from([0xf0, 0x42, 0x30 | (ctx.deviceId & 15), 0x58, 0x50, ...MS.pack(d), 0xf7])]) };
}

// ------------------------------------------------------------ runs
const SETTINGS = { minGap: 150, timeout: 2500, bytesPerSecond: 2900 }; // the app's MIDI defaults (core/settings.js)
const counts = (log) => log.reduce((a, x) => { const k = `${x.dir} ${x.f.toString(16)}`; a[k] = (a[k] || 0) + 1; return a; }, {});

async function runEmu(OUT) {
  const { Ms2000Os } = await import('./ms2000_texts.mjs');
  const ctx = { deviceId: 0, channel: 0 };
  const out = { started: new Date().toISOString(), steps: [] };
  const step = (name, data) => { out.steps.push({ name, ...data }); console.log(name, JSON.stringify(data).slice(0, 400)); };
  const os = new Ms2000Os();
  os.m.mem[0x403206 + 5] &= 0xfe; // Memory Protect off (the user's setting)
  const t = new EmuTransport(os);
  const client = new DeviceClient(t, { ...SETTINGS, minGap: 1 }, { deviceName: 'MS2000R' });
  const page = await libraryPage(client, ctx);
  const s0 = await readUnit(client, ctx);
  // a rotation of eight programs and another edit buffer, sent back through the page
  const r = rotated(s0.data, [2, 3, 4, 5, 120, 121, 122, 123], s0.data.slice(9 * 254, 10 * 254), ctx);
  t.log.length = 0;
  const t0 = Date.now();
  const toast = await page.send('Rotated complete dump', r.bytes);
  const sent = counts(t.log);
  const s1 = await readUnit(client, ctx);
  const sector = os.m.mem.slice(0xa0000, 0xb0000);
  step('rotated complete dump sent back through the Branch Library page', {
    toast, seconds: (Date.now() - t0) / 1000, sent, allEqual: hex(s1.data) === hex(r.data), editEqual: hex(s1.current) === hex(s0.data.slice(9 * 254, 10 * 254)), mode: s1.mode,
  });
  // the same dump sent whole to a second OS (the emulated OS takes a 37 KB 50): the same memory
  const os2 = new Ms2000Os();
  os2.m.mem[0x403206 + 5] &= 0xfe;
  for (const m of sysexMessages(r.bytes)) os2.send(Array.from(m), { settle: false, want: 0x23 });
  const all2 = os2.send(Array.from(MS.msg.allDataRequest(ctx)), { settle: false, want: 0x50 }).replies.find((x) => fnOf(x) === 0x50);
  const sector2 = os2.m.mem.slice(0xa0000, 0xb0000);
  const diff = [];
  for (let i = 0; i < sector.length; i++) if (sector[i] !== sector2[i]) diff.push(i);
  step('the same dump sent whole (50) to a second OS', {
    allEqual: hex(unpackDump(all2)) === hex(r.data), userSectorEqual: diff.length === 0, sectorDiffs: diff.length, firstDiffs: diff.slice(0, 8).map((i) => (0xa0000 + i).toString(16)),
    editAfterWhole50: String.fromCharCode(...os2.program().slice(0, 12)), note: 'a whole 50 reloads the current program (A01) into the edit buffer; the send-back puts the dump edit buffer back',
  });
  client.dispose();
  out.ended = new Date().toISOString();
  writeFileSync(OUT, JSON.stringify(out, null, 1));
}

async function runLive(BACKUP, OUT, PORT) {
  const ctx = { deviceId: 0, channel: 0 };
  const out = { started: new Date().toISOString(), port: PORT, steps: [] };
  const step = (name, data) => { out.steps.push({ name, at: new Date().toISOString(), ...data }); console.log(name, JSON.stringify(data).slice(0, 500)); };
  const file = (f) => sysexMessages(new Uint8Array(readFileSync(`${BACKUP}/${f}`)));
  const backup = { cur: file('current-program.syx')[0], all: file('all.syx')[0] };
  const bAll = unpackDump(backup.all);
  const bCur = unpackDump(backup.cur).slice(0, 254);
  const t = new BridgeTransport(PORT);
  await t.start();
  const client = new DeviceClient(t, SETTINGS, { deviceName: 'MS2000R' });
  const page = await libraryPage(client, ctx);
  const only = process.env.ONLY?.split(',');
  const run = (k) => !only || only.includes(k);
  try {
    const s0 = await readUnit(client, ctx);
    step('before', { mode: s0.mode, allEqualBackup: hex(s0.data) === hex(bAll), currentEqualBackup: hex(s0.current) === hex(bCur) });
    if (hex(s0.data) !== hex(bAll) && run('guard')) { writeFileSync(`${OUT}.before_all.syx`, s0.all); throw new Error('the unit differs from the backup: saved, stopping'); }
    const sendAndRead = async (name, bytes, wantAll, wantCur) => {
      t.log.length = 0;
      const t0 = Date.now();
      const toast = await page.send(name, bytes);
      const seconds = (Date.now() - t0) / 1000;
      const sent = counts(t.log);
      const s = await readUnit(client, ctx);
      const progDiff = [];
      for (let i = 0; i < 128; i++) if (hex(s.data.slice(i * 254, (i + 1) * 254)) !== hex(wantAll.slice(i * 254, (i + 1) * 254))) progDiff.push(MS.slotLabel(0, i));
      const globalEqual = hex(s.data.slice(128 * 254)) === hex(wantAll.slice(128 * 254));
      step(name, { toast, seconds, sent, programsDiffer: progDiff, globalEqual, allEqual: hex(s.data) === hex(wantAll), editEqual: hex(s.current) === hex(wantCur), mode: s.mode });
      return s;
    };
    if (run('complete')) {
      // 1. the unit's complete dump (fullDump: 10, 0F) sent back whole through the page, read back
      const dump = completeDump(s0);
      writeFileSync(`${OUT}.complete.syx`, dump);
      await sendAndRead('complete dump sent back', dump, s0.data, s0.current);
    }
    if (run('rotate')) {
      // 2. eight programs rotated (A03-A06, H09-H12: synth and vocoder programs) and another edit buffer
      const edit = bAll.slice(9 * 254, 10 * 254); // A10
      const r = rotated(bAll, [2, 3, 4, 5, 120, 121, 122, 123], edit, ctx);
      writeFileSync(`${OUT}.rotated.syx`, r.bytes);
      await sendAndRead('rotated dump sent back', r.bytes, r.data, edit);
    }
    if (run('restore')) {
      // 3. the backup (current program + all data, as saved on 2026-12-01) sent back through the page
      await sendAndRead('backup sent back', join([backup.cur, backup.all]), bAll, bCur);
    }
  } finally {
    // the end state against every backup file
    const ask = async (bytes, want, timeout) => (await client.request(Uint8Array.from(bytes), { match: (_m, r) => fnOf(r) === want, timeout })).raw;
    const end = await readUnit(client, ctx);
    const glob = await ask(MS.msg.globalRequest(ctx), 0x51, 5000);
    const progs = await ask(MS.msg.allProgramsRequest(ctx), 0x4c, 40000);
    step('end state', {
      mode: end.mode,
      currentEqual: hex(end.current) === hex(bCur),
      allDataEqual: hex(end.all) === hex(backup.all),
      globalEqual: hex(glob) === hex(file('global.syx')[0]),
      programsEqual: hex(progs) === hex(file('programs.syx')[0]),
      modeEqual: end.mode === file('mode.syx')[0][5],
    });
      client.dispose();
    t.quit();
    out.ended = new Date().toISOString();
    writeFileSync(OUT, JSON.stringify(out, null, 1));
  }
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop());
if (isMain) {
  const args = process.argv.slice(2);
  const opt = (name, d) => { const i = args.indexOf(name); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
  const PORT = opt('--port', '2- MS2000');
  installFakeDom();
  const [how, ...rest] = args;
  const job = how === 'emu' ? runEmu(rest[0]) : how === 'live' ? runLive(rest[0], rest[1], PORT) : Promise.reject(new Error('usage: emu OUT.json | live BACKUP_DIR OUT.json'));
  job.then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
}

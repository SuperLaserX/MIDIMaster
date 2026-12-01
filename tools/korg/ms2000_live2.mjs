// Stage 2 checks on the unit with the editor's own code (js/devices/defs/korg-ms2000.js) driving a MIDI bridge
// (tools/korg/midi_bridge.py): a live edit refused after leaving LCD Edit and sent again, the global object
// written whole (51) and read back, a Branch Library program item sent back to its slot, the complete dump and
// its send-back. Ends with the unit as in the backup; prints a JSON log.
//
//   node tools/korg/ms2000_live2.mjs BACKUP_DIR OUT.json [--port "2- MS2000"] [--only a,b]
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { sysexMessages } from '../../js/core/midi/smf.js';
import { readParam } from '../../js/core/model/memmap.js';
import def, * as MS from '../../js/devices/defs/korg-ms2000.js';

const args = process.argv.slice(2);
const opt = (name, d) => { const i = args.indexOf(name); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
const PORT = opt('--port', '2- MS2000');
const ONLY = opt('--only', null)?.split(',');
const [BACKUP, OUT] = args;
const ctx = { deviceId: 0, channel: 0 };
const prog = def.objects.find((o) => o.key === 'program');
const gobj = def.objects.find((o) => o.key === 'global');
const fnOf = (m) => (m[0] === 0xf0 && m[1] === 0x42 && m[3] === 0x58 ? m[4] : -1);
const hex = (b) => Buffer.from(b).toString('hex');
const dump = (m) => MS.unpack(m.slice(5, -1));
const fromFile = (f) => sysexMessages(new Uint8Array(readFileSync(f)));

class Bridge {
  constructor(port) {
    this.p = spawn('python', ['-I', 'tools/korg/midi_bridge.py', port], { stdio: ['pipe', 'pipe', 'inherit'] });
    this.inbox = [];
    this.waiters = [];
    createInterface({ input: this.p.stdout }).on('line', (line) => {
      if (line.startsWith('recv ')) this.inbox.push(Uint8Array.from(Buffer.from(line.slice(5), 'hex')));
      else if (line === 'ready') this.ready = true;
      else if (line.startsWith('error')) this.error = line;
      for (const w of this.waiters.splice(0)) w();
    });
  }
  tick() { return new Promise((r) => { this.waiters.push(r); setTimeout(r, 50); }); }
  async start() { const t = Date.now(); while (!this.ready) { if (this.error || Date.now() - t > 10000) throw new Error(this.error || 'bridge did not start'); await this.tick(); } }
  send(list) { for (const m of list) this.p.stdin.write(`send ${hex(m)}\n`); }
  /** Send messages and collect SysEx replies until `done(replies)` or the timeout. */
  async exchange(list, done, timeout = 5000) {
    this.inbox = [];
    this.send(list);
    const t = Date.now();
    for (;;) {
      const sx = this.inbox.filter((m) => m[0] === 0xf0);
      if (done(sx) || Date.now() - t > timeout) return sx;
      await this.tick();
    }
  }
  async request(m, want, timeout = 20000) {
    const r = await this.exchange([m], (sx) => sx.some((x) => fnOf(x) === want), timeout);
    const got = r.find((x) => fnOf(x) === want);
    if (!got) throw new Error(`no ${want.toString(16)} reply to ${hex(m)}`);
    return got;
  }
  quit() { this.p.stdin.write('quit\n'); }
}

const log = { started: new Date().toISOString(), port: PORT, steps: [] };
const step = (name, data) => { log.steps.push({ name, ...data }); console.log(name, JSON.stringify(data).slice(0, 300)); };
const want = (n) => (sx) => sx.length >= n;
const fns = (sx) => sx.map(fnOf);

async function main() {
  const b = new Bridge(PORT);
  await b.start();
  const backupAll = dump(fromFile(`${BACKUP}/all.syx`)[0]);
  const backupCur = dump(fromFile(`${BACKUP}/current-program.syx`)[0]).slice(0, 254);
  const backupGlob = backupAll.slice(128 * 254);
  const run = (k) => !ONLY || ONLY.includes(k);
  try {
    // 0. the unit as in the backup
    const all0 = dump(await b.request(MS.msg.allDataRequest(ctx), 0x50, 30000));
    step('pre: all data equals the backup', { equal: hex(all0) === hex(backupAll) });
    if (hex(all0) !== hex(backupAll)) { writeFileSync(`${OUT}.pre_all.bin`, all0); throw new Error('the unit differs from the backup: saved, stopping'); }

    if (run('refused')) {
      // 1. a live edit, the panel leaves LCD Edit (4E 00 as the EXIT key does), the next edit is refused and sent again
      MS._test.unit.mode = null;
      MS._test.unit.recent.clear();
      MS._test.unit.api = { send: (out) => b.send(out.map((m) => Uint8Array.from(m))) };
      const cutoff = MS.PROGRAM.find((p) => p.key === 't1_15');
      let r = await b.exchange(prog.sendParam(cutoff, 77, null, ctx).map((m) => Uint8Array.from(m)), want(2));
      step('edit in LCD Edit', { replies: fns(r) });
      r = await b.exchange([Uint8Array.from(MS.msg.mode(ctx, 0))], want(1));
      step('panel exit (Program Play)', { replies: fns(r) });
      b.inbox = [];
      b.send(prog.sendParam(cutoff, 33, null, ctx).map((m) => Uint8Array.from(m)));
      const t = Date.now();
      const seen = [];
      while (Date.now() - t < 5000 && seen.filter((x) => fnOf(x) === 0x23).length < 2) {
        await b.tick();
        for (const m of b.inbox.splice(0)) { if (m[0] !== 0xf0) continue; seen.push(m); prog.receive(m, null, ctx); }
      }
      const cur = dump(await b.request(MS.msg.programRequest(ctx), 0x40)).slice(0, 254);
      step('refused edit sent again', { replies: fns(seen), cutoff: readParam(cur, cutoff), ok: fns(seen).join() === [0x24, 0x23, 0x23].join() && readParam(cur, cutoff) === 33 });
      MS._test.unit.api = null;
    }

    if (run('global')) {
      // 2. the global object: Send writes the whole global (51), read back; a changed setting, then the original
      const g0 = gobj.fromSyx([await b.request(MS.msg.globalRequest(ctx), 0x51)]);
      step('global read', { equalBackup: hex(g0) === hex(backupGlob) });
      let r = await b.exchange([Uint8Array.from(gobj.sendAll.build(g0, ctx))], want(1), 10000);
      let g1 = gobj.fromSyx([await b.request(MS.msg.globalRequest(ctx), 0x51)]);
      step('global sent unchanged', { replies: fns(r), equal: hex(g1) === hex(g0) });
      const g2 = Uint8Array.from(g0);
      const mode = MS.GLOBAL.find((p) => p.label === 'A.SwMode');
      g2[6] ^= 0x40;
      r = await b.exchange([Uint8Array.from(gobj.sendAll.build(g2, ctx))], want(1), 10000);
      g1 = gobj.fromSyx([await b.request(MS.msg.globalRequest(ctx), 0x51)]);
      step('global sent with A.SwMode changed', { replies: fns(r), equal: hex(g1) === hex(g2), swMode: readParam(g1, mode) });
      r = await b.exchange([Uint8Array.from(gobj.sendAll.build(g0, ctx))], want(1), 10000);
      g1 = gobj.fromSyx([await b.request(MS.msg.globalRequest(ctx), 0x51)]);
      step('global restored', { replies: fns(r), equalBackup: hex(g1) === hex(backupGlob) });
    }

    if (run('item')) {
      // 3. a Branch Library item (program H16 from the backup bank dump) sent back to its slot
      const items = def.libraryItems(fromFile(`${BACKUP}/programs.syx`), ctx).filter((x) => x.object === 'program');
      const h16 = items[127];
      const r = await b.exchange(h16.msgs, (sx) => sx.some((x) => fnOf(x) === 0x21 || fnOf(x) === 0x22), 10000);
      b.send(prog.slots.recall(0, 127, ctx).map((m) => Uint8Array.from(m)));
      await new Promise((res) => setTimeout(res, 400));
      const cur = dump(await b.request(MS.msg.programRequest(ctx), 0x40)).slice(0, 254);
      step('library item H16 sent back', { label: h16.label, name: h16.name, replies: fns(r), equal: hex(cur) === hex(h16.single) });
    }

    if (run('full')) {
      // 4. the complete dump (the definition's fullDump requests) and the send-back of its all data message
      const reqs = def.fullDump.map((s) => def.requests.find((q) => q.label === (s.request || s)));
      const replies = [];
      for (const q of reqs) replies.push(await b.request(Uint8Array.from(q.bytes(ctx)), q.label.startsWith('All') ? 0x50 : 0x40, 30000));
      const items = def.libraryItems(replies, ctx);
      const raw = { msgs: replies.filter((m) => fnOf(m) === 0x50) };
      step('complete dump', { messages: replies.map(fnOf), items: items.length, programs: items.filter((x) => x.object === 'program').length, global: items.some((x) => x.object === 'global'), equalBackup: hex(dump(raw.msgs[0])) === hex(backupAll) });
      const r = await b.exchange(raw.msgs, want(1), 30000);
      const all1 = dump(await b.request(MS.msg.allDataRequest(ctx), 0x50, 30000));
      step('all data sent back', { replies: fns(r), equalBackup: hex(all1) === hex(backupAll) });
    }
    if (run('arp')) {
      // 5. the arpeggiator with the editor's settings: the notes it plays come out of MIDI OUT
      MS._test.unit.mode = null;
      const set = async (key, v) => fns(await b.exchange(prog.sendParam(MS.PROGRAM.find((p) => p.key === key), v, null, ctx).map((m) => Uint8Array.from(m)), (sx) => sx.length >= 1, 3000));
      const settings = { c1c: 0, c1d: 1, c1f: 150, c23: 1, c20: 50, c22: 0, c1e: 1, c1b: 1 }; // Up, 2 Octave, 150, 1/16, 50%, Key Sync OFF, Latch, On
      const answers = {};
      for (const [k, v] of Object.entries(settings)) answers[k] = await set(k, v);
      b.inbox = [];
      // the unit's Clock is External (GLOBAL): MIDI clock at 120 (24 per quarter note) drives the arpeggiator
      let ticking = true;
      const clock = (async () => { b.send([Uint8Array.from([0xfa])]); while (ticking) { b.send([Uint8Array.from([0xf8])]); await new Promise((res) => setTimeout(res, 21)); } b.send([Uint8Array.from([0xfc])]); })();
      b.send([Uint8Array.from([0x90, 60, 100]), Uint8Array.from([0x90, 64, 100])]);
      await new Promise((res) => setTimeout(res, 150));
      b.send([Uint8Array.from([0x80, 60, 0]), Uint8Array.from([0x80, 64, 0])]);
      await new Promise((res) => setTimeout(res, 2500));
      ticking = false;
      await clock;
      const notes = b.inbox.filter((m) => (m[0] & 0xf0) === 0x90 && m[2] > 0).map((m) => m[1]);
      for (const k of ['c1e', 'c1b']) answers[`${k} off`] = await set(k, 0);
      await new Promise((res) => setTimeout(res, 300));
      b.inbox = [];
      await new Promise((res) => setTimeout(res, 800));
      const after = b.inbox.filter((m) => (m[0] & 0xf0) === 0x90 && m[2] > 0).length;
      step('arpeggiator', { answers, notes: notes.slice(0, 24), notesAfterOff: after });
    }
  } finally {
    // the end state: Program Play, A01 in the edit buffer, everything as in the backup
    b.send([Uint8Array.from(MS.msg.mode(ctx, 0)), Uint8Array.from([0xc0, 0])]);
    await new Promise((res) => setTimeout(res, 500));
    const cur = dump(await b.request(MS.msg.programRequest(ctx), 0x40)).slice(0, 254);
    const mode = await b.request(MS.msg.modeRequest(ctx), 0x42);
    const all = dump(await b.request(MS.msg.allDataRequest(ctx), 0x50, 30000));
    step('end state', { mode: mode[5], currentEqual: hex(cur) === hex(backupCur), allEqual: hex(all) === hex(backupAll) });
    b.quit();
    log.ended = new Date().toISOString();
    writeFileSync(OUT, JSON.stringify(log, null, 1));
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });

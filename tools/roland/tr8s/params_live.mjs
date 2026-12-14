// Live checks of the TR-8S parameter map (js/devices/defs/roland-tr-8s-mem.js, -params.js, -pattern.js) on the unit,
// with the editor's own functions over TR-8S CTRL through tools/system8/midi_bridge.py (python-rtmidi; it opens exactly
// the port named). Windows MIDI ports are exclusive: close any browser page that holds TR-8S CTRL first. Every command
// that changes the unit puts back what it changed (the kit's working memory from what it read first; nothing is
// written with WRITE). Log what you run in re/roland/tr8s/work/wtest.log.
//
//   node tools/roland/tr8s/params_live.mjs read KIT PATTERN        system, state, a kit, a pattern: block read = RQ1?
//   node tools/roland/tr8s/params_live.mjs tones KIT INST TONE...  set INST TONE (as the unit numbers them) on a kit's
//                                                                  instrument, show the tone parameters the unit sends
//                                                                  back against the map's defaults; put the kit back
//   node tools/roland/tr8s/params_live.mjs mfx KIT TYPE...         the same for MASTER FX types (0-20)
//   node tools/roland/tr8s/params_live.mjs instfx KIT INST TYPE... the same for INST FX types (0-16)
//   node tools/roland/tr8s/params_live.mjs seq                     start the sequencer (SEQ_START) for 2 s and stop it
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import * as S from '../../../js/devices/defs/roland-tr-8s-samples.js';
import * as M from '../../../js/devices/defs/roland-tr-8s-mem.js';
import * as P from '../../../js/devices/defs/roland-tr-8s-params.js';
import * as PT from '../../../js/devices/defs/roland-tr-8s-pattern.js';
import { STRUCTS } from '../../../js/devices/defs/roland-tr-8s-map.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const args = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function bridge() {
  const p = spawn('python', ['-I', path.join(ROOT, 'tools', 'system8', 'midi_bridge.py'), 'TR-8S CTRL'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const listeners = new Set();
  let ready;
  const readyP = new Promise((r) => { ready = r; });
  let buf = '';
  p.stdout.on('data', (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line.startsWith('READY')) ready(true);
      else if (line.startsWith('ERROR')) { console.error(line); ready(false); } else if (line) {
        const raw = Uint8Array.from(line.split(' ').map((x) => parseInt(x, 16)));
        for (const l of [...listeners]) l(raw);
      }
    }
  });
  const io = S.makeIo({
    send: (bytes) => p.stdin.write(Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ') + '\n'),
    on: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
  });
  io.close = () => { p.stdin.end(); };
  return { io, ready: readyP };
}

/** Send messages and collect what the unit sends back within `ms`. */
async function exchange(io, msgs, ms = 400) {
  const got = [];
  const off = io.on((raw) => got.push(raw));
  for (const m of msgs) io.send(m);
  await sleep(ms);
  off();
  return got;
}
const hex = (a) => Array.from(a, (b) => b.toString(16).padStart(2, '0')).join(' ');
const kp = P.kitParams();
const byKey = (k) => kp.find((p) => p.key === k);

async function main() {
  const cmd = args.shift();
  const { io, ready } = bridge();
  if (!(await ready)) process.exit(1);
  try {
    if (cmd === 'read') {
      const [kit, ptn] = [Number(args[0] ?? 128) - 1, Number(args[1] ?? 1) - 1];
      const [sb] = await M.readItems(io, M.SYS, 0, 1);
      const sr = await M.readArea(io, M.SYS, 0);
      console.log('system: block = RQ1', Buffer.compare(Buffer.from(sb), Buffer.from(sr)) === 0);
      const st = await M.readArea(io, M.STP, 0);
      console.log('state: kit', st[0] + 1, 'pattern', st[1] + 1, 'tempo', M.getField(st, 0x39, 'n4') / 10, 'playing', st[8]);
      const [kb] = await M.readItems(io, M.KIT, kit, 1);
      const kr = await M.readArea(io, M.KIT, kit);
      console.log(`kit ${kit + 1} "${String.fromCharCode(...kb.subarray(0, 16))}": block = RQ1`, Buffer.compare(Buffer.from(kb), Buffer.from(kr)) === 0);
      const [pb] = await M.readItems(io, M.PTN, ptn, 1);
      const pr = await M.readArea(io, M.PTN, ptn, { timeout: 3000 });
      console.log(`pattern ${ptn + 1} "${PT.patternName(pb)}": block = RQ1`, Buffer.compare(Buffer.from(pb), Buffer.from(pr)) === 0);
    } else if (cmd === 'tones' || cmd === 'mfx' || cmd === 'instfx') {
      const kit = Number(args.shift()) - 1;
      const inst = cmd === 'mfx' ? 0 : M.INSTRUMENTS.indexOf(String(args.shift()).toUpperCase());
      // the current kit lives in the unit's edit buffer (RQ1 reads it; block reads and writes reach only the kit's
      // memory; selecting another kit puts the buffer back into memory): read it by RQ1, keep its raw block too
      const st = await M.readArea(io, M.STP, 0);
      const current = st[0];
      const raw = await S.readBlock(io, S.CMD.readKits, [...S.n7(kit), ...S.n7(1)], S.KIT_SIZE);
      const before = kit === current ? await M.readArea(io, M.KIT, kit) : M.fromBinary(M.KIT, raw);
      const work = Uint8Array.from(before);
      for (const a of args) {
        const v = Number(a) - (cmd === 'tones' ? 1 : 0);
        let p;
        if (cmd === 'tones') p = byKey(`inst[${inst}].INST TONE`);
        else if (cmd === 'mfx') p = byKey('kitMfxCommon.Type');
        else p = byKey(`instFx[${inst}].Type`);
        M.setField(work, p.offset, p.nibbles ? `n${p.nibbles}` : 'b', v);
        const got = await exchange(io, M.dt1For(M.KIT, kit, work, p.offset, p.nibbles || 1));
        const replies = got.filter((r) => M.locate(r)?.area === M.KIT);
        for (const r of replies) M.applyDt1(work, M.KIT, r);
        // what the map expects there
        let names = [];
        let share = null;
        if (cmd === 'tones') {
          const k = P.toneKind(v);
          names = P.shareParams(k).map((x) => `${x.name}=${x.def}`);
          share = M.structAt(M.KIT, 'instShare', inst).offset;
          const vals = Array.from({ length: 24 }, (_, i) => M.getField(work, share + 2 * i, 'n2'));
          console.log(`tone ${a} ${M.toneLabel(v)} (${k.label} ${k.key}): ${replies.length} replies ${replies.map((r) => hex(r.slice(8, 12))).join(', ')}\n  unit: ${vals.join(',')}\n  map:  ${names.join(', ')}`);
        } else {
          const fx = cmd === 'mfx' ? M.structAt(M.KIT, 'kitMfxShare') : M.structAt(M.KIT, 'instFxShare', inst);
          const ctrl = cmd === 'mfx' ? work[fx.offset] : M.getField(work, fx.offset, 'n2');
          const first = cmd === 'mfx' ? fx.offset + 1 : fx.offset + 2;
          const vals = Array.from({ length: 24 }, (_, i) => M.getField(work, first + 2 * i, 'n2'));
          names = P.fxParams(cmd === 'mfx' ? 'mfx' : 'inst', v).map((x) => `${x.name}=${x.def}`);
          console.log(`${cmd} type ${v}: ${replies.length} replies ${replies.map((r) => hex(r.slice(8, 12))).join(', ')}\n  unit: Ctrl ${ctrl} | ${vals.join(',')}\n  map:  ${names.join(', ')}`);
        }
      }
      // put the kit back as it was read (nothing saved): its raw block while another kit is current, then the kit that
      // was current selected again (for the current kit this loads the restored memory into the edit buffer)
      const other = kit === 127 ? 126 : 127;
      if (kit === current) { io.send(S.dt1([0x01, 0, 0, 0], [other])); await sleep(400); }
      await S.writeBlock(io, S.CMD.writeKits, [...S.n7(kit), ...S.n7(1)], raw);
      if (kit === current) { io.send(S.dt1([0x01, 0, 0, 0], [current])); await sleep(400); }
      const after = await S.readBlock(io, S.CMD.readKits, [...S.n7(kit), ...S.n7(1)], S.KIT_SIZE);
      console.log(`kit ${kit + 1} put back:`, Buffer.compare(Buffer.from(after), Buffer.from(raw)) === 0 ? 'same as read' : 'DIFFERENT');
    } else if (cmd === 'seq') {
      io.send(S.dt1([0x01, 0, 0, 8], [1]));
      await sleep(2000);
      const st = await M.readArea(io, M.STP, 0);
      console.log('playing (SEQ_START read back):', st[8]);
      io.send(S.dt1([0x01, 0, 0, 8], [0]));
      await sleep(300);
      const st2 = await M.readArea(io, M.STP, 0);
      console.log('after stop:', st2[8]);
    } else console.log('commands: read, tones, mfx, instfx, seq');
  } finally { io.close(); }
}

main().catch((e) => { console.error('\nERROR', e.message); process.exit(1); });

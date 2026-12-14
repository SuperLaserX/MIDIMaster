// Live checks of the TR-8S sample code (js/devices/defs/roland-tr-8s-samples.js) on the unit, with the editor's own
// functions over TR-8S CTRL through tools/system8/midi_bridge.py (python-rtmidi; it opens exactly the port named).
// Windows MIDI ports are exclusive: close any browser page that holds TR-8S CTRL first.
//
//   node tools/roland/tr8s/live.mjs slots                     the user samples (number, name, category, length, memory)
//   node tools/roland/tr8s/live.mjs plan FILE... [--keep96] [--notrim] [--mono] [--normalize]
//                                                             the import plan only (nothing written)
//   node tools/roland/tr8s/live.mjs import FILE... [options]  import over USB (72 audio, 70 record, 60 header)
//   node tools/roland/tr8s/live.mjs wav TONE OUT.wav           read one sample's audio (73) as WAV (TONE as the unit shows it)
//   node tools/roland/tr8s/live.mjs delete TONE...            clear the samples' records and headers (TONE as shown)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import * as S from '../../../js/devices/defs/roland-tr-8s-samples.js';
import { parseWav, parseAiff } from '../../../js/core/wav.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const args = process.argv.slice(2);
const flag = (f) => { const i = args.indexOf(f); if (i >= 0) { args.splice(i, 1); return true; } return false; };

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
  io.progress = () => {};
  io.close = () => { p.stdin.end(); };
  return { io, ready: readyP };
}

function decode(file) {
  const buf = fs.readFileSync(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return /\.aiff?$/i.test(file) ? parseAiff(ab) : parseWav(ab);
}

const mib = (n) => (n / 1048576).toFixed(2);
function printSlots(slots) {
  for (const s of slots.filter((x) => x.used)) {
    const r = s.record;
    console.log(`${S.toneLabel(s.tone)} ${s.header.name.padEnd(16)} ${S.CATEGORIES[s.header.category]?.padEnd(7)} ${S.seconds(r).toFixed(2).padStart(6)} s ${r.rate} ${r.channels === 2 ? 'st' : 'mo'} ${S.blocksOf(S.audioBytes(r)) * 128} K @${r.address.toString(16)}`);
  }
  const m = S.memoryMap(slots);
  console.log(`${m.count} samples; ${mib(m.taken)} of ${mib(m.total)} MiB taken (audio ${mib(m.audio)}, rounding ${mib(m.rounding)}); free ${mib(m.free)} MiB (holes ${mib(m.holes)}, end ${mib(m.tail)})`);
}

async function main() {
  const cmd = args.shift();
  const opts = { halfRate: !flag('--keep96'), trim: !flag('--notrim'), mono: flag('--mono'), normalize: flag('--normalize') };
  const { io, ready } = bridge();
  if (!(await ready)) process.exit(1);
  try {
    if (cmd === 'slots') printSlots(await S.readUserSlots(io));
    else if (cmd === 'plan' || cmd === 'import') {
      const slots = await S.readUserSlots(io);
      const files = args.map((f) => ({ name: path.basename(f), decoded: decode(f) }));
      const plan = S.planImport(files, slots, opts);
      for (const r of plan.rows) {
        console.log(`${r.file.padEnd(28)} -> ${r.problem ? `NOT: ${r.problem}` : `${S.toneLabel(r.tone)} "${r.name}" ${S.CATEGORIES[r.category]} ${r.conv.rate} ${r.conv.channels.length === 2 ? 'st' : 'mo'} ${(r.conv.frames / r.conv.rate).toFixed(2)} s ${r.blocks * 128} K @${r.address.toString(16)} ${r.conv.steps.join(', ')}`}`);
      }
      if (cmd === 'import') {
        const t0 = Date.now();
        const res = await S.importRows(io, plan, slots);
        console.log(`\nimported ${res.length} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
        const after = await S.readUserSlots(io);
        for (const x of res) {
          const s = after.find((y) => y.tone === x.row.tone);
          const audio = await S.readAudio(io, s.record);
          const same = Buffer.compare(Buffer.from(audio), Buffer.from(S.pcmBytes(x.row.conv))) === 0;
          console.log(`${S.toneLabel(s.tone)} ${s.header.name}: header ${s.header.name === x.row.name ? 'ok' : 'DIFFERENT'}, record ${s.record.size === x.record.size ? 'ok' : 'DIFFERENT'}, audio ${same ? 'same' : 'DIFFERENT'}`);
        }
      }
    } else if (cmd === 'wav') {
      const t = Number(args[0]) - 1;
      const slots = await S.readUserSlots(io);
      const s = slots.find((x) => x.tone === t);
      if (!s?.used) throw new Error(`no sample at ${args[0]}`);
      const audio = await S.readAudio(io, s.record);
      fs.writeFileSync(args[1], S.wavBytes(s.record, audio));
      console.log(`${s.header.name}: ${audio.length} bytes`);
    } else if (cmd === 'delete') {
      await S.deleteTones(io, args.map((x) => Number(x) - 1));
      console.log('cleared', args.join(' '));
    } else if (cmd === 'assign') { // assign KIT INST=TONE ... (KIT and TONE as the unit shows them, INST BD ... RC)
      const kit = Number(args[0]) - 1;
      const pairs = args.slice(1).map((x) => { const [i, t] = x.split('='); return { inst: S.INSTRUMENTS.indexOf(i.toUpperCase()), tone: Number(t) - 1 }; });
      const k = await S.assignTones(io, kit, pairs);
      console.log(`kit ${S.kitLabel(k.index)} ${k.name}: ${k.tones.map((t, i) => `${S.INSTRUMENTS[i]} ${t + 1}`).join(', ')}`);
    } else if (cmd === 'kitput') { // kitput KIT KITS.bin: write kit KIT back from a binary backup (50) and save it (02)
      const kit = Number(args[0]) - 1;
      const all = fs.readFileSync(args[1]);
      const bytes = Uint8Array.from(all.subarray(kit * S.KIT_SIZE, (kit + 1) * S.KIT_SIZE));
      await S.writeBlock(io, S.CMD.writeKits, [...S.n7(kit), ...S.n7(1)], bytes);
      io.send(S.writeKitMessage(kit));
      const back = await S.readBlock(io, S.CMD.readKits, [...S.n7(kit), ...S.n7(1)], S.KIT_SIZE, { timeout: 10000 });
      console.log(`kit ${S.kitLabel(kit)} ${Buffer.compare(Buffer.from(back), Buffer.from(bytes)) === 0 ? 'same as the file' : 'DIFFERENT'}`);
    } else console.log('commands: slots, plan, import, wav, delete, assign, kitput');
  } finally { io.close(); }
}

main().catch((e) => { console.error('\nERROR', e.message); process.exit(1); });

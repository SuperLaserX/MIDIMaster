// The Six-Trak's own OS (v1.1 ROM) or the MAX's (MAX 5) run on tools/sequential/sixtrak_board.mjs against the
// editor's messages.
// usage: node tools/sequential/check_sixtrak.mjs ROM [OUT.json] [--max]
//   1. boot from reset; 2. every program the editor writes (F0 01 05 pp ...) lands in slot pp (0x4480 + 16 * pp) as the
//   editor's 16 bytes; 3. the editor's request (F0 01 00 pp F7) is answered with the editor's program message;
//   4. the acknowledge F0 01 7F F7.
import { readFileSync, writeFileSync } from 'node:fs';
import { SixTrak, Max } from './sixtrak_board.mjs';
import { programFrame, requestFrame, decodeProgram, PARAMS, initProgram, PROGRAM_SIZE, liveMessage, setField, getField, MODELS, trakDefinition, WIDTHS } from '../../js/devices/defs/sequential-six-trak.js';

const rom = readFileSync(process.argv[2]);
const isMax = process.argv.includes('--max');
const model = isMax ? MODELS.max : MODELS.sixtrak;
const b = isMax ? new Max(rom) : new SixTrak(rom);
const slotAddr = (pp) => (isMax ? 0x4480 + 16 * (pp - 80) : 0x4480 + 16 * pp);
const res = { boot: {}, stores: [], requests: [], ack: null };
for (let k = 0; k < 400 && b.cr !== 0x95 && b.cr !== 0xb5; k++) b.run(1_000_000);
b.settle({ quiet: 400000 });
res.boot = { cycles: b.cpu.cycles, pc: b.cpu.pc.toString(16), sentAtBoot: b.takeSent(), unknown: Object.fromEntries([...b.unknown].slice(0, 20)) };
console.log('boot', res.boot.pc, 'sent', res.boot.sentAtBoot.length, 'unknown', JSON.stringify(res.boot.unknown));

let seed = 7;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const progs = [initProgram()];
for (let k = 0; k < 9; k++) { const d = new Uint8Array(PROGRAM_SIZE); for (const p of PARAMS) p.set(d, Math.floor(rnd() * ((p.max ?? 1) + 1))); progs.push(d); }
const slots = isMax ? [80, 81, 85, 90, 95, 98, 99, 88, 83, 91] : [0, 1, 42, 63, 77, 98, 99, 10, 50, 5];
progs.forEach((d, k) => {
  const pp = slots[k];
  b.send(programFrame(d, pp, model.product));
  b.settle({ quiet: 200000 });
  const got = b.ramAt(slotAddr(pp), 16);
  const ok = Buffer.compare(Buffer.from(got), Buffer.from(d)) === 0;
  res.stores.push({ pp, ok, editor: Buffer.from(d).toString('hex'), unit: Buffer.from(got).toString('hex'), sent: b.takeSent() });
});
console.log('stores', res.stores.map((s) => `${s.pp}:${s.ok}`).join(' '));
for (const [k, pp] of slots.entries()) {
  b.send(requestFrame(pp));
  b.settle({ quiet: 300000 });
  const sent = b.takeSent();
  const want = programFrame(progs[k], pp, model.product);
  const ok = sent.length === want.length && sent.every((x, i) => x === want[i]);
  res.requests.push({ pp, ok, sent: Buffer.from(sent).toString('hex'), want: Buffer.from(want).toString('hex') });
}
console.log('requests', res.requests.map((s) => `${s.pp}:${s.ok}`).join(' '));
b.send([0xf0, 0x01, 0x7f, 0xf7]);
b.settle({ quiet: 200000 });
res.ack = b.takeSent();
// the MAX: a ROM preset is answered from ROM (0x2BAA + 16 * pp) and a write to it is ignored
if (isMax) {
  res.rom = [];
  for (const pp of [0, 1, 40, 79]) {
    const romBytes = Array.from(rom.subarray(0x2baa + 16 * pp, 0x2baa + 16 * pp + 16));
    b.send(programFrame(new Uint8Array(16).fill(0x55), pp, model.product)); b.settle({ quiet: 200000 }); b.takeSent();
    b.send(requestFrame(pp)); b.settle({ quiet: 300000 });
    const sent = b.takeSent();
    const ok = sent.length === 37 && decodeProgram(sent).data.every((x, i) => x === romBytes[i]);
    res.rom.push({ pp, ok });
  }
  console.log('ROM presets read back unchanged after a write', res.rom.map((r) => `${r.pp}:${r.ok}`).join(' '));
}
// 5. CCs: ignored before the enable; after F0 01 7E F7 every parameter's CC (top and bottom value) lands in the edit
// buffer 0x4200 (voice 1) where the editor's program format puts it
const edit = () => Uint8Array.from(b.ramAt(0x4200, 27));
const toProgram = (e) => { const d = new Uint8Array(PROGRAM_SIZE); e.forEach((v, f) => setField(d, f, v)); return d; };
b.send([0xb0, 21, 3]); b.settle({ quiet: 100000 });
// the Six-Trak ignores CCs until F0 01 7E F7 (or CONTROL RECORD + 4); the MAX (no panel) takes them at once
res.ccBeforeEnable = (getField(toProgram(edit()), 12) === 3) === isMax;
b.send([0xf0, 0x01, 0x7e, 0xf7]); b.settle({ quiet: 100000 });
res.cc = [];
for (const p of PARAMS) {
  for (const v of [p.max ?? 1, 0]) {
    b.send([].concat(liveMessage(p, v, { channel: 0 }, 1e12 + p.number * 2 + (v ? 0 : 1))).flat().slice(-3)); // the CC (the enable was sent above)
    b.settle({ quiet: 100000 });
    const got = p.get(toProgram(edit()));
    res.cc.push({ n: p.number, cc: p.cc, v, got, ok: got === v });
  }
}
b.takeSent();
// 6. the voices page: the editor's own messages put the unit in Multi mode on a basic channel, and each voice's
// program change loads that program into that voice only (its edit buffer 0x4200 + 0x20 * voice)
{
  const vo = trakDefinition(model).objects[1];
  const P = (k) => vo.params.find((p) => p.key === k);
  const d = vo.init();
  const send = (p, v) => { p.set ? p.set(d, v) : (d[p.offset] = v); const out = vo.sendParam(p, p.get ? p.get(d) : d[p.offset], d, { channel: 0 }); if (out) b.send([].concat(out).flat()); b.settle({ quiet: 150000 }); };
  send(P('base'), 2);
  send(P('mode'), 4);
  const want = slots.slice(0, 6);
  want.forEach((pp, i) => send(P(`prog${i}`), pp));
  res.voices = want.map((pp, i) => {
    const e = b.ramAt(0x4200 + 0x20 * i, 27);
    const prog = progs[slots.indexOf(pp)];
    const ok = WIDTHS.every((_, f) => e[f] === getField(prog, f));
    return { voice: i + 1, pp, ok };
  });
  b.takeSent();
  console.log('voices (Multi mode, base channel 3, a program each)', res.voices.map((v) => `${v.voice}:${v.ok}`).join(' '));
}
console.log(isMax ? 'CC before enable taken' : 'CC before enable ignored', res.ccBeforeEnable, '| CCs', res.cc.filter((c) => c.ok).length, '/', res.cc.length, res.cc.filter((c) => !c.ok).slice(0, 6));
console.log('ack', Buffer.from(res.ack).toString('hex'));
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify(res, null, 1));
process.exit(res.stores.every((s) => s.ok) && res.requests.every((s) => s.ok) && res.ccBeforeEnable && res.cc.every((c) => c.ok) && (!res.rom || res.rom.every((r) => r.ok)) && res.voices.every((v) => v.ok) ? 0 : 1);

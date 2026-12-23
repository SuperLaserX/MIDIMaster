// The MU5 editor against the unit's own operating system (V1.00) in an interpreter (skipped without it). Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mu5Checks, differ } from './helpers/yamaha-mu5.js';
import * as M from '../js/devices/defs/yamaha-mu5-common.js';
import def from '../js/devices/defs/yamaha-mu5.js';

const E = await import('../tools/yamaha/mu5_emu.mjs').catch(() => null);
const opt = { skip: E?.haveRom() ? false : 'the MU5 image is not here (re/yamaha/mu/img)' };
let started = null;

function begin() {
  const m = new E.Mu5();
  if (started) m.back(started); else { m.reset(); m.ms(5000); started = m.keep(); }
  /** Send at MIDI speed, with the editor's pause; the answers to a request. */
  const send = (b) => {
    m.midiOut = [];
    m.midiIn.push(...b);
    m.ms(b.length * 0.32 + def.minGap);
    if (!M.parse(b)?.request) return [];
    const done = () => m.midiOut.filter((x) => x < 0xf8);
    for (let t = 0; t < 1000 && done().at(-1) !== 0xf7; t += 5) m.ms(5);
    m.ms(def.gapAfter(b) - 40);
    const out = [];
    for (const x of done()) { if (x === 0xf0) out.push([]); out.at(-1)?.push(x); }
    return out;
  };
  return { m, k: mu5Checks({ send }) };
}

test('MU5: start values, live changes and the complete dump', opt, async () => {
  const { k } = begin();
  await k.start();
  await k.live(process.env.MU_ALL ? Array.from({ length: 16 }, (_, p) => p) : [0, 9, 15]);
  await k.banks();
  k.dump();
});

test('MU5: Send all', opt, async () => {
  const { k } = begin();
  await k.sendAll();
  await k.sendAll();
});

test('MU5: every voice and kit has the name the display shows', opt, () => {
  const { m, k } = begin(), d = M.partsInit(), of = (label) => M.PARAMS.find((p) => p.part === 0 && p.label === label);
  for (const bank of [0, M.DRUM_BANK]) {
    d[0] = bank; d[1] = 0;
    k.all(M.sendParam(of('Bank'), bank, d, {}));
    const bankText = of('Voice').dynamic(d).options;
    for (const [pgm, text] of bankText) {
      d[1] = pgm;
      k.all(M.sendParam(of('Voice'), pgm, d, {}));
      m.ms(150);
      assert.equal(m.text(8)[0].trim(), text.slice(4), `bank ${bank} program ${pgm}`);
    }
  }
});

test('MU5: the simulator answers and follows controllers as the unit does', opt, async () => {
  const { k, m } = begin(), sim = def.simulate();
  const both = (b) => { sim.handle(Uint8Array.from(b)); k.all([b]); m.ms(30); };
  for (const b of [[0xb0, 7, 9], [0xb1, 10, 20], [0xb2, 126, 1], [0xb3, 0, 127], [0xc3, 8], [0xb4, 101, 0], [0xb4, 100, 0], [0xb4, 6, 12], [0xb5, 101, 0], [0xb5, 100, 2], [0xb5, 6, 50], [0xc9, 25]]) both(b);
  for (let at = 0; at < M.PART_SIZE; at++) for (const v of [0, 1, 0x30, 0x45, 0x7f]) both(M.message({}, [2, 7 + (at % 3), at], [v]));
  for (const at of [0, 3, 4, 5, 6]) for (const v of [0, 0x7f]) both(M.message({}, [0, 0, at], at ? [v] : [v & 15, 5]));
  assert.equal(differ(await k.load('parts'), sim.mem.parts), '');
  assert.equal(differ(await k.load('system'), sim.mem.system), '');
  both([0xf0, 0x7e, 0x7f, 9, 1, 0xf7]);
  assert.equal(differ(await k.load('parts'), sim.mem.parts), '', 'GM System On');
  both(M.message({}, [0, 0, 0x7f], [0]));
  assert.equal(differ(await k.load('system'), sim.mem.system), '', 'all parameters reset');
});

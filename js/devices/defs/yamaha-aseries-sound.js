// Yamaha A3000, A4000, A5000: new samples, banks and programs, and their waves as WAV files. No DOM. docs/devices/yamaha-a3000.md, yamaha-a4000.md.
//
// A wave (WD) is 16-bit words after a head of 73 bytes, with four words more than its sample plays: the loop goes on in them. A sample (SP)
// names one wave, or two for left and right. The WAV file holds the words without those four, with the rate and the loop of the sample. The
// JSON file beside it holds the rest, so that the unit's own bytes come back.
import { make as wire } from './yamaha-aseries-wire.js';
import { make as params } from './yamaha-aseries-params.js';
import { writeWav, parseWav } from '../../core/wav.js';
import { toB64, fromB64, checkOf } from '../../core/sample/keep.js';
import { each } from './yamaha-aseries-models.js';

export const make = each((M) => {
const W = wire(M);
const { pitchOf, isStereo } = params(M);
const { u16, p16, u32, p32 } = W;
const TAIL = 4, RATES = [48000, 44100, 32000, 22050, 11025, 5512], MAX_RATE = 48000;

// ---- new objects ------------------------------------------------------------------------------------------------------
const fill = (d, s) => { for (const x of s.split(' ')) { const [a, v] = x.split(':'); let at = parseInt(a, 16); for (let i = 0; i < v.length; i += 2) d[at++] = parseInt(v.slice(i, i + 2), 16); } return d; };
const CTL = '70:4a040120 74:47050120 78:490b01e0 7c:480c01e0';
const SOUND = `9c:02 9e:3c3c aa:7f00 ac:4801 ae:2328 d2:7f04 d5:7f dc:3f de:7f e2:7f e5:7f7f7f ea:1a400a ee:7f7f7f f9:7f7f7f 103:0c 104:7f7f7e087f7f 10e:0127 111:01 115:017f 118:7f 11a:c1e01e3a2000 120:3e20e1c6 ${CTL}${M.later ? ` ${CTL.replace(/\b(7[048c]):/g, (_t, a) => `${(parseInt(a, 16) + 0xbc).toString(16)}:`)} 146:017f007f 14b:5a5a` : ''}`;
/** A sample without a wave: everything open, played from start to end. */
function newSample(name = 'New sample', { rate = 44100, key = 60 } = {}) {
  const d = fill(new Uint8Array(W.SIZE.SP), SOUND); d[0] = W.SP; d[1] = 0x40; W.setName(d, name); d[0x98] = 2; p16(d, 0xa0, rate); p16(d, 0xa2, rate); d[0x9e] = d[0x9f] = key; for (const s of [0, 1]) p16(d, 0xa6 + 2 * s, pitchOf(rate, key, 0)); return d;
}
function newBank(name = 'New bank') {
  const s = newSample(name), d = new Uint8Array(W.SIZE.SB + 8 * W.SIZE.MEMBER); d.set(s.subarray(0, 0x12)); d[0] = W.SB; d.set(s.subarray(0x70), 0x40); d.fill(0, 0xf4, 0xfc); d.fill(0, M.flags, W.SIZE.SB); return d;
}
function newProgram(no = '001', name = `Pgm ${no}`) {
  const d = W.sizedProgram(fill(new Uint8Array(W.SIZE.PG + 8 * W.SIZE.LINK), '49:05 4a:ffff 4f:0140004000 53:7f 57:fe 59:5a5a27 5c:78ff 60:017f7f 88:017f7f b0:017f7f d8:5b080120 dc:5d1a0120 e0:5e2c0120' + (M.later ? ` e8:017f7f 110:017f7f 138:017f7f 160:5b0801205d1a01205e2c0120 170:ffff 175:014000400001400040${'40'.repeat(16)}04` : '')), 0);
  d[0] = W.PG; d[1] = 0x40; W.setName(d, no); W.putText(d, 0x40, name, 8); return d;
}

/** The unit's settings as it starts with them. */
const newSystem = () => { if (M.later) return newerSystem(); return fill(new Uint8Array(W.SIZE.SY), FIRST_SYSTEM); };
/** The A3000's, all that its settings file holds: also what a new sample and a new program start with, and its device number. */
const FIRST_SYSTEM = '0:ff 9:ffffffffffffff 16:42 1b:4a474948 25:3c3e404143457f7f7f7f7f7f020e40001a400a2d400a34400affff0600ffffffffffff00ffffffffffffff0123a32406cf0436123415cbd13934693124078c123e01239a18402501230100013601200124012401230123036403642135031460120123124312431243123012341234342012501230013401230123012312401250123412341230124515801580158015801a501a501a501a500123 d2:01010101 d8:0101 dd:01 e0:010001 110:017f7f 138:017f7f 160:017f7f 188:01010100010100140701007f3c00ff01010064642ee004 1a1:24 1aa:ffffffffffff 1bf:11ffffffffffffffff4a04012047050120490b01e0480c01e0 1f4:02003c3cac44ac44 1fe:15bf15bf7f0030002328 22a:7f04007f 234:3f0064 23a:7f 23d:7f7f7f 242:1a400a007f7f7f 251:7f7f7f 25b:0c7f7f7e087f7f 266:01270001 26d:017f007f00c1e01e3a20003e20e1c6 27f:80 283:80017f7f 2ac:017f7f 2d4:017f7f 2fc:5b0801205d1a01205e2c0120 315:05ffff 31b:014000407f 323:fe005a5a2778ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';

/** The same for the A4000 and A5000, all that their settings file holds: the rest is what a new sample and a new program start with. */
const NEW_SYSTEM = '0:ff 9:ffffffffffffff 16:42 1b:4a474948 25:3c3e404143457f7f7f7f7f7f020e40001a400a2d400a34400a00010102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20 1c9:0802020202020006ffffff 1d8:ffffffff00ffffff0123a32406cf04361234346940250123342012503124078c123e01239a180345201420140123012401240123012304890489012301360456012001000314601247894789230123060123012303640364213505360536142302340234124301231243123012300134124312341234012315cbe139013401230789013401340145013601360147012312451250123412341230013901391240012402670265026515801580158015801a501a501a501a50124012401230124312341023c325a021169b 2e2:0101010100000101 2ed:01 2f2:01 2f6:020202000001 320:017f7f 348:017f7f 370:017f7f 398:01010100010100140701007f3c00ff01010064642ee00400002400002020202020202000202020202020202020202020202020 3d0:ffffffff 3e3:1100ffffffffffffff4a04012047050120490b01e0480c01e0 418:02003c3cac44ac44000015bf15bf7f0030002328 44e:7f04007f 458:3f0064 45e:7f00007f7f7f00001a400a007f7f7f 475:7f7f7f 47f:0c7f7f7e087f7f 48a:01270001 491:017f007f00c1e01e3a20003e20e1c6 4a3:80 4a7:804a04012047050120490b01e0480c01e0 4c2:017f007f005a5a 4cc:017f7f 4f4:017f7f 51c:017f7f 544:5b0801205d1a01205e2c0120 554:017f7f 57c:017f7f 5a4:017f7f 5cc:5b0801205d1a01205e2c0120 5dc:ffff 5e1:0140004000014000404040404040404040404040404040404004 60d:05ffff 613:014000407f 61b:fe005a5a2778ffffffffffffffffffffff01 652:ffffffffffffffffffff';
function newerSystem() {
  return fill(new Uint8Array(W.SIZE.SY), NEW_SYSTEM).fill(255, 0x65c);
}
/** A sample, bank or program of the A3000 as the A4000 and A5000 make it when they load its disk; others as they are. */
function upgrade(d) {
  const old = { [W.SP]: 0x12c, [W.SB]: 0x114, [W.PG]: 0xe8 }[d[0]]; if (!M.later || !old) return d; const D = W.SIZE;
  if (d[0] === W.PG) {
    if (d.length !== old + D.LINK * Math.max(8, u16(d, 0x5e))) return d; const n = u16(d, 0x5e), o = W.sizedProgram(newProgram(), 0), out = new Uint8Array(D.PG + d.length - old); out.set(o.subarray(0, D.PG)); out.set(d.subarray(0, old)); out.set(d.subarray(old), D.PG); out.set(d.subarray(0xd8, 0xe8), 0x160);
    for (const a of [0x60, 0x88, 0xb0]) out[a + 6] = d[a + 7]; out.set(d.subarray(0x4f, 0x53), 0x175); out.set(d.subarray(0x4e, 0x53), 0x179);
    for (let i = 0; i < Math.max(8, n); i++) { const a = W.linkAt(i), x = out[a + 0x23] >> 6; for (const [to, from] of [[0x1d, 0x2d], [0x28, 0x30], [0x2f, 0x2e], [0x32, 0x31]]) out[a + to] = i < n ? out[a + from] : 0; out[a + 0x19] = out[a + 0x1b] = i >= n || x > 1 ? 0 : x ? 5 : 0xfb; } return out;
  }
  const bank = d[0] === W.SB, off = bank ? 0x30 : 0; if (d.length !== (bank ? old + D.MEMBER * Math.max(8, d[0x10c]) : old)) return d;
  const o = new Uint8Array(bank ? D.SB + d.length - old : D.SP), at = (a) => a - off; o.set(d.subarray(0, bank ? 0xfc : old));
  o.set(o.subarray(at(0x70), at(0x88)), at(0x12c)); o.set(o.subarray(at(0x115), at(0x119)), at(0x146)); o[at(0x14a)] = o[at(0x99)] & 1; o[at(0x144)] = o[at(0x145)] = o[at(0x99)] & 8 ? 5 : 0; o[at(0x14b)] = o[at(0x14c)] = 0x5a;
  if (bank) { o.set(d.subarray(0xfc, 0x10c), M.flags); if (o[M.flags + 6] & 0x20) o[M.flags + 6] |= 0xc0; o[M.count] = d[0x10c]; o.set(d.subarray(old), D.SB); } return o;
}

// ---- waves --------------------------------------------------------------------------------------------------------------
const wordsIn = (wd) => u32(wd, 0x14);
/** The words of a wave without the four behind it. */
const wordsOf = (wd) => { const n = Math.max(0, wordsIn(wd) - TAIL), o = new Int16Array(n); for (let i = 0, p = W.SIZE.WD; i < n; i++, p += 2) o[i] = (wd[p] << 8) | wd[p + 1]; return o; };
function newWave(name, words, loopStart = null, tail = null) {
  const n = words.length, d = new Uint8Array(W.SIZE.WD + 2 * (n + TAIL)); d[0] = W.WD; d[1] = 0x40; W.setName(d, name); p32(d, 0x14, n + TAIL);
  const put = (i, v) => { d[W.SIZE.WD + 2 * i] = (v >> 8) & 255; d[W.SIZE.WD + 2 * i + 1] = v & 255; }; words.forEach((v, i) => put(i, v)); for (let i = 0; i < TAIL; i++) put(n + i, tail ? tail[i] ?? 0 : loopStart === null ? 0 : words[loopStart + i] ?? 0); return d;
}
const waveNames = (sp) => [W.text(sp, 0x40), W.text(sp, 0x50)].filter(Boolean);
/** Which side a wave is for a sample: 0 left or alone, 1 right, -1 neither. */
const sideOf = (sp, wave) => waveNames(sp).indexOf(wave);
/** Left and right of one sample: 14 letters and -L, -R. */
const sideNames = (name) => ['-L', '-R'].map((x) => W.clean(name).slice(0, 14).padEnd(14) + x);

/** A new sample from sound: channels of 16-bit words (one or two of one length). -> { sample, waves }. loop: { start, end } both played. */
function soundToSample(name, channels, rate, loop = null, key = 60) {
  const n = channels[0].length, two = channels.length > 1; if (n < 2) throw new Error('The sound is too short.');
  const sample = newSample(name, { rate, key }), names = two ? sideNames(name) : [W.clean(name).slice(0, 16).trimEnd()], a = loop ? Math.max(0, Math.min(loop.start, n - 2)) : 0, z = loop ? Math.max(a + 1, Math.min(loop.end + 1, n)) : n;
  sample[0x98] = two ? 0 : 2; sample[0xad] = loop ? 1 : 0; names.forEach((x, c) => { W.putText(sample, 0x40 + 16 * c, x); p32(sample, 0xb8 + 4 * c, n); p32(sample, 0xc0 + 4 * c, a); p32(sample, 0xc8 + 4 * c, z - a); });
  p32(sample, 0x124, n); p32(sample, 0x128, z); return { sample, waves: channels.map((w, c) => newWave(names[c], w, loop && z === n ? a : null)) };
}
/** The loop a WAV file gets: the last word played, as WAV files count. */
function loopOf(sp, words) {
  const mode = sp[0xad], a = u32(sp, 0xc0), n = u32(sp, 0xc8); return (mode === 1 || mode === 2) && n > 1 && a + n <= words ? { start: a, end: a + n - 1, alternate: false } : null;
}
const lengthsMatch = (waves) => waves.every((w) => wordsIn(w) === wordsIn(waves[0]));
/** A sample with its waves -> { wav, side }: the WAV file and the JSON file beside it. */
function sampleToWav(sp, waves, file) {
  const ch = waves.map(wordsOf); if (!ch.length || !ch[0].length) throw new Error(`The wave of "${W.nameOf(sp)}" is empty.`);
  const n = Math.max(...ch.map((c) => c.length)), all = ch.map((c) => { if (c.length === n) return c; const o = new Int16Array(n); o.set(c); return o; }), rate = u16(sp, 0xa0) || 44100;
  const side = { unit: M.id, file, rate, sample: toB64(sp), waves: waves.map((w, i) => ({ head: toB64(w.subarray(0, W.SIZE.WD)), rest: toB64(w.subarray(W.SIZE.WD + 2 * ch[i].length)), words: ch[i].length, check: checkOf(ch[i]) })) };
  return { wav: new Uint8Array(writeWav(all, rate, loopOf(sp, n))), side: new TextEncoder().encode(JSON.stringify(side, null, 1)) };
}
const SIDES = M.later ? ['yamaha-a4000', 'yamaha-a5000', 'yamaha-a3000'] : [M.id]; // (samples of the A3000 are taken over)
function readSide(bytes) { try { const s = JSON.parse(new TextDecoder().decode(bytes)); return SIDES.includes(s?.unit) && s.sample && Array.isArray(s.waves) ? s : null; } catch { return null; } }
const bufferOf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), int16 = (x) => Int16Array.from(x, (v) => Math.max(-32768, Math.min(32767, Math.round(v * 32768))));
/** The unit's own bytes again from a WAV file and its JSON file; null when the sound is not the same any more. */
function wavToSample(bytes, side) {
  let w; try { w = parseWav(bufferOf(bytes)); } catch { return null; } if (w.channels.length !== side.waves.length || w.sampleRate !== side.rate) return null;
  const waves = []; for (const [i, s] of side.waves.entries()) { const v = int16(w.channels[i]).slice(0, s.words); if (v.length !== s.words || checkOf(v) !== s.check) return null; const head = fromB64(s.head), rest = fromB64(s.rest), d = new Uint8Array(head.length + 2 * v.length + rest.length); d.set(head); v.forEach((x, k) => { d[head.length + 2 * k] = (x >> 8) & 255; d[head.length + 2 * k + 1] = x & 255; }); d.set(rest, head.length + 2 * v.length); waves.push(d); }
  const sample = upgrade(fromB64(side.sample)); return sample.length === W.SIZE.SP ? { sample, waves } : null;
}

return { upgrade, MAX_RATE, RATES, TAIL, int16, isStereo, lengthsMatch, loopOf, newBank, newProgram, newSample, newSystem, newWave, readSide, sampleToWav, sideNames, sideOf, soundToSample, wavToSample, waveNames, wordsIn, wordsOf };
});

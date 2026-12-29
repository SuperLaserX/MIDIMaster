// The MP10 editor against the unit's own operating system (1.07), run in an emulator (tools/kawai/mp7_machine.mjs). Skipped without the unpacked
// update (re/kawai/mpx/pkg). Messages go in at the unit's MIDI IN, buttons at its key scan; the expected values are what it keeps and shows, and
// the files its own routines read and write. The files tests/kawai-mp10-*-emu.test.js each run some checks, so that none takes long.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../../js/devices/defs/kawai-mp10.js';
import * as F from '../../js/devices/defs/kawai-mp10-data.js';
import * as P from '../../js/devices/defs/kawai-mp10-params.js';

const tool = await import('../../tools/kawai/mp7_machine.mjs').catch(() => null), upTo = (n) => Array.from({ length: n }, (_, i) => i), [setup, sound] = def.objects;
let first = null; if (tool) try { first = tool.Machine.ready('mp10'); first.run(1e7); } catch { first = null; }
const opt = { skip: !first && 'no firmware', timeout: 280000 }, base = first?.state(), MS = 264000;
/** The setup that plays; Receive Mode and the channels of the sections. */
const NOW = 0x4433cc, MODE = 0x44337d, PLUS = 0x22, MINUS = 0x20, EDIT = 0x1a, PAGE = [0x16, 0x17, 0x18, 0x19], CURSOR = 0x4431bd; // the cell chosen on a page of the EDIT menu, 0 to 3: kept twice
const by = (o, k) => o.params.find((p) => p.key === k), look = (p, d) => ({ ...p, ...p.dynamic?.(d) }), ctx = () => ({ channel: 0, data: {} });
const dice = (s) => (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
const any = (o, r) => { const d = o.init(); for (const p0 of o.params) { const p = look(p0, d); if (!p.hidden) p.set(d, p.options ? p.options[r(p.options.length)][0] : p.min + r(p.max - p.min + 1)); } return d; };
const fresh = () => { first.restore(base); first.rows.fill(0); first.log.length = 0; return first; }, now = (m) => m.ram.slice(NOW, NOW + F.SETUP), hit = (m, n, ms = 24, after = 30) => m.hit(n, ms, after).map((x) => [x[0], x[1], x[2].replace(/[^ -~]/g, ' ').trim()]);
const same = (got, want, what = '', but = () => false) => assert.deepEqual(upTo(want.length).filter((i) => got[i] !== want[i] && !but(i)).map((i) => `${i}: ${got[i]} / ${want[i]}`), [], what);
const CABLE = 84480, send = (m, msgs, ms = 250) => { for (const s of m.scif) s.gap = CABLE; m.send(msgs.flat()); while (m.scif.some((s) => s.in.length)) m.run(1e6); m.run(ms * MS); };
const receive = (m, mode) => { m.ram.set([mode, 0, 1, 2], MODE); };
const CHECKS = {};
export const check = (...names) => { for (const n of names) CHECKS[n](); };

// ------------------------------------------------------------------ the pages of the EDIT menu
/** Labels of the display and the settings of the editor; the second list: what two sections have under other names. */
const ALL = { Type: 'fxType', Time: 'reverbTime', PreDelay: 'preDelay', Transpose: 'transpose', SpltPoint: 'splitKey', 'Left Mode': 'leftMode', ModAssign: 'wheelDoes', EXPAssign: 'expDoes', FSWAssign: 'footDoes' };
const OWN = { Voicing: 'voicing', StereoWdth: 'width', StringReso: 'stringReso', DamperReso: 'damperReso', 'KeyOffEff.': 'keyOff', DamperNois: 'damperNoise', HammerDly: 'hammerDelay', FallbackNs: 'fallback', Brilliance: 'brilliance', AmpType: 'ampType', Level: 'ampLevel', Drive: 'ampDrive', 'AmpEQ-Lo': 'ampLow', 'AmpEQ-High': 'ampHigh', 'AmpEQ-Mid': 'ampMid', Sweep: 'sweep', Bell: 'bell', KeyOffNois: 'keyOffNoise', KeyOffDly: 'keyOffDelay',
  'Fine Tune': 'fine', Stretch: 'stretch', Temperment: 'temperament', 'Temper.Key': 'temperKey', Touch: 'touch', OctavShift: 'octave', Split: 'split', 'KS-Damping': 'ksDamping', 'KS-Key': 'ksKey', Dynamics: 'dynamics', 'Damp.Pedal': 'damper', 'Damp.Mode': 'damperMode', 'Left Pedal': 'leftPedal', 'Pitch Bend': 'bender', 'Bend Range': 'bendRange', 'Mod.Wheel': 'modulation', 'EXP Pedal': 'expression', FSW: 'footSwitch', ...Object.fromEntries(upTo(8).map((k) => [`Knob${k > 3 ? '2' : ''} ${'ABCD'[k & 3]}`, `knob${k}`])), Attack: 'attack', Decay: 'decay', Sustain: 'sustain', Release: 'release', Resonance: 'resonance', Cutoff: 'cutoff', Panpot: 'pan', Volume: 'volume' };
const MID = { Program: 'program', 'Bank MSB': 'msb', 'Bank LSB': 'lsb', Solo: 'solo', 'Left Mode': 'leftCC', 'Mod.Assign': 'wheelCC', 'EXP Assign': 'expCC', 'FSW Assign': 'footCC' };
const SYSTEM = /Send|SendVolume|Trs\.Rec|Rcv\.Mode| Ch$|MMC|^\[|^Transmit/;
/** A text of the editor and of the display, made alike. */
const plain = (s) => String(s).toLowerCase().replace(/semitones?/, '').replace('user1', 'user 1').replace(/[^a-z0-9.+-]/g, '');
const WORD = { puremajor: 'puremaj', pureminor: 'puremin', pythagorean: 'pythagor', werckmeister: 'werkmeis', kirnberger: 'kirnberg', systemuser1: 'sys.user1', systemuser2: 'sys.user2', offallkeys: 'off', lowerkeys: 'lower', upperkeys: 'upper', lastnote: 'last', highestnote: 'high', lowestnote: 'low', 'efxdry-wet': 'efxd-w', aftertouch: 'aftertouch' };
const KNOB = { preDelay: 'rev.predly', 'Reverb pre-delay': 'Rev.PreDly', 'Reverb type': 'ReverbType', 'Reverb time': 'ReverbTime', 'Reverb depth': 'ReverbDpth', 'String resonance': 'StringReso', 'Damper resonance': 'DamperReso', 'Key-off effect': 'KeyOffEff.', 'Damper noise': 'DamperNois', 'Stereo width': 'StereoWdth', 'Hammer delay': 'HammerDly', 'Fall-back noise': 'FallbackNs', 'Key-off noise': 'KeyOffNois', 'Key-off delay': 'KeyOffDly', 'Amp EQ low': 'AmpEQ-Lo', 'Amp EQ mid': 'AmpEQ-Mid', 'Amp EQ high': 'AmpEQ-High', 'Stretch tuning': 'Stretch', Temperament: 'Temperment', 'Temperament key': 'Temper.Key', 'Octave shift': 'OctavShift', 'KS damping': 'KS-Damping', 'KS key': 'KS-Key', 'Damper pedal': 'Damp.Pedal', 'Damper mode': 'Damp.Mode', 'Left pedal does': 'Left Mode', 'Modulation wheel': 'Mod.Wheel', 'Expression pedal': 'Exp Pedal', 'Foot switch': 'FSW' };
const alike = (shown, wanted) => { const a = plain(shown), w0 = KNOB[wanted] ?? wanted.replace(/^CC (\d+).*/, 'CC#$1').replace(/dry\/wet/, 'D/W').replace(/parameter (\d)/, 'Para$1'), w = WORD[plain(w0)] ?? plain(w0); return a === w || a === w.replace(/^efx1/, 'efx') || a === w.replace(/^efx(?!\d)/, 'efx1') || a === `${w}ohneeinheit`; };
const place = ([x, y]) => (y === 15 || y === 24 ? 0 : 2) + (x < 66 ? 0 : 1);
/** Every page of section s: each cell is stepped at its ends and in the middle; the byte and the text are the editor's. */
const pages = (s, name, seed, half, before = () => {}) => test(`mp10: the pages of ${name}, every other one from ${half + 1}`, opt, () => {
  const m = fresh(), pre = ['p.', 'e.', 's.', 'm.'][s], r = dice(seed), done = new Set(), left = [], bad = []; for (const x of m.scif) x.gap = CABLE;
  const start = setup.init(); for (let k = 0; k < 3; k++) by(setup, `${['p.', 'e.', 's.'][k]}on`).set(start, 1); before(start, pre); m.ram.set(start, NOW);
  hit(m, EDIT, 45, 80); if (s) hit(m, PAGE[s], 45, 80); let shown = hit(m, PLUS, 45, 80); const seen = new Set(); let title = '', effects = 0;
  for (let n = 0; n < 24; n++) {
    const labels = shown.filter((x) => x[1] === 15 || x[1] === 37), key = labels.map((x) => x[2]).join('|'); title = shown.find((x) => x[1] === 2)?.[2] ?? title; if (seen.has(key)) break; seen.add(key); const two = /EFX/.test(title) && effects++ > 0;
    if (n % 2 === half) for (const l of labels) {
      if (!l[2]) continue; if (s === 3 && SYSTEM.test(l[2])) continue; let k = s === 3 && MID[l[2]] ? pre + MID[l[2]] : l[2] in ALL && !(s === 3 && l[2] === 'Volume') ? ALL[l[2]] : OWN[l[2]] ? pre + OWN[l[2]] : null;
      const rev = /REVERB/.test(title), efx = /EFX/.test(title); if (rev) k = { Type: 'reverbType', Time: 'reverbTime', PreDelay: 'preDelay', Depth: `${pre}reverbDepth` }[l[2]];
      if (efx) k = pre + (two ? 'fy' : 'fx') + (l[2] === 'Type' ? 'Type' : place(l) === 1 ? 'Wet' : place(l) === 2 ? 'One' : 'Two');
      const p0 = by(setup, k); if (!p0) { left.push(`${title}: ${l[2]}`); continue; } done.add(k); const d0 = now(m); m.ram.fill(place(l), CURSOR, CURSOR + 2);
      const at = (d) => (p0.key.endsWith('tone') ? 0 : p0.get(d)), p = look(p0, d0), vals = p.options ? p.options.map((o) => o[0]).slice(0, /Does$/.test(k) && s !== 1 ? 11 : 999) : [p.min, p.max], lo = vals[0], hi = vals.at(-1), step = (v, x) => (p.options ? vals[vals.indexOf(v) + x] : v + x);
      const say = (d, v) => { const q = look(p0, d); return q.options ? q.options.find((o) => o[0] === v)?.[1] : q.format ? q.format(v) : String(v); };
      const press = (v, b, want, what) => { const d = Uint8Array.from(d0); if (p.options) p0.set(d, v); else p0.set(d, v); m.ram.set(d, NOW); const t = hit(m, b), e = now(m), got = at(e); if (!want.includes(got)) bad.push(`${k} ${what}: ${v} > ${got}, not ${want}`); const x = t.find((y) => (y[1] === 24 || y[1] === 46) && place(y) === place(l)); if (x?.[2] && !alike(x[2], say(e, got) ?? '?')) bad.push(`${k} = ${got}: "${x[2]}" / "${say(e, got)}"`); const w = Uint8Array.from(d); p0.set(w, got); const off = upTo(640).filter((i) => e[i] !== w[i] && !(s === 3 && i > 483 && i < 492) && !(/(f[xy]|amp)Type$/.test(k) && i > F.at(s) + 100 && i < F.at(s) + 109)); if (off.length) bad.push(`${k} = ${got}: also ${off.map((i) => `${i}: ${e[i]} / ${w[i]}`).join(', ')}`); };
      press(step(hi, -1), PLUS, [hi], 'to the top'); press(step(lo, 1), MINUS, [lo], 'to the bottom'); if (hi - lo !== 1) { press(hi, PLUS, [hi, lo], 'over the top'); press(lo, MINUS, [lo, hi], 'under the bottom'); } if ((p.options ? vals.length : hi - lo) > 4) { const v = p.options ? vals[1 + r(vals.length - 3)] : lo + 1 + r(hi - lo - 2); press(v, PLUS, [step(v, 1)], 'in the middle'); }
      if (k !== 'reverbType') m.ram.set(d0, NOW); // the unit shows the time by the type it was given last
    }
    shown = hit(m, PAGE[s], 45, 80);
  }
  assert.deepEqual(bad, []); assert.deepEqual(left, [], 'pages without a setting'); const want = setup.params.filter((p) => p.key.startsWith(pre)).map((p) => p.key).filter((k) => !done.has(k)); if (process.env.MP10_SHOW) console.log(name, done.size, 'not on a page:', want.join(' ')); assert.ok(done.size > 8, `${done.size} settings`);
});
for (const h of [0, 1]) {
  CHECKS[`piano${h + 1}`] = () => pages(0, 'PIANO', 3, h); CHECKS[`epiano${h + 1}`] = () => pages(1, 'E.PIANO', 5, h, (d) => by(setup, 'e.fyType').set(d, 6)); CHECKS[`sub${h + 1}`] = () => pages(2, 'SUB', 7, h);
  CHECKS[`midi${h + 1}`] = () => pages(3, 'MIDI', 9, h, (d, pre) => by(setup, `${pre}on`).set(d, 1));
}

// ------------------------------------------------------------------ what the unit takes over MIDI
const panel = def.variant({ mp10Panel: true }), LIVE = P.LIVE_KEYS.map(([, i]) => i);
CHECKS.live = () => test('mp10: Receive Mode "Section": the sounds and the live settings, on their own channels', opt, () => {
  const m = fresh(), r = dice(4); receive(m, 1);
  for (let i = 0; i < 5; i++) { const d = any(setup, r), was = now(m); for (let s = 0; s < 3; s++) by(setup, `${['p.', 'e.', 's.'][s]}on`).set(d, i === 1 ? +(s === 1) : 1); send(m, setup.sendAll.build(d, ctx()), 60); const e = now(m); for (let s = 0; s < 3; s++) { const b = F.at(s), w = d[b + 14] ? d : was; assert.equal(F.toneOf(e, b), F.toneOf(w, b), `setup ${i}, section ${s}`); for (const k of LIVE) assert.equal(e[b + k], w[b + k], `setup ${i}, section ${s}, byte ${k}`); } }
  for (const p of setup.params.filter((x) => x.live && !x.live.tone)) { const d = any(setup, r), v = p.min + r(p.max - p.min + 1); p.set(d, v); const was = now(m), other = was[p.offset] === v ? (v ? v - 1 : 1) : v; p.set(d, other); send(m, setup.sendParam(p, other, d, ctx()), 25); const e = now(m); assert.equal(p.get(e), other, p.key); const off = upTo(640).filter((i) => e[i] !== was[i] && i !== p.offset && !(i >= F.at(p.live.s) + 101 && i < F.at(p.live.s) + 109)); assert.deepEqual(off, [], `${p.key}: nothing else`); }
  assert.deepEqual(setup.sendParam(by(setup, 'p.touch'), 1, setup.init(), ctx()), []);
  // a bend range above 7 becomes 7; another channel changes nothing; neither does anything in "Panel"
  send(m, P.message(0, 'range', 12), 40); assert.equal(now(m)[141], 7); let was = now(m); send(m, P.message(5, 74, 9), 40); same(now(m), was, 'another channel'); receive(m, 0); was = now(m); send(m, P.section(0, any(setup, r), 50).slice(1), 80); same(now(m), was, 'Panel');
});
CHECKS.sounds = () => test('mp10: every sound by its number, in both Receive Modes', opt, () => {
  for (const [mode, o] of [[1, sound], [0, panel.objects[1]]]) { const m = fresh(); receive(m, mode); for (let i = 0; i < 27; i++) { const s = F.sectionOfTone(i); send(m, o.slots.recall(s, i % 9, ctx()), 80); const e = now(m), b = F.at(s); assert.equal(F.toneOf(e, b), i); assert.equal(F.nameOf(e.slice(b)), F.TONES[i]); } }
});

// ------------------------------------------------------------------ the unit's own routines for its files
const LOAD = { 2: 0xc0ab6e0, 3: 0xc0ab950, 4: 0xc0ab4b2, 5: 0xc0ac22a, 6: 0xc0ac518 }, SAVE = { 2: 0xc0ab558, 3: 0xc0ab788, 4: 0xc0ab350, 5: 0xc0abfc4, 6: 0xc0ac2e4 }, READ = 0xc0a78d6, WRITE = 0xc0ad9b8, FREE = 0xc0a6ed8;
/** Where the unit keeps its copies: setups in two blocks of 78, the sounds after the first. */
const setupAt = (i) => 0x41fedc + (i < 78 ? i : i - 78) * 640 + (i < 78 ? 0 : 0x10000), soundAt = (i) => 0x42c1dc + i * 144;
/** Runs one routine of the program on the stack that is in use, with interrupts off; its answer. */
function call(m, at, arg = 0) {
  const c = m.cpu, end = 0xc040000, was = { pc: c.pc, pr: c.pr, sr: c.sr, sleeping: c.sleeping, mach: c.mach, macl: c.macl, fpscr: c.fpscr, fpul: c.fpul }, r = c.r.slice(), fr = c.fr.slice(); c.sleeping = false; c.pc = at; c.pr = end; c.r[4] = arg; c.sr |= 0xf0; c.r[15] = (c.r[15] - 0x400) | 0; let done = false; m.breaks.set(end, () => { done = true; c.pc = end; return 'skip'; }); m.run(8e9, () => done); m.breaks.delete(end); assert.ok(done, 'the routine ends');
  const answer = c.r[0] | 0; Object.assign(c, was); c.r.set(r); c.fr.set(fr); return answer;
}
const load = (m, what, bytes) => { m.breaks.set(READ, () => { const n = m.cpu.r[5]; assert.equal(n, bytes.length, 'the length of the file'); m.ram.set(bytes, m.cpu.r[4] & 0x3ffffff); return m.ret(0); }); try { return call(m, LOAD[what]); } finally { m.breaks.delete(READ); } };
/** The kind of file chosen in the USB menu: the unit writes the first bytes by it. */
const KIND = 0x45fb44, KINDS = { 5: 5, 6: 6, 2: 7, 3: 8, 4: 9 };
const saved = (m, what) => { let out = null; m.ram[KIND] = KINDS[what]; m.breaks.set(FREE, () => m.ret(0)); m.breaks.set(WRITE, () => { const a = m.cpu.r[5] & 0x3ffffff; out = m.ram.slice(a, a + m.cpu.r[6]); return m.ret(0); }); try { call(m, SAVE[what]); } finally { m.breaks.delete(FREE); m.breaks.delete(WRITE); } return out; };
CHECKS.files = () => test('mp10: the unit takes the files made here, and its own files are read here', opt, () => {
  const r = dice(5), setups = upTo(156).map((i) => F.putName(any(setup, r), `N ${i}`)), sounds = upTo(27).map((i) => { const d = any(sound, r); return F.putTone(d, 0, i); });
  let m = fresh(); assert.equal(load(m, 3, F.writeFile(3, setups)), 0); setups.forEach((d, i) => same(m.ram.slice(setupAt(i), setupAt(i) + 640), d, `setup ${i}`));
  // chosen over MIDI, a setup plays as it is stored
  receive(m, 0); let before = now(m);
  // (the unit centres the resonance or cutoff that a pedal or the wheel moved in the setup it leaves, in the new setup too)
  const beside = (s, id) => upTo(8).filter((k) => now(m)[F.at(s) + 93 + k] === id).map((k) => 101 + k);
  const left = (d, i) => [0, 1, 2].some((s) => [[28, 75], [29, 76], [30, 77]].some(([does, on]) => d[F.at(s) + on] === 1 && ((d[does] === 6 && [84, ...beside(s, 44)].includes(i - F.at(s))) || (d[does] === 7 && [85, ...beside(s, 45)].includes(i - F.at(s))))));
  for (const i of [0, 5, 77, 78, 130, 155]) { send(m, panel.objects[0].slots.recall(Math.floor(i / 6), i % 6, ctx()), 200); same(now(m), setups[i], `setup ${i} chosen`, (x) => left(before, x) && now(m)[x] === 64); before = now(m); }
  assert.equal(load(m, 2, F.writeFile(2, sounds)), 0); sounds.forEach((d, i) => same(m.ram.slice(soundAt(i), soundAt(i) + 144), d, `sound ${i}`));
  const own3 = saved(m, 3), own2 = saved(m, 2), own4 = saved(m, 4); same(own3, F.writeFile(3, setups), 'its file of all setups'); same(own2, F.writeFile(2, sounds), 'its file of all sounds'); const back = F.readFile(own4); assert.equal(back.what, 4); back.setups.forEach((d, i) => same(d, setups[i], `setup ${i} of the backup`)); back.sounds.forEach((d, i) => same(d, sounds[i], `sound ${i} of the backup`));
  m = fresh(); assert.equal(load(m, 6, F.writeFile(6, [setups[9]])), 0); same(m.ram.slice(setupAt(0), setupAt(0) + 640), setups[9], 'one setup');
  for (const i of [3, 12, 22]) { m = fresh(); const x = Uint8Array.from(sounds[i]); x[14] = 1; assert.equal(load(m, 5, F.writeFile(5, [F.soundAsSetup(x)])), 0); same(m.ram.slice(soundAt(i), soundAt(i) + 144), x, `sound ${i} alone`); }
  m = fresh(); const one = F.readFile(saved(m, 6)), five = F.readFile(saved(m, 5)); assert.equal(one.what, 6); same(one.setups[0], m.ram.slice(setupAt(0), setupAt(0) + 640), 'its first setup', (i) => i === 34 || i === 35); // (the number of its place)
  assert.equal(five.what, 5); assert.equal(F.nameOf(five.sounds[0]), F.TONES[F.toneOf(five.sounds[0])]);
  const bad = F.writeFile(6, [setups[9]]); bad[9] = 0x37; assert.notEqual(load(m, 6, bad), 0, 'a file of another model');
});

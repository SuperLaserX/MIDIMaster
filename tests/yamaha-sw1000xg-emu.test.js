// The SW1000XG editor against the card's own operating system (V1.06.06) in an H8/300H interpreter, tools/yamaha/sw1000_unit.mjs (not in
// git: skipped without it). What the OS holds is read with its own dump routine, which on the card only its driver starts.
// Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { _test as T } from '../js/devices/defs/yamaha-sw1000xg.js';

const file = (f) => new URL(`../tools/yamaha/${f}`, import.meta.url);
const U = ['sw1000_unit.mjs', 'sw1000_emu.mjs', 'mu50_check.mjs'].every((f) => fs.existsSync(file(f))) ? await import(file('sw1000_unit.mjs').href) : null;
const opt = { skip: U?.haveRom() ? false : 'firmware not present', timeout: 600000 };
const { M } = T, { MODE } = M, KEYS = ['system', 'effects', 'parts', 'drums'];
const LOCKS = /^set(1|2|11)$/;

for (const [name, mode, seed] of [['XG', MODE.XG, 11], ['TG300B', MODE.TG300, 12]]) {
  test(`SW1000XG, ${name}: start values, every parameter live, voices, kits, part modes, A/D programs, Send`, opt, async () => {
    const c = new U.Card(def, T, seed), P = (k) => c.obj(k).params, sys = (k, v) => c.live('system', P('system').find((p) => p.key === k), v);
    // the button gets through the locks and through RcvGMExcl off
    for (const k of ['set1', 'set2', 'set11']) sys(k, 1);
    sys('set3', 0);
    await c.mode(mode);
    c.same('start values');
    for (const p of P('system')) if (!LOCKS.test(p.key) && p.key !== 'set3') c.live('system', p);
    for (const p of P('effects')) c.live('effects', p);
    for (const p of P('parts').filter((x) => [0, 3, 9, 25, 31].includes(x.part) || x.ad !== undefined)) c.live('parts', p);
    for (const p of P('drums').filter((x) => [13, 36, 60, 91].includes(x.addr[1]))) c.live('drums', p);
    c.same('every parameter live');
    const voice = P('parts').filter((p) => p.kind === 'voice' || p.kind === 'adProgram' || ['Part Mode', 'Element Reserve', 'Channel'].includes(p.label));
    for (const map of [0, 1]) {
      sys('set12', map);
      for (let i = 0; i < 120; i++) {
        // half of them on the drum parts and part 1
        c.live('parts', c.rnd(2) ? voice[c.rnd(voice.length)] : voice.filter((p) => p.part === [0, 9, 25][i % 3])[c.rnd(5)]);
        if (i % 40 === 9) for (const p of P('drums').filter((x) => x.addr[1] === 38)) c.live('drums', p);
      }
      c.same(`voices, kits, part modes in any order, Map ${map}`);
    }
    c.random('parts');
    c.send(c.obj('parts').sendAll.build(c.g.objectData.parts, c.g.ctx));
    c.same('Send parts');
    for (const key of KEYS) c.random(key);
    for (const k of ['set1', 'set2', 'set11']) sys(k, 1);
    c.send(T.everything(c.g));
    c.same('Send everything, locks on');
  });
}

test('SW1000XG: every effect type: taken, its start values, the lowest and highest value of each parameter', opt, async () => {
  const c = new U.Card(def, T);
  await c.mode(MODE.XG);
  let types = 0;
  const block = (n) => (b) => (n < 0 ? b.addr[0] === 2 && b.addr[1] === 1 : b.addr[0] === 3 && b.addr[1] === n);
  for (const [section, kind, n] of [['reverb', 'reverb', -1], ['chorus', 'chorus', -1], ['variation', 'variation', -1], ['insert1', 'insertion', 0], ['insert2', 'insertion', 1]]) {
    const params = c.obj('effects').params.filter((p) => p.key.startsWith(section)), type = params.find((p) => p.key === `${section}Type`), own = params.filter((p) => /[PW]\d+$/.test(p.key));
    for (const t of M.EFFECT_TYPES[kind]) {
      if (!t[3]) continue; // the second number of NO EFFECT
      c.live('effects', type, t[0] * 128 + t[1]);
      c.same(`${section} ${t[2]}`, ['effects'], block(n));
      for (const end of ['min', 'max']) {
        // one step past the page's own limit: the card stops where the page does
        for (const p of own) {
          const d = c.g.objectData.effects, v = { ...p, ...p.dynamic(d) };
          if (v.hidden) continue;
          const s = M.fxParam(kind, t, Number(p.key.match(/\d+$/)[0]) - 1), lo = s.min ?? s.options[0][0], hi = s.max ?? s.options.at(-1)[0];
          c.live('effects', p, end === 'min' ? lo : hi);
          const past = end === 'min' ? lo - 1 : hi + 1;
          if (!s.free && past >= 0 && past <= (p.size === 2 ? 0x3fff : 127)) c.set(...p.addr, ...(p.size === 2 ? [past >> 7, past & 127] : [past]));
        }
        c.same(`${section} ${t[2]}: ${end}`, ['effects'], block(n));
      }
      types++;
    }
  }
  assert.ok(types > 180, String(types));
});

test('SW1000XG: voices by name in the card\'s own voice data; the kits with their settings', opt, async () => {
  const c = new U.Card(def, T), names = (list) => list.map(([, n]) => n.slice(4));
  await c.mode(MODE.XG);
  for (const [v] of M.BANK_OPTIONS) if (v < 126 * 128 && (v >> 7) !== 63) assert.deepEqual(c.voices(v >> 7, v & 127), names(M.voiceOptions(v >> 7, v & 127)), `bank ${v >> 7}/${v & 127}`);
  c.live('system', c.obj('system').params.find((p) => p.key === 'set12'), 0);
  assert.deepEqual(c.voices(0, 0), names(M.voiceOptions(0, 0, M.basicVoices(c.g.ctx))), 'bank 0 with Map MU basic');
  await c.mode(MODE.TG300);
  const { banks, voices } = M.sounds(c.g.ctx);
  for (const [v] of banks) assert.deepEqual(c.voices(v >> 7, 0), names(voices(v >> 7, 0, false)), `TG300B bank ${v >> 7}`);
  const setup = (b) => b.addr[0] === 0x30, voice = c.obj('parts').params.filter((p) => p.part === 9 && p.kind === 'voice');
  for (const [v] of voices(0, 0, true)) { c.live('parts', voice[1], v); c.same(`TG300B kit ${v}`, ['drums'], setup); }
  await c.mode(MODE.XG);
  for (const { msb, pgm } of M.KITS) { c.live('parts', voice[0], msb * 128); c.live('parts', voice[1], pgm); c.same(`kit ${msb}/${pgm}`, ['drums'], setup); }
});

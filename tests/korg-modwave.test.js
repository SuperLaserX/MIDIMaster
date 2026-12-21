// Korg modwave editor (queue row 71): the definition, the Performance and Program objects (korg-modwave-perf.js over
// korg-modwave-model.js), the unit's values (korg-modwave-values.js). Every parameter of the factory Init Performance
// (kept in korg-modwave-init.js) and, when they are there, of real performances (the probe's backup under re/, the
// user's files under D:/midi/modwave): get then set leaves the bytes as they were; set then get gives the value; type
// selectors give the unit's own defaults; files back byte for byte; texts as the unit's (tests/korg-modwave.vectors.json,
// tools/korg/modwave_vectors.mjs; conv.json itself when re/ is there).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import def, { _test as T } from '../js/devices/defs/korg-modwave.js';
import * as P from '../js/devices/defs/korg-modwave-perf.js';
import * as M from '../js/devices/defs/korg-modwave-model.js';
import * as F from '../js/devices/defs/korg-modwave-files.js';
import * as PB from '../js/devices/defs/korg-modwave-pb.js';
import * as V from '../js/devices/defs/korg-modwave-values.js';
import { D } from '../js/devices/defs/korg-modwave-params.js';
import { MEMBER, FX, WAVETABLES } from '../js/devices/defs/korg-modwave-init.js';
import { DEF_IDS, getDevice } from '../js/devices/registry.js';
import { wavetableHook } from '../js/core/wavetable/hook.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USER = 'D:/midi/modwave';
const PROBE_BACKUP = path.join(ROOT, 're/korg/modwave/live71/probe/run/backup-1797411524805.mwbackup');
const CONV = ['conv', 'conv2', 'intdesc'].map((d) => path.join(ROOT, 're/korg/modwave/live71', d, 'conv.json'));
const same = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.length), Buffer.from(b.buffer, b.byteOffset, b.length)) === 0;
const obj = (key) => def.objects.find((o) => o.key === key);
const PERF = obj('perf');
const PROG = obj('prog');
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d) } : p);

/** Every parameter: get then set the same value changes nothing. Returns the keys that did. */
function getSetUnchanged(o, d) {
  const orig = d.slice();
  const bad = [];
  for (const p of o.params) {
    p.set(d, p.get(d));
    if (!same(d, orig)) { bad.push(p.key); d.set(orig); }
  }
  return bad;
}
/** Every shown value: another value set reads back; the first value set again reads back too. */
function setGet(o, d) {
  const bad = [];
  let n = 0;
  for (const p of o.params) {
    const leaf = p.meta?.leaf;
    if (leaf && (leaf.kind === 'sel' || leaf.kind === 'fx')) continue; // below
    const v = view(p, d);
    if (v.hidden || v.readOnly) continue;
    const was = p.get(d);
    let other;
    if (v.options) { const o2 = v.options.find((x) => x[0] !== was); if (!o2) continue; other = o2[0]; } else other = was === v.max ? v.min : v.max;
    p.set(d, other);
    n++;
    if (p.get(d) !== other) bad.push(`${p.key}: set ${other}, got ${p.get(d)}`);
    if (n % 20 === 0) { // the bytes hold it: read again from a copy with another stamp (decoded afresh)
      const d2 = d.slice();
      d2[12] ^= 0x5a;
      if (p.get(d2) !== other) bad.push(`${p.key}: set ${other}, the bytes hold ${p.get(d2)}`);
    }
    p.set(d, was);
    if (p.get(d) !== was) bad.push(`${p.key}: set back ${was}, got ${p.get(d)}`);
  }
  return { n, bad };
}

// ------------------------------------------------------------------ the definition
test('modwave: the definition, its registry and catalog entries, its objects and hooks', () => {
  assert.ok(DEF_IDS.includes('korg-modwave'));
  assert.equal(getDevice('korg-modwave')?.model, 'modwave');
  assert.deepEqual(def.objects.map((o) => o.key), ['setup', 'perf', 'prog', 'global']);
  assert.deepEqual([...def.identity.family], [0x65, 0x01]);
  assert.ok(def.ports.output.test('modwave') && def.ports.input.test('modwave MIDI 1'));
  assert.equal(def.link({ output: 'modwave' }).key, 'usb');
  assert.equal(def.link({ output: 'MIDI (OCTA-CAPTURE)' }).key, 'din', 'DIN: what it would carry is described');
  assert.equal(def.recognise(Uint8Array.of(0xf0, 0x42, 0xf7)), false);
  assert.equal(typeof def.completeDump, 'function');
  assert.deepEqual(def.deviceIds, ['korg-modwave']);
  const hook = wavetableHook(def);
  assert.equal(hook.frameLength, 2048);
  assert.deepEqual(hook.frames, { min: 1, max: 64 });
  assert.deepEqual(hook.slots({}).map((s) => s.id), ['new'], 'no link: a new wavetable only');
  // every extension the Editor/Librarian writes has a Branch Library kind
  const accepted = def.files.flatMap((k) => k.accept.split(','));
  for (const ext of F.FILE_EXTS) assert.ok(accepted.includes(ext), ext);
  assert.ok(PERF.notLive && PROG.notLive, 'edited as files / over the USB link, not sent as you change them');
  assert.equal(PERF.nameField.length, 24);
  assert.equal(PERF.sections.length, 11);
  assert.equal(PROG.sections.length, 5);
});

test('modwave: the Init Performance and its Program (sizes, names, the start sound decoded)', () => {
  const d = PERF.init();
  assert.equal(M.kindOf(d), 'perf');
  assert.equal(PERF.nameField.get(d), ' Init Performance', 'the factory name (a space first, as in the OS\'s file)');
  const p = PROG.init();
  assert.equal(M.kindOf(p), 'prog');
  assert.ok(PROG.nameField.get(p).length > 0);
  // the name box writes the sound's name and its ObjectInfo's
  PERF.nameField.set(d, 'Glass Ladder 2');
  assert.equal(PERF.nameField.get(d), 'Glass Ladder 2');
  assert.equal(M.model(d).info.name, 'Glass Ladder 2');
  const item = F.readItem(P.itemOf(d));
  assert.equal(F.infoOf(item.info).name, 'Glass Ladder 2');
  assert.equal(PB.decode(item.data, 'Performance').name, 'Glass Ladder 2');
});

// ------------------------------------------------------------------ every parameter, byte for byte
test('modwave: get then set changes nothing, set then get gives the value (Init Performance, its Program)', () => {
  for (const o of [PERF, PROG]) {
    const d = o.init();
    assert.deepEqual(getSetUnchanged(o, d), [], `${o.key}: get then set`);
    const r = setGet(o, d);
    assert.ok(r.n > (o === PERF ? 5000 : 2500), `${o.key}: ${r.n} values tried`);
    assert.deepEqual(r.bad.slice(0, 10), [], `${o.key}: set then get`);
  }
});

const backupPerfs = (() => {
  if (!fs.existsSync(PROBE_BACKUP)) return [];
  const all = F.itemsOf(fs.readFileSync(PROBE_BACKUP)).filter((x) => x.type === 'Performance');
  return [37, 211, 640, 1200, 1700].map((i) => all[i]).filter(Boolean);
})();
test('modwave: real performances: every parameter get then set byte-exact; set then get', { skip: !backupPerfs.length && 'the probe backup (re/) is not here' }, () => {
  const dub = path.join(USER, 'Thevon - Dub Bass.mwperf');
  const items = [...backupPerfs, ...(fs.existsSync(dub) ? F.itemsOf(fs.readFileSync(dub)) : [])];
  items.forEach((x, i) => {
    const d = P.dataOfItem(x);
    const name = PERF.nameField.get(d);
    assert.ok(same(P.itemOf(d), x.item), `${name}: the stored sound back byte for byte`);
    assert.deepEqual(getSetUnchanged(PERF, d), [], `${name}: get then set`);
    assert.ok(same(P.itemOf(d), x.item), `${name}: still the same bytes`);
    if (i % 2) return; // set then get on every other one (3 s each)
    const r = setGet(PERF, d);
    assert.deepEqual(r.bad.slice(0, 10), [], `${name}: set then get`);
  });
  // a layer's Program as an .mwprog holds it
  const prog = PB.decode(F.readItem(backupPerfs[0].item).data, 'Performance', { keep: true }).track[0].instrument_track.Program;
  const pd = M.pack('prog', PB.encode(prog), PB.encode(PB.create('ObjectInfo', { name: 'Layer A' })));
  assert.deepEqual(getSetUnchanged(PROG, pd), []);
});

// ------------------------------------------------------------------ type selectors
test('modwave: type selectors (filter, modulators, processors, lanes, effects) give the unit\'s own defaults', () => {
  for (const o of [PERF, PROG]) {
    let switched = 0;
    let checked = 0;
    for (const p of o.params) {
      const leaf = p.meta?.leaf;
      if (!leaf || (leaf.kind !== 'sel' && leaf.kind !== 'fx')) continue;
      if (view(p, o.init()).hidden) continue;
      for (const [u, text] of p.options) {
        const d = o.init();
        const was = p.get(d);
        p.set(d, u);
        assert.equal(p.get(d), u, `${p.key} ${text}`);
        switched++;
        if (u === was) continue;
        const w = M.messageAt(M.model(d), leaf.segs);
        if (leaf.kind === 'sel') {
          const mem = M.memberOf(w);
          const b = MEMBER[`${leaf.wrapper}.${mem}`];
          if (b !== undefined && leaf.wrapper === 'Filter') {
            // a new filter type keeps the old type's settings of the same name (common: frequency, resonance, their
            // modulations; Internal Gain, Resonance Bass / Type), leaves the others out, its own messages the unit's new ones
            const w0 = M.messageAt(M.model(o.init()), leaf.segs);
            const old = w0[M.memberOf(w0)];
            const nu = PB.decode(Buffer.from(b, 'base64'), PB.table('Filter').fields.find((f) => f.name === mem).ref);
            for (const f of PB.table(nu.$t).fields) {
              const has = old?.[f.name] !== undefined && PB.table(old.$t).fields.some((g) => g.name === f.name && g.ref === f.ref);
              const want = has ? old[f.name] : f.type === 'msg' ? nu[f.name] : undefined;
              const enc = (x) => (x === undefined ? 'absent' : Array.isArray(x) ? `[${x.map(enc).join(',')}]` : typeof x === 'object' ? Buffer.from(PB.encode(x, f.ref)).toString('hex') : String(x));
              assert.equal(enc(w[mem][f.name]), enc(want), `${p.key} ${text}: ${f.name} ${has ? 'kept from the old type' : 'the unit\'s new one'}`);
            }
            checked++;
          } else if (b !== undefined) { assert.ok(same(PB.encode(w[mem]), Buffer.from(b, 'base64')), `${p.key} ${text}: the unit's default`); checked++; }
        } else {
          const b = FX[M.hex(w.type_uuid)];
          if (b) { assert.ok(same(w.data ?? new Uint8Array(0), PB.decode(Uint8Array.from(Buffer.from(b, 'base64')), 'Effect').data ?? new Uint8Array(0)), `${p.key} ${text}: the effect's defaults`); checked++; }
        }
        // read again from the bytes alone
        const d2 = d.slice();
        d2[12] ^= 0x5a;
        assert.equal(p.get(d2), u, `${p.key} ${text}: read back from the bytes`);
      }
    }
    // each effect slot offers only the types the unit keeps there (no Off), filters no Bypass; the modulators' and
    // lanes' types are fixed (shown, not chosen: live 2026-12-21): 125 / 106, 58 / 49
    assert.ok(switched > (o === PERF ? 120 : 55) && checked > (o === PERF ? 100 : 45), `${o.key}: ${switched} switches, ${checked} defaults compared`);
  }
  // a value of a type not chosen is never written (one oneof member stays)
  const d = PROG.init();
  const m = M.model(d);
  const lfoAttack = PROG.params.find((p) => /voice_modulator\.0\.adsr\.attack_time_secs\.value$/.test(p.meta?.leaf?.key));
  if (M.memberOf(M.messageAt(m, lfoAttack.meta.leaf.segs.slice(0, -3))) !== 'adsr') {
    const before = d.slice();
    lfoAttack.set(d, lfoAttack.get(d) + 10);
    assert.ok(same(d, before), 'a hidden type\'s setting leaves the sound as it was');
  }
});

// ------------------------------------------------------------------ what the unit couples
test('modwave: zone fade starts and lane loops follow as the unit sets them', () => {
  const d = PROG.init();
  const key = (rx) => PROG.params.find((p) => rx.test(p.meta?.leaf?.key ?? ''));
  const lo = key(/common\.key_zone\.range\.min\.value$/);
  const loFade = key(/common\.key_zone\.min_slope\.value$/);
  const hi = key(/common\.key_zone\.range\.max\.value$/);
  const hiFade = key(/common\.key_zone\.max_slope\.value$/);
  const raw = (segs) => M.num(M.rawAt(M.model(d), segs));
  const base = lo.meta.leaf.segs.slice(0, -3);
  lo.set(d, 36);
  loFade.set(d, 5);
  hi.set(d, 96);
  hiFade.set(d, 7);
  assert.equal(raw([...base, 'min_slope_start', 'value']), 41, 'bottom fade start: bottom key + fade');
  assert.equal(raw([...base, 'max_slope_start', 'value']), 89, 'top fade start: top key - fade');
  // Motion Sequence lane: loop start sets the start step and raises the loop end
  const ls = key(/multi_lane_step_sequencer\..*value_lanes\.0\.(\w+\.)?sequence_control\.loop_start_step\.value$/);
  assert.ok(ls, 'a lane\'s Loop Start');
  {
    ls.set(d, 9);
    const sc = ls.meta.leaf.segs.slice(0, -2);
    assert.equal(raw([...sc, 'start_step', 'value']), 9);
    assert.ok(raw([...sc, 'loop_end_step', 'value']) >= 9);
  }
});

test('modwave: values as the unit takes them (the link checks of 2026-12-16)', () => {
  const d = PERF.init();
  const P1 = (k) => PERF.params.find((p) => p.key === k);
  const raw = (segs) => M.num(M.rawAt(M.model(d), segs));
  // an absent trigger reads as the unit fills it (On); Off is written into it
  const trig = P1('LA.DW.AE.Tr2.En.Va');
  const segs = ['track', 0, 'instrument_track', 'Program', 'patch', 0, 'data<DwxModel>', 'amp_eg', 'trigger'];
  const m = M.model(d);
  const t = M.messageAt(m, segs);
  assert.ok(t, 'the Amp EG trigger');
  delete t.enable;
  M.touchPath(m, segs);
  M.commit(d, m);
  assert.equal(trig.get(d), 1, 'absent: On');
  trig.set(d, 0);
  assert.equal(trig.get(d), 0, 'set Off');
  assert.ok(M.messageAt(M.model(d), [...segs, 'enable']), 'Off: the wrapper is written');
  // each effect slot offers the types the unit keeps there; no Off, no Bypass filter
  const names = (k) => P1(k).options.map((o) => o[1]).sort();
  assert.deepEqual(names('LA.ER.Ef.0#'), ['Decimator', 'Graphic EQ', 'Guitar Amp', 'Modern Compressor', 'Parametric EQ', 'Red Compressor', 'Ring Modulator', 'Tremolo', 'Wave Shaper']);
  assert.equal(names('LB.ER.Ef.1#').length, 16);
  assert.deepEqual(names('LA.ER.Ef.2#'), ['L/C/R Delay', 'Multiband Mod. Delay', 'Reverse Delay', 'Stereo/Cross Delay', 'Tape Echo']);
  assert.deepEqual(names('Tr.2.AT.ER.Ef.0#'), ['Early Reflections', 'Overb']);
  assert.deepEqual(names('AOC.0.PFER.Ef.0#'), ['Parametric EQ']);
  assert.deepEqual(PROG.params.find((p) => p.key === 'ER.Ef.0#').options.map((o) => o[1]).sort(), names('LA.ER.Ef.0#'));
  assert.ok(!P1('LA.DW.Fi#').options.some((o) => o[1] === 'Bypass'));
  // a built-in route's sources: its own list (key tracks, EGs, LFOs), on every filter type
  const kinds = { key_track: [0, 714, 718], eg: [0, 722, 726, 730, 842], lfo: [0, 734, 738, 742, 746, 750, 846, 850, 851, 852, 853, 854, 858] };
  let n = 0;
  for (const p of PERF.params) {
    const k = /(key_track|eg|lfo)_modulation\.modulation\.source\.type$/.exec(p.meta?.leaf?.key ?? '')?.[1];
    if (!k || p.meta.leaf.kind !== 'src') continue;
    for (const [u] of view(p, d).options || p.options) assert.ok(kinds[k].includes(u), `${p.key}: ${u}`);
    n++;
  }
  assert.ok(n > 100, `${n} built-in sources`);
  // a Key Track's Low Key is C4 or below, its High Key C4 or above
  const lo = P1('LA.DW.Co.VM.0.KT.LK.Va'), hi = P1('LA.DW.Co.VM.0.KT.HK.Va');
  assert.equal(view(lo, d).max, 60);
  assert.equal(view(hi, d).min, 60);
  lo.set(d, 80);
  hi.set(d, 40);
  assert.deepEqual([lo.get(d), hi.get(d)], [60, 60]);
  // the Vector EG's Loop Type sets its lanes' loops
  const vl = P1('VE.LT3.Va');
  const lane = (f) => raw(['vector_eg', 'rhythmic_step_generator', 'timing_lane', 'sequence_control', f, 'value']);
  vl.set(d, 2);
  assert.deepEqual([lane('loop_start_step'), lane('loop_type')], [2, 0], '2->3');
  vl.set(d, 4);
  assert.deepEqual([lane('loop_start_step'), lane('loop_type')], [1, 1], '1<->3');
  // Step Type and Value Mode stored as u; Master Mode fixed
  for (const [desc, u] of [[187, 2], [288, 2], [288, 3]]) {
    const p = PERF.params.find((q) => q.meta?.leaf?.desc === desc && !view(q, d).hidden);
    p.set(d, u);
    assert.equal(raw(p.meta.leaf.segs), u, `${p.label} ${u}`);
  }
  assert.ok(P1('LA.DW.MS.MC3.MM2.Va').readOnly);
});

// ------------------------------------------------------------------ modulation routings
test('modwave: a modulation routing added, edited on the Modulation page, removed', () => {
  const d = PROG.init();
  const m = M.model(d);
  const routes0 = PROG.params.filter((p) => /^mod\.L\.\d+\.dest$/.test(p.key) && !view(p, d).hidden).length;
  const cutoff = PROG.params.find((p) => p.meta?.leaf?.kind === 'val' && D[p.meta.leaf.desc]?.mod && !view(p, d).hidden && /resonance/.test(p.meta.leaf.key));
  assert.ok(cutoff, 'a modulatable setting');
  const route = M.addModulation(m, cutoff.meta.leaf.segs.slice(0, -1), { source: 1 });
  assert.ok(route);
  M.commit(d, m);
  const rows = PROG.params.filter((p) => /^mod\.L\.\d+\.dest$/.test(p.key) && !view(p, d).hidden);
  assert.equal(rows.length, routes0 + 1);
  const i = Number(/^mod\.L\.(\d+)/.exec(rows.find((p) => view(p, d).options[0][1].includes(cutoff.label)).key)[1]);
  const amt = PROG.params.find((p) => p.key === `mod.L.${i}.amt`);
  const src = PROG.params.find((p) => p.key === `mod.L.${i}.src`);
  const v = view(amt, d);
  amt.set(d, v.max);
  assert.equal(amt.get(d), v.max);
  const opts = view(src, d).options;
  src.set(d, opts[3][0]);
  assert.equal(src.get(d), opts[3][0]);
  assert.deepEqual(getSetUnchanged(PROG, d), [], 'the new routing too');
  const m2 = M.model(d);
  const r = P._test.routesOf(m2, P._test.ROUTES.prog[0])[i];
  assert.ok(M.removeModulation(m2, r));
  M.commit(d, m2);
  assert.equal(PROG.params.filter((p) => /^mod\.L\.\d+\.dest$/.test(p.key) && !view(p, d).hidden).length, routes0);
});

// ------------------------------------------------------------------ values and texts
test('modwave: values and texts as the unit converts them (the checked-in samples)', () => {
  const vectors = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/korg-modwave.vectors.json'), 'utf8'));
  const near = (a, b) => Math.fround(a) === b || Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));
  let n = 0;
  for (const [id, rows] of Object.entries(vectors)) {
    const d = D[id];
    assert.ok(d, `descriptor ${id}`);
    for (const [u, stored, text, shared] of rows) {
      if (typeof stored === 'number') {
        assert.ok(near(V.toStored(d, u), stored), `${d.n} (${id}) u ${u}: stored ${V.toStored(d, u)}, the unit ${stored}`);
        if (!shared) assert.equal(V.fromStored(d, stored), u, `${d.n} (${id}) stored ${stored}: u`);
      }
      assert.equal(V.textOf(d, u), text, `${d.n} (${id}) u ${u}: text`);
      n++;
    }
  }
  assert.ok(n >= 900, `${n} values`);
});

test('modwave: values and texts against every conversion the unit gave (conv.json)', { skip: !CONV.some((f) => fs.existsSync(f)) && 'conv.json (re/) is not here' }, () => {
  const near = (a, b) => a === b || Math.fround(a) === Math.fround(b) || Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));
  const val = (sv) => (sv && typeof sv === 'object' ? (sv.float_value ?? sv.int_value ?? sv.bool_value ?? sv.int_64_value) : sv);
  const bad = [];
  let n = 0;
  for (const f of CONV.filter((x) => fs.existsSync(x))) {
    for (const e of Object.values(JSON.parse(fs.readFileSync(f, 'utf8')))) {
      const rows = (e.rows || []).filter((r) => typeof r[0] === 'number');
      const count = new Map();
      for (const r of rows) { const k = Math.fround(Number(val(r[1]))); count.set(k, (count.get(k) || 0) + 1); }
      for (const id of e.ids || []) {
        const d = D[id];
        if (!d) continue;
        for (const [u, sv, text] of rows) {
          const v = val(sv);
          n++;
          if (typeof v === 'number') {
            if (!near(V.toStored(d, u), v)) bad.push(`${id} ${d.n} u ${u}: stored ${V.toStored(d, u)}, the unit ${v}`);
            if (count.get(Math.fround(v)) === 1 && V.fromStored(d, v) !== u) bad.push(`${id} ${d.n} stored ${v}: u ${V.fromStored(d, v)}, the unit ${u}`);
          }
          // texts: the descriptor the unit was asked for, not approximate ones, not sources (the sound names them)
          if (id === e.ids[0] && typeof text === 'string' && !d.approx && !M.isSourceDesc(id) && V.textOf(d, u) !== text) bad.push(`${id} ${d.n} u ${u}: "${V.textOf(d, u)}", the unit "${text}"`);
        }
      }
    }
  }
  assert.ok(n > 40000, `${n} conversions`);
  assert.deepEqual(bad.slice(0, 12), []);
});

// ------------------------------------------------------------------ files
function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (F.FILE_EXTS.includes(path.extname(e.name).toLowerCase())) yield p;
  }
}
test('modwave: the user\'s files back byte for byte, every performance and program through the editor', { skip: !fs.existsSync(USER) && 'D:/midi/modwave is not here' }, () => {
  let files = 0;
  let sounds = 0;
  for (const f of walk(USER)) {
    const b = new Uint8Array(fs.readFileSync(f));
    const r = F.readFile(b);
    if (!r) continue;
    files++;
    assert.ok(same(F.writeFile(r), b), `${f}: the file back`);
    for (const x of F.itemsOf(b)) {
      const d = P.dataOfItem(x);
      if (!d) continue;
      sounds++;
      assert.ok(same(P.itemOf(d), x.item), `${f}: ${F.infoOf(x.info).name}`);
    }
  }
  assert.ok(files > 10 && sounds > 100, `${files} files, ${sounds} sounds`);
});

test('modwave: Branch Library kinds, Head Library import, translators', () => {
  const d = PERF.init();
  PERF.nameField.set(d, 'Test Perf');
  const file = P.fileOf(d);
  const id = T.identify(['SingleItem'])(file, 'Test Perf.mwperf');
  assert.deepEqual(id, { name: 'Test Perf', notes: '1 performance' });
  assert.equal(T.identify(['Backup'])(file, 'x.mwperf'), null, 'a single sound is not a backup');
  const patches = T.filePatches(file);
  assert.equal(patches.length, 1);
  assert.equal(patches[0].object, 'perf');
  assert.ok(same(patches[0].data.subarray(16, 16 + M.unpack(d).msg.length), M.unpack(d).msg));
  const read = def.readFile('Test Perf.mwperf', file);
  assert.equal(read[0].name, 'Test Perf');
  assert.equal(def.readFile('x.syx', Uint8Array.of(0xf0, 0xf7)), null);
  // a bundle of a performance and a program
  const bundle = F.bundleFile([P.itemOf(d), P.itemOf(PROG.init())]);
  assert.deepEqual(T.filePatches(bundle).map((x) => x.object), ['perf', 'prog']);
  // the translators: the same family back as it was; a program into a performance's layer A
  const c = PERF.toCommon(d);
  assert.equal(c.extra.name, 'Test Perf');
  const back = PERF.fromCommon(c, PERF.init()).data;
  assert.ok(same(M.unpack(back).msg, M.unpack(d).msg));
  const pc = PROG.toCommon(PROG.init());
  const inPerf = PERF.fromCommon(pc, PERF.init()).data;
  assert.equal(M.kindOf(inPerf), 'perf');
  // the factory wavetable names: number + name lists on the oscillators
  const wt = PERF.params.find((p) => p.meta?.leaf?.kind === 'wt');
  assert.equal(wt.options.length, WAVETABLES.length);
  assert.match(view(wt, d).options.find((o) => o[0] === wt.get(d))[1], /^\d{3} /);
});

// ------------------------------------------------------------------ the pages
test('modwave pages: every page of the Performance and Program draws (fake DOM), the MIDI and Global pages', async () => {
  const { Emitter } = await import('../js/core/emitter.js');
  const { installFakeDom, settle } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    const { editorView } = await import('../js/devices/generic/views/editor.js');
    const errors = [];
    const make = () => {
      const g = new Emitter();
      Object.assign(g, {
        def, entry: { model: 'modwave', id: 'korg-modwave' }, ctx: { deviceId: 0, channel: 0 }, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
        objectData: Object.fromEntries(def.objects.map((o) => [o.key, o.init()])),
        setBusy() {}, error: (e) => { errors.push(e); }, connected: false,
        client: { on() {}, off() {}, sendNow() {}, send: async () => {} },
        setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
      });
      return g;
    };
    for (const o of def.objects) {
      for (const sec of o.sections || [{ key: null, label: o.label }]) {
        const one = sec.key ? { ...o, sections: [sec, ...o.sections.filter((s) => s !== sec)] } : o;
        const root = document.createElement('div');
        const t0 = performance.now();
        const v = editorView(root, make(), { autoFetch: false }, one);
        await settle(2);
        const ms = performance.now() - t0;
        assert.ok(root.textContent.length > 50, `${o.key} ${sec.label}: drawn`);
        assert.ok(ms < 5000, `${o.key} ${sec.label}: ${Math.round(ms)} ms`);
        v.destroy?.();
      }
    }
    assert.deepEqual(errors.map(String), []);
  } finally { restore(); }
});

test('modwave names: the text boxes on the cards set a Mod Knob, a modulator and an effect name', async () => {
  const { Emitter } = await import('../js/core/emitter.js');
  const { installFakeDom, settle, change } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    const { editorView } = await import('../js/devices/generic/views/editor.js');
    const o = def.objects.find((x) => x.key === 'perf') || def.objects[0];
    const g = new Emitter();
    Object.assign(g, {
      def, entry: { model: 'modwave', id: 'korg-modwave' }, ctx: { deviceId: 0, channel: 0 }, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
      objectData: Object.fromEntries(def.objects.map((x) => [x.key, x.init()])),
      setBusy() {}, error: (e) => { throw e; }, connected: false,
      client: { on() {}, off() {}, sendNow() {}, send: async () => {} },
      setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
    });
    const param = (group, label) => o.params.find((p) => p.group === group && p.label === label);
    let found = 0;
    for (const [sec, group, label, text] of [['perf', 'Mod Knobs', 'Macro 1 Name', 'Wobble'], ['Asrc', 'A Mod Source 1', 'Name', 'Slow LFO'], ['fx', 'A Pre FX', 'Name', 'Drive Me']]) {
      const s = o.sections.find((x) => x.key === sec);
      assert.ok(s, `${sec}: a page`);
      const one = { ...o, sections: [s, ...o.sections.filter((x) => x !== s)] };
      const root = document.createElement('div');
      const v = editorView(root, g, { autoFetch: false }, one);
      await settle(2);
      const p = param(group, label);
      assert.ok(p, `${group} ${label}: a parameter`);
      const box = root.findAll((e) => e.tagName === 'INPUT' && e.getAttribute('aria-label') === `${group} ${label}`)[0];
      assert.ok(box, `${group} ${label}: a text box on its card`);
      found++;
      assert.equal(box.value, p.get(g.objectData[o.key]));
      change(box, text);
      await settle(2);
      assert.equal(p.get(g.objectData[o.key]), text, `${group} ${label}: set from the text box`);
      v.destroy?.();
    }
    assert.ok(found >= 2, `${found} name boxes used`);
    // set directly (as a library or a copy does): a string; control characters are dropped
    const d = o.init();
    const knob = param('Mod Knobs', 'Macro 2 Name');
    knob.set(d, 'Cut\u0007off');
    assert.equal(knob.get(d), 'Cutoff');
  } finally { restore(); }
});

// ------------------------------------------------------------------ keys, sizes, live paths
test('modwave keys: short, unique, read back to their paths; the codes are kept', async () => {
  const { CODES } = await import('../js/devices/defs/korg-modwave-keys.js');
  const codes = CODES.split(' ').map((x) => x.slice(0, x.indexOf('=')));
  assert.equal(new Set(codes).size, codes.length, 'one code each');
  assert.ok(codes.every((c) => /^[A-Z][A-Za-z0-9]*$/.test(c) && !['A', 'B', 'P', 'L', 'Program'].includes(c)), 'codes start with a capital');
  // saved patches keep their keys: these stay as they are
  assert.equal(M.shortKey('track.0.instrument_track.Program.patch.0.data<DwxModel>.filter.polysix_filter.common.frequency_semitones.value'), 'LA.DW.Fi.PF.Co.FS.Va');
  assert.equal(M.shortKey('audio_output_channel.0.pre_fader_effect_rack.effect.2.data<VintageChorusEffect>.common.wet_dry_signed_percent.value'), 'AOC.0.PFER.Ef.2.<VintageChorus>.Co.WDSP.Va');
  assert.equal(M.shortKey('track.1.instrument_track.Program.patch.0.data<DwxModel>.common.voice_modulator.3#type'), 'LB.DW.Co.VM.3#');
  for (const o of [PERF, PROG]) {
    const keys = o.params.map((p) => p.key);
    assert.equal(new Set(keys).size, keys.length, `${o.key}: unique keys`);
    let long = 0;
    let short = 0;
    for (const p of o.params) {
      // the MIDI channels page's copies of a layer's values (hidden, in a section of their own)
      if (p.meta?.alias) { assert.ok(o === PERF && p.hidden && /^ch[AB]\.\w+$/.test(p.key), p.key); continue; }
      if (!p.meta?.leaf) { assert.match(p.key, /^mod\.[ABPL]\.\d+\.\w+$|^category$/); continue; }
      assert.equal(M.longKey(p.key), p.meta.leaf.key, p.key);
      assert.deepEqual(M.segsOfKey(p.key), p.meta.leaf.segs, p.key);
      long += p.meta.leaf.key.length;
      short += p.key.length;
    }
    assert.ok(short < long * 0.3, `${o.key}: keys ${short} characters, the paths ${long}`);
  }
});

test('modwave data: every sound fits init(); a sound cut short is an error, never the Init Performance', () => {
  assert.equal(PERF.init().length, 65536);
  assert.equal(PROG.init().length, 40960);
  const d = PERF.init();
  const cut = d.slice(0, 1024);
  assert.ok(M.isCut(cut) && !M.isCut(d));
  assert.throws(() => M.model(cut), (e) => e instanceof M.CutShort && /cut short: it needs \d+ bytes, the editor holds 1024/.test(e.message));
  assert.throws(() => PERF.name(cut), M.CutShort);
  assert.throws(() => PERF.toCommon(cut), M.CutShort);
  assert.throws(() => P.itemOf(cut), M.CutShort);
  // empty data or other bytes: the Init Performance
  assert.equal(PERF.name(new Uint8Array(0)), ' Init Performance');
});

test('modwave live paths: every parameter names the unit\'s object it sets (a Program\'s as layer A\'s)', () => {
  const d = PERF.init();
  const byPath = new Map(PERF.params.filter((p) => p.meta?.leaf).map((p) => [p.meta.leaf.key, p]));
  for (const p of PERF.params) {
    // a count (velocity layers, a wave sequence lane's steps) changes a list: the whole sound is sent; a MIDI
    // channels page copy sends the values it stands for (meta.alias)
    if (p.meta?.route || p.meta?.category || p.meta?.leaf?.kind === 'count' || p.meta?.alias) { assert.equal(p.unitPath, null); continue; }
    assert.match(p.unitPath, /^\|[^|]/, p.key);
    assert.ok(['int', 'uuid', 'string'].includes(p.unitValue), p.key);
  }
  for (const p of PROG.params) {
    if (p.meta?.route || p.meta?.category) continue;
    assert.equal(p.unitPath, byPath.get(`track.0.instrument_track.Program.${p.meta.leaf.key}`)?.unitPath, p.key);
  }
  assert.equal(PERF.nameField.unitPath, '|Name');
  assert.equal(PROG.nameField.unitPath, '|Tracks|0|Object|Program|Name');
  // the value to set: the unit's integer, a wavetable's uuid, a name's text
  const cutoff = PERF.params.find((p) => p.unitPath === '|Tracks|0|Object|Program|Patches|0|Object|Voice|Filter|Object|Frequency' && !(p.dynamic && p.dynamic(d).hidden));
  assert.deepEqual(PERF.unitTarget(cutoff, d), { path: cutoff.unitPath, kind: 'int', value: cutoff.get(d) });
  const wt = PERF.params.find((p) => p.meta?.leaf?.kind === 'wt' && p.get(d));
  const t = PERF.unitTarget(wt, d);
  assert.equal(t.kind, 'uuid');
  assert.equal(M.hex(t.value), WAVETABLES[wt.get(d) - 1][0]);
  const name = PERF.params.find((p) => p.meta?.leaf?.kind === 'name' && p.unitPath === '|Tracks|0|Object|Program|Name');
  assert.deepEqual(PERF.unitTarget(name, d), { path: '|Tracks|0|Object|Program|Name', kind: 'string', value: name.get(d) });
  // a routing row: the path of its routing (its destination's i-th modulation), none for an empty row
  const rows = PERF.params.filter((p) => p.meta?.route && p.key.endsWith('.src'));
  const used = rows.find((p) => p.unitPathOf(d));
  if (used) assert.match(used.unitPathOf(d), /\|\d+\|Source$/);
  assert.ok(rows.some((p) => p.unitPathOf(d) === null));
});

test('modwave category: the unit\'s list on the Performance and Program cards; another name stays', async () => {
  const { categoryNames } = await import('../js/devices/defs/korg-modwave-categories.js');
  for (const [o, type, group] of [[PERF, 5, 'Performance'], [PROG, 4, 'Program']]) {
    const p = o.params.find((x) => x.key === 'category');
    assert.equal(p.group, group);
    assert.deepEqual(p.options, categoryNames(type).map((n, i) => [i, n]));
    const d = o.init();
    const m0 = M.model(d);
    m0.info.instrument_main_category = ['Bass', 'Keep Me'];
    M.commit(d, m0);
    assert.equal(p.get(d), categoryNames(type).indexOf('Bass'));
    p.set(d, categoryNames(type).indexOf('Pad'));
    assert.deepEqual([...M.model(d).info.instrument_main_category], ['Pad', 'Keep Me'], 'the rest of the list kept');
    const m1 = M.model(d);
    m1.info.instrument_main_category = ['Not A Category'];
    M.commit(d, m1);
    assert.equal(p.get(d), 1000);
    assert.deepEqual(p.dynamic(d).options.at(-1), [1000, 'Not A Category']);
    const before = d.slice();
    p.set(d, p.get(d));
    assert.ok(same(d, before), 'set to what it is: nothing written');
    assert.equal(o.unitTarget(p, d), null, 'no object of its own in the edit buffer');
  }
});

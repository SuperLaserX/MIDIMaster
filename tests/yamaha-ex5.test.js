// Yamaha EX5 / EX5R / EX7 (yamaha-ex5.js and the EX family layer yamaha-ex-*.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

import { readParam, writeParam } from '../js/core/model/memmap.js';
import { unpack7, pack7, exBulk, exParam, exRequest, parseExBulk, parseExParam, EX_ID } from '../js/devices/defs/yamaha-ex-sysex.js';
import { initVoice, voiceFromBulk, voiceToBulk, voiceName, COMMON, ELEMENT, VOICE_SIZE } from '../js/devices/defs/yamaha-ex-voice.js';
import def, { voiceObj, paramMsg, B124, withoutB124 } from '../js/devices/defs/yamaha-ex5.js';

const BACKUP = 're/ex5/backup/2026-11-30';
const ctx = { deviceId: 0, channel: 0, data: {} };

test('EX: 7-to-8 packing, bulk, request and parameter change', () => {
  const u = Uint8Array.from({ length: 20 }, (_, i) => (i * 37) & 0xff);
  const p = pack7(u);
  assert.equal(p.length, 24, 'three groups of 7 + 1');
  assert.ok(p.every((b) => b < 0x80));
  assert.deepEqual(Array.from(unpack7(p).subarray(0, 20)), Array.from(u));
  // the unit's own message: F0 43 00 5B 01 18 10 00 00 ... (count 152, address, checksum)
  const m = exBulk(0, EX_ID, [0x10, 0, 0], p);
  const b = parseExBulk(m);
  assert.ok(b.ok);
  assert.deepEqual(b.addr, [0x10, 0, 0]);
  assert.deepEqual(exRequest(0, EX_ID, [0x53, 0, 5]), [0xf0, 0x43, 0x20, 0x5b, 0x53, 0x00, 0x05, 0xf7]);
  assert.deepEqual(exParam(0, EX_ID, [0x60, 0, 0x0d], 0x80, 3), [0xf0, 0x43, 0x10, 0x5b, 0x60, 0x00, 0x0d, 0x00, 0x01, 0x00, 0xf7]);
  assert.equal(parseExParam(exParam(0, EX_ID, [0x40, 0, 0x0d], 100, 2)).value, 100);
});

test('EX: INIT VOICE from the firmware and the voice codec', () => {
  const d = initVoice();
  assert.equal(d.length, VOICE_SIZE);
  assert.equal(voiceName(d), 'Init Voice');
  assert.equal(d[14], 1, 'element 1 on');
  const bulk = voiceToBulk(d);
  assert.equal(bulk.length, COMMON + ELEMENT, 'only element 1 goes into the bulk');
  assert.deepEqual(Array.from(voiceFromBulk(bulk)), Array.from(d));
});

test('EX: every normal voice of the unit\'s backup decodes and encodes byte for byte', { skip: !existsSync(BACKUP) }, () => {
  let n = 0;
  let cleared = 0;
  for (const f of readdirSync(BACKUP).filter((x) => x.startsWith('voice-'))) {
    const raw = Array.from(readFileSync(`${BACKUP}/${f}`));
    const b = parseExBulk(raw);
    assert.ok(b.ok, f);
    const u = unpack7(b.raw);
    const d = voiceFromBulk(u);
    if (!d) continue; // drum kits: a later stage
    n++;
    const back = voiceToBulk(d);
    assert.deepEqual(Array.from(back), Array.from(u.subarray(0, back.length)), f);
    // and the editor's message equals the unit's apart from the padding byte the unit leaves out and bit 7 of AWM
    // element byte 124, which it does not send (stage 8: the EX5 STORE would turn it into B/C Random Sens 7)
    const m = voiceObj.toSyx(d, ctx)[0];
    const mb = parseExBulk(m);
    const sent = unpack7(mb.raw);
    const diff = Array.from(back.keys()).filter((i) => sent[i] !== back[i]);
    assert.ok(diff.every((i) => back[i] - sent[i] === 0x80 && (i - COMMON) % ELEMENT === B124), `${f}: ${diff}`);
    if (diff.length) cleared++;
    else assert.deepEqual(Array.from(mb.raw.subarray(0, b.raw.length)), Array.from(b.raw), f);
  }
  assert.equal(n, 503);
  assert.equal(cleared, 42, 'the 4-element voices with bit 7 of element 4 byte 124');
});

test('EX5 voice object: every byte of the 764 covered once, every parameter sends its own change', () => {
  const v = voiceObj;
  const seen = new Uint8Array(v.size);
  for (const p of v.params) {
    if (p.virtual || p.engine) continue; // a screen value made of other parameters (DCF1 Type); another engine's view of the bytes (VL)
    const mask = (p.size || 1) > 1 ? 0xff : (((1 << (p.bits || 8)) - 1) << (p.shift || 0)) & 0xff;
    for (let i = 0; i < (p.size || 1); i++) {
      assert.equal(seen[p.offset + i] & mask, 0, `${p.key} overlaps`);
      seen[p.offset + i] |= mask;
    }
  }
  const gaps = [];
  seen.forEach((m, i) => { if (m !== 0xff) gaps.push(`${i}:${m.toString(16)}`); });
  assert.deepEqual(gaps, [], 'bytes not covered');
  const d = initVoice();
  for (const p of v.params) {
    if (p.readOnly) continue;
    const out = p.whole ? v.sendParam(p, readParam(d, p), d, ctx) : paramMsg(p, readParam(d, p), ctx);
    assert.ok(out?.length, `${p.key} sends`);
  }
});

test('EX5 voice: parameter change addresses as measured on the unit (2026-11-30 sweep)', () => {
  const addr = (key) => voiceObj.params.find((p) => p.key === key).pc.addr.map((x) => x.toString(16).padStart(2, '0')).join(' ');
  assert.equal(addr('revType'), '40 00 13');
  assert.equal(addr('insType'), '40 00 3b', 'byte 59 bits 3-4');
  assert.equal(addr('insSType'), '40 00 3d', 'bytes 60-76 at address + 1 (3C is the voice type)');
  assert.equal(addr('fdspPan'), '40 00 4d');
  assert.equal(addr('insLType'), '40 00 4f', 'bytes 77-135 at address + 2 (4E sets nothing)');
  assert.equal(addr('fdspP11'), '40 01 00');
  assert.equal(addr('portSw'), '40 01 10');
  assert.equal(addr('portTime'), '40 01 11');
  assert.equal(addr('pbUp'), '50 00 4a');
  assert.equal(addr('arpOn'), '50 00 5e');
  assert.equal(addr('arpType'), '50 00 5f');
  assert.equal(addr('arpTempo'), '50 00 62');
  assert.equal(addr('e3_5_02'), '60 02 02', 'element 3 volume: ee = the element slot');
  assert.equal(addr('e1_6_18'), '70 00 18');
  // a 16-bit effect value: high then low
  const d = initVoice();
  const out = voiceObj.sendParam(voiceObj.params.find((p) => p.key === 'choP3'), 5, d, ctx);
  assert.equal(out.length, 2);
  assert.deepEqual(out.map((m) => m[6]), [0x2c, 0x2d], 'chorus parameter 3: 40 00 2C (H), 2D (L)');
  // the element switches and the static filter type: the whole voice
  for (const key of ['e2on', 'e1_6_3c', 'e1_5_01']) {
    const p = voiceObj.params.find((x) => x.key === key);
    assert.ok(p.whole, key);
    assert.equal(voiceObj.sendParam(p, 1, d, ctx)[6], 0x40, `${key}: a voice bulk to the edit buffer`);
  }
});

test('EX5 voice translator: same family exact, others by the shared model', () => {
  const d = initVoice();
  d[13] = 99;
  const c = voiceObj.toCommon(d);
  assert.equal(c.name, 'Init Voice');
  assert.deepEqual(Array.from(voiceObj.fromCommon(c).data), Array.from(d));
  const r = voiceObj.fromCommon({ model: 1, name: 'From JV', amp: { level: 0.5, env: { attack: 0, decay: 0.5, sustain: 1, release: 0.2 } }, voice: { mode: 'mono', bendUp: 12, bendDown: -12 } });
  assert.equal(voiceName(r.data), 'From JV');
  assert.equal(r.data[212], 64 + 12);
  assert.equal((r.data[136] >> 4) & 1, 0, 'AWM mono');
  assert.ok(r.report.approximated.length);
});

// ---- stage 2: the value texts of the EX5's own screens (tools/yamaha/ex5_texts.mjs -> yamaha-ex-fw.js)
import { FR30 } from '../tools/yamaha/fr30.mjs';
import { dcf1Type } from '../js/devices/defs/yamaha-ex-awm.js';
import { EFFECTS, DCF1_TYPES, SF_TYPES, WAVES, CATEGORIES, waveText, vcDestText, arpText } from '../js/devices/defs/yamaha-ex-texts.js';

const ROM = 're/ex5/img/ex5_main_v111.bin';

test('EX5 firmware: the FR30 emulator runs the main ROM value formatters', { skip: !existsSync(ROM) }, () => {
  const cpu = new FR30(readFileSync(ROM));
  assert.equal(cpu.str(cpu.call(0x2d78a0, [9])), 'boost 6dB', 'static filter type 9 (a table)');
  assert.equal(cpu.str(cpu.call(0x2d64ac, [-3])).trim(), '- 3', 'a signed value (sprintf)');
  // the reverb time: a float table through the soft float library and sprintf %5.1f
  cpu.mem.set(readFileSync(ROM).subarray(0x29f95c - 0x200000, 0x29f95c - 0x200000 + 0x6a80), 0x7543a4);
  assert.equal(cpu.str(cpu.call(0x2d8488, [0])).trim(), '0.3 s');
  assert.equal(cpu.str(cpu.call(0x2d8166, [3])).trim(), '0.3 ms');
});

test('EX5 value texts: effect types, filter types, waves, VC destinations, arpeggios from the firmware', () => {
  assert.deepEqual([EFFECTS.reverb.length, EFFECTS.chorus.length, EFFECTS.insS.length, EFFECTS.insL.length, EFFECTS.fdsp.length], [13, 18, 25, 80, 10]);
  assert.equal(EFFECTS.reverb[1].name, 'Rev Hall 1');
  assert.deepEqual(EFFECTS.reverb[1].params[0].slice(0, 4), [0, 'Reverb Time', 0, 69]);
  assert.deepEqual(DCF1_TYPES, ['LPF24A', 'LPF24D', 'LPF18', 'LPF12', 'LPF 6', 'HPF', 'BPF', 'BEF', 'thru']);
  assert.equal(SF_TYPES[11], 'boost18dB');
  assert.equal(WAVES.length, 420);
  assert.deepEqual(CATEGORIES[1], ['Pf', 'Piano']);
  assert.equal(waveText(0, 1), '0001 Pf:Grnd1');
  assert.equal(waveText(0, 259), '0259 Wv:Digi04', 'the data list: 259 Wv Digi04');
  assert.equal(arpText(0), '001:PRE UpOct1');
  const d = initVoice();
  assert.equal(vcDestText(d, 0), '001:COM Volume');
  assert.equal(vcDestText(d, 255), '000: --off--');
  d[60] = 1; // Insertion-S Chorus 1: EF1 destinations named by its parameters
  assert.equal(vcDestText(d, 4), '005:EF1 LFO Freq');
  // the voice object: a type picks its parameter names
  const p = voiceObj.params.find((x) => x.key === 'revP1');
  assert.equal(p.dynamic(initVoice()).label, 'Reverb Time');
  assert.equal(p.dynamic(initVoice()).format(18), '2.1 s');
});

test('EX5 DCF1 Type: the firmware setter (3642A0) and getter (3644D0) agree for the nine types', () => {
  const d = initVoice();
  const p = voiceObj.params.find((x) => x.key === 'e1_dcf1');
  for (let k = 0; k < 9; k++) {
    writeParam(d, p, k);
    assert.equal(dcf1Type(d, COMMON), k, DCF1_TYPES[k]);
    assert.equal(readParam(d, p), k);
  }
  assert.equal(d[COMMON + 89] & 15, 8, 'thru: filter 1 bits 1000');
});

test('EX5 factory voices: every value has its firmware text, apart from the values beyond the firmware ranges', { skip: !existsSync(BACKUP) }, () => {
  const beyond = new Set();
  for (const f of readdirSync(BACKUP).filter((x) => x.startsWith('voice-'))) {
    const b = parseExBulk(Array.from(readFileSync(`${BACKUP}/${f}`)));
    const d = voiceFromBulk(unpack7(b.raw));
    if (!d) continue;
    for (const p of voiceObj.params) {
      if (p.readOnly) continue;
      if (p.section?.startsWith('el') && !((d[14] >> (+p.section.slice(2) - 1)) & 1)) continue;
      const q = { ...p, ...(p.dynamic ? p.dynamic(d) : {}) };
      if (q.hidden) continue;
      const v = readParam(d, p);
      const t = q.options?.find((o) => o[0] === v)?.[1] ?? (q.format ? q.format(v) : String(v));
      assert.ok(typeof t === 'string' && t.length, `${f} ${p.key}`);
      if (/beyond the range/.test(t)) beyond.add(p.key.replace(/^e\d_/, 'e_'));
    }
  }
  // documented in docs/devices/yamaha-ex5.md "Factory values beyond the firmware ranges"
  // (stage 5: element 2 of the AN-layer voices with two AN elements shows the AN view: their bytes no longer count as
  // AWM values beyond the ranges, e.g. the "FEG 2nd Rate up to 255")
  assert.deepEqual([...beyond].sort(), ['choP6', 'choP7', 'choP8', 'choP9', 'e_5_11', 'e_5_16', 'e_5_34', 'e_5_35', 'e_5_45', 'e_5_4f', 'e_5_57',
    'e_6_08', 'e_6_09', 'e_6_22', 'e_6_2b', 'e_6_36', 'fdspP1', 'fdspP4', 'fdspP5', 'insSP6']);
});

test('EX5 AN voice: element 1 (and element 2 of an AN-layer voice) shows the AN element (measured layout, AN screen labels, every factory value texted)', { skip: !existsSync(BACKUP) }, () => {
  const an = voiceObj.params.filter((p) => p.engine === 'an' && p.section === 'el1');
  assert.equal(an.length, 85);
  const an2 = voiceObj.params.filter((p) => p.engine === 'an' && p.section === 'el2');
  assert.equal(an2.length, 85);
  assert.deepEqual(an2.find((x) => x.label === 'Cutoff Freq').pc.addr, [0x70, 0x01, 0x08], 'element slot 2');
  let two = 0;
  for (const f of readdirSync(BACKUP).filter((x) => x.startsWith('voice-'))) {
    const d = voiceFromBulk(unpack7(parseExBulk(Array.from(readFileSync(`${BACKUP}/${f}`))).raw));
    if (!d || (d[COMMON + ELEMENT] & 7) !== 2 || !(d[14] & 2)) continue;
    two++;
    assert.equal(!!voiceObj.params.find((x) => x.key === 'e2_5_02').dynamic(d).hidden, true, `${f}: AWM view of element 2 hidden`);
    for (const q of an2) {
      const v = readParam(d, q);
      const t = q.options?.find((o) => o[0] === v)?.[1] ?? q.format(v);
      assert.ok(t && !/beyond/.test(t), `${f} element 2 ${q.label}: ${t}`);
    }
  }
  assert.equal(two, 21, 'the AN-layer voices with two AN elements');
  const p = (label) => an.find((x) => x.label === label);
  // labels from the AN pages, bytes from the sweep (Int1 006): VCO1 Wave byte 40, Cutoff Freq byte 80
  assert.equal(p('VCO1 Wave').offset, COMMON + 40);
  assert.equal(p('Cutoff Freq').offset, COMMON + 80);
  assert.deepEqual(paramMsg(p('Cutoff Freq'), 100, ctx), [0xf0, 0x43, 0x10, 0x5b, 0x70, 0x00, 0x08, 0x00, 0x00, 0x64, 0xf7]);
  assert.deepEqual([p('Coarse Tune').min, p('Coarse Tune').max], [40, 88], 'the unit keeps it at -24..+24');
  let n = 0;
  for (const f of readdirSync(BACKUP).filter((x) => x.startsWith('voice-'))) {
    const d = voiceFromBulk(unpack7(parseExBulk(Array.from(readFileSync(`${BACKUP}/${f}`))).raw));
    if (!d) continue;
    const isAn = (d[COMMON] & 7) === 2;
    assert.equal(!!voiceObj.params.find((x) => x.key === 'e1_5_02').dynamic(d).hidden, isAn || (d[COMMON] & 7) === 1, f);
    if (!isAn) { assert.equal(an[0].dynamic(d).hidden, true); continue; }
    n++;
    for (const q of an) {
      const v = readParam(d, q);
      const t = q.options?.find((o) => o[0] === v)?.[1] ?? q.format(v);
      assert.ok(t && !/beyond/.test(t), `${f} ${q.label}: ${t}`);
    }
  }
  assert.equal(n, 66);
});

// ---------------------------------------------------------------- drum voices (stage 4)
import { drumObj, drumParams } from '../js/devices/defs/yamaha-ex5.js';
import { drumFromBulk, drumToBulk, initDrum, sampleText, DRUM_SIZE } from '../js/devices/defs/yamaha-ex-drum.js';
import { drumToCommon, drumFromCommon } from '../js/devices/defs/yamaha-ex-translate.js';

const drumKits = () => readdirSync(BACKUP).filter((x) => x.startsWith('voice-')).map((f) => [f, unpack7(parseExBulk(Array.from(readFileSync(`${BACKUP}/${f}`))).raw)]).filter(([, u]) => (u[59] & 7) === 6);

test('EX drum voices: the nine factory kits decode and encode byte for byte, every value with its firmware text', { skip: !existsSync(BACKUP) }, () => {
  const kits = drumKits();
  assert.equal(kits.length, 9);
  for (const [f, u] of kits) {
    const d = drumFromBulk(u);
    assert.equal(d.length, DRUM_SIZE);
    assert.deepEqual(Array.from(drumToBulk(d)), Array.from(u.subarray(0, 236 + u[14] * 132)), f);
    const m = parseExBulk(drumObj.toSyx(d, ctx)[0]);
    assert.ok(m.ok);
    for (const p of drumParams) {
      if (p.readOnly || p.group === 'Other bits') continue;
      const q = { ...p, ...(p.dynamic?.(d) || {}) };
      if (q.hidden) continue;
      const t = q.format ? q.format(readParam(d, q)) : '';
      // one factory key holds pan 0 (the drum pan is 1-127)
      if (/beyond/.test(t)) assert.ok(q.label === 'Pan' && readParam(d, q) === 0, `${f} ${q.key} ${t}`);
    }
  }
  assert.equal(sampleText(0, 1411), '1411 Pc:CongaL.1', 'the drum list name of Pre2 123 key E3');
});

test('EX drum key: every byte of a key covered once; changes go as 60 kk al / 70 kk al or as the whole voice', () => {
  for (const k of [0, 1, 127]) {
    const seen = new Uint8Array(132);
    const base = 236 + k * 132;
    for (const p of drumParams.filter((x) => x.section === `k${k + 1}` && !x.virtual)) {
      const mask = (p.size || 1) > 1 ? 0xff : (((1 << (p.bits || 8)) - 1) << (p.shift || 0)) & 0xff;
      for (let i = 0; i < (p.size || 1); i++) {
        assert.equal(seen[p.offset - base + i] & mask, 0, `${p.key} overlaps`);
        seen[p.offset - base + i] |= mask;
      }
    }
    assert.ok(seen.every((m) => m === 0xff), `key ${k + 1} fully covered`);
  }
  const d = initDrum();
  const level = drumParams.find((p) => p.key === 'k2_02');
  assert.deepEqual(drumObj.sendParam(level, 100, d, ctx), [0xf0, 0x43, 0x10, 0x5b, 0x60, 0x01, 0x02, 0x00, 0x00, 0x64, 0xf7], 'key slot 2 = ee 01 (measured)');
  // measured on the drum Wave page: Start Offset = key bytes 62-63 (60 kk 51), Loop Length Offset = 64-65 (60 kk 53)
  const start = drumParams.find((p) => p.key === 'k1_start');
  assert.equal(start.offset, 236 + 62);
  assert.deepEqual(drumObj.sendParam(start, 1000, d, ctx).slice(4, 10), [0x60, 0x00, 0x51, 0x00, 0x07, 0x68], 'Start Offset at 60 kk 51');
  const loop = drumParams.find((p) => p.key === 'k1_loop');
  assert.equal(loop.offset, 236 + 64);
  assert.deepEqual(drumObj.sendParam(loop, 5, d, ctx).slice(4, 10), [0x60, 0x00, 0x53, 0x00, 0x00, 0x05], 'Loop Length Offset at 60 kk 53');
  assert.ok(drumParams.find((p) => p.key === 'k1_b60')?.readOnly, 'bytes 60-61 kept as stored');
  // a parameter change from the unit lands on its field
  const back = drumObj.receive(exParam(0, EX_ID, [0x60, 1, 0x0e], 30, 3), d, ctx);
  assert.equal(back[236 + 132 + 9], 30);
});

test('EX drum translator: same family exact, the shared rhythm model keeps notes, levels and pans', { skip: !existsSync(BACKUP) }, () => {
  const [, u] = drumKits()[0];
  const d = drumFromBulk(u);
  const c = drumToCommon(d);
  assert.equal(c.kind, 'rhythm');
  assert.equal(c.notes.length, u[14]);
  assert.deepEqual(Array.from(drumFromCommon(c).data), Array.from(d));
  const other = drumFromCommon({ ...c, extra: undefined });
  assert.equal(other.data[14], u[14]);
  for (let k = 0; k < u[14]; k++) assert.equal(other.data[236 + k * 132 + 9], d[236 + k * 132 + 9]);
});

// ---------------------------------------------------------------- performances (stage 4)
import { perfObj, perfParams } from '../js/devices/defs/yamaha-ex5.js';
import { PERF_SIZE, PART_SIZE, initPerf, partGet, partBase } from '../js/devices/defs/yamaha-ex-perf.js';
import { perfToCommon, perfFromCommon } from '../js/devices/defs/yamaha-ex-translate.js';

test('EX performances: every byte covered once; the 128 factory performances decode with their firmware texts', { skip: !existsSync(BACKUP) }, () => {
  const seen = new Uint8Array(PERF_SIZE);
  for (const p of perfParams) {
    if (p.virtual) continue;
    if (p.hl !== undefined) { seen[p.offset] |= 0xff; seen[p.offset + 1] |= 0xff; continue; }
    const mask = (p.size || 1) > 1 ? 0xff : (((1 << (p.bits || 8)) - 1) << (p.shift || 0)) & 0xff;
    for (let i = 0; i < (p.size || 1); i++) {
      assert.equal(seen[p.offset + i] & mask, 0, `${p.key} overlaps`);
      seen[p.offset + i] |= mask;
    }
  }
  const gaps = [];
  seen.forEach((m, i) => { if (m !== 0xff) gaps.push(i); });
  assert.deepEqual(gaps, []);
  let beyond = 0;
  for (const f of readdirSync(BACKUP).filter((x) => x.startsWith('perf-'))) {
    const raw = Array.from(readFileSync(`${BACKUP}/${f}`));
    const d = perfObj.fromSyx([raw]);
    assert.equal(d.length, PERF_SIZE);
    // the editor's store message carries the unit's data exactly
    const m = parseExBulk(perfObj.slots.store(0, 0, ctx, d)[0]);
    assert.deepEqual(Array.from(unpack7(m.raw).subarray(0, PERF_SIZE)), Array.from(unpack7(parseExBulk(raw).raw).subarray(0, PERF_SIZE)), f);
    for (const p of perfParams) {
      if (p.readOnly || p.group === 'Other bits') continue;
      const q = { ...p, ...(p.dynamic?.(d) || {}) };
      if (q.hidden) continue;
      if (/beyond/.test(q.format ? q.format(readParam(d, q)) : '')) beyond++;
    }
  }
  // a handful of factory values beyond the firmware ranges (PB Lower, Arp Tempo, the selected flags in one name)
  assert.ok(beyond < 16, `${beyond} values beyond the ranges`);
});

test('EX performance: edit buffer messages, live parameter changes and their receipt', () => {
  const d = initPerf();
  assert.equal(perfObj.toSyx(d, ctx).length, 17, 'common + 16 parts');
  const vol = perfParams.find((p) => p.key === 'p3_07');
  assert.deepEqual(perfObj.sendParam(vol, 90, d, ctx), [0xf0, 0x43, 0x10, 0x5b, 0x33, 0x00, 0x07, 0x00, 0x5a, 0xf7]);
  // a switch of a control set: the EX5 ignores parameter changes there (measured), so the whole part goes
  const sw = perfParams.find((p) => p.key === 'p0_sw0_3');
  const e = Uint8Array.from(d);
  writeParam(e, sw, 1);
  const pm = parseExBulk(perfObj.sendParam(sw, 1, e, ctx));
  assert.deepEqual(pm.addr, [0x30, 0, 0], 'part 1 bulk');
  assert.equal(unpack7(pm.raw)[25] & 4, 4, 'PB low byte (sets 1-8) bit 2 = set 3');
  // Arp Tempo: a parameter change up to 127, the common bulk above (measured: the change stops at 127)
  const tempo = perfParams.find((p) => p.key === 'common_75');
  const t = Uint8Array.from(d);
  writeParam(t, tempo, 200);
  const tb = parseExBulk(perfObj.sendParam(tempo, 200, t, ctx));
  assert.deepEqual(tb.addr, [0x10, 0, 0]);
  assert.equal(unpack7(tb.raw)[99], 200);
  assert.deepEqual(perfObj.sendParam(tempo, 100, t, ctx), [0xf0, 0x43, 0x10, 0x5b, 0x10, 0x00, 0x75, 0x00, 0x64, 0xf7]);
  // the data list reserve rows the unit stores (measured): read only, kept as stored
  for (const k of ['common_38', 'common_39', 'common_3a', 'p0_6c']) assert.ok(perfParams.find((p) => p.key === k)?.readOnly, k);
  // the edit buffer flags (bit 7 of part bytes 11 / 12) are cleared on receipt
  const fl = Uint8Array.from(d.subarray(partBase(2), partBase(2) + PART_SIZE));
  fl[11] |= 0x80; fl[12] |= 0x80;
  const rf = perfObj.receive(exBulk(0, EX_ID, [0x32, 0, 0], pack7(fl)), d, ctx);
  assert.equal(rf[partBase(2) + 11], d[partBase(2) + 11]);
  assert.equal(rf[partBase(2) + 12], d[partBase(2) + 12]);
  const ch = perfObj.receive(exParam(0, EX_ID, [0x35, 0x00, 0x6d], 9, 2), d, ctx);
  assert.equal(partGet(ch, 5, 0x6d), 9);
  assert.equal(perfObj.multi.count, 16);
});

test('EX performance translator: same family exact; parts carry channel, level, pan and limits', { skip: !existsSync(BACKUP) }, () => {
  const d = perfObj.fromSyx([Array.from(readFileSync(`${BACKUP}/perf-001.syx`))]);
  const c = perfToCommon(d);
  assert.equal(c.kind, 'performance');
  assert.equal(c.parts.length, 16);
  assert.deepEqual(Array.from(perfFromCommon(c).data), Array.from(d));
  const o = perfFromCommon({ ...c, extra: undefined });
  for (let p = 0; p < 16; p++) for (const n of [0x6d, 0x07, 0x6f, 0x70]) assert.equal(partGet(o.data, p, n), partGet(d, p, n), `part ${p + 1} ${n}`);
});

// ---------------------------------------------------------------- stage 5: Branch Library, complete dump
test('EX Branch Library: performances as items (memory, or the edit buffer blocks as one); the complete dump plan', { skip: !existsSync(BACKUP) }, () => {
  const mem = Array.from(readFileSync(`${BACKUP}/perf-001.syx`));
  const [it] = def.libraryItems([mem]);
  assert.equal(it.object, 'perf');
  assert.match(it.label, /PF-001/);
  const blocks = ['current-perf-common.syx', ...Array.from({ length: 16 }, (_, p) => `current-perf-part${String(p + 1).padStart(2, '0')}.syx`)].map((f) => Array.from(readFileSync(`${BACKUP}/${f}`)));
  const items = def.libraryItems(blocks);
  assert.equal(items.length, 1);
  assert.equal(items[0].object, 'perf');
  assert.equal(items[0].msgs.length, 17);
  assert.equal(items[0].data[PERF_SIZE - PART_SIZE + 11] & 0x80, 0, 'edit flags cleared');
  assert.ok(def.recognise(mem));
  // the complete dump: 128 performances, Int1 / Int2, 16 user VL voices, then the optional presets and edit buffers
  assert.equal(def.fullDump.length, 128 + 256 + 16 + 256 + 19);
  const s = def.fullDump.find((x) => x.label === 'VL272');
  assert.deepEqual(s.bytes(ctx), [0xf0, 0x43, 0x20, 0x57, 0x31, 0x00, 0x0f, 0xf7]);
  assert.ok(s.accept(Array.from(readFileSync(`${BACKUP}/vl-272.syx`))));
  assert.ok(!s.accept(Array.from(readFileSync(`${BACKUP}/vl-271.syx`))));
  assert.ok(def.fullDump.filter((x) => x.optional).every((x) => x.group));
});

test('EX identity: the member code names the model (EX5 33h, EX7 34h, EX5R 40h)', () => {
  const id = (m) => [0xf0, 0x7e, 0x00, 0x06, 0x02, 0x43, 0x00, 0x41, 0x02, m, 0x00, 0x00, 0x00, 0x7e, 0xf7];
  assert.equal(def.describeIdentity(id(0x33)), 'Yamaha EX5');
  assert.equal(def.describeIdentity(id(0x34)), 'Yamaha EX7');
  assert.equal(def.describeIdentity(id(0x40)), 'Yamaha EX5R');
  assert.equal(def.describeIdentity(id(0x35)), null);
});

// ---------------------------------------------------------------- stage 6: large kits, pacing, drum Store
import { drumKeyMsg, drumSendMsgs, panelStore, PACE, MAX_KEYS_AT_SPEED, REMOTE } from '../js/devices/defs/yamaha-ex5.js';

test('EX drum kits over 61 keys: the whole voice, then keys 62 on as element bulks, paced by def.gapAfter (checked on the unit)', () => {
  const d = initDrum();
  d[14] = 70;
  for (let k = 0; k < 70; k++) d[236 + k * 132 + 9] = 30 + k; // each key its own note
  const msgs = drumObj.sendAll.build(d, ctx);
  assert.equal(msgs.length, 1 + 70 - MAX_KEYS_AT_SPEED);
  assert.deepEqual(parseExBulk(msgs[0]).addr, [0x40, 0, 0]);
  assert.equal(unpack7(parseExBulk(msgs[0]).raw)[14], 70, 'the whole voice first (all 70 keys)');
  for (let i = 1; i < msgs.length; i++) {
    const b = parseExBulk(msgs[i]);
    const k = MAX_KEYS_AT_SPEED + i - 1;
    assert.ok(b.ok);
    assert.deepEqual(b.addr, [0x60, k, 0], `key ${k + 1} as element bulk 60 kk 00 (kk = the key slot)`);
    assert.deepEqual(Array.from(unpack7(b.raw).subarray(0, 132)), Array.from(d.subarray(236 + k * 132, 236 + (k + 1) * 132)));
  }
  assert.deepEqual(drumKeyMsg(ctx, d, 61), msgs[1]);
  d[14] = 61;
  assert.equal(drumSendMsgs(ctx, d).length, 1, 'up to 61 keys: the whole voice only');
  // def.gapAfter: from the start of a message to the next (the DIN time and what the unit does then)
  d[14] = 70;
  const din = (m) => (m.length / 3125) * 1000;
  assert.ok(def.gapAfter(msgs[0], ctx) >= din(msgs[0]) + PACE.bigDrum, 'a big kit: loaded before the element bulks');
  assert.ok(def.gapAfter(msgs[1], ctx) >= din(msgs[1]) + PACE.element);
  d[14] = 10;
  assert.ok(def.gapAfter(drumSendMsgs(ctx, d)[0], ctx) >= PACE.drum);
  const v = voiceObj.sendAll.build(initVoice(), ctx);
  assert.ok(def.gapAfter(v, ctx) >= din(v) + PACE.voice);
  assert.equal(def.gapAfter([0xc0, 5], ctx), PACE.program);
  assert.equal(def.gapAfter([0xb0, 7, 100], ctx), 0);
  assert.equal(def.gapAfter(exParam(0, EX_ID, [0x40, 0, 0], 65, 2), ctx), 0, 'parameter changes: no pause');
});

test('EX drum Store: through the EX5 own STORE by remote keys (slot selected first), Internal banks only (checked on Int1 128)', () => {
  const d = initDrum();
  d[14] = 64;
  const s = drumObj.slots;
  assert.ok(s.writable(2) && s.writable(3) && !s.writable(0) && !s.writable(1));
  const m = s.store(2, 127, ctx, d);
  const key = (k, on) => [0xf0, 0x43, 0x10, 0x5b, 0x0a, 0x00, k, on, 0xf7];
  const pair = (k) => [key(k, 1), key(k, 0)];
  assert.deepEqual(m.slice(0, 6), [...pair(REMOTE.EXIT), ...pair(REMOTE.EXIT), ...pair(REMOTE.VOICE)], 'Voice mode play page');
  assert.deepEqual(m.slice(6, 9), [[0xb0, 0, 63], [0xb0, 32, 2], [0xc0, 127]], 'Internal 1 voice 128 selected: the STORE page offers it');
  assert.deepEqual(m.slice(9, 9 + 4), drumSendMsgs(ctx, d), 'the kit into the edit buffer (64 keys: + 3 element bulks)');
  assert.deepEqual(m.slice(13), [...pair(REMOTE.STORE), ...pair(REMOTE.ENTER), ...pair(REMOTE.INC), ...pair(REMOTE.EXIT)]);
  assert.equal(def.gapAfter(key(REMOTE.INC, 0), ctx), PACE.store, 'YES released: the unit stores');
  assert.equal(def.gapAfter(key(REMOTE.STORE, 1), ctx), PACE.key);
  assert.deepEqual(panelStore({ ...ctx, channel: 3 }, 3, 0, []).slice(6, 9), [[0xb3, 0, 63], [0xb3, 32, 3], [0xc3, 0]], 'the voice channel');
});

// ---------------------------------------------------------------- stage 7: a dump sent back (def.rewriteOnSend)
const bfile = (f) => Array.from(readFileSync(`${BACKUP}/${f}`));
const remoteKey = (dev, k, on) => [0xf0, 0x43, 0x10 | dev, 0x5b, 0x0a, 0x00, k, on, 0xf7];
const presses = (dev, ...ks) => ks.flatMap((k) => [remoteKey(dev, k, 1), remoteKey(dev, k, 0)]);
/** The length of a voice's data: the common block and the elements (drum keys) its header says it has. */
const dataLen = (u) => COMMON + ((u[59] & 7) === 6 ? u[14] : [0, 1, 2, 3].filter((e) => (u[14] >> e) & 1).length) * ELEMENT;

test('EX Branch Library send-back: each voice bulk to Internal 1 / 2 becomes the EX5 STORE of its slot (def.rewriteOnSend; checked on the unit)', { skip: !existsSync(BACKUP) }, () => {
  const c = { deviceId: 2, channel: 4, data: {} }; // the unit's Device No and voice channel now, not the dump's
  let voices = 0;
  let kits = 0;
  let cleared = 0;
  for (const f of readdirSync(BACKUP).filter((x) => /^voice-int[12]-\d{3}\.syx$/.test(x))) {
    const m = bfile(f);
    const b = parseExBulk(m);
    const u = unpack7(b.raw);
    const out = def.rewriteOnSend(m, c);
    assert.ok(out, f);
    assert.deepEqual(out.slice(0, 6), presses(2, REMOTE.EXIT, REMOTE.EXIT, REMOTE.VOICE), `${f}: Voice mode play page`);
    assert.deepEqual(out.slice(6, 9), [[0xb4, 0, 63], [0xb4, 32, b.addr[0] === 0x53 ? 2 : 3], [0xc4, b.addr[2]]], `${f}: its own slot selected on the voice channel`);
    assert.deepEqual(out.slice(-8), presses(2, REMOTE.STORE, REMOTE.ENTER, REMOTE.INC, REMOTE.EXIT), `${f}: STORE, ENTER, INC/YES, EXIT`);
    const body = out.slice(9, -8);
    const whole = parseExBulk(body[0]);
    assert.ok(whole.ok && whole.dev === 2, f);
    assert.deepEqual(whole.addr, [0x40, 0, 0], `${f}: the voice into the edit buffer`);
    const n = dataLen(u);
    // as dumped, apart from bit 7 of AWM element byte 124 (stage 8: the EX5 STORE would make it B/C Random Sens 7)
    const want = Uint8Array.from(u.subarray(0, n));
    if ((u[59] & 7) !== 6) for (let at = COMMON; at + ELEMENT <= n; at += ELEMENT) if ((want[at] & 7) === 0) want[at + B124] &= 0x7f;
    if (want.some((x, i) => x !== u[i])) cleared++;
    assert.deepEqual(Array.from(unpack7(whole.raw).subarray(0, n)), Array.from(want), `${f}: the voice data as dumped`);
    if ((u[59] & 7) === 6) {
      kits++;
      assert.equal(body.length, 1 + Math.max(0, u[14] - MAX_KEYS_AT_SPEED), `${f}: a kit over 61 keys with its element bulks`);
      assert.deepEqual(body, drumSendMsgs(c, drumFromBulk(u)), f);
    } else {
      voices++;
      assert.equal(body.length, 1, f);
    }
    for (const x of out) assert.equal(def.skipOnSend(x, c), null, `${f}: nothing of the store is left out`);
  }
  assert.equal(voices + kits, 256);
  assert.equal(kits, 3, 'Alien Kit, FX Kit, Street Kit');
  assert.equal(cleared, 16, 'the internal 4-element voices with bit 7 of element 4 byte 124');
});

test('EX Branch Library send-back: the rest goes as it is; left out only damaged bank voices and the presets (def.skipOnSend)', { skip: !existsSync(BACKUP) }, () => {
  for (const f of ['perf-001.syx', 'vl-257.syx', 'current-voice.syx', 'current-vl.syx', 'current-perf-common.syx', 'current-perf-part01.syx']) {
    assert.equal(def.rewriteOnSend(bfile(f), ctx), null, f);
    assert.equal(def.skipOnSend(bfile(f), ctx), null, f);
  }
  const pre = bfile('voice-pre2-123.syx');
  assert.equal(def.rewriteOnSend(pre, ctx), null);
  assert.match(def.skipOnSend(pre, ctx), /preset/, 'the presets are read only (the receiver ignores 51 / 52 00 nn)');
  const bad = bfile('voice-int1-001.syx');
  bad[40] ^= 1;
  assert.equal(def.rewriteOnSend(bad, ctx), null, 'checksum wrong');
  assert.match(def.skipOnSend(bad, ctx), /damaged/);
  const kit = unpack7(parseExBulk(bfile('voice-int2-126.syx')).raw);
  const short = exBulk(0, EX_ID, [0x54, 0, 125], pack7(kit.subarray(0, COMMON + 10 * ELEMENT)));
  assert.ok(parseExBulk(short).ok);
  assert.equal(def.rewriteOnSend(short, ctx), null, 'a kit with fewer keys than its header says');
  assert.match(def.skipOnSend(short, ctx), /damaged/);
  for (const why of [def.skipOnSend(pre, ctx), def.skipOnSend(bad, ctx)]) assert.ok(!/'/.test(why), why);
  // a kit over 61 keys to the edit buffer: the whole voice, then keys 62 on (stage 6), its bytes as dumped (flags too)
  const fx = unpack7(parseExBulk(bfile('voice-int2-127.syx')).raw);
  fx[11] |= 0x80;
  fx[12] |= 0x80;
  const eb = def.rewriteOnSend(exBulk(0, EX_ID, [0x40, 0, 0], pack7(fx)), ctx);
  assert.equal(eb.length, 1 + 105 - MAX_KEYS_AT_SPEED);
  assert.deepEqual(Array.from(unpack7(parseExBulk(eb[0]).raw).subarray(0, dataLen(fx))), Array.from(fx.subarray(0, dataLen(fx))));
  assert.deepEqual(parseExBulk(eb[1]).addr, [0x60, MAX_KEYS_AT_SPEED, 0]);
  // a smaller kit or a normal voice to the edit buffer: as it is
  const small = initDrum();
  small[14] = 20;
  assert.equal(def.rewriteOnSend(drumObj.toSyx(small, ctx)[0], ctx), null);
  assert.equal(def.rewriteOnSend(voiceObj.toSyx(initVoice(), ctx)[0], ctx), null);
});

test('EX Branch Library send-back through the Branch Library page: bank voices stored by the EX5 STORE, presets left out, the rest as it is', { skip: !existsSync(BACKUP) }, async () => {
  const { installFakeDom, settle, byText } = await import('./helpers/fakedom.js');
  const restoreDom = installFakeDom();
  try {
    const { librarianView } = await import('../js/devices/generic/views/librarian.js');
    const { getDevice } = await import('../js/devices/registry.js');
    const { MainLibrary, MemoryFolder, KvStore } = await import('../js/core/mainlib/store.js');
    const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
    const files = ['voice-int1-128.syx', 'voice-pre2-123.syx', 'voice-int2-126.syx', 'perf-001.syx'];
    const bytes = Uint8Array.from(files.flatMap(bfile));
    const entries = [{ id: 1, device: 'yamaha-ex5', name: 'EX5 voices', bytes, created: 1, notes: '' }];
    const sent = [];
    const c = { deviceId: 0, channel: 0, data: {} };
    const g = {
      entry: getDevice('yamaha-ex5'), def, ctx: c, connected: true, cannot: () => null,
      host: { library: { list: async () => entries }, shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: 2900 } } } },
      transport: { on: () => () => {} }, client: { s: { bytesPerSecond: 2900 }, send: async (b) => { sent.push(Array.from(b)); return { at: null }; } },
      loadedKeys: new Set(), objectData: {}, slotNames: {},
      error: (e) => { throw e; }, setObjectData() {}, nav() {}, job: null, on: () => () => {},
    };
    const toastBox = document.createElement('div');
    document.getElementById = (id) => (id === 'toasts' ? toastBox : null);
    const root = document.createElement('div');
    const view = librarianView(root, g);
    await settle();
    byText(byText(root, 'tr', 'EX5 voices'), 'button', 'Open').click();
    await settle();
    byText(root, 'button', 'Send selected').click();
    await settle(20);
    const expect = [...def.rewriteOnSend(bfile(files[0]), c), ...def.rewriteOnSend(bfile(files[2]), c), bfile(files[3])];
    assert.deepEqual(sent, expect, 'Int1 128 and the kit as EX5 STOREs, the preset left out, the performance as it is');
    assert.ok(!sent.some((m) => { const b = parseExBulk(m); return b && b.addr[0] >= 0x51 && b.addr[0] <= 0x54; }), 'no voice bulk to a bank goes out');
    assert.ok(toastBox.textContent.includes('Left out: 1 preset voice(s)'), toastBox.textContent);
    view.destroy();
  } finally {
    restoreDom();
  }
});

test('EX voice Store: through the EX5 own STORE (a bulk store keeps the slot size: measured)', () => {
  const v = initVoice();
  const m = voiceObj.slots.store(3, 5, ctx, v);
  assert.deepEqual(m.slice(6, 9), [[0xb0, 0, 63], [0xb0, 32, 3], [0xc0, 5]], 'Internal 2 voice 6 selected');
  assert.deepEqual(m[9], voiceObj.sendAll.build(v, ctx), 'the voice into the edit buffer');
  assert.deepEqual(m.slice(10).map((x) => x[6]), [0x27, 0x27, 0x13, 0x13, 0x17, 0x17, 0x14, 0x14], 'STORE, ENTER, INC/YES, EXIT');
  assert.ok(!voiceObj.slots.writable(0) && voiceObj.slots.writable(3));
});

// ---------------------------------------------------------------- stage 8: the store timing, AWM element byte 124
test('EX STORE pacing: the closing EXIT waits for the end of the store (measured: 1.6-1.9 s after YES)', () => {
  const key = (k, on) => [0xf0, 0x43, 0x10, 0x5b, 0x0a, 0x00, k, on, 0xf7];
  assert.ok(PACE.store >= 3000, 'a second after the store ends (the EX5 then sends the program change of the stored voice)');
  assert.equal(def.gapAfter(key(REMOTE.INC, 0), ctx), PACE.store);
  assert.equal(def.gapAfter(key(REMOTE.INC, 1), ctx), PACE.key, 'YES pressed: only released starts the store');
});

test('EX voice send: bit 7 of AWM element byte 124 is not sent (the EX5 STORE would make it B/C Random Sens 7)', { skip: !existsSync(BACKUP) }, () => {
  const u = unpack7(parseExBulk(Array.from(readFileSync(`${BACKUP}/voice-int1-001.syx`))).raw);
  const d = voiceFromBulk(u);
  const at = COMMON + 3 * ELEMENT + B124;
  assert.equal(d[at], 0x80, 'Grusin Split element 4 as the EX5 holds it');
  for (const m of [voiceObj.sendAll.build(d, ctx), voiceObj.toSyx(d, ctx)[0], voiceObj.slots.store(2, 0, ctx, d)[9], def.rewriteOnSend(Array.from(readFileSync(`${BACKUP}/voice-int1-001.syx`)), ctx)[9]]) {
    const s = unpack7(parseExBulk(m).raw);
    assert.equal(s[at], 0x00, 'B/C Random Sens 0 and Fc Random Sens 0 as before: the TG reads bits 4-6 and 0-2 only');
    assert.deepEqual(Array.from(s.subarray(0, at)), Array.from(u.subarray(0, at)));
  }
  assert.equal(d[at], 0x80, 'the editor data itself is kept');
  // only AWM elements: byte 124 of a VL or AN element is another field
  const vl = Uint8Array.from(d);
  vl[COMMON + 3 * ELEMENT] = (vl[COMMON + 3 * ELEMENT] & ~7) | 1;
  assert.equal(unpack7(parseExBulk(voiceObj.sendAll.build(vl, ctx)).raw)[at], 0x80);
  const e = withoutB124(initVoice());
  assert.deepEqual(Array.from(e), Array.from(initVoice()), 'nothing to clear: the same data');
});

test('EX5 Play: the program change is checked; when the EX5 ignores it the voice goes to the edit buffer (the user, 2026-12-02)', async () => {
  // a unit that takes program changes (Voice mode, receive program change on) or ignores them (as the user's did)
  const bulk = (name, addr) => { const d = initVoice(); for (let i = 0; i < 12; i++) d[i] = (name.padEnd(12).charCodeAt(i)); return exBulk(0, EX_ID, addr, pack7(voiceToBulk(d))); };
  const run = async (takesPc) => {
    const unit = { edit: bulk('Matrix', [0x40, 0, 0]) };
    const slot = bulk('Pulse Smack', [0x53, 0, 4]);
    const sent = [];
    const toasts = [];
    const api = {
      ctx: { deviceId: 0, channel: 0 },
      g: { client: { request: async (bytes) => {
        const addr = [bytes[4], bytes[5], bytes[6]];
        const raw = addr[0] === 0x40 ? unit.edit : addr[0] === 0x53 && addr[2] === 4 ? slot : null;
        if (!raw) throw new Error('no answer');
        return { raw: Uint8Array.from(raw) };
      } } },
      send: async (msgs) => {
        for (const m of msgs) {
          sent.push(Array.from(m));
          if (takesPc && (m[0] & 0xf0) === 0xc0) unit.edit = bulk('Pulse Smack', [0x40, 0, 0]);
          if (m[0] === 0xf0 && m[6] === 0x40) unit.edit = Uint8Array.from(m); // a voice bulk to the edit buffer
        }
      },
      toast: (t) => toasts.push(t),
    };
    await voiceObj.slots.play(api, 2, 4);
    return { sent, toasts, editName: voiceName(unpack7(parseExBulk(unit.edit).raw)) };
  };
  const taken = await run(true);
  assert.deepEqual(taken.sent, [[0xb0, 0, 63], [0xb0, 32, 2], [0xc0, 4]], 'the program change only');
  assert.equal(taken.editName, 'Pulse Smack');
  assert.deepEqual(taken.toasts, []);
  const ignored = await run(false);
  assert.equal(ignored.sent.length, 4, 'the program change, then the voice to the edit buffer');
  assert.deepEqual(ignored.sent[3].slice(0, 2), [0xf0, 0x43]);
  assert.deepEqual(ignored.sent[3].slice(6, 9), [0x40, 0, 0]);
  assert.equal(ignored.editName, 'Pulse Smack', 'the slot plays all the same');
  assert.equal(ignored.toasts.length, 1);
  assert.match(ignored.toasts[0], /Voice mode/);
  assert.equal(drumObj.slots.play, voiceObj.slots.play, 'the drum voice slots play the same way');
});

test('EX5 Play on a performance: checked the same way; ignored, the performance goes to its edit buffer', async () => {
  const named = (name) => { const d = initPerf(); for (let i = 0; i < 12; i++) d[i] = name.padEnd(12).charCodeAt(i); return d; };
  const run = async (takesPc) => {
    let edit = named('Init Perfrom');
    const sent = [];
    const toasts = [];
    const api = {
      ctx: { deviceId: 0, channel: 0 },
      request: async (bytes, match, decode) => {
        const addr = [bytes[4], bytes[5], bytes[6]];
        const d = addr[0] === 0x10 ? edit.subarray(0, 64) : addr[0] === 0x11 && addr[2] === 7 ? named('Epic') : null;
        if (!d) throw new Error('no answer');
        const raw = exBulk(0, EX_ID, addr, pack7(d));
        assert.ok(match(raw));
        return decode(raw);
      },
      send: async (msgs) => {
        for (const m of msgs) {
          sent.push(Array.from(m));
          if (takesPc && (m[0] & 0xf0) === 0xc0) edit = named('Epic');
        }
      },
      toast: (t) => toasts.push(t),
    };
    await perfObj.slots.play(api, 0, 7);
    return { sent, toasts };
  };
  const taken = await run(true);
  assert.deepEqual(taken.sent, [[0xb0, 0, 63], [0xb0, 32, 64], [0xc0, 7]]);
  assert.deepEqual(taken.toasts, []);
  const ignored = await run(false);
  assert.equal(ignored.sent.length, 3 + 17, 'the program change, then the common block and the 16 parts');
  assert.deepEqual(ignored.sent[3].slice(6, 9), [0x10, 0, 0]);
  assert.equal(ignored.toasts.length, 1);
  assert.match(ignored.toasts[0], /Performance mode/);
});

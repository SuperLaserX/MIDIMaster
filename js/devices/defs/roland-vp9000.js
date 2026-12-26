// Roland VP-9000 (2000), OS 1.12: the VariPhrase sampler with six parts, six voices and 1024 samples. Read from its own OS (SH-2; the update
// file holds all of it) and run in an emulator (tools/roland/vp9000); no unit was connected. docs/devices/roland-vp9000.md
//
// Model ID 00 1D, RQ1 / DT1, 4-byte addresses: the same as the VariOS with its own program, which descends from it, and the same identity
// reply. The two are told apart by the length of a block (a sample: 59 bytes here, 56 there). The areas are in roland-vp9000-data.js.
//
// Found in the OS, in no manual:
//   DT1 50 00 00 10 = 46 bank        the unit answers with 32 nibbles at 50 00 03 00: which of the 128 samples of a bank exist
//   DT1 50 00 00 00 = number, type   sends a part of a sample's file: 0 vpfl, 1 vpsc, 2 vmdl, 3 vpno (events), 4 vpdt, 5 LIST, 6 rdmd; the sound is
//                                    not among them. Data at 50 00 01 00, the next with DT1 50 00 00 7E = 0, the end at 50 00 00 7F
// Never sent: type 4 (the OS reads 256 bytes into a room of 128 and damages its memory), and the maker's messages of model 00 11, which read
// and write the unit's memory. A sample's sound travels only on a disk: the page Disks (roland-vp9000-page.js).
import { COMMON_MODEL, unit, emptyReport } from '../../core/mainlib/common.js';
import { readParam, writeParam, readText } from '../../core/model/memmap.js';
import { rq1, dt1, parseDt1, readBlock, addrToInt, checksum } from '../../core/midi/roland.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { h, dialog } from '../../core/ui/dom.js';
import { optionFeatures, featureIds, placeFeatureReported, hashBytes, clamp, tidy } from './translate-helpers.js';
import { IDENTITY } from './roland-varios-base.js';
import * as D from './roland-vp9000-data.js';
import { disksPage } from './roland-vp9000-page.js';

const { MODEL, range, where, isPerf, isSound, lenOf, partAt, keyAt, put, SAMPLES, PARTS, KEYS, S, W, sampleNo, soundName, perfName, numberOf } = D;
const ID = 'roland-vp9000', N = 'VP-9000', REPLY_MS = 0.32; // a byte of a reply on a MIDI cable
const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[4] === MODEL[1], asBytes = (m) => Uint8Array.from(m);
const block = (api, addr, n) => readBlock(api.g.client, MODEL, api.ctx.deviceId, addr, n), text = (d, at, n) => readText(d, at, n).trimEnd();

// ------------------------------------------------------------------ reading
async function readPerf(api) {
  const d = D.initPerf(), busy = (i) => api.g.setBusy?.(1, `Reading the performance ${i + 1}/${PARTS + 1}`); busy(0);
  try {
    d.set(await block(api, [0x10, 0, 0, 0], D.COMMON), 0);
    for (let i = 0; i < PARTS; i++) { busy(i + 1); d.set(await block(api, [0x11, 0, i << 4, 0], D.PART), partAt(i)); for (let k = 0; k < KEYS; k++) d.set(await block(api, [0x12, i, k, 0], D.KEY), keyAt(i, k)); }
  } finally { api.g.setBusy?.(0); }
  return d;
}
const VARIOS = `This unit answers as a VariOS, not as a ${N}. Use the VariOS editor.`;
async function readSound(api, n) {
  const d = new Uint8Array(D.SOUND); D.put7(d, 0, 2, n); let a; const got = await api.g.client.request(asBytes(rq1(MODEL, api.ctx.deviceId, D.sampleAddr(n), D.SAMPLE)), { collect: (_m, raw) => { const w = where(raw); if (w?.kind !== 'sample' || w.n !== n || w.at) return false; a = w.data; return true; }, complete: () => !!a, timeout: 2500 }).catch((e) => { if (e?.cancelled) throw e; });
  void got; if (a?.length === 0x38) throw new Error(VARIOS); d.set(a?.length === D.SAMPLE ? a : await block(api, D.sampleAddr(n), D.SAMPLE), S); d.set(await block(api, D.waveAddr(n), D.WAVE), W); return d;
}
/** The samples of a bank that exist, or null when the unit does not say. Kept for a short time: the list asks for one name after the other. */
const lists = new WeakMap();
async function existing(api, bank) {
  const { g } = api; if (!lists.has(g)) lists.set(g, new Map()); const kept = lists.get(g).get(bank); if (kept && Date.now() - kept.when < 8000) { kept.when = Date.now(); return kept.set; }
  let d = null; await g.client.request(asBytes(dt1(MODEL, api.ctx.deviceId, [0x50, 0, 0, 0x10], [0x46, bank])), { collect: (_m, raw) => { const p = parseDt1(raw, MODEL); if (!p?.ok || p.addr.join() !== '80,0,3,0') return false; d = p.data; return true; }, complete: () => !!d, timeout: 1000 }).catch((e) => { if (e?.cancelled) throw e; });
  const set = d?.length === 32 ? new Set(range(128, (i) => i).filter((i) => d[i >> 2] & (8 >> (i & 3)))) : null; lists.get(g).set(bank, { when: Date.now(), set }); return set;
}
/** One part of a sample's file (never type 4). */
async function filePart(api, n, type) {
  const out = []; let m = dt1(MODEL, api.ctx.deviceId, [0x50, 0, 0, 0], [n >> 7, n & 127, type]);
  for (let k = 0; k < 4000; k++) {
    let got = null; await api.g.client.request(asBytes(m), { collect: (_m, raw) => { const p = parseDt1(raw, MODEL); if (!p?.ok || p.addr[0] !== 0x50 || !['80,0,1,0', '80,0,0,127'].includes(p.addr.join())) return false; got = p; return true; }, complete: () => !!got, timeout: 2500 });
    if (got.addr[3] === 0x7f) { if (got.data[0]) throw new Error('The unit could not send it.'); break; } for (let i = 0; i + 1 < got.data.length; i += 2) out.push((got.data[i] << 4) | got.data[i + 1]); m = dt1(MODEL, api.ctx.deviceId, [0x50, 0, 0, 0x7e], [0]);
  }
  return Uint8Array.from(out);
}
async function showEvents(api) {
  const n = numberOf(api.data), d = await readSound(api, n); api.setData?.(d); if (!D.bits7(d, W + 0x12, 2)) { api.toast(`Sample ${sampleNo(n)} has no events. The unit finds them when it encodes the sample.`, 'info'); return; }
  const b = await filePart(api, n, 3), at = (i) => b[i] | (b[i + 1] << 8), count = Math.min(at(12), (b.length - 20) >> 1); // vpno: name, size, a value, the number, first and last event of the loop, places
  await dialog(`Events of sample ${sampleNo(n)}, ${soundName(d)}`, h('div.col', h('p', `${count} events. Loop start event ${at(16)}, loop end event ${at(18)}.`), h('p.small.muted', 'EVENT in Keyboard Map plays one of them on each key. The places are in the unit\'s own counting.'), h('div.row', range(count, (i) => h('span.badge', `${i + 1}: ${at(20 + 2 * i).toLocaleString('en')}`)))));
}

// ------------------------------------------------------------------ sending the settings of a sample, with a copy of what it had
const backups = new WeakMap(), backupsOf = (g) => { if (!backups.has(g)) backups.set(g, new Map()); return backups.get(g); };
const labels = (params) => { const l = params.map((p) => (p.section === 'wave' ? p.label : `${p.group}: ${p.label}`)); return l.length > 8 ? `${l.slice(0, 8).join(', ')} and ${l.length - 8} more` : l.join(', '); };
async function writeSound(api, n, want, ask) {
  try {
    api.g.setBusy?.(1, `Checking sample ${sampleNo(n)}`); const before = await readSound(api, n), c = D.changes(n, before, want, api.ctx.deviceId); api.g.setBusy?.(0); if (!c.params.length) { api.toast(`Sample ${sampleNo(n)} has these settings already.`, 'info'); return false; }
    if (!(await api.confirm(ask.title, `${ask.text} Sample ${sampleNo(n)}, "${soundName(before)}": ${labels(c.params)}. A copy of its settings is kept for Put back.`, ask.title))) return false;
    api.g.setBusy?.(1, `Sending sample ${sampleNo(n)}`); for (const m of c.messages) await api.g.client.send(asBytes(m)); const after = await readSound(api, n), wrong = D.changes(n, after, want, api.ctx.deviceId).params; backupsOf(api.g).set(n, before); if (numberOf(api.data) === n) api.setData(after);
    if (wrong.length) api.toast(`The ${N} did not take: ${labels(wrong)}. The page shows what it has now.`, 'warn', 9000); else api.toast(`Sent and checked: sample ${sampleNo(n)}.`, 'good'); return !wrong.length;
  } finally { api.g.setBusy?.(0); }
}
const sendSound = (api) => writeSound(api, numberOf(api.data), Uint8Array.from(api.data), { title: 'Send to sample', text: `Changes the settings of a sample in the ${N}.` });
async function putBack(api) {
  const n = numberOf(api.data), b = backupsOf(api.g).get(n); if (!b) { api.toast(`No copy of sample ${sampleNo(n)}: nothing was sent to it from here.`, 'info'); return false; }
  const ok = await writeSound(api, n, b, { title: 'Put back', text: 'Gives the sample the settings it had before the last send.' }); if (ok) backupsOf(api.g).delete(n); return ok;
}

// ------------------------------------------------------------------ a copy before other stores (def.beforeWrite)
const olds = new WeakMap(), oldOf = (g) => olds.get(g);
async function beforeWrite(api, msgs) {
  const want = new Map(); for (const m of msgs) { const w = where(asBytes(m)); if (!w || isSound(w)) continue; const kind = isPerf(w) ? 'performance' : w.kind; want.set(`${kind}${w.kind === 'template' ? w.n : ''}`, { kind, n: w.n }); } if (!want.size) return true;
  const kept = []; try { for (const x of want.values()) { api.g.setBusy?.(1, 'Copying what this replaces'); if (x.kind === 'system') kept.push(...systemMessages(await block(api, [0, 0, 0, 0], D.SYSTEM), api.ctx)); else if (x.kind === 'template') kept.push(templateMessage(x.n, await block(api, [1, x.n, 0, 0], D.TEMPLATE), api.ctx)); else kept.push(...D.writePerf(await readPerf(api), api.ctx.deviceId)); } } catch (e) { if (e?.cancelled) return false; api.toast(`Nothing was sent: the ${N} did not give a copy of what this replaces. ${e.message}`, 'warn', 9000); return false; } finally { api.g.setBusy?.(0); }
  olds.set(api.g, kept); api.toast('The editor has a copy of what this replaces.', 'info', 9000, { actions: [{ label: 'Put back', title: 'Sends the copy', run: () => sendOld(api) }] }); return true;
}
async function sendOld(api) { const l = oldOf(api.g); if (!l) { api.toast('There is no copy: nothing was sent from here.', 'info'); return false; } for (const m of l) await api.g.client.send(asBytes(m)); olds.delete(api.g); api.toast('The copy was sent.', 'good'); return true; }
const PUT_OLD = { label: 'Put back', title: 'Sends what the last send from here replaced', needs: 'sysex', sends: true, disabled: (g) => (oldOf(g) ? null : 'Nothing was sent from here'), run: sendOld };

// ------------------------------------------------------------------ Head Library
const S_ = new Map(D.sampleParams.map((p) => [p.key, p])), P_ = new Map(D.perfParams.map((p) => [p.key, p])), LFO_OPTIONS = S_.get('lfoWave').options, LFO_IDS = featureIds('lfo-wave', LFO_OPTIONS, 'roland-vsynth-xt'), LFO_FEATS = optionFeatures('lfo-wave', LFO_OPTIONS, 'roland-vsynth-xt');
const bi = (v) => (v - 64) / (v < 64 ? 64 : 63), fromBi = (x) => clamp(64 + (x ?? 0) * (x < 0 ? 64 : 63), 0, 127), u7 = (x) => clamp((x ?? 0) * 127, 0, 127);
function soundToCommon(d) {
  const g = (k) => readParam(d, S_.get(k)); return {
    model: COMMON_MODEL, kind: 'patch', name: soundName(d), voice: { mode: g('keyAssign') ? 'mono' : 'poly', portamento: { on: !!g('porta'), time: unit(g('portaTime')) } }, osc: [{ wave: `sample:${ID}`, coarse: 0, fine: 50 - g('rootFine') }], mix: { balance: -1 },
    pitch: { lfo1: bi(g('pitchLfo')) }, amp: { level: 1, lfo1: bi(g('levelLfo')), env: { attack: unit(g('fadeIn')), decay: 0, sustain: 1, release: unit(g('fadeOut')) } }, lfo: [{ wave: LFO_IDS[g('lfoWave')], rate: unit(g('lfoRate')), fade: unit(g('lfoFade')) }],
    extra: { family: `${ID}-sample`, model: ID, sample: toBase64(d), match: hashBytes(d.subarray(S, S + 0x2c)) } };
}
function soundFromCommon(c, base) {
  const d = Uint8Array.from(base?.length === D.SOUND ? base : D.initSound()), r = emptyReport(), choices = [], set = (k, v, what) => { if (v === undefined || Number.isNaN(v)) return; writeParam(d, S_.get(k), v); if (what) r.mapped.push(what); };
  if (c.extra?.sample && (c.extra.family === `${ID}-sample` || c.extra.family === 'roland-varios-base-sample')) { const own = c.extra.family === `${ID}-sample`; D.copySettings(d, fromBase64(c.extra.sample), own ? D.sampleParams : D.variosSettings); r.mapped.push(own ? 'the settings of the sample (same family)' : 'the settings of the sample (VariOS)'); return { data: d, report: r }; } // the wave stays the unit's own
  const v = c.voice || {}, l = c.lfo?.[0], e = c.amp?.env;
  if (v.mode) set('keyAssign', v.mode === 'poly' || v.mode === 'unison' ? 0 : 1, 'Key assign'); if (v.portamento) { set('porta', v.portamento.on ? 1 : 0, 'Portamento'); set('portaTime', u7(v.portamento.time)); }
  if (l) { if (l.wave) set('lfoWave', placeFeatureReported(r, choices, 'LFO wave', 'lfo-wave', l.wave, LFO_FEATS, 'triangle', { param: 'lfoWave' })); if (l.rate !== undefined) set('lfoRate', u7(l.rate), 'LFO rate'); if (l.fade !== undefined) set('lfoFade', u7(l.fade), 'LFO fade'); }
  if (typeof c.pitch?.lfo1 === 'number') { set('pitchLfo', fromBi(c.pitch.lfo1), 'Pitch LFO'); if (c.pitch.lfo1) set('pitchOn', 1); } if (typeof c.amp?.lfo1 === 'number') set('levelLfo', fromBi(c.amp.lfo1), 'Level LFO');
  if (e) { if (e.attack !== undefined) set('fadeIn', u7(e.attack), 'Fade in'); if (e.release !== undefined) set('fadeOut', u7(e.release), 'Fade out'); if ((e.sustain ?? 1) < 1) r.dropped.push(`Decay and sustain (the ${N} has a fade in and a fade out)`); }
  if (c.osc?.length) r.dropped.push('The waves: it plays the samples it holds'); if (c.filter && (c.filter.cutoff < 1 || c.filter.resonance || c.filter.envDepth)) r.dropped.push(`The filter (the ${N} has none, only the multi effects)`); if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('Effects (they are on the Performance page)');
  return { data: d, report: tidy(r), ...(choices.length ? { choices } : {}) };
}
function perfToCommon(d) {
  const g = (i, k) => readParam(d, P_.get(`p${i}_${k}`)); return {
    model: COMMON_MODEL, kind: 'performance', name: perfName(d), keyMode: 'multi', tempo: readParam(d, P_.get('tempo')) / 100,
    parts: range(PARTS, (i) => ({ on: !!g(i, 'note'), channel: g(i, 'channel'), program: { type: 'sample', number: g(i, 'sample'), name: text(d, partAt(i) + 0x62, 15) }, level: unit(g(i, 'level')), pan: bi(g(i, 'pan')), transpose: g(i, 'coarse') - 12 + 12 * (g(i, 'octave') - 3), fine: g(i, 'fine') - 50, low: g(i, 'keyLow'), high: g(i, 'keyHigh') })),
    extra: { family: `${ID}-performance`, model: ID, performance: toBase64(d), match: hashBytes(d) } };
}
function perfFromCommon(c, base) {
  const d = Uint8Array.from(base?.length === D.PERF ? base : D.initPerf()), r = emptyReport(); if (c.extra?.family === `${ID}-performance` && c.extra.performance) { d.set(fromBase64(c.extra.performance).subarray(0, D.PERF)); r.mapped.push('the whole performance (same family)'); return { data: d, report: r }; }
  const parts = (c.parts || []).filter(Boolean);
  parts.forEach((p, i) => {
    if (i >= PARTS) { r.dropped.push(`Part ${i + 1} (the ${N} has ${PARTS})`); return; } const set = (k, v, what) => { if (typeof v !== 'number' || Number.isNaN(v)) return; writeParam(d, P_.get(`p${i}_${k}`), v); if (what) r.mapped.push(`Part ${i + 1} ${what}`); };
    if (typeof p.channel === 'number') set('channel', p.channel & 15, 'channel'); set('note', p.on === false ? 0 : 1); set('level', p.level === undefined ? undefined : u7(p.level), 'level'); set('pan', typeof p.pan === 'number' ? fromBi(p.pan) : undefined, 'pan');
    if (typeof p.transpose === 'number') { const o = clamp(Math.trunc(p.transpose / 12), -3, 3); set('octave', 3 + o); set('coarse', clamp(12 + p.transpose - 12 * o, 0, 24), 'transpose'); } set('fine', typeof p.fine === 'number' ? clamp(50 + p.fine, 0, 100) : undefined);
    const b = partAt(i), lo = clamp(p.low ?? d[b + 0x0a], 0, 127), hi = clamp(p.high ?? d[b + 0x0b], 0, 127); if (lo <= hi) { d[b + 0x0a] = lo; d[b + 0x0b] = hi; r.mapped.push(`Part ${i + 1} key range`); }
  });
  if (parts.length) r.approximated.push(`Samples left to choose: the parts play the samples that the ${N} holds`); if (typeof c.tempo === 'number') { writeParam(d, P_.get('tempo'), clamp(Math.round(c.tempo * 100), 2000, 25000)); r.mapped.push('Tempo'); } if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('Effects');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the pages
const runs = (params, size) => D.runsOf(params, 0, size), systemMessages = (d, ctx) => runs(D.systemParams, D.SYSTEM).map(([o, n]) => dt1(MODEL, ctx.deviceId, [0, 0, 0, o], Array.from(d.slice(o, o + n)))), templateMessage = (n, d, ctx) => dt1(MODEL, ctx.deviceId, [1, n, 0, 0], Array.from(d.slice(0, D.TEMPLATE)));
const system = {
  key: 'system', page: 'System', icon: '⚙', label: 'System', size: D.SYSTEM, autoLoad: true, mainlib: false, init: D.initSystem, fetch: (api) => block(api, [0, 0, 0, 0], D.SYSTEM), params: D.systemParams, sections: [{ key: 'system', label: 'System' }], cols: 3, actions: [PUT_OLD],
  note: 'Device ID, Receive Exclusive Sw, the display and the SCSI settings are only on the unit: no message reaches them.', receive: (raw, data) => { const w = where(raw); return w?.kind === 'system' && w.at < D.SYSTEM ? put(Uint8Array.from(data), w.at, D.SYSTEM - w.at, w.data) : null; },
  sendAll: { memory: true, label: `Send to ${N}`, title: 'Send all system settings', build: systemMessages }, toSyx: (d, ctx) => systemMessages(d, ctx).flat(), fromSyx: (msgs) => { let d = null; for (const m of msgs) { const w = where(m); if (w?.kind === 'system' && w.at < D.SYSTEM) d = put(d || D.initSystem(), w.at, D.SYSTEM - w.at, w.data); } return d; },
};
const performance_ = {
  key: 'performance', page: 'Performance', icon: '◫', label: 'Performance', size: D.PERF, autoLoad: true, init: D.initPerf, fetch: readPerf, params: D.perfParams, namesFrom: ['sample'], cols: 3, name: perfName,
  sections: [{ key: 'parts', label: 'Parts' }, { key: 'common', label: 'Common' }, { key: 'fx', label: 'Effects' }, ...range(PARTS, (i) => ({ key: `part${i}`, label: `Part ${i + 1}` })), ...range(PARTS, (i) => ({ key: `map${i}`, label: `Map ${i + 1}` }))],
  multi: { tab: 'parts', label: 'Parts', count: PARTS, section: (i) => `part${i}`, partLabel: (i) => `Part ${i + 1}`,
    columns: [{ label: 'Sample', params: ['Sample'], role: 'patch' }, { label: 'Channel', params: ['Receive Channel'], role: 'channel' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }, { label: 'Output', params: ['Output Assign'] }, { label: 'Keys', params: ['Key Range Lower', 'Key Range Upper'] }, { label: 'Voices', params: ['Voice Reserve'] }], note: 'A part on the Control Channel (System page) does not get its own messages.' },
  note: `You hear each change at once. The ${N} holds one performance: save it to a disk on the unit. Its name can be changed only there. Map 1 to Map 6 hold the 12 keys of a part whose Keyboard Map is PHRASE MAP.`,
  receive: (raw, data) => { const w = where(raw); return isPerf(w) ? D.perfPut(Uint8Array.from(data), w) : null; }, toCommon: perfToCommon, fromCommon: perfFromCommon,
  sendAll: { memory: false, label: `Send to ${N}`, title: `Send the whole performance. It replaces the one in the ${N}`, build: (d, ctx) => D.writePerf(d, ctx.deviceId) }, toSyx: (d, ctx) => D.writePerf(d, ctx.deviceId, true).flat(),
  fromSyx: (msgs) => { let d = null; for (const m of msgs) { const w = where(m); if (isPerf(w)) d = D.perfPut(d || D.initPerf(), w); } return d; },
};
const chosen = (ctx) => (ctx.data?.performance?.[partAt(0) + 3] ?? 0) & 15, BANKS = range(8, (b) => [b, `${128 * b + 1}-${128 * b + 128}`]);
const sample = {
  key: 'sample', page: 'Samples', icon: '∿', label: 'Sample', size: D.SOUND, notLive: true, init: () => D.initSound(), params: D.sampleParams, sections: [{ key: 'sample', label: 'Settings' }, { key: 'wave', label: 'Wave' }], cols: 3, fetch: (api) => readSound(api, api.data ? numberOf(api.data) : 0), name: soundName, namesFrom: ['sample'],
  note: `Changes stay here until you use Send to sample. The ${N} keeps samples and their settings on a disk: save them on the unit.`, toCommon: soundToCommon, fromCommon: soundFromCommon,
  actions: [
    { label: 'Send to sample', title: 'Reads the sample, asks you, sends the settings that differ and checks them', needs: 'sysex', sends: true, run: sendSound }, { label: 'Put back', title: 'The settings the sample had before the last send from here', needs: 'sysex', sends: true, disabled: (g) => (g.objectData?.sample && backupsOf(g).has(numberOf(g.objectData.sample)) ? null : 'Nothing was sent to this sample from here'), run: putBack },
    { label: 'Show events', title: 'Where the unit found the events of an encoded sample. Not in the manual', needs: 'sysex', run: showEvents },
  ],
  toSyx: (d, ctx) => [dt1(MODEL, ctx.deviceId, D.sampleAddr(numberOf(d)), Array.from(d.slice(S, W))), dt1(MODEL, ctx.deviceId, D.waveAddr(numberOf(d)), Array.from(d.slice(W)))].flat(), fromSyx: (msgs) => { let d = null; for (const m of msgs) { const w = where(m); if (!isSound(w) || (d && numberOf(d) !== w.n)) continue; d = D.soundPut(d || D.initSound(w.n), w); } return d; },
  slots: { label: 'Samples', banks: BANKS, count: 128, slotLabel: (b, i) => sampleNo(128 * b + i), name: soundName, autoNames: [0], fetch: (api, b, i) => readSound(api, 128 * b + i), writable: () => false,
    fetchName: async (api, b, i) => { const l = await existing(api, b); return l && !l.has(i) ? D.NOWAVE : text(await block(api, D.sampleAddr(128 * b + i, 0x2c), 15), 0, 15); },
    recall: (b, i, ctx) => { const c = chosen(ctx); return [[0xb0 | c, 0, 70], [0xb0 | c, 32, b], [0xc0 | c, i]]; },
    note: () => 'Edit reads the settings of a sample. Play gives the sample to the parts on the channel of part 1. The sound itself goes to the unit on a disk: see the page Disks.' },
};
const template = {
  key: 'template', page: 'Sampling', icon: '◎', label: 'Sampling template', size: D.TEMPLATE, notLive: true, mainlib: false, init: () => D.initTemplate(), params: D.templateParams, cols: 3, name: (d) => text(d, 0, 6), actions: [PUT_OLD],
  nameField: { length: 6, get: (d) => text(d, 0, 6), set: (d, t) => { const o = Uint8Array.from(d); D.setText(o, 0, 6, t); return o; }, help: '6 characters at most' }, note: 'The settings for a recording. Edit reads a template. Store writes it.',
  fetch: (api) => block(api, [1, 0, 0, 0], D.TEMPLATE), toSyx: (d, ctx) => templateMessage(0, d, ctx), fromSyx: (msgs) => { for (const m of msgs) { const w = where(m); if (w?.kind === 'template') return put(D.initTemplate(w.n), w.at, D.TEMPLATE - w.at, w.data); } return null; },
  slots: { label: 'Templates', banks: [[0, 'Templates']], count: D.TEMPLATES, slotLabel: (_b, i) => String(i + 1), name: (d) => text(d, 0, 6), autoNames: [0], fetch: (api, _b, i) => block(api, [1, i, 0, 0], D.TEMPLATE), fetchName: async (api, _b, i) => text(await block(api, [1, i, 0, 0], 6), 0, 6), writable: () => true, store: (_b, i, ctx, d) => [templateMessage(i, d, ctx)] },
};

// ------------------------------------------------------------------ messages of files and of the unit
function libraryItems(msgs) {
  const items = [], once = new Map(), add = (key, label, object, m) => { let it = once.get(key); if (!it) { it = { key, label, object, name: '', msgs: [] }; once.set(key, it); items.push(it); } it.msgs.push(m); return it; };
  for (const m of msgs) {
    const w = where(m); if (!w) add('other', `Other ${N} messages`, null, m); else if (w.kind === 'system') add('system', 'System', 'system', m); else if (w.kind === 'template') { const it = add(`t${w.n}`, `Sampling template ${w.n + 1}`, 'template', m); if (!w.at && w.data.length >= 6) it.name = text(w.data, 0, 6); }
    else if (isPerf(w)) { const it = add('performance', 'Performance', 'performance', m); if (w.kind === 'common' && w.at <= 0x68 && w.at + w.data.length >= 0x78) it.name = text(w.data, 0x68 - w.at, 16); } else { const it = add(`s${w.n}`, `Sample ${sampleNo(w.n)}`, 'sample', m); if (w.kind === 'sample' && w.at <= 0x2c && w.at + w.data.length >= D.SAMPLE) it.name = text(w.data, 0x2c - w.at, 15); }
  }
  return items;
}
/** Messages that this editor never lets out. */
function neverSend(b) {
  if (b[0] !== 0xf0 || b[1] !== 0x41) return null; if (b[3] === 0 && b[4] === 0x11) return 'messages that write into the memory of the unit'; if (!isOurs(b) || b[5] !== 0x12) return null;
  return b[6] === 0x50 && !b[7] && !b[8] && b[9] < 0x10 && (b[9] || b.length < 15 || ![0, 1, 2, 3, 5, 6].includes(b[12])) ? 'requests that damage the memory of the unit' : null;
}
const askPerf = (ctx) => [rq1(MODEL, ctx.deviceId, [0x10, 0, 0, 0], D.COMMON), ...range(PARTS, (i) => [rq1(MODEL, ctx.deviceId, [0x11, 0, i << 4, 0], D.PART), ...range(KEYS, (k) => rq1(MODEL, ctx.deviceId, [0x12, i, k, 0], D.KEY))]).flat()];
const askSystem = (ctx) => rq1(MODEL, ctx.deviceId, [0, 0, 0, 0], D.SYSTEM), askTemplates = (ctx) => range(D.TEMPLATES, (n) => rq1(MODEL, ctx.deviceId, [1, n, 0, 0], D.TEMPLATE)), askSound = (ctx, n) => [rq1(MODEL, ctx.deviceId, D.sampleAddr(n), D.SAMPLE), rq1(MODEL, ctx.deviceId, D.waveAddr(n), D.WAVE)];
export default {
  id: ID, name: N,
  unitSetup: [{ name: 'Receive Exclusive Sw', value: 'ON', required: true, need: 'everything here.', where: 'SYSTEM/MIDI, page Rx Switch', more: 'It is ON when the unit leaves the factory.' }, { name: 'Device ID', value: '17', need: 'everything here. Or set the same number on the Connect page.', where: 'SYSTEM/MIDI, page Genaral (as the unit writes it)' }],
  coverage: 'Edits the system, the performance with its six parts, phrase maps and effects, the sampling templates and the settings of the 1024 samples. Samples as WAV files and performances from its disks, both ways. Checked with its own OS 1.12 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 }, minGap: 20, gapAfter: (b) => (isOurs(b) && b[5] === 0x11 ? Math.ceil((addrToInt(Array.from(b.slice(10, 14))) + 12) * REPLY_MS) + 5 : 0), simulate,
  sds: false,
  describeIdentity: (raw) => (raw?.[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && IDENTITY.every((x, i) => raw[5 + i] === x) ? `${N} (a VariOS with its own program gives the same answer)` : null),
  speedTest: { target: { object: 'performance', label: 'Performance (common)', read: (api) => block(api, [0x10, 0, 0, 0], 0x51), write: (data, ctx) => [dt1(MODEL, ctx.deviceId, [0x10, 0, 0, 0], Array.from(data))] } },
  describe: (raw) => {
    if (!isOurs(raw)) return null; const w = where(raw), addr = Array.from(raw.slice(6, 10), (x) => x.toString(16).padStart(2, '0')).join(' '); if (raw[5] === 0x11) return `${N} RQ1 ${addr} size ${addrToInt(Array.from(raw.slice(10, 14)))}`; if (raw[5] !== 0x12) return null;
    return `${N} DT1 ${addr} ${!w ? (raw[6] === 0x50 ? 'sample file' : '') : w.kind === 'part' ? `part ${w.n + 1}` : w.kind === 'map' ? `map ${w.n + 1}, key ${w.k + 1}` : w.kind === 'template' ? `template ${w.n + 1}` : isSound(w) ? `${w.kind} ${sampleNo(w.n)}` : w.kind === 'common' ? 'performance' : 'system'} (${raw.length - 12} bytes)`;
  },
  recognise: (raw) => !!where(raw), isOwn: isOurs, isRequest: (raw) => isOurs(raw) && raw[5] === 0x11, libraryItems, neverSend, beforeWrite,
  // a dump sent back leaves the samples out: their settings go one at a time, with a copy and a question
  skipOnSend: (b) => neverSend(b) ?? (isSound(where(b)) ? 'settings of samples: open them on the Samples page and send them from there' : null),
  fullDump: [
    { label: 'System', bytes: askSystem, expect: 1 }, { label: 'Sampling templates', bytes: askTemplates, expect: D.TEMPLATES }, { label: 'Performance', bytes: askPerf, expect: 1 + PARTS * (1 + KEYS) },
    ...range(SAMPLES, (n) => ({ label: `Sample ${sampleNo(n)}`, group: 'Samples', optional: true, entry: `Samples ${BANKS[n >> 7][1]}`, slot: n, expect: 2, accept: (raw) => { const w = where(raw); return isSound(w) && w.n === n; }, bytes: (ctx) => askSound(ctx, n) })),
  ],
  // the performance in the order that the unit needs (writePerf), the system without the addresses that are never sent
  afterFullDump: ({ results, ctx }) => { for (const r of results) { const o = r.label === 'Performance' ? performance_ : r.label === 'System' ? system : null, d = o && r.count ? o.fromSyx(r.messages.map(asBytes)) : null; if (!d) continue; r.messages = (o === system ? systemMessages(d, ctx) : D.writePerf(d, ctx.deviceId, true)).map(asBytes); r.count = r.messages.length; } },
  requests: [{ label: 'System', bytes: askSystem }, { label: 'Performance', bytes: askPerf }, { label: 'Sampling templates', bytes: askTemplates }],
  objects: [performance_, sample, template, system], pages: [disksPage], midiNotes: ['Bank select on a part\'s channel: controller 0 = 70, controller 32 = 0 to 7 (the bank of 128 samples), then the program change.', 'With PHRASE MAP it changes the sample of the current key of the map.'], _test: { existing, filePart, beforeWrite, sendOld, readPerf, readSound, systemMessages },
};

// ------------------------------------------------------------------ demo mode: answers as the OS does (compared in the emulator test)
const DEMO = ['DEMO VOICE', 'DEMO BEAT', 'DEMO BASS', 'DEMO PAD', 'DEMO HAT'];
export function simulate() {
  const sys0 = D.initSystem(), perf = D.initPerf(), sounds = new Map(), templates = range(D.TEMPLATES, (n) => D.initTemplate(n)), bank = range(16, () => null), sound = (n) => { if (!sounds.has(n)) sounds.set(n, D.initSound(n)); return sounds.get(n); }; D.setText(perf, 0x68, 16, 'DEMO PERFORMANCE');
  DEMO.forEach((name, i) => { const d = sound(i); D.setText(d, S + 0x2c, 15, name); d[W + 8] = i & 1; d[W + 9] = [1, 2, 1, 3, 2][i]; D.put7(d, W + 0x14, 4, 88200 * (i + 1)); D.put7(d, W + 0x0e, 4, 88200 * (i + 1) - 1); d[W + 0x13] = 4 * (i + 1); d[S + 0x26] = i % 3; }); D.put7(perf, partAt(5), 2, 0);
  const named = () => { for (let i = 0; i < PARTS; i++) { perf.set(sound(D.bits7(perf, partAt(i), 2)).subarray(S + 0x2c, W), partAt(i) + 0x62); for (let k = 0; k < KEYS; k++) perf.set(sound(D.bits7(perf, keyAt(i, k), 2)).subarray(S + 0x2c, W), keyAt(i, k) + 0x0d); } };
  const SOUNDS = D.sampleParams.filter((p) => p.key !== 'number'), spot = ([x, n, c, e]) => {
    if (!x && !n && !c && e < D.SYSTEM) return { d: sys0, at: e, size: D.SYSTEM, base: 0, params: D.systemParams }; if (x === 1 && n < D.TEMPLATES && !c && e < D.TEMPLATE) return { d: templates[n], at: e, size: D.TEMPLATE, base: 0, params: D.templateParams, free: 6 };
    if (x === 0x10 && !n && !c && e < D.COMMON) return { d: perf, at: e, size: D.COMMON, base: 0, params: D.perfParams }; if (x === 0x11 && !n && !(c & 15) && c >> 4 < PARTS && e < D.PART) return { d: perf, at: e, size: D.PART, base: partAt(c >> 4), params: D.perfParams }; if (x === 0x12 && n < PARTS && c < KEYS && e < D.KEY) return { d: perf, at: e, size: D.KEY, base: keyAt(n, c), params: D.perfParams };
    if (x >> 3 === 4 && !c && e < D.SAMPLE) return { d: sound((x & 7) * 128 + n), at: e, size: D.SAMPLE, base: S, params: SOUNDS }; if (x >> 3 === 6 && !c && e < D.WAVE) return { d: sound((x & 7) * 128 + n), at: e, size: D.WAVE, base: W, params: SOUNDS }; return null;
  };
  let sending = null; const answer = (addr, data) => [dt1(MODEL, 0x10, addr, data)], next = () => { if (!sending) return answer([0x50, 0, 0, 0x7f], [2]); const p = sending.splice(0, 32); if (!p.length) { sending = null; return answer([0x50, 0, 0, 0x7f], [0]); } return answer([0x50, 0, 1, 0], p.flatMap((v) => [v >> 4, v & 15])); };
  const hidden = (e, data) => {
    if (e === 0x10 && data[0] === 0x46) { const out = range(32, () => 0); DEMO.forEach((_x, i) => { if (!data[1]) out[i >> 2] |= 8 >> (i & 3); }); return answer([0x50, 0, 3, 0], out); } if (e === 0x7e) { if (data[0] === 1) sending = null; return next(); } if (e) return [];
    const n = data[0] * 128 + data[1], c = 4 * (n + 1), u = (v, k) => range(k, (i) => (v >> (8 * i)) & 255); if (n >= DEMO.length || data[2] !== 3) return answer([0x50, 0, 0, 0x7f], [1]); const body = [...u(c, 4), ...u(c, 4), ...u(0, 2), ...u(c - 1, 2), ...range(c, (i) => u(i * 5000, 2)).flat()]; sending = [0x76, 0x70, 0x6e, 0x6f, ...u(body.length, 4), ...body]; return next();
  };
  return { perf, sound, sys: sys0, templates, handle(m) {
    if (m[0] !== 0xf0) { const ch = m[0] & 15; if (m[0] >> 4 === 0xb) { if (!m[1]) bank[ch] = [m[2], 0]; else if (m[1] === 32 && bank[ch]) bank[ch][1] = m[2]; } if (m[0] >> 4 === 0xc) for (let i = 0; i < PARTS; i++) if (perf[partAt(i) + 3] === ch && perf[partAt(i) + 0x10]) { const b = bank[ch]; if (b && (b[0] !== 70 || b[1] > 7)) continue; perf.set([b ? b[1] : perf[partAt(i)], m[1]], partAt(i)); } return null; }
    if (m[2] !== 0x10 && m[2] !== 0x7f) return []; if (m[1] === 0x7e && m[3] === 0x06 && m[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, ...IDENTITY, 0, 0, 1, 0, 0xf7]]; if (!isOurs(m) || checksum(Array.from(m.slice(6, -2))) !== m[m.length - 2]) return [];
    const addr = Array.from(m.slice(6, 10)), data = m.slice(10, -2); if (addr[0] === 0x50 && m[5] === 0x12) return hidden(addr[3], data); const t = spot(addr); if (!t) return []; if (m[5] === 0x11) { named(); const n = Math.min(addrToInt(Array.from(data)), t.size - t.at); return answer(addr, Array.from(t.d.slice(t.base + t.at, t.base + t.at + n))); } if (m[5] !== 0x12) return [];
    for (let i = t.at; i < (t.free ?? 0); i++) if (i - t.at < data.length) t.d[i] = Math.max(32, Math.min(126, data[i - t.at]));
    for (const p of t.params.filter((q) => !q.readOnly && q.offset >= t.base + t.at && q.offset < t.base + t.size).sort((a, b) => a.offset - b.offset)) {
      const from = p.offset - t.base - t.at, n = lenOf(p); if (from + n > data.length) continue; const tmp = Uint8Array.from(t.d); tmp.set(data.subarray(from, from + n), p.offset); const view = p.dynamic && !D.FXPARAM.test(p.key) && t.base >= 0 && /_(reserve|keyLow|keyHigh)$/.test(p.key) ? { ...p, ...p.dynamic(t.d, {}) } : p;
      const vals = view.options && !p.key.endsWith('sample') ? view.options.map(([x]) => x) : p.key.endsWith('sample') ? [0, SAMPLES - 1] : [view.min, view.max]; let v = readParam(tmp, p); v = Math.max(Math.min(...vals), Math.min(Math.max(...vals), v)); if (/Type$/.test(p.key) && t.params === D.perfParams && !p.key.startsWith('beat')) t.d[p.offset] = v; else writeParam(t.d, { ...p, options: undefined, min: undefined, max: 2 ** 30 }, v); // each address is limited by what the unit holds at that moment
    }
    return [];
  } };
}

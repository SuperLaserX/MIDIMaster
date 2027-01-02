// Roland SP-700 (1995), OS 1.12: a sample player with 32 parts, the DJ-70's records and outputs with an equalizer. makeDef() makes the
// S-760 too, the sampler with the same memory and messages (roland-s760.js). Read from its own
// program, which was run in an emulator (tools/roland/sp700); no unit was connected. docs/devices/roland-sp700.md.
//
//   F0 41 dev 34 11 / 12 a a a a ...   RQ1 / DT1; dev = Device ID less 1. Bytes go as two nibbles: addresses and sizes are 2 x the place.
//
// Found in its program, and allowed for here:
//   - it takes SysEx, and MIDI sample dumps, only with Exclusive RX set to On, which is Off as delivered. When it is Off, or a checksum is
//     wrong, it answers a request or a DT1 with F0 41 dev 34 4E F7;
//   - there is no edit buffer: a DT1 changes the memory itself, at once; its display shows the change when its page is opened again;
//   - a request may come right after a DT1 or an answer, and one request may ask for a whole region (messages of 128 bytes);
//   - a DT1 of 4 nibbles to 00 20 00 00 loads sounds from a disk or plays them: this editor never sends there;
//   - no answer to an identity request; nothing is sent when the panel changes a setting.
import { rq1, dt1, intToAddr, addrToInt, checksum } from '../../core/midi/roland.js';
import { isEmpty, nameOf, partOf, putName, putPart, range } from './roland-dj70-data.js';
import { cap, dataOf as anyData, gather, memoryPages, nibbles, putMsgs, same, samplePage, setKeysOf, stateOf, translators } from './roland-dj70-common.js';
import { simulateDumps } from './roland-dj70-wav.js';
import * as SP700 from './roland-sp700-data.js';
import * as L from './roland-sp700-lists.js';

const MODEL = [0x34], FAMILY = 'roland-sp700';
const devOf = (ctx) => (ctx?.deviceId ?? 0) & 31;
/** The definition of a unit. D: its memory; page, where: the unit's page with Exclusive RX; sysDump: { regions: names of those that only its own dump sends, view } (roland-s760-lists.js). */
export function makeDef({ id, model, D, page: PAGE, where: WHERE, controlWhere, panel, coverage, midiNotes, perByte = 0.00128, segments = 908, sysDump = null, pages: more = [] }) {
const { REGION, MAIN, PERF, PARTS, PERFS, PATCHES, PARTIALS, SAMPLES, TEMPLATES, NAMELEN, TNAME, KIT } = D;
const M = {
  id, model, family: FAMILY, kit: KIT, rest: 20, answer: 3000, perByte, lag: 0.05, names: true, words: 4194304 * 4, segments, chunk: { patch: 32, partial: 64, sample: 128, template: TEMPLATES },
  panel, coverage,
};

// ------------------------------------------------------------------ messages and the memory map
const isUnit = (b) => b[0] === 0xf0 && b[1] === 0x41 && b[3] === 0x34 && [0x11, 0x12].includes(b[4]) && b.length > 12 && checksum(b.slice(5, -1)) === 0;
/** Its refusal: Exclusive RX is Off, or the message was damaged. */
const isRefusal = (b) => b?.length === 6 && b[0] === 0xf0 && b[1] === 0x41 && b[3] === 0x34 && b[4] === 0x4e;
const dataOf = (b) => (isUnit(b) ? anyData(b) : null), ask = (dev, at, size) => Uint8Array.from(rq1(MODEL, dev, intToAddr(2 * at), 2 * size)), put = (dev, at, d) => putMsgs(dev, at, d, MODEL);
const placeOf = (at) => { for (const [key, r] of Object.entries(REGION)) if (at >= r.at && at < r.at + r.size * r.count) return { key, i: Math.floor((at - r.at) / r.size), off: (at - r.at) % r.size }; return null; };
/** A performance and a template lie in two regions: [the first, its bytes, the second]. */
const TWO = { perf: ['perf', MAIN, 'ext'], template: ['tname', TNAME, 'tdata'] };
const mapAt = (key, i, o = 0) => { const t = TWO[key], [r, off] = t ? (o >= t[1] ? [REGION[t[2]], o - t[1]] : [REGION[t[0]], o]) : [REGION[key], o]; return r.at + i * r.size + off; };
const piecesOf = (key, i, d) => { const t = TWO[key]; return t ? [[mapAt(key, i), d.subarray(0, t[1])], [mapAt(key, i, t[1]), d.subarray(t[1])]] : [[mapAt(key, i), d]]; };
const objectMsgs = (dev, key, i, d) => piecesOf(key, i, d).flatMap(([at, x]) => put(dev, at, x));
const SIZES = { perf: PERF, patch: D.PATCH, partial: D.PARTIAL, sample: D.SAMPLE, template: D.TEMPLATE }, COUNTS = { perf: PERFS, patch: PATCHES, partial: PARTIALS, sample: SAMPLES, template: TEMPLATES };
const WHAT = { perf: 'performance', patch: 'patch', partial: 'partial', sample: 'sample', template: 'template' }, PLURAL = { perf: 'Performances', patch: 'Patches', partial: 'Partials', sample: 'Samples', template: 'Templates' };
const LISTS = { marks: 'Mark sets', quick: 'Quick load lists', ids: 'Volume IDs', preset: 'Preset templates', ...sysDump?.labels }, INIT = { perf: () => D.initPerf(), patch: () => D.initPatch(), partial: () => D.initPartial(), sample: () => D.initSample(), template: () => D.initTemplate() };

const settle = async (api) => { await api.g.client?.drain?.(); };
const bytesIn = (msgs) => msgs.reduce((n, m) => n + (dataOf(m)?.data.length ?? 0), 0);
const K = sysDump && sysDump.keeper({ model, REGION, dataOf, keys: Object.keys(REGION).filter((k) => !SIZES[k] && !['volume', 'ext'].includes(k)) });
/** size bytes of its memory from `at`. */
async function read(api, at, size, progress = null) {
  const own = K && placeOf(at); if (own && K.keys.includes(own.key)) return K.read(api.g, own.key, at - REGION[own.key].at, size);
  for (let again = 0; ; again++) {
    await settle(api); const got = []; let refused = false;
    try { await api.g.client.request(ask(devOf(api.ctx ?? api.g), at, size), { collect: (_m, raw) => { if (isRefusal(raw)) { refused = true; return true; } const x = dataOf(raw); if (!x || x.at < at || x.at >= at + size) return false; got.push(raw); progress?.(Math.min(1, (128 * got.length) / size)); return true; }, complete: () => refused || bytesIn(got) >= size, quiet: 800, timeout: M.answer }); } catch (e) { if (e?.cancelled || (!got.length && again)) throw e?.cancelled ? e : new Error(`The ${model} does not answer. Set Exclusive RX to On and Device ID to ${devOf(api.ctx ?? api.g) + 1}, on ${PAGE}.`); }
    if (refused && again) throw new Error(`The ${model} refused the request. Set Exclusive RX to On, on ${PAGE}.`);
    const d = got.length && gather(got)(at, size); if (d) return d; if (again) throw new Error(`The answer of the ${model} was not complete. Read it again.`);
  }
}
const R = {
  read, settle, perfs: (api) => read(api, REGION.perf.at, MAIN * PERFS, (f) => api.g.setBusy?.(1, `Reading the performances: ${Math.round(100 * f)} %`)),
  async object(api, key, i) { const o = new Uint8Array(SIZES[key]); let to = 0; for (const [at, x] of piecesOf(key, i, o)) { o.set(await read(api, at, x.length), to); to += x.length; } return o; },
};

// ------------------------------------------------------------------ demo mode: answers as its program does
function simulator(dev = 0) {
  const mem = new Map(Object.entries(REGION).map(([k, r]) => [k, new Uint8Array(r.size * r.count)])), set = (key, i, d) => { const t = TWO[key]; if (!t) mem.get(key).set(d, i * REGION[key].size); else { mem.get(t[0]).set(d.subarray(0, t[1]), i * REGION[t[0]].size); mem.get(t[2]).set(d.subarray(t[1]), i * REGION[t[2]].size); } };
  for (const i of range(PERFS)) set('perf', i, D.initPerf(null)); for (const i of range(PATCHES)) set('patch', i, D.initPatch(null, i)); for (const i of range(PARTIALS)) set('partial', i, D.initPartial(null)); for (const i of range(TEMPLATES)) set('template', i, D.initTemplate(null));
  for (const i of range(SAMPLES)) { const d = D.initSample(null); d.fill(0, 0x2a, 0x2c); set('sample', i, d); } mem.get('volume').set(putName(new Uint8Array(NAMELEN), 'DEMO VOLUME')); lists();
  function lists() {
  if (sysDump) mem.set('marks', sysDump.demoMarks()); else mem.set('marks', L.EMPTY_MARKS.slice()); mem.set('quick', L.EMPTY_QUICK.slice()); mem.set('ids', L.withIds(new Uint8Array(REGION.ids.size), ['BAS', 'DRM', 'KEY', 'MY '])); mem.get('ids').set([0x42, 0x41, 0x53], L.COUNT + 1);
  const chars = (t) => Array.from(t, (c) => c.charCodeAt(0)); [['BAS:Demo B', ' 12.5'], ['   :Demo A', '  4.0']].forEach(([n, t], i) => mem.get('quick').set([...chars(n.padEnd(16)), ...chars(t), i], i * L.ENTRY)); if (!sysDump) { mem.get('marks').set([...chars('[Patch Common      ]'), 0], 0); mem.get('marks').set(chars('PchCom1'), L.MARKS * L.TITLE); mem.get('marks').set([0, 0], L.WHERE); }
  for (const i of range(TEMPLATES)) mem.get('preset').set(D.initTemplate().subarray(TNAME), i * D.TDATA);
  }
  const words = [12000, 9000, 6000], tones = ['DEMO STRING', 'DEMO BELL', 'DEMO HIT'].map((n, i) => ({ d: D.initSample(n, words[i], { seg: [0, 3, 5][i], loop: i < 2 ? { start: [8000, 6000][i], end: [11199, 8399][i] } : null }), values: Uint16Array.from({ length: 13824 }, (_, k) => (k < words[i] ? 32768 + Math.round([9000, 14000, 9000][i] * Math.exp(-k / [90000, 4000, 900][i]) * [Math.sin((2 * Math.PI * k) / 100) + 0.5 * Math.sin((4 * Math.PI * k) / 100) + 0.3 * Math.sin((6 * Math.PI * k) / 100), Math.sin((2 * Math.PI * k) / 100), Math.sin(k * k * 7.77)][i]) : 32768)) }));
  tones.forEach((t, i) => { set('sample', i, t.d); const d = D.initPartial(nameOf(t.d)); d[0x10] = i; d[0x11] = 0; d[0x4b] = i ? 255 : 0; d[0x4c] = i ? 127 : 90; set('partial', i, d); const p = D.initPatch(nameOf(t.d), i); p.fill(i, 0x20, 0x78); set('patch', i, p); });
  const perf = D.initPerf('DEMO'); for (let i = 0; i < 3; i++) perf[0x10 + i] = i; set('perf', 0, perf);
  const at = (a, f) => { const p = placeOf(a); return p ? f(mem.get(p.key), p.i * REGION[p.key].size + p.off) : null; }, records = { get: (i) => mem.get('sample').slice(48 * i, 48 * i + 48), set: (i, d) => set('sample', i, d) };
  const dumps = simulateDumps(records, tones.map((t) => t.values), { dev, segments: M.segments, kit: KIT, early: 0, strict: false });
  return {
    mem, records, sound: dumps.sound,
    handle(b) {
      if (b[0] === 0xf0 && b[1] === 0x7e) return dumps.handle(b); if (!isUnit(b) || b[2] !== dev) return []; const x = dataOf(b);
      if (b[4] === 0x12) { x?.data.forEach((v, i) => at(x.at + i, (m, o) => { m[o] = v; })); return []; }
      const a = addrToInt(Array.from(b.slice(5, 9))), n = addrToInt(Array.from(b.slice(9, 13))), out = []; if ((a | n) & 1) return [];
      for (let i = 0; i < n / 2; i += 128) { const l = range(Math.min(128, n / 2 - i), (k) => at(a / 2 + i + k, (m, o) => (K?.keys.includes(placeOf(a / 2 + i + k).key) ? 0 : m[o]))); if (l.includes(null)) break; out.push(Uint8Array.from(dt1(MODEL, dev, intToAddr(a + 2 * i), Array.from(nibbles(Uint8Array.from(l)))))); } return out;
    },
  };
}

// ------------------------------------------------------------------ the pages
const cur = { perf: 0, patch: 0, partial: 0, sample: 0, template: 0 }, tr = translators(id, FAMILY, D, PERF);
const base = { REGION, SIZES, COUNTS, WHAT, PLURAL, mapAt, placeOf, dataOf, objectMsgs, put, tidyPerf: (d) => d, nameOf, partOf, putPart }, common = { M, cur, R, INIT, tr, items: (msgs) => itemsOf(msgs) };
const pages = memoryPages({ ...common, map: base }), { keep, changed, nameField, whole, stored } = pages, templates = memoryPages({ ...common, map: { ...base, ...D.TNAMES } });

const parts = range(PARTS, (i) => ({ key: `p${i + 1}`, label: `Part ${i + 1}` })), columns = [['Patch', 'patch'], ['MIDI channel', 'channel'], ['Level'], ['Pan'], ['Output'], ['Lowest key'], ['Highest key']];
const perf = stored('perf', {
  page: 'Performance', icon: '▤', label: 'Performance', params: D.PERF_PARAMS, namesFrom: ['patch'], autoLoad: true, sections: [{ key: 'parts', label: 'Parts' }, { key: 'filters', label: 'MIDI filters' }, { key: 'eq', label: 'Equalizer' }, ...parts],
  multi: { tab: 'parts', label: 'Parts', count: PARTS, section: (i) => `p${i + 1}`, partLabel: (i) => `Part ${i + 1}`, channels: range(16, (c) => [c + 1, String(c + 1)]), on: (i, d) => d[0x10 + i] !== 255 && !!(d[0x40 + i] & 0x80), columns: columns.map(([label, role]) => ({ label, params: [label], ...(role ? { role } : {}) })), note: 'A program change on the channel of a part puts another patch into it.' },
  layout: [{ group: 'Part' }, { group: 'MIDI keys' }, { group: 'MIDI filter', wide: true, rows: range(16, (c) => ({ label: `Channel ${c + 1}`, keys: [...['e0', 'e2', 'e4', 'e6'].map((f) => `f${f}_${c + 1}`), `at_${c + 1}`, `fea_${c + 1}`, `fpan_${c + 1}`, `fe8_${c + 1}`, `curve_${c + 1}`] })) }, { group: 'Equalizer', wide: true, rows: range(D.OUTS, (i) => ({ label: `Output ${i + 1}`, keys: ['hf', 'hg', 'lf', 'lg'].map((k) => `${k}_${i + 1}`) })) }],
  groupInfo: { Equalizer: { help: 'EQ On and Individual or Stereo are set on the unit only, on its page Performance EQ. In Stereo, outputs 1 and 2 are A left and right, 3 and 4 are B, and so on: give both the same values.' } },
  note: `Changes are stored at once: the ${model} has no edit buffer. Play needs Control Channel 1 on the unit.`,
});
perf.slots.recall = (_b, i) => [0xc0, i];
const patch = stored('patch', {
  page: 'Patch', icon: '◆', label: 'Patch', params: D.PATCH_PARAMS, namesFrom: ['partial'], sections: [{ key: 'common', label: 'Common' }, { key: 'keys', label: 'Keys' }, { key: 'ctrl', label: 'Controllers' }], note: 'A patch plays a partial on each key. Changes are stored at once.',
  actions: [{ label: 'Set keys…', title: 'One partial and assign type for a range of keys, as Split on the unit does', run: setKeysOf({ cur, live: pages.live }) }],
  generator: { exclude: (p) => p.section === 'keys' || p.key === 'program', parts: [{ key: 'pitch', label: 'Patch and pitch', sections: ['common'] }, { key: 'ctrl', label: 'Controllers', sections: ['ctrl'] }] },
});
const env = (p, sustain) => ({ envelope: { times: range(4, (i) => `${p}T${i + 1}`), levels: [`${p}L1`, `${p}L2`, `${p}L3`, sustain], sustain: 2 } }), ENVELOPES = { 'Filter envelope': env('f', 'fL4'), 'Amplifier envelope': env('a', 0) };
const sound = [{ key: 'tvf', label: 'Filter' }, { key: 'tva', label: 'Amplifier' }];
const partial = stored('partial', {
  page: 'Partial', icon: '◇', label: 'Partial', params: D.PARTIAL_PARAMS, namesFrom: ['sample'], sections: [{ key: 'smt', label: 'Samples' }, ...sound, { key: 'lfo', label: 'LFO' }], groupInfo: ENVELOPES,
  note: 'Up to four samples, chosen by velocity or a controller, with filter, envelopes and LFO. Changes are heard with the next note.',
  generator: { exclude: (p) => /^sample\d$/.test(p.key), parts: [{ key: 'smt', label: 'Samples: level, pitch, velocity', sections: ['smt'] }, { key: 'filter', label: 'Filter', sections: ['tvf'] }, { key: 'amp', label: 'Amplifier', sections: ['tva'] }, { key: 'lfo', label: 'LFO', sections: ['lfo'] }] },
  actions: [{ label: 'Use template…', title: 'Put the filter and amplifier settings of a preset or user template into this partial', run: useTemplate }, { label: 'Make template…', title: 'Store the filter and amplifier settings of this partial as a user template', run: makeTemplate }],
});
const readTemplates = async (api) => { const n = await read(api, REGION.tname.at, TNAME * TEMPLATES); return range(TEMPLATES, (i) => { const t = D.TNAMES.nameOf(n.subarray(TNAME * i)); api.g.setSlotName?.('template', 0, i, t); return { value: String(i), label: `${i + 1}: ${t || '-- empty --'}`, empty: !t }; }); };
async function useTemplate(api) {
  const l = [...(await readTemplates(api)).filter((x) => !x.empty).map((x) => ({ ...x, label: `User ${x.label}` })), ...D.PRESETS.map((t, i) => ({ value: `p${i}`, label: `Preset ${i + 1}: ${t}` }))], f = await api.form('Use template', [{ key: 'i', label: 'Template', type: 'select', value: l[0].value, options: l }], 'Use'); if (!f) return;
  const preset = /^p\d$/.test(f.i), t = preset ? L.presetOf(await read(api, REGION.preset.at, D.TDATA * TEMPLATES), Number(f.i.slice(1))) : await R.object(api, 'template', Number(f.i)), d = D.withTemplate(api.data, t), h = stateOf(api.g).held.partial, live = h && h.i === cur.partial && same(h.d, api.data); api.setData(d); if (live) await api.send(whole(api.ctx, 'partial', cur.partial, d)); api.refresh?.();
}
async function makeTemplate(api) {
  const l = await readTemplates(api), f = await api.form('Make template', [{ key: 'i', label: 'Template', type: 'select', value: (l.find((x) => x.empty) ?? l[0]).value, options: l }, { key: 'name', label: 'Name', type: 'text', value: nameOf(api.data).slice(-12).trim(), maxLength: 12 }], 'Store', 'This replaces the template selected.'); if (!f) return;
  const i = Number(f.i), name = String(f.name).slice(0, 12), d = D.templateOf(api.data, name || 'TEMPLATE'); cur.template = i; await api.send(whole(api.ctx, 'template', i, d)); api.g.objectData.template = d; api.g.setSlotName?.('template', 0, i, D.TNAMES.nameOf(d)); api.toast?.(`Template ${i + 1} stored.`, 'good');
}
const template = templates.stored('template', { page: 'Template', icon: '◈', label: 'Template', params: D.TEMPLATE_PARAMS, sections: sound, groupInfo: ENVELOPES, mainlib: false, generator: false, note: 'The ten templates of <User Set>. A template puts these settings into a partial. The unit forgets them when it is switched off: use its page System Load/Save, or a complete dump here.', ...(sysDump ? { note: `The ten templates of the unit for its partials. ${sysDump.note}` } : {}) });
template.slots.scanBank = async (api, _b, onName) => { (await readTemplates(api)).forEach((x, i) => onName(i, x.empty ? '' : x.label.slice(x.label.indexOf(':') + 2))); };
if (sysDump) delete template.slots.stored;
template.slots.note = sysDump ? sysDump.note : 'Templates are part of the system settings: System Load/Save on the unit keeps them.';
const sample = samplePage({ M, R, cur, pages, kit: KIT, params: D.SAMPLE_PARAMS, objectMsgs });
const volume = {
  key: 'volume', page: 'Volume', icon: '⚙', label: 'Volume', size: NAMELEN, init: () => putName(new Uint8Array(NAMELEN), 'NEW VOLUME'), params: [], cols: 1, name: nameOf, nameField: nameField('volume'), mainlib: false, sendParam: changed('volume'),
  warning: (ctx) => { const h = stateOf(ctx).held.volume, d = ctx?.data?.volume; return !h ? 'Not read yet, so changes stay in the editor.' : d && !same(d, h.d) ? 'This is not what the unit holds, so changes stay in the editor. Send stores it there.' : null; }, fetch: async (api) => keep(api.g, 'volume', 0, await read(api, 0, NAMELEN)),
  sendAll: { label: 'Send', title: 'Send the name', memory: true, build: (d, ctx) => whole(ctx, 'volume', 0, d) }, toSyx: (d, ctx) => objectMsgs(devOf(ctx), 'volume', 0, d), fromSyx: (msgs) => gather(msgs.filter(dataOf))(0, NAMELEN), note: 'The volume is everything in the current volume memory. Disks are saved under this name.',
};

const lists = (sysDump ?? L).listsPage({ read, put: (ctx, at, d) => put(devOf(ctx), at, d), model, K, REGION });

// ------------------------------------------------------------------ lists of messages: the library, dumps
function itemsOf(msgs, ctx) {
  const seen = new Map(), mine = msgs.filter(dataOf); for (const m of mine) { const x = dataOf(m); for (let a = x.at; a < x.at + x.data.length; a++) { const p = placeOf(a); if (p) seen.set(`${p.key}:${p.i}`, p); } } if (!seen.size) return [];
  const get = gather(mine), out = [];
  for (const { key: k, i } of seen.values()) {
    if (LISTS[k]) { const r = REGION[k], n = r.size * r.count, d = i === 0 ? get(r.at, n) : null; if (d) out.push({ key: k, label: LISTS[k], name: '', object: null, data: d, msgs: put(devOf(ctx), r.at, d) }); continue; }
    const key = k === 'tname' ? 'template' : k; if (!SIZES[key]) continue; const d = INIT[key](); let whole2 = true; for (const [at, x] of piecesOf(key, i, d)) { const v = get(at, x.length); if (v) x.set(v); else if (at === mapAt(key, i) || key === 'template') whole2 = false; } if (!whole2) continue; // (a file may hold the first part of a performance alone)
    const name = (key === 'template' ? D.TNAMES : base).nameOf(d); if (key === 'template' ? !name : isEmpty(d)) continue; out.push({ key: `${key}${i}`, label: `${key === 'sample' ? 'Settings of sample' : cap(WHAT[key])} ${i + 1}`, name, object: key, data: d, msgs: objectMsgs(devOf(ctx), key, i, d) });
  } return out;
}
const step = (key, entry, i, n, name = entry) => { const r = REGION[key], at = r.at + i * r.size, size = n * r.size, end = at + size; return {
  label: n === r.count ? name : `${name} ${i + 1} to ${i + n}`, entry, group: entry, index: i, bytes: (ctx) => ask(devOf(ctx), at, size), accept: (b) => { const x = dataOf(b); return !!x && x.at >= at && x.at < end; }, expect: (got) => bytesIn(got) >= size, timeout: M.answer, quiet: 800, retry: 2, gap: M.rest, seconds: size * M.perByte + M.lag }; };
const steps = (key, entry, per, name) => range(Math.ceil(REGION[key].count / per), (k) => step(key, entry, k * per, Math.min(per, REGION[key].count - k * per), name)), SYSTEM = 'Templates and lists';
const TEXTS = { volume: () => 'volume name', ext: (i) => `performance ${i + 1}, second part`, tname: (i) => `name of template ${i + 1}`, tdata: (i) => `template ${i + 1}`, preset: () => 'preset templates', marks: () => 'mark sets', quick: () => 'quick load lists', ids: () => 'volume IDs' };
const describe = (b) => { if (isRefusal(b)) return `${model}: message refused`; if (!isUnit(b)) return null; const p = placeOf(addrToInt(Array.from(b.slice(5, 9))) / 2); return p ? `${model}: ${b[4] === 0x11 ? 'ask for ' : ''}${TEXTS[p.key]?.(p.i) ?? LISTS[p.key]?.toLowerCase() ?? `${WHAT[p.key]} ${p.i + 1}`}` : `${model}: unknown address`; };

const def = {
  coverage: M.coverage, sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0 }, identity: false, sds: false, minGap: M.rest,
  unitSetup: [
    { name: 'Exclusive RX', value: 'On', required: true, need: 'everything this editor reads and sends. It is Off as delivered.', where: WHERE }, { name: 'Device ID', value: '1', required: true, need: 'everything this editor reads and sends.', where: WHERE, more: 'The number less 1 is the SysEx device ID on this page: 0 for 1.' },
    { name: 'Control Channel', value: '1', need: 'Play on the Performance page.', where: controlWhere, more: 'Program changes on channel 1 then select performances. Parts on channel 1 no longer get program changes.' },
  ],
  recognise: (b) => { const x = dataOf(b); return !!x && !!placeOf(x.at); }, isOwn: (b) => isUnit(b) || isRefusal(b), refusal: (b) => (isRefusal(b) ? 'Exclusive RX is Off, or the message was damaged' : null), isRequest: (b) => isUnit(b) && b[4] === 0x11, describe, simulate: () => simulator(), libraryItems: itemsOf,
  sendQuestion: (msgs) => (msgs.map(dataOf).filter(Boolean).some((x) => placeOf(x.at)?.key === 'sample') ? 'These messages hold the settings of samples, with their places in memory. They fit only the samples they were read with. Send them anyway?' : null),
  fullDump: [step('volume', 'Volume name', 0, 1), step('perf', 'Performances', 0, PERFS), step('ext', 'Performances', 0, PERFS, 'Performances, second part'), ...steps('patch', 'Patches', 32), ...steps('partial', 'Partials', 64), ...steps('sample', 'Sample settings', 128), ...(!sysDump ? [...Object.entries(LISTS).map(([k, t]) => step(k, SYSTEM, 0, REGION[k].count, t)), step('tname', SYSTEM, 0, TEMPLATES, 'Names of the user templates'), step('tdata', SYSTEM, 0, TEMPLATES, 'User templates')] : [])],
  objects: [perf, patch, partial, sample, template, volume], pages: [lists.page, ...more], ...(K ? { opened: K.opened, fullDumpNote: sysDump.note } : {}),
  midiNotes,
};
def._test = { lists, K, cur, R, stateOf, M, itemsOf, D };
return def;
}

export default makeDef({
  id: 'roland-sp700', model: 'SP-700', D: SP700, page: 'its page MIDI Volume Dump', where: 'System, MIDI, then MIDI Volume Dump', controlWhere: 'System, MIDI',
  panel: 'Set Exclusive RX to On and Device ID to 1 on its page MIDI Sample Dump.',
  coverage: 'Edits every performance with its 32 parts and equalizer, every patch, partial and sample setting, the templates, and its volume IDs, quick load lists and mark sets. Samples as WAV files, both ways, over MIDI. Checked with its own OS 1.12 in an emulator, not on hardware.',
  midiNotes: ['Notes, velocity, pitch bend, modulation, hold, volume, pan, aftertouch and one more controller, on the channels of the parts.', 'A program change on the channel of a part puts the patch with that program number into it; on the Control Channel it selects a performance.', 'Samples go in and out as MIDI sample dumps, 16 bits.', 'Set on the unit only: the System pages, EQ On and its mode, controllers of the equalizer, and disks. Mark sets, and new entries of the quick load lists.'],
});

// Korg Grandstage X: the Favorite page (a whole panel setup: five parts, rhythm, effects) and the Program page (one
// part's sound: up to eight patches, each one of the eight sound engines). The settings come from the program's own
// objects (korg-grandstagex-params.js); a slot whose type can change (an effect, a modulator) has one set of controls
// that take the names and ranges of the type it holds.
import { toast, pickFiles, downloadBlob, formDialog, safeFileName } from '../../core/ui/dom.js';
import { DX } from './korg-modwave-desc.js';
import { INT } from './korg-modwave-types.js';
import { clampU, fromStored, toStored, textOf, optionsOf, parseText } from './korg-modwave-values.js';
import * as PB from './korg-modwave-pb.js';
import { GX_DESC, GX_INT, PROGRAM, VOICE, ZONE, MODS, EFFECTS, FX_ROWS, SOURCES, FILTER_TYPES, PERF } from './korg-grandstagex-params.js';
import { M, ENGINES, TRACKS, PARAMS_AT, segs, engineOf, newEffect, newPatch, effectMessage } from './korg-grandstagex-model.js';
import { translators } from './korg-grandstagex-translate.js';
import * as F from './korg-grandstagex-files.js';

export const D = { ...DX, ...GX_DESC };
export const PATCHES = 8;
const NAME_CHARS = /[ A-Za-z0-9!\-~&'@#%()_]/; // the characters of the unit's own names
const NAME = { length: 24, allow: (c) => NAME_CHARS.test(c) };
const OFF = '4b6f7267000000000008000000000000';
const RAW = { n: 'Amount', t: 'NUM', min: -100000, max: 100000, s: { lin: [0.01, 0] }, f: { from: 's', dec: 2, sign: true, pre: '', post: '' } };
const human = (s) => String(s).replace(/_(secs?|time_secs|signed_percent|percent|semitones|db|hz|cents)$/, '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const memo = (m, key, fn) => { if (!m.memo.has(key)) m.memo.set(key, fn()); return m.memo.get(key); };

// ------------------------------------------------------------------ one control
const shape = (d) => {
  const o = d.t === 'NUM' ? null : optionsOf(d);
  return { min: d.min, max: d.max, options: o ?? undefined, format: (u) => textOf(d, u), parse: o ? undefined : (t) => parseText(d, t), input: undefined };
};
/** A setting. at(m): its path as segments, or null when the sound has no such place; d: its value descriptor. */
function value(base, d, at) {
  const has = (data) => !!at(M.model(data));
  return {
    generator: false, ...base, ...shape(d), meta: { d, at },
    get: (data) => { const m = M.model(data); const s = at(m); return s ? M.readU(m, s, d) : clampU(d, 0); },
    set: (data, u) => { const m = M.model(data); const s = at(m); if (s && M.writeU(m, s, d, u)) M.commit(data, m); return data; },
    dynamic: (data) => ({ hidden: !has(data) }),
  };
}
const list = (base, options, get, set, more = {}) => ({ generator: false, ...base, options, get: (d) => get(M.model(d)), set: (d, u) => { const m = M.model(d); if (get(m) !== u && set(m, u) !== false) M.commit(d, m); return d; }, ...more });

// ------------------------------------------------------------------ modulation sources
const OWN = { SGX1: [[842, 'Amp EG'], [846, 'Filter Frequency Note Table'], [850, 'Pitch Note Table'], [854, 'Amp Level Note Table']], AL1: [[842, 'Amp EG'], [854, 'Duophonic Interval']], HD1: [[842, 'Amp EG']], DrumKit: [[842, 'Amp EG']] };
function sources(m, prog, patch) {
  return memo(m, `src:${prog?.join('.')}:${patch?.join('.')}`, () => {
    const out = [...SOURCES];
    const add = (mods, first, tag) => mods.forEach((x, i) => { if (i < 32) out.push([first + 4 * i, `${tag}: ${String(x.name || `Modulator ${i + 1}`).trim()}`]); });
    if (prog) add(M.listAt(m, [...prog, 'modulator']), 458, 'Program');
    if (patch) {
      const e = engineOf(M.messageAt(m, patch.slice(0, -1)));
      add(M.listAt(m, [...patch, 'common', 'common_modulator']), 586, 'Patch');
      add(M.listAt(m, [...patch, 'common', 'voice_modulator']), 714, 'Voice');
      out.push(...(OWN[e?.[0]] || []));
    }
    return out;
  });
}
const withNow = (opts, u) => (opts.some((o) => o[0] === u) ? opts : [...opts, [u, u < 0 ? `Source ${-1 - u}` : `No. ${u}`]]);
/** A modulation source; at(m) -> {s: path of the ModulationSource, prog, patch} or null. */
const source = (base, at) => ({
  generator: false, ...base, options: SOURCES, control: 'list',
  get: (d) => { const m = M.model(d); const a = at(m); return a ? M.readSource(M.messageAt(m, a.s)) : 0; },
  set: (d, u) => { const m = M.model(d); const a = at(m); if (a && M.writeSource(m, a.s, u)) M.commit(d, m); return d; },
  dynamic: (d) => { const m = M.model(d); const a = at(m); return a ? { options: withNow(sources(m, a.prog, a.patch), M.readSource(M.messageAt(m, a.s))) } : { hidden: true }; },
});

// ------------------------------------------------------------------ slots of changing type: effects and modulators
const ROOM_TIME = 'reverb_time_seconds.value'; // the Reverb effect's: Room and Bright Room end at 3 seconds in the program
/** The next free slot i of an effect list, when the sound has i effects: choosing a type there adds one. */
const next = (m, list0, i) => (list0 && M.listAt(m, list0).length === i ? { list: list0, n: i + 1 } : null);
/** n controls that show row i of the type the slot holds. kind(m) -> {rows, at (path of its message), prog, patch} | null. */
function slotParams(base, n, kind) {
  const row = (d, i) => { const m = M.model(d); const k = memo(m, `slot:${base.key}`, () => kind(m)); const r = k?.rows[i]; return r ? { m, k, r, s: [...k.at, ...segs(r[3])] } : null; };
  return Array.from({ length: n }, (_, i) => ({
    generator: false, ...base, key: `${base.key}.${i + 1}`, label: `${base.short || 'Setting'} ${i + 1}`, min: 0, max: 127,
    get: (d) => { const x = row(d, i); return !x ? 0 : x.r[2] === 'source' ? M.readSource(M.messageAt(x.m, x.s)) : M.readU(x.m, x.s, D[x.r[2]]); },
    set: (d, u) => {
      const x = row(d, i);
      if (x && (x.r[2] === 'source' ? M.writeSource(x.m, x.s, u) : M.writeU(x.m, x.s, D[x.r[2]], u))) M.commit(d, x.m);
      return d;
    },
    dynamic: (d) => {
      const x = row(d, i);
      if (!x) return { hidden: true };
      const label = [x.r[0], x.r[1]].filter(Boolean).join(' ');
      if (x.r[2] === 'source') return { label, options: withNow(sources(x.m, x.k.prog, x.k.patch), M.readSource(M.messageAt(x.m, x.s))), control: 'list' };
      const sh = shape(D[x.r[2]]);
      if (x.r[3] === ROOM_TIME && M.num(M.rawAt(x.m, [...x.k.at, 'reverb_type', 'value'])) >= 4) sh.max = Math.min(sh.max, 3000);
      return { label, ...sh };
    },
  }));
}
const FX_MOST = Math.max(...Object.values(FX_ROWS).map((r) => r.length));
const FX_LIST = Object.entries(EFFECTS).map(([u, e]) => [parseInt(u.slice(24, 26), 16), e[0], u]).sort((a, b) => a[1].localeCompare(b[1]));
const FX_UUID = new Map([[0, OFF], ...FX_LIST.map((x) => [x[0], x[2]])]);
const FX_OPTIONS = [[0, 'Off'], ...FX_LIST.map((x) => [x[0], x[1]])];
/** An effect slot: its type and settings. at(m) -> {s: path of the Effect message, prog, patch} or null. */
function effectSlot(base, at, grow = null) {
  const eff = (m) => { const a = at(m); const e = a && M.messageAt(m, a.s); return e ? { a, e, uuid: M.hex(e.type_uuid) || OFF } : null; };
  return [
    {
      ...base, key: `${base.key}.type`, label: 'Type', generator: false, options: FX_OPTIONS, control: 'list',
      get: (d) => { const x = eff(M.model(d)); return x ? parseInt(x.uuid.slice(24, 26), 16) || 0 : 0; },
      set: (d, u) => {
        const m = M.model(d); const x = eff(m); const to = FX_UUID.get(u);
        const g = !x && u && to && grow?.(m);
        if (g) { if (M.resizeList(m, g.list, g.n, () => newEffect(to))) M.commit(d, m); return d; }
        if (!x || !to || to === x.uuid) return d;
        const nu = newEffect(to);
        x.e.type_uuid = nu.type_uuid;
        if (nu.data) x.e.data = nu.data; else delete x.e.data;
        const pre = `${x.a.s.join('.')}.data<`;
        for (const k of [...m.subs.keys()]) if (k.startsWith(pre)) m.subs.delete(k);
        M.touchPath(m, x.a.s);
        M.commit(d, m);
        return d;
      },
      dynamic: (d) => { const m = M.model(d); return { hidden: !eff(m) && !grow?.(m) }; }, relayout: true,
      help: 'A new type starts with the unit\'s own settings for it.',
    },
    ...slotParams(base, FX_MOST, (m) => { const x = eff(m); const msg = x && effectMessage(x.uuid); return msg ? { rows: FX_ROWS[EFFECTS[x.uuid][1]], at: [...x.a.s, `data<${msg}>`], prog: x.a.prog, patch: x.a.patch } : null; }),
  ];
}
const MOD_MOST = Math.max(...Object.values(MODS).map((r) => r.length));
const MOD_KIND = { key_track: 'Key Track', lfo: 'LFO', eg: 'EG', adsr: 'ADSR', analog_adsr: 'Analog ADSR', number_generator: 'Number Generator', modulation_processor: 'Mod Processor', step_sequencer: 'Step Sequencer', note_table: 'Note Table', vector_eg: 'Vector EG', classic_vector_eg: 'Vector EG' };
/** The modulator i of a list: its name and kind (as the sound was made), on or off, its settings. */
function modulatorSlot(base, at) {
  const of = (m) => { const a = at(m); const x = a && M.messageAt(m, a.s); return x ? { a, x, mem: M.memberOf(x) } : null; };
  return [
    { ...base, key: `${base.key}.kind`, label: 'Modulator', readOnly: true, generator: false, options: [[0, '']], get: () => 0, set: (d) => d,
      dynamic: (d) => { const o = of(M.model(d)); return o ? { options: [[0, [String(o.x.name || '').trim(), MOD_KIND[o.mem] || 'not set'].filter(Boolean).join(' - ')]] } : { hidden: true }; } },
    value({ ...base, key: `${base.key}.on`, label: 'Enable' }, D[47], (m) => { const o = of(m); return o ? [...o.a.s, 'enable', 'value'] : null; }),
    ...slotParams(base, MOD_MOST, (m) => { const o = of(m); return o?.mem && MODS[o.mem] ? { rows: MODS[o.mem], at: [...o.a.s, o.mem], prog: o.a.prog, patch: o.a.patch } : null; }),
  ];
}

// ------------------------------------------------------------------ the filters: the type a member of the message
const FILTER_ORDER = ['band_reject', 'high_pass', 'band_pass', 'low_pass'];
const filterMember = (m, at) => M.memberOf(M.messageAt(m, at));
/** Another filter type: the settings of the same name stay. */
function setFilter(m, at, member) {
  const w = M.messageAt(m, at, true);
  if (!w || (M.memberOf(w) ?? '') === member) return false;
  const old = w[M.memberOf(w)];
  for (const f of M.oneofs(w.$t)) delete w[f.name];
  const ref = M.oneofs(w.$t).find((f) => f.name === member)?.ref;
  if (ref) {
    const nu = PB.create(ref);
    for (const f of PB.table(ref).fields) if (old?.[f.name] !== undefined && PB.table(old.$t).fields.some((g) => g.name === f.name && g.type === f.type && g.ref === f.ref)) nu[f.name] = old[f.name];
    PB.edited(nu);
    w[member] = nu;
  }
  PB.edited(w);
  M.touchPath(m, at);
  return true;
}

// ------------------------------------------------------------------ one patch
const sampleNo = (b) => (b?.length === 16 ? b[12] | (b[13] << 8) : 0);
const isKorgSample = (b) => M.hex(b).startsWith('4b6f7267000000000002');
const bankOf = (b) => (b?.length === 16 ? b[10] | (b[11] << 8) : 0);
const bankText = (n) => (n >= 0x8000 ? `Bank ${n & 0x7fff} (flag 80)` : `Bank ${n}`);
/** Change a sample's identifier; one that is not set yet starts in the engine's own bank. */
function putSample(m, p, fn, key) {
  const old = M.rawAt(m, p);
  const b = isKorgSample(old || new Uint8Array(0)) ? Uint8Array.from(old) : Uint8Array.from(M.unhex(key === 'DrumKit' ? '4b6f72670000000000020f0000000000' : '4b6f7267000000000002000000000000'));
  fn(b);
  return M.putBytes(m, p, b);
}
/** A new velocity zone: a copy of the last one, or the engine's sample 1 over all velocities. */
function newZone(key, l) {
  const type = key === 'HD1' ? 'MultiSampleSet.VelocityZone.Gx' : 'DrumSampleSet.VelocityZone.Gx';
  if (l.length) return PB.decode(PB.encode(l[l.length - 1]), type);
  const I = (v) => PB.create('IntParameter', { value: v });
  return PB.create(type, {
    multisample_reference: PB.create('SampleReference', { uuid: M.unhex(key === 'HD1' ? '4b6f7267000000000002000001000000' : '4b6f72670000000000020f0001000000') }), level_percent: 100,
    velocity_zone: PB.create('SlopedDiscreteRange', { range: PB.create('DiscreteRange', { min: I(1), max: I(127) }) }),
  });
}
const PIANOS = [['4b6f7267000000000009ffff91000000', 'GSX Solo Piano A'], ['4b6f7267000000000009ffff94000000', 'GSX Solo Piano B'], ['eb3b343a778011ee8d25a860b627cc89', 'Italian Piano'], ['eb3bfa64778011eea997a860b627cc89', 'Italian Piano Bright'], ['cfadd45c24d011e78e2c7403bd3d276f', 'Upright Piano 1'], ['eb38d410778011ee9ca0a860b627cc89', 'Auto Reverse Piano']];
const PIANO_OPTIONS = PIANOS.map((p, i) => [i + 1, p[1]]);
const STARTS = [[0, 'Off'], ...['1st', '2nd', '3rd', '4th', '5th', '6th'].map((t, i) => [10 + i, t]), ...[1, 2, 3, 4, 5, 6].map((n) => [n, `Point ${n}`])];
const DRUM_KEY = ['drum_kit', 'current_edit_key', 'value'];
const ROUTES = 104; // the most routings of a factory patch: 102; of a program outside its patches: 23
const PROG_ROUTES = 32;

function routeText(m, patch, prog, r) {
  const path = r.holder.join('.');
  const inPatch = patch && path.startsWith(patch.join('.'));
  const rel = r.holder.slice(inPatch ? patch.length : prog.length).join('.');
  const e = inPatch ? engineOf(M.messageAt(m, patch.slice(0, -1))) : null;
  const mod = /^(?:common\.(?:voice|common)_modulator|modulator)\.(\d+)\.(\w+)\.(.*)$/.exec(rel);
  const fx = /effect\.(\d+)\.data<(\w+?)(?:\.Gx)?>\.(.*)$/.exec(rel);
  const norm = rel.replace(/^(filter\.filter\.\d)\.\w+_filter\./, '$1.~.').replace(/drum_sample_osc\.\d+\./, 'drum_sample_osc.@.');
  const rows = mod ? MODS[mod[2]] || [] : fx ? FX_ROWS[fx[2]] || [] : e ? VOICE[e[0]] : PROGRAM;
  const want = mod ? mod[3] : fx ? fx[3] : norm;
  const row = rows.find((x) => typeof x[2] === 'number' && (x[3] === `${want}.value` || x[3] === want || (r.list === 'intensity_modulation' && x[3].startsWith(`${want}.modulation.intensity`))));
  const head = mod ? `${String(M.messageAt(m, r.holder.slice(0, r.holder.indexOf(Number(mod[1])) + 1))?.name || 'Modulator').trim()} ` : fx ? `Effect ${+fx[1] + 1} ` : '';
  const name = row ? [row[0], row[1]].filter(Boolean).join(' ') : human(want.replace(/^.*\.(?=\w+$)/, ''));
  const id = row && (GX_INT[row[2]] ?? INT[row[2]]);
  return { text: head + name, d: D[id] || RAW };
}
/** The modulation routings a sound holds below root (the program: without its patches), as rows. */
function routeRows(base, root, count = ROUTES) {
  const all = (m) => { const x = root(m); return x ? memo(m, `routes:${base.key}`, () => M.modulationsUnder(m, x.at, x.skip)) : []; };
  const out = [];
  for (let i = 0; i < count; i++) {
    const pick = (d) => { const m = M.model(d); const r = all(m)[i]; if (!r) return null; const x = root(m); return { m, r, x, t: memo(m, `rt:${base.key}:${i}`, () => routeText(m, x.patch, x.prog, r)) }; };
    const b = { ...base, group: `Mod ${i + 1}`, generator: false };
    const src = (key, label, field) => source({ ...b, key: `${base.key}.${i}.${key}`, label }, (m) => { const r = all(m)[i]; const x = root(m); return r ? { s: [...r.holder, r.list, 'modulation', r.i, field], prog: x.prog, patch: x.patch } : null; });
    out.push(
      { ...b, key: `${base.key}.${i}.dest`, label: 'Destination', readOnly: true, options: [[0, '']], get: () => 0, set: (d) => d, dynamic: (d) => { const p = pick(d); return p ? { options: [[0, p.t.text]] } : { hidden: true }; } },
      src('src', 'Source', 'source'),
      { ...b, key: `${base.key}.${i}.amt`, label: 'Intensity', min: -100, max: 100,
        get: (d) => { const p = pick(d); return p ? fromStored(p.t.d, M.valueOf(M.modulationOf(p.m, p.r)?.intensity)) : 0; },
        set: (d, u) => { const p = pick(d); if (!p) return d; const w = clampU(p.t.d, u); if (fromStored(p.t.d, M.valueOf(M.modulationOf(p.m, p.r)?.intensity)) !== w && M.writeIntensity(p.m, p.r, toStored(p.t.d, w))) M.commit(d, p.m); return d; },
        dynamic: (d) => { const p = pick(d); return p ? shape(p.t.d) : { hidden: true }; } },
      src('imod', 'Intensity Mod Source', 'intensity_mod_source'),
    );
  }
  return out;
}

/** Where a program or one of its patches is: patch -1 = the program itself. */
function placeOf(m, patch) {
  if (patch < 0) return { at: [], prog: [], patch: null, skip: (a) => a[0] === 'patch' };
  const at = ['patch', patch]; const e = engineOf(M.messageAt(m, at));
  if (!e) return null;
  const r = [...at, `data<${e[3]}>`];
  return { at: r, prog: [], patch: r, engine: e[0], skip: otherKey(m, r) };
}
/** What a new modulation can go to: [{text, holder, float}]: every shown setting whose message holds a modulation list. */
export function destinations(m, patch) {
  const pl = placeOf(m, patch);
  if (!pl) return [];
  const out = [];
  const add = (head, at, rows, fullPath) => {
    for (const [g, l, id, path] of rows) {
      if (typeof id !== 'number' || !/\.value$/.test(path)) continue;
      const s = fullPath ? full(m, () => at, segs(path)) : [...at, ...segs(path)];
      const holder = s?.slice(0, -1);
      const msg = holder && M.messageAt(m, holder);
      if (msg && PB.table(msg.$t).byName.has('modulation_list')) out.push({ text: [head, g, l].filter(Boolean).join(' '), holder, float: /Float/.test(msg.$t) });
    }
  };
  const mods = (at) => M.listAt(m, at).forEach((x, i) => { const mem = M.memberOf(x); if (MODS[mem]) add(String(x.name || `Modulator ${i + 1}`).trim(), [...at, i, mem], MODS[mem]); });
  const fxs = (at) => M.listAt(m, at).forEach((x, i) => { const u = M.hex(x.type_uuid); const msg = effectMessage(u); if (msg) add(`Effect ${i + 1}`, [...at, i, `data<${msg}>`], FX_ROWS[EFFECTS[u][1]] || []); });
  if (patch < 0) { add('', [], PROGRAM); mods(['modulator']); fxs(['effect_rack', 'effect']); } else {
    add('', pl.at, VOICE[pl.engine], true); mods([...pl.at, 'common', 'voice_modulator']); mods([...pl.at, 'common', 'common_modulator']);
    if (pl.engine === 'DrumKit') fxs([...pl.at, 'effect']);
  }
  return out;
}
/** A new modulation (intensity 0) of destination i. */
export function addRouting(d, patch, i, src) {
  const m = M.model(d); const x = destinations(m, patch)[i];
  if (!x || !M.addModulation(m, x.holder, { source: src, intensity: 0, float: x.float })) return false;
  M.commit(d, m);
  return true;
}
export const routingsOf = (m, patch) => { const p = placeOf(m, patch); return p ? M.modulationsUnder(m, p.at, p.skip).map((r) => ({ r, text: routeText(m, p.patch, p.prog, r).text })) : []; };
export function deleteRouting(d, patch, i) {
  const m = M.model(d); const x = routingsOf(m, patch)[i];
  if (!x || !M.removeModulation(m, x.r)) return false;
  M.commit(d, m);
  return true;
}

function patchParams(n) {
  const sec = `p${n + 1}`;
  const holder = ['patch', n];
  const at = (m, key) => memo(m, `pt:${n}`, () => { const p = M.messageAt(m, holder); const e = engineOf(p); return e ? { key: e[0], root: [...holder, `data<${e[3]}>`] } : null; })?.[key];
  const engine = (m, k) => (at(m, 'key') === k ? at(m, 'root') : null);
  const out = [];
  out.push(list({ key: `${sec}.engine`, label: 'Sound Engine', section: sec, group: 'Patch', control: 'list', relayout: true, help: 'Another engine starts as the unit makes a new one: this patch\'s settings are replaced.' },
    [[0, '(no patch)'], ...ENGINES.map((e, i) => [i + 1, e[1]])],
    (m) => { const e = engineOf(M.messageAt(m, holder)); return e ? ENGINES.indexOf(e) + 1 : 0; },
    (m, u) => {
      const l = M.listAt(m, ['patch']);
      if (!u) { if (n !== l.length - 1 || n === 0) return false; return M.resizeList(m, ['patch'], n, () => null); }
      const key = ENGINES[u - 1]?.[0];
      if (!key || n > l.length || engineOf(l[n])?.[0] === key) return false;
      if (n === l.length) return M.resizeList(m, ['patch'], n + 1, () => newPatch(key));
      const nu = newPatch(key); const p = l[n];
      p.type_uuid = nu.type_uuid; p.data = nu.data;
      for (const k of [...m.subs.keys()]) if (k.startsWith(`patch.${n}.`)) m.subs.delete(k);
      M.touchPath(m, holder);
      return true;
    }, { dynamic: (d) => { const m = M.model(d); const l = M.listAt(m, ['patch']).length; const last = n === l - 1 && n > 0; return { hidden: n > l, options: [...(n >= l || last ? [[0, last ? '(remove this patch)' : '(no patch)']] : []), ...ENGINES.map((e, i) => [i + 1, e[1]])] }; } }));
  for (const [key] of ENGINES) {
    const root = (m) => engine(m, key);
    const seen = new Set();
    for (const [group, label, code, path] of VOICE[key]) {
      let k = `${sec}.${key}.${path.replace(/\.value$/, '')}`;
      if (seen.has(k)) k += '.b';
      seen.add(k);
      const base = { key: k, label, section: sec, group: group || (/^(Transpose|Damper Control|Enable Half-Damper|Trigger on Key Off|Delay)$/.test(label) ? 'Patch' : key === 'SGX1' ? 'Piano' : 'Patch') };
      const s0 = segs(path);
      if (code === 'source') { out.push(source(base, (m) => { const r = full(m, root, s0); return r ? { s: r, prog: [], patch: at(m, 'root') } : null; })); continue; }
      if (code === 'effect') { out.push(...effectSlot({ ...base, key: `${sec}.ifx`, group: 'Insert Effect' }, (m) => { const r = root(m); return r && M.messageAt(m, [...r, ...s0]) ? { s: [...r, ...s0], prog: [], patch: r } : null; })); continue; }
      if (code === 'piano') {
        const uuid = (m) => { const r = root(m); return r ? M.hex(M.rawAt(m, [...r, ...s0])) : ''; };
        out.push(list({ ...base, label: 'Piano Type', control: 'list', help: 'The pianos its own favorites use. The unit gives the types numbers; these names are from the sounds that use them.' }, PIANO_OPTIONS,
          (m) => PIANOS.findIndex((p) => p[0] === uuid(m)) + 1 || 1000, (m, u) => { const r = root(m); return r && PIANOS[u - 1] ? M.putBytes(m, [...r, ...s0], M.unhex(PIANOS[u - 1][0])) : false; },
          { dynamic: (d) => { const m = M.model(d); if (!root(m)) return { hidden: true }; const x = uuid(m); return { options: PIANOS.some((p) => p[0] === x) ? PIANO_OPTIONS : [...PIANO_OPTIONS, [1000, x ? 'Another type' : 'Not set']] }; } }));
        continue;
      }
      if (code === 'filter routing') {
        out.push(list({ ...base, control: 'list' }, FILTER_TYPES.routing.map((t, i) => [i, t]),
          (m) => { const r = root(m); if (!r) return 0; const v = M.num(M.rawAt(m, [...r, 'filter', 'routing'])); return v ? v + 1 : /^four_pole/.test(filterMember(m, [...r, 'filter', 'filter', 0]) || '') ? 1 : 0; },
          (m, u) => {
            const r = root(m); if (!r) return false;
            M.putAt(m, [...r, 'filter', 'routing'], u < 2 ? 0 : u - 1);
            const mem = filterMember(m, [...r, 'filter', 'filter', 0]) || 'two_pole_resonant_low_pass_filter';
            setFilter(m, [...r, 'filter', 'filter', 0], mem.replace(/^(two|four)_pole/, u === 1 ? 'four_pole' : 'two_pole'));
            return true;
          }, { dynamic: (d) => ({ hidden: !root(M.model(d)) }) }));
        continue;
      }
      if (code === 'filter type') {
        const types = key === 'AL1' ? FILTER_TYPES.al1.map((t, i) => [i, t[0], t[1]]).filter((t) => t[2] !== null) : FILTER_TYPES.hd1.map((t, i) => [i, t, `two_pole_resonant_${FILTER_ORDER[i]}_filter`]);
        const f = (m) => { const r = root(m); return r && M.messageAt(m, [...r, ...s0]) ? [...r, ...s0] : null; };
        const now = (m) => { const p = f(m); const mem = (p && filterMember(m, p)) || ''; return types.find((t) => t[2] === (key === 'AL1' ? mem : mem.replace('four_pole', 'two_pole')))?.[0] ?? 100; };
        const opts = types.map((t) => [t[0], t[1]]);
        out.push(list({ ...base, control: 'list', relayout: true }, opts, now,
          (m, u) => { const p = f(m); const t = types.find((x) => x[0] === u); if (!p || !t) return false; const four = key !== 'AL1' && /^four/.test(filterMember(m, p) || ''); return setFilter(m, p, four ? t[2].replace('two_pole', 'four_pole') : t[2]); },
          { dynamic: (d) => { const m = M.model(d); return f(m) ? { options: now(m) === 100 ? [...opts, [100, human(filterMember(m, f(m)) || 'None')]] : opts } : { hidden: true }; } }));
        continue;
      }
      out.push(value(base, D[code], (m) => full(m, root, s0)));
    }
  }
  // the samples of a velocity zone: an HD-2 patch's, or the drum key's that is shown
  const zones = (key, rows, max, list0) => {
    out.push(list({ key: `${sec}.${key}.zones`, label: 'Velocity Zones', section: sec, group: key === 'DrumKit' ? 'Drum key zone 1' : 'Velocity zone 1', relayout: true, help: 'How many samples share the velocities. A new zone is a copy of the last one.' },
      Array.from({ length: max + 1 }, (_, i) => [i, String(i)]), (m) => { const l = list0(m); return l ? M.listAt(m, l).length : 0; },
      (m, u) => { const l = list0(m); return l ? M.resizeList(m, l, u, (_, x) => newZone(key, x)) : false; }, { dynamic: (d) => ({ hidden: !list0(M.model(d)) }) }));
    for (let z = 0; z < max; z++) for (const [label, code, path] of rows) {
      const base = { key: `${sec}.${key}.z${z + 1}.${path.replace(/\.value$/, '')}`, label, section: sec, group: `${key === 'DrumKit' ? 'Drum key zone' : 'Velocity zone'} ${z + 1}` };
      const s = (m) => { const l = list0(m); return l && M.listAt(m, l)[z] ? [...l, z, ...segs(path)] : null; };
      if (code === 'sample') {
        out.push({ ...base, label: 'Sample Number', min: 0, max: 65535, input: 'number', generator: false, help: 'The unit\'s number of the sample. Its names are in the unit, not in the sound.',
          get: (d) => { const m = M.model(d); const p = s(m); return p ? sampleNo(M.rawAt(m, p)) : 0; },
          set: (d, u) => { const m = M.model(d); const p = s(m); if (!p || sampleNo(M.rawAt(m, p)) === u) return d; if (putSample(m, p, (b) => { b[12] = u & 255; b[13] = (u >> 8) & 255; }, key)) M.commit(d, m); return d; },
          dynamic: (d) => { const m = M.model(d); const p = s(m); const b = p && M.rawAt(m, p); return p ? { readOnly: !!b?.length && !isKorgSample(b) } : { hidden: true }; } });
        const BANKS = (key === 'HD1' ? [0, 5, 11, 12] : [15, 0x8000]).map((n) => [n, bankText(n)]);
        out.push(list({ ...base, key: `${base.key}.bank`, label: 'Sample Bank', help: 'The banks its own favorites use. The unit gives them numbers.' }, BANKS, (m) => { const p = s(m); return p ? bankOf(M.rawAt(m, p)) : 0; },
          (m, u) => { const p = s(m); return p ? putSample(m, p, (b) => { b[10] = u & 255; b[11] = u >> 8; }, key) : false; },
          { dynamic: (d) => { const m = M.model(d); const p = s(m); if (!p) return { hidden: true }; const b = M.rawAt(m, p); const now = bankOf(b); return { readOnly: !!b?.length && !isKorgSample(b), options: BANKS.some((x) => x[0] === now) ? BANKS : [...BANKS, [now, bankText(now)]] }; } }));
      } else if (/sample_start_offset$/.test(path)) {
        // the stored number: 10-15 the program's "1st"-"6th"; 1, 2 (used by the factory) its emulated text says Off for: shown as Point n
        out.push(list({ ...base, help: 'A start point the sample itself has; how many there are is on the unit.' }, STARTS, (m) => { const p = s(m); return p ? M.num(M.rawAt(m, p)) : 0; }, (m, u) => { const p = s(m); return p ? (M.putAt(m, p, u), true) : false; },
          { dynamic: (d) => { const m = M.model(d); const p = s(m); return p ? { options: withNow(STARTS, M.num(M.rawAt(m, p))) } : { hidden: true }; } }));
      } else out.push(value(base, D[code], s));
    }
  };
  zones('HD1', ZONE.ms, 12, (m) => { const r = engine(m, 'HD1'); return r ? [...r, 'osc', 'multi_sample_set', 'velocity_zone'] : null; });
  zones('DrumKit', ZONE.drum, 8, (m) => { const r = engine(m, 'DrumKit'); return r ? [...r, 'drum_kit', 'drum_sample_osc', drumKey(m, r), 'drum_kit_osc', 'drum_sample_set', 'velocity_zone'] : null; });
  for (let i = 0; i < 4; i++) out.push(...effectSlot({ key: `${sec}.kfx${i + 1}`, section: sec, group: `Kit Effect ${i + 1}` }, (m) => { const r = engine(m, 'DrumKit'); return r && M.listAt(m, [...r, 'effect'])[i] ? { s: [...r, 'effect', i], prog: [], patch: r } : null; }, (m) => { const r = engine(m, 'DrumKit'); return next(m, r && [...r, 'effect'], i); }));
  // its modulators and routings: a tab of their own
  const ms = `m${n + 1}`;
  for (let i = 0; i < 16; i++) out.push(...modulatorSlot({ key: `${ms}.v${i + 1}`, section: ms, group: `Voice Modulator ${i + 1}` }, (m) => { const r = at(m, 'root'); return r && M.listAt(m, [...r, 'common', 'voice_modulator'])[i] ? { s: [...r, 'common', 'voice_modulator', i], prog: [], patch: r } : null; }));
  for (let i = 0; i < 4; i++) out.push(...modulatorSlot({ key: `${ms}.c${i + 1}`, section: ms, group: `Common Modulator ${i + 1}` }, (m) => { const r = at(m, 'root'); return r && M.listAt(m, [...r, 'common', 'common_modulator'])[i] ? { s: [...r, 'common', 'common_modulator', i], prog: [], patch: r } : null; }));
  out.push(...routeRows({ key: `${ms}.r`, section: ms }, (m) => { const r = at(m, 'root'); return r ? { at: r, prog: [], patch: r, skip: otherKey(m, r) } : null; }));
  return out;
}
/** The drum keys that are not shown: their routings are not listed. */
const otherKey = (m, r) => { const k = drumKey(m, r); return (a) => a[a.length - 2] === 'drum_sample_osc' && a[a.length - 1] !== k; };
const drumKey = (m, root) => Math.max(0, Math.min(127, M.num(M.rawAt(m, [...root, ...DRUM_KEY]))));
/** A row's path in a patch: ~ its filter's type, @ the drum key shown; null when it is not there. */
function full(m, root, s0) {
  const r = root(m);
  if (!r) return null;
  const out = [...r];
  for (const x of s0) {
    if (x === '~') { const mem = filterMember(m, out); if (!mem || !M.oneofs('Filter.Gx').find((f) => f.name === mem)) return null; if (!PB.table(M.oneofs('Filter.Gx').find((f) => f.name === mem).ref).byName.has('common')) return null; out.push(mem); } else out.push(x === '@' ? drumKey(m, r) : x);
  }
  return out;
}

// ------------------------------------------------------------------ the Program page
function programParams() {
  const out = [];
  for (const [group, label, code, path] of PROGRAM) out.push(value({ key: path.replace(/\.value$/, ''), label, section: 'prog', group: group || 'Program' }, D[code], () => segs(path)));
  for (let i = 0; i < 25; i++) out.push(value({ key: `macro${i + 1}`, label: `Macro ${i + 1}`, section: 'prog', group: 'Assignable Macros' }, D[70], (m) => (M.listAt(m, ['macro_modifiers', 'assignable'])[i] ? ['macro_modifiers', 'assignable', i, 'value_signed_percent', 'value'] : null)));
  for (const p of out) if (/^macro\d/.test(p.key)) { const i = +p.key.slice(5) - 1; const dyn = p.dynamic; p.dynamic = (d) => { const v = dyn(d); const name = v.hidden ? '' : String(M.listAt(M.model(d), ['macro_modifiers', 'assignable'])[i]?.name || '').trim(); return { ...v, ...(name ? { label: name } : {}) }; }; }
  for (let i = 0; i < PATCHES; i++) out.push(...patchParams(i));
  for (let i = 0; i < 4; i++) out.push(...effectSlot({ key: `fx${i + 1}`, section: 'fx', group: `Effect ${i + 1}` }, (m) => (M.listAt(m, ['effect_rack', 'effect'])[i] ? { s: ['effect_rack', 'effect', i], prog: [], patch: null } : null), (m) => next(m, ['effect_rack', 'effect'], i)));
  for (let i = 0; i < 4; i++) out.push(...modulatorSlot({ key: `pm${i + 1}`, section: 'pmod', group: `Program Modulator ${i + 1}` }, (m) => (M.listAt(m, ['modulator'])[i] ? { s: ['modulator', i], prog: [], patch: null } : null)));
  out.push(...routeRows({ key: 'pr', section: 'pmod' }, () => ({ at: [], prog: [], patch: null, skip: (a) => a[0] === 'patch' }), PROG_ROUTES));
  return out;
}
const PROG_SECTIONS = [{ key: 'prog', label: 'Program' }, ...Array.from({ length: PATCHES }, (_, i) => [{ key: `p${i + 1}`, label: `Patch ${i + 1}` }, { key: `m${i + 1}`, label: `Patch ${i + 1} modulation` }]).flat(), { key: 'fx', label: 'Effects' }, { key: 'pmod', label: 'Program modulation' }];

// ------------------------------------------------------------------ the Favorite page
const OUTS = [[0, 'None'], [1, 'Main Out'], [2, 'Unison'], [3, 'Reverb/Delay']];
function busParam(base, at) {
  return list({ ...base, control: 'list' }, OUTS, (m) => { const b = M.messageAt(m, at); const t = M.num(b?.type); return t === 5 ? 1 : t === 2 ? (M.num(b.index) === 6 ? 2 : 3) : 0; },
    (m, u) => {
      const b = M.messageAt(m, at, true); if (!b) return false;
      delete b.index; delete b.name; b.type = [0, 5, 2, 2][u];
      if (u === 1) b.name = 'Main'; else if (u > 1) b.index = u + 4;
      M.touchPath(m, at);
      return true;
    }, { dynamic: (d) => ({ hidden: !M.messageAt(M.model(d), at.slice(0, -1)) }) });
}
function perfParams() {
  const out = [];
  const G = (label, group, id, path, section = 'perf') => out.push(value({ key: path.replace(/\.value$/, ''), label, section, group }, D[id], () => segs(`${PARAMS_AT}.${path}`)));
  G('Timbre', 'Parts', PERF.timbre, 'timbre_status.value'); G('Split Point', 'Parts', PERF.split, 'split_point_note_number.value'); G('Swap Split', 'Parts', PERF.on, 'swap_split.value'); G('Layer Type', 'Parts', PERF.layer, 'layer_type.value');
  G('SW1', 'Parts', PERF.on, 'sw1.value'); G('SW2', 'Parts', PERF.on, 'sw2.value');
  const O = (label, id, path) => out.push(value({ key: path.replace(/\.value$/, ''), label, section: 'perf', group: 'Keyboard' }, D[id], () => segs(path)));
  O('Octave Shift', PERF.octave, 'octave_shift.value'); O('Transpose', PERF.transpose, 'transpose.value');
  G('Key Touch', 'Keyboard', PERF.on, 'dynamics_enable.value'); G('Key Touch Depth', 'Keyboard', PERF.dyn, 'dynamics_depth.value');
  G('Type', 'Reverb/Delay', PERF.rtype, 'reverb_type.value'); G('Time', 'Reverb/Delay', PERF.rtime, 'reverb_time_second.value'); G('Depth', 'Reverb/Delay', PERF.pct, 'reverb_depth_percent.value');
  G('Unison', 'Unison and compressor', PERF.on, 'unison_enable.value'); G('Unison Depth', 'Unison and compressor', PERF.uni, 'unison_depth.value'); G('Compressor', 'Unison and compressor', PERF.on, 'compressor_enable.value'); G('Compressor Depth', 'Unison and compressor', PERF.comp, 'compressor_depth.value');
  G('Effect', 'Audio In', PERF.ifx, 'audio_in_ifx_type.value'); G('Isolator Preset', 'Audio In', PERF.iso, 'audio_in_ifx_isolator_preset.value'); G('Filter Preset', 'Audio In', PERF.mmf, 'audio_in_ifx_multi_mode_filter_preset.value');
  TRACKS.concat('AudioIn', 'Unison', 'Reverb/Delay').slice(0, 5).forEach((t, i) => G(t, 'SW1 and SW2 act on', PERF.on, `track_params.${i}.enable_sw1_2.value`));
  // the rhythm
  const A = (label, id, path, group = 'Rhythm') => out.push(value({ key: `arrange.${path.replace(/\.value$/, '')}`, label, section: 'rhythm', group }, D[id], () => segs(`arrange_player.${path}`)));
  out.push({ key: 'arrange.style', label: 'Style Number', section: 'rhythm', group: 'Rhythm', min: 1, max: 128, input: 'number', generator: false, help: 'The number in the unit\'s style list. The names are in the unit.',
    get: (d) => M.num(M.rawAt(M.model(d), segs('arrange_player.style_performance_number.value'))) + 1,
    set: (d, u) => { const m = M.model(d); if (M.num(M.rawAt(m, segs('arrange_player.style_performance_number.value'))) !== u - 1) { M.putAt(m, segs('arrange_player.style_performance_number.value'), u - 1); M.commit(d, m); } return d; } });
  A('Variation', PERF.element, 'style_element_number.value'); A('Tempo', PERF.bpm, 'style_tempo_bpm.value'); A('Bass Inversion', PERF.on, 'bass_inversion.value'); A('Clock', PERF.clock, 'clock_mode.value'); A('Synchro Start', PERF.sync, 'keyboard_synchro_mode.value');
  G('Scan Zone', 'Chord', PERF.scan, 'scan_zone.value', 'rhythm'); G('Scan Zone Bottom', 'Chord', PERF.key, 'scan_zone_bottom_note_number.value', 'rhythm'); G('Scan Zone Top', 'Chord', PERF.key, 'scan_zone_top_note_number.value', 'rhythm'); G('Chord Lock', 'Chord', PERF.lock, 'chord_lock_mode.value', 'rhythm');
  G('Chord Progression', 'Chord', PERF.on, 'chord_progression_enable.value', 'rhythm'); G('Progression Key', 'Chord', PERF.pkey, 'chord_progression_key.value', 'rhythm'); G('Tempo Lock', 'Rhythm', PERF.on, 'rhythm_tempo_lock.value', 'rhythm');
  const pt = segs(`${PARAMS_AT}.chord_progression_type`);
  out.push(list({ key: 'chord_progression_type', label: 'Progression', section: 'rhythm', group: 'Chord', control: 'list' }, optionsOf({ ...D[PERF.prog], t: 'STRING_LIST' }) || Array.from({ length: 42 }, (_, i) => [i + 1, i < 22 ? String(i + 1) : `User ${i - 21}`]),
    (m) => { const x = M.messageAt(m, pt); return x?.user !== undefined ? 23 + M.num(x.user) : 1 + M.num(x?.preset); },
    (m, u) => { const x = M.messageAt(m, pt, true); if (!x) return false; delete x.user; delete x.preset; if (u > 22) x.user = u - 23; else x.preset = u - 1; M.touchPath(m, pt); return true; }));
  [['Drums', 0], ['Bass', 1]].forEach(([t, i]) => {
    const p = `arranger_track.${i}.common_parameters.`; const g = `Rhythm ${t}`;
    A('Volume', PERF.rvol, `${p}mixer_volume.value`, g); A('Pan', 61, `${p}pan.pan_signed_percent.value`, g); A('Mute', PERF.on, `${p}mute_on.value`, g); A('Effect Send', PERF.rsend, `${p}send_mfx_1.value`, g); A('MIDI Channel', PERF.rin, `${p}input_midi_ch.value`, g);
  });
  // the parts
  const K = [['Bottom Key', 53, 'key_zone.range.min.value'], ['Top Key', 53, 'key_zone.range.max.value'], ['Bottom Velocity', PERF.vel, 'velocity_zone.range.min.value'], ['Top Velocity', PERF.vel, 'velocity_zone.range.max.value']];
  [...TRACKS, 'Audio In', 'Unison', 'Reverb/Delay'].forEach((name, i) => {
    const kind = i < 5 ? 'instrument_track' : i === 5 ? 'audio_track' : 'aux_track';
    const root = ['track', i, kind];
    const has = (m) => !!M.messageAt(m, root);
    const T = (label, id, path, more) => out.push({ ...value({ key: `t${i + 1}.${path.replace(/\.value$/, '')}`, label, section: 'parts', group: name, ...more }, D[id], (m) => (has(m) ? [...root, ...segs(path)] : null)) });
    if (i < 5) out.push({ key: `t${i + 1}.program`, label: 'Program', section: 'parts', group: name, readOnly: true, generator: false, options: [[0, '']], get: () => 0, set: (d) => d, help: 'Program - edit opens it in the Program page.',
      dynamic: (d) => ({ options: [[0, String(M.messageAt(M.model(d), [...root, 'Program'])?.name || '(no name)')]] }) });
    T('Enable', 47, 'common.enable_track.value'); T('Volume', 11, 'common.output.volume_db.value'); T('Pan', 61, 'common.output.pan.value'); T('Mute', 45, 'common.mute.value');
    out.push(busParam({ key: `t${i + 1}.bus`, label: 'Output', section: 'parts', group: name }, [...root, 'common', 'output', 'target_signal']));
    if (i < 6) {
      const send = (m) => (has(m) && M.listAt(m, [...root, 'common', 'send'])[0] ? [...root, 'common', 'send', 0] : null);
      out.push(value({ key: `t${i + 1}.send`, label: 'Reverb/Delay Send', section: 'parts', group: name }, D[11], (m) => { const s = send(m); return s ? [...s, 'volume_db', 'value'] : null; }));
    }
    if (i < 5) {
      T('Octave Shift', 225, 'octave_shift.value'); T('Tune', 226, 'tune_cents.value');
      T('Damper', 47, 'common.enable_midi_damper.value'); T('Other Controllers', 47, 'common.enable_midi_other_controllers.value');
      T('Use Global MIDI Channel', 47, 'common.use_global_midi_channel.value'); T('MIDI Channel', 50, 'common.midi_input_channel.value');
      for (const [l, id, p] of K) if (id) T(l, id, `common.${p}`);
    }
  });
  // the effects
  const slot = (key, group, s) => out.push(...effectSlot({ key, section: 'fx', group }, (m) => (M.messageAt(m, s) ? { s, prog: null, patch: null } : null)));
  slot('afx', 'Audio In Effect', ['track', 5, 'audio_track', 'effect_rack', 'effect', 0]); slot('ufx', 'Unison Effect', ['track', 6, 'aux_track', 'effect_rack', 'effect', 0]); slot('rfx', 'Reverb/Delay Effect', ['track', 7, 'aux_track', 'effect_rack', 'effect', 0]);
  ['Master 1: tone', 'Master 2: EQ', 'Master 3: limiter'].forEach((g, i) => slot(`mfx${i + 1}`, g, ['audio_output_channel', 0, 'post_fader_effect_rack', 'effect', i]));
  return out;
}
const PERF_SECTIONS = [{ key: 'perf', label: 'Favorite' }, { key: 'parts', label: 'Parts' }, { key: 'rhythm', label: 'Rhythm' }, { key: 'fx', label: 'Effects' }];

// ------------------------------------------------------------------ names
export const nameOf = (d) => { const m = M.model(d); return String(m.root.name ?? m.info.name ?? '').replace(/\s+$/, ''); };
export function setName(d, text) {
  const m = M.model(d);
  const name = [...String(text)].filter((c) => NAME.allow(c)).join('').slice(0, NAME.length);
  if ((m.root.name ?? '') === name && (m.info.name ?? '') === name) return d;
  m.root.name = name; PB.edited(m.root); m.info.name = name;
  M.commit(d, m);
  return d;
}

// ------------------------------------------------------------------ between the pages, and files
const infoBytes = (name) => PB.encode(PB.create('ObjectInfo', { name }));
/** A part's program out of a favorite, as the Program page's data. */
export function programOf(perf, track) {
  const p = M.messageAt(M.model(perf), ['track', track, 'instrument_track', 'Program']);
  return p ? M.pack('prog', PB.encode(p), infoBytes(String(p.name || TRACKS[track]))) : null;
}
/** A program put into a part of a favorite (a copy of its data). */
export function putProgram(perf, track, prog) {
  const d = Uint8Array.from(perf); const m = M.model(d);
  const at = ['track', track, 'instrument_track'];
  const t = M.messageAt(m, at);
  if (!t) return null;
  t.Program = PB.decode(Uint8Array.from(M.unpack(prog).msg), 'Program.Gx');
  const pre = [...at, 'Program'].join('.');
  for (const k of [...m.subs.keys()]) if (k.startsWith(pre)) m.subs.delete(k);
  M.touchPath(m, at);
  PB.edited(m.root, m.root.track[track], t);
  M.commit(d, m);
  return d;
}
const pickTrack = async (title, note) => { const r = await formDialog(title, [{ key: 't', label: 'Part', type: 'select', value: '0', options: TRACKS.map((t, i) => ({ value: String(i), label: t })) }], 'OK', note); return r ? Number(r.t) : null; };
const slotLabel = F.slotText;
const pickPlace = async (m, title) => {
  const list0 = [{ value: '-1', label: 'The program' }, ...M.listAt(m, ['patch']).map((p, i) => ({ value: String(i), label: `Patch ${i + 1}: ${engineOf(p)?.[1] ?? 'unknown'}` }))];
  const r = await formDialog(title, [{ key: 'p', label: 'Of', type: 'select', value: list0.length > 1 ? '0' : '-1', options: list0 }], 'Next');
  return r ? Number(r.p) : null;
};
export async function openFavorite(g, bytes, from) {
  const l = F.favoritesOf(bytes);
  if (!l.length) { toast(`No Grandstage X favorite in ${from}.`, 'warn'); return; }
  let i = 0;
  if (l.length > 1) { const r = await formDialog(`Open a favorite of ${from}`, [{ key: 'i', label: 'Favorite', type: 'select', value: '0', options: l.map((x, k) => ({ value: String(k), label: `${slotLabel(k)} ${x.name}` })) }], 'Open'); if (!r) return; i = Number(r.i); }
  g.setObjectData('perf', l[i].data, { unsent: true });
  toast(`${l[i].name} is in the Favorite page.`, 'good');
  g.nav?.('perf');
}
const readPicked = async () => { const f = await pickFiles('.fav,.FAV', false); return f?.length ? { name: f[0].name, bytes: new Uint8Array(await f[0].arrayBuffer()) } : null; };
const ACTIONS = {
  perf: [
    { label: 'Open file...', title: 'A favorite of a .FAV file the unit saved (SYSTEM: SAVE Favorites)', run: async (api) => { const f = await readPicked(); if (f) await openFavorite(api.g, f.bytes, f.name); } },
    { label: 'Save into a .FAV file...', title: 'This favorite into a place of a file the unit saved, for LOAD Favorites on the unit',
      run: async (api) => {
        const f = await readPicked(); if (!f) return;
        const l = F.favoritesOf(f.bytes);
        if (!l.length) { toast(`${f.name} is not a Grandstage X favorites file.`, 'warn'); return; }
        const r = await formDialog('Save into a favorites file', [{ key: 'i', label: 'Place', type: 'select', value: '0', options: l.map((x, k) => ({ value: String(k), label: `${slotLabel(k)} ${x.name}` })) }], 'Save', 'The other favorites of the file stay. Put the new file in KORG/GrandstageX on the USB drive; LOAD Favorites replaces favorites on the unit.');
        if (!r) return;
        downloadBlob(F.replaceFavorite(f.bytes, Number(r.i), api.data), safeFileName(f.name));
      } },
    { label: 'Program - edit...', title: 'The program of a part in the Program page', run: async (api) => { const t = await pickTrack('Edit the program of a part'); const d = t === null ? null : programOf(api.data, t); if (d) { api.g.setObjectData('prog', d, { unsent: true }); api.g.nav?.('prog'); } } },
  ],
  prog: [
    { label: 'Add modulation...', title: 'A new modulation of a setting, intensity 0', run: async (api) => {
      const m = M.model(api.data); const p = await pickPlace(m, 'Add a modulation'); if (p === null) return;
      const to = destinations(m, p); const pl = placeOf(m, p);
      const r = await formDialog('Add a modulation', [{ key: 'd', label: 'Destination', type: 'select', value: '0', options: to.map((x, i) => ({ value: String(i), label: x.text })) }, { key: 's', label: 'Source', type: 'select', value: String(SOURCES[0][0]), options: sources(m, pl.prog, pl.patch).map(([u, t]) => ({ value: String(u), label: t })) }], 'Add');
      if (!r) return;
      const d = Uint8Array.from(api.data);
      if (addRouting(d, p, Number(r.d), Number(r.s))) api.g.setObjectData('prog', d, { edit: true });
    } },
    { label: 'Delete modulation...', run: async (api) => {
      const m = M.model(api.data); const p = await pickPlace(m, 'Delete a modulation'); if (p === null) return;
      const l = routingsOf(m, p);
      if (!l.length) { toast('No modulations here.', 'warn'); return; }
      const r = await formDialog('Delete a modulation', [{ key: 'i', label: 'Modulation', type: 'select', value: '0', options: l.map((x, i) => ({ value: String(i), label: `${i + 1}: ${x.text}` })) }], 'Delete');
      if (!r) return;
      const d = Uint8Array.from(api.data);
      if (deleteRouting(d, p, Number(r.i))) api.g.setObjectData('prog', d, { edit: true });
    } },
    { label: 'Put into the favorite...', title: 'This program as the sound of a part of the Favorite page', run: async (api) => {
      const t = await pickTrack('Put the program into a part', 'It replaces the part\'s program in the Favorite page.'); if (t === null) return;
      const p = putProgram(api.g.objectData?.('perf') ?? api.g.getObjectData?.('perf') ?? M.initPerformance(), t, api.data);
      if (p) { api.g.setObjectData('perf', p, { unsent: true }); toast(`${nameOf(api.data)} is now the ${TRACKS[t]} program of the favorite.`, 'good'); api.g.nav?.('perf'); }
    } },
  ],
};

export function soundObject(kind) {
  const params = kind === 'perf' ? perfParams() : programParams();
  const label = kind === 'perf' ? 'Favorite' : 'Program';
  const groupInfo = {};
  if (kind === 'prog') {
    for (const g of new Set(params.map((p) => p.group))) if (/Note Table$/.test(g)) {
      groupInfo[g] = { wide: true, pattern: ({ params: ps }) => { const st = ps.filter((p) => p.group === g); const d = st[0].meta.d; return { length: 128, end: 128, groups: [], lanes: [{ label: g.replace(/ Note Table$/, ''), kind: 'bar', steps: st, min: d.min, max: d.max, zero: d.min < 0 ? 0 : d.min, end: 128 }] }; } };
    }
  }
  const tr = translators(kind);
  return {
    key: kind, page: label, label, icon: kind === 'perf' ? '◈' : '◇', notLive: true, params, sections: kind === 'perf' ? PERF_SECTIONS : PROG_SECTIONS, sectionLabel: 'Pages', cols: 3, groupInfo, libraryParams: 'shown',
    init: () => M.initData(kind), name: nameOf,
    nameField: { length: NAME.length, get: nameOf, set: setName, allow: (code) => NAME.allow(String.fromCharCode(code)), help: `The ${label.toLowerCase()}'s name: up to ${NAME.length} characters.` },
    emptySection: () => 'Nothing here applies to this sound.',
    note: kind === 'perf' ? 'A favorite goes to the unit in its .FAV file on a USB drive.' : 'A program is part of a favorite: put it into a part, then save the favorite.',
    actions: ACTIONS[kind], generator: false, toCommon: tr.toCommon, fromCommon: tr.fromCommon,
  };
}
export const _test = { ROUTES, otherKey, FX_OPTIONS, FX_UUID, routeText, sources, full, drumKey };

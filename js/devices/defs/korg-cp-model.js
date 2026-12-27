// Korg CommonProduct instruments (modwave, wavestate, multi/poly): the Performance and Program data the editor keeps, and
// how its parameters read and write them (no DOM). One engine, a model per instrument: createModel(C), C:
//   kinds   {perf, prog}: {magic (4 bytes), type (the message), label, size (every sound's data is at least this long)}
//   init()  {perf, info, prog, progInfo}: the starting sounds, message and ObjectInfo bytes
//   voice   the message of a patch ("DwxModel")
//   held    (optional) (holder, hex) -> the message its data bytes hold, before voice and the effect types are asked
//   codes   the parameter keys' short codes ("code=field name" ...)
//   fx      {effect type uuid: Effect message (base64)}: a new effect's data
//   desc, fxTypes, int (optional; createSound takes them too)  the instrument's own value descriptors {id: descriptor},
//           effect types {uuid: message} and modulation intensities {descriptor: the intensity's}, beside the shared ones
//   members {"Wrapper.member": base64}: a type's new settings; steps {type: base64}: a lane's new step
//
// Editor data (an object's Uint8Array):
//   the kind's magic ("MWPF" a modwave Performance, "MWPG" a Program), u32 LE message length, u32 LE ObjectInfo length,
//   u32 LE stamp (new at every write: the decoded model is cached by it), the message bytes, the ObjectInfo bytes,
//   zeros (room for edits). Data read from a file or the unit is kept as it came: what is not edited saves byte for byte.
// Paths: a parameter's place in the message, the protobuf field names joined by dots, numbers for the elements of
// repeated fields and data<Type> for the bytes holding a message of their own (a patch's voice model, an effect's
// parameters): "track.0.instrument_track.Program.patch.0.data<DwxModel>.filter.polysix_filter.common.
// frequency_semitones.value". Its key is the path written short (shortKey: "LA.DW.Fi.PF.Co.FS.Va"; longKey reads it
// back). Values: the unit's integer u of the descriptor (korg-modwave-values.js), stored as the
// field's type wants it. Sources of modulation: u of the unit's source lists <-> {type, output_index}.

import * as PB from './korg-modwave-pb.js';
import { DX } from './korg-modwave-desc.js';
import { FX as FX_SHARED } from './korg-modwave-types.js';
import { MESSAGES } from './korg-modwave-schema.js';
import { toStored, fromStored, clampU } from './korg-modwave-values.js';

/** The model functions of one instrument (C: above). */
export function createModel(C) {
  const D = C.desc ? { ...DX, ...C.desc } : DX;                             // value descriptors, the instrument's own added
  const FX_TYPE = C.fxTypes ? { ...FX_SHARED, ...C.fxTypes } : FX_SHARED;   // an effect type's message
  const FX_INIT = C.fx;
  const MEMBER = C.members;
  const STEPS = C.steps;

  // ------------------------------------------------------------------ the data
  const HEAD = 16;
  const SLACK = 16384; // room for edits (modulations added, an effect or a modulator of another type)
  // C.kinds[..].size: every sound's data is at least this long, the same as init(), so a library patch loaded into init() (the
  // generic objectFromPatch) is neither cut nor left with init's bytes behind it. Of 1,797 performances and 761 programs
  // (the user's files) the largest holds 43,280 and 20,604 bytes: with the room for edits, 59,664 and 36,988.
  const KINDS = C.kinds;
  const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const newStamp = () => (Math.floor(Math.random() * 0xfffffffe) + 1) >>> 0;
  const u32 = (d, i) => (d[i] | (d[i + 1] << 8) | (d[i + 2] << 16) | (d[i + 3] << 24)) >>> 0;
  const put32 = (d, i, v) => { d[i] = v & 255; d[i + 1] = (v >>> 8) & 255; d[i + 2] = (v >>> 16) & 255; d[i + 3] = (v >>> 24) & 255; };
  const hex = (u8) => Array.from(u8 || [], (b) => b.toString(16).padStart(2, '0')).join('');
  const unhex = (s) => Uint8Array.from((String(s).match(/../g) || []).map((x) => parseInt(x, 16)));

  /** 'perf' | 'prog' | null. */
  function kindOf(d) {
    if (!d || d.length < HEAD) return null;
    for (const [k, x] of Object.entries(KINDS)) if (x.magic.every((b, i) => d[i] === b)) return k;
    return null;
  }

  /** Editor data of a kind from message and ObjectInfo bytes (its length: the kind's size, or the bytes and room for
   *  edits in 4 KB steps when they need more). */
  function pack(kind, msg, info, size = 0) {
    const need = HEAD + msg.length + info.length;
    const d = new Uint8Array(Math.max(size, KINDS[kind].size, Math.ceil((need + SLACK) / 4096) * 4096));
    d.set(KINDS[kind].magic, 0);
    write(d, msg, info);
    return d;
  }
  function write(d, msg, info) {
    const need = HEAD + msg.length + info.length;
    if (need > d.length) throw new Error(`This change makes the ${KINDS[kindOf(d)]?.label.toLowerCase() || 'sound'} ${need} bytes, more than the editor's ${d.length}: save it and open the file again.`);
    put32(d, 4, msg.length);
    put32(d, 8, info.length);
    put32(d, 12, newStamp());
    d.set(msg, HEAD);
    d.set(info, HEAD + msg.length);
    d.fill(0, need);
  }
  /** Data of a sound cut short (its bytes need more than the data holds: a library patch fitted into a smaller init()).
   *  Read as anything else it would be another sound, so every reader gets this error. */
  class CutShort extends Error {
    constructor(kind, need, have) {
      super(`This ${KINDS[kind]?.label.toLowerCase() || 'sound'} is cut short: it needs ${need} bytes, the editor holds ${have}. Open it from its file or Branch Library entry.`);
      this.name = 'CutShort';
      this.need = need;
      this.have = have;
    }
  }
  /** True for data with a sound's magic whose bytes go beyond it. */
  function isCut(d) {
    return !!kindOf(d) && HEAD + u32(d, 4) + u32(d, 8) > d.length;
  }
  /** {kind, msg, info} (bytes) of editor data, or null. */
  function unpack(d) {
    const kind = kindOf(d);
    if (!kind) return null;
    const ml = u32(d, 4);
    const il = u32(d, 8);
    if (HEAD + ml + il > d.length) return null;
    return { kind, msg: d.subarray(HEAD, HEAD + ml), info: d.subarray(HEAD + ml, HEAD + ml + il) };
  }

  // ------------------------------------------------------------------ the starting sounds
  let initParts = null;
  function inits() {
    if (initParts) return initParts;
    initParts = C.init();
    return initParts;
  }
  /** The starting Performance (the modwave: the unit's " Init Performance"). */
  const initPerformance = () => { const x = inits(); return pack('perf', x.perf, x.info); };
  /** The starting Program. */
  const initProgram = () => { const x = inits(); return pack('prog', x.prog, x.progInfo); };
  const initData = (kind) => (kind === 'prog' ? initProgram() : initPerformance());
  const initModels = {};
  /** The decoded model of a kind's starting sound (one, kept: read it, never edit it). */
  function initModel(kind) {
    if (!initModels[kind]) {
      const u = unpack(initData(kind));
      initModels[kind] = { kind, root: PB.decode(Uint8Array.from(u.msg), KINDS[kind].type), info: PB.decode(u.info, 'ObjectInfo'), subs: new Map(), conds: new Map(), memo: new Map() };
    }
    return initModels[kind];
  }

  // ------------------------------------------------------------------ the decoded model
  // {kind, root (Performance or Program), info (ObjectInfo), subs (data<Type> messages by path), conds / memo (what the
  // pages ask again and again, cleared by every write)}
  const cache = new Map();
  const keyOf = (d) => `${d[3]}:${u32(d, 12)}:${u32(d, 4)}:${u32(d, 8)}`;
  let deferred = null;

  function model(d) {
    if (deferred?.d === d) return deferred.m;
    // empty data or other bytes: the Init Performance; a sound cut short is never read as another
    if (!kindOf(d)) d = initPerformance();
    else if (isCut(d)) throw new CutShort(kindOf(d), HEAD + u32(d, 4) + u32(d, 8), d.length);
    const key = keyOf(d);
    let m = cache.get(key);
    if (m) { cache.delete(key); cache.set(key, m); return m; }
    const u = unpack(d);
    // keep: what is not edited encodes as the bytes it came from (fast, and byte for byte); a copy, as d is rewritten
    m = {
      kind: u.kind, root: PB.decode(Uint8Array.from(u.msg), KINDS[u.kind].type, { keep: true }), info: PB.decode(u.info, 'ObjectInfo'),
      subs: new Map(), conds: new Map(), memo: new Map(),
    };
    cache.set(key, m);
    while (cache.size > 8) cache.delete(cache.keys().next().value);
    return m;
  }

  /** The data<Type> messages written back into their bytes (deepest first). */
  function flushSubs(m) {
    const dirty = [...m.subs.values()].filter((s) => s.dirty).sort((a, b) => b.key.length - a.key.length);
    for (const s of dirty) { s.holder.data = PB.encode(s.msg); s.dirty = false; }
  }

  /** Write an edited model back into d (a new stamp); inside batch(d) once, at its end. */
  function commit(d, m) {
    m.conds.clear();
    m.memo.clear();
    if (deferred?.d === d) { deferred.dirty = true; return; }
    flushSubs(m);
    const old = keyOf(d);
    write(d, PB.encode(m.root), PB.encode(m.info));
    cache.delete(old);
    cache.set(keyOf(d), m);
  }

  /** fn() with every edit of d kept in its model and written into d once, at the end (the Generator's children). */
  function batch(d, fn) {
    if (deferred || !kindOf(d)) return fn();
    put32(d, 12, newStamp()); // a stamp of its own: a copy of other data never shares that data's model
    deferred = { d, m: model(d), dirty: false };
    try { return fn(); } finally {
      const x = deferred;
      deferred = null;
      if (x.dirty) commit(d, x.m);
    }
  }

  // ------------------------------------------------------------------ paths
  const DATA = /^data<([\w.]+)>$/;
  /** "a.0.b" -> ['a', 0, 'b']. */
  const segsOf = (path) => String(path).split('.').map((s) => (/^\d+$/.test(s) ? Number(s) : s));

  // ------------------------------------------------------------------ the parameters' keys
  // A parameter's key is its path written short (the Head Library keeps every key): each field name as its code
  // (korg-modwave-keys.js: "Co" common), a few chains as one ("LA" track.0.instrument_track.Program), an effect's
  // data<NameEffect> as <Name>, "#type" as "#", "#count" (how many elements a list holds) as "#n". Codes start with a capital, which no field name but "Program" does, so
  // every key reads back to its path. The routings' keys (mod.A.0.src) have no codes in them.
  const CODE_TABLE = C.codes.split(' ').map((x) => { const i = x.indexOf('='); return [x.slice(0, i), x.slice(i + 1)]; });
  const CHAINS = CODE_TABLE.filter(([, n]) => n.includes('.')).map(([c, n]) => [c, n.split('.')]).sort((a, b) => b[1].length - a[1].length);
  const CODE = new Map(CODE_TABLE.filter(([, n]) => !n.includes('.')).map(([c, n]) => [n, c]));
  const NAME = new Map(CODE_TABLE);
  /** The key of a path ("track.0.instrument_track.Program.patch.0.data<DwxModel>.filter.polysix_filter.common.
   *  frequency_semitones.value" -> "LA.DW.Fi.PF.Co.FS.Va"). */
  function shortKey(path) {
    const s = String(path).split('.');
    const out = [];
    for (let i = 0; i < s.length;) {
      const ch = CHAINS.find(([, seq]) => seq.every((x, j) => s[i + j] === x));
      if (ch) { out.push(ch[0]); i += ch[1].length; continue; }
      let x = s[i++];
      const t = x.endsWith('#type');
      const n = x.endsWith('#count');
      if (t) x = x.slice(0, -5);
      if (n) x = x.slice(0, -6);
      const e = /^data<(\w+)Effect>$/.exec(x);
      x = e ? `<${e[1]}>` : CODE.get(x) ?? x;
      out.push(t ? `${x}#` : n ? `${x}#n` : x);
    }
    return out.join('.');
  }
  /** The path of a key (shortKey's inverse; a path or a routing's key comes back as it is). */
  function longKey(key) {
    return String(key).split('.').map((x0) => {
      let x = x0;
      const t = x.endsWith('#');
      const n = x.endsWith('#n');
      if (t) x = x.slice(0, -1);
      if (n) x = x.slice(0, -2);
      const e = /^<(\w+)>$/.exec(x);
      x = e ? `data<${e[1]}Effect>` : NAME.get(x) ?? x;
      return t ? `${x}#type` : n ? `${x}#count` : x;
    }).join('.');
  }
  /** The segments of a key's path (a type's key "...#": its object's; a count's "...#n": its list's). */
  const segsOfKey = (key) => segsOf(longKey(key).replace(/#(type|count)$/, ''));
  /** The message type a data<Type> holder holds now (null: none, or another one). */
  function heldType(holder) {
    const own = holder && C.held?.(holder, hex); // an instrument with several voice messages, or data<Type> places of its own
    if (own) return own;
    if (holder?.$t === 'VoiceModelPatch') return C.voice;
    if (holder?.$t === 'Effect') return FX_TYPE[hex(holder.type_uuid)] || null;
    return null;
  }
  function subOf(m, segs, i, holder, type) {
    const key = segs.slice(0, i + 1).join('.');
    let s = m.subs.get(key);
    if (s && s.holder === holder) return s;
    if (heldType(holder) !== type) return null;
    let msg;
    try { msg = PB.decode(holder.data || new Uint8Array(0), type, { keep: true }); } catch { return null; }
    s = { key, holder, msg, dirty: false };
    m.subs.set(key, s);
    return s;
  }

  /**
   * The message holding a path's last field: {msg, field, subs (the data<Type> messages on the way), chain (every
   * message on the way)} or null. create: missing (non-repeated) messages on the way are made; elements of repeated
   * fields never are.
   */
  function nav(m, segs, create = false) {
    let cur = m.root;
    const subs = [];
    const chain = [cur];
    for (let i = 0; i < segs.length - 1; i++) {
      const s = segs[i];
      if (cur == null) return null;
      if (typeof s === 'number') {
        if (!Array.isArray(cur)) return null;
        cur = cur[s];
        if (cur) chain.push(cur);
        continue;
      }
      const dm = DATA.exec(s);
      if (dm) {
        const sub = subOf(m, segs, i, cur, dm[1]);
        if (!sub) return null;
        subs.push(sub);
        cur = sub.msg;
        chain.push(cur);
        continue;
      }
      let v = cur[s];
      if (v === undefined) {
        if (!create || !cur.$t) return null;
        const f = PB.table(cur.$t).byName.get(s);
        if (!f || f.rep || f.type !== 'msg') return null;
        // a type's own settings are never made by a value: only setMember() chooses a type (keeps one member set)
        if (oneofs(cur.$t).some((o) => o.name === s)) return null;
        v = cur[s] = PB.create(f.ref);
        PB.edited(...chain);
      }
      cur = v;
      if (cur && cur.$t) chain.push(cur);
    }
    if (cur == null || typeof cur !== 'object' || Array.isArray(cur) || !cur.$t) return null;
    return { msg: cur, field: segs[segs.length - 1], subs, chain };
  }
  /** The message at a path (its last segment included), or null. */
  function messageAt(m, segs, create = false) {
    const r = nav(m, [...segs, '$'], create);
    return r ? r.msg : null;
  }
  /** An edit was made at a nav() result: its messages encode afresh, the data<Type> messages are written back. */
  const touch = (r) => { PB.edited(...r.chain); for (const s of r.subs) s.dirty = true; };

  /** The value at a path (undefined: absent). */
  function rawAt(m, segs) {
    const r = nav(m, segs);
    return r ? r.msg[r.field] : undefined;
  }
  /** A stored value as a number (absent: 0, as protobuf reads it). */
  const num = (v) => (v === undefined || v === null ? 0 : typeof v === 'boolean' ? +v : typeof v === 'bigint' ? Number(v) : typeof v === 'number' ? v : NaN);
  function typed(f, x) {
    switch (f?.type) {
      case 'bool': return !!x;
      case 'f32': case 'f64': return x;
      case 's64': case 'i64': case 'u64': case 'fx64': return BigInt(Math.round(x));
      default: return Math.round(x);
    }
  }
  /** Set a scalar at a path (stored value x, converted to the field's type). Returns the field (null: no such place). */
  function putAt(m, segs, x) {
    const r = nav(m, segs, true);
    if (!r) return null;
    const f = PB.table(r.msg.$t).byName.get(r.field);
    if (!f || f.type === 'msg' || f.rep) return null;
    r.msg[r.field] = typed(f, x);
    touch(r);
    return f;
  }
  /** Set a bytes field at a path (a copy of bytes; empty: the field removed). Returns true when it changed. */
  function putBytes(m, segs, bytes) {
    const r = nav(m, segs, true);
    if (!r) return false;
    const f = PB.table(r.msg.$t).byName.get(r.field);
    if (!f || f.type !== 'bytes' || f.rep) return false;
    if (hex(r.msg[r.field]) === hex(bytes)) return false;
    if (bytes?.length) r.msg[r.field] = Uint8Array.from(bytes); else delete r.msg[r.field];
    touch(r);
    return true;
  }
  /** Write a text field (a name): returns true when written; an empty text leaves the field out (its default). */
  function putString(m, segs, text) {
    const r = nav(m, segs, true);
    if (!r) return false;
    const f = PB.table(r.msg.$t).byName.get(r.field);
    if (!f || f.type !== 'str' || f.rep) return false;
    if ((r.msg[r.field] ?? '') === text) return false;
    if (text) r.msg[r.field] = text; else delete r.msg[r.field];
    touch(r);
    return true;
  }
  /** Mark the data<Type> messages on a path as edited (for edits made on a message navigated to). */
  function touchPath(m, segs) { const r = nav(m, [...segs, '$']); if (r) touch(r); }
  /** The elements of a repeated message field at a path ([] when absent). */
  function listAt(m, segs) {
    const r = nav(m, segs);
    const v = r ? r.msg[r.field] : undefined;
    return Array.isArray(v) ? v : [];
  }
  /** A repeated message field at a path made n long: later elements dropped, new ones make(i, list) (the list so far).
   *  Returns true when it changed. */
  function resizeList(m, segs, n, make) {
    const r = nav(m, segs, true);
    if (!r) return false;
    const f = PB.table(r.msg.$t).byName.get(r.field);
    if (!f || !f.rep || f.type !== 'msg') return false;
    const list = Array.isArray(r.msg[r.field]) ? r.msg[r.field] : [];
    if (list.length === n) return false;
    if (list.length > n) list.length = n;
    while (list.length < n) list.push(make(list.length, list));
    r.msg[r.field] = list;
    touch(r);
    return true;
  }

  // ------------------------------------------------------------------ values of the unit's descriptors
  // What the unit reads for a value whose wrapper message is not there at all (older sounds leave these out): a stored
  // sound sent to the edit buffer comes back with them filled in (checked on the unit 2026-12-16, 32 Performances; the
  // unit's own sounds hold these wrappers only with the value set, never empty). A wrapper that is there with no value
  // holds false / 0, as protobuf reads it.
  const ABSENT = [
    [/(^|\.)(trigger|reset_trigger|lfo_reset_trigger)\.enable\.value$/, true],
    [/\.voice_modulator\.\d+\.lfo\.trigger\.trigger_at_note_on\.value$/, true],
    [/(^|\.)arpeggiator_standard\.sync_notes\.value$/, 1],
    [/(^|\.)audio_output_channel\.\d+\.use_global_midi_channel\.value$/, true],
    [/(^|\.)layer_rotate\.num_layers_per_note\.value$/, 1],
    [/<BlackChorusEffect>\.saturation\.value$/, true],
    [/\.modulation_processor\.process\.\d+\.shape\.shape_signed_percent\.value$/, 100],
    // a velocity layer of type Wave Sequence holds no zone until one is set: the unit shows 1..127 (live 2026-12-21)
    [/\.multi_sample_set\.velocity_zone\.\d+\.velocity_zone\.range\.max\.value$/, 127],
    [/\.multi_sample_set\.velocity_zone\.\d+\.velocity_zone\.range\.min\.value$/, 1],
  ];
  // the same for a plain field left out of a message holding this member: a Wave Sequence velocity layer's Level shows
  // 100 (live 2026-12-21; a Multisample layer always holds its Level)
  const ABSENT_PLAIN = [
    [/\.multi_sample_set\.velocity_zone\.\d+\.level_percent$/, 100, 'wave_sequencer'],
  ];
  /** The stored value the unit gives an absent wrapper's value at segs (undefined: protobuf's own default). */
  function absentDefault(m, segs) {
    if (segs[segs.length - 1] !== 'value') {
      const p = segs.join('.');
      const r = ABSENT_PLAIN.find((x) => x[0].test(p));
      return r && memberOf(messageAt(m, segs.slice(0, -1))) === r[2] ? r[1] : undefined;
    }
    if (nav(m, segs)) return undefined;
    const p = segs.join('.');
    return ABSENT.find((r) => r[0].test(p))?.[1];
  }
  /** u of descriptor d from the value at a path (an absent value reads as stored 0, an absent wrapper as the unit fills it). */
  function readU(m, segs, d) {
    const v = rawAt(m, segs);
    return fromStored(d, num(v === undefined ? absentDefault(m, segs) : v));
  }
  /** Write u (no write when it reads back the same u: untouched values keep their bytes). Returns true when written. */
  function writeU(m, segs, d, u) {
    const want = clampU(d, u);
    if (readU(m, segs, d) === want) return false;
    return !!putAt(m, segs, toStored(d, want));
  }

  // ------------------------------------------------------------------ oneofs and type selectors
  const ONEOFS = new Map();
  /** The oneof members (message fields) of a type: [{name, ref}]. */
  function oneofs(type) {
    let o = ONEOFS.get(type);
    if (!o) {
      o = (MESSAGES[type] || []).filter((r) => r[2] === 'msg' && String(r[5] || '').includes('o')).map((r) => ({ name: r[1], ref: r[4] }));
      ONEOFS.set(type, o);
    }
    return o;
  }
  /** The member set in a message (null: none). */
  const memberOf = (msg) => (msg ? oneofs(msg.$t).find((f) => msg[f.name] !== undefined)?.name ?? null : null);

  /** Whether the unit's own new member of a wrapper type is known (the probe set that type and read it back). */
  const hasDefault = (type, member) => MEMBER[`${type}.${member}`] !== undefined;
  /** The unit's own new member of a wrapper type (what it filled in when the type was chosen), else an empty one. */
  function defaultMember(type, member) {
    const f = oneofs(type).find((x) => x.name === member);
    if (!f) return null;
    const b = MEMBER[`${type}.${member}`];
    if (b !== undefined) { try { return PB.decode(b64(b), f.ref); } catch { /* an empty one */ } }
    return PB.create(f.ref);
  }
  /** A new step of a wave sequence lane (its step type) as the unit fills one, else an empty one. */
  function newStep(type) {
    if (STEPS[type]) { try { return PB.decode(b64(STEPS[type]), type); } catch { /* an empty one */ } }
    return PB.create(type);
  }
  /** Switch the wrapper at a path to member (null: none), filled with the unit's defaults. */
  function setMember(m, segs, member) {
    const r = nav(m, [...segs, '$'], true);
    if (!r) return false;
    const w = r.msg;
    const was = memberOf(w);
    if (was === member) return false;
    const old = was ? w[was] : null;
    for (const f of oneofs(w.$t)) delete w[f.name];
    if (member) w[member] = w.$t === 'Filter' ? filterCarried(old, defaultMember(w.$t, member)) : defaultMember(w.$t, member);
    if (w.$t === 'MultiSampleSet.VelocityZone') zoneMade(w, member);
    touch(r);
    return true;
  }
  // A velocity layer's own settings as the unit makes them when its Layer Type changes (live 2026-12-21, row 71
  // partscheck V3 / B1): a Wave Sequence layer keeps none of them; a Multisample one is made with "(Missing
  // multisample)" (16 zero bytes), Level 100 and velocities 1..127, the others left out (VZ_MADE: the unit's layer).
  const VZ_MADE = 'ChIKEAAAAAAAAAAAAAAAAAAAAAAlAADIQkonCg0KBAgCEgASBQj+ARIAEgISABoCEgAiAhIAKgISADICEgA6AhIA';
  const VZ_OWN = ['sample_start_offset', 'alternate_sample_start_offset', 'level_percent', 'reverse_one_shot', 'detune_cents', 'velocity_zone'];
  function zoneMade(w, member) {
    for (const k of VZ_OWN) delete w[k];
    if (member !== 'multisample_reference') return;
    const z = PB.decode(b64(VZ_MADE), 'MultiSampleSet.VelocityZone');
    for (const k of ['multisample_reference', 'level_percent', 'velocity_zone']) w[k] = z[k];
  }
  /** A new filter type as the unit makes it from the old one (the linkcheck of 2026-12-17 and the probe's sweeps): the
   *  old type's settings of the same name stay (`common`: frequency, resonance, their modulations, the built-in EG / LFO
   *  / key track; Internal Gain, Resonance Bass, Resonance Type), the others are left out (default 0: Polysix to 4-pole LP
   *  has no Resonance Bass), its own messages are the unit's new ones (a Multi Filter's mode controls). Not modelled: the
   *  unit also brings back a value an earlier type of the session had (MS-20 LP after Polysix, 2-pole LP and 4-pole LP
   *  showed the Polysix's Internal Gain). */
  function filterCarried(old, nu) {
    if (!nu) return nu;
    for (const f of PB.table(nu.$t).fields) {
      if (old && old[f.name] !== undefined && PB.table(old.$t).fields.some((g) => g.name === f.name && g.type === f.type && g.ref === f.ref)) nu[f.name] = old[f.name];
      else if (f.type !== 'msg') delete nu[f.name];
    }
    return nu;
  }
  /** Effect types the unit gave defaults for: uuid hex -> true. */
  const FX_DEFAULTS = new Set(Object.keys(FX_INIT));
  /** Switch the effect at a path to a type (uuid hex): its type and the unit's default data; the slot keeps its name. */
  function setEffectType(m, segs, uuid) {
    const r = nav(m, [...segs, '$'], false);
    if (!r) return false;
    const e = r.msg;
    if (hex(e.type_uuid) === uuid) return false;
    const def = FX_INIT[uuid] ? PB.decode(b64(FX_INIT[uuid]), 'Effect') : null;
    e.type_uuid = unhex(uuid);
    if (def?.data?.length) e.data = def.data; else delete e.data;
    const at = segs.join('.');
    for (const k of [...m.subs.keys()]) if (k.startsWith(`${at}.data<`)) m.subs.delete(k);
    touch(r);
    return true;
  }

  // ------------------------------------------------------------------ sources of modulation
  // The unit's source lists (descriptors "Modulation Source ...": Performance 0-457, Program / Track 0-585, Program Patch
  // Voice 0-861) number every source; protobuf keeps {type, output_index}. Below 318 each number is one source type
  // (the list's samples); then four numbers (outputs) for each modulator: 318+ the Performance's (type 1000+i), 446+
  // Vector EG / Kaoss Physics (313-315), 458+ the Program's (10000+i), 586+ the track's (30000+i), 714+ the voice's
  // (20000+i), 842+ the voice's own (40000+k: Amp EG, MLSS ...).
  const SRC_BASE = D[625];
  const LOW_TYPE = new Map(); // u -> type (u < 318)
  const TYPE_LOW = new Map(); // type -> u
  for (const [u, t] of SRC_BASE?.s?.list || []) {
    if (u >= 318) continue;
    LOW_TYPE.set(u, t);
    if (!TYPE_LOW.has(t)) TYPE_LOW.set(t, u);
  }
  const RANGES = [ // [first u, count of modulators, type base]
    [318, 32, 1000], [446, 3, 313], [458, 32, 10000], [586, 32, 30000], [714, 32, 20000], [842, 5, 40000],
  ];
  const SOURCE_DESCS = new Set(Object.keys(D).map(Number).filter((id) => /^Modulation Source/.test(D[id].n)));
  const isSourceDesc = (id) => SOURCE_DESCS.has(Number(id));
  /** {type, oi} of a source number. */
  function sourceOf(u) {
    if (u < 318) return { type: LOW_TYPE.get(u) ?? 0, oi: 0 };
    for (const [first, n, base] of RANGES) if (u >= first && u < first + n * 4) return { type: base + Math.floor((u - first) / 4), oi: (u - first) % 4 };
    return { type: 0, oi: 0 };
  }
  /** The source number of {type, output_index} (null: not in the unit's lists). */
  function sourceU(type, oi = 0) {
    type = Number(type) || 0;
    oi = Number(oi) || 0;
    if (!type) return 0;
    for (const [first, n, base] of RANGES) if (type >= base && type < base + n) return first + (type - base) * 4 + oi;
    const low = TYPE_LOW.get(type);
    return low === undefined ? null : low;
  }
  /** Read a ModulationSource message as a source number (unknown types: -1 - type, kept). */
  function readSource(msg) {
    if (!msg) return 0;
    const u = sourceU(num(msg.type), num(msg.output_index));
    return u === null ? -1 - num(msg.type) : u;
  }
  /**
   * Write a source number into a ModulationSource message (the message at segs, made if missing). In a Modulation the
   * unit keeps the output in two places (source.output_index and the Modulation's source_output_index; the same for
   * the intensity's source): both are written.
   */
  function writeSource(m, segs, u) {
    const r = nav(m, [...segs, '$'], true);
    if (!r) return false;
    const s = r.msg;
    if (readSource(s) === u) return false;
    const { type, oi } = u < 0 ? { type: -1 - u, oi: 0 } : sourceOf(u);
    if (type) s.type = type; else delete s.type;
    if (oi) s.output_index = oi; else delete s.output_index;
    const up = nav(m, segs);
    const mirror = up?.msg?.$t === 'Modulation' ? { source: 'source_output_index', intensity_mod_source: 'intensity_mod_source_output_index' }[up.field] : null;
    if (mirror) { if (oi) up.msg[mirror] = oi; else delete up.msg[mirror]; }
    touch(r);
    return true;
  }

  // ------------------------------------------------------------------ output buses (MixerSignalIdentifier)
  // "Output Bus Selector" (624 / 664): None, Main Out, Reverb Bus. The unit stores Main Out as an OUTPUT signal named
  // "Main" and the Reverb Bus as the aux track 2 (probe of 2026-12-16); None as no signal [inferred].
  const BUS_DESCS = new Set([624, 664]);
  function readBus(msg) {
    const t = num(msg?.type);
    return t === 5 ? 1 : t === 2 ? 2 : 0;
  }
  function writeBus(m, segs, u) {
    const r = nav(m, [...segs, '$'], true);
    if (!r) return false;
    const s = r.msg;
    if (readBus(s) === u) return false;
    delete s.index;
    delete s.name;
    if (u === 1) { s.type = 5; s.name = 'Main'; } else if (u === 2) { s.type = 2; s.index = 2; } else s.type = 0;
    touch(r);
    return true;
  }

  // ------------------------------------------------------------------ modulations
  /**
   * The modulations under a message, in the data's order: [{holder (path of the parameter or built-in modulation
   * holding the list), list ('modulation_list' | 'intensity_modulation'), i}]. skip(path): parts left out.
   */
  function modulationsUnder(m, segs, skip = null) {
    const start = messageAt(m, segs);
    const out = [];
    if (!start) return out;
    const walk = (msg, at) => {
      if (skip && skip(at)) return;
      const t = PB.table(msg.$t);
      for (const f of t.fields) {
        const v = msg[f.name];
        if (v == null) continue;
        if (f.type === 'msg') {
          if (f.ref === 'ModulationList') { (v.modulation || []).forEach((_, i) => out.push({ holder: at, list: f.name, i })); continue; }
          if (f.rep) v.forEach((e, i) => walk(e, [...at, f.name, i]));
          else walk(v, [...at, f.name]);
        } else if (f.name === 'data' && f.type === 'bytes') {
          const type = heldType(msg);
          if (!type) continue;
          const seg = `data<${type}>`;
          const sub = subOf(m, [...at, seg], at.length, msg, type);
          if (sub) walk(sub.msg, [...at, seg]);
        }
      }
    };
    walk(start, segs);
    return out;
  }
  /** The Modulation message of a route ({holder, list, i}), or null. */
  const modulationOf = (m, route) => messageAt(m, [...route.holder, route.list])?.modulation?.[route.i] ?? null;

  /** Add a modulation to the parameter at holder (its modulation_list): {source, intensity (stored), imod}. */
  function addModulation(m, holder, { source = 0, intensity = 0, imod = 0, list = 'modulation_list', float = true } = {}) {
    const lm = messageAt(m, [...holder, list], true);
    if (!lm) return null;
    const mod = PB.create('Modulation', {
      source: PB.create('ModulationSource'),
      intensity: PB.create('Value', float ? { float_value: intensity } : { int_value: Math.round(intensity) }),
      intensity_mod_source: PB.create('ModulationSource'),
    });
    (lm.modulation ||= []).push(mod);
    touchPath(m, [...holder, list]);
    const i = lm.modulation.length - 1;
    const route = { holder, list, i };
    writeSource(m, [...holder, list, 'modulation', i, 'source'], source);
    writeSource(m, [...holder, list, 'modulation', i, 'intensity_mod_source'], imod);
    return route;
  }
  /** Remove a modulation. */
  function removeModulation(m, route) {
    const lm = messageAt(m, [...route.holder, route.list]);
    if (!lm?.modulation?.[route.i]) return false;
    lm.modulation.splice(route.i, 1);
    touchPath(m, [...route.holder, route.list]);
    return true;
  }
  /** A Value message's number (float_value, int_value or int_64_value). */
  const valueOf = (v) => (v ? num(v.float_value ?? v.int_value ?? v.int_64_value) : 0);
  /** Set the intensity (stored) of a route, keeping the Value's kind (float unless it holds an int). */
  function writeIntensity(m, route, x) {
    const r = nav(m, [...route.holder, route.list, 'modulation', route.i, 'intensity', '$'], true);
    if (!r) return false;
    const v = r.msg;
    if (v.int_value !== undefined || v.int_64_value !== undefined) {
      if (v.int_64_value !== undefined) v.int_64_value = BigInt(Math.round(x)); else v.int_value = Math.round(x);
    } else { delete v.null_value; v.float_value = x; }
    touch(r);
    return true;
  }

  return Object.freeze({
    KINDS, hex, unhex, kindOf, pack, CutShort, isCut, unpack, initPerformance, initProgram, initData, initModel, model, commit, batch, segsOf, shortKey, longKey, segsOfKey, heldType, nav, messageAt, rawAt, num, putAt, putBytes, putString, touchPath, listAt, resizeList, absentDefault, readU, writeU, oneofs, memberOf, hasDefault, defaultMember, newStep, setMember, FX_DEFAULTS, setEffectType, SOURCE_DESCS, isSourceDesc, sourceOf, sourceU, readSource, writeSource, BUS_DESCS, readBus, writeBus, modulationsUnder, modulationOf, addModulation, removeModulation, valueOf, writeIntensity,
  });
}

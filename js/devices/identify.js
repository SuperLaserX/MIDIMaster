// Which devices are connected: every MIDI output is asked who it is, and the answers are matched with
// the catalog. Strongest first:
//   1. identity: the Universal Identity Request (F0 7E 7F 06 01 F7); a definition recognises its reply
//      with describeIdentity(raw) or identity(raw), or declares its codes: def.identity (or a catalog
//      entry's identity) = {family: [lo, hi], model?: [lo, hi]}, compared with the reply's family and
//      model codes. The reply's maker alone never names a device (one maker makes many);
//   2. request: outputs that did not name themselves get each editor's own read request (def.probe; else
//      the edit buffer an object reads: an object with request + match, small; else the definition's first
//      request when it reads one small thing, its reply taken by the definition's recognise / isOwn); a
//      reply the match takes is the device; several editors taking it are ranked (see rank);
//   3. port name: def.ports (a definition's own port names), or a catalog model's whole name as whole
//      words of the port name ("2- D4" is the Alesis D4, not the Microverb 4), for every catalog device
//      with MIDI, editor or not (a device without an editor opens the generic MIDI tools). A port that gave
//      an identity reply is matched among that maker's devices only. Unconfirmed; left out for a device
//      already found on another port. MIDI interfaces are never matched by name: their port names say the
//      interface, not what is plugged into it.
// Only reads are sent. Devices made before about 1995 often answer nothing; they are listed as silent.
//
// scanPorts(access, {onProgress}) -> {at, devices: [{id, title, input, output, how, detail,
//   alternatives: [id]}], silent: [port], busy: [port]}
// how: 'identity' | 'request' | 'port' | 'name' | 'maker-name' (identity maker + port name) |
//      'identity-unknown' (id null; alternatives: that maker's editors)

import { DEVICES, loadDef } from './registry.js';
import { listedId, listedIds, hostOf } from './engines.js';
import { hardwareVerified } from './verified.js';
import { identityInfo, describeUniversal, manufacturerName } from '../core/midi/describe.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const IDENTITY = [0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7];
const isIdentityReply = (d) => d[0] === 0xf0 && d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x02;
const key = (b) => Array.from(b).join(',');
const asList = (out) => (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const tokens = (s) => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const words = (s) => tokens(String(s || '').replace(/\(.*?\)/g, ' ')); // a model's words, without its "(...)" note
const sameMaker = (a, b) => !!a && String(a).toUpperCase().trim() === String(b || '').toUpperCase().trim();
// trailing words that name a model's case, not the model ("Virus TI Desktop" is called "Virus TI" on its ports)
const FORM = new Set(['desktop', 'keyboard', 'rack', 'module', 'tabletop', 'expander']);
// catalog types whose port names say the box itself, not the device behind it
const NOT_BY_NAME = new Set(['if', 'cpu']);

/** True when an editor has been checked on the hardware (levels.js HARDWARE_VERIFIED, js/devices/verified.js). */
export function checkedOnHardware(entry) {
  return !!hardwareVerified(entry?.id);
}

/** The editors with their definitions loaded: [{entry, def}] (definitions shared by models appear once per model). */
export async function editorDefs() {
  const editors = DEVICES.filter((d) => d.hasDef);
  const out = [];
  for (const entry of editors) {
    try { out.push({ entry, def: await loadDef(entry.id) }); } catch { /* a definition that fails to load is skipped */ }
  }
  return out;
}

/** The read request a definition can be recognised by: {msgs, match} or null. at: {channel, deviceId} to ask with
 *  (the definition's own by default). */
export function probeOf(entry, def, at = {}) {
  const ctx = { channel: at.channel ?? 0, deviceId: at.deviceId ?? def?.sysex?.deviceIdDefault ?? 0, entry, data: {}, names: {}, loaded: new Set(), settings: {} };
  try {
    if (def?.probe) return { msgs: asList(def.probe.bytes(ctx)).map((m) => Uint8Array.from(m)), match: def.probe.match };
    const objs = (def?.objects || []).filter((o) => o.request && o.match && !(o.size > 4096));
    const obj = objs.find((o) => o.autoLoad) || objs[0];
    if (obj) {
      const msgs = asList(obj.request(ctx)).map((m) => Uint8Array.from(m)).filter((m) => m[0] === 0xf0);
      if (msgs.length) return { msgs, match: (raw) => { try { return !!obj.match(raw, ctx); } catch { return false; } } };
    }
    // the definition's first request, when it reads one small thing (an edit buffer, the system
    // settings; never a bank or "all"), with the reply recognised by the definition's own test (never
    // the maker's ID alone: another device of the same maker would be taken for this one)
    const r = def?.requests?.[0];
    if (!r || /(all|banks?|dump|memory)/i.test(r.label)) return null;
    const msgs = asList(r.bytes(ctx)).map((m) => Uint8Array.from(m)).filter((m) => m[0] === 0xf0);
    const own = def.recognise || def.isOwn;
    if (!msgs.length || !own) return null;
    return { msgs, match: (raw) => { try { return !def.isRequest?.(raw) && !!own(raw); } catch { return false; } } };
  } catch { return null; }
}

/** Codes {family, model} (numbers or [lo, hi]) against an identity reply; true when every given code matches. */
function codesMatch(codes, raw, maker) {
  if (!codes || typeof codes !== 'object') return false;
  const info = identityInfo(raw, maker || '');
  if (maker && !sameMaker(info.id, maker)) return false;
  const eq = (want, got) => {
    if (want === undefined || want === null) return true;
    const w = typeof want === 'number' ? [want & 127, want >> 7] : Array.from(want);
    return w.every((b, i) => b === got[i]);
  };
  if (codes.family === undefined && codes.model === undefined) return false;
  return eq(codes.family, info.family) && eq(codes.model, info.model);
}

/** True when a definition (or its catalog entry) recognises an identity reply as its own model. */
export function identityTakes(entry, def, raw) {
  try {
    if (def?.describeIdentity?.(raw)) return true;
    if (typeof def?.identity === 'function') return !!def.identity(raw);
    if (def?.identity && codesMatch(def.identity, raw, entry.sysex)) return true;
    return !!(entry?.identity && codesMatch(entry.identity, raw, entry.sysex));
  } catch { return false; }
}

/** A model's names as the run of letters and digits its port names would show: the whole name, and without a
 *  trailing case word ("virustidesktop", "virusti"). */
export function modelForms(model) {
  const w = words(model);
  const forms = [w.join('')];
  let end = w.length;
  while (end > 1 && FORM.has(w[end - 1])) end--;
  if (end < w.length) forms.push(w.slice(0, end).join(''));
  return [...new Set(forms)].filter((f) => /[a-z]/.test(f));
}

/** The longest model form that is one or more whole words of the port name (0: none). */
function nameMatch(entry, portWords, runs) {
  let best = 0;
  for (const f of modelForms(entry.model)) {
    if (!runs.has(f)) continue;
    // a short name without a digit ("One", "MAX", "POD") is a word anything could carry: it needs the maker too
    if (f.length <= 3 && !/\d/.test(f) && !words(entry.maker).some((m) => portWords.includes(m))) continue;
    best = Math.max(best, f.length);
  }
  return best;
}

/** Concatenations of up to 5 consecutive words of a port name. */
function wordRuns(portWords) {
  const runs = new Set();
  for (let i = 0; i < portWords.length; i++) {
    let s = '';
    for (let j = i; j < Math.min(portWords.length, i + 5); j++) { s += portWords[j]; runs.add(s); }
  }
  return runs;
}

/** A device found, as the lists name it: an engine stands as its unit (engines.js). engine: the id of the engine that answered,
 *  where only that engine gives such an answer (the V-Synth XT's VC-1 and VC-2). */
export function underHost(d) {
  if (!d.id) return { ...d, alternatives: listedIds(d.alternatives) };
  const id = listedId(d.id), proven = ['identity', 'request'].includes(d.how) && hostOf(d.id) === 'roland-vsynth-xt';
  return { ...d, id, ...(id !== d.id ? { title: DEVICES.find((x) => x.id === id)?.title ?? d.title, ...(proven ? { engine: d.id } : {}) } : {}), alternatives: listedIds(d.alternatives).filter((x) => x !== id) };
}

const ORDER = new Map(DEVICES.map((d, i) => [d.id, i]));
/** Ties: checked on hardware first, then the longer model name in the port name, an editor before none, catalog order. */
function tieBreak(a, b) {
  return (checkedOnHardware(b.entry) - checkedOnHardware(a.entry))
    || ((b.name || 0) - (a.name || 0))
    || ((b.entry.hasDef ? 1 : 0) - (a.entry.hasDef ? 1 : 0))
    || ((ORDER.get(a.entry.id) ?? 0) - (ORDER.get(b.entry.id) ?? 0));
}

/**
 * Catalog devices named by a port: [{entry, score, name}] (best first). score: 1000 for a definition's own port
 * names (def.ports), else the length of the model's name found as whole words; name: that length either way.
 */
export function byPortName(name, entries = DEVICES.filter((d) => d.openable), defs = new Map()) {
  const pw = tokens(name);
  const runs = wordRuns(pw);
  const found = [];
  for (const entry of entries) {
    if (NOT_BY_NAME.has(entry.type)) continue;
    const def = defs.get(entry.id);
    const n = nameMatch(entry, pw, runs);
    if (def?.ports?.output?.test(name) || def?.ports?.input?.test(name)) { found.push({ entry, score: 1000, name: n }); continue; }
    if (n) found.push({ entry, score: n, name: n });
  }
  const strong = (c) => (c.score >= 1000 ? 1 : 0);
  return found.sort((a, b) => (strong(b) - strong(a)) || (strong(a) ? 0 : b.score - a.score) || tieBreak(a, b));
}

/** The input that belongs to an output: the one that answered, else the same name. */
function pairInput(inputs, outName, answeredOn) {
  if (answeredOn) return answeredOn;
  const base = (n) => n.replace(/\s*\d+$/, '').trim();
  return inputs.find((i) => i.name === outName)?.name || inputs.find((i) => base(i.name) === base(outName))?.name || '';
}

/**
 * Rank the editors that took a reply: their prefer(replies) hooks (e.g. the Virus TI and Snow signs in their
 * dumps), then, where the reply cannot tell models apart (the TI and TI2 run one OS), the model the editor was
 * checked on, then catalog order. The others become the result's alternatives.
 */
export function rank(cands, replies) {
  const score = (c) => { try { return c.def?.prefer ? Number(c.def.prefer(replies)) || 0 : 1; } catch { return 1; } };
  return cands.map((c) => ({ ...c, s: score(c) })).sort((a, b) => (b.s - a.s) || tieBreak(a, b));
}

/**
 * Find one device: its identity request and its editor's own read request (probeOf) go to each output in turn, and
 * every input is heard. Only reads are sent, the same messages as the scan. at: {channel, deviceId} the editor uses.
 * Returns {found, tried: [output names], busy: [output names], stopped}; found: {input, output, how: 'identity' |
 * 'request', detail, deviceId?} or null. deviceId is given only when the identity reply names another SysEx device ID
 * than `at.deviceId` and the editor's read request, asked with that ID, is answered: then it is safe to take over.
 * canFindDevice(entry, def): whether there is anything to ask with (an identity request or a read request).
 */
export const canFindDevice = (entry, def) => !!def && !def.noSysex && (def.identity !== false || !!probeOf(entry, def));

/** How long findDevice waits on each port: for the identity reply, for the read request's reply, between messages (ms). */
export const FIND_TIMING = { identityMs: 900, probeMs: 1800, gap: 25 };

export async function findDevice(access, entry, def, { at = {}, onProgress = () => {}, identityMs = FIND_TIMING.identityMs, probeMs = FIND_TIMING.probeMs, gap = FIND_TIMING.gap, shouldStop = () => false } = {}) {
  const inputs = [...access.inputs.values()];
  const outputs = [...access.outputs.values()];
  const heard = [];
  const offs = inputs.map((inp) => {
    const fn = (e) => { if (e.data?.[0] === 0xf0) heard.push({ at: performance.now(), input: inp.name, data: Uint8Array.from(e.data) }); };
    inp.addEventListener('midimessage', fn);
    return () => inp.removeEventListener('midimessage', fn);
  });
  const probe = probeOf(entry, def, at);
  const askIdentity = def?.identity !== false;
  const send = (out, bytes) => out.send(Array.from(bytes));
  const sent = new Set();
  // wait up to ms; over as soon as `hit()` gives something
  const until = async (ms, hit) => { const end = performance.now() + ms; let r = hit(); while (!r && performance.now() < end) { await sleep(Math.min(40, ms)); r = hit(); } return r; };
  const taken = (p, t0, kinds) => () => {
    for (const x of heard) {
      if (x.at < t0 || sent.has(key(x.data))) continue;
      if (isIdentityReply(x.data)) { if (kinds.identity && identityTakes(entry, def, x.data)) return { ...x, how: 'identity' }; continue; }
      let ok = false;
      try { ok = !!p?.match(x.data); } catch { ok = false; }
      if (ok) return { ...x, how: 'request' };
    }
    return null;
  };
  const tried = [];
  const busy = [];
  let found = null;
  let stopped = false;
  try {
    for (const [i, out] of outputs.entries()) {
      if (shouldStop()) { stopped = true; break; }
      onProgress(`${i + 1}/${outputs.length} ${out.name}`);
      const t0 = performance.now();
      try {
        await out.open?.();
        if (askIdentity) { send(out, IDENTITY); sent.add(key(IDENTITY)); }
        for (const m of probe?.msgs || []) { await sleep(gap); send(out, m); sent.add(key(m)); }
      } catch { busy.push(out.name); continue; }
      tried.push(out.name);
      const hit = await until(Math.max(askIdentity ? identityMs : 0, probe ? probeMs : 0), taken(probe, t0, { identity: true }));
      if (!hit) continue;
      found = { input: hit.input, output: out.name, how: hit.how, detail: hit.how === 'identity' ? describeUniversal(hit.data) : `answered the ${entry.model} editor's read request` };
      // the unit names another device ID than the editor uses: taken over only when its read request answers with it
      const named = hit.how === 'identity' ? hit.data[2] : null;
      const mine = at.deviceId ?? def?.sysex?.deviceIdDefault ?? 0;
      if (named !== null && named < 0x7f && named !== mine && def?.deviceId !== false) {
        const again = probeOf(entry, def, { ...at, deviceId: named });
        const differs = again && again.msgs.map(key).join('|') !== (probe?.msgs || []).map(key).join('|');
        // the request asked with the editor's own ID first: when that one is answered, the ID in use is right
        const own = probe ? await until(probeMs, taken(probe, t0, { identity: false })) : null;
        if (!own && differs && !shouldStop()) {
          const t1 = performance.now();
          try { for (const m of again.msgs) { send(out, m); sent.add(key(m)); await sleep(gap); } } catch { /* the port went away: the ports are still found */ }
          if (await until(probeMs, taken(again, t1, { identity: false }))) found.deviceId = named;
        }
      }
      break;
    }
  } finally {
    offs.forEach((off) => off());
  }
  return { found, tried, busy, stopped };
}

export async function scanPorts(access, { onProgress = () => {}, identityMs = 900, probeMs = 1800, gap = 25, shouldStop = () => false } = {}) {
  const inputs = [...access.inputs.values()];
  const outputs = [...access.outputs.values()];
  const heard = [];
  const offs = inputs.map((inp) => {
    const fn = (e) => { if (e.data?.[0] === 0xf0) heard.push({ at: performance.now(), input: inp.name, data: Uint8Array.from(e.data) }); };
    inp.addEventListener('midimessage', fn);
    return () => inp.removeEventListener('midimessage', fn);
  });
  onProgress('Loading the editors...');
  const defs = await editorDefs();
  const defById = new Map(defs.map((x) => [x.entry.id, x.def]));
  const devices = [];
  const silent = [];
  const busy = [];
  const makers = new Map(); // output name -> the maker its identity reply named (no model known)
  const send = (out, bytes) => out.send(Array.from(bytes));
  // the editors' read requests, grouped by the bytes they send
  const probes = new Map(); // bytes key -> {msgs, cands: [{entry, def, match}]}
  for (const { entry, def } of defs) {
    const p = probeOf(entry, def);
    if (!p) continue;
    const k = p.msgs.map(key).join('|');
    if (!probes.has(k)) probes.set(k, { msgs: p.msgs, cands: [] });
    probes.get(k).cands.push({ entry, def, match: p.match });
  }
  let stopped = false;
  try {
    for (const [i, out] of outputs.entries()) {
      if (shouldStop()) { stopped = true; break; }
      const n = `${i + 1}/${outputs.length}`;
      // 1. identity request
      onProgress(`${n} ${out.name}: identity request...`);
      let t0 = performance.now();
      try { await out.open?.(); send(out, IDENTITY); } catch { busy.push(out.name); continue; }
      await sleep(identityMs);
      const ids = heard.filter((x) => x.at >= t0 && isIdentityReply(x.data));
      const idRaw = ids[0]?.data || null;
      if (idRaw) {
        const strong = defs.filter(({ entry, def }) => identityTakes(entry, def, idRaw));
        if (strong.length) {
          const list = rank(strong, [idRaw]);
          devices.push({ id: list[0].entry.id, title: list[0].entry.title, input: ids[0].input, output: out.name, how: 'identity', detail: describeUniversal(idRaw), alternatives: list.slice(1).map((x) => x.entry.id) });
          continue;
        }
        // a catalog device without an editor that declares its codes
        const listed = DEVICES.filter((e) => e.openable && !e.hasDef && e.identity && identityTakes(e, null, idRaw));
        if (listed.length) {
          devices.push({ id: listed[0].id, title: listed[0].title, input: ids[0].input, output: out.name, how: 'identity', detail: describeUniversal(idRaw), alternatives: listed.slice(1).map((x) => x.id) });
          continue;
        }
      }
      if (shouldStop()) { stopped = true; break; }
      // 2. the editors' own read requests
      onProgress(`${n} ${out.name}: trying each editor's read request...`);
      const sent = new Set();
      t0 = performance.now();
      try {
        for (const { msgs } of probes.values()) for (const m of msgs) { send(out, m); sent.add(key(m)); await sleep(gap); }
      } catch { busy.push(out.name); continue; }
      await sleep(probeMs);
      const replies = heard.filter((x) => x.at >= t0 && !sent.has(key(x.data)) && !isIdentityReply(x.data));
      const took = [];
      for (const { cands } of probes.values()) {
        for (const c of cands) {
          const mine = replies.filter((r) => { try { return c.match(r.data); } catch { return false; } });
          if (mine.length) took.push({ ...c, replies: mine });
        }
      }
      if (took.length) {
        const best = rank(took, took[0].replies.map((r) => r.data));
        devices.push({ id: best[0].entry.id, title: best[0].entry.title, input: best[0].replies[0].input, output: out.name, how: 'request', detail: `answered the ${best[0].entry.model} editor's read request`, alternatives: best.slice(1).map((x) => x.entry.id) });
        continue;
      }
      if (idRaw) {
        const info = identityInfo(idRaw);
        makers.set(out.name, { raw: idRaw, maker: info.id, input: ids[0].input });
        continue;
      }
      silent.push(out.name);
    }
  } finally {
    offs.forEach((off) => off());
  }
  // 3. port names: a definition's own port names first (e.g. "SYSTEM-8 CTRL"), then model names; none for a
  // device already found, nor for another port of the same USB device as a port that answered ("Virus TI MIDI"
  // beside "Virus TI Synth")
  const found = new Set(devices.map((d) => d.id).filter(Boolean));
  const word = (n) => { const w = String(n).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)[0] || ''; return /^[a-z][a-z0-9]{2,}$/.test(w) ? w : ''; };
  const answered = new Set();
  const answer = (name) => { const w = word(name); if (w) answered.add(w); };
  devices.forEach((d) => answer(d.output));
  const named = [];
  const catalog = DEVICES.filter((d) => d.openable);
  // an identity reply that named only its maker: that maker's devices by the port name, else "unknown"
  for (const [name, m] of makers) {
    const mine = catalog.filter((e) => e.sysex && sameMaker(e.sysex, m.maker));
    const cands = byPortName(name, mine, defById).filter((c) => !found.has(c.entry.id));
    if (cands.length) {
      devices.push({ id: cands[0].entry.id, title: cands[0].entry.title, input: m.input, output: name, how: 'maker-name', detail: `${describeUniversal(m.raw)}; port name "${name}"`, alternatives: cands.slice(1, 6).map((c) => c.entry.id) });
      found.add(cands[0].entry.id);
    } else {
      const editors = mine.filter((e) => e.hasDef).slice(0, 12).map((e) => e.id);
      devices.push({ id: null, title: `${manufacturerName(m.maker)} device`, input: m.input, output: name, how: 'identity-unknown', detail: describeUniversal(m.raw), alternatives: editors });
    }
    answer(name);
  }
  for (const strongPass of [true, false]) {
    for (const name of silent) {
      if (named.includes(name)) continue;
      const cands = byPortName(name, catalog, defById).filter((c) => !found.has(c.entry.id) && (strongPass ? c.score >= 1000 : c.score < 1000));
      if (!cands.length || (!strongPass && answered.has(word(name)))) continue;
      devices.push({ id: cands[0].entry.id, title: cands[0].entry.title, input: pairInput(inputs, name, null), output: name, how: strongPass ? 'port' : 'name', detail: `port name "${name}"`, alternatives: cands.slice(1, 6).map((c) => c.entry.id) });
      found.add(cands[0].entry.id);
      answer(name);
      named.push(name);
    }
  }
  return { at: Date.now(), devices: devices.map((d) => underHost(d)), silent: silent.filter((n) => !named.includes(n)), busy, stopped };
}

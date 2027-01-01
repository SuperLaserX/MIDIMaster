// Device self-tests: the "Run tests" button on the Connect page of an editor that has not been checked on the
// hardware (levels.js). The tests talk to the connected device and write a report the user saves or copies and
// sends to the author. Nothing is sent anywhere by the app: there is no network code here.
//
// The tests, in this order:
//   identity       the Universal Identity Request (no reply is normal for older devices: not a failure)
//   read:<obj>     every object the editor can read: read, decoded, every parameter in its range
//   names:<obj>    the names of one bank (the first bank whose names are read from the device)
//   readback:<obj> each object read again: the same bytes as the first read
//   edit:<obj>     (writes; only when the user ticks it, and asked again before each) one parameter of the edit
//                  buffer moved by one step, read back, then put back and read back. Memory slots are never written.
//   <def tests>    a definition's own tests (def.selfTests below)
//
// obj.readNeedsButton: text (opt-in) — reading the object needs a button on the unit (a dump the unit sends only from
//   its panel, no request: the TherapSID's power-on with PRESET DOWN held); the text says which. Its read, read-back
//   and edit tests are listed but skipped (status 'skip', result.button = the text, asked nothing); a report with such
//   skips is one for the author to check (verified.js).
//
// def.selfTests: [{key, label, writes?, run(t)}] — a definition's own checks, run after the generic ones.
//   writes: true when the test sends anything that changes the device (it then runs only when the user ticked
//   the write tests, and after a confirmation naming it). Never write memory slots from a self-test.
//   effect: what a write test leaves changed, for its question (without it the question says that the test puts it back).
//   A unit that answers nothing: a test may ask the person what the unit did (js/devices/defs/polyend-synth.js).
//   t: {g, ctx, api (objects.js objectApi of the first object), log(text), stop() -> true when the user stopped,
//       hex(bytes)}. run returns {status: 'pass'|'fail'|'warn'|'none', detail, data?} (data: anything JSON).
//
// runSelfTests(g, opts) -> report (JSON-ready); reportText(report) -> the readable text of the same report.

import { readParam, paramRange } from '../../core/model/memmap.js';
import { loadObject, canFetch, canScan, namesQuestion, readBankNames, objectApi, asList } from './objects.js';
import { checkedOnHardware } from '../identify.js';
import { editorLevel } from '../levels.js';
import { noInputText } from '../../core/midi/device-client.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const hexBytes = (b) => Array.from(b || [], (x) => x.toString(16).padStart(2, '0').toUpperCase()).join(' ');

/** True when a device's editor has not been checked on the hardware: its Connect page offers the tests. */
export const needsTests = (entry, def) => !!def && !checkedOnHardware(entry);

/** Objects the tests read: those the editor can fetch over the connection open now. */
const readable = (g) => (g.def?.objects || []).filter((o) => canFetch(o) && g.can(o.needs));

/** A parameter the live edit test can move: plain, sent alone, with room to move. */
function editParam(obj, data, ctx) {
  for (const p of obj.params || []) {
    if (p.readOnly || p.hidden || p.dynamic || p.after || p.relayout || p.send || p.kind === 'char' || p.get || p.set) continue;
    const { min, max } = paramRange(p);
    if (!(max > min)) continue;
    try { if (!asList(obj.sendParam(p, readParam(data, p), data, ctx)).length) continue; } catch { continue; }
    return p;
  }
  return null;
}

/** The value one step from v inside p's range (option lists: the next option). */
function stepFrom(p, v) {
  if (p.options?.length) {
    const vals = p.options.map(([x]) => x);
    const i = vals.indexOf(v);
    return vals[i >= 0 && i + 1 < vals.length ? i + 1 : Math.max(0, i - 1)];
  }
  const { min, max } = paramRange(p);
  return v < max ? v + 1 : Math.max(min, v - 1);
}

/** Parameters whose stored value is outside their range or option list: [{label, value}]. */
export function outOfRange(obj, data, ctx) {
  const bad = [];
  for (const p0 of obj.params || []) {
    let p = p0;
    try { if (p0.dynamic) p = { ...p0, ...p0.dynamic(data, ctx) }; } catch { /* the plain parameter */ }
    if (p.hidden || p.kind === 'char') continue;
    let v;
    try { v = readParam(data, p); } catch { bad.push({ label: p.label, value: 'unreadable' }); continue; }
    if (typeof v !== 'number') continue;
    if (p.options?.length ? !p.options.some(([x]) => x === v) : (() => { const r = paramRange(p); return v < r.min || v > r.max; })()) bad.push({ label: `${p.group ? `${p.group}: ` : ''}${p.label}`, value: v });
  }
  return bad;
}

/** Offsets where a and b differ (first `n`). */
const diffs = (a, b, n = 16) => {
  const out = [];
  for (let i = 0; i < Math.max(a.length, b.length) && out.length < n; i++) if (a[i] !== b[i]) out.push(i);
  return out;
};

/** The tests that would run, for the start dialog: [{key, label, writes}]. */
export function planTests(g) {
  const list = g.def?.identity === false ? [] : [{ key: 'identity', label: 'Identity request', writes: false }];
  const objs = readable(g);
  const button = (o) => (o.readNeedsButton ? { button: String(o.readNeedsButton) } : {}); // obj.readNeedsButton: skipped
  for (const o of objs) list.push({ key: `read:${o.key}`, label: `Read the ${o.label}`, writes: false, ...button(o) });
  const nb = namesBank(g);
  if (nb) list.push({ key: `names:${nb.obj.key}`, label: `Names of ${nb.label}`, writes: false });
  for (const o of objs) list.push({ key: `readback:${o.key}`, label: `Read the ${o.label} again`, writes: false, ...button(o) });
  for (const o of objs.filter((x) => x.sendParam && !x.notLive && x.params?.length)) list.push({ key: `edit:${o.key}`, label: `Change one ${o.label} setting, read it back, put it back`, writes: true, ...button(o) });
  for (const t of g.def?.selfTests || []) list.push({ key: `def:${t.key}`, label: t.label, writes: !!t.writes, ...(t.effect ? { effect: t.effect } : {}) });
  return list;
}

/** The bank whose names the test reads: {obj, bank, label} or null. Never one that asks first (namesQuestion): it can switch the
 *  sound of the unit, and this test runs without the person's consent to that. */
function namesBank(g) {
  for (const obj of (g.def?.objects || []).filter((o) => o.slots && g.can(o.slots.needs ?? o.needs))) {
    const banks = typeof obj.slots.banks === 'function' ? obj.slots.banks(g.ctx) : obj.slots.banks || [];
    for (const [bank, label] of banks) {
      if (canScan(obj, bank, g.ctx) && !namesQuestion(obj, bank, g.ctx)) return { obj, bank, label: `${obj.slots.label || obj.label} ${label}`.trim() };
    }
  }
  return null;
}

/**
 * Run the tests on device module g (generic/module.js GenericContext).
 * opts: writes (the user ticked the write tests), confirm(test) -> Promise<bool> (asked before each test that
 * writes; test: {key, label}), onStep({key, label, index, count, result?}) (progress), shouldStop() -> true to stop, app {name, version}.
 */
export async function runSelfTests(g, { writes = false, confirm = async () => false, onStep = () => {}, shouldStop = () => false, app = {} } = {}) {
  const plan = planTests(g).filter((t) => writes || !t.writes);
  const started = performance.now();
  const results = [];
  let cur = null;
  const off = g.transport.on?.('traffic', (e) => {
    if (!cur) return;
    if (e.dir === 'in') { cur.bytesIn += e.data.length; cur.msgsIn++; } else { cur.bytesOut += e.data.length; cur.msgsOut++; }
  });
  const ctx = () => g.ctx;
  const firstRead = new Map(); // object key -> data of the read test
  let identity = null;
  let stopped = false;
  try {
    for (const [index, t] of plan.entries()) {
      if (shouldStop()) { stopped = true; break; }
      cur = { key: t.key, label: t.label, writes: t.writes, status: 'none', ms: 0, bytesIn: 0, bytesOut: 0, msgsIn: 0, msgsOut: 0, detail: '' };
      onStep({ ...t, index, count: plan.length });
      const t0 = performance.now();
      try {
        if (t.button) { cur.status = 'skip'; cur.button = t.button; cur.detail = `skipped: needs a button on the unit (${t.button})`; } // obj.readNeedsButton
        else if (t.writes && !(await confirm(t))) { cur.status = 'skip'; cur.detail = 'not run: the user said no'; } else await runOne(t, cur);
      } catch (err) {
        cur.status = 'fail';
        cur.detail = err?.message || String(err);
      }
      cur.ms = Math.round(performance.now() - t0);
      results.push(cur);
      onStep({ ...t, index, count: plan.length, result: cur });
    }
  } finally {
    off?.();
    cur = null;
  }

  async function runOne(t, r) {
    // without an input port nothing can be read back: every test is skipped, saying why (not "no reply")
    if (!g.transport.input) { r.status = 'skip'; r.detail = noInputText(g.entry.model); return; }
    const [kind, key] = t.key.split(/:(.*)/s);
    const obj = (g.def?.objects || []).find((o) => o.key === key);
    if (kind === 'identity') {
      try {
        identity = await g.client.identity(0x7f, 1500);
        g.identityReply = identity;
        r.status = 'pass';
        r.detail = hexBytes(identity);
      } catch { r.status = 'none'; r.detail = 'no reply (normal for many units made before about 1995)'; }
      return;
    }
    if (kind === 'read') {
      const data = await loadObject(g, obj);
      firstRead.set(obj.key, Uint8Array.from(data));
      const bad = outOfRange(obj, data, ctx());
      const sizeOk = !obj.size || data.length === obj.size;
      r.status = bad.length || !sizeOk ? 'warn' : 'pass';
      r.detail = `${data.length} bytes${sizeOk ? '' : ` (the editor expects ${obj.size})`}, ${(obj.params || []).length} parameters${bad.length ? `, ${bad.length} outside their range: ${bad.slice(0, 12).map((b) => `${b.label} = ${b.value}`).join('; ')}${bad.length > 12 ? '; ...' : ''}` : ', all in range'}`;
      r.data = { bytes: hexBytes(data), name: safe(() => obj.name?.(data)), outOfRange: bad };
      return;
    }
    if (kind === 'names') {
      const nb = namesBank(g);
      let n = 0;
      await readBankNames(g, nb.obj, nb.bank, { shouldStop, onProgress: (i, total) => { n = i; onStep({ ...t, progress: `${i}/${total}` }); } });
      const names = [];
      const count = typeof nb.obj.slots.count === 'function' ? nb.obj.slots.count(nb.bank, g.ctx) : nb.obj.slots.count;
      for (let i = 0; i < count; i++) names.push(g.slotNames[nb.obj.key]?.get(`${nb.bank}:${i}`) ?? null);
      const named = names.filter((x) => x && String(x).trim()).length;
      r.status = n < count ? 'warn' : named ? 'pass' : 'warn';
      r.detail = `${n} of ${count} read, ${named} with a name${names.length ? `: ${names.filter(Boolean).slice(0, 4).join(', ')}${named > 4 ? ', ...' : ''}` : ''}`;
      r.data = { bank: nb.label, names };
      return;
    }
    if (kind === 'readback') {
      const a = firstRead.get(obj.key);
      if (!a) { r.status = 'skip'; r.detail = 'the first read failed'; return; }
      const b = Uint8Array.from(await loadObject(g, obj));
      const d = diffs(a, b);
      r.status = d.length ? 'warn' : 'pass';
      r.detail = d.length ? `differs from the first read at byte ${d.join(', ')} (the unit may keep changing values there)` : 'the same bytes as the first read';
      if (d.length) r.data = { bytes: hexBytes(b) };
      return;
    }
    if (kind === 'edit') {
      if (!firstRead.has(obj.key)) { r.status = 'skip'; r.detail = 'the first read failed'; return; }
      const before = Uint8Array.from(await loadObject(g, obj));
      const p = editParam(obj, before, ctx());
      if (!p) { r.status = 'skip'; r.detail = 'no parameter that is sent alone'; return; }
      const v0 = readParam(before, p);
      const v1 = stepFrom(p, v0);
      const settle = async () => { await g.client.drain(); await sleep(Math.max(150, g.client.s.minGap)); };
      g.setParam(obj, p, v1);
      await settle();
      const after = Uint8Array.from(await loadObject(g, obj));
      const got = readParam(after, p);
      g.setParam(obj, p, v0);
      await settle();
      const back = Uint8Array.from(await loadObject(g, obj));
      const restored = readParam(back, p) === v0;
      const other = diffs(before, back);
      r.status = got === v1 && restored ? (other.length ? 'warn' : 'pass') : 'fail';
      r.detail = `${p.group ? `${p.group}: ` : ''}${p.label} ${v0} -> ${v1}: read back ${got}${got === v1 ? ' (taken)' : ' (not taken)'}; put back: ${restored ? 'yes' : 'no'}${other.length ? `; bytes ${other.join(', ')} differ from before` : ''}`;
      r.data = { param: p.key, offset: p.offset, from: v0, to: v1, readBack: got, restored, before: hexBytes(before), after: hexBytes(after) };
      return;
    }
    if (kind === 'def') {
      const spec = (g.def.selfTests || []).find((x) => x.key === key);
      const log = [];
      const out = await spec.run({ g, get ctx() { return g.ctx; }, api: objectApi(g, (g.def.objects || [])[0] || {}), log: (s) => log.push(String(s)), stop: shouldStop, hex: hexBytes });
      r.status = out?.status || 'pass';
      r.detail = out?.detail || '';
      if (out?.data !== undefined || log.length) r.data = { ...(out?.data !== undefined ? { result: out.data } : {}), ...(log.length ? { log } : {}) };
    }
  }

  const sum = (k) => results.reduce((a, x) => a + (x[k] || 0), 0);
  const count = (s) => results.filter((x) => x.status === s).length;
  const sp = g.measuredSpeed?.();
  return {
    format: 'midimaster-device-tests',
    formatVersion: 1,
    created: new Date().toISOString(),
    app: { name: app.name || 'MIDIMaster', version: app.version || 'unknown', userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'node' },
    device: { id: g.entry.id, title: g.entry.title, editor: editorLevel(g.entry), demo: !!g.demo },
    connection: {
      output: g.transport.output?.name || '', input: g.transport.input?.name || '', link: g.link?.label || null,
      channel: g.channel + 1, deviceId: g.deviceId, minGapMs: g.client.s.minGap, measuredSpeed: sp || null,
    },
    identity: identity ? { reply: hexBytes(identity), text: safe(() => g.def?.describeIdentity?.(Uint8Array.from(identity))) || null } : null,
    options: { writes },
    stopped,
    totals: { tests: results.length, pass: count('pass'), warn: count('warn'), fail: count('fail'), none: count('none'), skip: count('skip'), ms: Math.round(performance.now() - started), bytesIn: sum('bytesIn'), bytesOut: sum('bytesOut') },
    results,
  };
}

function safe(fn) { try { return fn() ?? null; } catch { return null; } }

const MARK = { pass: 'PASS', warn: 'WARN', fail: 'FAIL', none: 'NONE', skip: 'SKIP' };

/** The report as readable text (the same facts as the JSON, without the raw bytes). */
export function reportText(r) {
  const c = r.connection;
  const lines = [
    `MIDIMaster device tests: ${r.device.title} (${r.device.id})`,
    `Created ${r.created}, ${r.app.name} ${r.app.version}${r.device.demo ? ' (DEMO: simulated device)' : ''}`,
    `Editor: ${r.device.editor}`,
    `Ports: out "${c.output}", in "${c.input}"${c.link ? ` (${c.link})` : ''}; channel ${c.channel}, device ID ${c.deviceId}, ${c.minGapMs} ms between messages${c.measuredSpeed ? ' (measured)' : ''}`,
    `Identity: ${r.identity ? `${r.identity.reply}${r.identity.text ? ` (${r.identity.text})` : ''}` : 'no reply'}`,
    `Write tests: ${r.options.writes ? 'allowed (each one asked)' : 'not run'}${r.stopped ? '. Stopped by the user.' : ''}`,
    '',
    ...r.results.map((x) => `[${MARK[x.status] || x.status}] ${x.label}: ${x.detail} (${x.ms} ms, ${x.bytesIn} bytes in, ${x.bytesOut} out)`),
    '',
    `${r.totals.pass} passed, ${r.totals.warn} with warnings, ${r.totals.fail} failed, ${r.totals.none} without reply, ${r.totals.skip} skipped; ${(r.totals.ms / 1000).toFixed(1)} s, ${r.totals.bytesIn} bytes in, ${r.totals.bytesOut} out.`,
  ];
  return lines.join('\n');
}

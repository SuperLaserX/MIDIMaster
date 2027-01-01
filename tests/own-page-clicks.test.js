// The pages and cards that definitions draw themselves (def.pages, groupInfo.draw), each opened in the demo and every button clicked:
// a click must not call a function that is not there, must do something (send, say, ask, draw), and must send nothing that def.neverSend refuses.
// Without it such a fault stays unseen: a definition's own test gives its page a stand-in for `g`, which has what the page asks for.
import { testByDefs } from './helpers/bydefs.js';
import assert from 'node:assert/strict';
import { installFakeDom, settle } from './helpers/fakedom.js';

const MOST = 40; // kinds of buttons of one page
/** def.neverSend also keeps the console and files away from what only these pages may send, with their own questions. */
const OWN_WAY = {
  'ensoniq-mirage-soundprocess': (m, why) => /use the buttons of the Setup page|on the Loops page/.test(why),
  'behringer-rev2496': (m) => m[5] === 0x16 && m[6] >= 0x22 && m[6] <= 0x24, // Set channels
};
/** These read slot by slot when they open, which the demo answers with silence: longer than this test waits. */
const STILL_READING = /^(korg-(minilogue-xd|prologue|nts-1|nts-1-mkii|nts-3) units|akai-(s|cd)\d+\w* screen)$/;
const FAULT = /is not a function|is not defined|is not iterable|Cannot read propert/;
const ONLY = process.env.CLICK_ONLY?.split(',');

/** Anything of the browser that is only drawn or heard on: every property is this again, every call gives this. */
const anything = () => { const f = function () {}, p = new Proxy(f, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' || k === Symbol.iterator ? undefined : p), set: () => true, apply: () => p, construct: () => p }); return p; };
/** What the pages ask of a browser and tests/helpers/fakedom.js has not. */
function browser() {
  installFakeDom();
  const el = document.createElement('div'), P = Object.getPrototypeOf(el), corner = document.createElement('div'), state = { files: 0, changes: 0 }, make = document.createElement;
  const byTag = (s) => (e) => String(s).toUpperCase().split(/, ?/).some((x) => (x[0] === '.' ? x.slice(1).split('.').every((c) => e.classList.contains(c.toLowerCase())) : x === e.tagName));
  P.querySelectorAll ??= function (s) { return this.findAll(byTag(s)); }; P.querySelector ??= function (s) { return this.findAll(byTag(s))[0] ?? null; };
  P.replaceChildren ??= function (...n) { this.textContent = ''; this.append(...n); }; P.getContext ??= () => anything(); P.getBoundingClientRect ??= () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 });
  if (!('children' in P)) Object.defineProperty(P, 'children', { configurable: true, get() { return this.childNodes.filter((c) => c.tagName); } });
  P.closest ??= function (s) { for (let e = this; e?.classList; e = e.parentNode) if (byTag(s)(e)) return e; return null; }; P.contains ??= function (x) { for (let e = x; e; e = e.parentNode) if (e === this) return true; return false; };
  const dispatch = P.dispatchEvent; P.dispatchEvent = function (ev) { ev.target ??= this; this[`on${ev.type}`]?.(ev); return dispatch.call(this, ev); };
  for (const k of ['setPointerCapture', 'releasePointerCapture', 'blur', 'select', 'setSelectionRange', 'animate']) P[k] ??= () => {};
  const count = (o, names) => { for (const n of names) { const was = o[n]; o[n] = function (...a) { state.changes++; return was.apply(this, a); }; } };
  count(Object.getPrototypeOf(P), ['appendChild', 'insertBefore', 'removeChild']); count(P, ['setAttribute', 'removeAttribute']); count(Object.getPrototypeOf(el.classList), ['add', 'remove', 'toggle']);
  document.createElement = (x) => { const e = make(x); if (x === 'input') { const click = e.click.bind(e); e.click = () => { if (e.type === 'file' || e.getAttribute('type') === 'file') state.files++; click(); }; } return e; };
  Object.assign(document, { getElementById: (x) => (x === 'toasts' ? corner : null), addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [], head: document.createElement('head'), documentElement: document.createElement('html'), activeElement: null });
  const w = { window: globalThis, location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost', href: 'http://localhost/', search: '', hash: '' }, AudioContext: anything(), OfflineAudioContext: anything(), requestAnimationFrame: () => 0, cancelAnimationFrame() {}, addEventListener() {}, removeEventListener() {}, getComputedStyle: () => anything(), matchMedia: () => ({ matches: false, addEventListener() {} }), prompt: () => null, ResizeObserver: anything(), devicePixelRatio: 1 };
  for (const [k, v] of Object.entries(w)) if (!(k in globalThis)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  return { state, corner };
}

const { MainLibrary, KvStore } = await import('../js/core/mainlib/store.js'), library = await new MainLibrary(new KvStore(null)).load();

async function open(id) {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { getDevice, loadDef } = await import('../js/devices/registry.js');
  const { Emitter } = await import('../js/core/emitter.js');
  const { hostOf } = await import('../js/devices/engines.js'), own = await loadDef(id), engine = !!hostOf(id) && hostOf(id) !== id, def = engine ? { ...own, simulate: null } : own; // (an engine's demo is its unit's: seconds each)
  const log = { sent: [], did: 0, errors: [] };
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; }, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 60, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, setBusy() { log.did++; }, error: (e) => { log.did++; log.errors.push(e); }, setStatus() {}, setOnline() {}, connectPorts: async () => {},
    nav() { log.did++; }, rememberPorts() {}, ensureMidi: async () => {}, setChannel() {}, shell: Object.assign(new Emitter(), { real: { ports: () => ({ inputs: [], outputs: [] }) }, mainLibrary: async () => library, toast() { log.did++; } }), library: { put: async () => { log.did++; }, list: async () => [], all: async () => [] },
  };
  const g = new GenericContext(host, getDevice(id), def); g.renderStatus = () => {}; g.loadStandard = async () => {};
  const send = g.transport.send.bind(g.transport); g.transport.send = (b, at) => { log.sent.push(Object.assign(Uint8Array.from(b), { by: log.by?.() })); return send(b, at); };
  for (const k of ['send', 'sendNow', 'sendAt', 'request']) { const was = g.client[k]; g.client[k] = function (...a) { log.did++; return was.apply(this, a); }; }
  for (const o of def.objects || []) try { if (o.init) g.objectData[o.key] = o.init(); } catch { /* it needs a unit */ }
  return { g, def, log };
}
/** What a person gives in a question: the LAST entry of a list, the highest number, a text. */
const answers = (fields) => Object.fromEntries(fields.map((f) => { const x = f.type === 'select' ? f.options.at(-1) : null; return [f.key, f.type === 'select' ? String((Array.isArray(x) ? x[0] : x?.value) ?? '') : f.type === 'number' ? Number(f.max ?? f.value ?? 1) : String(f.value || 'Test 1')]; }));
const shownIn = (b, root) => { for (let e = b; e && e !== root; e = e.parentNode) if (e.hidden) return false; return true; };
/** Buttons that differ in a number only (steps, places) are one kind: one of them is clicked. */
const kindOf = (b) => `${b.className}|${(b.textContent || b.title || b.getAttribute('aria-label') || '').replace(/\d+/g, '#')}`;

testByDefs(import.meta.url, 'own pages: every button works and sends nothing that must never be sent', async (t, all) => {
  const { loadDef } = await import('../js/devices/registry.js');
  const bad = [], quiet = [], dead = []; let clicks = 0, pages = 0, actions = 0;
  const late = (e) => { if (FAULT.test(e?.message)) bad.push(`${where}: ${e.message}`); }; let where = '';
  process.on('unhandledRejection', late); process.on('uncaughtException', late);
  const { state: page } = browser();
  for (const id of all) {
    if (ONLY && !ONLY.includes(id)) continue;
    const d0 = await loadDef(id), draws = (d0.objects || []).flatMap((o) => Object.entries(o.groupInfo || {}).filter(([, x]) => x?.draw).map(([name, x]) => ({ o, name, draw: x.draw })));
    if (!d0.pages?.length && !draws.length && !d0.objects?.some((o) => o.actions?.length)) continue;
    const { g, def, log } = await open(id), setData = g.setObjectData.bind(g); g.setObjectData = (...a) => { log.did++; return setData(...a); };
    const dialogs = () => document.body.findAll((e) => (e.tagName === 'WA-DIALOG' || e.tagName === 'DIALOG') && e.open);
    const shut = () => { for (const x of dialogs()) x.close(); while (document.body.firstChild) document.body.removeChild(document.body.firstChild); };
    /** A list in a question whose entries have no text. */
    const lists = () => { for (const s of dialogs().flatMap((x) => x.findAll((e) => e.tagName === 'SELECT'))) { const l = s.findAll((e) => e.tagName === 'OPTION'); if (l.length && l.every((o) => !o.textContent.trim())) bad.push(`${where}: it asks with a list of ${l.length} entries without text`); } };
    log.by = () => where;
    const state = () => [log.sent.length, log.did, page.files, page.changes].join();
    const click = async (root, again = false) => {
      const first = quiet.length, before = clicks, seen = new Set(), pick = () => root.findAll((e) => e.tagName === 'BUTTON' && !e.disabled).find((b) => !seen.has(kindOf(b)) && shownIn(b, root));
      for (let b = pick(); b && seen.size < MOST; b = pick()) {
        seen.add(kindOf(b)); where = `${id} ${place} "${b.textContent || b.title || b.getAttribute('aria-label')}"`; clicks++;
        const was = state();
        try { for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) b.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { button: 0, buttons: 1, pointerId: 1, clientX: 5, clientY: 5 })); b.click(); } catch (e) { bad.push(`${where}: ${e.message}`); }
        for (let k = 0; k < 3; k++) await new Promise(setImmediate);
        if (was === state()) quiet.push(where);
        lists(); shut();
      }
      if (clicks > before && quiet.length - first === clicks - before) { // (a page that still reads what it opened with takes no other click)
        if (again) { if (!STILL_READING.test(`${id} ${place}`)) dead.push(`${id} ${place}`); } else { await settle(60); return click(root, true); }
      }
      await settle(1);
    };
    let place = '';
    const { formDialog } = await import('../js/core/ui/dom.js'), { objectApi } = await import('../js/devices/generic/objects.js');
    for (const o of def.objects || []) for (const a of o.actions || []) {
      where = `${id} ${o.key}: action "${typeof a.label === 'function' ? '' : a.label}"`; if (!a.run || (a.available && !a.available(g)) || a.disabled?.(g)) continue; actions++;
      let asked = 0; const api = objectApi(g, o, { form: async (...a) => { asked++; formDialog(...a); lists(); shut(); return asked > 4 ? null : answers(a[1]); }, confirm: async () => true, toast: () => {} });
      try { await Promise.race([a.run(api), settle(1)]); } catch (e) { late(e); }
      lists(); shut();
    }
    for (const p of def.pages || []) { place = p.key; where = `${id} ${place}`; const root = document.createElement('div'); pages++; let v; try { v = p.view(root, g, {}); } catch (e) { bad.push(`${where}: opening: ${e.message}`); continue; } await settle(2); await click(root); try { v?.destroy?.(); } catch (e) { bad.push(`${where}: closing: ${e.message}`); } }
    for (const { o, name, draw } of draws) { place = `${o.key}/${name}`; where = `${id} ${place}`; let el; try { el = draw({ data: g.objectData[o.key], params: o.params, ctx: g.ctx, g, set() { log.did++; } }); } catch (e) { bad.push(`${where}: drawing: ${e.message}`); continue; } if (!el?.findAll) continue; const root = document.createElement('div'); root.append(el); if (root.findAll((e) => e.tagName === 'BUTTON').length) { pages++; await click(root); } }
    for (const e of log.errors) if (FAULT.test(e?.message)) bad.push(`${id}: ${e.message}`);
    for (const m of log.sent) { const why = def.neverSend?.(m); if (why && !OWN_WAY[id]?.(m, why)) bad.push(`${m.by}: sent what must never go: ${why === true ? Array.from(m.slice(0, 12)).map((x) => x.toString(16)).join(' ') : why}`); }
    try { g.destroy(); } catch { /* the stand-in host */ } 
    if (process.env.SHOW) console.error(id, clicks, Math.round(performance.now()));
  }
  if (process.env.MM_DEF_PART) setTimeout(() => process.exit(0), 700).unref(); // a page that still waits for its unit must not hold the run
  return { bad: [...new Set(bad)], quiet, dead, clicks, pages, actions };
}, { total(r, t) { t.diagnostic(`${r.clicks} clicks on ${r.pages} pages, ${r.actions} actions; ${r.quiet.length} did nothing that shows`); if (process.env.SHOW) { console.log(r.bad.join('\n')); console.log('QUIET\n' + r.quiet.join('\n')); } assert.deepEqual(r.bad, []); assert.deepEqual(r.dead, [], 'pages on which no button does anything'); }, timeout: 1800000 });

// Roland MKS-80 Super Jupiter (Rev 4 and Rev 5: one program). From the unit's own operating system, run in an emulator;
// docs/devices/roland-mks80.md.
//
// - Each setting has its own message (IPR), a whole tone or patch another (APR): both change what is being played, never the
//   memory. The unit sends no edit buffer on request; it sends the sound chosen on its panel, and what is turned there.
// - The memory comes on request, always whole: 16 pages, each waiting for an acknowledgement (def.answer).
// - Storing: it takes pages from the first on, as many as come. The editor reads the memory, puts the sound in and sends the
//   pages up to that place back. When the read is not whole, it ends the transfer before anything is written.
import { toast } from '../../core/ui/dom.js';
import * as M from './roland-mks80-data.js';

const { G, PG, OP, upTo, number } = M;
const NAME = 'MKS-80', FUNCTION = 'Set MIDI Function to III.';
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const hex = (m) => Array.from(m).join(',');
const rows = (group, ...lists) => ({ group, rows: lists.map((keys) => ({ label: '', keys })) });
// the cards in the order of the MPG-80, its switches over its sliders
const TONE_CARDS = [
  rows(G.lfo, ['lfoWave'], ['lfoRate', 'lfoDelay']), rows(G.mod, ['vco1Mod', 'vco2Mod', 'vcoKybdTo'], ['vcoLfo', 'vcoEnv', 'vcoKybd']), rows(G.pwm, ['pwmSource', 'pwmPolarity'], ['pw', 'pwm']),
  rows(G.xmod, ['xmodPolarity'], ['xmod', 'xmodEnv']), rows(G.vco1, ['range1', 'wave1']), rows(G.vco2, ['range2', 'wave2', 'sync'], ['tune']), rows(G.mixer, ['mixer', 'hpf']),
  rows(G.vcf, ['vcfEnvFrom', 'vcfPolarity'], ['cutoff', 'reso', 'vcfEnv', 'vcfLfo', 'vcfKybd']), rows(G.vca, ['level', 'vcaLfo']), rows(G.dyn, ['egReset'], ['dynTime', 'dynLevel']),
  rows(G.eg1, ['eg1Dyn'], ['a1', 'd1', 's1', 'r1', 'k1']), rows(G.eg2, ['eg2Dyn'], ['a2', 'd2', 's2', 'r2', 'k2']),
];
const groupRows = (group, k) => rows(group, ['tone', 'octave', 'assign', 'hold'].map((x) => `${k}_${x}`), ['bend1', 'bend2', 'touchTo'].map((x) => `${k}_${x}`), ['detune', 'glide', 'bender', 'touch', 'rate'].map((x) => `${k}_${x}`));
const PATCH_CARDS = [rows(PG.keys, ['mode', 'split'], ['balance']), groupRows(PG.upper, 'u'), groupRows(PG.lower, 'l')];
const SECTION = ['', 'Upper', 'Lower'];

// ---------------------------------------------------------------- what is known of the unit
let target = 1; // the section the Tone page edits: 1 Upper, 2 Lower
const states = new WeakMap();
/** pages, mem: the memory as last read (raw, and its sounds); edit: the tone playing in each section; rx: a dump coming in; job: a store under way, next: the one after it; pairs: requests for a store still to go out. */
function stateOf(x) { const key = x?.loadedKeys ?? x?.loaded ?? x; if (!states.has(key)) states.set(key, { pages: null, mem: null, edit: [null, null, null], rx: null, job: null, next: null, pairs: 0, sent: new Map() }); return states.get(key); }
const setMemory = (s, pages) => { s.pages = pages; s.mem = M.memoryOf(pages); };
const remember = (s, m) => { const now = Date.now(); s.sent.set(hex(m), now); if (s.sent.size > 200) for (const [k, t] of s.sent) if (now - t > 3000) s.sent.delete(k); return m; };

// ---------------------------------------------------------------- storing: read, change, write back from the first page on
const NOT_READ = `The memory of the ${NAME} could not be read whole. Nothing was written.`;
function endJob(s, error = null) {
  const j = s.job;
  if (!j) return;
  clearTimeout(j.timer); s.job = s.next; s.next = null;
  if (error) { toast(error, 'warn', 10000); j.reject(new Error(error)); } else { setMemory(s, j.pages); j.resolve(true); }
}
function newJob() { const j = { step: 'asked', changes: new Map(), sent: 0, started: false }; j.promise = new Promise((resolve, reject) => { j.resolve = resolve; j.reject = reject; }); j.promise.catch(() => {}); return j; }
const lastPage = (j) => Math.max(...[...j.changes.values()].map(([, i]) => i >> 2));
/** One more sound into the store that has not begun to write, or into the next one. */
function store(kind, i, ctx, d) {
  const s = stateOf(ctx);
  if (s.job && !s.job.started && Date.now() - s.job.at > 120000) { s.job = null; s.pairs = 0; } // its messages never went out: it does not come along later
  const j = !s.job ? (s.job = newJob()) : s.job.step === 'write' ? (s.next ??= newJob()) : s.job;
  j.at = Date.now(); j.changes.set(`${kind}${i}`, [kind, i, Uint8Array.from(d)]); s.last = j.promise;
  if (j.started) return null; // on its way already
  s.pairs++;
  return [M.rqfMsg(chOf(ctx)), M.wsfMsg(chOf(ctx))];
}
const watchJob = (s, ms) => { clearTimeout(s.job.timer); s.job.timer = setTimeout(() => endJob(s, `The ${NAME} stopped answering during the store. ${s.job.sent ? 'Read the memory again to see what it holds. If its display stays at LOADING, press WRITE.' : `Nothing was written. ${FUNCTION}`}`), ms); s.job.timer.unref?.(); };
/** The unit's word in a transfer, answered at once. */
function answer(raw, ctx) {
  const op = M.opOf(raw);
  if (!op) return null;
  const s = stateOf(ctx), ch = raw[3] & 15, j = s.job;
  if (op < OP.wsf) { hearPanel(s, raw, ctx); return null; }
  if (op === OP.wsf) { if (j || s.sending) return null; s.rx = null; return M.ackMsg(ch); } // SAVE on its panel (or our own message come back)
  if (op === OP.dat) {
    if (s.sending || j?.step === 'write') return null;
    const now = Date.now();
    if (!s.rx || now - s.rx.at > 3000) s.rx = { pages: [] };
    s.rx.at = now; s.rx.pages.push(M.parseDat(raw)?.body ?? null);
    return M.ackMsg(ch);
  }
  if (op === OP.eof) {
    if (s.sending || j?.step === 'write') return null;
    const pages = s.rx?.pages ?? [], whole = pages.length === M.PAGES && pages.every(Boolean);
    s.rx = null;
    if (whole) {
      setMemory(s, pages);
      if (j) { j.pages = pages.map((p) => p.slice()); j.step = 'read'; }
    }
    return M.ackMsg(ch);
  }
  if (op === OP.ack) {
    if (s.sending) return null;
    if (!j) { if (!s.open) return null; s.open = false; return M.eofMsg(ch); } // a load nobody has data for: ended, nothing written
    s.open = false;
    if (j.step === 'asked') { endJob(s, NOT_READ); return M.eofMsg(ch); }
    if (j.step === 'read') { for (const [kind, i, d] of j.changes.values()) M.putInto(j.pages, kind, i, d); j.last = lastPage(j); j.step = 'write'; }
    watchJob(s, 4000);
    if (j.sent <= j.last) return M.datMsg(ch, j.pages[j.sent++]);
    if (j.sent === j.last + 1) { j.sent++; return M.eofMsg(ch); }
    endJob(s);
    return null;
  }
  if ((op === OP.rjc || op === OP.err) && j) {
    s.open = false;
    endJob(s, j.sent ? `The ${NAME} reports an error. Press WRITE on it, then store again.` : `The ${NAME} refused to store. Set its Protect switch to OFF.`);
  }
  return null;
}
/** What was chosen or turned on the panel, for the pages that are not open. */
function hearPanel(s, raw, ctx) {
  const x = M.parse(raw);
  if (!x || !x.group || Date.now() - (s.sent.get(hex(raw)) ?? 0) < 3000) return;
  const data = ctx?.data ?? {}, seen = (key, d) => { data[key] = d; ctx?.loaded?.add?.(key); };
  if (x.kind === 'tone') {
    const d = x.op === 'choice' ? null : applyTone(x, s.edit[x.group] ?? (x.op === 'apr' ? M.initTone() : null));
    if (d) { s.edit[x.group] = d; if (x.group === target) seen('patch', d); }
    if (x.op !== 'choice') return;
  }
  const p = applyPatch(x, data.performance ?? (x.op === 'apr' ? M.initPatch() : null));
  if (p) seen('performance', p);
}
const put = (x, d, params, offset) => { const out = Uint8Array.from(d); let n = 0; for (const [k, v] of x.changes) { const p = params[offset(k)]; if (p) { out[p.offset] = v; n++; } } return n ? out : null; };
function applyTone(x, d) { if (!d || x.kind !== 'tone') return null; const out = x.op === 'apr' ? x.data : x.op === 'ipr' ? put(x, d, M.PARAMS, (n) => n) : null; return out && M.tidyTone(out); }
function applyPatch(x, d) {
  if (!d) return null;
  if (x.op === 'choice' && x.group) { const out = Uint8Array.from(d); out[x.group === 2 ? 15 : 3] = x.n; return out; }
  if (x.kind !== 'patch' || !x.group) return null;
  if (x.op === 'apr') return M.withHalf(d, x.group, x.data);
  const out = x.op === 'ipr' ? put(x, d, M.PATCH_PARAMS, (n) => (n > 2 && x.group === 2 ? n + 12 : n)) : null;
  return out && M.tidyPatch(out);
}

// ---------------------------------------------------------------- reading
/** The whole memory (about 3 seconds), read once a session or again when asked. */
function readMemory(api, again = false) {
  const g = api.g, s = stateOf(g);
  if (s.mem && !again) return Promise.resolve(s.mem);
  return s.reading ??= (async () => {
    const got = [];
    let back = false;
    const is = (raw, op) => M.opOf(raw) === op;
    await g.client.request(M.rqfMsg(chOf(g.ctx)), {
      timeout: 2500, quiet: 1300, resolveOnQuiet: true, // it stays busy for a second after the last message
      collect: (_m, raw) => { if (is(raw, OP.rqf)) back = true; if (!is(raw, OP.dat) && !is(raw, OP.eof)) return false; got.push(raw); return true; },
      match: (_m, raw) => is(raw, OP.rjc) || is(raw, OP.err),
    }).catch((err) => { throw new Error(back ? `The ${NAME} sent the request back instead of its memory. ${FUNCTION}` : `${err.message}. ${FUNCTION}`); });
    const pages = got.filter((m) => is(m, OP.dat)).map((m) => M.parseDat(m)?.body);
    if (pages.length !== M.PAGES || !pages.every(Boolean) || !got.some((m) => is(m, OP.eof))) throw new Error(`Only ${pages.filter(Boolean).length} of ${M.PAGES} parts of the memory arrived. Read it again.`);
    setMemory(s, pages.map((p) => p.slice()));
    s.mem.patch.forEach((d, i) => g.setSlotName?.('performance', 0, i, M.patchWord(d)));
    g.emit?.('names', 'performance');
    return s.mem;
  })().finally(() => { s.reading = null; });
}
/** The patch or tone chosen next on the panel: the unit sends it. */
function hearChosen(api) {
  const tr = api.g?.transport, how = `Choose a patch on the ${NAME} now: it sends it.`;
  if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
  api.toast?.(how, 'info', 15000);
  return new Promise((resolve, reject) => {
    const s = stateOf(api.g), got = { performance: null, tone: [null, null, null] };
    let quiet = null;
    const timer = setTimeout(() => { off?.(); reject(new Error(`Nothing arrived. ${how} ${FUNCTION}`)); }, 60000);
    timer.unref?.();
    const off = tr.on('sysex', (raw) => {
      const x = M.parse(raw);
      if (x?.op !== 'apr' || !x.group) return;
      if (x.kind === 'tone') got.tone[x.group] = s.edit[x.group] = applyTone(x, M.initTone()); else got.performance = applyPatch(x, got.performance ?? M.initPatch());
      clearTimeout(quiet); quiet = setTimeout(() => { clearTimeout(timer); off(); resolve(got); }, 400); // the others of the same choice follow
    });
    if (tr.sim?.panelChoice && typeof tr._reply === 'function') tr.sim.panelChoice().forEach((m, i) => tr._reply(m, 200 + 20 * i));
  });
}

// ---------------------------------------------------------------- the pages
const tonesOf = (ctx, d) => { const mem = stateOf(ctx).mem; return mem ? [1, 2].map((g) => mem.tone[d[g === 2 ? 15 : 3]]) : null; };
/** Both sections' stored tones into what the pages know. */
function playTones(ctx, d) { const s = stateOf(ctx), t = tonesOf(ctx, d); if (!t) return []; t.forEach((x, i) => { s.edit[i + 1] = x.slice(); }); if (ctx.data) { ctx.data.patch = s.edit[target].slice(); ctx.loaded?.add?.('patch'); } return t; }
const slotsBase = {
  count: M.PLACES, banks: [[0, 'Internal']], slotLabel: (_b, i) => number(i), namesOnOpen: false, needs: 'reply', storeNeeds: 'reply',
  stored: async (api) => stateOf(api.g).last ?? true,
};
const storeText = (what) => `The ${NAME} only takes its memory from the first place on, so the editor reads it, puts ${what} in and sends that part back. It takes about 6 seconds and changes nothing else. Its Protect switch must be OFF.`;

const performance = {
  key: 'performance', page: 'Patch', icon: '\u25a4', label: 'Patch', size: M.PATCH, init: M.initPatch, params: M.PATCH_PARAMS.map((p) => (p.key.startsWith('l_') ? { ...p, dynamic: (d) => ({ hidden: d[0] === 3 }) } : p.key === 'split' ? { ...p, dynamic: (d) => ({ hidden: d[0] !== 1 }) } : p.key === 'balance' ? { ...p, dynamic: (d) => ({ hidden: d[0] === 3 }) } : p.key === 'mode' ? { ...p, relayout: true } : p)),
  cols: 2, layout: PATCH_CARDS, autoLoad: false, fetchOnOpen: false, generator: false, name: () => '',
  note: 'A patch names one or two tones and says how they are played. Edit the tones on the Tone page.',
  fetch: async (api) => { const got = await hearChosen(api); if (!got.performance) throw new Error('A tone came, not a patch. Press PATCH on the unit and choose one.'); return got.performance; },
  sendParam: (p, _v, d, ctx) => {
    const s = stateOf(ctx), ch = chOf(ctx), g = M.groupOf(p), out = [remember(s, M.iprMsg(ch, 'patch', g, p.number, d[p.offset]))];
    // the number alone is only kept for storing: the tone itself goes with it
    if (/_tone$/.test(p.key) && s.mem) { const t = s.mem.tone[d[p.offset]]; s.edit[g] = t.slice(); if (g === target && ctx?.data) { ctx.data.patch = t.slice(); ctx.loaded?.add?.('patch'); } out.push(M.toneMsg(ch, g, t)); }
    return out;
  },
  sendAll: { label: 'Send', title: `Play it on the ${NAME} without storing it, with its stored tones`, build: (d, ctx) => [...M.patchMsgs(chOf(ctx), d), ...playTones(ctx, d).map((t, i) => M.toneMsg(chOf(ctx), i + 1, t))] },
  receive: (raw, d) => applyPatch(M.parse(raw) ?? {}, d),
  toSyx: (d, ctx) => M.patchMsgs(chOf(ctx), d),
  fromSyx: (msgs) => itemsOf(msgs).find((x) => x.object === 'performance')?.data ?? null,
  slots: {
    ...slotsBase, label: 'Patches', name: (d) => M.patchWord(d),
    scanBank: async (api, _b, onName) => { (await readMemory(api, true)).patch.forEach((d, i) => onName(i, M.patchWord(d))); },
    fetch: async (api, _b, i) => (await readMemory(api)).patch[i].slice(),
    store: (_b, i, ctx, d) => store('patch', i, ctx, M.tidyPatch(d)),
    storeQuestion: (_b, i) => `Replace patch ${number(i)}? The tones it names are not stored with it. ${storeText('the patch')}`,
    recall: (_b, i, ctx) => [0xc0 | chOf(ctx), i],
    play: async (api, _b, i) => { api.send([0xc0 | chOf(api.g.ctx), i]); const d = (await readMemory(api)).patch[i]; playTones(api.g.ctx, d); api.g.setObjectData?.('performance', d); api.g.setObjectData?.('patch', stateOf(api.g).edit[target]); },
    note: 'Patches have no names: the list shows the mode and the tones, Upper / Lower.',
  },
  ...M.patchTranslator,
};

const EG = (n) => ({ envelope: { keys: { attack: `a${n}`, decay: `d${n}`, sustain: `s${n}`, release: `r${n}` } } });
const tone = {
  key: 'patch', page: 'Tone', icon: '\u25c6', label: 'Tone', size: M.TONE, init: M.initTone, params: M.PARAMS, cols: 3, layout: TONE_CARDS, autoLoad: false, fetchOnOpen: false, generator: true, name: () => '',
  groupInfo: { [G.eg1]: { ...EG(1), note: 'For the pitch, the pulse width, cross modulation, and the filter when VCF ENV SEL is EG1.' }, [G.eg2]: { ...EG(2), note: 'For the volume, and the filter when VCF ENV SEL is EG2.' } },
  note: 'Every change is heard at once and stays out of the memory until you store it.',
  target: { label: 'Section', title: 'Whose tone this page shows and changes', options: () => [[1, 'Upper'], [2, 'Lower']], value: () => target, set: (v) => { target = Number(v) === 2 ? 2 : 1; tone.switched = true; } },
  fetch: async (api) => {
    const s = stateOf(api.g), known = tone.switched && s.edit[target], g = target;
    tone.switched = false;
    if (known) return known.slice();
    const d = (await hearChosen(api)).tone[g];
    if (!d) throw new Error(`No ${SECTION[g]} tone came. Choose a patch on the unit.`);
    return d;
  },
  sendParam: (p, _v, d, ctx) => { const s = stateOf(ctx); s.edit[target] = Uint8Array.from(d); return remember(s, M.iprMsg(chOf(ctx), 'tone', target, p.number, d[p.offset])); },
  sendAll: { label: 'Send', title: `Play it in the chosen section of the ${NAME} without storing it`, build: (d, ctx) => { const s = stateOf(ctx); s.edit[target] = M.tidyTone(d); return remember(s, M.toneMsg(chOf(ctx), target, d)); } },
  receive: (raw, d) => { const x = M.parse(raw); return x?.group === target ? applyTone(x, d) : null; },
  toSyx: (d, ctx) => M.toneMsg(chOf(ctx), target, d),
  fromSyx: (msgs) => itemsOf(msgs).find((x) => x.object === 'patch')?.data ?? null,
  slots: {
    ...slotsBase, label: 'Tones', name: () => '', names: () => Array(M.PLACES).fill(''), // none: no Read names
    fetch: async (api, _b, i) => (await readMemory(api)).tone[i].slice(),
    store: (_b, i, ctx, d) => store('tone', i, ctx, M.tidyTone(d)),
    storeQuestion: (_b, i, ctx) => { const used = stateOf(ctx).mem?.patch.map((p, k) => (p[3] === i || (p[0] !== 3 && p[15] === i) ? number(k) : null)).filter(Boolean) ?? []; return `Replace tone ${number(i)}?${used.length ? ` Patch${used.length > 1 ? 'es' : ''} ${used.slice(0, 8).join(', ')}${used.length > 8 ? ' and others' : ''} use${used.length > 1 ? '' : 's'} it.` : ''} ${storeText('the tone')}`; },
    play: async (api, _b, i) => {
      const d = (await readMemory(api)).tone[i], ctx = api.g.ctx, s = stateOf(ctx), p = ctx.data?.performance;
      s.edit[target] = d.slice();
      api.send([M.iprMsg(chOf(ctx), 'patch', target, 3, i), M.toneMsg(chOf(ctx), target, d)]);
      if (p) { const next = Uint8Array.from(p); next[target === 2 ? 15 : 3] = i; api.g.setObjectData?.('performance', next); }
      api.g.setObjectData?.('patch', d);
    },
    note: 'Tones have no names. Play puts the tone into the section chosen above.',
  },
  actions: [{ label: 'Read memory', title: `Read the ${NAME}'s memory again, after something was stored on the unit itself`, run: async (api) => { try { await readMemory(api, true); api.toast?.('Memory read', 'good', 1500); } catch (err) { api.toast?.(err.message, 'warn', 8000); } } }],
  toCommon: M.toCommon, fromCommon: M.fromCommon,
};

// ---------------------------------------------------------------- the unit's side of the messages, for demo mode
function simulate() {
  const vary = (i) => M.makeTone({ range1: 48 + 12 * (i % 3), wave1: i % 4, range2: 60 - 12 * (i & 1), wave2: 1 + (i % 3), tune: 50 + (i % 9), mixer: 20 + (i * 7) % 60, pw: (i * 13) % 90, pwm: (i * 5) % 70, xmod: i % 5 ? 0 : 40, cutoff: 30 + (i * 11) % 65, reso: (i * 9) % 70, vcfEnv: (i * 17) % 90, a1: (i % 5) * 12, d1: 20 + i % 60, s1: 30 + i, a2: (i % 4) * 14, s2: 60 + i % 40, r2: 10 + (i * 5) % 50, lfoRate: 40 + i % 30, vcoLfo: i % 7 });
  const patch = upTo(M.PLACES).map((i) => { const d = M.initPatch(); d[0] = [3, 0, 1, 0][i & 3]; d[3] = i; d[15] = (i + 9) & 63; d[6] = d[18] = 4 * (i & 7); return d; });
  const st = { ch: 0, protect: false, pages: M.pagesOf({ tone: upTo(M.PLACES).map(vary), patch }), sending: -1, loading: null, at: 0, later: [] };
  const now = () => M.memoryOf(st.pages);
  const load = (n) => { const m = now(); st.at = n; st.patch = m.patch[n]; st.tone = [null, m.tone[st.patch[3]], m.tone[st.patch[15]]]; };
  load(0);
  function take(b) {
    if (b[0] === (0xc0 | st.ch)) { load(b[1] & 63); return []; }
    const op = M.opOf(b);
    if (!op || b[3] !== st.ch) return b[0] === 0xf0 && !op ? null : [];
    const x = M.parse(b);
    if (x) { if (x.kind === 'tone' && x.group) st.tone[x.group] = applyTone(x, st.tone[x.group]) ?? st.tone[x.group]; else st.patch = applyPatch(x, st.patch) ?? st.patch; return []; }
    if (op === OP.rqf) { st.sending = 0; return [M.datMsg(st.ch, st.pages[st.sending++])]; }
    if (op === OP.ack && st.sending >= 0) { if (st.sending < M.PAGES) return [M.datMsg(st.ch, st.pages[st.sending++])]; if (st.sending++ === M.PAGES) return [M.eofMsg(st.ch)]; st.sending = -1; return []; }
    if (op === OP.wsf) { if (st.protect) return [[0xf0, 0x41, OP.rjc, st.ch, 0x20, 0xf7]]; st.loading = 0; return [M.ackMsg(st.ch)]; }
    if (op === OP.dat && st.loading !== null) { const p = M.parseDat(b); if (!p || st.loading >= M.PAGES) { st.loading = null; return [[0xf0, 0x41, OP.rjc, st.ch, 0x20, 0xf7]]; } st.pages[st.loading++] = p.body; return [M.ackMsg(st.ch)]; }
    if (op === OP.eof && st.loading !== null) { st.loading = null; return [M.ackMsg(st.ch)]; }
    return [];
  }
  // the demo connection has no times: what comes during a transfer waits for its end, as the pauses of the editor see to on a real one
  const handle = (b) => { const op = M.opOf(b), busy = st.sending >= 0 || st.loading !== null; if (busy && (op === OP.rqf || op === OP.wsf)) { st.later.push(b); return []; } const out = take(b); return busy && st.sending < 0 && st.loading === null && st.later.length ? [...out, ...take(st.later.shift())] : out; };
  return {
    handle, state: st, memory: now,
    panelChoice: () => [...M.patchMsgs(st.ch, st.patch), M.toneMsg(st.ch, 1, st.tone[1]), M.toneMsg(st.ch, 2, st.tone[2])],
  };
}

// ---------------------------------------------------------------- monitor text, library
const isPage = (raw) => M.opOf(raw) === OP.dat;
function describe(raw) {
  const op = M.opOf(raw);
  if (!op) return null;
  const x = M.parse(raw), ch = ` (channel ${(raw[3] & 15) + 1})`, sec = x?.group ? ` ${SECTION[x.group]}` : '';
  if (x?.op === 'choice') return `${NAME} chose ${x.group ? `tone ${number(x.n)} for${sec}` : `patch ${number(x.n)}`}${ch}`;
  if (x?.op === 'apr') return `${NAME}${sec} ${x.kind}, all settings${ch}`;
  if (x?.op === 'ipr') { const l = x.kind === 'tone' ? M.PARAMS : M.PATCH_PARAMS; return `${NAME}${sec} ${x.changes.map(([n, v]) => `${l[n]?.label ?? `setting ${n}`} ${l[n]?.options?.find(([o]) => o === v)?.[1] ?? v}`).join(', ')}${ch}`; }
  const words = { [OP.wsf]: 'wants to send the memory', [OP.rqf]: 'memory request', [OP.dat]: `memory, a page of 4 places${M.parseDat(raw) ? '' : ' (damaged)'}`, [OP.ack]: 'acknowledge', [OP.eof]: 'end of the memory', [OP.err]: 'error', [OP.rjc]: 'rejected' };
  return `${NAME} ${words[op] ?? 'message'}${ch}`;
}
/** Pages do not say which they are: they come from the first place on. Two messages make a patch. */
function itemsOf(msgs) {
  const out = [];
  let page = 0, half = null;
  msgs.forEach((m, k) => {
    const op = M.opOf(m), dat = isPage(m) && M.parseDat(m), x = M.parse(m);
    if (op === OP.wsf || op === OP.rqf || op === OP.eof) page = 0;
    if (isPage(m)) {
      if (dat) { const { tone: t, patch: p } = M.memoryOf([dat.body]); for (let i = 0; i < 4; i++) { const at = 4 * page + i; out.push({ key: `p${k}-${i}`, label: `Patch ${number(at)}`, name: M.patchWord(p[i]), object: 'performance', data: p[i], msgs: M.patchMsgs(0, p[i]) }, { key: `t${k}-${i}`, label: `Tone ${number(at)}`, name: '', object: 'patch', data: t[i], msgs: [M.toneMsg(0, 1, t[i])] }); } }
      page = (page + 1) % M.PAGES;
    }
    if (x?.op !== 'apr') return;
    if (x.kind === 'tone') { out.push({ key: String(k), label: 'Tone', name: '', object: 'patch', data: M.tidyTone(x.data), msgs: [m] }); half = null; return; }
    if (half && x.group === 2) { half.data = M.withHalf(half.data, 2, x.data); half.msgs.push(m); half = null; return; }
    half = { key: String(k), label: 'Patch', object: 'performance', data: M.withHalf(M.initPatch(), x.group || 1, x.data), msgs: [m] }; out.push(half);
  });
  for (const x of out) if (x.name === undefined) x.name = M.patchWord(x.data);
  return out;
}
const usable = (raw) => { const x = M.parse(raw); return x?.op === 'apr' || (isPage(raw) && !!M.parseDat(raw)); };
const memoryRequest = { label: 'Memory (64 patches, 64 tones)', bytes: (ctx) => M.rqfMsg(chOf(ctx)) };

export default {
  simulate,
  coverage: `Edits every setting of a patch and of a tone live, both sections, and reads and stores the whole memory with nothing to press on the unit. From its own operating system; checked against that running in an emulator, not on a real ${NAME}.`,
  sysex: { manufacturer: [0x41] },
  deviceId: false, identity: false, // the messages carry the MIDI channel; no answer to an identity request
  answer,
  gapAfter: (b, ctx) => {
    if ((b[0] & 0xf0) === 0xc0) return 40;
    const op = M.opOf(b), s = stateOf(ctx);
    if (op === OP.apr) return b[5] === M.LEVEL.tone ? 100 : 30;
    if (op === OP.ipr) return 5;
    if (op === OP.rqf && s.pairs) { if (s.job) { s.job.started = true; watchJob(s, 9000); } return 3800; } // the read, and the second in which it takes nothing after it
    if (op === OP.wsf && !s.sending) { s.open = true; s.pairs = Math.max(0, s.pairs - 1); return s.job ? 1700 + 160 * (lastPage(s.job) + 1) : 1500; }
    return 0;
  },
  awaitOnSend: (b, ctx) => {
    const op = M.opOf(b), s = stateOf(ctx);
    if (op === OP.wsf && s.job) return null; // a store: answered in answer()
    if (op === OP.wsf) s.sending = true;
    if (![OP.wsf, OP.dat, OP.eof].includes(op)) return null;
    const end = (ok) => { if (op === OP.eof || !ok) { s.sending = false; s.pages = s.mem = null; } return ok; };
    if (op === OP.eof) setTimeout(() => { s.sending = false; }, 5000).unref?.();
    return { answer: (r) => [OP.ack, OP.err, OP.rjc].includes(M.opOf(r)), ok: (r) => end(M.opOf(r) === OP.ack), timeout: 3000 };
  },
  unitSetup: [
    { name: 'MIDI Function', value: 'III', required: true, need: 'everything this editor does.', more: 'In I and II the unit takes no SysEx and sends back what it gets.' },
    { name: 'MIDI Input Selector', value: 'MIDI', where: 'On the back', required: true, need: 'everything this editor does.', more: 'Set to Programmer, the unit does not hear MIDI IN.' },
    { name: 'MIDI Channel', value: 'the channel chosen here', where: 'Hold the MIDI Channel button and press Bank 1-8 for 1-8, Number 1-8 for 9-16', required: true, need: 'everything this editor does.', more: 'The display shows SELECT MIDI CH.' },
    { name: 'Protect', value: 'OFF', need: 'storing.' },
    { name: 'Memory Area', value: 'INT', need: 'the internal memory.', more: 'A and B are the two halves of a cartridge.' },
  ],
  recognise: usable, isOwn: M.isOwn, isRequest: (raw) => M.opOf(raw) === OP.rqf,
  describe, libraryItems: itemsOf,
  requests: [memoryRequest],
  fullDump: [{ label: 'Memory', bytes: memoryRequest.bytes, accept: isPage, timeout: 2500, quiet: 1300, seconds: 4 }],
  rewriteOnSend: (raw, ctx) => (usable(raw) ? [Uint8Array.from(raw, (v, i) => (i === 3 ? chOf(ctx) : v))] : null),
  skipOnSend: (raw) => (!M.isOwn(raw) || usable(raw) ? null : isPage(raw) ? 'damaged page' : 'part of a transfer'),
  tidySend: (msgs, ctx) => {
    const pages = msgs.filter(isPage), is = (...ops) => (m) => ops.includes(M.opOf(m));
    if (pages.length) return [...msgs.filter((m) => !is(...Object.values(OP).filter((o) => o >= OP.wsf))(m)), ...upTo(Math.ceil(pages.length / M.PAGES)).flatMap((k) => [M.wsfMsg(chOf(ctx)), ...pages.slice(k * M.PAGES, (k + 1) * M.PAGES), M.eofMsg(chOf(ctx))].map((m) => Uint8Array.from(m)))];
    // several stores are one: read once, written once
    const stores = msgs.filter(is(OP.rqf, OP.wsf));
    if (stores.length > 2) stateOf(ctx).pairs = 1;
    return stores.length > 2 ? [...msgs.filter((m) => !stores.includes(m)), ...stores.slice(0, 2)] : msgs;
  },
  sendQuestion: (msgs) => { const n = 4 * Math.min(M.PAGES, msgs.filter(isPage).length); return n ? `This replaces ${n === M.PLACES ? 'all 64 patches and 64 tones' : `patches and tones 11 to ${number(n - 1)}`} in the memory of the ${NAME}. Its Protect switch must be OFF.` : null; },
  objects: [performance, tone],
  midiNotes: [
    'Program change 1-64 chooses patches 11-88 (MIDI Function III).',
    'Controllers 7 volume, 64 hold; pitch bend; channel pressure as aftertouch. 1 modulation, 5 and 65 do nothing.',
    'In SPL2 the Upper section plays on the MIDI channel, Lower on the next one.',
  ],
  _test: { stateOf, readMemory, hearChosen, itemsOf },
};

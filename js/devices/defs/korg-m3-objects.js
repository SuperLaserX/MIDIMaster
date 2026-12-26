// Korg M3: what it has beside the M50 family's pages (korg-m50-objects.js, T.moreObjects): the user GEs, the GE templates and the formant
// motions, .KGE files, and what a new GE changes in the unit. Records as its own program sends them (72-76, types 06, 07, 0A, 16, 17);
// docs/devices/korg-m3.md.
import { h, svg, downloadBlob } from '../../core/ui/dom.js';
import { categories, list, pad, text, putText } from './korg-m50-params.js';
import { FN } from './korg-m50-midi.js';
import { GE_SIZE, TEMPLATE_SIZE, isSealed, sealed, readKge, writeKge } from './korg-m3-kge.js';
import { PRESET_GES, GE_BANK, GE_BANKS, KARMA_BYTES, userGes, usedGes, geInfo } from './korg-m3-karma.js';

export const FORMANTS = 16, GE_INFO = 0x524;
const SUB = 0x3e, CATEGORY = 0x62, DATA = 0x20, PARAMETERS = 0x8ec; // places in a user GE's record
const LENGTH = 0x1a, FRAMES = 0x1c, BANDS = 16, COLUMNS = 160; // in a formant motion: its bytes, then 16 levels a frame
export const geSlot = (n) => `U-${'ABCDEFGH'[n >> 7]}${pad(n & 127)}`;
/** Whether a user GE's record has a GE. */
export const hasGe = (d) => !(d[DATA] === 0xff && d[DATA + 1] === 0xff) && d.some((v, i) => i >= DATA && v);
const frames = (d) => Math.min(Math.floor((d.length - FRAMES) / BANDS), Math.floor(((d[LENGTH] << 8) | d[LENGTH + 1]) / BANDS));
/** A formant motion's levels: a column a moment, the bands from low to high. */
function motion({ data }) {
  const n = frames(data), cols = Math.min(COLUMNS, n), step = n / Math.max(1, cols);
  if (!n) return h('p.muted', 'No motion recorded.');
  const cells = list(cols, (c) => list(BANDS, (b) => { let v = 0; for (let f = Math.floor(c * step); f < Math.max(Math.floor(c * step) + 1, Math.floor((c + 1) * step)); f++) v = Math.max(v, data[FRAMES + BANDS * f + b]); return v ? svg('rect', { x: c, y: BANDS - 1 - b, width: 1.02, height: 1.02, fill: 'currentColor', opacity: (0.08 + 0.92 * Math.min(1, v / 255)).toFixed(2) }) : null; })).flat();
  return svg('svg', { viewBox: `0 0 ${cols} ${BANDS}`, preserveAspectRatio: 'none', width: '100%', height: 160, role: 'img', 'aria-label': `Formant motion: ${n} moments of 16 bands` }, ...cells);
}

const u32 = (d, o) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
/** The RADIAS board keeps as many bytes as the length says; the OS does not check the length. */
export const motionFits = (d) => u32(d, LENGTH - 2) <= d.length - FRAMES;
export const motionKept = (d) => (motionFits(d) ? Uint8Array.from(d).fill(0, FRAMES + u32(d, LENGTH - 2)) : d);

/** The kinds of memory for T.moreKinds. */
export const M3_KINDS = {
  ge: { title: 'User GEs', word: 'User GE', count: GE_BANK, keeps: (b) => `all user GEs of bank U-${'ABCDEFGH'[b]}` }, geTemplate: { title: 'GE templates', word: 'GE template', count: 1 },
  formant: { title: 'Formant motions', word: 'Formant motion', count: FORMANTS, keeps: () => 'all formant motions' },
};

/** What T.moreObjects gives korg-m50-objects.js. o: its own functions. */
export function m3Objects({ T, M, talk, live, slots, itemSlots, target, readTarget, init, params, nameField, whole, keep }) {
  init.ge = () => new Uint8Array(GE_SIZE); init.geTemplate = () => new Uint8Array(TEMPLATE_SIZE);
  init.formant = () => putText(new Uint8Array(T.size.formant), 0, 'InitFormant', 24);

  // ---------------------------------------------------------------- user GEs
  const learnGe = (n, info) => userGes.set(PRESET_GES + n, info), fresh = () => { userGes.stamp = (userGes.stamp ?? 0) + 1; };
  /** The names, categories and parameters of a bank of user GEs: one message (72 17). */
  const readInfos = talk.serial(async (api, bank) => {
    const m = await talk.ask(api, M.frame(api.ctx, FN.request, 0x17, bank, 0, 0), (x) => x.fn === FN.data && x.kind === 'geInfo' && x.all && x.code === bank && x.data.length >= GE_BANK * GE_INFO, GE_BANK * GE_INFO);
    const infos = list(GE_BANK, (n) => geInfo(m.data.subarray(n * GE_INFO, (n + 1) * GE_INFO)));
    infos.forEach((x, n) => learnGe(bank * GE_BANK + n, x)); fresh();
    return infos;
  });
  const readInfo = talk.serial(async (api, n) => {
    const m = await talk.ask(api, M.frame(api.ctx, FN.request, 0x16, n >> 7, 0, n & 127), (x) => x.fn === FN.data && x.kind === 'geInfo' && !x.all && x.bank === n >> 7 && x.n === (n & 127) && x.data.length >= GE_INFO, GE_INFO);
    learnGe(n, geInfo(m.data)); fresh();
  });
  /** A sound came from the unit: the names of the parameters of the user GEs in it. */
  async function afterRead(api, kind, d) {
    if (kind !== 'program' && kind !== 'combi' && kind !== 'song') return;
    for (const n of usedGes(kind, d)) if (!userGes.has(n)) await readInfo(api, n - PRESET_GES).catch(() => null);
  }
  /** After a new GE: the unit has set its parameters; they come from there. */
  const rereads = new Map();
  function reread(api, kind, p) {
    if (!api || !p.reread) return;
    clearTimeout(rereads.get(kind));
    rereads.set(kind, setTimeout(async () => {
      try {
        const got = await talk.readEdit(api, kind), now = api.g.objectData?.[kind];
        if (!now) return;
        const d = Uint8Array.from(now), end = kind === 'program' ? 0x988 + 0x318 : KARMA_BYTES[1];
        if (got[p.geAt] !== d[p.geAt] || got[p.geAt + 1] !== d[p.geAt + 1]) return; // another one was chosen meanwhile
        await afterRead(api, kind, got);
        d.set(got.subarray(KARMA_BYTES[0], end), KARMA_BYTES[0]);
        keep(kind, d); api.g.setObjectData(kind, d);
      } catch (err) { api.toast?.(`The GE's parameters were not read: ${err.message}`, 'warn', 6000); }
    }, 400));
  }
  const numbered = (n, names = []) => list(n, (i) => [i, `${pad(i, 2)} ${names[i]?.trim() ?? ''}`.trim()]);
  const signed = (d, at) => ((d[at] << 24) >> 16) | d[at + 1];
  params.ge = [
    { key: 'gecat', label: 'Category', section: 'GE', group: 'User GE', offset: CATEGORY, min: 0, max: 17, options: numbered(18), dynamic: (_d, ctx) => ({ options: numbered(18, categories(T, ctx, 'ge')) }), relayout: true, whole: true },
    { key: 'gesub', label: 'Sub Category', section: 'GE', group: 'User GE', offset: SUB, min: 0, max: 7, options: numbered(8), dynamic: (d, ctx) => ({ options: numbered(8, categories(T, ctx, 'ge', d[CATEGORY])) }), whole: true },
    { key: 'gehas', label: 'Content', section: 'GE', group: 'User GE', offset: DATA, min: 0, max: 1, options: [[0, 'Empty'], [1, 'GE']], readOnly: true, generator: false, get: (d) => (hasGe(d) ? 1 : 0), set: () => {} },
  ];
  const parameters = ({ data }) => {
    if (!hasGe(data)) return h('p.muted', 'This place is empty.');
    const info = userGes.get(PRESET_GES + talk.unit.ge);
    return h('table.small', h('tr', ...['', 'Parameter', 'Lowest', 'Highest'].map((x) => h('th', x))), ...list(32, (i) => h('tr', h('td', String(i + 1)), h('td', info?.params[i]?.name || '---'), h('td', String(signed(data, PARAMETERS + 8 * i + 4))), h('td', String(signed(data, PARAMETERS + 8 * i + 6))))));
  };
  const geBanks = list(GE_BANKS, (b) => [b, `Bank U-${'ABCDEFGH'[b]}`]);
  const kgeName = `${T.name} KGE`;
  /** Reads user GEs and templates. */
  async function readAll(api, banks, withTemplates) {
    const ges = new Map(), templates = new Map(), many = banks.length * GE_BANK;
    try {
      for (const [i, b] of banks.entries()) { const items = []; for (let n = 0; n < GE_BANK; n++) { api.g.setBusy?.(1, `Reading user GEs: ${i * GE_BANK + n + 1} of ${many}`); items.push(await talk.readItem(api, 'ge', b, n)); } ges.set(b, items); }
      if (withTemplates) for (let n = 0; n < GE_BANKS / 2; n++) { api.g.setBusy?.(1, `Reading GE templates: ${n + 1} of 4`); templates.set(n, await talk.readItem(api, 'geTemplate', n, 0)); }
    } finally { api.g.setBusy?.(0); }
    return { ges, templates };
  }
  const ge = {
    ...live('ge', {
      page: 'User GEs', icon: '✳', label: 'User GE', sections: [{ key: 'GE', label: 'GE' }], fetch: async (api) => { const d = await readTarget('ge')(api); if (!userGes.has(PRESET_GES + talk.unit.ge)) await readInfo(api, talk.unit.ge).catch(() => null); return d; },
      target: target('ge', 'User GE', 'The user GE this page shows', GE_BANK * GE_BANKS, () => list(GE_BANK * GE_BANKS, (n) => [n, `${geSlot(n)} ${userGes.get(PRESET_GES + n)?.name ?? ''}`.trim()])),
      nameField: nameField('ge', 0, 'Name', { length: 32, get: (d) => text(d, 0, 32), set: (d, s) => putText(Uint8Array.from(d), 0, s, 32) }), note: 'KARMA\'s phrase generators. The phrases themselves are made in the KARMA software: this page names, copies, saves and stores them.',
      groupInfo: { 'Real-time parameters': { wide: true, note: 'What the GE gives to KARMA\'s sliders and switches.', draw: parameters } },
      sendAll: { memory: true, label: 'Send', title: 'The whole GE into the unit\'s memory, until power off', build: whole('ge') }, toSyx: (d, ctx) => M.data(ctx, 'ge', talk.unit.ge >> 7, talk.unit.ge & 127, d), mainlib: false,
      actions: [{ label: 'Save KGE...', title: 'Read user GEs and the GE templates and save them as the unit\'s .KGE file', needs: 'reply', run: async (api) => {
        const f = await api.form('Save KGE', [{ key: 'what', label: 'What', type: 'select', value: 'all', options: [{ value: 'all', label: 'All user GEs and templates' }, ...geBanks.map(([b, l]) => ({ value: String(b), label: `User GEs, ${l}` })), { value: 'templates', label: 'GE templates' }] }], 'Read and save');
        if (f) downloadBlob(writeKge(await readAll(api, f.what === 'all' ? geBanks.map(([b]) => b) : f.what === 'templates' ? [] : [Number(f.what)], f.what === 'all' || f.what === 'templates')), `${T.name}.KGE`);
      } }],
      slots: { ...itemSlots('ge', 'User GEs'), banks: geBanks, autoNames: undefined, scanBank: async (api, b, onName) => { (await readInfos(api, b)).forEach((x, n) => onName(n, x.name)); }, fetchName: async (api, b, i) => { await readInfo(api, b * GE_BANK + i); return userGes.get(PRESET_GES + b * GE_BANK + i).name; } },
    }),
    fromCommon: undefined, toCommon: undefined,
  };
  // the card of the parameters is drawn: one value holds its place
  params.ge.push({ key: 'geparams', label: 'In use', section: 'GE', group: 'Real-time parameters', offset: PARAMETERS, min: 0, max: 32, readOnly: true, generator: false, get: (d) => (hasGe(d) ? list(32, (i) => PARAMETERS + 8 * i + 4).filter((at) => signed(d, at) !== signed(d, at + 2)).length : 0), set: () => {}, format: (v) => `${v} of 32` });

  // ---------------------------------------------------------------- formant motions
  params.formant = [{ key: 'fmlen', label: 'Length', section: 'Motion', group: 'Motion', offset: LENGTH, size: 2, min: 0, max: Math.floor((T.size.formant - FRAMES) / BANDS), readOnly: true, generator: false, get: frames, set: () => {}, format: (v) => `${v} moments` }];
  const formant = {
    ...live('formant', {
      page: 'Formant motions', icon: '≋', label: 'Formant motion', sections: [{ key: 'Motion', label: 'Motion' }], fetch: readTarget('formant'),
      target: target('formant', 'Motion', 'The formant motion this page shows', FORMANTS, (ctx) => list(FORMANTS, (n) => [n, `${pad(n, 2)} ${ctx?.names?.formant?.get?.(`0:${n}`) ?? ''}`.trim()])),
      nameField: nameField('formant', 0, 'Name'), note: 'Recorded on the unit for the vocoder of RADIAS programs. This needs the EXB-RADIAS board.',
      groupInfo: { Motion: { wide: true, note: 'Time from left to right, the 16 bands from low to high.', draw: motion } },
      sendAll: { memory: true, label: 'Send', title: 'Store the whole motion in the unit', build: whole('formant') }, toSyx: (d, ctx) => [M.data(ctx, 'formant', 0, talk.unit.formant, d), M.keep(ctx, 'formant', 0, talk.unit.formant)], mainlib: false,
      slots: { ...itemSlots('formant', 'Formant motions'), autoNames: undefined, scanBank: undefined }, // (no message has all of them)
    }),
    fromCommon: undefined, toCommon: undefined,
  };

  // ---------------------------------------------------------------- .KGE files
  const itemsOf = (b) => { const k = readKge(b instanceof Uint8Array ? b : new Uint8Array(b)); return k && [...[...k.ges].flatMap(([bank, d]) => d.map((data, n) => ({ kind: 'ge', bank, n, data }))), ...[...k.templates].map(([bank, data]) => ({ kind: 'geTemplate', bank, n: 0, data }))]; };
  const tryItems = (b) => { try { return itemsOf(b); } catch { return null; } };
  const fileItems = (api, e) => { try { const items = itemsOf(e.bytes); if (!items) api.toast(`Not a ${T.name} KGE file.`, 'warn'); return items; } catch (err) { api.toast(err.message, 'warn', 6000); return null; } };
  const kge = (storeSet) => ({
    kind: `${T.id}-kge`, label: kgeName, accept: '.kge,.KGE', ext: '.kge',
    identify: (b, name) => { const items = tryItems(b); if (!items) return null; const n = items.filter((x) => x.kind === 'ge' && hasGe(x.data)).length, t = items.filter((x) => x.kind === 'geTemplate').length; return { name: String(name || '').replace(/\.[^.]*$/, '') || 'KGE', notes: `${kgeName}: ${[n && `${n} user GEs`, t && `${t} GE templates`].filter(Boolean).join(', ') || 'empty'}` }; },
    actions: [
      { label: 'Open...', title: 'One of its GEs into the User GEs page', run: async (api, e) => {
        const items = fileItems(api, e)?.filter((x) => x.kind === 'ge' && hasGe(x.data));
        if (!items) return;
        if (!items.length) { api.toast('The file has no user GEs.', 'warn'); return; }
        const f = await api.form(`Open from ${e.name}`, [{ key: 'i', label: 'GE', type: 'select', value: '0', options: items.map((x, i) => ({ value: String(i), label: `${geSlot(x.bank * GE_BANK + x.n)} ${text(x.data, 0, 32)}` })) }], 'Open');
        if (!f) return;
        api.g.setObjectData('ge', Uint8Array.from(items[Number(f.i)].data)); api.toast(`${text(items[Number(f.i)].data, 0, 32)} is in the editor. Nothing was sent.`, 'info', 6000); api.g.nav?.('ge');
      } },
      { label: `Store in the ${T.name}...`, title: 'A bank of it, in place of the unit\'s', needs: 'reply', run: async (api, e) => {
        const items = fileItems(api, e);
        if (!items) return;
        const parts = [...Map.groupBy(items, (x) => `${x.kind}:${x.bank}`).values()], word = (p) => (p[0].kind === 'ge' ? `User GEs, bank U-${'ABCDEFGH'[p[0].bank]}` : `GE template ${p[0].bank + 1}`);
        const f = await api.form(`Store from ${e.name}`, [{ key: 'what', label: 'What', type: 'select', value: '0', options: parts.map((p, i) => ({ value: String(i), label: word(p) })) }], 'Next');
        if (!f) return;
        await storeSet(api, parts[Number(f.what)], word(parts[Number(f.what)])); userGes.clear(); fresh();
      } },
    ],
  });

  return {
    objects: [ge, formant], afterRead, reread, kge,
    /** Steps of the complete dump: [label, group, request, kind, bytes, optional]. */
    dump: [
      ...list(FORMANTS, (n) => [`Formant motion ${pad(n, 2)}`, 'Formant motions', (ctx) => M.request(ctx, 'formant', 0, n), 'formant', T.size.formant, null]),
      ...list(GE_BANK * GE_BANKS, (n) => [`User GE ${geSlot(n)}`, `User GEs U-${'ABCDEFGH'[n >> 7]}`, (ctx) => M.request(ctx, 'ge', n >> 7, n & 127), 'ge', GE_SIZE, 'User GEs']),
      ...list(GE_BANKS / 2, (n) => [`GE template ${n + 1}`, 'GE templates', (ctx) => M.request(ctx, 'geTemplate', n, 0), 'geTemplate', TEMPLATE_SIZE, 'User GEs']),
    ],
    test: { readAll, readInfos, readInfo, itemsOf },
  };
}

/** The demo unit's user GEs, templates and formant motions. */
export function demoRequest(m, raw, { st, M, ctx, answer }) {
  const own = more(st), [kind, bank, n] = [m.kind, raw[8], (raw[9] << 7) | raw[10]];
  if (kind === 'geInfo') {
    const infos = m.all ? list(GE_BANK, (i) => demoInfo(own, bank * GE_BANK + i)) : [demoInfo(own, bank * GE_BANK + n)];
    if (bank >= GE_BANKS || (!m.all && n >= GE_BANK)) return answer(3);
    return m.all ? [M.bankData(ctx, m.type, bank, Uint8Array.from(infos.flatMap((x) => [...x])))] : [M.data(ctx, 'geInfo', bank, n, infos[0])];
  }
  const d = own.item(kind, bank, n);
  return d === undefined ? null : d ? [M.data(ctx, kind, bank, n, d)] : answer(3);
}
export function demoData(m, raw, { st, answer }) {
  if (!['ge', 'geTemplate', 'formant'].includes(m.kind)) return null;
  const n = (raw[9] << 7) | raw[10], own = more(st), bank = m.kind === 'formant' ? 0 : raw[8], was = own.item(m.kind, bank, n); // (a write of a motion goes without its bank)
  if (!was) return answer(3);
  if (st.protect & (m.kind === 'formant' ? 1 : 0x20)) return answer(2);
  if (m.kind !== 'formant' && !own.sealed(m.data)) return answer(1);
  if (m.kind === 'formant') own.waiting.set(n, motionKept(m.data)); else own.set(m.kind, bank, n, m.data);
  return answer(0);
}
export function demoKeep(m, st) { if (m.kind !== 'formant') return; const own = more(st); for (const [n, d] of own.waiting) own.set('formant', 0, n, d); own.waiting.clear(); }
function demoInfo(own, n) { const d = own.item('ge', n >> 7, n & 127) ?? new Uint8Array(GE_SIZE), out = new Uint8Array(GE_INFO); out.set(d.subarray(0, 32)); out[0x20] = d[CATEGORY]; out[0x21] = d[SUB]; list(32, (i) => { const at = 0x24 + 0x28 * i; if (hasGe(d)) putText(out, at, `Demo: Parameter ${i + 1}`, 36); out.set(d.subarray(PARAMETERS + 8 * i + 4, PARAMETERS + 8 * i + 8), at + 0x24); }); return out; }
/** The memory of the demo unit for these: made when first asked. */
function more(st) {
  return (st.m3 ??= (() => {
    const had = new Map(), word = ['Demo Riff', 'Demo Bass', 'Demo Arp', 'Demo Drums'];
    const make = {
      ge: (b, n) => { const d = putText(new Uint8Array(GE_SIZE), 0, '', 0); if (n < 4) { putText(d, 0, `${word[n]} ${b + 1}`, 32); d[CATEGORY] = n; d[DATA + 3] = 1; for (let i = 0; i < 32; i++) d[PARAMETERS + 8 * i + 7] = 10 + i; } else { d[DATA] = d[DATA + 1] = 255; } return sealed(d); },
      geTemplate: (b) => { const d = new Uint8Array(TEMPLATE_SIZE); d[0] = b; return sealed(d); },
      formant: (_b, n) => { const d = putText(new Uint8Array(0x3000), 0, `Demo Motion ${n + 1}`), f = 60 + 20 * n; d[LENGTH] = (f * BANDS) >> 8; d[LENGTH + 1] = (f * BANDS) & 255; for (let i = 0; i < f; i++) for (let k = 0; k < BANDS; k++) d[FRAMES + BANDS * i + k] = Math.max(0, Math.round(255 - 60 * Math.abs(k - 8 - 6 * Math.sin((i + n) / 9)))); return d; },
    }, there = { ge: (b, n) => b < GE_BANKS && n < GE_BANK, geTemplate: (b) => b < 4, formant: (b, n) => !b && n < FORMANTS };
    return {
      sealed: isSealed, waiting: new Map(), // the motions that came: they go into the memory with "keep"
      /** undefined: a kind that is not kept here; null: no such place. */
      item(kind, b, n) { if (!make[kind]) return undefined; if (!there[kind](b, n)) return null; if (kind === 'geTemplate') n = 0; const k = `${kind}:${b}:${n}`; if (!had.has(k)) had.set(k, make[kind](b, n)); return had.get(k); },
      set(kind, b, n, d) { had.set(`${kind}:${b}:${kind === 'geTemplate' ? 0 : n}`, Uint8Array.from(d)); },
    };
  })());
}

// Roland R-8M (OS 1.04): Total Percussion Sound Module. From the unit's own operating system, run in an emulator
// (tools/roland/r8/machine.mjs, tests/roland-r8m-emu.test.js); docs/devices/roland-r8.md.
//
// - The unit plays the patch and the Feel patch of its temporary areas. Every value there has its own address: a
//   change sends that value only. The memory (Patches I-01 to I-32, Feel patches I-01 to I-16) is read and written
//   through the bulk areas; the unit stores there only with Mem Protect at OFF, and says nothing when it does not.
// - It takes SysEx only with SysEx at ON. The device ID is Control Ch less 1: when nothing answers, the editor asks
//   with the other 15.
// - Two faults of OS 1.04 at the individual addresses: a name does not take the characters $ % L N P, and a Feel offset
//   from -1 to -28 is refused. The bulk area takes both, so the name and the offsets go there.
// - After a message into the memory the unit needs 20 ms before the next (with 10 ms its display shows "MIDI Buffer
//   Full" and data is lost): the editor waits 60 ms. The unit itself pauses 50 ms. The temporary areas need none.
import * as D from './roland-r8m-data.js';
import { programList } from '../generic/program-list.js';
import { gmNoteOf } from '../generic/groove/model.js';
import { kindWord } from './roland-r8-data.js';
import { patchTranslators, feelTranslators } from './roland-r8m-translate.js';

const { upTo, NAME } = D;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const two = (v) => String(v).padStart(2, '0');
const GAP = 30; // ms after an answer before the next request (the unit needs none)
const devOf = (ctx) => (ctx?.deviceId ?? 15) & 15;
const SILENT = `The ${NAME} does not answer. Set SysEx to ON (EDIT, SETUP, MIDI).`;
const PROTECT = 'Mem Protect must be OFF on the unit (EDIT, SETUP, PROTECT).';
const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const WHAT = { patch: 'patch', feel: 'Feel patch' };
const slotCode = (i) => `I-${two(i + 1)}`;

// ------------------------------------------------------------------ reading
const states = new WeakMap();
const stateOf = (x) => { const k = x?.loadedKeys ?? x?.loaded ?? x ?? states; if (!states.has(k)) states.set(k, { found: false, last: 0 }); return states.get(k); };
const has = (ctx, k) => !!(ctx?.data?.[k] && ctx.loaded?.has(k));
const keep = (ctx, k, d) => { if (!ctx?.data) return; ctx.data[k] = d; ctx.loaded?.add?.(k); };

/** One request; parsed answers go to take(x) (true: it belongs) until whole(). */
async function ask(api, bytes, take, whole, { timeout = 1500, quiet = 400 } = {}) {
  const { g } = api, s = stateOf(g);
  const wait = s.last + GAP - Date.now();
  if (wait > 0) await sleep(wait);
  try {
    await g.client.request(Uint8Array.from(bytes), { collect: (_m, raw) => { const x = D.parse(raw); return !!x && !!take(x); }, complete: whole, quiet, resolveOnQuiet: true, timeout });
  } catch (err) {
    if (!/^No reply/.test(err?.message ?? '')) throw err; // nothing came: the caller sees what it has
  } finally { s.last = Date.now(); }
}
/** Finds the device ID: the unit answers on its Control Ch only. */
async function find(api) {
  const { g } = api, s = stateOf(g), first = devOf(g.ctx);
  if (s.found) return;
  for (const dev of [first, ...upTo(16).filter((c) => c !== first)]) {
    let have = 0;
    await ask(api, D.rq1(dev, [0, 0, 0], 8), (x) => { if (x.lin !== 0) return false; have += x.data.length; return true; }, () => have >= 8, { timeout: dev === first ? 700 : 250, quiet: 150 });
    if (!have) continue;
    if (dev !== first) { g.deviceId = dev; api.toast?.(`The ${NAME} has Control Ch ${dev + 1}: device ID ${dev} set.`, 'good', 5000); }
    s.found = true;
    return;
  }
  throw new Error(SILENT);
}
const silent = (g) => { stateOf(g).found = false; return new Error(SILENT); };
/** Nibbles of a bulk area: 'patchTemp', 'feelTemp', 'setup', or 'patch' / 'feel' number n of the memory. */
async function readNibbles(api, kind, n = 0, from = 0, count = D.NIB[D.areaKey(kind)] - from) {
  await find(api);
  const out = new Uint8Array(count);
  let have = 0;
  const take = (x) => { const a = D.areaOf(x.lin); if (!a || a.kind !== kind || a.n !== n || a.off < from || a.off >= from + count) return false; const part = x.data.slice(0, from + count - a.off); out.set(part, a.off - from); have += part.length; return true; };
  await ask(api, D.rq1(devOf(api.g.ctx), D.size3(D.linear(D.areaAddr(kind, n)) + from), count), take, () => have >= count, { timeout: 2500 });
  if (!have) throw silent(api.g);
  if (have < count) throw new Error('Part of the data did not arrive. Read it again.');
  return out;
}
/** What plays now (the temporary area), or the Setup. */
async function readObject(api, k) {
  const d = D.unpack[k](await readNibbles(api, k === 'setup' ? 'setup' : `${k}Temp`));
  keep(api.g.ctx, k, d);
  return d;
}
const readSlot = async (api, k, i) => D.unpack[k](await readNibbles(api, k, i));

// ------------------------------------------------------------------ the pages
const toTemp = (k) => (d, ctx) => D.bulkMessages(devOf(ctx), `${k}Temp`, 0, D.pack[k](D.clean(k, d)));
const slotsOf = (k, count) => ({
  label: k === 'patch' ? 'Patches' : 'Feel patches', banks: [['I', 'Internal']], count, slotLabel: (_b, i) => slotCode(i), writable: () => true,
  fetch: (api, _b, i) => readSlot(api, k, i),
  ...(k === 'patch' ? { name: (d) => D.getName(d), fetchName: async (api, _b, i) => D.nameFromNibbles(await readNibbles(api, 'patch', i, 0, 16)) } : { scannable: () => false }),
  store: (_b, i, ctx, data) => D.bulkMessages(devOf(ctx), k, i, D.pack[k](D.clean(k, data))),
  // the unit does not say when Mem Protect kept it from storing: the place is read again
  stored: async (api, _b, i, data) => sameBytes(await readNibbles(api, k, i), D.pack[k](D.clean(k, data))),
  // the unit plays its temporary area: the stored one is copied there
  play: async (api, _b, i) => { const d = await readSlot(api, k, i); api.send(toTemp(k)(d, api.g.ctx)); },
  storeQuestion: (_b, i, ctx) => `Store this ${WHAT[k]} into ${slotCode(i)}? This replaces what is there. ${has(ctx, 'setup') && !ctx.data.setup[D.SU.info + 2] ? '' : PROTECT}`.trim(),
});
const io = (k) => ({
  size: D.SIZE[k], init: () => D.init(k),
  fetch: (api) => readObject(api, k),
  receive: (raw, d) => D.apply(k, D.parse(raw), d),
  fromSyx: (msgs) => libraryItems(msgs).find((x) => x.object === k)?.data ?? null,
});

const patchParams = D.paramsOf('patch'), byKey = new Map(patchParams.map((p) => [p.key, p]));
const column = (key, more = {}) => { const p = byKey.get(`n${D.FIRST_NOTE}.${key}`); return { key, label: p.label, help: p.help, ...more }; };
// with Layer at ON the unit shows notes 29 to 60 and 77 to 108 as the two layers of 29 to 60
const layerOf = (d, n) => (/^LAYER(\d+).*(-\d)$/.exec(D.notePage(d[D.P.basic + 3] & 1, n)) ?? []).slice(1).join('').replace(/^(\d+)/, 'LAYER$1');
const usedNotes = (d) => upTo(D.NOTES).map((i) => D.FIRST_NOTE + i).filter((n) => d[D.noteAt(n)] > 0);
const patch = {
  key: 'patch', page: 'Patch', icon: '\u25c6', label: 'Patch', ...io('patch'), params: patchParams, cols: 3,
  sections: D.SECTIONS.patch, name: (d) => D.getName(d),
  // the individual address refuses $ % L N P in a name (OS 1.04): the name goes by the bulk area
  nameField: { label: 'Name', length: D.NAME_LEN, chars: D.NAME_CHARS, help: D.NAME_HELP, get: (d) => D.getName(d), set: (d, t) => D.setName(d, t), send: (d, ctx) => D.bulkMessages(devOf(ctx), 'patchTemp', 0, D.nameNibbles(d)) },
  note: 'The patch the unit plays now. The unit keeps a change until another patch is selected. Use Store to keep it in the memory.',
  sendParam: (p, _v, d, ctx) => D.paramMessage('patch', devOf(ctx), p, d),
  toSyx: toTemp('patch'),
  sendAll: { label: 'Send', title: `Send the patch to the ${NAME}: it plays, and it is not stored`, memory: false, build: toTemp('patch') },
  slots: slotsOf('patch', D.PATCHES),
  kit: {
    label: 'Notes', section: 'notes',
    maps: (d) => [{ key: 'inst', label: 'INST', title: 'The instrument of each note of the INST section', kit: { label: D.getName(d), notes: usedNotes(d).map((n) => ({ note: n, label: [layerOf(d, n), D.instLabel(d[D.noteAt(n)], d[D.noteAt(n) + 1])].filter(Boolean).join(' '), title: D.notePage(d[D.P.basic + 3] & 1, n) })) } }],
    columns: [column('media'), column('inst'), column('pitch'), column('decay1'), column('decay2'), column('nuance'), column('out'), column('level', { dims: true }), column('asgn'), column('curve'), column('noteOff')],
    param: (_map, col, note) => byKey.get(`n${note}.${col}`) ?? null,
    channel: (_map, g) => (g?.loadedKeys?.has?.('patch') ? g.objectData.patch[D.P.basic] & 15 : null),
    playTitle: `Play a note on the ${NAME} when its name is clicked (on the Receive Ch of the INST section)`,
    note: 'Notes 21 to 108 each play an instrument. To give a note an instrument, tick Show all notes and set its Media. With Layer at ON, notes 77 to 108 are the second layer of notes 29 to 60.',
  },
  multi: {
    page: 'MIDI channels', label: 'Sections', count: 5, section: (i) => (i ? `pfm${i}` : 'common'), partLabel: (i) => (i ? `PFM${i}` : 'INST'),
    columns: [{ label: 'Channel', params: ['Receive Ch'], role: 'channel' }, { label: 'Volume', params: ['Volume'] }, { label: 'Bend', params: ['Bend Range'] }],
    note: 'The INST section plays each note with its own instrument. A PFM section plays one instrument over the keyboard.',
  },
  ...patchTranslators,
};

const feelParams = D.paramsOf('feel');
const feel = {
  key: 'feel', page: 'Feel', icon: '\u223f', label: 'Feel patch', ...io('feel'), params: feelParams, cols: 3,
  sections: D.SECTIONS.feel, sectionLabel: 'Instrument',
  groupInfo: {
    [D.FG.groove]: { wide: true, note: 'With Regular at GROOVE: what each step adds to Ctrl Prm. Type is the number of steps. Step is the length of a step.', steps: { lanes: { Ofs: 'Ofs' }, end: 'Type' } },
    [D.FG.velocity]: { note: 'With Regular at VELOCITY: a note above Refer Velo raises Ctrl Prm, a note below lowers it.' },
  },
  note: 'The Feel patch the unit plays now: it changes up to 8 instruments while they play. Use Store to keep it in the memory.',
  // an offset from -1 to -28 is refused at its individual address (OS 1.04): the offsets go by the bulk area
  sendParam: (p, _v, d, ctx) => (p.bulk ? (([from, nib]) => D.bulkMessages(devOf(ctx), 'feelTemp', 0, nib, from))(D.feelOffsetNibbles(d, ...p.bulk)) : D.paramMessage('feel', devOf(ctx), p, d)),
  toSyx: toTemp('feel'),
  sendAll: { label: 'Send', title: `Send the Feel patch to the ${NAME}: it plays, and it is not stored`, memory: false, build: toTemp('feel') },
  slots: slotsOf('feel', D.FEELS),
  ...feelTranslators,
};

const PATCH_PICK = programList({ object: 'patch', count: 65, label: D.patchCode, slot: (v) => (v < D.PATCHES ? ['I', v] : null) });
const FEEL_PICK = upTo(34).map((v) => [v, D.feelCode(v)]);
const setupParams = D.paramsOf('setup').map((p) => (p.pick === 'patch' ? { ...p, ...PATCH_PICK, help: 'The patch the program change selects. C: a RAM card. ----: the patch stays.' } : p.pick === 'feel' ? { ...p, options: FEEL_PICK, help: 'The Feel patch the program change selects. ----: it stays.' } : p));
const SETUP_OWN = D.SU.info; // the values with addresses
const setupMessages = (d, ctx) => { const c = D.clean('setup', d); return D.blocksOf('setup').map((b) => D.dt1(devOf(ctx), [b.a[0], b.a[1], 0], Array.from(c.subarray(b.at, b.at + b.size)))); };
const setup = {
  key: 'setup', page: 'Setup', icon: '\u2699', label: 'Setup', ...io('setup'), params: setupParams, cols: 4, mainlib: false, namesFrom: ['patch'],
  sections: D.SECTIONS.setup,
  groupInfo: { 'On the unit': { note: 'Read only: set them on the unit (EDIT, SETUP).' } },
  note: 'What a program change on the Control Ch selects, and which messages the unit takes. The unit keeps each change at once.',
  sendParam: (p, _v, d, ctx) => (p.offset < SETUP_OWN ? D.paramMessage('setup', devOf(ctx), p, d) : []),
  toSyx: setupMessages,
  sendAll: { label: 'Send', title: `Replace the Setup of the ${NAME}`, memory: true, build: setupMessages },
};
const OBJECTS = [patch, feel, setup];

// ------------------------------------------------------------------ messages: what they are
const AREA_LABEL = { patchTemp: 'Patch (temporary area)', feelTemp: 'Feel patch (temporary area)', patch: 'Patch', feel: 'Feel patch', setup: 'Setup' };
const areaLabel = (a) => (a.kind === 'patch' || a.kind === 'feel' ? `${AREA_LABEL[a.kind]} ${slotCode(a.n)}` : AREA_LABEL[a.kind]);
/** The bulk areas a list of messages fills: 'kind:n' -> { kind, n, nib, whole, idx }. */
function areasIn(msgs) {
  const areas = new Map();
  msgs.forEach((q, i) => {
    const x = D.parse(q), a = x && D.areaOf(x.lin);
    if (!a) return;
    const k = `${a.kind}:${a.n}`, size = D.NIB[D.areaKey(a.kind)];
    if (!areas.has(k)) areas.set(k, { kind: a.kind, n: a.n, nib: new Uint8Array(size), have: new Uint8Array(size), idx: [] });
    const e = areas.get(k), part = x.data.slice(0, size - a.off);
    e.nib.set(part, a.off); e.have.fill(1, a.off, a.off + part.length); e.idx.push(i);
  });
  for (const e of areas.values()) e.whole = e.have.every(Boolean);
  return areas;
}
function libraryItems(msgs) {
  const used = new Set(), out = [];
  for (const [key, e] of areasIn(msgs)) {
    if (!e.whole) continue;
    const k = D.areaKey(e.kind), data = D.unpack[k](e.nib), name = k === 'patch' ? D.getName(data) : '';
    e.idx.forEach((i) => used.add(i));
    out.push({ key, label: [areaLabel(e), name].filter(Boolean).join(' '), object: k, name, data, msgs: e.idx.map((i) => msgs[i]) });
  }
  // values sent at their individual addresses: an object when all of it is there
  for (const k of D.KEYS) {
    const size = k === 'setup' ? SETUP_OWN : D.SIZE[k], d = D.init(k), have = new Uint8Array(size), idx = [];
    msgs.forEach((q, i) => { const x = D.parse(q), pl = x && D.placeOf(x.addr); if (pl?.key !== k) return; const part = x.data.slice(0, pl.left); d.set(part, pl.at); have.fill(1, pl.at, pl.at + part.length); idx.push(i); });
    if (!idx.length || !have.every(Boolean)) continue;
    idx.forEach((i) => used.add(i));
    const o = OBJECTS.find((x) => x.key === k), name = k === 'patch' ? D.getName(d) : '';
    out.push({ key: `${k}:values`, label: [o.label, name].filter(Boolean).join(' '), object: k, name, data: D.clean(k, d), msgs: idx.map((i) => msgs[i]) });
  }
  const rest = msgs.filter((_, i) => !used.has(i));
  if (rest.length) out.push({ key: 'other', label: 'Other messages', object: null, name: '', msgs: rest });
  return out;
}
function describe(raw) {
  if (!D.isOwn(raw)) return null;
  const dev = ` (device ${raw[2]})`, addr = Array.from(raw.slice(5, 8)), a = D.areaOf(D.linear(addr)), pl = D.placeOf(addr);
  const what = a ? areaLabel(a) : pl ? OBJECTS.find((o) => o.key === pl.key).label : 'data';
  if (raw[4] === 0x11) return `${NAME} request: ${what}${dev}`;
  const x = D.parse(raw);
  if (!x) return `${NAME} message${dev}`;
  if (pl) {
    const p = OBJECTS.find((o) => o.key === pl.key).params.find((q) => q.offset === pl.at && q.len === x.data.length && !q.readOnly);
    if (p) return `${NAME} ${p.group} ${p.label}${dev}`;
  }
  return `${NAME} ${what}, ${x.data.length} values${dev}`;
}
const usable = (raw) => { const x = D.parse(raw); return !!x && !!(D.areaOf(x.lin) || D.placeOf(x.addr)); };

// ------------------------------------------------------------------ complete dump: one request a bank
const whole = new WeakMap(); // a dump step's answers -> the nibbles so far
const step = (label, entry, seconds, kind, count) => {
  const size = D.NIB[D.areaKey(kind)] * count;
  return {
    label, entry, seconds, gap: 150, timeout: 2500, quiet: 800,
    bytes: (ctx) => D.bulkRequest(devOf(ctx), kind, 0, count),
    accept: (raw) => { const x = D.parse(raw); return !!x && D.areaOf(x.lin)?.kind === kind; },
    expect: (got) => { let w = whole.get(got); if (!w) { w = { i: 0, n: 0 }; whole.set(got, w); } for (; w.i < got.length; w.i++) w.n += D.parse(got[w.i])?.data.length ?? 0; return w.n >= size; },
  };
};
const fullDump = [
  step('Patch that plays now', 'Patch', 2, 'patchTemp', 1),
  step('Feel patch that plays now', 'Feel patch', 1, 'feelTemp', 1),
  step('Patches I-01 to I-32', 'Patches', 30, 'patch', D.PATCHES),
  step('Feel patches I-01 to I-16', 'Feel patches', 6, 'feel', D.FEELS),
  step('Setup', 'Setup', 1, 'setup', 1),
];
const requests = fullDump.map(({ label, bytes }) => ({ label, bytes }));

// ------------------------------------------------------------------ a list of messages sent back (Branch Library)
const isMemory = (a) => !!a && (a.kind === 'patch' || a.kind === 'feel');
const rewriteOnSend = (raw, ctx) => { const x = D.parse(raw); return x ? [D.dt1(devOf(ctx), x.addr, x.data)] : null; };
function skipOnSend(raw) {
  if (!D.isOwn(raw)) return null;
  if (raw[4] === 0x11) return 'request';
  return usable(raw) ? null : `not ${NAME} data`;
}
function sendQuestion(msgs) {
  const areas = [...areasIn(msgs).values()], count = (kind) => areas.filter((a) => a.kind === kind).length;
  const p = count('patch'), f = count('feel'), s = count('setup') || msgs.some((q) => D.placeOf(Array.from(q.slice(5, 8)))?.key === 'setup');
  if (!p && !f && !s) return null;
  const what = [p ? `${p} patch${p > 1 ? 'es' : ''}` : '', f ? `${f} Feel patch${f > 1 ? 'es' : ''}` : '', s ? 'the Setup' : ''].filter(Boolean).join(', ');
  return `This replaces ${what} in the memory of the ${NAME}.${p || f ? ` ${PROTECT} After the send, the editor reads them back.` : ''}`;
}
/** After a list went out: the memory places it wrote are read back and compared. */
async function afterSend(api, msgs) {
  const sent = [...areasIn(msgs).values()].filter((a) => isMemory(a) && a.whole);
  if (!sent.length) return null;
  const lost = [], unread = [];
  api.g.setBusy?.(1, 'Reading the memory back');
  try {
    for (const a of sent) {
      let got = null;
      try { got = await readNibbles(api, a.kind, a.n); } catch { /* listed as not read */ }
      if (!got) unread.push(areaLabel(a)); else if (!sameBytes(got, a.nib)) lost.push(areaLabel(a));
    }
  } finally { api.g.setBusy?.(0); }
  return { checked: sent.length, lost, unread };
}

// ------------------------------------------------------------------ demo unit: does what the OS does with these messages
function simulate() {
  // a kit of our own: the first instrument of each kind on its General MIDI note
  const kit = D.init('patch'), taken = new Set();
  kit.set(Array.from('DEMO KIT', (c) => c.charCodeAt(0)), 0);
  D.INSTS.forEach((name, i) => {
    const note = gmNoteOf(kindWord(name));
    if (note == null || taken.has(note) || note < D.FIRST_NOTE) return;
    taken.add(note);
    kit[D.noteAt(note)] = 1; kit[D.noteAt(note) + 1] = i;
  });
  const st = {
    dev: 15, on: true, protect: false,
    temp: { patch: Uint8Array.from(kit), feel: D.init('feel') },
    patch: upTo(D.PATCHES).map((i) => (i ? D.setName(D.init('patch'), `INIT ${two(i + 1)}`) : Uint8Array.from(kit))),
    feel: upTo(D.FEELS).map(() => D.init('feel')),
    setup: D.init('setup'),
  };
  const nibblesOf = (a) => (a.kind === 'setup' ? D.packSetup(Uint8Array.from([...st.setup.subarray(0, SETUP_OWN), st.dev, st.on ? 1 : 0, st.protect ? 1 : 0])) : a.kind.endsWith('Temp') ? D.pack[D.areaKey(a.kind)](st.temp[D.areaKey(a.kind)]) : D.pack[a.kind](st[a.kind][a.n]));
  const refusedChar = (c) => c < 32 || c > 122 || [36, 37, 76, 78, 80].includes(c);
  /** Values at individual addresses, with the checks (and the two faults) of OS 1.04. */
  function individual(x) {
    const pl = D.placeOf(x.addr);
    if (!pl) return;
    const d = pl.key === 'setup' ? st.setup : st.temp[pl.key], vals = x.data.slice(0, pl.left);
    vals.forEach((v, i) => {
      const at = pl.at + i;
      if (pl.key === 'patch' && at < 8) { if (!refusedChar(v)) d[at] = v; return; }
      // the 21st value of a PFM section is not in use: only the bulk area changes it
      if (pl.key === 'patch' && at >= D.P.pfm && (at - D.P.pfm) % D.PFM_W === 20) return;
      if (pl.key === 'feel') {
        // a Feel offset: the first byte is taken up to 99 (and makes the offset positive); the second byte, in the
        // same message, sets the sign when the result is in -99 to 99. So -1 to -28 never arrive whole.
        const rel = (at % D.SET_W) - 7;
        if (rel >= 0 && rel < 32) {
          const o = at - (rel & 1), cur = ((d[o] & 127) | ((d[o + 1] & 1) << 7));
          let v8 = cur;
          if (!(rel & 1)) { if (v <= 99) v8 = v; } else if (i > 0) { const t = (cur & 127) | ((v & 1) << 7), sv = t > 127 ? t - 256 : t; if (sv >= -99 && sv <= 99) v8 = t; }
          d[o] = v8 & 127; d[o + 1] = v8 & 128 ? 127 : 0;
          return;
        }
      }
      d[at] = v;
    });
    const c = D.clean(pl.key, d);
    if (pl.key === 'setup') st.setup = c; else st.temp[pl.key] = c;
  }
  return {
    state: st,
    handle(b) {
      if (b[0] !== 0xf0) return null;
      if (!D.isOwn(b) || b[2] !== st.dev || !st.on) return [];
      const addr = Array.from(b.slice(5, 8)), lin = D.linear(addr);
      if (b[4] === 0x11) {
        const size = D.linear(Array.from(b.slice(8, 11))), out = [];
        const first = D.areaOf(lin);
        if (first) {
          // bulk: the nibbles asked for, 256 a message, on through the next places of the memory
          for (let at = lin, left = size; left > 0;) {
            const a = D.areaOf(at);
            if (!a) break;
            const nib = nibblesOf(a), n = Math.min(left, nib.length - a.off);
            out.push(...D.bulkMessages(st.dev, a.kind, a.n, nib.subarray(a.off, a.off + n), a.off));
            const next = D.linear(D.areaAddr(a.kind, a.n + 1));
            left -= a.kind === 'patch' || a.kind === 'feel' ? next - at : n;
            at = next;
            if (a.kind !== 'patch' && a.kind !== 'feel') break;
          }
          return out;
        }
        // individual: a message a block
        for (const k of D.KEYS) {
          const d = k === 'setup' ? st.setup : st.temp[k];
          for (const blk of D.blocksOf(k)) {
            const from = D.linear([blk.a[0], blk.a[1], 0]), lo = Math.max(from, lin), hi = Math.min(from + blk.size, lin + size);
            if (lo < hi) out.push(D.dt1(st.dev, D.size3(lo), Array.from(d.subarray(blk.at + lo - from, blk.at + hi - from))));
          }
        }
        return out;
      }
      const x = D.parse(b);
      if (!x) return [];
      const a = D.areaOf(x.lin);
      if (!a) { individual(x); return []; }
      if (isMemory(a) && st.protect) return [];
      const k = D.areaKey(a.kind), nib = nibblesOf(a);
      nib.set(x.data.slice(0, nib.length - a.off), a.off);
      const d = D.clean(k, D.unpack[k](nib));
      if (a.kind === 'setup') st.setup.set(d.subarray(0, SETUP_OWN)); else if (isMemory(a)) st[a.kind][a.n] = d; else st.temp[k] = d;
      return [];
    },
  };
}

export default {
  simulate,
  coverage: `Edits the patch and the Feel patch the ${NAME} plays (every value it sends over MIDI), reads and stores Patches I-01 to I-32 and Feel patches I-01 to I-16, and edits its Setup. From its own operating system (${D.OS}); checked against that system running in an emulator, not on a real ${NAME}. Not covered: a RAM card.`,
  sysex: { manufacturer: [0x41], model: [D.MODEL], deviceIdDefault: 15 },
  identity: false,
  unitSetup: [
    { name: 'SysEx', value: 'ON', where: 'EDIT, SETUP, ENTER, MIDI, ENTER, CURSOR \u25ba until SysEx shows, VALUE \u25b3', required: true, need: 'everything this editor does.', more: 'The device ID is Control Ch less 1 (on the same page). The editor finds it by itself.' },
    { name: 'Mem Protect', value: 'OFF', where: 'EDIT, SETUP, ENTER, PROTECT, ENTER, VALUE \u25bd', when: 'To store', need: 'storing patches and Feel patches in the memory.', more: 'With Mem Protect at ON the unit stores nothing and shows no message. The editor reads the place again and says when it was not stored.' },
  ],
  // what the unit sends on its own (JUMP sends the value shown; UTIL, BULK sends the areas), for the pages that are not open
  answer: (raw, ctx) => {
    const x = D.parse(raw);
    if (x) for (const k of D.KEYS) if (has(ctx, k)) { const d = D.apply(k, x, ctx.data[k]); if (d) keep(ctx, k, d); }
    return null;
  },
  // the pause after a message has arrived: 60 ms for the memory (the unit loses data with 10 ms, takes all with 20 ms,
  // and pauses 50 ms itself), 20 ms for the temporary areas and 10 ms for single values (the unit needs none)
  gapAfter: (b) => (!D.isOwn(b) || b[4] !== 0x12 ? 0 : b[5] >= 0x12 ? 60 : b[5] >= 0x10 ? 20 : 10),
  isOwn: (raw) => D.isOwn(raw), recognise: usable, describe, libraryItems, requests,
  isRequest: (raw) => D.isOwn(raw) && raw[4] === 0x11,
  fullDump,
  rewriteOnSend, skipOnSend, sendQuestion, afterSend,
  objects: OBJECTS,
  midiNotes: [
    'The INST section plays notes 21 to 108, each with its own instrument, on its Receive Ch.',
    'PFM1 to PFM4 each play one instrument over the keyboard, on their own Receive Ch. The keys change pitch, decay, nuance and pan (K.FLW).',
    'A program change on the Control Ch selects a patch and a Feel patch: the Setup page says which.',
    'MOD is controller 1. CTRL1 to CTRL4 are controllers 16 to 19. CTRL5 to CTRL8 are controllers 80 to 83. Each changes one value of one instrument.',
    'NOTE#/JUMP on the unit sends the value its display shows. UTIL, BULK sends the patches, the Feel patches and the Setup.',
  ],
  _test: { stateOf, find, readNibbles, readObject, readSlot, areasIn },
};

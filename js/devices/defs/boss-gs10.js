// Boss GS-10 guitar effects system: patches, the unit's quick settings, auto riff phrases, system settings with the custom amps,
// speakers, overdrives and wahs, and the program map, from the MIDI implementation in its manual (docs/devices/boss-gs10.md). The pages
// are those of the GT family (boss-gt-kit.js), the parameters in boss-gs10-params.js. The messages are its own: its document wants one
// setting in a message and asks for areas without gaps, and has messages that select a patch and write the one being played.

import { rq1, dt1, parseDt1, intToAddr, addrToInt } from '../../core/midi/roland.js';
import { gtEditor } from './boss-gt-kit.js';
import { gtTranslator } from './boss-gt-kit-translate.js';
import { range, TOP, UNIT, PHRASE_SIZE, initPhrase, fitPhrase } from './boss-gt-kit-params.js';
import { P, QK, SY, patchLabel, USERS } from './boss-gs10-params.js';

const U8 = (m) => Uint8Array.from(m), dev = (ctx) => ctx?.deviceId ?? 0, { MODEL, SIZE, BLOCKS } = P, { QUICK, QUICK_SIZE, QUICK_NAME, QUICK_CHARS } = QK;
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
const TEMP = 8 * TOP, LIVE = 9 * TOP, SELECT = 10 * TOP, WRITE = SELECT + UNIT, CURRENT = SELECT + 2 * UNIT, COUNTS = 11 * TOP + UNIT, PHRASES = 3 * TOP + UNIT, USER_PHRASES = 10;
const memory = (bank, i) => (6 + bank) * TOP + i * UNIT, quickAt = (name, kind, i) => (name ? 5 : 4) * TOP + i * UNIT + 128 * kind;
const ask = (ctx, addr, size) => rq1(MODEL, dev(ctx), intToAddr(addr), size), say = (ctx, addr, data) => dt1(MODEL, dev(ctx), intToAddr(addr), Array.from(data));
const number = (bank, i) => { const n = i + USERS * bank; return [n >> 7, n & 127]; };
const selectMessage = (ctx, bank, i) => say(ctx, SELECT, number(bank, i)), writeMessage = (ctx, i) => say(ctx, WRITE, number(0, i));

// ------------------------------------------------------------------ one setting in a message
/** The settings of an object as [place, bytes]: a wide value or the chain is never parted. */
const settings = (size, wide, chain = null) => { const l = []; for (let o = 0; o < size; o += l.at(-1)[1]) l.push([o, o === chain ? P.PLACES : wide.has(o) ? 2 : 1]); return l; };
const PATCH_SETTINGS = settings(SIZE, new Set([...P.PARAMS.filter((p) => p.size === 2 && !p.section.startsWith('control')).map((p) => p.offset), ...P.CONTROLS.flatMap((c) => [c.at, c.at + 2, c.at + 4])]), P.CHAIN);
const SYSTEM_SETTINGS = settings(SY.SYSTEM_SIZE, new Set(SY.SYSTEM_PARAMS.filter((p) => p.size === 2).map((p) => p.offset))).filter(([o]) => !SY.KEEP.includes(o));
const placeOf = (o) => { const b = BLOCKS.findLast((x) => x.offset <= o); return b.index * 128 + o - b.offset; };
const systemPlace = (o) => { const p = SY.PARTS.findLast((x) => x.offset <= o), n = o - p.offset; return p.addr + 128 * Math.floor(n / p.unit) + (n % p.unit); };
const change = (ctx, d, offset, size = 1) => PATCH_SETTINGS.filter(([o]) => o >= offset && o < offset + size).map(([o, n]) => say(ctx, LIVE + placeOf(o), d.slice(o, o + n)));
const ASSIGNS = P.CONTROLS[0].on, effectMessages = (ctx, d) => change(ctx, d, 0, ASSIGNS), playMessages = (d, ctx) => [...change(ctx, d, ASSIGNS, SIZE - ASSIGNS), ...effectMessages(ctx, d)];
const phraseMessages = (d, ctx, i) => Array.from(d, (v, o) => say(ctx, PHRASES + 256 * i + o, [v]));
const systemMessages = (d, ctx, was = null) => SYSTEM_SETTINGS.filter(([o, n]) => !was || !same(d.slice(o, o + n), was.slice(o, o + n))).map(([o, n]) => say(ctx, systemPlace(o), d.slice(o, o + n)));
Object.assign(P, { change, effectMessages, controlMessages: (ctx, d) => change(ctx, d, ASSIGNS, SIZE - ASSIGNS) });
for (const c of P.CONTROLS) for (const [k, at, n] of [['group', 0, 6], ['target', 0, 6], ['min', 2, 4], ['max', 2, 4], ['lo', 8, 2], ['hi', 8, 2]]) P.byKey.get(`${c.key}_${k}`).send = (_v, ctx, d) => change(ctx, d, c.at + at, n);

export const T = gtTranslator(P, { family: 'boss-gs10', model: 'GS-10' });
const { def, _test: kit } = gtEditor({
  name: 'GS-10', P, QK, SY, T, PRESETS: range(100).map((i) => `PRESET ${i + 101}`), patchLabel, users: USERS, quickUsers: 0,
  identity: { family: [0x63, 1], model: [0, 0] }, tops: { user: 6, preset: 7, temp: 8, live: 9, quick: [-1, 4, -1, 5] }, phrases: PHRASES,
  demo: [
    ['INIT', () => {}], ['CLEAN CHORUS', (put, on) => on('cs', 'ce', 'rv')], ['BIG LEAD', (put, on) => { on('od', 'pre', 'dd', 'rv'); put('od_type', 1); put('pre_a_type', 28); }], ['CRUNCHY', (put, on) => { on('pre', 'ns'); put('pre_a_type', 18); }],
    ['WIDE ECHO', (put, on) => { on('dd', 'rv'); put('dd_type', 1); }], ['PHASE IT', (put, on) => { on('fx2', 'pre'); put('fx2_kind', 0); }], ['HARMONY', (put, on) => { on('fx2', 'od'); put('fx2_kind', 2); }], ['BASS ROOM', (put, on) => { on('pre', 'cs', 'rv'); put('mst_input_select', 1); put('pre_a_type', 40); }],
  ],
  more: {
    fromDocs: true, keyboard: false, // its MIDI chart has no notes
    unitSetup: [
      { name: 'MIDI Device ID', value: 'ID = 1', where: 'SYSTEM button, then PARAMETER to the MIDI settings', need: 'every message of this editor.', required: true, more: 'ID = 1 is SysEx device ID 0 on this page. For another number, set one less here.' },
      { name: 'USB driver mode', value: 'Advanced', where: 'USB settings: "Switching the Driver Mode" in the manual', need: 'MIDI over the USB cable.', when: 'Only over USB', more: 'In the Standard mode the USB cable carries no MIDI.' },
    ],
    coverage: 'Edits every setting of its MIDI document: both FX, three preamp channels, the other effects and their order, assigns, phrases, scales, custom types, system settings, program map. Opens the presets and the quick settings. Built from its manual, not checked on a unit.',
  },
});
const { own, gather, patchMessages } = kit, [patch, quick, phrase, system] = def.objects;

// ------------------------------------------------------------------ reading: areas without gaps, one after the other
async function read(api, addr, size) {
  const got = new Uint8Array(size), have = new Set();
  try {
    await api.g.client.request(U8(ask(api.ctx, addr, size)), { timeout: 2000, quiet: 500, complete: () => have.size === size, collect: (x, r) => {
      const p = parseDt1(r ?? x.raw, MODEL), from = p?.ok ? addrToInt(p.addr) - addr : -1; if (from < 0 || from >= size) return false;
      p.data.forEach((b, i) => { if (from + i < size) { got[from + i] = b; have.add(from + i); } }); return true;
    } });
  } catch (e) { if (e?.cancelled) throw e; throw new Error('No answer from the GS-10. Check the cables and its MIDI Device ID (Connect page).', { cause: e }); }
  return got;
}
/** The parts of a patch without a gap: FX-2 fills one block and goes on in the next. */
const AREAS = BLOCKS.filter((b) => b.index !== 6).map((b) => ({ ...b, size: b.size + (b.index === 5 ? BLOCKS[6].size : 0) }));
async function fetchPatch(api, base) { const d = new Uint8Array(SIZE); for (const b of AREAS) d.set(await read(api, base + 128 * b.index, b.size), b.offset); return d; }
const fetchMemory = (api, bank, i) => fetchPatch(api, memory(bank, i)), fetchTemp = (api) => fetchPatch(api, LIVE);
const fetchName = async (api, bank, i) => T.nameOf(await read(api, memory(bank, i) + placeOf(P.NAME), P.CHARS), 0);
/** The parts of the system settings without a gap, as [address, place, bytes]. */
const SYSTEM_AREAS = SY.PARTS.flatMap((p) => range(p.size / p.unit).map((i) => [p.addr + 128 * i, p.offset + p.unit * i, p.unit]));
async function fetchSystem(api) { const d = new Uint8Array(SY.SYSTEM_SIZE); for (const [a, o, n] of SYSTEM_AREAS) d.set(await read(api, a, n), o); return d; }
const fetchPhrase = (api, i) => read(api, PHRASES + 256 * i, PHRASE_SIZE);
/** How many presets each quick setting has: the manual does not say, the unit does. */
const counted = new WeakSet();
async function countQuick(api) { if (counted.has(api.g.client)) return; for (const q of QUICK) q.presets = Math.max(1, (await read(api, COUNTS + 128 * q.kind, 1))[0]); counted.add(api.g.client); }
async function fetchQuick(api, bank, i) {
  await countQuick(api); const q = QUICK[bank - QUICK.length], x = QK.initQuick(q.kind); if (i >= q.presets) throw new Error(`The GS-10 has ${q.presets} presets for ${q.label}.`);
  x.set(QK.decodeQuick(q.kind, await read(api, quickAt(false, q.kind, i), 2 * q.size)), 1); x.set(await read(api, quickAt(true, q.kind, i), QUICK_CHARS), QUICK_NAME); return QK.fitQuick(x);
}

// ------------------------------------------------------------------ sending
const sendAll = async (api, msgs) => { for (const m of msgs) await api.g.client.send(U8(m)); };
const check = async (now, want) => { try { return same(await now(), want); } catch (e) { if (e?.cancelled) throw e; return false; } };
async function sendSystem(api) {
  const d = SY.fitSystem(Uint8Array.from(api.data)), was = await fetchSystem(api); for (const o of SY.KEEP) d[o] = was[o];
  const msgs = systemMessages(d, api.ctx, was); if (!msgs.length) { api.toast?.('The GS-10 has these settings already.', 'info'); return; }
  if (api.confirm && !(await api.confirm('Send to GS-10', `Replace ${msgs.length === 1 ? 'one system setting' : `${msgs.length} system settings`} of the GS-10?`, 'Send', true))) return;
  await sendAll(api, msgs);
  if (!(await check(() => fetchSystem(api), d))) throw new Error('The GS-10 did not take all of the settings. Read them again.');
  api.toast?.('The GS-10 has taken the system settings', 'good');
}
/** Whole areas (a file, a complete dump) as the unit takes them on every page: setting by setting, and a stored patch by writing the one being played. */
function tidySend(list, ctx) {
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const p = own(U8(list[i])), at = p?.at; if (!at) { out.push(list[i]); continue; }
    if (at.kind === 'live' && PATCH_SETTINGS.some(([o, n]) => o === at.offset && n === p.data.length)) { out.push(list[i]); continue; }
    if (at.kind === 'quick') continue; // read only
    let j = i; while (j + 1 < list.length && own(U8(list[j + 1]))?.at?.key === at.key) j++;
    const part = list.slice(i, j + 1); i = j;
    if (at.kind === 'patch' || at.kind === 'live') { const d = gather(part, 'patch', SIZE, at.key), user = at.key.startsWith('0:'); if (d) out.push(...playMessages(P.fit(d), ctx), ...(user ? [writeMessage(ctx, Number(at.key.slice(2)))] : [])); }
    else if (at.kind === 'phrase') { const d = gather(part, 'phrase', PHRASE_SIZE, at.key); if (d) out.push(...phraseMessages(fitPhrase(d), ctx, Number(at.key.slice(1)))); else out.push(...part.filter((m) => own(U8(m)).data.length === 1)); }
    else { const d = new Uint8Array(SY.SYSTEM_SIZE), have = new Set(); for (const m of part) { const x = own(U8(m)); x.data.forEach((b, k) => { if (k < x.at.size) { d[x.at.offset + k] = b; have.add(x.at.offset + k); } }); } out.push(...SYSTEM_SETTINGS.filter(([o, n]) => range(n, o).every((k) => have.has(k))).map(([o, n]) => say(ctx, systemPlace(o), d.slice(o, o + n)))); }
  }
  return out.map((m) => U8(m));
}

// ------------------------------------------------------------------ the pages, where the messages differ
Object.assign(patch, {
  fetch: async (api) => P.fit(await fetchTemp(api)), sendAll: { ...patch.sendAll, memory: false, build: playMessages }, toSyx: (d, ctx) => patchMessages(d, ctx, TEMP).flat(),
  slots: {
    ...patch.slots, names: () => null, note: (bank) => `Edit selects the ${bank ? 'preset' : 'patch'} on the unit and opens it here.`,
    fetch: async (api, bank, i) => { const d = P.fit(await fetchMemory(api, bank, i)); await sendAll(api, [selectMessage(api.ctx, bank, i)]); return d; }, play: (api, bank, i) => sendAll(api, [selectMessage(api.ctx, bank, i)]), fetchName,
    store: (bank, i, ctx, d) => [...playMessages(P.fit(d), ctx), writeMessage(ctx, i)], stored: (api, bank, i, d) => check(() => fetchMemory(api, 0, i), P.fit(d)),
  },
});
Object.assign(quick.slots, { fetch: fetchQuick, fetchName: async (api, bank, i) => { await countQuick(api); const q = QUICK[bank - QUICK.length]; return i < q.presets ? quick.name(await fetchQuick(api, bank, i)) : ''; }, note: () => 'Presets are read only.' });
quick.actions[0].run = async (api) => {
  const x = QK.fitQuick(api.data), d = api.ctx.data?.patch; if (!d) throw new Error('Open the Patch page first.');
  const to = QK.placeOf(x), q = QUICK[x[0]], was = Uint8Array.from(d); QK.layQuick(x, d, to); await sendAll(api, PATCH_SETTINGS.filter(([o, n]) => !same(d.slice(o, o + n), was.slice(o, o + n))).map(([o, n]) => say(api.ctx, LIVE + placeOf(o), d.slice(o, o + n))));
  api.toast?.(`${quick.name(x)} is in the patch${q.places.length > 1 ? `, ${to.label}` : ''}`, 'good');
};
Object.assign(phrase.slots, { fetch: async (api, bank, i) => fitPhrase(await fetchPhrase(api, i)), store: (bank, i, ctx, d) => phraseMessages(fitPhrase(d), ctx, i), stored: (api, bank, i, d) => check(() => fetchPhrase(api, i), fitPhrase(d)) });
system.fetch = fetchSystem; system.actions[0] = { ...system.actions[0], title: 'Sends the settings that differ from those in the unit, and reads them back', run: sendSystem };
system.note = 'Changes stay here until Send to GS-10. The Device ID and the USB driver mode are set on the unit.';

// ------------------------------------------------------------------ complete dump
const holds = (addr, size) => (raw) => { const p = parseDt1(raw, MODEL), a = p?.ok ? addrToInt(p.addr) : -1; return a >= addr && a < addr + size; };
const step = (label, entry, addr, size, more = {}) => ({ label, entry, bytes: (ctx) => ask(ctx, addr, size), accept: holds(addr, size), expect: (got) => got.reduce((n, m) => n + (parseDt1(U8(m), MODEL)?.data.length ?? 0), 0) >= size, seconds: 0.1, timeout: 2000, quiet: 500, ...more });
const patchSteps = (bank) => range(100).flatMap((i) => AREAS.map((b, k) => step(`${bank ? 'Preset' : 'User patch'} ${patchLabel(i + USERS * bank)}, part ${k + 1} of ${AREAS.length}`, bank ? 'Presets P101 to P200' : 'User patches U001 to U100', memory(bank, i) + 128 * b.index, b.size, bank ? { group: 'Presets', optional: true } : {})));
def.fullDump = [...SYSTEM_AREAS.map(([a, , n], k) => step(`System settings, part ${k + 1} of ${SYSTEM_AREAS.length}`, 'System settings', a, n)), ...range(USER_PHRASES).map((i) => step(`Phrase User${i + 1}`, 'Auto riff phrases', PHRASES + 256 * i, PHRASE_SIZE)), ...patchSteps(0), ...patchSteps(1)];
def.requests = [{ label: 'Number of the patch being played', bytes: (ctx) => ask(ctx, CURRENT, 2) }, { label: 'Name of the patch being played', bytes: (ctx) => ask(ctx, LIVE + placeOf(P.NAME), P.CHARS) }];

// ------------------------------------------------------------------ messages of their own, pauses
const command = (raw) => { const p = parseDt1(U8(raw), MODEL); if (!p?.ok || p.addr[0] !== 10 || p.data.length !== 2) return null; return [['Select patch', 'Write the patch being played into', 'Patch being played:'][p.addr[1]], p.data[0] * 128 + p.data[1]]; };
const { describe, gapAfter, isOwn } = def;
Object.assign(def, {
  tidySend, describe: (raw) => { const c = isOwn(raw) && command(raw); return c?.[0] && c[1] < 200 ? `GS-10 ${c[0]} ${patchLabel(c[1])}` : describe(raw); },
  gapAfter: (raw) => { const p = parseDt1(U8(raw), MODEL); return p?.addr[0] === 10 ? (p.addr[1] === 1 ? 500 : 100) : gapAfter?.(raw) ?? 0; }, // not in the document: chosen here
  simulate,
});

// ------------------------------------------------------------------ demo unit: as the document says, it takes one setting in a message
export function simulate() {
  const ctx = { deviceId: 0 }, st = { user: range(USERS).map(kit.demoPatch), temp: kit.demoPatch(0), system: SY.initSystem(), phrases: range(USER_PHRASES).map(() => initPhrase()), patch: 0, refused: 0, counts: [12, 6, 10, 12, 10, 40, 8, 8, 8, 9] };
  const patchAt = (n) => (n < USERS ? st.user[n] : T.setName(kit.demoPatch(n - USERS), `PRESET ${n + 1}`));
  /** The object and place of an address, and how many bytes follow without a gap. */
  function find(a) {
    const top = Math.floor(a / TOP), n = (a >> 14) & 127, page = (a >> 7) & 127, low = a & 127;
    if (top === 11 && n === 1 && page < 10) return { d: U8([st.counts[page]]), o: 0, left: 1 }; if (top === 10 && n === 2) return { d: U8([st.patch >> 7, st.patch & 127]), o: low, left: 2 - low };
    if ((top === 4 || top === 5) && page < 10 && n < st.counts[page]) { const x = QK.initQuick(page); x.fill(32, QUICK_NAME); x.set(Array.from(`QUICK ${n + 1}`, (c) => c.charCodeAt(0)), QUICK_NAME); const d = top === 5 ? x.slice(QUICK_NAME, QUICK_NAME + QUICK_CHARS) : U8(QK.encodeQuick(x)); return low < d.length ? { d, o: low, left: d.length - low } : null; }
    if (a >= PHRASES && a < PHRASES + 256 * USER_PHRASES) { const o = (a - PHRASES) & 255; return o < PHRASE_SIZE ? { d: st.phrases[(a - PHRASES) >> 8], o, left: PHRASE_SIZE - o, list: [[o, 1]] } : null; }
    const s = SYSTEM_AREAS.find(([x, , size]) => a >= x && a < x + size); if (s) { const o = s[1] + a - s[0]; return { d: st.system, o, left: s[1] + s[2] - o, list: [...SYSTEM_SETTINGS, ...SY.KEEP.map((k) => [k, 1])] }; }
    const x = a % UNIT, b = top >= 6 && top <= 9 && n < 100 && (top < 8 || !n) ? AREAS.find((y) => x >= 128 * y.index && x < 128 * y.index + y.size) : null; if (!b) return null;
    const o = b.offset + x - 128 * b.index; return { d: top === 6 ? st.user[n] : top === 7 ? patchAt(n + USERS) : st.temp, o, left: b.offset + b.size - o, list: top === 9 ? PATCH_SETTINGS : null };
  }
  return {
    state: st,
    handle(raw) {
      if (raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 6 && raw[4] === 1) return [U8([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x63, 1, 0, 0, 0, 0, 0, 0, 0xf7])];
      if (!isOwn(raw) || raw[2] !== 0) return [];
      if (raw[5] === 0x11) { const a = addrToInt(Array.from(raw.slice(6, 10))), f = find(a); if (!f) return []; const size = Math.min(f.left, addrToInt(Array.from(raw.slice(10, 14)))); return [U8(say(ctx, a, f.d.slice(f.o, f.o + size)))]; }
      const p = parseDt1(raw, MODEL); if (!p?.ok) return [];
      const a = addrToInt(p.addr), n = p.data[0] * 128 + p.data[1];
      if (a === SELECT && n < 200) { st.patch = n; st.temp = Uint8Array.from(patchAt(n)); return []; }
      if (a === WRITE && n < USERS) { st.user[n] = Uint8Array.from(st.temp); st.patch = n; return [U8(say(ctx, CURRENT, number(0, n)))]; }
      const f = find(a); if (!f?.list?.some(([o, size]) => o === f.o && size === p.data.length)) { st.refused++; return []; }
      f.d.set(p.data, f.o); return [];
    },
  };
}
export default def;
export const _test = { ...kit, PATCH_SETTINGS, SYSTEM_SETTINGS, AREAS, SYSTEM_AREAS, playMessages, phraseMessages, systemMessages, selectMessage, writeMessage, tidySend, fetchPatch, fetchMemory, fetchTemp, fetchSystem, fetchPhrase, fetchQuick, countQuick, sendSystem, TEMP, LIVE, QUICK_SIZE };

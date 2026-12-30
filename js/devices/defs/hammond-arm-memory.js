// The whole memory of the Hammond XK-5 (dump 02): user patches, own cabinets, tone wheels, contacts, pipes and pedal sub drawbars, and behind
// them a copy of what plays with all settings. Packets go straight into the memory; the last one makes the unit load that copy and keep
// everything (docs/devices/hammond-xk5.md). So a patch is stored together with what plays now, and the last packet.
import { upTo, same } from './hammond-packets.js';

export const ALL = 2;
const HEAD = 0x20, BLOCK = 64;
/** [name, first place, size, how many] of what has a name; a lower patch has its pedal part in a list of its own. */
export const PLACES = { upper: [0x20, 0x9c, 100], lower: [0x3d10, 0x3e, 100], pedal: [0x5548, 0x20, 100], wheels: [0x61c8, 0x1766, 12], cabinets: [0x25e90, 0x28, 8], sub: [0x25fd0, 0x1a, 3], contacts: [0x2601e, 0x4d0a, 3], pipes: [0x3473c, 0x82, 3], playing: [0x348c2, 0x4f2, 1] };
const WHEELS = 0x4632; // four organ types, each three wheel sets and more
const placeOf = (kind, i) => { const [at, size] = PLACES[kind]; return kind === 'wheels' ? at + Math.floor(i / 3) * WHEELS + (i % 3) * size : at + i * size; };
const FRESH = 600000; // what was read counts for ten minutes

export function armMemory({ M, L, u, PAGES, NAME, dev, refresh, readNow, buildNow, text = 10 }) {
  const cut = (m, kind, i) => m.subarray(placeOf(kind, i), placeOf(kind, i) + PLACES[kind][1]);
  const letters = (m, at) => String.fromCharCode(...m.subarray(at, at + text)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
  const nameAt = (kind) => (m, i) => letters(m, placeOf(kind, i));
  const isMemory = (m) => m?.length === M.kinds[ALL].size && /^XK-5/.test(letters(m, 0));
  /** The bytes of a stored patch, as its page has them. */
  const patchOf = (m, part, i) => { if (!part) return cut(m, 'upper', i).slice(); const a = cut(m, 'lower', i), b = cut(m, 'pedal', i), d = new Uint8Array(a.length + b.length); d.set(a); d.set(b, a.length); return d; };
  const nameOf = (m, part, i) => letters(m, placeOf(part ? 'lower' : 'upper', i));
  const read = async (api, { fresh = false } = {}) => { const m = await L.read(api, ALL, { fresh, age: FRESH, label: `Reading the whole memory of the ${NAME}` }); if (!isMemory(m)) throw new Error(`This is not the memory of the ${NAME}.`); return m; };
  /** Writes pieces over what the unit holds, with what plays now as the copy behind them. */
  async function write(api, pieces, label) {
    const before = await read(api), next = Uint8Array.from(before), now = await readNow(api, true), last = M.count(ALL) - 1;
    for (const p of pieces) next.set(p.bytes, p.at);
    next.set(now.subarray(HEAD, HEAD + PLACES.playing[1]), PLACES.playing[0]);
    const packet = (m, n) => m.subarray(n * BLOCK, (n + 1) * BLOCK), list = upTo(last).filter((n) => !same(packet(next, n), packet(before, n)));
    await L.send(api, ALL, [...list, last].map((n) => [n, packet(next, n)]), label);
    L.known(api, ALL, next);
    await refresh(api);
    return { before, next };
  }
  async function store(api, part, i, d) {
    const pieces = part ? [{ at: placeOf('lower', i), bytes: d.subarray(0, PLACES.lower[1]) }, { at: placeOf('pedal', i), bytes: d.subarray(PLACES.lower[1]) }] : [{ at: placeOf('upper', i), bytes: d }];
    return (await write(api, pieces, 'Storing')).next;
  }
  /** A memory of our own: the patches of the demo first, then plain ones. */
  function initMemory() {
    const m = new Uint8Array(M.kinds[ALL].size), put = (at, t) => { for (let i = 0; i < t.length; i++) m[at + i] = t.charCodeAt(i); };
    put(0, 'XK-5Setup   0000XK-5FactoryPatch');
    for (let i = 0; i < 100; i++) {
      const d = buildNow(u.demo[i]?.[0] ?? 'Init', u.demo[i]?.[1] ?? {}), [up, low] = PAGES;
      m.set(d.subarray(up.from, up.from + up.size), placeOf('upper', i));
      m.set(d.subarray(low.from, low.from + PLACES.lower[1]), placeOf('lower', i));
      m.set(d.subarray(low.from + PLACES.lower[1], low.from + low.size), placeOf('pedal', i));
    }
    for (const kind of ['cabinets', 'wheels', 'contacts', 'pipes', 'sub']) for (let i = 0; i < PLACES[kind][2]; i++) put(placeOf(kind, i), 'Init      ');
    m.set(buildNow('Init', u.first).subarray(HEAD, HEAD + PLACES.playing[1]), PLACES.playing[0]);
    return m;
  }
  const HANDS_OFF = 'Do not touch the unit meanwhile.', REST = 'Changes to own cabinets, tone wheels, contacts, pipes and sub drawbars that were not recorded on the unit are lost.';
  const storeNote = `To store, the editor needs the whole memory: about ${u.memoryTime} the first time. RECORD on the unit is quicker.`;
  const storeQuestion = (what, held) => `Store this as ${what}${held ? `, in place of "${held}"` : ''}? The whole memory is read first (about ${u.memoryTime}), unless that was done in the last ten minutes. What plays now and the settings are kept too; the master equalizer follows its four knobs again. ${REST} ${HANDS_OFF}`;

  const kept = new WeakMap();
  async function replaceAll(api, m, title, words) {
    if (!isMemory(m)) { api.toast('No memory here yet: read one, or take one from the Branch Library.', 'warn', 5000); return; }
    if (!(await api.confirm(title, `${words} Your settings and what plays now stay. The unit is read first (about ${u.memoryTime}), then written (about ${u.writeTime}). ${REST} ${HANDS_OFF}`, title))) return;
    const { before } = await write(api, [{ at: HEAD, bytes: m.slice(HEAD, PLACES.playing[0]) }], 'Writing the memory');
    kept.set(api.g, before);
    api.toast('Stored.', 'good', 3000);
  }
  const line = (key, label, group, get) => ({ key, label, group, readOnly: true, offset: 0, size: 1, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, get(d) || '-']] }) });
  const TYPES = ['A-100', 'B-3', 'C-3', 'Mellow'], LISTS = [['Upper patches', 'upper', (i) => tag(i)], ['Lower and pedal patches', 'lower', (i) => tag(i)], ['Cabinets', 'cabinets', (i) => `U${i + 1}`], ['Tone wheels', 'wheels', (i) => `${TYPES[Math.floor(i / 3)]} U${(i % 3) + 1}`], ['Contacts', 'contacts', (i) => `U${i + 1}`], ['Pipes', 'pipes', (i) => `U${i + 1}`], ['Pedal sub drawbars', 'sub', (i) => `U${i + 1}`]];
  function tag(i) { return `U${String(i).padStart(2, '0')}`; }
  const setup = (m) => letters(m, 0);
  const object = {
    key: 'memory', page: 'Memory', icon: '▦', label: 'Whole memory', size: M.kinds[ALL].size, init: initMemory, autoLoad: false, fetchOnOpen: false, notLive: true, cols: 3, mainlib: false, name: setup, category: () => 'none',
    params: LISTS.flatMap(([group, kind, t]) => upTo(PLACES[kind][2]).map((i) => line(`${kind}${i}`, t(i), group, (d) => nameAt(kind)(d, i)))),
    layout: LISTS.map(([group], i) => ({ group, ...(i < 2 ? { wide: true } : {}) })),
    note: `All user patches and own sets. Reading takes about ${u.memoryTime} on a MIDI cable and brings all names. Save it in the Branch Library before big changes.`,
    fetch: async (api) => Uint8Array.from(await read(api, { fresh: true })),
    actions: [
      { label: 'Replace everything', title: 'Send this whole memory to the unit', run: (api) => replaceAll(api, api.g.loadedKeys.has('memory') ? api.data : null, 'Replace everything', `This replaces all user patches and own sets on the ${NAME}.`) },
      { label: 'Put back', title: 'The memory the unit had before Replace everything', available: (g) => kept.has(g), run: (api) => replaceAll(api, kept.get(api.g), 'Put back', `This puts back the memory the ${NAME} had before the last Replace everything.`) },
    ],
    toSyx: (d, ctx) => M.dump(dev(ctx), ALL, d), fromSyx: (msgs) => M.dumpsOf(msgs)[ALL] ?? null,
  };
  function items(m, msgs) {
    if (!isMemory(m)) return [];
    const one = (part, i) => { const page = PAGES[part], d = patchOf(m, part, i); return { key: `s${part}.${i}`, label: `${page.label} ${tag(i)}`, name: nameOf(m, part, i), object: page.key, data: d, msgs: M.dump(16, 7, whole(page, d)) }; };
    const whole = (page, d) => { const x = buildNow('Init'); x.set(d, page.from); return x; };
    return [{ key: 'memory', label: 'Whole memory', name: setup(m), object: 'memory', data: m, msgs }, ...upTo(PAGES.length).flatMap((part) => upTo(100).map((i) => one(part, i)))];
  }
  const question = (msgs) => (msgs.some((m) => M.isPacket(m) && m[6] === ALL) ? { title: 'Replace everything', ok: 'Replace everything', text: `This replaces all user patches, own sets and settings on the ${NAME} with those of this dump, also its device ID. It takes about ${u.writeTime}. ${HANDS_OFF}` } : null);
  return { initMemory, object, items, question, read, store, storeNote, storeQuestion, nameOf, patchOf, isMemory, tag };
}

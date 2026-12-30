// Roland TD-8 (2000): V-Drums module, 12 inputs. 64 kits, 2 user percussion sets, 4 trigger banks, 16 kit chains, 100 user patterns, 50 songs.
// From its own program, OS 1.10, run in an emulator (tools/roland/td/td8.mjs). Settings and messages: roland-td8-model.js; patterns and songs:
// roland-td8-seq.js; docs/devices/roland-td8.md.
//
// Every setting can be asked for and set over MIDI, and is kept in the unit's memory at once: there is no edit buffer. So a kit read from it is edited in
// place: `live` remembers what the unit has, and a change goes out only while the page shows that object.
import { byteName } from '../generic/namefield.js';
import * as M from './roland-td8-model.js';
import * as S from './roland-td8-seq.js';
import { pressure } from './roland-td8-gm.js';
import { kitToCommon, kitFromCommon, percToCommon, percFromCommon } from './roland-td8-translate.js';
import { writeParam } from '../../core/model/memmap.js';
import { memoryReads } from '../generic/groove/keep.js';

const { upTo, D, OBJECTS, AT, PADS } = M, dev = (ctx) => (ctx?.deviceId ?? 0x10) & 31;
const states = new WeakMap();
/** What was read or stored in this session. live: { kit: { n, d }, ... } as the unit has them; pattern, song: Map -> { head, body }; edits: 'pattern 3' -> the same. */
function stateOf(x) {
  const at = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(at)) states.set(at, { live: {}, names: new Map(), pattern: new Map(), song: new Map(), edits: new Map(), place: {}, at: 0 });
  return states.get(at);
}
const same = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);
const redraw = (g, ...keys) => keys.forEach((k) => { g.emit?.('names', k); g.emit?.('badge', k); });

// ---------------------------------------------------------------- reading
async function readObject(g, key, n) {
  const size = OBJECTS[key].size, got = [], id = `${key} ${n}`, whole = () => M.gather(got).get(id)?.whole, asked = [M.request(dev(g.ctx), key, n)].flat();
  for (const [i, m] of asked.entries()) await g.client.request(m, {
    collect: (_m, raw) => { const p = M.parse(Uint8Array.from(raw)); if (p?.key !== key || p.n !== n) return false; got.push(Uint8Array.from(raw)); return true; },
    complete: (l) => (asked.length > 1 ? l.length > 0 : l.length >= OBJECTS[key].blocks(n).length), quiet: 700, resolveOnQuiet: i < asked.length, timeout: 2500,
  });
  if (!whole()) throw new Error(`A part of it was lost: ${M.gather(got).get(id)?.has.size ?? 0} of ${size} bytes came. Read again.`);
  return M.gather(got).get(id).data;
}
/** Reads object n into its page: from now on its changes go into it. */
async function open(g, key, n) {
  const d = await readObject(g, key, n), st = stateOf(g);
  st.live[key] = { n, d: d.slice() }; if (key === 'kit') st.names.set(n, M.nameOf(d));
  redraw(g, key);
  return d;
}
async function readName(g, n) {
  const r = await g.client.request(M.ask(dev(g.ctx), 'kit', n, 0, M.NAME_LENGTH), { match: (_m, raw) => { const p = M.parse(Uint8Array.from(raw)); return p?.key === 'kit' && p.n === n && p.at === 0; }, timeout: 2000 });
  const name = M.nameOf(M.parse(Uint8Array.from(r.raw ?? r)).data); stateOf(g).names.set(n, name);
  return name || '(no name)';
}

// ---------------------------------------------------------------- live changes
/** The messages of a change: nothing while the page holds something else than the unit's own object. from: the sound sent before (undo, compare). */
function sendParam(key) {
  return (p, v, d, ctx, from) => {
    const L = stateOf(ctx).live[key]; if (!L) return [];
    const next = Uint8Array.from(L.d); writeParam(next, p, v);
    if (!same(next, d) && !(from && same(from, L.d))) return [];
    const to = Uint8Array.from(d), out = M.changes(key, L.n, L.d, to, dev(ctx)); L.d = to;
    out.sendKey = `${key}:${p.key.replace(/\.group$/, '.0')}`;
    return out;
  };
}
const WHERE = { kit: (n) => `Kit ${n + 1}`, perc: (n) => `USER ${n + 1}`, trig: (n) => `Bank ${n + 1}`, chain: (n) => `Chain ${n + 1}` };
const badge = (key) => (g) => {
  const d = g.objectData?.[key], L = stateOf(g).live[key]; if (!d) return null;
  return L && same(L.d, d) ? { text: `Live: ${WHERE[key](L.n)}`, kind: 'live', title: `Changes go into ${WHERE[key](L.n)} of the TD-8 as you make them, and stay there` } : { text: 'Only here', kind: 'warn', title: 'Edit one of the list, or store this one, to change it on the TD-8' };
};
/** An object of which the unit keeps several. */
function memoryObject(key, slots, more) {
  const word = more.label.toLowerCase();
  return {
    key, size: OBJECTS[key].size, fetchOnOpen: false, generator: false, sendParam: sendParam(key), badge: badge(key),
    warning: (ctx) => (ctx && stateOf(ctx).live[key] ? null : `What is here is not in the TD-8 yet. Edit a ${word} of the list, or store this one: then changes go to the TD-8 as you make them.`),
    fetch: (api) => open(api.g, key, stateOf(api.g).live[key]?.n ?? 0),
    slots: {
      banks: [[0, 'User']], count: OBJECTS[key].count, name: more.name, needs: 'reply', storeNeeds: 'sysex', ...(key === 'kit' ? {} : { scannable: () => false }),
      fetch: (api, _b, i) => open(api.g, key, i),
      store: (_b, i, ctx, d) => { const st = stateOf(ctx); st.live[key] = { n: i, d: Uint8Array.from(d) }; if (key === 'kit') st.names.set(i, M.nameOf(d)); return M.messages(key, i, d, dev(ctx)); },
      storeQuestion: (_b, i, ctx) => `Store as ${WHERE[key](i)} of the TD-8? This replaces ${key === 'kit' && stateOf(ctx).names.get(i) ? `"${stateOf(ctx).names.get(i)}"` : 'what is there'}. From then on, changes here are changes there.`,
      ...slots,
    },
    toSyx: (d, ctx) => M.messages(key, stateOf(ctx).live[key]?.n ?? 0, d, dev(ctx)),
    fromSyx: (msgs) => [...M.gather(msgs).values()].find((o) => o.key === key && o.whole)?.data ?? null,
    ...more,
  };
}

// ---------------------------------------------------------------- kits, percussion sets
const setupOf = (ctx) => stateOf(ctx).setup ?? null;
/** The channel of a part (0-3 PART 1-4, 4 PERC, 5 KIT), null when it is OFF. */
const channelOf = (ctx, part) => { const s = setupOf(ctx), c = s ? s[AT[6] + part] : [0, 1, 2, 3, 9, 9][part]; return c < 16 ? c : null; };
/** The program change that chooses item i of a list of the setup; null when another one before it has the same number. */
const programOf = (ctx, at, count, i) => { const s = setupOf(ctx); if (!s) return i; const l = s.subarray(AT[7] + at, AT[7] + at + count); return l.indexOf(l[i]) === i ? l[i] : null; };
const recall = (ctx, part, at, count, i) => { const ch = channelOf(ctx, part), pc = programOf(ctx, at, count, i); return ch === null || pc === null ? [] : [0xc0 | ch, pc]; };
const NO_CURVE = { envelope: false };
const column = (at, label, of, more) => ({ key: at, label, help: of?.help, ...more });
const KIT_COLUMNS = [column('group', 'Group', M.soundParam(0, 'group')), column('0', 'Instrument', M.soundParam(0, '0')), column('16', 'Level', M.soundParam(0, '16')), column('38', 'Pan', M.soundParam(0, '38')), column('4', 'Pitch', M.soundParam(0, '4')), column('8', 'Decay', M.soundParam(0, '8')), column('17', 'Ambience', M.soundParam(0, '17')), column('14', 'Note', M.soundParam(0, '14'))];
const kit = memoryObject('kit', {
  label: 'Drum kits', slotLabel: (_b, i) => String(i + 1), namesOnOpen: true, fetchName: (api, _b, i) => readName(api.g, i),
  scanBank: async (api, _b, onName, stop) => { for (let i = 0; i < M.KITS && !stop?.(); i++) onName(i, await readName(api.g, i)); },
  recall: (_b, i, ctx) => recall(ctx, 5, 2, M.KITS, i),
  note: () => 'Edit reads a kit. The TD-8 has no edit buffer: changes go into that kit at once. Play uses the program changes of the setup.',
}, {
  page: 'Drum kit', icon: '▦', label: 'Drum kit', cols: 3, init: M.firstKit, params: M.KIT_PARAMS, name: (d) => M.nameOf(d) || '(no name)',
  nameField: { ...byteName({ at: 0, length: M.NAME_LENGTH }), help: '8 characters of the TD-8\'s display', send: (d, ctx, before) => {
    const st = stateOf(ctx), L = st.live.kit; if (!L || !before || !same(L.d, before)) return null;
    const to = Uint8Array.from(d), out = M.changes('kit', L.n, L.d, to, dev(ctx)); L.d = to; st.names.set(L.n, M.nameOf(to)); return out;
  } },
  sections: [{ key: 'pads', label: 'Instruments' }, { key: 'kit', label: 'Kit' }, ...PADS.map((label, i) => ({ key: `p${i}`, label }))],
  kit: {
    label: 'Instruments', keepOrder: true, places: true, section: 'pads',
    maps: (d) => [{ key: 'kit', label: `${M.SOUNDS.length} sounds`, kit: { label: '', notes: M.SOUNDS.map((s, note) => ({ note, label: s.label, title: M.instName(M.wide(d, s.at)) })) } }],
    columns: KIT_COLUMNS, param: (_k, col, s) => M.soundParam(s, col), channel: () => null,
  },
  groupInfo: {
    Equalizer: { eq: { range: 12, bands: [{ type: 'lowshelf', freq: 'k12', gain: 'k13', label: 'Low' }, { type: 'highshelf', freq: 'k14', gain: 'k15', label: 'High' }] } },
    Ambience: { note: 'The room around the kit.' }, ...Object.fromEntries(PADS.flatMap((_, p) => [M.sideGroup(p, 0), M.sideGroup(p, 1)].map((k) => [k, NO_CURVE]))),
    ...Object.fromEntries(PADS.map((n) => [`${n} pad`, { note: 'For the whole pad.' }])),
  },
  category: () => 'none', patchKinds: ['rhythm'], toCommon: kitToCommon, fromCommon: kitFromCommon,
});
const perc = memoryObject('perc', {
  label: 'User percussion sets', slotLabel: (_b, i) => `USER ${i + 1}`, recall: (_b, i, ctx) => recall(ctx, 4, 2 + M.KITS, 12, 10 + i),
  note: () => 'Edit reads a set. Changes go into it at once. The ten preset sets cannot be read or changed.',
}, {
  page: 'Percussion set', icon: '▤', label: 'Percussion set', cols: 3, init: M.firstPerc, params: M.PERC_PARAMS, name: () => '', sections: [{ key: 'notes', label: 'Notes' }],
  kit: {
    label: 'Notes', section: 'notes',
    maps: (d) => [{ key: 'set', label: '79 notes', kit: { label: '', notes: upTo(M.HIGH - M.LOW + 1).flatMap((i) => { const note = M.LOW + i, n = M.wide(d, M.percAt(note)); return n >= M.OFF ? [] : [{ note, label: M.instName(n), title: M.noteText(note) }]; }) } }],
    columns: [['group', 'Group'], ['0', 'Instrument'], ['9', 'Level'], ['10', 'Pan'], ['4', 'Pitch'], ['8', 'Decay'], ['11', 'Ambience']].map(([at, label, more]) => column(at, label, M.percParam(60, at), more)),
    param: (_k, col, note) => M.percParam(note, col), channel: (_k, g) => channelOf(g.ctx, 4), playTitle: 'Play a note on the part PERC: the set chosen on the TD-8',
  },
  note: 'An instrument for each note of the part PERC, from F#0 to C7.',
  category: () => 'none', patchKinds: ['rhythm'], toCommon: percToCommon, fromCommon: percFromCommon,
});

// ---------------------------------------------------------------- trigger banks, chains, setup
const TABLED = (n) => `${n}: set with the type`;
const trig = memoryObject('trig', { label: 'Trigger banks', slotLabel: (_b, i) => `Bank ${i + 1}`, note: () => 'Edit reads a bank. Changes go into it at once. The bank in use is chosen in the setup.' }, {
  page: 'Triggers', icon: '◎', label: 'Trigger bank', cols: 3, init: M.firstTrig, params: M.TRIG_PARAMS, name: () => '',
  sections: PADS.map((label, i) => ({ key: `t${i}`, label })),
  groupInfo: Object.fromEntries(PADS.map((n) => [TABLED(n), { note: 'The TD-8 sets these with the trigger type and shows them on no page.', table: true }])),
  note: 'How the pads are read. Choose the trigger type of each input first.', mainlib: false,
});
const kitOptions = (ctx) => { const st = ctx ? stateOf(ctx) : null; return [...upTo(M.KITS).map((i) => [i, `${i + 1} ${st?.names.get(i) ?? ''}`.trim()]), [M.CHAIN_END, 'END']]; };
const chain = memoryObject('chain', { label: 'Kit chains', slotLabel: (_b, i) => String(i + 1), note: () => 'Edit reads a chain. Changes go into it at once.' }, {
  page: 'Kit chains', icon: '⛓', label: 'Kit chain', cols: 1, init: M.firstChain, name: () => '', namesFrom: ['kit'], sections: [{ key: 'steps', label: 'Steps' }],
  params: M.CHAIN_PARAMS.map((p) => ({ ...p, dynamic: (_d, ctx) => ({ options: kitOptions(ctx) }) })),
  groupInfo: { Steps: { note: 'The kits in the order they are played. END: back to step 1.', steps: false } }, mainlib: false,
});
const setup = {
  key: 'setup', page: 'Setup', icon: '⚙', label: 'Setup', size: OBJECTS.setup.size, init: M.firstSetup, params: M.SETUP_PARAMS, cols: 3, name: () => '',
  sections: [['play', 'Playing'], ['out', 'Outputs'], ['midi', 'MIDI'], ['pc', 'Program changes']].map(([key, label]) => ({ key, label })),
  groupInfo: { 'Program change of each kit': { note: 'With the same number twice, the first kit is chosen.' } },
  note: 'One for the whole TD-8. Changes go into it at once.',
  fetch: async (api) => { const st = stateOf(api.g), d = await readObject(api.g, 'setup', 0); st.setup = d.slice(); redraw(api.g, 'pattern'); return d; },
  sendParam: (p, v, d, ctx) => { const to = Uint8Array.from(d), was = Uint8Array.from(d); for (let i = 0; i < (p.nibbles ?? 1); i++) was[p.offset + i] ^= 1; stateOf(ctx).setup = to; return M.changes('setup', 0, was, to, dev(ctx)); },
  sendAll: { label: 'Send setup', title: 'Replace the setup of the TD-8', needs: 'sysex', build: (d, ctx) => { stateOf(ctx).setup = Uint8Array.from(d); return M.messages('setup', 0, d, dev(ctx)); }, question: () => 'This replaces the setup of the TD-8, its MIDI channels and program changes too. Trigger banks and kit chains stay. Go on?' },
  toSyx: (d, ctx) => M.messages('setup', 0, d, dev(ctx)), fromSyx: (msgs) => { const o = M.gather(msgs).get('setup 0'); return o?.whole ? o.data : null; },
  mainlib: false, generator: false,
};

// ---------------------------------------------------------------- user patterns and songs. They come all together; changes wait here until they are sent.
const BLANK = { pattern: S.blankPattern, song: S.blankSong }, COUNT = { pattern: S.PATTERNS, song: S.SONGS }, FIRST_USER = M.PRESETS + 1;
const label = (kind, i) => (kind === 'pattern' ? String(FIRST_USER + i) : String(i + 1));
const itemOf = (st, kind, i) => st.edits.get(`${kind} ${i}`) ?? st[kind].get(i) ?? BLANK[kind](i);
const titleOf = (st, kind, i) => `${label(kind, i)} ${M.nameOf(itemOf(st, kind, i).head)}`.trim();
const seqRead = (st) => st.at > 0;
function keep(g, kind, i, next) {
  const st = stateOf(g), was = st[kind].get(i), id = `${kind} ${i}`;
  if (was && same(was.head, next.head) && same(was.body, next.body)) st.edits.delete(id); else st.edits.set(id, { head: Uint8Array.from(next.head), body: next.body });
  if (st.place[kind] === i) g.setObjectData?.(kind, Uint8Array.from(next.head));
}
async function readSequences(g) {
  const got = []; let count = 0;
  g.setBusy?.(1, 'Reading the patterns and songs');
  try {
    await g.client.request(S.requestAll(dev(g.ctx)), {
      collect: (_m, raw) => { const p = S.parse(Uint8Array.from(raw)); if (!p) return false; got.push(Uint8Array.from(raw)); if (++count % 25 === 0) g.setBusy?.(1, `Reading the patterns and songs: ${p.kind === 'song' ? 'songs' : `pattern ${FIRST_USER + (p.n ?? 0)}`}`); return true; },
      complete: (l) => !!S.parse(Uint8Array.from(l.at(-1).raw ?? l.at(-1)))?.end, quiet: 3000, resolveOnQuiet: true, timeout: 5000,
    });
  } finally { g.setBusy?.(0); }
  const all = S.gather(got), st = stateOf(g), short = ['pattern', 'song'].reduce((n, k) => n + COUNT[k] - [...all[k].values()].filter((o) => o.whole).length, 0);
  if (short || !all.end) throw new Error(`A part of the dump was lost: ${short} patterns or songs are not whole. Stop the sequencer of the TD-8 and read again.`);
  for (const k of ['pattern', 'song']) st[k] = new Map([...all[k]].map(([n, { head, body }]) => [n, { head, body }]));
  st.at = Date.now();
  for (const id of [...st.edits.keys()]) { const [k, i] = id.split(' '); keep(g, k, Number(i), st.edits.get(id)); }
  redraw(g, 'pattern', 'song');
  return st;
}
const needSequences = async (g) => { const st = stateOf(g); return seqRead(st) ? st : readSequences(g); };
const pending = (api) => {
  const st = stateOf(api.g);
  return [...st.edits.keys()].map((id) => id.split(' ')).map(([kind, i]) => [kind, Number(i)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1])).map(([kind, i]) => ({
    key: `${kind}:${i}`, kind, i, label: `${kind === 'song' ? 'Song ' : ''}${titleOf(st, kind, i)}`, detail: same(st.edits.get(`${kind} ${i}`).body, st[kind].get(i)?.body) ? 'settings' : kind === 'song' ? 'steps' : 'notes',
    undo: () => { st.edits.delete(`${kind} ${i}`); if (st.place[kind] === i) api.g.setObjectData?.(kind, Uint8Array.from(itemOf(st, kind, i).head)); redraw(api.g, kind); },
  }));
};
const usedBlocks = (st) => ['pattern', 'song'].reduce((n, k) => n + upTo(COUNT[k]).reduce((m, i) => m + S.blocksOf(k, itemOf(st, k, i).body), 0), 0);
/** Every change that waits, in one go. -> lines for the page, null when nothing was sent. */
async function sendSequences(api) {
  const g = api.g, st = stateOf(g);
  if (!st.edits.size) { api.toast('No changes to send.', 'info', 2500); return null; }
  await needSequences(g);
  const list = pending(api); if (!list.length) { api.toast('The TD-8 has these patterns already.', 'info', 3000); return null; }
  const over = usedBlocks(st) - S.BLOCKS;
  if (over > 0) throw new Error(`Too many notes for the memory of the TD-8: about ${over * S.EVENTS_A_BLOCK} too many. Shorten or clear a pattern.`);
  const names = `${list.slice(0, 6).map((x) => x.label).join(', ')}${list.length > 6 ? ` and ${list.length - 6} more` : ''}`;
  if (!(await api.confirm('Store patterns', `Stores ${names} in the TD-8. This replaces what is there. Stop its sequencer first.`, 'Store'))) return null;
  // the shorter ones first: a memory that is nearly full has room for the longer ones then
  const grows = (x) => S.blocksOf(x.kind, itemOf(st, x.kind, x.i).body) - S.blocksOf(x.kind, st[x.kind].get(x.i).body);
  g.setBusy?.(1, 'Sending');
  try {
    for (const x of [...list].sort((a, b) => grows(a) - grows(b))) {
      const item = itemOf(st, x.kind, x.i), out = x.kind === 'song' ? S.withNext(item, x.i + 1 < S.SONGS ? itemOf(st, 'song', x.i + 1) : null) : item;
      for (const m of S.messages(x.kind, x.i, out, dev(g.ctx))) await g.client.send(m);
      st[x.kind].set(x.i, { head: Uint8Array.from(out.head), body: out.body }); st.edits.delete(`${x.kind} ${x.i}`);
    }
  } finally { g.setBusy?.(0); }
  redraw(g, 'pattern', 'song');
  api.toast(list.length === 1 ? `${list[0].label} stored.` : `${list.length} stored.`, 'good', 3000);
  return [];
}
const lists = {
  label: (kind) => (kind === 'pattern' ? 'User patterns' : 'Songs'),
  of: (kind) => ({
    label: lists.label(kind), banks: [[0, 'User']], count: COUNT[kind], slotLabel: (_b, i) => label(kind, i), name: M.nameOf, writable: () => false, needs: 'reply', namesOnOpen: false,
    names: (_b, ctx) => { const st = stateOf(ctx); return seqRead(st) ? upTo(COUNT[kind]).map((i) => M.nameOf(itemOf(st, kind, i).head)) : null; },
    scanNote: () => 'The TD-8 sends all patterns and songs together. It takes up to a minute.',
    scanBank: async (api, _b, onName) => { const st = await needSequences(api.g); upTo(COUNT[kind]).forEach((i) => onName(i, M.nameOf(itemOf(st, kind, i).head))); },
    fetch: async (api, _b, i) => { const st = await needSequences(api.g); st.place[kind] = i; return Uint8Array.from(itemOf(st, kind, i).head); },
  }),
};
/** The page with the settings of patterns or of songs: Store sends them with every change of the pages Pattern and Song. */
const settings = (kind, more) => ({
  key: kind, cols: 3, notLive: true, fetchOnOpen: false, name: (d) => M.nameOf(d) || '(no name)', nameField: { ...byteName({ at: 0, length: M.NAME_LENGTH }), upper: true, allow: S.NAME_CHAR, help: 'The characters the TD-8 has for patterns and songs' },
  fetch: async (api) => { const st = await needSequences(api.g); return Uint8Array.from(itemOf(st, kind, st.place[kind] ??= 0).head); },
  slots: lists.of(kind),
  actions: [
    { label: `Store ${kind}`, title: `Store these settings and every change of the pages Pattern and Song in the TD-8`, needs: 'sysex', sends: true, run: async (api) => {
      const st = stateOf(api.g), i = st.place[kind];
      if (i === undefined) { api.toast(`Edit a ${kind} of the list first: its settings go back to it.`, 'info', 5000); return false; }
      await needSequences(api.g);
      const was = itemOf(st, kind, i), next = { head: Uint8Array.from(api.data), body: was.body };
      keep(api.g, kind, i, kind === 'pattern' ? S.fit(next, i) : next);
      api.g.emit?.('groove-batch', { reload: true });
      const done = await sendSequences(api);
      api.g.emit?.('groove-batch', { reload: true }); api.refresh?.();
      return done !== null;
    } },
    { label: 'Read patterns', title: 'Read all user patterns and songs again (up to a minute)', needs: 'reply', run: async (api) => { await readSequences(api.g); api.g.emit?.('groove-batch', { reload: true }); api.refresh?.(); } },
  ],
  mainlib: false, generator: false, ...more,
});
const pattern = settings('pattern', { page: 'Pattern settings', icon: '♫', label: 'Pattern settings', size: S.HEADER, init: () => S.blankPattern(0).head, params: S.PATTERN_PARAMS, sections: [{ key: 'pattern', label: 'Pattern' }], groupInfo: Object.fromEntries(['PART 1', 'PART 2', 'PART 3', 'PART 4', 'PERC'].map((k) => [k, NO_CURVE])), note: 'The notes are on the page Pattern.' });
const song = settings('song', { page: 'Song settings', icon: '♬', label: 'Song settings', size: S.SONG_HEAD, init: () => S.blankSong(0).head, params: S.SONG_PARAMS, sections: [{ key: 'song', label: 'Song' }], note: 'The steps are on the page Song.' });

let shown = null; // the state the slot labels read their names from
const openState = (api) => (shown = stateOf(api.g));
const channels = (st) => (st.setup ? [...st.setup.subarray(AT[6], AT[6] + 6)] : undefined);
const kitMap = (key, api) => {
  const st = stateOf(api.g);
  if (key === 'kit') {
    const d = st.live.kit?.d, inst = (i) => { const s = i < 20 ? i : i === 22 ? -1 : i - 10; return d && s >= 0 ? M.instName(M.wide(d, M.SOUNDS[s].at)) : ''; };
    return { key, label: d ? M.nameOf(d) : 'Drum kit', map: S.DRUMS.map((pad, i) => ({ note: S.DRUM_NOTES[i], pad, sound: inst(i), label: inst(i) ? `${pad}: ${inst(i)}` : pad })) };
  }
  const d = st.live.perc?.d;
  return { key, label: 'Percussion set', map: upTo(M.HIGH - M.LOW + 1).map((i) => M.LOW + i).filter((n) => (d ? M.wide(d, M.percAt(n)) < M.OFF : n >= 27 && n < 88)).map((note) => { const sound = d ? M.instName(M.wide(d, M.percAt(note))) : ''; return { note, pad: M.noteText(note), sound, label: sound ? `${note} ${sound}` : M.noteText(note) }; }) };
};
/** The note a sound of the part KIT answers to: the kit's own once one was read. */
const heard = (st, part, note) => { const i = part.key === 'kit' ? S.DRUM_NOTES.indexOf(note) : -1, d = st.live.kit?.d; return i >= 0 && i < 20 && d ? d[M.SOUNDS[i].at + 0x0e] : note; };
const MELODIC_CC = [[64, 'Hold pedal'], [7, 'Volume'], [10, 'Pan'], [11, 'Expression'], [1, 'Modulation'], [91, 'Ambience send']];
const slotState = () => shown ?? { edits: new Map(), pattern: new Map(), song: new Map() };
/** The Pattern and Song pages read the memory by themselves, once. */
const WHOLE = { read: (api) => readSequences(api.g), unread: (api) => !seqRead(stateOf(api.g)) };
const groove = {
  pages: ['pattern', 'song'], ppq: S.PPQ, parts: S.parts(), kits: kitMap, kitsLocal: true,
  patterns: memoryReads({
    label: 'Pattern', banks: [[0, 'User']], count: S.PATTERNS, slotLabel: (_b, i) => titleOf(slotState(), 'pattern', i),
    empty: (_b, i) => S.toModel(S.blankPattern(i ?? 0)),
    open: (api, _b, i) => { const st = openState(api); return seqRead(st) || st.edits.has(`pattern ${i}`) ? S.toModel(itemOf(st, 'pattern', i), channels(st)) : null; },
    read: async (api, _b, i) => { const st = openState(api); st.edits.delete(`pattern ${i}`); await readSequences(api.g); return S.toModel(itemOf(st, 'pattern', i), channels(st)); },
    writable: () => true,
    keep: (api, _b, i, p) => { const st = openState(api); keep(api.g, 'pattern', i, S.fromModel(p, itemOf(st, 'pattern', i), i)); },
    itemKey: (_b, i) => `pattern:${i}`,
    write: async (api, b, i, p) => { groove.patterns.keep(api, b, i, p); return (await sendSequences(api)) ?? []; },
    grids: [[192, '1/4'], [128, '1/4T'], [96, '1/8'], [64, '1/8T'], [48, '1/16'], [32, '1/16T'], [24, '1/32'], [16, '1/32T']],
    lengths: (p) => { const now = Math.round(p.length / ((768 * p.timeSig[0]) / p.timeSig[1])); return [...new Set([...upTo(32).map((i) => i + 1), 48, 64, 99, now])].filter((n) => n <= 99).sort((a, b) => a - b).map((n) => [n, `${n} measure${n > 1 ? 's' : ''}`]); },
    window: { bars: 8 }, limits: { grid: 1, velocity: [1, 127], maxGate: 65535 },
    getTitle: () => 'Read all user patterns again; this one as the TD-8 has it',
    note: () => 'Name, beats and the backing instruments: Pattern settings page.',
  }, WHOLE),
  songs: memoryReads({
    label: 'Song', count: S.SONGS, slotLabel: (i) => titleOf(slotState(), 'song', i),
    open: (api, i) => { const st = openState(api); return seqRead(st) || st.edits.has(`song ${i}`) ? S.songModel(itemOf(st, 'song', i)) : null; },
    read: async (api, i) => { const st = openState(api); st.edits.delete(`song ${i}`); await readSequences(api.g); return S.songModel(itemOf(st, 'song', i)); },
    keep: (api, i, s) => { const st = openState(api), lengths = new Map(upTo(S.PATTERNS).map((n) => [n, itemOf(st, 'pattern', n)])); keep(api.g, 'song', i, S.songFrom(s, itemOf(st, 'song', i), (p) => S.measuresOf(p, lengths))); },
    itemKey: (i) => `song:${i}`,
    write: async (api, i, s) => { groove.songs.keep(api, i, s); if (!(await sendSequences(api))) throw new Error('Not sent.'); },
    patternChoices: (ctx) => { const st = stateOf(ctx); return [...D.PATTERNS.map((n, i) => [i, `${i + 1} ${n}`]), ...upTo(S.PATTERNS).map((i) => [M.PRESETS + i, titleOf(st, 'pattern', i)])]; },
    pattern: async (api, v) => { if (v < M.PRESETS) return null; const st = await needSequences(api.g); return S.toModel(itemOf(st, 'pattern', v - M.PRESETS), channels(st)); },
    stepPattern: (step, p) => (p && step.transpose ? { ...p, events: p.events.map((e) => (e.note !== undefined && e.part !== 'kit' && e.part !== 'perc' ? { ...e, note: Math.max(0, Math.min(127, e.note + step.transpose)) } : e)) } : p),
    repeats: null, maxSteps: S.MAX_STEPS, columns: [{ key: 'transpose', label: 'Transpose', min: -24, max: 24 }], loop: { label: 'Play type', options: [[0, 'LOOP'], [1, 'ONE SHOT']] },
    tempo: (_api, _i, s) => s.tempo || null,
    setTempo: (api, i, bpm) => { const st = openState(api), s = itemOf(st, 'song', i); groove.songs.keep(api, i, { ...S.songModel(s), tempo: bpm }); },
    note: 'The preset patterns 1-700 stay in the TD-8: here their steps are silent, and the MIDI file leaves them out. Name: Song settings page.',
  }, WHOLE),
  motion: { controls: (_pattern, part) => (part?.key === 'kit' ? S.PAD_CC.map(([key, cc, text]) => ({ key, cc, label: text, min: 0, max: 127 })) : part?.key === 'perc' ? [] : MELODIC_CC.map(([key, text]) => ({ key, cc: key, label: text, min: 0, max: 127 }))) },
  audition: (part, note, vel, ctx) => { const st = stateOf(ctx), ch = part.channel & 15, n = heard(st, part, note); return [[0x90 | ch, n, vel], [0x80 | ch, n, 0]]; },
  transport: { tempo: { min: 20, max: 260, step: 1 }, start: () => [0xfa], stop: () => [0xfc], cont: () => [0xfb], clock: 'always', unitNote: 'The TD-8 plays the pattern or song chosen on it, as stored in it. Sync mode (Setup, MIDI) must be EXT.' },
  preview: {
    label: 'Editor plays', unitLabel: 'TD-8 plays', note: 'Editor plays: the pattern as it is here, sent as notes, with the kit, the percussion set and the backing instruments chosen on the TD-8.',
    prepare: async () => true, finish: async () => {}, channel: (part) => part.channel ?? 0,
    knob: (part, ctl, value, ch) => {
      if (ctl === 'bend') return [[0xe0 | ch, value & 127, (value >> 7) & 127]];
      const at = ctl === 'pedal' ? 0x0d : ctl === 'snare' ? 0x0e : 0, set = at && shown?.setup ? shown.setup[AT[6] + at] : 2;
      const n = ctl === 'pedal' ? [0, 1, 4, 16, 17][set] : ctl === 'snare' ? [0, 1, 16, 17][set] : typeof ctl === 'number' ? ctl : 0; return n ? [[0xb0 | ch, n, value & 127]] : [];
    },
  },
  ctlLabel: (ctl) => (ctl === 'bend' ? 'Pitch bend' : ctl === 'other' ? 'Kept as the TD-8 wrote it' : S.PAD_CC.find((x) => x[0] === ctl)?.[2] ?? MELODIC_CC.find((x) => x[0] === ctl)?.[1] ?? `CC ${ctl}`),
  ctlRange: (ctl) => ({ min: 0, max: ctl === 'bend' ? 16383 : ctl === 'other' ? 255 : 127 }),
  batch: {
    pending, send: sendSequences, refresh: (api) => readSequences(api.g),
    age: (api) => (seqRead(stateOf(api.g)) ? { text: 'Read', title: 'The TD-8 says nothing when a pattern is recorded on it. Read them again first if one was.' } : null),
    empty: (api) => (seqRead(stateOf(api.g)) ? null : 'Not read yet. Get all reads the 100 user patterns and 50 songs (up to a minute).'),
    note: 'Changes wait here until you send them. Only changed patterns and songs are sent.',
  },
};

// ---------------------------------------------------------------- demo mode: a unit with kits, patterns and songs of our own
function demoPattern(n) {
  const hit = (step, note, vel, part = 'kit', gate = 24) => ({ part, tick: step * 48, note, vel, gate }), kicks = [[0, 8, 16, 24, 26], [0, 6, 16, 22], [0, 10, 16, 26], [0, 3, 8, 16, 19, 24]][n];
  const p = { ...S.toModel(S.blankPattern(n)), length: 1536, tempo: 96 + 12 * n, events: [
    ...upTo(16).map((i) => hit(i * 2, i % 8 === 7 ? 46 : 42, i % 2 ? 70 : 100)), ...[4, 12, 20, 28].map((s) => hit(s, 38, 110)), ...kicks.map((s) => hit(s, 36, 120)),
    ...kicks.map((s, i) => hit(s, 36 + [0, 0, 7, 5, 3, 7][i], 96, 'part4', 80)), ...upTo(5).map((i) => ({ part: 'kit', tick: i * 384 - (i === 4 ? 48 : 0), ctl: 'pedal', value: i === 4 ? 20 : 120 }))] };
  const blank = S.blankPattern(n); S.seqName(blank.head, `Demo ${n + 1}`);
  return S.fromModel(p, blank, n);
}
export function simulate() {
  const own = { setup: [M.firstSetup()], trig: upTo(M.BANKS).map(M.firstTrig), chain: upTo(M.CHAINS).map(M.firstChain), perc: upTo(M.USER_SETS).map(M.firstPerc), kit: [] };
  own.chain[0].set([0, 1, 2, 3, 4, 5, 6, 7]);
  for (let i = 0; i < M.KITS; i++) {
    const d = M.putName(M.firstKit(), `Demo ${i + 1}`), put = (sound, first, n) => M.soundParam(sound, '0').set(d, first + ((i * 7) % n));
    put(0, 0, 90); put(1, 90, 39); put(2, 129, 106); put(4, 324, 160); put(6, 325, 159); put(10, 560, 38); put(16, 634, 45); own.kit.push(d);
  }
  const seq = { pattern: upTo(S.PATTERNS).map((i) => (i < 4 ? demoPattern(i) : S.blankPattern(i))), song: upTo(S.SONGS).map(S.blankSong) };
  seq.song[0] = S.songFrom({ steps: [0, 1, 0, 2, 3].map((n, i) => ({ pattern: M.PRESETS + n, transpose: i === 3 ? 2 : 0 })), loop: 1, tempo: 104 }, seq.song[0], () => 2);
  const st = { memory: own, seq, device: 0x10, kit: 0, perc: 10, errors: 0, bulk: 0 };
  let cur = null;
  const answer = (b) => {
    const [a, n, p, x] = b.subarray(6), count = (b[12] << 7) | b[13], as = (key, i) => M.messages(key, i, own[key][i], st.device).map((m) => { const body = m.slice(6, -2); body[0] += 0x40; return M.message(st.device, 0x12, body); });
    if (a === 0x40 && !n) return [...upTo(M.BANKS).flatMap((i) => as('trig', i)), ...as('setup', 0), ...upTo(M.CHAINS).flatMap((i) => as('chain', i))];
    if (a === 0x41) return (n === 127 ? upTo(M.KITS) : own.kit[n] ? [n] : []).flatMap((i) => as('kit', i));
    if (a === 0x44) return (n === 127 ? upTo(M.USER_SETS) : own.perc[n] ? [n] : []).flatMap((i) => as('perc', i));
    if (a === 0x10 && !n && !p && !x) return [...seq.pattern.flatMap((q, i) => S.messages('pattern', i, q, st.device)), ...seq.song.flatMap((q, i) => S.messages('song', i, S.withNext(q, seq.song[i + 1]), st.device)), M.message(st.device, 0x12, [0x11, 127, 127, 127, 0])];
    for (const key of ['setup', 'trig', 'chain', 'kit', 'perc']) for (let i = 0; i < own[key].length; i++) for (const [at, from, len] of OBJECTS[key].blocks(i)) if (at[0] === a && at[1] === n && at[2] === p && x < len) return [M.message(st.device, 0x12, [a, n, p, x, ...own[key][i].subarray(from + x, from + Math.min(len, x + count))])];
    return [];
  };
  return {
    state: st,
    handle(raw) {
      const b = Uint8Array.from(raw), s = own.setup[0];
      if (b[0] === 0xf0 && b[1] === 0x7e && b[3] === 6 && b[4] === 1) return [[0xf0, 0x7e, st.device, 6, 2, 0x41, 0x20, 1, 0, 0, 0, 2, 1, 0, 0xf7]];
      if (b[0] >> 4 === 12 && s[AT[7]]) {
        const find = (at, n) => s.subarray(AT[7] + at, AT[7] + at + n).indexOf(b[1]);
        if ((b[0] & 15) === s[AT[6] + 5]) { const k = find(2, M.KITS); if (k >= 0) st.kit = k; } else if ((b[0] & 15) === s[AT[6] + 4]) { const k = find(2 + M.KITS, 12); if (k >= 0) st.perc = k; }
        return [];
      }
      if (!M.isOwn(b) || b[2] !== st.device) return null;
      if (M.isRequest(b)) return answer(b);
      const p = M.parse(b), q = p ? null : S.parse(b);
      if (p) { const d = own[p.key][p.n]; p.data.forEach((v, i) => { if (p.key === 'trig' && (p.at + i) % M.TRIG === 0) M.setType(d, Math.floor((p.at + i) / M.TRIG), v); else d[p.at + i] = v; }); } else if (q && !q.end) {
        if (!q.part) { cur = `${q.kind} ${q.n}`; seq[q.kind][q.n] = { head: q.data, body: new Uint8Array(0) }; if (q.kind === 'song' && seq.song[q.n + 1]) seq.song[q.n + 1].head.set(q.data.subarray(S.SONG_USED), 0); } else if (cur === `${q.kind} ${q.n}`) { const o = seq[q.kind][q.n]; o.body = Uint8Array.from([...o.body, ...q.data]); } else st.errors++;
      } else if (!q) st.errors++;
      return [];
    },
  };
}

// ---------------------------------------------------------------- monitor text, library
const objectText = (key, n) => (key === 'setup' ? 'setup' : `${{ kit: 'kit', perc: 'percussion set USER', trig: 'trigger bank', chain: 'kit chain' }[key]} ${n + 1}`);
const seqText = (q) => (q.end ? 'end of the patterns and songs' : `${q.kind} ${label(q.kind, q.n)}${q.part ? `, ${q.kind === 'song' ? 'steps' : 'notes'} ${q.part}` : ', settings'}`);
function describe(raw) {
  const b = Uint8Array.from(raw); if (!M.isOwn(b)) return null;
  if (M.isRequest(b)) { const p = M.parse(M.message(b[2], 0x12, [...b.subarray(6, 10), 0])); return `TD-8 request: ${{ 0x40: 'setup, trigger banks, chains', 0x41: b[7] === 127 ? 'all kits' : `kit ${b[7] + 1}`, 0x44: 'percussion sets', 0x10: 'all user patterns and songs' }[b[6]] ?? (p ? objectText(p.key, p.n) : 'not known')}`; }
  const p = M.parse(b), q = p ? null : S.parse(b);
  return p ? `TD-8 ${objectText(p.key, p.n)}` : q ? `TD-8 ${seqText(q)}` : 'TD-8 data (not known or damaged)';
}
function libraryItems(msgs) {
  const items = [], cap = (t) => t[0].toUpperCase() + t.slice(1), of = (test) => msgs.filter((m) => { const p = M.parse(Uint8Array.from(m)); return p && test(p); });
  for (const o of M.gather(msgs).values()) if (o.whole) items.push({ key: `${o.key}${o.n}`, label: cap(objectText(o.key, o.n)), name: o.key === 'kit' ? M.nameOf(o.data) || '(no name)' : '', object: o.key, data: o.data, msgs: of((p) => p.key === o.key && p.n === o.n) });
  const seq = S.gather(msgs);
  for (const kind of ['pattern', 'song']) for (const [n, o] of seq[kind]) if (o.whole) items.push({ key: `${kind}${n}`, label: `${cap(kind)} ${label(kind, n)}`, name: M.nameOf(o.head), object: null, data: o.head, msgs: msgs.filter((m) => { const q = S.parse(Uint8Array.from(m)); return q?.kind === kind && q.n === n; }) });
  return items;
}
/** What a send from outside the pages replaces. */
function sendQuestion(msgs) {
  const kinds = new Map(), add = (word, count, n) => kinds.set(word, { count, list: [...(kinds.get(word)?.list ?? []), n] });
  for (const o of M.gather(msgs).values()) add({ setup: 'setup', kit: 'kit', perc: 'percussion set', trig: 'trigger bank', chain: 'kit chain' }[o.key], OBJECTS[o.key].count, o.n + 1);
  const seq = S.gather(msgs); for (const kind of ['pattern', 'song']) for (const n of seq[kind].keys()) add(kind === 'pattern' ? 'user pattern' : 'song', COUNT[kind], Number(label(kind, n)));
  const lines = [...kinds].map(([word, { count, list }]) => (count === 1 ? `the ${word}` : list.length === count ? `all ${count} ${word}s` : `${word}${list.length > 1 ? 's' : ''} ${list.slice(0, 8).join(', ')}${list.length > 8 ? ' ...' : ''}`));
  return lines.length ? `This replaces on the TD-8: ${lines.join('; ')}. Go on?` : null;
}
const own = (test) => (raw) => { const p = M.parse(Uint8Array.from(raw)); return !!p && test(p.key); };
const requests = [
  { label: 'Setup, trigger banks, chains', bytes: (ctx) => M.request(dev(ctx), 'all'), accept: own((k) => ['setup', 'trig', 'chain'].includes(k)), expect: 71, timeout: 4000, quiet: 1500, gap: 200, seconds: 3 },
  { label: 'All kits', bytes: (ctx) => M.request(dev(ctx), 'kit', 127), accept: own((k) => k === 'kit'), expect: M.KITS * 13, timeout: 4000, quiet: 1500, gap: 200, seconds: 25 },
  { label: 'User percussion sets', bytes: (ctx) => M.request(dev(ctx), 'perc', 127), accept: own((k) => k === 'perc'), expect: M.USER_SETS * 79, timeout: 4000, quiet: 1500, gap: 200, seconds: 4 },
  { label: 'User patterns and songs', bytes: (ctx) => S.requestAll(dev(ctx)), accept: (raw) => !!S.parse(Uint8Array.from(raw)), expect: (l) => !!S.parse(Uint8Array.from(l.at(-1)?.raw ?? l.at(-1) ?? []))?.end, timeout: 5000, quiet: 3000, gap: 200, seconds: 30 },
];

export const def = {
  simulate,
  coverage: 'Edits the TD-8\'s kits, user percussion sets, trigger banks, kit chains and setup as you change them, and its 100 user patterns and 50 songs with their notes. Checked with its own OS 1.10 in an emulator, not on hardware.',
  sysex: { manufacturer: [0x41], model: [0x00, 0x20], deviceIdDefault: 0x10 },
  identity: { family: [0x20, 0x01] },
  gapAfter: (raw) => (!M.isOwn(raw) || M.isRequest(raw) ? 0 : raw.length > 60 ? 40 : 20),
  unitSetup: [
    { name: 'DEVICE ID', value: '17', where: 'SETUP, MIDI', need: 'reading and storing.', required: true, more: 'Another number works too: set it on the Connect page, counted from 0 (17 is 16).' },
    { name: 'RX PC', value: 'RX ON', where: 'SETUP, MIDI', need: 'Play: choosing a kit from the editor.', more: 'The part KIT must have a channel. It is read with the setup; until then the editor uses 10.' },
  ],
  recognise: (raw) => { const b = Uint8Array.from(raw); return !!M.parse(b) || !!S.parse(b); }, isOwn: M.isOwn, isRequest: M.isRequest,
  requests, fullDump: requests, describe, libraryItems, sendQuestion, groove,
  objects: [kit, perc, trig, chain, pattern, song, setup, pressure],
  midiNotes: [
    'Each pad sends and is played by its own note, set in the kit, on the channel of the part KIT.',
    'Program changes on the channel of KIT select a kit, on the channel of PERC a percussion set, with the numbers of the setup.',
    'The parts PART 1-4 play the backing instruments.',
    'The channels of KIT and PERC take these controllers: 4 hi-hat pedal, 7 volume, 11 expression, 16 where the snare is hit, 91 ambience send, 120 and 123 all sounds off, 121 reset.',
    'Poly pressure of 64 or more on a pad\'s note chokes it.',
    'The TD-8 has no edit buffer: what is changed here is changed in its memory.',
  ],
};
export default def;
export const _test = { stateOf, itemOf, sendSequences, readSequences, pending, channelOf, programOf, kitMap, usedBlocks };

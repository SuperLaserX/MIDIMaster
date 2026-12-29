// Kawai MP9000 and MP9500 stage pianos (docs/devices/kawai-mp9000.md): the definition they share, from the MIDI Implementation in each owner's manual.
//
// The unit answers no request: it sends its data from its STORE button only. It takes the setup (MP9500: multi) that plays at any time, so each change goes
// out as the whole setup. Stored setups go only all at once (MP9000), or 32 at once (MP9500).
import * as F from './kawai-mp9-data.js';
import * as P from './kawai-mp9-params.js';
import * as T from './kawai-mp9-translate.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), u8 = (d) => Uint8Array.from(d), chan = (ctx) => (ctx?.channel ?? 0) & 15, none = {}, cap = (s) => s[0].toUpperCase() + s.slice(1);

export function makeDef(kind) {
  const M = F.MODEL[kind], nine = kind === 'mp9000', NAME = M.name, one = M.what, many = `${one}s`, COUNT = F.COUNT, NS = M.tones.length, BLOCK = nine ? 64 : 32, states = new WeakMap(), SOUND = T.soundTranslator(kind);
  const MODE = { setup: nine ? 'SETUP' : 'MULTI', sounds: nine ? 'SOUND' : 'SINGLE' }, store = (page) => `press STORE, MENU UP to "${page}", then VALUE UP twice`, blockPage = (b) => (nine ? 'Dump All' : `Block Dump ${b + 1}`);
  /** What the panel must do for each thing: 0 and 1 a block of stored setups, 'setup' the one that plays, 'sounds' the sounds. */
  const steps = (what) => (what === 'setup' || (what === 'sounds' && !nine) ? `press ${MODE[what]}, ${store('Dump Current')}` : what === 'sounds' ? store('Dump All') : store(blockPage(what)));
  const stateOf = (ctx) => { const key = ctx?.data ?? none; if (!states.has(key)) states.set(key, { stored: [], sounds: null }); return states.get(key); };
  const keep = (ctx, r) => { const s = stateOf(ctx); if (r.what !== 'all') return; r.list.forEach((d, i) => { s.stored[r.from + i] = u8(d); }); if (r.sounds) s.sounds = u8(r.sounds); };
  const blockOf = (i) => (nine ? 0 : i >> 5), haveBlock = (ctx, b) => { const s = stateOf(ctx); return upTo(BLOCK).every((i) => s.stored[b * BLOCK + i]) && (!nine || !!s.sounds); };
  const block = (ctx, b) => { const s = stateOf(ctx), l = s.stored.slice(b * BLOCK, (b + 1) * BLOCK); return F.buildAll(kind, nine ? [...l, s.sounds] : l, chan(ctx), b); };

  // ---------------------------------------------------------------- the dumps that the panel starts
  const heard = { g: null, off: null };
  /** Keeps the stored setups whenever a dump of them comes. Called from def.status, as that runs when a connection opens. */
  function follow(g) {
    if (heard.g === g) return; heard.off?.(); Object.assign(heard, { g, off: null }); if (!g?.transport?.on) return;
    heard.off = g.transport.on('sysex', (raw) => { const r = F.parse(kind, raw); if (r?.what !== 'all') return; keep(g.ctx, r); for (const o of ['setup', 'sound']) for (const k of ['object', 'names']) g.emit?.(k, o); });
  }
  function listen(api, what) {
    const { g } = api, tr = g.transport; if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.')); if (!tr.sim) api.toast?.(`On the ${NAME}: ${steps(what)}.`, 'info', 20000);
    const right = (r) => (what === 'setup' || (what === 'sounds' && !nine) ? r.what === 'setup' : r.what === 'all' && (nine || r.from === what * 32));
    return new Promise((resolve, reject) => {
      let timer, off; const end = (f) => { clearTimeout(timer); off?.(); f(); };
      off = tr.on('sysex', (raw) => { const r = F.parse(kind, raw); if (!r || !right(r)) return; keep(g.ctx, r); if (what === 'sounds' && !nine) stateOf(g.ctx).sounds = u8(r.list[0]); end(() => resolve(r)); });
      timer = setTimeout(() => end(() => reject(new Error(`Nothing whole arrived. On the ${NAME}: ${steps(what)}.`))), 180000); if (tr.sim?.panel) for (const m of tr.sim.panel(what)) setTimeout(() => tr.emit('sysex', u8(m)), 1);
    });
  }
  const readBlock = (b) => ({ label: nine ? `Read all ${many}` : `Read ${many} ${F.placeOf(b * 32)} to ${F.placeOf(b * 32 + 31)}`, title: `Start the dump on the unit: ${steps(b)}`, run: async (api) => { await listen(api, b); for (const o of ['setup', 'sound']) api.g.emit?.('names', o); api.toast?.(`${BLOCK} ${many} read.`, 'good', 3000); } });
  const readSounds = { label: 'Read the sounds', title: `Start the dump on the unit: ${steps('sounds')}`, run: async (api) => { await listen(api, 'sounds'); for (const k of ['object', 'names']) api.g.emit?.(k, 'sound'); api.toast?.(`${NS} sounds read.`, 'good', 3000); } };

  // ---------------------------------------------------------------- the pages
  const whole = (d, ctx) => { const out = [F.buildSetup(kind, d, chan(ctx))]; out.sendKey = 'setup'; return out; }, name = (d) => F.nameOf(kind, d);
  const setup = {
    key: 'setup', page: cap(one), icon: '♪', label: cap(one), size: F.sizeOf(kind), init: () => F.initSetup(kind), params: P.setupParams(kind), sections: P.sectionsOf(kind), cols: 3, name,
    nameField: { length: F.NAME_LENGTH, allow: (c) => c >= 32 && c < 127, get: name, set: (d, s) => F.putName(kind, d, s), help: 'Up to 8 characters: letters, digits and signs' },
    groupInfo: { Equalizer: { note: 'The curve is a sketch: the manual does not state the frequencies.', eq: { bands: [{ type: 'lowshelf', freq: 100, gain: 'eq0' }, { type: 'peak', freq: 500, gain: 'eq1' }, { type: 'peak', freq: 2000, gain: 'eq2' }, { type: 'highshelf', freq: 8000, gain: 'eq3' }], range: 12 } }, Tone: { envelope: false }, 'MIDI OUT tone': { envelope: false } },
    fetchOnOpen: false, readNeedsButton: 'start the dump on the unit', fetch: async (api) => u8((await listen(api, 'setup')).list[0]),
    receive: (raw) => { const r = F.parse(kind, raw); return r?.what === 'setup' ? r.list[0] : null; },
    sendParam: (_p, _v, d, ctx) => whole(d, ctx), sendAll: { label: 'Send', memory: false, title: `To the ${one} that plays. Press STORE on the unit to keep it`, build: (d, ctx) => whole(d, ctx) },
    note: `Press ${MODE.setup} on the ${NAME} first. Changes are heard at once; to keep them, press STORE on the unit.`,
    actions: [...(nine ? [readBlock(0)] : [readBlock(0), readBlock(1)]), { label: 'Init', title: `One piano in ${nine ? 'INT Upper' : 'zone 1'}`, run: async (api) => api.setData(F.initSetup(kind)) }],
    toSyx: (d, ctx) => F.buildSetup(kind, d, chan(ctx)), fromSyx: (msgs) => { for (const m of msgs) { const r = F.parse(kind, m); if (r?.list) return r.list[0]; } return null; },
    slots: {
      label: cap(many), banks: nine ? [[0, 'All']] : [[0, '1-1 to 4-8'], [1, '5-1 to 8-8']], count: BLOCK, slotLabel: (b, i) => F.placeOf(b * BLOCK + i), name, scannable: () => false, writable: (b, ctx) => haveBlock(ctx, b),
      names: (b, ctx) => { const l = stateOf(ctx).stored; return l[b * BLOCK] ? upTo(BLOCK).map((i) => name(l[b * BLOCK + i])) : null; }, recall: (b, i, ctx) => F.buildChoose(kind, (nine ? 0 : 64) + b * BLOCK + i, chan(ctx)),
      cannotRead: (b, _i, ctx) => (stateOf(ctx).stored[b * BLOCK] ? null : `Click "${readBlock(b).label}" first`),
      fetch: async (api, b, i) => { const d = stateOf(api.ctx).stored[b * BLOCK + i]; if (!d) throw new Error(`Click "${readBlock(b).label}" first.`); api.send(F.buildChoose(kind, (nine ? 0 : 64) + b * BLOCK + i, chan(api.ctx))); return u8(d); },
      store: (b, i, ctx, d) => { if (!haveBlock(ctx, b)) throw new Error(`Read them first: ${steps(b)}.`); stateOf(ctx).stored[b * BLOCK + i] = u8(d); return block(ctx, b); },
      storeQuestion: (b, i, ctx) => { const n = b * BLOCK + i, was = stateOf(ctx).stored[n]; return `Replace ${one} ${F.placeOf(n)}${was ? ` (${name(was)})` : ''}? The unit takes only ${nine ? `all 64 ${many} and the sounds` : `32 ${many}`} at once: the others go back as they were read. Changes made on the unit since then are lost.`; },
      note: `The unit sends its ${many} only from its panel. Read them here to see names, to edit and to store. To store one alone, press STORE on the unit.`,
    },
    toCommon: T.setupToCommon(kind), fromCommon: T.setupFromCommon(kind),
  };
  const soundPatch = (ctx, n, s) => { const st = stateOf(ctx); if (!st.sounds) throw new Error(`Read the sounds first: ${steps('sounds')}.`); st.sounds = F.putSound(kind, st.sounds, n, s); return [F.buildChoose(kind, nine ? 64 : n, chan(ctx)), F.buildSetup(kind, st.sounds, chan(ctx))]; };
  const sound = {
    key: 'sound', page: 'Sounds', icon: '◆', label: 'Sound', size: F.soundSize(kind), init: () => F.initSound(kind), params: P.soundParams(kind), cols: 3, name: (s) => T.soundName(kind, s), fetchOnOpen: false, notLive: true, groupInfo: { Tone: { envelope: false } },
    fetch: async (api) => { await listen(api, 'sounds'); return F.soundOf(kind, stateOf(api.ctx).sounds, 0); }, readNeedsButton: 'start the dump on the unit',
    sendAll: { label: 'Listen', memory: false, title: `Plays this sound alone in the ${one} that plays. Nothing is stored`, build: (s, ctx) => whole(P.soundAsSetup(kind, s), ctx) },
    note: `The ${NS} sounds of the ${MODE.sounds} button, each with its own settings. Listen needs ${MODE.setup} mode on the unit${nine ? '' : '; then play its own keys'}.`, actions: [readSounds],
    toSyx: (s, ctx) => F.buildSetup(kind, P.soundAsSetup(kind, s), chan(ctx)), fromSyx: (msgs) => { for (const m of msgs) { const r = F.parse(kind, m); if (r?.sounds) return F.soundOf(kind, r.sounds, 0); } return null; },
    slots: {
      label: 'Sounds', banks: [[0, 'All']], count: NS, slotLabel: (_b, i) => (nine ? String(i + 1) : F.placeOf(i)), name: (s) => T.soundName(kind, s), scannable: () => false, writable: (_b, ctx) => !!stateOf(ctx).sounds, names: () => M.tones,
      recall: (_b, i, ctx) => (nine ? [F.buildChoose(kind, 64, chan(ctx)), [0xc0 | chan(ctx), i]] : F.buildChoose(kind, i, chan(ctx))), cannotRead: (_b, _i, ctx) => (stateOf(ctx).sounds ? null : 'Click "Read the sounds" first'),
      fetch: async (api, _b, i) => { const d = stateOf(api.ctx).sounds; if (!d) throw new Error('Click "Read the sounds" first.'); return F.soundOf(kind, d, i); },
      store: (_b, i, ctx, s) => soundPatch(ctx, i, s),
      storeQuestion: (_b, i) => `Put these settings on ${F.toneLabel(kind, i)}? The place keeps its own sound. The settings of all ${NS} sounds go to the unit in ${MODE.sounds} mode; press STORE there to keep them.`,
      note: 'Settings only: each place always plays its own sound.',
    },
    toCommon: SOUND.toCommon, fromCommon: SOUND.fromCommon,
  };

  // ---------------------------------------------------------------- demo unit
  function simulate() {
    const params = setup.params, put = (d, k, v) => { const p = params.find((x) => x.key === k); if (p.set) p.set(d, v); else d[p.offset] = v; }, [a, b] = nine ? ['iu', 'il'] : ['z1', 'z2'], make = (label, edit) => { const d = F.putName(kind, F.initSetup(kind), label); edit?.(d); return d; };
    const own = [make('Demo Pno'), make('Pno+Str', (d) => { put(d, `${b}.on`, 1); put(d, `${b}.tone`, nine ? 12 : 41); put(d, `${b}.level`, 70); }), make('Bass/EP', (d) => { put(d, `${a}.tone`, nine ? 5 : 8); put(d, `${a}.low`, 60); put(d, `${b}.on`, 1); put(d, `${b}.tone`, nine ? 14 : 56); put(d, `${b}.high`, 59); })];
    const mem = { stored: upTo(COUNT).map((i) => own[i] ?? make(`Demo ${F.placeOf(i)}`, (d) => put(d, `${a}.tone`, i % NS))), sounds: make('Sounds') }; let now = u8(mem.stored[0]), single = false;
    return {
      mem, now: () => now, panel: (what) => (what === 'setup' ? [F.buildSetup(kind, now)] : what === 'sounds' && !nine ? [F.buildSetup(kind, mem.sounds)] : [F.buildAll(kind, nine ? [...mem.stored, mem.sounds] : mem.stored.slice(what * 32, what * 32 + 32), 0, nine ? 0 : what)]),
      handle(raw) {
        const r = F.parse(kind, raw); if (!r) return raw[0] === 0xf0 ? null : [];
        if (r.what === 'choose') { single = nine ? r.no === 64 : r.no < 64; if (!single) now = u8(mem.stored[nine ? r.no : r.no - 64] ?? now); } else if (r.what === 'setup') { if (single) mem.sounds = u8(r.list[0]); else now = u8(r.list[0]); } else { r.list.forEach((d, i) => { mem.stored[r.from + i] = u8(d); }); if (r.sounds) mem.sounds = u8(r.sounds); } return [];
      },
    };
  }

  // ---------------------------------------------------------------- the definition
  const libraryItems = (msgs) => msgs.flatMap((m, k) => {
    const r = F.parse(kind, m); if (!r?.list) return [];
    return [...r.list.map((data, i) => ({ key: r.what === 'setup' ? `now${k}` : String(r.from + i), label: r.what === 'setup' ? cap(one) : `${cap(one)} ${F.placeOf(r.from + i)}`, name: name(data), object: 'setup', data, msgs: [F.buildSetup(kind, data)] })),
      ...(r.sounds ? upTo(NS).map((n) => { const data = F.soundOf(kind, r.sounds, n); return { key: `s${n}`, label: `Sound ${F.toneLabel(kind, n)}`, name: T.soundName(kind, data), object: 'sound', data, msgs: [F.buildSetup(kind, P.soundAsSetup(kind, data))] }; }) : [])];
  });
  const allName = (r) => (nine ? `All 64 ${many} and the sounds` : `${cap(many)} ${F.placeOf(r.from)} to ${F.placeOf(r.from + 31)}`);
  const describe = (raw) => { if (!F.isOwn(kind, raw)) return null; const r = F.parse(kind, raw); return !r ? 'Not a whole dump' : r.what === 'choose' ? 'Choose a place' : r.what === 'setup' ? `${cap(one)}: ${name(r.list[0])}` : allName(r); };
  return {
    fromDocs: true,
    coverage: `Edits the ${one} that plays, live: ${nine ? 'two internal and two MIDI OUT sections' : 'four zones, internal and MIDI OUT'}, keys, tone, effects, pedals and knobs; the ${NS} sounds; names and stores all 64 ${many}. The unit sends its data only when you start the dump on its panel. SYSTEM and LINK settings have no MIDI message. Made from the manual, not checked on a unit.`,
    sysex: { manufacturer: [F.MAKER], deviceIdDefault: 0 }, deviceId: false, identity: false, minGap: 5,
    // the manual gives no times: a whole setup is given its time to settle, all stored ones the time to write the memory
    gapAfter: (b) => (b[0] !== 0xf0 ? 0 : b[3] === 0x21 ? 8000 : b[3] === 0x20 ? 60 : 30),
    unitSetup: [{ name: nine ? 'System CH' : 'System Ch', value: 'The MIDI channel selected here', where: `Press ${MODE.sounds} and ${MODE.setup} together, then MENU`, need: 'everything: all dumps go on this channel.', required: true }],
    status: (g) => { follow(g); return []; },
    isOwn: (raw) => F.isOwn(kind, raw), isRequest: () => false, recognise: (raw) => F.isOwn(kind, raw), describe, libraryItems,
    tidySend: (msgs, ctx) => msgs.map((m) => { if (!F.isOwn(kind, m)) return m; const out = Array.from(m); out[2] = chan(ctx); return out; }),
    sendQuestion: (msgs) => { const l = msgs.map((m) => F.parse(kind, m)).filter((r) => r?.what === 'all'); return l.length ? `This replaces ${l.map((r) => allName(r).replace(/^A/, 'a').replace(/^M/, 'm')).join(' and ')} on the unit.` : null; },
    skipOnSend: (raw) => (raw[0] !== 0xf0 || raw[1] === 0x7f ? null : F.isOwn(kind, raw) ? (F.parse(kind, raw) ? null : 'not a whole dump') : raw[1] === F.MAKER ? `not a dump of the ${NAME}` : null),
    panelDump: { text: nine ? 'STORE, MENU UP to "Dump All", then VALUE UP twice' : 'STORE, MENU UP to "Block Dump 1", then VALUE UP twice; the same for "Block Dump 2"', quiet: 6000, expect: nine ? 1 : 2 },
    midiNotes: nine ? ['In SETUP mode the System CH plays INT Upper and the next channel INT Lower.', 'Program changes 1 to 16 choose a sound, not a setup. The setups are chosen here with a SysEx message.', 'One change is a whole setup of 457 bytes: about 0.15 seconds.']
      : ['Program changes 1 to 64 on the System Ch choose a single, 65 to 128 a multi.', 'Over MIDI only singles play. A multi plays from the keys of the MP9500.', 'One change is a whole multi of 1,131 bytes: about 0.4 seconds.'],
    simulate, objects: [setup, sound], _test: { stateOf, follow, listen, keep },
  };
}

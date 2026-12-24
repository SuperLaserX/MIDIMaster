// The editor of the Alpha Juno 1, Alpha Juno 2, HS-80 and MKS-50: one tone, one set of messages; the MKS-50 adds patches and
// chord memories. From the units' own operating systems, run in an emulator; docs/devices/roland-alphajuno.md.
//
// - Each setting has its own message (IPR), the whole sound another (APR): both change what is being played, never the memory.
// - The units answer no request. A sound chosen on the panel is sent by the unit (when its settings say so) and shown here; the
//   memory comes and goes as a one-way bulk dump started on the panel.
// - A bulk dump may hold any number of places from any place on, so one sound can be stored alone; a message for a place past
//   the last makes the unit end its load.
import { compatibleIds } from '../../core/mainlib/compatible.js';
import { firmwarePresets, withFirmware } from './firmware-presets.js';
import * as M from './roland-alphajuno-data.js';

const { G, PG, KIND, upTo } = M;
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const pc = (ctx, n) => [0xc0 | chOf(ctx), n];
const place = (i) => M.number(i);
const word = (kind, d) => (kind === 'chord' ? M.chordWord(d) : M.getName(d, kind === 'tone' ? 36 : 13));
/** The cards in the order of the PG-300, its choices over its sliders. */
const rows = (group, ...lists) => ({ group, rows: lists.map((keys) => ({ label: '', keys })) });
const PG300 = [
  rows(G.dco, ['range', 'pulse'], ['saw', 'sub'], ['subLevel', 'pw', 'pwmRate']), rows(G.bend, ['dcoEnvMode'], ['dcoLfo', 'dcoEnv', 'dcoAftr', 'bend']),
  rows(G.noise, ['noise', 'hpf']), rows(G.vcf, ['vcfEnvMode'], ['cutoff', 'reso', 'vcfLfo', 'vcfEnv', 'vcfKybd', 'vcfAftr']),
  rows(G.vca, ['vcaEnvMode'], ['level', 'vcaAftr']), rows(G.lfo, ['lfoRate', 'lfoDelay']), rows(G.env, ['t1', 'l1', 't2', 'l2', 't3', 'l3', 't4', 'envKybd']), rows(G.chorus, ['chorus'], ['chorusRate']),
];
const PATCH_CARDS = [rows(PG.tone, ['tone'], ['volume']), rows(PG.play, ['assign', 'chord'], ['porta'], ['monoBend', 'portaTime', 'mod']), rows(PG.range, ['low', 'high'], ['shift', 'detune']), { group: PG.midi }];

/** The definition of one model; mks: the module, with patches and chord memories. */
export function makeAlphaJuno({ id, name, mks = false }) {
  const NAME = name;
  // the groups of the memory: [object, bank, its name on the display (MKS-50), first number]
  const GROUPS = mks ? [['tone', 0, 'T-a'], ['tone', 1, 'T-b'], ['patch', 0, 'P-A'], ['patch', 1, 'P-B'], ['chord', 0, 'CM']] : [['tone', 0, '']];
  const groupOf = (kind, bank) => GROUPS.find(([k, b]) => k === kind && b === bank);
  const places = (kind, bank) => (kind === 'chord' ? 'chord memories 01-16' : `${kind}s ${mks ? (kind === 'tone' ? 'ab' : 'AB')[bank] : 'M-'}11 to ${mks ? (kind === 'tone' ? 'ab' : 'AB')[bank] : ''}88`);
  const label = (kind, bank, i) => (kind === 'chord' ? String(i + 1).padStart(2, '0') : mks ? (kind === 'tone' ? M.mksTone : M.mksPatch)(64 * bank + i) : `${bank ? 'P' : 'M'}-${place(i)}`);
  const dumpSteps = (kind, bank) => (mks ? `choose Bulk*Dump (with the star) [${groupOf(kind, bank)[2]}] and start it` : 'hold WRITE and the data transfer button and press number 1 (the screen shows Bulk Dump MIDI.o)');
  const loadSteps = (kind, bank) => (mks ? `choose Bulk*Load (with the star) [${groupOf(kind, bank)[2]}] and start it, so that it shows -Run-` : 'hold WRITE and the data transfer button and press number 2, so that it shows Bulk Load MIDI.o');

  const states = new WeakMap();
  /** copies: what the unit sent (or got from here), by kind and bank; waiting: a dump asked for. */
  const stateOf = (x) => { const key = x?.loadedKeys ?? x?.loaded ?? x; if (!states.has(key)) states.set(key, { copies: new Map(), waiting: new Map() }); return states.get(key); };
  const copyOf = (x, kind, bank) => stateOf(x).copies.get(`${kind}${bank}`);

  // ---------------------------------------------------------------- the presets of the Alpha Junos: only in their EPROM
  const fw = mks ? null : firmwarePresets({ id, unit: NAME, what: 'preset tones', file: `the ${NAME}'s program EPROM (16 KB)`, size: M.PRESETS * 31, find: M.findPresets });
  const preset = (i) => { const t = fw?.tables(); return t ? M.unpackTone(t.subarray(31 * i, 31 * i + 31)) : null; };

  // ---------------------------------------------------------------- reading: the unit sends when its panel says so
  function listen(api, kind, bank) {
    const s = stateOf(api.g), key = `${kind}${bank}`;
    if (!s.waiting.has(key)) s.waiting.set(key, hear(api, kind, bank).then((items) => { s.copies.set(key, items); api.g.emit?.('names', kind); return items; }).finally(() => s.waiting.delete(key)));
    return s.waiting.get(key);
  }
  function hear(api, kind, bank, first = 120000, next = 4000) {
    const tr = api.g?.transport, K = KIND[kind], how = `On the ${NAME}: ${dumpSteps(kind, bank)}.`;
    if (!tr?.on) return Promise.reject(new Error('No MIDI input is open to receive the memory.'));
    api.toast?.(how, 'info', 20000);
    return new Promise((resolve, reject) => {
      const got = new Map();
      let off = null, timer = null;
      const stop = () => { clearTimeout(timer); off?.(); };
      const wait = (ms, text) => { clearTimeout(timer); timer = setTimeout(() => { stop(); reject(new Error(text)); }, ms); timer.unref?.(); };
      wait(first, `Nothing arrived. ${how}`);
      off = tr.on('sysex', (raw) => {
        const x = M.isOwn(raw) && M.parse(raw);
        if (x?.op !== 'bulk' || x.kind !== kind) return;
        x.items.forEach((d, i) => got.set(x.first + i, d));
        if (got.size >= K.group) { stop(); resolve(upTo(K.group).map((i) => got.get(i))); } else wait(next, `Only ${got.size} of ${K.group} arrived. Nothing was changed. ${how}`);
      });
      if (tr.sim?.panel && typeof tr._reply === 'function') tr.sim.panel(kind, bank).forEach((m) => tr._reply(m, 60)); // demo mode: as if the buttons were pressed
    });
  }
  /** The sound chosen next on the unit's panel: the unit sends it. */
  function hearChosen(api, kind) {
    const tr = api.g?.transport, what = kind === 'tone' ? 'tone' : kind === 'patch' ? 'patch' : 'chord memory';
    const setting = mks ? { tone: 'TX TONE APR', patch: 'TX PATCH APR', chord: 'TX C.M. APR' }[kind] : 'MIDI EXCL';
    if (!tr?.on) return Promise.reject(new Error('No MIDI input is open.'));
    api.toast?.(`Choose the ${what} on the ${NAME} now: it sends it when ${setting} is ON.`, 'info', 15000);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { off?.(); reject(new Error(`Nothing arrived. The ${NAME} sends a ${what} when it is chosen on its panel and ${setting} is ON.`)); }, 60000);
      timer.unref?.();
      const off = tr.on('sysex', (raw) => { const x = M.isOwn(raw) && M.parse(raw); if (x?.op === 'apr' && x.kind === kind) { clearTimeout(timer); off(); resolve(x.data); } });
      if (tr.sim?.panelChoice && typeof tr._reply === 'function') tr._reply(tr.sim.panelChoice(kind), 200);
    });
  }

  // ---------------------------------------------------------------- one kind of sound: what its page shares
  const page = (kind) => {
    const K = KIND[kind], noun = kind === 'chord' ? 'chord memory' : kind;
    return {
      key: kind, size: K.size, autoLoad: false, fetchOnOpen: false, name: (d) => word(kind, d), fetch: (api) => hearChosen(api, kind),
      sendParam: (p, _v, d, ctx) => (kind === 'chord' ? M.aprMsg(chOf(ctx), kind, d) : M.iprMsg(chOf(ctx), kind, p.offset, d[p.offset])),
      sendAll: { label: 'Send', title: `Play it on the ${NAME} without storing it`, build: (d, ctx) => M.aprMsg(chOf(ctx), kind, d) },
      receive: (raw, d) => {
        const x = M.isOwn(raw) && M.parse(raw);
        if (!x || x.kind !== kind) return null;
        if (x.op === 'apr') return x.data;
        const mine = x.op === 'ipr' ? x.changes.filter(([n]) => n < K.size - (kind === 'chord' ? 0 : 10)) : [];
        if (!mine.length) return null;
        const out = Uint8Array.from(d);
        for (const [n, v] of mine) out[n] = v;
        return K.tidy(out);
      },
      toSyx: (d, ctx) => M.aprMsg(chOf(ctx), kind, d),
      fromSyx: (msgs) => { for (const m of msgs) { const x = M.parse(m); if (x?.kind === kind && (x.data || x.items?.length)) return x.data ?? x.items[0]; } return null; },
      ...(kind === 'chord' ? {} : {
        nameField: {
          length: M.NAME, chars: M.CHARS, get: (d) => M.getName(d, K.size - 10), set: (d, t) => M.setName(d, K.size - 10, t), send: (d, ctx) => M.aprMsg(chOf(ctx), kind, d),
          help: 'Up to 10 letters, numbers, spaces and "-".',
        },
      }),
      slots: {
        count: K.group, slotLabel: (b, i) => label(kind, b, i), name: (d) => word(kind, d), namesOnOpen: false, needs: 'reply', storeNeeds: 'sysex',
        names: (b, ctx) => copyOf(ctx, kind, b)?.map((d) => word(kind, d)) ?? null,
        scanBank: async (api, b, onName) => { (await listen(api, kind, b)).forEach((d, i) => onName(i, word(kind, d))); },
        scanNote: (b) => `After this, on the ${NAME}: ${dumpSteps(kind, b)}. It takes ${kind === 'chord' ? 'a second' : '8 seconds'}.`,
        fetch: async (api, b, i) => Uint8Array.from((copyOf(api.g, kind, b) ?? await listen(api, kind, b))[i]),
        store: (b, i, ctx, d) => {
          const all = copyOf(ctx, kind, b), x = K.tidy(d);
          if (all) all[i] = x;
          // the chords only load from the first on, all in one message
          return kind === 'chord' ? (all ? M.bulkOf(chOf(ctx), kind, all) : null) : [M.bulkMsg(chOf(ctx), kind, i, [x]), M.endMsg(chOf(ctx), kind)];
        },
        storeQuestion: (b, i) => `First, on the ${NAME}: ${loadSteps(kind, b)}. Then press Store: it replaces ${noun} ${label(kind, b, i)}${kind === 'chord' ? ' and sends the others back as they were read' : ' only'}, and the screen shows END. Memory protect must be off.`,
      },
    };
  };

  const tonePage = page('tone');
  const tone = {
    ...tonePage, page: 'Tone', icon: '◆', label: 'Tone', init: M.initTone, params: M.PARAMS, cols: 3, layout: PG300,
    groupInfo: { [G.env]: { note: 'One envelope for pitch, filter and volume: T are times, L are levels, L3 is held.', envelope: { times: ['t1', 't2', 't3', 't4'], levels: ['l1', 'l2', 'l3', 0], sustain: 2, start: 0 }, wide: true } },
    note: 'Every change is heard at once and stays out of the memory until you store it.',
    generator: true,
    slots: {
      ...tonePage.slots, label: 'Tones', banks: mks ? [[0, 'Group a'], [1, 'Group b']] : [[0, 'Memory'], [1, 'Preset']],
      ...(mks ? {} : {
        writable: (b) => b === 0,
        readable: (b) => b === 0 || !!fw.tables(),
        names: (b, ctx) => (b ? (fw.tables() ? upTo(64).map((i) => word('tone', preset(i))) : upTo(64).map(() => '')) : tonePage.slots.names(b, ctx)),
        fetch: async (api, b, i) => { if (!b) return tonePage.slots.fetch(api, b, i); const d = preset(i); if (!d) throw new Error(`The ${NAME} does not send its presets in a dump. Choose one on its panel, or use Load from firmware.`); return d; },
      }),
      recall: (b, i, ctx) => (mks ? M.iprMsg(chOf(ctx), 'patch', 0, 64 * b + i) : pc(ctx, 64 * b + i)),
      note: (b) => (!mks && b ? `Presets are not in the dump. Choosing one on the panel shows it here; Load from firmware reads them all from a file.`
        : `Read names: ${dumpSteps('tone', b)}. ${mks ? 'Play puts the tone into the patch being played.' : ''}`.trimEnd()),
    },
    toCommon: M.toCommon, fromCommon: M.fromCommon,
  };

  const objects = [tone];
  if (mks) {
    const patchPage = page('patch'), chordPage = page('chord');
    objects.unshift({
      ...patchPage, page: 'Patch', icon: '▤', label: 'Patch', init: M.initPatch, cols: 2, namesFrom: ['tone'], generator: false,
      params: M.patchParams(toneName),
      layout: PATCH_CARDS,
      groupInfo: { [PG.play]: { note: 'c.m. plays the chord memory chosen here from one key.' } },
      note: 'A patch is a tone with how it is played. Edit the tone itself on the Tone page.',
      slots: { ...patchPage.slots, label: 'Patches', banks: [[0, 'Group A'], [1, 'Group B']], recall: (b, i, ctx) => pc(ctx, 64 * b + i), note: (b) => `Read names: ${dumpSteps('patch', b)}.` },
      ...M.native('patch', M.initPatch, 'the whole patch (its tone is a number: it plays what the MKS-50 has there)'),
    });
    objects.push({
      ...chordPage, page: 'Chord memory', icon: '♪', label: 'Chord memory', init: M.initChord, params: M.CHORD_PARAMS, cols: 1, generator: false, mainlib: false,
      note: 'Up to six notes for one key. A change goes into the chord memory of the patch being played; heard while its Assign Mode is c.m.',
      slots: {
        ...chordPage.slots, label: 'Chord memories', banks: [[0, 'Chord memories']], writable: () => true,
        store: (b, i, ctx, d) => { if (!copyOf(ctx, 'chord', b)) throw new Error('Read the chord memories first (Read names): the MKS-50 only takes all 16 together.'); return chordPage.slots.store(b, i, ctx, d); },
        recall: (_b, i, ctx) => M.iprMsg(chOf(ctx), 'patch', 11, i),
        note: () => `Read names: ${dumpSteps('chord', 0)}. The MKS-50 only takes all 16 together, so read them before storing one.`,
      },
      ...M.native('chord', M.initChord, 'the whole chord'),
    });
  } else {
    objects.push({
      key: 'playing', page: 'Playing', icon: '♪', label: 'Playing', size: 2, init: () => Uint8Array.from([32, 20]), autoLoad: false, mainlib: false, generator: false, name: () => '',
      params: [
        { key: 'mod', label: 'MOD SENS', group: 'Playing', offset: 0, size: 1, min: 0, max: 127, control: 'fader', help: 'How much the modulation wheel does.' },
        { key: 'porta', label: 'PORTAMENTO', group: 'Playing', offset: 1, size: 1, min: 0, max: 127, control: 'fader', help: 'The portamento time.' },
      ],
      note: `The ${NAME} never sends these two: they show what was last set here. It keeps them until it is switched off.`,
      sendParam: (p, v, _d, ctx) => M.iprMsg(chOf(ctx), 'tone', 0x2e + p.offset, v),
      sendAll: { label: 'Send', title: 'Send both', build: (d, ctx) => [0, 1].map((n) => M.iprMsg(chOf(ctx), 'tone', 0x2e + n, d[n])) },
    });
  }
  /** A tone's name when its group was read (from the copy, or as the slot list remembers it). */
  function toneName(ctx, v) { const d = ctx && copyOf(ctx, 'tone', v >> 6)?.[v & 63]; return d ? word('tone', d) : ctx?.names?.tone?.get?.(`${v >> 6}:${v & 63}`) ?? ''; }

  // ---------------------------------------------------------------- the unit's side of the messages, for demo mode
  function simulate() {
    const WORDS = ['Soft', 'Wide', 'Slow', 'Glass', 'Warm', 'Deep', 'Bright', 'Hollow'], NOUNS = ['Pad', 'Bass', 'Brass', 'Lead', 'Keys', 'Reso', 'Str', 'Org'];
    const vary = (i) => M.makeTone({ saw: i % 3 === 1 ? 0 : 1 + (i % 5), pulse: i % 3 === 1 ? 1 + (i % 3) : 0, sub: i % 6, subLevel: (i >> 1) % 4, range: 1 + (i % 2), pw: (i * 13) % 110, pwmRate: (i * 7) % 90, cutoff: 30 + (i * 11) % 90, reso: (i * 9) % 80, vcfEnv: (i * 17) % 100, t1: (i % 5) * 12, t2: 30 + i % 40, l2: 60 + i % 60, l3: 40 + (i * 3) % 80, t4: 10 + (i * 5) % 60, chorus: i & 1, vcaEnvMode: i % 2 ? 2 : 0 }, `${WORDS[i & 7]} ${NOUNS[i >> 3 & 7]}`);
    const st = { ch: 0, tone: upTo(mks ? 128 : 64).map(vary), patch: upTo(128).map((i) => M.setName(Object.assign(M.initPatch(), { 0: i, 11: i & 15 }), 13, `Demo ${M.mksPatch(i)}`)), chord: upTo(16).map((i) => M.tidyChord([60, 60 + 3 + (i & 1), 67, i > 7 ? 70 + (i & 1) : M.OFF, M.OFF, M.OFF])), at: 0, play: [32, 20] };
    const load = (n) => { st.at = n; if (mks) { st.now = { patch: st.patch[n].slice(), tone: st.tone[st.patch[n][0]].slice(), chord: st.chord[st.patch[n][11]].slice() }; } else st.now = { tone: (n < 64 ? st.tone[n] : vary(n)).slice() }; };
    load(0);
    return {
      state: st,
      panel: (kind, bank) => M.bulkOf(st.ch, kind, st[kind].slice(64 * bank, 64 * bank + KIND[kind].group)).map((m) => Uint8Array.from(m)),
      panelChoice: (kind) => Uint8Array.from(M.aprMsg(st.ch, kind, st.now[kind])),
      handle(b) {
        if (b[0] === (0xc0 | st.ch)) { load(b[1]); return null; }
        const x = M.isOwn(b) && b[3] === st.ch && M.parse(b);
        if (!x || !(mks || x.kind === 'tone')) return null;
        if (x.op === 'apr') st.now[x.kind] = x.data;
        else if (x.op === 'ipr') for (const [n, v] of x.changes) {
          if (!mks && n >= 0x2e) { st.play[n - 0x2e] = v; continue; }
          st.now[x.kind][n] = v; st.now[x.kind] = KIND[x.kind].tidy(st.now[x.kind]);
          if (x.kind === 'patch' && n === 0) st.now.tone = st.tone[v].slice();
          if (x.kind === 'patch' && n === 11) st.now.chord = st.chord[v & 15].slice();
        } else x.items.forEach((d, i) => { st[x.kind][x.first + i] = d; }); // as if the first group had been chosen on the panel
        return null;
      },
    };
  }

  // ---------------------------------------------------------------- monitor text, library
  const channel = (raw) => ` (channel ${(raw[3] & 15) + 1})`;
  const span = (x) => { const at = (i) => (x.kind === 'chord' ? String(i + 1).padStart(2, '0') : place(i)); const a = at(x.first), b = at(x.first + x.items.length - 1); return `${x.kind === 'chord' ? 'chord memory' : x.kind} ${a === b ? a : `${a} to ${b}`}`; };
  const describe = (raw) => {
    if (!M.isOwn(raw)) return null;
    const x = M.parse(raw), ch = channel(raw);
    if (x?.op === 'apr') return `${NAME} ${x.kind} "${word(x.kind, x.data)}"${ch}`;
    if (x?.op === 'ipr') { const list = { tone: M.PARAMS, patch: M.patchParams(), chord: M.CHORD_PARAMS }[x.kind]; return `${NAME} ${x.changes.map(([n, v]) => `${{ 0x2e: 'MOD SENS', 0x2f: 'PORTAMENTO', 0x30: 'tone modify' }[x.kind === 'tone' ? n : -1] ?? list.find((p) => p.offset === n)?.label ?? `setting ${n}`} ${v}`).join(', ')}${ch}`; }
    if (x?.op === 'bulk') return x.end ? `${NAME} end of a load${ch}` : `${NAME} memory: ${span(x)}${ch}`;
    const word2 = { 0x40: 'wants to send', 0x41: 'request', 0x42: 'data', 0x43: 'acknowledge', 0x45: 'end of data', 0x4e: 'error', 0x4f: 'rejected' }[raw[2]];
    return `${NAME} ${word2 ? `bulk dump with handshake: ${word2}` : 'message'}${ch}`;
  };
  /** Dump messages do not say which group they hold: in one file the second time a place comes it is the second group. */
  const libraryItems = (msgs) => {
    const seen = new Map();
    return msgs.flatMap((m, k) => {
      const x = M.parse(m);
      if (!x || !(mks || x.kind === 'tone')) return [];
      if (x.op === 'apr') return [{ key: String(k), label: `${x.kind[0].toUpperCase()}${x.kind.slice(1)}`, name: word(x.kind, x.data), object: x.kind, data: x.data, msgs: [m] }];
      return (x.items ?? []).map((data, i) => {
        const at = x.first + i, key = `${x.kind}${at}`, bank = Math.min(seen.get(key) ?? 0, mks && x.kind !== 'chord' ? 1 : 0);
        seen.set(key, bank + 1);
        return { key: `${k}-${i}`, label: `${x.kind === 'chord' ? 'Chord memory' : x.kind === 'tone' ? 'Tone' : 'Patch'} ${label(x.kind, bank, at)}`, name: x.kind === 'chord' ? '' : word(x.kind, data), object: x.kind, data, msgs: [M.aprMsg(0, x.kind, data)] };
      });
    });
  };
  const isBulk = (raw) => { const x = M.parse(raw); return x?.op === 'bulk' && !!x.items.length; };
  const usable = (raw) => { const x = M.parse(raw); return !!x && (mks || x.kind === 'tone'); };

  const def = {
    simulate,
    coverage: `Edits all 36 settings of a tone and its name${mks ? ', patches and chord memories,' : ''} live. The ${NAME} sends its memory only from its panel: the editor says what to press. From its own operating system; checked against that running in an emulator, not on a real ${NAME}.`,
    sysex: { manufacturer: [0x41] },
    deviceId: false, identity: false, // the messages carry the MIDI channel; no answer to an identity request or a data request
    deviceIds: compatibleIds(id),
    gapAfter: (b) => (b[0] === 0xf0 && b[2] === 0x37 ? 60 : b[0] === 0xf0 && b[2] === 0x35 ? 20 : b[0] === 0xf0 ? 4 : (b[0] & 0xf0) === 0xc0 ? 20 : 0),
    unitSetup: mks ? [
      { name: 'MIDI CHANNEL', value: 'the channel chosen here', where: 'In the list that starts with TUNE', required: true, need: 'everything this editor does.' },
      { name: 'MIDI EXCL', value: 'ON', where: 'A setting of each patch, with its other parameters', required: true, need: 'editing from here.', more: 'The patches of the factory have it ON. The Patch page shows it too, but cannot switch it on again once it is off.' },
      { name: 'TX PATCH APR, TX TONE APR', value: 'ON', where: 'In the list that starts with TUNE', need: 'showing here what you choose on the MKS-50.', more: 'They are OFF when it leaves the factory. TX C.M. APR does the same for the chord memory.' },
      { name: 'MEM. PROTECT', value: 'OFF', where: 'In the list that starts with TUNE', need: 'storing.' },
    ] : [
      { name: 'MIDI CH', value: 'the channel chosen here', where: 'MIDI FUNC. button, until the screen shows it', required: true, need: 'everything this editor does.' },
      { name: 'MIDI EXCL', value: 'ON', where: 'MIDI FUNC. button, until the screen shows it, then the dial', required: true, need: 'editing from here, and showing what you choose on the panel.', more: 'It is OFF when it leaves the factory. To keep it past switching off, hold WRITE and press MIDI FUNC. while it shows.' },
      { name: 'Memory protect', value: 'OFF', need: 'storing.', more: 'The screen shows "Memory Protected" while it is on.' },
    ],
    recognise: usable, isOwn: M.isOwn, isRequest: (raw) => raw[2] === 0x41 && M.isOwn(raw),
    panelDump: mks ? { text: 'send Bulk*Dump (with the star) of [T-a], [T-b], [P-A], [P-B] and [CM ] in this order', quiet: 60000, expect: 65 } : { text: dumpSteps('tone', 0), quiet: 4000, expect: 16 },
    describe, libraryItems,
    rewriteOnSend: (raw, ctx) => (usable(raw) ? [Uint8Array.from(raw, (v, i) => (i === 3 ? chOf(ctx) : v))] : null),
    skipOnSend: (raw) => (M.isOwn(raw) && !usable(raw) ? (M.parse(raw) ? `only the MKS-50 has ${M.parse(raw).kind === 'patch' ? 'patches' : 'chord memories'}` : 'part of a dump with handshake') : null),
    sendQuestion: (msgs, ctx) => {
      const list = msgs.filter(isBulk).map(M.parse);
      if (!list.length) return null;
      for (const k of [...stateOf(ctx).copies.keys()]) if (list.some((x) => k.startsWith(x.kind))) stateOf(ctx).copies.delete(k); // no longer what the unit holds
      const n = (k) => list.filter((x) => x.kind === k).reduce((s, x) => s + x.items.length, 0), parts = ['tone', 'patch', 'chord'].filter(n).map((k) => `${n(k)} ${k}${n(k) > 1 ? (k === 'patch' ? 'es' : 's') : ''}`);
      return `This replaces ${parts.join(' and ')} in the memory of the ${NAME}, which cannot be read back first. On the ${NAME}: ${mks ? 'choose Bulk*Load (with the star) and the group these belong to, and start it. It takes one group each time: send each group by itself' : loadSteps('tone', 0)}. Go on?`;
    },
    objects,
    midiNotes: mks ? [
      'Program change 1-64 chooses patches A11-A88, 65-128 B11-B88.',
      'Controllers 1 modulation, 5 portamento time, 7 volume, 64 hold, 65 portamento; pitch bend, channel pressure; RPN 0 the bender range in mono; 123-127 all notes off, omni, mono, poly.',
      'Which of these a patch takes is set in the patch (MIDI messages taken).',
    ] : [
      'Program change 1-64 chooses the memory M-11 to M-88, 65-128 the presets P-11 to P-88.',
      'Controllers 1 modulation, 5 portamento time, 7 volume, 64 hold, 65 portamento; pitch bend, channel pressure; 122, 123-127 local, all notes off, omni, mono, poly.',
      'Each of these can be switched off with the MIDI FUNC. button.',
    ],
    _test: { stateOf, listen, hearChosen, fw },
  };
  if (fw) withFirmware(def, fw, ['tone']);
  return def;
}

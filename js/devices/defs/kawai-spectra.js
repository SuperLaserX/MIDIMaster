// Kawai Spectra KC10 synthesizer (1990), from its owner's manual only (docs/devices/kawai-spectra.md): 32 singles, 16 multis and the keys of the drum section.
// The unit has no edit buffer over MIDI: every dump goes into its memory, so a change is heard after Store.
import { toast } from '../../core/ui/dom.js';
import * as BASE from './kawai-spectra-data.js';
import { spectraTranslate } from './kawai-spectra-translate.js';

/** unit: the name; lists: its own names and settings (spectraLists); own: what replaces parts of the definition. The XS-1 is the same synthesizer without keys: kawai-xs1.js. */
export function spectra({ id, unit, lists = {}, own = {} }) {
  const K = { ...BASE, ...lists }, T = spectraTranslate(K, { family: id, name: unit });
  const state = { len: K.xs1 ? K.SIZES.single : null }, upTo = (n) => Array.from({ length: n }, (_, i) => i), u8 = (d) => Uint8Array.from(d), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
  const NAMES = { single: 'Single', multi: 'Multi', drum: 'Drum section' }, P = { single: K.singleParams(), multi: K.multiParams(), drum: K.drumParams() }, INIT = { single: K.initSingle, multi: K.initMulti, drum: K.initDrum };
  const label = (object, i) => (object === 'single' ? K.singleText(64 + i) : object === 'multi' ? K.multiText(i) : 'Drums'), textOf = (x) => (x.object === 'drum' ? NAMES.drum : `${NAMES[x.object]} ${label(x.object, x.slot)}`);
  const nameOf = (x) => (x.object === 'single' ? K.waveOf(x.data) : x.object === 'multi' ? K.multiName(x.data) : '');
  const take = (raw) => { const x = K.decode(raw); if (x?.len) state.len = x.len; return x; }, one = (object, i) => (raw) => { const x = K.decode(raw); return raw[3] === 0x20 && x?.items.length === 1 && x.items[0].object === object && x.items[0].slot === i; };
  const read = (api, object, i) => api.request(K.request(object, i, api.ctx), one(object, i), (raw) => take(raw).items[0].data);
  const select = (object, i, ctx) => [0xc0 | K.channel(ctx), K.FIRST[object] + i], build = (object, d, i, ctx) => K.buildOne(object, u8(d), i, ctx, state.len ?? undefined);

  const make = (object, o) => ({
    key: object, label: NAMES[object], size: K.SIZES[object], init: INIT[object], params: P[object], notLive: true, cols: 3,
    toSyx: (d, ctx) => build(object, d, 0, ctx), fromSyx: (msgs) => { for (const m of msgs) { const x = K.decode(m)?.items.find((y) => y.object === object); if (x) return x.data; } return null; },
    slots: {
      label: object === 'drum' ? NAMES.drum : `${NAMES[object]}s`, banks: [[0, 'Memory']], count: K.COUNTS[object], slotLabel: (_b, i) => label(object, i), name: (d) => nameOf({ object, data: d }),
      ...(object === 'drum' ? {} : { autoNames: [0], recall: (_b, i, ctx) => select(object, i, ctx), scanBank: async (api, _b, onName) => { for (const x of await api.request(K.requestBank(object, api.ctx), (raw) => { const l = K.decode(raw)?.items; return raw[3] === 0x21 && l?.[0].object === object; }, (raw) => take(raw).items)) onName(x.slot, nameOf(x)); } }),
      fetch: async (api, _b, i) => { const d = await read(api, object, i); if (object !== 'drum') { api.send(select(object, i, api.ctx)); await wait(api.g?.demo ? 10 : 200); } return d; },
      store: (_b, i, ctx, d) => (object === 'drum' ? build(object, d, i, ctx) : [build(object, d, i, ctx), select(object, i, ctx)]),
      note: object === 'drum' ? 'The unit keeps one drum section.' : `Edit reads the ${object} and selects it on the ${unit}.`,
    },
    ...o,
  });
  const drumByKey = new Map(P.drum.map((p) => [p.key, p]));
  const objects = [
    make('single', { page: 'Single', icon: '◆', name: K.waveOf, note: `The ${unit} plays a change after you store it. It has no names: the list shows the wave.`, toCommon: T.singleToCommon, fromCommon: T.singleFromCommon }),
    make('multi', {
      page: 'Multi', icon: '☰', name: K.multiName, namesFrom: ['single'], cols: 1, sections: [{ key: 'all', label: 'All sections' }, ...[1, 2, 3, 4].map((n) => ({ key: `s${n}`, label: `Section ${n}` }))], sectionLabel: 'Section',
      multi: {
        tab: 'all', label: 'Sections', count: 4, section: (i) => `s${i + 1}`, partLabel: (i) => `Section ${i + 1}`, on: (i, d) => !!(d[i * 10] & 3),
        columns: [{ label: 'Plays', params: ['Plays'] }, { label: 'Single', params: ['Single'], role: 'patch' }, { label: 'Channel', params: ['Receive channel'], role: 'channel' }, { label: 'Level', params: ['Level'], role: 'level' }, { label: 'Tune', params: ['Tune'] }, { label: 'Transpose', params: ['Transpose'], role: 'keyShift' }, { label: 'Keys', params: ['Lowest key', 'Highest key'] }],
        note: K.xs1 ? 'Up to four singles, split or layered. Keep them off the channel of the drum section (6-2).' : 'Up to four singles, split or layered. Channel 10 plays the drum section only.',
      },
      note: `The ${unit} plays a change after you store it.`, toCommon: T.multiToCommon, fromCommon: T.multiFromCommon,
    }),
    make('drum', {
      page: 'Drums', icon: '▦', name: () => '', mainlib: false, generator: false, sections: [{ key: 'keys', label: 'Keys' }, { key: 'common', label: 'Volume' }],
      kit: {
        label: 'Keys', section: 'keys', octave: -2, columns: [{ key: 'sound', label: 'Sound', help: 'The manual has no list of the 32 sound numbers. Read the drums first: each key then shows its number' }, { key: 'level', label: 'Level', help: '0-31' }],
        maps: () => [{ key: 'kit', label: 'C1 to G3', title: 'The 32 keys of the drum section, with their instruments from the factory', kit: { label: NAMES.drum, title: NAMES.drum, notes: K.DRUMS.map((t, k) => ({ note: K.FIRST_KEY + k, label: t })) } }],
        param: (_m, col, note) => drumByKey.get(`k${note - K.FIRST_KEY}.${col}`), channel: () => 9, playTitle: `Play the key on the ${unit}`,
      },
      note: `The names are the instruments from the factory. The ${unit} plays a change after you store it.`,
    }),
  ];

  /** The bytes of a single differ inside the manual (24 or 25): before the first store the unit shows which it uses. */
  async function beforeWrite(api, msgs, { tell = toast } = {}) {
    const has = msgs.map(K.decode).filter((x) => x?.len); if (!has.length || state.len) return true;
    try { await read(api, 'single', 0); } catch (e) { throw new Error(`The ${unit} did not answer. The editor must read a single before it stores one. ${e?.message ?? ''}`.trim()); }
    if (has.every((x) => x.len === state.len)) return true;
    tell(`The ${unit} uses the other form of a single. Store again: the editor now sends that form.`, 'info', 9000); return false;
  }

  function simulate(len = K.SIZES.single) {
    const mem = { single: upTo(32).map((i) => { const d = K.initSingle(); d[1] = (i * 4) & 127; return d; }), multi: upTo(16).map((i) => { const d = K.initMulti(); d[1] = i * 4; d[11] = i * 4 + 1; if (i & 1) d[10] = 3; return d; }), drum: [K.initDrum()] };
    return {
      mem, handle(raw) {
        if (raw[0] !== 0xf0) return []; if (!K.isOwn(raw)) return null; const [fn, s1, s2] = [raw[3], raw[6], raw[7]], object = s1 ? 'drum' : s2 >= 96 ? 'multi' : 'single', i = s2 - K.FIRST[object];
        if (fn === 0) return mem[object][i] ? [K.buildOne(object, mem[object][i], i, {}, len)] : []; if (fn === 1) return [K.buildBank(object, mem[object], {}, len)]; if (fn === 2) return [K.buildAll(mem, {}, len)];
        const x = K.decode(raw); if (x && (!x.len || x.len === len)) for (const y of x.items) mem[y.object][y.slot] = u8(y.data); return [];
      },
    };
  }

  const step = (object, seconds) => ({ label: object === 'drum' ? 'Drum section' : `${K.COUNTS[object]} ${object}s`, bytes: (ctx) => K.requestBank(object, ctx), accept: (raw) => { const x = take(raw); return x?.items.length === K.COUNTS[object] && x.items[0].object === object; }, expect: 1, gap: 100, timeout: 4000, seconds });
  const whole = ({ items: l }) => (l.length === 1 ? `${textOf(l[0])}${nameOf(l[0]) ? `: ${nameOf(l[0])}` : ''}` : l.length > 32 ? 'All singles, multis and drums' : `${l.length} ${l[0].object}s`);
  return {
    fromDocs: true,
    coverage: `Reads, edits and stores the 32 user singles, the 16 multis and the drum keys of the ${unit}. Made from its manual, not checked on a unit. The rhythm, arpeggiator and SYSTEM settings have no MIDI message.`,
    sysex: { manufacturer: [0x40], deviceIdDefault: 0 }, identity: false, minGap: 5,
    gapAfter: (b) => (!K.isOwn(b) ? 0 : b[3] === 0x20 ? 100 : b[3] > 0x20 ? 400 : 0), // no times in the manual: ours, on the slow side
    unitSetup: [
      { name: 'RECEIVE EXCLUSIVE (4-7)', value: '1 (on)', where: 'SYSTEM, then MIDI RCV until 4-7', need: 'everything this editor reads and sends.', required: true },
      { name: 'RECEIVE CHANNEL (4-1)', value: 'the device ID set here, plus 1', where: 'SYSTEM, then MIDI RCV until 4-1', need: 'everything this editor reads and sends.', required: true, more: 'Device ID 0 is channel 1. The unit has no channel 10 here.' },
      { name: 'RECEIVE PROGRAM CHANGE (4-3)', value: '1 (NORM)', where: 'SYSTEM, then MIDI RCV until 4-3', need: 'the sound you select here to play there.', required: true },
    ],
    recognise: (raw) => K.decode(raw) !== null, isOwn: K.isOwn, isRequest: K.isRequest, simulate, beforeWrite,
    describe: (raw) => { if (!K.isOwn(raw)) return null; const x = K.decode(raw); return x ? whole(x) : K.isRequest(raw) ? 'Dump request' : 'Not a whole dump'; },
    libraryItems: (msgs, ctx) => msgs.flatMap((m, i) => { const x = K.decode(m); return (x?.items ?? []).map((y, k) => ({ key: `${i}:${k}`, label: textOf(y), name: nameOf(y), object: y.object, data: y.data, msgs: [K.buildOne(y.object, y.data, y.slot, ctx, x.len ?? undefined)] })); }),
    sendQuestion: (msgs) => { const l = msgs.map(K.decode).filter(Boolean); return l.length ? { title: `Replace in the memory of the ${unit}`, ok: 'Replace', text: `This replaces ${[...new Set(l.map(whole))].slice(0, 8).join(', ')}${l.length > 8 ? ' and more' : ''} on the ${unit}.` } : null; },
    tidySend: (msgs, ctx) => msgs.map((m) => { if (!K.isOwn(m)) return m; const out = Array.from(K.withLength(m, state.len)); out[2] = K.channel(ctx); return out; }),
    skipOnSend: (raw) => (!K.isOwn(raw) || K.decode(raw) ? null : 'a request or a damaged dump'),
    fullDump: [step('single', 0.3), step('multi', 0.3), step('drum', 0.1)],
    requests: [{ label: '32 singles', bytes: (ctx) => K.requestBank('single', ctx) }, { label: '16 multis', bytes: (ctx) => K.requestBank('multi', ctx) }, { label: 'Drum section', bytes: (ctx) => K.requestBank('drum', ctx) }],
    midiNotes: ['Program changes 0 to 63 choose a preset single, 64 to 95 one of yours, 96 to 111 a multi.', 'Channel 10 always plays the drum section, notes 36 to 67. Program changes 0 to 35 there choose a rhythm pattern.', 'Volume is controller 7. The bend range (0 to 7 semitones) is RPN 0 with data entry.', 'Clock, Start and Stop go out with the rhythm.'],
    objects, _test: { state, K }, ...own,
  };
}

export default spectra({ id: 'kawai-spectra', unit: 'KC10' });

// Yamaha Electone HS-8, with HS-4, HS-5, HS-6 and HS-7 (one program for all five): registrations, FM voices, backups of the rest.
// From the program, run in an emulator (tests/yamaha-hs8-emu.test.js); its accompaniment part, a chip of its own, is not at hand:
// rhythm patterns, chord sequences and the F.M.P. recording are kept as whole blocks. docs/devices/yamaha-hs8.md.
import { COMMON_MODEL } from '../../core/mainlib/common.js';
import { ALGORITHMS4, eg4Graph } from './yamaha-dx4.js';
import { algorithmCard, algorithmGallery } from './yamaha-dx-draw.js';
import { voiceGenerator } from './yamaha-dx-voice.js';
import * as M from './yamaha-hs8-format.js';
import * as R from './yamaha-hs8-registration.js';
import * as V from './yamaha-hs8-voice.js';
import { MENU, MENU_VOICES, NUMBERS, USER_1, VOICES } from './yamaha-hs8-data.js';

const NAME = 'HS-8', { seq } = M;
/** What the editor knows of the unit: { model, parts: { registrations, voices }, section, shadow, last, built }. */
const states = new WeakMap(), plain = { model: M.HS8, parts: {}, section: 0 };
export function stateOf(x) {
  const key = x?.transport ? x : x?.g ?? x?.data ?? null;
  if (!key || typeof key !== 'object') return { ...plain, parts: {} };
  if (!states.has(key)) states.set(key, { model: M.HS8, parts: {}, section: 0, shadow: null, last: null, built: null });
  return states.get(key);
}
const modelIn = (ctx) => (ctx ? stateOf(ctx).model : M.HS8);

// ------------------------------------------------------------------ reading
const ask = (api, bytes, match, decode, timeout = 3000) => api.g.client.request(Uint8Array.from(bytes), { match: (_m, r) => match(r), timeout }).then((r) => decode(r.raw ?? r));
const readRegistration = async (api) => { const d = await ask(api, M.askRegistration(), (r) => !!M.parseRegistration(r), M.parseRegistration); stateOf(api.g).last = d; return Uint8Array.from(d); };
async function readPart(api, key) {
  const d = await ask(api, M.askPart(key), (r) => M.parsePart(r)?.key === key, (r) => M.parsePart(r).data, 8000);
  stateOf(api.g).parts[key] = d;
  return d;
}
const readSection = (api, s) => ask(api, M.askVoice(s.area, 0, s.size), (r) => M.isVoice(r) && M.voiceOf(r)?.length === s.size, M.voiceOf);
const sendNow = async (api, list) => { for (const m of list) await api.g.client.send(Uint8Array.from(m)); };
const KEPT = { reg: { part: 'registrations', size: M.REG }, voice: { part: 'voices', size: M.VOICE } };
const itemOf = (st, kind, i) => { const { part, size } = KEPT[kind], d = st.parts[part]; return d ? d.slice(i * size, (i + 1) * size) : null; };
/** A memory is written with its neighbours: the unit takes them only together. They are read again just before (beforeWrite). */
function storeItem(ctx, kind, i, data) {
  const st = stateOf(ctx), { part, size } = KEPT[kind], base = st.parts[part];
  if (!base) throw new Error('The memories are not read yet. Press "Read names" first.');
  const out = base.slice(); out.set(data.subarray(0, size), i * size);
  st.built = { part, base, out }; st.parts[part] = out;
  return M.writePart(part, out);
}

// ------------------------------------------------------------------ registrations
const VOICE_BYTES = [1, 2, 3, ...seq(13, (i) => 0x10 + i)];
/** The messages for a registration; a section with a new voice forgets the changes made to its old one. */
function sendRegistration(ctx, d, withTempo = true) {
  const st = stateOf(ctx);
  if (!st.last || VOICE_BYTES.some((i) => st.last[i] !== d[i])) st.shadow = null;
  st.last = Uint8Array.from(d);
  return withTempo ? M.setRegistration(d) : [M.registration(d)];
}
const memories = (ctx) => (modelIn(ctx) === M.HS8 ? 16 : 8);
const change = (b, i) => [0xc0, (b === 'm' ? 0 : b === 'p' ? 32 : 64) + i];
const reg = {
  key: 'reg', page: 'Registration', icon: '⚙', label: 'Registration', size: M.REG, init: R.initRegistration, params: R.makeParams(modelIn), cols: 2, name: () => '', generator: false, autoLoad: true,
  sections: R.SECTIONS_TABS,
  note: 'What the panel is set to. Changes play at once. After you press buttons on the unit, use Get from device.',
  groupInfo: {
    'Dotted rhythm buttons': { note: 'What each rhythm button with a dot plays.' },
    'Flanger, Delay': { note: 'A section has either this or Symphonic / Celeste.' },
    'User Vibrato': { note: 'Off: the vibrato of the voice itself.' },
    'Arpeggio Chord': { note: 'The patterns themselves are in the unit.' },
  },
  fetch: (api) => readRegistration(api),
  sendParam: (p, _v, d, ctx) => (p.key === 'tempoKeep' ? null : p.key === 'tempo' ? [M.tempo(d[M.TEMPO] + 40)] : sendRegistration(ctx, d, false)),
  sendAll: { memory: false, label: `Send to ${NAME}`, title: 'Set the panel of the unit so', build: (d, ctx) => sendRegistration(ctx, d) },
  receive: (raw, _d, ctx) => { const d = M.parseRegistration(raw); if (d) stateOf(ctx).last = d; return d; },
  toSyx: (d) => M.registration(d),
  fromSyx: (msgs) => { for (const r of msgs) { const d = M.parseRegistration(r) ?? M.partsOf(r).find((p) => p.key === 'registrations')?.data.slice(0, M.REG); if (d) return d; } return null; },
  slots: {
    label: 'Registrations', banks: [['m', 'Memories'], ['p', 'Registration menu'], ['v', 'Menu, variations']], count: (b, ctx) => (b === 'm' ? memories(ctx) : MENU.length), slotLabel: (_b, i) => String(i + 1),
    names: (b, ctx) => (b === 'm' ? (stateOf(ctx).parts.registrations ? seq(memories(ctx), (i) => R.registrationWord(itemOf(stateOf(ctx), 'reg', i), modelIn(ctx))) : null) : MENU),
    name: (d) => R.registrationWord(d), writable: (b) => b === 'm', scannable: (b) => b === 'm', needs: 'reply', storeNeeds: 'reply',
    scanBank: async (api, _b, onName) => { await readPart(api, 'registrations'); const st = stateOf(api.g); seq(memories(api.g)).forEach((i) => onName(i, R.registrationWord(itemOf(st, 'reg', i), st.model))); },
    // the unit does not send its menu: it is set to the registration, then sends what its panel is set to
    fetch: async (api, b, i) => {
      if (b === 'm') { await readPart(api, 'registrations'); await sendNow(api, [change(b, i)]); stateOf(api.g).shadow = null; return Uint8Array.from(itemOf(stateOf(api.g), 'reg', i)); }
      await sendNow(api, [change(b, i)]); stateOf(api.g).shadow = null; return readRegistration(api);
    },
    recall: (b, i, ctx) => { stateOf(ctx).shadow = null; return change(b, i); },
    store: (_b, i, ctx, d) => storeItem(ctx, 'reg', i, d),
    note: (b) => (b === 'm' ? 'Edit selects the memory on the unit too.' : 'Edit selects it on the unit and reads it from there.'),
  },
  toCommon: (d) => R.toCommon(d), fromCommon: R.fromCommon,
};

// ------------------------------------------------------------------ voices
const sectionOf = (st) => M.SECTIONS[st.section];
/** The whole voice into the section that plays it. */
function playVoice(ctx, d, known) { const st = stateOf(ctx), s = sectionOf(st), b = V.voiceFor(d, s.size); st.shadow = known ? Uint8Array.from(d) : null; return M.writeVoice(s.area, 0, b); }
function playChange(p, d, ctx) {
  const st = stateOf(ctx), s = sectionOf(st), own = p.bytes ?? [p.offset], size = s.size;
  if (own[0] >= size) return null;
  // (the unit may hold another voice there: then the whole one goes, until Send or Edit has put it there)
  if (!st.shadow || seq(size).some((i) => !own.includes(i) && st.shadow[i] !== d[i])) return playVoice(ctx, d, false);
  st.shadow[own[0]] = d[own[0]];
  return M.writeVoice(s.area, own[0], V.voiceFor(d, size).slice(own[0], own[0] + 1));
}
/** Voice n of the unit's list on the dotted button of the upper orchestra, which is switched to it. */
async function selectVoice(api, n) {
  const d = await readRegistration(api);
  d[0] |= 0x10; d[1] &= ~0x38; d[0x10] = n;
  await sendNow(api, sendRegistration(api.g.ctx, d, false));
  if (api.g.loadedKeys?.has('reg')) api.g.setObjectData('reg', Uint8Array.from(d), { fromUnit: true });
  Object.assign(stateOf(api.g), { section: 0, shadow: null });
}
const LIST = [...seq(MENU_VOICES, (i) => i + 1), ...seq(15, (i) => USER_1 + 4 + i)];
const sectionsFor = (model) => M.SECTIONS.map((s, i) => [s, i]).filter(([s]) => !['upperCombi', 'lowerCombi', 'percussive'].includes(s.key) || R.has(s.key, model));
async function chooseSection(api) {
  const st = stateOf(api.g), r = await api.form('Play in', [{ key: 's', label: 'Section', type: 'select', value: String(st.section), options: sectionsFor(st.model).map(([s, i]) => ({ value: String(i), label: s.label })) }], 'Use');
  if (!r) return;
  st.section = Number(r.s); st.shadow = null;
  api.toast(`Changes play in ${sectionOf(st).label} from now on. Its voice changes with your first change.`, 'info', 5000);
}
const opLevel = (d, op) => V.levelOf(d[V.AT.tl + V.slotOf(op)]) / 99;
const ALG_NOTE = 'The four operators and how they connect: carriers on the output line, the others modulate the operator below them; the accent loop is OP4\'s feedback.';
const groupInfo = {
  [V.G.alg]: { wide: true, note: ALG_NOTE, draw: ({ data }) => algorithmCard({ algorithms: ALGORITHMS4, current: data[V.AT.alg] & 7, level: (op) => opLevel(data, op) }) },
  [V.G.other]: { note: 'What the unit keeps with a voice besides. What these bytes do is not known: they are shown, and kept as they are.' },
};
for (const op of [1, 2, 3, 4]) {
  const i = V.slotOf(op), A = V.AT;
  groupInfo[`OP${op} Envelope`] = { envelope: false, draw: ({ data }) => { const [ar, d1r, d2r, sl, rr] = [data[A.ar + i] & 31, data[A.d1r + i] & 31, data[A.d2r + i] & 31, data[A.sl + i] >> 4, data[A.sl + i] & 15]; return eg4Graph({ ar, d1r, d1l: 15 - sl, d2r, rr }); } };
  groupInfo[`OP${op} Frequency`] = { note: 'The unit does not show these. The names follow the layout of its kind of FM chip.' };
}
const voice = {
  key: 'voice', page: 'Voice', icon: '◆', label: 'Voice', size: M.VOICE, init: V.initVoice, params: V.PARAMS, cols: 2, autoLoad: false, name: () => '',
  sections: [{ key: 'voice', label: 'Voice' }, ...[1, 2, 3, 4].map((op) => ({ key: `op${op}`, label: `OP${op}` })), { key: 'other', label: 'Other' }],
  layout: [V.G.alg, ...[1, 2, 3, 4].flatMap((op) => V.OP_GROUPS.map((x) => `OP${op} ${x}`)), V.G.other].map((group) => ({ group, ...(group === V.G.alg || group === V.G.other ? { wide: true } : {}) })),
  groupInfo,
  galleries: [algorithmGallery({ algorithms: ALGORITHMS4, param: 'alg', level: opLevel, note: `${ALG_NOTE} Shading: the voice's levels.` })],
  note: 'Changes play at once in one section of the unit: Upper Orchestra, or the one you choose with Play in. Store keeps a voice as a user voice; give it to a dotted button on the Registration page.',
  sendParam: (p, _v, d, ctx) => playChange(p, d, ctx),
  sendAll: { memory: false, label: 'Send to section', title: 'Put the whole voice into the section that plays it', build: (d, ctx) => playVoice(ctx, d, true) },
  toSyx: (d) => M.writeVoice(1, 0, V.tidyVoice(d)),
  fromSyx: (msgs) => voicesIn(msgs)[0]?.data ?? null,
  actions: [{ label: 'Play in', title: 'Choose the section that plays your changes', needs: 'sysex', run: chooseSection }],
  slots: {
    label: 'Voices', banks: [['u', 'User voices'], ['s', 'In the sections now'], ['p', 'Voice list']],
    count: (b) => (b === 'u' ? M.USER_VOICES : b === 's' ? M.SECTIONS.length : LIST.length), slotLabel: (b, i) => (b === 'p' ? String(LIST[i]) : b === 's' ? M.SECTIONS[i].label : `User ${i + 1}`),
    names: (b, ctx) => (b === 'p' ? LIST.map((n) => VOICES[n]) : b === 'u' && stateOf(ctx).parts.voices ? seq(M.USER_VOICES, (i) => V.voiceWord(itemOf(stateOf(ctx), 'voice', i))) : null),
    name: V.voiceWord, writable: (b) => b !== 'p', scannable: (b) => b !== 'p', needs: 'reply', storeNeeds: 'reply',
    scanBank: async (api, b, onName) => {
      if (b === 'u') { await readPart(api, 'voices'); seq(M.USER_VOICES).forEach((i) => onName(i, V.voiceWord(itemOf(stateOf(api.g), 'voice', i)))); return; }
      for (const [s, i] of sectionsFor(modelIn(api.g))) onName(i, V.voiceWord(await readSection(api, s)));
    },
    fetch: async (api, b, i) => {
      const st = stateOf(api.g);
      if (b === 'u') { await readPart(api, 'voices'); st.shadow = null; return V.tidyVoice(itemOf(st, 'voice', i)); }
      if (b === 'p') await selectVoice(api, LIST[i]);
      const s = M.SECTIONS[b === 'p' ? 0 : i], d = V.tidyVoice(await readSection(api, s));
      st.section = b === 'p' ? 0 : i; st.shadow = d.slice();
      return d;
    },
    play: async (api, b, i) => { if (b === 's') throw new Error('This voice is in use already: play the keys of its section.'); await selectVoice(api, b === 'u' ? USER_1 + i : LIST[i]); },
    store: (b, i, ctx, d) => (b === 'u' ? storeItem(ctx, 'voice', i, V.tidyVoice(d)) : M.writeVoice(M.SECTIONS[i].area, 0, V.voiceFor(d, M.SECTIONS[i].size))),
    storeQuestion: (b, i) => (b === 's' ? `Put this voice into ${M.SECTIONS[i].label}? It plays there until another voice is selected.` : `Store into User Voice ${i + 1}? This replaces what is there.`),
    note: (b) => (b === 's' ? 'Edit reads the voice a section plays now, with changes made to it.' : b === 'u' ? 'Play selects the voice for Upper Orchestra.' : 'Play and Edit select the voice for Upper Orchestra.'),
  },
  toCommon: V.toCommon, fromCommon: V.fromCommon,
};
voice.generator = voiceGenerator(voice, { algKey: 'alg', algorithms: ALGORITHMS4, algAt: V.AT.alg, mask: 7, ops: 4 });

/** Voices in messages: the unit's answers and the editor's writes (whole ones), and the user voices of a dump. */
function voicesIn(msgs) {
  const out = [];
  msgs.forEach((r, k) => {
    const parts = M.partsOf(r), kept = parts.find((p) => p.key === 'voices');
    if (kept) out.push(...seq(M.USER_VOICES, (i) => ({ at: k, user: i, data: V.tidyVoice(kept.data.slice(i * M.VOICE, (i + 1) * M.VOICE)) })));
    if (parts.length || !M.isOwn(r) || r[4] !== 0) return;
    const d = M.voiceOf(r), w = k ? M.parseWrite(msgs[k - 1]) : null;
    if (d && (d.length === M.VOICE || d.length === M.REC) && !(w && w.at)) out.push({ at: k, data: V.tidyVoice(d) });
  });
  return out;
}

// ------------------------------------------------------------------ demo mode: the unit's side, as its program does it
export function simulate() {
  const vary = (i, size) => { const d = V.initVoice(); d[0] = NUMBERS[i % MENU_VOICES]; d[V.AT.alg] = (i * 3 % 6) << 3 | i % 7; for (let o = 0; o < 4; o++) { d[V.AT.mul + o] = 1 + (i >> o & 3); d[V.AT.tl + o] = V.levelByte(o === 3 ? 92 : 55 + (i * 7 + o * 9) % 40); d[V.AT.d1r + o] = 4 + (i + o * 3) % 12; d[V.AT.sl + o] = (i + o) % 6 << 4 | 6; } return V.voiceFor(d, size); };
  const memory = (i) => { const d = R.initRegistration(); d[1] = (3 - i % 4) << 3 | i % 4; d[3] = (3 - i % 4) << 2 | (i % 3 + 1) << 6 | 3; d[0x10] = (i * 5) % 59 + 1; d[0x11] = (i * 7) % 59 + 1; d[4] = i % 14 << 4; d[M.TEMPO] = 60 + 4 * i; return d; };
  const parts = {
    registrations: Uint8Array.from([...seq(M.MEMORIES, memory).flatMap((d) => [...d]), 0, 0, 0]), voices: Uint8Array.from(seq(4, (i) => [...vary(i, M.VOICE)]).flat()),
    chords: new Uint8Array(M.PARTS.chords.size), patterns: new Uint8Array(M.PARTS.patterns.size), melody: Uint8Array.from(seq(5, () => [2, 0, 0xff, 0xff]).flat()),
  };
  const st = { reg: R.initRegistration(), parts, areas: {} }; let awaited = null;
  const select = () => { for (const s of M.SECTIONS) { const dot = st.reg[0x10] || 7; st.areas[s.area] = s.area === 1 && dot >= USER_1 && dot < USER_1 + 4 ? parts.voices.slice((dot - USER_1) * M.VOICE, (dot - USER_1 + 1) * M.VOICE) : vary(s.area === 1 ? dot - 1 : s.area * 6, s.size); } };
  select();
  const answer = (d) => [0xf0, 0x43, 0x70, 0x72, 0, ...M.pack(d), M.sumOf([...d]), 0xf7];
  return {
    state: st,
    handle(b) {
      const at = (b[0] & 0xf0) === 0xc0 ? b[1] : -1;
      if (at >= 0 && (at < 16 || (at >= 32 && at < 51) || (at >= 64 && at < 83))) { const d = at < 16 ? parts.registrations.slice(at * M.REG, (at + 1) * M.REG) : memory(at); if (d[M.TEMPO] === M.KEEP) d[M.TEMPO] = st.reg[M.TEMPO]; st.reg = d; select(); return null; }
      if (!M.isOwn(b)) return null;
      const r = [...b], asked = M.partAsked(r), named = M.partAnnounced(r), w = M.parseWrite(r), t = M.parseTempo(r), d = M.parseRegistration(r);
      if (r[4] === 0x30) return [[0xf0, 0x43, 0x70, M.FIRST_ID + M.HS8, 0, 0xf7]];
      if (r[4] === 0x70 && r[5] === 3) return [M.registration(st.reg)];
      if (asked) return [M.partMessage(asked, parts[asked])];
      if (named) { awaited = { part: named }; return null; }
      if (t) { st.reg[M.TEMPO] = M.clamp(t, 40, 240) - 40; return null; }
      if (d) { const was = st.reg; st.reg = Uint8Array.from(d); st.reg[M.TEMPO] = was[M.TEMPO]; if (VOICE_BYTES.some((i) => was[i] !== d[i])) select(); return null; }
      if (r[4] === 0x01) return [answer(st.areas[r[5] >> 3].slice(r[7], r[7] + (r[9] | (r[10] & 1) << 7)))];
      if (w) { awaited = w; return null; }
      if (r[4] === 0 && awaited) {
        const to = awaited; awaited = null;
        if (to.part) { const p = M.parsePart(r); if (p?.key === to.part) parts[to.part] = p.data; } else { const x = M.voiceOf(r); if (x) st.areas[to.area].set(x.slice(0, to.n), to.at); }
      }
      return null;
    },
  };
}

// ------------------------------------------------------------------ monitor text, library
const hs = (r) => (r[3] >= M.FIRST_ID && r[3] < M.FIRST_ID + 5 ? `Electone ${M.MODELS[M.modelOf(r)]}` : 'Electone HS');
export function describe(raw) {
  if (!M.isOwn(raw)) return null;
  const r = [...raw], [p, more] = M.partsOf(r), d = M.parseRegistration(r), who = hs(r);
  if (d) return `${who} registration (${R.registrationWord(d)})`;
  if (more) return `${who} whole memory`;
  if (p) return `${who} ${M.PARTS[p.key].text.replace(/^the /, '')}`;
  if (M.isModel(r)) return `${who} says its model`;
  if (r[4] === 0) { const v = M.voiceOf(r); return !v ? `${who} data, damaged or cut short` : v.length >= M.REC ? `${who} voice (${V.voiceWord(v)})` : `${who} ${v.length} byte${v.length === 1 ? '' : 's'} of a voice`; }
  const w = M.parseWrite(r), asked = M.partAsked(r), named = M.partAnnounced(r), t = M.parseTempo(r);
  if (w) return `${who} change of a voice (${M.SECTIONS.find((s) => s.area === w.area)?.label ?? 'section'}, byte ${w.at})`;
  if (asked) return `Request for ${M.PARTS[asked].text}`;
  if (named) return `${who}: ${M.PARTS[named].text} follow`;
  if (t) return `${who} tempo ${t} BPM`;
  return { 0x01: `${who} voice request`, 0x30: `${who} model request`, 0x41: `${who} button on the panel`, 0x42: `${who} registration, damaged or cut short` }[r[4]] ?? (r[4] === 0x70 && r[5] === 3 ? `${who} registration request` : `${who} message`);
}
const isRequest = (raw) => M.isOwn(raw) && (raw[4] === 0x01 || (raw[4] >= 0x10 && raw[4] <= 0x16) || raw[4] === 0x30 || (raw[4] === 0x70 && raw[5] === 3));
function libraryItems(msgs) {
  const out = [], add = (key, label, name, object, data, m) => out.push({ key, label, name, object, ...(data ? { data } : {}), msgs: m }), voices = voicesIn(msgs);
  msgs.forEach((r, k) => {
    const d = M.parseRegistration(r);
    if (d) add(`${k}`, 'Registration', '', 'reg', d, [M.registration(d)]);
    for (const p of M.partsOf(r)) add(`${k}-${p.key}`, `${M.PARTS[p.key].label}${KEPT_PARTS[p.key] ?? ''}`, '', null, null, M.writePart(p.key, p.data));
    const p = M.partsOf(r).find((x) => x.key === 'registrations');
    if (p) for (const i of seq(M.MEMORIES)) { const x = p.data.slice(i * M.REG, (i + 1) * M.REG); add(`${k}-${i}`, `Memory ${i + 1}`, R.registrationWord(x), 'reg', x, [M.registration(x)]); }
    for (const v of voices.filter((x) => x.at === k)) add(`${k}-v${v.user ?? ''}`, v.user === undefined ? 'Voice' : `User Voice ${v.user + 1}`, V.voiceWord(v.data), 'voice', v.data, voice.toSyx(v.data));
  });
  return out;
}
const KEPT_PARTS = { registrations: ', all 16', voices: ', all 4' };
function sendQuestion(msgs) {
  const parts = [...new Set(msgs.flatMap((r) => M.partsOf(r).map((p) => p.key)))];
  if (!parts.length) return null;
  const l = parts.map((k) => M.PARTS[k].text);
  return `This replaces ${l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]} of the ${NAME}. Stop its rhythm first. Go on?`;
}
/** Nothing damaged goes out, and no memory that was changed at the unit since the editor read it is put back to its old state. */
async function beforeWrite(api, msgs) {
  for (const raw of msgs) { const why = M.refuse(raw); if (why) throw new Error(why); }
  const st = api?.g ? stateOf(api.g) : null, b = st?.built, mine = b && msgs.some((r) => { const p = M.parsePart(r); return p?.key === b.part && M.same(p.data, b.out); });
  if (!mine) return true;
  st.built = null;
  const now = await readPart(api, b.part).catch((err) => { st.parts[b.part] = b.base; throw err; });
  if (!M.same(now, b.base)) throw new Error('The memories of the unit have changed since they were read. They are read again now. Store once more.');
  st.parts[b.part] = b.out;
  return true;
}

const def = {
  simulate,
  coverage: 'For HS-4, HS-5, HS-6, HS-7 and HS-8. Edits the registration (the whole panel), its memories, the FM voices of the sections and the user voices. User rhythm patterns, chord sequences and the F.M.P. recording are saved and sent back as they are. Checked with the unit\'s own program in an emulator, not on hardware; its accompaniment part was not at hand.',
  sysex: { manufacturer: [0x43] },
  deviceId: false, identity: false, // its messages carry no number, and it has a model question of its own
  unitSetup: [
    { name: 'MIDI connection', value: 'IN and OUT', where: 'MIDI IN and OUT', required: true, need: 'reading and writing.', more: 'Nothing has to be switched on: the unit takes and sends this editor\'s data as it is after power on.' },
    { name: 'Lead on its own channel', value: 'on', where: 'MULTI MENU 10: hold EXTERNAL/MIDI CONT., press 1', need: 'playing the Lead voice on channel 4.', more: 'Off after power on.' },
    { name: 'Arpeggio Chord on its own channel', value: 'on', where: 'MULTI MENU 10: hold EXTERNAL/MIDI CONT., press 2', need: 'playing Arpeggio Chord on channel 5.', more: 'Off after power on.' },
  ],
  connectTasks: [{ label: 'Finding the model', needs: 'reply', run: async (api) => { stateOf(api.g).model = await ask(api, M.askModel(), M.isModel, M.modelOf); api.refresh?.(); } }],
  isOwn: M.isOwn, isRequest,
  recognise: (raw) => { const r = [...raw]; return !!(M.parseRegistration(r) || M.partsOf(r).length || (M.isOwn(r) && r[4] === 0 && r.length > M.REC && [M.REC, M.VOICE].includes(M.voiceOf(r)?.length))); },
  // the unit takes a registration in 23 ms and a voice in 13 ms; more than 256 bytes that wait are lost, and it can stop answering
  gapAfter: (m) => (m[0] === 0xf0 ? (m[4] === 0x42 || m[4] === 0 ? 40 : 10) : (m[0] & 0xf0) === 0xc0 ? 60 : 0),
  beforeWrite,
  fullDump: Object.entries(M.PARTS).map(([key, p]) => ({ label: p.label, entry: p.label, bytes: () => M.askPart(key), accept: (raw) => M.parsePart(raw)?.key === key, expect: 1, timeout: key === 'melody' ? 15000 : 8000, gap: 60, seconds: { patterns: 3, melody: 8 }[key] ?? 1 })),
  // the unit takes a part only after it was announced: the saved dump has the announcements
  afterFullDump: async ({ results }) => { for (const r of results) { r.messages = r.messages.flatMap((m) => { const p = M.parsePart(m); return p ? M.writePart(p.key, p.data).map((x) => Uint8Array.from(x)) : [m]; }); r.count = r.messages.length; } },
  describe, libraryItems, sendQuestion,
  objects: [reg, voice],
  midiNotes: [
    'Channel 1 plays the upper keys, 2 the lower keys, 3 the pedals, 15 the keyboard percussion; notes 36-96.',
    'Channel 16: controller 11 is the expression pedal. Channels 1, 2, 3 and 16: program change 0-15 selects a registration memory (0-7 on HS-4 to HS-7), 32-50 the registration menu, 64-82 its variations.',
    'Start, Stop and Continue run the rhythm. MIDI clock counts when the unit is set to external sync (MULTI MENU 10: hold EXTERNAL/MIDI CONT., press 0).',
  ],
};
def._test = { stateOf, readPart, readRegistration, storeItem, selectVoice, LIST };
export default def;

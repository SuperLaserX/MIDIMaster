// Editors of the Behringer V-Amp family: V-Amp 2, V-Amp Pro, Bass V-Amp, Bass V-Amp Pro (docs/devices/behringer-vamp.md;
// lists, presets and messages in behringer-vamp-format.js).
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';
import { fxGenerator } from './fx-generator.js';
import * as V from './behringer-vamp-format.js';

const { PRESETS } = V;
const opt = (texts) => texts.map((s, v) => [v, s]);
export const presetLabel = (n) => `${Math.floor(n / 5) + 1}${'ABCDE'[n % 5]}`;
const ON = [[0, 'Off'], [1, 'On']];
const signed = (v) => `${v > 64 ? '+' : ''}${v - 64}`;

/** o: {id, name, who (its answer to the question for the version), bass, digital (88), configs, coverage, voices(kit) -> demo presets} */
export function makeVamp(o) {
  const F = o.bass ? V.BASS : V.GTR, msg = V.messages(F), WHO = `Behringer ${o.name}`, FAMILY = o.bass ? 'behringer-bass-vamp' : 'behringer-vamp';
  const nameOf = (d) => V.nameOf(F, d), prepare = (d) => V.prepare(F, d), same = (a, b) => V.same(F, a, b);
  const link = { g: null, off: null, channel: null };
  /** The answers of the unit carry its MIDI channel: controllers and program changes go to that one. */
  const channelOf = (ctx) => link.channel ?? ctx?.channel ?? 0;
  const heard = (raw) => { if (raw[4] < 16) link.channel = raw[4]; return raw; };

  // -------------------------------------------------------------- parameters: preset
  const editOut = (data) => [msg.put(0x7f, prepare(data))];
  const live = { send: (_v, _ctx, data) => editOut(data), sendKey: 'edit' };
  const n = (key, group, label, offset, help, more = {}) => ({ key, group, label, offset, min: 0, max: F.maxOf(offset), ...live, help, ...more });
  const pick = (key, group, label, offset, texts, help, more = {}) => ({ key, group, label, offset, options: opt(texts), ...live, help, ...more });
  const ms = (units) => `${(units * 0.128).toFixed(1)} ms`;
  const delayTime = (key, group, shown) => ({
    key, group, label: 'Delay time', offset: F.delayAt, min: 0, max: F.delayMax, format: ms, ...live, get: (d) => d[F.delayAt] * 128 + d[F.delayAt + 1], set: (d, v) => { d[F.delayAt] = v >> 7; d[F.delayAt + 1] = v & 127; }, ...(shown ? { dynamic: (d) => (shown(d) ? {} : { hidden: true }) } : {}),
    help: `In steps of 0.128 ms.${o.bass ? ' TAP on the unit sets up to 1500 ms.' : ' TAP on the unit sets it too.'}`,
  });
  /** One setting for each byte of an effect block; its name comes from the block's type. */
  const block = (prefix, group, typeAt, table, from, skip = '#') => {
    const most = Math.max(...table.map((t) => t.length)) - 1;
    return Array.from({ length: most }, (_, i) => {
      const at = from(i), of = (d) => table[d[typeAt]]?.[i + 1];
      return { key: `${prefix}${i + 1}`, group, label: `Setting ${i + 1}`, offset: at, min: 0, max: F.maxOf(at), ...live, help: `CC ${F.bytes[at][0]}. Its name depends on the type.`,
        dynamic: (d) => { const t = of(d); if (!t || t === skip) return { hidden: true }; const two = t.endsWith('*'), loop = t === 'Loop delay time'; return { label: two ? t.slice(0, -1) : t, format: two ? signed : loop ? (v) => `${v * 8} ms` : undefined, help: `CC ${F.bytes[at][0]}.${two ? ' 0 is the middle.' : ''}` }; } };
    });
  };
  const ampParams = [
    pick('amp', 'Amp', 'Amp', F.amp, F.amps, 'A new amp also selects its own speaker, as on the unit.', { relayout: true, set: (d, v) => { if (v !== d[F.amp]) V.selectAmp(F, d, v); } }),
    pick('cab', 'Amp', 'Speaker', F.cab, F.cabs, 'Speaker simulation ("CABINETS").'),
    n('gain', 'Amp', 'Gain', 0, 'CC 12.'), n('volume', 'Amp', 'Volume', 4, 'CC 16: the volume of the preset.'),
    n('bass', 'Tone', 'Bass', 3, 'CC 15.'), n('mid', 'Tone', 'Mid', 2, 'CC 14.'), n('treble', 'Tone', 'Treble', 1, 'CC 13.'), n('presence', 'Tone', 'Presence', 5, 'CC 17. TAP and TREBLE on the unit.'),
  ];
  const params = o.bass ? [
    ...ampParams,
    n('deep', 'Tone', 'Deep', 10, 'CC 22. TAP and BASS on the unit.'), n('shift', 'Tone', 'Mid shift / shape', 9, 'CC 24. TAP and MID on the unit: moves the mid frequency; with amps that have no shift, 1 to 127 switches the SHAPE filter on.'),
    pick('pedal', 'Drive pedal', 'Pedal', 21, ['Off', 'Pedal 1', 'Pedal 2', 'Pedal 3', 'Pedal 4'], 'CC 33: one of four distortion pedals before the amp ("DRIVE").', { relayout: true }),
    ...[['Drive', 22, 'CC 34.'], ['Tone', 23, 'CC 35.'], ['Boost', 24, 'CC 36: the volume of the pedal.'], ['Split', 25, 'CC 37: highs above this point go past the pedal (41 to 600 Hz). 0: off.']].map(([l, at, help]) => n(`pedal${l}`, 'Drive pedal', l, at, help, { dynamic: (d) => (d[21] ? {} : { hidden: true }) })),
    pick('comp', 'Compressor', 'Compressor', 14, ['Off', 'On'], 'CC 38.'), n('density', 'Compressor', 'Density', 6, 'CC 18. The highest values work as a limiter.'), n('compSpeed', 'Compressor', 'Speed', 11, 'CC 26: the attack. TAP and COMPRESSOR on the unit.'),
    n('sens', 'Denoiser', 'Sensitivity', 19, 'CC 30: the low-pass filter against noise.'), n('range', 'Denoiser', 'Range', 20, 'CC 31.'), n('expander', 'Denoiser', 'Expander', 18, 'CC 25: 0 is off.'),
    { ...pick('xover', 'Crossover', 'Frequency', 16, V.XOVER.map((v) => (v ? `${v} Hz` : 'Off')), 'CC 28 ("X-OVER"): the post effect works only on the sound above it. Off: on all of it.') }, n('balance', 'Crossover', 'Balance', 17, 'CC 29: 0 only the lows, 127 only the highs.'),
  ] : [
    ...ampParams,
    pick('drive', 'Amp', 'Drive', 14, ['Off', 'On'], 'CC 26: more gain before the amp.'), n('gate', 'Amp', 'Noise gate', 13, 'CC 25: 0 is off.'),
    pick('send', 'Reverb', 'Reverb', 10, ['Off', 'On'], 'CC 22: the send to the reverb.'), pick('reverb', 'Reverb', 'Type', 12, V.REVERBS, 'CC 24.'), n('revMix', 'Reverb', 'Mix', 6, 'CC 18.'),
  ];
  const wahAt = o.bass ? 26 : 15, preAt = o.bass ? 27 : 16, postAt = o.bass ? 31 : 27, preTable = o.bass ? V.BASS_PRE : V.GTR_PRE, postTable = o.bass ? V.BASS_POST : V.GTR_POST;
  params.push(
    pick('fx', 'Effect', 'Effect on the unit', F.fx, F.fxs, 'The EFFECTS knob: what its knob and TAP control. A new effect also sets all the effect blocks, as on the unit.', { relayout: true, set: (d, v) => { if (v !== d[F.fx]) V.selectFx(F, d, v); } }),
    { key: 'fxOn', group: 'Effect', label: 'Effect blocks', offset: F.fxOn, options: ON, ...live, help: 'CC 21: all the effect blocks on or off.' },
    n('wah', 'Effect', 'Wah', wahAt, `CC 27: 0 is off, 1 to 127 the position of the pedal.${o.bass ? ' Not with P-Funk\'n or Auto wah.' : ''}`),
    pick('pre', 'Before the amp', 'Type', preAt, preTable.map((t) => t[0]), `CC ${F.bytes[preAt][0]}: the effect before the amp.`, { relayout: true }), ...block('pre', 'Before the amp', preAt, preTable, (i) => preAt + 1 + i),
  );
  if (!o.bass) params.push(
    pick('delay', 'Delay', 'Type', 21, V.GTR_DELAY, 'CC 49.'), n('delayMix', 'Delay', 'Mix', 26, 'CC 54: 0 is no delay.'), delayTime('delayTime', 'Delay'), n('delayFb', 'Delay', 'Feedback', 25, 'CC 53.'), n('spread', 'Delay', 'Spread', 24, 'CC 52: the left and right times move apart.'),
    pick('post', 'After the amp', 'Type', postAt, postTable.map((t) => t[0]), 'CC 55: the effect after the amp.', { relayout: true }), n('postMix', 'After the amp', 'Mix', 31, 'CC 59: 0 is no effect.'), ...block('post', 'After the amp', postAt, postTable, (i) => 28 + i),
  );
  else params.push(
    pick('post', 'After the amp', 'Type', postAt, postTable.map((t) => t[0]), 'CC 39: the effect after the amp.', { relayout: true }), ...block('post', 'After the amp', postAt, postTable, (i) => 32 + i), delayTime('delayTime', 'After the amp', (d) => d[31] === 1 || d[31] === 2),
  );
  const nameKeys = Array.from({ length: 16 }, (_, i) => `name${i}`);
  params.push(...nameKeys.map((key, i) => ({ key, group: 'Amp', label: `Name ${i + 1}`, offset: F.values + i, min: 32, max: 126, kind: 'char', hidden: true })));
  const LAYOUT = [...new Set(params.map((p) => p.group))].map((group) => ({ group }));

  /** A controller that the unit sent when a knob was turned: into the preset on the page. */
  function applyCc(d, cc, v) {
    if (cc === 19) { V.selectAmp(F, d, Math.min(v, 32)); return true; }
    if (cc === 20 || (o.bass && cc === 60)) { if (cc === 60) return false; V.selectFx(F, d, Math.min(v, 15)); return true; }
    const i = F.bytes.findIndex((b) => b?.[0] === cc); if (i < 0) return false;
    if (o.bass && cc === 28) { const gaps = V.XOVER.map((hz) => Math.abs(hz / 10 - v)); d[i] = gaps.indexOf(Math.min(...gaps)); return true; }
    d[i] = F.maxOf(i) === 1 ? +(v > 63) : Math.min(v, F.maxOf(i)); return true;
  }

  // -------------------------------------------------------------- the unit's settings: controllers 82-90 and two messages
  const S = [82, 83, 84, 85, 86, 87, 88, 89, 90], CHANNEL = 9, TEXT = 10, SIZE = 26;
  const has = (cc) => (cc === 88 ? !!o.digital : cc === 90 ? !o.bass : true);
  const initUnit = () => { const d = new Uint8Array(SIZE).fill(32, TEXT); d.set([0, 40, 0, 64, 64, 64, 0, 64, 64, 0]); return d; };
  const cc = (ctx, c, v) => [0xb0 | channelOf(ctx), c, v];
  const byCc = (c, group, label, help, more = {}) => ({ key: `cc${c}`, group, label, offset: c - 82, min: 0, max: 127, send: (v, ctx) => [cc(ctx, c, v)], sendKey: `cc${c}`, help: `CC ${c}. ${help}`, ...more });
  const DIGITAL = ['44.1 kHz', '48 kHz', '96 kHz', 'External clock'];
  const unitParams = [
    byCc(84, 'Outputs', 'Configuration', `What the outputs carry: studio (S) or live (L).${o.bass ? '' : ' With headphones the unit uses S1.'}`, { min: undefined, max: undefined, options: opt(o.configs) }),
    byCc(88, 'Outputs', 'Digital output', 'Sample rate, and the consumer (S/PDIF) or professional (AES/EBU) format.', { min: undefined, max: undefined, options: [...DIGITAL.map((s, v) => [v, `${s}, consumer`]), ...DIGITAL.map((s, v) => [v + 4, `${s}, professional`])] }),
    byCc(89, 'Input', 'Input gain', 'For all presets.'),
    byCc(90, 'Input', 'Wah character', 'The sound of the MIDI wah.'),
    byCc(85, 'Live EQ', 'Treble', `Works in the configurations ${o.live}.`), byCc(86, 'Live EQ', 'Mid', `Works in the configurations ${o.live}.`), byCc(87, 'Live EQ', 'Bass', `Works in the configurations ${o.live}.`),
    byCc(82, 'Tuner', 'Bypass volume', 'The volume of the instrument while the tuner is on.'), byCc(83, 'Tuner', 'Reference pitch', 'The tuner\'s A.', { min: 25, max: 55, format: (v) => `${400 + v} Hz` }),
    { key: 'channel', group: 'MIDI', label: 'MIDI channel', offset: CHANNEL, options: Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), send: (v) => { link.channel = v; return [msg.channel(v)]; }, sendKey: 'channel', help: 'The unit\'s own channel. The editor follows it.' },
    ...Array.from({ length: 16 }, (_, i) => ({ key: `text${i}`, group: 'MIDI', label: `Text ${i + 1}`, offset: TEXT + i, min: 32, max: 126, kind: 'char', hidden: true })),
  ].filter((p) => !p.key.startsWith('cc') || has(+p.key.slice(2)));
  const unitOut = (d, ctx) => [...S.filter(has).map((c) => cc(ctx, c, c === 83 ? clamp(d[1], 25, 55) : d[c - 82])), msg.setText(textOf(d))];
  const textOf = (d) => String.fromCharCode(...Array.from(d.slice(TEXT, SIZE), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
  const setText = (d, s) => { const x = Uint8Array.from(d), t = String(s ?? '').padEnd(16); for (let i = 0; i < 16; i++) x[TEXT + i] = t.charCodeAt(i) & 127; return x; };

  function follow(g) {
    if (!g || link.g === g) return;
    link.off?.(); link.g = g; link.off = null; link.asked = false;
    if (!g.transport?.on) return;
    let timer = null; const due = new Set();
    const off = g.transport.on('midi', (raw) => {
      if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== channelOf(g.ctx)) return;
      const d = g.objectData ?? {};
      if (raw[1] >= 82 && raw[1] <= 90) { if (!d.unit) return; d.unit[raw[1] - 82] = raw[2]; due.add('unit'); }
      else if (!link.busy && d.preset && applyCc(d.preset, raw[1], raw[2])) due.add('preset'); else return;
      timer ??= setTimeout(() => { timer = null; for (const k of due) g.emit?.('object', k); due.clear(); }, 80);
    });
    link.off = () => { off?.(); clearTimeout(timer); };
  }
  const read = (api, bytes, match, decode = msg.presetFrom) => { follow(api.g); return api.request(bytes, match, (raw) => decode(heard(raw))); };
  /** The two guitar units (and the two bass units) share their messages; only the version text tells them apart. */
  async function hello(api) {
    follow(api.g); // a new connection asks again
    if (!api.g || link.asked) return;
    link.asked = true;
    try { const s = await read(api, msg.hello(), msg.isHello, msg.textFrom); if (!new RegExp(`${o.who} \\d`).test(s)) api.toast?.(`This unit says that it is a ${s}.`, 'warn', 10000); } catch { /* an older one may not answer */ }
  }
  const readEdit = async (api) => { await hello(api); return read(api, msg.get(0x7f), msg.isEdit); };
  const readPreset = (api, i) => read(api, msg.get(i), (raw) => msg.isPreset(raw) && raw[7] === i);
  async function readUnit(api) {
    const d = initUnit(), t = await read(api, msg.text(), msg.isText, msg.textFrom);
    d.set(setText(d, t)); d[CHANNEL] = channelOf(api.ctx);
    const tr = api.g?.transport ?? api.transport, want = new Set(S.filter(has)); if (!tr?.on) return d;
    link.busy = true;
    await new Promise((done, fail) => {
      let timer = setTimeout(() => { off?.(); fail(new Error(`The ${o.name} did not send its settings.`)); }, 3000);
      const off = tr.on('midi', (raw) => {
        if ((raw[0] & 0xf0) !== 0xb0 || !want.has(raw[1])) return;
        d[raw[1] - 82] = raw[2]; want.delete(raw[1]);
        if (!want.size) { clearTimeout(timer); off?.(); setTimeout(done, 300); } // (the name follows the settings)
      });
      Promise.resolve(api.send([cc(api.ctx, 80, 80)])).catch((err) => { clearTimeout(timer); off?.(); fail(err); });
    }).finally(() => { link.busy = false; });
    return d;
  }

  // -------------------------------------------------------------- storing
  const isStore = (raw) => msg.isPreset(raw) && raw[7] < PRESETS;
  const storesOf = (msgs) => { const out = new Map(); for (const m of msgs) { if (isStore(m)) out.set(m[7], msg.presetFrom(m)); else if (msg.isAll(m)) msg.presetsFrom(m).forEach((d, i) => out.set(i, prepare(d))); } return out; };
  const undo = [];
  async function readMany(api, ns) {
    if (ns.length > 40) { const all = await read(api, msg.getAll(), msg.isAll, msg.presetsFrom); return new Map(ns.map((i) => [i, all[i]])); }
    const out = new Map(); for (const i of ns) out.set(i, await readPreset(api, i)); return out;
  }
  async function beforeWrite(api, msgs) {
    const ns = [...storesOf(msgs).keys()];
    if (ns.length) { undo.push(await readMany(api, ns)); undo.splice(0, undo.length - 20); }
    return true;
  }
  const missing = async (api, want) => { const now = await readMany(api, [...want.keys()]); return [...want].filter(([i, d]) => !same(now.get(i), d)).map(([i]) => presetLabel(i)); };
  async function afterSend(api, msgs) {
    const want = storesOf(msgs); if (!want.size) return { lost: [], unread: [] };
    try { return { lost: await missing(api, want), unread: [] }; } catch { return { lost: [], unread: [...want.keys()].map(presetLabel) }; }
  }
  const putBack = {
    label: 'Put back', title: 'Undo the last store: write what it replaced', available: () => undo.length > 0,
    run: async (api) => {
      const last = undo.at(-1);
      if (!last || !(await api.confirm('Put back', 'Write what the last store replaced back into the unit?', 'Put back'))) return false;
      await api.send([...last].map(([i, d]) => msg.put(i, d)));
      const bad = await missing(api, last);
      if (bad.length) { api.toast(`Not put back: ${bad.join(', ')}. Try again.`, 'warn', 10000); return false; }
      undo.pop(); api.toast('The last store is undone.', 'good'); api.refresh?.(); return true;
    },
  };
  /** The unit takes all presets in one message only while its MIDI page is open: they go one by one. */
  function rewriteOnSend(raw) {
    if (msg.isAll(raw)) return msg.presetsFrom(raw).map((d, i) => msg.put(i, prepare(d)));
    if (msg.isPreset(raw)) return [msg.put(raw[7], prepare(msg.presetFrom(raw)))];
    return null;
  }
  const SAFE = [0x01, 0x20, 0x22, 0x25, 0x60, 0x61, 0x65];
  /** 3E writes and 7E reads the memory of its sound processor; 21 is sent as 20; anything else of this maker is not for this unit. */
  function neverSend(raw) {
    if (raw?.[0] !== 0xf0 || raw[1] !== 0 || raw[2] !== 0x20 || raw[3] !== 0x32) return false;
    if (!msg.is(raw) || !SAFE.includes(raw[6])) return true;
    if (raw[6] === 0x20) return !msg.isPreset(raw) || Array.from(raw).slice(4, -1).some((b) => b > 127) || !same(prepare(msg.presetFrom(raw)), msg.presetFrom(raw));
    return raw[6] === 0x25 ? !msg.isText(raw) : raw[6] === 0x22 ? raw[7] > 15 || raw.length !== 9 : false;
  }
  function sendQuestion(msgs) {
    const c = storesOf(msgs).size;
    return c ? { title: 'Replace presets', text: `Replace ${c === PRESETS ? 'all 125 presets' : `${c} preset${c > 1 ? 's' : ''}`} on the ${WHO}? The editor reads the old ones first: Put back writes them again.`, ok: 'Replace' } : null;
  }

  // -------------------------------------------------------------- presets of our own, simulator
  function startPreset(name, set = {}) {
    const d = new Uint8Array(F.size); d.set([64, 64, 64, 64, 100, 32]); V.selectAmp(F, d, 0); V.selectFx(F, d, 0); d[F.fxOn] = 0;
    if (o.bass) d.set([0, 64, 0, 64], 16); else d[6] = 30;
    const p = Object.fromEntries(params.map((x) => [x.key, x]));
    for (const [k, v] of Object.entries(set)) { if (!p[k]) throw new Error(k); if (p[k].set) p[k].set(d, v); else d[p[k].offset] = v; }
    return prepare(V.setName(F, d, name));
  }
  const demoPreset = (i) => startPreset(`DEMO ${i + 1}`, { amp: (i * 7) % 32, fx: i % 16, fxOn: i % 4 ? 1 : 0, gain: (30 + i * 13) % 128, treble: (50 + i * 5) % 128, volume: 90 + i % 30, ...(o.bass ? { pedal: i % 5, pedalDrive: (i * 11) % 128, comp: i & 1, density: (i * 9) % 128, xover: i % 50 } : { send: i & 1, reverb: i % 9, revMix: (i * 9) % 100, delayMix: i % 3 ? (i * 5) % 128 : 0 }) });
  function simulate() {
    const st = { channel: 2, edit: demoPreset(0), presets: Array.from({ length: PRESETS }, (_, i) => demoPreset(i)), unit: initUnit() }; st.unit.set(setText(st.unit, 'MY RIG'));
    const own = (m) => { m[4] = st.channel; return m; };
    return {
      state: st,
      handle(d) {
        if (d[0] === (0xb0 | st.channel)) {
          if (d[1] === 80 && d[2] === 80) return S.filter(has).map((c) => [0xb0 | st.channel, c, st.unit[c - 82]]);
          if (d[1] >= 82 && d[1] <= 90 && has(d[1])) st.unit[d[1] - 82] = d[2]; else applyCc(st.edit, d[1], d[2]);
          return [];
        }
        if (d[0] === (0xc0 | st.channel)) { if (d[1] < PRESETS) st.edit = Uint8Array.from(st.presets[d[1]]); return []; }
        if (!msg.is(d) || (d[4] !== st.channel && d[4] !== 0x7f)) return d[0] === 0xf0 && d[1] === 0 ? [] : null;
        switch (d[6]) {
          case 0x01: { const m = msg.hello(); m.splice(6, 2, 2, ...[...`BEHRINGER ${o.who} ${o.version}`].map((c) => c.charCodeAt(0)), 0xf7); return [own(m)]; }
          case 0x60: return d[7] === 0x7f ? [own(msg.put(0x7f, st.edit))] : d[7] < PRESETS ? [own(msg.put(d[7], st.presets[d[7]]))] : [];
          case 0x61: return [own(msg.all(st.presets))];
          case 0x65: return [own(msg.setText(textOf(st.unit)))];
          case 0x25: st.unit.set(d.slice(7, 23), TEXT); return [];
          case 0x22: st.channel = d[7] & 15; return [];
          case 0x20: if (msg.isPreset(d)) { const p = msg.presetFrom(d); if (d[7] === 0x7f) st.edit = p; else st.presets[d[7]] = p; } return [];
          default: return [];
        }
      },
    };
  }

  // -------------------------------------------------------------- monitor text, library
  const NAMES = { 0x01: 'request version', 0x02: 'version', 0x21: 'all presets', 0x22: 'set MIDI channel', 0x25: 'text', 0x3e: 'memory of the sound processor', 0x61: 'request all presets', 0x65: 'request text', 0x7e: 'read the sound processor' };
  const place = (i) => (i === 0x7f ? 'edit buffer' : `preset ${presetLabel(i)}`);
  function describe(raw) {
    if (!msg.is(raw)) return null;
    const who = `${WHO}${raw[4] < 16 ? ` (ch ${raw[4] + 1})` : ''}`;
    if (msg.isPreset(raw)) return `${who} ${place(raw[7])} "${nameOf(msg.presetFrom(raw))}"`;
    if (raw[6] === 0x60) return `${who} request ${place(raw[7])}`;
    if (msg.isHello(raw) || msg.isText(raw)) return `${who} ${NAMES[raw[6]]} "${msg.textFrom(raw)}"`;
    return `${who} ${NAMES[raw[6]] ?? `message ${raw[6].toString(16)}`}`;
  }
  function libraryItems(msgs) {
    const items = [];
    for (const m of msgs) {
      if (msg.isAll(m)) msg.presetsFrom(m).forEach((d, i) => items.push({ key: `p${i}`, label: `Preset ${presetLabel(i)}`, name: nameOf(d), object: 'preset', data: d, msgs: [msg.put(i, prepare(d))] }));
      else if (msg.isPreset(m)) { const d = msg.presetFrom(m), e = m[7] === 0x7f; items.push({ key: e ? `e${items.length}` : `p${m[7]}`, label: e ? 'Edit buffer' : `Preset ${presetLabel(m[7])}`, name: nameOf(d), object: 'preset', data: d, msgs: [m] }); }
      else items.push({ key: `o${items.length}`, label: msg.isText(m) ? 'Text' : msg.is(m) ? `${WHO} message` : 'Other message', name: msg.isText(m) ? msg.textFrom(m) : '', object: null, msgs: neverSend(m) || [1, 2, 0x60, 0x61, 0x65].includes(m[6]) ? [] : [m] });
    }
    return items;
  }
  const fromSyx = (msgs) => { const m = msgs.find((r) => msg.isPreset(r) || msg.isAll(r)); return m ? prepare(msg.isAll(m) ? msg.presetsFrom(m)[0] : msg.presetFrom(m)) : null; };

  // -------------------------------------------------------------- Head Library
  const DELAY_MAX_MS = 1500, unit01 = (v) => Math.min(1, Math.max(0, v)), u = (v, max = 127) => unit01(v / max), // clamp also rounds
     up = (v, max = 127) => clamp(Math.round(v * max), 0, max);
  const SECONDS = [0.4, 0.8, 1.5, 3, 8, 1, 2, 0.15, 0.4]; // our estimates for the guitar units' nine reverbs
  const delayMs = (d) => (d[F.delayAt] * 128 + d[F.delayAt + 1]) * 0.128;
  function toCommon(data) {
    const d = prepare(data), e = {}, amp = F.amps[d[F.amp]], on = d[F.fxOn] === 1;
    if (d[F.amp] < 32 && !/Preamp|Sim\.|EQ/.test(amp)) e.distortion = { type: amp, drive: u(d[0]), level: u(d[4]) };
    if (o.bass) {
      if (d[14] && d[6]) e.compressor = { type: 'Compressor', threshold: 1 - u(d[6]), level: 1 };
      if (on && d[27]) e.wah = { type: 'Auto wah', level: 1 }; else if (d[26]) e.wah = { type: 'Pedal wah', level: 1 };
      const m = d[31], p = (i) => u(d[31 + i]), t = V.BASS_POST[m][0];
      if (on && (m === 1 || m === 2)) e.delay = { type: t, time: u(delayMs(d), DELAY_MAX_MS), feedback: p(m === 1 ? 3 : 2), level: p(1) };
      else if (on && m === 3) e.delay = { type: t, time: u(d[38] * 8, DELAY_MAX_MS), feedback: p(2), level: p(1) };
      else if (on && (m === 4 || m === 5)) e.reverb = { type: t, time: p(2) * (m === 4 ? 0.3 : 0.05), level: p(1) };
      else if (on && [0, 8, 9, 10, 11, 12].includes(m)) e.modulation = { type: t, rate: m === 8 || m === 9 ? u(d[38]) : m === 0 ? p(3) : p(2), depth: m === 9 ? 0.7 : p(3), level: p(1) };
      if (on && m === 1 && d[33]) e.modulation = { type: 'Chorus', rate: p(5), depth: p(5), level: p(2) };
    } else {
      if (on && d[16] === 1) e.compressor = { type: 'Compressor', threshold: 1 - u(d[17]), level: 1 };
      if (on && d[16] === 2) e.wah = { type: 'Auto wah', level: 1 }; else if (d[15]) e.wah = { type: 'Pedal wah', level: 1 };
      if (on && d[26]) e.delay = { type: V.GTR_DELAY[d[21]], time: u(delayMs(d), DELAY_MAX_MS), feedback: u(d[25]), level: u(d[26]) };
      if (on && d[31]) e.modulation = { type: V.GTR_POST[d[27]][0], rate: u(d[28]), ...(d[27] === 2 ? {} : { depth: u(d[29]) }), level: u(d[31]) };
      if (d[10] && d[6]) e.reverb = { type: V.REVERBS[d[12]], time: u(SECONDS[d[12]], 25), level: u(d[6]) };
    }
    return { model: 1, kind: 'effect', effects: e, extra: { family: FAMILY, model: o.id, inUse: `${amp}, ${F.fxs[d[F.fx]]}`, data: Array.from(d), match: hashBytes(d) } };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra, fx = c?.effects || {}, on = (e) => e && (e.level ?? 1) > 0;
    if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === F.size) {
      const d = Uint8Array.from(x.data); if (V.fit(F, d)) r.approximated.push('Values outside their ranges limited');
      r.mapped.push(`Preset (exact: ${x.inUse || 'all settings'})`); return { data: d, report: tidy(r) };
    }
    const mod = [fx.modulation, fx.chorus].find(on), d = startPreset(base ? nameOf(base) : 'NEW', { fxOn: 0 });
    if (![fx.distortion, fx.compressor, fx.wah, fx.delay, fx.reverb, mod].some(on)) { r.dropped.push('No effect in the source sound: the preset keeps its settings'); return { data: base ? prepare(base) : d, report: tidy(r) }; }
    const near = (what, to) => r.approximated.push(`${what} → ${to}`), a = (name) => { const i = F.amps.indexOf(name); V.selectAmp(F, d, i); return name; };
    if (on(fx.distortion)) {
      const t = fx.distortion.type || '', same_ = F.amps.findIndex((s) => s.toUpperCase() === t.toUpperCase()), drive = fx.distortion.drive ?? 0.5;
      const name = same_ >= 0 ? F.amps[same_] : /HIGH|METAL|HEAVY|DIST|FUZZ/i.test(t) || drive > 0.75 ? 'Modern Hi Gain' : o.bass ? (drive > 0.4 ? 'Crunch V-Amp' : 'Rock Classic') : /CRUNCH|OVER|TUBE|OD/i.test(t) || drive > 0.35 ? 'Brit. Blues' : 'Classic Clean';
      near('Distortion', a(name)); d[0] = up(drive); if (fx.distortion.level !== undefined) d[4] = up(fx.distortion.level);
    } else { a('Tube Preamp'); d[0] = 30; }
    const mt = String(mod?.type || '').toUpperCase(), kind = !mod ? null : /ROTAR|LESLIE/.test(mt) ? 'rotary' : /PHAS/.test(mt) ? 'phaser' : /FLANG/.test(mt) ? 'flanger' : /TREM|PAN/.test(mt) ? 'tremolo' : 'chorus';
    if (/PITCH|OCTAV|HARMON|STEP/.test(mt)) near('Modulation', 'chorus');
    const delayTo = (e) => { const units = Math.min(F.delayMax, Math.round(((e.time ?? 0.3) * DELAY_MAX_MS) / 0.128)); d[F.delayAt] = units >> 7; d[F.delayAt + 1] = units & 127; };
    if (o.bass) {
      if (on(fx.compressor)) { d[14] = 1; d[6] = up(1 - (fx.compressor.threshold ?? 0.5)); d[11] = 64; near('Compressor', 'Compressor'); }
      const auto = on(fx.wah) && !/PEDAL/i.test(fx.wah.type || '');
      // one effect after the amp: the delay, else the modulation, else the reverb
      const main = on(fx.delay) ? 'delay' : mod ? 'mod' : on(fx.reverb) ? 'reverb' : null, chorus = main === 'delay' && kind === 'chorus';
      if (main === 'delay') { V.selectFx(F, d, chorus ? 1 : 2); delayTo(fx.delay); d[32] = up(fx.delay.level ?? 0.4); d[chorus ? 34 : 33] = up(fx.delay.feedback ?? 0.3); if (chorus) { d[33] = up(mod.level ?? 0.5); d[36] = up(mod.rate ?? 0.3); } near('Delay', F.fxs[d[8]]); }
      else if (main === 'mod') {
        V.selectFx(F, d, { rotary: 10, phaser: 11, flanger: 12, tremolo: 13, chorus: 13 }[kind]); d[32] = up(mod.level ?? 0.5); if (mod.rate !== undefined) d[kind === 'rotary' || kind === 'phaser' ? 38 : 33] = up(mod.rate); if (mod.depth !== undefined && !/rotary|phaser/.test(kind)) d[34] = up(mod.depth); near('Modulation', F.fxs[d[8]]);
      } else if (main === 'reverb') { const early = /EARLY|AMBIEN|GATE/i.test(fx.reverb.type || ''); V.selectFx(F, d, early ? 5 : 4); d[32] = up(fx.reverb.level ?? 0.3); if (fx.reverb.time !== undefined) d[33] = up(unit01(fx.reverb.time / (early ? 0.05 : 0.3))); near('Reverb', F.fxs[d[8]]); }
      if (mod && main === 'delay' && !chorus) r.dropped.push('Modulation (the delay has its place)');
      if (on(fx.reverb) && main !== 'reverb') r.dropped.push(`Reverb (the ${main === 'delay' ? 'delay' : 'modulation'} has its place)`);
      if (auto) { d[27] = 2; d.set([100, 100, 0], 28); if (!main) { V.selectFx(F, d, 9); } d[13] = 1; near('Wah', 'Auto wah'); } else if (on(fx.wah)) { d[26] = 64; near('Wah', 'Wah'); }
    } else {
      const comp = on(fx.compressor), auto = on(fx.wah) && !/PEDAL/i.test(fx.wah.type || ''), dl = on(fx.delay);
      const t = dl ? (!mod ? (/PING/i.test(fx.delay.type || '') ? 2 : /ECHO|TAPE/i.test(fx.delay.type || '') ? 0 : 1) : { phaser: 3, flanger: 4 }[kind] ?? 6) : mod ? { rotary: 15, phaser: 11, flanger: 13, tremolo: 14, chorus: 12 }[kind] : comp ? 9 : auto ? 10 : null;
      if (t !== null) V.selectFx(F, d, t);
      if (comp) { d[16] = 1; d[17] = up(1 - (fx.compressor.threshold ?? 0.5)); d[18] = 48; near('Compressor', 'Compressor'); } else if (auto) { d[16] = 2; d.set([55, 83, 71, 66], 17); near('Wah', 'Auto wah'); }
      if (comp && auto) r.dropped.push('Wah (the compressor has its place)');
      if (on(fx.wah) && !auto) { d[15] = 64; near('Wah', 'Wah'); }
      if (dl) { delayTo(fx.delay); d[26] = up(fx.delay.level ?? 0.4); if (fx.delay.feedback !== undefined) d[25] = up(fx.delay.feedback); near('Delay', V.GTR_DELAY[d[21]]); }
      if (mod) { d[27] = { rotary: 0, phaser: 1, tremolo: 2, chorus: 4, flanger: 6 }[kind]; d[31] = up(mod.level ?? 0.5); if (mod.rate !== undefined) d[28] = up(mod.rate); if (mod.depth !== undefined) d[29] = up(mod.depth); if (d[27] !== 1 && d[27] !== 6) d[30] = 64; near('Modulation', V.GTR_POST[d[27]][0]); }
      if (on(fx.reverb)) {
        const rt = fx.reverb.type || '', s = (fx.reverb.time ?? 0.06) * 25, exact = V.REVERBS.findIndex((q) => q.toUpperCase() === rt.toUpperCase());
        const list = /SPRING/i.test(rt) ? [5, 6] : /EARLY|AMBIEN|GATE/i.test(rt) ? [7, 8] : [0, 1, 2, 3, 4];
        d[12] = exact >= 0 ? exact : list.reduce((b, i) => (Math.abs(Math.log((SECONDS[i]) / Math.max(s, 0.05))) < Math.abs(Math.log(SECONDS[b] / Math.max(s, 0.05))) ? i : b)); d[10] = 1; d[6] = up(fx.reverb.level ?? 0.3); near('Reverb', V.REVERBS[d[12]]);
      }
    }
    for (const k of Object.keys(fx)) if (!['reverb', 'delay', 'modulation', 'chorus', 'distortion', 'compressor', 'wah'].includes(k)) r.dropped.push(k === 'eq' ? 'EQ bands (the unit has the tone controls of its amp)' : `Effect ${k}`);
    return { data: prepare(d), report: tidy(r) };
  }

  // -------------------------------------------------------------- definition
  const isOwn = (raw) => msg.is(raw);
  const def = {
    coverage: o.coverage,
    unitSetup: [{ name: 'MIDI OUT/THRU', value: 'OUT', where: 'MIDI function in EDIT mode (button A), then TAP', need: 'answers from the unit.', required: true, more: 'Set to THRU, the unit only passes on what it receives. The MIDI channel can be any: the editor finds it.' }],
    sysex: { manufacturer: [0x00, 0x20, 0x32], model: F.model }, deviceId: false, identity: false, keyboard: false,
    minGap: 5, gapAfter: (raw) => (msg.isPreset(raw) ? 15 : 0),
    describe, isOwn, isRequest: (raw) => msg.is(raw) && [1, 0x60, 0x61, 0x65].includes(raw[6]), recognise: isOwn,
    simulate, libraryItems, neverSend, rewriteOnSend, sendQuestion, beforeWrite, afterSend,
    skipOnSend: (raw) => (msg.is(raw) && [1, 2, 0x60, 0x61, 0x65].includes(raw[6]) ? 'request(s)' : null),
    objects: [
      {
        key: 'preset', page: 'Preset', icon: '◆', label: 'Edit buffer', size: F.size, autoLoad: true,
        init: () => startPreset('INIT'), fetch: readEdit, match: msg.isEdit, decode: msg.presetFrom, receive: (raw) => (msg.isEdit(raw) ? msg.presetFrom(raw) : null),
        params, name: nameOf, setName: (d, s) => V.setName(F, d, s),
        nameField: { length: 16, get: nameOf, set: (d, s) => V.setName(F, Uint8Array.from(d), s), chars: Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join(''), keys: nameKeys, help: 'The unit keeps the name but has no display for it: 16 letters, digits and signs', send: editOut },
        patchKinds: ['effect'], toCommon, fromCommon, cols: 4, layout: LAYOUT,
        note: `The two effect blocks${o.bass ? '' : ' and the delay'} can be combined freely here; the unit's EFFECTS knob has only ${F.fxs.length} fixed sets. Knobs turned on the unit move here too.`,
        sendAll: { label: 'Send to edit buffer', title: 'Send the whole preset to the unit to play; nothing is stored', memory: false, build: editOut },
        generator: fxGenerator({ params, layout: LAYOUT, alg: ['fx', 'pre', ...(o.bass ? [] : ['delay']), 'post'], label: 'Effect types' }),
        toSyx: (data) => msg.put(0x7f, prepare(data)), fromSyx, actions: [putBack],
        slots: {
          label: 'Presets', banks: [[0, 'Presets']], count: PRESETS, slotLabel: (_b, i) => presetLabel(i), note: 'Banks 1 to 25, presets A to E. Store writes the preset at once; what plays does not change.',
          writable: () => true, name: nameOf, fetch: (api, _b, i) => readPreset(api, i), recall: (_b, i, ctx) => [[0xc0 | channelOf(ctx), i]],
          scanBank: async (api, _b, onName) => { (await read(api, msg.getAll(), msg.isAll, msg.presetsFrom)).forEach((d, i) => onName(i, nameOf(d))); },
          store: (_b, i, _ctx, data) => [msg.put(i, prepare(data))],
        },
      },
      {
        key: 'unit', page: 'Unit settings', icon: '⚙', label: 'Settings', size: SIZE, autoLoad: true, init: initUnit, mainlib: false, fetch: readUnit, params: unitParams, cols: 3,
        layout: [...new Set(unitParams.map((p) => p.group))].map((group) => ({ group })), name: textOf,
        nameField: { length: 16, get: textOf, set: setText, chars: Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join(''), keys: Array.from({ length: 16 }, (_, i) => `text${i}`), label: 'Text in the unit', help: 'A line of 16 letters that the unit keeps, for example its owner. Only MIDI shows it', send: (d) => [msg.setText(textOf(d))] },
        note: 'These settings are for all presets. The unit keeps each one at once.',
        sendAll: { label: 'Send settings', title: 'Send every setting except the MIDI channel. The unit keeps them.', memory: true, build: unitOut },
      },
    ],
    requests: [
      { label: 'Edit buffer', bytes: () => [msg.get(0x7f)], expect: (l) => l.some(msg.isEdit), timeout: 3000 }, { label: 'All presets', bytes: () => [msg.getAll()], expect: (l) => l.some(msg.isAll), timeout: 8000 },
      { label: 'Text', bytes: () => [msg.text()], expect: (l) => l.some(msg.isText), timeout: 3000 }, { label: 'Version', bytes: () => [msg.hello()], expect: (l) => l.some(msg.isHello), timeout: 3000 },
    ],
    fullDump: [{ request: 'All presets', timeout: 8000, expect: (l) => l.some(msg.isAll), seconds: 3 }, { request: 'Edit buffer', expect: (l) => l.some(msg.isEdit), seconds: 1 }, { request: 'Text', expect: (l) => l.some(msg.isText), seconds: 1 }],
    midiNotes: [
      `SysEx F0 00 20 32 <channel - 1, or 7F for all> ${F.model.toString(16)} <message> ... F7. Every value of a preset also has a controller (see the help of each setting).`,
      `CC 1 or 27 is the wah pedal, CC 7 a volume pedal, CC 64 the TAP button. Program changes 0 to 124 select presets 1A to 25E, 127 ${o.bass ? 'switches the tuner on and off' : 'the tuner'}.`,
      ...(o.bass ? ['With the effect Delay / loop, CC 55 to 60 record and play a loop: 55 record, 56 play, 57 stop, 58 half (1) or normal (2) speed, 59 reverse, 60 play once. With MIDI synth the unit plays notes.'] : []),
      'All 125 presets in one message are taken only while the MIDI function is open on the unit. The editor writes them one by one, and that always works.',
    ],
  };
  return { def, test: { F, msg, undo, link, params, unitParams, startPreset, demoPreset, storesOf, beforeWrite, afterSend, applyCc, initUnit, textOf, toCommon, fromCommon, simulate } };
}

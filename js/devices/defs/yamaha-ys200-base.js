// Yamaha YS200 (YS100, B200) and TQ5: one operating system (YS200 V1.00, TQ5 V1.00; 128 KB HD6303 programs), a 4-operator
// voice with an effect, 100 preset + 100 user + 100 card voices, a MULTI mode of eight parts and an 8-track sequencer.
// The voice is the family's (yamaha-dx4.js: VCED, "LM  8976AE", "LM  8023AE") plus the effect "LM  8036EF" (bytes 121-123 of
// the editor's voice). Models: yamaha-ys200.js, yamaha-tq5.js; parameters: yamaha-ys200-params.js; sequences:
// yamaha-ys200-seq.js. Every message was run through both programs (tools/yamaha/check_ys200.mjs); not checked on a unit.
//
//   F0 43 1n 12 / 13 pp vv F7   voice parameters, as the TX81Z / DX11
//   F0 43 1n 10 pp vv F7        MULTI: part x 12 + byte (yamaha-ys200-params.js)
//   F0 43 1n 24 pp vv F7        00-03 system, 04-06 effect type / time / balance, 07 the voices format 4 carries
//                               (0: 00-31, 1-4: 25 from 00 / 25 / 50 / 75), 5B-7F panel keys (vv >= 40h: down)
//   F0 43 2n 7E "LM  8036EF" F7 -> EF, 8023AE, 8976AE, VCED (the voice)      "LM  8036S " -> EF, S (system 4 + MULTI 96)
//   F0 43 2n 7E "LM  8036SQ" F7 -> SQ, NSEQ (YS200 only)                     "LM  NSEQ  " -> NSEQ
//   Key 7B (to the sequencer) is never sent: the unit answers nothing there and only its own button leads back.

import { toast, confirmDialog } from '../../core/ui/dom.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { bulk, bulkHeader, parseBulk, parseParamChange, dumpRequest, dumpRequestHeader } from './yamaha-dx-sysex.js';
import { buildDX4, unpackVoice4, voiceName4, VCED4, VMEM4, ACED_AT, AT_AT, OPON4, opBase4 } from './yamaha-dx4.js';
import { DX11_TEXTS } from './yamaha-dx11.js';
import { textAt } from './yamaha-dx-voice.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { barTicks } from '../generic/groove/model.js';
import { ctlLabel, ctlOfMessage, knobMessages } from '../kurzweil-k2000/model/songgroove.js';
import { LCD_A00, byteName, charRange } from '../generic/namefield.js';
import * as P from './yamaha-ys200-params.js';
import { PRESET_NAMES } from './yamaha-ys200-presets.js';
import { PPQ, BEATS, MAX_BYTES, seqMessage, parseSeqMessage, toPattern, fromPattern, decodeTracks } from './yamaha-ys200-seq.js';

export const FX = 121; // the effect in the editor's voice
export const SIZE = 124;
const MEM_FX = 91; // and in a stored voice's 128 bytes
export const USER = 'user-voices';
const EF = 'LM  8036EF', AT = 'LM  8023AE', AE = 'LM  8976AE', S = 'LM  8036S ', SQ = 'LM  8036SQ', SEQ = 'LM  NSEQ  ';
export const KEY = { ONE: 0x5b, ZERO: 0x64, YES: 0x6a, TO_USER: 0x6b, TO_CARD: 0x6c, MULTI: 0x6d, PRESET: 0x74, USER: 0x75, CARD: 0x76, JOB: 0x78, STORE: 0x79 };
const chOf = (ctx) => ctx?.channel ?? 0;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

export const change = (c, group, p, v) => [0xf0, 0x43, 0x10 | c, group, p, v & 0x7f, 0xf7];
export const sys = (c, p, v) => change(c, 0x24, p, v);
/** Panel keys, each pressed and released. */
export const press = (c, ...keys) => keys.flatMap((k) => [sys(c, k, 127), sys(c, k, 0)]);
const digits = (n) => [Math.floor(n / 10), n % 10].map((d) => (d ? KEY.ONE + d - 1 : KEY.ZERO));
export const selectVoice = (c, bank, i) => [...press(c, KEY.PRESET + bank), [0xc0 | c, i]];
export const toMulti = (c) => press(c, KEY.JOB, KEY.MULTI);
export const groupRequest = (c, g) => [sys(c, 7, g), dumpRequest(c, 4)];
/** First voice and number of voices of a "voices" message by the group chosen before it. */
export const groupRange = (g) => (g >= 1 && g <= 4 ? [25 * (g - 1), 25] : [0, 32]);
const groupOf = (raw) => (raw?.length === 7 && raw[0] === 0xf0 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0x10 && raw[3] === 0x24 && raw[4] === 7 ? raw[5] : null);

const body = (raw, header, size) => { const b = parseBulk(raw); return b?.ok && b.header === header && b.body.length === size ? Uint8Array.from(b.body) : null; };
const effectOf = (raw) => body(raw, EF, 3);
const setupOf = (raw) => body(raw, S, 4 + P.MULTI_SIZE);
const songOf = (raw) => body(raw, SQ, P.SONG_SIZE);
const isBank = (raw) => { const b = parseBulk(raw); return !!(b?.ok && b.format === 4 && b.data.length === 32 * VMEM4); };
const own = (raw) => !!(effectOf(raw) || setupOf(raw) || songOf(raw) || parseSeqMessage(raw));

/** INIT VOICE as the unit fills an empty place with (VMEM). */
export const INIT = Uint8Array.from([
  ...Array(3).fill([0x1f, 0x1f, 0, 0x0f, 0x0f, 0, 0, 0, 4, 3]).flat(), 0x1f, 0x1f, 0, 0x0f, 0x0f, 0, 0, 0x5a, 4, 3,
  0, 0x23, 0, 0, 0, 0x62, 0x18, 4, 4, 0, 0x28, 0x32, 0, 0, 0, 0x32, 0, ...[...'INIT VOICE'].map((c) => c.charCodeAt(0)), 0x63, 0x63, 0x63, 0x32, 0x32, 0x32,
  ...Array(18).fill(0), 1, ...Array(36).fill(0)]);
/** What the unit does to a voice it keeps: PO as not SU, no chorus; no EG shift for OP1. */
export const vmemFix = (m) => { m[48] = (m[48] & 0x0d) | ((m[48] & 4) ? 0 : 2); m[79] &= 0x0f; return m; };

const TEXTS = {
  ...DX11_TEXTS,
  POLYMONO: ['poly', 'mono'],
  OSW: [...'01234567'],
  L: { ...DX11_TEXTS.L, fbl: 'Feed back', trps: 'Transpose', pbr: 'PB Range', lfs: 'Speed', pmd: 'Vibrato', amd: 'Tremolo', osw: 'Wave Input' },
};

const SONG_NAME = { ...byteName({ at: P.SONG_NAME, length: 8, map: LCD_A00 }), chars: charRange(32, 127, LCD_A00), help: 'ASCII as the LCD shows it: ¥ for \\, → and ← for ~ and DEL' };
export const songName = (d) => SONG_NAME.get(d).trim();

export function buildYS(M) {
  let base = null; // the family's own voice functions
  let group = 0; // the voices the next format 4 message carries
  const wide = (d, fx) => { const o = new Uint8Array(SIZE); o.set(d.subarray(0, FX)); o.set(fx ?? d.subarray(FX, SIZE), FX); return o; };
  const effectMsg = (c, d, at = FX) => bulkHeader(c, EF, d.subarray(at, at + 3));
  const init = () => wide(base.init(), Uint8Array.from(INIT.subarray(MEM_FX, MEM_FX + 3)));
  const voiceMsgs = (c, d) => [effectMsg(c, d), ...base.voiceMsgs(c, d)];
  const wholeVoice = (c, d) => [...voiceMsgs(c, d), ...((d[OPON4] & 15) !== 15 ? [change(c, 0x12, OPON4, d[OPON4] & 15)] : [])];
  const fromMem = (m) => { const u = unpackVoice4(m); return wide(base.full(u.vced, u.aced, u.at), Uint8Array.from(m.subarray(MEM_FX, MEM_FX + 3))); };
  const toMem = (d) => { const m = base.toMem(d); m.set(d.subarray(FX, SIZE), MEM_FX); return m; };
  const NO_ANSWER = `No answer from the ${M.name}. Check that it is out of the sequencer (press the synthesizer button) and that its Receive and Transmit channels are this page's MIDI channel.`;
  async function ask(api, bytes, match, timeout) {
    try {
      const r = await api.g.client.request(Uint8Array.from(bytes), { match: (_m, raw) => match(raw), timeout: timeout ?? api.g.client.s.timeout + 1500 });
      return r.raw ?? r;
    } catch (e) { if (/^No reply from/.test(e?.message ?? '')) throw new Error(NO_ANSWER); throw e; }
  }

  // ---------------------------------------------------------------- voice
  const voiceOf = (msgs) => {
    const v = msgs.findLast?.((m) => base.isV(m));
    if (!v) return null;
    const a = msgs.find((m) => base.isA(m)), t = msgs.find((m) => base.isT(m)), e = msgs.map(effectOf).find(Boolean);
    return wide(base.full(parseBulk(v).data, a ? parseBulk(a).body : null, t ? parseBulk(t).body : null), e ?? init().subarray(FX));
  };
  async function readVoice(api) {
    const got = [];
    await ask(api, dumpRequestHeader(chOf(api.ctx), EF), (r) => { got.push(r); return base.isV(r); });
    return voiceOf(got);
  }
  const cache = (ctx) => (ctx?.data?.[USER] && ctx.loaded?.has?.(USER) ? ctx.data[USER] : null);
  const keepGroup = (into, raw, g) => { const [first, n] = groupRange(g); into.set(parseBulk(raw).data.subarray(0, n * VMEM4), first * VMEM4); return [first, n]; };
  async function readUser(api, onName) {
    const c = chOf(api.ctx);
    const all = new Uint8Array(100 * VMEM4);
    try {
      for (let g = 1; g <= 4; g++) {
        api.send(sys(c, 7, g));
        const [first, n] = keepGroup(all, await ask(api, dumpRequest(c, 4), isBank, 6000), g);
        for (let i = first; i < first + n; i++) onName?.(i, textAt(all, i * VMEM4 + 57));
      }
    } finally { api.send(sys(c, 7, 0)); }
    api.g.objectData[USER] = all;
    api.g.loadedKeys?.add(USER);
    return all;
  }
  /** The unit stores its edit buffer as its own STORE page does: one place, nothing else touched. */
  const storeVoice = (c, bank, i, d) => [
    ...press(c, KEY.USER), ...wholeVoice(c, d), sys(c, 3, 0),
    ...press(c, KEY.STORE, bank === 2 ? KEY.TO_CARD : KEY.TO_USER, ...digits(i), KEY.YES, KEY.YES), ...selectVoice(c, bank, i),
  ];

  function voicePage(def, tools) {
    const o = def.objects.find((x) => x.key === 'voice');
    base = tools;
    const F = { ...o };
    const p = (k) => o.params.find((x) => x.key === k);
    for (let op = 1; op <= 4; op++) {
      p(`op${op}_ar`).min = 1;
      Object.assign(p(`op${op}_osw`), { help: 'The operator\'s waveform, a digit of "Input-4Nos!" (OP1 to OP4) on the unit.' });
      p(`op${op}_fixrg`).dynamic = (d) => ({ hidden: !d[p(`op${op}_fix`).offset] });
    }
    p('op1_shft').hidden = true; p('ch').hidden = true; // the unit always holds 0 there
    o.params = [...o.params, ...P.effectParams(FX)];
    o.layout = [o.layout[0], { group: 'Effect' }, ...o.layout.slice(1)];
    Object.assign(o, {
      size: SIZE, init, autoLoad: true, fetch: readVoice,
      note: 'Changes play at once (not in MULTI mode or the sequencer). Store keeps the voice in a user or card place.',
      sendParam: (q, v, d, ctx) => (q.fx === undefined ? F.sendParam(q, v, d, ctx) : sys(chOf(ctx), 4 + q.fx, d[q.offset])),
      sendAll: { label: 'Send to edit buffer', title: 'Send the whole voice with its effect', build: (d, ctx) => wholeVoice(chOf(ctx), d) },
      toSyx: (d, ctx) => voiceMsgs(chOf(ctx), d),
      fromSyx: (msgs) => { const v = voiceOf(msgs); if (v) return v; const b = msgs.find(isBank); return b ? fromMem(parseBulk(b).data.subarray(0, VMEM4)) : null; },
      receive: (raw, d, ctx) => {
        const g = groupOf(raw);
        if (g !== null) { group = g; return null; }
        const e = effectOf(raw);
        if (e) return wide(d, e);
        const pc = parseParamChange(raw);
        if (pc && raw[3] === 0x24 && raw[4] >= 4 && raw[4] <= 6 && pc.channel === chOf(ctx)) { const n = Uint8Array.from(d); if (raw[4] === 4) P.setEffect(n, FX, clamp(raw[5], 0, 10)); else n[FX + raw[4] - 4] = raw[5]; return n; }
        if (isBank(raw)) {
          if (!ctx?.data) return null;
          const all = (ctx.data[USER] ??= new Uint8Array(100 * VMEM4));
          const [first, n] = keepGroup(all, raw, group);
          if (group === 4) ctx.loaded?.add?.(USER);
          toast(`User voices ${first} to ${first + n - 1} received`, 'good', 2000);
          return null;
        }
        const n = F.receive(raw, d.subarray(0, FX), ctx);
        return n ? wide(n, d.slice(FX)) : null;
      },
      actions: [
        { label: 'Init', title: 'The unit\'s INIT VOICE, not sent until you press Send', run: (api) => api.setData(init()) },
        { label: 'Get 100 voices', title: 'Read the user voices from the unit', run: async (api) => { await readUser(api, (i, name) => api.g.setSlotName('voice', 1, i, name)); api.toast('100 user voices received', 'good', 2000); api.setData(Uint8Array.from(api.data)); } },
      ],
      slots: {
        label: 'Voices', banks: P.BANKS, count: 100, slotLabel: (_b, i) => String(i).padStart(2, '0'),
        names: (b, ctx) => { if (b === 0) return PRESET_NAMES; const all = b === 1 ? cache(ctx) : null; return all ? Array.from({ length: 100 }, (_, i) => textAt(all, i * VMEM4 + 57)) : null; },
        scannable: (b) => b === 1,
        scanBank: (api, _b, onName) => readUser(api, onName),
        name: voiceName4,
        note: (b) => ['Edit and Play select the voice on the unit.', 'Edit and Play select the voice on the unit. Store writes that place only.', 'Needs a formatted card in the unit. A name shows once its voice has been opened.'][b],
        recall: (b, i, ctx) => selectVoice(chOf(ctx), b, i),
        fetch: async (api, b, i) => { api.send(selectVoice(chOf(api.ctx), b, i)); return readVoice(api); },
        writable: (b) => b > 0,
        store: (b, i, ctx, d) => { if (b === 1) cache(ctx)?.set(toMem(d), i * VMEM4); return storeVoice(chOf(ctx), b, i, d); },
      },
      toCommon: (d) => {
        const c = F.toCommon(d.subarray(0, FX));
        const [type, time, bal] = d.subarray(FX);
        if ([4, 5, 6, 8].includes(type)) c.effects = { delay: { type: P.EFFECTS[type], time: time / 75, level: bal / 99 } };
        else if (type) c.effects = { reverb: { type: P.EFFECTS[type], time: time / P.timeMax(type), level: bal / 99 } };
        c.extra.ysfx = toBase64(Uint8Array.from(d.subarray(FX, SIZE)));
        return c;
      },
      fromCommon: (c, b0) => {
        const { data, report } = F.fromCommon(c, b0 ? b0.subarray(0, FX) : null);
        const fx = new Uint8Array(3);
        if (c?.extra?.ysfx) { fx.set(fromBase64(c.extra.ysfx).subarray(0, 3)); report.mapped.push('the effect'); } else {
          const { reverb, delay } = c?.effects ?? {};
          const e = delay?.level > 0 && !(reverb?.level > delay.level) ? delay : reverb?.level > 0 ? reverb : null;
          if (e) {
            const type = e === delay ? 4 : 1;
            fx.set([type, e.time === undefined ? P.EFFECT_TIME[type] : clamp(e.time * P.timeMax(type), 0, P.timeMax(type)), clamp(e.level * 99, 0, 99)]);
            report.approximated.push(`${type === 4 ? 'Delay' : 'Reverb'} as the one effect of the ${M.name}`);
            report.dropped = report.dropped.filter((x) => x !== 'effects');
            if (c.effects.modulation || (reverb && delay)) report.dropped.push('the other effects');
          }
        }
        return { data: wide(data, fx), report: tidy(report) };
      },
    });
  }

  // ---------------------------------------------------------------- MULTI
  const multiMsg = (c, system, d) => bulkHeader(c, S, [...system, ...d]);
  const systemNow = (ctx) => (ctx?.loaded?.has?.('system') && ctx.data?.system) || Uint8Array.from([64, chOf(ctx), chOf(ctx), 0]);
  const readMulti = async (api) => {
    const c = chOf(api.ctx);
    api.send(toMulti(c)); // outside MULTI mode the unit reports another copy
    let sum = null;
    await ask(api, dumpRequestHeader(c, S), (r) => { sum = setupOf(r); return !!sum; });
    return sum.slice(4);
  };
  const multiObj = {
    key: 'multi', page: 'Multi', icon: '▤', label: 'Multi', size: P.MULTI_SIZE, init: P.initMulti, params: P.MULTI, cols: 2,
    sections: [{ key: 'parts', label: 'MIDI channels' }, ...Array.from({ length: P.PARTS }, (_, i) => ({ key: `part${i}`, label: `Part ${i + 1}` }))],
    namesFrom: ['voice'],
    multi: {
      tab: 'parts', label: 'Parts', count: P.PARTS, section: (i) => `part${i}`, partLabel: (i) => `Part ${i + 1}`,
      on: (i, d) => d[i * P.PART_SIZE] > 0,
      columns: [
        { label: 'Receive Ch', params: ['Receive Ch'], role: 'channel' }, { label: 'Max Notes', params: ['Max Notes'] },
        { label: 'Voice', params: ['Voice bank', 'Voice No.'], role: 'patch' }, { label: 'Volume', params: ['Volume'], role: 'level' }, { label: 'Pan', params: ['Pan'], role: 'pan' },
        { label: 'Limit low', params: ['Limit low'] }, { label: 'Limit high', params: ['Limit high'] },
      ],
      note: 'The unit plays 8 notes in all: Max Notes shares them out, and 0 silences a part. Lower one before raising another.',
    },
    note: 'Reading or sending this page puts the unit in MULTI mode. Play on the Voice page leaves it.',
    fetch: readMulti,
    sendParam: (p, _v, d, ctx) => change(chOf(ctx), 0x10, p.offset, d[p.offset]),
    receive: (raw) => setupOf(raw)?.slice(4) ?? null,
    sendAll: { memory: true, label: 'Send', title: 'Put the unit in MULTI mode and send all eight parts', build: (d, ctx) => [...toMulti(chOf(ctx)), multiMsg(chOf(ctx), systemNow(ctx), P.shareNotes(Uint8Array.from(d)))] },
    toSyx: (d, ctx) => multiMsg(chOf(ctx), systemNow(ctx), d),
    fromSyx: (msgs) => { const s = msgs.map(setupOf).find(Boolean); return s ? P.shareNotes(s.slice(4)) : null; },
    actions: [{ label: 'Init', title: 'One part with all 8 notes on channel 1, not sent until you press Send', run: (api) => api.setData(P.initMulti()) }],
    toCommon: (d) => multiToCommon(d, M.name), fromCommon: (c, b) => multiFromCommon(c, b ?? P.initMulti(), M.name),
  };
  const systemObj = {
    key: 'system', page: 'System', icon: '⚙', label: 'System', size: 4, init: () => Uint8Array.from([64, 0, 0, 0]), params: P.SYSTEM, cols: 3,
    note: 'Each change is sent as you make it.',
    request: (ctx) => dumpRequestHeader(chOf(ctx), S), match: (r) => !!setupOf(r), decode: (r) => setupOf(r).slice(0, 4),
    receive: (raw) => setupOf(raw)?.slice(0, 4) ?? null,
    sendParam: (p, _v, d, ctx) => sys(chOf(ctx), p.offset, d[p.offset]),
    toSyx: (d, ctx) => P.SYSTEM.map((p) => sys(chOf(ctx), p.offset, d[p.offset])),
    fromSyx: (msgs) => { const s = msgs.map(setupOf).find(Boolean); return s ? s.slice(0, 4) : null; },
  };

  // ---------------------------------------------------------------- song: setup and sequence
  const songMsg = (c, d) => bulkHeader(c, SQ, d);
  const SEQ_WAIT = 15000;
  /** Song setup (YS200) and sequence as the unit holds them: { song | null, bytes }. */
  async function readSong(api) {
    let song = null, seq = null;
    await ask(api, dumpRequestHeader(chOf(api.ctx), M.songRequest ? SQ : SEQ), (r) => { song = songOf(r) ?? song; seq = parseSeqMessage(r); return !!seq; }, SEQ_WAIT);
    if (!seq.ok) throw new Error('The sequence arrived damaged (checksum). Read it again.');
    return { song, bytes: seq.bytes };
  }
  /** Setup and sequence to the unit, which takes a sequence only on its MIDI BULK In page. */
  async function sendSong(api, song, bytes) {
    const ok = await confirmDialog(`Send the song to the ${M.name}`, `This replaces the song the ${M.name} has selected. On the unit press ${M.songKeys}, JOB, Card, then MIDI BULK In [yes] twice. When it shows "Waiting!", press Send.`, 'Send', true);
    if (!ok) { const e = new Error('Not sent.'); e.quiet = true; throw e; }
    const c = chOf(api.ctx);
    api.send([songMsg(c, song), seqMessage(c, bytes)]);
    await api.g.client.drain?.();
    return ['Check that the unit shows "Received!".', `Then press ${M.synthKey} on it: in its sequencer it takes nothing else from the editor.`];
  }
  const songObj = {
    key: 'song', page: 'Song setup', icon: '♫', label: 'Song setup', size: P.SONG_SIZE, init: P.initSong, params: P.SONG, cols: 2, notLive: true,
    sections: [{ key: 'tracks', label: 'Tracks' }, { key: 'song', label: 'Song' }],
    namesFrom: ['voice'],
    name: songName, setName: (d, n) => SONG_NAME.set(d, n),
    nameField: { ...SONG_NAME, keys: Array.from({ length: 8 }, (_, i) => `name${i + 1}`), send: () => [] },
    note: M.songRequest ? 'Name, tempo, effect and track voices of the song selected in the sequencer. Send replaces them; the notes are on the Song page.'
      : 'Name, tempo, effect and track voices of a song. The TQ5 never reports them, so this page starts empty. Send on the Song page sends them with the notes.',
    ...(M.songRequest ? {
      request: (ctx) => dumpRequestHeader(chOf(ctx), SQ), match: (r) => !!songOf(r), decode: songOf,
      sendAll: { memory: true, label: 'Send', title: 'Replace the setup of the song selected in the sequencer', build: (d, ctx) => songMsg(chOf(ctx), P.shareNotes(Uint8Array.from(d), 3)) },
    } : {}),
    receive: (raw) => songOf(raw),
    toSyx: (d, ctx) => songMsg(chOf(ctx), d),
    fromSyx: (msgs) => { const s = msgs.map(songOf).find(Boolean); return s ? P.shareNotes(s, 3) : null; },
    toCommon: (d) => songToCommon(d, M.name), fromCommon: (c, b) => songFromCommon(c, b ?? P.initSong(), M.name),
    actions: [{ label: 'Init', title: 'An empty setup, not sent', run: (api) => api.setData(P.initSong()) }],
  };

  const songOpts = (d) => ({ timeSig: BEATS[d[36]] ?? [4, 4], tempo: d[35] + 60, name: songName(d) });
  /** The song setup with a pattern's tempo, beat and name. */
  function songWith(d, p) {
    const s = P.shareNotes(Uint8Array.from(d), 3);
    s[35] = clamp((p.tempo ?? 120) - 60, 0, 120);
    const beat = BEATS.findIndex(([n, k]) => n === p.timeSig?.[0] && k === p.timeSig?.[1]);
    if (beat < 0) throw new Error(`The ${M.name} has no ${p.timeSig?.join('/')} time: 1/4 to 4/4 or 1/8 to 8/8.`);
    s[36] = beat;
    return s;
  }
  let back = null;
  const groove = {
    pages: ['pattern'], labels: { pattern: 'Song' }, ppq: PPQ,
    parts: Array.from({ length: 8 }, (_, i) => ({ key: `t${i + 1}`, label: `Track ${i + 1}`, kind: 'melodic', channel: i })),
    patterns: {
      label: 'Song', banks: [['s', 'Selected song']], count: 1, slotLabel: () => 'Selected song', window: { bars: 8 },
      note: () => `The song selected in the ${M.name}'s sequencer. Get reads it with the unit out of the sequencer.`,
      read: async (api) => {
        const { song, bytes } = await readSong(api);
        if (song) { api.setData('song', song); api.g.loadedKeys?.add('song'); }
        return toPattern(bytes, songOpts(song ?? api.data('song')));
      },
      write: async (api, _b, _i, p) => {
        const song = songWith(api.data('song'), p);
        const silent = Array.from({ length: 8 }, (_, t) => t).filter((t) => !song[t * 3] && p.events.some((e) => e.part === `t${t + 1}` && e.ctl === undefined));
        const bytes = fromPattern(p);
        if (bytes.length > MAX_BYTES) throw new Error(`The song is too long for the ${M.name}: ${bytes.length} bytes of about ${MAX_BYTES}.`);
        const lines = await sendSong(api, song, bytes);
        if (p.events.some((e) => e.ctl === 'poly')) lines.push(`Left out: poly pressure (the ${M.name} keeps none).`);
        api.setData('song', song);
        return [...lines, ...(silent.length ? [`Silent on the unit, Max notes is 0 (Song setup): track ${silent.map((t) => t + 1).join(', ')}.`] : [])];
      },
      writable: () => true,
      empty: () => toPattern([], songOpts(P.initSong())),
      lengths: (p) => { const n = Math.ceil(p.length / barTicks(p)); return Array.from({ length: Math.min(999, Math.max(64, n + 32)) }, (_, i) => [i + 1, `${i + 1} bar${i ? 's' : ''}`]); },
      limits: { velocity: [1, 127], maxGate: 0xfff * 4 },
      toSyx: (p, _b, _i, ctx) => seqMessage(chOf(ctx), fromPattern(p)),
    },
    transport: { tempo: { min: 60, max: 180, step: 1 }, unit: false, clock: 'none', note: 'The editor plays the tracks on the MULTI mode\'s parts, with the voices of the Song setup page. Stop puts the multi back; the unit stays in MULTI mode.' },
    preview: {
      label: 'Editor plays', preparing: 'Giving the parts the song\'s voices',
      channel: (part) => part.channel ?? null,
      knob: (_part, ctl, value, ch, e) => knobMessages(ctl, value, ch, e),
      async prepare(api, _p, { current }) {
        const c = chOf(api.ctx);
        const a = { ...api, get ctx() { return api.ctx; } };
        const voice = await readVoice(a);
        const multi = await readMulti(a);
        if (!current()) return false;
        const song = P.shareNotes(Uint8Array.from(api.data('song')), 3);
        const next = P.initMulti();
        for (let t = 0; t < 8; t++) next.set([song[t * 3], song[t * 3 + 1], song[t * 3 + 2], t], t * P.PART_SIZE);
        back = { multi, fx: voice.slice(FX) };
        api.send([multiMsg(c, systemNow(api.ctx), next), effectMsg(c, song, 24)]);
        await api.g.client.drain?.();
        return true;
      },
      async finish(api) {
        if (!back) return;
        const { multi, fx } = back;
        back = null;
        const c = chOf(api.ctx);
        api.send([multiMsg(c, systemNow(api.ctx), multi), effectMsg(c, fx, 0)]);
        await api.g.client.drain?.();
      },
    },
    motion: { controls: (p, part) => {
      const used = new Set([1]);
      for (const e of p?.events ?? []) if (e.part === part?.key && e.ctl !== undefined && !['prog', 'poly'].includes(e.ctl)) used.add(e.ctl);
      return [...used].map((k) => ({ key: k, label: ctlLabel(k), min: 0, max: k === 'bend' ? 16383 : 127 }));
    } },
    ctlLabel: (k) => ctlLabel(k), ctlRange: (k) => (k === 'bend' ? { min: 0, max: 16383 } : null),
    record: { live: { ctl: (_part, b) => ctlOfMessage(b), note: 'Notes and controllers go into the track.' }, tracker: true },
  };

  // ---------------------------------------------------------------- libraries
  function libraryItems(msgs) {
    const items = [];
    let g = 0, from = -1, parts = [];
    msgs.forEach((m, k) => {
      const chosen = groupOf(m);
      if (chosen !== null) { g = chosen; return; }
      if (effectOf(m) || base.isT(m) || base.isA(m)) { if (from < 0) from = k; parts.push(m); return; }
      if (base.isV(m)) {
        const d = voiceOf([...parts, m]);
        items.push({ key: `v${k}`, label: `Voice "${voiceName4(d)}"`, name: voiceName4(d), object: 'voice', data: d, msgs: [...parts, m] });
      } else if (isBank(m)) {
        const [first, n] = groupRange(g);
        const { data, channel } = parseBulk(m);
        for (let i = 0; i < n; i++) {
          const d = fromMem(data.subarray(i * VMEM4, (i + 1) * VMEM4));
          items.push({ key: `b${k}-${i}`, label: `${String(first + i).padStart(2, '0')} ${voiceName4(d)}`, name: voiceName4(d), object: 'voice', data: d, msgs: voiceMsgs(channel, d).map((x) => Uint8Array.from(x)) });
        }
      } else if (setupOf(m)) items.push({ key: `s${k}`, label: 'Multi', name: 'Multi', object: 'multi', data: P.shareNotes(setupOf(m).slice(4)), msgs: [...toMulti(parseBulk(m).channel).map((x) => Uint8Array.from(x)), m] });
      else if (songOf(m)) items.push({ key: `q${k}`, label: `Song setup "${songName(songOf(m))}"`, name: songName(songOf(m)), object: 'song', data: P.shareNotes(songOf(m), 3), msgs: [m] });
      else if (parseSeqMessage(m)) items.push({ key: `n${k}`, label: `Sequence, ${decodeTracks(parseSeqMessage(m).bytes).length} tracks (send it while the unit shows "Waiting!")`, name: '', msgs: [m] });
      else if (parseParamChange(m) === null) items.push({ key: `m${k}`, label: `Message ${k + 1}`, name: '', msgs: [m] });
      from = -1; parts = [];
    });
    return items;
  }
  const REQ = (label, bytes, timeout) => ({ label, bytes, ...(timeout ? { timeout } : {}) });
  const groups = [1, 2, 3, 4].map((g) => { const [first, n] = groupRange(g); return { g, label: `User voices ${String(first).padStart(2, '0')}-${first + n - 1}` }; });
  const songLabel = M.songRequest ? 'Song (setup and sequence)' : 'Sequence';

  const def = buildDX4({
    id: M.id, name: M.name, T: TEXTS, init: INIT, aced: true, at: true, peg: true, requests: true,
    notKept: { 70: 0, 113: 0 }, finLimit: true, vmemFix, deviceIds: M.deviceIds, noAnswer: NO_ANSWER,
    recognise: own, formats: [0x0a, 0x7e], prefer: (msgs) => (msgs.some(own) ? 3 : 0.9),
    coverage: M.coverage, unitSetup: M.unitSetup,
    extend(d, tools) { voicePage(d, tools); d.objects.push(multiObj, systemObj, songObj); },
  });
  const describe0 = def.describe;
  return Object.assign(def, {
    libraryItems, groove,
    simulate: () => simulator({ M, init, fromMem, toMem, voiceMsgs, base }),
    describe: (raw) => {
      const s = parseSeqMessage(raw);
      if (s) return `${M.name} sequence, ${decodeTracks(s.bytes).length} tracks${s.ok ? '' : ' (damaged)'}`;
      if (raw?.[0] === 0xf0 && raw[1] === 0x43 && (raw[2] & 0xf0) === 0x10 && raw.length === 7) {
        const [, , , g, p, v] = raw;
        if (g === 0x10) return `${M.name} MULTI part ${Math.floor(p / 12) + 1} byte ${p % 12} = ${v}`;
        if (g === 0x24) return `${M.name} ${p < 4 ? P.SYSTEM[p].label : p < 7 ? `effect ${['type', 'time', 'balance'][p - 4]}` : p === 7 ? 'voice group' : `panel key ${p.toString(16).toUpperCase()}`} = ${v}`;
      }
      return describe0(raw);
    },
    requests: [
      REQ('Voice', (ctx) => dumpRequestHeader(chOf(ctx), EF)),
      ...groups.map(({ g, label }) => REQ(label, (ctx) => groupRequest(chOf(ctx), g), 6000)),
      REQ('Multi and system (puts the unit in MULTI mode)', (ctx) => [sys(chOf(ctx), 7, 0), ...toMulti(chOf(ctx)), dumpRequestHeader(chOf(ctx), S)], 4000),
      REQ(songLabel, (ctx) => dumpRequestHeader(chOf(ctx), M.songRequest ? SQ : SEQ), SEQ_WAIT),
    ],
    fullDump: [
      { request: 'Voice', expect: 4, accept: (r) => !!effectOf(r) || base.isT(r) || base.isA(r) || base.isV(r), entry: 'Voice' },
      ...groups.map(({ label }) => ({ request: label, expect: 1, accept: isBank, seconds: 2, entry: label })),
      { request: 'Multi and system (puts the unit in MULTI mode)', expect: 1, accept: (r) => !!setupOf(r), entry: 'Multi' },
      { request: songLabel, expect: M.songRequest ? 2 : 1, accept: (r) => !!(songOf(r) || parseSeqMessage(r)), seconds: 4, entry: songLabel },
    ],
    afterFullDump,
  });

  /** The dump as it can be sent back: each group of voices after its choice, the multi after the keys of MULTI mode. */
  function afterFullDump({ results }) {
    let g = 0;
    for (const r of results) {
      if (!r.messages?.length) continue;
      const c = r.messages[0][2] & 15;
      const step = groups.find((x) => r.step?.label === x.label);
      const put = (before, after = []) => { r.messages = [...before, ...r.messages, ...after].map((x) => Uint8Array.from(x)); r.count = r.messages.length; };
      if (isBank(r.messages[0])) { g = step?.g ?? g + 1; put([sys(c, 3, 0), sys(c, 7, g)], [sys(c, 7, 0)]); } else if (setupOf(r.messages.at(-1))) put(toMulti(c));
    }
  }
}

// ------------------------------------------------------------------ Head Library: MULTI
const FAMILY = 'yamaha-ys200';
export function multiToCommon(d, model) {
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: 'multi',
    parts: Array.from({ length: P.PARTS }, (_, i) => {
      const b = d.subarray(i * P.PART_SIZE, (i + 1) * P.PART_SIZE);
      return { on: b[0] > 0, channel: b[3] & 15, low: b[4], high: b[5], bank: ['preset', 'internal', 'card'][b[1]], program: b[2], level: b[8] / 99, transpose: b[7] - 24, pan: [0, -1, 1, 0][b[9] & 3] };
    }),
    extra: { family: FAMILY, model, multi: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) },
  };
}
export function multiFromCommon(c, base, model) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.multi) {
    d.set(fromBase64(c.extra.multi).subarray(0, d.length));
    r.mapped.push('all eight parts');
    return { data: d, report: r };
  }
  const parts = (c?.parts || []).filter((p) => p && p.on !== false);
  const used = parts.slice(0, P.PARTS);
  if (parts.length > P.PARTS) r.dropped.push(`${parts.length - P.PARTS} part(s) beyond the ${model}'s eight`);
  for (let i = 0; i < P.PARTS; i++) {
    const b = i * P.PART_SIZE, p = used[i];
    d[b] = p ? Math.floor(8 / used.length) + (i < 8 % used.length ? 1 : 0) : 0;
    if (!p) continue;
    if (Number.isInteger(p.channel)) d[b + 3] = clamp(p.channel, 0, 15);
    d[b + 4] = clamp(p.low ?? 0, 0, 127); d[b + 5] = Math.max(d[b + 4], clamp(p.high ?? 127, 0, 127));
    if (typeof p.level === 'number') d[b + 8] = clamp(p.level * 99, 0, 99);
    if (typeof p.transpose === 'number') { d[b + 7] = clamp(p.transpose, -24, 24) + 24; if (Math.abs(p.transpose) > 24) r.approximated.push(`Part ${i + 1}: transpose limited to two octaves`); }
    if (typeof p.pan === 'number') d[b + 9] = p.pan < -0.34 ? 1 : p.pan > 0.34 ? 2 : 3;
  }
  if (used.length) {
    r.mapped.push('Parts: channel, key range, level, transpose');
    r.approximated.push('Pan as left, both or right', 'The 8 notes shared equally', 'Voices left to choose (another instrument\'s program numbers do not apply)');
  }
  if (c?.effects && Object.keys(c.effects).length) r.dropped.push('Effects (they belong to the voice)');
  if (c?.tempo) r.dropped.push('Tempo and arpeggio');
  return { data: d, report: tidy(r) };
}

/** A song setup in the shared model: its tracks as the parts of a multi, the rest kept for a YS200 or TQ5. */
export function songToCommon(d, model) {
  const m = P.initMulti();
  for (let t = 0; t < 8; t++) m.set(d.subarray(t * 3, t * 3 + 3), t * P.PART_SIZE);
  const c = multiToCommon(m, model);
  const bytes = Uint8Array.from(d);
  Object.assign(c.extra, { song: toBase64(bytes), match: hashBytes(bytes.filter((_, i) => i < P.SONG_NAME || i >= P.SONG_NAME + 8)) });
  return c;
}
export function songFromCommon(c, base, model) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  const own = c?.extra?.family === FAMILY ? c.extra : null;
  if (own?.song) {
    d.set(fromBase64(own.song).subarray(0, d.length));
    r.mapped.push('the whole song setup');
    return { data: d, report: r };
  }
  const { data: m, report } = multiFromCommon(c, P.initMulti(), model);
  for (let t = 0; t < 8; t++) d.set(m.subarray(t * P.PART_SIZE, t * P.PART_SIZE + 3), t * 3);
  if (own) r.mapped.push('Max notes and voice of each part, as tracks');
  else r.approximated.push('Parts as tracks: the 8 notes shared equally', 'Voices left to choose (another instrument\'s program numbers do not apply)');
  r.dropped.push('Channels, key ranges, levels, pan, detune and transpose (tracks have none)', ...report.dropped);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode: a unit in memory
function simulator({ M, init, fromMem, toMem, voiceMsgs, base }) {
  const make = (name, i) => { const d = init(); d[52] = i & 7; d[opBase4(2) + 10] = 40 + (i * 7) % 40; for (let k = 0; k < 10; k++) d[77 + k] = name.charCodeAt(k) || 32; P.setEffect(d, FX, i % 11); return toMem(d); };
  const unit = {
    banks: [PRESET_NAMES.map(make), PRESET_NAMES.map((n, i) => make(i < 40 ? n : 'INIT VOICE', i)), PRESET_NAMES.map(() => Uint8Array.from(INIT))],
    voice: init(), bank: 1, no: 0, group: 0, multiMode: false, page: null, digits: [], to: 1,
    system: Uint8Array.from([64, 0, 0, 1]), multi: P.initMulti(), song: P.initSong(), seq: null,
  };
  [...'DEMO    '].forEach((ch, i) => { unit.song[P.SONG_NAME + i] = ch.charCodeAt(0); });
  unit.song.set([5, 0, 0, 3, 0, 20], 0);
  const beat = 96;
  unit.seq = fromPattern({ ppq: PPQ, timeSig: [4, 4], length: 8 * beat, events: [
    ...[60, 64, 67, 72, 67, 64, 60, 55].map((note, i) => ({ part: 't1', tick: i * beat, note, vel: 100, gate: 72 })),
    ...[36, 43, 36, 43].map((note, i) => ({ part: 't2', tick: i * 2 * beat, note, vel: 90, gate: 150 }))] });
  const load = () => { unit.voice = fromMem(unit.banks[unit.bank][unit.no]); };
  load();
  const c = () => unit.system[2];
  const S96 = () => bulkHeader(c(), S, [...unit.system, ...unit.multi]);
  const ef = () => bulkHeader(c(), EF, unit.voice.subarray(FX, SIZE));
  const key = (k) => {
    if (k >= KEY.PRESET && k <= KEY.CARD) { unit.bank = k - KEY.PRESET; unit.multiMode = false; unit.page = null; load(); } else if (k === KEY.JOB) unit.page = 'job';
    else if (k === KEY.STORE) { unit.page = 'store'; unit.digits = []; unit.to = 1; } else if (unit.page === 'store') {
      if (k === KEY.TO_USER || k === KEY.TO_CARD) unit.to = k === KEY.TO_USER ? 1 : 2;
      else if (k >= KEY.ONE && k <= KEY.ZERO) unit.digits.push((k - KEY.ONE + 1) % 10);
      else if (k === KEY.YES) { if (unit.sure && !unit.system[3]) unit.banks[unit.to][unit.digits[0] * 10 + unit.digits[1]] = toMem(unit.voice); unit.sure = !unit.sure; }
    } else if (unit.page === 'job' && k === KEY.MULTI) { unit.multiMode = true; unit.page = null; for (let i = 0; i < 8; i++) unit.multi[i * 12 + 7] = 24; }
  };
  return {
    unit,
    handle(d) {
      if (d[0] >= 0xc0 && d[0] <= 0xcf) { if (!unit.multiMode && d[1] < 100) { unit.no = d[1]; load(); } return []; }
      if (d[0] !== 0xf0 || d[1] !== 0x43) return null;
      if (unit.system[1] !== 16 && unit.system[1] !== (d[2] & 15)) return [];
      const kind = d[2] & 0xf0;
      if (kind === 0x10) {
        const [g, p, v] = [d[3], d[4], d[5]];
        if (g === 0x12 && p <= OPON4) unit.voice[p] = v;
        else if (g === 0x13 && p < 27) unit.voice[ACED_AT + p] = v;
        else if (g === 0x10 && p < 96) unit.multi[p] = p % 12 ? v : Math.min(v, 8 - unit.multi.reduce((a, x, i) => a + (i % 12 || i === p ? 0 : x), 0));
        else if (g === 0x24) { if (p < 4) unit.system[p] = v; else if (p === 4) { unit.voice[FX] = 255; P.setEffect(unit.voice, FX, v); } else if (p < 7) unit.voice[FX + p - 4] = v; else if (p === 7) unit.group = v; else if (v >= 64) key(p); }
        return [];
      }
      if (kind === 0x20) {
        if (unit.system[2] === 16) return [];
        if (d[3] === 3) return [bulk(c(), 3, unit.voice.subarray(0, VCED4))];
        if (d[3] === 4) { const [first, n] = groupRange(unit.group); return [bulk(c(), 4, Array.from({ length: 32 }, (_, i) => [...(unit.banks[1][first + i] ?? INIT)]).flat())].slice(0, n ? 1 : 0); }
        const h = String.fromCharCode(...d.slice(4, 14));
        if (h === EF) return voiceMsgs(c(), unit.voice);
        if (h === AE) return [bulkHeader(c(), AE, unit.voice.subarray(ACED_AT, AT_AT))];
        if (h === AT) return [bulkHeader(c(), AT, [...unit.voice.subarray(AT_AT, FX), 0, 0, 0, 0, 0, 0])];
        if (h === S) return [ef(), S96()];
        if (h === SQ && M.songRequest) return [bulkHeader(c(), SQ, unit.song), seqMessage(c(), unit.seq)];
        if (h === SEQ) return [seqMessage(c(), unit.seq)];
        return [];
      }
      const b = parseBulk(d);
      const e = effectOf(d), s = setupOf(d), q = songOf(d), n = parseSeqMessage(d);
      if (e) unit.voice.set(e, FX); else if (s) unit.multi = P.shareNotes(s.slice(4)); else if (q) unit.song = q; else if (n?.ok) unit.seq = n.bytes;
      else if (base.isV(d)) { unit.voice.set(b.data); unit.voice[OPON4] = 15; } else if (base.isA(d)) unit.voice.set(b.body, ACED_AT); else if (base.isT(d)) unit.voice.set(b.body.subarray(0, 4), AT_AT);
      else if (isBank(d) && !unit.system[3]) { const [first, k] = groupRange(unit.group); for (let i = 0; i < k; i++) unit.banks[1][first + i] = Uint8Array.from(b.data.subarray(i * VMEM4, (i + 1) * VMEM4)); }
      return [];
    },
  };
}

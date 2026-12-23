// Alesis QS programs and mixes <-> the shared synth model (core/mainlib/common.js).
//
// A program is up to four sounds, each a sampled wave with its own pitch, low-pass filter (without resonance), amp, three
// LFOs and three envelopes, or ten drums. The shared model reads each keyboard sound that is on as an oscillator
// (`rom:<sound>`, the plain synth waves as the model's own) and the first one's filter, amp and LFOs as the voice's; a
// program of drums only reads as a rhythm set. A mix is 16 parts, one on each MIDI channel. Everything is kept in `extra`
// (family "alesis-qs"): another unit of the line gets it back exactly; between the QS6 and the others, whose sound lists
// differ, the sounds are found by name, else as the unit's own OS replaces them.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, effectKind, hashBytes } from './translate-helpers.js';
import * as P from './alesis-qs-params.js';
import * as DATA from './alesis-qs-data.js';

const FAMILY = 'alesis-qs';
const { getBits, setBits } = P;
const WAVE_NAMED = { 'Pure Sine': 'sine', '10% Pulse': 'pulse', '20% Pulse': 'pulse', '50% Pulse': 'square', 'Mini Saw': 'saw', MiniSquare: 'square', 'Mini Tri': 'triangle', WhiteNoise: 'noise', Noise: 'noise', 'Hard Sync': 'xmod' };
const NAME_OF = { sine: 'Pure Sine', pulse: '20% Pulse', square: 'MiniSquare', saw: 'Mini Saw', triangle: 'Mini Tri', noise: 'WhiteNoise', xmod: 'Hard Sync', supersaw: 'Mini Saw', 'double-saw': 'Mini Saw', ramp: 'Mini Saw', juno: 'Mini Saw', 'hq-saw': 'Mini Saw', 'la-saw': 'Mini Saw', 'hq-square': 'MiniSquare', 'la-square': 'MiniSquare', 'triangle-mod': 'Mini Tri', feedback: 'Mini Saw' };
const EXACT = ['sine', 'pulse', 'square', 'saw', 'triangle', 'noise'];
const LFO_OF = ['sine', 'triangle', 'square', 'saw', 'saw-down', 'random', 'sample-hold', 'random'];
const LFO_TO = { sine: 0, triangle: 1, square: 2, saw: 3, 'saw-down': 4, random: 5, 'sample-hold': 6, 'sample-glide': 5, trapezoid: 1, chaos: 6 };
// the sound groups as categories
const CATEGORY = ['ac-piano', 'mallet', 'organ', 'ac-guitar', 'bass', 'strings', 'ac-brass', 'wind', 'other-synth', 'other-synth', 'synth-fx', 'vox', 'ethnic', 'drums', 'percussion', 'sound-fx'];
const CATEGORY_0 = ['ac-piano', 'organ', 'mallet', 'other-synth', 'other-synth', 'bass', 'ac-guitar', 'ac-brass', 'wind', 'strings', 'strings', 'ethnic', 'vox', 'sound-fx', 'drums', 'percussion']; // list 0
const LIST_NO = { QS6: 1, QS8: 2 }; // the QuadraSynth and the S4s count in list 0
const listsOf = (set) => { const S = DATA[`SOUNDS_${LIST_NO[set] ? set : 'S4P'}`], split = (l) => Object.fromEntries(Object.entries(l).map(([g, t]) => [g, t.split(',')])); return { key: split(S.sounds), drum: split(S.drums) }; };

/** U: the parts of alesis-qs-common.js this needs (places, names, new sounds) and the model's id, name and sound lists. */
export function qsTranslator(U) {
  const L = U.L; // places and ranges of the model
  const soundRow = new Map(L.SOUND_ROWS.map((r) => [r[0], r])), drumRow = new Map(L.DRUM_ROWS.map((r) => [r[0], r])), mixRow = new Map(L.MIX_ROWS.map((r) => [r[0], r]));
  const io = (d, base, map) => ({
    g: (k) => { const r = map.get(k), at = r.at(-4), bits = r.at(-3), spec = r.at(-2); return getBits(d, base + at, bits) - (spec.zero || 0); },
    set: (k, v) => {
      if (v === undefined || v === null || Number.isNaN(v)) return;
      const r = map.get(k), at = r.at(-4), bits = r.at(-3), spec = r.at(-2);
      const min = spec.options ? 0 : spec.min, max = spec.options ? spec.options.at(-1)[0] : spec.max;
      setBits(d, base + at, bits, clamp(v, min, max) + (spec.zero || 0));
    },
  });
  const sound = (d, s) => io(d, U.soundAt(s), soundRow);
  const drum = (d, s, n) => io(d, U.drumAt(s, n), drumRow);
  const field = (d, at, f, v) => (v === undefined ? getBits(d, at + f.at, f.bits) : setBits(d, at + f.at, f.bits, v));
  const keyName = (g, n) => U.KEY_SOUNDS[g]?.[n] ?? `Card ${g - 15} sound ${n}`;
  const drumName = (g, n) => U.DRUM_SOUNDS[g]?.[n] ?? `Card ${g - 6} drum ${n}`;

  // ---------------------------------------------------------------- finding a sound by name
  const flat = (lists) => Object.entries(lists).flatMap(([g, l]) => l.map((name, n) => ({ g: Number(g), n, name })).filter((x) => x.n));
  const KEYS = flat(U.KEY_SOUNDS), DRUMS = flat(U.DRUM_SOUNDS);
  function find(name, pool, group = null) {
    const same = pool.filter((x) => x.name.toLowerCase() === String(name).trim().toLowerCase());
    if (same.length) return { at: same.find((x) => x.g === group) ?? same[0], exact: true };
    const near = (l) => { const i = nearestName(name, l.map((x) => x.name)); return i >= 0 ? { at: l[i], exact: false } : null; };
    return (group !== null ? near(pool.filter((x) => x.g === group)) : null) ?? near(pool) ?? (group !== null && pool.some((x) => x.g === group) ? { at: pool.find((x) => x.g === group), exact: false } : null);
  }
  const DRUM_WORDS = [[0, /kick|kik|\bbd\b|bass ?dr/i], [1, /snare|snr|\bsd\b|rim|stick|clap/i], [3, /cym|crash|ride|china|splash|hat|\b(hh|ch|oh|ph|cc|rc)\b/i], [2, /tom|\b(lt|mt|ht)\b/i], [4, /perc|conga|bongo|tamb|shak|cow|clave|agogo|triang|timb|guiro|cabasa|maraca|block/i]];

  /** A program of the other sound list: every sound by its name. */
  function otherList(d, fromSet, r) {
    const from = listsOf(fromSet), table = U.convertOf(LIST_NO[fromSet] ?? 0);
    for (let s = 0; s < 4; s++) {
      const a = U.soundAt(s);
      const move = (at, gf, nf, list, pool, own, lists) => {
        const g = field(d, at, gf), n = field(d, at, nf), name = list[g]?.[n];
        if (!n || !name) return; // Off, or a card's sound
        // the same name, else the sound the unit itself takes for it, else the nearest name
        const near = find(name, pool, g), t = fromBase64(lists[g] || ''), unitTakes = own[t[2 * n]]?.[t[2 * n + 1]] && t[2 * n + 1] ? { at: { g: t[2 * n], n: t[2 * n + 1], name: own[t[2 * n]][t[2 * n + 1]] }, exact: false } : null;
        const hit = near?.exact ? near : unitTakes ?? near ?? { at: pool[0], exact: false };
        field(d, at, gf, hit.at.g); field(d, at, nf, hit.at.n);
        if (!hit.exact) r.approximated.push(`${name} → ${hit.at.name}`);
      };
      if (U.isDrums(d, s)) for (let n = 0; n < 10; n++) move(U.drumAt(s, n), U.DRUM_GROUP, U.DRUM_NO, from.drum, DRUMS, U.DRUM_SOUNDS, table?.drum ?? {});
      else move(a, U.GROUP, U.SOUND_NO, from.key, KEYS, U.KEY_SOUNDS, table?.key ?? {});
    }
    d[9] = (d[9] & 0x3f) | U.LIST_NO << 6; // counts in this list now: the unit leaves it alone
  }

  const modsAt = (old) => P.FX_ROWS[old ? 0 : 1].filter((r) => /^mod/.test(r.key)); // configuration 2 keeps its modulation elsewhere on the QuadraSynth and S4
  /** A program of another unit within this one's ranges: what the QuadraSynth and S4 lack, and their other places. */
  function fit(d, wasOld, r) {
    const cfg = configOf(d);
    if (cfg === 1 && wasOld !== U.old) {
      const read = (r0) => getBits(d, L.FX_AT + r0.bit, r0.bits), v = modsAt(wasOld).map(read), none = [0, 0, 99, 0, 0, 99];
      if (U.old) modsAt(false).forEach((x) => setBits(d, L.FX_AT + x.bit, x.bits, 0));
      modsAt(U.old).forEach((x, i) => setBits(d, L.FX_AT + x.bit, x.bits, v[i] <= 198 ? v[i] : none[i]));
      if (!U.old) modsAt(true).forEach((x) => setBits(d, L.FX_AT + x.bit, x.bits, 0));
    }
    if (!L.FX_ROWS[cfg]) { d.set(U.fxDefault(0), P.PROGRAM_SIZE); r.dropped.push('the effect: this model does not have its configuration'); }
    if (!U.old) d[0] = 0; // the older units keep the effect's number here
    if (!U.old && !wasOld) return;
    const cut = new Set();
    for (let s = 0; s < 4; s++) {
      const drums = U.isDrums(d, s), clip = (rows, base) => { for (const x of rows) { const spec = x.at(-2), top = (spec.options ? spec.options.at(-1)[0] : spec.max) + (spec.zero || 0), at = base + x.at(-4); if (getBits(d, at, x.at(-3)) > top) { setBits(d, at, x.at(-3), top); cut.add(x[1]); } } };
      if (drums) for (let n = 0; n < 10; n++) clip(L.DRUM_ROWS, U.drumAt(s, n)); else clip(L.SOUND_ROWS, U.soundAt(s));
      // the last switch of modulations 4 to 6 is another one on the later units
      if (!drums && wasOld !== U.old) for (const k of ['m4.gate', 'm5.gate', 'm6.gate']) { const x = sound(d, s); if (x.g(k)) { x.set(k, 0); cut.add(U.old ? 'Quantized' : 'Gated (modulation 4 to 6)'); } }
    }
    if (cut.size) r.approximated.push(`${[...cut].join(', ')}: as near as this model has`);
    if (wasOld !== U.old && [0, 1, 2, 3].some((s) => !U.isDrums(d, s) && U.isOn(d, s) && sound(d, s).g('f.wheel'))) r.approximated.push(`filter by the ${U.old ? 'pitch wheel in place of the mod wheel' : 'mod wheel in place of the pitch wheel'}`);
  }
  const OLD_SETS = ['QUADRA', 'S4'];

  // ---------------------------------------------------------------- program
  const configOf = (d) => getBits(d, L.FX_AT + L.CONFIG_AT, 3);
  const fxGet = (d, key) => { const r = L.FX_ROWS[configOf(d)]?.find((x) => x.key === key); return r ? getBits(d, L.FX_AT + r.bit, r.bits) - (r.spec.zero || 0) : 0; };
  const fxText = (d, key) => L.FX_ROWS[configOf(d)]?.find((x) => x.key === key)?.spec.options?.[fxGet(d, key)]?.[1] ?? '';
  const on = (d) => [0, 1, 2, 3].filter((s) => U.isOn(d, s));
  const drumsOnly = (d) => { const l = on(d); return l.length > 0 && l.every((s) => U.isDrums(d, s)); };
  function rhythm(d) {
    const notes = [];
    for (const s of on(d)) for (let n = 0; n < 10; n++) {
      const a = U.drumAt(s, n), { g } = drum(d, s, n), grp = field(d, a, U.DRUM_GROUP), no = field(d, a, U.DRUM_NO);
      if (!no) continue;
      const tune = g('tune');
      notes.push({ note: g('note'), name: drumName(grp, no), wave: `rom:${drumName(grp, no)}`, level: g('vol') / 31, pan: (g('pan') - 3) / 3, coarse: Math.trunc(tune / 4), fine: (tune % 4) * 25, muteGroup: g('mute') });
    }
    return notes.sort((x, y) => x.note - y.note);
  }
  function programToCommon(d) {
    const extra = { family: FAMILY, model: U.id, set: U.set, program: toBase64(d), match: hashBytes(d.subarray(9)) }, name = U.getName(d, L.PROG_NAME_AT).trim();
    if (drumsOnly(d)) return { model: COMMON_MODEL, kind: 'rhythm', name, notes: rhythm(d), extra };
    const keys = on(d).filter((s) => !U.isDrums(d, s)), first = keys[0] ?? 0, { g } = sound(d, U.isDrums(d, first) ? [0, 1, 2, 3].find((s) => !U.isDrums(d, s)) ?? 0 : first);
    const env = (e) => ({ attack: g(`${e}.attack`) / 99, decay: g(`${e}.decay`) / 99, sustain: g(`${e}.sustain`) / 99, release: Math.min(1, g(`${e}.release`) / 99) });
    const osc = keys.map((s) => {
      const a = U.soundAt(s), x = sound(d, s), n = keyName(field(d, a, U.GROUP), field(d, a, U.SOUND_NO));
      return { wave: WAVE_NAMED[n] ?? `rom:${n}`, coarse: x.g('semi'), fine: x.g('detune'), level: x.g('vol') / 99, pan: (x.g('pan') - 3) / 3, low: x.g('lo'), high: x.g('hi') };
    });
    const lfo = (l) => ({ wave: LFO_OF[g(`${l}.shape`)], rate: g(`${l}.speed`) / 99, fade: g(`${l}.delay`) / 99 });
    const effects = { reverb: { type: `Reverb ${fxText(d, 'rev.type')}`.trim(), level: fxGet(d, 'rev.out') / 99 } };
    if (fxGet(d, 'd1.out')) effects.delay = { type: 'Delay', time: (fxGet(d, 'd1.ms10') * 10 + fxGet(d, 'd1.ms1')) / 1000, feedback: fxGet(d, 'd1.feedback') / 99, level: fxGet(d, 'd1.out') / 99 };
    if (fxGet(d, 'p1.out')) { const t = fxText(d, 'p1.type'); effects.modulation = { type: /FLANG/.test(t) ? 'Flanger' : 'Chorus', level: fxGet(d, 'p1.out') / 99 }; }
    const mode = g('keymode');
    return {
      model: COMMON_MODEL, kind: 'patch', name,
      voice: { mode: mode === 1 || mode === 2 ? 'poly' : 'mono', portamento: { on: g('rate') > 0, time: g('rate') / 99 }, bendUp: g('bend'), bendDown: g('bend') },
      osc,
      pitch: { lfo1: g('p.lfo') * g('plfo.level') / 9801, envDepth: g('p.env') / 99, env: { attack: g('penv.attack') / 99, decay: g('penv.decay') / 99 }, target: 'osc1+2' },
      filter: { type: 'lpf', slope: 12, cutoff: g('freq') / 99, resonance: 0, keyTrack: g('f.track'), envDepth: g('f.env') / 99, lfo1: g('f.lfo') * g('flfo.level') / 9801, env: env('fenv') },
      amp: { level: g('vol') / 99, lfo1: g('a.lfo') * g('alfo.level') / 9801, pan: 'off', env: env('aenv') },
      lfo: [lfo('plfo'), lfo('flfo'), lfo('alfo')],
      effects, extra,
    };
  }
  function programFromCommon(c, base) {
    const r = emptyReport();
    const mine = c?.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
    if (mine?.length === L.DATA_SIZE) {
      const d = Uint8Array.from(mine);
      if ((c.extra.set || 'QS8') !== U.set) { r.mapped.push('the whole program and its effect, its sounds by name'); otherList(d, c.extra.set || 'QS8', r); fit(d, OLD_SETS.includes(c.extra.set), r); } else r.mapped.push('the whole program and its effect');
      return { data: d, report: tidy(r) };
    }
    const d = Uint8Array.from(base?.length === L.DATA_SIZE ? base : U.initProgram());
    if (typeof c?.name === 'string' && c.name) U.setName(d, L.PROG_NAME_AT, c.name.replace(/[^\x20-\x7e]/g, ''));
    const place = (at, gf, nf, hit) => { field(d, at, gf, hit.at.g); field(d, at, nf, hit.at.n); };
    if (c?.kind === 'rhythm') {
      const notes = (c.notes || []).filter((n) => typeof n?.note === 'number' && n.note >= 0 && n.note < 128 && (n.wave || n.name || n.sound));
      let exact = 0, near = 0;
      for (let s = 0; s < 4; s++) U.initSound(d, s, true, notes.length > 10 * s);
      notes.slice(0, 40).forEach((nt, i) => {
        const s = Math.floor(i / 10), n = i % 10, name = String(nt.wave || nt.name || nt.sound).replace(/^(rom|sample):/, ''), x = drum(d, s, n);
        const g = DRUM_WORDS.find(([, re]) => re.test(name) || re.test(String(nt.sound || '')))?.[0] ?? null;
        const hit = find(name, DRUMS, g) ?? { at: DRUMS[0], exact: false };
        place(U.drumAt(s, n), U.DRUM_GROUP, U.DRUM_NO, hit);
        if (hit.exact) exact++; else near++;
        x.set('note', nt.note);
        if (typeof nt.level === 'number') x.set('vol', nt.level * 31);
        if (typeof nt.pan === 'number') x.set('pan', 3 + nt.pan * 3);
        if (nt.coarse || nt.fine) x.set('tune', (nt.coarse || 0) * 4 + (nt.fine || 0) / 25);
        if (nt.muteGroup) x.set('mute', nt.muteGroup);
      });
      if (exact) r.mapped.push(`${exact} drum(s) by name`);
      if (near) r.approximated.push(`${near} drum(s) by the nearest name or group: listen and choose`);
      if (notes.length > 40) r.dropped.push(`${notes.length - 40} drum(s): a program has 40`);
      if (notes.length) r.mapped.push('note, volume, pan and tuning of each drum');
      return { data: d, report: tidy(r) };
    }
    const osc = (c?.osc || []).filter((x) => x?.wave && x.wave !== 'off');
    const v = c?.voice || {}, vary = (x, e, env) => { if (!env) return; for (const k of ['attack', 'decay', 'sustain', 'release']) if (typeof env[k] === 'number') x.set(`${e}.${k}`, env[k] * 99); };
    for (let s = 0; s < 4; s++) {
      if (!osc.length && !c?.filter && !c?.amp) break;
      U.initSound(d, s, false, s < osc.length);
      const o = osc[s];
      if (!o) continue;
      const x = sound(d, s), w = String(o.wave), plain = NAME_OF[w];
      const hit = plain ? { ...find(plain, KEYS), exact: EXACT.includes(w) } : find(w.replace(/^(rom|sample):/, ''), KEYS) ?? find('Mini Saw', KEYS);
      const okName = plain ? hit.exact : hit.exact && w.toLowerCase().endsWith(hit.at.name.toLowerCase());
      place(U.soundAt(s), U.GROUP, U.SOUND_NO, hit);
      (okName ? r.mapped : r.approximated).push(okName ? `Sound ${s + 1}: ${hit.at.name}` : `Sound ${s + 1}: ${w.replace(/^rom:/, '')} → ${hit.at.name}`);
      const wide = typeof o.coarse === 'number' ? o.coarse : 0;
      x.set('semi', wide);
      if (Math.abs(wide) > 24) r.approximated.push(`Sound ${s + 1} tuning ${wide} → ±24`);
      x.set('detune', o.fine);
      if (typeof (o.level ?? c.amp?.level) === 'number') x.set('vol', (o.level ?? c.amp.level) * 99);
      if (typeof o.pan === 'number') x.set('pan', 3 + o.pan * 3);
      x.set('lo', o.low); x.set('hi', o.high);
      if (v.mode) x.set('keymode', v.mode === 'poly' ? 1 : 0);
      if (v.portamento?.on) x.set('rate', (v.portamento.time ?? 0) * 99);
      if (typeof v.bendUp === 'number') x.set('bend', Math.abs(v.bendUp));
      const f = c.filter;
      if (f?.cutoff !== undefined && (f.type || 'lpf') === 'lpf') {
        x.set('freq', f.cutoff * 99); x.set('f.env', (f.envDepth ?? 0) * 99); x.set('f.track', (f.keyTrack ?? 0) > 0.3 ? 1 : 0); vary(x, 'fenv', f.env);
        if (typeof f.lfo1 === 'number' && f.lfo1) { x.set('f.lfo', f.lfo1 * 99); x.set('flfo.level', 99); }
      } else x.set('freq', 99);
      vary(x, 'aenv', c.amp?.env);
      if (c.amp?.lfo1) { x.set('a.lfo', c.amp.lfo1 * 99); x.set('alfo.level', 99); }
      if (typeof c.pitch?.lfo1 === 'number') { x.set('p.lfo', c.pitch.lfo1 * 99); x.set('plfo.level', c.pitch.lfo1 ? 99 : 0); }
      if (typeof c.pitch?.envDepth === 'number') { x.set('p.env', c.pitch.envDepth * 99); vary(x, 'penv', c.pitch.env); }
      const L = c.lfo || [];
      [['plfo', L[0]], ['flfo', L[1] ?? L[0]], ['alfo', L[2] ?? L[0]]].forEach(([k, l]) => { if (!l) return; if (l.wave) x.set(`${k}.shape`, LFO_TO[l.wave] ?? 1); if (typeof l.rate === 'number') x.set(`${k}.speed`, l.rate * 99); if (typeof l.fade === 'number') x.set(`${k}.delay`, l.fade * 99); });
    }
    if (osc.length) r.mapped.push('tuning, volume, pan, key range, amp envelope and LFOs of each sound');
    if (osc.length > 4) r.dropped.push(`${osc.length - 4} oscillator(s): a program has four sounds`);
    const f = c?.filter;
    if (f) {
      if ((f.type || 'lpf') === 'lpf') r.mapped.push('filter frequency and envelope'); else r.dropped.push(`${f.type} filter (the ${U.name} has a low-pass filter only)`);
      if (f.resonance > 0.05) r.dropped.push('filter resonance');
      if (typeof f.keyTrack === 'number' && f.keyTrack > 0 && f.keyTrack < 1) r.approximated.push('filter keyboard track (on or off)');
    }
    if (v.mode === 'unison') r.dropped.push('unison');
    if (c?.effects) {
      const fx = c.effects, rows = L.FX_ROWS[configOf(d)], set = (k, val) => { const row = rows?.find((q) => q.key === k); if (row) setBits(d, L.FX_AT + row.bit, row.bits, clamp(val, 0, row.spec.max ?? 99) + (row.spec.zero || 0)); };
      if (fx.reverb && configOf(d) === 0) { set('rev.out', (fx.reverb.level ?? 0) * 99); for (let s = 0; s < Math.min(4, osc.length); s++) sound(d, s).set('fxlevel', fx.reverb.level > 0 ? 80 : 0); r.approximated.push('reverb level (its kind and size as in a new program)'); }
      for (const [k, e] of Object.entries(fx)) if (k !== 'reverb' && e?.level > 0) r.dropped.push(`${effectKind(e.type || k) === 'other' ? k : effectKind(e.type || k)} effect`);
    }
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- mix
  const PROG = { at: 0, bits: 7 }, BANK = { at: 7, bits: L.BANK_BITS ?? 4 }, chAt = (c) => L.MIX_CH_AT + L.MIX_CH_BITS * c;
  function mixToCommon(d) {
    const parts = Array.from({ length: 16 }, (_, c) => {
      const { g } = io(d, chAt(c), mixRow), bank = field(d, chAt(c), BANK), n = field(d, chAt(c), PROG), pan = g('pan');
      return { on: g('on') === 1, channel: c, program: bank * 128 + n, name: U.programText(bank, n), level: g('vol') / 99, pan: pan === 7 ? 0 : (pan - 3) / 3, transpose: 12 * g('oct') + g('semi'), low: g('lo'), high: g('hi') };
    });
    return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', name: U.getName(d, L.MIX_NAME_AT).trim(), parts, extra: { family: FAMILY, model: U.id, set: U.set, mix: toBase64(d), match: hashBytes(d.subarray(10)) } };
  }
  /** A mix between the QuadraSynth's and S4's format and the later one, as a QS unit itself changes it. */
  function otherMix(from, c, r) {
    const d = U.initMix(), wasOld = from.length === 123, a = (ch) => (wasOld ? 88 + 56 * ch : P.MIX_CH_AT + P.MIX_CH_BITS * ch), bits = wasOld ? 1 : 4;
    U.setName(d, L.MIX_NAME_AT, U.getName(from, wasOld ? 13 : P.MIX_NAME_AT));
    setBits(d, L.LINK_AT ?? 0, 1, getBits(from, wasOld ? 8 : 0, 1)); setBits(d, L.FXCH_AT ?? 1, 4, getBits(from, wasOld ? 9 : 1, 4));
    let far = false;
    for (let ch = 0; ch < 16; ch++) {
      for (const [k, , , at, n] of P.MIX_ROWS) { const mineRow = mixRow.get(k); if (mineRow && (!wasOld || at < 59)) setBits(d, chAt(ch) + mineRow[3], n, getBits(from, a(ch) + at - (wasOld ? 3 : 0), n)); }
      const bank = getBits(from, a(ch) + 7, bits), n = getBits(from, a(ch), 7), name = c.parts?.[ch]?.name;
      let to = Math.min(bank, U.PROGRAM_NAMES.length), no = n, hit = false;
      if (bank && name) for (let b = 0; b < U.PROGRAM_NAMES.length && !hit; b++) { const i = U.PROGRAM_NAMES[b].indexOf(name); if (i >= 0) { to = b + 1; no = i; hit = true; } }
      if (bank && !hit) far = true;
      field(d, chAt(ch), BANK, to); field(d, chAt(ch), PROG, no);
    }
    r.mapped.push('every channel, its preset programs by name');
    if (far) r.approximated.push('presets this model does not have: by number');
    if (!wasOld) r.dropped.push('wheels, aftertouch, pedal and controller switches of each channel');
    return { data: d, report: tidy(r) };
  }
  function mixFromCommon(c, base) {
    const r = emptyReport();
    const mine = c?.extra?.family === FAMILY && c.extra.mix ? fromBase64(c.extra.mix) : null;
    if (mine?.length === L.MIX_SIZE) {
      r.mapped.push('the whole mix');
      if ((c.extra.set || 'QS8') !== U.set) r.approximated.push('its preset programs by number (this model has other presets)');
      return { data: Uint8Array.from(mine), report: r };
    }
    if (mine) return otherMix(mine, c, r);
    const d = Uint8Array.from(base?.length === L.MIX_SIZE ? base : U.initMix());
    if (typeof c?.name === 'string' && c.name) U.setName(d, L.MIX_NAME_AT, c.name.replace(/[^\x20-\x7e]/g, ''));
    const parts = (c?.parts || []).filter(Boolean), used = new Set();
    for (let k = 0; k < 16; k++) io(d, chAt(k), mixRow).set('on', 0);
    parts.forEach((p, i) => {
      const ch = typeof p.channel === 'number' && !used.has(p.channel & 15) ? p.channel & 15 : [...Array(16).keys()].find((x) => !used.has(x));
      if (ch === undefined) { r.dropped.push(`part ${i + 1}: a mix has 16 channels`); return; }
      if (typeof p.channel === 'number' && p.channel !== ch) r.approximated.push(`part ${i + 1} on channel ${ch + 1} (a mix has one program on each channel)`);
      used.add(ch);
      const x = io(d, chAt(ch), mixRow), t = Math.round(p.transpose || 0), oct = clamp(Math.trunc(t / 12), -2, 2);
      x.set('on', p.on === false ? 0 : 1);
      if (typeof p.level === 'number') x.set('vol', p.level * 99);
      if (typeof p.pan === 'number') x.set('pan', clamp(3 + p.pan * 3, 0, 6));
      x.set('oct', oct); x.set('semi', t - 12 * oct); x.set('lo', p.low); x.set('hi', p.high);
      const want = String(p.name || p.patch || '').trim();
      for (let b = 0; want && b < U.PROGRAM_NAMES.length; b++) { const n = U.PROGRAM_NAMES[b].findIndex((q) => q.toLowerCase() === want.toLowerCase()); if (n >= 0) { field(d, chAt(ch), BANK, b + 1); field(d, chAt(ch), PROG, n); break; } }
    });
    if (parts.length) { r.mapped.push('on, volume, pan, transpose and key range of each part'); r.approximated.push(`programs left to choose (another model's numbers do not apply to the ${U.name})`); }
    return { data: d, report: tidy(r) };
  }

  /** The category of the first sound that is on. */
  function category(d) {
    if (drumsOnly(d)) return 'drums';
    const s = on(d).find((x) => !U.isDrums(d, x));
    return s === undefined ? 'none' : (U.LIST_NO ? CATEGORY : CATEGORY_0)[field(d, U.soundAt(s), U.GROUP)] ?? 'none';
  }
  return { programToCommon, programFromCommon, mixToCommon, mixFromCommon, category };
}

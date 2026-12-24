// Roland XP-10: Head Library translators (intdocs/HEAD_LIBRARY.md). A user tone (a preset tone with offsets to its vibrato,
// filter and envelope) as a patch, a performance as a multi-part performance, a user drum set as rhythm notes.
// The offsets run -50..+50: 0.5 is the tone's own value.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes, nearestName, placeFeature } from './translate-helpers.js';

const ID = 'roland-xp10';
const num = (v) => typeof v === 'number' && !Number.isNaN(v);
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const REL = (v) => (v - 14) / 100;
const WAVES = [['saw', 'Saw'], ['square', 'Square'], ['sine', 'Sine Wave']];
const BYTES = { rate: 2, depth: 3, cutoff: 4, resonance: 5, attack: 6, decay: 7, release: 8, delay: 9 };

export function xp10Translators(M) {
  const { name: NAME, kits, toneName, toneOf, setTone, isRhythm, partToneName, perfName, setName, kitIndex, setDefault, kitCell, COLUMNS: K, REVERBS, PRESET_SET, BLOCK_OF_PART } = M;
  const ALL = M.tones.flatMap((list, pc) => list.map(([bank, n]) => [bank, pc, n])).sort((a, b) => a[0] - b[0]);
  const NAMES = ALL.map(([, , n]) => n), KEYS = NAMES.map(norm);
  const FEATS = WAVES.map(([id, label]) => ({ id, label, value: NAMES.indexOf(label) })).filter((f) => f.value >= 0);
  const wave = (n) => WAVES.find(([, x]) => x === n)?.[0] ?? `rom:${n}`;
  const extra = (key, d) => ({ family: ID, model: ID, [key]: toBase64(d), match: hashBytes(d) });
  const native = (c, key, size) => {
    const src = c?.extra?.family === ID && c.extra[key] ? fromBase64(c.extra[key]) : null;
    if (src?.length !== size) return null;
    const r = emptyReport();
    r.mapped.push(`all ${size} bytes (same family)`);
    return { data: Uint8Array.from(src), report: r };
  };
  /** The preset tone for a wave or a sound's name: [bank, program, exact]. */
  function place(w) {
    if (!w) return null;
    const plain = String(w).replace(/^(rom|sample):/, ''), same = KEYS.indexOf(norm(plain));
    if (same >= 0) return [ALL[same][0], ALL[same][1], true];
    if (plain === String(w)) { const s = placeFeature('osc-wave', w, FEATS, 'saw'); return [ALL[s.value][0], ALL[s.value][1], s.exact]; }
    const i = nearestName(plain, NAMES);
    return i >= 0 ? [ALL[i][0], ALL[i][1], false] : null;
  }

  function toneToCommon(d) {
    const n = toneName(d[0], d[1]) ?? '', u = (k) => REL(d[BYTES[k]]);
    return {
      model: COMMON_MODEL, kind: 'patch', name: n, osc: [{ wave: wave(n), coarse: 0, fine: 0 }],
      filter: { cutoff: u('cutoff'), resonance: u('resonance') }, amp: { env: { attack: u('attack'), decay: u('decay'), release: u('release') } },
      lfo: [{ rate: u('rate'), fade: u('delay') }], extra: extra('tone', d),
    };
  }
  function toneFromCommon(c, base) {
    const kept = native(c, 'tone', base.length);
    if (kept) return kept;
    const d = Uint8Array.from(base), r = emptyReport(), osc = (c.osc || []).filter((o) => o?.wave && o.wave !== 'noise');
    const own = KEYS.indexOf(norm(c.name)), hit = own >= 0 && norm(c.name) ? [ALL[own][0], ALL[own][1], true] : place(osc[0]?.wave);
    if (hit) { [d[0], d[1]] = hit; const text = toneName(d[0], d[1]); (hit[2] ? r.mapped : r.approximated).push(hit[2] ? `Tone ${text}` : `${String(osc[0]?.wave ?? c.name).replace(/^(rom|sample):/, '')} → ${text}`); }
    else r.approximated.push(`Tone ${toneName(d[0], d[1])} kept (none like it)`);
    if (osc.length > 1) r.dropped.push(`Oscillators 2-${osc.length} (a user tone plays one preset tone)`);
    const set = (k, v, what) => { if (!num(v)) return; d[BYTES[k]] = clamp(14 + v * 100, 14, k === 'cutoff' ? 80 : 114); r.approximated.push(`${what} → an offset to the tone's own`); };
    set('cutoff', c.filter?.cutoff, 'Cutoff'); set('resonance', c.filter?.resonance, 'Resonance');
    for (const [k, what] of [['attack', 'Attack'], ['decay', 'Decay'], ['release', 'Release']]) set(k, c.amp?.env?.[k], what);
    set('rate', c.lfo?.[0]?.rate, 'LFO rate'); set('delay', c.lfo?.[0]?.fade, 'LFO fade');
    if (num(c.amp?.env?.sustain)) r.dropped.push('Sustain level');
    if (c.filter?.env) r.dropped.push('Filter envelope');
    for (const k of Object.keys(c.effects ?? {})) if (c.effects[k]) r.dropped.push(`Effect: ${k} (a performance setting)`);
    return { data: d, report: tidy(r) };
  }

  function perfToCommon(d) {
    const mode = d[3], up = d[12] & 15, low = d[11] & 15;
    const parts = BLOCK_OF_PART.map((b, i) => {
      const v = (c) => d[c + b], keys = mode & 8 ? (b === up ? [d[5], 127] : b === low ? [0, d[5] - 1] : null) : null;
      return {
        label: `Part ${i + 1}`, on: v(K.CHANNEL) < 16, channel: v(K.CHANNEL) < 16 ? v(K.CHANNEL) : null, name: partToneName(d, b), program: { bank: d[32 + 2 * b], number: d[33 + 2 * b] },
        level: v(K.LEVEL) / 127, pan: v(K.PAN) === 0 ? null : (v(K.PAN) - 64) / 63, transpose: v(K.SHIFT) - 64, fine: 0, ...(keys ? { low: keys[0], high: keys[1] } : {}),
        rhythm: isRhythm(d, b), sends: { chorus: v(K.CHORUS) / 127, reverb: v(K.REVERB) / 127 },
      };
    });
    const type = REVERBS[d[8]] ?? '';
    return {
      model: COMMON_MODEL, kind: 'performance', name: perfName(d), keyMode: mode & 8 ? 'split' : mode & 4 ? 'dual' : 'multi', parts, tempo: d[21],
      effects: { [/delay/i.test(type) ? 'delay' : 'reverb']: { type, level: d[7] / 127 }, chorus: { type: 'Chorus', level: d[9] / 127 } }, extra: extra('performance', d),
    };
  }
  function perfFromCommon(c, base) {
    const kept = native(c, 'performance', base.length);
    if (kept) return kept;
    const d = Uint8Array.from(base), r = emptyReport(), parts = (c.parts || []).filter(Boolean), rhythm = parts.find((p) => p.rhythm);
    const free = rhythm ? BLOCK_OF_PART.filter((b) => b !== 0) : BLOCK_OF_PART.slice(), at = new Map(rhythm ? [[rhythm, 0]] : []);
    parts.filter((p) => p !== rhythm).forEach((p, i) => { if (free[i] === undefined) r.dropped.push(`Part ${parts.indexOf(p) + 1} (16 parts at most)`); else at.set(p, free[i]); });
    let left = 0;
    for (const [p, b] of at) {
      const label = `Part ${BLOCK_OF_PART.indexOf(b) + 1}`, set = (col, v, lo = 0, hi = 127) => { if (num(v)) d[col + b] = clamp(v, lo, hi); };
      if (!!p.rhythm !== isRhythm(d, b)) d[K.ASSIGN + b] = (d[K.ASSIGN + b] & 0x8f) | (p.rhythm ? 0x30 : 0);
      const key = norm(p.name), k = p.rhythm ? kits.findIndex((x) => norm(x.name) === key) : KEYS.indexOf(key);
      if (key && k >= 0) { setTone(d, b, p.rhythm ? PRESET_SET + k : ALL[k][0] * 256 + ALL[k][1]); r.mapped.push(`${label} tone ${p.name}`); } else { left++; if (isRhythm(d, b) !== (toneOf(d, b) >= PRESET_SET)) setTone(d, b, p.rhythm ? PRESET_SET : 0); }
      set(K.CHANNEL, p.on === false ? 16 : p.channel, 0, 16); set(K.LEVEL, num(p.level) ? p.level * 127 : null); if (num(p.pan)) set(K.PAN, 64 + p.pan * 63, 1); set(K.SHIFT, num(p.transpose) ? 64 + p.transpose : null, 40, 88);
      set(K.CHORUS, num(p.sends?.chorus) ? p.sends.chorus * 127 : null); set(K.REVERB, num(p.sends?.reverb) ? p.sends.reverb * 127 : null);
      r.mapped.push(`${label} channel, level, pan`);
    }
    if (left) r.approximated.push(`${left} part ${left === 1 ? 'tone' : 'tones'} left as they were (no ${NAME} tone of that name)`);
    const own = parts.filter((p) => p !== rhythm);
    d[3] = c.keyMode === 'split' ? 8 : c.keyMode === 'dual' ? 4 : 0;
    if (d[3] && own.length > 1) { const hi = c.keyMode === 'split' && num(own[1].low) && own[1].low > (own[0].low ?? 0) ? 1 : 0; d[12] = at.get(own[hi]) ?? 1; d[11] = at.get(own[1 - hi]) ?? 2; if (d[3] === 8 && num(own[hi].low)) d[5] = clamp(own[hi].low, 36, 97); r.mapped.push(c.keyMode === 'split' ? 'Split' : 'Layer'); }
    if (num(c.tempo)) d[21] = clamp(c.tempo, 20, 250);
    const rev = c.effects?.reverb ?? c.effects?.delay;
    if (rev) { const n = String(rev.type ?? ''), i = c.effects.reverb ? REVERBS.findIndex((x) => (/room/i.test(n) ? /ROOM/ : /plate/i.test(n) ? /PLATE/ : /HALL/).test(x)) : 6; d[8] = i; if (num(rev.level)) d[7] = clamp(rev.level * 127, 0, 127); r.approximated.push(`${n || 'Reverb'} → ${REVERBS[i]}`); }
    if (num(c.effects?.chorus?.level)) { d[9] = clamp(c.effects.chorus.level * 127, 0, 127); r.mapped.push('Chorus level'); }
    return { data: d, report: tidy(r) };
  }

  function setToCommon(d) {
    const kit = Math.max(0, kitIndex(d[1]));
    return {
      model: COMMON_MODEL, kind: 'rhythm', name: setName(d),
      notes: kits[kit].notes.map(([note, n]) => { const at = (k) => d[2 + 128 * k + note]; return { note, name: n, wave: `rom:${n}`, coarse: at(1) - kitCell(kit, 1, note), level: at(0) / 127, pan: at(2) === 0 ? null : (at(2) - 64) / 63, sends: { reverb: at(3) / 127 } }; }),
      extra: extra('drumSet', d),
    };
  }
  function setFromCommon(c, base) {
    const kept = native(c, 'drumSet', base.length);
    if (kept) return kept;
    const r = emptyReport(), k = kits.findIndex((x) => norm(x.name) === norm(c.name)), kit = k >= 0 ? k : Math.max(0, kitIndex(base[1])), d = k >= 0 ? setDefault(k) : Uint8Array.from(base);
    const has = new Set(kits[kit].notes.map(([n]) => n)), notes = (c.notes || []).filter((x) => x && has.has(x.note));
    for (const x of notes) {
      const set = (col, v, lo, hi) => { if (num(v)) d[2 + 128 * col + x.note] = clamp(v, lo, hi); }, own = kitCell(kit, 1, x.note);
      set(0, num(x.level) ? x.level * 127 : null, 0, 127); if (num(x.pan)) set(2, 64 + x.pan * 63, 1, 127); set(3, num(x.sends?.reverb) ? x.sends.reverb * 127 : null, 0, 127);
      if (k >= 0 && num(x.coarse)) set(1, own + x.coarse, Math.max(0, own - 24), Math.min(127, own + 24));
    }
    (k >= 0 ? r.mapped : r.approximated).push(k >= 0 ? `Drum set ${kits[k].name}` : `Drum set ${kits[kit].name} kept (none of that name)`);
    r.mapped.push(`${notes.length} instruments: level, pan, reverb`);
    if ((c.notes || []).some((x) => x?.filter || x?.amp)) r.dropped.push('Filters and envelopes of the instruments');
    return { data: d, report: tidy(r) };
  }
  return { toneToCommon, toneFromCommon, perfToCommon, perfFromCommon, setToCommon, setFromCommon };
}

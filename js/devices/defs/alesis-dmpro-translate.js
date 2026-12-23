// Alesis DM Pro kits and drums <-> the shared model (core/mainlib/common.js).
//
// A kit is a rhythm set of 64 notes (33-96); its drums are found by the names of the 1536 presets, else by the nearest name
// in the group the name belongs to. A drum is a patch of up to four samples, each with its own pitch, low-pass filter and
// amp: the shared model reads each sound that is on as an oscillator, and the first one's filter and amp as the voice's.
// The samples have no names in the OS, so a wave is written with its group, its number and a preset drum that uses it.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { PADS, FIRST_NOTE, DRUM_GROUPS, DRUM_SIZE, USER, SOUND_GROUPS } from './alesis-dmpro-params.js';

const FAMILY = 'alesis-dmpro';
const ascii = (t) => String(t).replace(/[^\x20-\x7e]/g, '');
// which group a drum's name belongs to: tried in order
const WORDS = [[5, /hat|\b(hh|ch|oh|ph|chh|ohh|phh)\b/i], [6, /cym|crash|ride|china|splash|\b(cc|rc)\b/i], [2, /snare|snr|\bsd\b|rim|stick/i], [4, /tom|\b(lt|mt|ht)\b/i], [0, /kick|kik|\bbd\b|bass ?dr/i], [9, /clap|808|909|zap/i], [7, /conga|bongo|timb|cuica|surdo|djembe|tabla/i], [8, /perc|cowbell|clave|shak|tamb|agogo|guiro|cabasa|marac|block|triang|whistle|bell/i], [11, /timpani|vibe|marimba|xylo|glock/i], [10, /fx|noise|scratch|vox|voice|hit/i]];
const ELECTRONIC = /808|909|elec|synth|analog|\btr\b|techno|house|rave/i;
const CATEGORY = ['drums', 'drums', 'drums', 'drums', 'drums', 'drums', 'drums', 'percussion', 'percussion', 'percussion', 'sound-fx', 'drums', 'mallet'];

/** U: the parts of alesis-dmpro.js this needs. */
export function dmproTranslator(U) {
  const ALL = U.PRESETS.flatMap((l, g) => l.map((name, n) => ({ g, n, name })));
  const groupOf = (name) => { const g = WORDS.find(([, re]) => re.test(name))?.[0] ?? null; return (g === 0 || g === 2) && ELECTRONIC.test(name) ? g + 1 : g; };
  function find(name, sound = '') {
    const t = String(name).trim().toLowerCase(), said = DRUM_GROUPS.findIndex(([, w]) => sound && String(sound).startsWith(w));
    const same = ALL.filter((x) => x.name.toLowerCase() === t);
    if (same.length) return { at: same.find((x) => x.g === said) ?? same[0], exact: true };
    const g = said >= 0 && said < USER ? said : groupOf(`${name} ${sound}`), pool = g === null ? ALL : ALL.filter((x) => x.g === g), i = nearestName(name, pool.map((x) => x.name));
    if (i >= 0) return { at: pool[i], exact: false };
    return g === null ? null : { at: pool[0], exact: false };
  }

  // ---------------------------------------------------------------- kit
  function kitToCommon(d, ctx) {
    const notes = [];
    for (let i = 0; i < PADS; i++) {
      const v = (k) => U.padGet(d, i, k), g = v('group'), n = v('drum'), tune = v('tune'), pan = v('pan');
      if (!v('on')) continue;
      const name = U.drumText(g, n, ctx);
      notes.push({ note: FIRST_NOTE + i, name, sound: `${DRUM_GROUPS[g]?.[1] ?? ''} ${name}`.trim(), level: v('vol') / 99, ...(pan === 7 ? {} : { pan: (pan - 3) / 3 }), coarse: Math.trunc(tune / 4), fine: (tune % 4) * 25, muteGroup: v('mute') });
    }
    return { model: COMMON_MODEL, kind: 'rhythm', name: U.kitName(d).trim(), notes, extra: { family: FAMILY, model: 'alesis-dmpro', kit: toBase64(d), match: hashBytes(d.subarray(10)) } };
  }
  function kitFromCommon(c, base) {
    const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.kit ? fromBase64(c.extra.kit) : null;
    if (mine?.length === U.KIT_DATA) { r.mapped.push('the whole kit and its effect'); return { data: Uint8Array.from(mine), report: r }; }
    const d = Uint8Array.from(base?.length === U.KIT_DATA ? base : U.factoryKit());
    if (typeof c?.name === 'string' && c.name) U.setKitName(d, ascii(c.name));
    const notes = (c?.notes || []).filter((n) => typeof n?.note === 'number');
    if (notes.length) for (let i = 0; i < PADS; i++) { U.padSet(d, i, 'on', 0); U.padSet(d, i, 'link', 0); U.padSet(d, i, 'mute', 0); }
    let exact = 0, near = 0, none = 0;
    const out = [];
    for (const nt of notes) {
      const i = nt.note - FIRST_NOTE, name = String(nt.name || nt.sound || nt.label || nt.wave || '').replace(/^(rom|sample):/, '');
      if (!name) continue;
      if (i < 0 || i >= PADS) { out.push(nt.note); continue; }
      const hit = find(name, nt.sound || '');
      if (!hit) { none++; continue; }
      if (hit.exact) exact++; else near++;
      const set = (k, v, lo, hi) => { if (typeof v === 'number' && !Number.isNaN(v)) U.padSet(d, i, k, clamp(v, lo, hi)); };
      set('group', hit.at.g, 0, USER); set('drum', hit.at.n, 0, 127); set('on', 1, 0, 1);
      set('vol', typeof nt.level === 'number' ? nt.level * 99 : 90, 0, 99);
      set('pan', typeof nt.pan === 'number' ? 3 + 3 * nt.pan : 7, 0, 7);
      set('tune', (nt.coarse || 0) * 4 + (nt.fine || 0) / 25, -96, 96);
      if (nt.muteGroup > 4) r.dropped.push(`mute group ${nt.muteGroup} (a kit has four)`); else set('mute', nt.muteGroup || 0, 0, 4);
    }
    if (exact) r.mapped.push(`${exact} drum(s) by name`);
    if (near) r.approximated.push(`${near} drum(s) by the nearest name or group: listen and choose`);
    if (none) r.dropped.push(`${none} drum(s) with no drum like it`);
    if (out.length) r.dropped.push(`note(s) ${out.join(', ')}: a kit has notes ${FIRST_NOTE}-${FIRST_NOTE + PADS - 1}`);
    if (exact + near) r.mapped.push('volume, pan, tuning and mute group of each drum');
    return { data: d, report: tidy(r) };
  }

  // ---------------------------------------------------------------- drum
  const groupText = (g) => SOUND_GROUPS.find(([v]) => v === g)?.[1] ?? `Group ${g}`;
  const waveName = (g, n) => `${groupText(g)} ${U.soundLists[g]?.[n]?.[1] ?? n}`;
  const on = (d) => [0, 1, 2, 3].filter((s) => U.sndGet(d, s, 'on') && U.sndGet(d, s, 'sound'));
  function drumToCommon(d) {
    const list = on(d), first = list[0] ?? 0, g = (k, s = first) => U.sndGet(d, s, k);
    const env = (e) => ({ attack: g(`${e}.attack`) / 99, decay: g(`${e}.decay`) / 99, sustain: g(`${e}.sustain`) / 99, release: Math.min(1, g(`${e}.release`) / 99) });
    return {
      model: COMMON_MODEL, kind: 'patch', name: U.drumName(d).trim(),
      voice: { mode: 'poly', bendUp: g('bend'), bendDown: g('bend') },
      osc: list.map((s) => ({ wave: `rom:${waveName(g('group', s), g('sound', s))}`, coarse: g('semi', s), fine: g('detune', s), level: g('vol', s) / 99, pan: (g('pan', s) - 3) / 3 })),
      pitch: { envDepth: g('p.env') / 99, env: { attack: g('penv.attack') / 99, decay: g('penv.decay') / 99 }, target: 'osc1+2' },
      filter: { type: 'lpf', slope: 12, cutoff: g('freq') / 99, resonance: 0, envDepth: g('f.env') / 99, env: env('fenv') },
      amp: { level: g('vol') / 99, pan: 'off', env: env('aenv') },
      extra: { family: FAMILY, model: 'alesis-dmpro', drum: toBase64(d), match: hashBytes(d.subarray(8)) },
    };
  }
  /** The sound a wave's name asks for: the DM Pro's own words, else a preset drum's first sound by name. */
  function soundFor(wave) {
    const w = String(wave).replace(/^(rom|sample):/, '');
    const g = SOUND_GROUPS.find(([, t]) => w.startsWith(`${t} `));
    if (g && U.soundLists[g[0]]) { const n = parseInt(w.slice(g[1].length + 1), 10); if (n > 0 && n < U.soundLists[g[0]].length) return { g: g[0], n, exact: true }; }
    const same = (l) => l.map(([, t]) => /\(in \w+ (.*)\)$/.exec(t)?.[1] ?? '');
    const group = groupOf(w), pools = group === null ? U.soundLists.map((_, i) => i) : [{ 11: 12 }[group] ?? group];
    for (const p of pools) { const i = nearestName(w, same(U.soundLists[p])); if (i > 0) return { g: p, n: i, exact: false }; }
    return group === null ? null : { g: pools[0], n: 1, exact: false };
  }
  function drumFromCommon(c, base) {
    const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.drum ? fromBase64(c.extra.drum) : null;
    if (mine?.length === DRUM_SIZE) { r.mapped.push('the whole drum'); return { data: Uint8Array.from(mine), report: r }; }
    const d = Uint8Array.from(base?.length === DRUM_SIZE ? base : U.initDrum());
    if (typeof c?.name === 'string' && c.name) U.setDrumName(d, ascii(c.name));
    const osc = (c?.osc || []).filter((x) => x?.wave && x.wave !== 'off'), f = c?.filter;
    const set = (s, k, v, lo, hi) => { if (typeof v === 'number' && !Number.isNaN(v)) U.sndSet(d, s, k, clamp(v, lo, hi)); };
    const vary = (s, e, env) => { for (const k of ['attack', 'decay', 'sustain', 'release']) set(s, `${e}.${k}`, env?.[k] === undefined ? undefined : env[k] * 99, 0, 99); };
    osc.slice(0, 4).forEach((x, s) => {
      const old = [U.sndGet(d, s, 'group'), U.sndGet(d, s, 'sound')], hit = soundFor(x.wave);
      U.initSound(d, s, true);
      set(s, 'group', hit?.g ?? old[0], 0, 23); set(s, 'sound', hit?.n ?? (old[1] || 1), 0, 127);
      const name = String(x.wave).replace(/^rom:/, '');
      if (hit?.exact) r.mapped.push(`Sound ${s + 1}: ${name}`); else r.approximated.push(`Sound ${s + 1}: ${name} → ${waveName(U.sndGet(d, s, 'group'), U.sndGet(d, s, 'sound'))}`);
      if (Math.abs(x.coarse || 0) > 24) r.approximated.push(`Sound ${s + 1} tuning ${x.coarse} → ±24`);
      set(s, 'semi', typeof x.coarse === 'number' ? x.coarse : undefined, -24, 24); set(s, 'detune', x.fine, -99, 99);
      const level = x.level ?? c.amp?.level;
      set(s, 'vol', typeof level === 'number' ? level * 99 : undefined, 0, 99); set(s, 'pan', typeof x.pan === 'number' ? 3 + 3 * x.pan : undefined, 0, 6);
      set(s, 'bend', c.voice?.bendUp === undefined ? undefined : Math.abs(c.voice.bendUp), 0, 12);
      if (f?.cutoff !== undefined && (f.type || 'lpf') === 'lpf') { set(s, 'freq', f.cutoff * 99, 0, 99); set(s, 'f.env', (f.envDepth ?? 0) * 99, -99, 99); vary(s, 'fenv', f.env); }
      vary(s, 'aenv', c.amp?.env);
      if (typeof c.pitch?.envDepth === 'number') { set(s, 'p.env', c.pitch.envDepth * 99, -99, 99); vary(s, 'penv', c.pitch.env); }
    });
    for (let s = Math.min(4, osc.length); osc.length && s < 4; s++) U.sndSet(d, s, 'on', 0);
    if (osc.length) r.mapped.push('tuning, volume, pan and amp envelope of each sound');
    if (osc.length > 4) r.dropped.push(`${osc.length - 4} oscillator(s): a drum has four sounds`);
    if (f) {
      if ((f.type || 'lpf') === 'lpf') r.mapped.push('filter frequency and envelope'); else r.dropped.push(`${f.type} filter (the DM Pro has a low-pass filter only)`);
      if (f.resonance > 0.05) r.dropped.push('filter resonance');
    }
    if ((c?.lfo || []).length) r.dropped.push('LFOs (the DM Pro has none)');
    if (Object.values(c?.effects || {}).some((e) => e?.level > 0)) r.dropped.push('effects (they belong to the kit)');
    if (c?.voice?.mode && c.voice.mode !== 'poly') r.dropped.push(`${c.voice.mode} mode`);
    return { data: d, report: tidy(r) };
  }
  const drumCategory = (d) => { const s = on(d)[0]; return s === undefined ? 'none' : CATEGORY[U.sndGet(d, s, 'group')] ?? 'drums'; };
  return { kitToCommon, kitFromCommon, drumToCommon, drumFromCommon, drumCategory };
}

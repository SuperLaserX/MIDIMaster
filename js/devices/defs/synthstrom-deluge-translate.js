// Synthstrom Deluge synths and kits <-> the shared synth model (core/mainlib/common.js). A sound comes back exactly from `extra`; WAV files stay on
// their card: a sample of another unit is found by its name among those of the open card.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, tidy } from './translate-helpers.js';
import { boxTranslate, waveName } from './1010music-box-translate.js';
import * as D from './synthstrom-deluge-data.js';
import * as F from './synthstrom-deluge-files.js';
import { waveList, chooseFile, oscNo, modeNo, FM } from './synthstrom-deluge-params.js';

const FAMILY = 'synthstrom-deluge', num = (v) => typeof v === 'number' && Number.isFinite(v);
const { findWave } = boxTranslate({ has: () => false }, { waveList }, FAMILY); // the WAV file a name asks for: { path, exact } or null
const at = (list, name) => list.findIndex(([x]) => x === name), no = (list, name) => at(D.LISTS[list], name);
const shown = (d, b, key) => { const s = F.spec(F.blockKind(d, b), key); return D.VIEW[D.VIEW[s.view] ? s.view : 'i'].from(F.get(d, b, key)); };
const store = (d, b, key, v) => { const s = F.spec(F.blockKind(d, b), key), w = D.VIEW[D.VIEW[s.view] ? s.view : 'i']; F.put(d, b, key, w.to(clamp(v, w.min ?? -1e9, w.max ?? 1e9))); };
const WAVES = { square: 'square', saw: 'saw', analogSaw: 'saw', analogSquare: 'square', sine: 'sine', triangle: 'triangle' };
const TO_WAVE = { saw: 'saw', 'saw-up': 'saw', 'saw-down': 'saw', supersaw: 'saw', square: 'square', pulse: 'square', sine: 'sine', triangle: 'triangle', 'triangle-mod': 'triangle', feedback: 'sine' };
const LFOS = { sine: 'sine', triangle: 'triangle', square: 'square', saw: 'saw', sah: 'sample-hold', rwalk: 'random', warbler: 'random' }, TO_LFO = { sine: 'sine', triangle: 'triangle', square: 'square', pulse: 'square', saw: 'saw', 'saw-up': 'saw', 'saw-down': 'saw', 'sample-hold': 'sah', random: 'rwalk' };
const src = (n) => at(D.SOURCES, n), dst = (n) => at(D.PATCHED, n);
const cables = (d, b) => Array.from({ length: D.CABLES }, (_, i) => F.cableAt(d, b, i));
const depth = (d, b, source, target) => { const c = cables(d, b).find((x) => x && x.of === F.NONE && x.source === src(source) && x.target === dst(target)); return c ? clamp(D.amountFrom(c.amount), -5000, 5000) / 5000 : 0; };
const env = (d, b, n) => Object.fromEntries(['attack', 'decay', 'sustain', 'release'].map((k) => [k, shown(d, b, `env${n}${k}`) / 50]));
const packed = (d) => { const b = F.bytes(d); return { family: FAMILY, model: FAMILY, preset: toBase64(b), match: hashBytes(b) }; };
/** The sound of another file of this unit, exact. */
const own = (c, kind, r) => { if (c?.extra?.family !== FAMILY || !c.extra.preset) return null; const d = F.read(fromBase64(c.extra.preset), String(c.name ?? '')); if (F.kindOf(d) !== kind) return null; r.mapped.push('Everything (WAV files stay on their card)'); return { data: d, report: r }; };

function oscillators(d, b) {
  const mode = F.get(d, b, 'mode'), trans = F.get(d, b, 'trans'), cents = F.get(d, b, 'cents'), out = [];
  for (const n of [1, 2]) {
    const type = D.LISTS.osc[F.get(d, b, `osc${n}type`)][0], file = F.ranges(d, b, n) ? F.fileOf(d, b, n, 0) : '', level = mode === modeNo('ringmod') ? (n === 1 ? 1 : 0.5) : shown(d, b, `osc${n}level`) / 50;
    const wave = mode === FM ? 'sine' : type === 'sample' || type === 'wavetable' ? `sample:${waveName(file)}` : WAVES[type] ?? (type === 'dx7' ? 'sine' : 'noise');
    out.push({ on: level > 0 && !(wave.startsWith('sample:') && !file), wave, coarse: F.get(d, b, `osc${n}trans`) + trans, fine: F.get(d, b, `osc${n}cents`) + cents, level, ...(wave === 'square' ? { pulseWidth: 0.5 + shown(d, b, `osc${n}pw`) / 100 } : {}), ...(n === 2 && F.get(d, b, 'oscsync') ? { sync: true } : {}) });
  }
  const noise = shown(d, b, 'noise') / 50; if (noise && mode !== FM) out.push({ on: true, wave: 'noise', level: noise });
  return out;
}
function synthToCommon(d) {
  const b = 0, s = (k) => shown(d, b, k), u = (k) => s(k) / 50, poly = D.LISTS.poly[F.get(d, b, 'poly')][0], lpf = D.LISTS.lpf[F.get(d, b, 'lpfmode')][0], hpfOn = s('hpffreq') > 0 && s('lpffreq') >= 50, vel = depth(d, b, 'velocity', 'volume'), fx = D.LISTS.modfx[F.get(d, b, 'modfx')][0];
  const f = hpfOn ? { type: 'hpf', slope: 24, cutoff: u('hpffreq'), resonance: u('hpfres') } : { type: { SVF_Band: 'bpf', SVF_Notch: 'notch' }[lpf] ?? 'lpf', slope: lpf === '12dB' ? 12 : 24, cutoff: lpf === 'Off' ? 1 : u('lpffreq'), resonance: u('lpfres') }, target = hpfOn ? 'hpfFrequency' : 'lpfFrequency';
  return {
    model: COMMON_MODEL, kind: 'patch', name: F.nameOf(d),
    voice: { mode: { mono: 'mono', legato: 'legato' }[poly] ?? (F.get(d, b, 'unison') > 1 ? 'unison' : 'poly'), portamento: { on: s('porta') > 0, time: u('porta') }, ...(F.get(d, b, 'unison') > 1 ? { unisonDetune: F.get(d, b, 'detune') } : {}) },
    osc: oscillators(d, b), mix: { ring: F.get(d, b, 'mode') === modeNo('ringmod') ? 1 : 0 },
    pitch: { lfo1: depth(d, b, 'lfo1', 'pitch'), lfo2: depth(d, b, 'lfo2', 'pitch'), envDepth: depth(d, b, 'envelope2', 'pitch') },
    filter: { ...f, envDepth: depth(d, b, 'envelope2', target), lfo1: depth(d, b, 'lfo1', target), lfo2: depth(d, b, 'lfo2', target), keyTrack: depth(d, b, 'note', target), env: env(d, b, 2) },
    amp: { level: u('volume'), pan: 'off', env: env(d, b, 1) },
    lfo: [1, 2].map((n) => ({ wave: LFOS[D.LISTS.lfo[F.get(d, b, `lfo${n}type`)][0]], ...(F.get(d, b, `lfo${n}sync`) ? {} : { rate: u(`lfo${n}rate`) }), fade: 0 })),
    velocity: { on: vel !== 0, depths: { level: vel } },
    effects: { modulation: { type: { flanger: 'flanger', phaser: 'phaser', grainFX: 'grain', none: 'chorus' }[fx] ?? 'chorus', level: fx === 'none' ? 0 : u('modfxdepth') }, delay: { type: 'delay', time: u('delayrate'), feedback: u('delayfb'), level: s('delayfb') ? 0.5 : 0 }, reverb: { type: 'reverb', level: u('reverb') } },
    extra: packed(d),
  };
}

function oscillatorFrom(d, b, n, o, r) {
  const w = String(o.wave ?? ''), plain = TO_WAVE[w], set = (k, v) => store(d, b, `osc${n}${k}`, v);
  if (plain) { set('type', no('osc', plain)); (['saw', 'square', 'sine', 'triangle'].includes(w) ? r.mapped : r.approximated).push(`Oscillator ${w}`); if (num(o.pulseWidth) && plain === 'square') set('pw', Math.abs(o.pulseWidth - 0.5) * 100); }
  else {
    const name = w.replace(/^(rom|sample):/, ''), hit = findWave(name);
    if (!hit) { r.dropped.push(`Oscillator ${name}: ${waveList().length ? 'no WAV file like it on the card' : 'open the card first (Card page)'}`); return false; }
    set('type', no('osc', 'sample')); chooseFile(d, b, n, 0, hit.path); set('loop', 1); (hit.exact ? r.mapped : r.approximated).push(`Oscillator ${name} as ${waveName(hit.path)}`);
  }
  set('level', (num(o.level) ? o.level : 1) * 50); const semi = num(o.coarse) ? o.coarse : 0; set('trans', clamp(semi, -96, 96)); set('cents', clamp(o.fine || 0, -50, 50)); return true;
}
function synthFromCommon(c, _base) {
  const r = emptyReport(), same = own(c, 'synth', r); if (same) return same;
  const d = F.newSynth(String(c?.name ?? 'New Synth').trim() || 'New Synth'), b = 0, U = (k, v, what) => { if (!num(v)) return; store(d, b, k, v * 50); if (what) r.mapped.push(what); };
  const cable = (source, target, v, what) => { if (!num(v) || !v) return; const i = cables(d, b).findIndex((x) => !x); F.putCable(d, b, i, { source: src(source), target: dst(target), of: F.NONE, unipolar: 0, amount: D.amountTo(clamp(v * 5000, -5000, 5000)) }); r.mapped.push(what); };
  store(d, b, 'osc1level', 0); let n = 0;
  for (const o of (c?.osc ?? []).filter((x) => x && x.on !== false && (x.level ?? 1) > 0)) { if (o.wave === 'noise') { U('noise', o.level ?? 1, 'Noise'); continue; } if (n === 2) { r.dropped.push('A third oscillator'); continue; } if (oscillatorFrom(d, b, n + 1, o, r)) { n++; if (n === 2 && o.sync) { store(d, b, 'oscsync', 1); r.mapped.push('Oscillator sync'); } } }
  if (!n && (c?.osc ?? []).some((o) => o && o.on !== false && o.wave !== 'noise')) { store(d, b, 'osc1level', 50); store(d, b, 'osc1type', no('osc', 'saw')); r.approximated.push('A saw in place of its oscillators'); }
  if (c?.mix?.ring > 0 && n === 2) { store(d, b, 'mode', modeNo('ringmod')); r.approximated.push('Ring modulation: the Ringmod mode'); } if (c?.mix?.crossMod) r.dropped.push('Cross modulation');
  const v = c?.voice ?? {}; if (v.mode === 'mono' || v.mode === 'legato') store(d, b, 'poly', no('poly', v.mode)); else if (v.mode === 'unison') { store(d, b, 'unison', 4); r.approximated.push('Unison: 4 voices'); } if (v.mode) r.mapped.push(`Voice mode ${v.mode}`);
  if (num(v.unisonDetune)) store(d, b, 'detune', clamp(v.unisonDetune, 0, 50)); if (v.portamento?.on) U('porta', v.portamento.time ?? 0.3, 'Portamento'); if (num(v.octave)) store(d, b, 'trans', v.octave * 12);
  const f = c?.filter, high = f?.type === 'hpf'; if (f) {
    const to = high ? 'hpf' : 'lpf', target = `${to}Frequency`;
    if (!high) { const m = f.type === 'bpf' ? 'SVF_Band' : f.type === 'notch' ? 'SVF_Notch' : f.slope === 12 ? '12dB' : '24dB'; F.put(d, b, 'lpfmode', no('lpf', m)); }
    (['lpf', 'hpf', 'bpf', 'notch', undefined].includes(f.type) ? r.mapped : r.approximated).push(`Filter ${f.type ?? 'lpf'}`);
    U(`${to}freq`, f.cutoff, 'Cutoff'); U(`${to}res`, f.resonance, 'Resonance'); cable('envelope2', target, f.envDepth, 'Envelope to cutoff'); cable('lfo1', target, f.lfo1, 'LFO 1 to cutoff'); cable('lfo2', target, f.lfo2, 'LFO 2 to cutoff'); cable('note', target, f.keyTrack, 'Keys to cutoff');
  }
  for (const [e, n2, what] of [[c?.amp?.env ?? f?.env, 1, 'Amplifier envelope (1)'], [f?.env, 2, 'Filter envelope (2)']]) if (e) { for (const k of ['attack', 'decay', 'sustain', 'release']) U(`env${n2}${k}`, e[k]); r.mapped.push(what); }
  U('volume', c?.amp?.level, 'Level'); if (c?.amp?.pan && c.amp.pan !== 'off') r.dropped.push('Pan');
  cable('lfo1', 'pitch', c?.pitch?.lfo1, 'LFO 1 to pitch'); cable('lfo2', 'pitch', c?.pitch?.lfo2, 'LFO 2 to pitch'); cable('envelope2', 'pitch', c?.pitch?.envDepth, 'Envelope to pitch');
  (c?.lfo ?? []).forEach((l, i) => { if (!l) return; if (i > 3) return void r.dropped.push(`LFO ${i + 1}`); if (l.wave) { F.put(d, b, `lfo${i + 1}type`, no('lfo', TO_LFO[l.wave] ?? 'triangle')); (TO_LFO[l.wave] ? r.mapped : r.approximated).push(`LFO ${l.wave}`); } U(`lfo${i + 1}rate`, l.rate, 'LFO rate'); if (l.fade) r.dropped.push('LFO fade'); });
  const vel = c?.velocity?.depths?.level ?? c?.velocity?.depths?.amp; if (num(vel)) { const i = cables(d, b).findIndex((x) => x?.source === src('velocity')); const x = c.velocity.on === false ? 0 : vel; F.putCable(d, b, i, x ? { ...F.cableAt(d, b, i), amount: D.amountTo(clamp(x * 5000, -5000, 5000)) } : null); r.mapped.push('Level by velocity'); }
  for (const [key, e] of Object.entries(c?.effects ?? {})) {
    if (!e || !((e.level ?? 0) > 0)) continue; const kind = effectKind(e.type || key) ?? (key === 'modulation' ? null : key);
    if (['flanger', 'chorus', 'phaser'].includes(kind)) { F.put(d, b, 'modfx', no('modfx', kind)); U('modfxdepth', e.level); r.mapped.push(`Effect ${kind}`); }
    else if (kind === 'delay') { U('delayrate', e.time); U('delayfb', num(e.feedback) && e.feedback > 0 ? e.feedback : e.level); r.approximated.push('Effect delay: the Deluge has one knob for level and feedback'); }
    else if (kind === 'reverb') { U('reverb', e.level); r.mapped.push('Effect reverb'); } else r.dropped.push(`Effect ${e.type || key}`);
  }
  return { data: d, report: tidy(r) };
}

// ---------------------------------------------------------------- kits
function kitToCommon(d) {
  const notes = [];
  for (let b = 1; b <= F.rows(d); b++) {
    if (F.blockKind(d, b) !== 0) continue; const file = F.ranges(d, b, 1) ? F.fileOf(d, b, 1, 0) : '', note = 35 + b; if (note > 127) break;
    notes.push({ note, label: F.rowName(d, b) || `Row ${b}`, name: file ? waveName(file) : F.rowName(d, b), sound: file, level: shown(d, b, 'volume') / 50, pan: shown(d, b, 'pan') / 25, coarse: F.get(d, b, 'trans') + F.get(d, b, 'osc1trans'), fine: F.get(d, b, 'cents'), muteGroup: D.LISTS.poly[F.get(d, b, 'poly')][0] === 'choke' ? 1 : 0 });
  }
  return { model: COMMON_MODEL, kind: 'rhythm', name: F.nameOf(d), notes, extra: packed(d) };
}
function kitFromCommon(c, _base) {
  const r = emptyReport(), same = own(c, 'kit', r); if (same) return same;
  const notes = (c?.notes ?? []).filter((x) => typeof x?.note === 'number').sort((a, b) => a.note - b.note), used = notes.slice(0, 92), d = F.newKit(String(c?.name ?? 'New Kit').trim() || 'New Kit', used.map((x) => String(x.label || x.name || `Note ${x.note}`).slice(0, 20)));
  let exact = 0, near = 0, missing = 0; const groups = new Set();
  used.forEach((x, i) => {
    const b = i + 1, hit = findWave(x.name || x.sound || x.label || ''); if (!hit) missing++; else { chooseFile(d, b, 1, 0, hit.path); if (hit.exact) exact++; else near++; }
    if (num(x.level)) store(d, b, 'volume', x.level * 50); if (num(x.pan)) store(d, b, 'pan', x.pan * 25); if (x.coarse) F.put(d, b, 'trans', clamp(x.coarse, -96, 96)); if (x.fine) F.put(d, b, 'cents', clamp(x.fine, -50, 50));
    if (x.muteGroup) { groups.add(x.muteGroup); F.put(d, b, 'poly', no('poly', 'choke')); }
  });
  if (exact) r.mapped.push(`${exact} sound(s) by name`); if (near) r.approximated.push(`${near} sound(s) by the nearest name of the card's WAV files: listen and choose`);
  if (missing) r.dropped.push(`${missing} drum(s) with no WAV file like it${waveList().length ? '' : ': open the card first (Card page)'}`); if (used.length) { r.mapped.push('Level, pan and pitch of each row'); r.approximated.push('Rows play notes from 36 up, in the order of their old notes'); }
  if (groups.size > 1) r.approximated.push('Mute groups: a Deluge kit has one (Choke)'); if (notes.length > used.length) r.dropped.push(`${notes.length - used.length} drum(s) more than notes for them`);
  return { data: d, report: tidy(r) };
}
export { synthToCommon, synthFromCommon, kitToCommon, kitFromCommon };

// Korg Grandstage X: its sounds to and from the Head Library's common model. The whole sound goes along (extra), so a
// favorite's Main program opens as a Program and a program as a favorite's Main part. Another instrument's sound becomes
// an AL-2 (analog) patch: filter, envelope, glide, octave and bend range.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { DX } from './korg-modwave-desc.js';
import { toStored, fromStored, clampU } from './korg-modwave-values.js';
import * as PB from './korg-modwave-pb.js';
import { GX_DESC, VOICE } from './korg-grandstagex-params.js';
import { M, engineOf, newPatch, segs } from './korg-grandstagex-model.js';

const D = { ...DX, ...GX_DESC };
const FAMILY = 'korg-grandstagex';
const T0 = 0.05;
const time01 = (s) => Math.max(0, Math.min(1, Math.log(1 + (s ?? 0) / T0) / Math.log(1 + 60 / T0)));
const secs = (u) => T0 * (Math.exp((u ?? 0) * Math.log(1 + 60 / T0)) - 1);
const text = (d) => { const m = M.model(d); return String(m.root.name ?? m.info.name ?? '').trim(); };

/** Reads and writes the rows of patch 1 of a program at root, by their paths. */
function patchOf(m, root) {
  const at = [...root, 'patch', 0];
  const e = engineOf(M.messageAt(m, at));
  if (!e) return null;
  const base = [...at, `data<${e[3]}>`];
  const w = M.messageAt(m, [...base, 'filter', 'filter', 0]);
  const mem = w ? M.memberOf(w) : null;
  const row = (path) => { const r = VOICE[e[0]].find((x) => x[3] === path && typeof x[2] === 'number'); if (!r || (/~/.test(path) && !mem)) return null; return { d: D[r[2]], s: [...base, ...segs(path.replace('~', mem))] }; };
  return {
    key: e[0], mem,
    get: (path) => { const r = row(path); return r ? toStored(r.d, M.readU(m, r.s, r.d)) : undefined; },
    pos: (path) => { const r = row(path); return r ? (M.readU(m, r.s, r.d) - r.d.min) / Math.max(1, r.d.max - r.d.min) : undefined; },
    set: (path, x) => { const r = row(path); if (r && typeof x === 'number' && Number.isFinite(x)) M.writeU(m, r.s, r.d, clampU(r.d, fromStored(r.d, x))); },
    setPos: (path, x) => { const r = row(path); if (r && typeof x === 'number') M.writeU(m, r.s, r.d, clampU(r.d, Math.round(r.d.min + x * (r.d.max - r.d.min)))); },
  };
}
const MAIN = ['track', 0, 'instrument_track', 'Program'];
const CUT = 'filter.filter.0.~.common.frequency_semitones.value';
const RES = 'filter.filter.0.~.common.resonance_percent.value';
const EG = (i) => `amp_eg.stage.${i}.time_seconds.value`;
const SUS = 'amp_eg.stage.2.level_signed_percent.value';

export function translators(kind) {
  return {
    toCommon(d) {
      const m = M.model(d);
      const u = M.unpack(d);
      const p = patchOf(m, kind === 'perf' ? MAIN : []);
      const g = (k) => p?.get(k);
      return {
        model: COMMON_MODEL, kind: 'patch',
        voice: { mode: 'poly', portamento: { on: !!g('pitch.portamento.enable.value'), time: time01(g('pitch.portamento.time_secs.value')) }, bendUp: g('pitch.pitch_bend_range_up.value') ?? 2, bendDown: -(g('pitch.pitch_bend_range_down.value') ?? 2), octave: 0 },
        osc: [{ type: 'sample', wave: p?.key ?? 'piano', level: 1 }],
        filter: p?.mem ? { type: /high_pass/.test(p.mem) ? 'hpf' : /band_pass/.test(p.mem) ? 'bpf' : 'lpf', slope: /four_pole/.test(p.mem) ? 24 : 12, cutoff: p.pos(CUT) ?? 1, resonance: (g(RES) ?? 0) / 100 } : { type: 'off' },
        amp: { level: (g('amp.level_percent.value') ?? 100) / 100, env: { attack: time01(g(EG(0))), decay: time01(g(EG(1))), sustain: Math.max(0, g(SUS) ?? 100) / 100, release: time01(g(EG(3))) } },
        extra: { family: FAMILY, kind, name: text(d), msg: u ? toBase64(u.msg) : null, info: u ? toBase64(u.info) : null },
      };
    },
    fromCommon(c, base) {
      const report = emptyReport();
      const ex = c?.extra;
      if (ex?.family === FAMILY && typeof ex.msg === 'string') {
        const msg = fromBase64(ex.msg);
        if (ex.kind === kind) { report.mapped.push(kind === 'perf' ? 'the whole favorite' : 'the whole program'); return { data: M.pack(kind, msg, fromBase64(ex.info || '')), report }; }
        if (kind === 'prog') {
          const p = PB.decode(msg, 'Performance.Gx').track?.[0]?.instrument_track?.Program;
          if (p) {
            report.mapped.push('the favorite\'s Main program'); report.dropped.push('the other parts, the rhythm and the favorite\'s effects');
            return { data: M.pack('prog', PB.encode(p), PB.encode(PB.create('ObjectInfo', { name: String(p.name || ex.name || 'Program') }))), report };
          }
        } else {
          const d = base && M.kindOf(base) === 'perf' ? Uint8Array.from(base) : M.initPerformance();
          const m = M.model(d); const t = m.root.track?.[0]?.instrument_track;
          if (t) {
            t.Program = PB.decode(msg, 'Program.Gx'); PB.edited(m.root, m.root.track[0], t); m.subs.clear(); M.commit(d, m);
            report.mapped.push('the program, as the Main part'); return { data: d, report };
          }
        }
      }
      // another instrument's: always onto the starting sound's own program, its patch 1 an AL-2
      const d = M.initData(kind);
      const m = M.model(d);
      const root = kind === 'perf' ? MAIN : [];
      const prog = M.messageAt(m, root);
      prog.patch = [newPatch('AL1')];
      if (c?.name) prog.name = String(c.name).slice(0, 24);
      M.touchPath(m, root);
      const pre = [...root, 'patch'].join('.');
      for (const k of [...m.subs.keys()]) if (k.startsWith(pre)) m.subs.delete(k);
      const p = patchOf(m, root);
      const v = c?.voice;
      if (v?.portamento) { p.set('pitch.portamento.enable.value', v.portamento.on ? 1 : 0); if (v.portamento.time !== undefined) p.set('pitch.portamento.time_secs.value', secs(v.portamento.time)); }
      if (typeof v?.bendUp === 'number') p.set('pitch.pitch_bend_range_up.value', v.bendUp);
      if (typeof v?.bendDown === 'number') p.set('pitch.pitch_bend_range_down.value', -v.bendDown);
      if (v) report.mapped.push('Glide, bend range');
      (c?.osc || []).slice(0, 2).forEach((o, i) => { if (typeof o?.level === 'number') p.set(`osc.oscillator.${i}.level_percent.value`, o.level * 100); });
      if (c?.osc?.length) report.approximated.push('Oscillators: AL-2 waves at their levels; the waveforms are not taken over');
      const f = c?.filter;
      if (f?.type && f.type !== 'off') { if (f.cutoff !== undefined) p.setPos(CUT, f.cutoff); if (f.resonance !== undefined) p.set(RES, f.resonance * 100); report.approximated.push('Filter: cutoff and resonance, on the AL-2\'s filter type'); }
      const e = c?.amp?.env;
      if (e) { if (e.attack !== undefined) p.set(EG(0), secs(e.attack)); if (e.decay !== undefined) p.set(EG(1), secs(e.decay)); if (e.sustain !== undefined) { p.set('amp_eg.stage.1.level_signed_percent.value', e.sustain * 100); p.set(SUS, e.sustain * 100); } if (e.release !== undefined) p.set(EG(3), secs(e.release)); report.mapped.push('Amp EG'); }
      if (c?.lfos?.length) report.dropped.push('LFOs');
      M.commit(d, m);
      return { data: d, report };
    },
  };
}

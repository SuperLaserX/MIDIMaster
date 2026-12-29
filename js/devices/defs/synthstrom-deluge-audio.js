// Synthstrom Deluge: an audio clip of a song: its file and the part that plays, its track and the effects. The model: synthstrom-deluge-song.js.
import { h, clear, formDialog } from '../../core/ui/dom.js';
import { knob, selectField, switchField } from '../../core/ui/controls.js';
import * as D from './synthstrom-deluge-data.js';
import * as P from './synthstrom-deluge-params.js';
import * as S from './synthstrom-deluge-song.js';
import { field, pick, tick, heading } from './synthstrom-deluge-lanes.js';

const WHOLE = 9999999, RATE = 44100, META = new Map(P.wholeParams(D.KIT).map((p) => [p.key, p])), VIEW_OF = new Map(D.KIT.map((s) => [s.key, s]));
export const fileOptions = (now) => [...(now && !P.waveList().includes(now) ? [[now, `${now} (not on the open card)`]] : []), ...P.waveList().map((w) => [w, w.replace(/^SAMPLES\//i, '')])];
/** A setting of the track (raw) as the controls show it, and back. */
const view = (s) => P.shape(s).view;
/** Speed and pitch the part gets: how long it is against the clip. */
export function stretchText(d, i, tempo, quarter) {
  const v = (k, def) => S.audioValue(d, i, k, def), file = S.audioFile(d, i), end = v('endSamplePos', WHOLE), frames = (end === WHOLE ? P.framesOf(file) : end) - v('startSamplePos', 0); if (frames <= 0) return '';
  const len = S.lengthOf(S.clipNodes(S.treeOf(d))[i].n), clip = len / quarter * 60 / tempo, part = frames / RATE;
  return `The part is ${part.toFixed(2)} s at 44.1 kHz, the clip ${clip.toFixed(2)} s: it plays at ${(part / clip * 100).toFixed(1)}% speed.`;
}

/** New audio clip: asks for the file and the track. gives { d, at } or null. */
export async function askNew(d, q) {
  const waves = P.waveList(), there = S.audioTracks(d);
  const r = await formDialog('New audio clip', [
    waves.length ? { key: 'file', label: 'WAV file', type: 'select', value: waves[0], options: waves.map((w) => ({ value: w, label: w })) } : { key: 'file', label: 'WAV file (path on the card)', type: 'text', value: 'SAMPLES/' },
    { key: 'track', label: 'Track', type: 'select', value: '', options: [{ value: '', label: 'New track' }, ...there.map((t) => ({ value: t, label: t }))] },
    { key: 'bars', label: 'Length', type: 'select', value: '2', options: [1, 2, 4, 8, 16, 32].map((n) => ({ value: String(n), label: `${n} bar${n > 1 ? 's' : ''}` })) },
  ], 'Add'); if (!r) return null;
  const file = String(r.file).trim(); if (!/\.(wav|aiff?)$/i.test(file)) throw new Error('Give a WAV or AIFF file, as SAMPLES/Loops/Beat.WAV.');
  return S.newAudio(d, { file, track: r.track || null, length: Number(r.bars) * q * 4, frames: P.framesOf(file) });
}

/** The settings of audio clip o.clip(). o: { clip(), data(), store(d), guard, tempo(d), quarter(d) }. */
export function audioPane(root, g, o) {
  const run = (fn) => o.guard('Audio clip', fn)(), put = (fn) => run(() => o.store(fn(o.data(), o.clip())));
  function render() {
    clear(root); const d = o.data(), i = o.clip(), file = S.audioFile(d, i), frames = P.framesOf(file), names = S.audioTracks(d);
    const number = (key, label, def, help, min, max) => { const now = S.audioValue(d, i, key, def), el = h('input', { type: 'number', min, max, step: 1, value: now === WHOLE && key === 'endSamplePos' ? '' : String(now), placeholder: key === 'endSamplePos' ? 'end of file' : '', style: 'width: 8em', 'aria-label': label, onchange: () => put((x, c) => S.setAudio(x, c, { [key]: el.value === '' ? def : Math.max(min, Math.min(max, Math.round(Number(el.value) || 0))) })) }); return field(label, el, help); };
    const check = (key, label, def, help) => tick(label, !!S.audioValue(d, i, key, def), (v) => put((x, c) => S.setAudio(x, c, { [key]: v ? 1 : 0 })), help);
    const F = Object.fromEntries(S.AUDIO_FIELDS.map((f) => [f[0], f])), top = frames || WHOLE;
    const row = (...x) => h('div.row', { style: 'flex-wrap: wrap; gap: 1em; margin: 0.4em 0' }, ...x);
    root.append(h('div.card.wide', heading('Sample'),
      row(field('File', fileOptions(file).length ? pick('File', fileOptions(file), file, (v) => put((x, c) => S.setAudio(x, c, { filePath: v, startSamplePos: 0, endSamplePos: P.framesOf(v) || WHOLE }))) : h('span', file)), h('span.small.muted', frames ? `${frames} samples` : 'Open the card to choose another file.')),
      row(number('startSamplePos', 'Start', 0, F.startSamplePos[4], 0, top), number('endSamplePos', 'End', WHOLE, F.endSamplePos[4], 1, top), check('reversed', 'Reverse', 0), check('pitchSpeedIndependent', F.pitchSpeedIndependent[1], 1, F.pitchSpeedIndependent[4])),
      row(number('transpose', 'Transpose', 0, 'Semitones', -96, 96), number('cents', 'Cents', 0, '', -100, 100), check('linearInterpolation', F.linearInterpolation[1], 0, F.linearInterpolation[4]), check('overdubsShouldCloneAudioTrack', F.overdubsShouldCloneAudioTrack[1], 1, F.overdubsShouldCloneAudioTrack[4]),
        field('Priority', pick('Priority', S.PRIORITY, S.audioValue(d, i, 'priority', 1), (v) => put((x, c) => S.setAudio(x, c, { priority: v }))), F.priority[4])),
      h('div.small.muted', stretchText(d, i, o.tempo(d), o.quarter(d)))));
    const attack = { key: 'attack', at: 'attack', view: 'u', kind: 'x' }, grid = (...x) => h('div', { style: 'display: flex; flex-wrap: wrap; gap: 0.8em; align-items: flex-start' }, ...x);
    const track = S.trackValue(d, i, 'name') ?? '';
    root.append(h('div.card.wide', heading(`Track ${track}`), names.length > 0 ? row(
      field('Mode', pick('Mode', S.MODES, S.trackValue(d, i, 'mode') ?? 'Player', (v) => put((x, c) => S.setTrackValue(x, c, 'mode', v))), 'Player: plays its clips. Sampler: records and plays them. Looper / FX: its input is heard through the effects'),
      field('Input', pick('Input', S.INPUTS, S.trackValue(d, i, 'inputChannel') ?? 'none', (v) => put((x, c) => S.setTrackValue(x, c, 'inputChannel', v))), 'What the track records. Another track: choose which one on the Deluge')) : null));

    // the values of the clip (they can have automation) and the switches of its track
    const boxes = new Map(), into = (t, el) => { if (!boxes.has(t)) boxes.set(t, []); boxes.get(t).push(el); };
    const one = (p, label, raw, v, set, note = '') => { const shown = v.from(raw), opts = { label, value: shown, title: [p.help, note].filter(Boolean).join('. '), onChange: (x) => set(v.to(x)) }; return p.options ? (p.control === 'switch' ? switchField({ ...opts, options: p.options }) : selectField({ ...opts, options: p.options.map(([value, l]) => ({ value, label: l })) })) : knob({ ...opts, min: p.min, max: p.max, ...(p.format ? { format: p.format } : {}) }); };
    into('Output', one({ min: 0, max: 50, help: F.attack[4] }, 'Attack', S.audioValue(d, i, 'attack', F.attack[3]), view(attack), (v) => later('attack', (x, c) => S.setAudio(x, c, { attack: v }))));
    const fx = D.KIT.find((s) => s.key === 'modfx'), type = fx ? D.LISTS.modfx[S.effect(d, i, fx)]?.[0] : 'none';
    for (const s of D.KIT) {
      const p = META.get(s.key); if (!p) continue; if (P.FX_OF[s.key] && !P.FX_OF[s.key].includes(type)) continue;
      if (s.at.startsWith('defaultParams/')) { const id = s.at.slice(14), l = S.lane(d, i, '', id); into(s.group, one(p, p.label, l.now, view(s), (v) => later(s.key, (x, c) => { const w = S.lane(x, c, '', id); return S.setLane(x, c, '', id, { ...w, now: v }); }), l.points.length ? 'It has automation: this is the value at load' : '')); }
      else into(s.group, one(p, p.label, S.effect(d, i, VIEW_OF.get(s.key)), view(s), (v) => { put((x, c) => S.setEffect(x, c, s, v)); }));
    }
    root.append(h('div', { style: 'display: flex; flex-wrap: wrap; gap: 0.8em; margin-top: 0.8em' }, ...[...boxes].map(([t, list]) => h('div.card', { style: 'margin: 0; flex: 0 1 auto' }, heading(t), grid(...list)))));
  }
  // a knob stores a moment after its last move, so that it can be turned
  const wait = new Map(); let timer = null;
  const flush = () => { clearTimeout(timer); timer = null; if (!wait.size) return; const all = [...wait.values()]; wait.clear(); run(() => { const c = o.clip(); o.store(all.reduce((d, fn) => fn(d, c) || d, o.data()), true); }); };
  const later = (key, fn) => { wait.set(key, fn); clearTimeout(timer); timer = setTimeout(flush, 250); };
  return { render, flush, destroy() { flush(); clear(root); } };
}

// What the pages Play and Samples of the Kaoss Pad show (the pages themselves: korg-kaoss-pages.js), and the pad motion on the page of the memories.
import { h, toast, formDialog } from '../../core/ui/dom.js';
import { liveCC, sampleNote, motionOf, setMotion, MOTION, PLAY_MODES } from './korg-kaosspad-data.js';
import * as S from './korg-kaosspad-sample.js';
import { RATE } from './korg-kaoss-banks.js';

export const playOf = (name) => ({
  about: `Touch the pad with the mouse to play the effect of the ${name}. The controllers and notes are those of the Global page.`,
  sliders: [['depth', 'FX Depth', 'As the knob FX DEPTH', 127], ['slider', 'Level', 'As the slider: the level of a sample or a pad effect', 127]], toggles: [['hold', 'Hold', 'As the button HOLD']],
  bank: 'Sample', bankTitle: (x) => `Plays the sample, as the button SAMPLE BANK ${x}`, hold: true, cc: liveCC, note: sampleNote,
});

/** A sound that is not a sample of this unit: loop or one shot; null when it does not go. */
async function ask(sound, title, name) {
  const frames = Math.round((sound.frames * RATE) / sound.rate), can = S.beatsFor(frames), one = frames <= S.MAX_FRAMES, likely = S.likelyBeats(frames);
  if (!one && !can.length) { toast(`The sound is ${(frames / RATE).toFixed(1)} seconds long. A sample bank holds ${(S.MAX_FRAMES / RATE).toFixed(1)}.`, 'bad', 8000); return null; }
  const beats = [...(one ? [{ value: '0', label: 'One shot' }] : []), ...can.map((b) => ({ value: String(b), label: `Loop, ${b} beat${b === 1 ? '' : 's'} (${((b * 60 * RATE) / frames).toFixed(1)} BPM)` }))];
  const r = await formDialog(`Send ${title} to ${name}`, [{ key: 'beats', label: 'Plays as', type: 'select', value: String(one && !likely ? 0 : likely), options: beats }, { key: 'mode', label: 'Button', type: 'select', value: '2', options: PLAY_MODES.map((label, i) => ({ value: String(i), label })) }], 'Next', 'The unit fits a loop to its tempo by its length in beats. A one-shot sample always starts at its start.');
  if (!r) return null; const b = Number(r.beats), m = Number(r.mode); return S.soundSample(sound, { beats: b, mode: b ? m : m | 2 });
}
/** B: the messages of the banks (korg-kaosspad-sample.js). */
export const samplesOf = (B) => ({
  page: 'Samples', name: 'Sample', noun: 'sample', plural: 'samples', toWav: B.toWav, fromWav: B.fromWav, readBankHead: B.readBankHead, readBank: B.readBank, writeBank: B.writeBank, ask,
  about: 'The four sample banks: save them as WAV files, send sounds into them. The unit forgets its samples when it is switched off.',
  readTitle: 'Read what the four banks hold: length and tempo', saveTitle: 'Save the sample as a WAV file. It keeps the tempo, length and button setting, so the same sample can go back',
  columns: [['Sample', (d) => S.headText(S.readHead(d))], ['Button', (d) => { const x = S.readHead(d); return PLAY_MODES[x.loop ? x.mode : x.mode | 2]; }], ['Level', (d) => String(S.readHead(d).level)]],
  facts: (d) => { const x = S.readHead(d); return { play: x.play, loop: x.loop, title: x.loop ? `${x.bpm.toFixed(1)} BPM` : 'One shot', category: x.loop ? 'beat-groove' : 'none', settings: { Sample: { Type: x.loop ? 'Loop' : 'One shot', Length: `${x.loop ? `${x.beats} beats, ` : ''}${(x.play / RATE).toFixed(2)} s`, ...(x.loop ? { Tempo: `${x.bpm.toFixed(1)} BPM` } : {}) } } }; },
});

const SVG = 'http://www.w3.org/2000/svg', svg = (tag, at) => { const e = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(at)) e.setAttribute(k, v); return e; };
/** Other points in the memory that is open: a change that Undo takes back, not a load. */
export const changeMotion = (g, data, points) => g.setObjectData('program', setMotion(Uint8Array.from(data), points), { edit: true, key: 'motion' });
/** The recorded motion as a line on the pad; a drag over the pad puts another in its place. */
export const motionCard = ({ data, g }) => {
  const pts = motionOf(data), pic = svg('svg', { viewBox: '-4 -4 136 136', width: '100%', height: '100%', 'aria-hidden': 'true' }), at = (p) => `${p.x},${128 - p.y}`;
  const paint = (l) => {
    pic.replaceChildren(); let run = []; const flush = () => { if (run.length) pic.append(run.length > 1 ? svg('polyline', { points: run.map(at).join(' '), fill: 'none', stroke: 'var(--accent)', 'stroke-width': 1.6, 'stroke-linejoin': 'round' }) : svg('circle', { cx: run[0].x, cy: 128 - run[0].y, r: 1.6, fill: 'var(--accent)' })); run = []; };
    for (const p of l) if (p.touch) run.push(p); else flush(); flush(); const first = l.find((p) => p.touch); if (first) pic.append(svg('circle', { cx: first.x, cy: 128 - first.y, r: 3, fill: 'var(--accent)' }));
  };
  paint(pts); let rec = null, now = null, timer = null;
  const pad = h('div', { title: 'Drag over the pad to draw a new motion', style: 'width:min(100%,280px);aspect-ratio:1;border:1px solid var(--line-strong);border-radius:var(--radius-m);background:var(--raised);touch-action:none;cursor:crosshair' }, pic);
  const place = (e) => { const r = pad.getBoundingClientRect(), c = (v) => Math.max(0, Math.min(127, Math.round(v * 127))); now = { x: c((e.clientX - r.left) / r.width), y: c(1 - (e.clientY - r.top) / r.height), touch: true }; };
  const end = () => { if (!rec) return; clearInterval(timer); const l = rec; rec = null; if (l.length > 1) changeMotion(g, data, l); else paint(pts); };
  pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture?.(e.pointerId); place(e); rec = [now]; const t0 = performance.now(); timer = setInterval(() => { while (rec && rec.length < MOTION.points && rec.length * MOTION.ms <= performance.now() - t0) rec.push(now); if (!rec) return; paint(rec); if (rec.length >= MOTION.points || !pad.isConnected) end(); }, MOTION.ms); });
  pad.addEventListener('pointermove', (e) => { if (rec) place(e); }); for (const n of ['pointerup', 'pointercancel']) pad.addEventListener(n, end);
  return pad;
};

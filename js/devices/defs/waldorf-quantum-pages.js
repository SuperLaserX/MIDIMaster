// Pages of the Quantum and Iridium editors beside the patch: the sample maps it carries, and what goes live over MIDI.

import { h, clear, toast, pickFiles, downloadBlob, safeFileName, formDialog } from '../../core/ui/dom.js';
import { formatParam } from '../../core/model/memmap.js';
import * as F from './waldorf-quantum-file.js';
import { parseMap, writeMap, newZone, MOST_ZONES } from './waldorf-quantum-wavetable.js';
import { ownMapping, readMapping, writeMapping, sessionControls } from './waldorf-quantum-live.js';
import { makeParams } from './waldorf-quantum-params.js';

const pick = (options, value, onchange, title = '') => { const s = h('select', { title, onchange: () => onchange(Number(s.value)) }, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))); return s; };
const field = (value, onchange, more = {}) => { const e = h('input', { type: 'text', value, ...more, onchange: () => onchange(e) }); return e; };
const NOTES = F.byKey.get('Osc1MinNote').list.map((name, i) => [i, name]); // as the unit names them: 60 is C3
const LOOPS = [[0, 'Off'], [1, 'On'], [2, 'PingPong']];
const WAYS = [[0, 'Forward'], [1, 'Backward']];

/** The oscillators whose maps can be seen: [[id, label]], id = layer * 3 + oscillator. */
const places = (d) => (F.twoLayers(d) ? [0, 1, 2, 3, 4, 5] : [0, 1, 2]).map((i) => [i, `${i > 2 ? 'Layer 2, oscillator' : 'Oscillator'} ${(i % 3) + 1}`]);

export function samplesPage(root, g) {
  let at = 0;
  const data = () => (g.objectData.patch ||= F.initPatch('quantum'));
  const layer = () => Math.floor(at / 3);
  const zones = () => { const b = F.getResource(data(), layer(), 'map', at % 3); return b ? parseMap(b) : []; };
  const keep = (list) => { g.setObjectData('patch', F.withResource(data(), layer(), 'map', at % 3, list.length ? writeMap(list) : null)); draw(); };
  const change = (i, key, v) => { const list = zones(); list[i] = { ...list[i], columns: undefined, [key]: v }; keep(list); };
  const number = (z, i, key, lo, hi, digits, scale = 1) => field((z[key] * scale).toFixed(digits), (e) => { const v = Number(e.value.replace(',', '.')); if (!Number.isFinite(v)) { e.value = (z[key] * scale).toFixed(digits); return; } change(i, key, Math.max(lo, Math.min(hi, v / scale))); }, { size: 6 });
  function draw() {
    const d = data();
    if (!places(d).some(([i]) => i === at)) at = 0;
    const list = zones();
    const type = F.nameAt(d, layer(), `Osc${(at % 3) + 1}Type`);
    const plays = ['Particle', 'Resonator'].includes(type);
    clear(root).append(
      h('div.row.obj-head', h('h1', 'Sample maps'), h('label.row.target', h('span.muted', 'Map of'), pick(places(d), at, (v) => { at = v; draw(); })),
        h('div.obj-actions',
          h('button.btn', { onclick: open }, 'Open .map...'),
          h('button.btn', { onclick: save, disabled: !list.length }, 'Save .map'),
          h('button.btn', { onclick: add, disabled: list.length >= MOST_ZONES }, 'Add zone...'),
          h('button.btn', { onclick: () => keep([]), disabled: !list.length }, 'Remove map'))),
      h('p.muted', `The map names samples by their place on the unit; the .qpat holds no audio. ${plays ? '' : `This oscillator is of type ${type}: only Particle and Resonator play a map, and only then it is saved with the patch.`}`),
      list.length ? h('div.table-wrap', h('table.list', h('thead', h('tr', ['Sample', 'Root', 'Lowest key', 'Highest key', 'Velocity', 'Gain dB', 'Pan %', 'Start %', 'End %', 'Loop', 'Loop start %', 'Loop end %', 'Crossfade %', 'Direction', 'Pitch follows keys', ''].map((x) => h('th', x)))),
        h('tbody', list.map((z, i) => h('tr',
          h('td', field(z.path, (e) => change(i, 'path', e.value), { size: 34, title: z.path })),
          h('td', number(z, i, 'root', 0, 127, 2)),
          h('td', pick(NOTES, z.low, (v) => change(i, 'low', v))), h('td', pick(NOTES, z.high, (v) => change(i, 'high', v))),
          h('td', h('div.row', number(z, i, 'lowVel', 0, 127, 0), number(z, i, 'highVel', 0, 127, 0))),
          h('td', field(z.gain > 0 ? (20 * Math.log10(z.gain)).toFixed(1) : '-inf', (e) => { const v = Number(e.value); change(i, 'gain', Number.isFinite(v) ? 10 ** (Math.min(24, v) / 20) : 0); }, { size: 5 })),
          h('td', field(((z.pan - 0.5) * 200).toFixed(0), (e) => { const v = Number(e.value); if (Number.isFinite(v)) change(i, 'pan', Math.max(0, Math.min(1, v / 200 + 0.5))); }, { size: 5, title: '-100 is left, 100 right' })),
          h('td', number(z, i, 'start', 0, 1, 2, 100)), h('td', number(z, i, 'end', 0, 1, 2, 100)),
          h('td', pick(LOOPS, z.loop, (v) => change(i, 'loop', v))), h('td', number(z, i, 'loopStart', 0, 1, 2, 100)), h('td', number(z, i, 'loopEnd', 0, 1, 2, 100)), h('td', number(z, i, 'crossfade', 0, 1, 2, 100)),
          h('td', pick(WAYS, z.direction, (v) => change(i, 'direction', v))),
          h('td', h('input', { type: 'checkbox', checked: !!z.track, onchange: (ev) => change(i, 'track', ev.target.checked ? 1 : 0) })),
          h('td', h('button.btn.small', { onclick: () => keep(zones().filter((_, k) => k !== i)) }, 'Remove'))))))) : h('p.muted', 'No map here.'));
  }
  async function open() {
    const files = await pickFiles('.map', false);
    if (!files?.length) return;
    try { keep(parseMap(new Uint8Array(await files[0].arrayBuffer())).slice(0, MOST_ZONES)); } catch (err) { toast(err.message, 'warn', 6000); }
  }
  const save = () => downloadBlob(writeMap(zones(), true), `${safeFileName(F.headText(data(), F.NAME).trim() || 'sample map')} osc ${(at % 3) + 1}.map`);
  async function add() {
    const r = await formDialog('Add a zone', [{ key: 'path', label: 'Sample', value: 'samples/' }], 'Add', 'The path and name of a sample as the unit has it.');
    if (r?.path) keep([...zones(), newZone(r.path)]);
  }
  draw();
  const off = g.on?.('object', (key) => { if (key === 'patch') draw(); });
  return { destroy: () => off?.() };
}

// ------------------------------------------------------------------ live
export const livePage = (live, model) => (root, g) => {
  const params = new Map(makeParams(model).filter((p) => p.layer === 0 && !p.key.includes('.IRPad')).map((p) => [p.src, p]));
  const st = () => live.stateOf(g.ctx.data);
  const data = () => (g.objectData.patch ||= F.initPatch(model));
  let busy = false;
  async function run(what, fn) {
    if (busy) return;
    busy = true;
    try { await fn(); } catch (err) { g.error ? g.error(err, what) : toast(err.message, 'warn', 6000); } finally { busy = false; draw(); }
  }
  const read = () => run('Reading the patch in use', async () => { await live.readControls(g); });
  function table() {
    const values = st().values;
    if (!values) return h('p.muted', 'Nothing read yet.');
    const keys = sessionControls(data());
    const there = Uint8Array.from(data());
    live.applyControls(there, values);
    const unit = sessionControls(there); // the engine controls follow the oscillator types of the unit
    return h('div.table-wrap', h('table.list', h('thead', h('tr', ['Setting', 'On the unit', 'On the Patch page', 'CC'].map((x) => h('th', x)))),
      h('tbody', values.map((x) => {
        const key = unit.get(x.cc);
        const p = keys.get(x.cc) === key ? params.get(key) : null;
        const osc = /^(?:V4)?Osc(\d)/.exec(key || '');
        const v = p ? { ...p, ...p.dynamic?.(data(), g.ctx) } : null;
        return h('tr', h('td', osc && !/^osc/i.test(x.name) ? `OSC ${osc[1]} ${x.name}` : x.name), h('td', x.text || String(x.value)), h('td.muted', v ? formatParam(v, v.get(data())) : ''), h('td.muted', String(x.cc)));
      }))));
  }
  function mappingCard() {
    const s = st();
    const own = async () => { downloadBlob(new TextEncoder().encode(writeMapping(ownMapping(), model)), 'MIDIMaster.mimap'); s.mapping = ownMapping(); s.mappingName = 'MIDIMaster.mimap'; draw(); g.emit('badge', 'patch'); };
    const open = async () => {
      const files = await pickFiles('.mimap', false);
      if (!files?.length) return;
      try { s.mapping = readMapping(await files[0].text(), model); s.mappingName = files[0].name; } catch (err) { toast(err.message, 'warn', 6000); }
      draw(); g.emit('badge', 'patch');
    };
    return h('div.card', h('div.card-head', h('h2', 'More controls: a mapping file')),
      h('p.muted', `A mapping gives a controller to each of ${ownMapping().size} settings. Save the file, load it on the unit (GLOBAL > MIDI > Load Mapping File), and those settings go live too. It replaces the unit's own mapping.`),
      h('div.row', h('button.btn', { onclick: own }, 'Save a mapping file'), h('button.btn', { onclick: open, title: 'The mapping saved on the unit: its controllers are used here' }, 'Use the unit\'s mapping...'),
        s.mapping ? h('button.btn', { onclick: () => { s.mapping = null; draw(); g.emit('badge', 'patch'); } }, 'Stop using it') : null),
      s.mapping ? h('p', `In use: ${s.mappingName}, ${s.mapping.size} controllers.`) : null);
  }
  function draw() {
    clear(root).append(
      h('div.row.obj-head', h('h1', 'Live'), h('div.obj-actions',
        h('button.btn.primary', { onclick: read, disabled: !g.connected }, 'Read the patch in use'),
        h('button.btn', { disabled: !st().values, title: 'The values of the table into the Patch page; every other setting stays as it is there', onclick: () => { const d = Uint8Array.from(data()); const n = live.applyControls(d, st().values); g.setObjectData('patch', d); toast(`${n} settings are in the Patch page.`, 'good'); draw(); } }, 'Use these values'))),
      h('p.muted', '40 main settings of the layer selected on the unit can be read and changed over MIDI. A mapping file adds more; the rest travels only in the .qpat file.'),
      h('div.card', h('div.card-head', h('h2', 'The patch in use')), table()), mappingCard());
  }
  draw();
  return { destroy: () => {} };
};

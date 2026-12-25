// MIDI channels: a multitimbral object (performance, multi, MULTI combination) on one page,
// a row per part with the patch it plays and the MIDI channel it receives on, and a list
// of who plays on each channel. It edits the same data as the object's own page, and each
// change is sent the same way.
//
// Definition (obj.multi):
//   page: 'MIDI channels'                page label; false: no page of its own (the parts drive the groove Mixer
//                                        only: a drum machine's instruments on one channel, the TR-8S)
//   label: 'Parts'                       what the parts are called
//   count: n | (data, ctx) -> n
//   section(i) -> key                    the obj.sections key holding part i's parameters
//   partLabel(i) -> 'Part 1'
//   columns: [{label, params: [param label...], role?: 'channel' | 'on' | 'patch'}]
//                                        parameters are found by label within the part's section
//   on?(i, data, ctx) -> bool            whether part i plays (default: the 'on' column, else true)
//   mode?: {param, value, note, button}  a parameter (section 'common') that must hold `value` for
//                                        the part channels to apply, e.g. combination type MULTI
//   channels?: [[value, label]]          channel values for "Channels in order" (default 0-15)
//   note?: string | (ctx) -> string
//   tab: key                             (opt-in) the table is a tab of the object's own page instead of a page of its
//                                        own: obj.sections holds a section of that key (first, so the page opens on
//                                        it); a part's name opens its section (row 78, the user on the microX: "Maybe
//                                        remove the Multi channels screen for the microX and make its Multi screen more
//                                        like the Multi channels screen, just with the added functionality")
//   A column {label, role: 'name'} shows the part's name: the nameField entry with `part` i (generic/namefield.js).
//
// Drum parts (optional): parts that play a drum kit / rhythm set instead of a patch get one list of
// kits in the 'patch' column, and "By channel" names the kit.
//   drumPart(i, data, ctx) -> bool       part i is a drum part (the JV-2080's part 10, a GS "use for rhythm
//                                        part" setting, an XG part mode...)
//   drumKits(ctx, i, data) -> [{label, values: {<param label>: raw value}, group?}]
//                                        the kits part i can play; each sets these parameters of the part's
//                                        section (usually the 'patch' column's: group type, group ID, number).
//                                        `group` sorts them into the list's groups (a bank, a board...)
//   drumLabel?: 'Rhythm set'             what a kit is called (default 'Drum kit')
//   setDrumKit?(i, kit, data, ctx) -> messages
//                                        write the kit into data and return what to send (one message for
//                                        the whole kit); without it each parameter goes the normal way

import { beforeWrite } from '../beforewrite.js';
import { h, clear, toast, badge } from '../../../core/ui/dom.js';
import { plainIcons } from '../../../core/ui/inline-icons.js';
import { readParam, writeShown, paramRange, formatParam } from '../../../core/model/memmap.js';
import { sendOut, loadObject, canFetch } from '../objects.js';
import { lazySelect } from './lazyselect.js';
import { nameInput } from '../namefield.js';

/**
 * The parts table and the channel list of a multitimbral object (obj.multi), for its MIDI channels page or a tab of
 * its own page (multi.tab). render(): draws the page again after a change; openPart(i): shows part i's section (a tab).
 * Returns { panel() -> [Element], channelsInOrder(), fetchable }.
 */
export function multiParts(g, obj, { render, openPart = null }) {
  const m = obj.multi;
  const data = () => g.objectData[obj.key] || (g.objectData[obj.key] = obj.init());
  const count = () => (typeof m.count === 'function' ? m.count(data(), g.ctx) : m.count);
  const view = (p) => (p.dynamic ? { ...p, ...p.dynamic(data(), g.ctx) } : p);
  const find = (section, label) => obj.params.find((p) => p.section === section && p.label === label) || null;
  const partParams = (i, col) => (col.params || []).map((l) => find(m.section(i), l)).filter(Boolean);
  const names = [].concat(obj.nameField || []);

  function change(p, v) {
    const d = data();
    if (!writeShown(d, p, v, g.ctx)) return;
    const value = readParam(d, p);
    const out = p.send ? p.send(value, g.ctx, d) : obj.sendParam?.(p, value, d, g.ctx);
    if (out) sendOut(g, out, `${obj.key}:${p.sendKey || p.key}`);
    render();
  }

  /** The text a parameter shows for its current value. */
  function shown(p0) {
    const p = view(p0);
    const v = readParam(data(), p);
    return p.options ? (p.options.find(([x]) => x === v)?.[1] ?? String(v)) : formatParam(p, v);
  }

  /** A compact control for a table cell. */
  function cell(p0) {
    const p = view(p0);
    const value = readParam(data(), p);
    if (p.options) {
      // a long list (a part's programs) holds its choice only until it is used: the table is drawn at once (row 78)
      const sel = lazySelect(p.options, () => readParam(data(), view(p0)), { title: plainIcons(p.help) || p.label, disabled: p.readOnly, onchange: () => change(p0, Number(sel.value)) });
      return sel;
    }
    const { min, max } = paramRange(p);
    const text = p.format ? String(formatParam(p, value)) : '';
    const out = h('span.small.muted', text === String(value) ? '' : text); // not the number twice
    const inp = h('input', {
      type: 'number', min, max, value, title: `${p.label}: ${min}-${max}`, disabled: p.readOnly,
      onchange: () => change(p0, Math.max(min, Math.min(max, Math.round(Number(inp.value) || 0)))),
    });
    return h('span.row.multi-num', inp, out);
  }

  const roleCol = (role) => m.columns.find((c) => c.role === role);

  // ------------------------------------------------------------ drum parts
  const drumLabel = m.drumLabel || 'Drum kit';
  const isDrum = (i) => { try { return !!(m.drumKits && m.drumPart?.(i, data(), g.ctx)); } catch { return false; } };
  const kitsOf = (i) => { try { return m.drumKits(g.ctx, i, data()) || []; } catch { return []; } };
  /** The kit part i plays now (all its values match), or null. */
  function currentKit(i, kits = kitsOf(i)) {
    return kits.find((k) => Object.entries(k.values || {}).every(([label, v]) => {
      const p = find(m.section(i), label);
      return p && readParam(data(), view(p)) === v;
    })) || null;
  }

  function setKit(i, kit) {
    const d = data();
    if (m.setDrumKit) {
      const out = m.setDrumKit(i, kit, d, g.ctx);
      if (out) sendOut(g, out, `${obj.key}:drum${i}`);
    } else {
      for (const [label, v] of Object.entries(kit.values || {})) {
        const p = find(m.section(i), label);
        if (!p || !writeShown(d, p, v, g.ctx)) continue;
        const value = readParam(d, view(p));
        const out = p.send ? p.send(value, g.ctx, d) : obj.sendParam?.(p, value, d, g.ctx);
        if (out) sendOut(g, out, `${obj.key}:${p.sendKey || p.key}`);
      }
    }
    render();
  }

  /** One list of the kits a drum part can play, grouped. */
  function kitCell(i) {
    const kits = kitsOf(i);
    const cur = currentKit(i, kits);
    const groups = [...new Set(kits.map((k) => k.group || ''))];
    const opt = (k) => h('option', { value: String(kits.indexOf(k)), selected: k === cur }, k.label);
    const sel = h('select.drum-kit', { title: `${drumLabel} this part plays`, onchange: () => { const k = kits[Number(sel.value)]; if (k) setKit(i, k); } },
      cur ? null : h('option', { value: '', selected: true }, `(${patchText(i) || 'not in the list'})`),
      groups.length > 1 ? groups.map((gr) => h('optgroup', { label: gr || 'Other' }, kits.filter((k) => (k.group || '') === gr).map(opt))) : kits.map(opt));
    return sel;
  }
  /** What the 'patch' column's parameters show for part i. */
  const patchText = (i) => { const col = roleCol('patch'); return col ? partParams(i, col).map(shown).join(' ') : ''; };

  function isOn(i) {
    if (m.on) return m.on(i, data(), g.ctx);
    const col = roleCol('on');
    const p = col && partParams(i, col)[0];
    return p ? readParam(data(), view(p)) !== 0 : true;
  }

  function modeParam() {
    return m.mode ? find('common', m.mode.param) || obj.params.find((p) => p.label === m.mode.param) : null;
  }

  /** Part i's name box (a column of role 'name': the nameField entry of that part). */
  function nameCell(i) {
    const f = names.find((x) => x.part === i);
    if (!f) return null;
    const value = f.get(data());
    return nameInput(f, value, (text) => {
      const before = data();
      const d = f.set(Uint8Array.from(before), text);
      g.setObjectData(obj.key, d, { edit: true, key: `name${names.indexOf(f)}`, sent: !obj.notLive && !!f.send && !!g.connected }); // (a change, not a load)
      const out = obj.notLive ? null : f.send?.(d, g.ctx, before);
      if (out) sendOut(g, out, `${obj.key}:name${names.indexOf(f)}`);
    }, { label: `${m.partLabel ? m.partLabel(i) : `Part ${i + 1}`} name` });
  }

  function channelsInOrder() {
    const col = roleCol('channel');
    if (!col) return;
    const values = (m.channels || Array.from({ length: 16 }, (_, i) => [i])).map(([v]) => v);
    let n = 0;
    for (let i = 0; i < count() && i < values.length; i++) {
      const p = partParams(i, col)[0];
      if (!p) continue;
      const d = data();
      if (!writeShown(d, p, values[i], g.ctx)) continue;
      const out = p.send ? p.send(readParam(d, p), g.ctx, d) : obj.sendParam?.(p, readParam(d, p), d, g.ctx);
      if (out) sendOut(g, out, `${obj.key}:${p.sendKey || p.key}`);
      n++;
    }
    render();
    toast(`${m.label || 'Parts'} 1-${n} now receive on channels 1-${n}`, 'good', 2000);
  }

  /** The mode notice, the note, the parts table (with Channels in order) and the channel list. */
  function panel() {
    const note = typeof m.note === 'function' ? m.note(g.ctx) : m.note;
    const mp = modeParam();
    const modeOk = !mp || readParam(data(), view(mp)) === m.mode.value;
    return [
      !modeOk ? h('div.notice.warn.row', h('span.grow', m.mode.note),
        h('button.btn.small', { onclick: () => change(mp, m.mode.value) }, m.mode.button || `Set ${mp.label} to ${view(mp).options?.find(([v]) => v === m.mode.value)?.[1] ?? m.mode.value}`)) : null,
      note ? h('p.small.muted', note) : null,
      h('div.grid.cols-3', h('div.card.wide',
        h('div.card-head', h('h2', m.label || 'Parts'),
          roleCol('channel') ? h('button.btn.small', { onclick: channelsInOrder, title: `${m.partLabel ? m.partLabel(0) : 'Part 1'} on channel 1, ${m.partLabel ? m.partLabel(1) : 'part 2'} on channel 2, and so on` }, 'Channels in order') : null),
        partsTable()), channelMap()),
    ];
  }

  function partsTable() {
    const rows = [];
    let drums = false;
    for (let i = 0; i < count(); i++) {
      const on = isOn(i);
      const drum = isDrum(i);
      drums ||= drum;
      const label = m.partLabel ? m.partLabel(i) : `Part ${i + 1}`;
      rows.push(h('tr' + (on ? '' : '.off') + (drum ? '.drum-part' : ''),
        h('td.mono', openPart ? h('button.btn.small.part-open', { type: 'button', title: `All of ${label}'s settings`, onclick: () => openPart(i) }, label) : label,
          drum ? h('span', ' ', badge(drumLabel.toLowerCase(), 'ram', { title: `This part plays a ${drumLabel.toLowerCase()}` })) : null),
        m.columns.map((col) => h('td', h('div.row.multi-cell', col.role === 'name' ? nameCell(i) : drum && col.role === 'patch' ? kitCell(i) : partParams(i, col).map(cell))))));
    }
    return h('div.table-wrap', h('table.list.multi-table',
      h('thead', h('tr', h('th', ''), m.columns.map((c) => h('th', c.role === 'patch' && drums ? `${c.label} / ${drumLabel.toLowerCase()}` : c.label)))),
      h('tbody', rows)));
  }

  /** Who plays on each MIDI channel. */
  function channelMap() {
    const col = roleCol('channel');
    if (!col) return null;
    const patchCol = roleCol('patch');
    const byChannel = new Map();
    for (let i = 0; i < count(); i++) {
      if (!isOn(i)) continue;
      const p = partParams(i, col)[0];
      if (!p) continue;
      const ch = shown(p);
      const kit = isDrum(i) ? currentKit(i) : null;
      const patch = kit ? `${kit.label} (${drumLabel.toLowerCase()})` : patchCol ? partParams(i, patchCol).map(shown).join(' ') : '';
      if (!byChannel.has(ch)) byChannel.set(ch, []);
      byChannel.get(ch).push(`${m.partLabel ? m.partLabel(i) : `Part ${i + 1}`}${patch ? `: ${patch}` : ''}`);
    }
    const order = view(partParams(0, col)[0] || {}).options?.map(([, l]) => l) || [...byChannel.keys()].sort();
    const keys = [...new Set([...order.filter((k) => byChannel.has(k)), ...byChannel.keys()])];
    return h('div.card', h('div.card-head', h('h2', 'By channel')),
      keys.length ? h('table.list', h('tbody', keys.map((k) => h('tr', h('td.mono', k), h('td.small', byChannel.get(k).map((t) => h('div', t)))))))
        : h('p.small.muted', `No ${(m.label || 'parts').toLowerCase()} are playing.`));
  }

  return { panel, channelsInOrder };
}

/** The MIDI channels page of a multitimbral object (obj.multi without `tab`). */
export function multiView(root, g, _params = {}, obj) {
  const data = () => g.objectData[obj.key] || (g.objectData[obj.key] = obj.init());
  const loaded = () => !!g.loadedKeys?.has(obj.key);
  const m = obj.multi;
  const parts = multiParts(g, obj, { render: () => render() });
  const offs = [
    g.on('object', (key) => { if (key === obj.key) render(); }),
    g.on('names', () => render()),
    g.on('refresh', () => render()),
  ];

  async function fetchObject() {
    try {
      g.setBusy(1, `Reading ${obj.label}`);
      g.loading.add(obj.key);
      await loadObject(g, obj);
      toast(`${obj.label} received`, 'good', 1500);
    } catch (err) { g.error(err, `Read ${obj.label}`); } finally { g.loading.delete(obj.key); g.setBusy(0); }
  }

  function render() {
    clear(root);
    const name = obj.name?.(data());
    root.append(
      h('div.row.obj-head',
        h('h1.grow', m.page || 'MIDI channels', name ? h('span.muted', `  ${obj.label}: ${name}`) : null),
        canFetch(obj) ? h('button.btn.primary', { onclick: fetchObject, title: `Read the ${obj.label.toLowerCase()} from the ${g.entry.model}` }, 'Get from device') : null,
        obj.sendAll ? h('button.btn', { onclick: async () => { const out = obj.sendAll.build(data(), g.ctx); if (g.def?.beforeWrite && !(await beforeWrite(g, obj, out[0]?.length ? out : [out]))) return; sendOut(g, out); } }, obj.sendAll.label) : null,
        h('button.btn', { onclick: () => g.nav(obj.key), title: `All of the ${obj.label.toLowerCase()} settings` }, `Open ${obj.page || obj.label}`)),
      !loaded() && canFetch(obj)
        ? h('div.notice', g.loading.has(obj.key) ? `Reading the ${obj.label.toLowerCase()} from the ${g.entry.model}...`
          : `Default values shown. Click Get from device to read the ${obj.label.toLowerCase()} from the ${g.entry.model}.`)
        : null,
      ...parts.panel());
  }

  render();
  if (!loaded() && canFetch(obj) && obj.fetchOnOpen !== false && g.connected && !g.loading.has(obj.key) && !g.loadingStandard) fetchObject();
  return { destroy() { for (const off of offs) off?.(); } };
}

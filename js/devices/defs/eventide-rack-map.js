// The MIDI map of the Eventide H7600 and H8000: which program a MIDI program change loads. Twenty groups of 128 numbers: the factory's, which
// cannot be changed, nine in the unit, ten on its card. Object 40050210 holds one place at a time; the places are read and set one by one:
//   40050132 group   40050212 program change number   40050211 the program there, as a place in the list of all programs (0: empty)
//   10010015 the group in use: "none", "Factory" and each group that holds a program
// Checked with the unit's own program in an emulator (tools/eventide/h7600, docs/devices/eventide-h7600.md).
import { h, clear } from '../../core/ui/dom.js';
import { treeOf } from './eventide-rack-text.js';

export const GROUPS = 20, PLACES = 128;
const HEAD = 2 + 2 * PLACES, GROUP = '40050132', PLACE = '40050212', PROGRAM = '40050211', USED = '10010015';
/** A name without the signs for its sorts that the unit puts after it, from a byte below 32 on (inputs and outputs, effects, sources); a group has three letters (the second: U unit, C card). */
export const plainName = (t) => String(t).replace(/ \(MIDI map\)$/, '').replace(/[\x01-\x1f\x7f][^]*$/, '').replace(/^(Group\d+) [A-Z]{3}$/, '$1').trim();
const labelOf = (t, i) => (i ? `${plainName(t) || `Group${i + 1}`}${/^Group\d+ .C.$/.test(String(t).replace(/ \(MIDI map\)$/, '')) ? ' (card)' : ''}` : 'Factory');
const DEFAULT_GROUPS = Array.from({ length: GROUPS }, (_, i) => (i ? `Group${i + 1}${i > 9 ? ' (card)' : ''}` : 'Factory'));

// data: the group, a spare byte, 128 program numbers (0: empty), then as text the names: { used, groups, list: [[number, name]…] }
const at = (d, i) => d[2 + 2 * i] | (d[3 + 2 * i] << 8), put = (d, i, v) => { d[2 + 2 * i] = v & 255; d[3 + 2 * i] = v >> 8; };
export const placesOf = (d) => Array.from({ length: PLACES }, (_, i) => at(d, i));
const kept = new WeakMap();
const textIn = (d) => { let s = ''; for (let i = HEAD; i < d.length; i += 4096) s += String.fromCharCode(...d.subarray(i, i + 4096)); return s; };
const cache = new Map();
/** The names in the data, with the choices of a place. */
export function namesOf(d) {
  let x = kept.get(d); if (x && x.n === d.length) return x.v; const t = textIn(d); let v = cache.get(t);
  if (!v) { const j = JSON.parse(t || '{}'), list = j.list ?? []; v = { used: j.used ?? '', groups: j.groups ?? DEFAULT_GROUPS, list, known: new Set(list.map(([n]) => n)), options: [[0, 'Empty'], ...list.map(([n, name]) => [n, `${n} ${name}`])] }; if (cache.size > 8) cache.delete(cache.keys().next().value); cache.set(t, v); }
  kept.set(d, { n: d.length, v }); return v;
}
export function mapData(group, places, { used = '', groups = DEFAULT_GROUPS, list = [] } = {}) {
  const t = JSON.stringify({ used, groups, list }).replace(/[^ -~]/g, '?'), d = new Uint8Array(HEAD + t.length); d[0] = group; places.forEach((v, i) => put(d, i, v)); for (let i = 0; i < t.length; i++) d[HEAD + i] = t.charCodeAt(i); return d;
}
/** "40050211 9 '213 BackwardGarden3 E22 ERRDES' " -> { index: 9, program: 213, name }; an empty place ("<empty>", or "<none>" once it was written): program 0. */
export function programAt(text) { const m = /^\s*40050211 ([0-9a-f]+) ['"]?(?:<(?:empty|none)>|(\d+) ([^]*?))['"]?\s*$/.exec(text ?? ''); return m ? { index: parseInt(m[1], 16), program: Number(m[2] ?? 0), name: plainName(m[3] ?? '') } : null; }
const setOf = (text, key) => { const n = treeOf(text ?? '').find((x) => x.key === key && x.type === 'SET'); return n ? { now: parseInt(n.v[0].t, 16), text: n.v[1]?.t ?? '', names: n.v.slice(3).map((w) => w.t) } : null; };

/** io: { N, msg(ctx, code, text), textOf, code(b, c), get(api, code, text, ok, ms), stateOf(g), stateIn(ctx) }. */
export function mapObject({ N, msg, textOf, code, get, stateOf, stateIn }) {
  const set = (ctx, k, v) => msg(ctx, 0x2d, `${k} ${v}`), says = (k) => (b) => code(b, 0x2e) && textOf(b)?.trim().startsWith(k), missing = (what) => new Error(`The ${N} did not send ${what}.`);
  /** The place of a program in the list as the unit has it now: from the last reading, never from a file. */
  const indexOf = (ctx, n) => { if (!n) return 0; const i = stateIn(ctx).programs?.findIndex(([x]) => x === n) ?? -1; return i < 0 ? null : i + 1; };
  const object = async (api, key) => { const b = await get(api, 0x31, key, (r) => code(r, 0x32) && textOf(r)?.includes(` ${key} `), 60000), s = setOf(textOf(b ?? []), key); if (!s) throw missing('its MIDI map. The Orville has none'); return s; };
  async function readLists(api) {
    const s = stateOf(api.g), g = await object(api, GROUP), l = await object(api, PROGRAM), u = await object(api, USED);
    s.programs = l.names.slice(1).map((t) => { const m = /^(\d+) ([^]*)$/.exec(t.trim()); return m ? [Number(m[1]), plainName(m[2])] : [-1, '']; });
    s.groups = Array.from({ length: GROUPS }, (_, i) => labelOf(g.names[i] ?? '', i)); s.used = u.now === 0 ? 'none' : u.now === 1 ? 'Factory' : labelOf(u.text, 1); return g.now;
  }
  /** The 128 places of a group. The unit has one pointer for all: a change made on the page meanwhile moves it, and the group is read again. */
  async function readPlaces(api, group, what = 'Reading') {
    const s = stateOf(api.g); for (let n = 0; n < 3; n++) { const from = s.changes ?? 0, l = await readOnce(api, group, what); if ((s.changes ?? 0) === from) return l; }
    throw new Error('The MIDI map was changed while it was read. Click Get from device again, and change it after that.');
  }
  async function readOnce(api, group, what) {
    const out = []; await get(api, 0x2d, `${GROUP} ${group ? 0 : 1}`, says(`${GROUP} ${group ? 0 : 1} `)); const b = await get(api, 0x2d, `${GROUP} ${group}`, says(`${GROUP} ${group.toString(16)} `)); // from another group: what is on a card that is not there is lost here
    if (!b) throw missing('the group');
    try {
      for (let i = 0; i < PLACES; i++) {
        if (i % 16 === 0) api.g.setBusy?.(1, `${what} the MIDI map ${i}/${PLACES}`);
        await api.g.client.send(set(api.ctx, PLACE, i)); const x = programAt(textOf((await get(api, 0x2d, PROGRAM, says(PROGRAM))) ?? [])); if (!x) throw missing(`place ${i} of the MIDI map`); out.push(x);
      }
    } finally { api.g.setBusy?.(0); }
    return out;
  }
  async function readGroup(api, group = null) {
    let shown = null; const s = stateOf(api.g); if (!s.programs || group === null) shown = await readLists(api); const n = group ?? (api.g.objectData?.map ? api.g.objectData.map[0] : shown);
    const l = await readPlaces(api, n), right = l.every((x) => !x.program || s.programs[x.index - 1]?.[0] === x.program); if (!right) await readLists(api); // a program was stored or removed since
    const d = mapData(n, l.map((x) => x.program), { used: s.used, groups: s.groups, list: s.programs }); (s.first ??= new Map()).has(n) || s.first.set(n, placesOf(d)); return d;
  }
  /** The messages for places of a group (each first emptied: from another program the H8000 can land one beside the place asked for), or null when one of the programs is not in the unit. */
  const writes = (ctx, group, l) => { const s = stateIn(ctx); s.changes = (s.changes ?? 0) + 1; const out = [set(ctx, GROUP, group)]; for (const [i, n] of l) { const at = indexOf(ctx, n); if (at === null) return null; out.push(set(ctx, PLACE, i), set(ctx, PROGRAM, 0), ...(at ? [set(ctx, PROGRAM, at)] : [])); } return out; };
  const whole = (ctx, group, d) => (group ? writes(ctx, group, placesOf(d).map((n, i) => [i, n])) ?? [] : []);
  const same = (d, l) => placesOf(d).every((n, i) => n === l[i].program);

  async function putBack(api) {
    const d = api.data, n = d[0], first = stateOf(api.g).first?.get(n); if (!n || !first) { api.toast(n ? 'Read this group first.' : 'The factory group cannot be changed.', 'info', 4000); return false; }
    if (!(await api.confirm('Put back', `This writes ${namesOf(d).groups[n]} into the ${N} as it was when it was first read here.`, 'Put back'))) return false;
    const old = mapData(n, first, namesOf(d)), l = whole(api.ctx, n, old); if (!l.length) throw new Error(`A program of this group is no longer in the ${N}. Nothing was sent.`);
    for (const b of l) await api.g.client.send(b);
    if (!same(old, await readPlaces(api, n, 'Checking'))) throw new Error(`The ${N} did not keep the group.`);
    api.setData(old); api.refresh?.(); api.toast(`${namesOf(d).groups[n]} is as it was.`, 'good', 4000); return true;
  }
  async function use(api) {
    const u = await object(api, USED), d = api.data, now = namesOf(d), names = u.names.map((t, i) => (i === 0 ? 'none: the number itself' : i === 1 ? 'Factory' : labelOf(t, 1)));
    const f = await api.form('Group for program changes', [{ key: 'v', label: 'Program changes use', type: 'select', value: String(u.now), options: names.map((label, i) => ({ value: String(i), label })) }], 'Use'); if (!f) return false;
    const b = await get(api, 0x2d, `${USED} ${f.v}`, says(USED)), at = Number(f.v), got = parseInt(textOf(b ?? [])?.trim().split(/\s+/)[1] ?? '', 16); if (got !== at) throw new Error(`The ${N} did not take the group.`);
    const used = at === 0 ? 'none' : at === 1 ? 'Factory' : names[at]; stateOf(api.g).used = used; api.setData(mapData(d[0], placesOf(d), { ...now, used })); api.refresh?.(); api.toast(`Program changes use: ${names[at]}.`, 'good', 4000); return true;
  }

  const params = Array.from({ length: PLACES }, (_, i) => ({
    key: `p${i}`, label: `Program change ${i}`, group: 'MIDI map', offset: 2 + 2 * i, size: 2, min: 0, max: 9999, generator: false, control: 'list',
    get: (d) => at(d, i), set: (d, v) => put(d, i, v),
    dynamic: (d) => { const n = namesOf(d), v = at(d, i); return { readOnly: d[0] === 0, options: v && !n.known.has(v) ? [...n.options, [v, `${v} (not in the ${N})`]] : n.options, help: d[0] === 0 ? 'The factory group cannot be changed.' : '' }; },
  }));
  const panel = (e) => {
    const s = (e.st.map ??= { from: 0 }), range = (k) => `${k}-${k + 15}`;
    return {
      render(body, bar) {
        const d = e.data(), n = namesOf(d), el = h('wa-tab-group.section-tabs', { active: range(s.from), 'aria-label': 'Program change numbers' }, Array.from({ length: 8 }, (_, k) => h('wa-tab', { panel: range(16 * k) }, range(16 * k))));
        el.addEventListener?.('wa-tab-show', (ev) => { if (ev.target === el && ev.detail?.name && ev.detail.name !== range(s.from)) { s.from = Number(ev.detail.name.split('-')[0]); e.render(); } });
        clear(bar).append(el);
        body.append(h('div.row.editor-split', h('div.col.grow', h('p.muted.small', `${n.used ? `The ${N} uses: ${n.used === 'none' ? 'none (the program change is the program number)' : n.used}. ` : ''}${n.list.length ? '' : 'Click Get from device to read the programs of the unit.'}`),
          h('div.card', h('div.card-head.row', h('h2.grow', `${n.groups[d[0]] ?? 'Group'}: program changes ${range(s.from)}`)), h('div.params', params.slice(s.from, s.from + 16).map((p) => e.control(p, 'MIDI map'))))), e.slots()));
      },
      shows: (p) => { const i = Number(p.key.slice(1)); return i >= s.from && i < s.from + 16; },
    };
  };
  return {
    key: 'map', page: 'MIDI map', icon: '⇄', label: 'MIDI map', mainlib: false, cols: 2,
    init: () => mapData(1, Array(PLACES).fill(0)), fetch: (api) => readGroup(api), params, panel, name: (d) => namesOf(d).groups[d[0]] ?? '',
    note: `The program that each MIDI program change loads, in one of 20 groups. Changes go into the ${N} at once. A program change is counted from 0 here. Reading a group takes about 30 seconds.`,
    sendParam: (p, v, d, ctx) => (d[0] ? writes(ctx, d[0], [[Number(p.key.slice(1)), at(d, Number(p.key.slice(1)))]]) : null),
    sendAll: { memory: true, label: 'Send group', title: 'Write all 128 places of this group into the unit', build: (d, ctx) => whole(ctx, d[0], d) },
    actions: [
      { label: 'Use for program change', title: 'Choose the group that MIDI program changes use', sends: true, run: use },
      { label: 'Put back', title: 'Write this group as it was when it was first read here', sends: true, run: putBack },
    ],
    slots: {
      label: 'Groups', banks: [[0, 'Groups']], count: GROUPS, slotLabel: (b, i) => String(i + 1), name: (d) => namesOf(d).groups[d[0]] ?? '',
      fetchName: async (api, b, i) => { const s = stateOf(api.g); if (!s.groups) await readLists(api); return s.groups[i]; },
      fetch: (api, b, i) => readGroup(api, i), writable: () => true,
      storeQuestion: (b, i, ctx) => (i === 0 ? 'The factory group cannot be changed. Nothing will be sent: choose another group.' : `This writes the 128 places of this page over ${stateIn(ctx).groups?.[i] ?? `Group${i + 1}`} in the ${N}.`),
      store: (b, i, ctx, d) => whole(ctx, i, d), stored: async (api, b, i, d) => same(d, await readPlaces(api, i, 'Checking')),
    },
    toSyx: (d, ctx) => { const n = namesOf(d), name = new Map(n.list), say = (t) => [...msg(ctx, 0x2e, t)]; return Uint8Array.from([say(`${GROUP} ${d[0].toString(16)} '${n.groups[d[0]]}'`), ...placesOf(d).flatMap((v, i) => [say(`${PLACE} ${i.toString(16)} ${i}`), say(`${PROGRAM} 0 ${v ? `'${v} ${(name.get(v) ?? '').replace(/'/g, '')}'` : '<empty>'}`)])].flat()); },
    fromSyx: (msgs) => {
      const places = Array(PLACES).fill(0), names = new Map(); let group = null, i = null, seen = 0;
      for (const b of msgs) { if (!code(b, 0x2e)) continue; const t = textOf(b)?.trim() ?? '', [k, v] = t.split(/\s+/); if (k === GROUP) group = parseInt(v, 16); else if (k === PLACE) i = parseInt(v, 16); else if (k === PROGRAM && i !== null && i < PLACES) { const x = programAt(t); if (!x) continue; places[i] = x.program; if (x.program) names.set(x.program, x.name); seen++; } }
      return group !== null && group < GROUPS && seen ? mapData(group, places, { list: [...names].sort((a, b) => a[0] - b[0]) }) : null;
    },
    _test: { readLists, readPlaces, indexOf, same, putBack, use },
  };
}

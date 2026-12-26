// The page Performance List of the BK-5: a .UPS file with its performances. Open one on the page Performance, put it back, add, remove, change the
// order, save the list. The picked file never changes: Save list writes a new file.
import { h, clear, toast, downloadBlob, pickFiles, shortNote, safeFileName, confirmDialog, menuButton } from '../../core/ui/dom.js';
import * as D from './roland-bk5-data.js';

const lists = new WeakMap(), nobody = {}, stateOf = (g) => { const k = g ?? nobody; if (!lists.has(k)) lists.set(k, { name: 'My list', all: [], changed: false }); return lists.get(k); };
/** Changes of the order: the list with row i at place j. */
export const moved = (all, i, j) => { if (j < 0 || j >= all.length) return all; const a = [...all]; a.splice(j, 0, ...a.splice(i, 1)); return a; };
const tones = (d) => D.PARTS.slice(0, 3).filter((p) => (d[0x1ef] >> p.on) & 1).map((p) => D.toneName(d, p.tone)).join(', ');

function view(root, g) {
  const st = stateOf(g), content = h('div.col'), buttons = h('div.row'), shown = () => Uint8Array.from(g.objectData?.performance ?? D.initPerformance());
  const run = (what, f) => async () => { try { await f(); } catch (e) { if (!e?.cancelled) toast(`${what}: ${e.message}`, 'bad', 12000); } draw(); };
  const button = (label, title, f, off = false) => h('button.btn', { type: 'button', title, disabled: !!off, onclick: f }, label), change = (all) => { st.all = all; st.changed = true; };
  const leave = async () => !st.changed || (await confirmDialog('Changes not saved', `The list ${st.name} has changes that are not in a file.`, 'Go on without them'));
  const open = run('Open list', async () => { const [f] = await pickFiles('.ups', false); if (!f || !(await leave())) return; if (f.size > 8e6) throw new Error('This file is too large.'); const all = D.readFile(new Uint8Array(await f.arrayBuffer())); if (!all) throw new Error('This is not a Performance List of the BK-5 (.UPS).'); Object.assign(st, { name: f.name.replace(/\.ups$/i, ''), all, changed: false }); });
  const fresh = run('New list', async () => { if (await leave()) Object.assign(st, { name: 'My list', all: [], changed: false }); });
  const save = run('Save list', async () => { downloadBlob(D.writeFile(st.all), `${safeFileName(st.name) || 'My list'}.UPS`, 'application/octet-stream'); st.changed = false; });
  const add = run('Add', async () => { const d = shown(); change([...st.all, d]); toast(`Added ${D.nameOf(d) || 'the performance'}.`, 'good'); });
  const show = (i) => run('Show', async () => { g.setObjectData('performance', Uint8Array.from(st.all[i])); toast(`The page Performance shows ${D.nameOf(st.all[i])}. Nothing was sent. Send sounds plays it on the unit.`, 'info', 7000); });
  const put = (i) => run('Replace', async () => { const d = shown(), old = D.nameOf(st.all[i]); change(st.all.map((x, k) => (k === i ? d : x))); toast(`Number ${i + 1}: ${D.nameOf(d)} is there now, not ${old}.`, 'good'); });
  const remove = (i) => run('Remove', async () => { const n = D.nameOf(st.all[i]); if (await confirmDialog(`Remove ${n}`, 'It goes out of this list. The file that you opened keeps it.', 'Remove')) change(st.all.filter((_d, k) => k !== i)); }), move = (i, j) => run('Move', async () => change(moved(st.all, i, j)));
  function draw() {
    const n = st.all.length; clear(buttons).append(button('Open list', 'A Performance List from the USB memory of the unit (.UPS)', open), button('New list', 'Starts an empty list', fresh), button('Add performance', 'Puts what the page Performance shows at the end of the list', add), button('Save list', 'The list as a new file for the USB memory of the unit', save, !n));
    const name = h('input.input', { type: 'text', value: st.name, maxLength: 60, title: 'The name of the list: the name of its file', 'aria-label': 'Name of the list', onchange: (e) => { st.name = e.target.value.trim() || 'My list'; } });
    clear(content).append(h('div.row', name, h('span.small.muted', `${n} performance${n === 1 ? '' : 's'}${st.changed ? ', changed, not saved yet' : ''}`)));
    if (!n) { content.append(h('p.muted', 'The list is empty.')); return; }
    content.append(h('div.table-wrap', h('table.list', h('thead', h('tr', ...['No.', 'Performance', 'Rhythm', 'Tempo', 'Tones', ''].map((t) => h(/^[RT]/.test(t) ? 'th.roomy' : 'th', t)))), h('tbody', st.all.map((d, i) => h('tr', h('td', String(i + 1)), h('td', D.nameOf(d), h('div.brief.small.muted', `${D.rhythmName(d)}, tempo ${d[0xc3]}; ${tones(d)}`)), h('td.roomy', D.rhythmName(d)), h('td.roomy', String(d[0xc3])), h('td.roomy', tones(d)), h('td', h('div.row', button('Show', 'Shows this performance on the page Performance. Nothing is sent', show(i)), menuButton('Change', { title: 'Change this place of the list' }).set([button('Replace', 'Puts what the page Performance shows at this place', put(i)), button('Move up', 'One place up', move(i, i - 1), i === 0), button('Move down', 'One place down', move(i, i + 1), i === n - 1), button('Remove', 'Takes this performance out of the list', remove(i))]).el))))))));
  }
  if (g.demo && !st.all.length && !st.changed) { st.name = 'Demo'; st.all = ['First Set', 'Second Set'].map((t) => D.initPerformance(t)); }
  root.append(h('div.card.col', buttons, shortNote('The unit loads its performances from lists on a USB memory. Open a list, change it here, save it and choose it on the unit as Performance List.')), h('div.card.col', content)); draw(); return () => {};
}
export const listPage = { key: 'bk5list', label: 'Performance List', icon: '⇪', view };

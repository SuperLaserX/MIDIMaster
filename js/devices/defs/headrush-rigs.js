// The Rig files page of the Headrush units: opens .rig, .block and .setlist files, shows and changes what is in them, saves them again. No MIDI.
import { h, clear, confirmDialog, downloadBlob, pickFiles, shortNote, toast } from '../../core/ui/dom.js';
import { knob, selectField, switchField, cellSpan, listSpan, textWidth } from '../../core/ui/controls.js';
import * as F from './headrush-rig-file.js';
import * as T from './headrush-rig-table.js';

/** The unit whose program took our files; the footswitches that it keeps of an older rig. */
const by = (unit) => (unit.own === '2.7' ? unit.model : 'MX5'), KEEPS = { MX5: '5, 6 and 7', Gigboard: '5 to 8' };
const STORE = new WeakMap(), MODE_NOTE = 'Toggle: each press switches between on and off. Scene: a press sets the modules of the scene below. Hold is the older mode: the program 2.7 of the MX5 turns it into Scene', PART_NOTE = { FootSwitch: 'What each footswitch does in stomp mode.', RigEncoder: 'What the three knobs beside the display turn.', Pedal1: 'What the pedal moves, and how far.', Pedal2: 'What the pedal moves, and how far.' };
/** A number of the table as whole steps: { steps, format, scale }. */
export function stepsOf([kind, lo, hi, digits, unit]) {
  const k = 10 ** digits, a = Math.max(Math.round(lo * k), kind === 'l' ? 1 : -Infinity), b = Math.round(hi * k), num = (v) => (v / k).toFixed(digits), log = Math.log(b / a);
  return { min: a, max: b, toStep: (v) => Math.round(v * k), toValue: (s) => s / k, format: (s) => `${num(s)}${unit ? ` ${unit}` : ''}`, scale: kind === 'l' ? { pos: (s) => Math.log(Math.max(s, a) / a) / log, value: (t) => Math.round(a * Math.exp(t * log)) } : null };
}

export function rigPage(unit) {
  return (root, g) => {
    let s = STORE.get(g); if (!s) { s = { files: [], at: 0, module: null }; if (g.demo) s.files.push(F.newRig('DEMO RIG', ['Green JRC-OD', 'Amp', 'Cab', 'Tape Echo', 'AIR Reverb'])); STORE.set(g, s); }
    const now = () => s.files[s.at] ?? null, select = (label, value, options, onchange, more = {}) => { const all = options.includes(value) ? options : [...options, value]; return h('select', { 'aria-label': label, onchange: (e) => onchange(e.target.value), ...more }, ...all.map((o) => h('option', { value: o, selected: o === value }, options.includes(o) ? o || 'Nothing' : `${o || 'Nothing'} (unlisted)`))); };
    const field = (label, el) => h('label.field', label, el), put = (fn) => (...a) => { if (fn(...a)) render(); };
    async function read(files) {
      const bad = []; for (const x of files) { try { s.files.push(F.openFile(await x.text(), x.name)); s.at = s.files.length - 1; s.module = null; } catch (e) { bad.push(`${x.name}: ${e.message}`); } }
      render(); if (bad.length) toast(bad.join('\n'), 'bad', 8000);
    }
    const open = async () => { const files = await pickFiles('.rig,.block,.setlist', true); if (files.length) await read(files); };
    const save = async () => { const f = now(); if (f.changed && !s.told) { if (!await confirmDialog('Save a changed file', `The program 2.7 of the ${by(unit)} takes such files in our emulator, but no unit has loaded one. Keep the original file, so that you can go back to it.`, 'Save file')) return; s.told = true; } downloadBlob(F.saveFile(f), `${f.name}.${f.kind}`, 'application/json'); };
    async function block() {
      const [x] = await pickFiles('.block'); if (!x) return;
      try { const b = F.openFile(await x.text(), x.name); if (b.kind !== 'block') throw new Error('This is not a .block file.'); const r = F.putBlock(now(), b); if (!r) throw new Error('No slot of the chain is empty. Set one to Empty Slot first.'); s.module = r.name; render(); toast(r.fresh ? `${r.name} is in slot ${r.slot + 1}.` : `${r.name} has the settings of the block.`, 'good'); } catch (e) { toast(`${x.name}: ${e.message}`, 'bad', 8000); }
    }

    function control(f, name, node, x) {
      const v = F.valueOf(node.children[x.key]), [kind] = x.spec, set = (to) => F.setValue(f, name, x.key, to); let el;
      if (kind === 's') { el = h('div.pfield.w4', h('div.plabel', x.label), h('input', { type: 'text', value: v, 'aria-label': x.label, title: 'The impulse response file on the unit', onchange: (e) => set(e.target.value) })); return el; }
      if (kind === 'b') return Object.assign(switchField({ label: x.label, value: v ? 1 : 0, options: [[0, x.spec[1] ?? 'Off'], [1, x.spec[2] ?? 'On']], onChange: (n) => { set(!!n); if (/Sync$|^Doubling$/.test(x.key)) render(); } }));
      if (kind === 'e' || typeof v === 'string') { const l = [...x.spec[1]]; if (!l.includes(v)) l.push(v); el = selectField({ label: x.label, value: l.indexOf(v), options: l.map((t, i) => ({ value: i, label: x.spec[1].includes(t) ? t : `${t} (unlisted)` })), onChange: (i) => { set(l[i]); if (/^Type2?$/.test(x.key)) render(); } }); el.classList.add(`w${listSpan(l.map((t, i) => [i, t]))}`); return el; }
      const n = F.valueOf(node.children[x.key]), st = stepsOf(x.spec); el = knob({ label: x.label, value: st.toStep(n), min: Math.min(st.min, st.toStep(n)), max: Math.max(st.max, st.toStep(n)), format: st.format, scale: st.scale, onChange: (k) => set(st.toValue(k)) });
      el.classList.add(`w${Math.min(4, Math.max(cellSpan(Math.max(textWidth(st.format(st.min)), textWidth(st.format(st.max))) + 14), cellSpan(textWidth(x.label) * 0.6 + 10)))}`); return el;
    }

    function moduleCard(f) {
      const all = F.nodesOf(f); if (!all.some(([k]) => k === s.module)) s.module = all[0][0]; const node = F.nodeOf(f, s.module), c = node.children, rest = F.unknownOf(s.module, node), set = (key) => (v) => { F.setValue(f, s.module, key, v); render(); };
      return h('div.card', h('div.col', h('h2', 'Modules'), h('div.tabs', ...all.map(([k]) => h(`button${k === s.module ? '.active' : ''}`, { 'aria-pressed': k === s.module ? 'true' : 'false', onclick: () => { s.module = k; render(); } }, k))),
        h('div.row', c.On ? switchField({ label: 'Module', value: c.On.state ? 1 : 0, options: [[0, 'Off'], [1, 'On']], onChange: (v) => F.setValue(f, s.module, 'On', !!v) }) : null, c.Colour ? field('Colour', select('Colour', c.Colour.string, T.COLOURS, set('Colour'))) : null, c.PresetName?.string && s.module !== 'Rig' ? h('span.small.muted', `Block preset: ${c.PresetName.string}`) : null),
        h('div.params.pgrid', ...F.fieldsOf(s.module, node).map((x) => control(f, s.module, node, x))), rest.length ? h('p.small.muted', `Also in the file, kept as it is: ${rest.map(([k, v]) => `${k} ${v}`).join(', ')}.`) : null));
    }
    const chainCard = (f) => h('div.card', h('div.col', h('h2', 'Chain'), shortNote('A module stands in the chain once. Choose one that stands elsewhere, and the two change places.'),
      h('div.row', ...F.slotsOf(f).map((m, i) => field(`Slot ${i + 1}`, select(`Slot ${i + 1}`, m, F.slotChoices(f), put((v) => F.setSlot(f, i, v)))))), h('div.row', h('button.btn', { title: 'Puts the settings of a .block file in this rig', onclick: block }, 'Load block'))));
    const range = (f, part, r, key, label) => h('input', { type: 'number', min: 0, max: 100, value: r[key], 'aria-label': label, onchange: (e) => { const v = Number(e.target.value); if (e.target.value !== '' && v >= 0 && v <= 100) F.setAssign(f, part, r.i, key, v); else e.target.value = r[key]; } });
    function assignCard(f) {
      return F.ASSIGN.map(([part, name]) => {
        const rows = F.assignsOf(f, part), foot = part === 'FootSwitch', pedal = rows[0]?.min !== undefined, auto = F.flagOf(f, part, 'AutoAssignments'), mode = F.flagOf(f, part, 'PedalMode'); if (!rows.length) return null;
        return h('div.card', h('div.col', h('h2', { title: PART_NOTE[part] }, { FootSwitch: 'Footswitches', RigEncoder: 'Knobs' }[part] ?? name), foot && KEEPS[unit.model] ? shortNote(`The ${unit.model} has the footswitches ${KEEPS[unit.model]}. More: it clears the others when it takes a rig of an older unit.`) : null, h('div.row', auto ? switchField({ label: 'Automatic', title: 'The unit sets the footswitches by itself', value: auto.state ? 1 : 0, options: [[0, 'Off'], [1, 'On']], onChange: (v) => F.setFlag(f, part, 'AutoAssignments', !!v) }) : null, mode ? field('Pedal mode', select('Pedal mode', mode.string, ['Classic', 'Advanced'], (v) => F.setFlag(f, part, 'PedalMode', v))) : null),
          h('div.table-wrap', h('table.list', h('thead', h('tr', h('th', ''), h('th', 'Module'), h('th', 'Moves'), pedal ? [h('th', 'From %'), h('th', 'To %')] : null, foot ? [h('th', 'Mode'), rows.some((r) => r.text !== undefined) ? h('th', 'Text') : null] : null)), h('tbody', ...rows.map((r) => { const label = `${name} ${r.i}`;
            return h('tr', h('td', label), h('td', select(`${label}, module`, r.module, F.assignModules(f, part), put((v) => F.setAssign(f, part, r.i, 'module', v)))), h('td', select(`${label}, moves`, r.target, F.targetsOf(f, part, r.module), put((v) => F.setAssign(f, part, r.i, 'target', v)))),
              pedal ? [h('td', range(f, part, r, 'min', `${label}, from`)), h('td', range(f, part, r, 'max', `${label}, to`))] : null, foot ? [h('td', r.mode === undefined ? null : select(`${label}, mode`, r.mode, r.modes, put((v) => F.setSwitch(f, r.i, 'mode', v)), { title: MODE_NOTE })), r.text === undefined ? null : h('td', h('input', { type: 'text', value: r.text, maxlength: F.NAME_MAX, placeholder: 'Set by the unit', 'aria-label': `${label}, text`, title: 'Your own text for the display of this switch', onchange: (e) => { F.setSwitch(f, r.i, 'text', e.target.value); e.target.value = F.assignsOf(f, part)[r.i - 1].text; } }))] : null); }))))));
      });
    }
    function sceneCard(f) {
      const rows = F.assignsOf(f, 'FootSwitch').filter((r) => F.sceneOf(f, r.i)); if (!rows.length) return null;
      const r = rows.find((x) => x.i === s.scene) ?? rows.find((x) => x.mode === 'Scene') ?? rows[0], name = `Footswitch ${r.i}`, states = F.statesOf(f, r.i), at = states === 2 && s.state === 1 ? 1 : 0, list = F.sceneOf(f, r.i, at);
      return h('div.card', h('div.col', h('h2', 'Scenes'), shortNote('A footswitch in Scene mode sets many modules at once. More: each module stays as it is, goes on or goes off, and can load a block preset. Write the name of a block that is on the unit. Empty: no preset.'),
        h('div.tabs', ...rows.map((x) => h(`button${x.i === r.i ? '.active' : ''}`, { 'aria-pressed': x.i === r.i ? 'true' : 'false', onclick: () => { s.scene = x.i; s.state = 0; render(); } }, `Footswitch ${x.i}`))),
        r.mode === 'Scene' ? null : h('p.small.muted', `${name} is in ${r.mode} mode. Set its mode to Scene to use this scene.`),
        h('div.row', r.colour === undefined ? null : field('Scene colour', select(`${name}, scene colour`, r.colour, T.COLOURS, put((v) => F.setSwitch(f, r.i, 'colour', v)))), states === null ? null : field('States', h('select', { 'aria-label': `${name}, states`, title: 'With two states, each press goes to the other one', onchange: put((e) => F.setStates(f, r.i, Number(e.target.value))) }, ...[1, 2].map((n) => h('option', { value: String(n), selected: n === states }, String(n))))),
          states === 2 ? field('Show', h('select', { 'aria-label': `${name}, state shown`, onchange: (e) => { s.state = Number(e.target.value); render(); } }, ...[0, 1].map((n) => h('option', { value: String(n), selected: n === at }, `State ${n + 1}`)))) : null),
        list.length ? h('div.table-wrap', h('table.list', h('thead', h('tr', h('th', 'Slot'), h('th', 'Module'), h('th', 'Action'), h('th', 'Block preset'))), h('tbody', ...list.map((x) => { const label = `${name}, slot ${x.slot + 1}`;
          return h('tr', h('td', String(x.slot + 1)), h('td', x.module), h('td', select(`${label}, action`, F.ACTIONS[x.action] ?? `Value ${x.action}`, F.ACTIONS, put((v) => F.setScene(f, r.i, at, x.slot, 'action', F.ACTIONS.indexOf(v))))),
            h('td', x.preset === undefined ? null : h('input', { type: 'text', value: x.preset === F.NO_PRESET ? '' : x.preset, maxlength: F.NAME_MAX, placeholder: F.NO_PRESET, 'aria-label': `${label}, block preset`, onchange: (e) => { F.setScene(f, r.i, at, x.slot, 'preset', e.target.value); const p = F.sceneOf(f, r.i, at).find((y) => y.slot === x.slot).preset; e.target.value = p === F.NO_PRESET ? '' : p; } }))); })))) : h('p.small.muted', 'The chain has no module.')));
    }
    const setlistCard = (f) => h('div.card', h('h2', 'Rigs of the setlist'), h('div.table-wrap', h('table.list', h('tbody', ...F.setlistRows(f).map((n, i, l) => h('tr', h('td', String(i + 1)), h('td', n), h('td.row', h('button.btn.small', { disabled: i === 0, 'aria-label': `${n}: up`, onclick: put(() => F.moveRig(f, i, -1)) }, 'Up'), h('button.btn.small', { disabled: i === l.length - 1, 'aria-label': `${n}: down`, onclick: put(() => F.moveRig(f, i, 1)) }, 'Down'))))))));

    const rigCard = (f) => { const c = F.cardOf(f); return [c.author === undefined ? null : field('Author', h('input', { type: 'text', value: c.author, maxlength: F.NAME_MAX, 'aria-label': 'Author', onchange: (e) => { F.setCard(f, 'author', e.target.value); e.target.value = F.cardOf(f).author; } })), c.color === undefined ? null : field('Rig colour', select('Rig colour', T.COLOURS[c.color] ?? String(c.color), T.COLOURS, put((v) => F.setCard(f, 'color', T.COLOURS.indexOf(v)))))]; };

    function render() {
      const f = now(); clear(root); const top = h('div.col'), card = h('div.card', top); top.append(shortNote(`Files that you exported from the ${unit.model} to a computer. More: read from the program 2.7 of the MX5${unit.own === '2.7' ? '' : `; the ${unit.model} can have more modules`}. What the page does not know stays as it is.`),
        h('div.row', h('button.btn.primary', { title: 'Rig, block or setlist files', onclick: open }, 'Open files'), f ? h('button.btn', { onclick: save }, 'Save file') : null, s.files.length > 1 ? field('File', h('select', { 'aria-label': 'File', onchange: (e) => { s.at = Number(e.target.value); s.module = null; render(); } }, ...s.files.map((x, i) => h('option', { value: String(i), selected: i === s.at }, `${x.name}.${x.kind}`)))) : null));
      top.append(h('p.small', h('strong', 'Not tried on a unit yet.'), ` The program 2.7 of the ${by(unit)} takes changed files in our emulator. No real unit has loaded one, so keep the original file.`)); root.append(card); if (!f) return;
      top.append(h('div.row', field({ rig: 'Rig name', block: 'Block name', setlist: 'Setlist name' }[f.kind], h('input', { type: 'text', value: f.name, maxlength: F.NAME_MAX, 'aria-label': 'Name of the file', title: `The name of the file: the unit shows it. Up to ${F.NAME_MAX} characters`, onchange: put((e) => { const ok = F.rename(f, e.target.value); if (!ok) e.target.value = f.name; return ok; }) })), ...(f.kind === 'rig' ? rigCard(f) : [])));
      if (f.kind === 'setlist') root.append(setlistCard(f)); else { if (f.kind === 'rig') root.append(chainCard(f)); root.append(moduleCard(f)); if (f.kind === 'rig') { const [foot, ...others] = assignCard(f); root.append(...[foot, sceneCard(f), ...others].filter(Boolean)); } }
    }
    render(); return { refresh: render, destroy() {} };
  };
}

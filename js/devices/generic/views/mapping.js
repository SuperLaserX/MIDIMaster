// The map dialog of a Head Library translation: every setting of the other model's sound, where the translator
// puts it, and where it should go instead (any parameter of this object, or not used). The answer can be saved
// as the default of the device pair (core/mainlib/mappings.js, kept in mappings.json): later imports from that
// model use it by themselves. devices/mapping.js does the work; sendto.js offers the dialog.

import { h, dialog } from '../../../core/ui/dom.js';
import { commonFields, placements, targetParams, shownValue } from '../../mapping.js';

export const AS_TRANSLATED = 'As translated';
export const NOT_USED = 'Not used';
let lists = 0;

/**
 * Ask where each setting goes. patch: the Head Library patch (its `common`); mapping: the map in use ([{path,
 * to}]); saved: whether this pair has a saved default. Returns {mapping, save, forget} or null (Cancel).
 */
export async function mapDialog({ obj, patch, fromModel, toModel, mapping = [], saved = false }) {
  const fields = commonFields(patch.common);
  const targets = targetParams(obj);
  const labelOf = new Map(targets.map((t) => [t.key, t.label]));
  // a target by its label, or by the label in the shared section names (Oscillator for VCO / DCO / OSC)
  const keyOf = new Map(targets.flatMap((t) => [[t.label.toLowerCase(), t.key], ...(t.alias ? [[t.alias.toLowerCase(), t.key]] : [])]));
  const now = placements(obj, patch.common);
  const chosen = new Map((mapping || []).map((m) => [m.path, m.to]));
  const listId = `map-targets-${++lists}`;
  const datalist = h('datalist', { id: listId },
    h('option', { value: AS_TRANSLATED }), h('option', { value: NOT_USED }),
    // the shared section name as the option's label: typing "osc" also finds a VCO or DCO setting
    targets.map((t) => h('option', t.alias ? { value: t.label, label: t.alias } : { value: t.label })));

  const rows = fields.map((f) => {
    const to = chosen.has(f.path) ? chosen.get(f.path) : undefined;
    const start = to === undefined ? AS_TRANSLATED : to === null ? NOT_USED : labelOf.get(to) || AS_TRANSLATED;
    const inp = h('input.map-to', { type: 'text', list: listId, value: start, 'aria-label': `Where ${f.label} goes`, title: 'Type or select a setting of this model' });
    const keys = now.get(f.path) || [];
    const where = keys.length ? keys.map((k) => labelOf.get(k) || k).join(', ') : 'Not used';
    const tr = h('tr', h('td.line', f.label, h('div.brief.small.muted', `${shownValue(f)}; now goes to: ${where}`)), h('td.small.muted.roomy', shownValue(f)), h('td.small.roomy', { title: 'Where the translator puts it' }, where), h('td.line', inp));
    const read = () => {
      const t = inp.value.trim();
      if (!t || t.toLowerCase() === AS_TRANSLATED.toLowerCase()) return null;
      if (t.toLowerCase() === NOT_USED.toLowerCase()) return { path: f.path, to: null };
      const key = keyOf.get(t.toLowerCase());
      return key ? { path: f.path, to: key } : null;
    };
    const bad = () => { const t = inp.value.trim().toLowerCase(); return !!t && t !== AS_TRANSLATED.toLowerCase() && t !== NOT_USED.toLowerCase() && !keyOf.has(t); };
    inp.addEventListener('change', () => inp.classList.toggle('bad', bad()));
    return { tr, read };
  });

  const save = h('input', { type: 'checkbox', checked: !!saved });
  let forget = false;
  const body = h('div.col',
    h('div.small.muted', `Where each setting of the ${fromModel} sound goes on the ${toModel}. "${AS_TRANSLATED}" keeps the translator's choice.`),
    fields.length
      ? h('div.table-wrap.map-table', h('table.list.stacked',
        h('thead', h('tr', h('th', 'Setting'), h('th.roomy', 'Value'), h('th.roomy', 'Now goes to'), h('th', 'Send it to'))),
        h('tbody', rows.map((r) => r.tr))))
      : h('div.empty', 'This sound carries no settings to map.'),
    datalist,
    h('label.row', { title: `Later imports from the ${fromModel} into this ${obj.label.toLowerCase()} page use this map` }, save, `Save as the default for ${fromModel} → ${toModel}`));
  const buttons = [{ label: 'Cancel', value: false }];
  if (saved) buttons.push({ label: 'Forget the saved default', value: () => { forget = true; return true; } });
  buttons.push({ label: 'Apply', value: true, primary: true });
  const ok = await dialog(`Map settings: ${patch.name || 'sound'}`, body, buttons, { wide: true });
  if (!ok) return null;
  if (forget) return { mapping: [], save: false, forget: true };
  return { mapping: rows.map((r) => r.read()).filter(Boolean), save: save.checked, forget: false };
}

/** "Map settings..." or "Map settings (3 changed)..." */
export const mapLabel = (mapping) => (mapping?.length ? `Map settings (${mapping.length} changed)...` : 'Map settings...');

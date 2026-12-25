// The JD-Xi, JD-XA and INTEGRA-7 editors against the text the units' own screen pages give a value (tools/roland/sn/screens.mjs; skipped without
// the tools or the images): every setting that a page has under the same name is compared value by value.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const TOOLS = new URL('../tools/roland/sn/screens.mjs', import.meta.url);
const tools = fs.existsSync(TOOLS) ? { ...await import(TOOLS), ...await import('../tools/roland/sn/unit.mjs') } : null;
const plain = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
// "+1", " 1" and "01R" are the same number; the screens write notes with a sign for octave -1 and lists with a number in front
const text = (s) => String(s).toLowerCase().replace(/^\d+(:| (?=[a-z])(?!hz|db|%))/, '').replace(/[\s[\]()]/g, '').replace(/^[+=]/, '').replace(/^(l?)0+(?=\d)/, '$1');
/** What the unit's screen writes in other words: [the editor, the unit]. */
const SAME = [
  [/^SUPER-SAW$/, /^SP-SAW$/], [/ dB$/, /^[+-]?\d+$/], [/^[A-G][#b]?-1$/, /^[A-G][#b]? ?(\W|$)/], [/^\d+$/, /^- ?\d+$/], [/^SYS$/, /^SYSTEM$/], [/^REVERSE$/, /^REVS$/], [/^CATCH\+LAST$/, /^C\+L$/],
  [/^COMPEQ\d$/, /^COMP\+EQ\d$/], [/^CC\d\d$/, /^CC\d\d\W/], [/^\d+$/, /^Ch ?\d+$/], [/^TEMP$/, /^STUDIO SET$/], [/^MFX(?=\d)/, /^EFX\d/], [/^A$/, /^DIR$/], [/^D\d+:\d+W$/, /^D0?\d+:0?\d+W$/],
  [/^LOWER$/, /^LWR$/], [/^UPPER$/, /^UPR$/], [/^LOWER&UPPER$/, /^L&U$/], [/^NORMAL$/, /^NORM$/], [/^KEY-OFF-/, /^OFF-[ND]$/], [/^SAW-(UP|DW)$/, /^SAW-[UD]$/], [/^BEND-(UP|DW)$/, /^BND-[UD]$/], [/^CHS$/, /^CHAOS$/],
  [/^O(N|FF)-(IN|OUT)$/, /^O(N|FF) ?[<>]$/], [/^DIGITAL$/, /^D-PART$/], [/^Maj$/, /^Maj\(Min\)$/], [/^\d$/, /^\doct$/], [/Hz$/, /kHz\]$/], [/Tri$|th$|nd$|^\d/, /^$/], [/^DotWhol$|^Double$/, /^[\x15\x16]/], // a note sign
  [/^NO-SUS$/, /^NOSUS$/], [/^SUSTAIN$/, /^SUST$/], [/^\d+$/, /^\x13= ?\d+$/],
];
const alike = (mine, unit) => text(mine) === text(unit) || SAME.some(([a, b]) => a.test(mine) && b.test(unit));
// the blocks of the editor on the pages of the unit; items of a page that mean something else under the same name are left out
const UNITS = {
  jdxi: { file: 'roland-jdxi', least: 190, on: { analog: 'analog', partial: 'partial', dcommon: 'digital', vocal: 'vocal', drum: 'kit', kit: 'kit', zone: '', setup: 'arpeggio' }, not: /^(Partial Output Assign|FILTER Mode|RING Switch|.*Wave Number.*|Phrase Number|Mono Switch|Arpeggio Style|WMT\d Wave Group Type)$/ },
  jdxa: { file: 'roland-jdxa', least: 210, on: { acommon: 'analog', apartial: 'apartial', part: 'program', dcommon: 'digital', partial: 'partial', system: 'system', sysctl: 'control' }, not: /^(FILTER Mode|RING Switch|Wave Number|Phrase Number|Mono Switch|.* Polarity|LFO Tempo Sync Note|Modulation LFO Tempo Sync Note|OSC\d Pitch Coarse)$/ },
  integra7: { file: 'roland-integra7', least: 360, on: { pcommon: 'pcm', pcommon2: 'pcm2', pmt: 'pmt', ptone: 'ptone', kkey: 'kkey', kcommon2: 'pcmkit2', scommon: 'synth', partial: 'partial', acommon: 'acoustic', dcommon: 'snkit', dnote: 'part', system: 'system' }, not: /^(FILTER Mode|RING Switch|.*Wave Number.*|.*Wave Group Type|Mono Switch|WMT[234].*|Tempo Override|Inst (Variation|Number)|Variation|Modify Parameter \d+)$/ },
};
for (const [id, unit] of Object.entries(UNITS)) test(`${unit.file}: a value has the text of the unit's screen`, { skip: tools?.haveImage(id) ? false : 'no emulator tools or image' }, async () => {
  const def = (await import(`../js/devices/defs/${unit.file}.js`)).default, FW = await import(`../js/devices/defs/${unit.file}-fw.js`);
  const s = tools.screens(tools.boot(id, { cycles: 6e8 })), items = new Map(), screen = new Map(), bad = [], seen = new Set();
  for (const page of new Set(Object.values(unit.on).filter(Boolean))) { items.set(page, new Map()); for (let i = 0; i < 170; i++) { let n; try { n = plain(s.name(page, i)); } catch { break; } if (n && !items.get(page).has(n)) items.get(page).set(n, i); } }
  for (const [block, rows] of Object.entries(FW.BLOCKS)) for (const r of rows) if (r[2] && r[8]) screen.set(`${block}|${r[2]}`, r[8]);
  let compared = 0;
  for (const o of def.objects) { const e = o.init(); for (const p of o.params ?? []) {
    const key = `${p.block}|${p.plain}`, page = items.get(unit.on[p.block]);
    if (!page || p.kind === 'char' || unit.not.test(p.plain) || seen.has(key)) continue;
    seen.add(key);
    const short = p.plain.replace(/^(OSC\d?|FILTER|Filter|AMP|TV[AF]|Partial|Wave|LFO\d|WMT\d|PMT\d|AUX|Arpeggio) /, ''), item = [p.plain, screen.get(key), short, short.replace(/^(TV[AF]) /, '').replace('Velocity', 'V').replace(/ Type$/, '')].map((n) => page.get(plain(n))).find((x) => x !== undefined);
    if (item === undefined) continue;
    const q = p.dynamic ? { ...p, ...p.dynamic(e, { data: {} }) } : p, [min, max] = s.limits(unit.on[p.block], item);
    const values = q.options ? q.options.map(([v]) => v) : [...new Set([q.min, q.min + 1, q.min + 2, Math.round((q.min + q.max) / 2), q.max - 1, q.max])];
    if (max - min !== (q.options ? Math.max(...values) - Math.min(...values) : q.max - q.min) || max === min) continue; // another range: the page shows part of the values
    compared++;
    for (const v of values) { const mine = q.options ? q.options.find(([x]) => x === v)[1] : q.format ? q.format(v) : String(v), os = s.text(unit.on[p.block], item, v - (q.options ? Math.min(...values) : q.min) + min); if (!alike(mine, os)) bad.push(`${key} ${v}: "${mine}", the unit "${os}"`); }
  } }
  assert.deepEqual(bad, []);
  assert.ok(compared >= unit.least, `${compared} settings compared`);
});

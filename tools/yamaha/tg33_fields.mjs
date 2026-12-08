// From the TG33 page sweep (tools/yamaha/tg33_texts.mjs sweep): the fields each voice page shows. For every page
// and every byte it reads: the bits that change the screen (the field), where on the screen the value appears,
// the label before it, and the text for every value of the field.
//
//   node tools/yamaha/tg33_fields.mjs SWEEP.json OUT.json
import { readFileSync, writeFileSync } from 'node:fs';

const [inFile, outFile] = process.argv.slice(2);
const pages = JSON.parse(readFileSync(inFile, 'utf8'));
const scr = (s) => s.join('|');

const out = [];
for (const p of pages) {
  for (const [offStr, vals] of Object.entries(p.bytes)) {
    const off = Number(offStr);
    const text = (v) => scr(vals[v]);
    // the bits that matter: a bit matters when flipping it changes the screen for some value
    let mask = 0;
    for (let b = 0; b < 8; b++) {
      for (let v = 0; v < 256; v++) if (text(v) !== text(v ^ (1 << b))) { mask |= 1 << b; break; }
    }
    if (!mask) continue; // read, but the screen never shows it (e.g. the EG TYPE page's preset check)
    const shift = Math.log2(mask & -mask);
    const width = 32 - Math.clz32(mask) - shift;
    const contiguous = mask === (((1 << width) - 1) << shift);
    // texts per field value (the rest of the byte as backed up)
    const base = p.bytesBase?.[off];
    const values = {};
    const lines = new Set();
    for (let v = 0; v < 256; v++) {
      const f = (v & mask) >> shift;
      if (values[f] !== undefined) continue;
      values[f] = vals[v];
    }
    // the columns that change across the values
    const all = Object.values(values);
    const cols = [[], []];
    for (const li of [0, 1]) {
      for (let c = 0; c < 20; c++) if (new Set(all.map((s) => s[li][c])).size > 1) cols[li].push(c);
    }
    for (const s of all) lines.add(scr(s));
    out.push({
      page: p.label, group: p.group, el: p.el, st: p.st, title: p.screen[0].trim(), screen: p.screen,
      offset: off, mask, shift, width, contiguous, cols, count: Object.keys(values).length,
      values: Object.fromEntries(Object.entries(values).map(([k, s]) => [k, s])),
    });
    void base;
  }
}
writeFileSync(outFile, JSON.stringify(out, null, 1));
for (const f of out) {
  const sample = Object.entries(f.values).slice(0, 4).map(([k, s]) => `${k}:${JSON.stringify(s[1].trim())}`).join(' ');
  console.log(`${f.page.padEnd(18)} ${f.offset.toString(16).padStart(3)} mask ${f.mask.toString(16).padStart(2)} n=${String(f.count).padStart(3)} L1 ${f.cols[0].join(',') || '-'} L2 ${f.cols[1].join(',') || '-'}  ${sample}`);
}

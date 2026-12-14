"""Markdown tables of the TR-8S parameter structs (for docs/devices/roland-tr-8s.md), from the parameter script
copied into re/roland/tr8s/editor/Script/ (read statically).

usage:
  python -I doc_tables.py SCRIPT.xml OUT.md

One table per struct type: offset in the struct (Roland 7-bit), name, size and form, raw range, default, and the
value texts when a panel control shows the value through a text table. RESERVE runs are folded into one row.
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # -I leaves the script folder out
import script_map as sm  # noqa: E402

FORM = {'int1x7': '1 byte', 'int2x7': '2 bytes (7-bit)', 'int2x4': '2 nibbles', 'int4x4': '4 nibbles',
        'int8x4': '8 nibbles'}

ORDER = ['sysGeneral', 'sysCategory', 'sysSound', 'sysMidi', 'stpGeneral',
         'kitCmn', 'kitRev', 'kitDly', 'kitMfxCommon', 'kitMfxShare', 'kitExtIn', 'kitLfo', 'kitCtrl', 'kitOut', 'kitRef',
         'instCommon[0]', 'instShare', 'instFxCommon', 'instFxShare', 'toneCmn', 'tonePcm', 'ptnCmn', 'ptnVar00',
         'ptnVar01', 'ptnVar12', 'ptnVar13', 'ptnVar24', 'ptnVar25',
         # overlays of the share areas (the editor's 'alt' block: names per effect / tone type)
         'kitMfxComp', 'kitMfxDrv', 'kitMfxOd', 'kitMfxDs', 'kitMfxFz', 'kitMfxCr', 'kitMfxPh', 'kitMfxFl', 'kitMfxEfa',
         'kitMfxEff', 'kitMfxLpf', 'kitMfxHpf', 'kitMfxFlt', 'kitMfxLbst', 'kitMfxHbst', 'kitMfxBst', 'kitMfxIso',
         'kitMfxSbf', 'kitMfxNs',
         'instBd', 'instSd', 'instTom', 'instPcm', 'instAcb', 'instFm', 'instFmBd', 'instFmSd', 'instFmTom', 'instFmCym',
         'instFmHc', 'instFmPer', 'instFmRto', 'instFmFre',
         'instFxComp', 'instFxDrv', 'instFxCr', 'instFxCmpd', 'instFxEfa', 'instFxLpf', 'instFxHpf', 'instFxFlt',
         'instFxLbst', 'instFxHbst', 'instFxBst', 'instFxIso', 'instFxThru', 'instFxSatu', 'instFxFreq', 'instFxRing',
         'instFxSprd']


SHARE = ('kitMfxShare', 'instShare', 'instFxShare')  # their values mean different things by type: no text here


def string_refs(root):
    """{(struct, value name): string table} from the panel controls (valueRef ... stringTableRef)."""
    out = {}
    for c in root.iter('control'):
        v, s = sm.text(c, 'valueRef'), sm.text(c, 'stringTableRef')
        if not (v and s):
            continue
        parts = v.split('.')
        if len(parts) < 2:
            continue
        struct = re.sub(r'\[.*\]$', '', parts[-2])
        if struct in SHARE:
            continue
        out[(struct, parts[-1])] = s
    return out


def main():
    src, dst = sys.argv[1], sys.argv[2]
    root = sm.load(src)
    types = {sm.text(st, 'type'): st for st in root.iter('structType')}
    tables = {}
    for stt in root.iter('stringTable'):
        n, t = sm.text(stt, 'name'), stt.find('table')
        if n and t is not None and t.text:
            tables[n] = [x.strip() for x in t.text.replace('\n', ' ').split(',')]
    refs = string_refs(root)
    lines = []
    for t in ORDER:
        st = types.get(t)
        if st is None:
            continue
        lines.append(f'#### {t}\n')
        lines.append('| Offset | Name | Size | Range | Default | Shown |')
        lines.append('|---|---|---|---|---|---|')
        pos = 0
        rows = []
        for el in st:
            if el.tag != 'value':
                continue
            vt, name = sm.text(el, 'type'), sm.text(el, 'name')
            addrs = [a.text.strip() for a in el.findall('address')]
            size = int(sm.text(el, 'size'), 16) if vt == 'stringNx7' else sm.SIZES[vt]
            if len(addrs) > 1:
                pos = sm.a2i(addrs[-1]) + size
                continue  # the per-character bytes; the string row follows
            if addrs:
                pos = sm.a2i(addrs[0])
            rng, dflt = sm.text(el, 'range', ''), sm.text(el, 'default', '')
            form = f'{size} chars' if vt == 'stringNx7' else FORM[vt]
            shown = ''
            tn = refs.get((re.sub(r'\[.*\]$', '', t), name))
            if tn and tn in tables:
                vals = tables[tn]
                shown = f'{tn}: ' + (', '.join(vals) if len(vals) <= 12 else f'{vals[0]}, {vals[1]} ... {vals[-1]} ({len(vals)})')
            rows.append([sm.i2a(pos, 3), name, form, rng, dflt, shown, size])
            pos += size
        # fold RESERVE runs
        folded = []
        for r in rows:
            if re.match(r'RESERVE', r[1]) and folded and re.match(r'RESERVE', folded[-1][1]) and folded[-1][2] == r[2]:
                folded[-1][1] = re.sub(r' \.\. .*', '', folded[-1][1]) + ' .. ' + r[1]
                continue
            folded.append(list(r))
        for r in folded:
            lines.append('| ' + ' | '.join(str(x) for x in r[:6]) + ' |')
        lines.append(f'\nEnd: {sm.i2a(pos, 3)}\n')
    open(dst, 'w', encoding='utf-8', newline='\n').write('\n'.join(lines) + '\n')
    print(len(lines), 'lines')


if __name__ == '__main__':
    main()

"""Generate js/devices/defs/roland-tr-8s-map.js from the TR-8S parameter script of the maker's editor (copied into
re/roland/tr8s/editor/Script/, read statically) and the tone list the unit holds.

usage:
  python -I gen_map.py SCRIPT.xml TONES.txt OUT.js

What it writes (plain data, no logic):
  STRUCTS    every struct the editor uses: { size (7-bit bytes), bin (bytes in the unit's binary block), fields:
             [name, offset (7-bit, within the struct), form ('b' one byte, 'n2' / 'n4' / 'n8' nibbles, 's16' text),
             min, max, default, binary offset] }
  LAYOUTS    which struct sits where: the kit (10 kk bb oo), the pattern (2p q0 00 00 + variation), the system: [struct,
             7-bit address within the area, binary offset]; the binary block size of each (system 752, kit 1312,
             pattern 24504 bytes)
  STRINGS    the value text tables (the script's <stringTable>s)
  INST_CTRL  the share-area parameters of each tone kind (the script's instCtrl data table: the CTRL knob choices)
  INST_LFO   the LFO destinations of each tone kind (instLfo)
  MFX_CTRL / INST_FX_CTRL   what the CTRL knob controls for each effect type (mfxCtrl, instFxCtrl)
  PRESET_TONES  the tones 1-624 as the unit names them: [name, category, type] (empty slots ['', 1, 0])

The binary layout (the block commands 31 / 41 / 51: system, patterns, kits) is the unit's own C structures: the struct
instances in address order, each field at its natural size and alignment (one byte for int1x7 and int2x4, two for
int4x4, four for int8x4, the text as bytes), each struct padded to a multiple of 4. Checked against the unit's backups
(tools/roland/tr8s/check_bin.mjs).
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # -I leaves the script folder out
import script_map as sm  # noqa: E402

FORM = {'int1x7': 'b', 'int2x4': 'n2', 'int4x4': 'n4', 'int8x4': 'n8'}
BIN = {'b': 1, 'n2': 1, 'n4': 2, 'n8': 4}
SIZE7 = {'b': 1, 'n2': 2, 'n4': 4, 'n8': 8}


def text(el, tag, default=None):
    return sm.text(el, tag, default)


def struct_fields(st):
    """The value list of a structType: [name, off7, form, min, max, default] (sub-structs are not expanded here)."""
    out = []
    pos = 0
    for el in st:
        if el.tag != 'value':
            continue
        vtype = text(el, 'type')
        name = text(el, 'name')
        addrs = [a.text.strip() for a in el.findall('address')]
        rng = text(el, 'range', '')
        dflt = text(el, 'default', '')
        if vtype == 'stringNx7':
            size = int(text(el, 'size'), 16)
            if addrs:
                pos = sm.a2i(addrs[0])
            out.append([name, pos, f's{size}', 32, 127, dflt])
            pos += size
            continue
        form = FORM[vtype]
        if len(addrs) > 1:
            # the name's characters one by one (NAME[0..15]); the text value (NAMEA) at the same place covers them
            pos = sm.a2i(addrs[-1]) + SIZE7[form]
            continue
        if addrs:
            pos = sm.a2i(addrs[0])
        lo, hi = (int(x) for x in rng.split(',')) if rng else (0, 0)
        out.append([name, pos, form, lo, hi, int(dflt) if dflt not in ('', None) else 0])
        pos += SIZE7[form]
    return out


def bin_layout(fields):
    """Binary offsets for a struct's fields (natural sizes, aligned), and the struct's padded size."""
    pos = 0
    for f in fields:
        form = f[2]
        if form.startswith('s'):
            size, al = int(form[1:]), 1
        else:
            size = al = BIN[form]
        pos = (pos + al - 1) // al * al
        f.append(pos)
        pos += size
    return (pos + 3) // 4 * 4


def main():
    src, tones_path, out = sys.argv[1], sys.argv[2], sys.argv[3]
    root = sm.load(src)
    types = {text(st, 'type'): st for st in root.iter('structType')}

    structs = {}

    def add(name):
        # the kit's instCommon[0] ... instCommon[10] are one layout: kept once, as instCommon
        key = re.sub(r'\[\d+\]$', '', name)
        if key in structs:
            return structs[key]
        st = types[name]
        fields = struct_fields(st)
        size = text(st, 'size')
        b = bin_layout(fields)
        structs[key] = {'size': sm.a2i(size) if size else (fields[-1][1] + (int(fields[-1][2][1:]) if fields[-1][2].startswith('s') else SIZE7[fields[-1][2]])), 'bin': b, 'fields': fields}
        return structs[key]

    def instances(tname):
        """[(child struct type, address)] of a container structType, in address order."""
        out_ = []
        for el in types[tname]:
            if el.tag != 'struct':
                continue
            ctype = text(el, 'type')
            for a in el.findall('address'):
                out_.append((ctype, sm.a2i(a.text.strip())))
        return sorted(out_, key=lambda x: x[1])

    layouts = {}
    # kit and system: struct instances by address; their binary blocks are the instances in that order
    for area in ('kit', 'sys'):
        rows = []
        pos = 0
        for ctype, addr in instances(area):
            s = add(ctype)
            rows.append([re.sub(r'\[\d+\]$', '', ctype), addr, pos])
            pos += s['bin']
        layouts[area] = {'structs': rows, 'bin': pos}
    # pattern: the common block, then 10 variations of ptnVar00 ... ptnVar26 (no addresses: one after another)
    rows = []
    pos = 0
    s = add('ptnCmn')
    rows.append(['ptnCmn', 0, pos])
    pos += s['bin']
    var = [text(el, 'type') for el in types['ptnVar'] if el.tag == 'struct']
    var_rows = []
    vpos7 = 0
    vbin = 0
    for ctype in var:
        s = add(ctype)
        var_rows.append([ctype, vpos7, vbin])
        vpos7 += s['size']
        vbin += s['bin']
    layouts['ptn'] = {'structs': rows, 'variation': var_rows, 'variationSize': vpos7, 'variationBin': vbin,
                      'bin': pos + 10 * vbin}
    for name in ('toneCmn', 'tonePcm', 'stpGeneral', 'kitMfxShare', 'instShare', 'instFxShare'):
        add(name)
    # the per-type overlays of the share areas (the editor's 'alt' block)
    for ctype, _addr in instances('alt'):
        add(ctype)

    strings = {}
    for stt in root.iter('stringTable'):
        n = text(stt, 'name')
        t = stt.find('table')
        if n and t is not None and t.text:
            strings[n] = [x.strip() for x in t.text.replace('\n', ' ').split(',')]

    def data_table(name):
        """A dataTable control as [{cond, rows: [{field: value}]}] (a condition applies to the rows after it)."""
        for c in root.iter('control'):
            if text(c, 'type') == 'dataTable' and text(c, 'name') == name:
                groups = [{'cond': None, 'rows': []}]
                row = None
                for el in c:
                    tag = el.tag
                    if tag == 'condition':
                        groups.append({'cond': ' '.join(el.text.split()), 'rows': []})
                        row = None
                    elif tag == 'id':
                        row = {'id': int(el.text)}
                        groups[-1]['rows'].append(row)
                    elif row is not None and tag not in ('typedef', 'subscript') and not tag.startswith('default'):
                        val = (el.text or '').strip()
                        for k in tag.split('_'):
                            if k:
                                row[k] = int(val) if re.fullmatch(r'-?\d+', val) else val
                return [g for g in groups if g['rows']]
        raise KeyError(name)

    def conds(groups):
        out_ = []
        for g in groups:
            cond = g['cond'] or ''
            m_type = re.search(r'toneCmn\.Type,(\d+),==', cond)
            cats = []
            for lo, hi in re.findall(r'Category,(\d+),>=,.*?Category,(\d+),<=', cond):
                cats += list(range(int(lo), int(hi) + 1))
            cats += [int(x) for x in re.findall(r'Category,(\d+),==', cond)]
            fx = re.search(r'Type,(\d+),==$', cond) if 'Mfx' in cond or 'instFx' in cond else None
            out_.append({'toneType': int(m_type.group(1)) if m_type else None, 'cats': sorted(set(cats)),
                         'fxType': int(fx.group(1)) if fx else None,
                         'rows': [{k: (v.strip() if isinstance(v, str) else v) for k, v in r.items()} for r in g['rows']]})
        return out_

    inst_ctrl = conds(data_table('instCtrl'))
    inst_lfo = conds(data_table('instLfo'))
    mfx_ctrl = conds(data_table('mfxCtrl'))
    inst_fx_ctrl = conds(data_table('instFxCtrl'))

    tones = []
    for line in open(tones_path, encoding='utf-8', errors='replace'):
        m = re.match(r'\s*(\d+)  (.{16})  cat=\s*(\d+) \S+\s+type=(\d+)', line)
        if m and int(m.group(1)) < 624:
            tones.append([m.group(2).replace(chr(0), ' ').rstrip(), int(m.group(3)), int(m.group(4))])
    if len(tones) != 624:
        raise ValueError(f'{len(tones)} preset tones read, 624 expected')

    def js(v):
        return json.dumps(v, ensure_ascii=False, separators=(',', ':'))

    with open(out, 'w', encoding='utf-8', newline='\n') as f:
        f.write('// Roland TR-8S: the parameter map, generated by tools/roland/tr8s/gen_map.py from the parameter script of\n')
        f.write("// Roland's TR Editor (read statically) and the unit's own preset tone list. Do not edit: run the tool again.\n")
        f.write('// STRUCTS: { size (7-bit bytes), bin (bytes in the binary block), fields: [name, offset, form, min, max,\n')
        f.write("// default, binary offset] }; form 'b' one byte, 'n2' / 'n4' / 'n8' nibbles, 's16' text. LAYOUTS: [struct,\n")
        f.write('// 7-bit address in the area, binary offset]. See the tool\'s header.\n\n')
        f.write('export const STRUCTS = {\n')
        for k, v in structs.items():
            f.write(f'  {js(k)}: {js(v)},\n')
        f.write('};\n\n')
        f.write(f'export const LAYOUTS = {js(layouts)};\n\n')
        f.write('export const STRINGS = {\n')
        for k, v in strings.items():
            f.write(f'  {js(k)}: {js(v)},\n')
        f.write('};\n\n')
        f.write(f'export const INST_CTRL = {js(inst_ctrl)};\n\n')
        f.write(f'export const INST_LFO = {js(inst_lfo)};\n\n')
        f.write(f'export const MFX_CTRL = {js(mfx_ctrl)};\n\n')
        f.write(f'export const INST_FX_CTRL = {js(inst_fx_ctrl)};\n\n')
        f.write('// tones 1-624 (0-based here): [name, category, type] as the unit holds them (type 1 ACB, 2 sample, 3 FM,\n')
        f.write('// 4 FM model, 5 ACB model; 0 an empty slot)\n')
        f.write('export const PRESET_TONES = [\n')
        for i in range(0, 624, 8):
            f.write('  ' + ','.join(js(t) for t in tones[i:i + 8]) + ',\n')
        f.write('];\n')
    print(len(structs), 'structs;', {k: v['bin'] for k, v in layouts.items()}, len(strings), 'string tables')


if __name__ == '__main__':
    main()

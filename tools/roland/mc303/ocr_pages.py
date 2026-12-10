"""OCR the MC-303 owner's manual's MIDI implementation pages (a scan) into plain text, laid out by
line (boxes on the same baseline joined, left to right), so the tables can be searched.

  python -I tools/roland/mc303/ocr_pages.py re/roland/mc303/docs/om 101-116 > re/roland/mc303/docs/midi_impl_ocr.txt

Reads the page images p<NN>.png rendered at 200 dpi (re/roland/mc303/docs/om). The result is a
reading aid: every value used in the docs was checked against the page image.
"""
import os
import sys

from rapidocr_onnxruntime import RapidOCR


def pages(spec):
    out = []
    for part in spec.split(','):
        a, _, b = part.partition('-')
        out += list(range(int(a), int(b or a) + 1))
    return out


def main():
    folder, spec = sys.argv[1], sys.argv[2]
    ocr = RapidOCR()
    for n in pages(spec):
        path = os.path.join(folder, 'p%02d.png' % n)
        res, _ = ocr(path)
        print('=' * 20, 'page', n)
        if not res:
            continue
        # split into the two columns by the x centre, then rows by y
        import fitz  # noqa: F401  (only for the width)
        width = max(max(p[0] for p in box) for box, _, _ in res)
        cols = [[], []]
        for box, text, conf in res:
            x0 = min(p[0] for p in box)
            y0 = min(p[1] for p in box)
            y1 = max(p[1] for p in box)
            cols[0 if x0 < width * 0.48 else 1].append(((y0 + y1) / 2, x0, y1 - y0, text))
        for ci, col in enumerate(cols):
            print('-' * 10, 'column', ci + 1)
            col.sort()
            line, last = [], None
            for yc, x0, h, text in col:
                if last is not None and abs(yc - last) > max(8, h * 0.5):
                    print('  '.join(t for _, t in sorted(line)))
                    line = []
                line.append((x0, text))
                last = yc if last is None or abs(yc - last) > max(8, h * 0.5) else last
            if line:
                print('  '.join(t for _, t in sorted(line)))


if __name__ == '__main__':
    main()

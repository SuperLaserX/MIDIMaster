"""Render pages of the MC-303 owner's manual scan and cut each into its two columns, top and bottom halves, so a page
can be read at a legible size (the scan's text is small for OCR).

  python -I tools/roland/mc303/crop_pages.py re/roland/mc303/docs/mc303_om.pdf re/roland/mc303/docs/crops 21,23-25

Writes p<NN>_<a|b|c|d>.png (a: left top, b: left bottom, c: right top, d: right bottom) at 260 dpi. Needs pymupdf.
"""
import os
import sys

import pymupdf


def main():
    pdf, outdir = sys.argv[1], sys.argv[2]
    pages = []
    for part in sys.argv[3].split(','):
        a, _, b = part.partition('-')
        pages += list(range(int(a), int(b or a) + 1))
    os.makedirs(outdir, exist_ok=True)
    doc = pymupdf.open(pdf)
    for n in pages:
        page = doc[n - 1]
        r = page.rect
        w, h = r.width, r.height
        boxes = {'a': (0, 0, w / 2 + 6, h / 2 + 10), 'b': (0, h / 2 - 10, w / 2 + 6, h),
                 'c': (w / 2 - 6, 0, w, h / 2 + 10), 'd': (w / 2 - 6, h / 2 - 10, w, h)}
        for k, (x0, y0, x1, y1) in boxes.items():
            pix = page.get_pixmap(dpi=260, clip=pymupdf.Rect(x0, y0, x1, y1))
            pix.save(os.path.join(outdir, 'p%02d_%s.png' % (n, k)))
    print('done', pages)


if __name__ == '__main__':
    main()

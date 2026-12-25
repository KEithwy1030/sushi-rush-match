#!/usr/bin/env python3
"""Chroma-key magenta sheets -> trimmed, outlined, webp data URIs (assets.json)."""
import base64, io, json, os
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.abspath(__file__))
OUTLINE = (58, 36, 24, 255)

def key_out(img):
    a = np.asarray(img.convert('RGB')).astype(np.int16)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    m = np.minimum(r, b) - g  # magenta dominance
    alpha = np.full(r.shape, 255, np.float32)
    strong = (r > 165) & (b > 165) & (m > 110)
    alpha[strong] = 0
    soft = (~strong) & (r > 150) & (b > 140) & (m > 55)
    alpha[soft] = 255 * (1 - (m[soft] - 55) / 70).clip(0, 1)
    # despill: pull r/b down toward g where magenta fringe remains
    spill = (m > 30) & (alpha > 0)
    excess = np.maximum(0, m - 30)
    a[..., 0] = np.where(spill, r - excess * 0.7, r)
    a[..., 2] = np.where(spill, b - excess * 0.7, b)
    rgba = np.dstack([a.clip(0, 255).astype(np.uint8), alpha.astype(np.uint8)])
    return Image.fromarray(rgba, 'RGBA')

def finish(cell, size, outline_px=3):
    # drop stray slivers bleeding from neighbouring cells: keep sizable components
    from scipy import ndimage
    arr = np.asarray(cell).copy()
    lab, n = ndimage.label(arr[..., 3] > 40)
    if n > 1:
        sizes = ndimage.sum_labels(np.ones_like(lab), lab, range(1, n + 1))
        keep = np.isin(lab, [i + 1 for i, s in enumerate(sizes)
                             if s >= max(120, sizes.max() * 0.015)])
        arr[..., 3] = np.where(keep, arr[..., 3], 0)
        cell = Image.fromarray(arr, 'RGBA')
    bbox = cell.getchannel('A').getbbox()
    if bbox:
        cell = cell.crop(bbox)
    cell.thumbnail((size - outline_px * 2 - 4, size - outline_px * 2 - 4), Image.LANCZOS)
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    x, y = (size - cell.width) // 2, (size - cell.height) // 2
    # unified outline: dilated alpha in dark brown behind sprite
    mask = Image.new('L', (size, size), 0)
    mask.paste(cell.getchannel('A'), (x, y))
    dil = mask.filter(ImageFilter.MaxFilter(outline_px * 2 + 1))
    outline_img = Image.new('RGBA', (size, size), OUTLINE)
    outline_img.putalpha(dil)
    canvas.alpha_composite(outline_img)
    canvas.alpha_composite(cell, (x, y))
    return canvas

def slice_sheet(name, cols, rows, size):
    img = key_out(Image.open(os.path.join(ROOT, name)))
    W, H = img.size
    out = []
    for row in range(rows):
        for col in range(cols):
            cell = img.crop((round(col * W / cols), round(row * H / rows),
                             round((col + 1) * W / cols), round((row + 1) * H / rows)))
            out.append(finish(cell, size))
    return out

def data_uri(img, quality=82):
    buf = io.BytesIO()
    img.save(buf, 'WEBP', quality=quality, method=6)
    raw = buf.getvalue()
    return 'data:image/webp;base64,' + base64.b64encode(raw).decode(), len(raw)

assets, report = {}, {}
for key, sheet, cols, rows, size in [
        ('tiles', 'tiles-sheet.webp', 4, 2, 144),
        ('customers', 'customers-sheet.webp', 4, 3, 180),
        ('decor', 'decor-sheet.webp', 6, 6, 112)]:
    uris, total = [], 0
    for img in slice_sheet(sheet, cols, rows, size):
        uri, n = data_uri(img)
        uris.append(uri); total += n
    assets[key] = uris
    report[key] = f'{len(uris)} imgs, {total} bytes webp'
    # contact sheet on dark bg to verify cutout
    cs = Image.new('RGB', (cols * 120, rows * 120), (36, 26, 66))
    for i, uri in enumerate(uris):
        im = Image.open(io.BytesIO(base64.b64decode(uri.split(',')[1]))).resize((116, 116))
        cs.paste(im, ((i % cols) * 120 + 2, (i // cols) * 120 + 2), im)
    cs.save(os.path.join(ROOT, f'check-{key}.png'))

bg = Image.open(os.path.join(ROOT, 'restaurant-bg.webp')).convert('RGB')
bg.thumbnail((1280, 1280), Image.LANCZOS)
assets['bg'], n = data_uri(bg, quality=78)
report['bg'] = f'{bg.size}, {n} bytes webp'

with open(os.path.join(ROOT, 'assets.json'), 'w') as f:
    json.dump(assets, f)
print(report)
print('assets.json', os.path.getsize(os.path.join(ROOT, 'assets.json')))

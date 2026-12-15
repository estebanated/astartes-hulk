#!/usr/bin/env python3
"""
build-sprites.py — compile the Style B 8-directional Space Marine sprite sheet
into an inlined base64 bank (`js/sprite-assets.js`).

    python3 tools/build-sprites.py          # build js/sprite-assets.js + PNG
    python3 tools/build-sprites.py --check  # verify js/sprite-assets.js is current

Requires: python3 + ffmpeg on PATH (no Pillow needed).
"""

import argparse
import base64
from collections import Counter, deque
import math
import os
import struct
import subprocess
import sys
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC_IMG = os.path.join(ROOT, "tools", "sprite-sources", "marine_style_b_chainsword_sheet.jpg")
OUT_JS = os.path.join(ROOT, "js", "sprite-assets.js")
OUT_PNG = "/Users/struong/.gemini/antigravity/brain/565f6d80-c67b-4d70-9219-f2f3990915ee/marine_chainsword_8dir_sheet.png"
OUT_PREVIEW = "/Users/struong/.gemini/antigravity/brain/565f6d80-c67b-4d70-9219-f2f3990915ee/marine_chainsword_8dir_preview.png"
ART_DIR = "/Users/struong/.gemini/antigravity/brain/565f6d80-c67b-4d70-9219-f2f3990915ee"

CELL = 72
PITCH = 6
BG_TOL = 24

ENEMY_SPECS = [
    ("gaunt",      "enemy_gaunt_sheet.jpg",      56,  32),
    ("hormagaunt", "enemy_hormagaunt_sheet.jpg", 72,  44),
    ("ripper",     "enemy_ripper_sheet.jpg",     56,  34),
    ("warrior",    "enemy_warrior_sheet.jpg",    88,  54),
    ("carnifex",   "enemy_carnifex_sheet.jpg",   140, 90),
    ("tyrant",     "enemy_tyrant_sheet.jpg",     176, 112),
]

ENEMY_CORPSE_SOURCE = "enemy_corpses_sheet.jpg"
BOSS_WALK_SOURCE = "enemy_boss_walk_sheet.jpg"
MARINE_DEAD_SOURCE = "marine_style_b_dead_sheet.jpg"
MARINE_INB_MELEE_DEAD = "marine_inbetweens_melee_dead.jpg"
MARINE_INB_FIREARMS = "marine_inbetweens_firearms.jpg"
UI_CREST_SOURCE = "ui_crest.jpg"
UI_BOLTER_SOURCE = "ui_bolter.jpg"
UI_MELTA_SOURCE = "ui_melta.jpg"
UI_AMMO_SOURCE = "ui_ammo.jpg"
UI_MELTA_AMMO_SOURCE = "ui_melta_ammo.jpg"
MARINE_INB_OVERRIDES = {}
ENEMY_CORPSE_SPECS = [
    ("gaunt",      56,  36),
    ("hormagaunt", 72,  46),
    ("ripper",     56,  38),
    ("warrior",    88,  58),
    ("carnifex",   140, 96),
    ("tyrant",     176, 120),
]

# Optional per-enemy manual crop boxes: [(x0, x1, y0, y1), ...] for 6 frames.
ENEMY_FRAME_OVERRIDES = {}

MARINE_VARIANTS = [
    ("marineBolter", "marine_style_b_bolter_sheet.jpg", "marine_bolter"),
    ("marineMelta",  "marine_style_b_melta_sheet.jpg",  "marine_melta"),
]

# Optional per-variant manual crop boxes: [(x0, x1, y0, y1), ...] for 4 frames (TL, TR, BL, BR).
MARINE_FRAME_OVERRIDES = {}

# Source frame specs: (x0, x1, y0, y1, pivot_x, pivot_y)
# Pivots sit at the center of the helmet/torso so rotation and slashes stay anchored.
SOURCE_FRAMES = [
    (35,  335, 275, 482, 136, 379),   # 0: Ready / Idle
    (340, 648, 270, 523, 533, 382),   # 1: Wind-Up (cocked back)
    (700, 981, 240, 512, 800, 379),   # 2: Active Mid-Slash
    (1023, 1309, 281, 477, 1120, 379),# 3: Follow-Through
]


def decode_rgb(path):
    """Decode any image to (width, height, rgb_bytes) using ffmpeg."""
    probe = subprocess.check_output(
        ["ffprobe", "-v", "error", "-select_streams", "v:0",
         "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", path],
        text=True,
    ).strip()
    w, h = map(int, probe.split("x"))
    raw = subprocess.check_output(
        ["ffmpeg", "-v", "error", "-i", path, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    )
    if len(raw) != w * h * 3:
        raise RuntimeError(f"Expected {w*h*3} bytes, got {len(raw)}")
    return w, h, raw


def border_flood_mask(w, h, raw):
    """Return bytearray of length w*h: 0 = background, 1 = foreground."""
    # Sample average background color from the four corners
    corners = [(4, 4), (w - 5, 4), (4, h - 5), (w - 5, h - 5)]
    bgr = sum(raw[(y * w + x) * 3] for x, y in corners) // 4
    bgg = sum(raw[(y * w + x) * 3 + 1] for x, y in corners) // 4
    bgb = sum(raw[(y * w + x) * 3 + 2] for x, y in corners) // 4

    bg = bytearray(w * h)
    q = deque()

    def try_push(x, y):
        idx = y * w + x
        if bg[idx]:
            return
        i = idx * 3
        if max(abs(raw[i] - bgr), abs(raw[i + 1] - bgg), abs(raw[i + 2] - bgb)) <= BG_TOL:
            bg[idx] = 1
            q.append((x, y))

    for x in range(w):
        try_push(x, 0)
        try_push(x, h - 1)
    for y in range(h):
        try_push(0, y)
        try_push(w - 1, y)

    while q:
        x, y = q.popleft()
        if x > 0:
            try_push(x - 1, y)
        if x + 1 < w:
            try_push(x + 1, y)
        if y > 0:
            try_push(x, y - 1)
        if y + 1 < h:
            try_push(x, y + 1)

    fg = bytearray(w * h)
    for i in range(w * h):
        fg[i] = 0 if bg[i] else 1
    return fg


def extract_cell(w, h, raw, fg, spec):
    """Quantize a source frame on a PITCHxPITCH pixel grid into a CELLxCELL RGBA buffer."""
    x0, x1, y0, y1, px, py = spec

    # Pick sub-block grid offset (ox, oy) that minimizes color variance inside foreground blocks
    best_ox, best_oy = 0, 0
    best_var = 1e18
    for oy in range(PITCH):
        for ox in range(PITCH):
            var = 0.0
            cnt = 0
            for gy in range(y0 + oy, y1 - PITCH + 1, PITCH):
                for gx in range(x0 + ox, x1 - PITCH + 1, PITCH):
                    rs, gs, bs = [], [], []
                    for dy in range(PITCH):
                        row_i = (gy + dy) * w + gx
                        for dx in range(PITCH):
                            if fg[row_i + dx]:
                                p = (row_i + dx) * 3
                                rs.append(raw[p])
                                gs.append(raw[p + 1])
                                bs.append(raw[p + 2])
                    if len(rs) >= 18:
                        mr = sum(rs) / len(rs)
                        mg = sum(gs) / len(gs)
                        mb = sum(bs) / len(bs)
                        var += sum((v - mr) ** 2 for v in rs) + sum((v - mg) ** 2 for v in gs) + sum((v - mb) ** 2 for v in bs)
                        cnt += 1
            if cnt and (var / cnt) < best_var:
                best_var = var / cnt
                best_ox, best_oy = ox, oy

    # Align pivot to the chosen block grid
    grid_px = x0 + best_ox + round((px - (x0 + best_ox)) / PITCH) * PITCH
    grid_py = y0 + best_oy + round((py - (y0 + best_oy)) / PITCH) * PITCH

    half = CELL // 2
    cell = [[(0, 0, 0, 0) for _ in range(CELL)] for _ in range(CELL)]

    for cy in range(CELL):
        gy = grid_py + (cy - half) * PITCH
        for cx in range(CELL):
            gx = grid_px + (cx - half) * PITCH
            if gx < x0 - PITCH or gx > x1 or gy < y0 - PITCH or gy > y1:
                continue
            rs, gs, bs = [], [], []
            for dy in range(PITCH):
                sy = gy + dy
                if sy < 0 or sy >= h:
                    continue
                for dx in range(PITCH):
                    sx = gx + dx
                    if sx < x0 or sx > x1 or sx < 0 or sx >= w:
                        continue
                    idx = sy * w + sx
                    if fg[idx]:
                        p = idx * 3
                        rs.append(raw[p])
                        gs.append(raw[p + 1])
                        bs.append(raw[p + 2])
            # Majority opaque inside the logical pixel block
            if len(rs) >= (PITCH * PITCH) // 2:
                rs.sort()
                gs.sort()
                bs.sort()
                m = len(rs) // 2
                r, g, b = rs[m], gs[m], bs[m]
                # Snap near-black outline pixels cleanly
                if r < 22 and g < 22 and b < 26:
                    r, g, b = 8, 10, 16
                cell[cy][cx] = (r, g, b, 255)

    return clean_stray_pixels(cell)


def clean_stray_pixels(cell):
    """Drop tiny 1-2 pixel JPEG speckles disconnected from the main body/slash."""
    h = len(cell)
    w = len(cell[0])
    seen = [[False] * w for _ in range(h)]
    comps = []
    for y in range(h):
        for x in range(w):
            if cell[y][x][3] == 0 or seen[y][x]:
                continue
            q = deque([(x, y)])
            seen[y][x] = True
            pts = []
            while q:
                cx, cy = q.popleft()
                pts.append((cx, cy))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if dx == 0 and dy == 0:
                            continue
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < w and 0 <= ny < h and not seen[ny][nx] and cell[ny][nx][3] > 0:
                            seen[ny][nx] = True
                            q.append((nx, ny))
            comps.append(pts)

    out = [row[:] for row in cell]
    for pts in comps:
        if len(pts) <= 2:
            for x, y in pts:
                out[y][x] = (0, 0, 0, 0)
    return out


def synthesize_walk_frame(idle_cell, step_side, reach=6, bob_mag=1):
    """
    Create a crisp walk-stride frame from the idle cell.
    step_side = -1: upper/left boot forward; step_side = +1: lower/right boot forward.
    """
    h = len(idle_cell)
    w = len(idle_cell[0])
    bob_y = (bob_mag if step_side > 0 else -bob_mag) if bob_mag else 0
    out = [[(0, 0, 0, 0) for _ in range(w)] for _ in range(h)]

    OUTLINE = (8, 10, 16, 255)
    DARK_BLUE = (22, 42, 88, 255)
    MID_BLUE = (36, 72, 148, 255)
    HI_BLUE = (72, 118, 204, 255)

    def draw_boot(cx, cy):
        pts = [
            (0, -2, OUTLINE), (1, -2, OUTLINE), (2, -2, OUTLINE), (3, -2, OUTLINE), (4, -2, OUTLINE),
            (-1, -1, OUTLINE), (0, -1, DARK_BLUE), (1, -1, MID_BLUE), (2, -1, HI_BLUE), (3, -1, MID_BLUE), (4, -1, DARK_BLUE), (5, -1, OUTLINE),
            (-1,  0, OUTLINE), (0,  0, DARK_BLUE), (1,  0, MID_BLUE), (2,  0, HI_BLUE), (3,  0, MID_BLUE), (4,  0, MID_BLUE), (5,  0, OUTLINE),
            (-1,  1, OUTLINE), (0,  1, DARK_BLUE), (1,  1, DARK_BLUE), (2,  1, MID_BLUE), (3,  1, DARK_BLUE), (4,  1, DARK_BLUE), (5,  1, OUTLINE),
            (0,  2, OUTLINE), (1,  2, OUTLINE), (2,  2, OUTLINE), (3,  2, OUTLINE), (4,  2, OUTLINE),
        ]
        for dx, dy, col in pts:
            tx = cx + dx
            ty = cy + dy
            if 0 <= tx < w and 0 <= ty < h:
                out[ty][tx] = col

    half_w = w // 2
    half_h = h // 2
    if step_side < 0:
        draw_boot(half_w + reach, half_h - 3)
    else:
        draw_boot(half_w + reach, half_h + 3)

    for y in range(h):
        sy = y - bob_y
        if 0 <= sy < h:
            for x in range(w):
                px = idle_cell[sy][x]
                if px[3] > 0:
                    out[y][x] = px
    return out


def synthesize_walk_frames(idle_cell):
    """Return 4 walk-stride keyframes: [walkA1 (passing L), walkA2 (peak L), walkB1 (passing R), walkB2 (peak R)]."""
    return [
        synthesize_walk_frame(idle_cell, -1, reach=3, bob_mag=0),
        synthesize_walk_frame(idle_cell, -1, reach=6, bob_mag=1),
        synthesize_walk_frame(idle_cell,  1, reach=3, bob_mag=0),
        synthesize_walk_frame(idle_cell,  1, reach=6, bob_mag=1),
    ]


def epx_2x(img):
    """Scale2x (EPX) pixel-art upscaler preserving crisp 1px outlines."""
    h = len(img)
    w = len(img[0])
    out = [[(0, 0, 0, 0) for _ in range(w * 2)] for _ in range(h * 2)]

    def at(x, y):
        if 0 <= x < w and 0 <= y < h:
            return img[y][x]
        return (0, 0, 0, 0)

    for y in range(h):
        for x in range(w):
            p = img[y][x]
            a = at(x, y - 1)
            b = at(x + 1, y)
            c = at(x - 1, y)
            d = at(x, y + 1)
            if a != d and c != b:
                p0 = a if c == a else p
                p1 = b if a == b else p
                p2 = c if c == d else p
                p3 = d if d == b else p
            else:
                p0 = p1 = p2 = p3 = p
            out[y * 2][x * 2] = p0
            out[y * 2][x * 2 + 1] = p1
            out[y * 2 + 1][x * 2] = p2
            out[y * 2 + 1][x * 2 + 1] = p3
    return out


def rot90_cw(img):
    h = len(img)
    w = len(img[0])
    return [[img[h - 1 - x][y] for x in range(h)] for y in range(w)]


def rot180(img):
    return rot90_cw(rot90_cw(img))


def rot270_cw(img):
    return rot90_cw(rot180(img))


def rot45_cw_rotsprite(img):
    """
    RotSprite-style 45-degree clockwise rotation:
    2x EPX twice (72 -> 144 -> 288), nearest-neighbor +45 deg rotation,
    then 4x4 mode-color downsample back to 72x72.
    """
    up = epx_2x(epx_2x(img))
    uh = len(up)
    uw = len(up[0])
    cx = (uw - 1) / 2.0
    cy = (uh - 1) / 2.0
    # Canvas +y points down, so +45 deg CW rotates screen-space vectors (x,y) by +pi/4:
    # inverse mapping from dst(x,y) to src(sx,sy) rotates by -pi/4.
    cos_a = math.cos(-math.pi / 4.0)
    sin_a = math.sin(-math.pi / 4.0)

    rot = [[(0, 0, 0, 0) for _ in range(uw)] for _ in range(uh)]
    for y in range(uh):
        dy = y - cy
        for x in range(uw):
            dx = x - cx
            sx = int(round(cx + dx * cos_a - dy * sin_a))
            sy = int(round(cy + dx * sin_a + dy * cos_a))
            if 0 <= sx < uw and 0 <= sy < uh:
                rot[y][x] = up[sy][sx]

    h = len(img)
    w = len(img[0])
    out = [[(0, 0, 0, 0) for _ in range(w)] for _ in range(h)]
    for y in range(h):
        for x in range(w):
            cols = []
            for dy in range(4):
                for dx in range(4):
                    p = rot[y * 4 + dy][x * 4 + dx]
                    if p[3] > 0:
                        cols.append(p)
            if len(cols) >= 7:
                # Pick the most frequent opaque color in the 4x4 block (preserves crisp outlines)
                counts = Counter(cols)
                # Slightly favor dark outline pixels if tied/dominant edge
                best = counts.most_common(1)[0][0]
                out[y][x] = best
    return out


def encode_png(w, h, rgba_rows):
    """Encode an RGBA image (list of rows of (r,g,b,a)) to PNG bytes."""
    def chunk(tag, data):
        body = tag + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    scanlines = bytearray()
    for row in rgba_rows:
        scanlines.append(0)
        for r, g, b, a in row:
            scanlines.extend((r, g, b, a))
    idat = zlib.compress(bytes(scanlines), level=9)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


def split_projection_valley(counts, lo, hi):
    """Find the index in [lo, hi) with minimal foreground count (closest to middle on ties)."""
    mid = (lo + hi) / 2.0
    best_i = int(mid)
    best_score = (1 << 60, 1e9)
    for i in range(max(1, lo), min(len(counts) - 1, hi)):
        score = (counts[i], abs(i - mid))
        if score < best_score:
            best_score = score
            best_i = i
    return best_i


def _grid_boxes_3x2(w, h, fg):
    """Split a 3x2 sheet into 6 (x0, x1, y0, y1) bounding regions via projection valleys."""
    row_counts = [sum(fg[y * w:(y + 1) * w]) for y in range(h)]
    split_y = split_projection_valley(row_counts, int(h * 0.35), int(h * 0.65))
    boxes = []
    for ry0, ry1 in ((0, split_y), (split_y, h)):
        col_counts = [0] * w
        for y in range(ry0, ry1):
            base = y * w
            for x in range(w):
                if fg[base + x]:
                    col_counts[x] += 1
        sx1 = split_projection_valley(col_counts, int(w * 0.22), int(w * 0.44))
        sx2 = split_projection_valley(col_counts, int(w * 0.56), int(w * 0.78))
        boxes.extend([(0, sx1, ry0, ry1), (sx1, sx2, ry0, ry1), (sx2, w, ry0, ry1)])
    return boxes


def _extract_box_info(w, h, fg, box, label, min_keep_floor=25):
    """Filter JPEG speckles in one region and return its bounding box + blended anchor."""
    x0, x1, y0, y1 = box
    sub_w = max(1, x1 - x0)
    sub_h = max(1, y1 - y0)
    seen = bytearray(sub_w * sub_h)
    comps = []
    for ly in range(sub_h):
        sy = y0 + ly
        for lx in range(sub_w):
            sx = x0 + lx
            s_idx = sy * w + sx
            l_idx = ly * sub_w + lx
            if not fg[s_idx] or seen[l_idx]:
                continue
            q = deque([(lx, ly)])
            seen[l_idx] = 1
            pts = []
            while q:
                cx, cy = q.popleft()
                pts.append((x0 + cx, y0 + cy))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if dx == 0 and dy == 0:
                            continue
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < sub_w and 0 <= ny < sub_h:
                            nl = ny * sub_w + nx
                            if not seen[nl] and fg[(y0 + ny) * w + (x0 + nx)]:
                                seen[nl] = 1
                                q.append((nx, ny))
            comps.append(pts)

    if not comps:
        raise RuntimeError(f"{label}: empty cell box {box}")
    max_len = max(len(c) for c in comps)
    min_keep = max(min_keep_floor, int(max_len * 0.005))
    kept = []
    for c in comps:
        if len(c) < min_keep:
            for gx, gy in c:
                fg[gy * w + gx] = 0
        else:
            kept.extend(c)
    if not kept:
        raise RuntimeError(f"{label}: all pixels filtered in {box}")

    xs = sorted(p[0] for p in kept)
    ys = sorted(p[1] for p in kept)
    fx0, fx1 = xs[0], xs[-1]
    fy0, fy1 = ys[0], ys[-1]
    bw = fx1 - fx0 + 1
    bh = fy1 - fy0 + 1
    med_x = xs[len(xs) // 2]
    med_y = ys[len(ys) // 2]
    anc_x = 0.5 * med_x + 0.5 * ((fx0 + fx1) / 2.0)
    anc_y = 0.5 * med_y + 0.5 * ((fy0 + fy1) / 2.0)
    return (fx0, fx1, fy0, fy1, bw, bh, anc_x, anc_y)


def _downsample_box_to_cell(w, h, raw, fg, info, cell_size, scale, label, col_idx=0):
    """Median-downsample a segmented foreground box into a square cell_size RGBA grid."""
    fx0, fx1, fy0, fy1, _, _, anc_x, anc_y = info
    half = cell_size / 2.0
    cell = [[(0, 0, 0, 0) for _ in range(cell_size)] for _ in range(cell_size)]
    for cy in range(cell_size):
        ry0 = anc_y + (cy - half) / scale
        ry1 = anc_y + (cy + 1 - half) / scale
        if ry1 <= fy0 or ry0 > fy1:
            continue
        sy0 = max(fy0, int(ry0))
        sy1 = min(fy1 + 1, max(sy0 + 1, int(ry1)))
        for cx in range(cell_size):
            rx0 = anc_x + (cx - half) / scale
            rx1 = anc_x + (cx + 1 - half) / scale
            if rx1 <= fx0 or rx0 > fx1:
                continue
            sx0 = max(fx0, int(rx0))
            sx1 = min(fx1 + 1, max(sx0 + 1, int(rx1)))
            tot = 0
            fg_cols = []
            non_out = []
            out_cnt = 0
            for sy in range(sy0, sy1):
                row_i = sy * w
                for sx in range(sx0, sx1):
                    tot += 1
                    idx = row_i + sx
                    if fg[idx]:
                        p = idx * 3
                        r, g, b = raw[p], raw[p + 1], raw[p + 2]
                        fg_cols.append((r, g, b))
                        if max(r, g, b) < 34:
                            out_cnt += 1
                        else:
                            non_out.append((r, g, b))
            if tot and len(fg_cols) >= tot * 0.45:
                if out_cnt >= len(fg_cols) * 0.28:
                    cell[cy][cx] = (8, 10, 16, 255)
                else:
                    pool = non_out if non_out else fg_cols
                    rs = sorted(c[0] for c in pool)
                    gs = sorted(c[1] for c in pool)
                    bs = sorted(c[2] for c in pool)
                    m = len(pool) // 2
                    cell[cy][cx] = (rs[m], gs[m], bs[m], 255)
    cell = clean_stray_pixels(cell)
    for y in range(cell_size):
        for x in range(cell_size):
            if cell[y][x][3] > 0 and (x == 0 or x == cell_size - 1 or y == 0 or y == cell_size - 1):
                print(f"warning: {label} col {col_idx} touches cell border at ({x},{y})", file=sys.stderr)
    return cell


def _build_8dir_sheet(east_cols, cell_size):
    """Expand a list of East-facing columns into an 8-direction PNG + sheet array."""
    se_cols = [rot45_cw_rotsprite(c) for c in east_cols]
    rows_8 = [
        east_cols,
        se_cols,
        [rot90_cw(c) for c in east_cols],
        [rot90_cw(c) for c in se_cols],
        [rot180(c) for c in east_cols],
        [rot180(c) for c in se_cols],
        [rot270_cw(c) for c in east_cols],
        [rot270_cw(c) for c in se_cols],
    ]
    cols_n = len(east_cols)
    sheet_w = cell_size * cols_n
    sheet_h = cell_size * 8
    sheet = [[(0, 0, 0, 0) for _ in range(sheet_w)] for _ in range(sheet_h)]
    for ri, row_cells in enumerate(rows_8):
        for ci, cell in enumerate(row_cells):
            oy = ri * cell_size
            ox = ci * cell_size
            for y in range(cell_size):
                sheet[oy + y][ox:ox + cell_size] = cell[y]
    return encode_png(sheet_w, sheet_h, sheet), sheet, sheet_w, sheet_h


def _grid_boxes_2x2(w, h, fg):
    """Split a 2x2 sheet into [TL, TR, BL, BR] bounding regions via projection valleys."""
    row_counts = [sum(fg[y * w:(y + 1) * w]) for y in range(h)]
    split_y = split_projection_valley(row_counts, int(h * 0.35), int(h * 0.65))
    boxes = []
    for ry0, ry1 in ((0, split_y), (split_y, h)):
        col_counts = [0] * w
        for y in range(ry0, ry1):
            base = y * w
            for x in range(w):
                if fg[base + x]:
                    col_counts[x] += 1
        split_x = split_projection_valley(col_counts, int(w * 0.35), int(w * 0.65))
        boxes.extend([(0, split_x, ry0, ry1), (split_x, w, ry0, ry1)])
    return boxes


def _fg_area(w, fg, info):
    """Count segmented foreground pixels inside an extracted bounding box."""
    fx0, fx1, fy0, fy1 = info[0], info[1], info[2], info[3]
    total = 0
    for y in range(fy0, fy1 + 1):
        row = y * w
        for x in range(fx0, fx1 + 1):
            if fg[row + x]:
                total += 1
    return total


def compile_enemy_3x2(src_path, cell_size, idle_target_px, etype=None, walk_override=None):
    """Compile a 3x2 East-facing enemy animation sheet into an 8-dir x 6-col sheet."""
    w, h, raw = decode_rgb(src_path)
    global BG_TOL
    prev_tol = BG_TOL
    BG_TOL = 28
    try:
        fg = border_flood_mask(w, h, raw)
    finally:
        BG_TOL = prev_tol

    boxes = ENEMY_FRAME_OVERRIDES.get(etype) or _grid_boxes_3x2(w, h, fg)
    frame_infos = [_extract_box_info(w, h, fg, b, etype or src_path) for b in boxes]

    idle_bw, idle_bh = frame_infos[0][4], frame_infos[0][5]
    max_any_dim = max(max(fi[4], fi[5]) for fi in frame_infos)
    scale = idle_target_px / max(idle_bw, idle_bh)
    max_allowed = cell_size - 6
    if max_any_dim * scale > max_allowed:
        scale = max_allowed / max_any_dim

    east_cols = [
        _downsample_box_to_cell(w, h, raw, fg, fi, cell_size, scale, etype or src_path, ci)
        for ci, fi in enumerate(frame_infos)
    ]

    if walk_override:
        bw, bh, braw, bfg, walk_infos = walk_override
        orig_area = _fg_area(w, fg, frame_infos[0])
        target_area = orig_area * (scale ** 2)
        for idx_walk, fi in enumerate(walk_infos):
            fx0, fx1, fy0, fy1, wbw, wbh, _, _ = fi
            w_area = _fg_area(bw, bfg, fi)
            w_scale = min(math.sqrt(target_area / max(1, w_area)), max_allowed / max(wbw, wbh))
            # Median-heavy anchor keeps torso steady even when claws/tails extend outward.
            xs, ys = [], []
            for y in range(fy0, fy1 + 1):
                row = y * bw
                for x in range(fx0, fx1 + 1):
                    if bfg[row + x]:
                        xs.append(x)
                        ys.append(y)
            xs.sort()
            ys.sort()
            med_x = xs[len(xs) // 2]
            med_y = ys[len(ys) // 2]
            anc_x = 0.75 * med_x + 0.25 * ((fx0 + fx1) / 2.0)
            anc_y = 0.75 * med_y + 0.25 * ((fy0 + fy1) / 2.0)
            anchored = (fx0, fx1, fy0, fy1, wbw, wbh, anc_x, anc_y)
            east_cols[1 + idx_walk] = _downsample_box_to_cell(
                bw, bh, braw, bfg, anchored, cell_size, w_scale,
                f"{etype or src_path}_walk", 1 + idx_walk,
            )

    return _build_8dir_sheet(east_cols, cell_size)


def compile_enemy_corpses_3x2(src_path):
    """Cut a single 3x2 sheet of all 6 Tyranid corpses into 6 8-dir x 1-col sheets."""
    w, h, raw = decode_rgb(src_path)
    global BG_TOL
    prev_tol = BG_TOL
    BG_TOL = 28
    try:
        fg = border_flood_mask(w, h, raw)
    finally:
        BG_TOL = prev_tol

    boxes = _grid_boxes_3x2(w, h, fg)
    out = []
    for box, (etype, cell_size, target_px) in zip(boxes, ENEMY_CORPSE_SPECS):
        info = _extract_box_info(w, h, fg, box, f"corpse_{etype}", min_keep_floor=18)
        bw, bh = info[4], info[5]
        scale = min(target_px / max(bw, bh), (cell_size - 6) / max(bw, bh))
        cell = _downsample_box_to_cell(w, h, raw, fg, info, cell_size, scale, f"corpse_{etype}", 0)
        epng, esheet, esw, esh = _build_8dir_sheet([cell], cell_size)
        out.append((etype, cell_size, epng, esheet, esw, esh))
    return out


def _grid_boxes_4x2(w, h, fg):
    """Split a 4x2 sheet into 8 (x0, x1, y0, y1) bounding regions via projection valleys."""
    row_counts = [sum(fg[y * w:(y + 1) * w]) for y in range(h)]
    split_y = split_projection_valley(row_counts, int(h * 0.35), int(h * 0.65))
    boxes = []
    for ry0, ry1 in ((0, split_y), (split_y, h)):
        col_counts = [0] * w
        for y in range(ry0, ry1):
            base = y * w
            for x in range(w):
                if fg[base + x]:
                    col_counts[x] += 1
        sx1 = split_projection_valley(col_counts, int(w * 0.16), int(w * 0.34))
        sx2 = split_projection_valley(col_counts, int(w * 0.41), int(w * 0.59))
        sx3 = split_projection_valley(col_counts, int(w * 0.66), int(w * 0.84))
        boxes.extend([(0, sx1, ry0, ry1), (sx1, sx2, ry0, ry1), (sx2, sx3, ry0, ry1), (sx3, w, ry0, ry1)])
    return boxes


def _cell_blue_bounds(cell):
    """Return (bx0, bx1, by0, by1, bh, by_mid) of cobalt-blue power armor inside an RGBA cell."""
    pts = []
    all_pts = []
    for y, row in enumerate(cell):
        for x, (r, g, b, a) in enumerate(row):
            if a > 0:
                all_pts.append((x, y))
                if b > r + 25 and b > 65:
                    pts.append((x, y))
    if len(pts) < 20:
        pts = all_pts
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    bx0, bx1 = min(xs), max(xs)
    by0, by1 = min(ys), max(ys)
    return (bx0, bx1, by0, by1, by1 - by0 + 1, (by0 + by1) / 2.0)


def _raw_box_armor_info(w, h, raw, fg, box, label, min_keep_floor=14):
    """Filter speckles inside box and return full fg bbox + cobalt-blue armor bounds."""
    x0, x1, y0, y1 = box
    sub_w = max(1, x1 - x0)
    sub_h = max(1, y1 - y0)
    seen = bytearray(sub_w * sub_h)
    comps = []
    for ly in range(sub_h):
        sy = y0 + ly
        for lx in range(sub_w):
            sx = x0 + lx
            s_idx = sy * w + sx
            l_idx = ly * sub_w + lx
            if not fg[s_idx] or seen[l_idx]:
                continue
            q = deque([(lx, ly)])
            seen[l_idx] = 1
            pts = []
            while q:
                cx, cy = q.popleft()
                pts.append((x0 + cx, y0 + cy))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if dx == 0 and dy == 0:
                            continue
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < sub_w and 0 <= ny < sub_h:
                            nl = ny * sub_w + nx
                            if not seen[nl] and fg[(y0 + ny) * w + (x0 + nx)]:
                                seen[nl] = 1
                                q.append((nx, ny))
            comps.append(pts)
    if not comps:
        raise RuntimeError(f"{label}: empty box {box}")
    max_len = max(len(c) for c in comps)
    min_keep = max(min_keep_floor, int(max_len * 0.004))
    kept = []
    for c in comps:
        if len(c) < min_keep:
            for gx, gy in c:
                fg[gy * w + gx] = 0
        else:
            kept.extend(c)
    if not kept:
        raise RuntimeError(f"{label}: all pixels filtered in {box}")
    xs = [p[0] for p in kept]
    ys = [p[1] for p in kept]
    fx0, fx1 = min(xs), max(xs)
    fy0, fy1 = min(ys), max(ys)
    blue = []
    for px, py in kept:
        i = (py * w + px) * 3
        r, g, b = raw[i], raw[i + 1], raw[i + 2]
        if b > r + 25 and b > 65:
            blue.append((px, py))
    if len(blue) < 20:
        blue = kept
    bxs = [p[0] for p in blue]
    bys = [p[1] for p in blue]
    bx0, bx1 = min(bxs), max(bxs)
    by0, by1 = min(bys), max(bys)
    return (fx0, fx1, fy0, fy1, fx1 - fx0 + 1, fy1 - fy0 + 1,
            bx0, bx1, by0, by1, by1 - by0 + 1, (by0 + by1) / 2.0)


def _downsample_anchored_box(w, raw, fg, info, cell_size, scale, target_bx0, target_bymid, label, col_idx=0):
    """Downsample a box locking blue-armor left edge & vertical center while preventing cell-border clipping."""
    fx0, fx1, fy0, fy1, bw, bh, bx0, bx1, by0, by1, _, by_mid = info
    half = cell_size / 2.0
    use_scale = min(scale, (cell_size - 3.0) / max(1, bw, bh))
    anc_x = bx0 + (half - target_bx0) / use_scale
    anc_y = by_mid + (half - target_bymid) / use_scale
    # Shift minimally inward only if wide slash arcs or sparks would otherwise touch border
    min_cx = half + (fx0 - anc_x) * use_scale
    max_cx = half + (fx1 - anc_x) * use_scale
    if max_cx > cell_size - 2.0:
        anc_x += (max_cx - (cell_size - 2.0)) / use_scale
    elif min_cx < 1.0:
        anc_x -= (1.0 - min_cx) / use_scale
    min_cy = half + (fy0 - anc_y) * use_scale
    max_cy = half + (fy1 - anc_y) * use_scale
    if max_cy > cell_size - 2.0:
        anc_y += (max_cy - (cell_size - 2.0)) / use_scale
    elif min_cy < 1.0:
        anc_y -= (1.0 - min_cy) / use_scale
    anc_info = (fx0, fx1, fy0, fy1, bw, bh, anc_x, anc_y)
    return _downsample_box_to_cell(w, len(raw) // (w * 3), raw, fg, anc_info, cell_size, use_scale, label, col_idx)


def compile_marine_dead_1x3(src_path, cell_size=84, inb_path=None):
    """Compile the 1x3 dead marine strip interleaved with Row 1 of marine_inbetweens_melee_dead.jpg into 8x6."""
    w, h, raw = decode_rgb(src_path)
    global BG_TOL
    prev_tol = BG_TOL
    BG_TOL = 28
    try:
        fg = border_flood_mask(w, h, raw)
    finally:
        BG_TOL = prev_tol

    col_counts = [sum(fg[y * w + x] for y in range(h)) for x in range(w)]
    sx1 = split_projection_valley(col_counts, int(w * 0.22), int(w * 0.44))
    sx2 = split_projection_valley(col_counts, int(w * 0.56), int(w * 0.78))
    boxes = [(0, sx1, 0, h), (sx1, sx2, 0, h), (sx2, w, 0, h)]

    orig_infos = [_raw_box_armor_info(w, h, raw, fg, b, f"marineDead_{ci}") for ci, b in enumerate(boxes)]
    max_any_dim = max(max(fi[4], fi[5]) for fi in orig_infos)
    # Match live Ultramarine shoulder-to-shoulder torso scale (~35px, accounting for col 0 spark)
    orig_scale = min(41.0 / max(1, orig_infos[0][5]), (cell_size - 6) / max(1, max_any_dim))

    def to_centered_cell(sw, sh, sraw, sfg, sinfo, sc, ci):
        fx0, fx1, fy0, fy1, bw, bh = sinfo[:6]
        half = cell_size / 2.0
        # Center on blue armor + body midpoint, clamped safely inside margin
        bx0, bx1, by0, by1 = sinfo[6], sinfo[7], sinfo[8], sinfo[9]
        anc_x = 0.5 * ((bx0 + bx1) / 2.0) + 0.5 * ((fx0 + fx1) / 2.0)
        anc_y = 0.5 * ((by0 + by1) / 2.0) + 0.5 * ((fy0 + fy1) / 2.0)
        max_cx = half + (fx1 - anc_x) * sc
        min_cx = half + (fx0 - anc_x) * sc
        if max_cx > cell_size - 2.0:
            anc_x += (max_cx - (cell_size - 2.0)) / sc
        elif min_cx < 1.0:
            anc_x -= (1.0 - min_cx) / sc
        max_cy = half + (fy1 - anc_y) * sc
        min_cy = half + (fy0 - anc_y) * sc
        if max_cy > cell_size - 2.0:
            anc_y += (max_cy - (cell_size - 2.0)) / sc
        elif min_cy < 1.0:
            anc_y -= (1.0 - min_cy) / sc
        return _downsample_box_to_cell(sw, sh, sraw, sfg, (fx0, fx1, fy0, fy1, bw, bh, anc_x, anc_y),
                                       cell_size, sc, "marineDead", ci)

    c_hit = to_centered_cell(w, h, raw, fg, orig_infos[0], orig_scale, 0)
    c_dead = to_centered_cell(w, h, raw, fg, orig_infos[2], orig_scale, 4)

    if inb_path and os.path.exists(inb_path):
        iw, ih, iraw = decode_rgb(inb_path)
        prev_tol = BG_TOL
        BG_TOL = 28
        try:
            ifg = border_flood_mask(iw, ih, iraw)
        finally:
            BG_TOL = prev_tol
        iboxes = MARINE_INB_OVERRIDES.get("melee_dead") or _grid_boxes_4x2(iw, ih, ifg)
        r1_infos = [_raw_box_armor_info(iw, ih, iraw, ifg, iboxes[4 + k], f"marineDead_inb_{k}") for k in range(4)]
        inb_scale = min(
            orig_scale * (orig_infos[0][10] / max(1, r1_infos[0][10])),
            (cell_size - 6) / max(max(fi[4], fi[5]) for fi in r1_infos),
        )
        c_stagger = to_centered_cell(iw, ih, iraw, ifg, r1_infos[0], inb_scale, 1)
        c_buckle = to_centered_cell(iw, ih, iraw, ifg, r1_infos[1], inb_scale, 2)
        c_impact = to_centered_cell(iw, ih, iraw, ifg, r1_infos[2], inb_scale, 3)
        c_settled = to_centered_cell(iw, ih, iraw, ifg, r1_infos[3], inb_scale, 5)
        east_cols = [c_hit, c_stagger, c_buckle, c_impact, c_dead, c_settled]
    else:
        c_fall = to_centered_cell(w, h, raw, fg, orig_infos[1], orig_scale, 1)
        east_cols = [c_hit, c_fall, c_dead]

    png_bytes, sheet, sheet_w, sheet_h = _build_8dir_sheet(east_cols, cell_size)
    return png_bytes, sheet, sheet_w, sheet_h, len(east_cols)


def compile_marine_2x2(src_path, key, cell_size=84, inb_path=None):
    """Compile a 2x2 East-facing marine firearm sheet (plus 4x2 in-betweens) into 8x12 (or 8x6)."""
    w, h, raw = decode_rgb(src_path)
    global BG_TOL
    prev_tol = BG_TOL
    BG_TOL = 28
    try:
        fg = border_flood_mask(w, h, raw)
    finally:
        BG_TOL = prev_tol

    boxes = MARINE_FRAME_OVERRIDES.get(key)
    if not boxes:
        row_counts = [sum(fg[y * w:(y + 1) * w]) for y in range(h)]
        split_y = split_projection_valley(row_counts, int(h * 0.35), int(h * 0.65))
        boxes = []
        for ry0, ry1 in ((0, split_y), (split_y, h)):
            col_counts = [0] * w
            for y in range(ry0, ry1):
                base = y * w
                for x in range(w):
                    if fg[base + x]:
                        col_counts[x] += 1
            split_x = split_projection_valley(col_counts, int(w * 0.35), int(w * 0.65))
            boxes.extend([(0, split_x, ry0, ry1), (split_x, w, ry0, ry1)])

    frame_infos = []
    for x0, x1, y0, y1 in boxes:
        sub_w = max(1, x1 - x0)
        sub_h = max(1, y1 - y0)
        seen = bytearray(sub_w * sub_h)
        comps = []
        for ly in range(sub_h):
            sy = y0 + ly
            for lx in range(sub_w):
                sx = x0 + lx
                s_idx = sy * w + sx
                l_idx = ly * sub_w + lx
                if not fg[s_idx] or seen[l_idx]:
                    continue
                q = deque([(lx, ly)])
                seen[l_idx] = 1
                pts = []
                while q:
                    cx, cy = q.popleft()
                    pts.append((x0 + cx, y0 + cy))
                    for dy in (-1, 0, 1):
                        for dx in (-1, 0, 1):
                            if dx == 0 and dy == 0:
                                continue
                            nx, ny = cx + dx, cy + dy
                            if 0 <= nx < sub_w and 0 <= ny < sub_h:
                                nl = ny * sub_w + nx
                                if not seen[nl] and fg[(y0 + ny) * w + (x0 + nx)]:
                                    seen[nl] = 1
                                    q.append((nx, ny))
                comps.append(pts)

        if not comps:
            raise RuntimeError(f"{key}: empty quadrant {(x0, x1, y0, y1)} in {src_path}")
        kept = []
        for c in comps:
            if len(c) < 10:
                for gx, gy in c:
                    fg[gy * w + gx] = 0
            else:
                kept.extend(c)
        if not kept:
            raise RuntimeError(f"{key}: all pixels filtered in {(x0, x1, y0, y1)}")

        xs = [p[0] for p in kept]
        ys = [p[1] for p in kept]
        fx0, fx1 = min(xs), max(xs)
        fy0, fy1 = min(ys), max(ys)
        bw = fx1 - fx0 + 1
        bh = fy1 - fy0 + 1
        # Left 42% of pixels anchors backpack + pauldrons vertically, ignoring flying shells/muzzle flashes.
        core_x_lim = fx0 + int(bw * 0.42)
        core_ys = [py for (px, py) in kept if px <= core_x_lim]
        ty0, ty1 = min(core_ys), max(core_ys)
        torso_h = ty1 - ty0 + 1
        anc_y = (ty0 + ty1) / 2.0
        frame_infos.append((fx0, fx1, fy0, fy1, bw, bh, torso_h, anc_y))

    # Align torso shoulder height & backpack offset to marineChainsword (35px tall, backpack 16px left of center).
    idle_torso_h = frame_infos[0][6]
    scale = 35.0 / idle_torso_h
    half = cell_size / 2.0
    target_left = [half - 16.0, half - 16.5, half - 18.0, half - 16.0]
    for ci, fi in enumerate(frame_infos):
        avail = (cell_size - 3.0) - target_left[ci]
        if fi[4] * scale > avail:
            scale = min(scale, avail / fi[4])

    base_4 = []
    for ci, (fx0, fx1, fy0, fy1, bw, bh, torso_h, anc_y) in enumerate(frame_infos):
        anc_x = fx0 + (half - target_left[ci]) / scale
        cell = [[(0, 0, 0, 0) for _ in range(cell_size)] for _ in range(cell_size)]
        for cy in range(cell_size):
            ry0 = anc_y + (cy - half) / scale
            ry1 = anc_y + (cy + 1 - half) / scale
            if ry1 <= fy0 or ry0 > fy1:
                continue
            sy0 = max(fy0, int(ry0))
            sy1 = min(fy1 + 1, max(sy0 + 1, int(ry1)))
            for cx in range(cell_size):
                rx0 = anc_x + (cx - half) / scale
                rx1 = anc_x + (cx + 1 - half) / scale
                if rx1 <= fx0 or rx0 > fx1:
                    continue
                sx0 = max(fx0, int(rx0))
                sx1 = min(fx1 + 1, max(sx0 + 1, int(rx1)))
                tot = 0
                fg_cols = []
                non_out = []
                out_cnt = 0
                for sy in range(sy0, sy1):
                    row_i = sy * w
                    for sx in range(sx0, sx1):
                        tot += 1
                        idx = row_i + sx
                        if fg[idx]:
                            p = idx * 3
                            r, g, b = raw[p], raw[p + 1], raw[p + 2]
                            fg_cols.append((r, g, b))
                            if max(r, g, b) < 34:
                                out_cnt += 1
                            else:
                                non_out.append((r, g, b))
                if tot and len(fg_cols) >= tot * 0.45:
                    if out_cnt >= len(fg_cols) * 0.28:
                        cell[cy][cx] = (8, 10, 16, 255)
                    else:
                        pool = non_out if non_out else fg_cols
                        rs = sorted(c[0] for c in pool)
                        gs = sorted(c[1] for c in pool)
                        bs = sorted(c[2] for c in pool)
                        m = len(pool) // 2
                        cell[cy][cx] = (rs[m], gs[m], bs[m], 255)
        cell = clean_stray_pixels(cell)
        for y in range(cell_size):
            for x in range(cell_size):
                if cell[y][x][3] > 0 and (x == 0 or x == cell_size - 1 or y == 0 or y == cell_size - 1):
                    print(f"warning: {key} col {ci} touches cell border at ({x},{y})", file=sys.stderr)
        base_4.append(cell)

    f_idle, f_fire, f_recoil, f_reload = base_4
    wA1, wA2, wB1, wB2 = synthesize_walk_frames(f_idle)
    if inb_path and os.path.exists(inb_path):
        iw, ih, iraw = decode_rgb(inb_path)
        prev_tol = BG_TOL
        BG_TOL = 28
        try:
            ifg = border_flood_mask(iw, ih, iraw)
        finally:
            BG_TOL = prev_tol
        iboxes = MARINE_INB_OVERRIDES.get("firearms") or _grid_boxes_4x2(iw, ih, ifg)
        row_off = 0 if key == "marineBolter" else 4
        r_infos = [_raw_box_armor_info(iw, ih, iraw, ifg, iboxes[row_off + k], f"{key}_inb_{k}") for k in range(4)]
        idle_bx0, _, _, _, idle_bh, idle_bymid = _cell_blue_bounds(f_idle)
        inb_bh = sorted(fi[10] for fi in r_infos)[1]
        inb_scale = idle_bh / max(1, inb_bh)
        kick_x = (-1.0, -1.5, 0.0, 0.0)
        inb_4 = [
            _downsample_anchored_box(
                iw, iraw, ifg, r_infos[k], cell_size, inb_scale,
                idle_bx0 + kick_x[k], idle_bymid, key, col_idx=6 + k,
            )
            for k in range(4)
        ]
        f_fire2, f_recoil2, f_reload1, f_reload3 = inb_4
        east_cols = [
            f_idle, wA1, wA2, wB1, wB2,
            f_fire, f_fire2, f_recoil, f_recoil2, f_reload1, f_reload, f_reload3,
        ]
    else:
        east_cols = [f_idle, wA2, wB2, f_fire, f_recoil, f_reload]

    png_bytes, sheet, sheet_w, sheet_h = _build_8dir_sheet(east_cols, cell_size)
    return png_bytes, sheet, sheet_w, sheet_h, cell_size, len(east_cols)


def compile_ui_crest(src_path, max_w=384, max_h=120):
    """Compile the magenta-keyed 40k crest into a despilled Retina transparent RGBA PNG."""
    w, h, raw = decode_rgb(src_path)
    n = w * h

    # Flood-fill outer background + enclosed magenta pockets between collar & skull.
    bg = bytearray(n)
    q = deque()

    def is_bg_px(idx):
        p = idx * 3
        r, g, b = raw[p], raw[p + 1], raw[p + 2]
        return (min(r, b) - g) >= 58

    for y in range(h):
        row = y * w
        for x in range(w):
            idx = row + x
            if x == 0 or x == w - 1 or y == 0 or y == h - 1:
                if not bg[idx] and is_bg_px(idx):
                    bg[idx] = 1
                    q.append((x, y))
            elif is_bg_px(idx) and (min(raw[idx * 3], raw[idx * 3 + 2]) - raw[idx * 3 + 1]) >= 95:
                bg[idx] = 1
                q.append((x, y))

    while q:
        x, y = q.popleft()
        if x > 0:
            ni = y * w + (x - 1)
            if not bg[ni] and is_bg_px(ni):
                bg[ni] = 1
                q.append((x - 1, y))
        if x + 1 < w:
            ni = y * w + (x + 1)
            if not bg[ni] and is_bg_px(ni):
                bg[ni] = 1
                q.append((x + 1, y))
        if y > 0:
            ni = (y - 1) * w + x
            if not bg[ni] and is_bg_px(ni):
                bg[ni] = 1
                q.append((x, y - 1))
        if y + 1 < h:
            ni = (y + 1) * w + x
            if not bg[ni] and is_bg_px(ni):
                bg[ni] = 1
                q.append((x, y + 1))

    # Build straight RGBA + despill magenta fringe on edge pixels touching bg.
    rgba = bytearray(n * 4)
    for idx in range(n):
        if bg[idx]:
            continue
        p = idx * 3
        r, g, b = raw[p], raw[p + 1], raw[p + 2]
        mg = min(r, b) - g
        y = idx // w
        x = idx - y * w
        near_bg = (
            (x > 0 and bg[idx - 1]) or (x + 1 < w and bg[idx + 1]) or
            (y > 0 and bg[idx - w]) or (y + 1 < h and bg[idx + w])
        )
        if near_bg or mg > 14:
            # Unmix anti-aliased #FF00FF contribution cleanly (g of magenta is 0).
            t = max(0.0, min(1.0, 1.0 - (mg - 6) / 145.0))
            if t <= 0.04:
                continue
            bg_frac = 1.0 - t
            ur = int(max(0.0, min(255.0, (r - bg_frac * 255.0) / t)))
            ug = int(max(0.0, min(255.0, g / t)))
            ub = int(max(0.0, min(255.0, (b - bg_frac * 255.0) / t)))
            # Suppress any lingering magenta/violet cast on warm metal/ink outlines.
            if ub > ug:
                ub = max(0, ug - 1)
            if near_bg and ur > ug + 36 and ub <= ug:
                ur = int(ug * 1.15 + 14)
            a = int(round(t * 255))
            o = idx * 4
            rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3] = ur, ug, ub, a
        else:
            o = idx * 4
            rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3] = r, g, b, 255

    # Tight bounding box around opaque/edge emblem pixels.
    min_x, min_y, max_x, max_y = w, h, -1, -1
    for y in range(h):
        row4 = y * w * 4
        for x in range(w):
            if rgba[row4 + x * 4 + 3] > 8:
                if x < min_x:
                    min_x = x
                if x > max_x:
                    max_x = x
                if y < min_y:
                    min_y = y
                if y > max_y:
                    max_y = y
    if max_x < min_x:
        raise RuntimeError("compile_ui_crest: empty foreground")

    min_x = max(0, min_x - 3)
    min_y = max(0, min_y - 3)
    max_x = min(w - 1, max_x + 3)
    max_y = min(h - 1, max_y + 3)
    cw = max_x - min_x + 1
    ch = max_y - min_y + 1

    scale = min(max_w / cw, max_h / ch, 1.0)
    out_w = max(1, int(round(cw * scale)))
    out_h = max(1, int(round(ch * scale)))
    out_rows = [[(0, 0, 0, 0) for _ in range(out_w)] for _ in range(out_h)]

    # Area-box downsample using premultiplied alpha so soft silhouettes stay crisp.
    for dy in range(out_h):
        sy0 = min_y + (dy * ch) / out_h
        sy1 = min_y + ((dy + 1) * ch) / out_h
        iy0 = max(min_y, int(math.floor(sy0)))
        iy1 = min(max_y + 1, int(math.ceil(sy1)))
        for dx in range(out_w):
            sx0 = min_x + (dx * cw) / out_w
            sx1 = min_x + ((dx + 1) * cw) / out_w
            ix0 = max(min_x, int(math.floor(sx0)))
            ix1 = min(max_x + 1, int(math.ceil(sx1)))
            wt_sum = 0.0
            pr = pg = pb = pa = 0.0
            for sy in range(iy0, iy1):
                wy = min(sy + 1.0, sy1) - max(float(sy), sy0)
                if wy <= 0.0:
                    continue
                row4 = sy * w * 4
                for sx in range(ix0, ix1):
                    wx = min(sx + 1.0, sx1) - max(float(sx), sx0)
                    if wx <= 0.0:
                        continue
                    wt = wx * wy
                    o = row4 + sx * 4
                    a = rgba[o + 3] / 255.0
                    wt_sum += wt
                    pa += a * wt
                    if a > 0.0:
                        pr += rgba[o] * a * wt
                        pg += rgba[o + 1] * a * wt
                        pb += rgba[o + 2] * a * wt
            if wt_sum > 0.0 and pa > 0.0:
                alpha_f = min(1.0, pa / wt_sum)
                a_byte = int(round(alpha_f * 255))
                if a_byte >= 2:
                    r_b = int(round(min(255.0, pr / pa)))
                    g_b = int(round(min(255.0, pg / pa)))
                    b_b = int(round(min(255.0, pb / pa)))
                    out_rows[dy][dx] = (r_b, g_b, b_b, a_byte)

    png_bytes = encode_png(out_w, out_h, out_rows)
    return png_bytes, out_rows, out_w, out_h


def compile_ui_weapon(src_path, key_color="green", max_w=220, max_h=112):
    """Compile a green- or magenta-keyed weapon icon into a despilled RGBA PNG."""
    w, h, raw = decode_rgb(src_path)
    n = w * h
    bg = bytearray(n)
    q = deque()

    def key_score(idx):
        p = idx * 3
        r, g, b = raw[p], raw[p + 1], raw[p + 2]
        if key_color == "green":
            return g - max(r, b)
        return min(r, b) - g

    for y in range(h):
        row = y * w
        for x in range(w):
            idx = row + x
            sc = key_score(idx)
            if x == 0 or x == w - 1 or y == 0 or y == h - 1:
                if not bg[idx] and sc >= 58:
                    bg[idx] = 1
                    q.append((x, y))
            elif sc >= 95:
                bg[idx] = 1
                q.append((x, y))

    while q:
        x, y = q.popleft()
        if x > 0 and not bg[y * w + (x - 1)] and key_score(y * w + (x - 1)) >= 58:
            bg[y * w + (x - 1)] = 1
            q.append((x - 1, y))
        if x + 1 < w and not bg[y * w + (x + 1)] and key_score(y * w + (x + 1)) >= 58:
            bg[y * w + (x + 1)] = 1
            q.append((x + 1, y))
        if y > 0 and not bg[(y - 1) * w + x] and key_score((y - 1) * w + x) >= 58:
            bg[(y - 1) * w + x] = 1
            q.append((x, y - 1))
        if y + 1 < h and not bg[(y + 1) * w + x] and key_score((y + 1) * w + x) >= 58:
            bg[(y + 1) * w + x] = 1
            q.append((x, y + 1))

    rgba = bytearray(n * 4)
    for idx in range(n):
        if bg[idx]:
            continue
        p = idx * 3
        r, g, b = raw[p], raw[p + 1], raw[p + 2]
        sc = key_score(idx)
        y = idx // w
        x = idx - y * w
        near_bg = (
            (x > 0 and bg[idx - 1]) or (x + 1 < w and bg[idx + 1]) or
            (y > 0 and bg[idx - w]) or (y + 1 < h and bg[idx + w])
        )
        if near_bg or sc > 14:
            t = max(0.0, min(1.0, 1.0 - (sc - 6) / 145.0))
            if t <= 0.04:
                continue
            bg_frac = 1.0 - t
            if key_color == "green":
                ur = int(max(0.0, min(255.0, r / t)))
                ug = int(max(0.0, min(255.0, (g - bg_frac * 255.0) / t)))
                ub = int(max(0.0, min(255.0, b / t)))
                if ug > max(ur, ub):
                    ug = max(ur, ub)
            else:
                ur = int(max(0.0, min(255.0, (r - bg_frac * 255.0) / t)))
                ug = int(max(0.0, min(255.0, g / t)))
                ub = int(max(0.0, min(255.0, (b - bg_frac * 255.0) / t)))
                # Preserve ice-cyan (b >= g and r low); suppress pink/magenta halo.
                if ur > ug + 18 and ub > ug + 18:
                    clamp = max(ug, min(ur, ub) - 18)
                    ur = min(ur, clamp)
                    ub = min(ub, clamp)
                elif near_bg and ur < 40 and ug < 40 and ub > ug + 4:
                    ub = ug
            a = int(round(t * 255))
            o = idx * 4
            rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3] = ur, ug, ub, a
        else:
            o = idx * 4
            rgba[o], rgba[o + 1], rgba[o + 2], rgba[o + 3] = r, g, b, 255

    min_x, min_y, max_x, max_y = w, h, -1, -1
    for y in range(h):
        row4 = y * w * 4
        for x in range(w):
            if rgba[row4 + x * 4 + 3] > 8:
                if x < min_x:
                    min_x = x
                if x > max_x:
                    max_x = x
                if y < min_y:
                    min_y = y
                if y > max_y:
                    max_y = y
    if max_x < min_x:
        raise RuntimeError(f"compile_ui_weapon({src_path}): empty foreground")

    min_x = max(0, min_x - 3)
    min_y = max(0, min_y - 3)
    max_x = min(w - 1, max_x + 3)
    max_y = min(h - 1, max_y + 3)
    cw = max_x - min_x + 1
    ch = max_y - min_y + 1

    scale = min(max_w / cw, max_h / ch, 1.0)
    out_w = max(1, int(round(cw * scale)))
    out_h = max(1, int(round(ch * scale)))
    out_rows = [[(0, 0, 0, 0) for _ in range(out_w)] for _ in range(out_h)]

    for dy in range(out_h):
        sy0 = min_y + (dy * ch) / out_h
        sy1 = min_y + ((dy + 1) * ch) / out_h
        iy0 = max(min_y, int(math.floor(sy0)))
        iy1 = min(max_y + 1, int(math.ceil(sy1)))
        for dx in range(out_w):
            sx0 = min_x + (dx * cw) / out_w
            sx1 = min_x + ((dx + 1) * cw) / out_w
            ix0 = max(min_x, int(math.floor(sx0)))
            ix1 = min(max_x + 1, int(math.ceil(sx1)))
            wt_sum = 0.0
            pr = pg = pb = pa = 0.0
            for sy in range(iy0, iy1):
                wy = min(sy + 1.0, sy1) - max(float(sy), sy0)
                if wy <= 0.0:
                    continue
                row4 = sy * w * 4
                for sx in range(ix0, ix1):
                    wx = min(sx + 1.0, sx1) - max(float(sx), sx0)
                    if wx <= 0.0:
                        continue
                    wt = wx * wy
                    o = row4 + sx * 4
                    a = rgba[o + 3] / 255.0
                    wt_sum += wt
                    pa += a * wt
                    if a > 0.0:
                        pr += rgba[o] * a * wt
                        pg += rgba[o + 1] * a * wt
                        pb += rgba[o + 2] * a * wt
            if wt_sum > 0.0 and pa > 0.0:
                alpha_f = min(1.0, pa / wt_sum)
                a_byte = int(round(alpha_f * 255))
                if a_byte >= 2:
                    out_rows[dy][dx] = (
                        int(round(min(255.0, pr / pa))),
                        int(round(min(255.0, pg / pa))),
                        int(round(min(255.0, pb / pa))),
                        a_byte,
                    )

    return encode_png(out_w, out_h, out_rows), out_rows, out_w, out_h


def compile_ui_melta_ammo_from_melta(melta_path, max_w=160, max_h=112):
    """Crop the single glowing cyan melta canister ('clip') cleanly from ui_melta.jpg."""
    _, rows, cw, ch = compile_ui_weapon(melta_path, key_color="magenta", max_w=400, max_h=400)
    x0, x1 = 110, min(cw, 206)
    y0, y1 = 138, min(ch, 233)
    kw, kh = x1 - x0, y1 - y0
    buf = [[(0, 0, 0, 0) for _ in range(kw)] for _ in range(kh)]
    for y in range(kh):
        gy = y0 + y
        for x in range(kw):
            gx = x0 + x
            if gy < 148 and gx < 126:
                continue
            if gy < 144 and gx > 168:
                continue
            px = rows[gy][gx]
            if px[3] > 8:
                buf[y][x] = px

    # Keep only the single largest connected foreground component (the canister itself)
    seen = [[False] * kw for _ in range(kh)]
    comps = []
    for y in range(kh):
        for x in range(kw):
            if buf[y][x][3] <= 8 or seen[y][x]:
                continue
            q = deque([(x, y)])
            seen[y][x] = True
            pts = []
            while q:
                cx, cy = q.popleft()
                pts.append((cx, cy))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if dx == 0 and dy == 0:
                            continue
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < kw and 0 <= ny < kh and not seen[ny][nx] and buf[ny][nx][3] > 8:
                            seen[ny][nx] = True
                            q.append((nx, ny))
            comps.append(pts)
    if not comps:
        raise RuntimeError("compile_ui_melta_ammo_from_melta: empty canister crop")
    best = max(comps, key=len)
    keep = set(best)
    for y in range(kh):
        for x in range(kw):
            if (x, y) not in keep:
                buf[y][x] = (0, 0, 0, 0)

    # Cap the severed feed-neck top rows with a clean crisp dark outline
    OUTLINE = (9, 8, 19, 255)
    for x in range(kw):
        if buf[0][x][3] > 8:
            buf[0][x] = OUTLINE
        if kh > 1 and buf[1][x][3] > 8 and buf[0][x][3] > 8:
            buf[1][x] = OUTLINE
        for y in range(1, min(14, kh)):
            if buf[y][x][3] > 64 and buf[y - 1][x][3] <= 8:
                buf[y][x] = OUTLINE
                if y + 1 < kh and buf[y + 1][x][3] > 64:
                    buf[y + 1][x] = OUTLINE

    min_x, min_y, max_x, max_y = kw, kh, -1, -1
    for y in range(kh):
        for x in range(kw):
            if buf[y][x][3] > 8:
                min_x = min(min_x, x); max_x = max(max_x, x)
                min_y = min(min_y, y); max_y = max(max_y, y)
    pad = 3
    cw2 = max_x - min_x + 1 + pad * 2
    ch2 = max_y - min_y + 1 + pad * 2
    scale = min(max_w / cw2, max_h / ch2, 1.0)
    out_w = max(1, int(round(cw2 * scale)))
    out_h = max(1, int(round(ch2 * scale)))
    out_rows = [[(0, 0, 0, 0) for _ in range(out_w)] for _ in range(out_h)]

    def src_at(sx, sy):
        bx = min_x + sx - pad
        by = min_y + sy - pad
        if 0 <= bx < kw and 0 <= by < kh:
            return buf[by][bx]
        return (0, 0, 0, 0)

    for dy in range(out_h):
        sy0 = (dy * ch2) / out_h
        sy1 = ((dy + 1) * ch2) / out_h
        iy0 = max(0, int(math.floor(sy0)))
        iy1 = min(ch2, int(math.ceil(sy1)))
        for dx in range(out_w):
            sx0 = (dx * cw2) / out_w
            sx1 = ((dx + 1) * cw2) / out_w
            ix0 = max(0, int(math.floor(sx0)))
            ix1 = min(cw2, int(math.ceil(sx1)))
            wt_sum = pr = pg = pb = pa = 0.0
            for sy in range(iy0, iy1):
                wy = min(sy + 1.0, sy1) - max(float(sy), sy0)
                if wy <= 0.0:
                    continue
                for sx in range(ix0, ix1):
                    wx = min(sx + 1.0, sx1) - max(float(sx), sx0)
                    if wx <= 0.0:
                        continue
                    wt = wx * wy
                    r, g, b, ab = src_at(sx, sy)
                    a = ab / 255.0
                    wt_sum += wt
                    pa += a * wt
                    if a > 0.0:
                        pr += r * a * wt
                        pg += g * a * wt
                        pb += b * a * wt
            if wt_sum > 0.0 and pa > 0.0:
                alpha_f = min(1.0, pa / wt_sum)
                a_byte = int(round(alpha_f * 255))
                if a_byte >= 2:
                    out_rows[dy][dx] = (
                        int(round(min(255.0, pr / pa))),
                        int(round(min(255.0, pg / pa))),
                        int(round(min(255.0, pb / pa))),
                        a_byte,
                    )

    return encode_png(out_w, out_h, out_rows), out_rows, out_w, out_h


def compile_ui_ammo_from_bolter(bolter_path, max_w=220, max_h=112):
    """Build a crisp pixel-art 2-clip stacked bolter ammo icon from ui_bolter.jpg."""
    _, rows, cw, ch = compile_ui_weapon(bolter_path, key_color="green", max_w=400, max_h=400)
    pitch = 8.54
    x_start = 131.5
    mag_w, mag_h = 12, 10  # rows r1..r10 below the receiver join
    raw_mag = [[(0, 0, 0, 0) for _ in range(mag_w)] for _ in range(mag_h)]
    for ri in range(mag_h):
        yc = int(round(145 + (ri + 3) * pitch))
        for ci in range(mag_w):
            xc = int(round(x_start + ci * pitch))
            if 0 <= xc < cw and 0 <= yc < ch:
                px = rows[yc][xc]
                if px[3] >= 128:
                    raw_mag[ri][ci] = (px[0], px[1], px[2], 255)

    OUTLINE = (9, 8, 19, 255)
    BRASS_DK = (184, 122, 32, 255)
    BRASS_MD = (232, 172, 58, 255)
    BRASS_HI = (255, 226, 136, 255)
    TIP_STL = (68, 76, 92, 255)

    for ci in range(9, mag_w):
        raw_mag[0][ci] = (0, 0, 0, 0)
        raw_mag[1][ci] = (0, 0, 0, 0)

    # Full detached clip adds 3 upper body rows (seated inside the receiver on the gun)
    # so the curved magazine reads with authentic 40k sickle length before stacking.
    ext = 3
    clip_w, clip_h = mag_w + 2, mag_h + ext + 4
    clip = [[(0, 0, 0, 0) for _ in range(clip_w)] for _ in range(clip_h)]
    for er in range(ext):
        src_row = raw_mag[1 if er == 0 else 2]
        for x in range(1, 8):
            clip[er + 3][x + 1] = src_row[x]
    for y in range(mag_h):
        for x in range(mag_w):
            if raw_mag[y][x][3] > 0:
                clip[y + ext + 3][x + 1] = raw_mag[y][x]

    # Carve clean steel feed lips + 2 brass 25mm bolt shells peeking out the top
    for x in range(2, 9):
        clip[2][x] = OUTLINE if x in (2, 5, 8) else BRASS_DK
        clip[3][x] = OUTLINE if x in (2, 8) else (BRASS_HI if x in (3, 6) else BRASS_MD)
    for x in (3, 4, 6, 7):
        clip[1][x] = TIP_STL if x in (3, 6) else BRASS_HI

    # Add a uniform 1px #090813 outline around every foreground pixel
    padded = [row[:] for row in clip]
    for y in range(clip_h):
        for x in range(clip_w):
            if clip[y][x][3] > 0:
                continue
            has_nbr = any(
                0 <= x + dx < clip_w and 0 <= y + dy < clip_h and clip[y + dy][x + dx][3] > 0
                for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1))
            )
            if has_nbr:
                padded[y][x] = OUTLINE

    # Rotate 90° CW -> horizontal clip with brass 25mm shells pointing right & curve below
    horiz = rot90_cw(padded)
    hw, hh = len(horiz[0]), len(horiz)

    # Stack 2 clips: back clip slightly darkened below-left, front clip stacked cleanly above-right
    dx_off, dy_off = 3, 6
    lw = hw + dx_off
    lh = hh + dy_off
    canvas = [[(0, 0, 0, 0) for _ in range(lw)] for _ in range(lh)]

    def blit_clip(ox, oy, dim):
        for y in range(hh):
            for x in range(hw):
                r, g, b, a = horiz[y][x]
                if a == 0:
                    continue
                if dim and (r, g, b, a) != OUTLINE:
                    r = int(r * 0.78)
                    g = int(g * 0.78)
                    b = int(b * 0.80)
                canvas[oy + y][ox + x] = (r, g, b, 255)

    blit_clip(0, dy_off, True)
    blit_clip(dx_off, 0, False)

    # Tight trim & integer nearest-neighbor upscale to match ui_bolter / ui_melta height
    min_x, min_y, max_x, max_y = lw, lh, -1, -1
    for y in range(lh):
        for x in range(lw):
            if canvas[y][x][3] > 0:
                min_x = min(min_x, x); max_x = max(max_x, x)
                min_y = min(min_y, y); max_y = max(max_y, y)
    tw = max_x - min_x + 1
    th = max_y - min_y + 1
    scale = max(1, min(max_w // tw, max_h // th))
    out_w = tw * scale
    out_h = th * scale
    out_rows = [[(0, 0, 0, 0) for _ in range(out_w)] for _ in range(out_h)]
    for y in range(th):
        for x in range(tw):
            col = canvas[min_y + y][min_x + x]
            if col[3] == 0:
                continue
            for sy in range(scale):
                for sx in range(scale):
                    out_rows[y * scale + sy][x * scale + sx] = col

    return encode_png(out_w, out_h, out_rows), out_rows, out_w, out_h


def compile_ui_melta_ammo_from_melta(melta_path, max_w=160, max_h=112):
    """Crop the single glowing cyan melta canister ('clip') cleanly from ui_melta.jpg."""
    _, rows, cw, ch = compile_ui_weapon(melta_path, key_color="magenta", max_w=400, max_h=400)
    x0, x1 = 110, min(cw, 206)
    y0, y1 = 138, min(ch, 233)
    kw, kh = x1 - x0, y1 - y0
    buf = [[(0, 0, 0, 0) for _ in range(kw)] for _ in range(kh)]
    for y in range(kh):
        gy = y0 + y
        for x in range(kw):
            gx = x0 + x
            if gy < 148 and gx < 126:
                continue
            if gy < 144 and gx > 168:
                continue
            px = rows[gy][gx]
            if px[3] > 8:
                buf[y][x] = px

    # Keep only the single largest connected foreground component (the canister itself)
    seen = [[False] * kw for _ in range(kh)]
    comps = []
    for y in range(kh):
        for x in range(kw):
            if buf[y][x][3] <= 8 or seen[y][x]:
                continue
            q = deque([(x, y)])
            seen[y][x] = True
            pts = []
            while q:
                cx, cy = q.popleft()
                pts.append((cx, cy))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if dx == 0 and dy == 0:
                            continue
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < kw and 0 <= ny < kh and not seen[ny][nx] and buf[ny][nx][3] > 8:
                            seen[ny][nx] = True
                            q.append((nx, ny))
            comps.append(pts)
    if not comps:
        raise RuntimeError("compile_ui_melta_ammo_from_melta: empty canister crop")
    best = max(comps, key=len)
    keep = set(best)
    for y in range(kh):
        for x in range(kw):
            if (x, y) not in keep:
                buf[y][x] = (0, 0, 0, 0)

    # Cap the severed feed-neck top rows with a clean crisp dark outline
    OUTLINE = (9, 8, 19, 255)
    for x in range(kw):
        if buf[0][x][3] > 8:
            buf[0][x] = OUTLINE
        if kh > 1 and buf[1][x][3] > 8 and buf[0][x][3] > 8:
            buf[1][x] = OUTLINE
        for y in range(1, min(14, kh)):
            if buf[y][x][3] > 64 and buf[y - 1][x][3] <= 8:
                buf[y][x] = OUTLINE
                if y + 1 < kh and buf[y + 1][x][3] > 64:
                    buf[y + 1][x] = OUTLINE

    min_x, min_y, max_x, max_y = kw, kh, -1, -1
    for y in range(kh):
        for x in range(kw):
            if buf[y][x][3] > 8:
                min_x = min(min_x, x); max_x = max(max_x, x)
                min_y = min(min_y, y); max_y = max(max_y, y)
    pad = 3
    cw2 = max_x - min_x + 1 + pad * 2
    ch2 = max_y - min_y + 1 + pad * 2
    scale = min(max_w / cw2, max_h / ch2, 1.0)
    out_w = max(1, int(round(cw2 * scale)))
    out_h = max(1, int(round(ch2 * scale)))
    out_rows = [[(0, 0, 0, 0) for _ in range(out_w)] for _ in range(out_h)]

    def src_at(sx, sy):
        bx = min_x + sx - pad
        by = min_y + sy - pad
        if 0 <= bx < kw and 0 <= by < kh:
            return buf[by][bx]
        return (0, 0, 0, 0)

    for dy in range(out_h):
        sy0 = (dy * ch2) / out_h
        sy1 = ((dy + 1) * ch2) / out_h
        iy0 = max(0, int(math.floor(sy0)))
        iy1 = min(ch2, int(math.ceil(sy1)))
        for dx in range(out_w):
            sx0 = (dx * cw2) / out_w
            sx1 = ((dx + 1) * cw2) / out_w
            ix0 = max(0, int(math.floor(sx0)))
            ix1 = min(cw2, int(math.ceil(sx1)))
            wt_sum = pr = pg = pb = pa = 0.0
            for sy in range(iy0, iy1):
                wy = min(sy + 1.0, sy1) - max(float(sy), sy0)
                if wy <= 0.0:
                    continue
                for sx in range(ix0, ix1):
                    wx = min(sx + 1.0, sx1) - max(float(sx), sx0)
                    if wx <= 0.0:
                        continue
                    wt = wx * wy
                    r, g, b, ab = src_at(sx, sy)
                    a = ab / 255.0
                    wt_sum += wt
                    pa += a * wt
                    if a > 0.0:
                        pr += r * a * wt
                        pg += g * a * wt
                        pb += b * a * wt
            if wt_sum > 0.0 and pa > 0.0:
                alpha_f = min(1.0, pa / wt_sum)
                a_byte = int(round(alpha_f * 255))
                if a_byte >= 2:
                    out_rows[dy][dx] = (
                        int(round(min(255.0, pr / pa))),
                        int(round(min(255.0, pg / pa))),
                        int(round(min(255.0, pb / pa))),
                        a_byte,
                    )

    return encode_png(out_w, out_h, out_rows), out_rows, out_w, out_h


def build():
    if not os.path.exists(SRC_IMG):
        sys.exit(f"missing source image: {SRC_IMG}")
    w, h, raw = decode_rgb(SRC_IMG)
    fg = border_flood_mask(w, h, raw)

    # Extract the 4 base East-facing keyframes
    f_idle = extract_cell(w, h, raw, fg, SOURCE_FRAMES[0])
    f_wind = extract_cell(w, h, raw, fg, SOURCE_FRAMES[1])
    f_slash = extract_cell(w, h, raw, fg, SOURCE_FRAMES[2])
    f_recover = extract_cell(w, h, raw, fg, SOURCE_FRAMES[3])

    # Synthesize 4 walk-stride keyframes from idle (passing + peak per leg)
    wA1, wA2, wB1, wB2 = synthesize_walk_frames(f_idle)

    melee_dead_path = os.path.join(ROOT, "tools", "sprite-sources", MARINE_INB_MELEE_DEAD)
    if os.path.exists(melee_dead_path):
        iw, ih, iraw = decode_rgb(melee_dead_path)
        global BG_TOL
        prev_tol = BG_TOL
        BG_TOL = 28
        try:
            ifg = border_flood_mask(iw, ih, iraw)
        finally:
            BG_TOL = prev_tol
        iboxes = MARINE_INB_OVERRIDES.get("melee_dead") or _grid_boxes_4x2(iw, ih, ifg)
        r0_infos = [_raw_box_armor_info(iw, ih, iraw, ifg, iboxes[k], f"sword_inb_{k}") for k in range(4)]
        idle_bx0, _, _, _, idle_bh, idle_bymid = _cell_blue_bounds(f_idle)
        ref_bh = 0.5 * (r0_infos[0][10] + r0_infos[3][10])
        sword_scale = idle_bh / max(1, ref_bh)
        f_wind_in, f_slash_in, f_slash_out, f_recover_out = [
            _downsample_anchored_box(
                iw, iraw, ifg, r0_infos[k], CELL, sword_scale,
                idle_bx0, idle_bymid, "marineChainsword", col_idx=5 + k,
            )
            for k in range(4)
        ]
        east_cols = [
            f_idle, wA1, wA2, wB1, wB2,
            f_wind_in, f_wind, f_slash_in, f_slash, f_slash_out, f_recover, f_recover_out,
        ]
        sword_frames = '["idle", "walkA1", "walkA2", "walkB1", "walkB2", "wind1", "wind2", "slash1", "slash2", "slash3", "recover1", "recover2"]'
    else:
        east_cols = [f_idle, wA2, wB2, f_wind, f_slash, f_recover]
        sword_frames = '["idle", "walkA", "walkB", "wind", "slash", "recover"]'

    # Verify nothing clips at the cell edge
    for ci, cell in enumerate(east_cols):
        for y in range(CELL):
            for x in range(CELL):
                if cell[y][x][3] > 0 and (x == 0 or x == CELL - 1 or y == 0 or y == CELL - 1):
                    print(f"warning: col {ci} touches cell border at ({x},{y})", file=sys.stderr)

    cols_n = len(east_cols)
    png_bytes, sheet, sheet_w, sheet_h = _build_8dir_sheet(east_cols, CELL)
    b64 = base64.b64encode(png_bytes).decode("ascii")

    assets = [("marineChainsword", CELL, cols_n, b64, sword_frames)]
    firearms_path = os.path.join(ROOT, "tools", "sprite-sources", MARINE_INB_FIREARMS)
    variant_outputs = []
    for vkey, fname, out_stem in MARINE_VARIANTS:
        vpath = os.path.join(ROOT, "tools", "sprite-sources", fname)
        if not os.path.exists(vpath):
            continue
        vpng, vsheet, vsw, vsh, vcell, vcols = compile_marine_2x2(vpath, vkey, inb_path=firearms_path)
        vb64 = base64.b64encode(vpng).decode("ascii")
        vframes = ('["idle", "walkA1", "walkA2", "walkB1", "walkB2", "fire1", "fire2", "recoil1", "recoil2", "reload1", "reload2", "reload3"]'
                   if vcols == 12 else '["idle", "walkA", "walkB", "fire", "recoil", "reload"]')
        assets.append((vkey, vcell, vcols, vb64, vframes))
        variant_outputs.append((vkey, out_stem, vcell, vpng, vsheet, vsw, vsh))

    boss_walk_overrides = {}
    bw_path = os.path.join(ROOT, "tools", "sprite-sources", BOSS_WALK_SOURCE)
    if os.path.exists(bw_path):
        bww, bwh, bwraw = decode_rgb(bw_path)
        prev_tol = BG_TOL
        BG_TOL = 28
        try:
            bwfg = border_flood_mask(bww, bwh, bwraw)
        finally:
            BG_TOL = prev_tol
        bw_boxes = _grid_boxes_2x2(bww, bwh, bwfg)
        bw_infos = [_extract_box_info(bww, bwh, bwfg, b, "boss_walk") for b in bw_boxes]
        boss_walk_overrides["carnifex"] = (bww, bwh, bwraw, bwfg, (bw_infos[0], bw_infos[1]))
        boss_walk_overrides["tyrant"] = (bww, bwh, bwraw, bwfg, (bw_infos[2], bw_infos[3]))

    enemy_outputs = []
    for etype, fname, cell_size, target_px in ENEMY_SPECS:
        spath = os.path.join(ROOT, "tools", "sprite-sources", fname)
        if not os.path.exists(spath):
            continue
        epng, esheet, esw, esh = compile_enemy_3x2(
            spath, cell_size, target_px, etype=etype,
            walk_override=boss_walk_overrides.get(etype),
        )
        eb64 = base64.b64encode(epng).decode("ascii")
        key = "xeno_" + etype
        assets.append((key, cell_size, 6, eb64,
                       '["idle", "walkA", "walkB", "wind", "strike", "recover"]'))
        enemy_outputs.append((etype, cell_size, epng, esheet, esw, esh))

    corpse_outputs = []
    cpath = os.path.join(ROOT, "tools", "sprite-sources", ENEMY_CORPSE_SOURCE)
    if os.path.exists(cpath):
        corpse_outputs = compile_enemy_corpses_3x2(cpath)
        for etype, cell_size, cpng, _, _, _ in corpse_outputs:
            cb64 = base64.b64encode(cpng).decode("ascii")
            assets.append(("xeno_dead_" + etype, cell_size, 1, cb64, '["corpse"]'))

    dead_marine_output = None
    dpath = os.path.join(ROOT, "tools", "sprite-sources", MARINE_DEAD_SOURCE)
    if os.path.exists(dpath):
        dcell = 84
        dpng, dsheet, dsw, dsh, dcols = compile_marine_dead_1x3(dpath, dcell, inb_path=melee_dead_path)
        db64 = base64.b64encode(dpng).decode("ascii")
        dframes = ('["hit", "stagger", "buckle", "impact", "dead", "settled"]'
                   if dcols == 6 else '["stagger", "fall", "dead"]')
        assets.append(("marineDead", dcell, dcols, db64, dframes))
        dead_marine_output = (dcell, dpng, dsheet, dsw, dsh)

    crest_output = None
    ui_asset_lines = []
    ui_meta_lines = []
    crest_path = os.path.join(ROOT, "tools", "sprite-sources", UI_CREST_SOURCE)
    if os.path.exists(crest_path):
        cpng, crows, cw, ch = compile_ui_crest(crest_path)
        cb64 = base64.b64encode(cpng).decode("ascii")
        ui_asset_lines.append(f'  "crest": "data:image/png;base64,{cb64}",')
        ui_meta_lines.append(f'  "crest": {{ width: {cw}, height: {ch} }},')
        crest_output = (cpng, crows, cw, ch)

    ui_extra_outputs = []
    bolter_path = os.path.join(ROOT, "tools", "sprite-sources", UI_BOLTER_SOURCE)
    if os.path.exists(bolter_path):
        bpng, brows, bw, bh = compile_ui_weapon(bolter_path, key_color="green")
        bb64 = base64.b64encode(bpng).decode("ascii")
        ui_asset_lines.append(f'  "bolter": "data:image/png;base64,{bb64}",')
        ui_meta_lines.append(f'  "bolter": {{ width: {bw}, height: {bh} }},')
        ui_extra_outputs.append(("bolter", bpng, brows, bw, bh))

    melta_path = os.path.join(ROOT, "tools", "sprite-sources", UI_MELTA_SOURCE)
    if os.path.exists(melta_path):
        mpng, mrows, mw, mh = compile_ui_weapon(melta_path, key_color="magenta")
        mb64 = base64.b64encode(mpng).decode("ascii")
        ui_asset_lines.append(f'  "melta": "data:image/png;base64,{mb64}",')
        ui_meta_lines.append(f'  "melta": {{ width: {mw}, height: {mh} }},')
        ui_extra_outputs.append(("melta", mpng, mrows, mw, mh))

    ammo_path = os.path.join(ROOT, "tools", "sprite-sources", UI_AMMO_SOURCE)
    if os.path.exists(ammo_path):
        apng, arows, aw, ah = compile_ui_weapon(ammo_path, key_color="green")
        ab64 = base64.b64encode(apng).decode("ascii")
        ui_asset_lines.append(f'  "ammo": "data:image/png;base64,{ab64}",')
        ui_meta_lines.append(f'  "ammo": {{ width: {aw}, height: {ah} }},')
        ui_extra_outputs.append(("ammo", apng, arows, aw, ah))
    elif os.path.exists(bolter_path):
        apng, arows, aw, ah = compile_ui_ammo_from_bolter(bolter_path)
        ab64 = base64.b64encode(apng).decode("ascii")
        ui_asset_lines.append(f'  "ammo": "data:image/png;base64,{ab64}",')
        ui_meta_lines.append(f'  "ammo": {{ width: {aw}, height: {ah} }},')
        ui_extra_outputs.append(("ammo", apng, arows, aw, ah))

    melta_ammo_path = os.path.join(ROOT, "tools", "sprite-sources", UI_MELTA_AMMO_SOURCE)
    if os.path.exists(melta_ammo_path):
        mapng, marows, maw, mah = compile_ui_weapon(melta_ammo_path, key_color="magenta")
        mab64 = base64.b64encode(mapng).decode("ascii")
        ui_asset_lines.append(f'  "meltaAmmo": "data:image/png;base64,{mab64}",')
        ui_meta_lines.append(f'  "meltaAmmo": {{ width: {maw}, height: {mah} }},')
        ui_extra_outputs.append(("meltaAmmo", mapng, marows, maw, mah))
    elif os.path.exists(melta_path):
        mapng, marows, maw, mah = compile_ui_melta_ammo_from_melta(melta_path)
        mab64 = base64.b64encode(mapng).decode("ascii")
        ui_asset_lines.append(f'  "meltaAmmo": "data:image/png;base64,{mab64}",')
        ui_meta_lines.append(f'  "meltaAmmo": {{ width: {maw}, height: {mah} }},')
        ui_extra_outputs.append(("meltaAmmo", mapng, marows, maw, mah))

    asset_lines = "\n".join(f'  "{k}": "data:image/png;base64,{d}",' for k, _, _, d, _ in assets)
    meta_lines = "\n".join(
        f"""  "{k}": {{
    cellW: {cs},
    cellH: {cs},
    cols: {cn},
    rows: 8,
    drawSize: {cs},
    pivotX: {cs // 2},
    pivotY: {cs // 2},
    dirs: ["E", "SE", "S", "SW", "W", "NW", "N", "NE"],
    frames: {fr},
  }},"""
        for k, cs, cn, _, fr in assets
    )
    ui_assets_str = "\n".join(ui_asset_lines)
    ui_meta_str = "\n".join(ui_meta_lines)

    js_body = f"""'use strict';
/* ==========================================================================
   sprite-assets.js — INLINED SPRITE BANK  (generated)

   Data-URI PNG sprite sheets so the game keeps running from a bare
   file://index.html with no asset server and no CORS problems.

   DO NOT EDIT BY HAND. Regenerate with:

       python3 tools/build-sprites.py
   ========================================================================== */

window.SPRITE_ASSETS = {{
{asset_lines}
}};

window.SPRITE_META = {{
{meta_lines}
}};

window.UI_ASSETS = {{
{ui_assets_str}
}};

window.UI_META = {{
{ui_meta_str}
}};
"""
    return png_bytes, sheet, sheet_w, sheet_h, js_body, variant_outputs, enemy_outputs, corpse_outputs, dead_marine_output, crest_output, ui_extra_outputs


def write_preview(sheet, sw, sh, cell_size=CELL, out_path=OUT_PREVIEW):
    """Write a 2x nearest-neighbor preview over #141820 with faint 1px grid lines."""
    pw, ph = sw * 2, sh * 2
    prev = [[(20, 24, 32, 255) for _ in range(pw)] for _ in range(ph)]
    for y in range(sh):
        for x in range(sw):
            r, g, b, a = sheet[y][x]
            if a > 0:
                col = (r, g, b, 255)
                prev[y * 2][x * 2] = col
                prev[y * 2][x * 2 + 1] = col
                prev[y * 2 + 1][x * 2] = col
                prev[y * 2 + 1][x * 2 + 1] = col
    grid = (44, 52, 68, 255)
    for cx in range(0, pw, cell_size * 2):
        for y in range(ph):
            prev[y][cx] = grid
    for cy in range(0, ph, cell_size * 2):
        for x in range(pw):
            prev[cy][x] = grid
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(encode_png(pw, ph, prev))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="fail if js/sprite-assets.js is out of date")
    args = ap.parse_args()

    png_bytes, sheet, sw, sh, js_body, variant_outputs, enemy_outputs, corpse_outputs, dead_marine_output, crest_output, ui_extra_outputs = build()

    if args.check:
        cur = open(OUT_JS).read() if os.path.exists(OUT_JS) else ""
        if cur != js_body:
            sys.exit("js/sprite-assets.js is out of date — re-run tools/build-sprites.py")
        print("up to date")
        return

    with open(OUT_JS, "w") as f:
        f.write(js_body)
    os.makedirs(os.path.dirname(OUT_PNG), exist_ok=True)
    with open(OUT_PNG, "wb") as f:
        f.write(png_bytes)
    write_preview(sheet, sw, sh)
    for vkey, out_stem, cell_size, vpng, vsheet, vsw, vsh in variant_outputs:
        vpath = os.path.join(ART_DIR, f"{out_stem}_8dir_sheet.png")
        ppath = os.path.join(ART_DIR, f"{out_stem}_8dir_preview.png")
        with open(vpath, "wb") as f:
            f.write(vpng)
        write_preview(vsheet, vsw, vsh, cell_size=cell_size, out_path=ppath)
        print(f"  {vkey}: {vsw}x{vsh} ({cell_size}px cell)")
    for etype, cell_size, epng, esheet, esw, esh in enemy_outputs:
        epath = os.path.join(ART_DIR, f"enemy_{etype}_8dir_sheet.png")
        ppath = os.path.join(ART_DIR, f"enemy_{etype}_8dir_preview.png")
        with open(epath, "wb") as f:
            f.write(epng)
        write_preview(esheet, esw, esh, cell_size=cell_size, out_path=ppath)
        print(f"  xeno_{etype}: {esw}x{esh} ({cell_size}px cell)")
    if corpse_outputs:
        row_h = max(cs for _, cs, _, _, _, _ in corpse_outputs)
        col_w = row_h
        comb_w = col_w * len(corpse_outputs)
        comb_h = row_h * 8
        comb = [[(0, 0, 0, 0) for _ in range(comb_w)] for _ in range(comb_h)]
        for ci, (etype, cell_size, cpng, csheet, csw, csh) in enumerate(corpse_outputs):
            with open(os.path.join(ART_DIR, f"enemy_dead_{etype}_8dir_sheet.png"), "wb") as f:
                f.write(cpng)
            pad = (row_h - cell_size) // 2
            for ri in range(8):
                for y in range(cell_size):
                    comb[ri * row_h + pad + y][ci * col_w + pad:ci * col_w + pad + cell_size] = csheet[ri * cell_size + y]
            print(f"  xeno_dead_{etype}: {csw}x{csh} ({cell_size}px cell)")
        write_preview(comb, comb_w, comb_h, cell_size=row_h,
                      out_path=os.path.join(ART_DIR, "enemy_corpses_8dir_preview.png"))
    if dead_marine_output:
        dcell, dpng, dsheet, dsw, dsh = dead_marine_output
        with open(os.path.join(ART_DIR, "marine_dead_8dir_sheet.png"), "wb") as f:
            f.write(dpng)
        write_preview(dsheet, dsw, dsh, cell_size=dcell,
                      out_path=os.path.join(ART_DIR, "marine_dead_8dir_preview.png"))
        print(f"  marineDead: {dsw}x{dsh} ({dcell}px cell)")
    if crest_output:
        cpng, crows, cw, ch = crest_output
        with open(os.path.join(ART_DIR, "ui_crest.png"), "wb") as f:
            f.write(cpng)
        # Composite 1x + 2x preview onto dark gothic slate #0d1016 to inspect alpha/despill.
        pw = cw * 2 + 24
        ph = ch * 2 + ch + 30
        prev = [[(13, 16, 22, 255) for _ in range(pw)] for _ in range(ph)]
        for y in range(ch):
            for x in range(cw):
                r, g, b, a = crows[y][x]
                if a > 0:
                    af = a / 255.0
                    bg = (13, 16, 22)
                    c = (int(r * af + bg[0] * (1 - af)), int(g * af + bg[1] * (1 - af)), int(b * af + bg[2] * (1 - af)), 255)
                    prev[10 + y][12 + x] = c
                    oy, ox = 20 + ch + y * 2, 12 + x * 2
                    prev[oy][ox] = prev[oy][ox + 1] = prev[oy + 1][ox] = prev[oy + 1][ox + 1] = c
        with open(os.path.join(ART_DIR, "ui_crest_preview.png"), "wb") as f:
            f.write(encode_png(pw, ph, prev))
        print(f"  ui_crest: {cw}x{ch} ({len(cpng)/1024:.1f} KiB PNG)")
    for ukey, upng, urows, uw, uh in ui_extra_outputs:
        with open(os.path.join(ART_DIR, f"ui_{ukey}.png"), "wb") as f:
            f.write(upng)
        pw = uw * 2 + 24
        ph = uh * 2 + uh + 30
        prev = [[(13, 16, 22, 255) for _ in range(pw)] for _ in range(ph)]
        for y in range(uh):
            for x in range(uw):
                r, g, b, a = urows[y][x]
                if a > 0:
                    af = a / 255.0
                    bg = (13, 16, 22)
                    c = (int(r * af + bg[0] * (1 - af)), int(g * af + bg[1] * (1 - af)), int(b * af + bg[2] * (1 - af)), 255)
                    prev[10 + y][12 + x] = c
                    oy, ox = 20 + uh + y * 2, 12 + x * 2
                    prev[oy][ox] = prev[oy][ox + 1] = prev[oy + 1][ox] = prev[oy + 1][ox + 1] = c
        with open(os.path.join(ART_DIR, f"ui_{ukey}_preview.png"), "wb") as f:
            f.write(encode_png(pw, ph, prev))
        print(f"  ui_{ukey}: {uw}x{uh} ({len(upng)/1024:.1f} KiB PNG)")
    print(f"wrote {os.path.relpath(OUT_JS, ROOT)} ({sw}x{sh} PNG -> {len(png_bytes)/1024:.1f} KiB, {len(js_body)/1024:.1f} KiB JS)")


if __name__ == "__main__":
    main()

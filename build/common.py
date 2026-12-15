"""Shared helpers for every city build: geometry, encoding and output.

Every city writes the same four files to data/<city>/ (see build/README.md):
geo.json, rules.json, zones.json, details.json.
"""

import json, math, os

METERS_PER_DEG_LNG = math.cos(math.radians(40)) * 111320  # metres per degree of longitude (matches js/util.js)
METERS_PER_DEG_LAT = 111320  # metres per degree of latitude


def dump(obj, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w') as f:
        json.dump(obj, f, separators=(',', ':'))
    print(f'{path}: {os.path.getsize(path):,} bytes')


def simplify(pts, tol=1.0):
    """Douglas-Peucker in metres. pts: [(lng, lat), ...]."""
    if len(pts) < 3:
        return list(pts)
    (ax, ay), (bx, by) = pts[0], pts[-1]
    dx, dy = (bx - ax) * METERS_PER_DEG_LNG, (by - ay) * METERS_PER_DEG_LAT
    L = math.hypot(dx, dy) or 1e-9
    i, dm = 0, -1
    for k in range(1, len(pts) - 1):
        px, py = (pts[k][0] - ax) * METERS_PER_DEG_LNG, (pts[k][1] - ay) * METERS_PER_DEG_LAT
        d = abs(dy * px - dx * py) / L
        if d > dm:
            i, dm = k, d
    if dm <= tol:
        return [pts[0], pts[-1]]
    return simplify(pts[: i + 1], tol)[:-1] + simplify(pts[i:], tol)


def encode(pts):
    """[(lng, lat)] -> flat list of integer deltas at 1e-5 degrees."""
    out, px, py = [], 0, 0
    for x, y in pts:
        X, Y = round(x * 1e5), round(y * 1e5)
        out += [X - px, Y - py]
        px, py = X, Y
    return out


def compass(dx, dy, side):
    """Compass name of the curb on side 'L' or 'R' of a segment heading (dx, dy)."""
    nx, ny = (-dy, dx) if side == 'L' else (dy, -dx)
    return ('E' if nx > 0 else 'W') if abs(nx) > abs(ny) else ('N' if ny > 0 else 'S')


def seg_compass(co, side):
    a, b = co[0], co[-1]
    return compass((b[0] - a[0]) * METERS_PER_DEG_LNG, (b[1] - a[1]) * METERS_PER_DEG_LAT, side)


class SegIndex:
    """Grid index over street segments for nearest-curb lookups."""

    def __init__(self, coords, cell=0.002):
        self.co, self.cell, self.grid = coords, cell, {}
        for i, c in enumerate(coords):
            for x, y in c:
                self.grid.setdefault((int(x // cell), int(y // cell)), set()).add(i)

    def candidates(self, lng, lat):
        gx, gy = int(lng // self.cell), int(lat // self.cell)
        out = set()
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                out |= self.grid.get((gx + i, gy + j), set())
        return out

    def project(self, si, lng, lat):
        """Distance (m), side 'L'/'R' and position along the segment (m)."""
        c, best, run = self.co[si], None, 0.0
        for k in range(len(c) - 1):
            ax, ay = (c[k][0] - lng) * METERS_PER_DEG_LNG, (c[k][1] - lat) * METERS_PER_DEG_LAT
            bx, by = (c[k + 1][0] - lng) * METERS_PER_DEG_LNG, (c[k + 1][1] - lat) * METERS_PER_DEG_LAT
            dx, dy = bx - ax, by - ay
            L2 = dx * dx + dy * dy or 1e-9
            t = max(0, min(1, -(ax * dx + ay * dy) / L2))
            d = math.hypot(ax + t * dx, ay + t * dy)
            if best is None or d < best[0]:
                cr = dx * (-ay) - dy * (-ax)
                best = (d, 'L' if cr > 0 else 'R', run + t * math.sqrt(L2))
            run += math.sqrt(L2)
        return best

    def nearest(self, lng, lat, maxm=30, ok=None):
        best = None
        for si in self.candidates(lng, lat):
            if ok and not ok(si):
                continue
            d, side, t = self.project(si, lng, lat)
            if d <= maxm and (best is None or d < best[0]):
                best = (d, si, side, t)
        return best


def length(c):
    return sum(math.hypot((c[k + 1][0] - c[k][0]) * METERS_PER_DEG_LNG, (c[k + 1][1] - c[k][1]) * METERS_PER_DEG_LAT) for k in range(len(c) - 1))


def subline(c, t0, t1, offset=0.0, side='L'):
    """Part of polyline c between t0 and t1 metres, shifted sideways by offset metres."""
    out, run = [], 0.0
    for k in range(len(c) - 1):
        (x0, y0), (x1, y1) = c[k], c[k + 1]
        dx, dy = (x1 - x0) * METERS_PER_DEG_LNG, (y1 - y0) * METERS_PER_DEG_LAT
        L = math.hypot(dx, dy) or 1e-9
        a, b = max(t0, run), min(t1, run + L)
        if a < b or (a == b and not out):
            nx, ny = (-dy, dx) if side == 'L' else (dy, -dx)
            ox, oy = nx / L * offset / METERS_PER_DEG_LNG, ny / L * offset / METERS_PER_DEG_LAT
            for t in ((a, b) if not out else (b,)):
                f = (t - run) / L
                out.append((round(x0 + f * (x1 - x0) + ox, 6), round(y0 + f * (y1 - y0) + oy, 6)))
        run += L
        if run >= t1:
            break
    return out


DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']
ALL = 127

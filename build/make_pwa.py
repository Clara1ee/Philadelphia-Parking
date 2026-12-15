#!/usr/bin/env python3
"""Make the parking map an installable web app (PWA), in place.

Usage: python3 build/make_pwa.py <app_dir> [--icons FONT_FILE]

<app_dir> is a copy of the map app (index.html, css/, js/, lib/, data/<city>/).
Adds or refreshes, and is safe to re-run after any change to the app:
  manifest.webmanifest   app name, colors, icons
  icons/                 blue "P" parking-sign icons, redrawn only with --icons
                         (pass a bold .ttf/.otf, e.g. Inter Display Bold)
  sw.js                  service worker: opens instantly and works offline
  .nojekyll              GitHub Pages serves files as-is
and adds the manifest/icon tags and service-worker registration to index.html
(between the "pwa" marker comments, so re-runs replace rather than duplicate).

Caching: the app shell and the default city (phl) are saved on install; other
cities are saved the first time they are opened. Every file's contents feed the
cache version, so any change to the app ships as a new version automatically
(phones pick it up in the background and show it on the next launch).
"""

import hashlib, json, pathlib, re, sys

args = sys.argv[1:]
APP = pathlib.Path(args[0]).resolve()
ICON_FONT = args[args.index("--icons") + 1] if "--icons" in args else None
DEFAULT_CITY = "phl"
# What the app serves: everything else in the repo (build/, tests/, docs/, tool config) stays out of the cache.
APP_FILES = {"index.html", "manifest.webmanifest"}
APP_DIRS = {"css", "js", "lib", "icons", "data"}
BG = "#1e2226"


# ---------- icons ----------
def icon(size, pad, name):
    from PIL import Image, ImageDraw, ImageFont  # only needed when redrawing icons

    im = Image.new("RGB", (size, size), BG)
    d = ImageDraw.Draw(im)
    p = int(size * pad)
    d.rounded_rectangle([p, p, size - p, size - p], radius=int(size * 0.12), fill="white")
    q = p + int(size * 0.035)
    d.rounded_rectangle([q, q, size - q, size - q], radius=int(size * 0.095), fill="#1565c0")
    font = ImageFont.truetype(ICON_FONT, int((size - 2 * q) * 0.78))
    d.text((size / 2, size * 0.51), "P", font=font, fill="white", anchor="mm")
    im.save(APP / "icons" / name)


if ICON_FONT:
    (APP / "icons").mkdir(exist_ok=True)
    for size, pad, name in [
        (180, 0.12, "apple-touch-icon.png"),
        (192, 0.12, "icon-192.png"),
        (512, 0.12, "icon-512.png"),
        (512, 0.22, "maskable-512.png"),
        (32, 0.04, "favicon-32.png"),
    ]:
        icon(size, pad, name)

# ---------- manifest ----------
title = re.search(r"<title>(.*?)</title>", (APP / "index.html").read_text()).group(1)
(APP / "manifest.webmanifest").write_text(
    json.dumps(
        {
            "name": title,
            "short_name": "Parking",
            "description": "Can I park here, and until when? Street parking rules on a map.",
            "start_url": "./",
            "scope": "./",
            "display": "standalone",
            "orientation": "portrait",
            "background_color": BG,
            "theme_color": BG,
            "icons": [
                {"src": "icons/icon-192.png", "sizes": "192x192", "type": "image/png"},
                {"src": "icons/icon-512.png", "sizes": "512x512", "type": "image/png"},
                {"src": "icons/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"},
            ],
        },
        indent=2,
    )
    + "\n"
)
(APP / ".nojekyll").write_text("")

# ---------- index.html ----------
# Written in Prettier's style so `npm run format:check` passes without a reformat.
HEAD = """    <!-- pwa:head -->
    <link rel="manifest" href="manifest.webmanifest" />
    <link rel="icon" type="image/png" href="icons/favicon-32.png" />
    <link rel="apple-touch-icon" href="icons/apple-touch-icon.png" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="Parking" />
    <!-- /pwa:head -->
"""
FOOT = """    <!-- pwa:sw -->
    <script>
      if ('serviceWorker' in navigator)
        addEventListener('load', function () {
          navigator.serviceWorker.register('sw.js').catch(function () {});
        });
    </script>
    <!-- /pwa:sw -->
"""
html = (APP / "index.html").read_text()
html = re.sub(r"[ \t]*<!-- pwa:head -->.*?<!-- /pwa:head -->\n?", "", html, flags=re.S)
html = re.sub(r"[ \t]*<!-- pwa:sw -->.*?<!-- /pwa:sw -->\n?", "", html, flags=re.S)
anchor = re.search(r'<meta name="theme-color"[^>]*>\n', html)
body_end = re.search(r"^[ \t]*</body>", html, flags=re.M)
assert anchor and body_end and html.count("</body>") == 1, "index.html needs a theme-color meta and one </body>"
html = html[: anchor.end()] + HEAD + html[anchor.end() : body_end.start()] + FOOT + html[body_end.start() :]
(APP / "index.html").write_text(html)


# ---------- service worker ----------
def served(p):
    rel = p.relative_to(APP)
    in_app = str(rel) in APP_FILES or rel.parts[0] in APP_DIRS
    return p.is_file() and in_app and not rel.name.startswith(".")


files = sorted(str(p.relative_to(APP)) for p in APP.rglob("*") if served(p))
precache = ["./"] + [f for f in files if not f.startswith("data/") or f.startswith(f"data/{DEFAULT_CITY}/")]
h = hashlib.sha256()
for f in files:
    h.update(f.encode())
    h.update((APP / f).read_bytes())
ver = h.hexdigest()[:12]

(APP / "sw.js").write_text(f"""/* Generated by make_pwa.py. Do not edit by hand: re-run it after changing the app. */
const VERSION = 'pp-{ver}';
const FONTS = 'pp-fonts';
const PRECACHE = {json.dumps(precache, indent=2)};

self.addEventListener('install', e => {{
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
}});

self.addEventListener('activate', e => {{
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== FONTS).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
}});

// Saved copy first, network otherwise; whatever comes from the network is saved for next time.
function cacheFirst(cacheName, req, key) {{
  return caches.open(cacheName).then(c => c.match(key || req, {{ ignoreSearch: true }}).then(hit =>
    hit || fetch(req).then(res => {{
      if (res.ok || res.type === 'opaque') c.put(key || req, res.clone());
      return res;
    }})));
}}

self.addEventListener('fetch', e => {{
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {{
    e.respondWith(cacheFirst(VERSION, req, req.mode === 'navigate' ? './' : null));
  }} else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {{
    e.respondWith(cacheFirst(FONTS, req));
  }}
}});
""")
print(f"PWA ready in {APP}: version {ver}, {len(precache)} files precached, {len(files)} served")

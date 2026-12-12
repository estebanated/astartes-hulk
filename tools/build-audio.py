#!/usr/bin/env python3
"""
build-audio.py — regenerate the inlined sound bank.

    python3 tools/build-audio.py                 # build js/audio-assets.js
    python3 tools/build-audio.py --check         # verify the output is current
    python3 tools/build-audio.py --clean         # drop the download cache

What this does
--------------
Downloads the free/CC0 source clips listed in SOURCES, cuts the exact slices
listed in ASSETS with ffmpeg, base64-encodes them and writes js/audio-assets.js.
That single generated file is what the game actually loads, so the game keeps
running from a bare `file://index.html` with no asset folder and no CORS setup.

Swapping a clip
---------------
1. Point an ASSETS entry at another source file/slice (or add a new SOURCES
   entry for another CC0/CC-BY download).
2. Re-run this script.
3. If the licence needs a credit, update AUDIO_CREDITS.md too.

The mixer side (which clip plays for which weapon, at what gain, laid over the
synth or replacing it) lives in js/audio.js under RECIPES — edit there.

Requires: python3 + ffmpeg (with libopus) on PATH, and network on first run.
"""

import argparse
import base64
import hashlib
import json
import os
import shutil
import subprocess
import sys
import urllib.request
import zipfile
import zlib
from datetime import date

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, "tools", ".audio-cache")
OUT_JS = os.path.join(ROOT, "js", "audio-assets.js")

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120 Safari/537.36")

# ---------------------------------------------------------------------------
# Where the clips come from. `license`/`credit` are copied into the generated
# file so the provenance travels with the audio.
# ---------------------------------------------------------------------------
SOURCES = {
    "kenney_scifi": {
        "url": "https://opengameart.org/sites/default/files/sci-fi_sounds.zip",
        "file": "kenney_scifi.zip",
        "zip": True,
        "license": "CC0 1.0",
        "credit": "Kenney (kenney.nl)",
        "page": "https://kenney.nl/assets/sci-fi-sounds",
    },
    "kenney_impact": {
        "url": "https://kenney.nl/media/pages/assets/impact-sounds/"
               "87b4ddecda-1677589768/kenney_impact-sounds.zip",
        "file": "kenney_impact.zip",
        "zip": True,
        "license": "CC0 1.0",
        "credit": "Kenney (kenney.nl)",
        "page": "https://kenney.nl/assets/impact-sounds",
    },
    "bgsb_chainsaw": {
        "url": "https://bigsoundbank.com/UPLOAD/ogg/0707.ogg",
        "file": "chainsaw2.ogg",
        "license": "CC0 1.0",
        "credit": "Chainsaw #2 — Joseph Sardin, BigSoundBank.com",
        "page": "https://bigsoundbank.com/chainsaw-2-s0707.html",
    },
    # Mixkit's techno shelf: free for commercial use, no attribution required.
    # Plain, directly-downloadable MP3s (unlike Pixabay/StockTune, which are
    # Cloudflare-gated). Both beds below are 140 BPM.
    "mixkit_deck": {
        "url": "https://assets.mixkit.co/music/160/160.mp3",
        "file": "minimal-emotion.mp3",
        "license": "Mixkit Stock Music Free License",
        "credit": '"Minimal Emotion" — Alejandro Magaña (A. M.) / Mixkit',
        "page": "https://mixkit.co/free-stock-music/techno/",
    },
    "mixkit_title": {
        "url": "https://assets.mixkit.co/music/117/117.mp3",
        "file": "machine-drum-vibes.mp3",
        "license": "Mixkit Stock Music Free License",
        "credit": '"Machine Drum Vibes" — Alejandro Magaña (A. M.) / Mixkit',
        "page": "https://mixkit.co/free-stock-music/techno/",
    },
    # Kept as a documented alternative; not referenced by ASSETS any more.
    "incompetech_industrial": {
        "url": "https://incompetech.com/music/royalty-free/"
               "mp3-royaltyfree/Industrial%20Revolution.mp3",
        "file": "industrial-revolution.mp3",
        "license": "CC BY 4.0",
        "credit": '"Industrial Revolution" Kevin MacLeod (incompetech.com)',
        "page": "https://incompetech.com/music/royalty-free/",
    },
}

# ---------------------------------------------------------------------------
# The clips baked into the bank. `kind`:
#   clip  — take a slice (optionally fade the tail)
#   loop  — take a slice and crossfade its tail back onto its head so it loops
# `src` names a SOURCES entry; `path` is the file inside a zip when needed.
# ---------------------------------------------------------------------------
ASSETS = [
    # --- chainsword -------------------------------------------------------
    {
        "key": "chainIdle", "src": "bgsb_chainsaw", "kind": "loop",
        "start": 30.0, "length": 6.0, "xc": 0.5,
        "label": "Chainsword idle loop", "gain": 0.5, "mode": "loop",
        "why": "Steady 26-58s run of the recording; crossfaded so it loops clean.",
    },
    {
        "key": "chainRev", "src": "bgsb_chainsaw", "kind": "clip",
        "start": 11.0, "end": 13.2, "fade_out": 0.3,
        "label": "Chainsword rev burst", "gain": 0.55, "mode": "layer",
        "why": "The start-up rev-up — fired under the synth on every swing.",
    },
    {
        "key": "chainBite", "src": "kenney_impact",
        "path": "Audio/impactMetal_heavy_000.ogg",
        "kind": "clip", "end": 0.168, "fade_out": 0.04,
        "label": "Chainsword bite (metal)", "gain": 0.85, "mode": "layer",
        "why": "Short metallic clank layered under the chitin-tear synth.",
    },
    # --- bolter -----------------------------------------------------------
    {
        "key": "bolterShot", "src": "kenney_scifi",
        "path": "Audio/laserLarge_002.ogg",
        "kind": "clip",
        "label": "Bolter discharge", "gain": 0.85, "mode": "layer",
        "why": "Heavy energy blast layered under the gunshot synth crack.",
    },
    {
        "key": "bolterHit", "src": "kenney_scifi",
        "path": "Audio/explosionCrunch_003.ogg",
        "kind": "clip",
        "label": "Bolter impact", "gain": 0.8, "mode": "layer",
        "why": "Punchy explosion on top of the synth splash.",
    },
    # --- melta ------------------------------------------------------------
    {
        "key": "meltaShot", "src": "kenney_scifi",
        "path": "Audio/lowFrequency_explosion_001.ogg",
        "kind": "clip",
        "label": "Melta discharge", "gain": 0.9, "mode": "layer",
        "why": "Deep sub-blast under the fusion roar; gives the melta its weight.",
    },
    # --- music beds -------------------------------------------------------
    {
        "key": "music", "src": "mixkit_deck", "kind": "loop",
        "start": 32.0, "length": 40.0, "xc": 2.5, "channels": 2, "bitrate": "96k",
        "label": "Deck music bed (Minimal Emotion, 140 BPM)",
        "mode": "track",
        "why": "Minimal Emotion — the 40s stretch after the 30s build; "
               "crossfaded into a seamless loop for the decks.",
    },
    {
        "key": "musicTitle", "src": "mixkit_title", "kind": "loop",
        "start": 36.0, "length": 40.0, "xc": 2.5, "channels": 2, "bitrate": "96k",
        "label": "Title music bed (Machine Drum Vibes, 140 BPM)",
        "mode": "track",
        "why": "Machine Drum Vibes — the 40s run after the 36s intro, so the "
               "title screen opens on the full groove and loops cleanly.",
    },
]

DEFAULT_BITRATE = "80k"

# --- Ogg reproducibility ----------------------------------------------------
# ffmpeg stamps every Ogg stream with a random serial number (and a matching
# page CRC), so two builds of the same clip differ by ~24 bytes. That makes the
# generated file churn on every run and breaks `--check`. We rewrite the serial
# to a fixed value per key and recompute the page CRCs, so the bank is
# byte-stable and diffs only when the audio actually changes.
_CRC_TABLE = []
for _i in range(256):
    _r = _i << 24
    for _ in range(8):
        _r = ((_r << 1) ^ 0x04C11DB7) & 0xFFFFFFFF if _r & 0x80000000 \
            else (_r << 1) & 0xFFFFFFFF
    _CRC_TABLE.append(_r)


def _ogg_crc(data):
    crc = 0
    for b in data:
        crc = ((crc << 8) & 0xFFFFFFFF) ^ _CRC_TABLE[((crc >> 24) & 0xFF) ^ b]
    return crc


def normalize_ogg(data, key):
    """Pin the Ogg bitstream serial so encodes are reproducible."""
    serial = (zlib.crc32(key.encode()) & 0x7FFFFFFF) | 1
    buf = bytearray(data)
    i = 0
    while True:
        j = buf.find(b"OggS", i)
        if j < 0:
            break
        buf[j + 14:j + 18] = serial.to_bytes(4, "little")
        buf[j + 22:j + 26] = b"\x00\x00\x00\x00"
        nsegs = buf[j + 26]
        body = sum(buf[j + 27:j + 27 + nsegs])
        end = j + 27 + nsegs + body
        buf[j + 22:j + 26] = _ogg_crc(buf[j:end]).to_bytes(4, "little")
        i = end
    return bytes(buf)


# ---------------------------------------------------------------------------

def log(msg):
    print(msg, flush=True)


def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch(src_id):
    """Download (once) and return the path to the source file / extracted dir."""
    src = SOURCES[src_id]
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, src["file"])
    if not os.path.exists(path) or os.path.getsize(path) < 1024:
        log("  download %s" % src["url"])
        req = urllib.request.Request(src["url"], headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=120) as r, open(path, "wb") as f:
            shutil.copyfileobj(r, f)
    else:
        log("  cached   %s" % src["file"])

    if not src.get("zip"):
        return path

    out = os.path.join(CACHE, src_id)
    stamp = out + ".ok"
    if not os.path.exists(stamp):
        log("  extract  %s" % src["file"])
        shutil.rmtree(out, ignore_errors=True)
        with zipfile.ZipFile(path) as z:
            z.extractall(out)
        open(stamp, "w").close()
    return out


def resolve(asset, base):
    """Return the concrete input file for an asset."""
    if SOURCES[asset["src"]].get("zip"):
        return os.path.join(base, asset["path"])
    return base


def build_filter(asset):
    """ffmpeg filter graph for one asset (returns (graph, is_complex))."""
    if asset["kind"] == "loop":
        s = float(asset["start"])
        L = float(asset["length"])
        xc = float(asset.get("xc", 0.5))
        return (
            "[0:a]atrim=start=%g:end=%g,asetpts=N/SR/TB,asplit=3[c][h][b];"
            "[c]atrim=start=%g:end=%g,asetpts=N/SR/TB[tail];"
            "[h]atrim=start=0:end=%g,asetpts=N/SR/TB[head];"
            "[b]atrim=start=%g:end=%g,asetpts=N/SR/TB[body];"
            "[tail][head]acrossfade=d=%g:c1=tri:c2=tri[xf];"
            "[body][xf]concat=n=2:v=0:a=1[a]"
            % (s, s + L + xc, L, L + xc, xc, xc, L, xc),
            True,
        )
    # plain clip
    parts = []
    start = asset.get("start")
    end = asset.get("end")
    if start is not None or end is not None:
        trim_args = []
        if start is not None:
            trim_args.append("start=%g" % start)
        if end is not None:
            trim_args.append("end=%g" % end)
        parts.append("atrim=" + ":".join(trim_args) + ",asetpts=N/SR/TB")
    fo = asset.get("fade_out")
    if fo:
        if end is None:
            raise SystemExit("fade_out on %s needs an explicit end" % asset["key"])
        dur = end - (start or 0)
        parts.append("afade=t=out:st=%g:d=%g" % (max(0, dur - fo), fo))
    return ",".join(parts), False


def encode(asset, in_file, out_file):
    graph, complex_ = build_filter(asset)
    ch = str(asset.get("channels", 1))
    br = asset.get("bitrate", DEFAULT_BITRATE)
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", in_file]
    if graph:
        if complex_:
            cmd += ["-filter_complex", graph, "-map", "[a]"]
        else:
            cmd += ["-af", graph]
    cmd += ["-ac", ch, "-ar", "48000", "-c:a", "libopus", "-b:a", br,
            "-f", "ogg", out_file]
    subprocess.run(cmd, check=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--clean", action="store_true", help="delete the download cache")
    ap.add_argument("--check", action="store_true",
                    help="fail if js/audio-assets.js is out of date")
    args = ap.parse_args()

    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg not found on PATH")
    if args.clean:
        shutil.rmtree(CACHE, ignore_errors=True)
        log("cache cleared")
        return

    work = os.path.join(CACHE, "build")
    shutil.rmtree(work, ignore_errors=True)
    os.makedirs(work, exist_ok=True)

    assets_js = []
    meta_js = []
    total = 0
    for asset in ASSETS:
        log("· %s" % asset["key"])
        base = fetch(asset["src"])
        in_file = resolve(asset, base)
        if not os.path.exists(in_file):
            sys.exit("missing source for %s: %s" % (asset["key"], in_file))
        out_file = os.path.join(work, asset["key"] + ".ogg")
        encode(asset, in_file, out_file)
        raw = normalize_ogg(open(out_file, "rb").read(), asset["key"])
        total += len(raw)
        b64 = base64.b64encode(raw).decode("ascii")
        assets_js.append('  "%s": "data:audio/ogg;base64,%s",' % (asset["key"], b64))
        src = SOURCES[asset["src"]]
        meta_js.append(
            '  "%s": { label: %s, mode: "%s", gain: %s, source: %s, '
            'license: %s, credit: %s, url: %s },'
            % (asset["key"], json.dumps(asset["label"]), asset.get("mode", "sample"),
               json.dumps(asset.get("gain", 1)),
               json.dumps(src.get("page", src["url"])), json.dumps(src["license"]),
               json.dumps(src["credit"]), json.dumps(src["url"])))

    body = """'use strict';
/* ==========================================================================
   audio-assets.js — INLINED SOUND BANK  (generated)

   Every clip is embedded as a base64 data URI, so the game still runs from a
   bare file://index.html with no asset folder and no CORS problems.

   DO NOT EDIT BY HAND. Regenerate with:

       python3 tools/build-audio.py

   Which clip plays for which weapon, how loud, and whether it replaces or
   layers over the runtime synth is decided in js/audio.js (RECIPES).
   Sources, licences and swap instructions: AUDIO_CREDITS.md.

   generated: %s   (%d clips, %d B of audio)
   ========================================================================== */

window.AUDIO_ASSETS = {
%s
};

/* Provenance per key, kept next to the audio so credits travel with it. */
window.AUDIO_ASSET_META = {
%s
};
""" % (date.today().isoformat(), len(ASSETS), total,
       "\n".join(assets_js), "\n".join(meta_js))

    if args.check:
        current = open(OUT_JS).read() if os.path.exists(OUT_JS) else ""
        # ignore the date line when comparing, it changes every day
        def strip(s):
            return "\n".join(l for l in s.splitlines() if "generated:" not in l)
        if strip(current) != strip(body):
            sys.exit("js/audio-assets.js is out of date — re-run tools/build-audio.py")
        log("up to date")
        return

    with open(OUT_JS, "w") as f:
        f.write(body)
    log("wrote %s  (%d clips, %.1f kB of audio -> %.1f kB base64 file)"
        % (os.path.relpath(OUT_JS, ROOT), len(ASSETS), total / 1024,
           os.path.getsize(OUT_JS) / 1024))


if __name__ == "__main__":
    main()

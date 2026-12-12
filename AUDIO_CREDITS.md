# Audio credits & swap guide

The game's sound is a **runtime synth** (always present, the fallback) plus a
small **inlined sample bank** in `js/audio-assets.js`. This file records where
every clip came from, what its licence requires, what we *recommended but did
not use*, and exactly how to swap a clip out later.

- Bank size: **8 clips, 1,154 kB of audio → ~1,542 kB** as base64.
- Format: **Ogg Opus**, 48 kHz, 80 kbps mono (SFX) / 96 kbps stereo (music).
- Everything is embedded as a data URI, so the game still runs from a bare
  `file://index.html` with no asset folder and no CORS setup.

---

## 1. What's in the build now (the "added" list)

| key | clip | source & page | licence | slice | wired as |
| --- | --- | --- | --- | --- | --- |
| `chainIdle` | Chainsaw #2 | [BigSoundBank 0707](https://bigsoundbank.com/chainsaw-2-s0707.html) | **CC0** | 30–36 s, 0.5 s crossfade → 6 s loop | chainsword motor — `mode: loop`, gain 0.5 |
| `chainRev` | Chainsaw #2 | [BigSoundBank 0707](https://bigsoundbank.com/chainsaw-2-s0707.html) | **CC0** | 11–13.2 s | layered under `chainSwing`, gain 0.45 |
| `chainBite` | `impactMetal_heavy_000` | [Kenney Impact Sounds](https://kenney.nl/assets/impact-sounds) | **CC0** | full (0.17 s) | layered under `chainBite` (hit), gain 0.85 |
| `bolterShot` | `laserLarge_002` | [Kenney Sci-Fi Sounds](https://kenney.nl/assets/sci-fi-sounds) | **CC0** | full (0.75 s) | layered under `boltgun`, gain 0.85 |
| `bolterHit` | `explosionCrunch_003` | [Kenney Sci-Fi Sounds](https://kenney.nl/assets/sci-fi-sounds) | **CC0** | full (1.56 s) | layered under `boltImpact`, gain 0.80 |
| `meltaShot` | `lowFrequency_explosion_001` | [Kenney Sci-Fi Sounds](https://kenney.nl/assets/sci-fi-sounds) | **CC0** | full (1.01 s) | layered under `melta`, gain 0.90 |
| `music` | *Minimal Emotion* | [Mixkit — Techno](https://mixkit.co/free-stock-music/techno/) | **Mixkit Free** | 32–72 s, 2.5 s crossfade → 40 s loop | deck bed (`musicMode: sample`) |
| `musicTitle` | *Machine Drum Vibes* | [Mixkit — Techno](https://mixkit.co/free-stock-music/techno/) | **Mixkit Free** | 36–76 s, 2.5 s crossfade → 40 s loop | title/roster/briefing bed |

### Why these choices
- **Chainsword** — the shortlist called for BigSoundBank's chainsaw (CC0). The
  recording is 118 s of a saw being started and run; the steady 26–58 s stretch
  makes a clean idle loop, and the 11–13 s start-up rev makes the swing accent.
  The idle runs through a low-pass and is kept quiet, so it revs up on attack
  rather than droning.
- **Bolter / melta** — Kenney's Sci-Fi pack has no gunshots, so the bolter is a
  heavy energy blast (`laserLarge`) *layered under* the existing gunshot synth,
  and the melta is a deep sub-blast (`lowFrequency_explosion`) under the fusion
  roar. Both keep the synth body, so the weapons still punch.
- **Music** — two Mixkit techno tracks at 140 bpm. *Minimal Emotion* is the
  deck bed: a steady, percussion-forward 40 s stretch with enough space for the
  weapon mix. *Machine Drum Vibes* is the title/menu bed: its 36 s intro builds
  into the groove, so the loop starts after the intro and opens the menu at full
  stride. Both are crossfaded into seamless 40 s loops.

---

## 2. Licence obligations

**None.** Every clip is either **CC0** (public domain) or under the **Mixkit
Stock Music Free License**, which permits commercial and non-commercial use with
**no attribution**. Nothing here obliges you to credit anyone — you can ship it
as-is.

Attribution is not required, but appreciated. A credits line such as:

- "Minimal Emotion" — Alejandro Magaña (A. M.), via Mixkit.
- "Machine Drum Vibes" — Alejandro Magaña (A. M.), via Mixkit.
- Kenney (kenney.nl) — Sci-Fi Sounds & Impact Sounds (CC0).
- "Chainsaw #2" — Joseph Sardin, BigSoundBank.com (CC0). *(BigSoundBank asks,
  without obligation, for "Additional sounds: Joseph Sardin – BigSoundBank.com".)*

> If you swap in a **CC BY-NC** clip, the game stops being releasable
> commercially. The Mixkit, Pixabay and CC0 shelves are all safe; plain
> **CC BY** is fine too, as long as you add the credit.

---

## 3. Recommended but **not** in the build

These came out of the sourcing pass. They are drop-in candidates if you want to
audition something different — swap any of them in via `tools/build-audio.py`
(section 5). Licences noted so you can pick a risk level.

### Music — dark techno / industrial / darksynth

| Source | Licence | Notes |
| --- | --- | --- |
| [Pixabay — Dark Techno](https://pixabay.com/music/search/dark%20techno/) | Pixabay Content Licence | No attribution, commercial, **best default** if you want to swap |
| [Pixabay — Industrial Techno](https://pixabay.com/music/search/industrial-techno/) | Pixabay Content Licence | Bigger, drubbier selections |
| [StockTune — Dark Techno](https://stocktune.com/free-songs/dark-techno) | Public domain | No attribution; Cloudflare-gated downloads |
| [Free Music Archive — Industrial](https://freemusicarchive.org/genre/Industrial/) / [Techno](https://freemusicarchive.org/genre/Techno/) | CC (per track) | Check each track's licence |
| [Kevin MacLeod / Incompetech](https://incompetech.com/music/royalty-free/music.html) | CC BY 4.0 | Needs a credit; the *previous* pick — melodic, "churchy" |
| [TeknoAXE](https://teknoaxe.com/) | CC BY | Whole *Industrial* genre |
| [White Bat Audio](https://whitebataudio.com/) | Free w/ credit | *"License to Kill"*, *"Agent of Chaos"*, *"Filth"* — very 40k |
| [Mixkit — Techno](https://mixkit.co/free-stock-music/techno/) | Mixkit Free | **what we used** — *Minimal Emotion* + *Machine Drum Vibes*, 140 bpm, no attribution |
| [Fesliyan Studios — Techno](https://www.fesliyanstudios.com/royalty-free-music/downloads-c/techno-music/42) | Free w/ credit | — |
| [Aim To Head](https://www.youtube.com/@AimToHeadOfficial) | Copyright-free | Dark techno / EBM on YouTube |

### Weapon SFX

**Chainsword** — [BigSoundBank Chainsaw #2](https://bigsoundbank.com/chainsaw-2-s0707.html) (CC0, *used*) ·
[Pixabay chainsaw](https://pixabay.com/sound-effects/search/chainsaw/) (no attribution) ·
[Freesound chainsaws](https://freesound.org/) (filter to CC0; account needed) ·
[ZapSplat "Chainsaw idling"](https://www.zapsplat.com/music/chainsaw-idling/) (credit required).

**Bolter** — [Kenney Sci-Fi Sounds](https://kenney.nl/assets/sci-fi-sounds) (CC0, *used*) ·
[Kenney Impact Sounds](https://kenney.nl/assets/impact-sounds) (CC0, *used*) ·
[Pixabay gun](https://pixabay.com/sound-effects/search/gun/) /
[explosion](https://pixabay.com/sound-effects/search/explosion/) ·
[Sonniss GameAudioGDC bundle](https://sonniss.com/gameaudiogdc/) (royalty-free, no
attribution, no AI training) · [Mixkit warfare](https://mixkit.co/free-sound-effects/warfare/).

**Melta** — [Kenney Sci-Fi Sounds](https://kenney.nl/assets/sci-fi-sounds) (CC0, *used*) ·
[Pixabay laser-beam](https://pixabay.com/sound-effects/search/laser-beam/) /
[laser-charge](https://pixabay.com/sound-effects/search/laser%20charge/) /
[energy-weapons](https://pixabay.com/sound-effects/search/energy%20weapons/) ·
[Freesound energy/laser](https://freesound.org/) · [Mixkit technology](https://mixkit.co/free-sound-effects/technology/).

**Grab-bags** — [Kenney audio (all CC0)](https://kenney.nl/assets/category:Audio) ·
[OpenGameArt SFX](https://opengameart.org/art-search-advanced?field_art_type_tid%5B%5D=13) ·
[ZapSplat](https://www.zapsplat.com/).

### Why Mixkit, and not Pixabay / StockTune
The shortlist's first choices were **Pixabay** and **StockTune**; both sit behind
Cloudflare and refuse scripted downloads, so neither can be baked in by
`tools/build-audio.py`. **Mixkit** was already on the list, serves plain MP3s and
needs no attribution — so both beds come from there. To use a Pixabay track
instead, download the file by hand, drop it in `tools/.audio-cache/`, and point
the `music` or `musicTitle` entry in `tools/build-audio.py` at it (section 5).

Other Mixkit techno tracks worth A/B-ing (all free, no attribution):
*Minimal Techno 01* (162), *Deep Techno Ambience* (134), *Dub Techno Groove*
(133). Change the `url` in the `mixkit_deck` or `mixkit_title` source to the
other `assets.mixkit.co/music/<id>/<id>.mp3` and rebuild.

Direct audition links (click to play; no download needed):

- [Minimal Emotion — deck bed](https://assets.mixkit.co/music/160/160.mp3)
- [Machine Drum Vibes — title bed](https://assets.mixkit.co/music/117/117.mp3)
- [Minimal Techno 01](https://assets.mixkit.co/music/162/162.mp3)
- [Deep Techno Ambience](https://assets.mixkit.co/music/134/134.mp3)
- [Dub Techno Groove](https://assets.mixkit.co/music/133/133.mp3)

---

## 4. How the runtime uses the clips

In `js/audio.js` there is one table, `RECIPES`:

```js
const RECIPES = {
  chainIdle:  { asset: 'chainIdle',  mode: 'loop',  gain: 0.50 },
  chainRev:   { asset: 'chainRev',   mode: 'layer', gain: 0.45, rearm: true },
  chainBite:  { asset: 'chainBite',  mode: 'layer', gain: 0.85 },
  boltgun:    { asset: 'bolterShot', mode: 'layer', gain: 0.85 },
  boltImpact: { asset: 'bolterHit',  mode: 'layer', gain: 0.80 },
  melta:      { asset: 'meltaShot',  mode: 'layer', gain: 0.90 },
};
```

- `mode: 'sample'` — the clip **replaces** the synth for that effect.
- `mode: 'layer'` — the clip plays **under** the synth (what we use, so the
  weapons keep their punch).
- `mode: 'loop'` — a sustained voice; the chainsword motor revs via playback
  rate and a low-pass, not gain alone.
- `rearm` — optional lock: the clip cannot retrigger until it has finished
  (`true` = its own length). Used by `chainRev` so a held attack can't stack
  revs.

Handy bits:
- `SND.sampleKeys` — which clips actually decoded (debugging).
- `SND.setMusicMode('synth' | 'sample')` / `SND.musicMode` — switch the bed.
- `SND.setMusicScene('deck' | 'title')` / `SND.musicScene` — choose the deck or
  menu bed (`music` / `musicTitle`).
- Fallback: no bank, a failed decode, or an unsupported codec ⇒ the synth plays.
  The game never goes silent.

> **Chainsword rev, by design:** the sampled rev fires only on the *rising edge*
> of the attack button (`SND.chainSwing(fresh)`), so holding LMB revs **once**
> and the continuous motor loop (`chainStart`/`chainRev`) carries the sustain.
> Without that edge check, a 0.28 s swing cadence would restart a 2 s rev sample
> ~7× a second and pile them on top of each other. The `rearm` lock is the belt
> to that braces: even rapid tapping can't overlap two revs.

> **First things to audition:** the bolter/melta `layer` gains if the synth under
> the clip feels too thick, and the music beds (`SND.setMusicMode('synth')` for an
> instant A/B against the runtime arrangement). `mode: 'sample'` on any row
> retires that synth entirely.

---

## 5. Swapping or adding a clip

1. **Pick a source.** Put its URL in `SOURCES` in `tools/build-audio.py`
   (`zip: True` if it's an archive). The `license`/`credit` strings there are
   copied into the generated file as provenance.
2. **Describe the slice** in `ASSETS` — `kind: 'clip'` (with optional
   `start`/`end`/`fade_out`) or `kind: 'loop'` (with `start`, `length`, `xc` for
   the crossfade). `src` names a `SOURCES` key; `path` is the file inside a zip.
3. **Regenerate the bank:**
   ```sh
   python3 tools/build-audio.py          # writes js/audio-assets.js
   python3 tools/build-audio.py --check  # CI-style "is it current?" check
   python3 tools/build-audio.py --clean  # drop the ~23 MB download cache
   ```
   Needs `ffmpeg` (with libopus) and network on the first run. Downloads are
   cached under `tools/.audio-cache/`.
4. **Wire the mix** in `RECIPES` (section 4) if the key is new.
5. **Update the credit** here and in `README.md` if the licence needs one.

To audition something without rebuilding:
```js
GAME;                    // the running game
SND.sampleKeys;          // what's loaded
SND.setMusicMode('synth');   // A/B the beds against the arrangement
SND.setMusicScene('title');  // switch to Machine Drum Vibes
SND.setMusicScene('deck');   // switch back to Minimal Emotion
```

---

## 6. Format / browser notes

- **Opus-in-Ogg** decodes in Chrome, Edge and Firefox. Safari may refuse it —
  in which case the game silently falls back to the synth. If you want full
  Safari support, change the encoder in `tools/build-audio.py` from
  `libopus`/`ogg` to `libmp3lame`/`mp3` and the mime in the `data:` URI to
  `audio/mpeg`; expect a larger file and a possible ~25 ms loop seam.
- **Why base64?** Browsers block `fetch`/`decodeAudioData` on `file://` URLs, so
  a plain asset folder wouldn't load when you double-click `index.html`. The
  data URIs sidestep CORS entirely at the cost of repo size.
- **Loop quality** — loops are cut with a triangular crossfade of the tail back
  onto the head (`xc` seconds), so the 6 s chainsaw loop and both 40 s music beds
  join without a click.

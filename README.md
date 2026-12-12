# SPACE HULK: PURGE

A top-down, one-hit-kill action game that runs in the browser. You are a lone
Space Marine boarding a drifting space hulk, and the Tyranids are already
inside. Move fast, hit first, and never let anything touch you — one contact is
death. Every tile, sprite, light and weapon synth is generated at runtime, and
the handful of sampled sounds and both music beds are inlined into the source as
base64 — so there is nothing to install, no asset folder, and no server needed.

If *Hotline Miami* were a Warhammer 40,000 boarding action, this is that.

## Running it

Just open `index.html` in a desktop browser (Chrome, Edge, Safari or Firefox).

- Double-click the file, or drag it into a browser window.
- No build step, no dev server, no npm install, no internet connection.

> Sound is Web Audio throughout: a runtime synth for most effects, layered with
> a few CC0 samples baked into `js/audio-assets.js` (see `AUDIO_CREDITS.md`).
> Browsers block audio until you interact with the page, so click **once**
> anywhere (or press a key) and the soundtrack kicks in.

## Controls

| Input | Action |
| --- | --- |
| **Mouse** | Aim (the camera leans toward the cursor) |
| **W A S D** | Move |
| **Left click / J** | Attack — chainsword or bolter, whichever is equipped |
| **Right click / K** | Shove — powered-armour push; stuns what it hits for 0.75 s |
| **Space / Shift** | Combat roll — fast dash, brief invulnerability. Chainsword drawn, it also bowls over xenos ahead (0.75 s stun) and cuts those flanking the line. Roll head-on into a leaping hormagaunt to win the charge and burst it. With the chainsword pickup, the opening burst also cuts flanks and rear |
| **1 / 2 / 3 / wheel** | Swap weapon (chainsword ↔ bolter ↔ meltagun) |
| **X** | Open / close a bulkhead door |
| **R** | Reload the firearm in hand |
| **E** | Celeritas Reflex — one 8-second burst per 25,000 points |
| **Esc / P** | Pause |
| **M** | Mute / unmute |
| **- / =** | Music and effects volume |
| **F** | Fullscreen |

Celeritas Reflex is earned, not timed: every **25,000 points** on the current deck banks
one charge. **E** spends a charge and slows the world to 35% for **8 seconds**
while the marine keeps his normal speed. The bottom-right HUD panel shows the
charge meter, the READY count, and the seconds left on an active burst. A
restart clears unspent charges.

### USB controller

The game uses the standard **Gamepad API** and needs no setup. Keyboard and
mouse stay the default, but a pad that is already connected when the page boots
takes over straight away — the title screen swaps its key grid for the pad
bindings and the reticle moves to the canvas. Plug one in later and press any
button once: that press is the handshake, and the next input is already the
controller's. The right stick is matched to the pad's axes automatically, so
unusual raw-HID layouts still work. Generic raw-HID pads are detected
automatically too: the right stick can sit on axes 3/4, the D-pad can be a hat
on axes 9/10 or direction buttons 0–3, and raw face buttons are read from 12–15
in Y/X/B/A order, so the bottom A is button 15. All of that drives the game.

| Pad | Action |
| --- | --- |
| **Left stick** | Move (analog — a half tilt walks) |
| **Right stick** | Aim / rotate only |
| **RT** | Fire / swing |
| **LT** | Shove |
| **A** | Combat roll |
| **X** | Bulkhead door |
| **R3** | Reload the firearm in hand |
| **B** | Celeritas Reflex |
| **Y / LB / RB** | Swap weapon |
| **START** | Pause / resume |
| **D-pad or left stick · A · B** | Menus: navigate, confirm, back |

On the pad the bolter and meltagun get a much wider, full-strength aim assist
(~40° either side of the stick, out to 820 px) and the bolter loses its
movement spread, so the twin-stick game stays fast and readable. The melta is
greedier still: it picks the angle that puts the most xenos inside the lance.
Moving the mouse or touching the keyboard hands control straight back, and the
title screen follows whichever input is live.

## The decks

Five boarding actions, each a hand-drawn ASCII deck plan. Clear the objective
and the next bulkhead opens.

| # | Deck | Objective | Par |
| --- | --- | --- | --- |
| 1 | **DOCKING SPINE** — *Operation: Wet Deck* | Purge every xeno | 70 s |
| 2 | **GUNNERY DECK** — *Operation: Cold Iron* | Destroy 3 spore chimneys · armor cache | 110 s |
| 3 | **REACTOR CATACOMBS** — *Operation: Litany of Hate* | Destroy 4 spore chimneys · **meltagun cache** · armor cache | 150 s |
| 4 | **SPECIMEN VAULT** — *Operation: Sterilise* | Destroy 5 spore chimneys · **meltagun from the start** | 190 s |
| 5 | **INFECTED BRIDGE** — *Operation: Exterminatus* | Kill the **hive tyrant** · **meltagun cache** | 250 s |

- **Purge** decks are a straight extermination — kill everything that moves.
- **Nests** decks hide spore chimneys that keep birthing xenos. Blow the last
  chimney and the deck goes into a slow-motion purge cascade before it clears.
- Deck 5 ends with a **carnifex** in the vault and, in the final chamber, a
  **hive tyrant**. Kill the tyrant and the deck is done — the chimneys can keep
  breathing, it will not matter. The meltagun cache and a spare flak plate sit
  in the last chamber before the pit, so you can carry both into the throne
  room.
- Deck 4 hands you the meltagun at the door and puts a canister in the central
  corridor. Its vault dividers are only two blocks thick — burn your own
  shortcuts, and remember every wall you open is a charge you cannot spend on
  the brood. A **carnifex** is loose in the lower-left vault; one melta blast
  ends it, but if the canister is dry it is a real fight.

Progress and best times are saved to `localStorage` under
`astartes-hulk-save-v1`.

## The arsenal

**Chainsword** — instant, silent, unlimited. The swipe cuts its whole arc: one
bite clears a gaunt or hormagaunt, a warrior takes two, a carnifex takes seven.
Every swipe runs the same one-way cut — a short draw-back, a fast sweep across
the front and a recovery — with a pale swipe arc showing the teeth's path
during the active frames. It no longer alternates sides and no longer hitches
or slows on contact; the cut keeps its speed through a wall or xeno. A wider
ring beyond the teeth only bats xenos back one body length — no damage, just
breathing room when a pack closes in. The blade is lethal; the shove is what
buys you the next swing.

**Bolter** — mass-reactive rounds that detonate on impact. One direct hit
kills a gaunt, and the splash shreds a tight knot of them (and ripper swarms)
all at once. Limited magazine and reserve; pick up bolt magazines on the deck.
Three spare magazines are racked in the hive tyrant's chamber for the final fight.

**Meltagun** *(found on Deck 3, issued at the start of Deck 4, and cached on Deck 5 before the hive tyrant)* — a white-hot fusion lance and the heaviest
thing you can carry. It hitscans a wide corridor in front of the marine, burns
the bulkhead blocks in its path clean out of the deck, and melts carapace,
spore chimneys and doors alike — anything it touches below a bio-titan simply
dies, warriors and carnifexes included. It is ammo-tight — three charges in the
canister and a slow reload — so use it at point-blank and pick your moment.
**Melta canisters** (Deck 4's central corridor) add three charges.
The tyrant's carapace eats most of the lance: five blasts to put it down.

**Aim magnetism** — both guns carry a small amount of it (`Player.assistAim`).
If a xeno sits inside a narrow ~11° cone of the crosshair, and you have a clear
line to it, the shot bends onto it. It only forgives near-misses at speed: it
never drags a round somewhere you were not already aiming, and it will not bend
one through a bulkhead. The chainsword gets none of it — melee stays the skill
check. Tune it with `aimAssistCone` / `aimAssistStrength` in `PLAYER`.

**Flak plates** — the only thing between you and death. You start with two and
can carry three. A spine round chips half a plate; a xeno reaching you costs a
full one. Any absorbed hit grants a moment of invulnerability. A killing blow
from a **carnifex** or the **hive tyrant** does not leave a corpse — the marine
comes apart in blood, ceramite and a spinning helmet.

**Ichor stains** — a xeno that dies within arm's reach spatters the marine's
armour. It builds through four purely cosmetic stages — clean, spattered, very
bloody, drenched — at **2, 8 and 18** nearby kills. Every xeno killed in reach
counts as one; a **spore chimney** destroyed within the same reach counts as
**four**. Kills further out leave him clean. Claiming a **flak plate** scrubs
the armour back to clean, however much is on it. The counter is
`Player.bloodPoints` / `Player.bloodStage`, advanced by `Player.addBlood()`,
cleared by `cleanBlood()` and painted by `Renderer.drawPlayerBlood()`.

**Chainsword dash** — the combat roll changes character with the chainsword in
hand. The instant it starts, everything within arm's reach is thrown radially
clear and stunned for 0.75 s — front, flank and back. Anything caught in a
narrow cone ahead is hurled too; anything flanking the dash line takes a light
cut. A gaunt, hormagaunt or ripper flung into a bulkhead at speed does not
bounce: it bursts and leaves a flat violet splat on the plate. It costs nothing
but the cooldown, so the sword is now a mobility weapon as much as a melee one.
Swap to a gun and the roll goes back to being a pure dodge against anything
except a leaping **hormagaunt**: if the red xeno is committed toward you and you
roll straight back into it, the marine wins the head-on charge and the
hormagaunt bursts into carapace and ichor. A strike landed during the roll or
within **0.30 s** of it finishing hits at **double damage**; the same window
doubles the **shove**. The shove is blocked by bulkheads — it cannot reach
through a wall or a closed door — and everything it catches is held for 0.75 s.

**Chainsword pickup** — the `S` crate on Deck 1, Deck 2, Deck 4 and in the far
right corner of Deck 5's entry chamber upgrades the dash. The opening burst
becomes a full 360° chainsword spin: the forward cone is still shoved clear
exactly as before, while anything at the flank or rear takes a full sword bite.
It is a permanent per-deck upgrade, not a timed buff, and it only applies while
the chainsword is in hand. Pick it up again after a restart. Once claimed, the
bottom-left chainsword slot reads **SPIN READY** and flashes **SPINNING** while
the dash cut is live. The bolter reload bar rides just above the marine rather
than at the bottom of the screen.

**Remains** — a chainsword kill leaves a faded whole corpse on the deck. The
body is drawn as-is, with no slicing animation, and its eye sockets are dark
instead of glowing red. A bolter kill blows the xeno into a fan of persistent,
faded chunks
and leaves a sparse trail of small ichor splatters as they slide. Both body-
leaving deaths spill **20% less** ichor than a normal kill. The meltagun still
vaporises the whole body, leaving no corpse. Remains persist until the deck is
restarted or the next level loads; `Game.spawnCorpse()` and
`Game.spawnBolterRemains()` in `js/main.js` create them, and
`Renderer.drawCorpses()` / `drawRemains()` in `js/render.js` draw them beneath the
bulkheads.

## The swarm

| Xeno | Behaviour |
| --- | --- |
| **Termagant** | Shuffling gun-fodder; walks straight at you |
| **Hormagaunt** | Fast; rears back, then makes a telegraphed aimed pounce (0.72 s tell, slower than the tyrant). Contact costs one armour plate, not a kill. A hit during the wind-up cancels it; a combat roll straight into the leap wins the head-on charge and bursts it |
| **Ripper swarm** | Five small rippers scurry around one shared body and hitbox, each on its own gait and line of drift; the pack still dies to bolt splash as one unit. When another xeno is already pinning you from the front, rippers swing wide to the nearer flank, lock that side while you stand still, and re-read it as you move |
| **Tyranid warrior** | Armoured (two bites) and spits warp-spine rounds at range |
| **Carnifex** | An elite. Huge, armoured, and hits like a bulkhead door. Killing you gibs you |
| **Hive tyrant** | The final boss. Tougher than a carnifex, spits spines, and bellows fresh broods out of its hide. Killing you gibs you; killing it tears it apart |
| **Spore chimney** | Immobile nest; harm it and it shrieks for help. The scream travels by line of sight — bulkheads and closed doors stop it — and every xeno that hears it converges on the chimney; any that can see you hunts directly |

Xenos path with a single BFS flow field recomputed from the marine every
0.22 s — they will smash through bulkhead doors and nests to reach you.

**Wall vents.** Service grilles are set into the deck walls and watch a
straight lane into the room — a 10-tile line that stops at the first bulkhead.
Cross that lane and the grey-barred cover blows out of its frame with a
shriek, clatters across the deck and slides to a stop. The torn hole left in
the wall is where the brood emerges: **3–6** small xenos (termagant, hormagaunt
or ripper, chosen at random). The brood is already hunting: all of it comes
straight for the marine. Each deck carries one more
vent than the last (1 on Deck 1 through 5 on Deck 5), placed randomly on every
load. A vent never opens onto the insertion room, and in a long hall it can only
sit on an end wall where its lane runs the length of the hall, never on a side
wall in the middle. One vent in four also has a **flak plate** racked on the
deck **three tiles directly in front of it**, in the same room when the lane
allows it. Vent placement and drops are `Levels.makeVents()` in
`js/levels.js`; the grille behaviour lives in `Vent` in `js/entities.js`.

Each **spore chimney** keeps at most **10** of its own children alive at once
(`Nest.broodCap` in `js/entities.js`). Hit that cap and it stops breeding until
you thin the brood out, then it starts again — a renewable threat, not an endless
one. The deck-wide ceiling (`spawnCap` in `js/main.js`) still bounds the deck as
a whole; the per-nest cap stops any single chimney from claiming that budget on
its own.

**Ichor, not blood.** Tyranids have no red blood in the lore — they bleed a
corrosive *ichor*, described as **black** (*Codex: Tyranids*, 4th ed.: "black
ichor spurted…") and as **violet** (*Codex: Tyranids*, 4th ed.: the snows
"stained arterial purple with Tyranid ichor", Battle for Macragge). So the brood
here bleeds **violet**; the marine still bleeds red. The split lives in
`fluidKind()` in `js/render.js`. Evidence:
[Lexicanum — Acid Blood](https://wh40k.lexicanum.com/wiki/Acid_Blood) ·
[r/40kLore](https://www.reddit.com/r/40kLore/comments/gt5bd3/which_color_have_tyranid_blood/) ·
[r/Tyranids](https://www.reddit.com/r/Tyranids/comments/1ekikod/what_colour_is_tyranid_blood/).

## Bulkheads

The deck plate is destructible, but only just:

| Weapon | Effect on a wall block |
| --- | --- |
| **Chainsword** | Scabs it — cracks, chipped holes, bent rebar. Still solid. A few splinters spill onto the adjacent deck. |
| **Bolter** | The same. The detonation also scabs the plates around the impact and knocks loose a handful of chips. |
| **Meltagun** | Burns the block out entirely: it becomes walkable rubble, and every plate around it is cracked. A spill of larger chunks lands on the nearby floor tiles. |

A damaged block (`T_WALL_D`) still stops movement, sight, bolts and the brood's
flow field; it just looks like it has taken a beating. Only the melta opens a
hole, which makes the fusion lance a breaching tool as well as a weapon: carve a
shortcut into a sealed room, or open a second way into the tyrant's pit. The
loose floor rubble is cosmetic — `Game.scatterWallRubble()` in `js/main.js`
drops it into adjacent open tiles, and `Renderer.drawRubble()` draws it beneath
the bulkhead faces.

Damage lives in `Game.damageTile()` / `destroyTile()` in `js/main.js` — power 1
chips, power 2 burns out. Rubble is `T_RUBBLE`, a walkable tile that stamps
debris over the deck; both ids sit next to the rest in `js/levels.js`. Chip and
collapse sounds come from `SND.crumble()`.

## The menus

The briefing screens are dressed as a brass shrine bolted over a dead deck:
chamfered armour plates, corner brackets, a hazard rail, a winged-skull crest
and a data strip along the foot. The plate retints itself per screen — teal for
a briefing, oxidised red when you die, gold for a clean purge.

- **The title card** stacks the wordmark: *SPACE HULK* in quiet brass over a
  much larger *PURGE* carrying the lit-trim gradient. The title block is
  centred; the lore under it stays left-aligned so it still scans.
- **Deck roster** reads like a mission terminal: threat tiers (SEDITION →
  DAMNATION), difficulty pips, hazard-hatched SEALED cards, and a wax **PURGED**
  stamp on any deck you have sanitised.
- **Cogitator handshake** types out line by line on the title screen; the boot
  log signs off with `PROTOCOL "DANKTIDE" — ENGAGED`.
- **Litanies** are drawn at random on the title, roster, pause, death and
  victory screens, so the loading screen never repeats itself.

The chrome is built by `UI.dress()` in `js/ui.js`, so `index.html` and the
headless harness get the same furniture from a single place. Trim colours and
the plate gradient live in the `--trim-*` / `--brass*` variables at the top of
`css/style.css`; the short-screen pass at the bottom keeps everything above the
fold at 720p.

The previous menu styling is archived in `.danktide-revert/` — run
`./.danktide-revert/RESTORE.sh` to put it back.

## The HUD

The in-game interface wears the same armour as the menus. A gunmetal bezel runs
around the whole viewport with a brass rim, corner brackets, rivets and hazard
chevrons, and the winged skull is mounted at top centre. The crest is the same
`U.crest` path data the menu uses, drawn here into a canvas `Path2D`, so the two
can never drift apart. The bezel costs 13 px on each edge; HUD content is inset
26 px so nothing sits under it, and the boss bar drops to y = 58 to clear the
crest.

Weapon slots are chamfered plates — the live weapon gets a brass edge and a red
glow, an empty chamber goes red, unowned slots grey out. Armour pips are wide
chamfered cells with a brass edge and fill from the left, so a half plate reads
as a half-filled cell. When the last plate is gone the empty cells pulse red and
throw a red glow, making the unarmoured state unmistakable. A thin rule
separates the deck name from the objective line. It is all vector work in
`Renderer.drawFrame()` / `drawHUD()` in `js/render.js`; there are no image
assets.

The pre-HUD game files are archived in `.hud-revert/` — run
`./.hud-revert/RESTORE.sh` to roll back the bezel and destructible walls.

## Music and audio

There are two music systems, and you can switch between them at runtime:

- **The inlined beds** *(default)* — two 140 BPM Mixkit techno loops, crossfaded
  seamlessly and baked into `js/audio-assets.js` as base64. *Minimal Emotion*
  scores the decks; *Machine Drum Vibes* plays on the title, roster and briefing
  screens. Each deck still drops in at a different point of its loop, so no two
  levels open the same way.
- **The runtime arrangement** — a **130 BPM dark techno** engine built on a
  25 ms lookahead Web Audio scheduler: a driving four-to-the-floor kick, a
  saturated rolling bass, a cold square-wave ostinato, a low detuned drone,
  tight hats and struck-steel industrial accents, all run through a tanh
  saturator, a tempo-synced dotted-eighth delay, a plate/cathedral reverb and a
  sidechain duck bus. The key never resolves — the loop sits on an A-minor drone
  and leans on a Phrygian flat-second bar for its dread. It runs on a **32-bar
  cycle** — intro / build / drop / break / build / drop — and the mix opens up
  with `intensity`, which the game drives from your current combo and how many
  xenos are hunting you: the calmer the deck, the sparser the music; the deeper
  the swarm, the harder it drives.

`SND.setMusicMode('synth')` swaps back to the arrangement; `'sample'` returns to
the beds. `SND.setMusicScene('title' | 'deck')` chooses which sampled bed is
playing.

Weapon reports are now a runtime synth **layered** with a real recording: the
chainsword motor is a looping chainsaw, revved by playback rate and kept as a
whisper at idle until a swing opens it up, with a metallic bite on the hit; the
bolter is a heavy energy discharge under the gunshot crack; the meltagun is a
deep sub-blast under the fusion roar. Chitin crunches, tyranid screeches,
ceramite clangs, bulkhead servos and hull breaches are still pure synthesis. If
a clip is missing, still decoding, or the browser refuses the codec, every sound
falls back to the synth automatically — nothing ever goes silent.

Clip sources, licences and how to swap them: **`AUDIO_CREDITS.md`**.

## Project layout

```
index.html          game shell, canvas and overlay markup
css/style.css       brass menu chrome, scanlines and vignette
js/utils.js         helpers, tile ids and procedural canvas textures
js/audio-assets.js  GENERATED base64 sound bank (CC0 clips + two music beds)
js/audio.js         synth engine, sample mixer (RECIPES) and every sound effect
js/levels.js        the five ASCII deck plans and Levels.build()
js/entities.js      physics, doors, nests, projectiles, xeno AI and death causes
js/player.js        the Astartes — movement, sword, bolter, dash, armour
js/render.js        deck, walls, xenos, corpses/remains, lighting, gore and the HUD
js/gamepad.js       Gamepad API, twin-stick input and menu focus navigation
js/ui.js            title, deck select, briefing, pause, death and clear screens
js/main.js          game object, flow field, scoring, level flow, remains and the loop
```

### Development

Two headless helpers live at the repo root and are safe to ignore when playing:

- `_gen_maps.js` — regenerates the ASCII deck plans and throws if an entity is
  placed inside a wall.
- `_smoke.sh` — runs the game headless in Chrome, drives ~1500 synthetic frames
  through every deck, exercises combat, doors, nests, death, level-clear and
  the full audio surface, and prints a `PASS`/`FAIL` report.
- `tools/build-audio.py` — regenerates `js/audio-assets.js` from the CC0/CC-BY
  sources listed in `AUDIO_CREDITS.md` (needs ffmpeg + network; `--clean` drops
  the ~23 MB download cache under `tools/.audio-cache/`).
- `_shot.sh` — renders one screen to a PNG for visual review:
  `./_shot.sh [title|levels|briefing|pause|dead|clear|play] [out.png] [w] [h] [hash]`.
  For `play`, pass `deck=N`; add `&focus=1` to frame the damaged bulkhead
  nearest the marine, `&lab=1` to lay out an intact / chipped / rubble test
  strip, `&boss=1` to raise the tyrant and check the boss bar against the
  crest, `&melta=1` to park the marine beside the deck's melta cache, or
  `&armour=1.5` to check a partial armour pip, and `&pad=1` to render the
  controller bindings and focus ring. `_shot.html` freezes the render
  loop and settles every animation so
  the screenshot is the finished frame.
- `.danktide-revert/RESTORE.sh` — restores the menu styling that came before
  the brass plate.
- `.hud-revert/RESTORE.sh` — restores the pre-bezel HUD, plain walls and
  non-destructible tiles.

  Usage: `./_smoke.sh [frames] [renderFrames]`.

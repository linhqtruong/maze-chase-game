# Maze Chase

A Pac-Man-style maze chase game in **one self-contained HTML file** — vanilla
JavaScript and Canvas 2D, zero dependencies, zero external requests — whose
four ghosts run the **authentic arcade targeting algorithms**: Chase pursues
your exact tile, Ambush aims four tiles ahead of your facing, Patrol doubles
the vector from its teammate Chase, and Shy hunts you at range but retreats to
its corner up close. Every ghost recomputes its target tile continuously and
paths through the 19 × 21 maze on a BFS distance field under the arcade
no-reverse rule, alternating Scatter and Chase waves on the classic
7 / 20 / 7 / 20 / 5 / 20 / 5 / ∞-second schedule. A hero AI plays the game by
itself in the attract mode that runs on load, and a built-in debug overlay
draws every ghost's live target tile and planned path, so the AI is not just
correct — it is visible.

![Gameplay](gameplay.gif)

*Attract mode: the hero AI plays alone (HUD mode reads `DEMO`), routing to the
nearest pellet while the “Show AI Targets” overlay draws each ghost's target
tile (coloured X) and planned BFS path (dashed).*

## How to run

- **Local:** open `index.html` (or `Maze Chase.html`, an identical copy) in any
  modern browser. No build step, no server, no install.
- **Live:** <https://linhtruong.com/game/mazechase>

The game starts in attract/demo mode. Any movement input hands control to you
instantly.

## Design & architecture

Everything lives in a single `index.html`, split into two layers: a pure,
DOM-free core (`MazeCore`) that contains all of the AI and pathfinding and can
be unit-tested under Node, and a browser layer that owns state, input,
rendering, and audio and consumes the core.

```mermaid
graph TD
    subgraph Core["MazeCore — pure logic, DOM-free, unit-testable"]
        TGT["Per-ghost targeting<br/>chaseTarget · ambushTarget<br/>patrolTarget · shyTarget · scatterTarget"]
        BFS["BFS distance field<br/>bfsField + resolveTarget"]
        PATH["BFS shortest path<br/>findPath"]
        DIR["Direction choice<br/>chooseGhostDir — no-reverse rule"]
        HERO["Hero AI<br/>heroNextDir — pellet field + danger field"]
        GRID["Maze model<br/>19 × 21 tile grid · isOpen · clampTile"]
    end
    subgraph Browser["Browser layer — game shell"]
        LOOP["Main loop<br/>requestAnimationFrame · delta timing<br/>pixel-smooth movement, tile-centre decisions"]
        STATE["Game state<br/>score · lives · level · wave timer<br/>fright timer · ghost house · fruit"]
        INPUT["Input<br/>keyboard · swipe · on-screen pad · buttons"]
        RENDER["Canvas renderer<br/>maze · sprites · particles · floaters"]
        OVERLAY["AI overlay<br/>target X markers · dashed paths · name tags"]
        AUDIO["WebAudio blips<br/>generated in code, no audio files"]
        STORE["localStorage<br/>best score — key mazeChaseBest"]
    end
    INPUT --> LOOP
    STATE --> LOOP
    LOOP --> TGT
    TGT --> BFS
    BFS --> DIR
    DIR --> LOOP
    LOOP --> PATH
    LOOP --> HERO
    TGT --> GRID
    BFS --> GRID
    HERO --> GRID
    LOOP --> RENDER
    TGT --> OVERLAY
    PATH --> OVERLAY
    LOOP --> AUDIO
    STATE --> STORE
```

### Ghost mode state machine

Two state machines run at once. A **global wave machine** decides what every
active ghost is trying to do; a **per-ghost lifecycle** decides where each
ghost physically is. Frightened mode overlays the wave machine: it has its own
timer, the wave timer pauses while it runs, and when it expires the ghosts
resume whichever wave mode the schedule is in.

```mermaid
stateDiagram-v2
    [*] --> Scatter
    Scatter --> Chase : 7 s elapsed
    Chase --> Scatter : 20 s elapsed
    Scatter --> Chase : 7 s elapsed
    Chase --> Scatter : 20 s elapsed
    Scatter --> Chase : 5 s elapsed
    Chase --> Scatter : 20 s elapsed
    Scatter --> Chase : 5 s elapsed
    Chase --> Chase : final wave — permanent chase
    Scatter --> Frightened : power pellet eaten
    Chase --> Frightened : power pellet eaten
    Frightened --> Scatter : fright timer expires — resume schedule
    Frightened --> Chase : fright timer expires — resume schedule
    note right of Frightened
        Ghosts reverse, slow to 0.55×,
        choose pseudo-random turns,
        and can be eaten: 200→400→800→1600
    end note
```

```mermaid
stateDiagram-v2
    [*] --> House : Patrol / Shy at start<br/>Chase starts outside, Ambush after 0.6 s
    House --> Leaving : exit delay elapsed<br/>0.6 s Ambush · 3.0 s Patrol · 6.0 s Shy
    Leaving --> Active : BFS path reaches exit tile (9, 8)
    Active --> Eyes : eaten during Frightened mode
    Eyes --> Leaving : BFS path reaches house door (9, 9),<br/>respawns inside and paths straight back out
    Active --> House : round reset (life lost / level start)
```

Every Scatter ⇄ Chase transition — and the start of Frightened mode — forces
every active ghost to reverse direction. That forced reversal is the *only*
way a ghost ever turns 180° outside of a dead end.

### Targeting at a glance

```mermaid
graph LR
    P["Player tile P"] --> CH["Chase<br/>target = P"]
    P --> AM["Ambush<br/>target = P + 4 × facing"]
    PD["Player facing"] --> AM
    P --> PA["Patrol<br/>target = P + (P − C)"]
    C["Chase ghost tile C"] --> PA
    P --> SH["Shy<br/>dist(P, S) &gt; 8 ? P : corner"]
    S["Shy ghost tile S"] --> SH
    CH --> RT["resolveTarget<br/>clamp + nearest open tile"]
    AM --> RT
    PA --> RT
    SH --> RT
    RT --> BF["BFS distance field"]
    BF --> CD["chooseGhostDir<br/>min distance, no reverse"]
```

| Ghost | Colour | Chase-mode target | Scatter target (corner) | Start / exit delay |
| --- | --- | --- | --- | --- |
| **Chase** | Red `#ff3b30` | The player's exact tile | Top-right (17, 1) | Starts outside the house, active immediately |
| **Ambush** | Pink `#ff9de2` | 4 tiles ahead of the player's facing | Top-left (1, 1) | In house, exits after 0.6 s |
| **Patrol** | Cyan `#00e5ff` | `player + (player − chaseGhost)` — vector doubling off Chase | Bottom-right (17, 19) | In house, exits after 3.0 s |
| **Shy** | Orange `#ffb340` | Player tile while Euclidean distance > 8 tiles, else its scatter corner | Bottom-left (1, 19) | In house, exits after 6.0 s |

## Algorithms

### BFS distance-field pathing + the no-reverse rule

Ghost movement is decided one tile at a time, exactly at tile centres:

1. The ghost's current **target tile** is computed (see targeting below).
2. `resolveTarget` clamps the target into the grid and, if it landed on a
   wall, runs a small BFS outward to the **nearest open tile**. (Targets
   routinely land inside walls — Ambush aiming through a corner, Patrol's
   doubled vector overshooting the maze.)
3. `bfsField` computes a **BFS distance field** from that resolved target over
   the whole grid: every open tile gets its shortest-path distance to the
   target. One BFS is O(V) with V = 19 × 21 = 399 tiles, so recomputing a fresh
   field per ghost per tile decision is trivially cheap.
4. `chooseGhostDir` examines the neighbouring tiles in the arcade preference
   order **up, left, down, right**, discards the reverse of the current
   heading (the **no-reverse rule**) and any wall, and picks the neighbour
   with the smallest BFS distance. Ties keep the preference order. Reversing
   is permitted only when no other option exists (a dead end, e.g. the house
   interior) — or when a mode switch / power pellet force-reverses the whole
   pack.

A separate BFS, `findPath`, returns an explicit shortest tile path. It is used
where a route — not just a heading — is needed: eyes returning home, ghosts
leaving the house, and the dashed planned-path lines drawn by the debug
overlay.

Tile passability is role-dependent: ghosts (and eyes) may cross the house
door (`-`) and stand on house tiles (`G`); the player may not.

### Per-ghost targeting math

All four functions live in `MazeCore` and are recomputed at every tile
decision for every active ghost:

- **Chase** — `target = player`. Pure pursuit of the player's current tile.
- **Ambush** — `target = clamp(player + 4 × dir(player facing))`. It does not
  chase you; it cuts you off. (The original arcade's famous up-direction
  overflow quirk is intentionally normalised here to a straight 4-ahead.)
- **Patrol** — the Inky vector-doubling trick:
  `target = clamp(player + (player − chaseGhost))`. The player tile is the
  pivot; the vector from the Chase ghost to the player is doubled. Patrol's
  behaviour is therefore emergent — it depends on where its teammate is —
  which is why it is the least predictable of the four.
- **Shy** — the Clyde rule: if `sqrt((px−gx)² + (py−gy)²) > 8`, target the
  player; otherwise target its scatter corner (1, 19). It pressures you at
  range, then breaks off exactly when it gets close.

In **Scatter** mode all four targeting functions are bypassed: each ghost
targets its own corner from the table above.

### Wave schedule

The schedule is a literal table in the code:

| Wave | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Mode | Scatter | Chase | Scatter | Chase | Scatter | Chase | Scatter | Chase |
| Seconds | 7 | 20 | 7 | 20 | 5 | 20 | 5 | ∞ |

While Frightened mode runs, the wave timer is paused (the fright timer is
decremented instead), so a power pellet never eats into your Scatter/Chase
time.

### Frightened mode

Eating a power pellet:

- sets the fright timer to `max(2.2, 7 − (level − 1) × 0.8)` seconds
  (7.0 s on level 1, shrinking 0.8 s per level, floored at 2.2 s),
- force-reverses every active ghost and resets the eat chain,
- drops ghost speed to **0.55×** base,
- makes each ghost choose a **pseudo-random** non-reversing open neighbour at
  each tile instead of following its BFS field,
- and makes ghosts edible for the escalating chain **200 → 400 → 800 →
  1600**. Ghosts flash white during the final 1.8 s, and a HUD readout counts
  the remaining fright time down.

An eaten ghost becomes **eyes**: it targets the house door tile (9, 9),
follows a `findPath` BFS shortest path home at a flat **13 tiles/s** (faster
than anything else in the game), respawns inside the house, and immediately
paths back out through the exit tile (9, 8).

### Hero AI — the attract mode

Demo mode runs automatically on load (`newGame(true)`), and the same AI is
one button press away at any time. At each tile centre, `heroNextDir` scores
every open neighbouring tile (reversing is allowed, but penalised):

```text
score(dir) = −4 × distToNearestPellet(next tile)
             − danger(next tile)
             − 3   if dir reverses the current heading   (anti-dithering)
             + 0.6 if dir continues the current heading  (momentum)
```

- **Pellet field:** a multi-source BFS seeded from *every* remaining pellet
  at once gives, for each tile, the distance to the nearest pellet — one BFS
  routes the hero across the whole maze.
- **Danger field:** for each ghost that is neither in the house nor in eyes
  state and is not frightened, the Manhattan distance from the candidate
  tile adds a penalty: **100** within 1 tile, **28** at 2 tiles, **7** at
  3 tiles. During Frightened mode the danger term vanishes, so the hero will
  happily route through ghosts it can eat.

The hero plays under the same rules as a human: same speed, same collisions.
In demo mode a ghost catch resets the positions and the demo plays on.

### Speed model

All speeds are in tiles per second and scale with level:

| Actor | Speed |
| --- | --- |
| Player | `7.6 + (level − 1) × 0.4` |
| Ghost base | `7.0 + (level − 1) × 0.45` |
| Chase | base × 1.02 |
| Ambush / Patrol / Shy | base × 0.96 |
| Frightened ghosts | base × 0.55 |
| Eyes returning home | 13 (flat) |

Movement is pixel-smooth: entities travel continuously between tile centres,
decisions happen only at centres (within 0.06 tiles), and the player's turns
are buffered — the desired direction is stored and applied at the first tile
centre where it is open, which is what makes cornering feel right.

## Mechanics

### Controls

| Action | Desktop | Mobile |
| --- | --- | --- |
| Move | Arrow keys / WASD (turns are buffered) | Swipe on the maze, or the on-screen D-pad (shown automatically on touch devices) |
| Show AI Targets overlay | `T` or the **Show AI Targets** button | **Show AI Targets** button |
| Pause | `P` / `Esc` or the **Pause** button | **Pause** button |
| Mute | `M` or the **Sound** button | **Sound** button |
| Demo / attract mode | **Demo** button (runs automatically on load) | **Demo** button |
| Restart | **Restart** button | **Restart** button |
| Fullscreen | **Fullscreen** button | **Fullscreen** button |

Any movement input during the demo — key, swipe, D-pad, even a tap on the
maze — hands control straight to the player.

### Scoring

| Event | Points |
| --- | --- |
| Pellet (178 per maze) | 10 |
| Power pellet (4 per maze) | 50 |
| Ghost eaten, chain within one Frightened mode | 200 → 400 → 800 → 1600 |
| Fruit bonus | 100 – 2000 by level (table below) |

Clearing all **182 pellets** (178 + 4 power) advances the level.

### Fruit bonuses

A fruit spawns on tile (9, 12), directly below the ghost house, when the
pellet counter reaches **70** and again at **170** — and on a periodic timer
afterwards (first at 14 s into a round, then every 22 s whenever no fruit is
on screen). It stays for about **9 seconds**. Which fruit you get is set by
level:

| Level | 1 | 2 | 3 | 4 | 5 | 6 + |
| --- | --- | --- | --- | --- | --- | --- |
| Fruit | Cherry | Strawberry | Orange | Apple | Melon | Star |
| Points | 100 | 300 | 500 | 700 | 1000 | 2000 |

### Lives & level progression

- **3 lives.** One touch from a non-frightened ghost costs one life and
  resets all positions (score and remaining pellets are kept). At 0 lives the
  game ends; any movement key starts a new game.
- **Each new level** rebuilds the full pellet maze and resets positions.
  Player and ghost speeds increase (see the speed model above) and Frightened
  mode gets 0.8 s shorter per level, down to a 2.2 s floor.
- **Best score** persists across sessions in `localStorage`.

### “Show AI Targets” debug overlay

On by default; toggle with `T`. For every ghost outside the house it draws:

- a glowing **X marker and box on its current target tile**, in the ghost's
  colour,
- a **dashed planned BFS path** from the ghost to that target,
- a **name tag** above each ghost.

It is the fastest way to *see* Ambush aiming ahead of you, Patrol swinging
wide based on Chase's position, and Shy breaking off to its corner at the
8-tile threshold.

## Tech notes

- **Single file:** one `index.html` — markup, CSS, and JavaScript inline. No
  build step, no bundler, no assets.
- **Zero dependencies, zero external requests:** no CDN, no web fonts (system
  font stack only), no images, no network calls. All sound is WebAudio blips
  synthesised in code; there are no audio files.
- **Client-side only:** rendering is Canvas 2D driven by
  `requestAnimationFrame` with delta timing (frame delta clamped to 0.05 s).
  The only persistence is the best score in `localStorage` under the key
  `mazeChaseBest`.
- **Testable core:** `MazeCore` (targeting, BFS field, pathfinding, hero AI)
  is deliberately DOM-free and is exported for Node when `module.exports`
  exists, so the exact code the browser runs is what the tests exercise.

## Tests

```bash
node tests/smoke.mjs
```

The smoke test extracts the core logic from the game HTML and verifies: every
ghost's targeting returns a valid in-bounds tile in both modes; the ambush
target is exactly 4 tiles ahead of facing; the patrol target doubles the
vector; the shy ghost switches between player and corner at the 8-tile
threshold; and BFS returns a valid, adjacent-step, repeat-free path between
two open tiles.

## License

MIT — see `LICENSE`. Copyright (c) 2026 Linh Truong.

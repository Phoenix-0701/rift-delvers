# Rift Delvers — Mini Game Design Document (GDD)

## 1. High Concept
**Rift Delvers** is a vertical-slice **Co-op Roguelite Dungeon & Extraction Add-On** for Minecraft Bedrock Edition (`1–4` players), built with the `@minecraft/server` `2.x` TypeScript Script API.

Instead of adding passive gear bloat, Rift Delvers introduces a **5–8 minute Risk vs. Reward loop** drop-in compatible with any Survival world:
1. Craft or place a **Rift Anchor** (`rd:rift_anchor`) to summon an instanced dungeon above the anchor.
2. Clear **3 escalating rooms with varied objectives** (Vanguard Wave, Void Conduits, Rift Surge Hazards), drafting **1 of 3 synergistic Relics** from the in-arena **Relic Pedestal** after Rooms 1 and 2.
3. Reach the **Extraction Shrine**: lock in your accrued Rift Shards safely, or risk them all against the **Void Warden** boss for **3x rewards**.
4. In co-op (`2–4` players), falling below critical HP places you in a **Downed** state (`20s` bleedout) where teammates can hold **Sneak** nearby for `2.5s` to revive you.

---

## 2. Design Pillars & Rationale
- **Meaningful Risk vs. Reward (Extraction Psychology):** Players earn tangible Rift Shards per room, creating real tension before the Boss door—especially when co-op teammates hold different Relic builds or low health.
- **Build Synergy over Stat Stick Bloat:** Nine curated Relics across three archetypes (*Storm*, *Frost*, *Berserk*) interlock cleanly (e.g., `Chain Spark` procs `Static Rush` speed and tags foes for `Storm Siphon` sustain).
- **Zero-Wall-of-Text Onboarding (30-Second FTUE):** First join grants `rd:rift_codex` and a starter `rd:rift_anchor`, guiding the player via ActionBar telemetry, spatial audio cues, and concise `ActionFormData` prompts.
- **Marketplace QA First:**
  - *Non-destructive:* Never overrides `player.json`, ensuring compatibility alongside other Add-Ons.
  - *Crash-safe:* Persists Overworld return coordinates in `DynamicProperties` (`rd:in_rift`, `rd:return_pos`) so disconnects mid-run recover cleanly on rejoin.
  - *Performance-budgeted:* Event-driven combat hooks (`entityHitEntity`, `entityHurt`, `entityDie`) + a single `10`-tick HUD loop instead of per-tick world scans.

---

## 3. Core Gameplay Loop
```mermaid
flowchart LR
    A["Place & Activate\nRift Anchor"] --> B["Room 1\n(Vanguard Wave)"]
    B --> C["Relic Pedestal\n(Draft 1 of 3)"]
    C --> D["Room 2\n(Void Conduits)"]
    D --> E["Relic Pedestal\n(Draft 1 of 3)"]
    E --> F["Room 3\n(Rift Surge Hazards)"]
    F --> G{"Extraction Shrine\n(In-Arena Vote)"}
    G -->|"Extract Safely"| H["Claim 100% Loot\n& Return Home"]
    G -->|"Challenge Boss"| I["Void Warden\n(2-Phase Boss)"]
    I -->|"Victory"| J["Claim 3x Loot\n& Return Home"]
    I -->|"Party Wipe"| K["Lose Unextracted Shards\n& Return Home"]
```

### Room Objectives & Co-op Mechanics (Phase 2)
- **Room 1 — Vanguard Wave:** Classic arena combat wave introducing Rift bounds and party scaling.
- **Room 2 — Void Conduits:** Shatter **3 `rd:void_crystal` conduits** (`4` hits each, or mine directly) while fending off pulsing defenders; shattering all 3 triggers **Void Collapse**, clearing remaining defenders instantly.
- **Room 3 — Rift Surge:** Elite wave with cycling **telegraphed magma floor patches** (`2s` Crying Obsidian warning -> `3s` active Magma eruption) requiring active movement and positioning.
- **In-Arena Pedestal & Shrine:** Clearing Rooms 1–2 spawns `rd:relic_pedestal` at arena center (`45s` timeout); clearing Room 3 spawns `rd:extraction_shrine` (`60s` timeout) for majority-vote extraction vs. Boss.
- **Co-op Downed & Revive:** When at least one teammate remains standing, lethal or `<= 4` HP hits down the player (`20s` bleedout) instead of instant elimination. Teammates within `2.8` blocks holding **Sneak** for `2.5s` revive them at `50%` effective HP with `3s` grace invulnerability.

---

## 4. Relic Synergy Matrix (9 Relics)
| Archetype | Relic | Effect | Primary Synergy |
| :--- | :--- | :--- | :--- |
| **Storm** | `Chain Spark` | Every 3rd hit arcs `50%` damage (min `4`) to up to `2` nearby foes (`5` blocks) and applies `rd_shocked`. | Triggers `Static Rush`, primes `Storm Siphon` |
| **Storm** | `Static Rush` | Grants `Speed II` (`3s`) whenever `Chain Spark` triggers; standalone fallback: every 5th hit (`6s` CD). | Mobility for dodging hazards & boss AoEs |
| **Storm** | `Storm Siphon` | Eliminating a `rd_shocked` enemy heals `4` HP (`2` hearts), capped at effective max HP. | Sustain loop for aggressive tempo builds |
| **Frost** | `Rime Edge` | Hits inflict `Slowness II` (`2.5s`) and apply `rd_chilled`. | Enables `Shatter Core` bursts |
| **Frost** | `Shatter Core` | Deals **`+40%` bonus shatter damage** to actively slowed `rd_chilled` targets and splashes a `3.5`-block AoE burst (`2s` AoE CD). | Crowd control & wave clear |
| **Frost** | `Glacial Ward` | Taking damage below `50%` effective HP chills nearby foes (`Slowness III`, `3s`, `5` blocks) on a **`15s` CD**. | Defensive safety net |
| **Berserk** | `Blood Pact` | Deals **`+35%` bonus melee damage** for the run while reducing effective max HP cap by `4` (`2` hearts). | High-risk melee scaling |
| **Berserk** | `Vampiric Fang` | Eliminating any Rift mob restores `3` HP (`1.5` hearts), capped at effective max HP. | Offsets `Blood Pact` HP trade-off |
| **Berserk** | `Executioner's Mark` | Deals **`+50%` bonus execute damage** to targets at or below `35%` HP. | Accelerates Elite & Boss Phase 2 finish |

---

## 5. Enemy, Boss & Arena Architecture
- **Phase 1 (Implemented):** End-to-end dungeon loop, Relic registry, party scaling, and arena cleanup.
- **Phase 2 (Implemented):** Exact percentage Relic modifiers & per-player cooldowns with particles/SFX, varied room objectives (Waves, Void Conduits, Rift Surge hazards), in-arena `rd:relic_pedestal` / `rd:extraction_shrine` flow, and co-op Downed/Sneak-Revive mechanics.
- **Phase 3 (Implemented):**
  - **4 Custom Low-Poly Entities:** `rd:rift_stalker` (fast shadow assassin), `rd:rift_sentinel` (armored arcane construct), `rd:void_warden` (towering 3.1-block Boss with Phase 1/2 skin & state-driven animations), and `rd:void_crystal` (spinning floating Weak-Point Crystal).
  - **Void Warden 2-Phase FSM (`BossController`):**
    - *Boss Intro (`CameraJuice`):* `2.2s` eased `minecraft:free` camera pan with title intro and movement lock.
    - *Phase 1:* Rotates **Void Slam** (`3.8`-block circle telegraph -> `8` dmg + knockback + camera shake) and **Rift Charge** (`2.1`-half-width dash lane -> `7` dmg + teleport).
    - *Phase 2 (`<= 50%` HP):* Triggers dark-violet screen flash, switches to enraged crimson-magenta skin (`rd:boss_phase = 2`), adds **Void Nova** (`3.2–8.5` ring telegraph -> `9` dmg), and spawns **2 Weak-Point Void Crystals** granting **`70%` Damage Reduction** until both are destroyed (triggering a **`3s` Stagger** punish window).
  - **Themed Arenas & `.mcstructure` Support:** `DungeonBuilder` renders distinct room themes (Rooms 1–4) and automatically prioritizes authored `19×9×19` `.mcstructure` files (`rd:room_1`..`rd:room_4`) placed in `packs/BP/structures/`.

# Rift Delvers — Minecraft Bedrock Add-On (`v1.0.0`)

A **Vertical-Slice (`5–8` min) Co-op Roguelite Dungeon & Risk/Reward Extraction Add-On** (`1–4` players) for Minecraft: Bedrock Edition (`1.21.120+`), built with **TypeScript (`@minecraft/server` `2.12.0` + `@minecraft/server-ui` `2.4.0`)**, **Custom Components V2**, custom low-poly Bedrock entities, and **esbuild**.

Designed as a **50/50 Gameplay Engineering & Game Design** portfolio piece ready for **Minecraft Marketplace Partner Studios**.

---

## Core Features (`v1.0.0`)
- **Drop-In Overworld Instancing (`DungeonBuilder`):** Place and activate a craftable **Rift Anchor** (`rd:rift_anchor`) in the Overworld to construct a themed `19×9×19` sky arena (`Y=290`, or load authored `.mcstructure` rooms `rd:room_1`..`rd:room_4`), with automatic teardown back to `minecraft:air`.
- **Varied Room Objectives (`RoomObjectives`):**
  - *Room 1 — Vanguard Wave:* Escalating party-scaled combat wave.
  - *Room 2 — Void Conduits:* Shatter `3` `rd:void_crystal` blocks while fighting pulsing defenders to trigger **Void Collapse**.
  - *Room 3 — Rift Surge:* Elite wave with cycling `3x3` telegraphed floor eruptions (`crying_obsidian` warning -> `magma` burst -> clean floor restore).
- **9-Relic Data-Driven Synergy Engine (`RelicRegistry` + `RelicCooldowns`):**
  - **Storm:** `Chain Spark` (`50%` arc to `2` foes every 3rd hit), `Static Rush` (`Speed II` on spark or `6s` CD fallback), `Storm Siphon` (`+4 HP` on shocked kill).
  - **Frost:** `Rime Edge` (`Slowness II` + chill), `Shatter Core` (`+40%` dmg + `3.5`-block AoE on `2s` CD), `Glacial Ward` (`<= 50%` HP frost pulse on `15s` CD).
  - **Berserk:** `Blood Pact` (`+35%` melee dmg / `-4` effective max HP cap), `Vampiric Fang` (`+3 HP` on kill), `Executioner's Mark` (`+50%` execute dmg below `35%` HP).
- **In-Arena Relic Pedestal & Extraction Shrine:** Clear Rooms 1–2 to draft at `rd:relic_pedestal`; clear Room 3 to vote at `rd:extraction_shrine` — **Extract Safely (`1x` loot)** or **Challenge the Void Warden (`3x` loot, `0x` on party wipe)**.
- **Co-op Downed & Sneak-to-Revive (`DownedSystem`):** When a teammate remains standing, critical hits place players in a `20s` Downed state; teammates hold **Sneak** within `2.8` blocks for `2.5s` to revive at `50%` HP with `3s` grace invulnerability.
- **Custom Entities, 2-Phase Boss FSM & Camera Juice (`src/combat/`):**
  - 4 custom low-poly models, UV-aligned textures, and MoLang animations (`rd:rift_stalker`, `rd:rift_sentinel`, `rd:void_warden`, `rd:void_crystal`).
  - `2.2s` eased `player.camera` intro pan, screen shake presets, Phase 2 violet flash, ground particle telegraphs (**Void Slam**, **Rift Charge**, **Void Nova**), and **Phase 2 Weak-Point Crystals** (`70%` Damage Reduction until both shatter -> `3s` Stagger).
- **Marketplace QA & Crash Safety:**
  - **Non-destructive:** Never overrides `player.json`.
  - **Crash & `/reload` safe:** World & per-player `DynamicProperties` (`rd:in_rift`, `rd:return_pos`, `rd:active_arena`) automatically rescue stranded players and erase orphaned arenas.
  - **Loot & Arena protection:** Full-inventory overflow spawns safely at Overworld return coordinates; arena break/place protection prevents griefing or soft-locks.

---

## Project Structure
```text
rift-delvers/
├── docs/
│   ├── GDD.md                    # Mini Game Design Document
│   ├── BALANCE.md                # Pacing, co-op scaling, Relic & Boss tuning
│   ├── QA_CHECKLIST.md           # Live Marketplace QA & playtest checklist
│   └── TRAILER_SCRIPT.md         # 75-second portfolio trailer storyboard
├── packs/
│   ├── BP/                       # Behavior Pack (entities, V2 blocks/items, recipes, scripts)
│   └── RP/                       # Resource Pack (geo models, animations, controllers, PNGs)
├── scripts/
│   ├── build.mjs                 # esbuild bundler, Windows GDK deployer, .mcaddon packager
│   ├── generate-assets.mjs       # Pure Node RGBA PNG generator (blocks, items, icons, entity skins)
│   └── qa-verify.mjs             # Automated Marketplace QA, UV bounds & archive verifier
├── src/
│   ├── main.ts                   # Startup V2 registration, recovery & event routing
│   ├── combat/
│   │   ├── BossController.ts     # 2-Phase Void Warden FSM & Weak-Point shield DR
│   │   ├── TelegraphSystem.ts    # Scoped particle circle/ring/line telegraphs & hit tests
│   │   └── CameraJuice.ts        # Eased Boss intro pan, impact shakes & Phase 2 flash
│   ├── core/
│   │   ├── RunManager.ts         # Run lifecycle, combat dispatch, Pedestal/Shrine & loot
│   │   ├── RoomObjectives.ts     # Room 1–3 objectives (Waves, Crystals, Hazard tiles)
│   │   ├── DownedSystem.ts       # Co-op Downed bleedout & 2.5s Sneak-to-Revive
│   │   ├── PartyState.ts         # Per-player run state & crash/reload recovery
│   │   └── DungeonBuilder.ts     # StructureManager + 4 themed procedural arenas
│   ├── relics/
│   │   ├── RelicTypes.ts         # Relic hook interfaces
│   │   ├── RelicRegistry.ts      # 9-Relic registry with exact % modifiers & FX
│   │   ├── RelicCooldowns.ts     # Tick-based cooldown tracking & HUD formatting
│   │   └── RelicUI.ts            # Pedestal Relic draft & Extraction Shrine modals
│   ├── components/
│   │   ├── RiftAnchorBlock.ts    # rd:rift_anchor custom block component
│   │   ├── RelicPedestalBlock.ts # rd:relic_pedestal custom block component
│   │   ├── ExtractionShrineBlock.ts # rd:extraction_shrine custom block component
│   │   └── RiftCodexItem.ts      # rd:rift_codex status, Relic list & emergency exit
│   └── utils/
│       ├── Scheduler.ts          # Auto-cleaning run-scoped interval/timeout manager
│       ├── FeedbackUtils.ts      # Safe particle & sound helpers
│       └── MathUtils.ts          # Vector & circle geometry helpers
├── package.json
└── tsconfig.json
```

---

## Quick Start & Commands

### Prerequisites
- **Node.js 20+**
- **Minecraft: Bedrock Edition for Windows** (`1.21.120+` GDK for live playtesting)

### Build, Package & QA Commands
```bash
# 1. Install dependencies
npm install

# 2. Generate all 12 PNG textures & pack icons
npm run gen:assets

# 3. Type-check TypeScript (strict: true)
npm run typecheck

# 4. Bundle TypeScript -> packs/BP/scripts/main.js
npm run build

# 5. Deploy BP/RP to Windows GDK development folders
npm run deploy

# 6. Build distributable dist/RiftDelvers.mcaddon
npm run package

# 7. Run automated Marketplace QA suite (manifests, V2, UV bounds, assets, .mcaddon)
npm run qa
```

> **Windows GDK Path:** Development packs deploy to `%APPDATA%\Minecraft Bedrock\users\shared\games\com.mojang\development_behavior_packs` and `development_resource_packs`. You can also double-click `dist/RiftDelvers.mcaddon` directly to import into Minecraft Bedrock.

---

## 4-Phase Roadmap (Complete)
- **Phase 1 (Complete):** Repo setup, build/package tooling, `RiftAnchor`, `RiftCodex`, `DungeonBuilder`, 9-Relic registry + UI, Extraction loop.
- **Phase 2 (Complete):** Exact `%` Relic modifiers & cooldowns, particles/SFX, in-arena `RelicPedestal` / `ExtractionShrine`, Room 1–3 objectives, and Co-op Downed/Sneak-Revive.
- **Phase 3 (Complete):** Custom low-poly entities (`rd:rift_stalker`, `rd:rift_sentinel`, `rd:void_warden`, `rd:void_crystal`), `BossController` 2-phase FSM, `TelegraphSystem`, and `CameraJuice`.
- **Phase 4 (Complete — `v1.0.0`):** Edge-case QA hardening (`/reload` & crash arena recovery, Overworld-only guard, zero arena drift, simultaneous death guards, full-inventory loot overflow, Boss intro freeze, block placement protection), automated `npm run qa` verifier, live playtest checklist, and trailer storyboard.

# AGENTS.md — Rift Delvers (Project Handoff & Engineering Rules)

## 1. Project Overview & Portfolio Goal
- **Project:** **Rift Delvers** (Identifier namespace: `rd:`)
- **Platform:** Minecraft Bedrock Edition (`1.21.120+`, Windows GDK)
- **Type:** Vertical-slice (`5–8` min) **Co-op Roguelite Dungeon & Risk/Reward Extraction Add-On** (`1–4` players, drop-in Survival compatible).
- **Target Goal:** Portfolio piece aimed at **Minecraft Marketplace Partner Studios** (e.g., on Bucket of Crabs), showcasing a **50/50 split between Gameplay Developer & Game Designer**.
- **Language Preference:** Always converse with the user in **Vietnamese**; write all source code, comments, commit messages, and portfolio docs in **English**.

---

## 2. Tech Stack & Critical Bedrock Conventions (2026)
- **Language & Tooling:** TypeScript (`strict: true`), `esbuild` (`external: ["@minecraft/server", "@minecraft/server-ui"]`), `jszip`.
- **Script API Versions:** `@minecraft/server` `2.12.0` + `@minecraft/server-ui` `2.4.0` (`min_engine_version: [1, 21, 120]`).
- **Component Registration:** Register custom block/item components **ONLY** inside `system.beforeEvents.startup` (never use deprecated `world.beforeEvents.worldInitialize`).
- **Custom Components V2 JSON:** Block and item definitions must use `"format_version": "1.21.90"` and declare custom components directly inside `"components"` (e.g., `"rd:rift_anchor": {}`, `"rd:rift_codex": {}`), **never** the deprecated `"minecraft:custom_components"` array.
- **Windows GDK Paths:** Development packs deploy to `%APPDATA%\Minecraft Bedrock\users\shared\games\com.mojang\development_behavior_packs` and `development_resource_packs` (not the legacy `Microsoft.MinecraftUWP` folder).
  - *Environment Note:* The user has not installed Minecraft Bedrock on this machine yet, so `npm run deploy` is designed to log a friendly notice rather than fail when `com.mojang` is missing.
- **Marketplace QA Guardrails:**
  - **Non-destructive:** Never override `player.json` so the Add-On stays compatible with other Add-Ons.
  - **Multiplayer-safe:** Track per-player state in `PartyState` (`1–4` players), handle multi-player Relic choices and Extraction votes cleanly.
  - **Crash-safe:** Persist Overworld return coordinates via `DynamicProperties` (`rd:in_rift`, `rd:return_pos`) and recover stranded players on rejoin.
  - **Performance-first:** Event-driven combat hooks (`entityHitEntity`, `entityHurt`, `entityDie`), scoped `RunScheduler` (auto-clears all intervals/timeouts on run teardown), no per-tick full-world scans.

---

## 3. Current Project State (v1.0.0 Release Ready — All 4 Phases Complete)
- **Behavior Pack (`packs/BP/`):**
  - `manifest.json` (`bpHeader: faf21146-c646-4517-926c-9cd909557970`, `bpData: 99f8cd7b-63f4-4972-8d9e-374e262f6418`, `bpScript: 9fe06b63-6684-4e40-bf93-435ae425f51a`, version `1.0.0`)
  - `blocks/rift_anchor.json`, `blocks/relic_pedestal.json`, `blocks/extraction_shrine.json`, `blocks/void_crystal.json`, `items/rift_codex.json`, `recipes/rift_anchor_recipe.json`, `texts/en_US.lang`, `pack_icon.png`
  - `entities/rift_stalker.json`, `entities/rift_sentinel.json`, `entities/void_warden.json` (party HP scaling + synced Boss properties), `entities/void_crystal.json`
- **Resource Pack (`packs/RP/`):**
  - `manifest.json` (`rpHeader: 121ddfb8-42c4-4fd5-bac4-cdd0ab0f80af`, `rpModule: bfefc86b-2438-4edb-be53-64f534d4d473`, version `1.0.0`)
  - `models/entity/*.geo.json`, `animations/*.animation.json`, `animation_controllers/rift_delvers.animation_controllers.json`, `render_controllers/rift_delvers.render_controllers.json`, `entity/*.entity.json`
  - `textures/blocks/*.png`, `textures/items/rift_codex.png`, `textures/entity/*.png`, `textures/terrain_texture.json`, `textures/item_texture.json`, `texts/en_US.lang`, `pack_icon.png`
- **TypeScript Source (`src/`):**
  - `src/main.ts` — Startup V2 component registration (`rd:rift_anchor`, `rd:relic_pedestal`, `rd:extraction_shrine`, `rd:rift_codex`), `/reload` recovery (`recoverInterruptedWorldRun`), onboarding, stranded/respawn recovery, disconnect cleanup, combat damage + Boss shield DR hooks, and Void Crystal/arena break & placement protection.
  - `src/combat/BossController.ts` — 2-phase Void Warden FSM (`INTRO -> CHASE -> TELEGRAPH_SLAM / NOVA / CHARGE -> PHASE2_TRANSITION -> STAGGERED`), intro movement freeze, + Phase 2 Weak-Point Crystals (`70%` DR until shattered -> `3s` Stagger).
  - `src/combat/TelegraphSystem.ts` — Scoped ground particle circle/ring/line telegraphs and XZ hit-test helpers.
  - `src/combat/CameraJuice.ts` — `player.camera` 2.2s eased Boss intro pan, impact/slam shakes, and Phase 2 violet flash + safe camera reset.
  - `src/core/RunManager.ts` — Run lifecycle state machine (`IDLE -> ROOM_ACTIVE -> RELIC_CHOICE -> EXTRACTION_CHOICE -> BOSS_INTRO -> BOSS_ACTIVE -> COMPLETED`), `COMPLETED` re-entrancy guards, anchored room positioning (zero drift), Overworld-only enforcement, full-inventory loot overflow drop at Overworld return point, custom entity waves, Pedestal/Shrine intermissions, 5-tick downed/revive loop, and 10-tick objective/Boss/HUD loop.
  - `src/core/RoomObjectives.ts` — Varied objectives for Rooms 1–3 (`WAVE_CLEAR`, `CRYSTAL_DESTRUCTION` with Void Collapse, and `HAZARD_GAUNTLET` with telegraphed `3x3` magma eruptions).
  - `src/core/DownedSystem.ts` — Co-op near-death Downed state (`20s` bleedout, movement lock) and `2.5s` Sneak-to-Revive progress bar + `3s` revive grace i-frames.
  - `src/core/DungeonBuilder.ts` — Places `.mcstructure` (`rd:room_1`..`4`) if present, or builds 4 themed `19×9×19` procedural Void arenas (`Y=290`) and cleans up back to air.
  - `src/core/PartyState.ts` — Run phase types, per-player state, and `DynamicProperties` return-location + world active-arena persistence (`rd:in_rift`, `rd:return_pos`, `rd:active_arena`).
  - `src/relics/RelicTypes.ts`, `RelicRegistry.ts`, `RelicCooldowns.ts`, `RelicUI.ts` — 9-Relic data-driven registry across **Storm**, **Frost**, and **Berserk** synergies with exact `%` modifiers, tick cooldowns, particles/SFX, and Pedestal/Shrine forms.
  - `src/components/RiftAnchorBlock.ts`, `RelicPedestalBlock.ts`, `ExtractionShrineBlock.ts`, `RiftCodexItem.ts` — Custom block/item interaction UIs.
  - `src/utils/Scheduler.ts`, `MathUtils.ts`, `FeedbackUtils.ts` — Scoped timer lifecycle, geometry helpers, and safe particle/sound wrappers.
- **Scripts & Docs:**
  - `scripts/build.mjs` (bundle, GDK deploy, `.mcaddon` packager), `scripts/generate-assets.mjs` (pure Node PNG generator), `scripts/qa-verify.mjs` (automated Marketplace QA verifier).
  - `docs/GDD.md`, `docs/BALANCE.md`, `docs/QA_CHECKLIST.md`, `docs/TRAILER_SCRIPT.md`, `README.md`.
  - Git repo initialized (`git init`), ready for initial release commit.

---

## 4. Build & Verification Commands
Run inside `C:\Users\WIN 11\Desktop\rift-delvers`:
- `npm run gen:assets` — Generate PNG textures and pack icons.
- `npm run typecheck` — Run `tsc --noEmit` (must exit 0).
- `npm run build` — Bundle `src/main.ts` -> `packs/BP/scripts/main.js`.
- `npm run package` — Build and export `dist/RiftDelvers.mcaddon`.
- `npm run qa` — Run automated Marketplace QA verifier (`scripts/qa-verify.mjs`).
- `npm run deploy` — Build and copy BP/RP to Windows GDK `com.mojang` development folders.
- `npm run watch` — Watch `src/` and auto-deploy on rebuild.

---

## 5. Live Handoff & Portfolio Next Steps
- **Completed in Phase 4 (`v1.0.0`):** Fixed 7 edge-case QA bugs (`/reload` & crash world recovery, Overworld-only Rift Anchor guard, zero arena origin drift, `COMPLETED` simultaneous-death re-entrancy guards, full-inventory loot overflow drop at Overworld return coordinates, Boss freeze during intro pan, and arena block placement protection), added `npm run qa`, `docs/QA_CHECKLIST.md`, and `docs/TRAILER_SCRIPT.md`.
- **User Live Playtest & Release Steps:**
  1. Install Minecraft: Bedrock Edition for Windows (`1.21.120+`), run `npm run deploy`, and walk through `docs/QA_CHECKLIST.md`.
  2. (Optional) Open `packs/RP/` models/textures in Blockbench for visual polish or export `.mcstructure` rooms (`rd:room_1`..`rd:room_4`) into `packs/BP/structures/`.
  3. Record the `75s` trailer following `docs/TRAILER_SCRIPT.md` and push the repo + `dist/RiftDelvers.mcaddon` to GitHub for Bucket of Crabs applications.

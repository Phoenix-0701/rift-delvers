# Bucket of Crabs — Project Upload Copy (`Rift Delvers v1.0.0`)

Use the copy below when creating your project on **Bucket of Crabs -> Portfolio Builder -> Add New Project**.

---

## 1. Upload Mapping (Exact Files in `portfolio/`)
| Bucket of Crabs Slot | File to Upload | Dimensions / Format |
| :--- | :--- | :--- |
| **Header Image** (`Suggested: 1920x1080`) | `portfolio/header_1920x1080.png` | `1920×1080` PNG |
| **Thumbnail Image** (`Suggested: 500x500`) | `portfolio/thumbnail_500x500.png` | `500×500` PNG |
| **Embedded Multimedia** (YouTube / Vimeo URL) | `portfolio/RiftDelvers_Showcase.mp4` *(upload to YouTube/Vimeo first)* | `1920×1080` • `40s` • `30fps` H.264/AAC |
| **Full Size Image #1** (3D Models & Blocks) | `portfolio/showcase_models_1920x1080.png` | `1920×1080` PNG |
| **Full Size Image #2** (Systems & Architecture) | `portfolio/showcase_systems_1920x1080.png` | `1920×1080` PNG |

### How to Fill `EMBEDDED MULTIMEDIA` on Bucket of Crabs
1. Upload `portfolio/RiftDelvers_Showcase.mp4` to **YouTube** (set Visibility to **Unlisted** or **Public**) or **Vimeo**.
   - Suggested YouTube Title: `Rift Delvers (v1.0.0) — Co-op Roguelite Dungeon Add-On Showcase | Minecraft Bedrock`
   - Suggested Note in YouTube Description: *Vertical-slice asset, systems & 2-Phase Boss FSM showcase rendered directly from Bedrock `.geo.json` models and TypeScript architecture (non-gameplay preview).*
2. Copy the YouTube/Vimeo video URL and paste it into Bucket of Crabs -> **Add Module -> Embedded Multimedia**.

---

## 2. Project Form Fields

- **Project Name:**
  `Rift Delvers — Co-op Roguelite Dungeon & Extraction Add-On (v1.0.0)`

- **Role / Credits:**
  `Gameplay Developer & Game Designer (Solo Vertical Slice)`

- **Tech Stack / Tags:**
  `Minecraft Bedrock 1.21.120+`, `TypeScript`, `@minecraft/server 2.12.0`, `@minecraft/server-ui 2.4.0`, `Custom Components V2`, `MoLang`, `Bedrock Entity FSM`, `esbuild`

- **Short Description (Copy-Paste Ready):**
  > **Rift Delvers** is a vertical-slice (`5–8` min) **Co-op Roguelite Dungeon & Risk/Reward Extraction Add-On** (`1–4` players) for Minecraft: Bedrock Edition, showcasing a 50/50 split between **Game Design** and **Gameplay Engineering**.
  >
  > Drop-in Survival compatible (zero `player.json` overrides), players place a craftable **Rift Anchor** in the Overworld to summon instanced sky arenas (`Y=290` or `.mcstructure`), battle through 3 escalating rooms with varied objectives (**Vanguard Wave**, **Void Conduits**, and **Rift Surge Hazards**), draft from a **9-Relic Synergy Matrix** (*Storm*, *Frost*, *Berserk*), revive downed teammates via **2.5s Sneak-to-Revive**, and vote at the **Extraction Shrine**: lock in `1x` rewards safely or challenge the **2-Phase Void Warden** boss (`player.camera` intro pan, ground telegraphs, and Phase 2 Weak-Point Crystals granting `70%` DR) for `3x` loot.
  >
  > Engineered in strict TypeScript using `system.beforeEvents.startup`, Custom Components V2 (`1.21.90`), scoped `RunScheduler` timers, crash/`/reload` `DynamicProperties` recovery, and verified by an automated `319`-check Marketplace QA suite (`npm run qa`) + packaged `.mcaddon`.

---

## 3. Portfolio Bullet Highlights (For Studio Applications / Messages)
- **Game Design:** Risk vs. Reward extraction psychology (`33` Shards safe vs. `99` Shards boss gamble), non-bloat synergistic Relic builds with exact `%` scaling and tick cooldowns, and `30s` FTUE via `rd:rift_codex`.
- **Gameplay Engineering:** Event-driven combat hooks with damage re-entrancy guards, 2-phase Finite State Machine Boss (`Void Slam`, `Rift Charge`, `Void Nova`), `minecraft:free` eased intro camera + screen shake, and full co-op multiplayer resilience (disconnects, simultaneous deaths, inventory overflow drop, arena grief protection).
- **Custom Content Pipeline:** 4 custom low-poly Bedrock entities (`rd:rift_stalker`, `rd:rift_sentinel`, `rd:void_warden`, `rd:void_crystal`), 4 Custom Components V2 blocks/items, synced entity properties driving render/animation controllers, and automated Box-UV/manifest QA.

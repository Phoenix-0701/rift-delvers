# Rift Delvers — Marketplace QA & Live Playtest Checklist (v1.0.0)

Use this checklist alongside `npm run qa` to verify every gameplay, co-op, and Marketplace compliance requirement in **Minecraft: Bedrock Edition for Windows (`1.21.120+`)**.

---

## 1. Automated Pre-Flight (`npm run qa`)
- [ ] `npm run gen:assets` generates all 12 PNGs cleanly.
- [ ] `npm run typecheck` (`tsc --noEmit`) exits with `0`.
- [ ] `npm run build` bundles `packs/BP/scripts/main.js`.
- [ ] `npm run package` outputs `dist/RiftDelvers.mcaddon`.
- [ ] `npm run qa` passes all manifest, UUID, V2 component, UV bounds, asset cross-reference, balance math, and `.mcaddon` archive checks.

---

## 2. First-Time User Experience (FTUE) & Compatibility
- [ ] Create a fresh Survival world with **Rift Delvers BP** and **Rift Delvers RP** active (verify no Experimental toggles are required).
- [ ] On first join, confirm player receives `1x rd:rift_codex` and `1x rd:rift_anchor` + welcome chat message (`rd:onboarded` persists on rejoin so starter items are not duplicated).
- [ ] Open `rd:rift_codex` and confirm **How Rift Delvers Works** and **Owned Relics** render cleanly.
- [ ] Craft a second `rd:rift_anchor` at a Crafting Table (`Obsidian` corners, `Amethyst Shard` sides, `Ender Pearl` center).
- [ ] **Overworld-Only Guard:** Attempt to activate `rd:rift_anchor` in the Nether or End; verify friendly rejection message and no sky arena carved.
- [ ] **Non-Destructive Check:** Enable a second popular Add-On alongside Rift Delvers; confirm player movement, health, and interactions remain intact (`player.json` is never overridden).

---

## 3. Solo Full Run Verification (`5–8` min target)
- [ ] **Room 1 (`WAVE_CLEAR`):** Activate `rd:rift_anchor` in the Overworld. Verify sky arena builds cleanly at `Y=290` (`9` blocks tall), wave spawns `2x rd:rift_stalker` + `1x minecraft:skeleton`, and ActionBar displays Shards, Relics, and Foes.
- [ ] **Relic Pedestal #1:** Confirm `rd:relic_pedestal` spawns at arena center (`Y+1`). Closing the UI does NOT auto-pick; re-interacting opens the same 3 pre-rolled Relics. Verify `45s` timeout fallback if idle.
- [ ] **Room 2 (`CRYSTAL_DESTRUCTION`):** Confirm arena builds directly above the original anchor (`no drift`), themed with Purpur/Amethyst. Verify `3` `rd:void_crystal` blocks take `4` weapon hits (or direct mining) to shatter, pulse defenders spawn at most twice, and shattering all `3` triggers **Void Collapse** on remaining foes.
- [ ] **Relic Procs & Cooldowns:**
  - [ ] *Storm:* `Chain Spark` arcs every 3rd hit (`min 4`, `50%` dmg) + `Static Rush` Speed II + `Storm Siphon` `+4 HP` kill heal.
  - [ ] *Frost:* `Rime Edge` Slowness II + `Shatter Core` `+40%` dmg & `2s` AoE CD + `Glacial Ward` `<=50%` HP pulse (`15s` CD displayed on ActionBar).
  - [ ] *Berserk:* `Blood Pact` `+35%` melee dmg & `-4` effective max HP cap enforced cleanly + `Vampiric Fang` `+3 HP` + `Executioner's Mark` `+50%` below `35%` HP.
- [ ] **Room 3 (`HAZARD_GAUNTLET`):** Confirm `3x3` floor tiles telegraph as `crying_obsidian` (`2s`) -> erupt as `magma` (`3s`, `3` dmg / `10` ticks) -> cleanly restore to `deepslate_bricks`.
- [ ] **Extraction Shrine:** Confirm `rd:extraction_shrine` spawns at center.
  - [ ] *Test Path A (Safe Extract):* Choose **Extract Safely** -> confirm `1x` loot (`5` Diamonds, `16` Amethyst, `8` Emeralds for `33` shards), return home, and sky arena removed back to `air`.
  - [ ] *Test Path B (Boss Victory):* Choose **Challenge the Void Warden** -> verify `2.2s` eased `minecraft:free` camera intro pan while Boss & players are frozen, Phase 1 **Void Slam** & **Rift Charge** telegraphs, Phase 2 transition at `<= 50%` HP (enraged skin, violet flash, **Void Nova**, `2x rd:void_crystal` Weak-Point Crystals granting `70%` DR, `3s` Stagger when both shattered), and `3x` loot payout on Boss death.

---

## 4. Co-op Multiplayer (`2–4` Players) & Edge-Case Stress QA
- [ ] **Party Gathering & Boss Scaling:** Gather `2–4` players within `12` blocks of `rd:rift_anchor`. Confirm enemy count scales (`+1` per extra player) and Void Warden HP scales (`250 / 320 / 390`).
- [ ] **Downed & Sneak-to-Revive:** Drop one player to `<= 4` HP (or lethal hit) while a teammate is standing. Verify movement lock, `20s` bleedout timer, and teammate holding **Sneak** within `2.8` blocks for `2.5s` revives them at `50%` HP with `3s` grace invulnerability. Verify room clear auto-revives downed teammates.
- [ ] **Simultaneous Deaths / Wipe:** Let the last standing player fall (or bleed out). Verify `0x` loot, clean camera/control restore, return to Overworld, and arena cleanup.
- [ ] **Full-Inventory Loot Overflow:** Fill all `36` inventory slots before extracting / beating Boss. Verify overflow Diamonds/Amethysts/Emeralds drop cleanly at the Overworld `returnLocation` (NOT inside the deleted sky arena) with a chat notice.
- [ ] **Arena Protection:** Attempt to break arena walls/floor and place blocks inside an active arena in Survival. Verify break cancellation and placement revert + item refund.
- [ ] **Disconnect & `/reload` Recovery:**
  - [ ] Force-disconnect one player mid-run, wait for run completion or rejoin later -> verify `recoverStrandedPlayer` teleports them home and resets camera/movement/effects.
  - [ ] Run `/reload` mid-run -> verify `recoverInterruptedWorldRun()` rescues online players and erases the orphaned sky arena on reload.

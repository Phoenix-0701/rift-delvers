# Rift Delvers — Balance & Pacing Sheet (v0.3)

## 1. Target Run Pacing
| Segment | Target Duration | Shard Reward | Notes |
| :--- | :--- | :--- | :--- |
| Room 1 (Warmup Wave) | `45–60s` | `+8` Shards | Introduces arena bounds and basic combat |
| Relic Draft #1 | `10–15s` | — | 3 unowned Relics rolled |
| Room 2 (Mixed Wave) | `60–75s` | `+11` Shards | Rewards first Relic synergy pickup |
| Relic Draft #2 | `10–15s` | — | Allows dual-synergy or mono-tree stacking |
| Room 3 (Elite Wave) | `75–90s` | `+14` Shards | Total pre-shrine pool: `33` Shards |
| Extraction Shrine | `10–15s` | `1x` or `3x` | Safe exit (`33` Shards) vs. Boss (`99` Shards) |
| Void Warden Boss | `90–120s` | `3x` Loot | Target total run: **`5–8` minutes** |

---

## 2. Co-op Party Scaling (`1–4` Players)
Wave enemy counts scale with party size (`PARTY_GATHER_RADIUS = 12` blocks):
- **Room 1 Base:** `3` enemies (`rd:rift_stalker`, `rd:rift_stalker`, `minecraft:skeleton`) `+ (partySize - 1)` extra enemies.
- **Room 2 Base:** `4` enemies (`rd:rift_stalker`, `rd:rift_sentinel`, `minecraft:skeleton`, `rd:rift_stalker`) `+ (partySize - 1)` extra enemies.
- **Room 3 Base:** `4` enemies (`rd:rift_sentinel`, `rd:rift_stalker`, `rd:rift_sentinel`, `minecraft:skeleton`) `+ (partySize - 1)` extra enemies.

| Party Size | Room 1 Foes | Room 2 Foes | Room 3 Foes |
| :--- | :--- | :--- | :--- |
| 1 Player (Solo) | 3 | 4 | 4 |
| 2 Players | 4 | 5 | 5 |
| 3 Players | 5 | 6 | 6 |
| 4 Players | 6 | 7 | 7 |

---

## 3. Loot Conversion Formula
On safe extraction (`multiplier = 1`) or Boss victory (`multiplier = 3`), `totalShards = unextractedShards * multiplier`:
- **Diamonds:** `max(1, floor(totalShards / 6))`
- **Amethyst Shards:** `max(2, floor(totalShards / 2))`
- **Emeralds:** `max(1, floor(totalShards / 4))`

| Outcome | Total Shards | Diamonds | Amethyst Shards | Emeralds |
| :--- | :--- | :--- | :--- | :--- |
| Safe Extract (after Room 3) | `33` | `5` | `16` | `8` |
| Boss Victory (`3x`) | `99` | `16` | `49` | `24` |
| Boss Defeat | `0` | `0` | `0` | `0` |

---

## 4. Phase 2 Relic Tuning & Cooldowns
| Relic | Trigger | Exact Magnitude | Cooldown |
| :--- | :--- | :--- | :--- |
| `Chain Spark` | Every `3rd` primary hit | `max(4, round(baseDamage * 0.5))` arc to `2` foes (`5` blocks) | None |
| `Static Rush` | `Chain Spark` proc / `5th` hit fallback | `Speed II` (`3s`) | None on Spark / `6s` (`120` ticks) fallback |
| `Storm Siphon` | Kill `rd_shocked` mob | `+4` HP (capped at effective max HP) | None |
| `Rime Edge` | Primary hit | `Slowness II` (`2.5s`) + `rd_chilled` | None |
| `Shatter Core` | Hit slowed `rd_chilled` target | **`+40%`** target bonus + `3.5`-block AoE splash | `2s` (`40` ticks) on AoE splash |
| `Glacial Ward` | Damaged at `<= 50%` effective HP | `Slowness III` (`3s`) + `rd_chilled` (`5` blocks) | **`15s`** (`300` ticks) |
| `Blood Pact` | Acquire / Melee primary hit | **`+35%`** melee damage / **`-4` effective Max HP cap** | Passive |
| `Vampiric Fang` | Kill any Rift mob | `+3` HP (capped at effective max HP) | None |
| `Executioner's Mark` | Hit target at `<= 35%` HP | **`+50%`** bonus execute damage | None |

---

## 5. Room Objectives & Hazard Tuning
| Room | Objective | Key Parameters |
| :--- | :--- | :--- |
| **Room 1** | `WAVE_CLEAR` | Standard scaling wave (`3 + (partySize - 1)` foes). |
| **Room 2** | `CRYSTAL_DESTRUCTION` | `3` `rd:void_crystal` blocks (`4` hits each or direct mine); `6s` pulse spawns `1` defender if `< 3` alive (max `2` reinforcements); all `3` shattered triggers **Void Collapse**. |
| **Room 3** | `HAZARD_GAUNTLET` | Every `5.5s` (`110` ticks) after `2s` grace: `3` (`1–2` players) or `4` (`3–4` players) `3x3` floor patches telegraph (`2s` Crying Obsidian) then erupt (`3s` Magma, `3` damage / `10` ticks). |
| **Intermissions** | Pedestal / Shrine | `rd:relic_pedestal` (`45s` timeout); `rd:extraction_shrine` (`60s` timeout, majority Boss vote). |

---

## 6. Co-op Downed & Revive Parameters
- **Trigger Condition:** Player drops to `<= 4` HP (or lethal hit) while at least `1` other teammate is standing (`alive && !downed`).
- **Bleedout Timer:** `20s` (`400` ticks); paused while a teammate is actively reviving.
- **Revive Action:** Standing teammate holds **Sneak** within `2.8` blocks for `2.5s` (`50` ticks).
- **Wake-up State:** Restores `50%` effective max HP (min `4` HP) + `3s` (`60` ticks) post-revive invulnerability.

---

## 7. Phase 3 Custom Entities & Void Warden Boss Tuning
| Entity / Mechanic | Stats / Parameters |
| :--- | :--- |
| `rd:rift_stalker` | `24` HP (`12` hearts), Speed `0.34`, Melee `5` dmg, KB resist `0.2`. |
| `rd:rift_sentinel` | `36` HP (`18` hearts), Speed `0.23`, Melee `7` dmg, KB resist `0.7`. |
| `rd:void_warden` (Party HP) | `180` HP (1p) / `250` HP (2p) / `320` HP (3p) / `390` HP (4p); Phase 2 (`<= 50%` HP) buffs speed `0.23 -> 0.27` and melee `6 -> 8`. |
| **Void Slam** | `3.8`-block circle telegraph (`1.5s` / `30` ticks) -> `8` dmg + outward knockback + heavy shake. |
| **Rift Charge** | `2.1`-half-width dash lane (`1.3s` / `26` ticks) -> `7` dmg + Boss dash + knockback. |
| **Void Nova (Phase 2)** | `3.2–8.5`-block ring telegraph (`1.6s` / `32` ticks) -> `9` magic dmg + knockback. |
| **Weak-Point Crystals (Phase 2)** | `2` `rd:void_crystal` entities (`25` HP each) granting **`70%` Damage Reduction** to Boss; breaking both triggers **`3s` (`60`-tick) Stagger**. |

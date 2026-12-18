import {
  EntityDamageCause,
  system,
  type Dimension,
  type Player,
  type Vector3,
} from "@minecraft/server";
import {
  playSoundSafe,
  playWorldSoundSafe,
  spawnParticleRing,
  spawnParticleSafe,
} from "../utils/FeedbackUtils.js";
import { floorVec } from "../utils/MathUtils.js";
import { setBlockSafe, type ArenaLayout } from "./DungeonBuilder.js";

export type RoomObjectiveType = "WAVE_CLEAR" | "CRYSTAL_DESTRUCTION" | "HAZARD_GAUNTLET";

export interface CrystalTarget {
  key: string;
  location: Vector3;
  hp: number;
  maxHp: number;
  destroyed: boolean;
}

export interface ActiveHazardPatch {
  center: Vector3;
  state: "TELEGRAPH" | "ACTIVE";
  ticksLeft: number;
}

const CRYSTAL_MAX_HP = 4;
const CRYSTAL_HIT_DEBOUNCE_TICKS = 6;
const CRYSTAL_PULSE_INTERVAL_TICKS = 120;
const MAX_CRYSTAL_REINFORCEMENTS = 2;

const HAZARD_INITIAL_GRACE_TICKS = 40;
const HAZARD_CYCLE_COOLDOWN_TICKS = 110;
const HAZARD_TELEGRAPH_TICKS = 40;
const HAZARD_ACTIVE_TICKS = 60;
const HAZARD_TICK_DAMAGE = 3;

function toBlockKey(loc: Vector3): string {
  const f = floorVec(loc);
  return `${f.x},${f.y},${f.z}`;
}

export class RoomObjectiveController {
  private objectiveType: RoomObjectiveType = "WAVE_CLEAR";
  private crystals = new Map<string, CrystalTarget>();
  private lastCrystalHitTick = new Map<string, number>();
  private crystalElapsedTicks = 0;
  private crystalReinforcementsSpawned = 0;

  private hazards: ActiveHazardPatch[] = [];
  private hazardCooldownTicks = HAZARD_INITIAL_GRACE_TICKS;

  getObjectiveForRoom(roomIndex: number): RoomObjectiveType {
    if (roomIndex === 2) return "CRYSTAL_DESTRUCTION";
    if (roomIndex === 3) return "HAZARD_GAUNTLET";
    return "WAVE_CLEAR";
  }

  getObjectiveTitle(type: RoomObjectiveType): { title: string; subtitle: string } {
    switch (type) {
      case "CRYSTAL_DESTRUCTION":
        return {
          title: "§5Room 2: Void Conduits",
          subtitle: "§7Shatter all 3 Void Crystals",
        };
      case "HAZARD_GAUNTLET":
        return {
          title: "§cRoom 3: Rift Surge",
          subtitle: "§7Defeat elites & dodge erupting tiles",
        };
      case "WAVE_CLEAR":
      default:
        return {
          title: "§dRoom 1: Vanguard Wave",
          subtitle: "§7Defeat all Rift foes",
        };
    }
  }

  setActiveObjective(type: RoomObjectiveType): void {
    this.objectiveType = type;
    this.hazardCooldownTicks = HAZARD_INITIAL_GRACE_TICKS;
    this.crystalElapsedTicks = 0;
    this.crystalReinforcementsSpawned = 0;
  }

  /** Places 3 Void Crystal targets for Room 2. */
  setupCrystals(dimension: Dimension, layout: ArenaLayout): void {
    this.crystals.clear();
    this.lastCrystalHitTick.clear();
    this.crystalElapsedTicks = 0;
    this.crystalReinforcementsSpawned = 0;

    for (const rawPos of layout.crystalPositions) {
      const location = floorVec(rawPos);
      const key = toBlockKey(location);
      setBlockSafe(dimension, location, "rd:void_crystal");
      spawnParticleRing(
        dimension,
        "minecraft:endrod",
        { x: location.x + 0.5, y: location.y + 0.6, z: location.z + 0.5 },
        1.1,
        8
      );
      this.crystals.set(key, {
        key,
        location,
        hp: CRYSTAL_MAX_HP,
        maxHp: CRYSTAL_MAX_HP,
        destroyed: false,
      });
    }
  }

  /** Returns true when `blockLoc` matches an active Void Crystal coordinate. */
  isCrystalLocation(blockLoc: Vector3): boolean {
    const crystal = this.crystals.get(toBlockKey(blockLoc));
    return crystal !== undefined && !crystal.destroyed;
  }

  /** Applies 1 hit to a Void Crystal (debounced against rapid duplicate events). */
  handleCrystalHit(
    dimension: Dimension,
    player: Player,
    blockLoc: Vector3,
    onAllDestroyed: () => void,
    broadcast?: (msg: string) => void
  ): boolean {
    const key = toBlockKey(blockLoc);
    const crystal = this.crystals.get(key);
    if (!crystal || crystal.destroyed) return false;

    const nowTick = system.currentTick;
    const prevTick = this.lastCrystalHitTick.get(key) ?? -999;
    if (nowTick - prevTick < CRYSTAL_HIT_DEBOUNCE_TICKS) return true;
    this.lastCrystalHitTick.set(key, nowTick);

    crystal.hp = Math.max(0, crystal.hp - 1);
    const center: Vector3 = {
      x: crystal.location.x + 0.5,
      y: crystal.location.y + 0.5,
      z: crystal.location.z + 0.5,
    };

    spawnParticleSafe(dimension, "minecraft:endrod", center);
    spawnParticleSafe(dimension, "minecraft:critical_hit_emitter", center);

    if (crystal.hp <= 0) {
      this.shatterCrystal(dimension, player, crystal, onAllDestroyed, broadcast);
    } else {
      playSoundSafe(player, "chime.amethyst_block", {
        pitch: 1.0 + (CRYSTAL_MAX_HP - crystal.hp) * 0.2,
        volume: 0.85,
      });
      player.onScreenDisplay.setActionBar(
        `§5Void Crystal §7HP: §d${crystal.hp}/${crystal.maxHp}`
      );
    }
    return true;
  }

  /** Destroys a Void Crystal immediately when fully mined via `playerBreakBlock`. */
  handleCrystalMined(
    dimension: Dimension,
    player: Player,
    blockLoc: Vector3,
    onAllDestroyed: () => void,
    broadcast?: (msg: string) => void
  ): boolean {
    const key = toBlockKey(blockLoc);
    const crystal = this.crystals.get(key);
    if (!crystal || crystal.destroyed) return false;

    crystal.hp = 0;
    this.shatterCrystal(dimension, player, crystal, onAllDestroyed, broadcast);
    return true;
  }

  private shatterCrystal(
    dimension: Dimension,
    player: Player,
    crystal: CrystalTarget,
    onAllDestroyed: () => void,
    broadcast?: (msg: string) => void
  ): void {
    crystal.destroyed = true;
    setBlockSafe(dimension, crystal.location, "minecraft:air");

    const center: Vector3 = {
      x: crystal.location.x + 0.5,
      y: crystal.location.y + 0.6,
      z: crystal.location.z + 0.5,
    };
    spawnParticleSafe(dimension, "minecraft:totem_particle", center);
    spawnParticleRing(dimension, "minecraft:endrod", center, 1.5, 10);
    playWorldSoundSafe(dimension, "random.glass", center, { pitch: 0.8, volume: 1.0 });
    playSoundSafe(player, "break.amethyst_block", { pitch: 0.9, volume: 0.9 });

    const left = this.getAliveCrystalCount();
    const total = this.getTotalCrystalCount();
    const msg =
      left > 0
        ? `§5[Void Conduit]§r §e${player.name}§r shattered a Void Crystal! (§d${total - left}/${total}§r)`
        : `§5[Void Conduit]§r All Void Crystals shattered — §dVoid Collapse!`;
    if (broadcast) {
      broadcast(msg);
    } else {
      player.sendMessage(msg);
    }

    if (left === 0) {
      onAllDestroyed();
    }
  }

  /** Emits ambient crystal cues and spawns capped defenders on pulse intervals. */
  tickCrystals(
    dimension: Dimension,
    _layout: ArenaLayout,
    remainingEnemyCount: number,
    spawnReinforcement: () => void,
    tickDelta = 10
  ): void {
    if (this.objectiveType !== "CRYSTAL_DESTRUCTION") return;
    this.crystalElapsedTicks += tickDelta;

    const shouldPulse = this.crystalElapsedTicks % CRYSTAL_PULSE_INTERVAL_TICKS === 0;
    for (const crystal of this.crystals.values()) {
      if (crystal.destroyed) continue;
      const center: Vector3 = {
        x: crystal.location.x + 0.5,
        y: crystal.location.y + 1.1,
        z: crystal.location.z + 0.5,
      };
      spawnParticleSafe(dimension, "minecraft:dragon_breath_trail", center);
      if (shouldPulse) {
        spawnParticleRing(dimension, "minecraft:endrod", center, 1.6, 10);
      }
    }

    if (
      shouldPulse &&
      remainingEnemyCount < 3 &&
      this.crystalReinforcementsSpawned < MAX_CRYSTAL_REINFORCEMENTS
    ) {
      this.crystalReinforcementsSpawned += 1;
      spawnReinforcement();
    }
  }

  /** Runs Room 3 floor hazard telegraphs, eruptions, damage ticks, and clean restoration. */
  tickHazards(
    dimension: Dimension,
    layout: ArenaLayout,
    standingPlayers: Player[],
    partySize: number,
    tickDelta = 10
  ): void {
    if (this.objectiveType !== "HAZARD_GAUNTLET") return;

    if (this.hazards.length === 0) {
      this.hazardCooldownTicks -= tickDelta;
      if (this.hazardCooldownTicks <= 0) {
        this.spawnHazardWave(dimension, layout, partySize);
        this.hazardCooldownTicks = HAZARD_CYCLE_COOLDOWN_TICKS;
      }
      return;
    }

    const surviving: ActiveHazardPatch[] = [];
    for (const patch of this.hazards) {
      patch.ticksLeft -= tickDelta;

      if (patch.state === "TELEGRAPH") {
        spawnParticleSafe(dimension, "minecraft:dragon_breath_trail", {
          x: patch.center.x + 0.5,
          y: patch.center.y + 1.1,
          z: patch.center.z + 0.5,
        });

        if (patch.ticksLeft <= 0) {
          patch.state = "ACTIVE";
          patch.ticksLeft = HAZARD_ACTIVE_TICKS;
          this.fillPatch(dimension, patch.center, "minecraft:magma");
          const fxLoc: Vector3 = {
            x: patch.center.x + 0.5,
            y: patch.center.y + 1.2,
            z: patch.center.z + 0.5,
          };
          spawnParticleSafe(dimension, "minecraft:lava_particle", fxLoc);
          spawnParticleSafe(dimension, "minecraft:basic_flame_particle", fxLoc);
          playWorldSoundSafe(dimension, "random.explode", fxLoc, { volume: 0.35, pitch: 1.5 });
        }
        surviving.push(patch);
      } else {
        // ACTIVE magma eruption
        for (const player of standingPlayers) {
          if (
            Math.abs(player.location.x - (patch.center.x + 0.5)) <= 1.65 &&
            Math.abs(player.location.z - (patch.center.z + 0.5)) <= 1.65 &&
            Math.abs(player.location.y - (patch.center.y + 1)) <= 1.2
          ) {
            player.applyDamage(HAZARD_TICK_DAMAGE, {
              cause: EntityDamageCause.magma,
            });
            playSoundSafe(player, "random.fizz", { volume: 0.6, pitch: 1.2 });
          }
        }

        if (patch.ticksLeft <= 0) {
          this.fillPatch(dimension, patch.center, "minecraft:deepslate_bricks");
        } else {
          surviving.push(patch);
        }
      }
    }

    this.hazards = surviving;
  }

  private spawnHazardWave(dimension: Dimension, layout: ArenaLayout, partySize: number): void {
    const count = Math.min(layout.hazardCenters.length, partySize >= 3 ? 4 : 3);
    const pool = [...layout.hazardCenters];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    const picked = pool.slice(0, count);
    for (const center of picked) {
      const floored = floorVec(center);
      this.fillPatch(dimension, floored, "minecraft:crying_obsidian");
      const fxLoc: Vector3 = {
        x: floored.x + 0.5,
        y: floored.y + 1.1,
        z: floored.z + 0.5,
      };
      spawnParticleSafe(dimension, "minecraft:dragon_breath_trail", fxLoc);
      playWorldSoundSafe(dimension, "note.bass", fxLoc, { volume: 0.8, pitch: 0.7 });
      this.hazards.push({
        center: floored,
        state: "TELEGRAPH",
        ticksLeft: HAZARD_TELEGRAPH_TICKS,
      });
    }
  }

  private fillPatch(dimension: Dimension, center: Vector3, blockId: string): void {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        setBlockSafe(
          dimension,
          { x: center.x + dx, y: center.y, z: center.z + dz },
          blockId
        );
      }
    }
  }

  getAliveCrystalCount(): number {
    let count = 0;
    for (const crystal of this.crystals.values()) {
      if (!crystal.destroyed) count++;
    }
    return count;
  }

  getTotalCrystalCount(): number {
    return this.crystals.size;
  }

  getHudLabel(remainingEnemies: number): string {
    switch (this.objectiveType) {
      case "CRYSTAL_DESTRUCTION": {
        const left = this.getAliveCrystalCount();
        const total = Math.max(1, this.getTotalCrystalCount());
        return `§5Crystals: ${left}/${total} §7| §cFoes: ${remainingEnemies}`;
      }
      case "HAZARD_GAUNTLET":
        return `§cElites: ${remainingEnemies} §6⚠Hazards`;
      case "WAVE_CLEAR":
      default:
        return `§cFoes: ${remainingEnemies}`;
    }
  }

  /** Restores hazard floor tiles and removes any leftover Void Crystals. */
  clear(dimension: Dimension): void {
    for (const patch of this.hazards) {
      this.fillPatch(dimension, patch.center, "minecraft:deepslate_bricks");
    }
    this.hazards = [];
    this.hazardCooldownTicks = HAZARD_INITIAL_GRACE_TICKS;

    for (const crystal of this.crystals.values()) {
      if (!crystal.destroyed) {
        setBlockSafe(dimension, crystal.location, "minecraft:air");
      }
    }
    this.crystals.clear();
    this.lastCrystalHitTick.clear();
    this.crystalElapsedTicks = 0;
    this.crystalReinforcementsSpawned = 0;
  }
}

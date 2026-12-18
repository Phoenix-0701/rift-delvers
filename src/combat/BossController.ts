import {
  Entity,
  EntityDamageCause,
  EntityHealthComponent,
  system,
  world,
  type Dimension,
  type Player,
  type Vector3,
} from "@minecraft/server";
import type { ArenaLayout } from "../core/DungeonBuilder.js";
import {
  playSoundSafe,
  playWorldSoundSafe,
  spawnParticleLine,
  spawnParticleRing,
  spawnParticleSafe,
} from "../utils/FeedbackUtils.js";
import { clamp } from "../utils/MathUtils.js";
import type { RunScheduler } from "../utils/Scheduler.js";
import { shakeBossPhase2, shakeBossSlam, shakeImpactLight } from "./CameraJuice.js";
import {
  getPlayersInCircle,
  getPlayersInLine,
  getPlayersInRing,
  TelegraphSystem,
} from "./TelegraphSystem.js";

export type BossFsmState =
  | "INTRO"
  | "CHASE"
  | "TELEGRAPH_SLAM"
  | "TELEGRAPH_NOVA"
  | "TELEGRAPH_CHARGE"
  | "PHASE2_TRANSITION"
  | "STAGGERED"
  | "DEFEATED";

type BossAnimState = "idle" | "slam" | "nova" | "charge" | "staggered";

const VOID_SLAM_RADIUS = 3.8;
const VOID_SLAM_WINDUP_TICKS = 30;
const VOID_SLAM_DAMAGE = 8;

const RIFT_CHARGE_HALF_WIDTH = 2.1;
const RIFT_CHARGE_WINDUP_TICKS = 26;
const RIFT_CHARGE_DAMAGE = 7;

const VOID_NOVA_INNER_RADIUS = 3.2;
const VOID_NOVA_OUTER_RADIUS = 8.5;
const VOID_NOVA_WINDUP_TICKS = 32;
const VOID_NOVA_DAMAGE = 9;

const STAGGER_DURATION_TICKS = 60;
const SHIELD_DR_FRACTION = 0.7;

/** 2-Phase Void Warden Boss Finite State Machine with telegraphs and Weak-Point Crystals. */
export class BossController {
  private readonly telegraphs: TelegraphSystem;
  private bossEntityId?: string;
  private phase: 1 | 2 = 1;
  private fsmState: BossFsmState = "INTRO";
  private stateCooldownTicks = 40;
  private activeCrystalIds = new Set<string>();
  private nextAttackIndex = 0;
  private shieldNoticeTick = -999;
  private isApplyingShieldHeal = false;
  private layout?: ArenaLayout;
  private dimension?: Dimension;
  private runId = 0;
  private phase2TransitionTimeoutId?: number;

  constructor(private readonly scheduler: RunScheduler) {
    this.telegraphs = new TelegraphSystem(scheduler);
  }

  /** Spawns the Void Warden with party-scaled HP and initializes Phase 1 properties. */
  spawnBoss(
    dimension: Dimension,
    layout: ArenaLayout,
    runId: number,
    partySize: number
  ): Entity {
    this.reset();
    this.dimension = dimension;
    this.layout = layout;
    this.runId = runId;
    this.phase = 1;
    this.fsmState = "INTRO";
    this.stateCooldownTicks = 40;
    this.nextAttackIndex = 0;

    const clampedSize = Math.max(1, Math.min(4, partySize));
    const boss = dimension.spawnEntity("rd:void_warden", layout.bossSpawn);
    boss.addTag("rd_run_mob");
    boss.addTag("rd_boss");
    boss.addTag(`rd_run_id_${runId}`);
    boss.nameTag = "§5§lVoid Warden §7[Phase 1]";

    try {
      boss.triggerEvent(`rd:scale_party_${clampedSize}`);
    } catch {
      // Ignore if event fails
    }

    const immediateHealth = boss.getComponent(EntityHealthComponent.componentId) as
      | EntityHealthComponent
      | undefined;
    immediateHealth?.resetToMaxValue();

    // Re-sync current HP to new party-scaled max once component_group finishes applying
    this.scheduler.setTimeout(() => {
      const liveBoss = this.getBossEntity();
      if (!liveBoss) return;
      const scaledHealth = liveBoss.getComponent(EntityHealthComponent.componentId) as
        | EntityHealthComponent
        | undefined;
      scaledHealth?.resetToMaxValue();
    }, 2);

    this.setBossProperties(boss, 1, "idle", false);
    // Freeze Boss cleanly on throne dais during the 2.2s camera intro pan
    boss.addEffect("slowness", 50, { amplifier: 10, showParticles: false });
    boss.addEffect("weakness", 50, { amplifier: 10, showParticles: false });
    this.bossEntityId = boss.id;
    return boss;
  }

  /** Transitions the Boss out of the intro cinematic into active combat. */
  activateCombat(): void {
    if (this.fsmState === "INTRO") {
      const boss = this.getBossEntity();
      if (boss) {
        try {
          boss.removeEffect("slowness");
          boss.removeEffect("weakness");
        } catch {
          // Ignore if already expired
        }
        const health = boss.getComponent(EntityHealthComponent.componentId) as
          | EntityHealthComponent
          | undefined;
        health?.resetToMaxValue();
      }
      this.fsmState = "CHASE";
      this.stateCooldownTicks = 40;
    }
  }

  /** Advances Boss FSM, Phase 2 transition, crystal tethers, and telegraphed abilities. */
  tick(
    getStandingPlayers: () => Player[],
    getAllOnline: () => Player[],
    broadcast: (msg: string) => void,
    tickDelta = 10
  ): void {
    if (!this.bossEntityId || !this.dimension || !this.layout) return;
    if (this.fsmState === "INTRO" || this.fsmState === "DEFEATED") return;

    const boss = this.getBossEntity();
    if (!boss) return;

    const health = boss.getComponent(EntityHealthComponent.componentId) as
      | EntityHealthComponent
      | undefined;
    if (!health || health.currentValue <= 0) return;

    // Update nameTag and check Phase 2 threshold at 50% HP
    if (this.phase === 1 && health.currentValue <= health.effectiveMax * 0.5) {
      this.enterPhase2(boss, getAllOnline(), broadcast);
      return;
    }

    const shieldTag = this.activeCrystalIds.size > 0 ? " §b[SHIELDED]" : "";
    const staggerTag = this.fsmState === "STAGGERED" ? " §e[STAGGERED]" : "";
    boss.nameTag = `§5§lVoid Warden §7[P${this.phase}]${shieldTag}${staggerTag}`;

    // Render tethers from active Weak-Point Crystals to Boss
    if (this.activeCrystalIds.size > 0) {
      const bossChest: Vector3 = {
        x: boss.location.x,
        y: boss.location.y + 1.5,
        z: boss.location.z,
      };
      for (const crystalId of Array.from(this.activeCrystalIds)) {
        try {
          const crystal = world.getEntity(crystalId);
          if (crystal && crystal.isValid) {
            spawnParticleLine(
              this.dimension,
              "minecraft:dragon_breath_trail",
              crystal.location,
              bossChest,
              6,
              0.8
            );
          } else {
            this.activeCrystalIds.delete(crystalId);
          }
        } catch {
          this.activeCrystalIds.delete(crystalId);
        }
      }
    }

    if (this.fsmState === "STAGGERED") {
      this.stateCooldownTicks -= tickDelta;
      if (this.stateCooldownTicks <= 0) {
        this.fsmState = "CHASE";
        this.setBossStateProperty(boss, "idle");
        this.stateCooldownTicks = 30;
      }
      return;
    }

    if (this.fsmState !== "CHASE") return;

    this.stateCooldownTicks -= tickDelta;
    if (this.stateCooldownTicks > 0) return;

    const standing = getStandingPlayers();
    if (standing.length === 0) return;

    const target = this.pickTarget(boss.location, standing);
    this.launchNextAttack(boss, target, getStandingPlayers, getAllOnline);
  }

  private launchNextAttack(
    boss: Entity,
    target: Player,
    getStandingPlayers: () => Player[],
    getAllOnline: () => Player[]
  ): void {
    const rotation =
      this.phase === 1
        ? (["SLAM", "CHARGE"] as const)
        : (["SLAM", "NOVA", "CHARGE"] as const);
    const chosen = rotation[this.nextAttackIndex % rotation.length];
    this.nextAttackIndex += 1;

    if (chosen === "SLAM") {
      this.startVoidSlam(boss, getStandingPlayers, getAllOnline);
    } else if (chosen === "NOVA") {
      this.startVoidNova(boss, getStandingPlayers, getAllOnline);
    } else {
      this.startRiftCharge(boss, target, getStandingPlayers, getAllOnline);
    }
  }

  private startVoidSlam(
    boss: Entity,
    getStandingPlayers: () => Player[],
    getAllOnline: () => Player[]
  ): void {
    if (!this.dimension) return;
    this.fsmState = "TELEGRAPH_SLAM";
    this.setBossStateProperty(boss, "slam");

    const center = { ...boss.location };
    this.telegraphs.spawnCircle({
      dimension: this.dimension,
      center,
      radius: VOID_SLAM_RADIUS,
      durationTicks: VOID_SLAM_WINDUP_TICKS,
      onImpact: () => {
        if (this.fsmState !== "TELEGRAPH_SLAM" || !this.dimension) return;
        const liveBoss = this.getBossEntity();
        if (!liveBoss) return;

        const impactCenter = { ...liveBoss.location };
        spawnParticleRing(
          this.dimension,
          "minecraft:lava_particle",
          { x: impactCenter.x, y: impactCenter.y + 0.3, z: impactCenter.z },
          VOID_SLAM_RADIUS * 0.75,
          16
        );
        playWorldSoundSafe(this.dimension, "random.explode", impactCenter, {
          volume: 1.0,
          pitch: 0.8,
        });
        shakeBossSlam(getAllOnline());

        for (const p of getPlayersInCircle(
          getStandingPlayers(),
          impactCenter,
          VOID_SLAM_RADIUS
        )) {
          p.applyDamage(VOID_SLAM_DAMAGE, {
            cause: EntityDamageCause.entityAttack,
            damagingEntity: liveBoss,
          });
          this.knockbackAway(p, impactCenter, 0.9, 0.55);
        }

        this.finishAttack(liveBoss);
      },
    });
  }

  private startVoidNova(
    boss: Entity,
    getStandingPlayers: () => Player[],
    getAllOnline: () => Player[]
  ): void {
    if (!this.dimension) return;
    this.fsmState = "TELEGRAPH_NOVA";
    this.setBossStateProperty(boss, "nova");

    const center = { ...boss.location };
    this.telegraphs.spawnRing({
      dimension: this.dimension,
      center,
      innerRadius: VOID_NOVA_INNER_RADIUS,
      outerRadius: VOID_NOVA_OUTER_RADIUS,
      durationTicks: VOID_NOVA_WINDUP_TICKS,
      onImpact: () => {
        if (this.fsmState !== "TELEGRAPH_NOVA" || !this.dimension) return;
        const liveBoss = this.getBossEntity();
        if (!liveBoss) return;

        const impactCenter = { ...liveBoss.location };
        spawnParticleRing(
          this.dimension,
          "minecraft:endrod",
          { x: impactCenter.x, y: impactCenter.y + 0.5, z: impactCenter.z },
          (VOID_NOVA_INNER_RADIUS + VOID_NOVA_OUTER_RADIUS) * 0.5,
          24
        );
        playWorldSoundSafe(this.dimension, "mob.wither.shoot", impactCenter, {
          volume: 1.0,
          pitch: 0.7,
        });
        shakeBossSlam(getAllOnline());

        for (const p of getPlayersInRing(
          getStandingPlayers(),
          impactCenter,
          VOID_NOVA_INNER_RADIUS,
          VOID_NOVA_OUTER_RADIUS
        )) {
          p.applyDamage(VOID_NOVA_DAMAGE, {
            cause: EntityDamageCause.magic,
            damagingEntity: liveBoss,
          });
          this.knockbackAway(p, impactCenter, 1.0, 0.45);
        }

        this.finishAttack(liveBoss);
      },
    });
  }

  private startRiftCharge(
    boss: Entity,
    target: Player,
    getStandingPlayers: () => Player[],
    getAllOnline: () => Player[]
  ): void {
    if (!this.dimension || !this.layout) return;
    this.fsmState = "TELEGRAPH_CHARGE";
    this.setBossStateProperty(boss, "charge");

    const start = { ...boss.location };
    const dx = target.location.x - start.x;
    const dz = target.location.z - start.z;
    const len = Math.max(0.1, Math.hypot(dx, dz));
    const dashDist = Math.min(8.5, Math.max(4.5, len));

    const minX = this.layout.bounds.min.x + 2;
    const maxX = this.layout.bounds.max.x - 2;
    const minZ = this.layout.bounds.min.z + 2;
    const maxZ = this.layout.bounds.max.z - 2;

    const end: Vector3 = {
      x: clamp(start.x + (dx / len) * dashDist, minX, maxX),
      y: start.y,
      z: clamp(start.z + (dz / len) * dashDist, minZ, maxZ),
    };

    this.telegraphs.spawnLine({
      dimension: this.dimension,
      start,
      end,
      halfWidth: RIFT_CHARGE_HALF_WIDTH,
      durationTicks: RIFT_CHARGE_WINDUP_TICKS,
      onImpact: () => {
        if (this.fsmState !== "TELEGRAPH_CHARGE" || !this.dimension) return;
        const liveBoss = this.getBossEntity();
        if (!liveBoss) return;

        try {
          liveBoss.teleport(end, { dimension: this.dimension });
        } catch {
          // Ignore teleport error
        }

        spawnParticleLine(
          this.dimension,
          "minecraft:critical_hit_emitter",
          start,
          end,
          10,
          1.2
        );
        playWorldSoundSafe(this.dimension, "mob.endermen.portal", end, {
          volume: 1.0,
          pitch: 0.75,
        });
        shakeImpactLight(getAllOnline());

        for (const p of getPlayersInLine(
          getStandingPlayers(),
          start,
          end,
          RIFT_CHARGE_HALF_WIDTH
        )) {
          p.applyDamage(RIFT_CHARGE_DAMAGE, {
            cause: EntityDamageCause.entityAttack,
            damagingEntity: liveBoss,
          });
          this.knockbackAway(p, end, 0.85, 0.45);
        }

        this.finishAttack(liveBoss);
      },
    });
  }

  private finishAttack(boss: Entity): void {
    this.fsmState = "CHASE";
    this.setBossStateProperty(boss, "idle");
    this.stateCooldownTicks = this.phase === 1 ? 70 : 50;
  }

  private enterPhase2(
    boss: Entity,
    allOnline: Player[],
    broadcast: (msg: string) => void
  ): void {
    if (!this.dimension || !this.layout) return;
    this.phase = 2;
    this.fsmState = "PHASE2_TRANSITION";
    this.telegraphs.clearAll();

    this.setBossProperties(boss, 2, "nova", true);
    try {
      boss.triggerEvent("rd:enter_phase2");
    } catch {
      // Ignore if event fails
    }

    shakeBossPhase2(allOnline);
    for (const p of allOnline) {
      playSoundSafe(p, "mob.enderdragon.growl", { volume: 0.9, pitch: 0.9 });
    }

    const crystalSpots = [
      this.layout.crystalPositions[1],
      this.layout.crystalPositions[2],
    ];
    for (const rawPos of crystalSpots) {
      if (!rawPos) continue;
      const spawnPos: Vector3 = {
        x: Math.floor(rawPos.x) + 0.5,
        y: Math.floor(rawPos.y),
        z: Math.floor(rawPos.z) + 0.5,
      };
      const crystal = this.dimension.spawnEntity("rd:void_crystal", spawnPos);
      crystal.addTag("rd_run_mob");
      crystal.addTag("rd_boss_crystal");
      crystal.addTag(`rd_run_id_${this.runId}`);
      crystal.nameTag = "§d§lWeak-Point Crystal";
      this.activeCrystalIds.add(crystal.id);
      spawnParticleRing(this.dimension, "minecraft:endrod", spawnPos, 1.4, 12);
    }

    broadcast(
      "§5[BOSS — PHASE 2]§r Void Warden raises a §b70% Void Barrier§r! Destroy both §dWeak-Point Crystals§r!"
    );

    if (this.phase2TransitionTimeoutId !== undefined) {
      this.scheduler.clear(this.phase2TransitionTimeoutId);
    }
    this.phase2TransitionTimeoutId = this.scheduler.setTimeout(() => {
      this.phase2TransitionTimeoutId = undefined;
      if (this.fsmState !== "PHASE2_TRANSITION") return;
      const liveBoss = this.getBossEntity();
      if (liveBoss) {
        this.setBossStateProperty(liveBoss, "idle");
      }
      this.fsmState = "CHASE";
      this.stateCooldownTicks = 40;
    }, 30);
  }

  /** Applies exact 70% damage reduction while Phase 2 Weak-Point Crystals remain alive. */
  handleBossDamaged(boss: Entity, damage: number, attacker?: Player): void {
    if (this.isApplyingShieldHeal || this.activeCrystalIds.size === 0 || damage <= 0) return;

    const health = boss.getComponent(EntityHealthComponent.componentId) as
      | EntityHealthComponent
      | undefined;
    if (!health || health.currentValue <= 0) return;

    this.isApplyingShieldHeal = true;
    try {
      const refunded = damage * SHIELD_DR_FRACTION;
      const next = Math.min(health.effectiveMax, health.currentValue + refunded);
      health.setCurrentValue(next);
    } finally {
      this.isApplyingShieldHeal = false;
    }

    spawnParticleSafe(boss.dimension, "minecraft:endrod", {
      x: boss.location.x,
      y: boss.location.y + 1.6,
      z: boss.location.z,
    });
    playWorldSoundSafe(boss.dimension, "random.anvil_land", boss.location, {
      pitch: 1.8,
      volume: 0.45,
    });

    if (attacker && system.currentTick - this.shieldNoticeTick >= 60) {
      this.shieldNoticeTick = system.currentTick;
      attacker.sendMessage(
        "§b[Void Barrier]§r Boss takes §c70% less damage§r — destroy the §dWeak-Point Crystals§r!"
      );
    }
  }

  /** Handles destruction of a Phase 2 Weak-Point Crystal, staggering Boss when all shatter. */
  handleCrystalDestroyed(
    entityId: string,
    allOnline: Player[],
    broadcast: (msg: string) => void
  ): boolean {
    if (!this.activeCrystalIds.delete(entityId)) return false;

    shakeImpactLight(allOnline);
    if (this.dimension) {
      const boss = this.getBossEntity();
      if (boss) {
        spawnParticleSafe(this.dimension, "minecraft:totem_particle", {
          x: boss.location.x,
          y: boss.location.y + 1.5,
          z: boss.location.z,
        });
      }
    }

    if (this.activeCrystalIds.size > 0) {
      broadcast(
        `§d[Weak-Point]§r Crystal shattered! §b${this.activeCrystalIds.size} crystal remaining§r.`
      );
      return true;
    }

    // All Weak-Point Crystals shattered -> Stagger Void Warden for 3s!
    this.telegraphs.clearAll();
    this.fsmState = "STAGGERED";
    this.stateCooldownTicks = STAGGER_DURATION_TICKS;

    const boss = this.getBossEntity();
    if (boss) {
      this.setBossProperties(boss, 2, "staggered", false);
      boss.addEffect("slowness", STAGGER_DURATION_TICKS, {
        amplifier: 5,
        showParticles: false,
      });
      playWorldSoundSafe(boss.dimension, "random.glass", boss.location, {
        volume: 1.0,
        pitch: 0.8,
      });
      playWorldSoundSafe(boss.dimension, "beacon.deactivate", boss.location, {
        volume: 0.9,
        pitch: 0.8,
      });
    }

    broadcast(
      "§a[SHIELD BROKEN]§r Void Barrier shattered — Void Warden is §eSTAGGERED§r for 3s!"
    );
    return true;
  }

  /** Formats the live Void Warden health bar and Phase/Shield state for the ActionBar HUD. */
  getBossHudLine(): string {
    const boss = this.getBossEntity();
    if (!boss) return "§5Void Warden";

    const health = boss.getComponent(EntityHealthComponent.componentId) as
      | EntityHealthComponent
      | undefined;
    if (!health) return `§5Void Warden §7[P${this.phase}]`;

    const ratio = clamp(health.currentValue / Math.max(1, health.effectiveMax), 0, 1);
    const filled = Math.round(ratio * 10);
    const pct = Math.round(ratio * 100);
    const bar = `§5[${"■".repeat(filled)}§7${"□".repeat(10 - filled)}§5] §f${pct}%`;

    if (this.activeCrystalIds.size > 0) {
      return `§5Void Warden P${this.phase} ${bar} §b[SHIELD -70% • Crystals: ${this.activeCrystalIds.size}/2]`;
    }
    if (this.fsmState === "STAGGERED") {
      return `§5Void Warden P${this.phase} ${bar} §e[STAGGERED]`;
    }
    return `§5Void Warden P${this.phase} ${bar}`;
  }

  isBossEntity(entityId: string): boolean {
    return this.bossEntityId === entityId;
  }

  isCrystalEntity(entityId: string): boolean {
    return this.activeCrystalIds.has(entityId);
  }

  getActiveCrystalCount(): number {
    return this.activeCrystalIds.size;
  }

  /** Cancels active telegraphs, cleans up leftover Weak-Point Crystals, and resets Boss state. */
  reset(): void {
    this.telegraphs.clearAll();
    if (this.phase2TransitionTimeoutId !== undefined) {
      this.scheduler.clear(this.phase2TransitionTimeoutId);
      this.phase2TransitionTimeoutId = undefined;
    }

    for (const crystalId of Array.from(this.activeCrystalIds)) {
      try {
        const crystal = world.getEntity(crystalId);
        if (crystal && crystal.isValid) {
          crystal.remove();
        }
      } catch {
        // Ignore already removed crystal
      }
    }
    this.activeCrystalIds.clear();
    this.bossEntityId = undefined;
    this.phase = 1;
    this.fsmState = "DEFEATED";
    this.stateCooldownTicks = 0;
    this.nextAttackIndex = 0;
    this.isApplyingShieldHeal = false;
  }

  private getBossEntity(): Entity | undefined {
    if (!this.bossEntityId) return undefined;
    try {
      const entity = world.getEntity(this.bossEntityId);
      return entity && entity.isValid ? entity : undefined;
    } catch {
      return undefined;
    }
  }

  private pickTarget(origin: Vector3, standing: Player[]): Player {
    let best = standing[0];
    let bestDist = Infinity;
    for (const p of standing) {
      const d = Math.hypot(p.location.x - origin.x, p.location.z - origin.z);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  private knockbackAway(
    player: Player,
    origin: Vector3,
    horizontalStrength: number,
    verticalStrength: number
  ): void {
    const dx = player.location.x - origin.x;
    const dz = player.location.z - origin.z;
    const len = Math.max(0.1, Math.hypot(dx, dz));
    try {
      player.applyKnockback(
        { x: (dx / len) * horizontalStrength, z: (dz / len) * horizontalStrength },
        verticalStrength
      );
    } catch {
      // Ignore knockback failure
    }
  }

  private setBossProperties(
    boss: Entity,
    phase: 1 | 2,
    state: BossAnimState,
    shielded: boolean
  ): void {
    try {
      boss.setProperty("rd:boss_phase", phase);
      boss.setProperty("rd:boss_state", state);
      boss.setProperty("rd:shielded", shielded);
    } catch {
      // Ignore if entity properties are unavailable
    }
  }

  private setBossStateProperty(boss: Entity, state: BossAnimState): void {
    try {
      boss.setProperty("rd:boss_state", state);
    } catch {
      // Ignore if entity properties are unavailable
    }
  }
}

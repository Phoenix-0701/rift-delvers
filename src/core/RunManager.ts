import {
  Entity,
  EntityDamageCause,
  EntityHealthComponent,
  EntityInventoryComponent,
  ItemStack,
  Player,
  system,
  world,
  type Dimension,
  type Vector3,
} from "@minecraft/server";
import { BossController } from "../combat/BossController.js";
import { playBossIntroPan, resetPlayerCamera } from "../combat/CameraJuice.js";
import { formatCooldownSummary } from "../relics/RelicCooldowns.js";
import {
  getEffectiveMaxHp,
  getRelicById,
  rollRelicChoices,
} from "../relics/RelicRegistry.js";
import type { RelicDefinition } from "../relics/RelicTypes.js";
import { showExtractionChoiceForm, showRelicChoiceForm } from "../relics/RelicUI.js";
import {
  playSoundSafe,
  playWorldSoundSafe,
  spawnParticleRing,
  spawnParticleSafe,
} from "../utils/FeedbackUtils.js";
import { RunScheduler } from "../utils/Scheduler.js";
import {
  applyDownedEffects,
  autoReviveDownedPlayers,
  BLEEDOUT_DURATION_TICKS,
  canEnterDownedState,
  DOWNED_TRIGGER_HP,
  downPlayer,
  restorePlayerControls,
  tickDownedAndRevives,
} from "./DownedSystem.js";
import {
  buildRoom,
  cleanupArena,
  isInsideBounds,
  setBlockSafe,
  type ArenaLayout,
} from "./DungeonBuilder.js";
import {
  clearActiveArenaState,
  clearReturnState,
  saveActiveArenaState,
  saveReturnState,
  type PlayerRunState,
  type RunPhase,
} from "./PartyState.js";
import {
  RoomObjectiveController,
  type RoomObjectiveType,
} from "./RoomObjectives.js";

interface ActiveRun {
  id: number;
  phase: RunPhase;
  roomIndex: number;
  objectiveType: RoomObjectiveType;
  dimension: Dimension;
  anchorLocation: Vector3;
  layout: ArenaLayout;
  participants: Map<string, PlayerRunState>;
  pendingRelicPicks: Set<string>;
  pendingRelicChoices: Map<string, RelicDefinition[]>;
  extractionVotes: Map<string, boolean>;
  remainingEnemies: Set<string>;
  actionBarOverrides: Map<string, string>;
  shrineTimeoutId?: number;
  bossEntityId?: string;
}

const MAX_PARTY_SIZE = 4;
const PARTY_GATHER_RADIUS = 12;
const TOTAL_COMBAT_ROOMS = 3;
const RELIC_PEDESTAL_TIMEOUT_TICKS = 45 * 20;
const EXTRACTION_SHRINE_TIMEOUT_TICKS = 60 * 20;

const ROOM_ENEMY_TYPES: readonly string[][] = [
  ["rd:rift_stalker", "rd:rift_stalker", "minecraft:skeleton"],
  ["rd:rift_stalker", "rd:rift_sentinel", "minecraft:skeleton", "rd:rift_stalker"],
  ["rd:rift_sentinel", "rd:rift_stalker", "rd:rift_sentinel", "minecraft:skeleton"],
];

class RunManager {
  private activeRun: ActiveRun | null = null;
  private nextRunId = 1;
  private isApplyingRelicDamage = false;
  private readonly scheduler = new RunScheduler();
  private readonly objectives = new RoomObjectiveController();
  private readonly bossController = new BossController(this.scheduler);

  /** Returns true when a Rift run is currently active. */
  hasActiveRun(): boolean {
    return this.activeRun !== null;
  }

  /** Returns snapshot metadata for the Rift Codex UI. */
  getStatusSnapshot(playerId: string): {
    inRun: boolean;
    phase: RunPhase;
    roomIndex: number;
    shards: number;
    ownedRelics: string[];
    enemiesLeft: number;
    objectiveLabel: string;
    maxHpPenalty: number;
    downed: boolean;
    activeCooldowns: string;
  } {
    const run = this.activeRun;
    const state = run?.participants.get(playerId);
    if (!run || !state) {
      return {
        inRun: false,
        phase: "IDLE",
        roomIndex: 0,
        shards: 0,
        ownedRelics: [],
        enemiesLeft: 0,
        objectiveLabel: "Idle",
        maxHpPenalty: 0,
        downed: false,
        activeCooldowns: "",
      };
    }

    const objectiveTitle = this.objectives.getObjectiveTitle(run.objectiveType).title;
    return {
      inRun: true,
      phase: run.phase,
      roomIndex: run.roomIndex,
      shards: state.unextractedShards,
      ownedRelics: [...state.ownedRelics],
      enemiesLeft: run.remainingEnemies.size,
      objectiveLabel: run.roomIndex <= 3 ? objectiveTitle : "§5Boss: Void Warden",
      maxHpPenalty: state.maxHpPenalty,
      downed: state.downed,
      activeCooldowns: formatCooldownSummary(
        state.relicCooldowns,
        state.ownedRelics,
        system.currentTick
      ),
    };
  }

  /** Starts a new Rift run anchored above `anchorLocation`, gathering nearby party members. */
  startRun(initiator: Player, anchorLocation: Vector3): boolean {
    if (this.activeRun) {
      initiator.sendMessage("§c[Rift Delvers] A Rift run is already in progress!");
      return false;
    }

    const dimension = initiator.dimension;
    if (dimension.id !== "minecraft:overworld") {
      initiator.sendMessage(
        "§c[Rift Delvers]§r The Rift Anchor can only stabilize in the §aOverworld§r (open sky required)!"
      );
      return false;
    }
    const nearbyPlayers = dimension
      .getPlayers({
        location: anchorLocation,
        maxDistance: PARTY_GATHER_RADIUS,
      })
      .slice(0, MAX_PARTY_SIZE);

    const party = nearbyPlayers.some((p) => p.id === initiator.id)
      ? nearbyPlayers
      : [initiator, ...nearbyPlayers].slice(0, MAX_PARTY_SIZE);

    const runId = this.nextRunId++;
    const layout = buildRoom(dimension, anchorLocation, 1);
    saveActiveArenaState(dimension.id, layout.bounds);
    const participants = new Map<string, PlayerRunState>();
    const objectiveType = this.objectives.getObjectiveForRoom(1);

    this.objectives.clear(dimension);
    this.objectives.setActiveObjective(objectiveType);
    const roomTitle = this.objectives.getObjectiveTitle(objectiveType);

    for (const member of party) {
      const returnLoc = { ...member.location };
      const returnDimId = member.dimension.id;
      saveReturnState(member, returnLoc, returnDimId);
      participants.set(member.id, {
        playerId: member.id,
        returnLocation: returnLoc,
        returnDimensionId: returnDimId,
        ownedRelics: [],
        unextractedShards: 0,
        alive: true,
        downed: false,
        bleedoutTicks: 0,
        reviveProgressTicks: 0,
        pendingRespawnToDowned: false,
        maxHpPenalty: 0,
        hitCounter: 0,
        relicCooldowns: {},
      });

      member.teleport(layout.playerSpawn, { dimension });
      playSoundSafe(member, "block.end_portal.spawn", { volume: 0.7, pitch: 1.2 });
      member.onScreenDisplay.setTitle(roomTitle.title, {
        subtitle: roomTitle.subtitle,
        fadeInDuration: 10,
        stayDuration: 50,
        fadeOutDuration: 15,
      });
      member.sendMessage("§d[Rift Delvers]§r Entered §5Room 1/3§r! Clear all foes to earn a Relic.");
    }

    this.activeRun = {
      id: runId,
      phase: "ROOM_ACTIVE",
      roomIndex: 1,
      objectiveType,
      dimension,
      anchorLocation: { ...anchorLocation },
      layout,
      participants,
      pendingRelicPicks: new Set(),
      pendingRelicChoices: new Map(),
      extractionVotes: new Map(),
      remainingEnemies: new Set(),
      actionBarOverrides: new Map(),
    };

    this.spawnWave(this.activeRun);
    this.startLoops();
    return true;
  }

  /** Checks if a given player ID is currently part of the active Rift run. */
  isParticipant(playerId: string): boolean {
    return this.activeRun?.participants.has(playerId) ?? false;
  }

  /** Returns true when `location` falls inside the active Rift arena bounds. */
  isInsideActiveArena(location: Vector3): boolean {
    return this.activeRun !== null && isInsideBounds(location, this.activeRun.layout.bounds);
  }

  /** Dispatches Relic `onHit` hooks on primary player attacks against Rift mobs. */
  handlePlayerHitMob(
    player: Player,
    target: Entity,
    baseDamage: number,
    cause: EntityDamageCause
  ): void {
    if (this.isApplyingRelicDamage) return;
    const run = this.activeRun;
    if (!run || (run.phase !== "ROOM_ACTIVE" && run.phase !== "BOSS_ACTIVE")) return;

    const state = run.participants.get(player.id);
    if (!state || !state.alive || state.downed) return;
    if (!target.hasTag("rd_run_mob")) return;

    const isPrimaryCause =
      cause === EntityDamageCause.entityAttack ||
      cause === EntityDamageCause.projectile ||
      cause === EntityDamageCause.maceSmash;
    if (!isPrimaryCause) return;

    const isMelee =
      cause === EntityDamageCause.entityAttack || cause === EntityDamageCause.maceSmash;

    state.hitCounter += 1;
    const ownedSet = new Set(state.ownedRelics);
    const nowTick = system.currentTick;

    this.isApplyingRelicDamage = true;
    try {
      for (const relicId of state.ownedRelics) {
        if (!target.isValid) break;
        const targetHp = target.getComponent(EntityHealthComponent.componentId) as
          | EntityHealthComponent
          | undefined;
        if (targetHp && targetHp.currentValue <= 0) break;

        getRelicById(relicId)?.onHit?.({
          player,
          playerState: state,
          target,
          baseDamage,
          isMelee,
          ownedRelicIds: ownedSet,
          hitCounter: state.hitCounter,
          nowTick,
          getEffectiveMaxHp: () => getEffectiveMaxHp(player, state),
        });
      }
    } finally {
      this.isApplyingRelicDamage = false;
    }
  }

  /** Dispatches Relic `onDamaged` hooks and checks co-op near-death downed interception. */
  handlePlayerDamaged(player: Player, damageAmount: number): void {
    const run = this.activeRun;
    if (!run || run.phase === "COMPLETED") return;
    const state = run.participants.get(player.id);
    if (!state || !state.alive || state.downed) return;

    const ownedSet = new Set(state.ownedRelics);
    const nowTick = system.currentTick;
    for (const relicId of state.ownedRelics) {
      getRelicById(relicId)?.onDamaged?.({
        player,
        playerState: state,
        damageAmount,
        ownedRelicIds: ownedSet,
        hitCounter: state.hitCounter,
        nowTick,
        getEffectiveMaxHp: () => getEffectiveMaxHp(player, state),
      });
    }

    const health = player.getComponent(EntityHealthComponent.componentId) as
      | EntityHealthComponent
      | undefined;
    if (
      health &&
      health.currentValue > 0 &&
      health.currentValue <= DOWNED_TRIGGER_HP &&
      canEnterDownedState(run.participants, player.id)
    ) {
      downPlayer(player, state, this.getOnlineParticipants(run), (msg) =>
        this.broadcastToParty(run, msg)
      );
    }
  }

  /** Routes Boss damage to BossController for Phase 2 Weak-Point Crystal 70% DR. */
  handleBossEntityHurt(
    hurtEntity: Entity,
    damage: number,
    damagingEntity?: Entity
  ): void {
    const run = this.activeRun;
    if (!run || !this.bossController.isBossEntity(hurtEntity.id)) return;
    const attacker = damagingEntity instanceof Player ? damagingEntity : undefined;
    this.bossController.handleBossDamaged(hurtEntity, damage, attacker);
  }

  /** Routes entity deaths to wave/boss progression or downed/party wipe checks. */
  onEntityDie(deadEntity: Entity, killer?: Entity): void {
    const run = this.activeRun;
    if (!run || run.phase === "COMPLETED") return;

    if (deadEntity instanceof Player) {
      this.onPlayerDie(deadEntity);
      return;
    }

    if (this.bossController.isCrystalEntity(deadEntity.id)) {
      this.bossController.handleCrystalDestroyed(
        deadEntity.id,
        this.getOnlineParticipants(run),
        (msg) => this.broadcastToParty(run, msg)
      );
      if (killer instanceof Player) {
        this.dispatchOnKillRelics(run, killer, deadEntity);
      }
      return;
    }

    if (!run.remainingEnemies.has(deadEntity.id)) return;
    run.remainingEnemies.delete(deadEntity.id);

    if (killer instanceof Player) {
      this.dispatchOnKillRelics(run, killer, deadEntity);
    }

    if (run.remainingEnemies.size > 0) return;

    if (run.phase === "BOSS_ACTIVE" || run.phase === "BOSS_INTRO") {
      this.bossController.reset();
      this.completeRun(true);
      return;
    }

    if (run.phase === "ROOM_ACTIVE") {
      if (
        run.objectiveType === "CRYSTAL_DESTRUCTION" &&
        this.objectives.getAliveCrystalCount() > 0
      ) {
        this.broadcastToParty(
          run,
          `§5[Void Conduit]§r Defenders cleared — shatter the remaining §d${this.objectives.getAliveCrystalCount()} Void Crystal(s)§r!`
        );
        return;
      }
      this.handleRoomCleared(run);
    }
  }

  private dispatchOnKillRelics(run: ActiveRun, killer: Player, deadEntity: Entity): void {
    const killerState = run.participants.get(killer.id);
    if (!killerState || !killerState.alive || killerState.downed) return;
    const ownedSet = new Set(killerState.ownedRelics);
    const nowTick = system.currentTick;
    for (const relicId of killerState.ownedRelics) {
      getRelicById(relicId)?.onKill?.({
        player: killer,
        playerState: killerState,
        target: deadEntity,
        ownedRelicIds: ownedSet,
        hitCounter: killerState.hitCounter,
        nowTick,
        getEffectiveMaxHp: () => getEffectiveMaxHp(killer, killerState),
      });
    }
  }

  /** Places a player into downed respawn recovery in co-op, or wipes the party if last standing. */
  onPlayerDie(player: Player): void {
    const run = this.activeRun;
    if (!run || run.phase === "COMPLETED") return;
    const state = run.participants.get(player.id);
    if (!state || !state.alive) return;

    if (canEnterDownedState(run.participants, player.id)) {
      state.downed = true;
      state.pendingRespawnToDowned = true;
      state.bleedoutTicks = BLEEDOUT_DURATION_TICKS;
      state.reviveProgressTicks = 0;
      state.downedLocation = { ...player.location };
      this.broadcastToParty(
        run,
        `§c[DOWNED] §e${player.name}§c fell! Hold §eSneak§c nearby for 2.5s to revive (§f20s§c left)!`
      );
      return;
    }

    state.alive = false;
    state.downed = false;
    player.sendMessage("§c[Rift Delvers]§r You fell inside the Rift!");

    const anyStanding = Array.from(run.participants.values()).some(
      (p) => p.alive && !p.downed
    );
    if (!anyStanding) {
      this.completeRun(false);
    }
  }

  /** Restores a player who died into downed state back to their downed arena location on respawn. */
  handlePlayerRespawn(player: Player): void {
    const run = this.activeRun;
    if (!run) return;
    const state = run.participants.get(player.id);
    if (!state || !state.pendingRespawnToDowned || !state.downed) return;

    state.pendingRespawnToDowned = false;
    const targetLoc = state.downedLocation ?? run.layout.playerSpawn;
    try {
      player.teleport(targetLoc, { dimension: run.dimension });
    } catch {
      // Ignore if mid-transition
    }
    const health = player.getComponent(EntityHealthComponent.componentId) as
      | EntityHealthComponent
      | undefined;
    if (health) {
      health.setCurrentValue(2);
    }
    applyDownedEffects(player);
    player.onScreenDisplay.setTitle("§cDOWNED!", {
      subtitle: "§7Wait for a teammate to hold Sneak near you",
      fadeInDuration: 5,
      stayDuration: 45,
      fadeOutDuration: 10,
    });
  }

  /** Cleans up pending votes/picks or tears down the run if the last active player disconnects. */
  handlePlayerLeave(playerId: string): void {
    const run = this.activeRun;
    if (!run) return;
    const state = run.participants.get(playerId);
    if (!state) return;

    state.alive = false;
    state.downed = false;
    run.pendingRelicPicks.delete(playerId);
    run.extractionVotes.delete(playerId);
    run.actionBarOverrides.delete(playerId);

    const remainingOnlineLiving = this.getOnlineParticipants(run).filter((p) => {
      if (p.id === playerId) return false;
      const pState = run.participants.get(p.id);
      return pState?.alive ?? false;
    });

    if (remainingOnlineLiving.length === 0) {
      this.teardownRun(run);
      return;
    }

    if (run.phase === "RELIC_CHOICE" && run.pendingRelicPicks.size === 0) {
      this.clearShrineTimeout(run);
      setBlockSafe(run.dimension, run.layout.shrinePos, "minecraft:air");
      this.advanceToNextRoom(run);
    } else if (run.phase === "EXTRACTION_CHOICE") {
      this.tryResolveExtractionVotes(run);
    }
  }

  /** Checks whether a block inside the arena is protected from mining, flagging Void Crystals. */
  isProtectedArenaBlock(
    location: Vector3,
    blockTypeId: string
  ): { cancel: boolean; isVoidCrystal: boolean } {
    const run = this.activeRun;
    if (!run) return { cancel: false, isVoidCrystal: false };
    if (!isInsideBounds(location, run.layout.bounds)) {
      return { cancel: false, isVoidCrystal: false };
    }

    const isVoidCrystal =
      blockTypeId === "rd:void_crystal" &&
      run.phase === "ROOM_ACTIVE" &&
      run.objectiveType === "CRYSTAL_DESTRUCTION" &&
      this.objectives.isCrystalLocation(location);

    return { cancel: true, isVoidCrystal };
  }

  /** Handles melee/hit damage against Room 2 Void Crystals. */
  handleCrystalHit(player: Player, blockLoc: Vector3): void {
    const run = this.activeRun;
    if (!run || run.phase !== "ROOM_ACTIVE" || run.objectiveType !== "CRYSTAL_DESTRUCTION") {
      return;
    }
    const state = run.participants.get(player.id);
    if (!state || !state.alive || state.downed) return;

    this.objectives.handleCrystalHit(
      run.dimension,
      player,
      blockLoc,
      () => this.handleVoidCollapse(run),
      (msg) => this.broadcastToParty(run, msg)
    );
  }

  /** Handles mining completion against Room 2 Void Crystals. */
  handleCrystalMined(player: Player, blockLoc: Vector3): void {
    const run = this.activeRun;
    if (!run || run.phase !== "ROOM_ACTIVE" || run.objectiveType !== "CRYSTAL_DESTRUCTION") {
      return;
    }
    const state = run.participants.get(player.id);
    if (!state || !state.alive || state.downed) return;

    this.objectives.handleCrystalMined(
      run.dimension,
      player,
      blockLoc,
      () => this.handleVoidCollapse(run),
      (msg) => this.broadcastToParty(run, msg)
    );
  }

  /** Handles interaction with the in-arena Relic Pedestal. */
  handleRelicPedestalInteract(player: Player): void {
    const run = this.activeRun;
    if (!run || run.phase !== "RELIC_CHOICE") return;
    const state = run.participants.get(player.id);
    if (!state || !state.alive) return;

    if (!run.pendingRelicPicks.has(player.id)) {
      player.sendMessage("§a[Relic Pedestal]§r You already claimed your Relic. Waiting for party...");
      return;
    }

    const choices =
      run.pendingRelicChoices.get(player.id) ?? rollRelicChoices(state.ownedRelics, 3);
    run.pendingRelicChoices.set(player.id, choices);

    void showRelicChoiceForm(player, choices, (picked) => {
      if (this.activeRun?.id !== run.id || run.phase !== "RELIC_CHOICE") return;
      if (!run.pendingRelicPicks.has(player.id)) return;
      this.applyRelicPick(run, player, state, picked);
    });
  }

  /** Handles interaction with the in-arena Extraction Shrine. */
  handleExtractionShrineInteract(player: Player): void {
    const run = this.activeRun;
    if (!run || run.phase !== "EXTRACTION_CHOICE") return;
    const state = run.participants.get(player.id);
    if (!state || !state.alive) return;

    if (run.extractionVotes.has(player.id)) {
      const votedExtract = run.extractionVotes.get(player.id);
      player.sendMessage(
        `§6[Extraction Shrine]§r You voted to §${votedExtract ? "aExtract Safely" : "cChallenge Boss"}§r. Waiting for party...`
      );
      return;
    }

    const extractCount = Array.from(run.extractionVotes.values()).filter((v) => v).length;
    const bossCount = Array.from(run.extractionVotes.values()).filter((v) => !v).length;
    const voteSummary = `Current party votes: ${extractCount} Extract | ${bossCount} Challenge Boss`;

    void showExtractionChoiceForm(player, state.unextractedShards, voteSummary, (extractNow) => {
      if (this.activeRun?.id !== run.id || run.phase !== "EXTRACTION_CHOICE") return;
      if (run.extractionVotes.has(player.id)) return;

      run.extractionVotes.set(player.id, extractNow);
      this.broadcastToParty(
        run,
        `§6[Extraction Shrine]§r §e${player.name}§r voted to ${extractNow ? "§aExtract Safely" : "§cChallenge Void Warden"}§r.`
      );
      this.tryResolveExtractionVotes(run);
    });
  }

  /** Extracts the party safely with 100% of current unextracted shards. */
  extractParty(): void {
    const run = this.activeRun;
    if (!run || run.phase === "COMPLETED") return;
    run.phase = "COMPLETED";
    this.broadcastToParty(run, "§a[Rift Delvers]§r Extracted safely with all Rift Shards!");
    this.teardownRun(run, 1);
  }

  /** Completes the run after the Boss encounter (victory = 3x loot, defeat = 0x loot). */
  completeRun(victory: boolean): void {
    const run = this.activeRun;
    if (!run || run.phase === "COMPLETED") return;
    run.phase = "COMPLETED";

    if (victory) {
      this.broadcastToParty(
        run,
        "§6[Rift Delvers]§r §lVICTORY!§r The Void Warden fell — §e3x Rift Rewards§r claimed!"
      );
      for (const player of this.getOnlineParticipants(run)) {
        playSoundSafe(player, "random.toast", { volume: 0.9 });
      }
    } else {
      this.broadcastToParty(
        run,
        "§c[Rift Delvers]§r §lDEFEAT!§r All Delvers fell — unextracted Rift Shards were lost."
      );
    }

    this.teardownRun(run, victory ? 3 : 0);
  }

  /** Emergency abort (e.g., from the Rift Codex) that safely returns all players. */
  abortRun(reason: string): void {
    const run = this.activeRun;
    if (!run || run.phase === "COMPLETED") return;
    run.phase = "COMPLETED";
    this.broadcastToParty(run, `§e[Rift Delvers]§r Run aborted: ${reason}`);
    this.teardownRun(run, 0);
  }

  private handleVoidCollapse(run: ActiveRun): void {
    if (this.activeRun?.id !== run.id || run.phase !== "ROOM_ACTIVE") return;

    for (const mobId of Array.from(run.remainingEnemies)) {
      try {
        const mob = world.getEntity(mobId);
        if (mob && mob.isValid) {
          spawnParticleSafe(run.dimension, "minecraft:totem_particle", {
            x: mob.location.x,
            y: mob.location.y + 1,
            z: mob.location.z,
          });
          playWorldSoundSafe(run.dimension, "random.explode", mob.location, {
            volume: 0.4,
            pitch: 1.5,
          });
          mob.remove();
        }
      } catch {
        // Ignore already-despawned mobs
      }
    }
    run.remainingEnemies.clear();
    this.handleRoomCleared(run);
  }

  private spawnWave(run: ActiveRun): void {
    const template = ROOM_ENEMY_TYPES[(run.roomIndex - 1) % ROOM_ENEMY_TYPES.length];
    const partySize = Math.max(1, run.participants.size);
    const extraCount = partySize - 1;
    const totalCount = template.length + extraCount;

    for (let i = 0; i < totalCount; i++) {
      const entityType = template[i % template.length];
      const spawnPos = run.layout.enemySpawns[i % run.layout.enemySpawns.length];
      this.spawnRunMob(run, entityType, spawnPos);
    }
  }

  private spawnRunMob(run: ActiveRun, entityType: string, spawnPos: Vector3): void {
    const mob = run.dimension.spawnEntity(entityType, spawnPos);
    mob.addTag("rd_run_mob");
    mob.addTag(`rd_run_id_${run.id}`);
    mob.nameTag = "§5Rift Foe";
    run.remainingEnemies.add(mob.id);
  }

  private handleRoomCleared(run: ActiveRun): void {
    if (this.activeRun?.id !== run.id || run.phase !== "ROOM_ACTIVE") return;
    this.objectives.clear(run.dimension);
    autoReviveDownedPlayers(this.getOnlineParticipants(run), run.participants, (msg) =>
      this.broadcastToParty(run, msg)
    );

    const shardReward = 5 + run.roomIndex * 3;
    for (const state of run.participants.values()) {
      if (state.alive) {
        state.unextractedShards += shardReward;
      }
    }

    for (const player of this.getOnlineParticipants(run)) {
      playSoundSafe(player, "random.levelup", { volume: 0.8, pitch: 1.1 });
      spawnParticleSafe(player.dimension, "minecraft:totem_particle", player.location);
    }

    if (run.roomIndex < TOTAL_COMBAT_ROOMS) {
      this.spawnRelicPedestal(run);
    } else {
      this.spawnExtractionShrine(run);
    }
  }

  private spawnRelicPedestal(run: ActiveRun): void {
    this.clearShrineTimeout(run);
    run.phase = "RELIC_CHOICE";
    run.pendingRelicPicks.clear();
    run.pendingRelicChoices.clear();

    const living = this.getOnlineParticipants(run).filter(
      (p) => run.participants.get(p.id)?.alive
    );
    if (living.length === 0) {
      this.completeRun(false);
      return;
    }

    setBlockSafe(run.dimension, run.layout.shrinePos, "rd:relic_pedestal");
    const fxCenter: Vector3 = {
      x: run.layout.shrinePos.x + 0.5,
      y: run.layout.shrinePos.y + 1.1,
      z: run.layout.shrinePos.z + 0.5,
    };
    spawnParticleRing(run.dimension, "minecraft:endrod", fxCenter, 1.5, 12);
    playWorldSoundSafe(run.dimension, "beacon.activate", fxCenter, {
      volume: 0.9,
      pitch: 1.2,
    });

    for (const player of living) {
      const state = run.participants.get(player.id);
      if (!state) continue;
      const choices = rollRelicChoices(state.ownedRelics, 3);
      run.pendingRelicChoices.set(player.id, choices);
      run.pendingRelicPicks.add(player.id);

      player.onScreenDisplay.setTitle("§bRelic Pedestal Spawned", {
        subtitle: "§7Interact with the Pedestal at center",
        fadeInDuration: 5,
        stayDuration: 45,
        fadeOutDuration: 10,
      });
    }

    this.broadcastToParty(
      run,
      "§b[Relic Pedestal]§r Room cleared! Interact with the §bRelic Pedestal§r at the arena center."
    );

    run.shrineTimeoutId = this.scheduler.setTimeout(() => {
      if (this.activeRun?.id !== run.id || run.phase !== "RELIC_CHOICE") return;
      for (const pendingId of Array.from(run.pendingRelicPicks)) {
        const player = this.getOnlineParticipants(run).find((p) => p.id === pendingId);
        const state = run.participants.get(pendingId);
        const choices = run.pendingRelicChoices.get(pendingId);
        if (player && state && choices && choices.length > 0) {
          player.sendMessage("§e[Relic Pedestal]§r Selection timed out — auto-selected a Relic.");
          this.applyRelicPick(run, player, state, choices[0]);
        } else {
          run.pendingRelicPicks.delete(pendingId);
        }
      }
      if (run.pendingRelicPicks.size === 0 && this.activeRun?.id === run.id && run.phase === "RELIC_CHOICE") {
        setBlockSafe(run.dimension, run.layout.shrinePos, "minecraft:air");
        this.advanceToNextRoom(run);
      }
    }, RELIC_PEDESTAL_TIMEOUT_TICKS);
  }

  private applyRelicPick(
    run: ActiveRun,
    player: Player,
    state: PlayerRunState,
    picked: RelicDefinition
  ): void {
    state.ownedRelics.push(picked.id);
    picked.onAcquire?.(player, state);
    playSoundSafe(player, "random.orb", { pitch: 1.4, volume: 0.8 });
    player.sendMessage(
      `§d[Relic]§r Acquired ${picked.colorCode}${picked.name}§r: §7${picked.shortDesc}`
    );

    run.pendingRelicPicks.delete(player.id);
    if (run.pendingRelicPicks.size === 0) {
      this.clearShrineTimeout(run);
      setBlockSafe(run.dimension, run.layout.shrinePos, "minecraft:air");
      this.advanceToNextRoom(run);
    }
  }

  private advanceToNextRoom(run: ActiveRun): void {
    if (this.activeRun?.id !== run.id) return;
    run.roomIndex += 1;
    run.phase = "ROOM_ACTIVE";
    run.objectiveType = this.objectives.getObjectiveForRoom(run.roomIndex);

    this.objectives.clear(run.dimension);
    this.objectives.setActiveObjective(run.objectiveType);
    cleanupArena(run.dimension, run.layout.bounds);
    run.layout = buildRoom(run.dimension, run.anchorLocation, run.roomIndex);
    saveActiveArenaState(run.dimension.id, run.layout.bounds);

    if (run.objectiveType === "CRYSTAL_DESTRUCTION") {
      this.objectives.setupCrystals(run.dimension, run.layout);
    }

    const roomTitle = this.objectives.getObjectiveTitle(run.objectiveType);
    for (const player of this.getOnlineParticipants(run)) {
      const state = run.participants.get(player.id);
      if (state?.alive) {
        player.teleport(run.layout.playerSpawn, { dimension: run.dimension });
        player.onScreenDisplay.setTitle(roomTitle.title, {
          subtitle: roomTitle.subtitle,
          fadeInDuration: 10,
          stayDuration: 50,
          fadeOutDuration: 15,
        });
        player.sendMessage(
          `§d[Rift Delvers]§r Entered §5Room ${run.roomIndex}/${TOTAL_COMBAT_ROOMS}§r — ${roomTitle.subtitle}§r`
        );
      }
    }

    this.spawnWave(run);
  }

  private spawnExtractionShrine(run: ActiveRun): void {
    this.clearShrineTimeout(run);
    run.phase = "EXTRACTION_CHOICE";
    run.extractionVotes.clear();

    const living = this.getOnlineParticipants(run).filter(
      (p) => run.participants.get(p.id)?.alive
    );
    if (living.length === 0) {
      this.completeRun(false);
      return;
    }

    setBlockSafe(run.dimension, run.layout.shrinePos, "rd:extraction_shrine");
    const fxCenter: Vector3 = {
      x: run.layout.shrinePos.x + 0.5,
      y: run.layout.shrinePos.y + 1.1,
      z: run.layout.shrinePos.z + 0.5,
    };
    spawnParticleRing(run.dimension, "minecraft:totem_particle", fxCenter, 1.8, 14);
    playWorldSoundSafe(run.dimension, "beacon.power", fxCenter, {
      volume: 1.0,
      pitch: 1.0,
    });

    for (const player of living) {
      player.onScreenDisplay.setTitle("§6Extraction Shrine Spawned", {
        subtitle: "§7Extract Safely or Challenge the Void Warden",
        fadeInDuration: 5,
        stayDuration: 55,
        fadeOutDuration: 10,
      });
    }

    this.broadcastToParty(
      run,
      "§6[Extraction Shrine]§r Room 3 cleared! Interact with the §6Extraction Shrine§r at center to vote."
    );

    run.shrineTimeoutId = this.scheduler.setTimeout(() => {
      if (this.activeRun?.id !== run.id || run.phase !== "EXTRACTION_CHOICE") return;
      for (const player of this.getOnlineParticipants(run)) {
        const state = run.participants.get(player.id);
        if (state?.alive && !run.extractionVotes.has(player.id)) {
          run.extractionVotes.set(player.id, true);
        }
      }
      this.broadcastToParty(
        run,
        "§e[Extraction Shrine]§r Vote timer expired — unvoted players defaulted to Extract."
      );
      this.tryResolveExtractionVotes(run);
    }, EXTRACTION_SHRINE_TIMEOUT_TICKS);
  }

  private tryResolveExtractionVotes(run: ActiveRun): void {
    const living = this.getOnlineParticipants(run).filter(
      (p) => run.participants.get(p.id)?.alive
    );
    if (living.length === 0) {
      this.completeRun(false);
      return;
    }

    const allVoted = living.every((p) => run.extractionVotes.has(p.id));
    if (!allVoted) return;

    this.clearShrineTimeout(run);
    setBlockSafe(run.dimension, run.layout.shrinePos, "minecraft:air");

    const bossVotes = Array.from(run.extractionVotes.values()).filter((v) => !v).length;
    if (bossVotes > living.length / 2) {
      this.startBossEncounter(run);
    } else {
      this.extractParty();
    }
  }

  /** Builds Room 4, spawns the Void Warden Boss, plays the 2.2s camera pan, and starts Boss combat. */
  private startBossEncounter(run: ActiveRun): void {
    run.phase = "BOSS_INTRO";
    run.roomIndex = 4;
    this.objectives.clear(run.dimension);

    cleanupArena(run.dimension, run.layout.bounds);
    run.layout = buildRoom(run.dimension, run.anchorLocation, 4);
    saveActiveArenaState(run.dimension.id, run.layout.bounds);

    const living: Player[] = [];
    for (const player of this.getOnlineParticipants(run)) {
      const state = run.participants.get(player.id);
      if (state?.alive) {
        player.teleport(run.layout.playerSpawn, { dimension: run.dimension });
        living.push(player);
      }
    }

    const boss = this.bossController.spawnBoss(
      run.dimension,
      run.layout,
      run.id,
      run.participants.size
    );
    run.bossEntityId = boss.id;
    run.remainingEnemies.add(boss.id);

    playBossIntroPan(
      living,
      run.layout.bossSpawn,
      run.layout.playerSpawn,
      this.scheduler,
      () => {
        if (this.activeRun?.id !== run.id || run.phase !== "BOSS_INTRO") return;
        run.phase = "BOSS_ACTIVE";
        this.bossController.activateCombat();
        this.broadcastToParty(
          run,
          "§5[BOSS]§r §lVoid Warden§r awakens! Dodge telegraphed AoEs — defeat it for §e3x Rewards§r!"
        );
      }
    );
  }

  private grantPartyLoot(run: ActiveRun, multiplier: number): void {
    for (const player of this.getOnlineParticipants(run)) {
      const state = run.participants.get(player.id);
      if (!state) continue;

      const totalShards = state.unextractedShards * multiplier;
      if (totalShards <= 0) continue;

      const inv = player.getComponent(EntityInventoryComponent.componentId) as
        | EntityInventoryComponent
        | undefined;
      const container = inv?.container;
      if (!container) continue;

      const diamonds = Math.max(1, Math.floor(totalShards / 6));
      const amethysts = Math.max(2, Math.floor(totalShards / 2));
      const emeralds = Math.max(1, Math.floor(totalShards / 4));

      const stacks = [
        new ItemStack("minecraft:diamond", Math.min(64, diamonds)),
        new ItemStack("minecraft:amethyst_shard", Math.min(64, amethysts)),
        new ItemStack("minecraft:emerald", Math.min(64, emeralds)),
      ];

      let hadOverflow = false;
      for (const stack of stacks) {
        const leftover = container.addItem(stack);
        if (leftover) {
          hadOverflow = true;
          try {
            const returnDim = world.getDimension(state.returnDimensionId);
            returnDim.spawnItem(leftover, state.returnLocation);
          } catch {
            // Ignore if return dimension cannot spawn item
          }
        }
      }

      if (hadOverflow) {
        player.sendMessage(
          "§e[Loot]§r Inventory full — overflow rewards dropped at your return point!"
        );
      }
    }
  }

  private clearShrineTimeout(run: ActiveRun): void {
    if (run.shrineTimeoutId !== undefined) {
      this.scheduler.clear(run.shrineTimeoutId);
      run.shrineTimeoutId = undefined;
    }
  }

  private teardownRun(run: ActiveRun, lootMultiplier = 0): void {
    this.clearShrineTimeout(run);
    this.bossController.reset();
    this.scheduler.clearAll();
    this.objectives.clear(run.dimension);

    for (const player of this.getOnlineParticipants(run)) {
      resetPlayerCamera(player);
      restorePlayerControls(player);
      const state = run.participants.get(player.id);
      if (state) {
        try {
          const returnDim = world.getDimension(state.returnDimensionId);
          player.teleport(state.returnLocation, { dimension: returnDim });
        } catch {
          // Ignore teleport failure if player is mid-respawn
        }
        clearReturnState(player);
      }
      player.onScreenDisplay.setActionBar("");
    }

    if (lootMultiplier > 0) {
      this.grantPartyLoot(run, lootMultiplier);
    }

    clearActiveArenaState();
    cleanupArena(run.dimension, run.layout.bounds);
    this.activeRun = null;
  }

  private startLoops(): void {
    // 5-tick co-op downed & sneak-revive loop
    this.scheduler.setInterval(() => {
      const run = this.activeRun;
      if (!run) return;
      const anyDowned = Array.from(run.participants.values()).some(
        (p) => p.alive && p.downed
      );
      if (!anyDowned) {
        run.actionBarOverrides.clear();
        return;
      }

      run.actionBarOverrides = tickDownedAndRevives(
        this.getOnlineParticipants(run),
        run.participants,
        5,
        (msg) => this.broadcastToParty(run, msg),
        () => this.completeRun(false)
      );
    }, 5);

    // 10-tick unified objective, HP cap, shrine beacon & ActionBar HUD loop
    this.scheduler.setInterval(() => {
      const run = this.activeRun;
      if (!run) return;

      const online = this.getOnlineParticipants(run);
      const standing = online.filter((p) => {
        const s = run.participants.get(p.id);
        return s !== undefined && s.alive && !s.downed;
      });

      // Enforce Blood Pact non-destructive max HP cap
      for (const player of online) {
        const state = run.participants.get(player.id);
        if (!state || !state.alive || state.maxHpPenalty <= 0) continue;
        const health = player.getComponent(EntityHealthComponent.componentId) as
          | EntityHealthComponent
          | undefined;
        const cap = getEffectiveMaxHp(player, state);
        if (health && health.currentValue > cap) {
          health.setCurrentValue(cap);
        }
      }

      if (run.phase === "ROOM_ACTIVE") {
        if (run.objectiveType === "CRYSTAL_DESTRUCTION") {
          this.objectives.tickCrystals(
            run.dimension,
            run.layout,
            run.remainingEnemies.size,
            () => {
              const spawnPos =
                run.layout.enemySpawns[
                  Math.floor(Math.random() * run.layout.enemySpawns.length)
                ];
              const defenderType = Math.random() < 0.5 ? "rd:rift_stalker" : "minecraft:skeleton";
              this.spawnRunMob(run, defenderType, spawnPos);
            },
            10
          );
        } else if (run.objectiveType === "HAZARD_GAUNTLET") {
          this.objectives.tickHazards(
            run.dimension,
            run.layout,
            standing,
            run.participants.size,
            10
          );
        }
      } else if (run.phase === "BOSS_ACTIVE") {
        this.bossController.tick(
          () =>
            this.getOnlineParticipants(run).filter((p) => {
              const s = run.participants.get(p.id);
              return s !== undefined && s.alive && !s.downed;
            }),
          () => this.getOnlineParticipants(run),
          (msg) => this.broadcastToParty(run, msg),
          10
        );
      } else if (run.phase === "RELIC_CHOICE" || run.phase === "EXTRACTION_CHOICE") {
        const particleId =
          run.phase === "RELIC_CHOICE"
            ? "minecraft:endrod"
            : "minecraft:totem_particle";
        spawnParticleSafe(run.dimension, particleId, {
          x: run.layout.shrinePos.x + 0.5,
          y: run.layout.shrinePos.y + 1.35,
          z: run.layout.shrinePos.z + 0.5,
        });
      }

      const nowTick = system.currentTick;
      for (const player of online) {
        const state = run.participants.get(player.id);
        if (!state) continue;

        const override = run.actionBarOverrides.get(player.id);
        if (override) {
          player.onScreenDisplay.setActionBar(override);
          continue;
        }

        if (!state.alive) {
          player.onScreenDisplay.setActionBar("§7[Eliminated] Observing party...");
          continue;
        }

        if (run.phase === "RELIC_CHOICE") {
          const picked = !run.pendingRelicPicks.has(player.id);
          player.onScreenDisplay.setActionBar(
            picked
              ? "§aRelic chosen §7| Waiting for teammates at §bPedestal"
              : "§bInteract with the Relic Pedestal at center!"
          );
          continue;
        }

        if (run.phase === "EXTRACTION_CHOICE") {
          const voted = run.extractionVotes.has(player.id);
          player.onScreenDisplay.setActionBar(
            voted
              ? `§aVote locked §7| §bShards: ${state.unextractedShards} §7| Waiting for party`
              : `§6Interact with the Extraction Shrine at center! §7(§b${state.unextractedShards} Shards§7)`
          );
          continue;
        }

        const roomLabel = run.roomIndex <= 3 ? `Room ${run.roomIndex}/3` : "Boss";
        const objLabel =
          run.roomIndex <= 3
            ? this.objectives.getHudLabel(run.remainingEnemies.size)
            : this.bossController.getBossHudLine();
        const cdLabel = formatCooldownSummary(
          state.relicCooldowns,
          state.ownedRelics,
          nowTick
        );
        const cdSuffix = cdLabel ? ` §7| ${cdLabel}` : "";
        player.onScreenDisplay.setActionBar(
          `§d${roomLabel} §7| ${objLabel} §7| §bShards: ${state.unextractedShards} §7| §eRelics: ${state.ownedRelics.length}${cdSuffix}`
        );
      }
    }, 10);
  }

  private getOnlineParticipants(run: ActiveRun): Player[] {
    const allPlayers = world.getAllPlayers();
    return allPlayers.filter((p) => run.participants.has(p.id));
  }

  private broadcastToParty(run: ActiveRun, message: string): void {
    for (const player of this.getOnlineParticipants(run)) {
      player.sendMessage(message);
    }
  }
}

export const runManager = new RunManager();

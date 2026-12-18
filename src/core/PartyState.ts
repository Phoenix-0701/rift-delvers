import { InputPermissionCategory, world, type Player, type Vector3 } from "@minecraft/server";
import { cleanupArena, type ArenaBounds } from "./DungeonBuilder.js";

export type RunPhase =
  | "IDLE"
  | "ROOM_ACTIVE"
  | "RELIC_CHOICE"
  | "EXTRACTION_CHOICE"
  | "BOSS_INTRO"
  | "BOSS_ACTIVE"
  | "COMPLETED";

export interface PlayerRunState {
  playerId: string;
  returnLocation: Vector3;
  returnDimensionId: string;
  ownedRelics: string[];
  unextractedShards: number;
  alive: boolean;
  downed: boolean;
  bleedoutTicks: number;
  reviveProgressTicks: number;
  downedLocation?: Vector3;
  pendingRespawnToDowned: boolean;
  maxHpPenalty: number;
  hitCounter: number;
  relicCooldowns: Record<string, number>;
}

export const DP_IN_RIFT = "rd:in_rift";
export const DP_RETURN_POS = "rd:return_pos";
export const DP_ONBOARDED = "rd:onboarded";
export const DP_WORLD_ACTIVE_ARENA = "rd:active_arena";

interface StoredReturnPos {
  x: number;
  y: number;
  z: number;
  dimensionId: string;
}

interface StoredArenaBounds {
  dimensionId: string;
  min: Vector3;
  max: Vector3;
}

/** Persists active arena bounds on world DynamicProperties so `/reload` or restarts can clean up. */
export function saveActiveArenaState(dimensionId: string, bounds: ArenaBounds): void {
  const payload: StoredArenaBounds = {
    dimensionId,
    min: bounds.min,
    max: bounds.max,
  };
  world.setDynamicProperty(DP_WORLD_ACTIVE_ARENA, JSON.stringify(payload));
}

/** Clears active arena world DynamicProperty once the arena has been cleaned up. */
export function clearActiveArenaState(): void {
  world.setDynamicProperty(DP_WORLD_ACTIVE_ARENA, undefined);
}

/** Rescues any online stranded players and removes orphaned sky arenas after `/reload` or restart. */
export function recoverInterruptedWorldRun(): void {
  for (const player of world.getAllPlayers()) {
    recoverStrandedPlayer(player, false);
  }

  const raw = world.getDynamicProperty(DP_WORLD_ACTIVE_ARENA);
  if (typeof raw !== "string") return;
  clearActiveArenaState();

  try {
    const data = JSON.parse(raw) as StoredArenaBounds;
    const dim = world.getDimension(data.dimensionId);
    cleanupArena(dim, { min: data.min, max: data.max });
  } catch {
    // Ignore if dimension is unavailable or bounds payload was malformed
  }
}

/** Persists a player's Overworld return position in DynamicProperties for crash/disconnect safety. */
export function saveReturnState(player: Player, location: Vector3, dimensionId: string): void {
  const payload: StoredReturnPos = {
    x: location.x,
    y: location.y,
    z: location.z,
    dimensionId,
  };
  player.setDynamicProperty(DP_IN_RIFT, true);
  player.setDynamicProperty(DP_RETURN_POS, JSON.stringify(payload));
}

/** Clears Rift crash-recovery properties once a player has safely exited the dungeon. */
export function clearReturnState(player: Player): void {
  player.setDynamicProperty(DP_IN_RIFT, false);
  player.setDynamicProperty(DP_RETURN_POS, undefined);
}

/**
 * Checks if a joining player disconnected inside an old Rift run and returns them
 * to their saved Overworld coordinates.
 */
export function recoverStrandedPlayer(player: Player, isActiveParticipant: boolean): boolean {
  if (isActiveParticipant) return false;
  const inRift = player.getDynamicProperty(DP_IN_RIFT);
  if (inRift !== true) return false;

  const raw = player.getDynamicProperty(DP_RETURN_POS);
  clearReturnState(player);

  // Ensure a crash while downed or mid-boss-intro never leaves a player immobilized or in free-cam
  try {
    player.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, true);
  } catch {
    // Ignore permission errors if player is not yet fully spawned
  }
  try {
    if (player.camera.isValid) {
      player.camera.clear();
      player.camera.stopShaking();
    }
  } catch {
    // Ignore camera errors if player is not yet fully spawned
  }
  for (const effectId of ["resistance", "weakness", "slowness", "invisibility"]) {
    try {
      player.removeEffect(effectId);
    } catch {
      // Ignore if effect is not present
    }
  }

  if (typeof raw !== "string") return false;

  try {
    const pos = JSON.parse(raw) as StoredReturnPos;
    const targetDim = world.getDimension(pos.dimensionId);
    player.teleport({ x: pos.x, y: pos.y, z: pos.z }, { dimension: targetDim });
    player.sendMessage("§d[Rift Delvers]§r Returned you safely from an interrupted Rift run.");
    return true;
  } catch {
    return false;
  }
}

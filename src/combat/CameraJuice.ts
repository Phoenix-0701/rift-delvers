import {
  CameraShakeType,
  EasingType,
  InputPermissionCategory,
  type Player,
  type Vector3,
} from "@minecraft/server";
import { playSoundSafe } from "../utils/FeedbackUtils.js";
import { clamp } from "../utils/MathUtils.js";
import type { RunScheduler } from "../utils/Scheduler.js";

/** Restores a player's normal camera perspective, stops shake, and unlocks movement. */
export function resetPlayerCamera(player: Player): void {
  try {
    if (player.camera.isValid) {
      player.camera.clear();
      player.camera.stopShaking();
    }
  } catch {
    // Ignore camera reset failures during disconnect/respawn
  }
  try {
    player.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, true);
  } catch {
    // Ignore permission errors on disconnect
  }
}

/** Applies bounded camera shake to all provided players. */
export function shakePlayers(
  players: Player[],
  intensity: number,
  duration: number,
  type: CameraShakeType = CameraShakeType.Positional
): void {
  const safeIntensity = clamp(intensity, 0.05, 4.0);
  const safeDuration = Math.max(0.05, duration);
  for (const player of players) {
    try {
      if (player.camera.isValid) {
        player.camera.addShake({
          intensity: safeIntensity,
          duration: safeDuration,
          type,
        });
      }
    } catch {
      // Ignore invalid camera state
    }
  }
}

/** Subtle impact shake for crystal shatters or heavy strikes. */
export function shakeImpactLight(players: Player[]): void {
  shakePlayers(players, 0.25, 0.2, CameraShakeType.Positional);
}

/** Heavy impact shake for Boss Void Slam / Nova impacts. */
export function shakeBossSlam(players: Player[]): void {
  shakePlayers(players, 0.65, 0.35, CameraShakeType.Positional);
  shakePlayers(players, 0.25, 0.25, CameraShakeType.Rotational);
}

/** Dramatic screen shake + dark-violet flash for Boss Phase 2 transition. */
export function shakeBossPhase2(players: Player[]): void {
  shakePlayers(players, 1.0, 0.55, CameraShakeType.Positional);
  shakePlayers(players, 0.45, 0.45, CameraShakeType.Rotational);
  for (const player of players) {
    try {
      if (player.camera.isValid) {
        player.camera.fade({
          fadeColor: { red: 0.25, green: 0.02, blue: 0.38 },
          fadeTime: { fadeInTime: 0.12, holdTime: 0.1, fadeOutTime: 0.3 },
        });
      }
    } catch {
      // Ignore fade failure if camera is invalid
    }
  }
}

/**
 * Plays a 2.2-second cinematic Boss intro camera pan facing the Void Warden
 * while locking movement, then restores normal camera control and calls `onComplete`.
 */
export function playBossIntroPan(
  players: Player[],
  bossSpawn: Vector3,
  playerSpawn: Vector3,
  scheduler: RunScheduler,
  onComplete: () => void
): number {
  const bossEye: Vector3 = {
    x: bossSpawn.x,
    y: bossSpawn.y + 2.0,
    z: bossSpawn.z,
  };
  const startCamPos: Vector3 = {
    x: playerSpawn.x - 2.5,
    y: playerSpawn.y + 4.2,
    z: playerSpawn.z - 1.5,
  };
  const endCamPos: Vector3 = {
    x: bossSpawn.x + 2.5,
    y: bossSpawn.y + 2.6,
    z: bossSpawn.z + 5.5,
  };

  for (const player of players) {
    try {
      player.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, false);
    } catch {
      // Ignore if mid-transition
    }
    try {
      if (player.camera.isValid) {
        player.camera.setCamera("minecraft:free", {
          location: startCamPos,
          facingLocation: bossEye,
        });
      }
    } catch {
      // Ignore if camera preset is unavailable
    }
    playSoundSafe(player, "mob.wither.spawn", { volume: 0.85, pitch: 0.95 });
    player.onScreenDisplay.setTitle("§5§lTHE VOID WARDEN", {
      subtitle: "§7Sovereign of the Rift",
      fadeInDuration: 8,
      stayDuration: 32,
      fadeOutDuration: 10,
    });
  }

  scheduler.setTimeout(() => {
    for (const player of players) {
      try {
        if (player.camera.isValid) {
          player.camera.setCamera("minecraft:free", {
            location: endCamPos,
            facingLocation: bossEye,
            easeOptions: {
              easeTime: 1.7,
              easeType: EasingType.InOutSine,
            },
          });
        }
      } catch {
        // Ignore if camera is invalid
      }
    }
  }, 2);

  return scheduler.setTimeout(() => {
    for (const player of players) {
      resetPlayerCamera(player);
    }
    onComplete();
  }, 44);
}

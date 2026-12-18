import type {
  Dimension,
  Player,
  PlayerSoundOptions,
  Vector3,
  WorldSoundOptions,
} from "@minecraft/server";
import { circlePoints } from "./MathUtils.js";

/** Spawns a particle effect safely, ignoring unloaded chunk or invalid dimension errors. */
export function spawnParticleSafe(
  dimension: Dimension,
  particleId: string,
  location: Vector3
): void {
  try {
    dimension.spawnParticle(particleId, location);
  } catch {
    // Ignore particle spawn failures if chunk is unloaded or particle ID is unavailable
  }
}

/** Spawns a horizontal ring of particles around `center`. */
export function spawnParticleRing(
  dimension: Dimension,
  particleId: string,
  center: Vector3,
  radius: number,
  count: number
): void {
  for (const pt of circlePoints(center, radius, count)) {
    spawnParticleSafe(dimension, particleId, pt);
  }
}

/** Spawns particles linearly along a line between `from` and `to`. */
export function spawnParticleLine(
  dimension: Dimension,
  particleId: string,
  from: Vector3,
  to: Vector3,
  steps: number,
  yOffset = 1
): void {
  const count = Math.max(2, steps);
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    spawnParticleSafe(dimension, particleId, {
      x: from.x + (to.x - from.x) * t,
      y: from.y + (to.y - from.y) * t + yOffset,
      z: from.z + (to.z - from.z) * t,
    });
  }
}

/** Plays a sound directly to a player without throwing on disconnect/unload. */
export function playSoundSafe(
  player: Player,
  soundId: string,
  options?: PlayerSoundOptions
): void {
  try {
    player.playSound(soundId, options);
  } catch {
    // Ignore sound failures if player disconnected mid-tick
  }
}

/** Plays a positional sound in the world without throwing on unloaded chunks. */
export function playWorldSoundSafe(
  dimension: Dimension,
  soundId: string,
  location: Vector3,
  options?: WorldSoundOptions
): void {
  try {
    dimension.playSound(soundId, location, options);
  } catch {
    // Ignore world sound failures
  }
}

import type { Dimension, Player, Vector3 } from "@minecraft/server";
import {
  playWorldSoundSafe,
  spawnParticleLine,
  spawnParticleRing,
  spawnParticleSafe,
} from "../utils/FeedbackUtils.js";
import type { RunScheduler } from "../utils/Scheduler.js";

export interface CircleTelegraphOptions {
  dimension: Dimension;
  center: Vector3;
  radius: number;
  durationTicks: number;
  particleId?: string;
  warningSound?: string;
  onImpact: () => void;
}

export interface RingTelegraphOptions {
  dimension: Dimension;
  center: Vector3;
  innerRadius: number;
  outerRadius: number;
  durationTicks: number;
  particleId?: string;
  warningSound?: string;
  onImpact: () => void;
}

export interface LineTelegraphOptions {
  dimension: Dimension;
  start: Vector3;
  end: Vector3;
  halfWidth: number;
  durationTicks: number;
  particleId?: string;
  warningSound?: string;
  onImpact: () => void;
}

const PULSE_INTERVAL_TICKS = 5;

/** Manages timed particle ground telegraphs scoped to a RunScheduler. */
export class TelegraphSystem {
  private readonly activeTaskIds = new Set<number>();

  constructor(private readonly scheduler: RunScheduler) {}

  /** Renders a pulsing circular danger zone before triggering `onImpact`. */
  spawnCircle(opts: CircleTelegraphOptions): void {
    const particleId = opts.particleId ?? "minecraft:dragon_breath_trail";
    const fxCenter: Vector3 = {
      x: opts.center.x,
      y: opts.center.y + 0.15,
      z: opts.center.z,
    };

    const draw = (): void => {
      spawnParticleRing(
        opts.dimension,
        particleId,
        fxCenter,
        opts.radius,
        Math.max(10, Math.round(opts.radius * 4))
      );
      spawnParticleSafe(opts.dimension, "minecraft:basic_flame_particle", fxCenter);
    };

    draw();
    playWorldSoundSafe(opts.dimension, opts.warningSound ?? "note.bass", fxCenter, {
      volume: 0.9,
      pitch: 0.75,
    });

    this.schedulePulseAndImpact(draw, opts.durationTicks, opts.onImpact);
  }

  /** Renders concentric inner/outer rings for donut AoE attacks before triggering `onImpact`. */
  spawnRing(opts: RingTelegraphOptions): void {
    const particleId = opts.particleId ?? "minecraft:dragon_breath_trail";
    const fxCenter: Vector3 = {
      x: opts.center.x,
      y: opts.center.y + 0.15,
      z: opts.center.z,
    };

    const draw = (): void => {
      spawnParticleRing(
        opts.dimension,
        particleId,
        fxCenter,
        opts.innerRadius,
        Math.max(10, Math.round(opts.innerRadius * 3))
      );
      spawnParticleRing(
        opts.dimension,
        particleId,
        fxCenter,
        opts.outerRadius,
        Math.max(16, Math.round(opts.outerRadius * 3))
      );
    };

    draw();
    playWorldSoundSafe(opts.dimension, opts.warningSound ?? "note.bass", fxCenter, {
      volume: 1.0,
      pitch: 0.65,
    });

    this.schedulePulseAndImpact(draw, opts.durationTicks, opts.onImpact);
  }

  /** Renders a telegraphed corridor/charge lane before triggering `onImpact`. */
  spawnLine(opts: LineTelegraphOptions): void {
    const particleId = opts.particleId ?? "minecraft:dragon_breath_trail";
    const dx = opts.end.x - opts.start.x;
    const dz = opts.end.z - opts.start.z;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    const perpX = (-dz / len) * opts.halfWidth;
    const perpZ = (dx / len) * opts.halfWidth;
    const steps = Math.max(6, Math.round(len * 1.4));

    const leftStart: Vector3 = {
      x: opts.start.x + perpX,
      y: opts.start.y,
      z: opts.start.z + perpZ,
    };
    const leftEnd: Vector3 = {
      x: opts.end.x + perpX,
      y: opts.end.y,
      z: opts.end.z + perpZ,
    };
    const rightStart: Vector3 = {
      x: opts.start.x - perpX,
      y: opts.start.y,
      z: opts.start.z - perpZ,
    };
    const rightEnd: Vector3 = {
      x: opts.end.x - perpX,
      y: opts.end.y,
      z: opts.end.z - perpZ,
    };

    const draw = (): void => {
      spawnParticleLine(opts.dimension, particleId, opts.start, opts.end, steps, 0.2);
      spawnParticleLine(opts.dimension, particleId, leftStart, leftEnd, steps, 0.2);
      spawnParticleLine(opts.dimension, particleId, rightStart, rightEnd, steps, 0.2);
    };

    draw();
    playWorldSoundSafe(opts.dimension, opts.warningSound ?? "note.pling", opts.start, {
      volume: 0.9,
      pitch: 0.85,
    });

    this.schedulePulseAndImpact(draw, opts.durationTicks, opts.onImpact);
  }

  private schedulePulseAndImpact(
    draw: () => void,
    durationTicks: number,
    onImpact: () => void
  ): void {
    const intervalId = this.scheduler.setInterval(draw, PULSE_INTERVAL_TICKS);
    this.activeTaskIds.add(intervalId);

    const timeoutId = this.scheduler.setTimeout(() => {
      this.activeTaskIds.delete(timeoutId);
      if (this.activeTaskIds.delete(intervalId)) {
        this.scheduler.clear(intervalId);
      }
      onImpact();
    }, durationTicks);
    this.activeTaskIds.add(timeoutId);
  }

  /** Cancels all pending telegraphs safely without clearing external RunScheduler tasks. */
  clearAll(): void {
    for (const id of this.activeTaskIds) {
      this.scheduler.clear(id);
    }
    this.activeTaskIds.clear();
  }
}

/** Returns standing players inside a horizontal circle on XZ with Y tolerance. */
export function getPlayersInCircle(
  players: Player[],
  center: Vector3,
  radius: number
): Player[] {
  return players.filter((p) => {
    const distXZ = Math.hypot(p.location.x - center.x, p.location.z - center.z);
    return distXZ <= radius && Math.abs(p.location.y - center.y) <= 2.5;
  });
}

/** Returns standing players inside a horizontal ring (`innerRadius..outerRadius`) on XZ. */
export function getPlayersInRing(
  players: Player[],
  center: Vector3,
  innerRadius: number,
  outerRadius: number
): Player[] {
  return players.filter((p) => {
    const distXZ = Math.hypot(p.location.x - center.x, p.location.z - center.z);
    return (
      distXZ >= innerRadius &&
      distXZ <= outerRadius &&
      Math.abs(p.location.y - center.y) <= 2.5
    );
  });
}

/** Returns standing players inside a rectangular corridor from `start` to `end`. */
export function getPlayersInLine(
  players: Player[],
  start: Vector3,
  end: Vector3,
  halfWidth: number
): Player[] {
  const vx = end.x - start.x;
  const vz = end.z - start.z;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 0.0001) return getPlayersInCircle(players, start, halfWidth);

  return players.filter((p) => {
    if (Math.abs(p.location.y - start.y) > 2.5) return false;
    const wx = p.location.x - start.x;
    const wz = p.location.z - start.z;
    const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq));
    const projX = start.x + t * vx;
    const projZ = start.z + t * vz;
    return Math.hypot(p.location.x - projX, p.location.z - projZ) <= halfWidth;
  });
}

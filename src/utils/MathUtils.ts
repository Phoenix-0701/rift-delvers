import type { Vector3 } from "@minecraft/server";

/** Returns the component-wise sum of two 3D vectors. */
export function addVec(a: Vector3, b: Vector3): Vector3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

/** Floors each component of a 3D vector to block coordinates. */
export function floorVec(v: Vector3): Vector3 {
  return { x: Math.floor(v.x), y: Math.floor(v.y), z: Math.floor(v.z) };
}

/** Computes Euclidean distance between two 3D points. */
export function distance(a: Vector3, b: Vector3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** Generates evenly spaced points on a horizontal circle around center. */
export function circlePoints(center: Vector3, radius: number, count: number): Vector3[] {
  if (count <= 0) return [];
  const points: Vector3[] = [];
  const step = (Math.PI * 2) / count;
  for (let i = 0; i < count; i++) {
    const angle = i * step;
    points.push({
      x: center.x + Math.cos(angle) * radius,
      y: center.y,
      z: center.z + Math.sin(angle) * radius,
    });
  }
  return points;
}

/** Clamps a numeric value to the inclusive [min, max] range. */
export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

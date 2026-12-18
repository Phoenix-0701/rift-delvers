import { BlockVolume, world, type Dimension, type Vector3 } from "@minecraft/server";
import { addVec, floorVec } from "../utils/MathUtils.js";

export interface ArenaBounds {
  min: Vector3;
  max: Vector3;
}

export interface ArenaLayout {
  bounds: ArenaBounds;
  origin: Vector3;
  size: Vector3;
  playerSpawn: Vector3;
  enemySpawns: Vector3[];
  bossSpawn: Vector3;
  shrinePos: Vector3;
  crystalPositions: Vector3[];
  hazardCenters: Vector3[];
}

const ARENA_SIZE: Vector3 = { x: 19, y: 9, z: 19 };

/**
 * Builds or places a dungeon room safely high in the current dimension
 * and provides clean teardown back to air on run completion.
 */
export function buildRoom(
  dimension: Dimension,
  anchorLocation: Vector3,
  roomIndex: number
): ArenaLayout {
  const safeY = Math.min(dimension.heightRange.max - 15, 290);
  const base = floorVec(anchorLocation);
  const origin: Vector3 = {
    x: base.x - Math.floor(ARENA_SIZE.x / 2),
    y: safeY,
    z: base.z - Math.floor(ARENA_SIZE.z / 2),
  };
  const max: Vector3 = {
    x: origin.x + ARENA_SIZE.x - 1,
    y: origin.y + ARENA_SIZE.y - 1,
    z: origin.z + ARENA_SIZE.z - 1,
  };

  const bounds: ArenaBounds = { min: origin, max };

  // Prefer authored .mcstructure if present; otherwise construct procedural Void Stone Arena.
  const structureId = `rd:room_${roomIndex}`;
  const customStructure = world.structureManager.get(structureId);
  if (customStructure) {
    world.structureManager.place(customStructure, dimension, origin);
  } else {
    buildProceduralArena(dimension, origin, max, roomIndex);
  }

  return {
    bounds,
    origin,
    size: ARENA_SIZE,
    playerSpawn: addVec(origin, { x: 9.5, y: 1, z: 15.5 }),
    enemySpawns: [
      addVec(origin, { x: 4.5, y: 1, z: 4.5 }),
      addVec(origin, { x: 9.5, y: 1, z: 3.5 }),
      addVec(origin, { x: 14.5, y: 1, z: 4.5 }),
      addVec(origin, { x: 4.5, y: 1, z: 9.5 }),
      addVec(origin, { x: 14.5, y: 1, z: 9.5 }),
    ],
    bossSpawn: addVec(origin, { x: 9.5, y: 1, z: 5.5 }),
    shrinePos: addVec(origin, { x: 9, y: 1, z: 9 }),
    crystalPositions: [
      addVec(origin, { x: 9, y: 1, z: 3 }),
      addVec(origin, { x: 3, y: 1, z: 9 }),
      addVec(origin, { x: 15, y: 1, z: 9 }),
    ],
    hazardCenters: [
      addVec(origin, { x: 3, y: 0, z: 3 }),
      addVec(origin, { x: 9, y: 0, z: 3 }),
      addVec(origin, { x: 15, y: 0, z: 3 }),
      addVec(origin, { x: 3, y: 0, z: 9 }),
      addVec(origin, { x: 15, y: 0, z: 9 }),
      addVec(origin, { x: 9, y: 0, z: 15 }),
    ],
  };
}

function buildProceduralArena(
  dimension: Dimension,
  min: Vector3,
  max: Vector3,
  roomIndex: number
): void {
  // 1. Hollow air interior first
  dimension.fillBlocks(new BlockVolume(min, max), "minecraft:air");

  // 2. Floor (y = min.y) — Room 4 uses polished_deepslate; Rooms 1-3 keep deepslate_bricks for hazard restoration
  const floorBlock = roomIndex >= 4 ? "minecraft:polished_deepslate" : "minecraft:deepslate_bricks";
  dimension.fillBlocks(
    new BlockVolume(min, { x: max.x, y: min.y, z: max.z }),
    floorBlock
  );

  // 3. Ceiling with invisible barrier (y = max.y)
  dimension.fillBlocks(
    new BlockVolume({ x: min.x, y: max.y, z: min.z }, max),
    "minecraft:barrier"
  );

  // 4. Perimeter walls with Room 3 blackstone base trim
  const wallTopY = max.y - 1;
  dimension.fillBlocks(
    new BlockVolume({ x: min.x, y: min.y + 1, z: min.z }, { x: max.x, y: wallTopY, z: min.z }),
    "minecraft:deepslate_tiles"
  );
  dimension.fillBlocks(
    new BlockVolume({ x: min.x, y: min.y + 1, z: max.z }, { x: max.x, y: wallTopY, z: max.z }),
    "minecraft:deepslate_tiles"
  );
  dimension.fillBlocks(
    new BlockVolume({ x: min.x, y: min.y + 1, z: min.z }, { x: min.x, y: wallTopY, z: max.z }),
    "minecraft:deepslate_tiles"
  );
  dimension.fillBlocks(
    new BlockVolume({ x: max.x, y: min.y + 1, z: min.z }, { x: max.x, y: wallTopY, z: max.z }),
    "minecraft:deepslate_tiles"
  );

  if (roomIndex === 3) {
    dimension.fillBlocks(
      new BlockVolume({ x: min.x, y: min.y + 1, z: min.z }, { x: max.x, y: min.y + 1, z: min.z }),
      "minecraft:blackstone"
    );
    dimension.fillBlocks(
      new BlockVolume({ x: min.x, y: min.y + 1, z: max.z }, { x: max.x, y: min.y + 1, z: max.z }),
      "minecraft:blackstone"
    );
  }

  // 5. Room-themed pillars & accents
  const pillarOffsets = [
    { x: 5, z: 5 },
    { x: 13, z: 5 },
    { x: 5, z: 13 },
    { x: 13, z: 13 },
  ];
  const pillarHeight = roomIndex >= 4 ? 6 : 4;
  const pillarShaft =
    roomIndex === 2
      ? "minecraft:purpur_pillar"
      : roomIndex === 3
        ? "minecraft:gilded_blackstone"
        : roomIndex >= 4
          ? "minecraft:crying_obsidian"
          : "minecraft:polished_blackstone_bricks";
  const pillarCap =
    roomIndex === 2
      ? "minecraft:amethyst_block"
      : roomIndex === 3
        ? "minecraft:crying_obsidian"
        : "minecraft:sea_lantern";

  for (const offset of pillarOffsets) {
    const px = min.x + offset.x;
    const pz = min.z + offset.z;
    dimension.fillBlocks(
      new BlockVolume({ x: px, y: min.y + 1, z: pz }, { x: px, y: min.y + pillarHeight, z: pz }),
      pillarShaft
    );
    dimension.fillBlocks(
      new BlockVolume({ x: px, y: min.y, z: pz }, { x: px, y: min.y, z: pz }),
      pillarCap
    );
  }

  // Room 2 crystal pedestals under crystal positions
  if (roomIndex === 2) {
    for (const c of [
      { x: 9, z: 3 },
      { x: 3, z: 9 },
      { x: 15, z: 9 },
    ]) {
      dimension.fillBlocks(
        new BlockVolume({ x: min.x + c.x, y: min.y, z: min.z + c.z }, { x: min.x + c.x, y: min.y, z: min.z + c.z }),
        "minecraft:amethyst_block"
      );
    }
  }

  // Center floor beacon light
  const cx = min.x + 9;
  const cz = min.z + 9;
  dimension.fillBlocks(
    new BlockVolume({ x: cx - 1, y: min.y, z: cz - 1 }, { x: cx + 1, y: min.y, z: cz + 1 }),
    "minecraft:sea_lantern"
  );

  // Room 4 Boss Throne Dais & ritual ring
  if (roomIndex >= 4) {
    dimension.fillBlocks(
      new BlockVolume({ x: cx - 1, y: min.y, z: cz - 1 }, { x: cx + 1, y: min.y, z: cz + 1 }),
      "minecraft:purple_stained_glass"
    );
    dimension.fillBlocks(
      new BlockVolume({ x: min.x + 8, y: min.y, z: min.z + 4 }, { x: min.x + 10, y: min.y, z: min.z + 6 }),
      "minecraft:polished_blackstone"
    );
  }
}

/** Removes all blocks and tagged Rift entities inside the arena bounding volume. */
export function cleanupArena(dimension: Dimension, bounds: ArenaBounds): void {
  try {
    const mobs = dimension.getEntities({ tags: ["rd_run_mob"] });
    for (const mob of mobs) {
      if (mob.isValid) {
        mob.remove();
      }
    }
  } catch {
    // Ignore unloaded dimension errors during shutdown/cleanup
  }

  try {
    dimension.fillBlocks(new BlockVolume(bounds.min, bounds.max), "minecraft:air");
  } catch {
    // Ignore unloaded chunk errors if players already teleported far away
  }
}

/** Returns true when `loc` falls inside the arena bounding volume. */
export function isInsideBounds(loc: Vector3, bounds: ArenaBounds): boolean {
  const fx = Math.floor(loc.x);
  const fy = Math.floor(loc.y);
  const fz = Math.floor(loc.z);
  return (
    fx >= bounds.min.x &&
    fx <= bounds.max.x &&
    fy >= bounds.min.y &&
    fy <= bounds.max.y &&
    fz >= bounds.min.z &&
    fz <= bounds.max.z
  );
}

/** Safely sets a single block inside the dimension without throwing on unloaded chunks. */
export function setBlockSafe(dimension: Dimension, location: Vector3, blockId: string): void {
  try {
    dimension.setBlockType(floorVec(location), blockId);
  } catch {
    // Ignore unloaded chunk errors
  }
}

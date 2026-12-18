import { EntityDamageCause, EntityHealthComponent, type Player } from "@minecraft/server";
import type { PlayerRunState } from "../core/PartyState.js";
import {
  playSoundSafe,
  spawnParticleLine,
  spawnParticleRing,
  spawnParticleSafe,
} from "../utils/FeedbackUtils.js";
import { distance } from "../utils/MathUtils.js";
import { isRelicOnCooldown, setRelicCooldown } from "./RelicCooldowns.js";
import type { RelicDefinition, SynergyType } from "./RelicTypes.js";

const SYNERGY_LABELS: Record<SynergyType, string> = {
  storm: "§b[Storm]§r",
  frost: "§3[Frost]§r",
  berserk: "§c[Berserk]§r",
};

const GLACIAL_WARD_COOLDOWN_TICKS = 300; // 15s
const SHATTER_CORE_AOE_COOLDOWN_TICKS = 40; // 2s
const STATIC_RUSH_FALLBACK_COOLDOWN_TICKS = 120; // 6s

/** Returns the player's effective max HP after non-destructive Relic penalties (e.g. Blood Pact). */
export function getEffectiveMaxHp(player: Player, state: PlayerRunState): number {
  const health = player.getComponent(EntityHealthComponent.componentId) as
    | EntityHealthComponent
    | undefined;
  const baseMax = health?.effectiveMax ?? 20;
  return Math.max(6, baseMax - state.maxHpPenalty);
}

/** Heals the player up to their effective max HP cap, returning actual HP restored. */
export function healPlayerCapped(player: Player, state: PlayerRunState, amount: number): number {
  const health = player.getComponent(EntityHealthComponent.componentId) as
    | EntityHealthComponent
    | undefined;
  if (!health || amount <= 0) return 0;
  const cap = getEffectiveMaxHp(player, state);
  const next = Math.min(cap, health.currentValue + amount);
  const delta = Math.max(0, next - health.currentValue);
  if (delta > 0) {
    health.setCurrentValue(next);
  }
  return delta;
}

const RELICS: RelicDefinition[] = [
  // Storm Synergy
  {
    id: "chain_spark",
    name: "Chain Spark",
    synergy: "storm",
    colorCode: "§b",
    shortDesc: "Every 3rd hit arcs 50% damage (min 4) to 2 nearby foes & shocks them.",
    onHit: ({ player, target, baseDamage, hitCounter, ownedRelicIds }) => {
      if (!target || !target.isValid || hitCounter % 3 !== 0) return;
      const arcDamage = Math.max(4, Math.round((baseDamage ?? 4) * 0.5));
      const nearby = target.dimension.getEntities({
        location: target.location,
        maxDistance: 5,
        tags: ["rd_run_mob"],
      });

      let chained = 0;
      for (const foe of nearby) {
        if (foe.id === target.id || !foe.isValid) continue;
        foe.applyDamage(arcDamage, {
          cause: EntityDamageCause.override,
          damagingEntity: player,
        });
        foe.addTag("rd_shocked");
        spawnParticleLine(
          target.dimension,
          "minecraft:electric_spark_particle",
          target.location,
          foe.location,
          6
        );
        spawnParticleSafe(foe.dimension, "minecraft:critical_hit_emitter", {
          x: foe.location.x,
          y: foe.location.y + 1,
          z: foe.location.z,
        });
        chained++;
        if (chained >= 2) break;
      }

      target.addTag("rd_shocked");
      spawnParticleSafe(target.dimension, "minecraft:electric_spark_particle", {
        x: target.location.x,
        y: target.location.y + 1,
        z: target.location.z,
      });
      playSoundSafe(player, "conduit.attack", { pitch: 1.6, volume: 0.7 });

      if (ownedRelicIds.has("static_rush")) {
        player.addEffect("speed", 60, { amplifier: 1, showParticles: false });
        spawnParticleSafe(player.dimension, "minecraft:endrod", {
          x: player.location.x,
          y: player.location.y + 1,
          z: player.location.z,
        });
        playSoundSafe(player, "random.orb", { pitch: 1.8, volume: 0.65 });
      }
    },
  },
  {
    id: "static_rush",
    name: "Static Rush",
    synergy: "storm",
    colorCode: "§b",
    shortDesc: "Chain Spark grants Speed II (3s); standalone: every 5th hit grants Speed II (6s CD).",
    onHit: ({ player, playerState, hitCounter, ownedRelicIds, nowTick }) => {
      if (ownedRelicIds.has("chain_spark")) return;
      if (hitCounter % 5 !== 0) return;
      if (isRelicOnCooldown(playerState.relicCooldowns, "static_rush", nowTick)) return;

      player.addEffect("speed", 60, { amplifier: 1, showParticles: false });
      setRelicCooldown(
        playerState.relicCooldowns,
        "static_rush",
        STATIC_RUSH_FALLBACK_COOLDOWN_TICKS,
        nowTick
      );
      spawnParticleSafe(player.dimension, "minecraft:endrod", {
        x: player.location.x,
        y: player.location.y + 1,
        z: player.location.z,
      });
      playSoundSafe(player, "random.orb", { pitch: 1.9, volume: 0.6 });
    },
  },
  {
    id: "storm_siphon",
    name: "Storm Siphon",
    synergy: "storm",
    colorCode: "§b",
    shortDesc: "Defeating a shocked foe restores 4 HP (2 hearts).",
    onKill: ({ player, playerState, target }) => {
      if (!target || !target.hasTag("rd_shocked")) return;
      healPlayerCapped(player, playerState, 4);
      spawnParticleSafe(player.dimension, "minecraft:villager_happy", {
        x: player.location.x,
        y: player.location.y + 1.2,
        z: player.location.z,
      });
      spawnParticleSafe(player.dimension, "minecraft:electric_spark_particle", {
        x: player.location.x,
        y: player.location.y + 1,
        z: player.location.z,
      });
      playSoundSafe(player, "random.orb", { pitch: 1.4, volume: 0.7 });
    },
  },

  // Frost Synergy
  {
    id: "rime_edge",
    name: "Rime Edge",
    synergy: "frost",
    colorCode: "§3",
    shortDesc: "Hits apply Slowness II (2.5s) and Chill foes for Shatter combos.",
    onHit: ({ player, target }) => {
      if (!target || !target.isValid) return;
      target.addEffect("slowness", 50, { amplifier: 1, showParticles: true });
      target.addTag("rd_chilled");
      spawnParticleSafe(target.dimension, "minecraft:snowflake_particle", {
        x: target.location.x,
        y: target.location.y + 1,
        z: target.location.z,
      });
      playSoundSafe(player, "random.glass", { pitch: 1.7, volume: 0.35 });
    },
  },
  {
    id: "shatter_core",
    name: "Shatter Core",
    synergy: "frost",
    colorCode: "§3",
    shortDesc: "Deals +40% bonus damage to chilled foes & splashes a 3.5-block frost burst (2s CD).",
    onHit: ({ player, playerState, target, baseDamage, nowTick }) => {
      if (!target || !target.isValid) return;
      if (!target.hasTag("rd_chilled") || target.getEffect("slowness") === undefined) return;

      const shatterDmg = Math.max(1, Number(((baseDamage ?? 4) * 0.4).toFixed(1)));
      target.applyDamage(shatterDmg, {
        cause: EntityDamageCause.override,
        damagingEntity: player,
      });
      spawnParticleSafe(target.dimension, "minecraft:snowflake_particle", {
        x: target.location.x,
        y: target.location.y + 1,
        z: target.location.z,
      });

      if (isRelicOnCooldown(playerState.relicCooldowns, "shatter_core", nowTick)) return;
      setRelicCooldown(
        playerState.relicCooldowns,
        "shatter_core",
        SHATTER_CORE_AOE_COOLDOWN_TICKS,
        nowTick
      );

      const nearby = target.dimension.getEntities({
        location: target.location,
        maxDistance: 3.5,
        tags: ["rd_run_mob"],
      });
      for (const foe of nearby) {
        if (!foe.isValid || foe.id === target.id) continue;
        foe.applyDamage(shatterDmg, {
          cause: EntityDamageCause.override,
          damagingEntity: player,
        });
      }

      spawnParticleRing(
        target.dimension,
        "minecraft:snowflake_particle",
        { x: target.location.x, y: target.location.y + 0.5, z: target.location.z },
        3.5,
        14
      );
      playSoundSafe(player, "random.glass", { pitch: 1.1, volume: 0.7 });
    },
  },
  {
    id: "glacial_ward",
    name: "Glacial Ward",
    synergy: "frost",
    colorCode: "§3",
    shortDesc: "Taking damage below 50% HP chills nearby foes (Slowness III, 3s) — 15s CD.",
    onDamaged: ({ player, playerState, nowTick, getEffectiveMaxHp: getMaxHp }) => {
      if (isRelicOnCooldown(playerState.relicCooldowns, "glacial_ward", nowTick)) return;
      const health = player.getComponent(EntityHealthComponent.componentId) as
        | EntityHealthComponent
        | undefined;
      if (!health || health.currentValue > getMaxHp() * 0.5) return;

      setRelicCooldown(
        playerState.relicCooldowns,
        "glacial_ward",
        GLACIAL_WARD_COOLDOWN_TICKS,
        nowTick
      );

      const nearby = player.dimension.getEntities({
        location: player.location,
        maxDistance: 5,
        tags: ["rd_run_mob"],
      });
      for (const foe of nearby) {
        if (foe.isValid && distance(foe.location, player.location) <= 5) {
          foe.addEffect("slowness", 60, { amplifier: 2, showParticles: true });
          foe.addTag("rd_chilled");
        }
      }

      spawnParticleRing(
        player.dimension,
        "minecraft:snowflake_particle",
        { x: player.location.x, y: player.location.y + 0.6, z: player.location.z },
        5,
        18
      );
      spawnParticleSafe(player.dimension, "minecraft:blue_flame_particle", {
        x: player.location.x,
        y: player.location.y + 1,
        z: player.location.z,
      });
      playSoundSafe(player, "random.glass", { pitch: 0.8, volume: 0.9 });
      player.sendMessage("§3[Glacial Ward]§r Frost pulse triggered! §7(15s CD)");
    },
  },

  // Berserk Synergy
  {
    id: "blood_pact",
    name: "Blood Pact",
    synergy: "berserk",
    colorCode: "§c",
    shortDesc: "+35% melee damage for the run, reducing your max HP cap by 4 (2 hearts).",
    onAcquire: (player, state) => {
      state.maxHpPenalty += 4;
      const health = player.getComponent(EntityHealthComponent.componentId) as
        | EntityHealthComponent
        | undefined;
      const cap = getEffectiveMaxHp(player, state);
      if (health && health.currentValue > cap) {
        health.setCurrentValue(cap);
      }
      spawnParticleRing(
        player.dimension,
        "minecraft:lava_particle",
        { x: player.location.x, y: player.location.y + 0.8, z: player.location.z },
        1.5,
        10
      );
      playSoundSafe(player, "mob.wither.hurt", { pitch: 1.3, volume: 0.6 });
    },
    onHit: ({ player, target, baseDamage, isMelee }) => {
      if (!isMelee || !target || !target.isValid) return;
      const bonus = Math.max(1, Number(((baseDamage ?? 4) * 0.35).toFixed(1)));
      target.applyDamage(bonus, {
        cause: EntityDamageCause.override,
        damagingEntity: player,
      });
      spawnParticleSafe(target.dimension, "minecraft:critical_hit_emitter", {
        x: target.location.x,
        y: target.location.y + 1,
        z: target.location.z,
      });
      spawnParticleSafe(target.dimension, "minecraft:basic_flame_particle", {
        x: target.location.x,
        y: target.location.y + 1,
        z: target.location.z,
      });
      playSoundSafe(player, "random.fizz", { pitch: 1.6, volume: 0.35 });
    },
  },
  {
    id: "vampiric_fang",
    name: "Vampiric Fang",
    synergy: "berserk",
    colorCode: "§c",
    shortDesc: "Eliminating any Rift enemy restores 3 HP (1.5 hearts).",
    onKill: ({ player, playerState }) => {
      healPlayerCapped(player, playerState, 3);
      spawnParticleSafe(player.dimension, "minecraft:heart_particle", {
        x: player.location.x,
        y: player.location.y + 1.3,
        z: player.location.z,
      });
      playSoundSafe(player, "random.drink", { pitch: 1.3, volume: 0.5 });
    },
  },
  {
    id: "executioners_mark",
    name: "Executioner's Mark",
    synergy: "berserk",
    colorCode: "§c",
    shortDesc: "Deals +50% execute damage to targets at or below 35% HP.",
    onHit: ({ player, target, baseDamage }) => {
      if (!target || !target.isValid) return;
      const health = target.getComponent(EntityHealthComponent.componentId) as
        | EntityHealthComponent
        | undefined;
      if (!health || health.currentValue <= 0) return;
      if (health.currentValue <= health.effectiveMax * 0.35) {
        const executeDmg = Math.max(1, Number(((baseDamage ?? 4) * 0.5).toFixed(1)));
        target.applyDamage(executeDmg, {
          cause: EntityDamageCause.override,
          damagingEntity: player,
        });
        spawnParticleSafe(target.dimension, "minecraft:critical_hit_emitter", {
          x: target.location.x,
          y: target.location.y + 1,
          z: target.location.z,
        });
        spawnParticleSafe(target.dimension, "minecraft:lava_particle", {
          x: target.location.x,
          y: target.location.y + 0.8,
          z: target.location.z,
        });
        playSoundSafe(player, "random.anvil_land", { pitch: 1.6, volume: 0.5 });
      }
    },
  },
];

export const RELIC_MAP: ReadonlyMap<string, RelicDefinition> = new Map(
  RELICS.map((r) => [r.id, r])
);

export function getRelicById(id: string): RelicDefinition | undefined {
  return RELIC_MAP.get(id);
}

export function getAllRelics(): readonly RelicDefinition[] {
  return RELICS;
}

export function formatSynergyLabel(synergy: SynergyType): string {
  return SYNERGY_LABELS[synergy];
}

/**
 * Rolls up to `count` unowned Relics for the player to choose from.
 * Falls back to full pool if fewer than `count` unowned remain.
 */
export function rollRelicChoices(ownedIds: string[], count = 3): RelicDefinition[] {
  const owned = new Set(ownedIds);
  let pool = RELICS.filter((r) => !owned.has(r.id));
  if (pool.length < count) {
    pool = [...RELICS];
  } else {
    pool = [...pool];
  }

  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

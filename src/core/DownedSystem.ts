import {
  EntityHealthComponent,
  InputPermissionCategory,
  type Player,
} from "@minecraft/server";
import { getEffectiveMaxHp } from "../relics/RelicRegistry.js";
import {
  playSoundSafe,
  spawnParticleRing,
  spawnParticleSafe,
} from "../utils/FeedbackUtils.js";
import { distance } from "../utils/MathUtils.js";
import type { PlayerRunState } from "./PartyState.js";

export const BLEEDOUT_DURATION_TICKS = 400; // 20s
export const REVIVE_REQUIRED_TICKS = 50; // 2.5s
export const REVIVE_RADIUS = 2.8;
export const DOWNED_TRIGGER_HP = 4;

/** Returns true iff at least one other participant is currently standing. */
export function canEnterDownedState(
  participants: Map<string, PlayerRunState>,
  targetPlayerId: string
): boolean {
  for (const state of participants.values()) {
    if (state.playerId !== targetPlayerId && state.alive && !state.downed) {
      return true;
    }
  }
  return false;
}

/** Immobilizes a downed player and protects them from mob aggro kills during bleedout. */
export function applyDownedEffects(player: Player): void {
  try {
    player.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, false);
  } catch {
    // Ignore input permission failures if player is mid-respawn
  }
  player.addEffect("resistance", 20 * 60, { amplifier: 4, showParticles: false });
  player.addEffect("weakness", 20 * 60, { amplifier: 4, showParticles: false });
  player.addEffect("slowness", 20 * 60, { amplifier: 5, showParticles: false });
}

/** Restores movement input and strips temporary downed/observer status effects. */
export function restorePlayerControls(player: Player): void {
  try {
    player.inputPermissions.setPermissionCategory(InputPermissionCategory.Movement, true);
  } catch {
    // Ignore if player disconnected
  }
  for (const effectId of ["resistance", "weakness", "slowness", "invisibility"]) {
    try {
      player.removeEffect(effectId);
    } catch {
      // Ignore if effect is not active
    }
  }
}

/** Places a player into co-op downed state instead of instant elimination. */
export function downPlayer(
  player: Player,
  state: PlayerRunState,
  party: Player[],
  broadcast: (msg: string) => void
): void {
  state.downed = true;
  state.bleedoutTicks = BLEEDOUT_DURATION_TICKS;
  state.reviveProgressTicks = 0;
  state.downedLocation = { ...player.location };

  const health = player.getComponent(EntityHealthComponent.componentId) as
    | EntityHealthComponent
    | undefined;
  if (health && health.currentValue > 0) {
    health.setCurrentValue(2);
    applyDownedEffects(player);
  }

  spawnParticleRing(
    player.dimension,
    "minecraft:lava_particle",
    { x: player.location.x, y: player.location.y + 0.5, z: player.location.z },
    1.5,
    12
  );
  for (const member of party) {
    playSoundSafe(member, "beacon.deactivate", { pitch: 0.85, volume: 0.9 });
  }

  broadcast(
    `§c[DOWNED] §e${player.name}§c is down! Hold §eSneak§c nearby for 2.5s to revive (§f20s§c left)!`
  );
  player.onScreenDisplay.setTitle("§cDOWNED!", {
    subtitle: "§7Wait for a teammate to hold Sneak near you",
    fadeInDuration: 5,
    stayDuration: 45,
    fadeOutDuration: 10,
  });
}

/** Revives a downed player with 50% effective HP and 3s grace invulnerability. */
export function revivePlayer(
  downedPlayer: Player,
  downedState: PlayerRunState,
  rescuerName: string | null,
  broadcast: (msg: string) => void
): void {
  downedState.downed = false;
  downedState.bleedoutTicks = 0;
  downedState.reviveProgressTicks = 0;
  downedState.pendingRespawnToDowned = false;

  restorePlayerControls(downedPlayer);
  downedPlayer.addEffect("resistance", 60, { amplifier: 4, showParticles: false });

  const health = downedPlayer.getComponent(EntityHealthComponent.componentId) as
    | EntityHealthComponent
    | undefined;
  if (health) {
    const wakeHp = Math.max(4, Math.floor(getEffectiveMaxHp(downedPlayer, downedState) * 0.5));
    health.setCurrentValue(wakeHp);
  }

  spawnParticleSafe(downedPlayer.dimension, "minecraft:totem_particle", {
    x: downedPlayer.location.x,
    y: downedPlayer.location.y + 1,
    z: downedPlayer.location.z,
  });
  playSoundSafe(downedPlayer, "random.levelup", { pitch: 1.2, volume: 0.9 });

  const msg = rescuerName
    ? `§a[Revived]§r §e${rescuerName}§a revived §e${downedPlayer.name}§a!`
    : `§a[Revived]§r §e${downedPlayer.name}§a recovered!`;
  broadcast(msg);
}

function formatProgressBar(progressTicks: number): string {
  const ratio = Math.max(0, Math.min(1, progressTicks / REVIVE_REQUIRED_TICKS));
  const filled = Math.round(ratio * 10);
  const pct = Math.round(ratio * 100);
  return `§a[${"■".repeat(filled)}§7${"□".repeat(10 - filled)}§a] §f${pct}%`;
}

/**
 * Advances bleedout timers and sneak-revive progress for all downed players.
 * Returns per-player ActionBar override strings for downed players and active rescuers.
 */
export function tickDownedAndRevives(
  onlinePlayers: Player[],
  participants: Map<string, PlayerRunState>,
  tickDelta: number,
  broadcast: (msg: string) => void,
  onPartyWipe: () => void
): Map<string, string> {
  const overrides = new Map<string, string>();

  for (const downed of onlinePlayers) {
    const state = participants.get(downed.id);
    if (!state || !state.alive || !state.downed || state.pendingRespawnToDowned) continue;

    let rescuer: Player | undefined;
    for (const other of onlinePlayers) {
      if (other.id === downed.id) continue;
      const otherState = participants.get(other.id);
      if (!otherState || !otherState.alive || otherState.downed) continue;
      if (!other.isSneaking) continue;
      if (distance(other.location, downed.location) <= REVIVE_RADIUS) {
        rescuer = other;
        break;
      }
    }

    if (rescuer) {
      state.reviveProgressTicks += tickDelta;
      spawnParticleSafe(downed.dimension, "minecraft:villager_happy", {
        x: downed.location.x,
        y: downed.location.y + 1.2,
        z: downed.location.z,
      });
      const pitch = 0.8 + (state.reviveProgressTicks / REVIVE_REQUIRED_TICKS) * 0.8;
      playSoundSafe(rescuer, "note.pling", { pitch, volume: 0.55 });
      playSoundSafe(downed, "note.pling", { pitch, volume: 0.45 });

      const bar = formatProgressBar(state.reviveProgressTicks);
      overrides.set(rescuer.id, `§aReviving §e${downed.name}§a: ${bar}`);
      overrides.set(downed.id, `§aBeing revived by §e${rescuer.name}§a: ${bar}`);

      if (state.reviveProgressTicks >= REVIVE_REQUIRED_TICKS) {
        revivePlayer(downed, state, rescuer.name, broadcast);
        overrides.delete(rescuer.id);
        overrides.delete(downed.id);
      }
    } else {
      state.reviveProgressTicks = Math.max(0, state.reviveProgressTicks - tickDelta);
      state.bleedoutTicks -= tickDelta;

      if (state.bleedoutTicks % 20 === 0) {
        spawnParticleSafe(downed.dimension, "minecraft:heart_particle", {
          x: downed.location.x,
          y: downed.location.y + 1.8,
          z: downed.location.z,
        });
      }

      const secsLeft = Math.max(0, Math.ceil(state.bleedoutTicks / 20));
      overrides.set(
        downed.id,
        `§cDOWNED (§f${secsLeft}s§c) — Teammates hold Sneak near you`
      );

      if (state.bleedoutTicks <= 0) {
        state.alive = false;
        state.downed = false;
        state.reviveProgressTicks = 0;
        restorePlayerControls(downed);
        downed.addEffect("resistance", 20 * 600, { amplifier: 4, showParticles: false });
        downed.addEffect("invisibility", 20 * 600, { amplifier: 0, showParticles: false });
        downed.addEffect("weakness", 20 * 600, { amplifier: 4, showParticles: false });
        overrides.delete(downed.id);

        broadcast(`§c[Eliminated]§r §e${downed.name}§c bled out!`);

        const anyStanding = Array.from(participants.values()).some(
          (p) => p.alive && !p.downed
        );
        if (!anyStanding) {
          onPartyWipe();
          return overrides;
        }
      }
    }
  }

  return overrides;
}

/** Automatically revives any downed (not bled-out) teammates when a room is cleared. */
export function autoReviveDownedPlayers(
  onlinePlayers: Player[],
  participants: Map<string, PlayerRunState>,
  broadcast: (msg: string) => void
): void {
  for (const player of onlinePlayers) {
    const state = participants.get(player.id);
    if (state && state.alive && state.downed) {
      revivePlayer(player, state, null, broadcast);
    }
  }
}

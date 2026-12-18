import { system } from "@minecraft/server";

export const TICKS_PER_SECOND = 20;

const RELIC_CD_TAGS: Record<string, string> = {
  glacial_ward: "§3GW",
  shatter_core: "§3SC",
  static_rush: "§bSR",
};

/** Returns true if `relicId` still has remaining cooldown ticks. */
export function isRelicOnCooldown(
  cooldowns: Record<string, number>,
  relicId: string,
  nowTick = system.currentTick
): boolean {
  const readyAt = cooldowns[relicId] ?? 0;
  return nowTick < readyAt;
}

/** Returns remaining cooldown ticks (0 if ready). */
export function getRelicCooldownTicks(
  cooldowns: Record<string, number>,
  relicId: string,
  nowTick = system.currentTick
): number {
  const readyAt = cooldowns[relicId] ?? 0;
  return Math.max(0, readyAt - nowTick);
}

/** Returns remaining cooldown in whole seconds rounded up (0 if ready). */
export function getRelicCooldownSeconds(
  cooldowns: Record<string, number>,
  relicId: string,
  nowTick = system.currentTick
): number {
  const ticks = getRelicCooldownTicks(cooldowns, relicId, nowTick);
  return ticks > 0 ? Math.ceil(ticks / TICKS_PER_SECOND) : 0;
}

/** Records a cooldown expiration tick for `relicId`. */
export function setRelicCooldown(
  cooldowns: Record<string, number>,
  relicId: string,
  durationTicks: number,
  nowTick = system.currentTick
): void {
  cooldowns[relicId] = nowTick + Math.max(0, durationTicks);
}

/** Formats active cooldowns for owned Relics as a compact HUD string. */
export function formatCooldownSummary(
  cooldowns: Record<string, number>,
  ownedRelics: string[],
  nowTick = system.currentTick
): string {
  const parts: string[] = [];
  for (const relicId of ownedRelics) {
    const secs = getRelicCooldownSeconds(cooldowns, relicId, nowTick);
    if (secs <= 0) continue;
    const tag = RELIC_CD_TAGS[relicId] ?? `§7${relicId.slice(0, 2).toUpperCase()}`;
    parts.push(`${tag}:${secs}s`);
  }
  return parts.join(" ");
}

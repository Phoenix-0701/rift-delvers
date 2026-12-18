import type { Entity, Player } from "@minecraft/server";
import type { PlayerRunState } from "../core/PartyState.js";

export type SynergyType = "storm" | "frost" | "berserk";

export interface RelicCombatContext {
  player: Player;
  playerState: PlayerRunState;
  target?: Entity;
  baseDamage?: number;
  isMelee?: boolean;
  damageAmount?: number;
  ownedRelicIds: ReadonlySet<string>;
  hitCounter: number;
  nowTick: number;
  getEffectiveMaxHp: () => number;
}

export interface RelicDefinition {
  id: string;
  name: string;
  synergy: SynergyType;
  shortDesc: string;
  colorCode: string;
  onAcquire?: (player: Player, state: PlayerRunState) => void;
  onHit?: (ctx: RelicCombatContext) => void;
  onKill?: (ctx: RelicCombatContext) => void;
  onDamaged?: (ctx: RelicCombatContext) => void;
}

import type { BlockComponentPlayerInteractEvent, BlockCustomComponent } from "@minecraft/server";
import { runManager } from "../core/RunManager.js";

/** Custom component for `rd:relic_pedestal` opening a player's pre-rolled Relic draft. */
export const RelicPedestalBlockComponent: BlockCustomComponent = {
  onPlayerInteract(event: BlockComponentPlayerInteractEvent) {
    const player = event.player;
    if (!player) return;
    runManager.handleRelicPedestalInteract(player);
  },
};

import type { BlockComponentPlayerInteractEvent, BlockCustomComponent } from "@minecraft/server";
import { runManager } from "../core/RunManager.js";

/** Custom component for `rd:extraction_shrine` opening the Extraction vs. Boss vote modal. */
export const ExtractionShrineBlockComponent: BlockCustomComponent = {
  onPlayerInteract(event: BlockComponentPlayerInteractEvent) {
    const player = event.player;
    if (!player) return;
    runManager.handleExtractionShrineInteract(player);
  },
};

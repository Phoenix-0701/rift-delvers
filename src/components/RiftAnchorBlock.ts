import type { BlockComponentPlayerInteractEvent, BlockCustomComponent } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { runManager } from "../core/RunManager.js";

/** Custom component for `rd:rift_anchor` opening the Rift Expedition confirmation modal. */
export const RiftAnchorBlockComponent: BlockCustomComponent = {
  onPlayerInteract(event: BlockComponentPlayerInteractEvent) {
    const player = event.player;
    if (!player) return;

    if (event.dimension.id !== "minecraft:overworld") {
      player.sendMessage(
        "§c[Rift Delvers]§r The Rift Anchor can only stabilize in the §aOverworld§r (open sky required)!"
      );
      return;
    }

    if (runManager.hasActiveRun()) {
      player.sendMessage("§c[Rift Delvers] A Rift expedition is already active.");
      return;
    }

    const anchorLoc = event.block.location;
    const nearbyCount = Math.min(
      4,
      event.dimension.getPlayers({ location: anchorLoc, maxDistance: 12 }).length
    );

    const form = new ActionFormData()
      .title("§5Rift Anchor — Open Dungeon")
      .body(
        `Open a 3-Room Roguelite Rift above this Anchor?\n\n` +
          `§7Party size nearby: §b${nearbyCount} / 4§r\n` +
          `§7Clear rooms, stack Relic synergies, and decide whether to Extract or challenge the Void Warden.`
      )
      .button("§dEnter the Rift\n§7Start Expedition")
      .button("§7Cancel");

    void form.show(player).then((res) => {
      if (res.canceled || res.selection !== 0) return;
      runManager.startRun(player, anchorLoc);
    });
  },
};

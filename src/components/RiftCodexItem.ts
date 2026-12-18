import type { ItemComponentUseEvent, ItemCustomComponent } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { runManager } from "../core/RunManager.js";
import { formatSynergyLabel, getRelicById } from "../relics/RelicRegistry.js";

/** Custom component for `rd:rift_codex` providing onboarding, active Relic view, and emergency exit. */
export const RiftCodexItemComponent: ItemCustomComponent = {
  onUse(event: ItemComponentUseEvent) {
    const player = event.source;
    const status = runManager.getStatusSnapshot(player.id);

    const relicLines =
      status.ownedRelics.length > 0
        ? status.ownedRelics
            .map((id) => {
              const r = getRelicById(id);
              return r
                ? `• ${formatSynergyLabel(r.synergy)} ${r.colorCode}${r.name}§r: §7${r.shortDesc}`
                : `• ${id}`;
            })
            .join("\n")
        : "§7No active Relics yet. Enter a Rift to unlock synergies!";

    const statusLines: string[] = [];
    if (status.inRun) {
      statusLines.push(`§dActive Run:§r ${status.objectiveLabel} §7(${status.phase})`);
      statusLines.push(
        `§bUnextracted Shards:§r ${status.shards} | §cFoes Left:§r ${status.enemiesLeft}`
      );
      if (status.maxHpPenalty > 0) {
        statusLines.push(`§cBlood Pact Cap:§r -${status.maxHpPenalty} Max HP`);
      }
      if (status.activeCooldowns) {
        statusLines.push(`§3Cooldowns:§r ${status.activeCooldowns}`);
      }
      if (status.downed) {
        statusLines.push("§cStatus:§r DOWNED (waiting for teammate Sneak-revive)");
      }
    } else {
      statusLines.push(
        "§7Not currently in a Rift run.\n§eHow to Start:§r Place your §dRift Anchor§r and interact with it!"
      );
    }

    const form = new ActionFormData()
      .title("§dRift Codex")
      .body(`${statusLines.join("\n")}\n\n§lOwned Relics:§r\n${relicLines}`)
      .button("§bHow Rift Delvers Works")
      .button(status.inRun ? "§cEmergency Abort & Return" : "§7Close");

    void form.show(player).then((res) => {
      if (res.canceled || res.selection === undefined) return;
      if (res.selection === 0) {
        const guide = new ActionFormData()
          .title("§dRift Delvers — Quick Guide")
          .body(
            "1. §dPlace & Activate§r a Rift Anchor (solo or up to 4 co-op players).\n" +
              "2. §bVaried Rooms:§r Clear Room 1 Waves, shatter Room 2 §5Void Crystals§r, and dodge Room 3 §cHazard Tiles§r.\n" +
              "3. §bRelic Pedestal:§r Interact at arena center after Rooms 1 & 2 to draft synergies.\n" +
              "4. §aCo-op Revive:§r Hold §eSneak§r near a downed teammate for 2.5s to revive them.\n" +
              "5. §6Extraction Shrine:§r Extract safely with 100% loot, or risk everything against the §5Void Warden§r for 3x rewards!"
          )
          .button("Got it");
        void guide.show(player);
      } else if (res.selection === 1 && status.inRun) {
        runManager.abortRun("Emergency return triggered via Rift Codex.");
      }
    });
  },
};

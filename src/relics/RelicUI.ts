import type { Player } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { formatSynergyLabel } from "./RelicRegistry.js";
import type { RelicDefinition } from "./RelicTypes.js";

/**
 * Displays up to 3 pre-rolled Relics for the player to choose from at the Relic Pedestal.
 * If closed or canceled, leaves the choice pending so the player can re-interact with the Pedestal.
 */
export async function showRelicChoiceForm(
  player: Player,
  choices: RelicDefinition[],
  onSelect: (relic: RelicDefinition) => void
): Promise<void> {
  if (choices.length === 0) return;

  const form = new ActionFormData()
    .title("§dRelic Pedestal — Choose a Relic")
    .body("Select 1 Relic to empower your build for the rest of this Rift run:");

  for (const relic of choices) {
    const label = `${formatSynergyLabel(relic.synergy)} ${relic.colorCode}${relic.name}§r\n§7${relic.shortDesc}`;
    form.button(label);
  }

  const response = await form.show(player);
  if (response.canceled || response.selection === undefined) {
    player.sendMessage("§7Re-interact with the §bRelic Pedestal§7 at center when ready.");
    return;
  }

  const picked = choices[response.selection] ?? choices[0];
  onSelect(picked);
}

/**
 * Displays the Risk vs. Reward Extraction Shrine prompt before the Boss room.
 * If closed or canceled, leaves the vote pending so the player can re-interact with the Shrine.
 */
export async function showExtractionChoiceForm(
  player: Player,
  currentShards: number,
  voteSummary: string,
  onDecision: (extractNow: boolean) => void
): Promise<void> {
  const form = new ActionFormData()
    .title("§6Extraction Shrine — Risk vs. Reward")
    .body(
      `You have §b${currentShards} unextracted Rift Shards§r.\n` +
        `§7${voteSummary}§r\n\n` +
        `§aExtract Safely:§r Return to the Overworld now and claim 100% of your loot.\n` +
        `§cChallenge Void Warden:§r Fight the Boss for §e3x Rewards§r — if the entire party falls, all unextracted shards are lost!`
    )
    .button(`§aExtract Safely\n§7Keep ${currentShards} Shards & Exit`)
    .button("§cChallenge the Void Warden\n§73x Loot on Victory • Lose Loot on Defeat");

  const response = await form.show(player);
  if (response.canceled || response.selection === undefined) {
    player.sendMessage("§7Re-interact with the §6Extraction Shrine§7 at center when ready.");
    return;
  }

  onDecision(response.selection === 0);
}

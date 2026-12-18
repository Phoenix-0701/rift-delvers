import {
  EntityInventoryComponent,
  GameMode,
  ItemStack,
  Player,
  system,
  world,
} from "@minecraft/server";
import { ExtractionShrineBlockComponent } from "./components/ExtractionShrineBlock.js";
import { RelicPedestalBlockComponent } from "./components/RelicPedestalBlock.js";
import { RiftAnchorBlockComponent } from "./components/RiftAnchorBlock.js";
import { RiftCodexItemComponent } from "./components/RiftCodexItem.js";
import {
  DP_ONBOARDED,
  recoverInterruptedWorldRun,
  recoverStrandedPlayer,
} from "./core/PartyState.js";
import { runManager } from "./core/RunManager.js";

// Script API 2.0+: register custom components in system.beforeEvents.startup
system.beforeEvents.startup.subscribe(({ blockComponentRegistry, itemComponentRegistry }) => {
  blockComponentRegistry.registerCustomComponent("rd:rift_anchor", RiftAnchorBlockComponent);
  blockComponentRegistry.registerCustomComponent("rd:relic_pedestal", RelicPedestalBlockComponent);
  blockComponentRegistry.registerCustomComponent(
    "rd:extraction_shrine",
    ExtractionShrineBlockComponent
  );
  itemComponentRegistry.registerCustomComponent("rd:rift_codex", RiftCodexItemComponent);
});

// Recover stranded players & orphaned sky arenas after `/reload` or unexpected server restart
system.run(() => {
  recoverInterruptedWorldRun();
});

// First-join 30s onboarding gift, crash recovery & co-op downed respawn routing
world.afterEvents.playerSpawn.subscribe((event) => {
  const { player, initialSpawn } = event;
  if (!initialSpawn) {
    runManager.handlePlayerRespawn(player);
    return;
  }

  recoverStrandedPlayer(player, runManager.isParticipant(player.id));

  if (player.getDynamicProperty(DP_ONBOARDED) === true) return;
  player.setDynamicProperty(DP_ONBOARDED, true);

  const inv = player.getComponent(EntityInventoryComponent.componentId) as
    | EntityInventoryComponent
    | undefined;
  const container = inv?.container;
  if (container) {
    container.addItem(new ItemStack("rd:rift_codex", 1));
    container.addItem(new ItemStack("rd:rift_anchor", 1));
  }

  player.sendMessage(
    "§d[Rift Delvers]§r Welcome! Place your §5Rift Anchor§r to open a dungeon, or open your §bRift Codex§r anytime."
  );
});

world.afterEvents.playerLeave.subscribe((event) => {
  runManager.handlePlayerLeave(event.playerId);
});

// Combat & run progression hooks
world.afterEvents.entityHurt.subscribe((event) => {
  if (event.hurtEntity instanceof Player) {
    runManager.handlePlayerDamaged(event.hurtEntity, event.damage);
  } else {
    if (event.hurtEntity.hasTag("rd_boss")) {
      runManager.handleBossEntityHurt(
        event.hurtEntity,
        event.damage,
        event.damageSource.damagingEntity
      );
    }
    if (event.damageSource.damagingEntity instanceof Player) {
      runManager.handlePlayerHitMob(
        event.damageSource.damagingEntity,
        event.hurtEntity,
        event.damage,
        event.damageSource.cause
      );
    }
  }
});

world.afterEvents.entityDie.subscribe((event) => {
  runManager.onEntityDie(event.deadEntity, event.damageSource.damagingEntity);
});

// Room 2 Void Crystal combat hits & arena block protection
world.afterEvents.entityHitBlock.subscribe((event) => {
  if (
    event.damagingEntity instanceof Player &&
    event.hitBlock.typeId === "rd:void_crystal"
  ) {
    runManager.handleCrystalHit(event.damagingEntity, event.hitBlock.location);
  }
});

world.beforeEvents.playerBreakBlock.subscribe((event) => {
  const result = runManager.isProtectedArenaBlock(event.block.location, event.block.typeId);
  if (!result.cancel) return;

  event.cancel = true;
  if (result.isVoidCrystal) {
    const player = event.player;
    const loc = {
      x: event.block.location.x,
      y: event.block.location.y,
      z: event.block.location.z,
    };
    system.run(() => {
      runManager.handleCrystalMined(player, loc);
    });
  }
});

// Prevent arbitrary block placement inside active Rift arenas
world.afterEvents.playerPlaceBlock.subscribe((event) => {
  if (!runManager.isInsideActiveArena(event.block.location)) return;
  const placedTypeId = event.block.typeId;
  if (
    placedTypeId === "rd:relic_pedestal" ||
    placedTypeId === "rd:extraction_shrine" ||
    placedTypeId === "rd:void_crystal"
  ) {
    return;
  }

  try {
    event.block.setType("minecraft:air");
  } catch {
    return;
  }

  if (event.player.getGameMode() !== GameMode.Creative) {
    try {
      const inv = event.player.getComponent(EntityInventoryComponent.componentId) as
        | EntityInventoryComponent
        | undefined;
      inv?.container?.addItem(new ItemStack(placedTypeId, 1));
    } catch {
      // Ignore refund error if item cannot be restored
    }
  }
  event.player.sendMessage("§e[Rift Delvers]§r Block placement is disabled inside Rift arenas.");
});

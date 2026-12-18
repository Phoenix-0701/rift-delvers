import { system } from "@minecraft/server";

/**
 * Tracks active Bedrock script run IDs scoped to a single Rift run
 * so all intervals and timeouts are cleaned up automatically on exit.
 */
export class RunScheduler {
  private readonly runIds = new Set<number>();

  /** Schedules a repeating callback every `ticks` game ticks. */
  setInterval(fn: () => void, ticks: number): number {
    const id = system.runInterval(fn, ticks);
    this.runIds.add(id);
    return id;
  }

  /** Schedules a one-shot callback after `ticks` game ticks. */
  setTimeout(fn: () => void, ticks: number): number {
    const id = system.runTimeout(() => {
      this.runIds.delete(id);
      fn();
    }, ticks);
    this.runIds.add(id);
    return id;
  }

  /** Cancels a specific scheduled task by its run ID. */
  clear(id: number): void {
    if (this.runIds.delete(id)) {
      system.clearRun(id);
    }
  }

  /** Cancels every active interval and timeout owned by this scheduler. */
  clearAll(): void {
    for (const id of this.runIds) {
      system.clearRun(id);
    }
    this.runIds.clear();
  }
}

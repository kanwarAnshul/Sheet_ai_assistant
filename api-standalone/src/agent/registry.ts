import { EventEmitter } from "node:events";
import type { AgentLoopState } from "./loop";

export interface ActiveTaskEntry {
  state: AgentLoopState;
  abortController: AbortController;
  emitter: EventEmitter;
}

export class TaskRegistry {
  private readonly entries = new Map<string, ActiveTaskEntry>();

  public set(taskId: string, entry: ActiveTaskEntry): void {
    this.entries.set(taskId, entry);
  }

  public get(taskId: string): ActiveTaskEntry | undefined {
    return this.entries.get(taskId);
  }

  public remove(taskId: string): void {
    const existing = this.entries.get(taskId);
    if (existing) {
      existing.emitter.removeAllListeners();
      this.entries.delete(taskId);
    }
  }
}

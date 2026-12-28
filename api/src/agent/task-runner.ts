import { EventEmitter } from "node:events";
import { Queue } from "bullmq";
import type { Redis } from "ioredis";
import type { ModelAdapter } from "./adapter";
import { runAgentLoop, type AgentLoopState } from "./loop";
import { TaskRegistry } from "./registry";
import { runCloudRunJob } from "../lib/cloudrun";
import { createRedisConnection } from "../lib/redis";
import type { DataStore } from "../lib/supabase";

export const AGENT_QUEUE_NAME = "sheetagent-agent";
const SNAPSHOT_TTL_SECONDS = 24 * 60 * 60;

export const taskStateKey = (taskId: string) => `sheetagent:task:${taskId}:state`;
export const taskAbortKey = (taskId: string) => `sheetagent:task:${taskId}:abort`;
export const taskEventsChannel = (taskId: string) => `sheetagent:task:${taskId}:events`;

export type TaskEvent = { type: string; [key: string]: unknown };

export interface TaskRunner {
  /** Start (or resume, for ask_user replies) a run from the given state. */
  enqueue(state: AgentLoopState): Promise<void>;
  /** Store a state snapshot without executing (e.g. synchronous workflow runs). */
  putState(state: AgentLoopState): Promise<void>;
  /** Latest known state snapshot (live object locally, Redis copy when scaled). */
  getState(taskId: string): Promise<AgentLoopState | undefined>;
  /** Subscribe to step/status events; returns an unsubscribe function. */
  subscribe(taskId: string, listener: (event: TaskEvent) => void): Promise<() => Promise<void> | void>;
  abort(taskId: string): Promise<void>;
  remove(taskId: string): Promise<void>;
}

export async function saveTaskSnapshot(redis: Redis, state: AgentLoopState): Promise<void> {
  await redis.set(taskStateKey(state.taskId), JSON.stringify(state), "EX", SNAPSHOT_TTL_SECONDS);
}

export async function loadTaskSnapshot(
  redis: Redis,
  taskId: string
): Promise<AgentLoopState | undefined> {
  const raw = await redis.get(taskStateKey(taskId));
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as AgentLoopState;
  } catch {
    return undefined;
  }
}

/**
 * The one execution path used by both the in-process runner and the worker
 * service: persist every step/status to the store, emit live events, and
 * snapshot state after each transition (for cross-instance resume/diff/apply).
 */
export async function executeAgentRun(params: {
  state: AgentLoopState;
  store: DataStore;
  adapter: ModelAdapter;
  signal?: AbortSignal;
  timeoutMs: number;
  onEvent: (event: TaskEvent) => void | Promise<void>;
  onSnapshot?: (state: AgentLoopState) => Promise<void>;
}): Promise<AgentLoopState> {
  const { state, store, onEvent, onSnapshot } = params;
  return runAgentLoop({
    state,
    adapter: params.adapter,
    signal: params.signal,
    timeoutMs: params.timeoutMs,
    callbacks: {
      onStep: async (step) => {
        await store.addTaskStep({
          taskId: state.taskId,
          step: step.step,
          tool: step.tool,
          input: step.input,
          result: step.result,
        });
        await onSnapshot?.(state);
        await onEvent({ type: "step", step });
      },
      onStatus: async (s) => {
        await store.updateTask(state.taskId, {
          status: s.status,
          operations: s.operations,
          error: s.error,
        });
        await onSnapshot?.(s);
        await onEvent({
          type: "status",
          status: s.status,
          summary: s.summary,
          pendingQuestion: s.pendingQuestion,
          error: s.error,
        });
      },
    },
  });
}

/**
 * Single-process runner (local dev + tests): executes inline in the API
 * process, preserving the original synchronous POST semantics.
 */
export class LocalTaskRunner implements TaskRunner {
  private readonly registry = new TaskRegistry();

  constructor(
    private readonly deps: {
      store: DataStore;
      getAdapter: () => ModelAdapter;
      timeoutMs: number;
      /** Fire-and-forget execution (single-instance free hosts): enqueue
       *  resolves immediately with status "running"; clients poll. */
      asyncFireAndForget?: boolean;
    }
  ) {}

  async enqueue(state: AgentLoopState): Promise<void> {
    const existing = this.registry.get(state.taskId);
    const entry = existing ?? {
      state,
      abortController: new AbortController(),
      emitter: new EventEmitter(),
    };
    entry.state = state;
    entry.abortController = new AbortController();
    this.registry.set(state.taskId, entry);

    const run = executeAgentRun({
      state: entry.state,
      store: this.deps.store,
      adapter: this.deps.getAdapter(),
      signal: entry.abortController.signal,
      timeoutMs: this.deps.timeoutMs,
      onEvent: (event) => {
        entry.emitter.emit("event", event);
      },
    });
    if (this.deps.asyncFireAndForget) {
      void run.catch((err) => {
        console.error(`[local-runner] task ${state.taskId} failed:`, err);
      });
      return;
    }
    await run;
  }

  async putState(state: AgentLoopState): Promise<void> {
    const existing = this.registry.get(state.taskId);
    if (existing) {
      existing.state = state;
    } else {
      this.registry.set(state.taskId, {
        state,
        abortController: new AbortController(),
        emitter: new EventEmitter(),
      });
    }
  }

  async getState(taskId: string): Promise<AgentLoopState | undefined> {
    return this.registry.get(taskId)?.state;
  }

  async subscribe(
    taskId: string,
    listener: (event: TaskEvent) => void
  ): Promise<() => void> {
    const entry = this.registry.get(taskId);
    if (!entry) return () => {};
    const handler = (event: TaskEvent) => listener(event);
    entry.emitter.on("event", handler);
    return () => {
      entry.emitter.off("event", handler);
    };
  }

  async abort(taskId: string): Promise<void> {
    this.registry.get(taskId)?.abortController.abort();
  }

  async remove(taskId: string): Promise<void> {
    this.registry.remove(taskId);
  }
}

/**
 * Multi-instance runner: jobs go to a BullMQ queue in Redis and are executed
 * by independent worker processes; state snapshots, abort flags, and live
 * SSE events all flow through Redis so any API replica can serve any task.
 */
export class RedisTaskRunner implements TaskRunner {
  private readonly redis: Redis;
  private readonly subscriber: Redis;
  private readonly queue: Queue;
  private readonly listeners = new Map<string, Set<(event: TaskEvent) => void>>();

  constructor(redisUrl: string) {
    this.redis = createRedisConnection(redisUrl);
    this.subscriber = createRedisConnection(redisUrl);
    this.queue = new Queue(AGENT_QUEUE_NAME, {
      connection: createRedisConnection(redisUrl),
    });

    this.subscriber.on("message", (channel: string, message: string) => {
      const set = this.listeners.get(channel);
      if (!set) return;
      try {
        const event = JSON.parse(message) as TaskEvent;
        for (const listener of set) listener(event);
      } catch {
        // ignore malformed pub/sub payloads
      }
    });
  }

  async enqueue(state: AgentLoopState): Promise<void> {
    await saveTaskSnapshot(this.redis, state);
    await this.redis.del(taskAbortKey(state.taskId));
    await this.queue.add(
      "run",
      { taskId: state.taskId },
      {
        jobId: `${state.taskId}-${Date.now()}`,
        attempts: 3,
        backoff: { type: "exponential", delay: 5_000 },
        removeOnComplete: { count: 200 },
        removeOnFail: { count: 500 },
      }
    );
  }

  async putState(state: AgentLoopState): Promise<void> {
    await saveTaskSnapshot(this.redis, state);
  }

  async getState(taskId: string): Promise<AgentLoopState | undefined> {
    return loadTaskSnapshot(this.redis, taskId);
  }

  async subscribe(
    taskId: string,
    listener: (event: TaskEvent) => void
  ): Promise<() => Promise<void>> {
    const channel = taskEventsChannel(taskId);
    let set = this.listeners.get(channel);
    if (!set) {
      set = new Set();
      this.listeners.set(channel, set);
      await this.subscriber.subscribe(channel);
    }
    set.add(listener);

    return async () => {
      const current = this.listeners.get(channel);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.listeners.delete(channel);
        await this.subscriber.unsubscribe(channel).catch(() => {});
      }
    };
  }

  async abort(taskId: string): Promise<void> {
    await this.redis.set(taskAbortKey(taskId), "1", "EX", 60 * 60);
  }

  async remove(taskId: string): Promise<void> {
    await this.redis.del(taskStateKey(taskId), taskAbortKey(taskId));
  }

  async close(): Promise<void> {
    await this.queue.close().catch(() => {});
    await this.redis.quit().catch(() => {});
    await this.subscriber.quit().catch(() => {});
  }
}

/**
 * Serverless mode (Google Cloud Run): snapshots/events/abort still flow
 * through Redis (e.g. Upstash), but instead of a BullMQ queue + long-lived
 * worker processes, each enqueue starts a one-shot Cloud Run Job execution
 * with TASK_ID set. The Job runs dist/worker.js in single-task mode
 * (see worker.ts) and scales to zero when idle.
 */
export class CloudRunJobTaskRunner extends RedisTaskRunner {
  constructor(
    private readonly redisUrl: string,
    private readonly jobName: string
  ) {
    super(redisUrl);
  }

  override async enqueue(state: AgentLoopState): Promise<void> {
    const redis = createRedisConnection(this.redisUrl);
    try {
      await saveTaskSnapshot(redis, state);
      await redis.del(taskAbortKey(state.taskId));
    } finally {
      await redis.quit().catch(() => {});
    }
    await runCloudRunJob(this.jobName, state.taskId);
  }
}

import { Queue, Worker } from "bullmq";
import { createModelAdapter } from "./agent/adapter";
import {
  AGENT_QUEUE_NAME,
  executeAgentRun,
  loadTaskSnapshot,
  saveTaskSnapshot,
  taskAbortKey,
  taskEventsChannel,
  type TaskEvent,
} from "./agent/task-runner";
import { loadEnv } from "./lib/env";
import { createRedisConnection } from "./lib/redis";
import { createSupabaseDataStore } from "./lib/supabase";

/**
 * Agent worker service: executes queued agent runs out-of-process so API
 * replicas stay responsive and workers scale independently
 * (docker compose: --scale worker=N). Run with `npm run start:worker`.
 */
async function main() {
  const env = loadEnv();
  if (!env.redisUrl) {
    throw new Error(
      "REDIS_URL is not set. The worker requires Redis (see docker-compose.yml)."
    );
  }

  const store = createSupabaseDataStore(env);
  const adapter = createModelAdapter(env);
  console.log(
    `[worker] model chain ready (provider=${adapter.provider}, hosted=${adapter.isHosted}, concurrency=${env.workerConcurrency})`
  );

  // Single-task mode (Cloud Run Job): TASK_ID env is set per execution by
  // the API (see CloudRunJobTaskRunner). Run exactly one task, then exit.
  const singleTaskId = process.env.TASK_ID;
  if (singleTaskId) {
    const redis = createRedisConnection(env.redisUrl);
    try {
      const state = await loadTaskSnapshot(redis, singleTaskId);
      if (!state) {
        console.warn(`[worker] no state snapshot for task ${singleTaskId}; skipping`);
        return;
      }
      const abortController = new AbortController();
      const poll = setInterval(async () => {
        try {
          if (await redis.exists(taskAbortKey(singleTaskId))) {
            abortController.abort();
          }
        } catch {
          // transient Redis hiccup: keep polling
        }
      }, 1000);
      try {
        const final = await executeAgentRun({
          state,
          store,
          adapter,
          signal: abortController.signal,
          timeoutMs: env.agentRunTimeoutMs,
          onEvent: async (event: TaskEvent) => {
            await redis.publish(taskEventsChannel(singleTaskId), JSON.stringify(event));
          },
          onSnapshot: (s) => saveTaskSnapshot(redis, s),
        });
        console.log(`[worker] task ${singleTaskId} finished: ${final.status}`);
      } finally {
        clearInterval(poll);
      }
    } finally {
      await redis.quit().catch(() => {});
    }
    return;
  }

  const redis = createRedisConnection(env.redisUrl);
  const dlq = new Queue("sheetagent-agent-dlq", {
    connection: createRedisConnection(env.redisUrl),
  });

  const worker = new Worker(
    AGENT_QUEUE_NAME,
    async (job) => {
      const taskId = job.data.taskId as string;
      const state = await loadTaskSnapshot(redis, taskId);
      if (!state) {
        console.warn(`[worker] no state snapshot for task ${taskId}; skipping`);
        return "missing-state";
      }

      const abortController = new AbortController();
      const poll = setInterval(async () => {
        try {
          if (await redis.exists(taskAbortKey(taskId))) {
            abortController.abort();
          }
        } catch {
          // transient Redis hiccup: keep polling
        }
      }, 1000);

      try {
        const final = await executeAgentRun({
          state,
          store,
          adapter,
          signal: abortController.signal,
          timeoutMs: env.agentRunTimeoutMs,
          onEvent: async (event: TaskEvent) => {
            await redis.publish(taskEventsChannel(taskId), JSON.stringify(event));
          },
          onSnapshot: (s) => saveTaskSnapshot(redis, s),
        });
        return final.status;
      } finally {
        clearInterval(poll);
      }
    },
    {
      connection: createRedisConnection(env.redisUrl),
      concurrency: env.workerConcurrency,
    }
  );

  worker.on("completed", (job) => {
    console.log(`[worker] job ${job.id} completed`);
  });

  worker.on("failed", async (job, err) => {
    console.error(`[worker] job ${job?.id} failed: ${err.message}`);
    if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) {
      // Retries exhausted: park the payload in the dead-letter queue for inspection/replay.
      await dlq
        .add("failed", {
          taskId: job.data.taskId,
          error: err.message,
          failedAt: new Date().toISOString(),
        })
        .catch(() => {});
      console.error(`[worker] job ${job.id} moved to DLQ (sheetagent-agent-dlq)`);
    }
  });

  const shutdown = async (signal: string) => {
    console.log(`[worker] ${signal} received, shutting down...`);
    await worker.close().catch(() => {});
    await dlq.close().catch(() => {});
    await redis.quit().catch(() => {});
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  console.log("[worker] listening for agent jobs");
}

main().catch((err) => {
  console.error("[worker] fatal:", err);
  process.exit(1);
});

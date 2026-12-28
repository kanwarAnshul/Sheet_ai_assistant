/**
 * Minimal Cloud Run Jobs client (no google SDK dependency): obtains an
 * access token from the GCE metadata server (available on Cloud Run) and
 * starts one Job execution with a per-task TASK_ID env override.
 */

let cachedToken: { value: string; expiresAt: number } | undefined;

async function getAccessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.value;
  }
  const res = await fetch(
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
    { headers: { "Metadata-Flavor": "Google" } }
  );
  if (!res.ok) {
    throw new Error(`metadata token request failed: ${res.status}`);
  }
  const body = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = {
    value: body.access_token,
    expiresAt: Date.now() + Math.max(60, body.expires_in) * 1000,
  };
  return cachedToken.value;
}

/** Start one execution of the worker Job for a single task. */
export async function runCloudRunJob(jobName: string, taskId: string): Promise<void> {
  const token = await getAccessToken();
  const res = await fetch(`https://run.googleapis.com/v2/${jobName}:run`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      overrides: {
        containerOverrides: [
          { env: [{ name: "TASK_ID", value: taskId }] },
        ],
      },
    }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Cloud Run job run failed: ${res.status} ${detail.slice(0, 300)}`);
  }
}

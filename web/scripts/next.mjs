// Wrapper that pins NODE_ENV per command before invoking the Next.js CLI.
// Next.js does not override a pre-set NODE_ENV, so inheriting
// NODE_ENV=development (common in dev shells) breaks `next build`
// ("<Html> should not be imported outside of pages/_document").
// Usage: node scripts/next.mjs <dev|build|start> [extra args...]
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const [command, ...extraArgs] = process.argv.slice(2);
if (!command) {
  console.error("Usage: node scripts/next.mjs <dev|build|start> [args...]");
  process.exit(1);
}

process.env.NODE_ENV = command === "dev" ? "development" : "production";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");

const result = spawnSync(process.execPath, [nextBin, command, ...extraArgs], {
  stdio: "inherit",
  env: process.env,
});

if (result.error) {
  console.error(result.error);
  process.exit(1);
}
process.exit(result.status ?? 1);

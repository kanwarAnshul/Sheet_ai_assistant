import path from "node:path";
import type { NextConfig } from "next";

// Pin the tracing root to the monorepo root (one level above web/) so Next.js
// does not infer a stray ancestor lockfile (e.g. in the user's home dir) as
// the workspace root, which breaks production builds.
const monorepoRoot =
  typeof __dirname !== "undefined"
    ? path.join(__dirname, "..")
    : path.join(process.cwd(), "..");

const nextConfig: NextConfig = {
  // Static export so Cloudflare Pages can serve web/out directly.
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  transpilePackages: ["@sheetagent/shared"],
  outputFileTracingRoot: monorepoRoot,
};

export default nextConfig;

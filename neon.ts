import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  auth: true,
  aiGateway: true,
  buckets: {
    uploads: { access: "private" },
  },
  functions: {
    health: {
      name: "Solvexa health function",
      source: "neon/functions/health/index.mjs",
    },
  },
  preview: { realtime: true },
});

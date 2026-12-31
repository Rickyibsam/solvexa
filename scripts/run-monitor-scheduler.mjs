const base = (process.env.SOLVEXA_API_URL || "").replace(/\/$/, "");
const secret = process.env.CRON_SECRET || "";
if (!base || !secret) {
  console.error("SOLVEXA_API_URL and CRON_SECRET are required.");
  process.exit(1);
}
const response = await fetch(base + "/api/platform/internal/monitor/run", {
  method: "POST",
  headers: { authorization: "Bearer " + secret, "content-type": "application/json" },
  signal: AbortSignal.timeout(120000),
});
const payload = await response.json().catch(() => ({}));
if (!response.ok) {
  console.error("Monitor scheduler failed:", response.status, payload.error || "unknown error");
  process.exit(1);
}
console.log(JSON.stringify(payload));

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return Response.json({
        status: "ok",
        service: "solvexa-neon-function",
        branch: process.env.NEON_BRANCH ?? "unknown",
        databaseConfigured: Boolean(process.env.DATABASE_URL),
        timestamp: new Date().toISOString(),
      });
    }
    return Response.json({ error: "not_found" }, { status: 404 });
  },
};

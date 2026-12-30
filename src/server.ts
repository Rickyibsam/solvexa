import express from "express";
import helmet from "helmet";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createProxyMiddleware } from "http-proxy-middleware";

const app = express();
const port = Number(process.env.PORT ?? 10000);
const here = path.dirname(fileURLToPath(import.meta.url));
const authBaseUrl = process.env.NEON_AUTH_BASE_URL;

app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));

// Proxy Neon Auth before express.json(): the proxy must receive the untouched
// request stream, otherwise parsed POST bodies can arrive upstream empty.
if (authBaseUrl) {
  const authBase = new URL(authBaseUrl);
  app.use(createProxyMiddleware({
    pathFilter: (path) => path === "/api/auth" || path.startsWith("/api/auth/"),
    target: authBase.origin,
    changeOrigin: true,
    cookieDomainRewrite: "",
    pathRewrite: (requestPath) =>
      authBase.pathname.replace(/\/$/, "") + requestPath.replace(/^\/api\/auth/, ""),
    on: {
      proxyReq(proxyReq, req) {
        // Neon Managed Auth validates Origin on sign-up/sign-in requests.
        proxyReq.setHeader("origin", "https://solvexa-74bx.onrender.com");
        // Keep the upstream Host on Neon Auth's own hostname. Do not forward
        // the public Render hostname as x-forwarded-host to Managed Auth.
        proxyReq.setHeader("host", authBase.host);
        proxyReq.removeHeader("x-forwarded-host");
        proxyReq.setHeader("x-forwarded-proto", "https");
      },
      error(error, _req, res) {
        console.error("Neon Auth proxy error:", error.message);
        if ("writeHead" in res && !res.headersSent) {
          res.writeHead(502, { "content-type": "application/json" });
        }
        if ("end" in res && !res.writableEnded) {
          res.end(JSON.stringify({ error: "Neon Auth service is temporarily unreachable." }));
        }
      }
    }
  }));
} else {
  app.use("/api/auth", (_req, res) =>
    res.status(503).json({ error: "Neon Auth is not configured on this deployment." })
  );
}

// Parse JSON only after the auth proxy has had first access to the raw stream.
app.use(express.json({ limit: "100kb" }));

type CatalogueEntry = {
  id: string;
  name: string;
  category: string;
  description: string;
  auth: "none" | "api-key" | "oauth";
  pricing: "free" | "freemium" | "unknown";
  docsUrl: string;
  websiteUrl: string;
};

const catalogue: CatalogueEntry[] = [
  { id: "open-meteo", name: "Open-Meteo", category: "Weather", description: "Weather forecasts and historical weather data.", auth: "none", pricing: "free", docsUrl: "https://open-meteo.com/en/docs", websiteUrl: "https://open-meteo.com/" },
  { id: "rest-countries", name: "REST Countries", category: "Geography", description: "Country names, flags, currencies and regional information.", auth: "none", pricing: "free", docsUrl: "https://restcountries.com/", websiteUrl: "https://restcountries.com/" },
  { id: "frankfurter", name: "Frankfurter", category: "Finance", description: "Foreign exchange reference rates from the European Central Bank.", auth: "none", pricing: "free", docsUrl: "https://frankfurter.dev/", websiteUrl: "https://frankfurter.dev/" },
  { id: "jsonplaceholder", name: "JSONPlaceholder", category: "Developer Tools", description: "Fake REST API for prototyping and testing.", auth: "none", pricing: "free", docsUrl: "https://jsonplaceholder.typicode.com/guide/", websiteUrl: "https://jsonplaceholder.typicode.com/" }
];

app.get("/health", (_req, res) => res.json({ status: "ok", service: "solvexa-api", version: "0.1.0", authProxy: Boolean(authBaseUrl) }));
app.get("/api/stats", (_req, res) => res.json({
  catalogueEntries: catalogue.length,
  categories: new Set(catalogue.map((item) => item.category)).size,
  noKey: catalogue.filter((item) => item.auth === "none").length,
  status: "starter-catalogue"
}));
app.get("/api/catalogue", (req, res) => {
  const q = String(req.query.q ?? "").trim().toLowerCase();
  const category = String(req.query.category ?? "").trim().toLowerCase();
  const auth = String(req.query.auth ?? "").trim().toLowerCase();
  const pricing = String(req.query.pricing ?? "").trim().toLowerCase();
  const results = catalogue.filter((item) =>
    (!q || [item.name, item.category, item.description].some((value) => value.toLowerCase().includes(q))) &&
    (!category || item.category.toLowerCase() === category) &&
    (!auth || item.auth === auth) &&
    (!pricing || item.pricing === pricing)
  );
  res.json({ items: results, total: results.length });
});

app.use(express.static(path.resolve(here, "../public")));
app.use((_req, res) => res.sendFile(path.resolve(here, "../public/index.html")));

app.listen(port, "0.0.0.0", () => {
  console.log(`Solvexa listening on port ${port}`);
});

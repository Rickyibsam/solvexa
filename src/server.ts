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
  testUrl?: string;
};

const catalogue: CatalogueEntry[] = [
  { id: "open-meteo", name: "Open-Meteo", category: "Weather", description: "Weather forecasts and historical weather data.", auth: "none", pricing: "free", docsUrl: "https://open-meteo.com/en/docs", websiteUrl: "https://open-meteo.com/", testUrl: "https://api.open-meteo.com/v1/forecast?latitude=33.6844&longitude=73.0479&current=temperature_2m,relative_humidity_2m" },
  { id: "rest-countries", name: "REST Countries", category: "Geography", description: "Country names, flags, currencies and regional information.", auth: "none", pricing: "free", docsUrl: "https://restcountries.com/", websiteUrl: "https://restcountries.com/", testUrl: "https://restcountries.com/v3.1/name/canada" },
  { id: "frankfurter", name: "Frankfurter", category: "Finance", description: "Foreign exchange reference rates from the European Central Bank.", auth: "none", pricing: "free", docsUrl: "https://frankfurter.dev/", websiteUrl: "https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP,PKR" , testUrl: "https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP,PKR" },
  { id: "jsonplaceholder", name: "JSONPlaceholder", category: "Developer Tools", description: "Fake REST API for prototyping and testing.", auth: "none", pricing: "free", docsUrl: "https://jsonplaceholder.typicode.com/guide/", websiteUrl: "https://jsonplaceholder.typicode.com/", testUrl: "https://jsonplaceholder.typicode.com/posts/1" },
  { id: "dummyjson", name: "DummyJSON", category: "Developer Tools", description: "Mock products, users, carts and posts for frontend development.", auth: "none", pricing: "free", docsUrl: "https://dummyjson.com/docs", websiteUrl: "https://dummyjson.com/", testUrl: "https://dummyjson.com/products/1" },
  { id: "pokeapi", name: "PokéAPI", category: "Games", description: "Pokémon game data for apps, demos and learning projects.", auth: "none", pricing: "free", docsUrl: "https://pokeapi.co/docs/v2", websiteUrl: "https://pokeapi.co/", testUrl: "https://pokeapi.co/api/v2/pokemon/pikachu" },
  { id: "dog-ceo", name: "Dog CEO", category: "Images", description: "Random dog images and breed data for sample applications.", auth: "none", pricing: "free", docsUrl: "https://dog.ceo/dog-api/documentation/", websiteUrl: "https://dog.ceo/dog-api/", testUrl: "https://dog.ceo/api/breeds/image/random" },
  { id: "open-library", name: "Open Library", category: "Books", description: "Search an open catalogue of books and authors.", auth: "none", pricing: "free", docsUrl: "https://openlibrary.org/developers/api", websiteUrl: "https://openlibrary.org/", testUrl: "https://openlibrary.org/search.json?q=the+lord+of+the+rings&limit=2" },
  { id: "hacker-news", name: "Hacker News API", category: "News", description: "Public stories, comments and user data from Hacker News.", auth: "none", pricing: "free", docsUrl: "https://github.com/HackerNews/API", websiteUrl: "https://news.ycombinator.com/", testUrl: "https://hacker-news.firebaseio.com/v0/item/8863.json" }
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


app.post("/api/lab/run", async (req, res) => {
  const serviceId = String(req.body?.serviceId ?? "");
  const service = catalogue.find((item) => item.id === serviceId);
  if (!service || !service.testUrl) {
    return res.status(400).json({ error: "Choose a supported demo API." });
  }
  const started = Date.now();
  try {
    // Only curated, fixed HTTPS endpoints are callable here. Users cannot submit
    // arbitrary URLs, methods, headers, or request bodies (SSRF protection).
    const upstream = await fetch(service.testUrl, {
      method: "GET",
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(8000)
    });
    // Enforce the response cap while streaming; do not buffer an unbounded
    // upstream body and truncate it only after memory has already been used.
    const reader = upstream.body?.getReader();
    const decoder = new TextDecoder();
    let body = "";
    let totalBytes = 0;
    let truncated = false;
    if (reader) {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        const remaining = 50000 - totalBytes;
        if (remaining > 0) body += decoder.decode(chunk.value.subarray(0, remaining), { stream: true });
        totalBytes += chunk.value.byteLength;
        if (totalBytes >= 50000) {
          truncated = true;
          await reader.cancel();
          break;
        }
      }
      body += decoder.decode();
    }
    return res.status(200).json({
      service: service.name,
      upstreamStatus: upstream.status,
      ok: upstream.ok,
      contentType: upstream.headers.get("content-type") ?? "unknown",
      elapsedMs: Date.now() - started,
      truncated,
      body
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upstream request failed";
    return res.status(502).json({ error: "Demo API request failed", detail: message, elapsedMs: Date.now() - started });
  }
});
app.use(express.static(path.resolve(here, "../public")));
app.use((_req, res) => res.sendFile(path.resolve(here, "../public/index.html")));

app.listen(port, "0.0.0.0", () => {
  console.log(`Solvexa listening on port ${port}`);
});

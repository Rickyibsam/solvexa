import { Router, type Request, type Response, type NextFunction } from "express";
import { dbConfigured, pool, ensureWorkspace } from "./db.js";

type User = { id: string; name?: string; email?: string };
type AuthedRequest = Request & { solvexaUser?: User; workspace?: { id: string; name: string; role: string } };
type Service = { id: string; name: string; testUrl?: string };
const router = Router();
const catalogue: Service[] = [
  { id: "open-meteo", name: "Open-Meteo", testUrl: "https://api.open-meteo.com/v1/forecast?latitude=33.6844&longitude=73.0479&current=temperature_2m,relative_humidity_2m" },
  { id: "rest-countries", name: "REST Countries", testUrl: "https://restcountries.com/v3.1/name/canada" },
  { id: "frankfurter", name: "Frankfurter", testUrl: "https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP,PKR" },
  { id: "jsonplaceholder", name: "JSONPlaceholder", testUrl: "https://jsonplaceholder.typicode.com/posts/1" },
  { id: "dummyjson", name: "DummyJSON", testUrl: "https://dummyjson.com/products/1" },
  { id: "pokeapi", name: "PokéAPI", testUrl: "https://pokeapi.co/api/v2/pokemon/pikachu" },
  { id: "dog-ceo", name: "Dog CEO", testUrl: "https://dog.ceo/api/breeds/image/random" },
  { id: "open-library", name: "Open Library", testUrl: "https://openlibrary.org/search.json?q=the+lord+of+the+rings&limit=2" },
  { id: "hacker-news", name: "Hacker News API", testUrl: "https://hacker-news.firebaseio.com/v0/item/8863.json" },
];

async function requireUser(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!dbConfigured || !pool) return res.status(503).json({ error: "Workspace database is not configured." });
  const authBase = process.env.NEON_AUTH_BASE_URL;
  const cookie = req.headers.cookie;
  if (!authBase || !cookie) return res.status(401).json({ error: "Sign in to use workspace services." });
  try {
    const response = await fetch(authBase.replace(/\/$/, "") + "/get-session", {
      headers: { cookie, accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return res.status(401).json({ error: "Your session is not valid. Please sign in again." });
    const payload = await response.json() as { user?: User };
    if (!payload.user?.id) return res.status(401).json({ error: "Sign in to use workspace services." });
    req.solvexaUser = payload.user;
    req.workspace = await ensureWorkspace(payload.user.id, payload.user.name || payload.user.email || "My workspace");
    next();
  } catch {
    return res.status(503).json({ error: "Authentication service is temporarily unavailable." });
  }
}
router.use(requireUser);

router.get("/me", (req: AuthedRequest, res) => res.json({ user: req.solvexaUser, workspace: req.workspace }));

router.get("/workflows", async (req: AuthedRequest, res) => {
  const result = await pool!.query(
    "SELECT id,name,definition,enabled,created_at,updated_at FROM solvexa_workflows WHERE workspace_id=$1 ORDER BY updated_at DESC LIMIT 100",
    [req.workspace!.id],
  );
  res.json({ items: result.rows });
});
router.post("/workflows", async (req: AuthedRequest, res) => {
  const name = String(req.body?.name || "").trim().slice(0, 120);
  const definition = req.body?.definition;
  if (!name || !definition || typeof definition !== "object" || Array.isArray(definition)) {
    return res.status(400).json({ error: "Provide a workflow name and JSON definition." });
  }
  const steps = Array.isArray(definition.steps) ? definition.steps : [];
  if (!steps.length || steps.length > 10 || steps.some((s: any) => s?.type !== "api_test" || !catalogue.some(c => c.id === s.serviceId))) {
    return res.status(400).json({ error: "A workflow must contain 1–10 supported api_test steps from the curated catalogue." });
  }
  const result = await pool!.query(
    "INSERT INTO solvexa_workflows(workspace_id,created_by,name,definition) VALUES($1,$2,$3,$4::jsonb) RETURNING id,name,definition,enabled,created_at",
    [req.workspace!.id, req.solvexaUser!.id, name, JSON.stringify({ steps })],
  );
  res.status(201).json(result.rows[0]);
});
router.post("/workflows/:id/run", async (req: AuthedRequest, res) => {
  const found = await pool!.query(
    "SELECT id,definition FROM solvexa_workflows WHERE id=$1 AND workspace_id=$2",
    [req.params.id, req.workspace!.id],
  );
  if (!found.rows[0]) return res.status(404).json({ error: "Workflow not found." });
  const run = await pool!.query(
    "INSERT INTO solvexa_workflow_runs(workflow_id,workspace_id,status,input,started_at) VALUES($1,$2,'running','{}'::jsonb,now()) RETURNING id",
    [req.params.id, req.workspace!.id],
  );
  const outputs: unknown[] = [];
  try {
    for (const step of found.rows[0].definition.steps as Array<{serviceId:string}>) {
      const service = catalogue.find(c => c.id === step.serviceId)!;
      const started = Date.now();
      const response = await fetch(service.testUrl!, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000), redirect: "error" });
      const body = (await response.text()).slice(0, 12000);
      outputs.push({ serviceId: service.id, service: service.name, status: response.status, ok: response.ok, elapsedMs: Date.now()-started, body });
    }
    await pool!.query("UPDATE solvexa_workflow_runs SET status='succeeded',output=$1::jsonb,finished_at=now() WHERE id=$2", [JSON.stringify(outputs),run.rows[0].id]);
    res.json({ runId: run.rows[0].id, status: "succeeded", output: outputs });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Workflow execution failed";
    await pool!.query("UPDATE solvexa_workflow_runs SET status='failed',output=$1::jsonb,error=$2,finished_at=now() WHERE id=$3", [JSON.stringify(outputs),message,run.rows[0].id]);
    res.status(502).json({ runId: run.rows[0].id, status: "failed", error: message, completedSteps: outputs });
  }
});
router.get("/workflow-runs", async (req: AuthedRequest, res) => {
  const result = await pool!.query(
    "SELECT id,workflow_id,status,output,error,created_at,started_at,finished_at FROM solvexa_workflow_runs WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 100",
    [req.workspace!.id],
  );
  res.json({ items: result.rows });
});

router.get("/monitor-targets", async (req: AuthedRequest, res) => {
  const result = await pool!.query(
    "SELECT t.id,t.name,t.interval_seconds,t.enabled,t.created_at,c.status AS last_status,c.http_status,c.latency_ms,c.checked_at FROM solvexa_monitor_targets t LEFT JOIN LATERAL (SELECT status,http_status,latency_ms,checked_at FROM solvexa_monitor_checks WHERE target_id=t.id ORDER BY checked_at DESC LIMIT 1) c ON true WHERE t.workspace_id=$1 ORDER BY t.created_at DESC",
    [req.workspace!.id],
  );
  res.json({ items: result.rows });
});
router.post("/monitor-targets", async (req: AuthedRequest, res) => {
  const service = catalogue.find(c => c.id === req.body?.serviceId);
  if (!service?.testUrl) return res.status(400).json({ error: "Choose a supported curated API service." });
  const result = await pool!.query(
    "INSERT INTO solvexa_monitor_targets(workspace_id,created_by,name,url,interval_seconds) VALUES($1,$2,$3,$4,$5) RETURNING id,name,interval_seconds,enabled,created_at",
    [req.workspace!.id,req.solvexaUser!.id,String(req.body?.name || service.name).slice(0,120),service.testUrl,Math.min(86400,Math.max(60,Number(req.body?.intervalSeconds)||300))],
  );
  res.status(201).json(result.rows[0]);
});
router.post("/monitor-targets/:id/check", async (req: AuthedRequest, res) => {
  const found = await pool!.query("SELECT id,url FROM solvexa_monitor_targets WHERE id=$1 AND workspace_id=$2", [req.params.id,req.workspace!.id]);
  if (!found.rows[0]) return res.status(404).json({ error: "Monitor target not found." });
  const targetUrl = found.rows[0].url as string;
  if (!catalogue.some(c => c.testUrl === targetUrl)) return res.status(400).json({ error: "Monitor target is not in the approved endpoint catalogue." });
  const started = Date.now();
  try {
    const response = await fetch(targetUrl,{method:"GET",headers:{accept:"application/json"},signal:AbortSignal.timeout(8000),redirect:"error"});
    const latency = Date.now()-started;
    const result = await pool!.query("INSERT INTO solvexa_monitor_checks(target_id,status,http_status,latency_ms) VALUES($1,$2,$3,$4) RETURNING *",[req.params.id,response.ok?"up":"down",response.status,latency]);
    res.json(result.rows[0]);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Check failed";
    const result = await pool!.query("INSERT INTO solvexa_monitor_checks(target_id,status,latency_ms,error) VALUES($1,'down',$2,$3) RETURNING *",[req.params.id,Date.now()-started,message.slice(0,500)]);
    res.json(result.rows[0]);
  }
});

router.post("/research", async (req: AuthedRequest, res) => {
  const query = String(req.body?.query || "").trim().slice(0,2000);
  if (!query) return res.status(400).json({ error: "Enter a research question." });
  const endpoint = process.env.NEON_AI_GATEWAY_URL;
  const apiKey = process.env.NEON_AI_GATEWAY_API_KEY;
  if (!endpoint || !apiKey) return res.status(503).json({ error: "AI Research is not connected. Configure a free AI Gateway-compatible endpoint and key before running research; no paid provider will be enabled automatically." });
  const job = await pool!.query("INSERT INTO solvexa_research_jobs(workspace_id,created_by,query,status) VALUES($1,$2,$3,'running') RETURNING id",[req.workspace!.id,req.solvexaUser!.id,query]);
  try {
    const response = await fetch(endpoint,{method:"POST",headers:{authorization:"Bearer "+apiKey,"content-type":"application/json"},body:JSON.stringify({model:process.env.NEON_AI_GATEWAY_MODEL||"openai/gpt-4o-mini",messages:[{role:"system",content:"Research carefully. Separate verified facts from uncertainty. Prefer official documentation and include source URLs when known."},{role:"user",content:query}]}),signal:AbortSignal.timeout(45000),redirect:"error"});
    if (!response.ok) throw new Error("AI gateway returned HTTP "+response.status);
    const data = await response.json();
    const result = { answer: (data as any)?.choices?.[0]?.message?.content || "", model: (data as any)?.model || null };
    await pool!.query("UPDATE solvexa_research_jobs SET status='succeeded',result=$1::jsonb,finished_at=now() WHERE id=$2",[JSON.stringify(result),job.rows[0].id]);
    res.json({ id:job.rows[0].id,status:"succeeded",...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Research failed";
    await pool!.query("UPDATE solvexa_research_jobs SET status='failed',error=$1,finished_at=now() WHERE id=$2",[message,job.rows[0].id]);
    res.status(502).json({ id:job.rows[0].id,status:"failed",error:message });
  }
});
router.get("/research", async (req: AuthedRequest, res) => {
  const result = await pool!.query("SELECT id,query,status,result,error,created_at,finished_at FROM solvexa_research_jobs WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 50",[req.workspace!.id]);
  res.json({ items: result.rows });
});

export default router;

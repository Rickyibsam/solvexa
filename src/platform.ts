import express, { Router, type Request, type Response, type NextFunction } from "express";
import { dbConfigured, pool, ensureWorkspace } from "./db.js";
import { createRealtime, rawSql } from "@neon/realtime/server";
import { createStorageUrl, storageReady } from "./storage.js";

type User = { id: string; name?: string; email?: string };
type AuthedRequest = Request & { solvexaUser?: User; workspace?: { id: string; name: string; role: string } };
type Service = { id: string; name: string; testUrl?: string };
const router = Router();
const realtime = process.env.NEON_REALTIME_SECRET ? createRealtime({ secret: process.env.NEON_REALTIME_SECRET, db: "neondb" }) : null;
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
router.use((req: AuthedRequest, res: Response, next: NextFunction) => {
  if (req.path === "/internal/monitor/run") return next();
  return requireUser(req,res,next);
});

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
  const model = process.env.NEON_AI_GATEWAY_MODEL;
  const gatewayUrl = endpoint ? endpoint.replace(/\/+$/, "") + "/v1/chat/completions" : "";
  if (!endpoint || !apiKey || !model) return res.status(503).json({ error: "AI Research needs an owner-configured API key and an explicitly selected free model. No paid model is selected automatically." });
  const job = await pool!.query("INSERT INTO solvexa_research_jobs(workspace_id,created_by,query,status) VALUES($1,$2,$3,'running') RETURNING id",[req.workspace!.id,req.solvexaUser!.id,query]);
  try {
    const response = await fetch(gatewayUrl,{method:"POST",headers:{authorization:"Bearer "+apiKey,"content-type":"application/json"},body:JSON.stringify({model,messages:[{role:"system",content:"Research carefully. Separate verified facts from uncertainty. Prefer official documentation and include source URLs when known."},{role:"user",content:query}]}),signal:AbortSignal.timeout(45000),redirect:"error"});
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


/* Workspace member administration: only owners/admins may invite or change roles. */
async function requireManager(req: AuthedRequest, res: Response) {
  if (!["owner","admin"].includes(req.workspace?.role || "")) {
    res.status(403).json({ error: "Workspace owner or admin role required." }); return false;
  }
  return true;
}
router.get("/members", async (req: AuthedRequest, res) => {
  const result = await pool!.query(
    'SELECT m.user_id,u.email,u.name,m.role,m.created_at FROM solvexa_workspace_members m LEFT JOIN neon_auth."user" u ON u.id=m.user_id WHERE m.workspace_id=$1 ORDER BY CASE m.role WHEN \'owner\' THEN 0 WHEN \'admin\' THEN 1 ELSE 2 END,m.created_at',
    [req.workspace!.id],
  );
  res.json({ items: result.rows, currentRole: req.workspace!.role });
});
router.post("/members", async (req: AuthedRequest, res) => {
  if (!await requireManager(req,res)) return;
  const email=String(req.body?.email||"").trim().toLowerCase();
  const role=String(req.body?.role||"member");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !["admin","member","viewer"].includes(role)) return res.status(400).json({error:"Provide a registered user's email and a valid role."});
  if (req.workspace!.role!=="owner" && role==="admin") return res.status(403).json({error:"Only the workspace owner can grant admin role."});
  const user=await pool!.query('SELECT id,email,name FROM neon_auth."user" WHERE lower(email)=lower($1) LIMIT 1',[email]);
  if (!user.rows[0]) return res.status(404).json({error:"This email has no Solvexa account yet. Ask the person to register first."});
  await pool!.query("INSERT INTO solvexa_workspace_members(workspace_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(workspace_id,user_id) DO UPDATE SET role=EXCLUDED.role",[req.workspace!.id,user.rows[0].id,role]);
  res.status(201).json({member:{user_id:user.rows[0].id,email:user.rows[0].email,name:user.rows[0].name,role}});
});
router.patch("/members/:userId", async (req: AuthedRequest, res) => {
  if (!await requireManager(req,res)) return;
  const role=String(req.body?.role||"");
  if (!["admin","member","viewer"].includes(role)) return res.status(400).json({error:"Role must be admin, member or viewer."});
  if (req.workspace!.role!=="owner" && role==="admin") return res.status(403).json({error:"Only the owner can grant admin role."});
  const target=await pool!.query("SELECT role FROM solvexa_workspace_members WHERE workspace_id=$1 AND user_id=$2",[req.workspace!.id,req.params.userId]);
  if (!target.rows[0]) return res.status(404).json({error:"Member not found."});
  if (target.rows[0].role==="owner") return res.status(403).json({error:"The workspace owner role cannot be changed."});
  await pool!.query("UPDATE solvexa_workspace_members SET role=$1 WHERE workspace_id=$2 AND user_id=$3",[role,req.workspace!.id,req.params.userId]);
  res.json({ok:true,role});
});
router.delete("/members/:userId", async (req: AuthedRequest, res) => {
  if (!await requireManager(req,res)) return;
  const target=await pool!.query("SELECT role FROM solvexa_workspace_members WHERE workspace_id=$1 AND user_id=$2",[req.workspace!.id,req.params.userId]);
  if (!target.rows[0]) return res.status(404).json({error:"Member not found."});
  if (target.rows[0].role==="owner" || req.params.userId===req.solvexaUser!.id) return res.status(403).json({error:"The owner and your own account cannot be removed here."});
  await pool!.query("DELETE FROM solvexa_workspace_members WHERE workspace_id=$1 AND user_id=$2",[req.workspace!.id,req.params.userId]);
  res.json({ok:true});
});

/* Notification preferences and delivery history. Secrets stay in Render env vars. */
router.get("/notifications", async (req: AuthedRequest,res) => {
  const result=await pool!.query("SELECT alert_email,webhook_url,email_enabled,webhook_enabled,updated_at FROM solvexa_notification_settings WHERE workspace_id=$1",[req.workspace!.id]);
  res.json({settings:result.rows[0]||{email_enabled:false,webhook_enabled:false},emailProviderConfigured:Boolean(process.env.RESEND_API_KEY&&process.env.ALERT_FROM_EMAIL)});
});
router.put("/notifications", async (req: AuthedRequest,res) => {
  if (!await requireManager(req,res)) return;
  const email=String(req.body?.alertEmail||"").trim().slice(0,254);
  const webhook=String(req.body?.webhookUrl||"").trim();
  const emailEnabled=req.body?.emailEnabled===true;
  const webhookEnabled=req.body?.webhookEnabled===true;
  if(emailEnabled&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:"A valid alert email is required."});
  if(webhookEnabled){try{const u=new URL(webhook);if(u.protocol!=="https:"||!["hooks.slack.com","discord.com","api.telegram.org"].includes(u.hostname.toLowerCase()))throw new Error();}catch{return res.status(400).json({error:"Webhook must be a public HTTPS URL."});}}
  await pool!.query("INSERT INTO solvexa_notification_settings(workspace_id,alert_email,webhook_url,email_enabled,webhook_enabled,updated_at) VALUES($1,$2,$3,$4,$5,now()) ON CONFLICT(workspace_id) DO UPDATE SET alert_email=EXCLUDED.alert_email,webhook_url=EXCLUDED.webhook_url,email_enabled=EXCLUDED.email_enabled,webhook_enabled=EXCLUDED.webhook_enabled,updated_at=now()",[req.workspace!.id,email||null,webhook||null,emailEnabled,webhookEnabled]);
  res.json({ok:true,emailProviderConfigured:Boolean(process.env.RESEND_API_KEY&&process.env.ALERT_FROM_EMAIL)});
});
router.get("/alerts", async (req: AuthedRequest,res) => {
  const result=await pool!.query("SELECT id,target_id,status,channel,destination,message,error,created_at,sent_at FROM solvexa_monitor_alerts WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 100",[req.workspace!.id]);
  res.json({items:result.rows});
});

/* Native project definitions are persisted independently of the downloadable source bundle. */
router.get("/mobile-projects", async (req: AuthedRequest,res) => {
  const result=await pool!.query("SELECT id,name,configuration,created_at,updated_at FROM solvexa_mobile_projects WHERE workspace_id=$1 ORDER BY updated_at DESC LIMIT 50",[req.workspace!.id]);
  res.json({items:result.rows});
});
router.post("/mobile-projects", async (req: AuthedRequest,res) => {
  const name=String(req.body?.name||"").trim().slice(0,80), configuration=req.body?.configuration;
  if(!name||!configuration||typeof configuration!=="object"||Array.isArray(configuration)) return res.status(400).json({error:"Provide a project name and configuration."});
  const result=await pool!.query("INSERT INTO solvexa_mobile_projects(workspace_id,created_by,name,configuration) VALUES($1,$2,$3,$4::jsonb) RETURNING id,name,configuration,created_at",[req.workspace!.id,req.solvexaUser!.id,name,JSON.stringify(configuration)]);
  res.status(201).json(result.rows[0]);
});

/* Seal a workspace-scoped live query. The signing secret never leaves this server. */
router.get("/live/monitor-checks", async (req: AuthedRequest,res) => {
  if(!realtime||!process.env.NEON_REALTIME_URL) return res.status(503).json({error:"Neon Realtime is not configured."});
  const query=rawSql(
    "SELECT c.id,c.target_id,t.name AS target_name,c.status,c.http_status,c.latency_ms,c.error,c.checked_at FROM solvexa_monitor_checks c JOIN solvexa_monitor_targets t ON t.id=c.target_id WHERE t.workspace_id=$1 ORDER BY c.checked_at DESC LIMIT 100",
    [req.workspace!.id],
  );
  const sealed=await realtime.seal({query});
  res.json({url:process.env.NEON_REALTIME_URL,sealed});
});

/* Scheduler entry point. Protect it with a high-entropy Render environment secret. */
router.post("/internal/monitor/run", async (req,res) => {
  const expected=process.env.CRON_SECRET;
  if(!expected||req.headers.authorization!=="Bearer "+expected) return res.status(401).json({error:"Unauthorized scheduler."});
  const targets=await pool!.query("SELECT t.id,t.workspace_id,t.name,t.url FROM solvexa_monitor_targets t LEFT JOIN LATERAL (SELECT checked_at FROM solvexa_monitor_checks WHERE target_id=t.id ORDER BY checked_at DESC LIMIT 1) c ON true WHERE t.enabled=true AND (c.checked_at IS NULL OR c.checked_at < now() - make_interval(secs => t.interval_seconds)) ORDER BY c.checked_at NULLS FIRST LIMIT 200");
  let checked=0,down=0,alerts=0;
  for(const target of targets.rows){
    const started=Date.now();let status="down",httpStatus:number|null=null,error:string|null=null;
    try{const u=new URL(target.url);if(u.protocol!=="https:"||!catalogue.some(c=>c.testUrl===target.url))throw new Error("Target is not an approved HTTPS endpoint.");
      const response=await fetch(target.url,{headers:{accept:"application/json"},signal:AbortSignal.timeout(8000),redirect:"error"});httpStatus=response.status;status=response.ok?"up":"down";
    }catch(e){error=e instanceof Error?e.message:"Check failed";}
    await pool!.query("INSERT INTO solvexa_monitor_checks(target_id,status,http_status,latency_ms,error) VALUES($1,$2,$3,$4,$5)",[target.id,status,httpStatus,Date.now()-started,error]);
    checked++;if(status==="down"){down++;
      const pref=await pool!.query("SELECT alert_email,webhook_url,email_enabled,webhook_enabled FROM solvexa_notification_settings WHERE workspace_id=$1",[target.workspace_id]);
      const cfg=pref.rows[0];
      const message="SOLVEXA monitor alert: "+target.name+" is DOWN. HTTP "+(httpStatus??"n/a")+". "+(error||"Upstream returned an unsuccessful status.");
      if(cfg?.webhook_enabled&&cfg.webhook_url){try{const hook=new URL(cfg.webhook_url);if(hook.protocol!=="https:"||!["hooks.slack.com","discord.com","api.telegram.org"].includes(hook.hostname.toLowerCase()))throw new Error("Webhook host is not on the approved allowlist.");const r=await fetch(cfg.webhook_url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({text:message,workspace:"Solvexa",target:target.name,status:"down"}),signal:AbortSignal.timeout(7000),redirect:"error"});const ok=r.ok;await pool!.query("INSERT INTO solvexa_monitor_alerts(workspace_id,target_id,status,channel,destination,message,error,sent_at) VALUES($1,$2,$3,'webhook',$4,$5,$6,CASE WHEN $3='sent' THEN now() ELSE NULL END)",[target.workspace_id,target.id,ok?"sent":"failed",cfg.webhook_url,message,ok?null:"Webhook returned HTTP "+r.status]);if(ok)alerts++;}catch(e){await pool!.query("INSERT INTO solvexa_monitor_alerts(workspace_id,target_id,status,channel,destination,message,error) VALUES($1,$2,'failed','webhook',$3,$4,$5)",[target.workspace_id,target.id,cfg.webhook_url,message,e instanceof Error?e.message:"Delivery failed"]);}}
      if(cfg?.email_enabled&&cfg.alert_email){const configured=Boolean(process.env.RESEND_API_KEY&&process.env.ALERT_FROM_EMAIL);let delivered=false,err="Email provider is not configured on the server.";
        if(configured){try{const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{authorization:"Bearer "+process.env.RESEND_API_KEY,"content-type":"application/json"},body:JSON.stringify({from:process.env.ALERT_FROM_EMAIL,to:[cfg.alert_email],subject:"SOLVEXA monitor alert: "+target.name,text:message}),signal:AbortSignal.timeout(8000)});delivered=r.ok;if(!r.ok)err="Email provider returned HTTP "+r.status;}catch(e){err=e instanceof Error?e.message:"Email delivery failed";}}
        await pool!.query("INSERT INTO solvexa_monitor_alerts(workspace_id,target_id,status,channel,destination,message,error,sent_at) VALUES($1,$2,$3,'email',$4,$5,$6,CASE WHEN $3='sent' THEN now() ELSE NULL END)",[target.workspace_id,target.id,delivered?"sent":"failed",cfg.alert_email,message,delivered?null:err]);if(delivered)alerts++;
      }
    }
  }
  res.json({ok:true,checked,down,alerts});
});



router.put("/storage/upload", express.raw({type:"*/*",limit:"50mb"}), async (req: AuthedRequest,res) => {
  if(!storageReady()) return res.status(503).json({error:"Object Storage access keys are not configured on the server."});
  const name=decodeURIComponent(String(req.headers["x-file-name"]||"")).trim().slice(0,120);
  const type=String(req.headers["content-type"]||"application/octet-stream").slice(0,120);
  const body=Buffer.isBuffer(req.body)?req.body:Buffer.alloc(0);
  if(!name||body.length<1||body.length>52428800) return res.status(400).json({error:"Choose a file up to 50 MB."});
  if(!/^(image\/(png|jpeg|webp|gif)|application\/(pdf|json|zip)|text\/(plain|csv)|video\/(mp4|webm)|audio\/(mpeg|wav))$/.test(type)) return res.status(400).json({error:"This file type is not supported."});
  const signed=createStorageUrl(req.workspace!.id,name,"PUT",type);
  const upstream=await fetch(signed.url,{method:"PUT",headers:signed.headers,body,signal:AbortSignal.timeout(60000),redirect:"error"});
  if(!upstream.ok) return res.status(502).json({error:"Object Storage rejected the upload: HTTP "+upstream.status});
  const result=await pool!.query("INSERT INTO solvexa_storage_objects(workspace_id,uploaded_by,object_key,file_name,content_type,size_bytes) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,file_name,content_type,size_bytes,created_at",[req.workspace!.id,req.solvexaUser!.id,signed.key,name,type,body.length]);
  res.status(201).json(result.rows[0]);
});
\nrouter.get("/storage/status", (req: AuthedRequest,res) => res.json({enabled:storageReady(),bucket:process.env.NEON_STORAGE_BUCKET||"uploads",message:storageReady()?"Private object storage is ready.":"Add NEON_STORAGE_ACCESS_KEY_ID and NEON_STORAGE_SECRET_ACCESS_KEY to the server environment to enable app uploads."}));
router.get("/storage/objects", async (req: AuthedRequest,res) => {
  const result=await pool!.query("SELECT id,file_name,content_type,size_bytes,created_at FROM solvexa_storage_objects WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 100",[req.workspace!.id]);
  res.json({items:result.rows,enabled:storageReady()});
});
router.post("/storage/upload-url", async (req: AuthedRequest,res) => {
  if(!storageReady()) return res.status(503).json({error:"Object Storage is provisioned, but S3 access keys are not configured on the server."});
  const name=String(req.body?.fileName||"").trim().slice(0,120);
  const type=String(req.body?.contentType||"application/octet-stream").slice(0,120);
  const size=Number(req.body?.sizeBytes||0);
  if(!name||!Number.isFinite(size)||size<1||size>52428800) return res.status(400).json({error:"Choose a file up to 50 MB."});
  if(!/^(image\/(png|jpeg|webp|gif)|application\/(pdf|json|zip)|text\/(plain|csv)|video\/(mp4|webm)|audio\/(mpeg|wav))$/.test(type)) return res.status(400).json({error:"This file type is not supported."});
  const signed=createStorageUrl(req.workspace!.id,name,"PUT",type);
  res.json({...signed,fileName:name,contentType:type,sizeBytes:size});
});
router.post("/storage/complete", async (req: AuthedRequest,res) => {
  const key=String(req.body?.objectKey||"");
  const name=String(req.body?.fileName||"").slice(0,120);
  const type=String(req.body?.contentType||"application/octet-stream").slice(0,120);
  const size=Number(req.body?.sizeBytes||0);
  if(!key.startsWith(req.workspace!.id+"/")||!name||!Number.isFinite(size)||size<1||size>52428800) return res.status(400).json({error:"Invalid upload metadata."});
  const result=await pool!.query("INSERT INTO solvexa_storage_objects(workspace_id,uploaded_by,object_key,file_name,content_type,size_bytes) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,file_name,content_type,size_bytes,created_at",[req.workspace!.id,req.solvexaUser!.id,key,name,type,size]);
  res.status(201).json(result.rows[0]);
});
router.post("/storage/:id/download-url", async (req: AuthedRequest,res) => {
  if(!storageReady()) return res.status(503).json({error:"Object Storage credentials are not configured."});
  const result=await pool!.query("SELECT object_key,file_name FROM solvexa_storage_objects WHERE id=$1 AND workspace_id=$2",[req.params.id,req.workspace!.id]);
  if(!result.rows[0]) return res.status(404).json({error:"File not found."});
  res.json(createStorageUrl(req.workspace!.id,result.rows[0].object_key,"GET"));
});

export default router;
